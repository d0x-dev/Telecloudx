'use strict';
// Auto Backup engine ported from TeleDrive's scan/exclusion/versioning/dedup rules
// to Telecloudx's MTProto streaming upload pipeline (async fs.promises only).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { keyOf, parentOf, baseOf, norm } = require('./index-store');

const BACKUP_ROOT = '/Backups';
const PART_SIZE = 1900 * 1024 * 1024;
const DEFAULT_EXCLUSIONS = ['*.tmp', '*.part', '*.crdownload', 'Thumbs.db', 'desktop.ini', 'node_modules', '.git'];

const EXT_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.heic': 'image/heic', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/opus',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip', '.rar': 'application/vnd.rar', '.7z': 'application/x-7z-compressed',
  '.exe': 'application/octet-stream',
};

function mimeOf(fileName) {
  const ext = path.extname(fileName || '').toLowerCase();
  return EXT_MIME[ext] || 'application/octet-stream';
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Glob with `*` (any chars except '/'), `**` (any chars), `?` (one char). */
function globMatches(glob, target) {
  let rx = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { rx += '.*'; i++; }
      else rx += '[^/]*';
    } else if (c === '?') {
      rx += '[^/]';
    } else {
      rx += escapeRegex(c);
    }
  }
  return new RegExp(`^${rx}$`, 'i').test(target);
}

/**
 * Evaluates a candidate file against TeleDrive-style exclusion rules:
 * - hidden dot-prefixed files/folders (when excludeHidden=true)
 * - maxFileSizeBytes (> 0)
 * - string patterns: `mime:video/`, `*.tmp`, `.log`, folder segment (`node_modules`, `.git`),
 *   absolute/relative path prefix, or glob with `*`, `**`, `?`
 */
function isExcluded(candidate, exclusions, options = {}) {
  const excludeHidden = options.excludeHidden !== false;
  const maxBytes = Number(options.maxFileSizeBytes) || 0;
  const normPath = String(candidate.absolutePath || '').replace(/\\/g, '/').toLowerCase();
  const relPath = String(candidate.relPath || '').replace(/\\/g, '/').toLowerCase();
  const segments = (relPath || normPath).split('/').filter(Boolean);
  const fileName = segments[segments.length - 1] || '';

  if (excludeHidden && (candidate.isHidden || segments.some((s) => s.startsWith('.') && s !== '.' && s !== '..'))) {
    return true;
  }
  if (maxBytes > 0 && candidate.sizeBytes > maxBytes) {
    return 'too_large';
  }

  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1) : '';
  const mime = String(candidate.mimeType || mimeOf(fileName)).toLowerCase();

  for (const raw of exclusions || []) {
    if (!raw) continue;
    let type = null;
    let value = '';
    if (typeof raw === 'string') {
      value = raw.trim();
    } else if (typeof raw === 'object') {
      if (raw.enabled === false) continue;
      type = raw.type;
      value = String(raw.value || '').trim();
    }
    if (!value) continue;
    const vl = value.replace(/\\/g, '/').toLowerCase();

    if (type === 'HIDDEN' && (candidate.isHidden || segments.some((s) => s.startsWith('.')))) return true;
    if (type === 'MAX_SIZE') {
      const limit = Number(vl);
      if (limit > 0 && candidate.sizeBytes > limit) return 'too_large';
      continue;
    }
    if (type === 'EXTENSION') {
      if (ext && ext === vl.replace(/^\./, '')) return true;
      continue;
    }
    if (type === 'MIME_TYPE' || vl.startsWith('mime:')) {
      const prefix = vl.startsWith('mime:') ? vl.slice(5).trim() : vl;
      if (prefix && mime.startsWith(prefix)) return true;
      continue;
    }
    if (type === 'FILE_PATH') {
      if (normPath === vl) return true;
      continue;
    }
    if (type === 'FOLDER_PATH') {
      const folder = vl.replace(/\/+$/, '');
      if (folder && normPath.startsWith(folder + '/')) return true;
      continue;
    }
    if (type === 'PATH_PATTERN') {
      if (globMatches(vl, normPath) || (relPath && globMatches(vl, relPath))) return true;
      continue;
    }

    // String shorthand parsing
    if (/^\.[a-z0-9]{1,12}$/i.test(vl)) {
      if (ext && ext === vl.slice(1)) return true;
    } else if (/^\*\.[a-z0-9._-]+$/i.test(vl)) {
      if (globMatches(vl, fileName)) return true;
    } else if (vl.includes('*') || vl.includes('?')) {
      if (globMatches(vl, normPath) || globMatches(vl, fileName) || (relPath && globMatches(vl, relPath))) return true;
    } else if (vl.includes('/')) {
      const folder = vl.replace(/\/+$/, '');
      if (normPath === folder || normPath.startsWith(folder + '/') || (relPath && (relPath === folder || relPath.startsWith(folder + '/')))) return true;
    } else {
      // Exact filename or folder segment (e.g. Thumbs.db, node_modules, .git)
      if (fileName === vl || segments.includes(vl)) return true;
    }
  }
  return false;
}

/**
 * Checks size + mtime first, and only hashes when size matches and mtime changed
 * (matching TeleDrive's DecideBackupActionUseCase).
 */
async function decideBackupAction(candidate, existingRecord, exclusions, options, hashProvider) {
  const excl = isExcluded(candidate, exclusions, options);
  if (excl === 'too_large') return { decision: 'SKIP_TOO_LARGE', hash: null };
  if (excl) return { decision: 'SKIP_EXCLUDED', hash: null };

  if (existingRecord) {
    if (existingRecord.sizeBytes === candidate.sizeBytes && Math.floor(existingRecord.modifiedAt) === Math.floor(candidate.modifiedAt)) {
      return { decision: 'SKIP_UNCHANGED', hash: existingRecord.contentHash || null };
    }
    if (existingRecord.sizeBytes === candidate.sizeBytes && existingRecord.contentHash && typeof hashProvider === 'function') {
      const currentHash = await hashProvider();
      if (currentHash && currentHash === existingRecord.contentHash) {
        return { decision: 'SKIP_UNCHANGED', hash: currentHash };
      }
      return { decision: 'BACKUP', hash: currentHash };
    }
  }
  return { decision: 'BACKUP', hash: null };
}

async function sha256File(filePath, isCancelled) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => {
      if (isCancelled && isCancelled()) { rs.destroy(Object.assign(new Error('Backup cancelled'), { cancelado: true })); return; }
      hash.update(chunk);
    });
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

function safeSegment(name) {
  const cleaned = String(name || 'folder')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return cleaned || 'folder';
}

function formatStamp(ms) {
  const d = new Date(ms);
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

function versionedPath(destPath, stampMs) {
  const dir = parentOf(destPath);
  const name = baseOf(destPath);
  const ext = path.posix.extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  return norm(`${dir}/.versions/${stem}_${formatStamp(stampMs)}${ext}`);
}

function isInsideDir(target, dir) {
  if (!target || !dir) return false;
  const a = path.resolve(target).replace(/[\\/]+$/, '').toLowerCase();
  const b = path.resolve(dir).replace(/[\\/]+$/, '').toLowerCase();
  return a === b || a.startsWith(b + path.sep);
}

function defaultConfig() {
  return {
    enabled: false,
    folders: [],
    mode: 'interval', // 'interval' | 'daily'
    intervalMin: 60,
    dailyTime: '03:00',
    exclusions: DEFAULT_EXCLUSIONS.slice(),
    excludeHidden: true,
    maxFileSizeMB: 0,
    versioning: 'replace', // 'replace' | 'keep'
    lastRunAt: null,
  };
}

function normalizeConfig(raw) {
  const base = defaultConfig();
  const src = raw && typeof raw === 'object' ? raw : {};
  const folders = [];
  const seen = new Set();
  for (const f of Array.isArray(src.folders) ? src.folders : []) {
    const p = typeof f === 'string' ? f.trim() : String(f && f.path || '').trim();
    if (!p) continue;
    const k = path.resolve(p).toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    folders.push(path.resolve(p));
  }
  const exclusions = [];
  const exSeen = new Set();
  const list = Array.isArray(src.exclusions) ? src.exclusions : base.exclusions;
  for (const e of list) {
    const s = String(e || '').trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (exSeen.has(k)) continue;
    exSeen.add(k);
    exclusions.push(s);
  }
  const mode = src.mode === 'daily' ? 'daily' : 'interval';
  const intervalMin = Math.max(5, Math.min(24 * 60, Number(src.intervalMin) || 60));
  const dailyTime = /^\d{1,2}:\d{2}$/.test(String(src.dailyTime || '')) ? String(src.dailyTime).padStart(5, '0') : '03:00';
  const maxFileSizeMB = Math.max(0, Math.min(100 * 1024, Number(src.maxFileSizeMB) || 0));
  const versioning = src.versioning === 'keep' ? 'keep' : 'replace';
  return {
    enabled: !!src.enabled,
    folders,
    mode,
    intervalMin,
    dailyTime,
    exclusions,
    excludeHidden: src.excludeHidden !== false,
    maxFileSizeMB,
    versioning,
    lastRunAt: Number(src.lastRunAt) || null,
  };
}

function nextRunTime(cfg, now = Date.now(), bootAt = 0) {
  if (!cfg.enabled || !cfg.folders.length) return null;
  const last = cfg.lastRunAt || 0;
  if (cfg.mode === 'daily') {
    const [h, m] = String(cfg.dailyTime || '03:00').split(':').map(Number);
    const d = new Date(now);
    d.setHours(h || 0, m || 0, 0, 0);
    let target = d.getTime();
    if (last >= target || now - target > 6 * 3600 * 1000) target += 24 * 3600 * 1000;
    return target;
  }
  return Math.max(last + cfg.intervalMin * 60 * 1000, bootAt ? bootAt + 30 * 1000 : now);
}

class AutoBackup {
  constructor(engine) {
    this.e = engine;
    this.stateFile = path.join(engine.dataDir, 'backup-state.json');
    this.records = {}; // lowerAbsPath -> { absPath, sizeBytes, modifiedAt, contentHash, destPath, updatedAt }
    this.folderStats = {}; // lowerFolderPath -> { lastRunAt, files, skipped, failed, error }
    this._loaded = false;
    this.running = false;
    this._cancelFlag = false;
    this._activeUpload = null;
    this._timer = null;
    this._bootAt = 0;
    this.session = {
      scanned: 0, uploaded: 0, skipped: 0, failed: 0,
      totalBytes: 0, doneBytes: 0, currentFile: '', errors: [],
    };
  }

  cfg() {
    if (!this.e.config.autoBackup) this.e.config.autoBackup = defaultConfig();
    return normalizeConfig(this.e.config.autoBackup);
  }

  _ensureLoaded() {
    if (this._loaded) return;
    this._loaded = true;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.records = parsed.records && typeof parsed.records === 'object' ? parsed.records : {};
        this.folderStats = parsed.folderStats && typeof parsed.folderStats === 'object' ? parsed.folderStats : {};
      }
    } catch {}
  }

  async _saveState() {
    await fs.promises.mkdir(path.dirname(this.stateFile), { recursive: true });
    const tmp = this.stateFile + '.tmp';
    const data = JSON.stringify({ version: 1, records: this.records, folderStats: this.folderStats });
    await fs.promises.writeFile(tmp, data, 'utf8');
    await fs.promises.rename(tmp, this.stateFile);
  }

  _blockedDirs() {
    const blocked = [this.e.dataDir];
    if (this.e._pastaCache) blocked.push(this.e._pastaCache());
    if (this.e.mounter && this.e.mounter.letter) blocked.push(`${this.e.mounter.letter}:\\`);
    return blocked.filter(Boolean);
  }

  isBlockedPath(folderPath) {
    const resolved = path.resolve(String(folderPath || ''));
    const driveLetter = this.e.mounter && this.e.mounter.letter;
    if (driveLetter && resolved.toUpperCase().startsWith(`${driveLetter.toUpperCase()}:`)) {
      return `Cannot back up inside the mounted Telecloudx drive (${driveLetter}:).`;
    }
    for (const d of this._blockedDirs()) {
      if (isInsideDir(resolved, d)) return 'Cannot back up Telecloudx internal data or cache folders.';
    }
    return null;
  }

  saveConfig(patch) {
    const prev = this.cfg();
    const merged = normalizeConfig({ ...prev, ...(patch || {}) });
    const validFolders = [];
    for (const f of merged.folders) {
      const blocked = this.isBlockedPath(f);
      if (blocked) throw new Error(blocked);
      validFolders.push(f);
    }
    merged.folders = validFolders;
    this.e.config.autoBackup = merged;
    this.e.saveConfig(this.e.config);
    this.e._emit();
    return this.info();
  }

  addFolder(folderPath) {
    const blocked = this.isBlockedPath(folderPath);
    if (blocked) throw new Error(blocked);
    const cfg = this.cfg();
    const resolved = path.resolve(folderPath);
    if (!cfg.folders.some((f) => f.toLowerCase() === resolved.toLowerCase())) {
      cfg.folders.push(resolved);
    }
    return this.saveConfig({ folders: cfg.folders });
  }

  removeFolder(folderPath) {
    const resolved = path.resolve(String(folderPath || '')).toLowerCase();
    const cfg = this.cfg();
    cfg.folders = cfg.folders.filter((f) => f.toLowerCase() !== resolved);
    delete this.folderStats[resolved];
    return this.saveConfig({ folders: cfg.folders });
  }

  info() {
    this._ensureLoaded();
    const cfg = this.cfg();
    return {
      ...cfg,
      running: this.running,
      nextRunAt: nextRunTime(cfg, Date.now(), this._bootAt),
      folderInfo: cfg.folders.map((f) => {
        const k = f.toLowerCase();
        const st = this.folderStats[k] || {};
        return {
          path: f,
          name: path.basename(f) || f,
          lastRunAt: st.lastRunAt || null,
          files: st.files || 0,
          skipped: st.skipped || 0,
          failed: st.failed || 0,
          error: st.error || null,
        };
      }),
      session: {
        scanned: this.session.scanned,
        uploaded: this.session.uploaded,
        skipped: this.session.skipped,
        failed: this.session.failed,
        totalBytes: this.session.totalBytes,
        doneBytes: this.session.doneBytes,
        currentFile: this.session.currentFile,
        errors: this.session.errors.slice(-5),
      },
    };
  }

  startScheduler() {
    this.stopScheduler();
    this._bootAt = Date.now();
    this._timer = setInterval(() => {
      if (this.running || !this.e.tg || !this.e.tg.peer) return;
      const cfg = this.cfg();
      const prox = nextRunTime(cfg, Date.now(), this._bootAt);
      if (prox !== null && Date.now() >= prox) {
        this.runNow('scheduled').catch((e) => this.e.log('Auto Backup error:', e.message));
      }
    }, 30 * 1000);
    if (this._timer.unref) this._timer.unref();
  }

  stopScheduler() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  }

  cancel() {
    if (!this.running) return false;
    this._cancelFlag = true;
    if (this._activeUpload) this._activeUpload.cancelar();
    this.e.log('Auto Backup cancellation requested.');
    return true;
  }

  async _scanFolder(rootDir, exclusions, options) {
    const found = [];
    const stack = [rootDir];
    const blockedDirs = this._blockedDirs();
    while (stack.length) {
      if (this._cancelFlag) throw Object.assign(new Error('Backup cancelled'), { cancelado: true });
      const cur = stack.pop();
      let entries;
      try {
        entries = await fs.promises.readdir(cur, { withFileTypes: true });
      } catch (e) {
        if (cur === rootDir) throw e;
        continue;
      }
      for (const ent of entries) {
        const full = path.join(cur, ent.name);
        if (blockedDirs.some((b) => isInsideDir(full, b))) continue;
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (ent.isSymbolicLink()) continue;
        if (ent.isDirectory()) {
          if (options.excludeHidden && ent.name.startsWith('.')) continue;
          const lowerSeg = ent.name.toLowerCase();
          if (exclusions.some((ex) => String(ex || '').trim().toLowerCase() === lowerSeg)) continue;
          stack.push(full);
          continue;
        }
        if (!ent.isFile()) continue;
        let st;
        try { st = await fs.promises.stat(full); } catch { continue; }
        found.push({
          absolutePath: full,
          relPath: rel,
          sizeBytes: st.size,
          modifiedAt: Math.floor(st.mtimeMs),
          isHidden: ent.name.startsWith('.') || rel.split('/').some((s) => s.startsWith('.')),
          mimeType: mimeOf(ent.name),
        });
      }
    }
    return found;
  }

  async _uploadOne(candidate, destPath, cfg) {
    const tg = this.e.tg;
    const index = this.e.index;
    const chave = this.e.config.cifrar && tg.chave ? tg.chave : null;
    const parent = parentOf(destPath);
    index.mkdirp(parent, true);

    if (candidate.sizeBytes === 0) {
      return { parts: [], size: 0 };
    }

    const total = candidate.sizeBytes;
    const nPartes = Math.max(1, Math.ceil(total / PART_SIZE));
    const ref = this.e.pastas ? await this.e.pastas.canalPara(destPath) : null;
    const parts = [];
    const name = baseOf(destPath);
    let sentBefore = 0;
    let rs = null;

    const openPart = (i) => {
      const partSize = Math.min(PART_SIZE, total - i * PART_SIZE);
      const nomeTg = chave
        ? `${crypto.randomBytes(8).toString('hex')}.tdc`
        : (nPartes > 1 ? `${name}.parte${String(i + 1).padStart(3, '0')}` : name);
      const envio = tg.novoEnvio({
        nome: nomeTg,
        tamanho: partSize,
        ref,
        cifrar: chave,
        onProgress: (n) => {
          this.session.doneBytes = this._baseDoneBytes + sentBefore + n;
          if (Date.now() - (this._lastEmit || 0) > 400) {
            this._lastEmit = Date.now();
            this.e._emit();
          }
        },
      });
      this._activeUpload = envio;
      return envio;
    };

    try {
      let envio = null;
      let inPart = 0;
      const closePart = async () => {
        const i = parts.length;
        const caption = chave
          ? '🔒 Telecloudx (encrypted backup)'
          : `📁 ${destPath}${nPartes > 1 ? ` (part ${i + 1}/${nPartes})` : ''}`;
        const r = await envio.concluir(caption);
        sentBefore += r.size;
        const pt = ref ? { msgId: r.msgId, size: r.size, chat: ref, dono: true } : { msgId: r.msgId, size: r.size };
        if (r.cx) pt.cx = r.cx;
        parts.push(pt);
        envio = null;
        this._activeUpload = null;
      };

      rs = fs.createReadStream(candidate.absolutePath, { highWaterMark: 256 * 1024 });
      for await (let chunk of rs) {
        if (this._cancelFlag) throw Object.assign(new Error('Backup cancelled'), { cancelado: true });
        while (chunk.length) {
          if (!envio) envio = openPart(parts.length);
          const take = Math.min(chunk.length, PART_SIZE - inPart);
          await envio.escrever(chunk.subarray(0, take));
          inPart += take;
          chunk = chunk.subarray(take);
          if (inPart >= PART_SIZE) { await closePart(); inPart = 0; }
        }
      }
      if (this._cancelFlag) throw Object.assign(new Error('Backup cancelled'), { cancelado: true });
      if (envio && inPart > 0) await closePart();
      const totalSent = parts.reduce((acc, p) => acc + p.size, 0);
      return { parts, size: totalSent };
    } catch (e) {
      if (this._activeUpload) { this._activeUpload.cancelar(); this._activeUpload = null; }
      if (parts.length) tg.deleteMessages(parts.map((x) => x.msgId), ref).catch(() => {});
      throw e;
    } finally {
      if (rs && !rs.destroyed) rs.destroy();
      this._activeUpload = null;
    }
  }

  _folderLabel(folderPath, allFolders) {
    const base = safeSegment(path.basename(folderPath) || folderPath.replace(/[:\\/]+/g, ''));
    const dupes = allFolders.filter((f) => safeSegment(path.basename(f)).toLowerCase() === base.toLowerCase());
    if (dupes.length <= 1) return base;
    const tag = crypto.createHash('sha1').update(folderPath.toLowerCase()).digest('hex').slice(0, 6);
    return `${base}-${tag}`;
  }

  async runNow(trigger = 'manual') {
    if (this.running) return this.info();
    if (!this.e.tg || !this.e.tg.peer) throw new Error('Sign in to Telegram first.');
    this._ensureLoaded();
    const cfg = this.cfg();
    if (!cfg.folders.length) {
      if (trigger === 'manual') throw new Error('Add at least one folder to back up.');
      return this.info();
    }

    this.running = true;
    this._cancelFlag = false;
    this._baseDoneBytes = 0;
    this.session = {
      scanned: 0, uploaded: 0, skipped: 0, failed: 0,
      totalBytes: 0, doneBytes: 0, currentFile: 'Scanning folders…', errors: [],
    };
    this.e.log(`Auto Backup started (${trigger}): ${cfg.folders.length} folder(s).`);
    this.e._emit();

    const options = {
      excludeHidden: cfg.excludeHidden,
      maxFileSizeBytes: cfg.maxFileSizeMB > 0 ? Math.round(cfg.maxFileSizeMB * 1024 * 1024) : 0,
    };

    try {
      const queue = [];
      for (const folder of cfg.folders) {
        if (this._cancelFlag) break;
        const fKey = folder.toLowerCase();
        const blocked = this.isBlockedPath(folder);
        if (blocked) {
          this.folderStats[fKey] = { lastRunAt: Date.now(), files: 0, skipped: 0, failed: 1, error: blocked };
          this.session.errors.push(`${folder}: ${blocked}`);
          this.session.failed++;
          continue;
        }
        const label = this._folderLabel(folder, cfg.folders);
        let files = [];
        try {
          files = await this._scanFolder(folder, cfg.exclusions, options);
        } catch (e) {
          if (e.cancelado) throw e;
          this.folderStats[fKey] = { lastRunAt: Date.now(), files: 0, skipped: 0, failed: 1, error: e.message };
          this.session.errors.push(`${label}: ${e.message}`);
          this.session.failed++;
          continue;
        }

        const fStat = { lastRunAt: Date.now(), files: files.length, skipped: 0, failed: 0, error: null };
        this.folderStats[fKey] = fStat;
        for (const cand of files) {
          if (this._cancelFlag) break;
          this.session.scanned++;
          const rKey = cand.absolutePath.toLowerCase();
          const existing = this.records[rKey] || null;
          let computedHash = null;
          const decision = await decideBackupAction(
            cand,
            existing,
            cfg.exclusions,
            options,
            async () => {
              computedHash = await sha256File(cand.absolutePath, () => this._cancelFlag);
              return computedHash;
            }
          );
          if (decision.decision === 'BACKUP') {
            const destPath = norm(`${BACKUP_ROOT}/${label}/${cand.relPath}`);
            queue.push({ cand, rKey, fKey, destPath, hash: decision.hash || computedHash });
            this.session.totalBytes += cand.sizeBytes;
          } else {
            this.session.skipped++;
            fStat.skipped++;
            if (decision.decision === 'SKIP_UNCHANGED' && existing && decision.hash) {
              this.records[rKey] = { ...existing, modifiedAt: cand.modifiedAt, contentHash: decision.hash };
            }
          }
        }
      }

      // Build hash -> dest lookup for cross-path deduplication
      const knownHashes = new Set(Object.values(this.records).map((r) => r && r.contentHash).filter(Boolean));
      const hashToDest = new Map();
      for (const r of Object.values(this.records)) {
        if (r && r.contentHash && r.destPath && this.e.index.get(r.destPath)) {
          hashToDest.set(r.contentHash, r.destPath);
        }
      }

      for (const item of queue) {
        if (this._cancelFlag) break;
        const { cand, rKey, fKey, destPath } = item;
        this.session.currentFile = cand.relPath;
        this.e._emit();
        try {
          const hash = item.hash || (cand.sizeBytes > 0 ? await sha256File(cand.absolutePath, () => this._cancelFlag) : null);
          const existingNode = this.e.index.get(destPath);
          const dupDest = hash && !existingNode ? hashToDest.get(hash) : null;
          if (hash && dupDest && !this.records[rKey]) {
            // Identical content already exists in Telecloudx backup — link without re-uploading
            const dupNode = this.e.index.get(dupDest);
            if (dupNode && dupNode.type === 'file') {
              this.e.index.mkdirp(parentOf(destPath), true);
              this.e.index.putFile(destPath, { size: dupNode.size, parts: JSON.parse(JSON.stringify(dupNode.parts || [])), mtime: cand.modifiedAt });
              this.records[rKey] = { absPath: cand.absolutePath, sizeBytes: cand.sizeBytes, modifiedAt: cand.modifiedAt, contentHash: hash, destPath, updatedAt: Date.now() };
              this.session.skipped++;
              this.folderStats[fKey].skipped++;
              this._baseDoneBytes += cand.sizeBytes;
              this.session.doneBytes = this._baseDoneBytes;
              continue;
            }
          }

          if (cfg.versioning === 'keep' && existingNode && existingNode.type === 'file') {
            let vDest = versionedPath(destPath, existingNode.mtime || Date.now());
            for (let i = 2; this.e.index.get(vDest); i++) {
              const ext = path.posix.extname(vDest);
              vDest = `${vDest.slice(0, vDest.length - ext.length)}_${i}${ext}`;
            }
            this.e.index.mkdirp(parentOf(vDest), true);
            this.e.index.move(destPath, vDest, false);
          }

          const { parts, size } = await this._uploadOne(cand, destPath, cfg);
          const oldParts = this.e.index.putFile(destPath, { size, parts, mtime: cand.modifiedAt });
          if (cfg.versioning === 'replace' && oldParts && oldParts.length) {
            this.e.apagarOrfas(oldParts).catch(() => {});
          }
          this.records[rKey] = {
            absPath: cand.absolutePath,
            sizeBytes: cand.sizeBytes,
            modifiedAt: cand.modifiedAt,
            contentHash: hash,
            destPath,
            updatedAt: Date.now(),
          };
          if (hash) { knownHashes.add(hash); hashToDest.set(hash, destPath); }
          this.session.uploaded++;
          this._baseDoneBytes += cand.sizeBytes;
          this.session.doneBytes = this._baseDoneBytes;
        } catch (e) {
          if (e.cancelado) throw e;
          this.session.failed++;
          this.folderStats[fKey].failed++;
          const msg = `${cand.relPath}: ${e.errorMessage || e.message}`;
          this.folderStats[fKey].error = e.errorMessage || e.message;
          this.session.errors.push(msg);
          this.e.log('Auto Backup failed:', msg);
        }
      }

      const now = Date.now();
      this.e.config.autoBackup = { ...cfg, lastRunAt: now };
      this.e.saveConfig(this.e.config);
      await this._saveState().catch(() => {});
      this.e.log(`Auto Backup finished: ${this.session.uploaded} uploaded, ${this.session.skipped} skipped, ${this.session.failed} failed.`);
    } catch (e) {
      if (e.cancelado) {
        this.e.log('Auto Backup cancelled.');
        await this._saveState().catch(() => {});
      } else {
        this.session.errors.push(e.message);
        this.e.log('Auto Backup error:', e.message);
        throw e;
      }
    } finally {
      this.running = false;
      this._cancelFlag = false;
      this._activeUpload = null;
      this.session.currentFile = '';
      this.e._emit();
    }
    return this.info();
  }
}

module.exports = {
  AutoBackup,
  BACKUP_ROOT,
  DEFAULT_EXCLUSIONS,
  isExcluded,
  decideBackupAction,
  globMatches,
  normalizeConfig,
  nextRunTime,
  versionedPath,
  safeSegment,
  mimeOf,
};

'use strict';
// Offline unit tests for Auto Backup (src/backup.js): exclusions, change detection,
// SHA-256 dedup, versioning, loop prevention, and schedule calculation.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { IndexStore } = require('../src/index-store');
const {
  AutoBackup,
  DEFAULT_EXCLUSIONS,
  isExcluded,
  decideBackupAction,
  globMatches,
  nextRunTime,
  versionedPath,
} = require('../src/backup');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcxbackup-'));

class FakeTG {
  constructor() { this.peer = { id: 'main' }; this.uploads = []; this.deleted = []; this.nextId = 1; }
  novoEnvio({ nome, ref }) {
    const chunks = [];
    return {
      async escrever(b) { chunks.push(Buffer.from(b)); },
      concluir: async (caption) => {
        const data = Buffer.concat(chunks);
        const msgId = this.nextId++;
        this.uploads.push({ msgId, nome, ref, caption, data });
        return { msgId, size: data.length };
      },
      cancelar() {},
    };
  }
  async deleteMessages(ids) { this.deleted.push(...ids); }
}

(async () => {
  // 1) glob matching & exclusions (TeleDrive rules)
  assert.strictEqual(globMatches('**/*.tmp', 'a/b/c.tmp'), true);
  assert.strictEqual(globMatches('*.tmp', 'c.tmp'), true);
  assert.strictEqual(globMatches('*.tmp', 'a/c.tmp'), false);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/file.tmp', relPath: 'file.tmp', sizeBytes: 10 }, DEFAULT_EXCLUSIONS), true);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/node_modules/pkg/index.js', relPath: 'node_modules/pkg/index.js', sizeBytes: 10 }, DEFAULT_EXCLUSIONS), true);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/.secret/a.txt', relPath: '.secret/a.txt', sizeBytes: 10, isHidden: true }, DEFAULT_EXCLUSIONS, { excludeHidden: true }), true);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/.env', relPath: '.env', sizeBytes: 10, isHidden: true }, [], { excludeHidden: false }), false);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/clip.mp4', relPath: 'clip.mp4', sizeBytes: 100, mimeType: 'video/mp4' }, ['mime:video/']), true);
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/big.bin', relPath: 'big.bin', sizeBytes: 500 }, [], { maxFileSizeBytes: 100 }), 'too_large');
  assert.strictEqual(isExcluded({ absolutePath: 'C:/docs/photo.jpg', relPath: 'photo.jpg', sizeBytes: 50, mimeType: 'image/jpeg' }, DEFAULT_EXCLUSIONS), false);
  console.log('OK: exclusions and glob matching');

  // 2) DecideBackupActionUseCase parity (mtime+size shortcut, hash fallback when only mtime changes)
  let hashCalls = 0;
  const cand = { absolutePath: 'C:/docs/a.txt', relPath: 'a.txt', sizeBytes: 5, modifiedAt: 1000 };
  const rec = { sizeBytes: 5, modifiedAt: 1000, contentHash: 'abc' };
  let d = await decideBackupAction(cand, rec, [], {}, async () => { hashCalls++; return 'abc'; });
  assert.strictEqual(d.decision, 'SKIP_UNCHANGED');
  assert.strictEqual(hashCalls, 0, 'does not hash when size and mtime match');

  d = await decideBackupAction({ ...cand, modifiedAt: 2000 }, rec, [], {}, async () => { hashCalls++; return 'abc'; });
  assert.strictEqual(d.decision, 'SKIP_UNCHANGED');
  assert.strictEqual(hashCalls, 1, 'hashes once when mtime changed with same size');

  d = await decideBackupAction({ ...cand, modifiedAt: 2000 }, rec, [], {}, async () => 'different');
  assert.strictEqual(d.decision, 'BACKUP');
  console.log('OK: change detection and hash shortcut');

  // 3) versioned path & schedule calculation
  const vp = versionedPath('/Backups/Docs/report.pdf', new Date('2026-05-01T08:09:10').getTime());
  assert.strictEqual(vp, '/Backups/Docs/.versions/report_2026-05-01_080910.pdf');
  const now = new Date('2026-05-01T02:00:00').getTime();
  const daily = nextRunTime({ enabled: true, folders: ['C:/Docs'], mode: 'daily', dailyTime: '03:00', lastRunAt: null }, now);
  assert.ok(daily > now && daily - now <= 2 * 3600 * 1000);
  assert.strictEqual(nextRunTime({ enabled: false, folders: ['C:/Docs'], mode: 'interval', intervalMin: 15 }, now), null);
  console.log('OK: versioning path and scheduling');

  // 4) end-to-end AutoBackup run: upload, skip unchanged, cross-path dedup, keep versions, exclude, loop guard
  const srcDir = path.join(tmp, 'src-docs');
  const dataDir = path.join(tmp, 'data');
  fs.mkdirSync(path.join(srcDir, 'node_modules'), { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'hello.txt'), 'HELLO WORLD');
  fs.writeFileSync(path.join(srcDir, 'copy.txt'), 'HELLO WORLD'); // duplicate bytes
  fs.writeFileSync(path.join(srcDir, 'temp.tmp'), 'IGNORE');
  fs.writeFileSync(path.join(srcDir, 'node_modules', 'dep.js'), 'IGNORE');
  fs.writeFileSync(path.join(srcDir, 'empty.txt'), '');

  const tg = new FakeTG();
  const index = new IndexStore(path.join(dataDir, 'indice.json'));
  const engine = {
    dataDir,
    config: {},
    tg,
    index,
    pastas: { canalPara: async () => null },
    mounter: { letter: 'T' },
    _pastaCache: () => dataDir,
    saveConfig(c) { this.config = c; },
    log() {},
    _emit() {},
    async apagarOrfas(parts) { await tg.deleteMessages(parts.map((p) => p.msgId)); },
  };
  const bk = new AutoBackup(engine);

  // loop prevention
  assert.throws(() => bk.addFolder('T:\\Backups'), /Telecloudx drive/);
  assert.throws(() => bk.addFolder(dataDir), /internal data/);

  bk.addFolder(srcDir);
  let info = await bk.runNow('manual');
  assert.strictEqual(info.session.uploaded, 2, 'uploads hello.txt and empty.txt (copy.txt deduped)');
  assert.strictEqual(tg.uploads.length, 1, 'only 1 non-empty file sent to Telegram (duplicate linked, empty=0 parts)');
  assert.ok(index.get('/Backups/src-docs/hello.txt'));
  assert.ok(index.get('/Backups/src-docs/copy.txt'));
  assert.ok(index.get('/Backups/src-docs/empty.txt'));
  assert.ok(!index.get('/Backups/src-docs/temp.tmp'));
  assert.ok(!index.get('/Backups/src-docs/node_modules/dep.js'));

  // re-run with no changes -> 0 uploads
  info = await bk.runNow('manual');
  assert.strictEqual(info.session.uploaded, 0);
  assert.strictEqual(tg.uploads.length, 1);

  // keep previous versions when file changes
  bk.saveConfig({ versioning: 'keep' });
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(path.join(srcDir, 'hello.txt'), 'UPDATED CONTENT');
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(srcDir, 'hello.txt'), future, future);
  info = await bk.runNow('manual');
  assert.strictEqual(info.session.uploaded, 1);
  assert.strictEqual(tg.uploads.length, 2);
  const versions = index.list('/Backups/src-docs/.versions');
  assert.strictEqual(versions.length, 1, 'previous version archived in .versions');
  console.log('OK: end-to-end backup, dedup, exclusions, loop guard, and versioning');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('ALL OK');
})().catch((e) => { console.error('FAIL:', e); process.exit(1); });

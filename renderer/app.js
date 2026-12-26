// Telecloudx interface (no Node: only window.api via preload)
const $ = (id) => document.getElementById(id);
const api = window.api;
let estado = null;
let telaAtual = 'unidade';
let aba = 'qr';
let qrPedido = false;
let editandoChave = false;

// Theme boot (avoids flash without needing inline script under CSP)
function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('telecloudx-theme', t); } catch {}
  $('btThemeDark')?.classList.toggle('ativo', t === 'dark');
  $('btThemeLight')?.classList.toggle('ativo', t === 'light');
  const thumb = $('themeThumb');
  if (thumb) thumb.style.transform = t === 'light' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)';
  if ($('optTheme') && document.activeElement !== $('optTheme')) $('optTheme').value = t;
}
try {
  const savedTheme = localStorage.getItem('telecloudx-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') applyTheme(savedTheme);
} catch {}

async function switchTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  applyTheme(t);
  await chamar(null, 'setTheme', t);
}

const fmt = (b) => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return (b / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
};

function toast(msg, erro) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (erro ? ' erro' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('oculto'), erro ? 7000 : 3500);
}

async function chamar(botao, fn, ...args) {
  if (botao) botao.disabled = true;
  const erroEl = botao && botao.closest('.cartao') ? botao.closest('.cartao').querySelector('.erro-inline') : null;
  if (erroEl) erroEl.classList.add('oculto');
  try {
    const r = await api[fn](...args);
    if (!r.ok) {
      toast(r.error, true);
      if (erroEl) { erroEl.textContent = r.error; erroEl.classList.remove('oculto'); }
      return null;
    }
    return r.data === undefined ? true : r.data;
  } finally {
    if (botao) botao.disabled = false;
  }
}

function mostrar(id) {
  for (const s of document.querySelectorAll('.tela')) s.classList.toggle('oculto', s.id !== id);
}

function syncNavThumb() {
  const container = $('sideNav');
  const thumb = $('navThumb');
  if (!container || !thumb || container.classList.contains('oculto')) return;
  const active = container.querySelector('.nav.ativo');
  if (!active || active.classList.contains('oculto')) { thumb.style.opacity = '0'; return; }
  const cRect = container.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  if (!aRect.height) { thumb.style.opacity = '0'; return; }
  thumb.style.opacity = '1';
  thumb.style.height = `${aRect.height}px`;
  thumb.style.transform = `translate3d(0, ${aRect.top - cRect.top - container.clientTop}px, 0)`;
}

function syncSegThumb(containerSelector, activeSelector, thumbId) {
  const container = document.querySelector(containerSelector);
  const thumb = $(thumbId);
  if (!container || !thumb || container.classList.contains('oculto')) return;
  const active = container.querySelector(activeSelector);
  if (!active || active.classList.contains('oculto')) { thumb.style.opacity = '0'; return; }
  const cRect = container.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  if (!aRect.width) { thumb.style.opacity = '0'; return; }
  thumb.style.opacity = '1';
  thumb.style.width = `${aRect.width}px`;
  thumb.style.transform = `translate3d(${aRect.left - cRect.left - container.clientLeft - 4}px, 0, 0)`;
}

function syncAllThumbs() {
  requestAnimationFrame(() => {
    syncNavThumb();
    syncSegThumb('#abas', '.aba.ativo', 'abaThumb');
  });
}
window.addEventListener('resize', syncAllThumbs);

function goToScreen(tela) {
  telaAtual = tela;
  document.querySelectorAll('.nav').forEach((x) => x.classList.toggle('ativo', x.dataset.tela === tela));
  if (tela === 'opcoes') carregarOpcoes();
  if (tela === 'sync' && !conversas) carregarConversas();
  if (estado) render(estado);
}

function render(s) {
  estado = s;
  if (s.theme) applyTheme(s.theme);
  const logado = s.status === 'conectado' || s.status === 'montado';
  if (s.versao) $('versaoApp').textContent = 'v' + s.versao;

  document.body.classList.toggle('signed-out', !logado);
  $('sidebar').classList.toggle('oculto', !logado);
  document.querySelector('nav').classList.toggle('oculto', !logado);
  document.querySelectorAll('.nav').forEach((b) => b.classList.remove('oculto'));

  $('usuario').innerHTML = s.user ? `<b></b>` : '';
  if (s.user) $('usuario').querySelector('b').textContent = s.user.name || s.user.phone;

  const semChave = !s.hasApi;
  const publico = s.variante === 'public';
  const formChave = semChave || editandoChave;
  $('semChave').classList.toggle('oculto', !semChave);
  $('telaLogin').classList.toggle('modo-chave', semChave);

  if (!logado) {
    telaAtual = 'unidade';
    mostrar('telaLogin');
    $('passoChave').classList.toggle('oculto', !formChave);
    $('btCancelarChave').classList.toggle('oculto', !editandoChave);
    $('linhaTrocarChave').classList.toggle('oculto', !(publico && !formChave));
    const reconectando = s.status === 'reconectando';
    $('passoReconectando').classList.toggle('oculto', !reconectando);
    $('dicaReconectando').textContent = s.semRede
      ? 'No internet, or Telegram did not answer. Retrying on its own… (your login is still saved)'
      : 'Using your saved login. No need to scan again.';
    const inicio = s.status === 'desconectado' || s.status === 'aguardando-qr';
    $('abas').classList.toggle('oculto', !inicio || formChave);
    $('passoQr').classList.toggle('oculto', formChave || !(inicio && aba === 'qr'));
    $('passoTel').classList.toggle('oculto', formChave || !(inicio && aba === 'tel'));
    $('passoCod').classList.toggle('oculto', s.status !== 'aguardando-codigo');
    $('passoSenha').classList.toggle('oculto', s.status !== 'aguardando-senha');
    document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativo', x.dataset.aba === aba));
    if (s.qr) { $('qrImg').src = s.qr.dataUrl; $('qrCarregando').classList.add('oculto'); }
    else { $('qrImg').removeAttribute('src'); $('qrCarregando').classList.remove('oculto'); }
    if (s.hasApi && !formChave && aba === 'qr' && s.status === 'desconectado' && !qrPedido) { qrPedido = true; api.qrIniciar(); }
    if (s.status === 'aguardando-qr') qrPedido = true;
  } else {
    qrPedido = false;
    mostrar({ unidade: 'telaUnidade', backup: 'telaBackup', sync: 'telaSync', opcoes: 'telaOpcoes', registro: 'telaRegistro' }[telaAtual] || 'telaUnidade');
    document.querySelectorAll('.nav').forEach((x) => x.classList.toggle('ativo', x.dataset.tela === telaAtual));
    renderSync(s.sync);
    renderBackup(s.backup);
  }

  // drive panel & sidebar status card
  const m = s.mounted;
  $('disco').classList.toggle('montado', !!m);
  $('discoTitulo').textContent = m ? `Telecloudx (${m.letter}:)` : 'Telecloudx';
  $('discoSub').textContent = m ? 'Mounted — open it in File Explorer like a normal drive' : (logado ? 'Ready to mount' : 'Disconnected');
  $('discoBadgeTxt').textContent = m ? 'Live' : (logado ? 'Ready' : (s.status === 'reconectando' ? 'Connecting' : 'Offline'));
  $('liveStatusDot').className = 'live-dot' + (m ? ' online' : logado ? ' ready' : s.status === 'reconectando' ? ' pulse-mono' : '');
  $('discoBarraFill').style.width = m ? '100%' : (logado ? '40%' : '8%');
  $('discoUso').textContent = `${fmt(s.stats.bytes)} used · unlimited space`;

  $('sideDriveTitle').textContent = m ? `Drive ${m.letter}: Live` : (logado ? 'Drive Ready' : 'Offline');
  $('sideDriveDot').className = 'live-dot' + (m ? ' online' : '');
  const extraQ = s.activityQueuedExtra || 0;
  const activeCount = (s.activity || []).length + extraQ;
  $('sideDriveSub').textContent = activeCount
    ? `${activeCount.toLocaleString('en-US')} transfer${activeCount === 1 ? '' : 's'} running`
    : `${fmt(s.stats.bytes)} · ${s.stats.files.toLocaleString('en-US')} files`;
  $('btSideDriveAction').textContent = m ? 'Open in Explorer' : 'Mount drive';

  $('btMontar').classList.toggle('oculto', !!m);
  $('btAbrir').classList.toggle('oculto', !m);
  $('btDesmontar').classList.toggle('oculto', !m);
  $('letra').disabled = !!m;
  const sel = $('letra');
  const letras = [...new Set([...(m ? [m.letter] : []), ...s.freeLetters])].sort();
  const atual = m ? m.letter : (sel.value || s.letter);
  if (sel.dataset.l !== letras.join()) {
    sel.innerHTML = letras.map((L) => `<option value="${L}">${L}:</option>`).join('');
    sel.dataset.l = letras.join();
  }
  sel.value = letras.includes(atual) ? atual : (letras.includes(s.letter) ? s.letter : letras[letras.length - 1] || '');
  $('nArq').textContent = s.stats.files.toLocaleString('en-US');
  $('nPastas').textContent = s.stats.dirs.toLocaleString('en-US');
  $('nUso').textContent = fmt(s.stats.bytes);
  $('nModo').textContent = m ? (m.mode === 'rclone' ? 'Full' : 'Native') : '—';
  $('avisoWinfsp').classList.toggle('oculto', s.winfsp);
  if (s.channel) $('nomeCanal').textContent = s.channel.title;

  const mi = s.miniaturas;
  const thumbTxt = !mi || !mi.ligado ? 'Off.' : !s.mounted ? 'Starts when the drive is mounted.'
    : mi.total ? `${mi.feitos.toLocaleString('en-US')} of ${mi.total.toLocaleString('en-US')} ready${mi.rodando ? ' — preparing…' : mi.feitos >= mi.total ? ' ✓' : ''}` : (mi.ativo ? 'Starting…' : '');
  $('infoMiniaturas').textContent = thumbTxt;
  $('liveThumbText').textContent = thumbTxt || 'Waiting for drive mount…';
  const thumbPct = mi && mi.total ? Math.min(100, Math.round((mi.feitos / mi.total) * 100)) : 0;
  $('liveThumbPct').textContent = `${thumbPct}%`;
  $('liveThumbFill').style.width = `${thumbPct}%`;

  const cacheTxt = s.previas ? `In use: ${fmt(s.previas.bytes)} of ${fmt(s.previas.limite)} (${s.previas.arquivos.toLocaleString('en-US')} previews)` : (s.cachePreviasMB === 0 ? 'Off: nothing is stored on disk.' : 'Ready to cache previews.');
  $('infoPrevias').textContent = cacheTxt;
  $('liveCacheText').textContent = cacheTxt;
  const cachePct = s.previas && s.previas.limite ? Math.min(100, Math.round((s.previas.bytes / s.previas.limite) * 100)) : 0;
  $('liveCachePct').textContent = `${cachePct}%`;
  $('liveCacheFill').style.width = `${cachePct}%`;

  $('infoPastaCache').textContent = s.pastaCache || '';
  $('transferCountPill').textContent = activeCount ? `${activeCount.toLocaleString('en-US')} active` : 'Idle';
  const lastLog = s.log && s.log.length ? s.log[s.log.length - 1] : '';
  $('liveLogLine').textContent = lastLog || 'Waiting for drive activity…';
  renderCifra(s.cifra);
  renderChave(s.apiKey);

  const fmtEta = (bytesLeft, bps) => {
    if (!bps || bps < 1024 || bytesLeft <= 0) return '';
    const sec = Math.ceil(bytesLeft / bps);
    if (sec < 60) return `${sec}s left`;
    const m2 = Math.floor(sec / 60), s2 = sec % 60;
    return m2 < 60 ? `${m2}m ${s2}s left` : `${Math.floor(m2 / 60)}h ${m2 % 60}m left`;
  };
  const at = $('atividade');
  if (!s.activity.length) at.innerHTML = '<p class="vazio">No transfers right now.</p>';
  else {
    at.innerHTML = '';
    for (const a of s.activity) {
      const pct = a.total ? Math.min(100, (a.done / a.total) * 100) : 0;
      const el = document.createElement('div');
      el.className = 'item';
      const label = a.type === 'enviando' ? 'Uploading' : a.type === 'baixando' ? 'Downloading' : a.type;
      const metaParts = [a.total ? `${fmt(a.done)} / ${fmt(a.total)} (${Math.round(pct)}%)` : fmt(a.done)];
      if (a.speed > 0) metaParts.push(`${fmt(a.speed)}/s`);
      const eta = a.total && a.speed > 0 ? fmtEta(a.total - a.done, a.speed) : '';
      if (eta) metaParts.push(eta);
      else if (a.status && a.status !== 'Uploading') metaParts.push(a.status);
      const isIndeterminate = !a.total || a.status === 'Queued' || a.status === 'Preparing…' || (a.status && a.status.startsWith('Finalizing'));
      el.innerHTML = `<span class="tipo"></span><span class="nome"></span><span class="medida"></span>${a.cancelavel ? '<button class="sec cancelar" type="button">Cancel</button>' : '<span></span>'}<div class="barra"><i style="width:${isIndeterminate ? '36%' : pct.toFixed(1) + '%'}" class="${isIndeterminate ? 'anda' : ''}"></i></div>`;
      el.children[0].textContent = a.status === 'Queued' ? 'Queued' : label;
      el.children[1].textContent = a.name;
      el.children[2].textContent = metaParts.join(' · ');
      const bt = el.querySelector('.cancelar');
      if (bt) bt.onclick = () => chamar(null, 'cancelarTransferencia', a.id);
      at.appendChild(el);
    }
    if (extraQ > 0) {
      const more = document.createElement('p');
      more.className = 'vazio';
      more.textContent = `+ ${extraQ.toLocaleString('en-US')} more queued in background`;
      at.appendChild(more);
    }
  }
  const log = $('log');
  const fim = log.scrollTop + log.clientHeight >= log.scrollHeight - 10;
  log.textContent = s.log.join('\n');
  if (fim) log.scrollTop = log.scrollHeight;
  syncAllThumbs();
}

// ---------- navigation, window controls & theme events ----------
$('btWinClose').onclick = () => api.windowClose();
$('btWinMinimize').onclick = () => api.windowMinimize();
$('btWinMaximize').onclick = () => api.windowMaximize();
$('desktopTitlebar').addEventListener('dblclick', (e) => {
  if (!e.target.closest('button')) api.windowMaximize();
});
document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => goToScreen(b.dataset.tela)));
$('btThemeDark').onclick = () => switchTheme('dark');
$('btThemeLight').onclick = () => switchTheme('light');
$('btThemeFloat').onclick = () => switchTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
$('btSideDriveAction').onclick = () => {
  if (estado && estado.mounted) api.abrirUnidade();
  else $('btMontar').click();
};
$('btDriveBackupOpen').onclick = () => goToScreen('backup');
$('btDriveBackupNow').onclick = async () => {
  if (!estado || !estado.backup || !estado.backup.folders.length) return goToScreen('backup');
  if (await chamar($('btDriveBackupNow'), 'backupStart')) toast('Auto Backup started.');
};

// ---------- login ----------
function normalizaTelefone(p) {
  let s = String(p || '').trim();
  let d = s.replace(/[^0-9]/g, '');
  if (s.startsWith('00')) d = d.slice(2);
  if (d.length < 8) return null;
  return '+' + d;
}

const previa = () => {
  const v = $('tel').value.trim();
  const n = normalizaTelefone(v);
  $('telPrevia').textContent = v ? (n ? 'The code will be sent to: ' + n : 'Incomplete number: include the country code, e.g. +1 555 000 0000.') : '';
};
$('tel').addEventListener('input', previa);
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => {
  aba = b.dataset.aba;
  document.querySelectorAll('.aba').forEach((x) => {
    const active = x === b;
    x.classList.toggle('ativo', active);
    x.setAttribute('aria-selected', String(active));
  });
  if (aba === 'tel') { api.qrCancelar(); setTimeout(() => $('tel').focus(), 50); }
  else qrPedido = false;
  if (estado) render(estado);
  syncAllThumbs();
}));
api.aoErro((m) => { toast(m, true); qrPedido = aba === 'qr'; setTimeout(() => { qrPedido = false; if (estado) render(estado); }, 5000); });
$('btCodigo').onclick = async () => {
  const r = await chamar($('btCodigo'), 'enviarCodigo', $('tel').value);
  if (r) { $('dicaCod').textContent = r.viaApp ? 'The code arrived in the Telegram app (chat "Telegram").' : 'The code was sent by SMS.'; setTimeout(() => $('cod').focus(), 50); }
};
$('btVoltarTel').onclick = () => { aba = 'tel'; render({ ...estado, status: 'desconectado' }); };
$('btEntrar').onclick = async () => {
  const r = await chamar($('btEntrar'), 'entrar', $('cod').value);
  if (r && !r.needPassword) toast('Signed in! Mounting the drive…');
  if (r && r.needPassword) setTimeout(() => $('senha').focus(), 50);
};
$('btSenha').onclick = async () => {
  const r = await chamar($('btSenha'), 'senha', $('senha').value);
  $('senha').value = '';
  if (r) toast('Signed in! Mounting the drive…');
};
for (const [inp, bt] of [['tel', 'btCodigo'], ['cod', 'btEntrar'], ['senha', 'btSenha']]) {
  $(inp).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(bt).click(); });
}

$('btMontar').onclick = async () => {
  toast('Mounting the drive…');
  if (await chamar($('btMontar'), 'montar', $('letra').value)) toast('Drive mounted! Open File Explorer.');
};
$('btAbrir').onclick = () => api.abrirUnidade();
$('btOutraConta').onclick = () => { qrPedido = false; api.pararReconexao(); };
$('btWinfsp').onclick = async () => { toast('Installing WinFsp… confirm the Windows prompt.'); if (await chamar($('btWinfsp'), 'instalarWinfsp')) toast('WinFsp installed!'); };
$('btDesmontar').onclick = () => chamar($('btDesmontar'), 'desmontar');
$('letra').addEventListener('focus', () => api.letras());

// ---------- Auto Backup ----------
let backupDraftDirty = false;
let backupExclusions = [];
let backupFoldersSig = '';

const quando = (t) => (t ? new Date(t).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }) : '');

function syncBackupScheduleFields() {
  const daily = $('backupMode').value === 'daily';
  $('backupIntervalWrap').classList.toggle('oculto', daily);
  $('backupTimeWrap').classList.toggle('oculto', !daily);
}

function renderExclusionChips() {
  const box = $('backupExclChips');
  if (!backupExclusions.length) {
    box.innerHTML = '<span class="vazio">No custom exclusions.</span>';
    return;
  }
  box.innerHTML = '';
  backupExclusions.forEach((pattern, idx) => {
    const chip = document.createElement('span');
    chip.className = 'excl-chip';
    chip.innerHTML = '<span></span><button type="button" aria-label="Remove exclusion">×</button>';
    chip.querySelector('span').textContent = pattern;
    chip.querySelector('button').onclick = () => {
      backupExclusions.splice(idx, 1);
      backupDraftDirty = true;
      renderExclusionChips();
    };
    box.appendChild(chip);
  });
}

function renderBackupFolders(list) {
  const sig = JSON.stringify(list || []);
  if (sig === backupFoldersSig) return;
  backupFoldersSig = sig;
  const el = $('backupFoldersList');
  if (!list || !list.length) {
    el.innerHTML = '<p class="vazio">No folders selected yet. Click Add folder to begin.</p>';
    return;
  }
  el.innerHTML = '';
  for (const f of list) {
    const row = document.createElement('div');
    row.className = 'folder-row';
    const meta = f.error ? `Error: ${f.error}`
      : f.lastRunAt ? `${f.files} scanned · ${f.skipped} skipped · ${quando(f.lastRunAt)}`
      : 'Waiting for first backup';
    row.innerHTML = '<div class="folder-row-info"><b></b><small></small><small class="meta"></small></div><button class="sec sm" type="button">Remove</button>';
    row.querySelector('b').textContent = f.name || f.path;
    row.querySelectorAll('small')[0].textContent = f.path;
    row.querySelector('.meta').textContent = meta;
    row.querySelector('button').onclick = async () => {
      if (await chamar(row.querySelector('button'), 'backupRemoveFolder', f.path)) toast('Folder removed from Auto Backup.');
    };
    el.appendChild(row);
  }
}

function renderBackup(bk) {
  if (!bk) return;
  const running = !!bk.running;
  const sess = bk.session || { scanned: 0, uploaded: 0, skipped: 0, failed: 0, totalBytes: 0, doneBytes: 0, currentFile: '', errors: [] };
  const pct = sess.totalBytes ? Math.min(100, Math.round((sess.doneBytes / sess.totalBytes) * 100)) : (running ? 12 : 0);

  // Drive compact strip
  $('driveBackupBadge').textContent = running ? `Running ${pct}%` : (bk.enabled ? 'On' : 'Off');
  $('driveBackupSub').textContent = running
    ? `Backing up ${sess.currentFile || 'files…'} (${sess.uploaded} uploaded)`
    : !bk.folders.length ? 'Select local folders to back up automatically to Telegram.'
    : bk.lastRunAt ? `${bk.folders.length} folder(s) · Last run ${quando(bk.lastRunAt)}${bk.nextRunAt ? ` · Next ${quando(bk.nextRunAt)}` : ''}`
    : `${bk.folders.length} folder(s) ready · Not backed up yet`;
  $('driveBackupProgWrap').classList.toggle('oculto', !running);
  $('driveBackupFill').style.width = `${pct}%`;
  $('btDriveBackupNow').disabled = running;

  // Dedicated Auto Backup screen
  if (document.activeElement !== $('optBackupEnabled')) $('optBackupEnabled').checked = !!bk.enabled;
  $('btBackupRun').classList.toggle('oculto', running);
  $('btBackupCancel').classList.toggle('oculto', !running);
  $('backupStatusTxt').textContent = running ? `Backing up… ${pct}%` : (bk.lastRunAt ? `Last backup: ${quando(bk.lastRunAt)}` : 'Ready');
  $('backupNextTxt').textContent = running
    ? `${fmt(sess.doneBytes)} of ${fmt(sess.totalBytes)}`
    : !bk.enabled ? 'Automatic backup is off.'
    : !bk.folders.length ? 'Add at least one folder below.'
    : bk.nextRunAt ? `Next scheduled backup: ${quando(Math.max(bk.nextRunAt, Date.now()))}` : '';
  $('bkScanned').textContent = String(sess.scanned || 0);
  $('bkUploaded').textContent = String(sess.uploaded || 0);
  $('bkSkipped').textContent = String(sess.skipped || 0);
  $('bkFailed').textContent = String(sess.failed || 0);
  $('backupBarWrap').classList.toggle('oculto', !running);
  $('backupBarFill').style.width = `${pct}%`;
  $('backupCurrentFile').classList.toggle('oculto', !running || !sess.currentFile);
  $('backupCurrentFile').textContent = sess.currentFile ? `Current: ${sess.currentFile}` : '';

  const errBox = $('backupErrors');
  const errs = sess.errors || [];
  errBox.classList.toggle('oculto', !errs.length);
  if (errs.length) {
    errBox.innerHTML = '';
    for (const msg of errs) {
      const line = document.createElement('div');
      line.textContent = msg;
      errBox.appendChild(line);
    }
  }

  renderBackupFolders(bk.folderInfo || []);

  if (!backupDraftDirty) {
    $('backupMode').value = bk.mode === 'daily' ? 'daily' : 'interval';
    const bi = $('backupInterval');
    if (![...bi.options].some((o) => Number(o.value) === Number(bk.intervalMin))) {
      bi.add(new Option(`${bk.intervalMin} minutes`, String(bk.intervalMin)));
    }
    bi.value = String(bk.intervalMin || 60);
    $('backupTime').value = bk.dailyTime || '03:00';
    $('backupVersioning').value = bk.versioning === 'keep' ? 'keep' : 'replace';
    $('backupMaxSize').value = String(bk.maxFileSizeMB || 0);
    $('backupExcludeHidden').checked = bk.excludeHidden !== false;
    backupExclusions = Array.isArray(bk.exclusions) ? bk.exclusions.slice() : [];
    renderExclusionChips();
    syncBackupScheduleFields();
  }
}

$('optBackupEnabled').onchange = async () => {
  if (await chamar(null, 'backupSaveConfig', { enabled: $('optBackupEnabled').checked })) {
    toast($('optBackupEnabled').checked ? 'Auto Backup enabled.' : 'Auto Backup paused.');
  }
};
$('btBackupAddFolder').onclick = async () => {
  const r = await chamar($('btBackupAddFolder'), 'backupPickFolder');
  if (r) toast('Folder added to Auto Backup.');
};
$('btBackupRun').onclick = async () => {
  if (await chamar($('btBackupRun'), 'backupStart')) toast('Auto Backup started.');
};
$('btBackupCancel').onclick = () => chamar($('btBackupCancel'), 'backupCancel');
for (const id of ['backupMode', 'backupInterval', 'backupTime', 'backupVersioning', 'backupMaxSize', 'backupExcludeHidden']) {
  $(id).addEventListener('input', () => { backupDraftDirty = true; syncBackupScheduleFields(); });
}
const addExclusion = () => {
  const v = $('backupExclInput').value.trim();
  if (!v) return;
  if (!backupExclusions.some((x) => x.toLowerCase() === v.toLowerCase())) {
    backupExclusions.push(v);
    backupDraftDirty = true;
    renderExclusionChips();
  }
  $('backupExclInput').value = '';
};
$('btBackupAddExcl').onclick = addExclusion;
$('backupExclInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addExclusion(); } });
$('btBackupSave').onclick = async () => {
  const patch = {
    enabled: $('optBackupEnabled').checked,
    mode: $('backupMode').value,
    intervalMin: Number($('backupInterval').value) || 60,
    dailyTime: $('backupTime').value || '03:00',
    versioning: $('backupVersioning').value === 'keep' ? 'keep' : 'replace',
    maxFileSizeMB: Math.max(0, Number($('backupMaxSize').value) || 0),
    excludeHidden: $('backupExcludeHidden').checked,
    exclusions: backupExclusions.slice(),
  };
  if (await chamar($('btBackupSave'), 'backupSaveConfig', patch)) {
    backupDraftDirty = false;
    toast('Backup settings saved.');
  }
};

// ---------- options ----------
let pastaCacheEscolhida;
const modoEscolhido = () => (document.querySelector('input[name=modoEnvio]:checked') || {}).value || 'cache';
const atualizaModo = () => $('lblCache').classList.toggle('oculto', modoEscolhido() !== 'cache');
document.querySelectorAll('input[name=modoEnvio]').forEach((r) => r.addEventListener('change', atualizaModo));
$('optTheme').onchange = () => switchTheme($('optTheme').value);

async function carregarOpcoes() {
  const o = await chamar(null, 'opcoes');
  if (!o) return;
  if (o.theme) applyTheme(o.theme);
  $('optAutoMount').checked = o.autoMount;
  $('optAutoStart').checked = o.autoStart;
  $('optCache').value = o.cacheSizeGB;
  $('optMiniaturas').checked = o.miniaturas;
  document.querySelectorAll('input[name=modoEnvio]').forEach((r) => { r.checked = r.value === o.modoEnvio; });
  const sel = $('optPrevias');
  if (![...sel.options].some((x) => Number(x.value) === o.cachePreviasMB)) sel.add(new Option(`${o.cachePreviasMB} MB`, String(o.cachePreviasMB)));
  sel.value = String(o.cachePreviasMB);
  pastaCacheEscolhida = undefined;
  $('infoPastaCache').textContent = o.pastaCache;
  atualizaModo();
}
$('btPastaCache').onclick = async () => {
  const p = await chamar($('btPastaCache'), 'escolherPastaCache');
  if (p) { pastaCacheEscolhida = p; $('infoPastaCache').textContent = p + ' (click Save)'; }
};
$('btPastaPadrao').onclick = () => { pastaCacheEscolhida = ''; $('infoPastaCache').textContent = 'Default folder (click Save)'; };
$('btSalvarOpc').onclick = async () => {
  const o = {
    theme: $('optTheme').value,
    autoMount: $('optAutoMount').checked,
    autoStart: $('optAutoStart').checked,
    cacheSizeGB: Number($('optCache').value),
    miniaturas: $('optMiniaturas').checked,
    modoEnvio: modoEscolhido(),
    cachePreviasMB: Number($('optPrevias').value),
  };
  if (pastaCacheEscolhida !== undefined) o.pastaCache = pastaCacheEscolhida;
  const r = await chamar($('btSalvarOpc'), 'salvarOpcoes', o);
  if (!r) return;
  pastaCacheEscolhida = undefined;
  toast(r.remontar === 'feito' ? 'Options saved. Drive remounted.' : r.remontar === 'depois' ? 'Options saved. Mode applies after current uploads.' : 'Options saved.');
  carregarOpcoes();
};

// ---------- Telegram app key ----------
function renderChave(k) {
  if (!k) return;
  $('chaveStatus').textContent = k.source === 'user' ? `Using your own key (api_id ${k.apiId}).`
    : k.source === 'builtin' ? `Using the key built into this copy (api_id ${k.apiId}).`
    : 'No app key yet: enter your own below to sign in.';
  $('chaveIntro').textContent = k.source === 'none'
    ? 'This build does not include an app key. Register your own at my.telegram.org and paste api_id and api_hash below.'
    : 'Telecloudx talks to Telegram using an api_id and api_hash registered at my.telegram.org.';
  $('chaveDetalhes').open = k.source !== 'builtin';
  $('btLimparChave').disabled = k.source !== 'user';
}
const recarregarEstado = () => chamar(null, 'estado').then((x) => x && render(x));
async function salvarChave(idEl, hashEl, botao, primeiraVez) {
  const id = $(idEl).value.trim();
  const hash = $(hashEl).value.trim();
  if (!id || !hash) return toast('Fill in both api_id and api_hash.', true);
  if (!primeiraVez && !confirm('Save this app key? If you are signed in, you will be signed out.')) return;
  const cartao = $(idEl).closest('.cartao');
  const erroEl = cartao && cartao.querySelector('.erro-inline');
  if (erroEl) erroEl.classList.add('oculto');
  const rotulo = botao && botao.textContent;
  if (primeiraVez && botao) { botao.disabled = true; botao.textContent = 'Checking with Telegram…'; }
  try {
    if (primeiraVez) {
      const r = await api.validarChaveApi(id, hash);
      if (!r.ok) {
        if (erroEl) { erroEl.textContent = r.error; erroEl.classList.remove('oculto'); }
        toast(r.error, true);
        return;
      }
    }
    if (await chamar(botao, 'salvarChaveApi', id, hash)) {
      $(idEl).value = ''; $(hashEl).value = '';
      toast('App key accepted. Scan the QR code to sign in.');
      editandoChave = false;
      telaAtual = 'unidade';
      qrPedido = false;
      carregarOpcoes();
      recarregarEstado();
    }
  } finally {
    if (primeiraVez && botao) { botao.disabled = false; if (rotulo) botao.textContent = rotulo; }
  }
}
$('btSalvarChave').onclick = () => salvarChave('apiId', 'apiHash', $('btSalvarChave'), false);
$('btSalvarChaveLogin').onclick = () => salvarChave('apiIdLogin', 'apiHashLogin', $('btSalvarChaveLogin'), !(estado && estado.hasApi));
$('btTrocarChave').onclick = () => { editandoChave = true; recarregarEstado(); };
$('btCancelarChave').onclick = () => { editandoChave = false; qrPedido = false; recarregarEstado(); };
$('btLimparChave').onclick = async () => {
  if (!confirm('Go back to the built-in app key? You will be signed out if logged in.')) return;
  if (await chamar($('btLimparChave'), 'limparChaveApi')) {
    toast('Back to the built-in key.');
    carregarOpcoes();
    recarregarEstado();
  }
};

// ---------- optional encryption ----------
function renderCifra(c) {
  if (!c) return;
  $('cifraNova').classList.toggle('oculto', c.existe);
  $('cifraDesbloq').classList.toggle('oculto', !c.precisaSenha);
  $('cifraAtiva').classList.toggle('oculto', !(c.existe && c.desbloqueada));
  if (document.activeElement !== $('optCifrar')) $('optCifrar').checked = c.ligado;
  $('cifraStatus').textContent = !c.existe ? 'Off.'
    : c.precisaSenha ? 'Encrypted files detected. Enter your password to unlock them.'
    : c.ligado ? 'On: new uploads are encrypted locally with AES-256.' : 'Off for new uploads (existing encrypted files still open).';
}
const limpaSenhas = () => ['cifraSenha1', 'cifraSenha2', 'cifraSenhaDesbloq', 'cifraAtual', 'cifraNova1', 'cifraNova2'].forEach((id) => { $(id).value = ''; });
$('btCifraLigar').onclick = async () => {
  if ($('cifraSenha1').value.length < 6) return toast('The password must be at least 6 characters.', true);
  if ($('cifraSenha1').value !== $('cifraSenha2').value) return toast('The two passwords do not match.', true);
  if (!confirm('Store this password safely. Without it encrypted files cannot be recovered. Turn on encryption?')) return;
  if (await chamar($('btCifraLigar'), 'cifraLigar', $('cifraSenha1').value)) { limpaSenhas(); toast('Encryption on.'); }
};
$('btCifraDesbloq').onclick = async () => {
  if (await chamar($('btCifraDesbloq'), 'cifraDesbloquear', $('cifraSenhaDesbloq').value)) { limpaSenhas(); toast('Encryption unlocked.'); }
};
$('optCifrar').onchange = async () => {
  const r = await chamar(null, $('optCifrar').checked ? 'cifraLigar' : 'cifraDesligar', '');
  if (r) toast($('optCifrar').checked ? 'New files will be encrypted.' : 'Encryption off for new uploads.');
};
$('btCifraTrocar').onclick = async () => {
  if ($('cifraNova1').value !== $('cifraNova2').value) return toast('The two new passwords do not match.', true);
  if (await chamar($('btCifraTrocar'), 'cifraTrocar', $('cifraAtual').value, $('cifraNova1').value)) { limpaSenhas(); toast('Password changed.'); }
};
$('btBackup').onclick = async () => { if (await chamar($('btBackup'), 'backup')) toast('Index saved to the channel.'); };
$('btDados').onclick = () => api.abrirDados();
$('btCopyLog').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('log').textContent || '');
    toast('Log copied to clipboard.');
  } catch {
    toast('Could not copy log.', true);
  }
};
$('btLimparPrevias').onclick = async () => { if (await chamar($('btLimparPrevias'), 'limparPrevias')) toast('Read cache cleared.'); };
$('btSair').onclick = async () => {
  if (!confirm('Sign out? The drive will be unmounted. Your files stay in the Telegram channel.')) return;
  await chamar($('btSair'), 'sair');
};

// ---------- sync ----------
let conversas = null;
function renderSync(sy) {
  if (!sy) return;
  const st = $('syncStatus');
  if (sy.rodando) {
    const p = sy.progresso;
    st.textContent = p ? `Syncing "${p.conversa}"… ${p.vistos} checked, ${p.novos} new` : 'Syncing…';
  } else if (sy.ultimo) st.textContent = `Last sync: ${quando(sy.ultimo)} · ${sy.marcadas} chat(s) selected`;
  else st.textContent = sy.marcadas ? `${sy.marcadas} chat(s) selected. Click Sync now.` : 'Not synced yet. Select chats below and click Sync now.';
  $('syncBarra').classList.toggle('oculto', !sy.rodando);
  $('btSincronizar').disabled = !!sy.rodando;
  if (document.activeElement !== $('optSyncAuto')) $('optSyncAuto').checked = sy.auto;
  if (!agendaMexida) {
    $('syncModo').value = sy.modo;
    const si = $('syncIntervalo');
    if (![...si.options].some((x) => Number(x.value) === sy.intervaloMin)) si.add(new Option(`${sy.intervaloMin} minutes`, String(sy.intervaloMin)));
    si.value = String(sy.intervaloMin);
    $('syncHorario').value = sy.horario;
    atualizaAgenda();
  }
  $('syncProxima').textContent = !sy.auto ? 'Automatic sync is off.' : !sy.marcadas ? 'Select at least one chat for automatic sync.' : sy.proxima ? `Next sync: ${quando(Math.max(sy.proxima, Date.now()))}` : '';
  desenharPastas(sy.pastas || []);
}
let pastasAssin = '';
function desenharPastas(lista) {
  const assin = JSON.stringify(lista);
  if (assin === pastasAssin) return;
  pastasAssin = assin;
  const el = $('listaPastas');
  if (!lista.length) { el.innerHTML = '<p class="vazio">No folders yet. Create a folder in the drive or a private channel on Telegram.</p>'; return; }
  el.innerHTML = '';
  for (const p of lista) {
    const row = document.createElement('div');
    row.className = 'conv';
    row.innerHTML = '<span class="t"></span><span class="tag"></span>';
    row.querySelector('.t').textContent = p.path.slice(1) + (p.title && p.title !== p.path.slice(1) ? ` (channel "${p.title}")` : '');
    row.querySelector('.tag').textContent = p.apagado ? 'deleted on Telegram' : p.off ? 'out of drive' : `${p.arquivos} file(s)`;
    if (p.off && !p.apagado) {
      const b = document.createElement('button');
      b.className = 'sec'; b.type = 'button'; b.textContent = 'Bring back';
      b.onclick = async () => { if (await chamar(b, 'reativarPasta', p.chave)) toast('Folder restored.'); };
      row.appendChild(b);
    }
    if (p.off || p.apagado) {
      const f = document.createElement('button');
      f.className = 'sec'; f.type = 'button'; f.textContent = 'Remove';
      f.onclick = async () => {
        if (!confirm(`Remove "${p.path.slice(1)}" from this list? The Telegram channel is not touched.`)) return;
        if (await chamar(f, 'esquecerPasta', p.chave)) toast('Removed from list.');
      };
      row.appendChild(f);
    }
    el.appendChild(row);
  }
}
const rotulo = { salvas: 'Saved Messages', canal: 'Channel', grupo: 'Group' };
function desenharConversas() {
  const lista = $('listaConv');
  const f = $('filtroConv').value.trim().toLowerCase();
  lista.innerHTML = '';
  const mostrarLista = conversas.filter((c) => !f || c.title.toLowerCase().includes(f));
  if (!mostrarLista.length) { lista.innerHTML = '<p class="vazio">No chats found.</p>'; return; }
  for (const c of mostrarLista) {
    const el = document.createElement('label');
    el.className = 'conv';
    el.innerHTML = '<input type="checkbox"><span class="t"></span><span class="tag"></span>';
    el.querySelector('input').checked = c.on;
    el.querySelector('input').onchange = (e) => { c.on = e.target.checked; };
    el.querySelector('.t').textContent = c.title;
    el.querySelector('.tag').textContent = [rotulo[c.kind], c.kind !== 'salvas' && c.criador ? 'yours' : '', c.jaSincronizada ? 'synced' : ''].filter(Boolean).join(' · ');
    lista.appendChild(el);
  }
}
async function carregarConversas() {
  $('listaConv').innerHTML = '<p class="vazio">Loading your chats…</p>';
  const r = await chamar(null, 'conversas');
  if (!r) { $('listaConv').innerHTML = '<p class="vazio">Could not load the chats.</p>'; return; }
  conversas = r;
  desenharConversas();
}
const escolha = () => (conversas || []).map(({ key, title, kind, ref, on }) => ({ key, title, kind, ref, on }));
$('filtroConv').addEventListener('input', () => conversas && desenharConversas());
$('btMarcarMeus').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = c.kind === 'salvas' || c.criador; }); desenharConversas(); };
$('btDesmarcar').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = false; }); desenharConversas(); };
$('btSalvarConv').onclick = async () => { if (conversas && await chamar($('btSalvarConv'), 'salvarSync', { conversas: escolha() })) toast('Selection saved.'); };
$('optSyncAuto').onchange = () => chamar(null, 'salvarSync', { conversas: [], auto: $('optSyncAuto').checked });
let agendaMexida = false;
function atualizaAgenda() {
  $('lblIntervalo').classList.toggle('oculto', $('syncModo').value !== 'intervalo');
  $('lblHorario').classList.toggle('oculto', $('syncModo').value !== 'horario');
}
for (const id of ['syncModo', 'syncIntervalo', 'syncHorario']) $(id).addEventListener('input', () => { agendaMexida = true; atualizaAgenda(); });
$('btSalvarAgenda').onclick = async () => {
  const r = await chamar($('btSalvarAgenda'), 'salvarSync', { conversas: [], auto: $('optSyncAuto').checked, modo: $('syncModo').value, intervaloMin: Number($('syncIntervalo').value), horario: $('syncHorario').value });
  if (r) { agendaMexida = false; toast($('syncModo').value === 'horario' ? `Schedule saved: every day at ${$('syncHorario').value}.` : 'Schedule saved.'); }
};
$('btSincronizar').onclick = async () => {
  if (conversas && !(await chamar($('btSincronizar'), 'salvarSync', { conversas: escolha() }))) return;
  if (conversas && !conversas.some((c) => c.on)) return toast('Select at least one chat.', true);
  if (await chamar($('btSincronizar'), 'sincronizar')) toast('Syncing… files appear in the Telegram folder.');
};
$('btBuscar').onclick = async () => {
  const r = await chamar($('btBuscar'), 'buscarMudancas');
  if (r !== null) toast(r === true ? 'Changes from the other computer applied.' : 'Everything is already up to date.');
};

api.aoMudarEstado(render);
chamar(null, 'estado').then((s) => s && render(s));

// --- newer version banner & full in-app GitHub updater (iTune Desktop style) ---
let updateResult = null;
let updateChecking = false;
let updateBusyAsset = '';
const downloadedUpdateAssets = new Set();

function renderAboutModal() {
  const latest = updateResult && updateResult.latestRelease;
  $('aboutLatestTag').textContent = latest ? latest.tag : (updateChecking ? 'Checking…' : 'No release found');
  $('aboutReleaseName').textContent = latest ? (latest.name || latest.tag) : 'Not published';
  $('aboutPublished').textContent = latest && latest.publishedAt ? new Date(latest.publishedAt).toLocaleDateString() : '—';
  $('aboutStatus').textContent = updateResult && updateResult.updateAvailable
    ? 'Update available'
    : updateChecking ? 'Checking…' : latest ? 'Up to date' : 'Release unavailable';

  const hasUpdate = Boolean(latest && updateResult && updateResult.updateAvailable);
  $('aboutUpdateCard').classList.toggle('oculto', !hasUpdate);
  $('btAboutCheck').classList.toggle('oculto', hasUpdate);
  if (hasUpdate) {
    $('aboutUpdateTitle').textContent = latest.name || latest.tag;
    $('aboutUpdateNotes').textContent = latest.notes || 'No release notes were published.';
    const readyAsset = updateResult.downloadedAsset || null;
    $('btAboutInstall').classList.toggle('oculto', !readyAsset);
    if (readyAsset) {
      $('btAboutInstall').textContent = `Install Telecloudx ${latest.tag}`;
      $('btAboutInstall').onclick = async () => {
        const res = await api.updatesInstall(readyAsset);
        if (!res || !res.ok) setAboutMessage((res && res.error) || 'Could not launch installer.');
      };
    }
    const fallback = !readyAsset && (updateResult.downloadUnavailable || updateResult.downloadError);
    $('btAboutViewLatest').classList.toggle('oculto', !fallback);
    $('btAboutViewLatest').textContent = `View Telecloudx ${latest.tag} Release`;
  }
  $('btAboutCheck').disabled = updateChecking;
  $('btAboutCheck').textContent = updateChecking ? 'Checking GitHub…' : (latest ? 'Check Again' : 'Check for Updates');

  const list = $('aboutReleaseList');
  const releases = (updateResult && updateResult.releases) || [];
  list.innerHTML = '';
  if (!releases.length) {
    const empty = document.createElement('p');
    empty.className = 'vazio';
    empty.textContent = (updateResult && updateResult.error) || 'No GitHub release downloads are available yet.';
    list.appendChild(empty);
  } else {
    for (const rel of releases) {
      const det = document.createElement('details');
      det.className = 'about-release';
      const sum = document.createElement('summary');
      const meta = document.createElement('span');
      const strong = document.createElement('b');
      strong.textContent = rel.name || rel.tag;
      const small = document.createElement('small');
      small.textContent = rel.tag + (rel.publishedAt ? ` · ${new Date(rel.publishedAt).toLocaleDateString()}` : '');
      meta.appendChild(strong);
      meta.appendChild(small);
      sum.appendChild(meta);
      det.appendChild(sum);

      const notes = document.createElement('p');
      notes.className = 'about-release-notes';
      notes.textContent = rel.notes || 'No release notes were published.';
      det.appendChild(notes);

      const assetsBox = document.createElement('div');
      assetsBox.className = 'about-asset-list';
      if (!rel.assets || !rel.assets.length) {
        const p = document.createElement('p');
        p.className = 'dica';
        p.textContent = 'No downloadable files attached to this release.';
        assetsBox.appendChild(p);
      } else {
        for (const asset of rel.assets) {
          const row = document.createElement('div');
          row.className = 'about-asset';
          const info = document.createElement('div');
          const nameEl = document.createElement('b');
          nameEl.textContent = asset.name;
          const szEl = document.createElement('small');
          szEl.textContent = asset.size ? fmt(asset.size) : 'Size unavailable';
          info.appendChild(nameEl);
          info.appendChild(szEl);
          row.appendChild(info);

          const isDownloaded = downloadedUpdateAssets.has(asset.name) || (updateResult && updateResult.downloadedAsset === asset.name);
          const btn = document.createElement('button');
          btn.className = isDownloaded ? 'prim sm' : 'sec sm';
          btn.type = 'button';
          btn.disabled = Boolean(updateBusyAsset && updateBusyAsset !== asset.name);
          btn.textContent = updateBusyAsset === asset.name ? 'Downloading…' : (isDownloaded ? 'Install' : 'Download');
          btn.onclick = async () => {
            if (isDownloaded) {
              const r = await api.updatesInstall(asset.name);
              if (!r || !r.ok) setAboutMessage((r && r.error) || 'Could not open installer.');
              return;
            }
            updateBusyAsset = asset.name;
            setAboutMessage('');
            renderAboutModal();
            try {
              const r = await api.updatesDownload(rel.tag, asset.name);
              if (!r || !r.ok) {
                setAboutMessage((r && r.error) || 'The download could not be completed.');
              } else {
                downloadedUpdateAssets.add(asset.name);
                setAboutMessage(`Downloaded ${asset.name}. Click Install to launch it.`);
              }
            } finally {
              updateBusyAsset = '';
              $('aboutDownloadProg').classList.add('oculto');
              renderAboutModal();
            }
          };
          row.appendChild(btn);
          assetsBox.appendChild(row);
        }
      }
      det.appendChild(assetsBox);
      list.appendChild(det);
    }
  }
}

function setAboutMessage(msg) {
  const el = $('aboutMsg');
  el.textContent = msg || '';
  el.classList.toggle('oculto', !msg);
}

async function openAboutModal(autoCheck = false) {
  $('aboutModal').classList.remove('oculto');
  try {
    const info = await api.updatesGetInfo();
    if (info && info.version) {
      $('aboutVersion').textContent = info.version;
      $('aboutPlatform').textContent = `${info.platform} · ${info.architecture}`;
      $('aboutElectron').textContent = info.electron || '—';
      $('aboutChromium').textContent = info.chromium || '—';
    }
  } catch {}
  renderAboutModal();
  if (autoCheck || !updateResult) await runFullUpdateCheck();
}

function closeAboutModal() {
  $('aboutModal').classList.add('oculto');
}

async function runFullUpdateCheck() {
  if (updateChecking) return;
  updateChecking = true;
  setAboutMessage('');
  renderAboutModal();
  try {
    const r = await api.updatesCheck();
    updateResult = r || null;
    if (r && r.downloadedAsset) downloadedUpdateAssets.add(r.downloadedAsset);
    setAboutMessage((r && (r.downloadError || r.error)) || '');
  } catch (e) {
    setAboutMessage(e.message || 'Could not check GitHub releases.');
  } finally {
    updateChecking = false;
    $('aboutDownloadProg').classList.add('oculto');
    renderAboutModal();
  }
}

if (api.aoProgressoAtualizacao) {
  api.aoProgressoAtualizacao((p) => {
    if (!p) return;
    $('aboutDownloadProg').classList.remove('oculto');
    $('aboutDownloadLabel').textContent = `Downloading ${p.assetName || 'update'}`;
    const pct = p.totalBytes ? Math.min(100, Math.round((p.downloadedBytes / p.totalBytes) * 100)) : null;
    $('aboutDownloadPct').textContent = pct === null ? fmt(p.downloadedBytes || 0) : `${pct}%`;
    $('aboutDownloadFill').style.width = pct === null ? '36%' : `${pct}%`;
    $('aboutDownloadFill').classList.toggle('anda', pct === null);
  });
}

$('versaoApp').onclick = () => openAboutModal(false);
$('btAboutClose').onclick = closeAboutModal;
$('btAboutDone').onclick = closeAboutModal;
$('aboutModal').addEventListener('mousedown', (e) => { if (e.target === $('aboutModal')) closeAboutModal(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('aboutModal').classList.contains('oculto')) closeAboutModal(); });
$('btAboutCheck').onclick = runFullUpdateCheck;
$('btAboutViewLatest').onclick = () => api.updatesOpenReleases();
$('btAboutAllReleases').onclick = () => api.updatesOpenReleases();
$('btAboutRepo').onclick = () => api.updatesOpenRepository();

function mostrarAtualizacao(r) {
  const caixa = $('avisoAtualizacao');
  if (!caixa || !r || !r.disponivel) return;
  caixa.dataset.versao = r.versao;
  $('txtAtualizacao').textContent = `Version ${r.versao} is available — you have ${r.atual}.`;
  caixa.classList.remove('oculto');
}
async function checarAtualizacao(forcar = false, botao = null) {
  const r = await chamar(botao, 'verificarAtualizacao', forcar);
  if (!r) return;
  mostrarAtualizacao(r);
  if (forcar && !r.disponivel) toast(`You are on the latest version (v${r.atual}).`);
}
$('btChecarAtualizacao').onclick = () => openAboutModal(true);
$('btBaixarAtualizacao').onclick = () => chamar($('btBaixarAtualizacao'), 'abrirAtualizacao');
$('btIgnorarAtualizacao').onclick = async () => {
  const caixa = $('avisoAtualizacao');
  const versao = caixa.dataset.versao;
  caixa.classList.add('oculto');
  if (versao) await chamar(null, 'ignorarAtualizacao', versao);
};
checarAtualizacao();

// Used by build/verify-login-flow.js and build/verify-update-banner.js
export { render, salvarChave, checarAtualizacao };

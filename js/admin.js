import { CONFIG } from '../config.js';
import { listFolder, fetchFile, fetchJson, thumbUrl, parseFolderId, keyMissing, setAuth } from './drive.js';
import { loadModels, loadImage, facesInPhoto, encode } from './faces.js';
import { $, show, hide, saveBlob, humanTime } from './ui.js';
import qrcode from '../vendor/qrcode.mjs';
import { canSave, signedIn, signIn, saveIndex, prepare, isAdmin, email, signOut, accessToken } from './gsave.js';

const state = {
  folderId: '',
  driveImages: null,
  driveIndex: null,
  localFiles: [],
  entries: new Map(),
  running: false,
  paused: false,
  thumbsOk: true,
};
window.wpfAdmin = state;

if (keyMissing()) show('#keyWarn');

const saved = JSON.parse(localStorage.getItem('wpf-admin') || '{}');
$('#folderInput').value = saved.folder || '';
$('#titleInput').value = saved.title || '';

function remember() {
  localStorage.setItem('wpf-admin', JSON.stringify({ folder: $('#folderInput').value, title: $('#titleInput').value }));
}

function log(msg) {
  show('#logBox');
  const li = document.createElement('li');
  li.textContent = msg;
  $('#log').append(li);
}

function keyOf(e) { return e.id || e.n; }

function addEntries(list) {
  for (const e of list || []) state.entries.set(keyOf(e), e);
  updateSave();
}

function updateSave() {
  const n = state.entries.size;
  const faces = [...state.entries.values()].reduce((s, e) => s + e.f.length, 0);
  $('#saveBtn').disabled = !n;
  $('#driveSaveBtn').disabled = !n || !signedIn();
  $('#saveInfo').textContent = n ? `${n} photos, ${faces} faces in the list` : '';
}

async function checkFolder() {
  remember();
  state.folderId = parseFolderId($('#folderInput').value);
  updateLink();
  if (!state.folderId) { $('#folderInfo').textContent = 'That does not look like a Drive folder link.'; return false; }
  if (keyMissing()) { $('#folderInfo').textContent = 'Add the API key in config.js first.'; return false; }
  $('#folderInfo').textContent = 'Checking…';
  try {
    const { images, indexFile } = await listFolder(state.folderId, n => { $('#folderInfo').textContent = `Checking… ${n} photos`; });
    state.driveImages = images;
    state.driveIndex = indexFile;
    let msg = `Found ${images.length} photos.`;
    msg += indexFile ? ' A face list is already in the folder.' : ' No face list in the folder yet.';
    $('#folderInfo').textContent = msg;
    if (indexFile && $('#keepOld').checked && !state.entries.size) {
      try {
        const old = await fetchJson(indexFile.id);
        addEntries(old.photos);
        $('#oldInfo').textContent = `Using the face list from Drive (${old.photos?.length || 0} photos).`;
      } catch (e) { log(`Could not read the old face list: ${e.message}`); }
    }
    return true;
  } catch (e) {
    $('#folderInfo').textContent = e.message;
    return false;
  }
}

function relPath(file) {
  const p = file.webkitRelativePath || file.name;
  const parts = p.split('/');
  return parts.length > 1 ? parts.slice(1).join('/') : p;
}

$('#localFiles').addEventListener('change', e => {
  state.localFiles = [...e.target.files].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
  state.localFiles.sort((a, b) => relPath(a).localeCompare(relPath(b), undefined, { numeric: true }));
  const names = new Set(), dup = new Set();
  for (const f of state.localFiles) (names.has(f.name) ? dup : names).add(f.name);
  $('#localInfo').textContent = `${state.localFiles.length} photos selected` + (dup.size ? `, ${dup.size} file names repeat in different folders` : '');
});

$('#oldIndexFile').addEventListener('change', async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    const old = JSON.parse(await f.text());
    addEntries(old.photos);
    $('#oldInfo').textContent = `Loaded ${old.photos?.length || 0} photos from ${f.name}.`;
  } catch { $('#oldInfo').textContent = 'That file is not a face list.'; }
});

async function driveBlob(file, maxSide) {
  if (state.thumbsOk && file.thumbnailLink) {
    try {
      const r = await fetch(thumbUrl(file, maxSide), { mode: 'cors', referrerPolicy: 'no-referrer' });
      if (r.ok) return await r.blob();
    } catch { }
    state.thumbsOk = false;
    log('Drive previews could not be read here, so full photos are downloaded instead (slower).');
  }
  return fetchFile(file.id);
}

async function buildJobs() {
  const src = document.querySelector('input[name=src]:checked').value;
  const keepOld = $('#keepOld').checked;
  if (!keepOld) state.entries.clear();
  const has = k => keepOld && state.entries.has(k);
  if (src === 'local') {
    if (!state.localFiles.length) { alert('Choose the photo folder first.'); return null; }
    const byPath = state.driveImages ? new Map(state.driveImages.map(f => [f.path, f])) : null;
    return state.localFiles.map(f => {
      const n = relPath(f);
      const id = byPath?.get(n)?.id;
      return { n, id, skip: has(id) || has(n), load: () => Promise.resolve(f) };
    });
  }
  if (!state.driveImages && !(await checkFolder())) return null;
  const maxSide = +$('#maxSide').value;
  return state.driveImages.map(f => ({ n: f.path, id: f.id, skip: has(f.id) || has(f.path), load: () => driveBlob(f, maxSide) }));
}

async function run() {
  if (state.running) return;
  const jobs = await buildJobs();
  if (!jobs) return;
  const todo = jobs.filter(j => !j.skip);
  state.running = true;
  state.paused = false;
  $('#startBtn').disabled = true;
  $('#pauseBtn').disabled = false;
  $('#pauseBtn').textContent = 'Pause';
  let lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch { }
  $('#progressText').textContent = 'Loading the face models…';
  const backend = await loadModels('index');
  if (backend === 'cpu') log('This browser has no graphics acceleration, so scanning will be slow. Chrome on a laptop works best.');
  const groupMode = $('#groupMode').checked;
  const maxSide = +$('#maxSide').value;
  const t0 = performance.now();
  let done = 0, faces = 0;
  let next = todo[0] ? todo[0].load().catch(e => e) : null;
  for (let i = 0; i < todo.length; i++) {
    while (state.paused) await new Promise(r => setTimeout(r, 300));
    const job = todo[i];
    const blob = await next;
    next = todo[i + 1] ? todo[i + 1].load().catch(e => e) : null;
    try {
      if (blob instanceof Error) throw blob;
      const canvas = await loadImage(blob, maxSide);
      const found = await facesInPhoto(canvas, { groupMode });
      state.entries.set(job.id || job.n, { n: job.n, ...(job.id ? { id: job.id } : {}), f: found.map(x => encode(x.d)) });
      faces += found.length;
    } catch (e) {
      log(`${job.n}: ${e.message || e}`);
    }
    done++;
    const per = (performance.now() - t0) / 1000 / done;
    $('#bar').style.width = `${(100 * done / todo.length).toFixed(1)}%`;
    $('#progressText').textContent = `${done} of ${todo.length} photos · ${faces} faces · about ${humanTime(per * (todo.length - done))} left`;
    if (done % 10 === 0) updateSave();
  }
  const skipped = jobs.length - todo.length;
  $('#bar').style.width = '100%';
  $('#progressText').textContent = `Done: ${done} photos scanned, ${faces} faces found` + (skipped ? `, ${skipped} already in the list` : '') + '.';
  updateSave();
  if (done && canSave() && signedIn() && $('#autoSave').checked) await saveToDrive();
  else $('#progressText').textContent += ' Now do step 3.';
  lock?.release?.();
  state.running = false;
  $('#startBtn').disabled = false;
  $('#pauseBtn').disabled = true;
}

function buildIndex() {
  return {
    app: 'wedding-photo-finder',
    version: 1,
    created: new Date().toISOString(),
    folderId: state.folderId || undefined,
    photos: [...state.entries.values()],
  };
}

$('#saveBtn').onclick = () => {
  const idx = buildIndex();
  window.wpfLastIndex = idx;
  saveBlob(new Blob([JSON.stringify(idx)], { type: 'application/json' }), CONFIG.INDEX_FILE_NAME);
};

async function saveToDrive() {
  if (!state.folderId) { $('#driveSaveInfo').textContent = 'Add the Drive folder link in step 1 first.'; return; }
  if (!state.entries.size) return;
  $('#driveSaveBtn').disabled = true;
  $('#driveSaveInfo').textContent = 'Saving to Drive…';
  try {
    const idx = buildIndex();
    window.wpfLastIndex = idx;
    const r = await saveIndex(state.folderId, idx);
    $('#driveSaveInfo').textContent = `Saved to Drive at ${new Date().toLocaleTimeString()}: ${r.replaced ? 'updated' : 'created'} ${r.name} with ${idx.photos.length} photos. Guests can search them now.`;
  } catch (e) {
    $('#driveSaveInfo').textContent = `Could not save to Drive: ${e.message}. You can download it below instead.`;
  }
  updateSave();
}

function unlock() {
  setAuth(accessToken);
  hide('#keyWarn');
  hide('#gate');
  show('#adminBody');
  show('#driveSave');
  $('#manualHint').hidden = true;
  $('#who').textContent = email();
  show('#whoBar');
  updateSave();
}

async function gate() {
  $('#adminBody').hidden = true;
  show('#gate');
  if (await isAdmin()) return unlock();
  try {
    await prepare();
    $('#gateBtn').disabled = false;
  } catch {
    $('#gateInfo').textContent = 'Google sign-in could not load. Turn off ad blockers for this site and reload.';
  }
}

if (canSave()) {
  $('#gateBtn').onclick = async () => {
    $('#gateInfo').textContent = 'A Google sign-in window is opening…';
    try {
      await signIn('select_account');
      if (await isAdmin()) return unlock();
      $('#gateInfo').textContent = `${email()} is not an admin for this page. Sign in with the admin account.`;
      signOut();
    } catch (e) {
      $('#gateInfo').textContent = `Sign-in did not finish: ${e.message}`;
    }
  };
  $('#signOutBtn').onclick = () => { signOut(); location.reload(); };
  $('#driveSaveBtn').onclick = saveToDrive;
  gate();
} else {
  show('#adminBody');
}

$('#startBtn').onclick = run;
$('#pauseBtn').onclick = () => {
  state.paused = !state.paused;
  $('#pauseBtn').textContent = state.paused ? 'Resume' : 'Pause';
};
$('#checkBtn').onclick = checkFolder;
$('#folderInput').addEventListener('change', () => { state.driveImages = null; state.folderId = parseFolderId($('#folderInput').value); updateLink(); remember(); });
document.querySelectorAll('input[name=src]').forEach(r => r.addEventListener('change', () => {
  const local = document.querySelector('input[name=src]:checked').value === 'local';
  $('#localPick').hidden = !local;
  $('#localInfo').hidden = !local;
}));

function guestUrl() {
  const u = new URL('index.html', location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('f', state.folderId);
  const t = $('#titleInput').value.trim();
  if (t) u.searchParams.set('t', t);
  return u.toString();
}

function updateLink() {
  state.folderId ||= parseFolderId($('#folderInput').value);
  const ok = !!state.folderId;
  $('#guestLink').value = ok ? guestUrl() : '';
  $('#openGuest').href = ok ? guestUrl() : '#';
  $('#qrBtn').disabled = !ok;
  drawQr(ok ? guestUrl() : '');
}

async function drawQr(url) {
  await Promise.all(["700 64px 'Space Grotesk'", "600 54px Inter", "400 38px Inter"].map(f => document.fonts?.load(f).catch(() => { })));
  const c = $('#qr');
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0a1230';
  ctx.fillRect(0, 0, c.width, c.height);
  if (!url) return;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const size = 860, cell = Math.floor(size / (n + 8)), q = cell * (n + 8);
  const ox = (c.width - q) / 2, oy = 250;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(ox, oy, q, q);
  ctx.fillStyle = '#070c1d';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) ctx.fillRect(ox + (k + 4) * cell, oy + (r + 4) * cell, cell, cell);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#22d3ee';
  ctx.font = "600 30px 'Space Grotesk', sans-serif";
  ctx.fillText('LUCC · LEADING UNIVERSITY COMPUTER CLUB', c.width / 2, 70);
  ctx.fillStyle = '#edf2fc';
  ctx.font = "700 64px 'Space Grotesk', sans-serif";
  wrapText(ctx, $('#titleInput').value.trim() || CONFIG.DEFAULT_TITLE, c.width / 2, 160, 1080, 72);
  ctx.fillStyle = '#22d3ee';
  ctx.font = '600 54px Inter, system-ui, sans-serif';
  ctx.fillText('Scan to find your photos', c.width / 2, oy + q + 110);
  ctx.fillStyle = '#97a6cc';
  ctx.font = '38px Inter, system-ui, sans-serif';
  ctx.fillText('Take a selfie · see every photo you are in', c.width / 2, oy + q + 175);
  if (CONFIG.STUDIO_NAME) ctx.fillText(`Photos by ${CONFIG.STUDIO_NAME}`, c.width / 2, c.height - 60);
}

function wrapText(ctx, text, x, y, max, lh) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t;
  }
  lines.push(line);
  lines.slice(0, 2).forEach((l, i) => ctx.fillText(l, x, y + i * lh - (lines.length > 1 ? lh / 2 : 0)));
}

$('#titleInput').addEventListener('input', () => { remember(); updateLink(); });
$('#copyBtn').onclick = async () => {
  try { await navigator.clipboard.writeText($('#guestLink').value); $('#copyBtn').textContent = 'Copied'; }
  catch { $('#guestLink').select(); }
  setTimeout(() => { $('#copyBtn').textContent = 'Copy'; }, 1500);
};
$('#qrBtn').onclick = () => $('#qr').toBlob(b => saveBlob(b, 'guest-qr-code.png'));

updateLink();

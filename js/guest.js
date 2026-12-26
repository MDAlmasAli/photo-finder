import { CONFIG } from '../config.js';
import { listFolder, fetchFile, fetchJson, thumbUrl, viewUrl, parseFolderId, keyMissing } from './drive.js';
import { loadModels, loadImage, selfieFace, matchPhotos } from './faces.js';
import { $, show, hide, saveBlob, loadScript, humanSize } from './ui.js';
import * as server from './server.js';
import { openEditor } from './editor.js';

const params = new URLSearchParams(location.search);
const folderId = parseFolderId(params.get('f') || CONFIG.DEFAULT_FOLDER_ID);
const title = params.get('t') || CONFIG.DEFAULT_TITLE;
const T = CONFIG.MATCH_THRESHOLD;
const LEVELS = {
  strict: { t: T - 0.05, e: 0.36 },
  normal: { t: T, e: 0.4 },
  loose: { t: T + 0.06, e: 0.45 },
};

let photos = [];
let totalPhotos = 0;
let selfie = null;
let level = 'normal';
let shown = [];
let viewerAt = 0;
const picked = new Set();
const SERVER = server.useServer();
let hits = [];

$('#title').textContent = title;
document.title = title;
if (CONFIG.STUDIO_NAME) $('#footer').textContent = `Photos by ${CONFIG.STUDIO_NAME}`;

function fail(msg) {
  hide('#status');
  const box = $('#errorBox');
  box.textContent = msg;
  show(box);
}

async function startServer() {
  if (!folderId) return fail('This link has no photo folder. Please scan the QR code again.');
  try {
    const models = loadModels();
    $('#statusText').textContent = 'Getting the photos ready…';
    const ev = await server.info(folderId);
    if (!ev.ready) return fail('The photos are not ready for searching yet. Please try again a little later.');
    totalPhotos = ev.total;
    if (ev.newer > 0) {
      $('#newNote').textContent = ev.newer === 1 ? '1 newer photo is not searchable yet.' : `${ev.newer} newer photos are not searchable yet.`;
      show('#newNote');
    }
    $('#statusText').textContent = 'Loading the face finder…';
    await models;
    hide('#status');
    $('#photoCount').textContent = `${totalPhotos} photos to search`;
    $('#viewerDrive').hidden = true;
    show('#selfieStep');
  } catch (e) {
    console.error(e);
    fail(e.message || 'Something went wrong. Please reload the page.');
  }
}

async function start() {
  if (SERVER) return startServer();
  if (keyMissing()) return fail('This page is not set up yet: the Google API key is missing in config.js.');
  if (!folderId) return fail('This link has no photo folder. Please scan the QR code again.');
  try {
    const models = loadModels();
    $('#statusText').textContent = 'Getting the photo list…';
    const { images, indexFile } = await listFolder(folderId, n => {
      $('#statusText').textContent = `Getting the photo list… ${n}`;
    });
    if (!indexFile) return fail('The photos are not ready for searching yet. Please try again a little later.');
    $('#statusText').textContent = 'Loading the face list…';
    const index = await fetchJson(indexFile.id);
    const linked = linkIndex(index, images);
    photos = linked.withFaces;
    totalPhotos = linked.indexed;
    const notIndexed = images.length - linked.indexed;
    if (notIndexed > 0) {
      $('#newNote').textContent = notIndexed === 1 ? '1 newer photo is not searchable yet.' : `${notIndexed} newer photos are not searchable yet.`;
      show('#newNote');
    }
    $('#statusText').textContent = 'Loading the face finder…';
    await models;
    hide('#status');
    $('#photoCount').textContent = `${totalPhotos} photos to search`;
    show('#selfieStep');
  } catch (e) {
    console.error(e);
    fail(e.message || 'Something went wrong. Please reload the page.');
  }
}

// Ties each face-list entry to its file in Drive, by id first, then by path or name.
function linkIndex(index, images) {
  const byId = new Map(images.map(f => [f.id, f]));
  const byPath = new Map(images.map(f => [f.path, f]));
  const byName = new Map();
  for (const f of images) byName.set(f.name, byName.has(f.name) ? null : f);
  const out = [];
  const used = new Set();
  for (const p of index.photos || []) {
    const file = (p.id && byId.get(p.id)) || byPath.get(p.n) || byName.get(p.n.split('/').pop());
    if (!file || used.has(file.id)) continue;
    used.add(file.id);
    if (p.f?.length) out.push({ ...p, file });
  }
  return { withFaces: out, indexed: used.size };
}

async function onSelfie(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  hide('#selfieStep'); hide('#results'); hide('#errorBox');
  $('#facePreview').removeAttribute('src');
  $('#workingText').textContent = 'Finding your face…';
  show('#working');
  try {
    const canvas = await loadImage(file, 1024);
    const face = await selfieFace(canvas);
    if (!face) {
      hide('#working');
      show('#selfieStep');
      const box = $('#errorBox');
      box.textContent = 'No face found in that photo. Try again closer to the camera, in good light.';
      show(box);
      return;
    }
    const crop = cropFace(canvas, face.box);
    $('#facePreview').src = crop;
    $('#faceSmall').src = crop;
    $('#workingText').textContent = `Looking through ${totalPhotos} photos…`;
    await new Promise(r => setTimeout(r, 30));
    selfie = face.d;
    if (SERVER) {
      const r = await server.match(folderId, selfie);
      hits = r.photos.map(p => ({ l: p.l, item: { id: p.id, x: p.x, t: p.t }, file: { id: p.id, path: p.n, name: p.n.split('/').pop(), size: p.size } }));
    }
    hide('#working');
    render();
    show('#results');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    console.error(err);
    hide('#working');
    show('#selfieStep');
    fail(err.message || 'Could not read that photo.');
  }
}

function cropFace(canvas, box) {
  const pad = box.width * 0.35;
  const s = Math.max(box.width, box.height) + pad * 2;
  const c = document.createElement('canvas');
  c.width = c.height = 240;
  c.getContext('2d').drawImage(canvas, box.x + box.width / 2 - s / 2, box.y + box.height / 2 - s / 2, s, s, 0, 0, 240, 240);
  return c.toDataURL('image/jpeg', 0.85);
}

function render() {
  shown = SERVER ? hits.filter(p => p.l <= Object.keys(LEVELS).indexOf(level)) : matchPhotos(photos, selfie, LEVELS[level]);
  shown.sort((a, b) => a.file.path.localeCompare(b.file.path, undefined, { numeric: true }));
  const n = shown.length;
  $('#resultTitle').textContent = n ? `We found ${n} photo${n > 1 ? 's' : ''} of you` : 'No photos found yet';
  const grid = $('#grid');
  grid.innerHTML = '';
  if (!n) {
    const p = document.createElement('p');
    p.className = 'muted center-text';
    p.textContent = level === 'loose' ? 'Try another selfie with your face straight to the camera.' : 'Try "Loose", or take another selfie.';
    grid.append(p);
    return;
  }
  shown.forEach((p, i) => {
    const t = document.createElement('div');
    t.className = 'tile';
    t.dataset.id = p.file.id;
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.alt = p.file.name;
    if (SERVER) server.thumb(p.item, 400).then(u => { img.src = u; }).catch(() => t.classList.add('noimg'));
    else img.src = thumbUrl(p.file, 500);
    img.onclick = () => openViewer(i);
    const pick = document.createElement('button');
    pick.className = 'pick';
    pick.setAttribute('aria-label', 'Select photo');
    pick.onclick = () => togglePick(p.file.id);
    t.append(img, pick);
    grid.append(t);
  });
  updatePicks();
}

function togglePick(id, on = !picked.has(id)) {
  if (on) picked.add(id); else picked.delete(id);
  updatePicks();
}

function updatePicks() {
  for (const id of [...picked]) if (!shown.some(p => p.file.id === id)) picked.delete(id);
  document.querySelectorAll('.tile').forEach(t => t.classList.toggle('picked', picked.has(t.dataset.id)));
  const n = picked.size;
  $('#selBtn').disabled = !n;
  $('#selBtn').textContent = n ? `Download ${n} original${n > 1 ? 's' : ''}` : 'Download selected';
  $('#allBtn').textContent = n && n === shown.length ? 'Clear selection' : 'Select all';
  $('#allBtn').disabled = !shown.length;
  if (!$('#viewer').hidden && shown[viewerAt]) {
    $('#viewerPick').textContent = picked.has(shown[viewerAt].file.id) ? '✓ Selected' : 'Select';
  }
}

function openViewer(i) {
  viewerAt = (i + shown.length) % shown.length;
  const p = shown[viewerAt];
  if (SERVER) {
    $('#viewerImg').removeAttribute('src');
    server.thumb(p.item, 400).then(u => { if (shown[viewerAt] === p && !$('#viewerImg').src) $('#viewerImg').src = u; }).catch(() => { });
    server.thumb(p.item, 1600).then(u => { if (shown[viewerAt] === p) $('#viewerImg').src = u; }).catch(() => { });
  } else $('#viewerImg').src = thumbUrl(p.file, 1600);
  $('#viewerName').textContent = `${viewerAt + 1} / ${shown.length}`;
  $('#viewerDrive').href = viewUrl(p.file);
  show('#viewer');
  updatePicks();
  document.body.classList.add('noscroll');
}

function closeViewer() {
  hide('#viewer');
  $('#viewerImg').removeAttribute('src');
  document.body.classList.remove('noscroll');
}

const getOriginal = p => (SERVER ? server.original(p.item) : fetchFile(p.file.id));

async function downloadOne() {
  const p = shown[viewerAt];
  const btn = $('#viewerDl');
  btn.disabled = true;
  btn.textContent = 'Downloading…';
  try {
    saveBlob(await getOriginal(p), p.file.name);
  } catch (e) {
    if (SERVER) alert(e.message || 'Download failed. Try again.');
    else window.open(viewUrl(p.file), '_blank', 'noopener');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Download original';
  }
}

async function downloadPicked() {
  const list = shown.filter(p => picked.has(p.file.id));
  if (!list.length) return;
  const btn = $('#selBtn');
  btn.disabled = true;
  try {
    if (list.length === 1) {
      $('#zipStatus').textContent = 'Getting the original photo…';
      saveBlob(await getOriginal(list[0]), list[0].file.name);
      $('#zipStatus').textContent = 'Done. Check your downloads.';
      return;
    }
    const total = list.reduce((s, p) => s + Number(p.file.size || 0), 0);
    if (total > 400e6 && !confirm(`These ${list.length} originals are about ${humanSize(total)}. Download them as one zip file?`)) return;
    await loadScript('vendor/jszip.min.js');
    const zip = new window.JSZip();
    const names = new Set();
    for (let i = 0; i < list.length; i++) {
      $('#zipStatus').textContent = `Getting original ${i + 1} of ${list.length}…`;
      let name = list[i].file.name;
      while (names.has(name)) name = name.replace(/(\.\w+)?$/, '_1$1');
      names.add(name);
      zip.file(name, await getOriginal(list[i]));
    }
    $('#zipStatus').textContent = 'Making the zip file…';
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    saveBlob(blob, `${title.replace(/[^\w\- ]+/g, '').trim() || 'photos'}.zip`);
    $('#zipStatus').textContent = 'Done. Check your downloads.';
  } catch (e) {
    console.error(e);
    $('#zipStatus').textContent = SERVER ? 'Download stopped. The photo server may be busy: try again in a while.' : 'Download stopped. Google Drive may be busy: try again in a while, or open the photo in Drive.';
  } finally {
    btn.disabled = false;
    updatePicks();
  }
}

$('#selfieCam').addEventListener('change', onSelfie);
$('#selfieFile').addEventListener('change', onSelfie);
$('#againBtn').onclick = () => { hide('#results'); hide('#errorBox'); show('#selfieStep'); };
$('#selBtn').onclick = downloadPicked;
$('#allBtn').onclick = () => {
  const all = picked.size === shown.length;
  picked.clear();
  if (!all) shown.forEach(p => picked.add(p.file.id));
  updatePicks();
};
$('#viewerPick').onclick = () => togglePick(shown[viewerAt].file.id);
document.querySelectorAll('.chips button[data-level]').forEach(b => {
  b.onclick = () => {
    level = b.dataset.level;
    document.querySelectorAll('.chips button[data-level]').forEach(x => x.classList.toggle('on', x === b));
    render();
  };
});
$('.v-close').onclick = closeViewer;
$('.v-prev').onclick = () => openViewer(viewerAt - 1);
$('.v-next').onclick = () => openViewer(viewerAt + 1);
$('#viewerDl').onclick = downloadOne;
$('#viewerEdit').onclick = () => {
  const p = shown[viewerAt];
  openEditor({
    name: p.file.name,
    title: params.get('t') || 'LUCC Event',
    getBlob: () => (SERVER ? server.thumb(p.item, 1600).then(u => fetch(u)).then(r => r.blob())
      : fetch(thumbUrl(p.file, 2048), { referrerPolicy: 'no-referrer' }).then(r => { if (!r.ok) throw new Error('no preview'); return r.blob(); }).catch(() => fetchFile(p.file.id))),
  });
};
$('#viewer').addEventListener('click', e => { if (e.target.id === 'viewer') closeViewer(); });
document.addEventListener('keydown', e => {
  if ($('#viewer').hidden) return;
  if (e.key === 'Escape') closeViewer();
  if (e.key === 'ArrowLeft') openViewer(viewerAt - 1);
  if (e.key === 'ArrowRight') openViewer(viewerAt + 1);
});
let touchX = null;
$('#viewer').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
$('#viewer').addEventListener('touchend', e => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) openViewer(viewerAt + (dx < 0 ? 1 : -1));
  touchX = null;
});

window.wpfGuest = { get shown() { return shown; }, get photos() { return photos; }, picked };
start();

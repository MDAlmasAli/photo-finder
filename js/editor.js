import { $, show, hide, saveBlob } from './ui.js';

const RATIOS = { orig: 0, square: 1, post: 4 / 5, story: 9 / 16 };
const MAX_SIDE = 2048;
const st = { bmp: null, enhance: true, frame: true, ratio: 'orig', name: 'photo.jpg', title: '', busy: false };

function lut(data) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < data.length; i += 16) {
    hist[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8]++;
    n++;
  }
  const pick = q => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= q * n) return v; } return 255; };
  let lo = pick(0.005), hi = pick(0.995);
  const span = Math.max(hi - lo, 256 / 1.6);
  lo = Math.max(0, Math.min(lo, 255 - span));
  let mean = 0;
  for (let v = 0; v < 256; v++) mean += hist[v] * Math.min(1, Math.max(0, (v - lo) / span));
  mean = Math.min(0.95, Math.max(0.05, mean / n));
  const gamma = 1 + (Math.min(1.25, Math.max(0.8, Math.log(0.5) / Math.log(mean))) - 1) * 0.5;
  const t = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const x = Math.min(1, Math.max(0, (v - lo) / span));
    const y = Math.pow(x, gamma);
    t[v] = 255 * (y + 0.06 * Math.sin(Math.PI * y) * (y - 0.5) * 2);
  }
  return t;
}

function enhance(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const t = lut(d);
  for (let i = 0; i < d.length; i += 4) {
    const r = t[d[i]], g = t[d[i + 1]], b = t[d[i + 2]];
    const l = (r * 77 + g * 150 + b * 29) >> 8;
    d[i] = l + (r - l) * 1.12;
    d[i + 1] = l + (g - l) * 1.12;
    d[i + 2] = l + (b - l) * 1.12;
  }
  ctx.putImageData(img, 0, 0);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, font, size, maxW) {
  let s = size;
  do { ctx.font = `${font.replace('$', s)}`; s -= 1; } while (ctx.measureText(text).width > maxW && s > 8);
}

function frame(ctx, w, h, title) {
  const u = Math.min(w, h) / 100;
  const band = Math.max(h * 0.16, u * 16);
  const g = ctx.createLinearGradient(0, h - band * 1.6, 0, h);
  g.addColorStop(0, 'rgba(10, 18, 48, 0)');
  g.addColorStop(0.45, 'rgba(10, 18, 48, .78)');
  g.addColorStop(1, 'rgba(7, 12, 29, .95)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h - band * 1.6, w, band * 1.6);

  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = Math.max(2, u * 0.6);
  const m = u * 2.2;
  roundRect(ctx, m, m, w - 2 * m, h - 2 * m, u * 2);
  ctx.stroke();

  const pad = m + u * 3.2;
  const by = h - pad - u * 7;
  ctx.font = `700 ${u * 4.6}px 'Space Grotesk', sans-serif`;
  const bw = ctx.measureText('LUCC').width + u * 3.6;
  ctx.lineWidth = Math.max(2, u * 0.5);
  ctx.strokeStyle = '#ffffff';
  roundRect(ctx, pad, by, bw, u * 7, u * 1.6);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText('LUCC', pad + u * 1.8, by + u * 3.6);

  const tx = pad + bw + u * 3;
  const maxW = w - tx - pad;
  ctx.fillStyle = '#ffffff';
  fitText(ctx, title, `700 $px 'Space Grotesk', sans-serif`, u * 4.4, maxW);
  ctx.fillText(title, tx, by + u * 2);
  ctx.fillStyle = '#22d3ee';
  fitText(ctx, 'Leading University Computer Club', `600 $px Inter, sans-serif`, u * 2.6, maxW);
  ctx.fillText('Leading University Computer Club', tx, by + u * 5.8);
}

function render(maxSide = MAX_SIDE) {
  const b = st.bmp;
  const r = RATIOS[st.ratio] || b.width / b.height;
  let sw = b.width, sh = b.height;
  if (sw / sh > r) sw = sh * r; else sh = sw / r;
  const sx = (b.width - sw) / 2;
  const sy = (b.height - sh) * 0.4;
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * k), h = Math.round(sh * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(b, sx, sy, sw, sh, 0, 0, w, h);
  if (st.enhance) enhance(ctx, w, h);
  if (st.frame) frame(ctx, w, h, st.title);
  return c;
}

function preview() {
  const c = render(1100);
  const p = $('#edCanvas');
  p.width = c.width; p.height = c.height;
  p.getContext('2d').drawImage(c, 0, 0);
  document.querySelectorAll('#edRatio button').forEach(x => x.classList.toggle('on', x.dataset.r === st.ratio));
  $('#edEnhance').classList.toggle('on', st.enhance);
  $('#edFrame').classList.toggle('on', st.frame);
}

function outName() {
  return st.name.replace(/\.\w+$/, '') + '_lucc.jpg';
}

async function outBlob() {
  const c = render();
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.92));
}

async function busy(btn, label, fn) {
  if (st.busy) return;
  st.busy = true;
  const old = btn.textContent;
  btn.textContent = label;
  btn.disabled = true;
  try { await fn(); } catch (e) { if (e?.name !== 'AbortError') alert(e.message || 'Something went wrong.'); }
  finally { btn.textContent = old; btn.disabled = false; st.busy = false; }
}

export async function openEditor({ getBlob, name, title }) {
  st.name = name || 'photo.jpg';
  st.title = title || 'LUCC Event';
  st.bmp = null;
  show('#editor');
  document.body.classList.add('noscroll');
  $('#edStatus').textContent = 'Getting the photo…';
  show('#edStatus');
  $('#edCanvas').hidden = true;
  try {
    await Promise.all(["700 40px 'Space Grotesk'", '600 20px Inter'].map(f => document.fonts?.load(f).catch(() => { })));
    const blob = await getBlob();
    st.bmp = await createImageBitmap(blob);
    hide('#edStatus');
    $('#edCanvas').hidden = false;
    preview();
  } catch (e) {
    $('#edStatus').textContent = 'Could not load this photo for editing. Try again.';
  }
}

function closeEditor() {
  hide('#editor');
  if ($('#viewer').hidden) document.body.classList.remove('noscroll');
  st.bmp = null;
}

$('#edEnhance').onclick = () => { st.enhance = !st.enhance; if (st.bmp) preview(); };
$('#edFrame').onclick = () => { st.frame = !st.frame; if (st.bmp) preview(); };
document.querySelectorAll('#edRatio button').forEach(b => { b.onclick = () => { st.ratio = b.dataset.r; if (st.bmp) preview(); }; });
$('#edClose').onclick = closeEditor;
$('#edSave').onclick = () => st.bmp && busy($('#edSave'), 'Saving…', async () => saveBlob(await outBlob(), outName()));
if (navigator.canShare) {
  $('#edShare').hidden = false;
  $('#edShare').onclick = () => st.bmp && busy($('#edShare'), 'Opening…', async () => {
    const file = new File([await outBlob()], outName(), { type: 'image/jpeg' });
    if (!navigator.canShare({ files: [file] })) { saveBlob(file, outName()); return; }
    await navigator.share({ files: [file], title: st.title });
  });
}
window.wpfEditor = st;

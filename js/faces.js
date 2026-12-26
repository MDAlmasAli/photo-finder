import * as faceapi from '../vendor/face-api.esm.js';
import { CONFIG } from '../config.js';

export { faceapi };

let loading = null;

// The selfie uses the same detector as the scan, so both give comparable face numbers.
export function loadModels() {
  loading ??= (async () => {
    const ok = await faceapi.tf.setBackend('webgl').catch(() => false);
    if (!ok) await faceapi.tf.setBackend('cpu');
    await faceapi.tf.ready();
    const base = CONFIG.MODELS_URL;
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(base),
      faceapi.nets.faceLandmark68Net.loadFromUri(base),
      faceapi.nets.faceRecognitionNet.loadFromUri(base),
    ]);
    return faceapi.tf.getBackend();
  })();
  return loading;
}

export async function loadImage(blob, maxSide) {
  let src;
  try {
    src = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not read this image.'));
      img.src = URL.createObjectURL(blob);
    });
  }
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  return c;
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width), y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.width * a.height + b.width * b.height - inter);
}

async function detectOn(canvas, minSize) {
  const opts = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 });
  const res = await faceapi.detectAllFaces(canvas, opts).withFaceLandmarks().withFaceDescriptors();
  return res.filter(r => r.detection.box.width >= minSize);
}

// Finds faces in one event photo. groupMode also scans 4 overlapping tiles,
// which catches small faces in wide group shots.
export async function facesInPhoto(canvas, { groupMode = true, minSize = 28 } = {}) {
  const found = (await detectOn(canvas, minSize)).map(r => ({ box: r.detection.box, d: r.descriptor }));
  if (groupMode && Math.max(canvas.width, canvas.height) >= 900) {
    const tw = Math.round(canvas.width * 0.6), th = Math.round(canvas.height * 0.6);
    const tile = document.createElement('canvas');
    tile.width = tw; tile.height = th;
    const ctx = tile.getContext('2d');
    for (const ox of [0, canvas.width - tw]) {
      for (const oy of [0, canvas.height - th]) {
        ctx.drawImage(canvas, ox, oy, tw, th, 0, 0, tw, th);
        for (const r of await detectOn(tile, minSize)) {
          const b = r.detection.box;
          const m = 4;
          const cut = (b.x < m && ox > 0) || (b.y < m && oy > 0) ||
            (b.x + b.width > tw - m && ox + tw < canvas.width) ||
            (b.y + b.height > th - m && oy + th < canvas.height);
          if (cut) continue;
          const box = { x: b.x + ox, y: b.y + oy, width: b.width, height: b.height };
          if (found.some(f => iou(f.box, box) > 0.3)) continue;
          found.push({ box, d: r.descriptor });
        }
      }
    }
  }
  return found;
}

async function biggestFace(canvas) {
  const res = await faceapi.detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }))
    .withFaceLandmarks().withFaceDescriptors();
  if (!res.length) return null;
  res.sort((a, b) => b.detection.box.area - a.detection.box.area);
  return res[0];
}

// Returns the biggest face in a selfie, or null. The descriptor is averaged with
// the mirrored selfie, which makes it steadier against pose and lighting.
export async function selfieFace(canvas) {
  const main = await biggestFace(canvas);
  if (!main) return null;
  const flip = document.createElement('canvas');
  flip.width = canvas.width; flip.height = canvas.height;
  const ctx = flip.getContext('2d');
  ctx.translate(canvas.width, 0); ctx.scale(-1, 1);
  ctx.drawImage(canvas, 0, 0);
  const mirror = await biggestFace(flip);
  const d = Float32Array.from(main.descriptor);
  if (mirror) for (let i = 0; i < d.length; i++) d[i] = (d[i] + mirror.descriptor[i]) / 2;
  return { box: main.detection.box, d };
}

export function encode(desc) {
  const a = new Int16Array(desc.length);
  for (let i = 0; i < desc.length; i++) a[i] = Math.max(-32767, Math.min(32767, Math.round(desc[i] * 32767)));
  const bytes = new Uint8Array(a.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function decode(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  const a = new Int16Array(bytes.buffer);
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] / 32767;
  return out;
}

export function distance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

function facesOf(p) {
  return p._d || (p._d = p.f.map(decode));
}

// Finds the guest's photos in two rounds. Round 1 compares the selfie with every face.
// Round 2 compares the faces found in round 1 with the rest, because two event photos
// of the same person look more alike than a phone selfie and a camera photo do.
export function matchPhotos(photos, selfie, { t = 0.5, e = 0.4, rounds = 2 } = {}) {
  const hits = new Map();
  const anchors = [];
  for (const p of photos) {
    let best = Infinity, bestFace = null;
    for (const d of facesOf(p)) {
      const x = distance(d, selfie);
      if (x < best) { best = x; bestFace = d; }
    }
    p._self = best;
    if (best < t) { hits.set(p, best); anchors.push(bestFace); }
  }
  for (let r = 0; r < rounds && anchors.length; r++) {
    const fresh = [];
    for (const p of photos) {
      if (hits.has(p) || p._self > t + 0.12) continue;
      for (const d of facesOf(p)) {
        if (distance(d, selfie) > t + 0.12) continue;
        if (anchors.some(a => distance(a, d) < e)) { hits.set(p, p._self); fresh.push(d); break; }
      }
    }
    if (!fresh.length) break;
    anchors.push(...fresh);
  }
  return [...hits.keys()];
}

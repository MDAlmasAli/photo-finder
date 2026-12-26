import * as faceapi from '../vendor/face-api.esm.js';
import { CONFIG } from '../config.js';

export { faceapi };

let loading = null;

// mode 'index' loads the accurate detector for big group photos,
// mode 'selfie' loads a much smaller detector that is enough for one close face.
export function loadModels(mode = 'selfie') {
  loading ??= (async () => {
    const ok = await faceapi.tf.setBackend('webgl').catch(() => false);
    if (!ok) await faceapi.tf.setBackend('cpu');
    await faceapi.tf.ready();
    const base = CONFIG.MODELS_URL;
    await Promise.all([
      mode === 'index'
        ? faceapi.nets.ssdMobilenetv1.loadFromUri(base)
        : faceapi.nets.tinyFaceDetector.loadFromUri(base),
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
  const opts = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 });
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

// Returns the biggest face in a selfie, or null.
export async function selfieFace(canvas) {
  let res = await faceapi.detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 }))
    .withFaceLandmarks().withFaceDescriptors();
  if (!res.length && faceapi.nets.ssdMobilenetv1.isLoaded) {
    res = await faceapi.detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 }))
      .withFaceLandmarks().withFaceDescriptors();
  }
  if (!res.length) return null;
  res.sort((a, b) => b.detection.box.area - a.detection.box.area);
  return { box: res[0].detection.box, d: res[0].descriptor, count: res.length };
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

// index.photos[i].f holds encoded descriptors. Returns every photo with its best distance.
export function rankPhotos(photos, selfieDesc) {
  return photos
    .map(p => {
      let best = Infinity;
      for (const d of p._d || (p._d = p.f.map(decode))) best = Math.min(best, distance(d, selfieDesc));
      return { photo: p, dist: best };
    })
    .filter(r => r.dist < 1)
    .sort((a, b) => a.dist - b.dist);
}

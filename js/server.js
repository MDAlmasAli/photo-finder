import { CONFIG } from '../config.js';

export const useServer = () => !!CONFIG.PHOTO_SERVER;

async function call(body) {
  let r;
  try {
    r = await fetch(CONFIG.PHOTO_SERVER, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    throw new Error('Could not reach the photo server. Check your internet and try again.');
  }
  const j = await r.json().catch(() => ({ error: 'The photo server is busy. Try again in a minute.' }));
  if (j.error) throw new Error(j.error);
  return j;
}

export const info = f => call({ op: 'info', f });
export const match = (f, d) => call({ op: 'match', f, d: Array.from(d, x => Math.round(x * 1e4) / 1e4) });

const toBlob = (b64, mime = 'image/jpeg') => fetch(`data:${mime};base64,${b64}`).then(r => r.blob());
const urls = new Map();
const queues = new Map();

export function thumb(item, size) {
  const key = `${item.id}:${size}`;
  if (urls.has(key)) return urls.get(key);
  const p = new Promise((resolve, reject) => {
    let q = queues.get(size);
    if (!q) { q = []; queues.set(size, q); setTimeout(() => flush(size), 0); }
    q.push({ item, resolve, reject });
  });
  urls.set(key, p);
  p.catch(() => urls.delete(key));
  return p;
}

async function flush(size) {
  const q = queues.get(size) || [];
  queues.delete(size);
  const batches = [];
  for (let i = 0; i < q.length; i += 6) batches.push(q.slice(i, i + 6));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      try {
        const { thumbs } = await call({ op: 'thumbs', s: size, items: batch.map(b => b.item) });
        for (const b of batch) {
          const t = thumbs.find(x => x.id === b.item.id);
          if (t?.b64) b.resolve(URL.createObjectURL(await toBlob(t.b64)));
          else b.reject(new Error('No preview'));
        }
      } catch (e) {
        batch.forEach(b => b.reject(e));
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

export async function original(item) {
  const f = await call({ op: 'file', item });
  return toBlob(f.b64, f.mime);
}

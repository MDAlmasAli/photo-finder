// LUCC Photo Finder server. Runs as the folder owner, so the photo folder can stay private.
// Guests send a face descriptor; they only get back the photos they are in.

const TTL = 300;
const LINK_HOURS = 24;
const T = 0.5;
const LEVELS = [{ t: T - 0.05, e: 0.36 }, { t: T, e: 0.4 }, { t: T + 0.06, e: 0.45 }];

function doGet(e) { return reply_(() => route_(e.parameter || {})); }
function doPost(e) { return reply_(() => route_(JSON.parse(e.postData.contents))); }

function reply_(fn) {
  let body;
  try { body = fn(); } catch (err) { body = { error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function route_(p) {
  if (p.op === 'info') return info_(p.f);
  if (p.op === 'match') return match_(p.f, p.d);
  if (p.op === 'thumbs') return thumbs_(p.items, p.s);
  if (p.op === 'file') return file_(p.item);
  throw new Error('Unknown request');
}

function secret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('SECRET', s); }
  return s;
}

function sign_(id, exp) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + '|' + exp, secret_())).slice(0, 24);
}

function check_(item) {
  if (!item || !/^[\w-]{10,}$/.test(item.id) || !(Number(item.x) > Date.now()) || item.t !== sign_(item.id, item.x)) {
    throw new Error('This photo link has run out. Search again.');
  }
}

function folderId_(f) {
  if (!/^[\w-]{10,}$/.test(f || '')) throw new Error('This link has no photo folder.');
  return f;
}

function cacheGet_(key) {
  const c = CacheService.getScriptCache();
  const n = c.get(key + ':n');
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < +n; i++) keys.push(key + ':' + i);
  const parts = c.getAll(keys);
  let s = '';
  for (const k of keys) { if (parts[k] == null) return null; s += parts[k]; }
  return JSON.parse(s);
}

function cachePut_(key, obj, ttl) {
  const s = JSON.stringify(obj);
  const size = 90000;
  const out = {};
  let n = 0;
  for (let i = 0; i < s.length; i += size) out[key + ':' + n++] = s.slice(i, i + size);
  out[key + ':n'] = String(n);
  try { CacheService.getScriptCache().putAll(out, ttl); } catch (e) { }
}

function isIndex_(name) { return /^faces-index.*\.json$/i.test(name); }

// Reads the newest face list in the folder and ties each entry to its photo file.
function event_(f) {
  const key = 'ev:' + f;
  const hit = cacheGet_(key);
  if (hit) return hit;
  let root;
  try { root = DriveApp.getFolderById(f); } catch (e) { throw new Error('Photo folder not found. Please scan the QR code again.'); }
  const files = [];
  let index = null;
  const walk = (folder, path, depth) => {
    const it = folder.getFiles();
    while (it.hasNext()) {
      const x = it.next();
      const name = x.getName();
      if (depth === 0 && isIndex_(name)) {
        if (!index || x.getLastUpdated() > index.getLastUpdated()) index = x;
      } else if (String(x.getMimeType()).indexOf('image/') === 0) {
        files.push({ id: x.getId(), path: path + name, name: name, size: x.getSize() });
      }
    }
    if (depth >= 3) return;
    const sub = folder.getFolders();
    while (sub.hasNext()) { const s = sub.next(); walk(s, path + s.getName() + '/', depth + 1); }
  };
  walk(root, '', 0);
  const ev = { ready: !!index, total: 0, newer: 0, photos: [] };
  if (index) {
    const idx = JSON.parse(index.getBlob().getDataAsString());
    const byId = {}, byPath = {}, byName = {};
    files.forEach(x => { byId[x.id] = x; byPath[x.path] = x; byName[x.name] = byName[x.name] === undefined ? x : null; });
    const used = {};
    (idx.photos || []).forEach(p => {
      const x = (p.id && byId[p.id]) || byPath[p.n] || byName[String(p.n).split('/').pop()];
      if (!x || used[x.id]) return;
      used[x.id] = 1;
      if (p.f && p.f.length) ev.photos.push([x.id, x.path, x.size, p.f]);
    });
    ev.total = Object.keys(used).length;
    ev.newer = files.length - ev.total;
  }
  cachePut_(key, ev, TTL);
  return ev;
}

function info_(f) {
  const ev = event_(folderId_(f));
  return { ready: ev.ready, total: ev.total, newer: ev.newer };
}

function decode_(b64) {
  const bytes = Utilities.base64Decode(b64);
  const out = new Array(bytes.length / 2);
  for (let i = 0; i < out.length; i++) {
    let v = (bytes[2 * i] & 255) | ((bytes[2 * i + 1] & 255) << 8);
    if (v > 32767) v -= 65536;
    out[i] = v / 32767;
  }
  return out;
}

function dist_(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

function matchLevel_(photos, selfie, lv) {
  const hits = {};
  const anchors = [];
  photos.forEach(p => {
    if (p.best < lv.t) { hits[p.id] = 1; anchors.push(p.bestFace); }
  });
  for (let r = 0; r < 2 && anchors.length; r++) {
    const fresh = [];
    photos.forEach(p => {
      if (hits[p.id] || p.best > lv.t + 0.12) return;
      for (let i = 0; i < p.faces.length; i++) {
        const d = p.faces[i];
        if (p.dists[i] > lv.t + 0.12) continue;
        if (anchors.some(a => dist_(a, d) < lv.e)) { hits[p.id] = 1; fresh.push(d); break; }
      }
    });
    if (!fresh.length) break;
    anchors.push.apply(anchors, fresh);
  }
  return hits;
}

function match_(f, d) {
  if (!Array.isArray(d) || d.length !== 128 || d.some(x => typeof x !== 'number' || !isFinite(x) || Math.abs(x) > 1)) {
    throw new Error('Bad face data.');
  }
  const ev = event_(folderId_(f));
  if (!ev.ready) return { ready: false, photos: [] };
  const photos = ev.photos.map(r => {
    const faces = r[3].map(decode_);
    const dists = faces.map(x => dist_(x, d));
    let bi = 0;
    dists.forEach((x, i) => { if (x < dists[bi]) bi = i; });
    return { id: r[0], n: r[1], size: r[2], faces: faces, dists: dists, best: dists[bi], bestFace: faces[bi] };
  });
  const levels = LEVELS.map(lv => matchLevel_(photos, d, lv));
  const exp = Date.now() + LINK_HOURS * 3600e3;
  const out = [];
  photos.forEach(p => {
    const l = levels.findIndex(h => h[p.id]);
    if (l < 0) return;
    out.push({ id: p.id, n: p.n, size: p.size, l: l, x: exp, t: sign_(p.id, exp) });
  });
  out.sort((a, b) => a.n.localeCompare(b.n, undefined, { numeric: true }));
  return { ready: true, total: ev.total, photos: out };
}

function thumbLink_(id) {
  const c = CacheService.getScriptCache();
  const k = 'tl:' + id;
  const hit = c.get(k);
  if (hit) return hit;
  const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=thumbnailLink&supportsAllDrives=true', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
  });
  const link = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()).thumbnailLink || '' : '';
  if (link) c.put(k, link, 3600);
  return link;
}

function thumb_(id, s) {
  const c = CacheService.getScriptCache();
  const k = 'th:' + id + ':' + s;
  const hit = c.get(k);
  if (hit) return hit;
  let b64 = '';
  try {
    const link = thumbLink_(id);
    if (link) {
      const r = UrlFetchApp.fetch(link.replace(/=s\d+(-c)?$/, '=s' + s), { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
      if (r.getResponseCode() === 200) b64 = Utilities.base64Encode(r.getBlob().getBytes());
    }
  } catch (e) { }
  if (!b64) {
    const t = DriveApp.getFileById(id).getThumbnail();
    if (t) b64 = Utilities.base64Encode(t.getBytes());
  }
  if (b64 && b64.length < 95000) c.put(k, b64, 21600);
  return b64;
}

function thumbs_(items, s) {
  if (!Array.isArray(items) || !items.length || items.length > 12) throw new Error('Bad request.');
  const size = Math.min(Math.max(Number(s) || 500, 200), 1600);
  return { thumbs: items.map(it => { check_(it); return { id: it.id, b64: thumb_(it.id, size) }; }) };
}

function file_(item) {
  check_(item);
  const blob = DriveApp.getFileById(item.id).getBlob();
  return { name: blob.getName(), mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}

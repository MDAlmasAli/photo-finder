import { CONFIG } from '../config.js';

const FOLDER = 'application/vnd.google-apps.folder';

export function parseFolderId(text) {
  const s = (text || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : '';
}

export function keyMissing() {
  if (authToken && authToken()) return false;
  return !CONFIG.API_KEY || CONFIG.API_KEY.startsWith('PASTE_');
}

let authToken = null;
export const setAuth = fn => { authToken = fn; };

async function api(path, params) {
  const tok = authToken && authToken();
  const q = new URLSearchParams(tok ? params : { ...params, key: CONFIG.API_KEY });
  const res = await fetch(`${CONFIG.DRIVE_API}/${path}?${q}`, tok ? { headers: { Authorization: `Bearer ${tok}` } } : {});
  if (!res.ok) throw await driveError(res);
  return res;
}

async function driveError(res) {
  let reason = '';
  try {
    const j = await res.json();
    reason = j.error?.errors?.[0]?.reason || j.error?.status || '';
    reason += j.error?.message ? ` (${j.error.message})` : '';
  } catch { }
  let hint = 'Google Drive refused the request.';
  if (res.status === 400 && /key/i.test(reason)) hint = 'The API key is not valid. Check config.js.';
  else if (res.status === 403 && /accessNotConfigured|SERVICE_DISABLED|disabled/i.test(reason)) hint = 'Google Drive API is not enabled for this API key. Enable it in Google Cloud Console.';
  else if (res.status === 403 && /referer|blocked/i.test(reason)) hint = 'This website is not allowed to use the API key. Add it under the key\'s website restrictions.';
  else if (res.status === 403 && /rate|quota/i.test(reason)) hint = 'Too many requests right now. Wait a minute and try again.';
  else if (res.status === 404) hint = 'Folder or file not found. Make sure it is shared as "Anyone with the link".';
  const e = new Error(`${hint} [${res.status} ${reason}]`);
  e.status = res.status;
  return e;
}

// Also accepts names like "faces-index (1).json" that browsers give repeat downloads.
function isIndexName(name) {
  const base = CONFIG.INDEX_FILE_NAME.replace(/\.json$/, '');
  return name.startsWith(base) && name.toLowerCase().endsWith('.json');
}

function newest(f) {
  return [f.createdTime || '', f.modifiedTime || ''].sort().pop();
}

async function listChildren(folderId) {
  const out = [];
  let pageToken = '';
  do {
    const res = await api('files', {
      q: `'${folderId}' in parents and trashed=false`,
      fields: 'nextPageToken,files(id,name,mimeType,size,thumbnailLink,modifiedTime,createdTime)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      ...(pageToken ? { pageToken } : {}),
    });
    const j = await res.json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

// Lists every photo in the folder and its subfolders (3 levels deep).
export async function listFolder(folderId, onProgress = () => { }) {
  const images = [];
  let indexFile = null;
  const queue = [{ id: folderId, path: '', depth: 0 }];
  while (queue.length) {
    const f = queue.shift();
    const kids = await listChildren(f.id);
    for (const k of kids) {
      if (k.mimeType === FOLDER) {
        if (f.depth < 3) queue.push({ id: k.id, path: f.path + k.name + '/', depth: f.depth + 1 });
      } else if (k.mimeType?.startsWith('image/')) {
        images.push({ ...k, path: f.path + k.name });
      } else if (isIndexName(k.name) && f.depth === 0) {
        if (!indexFile || newest(k) > newest(indexFile)) indexFile = k;
      }
    }
    onProgress(images.length);
  }
  images.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  return { images, indexFile };
}

export async function fetchFile(id) {
  const res = await api(`files/${id}`, { alt: 'media', supportsAllDrives: 'true' });
  return res.blob();
}

export async function fetchJson(id) {
  const res = await api(`files/${id}`, { alt: 'media', supportsAllDrives: 'true' });
  return res.json();
}

export function thumbUrl(file, size = 600) {
  if (file.thumbnailLink) return file.thumbnailLink.replace(/=s\d+(-c)?$/, `=s${size}`);
  return `https://drive.google.com/thumbnail?id=${file.id}&sz=w${size}`;
}

export function viewUrl(file) {
  return `https://drive.google.com/file/d/${file.id}/view`;
}

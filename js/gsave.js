import { CONFIG } from '../config.js';
import { loadScript } from './ui.js';

const SCOPE = 'https://www.googleapis.com/auth/drive';
let client = null;
let token = null;

export const canSave = () => !!CONFIG.OAUTH_CLIENT_ID;
export const signedIn = () => !!token && token.exp > Date.now();

export async function signIn(prompt = '') {
  if (!window.google?.accounts?.oauth2) await loadScript('https://accounts.google.com/gsi/client');
  return new Promise((resolve, reject) => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.OAUTH_CLIENT_ID,
      scope: SCOPE,
      callback: r => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        token = { v: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 };
        resolve();
      },
      error_callback: e => reject(new Error(e.message || e.type || 'Sign-in was closed')),
    });
    client.requestAccessToken({ prompt });
  });
}

async function call(url, opts = {}) {
  if (!signedIn()) await signIn();
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token.v}`, ...(opts.headers || {}) } });
  if (!r.ok) {
    let msg = `Drive said ${r.status}`;
    try { msg = (await r.json()).error.message || msg; } catch { }
    if (r.status === 403 || r.status === 404) msg += '. Sign in with the Google account that owns the folder.';
    throw new Error(msg);
  }
  return r.json();
}

async function findIndex(folderId) {
  const q = `'${folderId}' in parents and trashed = false and name contains 'faces-index'`;
  const u = `${CONFIG.DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,createdTime,modifiedTime)&orderBy=modifiedTime desc&pageSize=20`;
  const { files } = await call(u);
  return files.find(f => f.name.endsWith('.json')) || null;
}

export async function saveIndex(folderId, index) {
  const body = JSON.stringify(index);
  const up = CONFIG.DRIVE_API.replace('/drive/v3', '/upload/drive/v3') + '/files';
  const old = await findIndex(folderId);
  if (old) {
    await call(`${up}/${old.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
    return { replaced: true, name: old.name };
  }
  const meta = { name: CONFIG.INDEX_FILE_NAME, parents: [folderId], mimeType: 'application/json' };
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  fd.append('file', new Blob([body], { type: 'application/json' }));
  await call(`${up}?uploadType=multipart`, { method: 'POST', body: fd });
  return { replaced: false, name: CONFIG.INDEX_FILE_NAME };
}

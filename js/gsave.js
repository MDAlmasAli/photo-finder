import { CONFIG } from '../config.js';
import { loadScript } from './ui.js';

const SCOPE = 'openid email https://www.googleapis.com/auth/drive';
const KEY = 'wpf-admin-token';
let client = null;
let token = JSON.parse(sessionStorage.getItem(KEY) || 'null');

export const canSave = () => !!CONFIG.OAUTH_CLIENT_ID;
export const signedIn = () => !!token && token.exp > Date.now();

let pending = null;

export async function prepare() {
  if (!window.google?.accounts?.oauth2) await loadScript('https://accounts.google.com/gsi/client');
  client ??= google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.OAUTH_CLIENT_ID,
    scope: SCOPE,
    callback: r => {
      const p = pending; pending = null;
      if (r.error) return p?.reject(new Error(r.error_description || r.error));
      token = { v: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 };
      fetch(CONFIG.DRIVE_API.replace('/drive/v3', '/oauth2/v3/userinfo'), { headers: { Authorization: `Bearer ${token.v}` } })
        .then(x => x.json())
        .then(u => { token.email = (u.email || '').toLowerCase(); sessionStorage.setItem(KEY, JSON.stringify(token)); p?.resolve(token.email); })
        .catch(e => p?.reject(e));
    },
    error_callback: e => {
      const p = pending; pending = null;
      const msg = e.type === 'popup_failed_to_open' ? 'the sign-in window was blocked. Allow pop-ups for this site and try again'
        : e.type === 'popup_closed' ? 'the sign-in window was closed' : (e.message || e.type);
      p?.reject(new Error(msg));
    },
  });
}

export function signIn(prompt = '') {
  if (!client) return prepare().then(() => signIn(prompt));
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    client.requestAccessToken({ prompt });
  });
}

export const accessToken = () => (signedIn() ? token.v : '');
export const email = () => (signedIn() ? token.email : '');

async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function isAdmin() {
  if (!signedIn() || !token.email) return false;
  return (CONFIG.ADMIN_EMAIL_SHA256 || []).includes(await sha256(token.email));
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token.v, () => { });
  token = null;
  sessionStorage.removeItem(KEY);
}

async function call(url, opts = {}) {
  if (!signedIn()) throw new Error('your sign-in has run out. Reload the page and sign in again');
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

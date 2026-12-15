// Cloud sync with Supabase over its standard HTTPS API (no extra libraries).
// The server only ever receives encrypted records; it cannot read them.

import * as db from './db.js';
import * as store from './store.js';
import { CONFIG } from '../../config.js';

const status = { state: 'local', lastSyncAt: null, error: null, pending: 0, conflicts: 0, user: null };
const listeners = new Set();
export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setStatus(patch) { Object.assign(status, patch); for (const fn of listeners) try { fn(status); } catch {} }
export function getStatus() { return { ...status, pending: store.pendingCount(), conflicts: store.conflicts().length }; }

let cfg = null;
let session = null;

export async function loadConfig() {
  const saved = await db.metaGet('cloud');
  cfg = saved && saved.url ? saved : (CONFIG.supabaseUrl ? { url: CONFIG.supabaseUrl, key: CONFIG.supabasePublishableKey } : null);
  if (cfg) cfg.url = cfg.url.replace(/\/+$/, '');
  session = (await db.metaGet('session')) || null;
  status.lastSyncAt = (await db.metaGet('lastSyncAt')) || null;
  status.user = session?.user?.email || null;
  return cfg;
}
export function isConfigured() { return !!(cfg && cfg.url && cfg.key); }
export function isSignedIn() { return !!session; }
export function currentUserEmail() { return session?.user?.email || null; }
export async function saveConfig(url, key) {
  url = String(url || '').trim().replace(/\/+$/, '');
  key = String(key || '').trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) throw new Error('כתובת הפרויקט צריכה להיראות כך: https://xxxx.supabase.co');
  if (/service_role|sb_secret_/i.test(key) || keyRole(key) === 'service_role') throw new Error('זה מפתח סודי! אל תשתמש בו. צריך את המפתח הציבורי (Publishable / anon).');
  if (!key) throw new Error('חסר מפתח ציבורי');
  cfg = { url, key };
  await db.metaSet('cloud', cfg);
}
function keyRole(key) {
  try { const p = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return p.role; } catch { return null; }
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function raw(path, { method = 'GET', body, auth = true, headers = {} } = {}) {
  if (!isConfigured()) throw new Error('הסנכרון לא הוגדר');
  const h = { apikey: cfg.key, 'Content-Type': 'application/json', ...headers };
  if (auth) {
    await ensureFreshToken();
    h.Authorization = `Bearer ${session.access_token}`;
  }
  let res;
  try {
    res = await fetch(cfg.url + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  } catch (e) {
    throw new HttpError(0, navigator.onLine ? 'השרת לא זמין כרגע. ייתכן שהפרויקט ב-Supabase הושהה עקב חוסר פעילות.' : 'אין חיבור לאינטרנט');
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.error_description || data.msg || data.message || data.error)) || `שגיאה ${res.status}`;
    throw new HttpError(res.status, String(msg));
  }
  return data;
}

async function saveSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000, user: { id: s.user?.id || session?.user?.id, email: s.user?.email || session?.user?.email } } : null;
  if (session) await db.metaSet('session', session); else await db.metaDel('session');
  setStatus({ user: session?.user?.email || null });
}

let refreshing = null;
async function ensureFreshToken() {
  if (!session) throw new HttpError(401, 'נדרשת התחברות');
  if (session.expires_at - Date.now() > 60_000) return;
  if (!refreshing) refreshing = (async () => {
    try {
      const s = await raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: session.refresh_token } });
      await saveSession(s);
    } catch (e) {
      if (e.status === 400 || e.status === 401) { await saveSession(null); throw new HttpError(401, 'פג תוקף ההתחברות. התחבר מחדש.'); }
      throw e;
    } finally { refreshing = null; }
  })();
  return refreshing;
}

export async function signIn(email, password) {
  const s = await raw('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email: email.trim(), password } })
    .catch((e) => { if (e.status === 400) throw new Error('אימייל או סיסמה שגויים'); throw e; });
  await saveSession(s);
  return session.user;
}

export async function signOut() {
  try { if (session) await raw('/auth/v1/logout', { method: 'POST' }); } catch { /* offline is fine */ }
  await saveSession(null);
}

export async function fetchVault() {
  const rows = await raw('/rest/v1/vaults?select=data');
  return rows && rows[0] ? rows[0].data : null;
}
export async function saveVault(vault) {
  await raw('/rest/v1/vaults', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { data: vault } });
}

// ---------- Sync loop ----------
let running = null;
let again = false;
let changed = false;
let timer = null;

export function requestSync(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), delay);
}

export async function syncNow() {
  if (!isConfigured() || !isSignedIn() || !store.hasKey()) { setStatus({ state: isConfigured() ? 'signedout' : 'local' }); return; }
  if (running) { again = true; return running; }
  running = (async () => {
    changed = false;
    setStatus({ state: 'syncing', error: null });
    try {
      do {
        again = false;
        await push();
        await pull();
      } while (again);
      const now = Date.now();
      await db.metaSet('lastSyncAt', now);
      setStatus({ state: 'idle', lastSyncAt: now, error: null });
    } catch (e) {
      setStatus({ state: e.status === 0 ? 'offline' : e.status === 401 ? 'signedout' : 'error', error: e.message });
    } finally {
      running = null;
      if (changed) store.emit(); // re-render screens only when data from another device arrived
    }
  })();
  return running;
}

async function push() {
  const dirty = (await store.pendingRecords()).filter((r) => !store.conflicts().some((c) => c.key === r.key));
  for (let i = 0; i < dirty.length; i += 200) {
    const batch = dirty.slice(i, i + 200);
    const items = batch.map((r) => ({ id: r.key, collection: r.collection, iv: r.iv, ct: r.ct, deleted: !!r.deleted, base_rev: r.rev || 0, device: store.deviceId() }));
    const res = await raw('/rest/v1/rpc/push_records', { method: 'POST', body: { items } });
    for (const out of res || []) {
      const sent = batch.find((r) => r.key === out.id);
      if (!sent) continue;
      if (out.status === 'ok') await store.markPushed(out.id, out.rev, sent.updatedAt);
      else if (out.status === 'conflict') { await store.registerConflict(out); changed = true; }
      else if (out.status === 'missing') { await store.resetBase(out.id); again = true; }
    }
  }
}

async function pull() {
  let cursor = (await db.metaGet('cursor')) || 0;
  for (let guard = 0; guard < 200; guard++) {
    const rows = await raw(`/rest/v1/records?select=id,collection,iv,ct,rev,deleted,seq&seq=gt.${cursor}&order=seq.asc&limit=500`);
    if (!rows || !rows.length) break;
    for (const row of rows) { const r = await store.applyRemote(row); if (r === 'applied' || r === 'conflict') changed = true; }
    cursor = rows[rows.length - 1].seq;
    await db.metaSet('cursor', cursor);
    if (rows.length < 500) break;
  }
}

export async function resetCursor() { await db.metaSet('cursor', 0); }

// Triggers: app opened, connection back, app visible again, periodic while open.
export function startAutoSync() {
  window.addEventListener('online', () => requestSync(300));
  window.addEventListener('offline', () => setStatus({ state: 'offline', error: 'אין חיבור לאינטרנט' }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestSync(300); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60_000);
  store.setSyncHook(() => requestSync(1500));
  requestSync(200);
}

// Local-first encrypted store. Every change is encrypted and written to IndexedDB
// immediately, marked "dirty", and pushed to the cloud by sync.js when possible.

import * as db from './db.js';
import { encryptJSON, decryptJSON } from './crypto.js';
import { COLLECTIONS, SCHEMA_VERSION, MIGRATIONS, defaultSettings, uid } from '../core/model.js';

const state = {
  dek: null,
  data: Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()])),
  revs: new Map(), // key -> { rev, dirty, deleted }
  decryptErrors: 0,
  listeners: new Set(),
  deviceId: null,
  conflicts: new Map(), // key -> { collection, id, local, remote, remoteRev, remoteDeleted }
};

export const keyOf = (collection, id) => `${collection}:${id}`;

export function onChange(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }
let emitTimer = null;
export function emit() {
  clearTimeout(emitTimer);
  emitTimer = setTimeout(() => { for (const fn of state.listeners) try { fn(); } catch (e) { console.error(e); } }, 0);
}

export function setKey(dek) { state.dek = dek; }
export function hasKey() { return !!state.dek; }
export function currentKey() { return state.dek; }
export function deviceId() { return state.deviceId; }

export async function load() {
  state.deviceId = (await db.metaGet('deviceId')) || uid('d');
  await db.metaSet('deviceId', state.deviceId);
  const known = (await db.metaGet('knownCollections')) || '';
  if (known !== COLLECTIONS.join(',')) { await db.metaSet('cursor', 0); await db.metaSet('knownCollections', COLLECTIONS.join(',')); }
  for (const c of COLLECTIONS) state.data[c].clear();
  state.revs.clear();
  state.decryptErrors = 0;
  const rows = await db.allRecords();
  for (const r of rows) {
    state.revs.set(r.key, { rev: r.rev || 0, dirty: r.dirty || 0, deleted: !!r.deleted });
    if (r.deleted || !state.data[r.collection]) continue;
    try { state.data[r.collection].set(r.id, await decryptJSON(state.dek, r, r.key)); }
    catch { state.decryptErrors++; }
  }
  // Do NOT write default settings here: on a new device the real settings arrive from the cloud
  // a moment later, and a local default record would collide with them. settings() falls back to defaults.
  if (state.data.settings.get('main')) await migrate();
  emit();
}

async function migrate() {
  const s = settings();
  let v = s.schemaVersion || 1;
  while (v < SCHEMA_VERSION) {
    v++;
    if (MIGRATIONS[v]) await MIGRATIONS[v]({ state, put, all });
  }
  if (s.schemaVersion !== SCHEMA_VERSION) await put('settings', { ...settings(), schemaVersion: SCHEMA_VERSION }, { silent: true });
  // fill new default settings fields
  const d = defaultSettings();
  let changed = false;
  const merged = { ...settings() };
  for (const k of Object.keys(d)) if (merged[k] === undefined) { merged[k] = d[k]; changed = true; }
  if (changed) await put('settings', merged, { silent: true });
}

export function settings() { return state.data.settings.get('main') || defaultSettings(); }
export function get(collection, id) { return state.data[collection].get(id); }
export function all(collection, { includeTrashed = false } = {}) {
  const list = [...state.data[collection].values()];
  return includeTrashed ? list : list.filter((x) => !x.trashedAt);
}
export function trashed() {
  const out = [];
  for (const c of COLLECTIONS) for (const x of state.data[c].values()) if (x.trashedAt) out.push({ collection: c, item: x });
  return out.sort((a, b) => b.item.trashedAt - a.item.trashedAt);
}

async function encodeRecord(collection, obj, { deleted = false, dirty = 1 } = {}) {
  const key = keyOf(collection, obj.id);
  const box = await encryptJSON(state.dek, deleted ? { id: obj.id, deleted: true } : obj, key);
  const prev = state.revs.get(key);
  return { key, collection, id: obj.id, iv: box.iv, ct: box.ct, rev: prev ? prev.rev : 0, dirty, deleted, updatedAt: Date.now() };
}

export async function put(collection, obj, { silent = false, logText = null } = {}) {
  if (!state.dek) throw new Error('locked');
  if (!obj.id) obj = { ...obj, id: uid() };
  const now = Date.now();
  const prev = state.data[collection].get(obj.id);
  const item = { ...obj, createdAt: obj.createdAt || prev?.createdAt || now, updatedAt: now };
  const rec = await encodeRecord(collection, item);
  await db.putRecords([rec]);
  state.data[collection].set(item.id, item);
  state.revs.set(rec.key, { rev: rec.rev, dirty: 1, deleted: false });
  if (logText && collection !== 'log') await addLog(logText, collection, item.id);
  if (!silent) emit();
  scheduleSync();
  return item;
}

export async function putMany(collection, items, { logText = null } = {}) {
  const now = Date.now();
  const recs = [];
  const done = [];
  for (const obj0 of items) {
    const obj = obj0.id ? obj0 : { ...obj0, id: uid() };
    const prev = state.data[collection].get(obj.id);
    const item = { ...obj, createdAt: obj.createdAt || prev?.createdAt || now, updatedAt: now };
    recs.push(await encodeRecord(collection, item));
    done.push(item);
  }
  await db.putRecords(recs);
  for (let i = 0; i < done.length; i++) {
    state.data[collection].set(done[i].id, done[i]);
    state.revs.set(recs[i].key, { rev: recs[i].rev, dirty: 1, deleted: false });
  }
  if (logText) await addLog(logText, collection, null);
  emit();
  scheduleSync();
  return done;
}

export async function trash(collection, id) {
  const it = get(collection, id);
  if (!it) return;
  await put(collection, { ...it, trashedAt: Date.now() }, { logText: `הועבר לסל: ${label(it)}` });
}
export async function untrash(collection, id) {
  const it = get(collection, id);
  if (!it) return;
  const { trashedAt, ...rest } = it;
  await put(collection, rest, { logText: `שוחזר מהסל: ${label(it)}` });
}
// Permanent delete: leaves an encrypted tombstone so other devices remove it too.
export async function purge(collection, ids) {
  const recs = [];
  for (const id of ids) {
    recs.push(await encodeRecord(collection, { id }, { deleted: true }));
    state.data[collection].delete(id);
  }
  await db.putRecords(recs);
  for (const r of recs) state.revs.set(r.key, { rev: r.rev, dirty: 1, deleted: true });
  emit();
  scheduleSync();
}

function label(it) { return it.name || it.merchant || it.title || it.id; }

export async function addLog(text, collection, recId) {
  const entry = { id: uid('l'), at: Date.now(), text, collection, recId };
  const rec = await encodeRecord('log', entry);
  await db.putRecords([rec]);
  state.data.log.set(entry.id, entry);
  state.revs.set(rec.key, { rev: 0, dirty: 1, deleted: false });
}

// ---------- Snapshot for pure calculations ----------
export function snapshot() {
  const marks = {};
  for (const m of all('marks')) if (m.done) marks[m.id] = true;
  const budgets = {};
  for (const b of all('budgets')) budgets[b.id] = b;
  return {
    settings: settings(),
    methods: all('methods'), categories: all('categories'), transactions: all('transactions'),
    recurring: all('recurring'), commitments: all('commitments'), anchors: all('anchors'),
    goals: all('goals'), rules: all('rules'), budgets, marks,
  };
}

// ---------- Sync plumbing (used by sync.js) ----------
export async function pendingRecords() { return db.dirtyRecords(); }
export function pendingCount() { let n = 0; for (const v of state.revs.values()) if (v.dirty) n++; return n; }

export async function markPushed(key, rev, sentUpdatedAt) {
  const r = await db.getRecord(key);
  if (!r) return;
  r.rev = rev;
  // If the record changed again while we were pushing, keep it dirty (new base = rev).
  if (r.updatedAt === sentUpdatedAt) r.dirty = 0;
  await db.putRecords([r]);
  state.revs.set(key, { rev, dirty: r.dirty, deleted: r.deleted });
}

export async function resetBase(key) {
  const r = await db.getRecord(key);
  if (!r) return;
  r.rev = 0;
  await db.putRecords([r]);
  state.revs.set(key, { ...state.revs.get(key), rev: 0 });
}

// Apply a remote row (already authenticated by AES-GCM). Returns 'applied' | 'conflict' | 'skip'.
export async function applyRemote(row) {
  const key = row.id;
  const local = state.revs.get(key);
  if (local && local.rev >= row.rev && !local.dirty) return 'skip';
  if (local && local.dirty && local.rev !== row.rev) {
    await registerConflict(row);
    return 'conflict';
  }
  if (local && local.dirty && local.rev === row.rev) return 'skip';
  const [collection, ...rest] = key.split(':');
  const id = rest.join(':');
  const rec = { key, collection, id, iv: row.iv, ct: row.ct, rev: row.rev, dirty: 0, deleted: !!row.deleted, updatedAt: Date.now() };
  if (!state.data[collection]) {
    // A newer app version created this kind of record: keep it encrypted for when this device updates.
    await db.putRecords([rec]);
    state.revs.set(key, { rev: row.rev, dirty: 0, deleted: !!row.deleted });
    return 'kept';
  }
  if (row.deleted) state.data[collection].delete(id);
  else {
    try { state.data[collection].set(id, await decryptJSON(state.dek, row, key)); }
    catch { state.decryptErrors++; return 'skip'; }
  }
  await db.putRecords([rec]);
  state.revs.set(key, { rev: row.rev, dirty: 0, deleted: !!row.deleted });
  return 'applied';
}

export async function registerConflict(row) {
  const key = row.id;
  const [collection, ...rest] = key.split(':');
  const id = rest.join(':');
  let remote = null;
  if (!row.deleted) try { remote = await decryptJSON(state.dek, row, key); } catch { remote = null; }
  state.conflicts.set(key, { key, collection, id, local: state.data[collection]?.get(id) || null, remote, remoteRev: row.rev, remoteDeleted: !!row.deleted, remoteRow: row });
  emit();
}
export function conflicts() { return [...state.conflicts.values()]; }

export async function resolveConflict(key, choice) {
  const c = state.conflicts.get(key);
  if (!c) return;
  const r = await db.getRecord(key);
  if (choice === 'remote') {
    if (r) { r.dirty = 0; r.rev = c.remoteRev - 1; await db.putRecords([r]); }
    state.revs.set(key, { rev: c.remoteRev - 1, dirty: 0, deleted: false });
    await applyRemote(c.remoteRow);
  } else {
    // Keep local: rebase on the remote revision and push again.
    if (r) { r.rev = c.remoteRev; r.dirty = 1; r.updatedAt = Date.now(); await db.putRecords([r]); }
    state.revs.set(key, { rev: c.remoteRev, dirty: 1, deleted: r ? r.deleted : false });
  }
  state.conflicts.delete(key);
  emit();
  scheduleSync();
}

let syncHook = null;
export function setSyncHook(fn) { syncHook = fn; }
function scheduleSync() { if (syncHook) syncHook(); }

// ---------- Snapshots, restore, reset ----------
export async function makeSnapshot(reason) {
  const records = (await db.allRecords()).map(({ key, collection, id, iv, ct, deleted }) => ({ key, collection, id, iv, ct, deleted }));
  await db.addSnapshot({ at: Date.now(), reason, records });
}

// Restore a set of encrypted records (from a snapshot or a backup re-encrypted with our key).
// Records that exist now but not in the restore set are tombstoned. All changes sync as new edits.
export async function restoreRecords(records) {
  const current = await db.allRecords();
  const curMap = new Map(current.map((r) => [r.key, r]));
  const incoming = new Map(records.map((r) => [r.key, r]));
  const out = [];
  for (const r of records) {
    const cur = curMap.get(r.key);
    out.push({ key: r.key, collection: r.collection, id: r.id, iv: r.iv, ct: r.ct, deleted: !!r.deleted, rev: cur ? cur.rev : 0, dirty: 1, updatedAt: Date.now() });
  }
  for (const cur of current) {
    if (incoming.has(cur.key) || cur.deleted) continue;
    const tomb = await encodeRecord(cur.collection, { id: cur.id }, { deleted: true });
    out.push({ ...tomb, rev: cur.rev });
  }
  await db.putRecords(out);
  await load();
  scheduleSync();
}

export async function exportPlainRecords() {
  // used by backup: returns encrypted records exactly as stored
  return (await db.allRecords()).filter((r) => !r.deleted).map(({ key, collection, id, iv, ct }) => ({ key, collection, id, iv, ct }));
}

export function decryptErrors() { return state.decryptErrors; }

export async function lock() {
  state.dek = null;
  for (const c of COLLECTIONS) state.data[c].clear();
  emit();
}

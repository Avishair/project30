// Thin IndexedDB wrapper. Stores:
//   records   - encrypted records { key, collection, id, iv, ct, rev, dirty, deleted, updatedAt }
//   meta      - small key/value items (vault, session, sync cursor, device key)
//   snapshots - encrypted local restore points

const DB_NAME = 'project30';
const DB_VERSION = 1;
let dbp = null;

export function openDB() {
  if (dbp) return dbp;
  const p = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'key' });
        s.createIndex('dirty', 'dirty');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Safari (iPhone) may close a connection by itself: after the app was in the background,
      // or inside an embedded frame. Forget it, so the next call opens a fresh one.
      db.onclose = () => { if (dbp === p) dbp = null; };
      db.onversionchange = () => { try { db.close(); } catch { /* already closed */ } if (dbp === p) dbp = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('האפליקציה פתוחה בחלון אחר. סגור אותו ונסה שוב.'));
  });
  dbp = p;
  p.catch(() => { if (dbp === p) dbp = null; });
  return p;
}

const isClosed = (e) => !!e && (e.name === 'InvalidStateError' || /clos(ing|ed)/i.test(e.message || ''));
// Runs one database operation; if the connection was closed under us, reopens once and runs it again.
// A transaction that failed this way committed nothing, so running it again is safe.
async function withDB(fn) {
  try { return await fn(await openDB()); } catch (e) {
    if (!isClosed(e)) throw e;
    dbp = null;
    return fn(await openDB());
  }
}

function done(tx) {
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')); });
}
function wrapReq(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export async function metaGet(key) {
  return withDB(async (db) => {
    return wrapReq(db.transaction('meta').objectStore('meta').get(key));
  });
}
export async function metaSet(key, value) {
  return withDB(async (db) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(value, key);
    return done(tx);
  });
}
export async function metaDel(key) {
  return withDB(async (db) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').delete(key);
    return done(tx);
  });
}

export async function allRecords() {
  return withDB(async (db) => {
    return wrapReq(db.transaction('records').objectStore('records').getAll());
  });
}
export async function getRecord(key) {
  return withDB(async (db) => {
    return wrapReq(db.transaction('records').objectStore('records').get(key));
  });
}
export async function putRecords(list) {
  if (!list.length) return;
  return withDB(async (db) => {
    const tx = db.transaction('records', 'readwrite');
    const s = tx.objectStore('records');
    for (const r of list) s.put(r);
    return done(tx);
  });
}
export async function deleteRecords(keys) {
  return withDB(async (db) => {
    const tx = db.transaction('records', 'readwrite');
    for (const k of keys) tx.objectStore('records').delete(k);
    return done(tx);
  });
}
export async function dirtyRecords() {
  return withDB(async (db) => {
    return wrapReq(db.transaction('records').objectStore('records').index('dirty').getAll(1));
  });
}
export async function clearRecords() {
  return withDB(async (db) => {
    const tx = db.transaction(['records', 'snapshots'], 'readwrite');
    tx.objectStore('records').clear();
    tx.objectStore('snapshots').clear();
    return done(tx);
  });
}

export async function addSnapshot(snap, keep = 8) {
  return withDB(async (db) => {
    const tx = db.transaction('snapshots', 'readwrite');
    const s = tx.objectStore('snapshots');
    s.add(snap);
    const keys = await wrapReq(s.getAllKeys());
    if (keys.length > keep) for (const k of keys.slice(0, keys.length - keep)) s.delete(k);
    return done(tx);
  });
}
export async function listSnapshots() {
  return withDB(async (db) => {
    const all = await wrapReq(db.transaction('snapshots').objectStore('snapshots').getAll());
    return all.map((s) => ({ id: s.id, at: s.at, reason: s.reason, count: s.records.length })).reverse();
  });
}
export async function getSnapshot(id) {
  return withDB(async (db) => {
    return wrapReq(db.transaction('snapshots').objectStore('snapshots').get(id));
  });
}

export async function wipeEverything() {
  return withDB(async (db) => {
    const tx = db.transaction(['records', 'meta', 'snapshots'], 'readwrite');
    tx.objectStore('records').clear();
    tx.objectStore('meta').clear();
    tx.objectStore('snapshots').clear();
    return done(tx);
  });
}

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch { /* not supported */ }
  return false;
}

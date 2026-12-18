// Encrypted backups, restore, opening-data (seed) import and CSV export.

import * as db from './db.js';
import * as store from './store.js';
import { encryptJSON, decryptJSON, unlockWithPassphrase, unlockWithRecovery, verifyVaultKey } from './crypto.js';
import { KINDS } from '../core/finance.js';

export async function buildBackup() {
  const vault = await db.metaGet('vault');
  const records = await store.exportPlainRecords();
  return {
    format: 'project30-backup', v: 1, createdAt: new Date().toISOString(),
    note: 'קובץ מוצפן. לשחזור נדרש הביטוי הסודי או מפתח השחזור.',
    vault, records,
  };
}

export async function saveFile(name, text, mime = 'application/json') {
  const file = new File([text], name, { type: mime });
  // On iPhone the share sheet lets you choose "Save to Files" / iCloud Drive.
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export async function exportBackup() {
  const b = await buildBackup();
  const d = new Date();
  const name = `project30-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const r = await saveFile(name, JSON.stringify(b));
  if (r !== 'cancelled') {
    const s = store.settings();
    await store.put('settings', { ...s, lastBackupAt: Date.now() }, { logText: 'בוצע גיבוי מוצפן לקובץ' });
  }
  return r;
}

export function parseBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error('הקובץ אינו קובץ גיבוי תקין'); }
  if (b.format !== 'project30-backup' || !b.vault || !Array.isArray(b.records)) throw new Error('הקובץ אינו גיבוי של PROJECT 30');
  return b;
}

// Checks a backup without restoring it: opens the key, decrypts every record in memory and counts
// them. Writes nothing to the device or the cloud, and keeps nothing after it returns.
export async function verifyBackup(b, { currentDek, secret }) {
  let fileDek = null;
  try { if (currentDek && (await verifyVaultKey(b.vault, currentDek))) fileDek = currentDek; } catch { /* different vault */ }
  if (!fileDek) {
    if (!secret) throw new Error('NEED_SECRET');
    fileDek = secret.recovery ? await unlockWithRecovery(b.vault, secret.recovery) : await unlockWithPassphrase(b.vault, secret.passphrase);
  }
  const byCollection = {}; let ok = 0, failed = 0;
  for (const r of b.records) {
    try { await decryptJSON(fileDek, r, r.key); ok++; byCollection[r.collection] = (byCollection[r.collection] || 0) + 1; } catch { failed++; }
  }
  return { total: b.records.length, ok, failed, byCollection, createdAt: b.createdAt, sameVault: fileDek === currentDek };
}

// secret: { passphrase } or { recovery }; currentDek used when the backup is from this same vault.
export async function restoreBackup(b, { currentDek, secret }) {
  let fileDek = null;
  try { if (currentDek && (await verifyVaultKey(b.vault, currentDek))) fileDek = currentDek; } catch { /* different vault */ }
  if (!fileDek) {
    if (!secret) throw new Error('NEED_SECRET');
    fileDek = secret.recovery ? await unlockWithRecovery(b.vault, secret.recovery) : await unlockWithPassphrase(b.vault, secret.passphrase);
  }
  await store.makeSnapshot('לפני שחזור מגיבוי');
  let records = b.records;
  if (fileDek !== currentDek) {
    records = [];
    for (const r of b.records) {
      const obj = await decryptJSON(fileDek, r, r.key);
      const box = await encryptJSON(currentDek, obj, r.key);
      records.push({ key: r.key, collection: r.collection, id: r.id, iv: box.iv, ct: box.ct });
    }
  } else {
    // Verify every record before touching anything.
    for (const r of b.records) await decryptJSON(fileDek, r, r.key);
  }
  await store.restoreRecords(records);
  return records.length;
}

export async function restoreSnapshot(id) {
  const snap = await db.getSnapshot(id);
  if (!snap) throw new Error('נקודת השחזור לא נמצאה');
  await store.makeSnapshot('לפני שחזור נקודה קודמת');
  await store.restoreRecords(snap.records.filter((r) => !r.deleted));
}

// ---------- Opening data (personal seed file, kept outside the code) ----------
const SEED_COLLECTIONS = ['methods', 'categories', 'recurring', 'commitments', 'anchors', 'goals', 'rules'];
export function parseSeed(text) {
  let s;
  try { s = JSON.parse(text); } catch { throw new Error('הקובץ אינו JSON תקין'); }
  if (s.format !== 'project30-seed') throw new Error('זה לא קובץ נתוני פתיחה של PROJECT 30');
  const summary = SEED_COLLECTIONS.map((c) => ({ c, n: (s[c] || []).length })).filter((x) => x.n);
  return { seed: s, summary };
}
export async function importSeed(s) {
  await store.makeSnapshot('לפני ייבוא נתוני פתיחה');
  if (s.settings) {
    const cur = store.settings();
    const merged = { ...cur, ...s.settings, salary: { ...cur.salary, ...(s.settings.salary || {}) }, alerts: { ...cur.alerts, ...(s.settings.alerts || {}) } };
    await store.put('settings', merged, { silent: true });
  }
  for (const c of SEED_COLLECTIONS) if (Array.isArray(s[c]) && s[c].length) await store.putMany(c, s[c]);
  await store.addLog('יובאו נתוני פתיחה מקובץ מקומי', 'settings', 'main');
}

// ---------- CSV export (not encrypted!) ----------
// Text that a spreadsheet could run as a formula (= + - @, tab, CR) is prefixed with an
// apostrophe. Numbers stay numbers.
export function csvCell(v) {
  if (v == null) return '';
  let s = typeof v === 'number' ? String(v) : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function transactionsCsv(state) {
  const esc = csvCell;
  const cat = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
  const met = Object.fromEntries(state.methods.map((m) => [m.id, m.name]));
  const head = ['תאריך', 'תאריך רישום', 'תאריך חיוב', 'בית עסק / תיאור', 'סוג', 'סכום', 'חלק אישי', 'קטגוריה', 'אמצעי תשלום', 'תשלומים', 'הערה', 'מקור'];
  const lines = [head.join(',')];
  for (const t of state.transactions.slice().sort((a, b) => (a.date < b.date ? 1 : -1))) {
    lines.push([t.date, t.postDate, t.chargeDate, t.merchant, KINDS[t.kind]?.label, Number(t.amount), t.personalShare == null || t.personalShare === '' ? '' : Number(t.personalShare), cat[t.categoryId] || '', met[t.methodId] || '', t.installments || 1, t.note || '', t.source || 'manual'].map(esc).join(','));
  }
  return '﻿' + lines.join('\n');
}

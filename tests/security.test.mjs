// Security checks that run without a browser. Synthetic data only.
// Run: node tests/security.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as C from '../app/js/data/crypto.js';

let passed = 0, failed = 0; const out = [];
async function test(name, fn) { try { await fn(); passed++; out.push(['ok', name]); } catch (e) { failed++; out.push(['FAIL', name, e.message]); } }
const APP = new URL('../app/', import.meta.url).pathname;
function files(dir) { const r = []; for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) r.push(...files(p)); else r.push(p); } return r; }
const code = files(join(APP, 'js')).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(f, 'utf8')]);

const { vault, dek } = await C.createVault('ביטוי בדיקה ארוך מספיק 2027');

await test('KDF: PBKDF2-SHA256 with 600,000 iterations, 16-byte random salt per vault', async () => {
  assert.equal(vault.pass.iter, 600000);
  assert.equal(C.b64.to(vault.pass.salt).length, 16);
  const v2 = (await C.createVault('ביטוי בדיקה ארוך מספיק 2027')).vault;
  assert.notEqual(v2.pass.salt, vault.pass.salt);
});
await test('data key is random per vault (same phrase → different key material)', async () => {
  const v2 = (await C.createVault('ביטוי בדיקה ארוך מספיק 2027')).vault;
  assert.notEqual(v2.pass.ct, vault.pass.ct);
});
await test('unlocked data key cannot be exported (non-extractable)', async () => {
  const k = await C.unlockWithPassphrase(vault, 'ביטוי בדיקה ארוך מספיק 2027');
  assert.equal(k.extractable, false);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', k));
});
await test('AES-GCM nonce: 12 bytes, no repeat across 20,000 encryptions', async () => {
  const seen = new Set();
  for (let i = 0; i < 20000; i++) { const b = await C.encryptJSON(dek, { i }, 'x:1'); assert.equal(C.b64.to(b.iv).length, 12); assert.ok(!seen.has(b.iv)); seen.add(b.iv); }
});
await test('same content encrypts differently each time', async () => {
  const a = await C.encryptJSON(dek, { v: 1 }, 'x:1'), b = await C.encryptJSON(dek, { v: 1 }, 'x:1');
  assert.notEqual(a.ct, b.ct);
});
await test('tampering with ciphertext, nonce or record identity is rejected', async () => {
  const box = await C.encryptJSON(dek, { amount: 100 }, 'transactions:t1');
  const ct = C.b64.to(box.ct); ct[3] ^= 1;
  await assert.rejects(C.decryptJSON(dek, { ...box, ct: C.b64.from(ct) }, 'transactions:t1'));
  const iv = C.b64.to(box.iv); iv[0] ^= 1;
  await assert.rejects(C.decryptJSON(dek, { ...box, iv: C.b64.from(iv) }, 'transactions:t1'));
  await assert.rejects(C.decryptJSON(dek, box, 'transactions:t2'));
  await assert.rejects(C.decryptJSON(dek, box, 'goals:t1'));
});
await test('a different vault key cannot read the data', async () => {
  const other = (await C.createVault('ביטוי אחר לגמרי לבדיקה 99')).dek;
  const box = await C.encryptJSON(dek, { amount: 1 }, 'x:1');
  await assert.rejects(C.decryptJSON(other, box, 'x:1'));
});
await test('KNOWN GAP (documented): an older version of the same record still decrypts', async () => {
  const v1 = await C.encryptJSON(dek, { amount: 1 }, 'transactions:t1');
  await C.encryptJSON(dek, { amount: 2 }, 'transactions:t1');
  assert.deepEqual(await C.decryptJSON(dek, v1, 'transactions:t1'), { amount: 1 }); // fix planned in stage 0b
});
await test('vault holds no phrase, no recovery key, no raw key', async () => {
  const { vault: v, recoveryKey } = await C.createVault('ביטוי בדיקה ארוך מספיק 2027');
  const s = JSON.stringify(v);
  assert.ok(!s.includes('ביטוי')); assert.ok(!s.includes(recoveryKey)); assert.ok(!s.includes(recoveryKey.replace(/-/g, '')));
});

await test('CSV export: formula-like text is neutralised, numbers kept', async () => {
  globalThis.indexedDB ??= {}; // backup.js imports the store; not used here
  const { csvCell } = await import('../app/js/data/backup.js');
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell('+972'), "'+972");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('\tx'), "'\tx");
  assert.equal(csvCell(-120.5), '-120.5');
  assert.equal(csvCell('סופר, שכונה'), '"סופר, שכונה"');
});

await test('import: oversized file and too many rows are refused', async () => {
  const I = await import('../app/js/core/importer.js');
  await assert.rejects(I.fileToRows({ size: 16 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(0) }), /גדול מדי/);
  const many = 'תאריך,תיאור,סכום\n' + '01/12/2026,x,1\n'.repeat(20001);
  const buf = new TextEncoder().encode(many);
  await assert.rejects(I.fileToRows({ size: buf.length, arrayBuffer: async () => buf.buffer }), /שורות/);
});
await test('import: a formula in a bank file stays plain text', async () => {
  const I = await import('../app/js/core/importer.js');
  const rows = I.parseDelimited('תאריך,תיאור,בחובה,בזכות\n01/12/2026,"=cmd|\' /C calc\'!A0",10,\n');
  const res = I.buildCandidates(rows, { header: I.detectHeader(rows), source: 'bank', methodId: 'b', rules: [], existing: [] });
  assert.equal(typeof res.candidates[0].tx.merchant, 'string');
  const tags = I.parseHtmlTables('<table><tr><td><img src=x onerror=alert(1)>קפה</td><td><script>alert(1)</script>5</td></tr></table>');
  assert.deepEqual(tags[0], ['קפה', 'alert(1)5']);
});

await test('code: no eval / new Function / innerHTML / document.write', () => {
  for (const [f, s] of code) assert.ok(!/\beval\(|new Function\(|\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write/.test(s), f);
});
await test('code: no third-party hosts (only the Supabase project, set by the user)', () => {
  // Official information links (knowledge cards, spec 8) are links the user opens, never fetched;
  // they are allowed only in the knowledge and rules files, and only for these official hosts.
  const official = /(^|\.)(gov\.il|boi\.org\.il|consumerfinance\.gov|investor\.gov|isa\.gov\.il)$/;
  for (const [f, s] of code) for (const m of s.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    const ok = /(^|\.)supabase\.co$|^www\.w3\.org$/.test(m[1]) || (/core[\\/](knowledge|rules)\.js$/.test(f) && official.test(m[1]));
    assert.ok(ok, `${f}: ${m[1]}`);
  }
});
await test('code: official links are never fetched (no fetch/XHR to them)', () => {
  for (const [f, s] of code) assert.ok(!/fetch\([^)]*(gov\.il|boi\.org|investor\.gov|consumerfinance)/.test(s), f);
});
await test('code: no analytics, trackers or AI endpoints', () => {
  for (const [f, s] of code) assert.ok(!/google-analytics|gtag\(|segment\.io|mixpanel|sentry|openai|anthropic\.com|api\.claude/i.test(s), f);
});
await test('CSP: scripts and connections limited to the app and Supabase', () => {
  const html = readFileSync(join(APP, 'index.html'), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src 'self' https:\/\/\*\.supabase\.co;/);
  assert.match(csp, /object-src 'none'/);
  assert.ok(!/unsafe-eval/.test(csp));
});
await test('published files: no secrets, no personal data files', () => {
  const allow = readFileSync(join(APP, 'publish-allowlist.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  for (const f of allow) {
    assert.ok(!/seed|private|opening-data|backup-.*\.json$|\.csv$|\.xlsx?$|\.sql$/i.test(f), f);
    const s = readFileSync(join(APP, f), 'latin1');
    assert.ok(!/sb_secret_[A-Za-z0-9]|service_role"|eyJ[A-Za-z0-9_-]{10,}\.eyJ/.test(s), f);
  }
});
await test('service worker caches only the app shell, never API calls', () => {
  const sw = readFileSync(join(APP, 'sw.js'), 'utf8');
  assert.ok(/supabase|origin/.test(sw));
  assert.ok(!/cache\.put\([^)]*supabase/i.test(sw));
});

console.log(out.map((r) => r.join('  ')).join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

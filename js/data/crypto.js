// Client-side encryption with the browser's built-in WebCrypto.
// - A random 256-bit data key (DEK) encrypts every record with AES-GCM.
// - The DEK is stored only "wrapped" (encrypted) by:
//     1. a key derived from the user's secret phrase (PBKDF2-SHA256, 600k iterations)
//     2. a key derived from a random recovery key the user writes down
// - Neither the phrase, the recovery key nor the unwrapped DEK ever leave the device.
// - Each record is bound to its collection+id (additional authenticated data),
//   so a stored blob cannot be swapped into another record unnoticed.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const PBKDF2_ITERATIONS = 600000;

export const b64 = {
  from(u8) { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); },
  to(str) { const s = atob(str); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; },
};

export function randomBytes(n) { return globalThis.crypto.getRandomValues(new Uint8Array(n)); }

async function deriveKek(secret, salt, iterations) {
  const base = await subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}

async function wrap(dek, kek) {
  const iv = randomBytes(12);
  const ct = await subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv, additionalData: enc.encode('p30-dek') });
  return { iv: b64.from(iv), ct: b64.from(new Uint8Array(ct)) };
}

async function unwrap(w, kek, extractable) {
  return subtle.unwrapKey('raw', b64.to(w.ct), kek, { name: 'AES-GCM', iv: b64.to(w.iv), additionalData: enc.encode('p30-dek') },
    { name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);
}

// Recovery key: 25 random bytes shown as 8 groups of base32 characters.
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRecoveryKey() {
  const bytes = randomBytes(25);
  let bits = '', out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out.match(/.{1,5}/g).join('-');
}
export function normalizeRecoveryKey(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Creates a new vault. Returns { vault (safe to store anywhere), dek, recoveryKey }.
export async function createVault(passphrase) {
  const dek = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const salt = randomBytes(16), rsalt = randomBytes(16);
  const recoveryKey = newRecoveryKey();
  const kek = await deriveKek(passphrase, salt, PBKDF2_ITERATIONS);
  const rkek = await deriveKek(normalizeRecoveryKey(recoveryKey), rsalt, 210000);
  const vault = {
    v: 1, kdf: 'PBKDF2-SHA256', cipher: 'AES-256-GCM', createdAt: Date.now(),
    pass: { salt: b64.from(salt), iter: PBKDF2_ITERATIONS, ...(await wrap(dek, kek)) },
    rec: { salt: b64.from(rsalt), iter: 210000, ...(await wrap(dek, rkek)) },
  };
  vault.check = await encryptJSON(dek, { ok: 'project30' }, 'vault-check');
  const finalDek = await unwrap(vault.pass, kek, false);
  return { vault, dek: finalDek, recoveryKey };
}

export async function unlockWithPassphrase(vault, passphrase, extractable = false) {
  const kek = await deriveKek(passphrase, b64.to(vault.pass.salt), vault.pass.iter);
  try { return await unwrap(vault.pass, kek, extractable); } catch { throw new Error('הביטוי הסודי שגוי'); }
}

export async function unlockWithRecovery(vault, recoveryKey, extractable = false) {
  const kek = await deriveKek(normalizeRecoveryKey(recoveryKey), b64.to(vault.rec.salt), vault.rec.iter);
  try { return await unwrap(vault.rec, kek, extractable); } catch { throw new Error('מפתח השחזור שגוי'); }
}

// Re-wraps the same data key under a new phrase (data does not need re-encryption).
export async function changePassphrase(vault, extractableDek, newPassphrase) {
  const salt = randomBytes(16);
  const kek = await deriveKek(newPassphrase, salt, PBKDF2_ITERATIONS);
  return { ...vault, pass: { salt: b64.from(salt), iter: PBKDF2_ITERATIONS, ...(await wrap(extractableDek, kek)) } };
}

export async function newRecoveryForVault(vault, extractableDek) {
  const recoveryKey = newRecoveryKey();
  const rsalt = randomBytes(16);
  const rkek = await deriveKek(normalizeRecoveryKey(recoveryKey), rsalt, 210000);
  return { vault: { ...vault, rec: { salt: b64.from(rsalt), iter: 210000, ...(await wrap(extractableDek, rkek)) } }, recoveryKey };
}

export async function encryptJSON(key, obj, aad) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64.from(iv), ct: b64.from(new Uint8Array(ct)) };
}

export async function decryptJSON(key, box, aad) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64.to(box.iv), additionalData: enc.encode(aad) }, key, b64.to(box.ct));
  return JSON.parse(dec.decode(pt));
}

export async function verifyVaultKey(vault, dek) {
  const r = await decryptJSON(dek, vault.check, 'vault-check');
  return r && r.ok === 'project30';
}

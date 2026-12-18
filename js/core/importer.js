// Local, in-browser parsing of bank / credit-card exports. Nothing is uploaded.
// Supports CSV/TSV text, pasted tables, HTML-table ".xls" exports and .xlsx files.

import { classify, fingerprint, normMerchant, KINDS, similarNames } from './finance.js';
import { addDays, diffDays } from './dates.js';
import { isValidISO } from './dates.js';

// ---------- Decoding ----------
export function decodeBytes(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1255').decode(bytes); }
}

// ---------- Delimited text ----------
export function parseDelimited(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (!lines.length) return [];
  const sample = lines.slice(0, 20).join('\n');
  const count = (ch) => (sample.match(new RegExp(ch === '\t' ? '\t' : `\\${ch}`, 'g')) || []).length;
  const delim = ['\t', ',', ';', '|'].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [], cell = '', q = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

// ---------- HTML tables (Leumi exports .xls files that are really HTML) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e.toLowerCase()] ?? m;
  });
}
export function parseHtmlTables(html) {
  const rows = [];
  const trs = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trs) {
    const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map((c) =>
      decodeEntities(c.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    if (cells.some((c) => c !== '')) rows.push(cells);
  }
  return rows;
}

// ---------- XLSX (zip + XML), using the browser's DecompressionStream ----------
// Limits: a bank export is a few hundred KB. Anything far larger is refused rather than
// risking a frozen app (including "zip bombs" that expand enormously).
export const LIMITS = { fileBytes: 15 * 1024 * 1024, partBytes: 60 * 1024 * 1024, rows: 20000 };
async function inflateRaw(data) {
  const ds = new DecompressionStream('deflate-raw');
  const reader = new Blob([data]).stream().pipeThrough(ds).getReader();
  const chunks = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > LIMITS.partBytes) { await reader.cancel(); throw new Error('הקובץ גדול מדי לפענוח בטוח'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('קובץ XLSX לא תקין');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    const lnlen = dv.getUint16(off + 26, true), lxlen = dv.getUint16(off + 28, true);
    const start = off + 30 + lnlen + lxlen;
    files[name] = { method, data: u8.subarray(start, start + csize) };
    p += 46 + nlen + xlen + clen;
  }
  return {
    async text(name) {
      const f = files[name];
      if (!f) return null;
      const raw = f.method === 0 ? f.data : await inflateRaw(f.data);
      return new TextDecoder().decode(raw);
    },
    names: Object.keys(files),
  };
}
function colIndex(ref) {
  const letters = ref.replace(/\d+/g, '');
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
export async function parseXlsx(buf) {
  const z = await unzip(buf);
  // Some exporters (e.g. Leumi) write namespaced tags like <x:row>; drop the prefixes.
  const noNs = (x) => String(x || '').replace(/<(\/?)[A-Za-z][\w.-]*:(?=[A-Za-z])/g, '<$1');
  const ssXml = noNs(await z.text('xl/sharedStrings.xml'));
  const shared = (ssXml.match(/<si>[\s\S]*?<\/si>/g) || []).map((si) =>
    decodeEntities((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  const sheets = z.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10));
  if (!sheets.length) throw new Error('לא נמצא גיליון בקובץ');
  // All sheets are read (MAX splits one statement into several sheets with the same columns).
  const rows = [];
  for (const sheetName of sheets) {
    const xml = noNs(await z.text(sheetName));
    for (const rowXml of xml.match(/<row[\s\S]*?<\/row>/g) || []) {
      const row = [];
      for (const c of rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const ref = (c.match(/\br="([A-Z]+\d+)"/) || [])[1];
        const t = (c.match(/\bt="(\w+)"/) || [])[1];
        let v = (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (t === 's') v = shared[Number(v)];
        else if (t === 'inlineStr') v = decodeEntities(((c.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1]) || '');
        else if (v != null) v = decodeEntities(v);
        const idx = ref ? colIndex(ref) : row.length;
        row[idx] = v == null ? '' : String(v).trim();
      }
      for (let i = 0; i < row.length; i++) if (row[i] == null) row[i] = '';
      if (row.some((x) => x !== '')) rows.push(row);
    }
  }
  return rows;
}

export async function fileToRows(file) {
  if (file.size > LIMITS.fileBytes) throw new Error('הקובץ גדול מדי (מעל 15MB). כדאי לייצא טווח תאריכים קצר יותר.');
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf);
  let res;
  if (u8[0] === 0x50 && u8[1] === 0x4b) res = { rows: await parseXlsx(buf), format: 'xlsx' };
  else if (u8[0] === 0xd0 && u8[1] === 0xcf) throw new Error('זהו קובץ Excel ישן (XLS בינארי). פתח אותו ושמור מחדש כ-XLSX או CSV, ואז נסה שוב.');
  else {
    const text = decodeBytes(u8);
    res = /<table|<tr/i.test(text.slice(0, 20000)) ? { rows: parseHtmlTables(text), format: 'html' } : { rows: parseDelimited(text), format: 'csv' };
  }
  if (res.rows.length > LIMITS.rows) throw new Error(`יותר מ-${LIMITS.rows.toLocaleString('he-IL')} שורות. כדאי לייצא טווח תאריכים קצר יותר.`);
  return res;
}

// ---------- Values ----------
export function parseAmount(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-\s*$/.test(s)) { neg = true; s = s.replace(/-\s*$/, ''); }
  s = s.replace(/[₪$€\s‎‏]|ש"ח|ש״ח|ILS|NIS/gi, '');
  if (s.startsWith('-') || s.startsWith('\u2212')) { neg = !neg; s = s.slice(1); } // also the Unicode minus some banks export
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const v = parseFloat(s);
  return neg ? -v : v;
}

export function parseDate(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/))) {
    let y = +m[3]; if (y < 100) y += 2000;
    return iso(y, +m[2], +m[1]);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) { // Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
function iso(y, m, d) {
  const r = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidISO(r) ? r : null;
}

// ---------- Column detection ----------
const COLS = {
  date: ['תאריך עסקה', 'תאריך רכישה', 'תאריך', 'date'],
  postDate: ['תאריך ערך', 'תאריך רישום'],
  chargeDate: ['תאריך חיוב', 'מועד חיוב'],
  merchant: ['שם בית העסק', 'בית עסק', 'בית העסק', 'תיאור', 'פירוט', 'תאור', 'description', 'merchant'],
  amount: ['סכום חיוב', 'סכום החיוב', 'סכום', 'amount'],
  originalAmount: ['סכום עסקה מקורי', 'סכום העסקה', 'סכום מקורי'],
  debit: ['בחובה', 'חובה', 'חיוב'],
  credit: ['בזכות', 'זכות', 'זיכוי'],
  balance: ['היתרה', 'יתרה'],
  type: ['סוג עסקה', 'סוג'],
  notes: ['הערות', 'הערה', 'פרטים נוספים'],
  info: ['מידע נוסף'],
  reference: ['אסמכתא', 'אסמכתה'],
  category: ['קטגוריה'],
  card: ['4 ספרות אחרונות', 'ספרות אחרונות של הכרטיס', 'מספר כרטיס'],
};

function cellMatches(cell, keys) {
  const c = String(cell || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return keys.some((k) => c === k.toLowerCase() || c.startsWith(k.toLowerCase()));
}

export function detectHeader(rows) {
  let best = { index: -1, score: 0, map: {} };
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const map = {};
    let score = 0;
    rows[i].forEach((cell, j) => {
      for (const [field, keys] of Object.entries(COLS)) {
        if (map[field] != null) continue;
        // prefer exact longer keys first
        if (cellMatches(cell, keys)) {
          if (field === 'amount' && cellMatches(cell, COLS.originalAmount)) continue;
          if (field === 'date' && (cellMatches(cell, COLS.chargeDate) || cellMatches(cell, COLS.postDate))) continue;
          if (field === 'debit' && cellMatches(cell, COLS.chargeDate.concat(COLS.amount))) continue;
          map[field] = j; score++; break;
        }
      }
    });
    if (map.date != null && (map.amount != null || map.debit != null || map.credit != null) && score > best.score) best = { index: i, score, map };
  }
  return best.index < 0 ? null : best;
}

export function detectSource(map) {
  if (map.debit != null || map.credit != null || map.balance != null) return 'bank';
  if (map.chargeDate != null || map.originalAmount != null) return 'credit';
  return 'other';
}

// expected money direction per kind (+1 in, -1 out), used to apply kind-rules safely
const F_DIR = { income: 1, gift: 1, refund: 1, reimbursement: 1, savings_withdrawal: 1, transfer_in: 1, expense: -1, card_bill: -1, savings_deposit: -1, transfer_out: -1, cash_withdrawal: -1 };

const BANK_PATTERNS = [
  { re: /משכורת|שכר עבודה|salary/i, kind: 'income', review: false },
  { re: /מקס איט|max it|^max\b|\bmax\b|לאומי קארד|ישראכרט|(?:^|\s)כאל(?:\s|$)|כרטיסי אשראי|ויזה|דיינרס|אמריקן אקספרס/i, kind: 'card_bill', review: false },
  { re: /משיכת מזומן|כספומט|משיכה מכספומט/i, kind: 'cash_withdrawal', review: false },
  { re: /פקדון|פיקדון|חיסכון|חסכון|קופת גמל להשקעה/i, kind: null, review: true, savings: true },
  { re: /העברה|\bbit\b|(^|[\s-])ביט|פייבוקס|paybox/i, kind: null, review: true, transfer: true },
];

// Date and time from a cell: '2026-12-18 12:05:00', '18/12/2026 12:05', or an Excel serial number.
export function parseDateTime(raw) {
  const s = String(raw ?? '').trim();
  const date = parseDate(s.split(/\s+/)[0]) || parseDate(s);
  if (!date) return null;
  let time = null, m;
  if ((m = s.match(/(\d{1,2}):(\d{2})/))) time = `${m[1].padStart(2, '0')}:${m[2]}`;
  else if (/^\d{5}\.\d+$/.test(s)) { const mins = Math.round((+s % 1) * 1440); time = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`; }
  return { date, time };
}

// The bank's own "balance as of" block above the table (Leumi: יתרה | מסגרת האשראי | תאריך נכונות).
function summaryBalance(rows, headerIndex) {
  for (let i = 0; i < Math.min(headerIndex, rows.length - 1); i++) {
    const r = rows[i].map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
    const bi = r.findIndex((c) => c === 'יתרה' || c === 'יתרה בחשבון' || c === 'יתרה נוכחית');
    const di = r.findIndex((c) => /^תאריך נכונות|^נכון לתאריך|^נכון ל/.test(c));
    if (bi < 0 || di < 0) continue;
    const next = rows[i + 1] || [];
    const amount = parseAmount(next[bi]);
    const when = parseDateTime(next[di]);
    if (amount == null || !when) continue;
    return { amount: Math.round(amount * 100) / 100, date: when.date, time: when.time === '00:00' ? null : when.time }; // midnight = a date without a time
  }
  return null;
}

// The account balance from a bank file, and the moment it is true for.
// 1. The bank's own summary block (balance + "as of" date and time), when the file has one.
// 2. Otherwise the balance after the file's last movement. The order of the rows (oldest- or
//    newest-first) is worked out from the arithmetic: previous balance + movement = balance.
// The two must agree when both exist. If anything does not add up, no balance is returned,
// with the reason: a wrong balance is worse than none.
export function bankBalance(rows, header) {
  const map = header?.map || {};
  const summary = summaryBalance(rows, header?.index ?? 0);
  const list = [], noBal = [];
  if (map.balance != null && map.date != null) {
    for (let i = header.index + 1; i < rows.length; i++) {
      const r = rows[i];
      const date = parseDate(r[map.date]);
      const bal = parseAmount(r[map.balance]);
      if (!date) continue;
      let mv = null;
      if (map.debit != null || map.credit != null) {
        const d = parseAmount(r[map.debit]), c = parseAmount(r[map.credit]);
        mv = d ? -Math.abs(d) : c ? Math.abs(c) : 0;
      } else if (map.amount != null) {
        const a = parseAmount(r[map.amount]); mv = a == null ? null : a;
      }
      if (mv == null) continue;
      if (bal == null) { if (mv) noBal.push({ date, mv }); continue; } // today's rows often have no balance yet
      list.push({ date, bal, mv });
    }
  }
  let last = null, checked = 0;
  if (list.length === 1) last = list[0];
  else if (list.length > 1) {
    const near = (a, b) => Math.abs(a - b) < 0.011;
    let up = 0, down = 0;
    for (let i = 1; i < list.length; i++) {
      if (near(list[i - 1].bal + list[i].mv, list[i].bal)) up++;
      if (near(list[i].bal + list[i - 1].mv, list[i - 1].bal)) down++;
    }
    const pairs = list.length - 1;
    const ok = (n) => n >= Math.max(1, Math.ceil(pairs * 0.9));
    if (ok(up) && up >= down) last = list[list.length - 1];
    else if (ok(down)) last = list[0];
    else return { error: 'rows' };
    const maxDate = list.reduce((m, x) => (x.date > m ? x.date : m), list[0].date);
    if (last.date !== maxDate) return { error: 'rows' };
    checked = pairs;
  }
  if (summary) {
    // The bank's figure includes today's movements, which may not carry a balance yet.
    const after = last ? noBal.filter((x) => x.date >= last.date).reduce((a, x) => a + x.mv, 0) : 0;
    if (last && Math.abs(last.bal + after - summary.amount) > 0.011) return { error: 'mismatch' };
    return { amount: summary.amount, date: summary.date, time: summary.time, from: 'summary', checked };
  }
  if (!last) return null;
  return { amount: Math.round(last.bal * 100) / 100, date: last.date, time: null, from: 'rows', checked };
}

// Turn raw rows into candidate transactions. No storage side effects.
export function buildCandidates(rows, { header, source, methodId, methodsByType = {}, rules, existing, anchorDate, recurring = [], categories = [] }) {
  const rulesCats = null;
  const map = header.map;
  const out = [];
  const errors = [];
  const seenInFile = {};
  const learned = learnFrom(existing || [], recurring || [], categories || []);
  // Manual entries that an imported row may be the same purchase as.
  const manual = (existing || []).filter((t) => !t.trashedAt && t.source !== 'import' && !t.fingerprint && !t.importMerge);
  const claimed = new Set();
  for (let i = header.index + 1; i < rows.length; i++) {
    const r = rows[i];
    if (i !== header.index && r.join('|') === (rows[header.index] || []).join('|')) continue; // repeated header (next sheet)
    const get = (f) => (map[f] != null ? r[map[f]] : undefined);
    let date = parseDate(get('date'));
    let merchant = (get('merchant') || '').trim();
    const info = String(get('info') || '').trim();
    const issuerCategory = String(get('category') || '').trim();
    let rowMethod = methodId;
    let purchaseDate = null;
    // Leumi: debit-card lines say "לאומי דביט"; the real merchant and purchase date are in "מידע נוסף".
    const card = info.match(/בכרטיס המסתיים ב-\d+\s+ב-(.+)$/);
    if (source === 'bank' && (card || /^לאומי דביט$/.test(merchant))) {
      if (card) merchant = card[1].trim();
      const pd = info.match(/מתאריך\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/);
      if (pd) purchaseDate = parseDate(pd[1]);
      if (methodsByType.debit) rowMethod = methodsByType.debit;
    }
    let amount = null, direction = -1; // -1 money out
    if (map.debit != null || map.credit != null) {
      const d = parseAmount(get('debit')), c = parseAmount(get('credit'));
      if (d) { amount = Math.abs(d); direction = -1; }
      else if (c) { amount = Math.abs(c); direction = 1; }
    } else {
      const a = parseAmount(get('amount'));
      if (a != null) {
        amount = Math.abs(a);
        direction = source === 'credit' ? (a < 0 ? 1 : -1) : (a < 0 ? -1 : 1);
      }
    }
    if (!date && !merchant && amount == null) continue;
    if (!date || amount == null || amount === 0) {
      // Summary lines ("סה"כ") are skipped silently; real problems are reported.
      const joined = r.join(' ');
      if (!/סה"כ|סה״כ|סך הכל|total/i.test(joined) && (date || amount)) errors.push({ row: i + 1, text: joined.slice(0, 80), reason: !date ? 'תאריך לא מזוהה' : 'סכום לא מזוהה' });
      continue;
    }
    const typeText = `${get('type') || ''} ${get('notes') || ''}`;
    const inst = typeText.match(/תשלום\s*(\d+)\s*(?:מתוך|מ-|\/)\s*(\d+)/);
    const postFromRow = parseDate(get('postDate')) || null;
    const tx = {
      date: purchaseDate || date, merchant, amount, methodId: rowMethod, source: 'import',
      postDate: purchaseDate ? date : postFromRow,
      chargeDate: parseDate(get('chargeDate')) || null,
      note: (get('notes') || '').trim(),
      installments: inst ? +inst[2] : 1,
      installmentNo: inst ? +inst[1] : null,
      kind: 'expense', categoryId: null, needsReview: false,
    };
    if (issuerCategory) tx.issuerCategory = issuerCategory;
    // Identity from the source: the bank's reference, the card's last digits, and whether the
    // row is still temporary ("* תנועות היום" at Leumi, not yet final at the card company).
    const ref = String(get('reference') ?? '').trim();
    if (ref && /\d/.test(ref)) tx.ref = ref;
    const cardCell = String(get('card') ?? '').match(/\d{4}/);
    const cardInfo = info.match(/המסתיים ב-?\s*(\d{4})/);
    if (cardCell || cardInfo) tx.card = (cardCell || cardInfo)[cardCell ? 0 : 1];
    if (PENDING.test(r.join(' '))) tx.pending = true;
    if (source === 'credit') tx.viaCard = true; // the bank sees it later, as the card's monthly charge
    const patternText = `${merchant} ${info}`;
    if (source === 'bank') {
      if (direction === 1) { tx.kind = 'transfer_in'; tx.needsReview = true; }
      for (const p of BANK_PATTERNS) {
        if (!p.re.test(patternText)) continue;
        if (p.kind) tx.kind = p.kind;
        if (p.savings) tx.kind = direction === 1 ? 'savings_withdrawal' : 'savings_deposit';
        if (p.transfer) tx.kind = direction === 1 ? 'transfer_in' : 'transfer_out';
        if (p.kind === 'income' && direction !== 1) tx.kind = 'expense';
        tx.needsReview = p.review;
        break;
      }
      if (tx.kind === 'income' && direction !== 1) tx.kind = 'expense';
      // Movements up to the balance date are already inside the typed balance.
      if (anchorDate && (tx.postDate || tx.date) <= anchorDate) tx.bankIncluded = true;
    } else if (direction === 1) {
      tx.kind = 'refund';
    }
    if (tx.kind === 'expense' || tx.kind === 'refund') {
      const c = classify(`${patternText} | ${issuerCategory}`, amount, rules);
      if (c) {
        tx.categoryId = c.categoryId; if (c.kind) tx.kind = c.kind; tx.needsReview = tx.needsReview || c.needsReview; tx.ruleId = c.ruleId;
        if (c.sharePct != null && c.sharePct < 100) tx.personalShare = Math.round(amount * c.sharePct) / 100;
      } else {
        // No rule: an estimated category from your own history, marked as estimated, not blocking.
        const g = guess(tx, learned);
        if (g) { tx.categoryId = g.categoryId; tx.autoCat = g.how; tx.needsReview = false; }
        else tx.needsReview = true;
      }
    }
    if (!(tx.kind === 'expense' || tx.kind === 'refund') || tx.kind === 'transfer_in') {
      const c = classify(`${patternText} | ${issuerCategory}`, amount, rules);
      if (c && c.kind && direction === (F_DIR[c.kind] ?? direction)) { tx.kind = c.kind; tx.categoryId = c.categoryId || null; tx.needsReview = !!c.needsReview; tx.ruleId = c.ruleId; }
      else if (tx.needsReview && /^transfer_|^savings_/.test(tx.kind)) {
        // A transfer you did before to the same name is treated the same way; a small one is not worth asking.
        const prev = learned.kindByMerchant.get(normMerchant(patternText.split(' | ')[0]));
        if (prev && direction === (F_DIR[prev.kind] ?? direction)) { tx.kind = prev.kind; tx.categoryId = prev.categoryId; tx.autoCat = 'history'; tx.needsReview = false; }
        else if (amount < MATERIAL) { tx.autoCat = 'small'; tx.needsReview = false; }
      }
    }
    // A temporary row (often only "לאומי דביט") gets its real name and category from the next file:
    // nothing to ask about now. It still counts in the balance and spending.
    if (tx.pending && tx.needsReview && !(tx.possibleDupOf || []).length) { tx.needsReview = false; tx.awaitsFinal = true; }
    let fp = fingerprint(tx);
    seenInFile[fp] = (seenInFile[fp] || 0) + 1;
    fp = `${fp}#${seenInFile[fp]}`;
    tx.fingerprint = fp;
    out.push({ tx, duplicateOf: null, include: true, row: i + 1, rowDate: date, action: 'new', match: null });
  }
  // Same transactions that were imported before: skip, or update the record when the bank filled in details.
  const recon = reconcile(out, existing || [], methodsByType);
  for (const cand of out) {
    if (cand.action !== 'new') continue;
    const m = findManualMatch(cand.tx, manual, claimed);
    if (m) {
      cand.match = m;
      if (m.confidence === 'high') { cand.action = 'merge'; claimed.add(m.id); }
      else { cand.tx.possibleDupOf = m.ids; cand.tx.needsReview = true; cand.exception = 'manual'; }
    }
  }
  const dates = out.map((c) => c.tx.date).sort();
  // How many identical rows the file showed per key (only 2+): proof that they are separate, real ones.
  const acctFn = (id) => (id && id === methodsByType.debit && methodsByType.bank ? methodsByType.bank : id);
  const multi = {};
  for (const c of out) { const k = matchKey(c.tx, acctFn); multi[k] = (multi[k] || 0) + 1; }
  for (const k of Object.keys(multi)) if (multi[k] < 2) delete multi[k];
  return {
    candidates: out, errors, missing: recon.missing, multi,
    stats: {
      found: out.length,
      fresh: out.filter((c) => c.action === 'new').length,
      merged: out.filter((c) => c.action === 'merge').length,
      updated: out.filter((c) => c.action === 'update').length,
      duplicates: out.filter((c) => c.action === 'skip').length,
      exceptions: out.filter((c) => c.exception).length + recon.missing.length,
      review: out.filter((c) => c.tx.needsReview).length,
      totalOut: Math.round(out.filter((c) => c.action === 'new' && ['expense', 'card_bill', 'transfer_out', 'cash_withdrawal', 'savings_deposit'].includes(c.tx.kind)).reduce((a, c) => a + c.tx.amount, 0) * 100) / 100,
      totalIn: Math.round(out.filter((c) => c.action === 'new' && ['income', 'refund', 'transfer_in', 'savings_withdrawal', 'gift', 'reimbursement'].includes(c.tx.kind)).reduce((a, c) => a + c.tx.amount, 0) * 100) / 100,
      from: dates[0] || null, to: dates[dates.length - 1] || null,
    },
  };
}

// ---------- Estimated classification from your own history ----------
const MATERIAL = 500; // a transfer below this is not worth stopping for
export function learnFrom(existing, recurring = [], categories = []) {
  const byMerchant = new Map(), byIssuer = new Map(), kindByMerchant = new Map(), names = [];
  const bump = (map, k, v) => { if (!k) return; const m = map.get(k) || new Map(); m.set(v, (m.get(v) || 0) + 1); map.set(k, m); };
  for (const t of existing) {
    if (t.trashedAt || !t.categoryId || t.autoCat === 'issuer' || t.autoCat === 'similar' || t.autoCat === 'name') continue;
    if (t.kind === 'expense' || t.kind === 'refund') {
      const nm = normMerchant(t.merchant);
      bump(byMerchant, nm, t.categoryId);
      if (t.issuerCategory) bump(byIssuer, t.issuerCategory, t.categoryId);
      if (nm.length >= 3) names.push({ m: t.merchant, c: t.categoryId });
    }
  }
  for (const t of existing) if (!t.trashedAt && /^transfer_|^savings_|^income$|^gift$/.test(t.kind) && !t.needsReview) kindByMerchant.set(normMerchant(t.merchant), { kind: t.kind, categoryId: t.categoryId || null });
  const top = (m, minN, minShare) => { if (!m) return null; let best = null, n = 0; for (const [v, c] of m) { n += c; if (!best || c > best[1]) best = [v, c]; } return best && best[1] >= minN && best[1] / n >= minShare ? best[0] : null; };
  // Fixed charges you set up (rent, a loan): a bank row with the same amount and a similar name is that charge.
  const fixed = (recurring || []).filter((r) => r.active && r.kind !== 'income' && r.categoryId).map((r) => ({ name: r.name, amount: Math.round(Number(r.amount) * 100), categoryId: r.categoryId }));
  // Your own spending categories by name: the last resort when there is no history yet (a first import).
  const cats = (categories || []).filter((c) => !c.archived && c.group !== 'fixed' && !c.linkedRecurringId).map((c) => ({ id: c.id, name: c.name }));
  return { byMerchant, byIssuer, kindByMerchant, names, top, fixed, cats };
}
function guess(tx, L) {
  const fx = (L.fixed || []).find((r) => r.amount === Math.round(tx.amount * 100) && similarNames(r.name, tx.merchant));
  if (fx) return { categoryId: fx.categoryId, how: 'recurring' };
  const m = L.top(L.byMerchant.get(normMerchant(tx.merchant)), 1, 0.6);
  if (m) return { categoryId: m, how: 'history' };
  if (tx.issuerCategory) { const c = L.top(L.byIssuer.get(tx.issuerCategory), 2, 0.6); if (c) return { categoryId: c, how: 'issuer' }; }
  const sim = L.names.filter((x) => similarNames(x.m, tx.merchant));
  if (sim.length) { const cnt = new Map(); for (const x of sim) cnt.set(x.c, (cnt.get(x.c) || 0) + 1); const best = [...cnt].sort((a, b) => b[1] - a[1])[0]; if (best[1] / sim.length >= 0.7) return { categoryId: best[0], how: 'similar' }; }
  // No history: one of your categories whose name matches the shop or the card company's category.
  // Only a single clear match counts; it is marked as estimated, like every guess.
  for (const text of [tx.merchant, tx.issuerCategory]) {
    if (!text) continue;
    const hits = (L.cats || []).filter((c) => similarNames(c.name, text));
    if (hits.length === 1) return { categoryId: hits[0].id, how: 'name' };
  }
  return null;
}

// ---------- Matching against what was imported before ----------
// One key for "the same day, amount, direction and account" - shared with the health check.
export function matchKey(t, acct = (id) => id) {
  const dir = Math.sign(KINDS[t.kind]?.bank || 0) || -1;
  return `${acct(t.methodId)}|${dir}|${Math.round(Number(t.amount) * 100)}|${t.importedDate || t.date}`;
}
const PENDING = /תנועות היום|טרם נקלט|ממתינ[הה]? לקליטה|לא סופי|בתהליך קליטה/;
const dirOf = (t) => Math.sign(KINDS[t.kind]?.bank || 0) || -1;
const cents = (a) => Math.round(Number(a) * 100);
const isPendingRec = (t) => !!t.pending || /תנועות היום/.test(t.note || '');
const genericName = (m) => !String(m || '').trim() || /^(לאומי דביט|העברה דיגיטל|העברה|כרטיס דביט)$/.test(String(m).trim());

// Pairs each file row with at most one existing imported record of the same account:
//  1. the bank's reference (certain);
//  2. same day, amount and direction (and card, when both have one), counted: two real identical
//     purchases stay two, because the file shows two;
//  3. a record that "moved": temporary, or inside the file's dates with no counterpart left, matched
//     to a single unpaired row of the same amount within 3 days. Several candidates: an exception.
// Existing records inside the file's dates that the file no longer shows are reported, never deleted.
export function reconcile(cands, existing, methodsByType = {}) {
  // Debit-card lines come from the same bank account file: one account for matching.
  const acct = (id) => (id && id === methodsByType.debit && methodsByType.bank ? methodsByType.bank : id);
  const byMethod = new Map();
  for (const t of existing) {
    if (t.trashedAt || !/import/.test(t.source || '')) continue;
    const a = acct(t.methodId);
    if (!byMethod.has(a)) byMethod.set(a, []);
    byMethod.get(a).push(t);
  }
  const used = new Set();
  const pair = (c, t, how) => { used.add(t.id); c.pairedWith = t; c.how = how; };
  const free = (c) => !c.pairedWith;
  const sameCard = (a, b) => !a.card || !b.card || a.card === b.card;
  // Without a shared reference, two different specific merchant names are two different purchases
  // (Max rows have no reference). A name may change only from a generic or temporary one.
  const namesAgree = (a, b) => (a.ref && b.ref && String(a.ref) === String(b.ref)) || isPendingRec(a) || isPendingRec(b) || genericName(a.merchant) || genericName(b.merchant)
    || normMerchant(a.merchant) === normMerchant(b.merchant) || similarNames(a.merchant, b.merchant);
  // 1. reference
  for (const c of cands) {
    if (!c.tx.ref) continue;
    const t = (byMethod.get(acct(c.tx.methodId)) || []).find((x) => !used.has(x.id) && x.ref === c.tx.ref && cents(x.amount) === cents(c.tx.amount) && dirOf(x) === dirOf(c.tx));
    if (t) pair(c, t, 'ref');
  }
  // 2. same day, amount, direction, card - counted
  const dOf = (t) => t.importedDate || t.date; // a merged manual entry keeps its own date; the bank's is importedDate
  const key = (t) => `${acct(t.methodId)}|${dirOf(t)}|${cents(t.amount)}|${dOf(t)}`;
  const groups = new Map();
  for (const c of cands) if (free(c)) { const k = key(c.tx); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  for (const [k, cs] of groups) {
    const pool = (byMethod.get(acct(cs[0].tx.methodId)) || []).filter((t) => !used.has(t.id) && key(t) === k);
    // the best-looking pairs first: same name, then same card, then anything compatible
    const score = (c, t) => (normMerchant(c.tx.merchant) === normMerchant(t.merchant) ? 4 : similarNames(c.tx.merchant, t.merchant) ? 2 : 0) + (c.tx.card && c.tx.card === t.card ? 1 : 0);
    const opts = [];
    for (const c of cs) for (const t of pool) if (sameCard(c.tx, t) && !(c.tx.ref && t.ref && c.tx.ref !== t.ref) && namesAgree(c.tx, t)) opts.push({ c, t, s: score(c, t) });
    opts.sort((a, b) => b.s - a.s);
    for (const o of opts) if (free(o.c) && !used.has(o.t.id)) pair(o.c, o.t, 'same');
  }
  // 3. records that moved or were temporary
  const dates = cands.map((c) => c.tx.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const inRange = (d) => from && d >= from && d <= to;
  const freeCands = cands.filter(free);
  const orphans = [];
  for (const list of byMethod.values()) for (const t of list) if (!used.has(t.id) && (isPendingRec(t) || inRange(dOf(t)))) orphans.push(t);
  // Two different bank references are two different transactions, whatever the date and amount.
  const near = (a, b) => cents(a.amount) === cents(b.amount) && dirOf(a) === dirOf(b) && acct(a.methodId) === acct(b.methodId) && Math.abs(diffDays(dOf(a), dOf(b))) <= 3 && sameCard(a, b) && !(a.ref && b.ref && String(a.ref) !== String(b.ref)) && namesAgree(a, b);
  for (const t of orphans) {
    const cs = freeCands.filter((c) => free(c) && near(c.tx, t));
    if (!cs.length) continue;
    const back = orphans.filter((o) => !used.has(o.id) && near(cs[0].tx, o));
    if (cs.length === 1 && back.length === 1) pair(cs[0], t, 'moved');
    else for (const c of cs) { c.exception = 'ambiguous'; c.tx.needsReview = true; c.tx.possibleDupOf = back.map((o) => o.id); }
  }
  // outcome per row
  for (const c of cands) {
    const t = c.pairedWith;
    if (!t) continue;
    const patch = updatePatch(t, c.tx);
    c.duplicateOf = t.id;
    if (Object.keys(patch).length) { c.action = 'update'; c.patch = patch; c.include = true; }
    else { c.action = 'skip'; c.include = false; }
  }
  const missing = [];
  for (const list of byMethod.values()) for (const t of list) {
    if (used.has(t.id) || !inRange(dOf(t))) continue;
    if (!list.some((x) => x.id === t.id)) continue;
    // only records of the same account as the file
    if (!cands.some((c) => acct(c.tx.methodId) === acct(t.methodId))) continue;
    missing.push({ id: t.id, date: t.date, amount: t.amount, merchant: t.merchant, pending: isPendingRec(t) });
  }
  return { missing };
}

// What a newer import adds to a record: details the bank filled in, final dates, no longer temporary.
// The user's category, kind, note and name stay, unless the name was only a placeholder.
function updatePatch(t, n) {
  const p = {};
  const set = (f, v) => { if (v != null && v !== '' && t[f] !== v) p[f] = v; };
  if (genericName(t.merchant) && !genericName(n.merchant)) set('merchant', n.merchant);
  if (n.merchant && normMerchant(n.merchant) !== normMerchant(t.importedMerchant || t.merchant)) set('importedMerchant', n.merchant);
  set('ref', n.ref); set('card', n.card); set('chargeDate', n.chargeDate); set('postDate', n.postDate);
  if (n.date !== (t.importedDate || t.date)) { if (t.importedDate) set('importedDate', n.date); else set('date', n.date); }
  if (isPendingRec(t) && !n.pending) { p.pending = false; if (/תנועות היום/.test(t.note || '')) p.note = String(t.note).replace(/\*?\s*תנועות היום/, '').trim(); }
  if (!t.issuerCategory && n.issuerCategory) set('issuerCategory', n.issuerCategory);
  // A record with no category of yours (empty, or only estimated) takes the new row's classification.
  if ((!t.categoryId || t.autoCat) && n.categoryId && n.categoryId !== t.categoryId) { set('categoryId', n.categoryId); p.autoCat = n.autoCat || null; }
  if (t.awaitsFinal && !n.pending) { p.awaitsFinal = false; if (t.needsReview !== !!n.needsReview) p.needsReview = !!n.needsReview; }
  return p;
}

// Same money direction, same amount to the agora, within 4 days. One candidate that is close
// in date or name → 'high' (merged by default, can be changed in the preview); several → 'low'
// (imported as new, flagged for review with the candidates).
const bankSign = (k) => Math.sign(KINDS[k]?.bank || 0);
export function findManualMatch(tx, manual, claimed = new Set()) {
  const date = tx.date;
  const list = manual.filter((t) => !claimed.has(t.id) && bankSign(t.kind) === bankSign(tx.kind)
    && Math.round(t.amount * 100) === Math.round(tx.amount * 100)
    && Math.abs(diffDays(t.date, date)) <= 4);
  if (!list.length) return null;
  if (list.length === 1) {
    const t = list[0];
    const close = Math.abs(diffDays(t.date, date)) <= 2 || similarNames(t.merchant, tx.merchant);
    return close ? { id: t.id, ids: [t.id], confidence: 'high' } : { id: null, ids: [t.id], confidence: 'low' };
  }
  return { id: null, ids: list.map((t) => t.id), confidence: 'low' };
}

// Merge an imported row into the manual record: the user's fields (category, note, shares,
// splits, name) stay; import provenance is added. Overwritten fields are kept for undo.
const MERGE_FIELDS = ['importedDate', 'fingerprint', 'postDate', 'chargeDate', 'viaCard', 'installments', 'installmentNo', 'issuerCategory', 'importedMerchant', 'bankIncluded', 'methodId', 'source'];
export function mergeImported(manualTx, imp, batch, now = Date.now()) {
  const next = { ...imp, importedMerchant: imp.merchant, importedDate: imp.date, source: 'manual+import' };
  const prev = {};
  const out = { ...manualTx };
  for (const f of MERGE_FIELDS) {
    if (next[f] === undefined || next[f] === null && manualTx[f] == null) continue;
    prev[f] = f in manualTx ? [true, manualTx[f]] : [false];
    out[f] = next[f];
  }
  out.importMerge = { batch, at: now, prev };
  return out;
}
export function unmergeImported(tx) {
  if (!tx.importMerge) return tx;
  const { importMerge, ...out } = tx;
  for (const [f, [had, v]] of Object.entries(importMerge.prev)) { if (had) out[f] = v; else delete out[f]; }
  return out;
}

export { normMerchant };

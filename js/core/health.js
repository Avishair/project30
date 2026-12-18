// Data health check for records that are already in the app (read-only diagnosis).
// Finds duplicates left by earlier imports, manual entries that are the same as an imported row,
// temporary rows a later file already covered, and commitments that were paid but are still open.
// Certain findings become a repair plan that runs only after one approval, with a restore point and
// a full undo. Anything uncertain is listed for a human decision. Nothing is deleted: duplicates go
// to the trash.
import { KINDS, normMerchant, similarNames, paidCommitments, forecast, currentAnchor, anchorDateOf, includedInAnchor, bankEffect } from './finance.js';
import { findManualMatch, matchKey } from './importer.js';
import { diffDays } from './dates.js';

const cents = (a) => Math.round(Number(a) * 100);
const dirOf = (t) => Math.sign(KINDS[t.kind]?.bank || 0) || -1;
const dOf = (t) => t.importedDate || t.date;
const isImported = (t) => /import/.test(t.source || '');
const isPending = (t) => !!t.pending || /תנועות היום/.test(t.note || '');
const generic = (m) => !String(m || '').trim() || /^(לאומי דביט|העברה דיגיטל|העברה|כרטיס דביט)$/.test(String(m).trim());

// How much of a record is the user's own work: kept in preference when two records are the same.
function care(t) {
  return (t.categoryId && !t.autoCat ? 4 : 0) + (t.note && !/תנועות היום/.test(t.note) ? 2 : 0) + (t.splits?.length ? 4 : 0)
    + (t.linkKey || t.commitmentId ? 3 : 0) + (t.personalShare != null && t.personalShare !== '' ? 2 : 0) + (generic(t.merchant) ? 0 : 1) + (isPending(t) ? -3 : 0) + (t.ref ? 1 : 0);
}

export function diagnose(state, today) {
  const tz = state.settings.timezone;
  const methodType = (id) => (state.methods || []).find((m) => m.id === id)?.type;
  const acct = (id) => (methodType(id) === 'debit' ? (state.methods.find((m) => m.type === 'bank')?.id || id) : id);
  const txs = (state.transactions || []).filter((t) => !t.trashedAt);
  const imports = state.settings.imports || [];
  const range = new Map(imports.map((im) => [im.id, im]));
  const covers = (batch, date) => { const r = range.get(batch); return !r || !r.from || (date >= r.from && date <= r.to); };

  const dupes = [], probable = [], merges = [], pendingStale = [], questions = [];
  const taken = new Set();

  // 1. Same day, amount, direction and account, from different import batches.
  const groups = new Map();
  for (const t of txs) {
    if (!isImported(t)) continue;
    const k = `${acct(t.methodId)}|${dirOf(t)}|${cents(t.amount)}|${dOf(t)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const byBatch = new Map();
    for (const t of list) { const b = t.importBatch || t.importMerge?.batch || 'none'; byBatch.set(b, (byBatch.get(b) || 0) + 1); }
    if (byBatch.size < 2) continue; // all from one file: real, identical transactions
    // The true number is what one file showed for that day; more than that is a duplicate.
    // ...or, better, what the file itself said: imports remember how many identical rows they showed.
    let real = 0;
    const k0 = matchKey(list[0], acct);
    for (const [b, n] of byBatch) if (b === 'none' || covers(b, dOf(list[0]))) real = Math.max(real, n, range.get(b)?.multi?.[k0] || 0);
    for (const im of imports) if (im.multi?.[k0]) real = Math.max(real, im.multi[k0]);
    const cards = new Set(list.map((t) => t.card).filter(Boolean));
    if (cards.size > 1) continue; // different cards: different purchases
    const extra = list.length - Math.max(real, 1);
    if (extra <= 0) continue;
    const sorted = list.slice().sort((a, b) => care(b) - care(a) || (b.createdAt || 0) - (a.createdAt || 0));
    const keep = sorted.slice(0, list.length - extra), drop = sorted.slice(list.length - extra);
    // Certain only when nothing says they are different: different bank references, or two different
    // specific merchant names, make it a question for a person, never an automatic repair.
    const same = (a, b) => !(a.ref && b.ref && String(a.ref) !== String(b.ref))
      && (normMerchant(a.merchant) === normMerchant(b.merchant) || generic(a.merchant) || generic(b.merchant) || isPending(a) || isPending(b));
    for (const d of drop) {
      const k = keep.find((x) => same(d, x));
      if (k) { dupes.push({ drop: d, keep: k }); taken.add(d.id); }
      else { probable.push({ a: d, cands: keep, reason: 'different' }); taken.add(d.id); }
    }
  }

  // 2. A record that "moved": one batch has it on day X, a later batch on a nearby day, and neither
  //    file shows the other day. Likely the same transaction, but a person should look.
  const imported = txs.filter((t) => isImported(t) && !taken.has(t.id));
  for (let i = 0; i < imported.length; i++) {
    const a = imported[i];
    if (!(isPending(a) || generic(a.merchant))) continue;
    const cands = imported.filter((b) => b.id !== a.id && !taken.has(b.id) && (b.importBatch || '') !== (a.importBatch || '') && acct(b.methodId) === acct(a.methodId)
      && dirOf(b) === dirOf(a) && cents(b.amount) === cents(a.amount) && dOf(b) !== dOf(a) && !(a.ref && b.ref && String(a.ref) !== String(b.ref)) && Math.abs(diffDays(dOf(a), dOf(b))) <= 3
      && covers(b.importBatch, dOf(a)) && !imported.some((x) => x.importBatch === b.importBatch && x.id !== b.id && dOf(x) === dOf(a) && cents(x.amount) === cents(a.amount)));
    if (cands.length === 1 && isPending(a)) { dupes.push({ drop: a, keep: cands[0], moved: true }); taken.add(a.id); }
    else if (cands.length) probable.push({ a, cands });
  }

  // 3. Manual entries that are the same as an imported row (never merged).
  const manual = txs.filter((t) => !isImported(t) && !t.importMerge && !taken.has(t.id));
  const claimed = new Set();
  for (const t of txs.filter((x) => x.source === 'import' && !taken.has(x.id))) {
    const m = findManualMatch(t, manual.filter((x) => acct(x.methodId) === acct(t.methodId) || methodType(x.methodId) === methodType(t.methodId)), claimed);
    if (!m) continue;
    if (m.confidence === 'high') { merges.push({ manual: manual.find((x) => x.id === m.id), imported: t }); claimed.add(m.id); taken.add(t.id); }
    else probable.push({ a: t, cands: m.ids.map((id) => manual.find((x) => x.id === id)).filter(Boolean), manual: true });
  }

  // 4. Temporary rows that a later file already covered.
  for (const t of txs) {
    if (!isPending(t) || taken.has(t.id)) continue;
    const later = imports.some((im) => im.at > (t.createdAt || 0) && im.from && im.from <= dOf(t) && im.to >= dOf(t));
    if (later) pendingStale.push(t);
  }

  // 5. Commitments paid but still open; fixed charges past their date with no payment found.
  const paid = paidCommitments(state, txs.filter((t) => !taken.has(t.id)));
  const fc = forecast(state, { today, horizon: today });
  const overdue = fc.unknown ? [] : fc.events.filter((e) => e.source === 'recurring' && e.note && e.note.includes('מועד עבר'));

  // 6. Manual bank entries on or before the balance day, entered after it, with no answer whether
  //    they are already inside it.
  const anchor = currentAnchor(state);
  if (anchor) {
    const aDate = anchorDateOf(anchor, tz);
    for (const t of txs) {
      if (isImported(t) || typeof t.bankIncluded === 'boolean' || !bankEffect(t, state)) continue;
      if ((t.postDate || t.date) <= aDate && (t.createdAt || 0) > anchor.at && !includedInAnchor(t, anchor, tz)) questions.push(t);
    }
  }

  // 7. The card's monthly charge in the bank against the card purchases that make it up (spec 2.4).
  const cardGaps = [];
  const cardTx = txs.filter((t) => t.viaCard || methodType(t.methodId) === 'credit');
  for (const bill of txs.filter((t) => t.kind === 'card_bill')) {
    const d = bill.postDate || bill.date;
    const parts = cardTx.filter((t) => t.chargeDate && Math.abs(diffDays(t.chargeDate, d)) <= 3);
    if (!parts.length) continue; // that card's file was not imported for this month: nothing to compare
    const sum = parts.reduce((a, t) => a + (KINDS[t.kind]?.budget === -1 || KINDS[t.kind]?.bank === 1 ? -t.amount : t.amount), 0);
    const diff = Math.round((bill.amount - sum) * 100) / 100;
    if (Math.abs(diff) >= 1) cardGaps.push({ date: d, bill: bill.amount, sum: Math.round(sum * 100) / 100, diff, count: parts.length });
  }

  return {
    fixes: { dupes, merges, close: paid.close },
    review: { probable, pendingStale, unsurePaid: paid.unsure, overdue, questions, cardGaps },
    counts: {
      dupes: dupes.length, merges: merges.length, close: paid.close.length,
      review: probable.length + pendingStale.length + paid.unsure.length + overdue.length + questions.length + cardGaps.length,
    },
  };
}

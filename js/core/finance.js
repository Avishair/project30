// PROJECT 30 - financial engine. Pure functions, no DOM, no storage.
// "state" is a plain snapshot: { settings, categories, transactions, recurring,
//   commitments, anchors, budgets, methods, marks, goals, rules }
// All money values are numbers in ILS. Transaction amounts are positive; the
// direction comes from the transaction kind.

import { addDays, addMonths, dateInMonth, diffDays, dayOfWeek, isoOfInstant, maxISO } from './dates.js';

const r2 = (n) => Math.round(n * 100) / 100;

// ---------- Kinds ----------
// budget: +1 counts as spending, -1 reduces spending, 0 not in budget
// bank:   +1 money in, -1 money out (only when the payment method touches the bank)
// income: counts as regular income
export const KINDS = {
  expense:            { label: 'הוצאה',               budget: 1,  bank: -1, income: false },
  refund:             { label: 'החזר / זיכוי',         budget: -1, bank: 1,  income: false },
  income:             { label: 'הכנסה',               budget: 0,  bank: 1,  income: true,  alwaysBank: true },
  gift:               { label: 'מתנה / חד-פעמי',       budget: 0,  bank: 1,  income: false, alwaysBank: true },
  reimbursement:      { label: 'החזר הוצאה משותפת',     budget: -1, bank: 1,  income: false, alwaysBank: true },
  card_bill:          { label: 'חיוב כרטיס אשראי',      budget: 0,  bank: -1, income: false, alwaysBank: true },
  savings_deposit:    { label: 'הפקדה לחיסכון',        budget: 0,  bank: -1, income: false, alwaysBank: true, savings: 1 },
  savings_withdrawal: { label: 'משיכה מחיסכון',        budget: 0,  bank: 1,  income: false, alwaysBank: true, savings: -1 },
  transfer_in:        { label: 'העברה נכנסת',          budget: 0,  bank: 1,  income: false, alwaysBank: true },
  transfer_out:       { label: 'העברה יוצאת',          budget: 0,  bank: -1, income: false, alwaysBank: true },
  cash_withdrawal:    { label: 'משיכת מזומן',          budget: 0,  bank: -1, income: false, alwaysBank: true },
};

export const METHOD_TYPES = {
  bank: 'עו״ש (הוראת קבע / העברה / צ׳ק)',
  debit: 'כרטיס דביט (יורד מהעו״ש)',
  credit: 'כרטיס אשראי (נצבר לחיוב חודשי)',
  cash: 'מזומן',
};

export function methodType(state, methodId) {
  const m = (state.methods || []).find((x) => x.id === methodId);
  return m ? m.type : 'bank';
}

export function personalAmount(tx) {
  const share = tx.personalShare == null || tx.personalShare === '' ? tx.amount : Number(tx.personalShare);
  return Number.isFinite(share) ? share : tx.amount;
}

// ---------- Cycles & weeks ----------
export function cycleOf(iso, startDay = 5) {
  const [y, m, d] = iso.split('-').map(Number);
  let cy = y, cm = m;
  const startThisMonth = dateInMonth(y, m, startDay);
  if (iso < startThisMonth) { cm -= 1; if (cm === 0) { cm = 12; cy -= 1; } }
  return cycleByKey(`${cy}-${String(cm).padStart(2, '0')}`, startDay);
}

export function cycleByKey(key, startDay = 5) {
  const [y, m] = key.split('-').map(Number);
  const start = dateInMonth(y, m, startDay);
  const nm = m === 12 ? 1 : m + 1, ny = m === 12 ? y + 1 : y;
  const end = addDays(dateInMonth(ny, nm, startDay), -1);
  return { key, start, end, days: diffDays(start, end) + 1 };
}

export function shiftCycleKey(key, n) {
  const [y, m] = key.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export function weekOf(iso, weekStart = 0) {
  const dow = dayOfWeek(iso);
  const back = (dow - weekStart + 7) % 7;
  const start = addDays(iso, -back);
  return { start, end: addDays(start, 6) };
}

// ---------- Budget ----------
// Returns how a transaction is distributed over budget cycles.
export function budgetSlices(tx, startDay = 5, settled = 0) {
  const k = KINDS[tx.kind];
  if (!k || k.budget === 0) return [];
  const sign = k.budget;
  // A reimbursement that repays the other person's part of a shared expense is not a spending cut:
  // the expense was already booked at the personal part only.
  if (settled > 0) {
    const rest = r2(tx.amount - settled);
    if (rest <= 0 || !tx.categoryId) return [];
    return [{ cycleKey: cycleOf(tx.date, startDay).key, date: tx.date, categoryId: tx.categoryId, amount: r2(sign * rest) }];
  }
  // Split transactions: each part goes to its own category (amounts are the personal parts).
  if (Array.isArray(tx.splits) && tx.splits.length) {
    const d = tx.installmentNo ? (tx.chargeDate || tx.date) : tx.date;
    const ck = cycleOf(d, startDay).key;
    return tx.splits.filter((s) => s.categoryId && Number(s.amount)).map((s) => ({ cycleKey: ck, date: d, categoryId: s.categoryId, amount: r2(sign * Number(s.amount)) }));
  }
  if (!tx.categoryId) return [];
  const amt = personalAmount(tx);
  const n = Math.max(1, Number(tx.installments) || 1);
  // Imported installment rows already represent one installment: book by charge date.
  if (tx.installmentNo) {
    const d = tx.chargeDate || tx.date;
    return [{ cycleKey: cycleOf(d, startDay).key, date: d, categoryId: tx.categoryId, amount: r2(sign * amt) }];
  }
  if (n === 1) return [{ cycleKey: cycleOf(tx.date, startDay).key, date: tx.date, categoryId: tx.categoryId, amount: r2(sign * amt) }];
  const per = r2(amt / n);
  const out = [];
  let rest = amt;
  for (let i = 0; i < n; i++) {
    const d = addMonths(tx.date, i);
    const a = i === n - 1 ? r2(rest) : per;
    rest -= per;
    out.push({ cycleKey: cycleOf(d, startDay).key, date: d, categoryId: tx.categoryId, amount: r2(sign * a) });
  }
  return out;
}

export function defaultBudgetItems(state) {
  const items = {};
  for (const c of state.categories || []) if (!c.archived) items[c.id] = Number(c.budget) || 0;
  return items;
}

// A saved snapshot wins; otherwise current category defaults.
export function budgetFor(state, cycleKey) {
  const snap = (state.budgets || {})[cycleKey];
  if (snap && snap.items) return { items: { ...snap.items }, rollover: { ...(snap.rollover || {}) }, saved: true };
  return { items: defaultBudgetItems(state), rollover: {}, saved: false };
}

// ---------- Shared expenses: what others still owe ----------
// An expense recorded with a personal part smaller than the amount creates an expected
// repayment. Reimbursements settle those first (an explicit settlesId wins; otherwise the
// same category, then oldest first, up to 120 days back). Only the excess reduces spending.
const _plan = new WeakMap();
export function reimbursementPlan(state) {
  const txs = state.transactions || [];
  if (_plan.has(txs)) return _plan.get(txs);
  const recs = txs.filter((t) => t.kind === 'expense' && !t.trashedAt && t.personalShare != null && t.personalShare !== '' && Number(t.personalShare) < t.amount)
    .map((t) => ({ id: t.id, date: t.date, merchant: t.merchant, categoryId: t.categoryId || null, expected: r2(t.amount - Number(t.personalShare)), received: 0 }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const settled = {};
  const reimb = txs.filter((t) => t.kind === 'reimbursement' && !t.trashedAt).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of reimb) {
    let left = t.amount;
    const since = addDays(t.date, -120);
    const targets = t.settlesId ? recs.filter((r) => r.id === t.settlesId)
      : recs.filter((r) => r.date <= t.date && r.date >= since).sort((a, b) => (a.categoryId === t.categoryId ? 0 : 1) - (b.categoryId === t.categoryId ? 0 : 1));
    for (const r of targets) {
      const take = r2(Math.min(left, r.expected - r.received));
      if (take <= 0) continue;
      r.received = r2(r.received + take); left = r2(left - take);
      if (left <= 0) break;
    }
    if (left < t.amount) settled[t.id] = r2(t.amount - left);
  }
  const plan = { settled, receivables: recs };
  _plan.set(txs, plan);
  return plan;
}
export function openReceivables(state) {
  return reimbursementPlan(state).receivables.map((r) => ({ ...r, open: r2(r.expected - r.received) })).filter((r) => r.open > 0.009);
}

export function spendingByCategory(state, cycleKey, { from, to } = {}) {
  const sd = state.settings.cycleStartDay;
  const map = {};
  const { settled } = reimbursementPlan(state);
  for (const tx of state.transactions || []) {
    if (tx.trashedAt) continue;
    for (const s of budgetSlices(tx, sd, settled[tx.id] || 0)) {
      if (s.cycleKey !== cycleKey) continue;
      if (from && s.date < from) continue;
      if (to && s.date > to) continue;
      map[s.categoryId] = r2((map[s.categoryId] || 0) + s.amount);
    }
  }
  return map;
}

function categoryTree(state) {
  const cats = (state.categories || []).filter((c) => !c.archived);
  return cats;
}

export function budgetSummary(state, today) {
  const sd = state.settings.cycleStartDay;
  const cyc = cycleOf(today, sd);
  const prev = cycleByKey(shiftCycleKey(cyc.key, -1), sd);
  const { items, rollover } = budgetFor(state, cyc.key);
  const spent = spendingByCategory(state, cyc.key);
  const spentPrev = spendingByCategory(state, prev.key);
  const elapsed = diffDays(cyc.start, today) + 1;
  const rows = [];
  for (const c of categoryTree(state)) {
    const planned = r2((items[c.id] || 0) + (rollover[c.id] || 0));
    const used = spent[c.id] || 0;
    const left = r2(planned - used);
    // Pace forecast only for variable categories with enough elapsed days.
    let forecastEnd = null;
    if (c.group === 'variable' && elapsed >= 7 && used > 0) forecastEnd = r2((used / elapsed) * cyc.days);
    else if (c.group === 'fixed') forecastEnd = Math.max(used, planned);
    rows.push({
      id: c.id, name: c.name, group: c.group, essential: !!c.essential, parentId: c.parentId || null,
      planned, spent: used, left, pct: planned > 0 ? used / planned : (used > 0 ? 1 : 0),
      prevSpent: spentPrev[c.id] || 0, over: used > planned ? r2(used - planned) : 0,
      forecastEnd, forecastOver: forecastEnd != null && forecastEnd > planned && used <= planned ? r2(forecastEnd - planned) : 0,
    });
  }
  // Uncategorised spending is shown, not hidden.
  let uncategorised = 0;
  for (const tx of state.transactions || []) {
    const k = KINDS[tx.kind];
    if (tx.trashedAt) continue;
    if (k && k.budget === 1 && !tx.categoryId && !(tx.splits && tx.splits.length) && cycleOf(tx.date, sd).key === cyc.key) uncategorised += personalAmount(tx);
  }
  const sum = (f) => r2(rows.reduce((a, r) => a + f(r), 0));
  const totalPlanned = sum((r) => r.planned);
  const totalSpent = r2(sum((r) => r.spent) + uncategorised);
  const variablePlanned = sum((r) => (r.group === 'variable' ? r.planned : 0));
  const wk = weekOf(today, state.settings.weekStart || 0);
  const weekSpentMap = spendingByCategory(state, cyc.key, { from: wk.start, to: wk.end });
  const varIds = new Set(rows.filter((r) => r.group === 'variable').map((r) => r.id));
  let weekSpent = 0;
  for (const [id, v] of Object.entries(weekSpentMap)) if (varIds.has(id)) weekSpent += v;
  const weeklyAllowance = r2((variablePlanned * 7) / cyc.days);
  return {
    cycle: cyc, rows, uncategorised: r2(uncategorised), totalPlanned, totalSpent,
    totalLeft: r2(totalPlanned - totalSpent), variablePlanned,
    week: { ...wk, allowance: weeklyAllowance, spent: r2(weekSpent), left: r2(weeklyAllowance - weekSpent) },
    budgetSaved: budgetFor(state, cyc.key).saved,
  };
}

// ---------- Income ----------
export function monthlyIncome(state) {
  let total = 0;
  for (const r of state.recurring || []) {
    if (!r.active || r.kind !== 'income') continue;
    total += (Number(r.amount) || 0) / (Number(r.everyMonths) || 1);
  }
  return r2(total);
}

export function plannedSurplus(state, today) {
  const sd = state.settings.cycleStartDay;
  const { items } = budgetFor(state, cycleOf(today, sd).key);
  const planned = Object.values(items).reduce((a, b) => a + b, 0);
  return { income: monthlyIncome(state), planned: r2(planned), surplus: r2(monthlyIncome(state) - planned) };
}

// ---------- Bank balance ----------
// The latest balance by the moment it is true for (a bank file's "as of"), not by when it was saved.
export function currentAnchor(state) {
  const tz = state.settings?.timezone;
  const list = (state.anchors || []).slice().sort((a, b) => {
    const sa = anchorStamp(a, tz), sb = anchorStamp(b, tz);
    return sa !== sb ? (sa < sb ? 1 : -1) : (a.at < b.at ? 1 : -1);
  });
  return list[0] || null;
}

export function bankEffect(tx, state) {
  const k = KINDS[tx.kind];
  if (!k) return null;
  if (tx.viaCard) return null; // card transactions reach the bank as the card's monthly charge
  const mt = methodType(state, tx.methodId);
  if (!k.alwaysBank && !(mt === 'bank' || mt === 'debit')) return null;
  const date = tx.postDate || tx.date;
  return { date, amount: r2(k.bank * tx.amount) };
}

// The calendar day a balance is true for. A balance taken from a bank file is true for the
// file's last movement day (asOf), not for the moment it was imported.
export function anchorDateOf(anchor, tz) {
  return anchor.asOf || isoOfInstant(anchor.at, tz);
}

function timeOfInstant(ts, tz) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts));
}
// 'YYYY-MM-DD HH:MM' of the moment a balance is true for (a file balance without a time: the date only).
export function anchorStamp(anchor, tz) {
  if (anchor.asOf) return anchor.asOfTime ? `${anchor.asOf} ${anchor.asOfTime}` : anchor.asOf;
  return `${isoOfInstant(anchor.at, tz)} ${timeOfInstant(anchor.at, tz)}`;
}
// Where a balance came from and when it is true for, in words: "מהבנק, נכון ל-17.12 12:05" / "שהקלדת ב-18.12 12:40".
export function anchorLabel(anchor, tz) {
  if (!anchor) return '';
  if (anchor.asOf) return `מהבנק, נכון ל-${fmtDate(anchor.asOf)}${anchor.asOfTime ? ' ' + anchor.asOfTime : ''}`;
  return `שהקלדת ב-${fmtDate(isoOfInstant(anchor.at, tz))} ${timeOfInstant(anchor.at, tz)}`;
}

// Is the transaction already reflected in the balance (typed, or read from a bank file)?
export function includedInAnchor(tx, anchor, tz) {
  if (!anchor) return true;
  if (tx.bankIncluded === true) return true;
  // "Not yet out" holds for the balance it was answered against; a newer balance asks again.
  if (tx.bankIncluded === false && anchor.at <= (tx.inBalAt || tx.createdAt || 0)) return false;
  const aDate = anchorDateOf(anchor, tz);
  const date = tx.postDate || tx.date;
  if (date < aDate) return true;
  if (date > aDate) return false;
  // Same day as a file balance: only rows that came from a bank file are inside it.
  if (anchor.asOf) return /import/.test(tx.source || '');
  return (tx.createdAt || 0) <= anchor.at;
}

export function estimatedBalance(state, today) {
  const anchor = currentAnchor(state);
  if (!anchor) return null;
  const tz = state.settings.timezone;
  let bal = anchor.amount, count = 0;
  const movements = [];
  for (const tx of state.transactions || []) {
    if (tx.trashedAt) continue;
    const e = bankEffect(tx, state);
    if (!e || e.date > today) continue;
    if (includedInAnchor(tx, anchor, tz)) continue;
    bal += e.amount; count++;
    movements.push({ id: tx.id, date: e.date, amount: e.amount, label: tx.merchant || KINDS[tx.kind]?.label || '', source: tx.source || 'manual' });
  }
  movements.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { anchor, balance: r2(bal), movementsSince: count, movements };
}

// ---------- Recurring ----------
export function occurrenceKey(rec, date) { return `${rec.id}@${date}`; }

export function occurrences(rec, from, to) {
  if (!rec.active) return [];
  const out = [];
  const every = Math.max(1, Number(rec.everyMonths) || 1);
  const start = rec.startDate || from;
  const [sy, sm] = start.split('-').map(Number);
  let i = 0;
  while (i < 400) {
    const t = sy * 12 + (sm - 1) + i * every;
    const d = dateInMonth(Math.floor(t / 12), (t % 12) + 1, Number(rec.day) || 1);
    i++;
    if (d < start) continue;
    if (d > to) break;
    if (rec.endDate && d > rec.endDate) break;
    if (d >= from) out.push(d);
  }
  return out;
}

// An occurrence of a fixed charge or income is done when it was marked, linked, or when a
// recorded transaction clearly is that payment: same direction through the bank, the same
// amount (±15% for estimated amounts and salary), within 7 days, and the same category or a
// similar name. Each transaction closes one occurrence at most.
function wordsOf(s) { return String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2); }
export function similarNames(a, b) {
  const A = wordsOf(a), B = wordsOf(b);
  return A.some((x) => B.some((y) => x === y || (x.length >= 3 && y.includes(x)) || (y.length >= 3 && x.includes(y))));
}
const _occ = new WeakMap();
function implicitMatches(state, rec) {
  const txs = state.transactions || [];
  let byRec = _occ.get(txs);
  if (!byRec) { byRec = new Map(); _occ.set(txs, byRec); }
  if (byRec.has(rec.id)) return byRec.get(rec.id);
  const sign = rec.kind === 'income' ? 1 : -1;
  const amt = Number(rec.amount) || 0;
  const tol = rec.estimated || rec.isSalary ? amt * 0.15 : 0.5;
  const linkedCats = new Set((state.categories || []).filter((c) => c.linkedRecurringId === rec.id).map((c) => c.id));
  const cands = [];
  for (const t of txs) {
    if (t.trashedAt || t.linkKey) continue;
    const e = bankEffect(t, state);
    if (!e || Math.sign(e.amount) !== sign) continue;
    if (Math.abs(t.amount - amt) > tol) continue;
    const sameCat = t.categoryId && (t.categoryId === rec.categoryId || linkedCats.has(t.categoryId));
    const salary = rec.isSalary && t.kind === 'income';
    if (!sameCat && !salary && !similarNames(t.merchant, rec.name)) continue;
    cands.push({ t, date: e.date });
  }
  const done = new Set();
  if (cands.length) {
    const dates = cands.map((c) => c.date).sort();
    const occ = occurrences(rec, addDays(dates[0], -7), addDays(dates[dates.length - 1], 7));
    const used = new Set();
    for (const d of occ) {
      let best = null;
      for (const c of cands) {
        if (used.has(c.t.id)) continue;
        const dd = Math.abs(diffDays(d, c.date));
        if (dd > 7) continue;
        if (!best || dd < best.dd) best = { c, dd };
      }
      if (best) { used.add(best.c.t.id); done.add(occurrenceKey(rec, d)); }
    }
  }
  byRec.set(rec.id, done);
  return done;
}
function occurrenceDone(state, key, rec = null) {
  if ((state.marks || {})[key]) return true;
  if ((state.transactions || []).some((t) => t.linkKey === key)) return true;
  return rec ? implicitMatches(state, rec).has(key) : false;
}

export function recurringTouchesBank(rec, state) {
  if (rec.kind === 'income') return true;
  const mt = methodType(state, rec.methodId);
  return mt === 'bank' || mt === 'debit';
}

export function nextSalary(state, today) {
  let best = null;
  for (const r of state.recurring || []) {
    if (!r.active || r.kind !== 'income' || !r.isSalary) continue;
    for (const d of occurrences(r, today, addDays(today, 70))) {
      if (occurrenceDone(state, occurrenceKey(r, d), r)) continue;
      if (!best || d < best.date) best = { date: d, amount: Number(r.amount), rec: r };
      break;
    }
  }
  return best;
}

// ---------- Paid one-off commitments ----------
// An open commitment is paid when a recorded transaction clearly is that payment: same direction,
// the same amount, close to the due date, and the same name or category. Unique both ways = certain.
export function paidCommitments(state, txs) {
  const close = [], unsure = [];
  const taken = new Set();
  for (const c of state.commitments || []) {
    if (c.status !== 'open') continue;
    const dir = c.kind === 'income' ? 1 : -1;
    const amt = Math.round(Number(c.amount) * 100);
    const around = c.dueDate || (c.createdAt ? isoOfInstant(c.createdAt, state.settings.timezone) : null);
    const cands = (txs || []).filter((t) => {
      if (t.trashedAt || taken.has(t.id) || t.commitmentId) return false;
      const k = KINDS[t.kind]; if (!k) return false;
      const tdir = Math.sign(k.bank || 0) || (k.budget === 1 ? -1 : 0);
      if (tdir !== dir) return false;
      if (Math.round(Number(t.amount) * 100) !== amt) return false;
      if (around && (t.date < addDays(around, -10) || t.date > addDays(around, 20))) return false;
      return similarNames(t.merchant, c.name) || (t.categoryId && t.categoryId === c.categoryId);
    });
    if (cands.length === 1) { close.push({ commitment: c, tx: cands[0] }); taken.add(cands[0].id); }
    else if (cands.length > 1) unsure.push({ commitment: c, txs: cands });
  }
  return { close, unsure };
}

export const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---------- History ----------
// Completed cycles with data, newest first. A cycle that started before your data did is
// used only if at least half of it is covered, scaled to a full cycle.
// Completed cycles that are fully covered by every payment source you import (bank file and card
// file): a cycle the card file does not cover is not a full cycle, even if the bank file does.
// Partial cycles are never stretched into a full one (spec 5.1).
export const COVER_GAP_DAYS = 14;
export function coverage(state) {
  // A source counts only by stretches it really covers, without holes:
  //  - imported files: each file's own date range is covered (union of the ranges);
  //  - without imports: entries no more than 14 days apart form one stretch (two far-apart entries
  //    are two stretches, not everything in between).
  // The card is a required source whenever you have a card (an active credit method or card data):
  // a cycle without card coverage is not a full cycle.
  const txDates = { bank: [], card: [] }, ranges = { bank: [], card: [] };
  for (const t of state.transactions || []) {
    if (t.trashedAt) continue;
    const mt = methodType(state, t.methodId);
    const g = t.viaCard || mt === 'credit' ? 'card' : mt === 'bank' || mt === 'debit' ? 'bank' : null;
    if (g) txDates[g].push(t.date);
  }
  const imports = state.settings.imports || [];
  const lastImport = { bank: null, card: null };
  for (const im of imports) {
    const g = im.source === 'credit' ? 'card' : im.source === 'bank' ? 'bank' : null;
    if (!g || !im.from) continue;
    ranges[g].push([im.from, im.to || im.from]);
    if (!lastImport[g] || (im.at || 0) > lastImport[g]) lastImport[g] = im.at || 0;
  }
  const merge = (list, gap) => {
    const out = [];
    for (const [a, b] of list.slice().sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) {
      const last = out[out.length - 1];
      if (last && diffDays(last[1], a) <= gap) { if (b > last[1]) last[1] = b; } else out.push([a, b]);
    }
    return out;
  };
  const sources = {};
  for (const g of ['bank', 'card']) {
    const segs = ranges[g].length ? merge(ranges[g], 1) : merge(txDates[g].map((d) => [d, d]), COVER_GAP_DAYS);
    if (!segs.length) continue;
    const cur = segs[segs.length - 1];
    sources[g] = { from: cur[0], to: cur[1], segments: segs, byImport: ranges[g].length > 0, lastImportAt: lastImport[g] };
  }
  const hasCard = (state.methods || []).some((m) => m.type === 'credit' && !m.archived) || txDates.card.length > 0 || ranges.card.length > 0;
  const required = ['bank', ...(hasCard ? ['card'] : [])];
  const missingSources = required.filter((g) => !sources[g]);
  if (!Object.keys(sources).length) return { from: null, to: null, sources, required, missingSources };
  // Common coverage: the latest unbroken stretch that every required source covers.
  if (missingSources.length && !sources.bank && !sources.card) return { from: null, to: null, sources, required, missingSources };
  const present = required.filter((g) => sources[g]).map((g) => sources[g]);
  const from = present.reduce((m, x) => (x.from > m ? x.from : m), present[0].from);
  const to = present.reduce((m, x) => (x.to < m ? x.to : m), present[0].to);
  return { from, to: to < from ? from : to, sources, required, missingSources, full: !missingSources.length && to >= from };
}

export function history(state, today, max = 6) {
  const sd = state.settings.cycleStartDay;
  const cov = coverage(state);
  const cur = cycleOf(today, sd);
  if (!cov.from) return { cycles: [], dataStart: null, current: cur, currentDays: 0, coverage: cov, partialDays: 0 };
  const cycles = [];
  for (let i = 1; i <= 24 && cycles.length < max; i++) {
    const c = cycleByKey(shiftCycleKey(cur.key, -i), sd);
    if (c.end < cov.from) break;
    // full only if every required source covers it without a hole
    if (cov.full && c.start >= cov.from && c.end <= cov.to) cycles.push({ ...c, scale: 1, partial: false });
  }
  const covStart = cov.from > cur.start ? cov.from : cur.start;
  return { cycles, dataStart: cov.from, current: cur, currentDays: diffDays(covStart, today) + 1, coverage: cov,
    partialDays: cycles.length ? 0 : Math.max(0, diffDays(cov.from, today) + 1) };
}

// Per category: typical spending per full cycle (the median, so one unusual month does not drive it,
// and nothing is deleted because it looks unusual), its range, trend and certainty.
// A purchase is left out of the habit only if you marked it as one-off yourself.
export function habits(state, today) {
  const H = history(state, today);
  const sd = state.settings.cycleStartDay;
  const { settled } = reimbursementPlan(state);
  const byCat = new Map();
  const add = (cat, cyc, s, t) => { if (!byCat.has(cat)) byCat.set(cat, { slices: [] }); byCat.get(cat).slices.push({ cyc, amount: s.amount, tx: t }); };
  const keys = new Set(H.cycles.map((c) => c.key));
  const allSlices = new Map();
  for (const t of state.transactions || []) {
    if (t.trashedAt) continue;
    for (const s of budgetSlices(t, sd, settled[t.id] || 0)) {
      if (keys.has(s.cycleKey) || s.cycleKey === H.current?.key) add(s.categoryId, s.cycleKey, s, t);
      if (!allSlices.has(s.categoryId)) allSlices.set(s.categoryId, []);
      allSlices.get(s.categoryId).push({ date: s.date, amount: s.amount, tx: t });
    }
  }
  const span = H.coverage?.from ? diffDays(H.coverage.from, today) + 1 : 0;
  const out = {};
  for (const c of state.categories || []) {
    if (c.archived) continue;
    const sl = byCat.get(c.id)?.slices || [];
    const past = sl.filter((x) => x.cyc !== H.current?.key);
    const amts = past.map((x) => x.amount).filter((a) => a > 0);
    const usual = median(amts) || 0;
    const seen = new Map();
    for (const x of past) { const m = normMerchant(x.tx.merchant); seen.set(m, (seen.get(m) || new Set()).add(x.cyc)); }
    // Unusual purchases are shown (rule R11), not removed. Only your own "one-off" mark removes one.
    const once = (x) => (seen.get(normMerchant(x.tx.merchant))?.size || 0) <= 1;
    const cycTotal = (k) => past.filter((y) => y.cyc === k).reduce((a, y) => a + y.amount, 0);
    const unusual = past.filter((x) => once(x) && (
      // a category with a habit: far above the usual purchase
      (amts.length >= 4 && x.amount > Math.max(3 * usual, 200))
      // a sparse category: one big purchase, with the other full cycles at under a quarter of it
      || (amts.length < 4 && x.amount >= 500 && H.cycles.length >= 2 && H.cycles.every((cy) => cy.key === x.cyc || cycTotal(cy.key) < x.amount * 0.25))));
    const marked = past.filter((x) => x.tx.oneOff);
    const markedIds = new Set(marked.map((x) => x.tx.id));
    // Unusual purchases are not deleted: they move from the habit to "irregular expenses", which the
    // plan still allocates for (as an average per cycle). Your own one-off mark does the same.
    const unusualIds = new Set(unusual.map((x) => x.tx.id));
    const totals = H.cycles.map((cy) => r2(past.filter((x) => x.cyc === cy.key && !markedIds.has(x.tx.id) && !unusualIds.has(x.tx.id)).reduce((a, x) => a + x.amount, 0)));
    const n = H.cycles.length;
    let typical = n ? median(totals) : null;
    let certainty = n >= 3 ? 'high' : n >= 1 ? 'low' : 'none';
    let range = n ? [Math.min(...totals), Math.max(...totals)] : null;
    // No full cycle yet: a first range from the partial data (at least two weeks), never one exact number.
    if (!n && span >= 14) {
      const recent = (allSlices.get(c.id) || []).filter((x) => x.date >= H.coverage.from && x.date <= today && !x.tx.oneOff);
      const sum = recent.reduce((a, x) => a + x.amount, 0);
      if (sum > 0) { const perCycle = (sum / span) * H.current.days; range = [r2(perCycle * 0.8), r2(perCycle * 1.2)]; typical = r2(perCycle); certainty = 'range'; }
    }
    // Trend only with three or more full cycles.
    let spike = null;
    if (n >= 3) {
      const earlier = median(totals.slice(1));
      if (earlier > 50 && totals[0] > earlier * 1.25) spike = { last: totals[0], earlier: r2(earlier) };
    }
    // A weekly pattern only after several repeating weeks.
    const wd = [0, 0, 0, 0, 0, 0, 0];
    for (const x of past) if (!markedIds.has(x.tx.id) && x.amount > 0) wd[dayOfWeek(x.tx.date)] += x.amount;
    const wsum = wd.reduce((a, b) => a + b, 0);
    const curSpent = r2(sl.filter((x) => x.cyc === H.current?.key).reduce((a, x) => a + x.amount, 0));
    out[c.id] = { typical: typical == null ? null : r2(typical), totals, range, certainty, cycles: n,
      oneOffs: marked.map((x) => ({ id: x.tx.id, date: x.tx.date, merchant: x.tx.merchant, amount: x.amount })),
      unusual: unusual.map((x) => ({ id: x.tx.id, date: x.tx.date, merchant: x.tx.merchant, amount: x.amount })),
      spike, weekday: span >= 42 && past.length >= 20 && wsum > 0 ? wd.map((v) => v / wsum) : null, spentNow: curSpent };
  }
  return { ...H, byCategory: out };
}

// The bank charges of one card transaction: one charge, or one per installment (each on its own
// month), so a purchase whose first installment already passed still has its later ones ahead.
export function cardCharges(tx, firstCharge) {
  if (!firstCharge) return [];
  if (tx.installments > 1 && !tx.installmentNo) {
    const n = Math.max(1, Number(tx.installments));
    return Array.from({ length: n }, (_, i) => ({ date: addMonths(firstCharge, i), amount: installmentShare(tx.amount, n, i), i }));
  }
  return [{ date: firstCharge, amount: Number(tx.amount), i: 0 }];
}

// One installment in whole agorot: 1,000 / 3 = 333.33, 333.33, 333.34 (the last takes the rest).
export function installmentShare(amount, n, i) {
  const c = Math.round(Number(amount) * 100), per = Math.floor(c / n);
  return (i === n - 1 ? c - per * (n - 1) : per) / 100;
}

// ---------- Forecast ----------
// Next card charge strictly after a purchase date (e.g. charge day 10: 10.9→10.10, 7.10→10.10).
export function nextChargeDate(iso, day) {
  let d = dateInMonth(+iso.slice(0, 4), +iso.slice(5, 7), day);
  if (d <= iso) d = addMonths(d, 1);
  return d;
}
// Share of each category's recent spending that went on a credit card (0..1).
export function creditShareByCategory(state, today) {
  const since = addDays(today, -120);
  const tot = {}, card = {};
  for (const tx of state.transactions || []) {
    const k = KINDS[tx.kind];
    if (tx.trashedAt || !k || k.budget !== 1 || !tx.categoryId || tx.date < since) continue;
    const a = personalAmount(tx);
    tot[tx.categoryId] = (tot[tx.categoryId] || 0) + a;
    if (tx.viaCard || methodType(state, tx.methodId) === 'credit') card[tx.categoryId] = (card[tx.categoryId] || 0) + a;
  }
  const out = {};
  for (const id of Object.keys(tot)) if (tot[id] >= 50) out[id] = (card[id] || 0) / tot[id];
  return out;
}
export const SCENARIOS = {
  optimistic: { label: 'הקצה הנמוך של ההרגלים', factor: 1 },
  realistic: { label: 'ריאלי', factor: 1 },
  conservative: { label: 'הקצה הגבוה של ההרגלים', factor: 1 },
};

export function forecast(state, { today, horizon, scenario = 'realistic', includeEstimates = false, extra = [] }) {
  const eb = estimatedBalance(state, today);
  if (!eb) return { unknown: true };
  const tz = state.settings.timezone;
  const anchorDate = anchorDateOf(eb.anchor, tz);
  const sd = state.settings.cycleStartDay;
  const events = [];

  // One-off commitments
  for (const c of state.commitments || []) {
    if (c.status !== 'open') continue;
    const sign = c.kind === 'income' ? 1 : -1;
    const due = c.dueDate || null;
    const date = !due || due < today ? today : due;
    if (date > horizon) continue;
    events.push({ date, amount: r2(sign * Number(c.amount)), label: c.name, source: 'commitment', id: c.id, kind: 'known',
      note: !due ? 'ללא תאריך - נספר מיידית' : due < today ? 'מועד עבר, טרם סומן כשולם' : '' });
  }
  // Recurring bank items
  for (const r of state.recurring || []) {
    if (!r.active || !recurringTouchesBank(r, state)) continue;
    const sign = r.kind === 'income' ? 1 : -1;
    for (const d of occurrences(r, anchorDate, horizon)) {
      const key = occurrenceKey(r, d);
      if (occurrenceDone(state, key, r)) continue;
      const date = d < today ? today : d;
      events.push({ date, amount: r2(sign * Number(r.amount)), label: r.name, source: 'recurring', id: key, kind: 'known',
        note: d < today ? 'מועד עבר, טרם סומן' : (r.estimated ? 'סכום משוער' : '') });
    }
  }
  // Future-dated transactions
  for (const tx of state.transactions || []) {
    if (tx.trashedAt) continue;
    const e = bankEffect(tx, state);
    if (!e || e.date <= today || e.date > horizon) continue;
    if (includedInAnchor(tx, eb.anchor, tz)) continue;
    events.push({ date: e.date, amount: e.amount, label: tx.merchant || KINDS[tx.kind].label, source: 'transaction', id: tx.id, kind: 'known', note: '' });
  }
  for (const x of extra) events.push({ ...x, kind: x.kind || 'known', source: x.source || 'extra' });

  // Card transactions already recorded but not yet charged: known future bank outflows.
  const chargeDay = Number(state.settings.creditChargeDay) || null;
  if (chargeDay) {
    const byDate = {};
    // A charge counts if it is still ahead: not before today, not already inside the balance, within the horizon.
    const ahead = (d) => d >= today && d > anchorDate && d <= horizon;
    for (const tx of state.transactions || []) {
      if (tx.trashedAt) continue;
      if (!tx.viaCard && methodType(state, tx.methodId) !== 'credit') continue;
      const k = KINDS[tx.kind];
      if (!k) continue;
      const sign = k.budget === -1 || k.bank === 1 ? 1 : -1;
      const cd = tx.chargeDate || nextChargeDate(tx.date, chargeDay);
      for (const { date, amount } of cardCharges(tx, cd)) if (ahead(date)) byDate[date] = (byDate[date] || 0) + sign * amount;
    }
    for (const [d, a] of Object.entries(byDate)) if (Math.abs(a) >= 0.01) events.push({ date: d, amount: r2(a), label: 'חיוב כרטיס אשראי צפוי (עסקאות שנרשמו)', source: 'card', kind: 'known', note: 'לפי עסקאות האשראי שכבר רשומות' });
  }

  // Estimated spending until the horizon, per category (see estimateParts). The part that usually
  // goes on the credit card reaches the bank only on the card's charge day.
  if (includeEstimates) {
    const cardEst = {};
    for (const part of estimateParts(state, today, horizon, scenario)) {
      for (const d of part.days) {
        if (d.now > 0) events.push({ date: d.date, amount: -d.now / 100, label: 'אומדן הוצאות', source: 'estimate', kind: 'estimate', categoryId: part.categoryId, note: '' });
        if (d.card > 0 && d.chargeDate <= horizon) cardEst[d.chargeDate] = (cardEst[d.chargeDate] || 0) + d.card;
      }
    }
    for (const [d, a] of Object.entries(cardEst)) events.push({ date: d, amount: -a / 100, label: 'אומדן הוצאות באשראי (ביום חיוב הכרטיס)', source: 'estimate', kind: 'estimate', note: '' });
  }

  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.amount - b.amount));
  // Daily series
  const series = [];
  let bal = eb.balance, i = 0;
  // Within a day the order of charges and credits is not known: charges first (the conservative
  // order), so a credit due the same day never hides a moment below the limit. low = that moment.
  for (let d = today; d <= horizon; d = addDays(d, 1)) {
    let low = bal;
    while (i < events.length && events[i].date === d) { bal = r2(bal + events[i].amount); low = Math.min(low, bal); i++; }
    series.push({ date: d, balance: bal, low });
  }
  const limit = Number(state.settings.overdraftLimit) || 0;
  const lowOf = (p) => (p.low != null ? p.low : p.balance);
  let min = series[0] ? { ...series[0], balance: lowOf(series[0]) } : { date: today, balance: eb.balance };
  for (const p of series) if (lowOf(p) < min.balance) min = { ...p, balance: lowOf(p) };
  const salary = nextSalary(state, today);
  let beforeSalary = null;
  if (salary && salary.date <= addDays(horizon, 1)) {
    const pts = series.filter((p) => p.date < salary.date);
    const minBefore = pts.length ? pts.reduce((m, p) => (lowOf(p) < lowOf(m) ? p : m), pts[0]) : { date: today, balance: eb.balance };
    beforeSalary = { salaryDate: salary.date, lowest: lowOf(minBefore), lowestDate: minBefore.date, endBalance: pts.length ? pts[pts.length - 1].balance : eb.balance };
  }
  // Overdraft exit: first date from which balance stays >= 0 through the horizon.
  let exitDate = null;
  const inOverdraftNow = eb.balance < 0 || series.some((p) => p.balance < 0);
  if (inOverdraftNow) {
    for (let j = series.length - 1; j >= 0; j--) {
      if (series[j].balance < 0) { exitDate = j + 1 < series.length ? series[j + 1].date : null; break; }
    }
  }
  return {
    unknown: false, start: eb, events, series, min, beforeSalary, salary,
    overLimit: series.find((p) => lowOf(p) < -limit) || null,
    negative: series.find((p) => lowOf(p) < 0) || null,
    exitOverdraft: inOverdraftNow ? exitDate : 'none', limit, scenario, includeEstimates,
  };
}

// ---------- Free until salary (the home screen's main number) ----------
// The next salary dates, from the salary recurring item(s), skipping those already received.
export function salaryDates(state, today, n = 2) {
  const out = [];
  for (const r of state.recurring || []) {
    if (!r.active || r.kind !== 'income' || !r.isSalary) continue;
    for (const d of occurrences(r, today, addDays(today, 40 * n + 40))) {
      if (occurrenceDone(state, occurrenceKey(r, d), r)) continue;
      out.push(d);
    }
  }
  return [...new Set(out)].sort().slice(0, n);
}

// Transparent formula: balance today - known charges - estimated spending, until the day before the
// salary. "Free" is the LOWEST point of that path (not only its end), so a charge in the middle is respected.
export function freeUntilSalary(state, today, { extra = [], scenario = 'realistic' } = {}) {
  const [s1] = salaryDates(state, today, 1);
  if (!s1) return { status: 'nosalary' };
  const horizon = addDays(s1, -1);
  if (horizon < today) return { status: 'nosalary' };
  const fc = forecast(state, { today, horizon, includeEstimates: true, extra, scenario });
  if (fc.unknown) return { status: 'nobalance' };
  let known = 0, estimate = 0, income = 0, extraSum = 0;
  for (const e of fc.events) {
    if (e.date > horizon) continue;
    if (e.source === 'extra') extraSum += e.amount;
    else if (e.kind === 'estimate') estimate += e.amount;
    else if (e.amount > 0) income += e.amount;
    else known += e.amount;
  }
  const end = fc.series.length ? fc.series[fc.series.length - 1].balance : fc.start.balance;
  return {
    status: 'ok', salaryDate: s1, days: diffDays(today, s1), balance: fc.start.balance, anchorAt: fc.start.anchor.at, anchorDate: anchorDateOf(fc.start.anchor, state.settings.timezone), anchorFromFile: !!fc.start.anchor.asOf,
    known: r2(known), estimate: r2(estimate), income: r2(income), extra: r2(extraSum),
    free: fc.min.balance, lowDate: fc.min.date, endBalance: end, lowIsEarlier: fc.min.balance < end - 0.005,
    series: fc.series, events: fc.events, limit: fc.limit, overLimit: !!fc.overLimit,
  };
}

// Expected spending per category from today to `horizon`, day by day, in agorot.
// Realistic: your own pace (typical spending per cycle, one-offs out, spread by the weekdays you
// usually spend on). Where there is no history yet, what is left of the budget, marked as uncertain.
// Categories linked to a fixed charge are not here: that charge is already a known event.
// Spending already made this cycle is in the balance and is never counted again.
export function estimateParts(state, today, horizon, scenario = 'realistic') {
  const factor = (SCENARIOS[scenario] || SCENARIOS.realistic).factor;
  const sd = state.settings.cycleStartDay;
  const chargeDay = Number(state.settings.creditChargeDay) || null;
  const linked = new Set((state.categories || []).filter((c) => c.linkedRecurringId).map((c) => c.id));
  const share = chargeDay ? creditShareByCategory(state, today) : {};
  const hab = habits(state, today).byCategory;
  const out = [];
  let cyc = cycleOf(today, sd), guard = 0;
  while (cyc.start <= horizon && guard++ < 24) {
    const { items, rollover } = budgetFor(state, cyc.key);
    const spent = spendingByCategory(state, cyc.key);
    const from = maxISO(cyc.start, today);
    const to = cyc.end < horizon ? cyc.end : horizon;
    const daysLeft = diffDays(from, cyc.end) + 1;
    for (const c of state.categories || []) {
      if (c.archived || linked.has(c.id)) continue;
      const hb = hab[c.id];
      // Fixed categories with no fixed charge behind them follow their budget; variable ones your pace.
      const byHabit = c.group !== 'fixed' && hb && hb.typical != null && hb.certainty !== 'none';
      // Total expected for the rest of this cycle. Scenarios use your own range, not a hidden multiplier:
      // conservative = the high end of what you really spent, optimistic = the low end.
      const perCycle = byHabit ? (scenario === 'conservative' && hb.range ? hb.range[1] : scenario === 'optimistic' && hb.range ? hb.range[0] : hb.typical) : null;
      const total = byHabit ? (perCycle / cyc.days) * daysLeft
        : Math.max(0, ((items[c.id] || 0) + (rollover[c.id] || 0)) - (spent[c.id] || 0));
      if (total <= 0) continue;
      const amount = Math.round(total * 100);
      // Spread over the days left, by your weekday pattern when known; whole agorot that add up.
      const days = [];
      for (let d = from; d <= cyc.end; d = addDays(d, 1)) days.push(d);
      const wts = days.map((d) => (hb?.weekday ? hb.weekday[dayOfWeek(d)] + 0.02 : 1));
      const wsum = wts.reduce((x, y) => x + y, 0);
      const f = share[c.id] || 0;
      let given = 0, givenCard = 0;
      const cardTotal = Math.round(amount * f), nowTotal = amount - cardTotal;
      const rows = [];
      days.forEach((d, j) => {
        const last = j === days.length - 1;
        const n = last ? nowTotal - given : Math.floor((nowTotal * wts[j]) / wsum);
        const k = last ? cardTotal - givenCard : Math.floor((cardTotal * wts[j]) / wsum);
        given += n; givenCard += k;
        if (d <= to) rows.push({ date: d, now: n, card: k, chargeDate: chargeDay ? nextChargeDate(d, chargeDay) : d });
      });
      out.push({ cycle: cyc.key, categoryId: c.id, name: c.name, byHabit, certainty: byHabit ? hb.certainty : 'none', typical: hb?.typical ?? null,
        planned: r2((items[c.id] || 0) + (rollover[c.id] || 0)), spent: r2(spent[c.id] || 0), factor, cardShare: f, days: rows });
    }
    cyc = cycleByKey(shiftCycleKey(cyc.key, 1), sd);
  }
  return out;
}

// For "how was this calculated": the same parts, summed per category within the horizon.
export function explainEstimate(state, today, horizon, scenario = 'realistic') {
  const out = [];
  for (const p of estimateParts(state, today, horizon, scenario)) {
    const now = p.days.reduce((a, d) => a + d.now, 0);
    const card = p.days.reduce((a, d) => a + (d.chargeDate <= horizon ? d.card : 0), 0);
    const later = p.days.reduce((a, d) => a + (d.chargeDate > horizon ? d.card : 0), 0);
    out.push({ ...p, days: undefined, amount: -r2((now + card) / 100), cardAfterHorizon: r2(later / 100), remaining: r2(Math.max(0, p.planned - p.spent)) });
  }
  return out.sort((a, b) => a.amount - b.amount);
}

// The cycle after the next salary: the lowest point between that salary and the one after it.
export function nextCycleFree(state, today, { extra = [], scenario = 'realistic' } = {}) {
  const [s1, s2] = salaryDates(state, today, 2);
  if (!s1 || !s2) return null;
  const fc = forecast(state, { today, horizon: addDays(s2, -1), includeEstimates: true, extra, scenario });
  if (fc.unknown) return null;
  const pts = fc.series.filter((p) => p.date >= s1);
  if (!pts.length) return null;
  const min = pts.reduce((m, p) => (p.balance < m.balance ? p : m), pts[0]);
  return { from: s1, to: addDays(s2, -1), free: min.balance, lowDate: min.date, endBalance: pts[pts.length - 1].balance };
}

// Four budget layers, derived from what each category already is (no new data needed):
// commitments = fixed, protected = essential, flexible = the other variable ones, future = savings.
export function categoryLayer(c) {
  if (c.layer) return c.layer;
  if (c.group === 'fixed') return 'commit';
  if (c.group === 'savings' || /חיסכון|קרן|השקע/.test(c.name || '')) return 'future';
  if (c.essential) return 'protect';
  return 'flex';
}
export const LAYERS = [
  ['commit', 'התחייבויות', 'שכירות, חשבונות, תשלומים'],
  ['protect', 'מוגנות', 'מה שהגדרת כחיוני'],
  ['flex', 'גמישות', 'כל השאר'],
  ['future', 'בניית העתיד', 'חיסכון ומטרות'],
];
export function budgetLayers(state, today) {
  const bs = budgetSummary(state, today);
  const by = {};
  for (const [id, name, desc] of LAYERS) by[id] = { id, name, desc, planned: 0, spent: 0, cats: [] };
  for (const r of bs.rows) {
    const c = (state.categories || []).find((x) => x.id === r.id) || r;
    const L = by[categoryLayer(c)];
    L.planned = r2(L.planned + r.planned); L.spent = r2(L.spent + r.spent); L.cats.push(r.name);
  }
  return { summary: bs, layers: LAYERS.map(([id]) => by[id]) };
}

// ---------- Savings & goals ----------
export function savingsBalance(state) {
  let bal = Number(state.settings.savingsOpening) || 0;
  for (const tx of state.transactions || []) {
    const k = KINDS[tx.kind];
    if (!tx.trashedAt && k && k.savings) bal += k.savings * tx.amount;
  }
  return r2(bal);
}

export const METRIC_SOURCES = {
  manual: 'עדכון ידני',
  emergency_fund: 'יתרת חיסכון בפועל',
  net_salary: 'שכר נטו נוכחי (מההגדרות)',
  gross_salary: 'שכר ברוטו נוכחי (מההגדרות)',
  overdraft: 'יציאה מהמינוס (הנקודה הנמוכה עד המשכורת)',
  none: 'לא מדיד מספרית',
};

export function goalMetric(goal, state, today) {
  const src = goal.metricSource || 'none';
  const target = goal.targetValue === '' || goal.targetValue == null ? null : Number(goal.targetValue);
  let current = null;
  if (src === 'manual') current = goal.currentValue === '' || goal.currentValue == null ? null : Number(goal.currentValue);
  if (src === 'emergency_fund') current = savingsBalance(state);
  if (src === 'net_salary') current = Number(state.settings.salary?.currentNet) || null;
  if (src === 'gross_salary') current = Number(state.settings.salary?.currentGross) || null;
  if (src === 'overdraft') {
    // Use the lowest point expected before the next salary (known obligations),
    // so an uncharged rent payment does not look like "out of overdraft".
    const eb = estimatedBalance(state, today);
    current = eb ? eb.balance : null;
    if (eb) {
      const sal = nextSalary(state, today);
      const fc = forecast(state, { today, horizon: sal ? addDays(sal.date, -1) : addDays(today, 31) });
      if (!fc.unknown) current = Math.min(eb.balance, fc.min.balance);
    }
    const base = Number(goal.baseline);
    if (current == null || !Number.isFinite(base) || base >= 0) return { current, target: 0, pct: null };
    const pct = Math.max(0, Math.min(1, (current - base) / (0 - base)));
    return { current, target: 0, pct };
  }
  if (src === 'none' || current == null || target == null || !Number.isFinite(target) || target === 0) {
    return { current, target, pct: null };
  }
  const base = Number(goal.baseline) || 0;
  const pct = Math.max(0, Math.min(1, (current - base) / (target - base)));
  return { current, target, pct };
}

// ---------- Purchase check ----------
export function affordCheck(state, today, { amount, categoryId, date, methodId, installments = 1 }) {
  amount = Number(amount);
  const sd = state.settings.cycleStartDay;
  const tx = { kind: 'expense', amount, categoryId, date, methodId, installments };
  const slices = budgetSlices(tx, sd);
  const cyc = cycleOf(date, sd);
  const thisCycleAmount = slices.filter((s) => s.cycleKey === cyc.key).reduce((a, s) => a + s.amount, 0);
  const summary = budgetSummary(state, date >= today ? date : today);
  const row = summary.rows.find((r) => r.id === categoryId);
  const catLeftAfter = row ? r2(row.left - thisCycleAmount) : null;
  const isVariable = row && row.group === 'variable';
  const inWeek = date >= summary.week.start && date <= summary.week.end;
  const weekLeftAfter = isVariable && inWeek ? r2(summary.week.left - thisCycleAmount) : summary.week.left;
  const monthLeftAfter = r2(summary.totalLeft - thisCycleAmount);

  const salary = nextSalary(state, today);
  const horizon = salary ? addDays(salary.date, -1) : addDays(today, 31);
  const mt = methodType(state, methodId);
  const extra = [];
  if (mt === 'bank' || mt === 'debit') extra.push({ date: date < today ? today : date, amount: -amount, label: 'הרכישה הנבדקת' });
  else if (mt === 'credit') {
    const day = Number(state.settings.creditChargeDay) || null;
    let d = date;
    if (day) { d = dateInMonth(+date.slice(0, 4), +date.slice(5, 7), day); if (d <= date) d = addMonths(d, 1); }
    const n = Math.max(1, Number(installments) || 1);
    for (let i = 0; i < n; i++) extra.push({ date: addMonths(d < today ? today : d, i), amount: -r2(amount / n), label: 'הרכישה הנבדקת (אשראי)' });
  }
  const base = forecast(state, { today, horizon, includeEstimates: true });
  const withIt = forecast(state, { today, horizon, includeEstimates: true, extra });
  let bank = null;
  if (!base.unknown) {
    bank = {
      lowestBefore: base.min.balance, lowestAfter: withIt.min.balance, lowestDate: withIt.min.date,
      overLimitAfter: !!withIt.overLimit, negativeAfter: !!withIt.negative, limit: base.limit,
      creditTimingUnknown: mt === 'credit' && !state.settings.creditChargeDay,
    };
  }
  // Until the salary, and the cycle after it (a card charge usually lands there).
  const freeBefore = freeUntilSalary(state, today);
  const freeAfter = freeUntilSalary(state, today, { extra });
  const nextBefore = nextCycleFree(state, today);
  const nextAfter = nextCycleFree(state, today, { extra });
  const sal1 = salary ? salary.date : null;
  const lastCharge = extra.length ? extra[extra.length - 1].date : null;
  const hitsNextCycle = !!(sal1 && extra.some((e) => e.date >= sal1));
  const allAfterSalary = !!(sal1 && extra.length && extra.every((e) => e.date >= sal1));

  const surplus = plannedSurplus(state, today);
  const overBudgetPart = row ? Math.max(0, thisCycleAmount - Math.max(0, row.left)) : thisCycleAmount;
  const surplusAfter = r2(surplus.surplus - overBudgetPart);

  // A category with enough room to rebalance (never a protected/essential one).
  let rebalance = null;
  if (catLeftAfter != null && catLeftAfter < 0) {
    const need = r2(-catLeftAfter);
    const cand = summary.rows.filter((r) => r.id !== categoryId && r.group === 'variable' && !r.essential && r.left >= need).sort((a, b) => b.left - a.left)[0];
    if (cand) rebalance = { fromId: cand.id, fromName: cand.name, fromLeft: cand.left, amount: need, cycleKey: summary.cycle.key };
  }

  const essentialsAtRisk = bank && bank.overLimitAfter && !base.overLimit;
  const catName = row ? row.name : 'הקטגוריה';
  let title, detail, tone;
  if (!bank) {
    title = 'אין מספיק מידע להמלצה מדויקת.'; tone = 'info';
    detail = 'חסרה יתרה עדכנית, ולכן אי אפשר לחשב את ההשפעה על העו״ש.';
  } else if (essentialsAtRisk) {
    title = 'נדרשת התאמה לפני הרכישה.'; tone = 'danger';
    detail = 'לפי התחזית, היתרה תחרוג ממסגרת המינוס לפני המשכורת ועלולה לפגוע בתשלום קרוב.';
  } else if (bank.overLimitAfter) {
    title = 'נדרשת התאמה לפני הרכישה.'; tone = 'danger';
    detail = 'כבר לפני הרכישה התחזית חורגת ממסגרת המינוס לפני המשכורת. הרכישה תגדיל את החריגה.';
  } else if (hitsNextCycle && nextBefore && nextAfter && nextBefore.free < 0) {
    title = 'נדרשת התאמה לפני הרכישה.'; tone = 'danger';
    detail = 'המחזור הבא כבר צפוי להתחיל במינוס, והחיוב יגדיל אותו. אם זה נחוץ, אפשר לפרוס או לחכות.';
  } else if (hitsNextCycle && nextAfter && nextAfter.free < 0) {
    title = 'אפשרי עכשיו, אבל המחזור הבא ייכנס למינוס.'; tone = 'warn';
    detail = 'עד המשכורת התזרים מחזיק, אבל החיוב יורד במחזור הבא ומוריד אותו מתחת לאפס.';
  } else if (bank.lowestAfter < 0 && bank.lowestBefore >= 0) {
    title = 'אפשרי, אבל תיכנס למינוס לפני המשכורת.'; tone = 'warn';
    detail = 'הנקודה הנמוכה בתזרים תרד מתחת לאפס.';
  } else if (allAfterSalary) {
    title = catLeftAfter != null && catLeftAfter < 0 ? `אפשרי, על חשבון המחזור הבא. כדאי לאזן את ${catName}.` : 'אפשרי, על חשבון המחזור הבא.';
    tone = catLeftAfter != null && catLeftAfter < 0 ? 'warn' : 'ok';
    detail = `עד המשכורת התזרים לא נפגע, כי החיוב יורד ב-${fmtDate(lastCharge)}. זה כסף של המחזור הבא${nextBefore && nextAfter ? `: הפנוי בו יורד מ-${fmtMoney(nextBefore.free)} ל-${fmtMoney(nextAfter.free)}` : ''}.`;
  } else if (catLeftAfter != null && catLeftAfter < 0) {
    title = `אפשרי. כדאי לאזן את ${catName}.`; tone = 'warn';
    detail = `הרכישה עוברת את התכנון ב-${fmtMoney(-catLeftAfter)}.`;
  } else if ((isVariable && inWeek && weekLeftAfter < 0) || monthLeftAfter < 0) {
    title = 'אפשרי, אבל מצמצם את מרווח הביטחון.'; tone = 'warn';
    detail = monthLeftAfter < 0 ? 'התקציב החודשי עובר את התכנון.' : 'המסגרת השבועית עוברת את התכנון.';
  } else {
    title = 'במסגרת התקציב.'; tone = 'ok';
    detail = 'הרכישה לא עוברת את תקציב הקטגוריה ולא מורידה את התזרים מתחת לאפס.';
  }
  const verdict = title;
  return {
    verdict, title, detail, tone, catLeftAfter, catLeftBefore: row ? row.left : null, weekLeftAfter, monthLeftAfter, bank,
    surplusBefore: surplus.surplus, surplusAfter, category: row || null, salary, rebalance,
    freeBefore: freeBefore.status === 'ok' ? freeBefore.free : null, freeAfter: freeAfter.status === 'ok' ? freeAfter.free : null,
    nextBefore, nextAfter, hitsNextCycle, charges: extra.map((e) => ({ date: e.date, amount: -e.amount })), methodType: mt,
  };
}

// ---------- Alerts ----------
export function alerts(state, today) {
  const on = state.settings.alerts || {};
  const out = [];
  const enabled = (k) => on[k] !== false;
  const salary = nextSalary(state, today);
  const horizon = salary ? addDays(salary.date, -1) : addDays(today, 31);
  const fc = forecast(state, { today, horizon, includeEstimates: false });
  if (!fc.unknown && enabled('coverage')) {
    if (fc.overLimit) out.push({ level: 'danger', type: 'coverage', text: `לפי ההתחייבויות הידועות, היתרה צפויה לחרוג ממסגרת המינוס ב-${fmtDate(fc.overLimit.date)}.`, to: '#/fin/flow' });
    else if (fc.negative && fc.start.balance >= 0) out.push({ level: 'warn', type: 'coverage', text: `היתרה צפויה לרדת למינוס ב-${fmtDate(fc.negative.date)}.`, to: '#/fin/flow' });
  }
  if (enabled('upcoming')) {
    const soon = addDays(today, 3);
    for (const c of state.commitments || []) {
      if (c.status === 'open' && c.dueDate && c.dueDate <= soon) out.push({ level: 'info', type: 'upcoming', text: `${c.name}: ${fmtMoney(c.amount)} ${c.dueDate < today ? 'באיחור - האם כבר שולם?' : 'ב-' + fmtDate(c.dueDate)}`, to: '#/fin/commit' });
    }
    if (!fc.unknown) for (const e of fc.events) if (e.source === 'recurring' && e.date <= soon && e.amount < 0) out.push({ level: 'info', type: 'upcoming', text: `${e.label}: ${fmtMoney(-e.amount)} ב-${fmtDate(e.date)}`, to: '#/fin/flow' });
  }
  if (enabled('budget')) {
    const bs = budgetSummary(state, today);
    for (const r of bs.rows) {
      if (r.over > 0) out.push({ level: 'warn', type: 'budget', text: `חריגה של ${fmtMoney(r.over)} בקטגוריה ${r.name}.`, to: '#/fin/budget' });
      else if (r.forecastOver > 0) out.push({ level: 'info', type: 'budget', text: `בקצב הנוכחי צפויה חריגה של כ-${fmtMoney(r.forecastOver)} ב${r.name}.`, to: '#/fin/budget' });
    }
  }
  if (enabled('milestones')) {
    const soon = addDays(today, 7);
    for (const g of state.goals || []) {
      if (g.status === 'archived' || g.status === 'done') continue;
      for (const m of g.milestones || []) if (!m.done && m.date && m.date <= soon) {
        out.push({ level: m.date < today ? 'warn' : 'info', type: 'milestones', text: `${m.title} - ${m.date < today ? 'עבר המועד' : fmtDate(m.date)}`, to: '#/goals' });
      }
    }
  }
  if (enabled('backup')) {
    const days = Number(state.settings.backupReminderDays) || 14;
    const last = state.settings.lastBackupAt;
    if (!last || diffDays(isoOfInstant(last, state.settings.timezone), today) >= days) out.push({ level: 'info', type: 'backup', text: last ? 'עבר זמן מאז הגיבוי האחרון. מומלץ לגבות.' : 'עדיין לא בוצע גיבוי מוצפן לקובץ.', to: '#/backup' });
  }
  if (enabled('goals')) {
    for (const g of state.goals || []) {
      if (g.status !== 'active') continue;
      const m = goalMetric(g, state, today);
      if (m.pct === 1 && !g.reachedNotified) out.push({ level: 'ok', type: 'goals', text: `הגעת ליעד: ${g.name}.`, to: '#/goals' });
    }
  }
  return out;
}

// ---------- Formatting (shared with UI) ----------
const nf0 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export function fmtMoney(n, { sign = false, decimals = false } = {}) {
  if (n == null || !Number.isFinite(Number(n))) return '-';
  const v = Number(n);
  const s = (decimals ? nf2 : nf0).format(Math.abs(v));
  const minus = v < 0 ? '-' : sign && v > 0 ? '+' : '';
  return `${minus}₪${s}`;
}
export function fmtDate(iso, opts = {}) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return opts.year ? `${+d}.${+m}.${y}` : `${+d}.${+m}`;
}

// ---------- Fingerprints & classification ----------
export function normMerchant(s) {
  return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 14);
}
export function fingerprint(tx) {
  return `${tx.date}|${Number(tx.amount).toFixed(2)}|${normMerchant(tx.merchant)}|${tx.installmentNo ? tx.chargeDate || '' : ''}`;
}

export function classify(merchant, amount, rules) {
  const m = String(merchant || '').toLowerCase();
  // Specific rules first; "fallback" rules (e.g. by the card issuer's category) last.
  const ordered = (rules || []).slice().sort((a, b) => (a.fallback ? 1 : 0) - (b.fallback ? 1 : 0));
  for (const r of ordered) {
    if (r.disabled || !r.match) continue;
    if (!m.includes(String(r.match).toLowerCase())) continue;
    if (r.amountMin != null && r.amountMin !== '' && amount < Number(r.amountMin)) continue;
    if (r.amountMax != null && r.amountMax !== '' && amount > Number(r.amountMax)) continue;
    return { categoryId: r.categoryId || null, kind: r.kind || null, needsReview: !!r.needsReview, ruleId: r.id, sharePct: r.sharePct == null || r.sharePct === '' ? null : Number(r.sharePct) };
  }
  return null;
}

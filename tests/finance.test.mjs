// Run: node tests/finance.test.mjs   — uses only synthetic data.
import assert from 'node:assert/strict';
import * as F from '../app/js/core/finance.js';
import * as I from '../app/js/core/importer.js';
import { defaultSettings } from '../app/js/core/model.js';
import { diagnose } from '../app/js/core/health.js';

let passed = 0, failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push(['ok', name]); }
  catch (e) { failed++; results.push(['FAIL', name, e.message]); }
}

const TODAY = '2026-12-15';
const anchorAt = Date.parse('2026-12-15T02:00:00+02:00');
function baseState(over = {}) {
  const settings = { ...defaultSettings(), overdraftLimit: 5000, ...over.settings };
  return {
    settings,
    methods: [{ id: 'bank', type: 'bank', name: 'b' }, { id: 'debit', type: 'debit', name: 'd' }, { id: 'credit', type: 'credit', name: 'c' }, { id: 'cash', type: 'cash', name: 'x' }],
    categories: [
      { id: 'rent', name: 'rent', group: 'fixed', budget: 2000, linkedRecurringId: 'r-rent' },
      { id: 'food', name: 'food', group: 'variable', budget: 900 },
      { id: 'fun', name: 'fun', group: 'variable', budget: 300 },
    ],
    transactions: [], recurring: [
      { id: 'r-sal', name: 'sal', kind: 'income', amount: 6000, day: 5, everyMonths: 1, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' },
      { id: 'r-rent', name: 'rent', kind: 'expense', amount: 2000, day: 15, everyMonths: 1, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' },
    ],
    commitments: [], anchors: [{ id: 'a1', amount: 500, at: anchorAt }], goals: [], rules: [], budgets: {}, marks: {},
    ...over,
  };
}

await test('cycle boundaries: 5th to 4th', () => {
  const c = F.cycleOf('2026-12-15', 5);
  assert.equal(c.key, '2026-12'); assert.equal(c.start, '2026-12-05'); assert.equal(c.end, '2027-01-04'); assert.equal(c.days, 31);
  assert.equal(F.cycleOf('2027-01-04', 5).key, '2026-12');
  assert.equal(F.cycleOf('2027-01-05', 5).key, '2027-01');
});

await test('week starts Sunday', () => {
  const w = F.weekOf('2026-12-15'); // Tuesday
  assert.equal(w.start, '2026-12-13'); assert.equal(w.end, '2026-12-19');
});

await test('synthetic scenario: 900 − 2,500 − 150 − 120 = −1,870 before salary', () => {
  const s = baseState({
    anchors: [{ id: 'a', amount: 900, at: anchorAt }],
    recurring: [
      { id: 'sal', kind: 'income', amount: 7000, day: 5, everyMonths: 1, startDate: '2026-12-01', active: true, isSalary: true, methodId: 'bank', name: 'משכורת' },
      { id: 'rent', kind: 'expense', amount: 2500, day: 15, everyMonths: 1, startDate: '2026-12-15', active: true, methodId: 'bank', name: 'שכירות' },
    ],
    commitments: [
      { id: 'w', name: 'מים', amount: 150, dueDate: null, kind: 'expense', status: 'open' },
      { id: 'c', name: 'אשראי', amount: 120, dueDate: null, kind: 'expense', status: 'open' },
    ],
  });
  const fc = F.forecast(s, { today: TODAY, horizon: '2027-01-04' });
  assert.equal(fc.beforeSalary.salaryDate, '2027-01-05');
  assert.equal(fc.beforeSalary.endBalance, -1870);
  assert.equal(fc.min.balance, -1870);
});

await test('paid commitment is not counted twice', () => {
  const s = baseState({ commitments: [{ id: 'k', name: 'x', amount: 300, dueDate: '2026-12-20', kind: 'expense', status: 'paid' }] });
  const fc = F.forecast(s, { today: TODAY, horizon: '2026-12-31' });
  assert.ok(!fc.events.some((e) => e.id === 'k'));
});

await test('rent occurrence linked to a transaction is not counted again', () => {
  const s = baseState();
  const before = F.forecast(s, { today: TODAY, horizon: '2026-12-31' });
  s.transactions.push({ id: 't', kind: 'expense', amount: 2000, date: '2026-12-15', methodId: 'bank', categoryId: 'rent', linkKey: 'r-rent@2026-12-15', createdAt: anchorAt + 1000 });
  const after = F.forecast(s, { today: TODAY, horizon: '2026-12-31' });
  // Before: rent is a pending event. After: the tx is part of the estimated balance, the event is gone. End balance identical.
  assert.equal(before.series.at(-1).balance, after.series.at(-1).balance);
  assert.ok(!after.events.some((e) => e.id === 'r-rent@2026-12-15'));
});

await test('credit purchase affects budget but not bank; card bill affects bank but not budget', () => {
  const s = baseState();
  s.transactions.push({ id: 'p', kind: 'expense', amount: 100, date: '2026-12-15', methodId: 'credit', categoryId: 'food', createdAt: anchorAt + 5 });
  s.transactions.push({ id: 'b', kind: 'card_bill', amount: 100, date: '2026-12-15', methodId: 'bank', createdAt: anchorAt + 6 });
  const bs = F.budgetSummary(s, TODAY);
  assert.equal(bs.rows.find((r) => r.id === 'food').spent, 100);
  assert.equal(bs.totalSpent, 100);
  const eb = F.estimatedBalance(s, TODAY);
  assert.equal(eb.balance, 400);
});

await test('debit purchase hits both budget and bank', () => {
  const s = baseState();
  s.transactions.push({ id: 'p', kind: 'expense', amount: 60, date: '2026-12-15', methodId: 'debit', categoryId: 'food', createdAt: anchorAt + 5 });
  assert.equal(F.estimatedBalance(s, TODAY).balance, 440);
  assert.equal(F.budgetSummary(s, TODAY).rows.find((r) => r.id === 'food').spent, 60);
});

await test('opening balance: transactions before the anchor are not re-counted', () => {
  const s = baseState();
  s.transactions.push({ id: 'old', kind: 'expense', amount: 99, date: '2026-12-14', methodId: 'debit', categoryId: 'food' });
  s.transactions.push({ id: 'same-before', kind: 'expense', amount: 10, date: '2026-12-15', methodId: 'debit', categoryId: 'food', createdAt: anchorAt - 1000 });
  assert.equal(F.estimatedBalance(s, TODAY).balance, 500);
});

await test('transfers, savings, gifts are not income or spending', () => {
  const s = baseState();
  for (const kind of ['transfer_in', 'savings_withdrawal', 'gift', 'savings_deposit', 'cash_withdrawal']) {
    s.transactions.push({ id: kind, kind, amount: 1000, date: '2026-12-15', methodId: 'bank', createdAt: anchorAt + 10 });
  }
  const bs = F.budgetSummary(s, TODAY);
  assert.equal(bs.totalSpent, 0);
  assert.equal(F.savingsBalance(s), 0);
  assert.equal(F.monthlyIncome(s), 6000);
});

await test('refund reduces category spending; reimbursement too', () => {
  const s = baseState();
  s.transactions.push({ id: 'a', kind: 'expense', amount: 200, date: '2026-12-10', methodId: 'credit', categoryId: 'fun' });
  s.transactions.push({ id: 'b', kind: 'refund', amount: 50, date: '2026-12-11', methodId: 'credit', categoryId: 'fun' });
  s.transactions.push({ id: 'c', kind: 'reimbursement', amount: 30, date: '2026-12-12', methodId: 'bank', categoryId: 'fun' });
  assert.equal(F.budgetSummary(s, TODAY).rows.find((r) => r.id === 'fun').spent, 120);
});

await test('installments spread across cycles', () => {
  const sl = F.budgetSlices({ kind: 'expense', amount: 1000, installments: 3, date: '2026-12-10', categoryId: 'fun' }, 5);
  assert.deepEqual(sl.map((x) => [x.cycleKey, x.amount]), [['2026-12', 333.33], ['2027-01', 333.33], ['2027-02', 333.34]]);
});

await test('personal share is used for budget', () => {
  const s = baseState();
  s.transactions.push({ id: 'a', kind: 'expense', amount: 300, personalShare: 150, date: '2026-12-10', methodId: 'credit', categoryId: 'food' });
  assert.equal(F.budgetSummary(s, TODAY).rows.find((r) => r.id === 'food').spent, 150);
});

await test('budget snapshot is not rewritten when defaults change', () => {
  const s = baseState({ budgets: { '2026-11': { id: '2026-11', items: { food: 700, fun: 300, rent: 2000 } } } });
  s.categories.find((c) => c.id === 'food').budget = 1200;
  assert.equal(F.budgetFor(s, '2026-11').items.food, 700);
  assert.equal(F.budgetFor(s, '2026-12').items.food, 1200);
});

await test('scenarios: no hidden multiplier without history; known-only does not estimate', () => {
  const s = baseState();
  const a = F.forecast(s, { today: TODAY, horizon: '2027-01-04', includeEstimates: true, scenario: 'optimistic' });
  const b = F.forecast(s, { today: TODAY, horizon: '2027-01-04', includeEstimates: true, scenario: 'conservative' });
  const k = F.forecast(s, { today: TODAY, horizon: '2027-01-04' });
  assert.equal(a.series.at(-1).balance, b.series.at(-1).balance, 'no history: no invented range');
  assert.ok(k.series.at(-1).balance > a.series.at(-1).balance);
  // linked rent category not double counted: known end = 500 - 2000 = -1500
  assert.equal(k.series.at(-1).balance, -1500);
  // realistic estimate: remaining variable 1200 over remaining 21 days of cycle (15.12-4.1)
  const r = F.forecast(s, { today: TODAY, horizon: '2027-01-04', includeEstimates: true });
  assert.ok(Math.abs(r.series.at(-1).balance - (-1500 - 1200)) < 1);
});

await test('overdraft exit date found after salary', () => {
  const s = baseState();
  const fc = F.forecast(s, { today: TODAY, horizon: '2027-03-31' });
  assert.equal(fc.exitOverdraft, '2027-01-05');
});

await test('overdraft limit breach is flagged', () => {
  const s = baseState({ settings: { overdraftLimit: 1000 } });
  const fc = F.forecast(s, { today: TODAY, horizon: '2027-01-04' });
  assert.ok(fc.overLimit);
  assert.ok(F.alerts(s, TODAY).some((a) => a.type === 'coverage' && a.level === 'danger'));
});

await test('afford check verdicts', () => {
  const s = baseState({ settings: { overdraftLimit: 5000 } });
  const ok = F.affordCheck(s, TODAY, { amount: 50, categoryId: 'fun', date: TODAY, methodId: 'credit' });
  assert.equal(ok.tone, 'ok');
  const over = F.affordCheck(s, TODAY, { amount: 400, categoryId: 'fun', date: TODAY, methodId: 'credit' });
  assert.equal(over.tone, 'warn'); assert.ok(over.catLeftAfter < 0); assert.match(over.title, /לאזן/);
  const danger = F.affordCheck(s, TODAY, { amount: 4000, categoryId: 'fun', date: TODAY, methodId: 'debit' });
  assert.equal(danger.tone, 'danger');
});

await test('goal progress: measured only when measurable', () => {
  const s = baseState({ settings: { savingsOpening: 1000 } });
  assert.equal(F.goalMetric({ metricSource: 'emergency_fund', targetValue: 5000 }, s, TODAY).pct, 0.2);
  assert.equal(F.goalMetric({ metricSource: 'none' }, s, TODAY).pct, null);
  assert.equal(F.goalMetric({ metricSource: 'manual', currentValue: '', targetValue: 10 }, s, TODAY).pct, null);
  const od = F.goalMetric({ metricSource: 'overdraft', baseline: -2000 }, baseState({ anchors: [{ id: 'a', amount: -500, at: anchorAt }], recurring: [] }), TODAY);
  const od2 = F.goalMetric({ metricSource: 'overdraft', baseline: -3000 }, baseState({ anchors: [{ id: 'a', amount: -500, at: anchorAt }] }), TODAY);
  assert.equal(od2.current, -2500); // pending rent counted
  assert.equal(od.pct, 0.75);
});

await test('recurring bimonthly + end date', () => {
  const occ = F.occurrences({ active: true, day: 31, everyMonths: 2, startDate: '2026-11-01', endDate: '2027-04-30' }, '2026-11-01', '2027-12-31');
  assert.deepEqual(occ, ['2026-11-30', '2027-01-31', '2027-03-31']);
});


await test('card purchases not yet charged appear on the card charge day', () => {
  const s = baseState({ settings: { creditChargeDay: 10 } });
  s.transactions.push({ id: 'c1', kind: 'expense', amount: 100, date: '2026-12-12', methodId: 'credit', categoryId: 'food', createdAt: anchorAt + 5 });
  s.transactions.push({ id: 'c2', kind: 'expense', amount: 50, date: '2026-12-01', chargeDate: '2026-12-10', viaCard: true, categoryId: 'food' });
  const fc = F.forecast(s, { today: TODAY, horizon: '2027-01-31' });
  const ev = fc.events.find((e) => e.source === 'card');
  assert.equal(ev.date, '2027-01-10'); assert.equal(ev.amount, -100); // c2 already charged before the anchor
  assert.equal(F.nextChargeDate('2026-09-10', 10), '2026-10-10');
  assert.equal(F.nextChargeDate('2026-10-07', 10), '2026-10-10');
});

await test('estimated card spending moves to the charge day', () => {
  const s = baseState({ settings: { creditChargeDay: 10 } });
  s.transactions.push({ id: 'h1', kind: 'expense', amount: 300, date: '2026-12-01', viaCard: true, categoryId: 'fun', chargeDate: '2026-12-10' });
  const fc = F.forecast(s, { today: TODAY, horizon: '2027-01-04', includeEstimates: true });
  // fun is 100% card -> its remaining budget (0 left: 300 spent of 300) adds nothing; food 900 is immediate
  assert.ok(!fc.events.some((e) => e.label.includes('אשראי (ביום') && e.date <= '2027-01-04'));
  const s2 = baseState({ settings: { creditChargeDay: 10 } });
  s2.transactions.push({ id: 'h2', kind: 'expense', amount: 100, date: '2026-11-20', viaCard: true, categoryId: 'food', chargeDate: '2026-12-10' });
  const a = F.forecast(s2, { today: TODAY, horizon: '2027-01-04', includeEstimates: true });
  const b = F.forecast(baseState(), { today: TODAY, horizon: '2027-01-04', includeEstimates: true });
  assert.ok(a.series.at(-1).balance > b.series.at(-1).balance); // card share pushed past the horizon
});


await test('split transaction counts each part in its own category', () => {
  const s = baseState();
  s.transactions.push({ id: 'sp', kind: 'reimbursement', amount: 900, date: '2026-12-10', methodId: 'bank', categoryId: 'food', splits: [{ categoryId: 'food', amount: 450 }, { categoryId: 'fun', amount: 450 }] });
  s.transactions.push({ id: 'e1', kind: 'expense', amount: 1000, date: '2026-12-09', methodId: 'credit', categoryId: 'food', splits: [{ categoryId: 'food', amount: 700 }, { categoryId: 'fun', amount: 300 }] });
  const rows = F.budgetSummary(s, TODAY).rows;
  assert.equal(rows.find((r) => r.id === 'food').spent, 250);
  assert.equal(rows.find((r) => r.id === 'fun').spent, -150);
});

// ---------- Import ----------
await test('parse amounts in bank formats', () => {
  assert.equal(I.parseAmount('1,234.50'), 1234.5);
  assert.equal(I.parseAmount('-88'), -88);
  assert.equal(I.parseAmount('12.30-'), -12.3);
  assert.equal(I.parseAmount('₪ 45'), 45);
  assert.equal(I.parseAmount(''), null);
  assert.equal(I.parseAmount('abc'), null);
});
await test('parse dates', () => {
  assert.equal(I.parseDate('05/12/2026'), '2026-12-05');
  assert.equal(I.parseDate('5.12.26'), '2026-12-05');
  assert.equal(I.parseDate('46361'), '2026-12-05');
  assert.equal(I.parseDate('31/02/2026'), null);
});

const bankCsv = `לאומי - תנועות בחשבון
תאריך,תאריך ערך,תיאור,אסמכתא,בחובה,בזכות,היתרה בש"ח
01/12/2026,01/12/2026,סופר לדוגמה,111,120.00,,1500
02/12/2026,02/12/2026,משכורת,112,,6000.00,7500
03/12/2026,03/12/2026,מקס איט פיננסים,113,"1,850.00",,5650
03/12/2026,03/12/2026,העברה לחשבון,114,500,,5150
03/12/2026,03/12/2026,ספק עלום,115,42,,5108
סה"כ,,,,,,`;

await test('bank CSV: header, kinds, review flags, anchor inclusion', () => {
  const rows = I.parseDelimited(bankCsv);
  const header = I.detectHeader(rows);
  assert.ok(header && header.index === 1);
  assert.equal(I.detectSource(header.map), 'bank');
  const rules = [{ id: 'r', match: 'סופר לדוגמה', categoryId: 'food' }];
  const res = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules, existing: [], anchorDate: '2026-12-02' });
  const k = res.candidates.map((c) => c.tx.kind);
  assert.deepEqual(k, ['expense', 'income', 'card_bill', 'transfer_out', 'expense']);
  assert.equal(res.candidates[0].tx.categoryId, 'food');
  assert.equal(res.candidates[0].tx.bankIncluded, true);
  assert.equal(res.candidates[2].tx.bankIncluded, undefined);
  assert.equal(res.candidates[4].tx.needsReview, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.stats.found, 5);
});

await test('duplicates detected on re-import, but repeated identical rows in one file kept', () => {
  const csv = `תאריך,תיאור,בחובה,בזכות\n01/12/2026,קפה,12,\n01/12/2026,קפה,12,\n`;
  const rows = I.parseDelimited(csv);
  const header = I.detectHeader(rows);
  const first = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing: [] });
  assert.equal(first.stats.fresh, 2);
  const existing = first.candidates.map((c, i) => ({ ...c.tx, id: 'e' + i }));
  const second = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing });
  assert.equal(second.stats.duplicates, 2);
  assert.equal(second.stats.fresh, 0);
});

await test('credit card (MAX-like) rows: installments and refunds', () => {
  const csv = `כרטיס לדוגמה\nתאריך עסקה,שם בית העסק,קטגוריה,סוג עסקה,סכום חיוב,מטבע חיוב,סכום עסקה מקורי,תאריך חיוב,הערות\n10/11/2026,חנות לדוגמה,שונות,תשלומים,100,₪,300,10/12/2026,תשלום 2 מתוך 3\n12/11/2026,חנות אחרת,שונות,רגילה,-40,₪,-40,10/12/2026,\n`;
  const rows = I.parseDelimited(csv);
  const header = I.detectHeader(rows);
  assert.equal(I.detectSource(header.map), 'credit');
  const res = I.buildCandidates(rows, { header, source: 'credit', methodId: 'credit', rules: [], existing: [] });
  assert.equal(res.candidates[0].tx.installmentNo, 2);
  assert.equal(res.candidates[0].tx.amount, 100);
  assert.equal(res.candidates[1].tx.kind, 'refund');
  const sl = F.budgetSlices({ ...res.candidates[0].tx, categoryId: 'x' }, 5);
  assert.equal(sl[0].cycleKey, '2026-12');
});

await test('HTML table export (Leumi-style .xls)', () => {
  const html = '<html><table><tr><th>תאריך</th><th>תיאור</th><th>בחובה</th><th>בזכות</th></tr><tr><td>01/12/2026</td><td>קפה &amp; מאפה</td><td>12.00</td><td></td></tr></table></html>';
  const rows = I.parseHtmlTables(html);
  assert.equal(rows[1][1], 'קפה & מאפה');
  assert.ok(I.detectHeader(rows));
});

await test('Windows-1255 decoding fallback', () => {
  const bytes = new Uint8Array([0xf9, 0xec, 0xe5, 0xed]); // שלום
  assert.equal(I.decodeBytes(bytes), 'שלום');
});

// ---------- Stage 0: bug reproductions (synthetic data) ----------
await test('BUG1: manual entry matched by a later import (not counted twice)', () => {
  const manual = { id: 'm1', kind: 'expense', amount: 87.5, date: '2026-12-10', merchant: 'סופר שכונה', categoryId: 'food', methodId: 'debit', source: 'manual', note: 'חלב ולחם', createdAt: 1 };
  const csv = `תאריך,תיאור,בחובה,בזכות\n11/12/2026,סופר השכונה בע"מ,87.50,\n12/12/2026,מאפייה,20.00,\n`;
  const rows = I.parseDelimited(csv); const header = I.detectHeader(rows);
  const res = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing: [manual] });
  const c = res.candidates[0];
  assert.equal(c.match?.id, 'm1', 'should propose the manual entry');
  assert.equal(c.match.confidence, 'high');
  assert.equal(c.action, 'merge');
  assert.equal(res.candidates[1].action, 'new');
  assert.equal(res.stats.merged, 1);
  // Applying the merge keeps the manual note/category and adds import provenance
  const merged = I.mergeImported(manual, c.tx, 'imp1');
  assert.equal(merged.note, 'חלב ולחם'); assert.equal(merged.categoryId, 'food'); assert.equal(merged.id, 'm1');
  assert.ok(merged.fingerprint); assert.equal(merged.importMerge.batch, 'imp1');
  // Re-importing the same file finds the merged record as a duplicate
  const again = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing: [merged, { ...res.candidates[1].tx, id: 't2' }] });
  assert.equal(again.candidates.filter((x) => x.action !== 'skip').length, 0);
  // Undo restores the manual record as it was
  const restored = I.unmergeImported(merged);
  assert.deepEqual(restored, manual);
});

await test('BUG1: ambiguous match waits for the user', () => {
  const m = (id, d) => ({ id, kind: 'expense', amount: 50, date: d, merchant: 'קפה', categoryId: 'food', methodId: 'debit', source: 'manual', createdAt: 1 });
  const csv = `תאריך,תיאור,בחובה,בזכות\n11/12/2026,קפה,50.00,\n`;
  const rows = I.parseDelimited(csv); const header = I.detectHeader(rows);
  const res = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing: [m('a', '2026-12-10'), m('b', '2026-12-12')] });
  const c = res.candidates[0];
  assert.equal(c.match.confidence, 'low');
  assert.deepEqual(c.match.ids.sort(), ['a', 'b']);
  assert.equal(c.action, 'new'); assert.equal(c.tx.needsReview, true);
  assert.ok(c.tx.possibleDupOf.length === 2);
});

await test('BUG1: two identical real purchases in the file are both kept', () => {
  const csv = `תאריך,תיאור,בחובה,בזכות\n11/12/2026,קפה,12.00,\n11/12/2026,קפה,12.00,\n`;
  const rows = I.parseDelimited(csv); const header = I.detectHeader(rows);
  const res = I.buildCandidates(rows, { header, source: 'bank', methodId: 'bank', rules: [], existing: [] });
  assert.equal(res.candidates.filter((x) => x.action === 'new').length, 2);
});

await test('BUG2: imported rent closes the recurring charge in the forecast', () => {
  const st = baseState({ anchors: [{ id: 'a1', amount: 3000, at: Date.parse('2026-12-13T09:00:00+02:00') }] });
  // rent of 2000 due 15.12, paid 14.12 by bank transfer, imported, categorised, included in the anchor
  st.transactions.push({ id: 'rent-paid', kind: 'transfer_out', amount: 2000, date: '2026-12-14', merchant: 'העברה לבעל הדירה', categoryId: 'rent', methodId: 'bank', source: 'import' });
  const fc = F.forecast(st, { today: '2026-12-16', horizon: '2027-01-04' });
  assert.equal(fc.events.filter((e) => e.source === 'recurring' && e.label === 'rent').length, 0, 'rent must not be charged again');
});

await test('BUG2: a different amount in the same category does not close the charge', () => {
  const st = baseState({ anchors: [{ id: 'a1', amount: 3000, at: Date.parse('2026-12-13T09:00:00+02:00') }] });
  st.transactions.push({ id: 'x', kind: 'expense', amount: 150, date: '2026-12-14', merchant: 'תיקון', categoryId: 'rent', methodId: 'bank', source: 'import' });
  const fc = F.forecast(st, { today: '2026-12-16', horizon: '2027-01-04' });
  assert.equal(fc.events.filter((e) => e.source === 'recurring' && e.label === 'rent').length, 1);
});

await test('BUG3: shared bill 600, my part 300, roommate refunds 300 → budget 300', () => {
  const st = baseState({ categories: [...baseState().categories, { id: 'bills', name: 'bills', group: 'fixed', budget: 400 }] });
  st.transactions.push({ id: 'e', kind: 'expense', amount: 600, personalShare: 300, date: '2026-12-08', categoryId: 'bills', methodId: 'bank' });
  st.transactions.push({ id: 'r', kind: 'reimbursement', amount: 300, date: '2026-12-12', categoryId: 'bills', methodId: 'bank' });
  assert.equal(F.spendingByCategory(st, '2026-12').bills, 300);
  const rec = F.openReceivables(st);
  assert.equal(rec.length, 0);
});

await test('BUG3: partial refund keeps the rest as expected, not as income', () => {
  const st = baseState({ categories: [...baseState().categories, { id: 'bills', name: 'bills', group: 'fixed', budget: 400 }] });
  st.transactions.push({ id: 'e', kind: 'expense', amount: 600, personalShare: 300, date: '2026-12-08', categoryId: 'bills', methodId: 'bank' });
  st.transactions.push({ id: 'r', kind: 'reimbursement', amount: 100, date: '2026-12-12', methodId: 'bank' });
  assert.equal(F.spendingByCategory(st, '2026-12').bills, 300);
  const rec = F.openReceivables(st);
  assert.equal(rec.length, 1); assert.equal(rec[0].open, 200);
  assert.equal(F.monthlyIncome(st), 6000);
});

await test('BUG3: refund without a shared expense still reduces spending', () => {
  const st = baseState();
  st.transactions.push({ id: 'e', kind: 'expense', amount: 200, date: '2026-12-08', categoryId: 'food', methodId: 'bank' });
  st.transactions.push({ id: 'r', kind: 'reimbursement', amount: 80, date: '2026-12-12', categoryId: 'food', methodId: 'bank' });
  assert.equal(F.spendingByCategory(st, '2026-12').food, 120);
});

await test('BUG4: daily estimate adds up to the exact agora', () => {
  const st = baseState({ categories: [{ id: 'food', name: 'food', group: 'variable', budget: 250 }], recurring: [], anchors: [{ id: 'a1', amount: 1200, at: Date.parse('2026-12-05T08:00:00+02:00') }] });
  const fc = F.forecast(st, { today: '2026-12-05', horizon: '2027-01-04', includeEstimates: true });
  const est = fc.events.filter((e) => e.source === 'estimate').reduce((a, e) => a + Math.round(e.amount * 100), 0);
  assert.equal(est, -25000);
});

await test('brief 4.2 example: 1,200 − 750 − 200 ≤ 250 free before salary', () => {
  const st = baseState({ categories: [{ id: 'food', name: 'food', group: 'variable', budget: 200 }], recurring: [
    { id: 'r-sal', name: 'sal', kind: 'income', amount: 6000, day: 5, everyMonths: 1, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' },
    { id: 'r-bill', name: 'bill', kind: 'expense', amount: 750, day: 20, everyMonths: 1, startDate: '2026-01-01', active: true, methodId: 'bank' }],
    anchors: [{ id: 'a1', amount: 1200, at: Date.parse('2026-12-06T08:00:00+02:00') }] });
  const fc = F.forecast(st, { today: '2026-12-06', horizon: '2027-01-05', includeEstimates: true });
  assert.ok(fc.beforeSalary.endBalance <= 250 + 0.001, `got ${fc.beforeSalary.endBalance}`);
  assert.ok(fc.beforeSalary.endBalance >= 249.99);
});

// ---------- Stage 1: free until salary, next cycle ----------
await test('free until salary = balance + income - known - estimate, lowest point respected', () => {
  const st = baseState({ settings: { creditChargeDay: 10 } });
  const f = F.freeUntilSalary(st, TODAY);
  assert.equal(f.status, 'ok'); assert.equal(f.salaryDate, '2027-01-05');
  assert.ok(Math.abs(f.balance + f.income + f.known + f.estimate - f.endBalance) < 0.02, JSON.stringify(f));
  assert.ok(f.free <= f.endBalance);
  assert.equal(f.free, Math.min(...f.series.map((p) => p.balance)));
});
await test('free until salary: no salary or no balance → not computed (no invented number)', () => {
  assert.equal(F.freeUntilSalary(baseState({ recurring: [] }), TODAY).status, 'nosalary');
  assert.equal(F.freeUntilSalary(baseState({ anchors: [] }), TODAY).status, 'nobalance');
});
await test('credit purchase charged after the salary: not counted until salary, counted in the next cycle', () => {
  const st = baseState({ settings: { creditChargeDay: 10, overdraftLimit: 5000 } });
  const r = F.affordCheck(st, TODAY, { amount: 300, categoryId: 'food', date: TODAY, methodId: 'credit' });
  assert.equal(r.freeBefore, r.freeAfter, 'cash flow until the salary is untouched');
  assert.ok(r.hitsNextCycle);
  assert.equal(Math.round((r.nextBefore.free - r.nextAfter.free) * 100), 30000, 'the next cycle carries the 300');
  assert.match(r.title, /המחזור הבא/);
});
await test('a purchase that pushes the next cycle below zero is not called simply "possible"', () => {
  const st = baseState({ settings: { creditChargeDay: 10, overdraftLimit: 20000 } });
  const base = F.nextCycleFree(st, TODAY);
  const amt = Math.ceil(base.free) + 500;
  const r = F.affordCheck(st, TODAY, { amount: amt, categoryId: 'fun', date: TODAY, methodId: 'credit' });
  assert.ok(r.nextAfter.free < 0 && r.nextBefore.free >= 0);
  assert.notEqual(r.tone, 'ok'); assert.match(r.title, /המחזור הבא ייכנס למינוס/);
});
await test('rebalance suggestion only from a non-essential category with enough room', () => {
  const st = baseState({ settings: { creditChargeDay: 10 }, categories: [
    { id: 'food', name: 'food', group: 'variable', budget: 900, essential: true },
    { id: 'fun', name: 'fun', group: 'variable', budget: 300 },
    { id: 'shop', name: 'shop', group: 'variable', budget: 600 }] });
  const r = F.affordCheck(st, TODAY, { amount: 450, categoryId: 'fun', date: TODAY, methodId: 'credit' });
  assert.equal(r.rebalance.fromId, 'shop'); assert.equal(r.rebalance.amount, 150);
});
await test('budget layers: derived from category type, totals preserved', () => {
  const st = baseState({ categories: [
    { id: 'rent', name: 'rent', group: 'fixed', budget: 2000 }, { id: 'food', name: 'food', group: 'variable', budget: 900, essential: true },
    { id: 'fun', name: 'fun', group: 'variable', budget: 300 }, { id: 'sav', name: 'חיסכון', group: 'variable', budget: 400 }] });
  const { layers, summary } = F.budgetLayers(st, TODAY);
  assert.deepEqual(layers.map((l) => l.planned), [2000, 900, 300, 400]);
  assert.equal(layers.reduce((a, l) => a + l.planned, 0), summary.totalPlanned);
});

await test('import: a Unicode minus sign (U+2212) from a bank file is a negative amount', () => {
  const rows = I.parseDelimited('תאריך,תיאור,סכום\n01/12/2026,החזר,\u2212120.50\n02/12/2026,קפה,-15\n');
  const res = I.buildCandidates(rows, { header: I.detectHeader(rows), source: 'bank', methodId: 'b', rules: [], existing: [] });
  const amounts = res.candidates.map((c) => [c.tx.kind, c.tx.amount]);
  assert.equal(amounts[0][1], 120.5); assert.equal(amounts[1][1], 15);
  assert.equal(res.candidates[0].tx.kind, res.candidates[1].tx.kind, 'both are money going out');
});

await test('afford: card installments - each cycle carries only its own payment', () => {
  const s = baseState({ settings: { creditChargeDay: 10 } });
  const one = F.affordCheck(s, TODAY, { amount: 1200, categoryId: 'fun', date: TODAY, methodId: 'credit', installments: 1 });
  const three = F.affordCheck(s, TODAY, { amount: 1200, categoryId: 'fun', date: TODAY, methodId: 'credit', installments: 3 });
  assert.equal(three.charges.length, 3, 'three charges');
  assert.equal(three.charges.reduce((a, c) => a + c.amount, 0), 1200, 'the payments add up to the price');
  assert.ok(three.charges[0].date < three.charges[1].date && three.charges[1].date < three.charges[2].date, 'one charge per month, in order');
  if (one.nextBefore && three.nextAfter && one.nextAfter) {
    assert.equal(Math.round(one.nextBefore.free - three.nextAfter.free), 400, 'the next cycle drops by one payment, not the full price');
    assert.equal(Math.round(one.nextBefore.free - one.nextAfter.free), 1200, 'a single payment hits the next cycle in full');
  }
});


// ---------- Balance from a bank file (1.4.1) ----------
const LEUMI_HDR = ['תאריך', 'תאריך ערך', 'תיאור', 'אסמכתא', 'בחובה', 'בזכות', 'היתרה בש"ח'];
const leumiUp = [LEUMI_HDR,
  ['14/12/2026', '14/12/2026', 'משכורת', '1', '', '6000', '6500'],
  ['16/12/2026', '16/12/2026', 'סופר', '2', '200', '', '6300'],
  ['17/12/2026', '17/12/2026', 'העברה', '3', '300', '', '6000'],
  ['17/12/2026', '17/12/2026', 'מקס איט', '4', '1000', '', '5000']];
await test('file balance: oldest-first file gives the last balance and date', () => {
  const hd = I.detectHeader(leumiUp);
  const r = I.bankBalance(leumiUp, hd); assert.equal(r.amount, 5000); assert.equal(r.date, '2026-12-17'); assert.equal(r.checked, 3); assert.equal(r.from, 'rows');
});
await test('file balance: newest-first file gives the same answer', () => {
  const down = [LEUMI_HDR, ...leumiUp.slice(1).reverse()];
  const r = I.bankBalance(down, I.detectHeader(down));
  assert.equal(r.amount, 5000); assert.equal(r.date, '2026-12-17');
});
await test('file balance: numbers that do not add up give no balance', () => {
  const bad = leumiUp.map((r) => r.slice()); bad[3][6] = '9999';
  assert.equal(I.bankBalance(bad, I.detectHeader(bad)).error, 'rows');
});
const withSummary = (rowsTable, bal, when) => [['בנק לאומי | תנועות בחשבון'], [], ['יתרה', 'מסגרת האשראי', 'תאריך נכונות'], [bal, '₪ 10,000.00', when], ['* כולל תנועות היום'], [], ...rowsTable];
await test('file balance: the bank summary block gives the balance with its date and time', () => {
  const rows = withSummary([LEUMI_HDR, ...leumiUp.slice(1).reverse()], '‎₪ 5,000.00', '2026-12-18 12:05:00');
  const r = I.bankBalance(rows, I.detectHeader(rows));
  assert.equal(r.amount, 5000); assert.equal(r.date, '2026-12-18'); assert.equal(r.time, '12:05'); assert.equal(r.from, 'summary');
});
await test('file balance: summary that disagrees with the rows gives no balance', () => {
  const rows = withSummary([LEUMI_HDR, ...leumiUp.slice(1)], '₪ 4,000.00', '2026-12-18 12:05:00');
  assert.equal(I.bankBalance(rows, I.detectHeader(rows)).error, 'mismatch');
});
await test('file balance: credit file (no balance column) gives none', () => {
  const max = [['תאריך עסקה', 'שם בית העסק', 'סכום חיוב'], ['16/12/2026', 'קפה', '20']];
  assert.equal(I.bankBalance(max, I.detectHeader(max)), null);
});
await test('file balance: movements in the file are not subtracted again; later ones are', () => {
  const s = baseState({ settings: { creditChargeDay: 10 } });
  s.anchors.push({ id: 'af', amount: 5000, at: Date.parse('2026-12-18T12:40:00+02:00'), asOf: '2026-12-17', source: 'import' });
  s.transactions = [
    { id: 'i1', kind: 'expense', amount: 200, methodId: 'bank', date: '2026-12-16', source: 'import', createdAt: Date.parse('2026-12-18T09:00:00+02:00') },
    { id: 'i2', kind: 'transfer_out', amount: 300, methodId: 'bank', date: '2026-12-17', source: 'import', createdAt: Date.parse('2026-12-18T09:00:00+02:00') },
    { id: 'm1', kind: 'expense', amount: 40, methodId: 'debit', date: '2026-12-18', source: 'manual', createdAt: Date.parse('2026-12-18T08:00:00+02:00') },
  ];
  const eb = F.estimatedBalance(s, '2026-12-18');
  assert.equal(eb.balance, 4960, 'only the manual purchase from today (after the file) is subtracted');
  assert.equal(F.anchorDateOf(s.anchors[1], 'Asia/Jerusalem'), '2026-12-17');
});
await test('file balance: a manual entry on the file day that is not in the file is still subtracted', () => {
  const s = baseState();
  s.anchors.push({ id: 'af', amount: 5000, at: Date.parse('2026-12-18T12:40:00+02:00'), asOf: '2026-12-17', source: 'import' });
  s.transactions = [{ id: 'm2', kind: 'expense', amount: 25, methodId: 'debit', date: '2026-12-17', source: 'manual', createdAt: Date.parse('2026-12-18T10:00:00+02:00') }];
  assert.equal(F.estimatedBalance(s, '2026-12-18').balance, 4975);
});
await test('file balance: fixed charges are counted from the file day, not the import moment', () => {
  const s = baseState();
  s.recurring = s.recurring.map((r) => (r.id === 'r-rent' ? { ...r, day: 18 } : r));
  s.anchors.push({ id: 'af', amount: 5000, at: Date.parse('2026-12-18T12:40:00+02:00'), asOf: '2026-12-17', source: 'import' });
  const f = F.freeUntilSalary(s, '2026-12-18', { scenario: 'conservative' });
  assert.ok(f.events.some((e) => e.source === 'recurring' && e.id === 'r-rent@2026-12-18'), 'rent due today is still expected (not in the file yet)');
  assert.equal(f.anchorDate, '2026-12-17'); assert.equal(f.anchorFromFile, true);
});
await test('typed balance: behaviour unchanged (same-day entries by time)', () => {
  const s = baseState();
  s.transactions = [
    { id: 'b1', kind: 'expense', amount: 10, methodId: 'debit', date: TODAY, createdAt: anchorAt - 1000 },
    { id: 'b2', kind: 'expense', amount: 20, methodId: 'debit', date: TODAY, createdAt: anchorAt + 1000 },
  ];
  assert.equal(F.estimatedBalance(s, TODAY).balance, 480);
});

await test('explain: per-category estimate adds up to the forecast estimate', () => {
  const s = baseState({ settings: { creditChargeDay: 10 } });
  s.transactions = [{ id: 'c1', kind: 'expense', amount: 300, methodId: 'credit', categoryId: 'food', date: '2026-12-01' }, { id: 'c2', kind: 'expense', amount: 100, methodId: 'debit', categoryId: 'food', date: '2026-12-02' }];
  const f = F.freeUntilSalary(s, TODAY, { scenario: 'conservative' });
  const parts = F.explainEstimate(s, TODAY, '2027-01-04', 'conservative');
  const sum = parts.reduce((a, x) => a + x.amount, 0);
  assert.ok(Math.abs(sum - f.estimate) < 1, `${sum} vs ${f.estimate}`);
});
await test('explain: movements since the balance are listed and add up', () => {
  const s = baseState();
  s.transactions = [{ id: 'x1', kind: 'expense', amount: 30, methodId: 'debit', date: TODAY, createdAt: anchorAt + 5 }, { id: 'x2', kind: 'income', amount: 100, methodId: 'bank', date: TODAY, createdAt: anchorAt + 6 }];
  const eb = F.estimatedBalance(s, TODAY);
  assert.equal(eb.movements.length, 2);
  assert.equal(eb.anchor.amount + eb.movements.reduce((a, m) => a + m.amount, 0), eb.balance);
});
await test('explicit answer wins: a manual entry marked "already out" is not subtracted again', () => {
  const s = baseState();
  s.transactions = [{ id: 'y1', kind: 'expense', amount: 50, methodId: 'debit', date: TODAY, createdAt: anchorAt + 5, bankIncluded: true }, { id: 'y2', kind: 'expense', amount: 20, methodId: 'debit', date: '2026-12-14', createdAt: anchorAt + 6, bankIncluded: false }];
  assert.equal(F.estimatedBalance(s, TODAY).balance, 480);
});
await test('labels: where the balance came from', () => {
  assert.equal(F.anchorLabel({ asOf: '2026-12-17', asOfTime: '12:05', at: 1 }, 'Asia/Jerusalem'), 'מהבנק, נכון ל-17.12 12:05');
  assert.equal(F.anchorLabel({ at: Date.parse('2026-12-18T12:40:00+02:00') }, 'Asia/Jerusalem'), 'שהקלדת ב-18.12 12:40');
});

// ---------- 1.5.0 reconciliation ----------
const BH = 'תאריך,תיאור,אסמכתא,בחובה,בזכות,הערה';
const rcCsv = (lines) => [BH, ...lines].join('\n');
const rcRun = (csv, existing, source = 'bank', methodId = 'bank') => { const rows = I.parseDelimited(csv); return I.buildCandidates(rows, { header: I.detectHeader(rows), source, methodId, methodsByType: { bank: 'bank', debit: 'debit', credit: 'credit' }, rules: [], existing }); };
let idn = 0;
const rcCommit = (res, existing) => [...existing.map((t) => { const c = res.candidates.find((x) => x.duplicateOf === t.id && x.action === 'update'); return c ? { ...t, ...c.patch } : t; }), ...res.candidates.filter((c) => c.action === 'new' && c.include).map((c) => ({ ...c.tx, id: 'i' + (++idn) }))];
await test('recon: the same file twice adds nothing', () => {
  const csv = rcCsv(['15/12/2026,סופר,101,50.00,,', '16/12/2026,קפה,102,12.00,,']);
  const db1 = rcCommit(rcRun(csv, []), []);
  const r2 = rcRun(csv, db1);
  assert.equal(r2.stats.fresh, 0); assert.equal(r2.stats.duplicates, 2); assert.equal(r2.stats.exceptions, 0);
});
await test('recon: overlapping file adds only the new day', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,סופר,101,50.00,,', '16/12/2026,קפה,102,12.00,,']), []), []);
  const r2 = rcRun(rcCsv(['16/12/2026,קפה,102,12.00,,', '17/12/2026,מאפייה,103,20.00,,']), db1);
  assert.equal(r2.stats.fresh, 1); assert.equal(r2.candidates.find((c) => c.action === 'new').tx.merchant, 'מאפייה');
});
await test('recon: two real identical rides stay two, across repeat and overlap', () => {
  const two = ['15/12/2026,רב קו,,5.33,,', '15/12/2026,רב קו,,5.33,,'];
  const db1 = rcCommit(rcRun(rcCsv(two), []), []);
  assert.equal(db1.length, 2);
  assert.equal(rcRun(rcCsv(two), db1).stats.fresh, 0);
  const three = rcRun(rcCsv([...two, '15/12/2026,רב קו,,5.33,,']), db1);
  assert.equal(three.stats.fresh, 1, 'a third identical ride in a newer file is new');
});
await test('recon: daily rides on different days are not merged', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,רב קו,,5.33,,', '16/12/2026,רב קו,,5.33,,']), []), []);
  const r2 = rcRun(rcCsv(['15/12/2026,רב קו,,5.33,,', '16/12/2026,רב קו,,5.33,,', '17/12/2026,רב קו,,5.33,,']), db1);
  assert.equal(r2.stats.fresh, 1); assert.equal(r2.stats.updated, 0);
});
await test('recon: a temporary row that gets details is updated, not duplicated', () => {
  const db1 = rcCommit(rcRun(rcCsv(['18/12/2026,לאומי דביט,,5.33,,* תנועות היום']), []), []);
  assert.equal(db1[0].pending, true);
  db1[0].categoryId = 'fun';
  const r2 = rcRun(rcCsv(['18/12/2026,רב קו,90001,5.33,,']), db1);
  assert.equal(r2.stats.fresh, 0); assert.equal(r2.stats.updated, 1);
  const after = rcCommit(r2, db1);
  assert.equal(after.length, 1); assert.equal(after[0].merchant, 'רב קו'); assert.equal(after[0].pending, false); assert.equal(after[0].ref, '90001'); assert.equal(after[0].categoryId, 'fun', 'the category stays');
});
await test('recon: a row whose date moved (no longer on the old day) is updated', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,לאומי דביט,,5.33,,']), []), []);
  const r2 = rcRun(rcCsv(['14/12/2026,סופר,,40.00,,', '16/12/2026,רב קו,,5.33,,']), db1);
  assert.equal(r2.stats.updated, 1); assert.equal(r2.stats.fresh, 1);
  const after = rcCommit(r2, db1);
  assert.equal(after.filter((t) => Math.round(t.amount * 100) === 533).length, 1);
});
await test('recon: unclear "moved" match is an exception, not a merge', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,לאומי דביט,,5.33,,* תנועות היום', '17/12/2026,לאומי דביט,,5.33,,* תנועות היום']), []), []);
  const r2 = rcRun(rcCsv(['16/12/2026,רב קו,,5.33,,']), db1);
  assert.equal(r2.stats.updated, 0); assert.ok(r2.stats.exceptions >= 1);
});
await test('recon: a record the newer file no longer shows is reported, not deleted', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,סופר,101,50.00,,', '16/12/2026,קפה,102,12.00,,']), []), []);
  const r2 = rcRun(rcCsv(['15/12/2026,סופר,101,50.00,,', '17/12/2026,מאפייה,103,20.00,,']), db1);
  assert.equal(r2.missing.length, 1); assert.equal(r2.missing[0].merchant, 'קפה');
});
await test('recon: the bank reference wins over a changed date', () => {
  const db1 = rcCommit(rcRun(rcCsv(['15/12/2026,העברה,777,300.00,,']), []), []);
  const r2 = rcRun(rcCsv(['16/12/2026,העברה לחבר,777,300.00,,']), db1);
  assert.equal(r2.stats.fresh, 0); assert.equal(r2.candidates[0].how, 'ref');
});
await test('recon: different cards with the same purchase are two transactions', () => {
  const MH = 'תאריך עסקה,שם בית העסק,4 ספרות אחרונות של כרטיס האשראי,סכום חיוב';
  const db1 = rcCommit(rcRun([MH, '10/12/2026,קפה,1111,12'].join('\n'), [], 'credit', 'credit'), []);
  const r2 = rcRun([MH, '10/12/2026,קפה,1111,12', '10/12/2026,קפה,2222,12'].join('\n'), db1, 'credit', 'credit');
  assert.equal(r2.stats.fresh, 1);
});
await test('balance: today\'s rows without a balance still agree with the bank summary', () => {
  const rows = [['יתרה', 'מסגרת', 'תאריך נכונות'], ['4,950.00', '10,000', '2026-12-18 12:05:00'], [], ['תאריך', 'תיאור', 'בחובה', 'בזכות', 'היתרה בש"ח'],
    ['18/12/2026', 'לאומי דביט', '50', '', '* תנועות היום'], ['17/12/2026', 'מאפייה', '20', '', '5000'], ['16/12/2026', 'סופר', '100', '', '5020']];
  const r = I.bankBalance(rows, I.detectHeader(rows));
  assert.equal(r.amount, 4950); assert.equal(r.from, 'summary');
});

await test('paid commitment: one clear payment closes it; two candidates do not', () => {
  const s = baseState();
  s.commitments = [{ id: 'c1', name: 'ארנונה', kind: 'expense', amount: 450, dueDate: '2026-12-10', status: 'open', methodId: 'bank' }];
  const one = F.paidCommitments(s, [{ id: 'p1', kind: 'expense', amount: 450, date: '2026-12-11', merchant: 'עיריית ת"א ארנונה', methodId: 'bank' }]);
  assert.equal(one.close.length, 1);
  const two = F.paidCommitments(s, [{ id: 'p1', kind: 'expense', amount: 450, date: '2026-12-11', merchant: 'ארנונה', methodId: 'bank' }, { id: 'p2', kind: 'expense', amount: 450, date: '2026-12-12', merchant: 'ארנונה', methodId: 'bank' }]);
  assert.equal(two.close.length, 0); assert.equal(two.unsure.length, 1);
  const none = F.paidCommitments(s, [{ id: 'p3', kind: 'expense', amount: 450, date: '2026-12-11', merchant: 'מכולת', methodId: 'bank' }]);
  assert.equal(none.close.length + none.unsure.length, 0, 'same amount but nothing in common: not closed');
});
await test('auto category: from your own history, marked as estimated, not blocking', () => {
  const existing = [{ id: 'h1', kind: 'expense', amount: 30, date: '2026-11-01', merchant: 'ארומה דיזנגוף', categoryId: 'fun', methodId: 'credit', source: 'import', issuerCategory: 'מסעדות' },
    { id: 'h2', kind: 'expense', amount: 30, date: '2026-11-02', merchant: 'קפה גרג', categoryId: 'fun', methodId: 'credit', source: 'import', issuerCategory: 'מסעדות' }];
  const MH = 'תאריך עסקה,שם בית העסק,קטגוריה,סכום חיוב';
  const res = rcRun([MH, '10/12/2026,ארומה דיזנגוף,מסעדות,22', '11/12/2026,לנדוור,מסעדות,40', '12/12/2026,חנות חדשה לגמרי,שונות,15'].join('\n'), existing, 'credit', 'credit');
  const [a, b, c] = res.candidates.map((x) => x.tx);
  assert.equal(a.categoryId, 'fun'); assert.equal(a.autoCat, 'history'); assert.equal(a.needsReview, false);
  assert.equal(b.categoryId, 'fun'); assert.equal(b.autoCat, 'issuer');
  assert.equal(c.needsReview, true, 'nothing to go on: an exception');
});

await test('health: duplicates from two imports are found; identical rows of one file are not', () => {
  const s = baseState();
  s.settings.imports = [{ id: 'A', at: 1, from: '2026-12-01', to: '2026-12-10' }, { id: 'B', at: 2, from: '2026-12-05', to: '2026-12-15' }];
  const T = (id, b, d, amt, m, extra = {}) => ({ id, kind: 'expense', amount: amt, date: d, merchant: m, methodId: 'bank', source: 'import', importBatch: b, createdAt: b === 'A' ? 1 : 2, ...extra });
  s.transactions = [
    T('a1', 'A', '2026-12-06', 5.33, 'רב קו'), T('a2', 'A', '2026-12-06', 5.33, 'רב קו'), // two real rides
    T('b1', 'B', '2026-12-06', 5.33, 'רב קו'), T('b2', 'B', '2026-12-06', 5.33, 'רב קו'), // same two again
    T('a3', 'A', '2026-12-07', 50, 'לאומי דביט', { note: '* תנועות היום' }), T('b3', 'B', '2026-12-08', 50, 'סופר יוחננוף', { categoryId: 'food' }),
    T('a4', 'A', '2026-12-02', 12, 'קפה'), T('a5', 'A', '2026-12-02', 12, 'קפה'),
  ];
  const d = diagnose(s, TODAY);
  const dropped = d.fixes.dupes.map((x) => x.drop.id).sort();
  assert.equal(d.fixes.dupes.length, 3, JSON.stringify(dropped));
  assert.ok(dropped.includes('a3'), 'the temporary row that moved a day');
  assert.ok(!dropped.includes('a4') && !dropped.includes('a5'), 'two identical coffees in one file are real');
});
await test('health: a manual entry that the bank file also has is merged; a paid commitment is closed', () => {
  const s = baseState();
  s.transactions = [{ id: 'm1', kind: 'expense', amount: 87.5, date: '2026-12-10', merchant: 'סופר שכונה', methodId: 'debit', source: 'manual', categoryId: 'food', createdAt: 1 },
    { id: 'i1', kind: 'expense', amount: 87.5, date: '2026-12-11', merchant: 'סופר השכונה', methodId: 'debit', source: 'import', importBatch: 'A', createdAt: 2 },
    { id: 'i2', kind: 'expense', amount: 450, date: '2026-12-09', merchant: 'ארנונה עירייה', methodId: 'bank', source: 'import', importBatch: 'A', createdAt: 2 }];
  s.commitments = [{ id: 'c1', name: 'ארנונה', kind: 'expense', amount: 450, dueDate: '2026-12-10', status: 'open' }];
  const d = diagnose(s, TODAY);
  assert.equal(d.fixes.merges.length, 1); assert.equal(d.fixes.close.length, 1);
});

console.log(results.map((r) => r.join('  ')).join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

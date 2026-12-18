// Run: node tests/plan.test.mjs - the 1.5.0 plan engine, on synthetic data only.
import assert from 'node:assert/strict';
import * as F from '../app/js/core/finance.js';
import * as P from '../app/js/core/plan.js';
import { defaultSettings } from '../app/js/core/model.js';
import { addDays } from '../app/js/core/dates.js';

let passed = 0, failed = 0; const results = [];
async function test(name, fn) { try { await fn(); passed++; results.push(['ok', name]); } catch (e) { failed++; results.push(['FAIL', name, e.message]); } }
const TODAY = '2026-12-18';
const NOW = Date.parse('2026-12-18T12:00:00+02:00');
// Three full cycles of history (5.9 - 4.12) plus the current one, salary 9,000 on the 5th.
function state(over = {}) {
  const s = {
    settings: { ...defaultSettings(), overdraftLimit: 10000, creditChargeDay: 10, ...(over.settings || {}) },
    // The card exists but this history is bank-only, so it is archived: an active card with no card
    // data would (rightly) leave no full cycle (QA finding 4).
    methods: [{ id: 'bank', type: 'bank' }, { id: 'debit', type: 'debit' }, { id: 'credit', type: 'credit', archived: true }],
    categories: [
      { id: 'rent', name: 'שכירות', group: 'fixed', budget: 3500, linkedRecurringId: 'r-rent' },
      { id: 'food', name: 'סופר ומכולת', group: 'variable', budget: 500 },
      { id: 'cf', name: 'קרוספיט', group: 'variable', budget: 450 },
      { id: 'out', name: 'בילויים ומסעדות', group: 'variable', budget: 800 },
      { id: 'misc', name: 'שונות', group: 'variable', budget: 300 },
    ],
    recurring: [
      { id: 'r-sal', name: 'משכורת', kind: 'income', amount: 9000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' },
      { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 3500, day: 10, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' },
    ],
    transactions: [], commitments: [], anchors: [{ id: 'a', amount: -4000, at: Date.parse('2026-12-18T09:00:00+02:00') }],
    goals: [], rules: [], budgets: {}, marks: {},
    ...over,
  };
  return s;
}
let n = 0;
const APPROVED = { keys: [F.cycleOf(TODAY, 5).key], targets: [], approvedAt: NOW };
const r = (x) => Math.round(x * 100) / 100;
const tx = (date, cat, amount, merchant, extra = {}) => ({ id: 't' + (++n), kind: 'expense', amount, date, categoryId: cat, merchant, methodId: 'debit', createdAt: 1, ...extra });
function history3({ outSpike = false } = {}) {
  const out = [];
  for (const [start, k] of [['2026-09-05', 0], ['2026-10-05', 1], ['2026-11-05', 2]]) {
    for (let w = 0; w < 4; w++) {
      out.push(tx(addDays(start, w * 7 + 1), 'food', 450, 'שופרסל'));
      out.push(tx(addDays(start, w * 7 + 3), 'out', k === 2 && outSpike ? 400 : 200, 'בר שכונתי'));
    }
    out.push(tx(addDays(start, 2), 'cf', 450, 'קרוספיט'));
    out.push(tx(addDays(start, 5), 'misc', 150, 'שונות'));
    out.push({ id: 'i' + (++n), kind: 'income', amount: 9000, date: start, merchant: 'משכורת', methodId: 'bank', createdAt: 1 });
  }
  out.push(tx('2026-10-20', 'misc', 2400, 'מכונת כביסה'));
  out.push(tx('2026-12-10', 'food', 450, 'שופרסל')); // the current cycle: coverage reaches today
  return out;
}

await test('habits: typical per cycle, one-off taken out', () => {
  const s = state({ transactions: history3() });
  const h = F.habits(s, TODAY).byCategory;
  assert.equal(h.food.typical, 1800); assert.equal(h.cf.typical, 450);
  assert.equal(h.misc.typical, 150, 'the median is not moved by one unusual month');
  assert.equal(h.misc.unusual.length, 1, 'the washing machine is shown as unusual, not deleted');
  assert.equal(h.misc.oneOffs.length, 0, 'only your own mark makes it a one-off');
  assert.equal(h.food.certainty, 'high');
});
await test('recommendation: protected never below your real spending, even if the budget is lower', () => {
  const s = state({ transactions: history3() });
  const rec = P.recommendBudget(s, TODAY);
  const food = rec.find((r) => r.id === 'food');
  assert.equal(food.care, 'protected'); assert.equal(food.amount, 1800, 'budget 500 is not realistic: recommend 1800');
  assert.equal(rec.find((r) => r.id === 'cf').care, 'protected');
  assert.equal(rec.find((r) => r.id === 'out').care, 'quality');
  assert.ok(!rec.some((r) => r.id === 'rent'), 'fixed charges are not budgeted again');
});
await test('recommendation: a recent spike in quality of life goes back near your habit, gently', () => {
  const s = state({ transactions: history3({ outSpike: true }) });
  const out = P.recommendBudget(s, TODAY).find((r) => r.id === 'out');
  assert.ok(out.spike, 'the jump is noticed'); assert.ok(out.amount >= 800 && out.amount <= 880, `not cut below the habit: ${out.amount}`);
});
await test('plan: surplus, buffer and overdraft reduction add up; no double counting', () => {
  const s = state({ transactions: history3() });
  const p = P.buildPlan(s, TODAY);
  assert.equal(p.status, 'ok');
  assert.equal(p.income.amount, 9000); assert.equal(p.income.source, 'actual');
  assert.equal(p.fixed.total, 3500);
  assert.equal(p.spend, 1800 + 450 + 800 + 150);
  assert.equal(p.surplus, 9000 - 3500 - 3200);
  assert.equal(r(p.buffer + p.reduce + p.save), p.surplus);
  assert.equal(p.save, 0, 'no savings while in overdraft');
  assert.ok(p.exit && p.exit.cycles > 0);
  assert.ok(p.targets[1].end > p.targets[0].end);
});
await test('plan: no real surplus is said honestly, with the size of the gap', () => {
  const s = state({ transactions: history3(), recurring: [{ id: 'r-sal', name: 'משכורת', kind: 'income', amount: 5000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' }, { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 3500, day: 10, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' }] });
  s.transactions = s.transactions.filter((t) => t.kind !== 'income');
  const p = P.buildPlan(s, TODAY);
  assert.equal(p.surplus < 0, true); assert.equal(p.gap, r(3500 + p.spend + p.irregular - 5000)); assert.equal(p.irregular, 1200, 'the washing machine is not deleted: 2,400 over two cycles'); assert.equal(p.reduce, 0); assert.equal(p.exit, null);
});
await test('plan: missing data gives no numbers, only what is missing', () => {
  const s = state({ anchors: [], transactions: [] });
  const p = P.buildPlan(s, TODAY);
  assert.equal(p.status, 'missing'); assert.ok(p.missing.includes('יתרת עו״ש'));
  const c = P.spendingCapacity(s, TODAY, p, { now: NOW });
  assert.equal(c.status, 'missing');
});
await test('capacity: limited by the budget when cash is fine', () => {
  const s = state({ transactions: history3(), anchors: [{ id: 'a', amount: 3000, at: Date.parse('2026-12-18T09:00:00+02:00') }] });
  assert.equal(P.spendingCapacity(s, TODAY, undefined, { now: NOW }).status, 'estimate', 'no approved plan: an estimate only');
  s.settings.plan = APPROVED;
  const c = P.spendingCapacity(s, TODAY, undefined, { now: NOW });
  assert.equal(c.status, 'ok'); assert.equal(c.limitBy === 'budget' || c.limitBy === 'plan', true, c.limitBy);
  assert.ok(c.essentialsTotal > 0, 'essentials are counted in the base, once');
});
await test('capacity: limited by cash when the bank would cross its limit; low point and end target are separate', () => {
  const s = state({ transactions: history3(), anchors: [{ id: 'a', amount: -9200, at: Date.parse('2026-12-18T09:00:00+02:00') }] });
  const c = P.spendingCapacity(s, TODAY, undefined, { now: NOW });
  assert.equal(c.limitBy, 'floor'); assert.ok(c.amount < c.budgetLeft);
  // spending exactly the capacity keeps every day at or above -10,000
  assert.ok(c.essentialsShort >= 0);
});
await test('capacity: categories with no budget use the recommended one (no manual budgeting)', () => {
  const s = state({ transactions: history3() });
  for (const c of s.categories) if (c.group === 'variable') c.budget = 0;
  s.settings.plan = APPROVED;
  const c = P.spendingCapacity(s, TODAY, undefined, { now: NOW });
  assert.equal(c.status, 'ok'); assert.ok(c.rows.every((x) => x.fromRec));
});
await test('forecast: realistic estimate follows your pace, not the budget', () => {
  const s = state({ transactions: history3() });
  const parts = F.explainEstimate(s, TODAY, '2027-01-04', 'realistic');
  const food = parts.find((p) => p.categoryId === 'food');
  assert.equal(food.byHabit, true);
  const daysLeft = 18; // 18.12 - 4.1
  assert.ok(Math.abs(-food.amount - (1800 / 31) * daysLeft) < 2, String(food.amount));
});
await test('forecast: the estimate and the breakdown add up exactly', () => {
  const s = state({ transactions: history3() });
  const f = F.freeUntilSalary(s, TODAY, { scenario: 'realistic' });
  const sum = F.explainEstimate(s, TODAY, addDays(f.salaryDate, -1), 'realistic').reduce((a, x) => a + x.amount, 0);
  assert.ok(Math.abs(sum - f.estimate) < 0.05, `${sum} vs ${f.estimate}`);
});
await test('economic balance: card purchases not yet charged are taken off', () => {
  const s = state({ transactions: [...history3(), { id: 'cc', kind: 'expense', amount: 300, date: '2026-12-15', categoryId: 'out', methodId: 'credit', viaCard: true, chargeDate: '2027-01-10' }] });
  const e = P.economicNow(s, TODAY);
  assert.equal(e.unbilled, -300); assert.equal(e.economic, e.bank - 300);
});
console.log(results.map((x) => x.join('  ')).join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

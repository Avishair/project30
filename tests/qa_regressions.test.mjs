// Run: node tests/qa_regressions.test.mjs
// Regression tests for the independent QA review of 1.5.0 (eight findings + the target date).
// Every expected value is worked out by hand in the comment above it, never copied from the engine.
import * as P from '../app/js/core/plan.js';
import * as F from '../app/js/core/finance.js';
import * as I from '../app/js/core/importer.js';
import { diagnose } from '../app/js/core/health.js';
import { defaultSettings } from '../app/js/core/model.js';

const rows = []; let failed = 0;
function check(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  rows.push([ok ? 'ok  ' : 'FAIL', name, `expected ${JSON.stringify(expected)} · actual ${JSON.stringify(actual)}`]);
  if (!ok) failed++;
}
const TODAY = '2026-12-18';
const NOW = Date.parse('2026-12-18T11:00:00+02:00');
const KEY = F.cycleOf(TODAY, 5).key; // cycle 05.12.2026 - 04.01.2027; salary on the 5th -> T = 04.01.2027
const approvedPlan = (extra = {}) => ({ keys: [KEY], targets: [], approvedAt: NOW, ...extra });
function base({ balance = 200, limit = 10000, categories, plan = approvedPlan(), methods, recurring, commitments = [], transactions = [], imports = [], chargeDay = null } = {}) {
  return {
    settings: { ...defaultSettings(), overdraftLimit: limit, creditChargeDay: chargeDay, plan, imports },
    methods: methods || [{ id: 'bank', type: 'bank' }],
    categories: categories || [{ id: 'food', name: 'סופר', group: 'variable', budget: 100 }, { id: 'fun', name: 'בילויים', group: 'variable', budget: 800 }],
    recurring: recurring || [{ id: 'sal', name: 'משכורת', kind: 'income', amount: 3000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' }],
    commitments, transactions, anchors: [{ id: 'a', amount: balance, at: Date.parse('2026-12-18T10:00:00+02:00') }],
    goals: [], rules: [], budgets: {}, marks: {},
  };
}
const cap = (st) => P.spendingCapacity(st, TODAY, P.buildPlan(st, TODAY), { now: NOW });

// ---- 1. Overdraft use is judged after the spending; no approved plan; planning floor vs bank limit ----
// balance 200, essentials 100 (budget), flexible 800, bank limit 10,000.
// Lowest point before spending: 200 - 100 = 100. U = min(G 800, H 100 + 10,000) = 800.
// After spending 800 the account reaches 100 - 800 = -700: that is overdraft use and must be said.
{
  const c = cap(base());
  check('1a U = 800 with the bank limit as the floor', 800, c.amount);
  check('1a essentials until the salary = 100', 100, c.essentialsTotal);
  check('1a overdraft use after spending: -700', -700, c.usesOverdraft);
  const n = cap(base({ plan: null }));
  check('1b no approved plan: no safe number, a labelled estimate of 800', ['estimate', null, 800], [n.status, n.amount, n.estimate]);
  // approved planning floor 0 (stricter than the bank): H = 100 - 0 = 100 -> U = 100, no overdraft use
  const f0 = cap(base({ plan: approvedPlan({ floor: 0 }) }));
  check('1c approved planning floor 0: U = 100, floor 0, bank limit kept apart', [100, 0, -10000, 'plan', null], [f0.amount, f0.floor, f0.bankFloor, f0.floorBy, f0.usesOverdraft]);
  // a planning floor below the bank limit never loosens it: floor stays -10,000
  const f1 = cap(base({ plan: approvedPlan({ floor: -20000 }) }));
  check('1d planning floor below the bank limit is clamped to the limit', [-10000, 'bank'], [f1.floor, f1.floorBy]);
}

// ---- 2. Installments whose first charge already passed ----
// 1,200 in 4 installments of 300, bought 01.11, first charge 10.11. 10.11 and 10.12 passed;
// ahead: 10.01 and 10.02, 300 each (600 in all).
const cardMethods = [{ id: 'bank', type: 'bank' }, { id: 'card', type: 'credit' }];
{
  const st = base({ methods: cardMethods, chargeDay: 10, transactions: [{ id: 'i3', kind: 'expense', amount: 1200, date: '2026-11-01', chargeDate: '2026-11-10', installments: 4, methodId: 'card', categoryId: 'fun' }] });
  const fc = F.forecast(st, { today: TODAY, horizon: '2027-02-15' });
  check('2 later installments are still in the forecast', [['2027-01-10', -300], ['2027-02-10', -300]], fc.events.filter((e) => e.source === 'card').map((e) => [e.date, e.amount]));
  check('2 economic balance: 600 still to be charged', -600, P.economicNow(st, TODAY).unbilled);
}

// ---- 3. Records in the trash never count ----
{
  const trashedCard = { id: 't1', kind: 'expense', amount: 500, date: '2026-12-15', chargeDate: '2027-01-10', methodId: 'card', categoryId: 'fun', trashedAt: NOW };
  const trashedBank = { id: 't2', kind: 'expense', amount: 300, date: '2026-12-18', methodId: 'bank', categoryId: 'fun', createdAt: NOW, trashedAt: NOW };
  const st = base({ methods: cardMethods, chargeDay: 10, transactions: [trashedCard, trashedBank] });
  const fc = F.forecast(st, { today: TODAY, horizon: '2027-02-15' });
  check('3 trashed card purchase: no card charge in the forecast', 0, fc.events.filter((e) => e.source === 'card').length);
  check('3 trashed bank entry: balance stays 200', 200, F.estimatedBalance(st, TODAY).balance);
  check('3 trashed entry: not in this cycle\'s spending', 0, F.spendingByCategory(st, KEY).fun || 0);
  check('3 trashed entry: not in the economic balance', 0, P.economicNow(st, TODAY).unbilled);
}

// ---- 4. Coverage must be real and unbroken, for every source you have ----
{
  const bankTx = (id, date) => ({ id, kind: 'expense', amount: 10, date, methodId: 'bank', categoryId: 'fun' });
  const two = base({ methods: cardMethods, transactions: [bankTx('x1', '2026-06-01'), bankTx('x2', '2026-11-30')] });
  check('4a two far-apart bank entries: no full cycle', 0, F.history(two, TODAY).cycles.length);
  const bankOnly = base({ methods: cardMethods, imports: [{ id: 'b', source: 'bank', from: '2026-06-01', to: '2026-12-17', at: NOW }] });
  const hb = F.history(bankOnly, TODAY);
  check('4b bank covered, card missing: no full cycle, card named as missing', [0, ['card']], [hb.cycles.length, hb.coverage.missingSources]);
  // both covered 01.06-17.12: full cycles 05.06-04.07 ... 05.11-04.12 = 6
  const both = base({ methods: cardMethods, imports: [{ id: 'b', source: 'bank', from: '2026-06-01', to: '2026-12-17', at: NOW }, { id: 'c', source: 'credit', from: '2026-06-01', to: '2026-12-17', at: NOW }] });
  check('4c both sources covered: 6 full cycles', 6, F.history(both, TODAY).cycles.length);
  // card only to 01.10 (imported 02.10): full cycles end 04.09 -> Jun, Jul, Aug = 3
  const staleCard = base({ methods: cardMethods, imports: [{ id: 'b', source: 'bank', from: '2026-06-01', to: '2026-12-17', at: NOW }, { id: 'c', source: 'credit', from: '2026-06-01', to: '2026-10-01', at: Date.parse('2026-10-02T12:00:00+02:00') }] });
  check('4d card covered only to 01.10: 3 full cycles', 3, F.history(staleCard, TODAY).cycles.length);
  const sc = cap(staleCard);
  check('4e card data 78 days old: no number', ['blocked', null, true], [sc.status, sc.amount, (sc.blockers || []).some((b) => b.code === 'card')]);
  // a gap inside the bank imports breaks the stretch: 01.06-31.07 and 01.09-17.12 -> only cycles from 05.09
  const holes = base({ methods: [{ id: 'bank', type: 'bank' }], imports: [{ id: 'b1', source: 'bank', from: '2026-06-01', to: '2026-07-31', at: NOW }, { id: 'b2', source: 'bank', from: '2026-09-01', to: '2026-12-17', at: NOW }] });
  check('4f a hole in the bank data: only cycles after it (Sep, Oct, Nov)', ['2026-09-05', '2026-10-05', '2026-11-05'], F.history(holes, TODAY).cycles.map((c) => c.start).sort());
}

// ---- 5. An essential with no history and no budget is unknown, not zero ----
{
  const st = base({ categories: [{ id: 'food', name: 'סופר', group: 'variable' }, { id: 'fun', name: 'בילויים', group: 'variable', budget: 800 }] });
  const p = P.buildPlan(st, TODAY);
  check('5 plan: missing, the essential named', ['missing', true], [p.status, (p.missing || []).some((m) => m.includes('סופר'))]);
  const c = cap(st);
  check('5 capacity: missing, no number', ['missing', null], [c.status, c.amount]);
  // with a budget for it, it is known again: U = 800 (200 - 50 = 150 above a -10,000 floor)
  const ok = cap(base({ categories: [{ id: 'food', name: 'סופר', group: 'variable', budget: 50 }, { id: 'fun', name: 'בילויים', group: 'variable', budget: 800 }] }));
  check('5 same with a budget: a number again', ['ok', 800], [ok.status, ok.amount]);
}

// ---- 6. A charge and a credit on the same day ----
// balance -9,000, limit 10,000; on 22.12 a charge 2,000 and an expected credit 3,000.
// Charges first: -11,000 that day, 1,000 below the limit. H = -1,000, gap 1,000, U = 0.
{
  const st = base({ balance: -9000, categories: [{ id: 'fun', name: 'בילויים', group: 'variable', budget: 500 }],
    commitments: [{ id: 'out', name: 'חיוב', kind: 'expense', amount: 2000, dueDate: '2026-12-22', status: 'open' }, { id: 'in', name: 'זיכוי', kind: 'income', amount: 3000, dueDate: '2026-12-22', status: 'open' }] });
  const c = cap(st);
  check('6 same-day charge before credit: H -1,000, gap 1,000, U 0, on 22.12', [-1000, 1000, 0, '2026-12-22'], [c.H, c.gap, c.amount, c.binding?.date]);
  const fc = F.forecast(st, { today: TODAY, horizon: '2027-01-04' });
  check('6 forecast also sees the limit crossed on 22.12', '2026-12-22', fc.overLimit?.date || null);
}

// ---- 7. Same account, day and amount, different references and merchants: never a certain duplicate ----
{
  const imp = (id, ref, merchant, batch) => ({ id, kind: 'expense', amount: 50, date: '2026-12-08', merchant, ref, methodId: 'bank', source: 'import', importBatch: batch });
  const st = base({ transactions: [imp('a', '111', 'סופר אלון', 'b1'), imp('b', '222', 'חנות ספרים', 'b2')],
    imports: [{ id: 'b1', source: 'bank', from: '2026-12-01', to: '2026-12-10', at: NOW }, { id: 'b2', source: 'bank', from: '2026-12-05', to: '2026-12-15', at: NOW }] });
  const d = diagnose(st, TODAY);
  check('7 no automatic repair offered', 0, d.counts.dupes);
  check('7 shown for a person to look at', 1, d.review.probable.length);
  // the same with the same reference and name IS a duplicate (the fix did not switch the check off)
  const st2 = base({ transactions: [imp('a', '111', 'סופר אלון', 'b1'), imp('b', '111', 'סופר אלון', 'b2')], imports: st.settings.imports });
  check('7 same reference and name: still a duplicate', 1, diagnose(st2, TODAY).counts.dupes);
}

// ---- 8. Matching a "moved" record must not cross different references ----
// existing ref 111 on 10.12, file row ref 222 on 11.12, both 50: two transactions, both kept.
{
  const existing = [{ id: 'old', kind: 'expense', amount: 50, date: '2026-12-10', merchant: 'העברה', ref: '111', methodId: 'bank', source: 'import' }];
  // the file runs 09.12-11.12, so the existing record is inside its dates (the "moved" stage looks at it)
  const cands = [{ tx: { kind: 'expense', amount: 50, date: '2026-12-11', merchant: 'העברה', ref: '222', methodId: 'bank' }, include: true },
    { tx: { kind: 'expense', amount: 77, date: '2026-12-09', merchant: 'מכולת', ref: '333', methodId: 'bank' }, include: true }];
  I.reconcile(cands, existing, { bank: 'bank' });
  check('8 different reference: not paired, the new row is added', [null, true], [cands[0].pairedWith?.id || null, cands[0].include]);
  // same reference: still updates the existing record
  const c2 = [{ tx: { kind: 'expense', amount: 50, date: '2026-12-11', merchant: 'העברה', ref: '111', methodId: 'bank' }, include: true },
    { tx: { kind: 'expense', amount: 77, date: '2026-12-09', merchant: 'מכולת', ref: '333', methodId: 'bank' }, include: true }];
  I.reconcile(c2, existing, { bank: 'bank' });
  check('8 same reference: paired with the existing record', 'old', c2[0].pairedWith?.id || null);
}

// ---- 9. The end-of-cycle target at its own date ----
// A: target 500 for 25.12 (before T 04.01). Balance 1,000; a charge of 400 on 28.12; floor 0.
//    By the floor: lowest 600. By the target on 25.12: 1,000 - 500 = 500. U = 500, bound by the target on 25.12.
//    (Checking the target on 04.01 instead would give 600 - 500 = 100.)
{
  const st = base({ balance: 1000, limit: 0, categories: [{ id: 'fun', name: 'בילויים', group: 'variable', budget: 800 }],
    commitments: [{ id: 'c', name: 'חיוב', kind: 'expense', amount: 400, dueDate: '2026-12-28', status: 'open' }],
    plan: approvedPlan({ targets: [{ key: KEY, end: 500, date: '2026-12-25' }] }) });
  const c = cap(st);
  check('9A target before the salary is checked on its own date: U 500, on 25.12', [500, 'target', '2026-12-25'], [c.amount, c.binding?.kind, c.binding?.date]);
  // B: same, target 500 for 07.01 (after the salary of 3,000 on 05.01). The window runs to 07.01:
  //    600 to 04.01, 3,600 from 05.01. Floor: 600; target: 3,600 - 500 = 3,100. U = 600 (needs the salary).
  //    Without the salary: 600 - 500 = 100 -> sensitivity 100.
  st.settings.plan = approvedPlan({ targets: [{ key: KEY, end: 500, date: '2027-01-07' }] });
  const b = cap(st);
  check('9B target after the salary: window extended to 07.01, U 600', [true, '2027-01-07', 600], [b.extended, b.horizon, b.amount]);
  check('9B sensitivity without the salary: 100', 100, b.sensitivity?.withoutIncome);
  // an older approved plan without a target date keeps the old meaning (the day before the salary)
  st.settings.plan = approvedPlan({ targets: [{ key: KEY, end: 500 }] });
  check('9C target without a date: checked on 04.01 (600 - 500 = 100)', [100, '2027-01-04'], [cap(st).amount, cap(st).binding?.date]);
}

for (const r of rows) console.log(r.join('  '));
console.log(`\n${rows.length - failed} passed, ${failed} failed`);
if (failed) process.exit(1);

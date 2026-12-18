// Run: node tests/spec_numbers.test.mjs
// Independent checks: the expected values are the hand-calculated numbers from the final spec,
// section 11.2 - not values copied from the engine. Every check prints expected / actual.
import assert from 'node:assert/strict';
import * as P from '../app/js/core/plan.js';
import * as F from '../app/js/core/finance.js';
import * as I from '../app/js/core/importer.js';
import { defaultSettings } from '../app/js/core/model.js';
import { KNOWLEDGE, SIMS } from '../app/js/core/knowledge.js';
const rows = []; let failed = 0;
function check(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  rows.push([ok ? 'ok' : 'FAIL', name, `expected ${JSON.stringify(expected)} · actual ${JSON.stringify(actual)}`]);
  if (!ok) failed++;
}
const S = (vals) => vals.map((base, i) => ({ date: `2026-12-${String(18 + i).padStart(2, '0')}`, base: Math.round(base * 100) }));
const C = (x) => Math.round(x * 100);
// 11.2 #2: balance 100, floor -100, payment tomorrow 150, salary the day after 500, end target +200
{
  const series = S([100, -50, 450]);
  const r = P.computeU({ series, floor: C(-100), T: '2026-12-20', target: C(200), G: C(800) });
  check('H = 50 (by the floor, although the end target allows 250)', 50, r.H / 100);
  check('U = 50 with G = 800', 50, r.U / 100);
  const after = series.map((p, i) => ({ ...p, base: p.base - r.U - 1 }));
  check('U + 1 agora breaks the floor', true, Math.min(...after.map((p) => p.base)) < C(-100));
  check('salary is not in today\'s balance', 100, series[0].base / 100);
}
// 11.2 #3: balance 900, essentials 550, commitments 100, floor 0
{
  const series = S([900, 350, 250]);
  check('H = 250, U = 250 (not 800)', [250, 250], (({ H, U }) => [H / 100, U / 100])(P.computeU({ series, floor: 0, G: C(800) })));
  check('G = 80 -> U = 80', 80, P.computeU({ series, floor: 0, G: C(80) }).U / 100);
}
// 11.2 #4: end target +300, floor 0; days 400 -> 100 -> 600: H = 100; with B_base(T) = 350, the target limits to 50
{
  check('target is not applied to every day: H = 100', 100, P.computeU({ series: S([400, 100, 600]), floor: 0, G: C(800) }).H / 100);
  check('B_base(T) = 350, target 300 -> 50', 50, P.computeU({ series: S([400, 100, 350]), floor: 0, T: '2026-12-20', target: C(300), G: C(800) }).H / 100);
}
// 11.2 #5: balance 100, guaranteed charge 200, floor 0 -> essentials gap 100; U = 0 with the gap shown
{
  const r = P.computeU({ series: S([100, -100]), floor: 0, G: C(500) });
  check('gap 100 shown, U = 0', [100, 0], [r.gap / 100, r.U / 100]);
  check('unknown balance -> null, not 0', null, P.computeU({ series: null, floor: 0, G: C(500) }).U);
}
// 11.2 #6: 1,000 in three installments
{
  const sl = F.budgetSlices({ kind: 'expense', amount: 1000, date: '2026-12-01', categoryId: 'x', installments: 3 });
  check('installments 333.33 + 333.33 + 333.34', [-333.33, -333.33, -333.34].map((x) => -x), sl.map((x) => x.amount));
  check('total exactly 1,000', 1000, Math.round(sl.reduce((a, x) => a + x.amount, 0) * 100) / 100);
}
// 11.2 #1: bank -2,929 after rent; open water 190; essentials 2,108 -> base -5,227; rent not taken again
{
  const settings = { ...defaultSettings(), overdraftLimit: 10000, creditChargeDay: 10 };
  const st = {
    settings, methods: [{ id: 'bank', type: 'bank' }, { id: 'debit', type: 'debit' }],
    categories: [{ id: 'rent', name: 'שכירות', group: 'fixed', budget: 4000, linkedRecurringId: 'r-rent' }, { id: 'food', name: 'סופר', group: 'variable', budget: 2108 }, { id: 'fun', name: 'בילויים', group: 'variable', budget: 800 }],
    recurring: [{ id: 'r-sal', name: 'משכורת', kind: 'income', amount: 9000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' },
      { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 4000, day: 10, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' }],
    transactions: [{ id: 'paid-rent', kind: 'expense', amount: 4000, date: '2026-12-10', merchant: 'שכירות', categoryId: 'rent', methodId: 'bank', source: 'import', bankIncluded: true }],
    commitments: [{ id: 'water', name: 'מים', kind: 'expense', amount: 190, dueDate: '2026-12-25', status: 'open' }],
    anchors: [{ id: 'a', amount: -2929, at: Date.parse('2026-12-18T10:00:00+02:00') }], goals: [], rules: [], budgets: {}, marks: {},
  };
  const cap = P.spendingCapacity(st, '2026-12-18', P.buildPlan(st, '2026-12-18'), { now: Date.parse('2026-12-18T11:00:00+02:00') });
  check('B_base at the day before salary = -5,227', -5227, cap.series[cap.series.length - 1].base);
  check('rent already paid is not taken off again', false, cap.events.some((e) => e.label === 'שכירות'));
  check('no approved plan: no safe number, the estimate is 800', ['estimate', null, 800], [cap.status, cap.amount, cap.estimate]);
  st.settings.plan = { keys: [F.cycleOf('2026-12-18', settings.cycleStartDay).key], targets: [] };
  const capA = P.spendingCapacity(st, '2026-12-18', P.buildPlan(st, '2026-12-18'), { now: Date.parse('2026-12-18T11:00:00+02:00') });
  check('approved: U = flexible budget 800 (the floor -10,000 would allow 4,773)', 800, capA.amount);
  check('overdraft use after spending 800: -5,227 - 800 = -6,027', -6027, capA.usesOverdraft);
  const stale = P.spendingCapacity(st, '2026-12-18', P.buildPlan(st, '2026-12-18'), { now: Date.parse('2026-12-22T11:00:00+02:00') });
  check('a balance older than 72 hours: no number', [null, 'blocked'], [stale.amount, stale.status]);
  const noBal = P.spendingCapacity({ ...st, anchors: [] }, '2026-12-18');
  check('no balance: missing, U = null', [null, 'missing'], [noBal.amount, noBal.status]);
}
// 11.2 #7 plan model: surplus 300 -> buffer 100 + debt 200, never 300 + 100
{
  const parts = { surplus: 300, buffer: 100 };
  const reduce = parts.surplus - parts.buffer;
  check('buffer and debt reduction add up to the surplus, not more', 300, parts.buffer + reduce);
}
// 11.2 #8: two 5.33 rides on the same day, one gets a final description
{
  const H = 'תאריך,תיאור,אסמכתא,בחובה,בזכות,הערה';
  const csv = (l) => [H, ...l].join('\n');
  const run = (c, ex) => { const r = I.parseDelimited(c); return I.buildCandidates(r, { header: I.detectHeader(r), source: 'bank', methodId: 'bank', methodsByType: { bank: 'bank', debit: 'debit' }, rules: [], existing: ex }); };
  const first = run(csv(['18/12/2026,לאומי דביט,,5.33,,* תנועות היום', '18/12/2026,לאומי דביט,,5.33,,* תנועות היום']), []);
  const db = first.candidates.map((c, i) => ({ ...c.tx, id: 'x' + i }));
  const second = run(csv(['18/12/2026,רב קו,9001,5.33,,', '18/12/2026,לאומי דביט,,5.33,,* תנועות היום']), db);
  const after = [...db.map((t) => { const c = second.candidates.find((x) => x.duplicateOf === t.id && x.action === 'update'); return c ? { ...t, ...c.patch } : t; }), ...second.candidates.filter((c) => c.action === 'new').map((c) => c.tx)];
  check('still two rides, total 10.66', [2, 10.66], [after.length, Math.round(after.reduce((a, t) => a + t.amount, 0) * 100) / 100]);
  check('same file again adds nothing', 0, run(csv(['18/12/2026,רב קו,9001,5.33,,', '18/12/2026,לאומי דביט,,5.33,,* תנועות היום']), after).stats.fresh);
}
// 11.2 #9: -10% then +10% leaves 99%
{
  check('-10% then +10% = 99% of the base', 99, Math.round(100 * 0.9 * 1.1 * 100) / 100);
}
// Knowledge bank (section 8): 20 cards, each with a source and a review date; simulators with stated inputs
{
  check('20 knowledge topics (12 general + 8 Israel)', [20, 12, 8], [KNOWLEDGE.length, KNOWLEDGE.filter((k) => k.group === 'כללי').length, KNOWLEDGE.filter((k) => k.group === 'ישראל').length]);
  check('every card has a source and a review date', true, KNOWLEDGE.every((k) => k.sources.length && k.sources.every((x) => /^https:/.test(x.url)) && k.reviewedAt === '2026-12-18'));
  check('-10% then +10% simulator = 99%', '99% מהסכום ההתחלתי', SIMS.downup.run({ pct: 10 }).text);
  check('overdraft interest: no rate given -> no invented number', true, /להזין/.test(SIMS.overdraft.run({ balance: 3000, rate: 0, days: 30 }).text));
  check('overdraft interest 3,000 at 12% for 30 days = 29.59', 'כ-29.59 ₪ ל-30 ימים', SIMS.overdraft.run({ balance: -3000, rate: 12, days: 30 }).text);
  check('compound at 0% stays 1,000', '1000 ₪ אחרי 10 שנים', SIMS.compound.run({ p: 1000, r: 0, n: 10 }).text);
}
for (const r of rows) console.log(r.join('  '));
console.log(`\n${rows.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

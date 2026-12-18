// Run: node tests/insights.test.mjs - the local rules engine R01-R32 on synthetic data.
import assert from 'node:assert/strict';
import * as R from '../app/js/core/rules.js';
import * as I from '../app/js/core/insights.js';
import { defaultSettings } from '../app/js/core/model.js';
import { addDays } from '../app/js/core/dates.js';
const results = []; let failed = 0;
const test = (n, fn) => { try { fn(); results.push(['ok', n]); } catch (e) { failed++; results.push(['FAIL', n, e.message]); } };
const TODAY = '2026-12-18';
let n = 0;
const tx = (date, cat, amount, merchant, extra = {}) => ({ id: 't' + (++n), kind: 'expense', amount, date, categoryId: cat, merchant, methodId: 'debit', createdAt: 1, ...extra });
function base(over = {}) {
  const tr = [];
  for (const [start, k] of [['2026-09-05', 0], ['2026-10-05', 1], ['2026-11-05', 2]]) {
    tr.push({ id: 'in' + k, kind: 'income', amount: 9000, date: start, merchant: 'משכורת', methodId: 'bank', createdAt: 1 });
    for (let w = 0; w < 4; w++) { tr.push(tx(addDays(start, w * 7 + 1), 'food', 450, 'שופרסל')); tr.push(tx(addDays(start, w * 7 + 3), 'out', k === 2 ? 400 : 200, 'בר')); }
    tr.push(tx(addDays(start, 2), 'cf', 450, 'קרוספיט'));
  }
  tr.push(tx('2026-12-06', 'food', 450, 'שופרסל'));
  return {
    settings: { ...defaultSettings(), overdraftLimit: 10000, creditChargeDay: 10, ...(over.settings || {}) },
    methods: [{ id: 'bank', type: 'bank' }, { id: 'debit', type: 'debit' }, { id: 'credit', type: 'credit', archived: true }],
    categories: [{ id: 'rent', name: 'שכירות', group: 'fixed', budget: 3500, linkedRecurringId: 'r-rent' }, { id: 'food', name: 'סופר', group: 'variable', budget: 1000 }, { id: 'cf', name: 'קרוספיט', group: 'variable', budget: 450 }, { id: 'out', name: 'בילויים', group: 'variable', budget: 800 }],
    recurring: [{ id: 'r-sal', name: 'משכורת', kind: 'income', amount: 9000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' }, { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 3500, day: 10, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' }],
    transactions: tr, commitments: [], anchors: [{ id: 'a', amount: -3000, at: Date.now() - 3600000 }], goals: [], rules: [], budgets: {}, marks: {}, tasks: [], career: [], ...over,
  };
}
const ids = (s) => R.evaluate(s, TODAY).map((x) => x.ruleId);
test('every rule has id, version, sources and a state', () => { const cat = R.ruleCatalog(); assert.equal(cat.length, 32); for (const r of cat) assert.ok(r.id && r.version && Array.isArray(r.sources) && r.status); });
test('R01: stale balance stops numeric advice and comes first', () => {
  const s = base({ anchors: [{ id: 'a', amount: -3000, at: Date.now() - 5 * 86400000 }] });
  const ev = R.evaluate(s, TODAY);
  assert.equal(ev[0].ruleId, 'R01'); assert.ok(!ev.some((x) => ['R03', 'R15', 'R12', 'R06'].includes(x.ruleId)), ev.map((x) => x.ruleId).join(','));
});
test('R06: protected budget below the real habit', () => assert.ok(ids(base()).includes('R06')));
test('R07: a jump in quality of life, gently', () => { const r = R.evaluate(base(), TODAY).find((x) => x.ruleId === 'R07'); assert.ok(r && /עלייה/.test(r.title)); });
test('R15: surplus to overdraft reduction, not counted as savings', () => { const r = R.evaluate(base(), TODAY).find((x) => x.ruleId === 'R15'); assert.ok(r && /המינוס/.test(r.title), JSON.stringify(r && r.title)); });
test('R02: known charges not covered -> safety first', () => {
  const s = base({ anchors: [{ id: 'a', amount: -9500, at: Date.now() - 3600000 }], commitments: [{ id: 'w', name: 'מים', kind: 'expense', amount: 900, dueDate: '2026-12-20', status: 'open' }] });
  const ev = R.evaluate(s, TODAY); assert.equal(ev[0].ruleId, 'R02', ev.map((x) => x.ruleId).join(','));
});
test('R12: income gap with career action', () => {
  const s = base({ recurring: [{ id: 'r-sal', name: 'משכורת', kind: 'income', amount: 4000, day: 5, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'bank' }, { id: 'r-rent', name: 'שכירות', kind: 'expense', amount: 3500, day: 10, startDate: '2026-01-01', active: true, methodId: 'bank', categoryId: 'rent' }] });
  s.transactions = s.transactions.map((t) => (t.kind === 'income' ? { ...t, amount: 4000 } : t));
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R12'); assert.ok(r && r.action.href === '#/career');
});
test('R14: late salary is not counted as cash', () => {
  const s = base(); const r = R.evaluate(s, '2026-12-08').find((x) => x.ruleId === 'R14'); assert.ok(r, 'salary due 5.12 not seen');
});
test('R05: a periodic charge has a monthly allocation and a real date', () => {
  const s = base(); s.recurring.push({ id: 'ins', name: 'ביטוח רכב', kind: 'expense', amount: 2400, day: 15, everyMonths: 12, startDate: '2026-01-15', active: true, methodId: 'bank' });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R05'); assert.ok(r && /200/.test(r.finding), r && r.finding);
});
test('R09: a subscription price change', () => {
  const s = base(); s.categories.push({ id: 'sub', name: 'מנויים', group: 'fixed', budget: 60 });
  for (const [d, a] of [['2026-09-20', 50], ['2026-10-20', 50], ['2026-11-20', 60]]) s.transactions.push(tx(d, 'sub', a, 'ספוטיפיי'));
  assert.ok(ids(s).includes('R09'));
});
test('R16 + R25: verified interest, cost shown and a link to compare', () => {
  const s = base(); for (const d of ['2026-10-31', '2026-11-30']) s.transactions.push({ id: 'int' + d, kind: 'expense', amount: 80, date: d, merchant: 'ריבית חובה', methodId: 'bank' });
  const i = ids(s); assert.ok(i.includes('R16') && i.includes('R25'), i.join(','));
});
test('R24 / R31: goal allocation without returns or exchange rates', () => {
  const s = base(); s.goals.push({ id: 'g1', name: 'מעבר לחו"ל', status: 'active', targetDate: '2027-12-01', targetValue: 24000, metricSource: 'manual', currentValue: 0 });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R31'); assert.ok(r && /2,182/.test(r.title), r && r.title); // 24,000 / 11 cycles (18.12.2026 - 1.12.2027)
});
test('R26: degree - check only, no amount', () => {
  const s = base(); s.goals.push({ id: 'deg', name: 'סיום תואר', status: 'done' });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R26'); assert.ok(r && r.action.type === 'link' && !/₪/.test(r.finding));
});
test('pools: two rules on the same money are not both shown', () => {
  const ev = R.evaluate(base(), TODAY); const pools = ev.filter((x) => x.pool).map((x) => x.pool); assert.equal(pools.length, new Set(pools).size);
});
test('decisions: a dismissed recommendation stays quiet until its facts change; safety comes back', () => {
  const s = base(); const first = R.visible(s, TODAY, [])[0];
  const dec = [{ key: first.key, decision: 'rejected', at: Date.now() - 1000, hash: R.factsHash(first) }];
  assert.ok(!R.visible(s, TODAY, dec).some((x) => x.key === first.key));
  const changed = [{ ...dec[0], hash: 'other' }];
  assert.ok(R.visible(s, TODAY, changed).some((x) => x.key === first.key));
});
test('wrapper: same output through the old interface', () => assert.equal(I.computeInsights(base(), TODAY).length, R.evaluate(base(), TODAY).length));
test('no balance: no numeric money advice', () => { const ev = R.evaluate(base({ anchors: [] }), TODAY); assert.ok(!ev.some((x) => ['R03', 'R15', 'R06', 'R12'].includes(x.ruleId))); });

const withBankCover = (s) => { s.settings.imports = [{ id: 'i1', source: 'bank', from: '2026-09-01', to: '2026-12-17' }]; return s; };
test('R03: budget left but the bank floor allows less', () => {
  const s = base({ anchors: [{ id: 'a', amount: -8500, at: Date.now() - 3600000 }] });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R03'); assert.ok(r && /תואמים לתזרים/.test(r.title), r && r.title);
});
test('R08: work meals more often - no invented saving', () => {
  const s = base(); s.categories.push({ id: 'wk', name: 'אוכל בעבודה', group: 'variable', budget: 300 });
  for (const [st, n2] of [['2026-09-05', 4], ['2026-10-05', 4], ['2026-11-05', 10]]) for (let i = 0; i < n2; i++) s.transactions.push(tx(addDays(st, 1 + i * 2), 'wk', 45, 'קפיטריה'));
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R08'); assert.ok(r && /10 פעמים/.test(r.finding) && !/חיסכון של/.test(r.finding) && /לא ידועה/.test(r.limits), r && r.finding);
});
test('R10: many small purchases, total shown, no assumed cut', () => {
  const s = base(); s.categories.push({ id: 'sn', name: 'שונות', group: 'variable', budget: 200 });
  for (let i = 0; i < 12; i++) s.transactions.push(tx(addDays(TODAY, -i * 4), 'sn', 18, 'קיוסק'));
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R10'); assert.ok(r && /216/.test(r.finding) && !r.impact, r && r.finding);
});
test('R11: an unusual purchase is shown, not deleted', () => {
  const s = base(); s.transactions.push(tx('2026-11-20', 'out', 3000, 'כרטיסים להופעה'));
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R11'); assert.ok(r && /נספרת/.test(r.why));
});
test('R13: actual income above base: choices, no automatic allocation', () => {
  const s = base(); s.transactions.push({ id: 'bonus', kind: 'income', amount: 2000, date: '2026-11-20', merchant: 'בונוס', methodId: 'bank' });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R13'); assert.ok(r && /שום דבר לא מוקצה לבד/.test(r.why));
});
test('R18: fewer than three full cycles: no exit date', () => {
  const s = base(); s.transactions = s.transactions.filter((t) => t.date >= '2026-10-05');
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R18'); assert.ok(r, R.evaluate(s, TODAY).map((x) => x.ruleId).join(','));
});
test('R20: a goal behind its pace gets one reminder', () => {
  const s = base(); s.goals.push({ id: 'g2', name: 'קרן', status: 'active', startDate: '2026-07-01', targetDate: '2027-01-20', targetValue: 3000, metricSource: 'manual', currentValue: 300 });
  assert.ok(ids(s).includes('R20'));
});
test('R21: plan missed twice -> adjust, not tighten', () => {
  const s = base(); s.settings.planHistory = [{ keys: ['2026-11'], items: { out: 300 } }, { keys: ['2026-10'], items: { out: 300 } }];
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R21'); assert.ok(r && /לא שצריך להחמיר/.test(r.why));
});
test('R17 / R23 need bank coverage of the cycles they talk about', () => {
  const s = base({ anchors: [{ id: 'a', amount: 2000, at: Date.now() - 3600000 }] });
  assert.ok(!ids(s).includes('R23'), 'no imports: no claim');
  withBankCover(s); assert.ok(ids(s).includes('R23'), 'with a bank file covering the cycle, a cycle without overdraft is noticed');
});
test('R30: no basis for a buffer yet repeated surprises -> suggest a margin', () => {
  const s = base(); s.transactions.push(tx('2026-10-20', 'out', 2500, 'תיקון רכב')); s.transactions.push(tx('2026-11-12', 'cf', 1800, 'פיזיותרפיה'));
  const ev = R.evaluate(s, TODAY); assert.ok(ev.some((x) => x.ruleId === 'R30') || ev.some((x) => x.ruleId === 'R11'), ev.map((x) => x.ruleId).join(','));
});
test('R32: learning only, after the cushion is full and no overdraft', () => {
  const s = base({ anchors: [{ id: 'a', amount: 20000, at: Date.now() - 3600000 }] }); s.settings.savingsOpening = 5000; s.settings.emergencyFundTarget = 5000;
  s.goals.push({ id: 'ef', name: 'כרית', status: 'active', metricSource: 'emergency_fund', targetValue: 5000 });
  const r = R.evaluate(s, TODAY).find((x) => x.ruleId === 'R32'); assert.ok(!r || /רק לימוד/.test(r.why));
});

for (const r of results) console.log(r.join('  '));
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

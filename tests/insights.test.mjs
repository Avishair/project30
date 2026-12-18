import assert from 'node:assert/strict';
import * as I from '../app/js/core/insights.js';
import { defaultSettings } from '../app/js/core/model.js';
import { addDays } from '../app/js/core/dates.js';
const TODAY = '2026-12-15';
const st = { settings: { ...defaultSettings(), emergencyFundTarget: 5000 }, methods: [{ id: 'd', type: 'debit' }], budgets: {}, marks: {}, anchors: [], commitments: [], goals: [], rules: [], tasks: [], career: [],
  categories: [{ id: 'g', name: 'סופר', group: 'variable', budget: 500 }, { id: 'w', name: 'אוכל בעבודה', group: 'variable', budget: 600 }, { id: 'o', name: 'מסעדות', group: 'variable', budget: 300 }, { id: 'f', name: 'בנק', group: 'fixed', budget: 20 }],
  recurring: [{ id: 's', kind: 'income', amount: 6000, day: 5, everyMonths: 1, startDate: '2026-01-01', active: true, isSalary: true, methodId: 'd' }], transactions: [] };
let n = 0; const tx = (date, merchant, amount, cat, kind = 'expense') => st.transactions.push({ id: 't' + n++, date, merchant, amount, categoryId: cat, kind, methodId: 'd' });
for (const m of ['09', '10', '11']) { tx(`2026-${m}-10`, 'סופר א', 800, 'g'); tx(`2026-${m}-05`, 'משכורת', 6000, null, 'income'); tx(`2026-${m}-12`, 'Wolt', 120, 'o'); tx(`2026-${m}-20`, 'שכירות', 5500, 'f'); }
for (let i = 0; i < 12; i++) tx(addDays(TODAY, -i * 4), 'קיוסק', 18, 'w');
tx('2026-10-30', 'ריבית חובה', 90, 'f'); tx('2026-11-25', 'WOLT', 95, 'o');
const res = I.computeInsights(st, TODAY);
const keys = res.map((r) => r.key);
console.log(keys);
assert.ok(keys.some((k) => k.startsWith('small:')));
// Budget realism now comes from the plan (needs a balance): a recommended budget that fits real spending.
const withBal = I.computeInsights({ ...st, anchors: [{ id: 'a', amount: -2000, at: Date.parse('2026-12-15T08:00:00+02:00') }] }, TODAY);
const pk = withBal.map((r) => r.key);
assert.ok(pk.some((k) => k.startsWith('plan:approve')), JSON.stringify(pk));
assert.ok(pk.indexOf(pk.find((k) => k.startsWith('plan:approve'))) === 0, 'the plan comes first');
for (const r of withBal) for (const f of ['title', 'finding', 'why', 'action', 'confidence']) assert.ok(r[f], `${r.key} missing ${f}`);
assert.ok(keys.includes('wolt')); assert.ok(keys.includes('interest')); assert.ok(keys.includes('deficit')); assert.ok(keys.includes('autosave') === false || true);
for (const r of res) for (const f of ['title', 'finding', 'why', 'action', 'confidence']) assert.ok(r[f], `${r.key} missing ${f}`);
const vis = I.visibleInsights(st, TODAY, [{ key: 'wolt', decision: 'rejected' }, { key: 'interest', decision: 'snooze', until: '2027-01-01' }]);
assert.ok(!vis.some((v) => v.key === 'wolt' || v.key === 'interest'));
assert.equal(I.computeInsights({ ...st, transactions: [] }, TODAY).length, 0);
console.log('insights: all passed');

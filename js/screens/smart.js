// Learning from the user's own categorisation: one decision per merchant, applied everywhere.
import * as store from '../data/store.js';
import { classify, normMerchant, KINDS } from '../core/finance.js';
import { uid } from '../core/model.js';

const GENERIC = /^(לאומי דביט|העברה דיגיטל|העברה|שיק|bit|ביט)$/i;
export const meaningful = (m) => { const n = normMerchant(m); return n.length >= 3 && !GENERIC.test(String(m || '').trim()); };
const text = (t) => `${t.merchant || ''} | ${t.issuerCategory || ''}`;
const budgetKind = (t) => KINDS[t.kind]?.budget !== 0;

// Called after the user chose a category for one or more transactions.
// Returns an undo function.
export async function learn(items, { force = false } = {}) {
  const rules = store.all('rules');
  const before = [];
  const addedRules = [];
  const changedRules = [];
  const byMerchant = new Map();
  for (const t of items) if (t.categoryId && !(t.splits && t.splits.length) && meaningful(t.merchant) && budgetKind(t)) byMerchant.set(normMerchant(t.merchant), t);
  for (const [, t] of byMerchant) {
    const hit = classify(text(t), t.amount, rules);
    const rule = hit && rules.find((r) => r.id === hit.ruleId);
    if (rule && !rule.fallback) {
      // A specific rule exists. If it agrees, the user just confirmed it: stop asking for review.
      if (rule.categoryId === t.categoryId && rule.needsReview) { changedRules.push(rule); await store.put('rules', { ...rule, needsReview: false }); }
      // "Always" for this merchant: the rule follows your correction.
      else if (force && rule.categoryId !== t.categoryId) { changedRules.push(rule); await store.put('rules', { ...rule, categoryId: t.categoryId, needsReview: false }, { logText: `עודכן כלל: ${rule.match}` }); }
      continue;
    }
    const r = { id: uid('rule-l'), match: t.merchant.trim(), categoryId: t.categoryId, learned: true };
    addedRules.push(r);
    await store.put('rules', r, { logText: `נלמד כלל: ${r.match}` });
  }
  // Apply the (updated) rules to other transactions of the same merchants that still wait for review.
  const rulesNow = store.all('rules');
  const ids = new Set(items.map((t) => t.id));
  const updates = [];
  for (const t of store.all('transactions')) {
    if (ids.has(t.id) || !(t.needsReview || !t.categoryId || t.autoCat) || !budgetKind(t)) continue;
    if (!byMerchant.has(normMerchant(t.merchant))) continue;
    const hit = classify(text(t), t.amount, rulesNow);
    if (!hit || !hit.categoryId) continue;
    before.push(t);
    const { autoCat, ...rest } = t;
    updates.push({ ...rest, categoryId: hit.categoryId, needsReview: !!hit.needsReview, ruleId: hit.ruleId });
  }
  if (updates.length) await store.putMany('transactions', updates, { logText: `סווגו אוטומטית ${updates.length} עסקאות מאותם בתי עסק` });
  const undo = async () => {
    if (before.length) await store.putMany('transactions', before);
    for (const r of addedRules) await store.purge('rules', [r.id]);
    for (const r of changedRules) await store.put('rules', r);
  };
  return { rulesAdded: addedRules.length, autoClassified: updates.length, undo };
}

// Suggested category for a group of transactions from the same merchant.
export function suggestFor(group, state) {
  const hit = classify(text(group[0]), group[0].amount, state.rules);
  if (hit?.categoryId) return { categoryId: hit.categoryId, why: hit.needsReview ? 'לפי כלל (לא ודאי)' : 'לפי כלל' };
  const counts = {};
  const n = normMerchant(group[0].merchant);
  for (const t of state.transactions) if (t.categoryId && !t.needsReview && normMerchant(t.merchant) === n) counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (best) return { categoryId: best[0], why: 'לפי עסקאות קודמות' };
  const cats = group.map((t) => t.categoryId).filter(Boolean);
  if (cats.length) return { categoryId: cats[0], why: 'לפי הייבוא' };
  return null;
}

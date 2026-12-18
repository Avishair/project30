// PROJECT 30 - the financial plan. Pure functions, no DOM, no storage.
// Learns your habits from the transactions you already have, recommends a budget per category,
// works out how much is really available until the salary, and how fast you can leave the overdraft.
// Two balances are never mixed:
//  - bank balance (liquidity): the lowest point until the salary, against the bank's overdraft limit;
//  - economic balance: bank balance minus card purchases not yet charged. Cycle targets use this one,
//    so a purchase on the card this cycle counts this cycle, even though the bank sees it next month.
// When the data is not enough, the answer says what is missing instead of inventing a number.
import {
  KINDS, cycleOf, cycleByKey, shiftCycleKey, spendingByCategory, budgetFor, reimbursementPlan, budgetSlices,
  personalAmount, normMerchant, methodType, estimatedBalance, forecast, salaryDates, occurrences, occurrenceKey,
  nextChargeDate, creditShareByCategory, recurringTouchesBank, currentAnchor, history, habits, median,
} from './finance.js';
import { addDays, addMonths, diffDays, dayOfWeek } from './dates.js';

const r2 = (n) => Math.round(n * 100) / 100;
const ceil10 = (n) => Math.ceil(n / 10) * 10;

// ---------- Category roles ----------
// protected: food, health, CrossFit - never below what you really spend.
// quality: couple, music, culture, going out - flexible but realistic.
// A category can carry its own `care`; otherwise it is read from the name.
const QUALITY = /בחוץ|משלוח|מסעד|בילוי|זוגיות|דייט|תרבות|מוזיק|הופע|סרט|קולנוע|תיאטרון|פנאי|תחביב|חופש|נופש/;
const PROTECTED = /אוכל|מזון|סופר|מכולת|קניות לבית|ירקות|בריאות|תרופ|רופא|קופ"ח|קופת חולים|רפוא|קרוספיט|crossfit|כושר|ספורט|אימון/i;
export function careOf(c) {
  if (c.care) return c.care;
  if (QUALITY.test(c.name || '')) return 'quality';
  if (PROTECTED.test(c.name || '')) return 'protected';
  return 'flex';
}
export const CARE_LABEL = { protected: 'מוגנת', quality: 'איכות חיים', flex: 'גמישה' };

const isVariable = (c, linked) => !c.archived && c.group !== 'fixed' && !linked.has(c.id);

// ---------- Income ----------
// Actual income per completed cycle (median), or the salary you set when there is no history.
export function cycleIncome(state, today, H = history(state, today)) {
  const sd = state.settings.cycleStartDay;
  const per = H.cycles.filter((c) => !c.partial).map((cy) => r2((state.transactions || []).filter((t) => !t.trashedAt && KINDS[t.kind]?.income && cycleOf(t.date, sd).key === cy.key).reduce((a, t) => a + t.amount, 0)));
  const fromTx = median(per.filter((v) => v > 0));
  let planned = 0;
  for (const r of state.recurring || []) if (r.active && r.kind === 'income') planned += (Number(r.amount) || 0) / (Number(r.everyMonths) || 1);
  if (fromTx) return { amount: r2(fromTx), source: 'actual', cycles: per.filter((v) => v > 0).length };
  if (planned > 0) return { amount: r2(planned), source: 'planned', cycles: 0 };
  return { amount: null, source: 'missing', cycles: 0 };
}

// Fixed outflows per cycle: recurring charges (yearly ones spread per cycle) and fixed categories
// that have no recurring charge behind them.
export function fixedPerCycle(state, hab) {
  let total = 0;
  const items = [];
  for (const r of state.recurring || []) {
    if (!r.active || r.kind === 'income') continue;
    const m = (Number(r.amount) || 0) / (Number(r.everyMonths) || 1);
    total += m; items.push({ name: r.name, amount: r2(m), periodic: (Number(r.everyMonths) || 1) > 1 });
  }
  const linked = new Set((state.categories || []).filter((c) => c.linkedRecurringId).map((c) => c.id));
  for (const c of state.categories || []) {
    if (c.archived || c.group !== 'fixed' || linked.has(c.id)) continue;
    const v = Math.max(Number(c.budget) || 0, hab.byCategory[c.id]?.typical || 0);
    if (v > 0) { total += v; items.push({ name: c.name, amount: r2(v), periodic: false }); }
  }
  return { total: r2(total), items };
}

// ---------- Recommended budget ----------
export function recommendBudget(state, today, hab = habits(state, today)) {
  const linked = new Set((state.categories || []).filter((c) => c.linkedRecurringId).map((c) => c.id));
  const { items: current } = budgetFor(state, cycleOf(today, state.settings.cycleStartDay).key);
  const rows = [];
  for (const c of state.categories || []) {
    if (!isVariable(c, linked)) continue;
    const hb = hab.byCategory[c.id] || {};
    const care = careOf(c);
    const cur = Number(current[c.id]) || 0;
    let amount = null, why = '', range = null;
    if (hb.typical != null && hb.typical > 0) {
      const t = hb.typical;
      if (care === 'protected') { amount = ceil10(t); why = `ההוצאה הטיפוסית שלך (${hb.cycles || 'פחות ממחזור'} מחזורים). קטגוריה מוגנת: לא פחות מזה.`; }
      else if (hb.spike && t > (care === 'quality' ? hb.spike.earlier * 1.1 : hb.spike.earlier)) {
        // A recent jump above your own habit: back towards it, gently for quality of life.
        amount = ceil10(care === 'quality' ? hb.spike.earlier * 1.1 : hb.spike.earlier);
        why = `במחזור האחרון ${Math.round(hb.spike.last)} ₪, לעומת כ-${Math.round(hb.spike.earlier)} ₪ לפני כן. מוצע לחזור קרוב להרגל שלך.`;
      } else { amount = ceil10(t); why = `ההוצאה הטיפוסית שלך (${hb.cycles || 'פחות ממחזור'} מחזורים).`; }
      if (hb.certainty === 'low' || hb.certainty === 'none') range = hb.range ? [ceil10(hb.range[0]), ceil10(hb.range[1])] : null;
    } else if (cur > 0) { amount = cur; why = 'אין עדיין היסטוריה. נשאר התקציב הנוכחי.'; }
    rows.push({ id: c.id, name: c.name, care, current: cur, amount, why, range, certainty: hb.typical ? hb.certainty : 'none', typical: hb.typical ?? null, oneOffs: hb.oneOffs || [], spike: hb.spike || null });
  }
  return rows;
}

// ---------- The plan ----------
// income - fixed - recommended spending = surplus. While in overdraft: a small buffer for the
// one-offs you usually have, the rest to reducing the overdraft. Out of overdraft: to savings and goals.
export function buildPlan(state, today, { incomeOverride = null } = {}) {
  const hab = habits(state, today);
  const missing = [];
  const eb = estimatedBalance(state, today);
  if (!eb) missing.push('יתרת עו״ש');
  const [salary] = salaryDates(state, today, 1);
  if (!salary) missing.push('מועד משכורת');
  const inc = incomeOverride != null ? { amount: incomeOverride, source: 'override', cycles: 0 } : cycleIncome(state, today, hab);
  if (inc.amount == null) missing.push('הכנסה (משכורת קבועה או היסטוריה)');
  const rec = recommendBudget(state, today, hab);
  const known = rec.filter((r) => r.amount != null);
  const noData = rec.filter((r) => r.amount == null);
  if (!known.length) missing.push('היסטוריית הוצאות או תקציב לקטגוריות');
  const fixed = fixedPerCycle(state, hab);
  const spend = r2(known.reduce((a, r) => a + r.amount, 0));
  const certainty = hab.cycles.length >= 3 ? 'high' : hab.cycles.length >= 2 ? 'medium' : 'low';
  if (missing.length) return { status: 'missing', missing, rec, hab, certainty };
  const surplus = r2(inc.amount - fixed.total - spend);
  // The buffer: what one-offs usually cost you per cycle.
  const oneOffPer = hab.cycles.length ? r2(Object.values(hab.byCategory).reduce((a, x) => a + x.oneOffs.reduce((s, o) => s + o.amount, 0), 0) / hab.cycles.length) : 0;
  const balance = eb.balance;
  const econ = economicNow(state, today);
  const cur = currentCycle(state, today, rec, econ, salary);
  // "In overdraft" also when the cycle is heading there: living from salary to salary is the
  // situation the plan is built to end.
  const inOverdraft = econ.economic < 0 || balance < 0 || (cur.endUnderPlan != null && cur.endUnderPlan < 0);
  let buffer = 0, reduce = 0, save = 0;
  if (surplus > 0) {
    buffer = r2(Math.min(surplus, ceil10(oneOffPer)));
    if (inOverdraft) reduce = r2(surplus - buffer); else save = r2(surplus - buffer);
  }
  // Targets per cycle (economic balance at the end of each cycle), and when the overdraft ends.
  const targets = [{ key: cycleOf(today, state.settings.cycleStartDay).key, end: cur.endUnderPlan, current: true }];
  let exit = null;
  if (inOverdraft && reduce > 0) {
    let end = cur.endUnderPlan, key = targets[0].key;
    for (let i = 1; i <= 36; i++) {
      end = r2(end + reduce); key = shiftCycleKey(key, 1);
      if (i <= 6) targets.push({ key, end });
      if (end >= 0 && !exit) { exit = { key, cycles: i }; if (i > 6) break; }
    }
  } else if (!inOverdraft) exit = { key: null, cycles: 0, already: true };
  return {
    status: 'ok', income: inc, fixed, rec, noData, spend, surplus, buffer, reduce, save, gap: surplus < 0 ? r2(-surplus) : 0,
    inOverdraft, balance, econ, current: cur, targets, exit, certainty, hab, salary, oneOffPer,
    limit: Number(state.settings.overdraftLimit) || 0,
  };
}

// Bank balance minus card purchases already made but not yet charged.
export function economicNow(state, today) {
  const eb = estimatedBalance(state, today);
  if (!eb) return null;
  const chargeDay = Number(state.settings.creditChargeDay) || null;
  let unbilled = 0;
  for (const tx of state.transactions || []) {
    if (tx.trashedAt || !(tx.viaCard || methodType(state, tx.methodId) === 'credit')) continue;
    const k = KINDS[tx.kind]; if (!k) continue;
    const sign = k.budget === -1 || k.bank === 1 ? 1 : -1;
    const cd = tx.chargeDate || (chargeDay ? nextChargeDate(tx.date, chargeDay) : null);
    if (!cd || cd < today) continue;
    if (tx.installments > 1 && !tx.installmentNo) {
      const n = Math.max(1, Number(tx.installments));
      for (let i = 0; i < n; i++) { const d = addMonths(cd, i); if (d >= today) unbilled += sign * tx.amount / n; }
    } else unbilled += sign * tx.amount;
  }
  return { bank: eb.balance, unbilled: r2(unbilled), economic: r2(eb.balance + unbilled) };
}

// The rest of the current cycle: what the plan leaves to spend, the economic balance it ends with,
// and the bank's lowest point.
function currentCycle(state, today, rec, econ, salary) {
  const sd = state.settings.cycleStartDay;
  const cyc = cycleOf(today, sd);
  const spent = spendingByCategory(state, cyc.key);
  const recLeft = r2(rec.reduce((a, r) => a + (r.amount != null ? Math.max(0, r.amount - (spent[r.id] || 0)) : 0), 0));
  // Known money in and out until the salary, in economic terms: card-bill payments are not new
  // spending (they pay purchases already counted), card subscriptions are.
  const horizon = salary ? addDays(salary, -1) : cyc.end;
  const fc = forecast(state, { today, horizon });
  let knownNet = 0;
  if (!fc.unknown) for (const e of fc.events) if (e.source !== 'card' && e.kind === 'known') knownNet += e.amount;
  for (const r of state.recurring || []) {
    if (!r.active || recurringTouchesBank(r, state) || r.kind === 'income') continue;
    for (const d of occurrences(r, today, horizon)) if (!(state.marks || {})[occurrenceKey(r, d)]) knownNet -= Number(r.amount) || 0;
  }
  const endUnderPlan = econ ? r2(econ.economic + knownNet - recLeft) : null;
  return { cycle: cyc, recLeft, knownNet: r2(knownNet), endUnderPlan, horizon };
}

// ---------- How much can really be spent until the salary ----------
// The smallest of: what is left in this cycle's budget; what the plan allows (so the cycle ends at
// its target); and what keeps the bank balance above the overdraft limit on every single day.
// The answer says which of the three set the number.
export function spendingCapacity(state, today, plan = buildPlan(state, today)) {
  const sd = state.settings.cycleStartDay;
  const cyc = cycleOf(today, sd);
  const linked = new Set((state.categories || []).filter((c) => c.linkedRecurringId).map((c) => c.id));
  const { items, rollover } = budgetFor(state, cyc.key);
  const spent = spendingByCategory(state, cyc.key);
  // No budget set for a category: the recommended one stands in (marked), so you never have to build one.
  const recMap = new Map((plan.rec || []).map((r) => [r.id, r.amount]));
  const rows = (state.categories || []).filter((c) => isVariable(c, linked)).map((c) => {
    const own = Number(items[c.id]) || 0;
    const base = own > 0 ? own : (recMap.get(c.id) || 0);
    const planned = r2(base + (Number(rollover[c.id]) || 0));
    return { id: c.id, name: c.name, care: careOf(c), planned, fromRec: !(own > 0) && base > 0, spent: spent[c.id] || 0, left: r2(Math.max(0, planned - (spent[c.id] || 0))) };
  });
  const budgetLeft = r2(rows.reduce((a, r) => a + r.left, 0));
  const essentialsLeft = r2(rows.filter((r) => r.care === 'protected').reduce((a, r) => a + r.left, 0));
  const missing = [];
  const eb = estimatedBalance(state, today);
  if (!eb) missing.push('יתרת עו״ש');
  const [salary] = salaryDates(state, today, 1);
  if (!salary) missing.push('מועד משכורת');
  if (!rows.some((r) => r.planned > 0)) missing.push('תקציב לקטגוריות');
  if (missing.length) return { status: 'missing', missing, budgetLeft, essentialsLeft, rows };
  const horizon = addDays(salary, -1);
  const days = Math.max(1, diffDays(today, horizon) + 1);
  // Liquidity: known charges only, then the spending spread evenly; the part usually paid by card
  // reaches the bank on the card's charge day (if that is before the salary).
  const fc = forecast(state, { today, horizon });
  const limit = Number(state.settings.overdraftLimit) || 0;
  const chargeDay = Number(state.settings.creditChargeDay) || null;
  const share = chargeDay ? creditShareByCategory(state, today) : {};
  let w = 0, ws = 0;
  for (const r of rows) { w += r.left; ws += r.left * (share[r.id] || 0); }
  const s = w > 0 ? ws / w : 0;
  let liquidity = Infinity, lowDay = null;
  for (let j = 0; j < fc.series.length; j++) {
    const d = fc.series[j].date;
    let cardDays = 0;
    if (chargeDay) for (let i = 0; i <= j && i < days; i++) if (nextChargeDate(addDays(today, i), chargeDay) <= d) cardDays++;
    const frac = ((1 - s) * (j + 1) + s * cardDays) / days;
    if (frac <= 0) continue;
    const room = (fc.series[j].balance + limit) / frac;
    if (room < liquidity) { liquidity = room; lowDay = d; }
  }
  liquidity = Number.isFinite(liquidity) ? r2(Math.max(0, liquidity)) : budgetLeft;
  const planRoom = plan.status === 'ok' && plan.current.endUnderPlan != null ? r2(Math.max(0, plan.current.recLeft)) : null;
  const options = [['budget', budgetLeft], ['cash', liquidity]];
  if (planRoom != null) options.push(['plan', planRoom]);
  options.sort((a, b) => a[1] - b[1]);
  const [limitBy, amount] = options[0];
  return {
    status: 'ok', amount: r2(amount), limitBy, budgetLeft, planRoom, liquidity, lowDay, essentialsLeft,
    flexible: r2(Math.max(0, amount - essentialsLeft)), essentialsShort: amount < essentialsLeft ? r2(essentialsLeft - amount) : 0,
    rows, salary, days, limit, cardShare: s,
  };
}

// ---------- Plan against reality ----------
// The bank balance at the end of a past day, worked back from the latest balance.
export function balanceOn(state, date) {
  const a = currentAnchor(state);
  if (!a) return null;
  const tz = state.settings.timezone;
  const aDate = a.asOf || null;
  let bal = a.amount;
  for (const t of state.transactions || []) {
    if (t.trashedAt) continue;
    const k = KINDS[t.kind]; if (!k) continue;
    const mt = methodType(state, t.methodId);
    if (t.viaCard || (!k.alwaysBank && !(mt === 'bank' || mt === 'debit'))) continue;
    const d = t.postDate || t.date;
    if (d <= date) continue;
    // movements after `date` that are already inside the latest balance are taken back out
    if (aDate ? d <= aDate : (t.createdAt || 0) <= a.at) bal -= k.bank * t.amount;
  }
  return r2(bal);
}

// The last completed cycle: what was planned, what happened, and what to adjust.
export function cycleReview(state, today) {
  const sd = state.settings.cycleStartDay;
  const prev = cycleByKey(shiftCycleKey(cycleOf(today, sd).key, -1), sd);
  const planRec = (state.settings.planHistory || []).find((p) => (p.keys || []).includes(prev.key));
  const { items } = budgetFor(state, prev.key);
  const spent = spendingByCategory(state, prev.key);
  const rows = (state.categories || []).filter((c) => !c.archived && c.group !== 'fixed').map((c) => {
    const planned = planRec?.items?.[c.id] ?? (Number(items[c.id]) || 0);
    return { id: c.id, name: c.name, planned, spent: r2(spent[c.id] || 0), diff: r2((spent[c.id] || 0) - planned) };
  }).filter((r) => r.planned > 0 || r.spent > 0);
  const totalPlanned = r2(rows.reduce((a, r) => a + r.planned, 0)), totalSpent = r2(rows.reduce((a, r) => a + r.spent, 0));
  const over = rows.filter((r) => r.diff > Math.max(50, r.planned * 0.15)).sort((a, b) => b.diff - a.diff);
  const end = balanceOn(state, prev.end);
  const expectedEnd = planRec?.bankEnd ?? null;
  return { cycle: prev, planned: !!planRec, rows, totalPlanned, totalSpent, over, end, expectedEnd, forecastMiss: end != null && expectedEnd != null ? r2(end - expectedEnd) : null };
}

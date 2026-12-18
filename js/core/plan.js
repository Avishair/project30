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
  nextChargeDate, creditShareByCategory, recurringTouchesBank, currentAnchor, history, habits, median, estimateParts, installmentShare,
} from './finance.js';
import { addDays, addMonths, diffDays, dayOfWeek } from './dates.js';
import { cardCharges, coverage } from './finance.js';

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
  const nC = (n) => (n === 1 ? 'מחזור מלא אחד' : `${n} מחזורים מלאים`);
  for (const c of state.categories || []) {
    if (!isVariable(c, linked)) continue;
    const hb = hab.byCategory[c.id] || {};
    const care = careOf(c);
    const cur = Number(current[c.id]) || 0;
    // base: your habit as it is. amount: the recommendation (the habit, or back towards it after a jump).
    let amount = null, base = null, why = '', range = hb.range ? [ceil10(hb.range[0]), ceil10(hb.range[1])] : null;
    if (hb.certainty === 'range') {
      // No full cycle yet: a range only, never an invented exact budget.
      amount = cur > 0 ? cur : null; base = amount;
      why = `אין עדיין מחזור מלא. לפי הנתונים החלקיים: בערך ${fmt(range[0])}-${fmt(range[1])} למחזור.${cur > 0 ? ' נשאר התקציב הנוכחי עד שיהיה מחזור מלא.' : ''}`;
    } else if (hb.typical != null && hb.typical > 0) {
      const t = hb.typical;
      base = ceil10(t);
      if (care === 'protected') { amount = base; why = `ההוצאה הטיפוסית שלך (${nC(hb.cycles)}). קטגוריה מוגנת: לא פחות מזה.`; }
      else if (hb.spike && t > (care === 'quality' ? hb.spike.earlier * 1.1 : hb.spike.earlier)) {
        amount = ceil10(care === 'quality' ? hb.spike.earlier * 1.1 : hb.spike.earlier);
        why = `במחזור האחרון ${fmt(hb.spike.last)}, לעומת כ-${fmt(hb.spike.earlier)} לפני כן. מוצע לחזור קרוב להרגל שלך.`;
      } else { amount = base; why = `ההוצאה הטיפוסית שלך (${nC(hb.cycles)}).`; }
      if (hb.certainty === 'low') why += ' ודאות נמוכה: פחות משלושה מחזורים מלאים.';
    } else if (cur > 0) { amount = cur; base = cur; why = 'אין עדיין היסטוריה. נשאר התקציב הנוכחי.'; }
    else if (hb.cycles >= 1 && hb.typical === 0) { amount = 0; base = 0; why = `לא היו הוצאות בקטגוריה (${nC(hb.cycles)}).`; }
    rows.push({ id: c.id, name: c.name, care, current: cur, amount, base, why, range, certainty: hb.certainty || 'none', typical: hb.typical ?? null, oneOffs: hb.oneOffs || [], unusual: hb.unusual || [], spike: hb.spike || null });
  }
  return rows;
}
const fmt = (n) => `${Math.round(n).toLocaleString('he-IL')} ₪`;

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
  // An essential category with neither history nor a budget is unknown, never zero.
  const unknownEssentials = rec.filter((r) => r.care === 'protected' && r.amount == null);
  if (unknownEssentials.length) missing.push(`סכום להוצאה חיונית: ${unknownEssentials.map((r) => r.name).join(', ')}`);
  const fixed = fixedPerCycle(state, hab);
  const spend = r2(known.reduce((a, r) => a + r.amount, 0));
  const certainty = hab.cycles.length >= 3 ? 'high' : 'low';
  if (missing.length) return { status: 'missing', missing, rec, hab, certainty };
  const surplus = r2(inc.amount - fixed.total - spend);
  // The buffer: what one-offs usually cost you per cycle.
  // The buffer for surprises: what unusual purchases usually cost you per cycle; with fewer than
  // three full cycles there is no basis, so no buffer is invented.
  const oneOffPer = hab.cycles.length ? r2(Object.values(hab.byCategory).reduce((a, x) => a + [...x.unusual, ...x.oneOffs].reduce((s, o) => s + o.amount, 0), 0) / hab.cycles.length) : 0;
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
  // Each target says the day it is for: the current one is for the end of the planned window (the day
  // before the salary, or the cycle's end without a salary date); later ones for their cycle's end.
  const targets = [{ key: cycleOf(today, state.settings.cycleStartDay).key, end: cur.endUnderPlan, current: true, date: cur.horizon }];
  let exit = null;
  const cyclesTo = (start, step) => { if (step <= 0) return null; let end = start; for (let i = 1; i <= 60; i++) { end += step; if (end >= 0) return i; } return null; };
  if (inOverdraft && reduce > 0) {
    let end = cur.endUnderPlan, key = targets[0].key;
    for (let i = 1; i <= 6; i++) { end = r2(end + reduce); key = shiftCycleKey(key, 1); targets.push({ key, end, date: cycleByKey(key, state.settings.cycleStartDay).end }); }
    // A range, not a date: from the plan's pace to the pace if spending sits at the high end of your habits.
    const highSpend = rec.reduce((a, r) => a + (r.range ? Math.max(r.amount || 0, r.range[1]) : (r.amount || 0)), 0);
    const reduceHigh = r2(inc.amount - fixed.total - highSpend - buffer);
    const best = cyclesTo(cur.endUnderPlan, reduce), worst = cyclesTo(cur.endUnderPlan, reduceHigh);
    if (certainty === 'low') exit = { insufficient: true, reason: 'פחות משלושה מחזורים מלאים של נתונים' };
    else if (best) {
      const k0 = shiftCycleKey(targets[0].key, best);
      exit = { key: k0, cycles: best, range: [k0, worst ? shiftCycleKey(targets[0].key, worst) : null], assumptions: 'בהנחה שההכנסה והחיובים הקבועים לא משתנים, ובלי ריבית שאינה ידועה' };
    }
  } else if (!inOverdraft) exit = { key: null, cycles: 0, already: true };
  // Options to compare: as you live now (habits), with the suggested adjustments, and with your target salary.
  const options = [];
  const baseSpend = r2(rec.reduce((a, r) => a + (r.base ?? r.amount ?? 0), 0));
  options.push({ id: 'base', label: 'לפי ההרגלים', spend: baseSpend, surplus: r2(inc.amount - fixed.total - baseSpend) });
  if (Math.abs(baseSpend - spend) >= 1) options.push({ id: 'efficient', label: 'עם ההתאמות המוצעות', spend, surplus });
  const netTarget = Number(state.settings.salary?.netTarget) || 0;
  if (netTarget > inc.amount && incomeOverride == null) options.push({ id: 'income', label: `בשכר היעד (${fmt(netTarget)} נטו)`, spend, surplus: r2(netTarget - fixed.total - spend), hypothetical: true });
  return {
    status: 'ok', income: inc, fixed, rec, noData, spend, surplus, buffer, reduce, save, gap: r2(Math.max(0, ceil10(oneOffPer) - surplus)), irregular: ceil10(oneOffPer),
    inOverdraft, balance, econ, current: cur, targets, exit, certainty, hab, salary, oneOffPer, options,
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
    for (const c of cardCharges(tx, cd)) if (c.date >= today) unbilled += sign * c.amount;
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

// ---------- How much can really be spent until the salary (spec 4.2) ----------
// The pure rule, in whole agorot. series: [{ date, base }] = B_base(t), the bank balance each day with
// everything already known or essential taken off once. floor: F(t). T/target: the end-of-cycle target.
// H = min over days of (B_base(t) - F(t)), and B_base(T) - target(T). G = flexible budget left.
// U = max(0, min(G, H)); if H < 0 the gap is shown, never hidden behind a zero. Missing input: null.
export function computeU({ series, floor, T = null, target = null, G }) {
  if (!series || !series.length || floor == null || G == null) return { U: null, H: null, gap: null, binding: null };
  let H = Infinity, binding = null;
  for (const p of series) {
    const f = typeof floor === 'function' ? floor(p.date) : floor;
    const room = (p.low != null ? p.low : p.base) - f;
    if (room < H) { H = room; binding = { kind: 'floor', date: p.date }; }
  }
  if (T != null && target != null) {
    const pt = series.find((p) => p.date === T);
    if (pt && pt.base - target < H) { H = pt.base - target; binding = { kind: 'target', date: T }; }
  }
  const U = Math.max(0, Math.min(G, H));
  if (G <= H && G >= 0) binding = { kind: 'budget', date: null };
  return { U, H, gap: H < 0 ? -H : 0, binding };
}

const toC = (x) => Math.round(Number(x) * 100);
const fromC = (c) => c / 100;
export const STALE_HOURS = 72;
export const CARD_STALE_DAYS = 35;

// The real-data version: builds B_base, F, T, target and G from the app's data, says what was
// included and what is missing, and refuses to give a number when it cannot be trusted.
export function spendingCapacity(state, today, plan = buildPlan(state, today), { now = Date.now() } = {}) {
  const tz = state.settings.timezone;
  const sd = state.settings.cycleStartDay;
  const cyc = cycleOf(today, sd);
  const linked = new Set((state.categories || []).filter((c) => c.linkedRecurringId).map((c) => c.id));
  const { items, rollover } = budgetFor(state, cyc.key);
  const approved = state.settings.plan && (state.settings.plan.keys || []).includes(cyc.key) ? state.settings.plan : null;
  const spent = spendingByCategory(state, cyc.key);
  const recMap = new Map((plan.rec || []).map((r) => [r.id, r.amount]));
  const rows = (state.categories || []).filter((c) => isVariable(c, linked)).map((c) => {
    const own = Number(items[c.id]) || 0;
    const base = own > 0 ? own : (recMap.get(c.id) || 0);
    const planned = r2(base + (Number(rollover[c.id]) || 0));
    return { id: c.id, name: c.name, care: careOf(c), planned, fromRec: !(own > 0) && base > 0, spent: spent[c.id] || 0, left: r2(Math.max(0, planned - (spent[c.id] || 0))) };
  });
  const flex = rows.filter((r) => r.care !== 'protected');
  const budgetLeft = r2(flex.reduce((a, r) => a + r.left, 0));
  const missing = [], blockers = [], notes = [];
  const eb = estimatedBalance(state, today);
  if (!eb) missing.push('יתרת עו״ש');
  const [salary] = salaryDates(state, today, 1);
  if (!salary) missing.push('מועד משכורת');
  if (!rows.some((r) => r.planned > 0)) missing.push('תקציב או היסטוריית הוצאות');
  // An essential need with no history and no budget is unknown, not zero: no number.
  const unknownEss = rows.filter((r) => r.care === 'protected' && !(r.planned > 0) && (plan.rec || []).find((x) => x.id === r.id)?.amount == null);
  if (unknownEss.length) missing.push(`סכום להוצאה חיונית: ${unknownEss.map((r) => r.name).join(', ')}`);
  // Fresh enough? A balance older than 72 hours, or unresolved material doubts, stop the number.
  let ageHours = null;
  if (eb) {
    const a = eb.anchor;
    const when = a.asOf ? Date.parse(`${a.asOf}T${a.asOfTime || '23:59'}:00+02:00`) : a.at;
    ageHours = Math.max(0, (now - when) / 3600000);
    if (ageHours > STALE_HOURS) blockers.push({ code: 'stale', text: `היתרה האחרונה מלפני ${Math.round(ageHours / 24)} ימים`, action: 'ייבוא קובץ עדכני מהבנק' });
  }
  // The card: purchases since the last card data are unknown. Freshness is the date the data is true
  // for (the last day the card data really covers), never the moment a file was imported: an old file
  // imported today is still old. No card data at all, or older than CARD_STALE_DAYS, stops the number.
  const cov = coverage(state);
  if (cov.required?.includes('card')) {
    const src = cov.sources.card;
    const cardDays = src && src.to ? Math.max(0, diffDays(src.to, today)) : null; // calendar days
    if (cardDays == null) blockers.push({ code: 'card', text: 'אין עדיין נתונים מכרטיס האשראי', action: 'ייבוא קובץ מחברת האשראי' });
    else if (cardDays > CARD_STALE_DAYS) blockers.push({ code: 'card', text: `נתוני האשראי מלפני ${cardDays} ימים`, action: 'ייבוא קובץ עדכני מחברת האשראי' });
    else if (cardDays > 7) notes.push({ code: 'card', text: `נתוני האשראי מלפני ${cardDays} ימים: רכישות מאז לא נספרו` });
  }
  const doubtful = (state.transactions || []).filter((t) => !t.trashedAt && t.needsReview && (t.possibleDupOf || []).length);
  const doubtSum = r2(doubtful.reduce((a, t) => a + t.amount, 0));
  if (doubtSum >= 100) blockers.push({ code: 'dupes', text: `${doubtful.length} עסקאות שאולי כפולות, בסך ${doubtSum} ₪`, action: 'בדיקת החריגים' });
  // Without an approved plan there is no safe number, only a labelled estimate (spec 4.1).
  const status = missing.length ? 'missing' : blockers.length ? 'blocked' : !approved ? 'estimate' : 'ok';
  const base = { status, missing, blockers, notes, budgetLeft, rows, approved: !!approved, ageHours };
  if (missing.length) return { ...base, amount: null };
  // ---- the window: until the day before the salary; further when the cycle's target is later ----
  const T = addDays(salary, -1);
  const tg = approved ? (approved.targets || []).find((x) => x.key === cyc.key) : null;
  const tDate = tg && tg.end != null ? (tg.date || T) : null;
  const end = tDate && tDate > T ? tDate : T;
  // ---- B_base(t), in agorot ----
  const fc = forecast(state, { today, horizon: end });
  const events = [];
  if (!fc.unknown) for (const e of fc.events) if (e.kind === 'known') events.push({ date: e.date, cents: toC(e.amount), label: e.label, source: e.source, type: 'known', afterSalary: e.date > T, income: e.amount > 0 });
  // Essentials still to come (protected categories), once, by your pace; the card part on the charge day.
  const prot = new Set(rows.filter((r) => r.care === 'protected').map((r) => r.id));
  const essentials = [];
  let essentialsLaterCard = 0;
  for (const part of estimateParts(state, today, end, 'realistic')) {
    if (!prot.has(part.categoryId)) continue;
    let nowC = 0, card = 0;
    for (const d of part.days) {
      if (d.now) events.push({ date: d.date, cents: -d.now, type: 'essential', categoryId: part.categoryId, afterSalary: d.date > T });
      if (d.date <= T) nowC += d.now;
      if (d.card) { if (d.chargeDate <= end) { events.push({ date: d.chargeDate, cents: -d.card, type: 'essential', categoryId: part.categoryId, afterSalary: d.chargeDate > T }); if (d.chargeDate <= T) card += d.card; } else essentialsLaterCard += d.card; }
    }
    essentials.push({ id: part.categoryId, name: part.name, cents: nowC + card, byHabit: part.byHabit, certainty: part.certainty });
  }
  // Day by day; within a day charges first, then credits (their order is not known).
  const buildSeries = (skip = () => false) => {
    const day = new Map();
    for (const e of events) { if (skip(e)) continue; const x = day.get(e.date) || { out: 0, in: 0 }; if (e.cents < 0) x.out += e.cents; else x.in += e.cents; day.set(e.date, x); }
    let bal = toC(eb.balance);
    const out = [];
    for (let d = today; d <= end; d = addDays(d, 1)) { const x = day.get(d) || { out: 0, in: 0 }; const low = bal + x.out; bal = low + x.in; out.push({ date: d, base: bal, low }); }
    return out;
  };
  const series = buildSeries();
  // ---- F(t): the approved planning floor, never below the bank's verified limit ----
  const limit = Number(state.settings.overdraftLimit) || 0;
  const bankFloor = -toC(limit);
  // The overdraft limit is not money (Avishai, 18.12): the figure is what is recommended, not the most the
  // bank allows. When the known charges and essentials keep the account at or above zero until the salary,
  // the floor is zero: spending more would only create new debt. When the account goes below zero anyway
  // (already in overdraft, or charges before the salary), the approved plan's end-of-cycle target - which
  // carries the overdraft reduction - decides, with the bank's limit as the hard line.
  let planFloor = approved && approved.floor != null && approved.floor !== '' && Number.isFinite(Number(approved.floor)) ? toC(approved.floor) : null;
  const minLow = series.reduce((m, p) => Math.min(m, p.low), Infinity);
  const noDebtNeeded = minLow >= 0;
  if (planFloor == null && noDebtNeeded) planFloor = 0;
  const floor = planFloor == null ? bankFloor : Math.max(planFloor, bankFloor);
  // ---- target at its own date: the approved plan's target (economic balance), converted to the bank ----
  let targetBank = null, targetEcon = null;
  if (tDate) {
    targetEcon = toC(tg.end);
    // economic = bank - card purchases made by the target day and charged after it (each installment on its own)
    let laterCard = essentialsLaterCard;
    for (const tx of state.transactions || []) {
      if (tx.trashedAt || !(tx.viaCard || methodType(state, tx.methodId) === 'credit') || KINDS[tx.kind]?.budget !== 1 || tx.date > tDate) continue;
      const cd = tx.chargeDate || (state.settings.creditChargeDay ? nextChargeDate(tx.date, Number(state.settings.creditChargeDay)) : null);
      for (const c of cardCharges(tx, cd)) if (c.date > tDate) laterCard += toC(c.amount);
    }
    targetBank = targetEcon + laterCard;
  }
  const G = toC(budgetLeft);
  const r = computeU({ series, floor, T: tDate, target: targetBank, G });
  // When the target lies after the salary, the result leans on that salary arriving: the same check
  // without the income after the window is given as a sensitivity scenario.
  let sensitivity = null;
  if (end > T) {
    const rs = computeU({ series: buildSeries((e) => e.afterSalary && e.income), floor, T: tDate, target: targetBank, G });
    sensitivity = { withoutIncome: fromC(rs.U), H: fromC(rs.H), gap: fromC(rs.gap) };
  }
  // Overdraft use is judged after the recommended spending, at the lowest moment of the window.
  const lowAfter = series.reduce((m, p) => Math.min(m, p.low), Infinity) - (r.U || 0);
  const lowDate = series.reduce((m, p) => (p.low < m.low ? p : m), series[0]).date;
  const essentialsCents = essentials.reduce((a, x) => a + x.cents, 0);
  const amount = status === 'ok' ? fromC(r.U) : null;
  return {
    ...base,
    amount, estimate: fromC(r.U),
    H: fromC(r.H), gap: fromC(r.gap), binding: r.binding, G: fromC(G), limitBy: r.binding?.kind || 'budget',
    series: series.map((p) => ({ date: p.date, base: fromC(p.base), low: fromC(p.low) })), events: events.map((e) => ({ ...e, amount: fromC(e.cents) })),
    floor: fromC(floor), bankFloor: fromC(bankFloor), planFloor: planFloor == null ? null : fromC(planFloor), floorBy: planFloor != null && planFloor > bankFloor ? 'plan' : 'bank',
    // what kind of money the figure is: free money from the balance, or spending inside the overdraft exit plan
    mode: noDebtNeeded ? 'free' : 'plan',
    limit, T, salary, targetDate: tDate, horizon: end, extended: end > T, sensitivity,
    targetEcon: targetEcon == null ? null : fromC(targetEcon), targetBank: targetBank == null ? null : fromC(targetBank),
    essentials: essentials.map((x) => ({ ...x, amount: fromC(x.cents) })), essentialsTotal: fromC(essentialsCents),
    usesOverdraft: lowAfter < 0 ? fromC(lowAfter) : null, usesOverdraftDate: lowAfter < 0 ? lowDate : null, now: fromC(toC(eb.balance)),
    // kept for older callers
    budgetLeftAll: r2(rows.reduce((a, x) => a + x.left, 0)), essentialsShort: fromC(r.gap), lowDay: r.binding?.date || null,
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

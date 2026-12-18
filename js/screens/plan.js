// The financial plan block (on the existing budget screen): recommended budget per category with
// the reason, the four numbers, cycle targets and the way out of the overdraft. One approval applies
// it to this cycle's remainder and the next cycle; one tap undoes it. Nothing changes without approval.
import * as store from '../data/store.js';
import * as P from '../core/plan.js';
import { cycleOf, shiftCycleKey, budgetFor, fmtMoney, fmtDate, freeUntilSalary } from '../core/finance.js';
import { h, toast, confirmDialog } from '../ui.js';
import { S, today } from './common.js';
import { srcTag } from './explain.js';

const M = (v) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v)));
const CERT = { high: 'ודאות גבוהה', low: 'ודאות נמוכה', range: 'טווח ראשוני', none: 'אין נתונים' };
export const cycleName = (key) => { if (!key) return ''; const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 15).toLocaleDateString('he-IL', { month: 'long' }); };

export function planSection() {
  const state = S(); const t = today();
  const p = P.buildPlan(state, t);
  if (p.status !== 'ok') {
    return h('section', { class: 'card glass plan' }, h('h2', null, 'התוכנית הכלכלית'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'אין עדיין מספיק נתונים לתוכנית מדויקת. חסר: ', p.missing.join(', '), '.'),
      h('p', { class: 'tiny muted' }, 'ברגע שהנתון החסר ייכנס (ייבוא קובץ מהבנק מעדכן את היתרה; המשכורת מוגדרת בהתחייבויות), התוכנית תיבנה לבד.'));
  }
  const approved = state.settings.plan || null;
  // The number on the home screen waits for an approved plan for this cycle, so the button is always
  // there until this cycle is covered, even when the budget already matches the recommendation.
  const coversNow = !!approved && (approved.keys || []).includes(cycleOf(today(), state.settings.cycleStartDay).key);
  const rows = p.rec;
  const changed = rows.filter((r) => r.amount != null && r.amount !== r.current);
  const four = h('div', { class: 'plan4' },
    cell('להוצאות שוטפות', p.spend, 'calc'),
    cell('להשאיר בצד להוצאות לא סדירות', p.buffer, 'calc'),
    cell(p.inOverdraft ? 'לצמצום המינוס' : 'לחיסכון ולמטרות', p.inOverdraft ? p.reduce : p.save, 'calc'));
  const exitLine = p.gap > 0
    ? h('div', { class: 'notice amber small' }, 'ההכנסה (', M(p.income.amount), ') לא מכסה את ההוצאות הקבועות ותקציב ריאלי. חסרים כ-', M(p.gap), ' בכל מחזור. צמצום לבד לא סוגר את זה בלי לפגוע באיכות החיים: כדאי לבחון גם הגדלת הכנסה. ', h('a', { class: 'link', href: '#/career' }, 'לתכנון הקריירה'))
    : p.exit?.already ? h('p', { class: 'small' }, 'אתה לא במינוס. העודף יכול ללכת לכרית ולמטרות.')
    : p.exit?.insufficient ? h('p', { class: 'small' }, 'תאריך יציאה מהמינוס: טרם ניתן לאמוד (', p.exit.reason, '). בינתיים: ', M(p.reduce), ' לצמצום בכל מחזור, לפי התוכנית.')
    : p.exit ? h('p', { class: 'small' }, 'יציאה משוערת מהמינוס: ', h('b', null, p.exit.range && p.exit.range[1] && p.exit.range[1] !== p.exit.range[0] ? `${cycleName(p.exit.range[0])} עד ${cycleName(p.exit.range[1])}` : p.exit.range && !p.exit.range[1] ? `לא לפני ${cycleName(p.exit.range[0])}` : cycleName(p.exit.key)), '. ', h('span', { class: 'muted' }, p.exit.assumptions, '.'))
    : h('p', { class: 'small' }, 'אין כרגע עודף לצמצום המינוס.');
  // Options: as you live now, with the adjustments, with your target salary.
  let choice = (p.options.find((o) => o.id === 'efficient') || p.options[0]).id;
  const optBox = p.options.length > 1 ? h('div', { class: 'rows' }, p.options.map((o) => h('label', { class: 'prow', style: { cursor: o.hypothetical ? 'default' : 'pointer' } },
    o.hypothetical ? h('span', { style: { width: '20px' } }) : h('input', { type: 'radio', name: 'plan-opt', checked: o.id === choice, onchange: () => { choice = o.id; } }),
    h('div', { class: 'grow' }, h('div', { class: 'prow-t' }, o.label), h('div', { class: 'fin-meta2' }, 'הוצאות שוטפות ', fmtMoney(o.spend), ' · ', o.surplus >= 0 ? 'עודף ' : 'גירעון ', fmtMoney(Math.abs(o.surplus)), o.hypothetical ? ' · תרחיש בלבד, לא הכנסה בפועל' : '')),
    h('div', { class: 'prow-v' }, M(o.surplus))))) : null;
  const targets = h('div', { class: 'targets' }, p.targets.slice(0, 4).map((x) => h('div', { class: 'tg' }, h('div', { class: 'fin-meta2' }, `סוף ${cycleName(x.key)}${x.current ? ' (המחזור הזה)' : ''}`), M(x.end))));
  const recList = h('div', { class: 'rows' }, rows.map((r) => h('div', { class: 'prow' },
    h('div', { class: 'grow' }, h('div', { class: 'prow-t' }, r.name, ' ', h('span', { class: `src care-${r.care}` }, P.CARE_LABEL[r.care])),
      h('div', { class: 'fin-meta2' }, r.why || 'אין נתונים', r.range ? ` טווח: ${fmtMoney(r.range[0])}-${fmtMoney(r.range[1])}.` : '', r.certainty ? ` ${CERT[r.certainty] || ''}` : ''),
      r.unusual.length ? h('div', { class: 'fin-meta2 pv' }, 'הוצאות חריגות (נספרות; אפשר לסמן חד-פעמי בעורך העסקה): ', r.unusual.slice(0, 3).map((o) => `${o.merchant || '-'} ${fmtMoney(o.amount)} (${fmtDate(o.date)})`).join(', ')) : null,
      r.oneOffs.length ? h('div', { class: 'fin-meta2 pv' }, 'סימנת כחד-פעמי (לא בהרגל): ', r.oneOffs.slice(0, 3).map((o) => `${o.merchant || '-'} ${fmtMoney(o.amount)}`).join(', ')) : null),
    h('div', { class: 'prow-v' }, r.amount == null ? '-' : M(r.amount), r.amount != null && r.current !== r.amount ? h('div', { class: 'fin-meta2' }, 'היום ', fmtMoney(r.current)) : null))));
  return h('section', { class: 'card glass plan' },
    h('div', { class: 'between' }, h('h2', null, 'התוכנית הכלכלית'), srcTag('forecast')),
    h('p', { class: 'small', style: { marginTop: 0 } }, 'הכנסה ', M(p.income.amount), p.income.source === 'actual' ? ` (בפועל, ${p.income.cycles} מחזורים)` : ' (לפי המשכורת שהוגדרה)', ' · קבועות ', M(p.fixed.total), ' · עודף ', M(p.surplus)),
    four,
    p.certainty !== 'high' ? h('p', { class: 'tiny muted' }, p.hab.cycles.length ? `ההמלצה ראשונית: יש היסטוריה של ${p.hab.cycles.length} ${p.hab.cycles.length === 1 ? 'מחזור' : 'מחזורים'} בלבד. היא תדייק עם כל ייבוא.` : 'ההמלצה ראשונית: אין עדיין מחזור שלם של הוצאות, ולכן היא נשענת על התקציב הקיים. היא תדייק עם כל ייבוא.') : null,
    exitLine,
    p.inOverdraft && p.reduce > 0 ? h('div', null, h('div', { class: 'fin-label mt' }, 'יעדי ביניים: היתרה הכלכלית בסוף כל מחזור'), targets,
      h('p', { class: 'tiny muted' }, 'יתרה כלכלית = עו״ש פחות רכישות באשראי שעוד לא חויבו. נקודת השפל בעו״ש לאורך המחזור נבדקת בנפרד, מול מסגרת הבנק.')) : null,
    optBox ? h('div', null, h('div', { class: 'fin-label mt' }, 'אפשרויות'), optBox) : null,
    h('div', { class: 'fin-label mt' }, 'תקציב מומלץ לכל קטגוריה'),
    h('p', { class: 'tiny muted', style: { marginTop: 0 } }, 'לפי ההוצאות שלך בפועל. מוגנות (אוכל, בריאות, קרוספיט) לא יורדות מתחת למה שאתה באמת מוציא. איכות חיים נשארת ריאלית.'),
    recList,
    h('div', { class: 'btn-row mt' },
      !coversNow || changed.length || p.options.length > 1 ? h('button', { class: 'btn', onclick: () => approve(p, choice) }, coversNow ? 'אישור התוכנית המעודכנת' : 'אישור התוכנית') : h('span', { class: 'small muted' }, 'התוכנית מאושרת, והתקציב תואם להמלצה.'),
      approved?.prev ? h('button', { class: 'btn secondary', onclick: () => undo() }, 'ביטול האישור האחרון') : null),
    approved ? h('p', { class: 'tiny muted' }, `אושר ב-${new Date(approved.approvedAt).toLocaleDateString('he-IL')}.`) : null);
}
function cell(k, v, tag) { return h('div', { class: 'cell' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, M(v)), srcTag(tag)); }

export async function approve(p, choice = 'efficient', { stay = false } = {}) {
  const t = today();
  const key = cycleOf(t, store.settings().cycleStartDay).key;
  const keys = [key, shiftCycleKey(key, 1)];
  if (!(await confirmDialog({ title: 'אישור התוכנית', text: `התקציב המומלץ יוחל על המשך המחזור הזה ועל המחזור הבא. התקציב הקודם נשמר, ואפשר לבטל בלחיצה אחת.`, confirm: 'אישור' }))) return;
  const state = S();
  const prev = {};
  for (const k of keys) {
    const cur = budgetFor(state, k);
    prev[k] = store.get('budgets', k) || null;
    const items = { ...cur.items };
    for (const r of p.rec) { const v = choice === 'base' ? (r.base ?? r.amount) : r.amount; if (v != null) items[r.id] = v; }
    await store.put('budgets', { id: k, items, rollover: cur.rollover || {} }, { logText: `אושרה תוכנית: תקציב מומלץ למחזור ${k}` });
  }
  const s = store.settings();
  const fu = freeUntilSalary(state, t, { scenario: 'realistic' });
  const record = { approvedAt: Date.now(), keys, option: choice, bankEnd: fu.status === 'ok' ? fu.endBalance : null, items: Object.fromEntries(p.rec.filter((r) => r.amount != null).map((r) => [r.id, r.amount])), targets: p.targets, reduce: p.reduce, buffer: p.buffer, save: p.save, surplus: p.surplus, exit: p.exit?.key || null, prev };
  await store.put('settings', { ...s, plan: record, planHistory: [{ ...record, prev: undefined }, ...(s.planHistory || [])].slice(0, 24) });
  toast('התוכנית אושרה. התקציב עודכן.', { plant: 'success', action: 'ביטול', ms: 9000, onAction: () => undo() });
  location.hash = (stay ? location.hash.split('?')[0] || '#/home' : '#/fin/budget') + '?t=' + Date.now();
}

async function undo() {
  const s = store.settings();
  const pl = s.plan;
  if (!pl?.prev) return;
  for (const [k, b] of Object.entries(pl.prev)) {
    if (b) await store.put('budgets', b, { logText: `בוטל אישור התוכנית (${k})` });
    else await store.purge('budgets', [k]);
  }
  const hist = (s.planHistory || []).filter((x) => x.approvedAt !== pl.approvedAt);
  await store.put('settings', { ...s, plan: hist[0] ? { ...hist[0], prev: null } : null, planHistory: hist });
  toast('האישור בוטל. התקציב חזר למה שהיה.');
  location.hash = '#/fin/budget?t=' + Date.now();
}

// For the weekly summary: the cycle that just ended, plan against reality, and what to adjust.
export function reviewSection() {
  const state = S(); const t = today();
  const rv = P.cycleReview(state, t);
  if (!rv.rows.length) return null;
  const sd = state.settings.cycleStartDay;
  if (t > addDaysSafe(rv.cycle.end, 10)) return null; // shown during the first days of the new cycle
  return h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, `המחזור שהסתיים (${fmtDate(rv.cycle.start)} עד ${fmtDate(rv.cycle.end)})`),
    h('p', { class: 'fin-note' }, rv.planned ? 'מול התוכנית שאישרת: ' : 'מול התקציב: ', 'תוכנן ', M(rv.totalPlanned), ', הוצא ', M(rv.totalSpent), '.'),
    rv.over.length ? h('div', { class: 'rows' }, rv.over.slice(0, 3).map((r) => h('div', { class: 'erow' }, h('div', { class: 'grow' }, h('div', { class: 'erow-t pv' }, r.name), h('div', { class: 'fin-meta2' }, `תוכנן ${fmtMoney(r.planned)}, הוצא ${fmtMoney(r.spent)}`)), h('div', { class: 'erow-v money' }, h('bdi', null, '+' + fmtMoney(r.diff)))))) : h('p', { class: 'fin-note' }, 'עמדת בתוכנית בכל הקטגוריות.'),
    rv.forecastMiss != null ? h('p', { class: 'fin-note' }, 'העו״ש בסוף המחזור: ', M(rv.end), `, לעומת תחזית של ${fmtMoney(rv.expectedEnd)}.`) : null,
    rv.over.length ? h('p', { class: 'fin-note' }, 'התקציב המומלץ למחזור הבא כבר מתחשב בזה. ', h('a', { class: 'link', href: '#/fin/budget' }, 'לתוכנית')) : null);
}
function addDaysSafe(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

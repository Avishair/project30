// "How was this calculated": the full breakdown of the forecast until the salary, line by line.
// Read-only. Every line says what kind of number it is: from the bank, calculated, known, or forecast.
import * as F from '../core/finance.js';
import { addDays } from '../core/dates.js';
import { h, openSheet, fmtMoney, fmtDate } from '../ui.js';
import { S, today } from './common.js';

const SRC = { bank: 'מהבנק', calc: 'מחושב', known: 'ידוע', forecast: 'תחזית' };
export const srcTag = (k) => h('span', { class: `src src-${k}` }, SRC[k]);

const M = (v, opts) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v, opts)));
const line = (label, value, sub) => h('div', { class: 'xrow' },
  h('div', { class: 'grow' }, h('div', { class: 'xrow-t pv' }, label), sub ? h('div', { class: 'fin-meta2' }, sub) : null),
  h('div', { class: 'xrow-v' }, M(value)));
const total = (label, value, tag) => h('div', { class: 'xrow xtotal' }, h('div', { class: 'grow' }, label, ' ', tag), h('div', { class: 'xrow-v' }, M(value)));
const section = (title, tag, ...kids) => h('section', { class: 'xsec' }, h('h3', { class: 'xsec-t' }, title, ' ', tag), ...kids);

const WHY = {
  recurring: 'חיוב קבוע. לא סומן ולא נמצאה עסקה שמראה שהוא כבר ירד',
  commitment: 'התחייבות פתוחה',
  transaction: 'עסקה שנרשמה לתאריך עתידי',
  card: 'חיוב כרטיס האשראי, לפי עסקאות האשראי שכבר נרשמו',
  extra: 'הרכישה שנבדקת',
};

export function openExplain() {
  const state = S(); const t = today();
  const scenario = 'conservative';
  const f = F.freeUntilSalary(state, t, { scenario });
  if (f.status !== 'ok') return;
  const tz = state.settings.timezone;
  const eb = F.estimatedBalance(state, t);
  const horizon = addDays(f.salaryDate, -1);
  const known = f.events.filter((e) => e.kind === 'known' && e.date <= horizon);
  const out = known.filter((e) => e.amount < 0), inc = known.filter((e) => e.amount > 0);
  const est = F.explainEstimate(state, t, horizon, scenario);
  const cardLater = est.reduce((a, x) => a + x.cardAfterHorizon, 0);
  const fromFile = !!eb.anchor.asOf;

  openSheet('איך חושב הסכום', () => h('div', { class: 'explain' },
    h('p', { class: 'muted small', style: { marginTop: 0 } }, `התחזית מהיום עד יום לפני המשכורת (${fmtDate(horizon)}). כל שורה מסומנת: מהבנק, מחושב, ידוע או תחזית.`),

    section('1. יש עכשיו', srcTag(eb.movements.length ? 'calc' : 'bank'),
      line(`יתרת העו״ש ${F.anchorLabel(eb.anchor, tz)}`, eb.anchor.amount, fromFile ? 'נלקחה מקובץ הבנק' : 'הוקלדה ידנית'),
      eb.movements.length ? h('div', { class: 'fin-meta2', style: { margin: '10px 0 2px' } }, 'תנועות שנרשמו אחרי היתרה הזו, ולכן עוד לא כלולות בה:') : null,
      eb.movements.map((m) => line(m.label || 'תנועה', m.amount, `${fmtDate(m.date)} · ${/import/.test(m.source) ? 'מקובץ' : 'הוזן ידנית'}`)),
      total('יש עכשיו', f.balance, srcTag(eb.movements.length ? 'calc' : 'bank'))),

    section('2. חיובים שעוד לא ירדו', srcTag('known'),
      out.length ? out.map((e) => line(e.label, e.amount, [fmtDate(e.date), WHY[e.source], e.note].filter(Boolean).join(' · '))) : h('p', { class: 'muted small' }, 'אין חיובים ידועים עד המשכורת.'),
      total('סך החיובים', f.known, srcTag('known'))),

    inc.length ? section('הכנסות צפויות לפני המשכורת', srcTag('known'),
      inc.map((e) => line(e.label, e.amount, [fmtDate(e.date), WHY[e.source], e.note].filter(Boolean).join(' · '))),
      total('סך ההכנסות', f.income, srcTag('known'))) : null,

    section('3. הוצאות משוערות עד המשכורת', srcTag('forecast'),
      h('p', { class: 'fin-meta2', style: { marginTop: 0 } }, 'לכל קטגוריה: מה שנשאר מהתקציב החודשי, כפול 1.15 (אומדן שמרני), מפוזר באופן שווה עד סוף המחזור. קטגוריות שמקושרות לחיוב קבוע לא נספרות כאן, כי החיוב כבר נמצא בסעיף 2.'),
      est.length ? est.map((x) => line(x.name, x.amount, `תקציב ${fmtMoney(x.planned)} · הוצא ${fmtMoney(x.spent)} · נשאר ${fmtMoney(x.remaining)}${x.cardShare > 0.05 ? ` · כ-${Math.round(x.cardShare * 100)}% בדרך כלל באשראי` : ''}`)) : h('p', { class: 'muted small' }, 'לא נשאר תקציב פתוח.'),
      cardLater >= 1 ? h('p', { class: 'fin-meta2' }, 'החלק שבדרך כלל באשראי (', M(cardLater), ') יורד מהעו״ש רק ביום חיוב הכרטיס, אחרי המשכורת, ולכן לא נספר כאן.') : null,
      total('סך ההוצאות המשוערות', f.estimate, srcTag('forecast')),
      h('p', { class: 'tiny muted' }, 'הסכומים מעוגלים לשקל, ולכן הסכום של השורות יכול להיות שונה בשקל או שניים מהסך.')),

    section('4. הנקודה הנמוכה עד המשכורת', srcTag('forecast'),
      line('יש עכשיו + חיובים + הכנסות + הוצאות משוערות', f.endBalance, `היתרה הצפויה ב-${fmtDate(horizon)}`),
      f.lowIsEarlier ? h('p', { class: 'fin-meta2' }, `במהלך התקופה היתרה יורדת נמוך יותר, ב-${fmtDate(f.lowDate)}, כי חלק מהחיובים יורדים לפני הכנסות.`) : null,
      total(`הנקודה הנמוכה (${fmtDate(f.lowDate)})`, f.free, srcTag('forecast')),
      f.limit ? h('p', { class: 'fin-meta2' }, 'מסגרת המינוס לא נספרת ככסף פנוי.') : null),

    h('p', { class: 'small muted' }, 'משהו כאן כבר ירד מהחשבון? עדכן יתרה או ייבא קובץ חדש מהבנק, והחישוב יתעדכן.')));
}

// "How was this calculated": the full breakdown of the forecast until the salary, line by line.
// Read-only. Every line says what kind of number it is: from the bank, calculated, known, or forecast.
import * as F from '../core/finance.js';
import * as P from '../core/plan.js';
import { addDays } from '../core/dates.js';
import { h, openSheet, fmtMoney, fmtDate } from '../ui.js';
import { S, today } from './common.js';

const SRC = { bank: 'מהבנק', calc: 'מחושב', known: 'ידוע', forecast: 'תחזית', estimate: 'משוער', missing: 'חסר' };
export const srcTag = (k) => h('span', { class: `src src-${k}` }, SRC[k]);

const M = (v, opts) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v, opts)));
const line = (label, value, sub) => h('div', { class: 'xrow' },
  h('div', { class: 'grow' }, h('div', { class: 'xrow-t pv' }, label), sub ? h('div', { class: 'fin-meta2' }, sub) : null),
  h('div', { class: 'xrow-v' }, M(value, { decimals: true })));
const total = (label, value, tag) => h('div', { class: 'xrow xtotal' }, h('div', { class: 'grow' }, label, ' ', tag), h('div', { class: 'xrow-v' }, M(value, { decimals: true })));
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
  const scenario = 'realistic';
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
  const plan = P.buildPlan(state, t);
  const cap = P.spendingCapacity(state, t, plan);
  const LIM = { budget: 'יתרת התקציב', plan: 'יעד סוף המחזור', cash: 'מסגרת הבנק בתזרים' };

  openSheet('איך חושב הסכום', () => h('div', { class: 'explain' },
    h('p', { class: 'muted small', style: { marginTop: 0 } }, `מהיום עד יום לפני המשכורת (${fmtDate(horizon)}). כל שורה מסומנת: מהבנק, מחושב, ידוע או תחזית.`),

    cap.status !== 'missing' ? section('אפשר להוציא עד המשכורת', srcTag(cap.status === 'ok' && cap.approved ? 'calc' : 'estimate'),
      h('p', { class: 'fin-meta2', style: { marginTop: 0 } }, cap.extended ? `ההנחה: ההוצאה הגמישה יוצאת היום מהעו״ש. נבדק כל יום עד יעד סוף המחזור ב-${fmtDate(cap.horizon)}, כולל המשכורת ב-${fmtDate(cap.salary)}. ביום עצמו חיובים נספרים לפני זיכויים.` : `ההנחה: ההוצאה הגמישה יוצאת היום מהעו״ש. נבדק כל יום עד ${fmtDate(cap.T)} (המשכורת ב-${fmtDate(cap.salary)} לא נספרת). ביום עצמו חיובים נספרים לפני זיכויים.`),
      line('יש עכשיו בעו״ש', cap.now, F.anchorLabel(eb.anchor, tz)),
      cap.events.filter((e) => e.type === 'known').map((e) => line(e.label || 'חיוב', e.amount, `${fmtDate(e.date)} · ידוע`)),
      cap.essentials.map((x) => line(`${x.name}: צפוי עד המשכורת`, -x.amount, x.byHabit ? 'לפי הקצב שלך · צורך חיוני' : 'לפי התקציב · צורך חיוני')),
      total('הבסיס ביום האחרון לפני המשכורת', cap.series[cap.series.length - 1].base, srcTag('calc')),
      cap.mode === 'free' && cap.floor === 0 ? line('רצפה: אפס, בלי מינוס', 0, `החיובים והצרכים עד המשכורת לא דורשים מינוס, ולכן ההמלצה לא יוצרת חוב חדש. מסגרת הבנק (${fmtMoney(cap.bankFloor)}) לא נספרת ככסף`)
      : cap.floorBy === 'plan' ? line('רצפה: גבול התכנון שאישרת', cap.floor, `מסגרת הבנק (${fmtMoney(cap.bankFloor)}) היא מגבלה נפרדת`) : line('רצפה: מסגרת הבנק', cap.floor, 'המסגרת לא נספרת ככסף; זה הגבול שאסור לחצות'),
      cap.targetBank != null ? line('יעד סוף המחזור (שאישרת)', cap.targetEcon, `ביתרה כלכלית; בעו״ש: ${fmtMoney(cap.targetBank, { decimals: true })}`) : h('p', { class: 'fin-meta2' }, 'אין יעד סוף מחזור מאושר, ולכן נבדקת רק הרצפה.'),
      line('המרווח הקטן ביותר מעל הרצפה או היעד', cap.H, cap.binding?.date ? `ב-${fmtDate(cap.binding.date)}` : ''),
      line('יתרת התקציב הגמיש', cap.G, cap.rows.filter((r) => r.care !== 'protected' && r.left > 0).map((r) => `${r.name} ${fmtMoney(r.left)}`).join(' · ')),
      total(cap.status === 'ok' ? 'אפשר להוציא: הנמוך מבין השניים' : cap.status === 'estimate' ? 'אומדן בלבד (התוכנית עוד לא אושרה)' : 'אומדן בלבד (הנתונים לא מספיק עדכניים)', cap.status === 'ok' ? cap.amount : cap.estimate, srcTag(cap.status === 'ok' && cap.approved ? 'calc' : 'estimate')),
      cap.gap > 0 ? h('p', { class: 'fin-meta2 warn-line' }, `הבסיס יורד מתחת לרצפה: חסרים ${fmtMoney(cap.gap, { decimals: true })} גם בלי הוצאות גמישות.`) : null) : null,

    h('h3', { class: 'xsec-t', style: { marginTop: '22px' } }, 'תרחיש נפרד: אם אמשיך בהרגלים'),
    h('p', { class: 'fin-meta2' }, 'זו תחזית לפי הקצב שלך, לא חלק מהחישוב למעלה. לא מחברים בין השניים.'),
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

    section('3. הוצאות צפויות עד המשכורת', srcTag('forecast'),
      h('p', { class: 'fin-meta2', style: { marginTop: 0 } }, 'לכל קטגוריה לפי הקצב שלך בפועל (ההוצאה הטיפוסית למחזור, בלי חריגות חד-פעמיות, לפי הימים בשבוע שבהם אתה בדרך כלל מוציא). כשאין היסטוריה: מה שנשאר בתקציב. מה שכבר הוצאת כבר בתוך היתרה ולא נספר שוב. קטגוריות שמקושרות לחיוב קבוע נמצאות בסעיף 2.'),
      est.length ? est.map((x) => line(x.name, x.amount, x.byHabit ? `לפי הקצב שלך: כ-${fmtMoney(x.typical)} למחזור · ${{ high: 'ודאות גבוהה', medium: 'ודאות בינונית', low: 'ודאות נמוכה' }[x.certainty] || ''}` : `לפי התקציב: נשאר ${fmtMoney(x.remaining)} · אין עדיין היסטוריה`)) : h('p', { class: 'muted small' }, 'אין הוצאות צפויות.'),
      cardLater >= 1 ? h('p', { class: 'fin-meta2' }, 'החלק שבדרך כלל באשראי (', M(cardLater), ') יורד מהעו״ש רק ביום חיוב הכרטיס, אחרי המשכורת, ולכן לא נספר כאן.') : null,
      total('סך ההוצאות הצפויות', f.estimate, srcTag('forecast')),
      h('p', { class: 'tiny muted' }, 'הסכומים באגורות, והשורות מסתכמות בדיוק לסך.')),

    section('4. נקודת השפל בעו״ש עד המשכורת', srcTag('forecast'),
      line('יש עכשיו + חיובים + הכנסות + הוצאות משוערות', f.endBalance, `היתרה הצפויה ב-${fmtDate(horizon)}`),
      f.lowIsEarlier ? h('p', { class: 'fin-meta2' }, `במהלך התקופה היתרה יורדת נמוך יותר, ב-${fmtDate(f.lowDate)}, כי חלק מהחיובים יורדים לפני הכנסות.`) : null,
      total(`נקודת השפל (${fmtDate(f.lowDate)})`, f.free, srcTag('forecast')),
      f.limit ? h('p', { class: 'fin-meta2' }, 'מסגרת המינוס לא נספרת ככסף פנוי.') : null),

    h('p', { class: 'small muted' }, 'משהו כאן כבר ירד מהחשבון? עדכן יתרה או ייבא קובץ חדש מהבנק, והחישוב יתעדכן.')));
}

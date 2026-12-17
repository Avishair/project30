// Home: "מה קורה היום?" - a snapshot, not a report. One strong number, what needs attention,
// what is on the agenda, the road so far, one insight. Everything links to its full screen.
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { diffDays, addDays, isoOfInstant } from '../core/dates.js';
import { h, icon, fmtMoney, fmtDate, barsChart } from '../ui.js';
import { S, today } from './common.js';
import { updateBalance } from './finance.js';
import { quickAdd } from './quickadd.js';
import { HOME_WIDGETS } from '../core/model.js';
import { upcomingItems, taskRow, allItems } from './tasks.js';
import { visibleInsights } from '../core/insights.js';

const M = (v) => h('span', { class: 'money' }, fmtMoney(v));
const dateLong = () => new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });

export function hero(state, t) {
  const f = F.freeUntilSalary(state, t, { scenario: 'conservative' });
  if (f.status !== 'ok') return emptyHero(state, f.status);
  const tz = state.settings.timezone;
  const anchorDay = isoOfInstant(f.anchorAt, tz);
  const age = diffDays(anchorDay, t);
  const updated = age <= 0 ? `עודכן היום ${new Date(f.anchorAt).toTimeString().slice(0, 5)}` : age === 1 ? 'היתרה עודכנה אתמול' : `היתרה עודכנה לפני ${age} ימים`;
  const tiles = h('div', { class: 'tiles' },
    tile('עו״ש היום', f.balance), tile('חיובים ידועים', f.known + (f.income || 0), f.income ? `כולל הכנסה צפויה ${fmtMoney(f.income)}` : null), tile('אומדן הוצאות', f.estimate));
  const foot = h('div', { class: 'foot' }, updated, f.lowIsEarlier ? ` · הנקודה הנמוכה ב-${fmtDate(f.lowDate)}` : '', ' · אומדן שמרני');
  if (f.free >= 0) {
    return h('a', { class: 'hero', href: '#/fin', 'aria-label': `פנוי עד המשכורת ${fmtMoney(f.free)}` },
      h('div', { class: 'label' }, h('span', null, 'פנוי עד המשכורת'), h('span', { class: 'tag' }, 'אומדן')),
      h('div', { class: 'value money' }, fmtMoney(f.free)),
      h('div', { class: 'sub' }, `משכורת ב-${fmtDate(f.salaryDate)} · עוד ${f.days} ימים`),
      tiles, foot,
      age > 7 ? h('div', { class: 'sub', style: { marginTop: '8px', fontWeight: 600 } }, 'כדאי לעדכן יתרה או לייבא, כדי שהמספר יהיה מדויק.') : null);
  }
  return h('section', { class: 'hero ink', 'aria-label': 'פער צפוי עד המשכורת' },
    h('div', { class: 'label' }, h('span', null, 'פער צפוי עד המשכורת'), h('span', { class: 'tag' }, 'אומדן')),
    h('div', { class: 'value money' }, fmtMoney(f.free)),
    h('div', { class: 'sub' }, `לפי הנתונים${age <= 0 ? ' שעודכנו היום' : age === 1 ? ' מאתמול' : ` מלפני ${age} ימים`}, הכסף לא מספיק עד המשכורת ב-${fmtDate(f.salaryDate)}. מסגרת המינוס לא נספרת ככסף פנוי.`),
    tiles, foot,
    h('a', { class: 'cta', href: '#/fin/budget' }, 'מה אפשר להזיז? בדיקת התאמה'));
}
function tile(k, v, title) { return h('div', { class: 'tile', title: title || null }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, M(v))); }

function emptyHero(state, status) {
  const hasBalance = (state.anchors || []).length > 0;
  const hasSalary = (state.recurring || []).some((r) => r.active && r.isSalary);
  const hasTx = (state.transactions || []).length > 0;
  const step = (n, done, label, action) => h(typeof action === 'string' ? 'a' : 'button', { class: 'row', type: typeof action === 'string' ? null : 'button', href: typeof action === 'string' ? action : null, onclick: typeof action === 'function' ? action : null, style: { padding: '12px 0' } },
    h('span', { class: 'num', style: { color: done ? '#2E7D4F' : '#2849D6', fontWeight: 700, width: '22px' } }, done ? '✓' : String(n)),
    h('span', { class: 'grow', style: { textDecoration: done ? 'line-through' : 'none', color: done ? '#565B63' : null } }, label), icon('chevron', 16));
  const doneCount = [hasBalance, hasSalary, hasTx].filter(Boolean).length;
  return h('section', { class: 'empty-hero', 'aria-label': 'אין עדיין מספיק נתונים' },
    h('div', { class: 'muted', style: { fontSize: '15px' } }, 'פנוי עד המשכורת'),
    h('div', { style: { fontSize: '22px', fontWeight: 700, lineHeight: 1.3, marginTop: '4px' } }, 'אין עדיין מספיק נתונים לחישוב מדויק.'),
    h('div', { class: 'small muted', style: { marginTop: '4px' } }, status === 'nosalary' ? 'חסר מועד משכורת.' : 'חסרה יתרה עדכנית.', ' ', h('span', { class: 'num' }, `${doneCount}/3`)),
    h('div', { class: 'list', style: { marginTop: '8px', borderTop: '1px solid var(--line)' } },
      step(1, hasBalance, 'עדכון יתרת העו״ש', () => updateBalance()),
      step(2, hasSalary, 'מועד וסכום המשכורת', '#/fin/commit'),
      step(3, hasTx, 'ייבוא עסקאות מהבנק או מהאשראי', '#/fin/import')));
}

function actions(desktop) {
  return h('div', { class: `actions${desktop ? ' col' : ''}` },
    h('a', { class: 'action dark', href: '#/fin/afford' }, icon('scale', 22), h('span', null, 'בדיקת רכישה', desktop ? h('span', { class: 's', style: { display: 'block' } }, 'מה קורה אם אקנה?') : null)),
    h('button', { class: 'action', type: 'button', onclick: () => quickAdd() }, icon('receipt', 22), h('span', null, 'הוספת הוצאה', desktop ? h('span', { class: 's', style: { display: 'block' } }, 'N מכל מסך') : null)),
    h('a', { class: 'action', href: '#/fin/import' }, icon('import', 22), h('span', null, 'ייבוא עסקאות', desktop ? h('span', { class: 's', style: { display: 'block' } }, 'קובץ מהבנק או מהאשראי') : null)));
}

function attention(state, t) {
  const al = F.alerts(state, t);
  const order = { danger: 0, warn: 1, info: 2, ok: 3 };
  const items = al.filter((a) => a.type !== 'backup' || al.length < 3).sort((a, b) => order[a.level] - order[b.level]).slice(0, 3);
  const review = state.transactions.filter((x) => x.needsReview).length;
  if (!items.length && !review) return null;
  const dot = (l) => (l === 'danger' ? 'red' : l === 'warn' ? 'amber' : 'blue');
  return [h('h2', { class: 'section-title' }, 'דורש תשומת לב'),
    h('section', { class: 'card glass list', style: { padding: 0 } },
      items.map((a) => h('a', { class: 'row', href: a.to }, h('span', { class: `dot-i ${dot(a.level)}` }), h('span', { class: 'grow' }, a.text), icon('chevron', 16))),
      review ? h('a', { class: 'row', href: '#/fin/tx?filter=review' }, h('span', { class: 'dot-i' }), h('span', { class: 'grow' }, `${review} עסקאות מחכות לסיווג`), h('span', { class: 'link' }, 'לסיווג')) : null)];
}

function agenda(t) {
  const items = allItems();
  const weekAgo = Date.now() - 7 * 86400000;
  const postponed = items.filter((it) => it.kind === 'task' && !it.done && (it.ref.postponements || []).some((p) => (p.at || 0) >= weekAgo)).length;
  const overdue = items.filter((it) => !it.done && !it.cancelled && it.date && it.date < t).length;
  const dated = upcomingItems(4);
  const loose = items.filter((it) => it.kind === 'task' && !it.done && !it.cancelled && !it.date).sort((a, b) => a.priority - b.priority).slice(0, 2);
  const overload = postponed >= 3 || overdue >= 3;
  return [h('h2', { class: 'section-title' }, 'על הפרק', h('a', { class: 'link', href: '#/tasks' }, 'כל המשימות')),
    overload ? h('div', { class: 'notice amber mb' },
      h('div', { style: { fontWeight: 600 } }, postponed >= 3 ? `נדחו ${postponed} משימות השבוע. לצמצם את המיקוד?` : `${overdue} משימות באיחור. לצמצם את המיקוד?`),
      h('div', { class: 'small' }, 'אפשר להעביר את הלא דחופות לשבוע הבא. שום דבר לא משתנה בלי אישור.'),
      h('a', { class: 'btn small mt', href: '#/tasks?view=overdue' }, 'לעבור על המשימות')) : null,
    h('section', { class: 'card glass list', style: { padding: 0 } },
      dated.length ? [h('div', { class: 'sublabel' }, 'מועדים'), dated.map((it) => taskRow(it, t))] : null,
      loose.length ? [h('div', { class: 'sublabel' }, 'בלי תאריך, אם יש זמן'), loose.map((it) => taskRow(it, t))] : null,
      !dated.length && !loose.length ? h('div', { style: { padding: '16px' } }, h('div', { style: { fontWeight: 600 } }, 'קצת מרווח לנשימה.'), h('div', { class: 'small muted' }, 'אין משימות להיום.')) : null)];
}

function road(state, t) {
  const sd = state.settings.cycleStartDay;
  const cur = F.cycleOf(t, sd);
  const variable = new Set(state.categories.filter((c) => F.categoryLayer(c) === 'flex').map((c) => c.id));
  const sumFlex = (key, upTo) => { const m = F.spendingByCategory(state, key, upTo ? { to: upTo } : {}); let s = 0; for (const [id, v] of Object.entries(m)) if (variable.has(id)) s += v; return s; };
  const elapsed = diffDays(cur.start, t);
  const bars = [];
  for (let i = 3; i >= 1; i--) {
    const c = F.cycleByKey(F.shiftCycleKey(cur.key, -i), sd);
    const v = sumFlex(c.key);
    if (v > 0) bars.push({ label: `${+c.start.slice(5, 7)}/${c.start.slice(2, 4)}`, value: v });
  }
  const nowV = sumFlex(cur.key);
  if (bars.length < 1 || nowV <= 0) return null;
  bars.push({ label: 'עכשיו', value: nowV, current: true });
  const prev = F.cycleByKey(F.shiftCycleKey(cur.key, -1), sd);
  const prevSame = sumFlex(prev.key, addDays(prev.start, elapsed));
  const diff = Math.round(nowV - prevSame);
  const sentence = prevSame > 0
    ? (diff <= 0 ? ['עד היום במחזור הוצאת על גמישות ', M(nowV), ', פחות ב-', M(-diff), ' מהמחזור הקודם באותה נקודה.'] : ['עד היום במחזור הוצאת על גמישות ', M(nowV), ', יותר ב-', M(diff), ' מהמחזור הקודם באותה נקודה.'])
    : ['עד היום במחזור הוצאת על גמישות ', M(nowV), '.'];
  const done = allItems().filter((it) => it.done && (it.ref.completedAt || it.ref.doneAt || 0) >= Date.now() - 7 * 86400000).length;
  return [h('h2', { class: 'section-title' }, 'הדרך שעברת'),
    h('section', { class: 'card glass' },
      h('div', { style: { display: 'flex', gap: '14px', alignItems: 'flex-end' } },
        h('div', { class: 'grow' }, h('div', { style: { fontSize: '15px', lineHeight: 1.5 } }, sentence), h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, 'הוצאות גמישות לפי מחזור משכורת, מנתונים שנרשמו')),
        barsChart(bars, { width: 170, height: 100, aria: 'הוצאות גמישות לפי מחזור' })),
      done ? h('div', { class: 'small', style: { marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--line)' } }, `השבוע הושלמו ${done} משימות ואבני דרך.`) : null)];
}

function insight(state, t) {
  const recs = visibleInsights({ ...state, tasks: store.all('tasks'), career: store.all('career') }, t, store.all('decisions'));
  if (!recs.length) return null;
  return h('a', { class: 'notice blue', href: '#/suggest', style: { display: 'flex', gap: '12px', alignItems: 'center', textDecoration: 'none', marginTop: '14px', padding: '16px' } },
    h('span', { class: 'grow' },
      h('span', { style: { display: 'block', fontSize: '13px', fontWeight: 700, color: '#2849D6' } }, 'רגע, יש פה משהו מעניין.'),
      h('span', { style: { display: 'block', fontSize: '15px', marginTop: '2px', color: '#17191C' } }, recs[0].title),
      h('span', { style: { display: 'block', fontSize: '13px', marginTop: '4px', color: '#3A3F47' } }, recs.length > 1 ? `ועוד ${recs.length - 1} המלצות` : 'להמלצה המלאה')),
    icon('chevron', 18));
}

export function renderHome() {
  const state = S();
  const t = today();
  const isEmpty = !state.categories.length && !state.anchors.length && !state.transactions.length;
  const head = h('header', { class: 'topbar' },
    h('div', null, h('div', { class: 'kicker' }, dateLong()), h('h1', null, 'מה קורה היום?')));
  if (isEmpty) {
    return h('div', null, head, emptyHero(state, 'nobalance'),
      h('section', { class: 'card glass mt' }, h('div', { style: { fontWeight: 600 } }, 'רוצה לראות איך זה נראה עם נתונים?'),
        h('p', { class: 'small muted', style: { margin: '4px 0 12px' } }, 'אפשר לטעון נתוני ניסיון ולמחוק אותם אחר כך, או לייבא את קובץ נתוני הפתיחה.'),
        h('a', { class: 'btn small secondary', href: '#/settings/data' }, 'נתוני ניסיון או נתוני פתיחה')));
  }
  const wide = matchMedia('(min-width: 960px)').matches;
  if (wide) {
    return h('div', null, head,
      h('div', { class: 'dgrid' },
        h('div', { class: 's8' }, hero(state, t)),
        h('div', { class: 's4' }, actions(true)),
        h('div', { class: 's4' }, attention(state, t) || [h('h2', { class: 'section-title' }, 'דורש תשומת לב'), h('section', { class: 'card glass small muted' }, 'אין כרגע משהו שדורש פעולה.')]),
        h('div', { class: 's4' }, agenda(t)),
        h('div', { class: 's4' }, road(state, t), insight(state, t))));
  }
  return h('div', null, head, hero(state, t), actions(false), attention(state, t), agenda(t), road(state, t), insight(state, t));
}
export { HOME_WIDGETS };

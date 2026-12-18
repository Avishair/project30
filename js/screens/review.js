// Weekly review (v3, "reflect"): a short, honest picture of the last 7 days that leads to action.
// Everything here is read from existing data and the existing engines; nothing is stored or invented.
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { addDays, diffDays } from '../core/dates.js';
import { h, icon, fmtMoney, fmtDate, plant } from '../ui.js';
import { S, today } from './common.js';
import { allItems, upcomingItems, taskSheet } from './tasks.js';
import { visibleInsights } from '../core/insights.js';
import { reviewSection } from './plan.js';
import { KNOWLEDGE } from '../core/knowledge.js';
import { openKnowledge } from './knowledge.js';

const M = (v) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v)));
const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);

export function renderReview() {
  const state = S(); const t = today();
  const weekAgo = Date.now() - 7 * 86400000;
  const from = addDays(t, -6);
  const items = allItems();
  const tasks = store.all('tasks');
  const goals = state.goals;

  // ---- what happened ----
  const doneTasks = tasks.filter((x) => x.status === 'done' && (x.completedAt || 0) >= weekAgo);
  const doneMs = goals.flatMap((g) => (g.milestones || []).filter((m) => m.done && (m.doneAt || 0) >= weekAgo).map((m) => ({ ...m, goal: g })));
  const completed = doneTasks.length + doneMs.length;
  const postponed = tasks.reduce((a, x) => a + (x.postponements || []).filter((p) => (p.at || 0) >= weekAgo).length, 0);
  const overdue = items.filter((it) => !it.done && !it.cancelled && it.date && it.date < t);
  const bs = F.budgetSummary(state, t);
  const f = F.freeUntilSalary(state, t, { scenario: 'realistic' });
  const focus = goals.filter((g) => g.status === 'active').sort((a, b) => (a.priority || 99) - (b.priority || 99))[0];
  const fm = focus ? F.goalMetric(focus, state, t) : null;
  const money = focus && (focus.unit === 'money' || ['emergency_fund', 'net_salary', 'gross_salary', 'overdraft'].includes(focus.metricSource));

  const head = h('header', { class: 'page-head' }, h('div', { class: 'kicker' }, `${fmtDate(from)} עד ${fmtDate(t)}`), h('h1', null, 'הסיכום השבועי'));
  const hero = h('section', { class: 'rv-hero' },
    h('div', { class: 'rv-text' },
      h('div', { class: 'fin-label' }, 'השבוע שלך'),
      h('div', { class: 'rv-big' }, completed ? `${plural(completed, 'משימה אחת הושלמה', 'משימות ואבני דרך הושלמו')}` : 'השבוע עוד לא סומנו משימות כבוצעות'),
      completed ? h('ul', { class: 'rv-done' }, [...doneTasks.map((x) => x.title), ...doneMs.map((m) => m.title)].slice(0, 4).map((x) => h('li', null, h('span', { class: 'pv' }, x)))) : null,
      focus && fm && fm.pct != null ? [h('div', { class: 'fin-label mt' }, h('span', { class: 'pv' }, focus.name)),
        h('div', { class: 'rv-goal' }, h('span', { class: money ? 'money' : 'num' }, h('bdi', null, money ? fmtMoney(fm.current) : String(fm.current))), h('span', { class: 'fin-meta2' }, ' מתוך ', h('span', { class: money ? 'money' : 'num' }, h('bdi', null, money ? fmtMoney(fm.target) : String(fm.target)))))] : null),
    h('div', { class: 'rv-fig' }, plant('reflect', { motion: 'enter' })));

  // ---- money, one line each ----
  const moneyRows = [];
  if (f.status === 'ok') moneyRows.push([f.free < 0 ? 'פער צפוי עד המשכורת' : 'פנוי עד המשכורת', M(f.free), `משכורת ב-${fmtDate(f.salaryDate)}`, '#/fin']);
  if (bs.week.allowance) moneyRows.push(['גמישות השבוע', bs.week.left >= 0 ? ['נותרו ', M(bs.week.left)] : ['חריגה של ', M(-bs.week.left)], ['מתוך ', M(bs.week.allowance)], '#/fin/budget']);
  const review = state.transactions.filter((x) => x.needsReview).length;
  if (review) moneyRows.push(['עסקאות לסיווג', String(review), 'כדאי לסווג כדי שהתקציב יהיה מדויק', '#/fin/tx?filter=review']);
  const moneySec = moneyRows.length ? h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'כסף'),
    h('div', { class: 'rows' }, moneyRows.map(([k, v, sub, href]) => h('a', { class: 'erow', href }, h('div', { class: 'grow' }, h('div', { class: 'erow-t' }, k), sub ? h('div', { class: 'fin-meta2' }, sub) : null), h('div', { class: 'erow-v' }, v), icon('chevron', 16))))) : null;

  // ---- what needs attention: each item leads to an action ----
  const att = [];
  for (const a of F.alerts(state, t).filter((x) => x.level === 'danger' || x.level === 'warn').slice(0, 2)) att.push([a.text, 'לטפל', a.to]);
  if (overdue.length) att.push([`${plural(overdue.length, 'משימה אחת באיחור', 'משימות באיחור')}`, 'לעבור עליהן', '#/tasks?view=overdue']);
  if (postponed >= 3) att.push([`השבוע נדחו משימות ${postponed} פעמים. אולי כדאי לצמצם את המיקוד.`, 'לסדר עדיפויות', '#/settings/priorities']);
  const recs = visibleInsights({ ...state, tasks, career: store.all('career') }, t, store.all('decisions')).slice(0, 2);
  for (const r of recs) att.push([r.title, 'להמלצה', '#/suggest']);
  const attSec = h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'מה דורש תשומת לב'),
    att.length ? h('div', { class: 'rows' }, att.map(([text, act, href]) => h('a', { class: 'erow', href }, h('span', { class: 'grow pv-block' }, text), h('span', { class: 'link nw' }, act))))
      : h('p', { class: 'fin-note' }, 'אין כרגע משהו דחוף.'));

  // ---- what to move forward next ----
  const nextItems = upcomingItems(3);
  const nextMs = focus ? (focus.milestones || []).filter((m) => !m.done).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1))[0] : null;
  const next = h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'מה חשוב להמשיך לקדם?'),
    nextItems.length || nextMs ? h('div', { class: 'rows' },
      nextMs && !nextItems.some((it) => it.ref === nextMs) ? h('a', { class: 'erow', href: '#/goals' }, h('div', { class: 'grow' }, h('div', { class: 'erow-t pv' }, nextMs.title), h('div', { class: 'fin-meta2' }, 'הצעד הבא במטרה שבמיקוד')), icon('chevron', 16)) : null,
      nextItems.map((it) => h('button', { class: 'erow', type: 'button', onclick: () => (it.kind === 'task' ? taskSheet(it.ref) : (location.hash = '#/goals')) },
        h('div', { class: 'grow' }, h('div', { class: 'erow-t pv' }, it.title), h('div', { class: 'fin-meta2' }, it.date ? (diffDays(t, it.date) < 0 ? `באיחור · ${fmtDate(it.date)}` : fmtDate(it.date)) : 'ללא תאריך')), icon('chevron', 16))))
      : h('p', { class: 'fin-note' }, 'אין משימות פתוחות עם תאריך לשבועיים הקרובים. ', h('button', { class: 'link', type: 'button', onclick: () => taskSheet(null) }, 'הוספת משימה')));

  // Optional: one short card, related to this week's recommendations, or the next one in order.
  const topic = recs.find((r) => r.topic)?.topic;
  const wk = Math.floor(Date.parse(t) / (7 * 86400000));
  const kc = KNOWLEDGE.find((k) => k.id === topic) || KNOWLEDGE[wk % KNOWLEDGE.length];
  const learn = h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'אם בא לך: משהו קצר ללמוד'),
    h('button', { class: 'erow', type: 'button', onclick: () => openKnowledge(kc.id) }, h('div', { class: 'grow' }, h('div', { class: 'erow-t' }, kc.title), h('div', { class: 'fin-meta2' }, 'דקה קריאה')), icon('chevron', 16)));
  const done = h('a', { class: 'btn-blue', href: '#/home' }, 'סיום סקירה');
  const note = h('p', { class: 'fin-meta2' }, 'הסיכום מחושב מהנתונים שנרשמו בשבעת הימים האחרונים. שום דבר לא נשמר או משתנה בסקירה.');
  if (matchMedia('(min-width: 960px)').matches) {
    return h('div', { class: 'review-page wide' }, head, h('div', { class: 'mtop' }, hero, h('div', null, attSec, next)), h('div', { class: 'mlower' }, h('div', null, reviewSection(), moneySec), h('div', null, learn, done, note)));
  }
  return h('div', { class: 'review-page' }, head, hero, attSec, next, reviewSection(), moneySec, learn, done, note);
}

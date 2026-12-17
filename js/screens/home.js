import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { diffDays, addDays } from '../core/dates.js';
import { h, money, progress, fmtMoney, fmtDate, fmtInstant, icon } from '../ui.js';
import { S, today } from './common.js';
import { syncBadge } from '../app.js';
import { updateBalance } from './finance.js';
import { HOME_WIDGETS } from '../core/model.js';
import { upcomingItems, taskRow } from './tasks.js';
import { visibleInsights } from '../core/insights.js';

const hello = () => {
  const hr = new Date().getHours();
  return hr < 5 ? 'לילה טוב' : hr < 12 ? 'בוקר טוב' : hr < 17 ? 'צהריים טובים' : hr < 21 ? 'ערב טוב' : 'לילה טוב';
};

export function renderHome() {
  const state = S();
  const t = today();
  const s = state.settings;
  const salary = F.nextSalary(state, t);
  const horizon = salary ? addDays(salary.date, -1) : addDays(t, 31);
  const fc = F.forecast(state, { today: t, horizon, includeEstimates: false });
  const fcEst = F.forecast(state, { today: t, horizon, includeEstimates: true });
  const bs = F.budgetSummary(state, t);
  const ps = F.plannedSurplus(state, t);
  const al = F.alerts(state, t);
  const empty = !state.categories.length && !state.anchors.length && !state.transactions.length;

  const W = {};
  W.attention = () => {
    if (!al.length) return null;
    const order = { danger: 0, warn: 1, info: 2, ok: 3 };
    const items = al.slice().sort((a, b) => order[a.level] - order[b.level]).slice(0, 5);
    return h('section', { class: 'card glass', 'aria-label': 'דורש תשומת לב' }, h('h2', null, 'דורש תשומת לב'),
      h('div', { class: 'stack' }, items.map((a) => h('a', { href: a.to, class: `notice ${a.level === 'danger' ? 'red' : a.level === 'warn' ? 'amber' : a.level === 'ok' ? 'green' : 'blue'}`, style: { display: 'block', textDecoration: 'none' } }, a.text))));
  };
  W.balance = () => {
    const eb = F.estimatedBalance(state, t);
    if (!eb) return h('section', { class: 'card glass' }, h('h2', null, 'יתרת עו״ש'),
      h('p', { class: 'muted', style: { margin: '0 0 12px' } }, 'עוד לא הוזנה יתרה. בלי יתרה אין תחזית — לא ננחש מספרים.'),
      h('button', { class: 'btn small', onclick: () => updateBalance() }, 'עדכון יתרה'));
    const limit = Number(s.overdraftLimit) || 0;
    const used = eb.balance < 0 ? -eb.balance : 0;
    return h('section', { class: 'card glass' },
      h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'יתרת עו״ש משוערת'), h('button', { class: 'btn small secondary', onclick: () => updateBalance() }, 'עדכון')),
      h('div', { class: `big mt ${eb.balance < 0 ? 'neg' : ''}` }, money(eb.balance, { decimals: !Number.isInteger(eb.balance) })),
      h('div', { class: 'small muted mt' }, `עודכן מהבנק ${fmtInstant(eb.anchor.at)}`, eb.movementsSince ? ` · כולל ${eb.movementsSince} תנועות שהוזנו מאז` : ''),
      limit ? h('div', { class: 'mt' }, h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'ניצול מסגרת המינוס'), h('span', null, money(used), ' / ', money(limit))), progress(used / limit, used / limit > 0.8 ? 'red' : 'amber')) : null);
  };
  W.projected = () => {
    if (fc.unknown) return null;
    const bsal = fc.beforeSalary;
    const days = salary ? diffDays(t, salary.date) : null;
    return h('a', { class: 'card glass', href: '#/fin/flow', style: { display: 'block', textDecoration: 'none' } },
      h('h2', null, salary ? `עד המשכורת · עוד ${days} ימים (${fmtDate(salary.date)})` : 'תחזית ל־30 יום'),
      h('div', { class: 'grid2' },
        h('div', null, h('div', { class: 'small muted' }, 'לפי התחייבויות ידועות'), h('div', { class: `mid ${fc.min.balance < 0 ? 'neg' : ''}` }, money(bsal ? bsal.endBalance : fc.series.at(-1).balance)), h('div', { class: 'tiny muted' }, 'יתרה צפויה ערב המשכורת')),
        h('div', null, h('div', { class: 'small muted' }, 'כולל אומדן צריכה'), h('div', { class: `mid ${fcEst.min.balance < 0 ? 'neg' : ''}` }, money(fcEst.beforeSalary ? fcEst.beforeSalary.endBalance : fcEst.series.at(-1).balance)), h('div', { class: 'tiny muted' }, 'תחזית, לא עובדה'))),
      fc.overLimit ? h('div', { class: 'notice red mt small' }, `סכנת חוסר כיסוי ב־${fmtDate(fc.overLimit.date)}`) : null);
  };
  W.budget = () => {
    if (!state.categories.length) return null;
    return h('a', { class: 'card glass', href: '#/fin/budget', style: { display: 'block', textDecoration: 'none' } },
      h('div', { class: 'grid2' },
        h('div', null, h('h2', null, 'נותר החודש'), h('div', { class: `mid ${bs.totalLeft < 0 ? 'neg' : ''}` }, money(bs.totalLeft)), h('div', { class: 'tiny muted mt' }, `מתוך ${fmtMoney(bs.totalPlanned)} · עד ${fmtDate(bs.cycle.end)}`), h('div', { class: 'mt' }, progress(bs.totalPlanned ? bs.totalSpent / bs.totalPlanned : 0, bs.totalLeft < 0 ? 'red' : ''))),
        h('div', null, h('h2', null, 'נותר השבוע'), h('div', { class: `mid ${bs.week.left < 0 ? 'neg' : ''}` }, money(bs.week.left)), h('div', { class: 'tiny muted mt' }, `מסגרת שבועית ${fmtMoney(bs.week.allowance)}`), h('div', { class: 'mt' }, progress(bs.week.allowance ? bs.week.spent / bs.week.allowance : 0, bs.week.left < 0 ? 'red' : 'blue')))));
  };
  W.salary = () => {
    if (!ps.income && !salary) return null;
    return h('section', { class: 'card glass' }, h('div', { class: 'grid2' },
      h('div', null, h('h2', null, 'הכנסה חודשית'), h('div', { class: 'mid' }, money(ps.income)), h('div', { class: 'tiny muted mt' }, salary ? `משכורת הבאה: ${fmtDate(salary.date)}` : '')),
      h('div', null, h('h2', null, 'עודף / גירעון מתוכנן'), h('div', { class: `mid ${ps.surplus < 0 ? 'neg' : 'pos'}` }, money(ps.surplus, { sign: true })), h('div', { class: 'tiny muted mt' }, 'הכנסה פחות תקציב מתוכנן'))));
  };
  W.priorities = () => {
    const p = (s.priorities || []).filter(Boolean);
    return h('a', { class: 'card glass', href: '#/settings/priorities', style: { display: 'block', textDecoration: 'none' } }, h('h2', null, 'שלוש העדיפויות כרגע'),
      p.length ? h('ol', { style: { margin: 0, paddingInlineStart: '20px' } }, p.map((x) => h('li', { style: { padding: '3px 0' } }, x))) : h('div', { class: 'muted small' }, 'עוד לא הוגדרו. לחץ כדי להגדיר.'));
  };
  W.goals = () => {
    const goals = state.goals.filter((g) => g.status === 'active').sort((a, b) => (a.priority || 99) - (b.priority || 99)).slice(0, 5);
    if (!goals.length) return null;
    return h('a', { class: 'card glass', href: '#/goals', style: { display: 'block', textDecoration: 'none' } }, h('h2', null, 'מטרות העל'),
      h('div', { class: 'stack' }, goals.map((g) => {
        const m = F.goalMetric(g, state, t);
        const ms = g.milestones || [];
        const doneMs = ms.filter((x) => x.done).length;
        return h('div', null, h('div', { class: 'between small' }, h('span', { class: 'ellipsis' }, `${g.priority ? g.priority + '. ' : ''}${g.name}`),
          h('span', { class: 'muted' }, m.pct != null ? `${Math.round(m.pct * 100)}%` : ms.length ? `${doneMs}/${ms.length} אבני דרך` : 'לא מדיד')),
          m.pct != null ? progress(m.pct, 'green') : ms.length ? progress(doneMs / ms.length, 'blue') : null);
      })));
  };
  W.fund = () => {
    const target = Number(s.emergencyFundTarget) || 0;
    if (!target) return null;
    const bal = F.savingsBalance(state);
    return h('section', { class: 'card glass' }, h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'קרן ביטחון'), h('span', { class: 'small muted' }, money(bal), ' / ', money(target))),
      h('div', { class: 'mt' }, progress(bal / target, 'green')), h('div', { class: 'tiny muted mt' }, 'לפי הפקדות שבוצעו בפועל, לא לפי תכנון'));
  };
  W.salaryTarget = () => {
    const sal = s.salary || {};
    if (!sal.netTarget || !sal.currentNet) return null;
    return h('section', { class: 'card glass' }, h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'יעד השכר (נטו)'), h('span', { class: 'small muted' }, money(sal.currentNet), ' / ', money(sal.netTarget))),
      h('div', { class: 'mt' }, progress(sal.currentNet / sal.netTarget, 'blue')),
      sal.netMin ? h('div', { class: 'tiny muted mt' }, `רף מינימלי: ${fmtMoney(sal.netMin)} · חסרים ${fmtMoney(Math.max(0, sal.netMin - sal.currentNet))}`) : null);
  };
  W.milestones = () => {
    const list = [];
    for (const g of state.goals) if (g.status === 'active') for (const m of g.milestones || []) if (!m.done && m.date) list.push({ ...m, goal: g.name });
    list.sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!list.length) return null;
    return h('a', { class: 'card glass', href: '#/goals', style: { display: 'block', textDecoration: 'none' } }, h('h2', null, 'אבני דרך קרובות'),
      h('div', { class: 'stack' }, list.slice(0, 4).map((m) => h('div', { class: 'between small' }, h('span', { class: 'ellipsis' }, m.title), h('span', { class: m.date < t ? 'neg' : 'muted' }, fmtDate(m.date))))));
  };
  W.tasks = () => {
    const list = upcomingItems(5).filter((it) => it.kind === 'task');
    if (!list.length) return null;
    return h('section', { class: 'card glass' }, h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'משימות קרובות'), h('a', { class: 'small muted', href: '#/tasks' }, 'הכול')),
      h('div', { class: 'list mt', style: { margin: '0 -18px -10px' } }, list.map((it) => taskRow(it, t))));
  };
  W.insight = () => {
    const recs = visibleInsights({ ...state, tasks: store.all('tasks'), career: store.all('career') }, t, store.all('decisions'));
    if (recs.length) return h('a', { class: 'card glass', href: '#/suggest', style: { display: 'block', textDecoration: 'none' } },
      h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'המלצה'), h('span', { class: 'tiny muted' }, recs.length > 1 ? `עוד ${recs.length - 1}` : '')),
      h('div', { class: 'title mt' }, recs[0].title), h('div', { class: 'small muted', style: { marginTop: '4px' } }, recs[0].finding));
    return legacyInsight();
  };
  const legacyInsight = () => {
    // Only when there is enough data; never invented.
    const rows = bs.rows.filter((r) => r.group === 'variable' && r.prevSpent > 0 && r.spent > 0);
    const elapsed = diffDays(bs.cycle.start, t) + 1;
    if (elapsed < 10 || !rows.length) return null;
    const ranked = rows.map((r) => ({ ...r, pace: r.forecastEnd ?? r.spent, delta: (r.forecastEnd ?? r.spent) - r.prevSpent })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const r = ranked[0];
    if (Math.abs(r.delta) < 50) return null;
    return h('section', { class: 'card glass' }, h('h2', null, 'תובנה'),
      h('div', null, `בקצב הנוכחי, ההוצאה על ${r.name} צפויה להגיע לכ־${fmtMoney(r.pace)} עד סוף המחזור, ${r.delta > 0 ? 'יותר' : 'פחות'} מהחודש הקודם (${fmtMoney(r.prevSpent)}).`),
      h('div', { class: 'tiny muted mt' }, `מבוסס על ${elapsed} ימים במחזור הנוכחי. זו הקצנה של הקצב, לא ודאות.`));
  };

  const head = h('header', { class: 'topbar' },
    h('div', null, h('h1', null, `${hello()}${s.profileName ? ', ' + s.profileName : ''}`), h('div', { class: 'sub' }, new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }))),
    syncBadge());

  if (empty) {
    return h('div', null, head, h('section', { class: 'card glass' },
      h('h2', null, 'מתחילים'),
      h('p', { style: { marginTop: 0 } }, 'המערכת ריקה. אפשר לטעון נתוני ניסיון כדי לבדוק אותה, או לייבא את קובץ נתוני הפתיחה האישי.'),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn', href: '#/settings/data' }, 'נתוני ניסיון / ייבוא נתוני פתיחה'))));
  }
  const wl = [...(s.homeWidgets || [])];
  for (const id of Object.keys(HOME_WIDGETS)) if (!wl.some((w) => w.id === id)) wl.push({ id, visible: true }); // new widgets appear by default
  const widgets = wl.filter((w) => w.visible && W[w.id]).map((w) => W[w.id]()).filter(Boolean);
  return h('div', null, head, widgets,
    h('div', { class: 'center mt' }, h('a', { class: 'small muted', href: '#/settings/home' }, 'התאמת מסך הבית')));
}
export { HOME_WIDGETS };

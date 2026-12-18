// Home: "מה קורה היום?" - Botanical Editorial v3 (stage 1 of the v3 brief).
// One open financial area with the home plant, one dominant action (purchase check), two quiet
// actions, then what is on the agenda. Every number comes from the existing engine (F.*);
// nothing here computes money on its own. Sections below the fold follow settings.homeWidgets.
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { diffDays, addDays, isoOfInstant } from '../core/dates.js';
import { h, icon, fmtMoney, fmtDate, barsChart, plant, isPrivate } from '../ui.js';
import { S, today } from './common.js';
import { updateBalance } from './finance.js';
import { openExplain, srcTag } from './explain.js';
import * as P from '../core/plan.js';
import { cycleName, approve } from './plan.js';
import { quickAdd } from './quickadd.js';
import { HOME_WIDGETS } from '../core/model.js';
import { upcomingItems, taskRow, allItems } from './tasks.js';
import { visibleInsights } from '../core/insights.js';

const M = (v) => h('span', { class: 'money' }, fmtMoney(v));
const dateLong = () => new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });

// The visible/ordered list the user set in Settings > Home screen (kept since 1.2).
function widgetPrefs(state) {
  const list = (state.settings.homeWidgets || []).filter((w) => HOME_WIDGETS[w.id]);
  const vis = (id) => { const w = list.find((x) => x.id === id); return w ? w.visible !== false : true; };
  const order = (id) => { const i = list.findIndex((x) => x.id === id); return i < 0 ? 99 : i; };
  return { vis, order };
}

// ---------- Financial area ----------
function finance(state, t, pref) {
  const f = F.freeUntilSalary(state, t, { scenario: 'realistic' });
  if (f.status !== 'ok') return emptyFinance(state, f.status);
  const tz = state.settings.timezone;
  const eb = F.estimatedBalance(state, t);
  const plan = P.buildPlan(state, t);
  const cap = P.spendingCapacity(state, t, plan);
  if (cap.status === 'missing') return emptyFinance(state, 'nobudget', cap.missing);
  const balTag = eb && eb.movementsSince ? 'calc' : 'bank';
  const ok = cap.status === 'ok';
  const amountText = ok ? fmtMoney(cap.amount) : '';
  const head = ok
    ? h('div', { class: `amount money${amountText.length > 8 ? ' long' : ''}${amountText.length > 10 ? ' xlong' : ''}` }, h('bdi', null, amountText))
    : cap.status === 'estimate'
      ? h('div', { class: 'fin-missing' }, 'אומדן בלבד, עד אישור תוכנית: ', M(cap.estimate))
      : h('div', { class: 'fin-missing' }, 'עדיין אין אומדן אמין.');
  const top = h('div', { class: 'fin-top' },
    h('div', { class: 'fin-text' },
      h('div', { class: 'fin-label' }, 'אפשר להוציא עד המשכורת'),
      h('div', { class: 'fin-meta2', style: { marginTop: 0 } }, 'להוצאות גמישות, אחרי צרכים וחיובים ידועים'),
      head,
      h('div', { class: 'fin-meta' }, h('span', { class: 'nw' }, `משכורת ב-${fmtDate(f.salaryDate)}`), h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), h('span', { class: 'nw' }, `עוד ${f.days} ימים`)),
      h('div', { class: 'fin-meta2' }, srcTag(ok && cap.approved ? 'calc' : 'estimate'), cap.status === 'estimate' ? h('span', null, ' התוכנית עוד לא אושרה. ', plan.status === 'ok' ? h('button', { class: 'link', type: 'button', onclick: () => approve(plan, undefined, { stay: true }) }, 'לאשר את התוכנית המומלצת') : null, plan.status === 'ok' ? ' · ' : null, h('a', { class: 'link', href: '#/fin/budget' }, 'פירוט')) : null)),
    h('div', { class: 'fin-plant' }, plant('home', { motion: 'enter' })));
  const notes = [];
  if (!ok) for (const bl of cap.blockers) notes.push(h('p', { class: 'fin-note warn-line' }, `${bl.text}. `, h('a', { class: 'link', href: bl.code === 'stale' || bl.code === 'card' ? '#/fin/import' : '#/fin/tx?filter=review' }, bl.action)));
  if (ok) {
    const by = cap.binding?.kind;
    if (by === 'floor') notes.push(h('p', { class: 'fin-note' }, 'בתקציב הגמיש נשארו ', M(cap.budgetLeft), ', אבל כרגע מתאפשרים ', M(cap.amount), `: ב-${fmtDate(cap.binding.date)} העו״ש מגיע למסגרת הבנק.`));
    else if (by === 'target') notes.push(h('p', { class: 'fin-note' }, 'בתקציב הגמיש נשארו ', M(cap.budgetLeft), ', אבל כדי לעמוד ביעד סוף המחזור (', M(cap.targetEcon), ' יתרה כלכלית) מתאפשרים ', M(cap.amount), '.'));
    else notes.push(h('p', { class: 'fin-note' }, 'מה שנשאר בתקציב הגמיש. החיובים והצרכים החיוניים עד המשכורת כבר מכוסים.'));
  }
  if (cap.gap > 0) notes.push(h('p', { class: 'fin-note warn-line' }, 'החיובים והצרכים החיוניים עד המשכורת לא מכוסים: חסרים ', M(cap.gap), cap.binding?.date ? ` עד ${fmtDate(cap.binding.date)}` : '', '. ', h('a', { class: 'link', href: '#/fin/budget' }, 'מה אפשר לעשות')));
  if (cap.usesOverdraft != null) notes.push(h('p', { class: 'fin-note' }, `הוצאת כל ${ok ? 'הסכום' : 'האומדן'} תוריד את העו״ש למינוס, עד `, M(cap.usesOverdraft), cap.usesOverdraftDate ? ` ב-${fmtDate(cap.usesOverdraftDate)}` : '', '. מסגרת הבנק עצמה לא נספרת ככסף.'));
  for (const n of cap.notes || []) notes.push(h('p', { class: 'fin-note' }, `${n.text}. `, h('a', { class: 'link', href: '#/fin/import' }, 'ייבוא קובץ עדכני')));
  if (cap.sensitivity) notes.push(h('p', { class: 'fin-note' }, srcTag('forecast'), ` יעד סוף המחזור חל אחרי המשכורת, ולכן החישוב נשען עליה. בלי המשכורת: `, M(cap.sensitivity.withoutIncome), '.'));
  // A separate scenario, never added to the number above.
  notes.push(h('p', { class: 'fin-note' }, srcTag('forecast'), ' אם אמשיך בהרגלים: הוצאות צפויות ', M(-f.estimate), ', ונקודת השפל ', M(f.free), ` ב-${fmtDate(f.lowDate)}.`));
  const cell = (k, v, id, tag, sub) => (pref.vis(id) ? h('div', { class: 'cell' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, M(v)), sub ? h('div', { class: 'fin-meta2' }, sub) : null, srcTag(tag)) : null);
  const target = cap.targetEcon != null ? cap.targetEcon : null;
  const formula = h('div', { class: 'formula f6', role: 'group', 'aria-label': 'נתונים משניים' },
    cell('יש עכשיו בעו״ש', f.balance, 'balance', balTag, F.anchorLabel(eb.anchor, tz).replace(/^מהבנק, /, '')),
    cell('חיובים שטרם ירדו', f.known, 'projected', 'known'),
    cell('צרכים חיוניים עד המשכורת', cap.essentialsTotal != null ? -cap.essentialsTotal : 0, 'projected', 'forecast'),
    target != null ? cell('יעד סוף המחזור', target, 'projected', 'calc', 'יתרה כלכלית') : null,
    plan.status === 'ok' ? progressCell(plan) : null);
  const source = h('p', { class: 'fin-note' }, `היתרה ${F.anchorLabel(eb.anchor, tz)}`, eb && eb.movementsSince ? (eb.movementsSince === 1 ? ', ועוד תנועה אחת שנרשמה מאז' : `, ועוד ${eb.movementsSince} תנועות שנרשמו מאז`) : '', '. ',
    h('button', { class: 'link', type: 'button', onclick: () => openExplain() }, 'איך זה חושב?'));
  notes.push(source);
  return h('section', { class: `fin${ok && cap.amount <= 0 ? ' negative' : ''}`, 'aria-label': 'אפשר להוציא עד המשכורת' },
    h('a', { class: 'fin-link', href: '#/fin', 'aria-label': isPrivate() || !ok ? 'למסך הכסף' : `אפשר להוציא עד המשכורת: ${amountText}. למסך הכסף` }), top, formula, notes);
}
function progressCell(plan) {
  const txt = plan.exit?.already ? 'לא במינוס' : plan.exit?.insufficient ? 'טרם ניתן לאמוד' : plan.exit?.range ? (!plan.exit.range[1] ? `לא לפני ${cycleName(plan.exit.range[0])}` : plan.exit.range[0] === plan.exit.range[1] ? cycleName(plan.exit.range[0]) : `${cycleName(plan.exit.range[0])} עד ${cycleName(plan.exit.range[1])}`) : plan.exit ? `בסוף ${cycleName(plan.exit.key)}` : plan.gap > 0 ? 'חסרה הכנסה' : 'טרם ניתן לאמוד';
  // "How much will I put aside?" - the plan's surplus per cycle, and what it goes to.
  if (plan.surplus > 0) return h('div', { class: 'cell' }, h('div', { class: 'k' }, 'צפוי להשאיר בצד במחזור'), h('div', { class: 'v' }, M(plan.surplus)),
    h('div', { class: 'fin-meta2' }, plan.inOverdraft ? `לצמצום המינוס ולהוצאות לא סדירות. יציאה מהמינוס: ${txt}` : 'לחיסכון, למטרות ולהוצאות לא סדירות'), srcTag('forecast'));
  return h('div', { class: 'cell' }, h('div', { class: 'k' }, 'צפוי להשאיר בצד במחזור'), h('div', { class: 'v vtext' }, 'אין עודף צפוי'),
    plan.gap > 0 ? h('div', { class: 'fin-meta2' }, 'חסרים כ-', h('span', { class: 'money' }, h('bdi', null, fmtMoney(plan.gap))), ' בכל מחזור') : null, srcTag('forecast'));
}

// No balance or no salary date: say what is missing, never show 0 instead.
function emptyFinance(state, status, missing = null) {
  const hasBalance = (state.anchors || []).length > 0;
  const hasSalary = (state.recurring || []).some((r) => r.active && r.isSalary);
  const hasTx = (state.transactions || []).length > 0;
  const step = (n, done, label, action) => h(typeof action === 'string' ? 'a' : 'button', { class: `step${done ? ' done' : ''}`, type: typeof action === 'string' ? null : 'button', href: typeof action === 'string' ? action : null, onclick: typeof action === 'function' ? action : null },
    h('span', { class: 'n num', 'aria-hidden': 'true' }, done ? '✓' : String(n)), h('span', { class: 'grow' }, label, done ? h('span', { class: 'sr-only' }, ' (בוצע)') : null), icon('chevron', 16));
  return h('section', { class: 'fin empty', 'aria-label': 'אין עדיין מספיק נתונים' },
    h('div', { class: 'fin-top' },
      h('div', { class: 'fin-text' },
        h('div', { class: 'fin-label' }, 'אפשר להוציא עד המשכורת'),
        h('div', { class: 'fin-missing' }, 'אין עדיין מספיק נתונים לחישוב.'),
        h('div', { class: 'fin-meta2' }, missing ? `חסר: ${missing.join(', ')}.` : status === 'nosalary' ? 'חסר מועד משכורת.' : 'חסרה יתרה עדכנית.')),
      h('div', { class: 'fin-plant' }, plant('home', { motion: 'enter' }))),
    h('div', { class: 'steps' },
      step(1, hasBalance, 'עדכון יתרת העו״ש', () => updateBalance()),
      step(2, hasSalary, 'מועד וסכום המשכורת', '#/fin/commit'),
      step(3, hasTx, 'ייבוא עסקאות מהבנק או מהאשראי', '#/fin/import')));
}

// ---------- Actions: one dominant, two quiet ----------
const purchaseMark = () => {
  const s = (tag, a) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) el.setAttribute(k, a[k]); return el; };
  const svg = s('svg', { viewBox: '0 0 120 90', width: '120', height: '90', 'aria-hidden': 'true', focusable: 'false', class: 'pmark' });
  svg.append(
    s('path', { d: 'M38 10 A26 26 0 0 0 38 62 Z', fill: '#fff' }),
    s('circle', { cx: '38', cy: '36', r: '26', fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': '1.2' }),
    s('path', { d: 'M74 26 A26 26 0 0 1 74 78 Z', fill: '#fff' }),
    s('circle', { cx: '74', cy: '52', r: '26', fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': '1.2' }),
    s('line', { x1: '12', y1: '80', x2: '100', y2: '8', stroke: 'rgba(255,255,255,.85)', 'stroke-width': '1.4' }));
  return svg;
};
function actions() {
  return h('div', { class: 'home-actions' },
    h('a', { class: 'purchase p30-action', href: '#/fin/afford' },
      h('span', { class: 'ptext' }, h('span', { class: 'pt' }, 'בדיקת רכישה'), h('span', { class: 'ps' }, 'מה יקרה אם אקנה?'), h('span', { class: 'pa', 'aria-hidden': 'true' }, icon('arrowDownLeft', 22))),
      purchaseMark()),
    h('div', { class: 'quiet' },
      h('button', { class: 'qa p30-action', type: 'button', onclick: () => quickAdd() }, icon('plus', 22), 'הוספת הוצאה'),
      h('a', { class: 'qa p30-action', href: '#/fin/import' }, icon('download', 22), 'ייבוא עסקאות')));
}

// ---------- Below the fold ----------
function attention(state, t) {
  const al = F.alerts(state, t);
  const order = { danger: 0, warn: 1, info: 2, ok: 3 };
  const items = al.filter((a) => a.type !== 'backup' || al.length < 3).sort((a, b) => order[a.level] - order[b.level]).slice(0, 3);
  const review = state.transactions.filter((x) => x.needsReview).length;
  if (!items.length && !review) return null;
  const lvl = { danger: ['red', 'דחוף'], warn: ['amber', 'לשים לב'], info: ['blue', 'מידע'] };
  return h('section', { class: 'hsec', 'aria-labelledby': 'h-att' }, h('h2', { class: 'hsec-title', id: 'h-att' }, 'דורש תשומת לב'),
    h('div', { class: 'rows' },
      items.map((a) => { const [c, word] = lvl[a.level] || lvl.info; return h('a', { class: 'hrow', href: a.to }, h('span', { class: `dot-i ${c}`, 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, word + ': '), h('span', { class: 'grow' }, a.text), icon('chevron', 16)); }),
      review ? h('a', { class: 'hrow', href: '#/fin/tx?filter=review' }, h('span', { class: 'dot-i', 'aria-hidden': 'true' }), h('span', { class: 'grow' }, `${review} עסקאות מחכות לסיווג`), icon('chevron', 16)) : null));
}

function agenda(t) {
  const items = allItems();
  const weekAgo = Date.now() - 7 * 86400000;
  const postponed = items.filter((it) => it.kind === 'task' && !it.done && (it.ref.postponements || []).some((p) => (p.at || 0) >= weekAgo)).length;
  const overdue = items.filter((it) => !it.done && !it.cancelled && it.date && it.date < t).length;
  const dated = upcomingItems(3);
  const loose = dated.length >= 3 ? [] : items.filter((it) => it.kind === 'task' && !it.done && !it.cancelled && !it.date).sort((a, b) => a.priority - b.priority).slice(0, 3 - dated.length);
  const overload = postponed >= 3 || overdue >= 3;
  return h('section', { class: 'hsec', 'aria-labelledby': 'h-agenda' },
    h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title', id: 'h-agenda' }, 'על הפרק'), h('a', { class: 'link', href: '#/tasks' }, 'לכל המשימות')),
    overload ? h('div', { class: 'hnote' },
      h('div', null, postponed >= 3 ? `נדחו ${postponed} משימות השבוע. לצמצם את המיקוד?` : `${overdue} משימות באיחור. לצמצם את המיקוד?`),
      h('a', { class: 'link', href: '#/tasks?view=overdue' }, 'לעבור על המשימות')) : null,
    dated.length || loose.length
      ? h('div', { class: 'rows tasks-rows' }, dated.map((it) => taskRow(it, t)), loose.map((it) => taskRow(it, t)))
      : h('p', { class: 'fin-meta2' }, 'אין משימות להיום.'));
}

function focusGoal(state, t, desktop) {
  const g = state.goals.filter((x) => x.status === 'active').sort((a, b) => (a.priority || 99) - (b.priority || 99))[0];
  if (!g) return null;
  const m = F.goalMetric(g, state, t);
  const money = g.unit === 'money' || ['emergency_fund', 'net_salary', 'gross_salary', 'overdraft'].includes(g.metricSource);
  const fmtV = (v) => (v == null ? '-' : money ? fmtMoney(v) : String(v));
  const ms = g.milestones || [];
  const next = ms.filter((x) => !x.done).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1))[0];
  return h('section', { class: 'hsec goal', 'aria-labelledby': 'h-goal' },
    h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title', id: 'h-goal' }, 'מטרה במיקוד'), h('a', { class: 'link', href: '#/goals' }, 'לכל המטרות')),
    h('div', { class: 'goal-body' },
      h('div', { class: 'grow' },
        h('div', { class: 'goal-name' }, g.name),
        m.pct != null
          ? [h('div', { class: 'goal-val' }, h('span', { class: money ? 'money' : 'num' }, h('bdi', null, fmtV(m.current)))),
            h('div', { class: 'fin-meta2' }, 'מתוך ', h('span', { class: money ? 'money' : 'num' }, h('bdi', null, fmtV(m.target)))),
            h('div', { class: 'gbar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': isPrivate() ? 'התקדמות במטרה' : `התקדמות ${g.name}`, 'aria-valuenow': isPrivate() ? null : String(Math.round(m.pct * 100)) }, h('span', { style: { width: `${Math.round(m.pct * 100)}%` } }))]
          : h('div', { class: 'fin-meta2' }, g.metricSource === 'none' || !g.metricSource ? 'מטרה איכותית, נמדדת באבני הדרך' : 'אין עדיין ערך נוכחי או יעד מספרי'),
        next ? h('div', { class: 'goal-next' }, 'הצעד הבא: ', next.title || next.text || '', next.date ? ` · ${fmtDate(next.date)}` : '') : null),
      desktop ? h('div', { class: 'goal-plant' }, plant('goals', { motion: 'none' })) : null));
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
  return h('section', { class: 'hsec', 'aria-labelledby': 'h-road' }, h('h2', { class: 'hsec-title', id: 'h-road' }, 'הדרך שעברת'),
    h('div', { class: 'road' },
      h('div', { class: 'grow' }, h('p', { class: 'road-text' }, sentence), h('div', { class: 'fin-meta2' }, 'הוצאות גמישות לפי מחזור משכורת, מנתונים שנרשמו'),
        done ? h('div', { class: 'fin-meta2' }, `השבוע הושלמו ${done} משימות ואבני דרך.`) : null),
      barsChart(bars, { width: 170, height: 100, aria: 'הוצאות גמישות לפי מחזור' })));
}

function insight(state, t) {
  const all = visibleInsights({ ...state, tasks: store.all('tasks'), career: store.all('career') }, t, store.all('decisions'));
  // Home asks for attention only when something calls for action; information waits in the full list.
  const recs = all.filter((x) => x.urgency <= 1);
  if (!recs.length) return h('section', { class: 'hsec', 'aria-labelledby': 'h-ins' }, h('h2', { class: 'hsec-title', id: 'h-ins' }, 'מה כדאי לעשות'),
    h('p', { class: 'fin-note' }, 'אין כרגע משהו שדורש ממך פעולה.', all.length ? [' ', h('a', { class: 'link', href: '#/suggest' }, `${all.length === 1 ? 'תובנה אחת' : `${all.length} תובנות`} למי שרוצה להעמיק`)] : null));
  // One primary recommendation and up to two secondary ones (spec 4.3 / 7.2).
  const [first, ...rest] = recs.slice(0, 3);
  return h('section', { class: 'hsec', 'aria-labelledby': 'h-ins' }, h('h2', { class: 'hsec-title', id: 'h-ins' }, 'מה כדאי לעשות'),
    h('a', { class: 'hrow insight primary', href: '#/suggest' }, h('span', { class: 'grow' }, h('span', { class: 'ins-t pv' }, first.title),
      h('span', { class: 'fin-meta2 pv' }, first.action?.label || 'להמלצה המלאה')), icon('chevron', 16)),
    rest.map((x) => h('a', { class: 'hrow insight', href: '#/suggest' }, h('span', { class: 'grow' }, h('span', { class: 'fin-meta pv' }, x.title)), icon('chevron', 16))));
}

export function renderHome() {
  const state = S();
  const t = today();
  const pref = widgetPrefs(state);
  const head = h('header', { class: 'home-head' }, h('div', { class: 'kicker' }, dateLong()), h('h1', null, 'מה קורה היום?'));
  const isEmpty = !state.categories.length && !state.anchors.length && !state.transactions.length;
  if (isEmpty) {
    return h('div', { class: 'home' }, head, emptyFinance(state, 'nobalance'),
      h('p', { class: 'fin-note' }, 'רוצה לראות איך זה נראה עם נתונים? ', h('a', { class: 'link', href: '#/settings/data' }, 'נתוני ניסיון או נתוני פתיחה')));
  }
  const wide = matchMedia('(min-width: 960px)').matches;
  // Lower sections in the user's order; a hidden widget is not shown.
  const lower = [['attention', () => attention(state, t)], ['tasks', () => agenda(t)], ['goals', () => focusGoal(state, t, wide)], ['insight', () => insight(state, t)]]
    .filter(([id]) => pref.vis(id)).sort((a, b) => pref.order(a[0]) - pref.order(b[0])).map(([, fn]) => fn()).filter(Boolean);
  const roadEl = road(state, t);
  const reviewEl = h('section', { class: 'hsec' }, h('a', { class: 'review-link', href: '#/review' },
    h('span', { class: 'grow' }, h('span', { class: 'hsec-title' }, 'הסיכום השבועי'), h('span', { class: 'fin-meta2', style: { display: 'block' } }, 'מה הושלם, מה דורש תשומת לב ומה הלאה')), icon('chevron', 18)));
  const fin = finance(state, t, pref);
  queueMicrotask(() => fitHero());
  if (wide) {
    return h('div', { class: 'home wide' }, head,
      h('div', { class: 'home-top' }, fin, actions()),
      h('div', { class: 'home-lower' }, lower, roadEl, reviewEl));
  }
  return h('div', { class: 'home' }, head, fin, actions(), lower, roadEl, reviewEl);
}

// Keeps the amount, the ₪ sign and the plant from overlapping: shrink the plant to 72px,
// then hide only the plant, then step the amount down. Runs after layout and on resize.
export function fitHero() {
  const top = document.querySelector('.fin .fin-top');
  const amt = top?.querySelector('.amount');
  if (!top || !top.isConnected) return;
  // In privacy mode the amount is a fixed skeleton bar: nothing to fit, keep the figure.
  if (document.body.classList.contains('privacy')) { top.classList.remove('plant-small', 'plant-off'); if (amt) amt.style.fontSize = ''; return; }
  top.classList.remove('plant-small', 'plant-off');
  if (amt) amt.style.fontSize = '';
  // Measures the figure's box, not the figure: its idle sway must not count as an overlap.
  const box = top.querySelector('.fin-plant');
  const over = () => {
    if (amt && amt.scrollWidth > amt.clientWidth + 1) return true;
    if (!box || getComputedStyle(box).display === 'none' || !amt) return false;
    const a = amt.querySelector('bdi')?.getBoundingClientRect() || amt.getBoundingClientRect();
    return a.left < box.getBoundingClientRect().right + 24;
  };
  if (over()) top.classList.add('plant-small');
  if (over()) top.classList.add('plant-off');
  let guard = 0;
  while (amt && over() && guard++ < 20) amt.style.fontSize = `${Math.max(28, parseFloat(getComputedStyle(amt).fontSize) - 4)}px`;
}
let fitBound = false;
if (!fitBound && typeof window !== 'undefined') { fitBound = true; window.addEventListener('resize', () => requestAnimationFrame(fitHero)); }
export { HOME_WIDGETS };

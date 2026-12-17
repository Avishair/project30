// Tasks connected to goals. Goal milestones with dates appear here too (one list, one place to tick).
import * as store from '../data/store.js';
import { addDays, diffDays } from '../core/dates.js';
import { cycleOf } from '../core/finance.js';
import { saveFile } from '../data/backup.js';
import { h, topbar, field, input, select, seg, openSheet, toast, empty, icon, fmtDate, confirmDialog } from '../ui.js';
import { today } from './common.js';
import { uid } from '../core/model.js';

const PRI = { 1: 'גבוהה', 2: 'רגילה', 3: 'נמוכה' };
const VIEWS = [['today', 'היום'], ['week', 'השבוע'], ['month', 'החודש'], ['quarter', 'הרבעון'], ['overdue', 'באיחור'], ['goal', 'לפי מטרה'], ['all', 'הכול'], ['done', 'הושלמו']];
let view = 'today';

export function tabs(active) {
  return h('div', { class: 'mb' }, seg([['goals', 'מטרות'], ['tasks', 'משימות'], ['career', 'קריירה'], ['suggest', 'המלצות'], ['doc', 'מסמך המטרות']], active, (v) => {
    location.hash = { goals: '#/goals', tasks: '#/tasks', career: '#/career', suggest: '#/suggest', doc: '#/goals/doc' }[v];
  }));
}

// Unified items: real tasks + dated/undated milestones of active goals.
export function allItems() {
  const goals = store.all('goals');
  const gName = Object.fromEntries(goals.map((g) => [g.id, g.name]));
  const items = store.all('tasks').map((t) => ({ kind: 'task', id: t.id, title: t.title, date: t.dueDate || null, done: t.status === 'done', cancelled: t.status === 'cancelled', priority: t.priority || 2, goalId: t.goalId || null, goalName: gName[t.goalId] || '', subtasks: t.subtasks || [], ref: t }));
  for (const g of goals) {
    if (g.status === 'archived') continue;
    for (const m of g.milestones || []) items.push({ kind: 'milestone', id: `${g.id}/${m.id}`, title: m.title, date: m.date || null, done: !!m.done, priority: Math.min(3, Math.max(1, Math.ceil((g.priority || 2) / 2))), goalId: g.id, goalName: g.name, ref: m, goal: g });
  }
  return items;
}

function quarterRange(t) {
  const y = +t.slice(0, 4), q = Math.floor((+t.slice(5, 7) - 1) / 3);
  const start = `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`;
  const endM = q * 3 + 3;
  return { start, end: addDays(endM === 12 ? `${y + 1}-01-01` : `${y}-${String(endM + 1).padStart(2, '0')}-01`, -1) };
}

function inView(it, v, t) {
  if (v === 'done') return it.done;
  if (it.done || it.cancelled) return false;
  if (v === 'all' || v === 'goal') return true;
  if (v === 'overdue') return it.date && it.date < t;
  if (!it.date) return false;
  if (v === 'today') return it.date <= t;
  if (v === 'week') return it.date <= addDays(t, 6);
  if (v === 'month') return it.date <= addDays(t, 30);
  if (v === 'quarter') return it.date <= quarterRange(t).end;
  return true;
}

export async function toggleItem(it, done) {
  if (it.kind === 'task') {
    await store.put('tasks', { ...it.ref, status: done ? 'done' : 'open', completedAt: done ? Date.now() : null }, { logText: `${done ? 'הושלמה' : 'נפתחה מחדש'} משימה: ${it.title}` });
  } else {
    const g = store.get('goals', it.goalId);
    const milestones = (g.milestones || []).map((m) => (m.id === it.ref.id ? { ...m, done, doneAt: done ? Date.now() : null } : m));
    await store.put('goals', { ...g, milestones, history: [...(g.history || []), { at: Date.now(), text: `${done ? 'הושלם' : 'בוטל סימון'}: ${it.title}` }].slice(-200) }, { logText: `${done ? 'הושלמה' : 'נפתחה'} אבן דרך: ${it.title}` });
  }
  if (done) toast('סומן כבוצע', { action: 'ביטול', onAction: () => toggleItem(it, false) });
}

function row(it, t) {
  const late = it.date && it.date < t && !it.done;
  const subs = it.subtasks?.length ? ` · ${it.subtasks.filter((s) => s.done).length}/${it.subtasks.length}` : '';
  return h('div', { class: 'row', style: { alignItems: 'flex-start' } },
    h('input', { type: 'checkbox', checked: it.done, 'aria-label': 'בוצע', style: { width: '22px', height: '22px', marginTop: '2px' }, onchange: (e) => toggleItem(it, e.target.checked) }),
    h('button', { class: 'grow', style: { background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer', minWidth: 0 }, onclick: () => (it.kind === 'task' ? taskSheet(it.ref) : milestoneSheet(it)) },
      h('div', { class: `title ${it.done ? 'muted' : ''}`, style: { textDecoration: it.done ? 'line-through' : 'none' } }, it.title),
      h('div', { class: 'meta' }, [it.date ? (late ? `באיחור · ${fmtDate(it.date)}` : fmtDate(it.date, { year: true })) : 'ללא תאריך', it.goalName, it.kind === 'milestone' ? 'אבן דרך' : null, it.priority === 1 ? 'עדיפות גבוהה' : null].filter(Boolean).join(' · ') + subs)),
    late ? h('span', { class: 'pill red' }, 'באיחור') : it.priority === 1 ? h('span', { class: 'pill amber' }, '!') : null);
}

export function renderTasks(params) {
  if (params.view) view = params.view;
  const t = today();
  const items = allItems();
  const list = items.filter((it) => inView(it, view, t)).sort((a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : a.priority - b.priority);
  const overdue = items.filter((it) => inView(it, 'overdue', t)).length;
  let body;
  if (!list.length) body = empty(view === 'today' ? 'אין משימות להיום. אפשר לראות את השבוע או להוסיף משימה.' : 'אין משימות בתצוגה הזו.');
  else if (view === 'goal') {
    const groups = {};
    for (const it of list) (groups[it.goalName || 'ללא מטרה'] ||= []).push(it);
    body = Object.entries(groups).map(([g, arr]) => [h('div', { class: 'section-title' }, `${g} (${arr.length})`), h('div', { class: 'card glass list', style: { padding: 0 } }, arr.map((it) => row(it, t)))]);
  } else body = h('div', { class: 'card glass list', style: { padding: 0 } }, list.map((it) => row(it, t)));
  return h('div', null,
    topbar('משימות', { sub: overdue ? `${overdue} באיחור` : 'משימות ואבני דרך במקום אחד', actions: [h('button', { class: 'btn small', onclick: () => taskSheet(null) }, 'משימה חדשה')] }),
    tabs('tasks'),
    h('div', { class: 'mb' }, seg(VIEWS, view, (v) => { view = v; location.hash = `#/tasks?view=${v}`; })),
    body,
    h('div', { class: 'btn-row mt' },
      h('a', { class: 'btn secondary', href: '#/settings/priorities' }, 'שלוש העדיפויות'),
      h('button', { class: 'btn secondary', onclick: () => exportIcs() }, icon('calendar', 18), 'ייצוא ללוח השנה')),
    h('p', { class: 'tiny muted mt' }, 'אבני הדרך של המטרות מופיעות כאן אוטומטית. סימון כאן מעדכן גם את המטרה.'));
}

export function taskSheet(t0, preset = {}) {
  const goals = store.all('goals').filter((g) => g.status !== 'archived');
  const tk = t0 ? JSON.parse(JSON.stringify(t0)) : { title: '', description: '', goalId: preset.goalId || null, dueDate: preset.dueDate || null, priority: 2, status: 'open', subtasks: [], notes: '', postponements: [] };
  openSheet(t0 ? 'עריכת משימה' : 'משימה חדשה', (api) => {
    const title = input({ value: tk.title, placeholder: 'מה צריך לעשות?', autofocus: true });
    const desc = h('textarea', { class: 'input', rows: 2 }, tk.description || '');
    const goal = select([['', 'ללא מטרה'], ...goals.map((g) => [g.id, g.name])], tk.goalId);
    const due = input({ type: 'date', value: tk.dueDate || '' });
    let priority = tk.priority || 2;
    const status = select([['open', 'פתוחה'], ['done', 'הושלמה'], ['cancelled', 'בוטלה']], tk.status);
    const notes = h('textarea', { class: 'input', rows: 2 }, tk.notes || '');
    const subBox = h('div');
    const drawSubs = () => subBox.replaceChildren(...(tk.subtasks || []).map((s, i) => {
      const ti = input({ value: s.title }); ti.addEventListener('input', () => { s.title = ti.value; });
      return h('div', { class: 'flex', style: { marginBottom: '8px' } }, h('input', { type: 'checkbox', checked: !!s.done, style: { width: '22px', height: '22px' }, onchange: (e) => { s.done = e.target.checked; } }), ti,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרה', onclick: () => { tk.subtasks.splice(i, 1); drawSubs(); } }, icon('close', 16)));
    }), h('button', { class: 'btn small secondary', type: 'button', onclick: () => { tk.subtasks.push({ id: uid('st'), title: '', done: false }); drawSubs(); } }, 'הוספת תת־משימה'));
    drawSubs();
    const save = async (extra = {}) => {
      if (!title.value.trim()) return toast('נא לכתוב מה המשימה');
      const newDue = due.value || null;
      const out = { ...tk, ...extra, title: title.value.trim(), description: desc.value, goalId: goal.value || null, dueDate: newDue, priority, status: extra.status || status.value, notes: notes.value, subtasks: tk.subtasks.filter((s) => s.title.trim()) };
      if (out.status === 'done' && !out.completedAt) out.completedAt = Date.now();
      if (out.status !== 'done') out.completedAt = null;
      await store.put('tasks', out, { logText: `${t0 ? 'עודכנה' : 'נוספה'} משימה: ${out.title}` });
      api.close();
    };
    return h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
      field('משימה', title), field('תיאור', desc),
      h('div', { class: 'grid2' }, field('מטרה', goal), field('תאריך יעד', due)),
      h('div', { class: 'field' }, h('span', null, 'עדיפות'), seg(Object.entries(PRI).map(([k, v]) => [Number(k), v]), priority, (v) => { priority = v; })),
      h('div', { class: 'section-title', style: { margin: '6px 4px 8px' } }, 'תתי־משימות'), subBox,
      field('הערות', notes), t0 ? field('סטטוס', status) : null,
      t0?.postponements?.length ? h('details', { class: 'more' }, h('summary', null, `נדחתה ${t0.postponements.length} פעמים`), t0.postponements.map((p) => h('div', { class: 'tiny muted' }, `${fmtDate(p.from)} → ${fmtDate(p.to)}${p.reason ? ' · ' + p.reason : ''}`))) : null,
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        t0 ? h('button', { class: 'btn secondary', type: 'button', onclick: () => { api.close(); postponeSheet(store.get('tasks', t0.id)); } }, 'דחייה') : null,
        t0 ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { api.close(); await store.trash('tasks', t0.id); toast('הועבר לסל', { action: 'ביטול', onAction: () => store.untrash('tasks', t0.id) }); } }, 'מחיקה') : null));
  });
}

function postponeSheet(tk) {
  openSheet('דחיית משימה', (api) => {
    const t = today();
    const to = input({ type: 'date', value: addDays(tk.dueDate && tk.dueDate > t ? tk.dueDate : t, 7) });
    const reason = input({ placeholder: 'למה? (אופציונלי — עוזר לזהות דפוסים)' });
    const quick = (n) => h('button', { type: 'button', class: 'chip', onclick: () => { to.value = addDays(t, n); } }, n === 1 ? 'מחר' : n === 7 ? 'בעוד שבוע' : `בעוד ${n} ימים`);
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const post = [...(tk.postponements || []), { at: Date.now(), from: tk.dueDate, to: to.value, reason: reason.value.trim() }];
      await store.put('tasks', { ...tk, dueDate: to.value, postponements: post }, { logText: `נדחתה משימה: ${tk.title}` });
      api.close(); toast(`נדחתה ל־${fmtDate(to.value)}`);
    } }, h('div', { class: 'chips mb' }, quick(1), quick(3), quick(7)), field('תאריך חדש', to), field('סיבה', reason), h('button', { class: 'btn block', type: 'submit' }, 'דחייה'));
  });
}

function milestoneSheet(it) {
  openSheet('אבן דרך', (api) => {
    const title = input({ value: it.title });
    const date = input({ type: 'date', value: it.date || '' });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const g = store.get('goals', it.goalId);
      const milestones = (g.milestones || []).map((m) => (m.id === it.ref.id ? { ...m, title: title.value.trim() || m.title, date: date.value || null } : m));
      const changed = (it.date || '') !== (date.value || '') ? ` (תאריך ${it.date || '—'} → ${date.value || '—'})` : '';
      await store.put('goals', { ...g, milestones, history: [...(g.history || []), { at: Date.now(), text: `עודכנה אבן דרך: ${title.value}${changed}` }].slice(-200) });
      api.close();
    } }, h('p', { class: 'small muted', style: { marginTop: 0 } }, `חלק מהמטרה "${it.goalName}"`), field('כותרת', title), field('תאריך', date),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'), h('a', { class: 'btn secondary', href: '#/goals', onclick: () => api.close() }, 'פתיחת המטרה')));
  });
}

// ---------- Calendar export (.ics), no external service ----------
function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
export function buildIcs(items) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PROJECT 30//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:PROJECT 30'];
  for (const it of items) {
    if (!it.date || it.done || it.cancelled) continue;
    const d = it.date.replace(/-/g, '');
    const next = addDays(it.date, 1).replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${it.id.replace(/[^\w-]/g, '-')}@project30`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${icsEscape(it.title)}`, `DESCRIPTION:${icsEscape([it.goalName && 'מטרה: ' + it.goalName, it.kind === 'milestone' ? 'אבן דרך' : 'משימה'].filter(Boolean).join(' · '))}`,
      'BEGIN:VALARM', 'TRIGGER:-PT15H', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(it.title)}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
async function exportIcs() {
  const items = allItems().filter((it) => it.date && !it.done && !it.cancelled);
  if (!items.length) return toast('אין משימות עם תאריך לייצוא');
  const ok = await confirmDialog({ title: 'ייצוא ללוח השנה', text: `${items.length} משימות ואבני דרך עם תאריך ייוצאו לקובץ ICS (כותרות בלבד, בלי סכומים). באייפון: פותחים את הקובץ ← "הוספת הכול". בכל ייצוא חוזר האירועים מתעדכנים לפי אותו מזהה.`, confirm: 'ייצוא' });
  if (!ok) return;
  await saveFile(`project30-tasks-${today()}.ics`, buildIcs(items), 'text/calendar');
}

// For the home screen widget
export function upcomingItems(n = 5) {
  const t = today();
  return allItems().filter((it) => !it.done && !it.cancelled && it.date && it.date <= addDays(t, 14)).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, n);
}
export { row as taskRow };

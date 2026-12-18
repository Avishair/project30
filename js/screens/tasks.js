// Tasks connected to goals. Goal milestones with dates appear here too (one list, one place to tick).
import * as store from '../data/store.js';
import { addDays, diffDays } from '../core/dates.js';
import { cycleOf } from '../core/finance.js';
import { saveFile } from '../data/backup.js';
import { h, topbar, field, input, select, seg, openSheet, toast, empty, icon, fmtDate, confirmDialog, plant } from '../ui.js';
import { today, goalTabs } from './common.js';
import { uid } from '../core/model.js';

const PRI = { 1: 'גבוהה', 2: 'רגילה', 3: 'נמוכה' };
const VIEWS = [['today', 'היום'], ['week', 'השבוע'], ['month', 'החודש'], ['quarter', 'הרבעון'], ['overdue', 'באיחור'], ['goal', 'לפי מטרה'], ['all', 'הכול'], ['done', 'הושלמו']];
let view = 'today';

export function tabs(active) { return goalTabs(active); }

// Items completed a moment ago stay in place for ~1.4s, so the check animation is seen to the end
// even though the save re-renders the list at once. Display only: the item is already saved as done.
const recent = new Map();
export function markRecent(key) { recent.set(key, Date.now()); setTimeout(() => { recent.delete(key); store.emit(); }, 1400); }
export const isRecent = (key) => Date.now() - (recent.get(key) || 0) < 1400;
export const sinceRecent = (key) => Date.now() - (recent.get(key) || Date.now());

// Unified items: real tasks + dated/undated milestones of active goals.
export function allItems() {
  const goals = store.all('goals');
  const gName = Object.fromEntries(goals.map((g) => [g.id, g.name]));
  const items = store.all('tasks').map((t) => ({ kind: 'task', id: t.id, title: t.title, date: t.dueDate || null, done: t.status === 'done', cancelled: t.status === 'cancelled', priority: t.priority || 2, goalId: t.goalId || null, goalName: gName[t.goalId] || '', subtasks: t.subtasks || [], ref: t }));
  for (const g of goals) {
    if (g.status === 'archived') continue;
    for (const m of g.milestones || []) items.push({ kind: 'milestone', id: `${g.id}/${m.id}`, title: m.title, date: m.date || null, done: !!m.done, priority: Math.min(3, Math.max(1, Math.ceil((g.priority || 2) / 2))), goalId: g.id, goalName: g.name, ref: m, goal: g });
  }
  for (const it of items) if (it.done && isRecent(it.id)) { it.done = false; it.completing = true; }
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
  if (done) markRecent(it.id); // before the save, whose re-render would otherwise drop the row at once
  if (it.kind === 'task') {
    await store.put('tasks', { ...it.ref, status: done ? 'done' : 'open', completedAt: done ? Date.now() : null }, { logText: `${done ? 'הושלמה' : 'נפתחה מחדש'} משימה: ${it.title}` });
  } else {
    const g = store.get('goals', it.goalId);
    const milestones = (g.milestones || []).map((m) => (m.id === it.ref.id ? { ...m, done, doneAt: done ? Date.now() : null } : m));
    await store.put('goals', { ...g, milestones, history: [...(g.history || []), { at: Date.now(), text: `${done ? 'הושלם' : 'בוטל סימון'}: ${it.title}` }].slice(-200) }, { logText: `${done ? 'הושלמה' : 'נפתחה'} אבן דרך: ${it.title}` });
  }
  if (done) toast(it.kind === 'milestone' ? 'אבן הדרך הושלמה' : 'המשימה הושלמה', { plant: 'success', detail: it.goalName ? h('span', { class: 'pv' }, it.goalName) : null, action: 'ביטול', onAction: () => toggleItem(it, false) });
}

// v3 row: a round check, the title, one quiet line of context. The check reacts at once;
// the success message comes only after the save has really happened.
const WD = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
function when(date, t) {
  if (!date) return 'ללא תאריך';
  const d = diffDays(t, date);
  if (d < 0) return `באיחור · ${fmtDate(date)}`;
  if (d === 0) return 'היום';
  if (d === 1) return 'מחר';
  if (d < 7) return `יום ${WD[new Date(`${date}T12:00:00`).getDay()]}`;
  return fmtDate(date, { year: diffDays(t, date) > 300 });
}
function row(it, t) {
  const late = it.date && it.date < t && !it.done;
  const subs = it.subtasks?.length ? `${it.subtasks.filter((s) => s.done).length}/${it.subtasks.length} תתי-משימות` : null;
  const el = h('div', { class: `trow${it.done ? ' done' : ''}${it.completing ? ' completing' : ''}${late && !it.completing ? ' late' : ''}`, style: it.completing ? `--el:${sinceRecent(it.id)}ms` : null });
  const check = h('button', { class: 'tcheck', type: 'button', role: 'checkbox', 'aria-checked': String(it.done || !!it.completing), 'aria-label': it.done ? 'בוצע. לחיצה תפתח מחדש' : 'סימון כבוצע',
    onclick: async () => {
      const done = !it.done;
      el.classList.toggle('completing', done); el.style.setProperty('--el', '0ms'); check.setAttribute('aria-checked', String(done));
      try { await toggleItem(it, done); } catch (e) { el.classList.remove('completing'); check.setAttribute('aria-checked', String(it.done)); toast(e.message); }
    } }, h('span', { class: 'tc-ring', 'aria-hidden': 'true' }, icon('check', 14)));
  el.append(check,
    h('button', { class: 'tbody', type: 'button', onclick: () => (it.kind === 'task' ? taskSheet(it.ref) : milestoneSheet(it)) },
      h('span', { class: 'ttitle pv' }, it.title),
      h('span', { class: 'tmeta' }, h('span', { class: late ? 'neg' : null }, when(it.date, t)),
        it.goalName ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), h('span', { class: 'pv' }, it.goalName)] : null,
        it.kind === 'milestone' ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), 'אבן דרך'] : null,
        subs ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), subs] : null)),
    it.priority === 1 && !it.done ? h('span', { class: 'tpri', title: 'עדיפות גבוהה' }, h('span', { class: 'sr-only' }, 'עדיפות גבוהה'), h('i', { 'aria-hidden': 'true' })) : null);
  return el;
}

const MAIN_VIEWS = [['today', 'היום'], ['week', 'השבוע'], ['all', 'כל המשימות']];
const MORE_VIEWS = [['month', 'החודש'], ['quarter', 'הרבעון'], ['overdue', 'באיחור'], ['goal', 'לפי מטרה'], ['done', 'הושלמו']];
export function renderTasks(params) {
  if (params.view) view = params.view;
  const t = today();
  const items = allItems();
  const sortFn = (a, b) => (a.date || '9999') < (b.date || '9999') ? -1 : (a.date || '9999') > (b.date || '9999') ? 1 : a.priority - b.priority;
  const list = items.filter((it) => inView(it, view, t)).sort(sortFn);
  const overdue = items.filter((it) => inView(it, 'overdue', t)).length;
  const go = (v) => { view = v; location.hash = `#/tasks?view=${v}`; };
  const pill = ([v, l]) => h('button', { type: 'button', class: 'pill-btn', role: 'radio', 'aria-checked': String(view === v), onclick: () => go(v) }, l);
  const more = select([['', 'עוד תצוגות…'], ...MORE_VIEWS], MORE_VIEWS.some(([v]) => v === view) ? view : '', { class: `pill-select${MORE_VIEWS.some(([v]) => v === view) ? ' on' : ''}`, 'aria-label': 'תצוגות נוספות' });
  more.addEventListener('change', () => more.value && go(more.value));
  const dateLine = new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  const head = h('header', { class: 'page-head task-head' },
    h('div', { class: 'ph-text' }, h('div', { class: 'kicker' }, dateLine), h('h1', null, 'משימות'),
      overdue ? h('div', { class: 'fin-meta2' }, h('a', { class: 'link', href: '#/tasks?view=overdue' }, `${overdue} באיחור`)) : null),
    h('div', { class: 'task-fig' }, plant('tasks', { motion: 'enter' })));
  const section = (title, arr, opts = {}) => h('section', { class: 'tsec' },
    h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, title), arr.length ? h('span', { class: 'fin-meta2' }, arr.length === 1 ? 'משימה אחת' : `${arr.length} משימות`) : null),
    arr.length ? h('div', { class: 'trows' }, arr.map((it) => row(it, t))) : h('p', { class: 'fin-note' }, opts.empty || 'אין כאן משימות.'));
  let sections;
  if (view === 'today') {
    const todayList = list;
    const rest = items.filter((it) => !it.done && !it.cancelled && it.date && it.date > t && it.date <= addDays(t, 6)).sort(sortFn);
    sections = [section('היום', todayList, { empty: 'אין משימות להיום.' }), rest.length ? section('המשך השבוע', rest) : null];
  } else if (view === 'goal') {
    const groups = {};
    for (const it of list) (groups[it.goalName || 'ללא מטרה'] ||= []).push(it);
    sections = Object.keys(groups).length ? Object.entries(groups).map(([g, arr]) => section(h('span', { class: 'pv' }, g), arr)) : [section('לפי מטרה', [])];
  } else {
    const label = [...MAIN_VIEWS, ...MORE_VIEWS].find(([v]) => v === view)?.[1] || 'משימות';
    sections = [section(label, list, { empty: 'אין משימות בתצוגה הזו.' })];
  }
  const wide = matchMedia('(min-width: 960px)').matches;
  return h('div', { class: `tasks-page${wide ? ' wide' : ''}` }, head,
    h('div', { class: 'pills view-pills', role: 'radiogroup', 'aria-label': 'תצוגה' }, MAIN_VIEWS.map(pill), more),
    h('div', { class: 'tsecs' }, sections),
    h('button', { class: 'add-row', type: 'button', onclick: () => taskSheet(null) }, h('span', null, 'הוספת משימה'), icon('plus', 24)),
    h('div', { class: 'quiet-links' },
      h('a', { class: 'link', href: '#/settings/priorities' }, 'שלוש העדיפויות'),
      h('button', { class: 'link', type: 'button', onclick: () => exportIcs() }, 'ייצוא ללוח השנה')),
    h('p', { class: 'fin-meta2' }, 'אבני הדרך של המטרות מופיעות כאן אוטומטית. סימון כאן מעדכן גם את המטרה.'));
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
    }), h('button', { class: 'btn small secondary', type: 'button', onclick: () => { tk.subtasks.push({ id: uid('st'), title: '', done: false }); drawSubs(); } }, 'הוספת תת-משימה'));
    drawSubs();
    const save = async (extra = {}) => {
      if (!title.value.trim()) return toast('נא לכתוב מה המשימה');
      const newDue = due.value || null;
      const out = { ...tk, ...extra, title: title.value.trim(), description: desc.value, goalId: goal.value || null, dueDate: newDue, priority, status: extra.status || status.value, notes: notes.value, subtasks: tk.subtasks.filter((s) => s.title.trim()) };
      if (out.status === 'done' && !out.completedAt) out.completedAt = Date.now();
      if (out.status !== 'done') out.completedAt = null;
      await store.put('tasks', out, { logText: `${t0 ? 'עודכנה' : 'נוספה'} משימה: ${out.title}` });
      api.close();
      if (!t0) toast('המשימה נוספה', { plant: 'success' });
    };
    return h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
      field('משימה', title), field('תיאור', desc),
      h('div', { class: 'grid2' }, field('מטרה', goal), field('תאריך יעד', due)),
      h('div', { class: 'field' }, h('span', null, 'עדיפות'), seg(Object.entries(PRI).map(([k, v]) => [Number(k), v]), priority, (v) => { priority = v; })),
      h('div', { class: 'section-title', style: { margin: '6px 4px 8px' } }, 'תתי-משימות'), subBox,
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
    const reason = input({ placeholder: 'למה? (אופציונלי - עוזר לזהות דפוסים)' });
    const quick = (n) => h('button', { type: 'button', class: 'chip', onclick: () => { to.value = addDays(t, n); } }, n === 1 ? 'מחר' : n === 7 ? 'בעוד שבוע' : `בעוד ${n} ימים`);
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const post = [...(tk.postponements || []), { at: Date.now(), from: tk.dueDate, to: to.value, reason: reason.value.trim() }];
      await store.put('tasks', { ...tk, dueDate: to.value, postponements: post }, { logText: `נדחתה משימה: ${tk.title}` });
      api.close(); toast(`נדחתה ל-${fmtDate(to.value)}`);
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
      const changed = (it.date || '') !== (date.value || '') ? ` (תאריך ${it.date || '-'} → ${date.value || '-'})` : '';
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

import * as store from '../data/store.js';
import { todayISO } from '../core/dates.js';
import { h, openSheet, field, input, amountInput, seg, toast, num } from '../ui.js';
import { uid } from '../core/model.js';

export function S() { return store.snapshot(); }
export function today() { return todayISO(store.settings().timezone); }
export function catName(state, id) { return state.categories.find((c) => c.id === id)?.name || 'ללא קטגוריה'; }
export function methodName(state, id) { return state.methods.find((m) => m.id === id)?.name || '-'; }
export function catOptions(state, { includeNone = true, all = false } = {}) {
  const cats = state.categories.filter((c) => all || !c.archived).slice().sort((a, b) => (a.group === b.group ? (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'he') : a.group === 'fixed' ? 1 : -1));
  const opts = cats.map((c) => [c.id, (c.parentId ? '- ' : '') + c.name]);
  return includeNone ? [['', 'ללא קטגוריה'], ...opts] : opts;
}
export function methodOptions(state) { return state.methods.map((m) => [m.id, m.name]); }
export function navList(items) {
  return h('div', { class: 'card glass list', style: { padding: 0 } }, items.filter(Boolean).map(([href, title, meta, end]) =>
    h('a', { class: 'row', href }, h('div', { class: 'grow' }, h('div', { class: 'title' }, title), meta ? h('div', { class: 'meta' }, meta) : null), end || null, h('span', { class: 'chev' }, '‹'))));
}

// A category <select> with a "+ new category" option that creates one on the spot.
export const NEW_CAT = '__new__';
export function withNewCategory(sel, onCreated) {
  sel.append(h('option', { value: NEW_CAT }, '+ קטגוריה חדשה…'));
  let prev = sel.value;
  sel.addEventListener('focus', () => { prev = sel.value; });
  sel.addEventListener('change', () => {
    if (sel.value !== NEW_CAT) { prev = sel.value; return; }
    sel.value = prev;
    newCategorySheet((cat) => {
      sel.insertBefore(h('option', { value: cat.id }, cat.name), sel.querySelector(`option[value="${NEW_CAT}"]`));
      sel.value = cat.id; prev = cat.id;
      sel.dispatchEvent(new Event('change'));
      onCreated?.(cat);
    });
  });
  return sel;
}
export function newCategorySheet(done) {
  openSheet('קטגוריה חדשה', (api) => {
    const name = input({ placeholder: 'שם הקטגוריה', autofocus: true });
    const budget = amountInput({ value: 0 });
    let group = 'variable';
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const n = name.value.trim(); const b = num(budget.value) || 0;
      if (!n) return toast('נא לתת שם');
      const cat = await store.put('categories', { id: uid('c-'), name: n, group, budget: b, essential: false, parentId: null, rollover: false }, { logText: `נוספה קטגוריה: ${n}` });
      api.close(); toast(b ? `הקטגוריה נוספה עם תקציב ${b} ₪` : 'הקטגוריה נוספה (בלי תקציב - אפשר לקבוע בתקציב)'); done?.(cat);
    } }, field('שם', name), h('div', { class: 'field' }, h('span', null, 'סוג'), seg([['variable', 'משתנה'], ['fixed', 'קבועה']], group, (v) => { group = v; })),
      field('תקציב חודשי (0 = בלי תקציב, רק לסיווג)', budget), h('button', { class: 'btn block', type: 'submit' }, 'הוספה'));
  });
}

// Sub-views of the money area (underline tabs, same order everywhere).
export function finTabs(active) {
  const T = [['fin', '#/fin', 'סקירה'], ['tx', '#/fin/tx', 'עסקאות'], ['budget', '#/fin/budget', 'תקציב'], ['flow', '#/fin/flow', 'תזרים'], ['dash', '#/fin/dash', 'לוח הוצאות'], ['commit', '#/fin/commit', 'התחייבויות']];
  return h('nav', { class: 'tabs', 'aria-label': 'תצוגות כסף' }, T.map(([k, href, l]) => h('a', { href, 'aria-current': k === active ? 'page' : null }, l)));
}
// Sub-views of the goals area.
export function goalTabs(active) {
  const T = [['goals', '#/goals', 'מטרות'], ['career', '#/career', 'קריירה'], ['suggest', '#/suggest', 'המלצות'], ['doc', '#/goals/doc', 'מסמך המטרות']];
  return h('nav', { class: 'tabs', 'aria-label': 'תצוגות מטרות' }, T.map(([k, href, l]) => h('a', { href, 'aria-current': k === active ? 'page' : null }, l)));
}

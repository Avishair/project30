import * as store from '../data/store.js';
import { todayISO } from '../core/dates.js';
import { h } from '../ui.js';

export function S() { return store.snapshot(); }
export function today() { return todayISO(store.settings().timezone); }
export function catName(state, id) { return state.categories.find((c) => c.id === id)?.name || 'ללא קטגוריה'; }
export function methodName(state, id) { return state.methods.find((m) => m.id === id)?.name || '—'; }
export function catOptions(state, { includeNone = true, all = false } = {}) {
  const cats = state.categories.filter((c) => all || !c.archived).slice().sort((a, b) => (a.group === b.group ? (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'he') : a.group === 'fixed' ? 1 : -1));
  const opts = cats.map((c) => [c.id, (c.parentId ? '— ' : '') + c.name]);
  return includeNone ? [['', 'ללא קטגוריה'], ...opts] : opts;
}
export function methodOptions(state) { return state.methods.map((m) => [m.id, m.name]); }
export function navList(items) {
  return h('div', { class: 'card glass list', style: { padding: 0 } }, items.filter(Boolean).map(([href, title, meta, end]) =>
    h('a', { class: 'row', href }, h('div', { class: 'grow' }, h('div', { class: 'title' }, title), meta ? h('div', { class: 'meta' }, meta) : null), end || null, h('span', { class: 'chev' }, '‹'))));
}

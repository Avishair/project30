import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { addDays, addMonths, isoOfInstant, diffDays } from '../core/dates.js';
import { h, append, money, progress, fmtMoney, fmtDate, fmtInstant, topbar, field, input, amountInput, select, seg, checkbox, openSheet, toast, num, empty, balanceChart, icon, confirmDialog } from '../ui.js';
import { S, today, catName, methodName, catOptions, methodOptions, navList } from './common.js';
import { quickAdd } from './quickadd.js';
import { uid } from '../core/model.js';

// ---------- Overview ----------
export function renderFinOverview() {
  const state = S(); const t = today();
  const bs = F.budgetSummary(state, t);
  const eb = F.estimatedBalance(state, t);
  const review = state.transactions.filter((x) => x.needsReview).length;
  return h('div', null, topbar('כספים', { sub: `מחזור ${fmtDate(bs.cycle.start)}–${fmtDate(bs.cycle.end)}` }),
    h('div', { class: 'grid2 mb' },
      h('div', { class: 'card glass' }, h('h2', null, 'יתרה משוערת'), h('div', { class: `mid ${eb && eb.balance < 0 ? 'neg' : ''}` }, eb ? money(eb.balance) : '—')),
      h('div', { class: 'card glass' }, h('h2', null, 'הוצאות החודש'), h('div', { class: 'mid' }, money(bs.totalSpent)), h('div', { class: 'tiny muted' }, `מתוך ${fmtMoney(bs.totalPlanned)}`))),
    navList([
      ['#/fin/budget', 'תקציב מול ביצוע', `נותר ${fmtMoney(bs.totalLeft)} · שבוע ${fmtMoney(bs.week.left)}`],
      ['#/fin/tx', 'עסקאות', review ? `${review} עסקאות ממתינות לבדיקה` : `${state.transactions.length} עסקאות`],
      ['#/fin/flow', 'תזרים ותחזית יתרה', 'מה צפוי לקרות לחשבון'],
      ['#/fin/commit', 'התחייבויות וחיובים קבועים', `${state.commitments.filter((c) => c.status === 'open').length} פתוחות · ${state.recurring.filter((r) => r.active).length} קבועים`],
      ['#/fin/afford', 'האם אני יכול להרשות לעצמי?', 'בדיקה לפני רכישה'],
      ['#/fin/import', 'ייבוא מהבנק ומהאשראי', 'CSV · Excel · הדבקת טקסט'],
    ]));
}

// ---------- Balance update (with reconciliation of due items) ----------
export function updateBalance() {
  const state = S(); const t = today();
  const cur = F.estimatedBalance(state, t);
  openSheet('עדכון יתרת עו״ש', (api) => {
    const amt = amountInput({ class: 'input amount', placeholder: '0', autofocus: true, 'aria-label': 'יתרה בבנק' });
    const neg = h('input', { type: 'checkbox' });
    const due = [];
    for (const c of state.commitments) if (c.status === 'open' && (!c.dueDate || c.dueDate <= t)) due.push({ type: 'c', id: c.id, label: c.name, amount: c.amount, date: c.dueDate });
    const fc = F.forecast(state, { today: t, horizon: t });
    if (!fc.unknown) for (const e of fc.events) if (e.source === 'recurring') due.push({ type: 'r', id: e.id, label: e.label, amount: Math.abs(e.amount), date: e.id.split('@')[1] });
    const checks = due.map((d) => ({ d, cb: h('input', { type: 'checkbox' }) }));
    const err = h('div', { class: 'notice red', hidden: true });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      let v = num(amt.value);
      if (v == null || Number.isNaN(v)) { err.textContent = 'נא להזין את היתרה כפי שמופיעה בבנק'; err.hidden = false; return; }
      if (neg.checked) v = -Math.abs(v);
      await store.put('anchors', { id: uid('a'), amount: v, at: Date.now() }, { logText: `עודכנה יתרת עו״ש: ${fmtMoney(v)}` });
      for (const { d, cb } of checks) {
        if (!cb.checked) continue;
        if (d.type === 'c') { const c = store.get('commitments', d.id); await store.put('commitments', { ...c, status: 'paid', paidAt: Date.now() }); }
        else await store.put('marks', { id: d.id, done: true });
      }
      api.close(); toast('היתרה עודכנה');
    } }, err,
      h('p', { class: 'muted small', style: { marginTop: 0 } }, 'הקלד את היתרה שמופיעה עכשיו באפליקציית הבנק. תנועות שכבר ירדו כלולות בה.'),
      cur ? h('div', { class: 'small muted mb' }, `היתרה המשוערת כרגע: ${fmtMoney(cur.balance)}`) : null,
      h('div', { class: 'field' }, amt), h('label', { class: 'check' }, neg, h('span', null, 'היתרה במינוס')),
      checks.length ? h('div', { class: 'card glass mt', style: { padding: '12px 14px' } }, h('h2', null, 'מה מאלה כבר ירד מהחשבון?'),
        h('p', { class: 'tiny muted', style: { marginTop: 0 } }, 'כדי שלא ייספרו פעמיים: סמן חיובים שכבר כלולים ביתרה שהקלדת.'),
        checks.map(({ d, cb }) => h('label', { class: 'check' }, cb, h('span', null, `${d.label} · ${fmtMoney(d.amount)}${d.date ? ' · ' + fmtDate(d.date) : ''}`)))) : null,
      h('button', { class: 'btn block mt', type: 'submit' }, 'שמירה'));
  });
}

// ---------- Budget ----------
export function renderBudget() {
  const state = S(); const t = today();
  const bs = F.budgetSummary(state, t);
  const groups = [['variable', 'הוצאות משתנות'], ['fixed', 'הוצאות קבועות']];
  const row = (r) => {
    const tone = r.over > 0 ? 'red' : r.forecastOver > 0 ? 'amber' : r.group === 'fixed' ? 'blue' : '';
    return h('button', { class: 'row', type: 'button', style: { display: 'block' }, onclick: () => categorySheet(store.get('categories', r.id)) },
      h('div', { class: 'between' }, h('span', { class: 'title' }, r.name, r.essential ? h('span', { class: 'tiny muted' }, ' · חיוני') : null),
        h('span', { class: 'small' }, money(r.spent), h('span', { class: 'muted' }, ' / ', fmtMoney(r.planned)))),
      h('div', { style: { margin: '8px 0 6px' } }, progress(r.pct, tone)),
      h('div', { class: 'between tiny muted' },
        h('span', null, r.over > 0 ? h('span', { class: 'neg' }, `חריגה ${fmtMoney(r.over)}`) : `נותר ${fmtMoney(r.left)}`,
          r.forecastOver > 0 ? h('span', { class: 'warn' }, ` · צפויה חריגה ~${fmtMoney(r.forecastOver)}`) : null),
        h('span', null, `חודש קודם: ${fmtMoney(r.prevSpent)}`)));
  };
  return h('div', null,
    topbar('תקציב', { back: '#/fin', sub: `${fmtDate(bs.cycle.start, { year: true })} – ${fmtDate(bs.cycle.end, { year: true })}`,
      actions: [h('button', { class: 'btn small secondary', onclick: () => budgetEditor(bs.cycle.key) }, 'עריכת תקציב')] }),
    h('div', { class: 'grid2 mb' },
      h('div', { class: 'card glass' }, h('h2', null, 'נותר החודש'), h('div', { class: `mid ${bs.totalLeft < 0 ? 'neg' : ''}` }, money(bs.totalLeft)), h('div', { class: 'tiny muted' }, `${fmtMoney(bs.totalSpent)} מתוך ${fmtMoney(bs.totalPlanned)}`)),
      h('div', { class: 'card glass' }, h('h2', null, 'נותר השבוע'), h('div', { class: `mid ${bs.week.left < 0 ? 'neg' : ''}` }, money(bs.week.left)), h('div', { class: 'tiny muted' }, `${fmtDate(bs.week.start)}–${fmtDate(bs.week.end)} · מסגרת ${fmtMoney(bs.week.allowance)}`))),
    bs.uncategorised ? h('a', { class: 'notice amber mb', href: '#/fin/tx?filter=uncat', style: { display: 'block', textDecoration: 'none' } }, `${fmtMoney(bs.uncategorised)} בהוצאות ללא קטגוריה — לחץ לסיווג`) : null,
    !bs.rows.length ? empty('אין עדיין קטגוריות תקציב.', h('button', { class: 'btn', onclick: () => categorySheet(null) }, 'הוספת קטגוריה')) : null,
    groups.map(([g, label]) => {
      const rows = bs.rows.filter((r) => r.group === g);
      if (!rows.length) return null;
      const sum = rows.reduce((a, r) => a + r.planned, 0), sp = rows.reduce((a, r) => a + r.spent, 0);
      return [h('div', { class: 'section-title between' }, h('span', null, label), h('span', null, `${fmtMoney(sp)} / ${fmtMoney(sum)}`)),
        h('div', { class: 'card glass list', style: { padding: 0 } }, rows.map(row))];
    }),
    h('div', { class: 'btn-row mt' }, h('button', { class: 'btn secondary', onclick: () => categorySheet(null) }, 'קטגוריה חדשה')),
    h('p', { class: 'tiny muted mt' }, 'המסגרת השבועית = תקציב ההוצאות המשתנות × 7 ÷ מספר הימים במחזור. התחזית לסוף המחזור מוצגת רק אחרי שבוע של נתונים.'));
}

export function categorySheet(cat) {
  const state = S();
  const c = cat ? { ...cat } : { name: '', group: 'variable', budget: 0, essential: false, parentId: null, rollover: false };
  openSheet(cat ? 'עריכת קטגוריה' : 'קטגוריה חדשה', (api) => {
    const name = input({ value: c.name, required: true });
    const budget = amountInput({ value: c.budget ?? 0 });
    let group = c.group;
    const parent = select([['', 'אין (קטגוריה ראשית)'], ...state.categories.filter((x) => x.id !== c.id && !x.parentId).map((x) => [x.id, x.name])], c.parentId);
    const linked = select([['', 'לא מקושרת'], ...state.recurring.map((r) => [r.id, r.name])], c.linkedRecurringId);
    let essential = !!c.essential, rollover = !!c.rollover;
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const b = num(budget.value);
      if (!name.value.trim() || b == null || Number.isNaN(b) || b < 0) return toast('נא למלא שם וסכום תקין');
      const changedBudget = cat && Number(cat.budget) !== b;
      await store.put('categories', { ...c, name: name.value.trim(), budget: b, group, essential, rollover, parentId: parent.value || null, linkedRecurringId: linked.value || null }, { logText: cat ? `קטגוריה עודכנה: ${name.value}${changedBudget ? ` (תקציב ${fmtMoney(cat.budget)} → ${fmtMoney(b)})` : ''}` : `נוספה קטגוריה: ${name.value}` });
      api.close();
      if (changedBudget) toast('התקציב הבסיסי עודכן מהמחזור הנוכחי והלאה. חודשים קודמים לא השתנו.');
    } },
      field('שם', name), field('תקציב חודשי בסיסי', budget),
      h('div', { class: 'field' }, h('span', null, 'סוג'), seg([['variable', 'משתנה'], ['fixed', 'קבועה']], group, (v) => { group = v; })),
      field('קטגוריית אב', parent),
      field('מקושרת לחיוב קבוע', linked, 'אם החיוב הקבוע כבר מופיע בתזרים, הקישור מונע ספירה כפולה באומדן הצריכה.'),
      checkbox('הוצאה חיונית', essential, (v) => { essential = v; }),
      checkbox('לגלגל יתרה שלא נוצלה לחודש הבא (לפי בחירה בסוף מחזור)', rollover, (v) => { rollover = v; }),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        cat ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.put('categories', { ...cat, archived: true }, { logText: `קטגוריה הועברה לארכיון: ${cat.name}` }); toast('הקטגוריה הועברה לארכיון', { action: 'ביטול', onAction: () => store.put('categories', { ...cat, archived: false }) }); } }, 'ארכיון') : null));
  });
}

// Budget for one cycle: saving creates a snapshot for that cycle only.
export function budgetEditor(cycleKey) {
  const state = S();
  const sd = state.settings.cycleStartDay;
  openSheet('עריכת תקציב', (api) => {
    let key = cycleKey;
    const body = h('div');
    const draw = () => {
      const { items, rollover, saved } = F.budgetFor(state, key);
      const cyc = F.cycleByKey(key, sd);
      const inputs = {};
      const total = h('span', { class: 'mid' });
      const recalc = () => { total.textContent = fmtMoney(Object.values(inputs).reduce((a, i) => a + (num(i.value) || 0), 0)); };
      const prevKey = F.shiftCycleKey(key, -1);
      const prevSpent = F.spendingByCategory(state, prevKey);
      const prevBudget = F.budgetFor(state, prevKey).items;
      const scope = h('input', { type: 'checkbox', checked: true });
      body.replaceChildren(
        h('div', { class: 'between mb' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'מחזור קודם', onclick: () => { key = F.shiftCycleKey(key, -1); draw(); } }, icon('chevronBack', 18)),
          h('div', { class: 'center' }, h('div', { class: 'title' }, `${fmtDate(cyc.start, { year: true })} – ${fmtDate(cyc.end, { year: true })}`), h('div', { class: 'tiny muted' }, saved ? 'תקציב שמור למחזור זה' : 'לפי ברירת המחדל')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'מחזור הבא', onclick: () => { key = F.shiftCycleKey(key, 1); draw(); } }, icon('chevron', 18))),
        h('div', { class: 'card glass list', style: { padding: 0 } }, state.categories.filter((c) => !c.archived).map((c) => {
          const i = amountInput({ value: items[c.id] ?? 0, style: { maxWidth: '120px', textAlign: 'center' }, 'aria-label': c.name });
          i.addEventListener('input', recalc);
          inputs[c.id] = i;
          const unused = c.rollover && prevBudget[c.id] ? Math.max(0, (prevBudget[c.id] || 0) - (prevSpent[c.id] || 0)) : 0;
          return h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, c.name),
            h('div', { class: 'meta' }, `בחודש הקודם: ${fmtMoney(prevSpent[c.id] || 0)}`, rollover[c.id] ? ` · גלגול ${fmtMoney(rollover[c.id])}` : '',
              unused ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => { rollover[c.id] = unused; toast(`יגולגלו ${fmtMoney(unused)} בעת השמירה`); } }, `לגלגל ${fmtMoney(unused)}`) : null)), i);
        })),
        h('div', { class: 'between mt' }, h('span', { class: 'muted' }, 'סה״כ מתוכנן'), total),
        h('label', { class: 'check' }, scope, h('span', { class: 'small' }, 'לעדכן גם את ברירת המחדל לחודשים הבאים')),
        h('button', { class: 'btn block mt', type: 'button', onclick: async () => {
          const out = {};
          for (const [id, i] of Object.entries(inputs)) { const v = num(i.value); if (v == null || Number.isNaN(v) || v < 0) return toast('יש סכום לא תקין'); out[id] = v; }
          await store.put('budgets', { id: key, items: out, rollover }, { logText: `נשמר תקציב למחזור ${key}` });
          if (scope.checked) for (const c of state.categories) if (out[c.id] != null && Number(c.budget) !== out[c.id]) await store.put('categories', { ...store.get('categories', c.id), budget: out[c.id] });
          api.close(); toast('התקציב נשמר');
        } }, 'שמירה'));
      recalc();
    };
    draw();
    return body;
  });
}

// ---------- Transactions ----------
export function renderTx(params) {
  const state = S();
  const wrap = h('div');
  let q = params.q || '', cat = params.cat || '', method = '', period = params.filter === 'uncat' ? 'all' : 'cycle', onlyReview = params.filter === 'review', onlyUncat = params.filter === 'uncat';
  const selected = new Set();
  const listBox = h('div');
  const search = input({ type: 'search', placeholder: 'חיפוש לפי בית עסק, הערה או סכום', value: q, 'aria-label': 'חיפוש' });
  search.addEventListener('input', () => { q = search.value; draw(); });
  const catSel = select([['', 'כל הקטגוריות'], ...catOptions(state, { includeNone: false, all: true })], cat); catSel.addEventListener('change', () => { cat = catSel.value; draw(); });
  const methodSel = select([['', 'כל אמצעי התשלום'], ...methodOptions(state)], method); methodSel.addEventListener('change', () => { method = methodSel.value; draw(); });
  const periodSel = select([['cycle', 'המחזור הנוכחי'], ['prev', 'המחזור הקודם'], ['90', '90 ימים'], ['all', 'הכול']], period); periodSel.addEventListener('change', () => { period = periodSel.value; draw(); });
  const bulkBar = h('div', { class: 'card glass', hidden: true, style: { position: 'sticky', top: '8px', zIndex: 5 } });

  function filtered() {
    const t = today();
    const sd = state.settings.cycleStartDay;
    let from = null, to = null;
    if (period === 'cycle') { const c = F.cycleOf(t, sd); from = c.start; to = c.end; }
    if (period === 'prev') { const c = F.cycleByKey(F.shiftCycleKey(F.cycleOf(t, sd).key, -1), sd); from = c.start; to = c.end; }
    if (period === '90') from = addDays(t, -90);
    const ql = q.trim().toLowerCase();
    return state.transactions.filter((x) => (!from || x.date >= from) && (!to || x.date <= to) && (!cat || x.categoryId === cat) && (!method || x.methodId === method)
      && (!onlyReview || x.needsReview) && (!onlyUncat || (!x.categoryId && F.KINDS[x.kind]?.budget === 1))
      && (!ql || `${x.merchant} ${x.note || ''} ${x.amount}`.toLowerCase().includes(ql)))
      .sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1));
  }
  function draw() {
    const list = filtered();
    const total = list.reduce((a, x) => a + (F.KINDS[x.kind]?.budget || 0) * F.personalAmount(x), 0);
    const out = [h('div', { class: 'between small muted', style: { margin: '6px 6px' } }, h('span', null, `${list.length} עסקאות`), h('span', null, 'סה״כ הוצאה תקציבית: ', money(total)))];
    if (!list.length) out.push(empty('אין עסקאות שתואמות לסינון.', state.transactions.length ? null : h('button', { class: 'btn', onclick: () => quickAdd() }, 'הוספת הוצאה')));
    let lastDate = null, card = null;
    for (const x of list.slice(0, 400)) {
      if (x.date !== lastDate) { lastDate = x.date; out.push(h('div', { class: 'tx-date' }, fmtDate(x.date, { year: true }))); card = h('div', { class: 'card glass list', style: { padding: 0, marginBottom: '6px' } }); out.push(card); }
      const k = F.KINDS[x.kind] || F.KINDS.expense;
      const sign = k.budget === 1 || k.bank === -1 ? -1 : 1;
      const cb = h('input', { type: 'checkbox', 'aria-label': 'בחירה', checked: selected.has(x.id), style: { width: '20px', height: '20px' }, onclick: (e) => e.stopPropagation(), onchange: (e) => { e.target.checked ? selected.add(x.id) : selected.delete(x.id); drawBulk(); } });
      card.append(h('div', { class: 'row', style: { cursor: 'pointer' }, onclick: () => quickAdd(store.get('transactions', x.id)) }, cb,
        h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, x.merchant || k.label),
          h('div', { class: 'meta ellipsis' }, [x.categoryId ? catName(state, x.categoryId) : (k.budget ? 'ללא קטגוריה' : k.label), methodName(state, x.methodId), x.installments > 1 ? `${x.installmentNo ? x.installmentNo + '/' : ''}${x.installments} תשלומים` : null, x.personalShare != null && x.personalShare !== '' ? `חלקי ${fmtMoney(x.personalShare)}` : null].filter(Boolean).join(' · '),
            x.needsReview ? h('span', { class: 'pill amber', style: { marginInlineStart: '6px' } }, 'לבדיקה') : null)),
        h('div', { class: 'end' }, h('span', { class: `money ${sign > 0 ? 'pos' : ''}` }, fmtMoney(sign * x.amount, { sign: sign > 0, decimals: true })))));
    }
    if (list.length > 400) out.push(h('p', { class: 'tiny muted center' }, 'מוצגות 400 העסקאות האחרונות. צמצם בעזרת סינון.'));
    listBox.replaceChildren(...out);
  }
  function drawBulk() {
    bulkBar.hidden = !selected.size;
    if (!selected.size) return;
    const cs = select(catOptions(state), '');
    bulkBar.replaceChildren(h('div', { class: 'between wrap' }, h('strong', null, `${selected.size} נבחרו`),
      h('div', { class: 'flex wrap' }, cs,
        h('button', { class: 'btn small', onclick: async () => {
          const items = [...selected].map((id) => ({ ...store.get('transactions', id), categoryId: cs.value || null, needsReview: false }));
          await store.putMany('transactions', items, { logText: `סווגו ${items.length} עסקאות` });
          const m = items[0]?.merchant;
          selected.clear();
          if (m && cs.value && items.every((i) => F.normMerchant(i.merchant) === F.normMerchant(m))) toast('לסווג כך גם עסקאות עתידיות מבית העסק?', { action: 'כן', onAction: () => store.put('rules', { id: uid('rule'), match: m, categoryId: cs.value }) });
          else toast('הסיווג עודכן');
        } }, 'סיווג'),
        h('button', { class: 'btn small secondary', onclick: async () => {
          const ids = [...selected];
          for (const id of ids) await store.trash('transactions', id);
          selected.clear(); toast(`${ids.length} עסקאות הועברו לסל`, { action: 'ביטול', onAction: () => ids.forEach((id) => store.untrash('transactions', id)) });
        } }, 'מחיקה'),
        h('button', { class: 'btn small ghost', onclick: () => { selected.clear(); draw(); drawBulk(); } }, 'ביטול'))));
  }
  const review = state.transactions.filter((x) => x.needsReview).length;
  append(wrap, 
    topbar('עסקאות', { back: '#/fin', actions: [h('button', { class: 'btn small', onclick: () => quickAdd() }, 'הוספה')] }),
    review ? h('div', { class: 'seg mb' },
      h('button', { 'aria-pressed': String(!onlyReview), onclick: (e) => { onlyReview = false; e.target.parentNode.children[1].setAttribute('aria-pressed', 'false'); e.target.setAttribute('aria-pressed', 'true'); draw(); } }, 'הכול'),
      h('button', { 'aria-pressed': String(onlyReview), onclick: (e) => { onlyReview = true; e.target.parentNode.children[0].setAttribute('aria-pressed', 'false'); e.target.setAttribute('aria-pressed', 'true'); draw(); } }, `לבדיקה (${review})`)) : null,
    onlyUncat ? h('div', { class: 'notice amber mb' }, 'מוצגות הוצאות ללא קטגוריה. ', h('a', { href: '#/fin/tx' }, 'הצג הכול')) : null,
    h('div', { class: 'field' }, search),
    h('div', { class: 'grid2 mb' }, catSel, periodSel), h('div', { class: 'mb' }, methodSel),
    bulkBar, listBox);
  draw();
  return wrap;
}

// ---------- Cash flow ----------
let flowPrefs = { scenario: 'realistic', est: false, range: 'salary' };
export function renderFlow() {
  const state = S(); const t = today();
  const salary = F.nextSalary(state, t);
  const horizon = flowPrefs.range === 'salary' ? (salary ? addDays(salary.date, -1) : addDays(t, 31)) : flowPrefs.range === '90' ? addDays(t, 90) : addMonths(t, 12);
  const fc = F.forecast(state, { today: t, horizon, scenario: flowPrefs.scenario, includeEstimates: flowPrefs.est });
  const box = h('div');
  const redraw = () => { box.replaceChildren(renderFlow()); };
  const controls = h('div', { class: 'stack mb' },
    seg([['salary', 'עד המשכורת'], ['90', '3 חודשים'], ['365', 'שנה']], flowPrefs.range, (v) => { flowPrefs.range = v; rerender(); }),
    seg([['known', 'התחייבויות ידועות'], ['est', 'כולל אומדן צריכה']], flowPrefs.est ? 'est' : 'known', (v) => { flowPrefs.est = v === 'est'; rerender(); }),
    flowPrefs.est ? seg(Object.entries(F.SCENARIOS).map(([k, v]) => [k, v.label]), flowPrefs.scenario, (v) => { flowPrefs.scenario = v; rerender(); }) : null);
  function rerender() { location.hash = '#/fin/flow?r=' + Math.random().toString(36).slice(2, 6); }
  if (fc.unknown) return h('div', null, topbar('תזרים', { back: '#/fin' }), empty('כדי לחשב תחזית צריך יתרת פתיחה מהבנק.', h('button', { class: 'btn', onclick: () => updateBalance() }, 'הזנת יתרה')));
  const visibleEvents = fc.events.filter((e) => e.source !== 'estimate');
  const estTotal = fc.events.filter((e) => e.source === 'estimate').reduce((a, e) => a + e.amount, 0);
  const end = fc.series.at(-1);
  return h('div', null, topbar('תזרים מזומנים', { back: '#/fin' }), controls,
    h('section', { class: 'card glass' },
      h('div', { class: 'grid2' },
        h('div', null, h('h2', null, 'יתרה משוערת היום'), h('div', { class: `mid ${fc.start.balance < 0 ? 'neg' : ''}` }, money(fc.start.balance))),
        h('div', null, h('h2', null, `צפי ל־${fmtDate(end.date)}`), h('div', { class: `mid ${end.balance < 0 ? 'neg' : ''}` }, money(end.balance)))),
      h('div', { class: 'mt' }, balanceChart([{ date: fc.series[0].date, balance: fc.start.balance }, ...fc.series], fc.limit)),
      h('div', { class: 'between tiny muted' }, h('span', null, fmtDate(fc.series[0].date)), h('span', null, '— קו מקווקו: אפס' + (fc.limit ? ' · אדום: מסגרת המינוס' : '')), h('span', null, fmtDate(end.date))),
      h('div', { class: 'stack mt' },
        h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'הנקודה הנמוכה'), h('span', null, money(fc.min.balance), ` · ${fmtDate(fc.min.date)}`)),
        fc.beforeSalary ? h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'יתרה ערב המשכורת'), money(fc.beforeSalary.endBalance)) : null,
        h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'יציאה מהמינוס'), h('span', null, fc.exitOverdraft === 'none' ? 'לא במינוס בטווח' : fc.exitOverdraft ? `צפויה ב־${fmtDate(fc.exitOverdraft, { year: true })}` : 'לא בטווח התחזית')),
        flowPrefs.est ? h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'אומדן צריכה בטווח'), money(estTotal)) : null),
      fc.overLimit ? h('div', { class: 'notice red mt small' }, `אזהרה: היתרה צפויה לחרוג ממסגרת המינוס (${fmtMoney(fc.limit)}) ב־${fmtDate(fc.overLimit.date)}.`) : null,
      h('p', { class: 'tiny muted', style: { marginBottom: 0 } }, flowPrefs.est ? 'אומדן הצריכה מניח שיתרת התקציב תוצא באופן אחיד עד סוף כל מחזור, וכאילו יורדת מהחשבון ביום ההוצאה (גם באשראי). זו תחזית, לא עובדה.' : 'מבוסס רק על חיובים, התחייבויות והכנסות שהוזנו. לא כולל הוצאות יומיומיות עתידיות.')),
    h('div', { class: 'section-title' }, 'תנועות צפויות'),
    visibleEvents.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, visibleEvents.slice(0, 120).map((e) => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, e.label), h('div', { class: 'meta' }, fmtDate(e.date, { year: true }), e.note ? ` · ${e.note}` : '')),
      h('div', { class: 'end' }, h('span', { class: `money ${e.amount > 0 ? 'pos' : ''}` }, fmtMoney(e.amount, { sign: e.amount > 0 })))))) : empty('אין תנועות ידועות בטווח.'),
    h('div', { class: 'btn-row mt' }, h('a', { class: 'btn secondary', href: '#/fin/commit' }, 'ניהול התחייבויות'), h('button', { class: 'btn secondary', onclick: () => updateBalance() }, 'עדכון יתרה')));
}

// ---------- Commitments & recurring ----------
export function renderCommit() {
  const state = S(); const t = today();
  const open = state.commitments.filter((c) => c.status === 'open').sort((a, b) => ((a.dueDate || '0') < (b.dueDate || '0') ? -1 : 1));
  const closed = state.commitments.filter((c) => c.status !== 'open').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 15);
  const rec = state.recurring.slice().sort((a, b) => (a.kind === b.kind ? (a.day || 0) - (b.day || 0) : a.kind === 'income' ? -1 : 1));
  return h('div', null, topbar('התחייבויות', { back: '#/fin' }),
    h('div', { class: 'section-title between' }, h('span', null, 'התחייבויות חד־פעמיות פתוחות'), h('button', { class: 'btn small secondary', onclick: () => commitmentSheet(null) }, 'הוספה')),
    open.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, open.map((c) => h('div', { class: 'row' },
      h('button', { class: 'grow', style: { background: 'none', border: 0, textAlign: 'right', padding: 0, cursor: 'pointer' }, onclick: () => commitmentSheet(c) },
        h('div', { class: 'title' }, c.name), h('div', { class: 'meta' }, c.dueDate ? (c.dueDate < t ? `באיחור · ${fmtDate(c.dueDate)}` : fmtDate(c.dueDate, { year: true })) : 'ללא תאריך', ` · ${methodName(state, c.methodId)}`)),
      h('span', { class: `money ${c.kind === 'income' ? 'pos' : ''}` }, fmtMoney(c.kind === 'income' ? c.amount : -c.amount)),
      h('button', { class: 'btn small secondary', onclick: async () => { await store.put('commitments', { ...c, status: 'paid', paidAt: Date.now() }, { logText: `סומן כשולם: ${c.name}` }); toast('סומן כשולם — לא ייספר שוב בתחזית', { action: 'ביטול', onAction: () => store.put('commitments', { ...c, status: 'open' }) }); } }, 'שולם')))) : empty('אין התחייבויות פתוחות.'),
    h('div', { class: 'section-title between' }, h('span', null, 'הכנסות וחיובים קבועים'), h('button', { class: 'btn small secondary', onclick: () => recurringSheet(null) }, 'הוספה')),
    rec.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, rec.map((r) => h('button', { class: 'row', onclick: () => recurringSheet(r) },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, r.name, !r.active ? h('span', { class: 'pill', style: { marginInlineStart: '6px' } }, 'מושהה') : null),
        h('div', { class: 'meta' }, `${r.everyMonths > 1 ? `כל ${r.everyMonths} חודשים` : 'כל חודש'} ב־${r.day} · ${methodName(state, r.methodId)}${r.endDate ? ` · עד ${fmtDate(r.endDate, { year: true })}` : ''}${r.estimated ? ' · סכום משוער' : ''}`)),
      h('span', { class: `money ${r.kind === 'income' ? 'pos' : ''}` }, fmtMoney(r.kind === 'income' ? r.amount : -r.amount, { sign: r.kind === 'income' }))))) : empty('אין חיובים קבועים.'),
    h('p', { class: 'tiny muted mt' }, 'חיובים קבועים מאמצעי תשלום של עו״ש או דביט נכנסים לתחזית היתרה. חיובים בכרטיס אשראי נכנסים לתקציב, והחיוב החודשי של הכרטיס נרשם כהתחייבות או כעסקת "חיוב כרטיס אשראי".'),
    closed.length ? [h('div', { class: 'section-title' }, 'שולמו לאחרונה'), h('div', { class: 'card glass list', style: { padding: 0 } }, closed.map((c) => h('button', { class: 'row', onclick: () => commitmentSheet(c) }, h('div', { class: 'grow muted' }, c.name), h('span', { class: 'money muted' }, fmtMoney(c.amount)))))] : null);
}

export function commitmentSheet(c0) {
  const state = S();
  const c = c0 ? { ...c0 } : { name: '', amount: null, dueDate: null, kind: 'expense', status: 'open', methodId: state.methods.find((m) => m.type === 'bank')?.id || state.methods[0]?.id };
  openSheet(c0 ? 'עריכת התחייבות' : 'התחייבות חדשה', (api) => {
    const name = input({ value: c.name, placeholder: 'למשל: חשבון מים' });
    const amount = amountInput({ value: c.amount ?? '' });
    const due = input({ type: 'date', value: c.dueDate || '' });
    let kind = c.kind;
    const method = select(methodOptions(state), c.methodId);
    const status = select([['open', 'פתוחה'], ['paid', 'שולמה'], ['cancelled', 'בוטלה']], c.status);
    const note = input({ value: c.note || '' });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const a = num(amount.value);
      if (!name.value.trim() || !a || a <= 0) return toast('נא למלא שם וסכום');
      await store.put('commitments', { ...c, name: name.value.trim(), amount: a, dueDate: due.value || null, kind, methodId: method.value, status: status.value, note: note.value }, { logText: `${c0 ? 'עודכנה' : 'נוספה'} התחייבות: ${name.value}` });
      api.close();
    } }, field('שם', name), field('סכום', amount), field('תאריך צפוי', due, 'אם אין תאריך, ההתחייבות נספרת בתחזית כבר מהיום.'),
      h('div', { class: 'field' }, h('span', null, 'כיוון'), seg([['expense', 'תשלום'], ['income', 'צפי הכנסה']], kind, (v) => { kind = v; })),
      field('אמצעי תשלום', method), field('סטטוס', status), field('הערה', note),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        c0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.trash('commitments', c0.id); toast('הועבר לסל', { action: 'ביטול', onAction: () => store.untrash('commitments', c0.id) }); } }, 'מחיקה') : null));
  });
}

export function recurringSheet(r0) {
  const state = S();
  const r = r0 ? { ...r0 } : { name: '', kind: 'expense', amount: null, day: 1, everyMonths: 1, startDate: today(), endDate: null, methodId: state.methods[0]?.id, categoryId: null, active: true };
  openSheet(r0 ? 'עריכת חיוב קבוע' : 'חיוב או הכנסה קבועים', (api) => {
    const name = input({ value: r.name });
    const amount = amountInput({ value: r.amount ?? '' });
    const day = input({ type: 'number', inputmode: 'numeric', min: 1, max: 31, value: r.day });
    const every = select([[1, 'כל חודש'], [2, 'כל חודשיים'], [3, 'כל 3 חודשים'], [6, 'כל חצי שנה'], [12, 'פעם בשנה']], r.everyMonths);
    const start = input({ type: 'date', value: r.startDate || '' });
    const end = input({ type: 'date', value: r.endDate || '' });
    const method = select(methodOptions(state), r.methodId);
    const cat = select(catOptions(state), r.categoryId);
    let kind = r.kind, active = r.active !== false, estimated = !!r.estimated, isSalary = !!r.isSalary;
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const a = num(amount.value), d = parseInt(day.value, 10);
      if (!name.value.trim() || !a || a <= 0 || !(d >= 1 && d <= 31)) return toast('נא למלא שם, סכום ויום בחודש');
      await store.put('recurring', { ...r, name: name.value.trim(), amount: a, day: d, everyMonths: +every.value, startDate: start.value || today(), endDate: end.value || null, methodId: method.value, categoryId: cat.value || null, kind, active, estimated, isSalary: kind === 'income' && isSalary }, { logText: `${r0 ? 'עודכן' : 'נוסף'} חיוב קבוע: ${name.value}` });
      api.close();
    } },
      h('div', { class: 'field' }, seg([['expense', 'חיוב'], ['income', 'הכנסה']], kind, (v) => { kind = v; })),
      field('שם', name), field('סכום', amount),
      h('div', { class: 'grid2' }, field('יום בחודש', day), field('תדירות', every)),
      h('div', { class: 'grid2' }, field('החל מ־', start), field('עד (אופציונלי)', end)),
      field('אמצעי תשלום / חשבון', method), field('קטגוריה', cat),
      checkbox('פעיל', active, (v) => { active = v; }),
      checkbox('הסכום משוער (חשבון משתנה)', estimated, (v) => { estimated = v; }),
      checkbox('זו המשכורת (קובעת את "ימים עד המשכורת")', isSalary, (v) => { isSalary = v; }),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        r0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.trash('recurring', r0.id); toast('הועבר לסל', { action: 'ביטול', onAction: () => store.untrash('recurring', r0.id) }); } }, 'מחיקה') : null));
  });
}

// ---------- Can I afford it? ----------
export function renderAfford() {
  const state = S(); const t = today();
  const amount = amountInput({ class: 'input amount', placeholder: '0', 'aria-label': 'סכום' });
  const cat = select(catOptions(state, { includeNone: false }), state.categories.find((c) => c.group === 'variable')?.id);
  const date = input({ type: 'date', value: t });
  const method = select(methodOptions(state), state.settings.favorites?.methodId || state.methods[0]?.id);
  const inst = input({ type: 'number', inputmode: 'numeric', min: 1, value: 1 });
  const result = h('div');
  const run = () => {
    const a = num(amount.value);
    if (!a || a <= 0) { result.replaceChildren(); return; }
    const r = F.affordCheck(S(), t, { amount: a, categoryId: cat.value, date: date.value || t, methodId: method.value, installments: +inst.value || 1 });
    const tone = r.tone === 'ok' ? 'green' : r.tone === 'danger' ? 'red' : 'amber';
    const line = (label, v, warn) => h('div', { class: 'between small', style: { padding: '6px 0' } }, h('span', { class: 'muted' }, label), h('span', { class: warn ? 'neg' : '' }, v));
    result.replaceChildren(h('section', { class: 'card glass' },
      h('div', { class: `notice ${tone}`, style: { fontWeight: 700 } }, r.verdict),
      h('div', { class: 'mt' },
        r.catLeftAfter != null ? line(`יתרת הקטגוריה אחרי · ${r.category?.name || ''}`, money(r.catLeftAfter), r.catLeftAfter < 0) : null,
        line('יתרת התקציב השבועי אחרי', money(r.weekLeftAfter), r.weekLeftAfter < 0),
        line('יתרת התקציב החודשי אחרי', money(r.monthLeftAfter), r.monthLeftAfter < 0),
        r.bank ? line(`הנקודה הנמוכה בעו״ש עד המשכורת`, h('span', null, money(r.bank.lowestBefore), ' ← ', money(r.bank.lowestAfter)), r.bank.lowestAfter < 0) : line('השפעה על העו״ש', 'אין יתרת פתיחה — לא ניתן לחשב'),
        r.bank ? line('מסגרת המינוס', r.bank.overLimitAfter ? 'צפויה חריגה' : `בתוך המסגרת (${fmtMoney(r.bank.limit)})`, r.bank.overLimitAfter) : null,
        line('עודף חודשי מתוכנן', h('span', null, money(r.surplusBefore), ' ← ', money(r.surplusAfter)), r.surplusAfter < 0)),
      r.bank?.creditTimingUnknown ? h('p', { class: 'tiny muted' }, 'יום החיוב של כרטיס האשראי לא הוגדר, ולכן הרכישה הונחה כיורדת מהעו״ש כבר במועד הרכישה (הנחה שמרנית). אפשר להגדיר אותו בהגדרות.') : null,
      h('p', { class: 'tiny muted' }, 'התחזית כוללת אומדן צריכה לפי התקציב. ההחלטה שלך.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => quickAdd(null, { amount: a, categoryId: cat.value, methodId: method.value, date: date.value || t, installments: +inst.value || 1 }) }, 'לרשום את הרכישה'))));
  };
  for (const el of [amount, cat, date, method, inst]) { el.addEventListener('input', run); el.addEventListener('change', run); }
  return h('div', null, topbar('האם אני יכול להרשות לעצמי?', { back: '#/fin' }),
    h('section', { class: 'card glass' }, h('div', { class: 'field' }, amount), field('קטגוריה', cat), h('div', { class: 'grid2' }, field('מתי', date), field('אמצעי תשלום', method)), field('מספר תשלומים (באשראי)', inst)),
    result);
}

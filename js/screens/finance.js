import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { addDays, addMonths, isoOfInstant, diffDays } from '../core/dates.js';
import { h, append, money, progress, fmtMoney, fmtDate, fmtInstant, topbar, field, input, amountInput, select, seg, checkbox, openSheet, toast, num, empty, balanceChart, forecastChart, chartWidth, icon, confirmDialog, plant } from '../ui.js';
import { S, today, catName, methodName, catOptions, methodOptions, navList, withNewCategory, finTabs } from './common.js';
import { quickAdd } from './quickadd.js';
import { openExplain, srcTag } from './explain.js';
import { planSection } from './plan.js';
import * as P from '../core/plan.js';
import { learn, suggestFor, meaningful } from './smart.js';
import { uid } from '../core/model.js';

// ---------- Overview ----------
export function renderFinOverview() {
  const state = S(); const t = today();
  const { summary: bs, layers } = F.budgetLayers(state, t);
  const f = F.freeUntilSalary(state, t, { scenario: 'realistic' });
  const review = state.transactions.filter((x) => x.needsReview).length;
  const owed = F.openReceivables(state);
  const owedSum = owed.reduce((a, r) => a + r.open, 0);
  const day = diffDays(bs.cycle.start, t) + 1;
  const wide = matchMedia('(min-width: 960px)').matches;
  const M = (v) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v)));
  const age = f.anchorDate ? diffDays(f.anchorDate, t) : null;
  const updated = age == null ? 'עדיין אין יתרה' : age <= 0 ? 'עודכן היום' : age === 1 ? 'עודכן אתמול' : `עודכן לפני ${age} ימים`;
  const sep = (c) => h('span', { class: 'sep', 'aria-hidden': 'true' }, c);

  // v3 hierarchy: actual balance -> forecast to salary -> upcoming charges -> budget and details.
  const head = h('header', { class: 'page-head with-cta' }, h('div', { class: 'ph-text' }, h('h1', null, 'כסף'),
    h('div', { class: 'fin-meta2' }, h('span', { class: 'nw' }, `מחזור מ-${fmtDate(bs.cycle.start)} עד ${fmtDate(bs.cycle.end)}`), sep('·'), h('span', { class: 'nw' }, `יום ${day} מתוך ${bs.cycle.days}`), sep('/'), h('span', { class: 'nw' }, updated))),
    h('a', { class: 'head-cta p30-action', href: '#/fin/afford' }, icon('scale', 20), 'בדיקת רכישה'));

  const eb = F.estimatedBalance(state, t);
  const balNow = f.status === 'ok' ? f.balance : eb ? eb.balance : null;
  const balance = h('section', { class: 'bal' }, h('div', { class: 'fin-label' }, 'יש עכשיו בעו״ש ', eb ? srcTag(eb.movementsSince ? 'calc' : 'bank') : null),
    h('div', { class: 'bal-row' },
      balNow != null ? h('div', { class: 'bal-amt money' }, h('bdi', null, fmtMoney(balNow))) : h('div', { class: 'fin-missing' }, 'עדיין לא הוזנה יתרה.'),
      h('button', { class: 'link', type: 'button', onclick: () => updateBalance() }, 'עדכון יתרה')),
    eb ? h('div', { class: 'fin-meta2' }, `יתרה ${F.anchorLabel(eb.anchor, state.settings.timezone)}${eb.movementsSince ? (eb.movementsSince === 1 ? ', ועוד תנועה אחת שנרשמה מאז' : `, ועוד ${eb.movementsSince} תנועות שנרשמו מאז`) : ''}`) : null);

  let forecast;
  if (f.status === 'ok') {
    const neg = f.free < 0;
    forecast = h('section', { class: 'fsec' },
      h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, 'עד המשכורת'), h('span', { class: 'fin-meta2' }, 'תחזית ריאלית')),
      h('div', { class: 'chart-wrap' }, forecastChart(f.series, { marks: [], ink: neg ? '#161719' : '#2544E6', limit: f.limit, width: wide ? 640 : chartWidth(640), height: 220, endLabel: fmtMoney(f.free), aria: `תחזית יתרה מהיום עד המשכורת ב-${fmtDate(f.salaryDate)}` })),
      h('div', { class: 'chart-cap' }, h('span', null, `הזמן משמאל לימין: מהיום עד המשכורת ב-${fmtDate(f.salaryDate)}`), h('a', { class: 'link', href: '#/fin/flow' }, 'לתזרים המלא')),
      h('div', { class: 'fin-label mt' }, 'היתרה הנמוכה הצפויה עד המשכורת ', srcTag('forecast')),
      h('div', { class: `free-amt money${neg ? ' neg' : ''}` }, h('bdi', null, fmtMoney(f.free))),
      h('p', { class: 'fin-note' }, M(f.balance), ' יש עכשיו, ', M(f.known), ' חיובים שטרם ירדו', f.income ? [', ', M(f.income), ' הכנסות צפויות'] : '', ', ', M(f.estimate), ' הוצאות משוערות.', f.lowIsEarlier ? ` הנקודה הנמוכה ב-${fmtDate(f.lowDate)}.` : '', neg ? [' מסגרת המינוס (', M(f.limit), ') לא נספרת.'] : '', ' ',
        h('button', { class: 'link', type: 'button', onclick: () => openExplain() }, 'איך זה חושב?')));
  } else {
    forecast = h('section', { class: 'fsec' },
      h('div', { class: 'fin-missing' }, 'אין עדיין מספיק נתונים לחישוב מדויק.'),
      h('p', { class: 'fin-note' }, f.status === 'nosalary' ? 'חסר מועד משכורת. אפשר להגדיר אותו בהתחייבויות.' : 'חסרה יתרה עדכנית. בלי יתרה אין תחזית, ולא ננחש מספרים.'),
      h('div', { class: 'btn-row mt' }, f.status === 'nosalary' ? h('a', { class: 'btn small primary', href: '#/fin/commit' }, 'הגדרת משכורת') : h('button', { class: 'btn small primary', onclick: () => updateBalance() }, 'עדכון יתרה'), h('a', { class: 'btn small secondary', href: '#/fin/import' }, 'ייבוא עסקאות')));
  }

  const upcoming = f.status === 'ok' ? f.events.filter((e) => e.kind === 'known' && e.amount < 0 && e.date >= t).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 5) : [];
  const charges = upcoming.length ? h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'חיובים שעוד לא ירדו ', srcTag('known')),
    h('div', { class: 'rows' }, upcoming.map((e) => h('div', { class: 'erow' },
      h('div', { class: 'grow' }, h('div', { class: 'erow-t' }, e.label), h('div', { class: 'fin-meta2' }, fmtDate(e.date))),
      h('div', { class: 'erow-v money' }, h('bdi', null, fmtMoney(Math.abs(e.amount))))))),
    h('a', { class: 'link more-link', href: '#/fin/flow' }, 'כל העסקאות וההתחייבויות')) : null;

  const layerRow = (L) => {
    const pct = L.planned > 0 ? L.spent / L.planned : (L.spent > 0 ? 1 : 0);
    const over = L.spent > L.planned && L.planned > 0;
    return h('a', { class: 'lrow', href: '#/fin/budget' },
      h('div', { class: 'between' }, h('span', { class: 'erow-t' }, L.name), h('span', { class: 'nw' }, h('b', null, M(L.spent)), h('span', { class: 'muted' }, ' מתוך '), h('span', { class: 'muted' }, M(L.planned)))),
      h('div', { class: 'fin-meta2 pv' }, L.cats.length ? L.cats.slice(0, 4).join(', ') + (L.cats.length > 4 ? ' ועוד' : '') : L.desc, L.id === 'future' && L.spent === 0 && L.planned > 0 ? ' · טרם הופקד' : ''),
      progress(pct, over ? 'red' : L.id === 'future' ? 'ink' : 'blue'));
  };
  const budget = h('section', { class: 'hsec' },
    h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, 'תקציב המחזור'), h('a', { class: 'link', href: '#/fin/budget' }, 'עריכה')),
    h('div', { class: 'erow' }, h('span', { class: 'grow' }, 'יצאו עד היום'), h('span', { class: 'nw' }, h('b', { class: 'erow-v' }, M(bs.totalSpent)), h('span', { class: 'muted small' }, ' מתוך ', M(bs.totalPlanned)))),
    layers.filter((L) => L.planned > 0 || L.spent > 0).map(layerRow),
    bs.week.allowance ? h('div', { class: 'erow' }, h('span', { class: 'grow' }, h('span', { class: 'fin-meta2', style: { display: 'block', marginTop: 0 } }, 'גמישות השבוע'), h('b', null, bs.week.left >= 0 ? ['נותרו ', M(bs.week.left)] : ['חריגה של ', M(-bs.week.left)]), h('span', { class: 'muted small' }, ' מתוך ', M(bs.week.allowance))), h('span', { class: 'fin-meta2' }, `עד ${fmtDate(bs.week.end)}`)) : null);

  const link = (href, t1, sub, extra) => h('a', { class: 'erow link-row', href }, h('div', { class: 'grow' }, h('div', { class: 'erow-t' }, t1), h('div', { class: 'fin-meta2' }, sub)), extra || null, icon('chevron', 16));
  const savings = F.savingsBalance(state);
  const links = h('section', { class: 'hsec' }, h('h2', { class: 'hsec-title' }, 'פירוט'),
    h('div', { class: 'rows' },
      link('#/fin/afford', 'בדיקת רכישה', 'מה יקרה אם אקנה?'),
      link('#/fin/tx', 'עסקאות', 'חיפוש, סינון וסיווג', review ? h('span', { class: 'pill lime' }, `${review} לבדיקה`) : null),
      link('#/fin/flow', 'תזרים והתחייבויות', `${state.commitments.filter((c) => c.status === 'open').length} התחייבויות פתוחות · ${state.recurring.filter((r) => r.active).length} חיובים קבועים`),
      link('#/fin/dash', 'לוח הוצאות', 'לאן הלך הכסף: קטגוריות, מגמות, בתי עסק'),
      link('#/settings/general', 'חיסכון', [`יתרה בפועל `, M(savings), Number(state.settings.emergencyFundTarget) ? [' · יעד ', M(state.settings.emergencyFundTarget)] : '']),
      link('#/fin/import', 'ייבוא', (store.settings().imports || [])[0] ? `אחרון ${fmtDate(new Date((store.settings().imports || [])[0].at).toISOString().slice(0, 10))}` : 'קובץ מהבנק או מהאשראי')),
    owed.length ? h('p', { class: 'fin-note' }, 'החזרים צפויים מהוצאות משותפות: ', h('span', { class: 'money' }, h('bdi', null, fmtMoney(owedSum, { decimals: true }))), ` (${owed.length}). לא נספרים ככסף עד שמתקבלים.`) : null);

  if (wide) {
    return h('div', { class: 'money-page wide' }, head,
      h('div', { class: 'mtop' }, h('div', null, forecast), h('div', null, balance, charges)),
      h('div', { class: 'mlower' }, budget, links));
  }
  return h('div', { class: 'money-page' }, head, balance, forecast, charges, budget, links);
}

// ---------- Balance update (with reconciliation of due items) ----------
export function updateBalance() {
  const state = S(); const t = today();
  const cur = F.estimatedBalance(state, t);
  openSheet('עדכון יתרת עו״ש', (api) => {
    const amt = amountInput({ class: 'input amount', placeholder: '0', autofocus: true, 'aria-label': 'יתרה בבנק' });
    const neg = h('input', { type: 'checkbox' });
    const due = [];
    // Commitments that a recorded transaction clearly paid are closed on save, without asking.
    const paid = F.paidCommitments(state, state.transactions);
    const paidIds = new Set(paid.close.map((x) => x.commitment.id));
    for (const c of state.commitments) if (c.status === 'open' && !paidIds.has(c.id) && (!c.dueDate || c.dueDate <= t)) due.push({ type: 'c', id: c.id, label: c.name, amount: c.amount, date: c.dueDate });
    const fc = F.forecast(state, { today: t, horizon: t });
    if (!fc.unknown) for (const e of fc.events) if (e.source === 'recurring') due.push({ type: 'r', id: e.id, label: e.label, amount: Math.abs(e.amount), date: e.id.split('@')[1] });
    // Entries you marked "not yet out": did they go out by now?
    for (const x of state.transactions) if (x.bankIncluded === false && !x.trashedAt && F.bankEffect(x, state) && (x.postDate || x.date) <= t) due.push({ type: 't', id: x.id, label: x.merchant || F.KINDS[x.kind]?.label || 'תנועה', amount: x.amount, date: x.date });
    // Every charge that was due since the last balance must be answered: already out, or not yet.
    // Left unanswered, it would silently count a second time.
    const checks = due.map((d) => { const c = { d, v: null }; c.el = seg([['yes', 'כבר ירד'], ['no', 'עוד לא']], null, (v) => { c.v = v; err.hidden = true; }); return c; });
    const err = h('div', { class: 'notice red', hidden: true });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      let v = num(amt.value);
      if (v == null || Number.isNaN(v)) { err.textContent = 'נא להזין את היתרה כפי שמופיעה בבנק'; err.hidden = false; return; }
      if (neg.checked) v = -Math.abs(v);
      if (checks.some((c) => !c.v)) { err.textContent = 'נא לסמן לכל חיוב ברשימה אם הוא כבר ירד מהחשבון'; err.hidden = false; return; }
      await store.put('anchors', { id: uid('a'), amount: v, at: Date.now() }, { logText: `עודכנה יתרת עו״ש: ${fmtMoney(v)}` });
      for (const { commitment, tx } of paid.close) await store.put('commitments', { ...commitment, status: 'paid', paidAt: Date.now(), paidByTx: tx.id }, { logText: `נסגרה התחייבות ששולמה: ${commitment.name}` });
      for (const { d, v: ans } of checks) {
        if (ans === 'no' && d.type === 't') { const x = store.get('transactions', d.id); if (x) await store.put('transactions', { ...x, inBalAt: Date.now() + 1 }); continue; }
        if (ans !== 'yes') continue;
        if (d.type === 'c') { const c = store.get('commitments', d.id); await store.put('commitments', { ...c, status: 'paid', paidAt: Date.now() }); }
        else if (d.type === 't') { const x = store.get('transactions', d.id); if (x) await store.put('transactions', { ...x, bankIncluded: true, inBalAt: Date.now() }); }
        else await store.put('marks', { id: d.id, done: true });
      }
      api.close(); toast('היתרה עודכנה', { plant: 'success' });
    } }, err,
      h('p', { class: 'muted small', style: { marginTop: 0 } }, 'הקלד את היתרה שמופיעה עכשיו באפליקציית הבנק. תנועות שכבר ירדו כלולות בה.'),
      cur ? h('div', { class: 'small muted mb' }, `היתרה המשוערת כרגע: ${fmtMoney(cur.balance)}`) : null,
      h('div', { class: 'field' }, amt), h('label', { class: 'check' }, neg, h('span', null, 'היתרה במינוס')),
      checks.length ? h('div', { class: 'card glass mt', style: { padding: '12px 14px' } }, h('h2', null, 'מה מאלה כבר ירד מהחשבון?'),
        h('p', { class: 'tiny muted', style: { marginTop: 0 } }, 'החיובים האלה היו אמורים לרדת מאז העדכון הקודם. בדוק באפליקציית הבנק וסמן כל אחד, כדי שלא ייספר פעמיים.'),
        checks.map(({ d, el }) => h('div', { style: { margin: '10px 0' } }, h('div', { class: 'small', style: { marginBottom: '6px' } }, `${d.label} · ${fmtMoney(d.amount)}${d.date ? ' · ' + fmtDate(d.date) : ''}`), el))) : null,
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
    [topbar('תקציב', { sub: `מחזור ${fmtDate(bs.cycle.start)} עד ${fmtDate(bs.cycle.end, { year: true })}`,
      actions: [h('button', { class: 'btn small secondary', onclick: () => budgetEditor(bs.cycle.key) }, 'עריכת תקציב')] }), finTabs('budget')],
    planSection(),
    h('div', { class: 'grid2 mb' },
      h('div', { class: 'card glass' }, h('h2', null, 'נותר החודש'), h('div', { class: `mid ${bs.totalLeft < 0 ? 'neg' : ''}` }, money(bs.totalLeft)), h('div', { class: 'tiny muted' }, `${fmtMoney(bs.totalSpent)} מתוך ${fmtMoney(bs.totalPlanned)}`)),
      h('div', { class: 'card glass' }, h('h2', null, 'נותר השבוע'), h('div', { class: `mid ${bs.week.left < 0 ? 'neg' : ''}` }, money(bs.week.left)), h('div', { class: 'tiny muted' }, `${fmtDate(bs.week.start)}-${fmtDate(bs.week.end)} · מסגרת ${fmtMoney(bs.week.allowance)}`))),
    bs.uncategorised ? h('a', { class: 'notice amber mb', href: '#/fin/tx?filter=uncat', style: { display: 'block', textDecoration: 'none' } }, `${fmtMoney(bs.uncategorised)} בהוצאות ללא קטגוריה - לחץ לסיווג`) : null,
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
          h('div', { class: 'center' }, h('div', { class: 'title' }, `${fmtDate(cyc.start, { year: true })} - ${fmtDate(cyc.end, { year: true })}`), h('div', { class: 'tiny muted' }, saved ? 'תקציב שמור למחזור זה' : 'לפי ברירת המחדל')),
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
// Filters survive re-renders (saving a transaction must not throw you back to "all").
const txPrefs = { q: '', cat: '', method: '', period: 'cycle', view: 'all', grouped: true };
let txSelected = new Set();
export function renderTx(params) {
  const state = S();
  if (params.filter === 'review') { txPrefs.view = 'review'; txPrefs.period = 'all'; history.replaceState(null, '', '#/fin/tx'); }
  if (params.q != null) { txPrefs.q = params.q; txPrefs.view = 'all'; txPrefs.period = 'all'; history.replaceState(null, '', '#/fin/tx'); }
  if (params.filter === 'uncat') { txPrefs.view = 'uncat'; txPrefs.period = 'all'; history.replaceState(null, '', '#/fin/tx'); }
  const P = txPrefs;
  const wrap = h('div');
  const selected = txSelected;
  const listBox = h('div');
  const search = input({ type: 'search', placeholder: 'חיפוש לפי בית עסק, הערה או סכום', value: P.q, 'aria-label': 'חיפוש' });
  search.addEventListener('input', () => { P.q = search.value; draw(); });
  const catSel = select([['', 'כל הקטגוריות'], ...catOptions(state, { includeNone: false, all: true })], P.cat); catSel.addEventListener('change', () => { P.cat = catSel.value; draw(); });
  const methodSel = select([['', 'כל אמצעי התשלום'], ...methodOptions(state)], P.method); methodSel.addEventListener('change', () => { P.method = methodSel.value; draw(); });
  const periodSel = select([['cycle', 'המחזור הנוכחי'], ['prev', 'המחזור הקודם'], ['90', '90 ימים'], ['all', 'הכול']], P.period); periodSel.addEventListener('change', () => { P.period = periodSel.value; draw(); });
  const bulkBar = h('div', { class: 'card glass', hidden: true, style: { position: 'sticky', top: '8px', zIndex: 5 } });

  function filtered() {
    const t = today();
    const sd = state.settings.cycleStartDay;
    let from = null, to = null;
    if (P.period === 'cycle') { const c = F.cycleOf(t, sd); from = c.start; to = c.end; }
    if (P.period === 'prev') { const c = F.cycleByKey(F.shiftCycleKey(F.cycleOf(t, sd).key, -1), sd); from = c.start; to = c.end; }
    if (P.period === '90') from = addDays(t, -90);
    const ql = P.q.trim().toLowerCase();
    return state.transactions.filter((x) => (!from || x.date >= from) && (!to || x.date <= to) && (!P.cat || x.categoryId === P.cat) && (!P.method || x.methodId === P.method)
      && (P.view !== 'review' || x.needsReview) && (P.view !== 'uncat' || (!x.categoryId && F.KINDS[x.kind]?.budget === 1))
      && (!ql || `${x.merchant} ${x.note || ''} ${x.amount}`.toLowerCase().includes(ql)))
      .sort((a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1));
  }

  async function classifyItems(items, categoryId, { kind } = {}) {
    const out = items.map((t) => ({ ...t, ...(categoryId !== undefined ? { categoryId: categoryId || null } : {}), ...(kind ? { kind } : {}), needsReview: false }));
    await store.putMany('transactions', out, { logText: `סווגו ${out.length} עסקאות` });
    const res = categoryId ? await learn(out) : { autoClassified: 0, rulesAdded: 0, undo: null };
    const extra = res.autoClassified ? ` ועוד ${res.autoClassified} אוטומטית` : '';
    toast(`סווגו ${out.length}${extra}${res.rulesAdded ? ' · נשמר כלל לעתיד' : ''}`, { action: 'ביטול', ms: 7000, onAction: async () => { if (res.undo) await res.undo(); await store.putMany('transactions', items); } });
  }

  // Review grouped by merchant: one decision per merchant.
  function drawGroups(list) {
    const groups = new Map();
    for (const x of list) {
      const key = meaningful(x.merchant) ? F.normMerchant(String(x.merchant).replace(/\d+/g, '')) : `__${x.id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    }
    const arr = [...groups.values()].sort((a, b) => b.length - a.length || b.reduce((s, t) => s + t.amount, 0) - a.reduce((s, t) => s + t.amount, 0));
    const withSuggestion = arr.map((g) => ({ g, sug: F.KINDS[g[0].kind]?.budget ? suggestFor(g, state) : null }));
    const acceptable = withSuggestion.filter((x) => x.sug);
    const out = [
      h('div', { class: 'card glass' },
        h('div', { class: 'between wrap' }, h('div', null, h('div', { class: 'title' }, `${list.length} עסקאות ב-${arr.length} קבוצות`), h('div', { class: 'tiny muted' }, 'החלטה אחת לכל בית עסק. המערכת לומדת ומסווגת לבד בפעם הבאה.')),
          acceptable.length ? h('button', { class: 'btn small', onclick: async () => {
            const n = acceptable.reduce((a, x) => a + x.g.length, 0);
            if (!(await confirmDialog({ title: 'אישור כל ההצעות', text: `${acceptable.length} קבוצות (${n} עסקאות) יסווגו לפי ההצעה שמופיעה ליד כל אחת, וייווצרו כללים לעתיד. אפשר לבטל.`, confirm: 'אישור הכול' }))) return;
            const all = []; for (const { g, sug } of acceptable) for (const t of g) all.push({ ...t, categoryId: sug.categoryId, needsReview: false });
            const before = acceptable.flatMap((x) => x.g);
            await store.putMany('transactions', all, { logText: `אושרו ${all.length} הצעות סיווג` });
            const res = await learn(all);
            toast(`סווגו ${all.length}${res.autoClassified ? ` ועוד ${res.autoClassified}` : ''}`, { privateText: 'התקציב הועבר למחזור הזה', action: 'ביטול', ms: 8000, onAction: async () => { await res.undo(); await store.putMany('transactions', before); } });
          } }, `אישור כל ההצעות (${acceptable.length})`) : null)),
    ];
    for (const { g, sug } of withSuggestion) {
      const x = g[0];
      const k = F.KINDS[x.kind] || F.KINDS.expense;
      const total = g.reduce((a, t) => a + t.amount, 0);
      const budgetable = !!k.budget;
      const cs = withNewCategory(select(catOptions(state), sug?.categoryId || x.categoryId || '', { style: { minHeight: '40px', padding: '6px 10px' }, 'aria-label': 'קטגוריה' }));
      const ks = select(Object.entries(F.KINDS).map(([kk, v]) => [kk, v.label]), x.kind, { style: { minHeight: '40px', padding: '6px 10px' }, 'aria-label': 'סוג' });
      out.push(h('div', { class: 'card glass', style: { padding: '14px 16px' } },
        h('div', { class: 'between' },
          h('button', { style: { background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer', minWidth: 0 }, onclick: () => (g.length === 1 ? quickAdd(store.get('transactions', x.id)) : groupSheet(g)) },
            h('div', { class: 'title ellipsis' }, x.merchant || k.label),
            h('div', { class: 'meta' }, `${g.length > 1 ? g.length + ' עסקאות · ' : fmtDate(x.date, { year: true }) + ' · '}${k.label}${x.issuerCategory ? ' · ' + x.issuerCategory : ''}`)),
          h('span', { class: 'money small' }, fmtMoney(total, { decimals: true }))),
        h('div', { class: 'grid2', style: { gap: '8px', marginTop: '10px' } }, budgetable ? cs : ks,
          h('div', { class: 'flex', style: { gap: '6px' } },
            h('button', { class: 'btn small', style: { flex: 1 }, onclick: () => budgetable ? classifyItems(g, cs.value || null) : classifyItems(g, undefined, { kind: ks.value }) }, 'אישור'),
            h('button', { class: 'btn small secondary', onclick: () => (g.length === 1 ? quickAdd(store.get('transactions', x.id)) : groupSheet(g)) }, 'פירוט'))),
        sug ? h('div', { class: 'tiny muted', style: { marginTop: '6px' } }, `הצעה: ${catName(state, sug.categoryId)} · ${sug.why}`) : null));
    }
    if (!arr.length) out.push(empty('אין עסקאות לבדיקה. הכול מסווג.'));
    return out;
  }
  function groupSheet(g) {
    openSheet(g[0].merchant || 'עסקאות', () => h('div', { class: 'card glass list', style: { padding: 0 } }, g.map((x) => h('button', { class: 'row', onclick: () => quickAdd(store.get('transactions', x.id)) },
      h('div', { class: 'grow' }, h('div', { class: 'title small' }, fmtDate(x.date, { year: true })), h('div', { class: 'meta' }, x.categoryId ? catName(state, x.categoryId) : 'ללא קטגוריה')),
      h('span', { class: 'money' }, fmtMoney(x.amount, { decimals: true }))))));
  }

  function draw() {
    const list = filtered();
    if (P.view === 'review' && P.grouped) { listBox.replaceChildren(...drawGroups(list)); return; }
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
          h('div', { class: 'meta ellipsis' }, [x.splits?.length ? `מפוצל: ${x.splits.map((sp) => catName(state, sp.categoryId)).join(' + ')}` : x.categoryId ? catName(state, x.categoryId) : (k.budget ? 'ללא קטגוריה' : k.label), methodName(state, x.methodId), x.installments > 1 ? `${x.installmentNo ? x.installmentNo + '/' : ''}${x.installments} תשלומים` : null, x.personalShare != null && x.personalShare !== '' ? `חלקי ${fmtMoney(x.personalShare)}` : null].filter(Boolean).join(' · '),
            x.needsReview ? h('span', { class: 'pill amber', style: { marginInlineStart: '6px' } }, 'דורש תשומת לב') : x.autoCat ? h('span', { class: 'pill', style: { marginInlineStart: '6px' } }, 'סיווג משוער') : x.pending ? h('span', { class: 'pill', style: { marginInlineStart: '6px' } }, 'זמנית') : null)),
        h('div', { class: 'end' }, h('span', { class: `money ${sign > 0 ? 'pos' : ''}` }, fmtMoney(sign * x.amount, { sign: sign > 0, decimals: true })))));
    }
    if (list.length > 400) out.push(h('p', { class: 'tiny muted center' }, 'מוצגות 400 העסקאות האחרונות. צמצם בעזרת סינון.'));
    listBox.replaceChildren(...out);
  }
  function drawBulk() {
    for (const id of [...selected]) if (!store.get('transactions', id)) selected.delete(id);
    bulkBar.hidden = !selected.size;
    if (!selected.size) return;
    const cs = withNewCategory(select(catOptions(state), ''));
    bulkBar.replaceChildren(h('div', { class: 'between wrap' }, h('strong', null, `${selected.size} נבחרו`),
      h('div', { class: 'flex wrap' }, cs,
        h('button', { class: 'btn small', onclick: async () => { const items = [...selected].map((id) => store.get('transactions', id)); selected.clear(); await classifyItems(items, cs.value || null); } }, 'סיווג'),
        h('button', { class: 'btn small secondary', onclick: async () => { const items = [...selected].map((id) => ({ ...store.get('transactions', id), needsReview: false })); selected.clear(); await store.putMany('transactions', items); toast(`${items.length} סומנו כנבדקו`); } }, 'נבדק, בלי שינוי'),
        h('button', { class: 'btn small secondary', onclick: async () => {
          const ids = [...selected];
          for (const id of ids) await store.trash('transactions', id);
          selected.clear(); toast(`${ids.length} עסקאות הועברו לסל`, { action: 'ביטול', onAction: () => ids.forEach((id) => store.untrash('transactions', id)) });
        } }, 'מחיקה'),
        h('button', { class: 'btn small ghost', onclick: () => { selected.clear(); draw(); drawBulk(); } }, 'ביטול'))));
  }
  const review = state.transactions.filter((x) => x.needsReview).length;
  if (P.view === 'review' && !review) P.view = 'all';
  append(wrap,
    topbar('עסקאות', { actions: [h('button', { class: 'btn small primary', onclick: () => quickAdd() }, 'הוספה')] }), finTabs('tx'),
    review ? h('div', { class: 'mb' }, seg([['all', 'הכול'], ['review', `לבדיקה (${review})`]], P.view === 'review' ? 'review' : 'all', (v) => { P.view = v; if (v === 'review') P.period = 'all'; periodSel.value = P.period; refreshTop(); draw(); })) : null,
    P.view === 'uncat' ? h('div', { class: 'notice amber mb' }, 'מוצגות הוצאות ללא קטגוריה. ', h('a', { href: '#/fin/tx', onclick: () => { P.view = 'all'; } }, 'הצג הכול')) : null,
    h('div', { 'data-review-opts': '' }),
    h('div', { class: 'field' }, search),
    h('div', { class: 'grid2 mb' }, catSel, periodSel), h('div', { class: 'mb' }, methodSel),
    bulkBar, listBox);
  function refreshTop() {
    const box = wrap.querySelector('[data-review-opts]');
    box.replaceChildren(P.view === 'review' ? h('div', { class: 'mb' }, seg([['groups', 'לפי בית עסק'], ['list', 'רשימה']], P.grouped ? 'groups' : 'list', (v) => { P.grouped = v === 'groups'; draw(); })) : null);
  }
  refreshTop();
  draw();
  drawBulk();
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
  if (fc.unknown) return h('div', null, topbar('תזרים'), finTabs('flow'), empty('כדי לחשב תחזית צריך יתרת פתיחה מהבנק.', h('button', { class: 'btn', onclick: () => updateBalance() }, 'הזנת יתרה')));
  const visibleEvents = fc.events.filter((e) => e.source !== 'estimate');
  const estTotal = fc.events.filter((e) => e.source === 'estimate').reduce((a, e) => a + e.amount, 0);
  const end = fc.series.at(-1);
  return h('div', null, topbar('תזרים מזומנים', { sub: 'הזמן מתקדם משמאל לימין' }), finTabs('flow'), controls,
    h('section', { class: 'card glass' },
      h('div', { class: 'grid2' },
        h('div', null, h('h2', null, 'יתרה משוערת היום'), h('div', { class: `mid ${fc.start.balance < 0 ? 'neg' : ''}` }, money(fc.start.balance))),
        h('div', null, h('h2', null, `צפי ל-${fmtDate(end.date)}`), h('div', { class: `mid ${end.balance < 0 ? 'neg' : ''}` }, money(end.balance)))),
      h('div', { class: 'mt' }, forecastChart(fc.series, { limit: fc.limit, marks: visibleEvents.filter((e) => Math.abs(e.amount) >= 300).slice(0, 8).map((e) => ({ date: e.date, label: `${e.label} ${fmtMoney(e.amount)}` })), aria: 'תחזית יתרה לפי יום' })),
      h('div', { class: 'chart-cap' }, h('span', null, `משמאל לימין: ${fmtDate(fc.series[0].date)} עד ${fmtDate(end.date)}`), fc.limit ? h('span', null, 'קו אדום מקווקו: מסגרת המינוס') : null),
      h('div', { class: 'stack mt' },
        h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'הנקודה הנמוכה'), h('span', null, money(fc.min.balance), ` · ${fmtDate(fc.min.date)}`)),
        fc.beforeSalary ? h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'יתרה ערב המשכורת'), money(fc.beforeSalary.endBalance)) : null,
        h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'יציאה מהמינוס'), h('span', null, fc.exitOverdraft === 'none' ? 'לא במינוס בטווח' : fc.exitOverdraft ? `צפויה ב-${fmtDate(fc.exitOverdraft, { year: true })}` : 'לא בטווח התחזית')),
        flowPrefs.est ? h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'אומדן צריכה בטווח'), money(estTotal)) : null),
      fc.overLimit ? h('div', { class: 'notice red mt small' }, `אזהרה: היתרה צפויה לחרוג ממסגרת המינוס (${fmtMoney(fc.limit)}) ב-${fmtDate(fc.overLimit.date)}.`) : null,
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
  return h('div', null, topbar('התחייבויות וחיובים קבועים'), finTabs('commit'),
    h('div', { class: 'section-title between' }, h('span', null, 'התחייבויות חד-פעמיות פתוחות'), h('button', { class: 'btn small secondary', onclick: () => commitmentSheet(null) }, 'הוספה')),
    open.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, open.map((c) => h('div', { class: 'row' },
      h('button', { class: 'grow', style: { background: 'none', border: 0, textAlign: 'right', padding: 0, cursor: 'pointer' }, onclick: () => commitmentSheet(c) },
        h('div', { class: 'title' }, c.name), h('div', { class: 'meta' }, c.dueDate ? (c.dueDate < t ? `באיחור · ${fmtDate(c.dueDate)}` : fmtDate(c.dueDate, { year: true })) : 'ללא תאריך', ` · ${methodName(state, c.methodId)}`)),
      h('span', { class: `money ${c.kind === 'income' ? 'pos' : ''}` }, fmtMoney(c.kind === 'income' ? c.amount : -c.amount)),
      h('button', { class: 'btn small secondary', onclick: async () => { await store.put('commitments', { ...c, status: 'paid', paidAt: Date.now() }, { logText: `סומן כשולם: ${c.name}` }); toast('סומן כשולם - לא ייספר שוב בתחזית', { action: 'ביטול', onAction: () => store.put('commitments', { ...c, status: 'open' }) }); } }, 'שולם')))) : empty('אין התחייבויות פתוחות.'),
    h('div', { class: 'section-title between' }, h('span', null, 'הכנסות וחיובים קבועים'), h('button', { class: 'btn small secondary', onclick: () => recurringSheet(null) }, 'הוספה')),
    rec.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, rec.map((r) => h('button', { class: 'row', onclick: () => recurringSheet(r) },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, r.name, !r.active ? h('span', { class: 'pill', style: { marginInlineStart: '6px' } }, 'מושהה') : null),
        h('div', { class: 'meta' }, `${r.everyMonths > 1 ? `כל ${r.everyMonths} חודשים` : 'כל חודש'} ב-${r.day} · ${methodName(state, r.methodId)}${r.endDate ? ` · עד ${fmtDate(r.endDate, { year: true })}` : ''}${r.estimated ? ' · סכום משוער' : ''}`)),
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
      h('div', { class: 'grid2' }, field('החל מ-', start), field('עד (אופציונלי)', end)),
      field('אמצעי תשלום / חשבון', method), field('קטגוריה', cat),
      checkbox('פעיל', active, (v) => { active = v; }),
      checkbox('הסכום משוער (חשבון משתנה)', estimated, (v) => { estimated = v; }),
      checkbox('זו המשכורת (קובעת את "ימים עד המשכורת")', isSalary, (v) => { isSalary = v; }),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        r0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.trash('recurring', r0.id); toast('הועבר לסל', { action: 'ביטול', onAction: () => store.untrash('recurring', r0.id) }); } }, 'מחיקה') : null));
  });
}

// ---------- Can I afford it? ----------
// The purchase against the plan: spending capacity before and after, and how many cycles it would
// delay leaving the overdraft (none if the plan's buffer covers it).
function planImpact(state, t, { amount, categoryId, date, methodId, installments }) {
  const plan = P.buildPlan(state, t);
  const before = P.spendingCapacity(state, t, plan);
  if (before.status !== 'ok') return null;
  const n = Math.max(1, installments || 1);
  const probe = { id: 'probe', kind: 'expense', amount, categoryId: categoryId || null, date: date || t, methodId, installments: n, createdAt: Date.now(), bankIncluded: false };
  const s2 = { ...state, transactions: [...state.transactions, probe] };
  const after = P.spendingCapacity(s2, t, P.buildPlan(s2, t));
  let delay = null;
  if (plan.status === 'ok' && plan.inOverdraft && plan.reduce > 0) {
    const cost = amount; // the whole price leaves your money, even when paid in installments
    delay = cost <= plan.buffer ? 0 : Math.ceil((cost - plan.buffer) / plan.reduce);
  }
  return { capBefore: before.amount, capAfter: after.status === 'ok' ? after.amount : 0, delay, reduce: plan.reduce };
}

export function renderAfford() {
  const state = S(); const t = today();
  const wide = matchMedia('(min-width: 960px)').matches;
  const st = { amount: null, cat: null, method: null, when: 'today', date: t, inst: 1, note: '' };
  const variable = state.categories.filter((c) => !c.archived && c.group !== 'fixed');
  const bsNow = F.budgetSummary(state, t);
  const top = variable.slice().sort((a, b) => (bsNow.rows.find((r) => r.id === b.id)?.spent || 0) - (bsNow.rows.find((r) => r.id === a.id)?.spent || 0)).slice(0, 3);
  st.cat = top.find((c) => !c.essential)?.id || top[0]?.id || state.categories[0]?.id || null;
  const credit = state.methods.find((m) => m.type === 'credit'), debit = state.methods.find((m) => m.type === 'debit' || m.type === 'bank');
  st.method = state.settings.favorites?.methodId || credit?.id || state.methods[0]?.id;

  // Pill groups (v3): one choice, selected = filled blue. Same state as before.
  const pills = (opts, cur, onPick, label) => {
    const box = h('div', { class: 'pills', role: 'radiogroup', 'aria-label': label });
    const draw = (v) => box.replaceChildren(...opts.map(([val, text]) => h('button', { type: 'button', class: 'pill-btn', role: 'radio', 'aria-checked': String(v === val), onclick: () => { draw(val); onPick(val); } }, text)));
    draw(cur); box.redraw = draw; return box;
  };

  const amount = h('input', { class: 'amount-big', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', 'aria-label': 'סכום הרכישה בשקלים' });
  const note = input({ placeholder: 'תיאור (לא חובה)', 'aria-label': 'תיאור', class: 'input quiet-input' });
  const otherCat = select([['', 'אחר…'], ...catOptions(state, { includeNone: false }).filter(([id]) => !top.some((c) => c.id === id))], '', { class: 'pill-select', 'aria-label': 'קטגוריה אחרת' });
  const catPills = pills(top.map((c) => [c.id, c.name]), st.cat, (v) => { st.cat = v; otherCat.value = ''; otherCat.classList.remove('on'); run(); }, 'קטגוריה');
  otherCat.addEventListener('change', () => { if (otherCat.value) { st.cat = otherCat.value; catPills.redraw(null); otherCat.classList.add('on'); run(); } });
  const methodOpts = state.methods.filter((m) => !m.archived).map((m) => [m.id, m.name]);
  if (!methodOpts.some(([id]) => id === st.method)) st.method = methodOpts[0]?.[0];
  const methodCtl = methodOpts.length >= 1
    ? pills(methodOpts, st.method, (v) => { st.method = v; instWrap.style.display = F.methodType(S(), v) === 'credit' ? '' : 'none'; run(); }, 'אמצעי תשלום')
    : select(methodOptions(state), st.method);
  if (methodCtl.tagName === 'SELECT') methodCtl.addEventListener('change', () => { st.method = methodCtl.value; run(); });
  const dateIn = input({ type: 'date', value: t, style: { display: 'none', marginTop: '10px', maxWidth: '220px' } });
  const whenCtl = pills([['today', 'היום'], ['other', 'תאריך אחר']], 'today', (v) => { st.when = v; dateIn.style.display = v === 'other' ? '' : 'none'; st.date = v === 'other' ? (dateIn.value || t) : t; run(); }, 'מתי');
  dateIn.addEventListener('change', () => { st.date = dateIn.value || t; run(); });
  const instVal = h('span', { class: 'num inst-v' }, '1');
  const step = (d) => { st.inst = Math.max(1, Math.min(36, st.inst + d)); instVal.textContent = String(st.inst); run(); };
  const instWrap = h('div', { class: 'erow', style: { display: F.methodType(state, st.method) === 'credit' ? '' : 'none' } }, h('span', { class: 'grow' }, 'תשלומים'),
    h('span', { class: 'flex' }, h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'פחות תשלומים', onclick: () => step(-1) }, '-'), instVal, h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'יותר תשלומים', onclick: () => step(1) }, '+')));

  const result = h('section', { class: 'afford-result', 'aria-live': 'polite' });
  // The figure is created once and kept, so typing does not restart its entry.
  let fig = null;
  const M = (v) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v)));
  const cmp = (label, before, after, noteText, bad) => h('div', { class: 'cmp' },
    h('span', { class: 'cmp-l' }, label),
    h('span', { class: 'cmp-v' }, before === '' ? null : [h('span', { class: 'b' }, before), h('span', { class: 'arr', 'aria-label': 'אחרי הרכישה' }, ' → ')], h('b', { class: bad ? 'neg' : 'a' }, after)),
    noteText ? h('span', { class: 'cmp-n' }, noteText) : null);
  function run() {
    const a = num(amount.value);
    if (!a || a <= 0) { result.replaceChildren(h('p', { class: 'fin-note' }, 'הקלד סכום כדי לראות את ההשפעה על התזרים, על התקציב ועל המחזור הבא.')); return; }
    const state2 = S();
    const r = F.affordCheck(state2, t, { amount: a, categoryId: st.cat, date: st.date, methodId: st.method, installments: st.inst });
    const tone = r.tone === 'ok' ? 'ok' : r.tone === 'danger' ? 'danger' : r.tone === 'warn' ? 'warn' : 'info';
    const rows = [];
    const focus = (el, on) => { if (on) el.classList.add('focus'); return el; };
    if (r.freeBefore != null) rows.push(focus(cmp(`פנוי עד המשכורת${r.salary ? ` (${fmtDate(r.salary.date)})` : ''}`, M(r.freeBefore), M(r.freeAfter), r.freeBefore === r.freeAfter && r.hitsNextCycle ? 'החיוב יורד אחרי המשכורת' : null, r.freeAfter < 0 && r.freeBefore >= 0), !(r.hitsNextCycle && r.nextAfter)));
    if (r.nextBefore && r.nextAfter && r.hitsNextCycle) rows.push(focus(cmp(`פנוי במחזור הבא (${fmtDate(r.nextBefore.from)} עד ${fmtDate(r.nextBefore.to)})`, M(r.nextBefore.free), M(r.nextAfter.free), 'לפי המשכורת, החיובים הקבועים והאומדן, כולל חיוב הכרטיס', r.nextAfter.free < 0), true));
    if (r.category) rows.push(cmp(['נותר בתקציב ', h('span', { class: 'pv' }, r.category.name)], M(r.catLeftBefore), M(r.catLeftAfter), r.catLeftAfter < 0 ? 'חריגה מהתכנון' : null, r.catLeftAfter < 0));
    // Effect on the plan: what can still be spent until the salary, and the way out of the overdraft.
    const pi = planImpact(state2, t, { amount: a, categoryId: st.cat, date: st.date, methodId: st.method, installments: st.inst });
    if (pi) {
      rows.push(cmp('אפשר להוציא עד המשכורת', M(pi.capBefore), M(pi.capAfter), pi.capAfter <= 0 ? 'לא נשאר מרווח במחזור הזה' : null, pi.capAfter <= 0));
      if (pi.delay != null) rows.push(cmp('יציאה מהמינוס', '', pi.delay === 0 ? 'בלי שינוי: נכנס בכרית שבתוכנית' : `מתעכבת בכ-${pi.delay} ${pi.delay === 1 ? 'מחזור' : 'מחזורים'}`, pi.delay > 0 ? `לפי צמצום מתוכנן של ${fmtMoney(pi.reduce)} בכל מחזור` : null, pi.delay > 0));
    }
    if (r.charges.length > 1) {
      const later = r.charges.filter((c) => !r.nextBefore || c.date > r.nextBefore.to);
      if (later.length) rows.push(cmp('גם במחזורים שאחריו', '', [M(later[0].amount), later.length > 1 ? ` בכל חודש, ${later.length} חיובים עד ${fmtDate(later[later.length - 1].date)}` : ` ב-${fmtDate(later[0].date)}`], 'כל תשלום יורד במחזור שלו. התחזית של המחזורים האלה תלויה בהכנסות ובחיובים שעוד לא ידועים.'));
    }
    if (r.charges.length) rows.push(cmp(r.charges.length > 1 ? `${r.charges.length} חיובים` : 'מתי יורד מהחשבון', '', r.charges.length > 1 ? [M(r.charges[0].amount), ` × ${r.charges.length}, החל מ-${fmtDate(r.charges[0].date)}`] : fmtDate(r.charges[0].date), r.methodType === 'credit' && r.bank?.creditTimingUnknown ? 'יום החיוב של הכרטיס לא הוגדר, ולכן הונח שהרכישה יורדת מיד.' : null));
    // The verdict shows the engine's own conclusion; the big number is what is left until salary after the purchase.
    if (!fig) fig = plant('purchase', { motion: 'enter' });
    // Lead with the cycle the charge actually lands in (a card purchase can hit the next cycle).
    const next = r.hitsNextCycle && r.nextAfter;
    const big = next ? r.nextAfter.free : r.freeAfter != null ? r.freeAfter : null;
    const cycleTag = next ? `משפיע על המחזור הבא · ${fmtDate(r.nextBefore.from)} עד ${fmtDate(r.nextBefore.to)}` : r.salary ? `משפיע על המחזור הנוכחי · עד ${fmtDate(r.salary.date)}` : null;
    const bigLabel = next ? 'במחזור הבא יישארו, אחרי הרכישה' : 'אחרי הרכישה יישארו עד המשכורת';
    result.replaceChildren(
      h('div', { class: `verdict3 ${tone}` },
        h('div', { class: 'v-text' },
          cycleTag ? h('div', { class: 'cycle-tag' }, cycleTag) : null,
          h('div', { class: 'v-title pv' }, r.title),
          big != null ? [h('div', { class: 'v-sub' }, bigLabel), h('div', { class: 'v-amt money' }, h('bdi', null, fmtMoney(big)))] : null,
          r.detail ? h('p', { class: 'v-detail' }, r.detail) : null),
        h('div', { class: 'v-fig' }, fig)),
      rows.length ? h('div', { class: 'rows cmp-rows' }, rows) : null,
      r.rebalance ? h('div', { class: 'erow rebalance' },
        h('span', { class: 'grow small' }, 'אפשר להעביר ', M(r.rebalance.amount), ' מ"', h('span', { class: 'pv' }, r.rebalance.fromName), '" (נותרו ', M(r.rebalance.fromLeft), '). החיוני לא נפגע.'),
        h('button', { class: 'btn small outline', type: 'button', onclick: () => transferBudget(r.rebalance, st.cat, run) }, 'העברת תקציב')) : null,
      h('p', { class: 'fin-meta2' }, 'התחזית כוללת אומדן הוצאות לפי התקציב. ההחלטה שלך.'),
      h('button', { class: 'btn-ink', type: 'button', onclick: () => quickAdd(null, { amount: a, categoryId: st.cat, methodId: st.method, date: st.date, installments: st.inst, merchant: note.value.trim() || undefined }) }, 'רישום הרכישה'),
      h('a', { class: 'link not-now', href: '#/fin' }, 'לא עכשיו'));
  }
  amount.addEventListener('input', run);
  run();
  const lab = (text) => h('div', { class: 'fin-label' }, text);
  const form = h('section', { class: 'afford-form' },
    lab('סכום הרכישה'),
    h('label', { class: 'amount-line' }, amount, h('span', { class: 'cur', 'aria-hidden': 'true' }, '₪')),
    note,
    lab('אמצעי תשלום'), methodCtl, instWrap,
    lab('מתי'), whenCtl, dateIn,
    lab('קטגוריה'), h('div', { class: 'pills-row' }, catPills, otherCat));
  const head = h('header', { class: 'page-head' }, h('h1', null, 'בדיקת רכישה'), h('div', { class: 'fin-meta2' }, 'בדיקה בלבד. שום דבר לא נרשם עד שתאשר.'));
  setTimeout(() => { if (!matchMedia('(pointer: coarse)').matches) amount.focus(); }, 50);
  if (wide) return h('div', { class: 'afford-page wide' }, head, h('div', { class: 'mtop' }, form, result));
  return h('div', { class: 'afford-page' }, head, form, result);
}

// Move budget between categories for the current cycle only, after the user taps; with undo.
async function transferBudget(rb, toId, after) {
  const state = S();
  const { items, rollover } = F.budgetFor(state, rb.cycleKey);
  const prev = { items: { ...items }, rollover: { ...rollover } };
  items[rb.fromId] = Math.max(0, (Number(items[rb.fromId]) || 0) - rb.amount);
  items[toId] = (Number(items[toId]) || 0) + rb.amount;
  await store.put('budgets', { id: rb.cycleKey, items, rollover }, { logText: `הועברו ${fmtMoney(rb.amount)} בתקציב המחזור מ"${rb.fromName}"` });
  toast(`הועברו ${fmtMoney(rb.amount)} מ"${rb.fromName}" למחזור הזה`, { action: 'ביטול', ms: 8000, onAction: async () => { await store.put('budgets', { id: rb.cycleKey, ...prev }, { logText: 'בוטלה העברת תקציב' }); after(); } });
  after();
}

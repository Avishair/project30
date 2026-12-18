// Quick expense entry + full transaction editor (same sheet).
import * as store from '../data/store.js';
import { KINDS, normMerchant, classify, methodType, occurrences, occurrenceKey, recurringTouchesBank, bankEffect, currentAnchor, anchorDateOf, anchorLabel } from '../core/finance.js';
import { addDays } from '../core/dates.js';
import { h, openSheet, field, input, amountInput, select, seg, toast, num, fmtMoney, fmtDate, confirmDialog } from '../ui.js';
import { S, today, catOptions, withNewCategory } from './common.js';
import { uid } from '../core/model.js';
import { learn } from './smart.js';

function merchantHistory(state) {
  const m = new Map();
  const sorted = state.transactions.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const t of sorted) if (t.merchant && t.categoryId) m.set(normMerchant(t.merchant), { categoryId: t.categoryId, methodId: t.methodId, name: t.merchant });
  return m;
}
function topCategories(state, n = 6) {
  const fav = store.settings().favorites?.categoryIds || [];
  const counts = {};
  const since = addDays(today(), -60);
  for (const t of state.transactions) if (t.categoryId && t.date >= since && t.kind === 'expense') counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
  const ranked = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  const ids = [...new Set([...fav, ...ranked, ...state.categories.filter((c) => c.group === 'variable').map((c) => c.id)])];
  return ids.map((id) => state.categories.find((c) => c.id === id && !c.archived)).filter(Boolean).slice(0, n);
}

export function quickAdd(existing = null, preset = {}) {
  const state = S();
  if (!state.methods.length) {
    toast('אין עדיין אמצעי תשלום. מוסיפים אותם בהגדרות.');
    location.hash = '#/settings/methods';
    return;
  }
  const s = store.settings();
  const lastTx = state.transactions.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const tx = existing ? { ...existing } : {
    kind: 'expense', date: today(), methodId: s.favorites?.methodId || lastTx?.methodId || state.methods[0].id,
    categoryId: null, merchant: '', amount: null, source: 'manual', ...preset,
  };
  const hist = merchantHistory(state);
  let suggestedCat = null;

  return openSheet(existing ? 'עריכת עסקה' : preset.kind === 'income' ? 'הכנסה חדשה' : 'הוצאה חדשה', (api) => {
    const amount = amountInput({ class: 'input amount', placeholder: '0', 'aria-label': 'סכום בשקלים', value: tx.amount ?? '', autofocus: true });
    const merchant = input({ placeholder: 'בית עסק או תיאור', value: tx.merchant || '', list: 'merchants-dl', autocomplete: 'off' });
    const dl = h('datalist', { id: 'merchants-dl' }, [...hist.values()].slice(-80).map((x) => h('option', { value: x.name })));
    const chipsBox = h('div', { class: 'chips' });
    const catSel = withNewCategory(select(catOptions(state), tx.categoryId, { 'aria-label': 'קטגוריה' }), (cat) => { state.categories.push(cat); renderChips(); });
    const hint = h('div', { class: 'tiny muted', style: { margin: '6px 4px 0' } });
    const renderChips = () => {
      chipsBox.replaceChildren(...topCategories(state).map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(catSel.value === c.id), onclick: () => { catSel.value = c.id; renderChips(); } }, c.name)));
    };
    catSel.addEventListener('change', renderChips);
    renderChips();
    const suggest = () => {
      if (catSel.value && catSel.dataset.touched) return;
      const a = num(amount.value) || 0;
      const r = classify(merchant.value, a, state.rules);
      const hh = hist.get(normMerchant(merchant.value));
      const pick = r?.categoryId || hh?.categoryId || null;
      if (pick && !existing) { catSel.value = pick; suggestedCat = pick; renderChips(); hint.textContent = r ? 'הוצע לפי כלל סיווג' : 'הוצע לפי הוצאות קודמות'; if (r?.needsReview) hint.textContent += ' - כדאי לוודא'; }
      if (hh?.methodId && !existing && !methodTouched) setMethod(hh.methodId);
    };
    catSel.addEventListener('change', () => { catSel.dataset.touched = '1'; hint.textContent = ''; });
    merchant.addEventListener('change', suggest);
    merchant.addEventListener('blur', suggest);

    let methodTouched = false;
    let onMethod = () => {};
    let methodId = tx.methodId;
    const methodBox = h('div');
    const setMethod = (id) => { methodId = id; methodBox.replaceChildren(seg(state.methods.map((m) => [m.id, m.name]), methodId, (v) => { methodId = v; methodTouched = true; updateCredit(); onMethod(); })); updateCredit(); onMethod(); };
    const kindSel = select(Object.entries(KINDS).map(([k, v]) => [k, v.label]), tx.kind);
    const date = input({ type: 'date', value: tx.date });
    const note = input({ value: tx.note || '', placeholder: 'אופציונלי' });
    const inst = input({ type: 'number', inputmode: 'numeric', min: 1, max: 60, value: tx.installments || 1 });
    const chargeDate = input({ type: 'date', value: tx.chargeDate || '' });
    const share = amountInput({ value: tx.personalShare ?? '', placeholder: 'כל הסכום' });
    const recurring = h('input', { type: 'checkbox' });
    // Split into several categories
    let splits = Array.isArray(tx.splits) ? tx.splits.map((s) => ({ ...s })) : [];
    const splitBox = h('div');
    const target = () => { const a = num(amount.value) || 0; const sh = num(share.value); return sh != null && !Number.isNaN(sh) ? sh : a; };
    const drawSplits = () => {
      if (!splits.length) { splitBox.replaceChildren(h('button', { type: 'button', class: 'btn small secondary', onclick: () => { const t0 = target(); splits = [{ categoryId: catSel.value || '', amount: t0 ? Math.round(t0 * 50) / 100 : '' }, { categoryId: '', amount: t0 ? Math.round((t0 - Math.round(t0 * 50) / 100) * 100) / 100 : '' }]; drawSplits(); } }, 'פיצול לכמה קטגוריות')); return; }
      const sum = splits.reduce((a, s) => a + (num(s.amount) || 0), 0);
      const left = Math.round((target() - sum) * 100) / 100;
      splitBox.replaceChildren(
        h('div', { class: 'tiny muted', style: { margin: '0 4px 8px' } }, 'הסכומים הם החלק שלך בכל קטגוריה. הסכום הכולל בבנק לא משתנה.'),
        ...splits.map((s, i) => {
          const cs = select(catOptions(state, { includeNone: false }), s.categoryId, { style: { minHeight: '40px' } });
          if (!s.categoryId) { s.categoryId = cs.value; }
          cs.addEventListener('change', () => { s.categoryId = cs.value; });
          const am = amountInput({ value: s.amount ?? '', style: { maxWidth: '110px', minHeight: '40px', textAlign: 'center' } });
          am.addEventListener('input', () => { s.amount = am.value; info.textContent = remain(); });
          return h('div', { class: 'flex', style: { marginBottom: '8px' } }, cs, am, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'הסרה', onclick: () => { splits.splice(i, 1); if (splits.length === 1) splits = []; drawSplits(); } }, '×'));
        }),
        h('div', { class: 'between' }, h('button', { type: 'button', class: 'btn small ghost', onclick: () => { splits.push({ categoryId: '', amount: Math.max(0, left) || '' }); drawSplits(); } }, '+ עוד חלק'), info));
      info.textContent = remain();
    };
    const info = h('span', { class: 'tiny muted' });
    const remain = () => { const sum = splits.reduce((a, s) => a + (num(s.amount) || 0), 0); const l = Math.round((target() - sum) * 100) / 100; return l === 0 ? 'מאוזן ✓' : l > 0 ? `נותרו ${fmtMoney(l, { decimals: true })} לחלוקה` : `חריגה של ${fmtMoney(-l, { decimals: true })}`; };
    drawSplits();
    const creditBox = h('div', null, field('מספר תשלומים', inst), field('מועד חיוב (אם ידוע)', chargeDate));
    function updateCredit() { creditBox.hidden = methodType(state, methodId) !== 'credit'; }
    setMethod(methodId);

    // Is this money movement already inside the balance? Asked only when it could be: it goes
    // through the bank account and its date is on or before the day of the saved balance.
    // Guessing here is what made amounts count twice, so the user answers.
    const anchor = currentAnchor(state);
    let inBal = existing && typeof existing.bankIncluded === 'boolean' ? (existing.bankIncluded ? 'yes' : 'no') : null;
    const inBalBox = h('div', { class: 'field', hidden: true });
    const needsInBal = () => {
      if (!anchor || existing?.source?.includes('import')) return false;
      const probe = { kind: kindSel.value, methodId, amount: 1, date: date.value || today() };
      const e = bankEffect(probe, state);
      return !!e && e.date <= anchorDateOf(anchor, state.settings.timezone) && (!existing || (existing.createdAt || 0) > anchor.at || typeof existing.bankIncluded === 'boolean');
    };
    const drawInBal = () => {
      const show = needsInBal();
      inBalBox.hidden = !show;
      if (show) inBalBox.replaceChildren(h('span', null, `כבר ירד מהחשבון? (היתרה ${anchorLabel(anchor, state.settings.timezone)})`),
        seg([['yes', 'כן, כלול ביתרה'], ['no', 'עוד לא ירד']], inBal, (v) => { inBal = v; err.hidden = true; }),
        h('div', { class: 'tiny muted', style: { margin: '6px 4px 0' } }, 'כך הסכום לא יורד מהיתרה פעמיים.'));
    };
    date.addEventListener('change', drawInBal);
    kindSel.addEventListener('change', drawInBal);
    onMethod = drawInBal;
    drawInBal();
    // Changing the category of a known merchant: for this merchant always, or only this time?
    let scope = null;
    const scopeBox = h('div', { class: 'field', hidden: true });
    const otherCats = existing && existing.merchant ? new Set(state.transactions.filter((t) => t.id !== existing.id && t.categoryId && normMerchant(t.merchant) === normMerchant(existing.merchant)).map((t) => t.categoryId)) : new Set();
    const drawScope = () => {
      const changed = existing && existing.merchant && catSel.value && catSel.value !== existing.categoryId;
      scopeBox.hidden = !changed;
      if (!changed) return;
      if (scope == null && otherCats.size <= 1) scope = 'always';
      scopeBox.replaceChildren(h('span', null, 'לבית העסק הזה'), seg([['always', 'תמיד'], ['once', 'רק הפעם']], scope, (v) => { scope = v; err.hidden = true; }),
        otherCats.size > 1 ? h('div', { class: 'tiny muted', style: { margin: '6px 4px 0' } }, 'בבית העסק הזה היו בעבר קטגוריות שונות.') : null);
    };
    catSel.addEventListener('change', drawScope);
    const oneOff = h('input', { type: 'checkbox', checked: !!tx.oneOff });

    const err = h('div', { class: 'notice red', role: 'alert', hidden: true, style: { marginBottom: '12px' } });
    const save = async () => {
      const a = num(amount.value);
      if (!a || a <= 0) { err.textContent = 'נא להזין סכום'; err.hidden = false; amount.focus(); return; }
      const sh = num(share.value);
      if (Number.isNaN(sh) || (sh != null && (sh < 0 || sh > a))) { err.textContent = 'החלק האישי צריך להיות בין 0 לסכום הכולל'; err.hidden = false; return; }
      const out = {
        ...tx, amount: a, merchant: merchant.value.trim(), categoryId: catSel.value || null, methodId, kind: kindSel.value,
        date: date.value || today(), note: note.value.trim(), installments: Math.max(1, parseInt(inst.value, 10) || 1),
        chargeDate: chargeDate.value || null, personalShare: sh,
      };
      if (methodType(state, methodId) !== 'credit') { out.installments = 1; out.chargeDate = null; }
      if (!scopeBox.hidden && !scope) { err.textContent = 'נא לבחור: תמיד או רק הפעם'; err.hidden = false; return; }
      out.oneOff = oneOff.checked || undefined;
      if (needsInBal()) {
        if (!inBal) { err.textContent = 'נא לסמן אם הסכום כבר ירד מהחשבון'; err.hidden = false; inBalBox.scrollIntoView({ block: 'center' }); return; }
        out.bankIncluded = inBal === 'yes'; out.inBalAt = Date.now();
      }
      if (splits.length) {
        const parts = splits.map((s) => ({ categoryId: s.categoryId, amount: num(s.amount) })).filter((s) => s.categoryId && s.amount);
        const sum = parts.reduce((x, s) => x + s.amount, 0);
        const tgt = sh != null && !Number.isNaN(sh) ? sh : a;
        if (parts.length < 2) { err.textContent = 'בפיצול צריך לפחות שתי קטגוריות עם סכום'; err.hidden = false; return; }
        if (Math.abs(sum - tgt) > 0.01) { err.textContent = `סכומי הפיצול (${fmtMoney(sum, { decimals: true })}) צריכים להיות שווים ל-${fmtMoney(tgt, { decimals: true })}`; err.hidden = false; return; }
        out.splits = parts; out.categoryId = parts[0].categoryId;
      } else out.splits = null;
      out.needsReview = false; delete out.autoCat; // a manual save means the user checked it
      const saved = await store.put('transactions', out, { logText: existing ? `עסקה עודכנה: ${out.merchant || fmtMoney(a)}` : null });
      if (recurring.checked && !existing) {
        await store.put('recurring', { id: uid('r'), name: out.merchant || 'הוצאה חוזרת', kind: 'expense', amount: a, day: +out.date.slice(8, 10), everyMonths: 1, startDate: addDays(out.date, 1), methodId, categoryId: out.categoryId, active: true }, { logText: 'נוספה הוצאה חוזרת' });
      }
      api.close();
      afterSave(saved, existing, suggestedCat, state, scope);
    };
    const del = existing ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => {
      api.close(); await store.trash('transactions', existing.id);
      toast('העסקה הועברה לסל', { action: 'ביטול', onAction: () => store.untrash('transactions', existing.id) });
    } }, 'מחיקה') : null;

    return h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
      err,
      h('div', { class: 'field' }, amount),
      field('בית עסק / תיאור', merchant), dl,
      h('div', { class: 'field' }, h('span', null, 'קטגוריה'), chipsBox, h('div', { style: { marginTop: '8px' } }, catSel), hint),
      h('div', { class: 'field' }, h('span', null, 'אמצעי תשלום'), methodBox),
      creditBox, inBalBox, scopeBox,
      h('details', { class: 'more', open: existing ? true : null },
        h('summary', null, 'פרטים נוספים'),
        field('תאריך', date),
        field('סוג תנועה', kindSel, 'העברות, חיסכון ומתנות לא נספרים כהכנסה או כהוצאה תקציבית.'),
        field('החלק האישי שלי (בהוצאה משותפת)', share),
        h('div', { class: 'field' }, h('span', null, 'פיצול בין קטגוריות'), splitBox),
        field('הערה', note),
        h('label', { class: 'check' }, oneOff, h('span', null, 'הוצאה חד-פעמית (לא תיכנס לחישוב ההרגל)')),
        existing ? null : h('label', { class: 'check' }, recurring, h('span', null, 'זו הוצאה חוזרת (כל חודש)'))),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'), del));
  });
}

async function afterSave(saved, existing, suggestedCat, state, scope = 'always') {
  if (existing) {
    if (saved.categoryId && saved.categoryId !== existing.categoryId && scope === 'once') { toast('העסקה עודכנה. רק הפעם: בית העסק לא שונה'); return; }
    if (saved.categoryId && saved.categoryId !== existing.categoryId) {
      const res = await learn([saved], { force: true });
      toast(`העסקה עודכנה${res.autoClassified ? ` · ועוד ${res.autoClassified} מאותו בית עסק` : ''}${res.rulesAdded ? ' · נשמר כלל לעתיד' : ''}`, { action: res.autoClassified || res.rulesAdded ? 'ביטול' : null, ms: 7000, onAction: () => res.undo() });
    } else toast('העסקה עודכנה');
    return;
  }
  // Already imported? Same amount within 4 days from a bank/card file → offer to drop the new entry.
  const twin = state.transactions.find((t) => t.id !== saved.id && (t.source === 'import' || t.source === 'manual+import') && Math.round(t.amount * 100) === Math.round(saved.amount * 100) && Math.abs((new Date(t.date) - new Date(saved.date)) / 86400000) <= 4 && Math.sign(KINDS[t.kind]?.bank || 0) === Math.sign(KINDS[saved.kind]?.bank || 0));
  if (twin) {
    toast(`נשמר. ייתכן שזו "${twin.merchant || 'עסקה'}" מ-${fmtDate(twin.date)} שכבר יובאה מהקובץ.`, { privateText: 'נשמר. ייתכן שיש התאמה לרשומה קיימת', action: 'זו אותה עסקה, לבטל', ms: 10000, onAction: () => store.purge('transactions', [saved.id]) });
    return;
  }
  // Offer to link to an open commitment / scheduled payment with the same amount.
  const bank = ['bank', 'debit'].includes(methodType(state, saved.methodId));
  if (bank && saved.kind === 'expense') {
    const near = (d) => d && Math.abs((new Date(d) - new Date(saved.date)) / 86400000) <= 10;
    const c = state.commitments.find((x) => x.status === 'open' && Number(x.amount) === saved.amount && (!x.dueDate || near(x.dueDate)));
    if (c) {
      toast(`נשמר. האם זה התשלום של "${c.name}"?`, { privateText: 'נשמר. ייתכן שיש התאמה לרשומה קיימת', action: 'כן, סמן כשולם', ms: 9000, onAction: async () => {
        await store.put('commitments', { ...c, status: 'paid', paidTxId: saved.id }, { logText: `התחייבות סומנה כשולמה: ${c.name}` });
        await store.put('transactions', { ...saved, commitmentId: c.id });
      } });
      return;
    }
    for (const r of state.recurring) {
      if (!recurringTouchesBank(r, state) || r.kind !== 'expense' || Number(r.amount) !== saved.amount) continue;
      const occ = occurrences(r, addDays(saved.date, -10), addDays(saved.date, 10))[0];
      if (!occ) continue;
      const key = occurrenceKey(r, occ);
      toast(`נשמר. האם זה התשלום של "${r.name}" (${fmtDate(occ)})?`, { privateText: 'נשמר. ייתכן שיש התאמה לרשומה קיימת', action: 'כן', ms: 9000, onAction: () => store.put('transactions', { ...saved, linkKey: key }) });
      return;
    }
  }
  // Learn the merchant -> category choice silently (undo available).
  if (saved.merchant && saved.categoryId && saved.categoryId !== suggestedCat) {
    const res = await learn([saved]);
    if (res.rulesAdded || res.autoClassified) { toast(`ההוצאה נשמרה · ${res.rulesAdded ? 'בפעם הבאה תסווג אוטומטית' : ''}${res.autoClassified ? ` · סווגו עוד ${res.autoClassified}` : ''}`, { action: 'ביטול הכלל', ms: 6000, onAction: () => res.undo() }); return; }
  }
  const catName = state.categories.find((c) => c.id === saved.categoryId)?.name;
  toast(saved.kind === 'income' ? 'ההכנסה נשמרה' : saved.kind === 'expense' ? 'ההוצאה נשמרה' : 'התנועה נשמרה', {
    plant: 'success', ms: 5000, action: 'ביטול', onAction: () => store.purge('transactions', [saved.id]),
    detail: [h('span', { class: 'money' }, h('bdi', null, fmtMoney(saved.amount))), catName ? ` · ${catName}` : null] });
}

export async function confirmDelete(text) { return confirmDialog({ title: 'מחיקה', text, confirm: 'מחיקה', danger: true }); }

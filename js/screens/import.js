// Import from bank / credit card files - parsed locally in the browser.
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { fileToRows, parseDelimited, detectHeader, detectSource, buildCandidates, bankBalance, mergeImported, unmergeImported } from '../core/importer.js';
import { h, append, topbar, field, select, seg, toast, fmtMoney, fmtDate, money, confirmDialog, plant } from '../ui.js';
import { S, catOptions, methodOptions } from './common.js';
import { uid } from '../core/model.js';

const FIELD_LABELS = { date: 'תאריך עסקה', postDate: 'תאריך רישום/ערך', chargeDate: 'תאריך חיוב', merchant: 'בית עסק / תיאור', amount: 'סכום', debit: 'חובה (יציאה)', credit: 'זכות (כניסה)', notes: 'הערות', type: 'סוג עסקה', info: 'מידע נוסף (פרטי כרטיס/העברה)', category: 'קטגוריה של חברת האשראי' };

export function renderImport() {
  const state = S();
  const wrap = h('div');
  const stage = h('div');
  let rows = null, header = null, source = 'bank', methodId = null, preview = null, format = '';
  let fileBal = null, useBal = false; // the balance read from a bank file, and whether to save it

  const fileInput = h('input', { type: 'file', accept: '.csv,.txt,.xlsx,.xls,.html,text/csv', class: 'sr-only', id: 'imp-file', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = await fileToRows(f); rows = r.rows; format = r.format; afterRows(); }
    catch (ex) { toast(ex.message, { ms: 7000 }); }
    e.target.value = '';
  } });
  const paste = h('textarea', { class: 'input', placeholder: 'אפשר גם להעתיק טבלת תנועות מאתר הבנק ולהדביק כאן (כולל שורת הכותרות)', rows: 4 });

  function afterRows() {
    if (!rows || !rows.length) { toast('לא נמצאו שורות בקובץ'); return; }
    header = detectHeader(rows);
    if (!header) { header = { index: 0, map: {} }; }
    source = detectSource(header.map);
    const methodsByType = (t) => state.methods.find((m) => m.type === t)?.id;
    methodId = source === 'credit' ? methodsByType('credit') : source === 'bank' ? methodsByType('bank') : state.methods[0]?.id;
    // Columns recognised and a payment method of that type exists: straight to the summary.
    if (header.map.date != null && (header.map.amount != null || header.map.debit != null || header.map.credit != null) && source !== 'other' && methodId) buildPreview();
    else drawMapping();
  }

  function drawMapping() {
    const hdr = rows[header.index] || [];
    const colOpts = [['', '- לא קיים -'], ...hdr.map((c, i) => [String(i), c || `עמודה ${i + 1}`])];
    const mapSel = {};
    const srcSeg = seg([['bank', 'עו״ש (בנק)'], ['credit', 'כרטיס אשראי'], ['other', 'אחר']], source, (v) => { source = v; });
    const mSel = select(methodOptions(state), methodId);
    const headerRow = select(rows.slice(0, 40).map((r, i) => [String(i), `שורה ${i + 1}: ${r.slice(0, 4).join(' | ').slice(0, 60)}`]), String(header.index));
    headerRow.addEventListener('change', () => { header = detectHeader(rows.slice(+headerRow.value)) ? { ...detectHeader(rows.slice(+headerRow.value)), index: +headerRow.value } : { index: +headerRow.value, map: {} }; drawMapping(); });
    stage.replaceChildren(h('section', { class: 'card glass' },
      h('h2', null, `זוהו ${rows.length} שורות (${format.toUpperCase()})`),
      field('שורת הכותרות', headerRow),
      h('div', { class: 'field' }, h('span', null, 'סוג הקובץ'), srcSeg),
      field('אמצעי תשלום לעסקאות בקובץ', mSel, 'בקובץ עו״ש: "עו״ש". בקובץ של כרטיס אשראי: הכרטיס.'),
      h('details', { class: 'more', open: !header.map.date || !(header.map.amount != null || header.map.debit != null) ? true : null },
        h('summary', null, 'התאמת עמודות'),
        Object.entries(FIELD_LABELS).map(([f, l]) => { const s = select(colOpts, header.map[f] != null ? String(header.map[f]) : ''); mapSel[f] = s; return field(l, s); })),
      h('button', { class: 'btn block mt', onclick: () => {
        const map = {};
        for (const [f, s] of Object.entries(mapSel)) if (s.value !== '') map[f] = +s.value;
        for (const [f, v] of Object.entries(header.map)) if (!(f in mapSel) && v != null) map[f] = v; // keep auto-detected extras
        if (map.date == null || (map.amount == null && map.debit == null && map.credit == null)) return toast('חובה לבחור עמודת תאריך ועמודת סכום');
        header = { index: header.index, map };
        methodId = mSel.value;
        buildPreview();
      } }, 'תצוגה מקדימה')));
  }

  function buildPreview() {
    const st = S();
    const anchor = F.currentAnchor(st);
    const methodsByType = {}; for (const m of st.methods) if (!methodsByType[m.type]) methodsByType[m.type] = m.id;
    preview = buildCandidates(rows, { header, source, methodId, methodsByType, rules: st.rules, existing: st.transactions, recurring: st.recurring, categories: st.categories, anchorDate: anchor && source === 'bank' ? F.anchorDateOf(anchor, st.settings.timezone) : null });
    fileBal = source === 'bank' ? bankBalance(rows, header) : null;
    if (fileBal && !fileBal.error) {
      // Never replace a newer balance with an older one. Same day without a time: ask (unchecked).
      const tz = st.settings.timezone;
      const cur = anchor ? F.anchorStamp(anchor, tz) : null;
      const mine = fileBal.time ? `${fileBal.date} ${fileBal.time}` : fileBal.date;
      const older = !!cur && (fileBal.date < F.anchorDateOf(anchor, tz) || (fileBal.time && cur.length > 10 && mine < cur));
      const unsure = !!cur && !older && !fileBal.time && fileBal.date === F.anchorDateOf(anchor, tz) && !anchor.asOf;
      fileBal = { ...fileBal, older, unsure };
    }
    useBal = !!fileBal && !fileBal.error && !fileBal.older && !fileBal.unsure;
    drawPreview();
  }

  function drawPreview() {
    const st = S();
    const { candidates, errors, stats, missing } = preview;
    const catOpts = catOptions(st);
    const kindOpts = Object.entries(F.KINDS).map(([k, v]) => [k, v.label]);
    const rowEl = (c) => {
      const inc = h('input', { type: 'checkbox', checked: c.include, 'aria-label': 'לייבא', style: { width: '20px', height: '20px' }, onchange: (e) => { c.include = e.target.checked; if (!c.include && c.action !== 'update') c.action = 'skip'; else if (c.action === 'skip' && !c.duplicateOf) c.action = 'new'; } });
      const manualTx = (id) => st.transactions.find((t) => t.id === id);
      let matchCtl = null;
      if (c.match) {
        const m = c.match.ids.map(manualTx).filter(Boolean);
        const opts = [['new', 'ייבוא כעסקה חדשה'], ...m.map((t) => ['merge:' + t.id, `מיזוג עם הזנה ידנית: ${t.merchant || '-'} · ${fmtDate(t.date)}`]), ['skip', 'דילוג על השורה']];
        const ms = select(opts, c.action === 'merge' ? 'merge:' + c.match.id : c.action, { style: { minHeight: '38px', padding: '6px 10px', fontSize: '14px' } });
        ms.addEventListener('change', () => {
          const v = ms.value;
          if (v.startsWith('merge:')) { c.action = 'merge'; c.match = { ...c.match, id: v.slice(6) }; c.include = true; }
          else { c.action = v; c.include = v !== 'skip'; }
          inc.checked = c.include;
        });
        matchCtl = h('div', { style: { gridColumn: '1 / -1' } }, h('div', { class: 'tiny muted', style: { margin: '6px 0 4px' } }, c.match.confidence === 'high' ? 'העסקה הזו כבר הוזנה ידנית. היא תמוזג, בלי לספור פעמיים.' : 'ייתכן שהעסקה הזו כבר הוזנה ידנית.'), ms);
      }
      const cs = select(catOpts, c.tx.categoryId, { style: { minHeight: '38px', padding: '6px 10px', fontSize: '14px' } });
      cs.addEventListener('change', () => { c.tx.categoryId = cs.value || null; c.tx.needsReview = false; delete c.tx.autoCat; });
      const ks = select(kindOpts, c.tx.kind, { style: { minHeight: '38px', padding: '6px 10px', fontSize: '14px' } });
      ks.addEventListener('change', () => { c.tx.kind = ks.value; });
      const tag = (cls, t) => h('span', { class: `pill ${cls}`, style: { marginInlineStart: '6px' } }, t);
      return h('div', { class: 'row', style: { flexWrap: 'wrap', alignItems: 'flex-start' } }, inc,
        h('div', { class: 'grow' }, h('div', { class: 'title ellipsis pv' }, c.tx.merchant || '-'),
          h('div', { class: 'meta' }, fmtDate(c.tx.date, { year: true }), c.tx.installmentNo ? ` · תשלום ${c.tx.installmentNo}/${c.tx.installments}` : '', c.tx.pending ? ' · זמנית' : '',
            c.action === 'update' ? tag('blue', 'קיימת, תעודכן') : c.action === 'skip' && c.duplicateOf ? tag('', 'כבר קיימת') : null,
            c.match ? tag('blue', c.match.confidence === 'high' ? 'תואם להזנה ידנית' : 'אולי הוזנה ידנית') : null,
            c.tx.autoCat && c.action === 'new' ? tag('', 'סיווג משוער') : null,
            c.exception || (c.tx.needsReview && c.action === 'new') ? tag('amber', 'דורש תשומת לב') : null),
          c.action === 'new' || c.action === 'merge' ? h('div', { class: 'grid2', style: { marginTop: '8px', gap: '8px' } }, ks, cs, matchCtl) : null),
        h('div', { class: 'end' }, money(c.tx.amount, { decimals: true })));
    };
    const attention = candidates.filter((c) => c.include && (c.exception || (c.tx.needsReview && c.action === 'new')));
    const auto = candidates.filter((c) => c.action === 'new' && c.tx.autoCat).length;
    stage.replaceChildren(
      h('section', { class: 'card glass' }, h('h2', null, 'סיכום לפני ייבוא'),
        h('div', { class: 'stack small' },
          line('טווח תאריכים', stats.from ? `${fmtDate(stats.from, { year: true })} - ${fmtDate(stats.to, { year: true })}` : '-'),
          line('חדשות', stats.fresh), stats.updated ? line('קיימות שקיבלו פרטים (יעודכנו)', stats.updated) : null,
          stats.merged ? line('ימוזגו עם הזנות ידניות', stats.merged) : null, line('כבר קיימות (לא ייובאו שוב)', stats.duplicates),
          auto ? line('סיווג משוער לפי ההיסטוריה שלך', auto) : null,
          line('דורשות תשומת לב', attention.length + (missing || []).length),
          errors.length ? line('שורות שלא פוענחו', errors.length) : null),
        errors.length ? h('details', { class: 'more' }, h('summary', null, 'שורות שלא פוענחו'), errors.slice(0, 30).map((e) => h('div', { class: 'tiny muted' }, `שורה ${e.row}: ${e.reason} - ${e.text}`))) : null,
        source === 'bank' ? balanceBox() : null,
        source === 'credit' ? h('div', { class: 'notice blue small mt' }, 'עסקאות האשראי נספרות בתקציב. החיוב החודשי של הכרטיס בעו״ש נספר רק בתזרים, ולכן אין ספירה כפולה.') : null,
        h('div', { class: 'btn-row mt' },
          h('button', { class: 'btn', onclick: () => commit() }, candidates.some((c) => c.include) || !(fileBal && !fileBal.error && !fileBal.older && useBal) ? 'ייבוא' : 'עדכון היתרה מהקובץ'),
          h('button', { class: 'btn secondary', onclick: () => drawMapping() }, 'התאמת עמודות'))),
      attention.length || (missing || []).length ? h('section', { class: 'card glass' }, h('h2', null, 'דורש תשומת לב'),
        h('p', { class: 'tiny muted', style: { marginTop: 0 } }, 'כל השאר ייקלט אוטומטית. כאן רק מה שהמערכת לא יכולה להכריע בעצמה.'),
        h('div', { class: 'list', style: { padding: 0 } }, attention.slice(0, 100).map(rowEl)),
        (missing || []).length ? h('div', { class: 'notice small mt' }, `${missing.length} עסקאות שיובאו בעבר בתאריכים של הקובץ הזה לא מופיעות בו: `,
          missing.slice(0, 6).map((m) => h('div', { class: 'tiny pv' }, `${fmtDate(m.date)} · ${m.merchant || '-'} · ${fmtMoney(m.amount, { decimals: true })}${m.pending ? ' · הייתה זמנית' : ''}`)),
          h('div', { class: 'tiny', style: { marginTop: '6px' } }, 'הן לא נמחקות. אם עסקה כזו בוטלה בבנק, אפשר להעביר אותה לסל ממסך העסקאות.')) : null) : null,
      h('details', { class: 'more card glass' }, h('summary', null, `כל השורות בקובץ (${candidates.length})`),
        h('div', { class: 'list', style: { padding: 0 } }, candidates.slice(0, 500).map(rowEl)),
        candidates.length > 500 ? h('p', { class: 'tiny muted' }, 'מוצגות 500 הראשונות; כולן ייקלטו לפי הסימון.') : null));
  }
  function balanceBox() {
    if (!fileBal) return h('div', { class: 'notice small mt' }, 'בקובץ אין יתרה, ולכן היתרה לא תעודכן. אפשר לעדכן אותה ידנית ב"עדכון יתרה".');
    if (fileBal.error) return h('div', { class: 'notice red small mt' }, fileBal.error === 'mismatch' ? 'היתרה שהבנק רשם בראש הקובץ לא תואמת ליתרה שבשורות, ולכן היא לא תעודכן. כדאי להוריד את הקובץ מחדש.' : 'החשבון בשורות הקובץ לא נסגר (יתרה קודמת ועוד תנועה לא שווים ליתרה הבאה), ולכן היתרה לא תעודכן.');
    if (fileBal.older) return h('div', { class: 'notice small mt' }, `היתרה בקובץ נכונה ל-${fmtDate(fileBal.date)}, וזה לפני היתרה ששמורה כבר. היא לא תעודכן.`);
    const cb = h('input', { type: 'checkbox', checked: useBal, onchange: (e) => { useBal = e.target.checked; } });
    const unsure = fileBal.unsure ? h('div', { class: 'tiny', style: { marginTop: '6px' } }, 'היום כבר הקלדת יתרה, ובקובץ אין שעה. סמן רק אם הקובץ הורד אחרי שהקלדת.') : null;
    return h('label', { class: 'check notice blue small mt' }, cb, h('span', null, 'לעדכן את יתרת העו״ש לפי הקובץ: ', h('b', { class: 'money' }, h('bdi', null, fmtMoney(fileBal.amount, { decimals: true }))), ', נכון ל-', h('bdi', null, fmtDate(fileBal.date) + (fileBal.time ? ` ${fileBal.time}` : '')), fileBal.from === 'summary' ? ' (לפי הבנק)' : ' (לפי השורה האחרונה)', '. כל התנועות בקובץ כבר כלולות ביתרה הזו, ולא יורדו ממנה שוב.', unsure));
  }
  function line(l, v) { return h('div', { class: 'between' }, h('span', { class: 'muted' }, l), h('span', null, String(v))); }

  async function commit() {
    const chosen = preview.candidates.filter((c) => c.include && c.action !== 'skip');
    const saveBal = useBal && fileBal && !fileBal.error && !fileBal.older;
    if (!chosen.length && !saveBal) return toast('אין מה לקלוט: כל העסקאות כבר קיימות');
    // Every movement in the file is inside the file's balance.
    if (saveBal) for (const c of chosen) if (c.rowDate && c.rowDate <= fileBal.date) { c.tx.bankIncluded = true; if (c.patch) c.patch.bankIncluded = true; }
    await store.makeSnapshot('לפני ייבוא');
    const batch = uid('imp');
    const now = Date.now();
    const items = chosen.filter((c) => c.action === 'new').map((c) => ({ ...c.tx, id: uid('t'), importBatch: batch, createdAt: now }));
    const merged = [], updated = [];
    for (const c of chosen.filter((x) => x.action === 'merge')) {
      const m = store.all('transactions').find((t) => t.id === c.match.id);
      if (m && !m.importMerge) merged.push(mergeImported(m, c.tx, batch, now));
      else items.push({ ...c.tx, id: uid('t'), importBatch: batch, createdAt: now });
    }
    for (const c of chosen.filter((x) => x.action === 'update')) {
      const t = store.get('transactions', c.duplicateOf);
      if (!t) continue;
      const prev = {};
      for (const f of Object.keys(c.patch)) prev[f] = f in t ? [true, t[f]] : [false];
      updated.push({ ...t, ...c.patch, importUpdate: { batch, at: now, prev } });
    }
    const all = [...items, ...merged, ...updated];
    if (all.length) await store.putMany('transactions', all, { logText: `ייבוא: ${items.length} נוספו, ${updated.length} עודכנו, ${merged.length} מוזגו (${batch})` });
    if (saveBal) await store.put('anchors', { id: uid('a'), amount: fileBal.amount, at: now, asOf: fileBal.date, asOfTime: fileBal.time || null, source: 'import', importBatch: batch }, { logText: `עודכנה יתרת עו״ש מקובץ הבנק: ${fmtMoney(fileBal.amount)}, נכון ל-${fmtDate(fileBal.date)}` });
    // One-off commitments that these transactions clearly paid are closed (undo reopens them).
    const paid = F.paidCommitments(S(), [...items, ...merged]);
    for (const { commitment, tx } of paid.close) {
      await store.put('commitments', { ...commitment, status: 'paid', paidAt: now, paidByTx: tx.id, closedByImport: batch }, { logText: `נסגרה התחייבות ששולמה: ${commitment.name}` });
    }
    const imports = store.settings().imports || [];
    const auto = items.filter((t) => t.autoCat || (t.categoryId && !t.needsReview)).length;
    const attention = items.filter((t) => t.needsReview).length + (preview.missing || []).length + paid.unsure.length;
    const summary = { id: batch, at: now, source, methodId, multi: preview.multi || {}, count: items.length, updated: updated.length, merged: merged.length, skipped: preview.stats.duplicates, auto, closed: paid.close.length, attention, balance: saveBal ? { amount: fileBal.amount, date: fileBal.date, time: fileBal.time || null } : null, from: preview.stats.from, to: preview.stats.to };
    await store.put('settings', { ...store.settings(), imports: [summary, ...imports].slice(0, 20) });
    showSummary(summary, paid.unsure);
    drawRecent();
  }

  function showSummary(sm, unsure) {
    const l = (t, v, to) => h(to ? 'a' : 'div', { class: 'between', href: to || undefined }, h('span', { class: 'muted' }, t), h('span', null, String(v)));
    stage.replaceChildren(h('section', { class: 'card glass' },
      h('div', { class: 'fin-top' }, h('div', { class: 'grow' }, h('h2', null, sm.attention ? 'נקלט. יש מה לבדוק' : 'נקלט. אין מה לעשות'),
        h('p', { class: 'small muted', style: { marginTop: 0 } }, `${fmtDate(sm.from)} - ${fmtDate(sm.to)}`)), h('div', { class: 'imp-fig' }, plant(sm.attention ? 'tasks' : 'success', { motion: 'enter' }))),
      h('div', { class: 'stack small' },
        l('נוספו', sm.count), sm.updated ? l('עודכנו (קיבלו פרטים מהבנק)', sm.updated) : null, sm.merged ? l('מוזגו עם הזנות ידניות', sm.merged) : null,
        l('כבר היו קיימות', sm.skipped), l('סווגו אוטומטית', sm.auto), sm.closed ? l('התחייבויות שנסגרו כששולמו', sm.closed) : null,
        sm.balance ? l('יתרת העו״ש', `${fmtMoney(sm.balance.amount)} · נכון ל-${fmtDate(sm.balance.date)}${sm.balance.time ? ' ' + sm.balance.time : ''}`) : null,
        l('דורש תשומת לב', sm.attention, sm.attention ? '#/fin/tx?filter=review' : null)),
      unsure.length ? h('div', { class: 'notice small mt' }, unsure.map((u) => h('div', null, `ייתכן ש"${u.commitment.name}" שולמה (${u.txs.length} עסקאות מתאימות). אפשר לסמן במסך ההתחייבויות.`))) : null,
      h('div', { class: 'btn-row mt' }, h('a', { class: 'btn', href: '#/home' }, 'לתמונת המצב'),
        h('button', { class: 'btn secondary', onclick: () => undoImport(sm.id).then(() => { location.hash = '#/fin/import?t=' + Date.now(); }) }, 'ביטול הייבוא'))));
    window.scrollTo(0, 0);
  }

  const recent = h('div');
  function drawRecent() {
    const imports = store.settings().imports || [];
    recent.replaceChildren(...(imports.length ? [h('div', { class: 'section-title' }, 'ייבואים אחרונים'), h('div', { class: 'card glass list', style: { padding: 0 } }, imports.map((im) => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, `${im.count} נוספו${im.updated ? ` · ${im.updated} עודכנו` : ''}${im.balance ? ' · יתרה' : ''}`), h('div', { class: 'meta' }, `${new Date(im.at).toLocaleString('he-IL')}${im.from ? ` · ${fmtDate(im.from)}-${fmtDate(im.to)}` : ''}`)),
      h('button', { class: 'btn small secondary', onclick: async () => { if (await confirmDialog({ title: 'ביטול ייבוא', text: 'העסקאות שנוספו יועברו לסל, והעדכונים, המיזוגים, היתרה וההתחייבויות שנסגרו יחזרו למצב הקודם.', confirm: 'ביטול הייבוא', danger: true })) { await undoImport(im.id); drawRecent(); } } }, 'ביטול'))))] : []));
  }
  append(wrap, 
    topbar('ייבוא עסקאות', { back: '#/fin', sub: 'הקובץ מפוענח במכשיר בלבד' }),
    h('div', { class: 'notice green small mb' }, 'הקובץ מפוענח כאן במכשיר. שום קובץ לא נשלח לשרת. רק העסקאות עצמן נשמרות, מוצפנות.'),
    h('section', { class: 'card glass' },
      h('label', { for: 'imp-file', class: 'btn block', style: { cursor: 'pointer' } }, 'בחירת קובץ (CSV / Excel)'), fileInput,
      h('p', { class: 'tiny muted' }, 'לאומי: ייצוא תנועות עו״ש לאקסל. MAX: ייצוא פירוט עסקאות לאקסל. קובץ XLS ישן יש לשמור מחדש כ-XLSX או CSV.'),
      h('div', { class: 'field mt' }, paste),
      h('button', { class: 'btn secondary block', onclick: () => { rows = parseDelimited(paste.value); format = 'טקסט'; afterRows(); } }, 'ניתוח הטקסט שהודבק')),
    stage,
    recent);
  drawRecent();
  return wrap;
}

export async function undoImport(batch) {
  // A record edited after the import (here or on another device) is not reverted over: it is kept
  // and reported, so a newer edit is never lost silently.
  const at = (store.settings().imports || []).find((i) => i.id === batch)?.at || 0;
  const edited = (t) => at && (t.updatedAt || 0) > at + 5000;
  const all = store.all('transactions');
  const conflicts = all.filter((t) => (t.importBatch === batch || t.importMerge?.batch === batch || t.importUpdate?.batch === batch) && edited(t));
  const items = all.filter((t) => t.importBatch === batch && !edited(t));
  const merged = all.filter((t) => t.importMerge?.batch === batch && !edited(t));
  const updated = all.filter((t) => t.importUpdate?.batch === batch && !edited(t));
  const now = Date.now();
  const revert = (t) => { const { importUpdate, ...out } = t; for (const [f, [had, v]] of Object.entries(importUpdate.prev)) { if (had) out[f] = v; else delete out[f]; } return out; };
  if (updated.length) await store.putMany('transactions', updated.map(revert));
  for (const c of store.all('commitments').filter((x) => x.closedByImport === batch)) { const { closedByImport, paidByTx, paidAt, ...rest } = c; await store.put('commitments', { ...rest, status: 'open' }); }
  for (const a of store.all('anchors').filter((x) => x.importBatch === batch)) await store.put('anchors', { ...a, trashedAt: now });
  await store.putMany('transactions', [...items.map((t) => ({ ...t, trashedAt: now })), ...merged.map(unmergeImported)], { logText: `בוטל ייבוא ${batch}` });
  const s = store.settings();
  await store.put('settings', { ...s, imports: (s.imports || []).filter((i) => i.id !== batch) });
  toast(`${items.length} עסקאות הוסרו (נמצאות בסל)${conflicts.length ? `. ${conflicts.length} נערכו אחרי הייבוא ולא שונו: כדאי לבדוק אותן` : ''}`, { ms: conflicts.length ? 10000 : 4000 });
  return { removed: items.length, conflicts: conflicts.map((t) => t.id) };
}

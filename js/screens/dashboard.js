// Spending dashboard: where the money went, per budget cycle. Facts from recorded data only.
import * as F from '../core/finance.js';
import { h, topbar, seg, money, fmtMoney, fmtDate, empty, progress, isPrivate } from '../ui.js';
import { S, today, catName, methodName , finTabs } from './common.js';
import { addDays, dayOfWeek } from '../core/dates.js';

let cycleOffset = 0;

function cycleTotals(state, key) {
  const byCat = F.spendingByCategory(state, key);
  let uncat = 0, income = 0;
  const cyc = F.cycleByKey(key, state.settings.cycleStartDay);
  for (const t of state.transactions) {
    const k = F.KINDS[t.kind];
    if (!k) continue;
    if (t.date < cyc.start || t.date > cyc.end) continue;
    if (k.budget === 1 && !t.categoryId && !(t.splits && t.splits.length)) uncat += F.personalAmount(t);
    if (k.income) income += t.amount;
  }
  const total = Object.values(byCat).reduce((a, b) => a + b, 0) + uncat;
  return { byCat, uncat, total, income, cyc };
}

// Horizontal bars: one hue (magnitude), budget shown as a thin tick, values as text.
function barList(rows, max) {
  return h('div', { class: 'stack' }, rows.map((r) => {
    const w = max ? Math.max(0, r.value) / max : 0;
    const bw = r.budget && max ? Math.min(1, r.budget / max) : null;
    const over = r.budget != null && r.value > r.budget;
    return h('div', { title: isPrivate() ? null : `${r.label}: ${fmtMoney(r.value, { decimals: true })}${r.budget ? ` מתוך ${fmtMoney(r.budget)}` : ''}` },
      h('div', { class: 'between small' }, h('span', { class: 'ellipsis' }, r.label),
        h('span', null, money(r.value), r.budget ? h('span', { class: 'muted' }, ` / ${fmtMoney(r.budget)}`) : null, over ? h('span', { class: 'neg' }, ' · חריגה') : null)),
      h('div', { style: { position: 'relative', height: '10px', marginTop: '5px', background: 'rgba(21,21,21,.06)', borderRadius: '99px' } },
        h('div', { style: { position: 'absolute', insetInlineStart: 0, top: 0, bottom: 0, width: `${w * 100}%`, background: over ? 'var(--red)' : 'var(--blue)', borderRadius: '99px', transition: 'width .4s' } }),
        bw != null ? h('div', { style: { position: 'absolute', insetInlineStart: `calc(${bw * 100}% - 1px)`, top: '-3px', bottom: '-3px', width: '2px', background: 'var(--text)', opacity: '.55', borderRadius: '2px' }, 'aria-hidden': 'true' }) : null));
  }));
}

// Vertical bars for the last cycles (one series, one axis). Budget = thin line at its own height.
function trendBars(points) {
  const max = Math.max(1, ...points.map((p) => Math.max(p.spent, p.planned || 0)));
  const H = 120;
  return h('div', { style: { display: 'flex', gap: '10px', padding: '6px 2px 0' }, role: 'img', 'aria-label': 'הוצאות לפי מחזור' },
    points.map((p) => h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', minWidth: 0 }, title: isPrivate() ? null : `${p.label}: הוצאות ${fmtMoney(p.spent)}${p.planned ? `, תקציב ${fmtMoney(p.planned)}` : ''}${p.income ? `, הכנסה ${fmtMoney(p.income)}` : ''}` },
      h('span', { class: 'tiny', style: { whiteSpace: 'nowrap' } }, p.spent ? fmtMoney(p.spent) : '-'),
      h('div', { style: { position: 'relative', width: '100%', maxWidth: '44px', height: `${H}px` } },
        h('div', { style: { position: 'absolute', bottom: 0, left: 0, right: 0, height: `${Math.max(2, (p.spent / max) * H)}px`, background: p.current ? 'var(--blue)' : 'rgba(91,112,131,.45)', borderRadius: '6px 6px 2px 2px' } }),
        p.planned ? h('div', { style: { position: 'absolute', left: '-4px', right: '-4px', bottom: `${(p.planned / max) * H}px`, height: '2px', background: 'var(--text)', opacity: '.45' } }) : null),
      h('span', { class: 'tiny muted', style: { whiteSpace: 'nowrap' } }, p.label))));
}


// ---------- Food & work focus ----------
function foodFocus(state, key, isCurrent, t) {
  const sd = state.settings.cycleStartDay;
  const cyc = F.cycleByKey(key, sd);
  const find = (re) => state.categories.filter((c) => !c.archived && re.test(c.name));
  const work = find(/עבודה/);
  const groceries = find(/סופר|מכולת/);
  const out = find(/מסעדות|משלוח|אוכל בחוץ/);
  const ids = (arr) => new Set(arr.map((c) => c.id));
  const W = ids(work), G = ids(groceries), O = ids(out);
  if (!W.size && !G.size && !O.size) return null;
  const sumFor = (set, k) => { const sp = F.spendingByCategory(state, k); let a = 0; for (const id of set) a += sp[id] || 0; return a; };
  const end = isCurrent && t < cyc.end ? t : cyc.end;
  let workdays = 0; for (let d = cyc.start; d <= end; d = addDays(d, 1)) if (dayOfWeek(d) <= 4) workdays++;
  // purchases & merchants in work categories this cycle
  const tx = state.transactions.filter((x) => W.has(x.categoryId) && F.KINDS[x.kind]?.budget === 1 && x.date >= cyc.start && x.date <= cyc.end);
  const wTotal = sumFor(W, key);
  const daysWithBuy = new Set(tx.map((x) => x.date)).size;
  const merch = {}; for (const x of tx) { const m = x.merchant || '-'; merch[m] = merch[m] || { n: 0, s: 0 }; merch[m].n++; merch[m].s += F.personalAmount(x); }
  const top = Object.entries(merch).sort((a, b) => b[1].s - a[1].s).slice(0, 4);
  const hist = [];
  for (let i = 3; i >= 0; i--) { const k = F.shiftCycleKey(key, -i); hist.push({ k, w: sumFor(W, k), g: sumFor(G, k), o: sumFor(O, k) }); }
  const food = sumFor(W, key) + sumFor(G, key) + sumFor(O, key);
  const variableTotal = Object.entries(F.spendingByCategory(state, key)).filter(([id]) => state.categories.find((c) => c.id === id)?.group === 'variable').reduce((a, [, v]) => a + v, 0);
  const budgetW = work.reduce((a, c) => a + (F.budgetFor(state, key).items[c.id] || 0), 0);
  const mName = (k) => ['', 'ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'][+k.slice(5, 7)];
  const maxH = Math.max(1, ...hist.map((x) => x.w));
  return [
    h('section', { class: 'card glass' }, h('h2', null, 'אוכל - כל הסוגים'),
      h('div', { class: 'between' }, h('div', { class: 'big' }, money(food)), h('div', { class: 'small muted', style: { textAlign: 'left' } }, variableTotal ? `${Math.round((food / variableTotal) * 100)}% מההוצאות המשתנות` : '')),
      h('div', { class: 'mt' }, barList([
        { label: 'סופר ומכולת', value: sumFor(G, key) }, { label: 'אוכל ושתייה בעבודה', value: wTotal }, { label: 'מסעדות ומשלוחים', value: sumFor(O, key) },
      ].filter((r) => r.value), Math.max(1, sumFor(G, key), wTotal, sumFor(O, key))))),
    W.size ? h('section', { class: 'card glass' }, h('h2', null, 'בעבודה'),
      h('div', { class: 'grid2' },
        h('div', null, h('div', { class: 'mid' }, money(wTotal)), h('div', { class: 'tiny muted' }, budgetW ? `מתוך ${fmtMoney(budgetW)}` : '')),
        h('div', null, h('div', { class: 'mid' }, workdays ? fmtMoney(wTotal / workdays) : '-'), h('div', { class: 'tiny muted' }, `ממוצע ליום עבודה (${workdays} ימי א׳-ה׳)`))),
      h('div', { class: 'grid2 mt' },
        h('div', null, h('div', { class: 'title' }, `${tx.length}`), h('div', { class: 'tiny muted' }, `קניות · ב-${daysWithBuy} ימים שונים`)),
        h('div', null, h('div', { class: 'title' }, tx.length ? fmtMoney(wTotal / tx.length, { decimals: true }) : '-'), h('div', { class: 'tiny muted' }, 'ממוצע לקנייה'))),
      top.length ? h('div', { class: 'mt' }, h('div', { class: 'tiny muted mb' }, 'איפה'), top.map(([m, v]) => h('div', { class: 'between small', style: { padding: '4px 0' } }, h('span', { class: 'ellipsis' }, `${m} · ${v.n}×`), money(v.s)))) : null,
      h('div', { class: 'tiny muted mt mb' }, 'ב-4 המחזורים האחרונים'),
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'flex-end', height: '90px' } }, hist.map((x) => h('div', { style: { flex: 1, textAlign: 'center' }, title: isPrivate() ? null : `${mName(x.k)}: ${fmtMoney(x.w)}` },
        h('div', { class: 'tiny' }, x.w ? fmtMoney(x.w) : '-'),
        h('div', { style: { height: `${Math.max(2, (x.w / maxH) * 56)}px`, background: x.k === key ? 'var(--blue)' : 'rgba(91,112,131,.45)', borderRadius: '6px 6px 2px 2px', margin: '4px auto 0', maxWidth: '40px' } }),
        h('div', { class: 'tiny muted' }, mName(x.k))))),
      h('p', { class: 'tiny muted', style: { marginBottom: 0 } }, 'לפי עסקאות שסווגו ל"אוכל ושתייה בעבודה". עסקאות שעדיין מסומנות לבדיקה בלי קטגוריה לא נכללות.')) : null,
  ];
}

export function renderDashboard(params = {}) {
  if (params.c != null) cycleOffset = Number(params.c) || 0;
  const state = S(); const t = today();
  const sd = state.settings.cycleStartDay;
  const curKey = F.cycleOf(t, sd).key;
  const key = F.shiftCycleKey(curKey, cycleOffset);
  const cur = cycleTotals(state, key);
  const prev = cycleTotals(state, F.shiftCycleKey(key, -1));
  const { items } = F.budgetFor(state, key);
  const planned = Object.values(items).reduce((a, b) => a + b, 0);
  const isCurrent = key === curKey;
  const elapsed = isCurrent ? F.cycleOf(t, sd) && (Math.max(1, Math.round((new Date(t) - new Date(cur.cyc.start)) / 86400000) + 1)) : cur.cyc.days;
  const hasData = state.transactions.length > 0;

  const cats = state.categories.filter((c) => !c.archived);
  const rows = cats.map((c) => ({ id: c.id, label: c.name, group: c.group, value: cur.byCat[c.id] || 0, budget: items[c.id] || 0 })).filter((r) => r.value || r.budget);
  if (cur.uncat) rows.push({ id: '_u', label: 'ללא קטגוריה', group: 'variable', value: cur.uncat, budget: 0 });
  const variable = rows.filter((r) => r.group === 'variable').sort((a, b) => b.value - a.value);
  const fixed = rows.filter((r) => r.group === 'fixed').sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.budget || 0)));
  const sumOf = (arr, f) => arr.reduce((a, r) => a + f(r), 0);

  // merchants & payment methods this cycle
  const merch = {}, meth = {};
  for (const tx of state.transactions) {
    const k = F.KINDS[tx.kind];
    if (!k || k.budget !== 1) continue;
    const part = F.budgetSlices(tx, sd).filter((x) => x.cycleKey === key).reduce((a, x) => a + x.amount, 0) || (tx.categoryId || tx.splits?.length ? 0 : F.personalAmount(tx));
    if (!part) continue;
    const m = tx.merchant || '-';
    merch[m] = merch[m] || { n: 0, sum: 0 }; merch[m].n++; merch[m].sum += part;
    const mt = tx.viaCard ? 'credit' : F.methodType(state, tx.methodId);
    meth[mt] = (meth[mt] || 0) + part;
  }
  const topMerch = Object.entries(merch).sort((a, b) => b[1].sum - a[1].sum).slice(0, 8);
  const methTotal = Object.values(meth).reduce((a, b) => a + b, 0);
  const methLabel = { credit: 'כרטיס אשראי', debit: 'דביט', bank: 'עו״ש (הו״ק, צ׳ק, העברה)', cash: 'מזומן' };

  // last 6 cycles
  const trend = [];
  for (let i = 5; i >= 0; i--) {
    const k = F.shiftCycleKey(curKey, -i);
    const c = cycleTotals(state, k);
    const pl = Object.values(F.budgetFor(state, k).items).reduce((a, b) => a + b, 0);
    trend.push({ label: ['', 'ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'][+k.slice(5, 7)], spent: Math.round(c.total), planned: pl, income: c.income, current: k === key });
  }

  const nav = seg([[-2, 'לפני חודשיים'], [-1, 'מחזור קודם'], [0, 'המחזור הנוכחי']], cycleOffset, (v) => { cycleOffset = v; location.hash = '#/fin/dash?c=' + v; });
  if (!hasData) return h('div', null, topbar('לוח הוצאות'), finTabs('dash'), empty('עוד אין עסקאות. אחרי ייבוא או הוספת הוצאות יופיע כאן הפילוח.'));
  const pace = isCurrent && prev.total ? (cur.total / elapsed) * cur.cyc.days : null;
  return h('div', null,
    topbar('לוח הוצאות', { sub: `מחזור ${fmtDate(cur.cyc.start)} עד ${fmtDate(cur.cyc.end, { year: true })}` }), finTabs('dash'),
    h('div', { class: 'mb' }, nav),
    h('section', { class: 'card glass' },
      h('div', { class: 'grid2' },
        h('div', null, h('h2', null, 'הוצאות במחזור'), h('div', { class: 'big' }, money(cur.total)), h('div', { class: 'small muted mt' }, `מתוך תקציב ${fmtMoney(planned)}`)),
        h('div', null, h('h2', null, 'מול המחזור הקודם'), h('div', { class: 'mid', style: { marginTop: '6px' } }, prev.total ? money(cur.total - (isCurrent ? prev.total * (elapsed / prev.cyc.days) : prev.total), { sign: true }) : '-'),
          h('div', { class: 'tiny muted mt' }, prev.total ? (isCurrent ? `לעומת אותו שלב במחזור הקודם (${elapsed} ימים)` : `המחזור הקודם: ${fmtMoney(prev.total)}`) : 'אין נתונים למחזור הקודם'))),
      h('div', { class: 'mt' }, progress(planned ? cur.total / planned : 0, cur.total > planned ? 'red' : 'blue')),
      pace ? h('div', { class: 'tiny muted mt' }, `בקצב הנוכחי: כ-${fmtMoney(pace)} עד סוף המחזור. זו הקצנה של הקצב, לא תחזית ודאית.`) : null,
      cur.income ? h('div', { class: 'small mt' }, 'הכנסות שנכנסו במחזור: ', money(cur.income), ' · ', h('span', { class: cur.income - cur.total < 0 ? 'neg' : 'pos' }, `${cur.income - cur.total >= 0 ? 'עודף' : 'גירעון'} ${fmtMoney(Math.abs(cur.income - cur.total))}`)) : null),
    foodFocus(state, key, isCurrent, t),
    h('div', { class: 'grid2 mb' },
      h('div', { class: 'card glass' }, h('h2', null, 'קבועות'), h('div', { class: 'mid' }, money(sumOf(fixed, (r) => r.value))), h('div', { class: 'tiny muted' }, `תקציב ${fmtMoney(sumOf(fixed, (r) => r.budget))}`)),
      h('div', { class: 'card glass' }, h('h2', null, 'משתנות'), h('div', { class: 'mid' }, money(sumOf(variable, (r) => r.value))), h('div', { class: 'tiny muted' }, `תקציב ${fmtMoney(sumOf(variable, (r) => r.budget))}`))),
    h('section', { class: 'card glass' }, h('h2', null, 'הוצאות משתנות לפי קטגוריה'), variable.length ? barList(variable, max) : h('div', { class: 'muted small' }, 'אין')),
    h('section', { class: 'card glass' }, h('h2', null, 'הוצאות קבועות לפי קטגוריה'), fixed.length ? barList(fixed, max) : h('div', { class: 'muted small' }, 'אין'),
      h('p', { class: 'tiny muted', style: { marginBottom: 0 } }, 'הקו הדק מסמן את התקציב של הקטגוריה.')),
    h('section', { class: 'card glass' }, h('h2', null, 'הוצאות ב-6 המחזורים האחרונים'), trendBars(trend), h('p', { class: 'tiny muted', style: { marginBottom: 0 } }, 'הקו האופקי בכל עמודה מסמן את התקציב של אותו מחזור. מחזורים בלי עסקאות מיובאות נראים נמוכים - זה חוסר בנתונים, לא חיסכון.')),
    topMerch.length ? h('section', { class: 'card glass' }, h('h2', null, 'בתי העסק המובילים במחזור'),
      h('div', { class: 'list', style: { margin: '0 -18px -10px' } }, topMerch.map(([m, v]) => h('a', { class: 'row', href: `#/fin/tx?q=${encodeURIComponent(m)}`, onclick: () => {} },
        h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, m), h('div', { class: 'meta' }, `${v.n} עסקאות`)), money(v.sum))))) : null,
    methTotal ? h('section', { class: 'card glass' }, h('h2', null, 'לפי אמצעי תשלום'),
      barList(Object.entries(meth).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: `${methLabel[k] || k} · ${Math.round((v / methTotal) * 100)}%`, value: v })), Math.max(...Object.values(meth)))) : null);
}

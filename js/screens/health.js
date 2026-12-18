// "בדיקת תקינות נתונים": runs the read-only diagnosis, shows what it found, and applies the certain
// fixes only after one approval - with a restore point and a full undo. Nothing is deleted.
import * as store from '../data/store.js';
import { diagnose } from '../core/health.js';
import { mergeImported, unmergeImported } from '../core/importer.js';
import { h, toast, fmtMoney, fmtDate, confirmDialog } from '../ui.js';
import { today } from './common.js';
import { uid } from '../core/model.js';

const line = (t) => h('div', { class: 'tiny pv pv-any' }, `${fmtDate(t.date)} · ${t.merchant || '-'} · ${fmtMoney(t.amount, { decimals: true })}`);

export function healthSection() {
  const box = h('div');
  const run = () => {
    const d = diagnose(store.snapshot(), today());
    const c = d.counts;
    const fixN = c.dupes + c.merges + c.close;
    const repairs = store.settings().repairs || [];
    box.replaceChildren(
      h('div', { class: 'stack small' },
        h('div', { class: 'between' }, h('span', { class: 'muted' }, 'כפילויות מייבואים קודמים'), h('span', null, String(c.dupes))),
        h('div', { class: 'between' }, h('span', { class: 'muted' }, 'הזנות ידניות שכבר יובאו מהבנק'), h('span', null, String(c.merges))),
        h('div', { class: 'between' }, h('span', { class: 'muted' }, 'התחייבויות ששולמו ועדיין פתוחות'), h('span', null, String(c.close))),
        h('div', { class: 'between' }, h('span', { class: 'muted' }, 'מקרים שדורשים החלטה שלך'), h('span', null, String(c.review)))),
      fixN ? h('details', { class: 'more' }, h('summary', null, 'מה יתוקן'),
        d.fixes.dupes.map((x) => h('div', null, h('div', { class: 'tiny muted' }, x.moved ? 'עסקה זמנית שהתעדכנה ביום אחר. תועבר לסל:' : 'כפילות. תועבר לסל:'), line(x.drop))),
        d.fixes.merges.map((x) => h('div', null, h('div', { class: 'tiny muted' }, 'הזנה ידנית ושורת בנק של אותה עסקה. ימוזגו לרשומה אחת:'), line(x.manual))),
        d.fixes.close.map((x) => h('div', { class: 'tiny pv pv-any' }, `התחייבות "${x.commitment.name}" שולמה ב-${fmtDate(x.tx.date)}. תסומן כשולמה.`))) : null,
      c.review ? h('details', { class: 'more' }, h('summary', null, 'דורש החלטה שלך'),
        d.review.probable.map((x) => h('div', null, h('div', { class: 'tiny muted' }, x.manual ? 'ייתכן שזו הזנה ידנית של אותה עסקה:' : x.reason === 'different' ? 'אותו יום וסכום, אבל אסמכתא או בית עסק שונים. כנראה שתי עסקאות נפרדות:' : 'ייתכן שאלה אותה עסקה בתאריכים שונים:'), line(x.a), x.cands.map(line))),
        d.review.pendingStale.map((t) => h('div', null, h('div', { class: 'tiny muted' }, 'עסקה זמנית שקובץ מאוחר יותר לא אישר (אולי בוטלה):'), line(t))),
        d.review.unsurePaid.map((x) => h('div', { class: 'tiny' }, `ייתכן ש"${x.commitment.name}" שולמה. כמה עסקאות מתאימות. אפשר לסמן במסך ההתחייבויות.`)),
        d.review.overdue.map((e) => h('div', { class: 'tiny pv pv-any' }, `${e.label}: מועד החיוב עבר ולא נמצא תשלום. אם שולם, סמן בעדכון היתרה.`)),
        d.review.cardGaps.map((g) => h('div', { class: 'tiny pv pv-any' }, `חיוב הכרטיס ב-${fmtDate(g.date)}: ${fmtMoney(g.bill, { decimals: true })} בבנק, ${fmtMoney(g.sum, { decimals: true })} לפי ${g.count} עסקאות. פער ${fmtMoney(g.diff, { decimals: true })}. ייתכן שחסר קובץ אשראי לחלק מהחודש.`)),
        d.review.questions.map((t) => h('div', null, h('div', { class: 'tiny muted' }, 'הוזנה אחרי עדכון היתרה, ולא ידוע אם כבר ירדה. פתח אותה מרשימת העסקאות וסמן:'), line(t))),
        h('p', { class: 'tiny muted' }, 'שום דבר כאן לא משתנה בלי החלטה שלך. אפשר לטפל בכל אחד מהמסך המתאים.')) : null,
      !fixN && !c.review ? h('p', { class: 'small' }, 'לא נמצאו בעיות.') : null,
      h('div', { class: 'btn-row mt' },
        fixN ? h('button', { class: 'btn', onclick: async () => {
          if (!(await confirmDialog({ title: 'תיקון הנתונים', text: `${fixN} תיקונים. תיווצר נקודת שחזור, כפילויות יועברו לסל (לא יימחקו), ואפשר לבטל את כל התיקון בלחיצה אחת. מומלץ לגבות קודם לקובץ.`, confirm: 'תיקון' }))) return;
          const n = await applyRepair(d);
          toast(`בוצעו ${n} תיקונים. אפשר לבטל מכאן.`, { plant: 'success', ms: 8000 });
          run();
        } }, `תיקון ${fixN} הממצאים הוודאיים`) : null,
        h('button', { class: 'btn secondary', onclick: run }, 'בדיקה מחדש')),
      repairs.length ? h('div', { class: 'mt' }, repairs.slice(0, 3).map((r) => h('div', { class: 'between small' },
        h('span', { class: 'muted' }, `תיקון מ-${new Date(r.at).toLocaleString('he-IL')}: ${r.n} פעולות`),
        h('button', { class: 'btn small secondary', onclick: async () => {
          if (!(await confirmDialog({ title: 'ביטול התיקון', text: 'כל הפעולות של התיקון הזה יחזרו למצב הקודם.', confirm: 'ביטול התיקון' }))) return;
          await undoRepair(r.id); toast('התיקון בוטל'); run();
        } }, 'ביטול')))) : null);
  };
  run();
  return h('section', { class: 'card glass' }, h('h2', null, 'בדיקת תקינות נתונים'),
    h('p', { class: 'small', style: { marginTop: 0 } }, 'בודק את מה שכבר נקלט: כפילויות, עסקאות זמניות שלא עודכנו וחיובים ששולמו ונשארו פתוחים. הבדיקה רק קוראת. תיקון קורה רק באישורך, וניתן לביטול.'),
    box);
}

export async function applyRepair(d) {
  await store.makeSnapshot('לפני תיקון נתונים');
  const id = uid('fix'), now = Date.now();
  const tx = [];
  const keepPatch = new Map();
  for (const { drop, keep } of d.fixes.dupes) {
    tx.push({ ...drop, trashedAt: now, repair: id });
    // What only the duplicate knew (your category or note) moves to the record that stays.
    const patch = {};
    if (drop.categoryId && !drop.autoCat && (!keep.categoryId || keep.autoCat)) { patch.categoryId = drop.categoryId; patch.autoCat = undefined; }
    if (drop.note && !/תנועות היום/.test(drop.note) && !keep.note) patch.note = drop.note;
    if (Object.keys(patch).length) keepPatch.set(keep.id, { ...(keepPatch.get(keep.id) || {}), ...patch });
  }
  for (const [kid, patch] of keepPatch) {
    const k = store.get('transactions', kid); if (!k) continue;
    const prev = {}; for (const f of Object.keys(patch)) prev[f] = f in k ? [true, k[f]] : [false];
    const next = { ...k, ...patch, repairUpdate: { id, prev } };
    if (patch.autoCat === undefined) delete next.autoCat;
    tx.push(next);
  }
  for (const { manual, imported } of d.fixes.merges) {
    tx.push({ ...mergeImported(manual, imported, id, now), repairMerge: id });
    tx.push({ ...imported, trashedAt: now, repair: id });
  }
  if (tx.length) await store.putMany('transactions', tx, { logText: `תיקון נתונים: ${d.fixes.dupes.length} כפילויות לסל, ${d.fixes.merges.length} מיזוגים` });
  for (const { commitment, tx: t } of d.fixes.close) await store.put('commitments', { ...commitment, status: 'paid', paidAt: now, paidByTx: t.id, repair: id }, { logText: `נסגרה התחייבות ששולמה: ${commitment.name}` });
  const n = d.fixes.dupes.length + d.fixes.merges.length + d.fixes.close.length;
  const s = store.settings();
  await store.put('settings', { ...s, repairs: [{ id, at: now, n }, ...(s.repairs || [])].slice(0, 10) });
  return n;
}

export async function undoRepair(id) {
  const out = [];
  for (const t of store.all('transactions', { includeTrashed: true })) {
    if (t.repair === id && t.trashedAt) { const { repair, trashedAt, ...rest } = t; out.push(rest); }
    else if (t.repairMerge === id) { const { repairMerge, ...rest } = t; out.push(unmergeImported(rest)); }
    else if (t.repairUpdate?.id === id) {
      const { repairUpdate, ...rest } = t;
      for (const [f, [had, v]] of Object.entries(repairUpdate.prev)) { if (had) rest[f] = v; else delete rest[f]; }
      out.push(rest);
    }
  }
  if (out.length) await store.putMany('transactions', out, { logText: `בוטל תיקון נתונים (${id})` });
  for (const c of store.all('commitments').filter((x) => x.repair === id)) { const { repair, paidByTx, paidAt, ...rest } = c; await store.put('commitments', { ...rest, status: 'open' }); }
  const s = store.settings();
  await store.put('settings', { ...s, repairs: (s.repairs || []).filter((r) => r.id !== id) });
}

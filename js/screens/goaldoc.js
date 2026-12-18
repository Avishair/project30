// "מסמך המטרות" - drafts, quick thoughts, bundling for an external AI chat, and importing the result back.
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { isValidISO } from '../core/dates.js';
import { saveFile } from '../data/backup.js';
import { h, topbar, field, input, seg, openSheet, toast, empty, icon, fmtInstant, relTime, confirmDialog, checkbox } from '../ui.js';
import { S, today } from './common.js';
import { uid } from '../core/model.js';
import { tabs } from './tasks.js';

const STATUS = { draft: 'טיוטה', ready: 'מוכן לאיחוד', archived: 'בארכיון' };
const MAX_VERSIONS = 20;
const words = (t) => (String(t || '').trim().match(/\S+/g) || []).length;
const docs = (type) => store.all('docs').filter((d) => d.type === type);

export function goalsTabs(active) { return tabs(active); }

// ---------- Hub ----------
export function renderGoalDoc(params) {
  const show = params.show || 'active';
  const master = store.get('docs', 'master');
  const drafts = docs('draft').filter((d) => (show === 'archived' ? d.status === 'archived' : d.status !== 'archived')).sort((a, b) => b.updatedAt - a.updatedAt);
  const thoughts = docs('thought').filter((d) => (show === 'archived' ? d.status === 'archived' : d.status !== 'archived')).sort((a, b) => b.createdAt - a.createdAt);
  const quick = h('textarea', { class: 'input', rows: 2, placeholder: 'מחשבה מהירה… (נשמרת מיד, בלי כותרת)', style: { fontSize: '17px' } });
  const addThought = async () => {
    const t = quick.value.trim(); if (!t) return;
    await store.put('docs', { id: uid('th'), type: 'thought', body: t, status: 'draft' });
    quick.value = ''; toast('המחשבה נשמרה');
  };
  return h('div', null,
    topbar('מסמך המטרות', { sub: 'טיוטות ומחשבות → איגוד → מסמך אחד', actions: [h('button', { class: 'btn small primary', onclick: () => newDraft() }, 'טיוטה חדשה')] }),
    goalsTabs('doc'),
    h('section', { class: 'card glass' },
      h('h2', null, 'מחשבה מהירה'), quick,
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn small', onclick: addThought }, 'שמירה'))),
    h('section', { class: 'card glass' },
      h('div', { class: 'between' }, h('h2', { style: { margin: 0 } }, 'המסמך המאוחד'), master ? h('span', { class: 'tiny muted' }, `עודכן ${relTime(master.updatedAt)}`) : null),
      master ? [h('div', { class: 'small mt', style: { whiteSpace: 'pre-wrap', maxHeight: '160px', overflow: 'hidden', maskImage: 'linear-gradient(#000 70%, transparent)' } }, master.body.slice(0, 900)),
        h('div', { class: 'btn-row mt' }, h('a', { class: 'btn small secondary', href: '#/goals/doc/edit?id=master' }, 'פתיחה ועריכה'), h('button', { class: 'btn small secondary', onclick: () => importResult() }, 'הדבקת גרסה חדשה'))]
        : [h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'עדיין אין. אחרי שתאגד את הטיוטות ותעבד אותן ב-ChatGPT, מדביקים כאן את התוצר.'), h('div', { class: 'btn-row mt' }, h('button', { class: 'btn small secondary', onclick: () => importResult() }, 'הדבקת התוצר מ-ChatGPT'))]),
    h('div', { class: 'btn-row mb' }, h('button', { class: 'btn', onclick: () => bundleSheet() }, icon('list', 18), 'איגוד לטקסט אחד')),
    h('div', { class: 'mb' }, seg([['active', 'פעילים'], ['archived', 'ארכיון']], show, (v) => { location.hash = `#/goals/doc?show=${v}`; })),
    h('div', { class: 'section-title' }, `טיוטות (${drafts.length})`),
    drafts.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, drafts.map((d) => h('a', { class: 'row', href: `#/goals/doc/edit?id=${d.id}` },
      h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, d.title || 'ללא כותרת'),
        h('div', { class: 'meta ellipsis' }, `${STATUS[d.status] || 'טיוטה'} · ${words(d.body)} מילים · ${relTime(d.updatedAt)}`, d.topic ? ` · ${d.topic}` : '')),
      d.status === 'ready' ? h('span', { class: 'pill green' }, 'מוכן') : null, h('span', { class: 'chev' }, '‹')))) : empty(show === 'archived' ? 'אין טיוטות בארכיון.' : 'עוד אין טיוטות. כל כיוון מחשבה יכול להיות טיוטה נפרדת.'),
    h('div', { class: 'section-title' }, `מחשבות (${thoughts.length})`),
    thoughts.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, thoughts.map((t) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('button', { class: 'grow', style: { background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer' }, onclick: () => thoughtSheet(t) },
        h('div', { style: { whiteSpace: 'pre-wrap' } }, t.body), h('div', { class: 'meta' }, fmtInstant(t.createdAt)))))) : empty('אין מחשבות שמורות.'),
    h('p', { class: 'tiny muted mt' }, 'הכול נשמר אוטומטית, מוצפן ומסונכרן, וזמין גם בלי אינטרנט. שום טקסט לא נשלח לשום שירות בלי שתעתיק אותו בעצמך.'));
}

async function newDraft() {
  const d = await store.put('docs', { id: uid('dr'), type: 'draft', title: '', body: '', topic: '', status: 'draft', versions: [] });
  location.hash = `#/goals/doc/edit?id=${d.id}`;
}

export function thoughtSheet(t0) {
  // Called with no thought (from "+"), it records a new one; empty text saves nothing.
  const isNew = !t0;
  const t = t0 || { id: uid('th'), type: 'thought', body: '', status: 'draft' };
  openSheet(isNew ? 'מחשבה חדשה' : 'מחשבה', (api) => {
    const ta = h('textarea', { class: 'input', rows: 6, style: { fontSize: '17px' }, autofocus: isNew }, t.body);
    if (isNew) {
      return h('div', null, h('div', { class: 'field' }, ta),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: async () => {
          const body = ta.value.trim();
          if (!body) { api.close(); return; }
          await store.put('docs', { ...t, body });
          api.close(); toast('המחשבה נשמרה', { plant: 'success', action: 'ביטול', onAction: () => store.trash('docs', t.id) });
        } }, 'שמירה')));
    }
    return h('div', null, h('div', { class: 'field' }, ta),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: async () => { await store.put('docs', { ...t, body: ta.value.trim() }); api.close(); } }, 'שמירה'),
        h('button', { class: 'btn secondary', onclick: async () => {
          const d = await store.put('docs', { id: uid('dr'), type: 'draft', title: ta.value.trim().split('\n')[0].slice(0, 60), body: ta.value.trim(), topic: '', status: 'draft', versions: [] });
          await store.put('docs', { ...t, status: 'archived' }); api.close(); location.hash = `#/goals/doc/edit?id=${d.id}`;
        } }, 'להפוך לטיוטה'),
        h('button', { class: 'btn secondary', onclick: async () => { api.close(); await store.put('docs', { ...t, status: t.status === 'archived' ? 'draft' : 'archived' }); } }, t.status === 'archived' ? 'החזרה מהארכיון' : 'ארכיון'),
        h('button', { class: 'btn ghost', onclick: async () => { api.close(); await store.trash('docs', t.id); toast('הועבר לסל', { action: 'ביטול', onAction: () => store.untrash('docs', t.id) }); } }, 'מחיקה')));
  });
}

// ---------- Editor ----------
export function renderDocEditor(params) {
  const id = params.id;
  let d = store.get('docs', id);
  if (!d && id === 'master') d = { id: 'master', type: 'master', title: 'המסמך המאוחד', body: '', versions: [] };
  if (!d) return h('div', null, topbar('לא נמצא', { back: '#/goals/doc' }), empty('המסמך לא נמצא (אולי נמחק).'));
  // The editor must not be re-rendered by background sync while typing: build once per open.
  if (editorCache.id === id && editorCache.node && document.body.contains(editorCache.node)) return editorCache.node;
  const isMaster = d.type === 'master';
  let dirty = false, timer = null, lastVersionAt = (d.versions || []).at(-1)?.at || 0;
  const status = h('span', { class: 'tiny muted' }, `נשמר ${relTime(d.updatedAt)}`);
  const title = input({ value: d.title || '', placeholder: 'כותרת', style: { fontSize: '22px', fontWeight: '700', border: 0, background: 'transparent', padding: '6px 0' }, 'aria-label': 'כותרת' });
  const topic = input({ value: d.topic || '', placeholder: 'נושא (כספים, קריירה, חו״ל, בריאות…)', style: { minHeight: '40px' } });
  const body = h('textarea', { class: 'input', placeholder: 'לכתוב חופשי. אפשר רשימות, שאלות, חצאי משפטים - הכול נשמר.', style: { minHeight: '55vh', fontSize: '17px', lineHeight: '1.75', border: 0, background: 'transparent', padding: '6px 0', resize: 'none' } }, d.body || '');
  const counter = h('span', { class: 'tiny muted' }, `${words(d.body)} מילים`);
  const autoGrow = () => { body.style.height = 'auto'; body.style.height = Math.max(body.scrollHeight, window.innerHeight * 0.55) + 'px'; };
  const save = async ({ version = false } = {}) => {
    clearTimeout(timer);
    const cur = store.get('docs', id) || d;
    const next = { ...cur, title: isMaster ? 'המסמך המאוחד' : title.value.trim(), topic: topic.value.trim(), body: body.value };
    const versions = [...(cur.versions || [])];
    const changedSinceVersion = !versions.length || versions.at(-1).body !== next.body;
    // keep a version when asked, or automatically every 20 minutes of editing
    if (changedSinceVersion && (version || Date.now() - lastVersionAt > 20 * 60_000) && next.body.trim()) {
      versions.push({ at: Date.now(), title: next.title, body: next.body });
      lastVersionAt = Date.now();
    }
    next.versions = versions.slice(-MAX_VERSIONS);
    d = await store.put('docs', next, { silent: true });
    dirty = false;
    status.textContent = version ? 'נשמרה גרסה' : 'נשמר';
  };
  const schedule = () => { dirty = true; status.textContent = 'שומר…'; counter.textContent = `${words(body.value)} מילים`; clearTimeout(timer); timer = setTimeout(() => save(), 900); };
  body.addEventListener('input', () => { autoGrow(); schedule(); });
  title.addEventListener('input', schedule); topic.addEventListener('input', schedule);
  window.addEventListener('pagehide', () => { if (dirty) save(); }, { once: true });
  window.addEventListener('hashchange', () => { if (dirty) save({ version: true }); else if (editorCache.id === id) save({ version: true }); editorCache.id = null; }, { once: true });
  const statusSel = h('select', { class: 'input', style: { minHeight: '40px' } }, Object.entries(STATUS).map(([k, v]) => h('option', { value: k, selected: d.status === k }, v)));
  statusSel.addEventListener('change', async () => { await save(); await store.put('docs', { ...store.get('docs', id), status: statusSel.value }, { silent: true }); toast(`סטטוס: ${STATUS[statusSel.value]}`); });
  const node = h('div', null,
    h('a', { class: 'back', href: '#/goals/doc' }, icon('chevronBack', 18), 'מסמך המטרות'),
    h('div', { class: 'between', style: { margin: '6px 0 4px' } }, status, counter),
    h('section', { class: 'card glass', style: { padding: '14px 18px' } },
      isMaster ? h('div', { class: 'mid', style: { fontSize: '22px', padding: '6px 0' } }, 'המסמך המאוחד') : title,
      isMaster ? null : h('div', { class: 'grid2', style: { gap: '8px', margin: '4px 0 10px' } }, topic, statusSel),
      body),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn secondary', onclick: () => save({ version: true }) }, 'שמירת גרסה'),
      h('button', { class: 'btn secondary', onclick: () => versionsSheet(id, (v) => { body.value = v.body; if (!isMaster) title.value = v.title || title.value; autoGrow(); save({ version: true }); }) }, `גרסאות (${(d.versions || []).length})`),
      h('button', { class: 'btn secondary', onclick: async () => { await save(); await copyText(body.value); } }, 'העתקה'),
      isMaster ? h('button', { class: 'btn secondary', onclick: async () => { await save(); applyFromText(body.value); } }, 'החלה על המערכת') : null,
      h('button', { class: 'btn ghost', onclick: async () => {
        if (!(await confirmDialog({ title: 'מחיקה', text: 'המסמך יועבר לסל ואפשר יהיה לשחזר אותו.', confirm: 'העברה לסל', danger: true }))) return;
        editorCache.id = null; dirty = false; await store.trash('docs', id); location.hash = '#/goals/doc';
      } }, 'מחיקה')));
  requestAnimationFrame(autoGrow);
  editorCache.id = id; editorCache.node = node;
  return node;
}
const editorCache = { id: null, node: null };

function versionsSheet(id, onRestore) {
  const d = store.get('docs', id);
  const vs = (d?.versions || []).slice().reverse();
  openSheet('גרסאות קודמות', (api) => vs.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, vs.map((v) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
    h('div', { class: 'grow' }, h('div', { class: 'title small' }, fmtInstant(v.at), ` · ${words(v.body)} מילים`), h('div', { class: 'meta', style: { whiteSpace: 'pre-wrap', maxHeight: '4.5em', overflow: 'hidden' } }, v.body.slice(0, 240))),
    h('button', { class: 'btn small secondary', onclick: async () => {
      if (!(await confirmDialog({ title: 'שחזור גרסה', text: 'הטקסט הנוכחי יוחלף בגרסה הזו. הנוכחי יישמר כגרסה לפני כן.', confirm: 'שחזור' }))) return;
      api.close(); onRestore(v);
    } }, 'שחזור')))) : empty('עדיין אין גרסאות שמורות. גרסה נשמרת בלחיצה על "שמירת גרסה", ביציאה מהעורך, ואוטומטית כל 20 דקות של עריכה.'));
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('הועתק'); }
  catch { await saveFile('project30-text.txt', text, 'text/plain'); }
}

// ---------- Bundle for ChatGPT ----------
export const AI_PROMPT = `אני עובד על מסמך מטרות אישי לשנת 2027 בתוך אפליקציה לניהול החיים שלי (PROJECT 30).
מצורפות טיוטות ומחשבות שכתבתי בזמנים שונים. הן לא מסודרות, יש בהן חזרות ואולי סתירות.

מה אני מבקש:
1. עזור לי לגבש מהן מסמך מטרות אחד, ברור ובוגר, בעברית. שאל אותי שאלות הבהרה אם משהו לא ברור או סותר, לפני שאתה מסכם.
2. כשאני מאשר את הנוסח הסופי, החזר תשובה אחת בת שני חלקים:
   חלק א׳ - "המסמך המאוחד": הטקסט הסופי, בכותרות ובפסקאות.
   חלק ב׳ - בלוק קוד JSON אחד בלבד, במבנה הבא בדיוק, כדי שהאפליקציה תוכל לטעון ממנו את המטרות:

\`\`\`json
{
  "format": "project30-seed",
  "v": 1,
  "settings": { "priorities": ["עדיפות 1 לתקופה הקרובה", "עדיפות 2", "עדיפות 3"] },
  "goals": [
    {
      "name": "שם המטרה",
      "description": "תיאור קצר",
      "why": "למה זה חשוב לי",
      "category": "כספים / קריירה / רילוקיישן / בריאות / אישי",
      "priority": 1,
      "status": "active",
      "startDate": "2027-01-01",
      "targetDate": "2027-12-31",
      "metricSource": "none",
      "metricLabel": "",
      "targetValue": null,
      "baseline": null,
      "milestones": [ { "title": "אבן דרך או משימה", "date": "2027-03-31" } ]
    }
  ]
}
\`\`\`

כללים ל-JSON:
- metricSource אחד מ: "none" (לא מדיד במספר), "manual" (מספר שאעדכן ידנית), "emergency_fund" (יתרת חיסכון), "net_salary", "gross_salary", "overdraft" (יציאה מהמינוס; baseline = היתרה השלילית בתחילת הדרך).
- תאריכים בפורמט YYYY-MM-DD, או null אם אין תאריך.
- אל תמציא מספרים, סכומים או תאריכים שלא הופיעו בטקסט או שלא אישרתי. אם משהו לא ידוע - null.
- priority מתחיל ב-1 (החשוב ביותר).

הטקסטים שלי:`;

function bundleSheet() {
  const st = S();
  const drafts = docs('draft').filter((d) => d.status !== 'archived').sort((a, b) => (a.status === 'ready' ? -1 : 1) - (b.status === 'ready' ? -1 : 1) || a.createdAt - b.createdAt);
  const thoughts = docs('thought').filter((d) => d.status !== 'archived').sort((a, b) => a.createdAt - b.createdAt);
  const master = store.get('docs', 'master');
  const sel = new Set([...drafts.filter((d) => d.status === 'ready' || !drafts.some((x) => x.status === 'ready')).map((d) => d.id), ...thoughts.map((t) => t.id)]);
  const opt = { prompt: true, goals: true, master: !!master, money: false };
  openSheet('איגוד לטקסט אחד', (api) => {
    const out = h('textarea', { class: 'input', readonly: true, rows: 10, style: { fontSize: '13px' } });
    const count = h('div', { class: 'tiny muted' });
    const build = () => {
      const parts = [];
      if (opt.prompt) parts.push(AI_PROMPT, '');
      if (opt.master && master?.body) parts.push('=== המסמך המאוחד הקודם ===', master.body.trim(), '');
      for (const d of drafts) if (sel.has(d.id)) parts.push(`=== טיוטה: ${d.title || 'ללא כותרת'}${d.topic ? ` (${d.topic})` : ''} - ${fmtInstant(d.updatedAt)} ===`, d.body.trim(), '');
      const th = thoughts.filter((t) => sel.has(t.id));
      if (th.length) { parts.push('=== מחשבות קצרות ==='); for (const t of th) parts.push(`- ${t.body.trim().replace(/\n+/g, ' ')}`); parts.push(''); }
      if (opt.goals && st.goals.length) {
        parts.push('=== המטרות שמוגדרות כרגע במערכת ===');
        for (const g of st.goals.filter((x) => x.status !== 'archived').sort((a, b) => (a.priority || 99) - (b.priority || 99))) {
          parts.push(`${g.priority || '-'}. ${g.name}${g.why ? ' - ' + g.why : ''}`);
          for (const m of g.milestones || []) parts.push(`   • ${m.title}${m.date ? ' (' + m.date + ')' : ''}${m.done ? ' ✓' : ''}`);
        }
        parts.push('');
      }
      if (opt.money) {
        const ps = F.plannedSurplus(st, today());
        const eb = F.estimatedBalance(st, today());
        const s = st.settings.salary || {};
        parts.push('=== תמונת מצב כלכלית (מהמערכת) ===', `הכנסה חודשית: ${ps.income} ₪ · תקציב מתוכנן: ${ps.planned} ₪ · עודף מתוכנן: ${ps.surplus} ₪`,
          eb ? `יתרת עו״ש משוערת: ${eb.balance} ₪` : '', s.currentNet ? `שכר נטו נוכחי: ${s.currentNet} ₪ · יעד נטו: ${s.netTarget || '-'} ₪ · יעד ברוטו: ${s.grossTarget || '-'} ₪` : '', '');
      }
      const text = parts.filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      out.value = text;
      count.textContent = `${words(text)} מילים · ${text.length.toLocaleString('he-IL')} תווים`;
    };
    const list = h('div', { class: 'card glass list', style: { padding: 0, maxHeight: '34vh', overflowY: 'auto' } },
      drafts.length || thoughts.length ? [
        ...drafts.map((d) => h('label', { class: 'row', style: { cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: sel.has(d.id), style: { width: '20px', height: '20px' }, onchange: (e) => { e.target.checked ? sel.add(d.id) : sel.delete(d.id); build(); } }),
          h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, d.title || 'ללא כותרת'), h('div', { class: 'meta' }, `${STATUS[d.status]} · ${words(d.body)} מילים`)))),
        thoughts.length ? h('label', { class: 'row', style: { cursor: 'pointer' } }, h('input', { type: 'checkbox', checked: thoughts.every((t) => sel.has(t.id)), style: { width: '20px', height: '20px' }, onchange: (e) => { for (const t of thoughts) e.target.checked ? sel.add(t.id) : sel.delete(t.id); build(); } }),
          h('div', { class: 'grow' }, h('div', { class: 'title' }, `כל המחשבות הקצרות (${thoughts.length})`))) : null,
      ] : h('div', { class: 'empty' }, 'אין עדיין טיוטות או מחשבות לאיגוד.'));
    build();
    return h('div', null,
      h('div', { class: 'section-title', style: { marginTop: 0 } }, 'מה לכלול'), list,
      h('div', { class: 'mt' },
        checkbox('הנחיות ל-ChatGPT בראש הטקסט (כולל מבנה ה-JSON שהאפליקציה יודעת לטעון)', opt.prompt, (v) => { opt.prompt = v; build(); }),
        master ? checkbox('המסמך המאוחד הקודם', opt.master, (v) => { opt.master = v; build(); }) : null,
        checkbox('המטרות ואבני הדרך שמוגדרות כרגע במערכת', opt.goals, (v) => { opt.goals = v; build(); }),
        checkbox('תמונת מצב כלכלית (הכנסה, תקציב, יתרה, שכר)', opt.money, (v) => { opt.money = v; build(); })),
      h('div', { class: 'notice amber small mt' }, 'הטקסט יוצא מהאפליקציה רק כשאתה מעתיק אותו. מה שתדביק ב-ChatGPT נשמר אצלם לפי ההגדרות של החשבון שלך - כלול רק מה שנוח לך לשתף.'),
      h('div', { class: 'field mt' }, out), count,
      h('div', { class: 'btn-row mt' },
        h('button', { class: 'btn', onclick: () => copyText(out.value) }, 'העתקת הכול'),
        h('button', { class: 'btn secondary', onclick: () => saveFile(`project30-goals-bundle-${today()}.md`, out.value, 'text/markdown') }, 'שמירה כקובץ'),
        h('button', { class: 'btn secondary', onclick: async () => {
          const ids = [...sel].filter((id) => store.get('docs', id)?.type === 'draft');
          for (const id of ids) await store.put('docs', { ...store.get('docs', id), status: 'ready' }, { silent: true });
          store.emit(); toast(`${ids.length} טיוטות סומנו "מוכן לאיחוד"`);
        } }, 'לסמן את הנבחרות כמוכנות')));
  });
}

// ---------- Import result back ----------
function importResult() {
  openSheet('הדבקת התוצר מ-ChatGPT', (api) => {
    const ta = h('textarea', { class: 'input', rows: 12, placeholder: 'הדבק כאן את כל התשובה (המסמך המאוחד + בלוק ה-JSON, אם יש)', style: { fontSize: '15px' } });
    return h('div', null,
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'הטקסט יישמר כגרסה חדשה של "המסמך המאוחד" (הגרסה הקודמת נשמרת). שינויים במטרות יתבצעו רק אחרי תצוגה מקדימה ואישור שלך.'),
      h('div', { class: 'field' }, ta),
      h('button', { class: 'btn block', onclick: async () => {
        const text = ta.value.trim(); if (!text) return;
        const cur = store.get('docs', 'master');
        const versions = [...(cur?.versions || [])];
        if (cur?.body?.trim()) versions.push({ at: Date.now(), title: 'המסמך המאוחד', body: cur.body });
        await store.put('docs', { ...(cur || {}), id: 'master', type: 'master', title: 'המסמך המאוחד', body: text, versions: versions.slice(-MAX_VERSIONS) }, { logText: 'נשמרה גרסה חדשה של המסמך המאוחד' });
        api.close();
        if (extractSeed(text).seed) applyFromText(text); else toast('נשמר כמסמך המאוחד. לא נמצא בלוק JSON להחלה על המטרות.', { ms: 6000 });
      } }, 'שמירה'));
  });
}

export function extractSeed(text) {
  const blocks = [...String(text).matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  if (!blocks.length) { const i = text.indexOf('{'), j = text.lastIndexOf('}'); if (i >= 0 && j > i) blocks.push(text.slice(i, j + 1)); }
  for (const b of blocks) {
    try { const o = JSON.parse(b); if (o && (o.format === 'project30-seed' || Array.isArray(o.goals))) return { seed: o }; }
    catch (e) { if (/project30-seed|"goals"/.test(b)) return { error: 'נמצא בלוק JSON אבל הוא לא תקין (' + e.message + '). אפשר לבקש מ-ChatGPT להחזיר אותו שוב, תקין.' }; }
  }
  return { seed: null };
}

export function normalizeGoals(seed) {
  const okDate = (d) => (isValidISO(d) ? d : null);
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  return (seed.goals || []).filter((g) => g && String(g.name || '').trim()).map((g, i) => ({
    id: g.id && /^[\w-]{2,40}$/.test(g.id) ? g.id : uid('g'),
    name: String(g.name).trim().slice(0, 140), description: String(g.description || ''), why: String(g.why || ''), category: String(g.category || ''),
    priority: Number.isFinite(Number(g.priority)) ? Number(g.priority) : i + 1,
    status: ['active', 'paused', 'done', 'archived'].includes(g.status) ? g.status : 'active',
    startDate: okDate(g.startDate), targetDate: okDate(g.targetDate),
    metricSource: Object.keys(F.METRIC_SOURCES).includes(g.metricSource) ? g.metricSource : 'none', metricLabel: String(g.metricLabel || ''),
    targetValue: num(g.targetValue), baseline: num(g.baseline), currentValue: num(g.currentValue),
    milestones: (Array.isArray(g.milestones) ? g.milestones : []).filter((m) => m && String(m.title || '').trim()).map((m) => ({ id: uid('ms'), title: String(m.title).trim(), date: okDate(m.date), done: !!m.done })),
    notes: String(g.notes || ''), history: [{ at: Date.now(), text: 'נוצרה מהמסמך המאוחד' }],
  }));
}

export function applyFromText(text) {
  const { seed, error } = extractSeed(text);
  if (error) return toast(error, { ms: 8000 });
  if (!seed) return toast('לא נמצא בטקסט בלוק JSON של מטרות. אפשר לבקש מ-ChatGPT את חלק ב׳ במבנה שבהנחיות.', { ms: 7000 });
  const goals = normalizeGoals(seed);
  const prios = Array.isArray(seed.settings?.priorities) ? seed.settings.priorities.map(String).slice(0, 3) : null;
  const existing = store.all('goals').filter((g) => g.status !== 'archived');
  if (!goals.length && !prios) return toast('בבלוק ה-JSON אין מטרות או עדיפויות.');
  let archiveOld = true;
  openSheet('תצוגה מקדימה לפני החלה', (api) => h('div', null,
    h('p', { class: 'small', style: { marginTop: 0 } }, `נמצאו ${goals.length} מטרות${prios ? ' ושלוש עדיפויות' : ''}. שום דבר לא ישתנה עד שתאשר. לפני ההחלה תיווצר נקודת שחזור.`),
    goals.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, goals.sort((a, b) => a.priority - b.priority).map((g) => h('div', { class: 'row', style: { alignItems: 'flex-start' } },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, `${g.priority}. ${g.name}`),
        h('div', { class: 'meta' }, [g.category, g.targetDate ? 'יעד ' + g.targetDate : null, g.metricSource !== 'none' ? F.METRIC_SOURCES[g.metricSource] + (g.targetValue != null ? ' → ' + g.targetValue : '') : 'לא מדיד מספרית', `${g.milestones.length} אבני דרך`].filter(Boolean).join(' · ')))))) : null,
    prios ? h('div', { class: 'card glass small' }, h('h2', null, 'שלוש העדיפויות'), h('ol', { style: { margin: 0, paddingInlineStart: '18px' } }, prios.map((p) => h('li', null, p)))) : null,
    existing.length && goals.length ? checkbox(`להעביר לארכיון את ${existing.length} המטרות הקיימות (הן לא נמחקות, ואפשר להחזיר)`, archiveOld, (v) => { archiveOld = v; }) : null,
    h('div', { class: 'btn-row mt' },
      h('button', { class: 'btn', onclick: async () => {
        await store.makeSnapshot('לפני החלת המסמך המאוחד על המטרות');
        if (goals.length && archiveOld && existing.length) await store.putMany('goals', existing.map((g) => ({ ...g, status: 'archived', history: [...(g.history || []), { at: Date.now(), text: 'הועברה לארכיון בעקבות המסמך המאוחד' }] })));
        if (goals.length) await store.putMany('goals', goals, { logText: `נטענו ${goals.length} מטרות מהמסמך המאוחד` });
        if (prios) await store.put('settings', { ...store.settings(), priorities: prios });
        api.close(); toast('המטרות עודכנו'); location.hash = '#/goals';
      } }, 'אישור והחלה'),
      h('button', { class: 'btn secondary', onclick: () => api.close() }, 'ביטול'))));
}

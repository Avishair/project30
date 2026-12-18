// Career: income growth and professional development.
import * as store from '../data/store.js';
import { h, topbar, field, input, amountInput, select, seg, openSheet, toast, empty, icon, fmtDate, fmtMoney, num, progress, checkbox, confirmDialog, plant } from '../ui.js';
import { today } from './common.js';
import { uid } from '../core/model.js';
import { tabs, allItems, taskRow, taskSheet } from './tasks.js';
import { saveFile } from '../data/backup.js';
import * as P from '../core/plan.js';
import { cycleName } from './plan.js';

const LOG_TYPES = { achievement: 'הישג', initiative: 'יוזמה', feedback: 'פידבק' };
const REQ_STATUS = { planned: 'מתוכננת', pending: 'ממתינה לתשובה', approved: 'אושרה', partial: 'אושרה חלקית', rejected: 'נדחתה' };
const OPP_STATUS = { idea: 'רעיון', applied: 'הוגשה מועמדות', interview: 'בראיונות', offer: 'התקבלה הצעה', declined: 'ויתרתי', rejected: 'נדחה' };
const SCORES = [['interest', 'עניין מקצועי'], ['autonomy', 'אחריות ועצמאות'], ['growth', 'אפשרויות התפתחות'], ['workload', 'עומס עבודה (5 = סביר)'], ['fit', 'תרומה למטרות ארוכות טווח']];
let tab = 'overview';
const all = (type) => store.all('career').filter((x) => x.type === type);

export function renderCareer(params) {
  if (params.tab) tab = params.tab;
  const s = store.settings();
  const sal = s.salary || {};
  const t = today();
  const careerGoals = store.all('goals').filter((g) => g.status !== 'archived' && /קריירה/.test(g.category || ''));
  const items = allItems().filter((it) => careerGoals.some((g) => g.id === it.goalId) || it.ref?.career).filter((it) => !it.cancelled);
  // v3 identity: the thinking figure beside the title, salary against target as the lead number.
  const head = h('div', null,
    h('header', { class: 'page-head career-head' },
      h('div', { class: 'ph-text' }, h('h1', null, 'קריירה'), h('div', { class: 'fin-meta2' }, 'הגדלת הכנסה והתפתחות מקצועית')),
      h('div', { class: 'career-fig' }, plant('thinking', { motion: 'enter' }))),
    tabs('career'),
    h('div', { class: 'career-tabs' }, seg([['overview', 'סקירה'], ['log', 'יומן הישגים'], ['talk', 'שיחת שכר'], ['opps', 'הזדמנויות']], tab, (v) => { tab = v; location.hash = `#/career?tab=${v}`; })));
  let body;
  if (tab === 'overview') {
    const gap = sal.netTarget && sal.currentNet ? sal.netTarget - sal.currentNet : null;
    const open = items.filter((it) => !it.done).sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1);
    const reqs = all('request').sort((a, b) => (b.date || '') < (a.date || '') ? -1 : 1);
    const M = (v) => (v ? h('span', { class: 'money' }, h('bdi', null, fmtMoney(v))) : '-');
    body = [
      h('section', { class: 'career-hero' },
        h('div', { class: 'ch-col' }, h('div', { class: 'fin-label' }, 'נטו נוכחי'), h('div', { class: 'ch-big' }, M(sal.currentNet)),
          h('div', { class: 'fin-meta2' }, 'יעד ', M(sal.netTarget), ' · מינימום ', M(sal.netMin))),
        h('div', { class: 'ch-col' }, h('div', { class: 'fin-label' }, 'ברוטו נוכחי'), h('div', { class: 'ch-mid' }, M(sal.currentGross)),
          h('div', { class: 'fin-meta2' }, `${sal.grossVerified ? 'אומת בתלוש' : 'טרם אומת'} · יעד `, M(sal.grossTarget), ' · רף מעבר ', M(sal.grossMinSwitch))),
        sal.currentNet && sal.netTarget ? h('div', { class: 'ch-bar' }, progress(sal.currentNet / sal.netTarget, 'blue'),
          h('div', { class: 'fin-meta2' }, gap > 0 ? ['חסרים ', M(gap), ' נטו בחודש ליעד, ', M(gap * 12), ' בשנה.'] : 'הגעת ליעד הנטו.')) : h('p', { class: 'fin-note ch-bar' }, 'כשיוזנו שכר נוכחי ויעד, תופיע כאן ההתקדמות.'),
        h('a', { class: 'link ch-link', href: '#/settings/general' }, 'עדכון שכר ויעדים')),
      incomeSim(sal),
      h('section', { class: 'hsec' },
        h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, 'אבני דרך ומשימות'), h('button', { class: 'link', type: 'button', onclick: () => taskSheet(null, { goalId: careerGoals[0]?.id }) }, 'משימה חדשה')),
        open.length ? h('div', { class: 'trows' }, open.slice(0, 10).map((it) => taskRow(it, t)))
          : h('div', { class: 'empty-fig' }, plant('tasks', { motion: 'none' }), h('p', { class: 'fin-note' }, 'אין משימות פתוחות בקריירה.'))),
      h('section', { class: 'hsec' },
        h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, 'בקשות שכר וקידום'), h('button', { class: 'link', type: 'button', onclick: () => requestSheet(null) }, 'בקשה חדשה')),
        reqs.length ? h('div', { class: 'rows' }, reqs.map((r) => h('button', { class: 'erow', type: 'button', onclick: () => requestSheet(r) },
          h('div', { class: 'grow' }, h('div', { class: 'erow-t pv' }, `${fmtDate(r.date, { year: true })} · ${r.withWhom || ''}`), h('div', { class: 'fin-meta2' }, `${REQ_STATUS[r.status] || ''}`, r.asked ? [' · ביקשתי ', M(r.asked)] : null, r.followUp ? ` · מעקב ${fmtDate(r.followUp)}` : null)),
          h('span', { class: `status-dot ${r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : 'amber'}` }, REQ_STATUS[r.status] || ''))))
          : h('p', { class: 'fin-note' }, 'עדיין לא תועדה בקשה.')),
    ];
  } else if (tab === 'log') {
    const entries = store.all('career').filter((x) => LOG_TYPES[x.type]).sort((a, b) => ((b.date || '') > (a.date || '') ? 1 : -1));
    body = [
      h('div', { class: 'btn-row mb' }, Object.entries(LOG_TYPES).map(([k, v]) => h('button', { class: 'btn small secondary', onclick: () => logSheet(null, k) }, `+ ${v}`))),
      entries.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, entries.map((e) => h('button', { class: 'row', style: { alignItems: 'flex-start' }, onclick: () => logSheet(e) },
        h('span', { class: `pill ${e.type === 'achievement' ? 'green' : e.type === 'feedback' ? 'blue' : ''}` }, LOG_TYPES[e.type]),
        h('div', { class: 'grow' }, h('div', { class: 'title' }, e.title), h('div', { class: 'meta' }, [fmtDate(e.date, { year: true }), e.client, e.from].filter(Boolean).join(' · ')),
          e.impact ? h('div', { class: 'small', style: { marginTop: '4px' } }, e.impact) : null)))) : empty('יומן ריק. כדאי לרשום כל הצלחה, יוזמה או פידבק כשהם קורים - זה חומר הגלם לשיחת השכר.'),
    ];
  } else if (tab === 'talk') body = talkPrep();
  else body = opportunities();
  return h('div', null, head, body);
}

function logSheet(e0, type = 'achievement') {
  const e = e0 ? { ...e0 } : { type, date: today(), title: '', details: '', impact: '', client: '', from: '' };
  openSheet(e0 ? 'עריכה' : `${LOG_TYPES[e.type]} חדש`, (api) => {
    let tp = e.type;
    const title = input({ value: e.title, placeholder: tp === 'feedback' ? 'מה נאמר?' : 'מה עשיתי?', autofocus: true });
    const date = input({ type: 'date', value: e.date || today() });
    const client = input({ value: e.client || '', placeholder: 'לקוח / פרויקט' });
    const from = input({ value: e.from || '', placeholder: 'ממי (בפידבק)' });
    const details = h('textarea', { class: 'input', rows: 3, placeholder: 'פרטים' }, e.details || '');
    const impact = h('textarea', { class: 'input', rows: 2, placeholder: 'מה יצא מזה? תוצאה, מספר, חיסכון, לקוח מרוצה…' }, e.impact || '');
    return h('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      if (!title.value.trim()) return toast('נא למלא כותרת');
      await store.put('career', { ...e, type: tp, title: title.value.trim(), date: date.value, client: client.value.trim(), from: from.value.trim(), details: details.value, impact: impact.value }, { logText: `קריירה - ${LOG_TYPES[tp]}: ${title.value}` });
      if (!e0) toast(`נרשם ביומן: ${LOG_TYPES[tp]}`, { plant: 'success' });
      api.close();
    } }, h('div', { class: 'field' }, seg(Object.entries(LOG_TYPES), tp, (v) => { tp = v; })),
      field('כותרת', title), h('div', { class: 'grid2' }, field('תאריך', date), field('לקוח / פרויקט', client)), field('ממי', from), field('פרטים', details), field('השפעה / תוצאה', impact),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        e0 ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { api.close(); await store.trash('career', e0.id); } }, 'מחיקה') : null));
  });
}

function requestSheet(r0) {
  const r = r0 ? { ...r0 } : { type: 'request', date: today(), withWhom: '', asked: null, status: 'planned', response: '', commitments: '', followUp: null };
  openSheet(r0 ? 'בקשת שכר / קידום' : 'בקשה חדשה', (api) => {
    const date = input({ type: 'date', value: r.date || '' });
    const who = input({ value: r.withWhom || '', placeholder: 'עם מי' });
    const asked = amountInput({ value: r.asked ?? '', placeholder: 'ברוטו שביקשתי' });
    const status = select(Object.entries(REQ_STATUS), r.status);
    const response = h('textarea', { class: 'input', rows: 2, placeholder: 'מה נאמר בתשובה' }, r.response || '');
    const commitments = h('textarea', { class: 'input', rows: 2, placeholder: 'התחייבויות שניתנו (מה, עד מתי)' }, r.commitments || '');
    const follow = input({ type: 'date', value: r.followUp || '' });
    let makeTask = !r0;
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const out = await store.put('career', { ...r, date: date.value || null, withWhom: who.value.trim(), asked: num(asked.value), status: status.value, response: response.value, commitments: commitments.value, followUp: follow.value || null }, { logText: 'עודכנה בקשת שכר' });
      if (makeTask && out.followUp) await store.put('tasks', { id: uid('t'), title: `מעקב אחר תשובה - ${out.withWhom || 'בקשת שכר'}`, dueDate: out.followUp, priority: 1, status: 'open', subtasks: [], goalId: store.all('goals').find((g) => /קריירה/.test(g.category || ''))?.id || null, career: true });
      api.close();
    } }, h('div', { class: 'grid2' }, field('תאריך', date), field('עם מי', who)), field('סכום שביקשתי', asked), field('סטטוס', status), field('תשובה', response), field('התחייבויות', commitments), field('מועד מעקב', follow),
      !r0 ? checkbox('ליצור משימת מעקב בתאריך הזה', makeTask, (v) => { makeTask = v; }) : null,
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'), r0 ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { api.close(); await store.trash('career', r0.id); } }, 'מחיקה') : null));
  });
}

// ---------- Salary talk preparation ----------
function talkPrep() {
  const s = store.settings();
  const sal = s.salary || {};
  const prep = store.get('career', 'prep') || { id: 'prep', type: 'prep', askGross: sal.grossTarget ?? null, minGross: sal.grossMinSwitch ?? null, why: '', market: '', questions: '', planB: '', include: {} };
  const entries = store.all('career').filter((x) => x.type === 'achievement' || x.type === 'initiative' || x.type === 'feedback').sort((a, b) => ((b.date || '') > (a.date || '') ? 1 : -1));
  const f = {
    askGross: amountInput({ value: prep.askGross ?? '' }), minGross: amountInput({ value: prep.minGross ?? '' }),
    why: h('textarea', { class: 'input', rows: 3, placeholder: 'המסר המרכזי: למה מגיעה לי העלאה עכשיו' }, prep.why || ''),
    market: h('textarea', { class: 'input', rows: 2, placeholder: 'מה ידוע על השוק (מקור + תאריך)' }, prep.market || ''),
    questions: h('textarea', { class: 'input', rows: 2, placeholder: 'שאלות שאשאל: מסלול קידום, לוח זמנים, מה נדרש ממני' }, prep.questions || ''),
    planB: h('textarea', { class: 'input', rows: 2, placeholder: 'אם התשובה שלילית: מה אבקש במקום, ומה אעשה' }, prep.planB || ''),
  };
  const include = { ...(prep.include || {}) };
  const save = async () => { await store.put('career', { ...prep, askGross: num(f.askGross.value), minGross: num(f.minGross.value), why: f.why.value, market: f.market.value, questions: f.questions.value, planB: f.planB.value, include }, { silent: true }); };
  for (const el of Object.values(f)) el.addEventListener('change', save);
  const summary = () => {
    const chosen = entries.filter((e) => include[e.id] !== false);
    const lines = ['הכנה לשיחת שכר', '', `בקשה: ${f.askGross.value ? fmtMoney(num(f.askGross.value)) + ' ברוטו' : '-'} · רף מינימלי: ${f.minGross.value ? fmtMoney(num(f.minGross.value)) : '-'}`, '', 'המסר המרכזי:', f.why.value || '-', '', 'הישגים ויוזמות:'];
    for (const e of chosen.filter((x) => x.type !== 'feedback')) lines.push(`• ${e.title}${e.client ? ' (' + e.client + ')' : ''}${e.impact ? ' - ' + e.impact : ''}`);
    const fb = chosen.filter((x) => x.type === 'feedback');
    if (fb.length) { lines.push('', 'פידבקים:'); for (const e of fb) lines.push(`• "${e.title}"${e.from ? ' - ' + e.from : ''}`); }
    lines.push('', 'מידע על השוק:', f.market.value || '-', '', 'שאלות:', f.questions.value || '-', '', 'תוכנית ב׳:', f.planB.value || '-');
    return lines.join('\n');
  };
  return [
    h('section', { class: 'card glass' }, h('h2', null, 'הסכום'),
      h('div', { class: 'grid2' }, field('אבקש (ברוטו)', f.askGross), field('הרף המינימלי שלי', f.minGross)),
      h('p', { class: 'tiny muted', style: { margin: 0 } }, `היעד שבהגדרות: ${sal.grossTarget ? fmtMoney(sal.grossTarget) : '-'} ברוטו (עדיין בבחינה). המערכת לא מחשבת מס - נטו יאומת מהתלוש.`)),
    h('section', { class: 'card glass' }, field('המסר המרכזי', f.why), field('שוק העבודה', f.market), field('שאלות', f.questions), field('תוכנית ב׳', f.planB)),
    h('div', { class: 'section-title' }, `טיעונים מהיומן (${entries.length})`),
    entries.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, entries.map((e) => h('label', { class: 'row', style: { cursor: 'pointer', alignItems: 'flex-start' } },
      h('input', { type: 'checkbox', checked: include[e.id] !== false, style: { width: '20px', height: '20px' }, onchange: (ev) => { include[e.id] = ev.target.checked; save(); } }),
      h('div', { class: 'grow' }, h('div', { class: 'title small' }, `${LOG_TYPES[e.type]}: ${e.title}`), e.impact ? h('div', { class: 'meta' }, e.impact) : null)))) : empty('אין עדיין רשומות ביומן. הוסף הישגים ויוזמות בלשונית "יומן הישגים", והם יופיעו כאן.'),
    h('div', { class: 'btn-row mt' },
      h('button', { class: 'btn', onclick: async () => { await save(); const txt = summary(); try { await navigator.clipboard.writeText(txt); toast('הסיכום הועתק'); } catch { await saveFile('salary-talk-prep.txt', txt, 'text/plain'); } } }, 'העתקת סיכום לשיחה'),
      h('button', { class: 'btn secondary', onclick: async () => { await save(); toast('נשמר'); } }, 'שמירה')),
  ];
}

// ---------- Opportunities & offer comparison ----------
function opportunities() {
  const s = store.settings();
  const sal = s.salary || {};
  const opps = all('opportunity').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const current = { id: 'current', company: 'המשרה הנוכחית', role: '', gross: sal.currentGross, net: sal.currentNet, benefits: '', scores: (store.get('career', 'current-scores') || {}).scores || {} };
  const cols = [current, ...opps.filter((o) => !['declined', 'rejected'].includes(o.status))];
  const avg = (o) => { const v = SCORES.map(([k]) => Number(o.scores?.[k])).filter((x) => x >= 1); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const cell = (v) => h('td', { style: { padding: '8px 10px', borderTop: '1px solid var(--line)', whiteSpace: 'nowrap' } }, v ?? '-');
  return [
    h('div', { class: 'btn-row mb' }, h('button', { class: 'btn small', onclick: () => oppSheet(null) }, 'הזדמנות חדשה'), h('button', { class: 'btn small secondary', onclick: () => oppSheet(current, true) }, 'דירוג המשרה הנוכחית')),
    opps.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, opps.map((o) => h('button', { class: 'row', onclick: () => oppSheet(o) },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, `${o.company}${o.role ? ' · ' + o.role : ''}`), h('div', { class: 'meta' }, `${OPP_STATUS[o.status]}${o.gross ? ' · ' + fmtMoney(o.gross) + ' ברוטו' : ''}${o.appliedAt ? ' · הוגש ' + fmtDate(o.appliedAt) : ''}`)),
      h('span', { class: 'pill' }, OPP_STATUS[o.status])))) : empty('אין הזדמנויות פתוחות. העדיפות שלך היא להישאר אם יהיה אופק מתאים - כאן מתעדים אלטרנטיבות כשהן מופיעות.'),
    cols.length > 1 ? [h('div', { class: 'section-title' }, 'השוואה'),
      h('div', { class: 'card glass', style: { padding: 0, overflowX: 'auto' } }, h('table', { style: { borderCollapse: 'collapse', width: '100%', fontSize: '14px' } },
        h('thead', null, h('tr', null, h('th', { style: { textAlign: 'right', padding: '10px' } }, ''), cols.map((c) => h('th', { style: { textAlign: 'right', padding: '10px' } }, c.company)))),
        h('tbody', null,
          h('tr', null, cell('ברוטו'), cols.map((c) => cell(c.gross ? fmtMoney(c.gross) : null))),
          h('tr', null, cell('נטו (משוער / מתלוש)'), cols.map((c) => cell(c.net ? fmtMoney(c.net) : null))),
          h('tr', null, cell('תנאים נוספים'), cols.map((c) => cell(c.benefits || null))),
          SCORES.map(([k, l]) => h('tr', null, cell(l), cols.map((c) => cell(c.scores?.[k] ? `${c.scores[k]}/5` : null)))),
          h('tr', null, cell(h('strong', null, 'ממוצע דירוגים')), cols.map((c) => cell(avg(c) != null ? h('strong', null, avg(c).toFixed(1)) : null)))))),
      h('p', { class: 'tiny muted' }, 'הדירוגים שלך, 1-5. הנטו מוזן ידנית - אין כאן חישוב מס. ההשוואה עוזרת להחליט, לא מחליטה במקומך.')] : null,
  ];
}

function oppSheet(o0, isCurrent = false) {
  const o = o0 ? JSON.parse(JSON.stringify(o0)) : { type: 'opportunity', company: '', role: '', status: 'idea', gross: null, net: null, benefits: '', scores: {}, appliedAt: null, notes: '', link: '' };
  openSheet(isCurrent ? 'דירוג המשרה הנוכחית' : o0 ? o.company : 'הזדמנות חדשה', (api) => {
    const company = input({ value: o.company, placeholder: 'חברה' });
    const role = input({ value: o.role || '', placeholder: 'תפקיד' });
    const status = select(Object.entries(OPP_STATUS), o.status);
    const gross = amountInput({ value: o.gross ?? '' }), net = amountInput({ value: o.net ?? '' });
    const benefits = input({ value: o.benefits || '', placeholder: 'רכב, קרן השתלמות, היברידי…' });
    const applied = input({ type: 'date', value: o.appliedAt || '' });
    const link = input({ value: o.link || '', placeholder: 'קישור למשרה', dir: 'ltr' });
    const notes = h('textarea', { class: 'input', rows: 2 }, o.notes || '');
    const scores = { ...(o.scores || {}) };
    const scoreRows = SCORES.map(([k, l]) => h('div', { class: 'field' }, h('span', null, l), seg([1, 2, 3, 4, 5].map((n) => [n, String(n)]), scores[k] || null, (v) => { scores[k] = v; })));
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (isCurrent) { await store.put('career', { id: 'current-scores', type: 'current-scores', scores }); api.close(); return; }
      if (!company.value.trim()) return toast('נא למלא שם חברה');
      await store.put('career', { ...o, company: company.value.trim(), role: role.value.trim(), status: status.value, gross: num(gross.value), net: num(net.value), benefits: benefits.value, appliedAt: applied.value || null, link: link.value.trim(), notes: notes.value, scores }, { logText: `הזדמנות: ${company.value}` });
      api.close();
    } },
      isCurrent ? h('p', { class: 'small muted', style: { marginTop: 0 } }, 'השכר נלקח מההגדרות. כאן מדרגים את המשרה הנוכחית כדי להשוות.') : [h('div', { class: 'grid2' }, field('חברה', company), field('תפקיד', role)), h('div', { class: 'grid2' }, field('סטטוס', status), field('תאריך הגשה', applied)),
        h('div', { class: 'grid2' }, field('ברוטו', gross), field('נטו משוער', net)), field('תנאים נוספים', benefits), field('קישור', link)],
      scoreRows, isCurrent ? null : field('הערות', notes),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'), o0 && !isCurrent ? h('button', { class: 'btn ghost', type: 'button', onclick: async () => { api.close(); await store.trash('career', o0.id); } }, 'מחיקה') : null));
  });
}

// "What if I earned X": the same plan with another income - budget, overdraft pace, what becomes possible.
function incomeSim(sal) {
  const t = today();
  const state = store.snapshot();
  const base = P.buildPlan(state, t);
  if (base.status !== 'ok') return null;
  const inp = amountInput({ class: 'input', placeholder: String(Math.round(sal.netTarget || base.income.amount + 1000)), 'aria-label': 'הכנסה חודשית לבדיקה' });
  const out = h('div', { class: 'sim-out', 'aria-live': 'polite' });
  const M = (v) => h('span', { class: 'money' }, h('bdi', null, fmtMoney(v)));
  const show = () => {
    const v = num(inp.value || inp.placeholder);
    if (!v || v <= 0) return out.replaceChildren();
    const p = P.buildPlan(state, t, { incomeOverride: v });
    const diff = v - base.income.amount;
    out.replaceChildren(
      h('p', { class: 'fin-note' }, diff >= 0 ? 'עוד ' : 'פחות ', M(Math.abs(diff)), ' בחודש. עם אותו תקציב ריאלי:'),
      h('div', { class: 'plan4' },
        h('div', { class: 'cell' }, h('div', { class: 'k' }, 'עודף במחזור'), h('div', { class: 'v' }, M(p.surplus))),
        h('div', { class: 'cell' }, h('div', { class: 'k' }, p.inOverdraft ? 'לצמצום המינוס' : 'לחיסכון'), h('div', { class: 'v' }, M(p.inOverdraft ? p.reduce : p.save))),
        h('div', { class: 'cell' }, h('div', { class: 'k' }, 'יציאה מהמינוס'), h('div', { class: 'v vtext' }, p.exit?.already ? 'לא במינוס' : p.exit?.insufficient ? 'טרם ניתן לאמוד' : p.exit ? cycleName(p.exit.key) : 'אין עודף'))),
      base.exit && p.exit && !p.exit.already && base.exit.cycles > p.exit.cycles ? h('p', { class: 'fin-note' }, `מקדים את היציאה מהמינוס ב-${base.exit.cycles - p.exit.cycles} מחזורים.`) : null,
      p.gap > 0 ? h('p', { class: 'fin-note warn-line' }, 'גם בהכנסה הזו חסרים ', M(p.gap), ' לתקציב ריאלי.') : null);
  };
  inp.addEventListener('input', show);
  show();
  return h('section', { class: 'hsec' }, h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, 'מה ישתנה עם הכנסה אחרת?')),
    h('p', { class: 'fin-meta2', style: { marginTop: 0 } }, 'הכנסה היום (בפועל): ', M(base.income.amount), '. הקלד הכנסה חודשית נטו לבדיקה.'),
    inp, out);
}

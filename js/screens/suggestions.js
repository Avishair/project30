// Recommendations screen. The system suggests; the user decides. Nothing is added automatically.
import * as store from '../data/store.js';
import { visibleInsights, computeInsights, factsHash } from '../core/insights.js';
import { openKnowledge, knowledgeLibrary } from './knowledge.js';
import { openExplain } from './explain.js';
import { addDays } from '../core/dates.js';
import { h, topbar, seg, openSheet, toast, empty, fmtMoney, fmtInstant, field, input } from '../ui.js';
import { S, today } from './common.js';
import { tabs, taskSheet } from './tasks.js';
import { goalSheet } from './goals.js';
import { budgetEditor } from './finance.js';
import { uid } from '../core/model.js';
import { cycleOf } from '../core/finance.js';

const DEC = { accepted: 'אושרה', rejected: 'נדחתה', snooze: 'נדחתה למועד מאוחר', irrelevant: 'לא רלוונטית', converted: 'הפכה לפעולה' };
let showHistory = false;

async function decide(ins, decision, extra = {}) {
  await store.put('decisions', { id: `dec-${ins.key}`.replace(/[^\w:-]/g, '_').slice(0, 120), key: ins.key, ruleId: ins.ruleId || null, version: ins.version || null, hash: factsHash(ins), title: ins.title, decision, at: Date.now(), impact: ins.impact || 0, ...extra }, { logText: `המלצה "${ins.title}": ${DEC[decision]}` });
}

function reasonThen(ins, decision, label) {
  openSheet(label, (api) => {
    const r = input({ placeholder: 'למה? (אופציונלי - עוזר למערכת ולך בהמשך)' });
    const until = decision === 'snooze' ? input({ type: 'date', value: addDays(today(), 14) }) : null;
    return h('form', { onsubmit: async (e) => { e.preventDefault(); await decide(ins, decision, { reason: r.value.trim(), until: until?.value || null }); api.close(); toast('נשמר'); } },
      until ? field('להציג שוב ב-', until) : null, field('סיבה', r), h('button', { class: 'btn block', type: 'submit' }, 'שמירה'));
  });
}

function act(ins) {
  const a = ins.action || {};
  if (a.type === 'task' || a.type === 'experiment') {
    taskSheet(null, { goalId: a.goalId || null, dueDate: addDays(today(), 7) });
    setTimeout(() => { const t = document.querySelector('.sheet.open input[placeholder="מה צריך לעשות?"]'); if (t && !t.value) t.value = a.title || a.label; }, 80);
  } else if (a.type === 'goal') {
    goalSheet(null);
    setTimeout(() => { const n = document.querySelector('.sheet.open input'); if (n && !n.value) n.value = a.name || ins.title; }, 80);
  } else if (a.type === 'budget') {
    budgetEditor(cycleOf(today(), store.settings().cycleStartDay).key);
    toast(`הצעה: ${fmtMoney(a.amount)} ל${ins.title.split(':')[0]}. השינוי יישמר רק כשתלחץ "שמירה".`, { ms: 8000, privateText: 'ההצעה מולאה. השינוי יישמר רק כשתלחץ "שמירה".' });
  } else if (a.type === 'open') location.hash = a.href;
  else if (a.type === 'explain') { openExplain(); return; }
  else if (a.type === 'knowledge') { openKnowledge(a.topic); return; }
  else if (a.type === 'link') { window.open(a.href, '_blank', 'noopener'); return; }
  decide(ins, 'converted', { action: a.type });
}

export function renderSuggestions() {
  const state = S(); const t = today();
  const decisions = store.all('decisions');
  const list = visibleInsights({ ...state, tasks: store.all('tasks'), career: store.all('career') }, t, decisions);
  const total = computeInsights({ ...state, tasks: store.all('tasks'), career: store.all('career') }, t).length;
  const card = (ins) => h('section', { class: 'card glass' },
    h('div', { class: 'between' }, h('span', { class: 'pill' }, ins.domain), h('span', { class: 'tiny muted' }, `ודאות: ${ins.confidence}`)),
    h('div', { class: 'mid pv', style: { fontSize: '19px', marginTop: '8px' } }, ins.title),
    h('p', { class: 'pv', style: { margin: '8px 0 0' } }, ins.finding),
    h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, ins.why),
    h('details', { class: 'more' }, h('summary', null, 'על מה זה מבוסס'),
      ins.evidence ? h('div', { class: 'small pv' }, ins.evidence) : null, ins.period ? h('div', { class: 'tiny muted mt' }, `תקופה: ${ins.period}`) : null,
      ins.limits ? h('div', { class: 'tiny muted' }, `מגבלות: ${ins.limits}`) : null,
      ins.ruleId ? h('div', { class: 'tiny muted' }, `כלל ${ins.ruleId} (גרסה ${ins.version || 1})${ins.sources?.length ? ` · מקורות: ${ins.sources.join(', ')}` : ''}${ins.successMetric && ins.successMetric !== '-' ? ` · מדד הצלחה: ${ins.successMetric}` : ''}`) : null),
    h('div', { class: 'notice blue small mt' }, h('strong', null, 'פעולה אפשרית: '), ins.action?.label || '-',
      null),
    h('div', { class: 'btn-row mt' },
      h('button', { class: 'btn small', onclick: () => act(ins) }, ins.action?.type === 'budget' ? 'לפתוח את התקציב' : ins.action?.type === 'goal' ? 'להפוך למטרה' : ['open', 'explain', 'link', 'knowledge'].includes(ins.action?.type) ? ins.action.label : ins.action?.type === 'experiment' ? 'להפוך לניסוי' : 'להפוך למשימה'),
      ins.topic && ins.action?.type !== 'knowledge' ? h('button', { class: 'btn small ghost', onclick: () => openKnowledge(ins.topic) }, 'למה זה חשוב?') : null,
      // Few choices, one tap each. Information needs no decision: "הבנתי" only. A suggestion to act:
      // later (in two weeks), or not for me (a reason is optional). It stays quiet until its facts change.
      ins.urgency >= 2
        ? h('button', { class: 'btn small secondary', onclick: async () => { await decide(ins, 'accepted'); toast('לא יוצג שוב, אלא אם המצב ישתנה'); } }, 'הבנתי')
        : [h('button', { class: 'btn small secondary', onclick: async () => { await decide(ins, 'snooze', { until: addDays(today(), 14) }); toast('יוצג שוב בעוד שבועיים'); } }, 'אחר כך'),
          h('button', { class: 'btn small ghost', onclick: () => reasonThen(ins, 'rejected', 'לא מתאים לי') }, 'לא מתאים לי')]));
  const hist = decisions.slice().sort((a, b) => b.at - a.at);
  return h('div', null,
    topbar('המלצות', { sub: 'מה המערכת למדה ממך - ההחלטה שלך' }),
    tabs('suggest'),
    h('div', { class: 'mb' }, seg([['now', `פתוחות (${list.length})`], ['hist', `היסטוריית החלטות (${hist.length})`]], showHistory ? 'hist' : 'now', (v) => { showHistory = v === 'hist'; location.hash = '#/suggest?h=' + (showHistory ? 1 : 0); })),
    showHistory
      ? (hist.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, hist.map((d) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'title small' }, d.title), h('div', { class: 'meta' }, `${DEC[d.decision]} · ${fmtInstant(d.at)}${d.reason ? ' · ' + d.reason : ''}${d.until ? ' · עד ' + d.until : ''}`)),
          h('button', { class: 'btn small ghost', onclick: () => store.purge('decisions', [d.id]) }, 'להחזיר')))) : empty('עוד לא התקבלו החלטות.'))
      : (list.length ? list.map(card) : empty(total ? 'טיפלת בכל ההמלצות הפתוחות.' : 'עוד אין מספיק נתונים להמלצות. אחרי ייבוא כמה חודשים של עסקאות וסיווג שלהן, יופיעו כאן המלצות.')),
    knowledgeLibrary(),
    h('p', { class: 'tiny muted mt' }, 'ההמלצות מחושבות במכשיר, מתוך הנתונים שלך בלבד, בעזרת כללים וסטטיסטיקה פשוטה. בלי בינה מלאכותית חיצונית. שום המלצה לא משנה מטרה, תקציב או הרגל בלי אישור שלך. קשר סטטיסטי אינו בהכרח סיבה.'));
}

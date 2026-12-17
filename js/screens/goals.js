// Dynamic goals: every goal is an editable object (no hard-coded content).
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { h, topbar, field, input, amountInput, select, seg, openSheet, toast, num, progress, fmtMoney, fmtDate, empty, icon, confirmDialog } from '../ui.js';
import { S, today } from './common.js';
import { uid } from '../core/model.js';
import { goalsTabs } from './goaldoc.js';

const STATUS = { active: 'פעילה', paused: 'מושהית', done: 'הושלמה', archived: 'בארכיון' };

export function renderGoals(params) {
  const state = S(); const t = today();
  const show = params.show || 'active';
  const goals = state.goals.filter((g) => (show === 'all' ? g.status !== 'archived' : show === 'archived' ? g.status === 'archived' : g.status === 'active' || g.status === 'paused'))
    .sort((a, b) => (a.priority || 99) - (b.priority || 99));
  const ordered = state.goals.filter((g) => g.status === 'active' || g.status === 'paused').sort((a, b) => (a.priority || 99) - (b.priority || 99));
  async function move(g, dir) {
    const i = ordered.findIndex((x) => x.id === g.id), j = i + dir;
    if (j < 0 || j >= ordered.length) return;
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    await store.putMany('goals', ordered.map((x, k) => ({ ...x, priority: k + 1 })), { logText: `סדר העדיפויות שונה: ${g.name}` });
  }
  const card = (g) => {
    const m = F.goalMetric(g, state, t);
    const ms = g.milestones || [];
    const done = ms.filter((x) => x.done).length;
    const next = ms.filter((x) => !x.done).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1))[0];
    const fmtV = (v) => (g.unit === 'money' || ['emergency_fund', 'net_salary', 'gross_salary', 'overdraft'].includes(g.metricSource) ? fmtMoney(v) : v == null ? '-' : String(v));
    return h('section', { class: 'card glass' },
      h('div', { class: 'between' },
        h('button', { style: { background: 'none', border: 0, padding: 0, textAlign: 'right', cursor: 'pointer', flex: 1, minWidth: 0 }, onclick: () => goalSheet(g) },
          h('div', { class: 'tiny muted' }, `עדיפות ${g.priority || '-'}${g.category ? ' · ' + g.category : ''}${g.status !== 'active' ? ' · ' + STATUS[g.status] : ''}${g.quarter ? ' · ' + g.quarter : ''}`),
          h('div', { class: 'mid', style: { fontSize: '20px', marginTop: '2px' } }, g.name)),
        g.status === 'active' || g.status === 'paused' ? h('div', { class: 'flex', style: { gap: '4px' } },
          h('button', { class: 'icon-btn', 'aria-label': 'העלאת עדיפות', onclick: () => move(g, -1) }, icon('up', 18)),
          h('button', { class: 'icon-btn', 'aria-label': 'הורדת עדיפות', onclick: () => move(g, 1) }, icon('down', 18))) : null),
      g.why ? h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, g.why) : null,
      m.pct != null ? h('div', { class: 'mt' }, h('div', { class: 'between small' }, h('span', { class: 'muted' }, g.metricLabel || F.METRIC_SOURCES[g.metricSource]), h('span', null, `${fmtV(m.current)} / ${fmtV(m.target)} · ${Math.round(m.pct * 100)}%`)), progress(m.pct, 'green'))
        : h('div', { class: 'tiny muted mt' }, g.metricSource === 'none' || !g.metricSource ? 'מטרה איכותית - ההתקדמות נמדדת באבני הדרך' : 'אין עדיין ערך נוכחי או יעד מספרי'),
      ms.length ? h('div', { class: 'mt' }, h('div', { class: 'between small' }, h('span', { class: 'muted' }, 'אבני דרך ומשימות'), h('span', null, `${done}/${ms.length}`)), progress(done / ms.length, 'blue'),
        h('div', { class: 'stack mt' }, ms.slice().sort((a, b) => (a.done - b.done) || ((a.date || '9') < (b.date || '9') ? -1 : 1)).slice(0, 6).map((x) =>
          h('label', { class: 'check', style: { minHeight: '36px' } }, h('input', { type: 'checkbox', checked: !!x.done, onchange: (e) => toggleMs(g, x.id, e.target.checked) }),
            h('span', { class: `small ${x.done ? 'muted' : ''}`, style: { textDecoration: x.done ? 'line-through' : 'none' } }, x.title, x.date ? h('span', { class: x.date < t && !x.done ? 'neg' : 'muted' }, ` · ${fmtDate(x.date)}`) : null)))),
        ms.length > 6 ? h('button', { class: 'btn small ghost', onclick: () => goalSheet(g) }, `עוד ${ms.length - 6}…`) : null) : null,
      g.targetDate ? h('div', { class: 'tiny muted mt' }, `תאריך יעד: ${fmtDate(g.targetDate, { year: true })}`) : null);
  };
  return h('div', null, topbar('המטרות שלי', { sub: `${store.settings().targetYear || ''}`, actions: [h('button', { class: 'btn small primary', onclick: () => goalSheet(null) }, 'מטרה חדשה')] }),
    goalsTabs('goals'),
    h('div', { class: 'mb' }, seg([['active', 'פעילות'], ['all', 'הכול'], ['archived', 'ארכיון']], show, (v) => { location.hash = `#/goals?show=${v}`; })),
    goals.length ? goals.map(card) : empty(show === 'archived' ? 'אין מטרות בארכיון.' : 'עוד לא הוגדרו מטרות. אפשר להוסיף ידנית או לייבא מקובץ נתוני הפתיחה.', h('button', { class: 'btn', onclick: () => goalSheet(null) }, 'מטרה חדשה')),
    h('p', { class: 'tiny muted mt' }, 'אחוזי התקדמות מוצגים רק למטרות שאפשר למדוד במספר. קרן הביטחון מחושבת לפי כסף שנצבר בפועל.'));
}

async function toggleMs(g, msId, done) {
  const cur = store.get('goals', g.id);
  const milestones = (cur.milestones || []).map((m) => (m.id === msId ? { ...m, done, doneAt: done ? Date.now() : null } : m));
  const m = milestones.find((x) => x.id === msId);
  await store.put('goals', { ...cur, milestones, history: [...(cur.history || []), { at: Date.now(), text: `${done ? 'הושלם' : 'בוטל סימון'}: ${m.title}` }].slice(-200) });
}

export function goalSheet(g0) {
  const state = S();
  const g = g0 ? JSON.parse(JSON.stringify(g0)) : { name: '', status: 'active', metricSource: 'none', milestones: [], priority: state.goals.filter((x) => x.status === 'active').length + 1, startDate: today() };
  openSheet(g0 ? 'עריכת מטרה' : 'מטרה חדשה', (api) => {
    const name = input({ value: g.name });
    const desc = h('textarea', { class: 'input', rows: 2 }, g.description || '');
    const why = h('textarea', { class: 'input', rows: 2 }, g.why || '');
    const category = input({ value: g.category || '', placeholder: 'כספים / קריירה / רילוקיישן / בריאות / אישי' });
    const start = input({ type: 'date', value: g.startDate || '' });
    const target = input({ type: 'date', value: g.targetDate || '' });
    const quarter = select([['', 'ללא'], ...['Q1', 'Q2', 'Q3', 'Q4'].map((q) => [q, `רבעון ${q.slice(1)}`])], g.quarter || '');
    const status = select(Object.entries(STATUS), g.status);
    const metric = select(Object.entries(F.METRIC_SOURCES), g.metricSource || 'none');
    const metricLabel = input({ value: g.metricLabel || '', placeholder: 'למשל: חודשים רצופים עם עודף' });
    const cur = amountInput({ value: g.currentValue ?? '' });
    const tgt = amountInput({ value: g.targetValue ?? '' });
    const base = amountInput({ value: g.baseline ?? '', placeholder: '0' });
    const deps = select([['', 'אין'], ...state.goals.filter((x) => x.id !== g.id).map((x) => [x.id, x.name])], (g.dependsOn || [])[0] || '');
    const notes = h('textarea', { class: 'input', rows: 3 }, g.notes || '');
    const curWrap = field('ערך נוכחי', cur);
    const metricInfo = h('div', { class: 'tiny muted', style: { margin: '-6px 4px 12px' } });
    const updMetric = () => {
      curWrap.hidden = metric.value !== 'manual';
      metricInfo.textContent = metric.value === 'overdraft' ? 'ערך פתיחה = היתרה השלילית בתחילת הדרך (למשל ‎-2853). ההתקדמות = כמה ממנה כבר נסגר.' : metric.value === 'emergency_fund' ? 'מחושב מהפקדות ומשיכות חיסכון שנרשמו, ומיתרת החיסכון ההתחלתית שבהגדרות.' : metric.value === 'none' ? 'ללא אחוז התקדמות. ההתקדמות נמדדת באבני הדרך.' : '';
    };
    metric.addEventListener('change', updMetric); updMetric();
    const msBox = h('div');
    const drawMs = () => msBox.replaceChildren(...(g.milestones || []).map((m, i) => {
      const ti = input({ value: m.title, 'aria-label': 'אבן דרך' }); ti.addEventListener('input', () => { m.title = ti.value; });
      const di = input({ type: 'date', value: m.date || '', style: { maxWidth: '160px' } }); di.addEventListener('change', () => { m.date = di.value || null; });
      return h('div', { class: 'flex', style: { marginBottom: '8px' } },
        h('input', { type: 'checkbox', checked: !!m.done, style: { width: '22px', height: '22px' }, onchange: (e) => { m.done = e.target.checked; } }), ti, di,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'הסרה', onclick: () => { g.milestones.splice(i, 1); drawMs(); } }, icon('close', 16)));
    }), h('button', { class: 'btn small secondary', type: 'button', onclick: () => { (g.milestones ||= []).push({ id: uid('ms'), title: '', date: null, done: false }); drawMs(); } }, 'הוספת אבן דרך / משימה'));
    drawMs();
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return toast('נא לתת שם למטרה');
      const out = {
        ...g, name: name.value.trim(), description: desc.value, why: why.value, category: category.value.trim(), startDate: start.value || null,
        targetDate: target.value || null, quarter: quarter.value || null, status: status.value, metricSource: metric.value, metricLabel: metricLabel.value.trim(),
        currentValue: cur.value === '' ? null : num(cur.value), targetValue: tgt.value === '' ? null : num(tgt.value), baseline: base.value === '' ? null : num(base.value),
        dependsOn: deps.value ? [deps.value] : [], notes: notes.value, milestones: (g.milestones || []).filter((m) => m.title.trim()),
      };
      const changes = [];
      if (g0) for (const k of ['name', 'targetDate', 'status', 'targetValue', 'metricSource', 'currentValue']) if (String(g0[k] ?? '') !== String(out[k] ?? '')) changes.push(`${k}: ${g0[k] ?? '-'} → ${out[k] ?? '-'}`);
      out.history = [...(g.history || []), { at: Date.now(), text: g0 ? (changes.join(' · ') || 'עודכנה') : 'נוצרה' }].slice(-200);
      await store.put('goals', out, { logText: `${g0 ? 'עודכנה' : 'נוספה'} מטרה: ${out.name}` });
      api.close();
    } },
      field('שם המטרה', name), field('תיאור', desc), field('למה זה חשוב לי', why),
      h('div', { class: 'grid2' }, field('קטגוריה', category), field('סטטוס', status)),
      h('div', { class: 'grid2' }, field('תאריך התחלה', start), field('תאריך יעד', target)),
      field('שיוך לרבעון', quarter),
      h('div', { class: 'section-title', style: { margin: '10px 4px' } }, 'מדד הצלחה'),
      field('מקור המדידה', metric), metricInfo, field('שם המדד (אופציונלי)', metricLabel), curWrap,
      h('div', { class: 'grid2' }, field('ערך יעד', tgt), field('ערך פתיחה', base)),
      h('div', { class: 'section-title', style: { margin: '10px 4px' } }, 'אבני דרך ומשימות'), msBox,
      field('תלויה במטרה', deps), field('הערות', notes),
      g0?.history?.length ? h('details', { class: 'more' }, h('summary', null, `היסטוריית שינויים (${g0.history.length})`), g0.history.slice().reverse().slice(0, 40).map((x) => h('div', { class: 'tiny muted' }, `${new Date(x.at).toLocaleDateString('he-IL')} - ${x.text}`))) : null,
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        g0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => {
          if (!(await confirmDialog({ title: 'מחיקת מטרה', text: 'המטרה תועבר לסל ותוכל לשחזר אותה. אם אתה רק רוצה להוציא אותה מהרשימה, עדיף לשנות סטטוס ל"בארכיון".', confirm: 'העברה לסל', danger: true }))) return;
          api.close(); await store.trash('goals', g0.id); toast('המטרה הועברה לסל', { action: 'ביטול', onAction: () => store.untrash('goals', g0.id) });
        } }, 'מחיקה') : null));
  });
}

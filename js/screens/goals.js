// Dynamic goals: every goal is an editable object (no hard-coded content).
import * as store from '../data/store.js';
import * as F from '../core/finance.js';
import { h, topbar, field, input, amountInput, select, seg, openSheet, toast, num, progress, fmtMoney, fmtDate, empty, icon, confirmDialog, plant } from '../ui.js';
import { S, today } from './common.js';
import { uid } from '../core/model.js';
import { goalsTabs } from './goaldoc.js';
import { markRecent, isRecent, sinceRecent } from './tasks.js';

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
  const isMoney = (g) => g.unit === 'money' || ['emergency_fund', 'net_salary', 'gross_salary', 'overdraft'].includes(g.metricSource);
  const fmtV = (g, v) => (v == null ? '-' : isMoney(g) ? fmtMoney(v) : String(v));
  const nextMs = (g) => (g.milestones || []).filter((x) => !x.done).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1))[0];
  const wide = matchMedia('(min-width: 960px)').matches;
  // v3: one goal in focus (the top priority), then the rest "on the agenda".
  const focusGoal = show === 'archived' ? null : goals.find((g) => g.status === 'active') || null;
  const focus = (g) => {
    const m = F.goalMetric(g, state, t);
    const ms = g.milestones || [];
    const done = ms.filter((x) => x.done).length;
    const open = ms.filter((x) => !x.done || isRecent(`${g.id}/${x.id}`)).sort((a, b) => ((a.date || '9') < (b.date || '9') ? -1 : 1)).slice(0, 3);
    const pct = m.pct != null ? Math.round(m.pct * 100) : ms.length ? Math.round((done / ms.length) * 100) : null;
    return h('section', { class: 'gfocus' },
      h('div', { class: 'gf-text' },
        h('div', { class: 'between gf-top' }, h('div', { class: 'fin-label' }, 'במיקוד'),
          (g.status === 'active' || g.status === 'paused') && ordered.length > 1 ? h('span', { class: 'gr-order' },
            h('button', { class: 'link small-link', type: 'button', onclick: () => move(g, 1) }, icon('down', 14), 'להוריד בעדיפות')) : null),
        h('button', { class: 'gf-name pv', type: 'button', onclick: () => goalSheet(g) }, g.name),
        m.pct != null
          ? [h('div', { class: `gf-val ${isMoney(g) ? 'money' : 'num'}` }, h('bdi', null, fmtV(g, m.current))), h('div', { class: 'fin-meta2' }, 'מתוך ', h('span', { class: isMoney(g) ? 'money' : 'num' }, h('bdi', null, fmtV(g, m.target))))]
          : ms.length ? [h('div', { class: 'gf-val num' }, `${done}/${ms.length}`), h('div', { class: 'fin-meta2' }, 'אבני דרך הושלמו')]
            : h('div', { class: 'fin-meta2' }, g.metricSource === 'none' || !g.metricSource ? 'מטרה איכותית. ההתקדמות נמדדת באבני הדרך.' : 'אין עדיין ערך נוכחי או יעד מספרי')),
      h('div', { class: 'gf-fig' }, plant('goals', { motion: 'enter' })),
      pct != null ? h('div', { class: 'gf-bar' },
        h('div', { class: 'gbar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': m.pct != null ? 'התקדמות מול היעד' : 'אבני דרך שהושלמו' }, h('span', { style: { width: `${pct}%` } })),
        h('div', { class: 'between' }, h('span', { class: 'fin-meta2' }, m.pct != null ? `${pct}% מהיעד` : `${pct}% מאבני הדרך`), h('button', { class: 'link', type: 'button', onclick: () => goalSheet(g) }, 'למטרה'))) : h('div', { class: 'gf-bar' }, h('button', { class: 'link', type: 'button', onclick: () => goalSheet(g) }, 'למטרה')),
      open.length ? h('div', { class: 'gf-steps' }, h('div', { class: 'fin-label' }, 'הצעדים הבאים'),
        open.map((x) => h('div', { class: `trow${x.done ? ' completing' : ''}`, style: x.done ? `--el:${sinceRecent(`${g.id}/${x.id}`)}ms` : null },
          h('button', { class: 'tcheck', type: 'button', role: 'checkbox', 'aria-checked': 'false', 'aria-label': 'סימון אבן הדרך כבוצעה', onclick: async (e) => {
            const r = e.currentTarget.closest('.trow'); r.classList.add('completing'); r.style.setProperty('--el', '0ms');
            try { markRecent(`${g.id}/${x.id}`); await toggleMs(g, x.id, true); toast('אבן הדרך הושלמה', { plant: 'success', action: 'ביטול', onAction: () => toggleMs(g, x.id, false) }); } catch (ex) { r.classList.remove('completing'); toast(ex.message); }
          } }, h('span', { class: 'tc-ring', 'aria-hidden': 'true' }, icon('check', 14))),
          h('div', { class: 'tbody' }, h('span', { class: 'ttitle pv' }, x.title), x.date ? h('span', { class: `tmeta${x.date < t ? ' neg' : ''}` }, fmtDate(x.date)) : null)))) : null);
  };
  const row = (g) => {
    const n = nextMs(g);
    const active = g.status === 'active' || g.status === 'paused';
    return h('div', { class: 'grow-row' },
      h('button', { class: 'gr-main', type: 'button', onclick: () => goalSheet(g) },
        h('span', { class: 'gr-kicker' }, [g.category, g.status !== 'active' ? STATUS[g.status] : null, g.quarter].filter(Boolean).join(' · ') || `עדיפות ${g.priority || '-'}`),
        h('span', { class: 'gr-name pv' }, g.name),
        h('span', { class: 'gr-sub pv' }, n ? `הצעד הבא: ${n.title}${n.date ? ` · ${fmtDate(n.date)}` : ''}` : g.why || '')),
      active ? h('span', { class: 'gr-order' },
        h('button', { class: 'icon-btn quiet', type: 'button', 'aria-label': 'העלאת עדיפות', onclick: () => move(g, -1) }, icon('up', 16)),
        h('button', { class: 'icon-btn quiet', type: 'button', 'aria-label': 'הורדת עדיפות', onclick: () => move(g, 1) }, icon('down', 16))) : null,
      icon('chevron', 18));
  };
  const rest = goals.filter((g) => g !== focusGoal);
  const head = h('header', { class: 'page-head with-cta' },
    h('div', { class: 'ph-text' }, h('h1', null, 'מטרות'), h('div', { class: 'fin-meta2' }, 'מה חשוב לך לקדם עכשיו?')),
    h('button', { class: 'link add-goal', type: 'button', onclick: () => goalSheet(null) }, icon('plus', 20), 'מטרה חדשה'));
  const filter = h('div', { class: 'pills small-pills', role: 'radiogroup', 'aria-label': 'אילו מטרות להציג' },
    [['active', 'פעילות'], ['all', 'הכול'], ['archived', 'ארכיון']].map(([v, l]) => h('button', { type: 'button', class: 'pill-btn', role: 'radio', 'aria-checked': String(show === v), onclick: () => { location.hash = `#/goals?show=${v}`; } }, l)));
  const agenda = h('section', { class: 'hsec' },
    h('div', { class: 'hsec-head' }, h('h2', { class: 'hsec-title' }, show === 'archived' ? 'ארכיון' : 'על הפרק'), filter),
    rest.length ? h('div', { class: 'grows' }, rest.map(row)) : h('p', { class: 'fin-note' }, show === 'archived' ? 'אין מטרות בארכיון.' : focusGoal ? 'אין מטרות נוספות כרגע.' : 'עוד לא הוגדרו מטרות. אפשר להוסיף ידנית או לייבא מקובץ נתוני הפתיחה.'));
  const note = h('p', { class: 'fin-meta2 mt' }, 'אחוזי התקדמות מוצגים רק למטרות שאפשר למדוד במספר. קרן הביטחון מחושבת לפי כסף שנצבר בפועל.');
  const top = [head, goalsTabs('goals')];
  if (!goals.length && show !== 'archived') {
    return h('div', { class: 'goals-page' }, top, h('section', { class: 'empty-fig big' }, plant('goals', { motion: 'enter' }),
      h('div', null, h('h2', { class: 'hsec-title' }, 'עוד אין מטרות'), h('p', { class: 'fin-note' }, 'מטרה אחת במיקוד מספיקה כדי להתחיל. אפשר להוסיף ידנית או לייבא מקובץ נתוני הפתיחה.'),
        h('button', { class: 'btn small primary mt', type: 'button', onclick: () => goalSheet(null) }, 'מטרה חדשה'))));
  }
  if (wide) return h('div', { class: 'goals-page wide' }, top, h('div', { class: 'mtop' }, focusGoal ? focus(focusGoal) : h('div'), h('div', null, agenda)), note);
  return h('div', { class: 'goals-page' }, top, focusGoal ? focus(focusGoal) : null, agenda, note);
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
      if (!g0) toast('המטרה נוספה', { plant: 'success' });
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

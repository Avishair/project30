import { healthSection } from './health.js';
import { CONFIG } from '../../config.js';
import * as store from '../data/store.js';
import * as sync from '../data/sync.js';
import * as db from '../data/db.js';
import * as C from '../data/crypto.js';
import * as backup from '../data/backup.js';
import { h, append, topbar, field, input, amountInput, select, seg, checkbox, openSheet, toast, num, fmtMoney, fmtDate, fmtInstant, relTime, empty, icon, confirmDialog } from '../ui.js';
import { S, today, catOptions, navList } from './common.js';
import { HOME_WIDGETS, demoData, genericStarter, uid, defaultSettings } from '../core/model.js';
import { METHOD_TYPES, KINDS } from '../core/finance.js';
import { lockNow, connectCloud, APP_VERSION, lockPolicy, setLockPolicy } from '../app.js';
import { allItems } from './tasks.js';

export function renderMore() {
  const st = sync.getStatus();
  return h('div', null, topbar('עוד'),
    navList([
      ['#/backup', 'גיבוי ושחזור', store.settings().lastBackupAt ? `גיבוי אחרון ${relTime(store.settings().lastBackupAt)}` : 'עדיין לא בוצע גיבוי לקובץ'],
      ['#/settings', 'הגדרות', 'כספים, תצוגה, קטגוריות, כללים'],
      ['#/settings/sync', 'סנכרון', sync.isConfigured() ? (sync.isSignedIn() ? `מחובר · ${st.pending} ממתינים` : 'לא מחובר') : 'מקומי בלבד'],
      ['#/settings/security', 'אבטחה ופרטיות', 'הצפנה, נעילה, מגבלות'],
      st.conflicts ? ['#/conflicts', 'התנגשויות סנכרון', `${st.conflicts} ממתינות להחלטה`] : null,
      ['#/trash', 'סל מחזור', `${store.trashed().length} פריטים`],
      ['#/log', 'היסטוריית שינויים', null],
      ['#/feedback', 'משוב ותקלות', 'לרשום ולייצא כדי להעביר לפיתוח'],
    ]),
    h('div', { class: 'section-title' }, 'בשלבים הבאים'),
    h('div', { class: 'card glass small muted' }, 'רילוקיישן · הרגלים · ניסויים · ביקורת שבועית וחודשית · מסמך ההתחייבות · תובנות · סימולטור הכנסה. המודולים האלה ייבנו בעדכונים הבאים, והנתונים הקיימים יישמרו.'),
    h('p', { class: 'tiny muted center mt' }, `PROJECT 30 · גרסה ${APP_VERSION}`));
}

// ---------- Settings hub ----------
export function renderSettings() {
  return h('div', null, topbar('הגדרות', { back: '#/more' }),
    navList([
      ['#/settings/general', 'כללי וכספים', 'שם, מחזור תקציב, מינוס, שכר, קרן ביטחון'],
      ['#/settings/home', 'מסך הבית', 'אילו רכיבים יופיעו ובאיזה סדר'],
      ['#/settings/priorities', 'שלוש העדיפויות', null],
      ['#/fin/budget', 'קטגוריות ותקציב', null],
      ['#/settings/methods', 'אמצעי תשלום', null],
      ['#/settings/rules', 'כללי סיווג', 'בתי עסק → קטגוריות'],
      ['#/fin/commit', 'חיובים והכנסות קבועים', null],
      ['#/settings/alerts', 'התראות', null],
      ['#/settings/data', 'נתונים', 'נתוני ניסיון, נתוני פתיחה, איפוס'],
    ]));
}

export function renderGeneral() {
  const s = store.settings();
  const sal = s.salary || {};
  const f = {
    profileName: input({ value: s.profileName || '' }),
    appName: input({ value: s.appName || 'PROJECT 30' }),
    targetYear: input({ type: 'number', inputmode: 'numeric', value: s.targetYear || '' }),
    cycleStartDay: input({ type: 'number', inputmode: 'numeric', min: 1, max: 28, value: s.cycleStartDay }),
    weekStart: select([[0, 'ראשון'], [1, 'שני'], [6, 'שבת']], s.weekStart || 0),
    overdraftLimit: amountInput({ value: s.overdraftLimit || 0 }),
    creditChargeDay: input({ type: 'number', inputmode: 'numeric', min: 1, max: 31, value: s.creditChargeDay || '' }),
    savingsOpening: amountInput({ value: s.savingsOpening || 0 }),
    emergencyFundTarget: amountInput({ value: s.emergencyFundTarget || 0 }),
    currentNet: amountInput({ value: sal.currentNet ?? '' }),
    currentGross: amountInput({ value: sal.currentGross ?? '' }),
    netTarget: amountInput({ value: sal.netTarget ?? '' }),
    netMin: amountInput({ value: sal.netMin ?? '' }),
    grossTarget: amountInput({ value: sal.grossTarget ?? '' }),
    grossMinSwitch: amountInput({ value: sal.grossMinSwitch ?? '' }),
    timezone: input({ value: s.timezone || 'Asia/Jerusalem', dir: 'ltr' }),
    backupReminderDays: input({ type: 'number', inputmode: 'numeric', min: 1, value: s.backupReminderDays || 14 }),
  };
  let grossVerified = !!sal.grossVerified;
  const n = (el) => (el.value === '' ? null : num(el.value));
  const save = async () => {
    const day = parseInt(f.cycleStartDay.value, 10);
    if (!(day >= 1 && day <= 28)) return toast('יום תחילת המחזור: 1-28');
    try { new Intl.DateTimeFormat('en', { timeZone: f.timezone.value }); } catch { return toast('אזור זמן לא תקין'); }
    const nums = ['overdraftLimit', 'savingsOpening', 'emergencyFundTarget', 'currentNet', 'currentGross', 'netTarget', 'netMin', 'grossTarget', 'grossMinSwitch'];
    if (nums.some((k) => Number.isNaN(n(f[k])))) return toast('יש סכום לא תקין');
    await store.put('settings', {
      ...store.settings(), profileName: f.profileName.value.trim(), appName: f.appName.value.trim() || 'PROJECT 30', targetYear: +f.targetYear.value || null,
      cycleStartDay: day, weekStart: +f.weekStart.value, overdraftLimit: n(f.overdraftLimit) || 0, creditChargeDay: +f.creditChargeDay.value || null,
      savingsOpening: n(f.savingsOpening) || 0, emergencyFundTarget: n(f.emergencyFundTarget) || 0, timezone: f.timezone.value.trim(),
      backupReminderDays: +f.backupReminderDays.value || 14,
      salary: { currentNet: n(f.currentNet), currentGross: n(f.currentGross), grossVerified, netTarget: n(f.netTarget), netMin: n(f.netMin), grossTarget: n(f.grossTarget), grossMinSwitch: n(f.grossMinSwitch) },
    }, { logText: 'ההגדרות הכלליות עודכנו' });
    toast('נשמר');
  };
  return h('div', null, topbar('כללי וכספים', { back: '#/settings' }),
    h('section', { class: 'card glass' }, h('h2', null, 'פרופיל'), h('div', { class: 'grid2' }, field('שם (לברכה)', f.profileName), field('שם המערכת', f.appName)), field('שנת היעד', f.targetYear)),
    h('section', { class: 'card glass' }, h('h2', null, 'מחזור ותזרים'),
      h('div', { class: 'grid2' }, field('יום תחילת מחזור תקציב', f.cycleStartDay), field('תחילת שבוע', f.weekStart)),
      field('מסגרת מינוס מאושרת', f.overdraftLimit, 'מגבלת אשראי - לא כסף פנוי לצריכה.'),
      field('יום חיוב כרטיס האשראי (אם ידוע)', f.creditChargeDay, 'משמש רק בבדיקת רכישה. בלי ערך, הרכישה מונחת כיורדת מיד (שמרני).'),
      field('אזור זמן', f.timezone)),
    h('section', { class: 'card glass' }, h('h2', null, 'חיסכון'), field('יתרת חיסכון נזיל התחלתית', f.savingsOpening), field('יעד קרן ביטחון', f.emergencyFundTarget)),
    h('section', { class: 'card glass' }, h('h2', null, 'שכר'),
      h('div', { class: 'grid2' }, field('נטו נוכחי', f.currentNet), field('ברוטו נוכחי', f.currentGross)),
      checkbox('הברוטו אומת מול תלוש שכר', grossVerified, (v) => { grossVerified = v; }),
      h('div', { class: 'grid2 mt' }, field('יעד נטו רצוי', f.netTarget), field('יעד נטו מינימלי', f.netMin)),
      h('div', { class: 'grid2' }, field('יעד ברוטו', f.grossTarget), field('רף ברוטו למעבר עבודה', f.grossMinSwitch)),
      h('p', { class: 'tiny muted', style: { margin: 0 } }, 'יעדי ברוטו ונטו נשמרים בנפרד. אין כאן חישוב מס - הקשר ביניהם יאומת מתלושים אמיתיים.')),
    h('section', { class: 'card glass' }, h('h2', null, 'גיבוי'), field('תזכורת לגיבוי כל (ימים)', f.backupReminderDays)),
    h('button', { class: 'btn block', onclick: save }, 'שמירה'));
}

export function renderPriorities() {
  const s = store.settings();
  const ins = [0, 1, 2].map((i) => input({ value: (s.priorities || [])[i] || '', placeholder: `עדיפות ${i + 1}` }));
  const suggest = () => {
    const st = S(); const t = today();
    const list = allItems().filter((it) => !it.done && !it.cancelled && (it.kind === 'task' || it.goal?.status === 'active')).map((it) => ({ title: it.title, date: it.date || '9999', pr: it.kind === 'task' ? it.priority : (it.goal?.priority || 99) }));
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.pr - b.pr));
    list.slice(0, 3).forEach((x, i) => { ins[i].value = x.title; });
    if (!list.length) toast('אין אבני דרך פתוחות להצעה');
  };
  return h('div', null, topbar('שלוש העדיפויות', { back: '#/settings' }),
    h('section', { class: 'card glass' }, ins.map((x, i) => field(`${i + 1}`, x)),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: async () => { await store.put('settings', { ...store.settings(), priorities: ins.map((x) => x.value.trim()) }, { logText: 'עודכנו שלוש העדיפויות' }); toast('נשמר'); location.hash = '#/home'; } }, 'שמירה'),
        h('button', { class: 'btn secondary', onclick: suggest }, 'הצעה לפי אבני הדרך הקרובות'))),
    h('p', { class: 'tiny muted' }, 'ההצעה מסדרת לפי מועד ואז לפי עדיפות המטרה. אפשר לערוך חופשי.'));
}

export function renderHomeSettings() {
  const s = store.settings();
  let list = (s.homeWidgets || []).filter((w) => HOME_WIDGETS[w.id]);
  for (const id of Object.keys(HOME_WIDGETS)) if (!list.some((w) => w.id === id)) list.push({ id, visible: true });
  const box = h('div', { class: 'card glass list', style: { padding: 0 } });
  const save = () => store.put('settings', { ...store.settings(), homeWidgets: list }, { silent: true });
  const draw = () => box.replaceChildren(...list.map((w, i) => h('div', { class: 'row' },
    h('label', { class: 'check grow' }, h('input', { type: 'checkbox', checked: w.visible, onchange: (e) => { w.visible = e.target.checked; save(); } }), h('span', null, HOME_WIDGETS[w.id])),
    h('button', { class: 'icon-btn', 'aria-label': 'למעלה', disabled: i === 0, onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; save(); draw(); } }, icon('up', 16)),
    h('button', { class: 'icon-btn', 'aria-label': 'למטה', disabled: i === list.length - 1, onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; save(); draw(); } }, icon('down', 16)))));
  draw();
  return h('div', null, topbar('מסך הבית', { back: '#/settings' }), box, h('p', { class: 'tiny muted' }, 'רכיב בלי נתונים רלוונטיים לא יוצג גם אם הוא מסומן.'));
}

export function renderMethods() {
  const st = S();
  const sheet = (m0) => openSheet(m0 ? 'עריכת אמצעי תשלום' : 'אמצעי תשלום חדש', (api) => {
    const name = input({ value: m0?.name || '' });
    let type = m0?.type || 'credit';
    let fav = store.settings().favorites?.methodId === m0?.id;
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return toast('נא לתת שם');
      const saved = await store.put('methods', { ...(m0 || {}), name: name.value.trim(), type }, { logText: `אמצעי תשלום: ${name.value}` });
      const s = store.settings();
      if (fav) await store.put('settings', { ...s, favorites: { ...s.favorites, methodId: saved.id } }, { silent: true });
      api.close();
    } }, field('שם (בלי מספרי כרטיס)', name), h('div', { class: 'field' }, h('span', null, 'סוג'), seg(Object.entries(METHOD_TYPES).map(([k, v]) => [k, v.split(' (')[0]]), type, (v) => { type = v; })),
      h('p', { class: 'tiny muted' }, Object.values(METHOD_TYPES).join(' · ')),
      checkbox('ברירת מחדל בהוספה מהירה', fav, (v) => { fav = v; }),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        m0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.trash('methods', m0.id); } }, 'מחיקה') : null));
  });
  return h('div', null, topbar('אמצעי תשלום', { back: '#/settings', actions: [h('button', { class: 'btn small primary', onclick: () => sheet(null) }, 'הוספה')] }),
    st.methods.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, st.methods.map((m) => h('button', { class: 'row', onclick: () => sheet(m) }, h('div', { class: 'grow' }, h('div', { class: 'title' }, m.name), h('div', { class: 'meta' }, METHOD_TYPES[m.type])),
      store.settings().favorites?.methodId === m.id ? h('span', { class: 'pill' }, 'ברירת מחדל') : null))) : empty('אין אמצעי תשלום.'),
    h('p', { class: 'tiny muted' }, 'אין לשמור כאן מספרי חשבון או כרטיס.'));
}

export function renderRules() {
  const st = S();
  const catN = (id) => st.categories.find((c) => c.id === id)?.name || '-';
  const sheet = (r0) => openSheet(r0 ? 'עריכת כלל' : 'כלל סיווג חדש', (api) => {
    const match = input({ value: r0?.match || '', placeholder: 'חלק משם בית העסק' });
    const cat = select(catOptions(st), r0?.categoryId);
    const kind = select([['', 'ללא שינוי'], ...Object.entries(KINDS).map(([k, v]) => [k, v.label])], r0?.kind || '');
    const min = amountInput({ value: r0?.amountMin ?? '' }), max = amountInput({ value: r0?.amountMax ?? '' });
    let review = !!r0?.needsReview, fallback = !!r0?.fallback;
    const share = input({ type: 'number', inputmode: 'numeric', min: 0, max: 100, value: r0?.sharePct ?? '', placeholder: '100' });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!match.value.trim()) return toast('נא להזין טקסט לזיהוי');
      await store.put('rules', { ...(r0 || {}), match: match.value.trim(), categoryId: cat.value || null, kind: kind.value || null, amountMin: min.value === '' ? null : num(min.value), amountMax: max.value === '' ? null : num(max.value), needsReview: review, fallback, sharePct: share.value === '' ? null : Math.max(0, Math.min(100, Number(share.value))) }, { logText: `כלל סיווג: ${match.value}` });
      api.close();
    } }, field('הטקסט מכיל (בית עסק, פרטי העברה או קטגוריית חברת האשראי)', match), field('קטגוריה', cat), field('סוג תנועה', kind),
      h('div', { class: 'grid2' }, field('מסכום', min), field('עד סכום', max)),
      field('החלק האישי שלי באחוזים (לחשבון משותף, למשל 50)', share),
      checkbox('לסמן לבדיקה (הסיווג לא ודאי)', review, (v) => { review = v; }),
      checkbox('כלל כללי - להפעיל רק אם אין כלל ספציפי יותר', fallback, (v) => { fallback = v; }),
      h('div', { class: 'btn-row mt' }, h('button', { class: 'btn', type: 'submit' }, 'שמירה'),
        r0 ? h('button', { class: 'btn secondary', type: 'button', onclick: async () => { api.close(); await store.trash('rules', r0.id); } }, 'מחיקה') : null));
  });
  return h('div', null, topbar('כללי סיווג', { back: '#/settings', actions: [h('button', { class: 'btn small primary', onclick: () => sheet(null) }, 'הוספה')] }),
    st.rules.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, st.rules.map((r) => h('button', { class: 'row', onclick: () => sheet(r) },
      h('div', { class: 'grow' }, h('div', { class: 'title' }, r.match), h('div', { class: 'meta' }, `${catN(r.categoryId)}${r.amountMin != null || r.amountMax != null ? ` · ${r.amountMin ?? 0}-${r.amountMax ?? '∞'} ₪` : ''}${r.sharePct != null && r.sharePct !== '' ? ` · חלקי ${r.sharePct}%` : ''}${r.fallback ? ' · כללי' : ''}${r.needsReview ? ' · לבדיקה' : ''}`))))) : empty('אין כללים עדיין. כשמסווגים בית עסק חדש, המערכת תציע ליצור כלל.'),
    h('p', { class: 'tiny muted' }, 'הכלל הראשון שמתאים קובע. עסקה בלי כלל מתאים מסומנת לבדיקה ולא מסווגת בכוח.'));
}

export function renderAlerts() {
  const s = store.settings();
  const labels = { coverage: 'חשש לחוסר כיסוי / ירידה למינוס', upcoming: 'חיובים קרובים', budget: 'חריגה וחריגה צפויה מתקציב', milestones: 'אבני דרך קרובות', backup: 'תזכורת גיבוי', goals: 'הגעה ליעד', sync: 'בעיות סנכרון' };
  const a = { ...s.alerts };
  return h('div', null, topbar('התראות', { back: '#/settings' }),
    h('section', { class: 'card glass' }, Object.entries(labels).map(([k, l]) => checkbox(l, a[k] !== false, async (v) => { a[k] = v; await store.put('settings', { ...store.settings(), alerts: a }, { silent: true }); }))),
    h('div', { class: 'notice blue small' }, 'ההתראות מוצגות בתוך האפליקציה (מסך הבית). התראות Push לאייפון דורשות שרת שליחה נוסף, ולכן לא הופעלו כדי לשמור על אפס עלות ואפס שירותים נוספים. ייצוא ללוח שנה (ICS) מתוכנן בשלב הבא.'));
}

// ---------- Data: demo, seed, reset ----------
export function renderData() {
  const s = store.settings();
  const seedInput = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'seed-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const { seed, summary } = backup.parseSeed(await f.text());
      const ok = await confirmDialog({ title: 'ייבוא נתוני פתיחה', text: `הקובץ כולל: ${summary.map((x) => `${x.n} ${HE[x.c] || x.c}`).join(', ')}${seed.settings ? ', הגדרות' : ''}. תיווצר נקודת שחזור לפני הייבוא.`, confirm: 'ייבוא' });
      if (!ok) return;
      await backup.importSeed(seed);
      toast('נתוני הפתיחה יובאו. מומלץ עכשיו למחוק את הקובץ מהמכשיר.', { ms: 8000 });
      location.hash = '#/home';
    } catch (ex) { toast(ex.message, { ms: 6000 }); }
  } });
  const demoCount = () => { let n = 0; for (const c of ['methods', 'categories', 'recurring', 'commitments', 'anchors', 'transactions', 'goals']) n += store.all(c, { includeTrashed: true }).filter((x) => x.demo).length; return n; };
  return h('div', null, topbar('נתונים', { back: '#/settings' }),
    healthSection(),
    h('section', { class: 'card glass' }, h('h2', null, 'נתוני ניסיון'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'נתונים סינתטיים ומסומנים, לבדיקת החישובים והסנכרון לפני שמזינים מידע אמיתי. כל פריט כזה מסומן "(ניסיון)" ונמחק לגמרי בלחיצה.'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn secondary', onclick: async () => {
          const d = demoData(today());
          for (const [c, items] of Object.entries(d)) await store.putMany(c, items);
          const cur = store.settings();
          await store.put('settings', { ...cur, demoActive: true, demoPrev: { overdraftLimit: cur.overdraftLimit, emergencyFundTarget: cur.emergencyFundTarget }, overdraftLimit: cur.overdraftLimit || 3000, emergencyFundTarget: cur.emergencyFundTarget || 3000 }, { logText: 'נטענו נתוני ניסיון' });
          toast('נטענו נתוני ניסיון'); location.hash = '#/home';
        } }, 'טעינת נתוני ניסיון'),
        h('button', { class: 'btn secondary', onclick: async () => {
          const n = demoCount();
          if (!n) return toast('אין נתוני ניסיון');
          if (!(await confirmDialog({ title: 'מחיקת נתוני ניסיון', text: `${n} פריטי ניסיון יימחקו לצמיתות (גם מהענן). נתונים שאינם נתוני ניסיון לא ייפגעו.`, confirm: 'מחיקה', danger: true }))) return;
          for (const c of ['methods', 'categories', 'recurring', 'commitments', 'anchors', 'transactions', 'goals', 'budgets', 'marks']) {
            const ids = store.all(c, { includeTrashed: true }).filter((x) => x.demo || (c === 'marks' && String(x.id).startsWith('demo-')) || (c === 'transactions' && String(x.categoryId || '').startsWith('demo-'))).map((x) => x.id);
            if (ids.length) await store.purge(c, ids);
          }
          const cur = store.settings();
          await store.put('settings', { ...cur, demoActive: false, ...(cur.demoPrev || {}), demoPrev: null }, { logText: 'נמחקו נתוני ניסיון' });
          toast('נתוני הניסיון נמחקו');
        } }, 'מחיקת נתוני ניסיון'))),
    h('section', { class: 'card glass' }, h('h2', null, 'נתוני פתיחה אישיים'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'קובץ JSON מקומי עם התקציב, הקטגוריות, המטרות והיתרות שלך. הקובץ לא נמצא בקוד ולא ב-GitHub. ייבא אותו רק אחרי בדיקות האבטחה, הסנכרון והגיבוי.'),
      h('label', { for: 'seed-file', class: 'btn', style: { cursor: 'pointer' } }, 'ייבוא קובץ נתוני פתיחה'), seedInput,
      h('div', { class: 'mt' }, h('button', { class: 'btn small ghost', onclick: async () => { await store.putMany('methods', genericStarter().methods); await store.putMany('categories', genericStarter().categories); toast('נוספו קטגוריות ואמצעי תשלום בסיסיים'); } }, 'או: התחלה עם קטגוריות בסיס כלליות'))),
    h('section', { class: 'card glass' }, h('h2', null, 'ייצוא עסקאות ל-CSV'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'קובץ CSV אינו מוצפן. מי שיקבל אותו יוכל לקרוא את כל העסקאות.'),
      h('button', { class: 'btn secondary', onclick: async () => {
        if (!(await confirmDialog({ title: 'ייצוא לא מוצפן', text: 'הקובץ יכיל את כל העסקאות בטקסט גלוי. לשמור אותו רק במקום פרטי.', confirm: 'הבנתי, ייצוא' }))) return;
        await backup.saveFile(`project30-transactions-${today()}.csv`, backup.transactionsCsv(S()), 'text/csv');
      } }, 'ייצוא CSV')),
    h('section', { class: 'card glass' }, h('h2', null, 'איפוס'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'איפוס המכשיר מוחק את הנתונים מהמכשיר הזה בלבד. הנתונים בענן ובגיבויים נשארים.'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!(await confirmDialog({ title: 'איפוס המכשיר', text: 'כל הנתונים המקומיים, המפתח השמור וההתחברות יימחקו מהמכשיר הזה. שינויים שלא סונכרנו יאבדו. מומלץ לגבות קודם.', confirm: 'איפוס', danger: true, typeToConfirm: 'איפוס' }))) return;
        await db.wipeEverything(); location.hash = ''; location.reload();
      } }, 'איפוס המכשיר')));
}
const HE = { methods: 'אמצעי תשלום', categories: 'קטגוריות', recurring: 'חיובים קבועים', commitments: 'התחייבויות', anchors: 'יתרות', goals: 'מטרות', rules: 'כללי סיווג' };

// ---------- Sync settings ----------
export function renderSyncSettings() {
  if (CONFIG.preview) return h('div', null, topbar('סנכרון', { back: '#/more' }), h('div', { class: 'notice blue' }, 'בתצוגה המקדימה אין סנכרון ואין חיבור לשרת. הנתונים כאן הם נתוני דמו, והם נשארים בדפדפן הזה בלבד.'));
  const st = sync.getStatus();
  const box = h('div');
  const stateText = { idle: 'מסונכרן', syncing: 'מסנכרן…', offline: 'לא מקוון / שרת לא זמין', error: 'שגיאה', signedout: 'לא מחובר', local: 'מקומי בלבד' };
  box.append(topbar('סנכרון', { back: '#/more' }));
  if (!sync.isConfigured()) {
    box.append(h('section', { class: 'card glass' }, h('p', { style: { marginTop: 0 } }, 'הנתונים נשמרים כרגע רק במכשיר הזה.'), h('button', { class: 'btn', onclick: () => connectCloud() }, 'חיבור לסנכרון')));
    return box;
  }
  append(box, 
    h('section', { class: 'card glass' },
      h('div', { class: 'stack small' },
        row('מצב', stateText[st.state] || st.state), row('משתמש', sync.currentUserEmail() || '-'),
        row('סנכרון אחרון', st.lastSyncAt ? fmtInstant(st.lastSyncAt) : 'עדיין לא'), row('שינויים שטרם סונכרנו', String(st.pending)),
        row('התנגשויות', String(st.conflicts))),
      st.error ? h('div', { class: 'notice amber small mt' }, st.error) : null,
      h('div', { class: 'btn-row mt' },
        sync.isSignedIn() ? h('button', { class: 'btn', onclick: async () => { await sync.syncNow(); toast(sync.getStatus().error || 'הסנכרון הושלם'); location.hash = '#/settings/sync?t=' + Date.now(); } }, 'סנכרון עכשיו') : h('button', { class: 'btn', onclick: () => connectCloud() }, 'התחברות'),
        st.conflicts ? h('a', { class: 'btn secondary', href: '#/conflicts' }, 'טיפול בהתנגשויות') : null)),
    h('div', { class: 'notice blue small' }, 'הסנכרון מתבצע כשהאפליקציה פתוחה: בפתיחה, כשהחיבור חוזר, ובכל דקה. כל שינוי נשמר קודם במכשיר, כך שאפשר לעבוד גם בלי אינטרנט. אם Supabase השהה את הפרויקט עקב חוסר פעילות, האפליקציה ממשיכה לעבוד מקומית - נכנסים ללוח הבקרה של Supabase ולוחצים Resume project, והסנכרון יחזור.'),
    sync.isSignedIn() ? h('button', { class: 'btn secondary block mt', onclick: async () => {
      if (store.pendingCount() && !(await confirmDialog({ title: 'יציאה מהחשבון', text: `${store.pendingCount()} שינויים עדיין לא סונכרנו. הם יישמרו במכשיר ויסונכרנו בהתחברות הבאה.`, confirm: 'יציאה' }))) return;
      await sync.signOut(); toast('יצאת מחשבון הסנכרון'); location.hash = '#/settings/sync?t=' + Date.now();
    } }, 'יציאה מחשבון הסנכרון') : null);
  return box;
}
function row(l, v) { return h('div', { class: 'between' }, h('span', { class: 'muted' }, l), h('span', null, v)); }

// ---------- Security ----------
export function renderSecurity() {
  return h('div', null, topbar('אבטחה ופרטיות', { back: '#/more' }),
    h('section', { class: 'card glass' }, h('h2', null, 'מה מוגן ואיך'),
      h('ul', { class: 'small', style: { margin: 0, paddingInlineStart: '18px', lineHeight: 1.7 } },
        h('li', null, 'כל רשומה מוצפנת במכשיר ב-AES-256-GCM לפני שמירה ולפני סנכרון. השרת מקבל רק טקסט מוצפן.'),
        h('li', null, 'מפתח ההצפנה נגזר מהביטוי הסודי שלך (PBKDF2-SHA256, ‏600,000 סבבים). הביטוי לא נשמר ולא נשלח.'),
        h('li', null, 'בענן נשמר רק המפתח "עטוף" (מוצפן), והוא חסר תועלת בלי הביטוי או מפתח השחזור.'),
        h('li', null, 'כל רשומה קשורה לזהות שלה, כך ששינוי של רשומה בשרת או העברתה לרשומה אחרת יתגלו ויידחו.'),
        h('li', null, 'במסד הנתונים, Row Level Security מאפשר לכל משתמש לגשת רק לשורות שלו. גישה ללא התחברות חסומה.'),
        h('li', null, 'אין אנליטיקה, אין פרסומות, אין סקריפטים חיצוניים, ואין חיבור לבנק.'))),
    h('section', { class: 'card glass' }, h('h2', null, 'מגבלות - חשוב להבין'),
      h('ul', { class: 'small', style: { margin: 0, paddingInlineStart: '18px', lineHeight: 1.7 } },
        h('li', null, 'בלי נעילה אוטומטית, מי שמחזיק את המכשיר פתוח יכול לראות את הנתונים.'),
        h('li', null, 'שרת שנפרץ יכול להחזיר גרסה ישנה של רשומה, וזה עדיין לא מזוהה. התיקון מתוכנן.'),
        h('li', null, 'המסתיר שמופיע כשעוברים לאפליקציה אחרת הוא ניסיון בלבד. ייתכן שהאייפון יצלם את המסך לפניו.'),
        h('li', null, 'ההצפנה לא מגינה אם קוד האפליקציה עצמו ישונה לרעה (למשל אם חשבון ה-GitHub ייפרץ). לכן חשוב אימות דו-שלבי ב-GitHub.'),
        h('li', null, 'אובדן הביטוי הסודי וגם מפתח השחזור = אובדן גישה לנתונים. אין דלת אחורית.'),
        h('li', null, 'אין דבר כזה אבטחה מוחלטת. המערכת בנויה כדי שדליפה מהשרת לא תחשוף את המידע שלך.'))),
    lockSection(),
    h('section', { class: 'card glass' }, h('h2', null, 'פעולות'),
      h('div', { class: 'stack' },
        h('button', { class: 'btn block', onclick: () => lockNow() }, 'נעילה עכשיו'),
        h('button', { class: 'btn secondary block', onclick: () => changePassphraseSheet() }, 'שינוי הביטוי הסודי'),
        h('button', { class: 'btn secondary block', onclick: () => newRecoverySheet() }, 'הפקת מפתח שחזור חדש'))));
}

function lockSection() {
  const box = h('section', { class: 'card glass' }, h('h2', null, 'נעילה אוטומטית'));
  lockPolicy().then((p) => {
    const sel = select([['1', 'אחרי דקה'], ['5', 'אחרי 5 דקות (מומלץ)'], ['15', 'אחרי 15 דקות'], ['0', 'בלי נעילה (המפתח נשמר במכשיר)']], String(p.idleMin));
    sel.addEventListener('change', async () => {
      const v = +sel.value;
      if (v === 0 && !(await confirmDialog({ title: 'בלי נעילה אוטומטית', text: 'מפתח ההצפנה יישמר במכשיר, והאפליקציה תיפתח בלי ביטוי סודי. מי שמחזיק את המכשיר פתוח יוכל לראות הכול.', confirm: 'הבנתי, בלי נעילה', danger: true }))) { sel.value = String(p.idleMin); return; }
      await setLockPolicy(v); p = { idleMin: v };
      toast(v ? 'נשמר. הנעילה תופעל אחרי חוסר שימוש.' : 'נשמר. האפליקציה לא תינעל אוטומטית.');
    });
    box.append(field('מתי לנעול', sel, 'נעילה מוחקת את המפתח מהזיכרון. הפתיחה דורשת את הביטוי הסודי. מעבר קצר לאפליקציה אחרת לא נועל.'),
      h('p', { class: 'tiny muted' }, 'כדי להקליד פחות: אפשר לשמור את הביטוי הסודי במנהל הסיסמאות של האייפון, ואז למלא אותו עם Face ID. זו בחירה שלך: הביטוי יישמר אצל Apple, מוצפן.'));
  });
  return box;
}

function changePassphraseSheet() {
  openSheet('שינוי הביטוי הסודי', (api) => {
    const old = input({ type: 'password', autocomplete: 'current-password' });
    const p1 = input({ type: 'password', autocomplete: 'new-password' }), p2 = input({ type: 'password', autocomplete: 'new-password' });
    const err = h('div', { class: 'notice red', hidden: true });
    return h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true;
      if (p1.value.length < 12) { err.textContent = 'לפחות 12 תווים'; err.hidden = false; return; }
      if (p1.value !== p2.value) { err.textContent = 'הביטויים החדשים אינם זהים'; err.hidden = false; return; }
      try {
        const vault = await db.metaGet('vault');
        const k = await C.unlockWithPassphrase(vault, old.value, true);
        const nv = await C.changePassphrase(vault, k, p1.value);
        await db.metaSet('vault', nv);
        if (sync.isSignedIn()) await sync.saveVault(nv);
        api.close(); toast('הביטוי הסודי הוחלף. במכשירים אחרים תתבקש להזין את החדש.');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    } }, err, field('הביטוי הנוכחי', old), field('ביטוי חדש', p1), field('שוב, לאימות', p2), h('button', { class: 'btn block', type: 'submit' }, 'שינוי'),
      h('p', { class: 'tiny muted' }, 'הנתונים עצמם לא מוצפנים מחדש; רק המפתח נעטף בביטוי החדש. מפתח השחזור הקיים ממשיך לעבוד.'));
  });
}
function newRecoverySheet() {
  openSheet('מפתח שחזור חדש', (api) => {
    const old = input({ type: 'password', autocomplete: 'current-password' });
    const out = h('div');
    return h('form', { onsubmit: async (e) => {
      e.preventDefault();
      try {
        const vault = await db.metaGet('vault');
        const k = await C.unlockWithPassphrase(vault, old.value, true);
        const { vault: nv, recoveryKey } = await C.newRecoveryForVault(vault, k);
        await db.metaSet('vault', nv);
        if (sync.isSignedIn()) await sync.saveVault(nv);
        out.replaceChildren(h('div', { class: 'recovery mt' }, recoveryKey), h('p', { class: 'small' }, 'רשום ושמור. המפתח הקודם כבר לא עובד.'));
      } catch (ex) { toast(ex.message); }
    } }, field('הביטוי הסודי', old), h('button', { class: 'btn block', type: 'submit' }, 'הפקה'), out);
  });
}

// ---------- Backup ----------
export function renderBackup() {
  const s = store.settings();
  const box = h('div');
  const snaps = h('div');
  db.listSnapshots().then((list) => snaps.replaceChildren(list.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, list.map((sn) => h('div', { class: 'row' },
    h('div', { class: 'grow' }, h('div', { class: 'title' }, sn.reason), h('div', { class: 'meta' }, `${fmtInstant(sn.at)} · ${sn.count} רשומות`)),
    h('button', { class: 'btn small secondary', onclick: async () => {
      if (!(await confirmDialog({ title: 'שחזור נקודה', text: 'המצב הנוכחי יוחלף במצב שנשמר בנקודה זו (וגם יסונכרן). לפני כן תיווצר נקודת שחזור של המצב הנוכחי.', confirm: 'שחזור', danger: true }))) return;
      await backup.restoreSnapshot(sn.id); toast('שוחזר'); location.hash = '#/home';
    } }, 'שחזור')))) : empty('אין עדיין נקודות שחזור.')));
  const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'restore-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let b;
    try { b = backup.parseBackup(await f.text()); } catch (ex) { return toast(ex.message); }
    if (!(await confirmDialog({ title: 'שחזור מגיבוי', text: `גיבוי מ-${new Date(b.createdAt).toLocaleString('he-IL')} עם ${b.records.length} רשומות. המצב הנוכחי יוחלף (תיווצר קודם נקודת שחזור).`, confirm: 'שחזור', danger: true }))) return;
    const run = async (secret) => {
      const n = await backup.restoreBackup(b, { currentDek: storeKey(), secret });
      toast(`שוחזרו ${n} רשומות`); location.hash = '#/home';
    };
    try { await run(null); }
    catch (ex) {
      if (ex.message !== 'NEED_SECRET') return toast(ex.message);
      openSheet('הגיבוי הוצפן במפתח אחר', (api) => {
        const p = input({ type: 'password' });
        let rec = false;
        return h('form', { onsubmit: async (ev) => { ev.preventDefault(); try { await run(rec ? { recovery: p.value } : { passphrase: p.value }); api.close(); } catch (e2) { toast(e2.message); } } },
          h('p', { class: 'small muted' }, 'הזן את הביטוי הסודי שהיה בשימוש כשהגיבוי נוצר, או את מפתח השחזור שלו.'),
          field('ביטוי סודי / מפתח שחזור', p), checkbox('זה מפתח שחזור', false, (v) => { rec = v; p.type = v ? 'text' : 'password'; }),
          h('button', { class: 'btn block', type: 'submit' }, 'שחזור'));
      });
    }
  } });
  // "Check a backup file": decrypts in memory and reports; never restores or writes.
  const checkIn = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'check-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let b;
    try { b = backup.parseBackup(await f.text()); } catch (ex) { return toast(ex.message); }
    const HE = { transactions: 'עסקאות', categories: 'קטגוריות', methods: 'אמצעי תשלום', budgets: 'תקציבים', recurring: 'תשלומים קבועים', commitments: 'התחייבויות', anchors: 'עדכוני יתרה', goals: 'מטרות', tasks: 'משימות', docs: 'מסמכים ומחשבות', career: 'קריירה', rules: 'כללי סיווג', settings: 'הגדרות', decisions: 'החלטות' };
    const report = (res) => openSheet(res.failed ? 'בגיבוי יש רשומות שלא נפתחו' : 'קובץ הגיבוי תקין', () => h('div', null,
      h('div', { class: `notice ${res.failed ? 'red' : 'green'}` }, res.failed
        ? `${res.ok} מתוך ${res.total} רשומות נפתחו. ${res.failed} לא נפתחו - לא כדאי להסתמך על הקובץ הזה. כדאי ליצור גיבוי חדש.`
        : `כל ${res.total} הרשומות נפתחו בהצלחה עם המפתח. אפשר לשחזר מהקובץ הזה.`),
      h('p', { class: 'small muted' }, `נוצר ב-${new Date(res.createdAt).toLocaleString('he-IL')}. ${res.sameVault ? 'הגיבוי שייך לכספת הזו.' : 'הגיבוי שייך לכספת אחרת, והביטוי שהזנת פותח אותו.'}`),
      h('div', { class: 'card glass list', style: { padding: 0 } }, Object.entries(res.byCollection).sort((x, y) => y[1] - x[1]).map(([c, n]) =>
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, HE[c] || c)), h('div', { class: 'end num' }, String(n))))),
      h('p', { class: 'tiny muted mt' }, 'זו בדיקה בלבד: שום דבר לא נשמר, לא שוחזר ולא נשלח לענן.')));
    const run = async (secret) => report(await backup.verifyBackup(b, { currentDek: storeKey(), secret }));
    try { await run(null); }
    catch (ex) {
      if (ex.message !== 'NEED_SECRET') return toast(ex.message);
      openSheet('בדיקת הגיבוי', (api) => {
        const p = input({ type: 'password', autocomplete: 'off' });
        let rec = false;
        return h('form', { onsubmit: async (ev) => { ev.preventDefault(); const v = p.value; p.value = ''; try { api.close(); await run(rec ? { recovery: v } : { passphrase: v }); } catch (e2) { toast(e2.message); } } },
          h('p', { class: 'small muted' }, 'הקובץ הוצפן במפתח של כספת אחרת. הזן את הביטוי הסודי שהיה בשימוש כשהגיבוי נוצר, או את מפתח השחזור. הבדיקה נעשית במכשיר בלבד ושום דבר לא נשמר.'),
          field('ביטוי סודי / מפתח שחזור', p), checkbox('זה מפתח שחזור', false, (v) => { rec = v; p.type = v ? 'text' : 'password'; }),
          h('button', { class: 'btn block', type: 'submit' }, 'בדיקה'));
      });
    }
  } });
  append(box, topbar('גיבוי ושחזור', { back: '#/more' }),
    h('section', { class: 'card glass' }, h('h2', null, 'גיבוי מוצפן לקובץ'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'קובץ JSON מוצפן עם כל הנתונים. לשחזור צריך את הביטוי הסודי או את מפתח השחזור. באייפון: בחר "שמירה בקבצים" ← iCloud Drive.'),
      h('div', { class: 'small muted mb' }, `גיבוי אחרון: ${s.lastBackupAt ? fmtInstant(s.lastBackupAt) : 'עדיין לא'}`),
      h('button', { class: 'btn', onclick: async () => { const r = await backup.exportBackup(); if (r !== 'cancelled') toast('הגיבוי נוצר', { plant: 'success' }); } }, 'יצירת גיבוי')),
    h('section', { class: 'card glass' }, h('h2', null, 'שחזור מקובץ גיבוי'),
      h('label', { for: 'restore-file', class: 'btn secondary', style: { cursor: 'pointer' } }, 'בחירת קובץ גיבוי'), fileIn),
    h('section', { class: 'card glass' }, h('h2', null, 'בדיקת קובץ גיבוי'),
      h('p', { class: 'small', style: { marginTop: 0 } }, 'בודק שאפשר לפתוח את כל הרשומות בקובץ, בלי לשחזר ובלי לשנות שום דבר.'),
      h('label', { for: 'check-file', class: 'btn secondary', style: { cursor: 'pointer' } }, 'בדיקת קובץ'), checkIn),
    h('div', { class: 'section-title' }, 'נקודות שחזור במכשיר'),
    h('p', { class: 'tiny muted', style: { margin: '0 4px 10px' } }, 'נוצרות אוטומטית לפני ייבוא, שחזור ופעולות גדולות (8 אחרונות). הן לא מחליפות גיבוי לקובץ.'),
    snaps);
  return box;
}
function storeKey() { return store.currentKey(); }

// ---------- Trash ----------
const COLL_HE = { tasks: 'משימה', career: 'קריירה', docs: 'מסמך / מחשבה', transactions: 'עסקה', categories: 'קטגוריה', goals: 'מטרה', commitments: 'התחייבות', recurring: 'חיוב קבוע', rules: 'כלל', methods: 'אמצעי תשלום', anchors: 'יתרה' };
export function renderTrash() {
  const items = store.trashed();
  return h('div', null, topbar('סל מחזור', { back: '#/more', actions: items.length ? [h('button', { class: 'btn small secondary', onclick: async () => {
    if (!(await confirmDialog({ title: 'ריקון הסל', text: `${items.length} פריטים יימחקו לצמיתות מכל המכשירים.`, confirm: 'מחיקה לצמיתות', danger: true }))) return;
    const by = {}; for (const { collection, item } of items) (by[collection] ||= []).push(item.id);
    for (const [c, ids] of Object.entries(by)) await store.purge(c, ids);
    toast('הסל רוקן');
  } }, 'ריקון')] : null }),
    items.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, items.map(({ collection, item }) => h('div', { class: 'row' },
      h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, item.name || item.merchant || item.match || item.id), h('div', { class: 'meta' }, `${COLL_HE[collection] || collection}${item.amount ? ' · ' + fmtMoney(item.amount) : ''} · נמחק ${relTime(item.trashedAt)}`)),
      h('button', { class: 'btn small secondary', onclick: () => store.untrash(collection, item.id) }, 'שחזור')))) : empty('הסל ריק.'));
}

// ---------- Conflicts ----------
export function renderConflicts() {
  const list = store.conflicts();
  const show = (o) => o ? Object.entries(o).filter(([k]) => !['createdAt', 'updatedAt', 'history'].includes(k)).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : v}`).join('\n') : '(נמחק)';
  return h('div', null, topbar('התנגשויות סנכרון', { back: '#/more' }),
    h('p', { class: 'small muted' }, 'אותו פריט נערך בשני מכשירים לפני שהספיק להסתנכרן. בחר איזו גרסה לשמור - שום דבר לא נמחק בלי החלטה שלך.'),
    list.length ? list.map((c) => h('section', { class: 'card glass' }, h('h2', null, `${COLL_HE[c.collection] || c.collection}: ${c.local?.name || c.local?.merchant || c.remote?.name || c.remote?.merchant || c.id}`),
      h('div', { class: 'grid2' },
        h('div', null, h('div', { class: 'title small' }, 'במכשיר הזה'), h('pre', { class: 'tiny', style: { whiteSpace: 'pre-wrap', direction: 'rtl' } }, show(c.local)), h('button', { class: 'btn small block', onclick: () => store.resolveConflict(c.key, 'local') }, 'לשמור את גרסת המכשיר הזה')),
        h('div', null, h('div', { class: 'title small' }, 'בענן (ממכשיר אחר)'), h('pre', { class: 'tiny', style: { whiteSpace: 'pre-wrap', direction: 'rtl' } }, c.remoteDeleted ? '(נמחק במכשיר האחר)' : show(c.remote)), h('button', { class: 'btn small secondary block', onclick: () => store.resolveConflict(c.key, 'remote') }, 'לשמור את גרסת הענן'))))) : empty('אין התנגשויות.'));
}

// ---------- Change log ----------
export function renderLog() {
  const list = store.all('log').sort((a, b) => b.at - a.at).slice(0, 300);
  return h('div', null, topbar('היסטוריית שינויים', { back: '#/more' }),
    list.length ? h('div', { class: 'card glass list', style: { padding: 0 } }, list.map((l) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'small' }, l.text), h('div', { class: 'meta' }, fmtInstant(l.at)))))) : empty('אין עדיין שינויים מתועדים.'));
}

// ---------- Feedback (local only, exported manually) ----------
export function renderFeedback() {
  const list = store.all('log').filter((l) => l.collection === 'feedback').sort((a, b) => b.at - a.at);
  const text = h('textarea', { class: 'input', rows: 4, placeholder: 'מה עבד, מה לא, מה חסר… (בלי סכומים או פרטים פיננסיים)' });
  let kind = 'improve';
  return h('div', null, topbar('משוב ותקלות', { back: '#/more' }),
    h('section', { class: 'card glass' }, seg([['bug', 'תקלה'], ['improve', 'שיפור'], ['feature', 'פיצ׳ר']], kind, (v) => { kind = v; }),
      h('div', { class: 'field mt' }, text),
      h('button', { class: 'btn', onclick: async () => { if (!text.value.trim()) return; await store.addLog(`[${kind}] ${text.value.trim()}`, 'feedback', null); store.emit(); toast('נשמר'); } }, 'שמירה')),
    list.length ? [h('div', { class: 'card glass list', style: { padding: 0 } }, list.map((l) => h('div', { class: 'row' }, h('div', { class: 'grow small' }, l.text, h('div', { class: 'meta' }, fmtInstant(l.at)))))),
      h('button', { class: 'btn secondary mt', onclick: async () => {
        const txt = list.map((l) => `${new Date(l.at).toLocaleString('he-IL')} ${l.text}`).join('\n');
        try { await navigator.clipboard.writeText(txt); toast('הועתק. אפשר להדביק בשיחה עם Claude.'); } catch { await backup.saveFile('project30-feedback.txt', txt, 'text/plain'); }
      } }, 'העתקה לייצוא')] : null,
    h('p', { class: 'tiny muted' }, 'המשוב נשמר מוצפן ולא נשלח לשום שירות. הייצוא ידני בלבד.'));
}

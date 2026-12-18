// PROJECT 30 - app shell, boot flow, routing.
import * as db from './data/db.js';
import * as store from './data/store.js';
import * as sync from './data/sync.js';
import * as C from './data/crypto.js';
import { h, icon, toast, clearToast, openSheet, closeAllSheets, field, input, relTime, plant, isPrivate, maskAmounts, watchAmounts } from './ui.js';
import { quickAdd } from './screens/quickadd.js';
import { taskSheet } from './screens/tasks.js';
import { goalSheet } from './screens/goals.js';
import { thoughtSheet } from './screens/goaldoc.js';
import { updateBalance } from './screens/finance.js';
import { fmtMoney, fmtDate } from './core/finance.js';
import { routes } from './screens/index.js';
import { CONFIG } from '../config.js';
import { demoData } from './core/model.js';
import { todayISO } from './core/dates.js';

export const APP_VERSION = '1.5.0';
const root = document.getElementById('app');

// ---------- Boot ----------
async function boot() {
  registerSW();
  try { await db.openDB(); } catch (e) { return fatal(e.message); }
  await sync.loadConfig();
  const vault = await db.metaGet('vault');
  if (!vault) return CONFIG.preview ? previewWelcome() : welcome();
  const remembered = await db.metaGet('dek');
  const policy = await lockPolicy();
  // With auto-lock on, a remembered key never opens the app by itself.
  if (remembered && !policy.idleMin) {
    try { if (await C.verifyVaultKey(vault, remembered)) return unlocked(remembered); } catch { /* fall through */ }
  }
  unlockScreen(vault, { policy, hadRemembered: !!remembered });
}

// ---------- Auto-lock ----------
// Stored on the device only (not secret): { idleMin: 0 | 1 | 5 | 15 }. Default 5.
export async function lockPolicy() {
  const p = await db.metaGet('lockPolicy');
  return p && typeof p.idleMin === 'number' ? p : { idleMin: 5 };
}
export async function setLockPolicy(idleMin) {
  await db.metaSet('lockPolicy', { idleMin });
  if (idleMin) await db.metaDel('dek');
  else if (store.hasKey()) await db.metaSet('dek', store.currentKey());
  idleLimitMs = idleMin * 60000;
}
let idleLimitMs = 0, lastActive = Date.now(), hiddenAt = null, idleTimer = null;
const lockChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('p30-lock') : null;
function touch() { lastActive = Date.now(); }
async function startIdleWatch() {
  idleLimitMs = (await lockPolicy()).idleMin * 60000;
  touch();
  if (idleTimer) return;
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll']) window.addEventListener(ev, touch, { passive: true, capture: true });
  idleTimer = setInterval(() => { if (idleLimitMs && store.hasKey() && Date.now() - lastActive >= idleLimitMs) lockNow('idle'); }, 10000);
  document.addEventListener('visibilitychange', () => {
    if (!store.hasKey() || !idleLimitMs) return;
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); document.body.classList.add('privacy-cover'); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = null;
    if (away >= idleLimitMs || Date.now() - lastActive >= idleLimitMs) lockNow('idle');
    else { document.body.classList.remove('privacy-cover'); touch(); }
  });
  lockChannel?.addEventListener('message', (e) => { if (e.data === 'lock' && store.hasKey()) lockNow('other-tab', { broadcast: false }); });
}

function fatal(msg) {
  root.replaceChildren(h('div', { class: 'gate' }, h('div', { class: 'panel glass' }, h('div', { class: 'brand' }, h('img', { src: 'icons/logo.svg', alt: 'PROJECT 30' })), h('h1', null, 'משהו השתבש'), h('p', { class: 'muted' }, msg))));
}

function gate(...children) {
  root.replaceChildren(h('div', { class: 'gate' }, h('div', { class: 'panel glass' }, h('div', { class: 'brand' }, h('img', { src: 'icons/logo.svg', alt: 'PROJECT 30' })), ...children)));
  root.querySelector('input:not([readonly])')?.focus();
}

function errBox() { return h('div', { class: 'notice red', role: 'alert', hidden: true, style: { marginBottom: '12px' } }); }
function showErr(box, msg) { box.textContent = msg; box.hidden = !msg; }
function busy(btn, on, text) { btn.disabled = on; if (text) btn.textContent = text; }

// First run on this device
// ---------- Preview build (separate address, demo data only, no cloud) ----------
export const PREVIEW_PASS = 'תצוגה מקדימה 2027';
function previewWelcome() {
  const btn = h('button', { class: 'btn primary block', onclick: async () => {
    btn.disabled = true; btn.textContent = 'מכין את התצוגה…';
    try {
      await db.wipeEverything();
      const { vault, dek } = await C.createVault(PREVIEW_PASS);
      await db.metaSet('vault', vault);
      await unlocked(dek, { fresh: true });
      const d = demoData(todayISO());
      for (const [c, items] of Object.entries(d)) await store.putMany(c, items);
      const cur = store.settings();
      await store.put('settings', { ...cur, demoActive: true, overdraftLimit: cur.overdraftLimit || 3000, emergencyFundTarget: cur.emergencyFundTarget || 3000, creditChargeDay: cur.creditChargeDay || 10 });
      location.hash = '#/home'; render(true);
    } catch (e) { btn.disabled = false; btn.textContent = 'כניסה לתצוגה'; toast(e.message); }
  } }, 'כניסה לתצוגה');
  gate(h('h1', null, 'תצוגה מקדימה'),
    h('p', { class: 'muted' }, `גרסה ${APP_VERSION} לבדיקה. נתוני דמו בלבד, בלי סנכרון ובלי חיבור לאתר החי או לנתונים שלך. כל מה שתזין כאן נשאר בדפדפן הזה בלבד.`),
    h('div', { class: 'notice blue small mb' }, 'אחרי 5 דקות בלי שימוש האפליקציה ננעלת, כמו בגרסה האמיתית. הביטוי הסודי של התצוגה: ', h('b', null, PREVIEW_PASS)),
    btn);
}

function welcome() {
  if (sync.isConfigured() && sync.isSignedIn()) return afterSignIn();
  if (sync.isConfigured()) return signInScreen();
  gate(
    h('h1', null, 'ברוך הבא'),
    h('p', { class: 'muted' }, 'מערכת ההפעלה האישית שלך ל-2027. הנתונים נשמרים במכשיר ומוצפנים לפני שהם יוצאים ממנו.'),
    h('div', { class: 'stack mt' },
      h('button', { class: 'btn block', onclick: () => cloudSetupScreen() }, 'חיבור לסנכרון (Supabase)'),
      h('button', { class: 'btn secondary block', onclick: () => createVaultScreen({ local: true }) }, 'התחלה במכשיר הזה בלבד')),
    h('p', { class: 'tiny muted mt' }, 'אפשר להתחיל מקומית ולחבר סנכרון בהמשך מתוך ההגדרות.'));
}

function cloudSetupScreen(after) {
  const url = input({ type: 'url', placeholder: 'https://xxxx.supabase.co', dir: 'ltr', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const key = input({ placeholder: 'sb_publishable_...', dir: 'ltr', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const err = errBox();
  const btn = h('button', { class: 'btn block', onclick: async () => {
    showErr(err, '');
    try { await sync.saveConfig(url.value, key.value); after ? after() : signInScreen(); } catch (e) { showErr(err, e.message); }
  } }, 'שמירה והמשך');
  gate(h('h1', null, 'חיבור לסנכרון'),
    h('p', { class: 'muted small' }, 'שני הפרטים האלה ציבוריים ובטוחים להדבקה. אל תדביק כאן מפתח שמתחיל ב-sb_secret או שכתוב לידו secret / service_role.'),
    err, field('כתובת הפרויקט (Project URL)', url), field('מפתח ציבורי (Publishable key)', key), btn,
    h('button', { class: 'btn ghost block mt', onclick: () => (after ? after() : welcome()) }, 'חזרה'));
}

function signInScreen() {
  const email = input({ type: 'email', autocomplete: 'username', dir: 'ltr', autocapitalize: 'off' });
  const pass = input({ type: 'password', autocomplete: 'current-password', dir: 'ltr' });
  const err = errBox();
  const btn = h('button', { class: 'btn block', type: 'submit' }, 'התחברות');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); showErr(err, ''); busy(btn, true, 'מתחבר…');
    try { await sync.signIn(email.value, pass.value); await afterSignIn(); }
    catch (ex) { showErr(err, ex.message); busy(btn, false, 'התחברות'); }
  } }, err, field('אימייל', email), field('סיסמת התחברות', pass), btn);
  gate(h('h1', null, 'התחברות'), h('p', { class: 'muted small' }, 'המשתמש האישי שיצרת ב-Supabase. זו לא הסיסמה להצפנה.'), form,
    h('button', { class: 'btn ghost block mt', onclick: async () => { await db.metaDel('cloud'); await sync.loadConfig(); welcome(); } }, 'שינוי פרטי החיבור'));
}

async function afterSignIn() {
  gate(h('h1', null, 'רגע…'), h('p', { class: 'muted' }, 'בודק אם כבר קיימים נתונים מוצפנים בענן.'));
  let remote;
  try { remote = await sync.fetchVault(); }
  catch (e) { return gate(h('h1', null, 'אין חיבור לשרת'), h('p', { class: 'muted' }, e.message), h('button', { class: 'btn block', onclick: () => afterSignIn() }, 'נסה שוב')); }
  const local = await db.metaGet('vault');
  if (remote && !local) { await db.metaSet('vault', remote); return unlockScreen(remote); }
  if (!remote && !local) return createVaultScreen({ local: false });
  if (!remote && local) { await sync.saveVault(local); return boot(); }
  if (JSON.stringify(remote.pass) === JSON.stringify(local.pass) || remote.check?.ct === local.check?.ct) return boot();
  // Two different vaults: never merge silently.
  gate(h('h1', null, 'נמצאו נתונים אחרים בענן'),
    h('p', { class: 'muted' }, 'בענן קיים מאגר שהוצפן במפתח אחר מזה שבמכשיר. כדי לא לאבד מידע, בחר מה לעשות.'),
    h('div', { class: 'stack' },
      h('button', { class: 'btn block', onclick: async () => {
        if (!confirm('הנתונים המקומיים במכשיר הזה יוחלפו בנתוני הענן. מומלץ קודם לגבות. להמשיך?')) return;
        await db.wipeEverything(); await db.metaSet('vault', remote); await sync.loadConfig(); await sync.resetCursor(); unlockScreen(remote);
      } }, 'להשתמש בנתוני הענן (המכשיר יוחלף)'),
      h('button', { class: 'btn secondary block', onclick: async () => { await sync.signOut(); boot(); } }, 'ביטול - להישאר עם הנתונים המקומיים')));
}

function createVaultScreen({ local }) {
  const p1 = input({ type: 'password', autocomplete: 'new-password' });
  const p2 = input({ type: 'password', autocomplete: 'new-password' });
  const err = errBox();
  const btn = h('button', { class: 'btn block', type: 'submit' }, 'יצירת מפתח הצפנה');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); showErr(err, '');
    const a = p1.value;
    if (a.length < 12) return showErr(err, 'לפחות 12 תווים. משפט קצר שקל לך לזכור הוא בחירה טובה.');
    if (a !== p2.value) return showErr(err, 'שני השדות אינם זהים');
    busy(btn, true, 'יוצר מפתח…');
    try {
      const { vault, dek, recoveryKey } = await C.createVault(a);
      showRecovery(recoveryKey, async () => {
        await db.metaSet('vault', vault);
        if (!local && sync.isSignedIn()) { try { await sync.saveVault(vault); } catch (ex) { toast('המפתח נשמר במכשיר; העלאה לענן תנוסה שוב'); } }
        if (!(await lockPolicy()).idleMin) await db.metaSet('dek', dek);
        await unlocked(dek, { fresh: true });
      });
    } catch (ex) { showErr(err, ex.message); busy(btn, false, 'יצירת מפתח הצפנה'); }
  } },
  err, field('ביטוי סודי להצפנה', p1, 'לפחות 12 תווים. לא נשלח לשום מקום ולא נשמר בשום מקום.'), field('שוב, לאימות', p2), btn);
  gate(h('h1', null, 'ביטוי סודי'),
    h('p', { class: 'muted small' }, 'הביטוי הזה מצפין את כל הנתונים במכשיר לפני שהם נשלחים לענן. הוא שונה מסיסמת ההתחברות. אף אחד, כולל Supabase וכולל אותי, לא יכול לשחזר אותו.'),
    form);
}

function showRecovery(key, onDone) {
  const ack = h('input', { type: 'checkbox' });
  const btn = h('button', { class: 'btn block', disabled: true, onclick: onDone }, 'שמרתי את המפתח - המשך');
  ack.addEventListener('change', () => { btn.disabled = !ack.checked; });
  gate(h('h1', null, 'מפתח השחזור שלך'),
    h('p', { class: 'muted small' }, 'אם תשכח את הביטוי הסודי, זו הדרך היחידה לפתוח את הנתונים. רשום אותו על דף או שמור בהערה נעולה. אל תשלח אותו לאף אחד.'),
    h('div', { class: 'recovery', 'aria-label': 'מפתח שחזור' }, key),
    h('div', { class: 'notice amber small mt' }, 'המפתח יוצג פעם אחת בלבד. אובדן של הביטוי הסודי וגם של מפתח השחזור = אובדן גישה לנתונים המוצפנים.'),
    h('label', { class: 'check mt' }, ack, h('span', null, 'רשמתי ושמרתי את מפתח השחזור במקום בטוח')),
    btn);
}

// The exact text first; a phone keyboard may add a space at the end, so the trimmed text is tried too.
async function unlockPass(vault, text) {
  try { return await C.unlockWithPassphrase(vault, text); } catch (e) {
    const t = text.trim();
    if (t && t !== text) return C.unlockWithPassphrase(vault, t);
    throw e;
  }
}

function unlockScreen(vault, { policy = { idleMin: 5 }, hadRemembered = false } = {}) {
  // A fixed, non-secret user name lets the iPhone/Mac password manager offer the saved
  // passphrase with Face ID / Touch ID. Saving it there is the user's choice.
  const user = h('input', { type: 'text', name: 'username', autocomplete: 'username', value: 'PROJECT 30', readonly: true, tabindex: '-1', 'aria-hidden': 'true', class: 'sr-only' });
  const pass = input({ type: 'password', autocomplete: 'current-password', name: 'password' });
  const remember = h('input', { type: 'checkbox', checked: true });
  const err = errBox();
  const btn = h('button', { class: 'btn block', type: 'submit' }, 'פתיחה');
  let useRecovery = false;
  const lbl = h('span', null, 'ביטוי סודי');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault(); showErr(err, ''); busy(btn, true, 'פותח…');
    try {
      const dek = useRecovery ? await C.unlockWithRecovery(vault, pass.value) : await unlockPass(vault, pass.value);
      // Auto-lock on: the remembered key is removed only now, after the passphrase was proven.
      if (!policy.idleMin && remember.checked) await db.metaSet('dek', dek); else await db.metaDel('dek');
      pass.value = '';
      await unlocked(dek);
    } catch (ex) { showErr(err, ex.message); busy(btn, false, 'פתיחה'); }
  } }, err, user, h('label', { class: 'field' }, lbl, pass),
  policy.idleMin
    ? h('p', { class: 'tiny muted' }, `האפליקציה ננעלת אחרי ${policy.idleMin === 1 ? 'דקה' : policy.idleMin + ' דקות'} בלי שימוש. אפשר לשנות בהגדרות > אבטחה ופרטיות.`)
    : h('label', { class: 'check' }, remember, h('span', { class: 'small' }, 'לזכור במכשיר הזה (לא לבקש שוב בכל פתיחה)')), btn);
  let lockedReason = null;
  try { lockedReason = sessionStorage.getItem('p30-locked'); sessionStorage.removeItem('p30-locked'); } catch { /* ignore */ }
  gate(h('h1', null, 'פתיחת הנתונים'),
    CONFIG.preview ? h('div', { class: 'notice blue small mb' }, 'תצוגה מקדימה. הביטוי הסודי: ', h('b', null, PREVIEW_PASS),
      h('div', { class: 'stack mt' },
        h('button', { class: 'btn primary block', type: 'button', onclick: async (e) => {
          busy(e.target, true, 'פותח…');
          try { const dek = await C.unlockWithPassphrase(vault, PREVIEW_PASS); await db.metaDel('dek'); await unlocked(dek); }
          catch (ex) { busy(e.target, false, 'פתיחה בלי להקליד'); showErr(err, ex.message); }
        } }, 'פתיחה בלי להקליד'),
        h('button', { class: 'btn ghost block', type: 'button', onclick: async () => { await db.wipeEverything(); location.replace(location.pathname); } }, 'להתחיל את התצוגה מחדש'))) : null,
    lockedReason === 'idle' ? h('p', { class: 'muted small' }, 'המידע ננעל אחרי חוסר שימוש.') : lockedReason ? h('p', { class: 'muted small' }, 'המידע נעול.') : null,
    hadRemembered && policy.idleMin ? h('div', { class: 'notice blue small', style: { marginBottom: '12px' } }, 'חדש: נעילה אוטומטית. מעכשיו האפליקציה תבקש את הביטוי הסודי אחרי חוסר שימוש. אם שכחת אותו, אפשר לפתוח עם מפתח השחזור.') : null,
    form,
    h('button', { class: 'btn ghost block mt', type: 'button', onclick: (e) => {
      useRecovery = !useRecovery; lbl.textContent = useRecovery ? 'מפתח שחזור' : 'ביטוי סודי';
      pass.type = useRecovery ? 'text' : 'password'; pass.dir = useRecovery ? 'ltr' : 'auto';
      e.target.textContent = useRecovery ? 'שימוש בביטוי הסודי' : 'שכחתי - שימוש במפתח השחזור';
    } }, 'שכחתי - שימוש במפתח השחזור'));
}

async function unlocked(dek, { fresh = false } = {}) {
  store.setKey(dek);
  await store.load();
  db.requestPersistence();
  if (fresh) await store.makeSnapshot('יצירת מאגר');
  startShell();
  startIdleWatch();
  if (sync.isConfigured() && sync.isSignedIn()) sync.startAutoSync();
  if (store.decryptErrors()) toast(`${store.decryptErrors()} רשומות לא נפתחו (מפתח שונה). הנתונים לא נמחקו.`);
}

// Locking drops the key and every decrypted value by reloading the page; records stay
// encrypted in IndexedDB, unsynced changes included.
export async function lockNow(reason = 'manual', { broadcast = true } = {}) {
  document.body.classList.add('privacy-cover');
  if (reason === 'manual' || (await lockPolicy()).idleMin) await db.metaDel('dek');
  if (broadcast) lockChannel?.postMessage('lock');
  await store.lock();
  closeAllSheets();
  clearToast();
  root.replaceChildren();
  try { sessionStorage.setItem('p30-locked', reason); } catch { /* storage may be unavailable */ }
  location.replace(location.pathname);
}

export async function connectCloud() {
  cloudSetupScreen(() => signInScreen());
}

// ---------- Shell & routing ----------
let shellStarted = false;
const scrollPos = {};
function startShell() {
  if (!shellStarted) {
    window.addEventListener('hashchange', render);
    store.onChange(render);
    sync.onStatus(() => updateSyncBadges());
    document.addEventListener('keydown', (e) => {
      const typing = /input|textarea|select/i.test(document.activeElement?.tagName) || document.querySelector('.sheet');
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !typing) { e.preventDefault(); quickAdd(); }
      if ((e.key === '/' && !typing) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); openSearch(); }
    });
    applyPrivacy();
    matchMedia('(min-width: 960px)').addEventListener('change', () => render(true));
    // While a field has focus on a phone, hide the bottom bar so it never covers what is typed.
    const isField = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !['checkbox', 'radio', 'button', 'submit'].includes(el.type);
    document.addEventListener('focusin', (e) => document.body.classList.toggle('typing', isField(e.target)));
    document.addEventListener('focusout', () => setTimeout(() => document.body.classList.toggle('typing', isField(document.activeElement)), 0));
    shellStarted = true;
  }
  render();
}

let currentRoute = null;
let lastHash = null;
export function render(force = false) {
  if (!store.hasKey()) return;
  const hash = location.hash || '#/home';
  const [path, query] = hash.slice(1).split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  const route = routes[path] || routes['/home'];
  // Screens with live text editing are not rebuilt by background updates (keeps focus and keyboard).
  if (!force && route.sticky && lastHash === location.hash && document.getElementById('main')) { updateSyncBadges(); return; }
  lastHash = location.hash;
  if (currentRoute && currentRoute !== path) scrollPos[currentRoute] = window.scrollY;
  const changed = currentRoute !== path;
  currentRoute = path;
  const s = store.settings();
  const hidden = new Set(s.hiddenModules || []);
  // Privacy mode hides personal content on content screens; settings/backup screens keep their labels
  // (amounts there are still hidden). Set before rendering so screens can pick neutral labels.
  const settingsLike = /^\/(settings|more|backup)(\/|$)/.test(path) && path !== '/settings/rules';
  document.body.dataset.pvScope = settingsLike ? 'settings' : 'content';
  applyPrivacy();
  const main = h('main', { class: 'main', id: 'main' });
  if (s.demoActive) main.append(h('div', { class: 'banner-demo' }, h('span', { class: 'pill amber' }, 'מוצגים נתוני ניסיון - אפשר למחוק אותם בהגדרות')));
  try { main.append(route.render(params)); }
  catch (e) {
    console.error(e);
    main.append(h('section', { class: 'err-state', role: 'alert' }, h('div', { class: 'err-fig' }, plant('retry', { motion: 'enter' })),
      h('div', null, h('h2', { class: 'hsec-title' }, 'המסך לא נטען'), h('p', { class: 'fin-note' }, 'שגיאה בהצגת המסך: ' + e.message + '. הנתונים לא שונו בהצגה.'),
        h('div', { class: 'btn-row mt' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => render(true) }, 'לנסות שוב'), h('a', { class: 'btn small secondary', href: '#/home' }, 'לבית')))));
  }
  const seg1 = path.split('/')[1] || 'home';
  const top = seg1 === 'fin' ? 'fin' : seg1 === 'tasks' ? 'tasks' : ['goals', 'career', 'suggest'].includes(seg1) ? 'goals' : seg1 === 'home' ? 'home' : 'other';
  document.body.dataset.top = top;
  const AREAS = [['#/home', 'home', 'בית', 'home'], ['#/fin', 'fin', 'כסף', 'card'], ['#/tasks', 'tasks', 'משימות', 'checklist'], ['#/goals', 'goals', 'מטרות', 'target']];
  const cur = (name) => (top === name ? 'page' : null);
  const privacyBtn = () => h('button', { class: 'tool', type: 'button', 'aria-pressed': String(privacyOn()), 'aria-label': privacyOn() ? 'מצב פרטיות פעיל: הצגת המידע' : 'מצב פרטיות: הסתרת מידע אישי', onclick: () => { togglePrivacy(); render(true); } }, icon(privacyOn() ? 'eyeOff' : 'eye', 24));
  // v3 wordmark is temporary: shown in the preview only. The live app keeps the approved logo until Avishai approves a change.
  const logo = () => h('a', { class: 'logo', href: '#/home', 'aria-label': 'PROJECT 30, בית' },
    CONFIG.preview ? h('span', { class: 'wordmark', 'aria-hidden': 'true' }, h('span', { class: 'wm-p' }, 'PROJECT'), h('span', { class: 'wm-30' }, h('i'), '30')) : h('img', { src: 'icons/logo.svg', alt: 'PROJECT 30' }));
  const tools = () => h('div', { class: 'tools' },
    h('button', { class: 'tool', type: 'button', 'aria-label': 'תפריט', 'aria-haspopup': 'dialog', onclick: () => openMenu() }, icon('menu2', 24)),
    h('button', { class: 'tool', type: 'button', 'aria-label': 'חיפוש', onclick: () => openSearch() }, icon('search', 24)),
    privacyBtn());
  const navBtn = ([href, name, label, ic]) => h('a', { class: 'nb', href, 'aria-current': cur(name) }, h('span', { class: 'nb-c' }, icon(ic, 22)), h('span', { class: 'nb-l' }, label));
  const addBtn = (withLabel) => h('button', { class: 'nb add', type: 'button', 'aria-label': 'הוספה', 'aria-haspopup': 'dialog', onclick: () => addMenu() }, h('span', { class: 'nb-c' }, icon('plus', 24)), withLabel ? h('span', { class: 'nb-l' }, 'הוספה') : null);
  const apphead = h('header', { class: 'apphead' }, logo(), tools());
  const topnav = h('header', { class: 'topnav' }, logo(),
    h('nav', { class: 'areas', 'aria-label': 'ניווט ראשי' }, AREAS.map(navBtn), addBtn(true)),
    h('div', { class: 'spacer' }), syncBadge(), tools());
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'ניווט ראשי' },
    navBtn(AREAS[0]), navBtn(AREAS[1]), addBtn(false), navBtn(AREAS[2]), navBtn(AREAS[3]));
  root.replaceChildren(h('div', { class: 'app' }, topnav, apphead, main, tabbar));
  if (changed) window.scrollTo(0, scrollPos[path] || 0);
  const tabNow = document.querySelector('.tabs [aria-current="page"]');
  if (tabNow && tabNow.parentElement.scrollWidth > tabNow.parentElement.clientWidth) tabNow.parentElement.scrollLeft += tabNow.getBoundingClientRect().left - tabNow.parentElement.getBoundingClientRect().left - 16;
}

// ---------- Privacy mode (visual only; not encryption) ----------
function privacyOn() { try { return localStorage.getItem('p30-privacy') === '1'; } catch { return false; } }
function applyPrivacy() { document.body.classList.toggle('privacy', privacyOn()); if (privacyOn()) { watchAmounts(); maskAmounts(document.getElementById('app')); } }
function togglePrivacy() {
  try { localStorage.setItem('p30-privacy', privacyOn() ? '0' : '1'); } catch { /* storage unavailable */ }
  applyPrivacy();
  import('./screens/home.js').then((m) => m.fitHero()).catch(() => {});
  toast(privacyOn() ? 'מצב פרטיות: המידע האישי מוסתר' : 'המידע מוצג');
}

// ---------- Global add ----------
// "+" opens a new expense at once (the most common action); the other kinds sit in one row above it.
// v3: "+" opens "מה נוסיף?" (reference 02-add). Each row opens the existing sheet or screen.
function listSheet(title, rows, plantName) {
  return openSheet(title, (api) => {
    const go = (fn) => () => { api.close(); setTimeout(fn, 60); };
    api.sheet.classList.add('menu-sheet');
    return h('div', { class: 'menu-body' },
      h('div', { class: 'menu-rows' }, rows.map(([ic, label, fn, sub]) => h('button', { class: 'mrow', type: 'button', onclick: go(fn) },
        ic ? h('span', { class: 'mi' }, icon(ic, 24)) : null, h('span', { class: 'ml' }, label, sub ? h('span', { class: 'ms' }, sub) : null)))),
      h('div', { class: 'menu-plant' }, plant(plantName, { motion: 'peek' })));
  });
}
export function addMenu() {
  return listSheet('מה נוסיף?', [
    ['card', 'הוצאה', () => quickAdd()],
    ['plus', 'הכנסה', () => quickAdd(null, { kind: 'income' })],
    ['checklist', 'משימה', () => taskSheet(null)],
    ['target', 'מטרה', () => goalSheet(null)],
    ['idea', 'מחשבה', () => thoughtSheet(null)],
    ['balance', 'עדכון יתרה', () => updateBalance()],
  ], 'menu');
}
// v3 menu (reference 01-menu): search, settings, import, backup, privacy & security, then the rest of "more".
export function openMenu() {
  const nav = (hash) => () => { location.hash = hash; };
  return listSheet('תפריט', [
    [null, 'חיפוש', () => openSearch()],
    [null, 'הסיכום השבועי', nav('#/review')],
    [null, 'הגדרות', nav('#/settings')],
    [null, 'ייבוא עסקאות', nav('#/fin/import')],
    [null, 'גיבוי ושחזור', nav('#/backup')],
    [null, 'פרטיות ואבטחה', nav('#/settings/security')],
    [null, 'עוד', nav('#/more'), 'סנכרון, היסטוריה, סל מחזור, משוב'],
  ], 'menu');
}

// ---------- Global search (in memory, over decrypted data; nothing is indexed or stored) ----------
export function openSearch() {
  openSheet('חיפוש', (api) => {
    api.sheet.classList.add('pv-sheet');
    const q = h('input', { class: 'input', type: 'search', placeholder: 'עסק, סכום, משימה, מטרה, מסמך…', autofocus: true, 'aria-label': 'חיפוש' });
    const out = h('div', { class: 'list', style: { margin: '8px -20px 0' } });
    const norm = (x) => String(x || '').toLowerCase();
    const run = () => {
      const t = norm(q.value.trim());
      if (t.length < 2) { out.replaceChildren(h('div', { class: 'muted small', style: { padding: '8px 20px' } }, 'לפחות שני תווים.')); return; }
      const res = [];
      for (const x of store.all('transactions')) if (norm(x.merchant).includes(t) || norm(x.note).includes(t) || String(x.amount).includes(t)) res.push({ kind: 'עסקה', title: x.merchant || '-', meta: `${fmtDate(x.date)} · ${fmtMoney(x.amount, { decimals: true })}`, open: () => quickAdd(x), date: x.date });
      for (const x of store.all('tasks')) if (norm(x.title).includes(t) || norm(x.note).includes(t)) res.push({ kind: 'משימה', title: x.title, meta: x.dueDate ? fmtDate(x.dueDate) : 'ללא תאריך', open: () => taskSheet(x), date: x.dueDate || '' });
      for (const x of store.all('goals')) if (norm(x.name).includes(t) || norm(x.why).includes(t)) res.push({ kind: 'מטרה', title: x.name, meta: x.status === 'active' ? 'במיקוד' : '', open: () => { location.hash = '#/goals'; }, date: '' });
      for (const x of store.all('docs')) if (norm(x.title).includes(t) || norm(x.body).includes(t)) res.push({ kind: 'מסמך', title: x.title || 'ללא כותרת', meta: '', open: () => { location.hash = `#/goals/doc/edit?id=${x.id}`; }, date: '' });
      for (const x of store.all('career')) if (norm(x.title).includes(t) || norm(x.text).includes(t)) res.push({ kind: 'קריירה', title: x.title || x.text?.slice(0, 40) || '-', meta: '', open: () => { location.hash = '#/career'; }, date: x.date || '' });
      res.sort((a, b) => (a.date < b.date ? 1 : -1));
      out.replaceChildren(res.length ? res.slice(0, 40).map((r) => h('button', { class: 'row', type: 'button', 'aria-label': isPrivate() ? `תוצאה ${r.kind || ''} (מוסתרת במצב פרטיות)` : null, onclick: () => { api.close(); setTimeout(r.open, 60); } },
        h('div', { class: 'grow' }, h('div', { class: 'title ellipsis' }, r.title), h('div', { class: 'meta' }, [r.kind, r.meta].filter(Boolean).join(' · '))), icon('chevron', 16))) : h('div', { class: 'muted small', style: { padding: '8px 20px' } }, 'לא נמצאו תוצאות.'));
    };
    q.addEventListener('input', run);
    return h('div', null, q, out);
  });
}

export function syncBadge() {
  const el = h('a', { class: 'sync', href: '#/settings/sync', 'data-sync-badge': '' });
  fillBadge(el);
  return el;
}
function fillBadge(el) {
  const st = sync.getStatus();
  let dot = 'dot', text;
  if (!sync.isConfigured()) { text = 'מקומי בלבד'; }
  else if (!sync.isSignedIn() || st.state === 'signedout') { dot += ' warn'; text = 'לא מחובר לסנכרון'; }
  else if (st.state === 'syncing') { dot += ' busy'; text = 'מסנכרן…'; }
  else if (st.state === 'offline') { dot += ' warn'; text = `לא מקוון · ${st.pending} ממתינים`; }
  else if (st.state === 'error') { dot += ' err'; text = 'שגיאת סנכרון'; }
  else if (st.conflicts) { dot += ' err'; text = `${st.conflicts} התנגשויות`; }
  else if (st.pending) { dot += ' warn'; text = `${st.pending} ממתינים`; }
  else { dot += ' ok'; text = `מסונכרן · ${relTime(st.lastSyncAt)}`; }
  el.replaceChildren(h('span', { class: dot }), h('span', null, text));
}
function updateSyncBadges() { document.querySelectorAll('[data-sync-badge]').forEach(fillBadge); }

// ---------- Service worker & updates ----------
function registerSW() {
  if (CONFIG.preview || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (w) => toast('גרסה חדשה של האפליקציה מוכנה', { action: 'עדכון', ms: 15000, onAction: () => w.postMessage('skipWaiting') });
    // A new version may have been downloaded while the app was in the background (common on iPhone).
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    // Check for updates whenever the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          toast('גרסה חדשה של האפליקציה מוכנה', { action: 'עדכון', ms: 15000, onAction: () => nw.postMessage('skipWaiting') });
        }
      });
    });
  }).catch(() => {});
  // Reload only when an update replaced a running version (not on the very first install).
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}

boot();

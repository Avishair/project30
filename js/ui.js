// Small DOM helpers, icons, sheets, toasts, dialogs.
export { fmtMoney, fmtDate } from './core/finance.js';

// Never render "null"/"false" or "[object …]" when a conditional child is empty or an array.
if (typeof Element !== 'undefined' && !Element.prototype.__p30safe) {
  const clean = (a) => a.flat(Infinity).filter((x) => x != null && x !== false);
  for (const name of ['append', 'replaceChildren', 'prepend']) {
    const orig = Element.prototype[name];
    Element.prototype[name] = function (...a) { return orig.apply(this, clean(a)); };
  }
  Element.prototype.__p30safe = true;
}

export function h(tag, attrs, ...children) {
  const el = tag === 'svg' || attrs?.svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false || k === 'svg') continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' && 'value' in el) el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  appendList(el, children);
  return el;
}
export function append(el, ...children) { return appendList(el, children); }
function appendList(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) appendList(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2Zm14 7h.01',
  plus: 'M12 5v14M5 12h14',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chevron: 'M15 6l-6 6 6 6',
  chevronBack: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  check: 'M5 12.5 10 17 19 7',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  sync: 'M20 11a8 8 0 0 0-14.9-3M4 5v3h3M4 13a8 8 0 0 0 14.9 3M20 19v-3h-3',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm9 3-4.3-4.3',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  shield: 'M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6z',
  calendar: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  flow: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  scale: 'M12 4v16M5 8h14M5 8l-3 7h6zM19 8l-3 7h6z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  tasks: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm3.5 8 2.5 2.5 4.5-5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff: 'M3 3l18 18M10.6 5.6A9.9 9.9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8M6.3 6.8A16.7 16.7 0 0 0 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  menu: 'M4 7h16M4 12h16M4 17h16',
  menu2: 'M4.5 9h15M4.5 15h15',
  card: 'M3.5 6.5h17v11h-17zM3.5 10.5h17M7 14.5h3',
  checklist: 'M4 6.5l1.8 1.8L9 5M4 14.5l1.8 1.8L9 13M12.5 7h7.5M12.5 15h7.5',
  arrowDownLeft: 'M17 7 7 17M7 9.5V17h7.5',
  receipt: 'M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  idea: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  balance: 'M4 19h16M6 16V9M10 16V6M14 16v-5M18 16V8',
};
export function icon(name, size = 22) {
  return h('svg', { svg: true, width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? 3 : 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { svg: true, d: PATHS[name] || '' }));
}

export function money(n, opts) {
  const { fmtMoney } = moneyFmt;
  const v = Number(n);
  return h('span', { class: `money${opts?.color && v < 0 ? ' neg' : ''}${opts?.color && opts.posGreen && v > 0 ? ' pos' : ''}` }, fmtMoney(n, opts));
}
import * as moneyFmt from './core/finance.js';

export function progress(pct, color = '') {
  const p = pct == null ? 0 : Math.max(0, Math.min(1, pct));
  return h('div', { class: `bar ${color}`, role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p * 100) }, h('i', { style: { width: `${p * 100}%` } }));
}

export function topbar(title, { sub, back, actions } = {}) {
  return h('div', null,
    back ? h('a', { class: 'back', href: back }, icon('chevronBack', 18), 'חזרה') : null,
    h('header', { class: 'topbar' },
      h('div', null, h('h1', null, title), sub ? h('div', { class: 'sub' }, sub) : null),
      actions ? h('div', { class: 'flex' }, actions) : null));
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', null, label), control, hint ? h('div', { class: 'tiny muted', style: { margin: '6px 4px 0' } }, hint) : null);
}
export function input(attrs = {}) { return h('input', { class: 'input', ...attrs }); }
export function amountInput(attrs = {}) {
  return h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', ...attrs });
}
export function select(options, value, attrs = {}) {
  return h('select', { class: 'input', ...attrs }, options.map(([v, l]) => h('option', { value: v ?? '', selected: String(v ?? '') === String(value ?? '') }, l)));
}
export function seg(options, value, onChange, attrs = {}) {
  const el = h('div', { class: 'seg', role: 'group', ...attrs });
  for (const [v, l] of options) {
    el.append(h('button', { type: 'button', 'aria-pressed': String(v === value), onclick: () => {
      for (const b of el.children) b.setAttribute('aria-pressed', 'false');
      el.querySelector(`[data-v="${CSS.escape(String(v))}"]`)?.setAttribute('aria-pressed', 'true');
      onChange(v);
    }, 'data-v': v }, l));
  }
  return el;
}
export function checkbox(label, checked, onChange) {
  const cb = h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onChange?.(e.target.checked) });
  return h('label', { class: 'check' }, cb, h('span', null, label));
}
export function num(v) {
  if (v == null) return null;
  const s = String(v).replace(/[,₪\s]/g, '').replace('\u2212', '-');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

// ---------- Sheets ----------
let sheetStack = [];
export function openSheet(title, build, { onClose } = {}) {
  const prevFocus = document.activeElement;
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const body = h('div');
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'grabber' }),
    h('div', { class: 'sheet-head' }, h('h3', null, title), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'סגירה', onclick: () => close() }, icon('close', 18))),
    body);
  const api = { close, body, sheet };
  function close() {
    sheet.classList.remove('open'); backdrop.classList.remove('open');
    setTimeout(() => { sheet.remove(); backdrop.remove(); }, 320);
    sheetStack = sheetStack.filter((s) => s !== api);
    document.removeEventListener('keydown', onKey);
    onClose?.();
    try { prevFocus?.focus({ preventScroll: true }); } catch {}
  }
  function onKey(e) { if (e.key === 'Escape' && sheetStack[sheetStack.length - 1] === api) close(); }
  backdrop.addEventListener('click', close);
  // swipe down to close (on the grabber / header)
  let startY = null;
  sheet.addEventListener('touchstart', (e) => { if (sheet.scrollTop <= 0 && e.target.closest('.grabber, .sheet-head')) startY = e.touches[0].clientY; }, { passive: true });
  sheet.addEventListener('touchmove', (e) => { if (startY != null) { const dy = e.touches[0].clientY - startY; if (dy > 0) sheet.style.transform = `translateY(${dy}px)`; } }, { passive: true });
  sheet.addEventListener('touchend', (e) => { if (startY != null) { const dy = e.changedTouches[0].clientY - startY; sheet.style.transform = ''; startY = null; if (dy > 90) close(); } });
  document.body.append(backdrop, sheet);
  document.addEventListener('keydown', onKey);
  let content;
  // A sheet whose content fails to build must not stay on screen as an invisible layer.
  try { content = build(api); } catch (e) { sheet.remove(); backdrop.remove(); document.removeEventListener('keydown', onKey); throw e; }
  if (content) body.append(content);
  requestAnimationFrame(() => { backdrop.classList.add('open'); sheet.classList.add('open'); });
  sheetStack.push(api);
  setTimeout(() => { const f = sheet.querySelector('[autofocus]') || sheet.querySelector('input, select, textarea, button.btn'); if (f && !matchMedia('(pointer: coarse)').matches) f.focus(); else if (f && f.hasAttribute('autofocus')) f.focus(); }, 60);
  return api;
}
export function closeAllSheets() { for (const s of [...sheetStack]) s.close(); }

export function confirmDialog({ title, text, confirm = 'אישור', danger = false, typeToConfirm = null }) {
  return new Promise((resolve) => {
    let ok = false;
    openSheet(title, (api) => {
      const typed = typeToConfirm ? input({ placeholder: typeToConfirm, autocomplete: 'off' }) : null;
      const btn = h('button', { class: `btn ${danger ? 'danger' : ''}`, type: 'button', disabled: !!typeToConfirm, onclick: () => { ok = true; api.close(); } }, confirm);
      if (typed) typed.addEventListener('input', () => { btn.disabled = typed.value.trim() !== typeToConfirm; });
      return h('div', null,
        h('p', { class: 'muted', style: { marginTop: 0 } }, text),
        typed ? field(`כדי לאשר, הקלד: ${typeToConfirm}`, typed) : null,
        h('div', { class: 'btn-row' }, btn, h('button', { class: 'btn secondary', type: 'button', onclick: () => api.close() }, 'ביטול')));
    }, { onClose: () => resolve(ok) });
  });
}

let toastEl = null, toastTimer = null;
// A short, non-blocking message. With `plant`, it is the v3 feedback card (only call it after the
// operation really succeeded). `detail` may hold nodes; amounts inside .money stay hidden in privacy mode.
export function toast(text, { action, onAction, ms = 3800, plant: plantName, detail, privateText } = {}) {
  // In privacy mode a message that names something personal is replaced by its neutral version.
  if (isPrivate() && privateText) text = privateText;
  toastEl?.remove();
  clearTimeout(toastTimer);
  const actBtn = action ? h('button', { type: 'button', class: 'toast-act', onclick: () => { onAction?.(); hide(); } }, action) : null;
  toastEl = plantName
    ? h('div', { class: 'toast rich', role: 'status' },
        h('div', { class: 'toast-text' }, h('div', { class: 'toast-title' }, text), detail ? h('div', { class: 'toast-detail' }, detail) : null, actBtn),
        plant(plantName, { motion: 'success' }))
    : h('div', { class: 'toast', role: 'status' }, h('span', null, text), actBtn);
  document.body.append(toastEl);
  requestAnimationFrame(() => toastEl?.classList.add('show'));
  const el = toastEl;
  function hide() { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }
  toastTimer = setTimeout(hide, ms);
}
// Screens call this on lock or route change so no message outlives its context.
export function clearToast() { clearTimeout(toastTimer); toastEl?.remove(); toastEl = null; }

export function empty(text, action) {
  return h('div', { class: 'empty' }, h('div', null, text), action || null);
}

export function relTime(ts) {
  if (!ts) return 'אף פעם';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'עכשיו';
  if (s < 3600) return `לפני ${Math.round(s / 60)} דק׳`;
  if (s < 86400) return `לפני ${Math.round(s / 3600)} שע׳`;
  const d = new Date(ts);
  return `${d.getDate()}.${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function fmtInstant(ts) {
  const d = new Date(ts);
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Simple, meaningful balance chart (zero line + overdraft limit)
export function balanceChart(series, limit) {
  if (!series || series.length < 2) return null;
  const W = 600, H = 120, P = 6;
  const vals = series.map((p) => p.balance);
  const lo = Math.min(...vals, 0, limit ? -limit : 0), hi = Math.max(...vals, 0);
  const span = hi - lo || 1;
  const x = (i) => W - (P + (i / (series.length - 1)) * (W - 2 * P)); // RTL: time flows right→left
  const y = (v) => P + (1 - (v - lo) / span) * (H - 2 * P);
  const pts = series.map((p, i) => `${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const svg = h('svg', { svg: true, class: 'spark', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'תחזית יתרה לפי תאריך' },
    h('defs', { svg: true }, h('linearGradient', { svg: true, id: 'sparkfill', x1: 0, y1: 0, x2: 0, y2: 1 },
      h('stop', { svg: true, offset: '0', 'stop-color': '#5B7083', 'stop-opacity': '0.18' }),
      h('stop', { svg: true, offset: '1', 'stop-color': '#5B7083', 'stop-opacity': '0' }))),
    h('polygon', { svg: true, class: 'area', points: `${x(0)},${H} ${pts} ${x(series.length - 1)},${H}` }),
    h('line', { svg: true, class: 'zero', x1: 0, x2: W, y1: y(0), y2: y(0), 'vector-effect': 'non-scaling-stroke' }),
    limit ? h('line', { svg: true, class: 'limit', x1: 0, x2: W, y1: y(-limit), y2: y(-limit), 'vector-effect': 'non-scaling-stroke' }) : null,
    h('polyline', { svg: true, class: 'line', points: pts, 'vector-effect': 'non-scaling-stroke' }));
  return svg;
}

// ---------- Charts (approved: time runs left to right inside the RTL UI; value scale; dated axis) ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs = {}, text) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}
function niceStep(range) {
  const raw = range / 4; const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}
const shortMoney = (v) => `${v < 0 ? '-' : ''}₪${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const dm = (iso) => `${+iso.slice(8, 10)}.${+iso.slice(5, 7)}`;

// series: [{date, balance}], marks: [{date, label}] (charges), endLabel: text at the last point
export function chartWidth(max = 700, pad = 72) { const w = (document.getElementById('main')?.clientWidth || window.innerWidth) - pad; return Math.max(280, Math.min(max, w)); }
export function forecastChart(series, { width = chartWidth(), height = 220, marks = [], endLabel = '', ink = '#2849D6', limit = 0, aria = 'תחזית יתרה לפי יום' } = {}) {
  if (!series || series.length < 2) return null;
  const vals = series.map((p) => p.balance);
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const step = niceStep(hi - lo || 1000);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi = lo + step;
  const L = 58, R = 10, T = 16, B = 28;
  const n = series.length - 1;
  const X = (i) => L + (width - L - R) * (i / n);
  const Y = (v) => T + (hi - v) * (height - T - B) / (hi - lo);
  const svg = sv('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': aria });
  for (let v = lo; v <= hi + 0.5; v += step) {
    const zero = Math.abs(v) < 0.5;
    svg.append(sv('line', { x1: L, x2: width - R, y1: Y(v), y2: Y(v), stroke: '#17191C', 'stroke-opacity': zero ? 0.5 : 0.08 }));
    svg.append(sv('text', { x: L - 8, y: Y(v) + 4, 'font-size': 11, 'text-anchor': 'end', fill: zero ? '#17191C' : '#565B63', 'font-weight': zero ? 600 : 400 }, shortMoney(v)));
  }
  if (limit && -limit >= lo) svg.append(sv('line', { x1: L, x2: width - R, y1: Y(-limit), y2: Y(-limit), stroke: '#B42318', 'stroke-dasharray': '3 4', 'stroke-opacity': 0.6 }));
  let d = '';
  series.forEach((p, i) => { d += i ? ` L${X(i).toFixed(1)},${Y(series[i - 1].balance).toFixed(1)} L${X(i).toFixed(1)},${Y(p.balance).toFixed(1)}` : `M${X(0).toFixed(1)},${Y(p.balance).toFixed(1)}`; });
  const base = Y(Math.max(lo, Math.min(0, hi)));
  svg.append(sv('path', { d: `${d} L${X(n).toFixed(1)},${base} L${X(0).toFixed(1)},${base} Z`, fill: ink, 'fill-opacity': 0.10 }));
  svg.append(sv('path', { d, fill: 'none', stroke: ink, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }));
  const idx = (date) => series.findIndex((p) => p.date === date);
  let lastLabelX = -999;
  for (const m of marks) {
    const i = idx(m.date); if (i < 0) continue;
    const x = X(i); if (x - lastLabelX < 90) continue; lastLabelX = x;
    svg.append(sv('text', { x: x + 4, y: Y(series[i].balance) - 8, 'font-size': 11, fill: '#3A3F47', 'text-anchor': x > width - 110 ? 'end' : 'start' }, m.label));
  }
  const imin = vals.indexOf(Math.min(...vals));
  svg.append(sv('circle', { cx: X(0), cy: Y(vals[0]), r: 4, fill: ink }));
  svg.append(sv('text', { x: X(0) + 6, y: Y(vals[0]) - 9, 'font-size': 12, 'font-weight': 700, fill: '#17191C' }, shortMoney(vals[0])));
  svg.append(sv('circle', { cx: X(imin), cy: Y(vals[imin]), r: 5.5, fill: '#fff', stroke: ink, 'stroke-width': 2.5 }));
  svg.append(sv('text', { x: X(imin) - 8, y: Y(vals[imin]) + 20, 'font-size': 12, 'font-weight': 700, fill: '#17191C', 'text-anchor': 'end' }, endLabel || shortMoney(vals[imin])));
  const ticks = [0, Math.round(n / 3), Math.round((2 * n) / 3), n];
  for (const i of [...new Set(ticks)]) {
    const x = X(i);
    svg.append(sv('line', { x1: x, x2: x, y1: height - B, y2: height - B + 4, stroke: '#17191C', 'stroke-opacity': 0.4 }));
    svg.append(sv('text', { x, y: height - 10, 'font-size': 11, 'text-anchor': i === 0 ? 'start' : i === n ? 'end' : 'middle', fill: i === 0 || i === n ? '#17191C' : '#565B63', 'font-weight': i === 0 || i === n ? 600 : 400 }, i === 0 ? `היום ${dm(series[0].date)}` : dm(series[i].date)));
  }
  return svg;
}

// bars: [{label, value, current}] oldest first (left), values in ILS
export function barsChart(bars, { width = 220, height = 110, aria = '' } = {}) {
  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => Math.abs(b.value)), 1);
  const svg = sv('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': aria, style: `max-width:${width}px` });
  const bw = Math.min(34, (width - 8) / bars.length - 10);
  bars.forEach((b, i) => {
    const x = 4 + i * ((width - 8) / bars.length) + ((width - 8) / bars.length - bw) / 2;
    const hh = Math.max(3, (Math.abs(b.value) / max) * (height - 42));
    const y = height - 20 - hh;
    svg.append(sv('rect', { x, y, width: bw, height: hh, rx: 3, fill: b.current ? '#2849D6' : '#C7D2FB' }));
    svg.append(sv('text', { x: x + bw / 2, y: y - 5, 'font-size': 10.5, 'text-anchor': 'middle', fill: b.current ? '#17191C' : '#565B63', 'font-weight': b.current ? 700 : 400 }, b.valueLabel ?? shortMoney(b.value)));
    svg.append(sv('text', { x: x + bw / 2, y: height - 5, 'font-size': 10.5, 'text-anchor': 'middle', fill: b.current ? '#17191C' : '#565B63', 'font-weight': b.current ? 700 : 400 }, b.label));
  });
  return svg;
}

// Privacy mode is on (visual only: it hides personal content on screen, it does not encrypt).
export function isPrivate() { return typeof document !== 'undefined' && document.body?.classList.contains('privacy'); }

// Privacy mode: amounts written inside sentences ("מסגרת ₪3,000") are wrapped, on screen only, in
// the same hidden .money element, so they are neither shown nor announced. Data and calculations
// are untouched; inputs are not text nodes and are handled in CSS.
const AMOUNT_RE = /-?₪\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?₪|\d+(?:\.\d+)?\s?%/g;
const HAS_AMOUNT = /₪\s?\d|\d\s?₪|\d\s?%/;
export function maskAmounts(root) {
  if (!root || !isPrivate()) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (HAS_AMOUNT.test(n.data) && !n.parentElement?.closest('.money, .num, script, style, textarea, option, [data-no-mask]') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = []; let n;
  while ((n = walker.nextNode())) nodes.push(n);
  for (const node of nodes) {
    const frag = document.createDocumentFragment(); let last = 0; AMOUNT_RE.lastIndex = 0; let m;
    while ((m = AMOUNT_RE.exec(node.data))) {
      if (m.index > last) frag.append(node.data.slice(last, m.index));
      frag.append(h('span', { class: 'money' }, h('bdi', null, m[0])));
      last = m.index + m[0].length;
    }
    if (last < node.data.length) frag.append(node.data.slice(last));
    node.replaceWith(frag);
  }
  // Links that carry a merchant or search text in their address get a neutral name, so a screen
  // reader never falls back to reading the address.
  if (document.body.dataset.pvScope === 'content') for (const el of root.querySelectorAll?.('a[href*="?q="]') || []) el.setAttribute('aria-label', 'פריט מוסתר במצב פרטיות');
  // Progress bars carry their value for screen readers; in privacy mode they keep only their name.
  for (const el of root.querySelectorAll?.('[role=progressbar]') || []) { el.removeAttribute('aria-valuenow'); el.removeAttribute('aria-valuetext'); }
  if (root.getAttribute?.('role') === 'progressbar') { root.removeAttribute('aria-valuenow'); root.removeAttribute('aria-valuetext'); }
  // Element names given by attribute are not text nodes
  for (const el of root.querySelectorAll?.('[aria-label], [title]') || []) {
    for (const a of ['aria-label', 'title']) { const v = el.getAttribute(a); if (v && HAS_AMOUNT.test(v)) el.setAttribute(a, v.replace(AMOUNT_RE, 'ערך מוסתר')); }
  }
}
let maskObserver = null;
export function watchAmounts() {
  if (maskObserver || typeof MutationObserver === 'undefined') return;
  maskObserver = new MutationObserver((muts) => {
    if (!isPrivate()) return;
    for (const m of muts) for (const node of m.addedNodes) {
      if (node.nodeType === 1 && !node.closest('.money, .num')) maskAmounts(node);
      else if (node.nodeType === 3 && node.parentElement && !node.parentElement.closest('.money, .num')) maskAmounts(node.parentElement);
    }
  });
  maskObserver.observe(document.body, { childList: true, subtree: true, characterData: false });
}

// Botanical figure (v3). Decorative only: hidden from screen readers, never clickable, no text.
// Three layers so the motions stay independent: entry (.p30-fig), sway (.p30-sway), breathing (img).
// motion: 'enter' | 'peek' | 'success' | 'none' (entry only; the slow idle motion is in CSS per figure).
export function plant(name, { motion = 'none', className = '' } = {}) {
  return h('span', { class: `p30-fig ${className}`.trim(), 'data-plant': name, 'data-motion': motion === 'none' ? null : motion, 'aria-hidden': 'true' },
    h('span', { class: 'p30-sway' },
      h('img', { class: 'p30-plant', src: `assets/botanical/${name}.png`, alt: '', decoding: 'async', draggable: 'false' })));
}

// Date helpers. All calendar dates are 'YYYY-MM-DD' strings in the user's time zone.

export function todayISO(tz = 'Asia/Jerusalem', now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isoOfInstant(ts, tz = 'Asia/Jerusalem') {
  return todayISO(tz, new Date(ts));
}

function toUTC(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fromUTC(dt) {
  return dt.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// Clamp a day-of-month into a given month (e.g. day 31 in February -> 28/29)
export function dateInMonth(y, m, day) {
  const dd = Math.min(day, daysInMonth(y, m));
  return `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return dateInMonth(ny, nm, d);
}

export function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function dayOfWeek(iso) {
  return toUTC(iso).getUTCDay(); // 0 = Sunday
}

export function ym(iso) {
  return iso.slice(0, 7);
}

export function isValidISO(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function maxISO(a, b) { return a > b ? a : b; }
export function minISO(a, b) { return a < b ? a : b; }

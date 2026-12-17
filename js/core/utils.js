/**
 * Utilità generali: UUID, date locali italiane, calcoli calendario e sanitizzazione HTML.
 */

export function generateUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function nowISO() {
  return new Date().toISOString();
}

export function todayLocalISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidYMD(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function parseLocalDate(ymd) {
  if (!isValidYMD(ymd)) return new Date();
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(ymd, deltaDays) {
  const dt = parseLocalDate(ymd);
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + Number(deltaDays || 0));
  return todayLocalISO(next);
}

export function addMonths(ymd, deltaMonths) {
  const dt = parseLocalDate(ymd);
  const targetMonth = dt.getMonth() + Number(deltaMonths || 0);
  const firstOfTarget = new Date(dt.getFullYear(), targetMonth, 1);
  const maxDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(dt.getDate(), maxDay);
  return todayLocalISO(new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), clampedDay));
}

export function getStartOfWeek(ymd) {
  const dt = parseLocalDate(ymd);
  const day = dt.getDay(); // 0 = Dom, 1 = Lun
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return addDays(ymd, diffToMonday);
}

export function getMonthCalendarCells(year, monthIndex) {
  const firstDay = new Date(year, monthIndex, 1);
  const firstYMD = todayLocalISO(firstDay);
  const gridStartYMD = getStartOfWeek(firstYMD);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const cellYMD = addDays(gridStartYMD, i);
    const cellDate = parseLocalDate(cellYMD);
    cells.push({
      dateYMD: cellYMD,
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year
    });
  }
  return cells;
}

export function formatDateIT(ymd, style = 'medium') {
  if (!isValidYMD(ymd)) return '';
  const dt = parseLocalDate(ymd);
  if (style === 'full') {
    return new Intl.DateTimeFormat('it-IT', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(dt);
  }
  if (style === 'monthYear') {
    return new Intl.DateTimeFormat('it-IT', {
      month: 'long',
      year: 'numeric'
    }).format(dt);
  }
  if (style === 'weekdayShort') {
    return new Intl.DateTimeFormat('it-IT', {
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    }).format(dt);
  }
  return new Intl.DateTimeFormat('it-IT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(dt);
}

export function formatDateTimeIT(isoString) {
  if (!isoString) return 'Mai';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return 'Mai';
  return new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(dt);
}

export function computeEndTime(startTime, durationMin = 60) {
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) return '';
  const [hh, mm] = startTime.split(':').map(Number);
  const total = (hh * 60 + mm + Number(durationMin || 0)) % (24 * 60);
  const endH = String(Math.floor(total / 60)).padStart(2, '0');
  const endM = String(total % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

export function isValidHexColor(color) {
  return typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color);
}

export function escapeHTML(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getGreetingIT(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Buongiorno';
  if (h < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

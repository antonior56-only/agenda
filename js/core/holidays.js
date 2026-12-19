import { addDays, isValidYMD } from './utils.js';

/**
 * Festività nazionali italiane (100% offline, valide per qualsiasi anno)
 * + Santo Patrono locale personalizzabile dall'utente nelle opzioni.
 */

const LS_HOLIDAYS_PREFS_KEY = 'mdp_holidays_prefs_v1';

export const MONTHS_IT = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre'
];

export function getHolidayPrefs() {
  const defaults = {
    enabled: true,
    patronName: '',
    patronDay: 0,
    patronMonth: 0
  };
  try {
    const raw = localStorage.getItem(LS_HOLIDAYS_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed?.enabled !== false,
      patronName: String(parsed?.patronName || '').trim(),
      patronDay: Number(parsed?.patronDay || 0),
      patronMonth: Number(parsed?.patronMonth || 0)
    };
  } catch (_) {
    return defaults;
  }
}

export function saveHolidayPrefs(patch) {
  const cur = getHolidayPrefs();
  const next = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    patronName:
      patch.patronName !== undefined ? String(patch.patronName || '').trim().slice(0, 60) : cur.patronName,
    patronDay:
      patch.patronDay !== undefined ? Math.max(0, Math.min(31, Math.floor(Number(patch.patronDay) || 0))) : cur.patronDay,
    patronMonth:
      patch.patronMonth !== undefined
        ? Math.max(0, Math.min(12, Math.floor(Number(patch.patronMonth) || 0)))
        : cur.patronMonth
  };

  if (!next.patronName || next.patronDay < 1 || next.patronMonth < 1) {
    if (patch.patronName !== undefined || patch.patronDay !== undefined || patch.patronMonth !== undefined) {
      if (!next.patronName) {
        next.patronDay = 0;
        next.patronMonth = 0;
      }
    }
  }

  try {
    localStorage.setItem(LS_HOLIDAYS_PREFS_KEY, JSON.stringify(next));
  } catch (_) {}
  return next;
}

/**
 * Calcola la data della Domenica di Pasqua (YYYY-MM-DD) con algoritmo gregoriano di Meeus/Jones/Butcher.
 */
export function computeEasterSunday(year) {
  const y = Math.floor(Number(year));
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = Marzo, 4 = Aprile
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Restituisce una Map<YYYY-MM-DD, { name, isPatron }> delle festività per l'anno indicato.
 */
export function getItalianHolidaysMapForYear(year, prefsOverride = null) {
  const prefs = prefsOverride || getHolidayPrefs();
  const map = new Map();
  if (!prefs.enabled) return map;

  const y = Math.floor(Number(year));
  if (!Number.isFinite(y) || y < 1900 || y > 2200) return map;

  const fixed = [
    [`${y}-01-01`, 'Capodanno'],
    [`${y}-01-06`, 'Epifania'],
    [`${y}-04-25`, 'Festa della Liberazione'],
    [`${y}-05-01`, 'Festa dei Lavoratori'],
    [`${y}-06-02`, 'Festa della Repubblica'],
    [`${y}-08-15`, 'Ferragosto'],
    [`${y}-11-01`, 'Ognissanti'],
    [`${y}-12-08`, 'Immacolata Concezione'],
    [`${y}-12-25`, 'Natale'],
    [`${y}-12-26`, 'Santo Stefano']
  ];

  for (const [dateYMD, name] of fixed) {
    map.set(dateYMD, { name, isPatron: false });
  }

  const easterYMD = computeEasterSunday(y);
  const easterMondayYMD = addDays(easterYMD, 1);
  map.set(easterYMD, { name: 'Pasqua', isPatron: false });
  map.set(easterMondayYMD, { name: "Lunedì dell'Angelo (Pasquetta)", isPatron: false });

  // Santo Patrono locale facoltativo
  if (prefs.patronName && prefs.patronMonth >= 1 && prefs.patronMonth <= 12 && prefs.patronDay >= 1) {
    const maxDay = new Date(y, prefs.patronMonth, 0).getDate();
    const clampedDay = Math.min(prefs.patronDay, maxDay);
    const patronYMD = `${y}-${String(prefs.patronMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
    const existing = map.get(patronYMD);
    map.set(patronYMD, {
      name: existing ? `${existing.name} · ${prefs.patronName}` : `${prefs.patronName} (Patrono)`,
      isPatron: true
    });
  }

  return map;
}

/**
 * Restituisce una Map combinata per più anni (utile per le griglie mensili/settimanali a cavallo d'anno).
 */
export function getItalianHolidaysMapForYears(years, prefsOverride = null) {
  const combined = new Map();
  const uniqueYears = [...new Set(years.map((y) => Math.floor(Number(y))).filter(Number.isFinite))];
  for (const y of uniqueYears) {
    const sub = getItalianHolidaysMapForYear(y, prefsOverride);
    for (const [k, v] of sub.entries()) {
      combined.set(k, v);
    }
  }
  return combined;
}

export function getHolidayForDate(dateYMD, prefsOverride = null) {
  if (!isValidYMD(dateYMD)) return null;
  const year = Number(dateYMD.slice(0, 4));
  return getItalianHolidaysMapForYear(year, prefsOverride).get(dateYMD) || null;
}

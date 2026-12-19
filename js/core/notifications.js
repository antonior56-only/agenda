import { normalizeRecurrenceInterval } from './recurrence.js';
import { addDays, computeEndTime, todayLocalISO } from './utils.js';
import { showToast } from '../components/toast.js';

/**
 * Gestione promemoria locali (in-app + Web Notifications) ed esportazione sveglia/calendario (.ics).
 */

export const REMINDER_OPTIONS = [
  { value: 0, label: 'Nessun avviso' },
  { value: 15, label: '15 minuti prima' },
  { value: 30, label: '30 minuti prima' },
  { value: 60, label: '1 ora prima' },
  { value: 1440, label: '1 giorno prima' }
];

const SESSION_NOTIFIED_KEY = 'mdp_notified_reminders_v3';
const GCAL_FREQ_MAP = {
  daily: 'DAILY',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY'
};
let watcherInterval = null;

function escapeICS(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function toICSLocalDateTime(dateYMD, timeHHMM) {
  const cleanDate = String(dateYMD || todayLocalISO()).replace(/-/g, '');
  const cleanTime = String(timeHHMM || '09:00').replace(/:/g, '') + '00';
  return `${cleanDate}T${cleanTime}`;
}

export function buildICSForEvent(ev) {
  const startHHMM = /^\d{2}:\d{2}$/.test(ev.startTime || '') ? ev.startTime : '09:00';
  const [sh, sm] = startHHMM.split(':').map(Number);
  const durMin = Math.max(5, Number(ev.durationMin || 60));
  const totalEndMin = sh * 60 + sm + durMin;
  const daysCrossed = Math.floor(totalEndMin / 1440);
  const endDateYMD = daysCrossed > 0 ? addDays(ev.date, daysCrossed) : ev.date;

  const dtStart = toICSLocalDateTime(ev.date, startHHMM);
  const endHHMM = computeEndTime(startHHMM, durMin);
  const dtEnd = toICSLocalDateTime(endDateYMD, endHHMM);
  const alarmMinutes = Number(ev.reminderMin) > 0 ? Number(ev.reminderMin) : 15;
  const uid = `${ev.masterId || ev.id}-${ev.date}@mydigitalplanner.local`;

  const freq = GCAL_FREQ_MAP[ev?.recurrence];
  let rruleLine = null;
  if (freq) {
    const interval = normalizeRecurrenceInterval(ev?.recurrenceInterval);
    rruleLine = `RRULE:FREQ=${freq}`;
    if (interval > 1) rruleLine += `;INTERVAL=${interval}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(ev?.recurrenceUntil || '')) {
      rruleLine += `;UNTIL=${ev.recurrenceUntil.replace(/-/g, '')}T235959Z`;
    }
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//My Digital Planner//IT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toICSLocalDateTime(todayLocalISO(), '08:00')}Z`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    rruleLine,
    `SUMMARY:${escapeICS(ev.title)}`,
    ev.location ? `LOCATION:${escapeICS(ev.location)}` : null,
    ev.description ? `DESCRIPTION:${escapeICS(ev.description)}` : null,
    'BEGIN:VALARM',
    `TRIGGER:-PT${alarmMinutes}M`,
    'ACTION:DISPLAY',
    `DESCRIPTION:Promemoria: ${escapeICS(ev.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean);

  return lines.join('\r\n');
}

export function downloadEventICS(ev) {
  const icsContent = buildICSForEvent(ev);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = String(ev.title || 'appuntamento')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  a.href = url;
  a.download = `${slug || 'promemoria'}-${ev.date}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Costruisce il link diretto precompilato per salvare un singolo evento su Google Calendar
 * (apre direttamente l'app Google Calendar su Android/iPhone o il browser su PC).
 */
export function buildGoogleCalendarUrl(ev) {
  const dateYMD = /^\d{4}-\d{2}-\d{2}$/.test(ev?.date || '') ? ev.date : todayLocalISO();
  const startHHMM = /^\d{2}:\d{2}$/.test(ev?.startTime || '') ? ev.startTime : '09:00';
  const [sh, sm] = startHHMM.split(':').map(Number);
  const durMin = Math.max(5, Number(ev?.durationMin || 60));
  const totalEndMin = sh * 60 + sm + durMin;
  const daysCrossed = Math.floor(totalEndMin / 1440);
  const endDateYMD = daysCrossed > 0 ? addDays(dateYMD, daysCrossed) : dateYMD;

  const dtStart = toICSLocalDateTime(dateYMD, startHHMM);
  const endHHMM = computeEndTime(startHHMM, durMin);
  const dtEnd = toICSLocalDateTime(endDateYMD, endHHMM);

  let tz = 'Europe/Rome';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome';
  } catch (_) {}

  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', String(ev?.title || 'Appuntamento').trim());
  params.set('dates', `${dtStart}/${dtEnd}`);
  params.set('ctz', tz);

  if (ev?.location && String(ev.location).trim()) {
    params.set('location', String(ev.location).trim());
  }
  if (ev?.description && String(ev.description).trim()) {
    params.set('details', String(ev.description).trim());
  }

  const freq = GCAL_FREQ_MAP[ev?.recurrence];
  if (freq) {
    const interval = normalizeRecurrenceInterval(ev?.recurrenceInterval);
    let rrule = `RRULE:FREQ=${freq}`;
    if (interval > 1) rrule += `;INTERVAL=${interval}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(ev?.recurrenceUntil || '')) {
      rrule += `;UNTIL=${ev.recurrenceUntil.replace(/-/g, '')}T235959Z`;
    }
    params.set('recur', rrule);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function openEventInGoogleCalendar(ev) {
  const url = buildGoogleCalendarUrl(ev);
  window.open(url, '_blank', 'noopener,noreferrer');
  return url;
}

function unescapeICS(text) {
  return String(text || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseICSDateValue(rawVal) {
  const val = String(rawVal || '').trim();
  const dtMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (dtMatch) {
    const [, y, m, d, hh, mm, ss = '00', isUtc] = dtMatch;
    if (isUtc) {
      const localDt = new Date(Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss));
      const ly = localDt.getFullYear();
      const lm = String(localDt.getMonth() + 1).padStart(2, '0');
      const ld = String(localDt.getDate()).padStart(2, '0');
      const lhh = String(localDt.getHours()).padStart(2, '0');
      const lmm = String(localDt.getMinutes()).padStart(2, '0');
      return {
        date: `${ly}-${lm}-${ld}`,
        time: `${lhh}:${lmm}`,
        epochMs: localDt.getTime()
      };
    }
    const localDt = new Date(+y, +m - 1, +d, +hh, +mm, +ss);
    return {
      date: `${y}-${m}-${d}`,
      time: `${hh}:${mm}`,
      epochMs: localDt.getTime()
    };
  }

  const dateOnly = val.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return {
      date: `${y}-${m}-${d}`,
      time: '09:00',
      epochMs: new Date(+y, +m - 1, +d, 9, 0, 0).getTime()
    };
  }

  return null;
}

const ICS_FREQ_REVERSE = {
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly'
};

/**
 * Estrae gli appuntamenti (VEVENT) da un file calendario standard .ics.
 */
export function parseICSContent(icsText) {
  const unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let current = null;
  let inAlarm = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line === 'BEGIN:VEVENT') {
      current = {};
      inAlarm = false;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.title && current.start) {
        let durationMin = 60;
        if (current.end && current.end.epochMs > current.start.epochMs) {
          durationMin = Math.max(
            5,
            Math.min(1440, Math.round((current.end.epochMs - current.start.epochMs) / 60000))
          );
        }
        events.push({
          title: current.title.slice(0, 140),
          date: current.start.date,
          startTime: current.start.time,
          durationMin,
          location: (current.location || '').slice(0, 140),
          description: current.description || '',
          recurrence: current.recurrence || 'none',
          recurrenceInterval: normalizeRecurrenceInterval(current.recurrenceInterval),
          recurrenceUntil: current.recurrenceUntil || ''
        });
      }
      current = null;
      inAlarm = false;
      continue;
    }

    if (!current) continue;
    if (line === 'BEGIN:VALARM') {
      inAlarm = true;
      continue;
    }
    if (line === 'END:VALARM') {
      inAlarm = false;
      continue;
    }
    if (inAlarm) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const propKey = line.slice(0, colonIdx).split(';')[0].toUpperCase();
    const propVal = line.slice(colonIdx + 1);

    if (propKey === 'SUMMARY') {
      current.title = unescapeICS(propVal);
    } else if (propKey === 'DTSTART') {
      current.start = parseICSDateValue(propVal);
    } else if (propKey === 'DTEND') {
      current.end = parseICSDateValue(propVal);
    } else if (propKey === 'LOCATION') {
      current.location = unescapeICS(propVal);
    } else if (propKey === 'DESCRIPTION') {
      current.description = unescapeICS(propVal);
    } else if (propKey === 'RRULE') {
      const freqM = propVal.match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/i);
      if (freqM) {
        current.recurrence = ICS_FREQ_REVERSE[freqM[1].toUpperCase()] || 'none';
      }
      const intervalM = propVal.match(/INTERVAL=(\d+)/i);
      if (intervalM) {
        current.recurrenceInterval = normalizeRecurrenceInterval(intervalM[1]);
      }
      const untilM = propVal.match(/UNTIL=(\d{4})(\d{2})(\d{2})/i);
      if (untilM) {
        current.recurrenceUntil = `${untilM[1]}-${untilM[2]}-${untilM[3]}`;
      }
    }
  }

  return events;
}

export function getNotificationSupportInfo() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported' };
  }
  return { supported: true, permission: Notification.permission };
}

export async function requestNotificationPermission() {
  const info = getNotificationSupportInfo();
  if (!info.supported) return 'unsupported';
  if (info.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch (_) {
    return info.permission;
  }
}

function getNotifiedSet() {
  try {
    const raw = sessionStorage.getItem(SESSION_NOTIFIED_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch (_) {
    return new Set();
  }
}

function saveNotifiedSet(set) {
  try {
    sessionStorage.setItem(SESSION_NOTIFIED_KEY, JSON.stringify([...set]));
  } catch (_) {}
}

/**
 * Controlla se ci sono appuntamenti con promemoria in scadenza rispetto all'ora corrente.
 */
export function evaluateDueEventReminders(events, now = new Date()) {
  const nowMs = now.getTime();
  const due = [];

  for (const ev of events) {
    if (ev.isCompleted) continue;
    const remMin = Number(ev.reminderMin || 0);
    if (remMin <= 0) continue;

    const [y, m, d] = String(ev.date || '').split('-').map(Number);
    const [hh, mm] = String(ev.startTime || '09:00').split(':').map(Number);
    if (!y || !m || !d) continue;

    const eventStartMs = new Date(y, m - 1, d, hh || 0, mm || 0, 0).getTime();
    const triggerMs = eventStartMs - remMin * 60 * 1000;

    // Finestra valida: dal momento di trigger fino a 15 minuti dopo l'inizio dell'evento
    if (nowMs >= triggerMs && nowMs <= eventStartMs + 15 * 60 * 1000) {
      const key = `${ev.masterId || ev.id}:${ev.date}:${ev.startTime}:${remMin}`;
      due.push({ key, event: ev, minutesLeft: Math.round((eventStartMs - nowMs) / 60000) });
    }
  }

  return due;
}

export function startReminderWatcher(loadUpcomingEventsFn) {
  if (watcherInterval) clearInterval(watcherInterval);

  const check = async () => {
    try {
      const events = await loadUpcomingEventsFn();
      const dueList = evaluateDueEventReminders(events, new Date());
      if (dueList.length === 0) return;

      const notified = getNotifiedSet();
      let changed = false;

      for (const item of dueList) {
        if (notified.has(item.key)) continue;
        notified.add(item.key);
        changed = true;

        const whenText =
          item.minutesLeft > 0
            ? `tra ${item.minutesLeft} min (${item.event.startTime})`
            : `alle ${item.event.startTime}`;
        const msg = `⏰ Promemoria: "${item.event.title}" ${whenText}`;

        showToast(msg, 'warning', 6500);

        if (getNotificationSupportInfo().permission === 'granted') {
          try {
            new Notification('Promemoria · My Digital Planner', {
              body: `${item.event.title} — ${whenText}${item.event.location ? ` (${item.event.location})` : ''}`,
              icon: './assets/icons/icon.svg'
            });
          } catch (_) {}
        }
      }

      if (changed) saveNotifiedSet(notified);
    } catch (_) {}
  };

  setTimeout(check, 2500);
  watcherInterval = setInterval(check, 45000);
  return () => clearInterval(watcherInterval);
}

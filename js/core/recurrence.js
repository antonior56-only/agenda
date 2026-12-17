import { addDays, addMonths, isValidYMD, parseLocalDate, todayLocalISO } from './utils.js';

export const RECURRENCE_LABELS = {
  none: 'Nessuna',
  daily: 'Ogni giorno',
  weekly: 'Ogni settimana',
  monthly: 'Ogni mese',
  yearly: 'Ogni anno'
};

export function isRecurringRule(rule) {
  return ['daily', 'weekly', 'monthly', 'yearly'].includes(rule);
}

export function advanceDateByRecurrence(ymd, rule, steps = 1) {
  if (!isValidYMD(ymd)) return ymd;
  const n = Number(steps || 1);
  switch (rule) {
    case 'daily':
      return addDays(ymd, n);
    case 'weekly':
      return addDays(ymd, n * 7);
    case 'monthly':
      return addMonths(ymd, n);
    case 'yearly':
      return addMonths(ymd, n * 12);
    default:
      return ymd;
  }
}

function estimateStartingStep(originYMD, rangeStartYMD, rule) {
  if (rangeStartYMD <= originYMD) return 0;

  if (rule === 'daily' || rule === 'weekly') {
    const stepDays = rule === 'weekly' ? 7 : 1;
    const diffMs = parseLocalDate(rangeStartYMD).getTime() - parseLocalDate(originYMD).getTime();
    const approxDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    return Math.max(0, Math.floor(approxDays / stepDays) - 1);
  }

  if (rule === 'monthly' || rule === 'yearly') {
    const stepMonths = rule === 'yearly' ? 12 : 1;
    const [oy, om] = originYMD.split('-').map(Number);
    const [sy, sm] = rangeStartYMD.split('-').map(Number);
    const monthsDiff = (sy - oy) * 12 + (sm - om);
    return monthsDiff > 0 ? Math.max(0, Math.floor(monthsDiff / stepMonths) - 1) : 0;
  }

  return 0;
}

/**
 * Espande gli appuntamenti o movimenti ricorrenti nella finestra [startDate, endDate]
 * calcolando ogni occorrenza dalla data originale (nessuna deriva dal giorno 31 dopo febbraio).
 */
export function expandEventsForRange(rawEvents, startDate, endDate, maxOccurrencesPerWindow = 420) {
  const expanded = [];
  const hasRange = isValidYMD(startDate) && isValidYMD(endDate);

  for (const ev of rawEvents) {
    if (!isRecurringRule(ev.recurrence) || !hasRange || !isValidYMD(ev.date)) {
      if (!hasRange || (ev.date >= startDate && ev.date <= endDate)) {
        expanded.push({
          ...ev,
          masterId: ev.id,
          occurrenceDate: ev.date,
          isRecurring: isRecurringRule(ev.recurrence)
        });
      }
      continue;
    }

    const hardStop =
      ev.recurrenceUntil && isValidYMD(ev.recurrenceUntil) && ev.recurrenceUntil < endDate
        ? ev.recurrenceUntil
        : endDate;

    if (ev.date > hardStop) continue;

    const completedSet = new Set(
      Array.isArray(ev.completedOccurrences) ? ev.completedOccurrences : []
    );

    let stepIdx = estimateStartingStep(ev.date, startDate, ev.recurrence);
    let emitted = 0;
    let safety = 0;

    while (emitted < maxOccurrencesPerWindow && safety < maxOccurrencesPerWindow + 10) {
      const occDate =
        stepIdx === 0 ? ev.date : advanceDateByRecurrence(ev.date, ev.recurrence, stepIdx);
      if (occDate > hardStop) break;

      if (occDate >= startDate) {
        expanded.push({
          ...ev,
          masterId: ev.id,
          date: occDate,
          occurrenceDate: occDate,
          isRecurring: true,
          isCompleted: completedSet.has(occDate)
        });
        emitted++;
      }

      stepIdx++;
      safety++;
    }
  }

  return expanded.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
  });
}

/**
 * Calcola la prossima scadenza di un'attività ricorrente appena completata.
 */
export function computeNextTaskDueDate(currentDueDate, recurrenceRule, todayYMD = todayLocalISO()) {
  if (!isRecurringRule(recurrenceRule)) return '';
  const base = isValidYMD(currentDueDate) ? currentDueDate : todayYMD;
  let stepIdx = 1;
  let next = advanceDateByRecurrence(base, recurrenceRule, stepIdx);
  while (next <= todayYMD && stepIdx < 500) {
    stepIdx++;
    next = advanceDateByRecurrence(base, recurrenceRule, stepIdx);
  }
  return next;
}

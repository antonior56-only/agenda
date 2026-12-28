import { addDays, parseLocalDate, todayLocalISO } from './utils.js';
import { parseShoppingQuickInput } from '../services/plannerService.js';

/**
 * Motore locale (offline, zero costi) di comprensione del linguaggio naturale in italiano.
 * Trasforma frasi informali in bozze strutturate (Appuntamento/Scadenza/Compleanno, Spesa, Lista Spesa, Attività)
 * da confermare sempre prima del salvataggio.
 */

const IT_NUMBERS = {
  un: 1,
  uno: 1,
  una: 1,
  due: 2,
  tre: 3,
  quattro: 4,
  cinque: 5,
  sei: 6,
  sette: 7,
  otto: 8,
  nove: 9,
  dieci: 10,
  undici: 11,
  dodici: 12,
  tredici: 13,
  quattordici: 14,
  quindici: 15,
  venti: 20,
  trenta: 30
};

const WEEKDAYS_IT = {
  domenica: 0,
  lunedi: 1,
  'lunedì': 1,
  martedi: 2,
  'martedì': 2,
  mercoledi: 3,
  'mercoledì': 3,
  giovedi: 4,
  'giovedì': 4,
  venerdi: 5,
  'venerdì': 5,
  sabato: 6
};

const MONTHS_IT = {
  gennaio: 1,
  febbraio: 2,
  marzo: 3,
  aprile: 4,
  maggio: 5,
  giugno: 6,
  luglio: 7,
  agosto: 8,
  settembre: 9,
  ottobre: 10,
  novembre: 11,
  dicembre: 12
};

const EXPENSE_CATEGORY_KEYWORDS = [
  { category: 'Alimentari', words: ['supermercato', 'spesa', 'alimentari', 'pane', 'latte', 'frutta', 'verdura', 'macelleria', 'pescheria', 'conad', 'coop', 'esselunga', 'lidl', 'eurospin', 'carrefour', 'bar', 'colazione'] },
  { category: 'Automobile', words: ['benzina', 'gasolio', 'diesel', 'carburante', 'auto', 'macchina', 'bollo', 'meccanico', 'gommista', 'parcheggio', 'autostrada', 'pedaggio', 'assicurazione auto', 'tagliando', 'revisione'] },
  { category: 'Salute', words: ['farmacia', 'medicina', 'farmaco', 'visita', 'medico', 'dottore', 'dentista', 'oculista', 'analisi', 'ospedale', 'ticket', 'fisioterapia'] },
  { category: 'Utenze', words: ['bolletta', 'luce', 'gas', 'acqua', 'elettricità', 'enel', 'eni', 'internet', 'fibra', 'telefono', 'cellulare', 'tari', 'condominio'] },
  { category: 'Casa', words: ['affitto', 'mutuo', 'casa', 'mobili', 'ikea', 'ferramenta', 'idraulico', 'elettricista', 'detersivi', 'pulizie', 'giardino'] },
  { category: 'Trasporti', words: ['treno', 'biglietto', 'autobus', 'bus', 'metro', 'taxi', 'uber', 'aereo', 'volo', 'traghetto', 'abbonamento'] },
  { category: 'Tempo libero', words: ['ristorante', 'pizzeria', 'pizza', 'cena', 'pranzo', 'cinema', 'teatro', 'concerto', 'palestra', 'sport', 'libri', 'libro', 'viaggio', 'hotel', 'vacanza', 'regalo'] }
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function nextWeekdayDate(todayYMD, targetDayIndex) {
  const dt = parseLocalDate(todayYMD);
  const currentDay = dt.getDay();
  let diff = (targetDayIndex - currentDay + 7) % 7;
  if (diff === 0) diff = 7;
  return addDays(todayYMD, diff);
}

function extractTimeIT(text) {
  let matched = null;
  let cleaned = text;

  // "alle 9 e mezza" / "ore 10 e un quarto"
  const halfRe = /\b(?:alle|ore)\s+(\d{1,2})\s+e\s+(mezza|mezzo|un quarto)\b/i;
  const mHalf = cleaned.match(halfRe);
  if (mHalf) {
    const h = Number(mHalf[1]);
    if (h >= 0 && h <= 23) {
      const m = mHalf[2].toLowerCase().includes('quarto') ? 15 : 30;
      matched = `${pad2(h)}:${pad2(m)}`;
      cleaned = cleaned.replace(mHalf[0], ' ');
      return { time: matched, cleaned };
    }
  }

  // "alle 10:30" / "alle 10.30" / "alle 10" / "ore 9"
  const stdRe = /\b(?:alle|ore)\s+(\d{1,2})(?:[:.](\d{2}))?\b/i;
  const mStd = cleaned.match(stdRe);
  if (mStd) {
    const h = Number(mStd[1]);
    const m = mStd[2] !== undefined ? Number(mStd[2]) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      matched = `${pad2(h)}:${pad2(m)}`;
      cleaned = cleaned.replace(mStd[0], ' ');
      return { time: matched, cleaned };
    }
  }

  return { time: '', cleaned };
}

function extractDateIT(text, todayYMD) {
  let date = '';
  let originYear = null;
  let cleaned = text;

  // 1) "fra/tra N giorni/settimane"
  const relRe =
    /\b(?:fra|tra)\s+(\d+|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|quindici|venti|trenta)\s+(giorno|giorni|settimana|settimane)\b/i;
  const mRel = cleaned.match(relRe);
  if (mRel) {
    const rawNum = mRel[1].toLowerCase();
    const qty = IT_NUMBERS[rawNum] ?? Number(rawNum);
    const mult = mRel[2].toLowerCase().startsWith('settiman') ? 7 : 1;
    if (!Number.isNaN(qty) && qty > 0) {
      date = addDays(todayYMD, qty * mult);
      cleaned = cleaned.replace(mRel[0], ' ');
      return { date, originYear, cleaned };
    }
  }

  // 2) "dopodomani", "domani", "oggi", "ieri"
  if (/\bdopodomani\b/i.test(cleaned)) {
    date = addDays(todayYMD, 2);
    cleaned = cleaned.replace(/\bdopodomani\b/i, ' ');
    return { date, originYear, cleaned };
  }
  if (/\bdomani\b/i.test(cleaned)) {
    date = addDays(todayYMD, 1);
    cleaned = cleaned.replace(/\bdomani\b/i, ' ');
    return { date, originYear, cleaned };
  }
  if (/\bieri\b/i.test(cleaned)) {
    date = addDays(todayYMD, -1);
    cleaned = cleaned.replace(/\bieri\b/i, ' ');
    return { date, originYear, cleaned };
  }
  if (/\boggi\b/i.test(cleaned)) {
    date = todayYMD;
    cleaned = cleaned.replace(/\boggi\b/i, ' ');
    return { date, originYear, cleaned };
  }

  // 3) Data esplicita "15/05/2026" o "15-05"
  const slashRe = /\b(?:il\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/i;
  const mSlash = cleaned.match(slashRe);
  if (mSlash) {
    const day = Number(mSlash[1]);
    const month = Number(mSlash[2]);
    let year = Number(todayYMD.slice(0, 4));
    if (mSlash[3]) {
      const yNum = Number(mSlash[3]);
      year = yNum < 100 ? 2000 + yNum : yNum;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (year < Number(todayYMD.slice(0, 4)) - 1) {
        originYear = year;
        year = Number(todayYMD.slice(0, 4));
      }
      date = `${year}-${pad2(month)}-${pad2(day)}`;
      cleaned = cleaned.replace(mSlash[0], ' ');
      return { date, originYear, cleaned };
    }
  }

  // 4) "15 maggio" o "15 maggio 1988"
  const monthNames = Object.keys(MONTHS_IT).join('|');
  const namedDateRe = new RegExp(`\\b(?:il\\s+)?(\\d{1,2})\\s+(${monthNames})(?:\\s+(\\d{4}))?\\b`, 'i');
  const mNamed = cleaned.match(namedDateRe);
  if (mNamed) {
    const day = Number(mNamed[1]);
    const month = MONTHS_IT[mNamed[2].toLowerCase()];
    const curYear = Number(todayYMD.slice(0, 4));
    let year = mNamed[3] ? Number(mNamed[3]) : curYear;
    if (year < curYear - 1) {
      originYear = year;
      year = curYear;
    }
    if (day >= 1 && day <= 31 && month) {
      date = `${year}-${pad2(month)}-${pad2(day)}`;
      cleaned = cleaned.replace(mNamed[0], ' ');
      return { date, originYear, cleaned };
    }
  }

  // 5) Giorno della settimana: "venerdì", "lunedì prossimo"
  const wdNames = Object.keys(WEEKDAYS_IT).join('|');
  const wdRe = new RegExp(`\\b(?:(?:il|di)\\s+)?(?:prossim[oa]\\s+)?(${wdNames})(?:\\s+prossim[oa])?\\b`, 'i');
  const mWd = cleaned.match(wdRe);
  if (mWd) {
    const wdIdx = WEEKDAYS_IT[mWd[1].toLowerCase()];
    if (wdIdx !== undefined) {
      date = nextWeekdayDate(todayYMD, wdIdx);
      cleaned = cleaned.replace(mWd[0], ' ');
      return { date, originYear, cleaned };
    }
  }

  return { date, originYear, cleaned };
}

function guessExpenseCategoryName(text) {
  const lower = String(text || '').toLowerCase();
  for (const entry of EXPENSE_CATEGORY_KEYWORDS) {
    if (entry.words.some((w) => lower.includes(w))) {
      return entry.category;
    }
  }
  return 'Altro';
}

function cleanTitleText(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:di|a|per|che|ho|un|una|uno|il|lo|la)\s+/i, '')
    .replace(/\s+(?:alle|ore|il|di)$/i, '')
    .trim();
}

function capitalizeFirst(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Analizza una frase in italiano e restituisce una proposta strutturata.
 * @returns {{ intent: 'shopping'|'transaction'|'event'|'task', confidence: 'high'|'medium'|'low', warnings: string[], data: object }}
 */
export function parseNaturalInput(rawText, { todayYMD = todayLocalISO() } = {}) {
  const original = String(rawText || '').trim();
  if (!original) {
    return {
      intent: 'task',
      confidence: 'low',
      warnings: ['Scrivi o detta una richiesta per iniziare.'],
      data: { title: '' }
    };
  }

  const lower = original.toLowerCase();

  // 1) LISTA DELLA SPESA
  const shoppingCueRe =
    /^(?:compra|comprare|prendi|prendere|aggiungi\s+(?:alla|nella|in)\s+lista|metti\s+(?:in|nella)\s+lista|lista(?:\s+della)?\s+spesa|servono|serve\s+comprare)\b/i;
  const hasEuroAmount =
    /\b\d+(?:[.,]\d{1,2})?\s*(?:€|euro|eur)\b/i.test(original) ||
    /(?:€|euro)\s*\d+(?:[.,]\d{1,2})?/i.test(original);

  if (shoppingCueRe.test(original) && !hasEuroAmount) {
    const items = parseShoppingQuickInput(original);
    return {
      intent: 'shopping',
      confidence: items.length > 0 ? 'high' : 'low',
      warnings: items.length === 0 ? ['Nessun prodotto riconosciuto: controlla l’elenco.'] : [],
      data: { items }
    };
  }

  // 2) SPESA / ENTRATA FINANZIARIA
  const moneyVerbRe =
    /\b(?:ho\s+speso|speso|spesi|spesa\s+di|pagato|pagata|pagati|costo|costato|ricevuto|incassato|guadagnato|stipendio|entrata)\b/i;
  const amountRe =
    /(?:(\d+(?:[.,]\d{1,2})?)\s*(?:€|euro|eur)\b|(?:€|euro)\s*(\d+(?:[.,]\d{1,2})?))/i;
  const mAmount = original.match(amountRe);

  if (mAmount || (moneyVerbRe.test(lower) && /\b\d+(?:[.,]\d{1,2})?\b/.test(original))) {
    let rawNum = mAmount ? mAmount[1] || mAmount[2] : (original.match(/\b(\d+(?:[.,]\d{1,2})?)\b/) || [])[1];
    const numVal = Number(String(rawNum || '').replace(',', '.'));
    const amountCents = !Number.isNaN(numVal) && numVal > 0 ? Math.round(numVal * 100) : 0;
    const isIncome = /\b(?:ricevuto|incassato|guadagnato|stipendio|entrata|rimborso)\b/i.test(lower);

    const { date, cleaned: afterDate } = extractDateIT(original, todayYMD);
    let desc = afterDate
      .replace(amountRe, ' ')
      .replace(/\b(?:ho\s+speso|speso|spesi|pagato|pagata|pagati|ricevuto|incassato|guadagnato|per|al|alla|allo|in|dal|dalla|di)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!desc) {
      desc = isIncome ? 'Entrata' : 'Spesa';
    } else {
      desc = capitalizeFirst(desc);
    }

    const warnings = [];
    if (amountCents <= 0) {
      warnings.push('Importo non riconosciuto: inseriscilo manualmente prima di salvare.');
    }

    return {
      intent: 'transaction',
      confidence: amountCents > 0 ? 'high' : 'medium',
      warnings,
      data: {
        type: isIncome ? 'income' : 'expense',
        amountCents,
        date: date || todayYMD,
        description: desc,
        suggestedCategoryName: guessExpenseCategoryName(original),
        person: ''
      }
    };
  }

  // 3) APPUNTAMENTO, PROMEMORIA, SCADENZA, COMPLEANNO, ANNIVERSARIO
  const { time, cleaned: afterTime } = extractTimeIT(original);
  const { date, originYear, cleaned: afterDate } = extractDateIT(afterTime, todayYMD);

  const isBirthday = /\b(?:compleanno|compie\s+gli\s+anni)\b/i.test(lower);
  const isAnniversary = /\banniversario\b/i.test(lower);
  const isDeadline = /\b(?:scade|scadenza|pagare|bollo|assicurazione|bolletta|rinnovo|rinnovare|tassa|rata|tasse)\b/i.test(lower);
  const isReminderVerb = /^(?:ricordami|ricorda|promemoria|avvisami)\b/i.test(original);

  if (date || time || isBirthday || isAnniversary || isDeadline || isReminderVerb) {
    let eventKind = 'appointment';
    if (isBirthday) eventKind = 'birthday';
    else if (isAnniversary) eventKind = 'anniversary';
    else if (isDeadline) eventKind = 'deadline';

    let title = afterDate
      .replace(/^(?:ricordami|ricorda|promemoria|avvisami)\s*(?:di\s+)?/i, '')
      .replace(/^(?:ho\s+(?:un|una|uno)\s+)/i, '')
      .trim();
    title = capitalizeFirst(cleanTitleText(title) || original);

    const warnings = [];
    if (!date) {
      warnings.push('Data non specificata: imposta la data prima di confermare.');
    }
    if (!time && eventKind === 'appointment') {
      warnings.push('Orario non specificato: verrà usato 09:00 se non lo modifichi.');
    }

    return {
      intent: 'event',
      confidence: date ? 'high' : 'medium',
      warnings,
      data: {
        title,
        date: date || todayYMD,
        startTime: time || '09:00',
        missingTime: !time,
        durationMin: eventKind === 'appointment' ? 60 : 30,
        eventKind,
        originYear,
        recurrence: isBirthday || isAnniversary ? 'yearly' : 'none',
        reminderMin: isBirthday || isAnniversary || isDeadline ? 1440 : 30
      }
    };
  }

  // 4) FALLBACK: ATTIVITÀ TO-DO
  const taskTitle = capitalizeFirst(
    original.replace(/^(?:attivit[àa]|da\s+fare|todo|to-do)\s*:?\s*/i, '').trim()
  );
  return {
    intent: 'task',
    confidence: 'medium',
    warnings: ['Nessuna data o importo rilevato: proposto come Attività To-Do (puoi cambiare tipo).'],
    data: {
      title: taskTitle,
      dueDate: '',
      priority: 'medium',
      horizon: 'daily'
    }
  };
}

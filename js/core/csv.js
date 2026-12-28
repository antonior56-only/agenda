import { isValidYMD } from './utils.js';

/**
 * Gestione importi monetari in centesimi interi (anti-errore floating point)
 * ed Esportazione / Importazione CSV per le Finanze Personali.
 */

export function eurosToCents(raw) {
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return NaN;
    return Math.round(raw * 100);
  }
  let s = String(raw ?? '')
    .trim()
    .replace(/[€\s]/g, '');
  if (!s) return NaN;

  // Gestisce formato italiano "1.250,50" e formato standard "1250.50" o "12,50"
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }

  const num = Number(s);
  if (Number.isNaN(num)) return NaN;
  return Math.round(num * 100);
}

export function centsToInputEuros(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

export function formatCurrencyIT(cents) {
  const val = Number(cents || 0) / 100;
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR'
  }).format(val);
}

function escapeCSVCell(value, delimiter = ';') {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (str.includes('"') || str.includes(delimiter) || str.includes(',') || str.includes(';')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function transactionsToCSV(transactions, categoriesMap = new Map(), tripsMap = new Map()) {
  const header = ['Data', 'Tipo', 'ImportoEUR', 'Categoria', 'Descrizione', 'Persona', 'Ricorrenza', 'Viaggio'];
  const lines = [header.join(';')];

  for (const tx of transactions) {
    const tipo = tx.type === 'income' ? 'Entrata' : 'Uscita';
    const importo = (Number(tx.amountCents || 0) / 100).toFixed(2).replace('.', ',');
    const catName = categoriesMap.get(tx.categoryId)?.name || 'Personale';
    const tripName = tx.tripId ? tripsMap.get(tx.tripId)?.title || '' : '';
    const rec = tx.recurrence && tx.recurrence !== 'none' ? tx.recurrence : '';

    lines.push(
      [
        escapeCSVCell(tx.date),
        escapeCSVCell(tipo),
        escapeCSVCell(importo),
        escapeCSVCell(catName),
        escapeCSVCell(tx.description || ''),
        escapeCSVCell(tx.person || ''),
        escapeCSVCell(rec),
        escapeCSVCell(tripName)
      ].join(';')
    );
  }

  // BOM UTF-8 per compatibilità immediata con Excel su Windows
  return '\uFEFF' + lines.join('\r\n');
}

function splitCSVLine(line, delimiter) {
  const cells = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function normalizeCSVDate(raw) {
  const s = String(raw || '').trim();
  if (isValidYMD(s)) return s;
  // Supporta DD/MM/YYYY o DD-MM-YYYY
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const ymd = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (isValidYMD(ymd)) return ymd;
  }
  return '';
}

export function parseTransactionsCSV(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { rows: [], errors: ['Il file CSV è vuoto.'] };
  }

  const rawLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length < 2) {
    return { rows: [], errors: ['Il file CSV non contiene righe di dati oltre all’intestazione.'] };
  }

  const firstLine = rawLines[0];
  const delimiter =
    (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';

  const headers = splitCSVLine(firstLine, delimiter).map((h) => h.toLowerCase());
  const idxDate = headers.findIndex((h) => h.includes('data') || h.includes('date'));
  const idxType = headers.findIndex((h) => h.includes('tipo') || h.includes('type'));
  const idxAmount = headers.findIndex((h) => h.includes('importo') || h.includes('amount') || h.includes('euro'));
  const idxCat = headers.findIndex((h) => h.includes('categ'));
  const idxDesc = headers.findIndex((h) => h.includes('descr') || h.includes('note'));
  const idxPerson = headers.findIndex((h) => h.includes('person') || h === 'chi');
  const idxRec = headers.findIndex((h) => h.includes('ricorr'));

  if (idxDate === -1 || idxAmount === -1) {
    return {
      rows: [],
      errors: ['Intestazioni CSV mancanti: servono almeno le colonne "Data" e "ImportoEUR".']
    };
  }

  const rows = [];
  const errors = [];

  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitCSVLine(rawLines[i], delimiter);
    const date = normalizeCSVDate(cols[idxDate]);
    if (!date) {
      errors.push(`Riga ${i + 1}: data non valida ("${cols[idxDate] || ''}").`);
      continue;
    }

    let rawAmount = cols[idxAmount] || '';
    const rawType = (idxType >= 0 ? cols[idxType] : '').toLowerCase();
    let cents = eurosToCents(rawAmount);

    if (Number.isNaN(cents) || cents === 0) {
      errors.push(`Riga ${i + 1}: importo non valido ("${rawAmount}").`);
      continue;
    }

    let type = 'expense';
    if (rawType.includes('entrat') || rawType.includes('income') || rawType === '+') {
      type = 'income';
    } else if (rawType.includes('uscit') || rawType.includes('spes') || rawType.includes('expense')) {
      type = 'expense';
    } else if (cents < 0) {
      type = 'expense';
    } else if (idxType === -1 && cents > 0) {
      type = 'income';
    }

    cents = Math.abs(cents);
    const categoryName = idxCat >= 0 ? cols[idxCat] || '' : '';
    const description = idxDesc >= 0 ? cols[idxDesc] || '' : '';
    const person = idxPerson >= 0 ? cols[idxPerson] || '' : '';
    const rawRec = idxRec >= 0 ? (cols[idxRec] || '').toLowerCase() : 'none';
    const recurrence = ['daily', 'weekly', 'monthly', 'yearly'].includes(rawRec) ? rawRec : 'none';

    rows.push({
      date,
      type,
      amountCents: cents,
      categoryName,
      description,
      person,
      recurrence
    });
  }

  return { rows, errors };
}

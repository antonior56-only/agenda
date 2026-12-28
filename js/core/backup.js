import {
  DB_SCHEMA_VERSION,
  ENTITY_STORES,
  atomicRestoreDatabase,
  getAllMeta,
  getAllRecords,
  setMeta
} from './db.js';
import { nowISO, todayLocalISO } from './utils.js';
import { store } from './store.js';

/**
 * Modulo di Esportazione, Validazione e Ripristino Backup JSON.
 */

export async function buildBackupObject(options = {}) {
  const exportedAt = nowISO();
  if (options.updateMeta !== false) {
    await setMeta('lastBackupAt', exportedAt);
  }

  const payload = {
    appName: 'My Digital Planner',
    schemaVersion: DB_SCHEMA_VERSION,
    exportedAt,
    meta: await getAllMeta(),
    data: {}
  };

  for (const storeName of ENTITY_STORES) {
    payload.data[storeName] = await getAllRecords(storeName, { includeDeleted: true });
  }

  if (!options.silent) {
    store.emit('data:changed', { source: 'backup' });
  }
  return payload;
}

export async function downloadBackupJSON() {
  const backup = await buildBackupObject();
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `my-digital-planner-backup-${todayLocalISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return backup;
}

export function validateBackupObject(rawInput) {
  const errors = [];
  let parsed = rawInput;

  if (typeof rawInput === 'string') {
    try {
      parsed = JSON.parse(rawInput);
    } catch (_) {
      return { valid: false, errors: ['Il file selezionato non è un JSON valido.'], summary: null };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, errors: ['Struttura del backup mancante o non valida.'], summary: null };
  }

  if (parsed.appName !== 'My Digital Planner') {
    errors.push('Il file non appartiene a "My Digital Planner".');
  }

  if (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion > DB_SCHEMA_VERSION) {
    errors.push(`Versione schema non compatibile (${parsed.schemaVersion ?? 'sconosciuta'}).`);
  }

  if (!parsed.data || typeof parsed.data !== 'object') {
    errors.push('Blocco dati ("data") assente nel file di backup.');
  } else {
    for (const storeName of ENTITY_STORES) {
      const list = parsed.data[storeName];
      if (list !== undefined && !Array.isArray(list)) {
        errors.push(`La sezione "${storeName}" non contiene un elenco valido.`);
      } else if (Array.isArray(list)) {
        const invalidRow = list.find((row) => !row || typeof row.id !== 'string' || !row.id.trim());
        if (invalidRow) {
          errors.push(`Trovato elemento privo di identificativo univoco in "${storeName}".`);
        }
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, summary: null };
  }

  const activeCount = (arr = []) => arr.filter((x) => !x.deletedAt).length;
  const summary = {
    exportedAt: parsed.exportedAt || null,
    categories: activeCount(parsed.data.categories),
    events: activeCount(parsed.data.events),
    tasks: activeCount(parsed.data.tasks),
    notes: activeCount(parsed.data.notes),
    projects: activeCount(parsed.data.projects),
    habits: activeCount(parsed.data.habits),
    transactions: activeCount(parsed.data.transactions),
    trips: activeCount(parsed.data.trips),
    documents: activeCount(parsed.data.documents),
    shoppingItems: activeCount(parsed.data.shopping_items),
    shoppingHistory: activeCount(parsed.data.shopping_history)
  };

  return { valid: true, errors: [], summary, parsed };
}

export async function restoreBackupObject(rawInput, mode = 'replace', options = {}) {
  const check = validateBackupObject(rawInput);
  if (!check.valid) {
    throw new Error(check.errors.join(' '));
  }

  await atomicRestoreDatabase(check.parsed.data, mode === 'merge' ? 'merge' : 'replace', {
    updateRestoreMeta: options.updateMeta !== false
  });
  if (!options.silent) {
    store.emit('data:changed', { source: 'restore', mode });
  }
  return check.summary;
}

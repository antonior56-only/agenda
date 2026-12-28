import { generateUUID, nowISO } from './utils.js';

export const DEFAULT_DB_NAME = 'MyDigitalPlannerDB';
export const DB_SCHEMA_VERSION = 4;
export const ALL_STORES = [
  'meta',
  'categories',
  'events',
  'tasks',
  'notes',
  'projects',
  'habits',
  'habit_logs',
  'transactions',
  'trips',
  'documents',
  'blobs',
  'shopping_items',
  'shopping_history'
];
export const ENTITY_STORES = [
  'categories',
  'events',
  'tasks',
  'notes',
  'projects',
  'habits',
  'habit_logs',
  'transactions',
  'trips',
  'documents',
  'blobs',
  'shopping_items',
  'shopping_history'
];

export const DEFAULT_CATEGORIES = [
  { id: 'cat-personal', name: 'Personale', color: '#C26D4F', scope: 'all' },
  { id: 'cat-work', name: 'Lavoro', color: '#6E8B74', scope: 'all' },
  { id: 'cat-health', name: 'Benessere', color: '#C69249', scope: 'all' },
  { id: 'cat-home', name: 'Casa e Famiglia', color: '#A6786D', scope: 'all' },
  { id: 'cat-ideas', name: 'Studio e Idee', color: '#5F7F88', scope: 'all' }
];

export const FAMILY_FINANCE_CATEGORIES = [
  { id: 'cat-fin-alimentari', name: 'Alimentari', color: '#6E8B74', scope: 'finance' },
  { id: 'cat-fin-casa', name: 'Casa', color: '#A6786D', scope: 'finance' },
  { id: 'cat-fin-auto', name: 'Automobile', color: '#5F7F88', scope: 'finance' },
  { id: 'cat-fin-salute', name: 'Salute', color: '#C69249', scope: 'finance' },
  { id: 'cat-fin-trasporti', name: 'Trasporti', color: '#6A8D9B', scope: 'finance' },
  { id: 'cat-fin-utenze', name: 'Utenze', color: '#8C735B', scope: 'finance' },
  { id: 'cat-fin-tempolibero', name: 'Tempo libero', color: '#C26D4F', scope: 'finance' },
  { id: 'cat-fin-altro', name: 'Altro', color: '#7D7A75', scope: 'finance' }
];

export const DEFAULT_HABITS = [
  { id: 'hab-workout', name: 'Attività fisica', icon: '🏃', unit: 'min', dailyTarget: 30, step: 10, color: '#C26D4F' },
  { id: 'hab-walk', name: 'Passeggiata', icon: '🚶', unit: 'km', dailyTarget: 5, step: 1, color: '#6E8B74' },
  { id: 'hab-reading', name: 'Lettura', icon: '📖', unit: 'pagine', dailyTarget: 20, step: 5, color: '#5F7F88' },
  { id: 'hab-water', name: 'Idratazione', icon: '💧', unit: 'bicchieri', dailyTarget: 8, step: 1, color: '#6A8D9B' },
  { id: 'hab-sleep', name: 'Ore di sonno', icon: '🌙', unit: 'ore', dailyTarget: 7.5, step: 0.5, color: '#A6786D' }
];

let activeDB = null;
let activeDBName = DEFAULT_DB_NAME;

export function openDatabase(dbName = DEFAULT_DB_NAME) {
  if (activeDB && activeDBName === dbName) {
    return Promise.resolve(activeDB);
  }
  if (activeDB && activeDBName !== dbName) {
    activeDB.close();
    activeDB = null;
  }

  activeDBName = dbName;

  return new Promise((resolve, reject) => {
    const showBlockedHint = () => {
      const box = typeof document !== 'undefined' ? document.getElementById('view-container') : null;
      if (box) {
        box.innerHTML = `
          <div class="card empty-state" style="max-width:560px;margin:32px auto;line-height:1.65;">
            <h2>Aggiornamento archivio locale in attesa</h2>
            <p style="margin:10px 0 16px;">Ricarica o chiudi eventuali altre schede aperte di <strong>My Digital Planner</strong> per completare l'aggiornamento alla nuova versione.</p>
            <button type="button" class="btn btn-primary" onclick="window.location.reload()">Ricarica ora</button>
          </div>
        `;
      }
    };

    const blockedTimer = setTimeout(showBlockedHint, 3500);
    const request = indexedDB.open(dbName, DB_SCHEMA_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains('categories')) {
        const catStore = db.createObjectStore('categories', { keyPath: 'id' });
        catStore.createIndex('by_scope', 'scope', { unique: false });
      }

      if (!db.objectStoreNames.contains('events')) {
        const evStore = db.createObjectStore('events', { keyPath: 'id' });
        evStore.createIndex('by_date', 'date', { unique: false });
        evStore.createIndex('by_category', 'categoryId', { unique: false });
      }

      if (!db.objectStoreNames.contains('tasks')) {
        const taskStore = db.createObjectStore('tasks', { keyPath: 'id' });
        taskStore.createIndex('by_dueDate', 'dueDate', { unique: false });
        taskStore.createIndex('by_status', 'status', { unique: false });
        taskStore.createIndex('by_horizon', 'horizon', { unique: false });
        taskStore.createIndex('by_category', 'categoryId', { unique: false });
      }

      if (!db.objectStoreNames.contains('notes')) {
        const noteStore = db.createObjectStore('notes', { keyPath: 'id' });
        noteStore.createIndex('by_category', 'categoryId', { unique: false });
        noteStore.createIndex('by_linkedEvent', 'linkedEventId', { unique: false });
      }

      if (!db.objectStoreNames.contains('projects')) {
        const projStore = db.createObjectStore('projects', { keyPath: 'id' });
        projStore.createIndex('by_status', 'status', { unique: false });
        projStore.createIndex('by_deadline', 'deadline', { unique: false });
      }

      if (!db.objectStoreNames.contains('habits')) {
        db.createObjectStore('habits', { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains('habit_logs')) {
        const logStore = db.createObjectStore('habit_logs', { keyPath: 'id' });
        logStore.createIndex('by_date', 'date', { unique: false });
        logStore.createIndex('by_habit', 'habitId', { unique: false });
      }

      if (!db.objectStoreNames.contains('transactions')) {
        const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
        txStore.createIndex('by_date', 'date', { unique: false });
        txStore.createIndex('by_type', 'type', { unique: false });
        txStore.createIndex('by_category', 'categoryId', { unique: false });
        txStore.createIndex('by_trip', 'tripId', { unique: false });
      }

      if (!db.objectStoreNames.contains('trips')) {
        const tripStore = db.createObjectStore('trips', { keyPath: 'id' });
        tripStore.createIndex('by_startDate', 'startDate', { unique: false });
      }

      if (!db.objectStoreNames.contains('documents')) {
        const docStore = db.createObjectStore('documents', { keyPath: 'id' });
        docStore.createIndex('by_category', 'categoryId', { unique: false });
      }

      if (!db.objectStoreNames.contains('blobs')) {
        db.createObjectStore('blobs', { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains('shopping_items')) {
        const shopStore = db.createObjectStore('shopping_items', { keyPath: 'id' });
        shopStore.createIndex('by_checked', 'checked', { unique: false });
        shopStore.createIndex('by_category', 'category', { unique: false });
      }

      if (!db.objectStoreNames.contains('shopping_history')) {
        const histStore = db.createObjectStore('shopping_history', { keyPath: 'id' });
        histStore.createIndex('by_completedAt', 'completedAt', { unique: false });
      }
    };

    request.onblocked = () => {
      clearTimeout(blockedTimer);
      showBlockedHint();
    };

    request.onsuccess = async () => {
      clearTimeout(blockedTimer);
      activeDB = request.result;
      activeDB.onversionchange = () => {
        activeDB.close();
        activeDB = null;
      };
      try {
        await seedInitialDataIfNeeded();
        resolve(activeDB);
      } catch (err) {
        reject(err);
      }
    };

    request.onerror = () => {
      clearTimeout(blockedTimer);
      reject(request.error || new Error('Impossibile aprire IndexedDB.'));
    };
  });
}

export function closeDatabase() {
  if (activeDB) {
    activeDB.close();
    activeDB = null;
  }
}

async function seedInitialDataIfNeeded() {
  const seeded = await getMeta('seeded_v1');
  if (!seeded) {
    const existing = await getAllRecords('categories', { includeDeleted: true });
    if (existing.length === 0) {
      const timestamp = nowISO();
      const tx = activeDB.transaction(['categories', 'meta'], 'readwrite');
      const catStore = tx.objectStore('categories');
      for (const cat of DEFAULT_CATEGORIES) {
        catStore.put({
          ...cat,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null
        });
      }
      tx.objectStore('meta').put({ key: 'seeded_v1', value: true, updatedAt: timestamp });
      tx.objectStore('meta').put({ key: 'schemaVersion', value: DB_SCHEMA_VERSION, updatedAt: timestamp });
      await transactionDone(tx);
    } else {
      await setMeta('seeded_v1', true);
    }
  }

  const seededHabits = await getMeta('seeded_habits_v2');
  if (!seededHabits) {
    const existingHabits = await getAllRecords('habits', { includeDeleted: true });
    if (existingHabits.length === 0) {
      const timestamp = nowISO();
      const tx = activeDB.transaction(['habits', 'meta'], 'readwrite');
      const habStore = tx.objectStore('habits');
      for (const h of DEFAULT_HABITS) {
        habStore.put({
          ...h,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null
        });
      }
      tx.objectStore('meta').put({ key: 'seeded_habits_v2', value: true, updatedAt: timestamp });
      tx.objectStore('meta').put({ key: 'schemaVersion', value: DB_SCHEMA_VERSION, updatedAt: timestamp });
      await transactionDone(tx);
    } else {
      await setMeta('seeded_habits_v2', true);
    }
  }

  const seededFamilyFinCats = await getMeta('seeded_family_fin_cats_v4');
  if (!seededFamilyFinCats) {
    const existingCats = await getAllRecords('categories', { includeDeleted: true });
    const existingNames = new Set(
      existingCats.filter((c) => !c.deletedAt).map((c) => String(c.name || '').trim().toLowerCase())
    );
    const existingIds = new Set(existingCats.map((c) => c.id));
    const timestamp = nowISO();
    const tx = activeDB.transaction(['categories', 'meta'], 'readwrite');
    const catStore = tx.objectStore('categories');
    for (const cat of FAMILY_FINANCE_CATEGORIES) {
      if (!existingIds.has(cat.id) && !existingNames.has(cat.name.toLowerCase())) {
        catStore.put({
          ...cat,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null
        });
      }
    }
    tx.objectStore('meta').put({ key: 'seeded_family_fin_cats_v4', value: true, updatedAt: timestamp });
    tx.objectStore('meta').put({ key: 'schemaVersion', value: DB_SCHEMA_VERSION, updatedAt: timestamp });
    await transactionDone(tx);
  }
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Errore transazione IndexedDB'));
    tx.onabort = () => reject(tx.error || new Error('Transazione IndexedDB annullata'));
  });
}

export async function getMeta(key) {
  const db = await openDatabase(activeDBName);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : null);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key, value) {
  const db = await openDatabase(activeDBName);
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value, updatedAt: nowISO() });
  await transactionDone(tx);
  return value;
}

export async function getAllMeta() {
  const db = await openDatabase(activeDBName);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllRecords(storeName, { includeDeleted = false } = {}) {
  const db = await openDatabase(activeDBName);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => {
      const items = req.result || [];
      resolve(includeDeleted ? items : items.filter((item) => !item.deletedAt));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getRecordById(storeName, id, { includeDeleted = false } = {}) {
  if (!id) return null;
  const db = await openDatabase(activeDBName);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(id);
    req.onsuccess = () => {
      const item = req.result || null;
      if (!item) return resolve(null);
      if (!includeDeleted && item.deletedAt) return resolve(null);
      resolve(item);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function upsertRecord(storeName, payload) {
  const db = await openDatabase(activeDBName);
  const timestamp = nowISO();
  const id = payload.id || generateUUID();
  const existing = payload.id
    ? await getRecordById(storeName, payload.id, { includeDeleted: true })
    : null;

  const record = {
    ...existing,
    ...payload,
    id,
    createdAt: existing?.createdAt || payload.createdAt || timestamp,
    updatedAt: timestamp,
    deletedAt: payload.deletedAt ?? null
  };

  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(record);
  await transactionDone(tx);
  return record;
}

export async function softDeleteRecord(storeName, id) {
  const existing = await getRecordById(storeName, id, { includeDeleted: true });
  if (!existing) return false;
  const db = await openDatabase(activeDBName);
  const timestamp = nowISO();
  const updated = {
    ...existing,
    updatedAt: timestamp,
    deletedAt: timestamp
  };
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(updated);
  await transactionDone(tx);
  return true;
}

/**
 * Ripristino atomico: se un qualunque record fallisce, l'intera transazione fa rollback
 * lasciando intatti i dati precedenti.
 */
export async function atomicRestoreDatabase(data, mode = 'replace', options = {}) {
  const db = await openDatabase(activeDBName);
  const tx = db.transaction(ALL_STORES, 'readwrite');

  if (mode === 'replace') {
    for (const storeName of ENTITY_STORES) {
      tx.objectStore(storeName).clear();
      const rows = Array.isArray(data[storeName]) ? data[storeName] : [];
      for (const row of rows) {
        tx.objectStore(storeName).put(row);
      }
    }
  } else {
    // Modalità 'merge' basata su updatedAt (Last-Write-Wins, pronta per futuro sync)
    for (const storeName of ENTITY_STORES) {
      const storeObj = tx.objectStore(storeName);
      const rows = Array.isArray(data[storeName]) ? data[storeName] : [];
      for (const incoming of rows) {
        const getReq = storeObj.get(incoming.id);
        getReq.onsuccess = () => {
          const current = getReq.result;
          if (!current || String(incoming.updatedAt || '') >= String(current.updatedAt || '')) {
            storeObj.put(incoming);
          }
        };
      }
    }
  }

  const timestamp = nowISO();
  tx.objectStore('meta').put({ key: 'seeded_v1', value: true, updatedAt: timestamp });
  tx.objectStore('meta').put({ key: 'seeded_habits_v2', value: true, updatedAt: timestamp });
  tx.objectStore('meta').put({ key: 'schemaVersion', value: DB_SCHEMA_VERSION, updatedAt: timestamp });
  if (options.updateRestoreMeta !== false) {
    tx.objectStore('meta').put({ key: 'lastRestoreAt', value: timestamp, updatedAt: timestamp });
  }

  await transactionDone(tx);
}

export async function requestPersistentStorage() {
  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    try {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function getStorageInfo() {
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;

  if (navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage || 0;
        quotaBytes = est.quota || 0;
      }
    } catch (_) {}
  }

  return { persisted, usageBytes, quotaBytes };
}

import { eurosToCents, parseTransactionsCSV } from '../core/csv.js';
import {
  getAllRecords,
  getMeta,
  getRecordById,
  softDeleteRecord,
  upsertRecord
} from '../core/db.js';
import {
  normalizeTagsList,
  parseGoogleKeepJSON,
  parseSamsungNotesTxt
} from '../core/notesImport.js';
import {
  computeNextTaskDueDate,
  expandEventsForRange,
  isRecurringRule,
  normalizeRecurrenceInterval
} from '../core/recurrence.js';
import {
  addDays,
  addMonths,
  formatDateIT,
  isValidHexColor,
  isValidYMD,
  nowISO,
  parseLocalDate,
  todayLocalISO
} from '../core/utils.js';
import { store } from '../core/store.js';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB per allegato locale

/**
 * Servizio applicativo CRUD, relazioni e statistiche (Fase 2 + Fase 3A).
 */

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

export const DIARY_MOODS = [
  { id: 'sereno', label: '😊 Sereno' },
  { id: 'energico', label: '✨ Energico' },
  { id: 'grato', label: '🌿 Grato' },
  { id: 'riflessivo', label: '💭 Riflessivo' },
  { id: 'stanco', label: '🌙 Stanco' }
];

export const EVENT_KINDS = {
  appointment: { id: 'appointment', label: 'Appuntamento', icon: '📅' },
  deadline: { id: 'deadline', label: 'Scadenza', icon: '⏳' },
  birthday: { id: 'birthday', label: 'Compleanno', icon: '🎂' },
  anniversary: { id: 'anniversary', label: 'Anniversario', icon: '💍' }
};

export function getEventKindMeta(ev, occurrenceDate = null) {
  const kind = EVENT_KINDS[ev?.eventKind] ? ev.eventKind : 'appointment';
  const meta = EVENT_KINDS[kind];
  let yearsText = '';
  const originYear = Number(ev?.originYear || 0);
  const targetDate = occurrenceDate || ev?.date || '';
  if ((kind === 'birthday' || kind === 'anniversary') && originYear >= 1900 && /^\d{4}/.test(targetDate)) {
    const occYear = Number(targetDate.slice(0, 4));
    const diff = occYear - originYear;
    if (diff > 0) {
      yearsText = kind === 'birthday' ? `${diff} anni` : `${diff}° anno`;
    }
  }
  return { ...meta, yearsText };
}

export const SHOPPING_CATEGORIES = [
  'Alimentari',
  'Frutta e Verdura',
  'Latticini e Uova',
  'Pane e Pasta',
  'Carne e Pesce',
  'Bevande',
  'Casa e Pulizia',
  'Igiene e Salute',
  'Altro'
];

const IT_NUMBER_WORDS = {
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
  dodici: 12,
  mezzo: 0.5,
  mezza: 0.5
};

/**
 * Interpreta una stringa con uno o più prodotti separati da virgola, "e", punto e virgola o a capo.
 * Es.: "latte, pane, pomodori e due confezioni di pasta"
 */
export function parseShoppingQuickInput(rawText) {
  let cleaned = String(rawText || '')
    .replace(/^(?:compra|comprare|aggiungi|metti|prendi|servono|serve|lista(?:\s+della)?\s+spesa)\s*:?\s*/i, '')
    .replace(/\b(?:alla|nella|in)\s+lista(?:\s+della)?\s+spesa\b/gi, '')
    .trim();

  if (!cleaned) return [];

  // Divide su virgole, punto e virgola, a capo o congiunzione " e "
  const rawParts = cleaned
    .split(/(?:[,;\n]+|\s+\be\b\s+)/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const unitPattern =
    '(confezioni|confezione|pacchi|pacco|bottiglie|bottiglia|litri|litro|kg|chili|chilo|etti|etto|grammi|g|ml|scatolette|scatoletta|barattoli|barattolo|buste|busta|pezzi|pezzo|rotoli|rotolo|vasetti|vasetto|mazzi|mazzo|cassette|cassetta)';

  return rawParts
    .map((part) => {
      let itemText = part.replace(/^[-•*]\s*/, '').trim();
      let quantity = '';
      let unit = '';
      let note = '';

      // Estrae nota tra parentesi es. "latte (senza lattosio)"
      const parenMatch = itemText.match(/\(([^)]+)\)\s*$/);
      if (parenMatch) {
        note = parenMatch[1].trim();
        itemText = itemText.slice(0, parenMatch.index).trim();
      }

      // Pattern: "<numero/parola> <unità> di <prodotto>" es. "due confezioni di pasta" / "500 g di pane"
      const qtyUnitRe = new RegExp(
        `^(\\d+(?:[.,]\\d+)?|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|dodici|mezzo|mezza)\\s*${unitPattern}\\s+(?:di\\s+)?(.+)$`,
        'i'
      );
      const mUnit = itemText.match(qtyUnitRe);
      if (mUnit) {
        const rawQ = mUnit[1].toLowerCase();
        quantity = String(IT_NUMBER_WORDS[rawQ] ?? rawQ.replace(',', '.'));
        unit = mUnit[2].toLowerCase();
        itemText = mUnit[3].trim();
      } else {
        // Pattern: "<numero/parola> <prodotto>" es. "2 latte" / "tre mele"
        const qtyOnlyRe =
          /^(\d+(?:[.,]\d+)?|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|dodici)\s+(?:x\s+)?(.+)$/i;
        const mQty = itemText.match(qtyOnlyRe);
        if (mQty) {
          const rawQ = mQty[1].toLowerCase();
          quantity = String(IT_NUMBER_WORDS[rawQ] ?? rawQ.replace(',', '.'));
          itemText = mQty[2].trim();
        }
      }

      itemText = itemText.replace(/^(?:del|della|dello|dei|degli|delle|il|lo|la|i|gli|le)\s+/i, '').trim();
      if (!itemText) return null;

      const name = itemText.charAt(0).toUpperCase() + itemText.slice(1);
      return { name, quantity, unit, note };
    })
    .filter(Boolean);
}

export const plannerService = {
  /* ==================== CATEGORIE ==================== */
  async getCategories() {
    const list = await getAllRecords('categories');
    return list.sort((a, b) => a.name.localeCompare(b.name, 'it'));
  },

  async getCategoriesMap() {
    const list = await this.getCategories();
    const map = new Map();
    for (const c of list) map.set(c.id, c);
    return map;
  },

  async saveCategory(input) {
    const name = String(input?.name || '').trim();
    if (!name) throw new Error('Inserisci il nome della categoria.');
    const color = isValidHexColor(input?.color) ? input.color : '#C26D4F';
    const existing = input?.id ? await getRecordById('categories', input.id) : null;
    const monthlyBudgetCents =
      input?.monthlyBudgetCents !== undefined
        ? Math.max(0, Math.round(Number(input.monthlyBudgetCents) || 0))
        : Number(existing?.monthlyBudgetCents || 0);

    const saved = await upsertRecord('categories', {
      id: input.id || undefined,
      name,
      color,
      scope: input.scope || 'all',
      monthlyBudgetCents
    });
    store.emit('data:changed', { entity: 'categories' });
    return saved;
  },

  async setCategoryBudgets(budgetsByCatId) {
    const categories = await this.getCategories();
    for (const cat of categories) {
      if (!Object.prototype.hasOwnProperty.call(budgetsByCatId, cat.id)) continue;
      const nextCents = Math.max(0, Math.round(Number(budgetsByCatId[cat.id]) || 0));
      if (Number(cat.monthlyBudgetCents || 0) !== nextCents) {
        await upsertRecord('categories', {
          ...cat,
          monthlyBudgetCents: nextCents
        });
      }
    }
    store.emit('data:changed', { entity: 'categories' });
    return true;
  },

  async deleteCategory(id) {
    const cats = await this.getCategories();
    if (cats.length <= 1) {
      throw new Error('Deve rimanere almeno una categoria attiva.');
    }
    await softDeleteRecord('categories', id);
    store.emit('data:changed', { entity: 'categories' });
    return true;
  },

  /* ==================== AGENDA (EVENTI + RICORRENZE) ==================== */
  async getEvents(filters = {}) {
    let rawList = await getAllRecords('events');

    if (filters.categoryId && filters.categoryId !== 'all') {
      rawList = rawList.filter((ev) => ev.categoryId === filters.categoryId);
    }
    if (filters.eventKind && filters.eventKind !== 'all') {
      rawList = rawList.filter((ev) => (ev.eventKind || 'appointment') === filters.eventKind);
    }

    let list;
    if (filters.rawOnly) {
      list = rawList.map((ev) => ({
        ...ev,
        masterId: ev.id,
        occurrenceDate: ev.date,
        isRecurring: isRecurringRule(ev.recurrence)
      }));
    } else if (filters.date) {
      list = expandEventsForRange(rawList, filters.date, filters.date);
    } else if (filters.startDate && filters.endDate) {
      list = expandEventsForRange(rawList, filters.startDate, filters.endDate);
    } else {
      list = rawList.map((ev) => ({
        ...ev,
        masterId: ev.id,
        occurrenceDate: ev.date,
        isRecurring: isRecurringRule(ev.recurrence)
      }));
    }

    if (filters.startDate && !filters.endDate) {
      list = list.filter((ev) => ev.date >= filters.startDate);
    }
    if (filters.endDate && !filters.startDate) {
      list = list.filter((ev) => ev.date <= filters.endDate);
    }
    if (filters.includeCompleted === false) {
      list = list.filter((ev) => !ev.isCompleted);
    }

    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
    });
  },

  async getEventById(id) {
    return getRecordById('events', id);
  },

  async saveEvent(input) {
    const title = String(input?.title || '').trim();
    if (!title) throw new Error("Inserisci il titolo dell'appuntamento.");

    const date = input?.date;
    if (!isValidYMD(date)) throw new Error("Inserisci una data valida per l'appuntamento.");

    const startTime = /^\d{2}:\d{2}$/.test(input?.startTime || '') ? input.startTime : '09:00';
    const durationMin = Math.max(5, Math.min(1440, Number(input?.durationMin) || 60));
    const recurrence = isRecurringRule(input?.recurrence) ? input.recurrence : 'none';
    const recurrenceInterval =
      recurrence !== 'none' ? normalizeRecurrenceInterval(input?.recurrenceInterval) : 1;
    const recurrenceUntil =
      recurrence !== 'none' && isValidYMD(input?.recurrenceUntil) ? input.recurrenceUntil : '';
    const reminderMin = Math.max(0, Number(input?.reminderMin || 0));
    const eventKind = EVENT_KINDS[input?.eventKind] ? input.eventKind : 'appointment';
    const rawOriginYear = Number(input?.originYear);
    const originYear =
      (eventKind === 'birthday' || eventKind === 'anniversary') &&
      Number.isInteger(rawOriginYear) &&
      rawOriginYear >= 1900 &&
      rawOriginYear <= 2100
        ? rawOriginYear
        : null;

    const existing = input?.id ? await getRecordById('events', input.id) : null;

    const saved = await upsertRecord('events', {
      id: input.id || undefined,
      title,
      date,
      startTime,
      durationMin,
      eventKind,
      originYear,
      location: String(input?.location || '').trim(),
      description: String(input?.description || '').trim(),
      categoryId: input?.categoryId || 'cat-personal',
      projectId: input?.projectId || null,
      recurrence,
      recurrenceInterval,
      recurrenceUntil,
      reminderMin,
      completedOccurrences: Array.isArray(input?.completedOccurrences)
        ? input.completedOccurrences
        : existing?.completedOccurrences || [],
      isCompleted: Boolean(input?.isCompleted)
    });

    store.emit('data:changed', { entity: 'events', record: saved });
    return saved;
  },

  async toggleEventCompleted(id, occurrenceDate = null) {
    const ev = await getRecordById('events', id);
    if (!ev) return null;

    let patch;
    if (isRecurringRule(ev.recurrence)) {
      const targetDate = isValidYMD(occurrenceDate) ? occurrenceDate : ev.date;
      const set = new Set(Array.isArray(ev.completedOccurrences) ? ev.completedOccurrences : []);
      if (set.has(targetDate)) set.delete(targetDate);
      else set.add(targetDate);
      patch = { ...ev, completedOccurrences: [...set] };
    } else {
      patch = { ...ev, isCompleted: !ev.isCompleted };
    }

    const saved = await upsertRecord('events', patch);
    store.emit('data:changed', { entity: 'events', record: saved });
    return saved;
  },

  async deleteEvent(id) {
    await softDeleteRecord('events', id);
    store.emit('data:changed', { entity: 'events', deletedId: id });
    return true;
  },

  /* ==================== ATTIVITÀ (TO-DO + RICORRENZE + PROGETTI) ==================== */
  async getTasks(filters = {}) {
    let list = await getAllRecords('tasks');

    if (filters.horizon && filters.horizon !== 'all') {
      list = list.filter((t) => t.horizon === filters.horizon);
    }
    if (filters.status === 'pending') {
      list = list.filter((t) => t.status !== 'done');
    } else if (filters.status === 'done') {
      list = list.filter((t) => t.status === 'done');
    }
    if (filters.categoryId && filters.categoryId !== 'all') {
      list = list.filter((t) => t.categoryId === filters.categoryId);
    }
    if (filters.projectId && filters.projectId !== 'all') {
      list = list.filter((t) => t.projectId === filters.projectId);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.description || '').toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      const aDone = a.status === 'done' ? 1 : 0;
      const bDone = b.status === 'done' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;

      const pwA = PRIORITY_WEIGHT[a.priority] || 2;
      const pwB = PRIORITY_WEIGHT[b.priority] || 2;
      if (pwA !== pwB) return pwB - pwA;

      const dueA = a.dueDate || '9999-12-31';
      const dueB = b.dueDate || '9999-12-31';
      return dueA.localeCompare(dueB);
    });
  },

  async getTaskById(id) {
    return getRecordById('tasks', id);
  },

  async saveTask(input) {
    const title = String(input?.title || '').trim();
    if (!title) throw new Error("Inserisci il titolo dell'attività.");

    const horizon = ['daily', 'weekly', 'monthly'].includes(input?.horizon)
      ? input.horizon
      : 'daily';
    const priority = ['high', 'medium', 'low'].includes(input?.priority)
      ? input.priority
      : 'medium';
    const dueDate = input?.dueDate && isValidYMD(input.dueDate) ? input.dueDate : '';
    const recurrence = isRecurringRule(input?.recurrence) ? input.recurrence : 'none';
    const recurrenceInterval =
      recurrence !== 'none' ? normalizeRecurrenceInterval(input?.recurrenceInterval) : 1;

    let status = ['todo', 'in_progress', 'done'].includes(input?.status)
      ? input.status
      : 'todo';
    let progressPct = Math.max(0, Math.min(100, Number(input?.progressPct ?? 0)));

    if (status === 'done') {
      progressPct = 100;
    } else if (progressPct === 100) {
      status = 'done';
    } else if (progressPct > 0 && status === 'todo') {
      status = 'in_progress';
    }

    const saved = await upsertRecord('tasks', {
      id: input.id || undefined,
      title,
      description: String(input?.description || '').trim(),
      horizon,
      priority,
      dueDate,
      categoryId: input?.categoryId || 'cat-personal',
      projectId: input?.projectId || null,
      recurrence,
      recurrenceInterval,
      status,
      progressPct
    });

    store.emit('data:changed', { entity: 'tasks', record: saved });
    return saved;
  },

  async toggleTaskDone(id) {
    const task = await getRecordById('tasks', id);
    if (!task) return null;
    const nowDone = task.status !== 'done';
    const saved = await upsertRecord('tasks', {
      ...task,
      status: nowDone ? 'done' : 'todo',
      progressPct: nowDone ? 100 : 0
    });

    // Se un'attività ricorrente viene completata, genera automaticamente la prossima occorrenza
    if (nowDone && isRecurringRule(task.recurrence)) {
      const interval = normalizeRecurrenceInterval(task.recurrenceInterval);
      const nextDueDate = computeNextTaskDueDate(
        task.dueDate,
        task.recurrence,
        todayLocalISO(),
        interval
      );
      const allPending = (await getAllRecords('tasks')).filter((t) => t.status !== 'done');
      const duplicateExists = allPending.some(
        (t) =>
          t.title === task.title &&
          t.dueDate === nextDueDate &&
          t.recurrence === task.recurrence
      );

      if (!duplicateExists && nextDueDate) {
        await upsertRecord('tasks', {
          title: task.title,
          description: task.description || '',
          horizon: task.horizon || 'daily',
          priority: task.priority || 'medium',
          dueDate: nextDueDate,
          categoryId: task.categoryId || 'cat-personal',
          projectId: task.projectId || null,
          recurrence: task.recurrence,
          recurrenceInterval: interval,
          status: 'todo',
          progressPct: 0
        });
      }
    }

    store.emit('data:changed', { entity: 'tasks', record: saved });
    return saved;
  },

  async deleteTask(id) {
    await softDeleteRecord('tasks', id);
    store.emit('data:changed', { entity: 'tasks', deletedId: id });
    return true;
  },

  /* ==================== NOTE & DIARIO GIORNALIERO ==================== */
  async getNotes(filters = {}) {
    let list = await getAllRecords('notes');

    if (filters.type === 'all') {
      // include sia note che diario
    } else if (filters.type === 'diary') {
      list = list.filter((n) => n.type === 'diary');
    } else {
      list = list.filter((n) => (n.type || 'note') === 'note');
    }

    if (filters.archivedOnly) {
      list = list.filter((n) => Boolean(n.archived));
    } else if (!filters.includeArchived && filters.type !== 'diary' && filters.type !== 'all') {
      list = list.filter((n) => !n.archived);
    }

    if (filters.categoryId && filters.categoryId !== 'all') {
      list = list.filter((n) => n.categoryId === filters.categoryId);
    }
    if (filters.linkedEventId) {
      list = list.filter((n) => n.linkedEventId === filters.linkedEventId);
    }
    if (filters.linkedProjectId) {
      list = list.filter((n) => n.linkedProjectId === filters.linkedProjectId);
    }
    if (filters.filterMode === 'pinned') {
      list = list.filter((n) => Boolean(n.pinned));
    } else if (filters.filterMode === 'linked') {
      list = list.filter((n) => Boolean(n.linkedEventId || n.linkedProjectId));
    } else if (filters.filterMode === 'checklist') {
      list = list.filter((n) => n.noteKind === 'checklist');
    } else if (filters.filterMode === 'meeting') {
      list = list.filter((n) => n.noteKind === 'meeting');
    }
    if (filters.tag && filters.tag !== 'all') {
      const targetTag = String(filters.tag).toLowerCase();
      list = list.filter(
        (n) =>
          Array.isArray(n.tags) &&
          n.tags.some((t) => String(t || '').toLowerCase() === targetTag)
      );
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter((n) => {
        const checklistText = Array.isArray(n.checklistItems)
          ? n.checklistItems.map((i) => i.text || '').join(' ')
          : '';
        const tagsText = Array.isArray(n.tags) ? n.tags.join(' ') : '';
        const meetText = n.meetingMeta
          ? `${n.meetingMeta.participants || ''} ${n.meetingMeta.decisions || ''} ${n.meetingMeta.actions || ''}`
          : '';
        return (
          (n.title || '').toLowerCase().includes(q) ||
          (n.content || '').toLowerCase().includes(q) ||
          checklistText.toLowerCase().includes(q) ||
          tagsText.toLowerCase().includes(q) ||
          meetText.toLowerCase().includes(q)
        );
      });
    }

    return list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) {
        return a.pinned ? -1 : 1;
      }
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
  },

  async getNoteById(id) {
    return getRecordById('notes', id);
  },

  async getAllNoteTags() {
    const notes = await this.getNotes({ includeArchived: true });
    const set = new Set();
    for (const n of notes) {
      if (Array.isArray(n.tags)) {
        for (const t of n.tags) {
          if (t && String(t).trim()) set.add(String(t).trim());
        }
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'it'));
  },

  async saveNote(input, { silent = false } = {}) {
    const noteKind = ['note', 'checklist', 'meeting'].includes(input?.noteKind)
      ? input.noteKind
      : 'note';
    const title = String(input?.title || '').trim();
    const content = String(input?.content || '').trim();
    const checklistItems = Array.isArray(input?.checklistItems)
      ? input.checklistItems
          .map((item) => ({
            id: item?.id || `chk-${Math.random().toString(36).slice(2, 10)}`,
            text: String(item?.text || '').trim(),
            checked: Boolean(item?.checked)
          }))
          .filter((item) => item.text.length > 0)
      : [];

    if (!title && !content && checklistItems.length === 0) {
      throw new Error('Inserisci almeno un titolo, un testo o una voce della checklist.');
    }

    const tags = normalizeTagsList(input?.tags || []);
    const meetingMeta =
      noteKind === 'meeting'
        ? {
            date: isValidYMD(input?.meetingMeta?.date)
              ? input.meetingMeta.date
              : todayLocalISO(),
            participants: String(input?.meetingMeta?.participants || '').trim().slice(0, 300),
            decisions: String(input?.meetingMeta?.decisions || '').trim().slice(0, 2000),
            actions: String(input?.meetingMeta?.actions || '').trim().slice(0, 2000)
          }
        : null;

    const effectiveContent =
      noteKind === 'checklist' && !content && checklistItems.length > 0
        ? checklistItems.map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n')
        : content;

    const saved = await upsertRecord('notes', {
      id: input.id || undefined,
      type: 'note',
      noteKind,
      title: title || (noteKind === 'meeting' ? 'Riunione senza titolo' : 'Nota senza titolo'),
      content: effectiveContent,
      checklistItems: noteKind === 'checklist' ? checklistItems : [],
      tags,
      archived: Boolean(input?.archived),
      meetingMeta,
      categoryId: input?.categoryId || 'cat-ideas',
      pinned: Boolean(input?.pinned),
      linkedEventId: input?.linkedEventId || null,
      linkedProjectId: input?.linkedProjectId || null,
      purged: false
    });

    if (!silent) {
      store.emit('data:changed', { entity: 'notes', record: saved });
    }
    return saved;
  },

  async toggleNoteChecklistItem(noteId, itemId) {
    const note = await getRecordById('notes', noteId);
    if (!note || !Array.isArray(note.checklistItems)) return null;
    const nextItems = note.checklistItems.map((it) =>
      it.id === itemId ? { ...it, checked: !it.checked } : it
    );
    const saved = await upsertRecord('notes', {
      ...note,
      checklistItems: nextItems,
      content: nextItems.map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n')
    });
    store.emit('data:changed', { entity: 'notes', record: saved });
    return saved;
  },

  async toggleNotePinned(id) {
    const note = await getRecordById('notes', id);
    if (!note) return null;
    const saved = await upsertRecord('notes', {
      ...note,
      pinned: !note.pinned
    });
    store.emit('data:changed', { entity: 'notes', record: saved });
    return saved;
  },

  async toggleNoteArchived(id) {
    const note = await getRecordById('notes', id);
    if (!note) return null;
    const saved = await upsertRecord('notes', {
      ...note,
      archived: !note.archived,
      pinned: note.archived ? note.pinned : false
    });
    store.emit('data:changed', { entity: 'notes', record: saved });
    return saved;
  },

  async deleteNote(id) {
    await softDeleteRecord('notes', id);
    store.emit('data:changed', { entity: 'notes', deletedId: id });
    return true;
  },

  async getTrashedNotes(maxDays = 30) {
    await this.purgeExpiredTrashedNotes(maxDays);
    const all = await getAllRecords('notes', { includeDeleted: true });
    return all
      .filter((n) => (n.type || 'note') === 'note' && Boolean(n.deletedAt) && !n.purged)
      .sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')));
  },

  async restoreTrashedNote(id) {
    const note = await getRecordById('notes', id, { includeDeleted: true });
    if (!note || note.purged) return null;
    const saved = await upsertRecord('notes', {
      ...note,
      deletedAt: null,
      purged: false
    });
    store.emit('data:changed', { entity: 'notes', record: saved });
    return saved;
  },

  async purgeTrashedNote(id) {
    const note = await getRecordById('notes', id, { includeDeleted: true });
    if (!note) return false;
    // Mantiene un segnaposto tecnico vuoto con deletedAt così Google Drive Sync non ripristina la nota da altri dispositivi
    await upsertRecord('notes', {
      id: note.id,
      type: 'note',
      title: '',
      content: '',
      checklistItems: [],
      tags: [],
      meetingMeta: null,
      deletedAt: note.deletedAt || nowISO(),
      purged: true
    });
    store.emit('data:changed', { entity: 'notes', purgedId: id });
    return true;
  },

  async purgeExpiredTrashedNotes(maxDays = 30) {
    const all = await getAllRecords('notes', { includeDeleted: true });
    const cutoffMs = Date.now() - maxDays * 24 * 60 * 60 * 1000;
    let purgedCount = 0;
    for (const n of all) {
      if ((n.type || 'note') !== 'note' || !n.deletedAt || n.purged) continue;
      const delMs = new Date(n.deletedAt).getTime();
      if (!Number.isNaN(delMs) && delMs < cutoffMs) {
        await upsertRecord('notes', {
          id: n.id,
          type: 'note',
          title: '',
          content: '',
          checklistItems: [],
          tags: [],
          meetingMeta: null,
          deletedAt: n.deletedAt,
          purged: true
        });
        purgedCount++;
      }
    }
    return purgedCount;
  },

  async importNotesFromKeepFiles(fileEntries = []) {
    const existing = await this.getNotes({ includeArchived: true });
    const existingKeys = new Set(
      existing.map((n) => `${(n.title || '').toLowerCase()}::${(n.content || '').slice(0, 120).toLowerCase()}`)
    );
    let imported = 0;
    let skipped = 0;
    for (const entry of fileEntries) {
      const parsed = parseGoogleKeepJSON(entry.text, entry.name);
      if (!parsed || parsed.trashed) {
        skipped++;
        continue;
      }
      const key = `${parsed.title.toLowerCase()}::${(parsed.content || '').slice(0, 120).toLowerCase()}`;
      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }
      existingKeys.add(key);
      await this.saveNote(parsed, { silent: true });
      imported++;
    }
    if (imported > 0) {
      store.emit('data:changed', { entity: 'notes', source: 'keep-import', imported });
    }
    return { imported, skipped };
  },

  async importNotesFromSamsungFiles(fileEntries = []) {
    const existing = await this.getNotes({ includeArchived: true });
    const existingKeys = new Set(
      existing.map((n) => `${(n.title || '').toLowerCase()}::${(n.content || '').slice(0, 120).toLowerCase()}`)
    );
    let imported = 0;
    let skipped = 0;
    for (const entry of fileEntries) {
      const parsed = parseSamsungNotesTxt(entry.text, entry.name);
      if (!parsed) {
        skipped++;
        continue;
      }
      const key = `${parsed.title.toLowerCase()}::${(parsed.content || '').slice(0, 120).toLowerCase()}`;
      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }
      existingKeys.add(key);
      await this.saveNote(parsed, { silent: true });
      imported++;
    }
    if (imported > 0) {
      store.emit('data:changed', { entity: 'notes', source: 'samsung-import', imported });
    }
    return { imported, skipped };
  },

  async getDiaryEntries({ search = '' } = {}) {
    let entries = await this.getNotes({ type: 'diary', search });
    return entries.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  },

  async getDiaryEntryByDate(dateYMD) {
    const all = await getAllRecords('notes');
    return all.find((n) => n.type === 'diary' && n.date === dateYMD) || null;
  },

  async saveDiaryEntry(input) {
    const date = isValidYMD(input?.date) ? input.date : todayLocalISO();
    const title = String(input?.title || '').trim();
    const content = String(input?.content || '').trim();
    if (!content && !title) {
      throw new Error('Scrivi o detta qualche riga per salvare la pagina di diario.');
    }

    const existingForDate = input?.id
      ? await getRecordById('notes', input.id)
      : await this.getDiaryEntryByDate(date);

    const moodObj = DIARY_MOODS.find((m) => m.id === input?.mood);

    const saved = await upsertRecord('notes', {
      id: existingForDate?.id || input?.id || undefined,
      type: 'diary',
      date,
      mood: moodObj ? moodObj.id : '',
      moodLabel: moodObj ? moodObj.label : '',
      title: title || `Diario · ${formatDateIT(date)}`,
      content,
      categoryId: input?.categoryId || 'cat-personal',
      pinned: Boolean(input?.pinned)
    });

    store.emit('data:changed', { entity: 'diary', record: saved });
    return saved;
  },

  /* ==================== OBIETTIVI E PROGETTI ==================== */
  async getProjects(filters = {}) {
    const [rawProjects, allTasks, allNotes] = await Promise.all([
      getAllRecords('projects'),
      getAllRecords('tasks'),
      getAllRecords('notes')
    ]);

    let enriched = rawProjects.map((proj) => {
      const projTasks = allTasks.filter((t) => t.projectId === proj.id);
      const doneTasks = projTasks.filter((t) => t.status === 'done');
      const projNotes = allNotes.filter(
        (n) => (n.type || 'note') === 'note' && n.linkedProjectId === proj.id
      );

      let computedProgress = Number(proj.manualProgressPct ?? 0);
      if (proj.status === 'completed') {
        computedProgress = 100;
      } else if (projTasks.length > 0) {
        computedProgress = Math.round((doneTasks.length / projTasks.length) * 100);
      }

      return {
        ...proj,
        totalTasks: projTasks.length,
        completedTasks: doneTasks.length,
        linkedTasks: projTasks,
        linkedNotes: projNotes,
        computedProgress
      };
    });

    if (filters.status === 'active') {
      enriched = enriched.filter((p) => p.status !== 'completed');
    } else if (filters.status === 'completed') {
      enriched = enriched.filter((p) => p.status === 'completed');
    }

    return enriched.sort((a, b) => {
      const aDone = a.status === 'completed' ? 1 : 0;
      const bDone = b.status === 'completed' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const dA = a.deadline || '9999-12-31';
      const dB = b.deadline || '9999-12-31';
      return dA.localeCompare(dB);
    });
  },

  async getProjectById(id) {
    if (!id) return null;
    const all = await this.getProjects({ status: 'all' });
    return all.find((p) => p.id === id) || null;
  },

  async saveProject(input) {
    const title = String(input?.title || '').trim();
    if (!title) throw new Error("Inserisci il titolo dell'obiettivo o progetto.");

    const existing = input?.id ? await getRecordById('projects', input.id) : null;
    const status = ['active', 'paused', 'completed'].includes(input?.status)
      ? input.status
      : 'active';
    const deadline = isValidYMD(input?.deadline) ? input.deadline : '';
    const manualProgressPct =
      status === 'completed'
        ? 100
        : Math.max(0, Math.min(100, Number(input?.manualProgressPct ?? 0)));

    const history = Array.isArray(existing?.history) ? [...existing.history] : [];
    const historyNote = String(input?.newHistoryNote || '').trim();
    if (!existing) {
      history.unshift({
        at: nowISO(),
        text: historyNote || 'Obiettivo creato'
      });
    } else if (historyNote) {
      history.unshift({
        at: nowISO(),
        text: historyNote
      });
    }

    const saved = await upsertRecord('projects', {
      id: input.id || undefined,
      title,
      description: String(input?.description || '').trim(),
      categoryId: input?.categoryId || 'cat-work',
      deadline,
      status,
      manualProgressPct,
      attachmentRef: String(input?.attachmentRef || '').trim(),
      history: history.slice(0, 40)
    });

    store.emit('data:changed', { entity: 'projects', record: saved });
    return saved;
  },

  async deleteProject(id) {
    await softDeleteRecord('projects', id);
    store.emit('data:changed', { entity: 'projects', deletedId: id });
    return true;
  },

  /* ==================== ABITUDINI E BENESSERE ==================== */
  async getHabits() {
    const list = await getAllRecords('habits');
    return list.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  },

  async getHabitById(id) {
    return getRecordById('habits', id);
  },

  async saveHabit(input) {
    const name = String(input?.name || '').trim();
    if (!name) throw new Error("Inserisci il nome dell'abitudine.");
    const unit = String(input?.unit || 'volte').trim() || 'volte';
    const dailyTarget = Math.max(0.5, Number(input?.dailyTarget) || 1);
    const step = Math.max(0.25, Number(input?.step) || 1);
    const color = isValidHexColor(input?.color) ? input.color : '#6E8B74';
    const icon = String(input?.icon || '🌿').trim().slice(0, 4) || '🌿';

    const saved = await upsertRecord('habits', {
      id: input.id || undefined,
      name,
      icon,
      unit,
      dailyTarget,
      step,
      color
    });
    store.emit('data:changed', { entity: 'habits', record: saved });
    return saved;
  },

  async deleteHabit(id) {
    await softDeleteRecord('habits', id);
    store.emit('data:changed', { entity: 'habits', deletedId: id });
    return true;
  },

  async setHabitValue(habitId, dateYMD, rawValue) {
    if (!habitId || !isValidYMD(dateYMD)) throw new Error('Dati abitudine non validi.');
    const value = Math.max(0, Math.round(Number(rawValue || 0) * 100) / 100);
    const logId = `${habitId}__${dateYMD}`;
    const saved = await upsertRecord('habit_logs', {
      id: logId,
      habitId,
      date: dateYMD,
      value
    });
    store.emit('data:changed', { entity: 'habit_logs', record: saved });
    return saved;
  },

  async adjustHabitValue(habitId, dateYMD, delta) {
    const logId = `${habitId}__${dateYMD}`;
    const current = await getRecordById('habit_logs', logId);
    const nextVal = Math.max(0, Number(current?.value || 0) + Number(delta || 0));
    return this.setHabitValue(habitId, dateYMD, nextVal);
  },

  async getHabitsAnalytics(anchorDateYMD = todayLocalISO()) {
    const [habits, allLogs] = await Promise.all([
      this.getHabits(),
      getAllRecords('habit_logs')
    ]);

    const logMap = new Map();
    for (const l of allLogs) {
      logMap.set(`${l.habitId}__${l.date}`, Number(l.value || 0));
    }

    const days30 = [];
    for (let i = 29; i >= 0; i--) {
      days30.push(addDays(anchorDateYMD, -i));
    }
    const days7 = days30.slice(-7);

    const items = habits.map((h) => {
      const target = Number(h.dailyTarget || 1);
      const todayValue = logMap.get(`${h.id}__${anchorDateYMD}`) || 0;
      const pctToday = Math.min(100, Math.round((todayValue / target) * 100));
      const isCompletedToday = todayValue >= target;

      const monthSeries = days30.map((d) => {
        const val = logMap.get(`${h.id}__${d}`) || 0;
        return {
          date: d,
          value: val,
          pct: Math.min(100, Math.round((val / target) * 100)),
          met: val >= target
        };
      });
      const weekSeries = monthSeries.slice(-7);

      const weekSum = weekSeries.reduce((acc, x) => acc + x.value, 0);
      const monthSum = monthSeries.reduce((acc, x) => acc + x.value, 0);
      const weekMet = weekSeries.filter((x) => x.met).length;
      const monthMet = monthSeries.filter((x) => x.met).length;

      return {
        ...h,
        todayValue,
        pctToday,
        isCompletedToday,
        weekSeries,
        monthSeries,
        weekMetCount: weekMet,
        weekAvg: Number((weekSum / 7).toFixed(1)),
        monthMetCount: monthMet,
        monthAvg: Number((monthSum / 30).toFixed(1)),
        monthRatePct: Math.round((monthMet / 30) * 100)
      };
    });

    const buildOverallSeries = (dateList) =>
      dateList.map((d) => {
        if (items.length === 0) return { date: d, pct: 0, metCount: 0 };
        let sumPct = 0;
        let metCount = 0;
        for (const h of items) {
          const val = logMap.get(`${h.id}__${d}`) || 0;
          const pct = Math.min(100, (val / Number(h.dailyTarget || 1)) * 100);
          sumPct += pct;
          if (val >= Number(h.dailyTarget || 1)) metCount++;
        }
        return {
          date: d,
          pct: Math.round(sumPct / items.length),
          metCount
        };
      });

    return {
      anchorDateYMD,
      items,
      completedTodayCount: items.filter((i) => i.isCompletedToday).length,
      totalHabits: items.length,
      overallWeek: buildOverallSeries(days7),
      overallMonth: buildOverallSeries(days30)
    };
  },

  /* ==================== FINANZE PERSONALI ==================== */
  async getTransactions(filters = {}) {
    let rawList = await getAllRecords('transactions');

    if (filters.type && filters.type !== 'all') {
      rawList = rawList.filter((t) => t.type === filters.type);
    }
    if (filters.categoryId && filters.categoryId !== 'all') {
      rawList = rawList.filter((t) => t.categoryId === filters.categoryId);
    }
    if (filters.tripId) {
      rawList = rawList.filter((t) => t.tripId === filters.tripId);
    }

    let list;
    if (filters.rawOnly || (!filters.startDate && !filters.endDate)) {
      list = rawList.map((t) => ({
        ...t,
        masterId: t.id,
        occurrenceDate: t.date,
        isRecurring: isRecurringRule(t.recurrence)
      }));
    } else {
      list = expandEventsForRange(rawList, filters.startDate, filters.endDate);
    }

    return list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  },

  async getTransactionById(id) {
    return getRecordById('transactions', id);
  },

  async saveTransaction(input) {
    const type = input?.type === 'income' ? 'income' : 'expense';
    const date = input?.date;
    if (!isValidYMD(date)) throw new Error('Inserisci una data valida per il movimento.');

    let amountCents =
      input?.amountCents !== undefined
        ? Math.round(Number(input.amountCents))
        : eurosToCents(input?.amountEuros);

    if (Number.isNaN(amountCents) || amountCents <= 0) {
      throw new Error('Inserisci un importo positivo valido (es. 24,50).');
    }

    const recurrence = isRecurringRule(input?.recurrence) ? input.recurrence : 'none';
    const recurrenceInterval =
      recurrence !== 'none' ? normalizeRecurrenceInterval(input?.recurrenceInterval) : 1;
    const recurrenceUntil =
      recurrence !== 'none' && isValidYMD(input?.recurrenceUntil) ? input.recurrenceUntil : '';

    const saved = await upsertRecord('transactions', {
      id: input.id || undefined,
      type,
      amountCents,
      date,
      categoryId: input?.categoryId || 'cat-personal',
      description: String(input?.description || '').trim(),
      person: String(input?.person || '').trim().slice(0, 60),
      recurrence,
      recurrenceInterval,
      recurrenceUntil,
      tripId: input?.tripId || null
    });

    store.emit('data:changed', { entity: 'transactions', record: saved });
    return saved;
  },

  async getTransactionPeople() {
    const rawList = await getAllRecords('transactions');
    const set = new Set();
    for (const tx of rawList) {
      const p = String(tx.person || '').trim();
      if (p) set.add(p);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'it'));
  },

  async deleteTransaction(id) {
    await softDeleteRecord('transactions', id);
    store.emit('data:changed', { entity: 'transactions', deletedId: id });
    return true;
  },

  async importTransactionsFromCSV(csvText) {
    const parsed = parseTransactionsCSV(csvText);
    if (parsed.rows.length === 0) {
      throw new Error(parsed.errors[0] || 'Nessun movimento valido trovato nel CSV.');
    }

    const categories = await this.getCategories();
    const byLowerName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
    const fallbackCat = categories[0]?.id || 'cat-personal';

    for (const row of parsed.rows) {
      const catId =
        (row.categoryName && byLowerName.get(row.categoryName.toLowerCase())) || fallbackCat;
      await upsertRecord('transactions', {
        type: row.type,
        amountCents: row.amountCents,
        date: row.date,
        categoryId: catId,
        description: row.description,
        person: String(row.person || '').trim().slice(0, 60),
        recurrence: row.recurrence || 'none',
        recurrenceUntil: '',
        tripId: null
      });
    }

    store.emit('data:changed', { entity: 'transactions', source: 'csv-import' });
    return { importedCount: parsed.rows.length, warnings: parsed.errors };
  },

  async getFinanceAnalytics(monthFirstYMD = `${todayLocalISO().slice(0, 7)}-01`, filters = {}) {
    const dt = parseLocalDate(monthFirstYMD);
    const year = dt.getFullYear();
    const monthIdx = dt.getMonth(); // 0..11

    const padM = (m) => String(m + 1).padStart(2, '0');
    const lastDayOf = (y, m) =>
      `${y}-${padM(m)}-${String(new Date(y, m + 1, 0).getDate()).padStart(2, '0')}`;

    const monthStart = `${year}-${padM(monthIdx)}-01`;
    const monthEnd = lastDayOf(year, monthIdx);

    const prevFirst = addMonths(monthStart, -1);
    const prevDt = parseLocalDate(prevFirst);
    const prevStart = `${prevDt.getFullYear()}-${padM(prevDt.getMonth())}-01`;
    const prevEnd = lastDayOf(prevDt.getFullYear(), prevDt.getMonth());

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const scanStart = prevStart < yearStart ? prevStart : yearStart;

    const [rawTx, categoriesMap] = await Promise.all([
      getAllRecords('transactions'),
      this.getCategoriesMap()
    ]);

    const filteredRawTx =
      filters.person && filters.person !== 'all'
        ? rawTx.filter((t) => String(t.person || '').trim() === filters.person)
        : rawTx;

    const expanded = expandEventsForRange(filteredRawTx, scanStart, yearEnd);
    const activeDayYMD = isValidYMD(filters.dayYMD) ? filters.dayYMD : todayLocalISO();

    let monthIncomeCents = 0;
    let monthExpenseCents = 0;
    let dayIncomeCents = 0;
    let dayExpenseCents = 0;
    let prevMonthIncomeCents = 0;
    let prevMonthExpenseCents = 0;
    let yearIncomeCents = 0;
    let yearExpenseCents = 0;

    const catTotals = new Map();
    const personTotals = new Map();
    const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({
      monthIndex: idx,
      shortLabel: new Intl.DateTimeFormat('it-IT', { month: 'short' }).format(
        new Date(year, idx, 1)
      ),
      incomeCents: 0,
      expenseCents: 0,
      netCents: 0
    }));

    let monthTransactions = [];

    for (const tx of expanded) {
      const amt = Number(tx.amountCents || 0);
      const isInc = tx.type === 'income';

      if (tx.date >= yearStart && tx.date <= yearEnd) {
        if (isInc) yearIncomeCents += amt;
        else yearExpenseCents += amt;

        const mIdx = Number(tx.date.slice(5, 7)) - 1;
        if (monthBuckets[mIdx]) {
          if (isInc) monthBuckets[mIdx].incomeCents += amt;
          else monthBuckets[mIdx].expenseCents += amt;
          monthBuckets[mIdx].netCents =
            monthBuckets[mIdx].incomeCents - monthBuckets[mIdx].expenseCents;
        }
      }

      if (tx.date >= prevStart && tx.date <= prevEnd) {
        if (isInc) prevMonthIncomeCents += amt;
        else prevMonthExpenseCents += amt;
      }

      if (tx.date === activeDayYMD) {
        if (isInc) dayIncomeCents += amt;
        else dayExpenseCents += amt;
      }

      if (tx.date >= monthStart && tx.date <= monthEnd) {
        if (isInc) monthIncomeCents += amt;
        else {
          monthExpenseCents += amt;
          catTotals.set(tx.categoryId, (catTotals.get(tx.categoryId) || 0) + amt);
          const pName = String(tx.person || '').trim() || 'Non specificato';
          personTotals.set(pName, (personTotals.get(pName) || 0) + amt);
        }
        monthTransactions.push(tx);
      }
    }

    if (filters.type && filters.type !== 'all') {
      monthTransactions = monthTransactions.filter((t) => t.type === filters.type);
    }
    if (filters.categoryId && filters.categoryId !== 'all') {
      monthTransactions = monthTransactions.filter((t) => t.categoryId === filters.categoryId);
    }
    if (isValidYMD(filters.dayYMD)) {
      monthTransactions = monthTransactions.filter((t) => t.date === filters.dayYMD);
    }
    monthTransactions.sort((a, b) => b.date.localeCompare(a.date));

    const byPerson = [...personTotals.entries()]
      .map(([name, amountCents]) => ({
        name,
        amountCents,
        pct: monthExpenseCents > 0 ? Math.round((amountCents / monthExpenseCents) * 100) : 0
      }))
      .sort((a, b) => b.amountCents - a.amountCents);

    for (const [catId, cat] of categoriesMap.entries()) {
      if (Number(cat?.monthlyBudgetCents || 0) > 0 && !catTotals.has(catId)) {
        catTotals.set(catId, 0);
      }
    }

    const byCategory = [...catTotals.entries()]
      .map(([catId, amountCents]) => {
        const cat = categoriesMap.get(catId);
        const monthlyBudgetCents = Number(cat?.monthlyBudgetCents || 0);
        const budgetPct =
          monthlyBudgetCents > 0 ? Math.round((amountCents / monthlyBudgetCents) * 100) : null;
        return {
          categoryId: catId,
          name: cat?.name || 'Altro',
          color: cat?.color || '#C26D4F',
          amountCents,
          pct: monthExpenseCents > 0 ? Math.round((amountCents / monthExpenseCents) * 100) : 0,
          monthlyBudgetCents,
          budgetPct,
          overBudget: monthlyBudgetCents > 0 && amountCents > monthlyBudgetCents,
          nearBudget:
            monthlyBudgetCents > 0 &&
            amountCents <= monthlyBudgetCents &&
            budgetPct >= 80
        };
      })
      .sort((a, b) => b.amountCents - a.amountCents || b.monthlyBudgetCents - a.monthlyBudgetCents);

    const expenseDeltaPct =
      prevMonthExpenseCents > 0
        ? Math.round(((monthExpenseCents - prevMonthExpenseCents) / prevMonthExpenseCents) * 100)
        : null;

    return {
      year,
      monthStart,
      monthEnd,
      monthLabel: formatDateIT(monthStart, 'monthYear'),
      monthIncomeCents,
      monthExpenseCents,
      monthNetCents: monthIncomeCents - monthExpenseCents,
      prevMonthIncomeCents,
      prevMonthExpenseCents,
      prevMonthNetCents: prevMonthIncomeCents - prevMonthExpenseCents,
      expenseDeltaPct,
      yearIncomeCents,
      yearExpenseCents,
      yearNetCents: yearIncomeCents - yearExpenseCents,
      activeDayYMD,
      dayIncomeCents,
      dayExpenseCents,
      byCategory,
      byPerson,
      monthlySeries: monthBuckets,
      monthTransactions
    };
  },

  /* ==================== VIAGGI ==================== */
  async getTrips(filters = {}) {
    const todayYMD = todayLocalISO();
    const [rawTrips, allTx, allDocs] = await Promise.all([
      getAllRecords('trips'),
      getAllRecords('transactions'),
      getAllRecords('documents')
    ]);

    let enriched = rawTrips.map((tr) => {
      const tripExpenses = allTx.filter((t) => t.tripId === tr.id && t.type === 'expense');
      const spentCents = tripExpenses.reduce((sum, t) => sum + Number(t.amountCents || 0), 0);
      const budgetCents = Number(tr.budgetCents || 0);
      const tripDocs = allDocs.filter((d) => d.tripId === tr.id);

      return {
        ...tr,
        budgetCents,
        spentCents,
        remainingCents: budgetCents - spentCents,
        budgetPct: budgetCents > 0 ? Math.min(100, Math.round((spentCents / budgetCents) * 100)) : 0,
        linkedExpenses: tripExpenses,
        linkedDocs: tripDocs
      };
    });

    if (filters.filter === 'upcoming') {
      enriched = enriched.filter((t) => !t.endDate || t.endDate >= todayYMD);
    } else if (filters.filter === 'past') {
      enriched = enriched.filter((t) => t.endDate && t.endDate < todayYMD);
    }

    return enriched.sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')));
  },

  async getTripById(id) {
    if (!id) return null;
    const all = await this.getTrips({ filter: 'all' });
    return all.find((t) => t.id === id) || null;
  },

  async saveTrip(input) {
    const title = String(input?.title || '').trim();
    if (!title) throw new Error('Inserisci il nome o titolo del viaggio.');

    const startDate = isValidYMD(input?.startDate) ? input.startDate : todayLocalISO();
    const endDate = isValidYMD(input?.endDate) ? input.endDate : startDate;
    if (endDate < startDate) {
      throw new Error('La data di ritorno non può essere precedente alla partenza.');
    }

    let budgetCents = 0;
    if (input?.budgetCents !== undefined) {
      budgetCents = Math.max(0, Math.round(Number(input.budgetCents) || 0));
    } else if (input?.budgetEuros !== undefined && String(input.budgetEuros).trim() !== '') {
      const parsed = eurosToCents(input.budgetEuros);
      budgetCents = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    }

    const saved = await upsertRecord('trips', {
      id: input.id || undefined,
      title,
      destination: String(input?.destination || '').trim(),
      startDate,
      endDate,
      budgetCents,
      categoryId: input?.categoryId || 'cat-personal',
      bookingsText: String(input?.bookingsText || '').trim(),
      itineraryText: String(input?.itineraryText || '').trim(),
      notes: String(input?.notes || '').trim()
    });

    store.emit('data:changed', { entity: 'trips', record: saved });
    return saved;
  },

  async deleteTrip(id) {
    await softDeleteRecord('trips', id);
    store.emit('data:changed', { entity: 'trips', deletedId: id });
    return true;
  },

  /* ==================== ARCHIVIO DOCUMENTI ==================== */
  async getDocuments(filters = {}) {
    let list = await getAllRecords('documents');

    if (filters.categoryId && filters.categoryId !== 'all') {
      list = list.filter((d) => d.categoryId === filters.categoryId);
    }
    if (filters.tripId) {
      list = list.filter((d) => d.tripId === filters.tripId);
    }
    if (filters.projectId) {
      list = list.filter((d) => d.projectId === filters.projectId);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          (d.title || '').toLowerCase().includes(q) ||
          (d.description || '').toLowerCase().includes(q) ||
          (d.fileName || '').toLowerCase().includes(q) ||
          (d.tagsText || '').toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  },

  async getDocumentById(id) {
    return getRecordById('documents', id);
  },

  async getDocumentBlob(blobId) {
    if (!blobId) return null;
    return getRecordById('blobs', blobId);
  },

  async saveDocument(input) {
    const title = String(input?.title || '').trim();
    if (!title) throw new Error('Inserisci il titolo del documento.');

    const existing = input?.id ? await getRecordById('documents', input.id) : null;
    let blobId = existing?.blobId || null;
    let fileName = existing?.fileName || '';
    let mimeType = existing?.mimeType || '';
    let sizeBytes = Number(existing?.sizeBytes || 0);

    if (input?.removeAttachment && blobId) {
      await softDeleteRecord('blobs', blobId);
      blobId = null;
      fileName = '';
      mimeType = '';
      sizeBytes = 0;
    }

    if (input?.newAttachment) {
      const att = input.newAttachment;
      if (Number(att.sizeBytes) > MAX_ATTACHMENT_BYTES) {
        throw new Error("L'allegato supera il limite massimo consentito di 5 MB.");
      }
      if (blobId) {
        await softDeleteRecord('blobs', blobId);
      }
      const savedBlob = await upsertRecord('blobs', {
        fileName: String(att.fileName || 'allegato'),
        mimeType: String(att.mimeType || 'application/octet-stream'),
        sizeBytes: Number(att.sizeBytes || 0),
        dataUrl: String(att.dataUrl || '')
      });
      blobId = savedBlob.id;
      fileName = savedBlob.fileName;
      mimeType = savedBlob.mimeType;
      sizeBytes = savedBlob.sizeBytes;
    }

    const externalUrl = String(input?.externalUrl || '').trim();
    const storageType = blobId ? 'blob' : externalUrl ? 'external' : 'reference';

    const saved = await upsertRecord('documents', {
      id: input.id || undefined,
      title,
      categoryId: input?.categoryId || 'cat-personal',
      description: String(input?.description || '').trim(),
      tagsText: String(input?.tagsText || '').trim(),
      storageType,
      externalUrl,
      blobId,
      fileName,
      mimeType,
      sizeBytes,
      projectId: input?.projectId || null,
      tripId: input?.tripId || null
    });

    store.emit('data:changed', { entity: 'documents', record: saved });
    return saved;
  },

  async deleteDocument(id) {
    const existing = await getRecordById('documents', id);
    if (existing?.blobId) {
      await softDeleteRecord('blobs', existing.blobId);
    }
    await softDeleteRecord('documents', id);
    store.emit('data:changed', { entity: 'documents', deletedId: id });
    return true;
  },

  /* ==================== LISTA DELLA SPESA ==================== */
  async getShoppingItems(filters = {}) {
    let list = await getAllRecords('shopping_items');

    if (filters.category && filters.category !== 'all') {
      list = list.filter((item) => (item.category || 'Alimentari') === filters.category);
    }
    if (filters.checked === true) {
      list = list.filter((item) => Boolean(item.checked));
    } else if (filters.checked === false) {
      list = list.filter((item) => !item.checked);
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (item) =>
          (item.name || '').toLowerCase().includes(q) ||
          (item.note || '').toLowerCase().includes(q) ||
          (item.category || '').toLowerCase().includes(q) ||
          (item.addedBy || '').toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      const aDone = a.checked ? 1 : 0;
      const bDone = b.checked ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const catCmp = String(a.category || 'Alimentari').localeCompare(
        String(b.category || 'Alimentari'),
        'it'
      );
      if (catCmp !== 0) return catCmp;
      return String(a.name || '').localeCompare(String(b.name || ''), 'it');
    });
  },

  async getShoppingItemById(id) {
    return getRecordById('shopping_items', id);
  },

  async saveShoppingItem(input, { silent = false } = {}) {
    const name = String(input?.name || '').trim();
    if (!name) throw new Error('Inserisci il nome del prodotto.');

    const category = SHOPPING_CATEGORIES.includes(input?.category)
      ? input.category
      : 'Alimentari';
    const checked = Boolean(input?.checked);

    const saved = await upsertRecord('shopping_items', {
      id: input.id || undefined,
      name: name.slice(0, 120),
      quantity: String(input?.quantity ?? '').trim().slice(0, 30),
      unit: String(input?.unit ?? '').trim().slice(0, 30),
      note: String(input?.note ?? '').trim().slice(0, 200),
      category,
      addedBy: String(input?.addedBy ?? '').trim().slice(0, 50),
      checked,
      checkedAt: checked ? input?.checkedAt || nowISO() : null
    });

    if (!silent) {
      store.emit('data:changed', { entity: 'shopping_items', record: saved });
    }
    return saved;
  },

  async addShoppingItemsBatch(rawTextOrItems, options = {}) {
    const parsed = Array.isArray(rawTextOrItems)
      ? rawTextOrItems
      : parseShoppingQuickInput(rawTextOrItems);

    if (parsed.length === 0) {
      throw new Error('Inserisci almeno un prodotto da aggiungere alla lista.');
    }

    const created = [];
    for (const entry of parsed) {
      if (!entry?.name || !String(entry.name).trim()) continue;
      const saved = await this.saveShoppingItem(
        {
          name: entry.name,
          quantity: entry.quantity ?? '',
          unit: entry.unit ?? '',
          note: entry.note ?? '',
          category: entry.category || options.category || 'Alimentari',
          addedBy: entry.addedBy || options.addedBy || '',
          checked: false
        },
        { silent: true }
      );
      created.push(saved);
    }

    if (created.length > 0) {
      store.emit('data:changed', { entity: 'shopping_items', batchCount: created.length });
    }
    return created;
  },

  async toggleShoppingItemChecked(id) {
    const item = await getRecordById('shopping_items', id);
    if (!item) return null;
    const nextChecked = !item.checked;
    const saved = await upsertRecord('shopping_items', {
      ...item,
      checked: nextChecked,
      checkedAt: nextChecked ? nowISO() : null
    });
    store.emit('data:changed', { entity: 'shopping_items', record: saved });
    return saved;
  },

  async deleteShoppingItem(id) {
    await softDeleteRecord('shopping_items', id);
    store.emit('data:changed', { entity: 'shopping_items', deletedId: id });
    return true;
  },

  async archiveCheckedShoppingItems(customTitle = '') {
    const checkedItems = await this.getShoppingItems({ checked: true });
    if (checkedItems.length === 0) {
      throw new Error('Non ci sono prodotti acquistati da archiviare.');
    }

    const completedAt = nowISO();
    const title =
      String(customTitle || '').trim() || `Spesa del ${formatDateIT(todayLocalISO())}`;
    const itemsSnapshot = checkedItems.map((it) => ({
      name: it.name,
      quantity: it.quantity || '',
      unit: it.unit || '',
      note: it.note || '',
      category: it.category || 'Alimentari',
      addedBy: it.addedBy || ''
    }));

    const historyRecord = await upsertRecord('shopping_history', {
      title,
      completedAt,
      totalCount: itemsSnapshot.length,
      itemsSnapshot
    });

    for (const it of checkedItems) {
      await softDeleteRecord('shopping_items', it.id);
    }

    store.emit('data:changed', { entity: 'shopping_items', archivedHistoryId: historyRecord.id });
    return historyRecord;
  },

  async clearCheckedShoppingItems() {
    const checkedItems = await this.getShoppingItems({ checked: true });
    for (const it of checkedItems) {
      await softDeleteRecord('shopping_items', it.id);
    }
    if (checkedItems.length > 0) {
      store.emit('data:changed', { entity: 'shopping_items', clearedCount: checkedItems.length });
    }
    return checkedItems.length;
  },

  async getShoppingHistory() {
    const list = await getAllRecords('shopping_history');
    return list.sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));
  },

  async restoreShoppingHistoryToActive(historyId) {
    const hist = await getRecordById('shopping_history', historyId);
    if (!hist || !Array.isArray(hist.itemsSnapshot)) {
      throw new Error('Lista storica non trovata.');
    }
    const currentPending = await this.getShoppingItems({ checked: false });
    const existingNames = new Set(currentPending.map((x) => x.name.toLowerCase()));
    const toAdd = hist.itemsSnapshot.filter((x) => !existingNames.has(String(x.name || '').toLowerCase()));
    if (toAdd.length === 0) {
      return [];
    }
    return this.addShoppingItemsBatch(toAdd);
  },

  async deleteShoppingHistory(id) {
    await softDeleteRecord('shopping_history', id);
    store.emit('data:changed', { entity: 'shopping_history', deletedId: id });
    return true;
  },

  /* ==================== RIEPILOGO DASHBOARD ==================== */
  async getDashboardSnapshot(todayYMD = todayLocalISO()) {
    const horizonEnd = addDays(todayYMD, 7);
    const monthStart = `${todayYMD.slice(0, 7)}-01`;
    const monthEnd = addDays(monthStart, 45);

    const [
      categoriesMap,
      todayEvents,
      weekEvents,
      calEvents,
      allTasks,
      allNotes,
      activeProjects,
      habitsAnalytics,
      financeAnalytics,
      todayDiary,
      lastBackupAt,
      pendingShopping,
      next30Events
    ] = await Promise.all([
      this.getCategoriesMap(),
      this.getEvents({ date: todayYMD }),
      this.getEvents({ startDate: addDays(todayYMD, 1), endDate: horizonEnd, includeCompleted: false }),
      this.getEvents({ startDate: addDays(todayYMD, -15), endDate: monthEnd }),
      this.getTasks(),
      this.getNotes({ type: 'note' }),
      this.getProjects({ status: 'active' }),
      this.getHabitsAnalytics(todayYMD),
      this.getFinanceAnalytics(monthStart),
      this.getDiaryEntryByDate(todayYMD),
      getMeta('lastBackupAt'),
      this.getShoppingItems({ checked: false }),
      this.getEvents({ startDate: todayYMD, endDate: addDays(todayYMD, 30), includeCompleted: false })
    ]);

    const upcomingSpecialEvents = next30Events
      .filter((e) => ['deadline', 'birthday', 'anniversary'].includes(e.eventKind))
      .slice(0, 6);

    const pendingTasks = allTasks.filter((t) => t.status !== 'done');
    const overdueOrTodayTasks = pendingTasks.filter(
      (t) => t.dueDate && t.dueDate <= todayYMD
    );

    const reminderWindowEnd = addDays(todayYMD, 2);
    const imminentEventReminders = [...todayEvents, ...weekEvents].filter(
      (e) => !e.isCompleted && Number(e.reminderMin) > 0 && e.date <= reminderWindowEnd
    );

    const markedDates = new Set();
    for (const ev of calEvents) markedDates.add(ev.date);
    for (const t of pendingTasks) {
      if (t.dueDate) markedDates.add(t.dueDate);
    }

    const pinnedNotes = allNotes.filter((n) => n.pinned).slice(0, 4);
    const recentNotes = pinnedNotes.length > 0 ? pinnedNotes : allNotes.slice(0, 4);

    return {
      todayYMD,
      categoriesMap,
      todayEvents,
      upcomingEvents: weekEvents.slice(0, 5),
      imminentEventReminders: imminentEventReminders.slice(0, 5),
      pendingTasks: pendingTasks.slice(0, 6),
      totalPendingTasks: pendingTasks.length,
      overdueOrTodayCount: overdueOrTodayTasks.length,
      overdueOrTodayTasks: overdueOrTodayTasks.slice(0, 4),
      recentNotes,
      totalNotes: allNotes.length,
      activeProjects: activeProjects.slice(0, 4),
      totalActiveProjects: activeProjects.length,
      habitsCompletedToday: habitsAnalytics.completedTodayCount,
      totalHabits: habitsAnalytics.totalHabits,
      habitsItems: habitsAnalytics.items,
      financeMonth: {
        monthLabel: financeAnalytics.monthLabel,
        incomeCents: financeAnalytics.monthIncomeCents,
        expenseCents: financeAnalytics.monthExpenseCents,
        netCents: financeAnalytics.monthNetCents,
        topCategories: financeAnalytics.byCategory.slice(0, 3)
      },
      todayDiary,
      markedDates,
      lastBackupAt,
      shoppingItems: pendingShopping.slice(0, 6),
      totalShoppingPending: pendingShopping.length,
      upcomingSpecialEvents
    };
  },

  /* ==================== MODELLI CHECKLIST RIUTILIZZABILI ==================== */
  getChecklistTemplates() {
    const defaults = [
      {
        id: 'tpl-viaggio',
        name: '✈️ Valigia e Partenza Viaggio',
        builtin: true,
        items: [
          'Controlla documenti di identità / passaporto',
          'Prepara caricabatterie e adattatori',
          'Prepara farmaci essenziali',
          'Verifica biglietti, prenotazioni e check-in',
          'Chiudi gas, finestre e controllo casa'
        ]
      },
      {
        id: 'tpl-mensile',
        name: '🏠 Controlli Mensili Casa e Spese',
        builtin: true,
        items: [
          'Verifica bollette e scadenze del mese',
          'Controlla bilancio spese in Finanze Personali',
          'Esporta copia di backup JSON di sicurezza',
          'Controlla scadenze documenti importanti'
        ]
      },
      {
        id: 'tpl-settimana',
        name: '🗓️ Pianificazione Inizio Settimana',
        builtin: true,
        items: [
          'Rivedi appuntamenti della settimana in Agenda',
          'Definisci le 3 priorità principali',
          'Prepara lista della spesa settimanale'
        ]
      }
    ];
    try {
      const raw = localStorage.getItem('mdp_checklist_templates_v1');
      const custom = raw ? JSON.parse(raw) : [];
      return Array.isArray(custom) ? [...defaults, ...custom] : defaults;
    } catch (_) {
      return defaults;
    }
  },

  saveCustomChecklistTemplate(name, rawItems) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Inserisci il nome del modello.');
    const items = (Array.isArray(rawItems) ? rawItems : String(rawItems || '').split(/\r?\n/))
      .map((x) => String(x || '').trim())
      .filter(Boolean);
    if (items.length === 0) throw new Error('Inserisci almeno una voce nella checklist.');

    const existingCustom = this.getChecklistTemplates().filter((t) => !t.builtin);
    const tpl = {
      id: `tpl-custom-${Date.now()}`,
      name: cleanName.slice(0, 80),
      builtin: false,
      items: items.slice(0, 40)
    };
    existingCustom.push(tpl);
    try {
      localStorage.setItem('mdp_checklist_templates_v1', JSON.stringify(existingCustom));
    } catch (_) {}
    return tpl;
  },

  deleteCustomChecklistTemplate(templateId) {
    const existingCustom = this.getChecklistTemplates().filter(
      (t) => !t.builtin && t.id !== templateId
    );
    try {
      localStorage.setItem('mdp_checklist_templates_v1', JSON.stringify(existingCustom));
    } catch (_) {}
    return true;
  },

  async applyChecklistTemplate(templateId, { categoryId = 'cat-personal', horizon = 'daily', dueDate = '' } = {}) {
    const tpl = this.getChecklistTemplates().find((t) => t.id === templateId);
    if (!tpl) throw new Error('Modello checklist non trovato.');
    const created = [];
    for (const itemTitle of tpl.items) {
      const saved = await this.saveTask({
        title: itemTitle,
        categoryId,
        horizon,
        dueDate,
        priority: 'medium'
      });
      created.push(saved);
    }
    return created;
  },

  /* ==================== DASHBOARD PERSONALIZZABILE ==================== */
  getDashboardWidgetPrefs() {
    const defaults = {
      agenda: true,
      todo: true,
      shopping: true,
      projects: true,
      calendar: true,
      habits: true,
      finance: true,
      notes: true
    };
    try {
      const raw = localStorage.getItem('mdp_dashboard_widgets');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return { ...defaults, ...parsed };
    } catch (_) {
      return defaults;
    }
  },

  saveDashboardWidgetPrefs(prefs) {
    const merged = { ...this.getDashboardWidgetPrefs(), ...(prefs || {}) };
    try {
      localStorage.setItem('mdp_dashboard_widgets', JSON.stringify(merged));
    } catch (_) {}
    store.emit('state:changed', store.getState());
    return merged;
  },

  /* ==================== RICERCA GLOBALE TRASVERSALE ==================== */
  async globalSearch(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [];

    const [events, tasks, projects, notesAndDiary, transactions, trips, documents, shoppingItems] =
      await Promise.all([
        this.getEvents({ rawOnly: true }),
        this.getTasks(),
        this.getProjects({ status: 'all' }),
        this.getNotes({ type: 'all' }),
        this.getTransactions({ rawOnly: true }),
        this.getTrips({ filter: 'all' }),
        this.getDocuments(),
        this.getShoppingItems()
      ]);

    const hits = [];

    for (const ev of events) {
      if (
        (ev.title || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.description || '').toLowerCase().includes(q)
      ) {
        hits.push({
          kind: 'event',
          icon: '📅',
          sectionLabel: 'Agenda',
          id: ev.id,
          title: ev.title,
          subtitle: `${formatDateIT(ev.date)} · ${ev.startTime || ''}${ev.location ? ` · ${ev.location}` : ''}`,
          route: '#/agenda',
          date: ev.date
        });
      }
    }

    for (const tk of tasks) {
      if (
        (tk.title || '').toLowerCase().includes(q) ||
        (tk.description || '').toLowerCase().includes(q)
      ) {
        hits.push({
          kind: 'task',
          icon: '✓',
          sectionLabel: 'Attività To-Do',
          id: tk.id,
          title: tk.title,
          subtitle: tk.dueDate ? `Scadenza: ${formatDateIT(tk.dueDate)}` : 'Attività in elenco',
          route: '#/todo'
        });
      }
    }

    for (const pr of projects) {
      if (
        (pr.title || '').toLowerCase().includes(q) ||
        (pr.description || '').toLowerCase().includes(q)
      ) {
        hits.push({
          kind: 'project',
          icon: '🎯',
          sectionLabel: 'Obiettivi e Progetti',
          id: pr.id,
          title: pr.title,
          subtitle: `Avanzamento ${pr.computedProgress}%${pr.deadline ? ` · Scadenza ${formatDateIT(pr.deadline)}` : ''}`,
          route: '#/projects'
        });
      }
    }

    for (const n of notesAndDiary) {
      if (
        (n.title || '').toLowerCase().includes(q) ||
        (n.content || '').toLowerCase().includes(q)
      ) {
        const isDiary = n.type === 'diary';
        hits.push({
          kind: isDiary ? 'diary' : 'note',
          icon: isDiary ? '📖' : '📝',
          sectionLabel: isDiary ? 'Diario Giornaliero' : 'Note e Appunti',
          id: n.id,
          title: n.title,
          subtitle: (n.content || '').slice(0, 90),
          route: '#/notes'
        });
      }
    }

    for (const tx of transactions) {
      if ((tx.description || '').toLowerCase().includes(q)) {
        const eur = (Number(tx.amountCents || 0) / 100).toFixed(2).replace('.', ',');
        hits.push({
          kind: 'transaction',
          icon: '💶',
          sectionLabel: 'Finanze Personali',
          id: tx.id,
          title: tx.description || 'Movimento',
          subtitle: `${formatDateIT(tx.date)} · ${tx.type === 'income' ? '+' : '−'}${eur} €`,
          route: '#/finance',
          date: tx.date
        });
      }
    }

    for (const tr of trips) {
      if (
        (tr.title || '').toLowerCase().includes(q) ||
        (tr.destination || '').toLowerCase().includes(q) ||
        (tr.bookingsText || '').toLowerCase().includes(q) ||
        (tr.itineraryText || '').toLowerCase().includes(q) ||
        (tr.notes || '').toLowerCase().includes(q)
      ) {
        hits.push({
          kind: 'trip',
          icon: '✈️',
          sectionLabel: 'Viaggi',
          id: tr.id,
          title: tr.title,
          subtitle: `${tr.destination ? `${tr.destination} · ` : ''}${formatDateIT(tr.startDate)}`,
          route: '#/trips'
        });
      }
    }

    for (const doc of documents) {
      if (
        (doc.title || '').toLowerCase().includes(q) ||
        (doc.description || '').toLowerCase().includes(q) ||
        (doc.fileName || '').toLowerCase().includes(q) ||
        (doc.tagsText || '').toLowerCase().includes(q)
      ) {
        hits.push({
          kind: 'document',
          icon: '🗂️',
          sectionLabel: 'Archivio Documenti',
          id: doc.id,
          title: doc.title,
          subtitle: doc.fileName || doc.tagsText || (doc.description || '').slice(0, 80),
          route: '#/archive'
        });
      }
    }

    for (const item of shoppingItems) {
      if (
        (item.name || '').toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
      ) {
        const qtyStr = [item.quantity, item.unit].filter(Boolean).join(' ');
        hits.push({
          kind: 'shopping',
          icon: '🛒',
          sectionLabel: 'Lista della Spesa',
          id: item.id,
          title: item.name,
          subtitle: `${item.category || 'Alimentari'}${qtyStr ? ` · ${qtyStr}` : ''}${item.checked ? ' · Acquistato' : ''}`,
          route: '#/shopping'
        });
      }
    }

    return hits.slice(0, 35);
  }
};

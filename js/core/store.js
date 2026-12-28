import { todayLocalISO } from './utils.js';

/**
 * Event Bus e stato di navigazione/UI condiviso.
 */
const listeners = new Map();

const state = {
  selectedDate: todayLocalISO(),
  agendaMode: 'month',         // 'year' | 'month' | 'week' | 'day'
  agendaCategory: 'all',
  agendaKind: 'all',           // 'all' | 'appointment' | 'deadline' | 'birthday' | 'anniversary'
  agendaShowCompleted: true,
  todoHorizon: 'all',          // 'all' | 'daily' | 'weekly' | 'monthly'
  todoStatus: 'pending',       // 'all' | 'pending' | 'done'
  todoCategory: 'all',
  todoProject: 'all',
  todoSearch: '',
  notesTab: 'notes',           // 'notes' | 'diary' | 'archive' | 'trash'
  diaryDate: todayLocalISO(),
  notesCategory: 'all',
  notesFilter: 'all',          // 'all' | 'pinned' | 'linked' | 'checklist' | 'meeting'
  notesTag: 'all',
  notesSearch: '',
  projectsStatus: 'active',    // 'active' | 'all' | 'completed'
  habitsDate: todayLocalISO(),
  habitsPeriod: 'week',        // 'week' | 'month'
  financeMonthYMD: `${todayLocalISO().slice(0, 7)}-01`,
  financeType: 'all',          // 'all' | 'income' | 'expense'
  financeCategory: 'all',
  financePerson: 'all',
  financeDay: '',              // '' | 'YYYY-MM-DD'
  tripsFilter: 'all',          // 'all' | 'upcoming' | 'past'
  archiveCategory: 'all',
  archiveSearch: '',
  shoppingTab: 'active',       // 'active' | 'history'
  shoppingCategory: 'all',
  shoppingSearch: ''
};

export const store = {
  getState() {
    return { ...state };
  },

  setState(patch, silent = false) {
    Object.assign(state, patch);
    if (!silent) {
      this.emit('state:changed', this.getState());
    }
  },

  on(eventName, callback) {
    if (!listeners.has(eventName)) {
      listeners.set(eventName, new Set());
    }
    listeners.get(eventName).add(callback);
    return () => listeners.get(eventName)?.delete(callback);
  },

  emit(eventName, payload) {
    const group = listeners.get(eventName);
    if (!group) return;
    for (const fn of group) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[Store] Errore listener su "${eventName}":`, err);
      }
    }
  }
};

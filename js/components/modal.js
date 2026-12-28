import { centsToInputEuros } from '../core/csv.js';
import {
  aiAnalyzeMeeting,
  aiAskAcrossNotes,
  aiOrganizeNote,
  hasGeminiApiKey
} from '../core/geminiClient.js';
import { parseNaturalInput } from '../core/nlParser.js';
import {
  downloadEventICS,
  openEventInGoogleCalendar,
  REMINDER_OPTIONS
} from '../core/notifications.js';
import {
  normalizeRecurrenceInterval,
  RECURRENCE_LABELS
} from '../core/recurrence.js';
import {
  bindVoiceFieldControls,
  renderVoiceFieldControls,
  stopAllVoiceActivity
} from '../core/speech.js';
import { store } from '../core/store.js';
import {
  escapeHTML,
  formatDateIT,
  formatDateTimeIT,
  todayLocalISO
} from '../core/utils.js';
import {
  DIARY_MOODS,
  EVENT_KINDS,
  MAX_ATTACHMENT_BYTES,
  SHOPPING_CATEGORIES,
  plannerService
} from '../services/plannerService.js';
import { showToast } from './toast.js';

const WARM_HABIT_COLORS = [
  '#C26D4F',
  '#6E8B74',
  '#5F7F88',
  '#6A8D9B',
  '#C69249',
  '#A6786D',
  '#8C735B'
];

let activeKeyHandler = null;
let activeClickHandler = null;
let activeOnCloseCallback = null;

export function closeModal() {
  stopAllVoiceActivity();
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';

  if (activeClickHandler) {
    root.removeEventListener('click', activeClickHandler);
    activeClickHandler = null;
  }
  if (activeKeyHandler) {
    document.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
  if (typeof activeOnCloseCallback === 'function') {
    const cb = activeOnCloseCallback;
    activeOnCloseCallback = null;
    try {
      cb();
    } catch (_) {}
  }
}

export function openModal({ title, bodyHTML, footerHTML = '', size = 'md', onMount, onClose }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  closeModal();
  activeOnCloseCallback = typeof onClose === 'function' ? onClose : null;

  root.innerHTML = `
    <div class="modal-dialog ${size === 'lg' ? 'modal-lg' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-heading">
      <div class="modal-header">
        <h2 class="modal-title" id="modal-heading">${escapeHTML(title)}</h2>
        <button type="button" class="btn-icon-only" data-modal-close aria-label="Chiudi finestra">✕</button>
      </div>
      <div class="modal-body">${bodyHTML}</div>
      ${footerHTML ? `<div class="modal-footer">${footerHTML}</div>` : ''}
    </div>
  `;

  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');

  activeClickHandler = (e) => {
    if (e.target === root || e.target.closest('[data-modal-close]')) {
      closeModal();
    }
  };
  root.addEventListener('click', activeClickHandler);

  activeKeyHandler = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  document.addEventListener('keydown', activeKeyHandler);

  const dialogEl = root.querySelector('.modal-dialog');
  bindVoiceFieldControls(dialogEl);

  if (typeof onMount === 'function') {
    onMount(dialogEl);
  }

  const firstInput = root.querySelector('input, select, textarea, button:not([data-modal-close])');
  if (firstInput) firstInput.focus();
}

export function confirmModal({ title, message, confirmLabel = 'Conferma', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      activeOnCloseCallback = null;
      closeModal();
      resolve(val);
    };

    openModal({
      title,
      bodyHTML: `<p style="line-height:1.6;">${escapeHTML(message)}</p>`,
      footerHTML: `
        <button type="button" class="btn btn-secondary" id="confirm-cancel">Annulla</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${escapeHTML(confirmLabel)}</button>
      `,
      onClose() {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
      onMount(dialog) {
        dialog.querySelector('#confirm-cancel')?.addEventListener('click', () => finish(false));
        dialog.querySelector('#confirm-ok')?.addEventListener('click', () => finish(true));
      }
    });
  });
}

/* ==================== MENU SEZIONI MOBILE ==================== */
export function openMobileSectionsModal() {
  const sections = [
    { hash: '#/dashboard', icon: '🏠', label: 'Dashboard' },
    { hash: '#/agenda', icon: '📅', label: 'Agenda e Calendario' },
    { hash: '#/todo', icon: '✓', label: 'Attività (To-Do)' },
    { hash: '#/shopping', icon: '🛒', label: 'Lista della Spesa' },
    { hash: '#/projects', icon: '🎯', label: 'Obiettivi e Progetti' },
    { hash: '#/habits', icon: '🌿', label: 'Abitudini e Benessere' },
    { hash: '#/finance', icon: '💶', label: 'Finanze Personali' },
    { hash: '#/notes', icon: '📖', label: 'Diario e Note' },
    { hash: '#/trips', icon: '✈️', label: 'Viaggi' },
    { hash: '#/archive', icon: '🗂️', label: 'Archivio Documenti' },
    { hash: '#/settings', icon: '⚙️', label: 'Backup e Opzioni' },
    { hash: '#/guide', icon: '📘', label: 'Manuale e Guida' }
  ];

  openModal({
    title: 'Tutte le Sezioni',
    bodyHTML: `
      <div class="item-list">
        ${sections
          .map(
            (s) => `
          <a href="${s.hash}" class="cat-row" data-jump-sec style="padding:12px 14px;font-weight:600;">
            <span>${s.icon} &nbsp;${escapeHTML(s.label)}</span>
            <span style="color:var(--text-muted);">›</span>
          </a>
        `
          )
          .join('')}
      </div>
    `,
    onMount(dialog) {
      dialog.querySelectorAll('[data-jump-sec]').forEach((a) => {
        a.addEventListener('click', () => closeModal());
      });
    }
  });
}

/* ==================== SELETTORE RAPIDO (+) ==================== */
export function openQuickAddModal(defaultDate = todayLocalISO()) {
  openModal({
    title: 'Aggiungi al Planner',
    bodyHTML: `
      <div class="quick-picker-grid">
        <button type="button" class="quick-picker-btn" data-pick="event">
          <span style="font-size:1.5rem;">📅</span>
          <span>Appuntamento</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="task">
          <span style="font-size:1.5rem;">✓</span>
          <span>Attività To-Do</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="shopping">
          <span style="font-size:1.5rem;">🛒</span>
          <span>Lista Spesa</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="note">
          <span style="font-size:1.5rem;">📝</span>
          <span>Nota rapida</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="diary">
          <span style="font-size:1.5rem;">📖</span>
          <span>Pagina Diario</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="project">
          <span style="font-size:1.5rem;">🎯</span>
          <span>Obiettivo</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="finance">
          <span style="font-size:1.5rem;">💶</span>
          <span>Spesa / Entrata</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="trip">
          <span style="font-size:1.5rem;">✈️</span>
          <span>Viaggio</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="document">
          <span style="font-size:1.5rem;">🗂️</span>
          <span>Documento</span>
        </button>
        <button type="button" class="quick-picker-btn" data-pick="habit">
          <span style="font-size:1.5rem;">🌿</span>
          <span>Abitudine</span>
        </button>
      </div>
    `,
    onMount(dialog) {
      dialog.querySelector('[data-pick="event"]')?.addEventListener('click', () => {
        openEventModal({ date: defaultDate });
      });
      dialog.querySelector('[data-pick="task"]')?.addEventListener('click', () => {
        openTaskModal({ dueDate: defaultDate });
      });
      dialog.querySelector('[data-pick="shopping"]')?.addEventListener('click', () => {
        openShoppingItemModal({});
      });
      dialog.querySelector('[data-pick="note"]')?.addEventListener('click', () => {
        openNoteModal({});
      });
      dialog.querySelector('[data-pick="diary"]')?.addEventListener('click', async () => {
        const existing = await plannerService.getDiaryEntryByDate(defaultDate);
        openDiaryModal(existing || { date: defaultDate });
      });
      dialog.querySelector('[data-pick="project"]')?.addEventListener('click', () => {
        openProjectModal({});
      });
      dialog.querySelector('[data-pick="finance"]')?.addEventListener('click', () => {
        openTransactionModal({ date: defaultDate });
      });
      dialog.querySelector('[data-pick="trip"]')?.addEventListener('click', () => {
        openTripModal({ startDate: defaultDate, endDate: defaultDate });
      });
      dialog.querySelector('[data-pick="document"]')?.addEventListener('click', () => {
        openDocumentModal({});
      });
      dialog.querySelector('[data-pick="habit"]')?.addEventListener('click', () => {
        openHabitModal({});
      });
    }
  });
}

/* ==================== MODALE APPUNTAMENTO ==================== */
export async function openEventModal(initial = {}) {
  const targetId = initial.masterId || initial.id || null;
  const masterRecord = targetId ? await plannerService.getEventById(targetId) : null;
  const src = masterRecord || initial;

  const [categories, projects, linkedNotes] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getProjects({ status: 'all' }),
    targetId ? plannerService.getNotes({ linkedEventId: targetId }) : Promise.resolve([])
  ]);

  const isEdit = Boolean(targetId && masterRecord);

  const ev = {
    title: src.title || '',
    date: src.date || todayLocalISO(),
    startTime: src.startTime || '09:00',
    durationMin: src.durationMin || 60,
    eventKind: EVENT_KINDS[src.eventKind] ? src.eventKind : 'appointment',
    originYear: src.originYear || '',
    location: src.location || '',
    description: src.description || '',
    categoryId: src.categoryId || categories[0]?.id || 'cat-personal',
    projectId: src.projectId || '',
    recurrence: src.recurrence || 'none',
    recurrenceInterval: normalizeRecurrenceInterval(src.recurrenceInterval),
    recurrenceUntil: src.recurrenceUntil || '',
    reminderMin: Number(src.reminderMin ?? 0),
    isCompleted: Boolean(src.isCompleted)
  };

  openModal({
    title: isEdit ? 'Modifica appuntamento' : 'Nuovo appuntamento',
    size: 'lg',
    bodyHTML: `
      <form id="event-form" class="form-grid">
        <div class="form-field">
          <div class="field-label-bar">
            <label for="ev-title">Titolo *</label>
            ${renderVoiceFieldControls('ev-title', { showListen: false })}
          </div>
          <input id="ev-title" class="input" type="text" required maxlength="140" value="${escapeHTML(ev.title)}" placeholder="Es. Visita medica, Bollo auto, Compleanno Marco...">
          <div class="voice-live-status" data-voice-status="ev-title"></div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="ev-kind">Tipo</label>
            <select id="ev-kind" class="select">
              ${Object.values(EVENT_KINDS)
                .map(
                  (k) =>
                    `<option value="${k.id}" ${k.id === ev.eventKind ? 'selected' : ''}>${k.icon} ${escapeHTML(k.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field" id="ev-origin-year-wrap" style="display:${ev.eventKind === 'birthday' || ev.eventKind === 'anniversary' ? 'block' : 'none'};">
            <label for="ev-origin-year">Anno di nascita / inizio (opzionale)</label>
            <input id="ev-origin-year" class="input" type="number" min="1900" max="2100" step="1" value="${escapeHTML(ev.originYear)}" placeholder="Es. 1985">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="ev-date">Data ${ev.recurrence !== 'none' ? 'iniziale *' : '*'}</label>
            <input id="ev-date" class="input" type="date" required value="${escapeHTML(ev.date)}">
          </div>
          <div class="form-field">
            <label for="ev-time">Ora di inizio</label>
            <input id="ev-time" class="input" type="time" value="${escapeHTML(ev.startTime)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="ev-duration">Durata (minuti)</label>
            <input id="ev-duration" class="input" type="number" min="5" max="1440" step="5" value="${Number(ev.durationMin)}">
          </div>
          <div class="form-field">
            <label for="ev-category">Categoria</label>
            <select id="ev-category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === ev.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="ev-recurrence">Ricorrenza</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <select id="ev-recurrence" class="select" style="flex:1;">
                <option value="none" ${ev.recurrence === 'none' ? 'selected' : ''}>Nessuna</option>
                <option value="daily" ${ev.recurrence === 'daily' ? 'selected' : ''}>Giorni</option>
                <option value="weekly" ${ev.recurrence === 'weekly' ? 'selected' : ''}>Settimane</option>
                <option value="monthly" ${ev.recurrence === 'monthly' ? 'selected' : ''}>Mesi</option>
                <option value="yearly" ${ev.recurrence === 'yearly' ? 'selected' : ''}>Anni</option>
              </select>
              <div id="ev-rec-interval-wrap" style="display:${ev.recurrence !== 'none' ? 'flex' : 'none'};align-items:center;gap:6px;flex-shrink:0;">
                <span style="font-size:0.84rem;color:var(--text-secondary);">ogni</span>
                <input id="ev-recurrence-interval" class="input" type="number" min="1" max="99" step="1" value="${ev.recurrenceInterval}" style="width:66px;text-align:center;" aria-label="Ogni quanti periodi">
              </div>
            </div>
          </div>
          <div class="form-field">
            <label for="ev-until">Fine ricorrenza (opzionale)</label>
            <input id="ev-until" class="input" type="date" value="${escapeHTML(ev.recurrenceUntil)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="ev-reminder">Promemoria</label>
            <select id="ev-reminder" class="select">
              ${REMINDER_OPTIONS.map(
                (opt) =>
                  `<option value="${opt.value}" ${opt.value === ev.reminderMin ? 'selected' : ''}>${escapeHTML(opt.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="ev-project">Obiettivo collegato (opzionale)</label>
            <select id="ev-project" class="select">
              <option value="">— Nessun obiettivo —</option>
              ${projects
                .map(
                  (p) =>
                    `<option value="${escapeHTML(p.id)}" ${p.id === ev.projectId ? 'selected' : ''}>${escapeHTML(p.title)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="ev-location">Luogo</label>
          <input id="ev-location" class="input" type="text" maxlength="140" value="${escapeHTML(ev.location)}" placeholder="Es. Studio, Online, Ufficio...">
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="ev-desc">Descrizione / Dettagli</label>
            ${renderVoiceFieldControls('ev-desc', { showListen: true })}
          </div>
          <textarea id="ev-desc" class="textarea" placeholder="Annotazioni sull'appuntamento (puoi anche dettare con la voce)...">${escapeHTML(ev.description)}</textarea>
          <div class="voice-live-status" data-voice-status="ev-desc"></div>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.92rem;">
            <input id="ev-completed" type="checkbox" ${ev.isCompleted ? 'checked' : ''}>
            <span>Segna appuntamento come completato</span>
          </label>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-ev-gcal" title="Apri questo evento in Google Calendar (mobile e PC)">📅 Google Calendar</button>
            ${
              isEdit
                ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-ev-ics" title="Esporta promemoria per calendario/sveglia di sistema">⏰ Sveglia (.ics)</button>`
                : ''
            }
          </div>
        </div>

        ${
          isEdit
            ? `
          <div style="border-top:1px solid var(--border-subtle);padding-top:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <strong style="font-size:0.88rem;">Note associate (${linkedNotes.length})</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-add-linked-note">+ Associa nota</button>
            </div>
            ${
              linkedNotes.length
                ? `<div class="item-list">${linkedNotes
                    .map(
                      (n) =>
                        `<div class="cat-row" data-open-note="${escapeHTML(n.id)}" style="cursor:pointer;">
                          <span>📝 ${escapeHTML(n.title)}</span>
                          <span style="font-size:0.78rem;color:var(--text-muted);">Apri ›</span>
                        </div>`
                    )
                    .join('')}</div>`
                : `<p style="font-size:0.83rem;color:var(--text-muted);">Nessuna nota collegata a questo appuntamento.</p>`
            }
          </div>
        `
            : ''
        }
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-ev-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="event-form" class="btn btn-primary">Salva appuntamento</button>
    `,
    onMount(dialog) {
      const evRecSelect = dialog.querySelector('#ev-recurrence');
      const evRecWrap = dialog.querySelector('#ev-rec-interval-wrap');
      evRecSelect?.addEventListener('change', () => {
        if (evRecWrap) evRecWrap.style.display = evRecSelect.value !== 'none' ? 'flex' : 'none';
      });

      const evKindSelect = dialog.querySelector('#ev-kind');
      const evOriginWrap = dialog.querySelector('#ev-origin-year-wrap');
      const evRemSelect = dialog.querySelector('#ev-reminder');
      evKindSelect?.addEventListener('change', () => {
        const k = evKindSelect.value;
        const isYearlySpecial = k === 'birthday' || k === 'anniversary';
        if (evOriginWrap) evOriginWrap.style.display = isYearlySpecial ? 'block' : 'none';
        if (!isEdit && isYearlySpecial && evRecSelect && evRecSelect.value === 'none') {
          evRecSelect.value = 'yearly';
          if (evRecWrap) evRecWrap.style.display = 'flex';
        }
        if (!isEdit && (isYearlySpecial || k === 'deadline') && evRemSelect && Number(evRemSelect.value) === 0) {
          evRemSelect.value = '1440';
        }
      });

      dialog.querySelector('#event-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveEvent({
            id: isEdit ? targetId : undefined,
            title: dialog.querySelector('#ev-title').value,
            date: dialog.querySelector('#ev-date').value,
            startTime: dialog.querySelector('#ev-time').value,
            durationMin: Number(dialog.querySelector('#ev-duration').value),
            eventKind: dialog.querySelector('#ev-kind')?.value || 'appointment',
            originYear: dialog.querySelector('#ev-origin-year')?.value
              ? Number(dialog.querySelector('#ev-origin-year').value)
              : null,
            categoryId: dialog.querySelector('#ev-category').value,
            projectId: dialog.querySelector('#ev-project').value || null,
            recurrence: dialog.querySelector('#ev-recurrence').value,
            recurrenceInterval: Number(dialog.querySelector('#ev-recurrence-interval')?.value || 1),
            recurrenceUntil: dialog.querySelector('#ev-until').value,
            reminderMin: Number(dialog.querySelector('#ev-reminder').value),
            location: dialog.querySelector('#ev-location').value,
            description: dialog.querySelector('#ev-desc').value,
            isCompleted: dialog.querySelector('#ev-completed').checked
          });
          closeModal();
          showToast(isEdit ? 'Appuntamento aggiornato.' : 'Appuntamento salvato.');
        } catch (err) {
          showToast(err.message || 'Errore durante il salvataggio.', 'error');
        }
      });

      dialog.querySelector('#btn-ev-gcal')?.addEventListener('click', () => {
        const title = dialog.querySelector('#ev-title').value.trim();
        if (!title) {
          showToast('Inserisci prima almeno il titolo dell’appuntamento.', 'warning');
          dialog.querySelector('#ev-title')?.focus();
          return;
        }
        openEventInGoogleCalendar({
          title,
          date: dialog.querySelector('#ev-date').value || initial.occurrenceDate || ev.date,
          startTime: dialog.querySelector('#ev-time').value || ev.startTime,
          durationMin: Number(dialog.querySelector('#ev-duration').value || ev.durationMin),
          location: dialog.querySelector('#ev-location').value,
          description: dialog.querySelector('#ev-desc').value,
          recurrence: dialog.querySelector('#ev-recurrence').value,
          recurrenceInterval: Number(dialog.querySelector('#ev-recurrence-interval')?.value || 1),
          recurrenceUntil: dialog.querySelector('#ev-until').value
        });
      });

      dialog.querySelector('#btn-ev-ics')?.addEventListener('click', () => {
        downloadEventICS({ ...masterRecord, date: initial.occurrenceDate || masterRecord.date });
        showToast('File sveglia/calendario (.ics) scaricato.');
      });

      dialog.querySelector('#btn-ev-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina appuntamento',
          message: `Vuoi eliminare "${ev.title}"?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteEvent(targetId);
          showToast('Appuntamento eliminato.');
        }
      });

      dialog.querySelector('#btn-add-linked-note')?.addEventListener('click', () => {
        openNoteModal({
          linkedEventId: targetId,
          categoryId: ev.categoryId,
          title: `Appunti: ${ev.title}`
        });
      });

      dialog.querySelectorAll('[data-open-note]').forEach((row) => {
        row.addEventListener('click', async () => {
          const note = await plannerService.getNoteById(row.dataset.openNote);
          if (note) openNoteModal(note);
        });
      });
    }
  });
}

/* ==================== MODALE ATTIVITÀ (TO-DO) ==================== */
export async function openTaskModal(initial = {}) {
  const [categories, projects] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getProjects({ status: 'all' })
  ]);
  const isEdit = Boolean(initial.id);

  const task = {
    title: initial.title || '',
    description: initial.description || '',
    horizon: initial.horizon || 'daily',
    priority: initial.priority || 'medium',
    dueDate: initial.dueDate || '',
    categoryId: initial.categoryId || categories[0]?.id || 'cat-personal',
    projectId: initial.projectId || '',
    recurrence: initial.recurrence || 'none',
    status: initial.status || 'todo',
    progressPct: Number(initial.progressPct ?? 0)
  };

  openModal({
    title: isEdit ? 'Modifica attività' : 'Nuova attività',
    size: 'lg',
    bodyHTML: `
      <form id="task-form" class="form-grid">
        <div class="form-field">
          <div class="field-label-bar">
            <label for="tk-title">Titolo attività *</label>
            ${renderVoiceFieldControls('tk-title', { showListen: false })}
          </div>
          <input id="tk-title" class="input" type="text" required maxlength="160" value="${escapeHTML(task.title)}" placeholder="Cosa devi completare?">
          <div class="voice-live-status" data-voice-status="tk-title"></div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tk-horizon">Orizzonte</label>
            <select id="tk-horizon" class="select">
              <option value="daily" ${task.horizon === 'daily' ? 'selected' : ''}>Giornaliera</option>
              <option value="weekly" ${task.horizon === 'weekly' ? 'selected' : ''}>Settimanale</option>
              <option value="monthly" ${task.horizon === 'monthly' ? 'selected' : ''}>Mensile</option>
            </select>
          </div>
          <div class="form-field">
            <label for="tk-priority">Priorità</label>
            <select id="tk-priority" class="select">
              <option value="high" ${task.priority === 'high' ? 'selected' : ''}>Alta</option>
              <option value="medium" ${task.priority === 'medium' ? 'selected' : ''}>Media</option>
              <option value="low" ${task.priority === 'low' ? 'selected' : ''}>Bassa</option>
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tk-due">Scadenza (opzionale)</label>
            <input id="tk-due" class="input" type="date" value="${escapeHTML(task.dueDate)}">
          </div>
          <div class="form-field">
            <label for="tk-recurrence">Attività ricorrente</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <select id="tk-recurrence" class="select" style="flex:1;">
                <option value="none" ${task.recurrence === 'none' ? 'selected' : ''}>Nessuna</option>
                <option value="daily" ${task.recurrence === 'daily' ? 'selected' : ''}>Giorni</option>
                <option value="weekly" ${task.recurrence === 'weekly' ? 'selected' : ''}>Settimane</option>
                <option value="monthly" ${task.recurrence === 'monthly' ? 'selected' : ''}>Mesi</option>
                <option value="yearly" ${task.recurrence === 'yearly' ? 'selected' : ''}>Anni</option>
              </select>
              <div id="tk-rec-interval-wrap" style="display:${task.recurrence !== 'none' ? 'flex' : 'none'};align-items:center;gap:6px;flex-shrink:0;">
                <span style="font-size:0.84rem;color:var(--text-secondary);">ogni</span>
                <input id="tk-recurrence-interval" class="input" type="number" min="1" max="99" step="1" value="${normalizeRecurrenceInterval(initial.recurrenceInterval)}" style="width:66px;text-align:center;" aria-label="Ogni quanti periodi">
              </div>
            </div>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tk-category">Categoria</label>
            <select id="tk-category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === task.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="tk-project">Obiettivo / Progetto associato</label>
            <select id="tk-project" class="select">
              <option value="">— Nessun obiettivo —</option>
              ${projects
                .map(
                  (p) =>
                    `<option value="${escapeHTML(p.id)}" ${p.id === task.projectId ? 'selected' : ''}>${escapeHTML(p.title)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tk-status">Stato</label>
            <select id="tk-status" class="select">
              <option value="todo" ${task.status === 'todo' ? 'selected' : ''}>Da iniziare</option>
              <option value="in_progress" ${task.status === 'in_progress' ? 'selected' : ''}>In corso</option>
              <option value="done" ${task.status === 'done' ? 'selected' : ''}>Completata</option>
            </select>
          </div>
          <div class="form-field">
            <label for="tk-progress">Avanzamento: <span id="tk-progress-val">${task.progressPct}%</span></label>
            <input id="tk-progress" type="range" min="0" max="100" step="10" value="${task.progressPct}" style="margin-top:10px;">
          </div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="tk-desc">Note / Dettagli</label>
            ${renderVoiceFieldControls('tk-desc', { showListen: true })}
          </div>
          <textarea id="tk-desc" class="textarea" placeholder="Dettagli o sotto-passaggi (puoi dettare con la voce)...">${escapeHTML(task.description)}</textarea>
          <div class="voice-live-status" data-voice-status="tk-desc"></div>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-tk-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="task-form" class="btn btn-primary">Salva attività</button>
    `,
    onMount(dialog) {
      const rangeEl = dialog.querySelector('#tk-progress');
      const labelEl = dialog.querySelector('#tk-progress-val');
      const statusEl = dialog.querySelector('#tk-status');

      rangeEl?.addEventListener('input', () => {
        labelEl.textContent = `${rangeEl.value}%`;
        if (Number(rangeEl.value) === 100) statusEl.value = 'done';
        else if (Number(rangeEl.value) > 0 && statusEl.value === 'todo') statusEl.value = 'in_progress';
      });

      statusEl?.addEventListener('change', () => {
        if (statusEl.value === 'done') {
          rangeEl.value = 100;
          labelEl.textContent = '100%';
        } else if (statusEl.value === 'todo' && Number(rangeEl.value) === 100) {
          rangeEl.value = 0;
          labelEl.textContent = '0%';
        }
      });

      const tkRecSelect = dialog.querySelector('#tk-recurrence');
      const tkRecWrap = dialog.querySelector('#tk-rec-interval-wrap');
      tkRecSelect?.addEventListener('change', () => {
        if (tkRecWrap) tkRecWrap.style.display = tkRecSelect.value !== 'none' ? 'flex' : 'none';
      });

      dialog.querySelector('#task-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveTask({
            id: initial.id,
            title: dialog.querySelector('#tk-title').value,
            horizon: dialog.querySelector('#tk-horizon').value,
            priority: dialog.querySelector('#tk-priority').value,
            dueDate: dialog.querySelector('#tk-due').value,
            recurrence: dialog.querySelector('#tk-recurrence').value,
            recurrenceInterval: Number(dialog.querySelector('#tk-recurrence-interval')?.value || 1),
            categoryId: dialog.querySelector('#tk-category').value,
            projectId: dialog.querySelector('#tk-project').value || null,
            status: statusEl.value,
            progressPct: Number(rangeEl.value),
            description: dialog.querySelector('#tk-desc').value
          });
          closeModal();
          showToast(isEdit ? 'Attività aggiornata.' : 'Attività aggiunta.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio attività.', 'error');
        }
      });

      dialog.querySelector('#btn-tk-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina attività',
          message: `Vuoi eliminare l'attività "${task.title}"?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteTask(initial.id);
          showToast('Attività eliminata.');
        }
      });
    }
  });
}

/* ==================== MODALE NOTA (TESTO, CHECKLIST, RIUNIONE, BOZZE, AI) ==================== */
const LS_NOTE_DRAFT_KEY = 'mdp_note_draft_v1';

function readSavedNoteDraft() {
  try {
    const raw = localStorage.getItem(LS_NOTE_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function saveNoteDraft(payload) {
  try {
    localStorage.setItem(LS_NOTE_DRAFT_KEY, JSON.stringify(payload));
  } catch (_) {}
}

function clearNoteDraft() {
  try {
    localStorage.removeItem(LS_NOTE_DRAFT_KEY);
  } catch (_) {}
}

export async function openNoteModal(initial = {}) {
  const [categories, events, projects] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getEvents({ rawOnly: true }),
    plannerService.getProjects({ status: 'all' })
  ]);
  const isEdit = Boolean(initial.id);
  const savedDraft = !isEdit && !initial.title && !initial.content ? readSavedNoteDraft() : null;
  const src = savedDraft || initial;

  const note = {
    noteKind: ['note', 'checklist', 'meeting'].includes(src.noteKind) ? src.noteKind : 'note',
    title: src.title || '',
    content: src.content || '',
    checklistItems: Array.isArray(src.checklistItems) ? src.checklistItems : [],
    tagsText: Array.isArray(src.tags) ? src.tags.join(', ') : String(src.tagsText || ''),
    meetingMeta: src.meetingMeta || {
      date: todayLocalISO(),
      participants: '',
      decisions: '',
      actions: ''
    },
    categoryId: src.categoryId || 'cat-ideas',
    pinned: Boolean(src.pinned),
    archived: Boolean(src.archived),
    linkedEventId: src.linkedEventId || '',
    linkedProjectId: src.linkedProjectId || ''
  };

  const aiReady = hasGeminiApiKey();

  openModal({
    title: isEdit ? 'Modifica nota' : 'Nuova nota / checklist / riunione',
    size: 'lg',
    bodyHTML: `
      <form id="note-form" class="form-grid">
        ${
          savedDraft
            ? `<div id="nt-draft-banner" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:var(--radius-sm);background:var(--accent-amber-soft);font-size:0.84rem;">
                <span>📝 Bozza non salvata ripristinata automaticamente.</span>
                <button type="button" class="btn btn-ghost btn-sm" id="btn-nt-discard-draft">Scarta bozza</button>
              </div>`
            : ''
        }

        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
          <div class="segmented-control" role="tablist" aria-label="Tipo nota">
            <button type="button" class="segmented-btn ${note.noteKind === 'note' ? 'active' : ''}" data-nt-kind="note">📝 Nota</button>
            <button type="button" class="segmented-btn ${note.noteKind === 'checklist' ? 'active' : ''}" data-nt-kind="checklist">☑️ Checklist</button>
            <button type="button" class="segmented-btn ${note.noteKind === 'meeting' ? 'active' : ''}" data-nt-kind="meeting">🤝 Riunione</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-nt-meeting-tpl" style="display:${note.noteKind === 'meeting' ? 'inline-flex' : 'none'};">📋 Schema riunione</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-nt-ai-assist" title="${aiReady ? 'Usa Gemini AI per riordinare o estrarre verbale' : 'Configura chiave API Gemini in Impostazioni'}">✨ ${note.noteKind === 'meeting' ? 'Verbale AI' : 'Riordina AI'}</button>
          </div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="nt-title">Titolo</label>
            ${renderVoiceFieldControls('nt-title', { showListen: false })}
          </div>
          <input id="nt-title" class="input" type="text" maxlength="160" value="${escapeHTML(note.title)}" placeholder="Titolo della nota o della riunione...">
          <div class="voice-live-status" data-voice-status="nt-title"></div>
        </div>

        <div id="nt-meeting-fields" class="form-grid" style="display:${note.noteKind === 'meeting' ? 'grid' : 'none'};gap:10px;padding:12px;border-radius:var(--radius-md);background:var(--bg-surface-alt, rgba(0,0,0,0.03));border:1px solid var(--border-subtle);">
          <div class="form-row-2">
            <div class="form-field">
              <label for="nt-meet-date">Data riunione</label>
              <input id="nt-meet-date" class="input" type="date" value="${escapeHTML(note.meetingMeta.date || todayLocalISO())}">
            </div>
            <div class="form-field">
              <label for="nt-meet-participants">Partecipanti</label>
              <input id="nt-meet-participants" class="input" type="text" maxlength="300" value="${escapeHTML(note.meetingMeta.participants || '')}" placeholder="Es. Marco, Giulia, Ing. Rossi">
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-field">
              <label for="nt-meet-decisions">Decisioni prese</label>
              <textarea id="nt-meet-decisions" class="textarea" style="min-height:70px;" placeholder="Una decisione per riga...">${escapeHTML(note.meetingMeta.decisions || '')}</textarea>
            </div>
            <div class="form-field">
              <label for="nt-meet-actions">Azioni da fare</label>
              <textarea id="nt-meet-actions" class="textarea" style="min-height:70px;" placeholder="Chi fa cosa e entro quando...">${escapeHTML(note.meetingMeta.actions || '')}</textarea>
            </div>
          </div>
        </div>

        <div id="nt-checklist-fields" class="form-grid" style="display:${note.noteKind === 'checklist' ? 'grid' : 'none'};gap:8px;padding:12px;border-radius:var(--radius-md);background:var(--bg-surface-alt, rgba(0,0,0,0.03));border:1px solid var(--border-subtle);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:0.88rem;">Voci della Checklist</strong>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-nt-add-chk">+ Aggiungi voce</button>
          </div>
          <div id="nt-checklist-rows" style="display:grid;gap:6px;"></div>
        </div>

        <div class="form-field" id="nt-content-wrap" style="display:${note.noteKind === 'checklist' ? 'none' : 'flex'};">
          <div class="field-label-bar">
            <label for="nt-content">${note.noteKind === 'meeting' ? 'Appunti / Trascrizione riunione' : 'Contenuto *'}</label>
            ${renderVoiceFieldControls('nt-content', { showListen: true })}
          </div>
          <textarea id="nt-content" class="textarea" style="min-height:150px;" placeholder="Scrivi o detta qui i tuoi appunti...">${escapeHTML(note.content)}</textarea>
          <div class="voice-live-status" data-voice-status="nt-content"></div>
        </div>

        <div id="nt-ai-result-box" style="display:none;padding:10px 12px;border-radius:var(--radius-md);background:var(--accent-amber-soft);font-size:0.86rem;"></div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="nt-tags">Etichette / Tag (separati da virgola)</label>
            <input id="nt-tags" class="input" type="text" maxlength="180" value="${escapeHTML(note.tagsText)}" placeholder="Es. casa, lavoro, idee, urgente">
          </div>
          <div class="form-field">
            <label for="nt-category">Categoria</label>
            <select id="nt-category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === note.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="nt-project">Associa a un Obiettivo (opzionale)</label>
            <select id="nt-project" class="select">
              <option value="">— Nessun obiettivo —</option>
              ${projects
                .map(
                  (p) =>
                    `<option value="${escapeHTML(p.id)}" ${p.id === note.linkedProjectId ? 'selected' : ''}>🎯 ${escapeHTML(p.title)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="nt-event">Associa a un Appuntamento (opzionale)</label>
            <select id="nt-event" class="select">
              <option value="">— Nessun appuntamento —</option>
              ${events
                .map(
                  (ev) =>
                    `<option value="${escapeHTML(ev.id)}" ${ev.id === note.linkedEventId ? 'selected' : ''}>${escapeHTML(formatDateIT(ev.date))} · ${escapeHTML(ev.title)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:16px;">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.9rem;">
            <input id="nt-pinned" type="checkbox" ${note.pinned ? 'checked' : ''}>
            <span>📌 Fissa in evidenza</span>
          </label>
          ${
            isEdit
              ? `<label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.9rem;">
                  <input id="nt-archived" type="checkbox" ${note.archived ? 'checked' : ''}>
                  <span>📦 Archiviata</span>
                </label>`
              : ''
          }
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-nt-delete" style="margin-right:auto;">Nel cestino</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="note-form" class="btn btn-primary">Salva nota</button>
    `,
    onMount(dialog) {
      let currentKind = note.noteKind;
      const chkRowsWrap = dialog.querySelector('#nt-checklist-rows');
      const meetFields = dialog.querySelector('#nt-meeting-fields');
      const chkFields = dialog.querySelector('#nt-checklist-fields');
      const contentWrap = dialog.querySelector('#nt-content-wrap');
      const tplBtn = dialog.querySelector('#btn-nt-meeting-tpl');
      const aiBtn = dialog.querySelector('#btn-nt-ai-assist');
      const aiBox = dialog.querySelector('#nt-ai-result-box');

      const addChecklistRow = (text = '', checked = false, id = '') => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;';
        row.dataset.chkId = id || `chk-${Math.random().toString(36).slice(2, 10)}`;
        row.innerHTML = `
          <input type="checkbox" class="nt-chk-box" ${checked ? 'checked' : ''} aria-label="Completata">
          <input type="text" class="input nt-chk-text" style="flex:1;" value="${escapeHTML(text)}" placeholder="Voce da spuntare...">
          <button type="button" class="btn-icon-only nt-chk-rm" style="width:32px;height:32px;" title="Rimuovi voce">✕</button>
        `;
        row.querySelector('.nt-chk-rm')?.addEventListener('click', () => {
          row.remove();
          persistDraft();
        });
        row.querySelector('.nt-chk-text')?.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            const next = addChecklistRow('', false);
            next.querySelector('.nt-chk-text')?.focus();
          }
        });
        row.querySelector('.nt-chk-text')?.addEventListener('input', persistDraft);
        row.querySelector('.nt-chk-box')?.addEventListener('change', persistDraft);
        chkRowsWrap.appendChild(row);
        return row;
      };

      const readChecklistRows = () =>
        [...chkRowsWrap.children]
          .map((row) => ({
            id: row.dataset.chkId,
            text: row.querySelector('.nt-chk-text')?.value?.trim() || '',
            checked: Boolean(row.querySelector('.nt-chk-box')?.checked)
          }))
          .filter((r) => r.text.length > 0);

      if (note.checklistItems.length > 0) {
        note.checklistItems.forEach((it) => addChecklistRow(it.text, it.checked, it.id));
      } else {
        addChecklistRow('', false);
      }

      const persistDraft = () => {
        if (isEdit) return;
        const payload = {
          noteKind: currentKind,
          title: dialog.querySelector('#nt-title')?.value || '',
          content: dialog.querySelector('#nt-content')?.value || '',
          checklistItems: readChecklistRows(),
          tagsText: dialog.querySelector('#nt-tags')?.value || '',
          categoryId: dialog.querySelector('#nt-category')?.value || 'cat-ideas',
          pinned: Boolean(dialog.querySelector('#nt-pinned')?.checked),
          meetingMeta: {
            date: dialog.querySelector('#nt-meet-date')?.value || todayLocalISO(),
            participants: dialog.querySelector('#nt-meet-participants')?.value || '',
            decisions: dialog.querySelector('#nt-meet-decisions')?.value || '',
            actions: dialog.querySelector('#nt-meet-actions')?.value || ''
          }
        };
        if (payload.title || payload.content || payload.checklistItems.length > 0) {
          saveNoteDraft(payload);
        }
      };

      const applyKindUI = (kind) => {
        currentKind = kind;
        dialog.querySelectorAll('[data-nt-kind]').forEach((b) => {
          b.classList.toggle('active', b.dataset.ntKind === kind);
        });
        if (meetFields) meetFields.style.display = kind === 'meeting' ? 'grid' : 'none';
        if (chkFields) chkFields.style.display = kind === 'checklist' ? 'grid' : 'none';
        if (contentWrap) contentWrap.style.display = kind === 'checklist' ? 'none' : 'flex';
        if (tplBtn) tplBtn.style.display = kind === 'meeting' ? 'inline-flex' : 'none';
        if (aiBtn) aiBtn.textContent = kind === 'meeting' ? '✨ Verbale AI' : '✨ Riordina AI';
        persistDraft();
      };

      dialog.querySelectorAll('[data-nt-kind]').forEach((btn) => {
        btn.addEventListener('click', () => applyKindUI(btn.dataset.ntKind));
      });

      dialog.querySelector('#btn-nt-add-chk')?.addEventListener('click', () => {
        const row = addChecklistRow('', false);
        row.querySelector('.nt-chk-text')?.focus();
      });

      dialog.querySelector('#btn-nt-discard-draft')?.addEventListener('click', () => {
        clearNoteDraft();
        dialog.querySelector('#nt-draft-banner')?.remove();
        dialog.querySelector('#nt-title').value = '';
        dialog.querySelector('#nt-content').value = '';
        dialog.querySelector('#nt-tags').value = '';
        chkRowsWrap.innerHTML = '';
        addChecklistRow('', false);
        showToast('Bozza scartata.', 'info');
      });

      dialog.querySelector('#btn-nt-meeting-tpl')?.addEventListener('click', () => {
        const contentEl = dialog.querySelector('#nt-content');
        const tpl = 'ORDINE DEL GIORNO:\n- \n\nPUNTI DISCUSSI:\n- \n\nPROSSIMI PASSI:\n- ';
        contentEl.value = contentEl.value.trim() ? `${contentEl.value.trim()}\n\n${tpl}` : tpl;
        persistDraft();
      });

      dialog.querySelector('#note-form')?.addEventListener('input', persistDraft);

      aiBtn?.addEventListener('click', async () => {
        if (!hasGeminiApiKey()) {
          showToast(
            'Inserisci la tua chiave API Gemini gratuita in «Backup e Opzioni» per usare le funzioni AI.',
            'warning',
            5000
          );
          return;
        }
        const titleVal = dialog.querySelector('#nt-title').value;
        const contentVal =
          currentKind === 'checklist'
            ? readChecklistRows().map((r) => r.text).join('\n')
            : dialog.querySelector('#nt-content').value;
        if (!contentVal.trim()) {
          showToast('Scrivi o detta prima qualche appunto da elaborare con AI.', 'warning');
          return;
        }

        aiBtn.disabled = true;
        const origLabel = aiBtn.textContent;
        aiBtn.textContent = '⏳ Elaborazione...';
        try {
          if (currentKind === 'meeting') {
            const res = await aiAnalyzeMeeting({
              title: titleVal,
              date: dialog.querySelector('#nt-meet-date')?.value || '',
              participants: dialog.querySelector('#nt-meet-participants')?.value || '',
              content: contentVal
            });
            if (res.decisions) dialog.querySelector('#nt-meet-decisions').value = res.decisions;
            if (res.actions) dialog.querySelector('#nt-meet-actions').value = res.actions;
            if (aiBox) {
              aiBox.style.display = 'block';
              aiBox.innerHTML = `
                <strong>✨ Riepilogo AI:</strong>
                <p style="margin:4px 0 8px;white-space:pre-line;">${escapeHTML(res.summary || '')}</p>
                ${
                  res.followUpEmail
                    ? `<details><summary style="cursor:pointer;font-weight:600;">✉️ Bozza email di riepilogo (clicca per aprire)</summary><pre style="white-space:pre-wrap;font-family:inherit;margin-top:6px;">${escapeHTML(res.followUpEmail)}</pre></details>`
                    : ''
                }
              `;
            }
            showToast('Verbale e azioni estratti con Gemini AI! Controlla prima di salvare.');
          } else {
            const res = await aiOrganizeNote({ title: titleVal, content: contentVal });
            if (res.title && !titleVal.trim()) dialog.querySelector('#nt-title').value = res.title;
            if (res.cleanContent) dialog.querySelector('#nt-content').value = res.cleanContent;
            if (Array.isArray(res.tags) && res.tags.length > 0) {
              const curTags = dialog.querySelector('#nt-tags').value;
              dialog.querySelector('#nt-tags').value = [curTags, ...res.tags].filter(Boolean).join(', ');
            }
            showToast('Nota riordinata con Gemini AI! Controlla prima di salvare.');
          }
          persistDraft();
        } catch (err) {
          showToast(err.message || 'Errore chiamata Gemini AI.', 'error', 5000);
        } finally {
          aiBtn.disabled = false;
          aiBtn.textContent = origLabel;
        }
      });

      dialog.querySelector('#note-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveNote({
            id: initial.id,
            noteKind: currentKind,
            title: dialog.querySelector('#nt-title').value,
            categoryId: dialog.querySelector('#nt-category').value,
            linkedProjectId: dialog.querySelector('#nt-project').value || null,
            linkedEventId: dialog.querySelector('#nt-event').value || null,
            content: dialog.querySelector('#nt-content').value,
            checklistItems: currentKind === 'checklist' ? readChecklistRows() : [],
            tags: dialog.querySelector('#nt-tags').value,
            meetingMeta:
              currentKind === 'meeting'
                ? {
                    date: dialog.querySelector('#nt-meet-date').value,
                    participants: dialog.querySelector('#nt-meet-participants').value,
                    decisions: dialog.querySelector('#nt-meet-decisions').value,
                    actions: dialog.querySelector('#nt-meet-actions').value
                  }
                : null,
            pinned: dialog.querySelector('#nt-pinned').checked,
            archived: isEdit ? Boolean(dialog.querySelector('#nt-archived')?.checked) : false
          });
          if (!isEdit) clearNoteDraft();
          closeModal();
          showToast(isEdit ? 'Nota aggiornata.' : 'Nota salvata.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio nota.', 'error');
        }
      });

      dialog.querySelector('#btn-nt-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Sposta nota nel cestino',
          message: `Vuoi spostare "${note.title || 'senza titolo'}" nel cestino? Potrai ripristinarla entro 30 giorni.`,
          confirmLabel: 'Sposta nel cestino',
          danger: true
        });
        if (ok) {
          await plannerService.deleteNote(initial.id);
          showToast('Nota spostata nel cestino (ripristinabile per 30 giorni).');
        }
      });
    }
  });
}

/* ==================== MODALE DOMANDE AI SU NOTE E RIUNIONI ==================== */
export async function openAskNotesAIModal() {
  const activeNotes = await plannerService.getNotes();
  const ready = hasGeminiApiKey();

  openModal({
    title: '🤖 Chiedi ai tuoi Appunti e Riunioni (Gemini AI)',
    size: 'lg',
    bodyHTML: `
      <div class="form-grid" style="gap:12px;">
        ${
          !ready
            ? `<div style="padding:10px 12px;border-radius:var(--radius-md);background:var(--accent-amber-soft);font-size:0.86rem;">
                Per usare questa funzione inserisci la tua chiave API gratuita di Google Gemini nella sezione <a href="#/settings" style="text-decoration:underline;font-weight:650;" data-modal-close>Backup e Opzioni</a>.
              </div>`
            : `<p style="font-size:0.86rem;color:var(--text-secondary);">Interroga fino a 15 note/riunioni attive (attualmente ${Math.min(15, activeNotes.length)} disponibili). I testi vengono inviati a Google Gemini solo quando premi «Chiedi».</p>`
        }
        <form id="ask-notes-form" style="display:flex;flex-wrap:wrap;gap:8px;">
          <input id="ask-notes-q" class="input" type="text" style="flex:1 1 260px;" placeholder="Es. Quali decisioni abbiamo preso nell'ultima riunione?" ${ready ? '' : 'disabled'}>
          <button type="submit" class="btn btn-primary" id="btn-ask-notes-go" ${ready ? '' : 'disabled'}>Chiedi</button>
        </form>
        <div id="ask-notes-answer" class="card" style="min-height:90px;white-space:pre-line;font-size:0.9rem;color:var(--text-secondary);">
          La risposta apparirà qui citando i titoli delle note trovate.
        </div>
      </div>
    `,
    footerHTML: `<button type="button" class="btn btn-secondary" data-modal-close>Chiudi</button>`,
    onMount(dialog) {
      dialog.querySelector('#ask-notes-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = dialog.querySelector('#ask-notes-q')?.value?.trim() || '';
        const ansBox = dialog.querySelector('#ask-notes-answer');
        const goBtn = dialog.querySelector('#btn-ask-notes-go');
        if (!q) return;
        if (activeNotes.length === 0) {
          ansBox.textContent = 'Non ci sono note attive su cui effettuare la ricerca.';
          return;
        }
        goBtn.disabled = true;
        ansBox.textContent = '⏳ Consultazione degli appunti con Gemini in corso...';
        try {
          const answer = await aiAskAcrossNotes(q, activeNotes);
          ansBox.textContent = answer;
        } catch (err) {
          ansBox.textContent = `⚠️ ${err.message || 'Errore chiamata AI.'}`;
        } finally {
          goBtn.disabled = false;
        }
      });
    }
  });
}

/* ==================== MODALE DIARIO GIORNALIERO ==================== */
export async function openDiaryModal(initial = {}) {
  const isEdit = Boolean(initial.id);
  const entry = {
    date: initial.date || store.getState().diaryDate || todayLocalISO(),
    mood: initial.mood || 'sereno',
    title: initial.title || '',
    content: initial.content || ''
  };

  openModal({
    title: isEdit ? `Diario · ${formatDateIT(entry.date)}` : 'Pagina di Diario Giornaliero',
    size: 'lg',
    bodyHTML: `
      <form id="diary-form" class="form-grid">
        <div class="form-row-2">
          <div class="form-field">
            <label for="dy-date">Data *</label>
            <input id="dy-date" class="input" type="date" required value="${escapeHTML(entry.date)}">
          </div>
          <div class="form-field">
            <div class="field-label-bar">
              <label for="dy-title">Titolo della giornata (opzionale)</label>
              ${renderVoiceFieldControls('dy-title', { showListen: false })}
            </div>
            <input id="dy-title" class="input" type="text" maxlength="140" value="${escapeHTML(entry.title)}" placeholder="Un pensiero per riassumere oggi...">
            <div class="voice-live-status" data-voice-status="dy-title"></div>
          </div>
        </div>

        <div class="form-field">
          <label>Stato d'animo</label>
          <div class="mood-selector" id="dy-mood-box">
            ${DIARY_MOODS.map(
              (m) => `
              <button type="button" class="mood-chip ${m.id === entry.mood ? 'selected' : ''}" data-mood="${m.id}">
                ${escapeHTML(m.label)}
              </button>
            `
            ).join('')}
          </div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="dy-content">Racconta la tua giornata *</label>
            ${renderVoiceFieldControls('dy-content', { showListen: true })}
          </div>
          <textarea id="dy-content" class="textarea" style="min-height:210px;" placeholder="Scrivi o detta liberamente riflessioni, gratitudine e momenti della giornata...">${escapeHTML(entry.content)}</textarea>
          <div class="voice-live-status" data-voice-status="dy-content"></div>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-dy-delete" style="margin-right:auto;">Elimina pagina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="diary-form" class="btn btn-primary">Salva pagina di diario</button>
    `,
    onMount(dialog) {
      let selectedMood = entry.mood;

      dialog.querySelectorAll('[data-mood]').forEach((chip) => {
        chip.addEventListener('click', () => {
          selectedMood = chip.dataset.mood;
          dialog.querySelectorAll('[data-mood]').forEach((c) => {
            c.classList.toggle('selected', c.dataset.mood === selectedMood);
          });
        });
      });

      dialog.querySelector('#diary-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const chosenDate = dialog.querySelector('#dy-date').value;
          await plannerService.saveDiaryEntry({
            id: initial.id,
            date: chosenDate,
            mood: selectedMood,
            title: dialog.querySelector('#dy-title').value,
            content: dialog.querySelector('#dy-content').value
          });
          store.setState({ notesTab: 'diary', diaryDate: chosenDate }, true);
          closeModal();
          showToast('Pagina di diario salvata.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio diario.', 'error');
        }
      });

      dialog.querySelector('#btn-dy-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina pagina di diario',
          message: `Vuoi eliminare la pagina di diario del ${formatDateIT(entry.date)}?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteNote(initial.id);
          showToast('Pagina di diario eliminata.');
        }
      });
    }
  });
}

/* ==================== MODALE OBIETTIVO / PROGETTO ==================== */
export async function openProjectModal(initial = {}) {
  const categories = await plannerService.getCategories();
  const isEdit = Boolean(initial.id);
  const fullProj = isEdit ? await plannerService.getProjectById(initial.id) : null;
  const src = fullProj || initial;

  const proj = {
    title: src.title || '',
    description: src.description || '',
    categoryId: src.categoryId || 'cat-work',
    deadline: src.deadline || '',
    status: src.status || 'active',
    manualProgressPct: Number(src.manualProgressPct ?? 0),
    attachmentRef: src.attachmentRef || '',
    history: Array.isArray(src.history) ? src.history : [],
    totalTasks: Number(src.totalTasks || 0)
  };

  openModal({
    title: isEdit ? 'Modifica obiettivo / progetto' : 'Nuovo obiettivo o progetto',
    size: 'lg',
    bodyHTML: `
      <form id="project-form" class="form-grid">
        <div class="form-field">
          <div class="field-label-bar">
            <label for="pr-title">Titolo obiettivo / progetto *</label>
            ${renderVoiceFieldControls('pr-title', { showListen: false })}
          </div>
          <input id="pr-title" class="input" type="text" required maxlength="150" value="${escapeHTML(proj.title)}" placeholder="Es. Ristrutturazione studio, Corso di inglese...">
          <div class="voice-live-status" data-voice-status="pr-title"></div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="pr-category">Categoria</label>
            <select id="pr-category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === proj.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="pr-deadline">Scadenza obiettivo</label>
            <input id="pr-deadline" class="input" type="date" value="${escapeHTML(proj.deadline)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="pr-status">Stato</label>
            <select id="pr-status" class="select">
              <option value="active" ${proj.status === 'active' ? 'selected' : ''}>In corso</option>
              <option value="paused" ${proj.status === 'paused' ? 'selected' : ''}>In pausa</option>
              <option value="completed" ${proj.status === 'completed' ? 'selected' : ''}>Completato</option>
            </select>
          </div>
          <div class="form-field">
            <label for="pr-progress">
              ${
                proj.totalTasks > 0
                  ? `Avanzamento automatico (${fullProj.completedTasks}/${proj.totalTasks} task): ${fullProj.computedProgress}%`
                  : `Avanzamento manuale: <span id="pr-prog-val">${proj.manualProgressPct}%</span>`
              }
            </label>
            <input id="pr-progress" type="range" min="0" max="100" step="5" value="${proj.manualProgressPct}" ${proj.totalTasks > 0 ? 'disabled' : ''} style="margin-top:10px;">
          </div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="pr-desc">Descrizione e risultati attesi</label>
            ${renderVoiceFieldControls('pr-desc', { showListen: true })}
          </div>
          <textarea id="pr-desc" class="textarea" placeholder="Descrivi l'obiettivo e i passi principali...">${escapeHTML(proj.description)}</textarea>
          <div class="voice-live-status" data-voice-status="pr-desc"></div>
        </div>

        <div class="form-field">
          <label for="pr-attach">Link o riferimento documento esterno (opzionale)</label>
          <input id="pr-attach" class="input" type="text" maxlength="260" value="${escapeHTML(proj.attachmentRef)}" placeholder="Es. https://drive.google.com/... oppure riferimento cartella">
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="pr-history-note">Aggiungi nota allo storico progressi (opzionale)</label>
            ${renderVoiceFieldControls('pr-history-note', { showListen: false })}
          </div>
          <input id="pr-history-note" class="input" type="text" maxlength="200" placeholder="Es. Completata prima fase di ricerca...">
          <div class="voice-live-status" data-voice-status="pr-history-note"></div>
        </div>

        ${
          isEdit && proj.history.length > 0
            ? `
          <div>
            <strong style="font-size:0.86rem;display:block;margin-bottom:6px;">Storico dei progressi (${proj.history.length})</strong>
            <div class="history-list">
              ${proj.history
                .map(
                  (h) => `
                <div class="history-item">
                  <strong>${escapeHTML(formatDateTimeIT(h.at))}</strong> — ${escapeHTML(h.text)}
                </div>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-pr-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="project-form" class="btn btn-primary">Salva obiettivo</button>
    `,
    onMount(dialog) {
      const rangeEl = dialog.querySelector('#pr-progress');
      const valEl = dialog.querySelector('#pr-prog-val');
      rangeEl?.addEventListener('input', () => {
        if (valEl) valEl.textContent = `${rangeEl.value}%`;
      });

      dialog.querySelector('#project-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveProject({
            id: initial.id,
            title: dialog.querySelector('#pr-title').value,
            categoryId: dialog.querySelector('#pr-category').value,
            deadline: dialog.querySelector('#pr-deadline').value,
            status: dialog.querySelector('#pr-status').value,
            manualProgressPct: Number(rangeEl.value),
            description: dialog.querySelector('#pr-desc').value,
            attachmentRef: dialog.querySelector('#pr-attach').value,
            newHistoryNote: dialog.querySelector('#pr-history-note').value
          });
          closeModal();
          showToast(isEdit ? 'Obiettivo aggiornato.' : 'Obiettivo creato.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio obiettivo.', 'error');
        }
      });

      dialog.querySelector('#btn-pr-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina obiettivo',
          message: `Vuoi eliminare "${proj.title}"? Le attività collegate resteranno salvate.`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteProject(initial.id);
          showToast('Obiettivo eliminato.');
        }
      });
    }
  });
}

/* ==================== MODALE ABITUDINE PERSONALIZZATA ==================== */
export function openHabitModal(initial = {}) {
  const isEdit = Boolean(initial.id);
  const hab = {
    name: initial.name || '',
    icon: initial.icon || '🌿',
    unit: initial.unit || 'min',
    dailyTarget: Number(initial.dailyTarget ?? 30),
    step: Number(initial.step ?? 5),
    color: initial.color || WARM_HABIT_COLORS[0]
  };

  openModal({
    title: isEdit ? 'Modifica abitudine' : 'Nuova abitudine personalizzata',
    bodyHTML: `
      <form id="habit-form" class="form-grid">
        <div class="form-row-2">
          <div class="form-field">
            <label for="hb-name">Nome abitudine *</label>
            <input id="hb-name" class="input" type="text" required maxlength="60" value="${escapeHTML(hab.name)}" placeholder="Es. Meditazione, Stretching...">
          </div>
          <div class="form-field">
            <label for="hb-icon">Icona (emoji)</label>
            <input id="hb-icon" class="input" type="text" maxlength="4" value="${escapeHTML(hab.icon)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="hb-target">Obiettivo giornaliero *</label>
            <input id="hb-target" class="input" type="number" min="0.5" max="10000" step="0.5" required value="${hab.dailyTarget}">
          </div>
          <div class="form-field">
            <label for="hb-unit">Unità di misura *</label>
            <input id="hb-unit" class="input" type="text" required maxlength="24" value="${escapeHTML(hab.unit)}" placeholder="min, km, bicchieri, ore, pagine...">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="hb-step">Incremento rapido (+/-)</label>
            <input id="hb-step" class="input" type="number" min="0.25" max="1000" step="0.25" required value="${hab.step}">
          </div>
          <div class="form-field">
            <label for="hb-color">Colore caldo</label>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px;">
              ${WARM_HABIT_COLORS.map(
                (hex) =>
                  `<button type="button" data-hb-hex="${hex}" style="width:26px;height:26px;border-radius:50%;border:2px solid var(--border-strong);background:${hex};cursor:pointer;" aria-label="Colore ${hex}"></button>`
              ).join('')}
              <input id="hb-color" type="color" value="${escapeHTML(hab.color)}" style="width:36px;height:30px;border:none;background:none;cursor:pointer;">
            </div>
          </div>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-hb-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="habit-form" class="btn btn-primary">Salva abitudine</button>
    `,
    onMount(dialog) {
      const colorInput = dialog.querySelector('#hb-color');
      dialog.querySelectorAll('[data-hb-hex]').forEach((btn) => {
        btn.addEventListener('click', () => {
          colorInput.value = btn.dataset.hbHex;
        });
      });

      dialog.querySelector('#habit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveHabit({
            id: initial.id,
            name: dialog.querySelector('#hb-name').value,
            icon: dialog.querySelector('#hb-icon').value,
            dailyTarget: Number(dialog.querySelector('#hb-target').value),
            unit: dialog.querySelector('#hb-unit').value,
            step: Number(dialog.querySelector('#hb-step').value),
            color: colorInput.value
          });
          closeModal();
          showToast(isEdit ? 'Abitudine aggiornata.' : 'Nuova abitudine creata.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio abitudine.', 'error');
        }
      });

      dialog.querySelector('#btn-hb-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina abitudine',
          message: `Vuoi eliminare "${hab.name}" dal monitoraggio giornaliero?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteHabit(initial.id);
          showToast('Abitudine eliminata.');
        }
      });
    }
  });
}

/* ==================== MODALE MOVIMENTO FINANZIARIO ==================== */
export async function openTransactionModal(initial = {}) {
  const targetId = initial.masterId || initial.id || null;
  const masterRecord = targetId ? await plannerService.getTransactionById(targetId) : null;
  const src = masterRecord || initial;
  const isEdit = Boolean(targetId && masterRecord);

  const [categories, trips, people] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getTrips({ filter: 'all' }),
    plannerService.getTransactionPeople()
  ]);

  const tx = {
    type: src.type === 'income' ? 'income' : 'expense',
    amountEuros: src.amountCents ? centsToInputEuros(src.amountCents) : '',
    date: src.date || todayLocalISO(),
    categoryId: src.categoryId || categories[0]?.id || 'cat-personal',
    description: src.description || '',
    person: src.person || '',
    recurrence: src.recurrence || 'none',
    recurrenceInterval: normalizeRecurrenceInterval(src.recurrenceInterval),
    recurrenceUntil: src.recurrenceUntil || '',
    tripId: src.tripId || ''
  };

  openModal({
    title: isEdit ? 'Modifica movimento finanziario' : 'Nuova spesa o entrata',
    bodyHTML: `
      <form id="tx-form" class="form-grid">
        <div class="form-row-2">
          <div class="form-field">
            <label for="tx-type">Tipo movimento *</label>
            <select id="tx-type" class="select">
              <option value="expense" ${tx.type === 'expense' ? 'selected' : ''}>− Uscita / Spesa</option>
              <option value="income" ${tx.type === 'income' ? 'selected' : ''}>+ Entrata</option>
            </select>
          </div>
          <div class="form-field">
            <label for="tx-amount">Importo (€) *</label>
            <input id="tx-amount" class="input" type="text" inputmode="decimal" required value="${escapeHTML(tx.amountEuros)}" placeholder="Es. 24,50">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tx-date">Data *</label>
            <input id="tx-date" class="input" type="date" required value="${escapeHTML(tx.date)}">
          </div>
          <div class="form-field">
            <label for="tx-category">Categoria</label>
            <select id="tx-category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === tx.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <div class="field-label-bar">
              <label for="tx-desc">Descrizione</label>
              ${renderVoiceFieldControls('tx-desc', { showListen: false })}
            </div>
            <input id="tx-desc" class="input" type="text" maxlength="160" value="${escapeHTML(tx.description)}" placeholder="Es. Spesa supermercato, Stipendio, Bolletta...">
            <div class="voice-live-status" data-voice-status="tx-desc"></div>
          </div>
          <div class="form-field">
            <label for="tx-person">Persona (chi ha sostenuto la spesa)</label>
            <input id="tx-person" class="input" type="text" maxlength="60" list="tx-people-list" value="${escapeHTML(tx.person)}" placeholder="Es. Marco, Giulia (opzionale)">
            <datalist id="tx-people-list">
              ${people.map((p) => `<option value="${escapeHTML(p)}"></option>`).join('')}
            </datalist>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tx-recurrence">Movimento ricorrente</label>
            <div style="display:flex;gap:8px;align-items:center;">
              <select id="tx-recurrence" class="select" style="flex:1;">
                <option value="none" ${tx.recurrence === 'none' ? 'selected' : ''}>Nessuna</option>
                <option value="daily" ${tx.recurrence === 'daily' ? 'selected' : ''}>Giorni</option>
                <option value="weekly" ${tx.recurrence === 'weekly' ? 'selected' : ''}>Settimane</option>
                <option value="monthly" ${tx.recurrence === 'monthly' ? 'selected' : ''}>Mesi</option>
                <option value="yearly" ${tx.recurrence === 'yearly' ? 'selected' : ''}>Anni</option>
              </select>
              <div id="tx-rec-interval-wrap" style="display:${tx.recurrence !== 'none' ? 'flex' : 'none'};align-items:center;gap:6px;flex-shrink:0;">
                <span style="font-size:0.84rem;color:var(--text-secondary);">ogni</span>
                <input id="tx-recurrence-interval" class="input" type="number" min="1" max="99" step="1" value="${normalizeRecurrenceInterval(src.recurrenceInterval)}" style="width:66px;text-align:center;" aria-label="Ogni quanti periodi">
              </div>
            </div>
          </div>
          <div class="form-field">
            <label for="tx-until">Fine ricorrenza (opzionale)</label>
            <input id="tx-until" class="input" type="date" value="${escapeHTML(tx.recurrenceUntil)}">
          </div>
        </div>

        <div class="form-field">
          <label for="tx-trip">Associa al budget di un Viaggio (opzionale)</label>
          <select id="tx-trip" class="select">
            <option value="">— Nessun viaggio —</option>
            ${trips
              .map(
                (tr) =>
                  `<option value="${escapeHTML(tr.id)}" ${tr.id === tx.tripId ? 'selected' : ''}>✈️ ${escapeHTML(tr.title)}</option>`
              )
              .join('')}
          </select>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-tx-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="tx-form" class="btn btn-primary">Salva movimento</button>
    `,
    onMount(dialog) {
      const txRecSelect = dialog.querySelector('#tx-recurrence');
      const txRecWrap = dialog.querySelector('#tx-rec-interval-wrap');
      txRecSelect?.addEventListener('change', () => {
        if (txRecWrap) txRecWrap.style.display = txRecSelect.value !== 'none' ? 'flex' : 'none';
      });

      dialog.querySelector('#tx-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveTransaction({
            id: isEdit ? targetId : undefined,
            type: dialog.querySelector('#tx-type').value,
            amountEuros: dialog.querySelector('#tx-amount').value,
            date: dialog.querySelector('#tx-date').value,
            categoryId: dialog.querySelector('#tx-category').value,
            description: dialog.querySelector('#tx-desc').value,
            person: dialog.querySelector('#tx-person')?.value || '',
            recurrence: dialog.querySelector('#tx-recurrence').value,
            recurrenceInterval: Number(dialog.querySelector('#tx-recurrence-interval')?.value || 1),
            recurrenceUntil: dialog.querySelector('#tx-until').value,
            tripId: dialog.querySelector('#tx-trip').value || null
          });
          closeModal();
          showToast(isEdit ? 'Movimento aggiornato.' : 'Movimento registrato.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio movimento.', 'error');
        }
      });

      dialog.querySelector('#btn-tx-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina movimento',
          message: 'Vuoi eliminare questo movimento finanziario?',
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteTransaction(targetId);
          showToast('Movimento eliminato.');
        }
      });
    }
  });
}

/* ==================== MODALE VIAGGIO ==================== */
export async function openTripModal(initial = {}) {
  const categories = await plannerService.getCategories();
  const isEdit = Boolean(initial.id);
  const fullTrip = isEdit ? await plannerService.getTripById(initial.id) : null;
  const src = fullTrip || initial;

  const tr = {
    title: src.title || '',
    destination: src.destination || '',
    startDate: src.startDate || todayLocalISO(),
    endDate: src.endDate || src.startDate || todayLocalISO(),
    budgetEuros: src.budgetCents ? centsToInputEuros(src.budgetCents) : '',
    categoryId: src.categoryId || 'cat-personal',
    bookingsText: src.bookingsText || '',
    itineraryText: src.itineraryText || '',
    notes: src.notes || ''
  };

  openModal({
    title: isEdit ? 'Modifica viaggio' : 'Pianifica nuovo viaggio',
    size: 'lg',
    bodyHTML: `
      <form id="trip-form" class="form-grid">
        <div class="form-row-2">
          <div class="form-field">
            <div class="field-label-bar">
              <label for="tr-title">Nome del viaggio *</label>
              ${renderVoiceFieldControls('tr-title', { showListen: false })}
            </div>
            <input id="tr-title" class="input" type="text" required maxlength="140" value="${escapeHTML(tr.title)}" placeholder="Es. Weekend a Firenze, Vacanza estiva...">
            <div class="voice-live-status" data-voice-status="tr-title"></div>
          </div>
          <div class="form-field">
            <label for="tr-dest">Destinazione</label>
            <input id="tr-dest" class="input" type="text" maxlength="140" value="${escapeHTML(tr.destination)}" placeholder="Città, regione o Paese...">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tr-start">Data partenza *</label>
            <input id="tr-start" class="input" type="date" required value="${escapeHTML(tr.startDate)}">
          </div>
          <div class="form-field">
            <label for="tr-end">Data ritorno *</label>
            <input id="tr-end" class="input" type="date" required value="${escapeHTML(tr.endDate)}">
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="tr-budget">Budget previsto (€)</label>
            <input id="tr-budget" class="input" type="text" inputmode="decimal" value="${escapeHTML(tr.budgetEuros)}" placeholder="Es. 600,00">
          </div>
          <div class="form-field">
            <label for="tr-cat">Categoria</label>
            <select id="tr-cat" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === tr.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="tr-bookings">Prenotazioni (voli, treni, hotel, codici)</label>
            ${renderVoiceFieldControls('tr-bookings', { showListen: true })}
          </div>
          <textarea id="tr-bookings" class="textarea" placeholder="Es. Treno Frecciarossa 09:15 PNR ABC123, Hotel Centro check-in ore 14...">${escapeHTML(tr.bookingsText)}</textarea>
          <div class="voice-live-status" data-voice-status="tr-bookings"></div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="tr-itinerary">Itinerario e tappe</label>
            ${renderVoiceFieldControls('tr-itinerary', { showListen: true })}
          </div>
          <textarea id="tr-itinerary" class="textarea" placeholder="Giorno 1: arrivo e visita centro storico...">${escapeHTML(tr.itineraryText)}</textarea>
          <div class="voice-live-status" data-voice-status="tr-itinerary"></div>
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="tr-notes">Documenti, bagaglio e note utili</label>
            ${renderVoiceFieldControls('tr-notes', { showListen: true })}
          </div>
          <textarea id="tr-notes" class="textarea" placeholder="Carta d'identità, biglietti, cose da mettere in valigia...">${escapeHTML(tr.notes)}</textarea>
          <div class="voice-live-status" data-voice-status="tr-notes"></div>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-tr-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="trip-form" class="btn btn-primary">Salva viaggio</button>
    `,
    onMount(dialog) {
      dialog.querySelector('#trip-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveTrip({
            id: initial.id,
            title: dialog.querySelector('#tr-title').value,
            destination: dialog.querySelector('#tr-dest').value,
            startDate: dialog.querySelector('#tr-start').value,
            endDate: dialog.querySelector('#tr-end').value,
            budgetEuros: dialog.querySelector('#tr-budget').value,
            categoryId: dialog.querySelector('#tr-cat').value,
            bookingsText: dialog.querySelector('#tr-bookings').value,
            itineraryText: dialog.querySelector('#tr-itinerary').value,
            notes: dialog.querySelector('#tr-notes').value
          });
          closeModal();
          showToast(isEdit ? 'Viaggio aggiornato.' : 'Viaggio pianificato.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio viaggio.', 'error');
        }
      });

      dialog.querySelector('#btn-tr-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina viaggio',
          message: `Vuoi eliminare il viaggio "${tr.title}"?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteTrip(initial.id);
          showToast('Viaggio eliminato.');
        }
      });
    }
  });
}

/* ==================== MODALE DOCUMENTO D'ARCHIVIO ==================== */
export async function openDocumentModal(initial = {}) {
  const [categories, projects, trips] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getProjects({ status: 'all' }),
    plannerService.getTrips({ filter: 'all' })
  ]);
  const isEdit = Boolean(initial.id);

  const doc = {
    title: initial.title || '',
    categoryId: initial.categoryId || 'cat-personal',
    description: initial.description || '',
    tagsText: initial.tagsText || '',
    externalUrl: initial.externalUrl || '',
    fileName: initial.fileName || '',
    sizeBytes: Number(initial.sizeBytes || 0),
    projectId: initial.projectId || '',
    tripId: initial.tripId || ''
  };

  openModal({
    title: isEdit ? 'Modifica documento in archivio' : 'Nuovo documento in archivio',
    size: 'lg',
    bodyHTML: `
      <form id="doc-form" class="form-grid">
        <div class="form-row-2">
          <div class="form-field">
            <div class="field-label-bar">
              <label for="dc-title">Titolo documento *</label>
              ${renderVoiceFieldControls('dc-title', { showListen: false })}
            </div>
            <input id="dc-title" class="input" type="text" required maxlength="150" value="${escapeHTML(doc.title)}" placeholder="Es. Garanzia elettrodomestico, Polizza, Biglietto...">
            <div class="voice-live-status" data-voice-status="dc-title"></div>
          </div>
          <div class="form-field">
            <label for="dc-cat">Categoria</label>
            <select id="dc-cat" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHTML(c.id)}" ${c.id === doc.categoryId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="dc-file">Allega copia locale in memoria (PDF, immagine, testo — max 5 MB)</label>
          <input id="dc-file" class="input" type="file" style="padding:7px;">
          ${
            doc.fileName
              ? `<div style="display:flex;align-items:center;justify-content:space-between;font-size:0.82rem;color:var(--accent-secondary);margin-top:4px;">
                  <span>📎 File attuale: <strong>${escapeHTML(doc.fileName)}</strong> (${(doc.sizeBytes / 1024).toFixed(1)} KB)</span>
                  <label style="color:var(--danger);cursor:pointer;"><input type="checkbox" id="dc-remove-file"> Rimuovi allegato</label>
                </div>`
              : ''
          }
        </div>

        <div class="form-field">
          <label for="dc-url">Oppure collegamento esterno / percorso di riferimento</label>
          <input id="dc-url" class="input" type="text" maxlength="300" value="${escapeHTML(doc.externalUrl)}" placeholder="Es. https://drive.google.com/... o posizione faldone">
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="dc-proj">Associa a un Obiettivo (opzionale)</label>
            <select id="dc-proj" class="select">
              <option value="">— Nessun obiettivo —</option>
              ${projects
                .map(
                  (p) =>
                    `<option value="${escapeHTML(p.id)}" ${p.id === doc.projectId ? 'selected' : ''}>🎯 ${escapeHTML(p.title)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="dc-trip">Associa a un Viaggio (opzionale)</label>
            <select id="dc-trip" class="select">
              <option value="">— Nessun viaggio —</option>
              ${trips
                .map(
                  (tr) =>
                    `<option value="${escapeHTML(tr.id)}" ${tr.id === doc.tripId ? 'selected' : ''}>✈️ ${escapeHTML(tr.title)}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="dc-tags">Parole chiave / Tag (separati da virgola)</label>
          <input id="dc-tags" class="input" type="text" maxlength="140" value="${escapeHTML(doc.tagsText)}" placeholder="Es. casa, garanzia, 2026, fiscale">
        </div>

        <div class="form-field">
          <div class="field-label-bar">
            <label for="dc-desc">Note descrittive</label>
            ${renderVoiceFieldControls('dc-desc', { showListen: true })}
          </div>
          <textarea id="dc-desc" class="textarea" placeholder="Annota scadenze, numeri di pratica o riepilogo del documento...">${escapeHTML(doc.description)}</textarea>
          <div class="voice-live-status" data-voice-status="dc-desc"></div>
        </div>
      </form>
    `,
    footerHTML: `
      ${isEdit ? '<button type="button" class="btn btn-danger" id="btn-dc-delete" style="margin-right:auto;">Elimina</button>' : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="doc-form" class="btn btn-primary">Salva documento</button>
    `,
    onMount(dialog) {
      dialog.querySelector('#doc-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const fileInput = dialog.querySelector('#dc-file');
          const pickedFile = fileInput?.files?.[0] || null;
          let newAttachment = null;

          if (pickedFile) {
            if (pickedFile.size > MAX_ATTACHMENT_BYTES) {
              throw new Error("Il file selezionato supera il limite di 5 MB. Usa un file più leggero o un link esterno.");
            }
            const dataUrl = await readFileAsDataURL(pickedFile);
            newAttachment = {
              fileName: pickedFile.name,
              mimeType: pickedFile.type || 'application/octet-stream',
              sizeBytes: pickedFile.size,
              dataUrl
            };
          }

          await plannerService.saveDocument({
            id: initial.id,
            title: dialog.querySelector('#dc-title').value,
            categoryId: dialog.querySelector('#dc-cat').value,
            externalUrl: dialog.querySelector('#dc-url').value,
            projectId: dialog.querySelector('#dc-proj').value || null,
            tripId: dialog.querySelector('#dc-trip').value || null,
            tagsText: dialog.querySelector('#dc-tags').value,
            description: dialog.querySelector('#dc-desc').value,
            removeAttachment: Boolean(dialog.querySelector('#dc-remove-file')?.checked),
            newAttachment
          });
          closeModal();
          showToast(isEdit ? 'Documento aggiornato.' : 'Documento archiviato.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio documento.', 'error');
        }
      });

      dialog.querySelector('#btn-dc-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina documento',
          message: `Vuoi eliminare "${doc.title}" dall'archivio?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteDocument(initial.id);
          showToast('Documento eliminato.');
        }
      });
    }
  });
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossibile leggere il file selezionato.'));
    reader.readAsDataURL(file);
  });
}

/* ==================== MODALE PRODOTTO LISTA SPESA ==================== */
export function openShoppingItemModal(initial = {}) {
  const isEdit = Boolean(initial?.id);
  const item = {
    name: initial.name || '',
    quantity: initial.quantity || '',
    unit: initial.unit || '',
    category: initial.category || 'Alimentari',
    note: initial.note || '',
    addedBy: initial.addedBy || '',
    checked: Boolean(initial.checked)
  };

  openModal({
    title: isEdit ? 'Modifica Prodotto' : 'Nuovo Prodotto nella Lista',
    bodyHTML: `
      <form id="shopping-item-form" class="form-grid">
        <div class="field">
          <div class="field-label-row">
            <label for="sh-name">Prodotto *</label>
            ${renderVoiceFieldControls('sh-name', { showListen: false })}
          </div>
          <input id="sh-name" class="input" type="text" required maxlength="120" value="${escapeHTML(item.name)}" placeholder="Es. Latte parzialmente scremato">
          <div class="voice-status-line" data-voice-status="sh-name"></div>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label for="sh-qty">Quantità</label>
            <input id="sh-qty" class="input" type="text" maxlength="30" value="${escapeHTML(item.quantity)}" placeholder="Es. 2">
          </div>
          <div class="field">
            <label for="sh-unit">Unità</label>
            <input id="sh-unit" class="input" type="text" maxlength="30" value="${escapeHTML(item.unit)}" placeholder="Es. litri, confezioni, kg">
          </div>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label for="sh-cat">Reparto / Categoria</label>
            <select id="sh-cat" class="select">
              ${SHOPPING_CATEGORIES.map(
                (c) => `<option value="${escapeHTML(c)}" ${c === item.category ? 'selected' : ''}>${escapeHTML(c)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="sh-by">Chi ha aggiunto</label>
            <input id="sh-by" class="input" type="text" maxlength="50" value="${escapeHTML(item.addedBy)}" placeholder="Es. Marco (opzionale)">
          </div>
        </div>

        <div class="field">
          <div class="field-label-row">
            <label for="sh-note">Note / Marca</label>
            ${renderVoiceFieldControls('sh-note', { showListen: false })}
          </div>
          <input id="sh-note" class="input" type="text" maxlength="200" value="${escapeHTML(item.note)}" placeholder="Es. Senza lattosio, biologico">
          <div class="voice-status-line" data-voice-status="sh-note"></div>
        </div>

        ${
          isEdit
            ? `
          <label style="display:flex;align-items:center;gap:8px;font-size:0.9rem;cursor:pointer;">
            <input type="checkbox" id="sh-checked" ${item.checked ? 'checked' : ''}>
            <span>Già acquistato / nel carrello</span>
          </label>
        `
            : ''
        }
      </form>
    `,
    footerHTML: `
      ${isEdit ? `<button type="button" class="btn btn-danger" id="btn-sh-delete" style="margin-right:auto;">Elimina</button>` : ''}
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="shopping-item-form" class="btn btn-primary">${isEdit ? 'Salva' : 'Aggiungi'}</button>
    `,
    onMount(dialog) {
      dialog.querySelector('#shopping-item-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveShoppingItem({
            id: initial.id,
            name: dialog.querySelector('#sh-name').value,
            quantity: dialog.querySelector('#sh-qty').value,
            unit: dialog.querySelector('#sh-unit').value,
            category: dialog.querySelector('#sh-cat').value,
            addedBy: dialog.querySelector('#sh-by').value,
            note: dialog.querySelector('#sh-note').value,
            checked: isEdit ? Boolean(dialog.querySelector('#sh-checked')?.checked) : false
          });
          closeModal();
          showToast(isEdit ? 'Prodotto aggiornato.' : 'Prodotto aggiunto alla lista della spesa.');
        } catch (err) {
          showToast(err.message || 'Errore salvataggio prodotto.', 'error');
        }
      });

      dialog.querySelector('#btn-sh-delete')?.addEventListener('click', async () => {
        const ok = await confirmModal({
          title: 'Elimina prodotto',
          message: `Vuoi rimuovere "${item.name}" dalla lista della spesa?`,
          confirmLabel: 'Elimina',
          danger: true
        });
        if (ok) {
          await plannerService.deleteShoppingItem(initial.id);
          showToast('Prodotto rimosso dalla lista.');
        }
      });
    }
  });
}

/* ==================== ASSISTENTE RAPIDO INTELLIGENTE (NLP + VOCE) ==================== */
export async function openSmartAssistantModal(initialText = '') {
  const [categories, people] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getTransactionPeople()
  ]);
  const todayYMD = todayLocalISO();

  const resolveCategoryIdByName = (name) => {
    const target = String(name || '').trim().toLowerCase();
    const match = categories.find((c) => c.name.toLowerCase() === target);
    return match ? match.id : categories[0]?.id || 'cat-personal';
  };

  openModal({
    title: '✨ Assistente rapido (Testo o Voce)',
    size: 'lg',
    bodyHTML: `
      <div class="form-grid" style="gap:14px;">
        <div class="form-field">
          <div class="field-label-bar">
            <label for="smart-nl-input">Scrivi o detta la tua richiesta in italiano</label>
            ${renderVoiceFieldControls('smart-nl-input', { showListen: false })}
          </div>
          <input
            id="smart-nl-input"
            class="input"
            type="text"
            value="${escapeHTML(initialText)}"
            placeholder="Es. Domani alle 10 visita medica · Ho speso 35 euro al supermercato · Compra latte e pane"
            autocomplete="off"
          >
          <div class="voice-live-status" data-voice-status="smart-nl-input"></div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          <button type="button" class="btn btn-ghost btn-sm" data-smart-example="Domani alle 10 ho una visita medica">📅 Visita medica</button>
          <button type="button" class="btn btn-ghost btn-sm" data-smart-example="Fra tre giorni scade l'assicurazione">⏳ Scadenza</button>
          <button type="button" class="btn btn-ghost btn-sm" data-smart-example="Ho speso 35 euro al supermercato">💶 Spesa 35€</button>
          <button type="button" class="btn btn-ghost btn-sm" data-smart-example="Compra latte, pane, pomodori e due confezioni di pasta">🛒 Lista spesa</button>
          <button type="button" class="btn btn-ghost btn-sm" data-smart-example="Compleanno di Marco il 15 maggio 1988">🎂 Compleanno</button>
        </div>

        <div id="smart-nl-preview" class="card" style="padding:14px;background:var(--bg-subtle, rgba(0,0,0,0.02));"></div>
      </div>
    `,
    footerHTML: `
      <button type="button" class="btn btn-secondary" data-modal-close>Chiudi</button>
      <button type="button" class="btn btn-primary" id="btn-smart-confirm" disabled>Conferma e salva</button>
    `,
    onMount(dialog) {
      const inputEl = dialog.querySelector('#smart-nl-input');
      const previewEl = dialog.querySelector('#smart-nl-preview');
      const confirmBtn = dialog.querySelector('#btn-smart-confirm');
      let currentParsed = null;

      const renderPreview = () => {
        const raw = inputEl.value.trim();
        if (!raw) {
          currentParsed = null;
          confirmBtn.disabled = true;
          previewEl.innerHTML = `<p style="font-size:0.86rem;color:var(--text-muted);margin:0;">Scrivi una frase o tocca <strong>🎙️ Detta</strong> per vedere l’anteprima modificabile prima di salvare.</p>`;
          return;
        }

        const parsed = parseNaturalInput(raw, { todayYMD });
        currentParsed = parsed;
        confirmBtn.disabled = false;

        const warningsHTML =
          parsed.warnings.length > 0
            ? `<div style="margin-bottom:10px;padding:8px 10px;border-radius:var(--radius-sm);background:var(--accent-amber-soft);font-size:0.82rem;">⚠️ ${parsed.warnings.map((w) => escapeHTML(w)).join(' ')}</div>`
            : '';

        if (parsed.intent === 'shopping') {
          const items = parsed.data.items || [];
          confirmBtn.disabled = items.length === 0;
          previewEl.innerHTML = `
            <div style="font-weight:650;margin-bottom:8px;">🛒 Rilevata: Lista della Spesa (${items.length} ${items.length === 1 ? 'prodotto' : 'prodotti'})</div>
            ${warningsHTML}
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
              ${items
                .map((it) => {
                  const q = [it.quantity, it.unit].filter(Boolean).join(' ');
                  return `<span class="badge">${escapeHTML(it.name)}${q ? ` (${escapeHTML(q)})` : ''}</span>`;
                })
                .join('')}
            </div>
            <div class="form-field">
              <label for="sp-shop-cat">Reparto predefinito</label>
              <select id="sp-shop-cat" class="select">
                ${SHOPPING_CATEGORIES.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('')}
              </select>
            </div>
          `;
        } else if (parsed.intent === 'transaction') {
          const d = parsed.data;
          const catId = resolveCategoryIdByName(d.suggestedCategoryName);
          previewEl.innerHTML = `
            <div style="font-weight:650;margin-bottom:8px;">💶 Rilevata: ${d.type === 'income' ? 'Entrata' : 'Spesa familiare'}</div>
            ${warningsHTML}
            <div class="form-grid" style="gap:10px;">
              <div class="form-row-2">
                <div class="form-field">
                  <label for="sp-tx-amount">Importo (€) *</label>
                  <input id="sp-tx-amount" class="input" type="text" inputmode="decimal" value="${d.amountCents > 0 ? escapeHTML(centsToInputEuros(d.amountCents)) : ''}" placeholder="Es. 35,00">
                </div>
                <div class="form-field">
                  <label for="sp-tx-date">Data *</label>
                  <input id="sp-tx-date" class="input" type="date" value="${escapeHTML(d.date)}">
                </div>
              </div>
              <div class="form-row-2">
                <div class="form-field">
                  <label for="sp-tx-cat">Categoria</label>
                  <select id="sp-tx-cat" class="select">
                    ${categories
                      .map((c) => `<option value="${escapeHTML(c.id)}" ${c.id === catId ? 'selected' : ''}>${escapeHTML(c.name)}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label for="sp-tx-person">Persona (opzionale)</label>
                  <input id="sp-tx-person" class="input" type="text" list="sp-people-list" value="${escapeHTML(d.person || '')}" placeholder="Chi ha pagato?">
                  <datalist id="sp-people-list">
                    ${people.map((p) => `<option value="${escapeHTML(p)}"></option>`).join('')}
                  </datalist>
                </div>
              </div>
              <div class="form-field">
                <label for="sp-tx-desc">Descrizione</label>
                <input id="sp-tx-desc" class="input" type="text" value="${escapeHTML(d.description)}">
              </div>
            </div>
          `;
        } else if (parsed.intent === 'event') {
          const d = parsed.data;
          const km = EVENT_KINDS[d.eventKind] || EVENT_KINDS.appointment;
          previewEl.innerHTML = `
            <div style="font-weight:650;margin-bottom:8px;">${km.icon} Rilevato: ${escapeHTML(km.label)}</div>
            ${warningsHTML}
            <div class="form-grid" style="gap:10px;">
              <div class="form-field">
                <label for="sp-ev-title">Titolo *</label>
                <input id="sp-ev-title" class="input" type="text" value="${escapeHTML(d.title)}">
              </div>
              <div class="form-row-2">
                <div class="form-field">
                  <label for="sp-ev-date">Data *</label>
                  <input id="sp-ev-date" class="input" type="date" value="${escapeHTML(d.date)}">
                </div>
                <div class="form-field">
                  <label for="sp-ev-time">Ora</label>
                  <input id="sp-ev-time" class="input" type="time" value="${escapeHTML(d.startTime)}">
                </div>
              </div>
              <div class="form-row-2">
                <div class="form-field">
                  <label for="sp-ev-kind">Tipo</label>
                  <select id="sp-ev-kind" class="select">
                    ${Object.values(EVENT_KINDS)
                      .map((k) => `<option value="${k.id}" ${k.id === d.eventKind ? 'selected' : ''}>${k.icon} ${escapeHTML(k.label)}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="form-field">
                  <label for="sp-ev-rem">Promemoria</label>
                  <select id="sp-ev-rem" class="select">
                    ${REMINDER_OPTIONS.map((opt) => `<option value="${opt.value}" ${opt.value === d.reminderMin ? 'selected' : ''}>${escapeHTML(opt.label)}</option>`).join('')}
                  </select>
                </div>
              </div>
            </div>
          `;
        } else {
          const d = parsed.data;
          previewEl.innerHTML = `
            <div style="font-weight:650;margin-bottom:8px;">✓ Rilevata: Attività (To-Do)</div>
            ${warningsHTML}
            <div class="form-grid" style="gap:10px;">
              <div class="form-field">
                <label for="sp-tk-title">Titolo *</label>
                <input id="sp-tk-title" class="input" type="text" value="${escapeHTML(d.title)}">
              </div>
              <div class="form-field">
                <label for="sp-tk-due">Scadenza (opzionale)</label>
                <input id="sp-tk-due" class="input" type="date" value="${escapeHTML(d.dueDate || '')}">
              </div>
            </div>
          `;
        }
      };

      inputEl.addEventListener('input', renderPreview);
      dialog.querySelectorAll('[data-smart-example]').forEach((btn) => {
        btn.addEventListener('click', () => {
          inputEl.value = btn.dataset.smartExample;
          renderPreview();
          inputEl.focus();
        });
      });

      confirmBtn.addEventListener('click', async () => {
        if (!currentParsed) return;
        try {
          if (currentParsed.intent === 'shopping') {
            const cat = previewEl.querySelector('#sp-shop-cat')?.value || 'Alimentari';
            const added = await plannerService.addShoppingItemsBatch(currentParsed.data.items, { category: cat });
            closeModal();
            showToast(`Aggiunti ${added.length} prodotti alla Lista della Spesa.`);
          } else if (currentParsed.intent === 'transaction') {
            await plannerService.saveTransaction({
              type: currentParsed.data.type,
              amountEuros: previewEl.querySelector('#sp-tx-amount')?.value || '',
              date: previewEl.querySelector('#sp-tx-date')?.value || todayYMD,
              categoryId: previewEl.querySelector('#sp-tx-cat')?.value || categories[0]?.id,
              person: previewEl.querySelector('#sp-tx-person')?.value || '',
              description: previewEl.querySelector('#sp-tx-desc')?.value || ''
            });
            closeModal();
            showToast('Movimento finanziario registrato.');
          } else if (currentParsed.intent === 'event') {
            const kind = previewEl.querySelector('#sp-ev-kind')?.value || 'appointment';
            await plannerService.saveEvent({
              title: previewEl.querySelector('#sp-ev-title')?.value || '',
              date: previewEl.querySelector('#sp-ev-date')?.value || todayYMD,
              startTime: previewEl.querySelector('#sp-ev-time')?.value || '09:00',
              durationMin: currentParsed.data.durationMin || 60,
              eventKind: kind,
              originYear: currentParsed.data.originYear || null,
              recurrence: kind === 'birthday' || kind === 'anniversary' ? 'yearly' : 'none',
              reminderMin: Number(previewEl.querySelector('#sp-ev-rem')?.value || 0)
            });
            closeModal();
            showToast('Evento salvato in Agenda.');
          } else {
            await plannerService.saveTask({
              title: previewEl.querySelector('#sp-tk-title')?.value || '',
              dueDate: previewEl.querySelector('#sp-tk-due')?.value || '',
              priority: 'medium',
              horizon: 'daily'
            });
            closeModal();
            showToast('Attività aggiunta alla To-Do List.');
          }
        } catch (err) {
          showToast(err.message || 'Errore nel salvataggio.', 'error');
        }
      });

      renderPreview();
    }
  });
}

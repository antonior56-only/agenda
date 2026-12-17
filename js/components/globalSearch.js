import { renderVoiceFieldControls } from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML } from '../core/utils.js';
import { plannerService } from '../services/plannerService.js';
import {
  closeModal,
  openDiaryModal,
  openDocumentModal,
  openEventModal,
  openModal,
  openNoteModal,
  openProjectModal,
  openTaskModal,
  openTransactionModal,
  openTripModal
} from './modal.js';

/**
 * Finestra di Ricerca Globale Trasversale (Ctrl+K su PC / lente su Mobile)
 * con supporto anche a ricerca vocale in italiano.
 */
export function openGlobalSearchModal() {
  openModal({
    title: 'Ricerca Globale nel Planner',
    size: 'lg',
    bodyHTML: `
      <div class="form-grid">
        <div class="form-field">
          <div class="field-label-bar">
            <label for="global-search-input">Cerca in Agenda, To-Do, Obiettivi, Finanze, Diario, Note, Viaggi e Archivio</label>
            ${renderVoiceFieldControls('global-search-input', { showListen: false })}
          </div>
          <input id="global-search-input" class="input" type="search" placeholder="Digita o detta una parola chiave..." autocomplete="off">
          <div class="voice-live-status" data-voice-status="global-search-input"></div>
        </div>
        <div id="global-search-results" class="global-search-results">
          <div class="empty-state">Inizia a scrivere (o usa 🎙️ Detta) per cercare in tutta l'agenda.</div>
        </div>
      </div>
    `,
    onMount(dialog) {
      const inputEl = dialog.querySelector('#global-search-input');
      const resultsBox = dialog.querySelector('#global-search-results');

      const runQuery = async () => {
        const q = inputEl.value.trim();
        if (!q) {
          resultsBox.innerHTML = `<div class="empty-state">Inizia a scrivere (o usa 🎙️ Detta) per cercare in tutta l'agenda.</div>`;
          return;
        }

        const hits = await plannerService.globalSearch(q);
        if (hits.length === 0) {
          resultsBox.innerHTML = `<div class="empty-state">Nessun risultato trovato per "${escapeHTML(q)}".</div>`;
          return;
        }

        resultsBox.innerHTML = `
          <div class="item-list">
            ${hits
              .map(
                (h, idx) => `
              <button type="button" class="search-hit-row" data-hit-idx="${idx}">
                <span style="font-size:1.25rem;flex-shrink:0;">${h.icon}</span>
                <div style="flex:1;min-width:0;text-align:left;">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong style="font-size:0.95rem;">${escapeHTML(h.title)}</strong>
                    <span class="badge">${escapeHTML(h.sectionLabel)}</span>
                  </div>
                  ${
                    h.subtitle
                      ? `<div style="font-size:0.81rem;color:var(--text-secondary);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(h.subtitle)}</div>`
                      : ''
                  }
                </div>
                <span style="color:var(--text-muted);">Apri ›</span>
              </button>
            `
              )
              .join('')}
          </div>
        `;

        resultsBox.querySelectorAll('[data-hit-idx]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const hit = hits[Number(btn.dataset.hitIdx)];
            if (!hit) return;
            closeModal();
            await openSearchHit(hit);
          });
        });
      };

      inputEl?.addEventListener('input', runQuery);
    }
  });
}

async function openSearchHit(hit) {
  window.location.hash = hit.route;

  switch (hit.kind) {
    case 'event': {
      if (hit.date) store.setState({ selectedDate: hit.date, agendaMode: 'day' });
      const ev = await plannerService.getEventById(hit.id);
      if (ev) openEventModal(ev);
      break;
    }
    case 'task': {
      const tk = await plannerService.getTaskById(hit.id);
      if (tk) openTaskModal(tk);
      break;
    }
    case 'project': {
      const pr = await plannerService.getProjectById(hit.id);
      if (pr) openProjectModal(pr);
      break;
    }
    case 'note': {
      store.setState({ notesTab: 'notes' });
      const nt = await plannerService.getNoteById(hit.id);
      if (nt) openNoteModal(nt);
      break;
    }
    case 'diary': {
      store.setState({ notesTab: 'diary' });
      const dy = await plannerService.getNoteById(hit.id);
      if (dy) openDiaryModal(dy);
      break;
    }
    case 'transaction': {
      if (hit.date) store.setState({ financeMonthYMD: `${hit.date.slice(0, 7)}-01` });
      const tx = await plannerService.getTransactionById(hit.id);
      if (tx) openTransactionModal(tx);
      break;
    }
    case 'trip': {
      const tr = await plannerService.getTripById(hit.id);
      if (tr) openTripModal(tr);
      break;
    }
    case 'document': {
      const doc = await plannerService.getDocumentById(hit.id);
      if (doc) openDocumentModal(doc);
      break;
    }
  }
}

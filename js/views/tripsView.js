import { formatCurrencyIT } from '../core/csv.js';
import { buildTripSpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML, formatDateIT, parseLocalDate, todayLocalISO } from '../core/utils.js';
import {
  openDocumentModal,
  openTransactionModal,
  openTripModal
} from '../components/modal.js';
import { plannerService } from '../services/plannerService.js';

export async function renderTripsView(container) {
  const ui = store.getState();
  const [trips, categoriesMap] = await Promise.all([
    plannerService.getTrips({ filter: ui.tripsFilter }),
    plannerService.getCategoriesMap()
  ]);

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Viaggi</h1>
        <p class="page-subtitle">Pianifica destinazioni, prenotazioni, itinerari, documenti e budget di viaggio</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Filtro viaggi">
          <button type="button" class="segmented-btn ${ui.tripsFilter === 'all' ? 'active' : ''}" data-tr-filter="all">Tutti</button>
          <button type="button" class="segmented-btn ${ui.tripsFilter === 'upcoming' ? 'active' : ''}" data-tr-filter="upcoming">In programma</button>
          <button type="button" class="segmented-btn ${ui.tripsFilter === 'past' ? 'active' : ''}" data-tr-filter="past">Conclusi</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="trips-print-btn" title="Stampa o salva in PDF i viaggi">🖨️ Stampa / PDF</button>
        <button type="button" class="btn btn-primary" id="btn-new-trip">+ Nuovo viaggio</button>
      </div>
    </section>

    ${
      trips.length === 0
        ? `<div class="card empty-state">Nessun viaggio registrato. Clicca "+ Nuovo viaggio" per organizzare il prossimo itinerario!</div>`
        : `<div class="trips-grid">
            ${trips
              .map((tr) => {
                const cat = categoriesMap.get(tr.categoryId);
                const daysCount = computeTripDays(tr.startDate, tr.endDate);
                const overBudget = tr.budgetCents > 0 && tr.spentCents > tr.budgetCents;

                return `
                  <article class="project-card">
                    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                      <div>
                        <h2 style="font-size:1.15rem;font-weight:700;">✈️ ${escapeHTML(tr.title)}</h2>
                        <div class="item-meta" style="margin-top:4px;">
                          ${tr.destination ? `<strong>📍 ${escapeHTML(tr.destination)}</strong>` : ''}
                          <span>📅 ${escapeHTML(formatDateIT(tr.startDate))} → ${escapeHTML(formatDateIT(tr.endDate))} (${daysCount} gg)</span>
                          ${
                            cat
                              ? `<span class="badge"><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span>${escapeHTML(cat.name)}</span>`
                              : ''
                          }
                        </div>
                      </div>
                      <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-trip="${escapeHTML(tr.id)}" data-speak-id="trip-${escapeHTML(tr.id)}" title="Ascolta piano viaggio">🔊</button>
                    </div>

                    ${
                      tr.budgetCents > 0 || tr.spentCents > 0
                        ? `
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:0.82rem;font-weight:600;margin-bottom:5px;">
                          <span>Spese registrate: ${escapeHTML(formatCurrencyIT(tr.spentCents))}</span>
                          <span style="${overBudget ? 'color:var(--danger);' : ''}">
                            ${tr.budgetCents > 0 ? `Budget: ${escapeHTML(formatCurrencyIT(tr.budgetCents))}` : ''}
                          </span>
                        </div>
                        ${
                          tr.budgetCents > 0
                            ? `<div class="project-progress-bar">
                                <div class="project-progress-fill" style="width:${tr.budgetPct}%;background:${overBudget ? 'var(--danger)' : 'var(--accent-secondary)'};"></div>
                              </div>`
                            : ''
                        }
                      </div>
                    `
                        : ''
                    }

                    ${
                      tr.bookingsText
                        ? `<div class="trip-section-box"><strong>🎫 Prenotazioni:</strong>\n${escapeHTML(tr.bookingsText.slice(0, 170))}${tr.bookingsText.length > 170 ? '…' : ''}</div>`
                        : ''
                    }

                    ${
                      tr.itineraryText
                        ? `<div class="trip-section-box"><strong>🗺️ Itinerario:</strong>\n${escapeHTML(tr.itineraryText.slice(0, 170))}${tr.itineraryText.length > 170 ? '…' : ''}</div>`
                        : ''
                    }

                    ${
                      tr.linkedDocs.length > 0
                        ? `<div style="font-size:0.82rem;color:var(--text-secondary);">🗂️ <strong>${tr.linkedDocs.length}</strong> documenti collegati in Archivio</div>`
                        : ''
                    }

                    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:10px;border-top:1px solid var(--border-subtle);">
                      <button type="button" class="btn btn-secondary btn-sm" data-add-trip-exp="${escapeHTML(tr.id)}">+ Spesa</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-add-trip-doc="${escapeHTML(tr.id)}">+ Documento</button>
                      <button type="button" class="btn btn-ghost btn-sm" style="margin-left:auto;" data-edit-trip="${escapeHTML(tr.id)}">Apri scheda ›</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;

  container.querySelector('#trips-print-btn')?.addEventListener('click', () => {
    window.print();
  });

  container.querySelectorAll('[data-tr-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ tripsFilter: btn.dataset.trFilter });
    });
  });

  container.querySelector('#btn-new-trip')?.addEventListener('click', () => {
    openTripModal({});
  });

  container.querySelectorAll('[data-edit-trip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tr = trips.find((x) => x.id === btn.dataset.editTrip);
      if (tr) openTripModal(tr);
    });
  });

  container.querySelectorAll('[data-add-trip-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tr = trips.find((x) => x.id === btn.dataset.addTripExp);
      openTransactionModal({
        type: 'expense',
        tripId: btn.dataset.addTripExp,
        categoryId: tr?.categoryId || 'cat-personal',
        date: todayLocalISO()
      });
    });
  });

  container.querySelectorAll('[data-add-trip-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tr = trips.find((x) => x.id === btn.dataset.addTripDoc);
      openDocumentModal({
        tripId: btn.dataset.addTripDoc,
        categoryId: tr?.categoryId || 'cat-personal'
      });
    });
  });

  container.querySelectorAll('[data-speak-trip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tr = trips.find((x) => x.id === btn.dataset.speakTrip);
      if (!tr) return;
      speakText(buildTripSpeechText(tr), {
        id: `trip-${tr.id}`,
        label: `Viaggio: ${tr.title}`
      });
    });
  });
}

function computeTripDays(startYMD, endYMD) {
  const s = parseLocalDate(startYMD);
  const e = parseLocalDate(endYMD);
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff + 1);
}

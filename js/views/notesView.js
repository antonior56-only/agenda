import {
  buildDiarySpeechText,
  buildNoteSpeechText,
  speakText
} from '../core/speech.js';
import { store } from '../core/store.js';
import {
  escapeHTML,
  formatDateIT,
  formatDateTimeIT,
  todayLocalISO
} from '../core/utils.js';
import {
  openDiaryModal,
  openEventModal,
  openNoteModal,
  openProjectModal
} from '../components/modal.js';
import { plannerService } from '../services/plannerService.js';

export async function renderNotesView(container) {
  const ui = store.getState();
  const isDiaryTab = ui.notesTab === 'diary';
  const categories = await plannerService.getCategories();

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Diario e Note</h1>
        <p class="page-subtitle">Diario personale giorno per giorno e appunti collegati a eventi e obiettivi (con dettatura e ascolto)</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Modalità Diario o Note">
          <button type="button" class="segmented-btn ${!isDiaryTab ? 'active' : ''}" data-nt-tab="notes">📝 Note e Appunti</button>
          <button type="button" class="segmented-btn ${isDiaryTab ? 'active' : ''}" data-nt-tab="diary">📖 Diario Giornaliero</button>
        </div>
        ${
          isDiaryTab
            ? `
              <button type="button" class="btn btn-secondary btn-sm" id="notes-print-btn" title="Stampa o salva in PDF">🖨️ Stampa / PDF</button>
              <button type="button" class="btn btn-primary" id="diary-today-btn">+ Pagina di oggi</button>
            `
            : `
              <button type="button" class="btn btn-secondary btn-sm" id="notes-print-btn" title="Stampa o salva in PDF">🖨️ Stampa / PDF</button>
              <button type="button" class="btn btn-secondary" id="notes-speak-all" data-speak-id="notes-all">🔊 Ascolta note</button>
              <button type="button" class="btn btn-primary" id="notes-new-btn">+ Nuova nota</button>
            `
        }
      </div>
    </section>

    <section class="filters-bar">
      <input type="search" id="notes-search" class="input" placeholder="${isDiaryTab ? 'Cerca nelle pagine del diario...' : 'Cerca nel titolo o nel testo...'}" value="${escapeHTML(ui.notesSearch)}">
      ${
        !isDiaryTab
          ? `
        <select id="notes-filter" class="select" style="width:auto;">
          <option value="all" ${ui.notesFilter === 'all' ? 'selected' : ''}>Tutte le note</option>
          <option value="pinned" ${ui.notesFilter === 'pinned' ? 'selected' : ''}>📌 Solo fissate</option>
          <option value="linked" ${ui.notesFilter === 'linked' ? 'selected' : ''}>🔗 Associate a eventi / obiettivi</option>
        </select>
        <select id="notes-cat" class="select" style="width:auto;">
          <option value="all">Tutte le categorie</option>
          ${categories
            .map(
              (c) =>
                `<option value="${escapeHTML(c.id)}" ${c.id === ui.notesCategory ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
            )
            .join('')}
        </select>
      `
          : ''
      }
    </section>

    <div id="notes-grid-region"></div>
  `;

  const gridRegion = container.querySelector('#notes-grid-region');

  async function refreshRegionOnly() {
    const cur = store.getState();
    if (cur.notesTab === 'diary') {
      await renderDiaryRegion(gridRegion, cur.notesSearch);
    } else {
      await renderFreeNotesRegion(gridRegion, cur);
    }
  }

  await refreshRegionOnly();

  container.querySelectorAll('[data-nt-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ notesTab: btn.dataset.ntTab });
    });
  });

  container.querySelector('#notes-print-btn')?.addEventListener('click', () => {
    window.print();
  });

  container.querySelector('#notes-new-btn')?.addEventListener('click', () => {
    openNoteModal({});
  });

  container.querySelector('#diary-today-btn')?.addEventListener('click', async () => {
    const today = todayLocalISO();
    const existing = await plannerService.getDiaryEntryByDate(today);
    openDiaryModal(existing || { date: today });
  });

  container.querySelector('#notes-speak-all')?.addEventListener('click', async () => {
    const cur = store.getState();
    const [notes, categoriesMap, events] = await Promise.all([
      plannerService.getNotes({
        categoryId: cur.notesCategory,
        filterMode: cur.notesFilter,
        search: cur.notesSearch
      }),
      plannerService.getCategoriesMap(),
      plannerService.getEvents({ rawOnly: true })
    ]);
    if (notes.length === 0) {
      speakText('Non ci sono note da leggere con i filtri attuali.', { id: 'notes-all' });
      return;
    }
    const eventsMap = new Map(events.map((e) => [e.id, e]));
    const fullText = notes
      .map((n) =>
        buildNoteSpeechText(
          n,
          categoriesMap.get(n.categoryId)?.name,
          n.linkedEventId ? eventsMap.get(n.linkedEventId)?.title : ''
        )
      )
      .join(' ');
    speakText(fullText, {
      id: 'notes-all',
      label: `Lettura di ${notes.length} note`
    });
  });

  container.querySelector('#notes-filter')?.addEventListener('change', (e) => {
    store.setState({ notesFilter: e.target.value });
  });

  container.querySelector('#notes-cat')?.addEventListener('change', (e) => {
    store.setState({ notesCategory: e.target.value });
  });

  container.querySelector('#notes-search')?.addEventListener('input', (e) => {
    store.setState({ notesSearch: e.target.value }, true);
    refreshRegionOnly();
  });
}

async function renderDiaryRegion(gridRegion, search) {
  const entries = await plannerService.getDiaryEntries({ search });

  if (entries.length === 0) {
    gridRegion.innerHTML = `
      <div class="card empty-state">
        Nessuna pagina di diario trovata. Clicca <strong>"+ Pagina di oggi"</strong> per scrivere o dettare con la voce la tua giornata!
      </div>
    `;
    return;
  }

  gridRegion.innerHTML = `
    <div class="item-list">
      ${entries
        .map(
          (entry) => `
        <article class="card" style="cursor:pointer;" data-open-diary="${escapeHTML(entry.id)}">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:8px;">
            <div>
              <div style="font-size:0.82rem;color:var(--accent-primary);font-weight:700;text-transform:capitalize;">
                ${escapeHTML(formatDateIT(entry.date, 'full'))}
              </div>
              <h2 style="font-size:1.1rem;margin-top:2px;">${escapeHTML(entry.title)}</h2>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${entry.moodLabel ? `<span class="badge">${escapeHTML(entry.moodLabel)}</span>` : ''}
              <button type="button" class="btn-icon-only" style="width:34px;height:34px;" data-speak-diary="${escapeHTML(entry.id)}" data-speak-id="diary-${escapeHTML(entry.id)}" title="Ascolta pagina di diario">🔊</button>
            </div>
          </div>
          <p style="color:var(--text-secondary);font-size:0.93rem;white-space:pre-line;">${escapeHTML(entry.content)}</p>
        </article>
      `
        )
        .join('')}
    </div>
  `;

  gridRegion.querySelectorAll('[data-open-diary]').forEach((card) => {
    card.addEventListener('click', async () => {
      const entry = await plannerService.getNoteById(card.dataset.openDiary);
      if (entry) openDiaryModal(entry);
    });
  });

  gridRegion.querySelectorAll('[data-speak-diary]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const entry = entries.find((x) => x.id === btn.dataset.speakDiary);
      if (!entry) return;
      speakText(buildDiarySpeechText(entry), {
        id: `diary-${entry.id}`,
        label: `Diario del ${formatDateIT(entry.date)}`
      });
    });
  });
}

async function renderFreeNotesRegion(gridRegion, cur) {
  const [notes, categoriesMap, events, projects] = await Promise.all([
    plannerService.getNotes({
      categoryId: cur.notesCategory,
      filterMode: cur.notesFilter,
      search: cur.notesSearch
    }),
    plannerService.getCategoriesMap(),
    plannerService.getEvents({ rawOnly: true }),
    plannerService.getProjects({ status: 'all' })
  ]);

  const eventsMap = new Map(events.map((e) => [e.id, e]));
  const projectsMap = new Map(projects.map((p) => [p.id, p]));

  if (notes.length === 0) {
    gridRegion.innerHTML = `<div class="card empty-state">Nessuna nota trovata. Crea un nuovo appunto con il pulsante in alto.</div>`;
    return;
  }

  gridRegion.innerHTML = `
    <div class="notes-grid">
      ${notes
        .map((n) => {
          const cat = categoriesMap.get(n.categoryId);
          const linkedEv = n.linkedEventId ? eventsMap.get(n.linkedEventId) : null;
          const linkedProj = n.linkedProjectId ? projectsMap.get(n.linkedProjectId) : null;
          return `
            <article class="note-card ${n.pinned ? 'is-pinned' : ''}" data-open-note="${escapeHTML(n.id)}">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <h2 style="font-size:1.05rem;font-weight:650;word-break:break-word;">${escapeHTML(n.title)}</h2>
                <div style="display:flex;gap:4px;flex-shrink:0;">
                  <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-speak-note="${escapeHTML(n.id)}" data-speak-id="note-${escapeHTML(n.id)}" title="Ascolta questa nota" aria-label="Ascolta nota">🔊</button>
                  <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-pin-note="${escapeHTML(n.id)}" title="${n.pinned ? 'Rimuovi evidenza' : 'Fissa in alto'}">
                    ${n.pinned ? '📌' : '📍'}
                  </button>
                </div>
              </div>
              <p class="note-excerpt">${escapeHTML(n.content || '— Nessun testo aggiuntivo —')}</p>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${
                  linkedEv
                    ? `<button type="button" class="badge" style="cursor:pointer;border:1px solid var(--border-strong);" data-open-linked-ev="${escapeHTML(linkedEv.id)}">
                        📅 ${escapeHTML(formatDateIT(linkedEv.date))} · ${escapeHTML(linkedEv.title)}
                      </button>`
                    : ''
                }
                ${
                  linkedProj
                    ? `<button type="button" class="badge" style="cursor:pointer;border:1px solid var(--border-strong);" data-open-linked-proj="${escapeHTML(linkedProj.id)}">
                        🎯 ${escapeHTML(linkedProj.title)}
                      </button>`
                    : ''
                }
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.77rem;color:var(--text-muted);padding-top:6px;border-top:1px solid var(--border-subtle);">
                <span>
                  ${
                    cat
                      ? `<span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span> ${escapeHTML(cat.name)}`
                      : ''
                  }
                </span>
                <span>${escapeHTML(formatDateTimeIT(n.updatedAt))}</span>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  gridRegion.querySelectorAll('[data-open-note]').forEach((card) => {
    card.addEventListener('click', async () => {
      const note = await plannerService.getNoteById(card.dataset.openNote);
      if (note) openNoteModal(note);
    });
  });

  gridRegion.querySelectorAll('[data-speak-note]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const note = notes.find((x) => x.id === btn.dataset.speakNote);
      if (!note) return;
      const cat = categoriesMap.get(note.categoryId);
      const linkedEv = note.linkedEventId ? eventsMap.get(note.linkedEventId) : null;
      speakText(buildNoteSpeechText(note, cat?.name, linkedEv?.title), {
        id: `note-${note.id}`,
        label: `Nota: ${note.title}`
      });
    });
  });

  gridRegion.querySelectorAll('[data-pin-note]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await plannerService.toggleNotePinned(btn.dataset.pinNote);
    });
  });

  gridRegion.querySelectorAll('[data-open-linked-ev]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ev = await plannerService.getEventById(btn.dataset.openLinkedEv);
      if (ev) openEventModal(ev);
    });
  });

  gridRegion.querySelectorAll('[data-open-linked-proj]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const proj = await plannerService.getProjectById(btn.dataset.openLinkedProj);
      if (proj) openProjectModal(proj);
    });
  });
}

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
  confirmModal,
  openAskNotesAIModal,
  openDiaryModal,
  openEventModal,
  openNoteModal,
  openProjectModal
} from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { plannerService } from '../services/plannerService.js';

function highlightMatches(rawText, query) {
  const safe = escapeHTML(rawText || '');
  const q = String(query || '').trim();
  if (!q) return safe;
  const escapedQ = escapeHTML(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return safe.replace(
      new RegExp(`(${escapedQ})`, 'gi'),
      '<mark style="background:var(--accent-amber-soft);color:inherit;padding:0 2px;border-radius:3px;">$1</mark>'
    );
  } catch (_) {
    return safe;
  }
}

export async function renderNotesView(container) {
  const ui = store.getState();
  const activeTab = ['notes', 'diary', 'archive', 'trash'].includes(ui.notesTab)
    ? ui.notesTab
    : 'notes';
  const [categories, allTags] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getAllNoteTags()
  ]);

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Diario e Note</h1>
        <p class="page-subtitle">Appunti, checklist, verbali di riunione, etichette, archivio, cestino 30 giorni e diario</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Sezione Diario e Note">
          <button type="button" class="segmented-btn ${activeTab === 'notes' ? 'active' : ''}" data-nt-tab="notes">📝 Note</button>
          <button type="button" class="segmented-btn ${activeTab === 'diary' ? 'active' : ''}" data-nt-tab="diary">📖 Diario</button>
          <button type="button" class="segmented-btn ${activeTab === 'archive' ? 'active' : ''}" data-nt-tab="archive">📦 Archivio</button>
          <button type="button" class="segmented-btn ${activeTab === 'trash' ? 'active' : ''}" data-nt-tab="trash">🗑️ Cestino</button>
        </div>
        ${
          activeTab === 'diary'
            ? `
              <button type="button" class="btn btn-secondary btn-sm" id="notes-print-btn" title="Stampa o salva in PDF">🖨️ Stampa / PDF</button>
              <button type="button" class="btn btn-primary" id="diary-today-btn">+ Pagina di oggi</button>
            `
            : `
              <button type="button" class="btn btn-secondary btn-sm" id="notes-ask-ai-btn" title="Fai domande sui tuoi appunti e riunioni con Gemini AI">🤖 Chiedi AI</button>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;" title="Importa note da Google Keep (.json) o Samsung Notes (.txt)">
                <span>📥 Importa</span>
                <input type="file" id="notes-quick-import" accept=".json,.txt,application/json,text/plain" multiple style="display:none;">
              </label>
              <button type="button" class="btn btn-secondary btn-sm" id="notes-speak-all" data-speak-id="notes-all">🔊 Ascolta</button>
              <button type="button" class="btn btn-primary" id="notes-new-btn">+ Nuova nota</button>
            `
        }
      </div>
    </section>

    ${
      activeTab !== 'trash'
        ? `
      <section class="filters-bar">
        <input type="search" id="notes-search" class="input" placeholder="${activeTab === 'diary' ? 'Cerca nelle pagine del diario...' : 'Cerca nel titolo, testo, checklist, tag...'}" value="${escapeHTML(ui.notesSearch)}">
        ${
          activeTab === 'notes' || activeTab === 'archive'
            ? `
          <select id="notes-filter" class="select" style="width:auto;">
            <option value="all" ${ui.notesFilter === 'all' ? 'selected' : ''}>Tutti i tipi</option>
            <option value="pinned" ${ui.notesFilter === 'pinned' ? 'selected' : ''}>📌 Solo fissate</option>
            <option value="checklist" ${ui.notesFilter === 'checklist' ? 'selected' : ''}>☑️ Solo Checklist</option>
            <option value="meeting" ${ui.notesFilter === 'meeting' ? 'selected' : ''}>🤝 Solo Riunioni</option>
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
    `
        : ''
    }

    ${
      (activeTab === 'notes' || activeTab === 'archive') && allTags.length > 0
        ? `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;">
        <button type="button" class="badge" style="cursor:pointer;border:1px solid ${ui.notesTag === 'all' ? 'var(--accent-primary)' : 'var(--border-subtle)'};background:${ui.notesTag === 'all' ? 'var(--accent-primary-soft)' : 'var(--bg-surface)'};" data-tag-filter="all">Tutti i tag</button>
        ${allTags
          .map(
            (t) => `
          <button type="button" class="badge" style="cursor:pointer;border:1px solid ${ui.notesTag === t ? 'var(--accent-primary)' : 'var(--border-subtle)'};background:${ui.notesTag === t ? 'var(--accent-primary-soft)' : 'var(--bg-surface)'};" data-tag-filter="${escapeHTML(t)}">#${escapeHTML(t)}</button>
        `
          )
          .join('')}
      </div>
    `
        : ''
    }

    <div id="notes-grid-region"></div>
  `;

  const gridRegion = container.querySelector('#notes-grid-region');

  async function refreshRegionOnly() {
    const cur = store.getState();
    const tab = ['notes', 'diary', 'archive', 'trash'].includes(cur.notesTab)
      ? cur.notesTab
      : 'notes';
    if (tab === 'diary') {
      await renderDiaryRegion(gridRegion, cur.notesSearch);
    } else if (tab === 'trash') {
      await renderTrashRegion(gridRegion);
    } else {
      await renderFreeNotesRegion(gridRegion, cur, tab === 'archive');
    }
  }

  await refreshRegionOnly();

  container.querySelectorAll('[data-nt-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ notesTab: btn.dataset.ntTab });
    });
  });

  container.querySelectorAll('[data-tag-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ notesTag: btn.dataset.tagFilter });
    });
  });

  container.querySelector('#notes-print-btn')?.addEventListener('click', () => {
    window.print();
  });

  container.querySelector('#notes-new-btn')?.addEventListener('click', () => {
    openNoteModal({});
  });

  container.querySelector('#notes-ask-ai-btn')?.addEventListener('click', () => {
    openAskNotesAIModal();
  });

  container.querySelector('#notes-quick-import')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    if (files.length === 0) return;
    try {
      const keepEntries = [];
      const samsungEntries = [];
      for (const f of files) {
        const text = await f.text();
        if (f.name.toLowerCase().endsWith('.json')) {
          keepEntries.push({ name: f.name, text });
        } else {
          samsungEntries.push({ name: f.name, text });
        }
      }
      let imported = 0;
      let skipped = 0;
      if (keepEntries.length > 0) {
        const r = await plannerService.importNotesFromKeepFiles(keepEntries);
        imported += r.imported;
        skipped += r.skipped;
      }
      if (samsungEntries.length > 0) {
        const r = await plannerService.importNotesFromSamsungFiles(samsungEntries);
        imported += r.imported;
        skipped += r.skipped;
      }
      showToast(
        `Importazione completata: ${imported} note aggiunte${skipped > 0 ? `, ${skipped} saltate (già presenti o vuote)` : ''}.`
      );
    } catch (err) {
      showToast(err.message || 'Errore durante l’importazione delle note.', 'error');
    }
    e.target.value = '';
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
        tag: cur.notesTag,
        search: cur.notesSearch,
        archivedOnly: cur.notesTab === 'archive'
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
              <h2 style="font-size:1.1rem;margin-top:2px;">${highlightMatches(entry.title, search)}</h2>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${entry.moodLabel ? `<span class="badge">${escapeHTML(entry.moodLabel)}</span>` : ''}
              <button type="button" class="btn-icon-only" style="width:34px;height:34px;" data-speak-diary="${escapeHTML(entry.id)}" data-speak-id="diary-${escapeHTML(entry.id)}" title="Ascolta pagina di diario">🔊</button>
            </div>
          </div>
          <p style="color:var(--text-secondary);font-size:0.93rem;white-space:pre-line;">${highlightMatches(entry.content, search)}</p>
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

async function renderFreeNotesRegion(gridRegion, cur, archivedOnly = false) {
  const [notes, categoriesMap, events, projects] = await Promise.all([
    plannerService.getNotes({
      categoryId: cur.notesCategory,
      filterMode: cur.notesFilter,
      tag: cur.notesTag,
      search: cur.notesSearch,
      archivedOnly
    }),
    plannerService.getCategoriesMap(),
    plannerService.getEvents({ rawOnly: true }),
    plannerService.getProjects({ status: 'all' })
  ]);

  const eventsMap = new Map(events.map((e) => [e.id, e]));
  const projectsMap = new Map(projects.map((p) => [p.id, p]));
  const q = cur.notesSearch || '';

  if (notes.length === 0) {
    gridRegion.innerHTML = `<div class="card empty-state">${
      archivedOnly
        ? 'Nessuna nota archiviata. Puoi archiviare le vecchie note per mantenere pulita la vista principale.'
        : 'Nessuna nota trovata. Crea un nuovo appunto o importa note da Google Keep / Samsung Notes.'
    }</div>`;
    return;
  }

  gridRegion.innerHTML = `
    <div class="notes-grid">
      ${notes
        .map((n) => {
          const cat = categoriesMap.get(n.categoryId);
          const linkedEv = n.linkedEventId ? eventsMap.get(n.linkedEventId) : null;
          const linkedProj = n.linkedProjectId ? projectsMap.get(n.linkedProjectId) : null;
          const kindBadge =
            n.noteKind === 'checklist'
              ? '<span class="badge">☑️ Checklist</span>'
              : n.noteKind === 'meeting'
                ? '<span class="badge">🤝 Riunione</span>'
                : '';

          let bodyHTML = '';
          if (n.noteKind === 'checklist' && Array.isArray(n.checklistItems) && n.checklistItems.length > 0) {
            bodyHTML = `
              <div style="display:grid;gap:4px;margin:4px 0;">
                ${n.checklistItems
                  .slice(0, 7)
                  .map(
                    (it) => `
                  <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer;${it.checked ? 'text-decoration:line-through;color:var(--text-muted);' : ''}" data-chk-stop>
                    <input type="checkbox" ${it.checked ? 'checked' : ''} data-toggle-note-chk="${escapeHTML(n.id)}" data-chk-item-id="${escapeHTML(it.id)}">
                    <span>${highlightMatches(it.text, q)}</span>
                  </label>
                `
                  )
                  .join('')}
                ${n.checklistItems.length > 7 ? `<span style="font-size:0.78rem;color:var(--text-muted);">+${n.checklistItems.length - 7} altre voci...</span>` : ''}
              </div>
            `;
          } else {
            const meetingHeader =
              n.noteKind === 'meeting' && n.meetingMeta
                ? `<div style="font-size:0.8rem;color:var(--accent-primary);margin-bottom:4px;">📅 ${escapeHTML(formatDateIT(n.meetingMeta.date))}${n.meetingMeta.participants ? ` · 👥 ${escapeHTML(n.meetingMeta.participants)}` : ''}</div>`
                : '';
            bodyHTML = `${meetingHeader}<p class="note-excerpt">${highlightMatches(n.content || '— Nessun testo aggiuntivo —', q)}</p>`;
          }

          return `
            <article class="note-card ${n.pinned ? 'is-pinned' : ''}" data-open-note="${escapeHTML(n.id)}">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <h2 style="font-size:1.05rem;font-weight:650;word-break:break-word;">${highlightMatches(n.title, q)}</h2>
                <div style="display:flex;gap:4px;flex-shrink:0;">
                  <button type="button" class="btn-icon-only" style="width:30px;height:30px;" data-speak-note="${escapeHTML(n.id)}" data-speak-id="note-${escapeHTML(n.id)}" title="Ascolta nota">🔊</button>
                  <button type="button" class="btn-icon-only" style="width:30px;height:30px;" data-archive-note="${escapeHTML(n.id)}" title="${n.archived ? 'Ripristina dall’archivio' : 'Archivia nota'}">${n.archived ? '📤' : '📦'}</button>
                  ${
                    !archivedOnly
                      ? `<button type="button" class="btn-icon-only" style="width:30px;height:30px;" data-pin-note="${escapeHTML(n.id)}" title="${n.pinned ? 'Rimuovi evidenza' : 'Fissa in alto'}">${n.pinned ? '📌' : '📍'}</button>`
                      : ''
                  }
                </div>
              </div>
              ${bodyHTML}
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${kindBadge}
                ${(Array.isArray(n.tags) ? n.tags : [])
                  .slice(0, 4)
                  .map((t) => `<span class="badge">#${escapeHTML(t)}</span>`)
                  .join('')}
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

  gridRegion.querySelectorAll('[data-chk-stop]').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });

  gridRegion.querySelectorAll('[data-toggle-note-chk]').forEach((cb) => {
    cb.addEventListener('change', async (e) => {
      e.stopPropagation();
      await plannerService.toggleNoteChecklistItem(cb.dataset.toggleNoteChk, cb.dataset.chkItemId);
    });
  });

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

  gridRegion.querySelectorAll('[data-archive-note]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const updated = await plannerService.toggleNoteArchived(btn.dataset.archiveNote);
      showToast(updated?.archived ? 'Nota archiviata.' : 'Nota ripristinata nelle note attive.');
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

async function renderTrashRegion(gridRegion) {
  const trashed = await plannerService.getTrashedNotes(30);

  if (trashed.length === 0) {
    gridRegion.innerHTML = `
      <div class="card empty-state">
        Il cestino delle note è vuoto. Le note eliminate restano qui per <strong>30 giorni</strong> prima della rimozione definitiva.
      </div>
    `;
    return;
  }

  gridRegion.innerHTML = `
    <div class="item-list">
      ${trashed
        .map(
          (n) => `
        <article class="card">
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div>
              <h2 class="card-title">${escapeHTML(n.title || 'Nota senza titolo')}</h2>
              <div style="font-size:0.8rem;color:var(--text-muted);">
                Eliminata il ${escapeHTML(formatDateTimeIT(n.deletedAt))}
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" data-restore-trash="${escapeHTML(n.id)}">↻ Ripristina</button>
              <button type="button" class="btn btn-danger btn-sm" data-purge-trash="${escapeHTML(n.id)}">Elimina subito</button>
            </div>
          </div>
          <p style="font-size:0.88rem;color:var(--text-secondary);white-space:pre-line;">${escapeHTML((n.content || '').slice(0, 220))}</p>
        </article>
      `
        )
        .join('')}
    </div>
  `;

  gridRegion.querySelectorAll('[data-restore-trash]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await plannerService.restoreTrashedNote(btn.dataset.restoreTrash);
      showToast('Nota ripristinata con successo.');
    });
  });

  gridRegion.querySelectorAll('[data-purge-trash]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Elimina definitivamente',
        message: 'Vuoi rimuovere in modo permanente il contenuto di questa nota? L’operazione non è reversibile.',
        confirmLabel: 'Elimina definitivamente',
        danger: true
      });
      if (ok) {
        await plannerService.purgeTrashedNote(btn.dataset.purgeTrash);
        showToast('Nota eliminata definitivamente.');
      }
    });
  });
}

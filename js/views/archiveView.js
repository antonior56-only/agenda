import { buildDocumentSpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML, formatDateTimeIT } from '../core/utils.js';
import { openDocumentModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { plannerService } from '../services/plannerService.js';

export async function renderArchiveView(container) {
  const ui = store.getState();
  const categories = await plannerService.getCategories();

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Archivio Documenti</h1>
        <p class="page-subtitle">Conserva riferimenti, note descrittive e copie locali di file importanti (PDF, immagini, ricevute)</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" id="btn-new-doc">+ Nuovo documento</button>
      </div>
    </section>

    <section class="filters-bar">
      <input type="search" id="arch-search" class="input" placeholder="Cerca per titolo, tag, nome file o note..." value="${escapeHTML(ui.archiveSearch)}">
      <select id="arch-cat" class="select" style="width:auto;">
        <option value="all">Tutte le categorie</option>
        ${categories
          .map(
            (c) =>
              `<option value="${escapeHTML(c.id)}" ${c.id === ui.archiveCategory ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
          )
          .join('')}
      </select>
    </section>

    <div id="archive-grid-region"></div>
  `;

  const gridRegion = container.querySelector('#archive-grid-region');

  async function refreshGridOnly() {
    const cur = store.getState();
    const [docs, categoriesMap, projects, trips] = await Promise.all([
      plannerService.getDocuments({
        categoryId: cur.archiveCategory,
        search: cur.archiveSearch
      }),
      plannerService.getCategoriesMap(),
      plannerService.getProjects({ status: 'all' }),
      plannerService.getTrips({ filter: 'all' })
    ]);

    const projMap = new Map(projects.map((p) => [p.id, p]));
    const tripsMap = new Map(trips.map((t) => [t.id, t]));

    if (docs.length === 0) {
      gridRegion.innerHTML = `<div class="card empty-state">Nessun documento trovato in archivio.</div>`;
      return;
    }

    gridRegion.innerHTML = `
      <div class="archive-grid">
        ${docs
          .map((d) => {
            const cat = categoriesMap.get(d.categoryId);
            const proj = d.projectId ? projMap.get(d.projectId) : null;
            const trip = d.tripId ? tripsMap.get(d.tripId) : null;
            const icon = getDocIcon(d);

            return `
              <article class="archive-card">
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                  <div style="min-width:0;">
                    <h2 style="font-size:1.05rem;font-weight:650;word-break:break-word;">${icon} ${escapeHTML(d.title)}</h2>
                    <div class="item-meta" style="margin-top:4px;">
                      ${
                        cat
                          ? `<span><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span> ${escapeHTML(cat.name)}</span>`
                          : ''
                      }
                      ${proj ? `<span class="badge">🎯 ${escapeHTML(proj.title)}</span>` : ''}
                      ${trip ? `<span class="badge">✈️ ${escapeHTML(trip.title)}</span>` : ''}
                    </div>
                  </div>
                  <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-doc="${escapeHTML(d.id)}" data-speak-id="doc-${escapeHTML(d.id)}" title="Ascolta scheda documento">🔊</button>
                </div>

                ${
                  d.description
                    ? `<p style="font-size:0.88rem;color:var(--text-secondary);white-space:pre-line;">${escapeHTML(d.description.slice(0, 160))}${d.description.length > 160 ? '…' : ''}</p>`
                    : ''
                }

                ${
                  d.fileName
                    ? `<div style="font-size:0.81rem;color:var(--accent-secondary);font-weight:600;">📎 ${escapeHTML(d.fileName)} (${(Number(d.sizeBytes || 0) / 1024).toFixed(1)} KB)</div>`
                    : ''
                }

                ${
                  d.externalUrl
                    ? `<div style="font-size:0.8rem;color:var(--accent-primary);word-break:break-all;">🔗 ${escapeHTML(d.externalUrl)}</div>`
                    : ''
                }

                ${
                  d.tagsText
                    ? `<div style="font-size:0.76rem;color:var(--text-muted);">🏷️ ${escapeHTML(d.tagsText)}</div>`
                    : ''
                }

                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:10px;border-top:1px solid var(--border-subtle);">
                  <span style="font-size:0.75rem;color:var(--text-muted);">${escapeHTML(formatDateTimeIT(d.updatedAt))}</span>
                  <div style="display:flex;flex-wrap:wrap;gap:6px;">
                    ${
                      d.blobId
                        ? `<button type="button" class="btn btn-secondary btn-sm" data-download-blob="${escapeHTML(d.blobId)}">Scarica / Apri</button>`
                        : ''
                    }
                    ${
                      d.externalUrl && /^https?:\/\//i.test(d.externalUrl)
                        ? `<a href="${escapeHTML(d.externalUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Apri link</a>`
                        : ''
                    }
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-doc="${escapeHTML(d.id)}">Modifica</button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    gridRegion.querySelectorAll('[data-edit-doc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const doc = await plannerService.getDocumentById(btn.dataset.editDoc);
        if (doc) openDocumentModal(doc);
      });
    });

    gridRegion.querySelectorAll('[data-download-blob]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const blobRec = await plannerService.getDocumentBlob(btn.dataset.downloadBlob);
        if (!blobRec || !blobRec.dataUrl) {
          showToast('Allegato non trovato nella memoria locale.', 'error');
          return;
        }
        const a = document.createElement('a');
        a.href = blobRec.dataUrl;
        a.download = blobRec.fileName || 'documento';
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
    });

    gridRegion.querySelectorAll('[data-speak-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const doc = docs.find((x) => x.id === btn.dataset.speakDoc);
        if (!doc) return;
        const cat = categoriesMap.get(doc.categoryId);
        speakText(buildDocumentSpeechText(doc, cat?.name), {
          id: `doc-${doc.id}`,
          label: `Documento: ${doc.title}`
        });
      });
    });
  }

  await refreshGridOnly();

  container.querySelector('#btn-new-doc')?.addEventListener('click', () => {
    openDocumentModal({});
  });

  container.querySelector('#arch-cat')?.addEventListener('change', (e) => {
    store.setState({ archiveCategory: e.target.value });
  });

  container.querySelector('#arch-search')?.addEventListener('input', (e) => {
    store.setState({ archiveSearch: e.target.value }, true);
    refreshGridOnly();
  });
}

function getDocIcon(doc) {
  const mime = String(doc.mimeType || '').toLowerCase();
  if (mime.includes('pdf')) return '📕';
  if (mime.startsWith('image/')) return '🖼️';
  if (doc.blobId) return '📄';
  if (doc.externalUrl) return '🔗';
  return '🗂️';
}

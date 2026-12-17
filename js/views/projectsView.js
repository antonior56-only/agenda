import { buildProjectSpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML, formatDateIT, todayLocalISO } from '../core/utils.js';
import {
  openNoteModal,
  openProjectModal,
  openTaskModal
} from '../components/modal.js';
import { plannerService } from '../services/plannerService.js';

const STATUS_LABELS = {
  active: 'In corso',
  paused: 'In pausa',
  completed: 'Completato'
};

export async function renderProjectsView(container) {
  const ui = store.getState();
  const todayYMD = todayLocalISO();
  const [projects, categoriesMap] = await Promise.all([
    plannerService.getProjects({ status: ui.projectsStatus }),
    plannerService.getCategoriesMap()
  ]);

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Obiettivi e Progetti</h1>
        <p class="page-subtitle">Suddividi i tuoi traguardi in attività, monitora i progressi e conserva note dedicate</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Stato progetti">
          <button type="button" class="segmented-btn ${ui.projectsStatus === 'active' ? 'active' : ''}" data-proj-filter="active">In corso</button>
          <button type="button" class="segmented-btn ${ui.projectsStatus === 'all' ? 'active' : ''}" data-proj-filter="all">Tutti</button>
          <button type="button" class="segmented-btn ${ui.projectsStatus === 'completed' ? 'active' : ''}" data-proj-filter="completed">Completati</button>
        </div>
        <button type="button" class="btn btn-primary" id="btn-new-project">+ Nuovo obiettivo</button>
      </div>
    </section>

    ${
      projects.length === 0
        ? `<div class="card empty-state">Nessun obiettivo trovato. Crea un nuovo obiettivo per collegarvi attività e appunti!</div>`
        : `<div class="projects-grid">
            ${projects
              .map((p) => {
                const cat = categoriesMap.get(p.categoryId);
                const isOverdue =
                  p.status !== 'completed' && p.deadline && p.deadline < todayYMD;
                const pendingSubtasks = p.linkedTasks.filter((t) => t.status !== 'done').slice(0, 3);

                return `
                  <article class="project-card">
                    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                      <div>
                        <h2 style="font-size:1.12rem;font-weight:700;">${escapeHTML(p.title)}</h2>
                        <div class="item-meta" style="margin-top:4px;">
                          <span class="badge">${STATUS_LABELS[p.status] || 'In corso'}</span>
                          ${
                            cat
                              ? `<span class="badge"><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span>${escapeHTML(cat.name)}</span>`
                              : ''
                          }
                          ${
                            p.deadline
                              ? `<span style="${isOverdue ? 'color:var(--danger);font-weight:650;' : ''}">📅 ${isOverdue ? 'Scaduto: ' : ''}${escapeHTML(formatDateIT(p.deadline))}</span>`
                              : ''
                          }
                        </div>
                      </div>
                      <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-proj="${escapeHTML(p.id)}" data-speak-id="proj-${escapeHTML(p.id)}" title="Ascolta obiettivo">🔊</button>
                    </div>

                    ${
                      p.description
                        ? `<p style="font-size:0.88rem;color:var(--text-secondary);white-space:pre-line;">${escapeHTML(p.description.slice(0, 180))}${p.description.length > 180 ? '…' : ''}</p>`
                        : ''
                    }

                    <div>
                      <div style="display:flex;justify-content:space-between;font-size:0.82rem;font-weight:600;margin-bottom:5px;">
                        <span>${p.totalTasks > 0 ? `${p.completedTasks}/${p.totalTasks} attività completate` : 'Avanzamento'}</span>
                        <span>${p.computedProgress}%</span>
                      </div>
                      <div class="project-progress-bar">
                        <div class="project-progress-fill" style="width:${p.computedProgress}%;"></div>
                      </div>
                    </div>

                    ${
                      pendingSubtasks.length > 0
                        ? `
                      <div class="item-list">
                        ${pendingSubtasks
                          .map(
                            (tk) => `
                          <div class="cat-row" style="font-size:0.84rem;">
                            <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                              <button type="button" class="check-circle" style="width:18px;height:18px;" data-toggle-subtask="${escapeHTML(tk.id)}" title="Completa attività">✓</button>
                              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(tk.title)}</span>
                            </span>
                            ${tk.dueDate ? `<span style="font-size:0.75rem;color:var(--text-muted);">${escapeHTML(formatDateIT(tk.dueDate))}</span>` : ''}
                          </div>
                        `
                          )
                          .join('')}
                      </div>
                    `
                        : ''
                    }

                    ${
                      p.attachmentRef
                        ? `<div style="font-size:0.8rem;color:var(--accent-primary);word-break:break-all;">🔗 ${escapeHTML(p.attachmentRef)}</div>`
                        : ''
                    }

                    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:10px;border-top:1px solid var(--border-subtle);">
                      <button type="button" class="btn btn-secondary btn-sm" data-add-proj-task="${escapeHTML(p.id)}">+ Attività</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-add-proj-note="${escapeHTML(p.id)}">+ Nota (${p.linkedNotes.length})</button>
                      <button type="button" class="btn btn-ghost btn-sm" style="margin-left:auto;" data-edit-proj="${escapeHTML(p.id)}">Dettagli / Storico ›</button>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>`
    }
  `;

  container.querySelectorAll('[data-proj-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ projectsStatus: btn.dataset.projFilter });
    });
  });

  container.querySelector('#btn-new-project')?.addEventListener('click', () => {
    openProjectModal({});
  });

  container.querySelectorAll('[data-edit-proj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = projects.find((x) => x.id === btn.dataset.editProj);
      if (p) openProjectModal(p);
    });
  });

  container.querySelectorAll('[data-add-proj-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = projects.find((x) => x.id === btn.dataset.addProjTask);
      openTaskModal({
        projectId: btn.dataset.addProjTask,
        categoryId: p?.categoryId || 'cat-work'
      });
    });
  });

  container.querySelectorAll('[data-add-proj-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = projects.find((x) => x.id === btn.dataset.addProjNote);
      openNoteModal({
        linkedProjectId: btn.dataset.addProjNote,
        categoryId: p?.categoryId || 'cat-ideas',
        title: p ? `Appunti: ${p.title}` : ''
      });
    });
  });

  container.querySelectorAll('[data-toggle-subtask]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await plannerService.toggleTaskDone(btn.dataset.toggleSubtask);
    });
  });

  container.querySelectorAll('[data-speak-proj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = projects.find((x) => x.id === btn.dataset.speakProj);
      if (!p) return;
      const cat = categoriesMap.get(p.categoryId);
      speakText(buildProjectSpeechText(p, cat?.name), {
        id: `proj-${p.id}`,
        label: `Obiettivo: ${p.title}`
      });
    });
  });
}

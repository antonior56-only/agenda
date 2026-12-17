import { isRecurringRule, RECURRENCE_LABELS } from '../core/recurrence.js';
import { buildTaskSpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML, formatDateIT, todayLocalISO } from '../core/utils.js';
import { openTaskModal } from '../components/modal.js';
import { plannerService } from '../services/plannerService.js';

const HORIZON_LABELS = {
  daily: 'Giornaliera',
  weekly: 'Settimanale',
  monthly: 'Mensile'
};

const PRIORITY_LABELS = {
  high: 'Priorità Alta',
  medium: 'Priorità Media',
  low: 'Priorità Bassa'
};

export async function renderTodoView(container) {
  const ui = store.getState();
  const [categories, projects] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getProjects({ status: 'all' })
  ]);

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Attività (To-Do List)</h1>
        <p class="page-subtitle">Organizza impegni giornalieri, settimanali, mensili e ricorrenti</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="todo-speak-all" data-speak-id="todo-all">🔊 Ascolta attività</button>
        <button type="button" class="btn btn-primary" id="todo-new-btn">+ Nuova attività</button>
      </div>
    </section>

    <div style="margin-bottom:16px;overflow-x:auto;">
      <div class="segmented-control" role="tablist" aria-label="Orizzonte attività">
        <button type="button" class="segmented-btn ${ui.todoHorizon === 'all' ? 'active' : ''}" data-horizon="all">Tutte</button>
        <button type="button" class="segmented-btn ${ui.todoHorizon === 'daily' ? 'active' : ''}" data-horizon="daily">Giornaliere</button>
        <button type="button" class="segmented-btn ${ui.todoHorizon === 'weekly' ? 'active' : ''}" data-horizon="weekly">Settimanali</button>
        <button type="button" class="segmented-btn ${ui.todoHorizon === 'monthly' ? 'active' : ''}" data-horizon="monthly">Mensili</button>
      </div>
    </div>

    <section class="filters-bar">
      <input type="search" id="todo-search" class="input" placeholder="Cerca attività..." value="${escapeHTML(ui.todoSearch)}">
      <select id="todo-status" class="select" style="width:auto;">
        <option value="pending" ${ui.todoStatus === 'pending' ? 'selected' : ''}>Da completare</option>
        <option value="all" ${ui.todoStatus === 'all' ? 'selected' : ''}>Tutte</option>
        <option value="done" ${ui.todoStatus === 'done' ? 'selected' : ''}>Completate</option>
      </select>
      <select id="todo-cat" class="select" style="width:auto;">
        <option value="all">Tutte le categorie</option>
        ${categories
          .map(
            (c) =>
              `<option value="${escapeHTML(c.id)}" ${c.id === ui.todoCategory ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
          )
          .join('')}
      </select>
      <select id="todo-proj" class="select" style="width:auto;">
        <option value="all">Tutti gli obiettivi</option>
        ${projects
          .map(
            (p) =>
              `<option value="${escapeHTML(p.id)}" ${p.id === ui.todoProject ? 'selected' : ''}>🎯 ${escapeHTML(p.title)}</option>`
          )
          .join('')}
      </select>
    </section>

    <section class="card" id="todo-list-region"></section>
  `;

  const listRegion = container.querySelector('#todo-list-region');
  const projectsMap = new Map(projects.map((p) => [p.id, p]));

  async function refreshListOnly() {
    const cur = store.getState();
    const [tasks, categoriesMap] = await Promise.all([
      plannerService.getTasks({
        horizon: cur.todoHorizon,
        status: cur.todoStatus,
        categoryId: cur.todoCategory,
        projectId: cur.todoProject,
        search: cur.todoSearch
      }),
      plannerService.getCategoriesMap()
    ]);

    const todayYMD = todayLocalISO();

    if (tasks.length === 0) {
      listRegion.innerHTML = `<div class="empty-state">Nessuna attività trovata con i filtri selezionati.</div>`;
      return;
    }

    listRegion.innerHTML = `
      <div class="item-list">
        ${tasks
          .map((tk) => {
            const cat = categoriesMap.get(tk.categoryId);
            const proj = tk.projectId ? projectsMap.get(tk.projectId) : null;
            const isOverdue = tk.status !== 'done' && tk.dueDate && tk.dueDate < todayYMD;
            const isToday = tk.status !== 'done' && tk.dueDate === todayYMD;
            return `
              <div class="list-item ${tk.status === 'done' ? 'is-done' : ''}">
                <button type="button" class="check-circle ${tk.status === 'done' ? 'checked' : ''}" data-toggle-task="${escapeHTML(tk.id)}" aria-label="Cambia stato completamento">✓</button>
                <div class="item-body" data-open-task="${escapeHTML(tk.id)}">
                  <div class="item-title-row">
                    <span class="item-title">${escapeHTML(tk.title)}</span>
                    <span class="badge priority-${escapeHTML(tk.priority)}">${PRIORITY_LABELS[tk.priority] || 'Media'}</span>
                    <span class="badge">${HORIZON_LABELS[tk.horizon] || 'Giornaliera'}</span>
                    ${
                      isRecurringRule(tk.recurrence)
                        ? `<span class="badge">🔁 ${escapeHTML(RECURRENCE_LABELS[tk.recurrence])}</span>`
                        : ''
                    }
                  </div>
                  <div class="item-meta">
                    ${
                      cat
                        ? `<span><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span> ${escapeHTML(cat.name)}</span>`
                        : ''
                    }
                    ${proj ? `<span>🎯 ${escapeHTML(proj.title)}</span>` : ''}
                    ${
                      tk.dueDate
                        ? `<span style="${isOverdue ? 'color:var(--danger);font-weight:650;' : isToday ? 'color:var(--accent-primary);font-weight:600;' : ''}">
                            📅 ${isOverdue ? 'Scaduta: ' : isToday ? 'Scade oggi: ' : 'Scadenza: '}${escapeHTML(formatDateIT(tk.dueDate))}
                          </span>`
                        : ''
                    }
                    <span style="display:inline-flex;align-items:center;gap:6px;">
                      <span class="progress-track"><span class="progress-fill" style="width:${Number(tk.progressPct || 0)}%;"></span></span>
                      <span>${Number(tk.progressPct || 0)}%</span>
                    </span>
                  </div>
                </div>
                <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-task="${escapeHTML(tk.id)}" data-speak-id="task-${escapeHTML(tk.id)}" title="Ascolta attività" aria-label="Ascolta attività">🔊</button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    listRegion.querySelectorAll('[data-toggle-task]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await plannerService.toggleTaskDone(btn.dataset.toggleTask);
      });
    });

    listRegion.querySelectorAll('[data-open-task]').forEach((el) => {
      el.addEventListener('click', async () => {
        const tk = await plannerService.getTaskById(el.dataset.openTask);
        if (tk) openTaskModal(tk);
      });
    });

    listRegion.querySelectorAll('[data-speak-task]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tk = tasks.find((x) => x.id === btn.dataset.speakTask);
        if (!tk) return;
        const cat = categoriesMap.get(tk.categoryId);
        speakText(buildTaskSpeechText(tk, cat?.name), {
          id: `task-${tk.id}`,
          label: `Attività: ${tk.title}`
        });
      });
    });
  }

  await refreshListOnly();

  container.querySelector('#todo-speak-all')?.addEventListener('click', async () => {
    const cur = store.getState();
    const [tasks, categoriesMap] = await Promise.all([
      plannerService.getTasks({
        horizon: cur.todoHorizon,
        status: cur.todoStatus,
        categoryId: cur.todoCategory,
        projectId: cur.todoProject,
        search: cur.todoSearch
      }),
      plannerService.getCategoriesMap()
    ]);
    if (tasks.length === 0) {
      speakText('Nessuna attività presente nell’elenco selezionato.', { id: 'todo-all' });
      return;
    }
    const text =
      `Elenco di ${tasks.length} attività. ` +
      tasks.map((tk) => buildTaskSpeechText(tk, categoriesMap.get(tk.categoryId)?.name)).join(' ');
    speakText(text, {
      id: 'todo-all',
      label: `Lettura di ${tasks.length} attività`
    });
  });

  container.querySelector('#todo-new-btn')?.addEventListener('click', () => {
    const horizon = ui.todoHorizon === 'all' ? 'daily' : ui.todoHorizon;
    const projectId = ui.todoProject === 'all' ? '' : ui.todoProject;
    openTaskModal({ horizon, projectId });
  });

  container.querySelectorAll('[data-horizon]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ todoHorizon: btn.dataset.horizon });
    });
  });

  container.querySelector('#todo-status')?.addEventListener('change', (e) => {
    store.setState({ todoStatus: e.target.value });
  });

  container.querySelector('#todo-cat')?.addEventListener('change', (e) => {
    store.setState({ todoCategory: e.target.value });
  });

  container.querySelector('#todo-proj')?.addEventListener('change', (e) => {
    store.setState({ todoProject: e.target.value });
  });

  container.querySelector('#todo-search')?.addEventListener('input', (e) => {
    store.setState({ todoSearch: e.target.value }, true);
    refreshListOnly();
  });
}

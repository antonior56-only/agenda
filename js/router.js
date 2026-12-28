import { store } from './core/store.js';
import { renderAgendaView } from './views/agendaView.js';
import { renderArchiveView } from './views/archiveView.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderFinanceView } from './views/financeView.js';
import { renderGuideView } from './views/guideView.js';
import { renderHabitsView } from './views/habitsView.js';
import { renderNotesView } from './views/notesView.js';
import { renderProjectsView } from './views/projectsView.js';
import { renderSettingsView } from './views/settingsView.js';
import { renderShoppingView } from './views/shoppingView.js';
import { renderTodoView } from './views/todoView.js';
import { renderTripsView } from './views/tripsView.js';

const ROUTES = {
  dashboard: { title: 'Dashboard', render: renderDashboardView },
  agenda: { title: 'Agenda', render: renderAgendaView },
  todo: { title: 'Attività (To-Do)', render: renderTodoView },
  shopping: { title: 'Lista della Spesa', render: renderShoppingView },
  projects: { title: 'Obiettivi e Progetti', render: renderProjectsView },
  habits: { title: 'Abitudini e Benessere', render: renderHabitsView },
  finance: { title: 'Finanze Personali', render: renderFinanceView },
  notes: { title: 'Diario e Note', render: renderNotesView },
  trips: { title: 'Viaggi', render: renderTripsView },
  archive: { title: 'Archivio Documenti', render: renderArchiveView },
  settings: { title: 'Backup e Opzioni', render: renderSettingsView },
  guide: { title: 'Manuale e Guida', render: renderGuideView }
};

let currentCleanup = null;
let renderQueue = Promise.resolve();

export function getCurrentRoute() {
  const raw = (window.location.hash || '#/dashboard').replace(/^#\/?/, '').split('?')[0];
  return ROUTES[raw] ? raw : 'dashboard';
}

export async function navigateAndRender() {
  renderQueue = renderQueue.then(async () => {
    const routeKey = getCurrentRoute();
    const route = ROUTES[routeKey];

    if (typeof currentCleanup === 'function') {
      try {
        currentCleanup();
      } catch (_) {}
      currentCleanup = null;
    }

    document.querySelectorAll('[data-route]').forEach((link) => {
      link.classList.toggle('active', link.dataset.route === routeKey);
    });

    const mobileTitle = document.getElementById('mobile-page-title');
    if (mobileTitle) mobileTitle.textContent = route.title;
    document.title = `${route.title} · My Digital Planner`;

    const container = document.getElementById('view-container');
    if (!container) return;

    try {
      const cleanup = await route.render(container);
      if (typeof cleanup === 'function') {
        currentCleanup = cleanup;
      }
    } catch (err) {
      console.error('[Router] Errore rendering vista:', err);
      container.innerHTML = `
        <div class="card empty-state" style="color:var(--danger);">
          Si è verificato un errore nel caricamento della sezione. I tuoi dati sono al sicuro.
        </div>
      `;
    }
  });

  return renderQueue;
}

export function initRouter() {
  window.addEventListener('hashchange', () => {
    navigateAndRender();
  });

  store.on('data:changed', (payload) => {
    if (payload?.source === 'drive-sync') {
      const el = document.activeElement;
      const isTyping =
        Boolean(el) &&
        (el.tagName === 'TEXTAREA' ||
          el.isContentEditable ||
          (el.tagName === 'INPUT' &&
            !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(el.type)));
      if (isTyping) {
        el.addEventListener('blur', () => navigateAndRender(), { once: true });
        return;
      }
    }
    navigateAndRender();
  });

  store.on('state:changed', () => {
    navigateAndRender();
  });

  return navigateAndRender();
}

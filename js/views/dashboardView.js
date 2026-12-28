import { downloadBackupJSON } from '../core/backup.js';
import { formatCurrencyIT } from '../core/csv.js';
import { getHolidayForDate } from '../core/holidays.js';
import {
  getNotificationSupportInfo,
  openEventInGoogleCalendar,
  requestNotificationPermission
} from '../core/notifications.js';
import {
  buildDashboardBriefingText,
  buildEventSpeechText,
  buildNoteSpeechText,
  buildTaskSpeechText,
  speakText
} from '../core/speech.js';
import { store } from '../core/store.js';
import {
  computeEndTime,
  escapeHTML,
  formatDateIT,
  formatDateTimeIT,
  getGreetingIT,
  todayLocalISO
} from '../core/utils.js';
import { mountMiniCalendar } from '../components/miniCalendar.js';
import {
  closeModal,
  openDiaryModal,
  openEventModal,
  openModal,
  openNoteModal,
  openProjectModal,
  openSmartAssistantModal,
  openTaskModal,
  openTransactionModal
} from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { getEventKindMeta, plannerService } from '../services/plannerService.js';

const PRIORITY_LABELS = { high: 'Alta', medium: 'Media', low: 'Bassa' };

export async function renderDashboardView(container) {
  const todayYMD = todayLocalISO();
  const todayHoliday = getHolidayForDate(todayYMD);
  const snap = await plannerService.getDashboardSnapshot(todayYMD);
  const notifInfo = getNotificationSupportInfo();
  const widgetPrefs = plannerService.getDashboardWidgetPrefs();

  const now = new Date();
  const timeStr = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

  const daysSinceBackup = snap.lastBackupAt
    ? Math.floor((Date.now() - new Date(snap.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24))
    : null;
  const showBackupReminder = daysSinceBackup === null || daysSinceBackup >= 7;

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">${escapeHTML(getGreetingIT(now))}</h1>
        <p class="page-subtitle" style="text-transform:capitalize;">
          ${escapeHTML(formatDateIT(todayYMD, 'full'))} · <strong id="live-clock">${escapeHTML(timeStr)}</strong>
          ${todayHoliday ? `<span class="badge holiday-badge" style="margin-left:8px;text-transform:none;">🎉 ${escapeHTML(todayHoliday.name)}</span>` : ''}
        </p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-ghost btn-sm" id="dash-customize" title="Scegli quali riquadri mostrare nella Dashboard">⚙️ Personalizza</button>
        <button type="button" class="btn btn-secondary btn-sm" id="dash-speak-briefing" data-speak-id="dash-briefing" title="Ascolta il riepilogo vocale della giornata">🔊 Ascolta riepilogo</button>
        <button type="button" class="btn btn-secondary btn-sm" id="dash-open-diary">📖 Diario di oggi</button>
        <button type="button" class="btn btn-primary btn-sm" id="dash-new-event">+ Appuntamento</button>
      </div>
    </section>

    ${
      showBackupReminder
        ? `
      <div class="backup-banner">
        <div>
          <strong>Protezione dati locali:</strong>
          ${
            daysSinceBackup === null
              ? 'non hai ancora salvato una copia di backup JSON sul dispositivo.'
              : `ultimo backup effettuato ${daysSinceBackup} giorni fa (${escapeHTML(formatDateTimeIT(snap.lastBackupAt))}).`
          }
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="dash-quick-backup">Esporta Backup JSON</button>
      </div>
    `
        : ''
    }

    <section class="card" style="margin-bottom:16px;padding:14px 16px;">
      <form id="dash-smart-form" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <span style="font-size:1.15rem;" aria-hidden="true">✨</span>
        <input
          id="dash-smart-input"
          class="input"
          type="text"
          style="flex:1 1 240px;"
          placeholder="Scrivi o detta: es. «Domani alle 10 visita medica», «Ho speso 35€ al supermercato», «Compra latte e pane»..."
          autocomplete="off"
        >
        <button type="button" class="btn btn-secondary btn-sm" id="dash-smart-voice" title="Apri Assistente rapido con microfono">🎙️ Voce</button>
        <button type="submit" class="btn btn-primary btn-sm">Interpreta</button>
      </form>
    </section>

    <section class="stats-strip" aria-label="Riepilogo rapido">
      <a href="#/agenda" class="stat-card">
        <span class="stat-value">${snap.todayEvents.length}</span>
        <span class="stat-label">Appuntamenti di oggi</span>
      </a>
      <a href="#/todo" class="stat-card">
        <span class="stat-value">${snap.totalPendingTasks}</span>
        <span class="stat-label">Attività da completare</span>
      </a>
      <a href="#/projects" class="stat-card">
        <span class="stat-value">${snap.totalActiveProjects}</span>
        <span class="stat-label">Obiettivi in corso</span>
      </a>
      <a href="#/habits" class="stat-card">
        <span class="stat-value">${snap.habitsCompletedToday}/${snap.totalHabits}</span>
        <span class="stat-label">Abitudini di oggi</span>
      </a>
    </section>

    <div class="dashboard-grid">
      <!-- Colonna Sinistra: Agenda, Promemoria, To-Do e Progetti -->
      <div class="dashboard-col">
        <article class="card" style="${widgetPrefs.agenda ? '' : 'display:none;'}" data-dash-widget="agenda">
          <div class="card-header">
            <h2 class="card-title">Appuntamenti di oggi</h2>
            <a href="#/agenda" class="btn btn-ghost btn-sm">Apri Agenda ›</a>
          </div>
          ${
            snap.todayEvents.length === 0
              ? `<div class="empty-state">Nessun appuntamento previsto per oggi.</div>`
              : `<div class="item-list">
                  ${snap.todayEvents
                    .map((ev) => renderEventRow(ev, snap.categoriesMap))
                    .join('')}
                </div>`
          }

          ${
            snap.imminentEventReminders.length > 0 || snap.overdueOrTodayCount > 0
              ? `
            <div style="margin-top:16px;padding:12px;border-radius:var(--radius-md);background:var(--accent-amber-soft);border:1px solid var(--border-strong);">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <strong style="font-size:0.88rem;">⏰ Promemoria e scadenze imminenti</strong>
                ${
                  notifInfo.supported && notifInfo.permission === 'default'
                    ? `<button type="button" class="btn btn-secondary btn-sm" id="dash-enable-notif">Attiva avvisi browser</button>`
                    : ''
                }
              </div>
              <div style="font-size:0.84rem;color:var(--text-secondary);display:grid;gap:4px;">
                ${snap.imminentEventReminders
                  .map(
                    (ev) =>
                      `<div>• <strong>${escapeHTML(formatDateIT(ev.date, 'weekdayShort'))} ${escapeHTML(ev.startTime)}</strong> — ${escapeHTML(ev.title)}</div>`
                  )
                  .join('')}
                ${
                  snap.overdueOrTodayCount > 0
                    ? `<div>• Hai <strong>${snap.overdueOrTodayCount}</strong> attività in scadenza oggi o arretrate.</div>`
                    : ''
                }
              </div>
            </div>
          `
              : ''
          }

          ${
            Array.isArray(snap.upcomingSpecialEvents) && snap.upcomingSpecialEvents.length > 0
              ? `
            <div style="margin-top:16px;padding:12px;border-radius:var(--radius-md);background:var(--bg-subtle, rgba(194,109,79,0.08));border:1px solid var(--border-subtle);">
              <strong style="font-size:0.88rem;display:block;margin-bottom:6px;">⏳ Scadenze, Compleanni e Anniversari (prossimi 30 giorni)</strong>
              <div style="font-size:0.84rem;color:var(--text-secondary);display:grid;gap:4px;">
                ${snap.upcomingSpecialEvents
                  .map((ev) => {
                    const km = getEventKindMeta(ev, ev.date);
                    return `<div style="cursor:pointer;" data-edit-event="${escapeHTML(ev.masterId || ev.id)}" data-occ-date="${escapeHTML(ev.date)}">
                      ${km.icon} <strong>${escapeHTML(formatDateIT(ev.date, 'weekdayShort'))}</strong> — ${escapeHTML(ev.title)}${km.yearsText ? ` <span class="badge">${escapeHTML(km.yearsText)}</span>` : ''}
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          ${
            snap.upcomingEvents.length > 0
              ? `
            <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border-subtle);">
              <h3 style="font-size:0.88rem;color:var(--text-secondary);margin-bottom:10px;">Prossimi 7 giorni</h3>
              <div class="item-list">
                ${snap.upcomingEvents
                  .map((ev) => renderEventRow(ev, snap.categoriesMap, true))
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </article>

        <article class="card" style="${widgetPrefs.todo ? '' : 'display:none;'}" data-dash-widget="todo">
          <div class="card-header">
            <h2 class="card-title">Attività prioritarie</h2>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" id="dash-new-task">+ Attività</button>
              <a href="#/todo" class="btn btn-ghost btn-sm">Tutte ›</a>
            </div>
          </div>
          ${
            snap.pendingTasks.length === 0
              ? `<div class="empty-state">Ottimo lavoro! Nessuna attività in sospeso.</div>`
              : `<div class="item-list">
                  ${snap.pendingTasks
                    .map((tk) => renderTaskRow(tk, snap.categoriesMap, todayYMD))
                    .join('')}
                </div>`
          }
        </article>

        <article class="card" style="${widgetPrefs.shopping ? '' : 'display:none;'}" data-dash-widget="shopping">
          <div class="card-header">
            <h2 class="card-title">🛒 Lista della Spesa (${snap.totalShoppingPending})</h2>
            <a href="#/shopping" class="btn btn-ghost btn-sm">Apri lista ›</a>
          </div>
          ${
            snap.shoppingItems.length === 0
              ? `<div class="empty-state">Nessun prodotto da acquistare.</div>`
              : `<div class="item-list">
                  ${snap.shoppingItems
                    .map((it) => {
                      const qty = [it.quantity, it.unit].filter(Boolean).join(' ');
                      return `
                        <div class="list-item">
                          <button type="button" class="check-circle" data-toggle-dash-shop="${escapeHTML(it.id)}" aria-label="Segna acquistato">✓</button>
                          <div class="item-body">
                            <div class="item-title-row">
                              <span class="item-title">${escapeHTML(it.name)}</span>
                              ${qty ? `<span class="badge">${escapeHTML(qty)}</span>` : ''}
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </article>

        <article class="card" style="${widgetPrefs.projects ? '' : 'display:none;'}" data-dash-widget="projects">
          <div class="card-header">
            <h2 class="card-title">Obiettivi in corso</h2>
            <a href="#/projects" class="btn btn-ghost btn-sm">Gestisci ›</a>
          </div>
          ${
            snap.activeProjects.length === 0
              ? `<div class="empty-state">Nessun obiettivo attivo. <button type="button" class="btn btn-ghost btn-sm" id="dash-new-proj">+ Crea il primo obiettivo</button></div>`
              : `<div class="item-list">
                  ${snap.activeProjects
                    .map(
                      (p) => `
                    <div class="list-item" data-edit-proj="${escapeHTML(p.id)}" style="cursor:pointer;flex-direction:column;gap:8px;">
                      <div style="display:flex;justify-content:space-between;width:100%;font-weight:650;font-size:0.94rem;">
                        <span>🎯 ${escapeHTML(p.title)}</span>
                        <span>${p.computedProgress}%</span>
                      </div>
                      <div class="project-progress-bar">
                        <div class="project-progress-fill" style="width:${p.computedProgress}%;"></div>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
          }
        </article>
      </div>

      <!-- Colonna Destra: Mini Calendario, Abitudini, Note -->
      <div class="dashboard-col">
        <article class="card" style="${widgetPrefs.calendar ? '' : 'display:none;'}" data-dash-widget="calendar">
          <div class="card-header">
            <h2 class="card-title">Calendario rapido</h2>
            <span style="font-size:0.78rem;color:var(--text-muted);">Tocca un giorno</span>
          </div>
          <div id="dash-mini-calendar"></div>
        </article>

        <article class="card" style="${widgetPrefs.habits ? '' : 'display:none;'}" data-dash-widget="habits">
          <div class="card-header">
            <h2 class="card-title">Benessere di oggi</h2>
            <a href="#/habits" class="btn btn-ghost btn-sm">Grafici ›</a>
          </div>
          <div class="item-list">
            ${snap.habitsItems
              .slice(0, 5)
              .map(
                (h) => `
              <div class="cat-row">
                <span style="font-size:0.9rem;">
                  ${escapeHTML(h.icon)} <strong>${escapeHTML(h.name)}</strong>
                  <span style="color:var(--text-secondary);font-size:0.82rem;"> · ${h.todayValue}/${h.dailyTarget} ${escapeHTML(h.unit)}</span>
                </span>
                <button type="button" class="btn btn-secondary btn-sm" data-quick-hab="${escapeHTML(h.id)}" data-step="${Number(h.step)}">+${Number(h.step)}</button>
              </div>
            `
              )
              .join('')}
          </div>
        </article>

        <article class="card" style="${widgetPrefs.finance ? '' : 'display:none;'}" data-dash-widget="finance">
          <div class="card-header">
            <h2 class="card-title" style="text-transform:capitalize;">Finanze · ${escapeHTML(snap.financeMonth.monthLabel)}</h2>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-ghost btn-sm" id="dash-new-tx">+ Spesa</button>
              <a href="#/finance" class="btn btn-ghost btn-sm">Dettagli ›</a>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;">
            <div class="cat-row" style="flex-direction:column;gap:2px;">
              <span style="font-size:0.75rem;color:var(--text-muted);">Entrate</span>
              <span class="amount-income" style="font-size:0.92rem;">${escapeHTML(formatCurrencyIT(snap.financeMonth.incomeCents))}</span>
            </div>
            <div class="cat-row" style="flex-direction:column;gap:2px;">
              <span style="font-size:0.75rem;color:var(--text-muted);">Uscite</span>
              <span class="amount-expense" style="font-size:0.92rem;">${escapeHTML(formatCurrencyIT(snap.financeMonth.expenseCents))}</span>
            </div>
            <div class="cat-row" style="flex-direction:column;gap:2px;">
              <span style="font-size:0.75rem;color:var(--text-muted);">Bilancio</span>
              <strong style="font-size:0.92rem;color:${snap.financeMonth.netCents >= 0 ? 'var(--accent-secondary)' : 'var(--danger)'};">
                ${escapeHTML(formatCurrencyIT(snap.financeMonth.netCents))}
              </strong>
            </div>
          </div>
        </article>

        <article class="card" style="${widgetPrefs.notes ? '' : 'display:none;'}" data-dash-widget="notes">
          <div class="card-header">
            <h2 class="card-title">Note in evidenza e recenti</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="dash-new-note">+ Nuova nota</button>
          </div>
          ${
            snap.recentNotes.length === 0
              ? `<div class="empty-state">Nessuna nota salvata. Aggiungi il tuo primo appunto!</div>`
              : `<div class="item-list">
                  ${snap.recentNotes
                    .map((n) => {
                      const cat = snap.categoriesMap.get(n.categoryId);
                      return `
                        <div class="list-item" data-edit-note="${escapeHTML(n.id)}" style="cursor:pointer;">
                          <div class="item-body">
                            <div class="item-title-row">
                              ${n.pinned ? '<span title="Nota fissata">📌</span>' : ''}
                              <span class="item-title">${escapeHTML(n.title)}</span>
                            </div>
                            <div class="item-meta">
                              ${
                                cat
                                  ? `<span><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span> ${escapeHTML(cat.name)}</span>`
                                  : ''
                              }
                              <span>${escapeHTML((n.content || '').slice(0, 70))}${(n.content || '').length > 70 ? '…' : ''}</span>
                            </div>
                          </div>
                          <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-note="${escapeHTML(n.id)}" data-speak-id="note-${escapeHTML(n.id)}" title="Ascolta nota" aria-label="Ascolta nota">🔊</button>
                        </div>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </article>
      </div>
    </div>
  `;

  const calEl = container.querySelector('#dash-mini-calendar');
  if (calEl) {
    mountMiniCalendar(calEl, {
      selectedDate: store.getState().selectedDate,
      markedDates: snap.markedDates,
      onSelectDate(dateYMD) {
        store.setState({ selectedDate: dateYMD, agendaMode: 'day' }, true);
        window.location.hash = '#/agenda';
      }
    });
  }

  container.querySelector('#dash-speak-briefing')?.addEventListener('click', () => {
    speakText(buildDashboardBriefingText(snap), {
      id: 'dash-briefing',
      label: 'Riepilogo vocale di oggi'
    });
  });

  container.querySelector('#dash-customize')?.addEventListener('click', () => {
    openDashboardCustomizeModal();
  });

  container.querySelector('#dash-open-diary')?.addEventListener('click', () => {
    openDiaryModal(snap.todayDiary || { date: todayYMD });
  });

  container.querySelector('#dash-smart-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = container.querySelector('#dash-smart-input')?.value || '';
    openSmartAssistantModal(val);
  });
  container.querySelector('#dash-smart-voice')?.addEventListener('click', () => {
    const val = container.querySelector('#dash-smart-input')?.value || '';
    openSmartAssistantModal(val);
  });

  container.querySelector('#dash-enable-notif')?.addEventListener('click', async () => {
    const res = await requestNotificationPermission();
    showToast(
      res === 'granted'
        ? 'Notifiche locali del browser attivate!'
        : 'Permesso notifiche non concesso.',
      res === 'granted' ? 'success' : 'warning'
    );
    renderDashboardView(container);
  });

  container.querySelector('#dash-new-event')?.addEventListener('click', () => {
    openEventModal({ date: todayYMD });
  });
  container.querySelector('#dash-new-task')?.addEventListener('click', () => {
    openTaskModal({ dueDate: todayYMD });
  });
  container.querySelector('#dash-new-note')?.addEventListener('click', () => {
    openNoteModal({});
  });
  container.querySelector('#dash-new-proj')?.addEventListener('click', () => {
    openProjectModal({});
  });
  container.querySelector('#dash-new-tx')?.addEventListener('click', () => {
    openTransactionModal({ type: 'expense', date: todayYMD });
  });
  container.querySelector('#dash-quick-backup')?.addEventListener('click', async () => {
    await downloadBackupJSON();
    showToast('Backup JSON esportato con successo.');
  });

  container.querySelectorAll('[data-quick-hab]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await plannerService.adjustHabitValue(
        btn.dataset.quickHab,
        todayYMD,
        Number(btn.dataset.step)
      );
    });
  });

  container.querySelectorAll('[data-edit-proj]').forEach((el) => {
    el.addEventListener('click', async () => {
      const proj = await plannerService.getProjectById(el.dataset.editProj);
      if (proj) openProjectModal(proj);
    });
  });

  container.querySelectorAll('[data-toggle-event]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await plannerService.toggleEventCompleted(
        btn.dataset.toggleEvent,
        btn.dataset.occDate || null
      );
    });
  });

  container.querySelectorAll('[data-edit-event]').forEach((el) => {
    el.addEventListener('click', async () => {
      const ev = await plannerService.getEventById(el.dataset.editEvent);
      if (ev) openEventModal({ ...ev, occurrenceDate: el.dataset.occDate });
    });
  });

  container.querySelectorAll('[data-toggle-task]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await plannerService.toggleTaskDone(btn.dataset.toggleTask);
    });
  });

  container.querySelectorAll('[data-toggle-dash-shop]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await plannerService.toggleShoppingItemChecked(btn.dataset.toggleDashShop);
    });
  });

  container.querySelectorAll('[data-edit-task]').forEach((el) => {
    el.addEventListener('click', async () => {
      const tk = await plannerService.getTaskById(el.dataset.editTask);
      if (tk) openTaskModal(tk);
    });
  });

  container.querySelectorAll('[data-edit-note]').forEach((el) => {
    el.addEventListener('click', async () => {
      const note = await plannerService.getNoteById(el.dataset.editNote);
      if (note) openNoteModal(note);
    });
  });

  container.querySelectorAll('[data-gcal-event]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ev = await plannerService.getEventById(btn.dataset.gcalEvent);
      if (!ev) return;
      openEventInGoogleCalendar({ ...ev, date: btn.dataset.occDate || ev.date });
    });
  });

  container.querySelectorAll('[data-speak-event]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ev = await plannerService.getEventById(btn.dataset.speakEvent);
      if (!ev) return;
      const cat = snap.categoriesMap.get(ev.categoryId);
      speakText(buildEventSpeechText(ev, cat?.name), {
        id: `event-${ev.id}`,
        label: `Appuntamento: ${ev.title}`
      });
    });
  });

  container.querySelectorAll('[data-speak-task]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const tk = await plannerService.getTaskById(btn.dataset.speakTask);
      if (!tk) return;
      const cat = snap.categoriesMap.get(tk.categoryId);
      speakText(buildTaskSpeechText(tk, cat?.name), {
        id: `task-${tk.id}`,
        label: `Attività: ${tk.title}`
      });
    });
  });

  container.querySelectorAll('[data-speak-note]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const note = await plannerService.getNoteById(btn.dataset.speakNote);
      if (!note) return;
      const cat = snap.categoriesMap.get(note.categoryId);
      speakText(buildNoteSpeechText(note, cat?.name), {
        id: `note-${note.id}`,
        label: `Nota: ${note.title}`
      });
    });
  });

  const clockTimer = setInterval(() => {
    const clockEl = container.querySelector('#live-clock');
    if (clockEl) {
      clockEl.textContent = new Date().toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit'
      });
    }
  }, 20000);

  return () => clearInterval(clockTimer);
}

function openDashboardCustomizeModal() {
  const cur = plannerService.getDashboardWidgetPrefs();
  const widgets = [
    { key: 'agenda', label: '📅 Appuntamenti di oggi e prossimi 7 giorni' },
    { key: 'todo', label: '✓ Attività prioritarie' },
    { key: 'shopping', label: '🛒 Lista della Spesa' },
    { key: 'projects', label: '🎯 Obiettivi in corso' },
    { key: 'calendar', label: '🗓️ Mini-calendario rapido' },
    { key: 'habits', label: '🌿 Benessere e abitudini di oggi' },
    { key: 'finance', label: '💶 Riepilogo finanziario mensile' },
    { key: 'notes', label: '📝 Note in evidenza e recenti' }
  ];

  openModal({
    title: 'Personalizza Dashboard',
    bodyHTML: `
      <form id="dash-prefs-form" class="form-grid">
        <p style="font-size:0.88rem;color:var(--text-secondary);">
          Scegli quali riquadri mostrare nella schermata iniziale per mantenerla ordinata secondo le tue abitudini:
        </p>
        ${widgets
          .map(
            (w) => `
          <label class="cat-row" style="cursor:pointer;">
            <span>${escapeHTML(w.label)}</span>
            <input type="checkbox" data-widget-key="${w.key}" ${cur[w.key] ? 'checked' : ''}>
          </label>
        `
          )
          .join('')}
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="dash-prefs-form" class="btn btn-primary">Salva disposizione</button>
    `,
    onMount(dialog) {
      dialog.querySelector('#dash-prefs-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const next = {};
        dialog.querySelectorAll('[data-widget-key]').forEach((cb) => {
          next[cb.dataset.widgetKey] = cb.checked;
        });
        plannerService.saveDashboardWidgetPrefs(next);
        closeModal();
        showToast('Preferenze Dashboard aggiornate.');
      });
    }
  });
}

function renderEventRow(ev, categoriesMap, showDate = false) {
  const mId = ev.masterId || ev.id;
  const cat = categoriesMap.get(ev.categoryId);
  const endTime = computeEndTime(ev.startTime, ev.durationMin);
  const km = getEventKindMeta(ev, ev.date);
  return `
    <div class="list-item ${ev.isCompleted ? 'is-done' : ''}">
      <button type="button" class="check-circle ${ev.isCompleted ? 'checked' : ''}" data-toggle-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" aria-label="Segna completato">✓</button>
      <div class="item-body" data-edit-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}">
        <div class="item-title-row">
          <span class="item-title">${km.id !== 'appointment' ? `${km.icon} ` : ev.isRecurring ? '🔁 ' : ''}${escapeHTML(ev.title)}</span>
          ${km.yearsText ? `<span class="badge">${escapeHTML(km.yearsText)}</span>` : ''}
          ${
            cat
              ? `<span class="badge"><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span>${escapeHTML(cat.name)}</span>`
              : ''
          }
        </div>
        <div class="item-meta">
          ${showDate ? `<strong>${escapeHTML(formatDateIT(ev.date, 'weekdayShort'))}</strong>` : ''}
          <span>🕒 ${escapeHTML(ev.startTime)} – ${escapeHTML(endTime)}</span>
          ${ev.location ? `<span>📍 ${escapeHTML(ev.location)}</span>` : ''}
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;">
        <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-gcal-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" title="Aggiungi a Google Calendar" aria-label="Aggiungi a Google Calendar">📅</button>
        <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-speak-event="${escapeHTML(mId)}" data-speak-id="event-${escapeHTML(mId)}" title="Ascolta appuntamento" aria-label="Ascolta appuntamento">🔊</button>
      </div>
    </div>
  `;
}

function renderTaskRow(tk, categoriesMap, todayYMD) {
  const cat = categoriesMap.get(tk.categoryId);
  const isOverdue = tk.dueDate && tk.dueDate < todayYMD;
  const isToday = tk.dueDate && tk.dueDate === todayYMD;

  return `
    <div class="list-item ${tk.status === 'done' ? 'is-done' : ''}">
      <button type="button" class="check-circle ${tk.status === 'done' ? 'checked' : ''}" data-toggle-task="${escapeHTML(tk.id)}" aria-label="Completa attività">✓</button>
      <div class="item-body" data-edit-task="${escapeHTML(tk.id)}">
        <div class="item-title-row">
          <span class="item-title">${escapeHTML(tk.title)}</span>
          <span class="badge priority-${escapeHTML(tk.priority)}">${PRIORITY_LABELS[tk.priority] || 'Media'}</span>
        </div>
        <div class="item-meta">
          ${
            cat
              ? `<span><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span> ${escapeHTML(cat.name)}</span>`
              : ''
          }
          ${
            tk.dueDate
              ? `<span style="${isOverdue ? 'color:var(--danger);font-weight:650;' : isToday ? 'color:var(--accent-primary);font-weight:600;' : ''}">
                  📅 ${isOverdue ? 'Scaduta: ' : isToday ? 'Oggi: ' : ''}${escapeHTML(formatDateIT(tk.dueDate))}
                </span>`
              : ''
          }
        </div>
      </div>
      <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-speak-task="${escapeHTML(tk.id)}" data-speak-id="task-${escapeHTML(tk.id)}" title="Ascolta attività" aria-label="Ascolta attività">🔊</button>
    </div>
  `;
}

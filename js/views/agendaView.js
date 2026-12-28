import { getItalianHolidaysMapForYears } from '../core/holidays.js';
import {
  downloadEventICS,
  openEventInGoogleCalendar,
  parseICSContent
} from '../core/notifications.js';
import { formatRecurrenceLabel } from '../core/recurrence.js';
import { buildEventSpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import {
  addDays,
  addMonths,
  computeEndTime,
  escapeHTML,
  formatDateIT,
  getMonthCalendarCells,
  getStartOfWeek,
  parseLocalDate,
  todayLocalISO
} from '../core/utils.js';
import { openEventModal, openNoteModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { EVENT_KINDS, getEventKindMeta, plannerService } from '../services/plannerService.js';

const WEEKDAYS_IT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const MINI_WD = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

export async function renderAgendaView(container) {
  const ui = store.getState();
  const todayYMD = todayLocalISO();
  const [categories, categoriesMap] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getCategoriesMap()
  ]);

  let rangeStart = ui.selectedDate;
  let rangeEnd = ui.selectedDate;
  let periodLabel = '';
  const dtSelected = parseLocalDate(ui.selectedDate);

  if (ui.agendaMode === 'year') {
    const year = dtSelected.getFullYear();
    rangeStart = `${year}-01-01`;
    rangeEnd = `${year}-12-31`;
    periodLabel = `Anno ${year}`;
  } else if (ui.agendaMode === 'month') {
    const cells = getMonthCalendarCells(dtSelected.getFullYear(), dtSelected.getMonth());
    rangeStart = cells[0].dateYMD;
    rangeEnd = cells[cells.length - 1].dateYMD;
    periodLabel = formatDateIT(ui.selectedDate, 'monthYear');
  } else if (ui.agendaMode === 'week') {
    rangeStart = getStartOfWeek(ui.selectedDate);
    rangeEnd = addDays(rangeStart, 6);
    periodLabel = `${formatDateIT(rangeStart, 'weekdayShort')} – ${formatDateIT(rangeEnd, 'weekdayShort')}`;
  } else {
    periodLabel = formatDateIT(ui.selectedDate, 'full');
  }

  const holidaysMap = getItalianHolidaysMapForYears([
    Number(rangeStart.slice(0, 4)),
    Number(rangeEnd.slice(0, 4))
  ]);

  const [events, allNotes] = await Promise.all([
    plannerService.getEvents({
      startDate: rangeStart,
      endDate: rangeEnd,
      categoryId: ui.agendaCategory,
      eventKind: ui.agendaKind || 'all',
      includeCompleted: ui.agendaShowCompleted
    }),
    plannerService.getNotes({ type: 'note' })
  ]);

  const notesByEvent = new Map();
  for (const n of allNotes) {
    if (n.linkedEventId) {
      if (!notesByEvent.has(n.linkedEventId)) notesByEvent.set(n.linkedEventId, []);
      notesByEvent.get(n.linkedEventId).push(n);
    }
  }

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Agenda</h1>
        <p class="page-subtitle">Calendario annuale, mensile, settimanale e giornaliero con ricorrenze e promemoria</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Vista agenda">
          <button type="button" class="segmented-btn ${ui.agendaMode === 'year' ? 'active' : ''}" data-mode="year">Anno</button>
          <button type="button" class="segmented-btn ${ui.agendaMode === 'month' ? 'active' : ''}" data-mode="month">Mese</button>
          <button type="button" class="segmented-btn ${ui.agendaMode === 'week' ? 'active' : ''}" data-mode="week">Settimana</button>
          <button type="button" class="segmented-btn ${ui.agendaMode === 'day' ? 'active' : ''}" data-mode="day">Giorno</button>
        </div>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;" title="Importa appuntamenti da file calendario (.ics)">
          <span>📥 Importa .ics</span>
          <input type="file" id="agenda-import-ics" accept=".ics,text/calendar" style="display:none;">
        </label>
        <button type="button" class="btn btn-secondary btn-sm" id="agenda-print-btn" title="Stampa o salva in PDF questa vista">🖨️ Stampa / PDF</button>
        <button type="button" class="btn btn-primary" id="agenda-new-btn">+ Appuntamento</button>
      </div>
    </section>

    <section class="toolbar-bar card" style="padding:12px 16px;">
      <div class="date-nav-group">
        <button type="button" class="btn-icon-only" id="agenda-prev" aria-label="Periodo precedente">‹</button>
        <button type="button" class="btn btn-secondary btn-sm" id="agenda-today">Oggi</button>
        <button type="button" class="btn-icon-only" id="agenda-next" aria-label="Periodo successivo">›</button>
        <span class="current-period-label">${escapeHTML(periodLabel)}</span>
      </div>

      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;">
        <select id="agenda-kind-filter" class="select" style="width:auto;min-height:36px;padding:4px 10px;">
          <option value="all">Tutti i tipi</option>
          ${Object.values(EVENT_KINDS)
            .map(
              (k) =>
                `<option value="${k.id}" ${k.id === (ui.agendaKind || 'all') ? 'selected' : ''}>${k.icon} ${escapeHTML(k.label)}</option>`
            )
            .join('')}
        </select>
        <select id="agenda-cat-filter" class="select" style="width:auto;min-height:36px;padding:4px 10px;">
          <option value="all">Tutte le categorie</option>
          ${categories
            .map(
              (c) =>
                `<option value="${escapeHTML(c.id)}" ${c.id === ui.agendaCategory ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
            )
            .join('')}
        </select>
        <label style="display:flex;align-items:center;gap:6px;font-size:0.86rem;cursor:pointer;">
          <input type="checkbox" id="agenda-show-done" ${ui.agendaShowCompleted ? 'checked' : ''}>
          <span>Mostra completati</span>
        </label>
      </div>
    </section>

    <div id="agenda-stage">
      ${
        ui.agendaMode === 'year'
          ? renderYearStage(dtSelected.getFullYear(), todayYMD, events, holidaysMap)
          : ui.agendaMode === 'month'
          ? renderMonthStage(ui.selectedDate, todayYMD, events, categoriesMap, holidaysMap)
          : ui.agendaMode === 'week'
          ? renderWeekStage(rangeStart, todayYMD, events, categoriesMap, holidaysMap)
          : renderDayStage(ui.selectedDate, events, categoriesMap, notesByEvent, holidaysMap)
      }
    </div>
  `;

  container.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ agendaMode: btn.dataset.mode });
    });
  });

  container.querySelector('#agenda-prev')?.addEventListener('click', () => {
    const nextDate =
      ui.agendaMode === 'year'
        ? addMonths(ui.selectedDate, -12)
        : ui.agendaMode === 'month'
        ? addMonths(ui.selectedDate, -1)
        : ui.agendaMode === 'week'
        ? addDays(ui.selectedDate, -7)
        : addDays(ui.selectedDate, -1);
    store.setState({ selectedDate: nextDate });
  });

  container.querySelector('#agenda-next')?.addEventListener('click', () => {
    const nextDate =
      ui.agendaMode === 'year'
        ? addMonths(ui.selectedDate, 12)
        : ui.agendaMode === 'month'
        ? addMonths(ui.selectedDate, 1)
        : ui.agendaMode === 'week'
        ? addDays(ui.selectedDate, 7)
        : addDays(ui.selectedDate, 1);
    store.setState({ selectedDate: nextDate });
  });

  container.querySelector('#agenda-today')?.addEventListener('click', () => {
    store.setState({ selectedDate: todayYMD });
  });

  container.querySelector('#agenda-kind-filter')?.addEventListener('change', (e) => {
    store.setState({ agendaKind: e.target.value });
  });

  container.querySelector('#agenda-cat-filter')?.addEventListener('change', (e) => {
    store.setState({ agendaCategory: e.target.value });
  });

  container.querySelector('#agenda-show-done')?.addEventListener('change', (e) => {
    store.setState({ agendaShowCompleted: e.target.checked });
  });

  container.querySelector('#agenda-new-btn')?.addEventListener('click', () => {
    openEventModal({ date: ui.selectedDate });
  });

  container.querySelector('#agenda-print-btn')?.addEventListener('click', () => {
    window.print();
  });

  container.querySelector('#agenda-import-ics')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseICSContent(text);
      if (parsed.length === 0) {
        showToast('Nessun appuntamento valido trovato nel file .ics selezionato.', 'warning');
      } else {
        for (const ev of parsed) {
          await plannerService.saveEvent(ev);
        }
        showToast(
          parsed.length === 1
            ? `Importato 1 appuntamento: «${parsed[0].title}».`
            : `Importati ${parsed.length} appuntamenti dal file .ics!`
        );
      }
    } catch (err) {
      showToast(err.message || 'Errore importazione file .ics.', 'error');
    } finally {
      e.target.value = '';
    }
  });

  container.querySelectorAll('[data-month-jump]').forEach((el) => {
    el.addEventListener('click', () => {
      store.setState({ selectedDate: el.dataset.monthJump, agendaMode: 'month' });
    });
  });

  container.querySelectorAll('[data-day-cell]').forEach((cell) => {
    cell.addEventListener('click', () => {
      store.setState({ selectedDate: cell.dataset.dayCell, agendaMode: 'day' });
    });
  });

  container.querySelectorAll('[data-add-on-date]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openEventModal({ date: btn.dataset.addOnDate });
    });
  });

  container.querySelectorAll('[data-open-event]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const masterId = el.dataset.openEvent;
      const occDate = el.dataset.occDate || ui.selectedDate;
      const ev = await plannerService.getEventById(masterId);
      if (ev) openEventModal({ ...ev, masterId, occurrenceDate: occDate });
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

  container.querySelectorAll('[data-attach-note]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ev = await plannerService.getEventById(btn.dataset.attachNote);
      if (ev) {
        openNoteModal({
          linkedEventId: ev.id,
          categoryId: ev.categoryId,
          title: `Appunti: ${ev.title}`
        });
      }
    });
  });

  container.querySelectorAll('[data-ics-event]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ev = events.find(
        (x) => (x.masterId || x.id) === btn.dataset.icsEvent && x.date === btn.dataset.occDate
      );
      if (ev) {
        downloadEventICS(ev);
        showToast('Sveglia/promemoria (.ics) scaricato.');
      }
    });
  });

  container.querySelectorAll('[data-gcal-event]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ev = events.find(
        (x) => (x.masterId || x.id) === btn.dataset.gcalEvent && x.date === btn.dataset.occDate
      );
      if (ev) {
        openEventInGoogleCalendar(ev);
      }
    });
  });

  container.querySelectorAll('[data-speak-event]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ev = events.find(
        (x) => (x.masterId || x.id) === btn.dataset.speakEvent && x.date === btn.dataset.occDate
      );
      if (!ev) return;
      const cat = categoriesMap.get(ev.categoryId);
      speakText(buildEventSpeechText(ev, cat?.name), {
        id: `event-${ev.masterId || ev.id}-${ev.date}`,
        label: `Appuntamento: ${ev.title}`
      });
    });
  });

  container.querySelector('#agenda-speak-day')?.addEventListener('click', () => {
    if (events.length === 0) {
      speakText(`Nessun appuntamento in programma per ${formatDateIT(ui.selectedDate, 'full')}.`, {
        id: 'agenda-day',
        label: 'Lettura giornata'
      });
      return;
    }
    const intro = `Agenda di ${formatDateIT(ui.selectedDate, 'full')}. Hai ${events.length} ${
      events.length === 1 ? 'appuntamento' : 'appuntamenti'
    }. `;
    const details = events
      .map((ev) => buildEventSpeechText(ev, categoriesMap.get(ev.categoryId)?.name))
      .join(' ');
    speakText(intro + details, {
      id: 'agenda-day',
      label: `Agenda del ${formatDateIT(ui.selectedDate)}`
    });
  });
}

function renderYearStage(year, todayYMD, events, holidaysMap = new Map()) {
  const busyDates = new Set(events.map((e) => e.date));
  const monthsHTML = [];

  for (let m = 0; m < 12; m++) {
    const firstYMD = `${year}-${String(m + 1).padStart(2, '0')}-01`;
    const monthName = new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(
      new Date(year, m, 1)
    );
    const cells = getMonthCalendarCells(year, m);

    monthsHTML.push(`
      <div class="year-month-card">
        <div class="year-month-title" data-month-jump="${firstYMD}">${escapeHTML(monthName)} ›</div>
        <div class="year-mini-grid">
          ${MINI_WD.map((w) => `<span style="color:var(--text-muted);font-weight:600;">${w}</span>`).join('')}
          ${cells
            .map((c) => {
              const holiday = c.inCurrentMonth ? holidaysMap.get(c.dateYMD) : null;
              const cls = [
                'year-mini-day',
                c.inCurrentMonth ? '' : 'other-month',
                holiday ? 'is-holiday' : '',
                c.inCurrentMonth && busyDates.has(c.dateYMD) ? 'has-events' : '',
                c.dateYMD === todayYMD ? 'is-today' : ''
              ]
                .filter(Boolean)
                .join(' ');
              const titleAttr = holiday ? ` title="🎉 ${escapeHTML(holiday.name)}"` : '';
              return `<button type="button" class="${cls}" data-day-cell="${c.dateYMD}"${titleAttr}>${c.dayNumber}</button>`;
            })
            .join('')}
        </div>
      </div>
    `);
  }

  return `<div class="year-grid">${monthsHTML.join('')}</div>`;
}

function renderMonthStage(selectedDate, todayYMD, events, categoriesMap, holidaysMap = new Map()) {
  const dt = parseLocalDate(selectedDate);
  const cells = getMonthCalendarCells(dt.getFullYear(), dt.getMonth());
  const byDate = new Map();
  for (const ev of events) {
    if (!byDate.has(ev.date)) byDate.set(ev.date, []);
    byDate.get(ev.date).push(ev);
  }

  return `
    <div class="month-grid">
      ${WEEKDAYS_IT.map((w) => `<div class="month-weekday">${w}</div>`).join('')}
      ${cells
        .map((c) => {
          const dayEvents = byDate.get(c.dateYMD) || [];
          const holiday = holidaysMap.get(c.dateYMD);
          const visible = dayEvents.slice(0, holiday ? 2 : 3);
          const extra = dayEvents.length - visible.length;
          return `
            <div class="month-cell ${c.inCurrentMonth ? '' : 'other-month'} ${holiday ? 'is-holiday' : ''} ${c.dateYMD === todayYMD ? 'is-today' : ''}" data-day-cell="${c.dateYMD}">
              <div class="month-cell-top">
                <span class="month-day-num ${holiday ? 'holiday-day-num' : ''}">${c.dayNumber}</span>
                ${dayEvents.length > 0 ? `<span class="month-cell-count">${dayEvents.length}</span>` : ''}
              </div>
              ${
                holiday
                  ? `<div class="holiday-chip" title="🎉 ${escapeHTML(holiday.name)}"><span class="chip-prefix">🎉 </span>${escapeHTML(holiday.name)}</div>`
                  : ''
              }
              ${visible
                .map((ev) => {
                  const cat = categoriesMap.get(ev.categoryId);
                  const borderColor = cat?.color || '#C26D4F';
                  const km = getEventKindMeta(ev, ev.date);
                  const kindPrefix = km.id !== 'appointment' ? `${km.icon} ` : '';
                  return `
                    <div class="event-chip ${ev.isCompleted ? 'done' : ''}" style="--chip-bg:${escapeHTML(borderColor)};border-left-color:${escapeHTML(borderColor)};" data-open-event="${escapeHTML(ev.masterId || ev.id)}" data-occ-date="${escapeHTML(ev.date)}" title="${escapeHTML(ev.startTime)} ${escapeHTML(ev.title)}">
                      <span class="chip-prefix">${kindPrefix}${ev.isRecurring && km.id === 'appointment' ? '🔁 ' : ''}${escapeHTML(ev.startTime)} </span>${escapeHTML(ev.title)}
                    </div>
                  `;
                })
                .join('')}
              ${extra > 0 ? `<span style="font-size:0.66rem;color:var(--accent-primary);font-weight:600;padding-left:2px;">+${extra}</span>` : ''}
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderWeekStage(weekStartYMD, todayYMD, events, categoriesMap, holidaysMap = new Map()) {
  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(weekStartYMD, i));

  return `
    <div class="week-grid">
      ${days
        .map((dYMD) => {
          const dayEvents = events.filter((e) => e.date === dYMD);
          const holiday = holidaysMap.get(dYMD);
          return `
            <div class="week-day-card ${holiday ? 'is-holiday' : ''} ${dYMD === todayYMD ? 'is-today' : ''}">
              <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;">
                <strong style="font-size:0.9rem;text-transform:capitalize;cursor:pointer;" data-day-cell="${dYMD}">
                  ${escapeHTML(formatDateIT(dYMD, 'weekdayShort'))}
                </strong>
                <button type="button" class="btn-icon-only" style="width:28px;height:28px;" data-add-on-date="${dYMD}" title="Aggiungi in questa data">+</button>
              </div>
              ${
                holiday
                  ? `<div class="holiday-chip" title="🎉 ${escapeHTML(holiday.name)}">🎉 ${escapeHTML(holiday.name)}</div>`
                  : ''
              }
              ${
                dayEvents.length === 0
                  ? `<p style="font-size:0.8rem;color:var(--text-muted);padding:8px 0;">Libero</p>`
                  : dayEvents
                      .map((ev) => {
                        const cat = categoriesMap.get(ev.categoryId);
                        const km = getEventKindMeta(ev, ev.date);
                        const kindPrefix = km.id !== 'appointment' ? `${km.icon} ` : ev.isRecurring ? '🔁 ' : '';
                        return `
                          <div class="event-chip ${ev.isCompleted ? 'done' : ''}" style="border-left-color:${escapeHTML(cat?.color || '#C26D4F')};padding:6px 8px;white-space:normal;cursor:pointer;" data-open-event="${escapeHTML(ev.masterId || ev.id)}" data-occ-date="${escapeHTML(ev.date)}">
                            <div style="font-weight:650;">${kindPrefix}${escapeHTML(ev.startTime)} · ${escapeHTML(ev.title)}${km.yearsText ? ` (${escapeHTML(km.yearsText)})` : ''}</div>
                            ${ev.location ? `<div style="color:var(--text-secondary);font-size:0.72rem;">📍 ${escapeHTML(ev.location)}</div>` : ''}
                          </div>
                        `;
                      })
                      .join('')
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderDayStage(dateYMD, events, categoriesMap, notesByEvent, holidaysMap = new Map()) {
  const holiday = holidaysMap.get(dateYMD);
  return `
    <article class="card">
      <div class="card-header" style="flex-wrap:wrap;">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
          <h2 class="card-title" style="text-transform:capitalize;">${escapeHTML(formatDateIT(dateYMD, 'full'))}</h2>
          ${holiday ? `<span class="badge holiday-badge">🎉 ${escapeHTML(holiday.name)}</span>` : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="agenda-speak-day" data-speak-id="agenda-day">🔊 Ascolta giornata</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-on-date="${dateYMD}">+ Aggiungi qui</button>
        </div>
      </div>
      ${
        events.length === 0
          ? `<div class="empty-state">Nessun appuntamento in programma per questa giornata.</div>`
          : `<div class="item-list">
              ${events
                .map((ev) => {
                  const mId = ev.masterId || ev.id;
                  const cat = categoriesMap.get(ev.categoryId);
                  const end = computeEndTime(ev.startTime, ev.durationMin);
                  const linked = notesByEvent.get(mId) || [];
                  const km = getEventKindMeta(ev, ev.date);
                  return `
                    <div class="list-item ${ev.isCompleted ? 'is-done' : ''}">
                      <button type="button" class="check-circle ${ev.isCompleted ? 'checked' : ''}" data-toggle-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" aria-label="Segna completato">✓</button>
                      <div class="item-body" data-open-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}">
                        <div class="item-title-row">
                          <span class="item-title">${km.id !== 'appointment' ? `${km.icon} ` : ''}${escapeHTML(ev.title)}</span>
                          ${
                            km.id !== 'appointment'
                              ? `<span class="badge">${km.icon} ${escapeHTML(km.label)}${km.yearsText ? ` · ${escapeHTML(km.yearsText)}` : ''}</span>`
                              : ''
                          }
                          ${
                            cat
                              ? `<span class="badge"><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span>${escapeHTML(cat.name)}</span>`
                              : ''
                          }
                          ${
                            ev.isRecurring
                              ? `<span class="badge">🔁 ${escapeHTML(formatRecurrenceLabel(ev.recurrence, ev.recurrenceInterval))}</span>`
                              : ''
                          }
                          ${
                            Number(ev.reminderMin) > 0
                              ? `<span class="badge">⏰ Avviso attivo</span>`
                              : ''
                          }
                        </div>
                        <div class="item-meta">
                          <strong>🕒 ${escapeHTML(ev.startTime)} – ${escapeHTML(end)} (${ev.durationMin} min)</strong>
                          ${ev.location ? `<span>📍 ${escapeHTML(ev.location)}</span>` : ''}
                          ${linked.length > 0 ? `<span>📝 ${linked.length} note associate</span>` : ''}
                        </div>
                        ${
                          ev.description
                            ? `<p style="margin-top:6px;font-size:0.86rem;color:var(--text-secondary);white-space:pre-line;">${escapeHTML(ev.description)}</p>`
                            : ''
                        }
                      </div>
                      <div class="item-actions">
                        <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-gcal-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" title="Aggiungi a Google Calendar" aria-label="Aggiungi a Google Calendar">📅</button>
                        <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-ics-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" title="Scarica sveglia/calendario (.ics)">⏰</button>
                        <button type="button" class="btn-icon-only" style="width:32px;height:32px;" data-speak-event="${escapeHTML(mId)}" data-occ-date="${escapeHTML(ev.date)}" data-speak-id="event-${escapeHTML(mId)}-${escapeHTML(ev.date)}" title="Ascolta appuntamento" aria-label="Ascolta appuntamento">🔊</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-attach-note="${escapeHTML(mId)}" title="Associa una nota">+ Nota</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
      }
    </article>
  `;
}

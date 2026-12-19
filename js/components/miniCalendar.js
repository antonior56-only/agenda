import { getItalianHolidaysMapForYears } from '../core/holidays.js';
import { addMonths, escapeHTML, formatDateIT, getMonthCalendarCells, parseLocalDate, todayLocalISO } from '../core/utils.js';

const WEEKDAYS_IT = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];

/**
 * Calendario sintetico mensile riutilizzabile (Dashboard e selettori).
 */
export function mountMiniCalendar(container, { selectedDate, markedDates = new Set(), onSelectDate }) {
  let cursorYMD = selectedDate || todayLocalISO();
  const todayYMD = todayLocalISO();

  function draw() {
    const dt = parseLocalDate(cursorYMD);
    const year = dt.getFullYear();
    const month = dt.getMonth();
    const cells = getMonthCalendarCells(year, month);
    const holidaysMap = getItalianHolidaysMapForYears([year - 1, year, year + 1]);

    container.innerHTML = `
      <div class="mini-cal">
        <div class="mini-cal-header">
          <button type="button" class="btn-icon-only" data-cal-nav="-1" aria-label="Mese precedente">‹</button>
          <span class="mini-cal-title">${escapeHTML(formatDateIT(cursorYMD, 'monthYear'))}</span>
          <button type="button" class="btn-icon-only" data-cal-nav="1" aria-label="Mese successivo">›</button>
        </div>
        <div class="mini-cal-grid">
          ${WEEKDAYS_IT.map((w) => `<div class="mini-cal-weekday">${w}</div>`).join('')}
          ${cells
            .map((c) => {
              const holiday = holidaysMap.get(c.dateYMD);
              const classes = [
                'mini-cal-day',
                c.inCurrentMonth ? '' : 'other-month',
                holiday ? 'is-holiday' : '',
                c.dateYMD === todayYMD ? 'is-today' : '',
                c.dateYMD === selectedDate ? 'is-selected' : ''
              ]
                .filter(Boolean)
                .join(' ');
              const hasDot = markedDates.has(c.dateYMD);
              const fullTitle = holiday
                ? `${formatDateIT(c.dateYMD, 'full')} · 🎉 ${holiday.name}`
                : formatDateIT(c.dateYMD, 'full');
              return `
                <button type="button" class="${classes}" data-cal-day="${c.dateYMD}" title="${escapeHTML(fullTitle)}">
                  <span>${c.dayNumber}</span>
                  ${hasDot ? '<span class="mini-cal-dot" aria-hidden="true"></span>' : ''}
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    container.querySelectorAll('[data-cal-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cursorYMD = addMonths(cursorYMD, Number(btn.dataset.calNav));
        draw();
      });
    });

    container.querySelectorAll('[data-cal-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof onSelectDate === 'function') {
          onSelectDate(btn.dataset.calDay);
        }
      });
    });
  }

  draw();
}

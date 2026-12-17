import { buildHabitsSummarySpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import {
  addDays,
  escapeHTML,
  formatDateIT,
  parseLocalDate,
  todayLocalISO
} from '../core/utils.js';
import { closeModal, openHabitModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { plannerService } from '../services/plannerService.js';

const SHORT_WD = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];

export async function renderHabitsView(container) {
  const ui = store.getState();
  const todayYMD = todayLocalISO();
  const activeDate = ui.habitsDate || todayYMD;
  const analytics = await plannerService.getHabitsAnalytics(activeDate);

  const chartSeries =
    ui.habitsPeriod === 'month' ? analytics.overallMonth : analytics.overallWeek;

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Abitudini e Benessere</h1>
        <p class="page-subtitle">Monitora movimento, idratazione, lettura, sonno e le tue abitudini personalizzate</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="habits-speak" data-speak-id="habits-summary">🔊 Ascolta riepilogo</button>
        <button type="button" class="btn btn-primary" id="btn-new-habit">+ Nuova abitudine</button>
      </div>
    </section>

    <section class="toolbar-bar card" style="padding:12px 16px;">
      <div class="date-nav-group">
        <button type="button" class="btn-icon-only" id="hab-prev" aria-label="Giorno precedente">‹</button>
        <button type="button" class="btn btn-secondary btn-sm" id="hab-today">Oggi</button>
        <button type="button" class="btn-icon-only" id="hab-next" aria-label="Giorno successivo">›</button>
        <span class="current-period-label">${escapeHTML(formatDateIT(activeDate, 'full'))}</span>
      </div>
      <div style="font-size:0.9rem;font-weight:600;color:var(--accent-secondary);">
        Obiettivi raggiunti: ${analytics.completedTodayCount} / ${analytics.totalHabits}
      </div>
    </section>

    ${
      analytics.items.length === 0
        ? `<div class="card empty-state">Nessuna abitudine attiva. Clicca "+ Nuova abitudine" per iniziare!</div>`
        : `
      <section class="habits-grid">
        ${analytics.items
          .map(
            (h) => `
          <article class="habit-card ${h.isCompletedToday ? 'completed' : ''}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span style="font-size:1.45rem;">${escapeHTML(h.icon)}</span>
                <div>
                  <h2 style="font-size:1rem;font-weight:650;">${escapeHTML(h.name)}</h2>
                  <span style="font-size:0.78rem;color:var(--text-muted);">Obiettivo: ${h.dailyTarget} ${escapeHTML(h.unit)}</span>
                </div>
              </div>
              <button type="button" class="btn-icon-only" style="width:30px;height:30px;" data-edit-habit="${escapeHTML(h.id)}" title="Modifica abitudine">✎</button>
            </div>

            <div class="project-progress-bar">
              <div class="project-progress-fill" style="width:${h.pctToday}%;background:${escapeHTML(h.color)};"></div>
            </div>

            <div class="habit-stepper">
              <button type="button" class="btn-icon-only" data-hab-delta="${escapeHTML(h.id)}" data-step="${-Number(h.step)}" aria-label="Diminuisci">−</button>
              <span class="habit-value-display" data-hab-prompt="${escapeHTML(h.id)}" style="cursor:pointer;" title="Tocca per inserire un valore preciso">
                ${h.todayValue} <span style="font-size:0.82rem;font-weight:500;color:var(--text-secondary);">/ ${h.dailyTarget} ${escapeHTML(h.unit)}</span>
              </span>
              <button type="button" class="btn-icon-only" data-hab-delta="${escapeHTML(h.id)}" data-step="${Number(h.step)}" aria-label="Aumenta">+</button>
            </div>

            <div class="habit-week-dots" title="Ultimi 7 giorni">
              ${h.weekSeries
                .map((d) => {
                  const wd = SHORT_WD[parseLocalDate(d.date).getDay()];
                  return `<div class="habit-day-pill ${d.met ? 'met' : ''}">${wd}</div>`;
                })
                .join('')}
            </div>
          </article>
        `
          )
          .join('')}
      </section>

      <!-- Grafici SVG e Riepilogo Settimanale / Mensile -->
      <article class="card">
        <div class="card-header" style="flex-wrap:wrap;">
          <div>
            <h2 class="card-title">Statistiche e Andamento Benessere</h2>
            <p style="font-size:0.83rem;color:var(--text-secondary);">Percentuale media giornaliera di completamento delle abitudini</p>
          </div>
          <div class="segmented-control">
            <button type="button" class="segmented-btn ${ui.habitsPeriod === 'week' ? 'active' : ''}" data-hab-period="week">Settimana (7 gg)</button>
            <button type="button" class="segmented-btn ${ui.habitsPeriod === 'month' ? 'active' : ''}" data-hab-period="month">Mese (30 gg)</button>
          </div>
        </div>

        <div class="svg-chart-wrap" style="margin-bottom:18px;">
          ${renderWellnessBarChartSVG(chartSeries)}
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:10px;">
          ${analytics.items
            .map(
              (h) => `
            <div class="cat-row" style="flex-direction:column;align-items:flex-start;gap:4px;">
              <strong>${escapeHTML(h.icon)} ${escapeHTML(h.name)}</strong>
              <span style="font-size:0.81rem;color:var(--text-secondary);">
                7 gg: media <strong>${h.weekAvg} ${escapeHTML(h.unit)}</strong> (${h.weekMetCount}/7 giorni a target)
              </span>
              <span style="font-size:0.81rem;color:var(--text-secondary);">
                30 gg: media <strong>${h.monthAvg} ${escapeHTML(h.unit)}</strong> (${h.monthMetCount}/30 gg · ${h.monthRatePct}%)
              </span>
            </div>
          `
            )
            .join('')}
        </div>
      </article>
    `
    }
  `;

  container.querySelector('#hab-prev')?.addEventListener('click', () => {
    store.setState({ habitsDate: addDays(activeDate, -1) });
  });
  container.querySelector('#hab-next')?.addEventListener('click', () => {
    store.setState({ habitsDate: addDays(activeDate, 1) });
  });
  container.querySelector('#hab-today')?.addEventListener('click', () => {
    store.setState({ habitsDate: todayYMD });
  });

  container.querySelector('#btn-new-habit')?.addEventListener('click', () => {
    openHabitModal({});
  });

  container.querySelector('#habits-speak')?.addEventListener('click', () => {
    speakText(buildHabitsSummarySpeechText(activeDate, analytics.items), {
      id: 'habits-summary',
      label: 'Riepilogo abitudini e benessere'
    });
  });

  container.querySelectorAll('[data-edit-habit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hab = await plannerService.getHabitById(btn.dataset.editHabit);
      if (hab) openHabitModal(hab);
    });
  });

  container.querySelectorAll('[data-hab-delta]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await plannerService.adjustHabitValue(
        btn.dataset.habDelta,
        activeDate,
        Number(btn.dataset.step)
      );
    });
  });

  container.querySelectorAll('[data-hab-prompt]').forEach((el) => {
    el.addEventListener('click', () => {
      const hab = analytics.items.find((x) => x.id === el.dataset.habPrompt);
      if (!hab) return;
      openModal({
        title: `${hab.icon} ${hab.name} · ${formatDateIT(activeDate)}`,
        bodyHTML: `
          <form id="hab-direct-form" class="form-grid">
            <div class="form-field">
              <label for="hab-direct-val">Valore registrato (${escapeHTML(hab.unit)}) — Obiettivo: ${hab.dailyTarget}</label>
              <input id="hab-direct-val" class="input" type="number" min="0" max="100000" step="0.25" required value="${hab.todayValue}">
            </div>
          </form>
        `,
        footerHTML: `
          <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
          <button type="submit" form="hab-direct-form" class="btn btn-primary">Salva valore</button>
        `,
        onMount(dialog) {
          dialog.querySelector('#hab-direct-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const raw = Number(dialog.querySelector('#hab-direct-val').value);
            await plannerService.setHabitValue(hab.id, activeDate, raw);
            closeModal();
            showToast('Valore abitudine aggiornato.');
          });
        }
      });
    });
  });

  container.querySelectorAll('[data-hab-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ habitsPeriod: btn.dataset.habPeriod });
    });
  });
}

function renderWellnessBarChartSVG(series) {
  const width = Math.max(540, series.length * 24);
  const height = 170;
  const padTop = 18;
  const padBottom = 28;
  const chartH = height - padTop - padBottom;
  const colW = width / Math.max(1, series.length);
  const barW = Math.max(8, Math.min(28, colW * 0.62));

  const bars = series
    .map((pt, idx) => {
      const h = Math.max(3, Math.round((pt.pct / 100) * chartH));
      const x = Math.round(idx * colW + (colW - barW) / 2);
      const y = padTop + (chartH - h);
      const dayLabel = pt.date.slice(8, 10);
      const showLabel = series.length <= 10 || idx % 3 === 0 || idx === series.length - 1;
      const fill = pt.pct >= 80 ? 'var(--accent-secondary)' : pt.pct >= 40 ? 'var(--accent-amber)' : 'var(--accent-primary)';

      return `
        <g>
          <title>${escapeHTML(formatDateIT(pt.date))}: ${pt.pct}%</title>
          <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${fill}" opacity="0.88" />
          ${
            series.length <= 10
              ? `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" font-size="10" fill="var(--text-secondary)">${pt.pct}%</text>`
              : ''
          }
          ${
            showLabel
              ? `<text x="${x + barW / 2}" y="${height - 8}" text-anchor="middle" font-size="10" fill="var(--text-muted)">${dayLabel}</text>`
              : ''
          }
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Grafico andamento abitudini">
      <line x1="0" y1="${padTop + chartH}" x2="${width}" y2="${padTop + chartH}" stroke="var(--border-strong)" stroke-width="1" />
      <line x1="0" y1="${padTop + chartH / 2}" x2="${width}" y2="${padTop + chartH / 2}" stroke="var(--border-subtle)" stroke-dasharray="4 4" stroke-width="1" />
      ${bars}
    </svg>
  `;
}

import {
  centsToInputEuros,
  eurosToCents,
  formatCurrencyIT,
  transactionsToCSV
} from '../core/csv.js';
import { formatRecurrenceLabel } from '../core/recurrence.js';
import { buildFinanceSummarySpeechText, speakText } from '../core/speech.js';
import { store } from '../core/store.js';
import { addMonths, escapeHTML, formatDateIT, todayLocalISO } from '../core/utils.js';
import { closeModal, openModal, openTransactionModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { plannerService } from '../services/plannerService.js';

export async function renderFinanceView(container) {
  const ui = store.getState();
  const currentMonthFirst = `${todayLocalISO().slice(0, 7)}-01`;
  const activeMonthFirst = ui.financeMonthYMD || currentMonthFirst;

  const [categories, categoriesMap, trips, people, analytics] = await Promise.all([
    plannerService.getCategories(),
    plannerService.getCategoriesMap(),
    plannerService.getTrips({ filter: 'all' }),
    plannerService.getTransactionPeople(),
    plannerService.getFinanceAnalytics(activeMonthFirst, {
      type: ui.financeType,
      categoryId: ui.financeCategory,
      person: ui.financePerson || 'all',
      dayYMD: ui.financeDay || ''
    })
  ]);

  const tripsMap = new Map(trips.map((t) => [t.id, t]));
  const deltaText =
    analytics.expenseDeltaPct === null
      ? 'Nessun dato mese prec.'
      : analytics.expenseDeltaPct > 0
      ? `+${analytics.expenseDeltaPct}% vs mese prec.`
      : analytics.expenseDeltaPct < 0
      ? `${analytics.expenseDeltaPct}% vs mese prec.`
      : 'Invariate vs mese prec.';

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Finanze Personali</h1>
        <p class="page-subtitle">Registro locale di entrate, uscite, spese ricorrenti, bilanci e confronto mensile</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary btn-sm" id="fin-print-btn" title="Stampa o salva in PDF il bilancio">🖨️ Stampa / PDF</button>
        <button type="button" class="btn btn-secondary btn-sm" id="fin-speak" data-speak-id="fin-summary">🔊 Ascolta bilancio</button>
        <button type="button" class="btn btn-secondary btn-sm" id="fin-export-csv">Esporta CSV</button>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          <span>Importa CSV</span>
          <input type="file" id="fin-import-csv" accept=".csv,text/csv" style="display:none;">
        </label>
        <button type="button" class="btn btn-primary" id="fin-new-tx">+ Movimento</button>
      </div>
    </section>

    <section class="toolbar-bar card" style="padding:12px 16px;">
      <div class="date-nav-group">
        <button type="button" class="btn-icon-only" id="fin-prev" aria-label="Mese precedente">‹</button>
        <button type="button" class="btn btn-secondary btn-sm" id="fin-current">Mese attuale</button>
        <button type="button" class="btn-icon-only" id="fin-next" aria-label="Mese successivo">›</button>
        <span class="current-period-label">${escapeHTML(analytics.monthLabel)}</span>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:10px;">
        <select id="fin-type-filter" class="select" style="width:auto;min-height:36px;padding:4px 10px;">
          <option value="all" ${ui.financeType === 'all' ? 'selected' : ''}>Entrate e Uscite</option>
          <option value="expense" ${ui.financeType === 'expense' ? 'selected' : ''}>Solo Uscite</option>
          <option value="income" ${ui.financeType === 'income' ? 'selected' : ''}>Solo Entrate</option>
        </select>
        <select id="fin-cat-filter" class="select" style="width:auto;min-height:36px;padding:4px 10px;">
          <option value="all">Tutte le categorie</option>
          ${categories
            .map(
              (c) =>
                `<option value="${escapeHTML(c.id)}" ${c.id === ui.financeCategory ? 'selected' : ''}>${escapeHTML(c.name)}</option>`
            )
            .join('')}
        </select>
        <select id="fin-person-filter" class="select" style="width:auto;min-height:36px;padding:4px 10px;">
          <option value="all">Tutte le persone</option>
          ${people
            .map(
              (p) =>
                `<option value="${escapeHTML(p)}" ${p === (ui.financePerson || 'all') ? 'selected' : ''}>👤 ${escapeHTML(p)}</option>`
            )
            .join('')}
        </select>
        <div style="display:inline-flex;align-items:center;gap:6px;">
          <input type="date" id="fin-day-filter" class="input" style="width:auto;min-height:36px;padding:4px 8px;" value="${escapeHTML(ui.financeDay || '')}" title="Filtra per singolo giorno">
          ${ui.financeDay ? `<button type="button" class="btn btn-ghost btn-sm" id="fin-day-clear" title="Mostra tutto il mese">✕</button>` : ''}
        </div>
      </div>
    </section>

    <section class="finance-kpi-grid" aria-label="Bilancio sintetico">
      <div class="stat-card">
        <span class="stat-label">Entrate del mese</span>
        <span class="stat-value" style="color:var(--accent-secondary);font-size:1.35rem;">${escapeHTML(formatCurrencyIT(analytics.monthIncomeCents))}</span>
        <span style="font-size:0.76rem;color:var(--text-muted);">Mese prec.: ${escapeHTML(formatCurrencyIT(analytics.prevMonthIncomeCents))}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Uscite del mese</span>
        <span class="stat-value" style="color:var(--accent-primary);font-size:1.35rem;">${escapeHTML(formatCurrencyIT(analytics.monthExpenseCents))}</span>
        <span style="font-size:0.76rem;color:var(--text-muted);">${escapeHTML(deltaText)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Bilancio netto mensile</span>
        <span class="stat-value" style="color:${analytics.monthNetCents >= 0 ? 'var(--accent-secondary)' : 'var(--danger)'};font-size:1.35rem;">
          ${escapeHTML(formatCurrencyIT(analytics.monthNetCents))}
        </span>
        <span style="font-size:0.76rem;color:var(--text-muted);">Mese prec.: ${escapeHTML(formatCurrencyIT(analytics.prevMonthNetCents))}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">${ui.financeDay ? `Spese del ${escapeHTML(formatDateIT(ui.financeDay))}` : 'Spese di oggi'}</span>
        <span class="stat-value" style="color:var(--accent-primary);font-size:1.35rem;">${escapeHTML(formatCurrencyIT(analytics.dayExpenseCents))}</span>
        <span style="font-size:0.76rem;color:var(--text-muted);">Entrate giorno: ${escapeHTML(formatCurrencyIT(analytics.dayIncomeCents))}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Bilancio annuale ${analytics.year}</span>
        <span class="stat-value" style="color:${analytics.yearNetCents >= 0 ? 'var(--accent-secondary)' : 'var(--danger)'};font-size:1.35rem;">
          ${escapeHTML(formatCurrencyIT(analytics.yearNetCents))}
        </span>
        <span style="font-size:0.76rem;color:var(--text-muted);">+${escapeHTML(formatCurrencyIT(analytics.yearIncomeCents))} / −${escapeHTML(formatCurrencyIT(analytics.yearExpenseCents))}</span>
      </div>
    </section>

    <section class="finance-charts-grid">
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">Spese e Budget per Categoria (${escapeHTML(analytics.monthLabel)})</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="fin-edit-budgets" title="Imposta un tetto di spesa mensile per categoria">🎯 Budget</button>
        </div>
        ${
          analytics.byCategory.length === 0
            ? `<div class="empty-state">Nessuna spesa o budget registrato in questo mese.</div>`
            : analytics.byCategory
                .map((item) => {
                  const hasBudget = item.monthlyBudgetCents > 0;
                  const barWidth = hasBudget ? Math.min(100, item.budgetPct) : item.pct;
                  const barColor = item.overBudget
                    ? 'var(--danger)'
                    : item.nearBudget
                      ? '#C69249'
                      : item.color;
                  return `
                <div class="cat-expense-row">
                  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;font-size:0.86rem;font-weight:600;">
                    <span>
                      <span class="cat-dot" style="background:${escapeHTML(item.color)};"></span>
                      ${escapeHTML(item.name)}
                      ${
                        item.overBudget
                          ? `<span class="badge" style="margin-left:6px;background:var(--danger-soft);color:var(--danger);">⚠ Budget superato</span>`
                          : item.nearBudget
                            ? `<span class="badge" style="margin-left:6px;background:var(--accent-amber-soft);color:var(--text-primary);">⚠ Vicino al limite</span>`
                            : ''
                      }
                    </span>
                    <span style="${item.overBudget ? 'color:var(--danger);' : ''}">
                      ${escapeHTML(formatCurrencyIT(item.amountCents))}${
                        hasBudget
                          ? ` / ${escapeHTML(formatCurrencyIT(item.monthlyBudgetCents))} (${item.budgetPct}%)`
                          : ` (${item.pct}%)`
                      }
                    </span>
                  </div>
                  <div class="project-progress-bar">
                    <div class="project-progress-fill" style="width:${barWidth}%;background:${escapeHTML(barColor)};"></div>
                  </div>
                </div>
              `;
                })
                .join('')
        }
      </article>

      <article class="card">
        <div class="card-header">
          <h2 class="card-title">Confronto Mesi ${analytics.year} (Entrate vs Uscite)</h2>
          <div style="font-size:0.78rem;display:flex;gap:12px;">
            <span><span class="cat-dot" style="background:var(--accent-secondary);"></span> Entrate</span>
            <span><span class="cat-dot" style="background:var(--accent-primary);"></span> Uscite</span>
          </div>
        </div>
        <div class="svg-chart-wrap">
          ${renderAnnualComparisonSVG(analytics.monthlySeries)}
        </div>
      </article>
    </section>

    ${
      Array.isArray(analytics.byPerson) &&
      analytics.byPerson.some((p) => p.name !== 'Non specificato')
        ? `
      <article class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <h2 class="card-title">Spese per Persona (${escapeHTML(analytics.monthLabel)})</h2>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          ${analytics.byPerson
            .map(
              (p) => `
            <div class="cat-row" style="flex:1 1 180px;">
              <span>👤 <strong>${escapeHTML(p.name)}</strong></span>
              <span>${escapeHTML(formatCurrencyIT(p.amountCents))} (${p.pct}%)</span>
            </div>
          `
            )
            .join('')}
        </div>
      </article>
    `
        : ''
    }

    <article class="card">
      <div class="card-header">
        <h2 class="card-title">Movimenti ${ui.financeDay ? `del ${escapeHTML(formatDateIT(ui.financeDay))}` : `di ${escapeHTML(analytics.monthLabel)}`} (${analytics.monthTransactions.length})</h2>
      </div>
      ${
        analytics.monthTransactions.length === 0
          ? `<div class="empty-state">Nessun movimento registrato con i filtri selezionati.</div>`
          : `<div class="item-list">
              ${analytics.monthTransactions
                .map((tx) => {
                  const cat = categoriesMap.get(tx.categoryId);
                  const trip = tx.tripId ? tripsMap.get(tx.tripId) : null;
                  const isInc = tx.type === 'income';
                  return `
                    <div class="list-item" data-open-tx="${escapeHTML(tx.masterId || tx.id)}" style="cursor:pointer;align-items:center;">
                      <div class="item-body">
                        <div class="item-title-row">
                          <span class="item-title">${escapeHTML(tx.description || (isInc ? 'Entrata' : 'Spesa'))}</span>
                          ${
                            cat
                              ? `<span class="badge"><span class="cat-dot" style="background:${escapeHTML(cat.color)};"></span>${escapeHTML(cat.name)}</span>`
                              : ''
                          }
                          ${
                            tx.isRecurring
                              ? `<span class="badge">🔁 ${escapeHTML(formatRecurrenceLabel(tx.recurrence, tx.recurrenceInterval))}</span>`
                              : ''
                          }
                          ${trip ? `<span class="badge">✈️ ${escapeHTML(trip.title)}</span>` : ''}
                        </div>
                        <div class="item-meta">
                          <span>📅 ${escapeHTML(formatDateIT(tx.date))}</span>
                          ${tx.person ? `<span>👤 ${escapeHTML(tx.person)}</span>` : ''}
                        </div>
                      </div>
                      <div class="${isInc ? 'amount-income' : 'amount-expense'}" style="font-size:1.05rem;white-space:nowrap;">
                        ${isInc ? '+' : '−'} ${escapeHTML(formatCurrencyIT(tx.amountCents))}
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
      }
    </article>
  `;

  container.querySelector('#fin-prev')?.addEventListener('click', () => {
    store.setState({ financeMonthYMD: addMonths(activeMonthFirst, -1) });
  });
  container.querySelector('#fin-next')?.addEventListener('click', () => {
    store.setState({ financeMonthYMD: addMonths(activeMonthFirst, 1) });
  });
  container.querySelector('#fin-current')?.addEventListener('click', () => {
    store.setState({ financeMonthYMD: currentMonthFirst });
  });

  container.querySelector('#fin-type-filter')?.addEventListener('change', (e) => {
    store.setState({ financeType: e.target.value });
  });
  container.querySelector('#fin-cat-filter')?.addEventListener('change', (e) => {
    store.setState({ financeCategory: e.target.value });
  });
  container.querySelector('#fin-person-filter')?.addEventListener('change', (e) => {
    store.setState({ financePerson: e.target.value });
  });
  container.querySelector('#fin-day-filter')?.addEventListener('change', (e) => {
    const val = e.target.value;
    const patch = { financeDay: val };
    if (val && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
      patch.financeMonthYMD = `${val.slice(0, 7)}-01`;
    }
    store.setState(patch);
  });
  container.querySelector('#fin-day-clear')?.addEventListener('click', () => {
    store.setState({ financeDay: '' });
  });

  container.querySelector('#fin-new-tx')?.addEventListener('click', () => {
    openTransactionModal({ date: todayLocalISO() });
  });

  container.querySelector('#fin-print-btn')?.addEventListener('click', () => {
    window.print();
  });

  container.querySelector('#fin-edit-budgets')?.addEventListener('click', () => {
    openCategoryBudgetsModal(categories);
  });

  container.querySelector('#fin-speak')?.addEventListener('click', () => {
    speakText(buildFinanceSummarySpeechText(analytics), {
      id: 'fin-summary',
      label: `Bilancio ${analytics.monthLabel}`
    });
  });

  container.querySelector('#fin-export-csv')?.addEventListener('click', () => {
    const csvContent = transactionsToCSV(
      analytics.monthTransactions,
      categoriesMap,
      tripsMap
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finanze-${activeMonthFirst.slice(0, 7)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('File CSV del mese esportato.');
  });

  const csvInput = container.querySelector('#fin-import-csv');
  csvInput?.addEventListener('change', async () => {
    const file = csvInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await plannerService.importTransactionsFromCSV(text);
      showToast(`Importati ${res.importedCount} movimenti dal CSV.`);
    } catch (err) {
      showToast(err.message || 'Errore importazione CSV.', 'error');
    }
    csvInput.value = '';
  });

  container.querySelectorAll('[data-open-tx]').forEach((row) => {
    row.addEventListener('click', async () => {
      const tx = await plannerService.getTransactionById(row.dataset.openTx);
      if (tx) openTransactionModal(tx);
    });
  });
}

function renderAnnualComparisonSVG(monthlySeries) {
  const width = 560;
  const height = 185;
  const padTop = 16;
  const padBottom = 28;
  const chartH = height - padTop - padBottom;
  const maxCents = Math.max(
    1000,
    ...monthlySeries.flatMap((m) => [m.incomeCents, m.expenseCents])
  );

  const colW = width / 12;
  const barW = 12;

  const groups = monthlySeries
    .map((m, idx) => {
      const incH = Math.max(2, Math.round((m.incomeCents / maxCents) * chartH));
      const expH = Math.max(2, Math.round((m.expenseCents / maxCents) * chartH));
      const centerX = Math.round(idx * colW + colW / 2);

      return `
        <g>
          <title>${escapeHTML(m.shortLabel)}: Entrate ${escapeHTML(formatCurrencyIT(m.incomeCents))} · Uscite ${escapeHTML(formatCurrencyIT(m.expenseCents))}</title>
          <rect x="${centerX - barW - 1}" y="${padTop + (chartH - incH)}" width="${barW}" height="${incH}" rx="3" fill="var(--accent-secondary)" />
          <rect x="${centerX + 1}" y="${padTop + (chartH - expH)}" width="${barW}" height="${expH}" rx="3" fill="var(--accent-primary)" />
          <text x="${centerX}" y="${height - 8}" text-anchor="middle" font-size="10" fill="var(--text-muted)" style="text-transform:capitalize;">${escapeHTML(m.shortLabel)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Grafico confronto mensile entrate e uscite">
      <line x1="0" y1="${padTop + chartH}" x2="${width}" y2="${padTop + chartH}" stroke="var(--border-strong)" stroke-width="1" />
      <line x1="0" y1="${padTop + chartH / 2}" x2="${width}" y2="${padTop + chartH / 2}" stroke="var(--border-subtle)" stroke-dasharray="4 4" stroke-width="1" />
      ${groups}
    </svg>
  `;
}

function openCategoryBudgetsModal(categories) {
  openModal({
    title: 'Budget Mensili per Categoria',
    bodyHTML: `
      <form id="fin-budgets-form" class="form-grid">
        <p style="font-size:0.87rem;color:var(--text-secondary);">
          Imposta un tetto massimo mensile facoltativo (in Euro) per le categorie che vuoi tenere sotto controllo. Lascia vuoto o 0 per nessun limite.
        </p>
        ${categories
          .map(
            (c) => `
          <div class="cat-row" style="gap:12px;">
            <label for="bgt-${escapeHTML(c.id)}" style="display:inline-flex;align-items:center;gap:8px;font-weight:600;">
              <span class="cat-dot" style="background:${escapeHTML(c.color)};"></span>
              ${escapeHTML(c.name)}
            </label>
            <input id="bgt-${escapeHTML(c.id)}" data-budget-cat="${escapeHTML(c.id)}" class="input" type="text" inputmode="decimal" style="width:120px;text-align:right;" value="${c.monthlyBudgetCents > 0 ? escapeHTML(centsToInputEuros(c.monthlyBudgetCents)) : ''}" placeholder="0,00 €">
          </div>
        `
          )
          .join('')}
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="fin-budgets-form" class="btn btn-primary">Salva budget</button>
    `,
    onMount(dialog) {
      dialog.querySelector('#fin-budgets-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const map = {};
        dialog.querySelectorAll('[data-budget-cat]').forEach((inp) => {
          const raw = inp.value.trim();
          map[inp.dataset.budgetCat] = raw ? eurosToCents(raw) : 0;
        });
        await plannerService.setCategoryBudgets(map);
        closeModal();
        showToast('Budget mensili aggiornati.');
      });
    }
  });
}

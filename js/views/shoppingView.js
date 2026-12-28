import {
  bindVoiceFieldControls,
  renderVoiceFieldControls,
  speakText
} from '../core/speech.js';
import { store } from '../core/store.js';
import { escapeHTML, formatDateTimeIT } from '../core/utils.js';
import { confirmModal, openShoppingItemModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import {
  SHOPPING_CATEGORIES,
  plannerService
} from '../services/plannerService.js';

export async function renderShoppingView(container) {
  const ui = store.getState();
  const activeTab = ui.shoppingTab === 'history' ? 'history' : 'active';

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Lista della Spesa</h1>
        <p class="page-subtitle">Aggiungi uno o più prodotti a voce o digitando, spunta nel carrello e conserva lo storico</p>
      </div>
      <div class="header-actions">
        <div class="segmented-control" role="tablist" aria-label="Vista lista della spesa">
          <button type="button" class="segmented-btn ${activeTab === 'active' ? 'active' : ''}" data-shop-tab="active">Lista attiva</button>
          <button type="button" class="segmented-btn ${activeTab === 'history' ? 'active' : ''}" data-shop-tab="history">Storico</button>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="shop-speak-btn" data-speak-id="shop-list">🔊 Ascolta lista</button>
        <button type="button" class="btn btn-primary" id="shop-new-btn">+ Prodotto</button>
      </div>
    </section>

    <div id="shop-stage"></div>
  `;

  container.querySelectorAll('[data-shop-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setState({ shoppingTab: btn.dataset.shopTab });
    });
  });

  container.querySelector('#shop-new-btn')?.addEventListener('click', () => {
    openShoppingItemModal({});
  });

  container.querySelector('#shop-speak-btn')?.addEventListener('click', async () => {
    const pending = await plannerService.getShoppingItems({ checked: false });
    if (pending.length === 0) {
      speakText('La lista della spesa è vuota. Non ci sono prodotti da acquistare.', {
        id: 'shop-list',
        label: 'Lista della spesa'
      });
      return;
    }
    const itemsText = pending
      .map((it) => {
        const qty = [it.quantity, it.unit].filter(Boolean).join(' ');
        return `${qty ? `${qty} di ` : ''}${it.name}${it.note ? `, ${it.note}` : ''}`;
      })
      .join('. ');
    speakText(
      `Lista della spesa: hai ${pending.length} ${pending.length === 1 ? 'prodotto' : 'prodotti'} da comprare. ${itemsText}.`,
      { id: 'shop-list', label: 'Lista della spesa' }
    );
  });

  const stage = container.querySelector('#shop-stage');
  if (activeTab === 'history') {
    await renderHistoryStage(stage);
  } else {
    await renderActiveStage(stage);
  }
}

async function renderActiveStage(stage) {
  const ui = store.getState();

  stage.innerHTML = `
    <section class="card" style="margin-bottom:16px;">
      <form id="shop-quick-form" class="form-grid" style="gap:10px;">
        <div class="field-label-row">
          <label for="shop-quick-input" style="font-weight:650;font-size:0.9rem;">Inserimento rapido (anche più prodotti insieme)</label>
          ${renderVoiceFieldControls('shop-quick-input', { showListen: false })}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;">
          <input
            id="shop-quick-input"
            class="input"
            type="text"
            style="flex:1 1 260px;"
            placeholder="Es. latte, pane, pomodori e 2 confezioni di pasta"
            autocomplete="off"
          >
          <select id="shop-quick-cat" class="select" style="width:auto;min-width:150px;" aria-label="Reparto predefinito">
            ${SHOPPING_CATEGORIES.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('')}
          </select>
          <button type="submit" class="btn btn-primary">+ Aggiungi</button>
        </div>
        <div class="voice-status-line" data-voice-status="shop-quick-input"></div>
      </form>
    </section>

    <section class="filters-bar">
      <input type="search" id="shop-search" class="input" placeholder="Cerca prodotto o nota..." value="${escapeHTML(ui.shoppingSearch)}">
      <select id="shop-cat-filter" class="select" style="width:auto;">
        <option value="all">Tutti i reparti</option>
        ${SHOPPING_CATEGORIES.map(
          (c) => `<option value="${escapeHTML(c)}" ${c === ui.shoppingCategory ? 'selected' : ''}>${escapeHTML(c)}</option>`
        ).join('')}
      </select>
    </section>

    <div id="shop-list-region"></div>
  `;

  bindVoiceFieldControls(stage);

  const listRegion = stage.querySelector('#shop-list-region');

  async function refreshListOnly() {
    const cur = store.getState();
    const allFiltered = await plannerService.getShoppingItems({
      category: cur.shoppingCategory,
      search: cur.shoppingSearch
    });

    const pending = allFiltered.filter((x) => !x.checked);
    const checked = allFiltered.filter((x) => x.checked);

    if (allFiltered.length === 0) {
      listRegion.innerHTML = `
        <section class="card">
          <div class="empty-state">
            Nessun prodotto nella lista della spesa. Usa la barra qui sopra per aggiungere uno o più prodotti (es. <em>"latte, pane e 2 confezioni di pasta"</em>).
          </div>
        </section>
      `;
      return;
    }

    listRegion.innerHTML = `
      <section class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <h2 class="card-title">Da acquistare (${pending.length})</h2>
        </div>
        ${
          pending.length === 0
            ? `<div class="empty-state">Tutti i prodotti in elenco sono già nel carrello!</div>`
            : `<div class="item-list">
                ${pending.map((it) => renderShoppingRow(it)).join('')}
              </div>`
        }
      </section>

      ${
        checked.length > 0
          ? `
        <section class="card">
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <h2 class="card-title">Nel carrello / Acquistati (${checked.length})</h2>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="shop-archive-checked">📦 Archivia nello storico</button>
              <button type="button" class="btn btn-ghost btn-sm" id="shop-clear-checked" style="color:var(--danger);">🗑️ Svuota acquistati</button>
            </div>
          </div>
          <div class="item-list">
            ${checked.map((it) => renderShoppingRow(it)).join('')}
          </div>
        </section>
      `
          : ''
      }
    `;

    listRegion.querySelectorAll('[data-toggle-shop]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await plannerService.toggleShoppingItemChecked(btn.dataset.toggleShop);
      });
    });

    listRegion.querySelectorAll('[data-edit-shop]').forEach((el) => {
      el.addEventListener('click', async () => {
        const item = await plannerService.getShoppingItemById(el.dataset.editShop);
        if (item) openShoppingItemModal(item);
      });
    });

    listRegion.querySelectorAll('[data-del-shop]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await plannerService.deleteShoppingItem(btn.dataset.delShop);
        showToast('Prodotto rimosso.');
      });
    });

    listRegion.querySelector('#shop-archive-checked')?.addEventListener('click', async () => {
      try {
        const hist = await plannerService.archiveCheckedShoppingItems();
        showToast(`Archiviati ${hist.totalCount} prodotti nello storico ("${hist.title}").`);
      } catch (err) {
        showToast(err.message || 'Errore archiviazione.', 'error');
      }
    });

    listRegion.querySelector('#shop-clear-checked')?.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Svuota prodotti acquistati',
        message: `Vuoi rimuovere definitivamente i ${checked.length} prodotti già acquistati senza salvarli nello storico?`,
        confirmLabel: 'Svuota',
        danger: true
      });
      if (ok) {
        await plannerService.clearCheckedShoppingItems();
        showToast('Prodotti acquistati rimossi.');
      }
    });
  }

  await refreshListOnly();

  stage.querySelector('#shop-quick-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = stage.querySelector('#shop-quick-input');
    const cat = stage.querySelector('#shop-quick-cat')?.value || 'Alimentari';
    const raw = input?.value || '';
    if (!raw.trim()) return;
    try {
      const added = await plannerService.addShoppingItemsBatch(raw, { category: cat });
      input.value = '';
      showToast(
        added.length === 1
          ? `Aggiunto "${added[0].name}" alla lista.`
          : `Aggiunti ${added.length} prodotti alla lista della spesa.`
      );
    } catch (err) {
      showToast(err.message || 'Errore aggiunta prodotti.', 'error');
    }
  });

  stage.querySelector('#shop-search')?.addEventListener('input', (e) => {
    store.setState({ shoppingSearch: e.target.value }, true);
    refreshListOnly();
  });

  stage.querySelector('#shop-cat-filter')?.addEventListener('change', (e) => {
    store.setState({ shoppingCategory: e.target.value }, true);
    refreshListOnly();
  });
}

function renderShoppingRow(item) {
  const qtyText = [item.quantity, item.unit].filter(Boolean).join(' ');
  return `
    <div class="list-item ${item.checked ? 'is-done' : ''}">
      <button type="button" class="check-circle ${item.checked ? 'checked' : ''}" data-toggle-shop="${escapeHTML(item.id)}" aria-label="Segna come acquistato">✓</button>
      <div class="item-body" data-edit-shop="${escapeHTML(item.id)}" style="cursor:pointer;">
        <div class="item-title-row">
          <span class="item-title">${escapeHTML(item.name)}</span>
          ${qtyText ? `<span class="badge">${escapeHTML(qtyText)}</span>` : ''}
          <span class="badge">${escapeHTML(item.category || 'Alimentari')}</span>
        </div>
        ${
          item.note || item.addedBy
            ? `
          <div class="item-meta">
            ${item.note ? `<span>📝 ${escapeHTML(item.note)}</span>` : ''}
            ${item.addedBy ? `<span>👤 ${escapeHTML(item.addedBy)}</span>` : ''}
          </div>
        `
            : ''
        }
      </div>
      <button type="button" class="btn-icon-only" style="width:32px;height:32px;flex-shrink:0;" data-del-shop="${escapeHTML(item.id)}" title="Rimuovi prodotto" aria-label="Rimuovi prodotto">✕</button>
    </div>
  `;
}

async function renderHistoryStage(stage) {
  const history = await plannerService.getShoppingHistory();

  if (history.length === 0) {
    stage.innerHTML = `
      <section class="card">
        <div class="empty-state">
          Nessuna lista archiviata nello storico. Quando fai la spesa, spunta i prodotti acquistati e premi <strong>"Archivia nello storico"</strong> per poterli riutilizzare in futuro.
        </div>
      </section>
    `;
    return;
  }

  stage.innerHTML = `
    <div class="item-list" style="gap:12px;">
      ${history
        .map(
          (h) => `
        <article class="card">
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div>
              <h2 class="card-title">🛒 ${escapeHTML(h.title || 'Spesa archiviata')}</h2>
              <div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;">
                ${escapeHTML(formatDateTimeIT(h.completedAt))} · ${Number(h.totalCount || h.itemsSnapshot?.length || 0)} prodotti
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" data-restore-hist="${escapeHTML(h.id)}">↻ Riaggiungi alla lista</button>
              <button type="button" class="btn btn-ghost btn-sm" data-del-hist="${escapeHTML(h.id)}" style="color:var(--danger);">Elimina</button>
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
            ${(h.itemsSnapshot || [])
              .map((it) => {
                const q = [it.quantity, it.unit].filter(Boolean).join(' ');
                return `<span class="badge">${escapeHTML(it.name)}${q ? ` (${escapeHTML(q)})` : ''}</span>`;
              })
              .join('')}
          </div>
        </article>
      `
        )
        .join('')}
    </div>
  `;

  stage.querySelectorAll('[data-restore-hist]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const restored = await plannerService.restoreShoppingHistoryToActive(btn.dataset.restoreHist);
        if (restored.length === 0) {
          showToast('Tutti i prodotti di questa lista sono già presenti nella lista attiva.', 'info');
        } else {
          showToast(`Riaggiunti ${restored.length} prodotti alla lista attiva.`);
          store.setState({ shoppingTab: 'active' });
        }
      } catch (err) {
        showToast(err.message || 'Errore ripristino lista.', 'error');
      }
    });
  });

  stage.querySelectorAll('[data-del-hist]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Elimina lista dallo storico',
        message: 'Vuoi eliminare questa spesa archiviata dallo storico?',
        confirmLabel: 'Elimina',
        danger: true
      });
      if (ok) {
        await plannerService.deleteShoppingHistory(btn.dataset.delHist);
        showToast('Voce eliminata dallo storico.');
      }
    });
  });
}

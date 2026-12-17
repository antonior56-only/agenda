import {
  buildBackupObject,
  downloadBackupJSON,
  restoreBackupObject,
  validateBackupObject
} from '../core/backup.js';
import { getMeta, getStorageInfo, requestPersistentStorage } from '../core/db.js';
import {
  getAvailableItalianVoices,
  getVoicePrefs,
  isDictationSupported,
  isTTSSupported,
  saveVoicePrefs,
  speakText,
  stopSpeaking
} from '../core/speech.js';
import { escapeHTML, formatDateTimeIT, todayLocalISO } from '../core/utils.js';
import { closeModal, confirmModal, openModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { plannerService } from '../services/plannerService.js';

const WARM_PALETTE = [
  '#C26D4F',
  '#6E8B74',
  '#C69249',
  '#A6786D',
  '#5F7F88',
  '#8C735B',
  '#B5655D',
  '#7D8C5C'
];

export async function renderSettingsView(container) {
  const [categories, lastBackupAt, lastRestoreAt, storageInfo] = await Promise.all([
    plannerService.getCategories(),
    getMeta('lastBackupAt'),
    getMeta('lastRestoreAt'),
    getStorageInfo()
  ]);

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
  const usedKB = (storageInfo.usageBytes / 1024).toFixed(1);
  const voicePrefs = getVoicePrefs();
  const italianVoices = getAvailableItalianVoices();
  const ttsOk = isTTSSupported();
  const sttOk = isDictationSupported();

  container.innerHTML = `
    <section class="page-header">
      <div>
        <h1 class="page-title">Backup e Opzioni</h1>
        <p class="page-subtitle">Gestisci salvataggi JSON, categorie personalizzate, tema e memoria offline</p>
      </div>
    </section>

    <div class="settings-grid">
      <!-- Backup & Ripristino -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">Sicurezza e Backup Dati (JSON)</h2>
        </div>
        <p style="font-size:0.9rem;color:var(--text-secondary);margin-bottom:14px;">
          Tutti i tuoi dati sono salvati privatamente su questo dispositivo. Esporta periodicamente una copia JSON per conservarla o trasferirla tra PC e Galaxy A55.
        </p>
        <div style="font-size:0.84rem;color:var(--text-muted);margin-bottom:16px;">
          <div>Ultimo backup esportato: <strong>${escapeHTML(formatDateTimeIT(lastBackupAt))}</strong></div>
          <div>Ultimo ripristino: <strong>${escapeHTML(formatDateTimeIT(lastRestoreAt))}</strong></div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px;">
          <button type="button" class="btn btn-primary" id="btn-export-json">Esporta Backup Completo</button>
          <button type="button" class="btn btn-secondary" id="btn-export-light-json" title="Esporta tutti i dati testuali escludendo eventuali file PDF/immagini allegati">Backup Leggero (senza file)</button>
          <label class="btn btn-secondary" style="cursor:pointer;">
            <span>Ripristina da JSON...</span>
            <input type="file" id="input-import-json" accept=".json,application/json" style="display:none;">
          </label>
        </div>
        <div id="import-preview-box"></div>
      </article>

      <!-- Aspetto e Stato PWA / Offline -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">Aspetto e Memoria Dispositivo</h2>
        </div>
        <div class="form-field" style="margin-bottom:18px;">
          <label>Tema colori (toni caldi non aggressivi)</label>
          <div class="segmented-control" style="align-self:flex-start;">
            <button type="button" class="segmented-btn ${currentTheme === 'light' ? 'active' : ''}" data-set-theme="light">☀ Carta Calda (Chiaro)</button>
            <button type="button" class="segmented-btn ${currentTheme === 'dark' ? 'active' : ''}" data-set-theme="dark">☾ Espresso (Scuro)</button>
          </div>
        </div>

        <div style="border-top:1px solid var(--border-subtle);padding-top:14px;font-size:0.88rem;display:grid;gap:8px;">
          <div>
            Stato protezione storage browser:
            <strong>${storageInfo.persisted ? 'Persistente attivo ✓' : 'Standard del browser'}</strong>
          </div>
          <div>Spazio locale utilizzato: <strong>${escapeHTML(usedKB)} KB</strong></div>
          <div>
            Funzionamento offline (Service Worker):
            <strong>${'serviceWorker' in navigator ? 'Supportato ✓' : 'Non disponibile'}</strong>
          </div>
          ${
            !storageInfo.persisted
              ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-req-persist" style="justify-self:start;margin-top:4px;">Richiedi protezione persistente</button>`
              : ''
          }
        </div>
      </article>

      <!-- Installazione PWA su PC, Tablet e Galaxy A55 -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header" style="flex-wrap:wrap;">
          <h2 class="card-title">Installazione App (PWA) su PC Windows, Tablet e Galaxy A55</h2>
          ${
            window.__MDP_PWA__?.isStandalone()
              ? `<span class="badge" style="background:var(--accent-secondary-soft);color:var(--accent-secondary);">✓ App installata (Standalone)</span>`
              : `<button type="button" class="btn btn-primary btn-sm" id="btn-settings-install-pwa">📲 Installa su questo dispositivo</button>`
          }
        </div>
        <div style="font-size:0.89rem;color:var(--text-secondary);display:grid;gap:8px;line-height:1.6;">
          <div>
            <strong>1. Su questo PC Windows (Chrome o Edge):</strong> clicca il pulsante qui sopra oppure l’icona <em>"Installa My Digital Planner"</em> a destra nella barra degli indirizzi per averla sul Desktop e nel menu Start anche offline.
          </div>
          <div>
            <strong>2. Sul tuo Samsung Galaxy A55 e Tablet Samsung (tramite GitHub Pages gratuito in HTTPS):</strong>
            carica questa cartella in un repository GitHub (ricordandoti di eliminare <code>Avvia-Planner.bat</code>), attiva <em>Settings → Pages</em>, apri il link <code>https://tuonome.github.io/...</code> su Chrome sul Galaxy A55 e tocca <strong>"Installa app"</strong> dal menu del browser. I tuoi dati resteranno salvati esclusivamente nella memoria locale del telefono/PC.
          </div>
        </div>
      </article>

      <!-- Voce: Dettatura e Lettura -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header">
          <h2 class="card-title">Voce: Dettatura e Ascolto (Italiano)</h2>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-test-voice" data-speak-id="settings-test">🔊 Prova voce</button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-stop-voice">⏹ Ferma</button>
          </div>
        </div>
        <div class="form-row-2" style="margin-bottom:14px;">
          <div class="form-field">
            <label for="voice-select">Voce di lettura del dispositivo</label>
            <select id="voice-select" class="select">
              <option value="">Voce italiana predefinita di sistema</option>
              ${italianVoices
                .map(
                  (v) =>
                    `<option value="${escapeHTML(v.voiceURI)}" ${v.voiceURI === voicePrefs.voiceURI ? 'selected' : ''}>${escapeHTML(v.name)} (${escapeHTML(v.lang)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label>Velocità di lettura</label>
            <div class="segmented-control" style="align-self:flex-start;">
              <button type="button" class="segmented-btn ${voicePrefs.rate < 0.95 ? 'active' : ''}" data-voice-rate="0.85">Calma (0.85x)</button>
              <button type="button" class="segmented-btn ${voicePrefs.rate >= 0.95 && voicePrefs.rate <= 1.05 ? 'active' : ''}" data-voice-rate="1">Normale (1x)</button>
              <button type="button" class="segmented-btn ${voicePrefs.rate > 1.05 ? 'active' : ''}" data-voice-rate="1.15">Scorrevole (1.15x)</button>
            </div>
          </div>
        </div>
        <div style="font-size:0.84rem;color:var(--text-secondary);display:flex;flex-wrap:wrap;gap:16px;">
          <span>🔊 Ascolto vocale (anche offline): <strong>${ttsOk ? 'Disponibile ✓' : 'Non supportato'}</strong></span>
          <span>🎙️ Dettatura nel browser: <strong>${sttOk ? 'Disponibile ✓ (Chrome / Edge)' : 'Usa Win + H su Windows o microfono tastiera'}</strong></span>
        </div>
      </article>

      <!-- Categorie Personalizzate -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header">
          <h2 class="card-title">Categorie e Colori</h2>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-new-cat">+ Nuova categoria</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;">
          ${categories
            .map(
              (c) => `
              <div class="cat-row">
                <span style="display:inline-flex;align-items:center;gap:10px;font-weight:550;">
                  <span class="cat-dot" style="width:13px;height:13px;background:${escapeHTML(c.color)};"></span>
                  ${escapeHTML(c.name)}
                </span>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="btn btn-ghost btn-sm" data-edit-cat="${escapeHTML(c.id)}">Modifica</button>
                  <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-cat="${escapeHTML(c.id)}" aria-label="Elimina categoria">✕</button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </article>
    </div>
  `;

  // Cambio tema
  container.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.setTheme;
      document.dispatchEvent(new CustomEvent('mdp:set-theme', { detail: next }));
      renderSettingsView(container);
    });
  });

  // Preferenze voce
  container.querySelector('#voice-select')?.addEventListener('change', (e) => {
    saveVoicePrefs({ voiceURI: e.target.value });
    showToast('Voce di lettura aggiornata.');
  });

  container.querySelectorAll('[data-voice-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveVoicePrefs({ rate: Number(btn.dataset.voiceRate) });
      renderSettingsView(container);
    });
  });

  container.querySelector('#btn-test-voice')?.addEventListener('click', () => {
    speakText(
      'Ciao! Questa è una prova di lettura vocale della tua agenda personale. Puoi ascoltare note, appuntamenti, attività e il riepilogo della giornata.',
      { id: 'settings-test', label: 'Prova voce italiana' }
    );
  });

  container.querySelector('#btn-stop-voice')?.addEventListener('click', () => {
    stopSpeaking();
  });

  // Richiesta storage persistente
  container.querySelector('#btn-req-persist')?.addEventListener('click', async () => {
    const granted = await requestPersistentStorage();
    showToast(
      granted
        ? 'Protezione memoria persistente attivata!'
        : 'Il browser gestirà automaticamente la persistenza (installa la PWA per attivarla).',
      granted ? 'success' : 'warning'
    );
    renderSettingsView(container);
  });

  // Esportazione JSON completa o leggera
  container.querySelector('#btn-export-json')?.addEventListener('click', async () => {
    try {
      await downloadBackupJSON();
      showToast('Backup JSON completo scaricato.');
    } catch (err) {
      showToast(err.message || 'Errore durante esportazione.', 'error');
    }
  });

  container.querySelector('#btn-export-light-json')?.addEventListener('click', async () => {
    try {
      const backup = await buildBackupObject();
      backup.data.blobs = [];
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-digital-planner-leggero-${todayLocalISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Backup JSON leggero (senza allegati) scaricato.');
    } catch (err) {
      showToast(err.message || 'Errore durante esportazione leggera.', 'error');
    }
  });

  container.querySelector('#btn-settings-install-pwa')?.addEventListener('click', () => {
    window.__MDP_PWA__?.triggerInstall();
  });

  // Selezione e validazione file JSON per ripristino
  const fileInput = container.querySelector('#input-import-json');
  const previewBox = container.querySelector('#import-preview-box');

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const text = await file.text();
    const check = validateBackupObject(text);

    if (!check.valid) {
      previewBox.innerHTML = `
        <div style="padding:12px;border-radius:var(--radius-sm);background:var(--danger-soft);color:var(--danger);font-size:0.88rem;">
          <strong>File non valido:</strong> ${escapeHTML(check.errors.join(' '))}
        </div>
      `;
      fileInput.value = '';
      return;
    }

    const s = check.summary;
    previewBox.innerHTML = `
      <div style="padding:14px;border-radius:var(--radius-md);background:var(--bg-surface-alt);border:1px solid var(--border-strong);font-size:0.88rem;">
        <strong>Backup valido rilevato</strong> (${escapeHTML(formatDateTimeIT(s.exportedAt))})
        <div style="margin:8px 0;color:var(--text-secondary);">
          Contiene: <strong>${s.events}</strong> appuntamenti · <strong>${s.tasks}</strong> attività · <strong>${s.projects ?? 0}</strong> obiettivi · <strong>${s.transactions ?? 0}</strong> movimenti · <strong>${s.notes}</strong> note/diario · <strong>${s.trips ?? 0}</strong> viaggi · <strong>${s.documents ?? 0}</strong> documenti.
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-do-merge">Unisci ai dati attuali</button>
          <button type="button" class="btn btn-danger btn-sm" id="btn-do-replace">Sostituisci tutto</button>
        </div>
      </div>
    `;

    previewBox.querySelector('#btn-do-merge')?.addEventListener('click', async () => {
      await restoreBackupObject(check.parsed, 'merge');
      showToast('Dati uniti con successo dal backup!');
    });

    previewBox.querySelector('#btn-do-replace')?.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Sostituire tutti i dati attuali?',
        message: 'I dati presenti su questo dispositivo verranno sostituiti integralmente con quelli del file di backup selezionato.',
        confirmLabel: 'Sì, sostituisci tutto',
        danger: true
      });
      if (ok) {
        await restoreBackupObject(check.parsed, 'replace');
        showToast('Backup ripristinato integralmente!');
      }
    });

    fileInput.value = '';
  });

  // Gestione categorie
  container.querySelector('#btn-new-cat')?.addEventListener('click', () => {
    openCategoryModal();
  });

  container.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = categories.find((c) => c.id === btn.dataset.editCat);
      if (cat) openCategoryModal(cat);
    });
  });

  container.querySelectorAll('[data-del-cat]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cat = categories.find((c) => c.id === btn.dataset.delCat);
      if (!cat) return;
      const ok = await confirmModal({
        title: 'Elimina categoria',
        message: `Vuoi eliminare la categoria "${cat.name}"?`,
        confirmLabel: 'Elimina',
        danger: true
      });
      if (ok) {
        try {
          await plannerService.deleteCategory(cat.id);
          showToast('Categoria eliminata.');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });
  });
}

function openCategoryModal(initial = {}) {
  const isEdit = Boolean(initial.id);
  const color = initial.color || WARM_PALETTE[0];

  openModal({
    title: isEdit ? 'Modifica categoria' : 'Nuova categoria',
    bodyHTML: `
      <form id="cat-form" class="form-grid">
        <div class="form-field">
          <label for="cat-name">Nome categoria *</label>
          <input id="cat-name" class="input" type="text" required maxlength="50" value="${escapeHTML(initial.name || '')}" placeholder="Es. Sport, Lettura, Progetti...">
        </div>
        <div class="form-field">
          <label for="cat-color">Colore caldo</label>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            ${WARM_PALETTE.map(
              (hex) =>
                `<button type="button" data-pick-hex="${hex}" style="width:28px;height:28px;border-radius:50%;border:2px solid var(--border-strong);background:${hex};cursor:pointer;" aria-label="Colore ${hex}"></button>`
            ).join('')}
            <input id="cat-color" type="color" value="${escapeHTML(color)}" style="width:40px;height:32px;border:none;background:none;cursor:pointer;">
          </div>
        </div>
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-secondary" data-modal-close>Annulla</button>
      <button type="submit" form="cat-form" class="btn btn-primary">Salva</button>
    `,
    onMount(dialog) {
      const colorInput = dialog.querySelector('#cat-color');
      dialog.querySelectorAll('[data-pick-hex]').forEach((btn) => {
        btn.addEventListener('click', () => {
          colorInput.value = btn.dataset.pickHex;
        });
      });

      dialog.querySelector('#cat-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await plannerService.saveCategory({
            id: initial.id,
            name: dialog.querySelector('#cat-name').value,
            color: colorInput.value
          });
          closeModal();
          showToast(isEdit ? 'Categoria aggiornata.' : 'Categoria creata.');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  });
}

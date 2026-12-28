import {
  buildBackupObject,
  downloadBackupJSON,
  restoreBackupObject,
  validateBackupObject
} from '../core/backup.js';
import { getMeta, getStorageInfo, requestPersistentStorage } from '../core/db.js';
import {
  disconnectDrive,
  getDriveSyncState,
  saveClientId,
  setAutoSyncEnabled,
  syncWithGoogleDrive,
  TARGET_GITHUB_ORIGIN
} from '../core/driveSync.js';
import {
  clearGeminiApiKey,
  DEFAULT_GEMINI_MODEL,
  getGeminiApiKey,
  getGeminiModel,
  saveGeminiApiKey,
  saveGeminiModel
} from '../core/geminiClient.js';
import {
  getHolidayPrefs,
  MONTHS_IT,
  saveHolidayPrefs
} from '../core/holidays.js';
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

const LS_ADMIN_MODE_KEY = 'mdp_admin_mode';

function syncAdminFlagFromUrl() {
  try {
    const searchParams = new URLSearchParams(window.location.search || '');
    const hashQuery = (window.location.hash || '').split('?')[1] || '';
    const hashParams = new URLSearchParams(hashQuery);
    const param = searchParams.get('admin') ?? hashParams.get('admin');
    if (param === '1' || param === 'true') {
      localStorage.setItem(LS_ADMIN_MODE_KEY, '1');
    } else if (param === '0' || param === 'false') {
      localStorage.setItem(LS_ADMIN_MODE_KEY, '0');
    }
  } catch (_) {}
}

function isAdminMode() {
  syncAdminFlagFromUrl();
  try {
    const saved = localStorage.getItem(LS_ADMIN_MODE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch (_) {}
  const host = window.location.hostname || '';
  return host === '127.0.0.1' || host === 'localhost';
}

export async function renderSettingsView(container) {
  const adminMode = isAdminMode();
  const [categories, lastBackupAt, lastRestoreAt, storageInfo, driveState] = await Promise.all([
    plannerService.getCategories(),
    getMeta('lastBackupAt'),
    getMeta('lastRestoreAt'),
    getStorageInfo(),
    getDriveSyncState()
  ]);

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
  const usedKB = (storageInfo.usageBytes / 1024).toFixed(1);
  const voicePrefs = getVoicePrefs();
  const holidayPrefs = getHolidayPrefs();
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
          Tutti i tuoi dati sono salvati privatamente su questo dispositivo. Esporta periodicamente una copia JSON per conservarla o trasferirla tra PC, Tablet e Mobile.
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

      <!-- Sincronizzazione Cloud Gratuita con Google Drive -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header" style="flex-wrap:wrap;">
          <div>
            <h2 class="card-title">🔄 Sincronizzazione Google Drive (PC ↔ Tablet ↔ Mobile)</h2>
            <p style="font-size:0.84rem;color:var(--text-secondary);margin-top:3px;">
              Gratuita e privata: ogni persona sincronizza i propri dati esclusivamente sul proprio Google Drive personale.
            </p>
          </div>
          <span class="badge" style="${driveState.configured ? 'background:var(--accent-secondary-soft);color:var(--accent-secondary);' : ''}">
            ${
              driveState.connected
                ? '✓ Connesso a Google Drive'
                : driveState.needsReconnect
                  ? 'Sessione scaduta: ricollega Drive'
                  : driveState.configured
                    ? 'Pronto per sincronizzare'
                    : 'Da configurare'
            }
          </span>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:14px;">
          <button type="button" class="btn btn-primary" id="btn-drive-sync-now" ${driveState.configured ? '' : 'disabled'}>🔄 Sincronizza ora con Google Drive</button>
          ${
            driveState.connected
              ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-drive-disconnect">Scollega sessione</button>`
              : ''
          }
          <span style="font-size:0.83rem;color:var(--text-muted);">
            Ultima sincronizzazione Drive: <strong>${escapeHTML(formatDateTimeIT(driveState.lastDriveSyncAt))}</strong>
          </span>
        </div>

        <label style="display:flex;align-items:flex-start;gap:10px;margin-bottom:${adminMode ? '16px' : '4px'};cursor:pointer;font-size:0.88rem;">
          <input type="checkbox" id="chk-drive-autosync" ${driveState.autoSyncEnabled ? 'checked' : ''} style="margin-top:3px;width:16px;height:16px;accent-color:var(--accent-primary);">
          <span>
            <strong>Attiva sincronizzazione automatica</strong>
            <span style="display:block;font-size:0.81rem;color:var(--text-muted);margin-top:2px;">
              Sincronizza automaticamente in background dopo ogni modifica (attesa 4s), all'apertura dell'app e al ritorno online. Per sicurezza Google, la sessione scade dopo circa 1 ora: se richiesto, basta 1 clic su «Ricollega Drive».
            </span>
          </span>
        </label>

        ${
          adminMode
            ? `
          <div style="border-top:1px solid var(--border-subtle);padding-top:14px;margin-top:8px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
              <strong style="font-size:0.86rem;color:var(--text-secondary);">⚙️ Area Amministratore (visibile solo sul tuo dispositivo)</strong>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-exit-admin-mode">Nascondi opzioni admin</button>
            </div>

            <div class="form-grid" style="margin-bottom:14px;">
              <div class="form-field">
                <label for="gdrive-client-id">Google OAuth Client ID (Web)</label>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                  <input id="gdrive-client-id" class="input" style="flex:1;min-width:240px;" type="text" value="${escapeHTML(driveState.clientId)}" placeholder="es. 1234567890-abcdef.apps.googleusercontent.com">
                  <button type="button" class="btn btn-secondary" id="btn-save-client-id">Salva ID</button>
                </div>
              </div>
            </div>

            <details style="background:var(--bg-surface-alt);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:12px 14px;font-size:0.86rem;line-height:1.6;">
              <summary style="cursor:pointer;font-weight:650;">Guida rapida (2 minuti) per creare il Client ID gratuito su Google Cloud</summary>
              <ol style="margin:10px 0 0 18px;padding:0;display:grid;gap:6px;color:var(--text-secondary);">
                <li>Apri <strong>console.cloud.google.com</strong> → crea un progetto (es. <em>My Digital Planner</em>) → abilita <strong>Google Drive API</strong>.</li>
                <li>In <strong>Schermata consenso OAuth</strong> scegli <em>Esterno</em>, inserisci il nome app e clicca <strong>Pubblica app</strong> (stato <em>In produzione</em>): così chiunque potrà collegare il proprio Google Drive personale senza dover aggiungere email manualmente.</li>
                <li>In <strong>Credenziali → Crea credenziali → ID client OAuth → Applicazione Web</strong> aggiungi queste <em>Origini JavaScript autorizzate</em>:
                  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                    <code style="padding:3px 8px;background:var(--bg-surface);border-radius:6px;">${escapeHTML(TARGET_GITHUB_ORIGIN)}</code>
                    <button type="button" class="btn btn-secondary btn-sm" data-copy-text="${escapeHTML(TARGET_GITHUB_ORIGIN)}">Copia URL GitHub</button>
                    <code style="padding:3px 8px;background:var(--bg-surface);border-radius:6px;">http://127.0.0.1:8765</code>
                    <button type="button" class="btn btn-secondary btn-sm" data-copy-text="http://127.0.0.1:8765">Copia URL Locale</button>
                  </div>
                </li>
                <li>Copia l'<strong>ID client</strong> generato (<code>...apps.googleusercontent.com</code>), incollalo nel campo qui sopra e clicca <strong>Salva ID</strong>.</li>
              </ol>
            </details>
          </div>
        `
            : ''
        }
      </article>

      <!-- Installazione PWA su PC, Tablet e Mobile -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header" style="flex-wrap:wrap;">
          <h2 class="card-title">Installazione App (PWA) su PC, Tablet e Mobile</h2>
          ${
            window.__MDP_PWA__?.isStandalone()
              ? `<span class="badge" style="background:var(--accent-secondary-soft);color:var(--accent-secondary);">✓ App installata (Standalone)</span>`
              : `<button type="button" class="btn btn-primary btn-sm" id="btn-settings-install-pwa">📲 Installa su questo dispositivo</button>`
          }
        </div>
        <div style="font-size:0.89rem;color:var(--text-secondary);display:grid;gap:8px;line-height:1.6;">
          <div>
            <strong>1. Su PC (Windows, macOS, Linux — Chrome o Edge):</strong> clicca il pulsante qui sopra oppure l’icona <em>"Installa My Digital Planner"</em> nella barra degli indirizzi per usarla come app desktop anche offline.
          </div>
          <div>
            <strong>2. Su Mobile e Tablet (Android, iPhone e iPad):</strong>
            apri l'indirizzo web nel browser e seleziona <strong>"Installa app"</strong> dal menu (su Android Chrome/Edge) oppure tocca <strong>Condividi → "Aggiungi alla schermata Home"</strong> (su iPhone/iPad con Safari). I tuoi dati restano privati sul dispositivo e sincronizzabili sul tuo Google Drive personale.
          </div>
        </div>
      </article>

      <!-- Festività Italiane e Santo Patrono -->
      <article class="card" style="grid-column: 1 / -1;">
        <div class="card-header" style="flex-wrap:wrap;">
          <div>
            <h2 class="card-title">🇮🇹 Festività Italiane e Santo Patrono</h2>
            <p style="font-size:0.84rem;color:var(--text-secondary);margin-top:3px;">
              Le 12 festività nazionali italiane (incluse Pasqua e Pasquetta) vengono calcolate automaticamente per ogni anno. Puoi aggiungere anche il Santo Patrono della tua città.
            </p>
          </div>
        </div>

        <label style="display:flex;align-items:center;gap:10px;margin-bottom:14px;cursor:pointer;font-size:0.9rem;">
          <input type="checkbox" id="chk-holidays-enabled" ${holidayPrefs.enabled ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent-primary);">
          <span><strong>Mostra festività italiane nel calendario</strong> (Agenda e Mini-Calendario)</span>
        </label>

        <form id="patron-form" style="display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;padding-top:12px;border-top:1px solid var(--border-subtle);">
          <div class="form-field" style="flex:1;min-width:200px;">
            <label for="patron-name">Nome Santo Patrono (opzionale)</label>
            <input id="patron-name" class="input" type="text" maxlength="60" value="${escapeHTML(holidayPrefs.patronName)}" placeholder="Es. San Petronio, Sant'Ambrogio, San Giovanni...">
          </div>
          <div class="form-field" style="width:92px;">
            <label for="patron-day">Giorno</label>
            <input id="patron-day" class="input" type="number" min="1" max="31" value="${holidayPrefs.patronDay > 0 ? holidayPrefs.patronDay : ''}" placeholder="1-31">
          </div>
          <div class="form-field" style="min-width:140px;">
            <label for="patron-month">Mese</label>
            <select id="patron-month" class="select">
              <option value="0">— Mese —</option>
              ${MONTHS_IT.map(
                (mName, idx) =>
                  `<option value="${idx + 1}" ${holidayPrefs.patronMonth === idx + 1 ? 'selected' : ''}>${escapeHTML(mName)}</option>`
              ).join('')}
            </select>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="submit" class="btn btn-primary btn-sm">Salva Patrono</button>
            ${
              holidayPrefs.patronName
                ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-patron">Rimuovi</button>`
                : ''
            }
          </div>
        </form>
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

      <!-- Importazione Note esterne (Google Keep & Samsung Notes) -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">📥 Importa Note da Google Keep e Samsung Notes</h2>
        </div>
        <p style="font-size:0.88rem;color:var(--text-secondary);margin-bottom:12px;">
          Importa più file insieme dentro <strong>Diario e Note</strong> senza creare duplicati. Le liste con caselle vengono convertite automaticamente in Checklist.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            <span>Importa Google Keep (.json)</span>
            <input type="file" id="input-import-keep" accept=".json,application/json" multiple style="display:none;">
          </label>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            <span>Importa Samsung Notes (.txt)</span>
            <input type="file" id="input-import-samsung" accept=".txt,text/plain" multiple style="display:none;">
          </label>
        </div>
      </article>

      <!-- Assistente AI Gemini (opzionale) -->
      <article class="card">
        <div class="card-header">
          <h2 class="card-title">🤖 Assistente AI Gemini (opzionale)</h2>
        </div>
        <p style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:12px;">
          Facoltativo: inserisci la tua chiave API gratuita di Google AI Studio per riordinare note, estrarre verbali/email dalle riunioni e fare domande ai tuoi appunti. La chiave resta salvata solo su questo dispositivo.
        </p>
        <form id="gemini-settings-form" class="form-grid" style="gap:10px;">
          <div class="form-field">
            <label for="gemini-api-key">Chiave API Gemini</label>
            <div style="display:flex;gap:8px;">
              <input id="gemini-api-key" class="input" type="password" style="flex:1;" value="${escapeHTML(getGeminiApiKey())}" placeholder="AIza...">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-gemini-key">Mostra</button>
            </div>
          </div>
          <div class="form-field">
            <label for="gemini-model">Modello</label>
            <select id="gemini-model" class="select">
              <option value="gemini-2.5-flash" ${getGeminiModel() === 'gemini-2.5-flash' ? 'selected' : ''}>gemini-2.5-flash (Consigliato · veloce ed economico)</option>
              <option value="gemini-2.5-pro" ${getGeminiModel() === 'gemini-2.5-pro' ? 'selected' : ''}>gemini-2.5-pro (Analisi approfondite)</option>
            </select>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button type="submit" class="btn btn-primary btn-sm">Salva chiave AI</button>
            ${
              getGeminiApiKey()
                ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-gemini-key" style="color:var(--danger);">Rimuovi chiave</button>`
                : ''
            }
          </div>
        </form>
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

  // Festività italiane e Santo Patrono
  container.querySelector('#chk-holidays-enabled')?.addEventListener('change', (e) => {
    saveHolidayPrefs({ enabled: e.target.checked });
    showToast(
      e.target.checked
        ? 'Festività italiane attivate nel calendario.'
        : 'Festività nascoste dal calendario.'
    );
  });

  container.querySelector('#patron-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const patronName = container.querySelector('#patron-name')?.value.trim() || '';
    const patronDay = Number(container.querySelector('#patron-day')?.value || 0);
    const patronMonth = Number(container.querySelector('#patron-month')?.value || 0);
    if (!patronName) {
      showToast('Inserisci il nome del Santo Patrono (oppure usa Rimuovi).', 'warning');
      return;
    }
    if (patronDay < 1 || patronDay > 31 || patronMonth < 1 || patronMonth > 12) {
      showToast('Seleziona un giorno (1-31) e un mese validi per il Patrono.', 'warning');
      return;
    }
    saveHolidayPrefs({ patronName, patronDay, patronMonth });
    showToast(`Santo Patrono salvato: ${patronName} (${patronDay} ${MONTHS_IT[patronMonth - 1]}).`);
    renderSettingsView(container);
  });

  container.querySelector('#btn-clear-patron')?.addEventListener('click', () => {
    saveHolidayPrefs({ patronName: '', patronDay: 0, patronMonth: 0 });
    showToast('Santo Patrono rimosso.');
    renderSettingsView(container);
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

  // Sincronizzazione Google Drive
  container.querySelector('#btn-save-client-id')?.addEventListener('click', () => {
    try {
      const val = container.querySelector('#gdrive-client-id')?.value || '';
      saveClientId(val);
      showToast(val.trim() ? 'Client ID Google salvato!' : 'Client ID rimosso.');
      renderSettingsView(container);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#btn-drive-sync-now')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btn-drive-sync-now');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '🔄 Sincronizzazione in corso...';
    }
    try {
      const res = await syncWithGoogleDrive();
      showToast(
        res.mergedFromRemote
          ? 'Sincronizzazione completata! Dati allineati con Google Drive.'
          : 'Primo file sincronizzato su Google Drive!'
      );
      renderSettingsView(container);
    } catch (err) {
      showToast(err.message || 'Errore sincronizzazione Google Drive.', 'error', 4800);
      renderSettingsView(container);
    }
  });

  container.querySelector('#btn-drive-disconnect')?.addEventListener('click', () => {
    disconnectDrive();
    showToast('Sessione Google Drive scollegata.');
    renderSettingsView(container);
  });

  container.querySelector('#chk-drive-autosync')?.addEventListener('change', (e) => {
    const enabled = setAutoSyncEnabled(e.target.checked);
    showToast(
      enabled
        ? 'Sincronizzazione automatica attivata.'
        : 'Sincronizzazione automatica disattivata (resta sempre disponibile il pulsante manuale).'
    );
  });

  container.querySelector('#btn-exit-admin-mode')?.addEventListener('click', () => {
    try {
      localStorage.setItem(LS_ADMIN_MODE_KEY, '0');
      if (window.location.search.includes('admin=')) {
        const cleanUrl = `${window.location.pathname}${window.location.hash || '#/settings'}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch (_) {}
    showToast('Opzioni amministratore nascoste (stai vedendo la schermata come i tuoi amici).');
    renderSettingsView(container);
  });

  container.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyText);
        showToast(`Copiato: ${btn.dataset.copyText}`);
      } catch (_) {
        showToast(btn.dataset.copyText, 'info');
      }
    });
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
  container.querySelector('#input-import-keep')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    if (files.length === 0) return;
    try {
      const entries = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
      const res = await plannerService.importNotesFromKeepFiles(entries);
      showToast(`Google Keep: importate ${res.imported} note (${res.skipped} saltate).`);
    } catch (err) {
      showToast(err.message || 'Errore importazione Google Keep.', 'error');
    }
    e.target.value = '';
  });

  container.querySelector('#input-import-samsung')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    if (files.length === 0) return;
    try {
      const entries = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
      const res = await plannerService.importNotesFromSamsungFiles(entries);
      showToast(`Samsung Notes: importate ${res.imported} note (${res.skipped} saltate).`);
    } catch (err) {
      showToast(err.message || 'Errore importazione Samsung Notes.', 'error');
    }
    e.target.value = '';
  });

  const gemInput = container.querySelector('#gemini-api-key');
  container.querySelector('#btn-toggle-gemini-key')?.addEventListener('click', (e) => {
    if (!gemInput) return;
    const isPwd = gemInput.type === 'password';
    gemInput.type = isPwd ? 'text' : 'password';
    e.currentTarget.textContent = isPwd ? 'Nascondi' : 'Mostra';
  });

  container.querySelector('#gemini-settings-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveGeminiApiKey(gemInput?.value || '');
    saveGeminiModel(container.querySelector('#gemini-model')?.value || DEFAULT_GEMINI_MODEL);
    showToast('Impostazioni Gemini AI salvate localmente.');
    renderSettingsView(container);
  });

  container.querySelector('#btn-clear-gemini-key')?.addEventListener('click', () => {
    clearGeminiApiKey();
    showToast('Chiave API Gemini rimossa.');
    renderSettingsView(container);
  });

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

import { getMeta, openDatabase, requestPersistentStorage } from './core/db.js';
import {
  createAutoSyncController,
  getConfiguredClientId,
  hasEverConnectedDrive,
  isAutoSyncEnabled,
  syncWithGoogleDrive,
  syncWithGoogleDriveSilent
} from './core/driveSync.js';
import { startReminderWatcher } from './core/notifications.js';
import { store } from './core/store.js';
import { addDays, todayLocalISO } from './core/utils.js';
import { openGlobalSearchModal } from './components/globalSearch.js';
import {
  openMobileSectionsModal,
  openQuickAddModal,
  openSmartAssistantModal
} from './components/modal.js';
import { showToast } from './components/toast.js';
import { initRouter } from './router.js';
import { plannerService } from './services/plannerService.js';

let deferredInstallPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIOSDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');
}

function setupPWAInstallManager() {
  const sidebarInstallBtn = document.getElementById('btn-pwa-install-sidebar');
  const mobileInstallBtn = document.getElementById('btn-pwa-install-mobile');

  const syncInstallUI = () => {
    const canShow = !isStandaloneMode() && (Boolean(deferredInstallPrompt) || isIOSDevice());
    if (sidebarInstallBtn) {
      sidebarInstallBtn.style.display = canShow ? 'inline-flex' : 'none';
    }
    if (mobileInstallBtn) {
      mobileInstallBtn.style.display = canShow ? 'inline-flex' : 'none';
    }
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    syncInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    syncInstallUI();
    showToast('My Digital Planner installato con successo sul dispositivo!');
  });

  const triggerInstall = async () => {
    if (!deferredInstallPrompt) {
      if (isIOSDevice()) {
        showToast(
          'Su iPhone/iPad: tocca il pulsante Condividi in basso e scegli «Aggiungi alla schermata Home».',
          'info',
          6000
        );
      } else {
        showToast(
          'Usa l’icona "Installa" nella barra degli indirizzi di Chrome/Edge (o "Aggiungi a schermata Home" su Android).',
          'info',
          5000
        );
      }
      return false;
    }
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      deferredInstallPrompt = null;
      syncInstallUI();
      return true;
    }
    return false;
  };

  sidebarInstallBtn?.addEventListener('click', triggerInstall);
  mobileInstallBtn?.addEventListener('click', triggerInstall);
  syncInstallUI();

  window.__MDP_PWA__ = {
    canInstall: () => !isStandaloneMode() && (Boolean(deferredInstallPrompt) || isIOSDevice()),
    isStandalone: isStandaloneMode,
    triggerInstall
  };
}

function setupPWAUpdateManager() {
  if (window.location.protocol === 'file:' || !('serviceWorker' in navigator)) return;

  const banner = document.getElementById('pwa-update-banner');
  let userRequestedUpdate = false;
  let lastCheckMs = 0;

  const showUpdateBanner = (waitingWorker) => {
    if (!banner || !waitingWorker) return;
    banner.hidden = false;
    banner.innerHTML = `
      <div class="pwa-update-text">
        <span>✨ <strong>Nuova versione disponibile!</strong> Aggiorna l'app per ricevere le ultime novità.</span>
      </div>
      <div class="pwa-update-actions">
        <button type="button" class="btn btn-primary btn-sm" id="btn-pwa-apply-update">Aggiorna ora</button>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-pwa-dismiss-update">Più tardi</button>
      </div>
    `;

    banner.querySelector('#btn-pwa-apply-update')?.addEventListener('click', (e) => {
      userRequestedUpdate = true;
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = 'Aggiornamento...';
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });

    banner.querySelector('#btn-pwa-dismiss-update')?.addEventListener('click', () => {
      banner.hidden = true;
    });
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (userRequestedUpdate && !window.__mdpSwReloaded) {
      window.__mdpSwReloaded = true;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }

      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner(reg.waiting || nextWorker);
          }
        });
      });

      const checkNow = () => {
        lastCheckMs = Date.now();
        reg.update().catch(() => {});
      };

      checkNow();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - lastCheckMs > 300000) {
          checkNow();
        }
      });

      if (window.__MDP_PWA__) {
        window.__MDP_PWA__.checkForUpdates = checkNow;
      }
    })
    .catch(() => {});
}

function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', normalized);
  try {
    localStorage.setItem('mdp_theme', normalized);
  } catch (_) {}

  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', normalized === 'dark' ? '#191715' : '#F6F3EC');
  }

  const iconChar = normalized === 'dark' ? '☀' : '☾';
  const i1 = document.getElementById('theme-icon');
  const i2 = document.getElementById('theme-icon-mobile');
  if (i1) i1.textContent = iconChar;
  if (i2) i2.textContent = iconChar;
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

function updateConnectionIndicator() {
  const online = navigator.onLine;
  const dot1 = document.getElementById('connection-dot');
  const dot2 = document.getElementById('connection-dot-mobile');
  const label = document.getElementById('connection-label');

  [dot1, dot2].forEach((d) => {
    if (!d) return;
    d.classList.toggle('online', online);
    d.classList.toggle('offline', !online);
  });

  if (label) {
    label.textContent = online ? 'Locale attivo' : 'Modalità Offline';
  }
}

async function bootstrap() {
  // Rileva eventuale parametro ?admin=1 o ?admin=0 subito all'avvio
  try {
    const params = new URLSearchParams(window.location.search || '');
    const adminParam = params.get('admin');
    if (adminParam === '1' || adminParam === 'true') {
      localStorage.setItem('mdp_admin_mode', '1');
      showToast('Modalità Amministratore attivata su questo dispositivo.');
    } else if (adminParam === '0' || adminParam === 'false') {
      localStorage.setItem('mdp_admin_mode', '0');
      showToast('Modalità Amministratore disattivata.');
    }
  } catch (_) {}

  const savedTheme = (() => {
    try {
      return localStorage.getItem('mdp_theme');
    } catch (_) {
      return 'light';
    }
  })();
  applyTheme(savedTheme || 'light');
  setupPWAInstallManager();
  setupPWAUpdateManager();

  document.addEventListener('mdp:set-theme', (e) => applyTheme(e.detail));
  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
  document.getElementById('btn-theme-toggle-mobile')?.addEventListener('click', toggleTheme);

  const openQuick = () => openQuickAddModal(store.getState().selectedDate);
  document.getElementById('btn-quick-add-desktop')?.addEventListener('click', openQuick);
  document.getElementById('btn-quick-add-mobile')?.addEventListener('click', openQuick);
  document.getElementById('btn-smart-assistant-desktop')?.addEventListener('click', () => {
    openSmartAssistantModal('');
  });
  document.getElementById('btn-mobile-sections')?.addEventListener('click', openMobileSectionsModal);

  // Ricerca globale (pulsanti + scorciatoia Ctrl+K / Cmd+K)
  document.getElementById('btn-global-search-desktop')?.addEventListener('click', openGlobalSearchModal);
  document.getElementById('btn-global-search-mobile')?.addEventListener('click', openGlobalSearchModal);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openGlobalSearchModal();
    }
  });

  // Pulsante rapido sincronizzazione Google Drive + Auto-Sync + Indicatore stato
  const syncDesktopBtn = document.getElementById('btn-drive-sync-desktop') || document.getElementById('btn-drive-sync-sidebar');
  const syncMobileBtn = document.getElementById('btn-drive-sync-mobile');
  const syncStatusHint = document.getElementById('drive-sync-status-hint');
  let syncBtnState = {
    syncing: false,
    needsReconnect: false,
    pendingLocal: false,
    lastDriveSyncAt: null
  };

  const formatShortSyncTime = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const isToday = d.toDateString() === new Date().toDateString();
    const hm = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `alle ${hm}`;
    return `${d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })} ${hm}`;
  };

  const refreshSyncButtons = (status = {}) => {
    syncBtnState = { ...syncBtnState, ...status };
    if (status.lastDriveSyncAt) {
      syncBtnState.pendingLocal = false;
    }
    const visible = Boolean(getConfiguredClientId());

    let hintText = '';
    if (syncBtnState.syncing) {
      hintText = 'Sincronizzazione in corso...';
    } else if (syncBtnState.needsReconnect) {
      hintText = 'Sessione scaduta · clicca per ricollegare';
    } else if (syncBtnState.pendingLocal) {
      hintText = 'Modifiche locali in attesa di sync';
    } else if (syncBtnState.lastDriveSyncAt) {
      hintText = `Sincronizzato ${formatShortSyncTime(syncBtnState.lastDriveSyncAt)}`;
    } else {
      hintText = 'Pronto per sincronizzare';
    }

    if (syncDesktopBtn) {
      syncDesktopBtn.style.display = visible ? 'inline-flex' : 'none';
      syncDesktopBtn.classList.toggle('is-syncing', Boolean(syncBtnState.syncing));
      syncDesktopBtn.disabled = Boolean(syncBtnState.syncing);
      syncDesktopBtn.textContent = syncBtnState.syncing
        ? '🔄 Sincronizzazione...'
        : syncBtnState.needsReconnect
          ? '🔄 Ricollega Drive'
          : '🔄 Sincronizza Drive';
    }
    if (syncStatusHint) {
      syncStatusHint.style.display = visible ? 'block' : 'none';
      syncStatusHint.textContent = hintText;
      syncStatusHint.classList.toggle('is-pending', Boolean(syncBtnState.pendingLocal && !syncBtnState.syncing));
      syncStatusHint.classList.toggle('is-warning', Boolean(syncBtnState.needsReconnect));
    }
    if (syncMobileBtn) {
      syncMobileBtn.style.display = visible ? 'inline-flex' : 'none';
      syncMobileBtn.classList.toggle('is-syncing', Boolean(syncBtnState.syncing));
      syncMobileBtn.disabled = Boolean(syncBtnState.syncing);
      syncMobileBtn.title = `Google Drive: ${hintText}`;
    }
  };

  const runQuickDriveSync = async () => {
    try {
      const res = await syncWithGoogleDrive();
      showToast(
        res.mergedFromRemote
          ? 'Sincronizzazione completata! Dati uniti con Google Drive.'
          : 'Primo backup sincronizzato su Google Drive!'
      );
    } catch (err) {
      showToast(err.message || 'Errore sincronizzazione Google Drive.', 'error', 4500);
    }
  };

  const autoSync = createAutoSyncController({
    delayMs: 4000,
    minVisibilityIntervalMs: 120000,
    onSync: () => syncWithGoogleDriveSilent()
  });

  syncDesktopBtn?.addEventListener('click', runQuickDriveSync);
  syncMobileBtn?.addEventListener('click', runQuickDriveSync);
  store.on('drive:status', refreshSyncButtons);
  store.on('data:changed', (payload) => {
    const isLocalEdit = !['drive-sync', 'backup', 'restore'].includes(payload?.source);
    if (isLocalEdit && getConfiguredClientId()) {
      refreshSyncButtons({ pendingLocal: true });
    }
    autoSync.notifyLocalChange(payload);
  });
  refreshSyncButtons();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      autoSync.notifyAppVisible();
    }
  });

  window.addEventListener('online', () => {
    updateConnectionIndicator();
    autoSync.notifyBackOnline();
  });
  window.addEventListener('offline', updateConnectionIndicator);
  updateConnectionIndicator();

  try {
    await openDatabase();
    const initialLastSync = await getMeta('lastDriveSyncAt');
    if (initialLastSync) {
      refreshSyncButtons({ lastDriveSyncAt: initialLastSync });
    }
    requestPersistentStorage();
    await initRouter();
    if (hasEverConnectedDrive() && isAutoSyncEnabled()) {
      setTimeout(() => autoSync.notifyAppVisible(), 2000);
    }
    startReminderWatcher(() => {
      const today = todayLocalISO();
      return plannerService.getEvents({
        startDate: today,
        endDate: addDays(today, 2),
        includeCompleted: false
      });
    });
  } catch (err) {
    console.error('[App] Errore fatale avvio DB:', err);
    const container = document.getElementById('view-container');
    if (container) {
      container.innerHTML = `
        <div class="card empty-state" style="color:var(--danger);">
          <h2>Impossibile accedere alla memoria locale (IndexedDB)</h2>
          <p style="margin-top:8px;">Verifica di non aver disabilitato l'archiviazione dati del browser.</p>
        </div>
      `;
    }
  }
}

bootstrap();

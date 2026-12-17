import {
  buildBackupObject,
  restoreBackupObject,
  validateBackupObject
} from './backup.js';
import { getMeta, setMeta } from './db.js';
import { store } from './store.js';
import { nowISO } from './utils.js';

/**
 * Motore di sincronizzazione bidirezionale con Google Drive (API v3 + Google Identity Services).
 * Permesso minimo: "drive.file" (accede esclusivamente al file creato da questa applicazione).
 */

export const DEFAULT_GOOGLE_CLIENT_ID =
  '420583579743-74121n8adoa3m9jnm226j1glbssnqiia.apps.googleusercontent.com';
export const SYNC_FILE_NAME = 'my-digital-planner-sync.json';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const TARGET_GITHUB_ORIGIN = 'https://antonior56-only.github.io';
export const RESUMABLE_UPLOAD_THRESHOLD_BYTES = Math.floor(3.5 * 1024 * 1024);

const LS_CLIENT_ID_KEY = 'mdp_gdrive_client_id';
const LS_AUTOSYNC_KEY = 'mdp_gdrive_autosync';
const LS_EVER_CONNECTED_KEY = 'mdp_gdrive_ever_connected';
const LS_TOKEN_CACHE_KEY = 'mdp_gdrive_token_cache';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const IGNORED_AUTOSYNC_SOURCES = new Set(['drive-sync', 'backup', 'restore']);

let cachedAccessToken = null;
let tokenExpiresAtMs = 0;
let isSyncingNow = false;
let needsReconnectFlag = false;
let gisLoadPromise = null;

function hydratePersistedToken() {
  if (cachedAccessToken && Date.now() < tokenExpiresAtMs - 30000) {
    return;
  }
  try {
    const raw = localStorage.getItem(LS_TOKEN_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.token === 'string' &&
      parsed.token.length > 0 &&
      typeof parsed.expiresAtMs === 'number' &&
      Date.now() < parsed.expiresAtMs - 30000
    ) {
      cachedAccessToken = parsed.token;
      tokenExpiresAtMs = parsed.expiresAtMs;
    } else {
      localStorage.removeItem(LS_TOKEN_CACHE_KEY);
      cachedAccessToken = null;
      tokenExpiresAtMs = 0;
    }
  } catch (_) {
    cachedAccessToken = null;
    tokenExpiresAtMs = 0;
  }
}

function persistAccessToken(token, expiresAtMs) {
  cachedAccessToken = token;
  tokenExpiresAtMs = expiresAtMs;
  try {
    localStorage.setItem(
      LS_TOKEN_CACHE_KEY,
      JSON.stringify({ token, expiresAtMs })
    );
  } catch (_) {}
}

function clearPersistedAccessToken() {
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  try {
    localStorage.removeItem(LS_TOKEN_CACHE_KEY);
  } catch (_) {}
}

hydratePersistedToken();

export function isAutoSyncEnabled() {
  try {
    const raw = localStorage.getItem(LS_AUTOSYNC_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch (_) {}
  return true;
}

export function setAutoSyncEnabled(enabled) {
  const next = Boolean(enabled);
  try {
    localStorage.setItem(LS_AUTOSYNC_KEY, next ? '1' : '0');
  } catch (_) {}
  store.emit('drive:status', { autoSyncEnabled: next });
  return next;
}

export function hasEverConnectedDrive() {
  try {
    return localStorage.getItem(LS_EVER_CONNECTED_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function markEverConnected(connected) {
  try {
    if (connected) localStorage.setItem(LS_EVER_CONNECTED_KEY, '1');
    else localStorage.removeItem(LS_EVER_CONNECTED_KEY);
  } catch (_) {}
}

export function getConfiguredClientId() {
  try {
    const custom = (localStorage.getItem(LS_CLIENT_ID_KEY) || '').trim();
    if (custom) return custom;
  } catch (_) {}
  return DEFAULT_GOOGLE_CLIENT_ID;
}

export function saveClientId(rawId) {
  const cleaned = String(rawId || '').trim();
  if (cleaned && !cleaned.endsWith('.apps.googleusercontent.com')) {
    throw new Error(
      'Il Client ID Google deve terminare con ".apps.googleusercontent.com".'
    );
  }
  try {
    if (cleaned) localStorage.setItem(LS_CLIENT_ID_KEY, cleaned);
    else localStorage.removeItem(LS_CLIENT_ID_KEY);
  } catch (_) {}
  clearPersistedAccessToken();
  store.emit('drive:status', { configured: Boolean(getConfiguredClientId()) });
  return cleaned;
}

export function hasValidAccessToken() {
  hydratePersistedToken();
  return Boolean(cachedAccessToken && Date.now() < tokenExpiresAtMs - 30000);
}

export async function getDriveSyncState() {
  const lastDriveSyncAt = await getMeta('lastDriveSyncAt');
  const clientId = getConfiguredClientId();
  return {
    configured: Boolean(clientId),
    clientId,
    connected: hasValidAccessToken(),
    syncing: isSyncingNow,
    lastDriveSyncAt,
    autoSyncEnabled: isAutoSyncEnabled(),
    everConnected: hasEverConnectedDrive(),
    needsReconnect: needsReconnectFlag
  };
}

function loadGoogleIdentityScript() {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Impossibile contattare i servizi di accesso Google. Verifica la connessione.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestDriveAccessToken({ promptConsent = false } = {}) {
  const clientId = getConfiguredClientId();
  if (!clientId) {
    throw new Error('Inserisci prima il tuo Client ID Google nelle impostazioni di sincronizzazione.');
  }
  if (!navigator.onLine) {
    throw new Error('Sei in modalità offline: la sincronizzazione riprenderà appena torni connesso.');
  }
  if (!promptConsent && hasValidAccessToken()) {
    return cachedAccessToken;
  }

  await loadGoogleIdentityScript();

  return new Promise((resolve, reject) => {
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (resp) => {
          if (resp?.error) {
            reject(
              new Error(
                resp.error === 'access_denied'
                  ? 'Accesso a Google Drive annullato.'
                  : `Errore accesso Google (${resp.error}).`
              )
            );
            return;
          }
          const expiresAt = Date.now() + Number(resp.expires_in || 3500) * 1000;
          persistAccessToken(resp.access_token, expiresAt);
          needsReconnectFlag = false;
          markEverConnected(true);
          store.emit('drive:status', { connected: true, needsReconnect: false });
          resolve(cachedAccessToken);
        },
        error_callback: () => {
          reject(new Error('Finestra di accesso Google chiusa o bloccata dal browser.'));
        }
      });

      tokenClient.requestAccessToken({ prompt: promptConsent ? 'consent' : '' });
    } catch (err) {
      reject(new Error(err.message || 'Errore inizializzazione accesso Google.'));
    }
  });
}

export function disconnectDrive() {
  hydratePersistedToken();
  if (cachedAccessToken && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(cachedAccessToken, () => {});
    } catch (_) {}
  }
  clearPersistedAccessToken();
  needsReconnectFlag = false;
  markEverConnected(false);
  store.emit('drive:status', { connected: false, needsReconnect: false });
}

/**
 * Restituisce un token già valido dalla cache persistente senza aprire popup bloccati dai browser.
 */
export async function trySilentAccessToken() {
  if (!getConfiguredClientId() || !navigator.onLine || !hasEverConnectedDrive()) {
    return null;
  }
  return hasValidAccessToken() ? cachedAccessToken : null;
}

/* ==================== TRASPORTO GOOGLE DRIVE API v3 ==================== */

export function createGoogleDriveTransport(accessToken) {
  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  const assertNotUnauthorized = (res) => {
    if (res.status === 401) {
      clearPersistedAccessToken();
      needsReconnectFlag = true;
      store.emit('drive:status', { connected: false, needsReconnect: true });
      const err = new Error('Sessione Google scaduta. Riprova a cliccare Sincronizza.');
      err.code = 'DRIVE_UNAUTHORIZED';
      throw err;
    }
  };

  return {
    async findSyncFiles() {
      const q = encodeURIComponent(`name='${SYNC_FILE_NAME}' and trashed=false`);
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)&pageSize=10`;
      const res = await fetch(url, { headers: authHeaders, cache: 'no-store' });
      assertNotUnauthorized(res);
      if (!res.ok) {
        throw new Error(`Errore ricerca su Google Drive (HTTP ${res.status}).`);
      }
      const data = await res.json();
      return Array.isArray(data.files) ? data.files : [];
    },

    async findSyncFile() {
      const files = await this.findSyncFiles();
      return files.length > 0 ? files[0] : null;
    },

    async downloadFile(fileId) {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
      const res = await fetch(url, { headers: authHeaders, cache: 'no-store' });
      assertNotUnauthorized(res);
      if (!res.ok) {
        throw new Error(`Errore scaricamento dati da Google Drive (HTTP ${res.status}).`);
      }
      return res.text();
    },

    async uploadFile(existingFileId, jsonString) {
      const metadata = existingFileId
        ? { mimeType: 'application/json' }
        : { name: SYNC_FILE_NAME, mimeType: 'application/json' };

      const payloadBlob = new Blob([jsonString], { type: 'application/json; charset=UTF-8' });

      // Per archivi grandi (> 3.5 MB, es. con molti allegati PDF/immagini), usa Resumable Upload
      // superando il limite di 5 MB imposto da Google Drive su uploadType=multipart.
      if (payloadBlob.size >= RESUMABLE_UPLOAD_THRESHOLD_BYTES) {
        const initEndpoint = existingFileId
          ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=resumable&fields=id,modifiedTime`
          : `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,modifiedTime`;

        const initRes = await fetch(initEndpoint, {
          method: existingFileId ? 'PATCH' : 'POST',
          cache: 'no-store',
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Length': String(payloadBlob.size)
          },
          body: JSON.stringify(metadata)
        });
        assertNotUnauthorized(initRes);
        if (!initRes.ok) {
          throw new Error(`Errore avvio upload resumable su Google Drive (HTTP ${initRes.status}).`);
        }

        const uploadUrl = initRes.headers.get('Location');
        if (!uploadUrl) {
          throw new Error('Google Drive non ha restituito l’indirizzo di caricamento resumable.');
        }

        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8'
          },
          body: payloadBlob
        });
        assertNotUnauthorized(putRes);
        if (!putRes.ok) {
          throw new Error(`Errore caricamento dati su Google Drive (HTTP ${putRes.status}).`);
        }
        return putRes.json();
      }

      const boundary = '-------mdpSyncBoundary314159';
      const multipartBody =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${jsonString}\r\n` +
        `--${boundary}--`;

      const endpoint = existingFileId
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,modifiedTime`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime`;

      const res = await fetch(endpoint, {
        method: existingFileId ? 'PATCH' : 'POST',
        cache: 'no-store',
        headers: {
          ...authHeaders,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartBody
      });

      assertNotUnauthorized(res);
      if (!res.ok) {
        throw new Error(`Errore salvataggio su Google Drive (HTTP ${res.status}).`);
      }
      return res.json();
    },

    async trashFile(fileId) {
      const endpoint = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
      const res = await fetch(endpoint, {
        method: 'PATCH',
        cache: 'no-store',
        headers: {
          ...authHeaders,
          'Content-Type': 'application/json; charset=UTF-8'
        },
        body: JSON.stringify({ trashed: true })
      });
      assertNotUnauthorized(res);
      return res.ok;
    }
  };
}

/* ==================== ORCHESTRATORE SYNC BIDIREZIONALE ==================== */

/**
 * Esegue il ciclo completo: Download da Drive -> Validazione -> Merge atomico Last-Write-Wins -> Upload su Drive.
 * Se rileva file duplicati con lo stesso nome su Drive, li unisce tutti nel file principale e cestina i duplicati.
 * Accetta un `transport` personalizzato per consentire test automatici deterministici senza rete.
 */
export async function syncWithDriveTransport(transport) {
  if (isSyncingNow) {
    throw new Error('Una sincronizzazione è già in corso.');
  }

  isSyncingNow = true;
  store.emit('drive:status', { syncing: true });

  try {
    let remoteFiles = [];
    if (typeof transport.findSyncFiles === 'function') {
      remoteFiles = (await transport.findSyncFiles()) || [];
    } else if (typeof transport.findSyncFile === 'function') {
      const single = await transport.findSyncFile();
      if (single?.id) remoteFiles = [single];
    }

    const primaryMeta = remoteFiles.length > 0 ? remoteFiles[0] : null;
    const duplicateFiles = remoteFiles.length > 1 ? remoteFiles.slice(1) : [];
    let mergedFromRemote = false;

    // Unisce dal più vecchio al più recente (comunque protetto da LWW su updatedAt)
    const filesToMerge = [...remoteFiles].reverse();
    for (const fileMeta of filesToMerge) {
      if (!fileMeta?.id) continue;
      const remoteText = await transport.downloadFile(fileMeta.id);
      const check = validateBackupObject(remoteText);
      if (!check.valid) {
        if (fileMeta.id === primaryMeta?.id) {
          throw new Error(
            `Il file di sincronizzazione su Google Drive non è valido: ${check.errors.join(' ')}`
          );
        }
        continue;
      }
      await restoreBackupObject(check.parsed, 'merge', {
        silent: true,
        updateMeta: false
      });
      mergedFromRemote = true;
    }

    const unifiedBackup = await buildBackupObject({
      silent: true,
      updateMeta: false
    });
    const uploaded = await transport.uploadFile(
      primaryMeta?.id || null,
      JSON.stringify(unifiedBackup)
    );

    let trashedDuplicates = 0;
    if (duplicateFiles.length > 0 && typeof transport.trashFile === 'function') {
      for (const dup of duplicateFiles) {
        try {
          if (dup?.id) {
            await transport.trashFile(dup.id);
            trashedDuplicates += 1;
          }
        } catch (_) {
          // Non bloccare il sync se la pulizia di un duplicato fallisce
        }
      }
    }

    const syncedAt = nowISO();
    await setMeta('lastDriveSyncAt', syncedAt);
    needsReconnectFlag = false;
    store.emit('data:changed', { source: 'drive-sync', mergedFromRemote });
    store.emit('drive:status', {
      syncing: false,
      connected: true,
      needsReconnect: false,
      lastDriveSyncAt: syncedAt
    });

    return {
      fileId: uploaded?.id || primaryMeta?.id || null,
      mergedFromRemote,
      trashedDuplicates,
      syncedAt
    };
  } finally {
    isSyncingNow = false;
    store.emit('drive:status', { syncing: false });
  }
}

export async function syncWithGoogleDrive({ promptConsent = false } = {}) {
  const usedCached = !promptConsent && hasValidAccessToken();
  const token = await requestDriveAccessToken({ promptConsent });
  try {
    const transport = createGoogleDriveTransport(token);
    return await syncWithDriveTransport(transport);
  } catch (err) {
    // Se il token salvato in cache è stato revocato prima della scadenza, richiedine uno nuovo subito
    if (usedCached && err?.code === 'DRIVE_UNAUTHORIZED') {
      const freshToken = await requestDriveAccessToken({ promptConsent: false });
      const transport = createGoogleDriveTransport(freshToken);
      return await syncWithDriveTransport(transport);
    }
    throw err;
  }
}

/**
 * Sincronizzazione automatica silenziosa: non apre mai popup invasivi.
 * Se il token Google (~1 ora) richiede una nuova conferma dell'utente,
 * imposta lo stato "needsReconnect" così basta 1 clic sul pulsante Drive.
 */
export async function syncWithGoogleDriveSilent() {
  if (!navigator.onLine || !isAutoSyncEnabled() || !getConfiguredClientId() || !hasEverConnectedDrive()) {
    return { skipped: true, reason: 'inactive' };
  }
  if (isSyncingNow) {
    return { skipped: true, reason: 'busy' };
  }

  const token = hasValidAccessToken() ? cachedAccessToken : await trySilentAccessToken();
  if (!token) {
    needsReconnectFlag = true;
    store.emit('drive:status', { connected: false, needsReconnect: true });
    return { skipped: true, reason: 'needs-reconnect' };
  }

  try {
    const transport = createGoogleDriveTransport(token);
    return await syncWithDriveTransport(transport);
  } catch (err) {
    if (!hasValidAccessToken()) {
      needsReconnectFlag = true;
      store.emit('drive:status', { connected: false, needsReconnect: true });
      return { skipped: true, reason: 'needs-reconnect' };
    }
    return { skipped: true, reason: 'error', error: err?.message || 'Errore sincronizzazione' };
  }
}

/**
 * Scheduler con debounce, protezione anti-loop e coda per modifiche durante il sync.
 */
export function createAutoSyncController({
  delayMs = 4000,
  minVisibilityIntervalMs = 120000,
  onSync,
  now = () => Date.now()
} = {}) {
  let debounceTimer = null;
  let inFlight = false;
  let pendingResync = false;
  let lastAttemptMs = 0;
  let disposed = false;

  const runNow = async () => {
    if (disposed || typeof onSync !== 'function') return;
    if (inFlight) {
      pendingResync = true;
      return;
    }
    inFlight = true;
    lastAttemptMs = now();
    try {
      await onSync();
    } catch (_) {
      // Gestito internamente in modalità silenziosa
    } finally {
      inFlight = false;
      if (pendingResync && !disposed) {
        pendingResync = false;
        runNow();
      }
    }
  };

  return {
    notifyLocalChange(payload) {
      if (disposed) return false;
      if (payload?.source && IGNORED_AUTOSYNC_SOURCES.has(payload.source)) {
        return false;
      }
      if (inFlight) {
        pendingResync = true;
        return true;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        runNow();
      }, delayMs);
      return true;
    },

    notifyAppVisible() {
      if (disposed) return false;
      if (lastAttemptMs > 0 && now() - lastAttemptMs < minVisibilityIntervalMs) {
        return false;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      runNow();
      return true;
    },

    notifyBackOnline() {
      if (disposed) return false;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      runNow();
      return true;
    },

    dispose() {
      disposed = true;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      pendingResync = false;
    }
  };
}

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

const LS_CLIENT_ID_KEY = 'mdp_gdrive_client_id';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

let cachedAccessToken = null;
let tokenExpiresAtMs = 0;
let isSyncingNow = false;
let gisLoadPromise = null;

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
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  store.emit('drive:status', { configured: Boolean(getConfiguredClientId()) });
  return cleaned;
}

export function hasValidAccessToken() {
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
    lastDriveSyncAt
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
          cachedAccessToken = resp.access_token;
          tokenExpiresAtMs = Date.now() + Number(resp.expires_in || 3500) * 1000;
          store.emit('drive:status', { connected: true });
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
  if (cachedAccessToken && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(cachedAccessToken, () => {});
    } catch (_) {}
  }
  cachedAccessToken = null;
  tokenExpiresAtMs = 0;
  store.emit('drive:status', { connected: false });
}

/* ==================== TRASPORTO GOOGLE DRIVE API v3 ==================== */

export function createGoogleDriveTransport(accessToken) {
  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  return {
    async findSyncFile() {
      const q = encodeURIComponent(`name='${SYNC_FILE_NAME}' and trashed=false`);
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime)&pageSize=5`;
      const res = await fetch(url, { headers: authHeaders });
      if (res.status === 401) {
        cachedAccessToken = null;
        tokenExpiresAtMs = 0;
        throw new Error('Sessione Google scaduta. Riprova a cliccare Sincronizza.');
      }
      if (!res.ok) {
        throw new Error(`Errore ricerca su Google Drive (HTTP ${res.status}).`);
      }
      const data = await res.json();
      return Array.isArray(data.files) && data.files.length > 0 ? data.files[0] : null;
    },

    async downloadFile(fileId) {
      const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
      const res = await fetch(url, { headers: authHeaders });
      if (!res.ok) {
        throw new Error(`Errore scaricamento dati da Google Drive (HTTP ${res.status}).`);
      }
      return res.text();
    },

    async uploadFile(existingFileId, jsonString) {
      const boundary = '-------mdpSyncBoundary314159';
      const metadata = existingFileId
        ? { mimeType: 'application/json' }
        : { name: SYNC_FILE_NAME, mimeType: 'application/json' };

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
        headers: {
          ...authHeaders,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartBody
      });

      if (!res.ok) {
        throw new Error(`Errore salvataggio su Google Drive (HTTP ${res.status}).`);
      }
      return res.json();
    }
  };
}

/* ==================== ORCHESTRATORE SYNC BIDIREZIONALE ==================== */

/**
 * Esegue il ciclo completo: Download da Drive -> Validazione -> Merge atomico Last-Write-Wins -> Upload su Drive.
 * Accetta un `transport` personalizzato per consentire test automatici deterministici senza rete.
 */
export async function syncWithDriveTransport(transport) {
  if (isSyncingNow) {
    throw new Error('Una sincronizzazione è già in corso.');
  }

  isSyncingNow = true;
  store.emit('drive:status', { syncing: true });

  try {
    const remoteMeta = await transport.findSyncFile();
    let mergedFromRemote = false;

    if (remoteMeta?.id) {
      const remoteText = await transport.downloadFile(remoteMeta.id);
      const check = validateBackupObject(remoteText);
      if (!check.valid) {
        throw new Error(
          `Il file di sincronizzazione su Google Drive non è valido: ${check.errors.join(' ')}`
        );
      }
      await restoreBackupObject(check.parsed, 'merge');
      mergedFromRemote = true;
    }

    const unifiedBackup = await buildBackupObject();
    const uploaded = await transport.uploadFile(
      remoteMeta?.id || null,
      JSON.stringify(unifiedBackup)
    );

    const syncedAt = nowISO();
    await setMeta('lastDriveSyncAt', syncedAt);
    store.emit('data:changed', { source: 'drive-sync' });
    store.emit('drive:status', { syncing: false, connected: true, lastDriveSyncAt: syncedAt });

    return {
      fileId: uploaded?.id || remoteMeta?.id || null,
      mergedFromRemote,
      syncedAt
    };
  } finally {
    isSyncingNow = false;
    store.emit('drive:status', { syncing: false });
  }
}

export async function syncWithGoogleDrive({ promptConsent = false } = {}) {
  const token = await requestDriveAccessToken({ promptConsent });
  const transport = createGoogleDriveTransport(token);
  return syncWithDriveTransport(transport);
}

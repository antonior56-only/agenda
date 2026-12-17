import { closeDatabase, getMeta, openDatabase } from '../js/core/db.js';
import {
  getConfiguredClientId,
  saveClientId,
  syncWithDriveTransport
} from '../js/core/driveSync.js';
import { escapeHTML } from '../js/core/utils.js';
import { plannerService } from '../js/services/plannerService.js';

const TEST_DB_NAME = 'MyDigitalPlannerDB_DriveSyncTest';
const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Asserzione fallita');
}

async function runTest(name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    results.push({ name, passed: true, ms: (performance.now() - t0).toFixed(1) });
  } catch (err) {
    console.error(`[FAIL] ${name}:`, err);
    results.push({
      name,
      passed: false,
      error: err.message || String(err),
      ms: (performance.now() - t0).toFixed(1)
    });
  }
}

function deleteTestDB() {
  return new Promise((resolve) => {
    closeDatabase();
    const req = indexedDB.deleteDatabase(TEST_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function createMockDriveCloud() {
  let fileId = null;
  let content = null;

  return {
    getRawContent: () => content,
    setRawContent: (id, jsonText) => {
      fileId = id;
      content = jsonText;
    },
    transport: {
      async findSyncFile() {
        return fileId ? { id: fileId, name: 'my-digital-planner-sync.json' } : null;
      },
      async downloadFile() {
        return content;
      },
      async uploadFile(existingId, jsonString) {
        fileId = existingId || 'drive-file-001';
        content = jsonString;
        return { id: fileId };
      }
    }
  };
}

async function executeSuite() {
  await deleteTestDB();
  await openDatabase(TEST_DB_NAME);

  await runTest('1. Validazione formato Google OAuth Client ID', async () => {
    const prev = localStorage.getItem('mdp_gdrive_client_id');
    try {
      let rejected = false;
      try {
        saveClientId('client-id-non-valido');
      } catch (_) {
        rejected = true;
      }
      assert(rejected, 'Un Client ID privo di .apps.googleusercontent.com doveva essere rifiutato');

      const validSample = '123456-testapp.apps.googleusercontent.com';
      saveClientId(validSample);
      assert(getConfiguredClientId() === validSample, 'Client ID valido non salvato');
    } finally {
      if (prev === null) localStorage.removeItem('mdp_gdrive_client_id');
      else localStorage.setItem('mdp_gdrive_client_id', prev);
    }
  });

  const mockCloud = createMockDriveCloud();
  let pcEventId = null;

  await runTest('2. Primo upload su Google Drive vuoto (creazione file iniziale)', async () => {
    const ev = await plannerService.saveEvent({
      title: 'Riunione dal PC',
      date: '2026-12-20',
      startTime: '10:00'
    });
    pcEventId = ev.id;

    const res = await syncWithDriveTransport(mockCloud.transport);
    assert(res.fileId === 'drive-file-001', 'File ID remoto non restituito');
    assert(res.mergedFromRemote === false, 'Prima sincronizzazione non doveva avere merge remoto');
    assert(Boolean(await getMeta('lastDriveSyncAt')), 'Timestamp lastDriveSyncAt non salvato');
    assert(mockCloud.getRawContent().includes('Riunione dal PC'), 'Evento PC non caricato su Drive');
  });

  await runTest('3. Sync bidirezionale PC ↔ Galaxy A55: unione senza perdita e conflitto Last-Write-Wins', async () => {
    // Simula modifica effettuata dal Galaxy A55 sul file remoto Drive:
    // - aggiunge una nuova nota dal telefono
    // - aggiorna il titolo dell'evento con timestamp futuro (più recente)
    const remoteObj = JSON.parse(mockCloud.getRawContent());
    remoteObj.data.notes.push({
      id: 'note-from-a55',
      type: 'note',
      title: 'Nota dettata su Galaxy A55',
      content: 'Comprare il pane',
      categoryId: 'cat-personal',
      pinned: true,
      createdAt: '2026-12-17T16:00:00.000Z',
      updatedAt: '2099-01-01T10:00:00.000Z',
      deletedAt: null
    });
    const remoteEv = remoteObj.data.events.find((e) => e.id === pcEventId);
    remoteEv.title = 'Riunione aggiornata da Galaxy A55';
    remoteEv.updatedAt = '2099-01-01T10:00:00.000Z';
    mockCloud.setRawContent('drive-file-001', JSON.stringify(remoteObj));

    // Nel frattempo il PC aggiunge anche un nuovo obiettivo locale
    await plannerService.saveProject({ title: 'Obiettivo creato su PC' });

    // Esegue sincronizzazione bidirezionale
    const res = await syncWithDriveTransport(mockCloud.transport);
    assert(res.mergedFromRemote === true, 'Merge remoto atteso');

    const [notesAfter, projsAfter, evAfter] = await Promise.all([
      plannerService.getNotes(),
      plannerService.getProjects({ status: 'all' }),
      plannerService.getEventById(pcEventId)
    ]);

    assert(notesAfter.some((n) => n.id === 'note-from-a55'), 'Nota proveniente dal Galaxy A55 mancante');
    assert(projsAfter.some((p) => p.title === 'Obiettivo creato su PC'), 'Obiettivo locale PC perso durante sync');
    assert(evAfter.title === 'Riunione aggiornata da Galaxy A55', 'Risoluzione conflitto updatedAt fallita');
    // Verifica che il file ricaricato su Drive contenga ora i dati unificati di entrambi i dispositivi
    assert(
      mockCloud.getRawContent().includes('Obiettivo creato su PC') &&
        mockCloud.getRawContent().includes('Nota dettata su Galaxy A55'),
      'File finale su Drive non contiene l’unione di entrambi i dispositivi'
    );
  });

  await runTest('4. Propagazione eliminazioni (soft-delete) tra dispositivi', async () => {
    const remoteObj = JSON.parse(mockCloud.getRawContent());
    const ev = remoteObj.data.events.find((e) => e.id === pcEventId);
    ev.deletedAt = '2099-02-01T10:00:00.000Z';
    ev.updatedAt = '2099-02-01T10:00:00.000Z';
    mockCloud.setRawContent('drive-file-001', JSON.stringify(remoteObj));

    await syncWithDriveTransport(mockCloud.transport);
    const activeEvents = await plannerService.getEvents();
    assert(activeEvents.length === 0, 'Eliminazione da altro dispositivo non propagata');
  });

  await runTest('5. Protezione dati locali se il file remoto su Drive è corrotto', async () => {
    mockCloud.setRawContent('drive-file-001', '{FILE_CORROTTO_NON_JSON');

    let blocked = false;
    try {
      await syncWithDriveTransport(mockCloud.transport);
    } catch (_) {
      blocked = true;
    }
    assert(blocked, 'Un file Drive corrotto doveva bloccare la sincronizzazione');

    const projsStillSafe = await plannerService.getProjects({ status: 'all' });
    assert(projsStillSafe.length === 1, 'I dati locali sono stati alterati nonostante errore remoto');
  });

  await deleteTestDB();
  renderReport();
}

function renderReport() {
  const summaryEl = document.getElementById('test-summary');
  const listEl = document.getElementById('test-results');
  const passedCount = results.filter((r) => r.passed).length;
  const allPassed = passedCount === results.length;

  summaryEl.style.color = allPassed ? 'var(--accent-secondary)' : 'var(--danger)';
  summaryEl.textContent = allPassed
    ? `✓ Tutti i ${results.length} test di Sincronizzazione Google Drive sono stati superati!`
    : `✕ Superati ${passedCount} test su ${results.length}.`;

  listEl.innerHTML = results
    .map(
      (r) => `
      <div class="test-row ${r.passed ? 'test-pass' : 'test-fail'}">
        <div>
          <strong>${r.passed ? '✓' : '✕'} ${escapeHTML(r.name)}</strong>
          ${r.error ? `<div style="color:var(--danger);font-size:0.84rem;margin-top:4px;">${escapeHTML(r.error)}</div>` : ''}
        </div>
        <span style="color:var(--text-muted);font-size:0.82rem;">${r.ms} ms</span>
      </div>
    `
    )
    .join('');
}

executeSuite();

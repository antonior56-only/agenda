import {
  buildBackupObject,
  restoreBackupObject,
  validateBackupObject
} from '../js/core/backup.js';
import {
  closeDatabase,
  getAllRecords,
  openDatabase
} from '../js/core/db.js';
import {
  buildDashboardBriefingText,
  buildEventSpeechText,
  buildNoteSpeechText,
  buildTaskSpeechText,
  insertDictatedText,
  normalizeItalianDictationCommands,
  splitTextIntoSpeechChunks
} from '../js/core/speech.js';
import {
  addDays,
  addMonths,
  computeEndTime,
  escapeHTML,
  getStartOfWeek
} from '../js/core/utils.js';
import { plannerService } from '../js/services/plannerService.js';

const TEST_DB_NAME = 'MyDigitalPlannerDB_Phase2Test';
const results = [];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Asserzione fallita');
  }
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

async function executeSuite() {
  await deleteTestDB();
  await openDatabase(TEST_DB_NAME);

  await runTest('1. Utilità calendario italiano, fine mese e protezione XSS', async () => {
    assert(addMonths('2026-01-31', 1) === '2026-02-28', 'Gestione fine febbraio errata');
    assert(getStartOfWeek('2026-12-17') === '2026-12-14', 'Lunedì inizio settimana errato');
    assert(addDays('2026-12-31', 1) === '2027-01-01', 'Cambio anno errato');
    assert(computeEndTime('09:30', 90) === '11:00', 'Calcolo ora fine errato');
    const escaped = escapeHTML('<script>alert("xss")</script>');
    assert(!escaped.includes('<script>'), 'Sanitizzazione HTML fallita');
  });

  await runTest('2. Seeding automatico categorie calde e metadati Sync-Ready', async () => {
    const cats = await plannerService.getCategories();
    assert(cats.length === 5, `Attese 5 categorie predefinite, trovate ${cats.length}`);
    assert(cats.every((c) => c.id && c.createdAt && c.updatedAt && c.deletedAt === null), 'Metadati sync mancanti');
  });

  let createdEventId = null;
  await runTest('3. Agenda: creazione, validazione, completamento e filtro date', async () => {
    let rejected = false;
    try {
      await plannerService.saveEvent({ title: '   ', date: '2026-12-17' });
    } catch (_) {
      rejected = true;
    }
    assert(rejected, 'Un appuntamento senza titolo doveva essere rifiutato');

    const ev = await plannerService.saveEvent({
      title: 'Controllo oculistico',
      date: '2026-12-17',
      startTime: '10:30',
      durationMin: 45,
      location: 'Centro Medico',
      categoryId: 'cat-health'
    });
    createdEventId = ev.id;
    assert(Boolean(ev.id), 'UUID evento non generato');

    const toggled = await plannerService.toggleEventCompleted(ev.id);
    assert(toggled.isCompleted === true, 'Stato completamento evento non aggiornato');

    const inRange = await plannerService.getEvents({
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    assert(inRange.length === 1 && inRange[0].id === ev.id, 'Filtro mensile eventi fallito');
  });

  await runTest('4. To-Do List: priorità, sincronizzazione progresso 100% e soft-delete', async () => {
    const low = await plannerService.saveTask({
      title: 'Riordinare libreria',
      horizon: 'weekly',
      priority: 'low',
      dueDate: '2026-12-20'
    });
    const high = await plannerService.saveTask({
      title: 'Pagare bolletta',
      horizon: 'daily',
      priority: 'high',
      dueDate: '2026-12-17'
    });

    const ordered = await plannerService.getTasks({ status: 'pending' });
    assert(ordered[0].id === high.id, 'Ordinamento per priorità alta non rispettato');

    const updated = await plannerService.saveTask({ ...low, progressPct: 100 });
    assert(updated.status === 'done', 'Progresso al 100% deve impostare stato done');

    await plannerService.deleteTask(low.id);
    const activeTasks = await plannerService.getTasks({ status: 'all' });
    const rawTasks = await getAllRecords('tasks', { includeDeleted: true });
    assert(activeTasks.length === 1, 'Il task eliminato non deve comparire tra gli attivi');
    assert(rawTasks.length === 2 && Boolean(rawTasks.find((t) => t.id === low.id)?.deletedAt), 'Soft-delete non conservato');
  });

  await runTest('5. Note: creazione, evidenza (pin) e collegamento appuntamento', async () => {
    const n1 = await plannerService.saveNote({
      title: 'Domande per il medico',
      content: 'Portare esami precedenti',
      linkedEventId: createdEventId,
      pinned: false
    });
    await plannerService.toggleNotePinned(n1.id);

    const linked = await plannerService.getNotes({ linkedEventId: createdEventId });
    assert(linked.length === 1 && linked[0].pinned === true, 'Associazione nota-appuntamento o pin falliti');
  });

  await runTest('6. Snapshot Dashboard: conteggi e calendario marcato', async () => {
    const snap = await plannerService.getDashboardSnapshot('2026-12-17');
    assert(snap.todayEvents.length === 1, 'Conteggio eventi oggi errato');
    assert(snap.totalPendingTasks === 1, 'Conteggio attività pendenti errato');
    assert(snap.overdueOrTodayCount === 1, 'Conteggio scadenze odierne errato');
    assert(snap.markedDates.has('2026-12-17'), 'Data non evidenziata sul mini calendario');
  });

  await runTest('7. Backup & Ripristino JSON: validazione errori, replace atomico e merge', async () => {
    const badCheck = validateBackupObject('{"appName":"AltraApp"}');
    assert(badCheck.valid === false, 'Un JSON estraneo doveva essere rifiutato');

    const backup = await buildBackupObject();
    const goodCheck = validateBackupObject(JSON.stringify(backup));
    assert(goodCheck.valid === true && goodCheck.summary.events === 1, 'Backup valido non riconosciuto');

    // Cancella l'evento e aggiungi una nuova nota, poi ripristina con 'replace'
    await plannerService.deleteEvent(createdEventId);
    assert((await plannerService.getEvents()).length === 0, 'Evento doveva risultare eliminato prima del restore');

    await restoreBackupObject(backup, 'replace');
    const restoredEvents = await plannerService.getEvents();
    assert(restoredEvents.length === 1 && restoredEvents[0].id === createdEventId, 'Ripristino integrale fallito');

    // Test merge Last-Write-Wins con un record più recente
    const newerBackup = structuredClone(backup);
    newerBackup.data.events[0].title = 'Controllo oculistico (Aggiornato)';
    newerBackup.data.events[0].updatedAt = '2099-01-01T00:00:00.000Z';
    await restoreBackupObject(newerBackup, 'merge');

    const mergedEv = await plannerService.getEventById(createdEventId);
    assert(mergedEv.title === 'Controllo oculistico (Aggiornato)', 'Merge basato su updatedAt fallito');
  });

  await runTest('8. Voce (TTS): divisione testi lunghi anti-interruzione senza perdita di parole', async () => {
    const longParagraph = Array.from(
      { length: 30 },
      (_, i) => `Frase numero ${i + 1} di un lungo appunto personale.`
    ).join(' ');
    const chunks = splitTextIntoSpeechChunks(longParagraph, 180);
    assert(chunks.length >= 6, 'Il testo lungo non è stato suddiviso in frasi');
    assert(chunks.every((c) => c.length <= 180), 'Un blocco supera la lunghezza massima sicura');
    assert(chunks.join(' ').includes('Frase numero 30'), 'Persa la parte finale del testo lungo');

    const unpunctuated = 'parola '.repeat(80).trim();
    const wordChunks = splitTextIntoSpeechChunks(unpunctuated, 120);
    assert(wordChunks.every((c) => c.length <= 120), 'Divisione su confini di parola fallita');
  });

  await runTest('9. Voce (Dettatura): comandi punteggiatura italiana e inserimento al cursore', async () => {
    const norm = normalizeItalianDictationCommands('ricordati la spesa virgola il pane punto a capo latte punto interrogativo');
    assert(norm === 'ricordati la spesa, il pane.\nlatte?', `Normalizzazione errata: ${norm}`);

    // Inserimento in mezzo a testo già scritto senza cancellare nulla
    const existing = 'Appunto iniziale. Fine.';
    const cursorAt = 'Appunto iniziale.'.length;
    const res = insertDictatedText(existing, cursorAt, cursorAt, 'aggiunta vocale punto');
    assert(
      res.value === 'Appunto iniziale. Aggiunta vocale. Fine.',
      `Inserimento al cursore errato: "${res.value}"`
    );
  });

  await runTest('10. Voce (TTS): generazione testi parlati per Note, Agenda, To-Do e Dashboard', async () => {
    const snap = await plannerService.getDashboardSnapshot('2026-12-17');
    const briefing = buildDashboardBriefingText(snap);
    assert(briefing.includes('Controllo oculistico'), 'Briefing Dashboard privo di appuntamenti odierni');
    assert(briefing.includes('Pagare bolletta'), 'Briefing Dashboard privo di attività');

    const noteSpeech = buildNoteSpeechText(
      { title: 'Lista idee', content: 'Provare la sintesi vocale' },
      'Studio e Idee',
      'Controllo oculistico'
    );
    assert(
      noteSpeech.includes('Lista idee') &&
        noteSpeech.includes('Controllo oculistico') &&
        noteSpeech.includes('Provare la sintesi vocale'),
      'Testo parlato nota incompleto'
    );

    const evSpeech = buildEventSpeechText(snap.todayEvents[0], 'Benessere');
    const tkSpeech = buildTaskSpeechText(snap.pendingTasks[0], 'Personale');
    assert(evSpeech.includes('Centro Medico'), 'Luogo mancante nel testo parlato evento');
    assert(tkSpeech.includes('priorità alta'), 'Priorità mancante nel testo parlato attività');
  });

  await deleteTestDB();
  renderReport();
}

function renderReport() {
  const summaryEl = document.getElementById('test-summary');
  const listEl = document.getElementById('test-results');
  const passedCount = results.filter((r) => r.passed).length;
  const allPassed = passedCount === results.length;

  window.__MDP_TEST_REPORT__ = {
    total: results.length,
    passed: passedCount,
    failed: results.length - passedCount,
    allPassed,
    results
  };

  summaryEl.style.color = allPassed ? 'var(--accent-secondary)' : 'var(--danger)';
  summaryEl.textContent = allPassed
    ? `✓ Tutti i ${results.length} test della Fase 2 sono stati superati con successo!`
    : `✕ Superati ${passedCount} test su ${results.length}. Verificare gli errori sottostanti.`;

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

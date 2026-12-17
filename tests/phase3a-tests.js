import {
  buildBackupObject,
  restoreBackupObject,
  validateBackupObject
} from '../js/core/backup.js';
import { closeDatabase, openDatabase } from '../js/core/db.js';
import {
  buildICSForEvent,
  evaluateDueEventReminders
} from '../js/core/notifications.js';
import {
  buildDiarySpeechText,
  buildHabitsSummarySpeechText,
  buildProjectSpeechText
} from '../js/core/speech.js';
import { escapeHTML } from '../js/core/utils.js';
import { plannerService } from '../js/services/plannerService.js';

const TEST_DB_NAME = 'MyDigitalPlannerDB_Phase3ATest';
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

async function executeSuite() {
  await deleteTestDB();
  await openDatabase(TEST_DB_NAME);

  await runTest('1. Schema DB v2: seeding automatico di 5 categorie e 5 abitudini base', async () => {
    const [cats, habits] = await Promise.all([
      plannerService.getCategories(),
      plannerService.getHabits()
    ]);
    assert(cats.length === 5, `Attese 5 categorie, trovate ${cats.length}`);
    assert(habits.length === 5, `Attese 5 abitudini predefinite, trovate ${habits.length}`);
  });

  await runTest('2. Eventi ricorrenti: espansione nel calendario e completamento singola data', async () => {
    const series = await plannerService.saveEvent({
      title: 'Corso mattutino',
      date: '2026-12-01',
      startTime: '08:30',
      recurrence: 'weekly',
      recurrenceUntil: '2026-12-22',
      reminderMin: 30
    });

    const decOccurrences = await plannerService.getEvents({
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    assert(
      decOccurrences.length === 4,
      `Attese 4 occorrenze settimanali entro il 22/12, trovate ${decOccurrences.length}`
    );

    // Completa solo l'occorrenza dell'8 dicembre
    await plannerService.toggleEventCompleted(series.id, '2026-12-08');
    const updatedOccs = await plannerService.getEvents({
      startDate: '2026-12-01',
      endDate: '2026-12-31'
    });
    const occ08 = updatedOccs.find((o) => o.date === '2026-12-08');
    const occ15 = updatedOccs.find((o) => o.date === '2026-12-15');
    assert(occ08?.isCompleted === true, 'Occorrenza 08/12 doveva essere completata');
    assert(occ15?.isCompleted === false, 'Occorrenza 15/12 non doveva essere completata');
  });

  await runTest('3. To-Do ricorrenti: generazione automatica prossima scadenza al completamento', async () => {
    const recTask = await plannerService.saveTask({
      title: 'Revisione settimanale',
      horizon: 'weekly',
      dueDate: '2026-12-17',
      recurrence: 'weekly'
    });

    await plannerService.toggleTaskDone(recTask.id);
    const pending = await plannerService.getTasks({ status: 'pending' });
    assert(pending.length === 1, 'Doveva essere generata 1 nuova occorrenza pendente');
    assert(
      pending[0].dueDate === '2026-12-24',
      `Prossima scadenza attesa 2026-12-24, trovata ${pending[0].dueDate}`
    );
  });

  await runTest('4. Obiettivi e Progetti: avanzamento automatico dai task, note e storico', async () => {
    const proj = await plannerService.saveProject({
      title: 'Imparare lo spagnolo',
      deadline: '2027-03-31',
      newHistoryNote: 'Iscritto al corso base'
    });

    const t1 = await plannerService.saveTask({
      title: 'Lezione 1',
      projectId: proj.id
    });
    await plannerService.saveTask({
      title: 'Lezione 2',
      projectId: proj.id
    });
    await plannerService.saveNote({
      title: 'Vocabolario base',
      content: 'Hola, gracias, por favor',
      linkedProjectId: proj.id
    });

    await plannerService.toggleTaskDone(t1.id);
    const loaded = await plannerService.getProjectById(proj.id);
    assert(loaded.totalTasks === 2 && loaded.completedTasks === 1, 'Conteggio task progetto errato');
    assert(loaded.computedProgress === 50, `Atteso 50%, calcolato ${loaded.computedProgress}%`);
    assert(loaded.linkedNotes.length === 1, 'Nota collegata al progetto non rilevata');
    assert(loaded.history.length === 1, 'Storico iniziale progetto mancante');

    const speech = buildProjectSpeechText(loaded, 'Studio e Idee');
    assert(speech.includes('50 percento'), 'Testo parlato progetto errato');
  });

  await runTest('5. Abitudini e Benessere: tracciamento giornaliero, custom habit e statistiche 7/30 gg', async () => {
    const custom = await plannerService.saveHabit({
      name: 'Meditazione',
      icon: '🧘',
      unit: 'min',
      dailyTarget: 15,
      step: 5,
      color: '#6E8B74'
    });

    await plannerService.adjustHabitValue(custom.id, '2026-12-16', 15);
    await plannerService.adjustHabitValue(custom.id, '2026-12-17', 10);
    await plannerService.adjustHabitValue(custom.id, '2026-12-17', 5);

    const stats = await plannerService.getHabitsAnalytics('2026-12-17');
    const med = stats.items.find((i) => i.id === custom.id);
    assert(med.todayValue === 15 && med.isCompletedToday === true, 'Valore abitudine oggi errato');
    assert(med.weekMetCount === 2, `Attesi 2 giorni a target nella settimana, trovati ${med.weekMetCount}`);

    const speech = buildHabitsSummarySpeechText('2026-12-17', stats.items);
    assert(speech.includes('Meditazione: 15 su 15 min'), 'Sintesi vocale abitudini errata');
  });

  await runTest('6. Diario Giornaliero: separazione dalle note libere, stato d’animo e sintesi vocale', async () => {
    const diary = await plannerService.saveDiaryEntry({
      date: '2026-12-17',
      mood: 'grato',
      title: 'Giornata produttiva',
      content: 'Completata la pianificazione della settimana.'
    });
    assert(diary.moodLabel.includes('Grato'), 'Umore diario non salvato');

    const freeNotes = await plannerService.getNotes({ type: 'note' });
    assert(
      !freeNotes.some((n) => n.id === diary.id),
      'Le pagine di diario non devono mescolarsi agli appunti liberi'
    );

    const foundByDate = await plannerService.getDiaryEntryByDate('2026-12-17');
    assert(foundByDate?.id === diary.id, 'Recupero pagina diario per data fallito');

    const speech = buildDiarySpeechText(foundByDate);
    assert(speech.includes('Giornata produttiva') && speech.includes('Grato'), 'Testo parlato diario incompleto');
  });

  await runTest('7. Promemoria locali ed esportazione file sveglia (.ics)', async () => {
    const ev = {
      id: 'ev-ics-1',
      title: 'Dentista',
      date: '2026-12-17',
      startTime: '15:00',
      durationMin: 45,
      location: 'Via Roma 10',
      reminderMin: 30
    };

    const ics = buildICSForEvent(ev);
    assert(ics.includes('BEGIN:VCALENDAR') && ics.includes('TRIGGER:-PT30M'), 'Formato .ics o VALARM non valido');

    const simulatedNow = new Date(2026, 11, 17, 14, 40, 0); // 20 min prima delle 15:00
    const due = evaluateDueEventReminders([ev], simulatedNow);
    assert(due.length === 1 && due[0].minutesLeft === 20, 'Rilevamento promemoria imminente fallito');
  });

  await runTest('8. Backup v2 e retrocompatibilità con backup v1', async () => {
    const v1Mock = {
      appName: 'My Digital Planner',
      schemaVersion: 1,
      exportedAt: '2026-12-17T08:00:00.000Z',
      data: { categories: [], events: [], tasks: [], notes: [] }
    };
    assert(validateBackupObject(v1Mock).valid === true, 'Un backup v1 deve restare valido in v2');

    const fullBackupV2 = await buildBackupObject();
    assert(fullBackupV2.schemaVersion >= 2, 'Versione schema backup attesa >= 2');
    assert(Array.isArray(fullBackupV2.data.projects) && fullBackupV2.data.projects.length === 1, 'Progetti mancanti nel backup v2');

    await restoreBackupObject(fullBackupV2, 'replace');
    const projsAfter = await plannerService.getProjects({ status: 'all' });
    assert(projsAfter.length === 1 && projsAfter[0].title === 'Imparare lo spagnolo', 'Ripristino progetti v2 fallito');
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
    ? `✓ Tutti gli ${results.length} test della Fase 3A sono stati superati con successo!`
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

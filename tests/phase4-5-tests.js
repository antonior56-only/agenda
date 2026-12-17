import { confirmModal } from '../js/components/modal.js';
import { restoreBackupObject } from '../js/core/backup.js';
import { closeDatabase, openDatabase } from '../js/core/db.js';
import { buildICSForEvent } from '../js/core/notifications.js';
import { expandEventsForRange } from '../js/core/recurrence.js';
import { escapeHTML } from '../js/core/utils.js';
import { plannerService } from '../js/services/plannerService.js';
import { renderAgendaView } from '../js/views/agendaView.js';
import { renderArchiveView } from '../js/views/archiveView.js';
import { renderDashboardView } from '../js/views/dashboardView.js';
import { renderFinanceView } from '../js/views/financeView.js';
import { renderHabitsView } from '../js/views/habitsView.js';
import { renderNotesView } from '../js/views/notesView.js';
import { renderProjectsView } from '../js/views/projectsView.js';
import { renderSettingsView } from '../js/views/settingsView.js';
import { renderTodoView } from '../js/views/todoView.js';
import { renderTripsView } from '../js/views/tripsView.js';

const TEST_DB_NAME = 'MyDigitalPlannerDB_Phase45Test';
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

function loadImageDimensions(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error(`Impossibile caricare immagine ${src}`));
    img.src = src;
  });
}

async function executeSuite() {
  await deleteTestDB();
  await openDatabase(TEST_DB_NAME);

  await runTest('1. PWA Manifest & Icone PNG (192x192 e 512x512) per Android Galaxy A55 e Windows', async () => {
    const res = await fetch('../manifest.webmanifest', { cache: 'no-cache' });
    assert(res.ok, 'manifest.webmanifest non raggiungibile');
    const manifest = await res.json();
    assert(manifest.display === 'standalone', 'display deve essere standalone');
    assert(manifest.lang === 'it-IT', 'Lingua manifest attesa it-IT');

    const has192 = manifest.icons.some((i) => i.sizes === '192x192' && i.type === 'image/png');
    const has512 = manifest.icons.some((i) => i.sizes === '512x512' && i.type === 'image/png');
    assert(has192 && has512, 'Icone PNG 192x192 o 512x512 mancanti nel manifest');

    const dim192 = await loadImageDimensions('../assets/icons/icon-192.png');
    const dim512 = await loadImageDimensions('../assets/icons/icon-512.png');
    assert(dim192.w === 192 && dim192.h === 192, `Dimensioni icon-192 errate: ${dim192.w}x${dim192.h}`);
    assert(dim512.w === 512 && dim512.h === 512, `Dimensioni icon-512 errate: ${dim512.w}x${dim512.h}`);
  });

  await runTest('2. Verifica integrità App Shell Offline (sw.js e risorse statiche)', async () => {
    const swRes = await fetch('../sw.js', { cache: 'no-cache' });
    assert(swRes.ok, 'sw.js non raggiungibile');
    const swText = await swRes.text();
    assert(
      swText.includes('icon-192.png') &&
        swText.includes('icon-512.png') &&
        swText.includes('globalSearch.js') &&
        swText.includes('financeView.js') &&
        swText.includes('tripsView.js') &&
        swText.includes('archiveView.js'),
      'Elenco file offline in sw.js incompleto'
    );
  });

  await runTest('3. Ricerca Globale trasversale su tutti gli 8 domini del Planner', async () => {
    const keyword = ' Bologna2027 ';
    await plannerService.saveEvent({ title: `Convegno ${keyword}`, date: '2026-12-20' });
    await plannerService.saveTask({ title: `Preparare slide ${keyword}` });
    await plannerService.saveProject({ title: `Trasferta ${keyword}` });
    await plannerService.saveNote({ title: `Contatti ${keyword}`, content: 'Referenti evento' });
    await plannerService.saveDiaryEntry({ date: '2026-12-17', content: `Organizzata partenza ${keyword}` });
    await plannerService.saveTransaction({ type: 'expense', amountEuros: '45,00', date: '2026-12-17', description: `Biglietto ${keyword}` });
    await plannerService.saveTrip({ title: `Viaggio ${keyword}`, startDate: '2026-12-20', endDate: '2026-12-22' });
    await plannerService.saveDocument({ title: `Pass ingresso ${keyword}` });

    const hits = await plannerService.globalSearch('bologna2027');
    const kinds = new Set(hits.map((h) => h.kind));
    for (const expectedKind of ['event', 'task', 'project', 'note', 'diary', 'transaction', 'trip', 'document']) {
      assert(kinds.has(expectedKind), `Dominio "${expectedKind}" non trovato dalla Ricerca Globale`);
    }
  });

  await runTest('4. Dashboard personalizzabile: attivazione/disattivazione selettiva riquadri', async () => {
    const prevRaw = localStorage.getItem('mdp_dashboard_widgets');
    try {
      plannerService.saveDashboardWidgetPrefs({ finance: false, habits: false, agenda: true });
      const stage = document.createElement('div');
      const cleanup = await renderDashboardView(stage);
      if (typeof cleanup === 'function') cleanup();

      const finCard = stage.querySelector('[data-dash-widget="finance"]');
      const habCard = stage.querySelector('[data-dash-widget="habits"]');
      const agCard = stage.querySelector('[data-dash-widget="agenda"]');
      assert(finCard?.style.display === 'none', 'Il widget Finanze disattivato doveva essere nascosto');
      assert(habCard?.style.display === 'none', 'Il widget Abitudini disattivato doveva essere nascosto');
      assert(agCard?.style.display !== 'none', 'Il widget Agenda attivo doveva essere visibile');
    } finally {
      if (prevRaw === null) localStorage.removeItem('mdp_dashboard_widgets');
      else localStorage.setItem('mdp_dashboard_widgets', prevRaw);
    }
  });

  await runTest('5. Resilienza errori: input non validi respinti senza perdita di dati esistenti', async () => {
    const beforeCount = (await plannerService.getEvents()).length;

    const badCalls = [
      () => plannerService.saveEvent({ title: '', date: 'data-errata' }),
      () => plannerService.saveTask({ title: '' }),
      () => plannerService.saveProject({ title: '   ' }),
      () => plannerService.saveTransaction({ type: 'expense', amountEuros: '-10', date: '2026-12-17' }),
      () => plannerService.importTransactionsFromCSV('intestazione_sbagliata\n1;2;3'),
      () => restoreBackupObject('{json_corrotto', 'replace')
    ];

    for (const fn of badCalls) {
      let failedAsExpected = false;
      try {
        await fn();
      } catch (_) {
        failedAsExpected = true;
      }
      assert(failedAsExpected, 'Un input invalido non è stato intercettato');
    }

    const afterCount = (await plannerService.getEvents()).length;
    assert(afterCount === beforeCount && afterCount >= 1, 'I dati esistenti sono stati alterati dopo errori');
  });

  await runTest('6. Collaudo finale end-to-end: rendering completo di tutte le 10 schermate senza errori', async () => {
    const stage = document.createElement('div');
    const allViews = [
      renderDashboardView,
      renderAgendaView,
      renderTodoView,
      renderProjectsView,
      renderHabitsView,
      renderFinanceView,
      renderNotesView,
      renderTripsView,
      renderArchiveView,
      renderSettingsView
    ];

    for (const renderFn of allViews) {
      const cleanup = await renderFn(stage);
      assert(stage.innerHTML.trim().length > 100, `Rendering vuoto per ${renderFn.name}`);
      if (typeof cleanup === 'function') cleanup();
    }
  });

  await runTest('7. Verifica casi limite audit: ricorrenze 31 del mese, .ics oltre mezzanotte, confirmModal ESC e Archivio doppio link', async () => {
    // A) Ricorrenza mensile dal 31 gennaio: febbraio 28, marzo deve tornare 31!
    const monthly31 = expandEventsForRange(
      [{ id: 'ev-31', title: 'Scadenza fine mese', date: '2026-01-31', recurrence: 'monthly' }],
      '2026-01-01',
      '2026-05-31'
    );
    const dates31 = monthly31.map((x) => x.date);
    assert(
      dates31.join(',') === '2026-01-31,2026-02-28,2026-03-31,2026-04-30,2026-05-31',
      `Deriva ricorrenza fine mese rilevata: ${dates31.join(',')}`
    );

    // B) Ricorrenza giornaliera creata oltre 3 anni prima (> 1000 giorni)
    const oldDaily = expandEventsForRange(
      [{ id: 'ev-old', title: 'Routine', date: '2023-01-01', recurrence: 'daily' }],
      '2026-12-17',
      '2026-12-19'
    );
    assert(oldDaily.length === 3 && oldDaily[0].date === '2026-12-17', 'Espansione ricorrenza giornaliera storica fallita');

    // C) .ics a cavallo della mezzanotte (23:30 + 60 min -> giorno successivo 00:30)
    const nightIcs = buildICSForEvent({
      id: 'ev-night',
      title: 'Volo notturno',
      date: '2026-12-17',
      startTime: '23:30',
      durationMin: 60
    });
    assert(
      nightIcs.includes('DTSTART:20261217T233000') && nightIcs.includes('DTEND:20261218T003000'),
      `DTEND oltre mezzanotte errato nel file .ics: ${nightIcs}`
    );

    // D) confirmModal chiuso con tasto Escape deve risolvere a false
    let modalRoot = document.getElementById('modal-root');
    let createdTempRoot = false;
    if (!modalRoot) {
      modalRoot = document.createElement('div');
      modalRoot.id = 'modal-root';
      modalRoot.className = 'modal-root';
      document.body.appendChild(modalRoot);
      createdTempRoot = true;
    }
    const confirmPromise = confirmModal({ title: 'Test ESC', message: 'Chiudi con ESC' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const confirmResult = await confirmPromise;
    assert(confirmResult === false, 'confirmModal chiuso con Escape deve restituire false');
    if (createdTempRoot) modalRoot.remove();

    // E) Documento in Archivio con sia file locale sia link esterno
    await plannerService.saveDocument({
      title: 'Polizza con allegato e portale',
      externalUrl: 'https://example.com/polizza',
      newAttachment: {
        fileName: 'polizza.txt',
        mimeType: 'text/plain',
        sizeBytes: 12,
        dataUrl: 'data:text/plain;base64,UG9saXp6YTIwMjY='
      }
    });
    const archStage = document.createElement('div');
    await renderArchiveView(archStage);
    assert(
      archStage.innerHTML.includes('Scarica / Apri') && archStage.innerHTML.includes('Apri link'),
      'Entrambi i pulsanti (allegato e link esterno) devono essere visibili in Archivio'
    );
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
    ? `✓ Tutti i ${results.length} test del Collaudo Finale (Fasi 4 e 5) sono stati superati!`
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

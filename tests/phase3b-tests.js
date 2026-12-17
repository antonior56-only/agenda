import {
  buildBackupObject,
  restoreBackupObject,
  validateBackupObject
} from '../js/core/backup.js';
import {
  eurosToCents,
  parseTransactionsCSV,
  transactionsToCSV
} from '../js/core/csv.js';
import { closeDatabase, openDatabase } from '../js/core/db.js';
import {
  buildDocumentSpeechText,
  buildFinanceSummarySpeechText,
  buildTripSpeechText
} from '../js/core/speech.js';
import { escapeHTML } from '../js/core/utils.js';
import { MAX_ATTACHMENT_BYTES, plannerService } from '../js/services/plannerService.js';
import { renderArchiveView } from '../js/views/archiveView.js';
import { renderDashboardView } from '../js/views/dashboardView.js';
import { renderFinanceView } from '../js/views/financeView.js';
import { renderTripsView } from '../js/views/tripsView.js';

const TEST_DB_NAME = 'MyDigitalPlannerDB_Phase3BTest';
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

  await runTest('1. Precisione aritmetica in centesimi interi (formati IT e standard)', async () => {
    assert(eurosToCents('1.250,50') === 125050, 'Parsing migliaia IT fallito');
    assert(eurosToCents('19,99') === 1999, 'Parsing virgola decimale fallito');
    assert(eurosToCents('19.99') === 1999, 'Parsing punto decimale fallito');
    assert(eurosToCents(0.1) + eurosToCents(0.2) === 30, 'Precisione centesimi 0.1+0.2 fallita');
  });

  let createdTripId = null;
  await runTest('2. Finanze Personali: entrate, spese ricorrenti, confronto mesi e bilancio annuo', async () => {
    // Spesa ricorrente mensile a partire da novembre 2026 (400,00 €)
    await plannerService.saveTransaction({
      type: 'expense',
      amountEuros: '400,00',
      date: '2026-11-05',
      categoryId: 'cat-home',
      description: 'Affitto studio',
      recurrence: 'monthly'
    });

    // Entrata dicembre 2026 (1.800,00 €) + spesa dicembre (100,00 €)
    await plannerService.saveTransaction({
      type: 'income',
      amountEuros: '1.800,00',
      date: '2026-12-10',
      categoryId: 'cat-work',
      description: 'Stipendio'
    });
    await plannerService.saveTransaction({
      type: 'expense',
      amountEuros: '100,00',
      date: '2026-12-15',
      categoryId: 'cat-personal',
      description: 'Regali'
    });

    const dec = await plannerService.getFinanceAnalytics('2026-12-01');
    assert(dec.monthIncomeCents === 180000, `Entrate dic attese 180000, trovate ${dec.monthIncomeCents}`);
    // Dicembre include 400€ ricorrenti + 100€ regali = 500€
    assert(dec.monthExpenseCents === 50000, `Uscite dic attese 50000, trovate ${dec.monthExpenseCents}`);
    assert(dec.monthNetCents === 130000, 'Bilancio netto dicembre errato');
    assert(dec.prevMonthExpenseCents === 40000, 'Uscite novembre (mese prec.) errate');
    assert(dec.expenseDeltaPct === 25, `Delta % atteso +25%, trovato ${dec.expenseDeltaPct}`);
    // Anno 2026: entrate 1800€, uscite 400€ (nov) + 500€ (dic) = 900€ -> netto 900€
    assert(dec.yearNetCents === 90000, `Bilancio annuo atteso 90000, trovato ${dec.yearNetCents}`);
  });

  await runTest('3. Finanze CSV: esportazione compatibile Excel e re-importazione multi-formato', async () => {
    const catsMap = await plannerService.getCategoriesMap();
    const dec = await plannerService.getFinanceAnalytics('2026-12-01');
    const csvOut = transactionsToCSV(dec.monthTransactions, catsMap);
    assert(csvOut.includes('Data;Tipo;ImportoEUR'), 'Header CSV mancante');
    assert(csvOut.includes('1800,00'), 'Importo formattato IT mancante nel CSV');

    const sampleImport = [
      'Data;Tipo;ImportoEUR;Categoria;Descrizione',
      '18/12/2026;Uscita;35,40;Benessere;Farmacia',
      '2026-12-19;Entrata;120,00;Lavoro;Rimborso'
    ].join('\n');

    const parsed = parseTransactionsCSV(sampleImport);
    assert(parsed.rows.length === 2 && parsed.errors.length === 0, 'Parsing CSV con data IT fallito');

    const res = await plannerService.importTransactionsFromCSV(sampleImport);
    assert(res.importedCount === 2, 'Importazione batch CSV in IndexedDB fallita');
  });

  await runTest('4. Viaggi: validazione date e collegamento diretto budget-spese', async () => {
    let invalidDatesRejected = false;
    try {
      await plannerService.saveTrip({
        title: 'Viaggio errato',
        startDate: '2027-05-10',
        endDate: '2027-05-02'
      });
    } catch (_) {
      invalidDatesRejected = true;
    }
    assert(invalidDatesRejected, 'Data ritorno antecedente alla partenza doveva essere bloccata');

    const trip = await plannerService.saveTrip({
      title: 'Tour Toscana',
      destination: 'Firenze e Siena',
      startDate: '2027-04-10',
      endDate: '2027-04-14',
      budgetEuros: '500,00',
      bookingsText: 'Hotel Duomo PNR 9988',
      itineraryText: 'Giorno 1: Uffizi'
    });
    createdTripId = trip.id;

    await plannerService.saveTransaction({
      type: 'expense',
      amountEuros: '150,00',
      date: '2026-12-17',
      description: 'Acconto hotel Firenze',
      tripId: trip.id
    });

    const enriched = await plannerService.getTripById(trip.id);
    assert(enriched.spentCents === 15000, 'Spesa collegata al viaggio non sommata');
    assert(enriched.remainingCents === 35000 && enriched.budgetPct === 30, 'Calcolo residuo budget viaggio errato');
  });

  await runTest('5. Archivio Documenti: allegato locale in store blobs separato, limite 5 MB e ricerca', async () => {
    let oversizedRejected = false;
    try {
      await plannerService.saveDocument({
        title: 'File enorme',
        newAttachment: {
          fileName: 'big.pdf',
          mimeType: 'application/pdf',
          sizeBytes: MAX_ATTACHMENT_BYTES + 1024,
          dataUrl: 'data:application/pdf;base64,AAAA'
        }
      });
    } catch (_) {
      oversizedRejected = true;
    }
    assert(oversizedRejected, 'Il limite di sicurezza 5 MB doveva bloccare il file');

    const doc = await plannerService.saveDocument({
      title: 'Biglietto treno Firenze',
      categoryId: 'cat-personal',
      tripId: createdTripId,
      tagsText: 'treno, firenze, ricevuta',
      description: 'Carrozza 4 posto 12A',
      newAttachment: {
        fileName: 'biglietto.txt',
        mimeType: 'text/plain',
        sizeBytes: 24,
        dataUrl: 'data:text/plain;base64,QmlnbGlldHRvIEZyZWNjaWFyb3NzYQ=='
      }
    });
    assert(Boolean(doc.blobId), 'blobId non generato');

    const blobRec = await plannerService.getDocumentBlob(doc.blobId);
    assert(blobRec?.fileName === 'biglietto.txt' && blobRec.dataUrl.startsWith('data:text/plain'), 'Contenuto blob non recuperato');

    const searched = await plannerService.getDocuments({ search: 'carrozza 4' });
    assert(searched.length === 1 && searched[0].id === doc.id, 'Ricerca testuale archivio fallita');
  });

  await runTest('6. Voce Fase 3B & Dashboard: briefing finanziario, viaggi e documenti', async () => {
    const dec = await plannerService.getFinanceAnalytics('2026-12-01');
    const finSpeech = buildFinanceSummarySpeechText(dec);
    assert(finSpeech.includes('Entrate del mese') && finSpeech.includes('Bilancio netto'), 'Testo parlato finanze incompleto');

    const trip = await plannerService.getTripById(createdTripId);
    const tripSpeech = buildTripSpeechText(trip);
    assert(tripSpeech.includes('Tour Toscana') && tripSpeech.includes('Firenze e Siena'), 'Testo parlato viaggio incompleto');

    const docs = await plannerService.getDocuments();
    const docSpeech = buildDocumentSpeechText(docs[0], 'Personale');
    assert(docSpeech.includes('Biglietto treno Firenze'), 'Testo parlato documento incompleto');

    const snap = await plannerService.getDashboardSnapshot('2026-12-17');
    assert(Boolean(snap.financeMonth) && snap.financeMonth.incomeCents > 0, 'Widget finanziario assente dallo snapshot Dashboard');
  });

  await runTest('7. Backup completo v3 (inclusi blobs) e retrocompatibilità v1/v2', async () => {
    assert(
      validateBackupObject({
        appName: 'My Digital Planner',
        schemaVersion: 2,
        data: { categories: [], events: [], tasks: [], notes: [], projects: [], habits: [] }
      }).valid === true,
      'Un backup v2 deve restare valido in v3'
    );

    const backupV3 = await buildBackupObject();
    assert(backupV3.schemaVersion === 3, 'Schema backup atteso: 3');
    assert(backupV3.data.trips.length === 1 && backupV3.data.blobs.length === 1, 'Viaggi o Blobs mancanti nel backup v3');

    await restoreBackupObject(backupV3, 'replace');
    const restoredDocs = await plannerService.getDocuments();
    const restoredBlob = await plannerService.getDocumentBlob(restoredDocs[0].blobId);
    assert(restoredBlob?.fileName === 'biglietto.txt', 'Ripristino allegato binario da backup v3 fallito');
  });

  await runTest('8. Rendering DOM completo: Dashboard finanziaria, Finanze SVG/CSV, Viaggi e Archivio', async () => {
    const stage = document.createElement('div');

    const cleanupDash = await renderDashboardView(stage);
    assert(stage.innerHTML.includes('Finanze ·'), 'Widget Finanze mancante nel DOM Dashboard');
    if (typeof cleanupDash === 'function') cleanupDash();

    await renderFinanceView(stage);
    assert(stage.innerHTML.includes('Entrate del mese') && stage.innerHTML.includes('Esporta CSV'), 'KPI o CSV mancanti in Finanze');
    assert(Boolean(stage.querySelector('svg')), 'Grafico SVG 12 mesi mancante in Finanze');

    await renderTripsView(stage);
    assert(stage.innerHTML.includes('Tour Toscana') && stage.innerHTML.includes('Firenze e Siena'), 'Scheda viaggio non renderizzata');

    await renderArchiveView(stage);
    assert(stage.innerHTML.includes('Biglietto treno Firenze') && stage.innerHTML.includes('Scarica / Apri'), 'Scheda documento o pulsante download non renderizzati');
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
    ? `✓ Tutti i ${results.length} test della Fase 3B sono stati superati con successo!`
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

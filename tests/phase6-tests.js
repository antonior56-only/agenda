import { buildBackupObject, restoreBackupObject, validateBackupObject } from '../js/core/backup.js';
import { parseTransactionsCSV, transactionsToCSV } from '../js/core/csv.js';
import { DB_SCHEMA_VERSION, closeDatabase, openDatabase } from '../js/core/db.js';
import { parseNaturalInput } from '../js/core/nlParser.js';
import {
  getEventKindMeta,
  parseShoppingQuickInput,
  plannerService
} from '../js/services/plannerService.js';

const TEST_DB = `MDP_Phase6_Test_${Date.now()}`;
const resultsEl = document.getElementById('test-results');
const summaryEl = document.getElementById('test-summary');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Asserzione fallita');
}

async function test(name, fn) {
  const row = document.createElement('div');
  row.className = 'test-row';
  try {
    await fn();
    passed++;
    row.classList.add('test-pass');
    row.innerHTML = `<span>✅ ${name}</span><strong>OK</strong>`;
  } catch (err) {
    failed++;
    row.classList.add('test-fail');
    row.innerHTML = `<span>❌ ${name}<br><small>${err?.message || err}</small></span><strong>FALLITO</strong>`;
  }
  resultsEl.appendChild(row);
}

async function run() {
  await openDatabase(TEST_DB);

  await test('DB v4 apre correttamente e inizializza categorie spese familiari', async () => {
    assert(DB_SCHEMA_VERSION === 4, `Atteso schema v4, trovato ${DB_SCHEMA_VERSION}`);
    const cats = await plannerService.getCategories();
    const names = new Set(cats.map((c) => c.name));
    assert(names.has('Alimentari'), 'Manca categoria Alimentari');
    assert(names.has('Automobile'), 'Manca categoria Automobile');
    assert(names.has('Utenze'), 'Manca categoria Utenze');
    assert(names.has('Salute'), 'Manca categoria Salute');
  });

  await test('Parser rapido Lista Spesa: multi-prodotto con quantità e unità', async () => {
    const items = parseShoppingQuickInput('Compra latte, pane, pomodori e due confezioni di pasta');
    assert(items.length === 4, `Attesi 4 prodotti, trovati ${items.length}`);
    assert(items[0].name === 'Latte', `Atteso Latte, trovato ${items[0].name}`);
    assert(items[3].name === 'Pasta', `Atteso Pasta, trovato ${items[3].name}`);
    assert(items[3].quantity === '2', `Attesa quantità 2, trovata ${items[3].quantity}`);
    assert(items[3].unit === 'confezioni', `Attesa unità confezioni, trovata ${items[3].unit}`);
  });

  await test('Lista della Spesa: inserimento batch, spunta, archiviazione storico e ripristino', async () => {
    const added = await plannerService.addShoppingItemsBatch('latte, 2 pacchi di caffè', {
      category: 'Alimentari'
    });
    assert(added.length === 2, 'Batch deve creare 2 prodotti');
    await plannerService.toggleShoppingItemChecked(added[0].id);
    const hist = await plannerService.archiveCheckedShoppingItems('Spesa test');
    assert(hist.totalCount === 1, 'Archivio storico deve avere 1 prodotto');
    const pendingAfter = await plannerService.getShoppingItems({ checked: false });
    assert(pendingAfter.length === 1, 'Deve restare 1 prodotto attivo');
    const restored = await plannerService.restoreShoppingHistoryToActive(hist.id);
    assert(restored.length === 1, 'Ripristino storico deve riaggiungere 1 prodotto');
  });

  await test('Scadenze, Compleanni e Anniversari: salvataggio, filtro e calcolo anni', async () => {
    const bday = await plannerService.saveEvent({
      title: 'Compleanno Marco',
      date: '2026-05-15',
      eventKind: 'birthday',
      originYear: 1988,
      recurrence: 'yearly',
      reminderMin: 1440
    });
    const km = getEventKindMeta(bday, '2026-05-15');
    assert(km.id === 'birthday' && km.yearsText === '38 anni', `Atteso "38 anni", trovato "${km.yearsText}"`);

    const deadlines = await plannerService.getEvents({ eventKind: 'birthday' });
    assert(deadlines.some((e) => e.id === bday.id), 'Filtro per eventKind non trova il compleanno');
  });

  await test('Finanze familiari: campo Persona, riepilogo giornaliero e round-trip CSV', async () => {
    const cats = await plannerService.getCategories();
    const alim = cats.find((c) => c.name === 'Alimentari') || cats[0];
    await plannerService.saveTransaction({
      type: 'expense',
      amountEuros: '35,50',
      date: '2026-12-28',
      categoryId: alim.id,
      description: 'Supermercato',
      person: 'Giulia'
    });

    const people = await plannerService.getTransactionPeople();
    assert(people.includes('Giulia'), 'Elenco persone non include Giulia');

    const analytics = await plannerService.getFinanceAnalytics('2026-12-01', {
      person: 'Giulia',
      dayYMD: '2026-12-28'
    });
    assert(analytics.dayExpenseCents === 3550, `Atteso 3550 cent, trovato ${analytics.dayExpenseCents}`);

    const catsMap = await plannerService.getCategoriesMap();
    const csv = transactionsToCSV(analytics.monthTransactions, catsMap);
    assert(csv.includes('Persona') && csv.includes('Giulia'), 'CSV deve esportare la colonna Persona');
    const parsed = parseTransactionsCSV(csv);
    assert(parsed.rows.length === 1 && parsed.rows[0].person === 'Giulia', 'Import CSV deve ripristinare Persona');
  });

  await test('Parser NLP italiano: appuntamento, scadenza, spesa, lista spesa, compleanno', async () => {
    const ref = { todayYMD: '2026-12-28' };

    const r1 = parseNaturalInput('Domani alle 10 ho una visita medica', ref);
    assert(r1.intent === 'event' && r1.data.date === '2026-12-29' && r1.data.startTime === '10:00', 'Appuntamento domani alle 10 fallito');

    const r2 = parseNaturalInput("Fra tre giorni scade l'assicurazione", ref);
    assert(r2.intent === 'event' && r2.data.eventKind === 'deadline' && r2.data.date === '2026-12-31', 'Scadenza fra tre giorni fallita');

    const r3 = parseNaturalInput('Ho speso 35 euro al supermercato', ref);
    assert(r3.intent === 'transaction' && r3.data.amountCents === 3500 && r3.data.suggestedCategoryName === 'Alimentari', 'Spesa 35 euro fallita');

    const r4 = parseNaturalInput('Compra latte, pane e due confezioni di pasta', ref);
    assert(r4.intent === 'shopping' && r4.data.items.length === 3, 'Lista spesa NLP fallita');

    const r5 = parseNaturalInput('Compleanno di Marco il 15 maggio 1988', ref);
    assert(r5.intent === 'event' && r5.data.eventKind === 'birthday' && r5.data.originYear === 1988, 'Compleanno NLP fallito');
  });

  await test('Backup JSON v4 include Lista della Spesa e storico', async () => {
    const backup = await buildBackupObject({ silent: true, updateMeta: false });
    const check = validateBackupObject(backup);
    assert(check.valid, `Backup non valido: ${check.errors.join(', ')}`);
    assert(check.summary.shoppingItems >= 1, 'Summary backup deve contare shoppingItems');
    assert(check.summary.shoppingHistory >= 1, 'Summary backup deve contare shoppingHistory');
    await restoreBackupObject(backup, 'replace', { silent: true, updateMeta: false });
  });

  closeDatabase();
  try {
    indexedDB.deleteDatabase(TEST_DB);
  } catch (_) {}

  summaryEl.textContent =
    failed === 0
      ? `✅ Tutti i ${passed} test della Fase 6 superati con successo!`
      : `⚠️ Completati: ${passed} superati, ${failed} falliti.`;
  summaryEl.style.color = failed === 0 ? 'var(--accent-secondary)' : 'var(--danger)';
}

run();

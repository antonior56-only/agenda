import { closeDatabase, openDatabase } from '../js/core/db.js';
import {
  clearGeminiApiKey,
  getGeminiApiKey,
  hasGeminiApiKey,
  saveGeminiApiKey
} from '../js/core/geminiClient.js';
import { parseGoogleKeepJSON, parseSamsungNotesTxt } from '../js/core/notesImport.js';
import { plannerService } from '../js/services/plannerService.js';

const TEST_DB = `MDP_Phase7_Test_${Date.now()}`;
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

  await test('Note Checklist: salvataggio, toggle casella e filtro checklist/tag', async () => {
    const saved = await plannerService.saveNote({
      noteKind: 'checklist',
      title: 'Lista preparativi',
      tags: ['casa', 'vacanza'],
      checklistItems: [
        { id: 'c1', text: 'Chiudere gas', checked: false },
        { id: 'c2', text: 'Prendere chiavi', checked: true }
      ]
    });
    assert(saved.noteKind === 'checklist' && saved.checklistItems.length === 2, 'Checklist non salvata');
    const toggled = await plannerService.toggleNoteChecklistItem(saved.id, 'c1');
    assert(toggled.checklistItems[0].checked === true, 'Toggle casella non aggiornato');

    const byTag = await plannerService.getNotes({ tag: 'vacanza' });
    assert(byTag.some((n) => n.id === saved.id), 'Filtro per tag non trova la nota');
  });

  await test('Scheda Riunione: salvataggio metadati e ricerca nei partecipanti', async () => {
    const meet = await plannerService.saveNote({
      noteKind: 'meeting',
      title: 'Riunione condominio',
      content: 'Discussione lavori facciata',
      meetingMeta: {
        date: '2026-12-28',
        participants: 'Amministratore Rossi, Marco',
        decisions: 'Approvato preventivo B',
        actions: 'Inviare bonifico entro venerdì'
      }
    });
    assert(meet.noteKind === 'meeting', 'Tipo meeting non salvato');
    const hits = await plannerService.getNotes({ filterMode: 'meeting', search: 'Rossi' });
    assert(hits.some((n) => n.id === meet.id), 'Ricerca nei partecipanti riunione fallita');
  });

  await test('Archivio e Cestino 30 giorni: archivia, ripristina, elimina nel cestino, ripristina e purge', async () => {
    const n = await plannerService.saveNote({ title: 'Nota test archivio', content: 'Contenuto di prova' });
    await plannerService.toggleNoteArchived(n.id);
    const active = await plannerService.getNotes();
    assert(!active.some((x) => x.id === n.id), 'Nota archiviata non deve stare nelle attive');
    const archived = await plannerService.getNotes({ archivedOnly: true });
    assert(archived.some((x) => x.id === n.id), 'Nota archiviata deve stare in Archivio');

    await plannerService.deleteNote(n.id);
    const trash1 = await plannerService.getTrashedNotes(30);
    assert(trash1.some((x) => x.id === n.id), 'Nota eliminata deve apparire nel Cestino');

    await plannerService.restoreTrashedNote(n.id);
    const trash2 = await plannerService.getTrashedNotes(30);
    assert(!trash2.some((x) => x.id === n.id), 'Nota ripristinata deve uscire dal Cestino');

    await plannerService.deleteNote(n.id);
    await plannerService.purgeTrashedNote(n.id);
    const trash3 = await plannerService.getTrashedNotes(30);
    assert(!trash3.some((x) => x.id === n.id), 'Nota eliminata definitivamente deve sparire dal Cestino');
  });

  await test('Importazione Google Keep (.json) checklist + deduplicazione', async () => {
    const keepJson = JSON.stringify({
      title: 'Spesa Keep',
      isPinned: true,
      isArchived: false,
      isTrashed: false,
      labels: [{ name: 'Famiglia' }],
      listContent: [
        { text: 'Latte', isChecked: false },
        { text: 'Pane', isChecked: true }
      ]
    });
    const parsed = parseGoogleKeepJSON(keepJson, 'Spesa.json');
    assert(parsed.noteKind === 'checklist' && parsed.checklistItems.length === 2, 'Parsing Keep checklist fallito');
    assert(parsed.tags.includes('Famiglia') && parsed.tags.includes('Google Keep'), 'Tag Keep mancanti');

    const res1 = await plannerService.importNotesFromKeepFiles([{ name: 'Spesa.json', text: keepJson }]);
    assert(res1.imported === 1, 'Prima importazione Keep deve importare 1 nota');
    const res2 = await plannerService.importNotesFromKeepFiles([{ name: 'Spesa.json', text: keepJson }]);
    assert(res2.imported === 0 && res2.skipped === 1, 'Seconda importazione deve saltare il duplicato');
  });

  await test('Importazione Samsung Notes (.txt): testo semplice e checklist', async () => {
    const txtChecklist = '☐ Comprare batterie\n☑ Chiamare elettricista\n';
    const p1 = parseSamsungNotesTxt(txtChecklist, 'Lavori casa.txt');
    assert(p1.noteKind === 'checklist' && p1.title === 'Lavori casa' && p1.checklistItems.length === 2, 'Parsing Samsung checklist fallito');
    assert(p1.checklistItems[1].checked === true, 'Casella spuntata Samsung non riconosciuta');

    const res = await plannerService.importNotesFromSamsungFiles([{ name: 'Lavori casa.txt', text: txtChecklist }]);
    assert(res.imported === 1, 'Import Samsung Notes fallito');
  });

  await test('Chiave API Gemini: salvataggio locale e rimozione sicura', async () => {
    const prev = getGeminiApiKey();
    saveGeminiApiKey('AIzaSyTestDummyKey1234567890');
    assert(hasGeminiApiKey() === true, 'Chiave salvata non rilevata');
    clearGeminiApiKey();
    assert(hasGeminiApiKey() === false, 'Chiave rimossa ancora presente');
    if (prev) saveGeminiApiKey(prev);
  });

  closeDatabase();
  try {
    indexedDB.deleteDatabase(TEST_DB);
  } catch (_) {}

  summaryEl.textContent =
    failed === 0
      ? `✅ Tutti i ${passed} test della Fase 7 superati con successo!`
      : `⚠️ Completati: ${passed} superati, ${failed} falliti.`;
  summaryEl.style.color = failed === 0 ? 'var(--accent-secondary)' : 'var(--danger)';
}

run();

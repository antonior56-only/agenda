import { speakText, stopSpeaking } from '../core/speech.js';
import { escapeHTML } from '../core/utils.js';

/**
 * Manuale d'uso integrato e ricercabile per utenti di My Digital Planner (aggiornato con Lista Spesa,
 * Assistente rapido NLP, Scadenze/Compleanni, Finanze familiari, Note avanzate, Keep/Samsung e Gemini AI).
 */

const GUIDE_CHAPTERS = [
  {
    id: 'inizia',
    icon: '🚀',
    title: '1. Benvenuto e Primi Passi',
    keywords: 'inizio installare pwa offline privacy android iphone pc computer ricerca menu',
    summary: 'Come funziona l’app, dove vivono i tuoi dati e come installarla su PC, Tablet e Mobile.',
    bodyHTML: `
      <p><strong>My Digital Planner</strong> è un’agenda digitale completa, privata e gratuita, progettata per funzionare sia <strong>online che offline</strong> senza abbonamenti né account obbligatori.</p>
      <ul class="guide-list">
        <li><strong>Privacy totale (Local-First):</strong> tutti i tuoi appuntamenti, lista della spesa, note, spese e documenti vengono salvati direttamente nella memoria del tuo dispositivo. Nessun server esterno legge i tuoi dati (fatta eccezione per le funzioni AI Gemini solo se scegli volontariamente di attivarle).</li>
        <li><strong>Installabile come vera App (PWA) e sempre aggiornata:</strong>
          <ul>
            <li><strong>Su PC (Windows, macOS, Linux con Chrome o Edge):</strong> clicca <em>«📲 Installa App»</em> nel menu laterale (o l’icona di installazione nella barra indirizzi).</li>
            <li><strong>Su Android (Chrome / Edge):</strong> tocca l’icona <strong>📲</strong> in alto a destra oppure apri il menu del browser (⋮) e tocca <em>«Installa app»</em>.</li>
            <li><strong>Su iPhone e iPad (Safari):</strong> tocca <strong>📲</strong> in alto oppure il pulsante <em>Condividi</em> e scegli <em>«Aggiungi alla schermata Home»</em>.</li>
            <li><strong>Aggiornamenti automatici con avviso:</strong> quando viene pubblicata una nuova versione compare in basso il messaggio <em>«✨ Nuova versione disponibile! — Aggiorna ora»</em>: cliccando aggiorni l’app in 1 secondo senza perdere i tuoi dati.</li>
          </ul>
        </li>
        <li><strong>Pulsanti rapidi e Ricerca Globale:</strong> usa <strong>+ Nuovo elemento</strong> per creare qualsiasi scheda, <strong>✨ Assistente rapido</strong> per scrivere o dettare una frase in italiano, oppure <strong>🔍 Cerca ovunque</strong> (<code>Ctrl + K</code> su PC) per trovare all’istante appuntamenti, attività, lista spesa, note, spese, viaggi o documenti.</li>
      </ul>
    `
  },
  {
    id: 'sezioni',
    icon: '🧭',
    title: '2. Guida alle 10 Sezioni del Planner',
    keywords: 'dashboard agenda calendario scadenze compleanni anniversari todo attività spesa lista obiettivi progetti abitudini benessere finanze persona diario note checklist riunioni archivio cestino viaggi documenti',
    summary: 'Cosa puoi fare in ciascuna delle 10 sezioni principali dell’applicazione.',
    bodyHTML: `
      <div class="guide-sections-grid">
        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🏠 Dashboard</strong> <a href="#/dashboard" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>La schermata iniziale con barra <strong>✨ Assistente rapido</strong>, appuntamenti di oggi e dei prossimi 7 giorni, riquadro <strong>Scadenze, Compleanni e Anniversari (30 gg)</strong>, attività prioritarie, <strong>🛒 Lista della Spesa</strong>, obiettivi, mini-calendario, abitudini, riepilogo spese del mese e note. Con <strong>⚙️ Personalizza</strong> scegli quali riquadri mostrare.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>📅 Agenda</strong> <a href="#/agenda" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Calendario in 4 viste (<strong>Anno, Mese, Settimana, Giorno</strong>) con <strong>festività italiane automatiche</strong> e Santo Patrono. Gestisce <strong>📅 Appuntamenti, ⏳ Scadenze, 🎂 Compleanni e 💍 Anniversari</strong> (con filtro per tipo, ricorrenza annuale preimpostata e calcolo automatico di età/anni), ricorrenze personalizzate, promemoria locali, import/export <code>.ics</code>, <strong>Stampa / PDF</strong> e invio diretto a <strong>Google Calendar</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>✓ Attività (To-Do)</strong> <a href="#/todo" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Organizza i compiti per orizzonte (<em>Giornaliere, Settimanali, Mensili</em>), priorità, scadenza, categoria, <strong>ricorrenza personalizzata</strong> e <strong>📋 Modelli Checklist</strong> riutilizzabili (es. valigia viaggio, controlli mensili). Puoi collegare le attività a un Obiettivo.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🛒 Lista della Spesa</strong> <a href="#/shopping" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Aggiungi prodotti singoli o multipli in una sola frase o a voce (es. <em>«latte, pane, pomodori e 2 confezioni di pasta»</em>), organizzati per reparto con quantità, unità, note e chi ha aggiunto. Spunta i prodotti nel carrello, ascolta la lista a voce e <strong>archivia nello storico</strong> per riaggiungere con un clic le spese ricorrenti.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🎯 Obiettivi e Progetti</strong> <a href="#/projects" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Definisci traguardi personali o lavorativi con scadenza, note e storico dei progressi. Se colleghi delle attività To-Do, la barra di avanzamento si aggiorna automaticamente man mano che le completi.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🌿 Abitudini e Benessere</strong> <a href="#/habits" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Monitora ogni giorno attività fisica, passeggiate, lettura, idratazione, ore di sonno o abitudini personalizzate, con grafici settimanali e mensili.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>💶 Finanze Personali e Familiari</strong> <a href="#/finance" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Registro privato di entrate e uscite con categorie familiari (<em>Alimentari, Casa, Automobile, Salute, Trasporti, Utenze, Tempo libero, Altro</em>), campo <strong>👤 Persona</strong> (chi ha sostenuto la spesa) con riepilogo per persona, filtro/riepilogo <strong>giornaliero</strong>, <strong>🎯 budget mensili</strong>, grafico a 12 mesi, <strong>Stampa / PDF</strong> ed export/import <strong>CSV per Excel</strong> (inclusa colonna Persona).</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>📖 Diario e Note</strong> <a href="#/notes" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Quattro schede: <strong>📝 Note</strong> (supporta <em>Note di testo</em>, <em>☑️ Checklist</em> spuntabili e <em>🤝 Riunioni</em> con partecipanti, decisioni e azioni), <strong>📖 Diario giornaliero</strong>, <strong>📦 Archivio</strong> e <strong>🗑️ Cestino (ripristinabile per 30 giorni)</strong>. Include <strong>#tag</strong> cliccabili, evidenziazione ricerca, salvataggio automatico bozze, importazione da <strong>Google Keep / Samsung Notes</strong> e funzioni opzionali <strong>Gemini AI</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>✈️ Viaggi</strong> <a href="#/trips" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Pianifica spostamenti e vacanze con date, destinazioni, prenotazioni, itinerario giorno per giorno, documenti, controllo del budget di viaggio e <strong>Stampa / PDF</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🗂️ Archivio Documenti</strong> <a href="#/archive" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Cataloga documenti importanti con categoria, tag e note. Puoi allegare un file locale (PDF, immagini o testi fino a 5 MB) e/o salvare un link esterno.</p>
        </div>
      </div>
    `
  },
  {
    id: 'assistente',
    icon: '✨',
    title: '3. Assistente Rapido Intelligente (Linguaggio Naturale e Voce)',
    keywords: 'assistente rapido linguaggio naturale nlp voce frasi spesa appuntamento scadenza compleanno',
    summary: 'Scrivi o detta frasi naturali in italiano: l’app le trasforma in anteprime pronte da confermare, anche offline.',
    bodyHTML: `
      <p>Dalla barra in cima alla <strong>Dashboard</strong> oppure dal pulsante <strong>✨ Assistente rapido</strong> nel menu laterale puoi scrivere o dettare con <strong>🎙️ Detta</strong> frasi di uso quotidiano:</p>
      <ul class="guide-list">
        <li><strong>Appuntamenti:</strong> <em>«Domani alle 10 ho una visita medica»</em> → propone data, ora 10:00, durata e promemoria in Agenda.</li>
        <li><strong>Scadenze:</strong> <em>«Fra tre giorni scade l'assicurazione»</em> oppure <em>«Ricordami venerdì di pagare il bollo dell'auto»</em> → crea una ⏳ Scadenza con promemoria anticipato.</li>
        <li><strong>Compleanni e Anniversari:</strong> <em>«Compleanno di Marco il 15 maggio 1988»</em> → imposta ricorrenza annuale, calcolo automatico dell’età e promemoria 1 giorno prima.</li>
        <li><strong>Spese ed Entrate:</strong> <em>«Ho speso 35 euro al supermercato»</em> → propone importo, data, descrizione e categoria suggerita (es. <em>Alimentari</em>).</li>
        <li><strong>Lista della Spesa:</strong> <em>«Compra latte, pane, pomodori e due confezioni di pasta»</em> → riconosce tutti i prodotti, quantità e unità in un solo gesto.</li>
      </ul>
      <p style="margin-top:8px;color:var(--text-secondary);"><strong>Conferma sempre sicura:</strong> l’assistente locale funziona interamente offline a costo zero e mostra sempre un’<strong>anteprima modificabile</strong> prima di salvare, segnalando eventuali informazioni mancanti (come l’orario) senza mai inventare dati.</p>
    `
  },
  {
    id: 'gcal',
    icon: '📲',
    title: '4. Google Calendar (Importare tutti i dati o inviare singoli eventi) e Notifiche',
    keywords: 'google calendar calendario telefono mobile notifiche promemoria sveglia ics importare esportare zip trasferire',
    summary: 'Come trasferire tutto il tuo calendario Google su My Digital Planner e come inviare singoli eventi al telefono.',
    bodyHTML: `
      <p><strong>Come importare tutti i tuoi appuntamenti da Google Calendar (passo-passo):</strong></p>
      <ol class="guide-list" style="margin-bottom:14px;">
        <li>Da PC apri <strong>calendar.google.com</strong> e accedi con il tuo account Google.</li>
        <li>Clicca l’icona dell’ingranaggio <strong>⚙️</strong> in alto a destra → <strong>Impostazioni</strong>.</li>
        <li>Nel menu a sinistra scegli <strong>Importa ed esporta</strong>, poi clicca il pulsante <strong>Esporta</strong>.</li>
        <li>Estrai il file compresso <code>.zip</code> per ottenere il file <strong><code>.ics</code></strong> del tuo calendario.</li>
        <li>Apri <strong>My Digital Planner → <a href="#/agenda">Agenda</a></strong>, clicca <strong>📥 Importa .ics</strong> e seleziona il file estratto.</li>
      </ol>
      <p><strong>Come inviare singoli eventi al telefono per avere notifiche ad app chiusa:</strong></p>
      <ul class="guide-list">
        <li><strong>Pulsante «📅 Google Calendar» (consigliato):</strong> presente su ogni appuntamento nella Dashboard, nell’Agenda e nella scheda di modifica. Apre Google Calendar già compilato: basta toccare <strong>Salva</strong> per ricevere le notifiche native del telefono anche a schermo spento.</li>
        <li><strong>Pulsante «⏰ Sveglia (.ics)»:</strong> scarica un file calendario standard compatibile con Apple Calendar, Samsung Calendar e Outlook.</li>
        <li><strong>Promemoria in-app:</strong> mentre l’app è aperta, i promemoria impostati mostrano un avviso visivo (e una notifica del browser se li attivi dalla Dashboard).</li>
      </ul>
    `
  },
  {
    id: 'voce',
    icon: '🎙️',
    title: '5. Dettatura Vocale (con Annulla frase) e Ascolto in Italiano',
    keywords: 'voce dettatura microfono annulla frase ascolta lettura tts parlare sintesi vocale',
    summary: 'Scrivi parlando, correggi al volo l’ultima frase dettata e ascolta i tuoi contenuti.',
    bodyHTML: `
      <ul class="guide-list">
        <li><strong>Dettare testi con la voce (🎙️ Detta):</strong> disponibile in Note, Diario, Appuntamenti, Attività, Lista Spesa, Finanze e Assistente rapido. Puoi dettare anche la punteggiatura dicendo <em>«punto»</em>, <em>«virgola»</em>, <em>«punto interrogativo»</em>, <em>«punto esclamativo»</em>, <em>«due punti»</em> oppure <em>«a capo»</em>.</li>
        <li><strong>Annullare l’ultima frase dettata (↶ Annulla frase):</strong> se il microfono trascrive male una parola, dopo la frase compare il pulsante <strong>↶ Annulla frase</strong> per ripristinare immediatamente il testo precedente.</li>
        <li><strong>Ascoltare i contenuti (🔊 Ascolta):</strong> tocca <strong>🔊</strong> su note, lista spesa, appuntamenti, attività, finanze o clicca <strong>🔊 Ascolta riepilogo</strong> nella Dashboard. Funziona anche offline.</li>
        <li><strong>Personalizzare la voce:</strong> in <a href="#/settings"><strong>Backup e Opzioni</strong></a> scegli la voce italiana del dispositivo e la velocità di lettura (Calma, Normale, Scorrevole).</li>
      </ul>
    `
  },
  {
    id: 'note-ai',
    icon: '🤖',
    title: '6. Importazione Note (Keep / Samsung) e Funzioni AI Gemini (Opzionali)',
    keywords: 'google keep takeout samsung notes txt importare note gemini ai chiave api riunione verbale email chiedi appunti',
    summary: 'Come trasferire le tue vecchie note da Google Keep o Samsung Notes e come attivare opzionalmente Gemini AI.',
    bodyHTML: `
      <p><strong>Importare note da Google Keep e Samsung Notes:</strong></p>
      <ul class="guide-list" style="margin-bottom:14px;">
        <li><strong>Google Keep (Takeout <code>.json</code>):</strong> vai su <a href="#/notes"><strong>Diario e Note</strong></a> (tasto <strong>📥 Importa</strong>) oppure in <a href="#/settings"><strong>Backup e Opzioni</strong></a> e seleziona uno o più file <code>.json</code> esportati da Google Takeout. Le liste con caselle diventano automaticamente <strong>☑️ Checklist</strong>, le etichette diventano <strong>#tag</strong> e i duplicati vengono saltati.</li>
        <li><strong>Samsung Notes (<code>.txt</code>):</strong> esporta le note da Samsung Notes come «File di testo» (<code>.txt</code>) e importale insieme. Il nome del file diventa il titolo e le righe con caselle (<code>☐</code> / <code>☑</code> / <code>[ ]</code>) diventano Checklist.</li>
      </ul>
      <p><strong>Funzioni AI opzionali con Google Gemini:</strong></p>
      <ul class="guide-list">
        <li><strong>Configurazione (100% facoltativa):</strong> in <a href="#/settings"><strong>Backup e Opzioni</strong></a> puoi inserire la tua chiave API gratuita di <em>Google AI Studio</em>. La chiave viene salvata esclusivamente sul tuo dispositivo locale; l’app funziona completamente anche senza.</li>
        <li><strong>✨ Riordina AI (Note):</strong> sistema appunti grezzi proponendo titolo, testo ordinato e tag senza inventare informazioni.</li>
        <li><strong>✨ Verbale AI (Riunioni):</strong> estrae riepilogo, decisioni prese, azioni da fare e prepara una bozza di email di riepilogo.</li>
        <li><strong>🤖 Chiedi AI (in Diario e Note):</strong> permette di fare domande in italiano su fino a 15 note o riunioni attive, citando sempre i titoli delle fonti.</li>
      </ul>
    `
  },
  {
    id: 'sync',
    icon: '🔄',
    title: '7. Sincronizzazione tra PC, Tablet e Mobile (Google Drive)',
    keywords: 'sincronizzazione google drive cloud dispositivi pc tablet mobile ricollega automatico',
    summary: 'Mantieni i tuoi dati allineati gratuitamente su tutti i tuoi dispositivi usando il tuo Google Drive personale.',
    bodyHTML: `
      <p>La sincronizzazione usa il <strong>tuo Google Drive personale</strong> con il permesso minimo <code>drive.file</code>: l’app accede <em>solo</em> al proprio file <code>my-digital-planner-sync.json</code> (che include anche la Lista della Spesa, lo storico e le nuove Note) e non legge gli altri file su Drive.</p>
      <ol class="guide-list">
        <li><strong>Prima attivazione (su ciascun dispositivo):</strong> clicca <strong>«🔄 Sincronizza Drive»</strong> nel menu laterale (o in alto su mobile, oppure in <a href="#/settings">Backup e Opzioni</a>) e accedi con il tuo account Google.</li>
        <li><strong>Sincronizzazione automatica e stato:</strong> dopo la prima connessione, l’app sincronizza automaticamente dopo ogni modifica, all’apertura e al ritorno online.</li>
        <li><strong>Cosa significa «🔄 Ricollega Drive»:</strong> per sicurezza Google, la sessione scade dopo circa 1 ora: basta un clic sul pulsante per riattivarla e allineare subito le modifiche.</li>
      </ol>
    `
  },
  {
    id: 'backup',
    icon: '🛡️',
    title: '8. Festività, Backup Manuale, Tema, Categorie e FAQ',
    keywords: 'festività pasqua pasquetta patrono santo backup json ripristino unisci sostituisci tema scuro chiaro categorie stampa pdf faq aiuto',
    summary: 'Festività italiane e Santo Patrono, salvataggi di sicurezza, stampa PDF, personalizzazione e risposte ai dubbi più comuni.',
    bodyHTML: `
      <ul class="guide-list">
        <li><strong>🇮🇹 Festività Italiane e Santo Patrono:</strong> le 12 festività nazionali (incluse Pasqua e Pasquetta) compaiono automaticamente in Agenda. In <a href="#/settings"><strong>Backup e Opzioni</strong></a> puoi aggiungere anche il <strong>Santo Patrono</strong> della tua città.</li>
        <li><strong>🖨️ Stampa e Salvataggio PDF:</strong> in <em>Agenda</em>, <em>Finanze</em>, <em>Viaggi</em> e <em>Diario/Note</em> clicca <strong>🖨️ Stampa / PDF</strong> per un impaginato pulito senza menu né pulsanti.</li>
        <li><strong>Backup JSON di sicurezza:</strong> in <a href="#/settings"><strong>Backup e Opzioni</strong></a> scarica un <em>Backup Completo</em> o un <em>Backup Leggero</em>. Al ripristino scegli <strong>Unisci ai dati attuali</strong> oppure <strong>Sostituisci tutto</strong>.</li>
        <li><strong>Tema Chiaro e Scuro:</strong> usa il pulsante <strong>☾ / ☀</strong> in basso a sinistra per passare tra <em>Carta Calda</em> e <em>Espresso</em>.</li>
        <li><strong>Categorie personalizzate:</strong> in <em>Backup e Opzioni</em> gestisci nomi, colori e budget mensili delle categorie.</li>
      </ul>
      <div style="margin-top:14px;padding:12px 14px;border-radius:var(--radius-md);background:var(--bg-surface-alt);border:1px solid var(--border-subtle);display:grid;gap:8px;font-size:0.87rem;">
        <strong>Domande frequenti rapide:</strong>
        <div><strong>• Posso usarla senza Internet?</strong> Sì, tutto (incluso l’Assistente rapido locale) funziona offline. Solo Drive Sync e le funzioni opzionali Gemini richiedono connessione.</div>
        <div><strong>• Se elimino per sbaglio una nota posso recuperarla?</strong> Sì: vai in <em>Diario e Note → 🗑️ Cestino</em> entro 30 giorni e clicca <em>Ripristina</em>.</div>
        <div><strong>• Se cambio telefono perdo i miei dati?</strong> No: accedi a <em>Sincronizza Drive</em> sul nuovo dispositivo oppure importa il tuo file di backup JSON.</div>
      </div>
    `
  }
];

export async function renderGuideView(container) {
  let query = '';

  const render = () => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? GUIDE_CHAPTERS.filter(
          (ch) =>
            ch.title.toLowerCase().includes(q) ||
            ch.summary.toLowerCase().includes(q) ||
            ch.keywords.toLowerCase().includes(q) ||
            ch.bodyHTML.toLowerCase().includes(q)
        )
      : GUIDE_CHAPTERS;

    container.innerHTML = `
      <section class="page-header">
        <div>
          <h1 class="page-title">Manuale e Guida d'Uso</h1>
          <p class="page-subtitle">Guida aggiornata di My Digital Planner: Agenda, Lista Spesa, Assistente rapido, Finanze familiari, Note avanzate e AI</p>
        </div>
        <div class="header-actions">
          <a href="./assets/Manuale-My-Digital-Planner.pdf" target="_blank" rel="noopener" class="btn btn-primary btn-sm" id="guide-open-pdf" title="Apri o scarica il Manuale Completo dettagliato in formato PDF">📘 Manuale Completo (PDF)</a>
          <a href="./assets/Manuale-My-Digital-Planner.pdf" download="Manuale-My-Digital-Planner.pdf" class="btn btn-secondary btn-sm" id="guide-download-pdf" title="Scarica il file PDF sul dispositivo">📥 Scarica PDF</a>
          <button type="button" class="btn btn-secondary btn-sm" id="guide-speak-intro" data-speak-id="guide-intro">🔊 Ascolta introduzione</button>
          <a href="#/settings" class="btn btn-ghost btn-sm">⚙️ Backup e Opzioni</a>
        </div>
      </section>

      <section class="card" style="margin-bottom:18px;padding:16px;">
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px;">
          <input type="search" id="guide-search" class="input" style="flex:1;min-width:220px;" value="${escapeHTML(query)}" placeholder="Cerca nella guida (es. Lista Spesa, Assistente, Keep, Gemini, Cestino, Drive...)" aria-label="Cerca nel manuale">
          ${query ? `<button type="button" class="btn btn-ghost btn-sm" id="guide-clear-search">Cancella</button>` : ''}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;" aria-label="Indice rapido del manuale">
          ${GUIDE_CHAPTERS.map(
            (ch) =>
              `<button type="button" class="btn btn-secondary btn-sm" data-jump-chapter="${escapeHTML(ch.id)}">${ch.icon} ${escapeHTML(ch.title.replace(/^\d+\.\s*/, ''))}</button>`
          ).join('')}
        </div>
      </section>

      ${
        filtered.length === 0
          ? `<div class="card empty-state">Nessun argomento trovato per «${escapeHTML(query)}». Prova con una parola chiave diversa (es. Spesa, Assistente, Agenda, Keep, Drive).</div>`
          : `<div style="display:grid;gap:16px;">
              ${filtered
                .map(
                  (ch) => `
                <article class="card" id="guide-sec-${escapeHTML(ch.id)}">
                  <div class="card-header" style="margin-bottom:10px;">
                    <div>
                      <h2 class="card-title">${ch.icon} ${escapeHTML(ch.title)}</h2>
                      <p style="font-size:0.85rem;color:var(--text-secondary);margin-top:3px;">${escapeHTML(ch.summary)}</p>
                    </div>
                  </div>
                  <div class="guide-body" style="font-size:0.92rem;line-height:1.68;color:var(--text-primary);">
                    ${ch.bodyHTML}
                  </div>
                </article>
              `
                )
                .join('')}
            </div>`
      }
    `;

    const searchInput = container.querySelector('#guide-search');
    searchInput?.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      query = e.target.value;
      render();
      const refreshed = container.querySelector('#guide-search');
      if (refreshed) {
        refreshed.focus();
        if (typeof pos === 'number') refreshed.setSelectionRange(pos, pos);
      }
    });

    container.querySelector('#guide-clear-search')?.addEventListener('click', () => {
      query = '';
      render();
    });

    container.querySelectorAll('[data-jump-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (query) {
          query = '';
          render();
        }
        const target = container.querySelector(`#guide-sec-${btn.dataset.jumpChapter}`);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    container.querySelector('#guide-speak-intro')?.addEventListener('click', () => {
      speakText(
        'Benvenuto nel manuale aggiornato di My Digital Planner. Questa applicazione ti permette di gestire agenda, scadenze, compleanni, attività, lista della spesa, obiettivi, abitudini, finanze familiari, diario, note con checklist e riunioni, viaggi e documenti, sia online che offline. Puoi scrivere o dettare frasi naturali nell’Assistente rapido, importare note da Google Keep e Samsung Notes, attivare opzionalmente Gemini AI e sincronizzare gratuitamente tutti i dati con il tuo Google Drive personale.',
        { id: 'guide-intro', label: 'Introduzione al manuale' }
      );
    });
  };

  render();

  return () => {
    stopSpeaking();
  };
}

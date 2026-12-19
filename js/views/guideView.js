import { speakText, stopSpeaking } from '../core/speech.js';
import { escapeHTML } from '../core/utils.js';

/**
 * Manuale d'uso integrato e ricercabile per nuovi utenti di My Digital Planner.
 */

const GUIDE_CHAPTERS = [
  {
    id: 'inizia',
    icon: '🚀',
    title: '1. Benvenuto e Primi Passi',
    keywords: 'inizio installare pwa offline privacy android iphone pc computer',
    summary: 'Come funziona l’app, dove vivono i tuoi dati e come installarla su PC, Tablet e Mobile.',
    bodyHTML: `
      <p><strong>My Digital Planner</strong> è un’agenda digitale completa, privata e gratuita, progettata per funzionare sia <strong>online che offline</strong> senza abbonamenti né account obbligatori.</p>
      <ul class="guide-list">
        <li><strong>Privacy totale (Local-First):</strong> tutti i tuoi appuntamenti, note, spese e documenti vengono salvati direttamente nella memoria del tuo dispositivo. Nessun server esterno legge i tuoi dati.</li>
        <li><strong>Installabile come vera App (PWA) e sempre aggiornata:</strong>
          <ul>
            <li><strong>Su PC (Windows, macOS, Linux con Chrome o Edge):</strong> clicca <em>«📲 Installa App»</em> nel menu laterale (o l’icona di installazione nella barra indirizzi).</li>
            <li><strong>Su Android (Chrome / Edge):</strong> tocca l’icona <strong>📲</strong> in alto a destra oppure apri il menu del browser (⋮) e tocca <em>«Installa app»</em>.</li>
            <li><strong>Su iPhone e iPad (Safari):</strong> tocca <strong>📲</strong> in alto oppure il pulsante <em>Condividi</em> e scegli <em>«Aggiungi alla schermata Home»</em>.</li>
            <li><strong>Aggiornamenti automatici con avviso:</strong> quando viene pubblicata una nuova versione compare in basso il messaggio <em>«✨ Nuova versione disponibile! — Aggiorna ora»</em>: cliccando aggiorni l’app in 1 secondo senza perdere mai ciò che stai scrivendo.</li>
          </ul>
        </li>
        <li><strong>Pulsante «+ Nuovo elemento» e Ricerca Globale:</strong> usa il pulsante in alto a sinistra (o il <strong>+</strong> in basso su smartphone) per inserire rapidamente qualsiasi cosa; usa <strong>🔍 Cerca ovunque</strong> (oppure <code>Ctrl + K</code> su PC) per trovare all’istante appuntamenti, note, attività, spese, viaggi o documenti.</li>
      </ul>
    `
  },
  {
    id: 'sezioni',
    icon: '🧭',
    title: '2. Guida alle Sezioni del Planner',
    keywords: 'dashboard agenda calendario todo attività obiettivi progetti abitudini benessere finanze spese diario note viaggi archivio documenti',
    summary: 'Cosa puoi fare in ciascuna delle 9 sezioni principali dell’applicazione.',
    bodyHTML: `
      <div class="guide-sections-grid">
        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🏠 Dashboard</strong> <a href="#/dashboard" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>La tua schermata iniziale: data e ora, appuntamenti di oggi e dei prossimi 7 giorni, attività prioritarie, obiettivi, mini-calendario, abitudini, riepilogo spese del mese e note in evidenza. Con <strong>⚙️ Personalizza</strong> scegli quali riquadri mostrare.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>📅 Agenda</strong> <a href="#/agenda" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Calendario in 4 viste (<strong>Anno, Mese, Settimana, Giorno</strong>) con <strong>festività italiane automatiche</strong> (incluse Pasqua, Pasquetta e il tuo Santo Patrono). Supporta <strong>ricorrenze personalizzate</strong> (es. <em>ogni 2 settimane</em>, <em>ogni 3 mesi</em>, <em>ogni 2 anni</em>), categorie colorate, note associate, promemoria locali, import/export <code>.ics</code>, <strong>Stampa / PDF</strong> e invio diretto a <strong>Google Calendar</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>✓ Attività (To-Do)</strong> <a href="#/todo" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Organizza i compiti per orizzonte (<em>Giornaliere, Settimanali, Mensili</em>), priorità, scadenza, categoria, <strong>ricorrenza personalizzata (ogni N giorni/settimane/mesi/anni)</strong> e <strong>📋 Modelli Checklist</strong> riutilizzabili (es. valigia viaggio, controlli mensili). Puoi collegare le attività a un Obiettivo.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🎯 Obiettivi e Progetti</strong> <a href="#/projects" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Definisci traguardi personali o lavorativi con scadenza, note e storico dei progressi. Se colleghi delle attività To-Do, la barra di avanzamento si aggiorna da sola man mano che le completi.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🌿 Abitudini e Benessere</strong> <a href="#/habits" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Monitora ogni giorno attività fisica, passeggiate, lettura, idratazione, ore di sonno o nuove abitudini personalizzate. Tocca <strong>+</strong> o inserisci il valore esatto e consulta i grafici settimanali e mensili.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>💶 Finanze Personali</strong> <a href="#/finance" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Registro privato di entrate e uscite senza collegare conti bancari. Offre categorie di spesa, <strong>🎯 budget mensili con avviso soglia</strong>, spese ricorrenti con intervallo personalizzato (es. bollette ogni 2 o 3 mesi), bilancio mensile e annuale, grafico a 12 mesi, <strong>Stampa / PDF</strong> ed esportazione/importazione <strong>CSV per Excel</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>📖 Diario e Note</strong> <a href="#/notes" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Diviso in due schede: <strong>Note libere</strong> (organizzabili per categoria, fissabili in evidenza e collegabili a eventi o obiettivi) e <strong>Diario giornaliero</strong> (una pagina per ogni giorno con stato d’animo), entrambi pronti anche per <strong>Stampa / PDF</strong>.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>✈️ Viaggi</strong> <a href="#/trips" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Pianifica spostamenti e vacanze con date di partenza/ritorno, destinazioni, prenotazioni, itinerario giorno per giorno, documenti, controllo del budget di viaggio e <strong>Stampa / PDF</strong> dell’itinerario.</p>
        </div>

        <div class="guide-mini-card">
          <div class="guide-mini-head"><strong>🗂️ Archivio Documenti</strong> <a href="#/archive" class="btn btn-ghost btn-sm">Apri ›</a></div>
          <p>Cataloga documenti importanti con categoria, tag e note descrittive. Puoi allegare un file locale (PDF, immagini o testi fino a 5 MB) e/o salvare un link esterno (es. Google Drive o portale web).</p>
        </div>
      </div>
    `
  },
  {
    id: 'gcal',
    icon: '📲',
    title: '3. Google Calendar (Importare tutti i dati o inviare singoli eventi) e Notifiche',
    keywords: 'google calendar calendario telefono mobile notifiche promemoria sveglia ics importare esportare zip trasferire',
    summary: 'Come trasferire tutto il tuo calendario Google su My Digital Planner e come inviare singoli eventi al telefono.',
    bodyHTML: `
      <p><strong>Come importare tutti i tuoi appuntamenti da Google Calendar (passo-passo):</strong></p>
      <ol class="guide-list" style="margin-bottom:14px;">
        <li>Da PC apri <strong>calendar.google.com</strong> e accedi con il tuo account Google.</li>
        <li>Clicca l’icona dell’ingranaggio <strong>⚙️</strong> in alto a destra → <strong>Impostazioni</strong>.</li>
        <li>Nel menu a sinistra scegli <strong>Importa ed esporta</strong>, poi clicca il pulsante <strong>Esporta</strong>.</li>
        <li>Google scaricherà un file compresso <code>.zip</code>: aprilo (o tasto destro → <em>Estrai tutto</em>) per estrarre il file <strong><code>.ics</code></strong> del tuo calendario.</li>
        <li>Apri <strong>My Digital Planner → <a href="#/agenda">Agenda</a></strong>, clicca <strong>📥 Importa .ics</strong> in alto a destra e seleziona il file <code>.ics</code> appena estratto.</li>
        <li>In pochi istanti tutti i tuoi appuntamenti (con date, orari, luoghi, note e ricorrenze) saranno caricati nell’Agenda! Se hai più calendari, ripeti il punto 5 per ogni file <code>.ics</code> (evita di importare due volte lo stesso file per non creare duplicati).</li>
      </ol>
      <p><strong>Come inviare singoli eventi al telefono per avere notifiche ad app chiusa:</strong></p>
      <ul class="guide-list">
        <li><strong>Pulsante «📅 Google Calendar» (consigliato):</strong> presente su ogni appuntamento nella Dashboard, nella vista Giorno dell’Agenda e dentro la scheda di modifica. Toccandolo si apre subito <strong>Google Calendar</strong> già compilato: basta toccare <strong>Salva</strong> per ricevere le notifiche native del telefono anche a schermo spento.</li>
        <li><strong>Pulsante «⏰ Sveglia (.ics)»:</strong> scarica un file calendario standard compatibile anche con Apple Calendar, Samsung Calendar e Outlook.</li>
        <li><strong>Promemoria in-app:</strong> mentre l’app è aperta, i promemoria impostati sugli appuntamenti mostrano un avviso visivo (e una notifica del browser se li attivi dalla Dashboard).</li>
      </ul>
    `
  },
  {
    id: 'voce',
    icon: '🎙️',
    title: '4. Dettatura Vocale e Ascolto (Italiano)',
    keywords: 'voce dettatura microfono ascolta lettura tts parlare sintesi vocale',
    summary: 'Scrivi parlando e ascolta note, appuntamenti, attività e il riepilogo della giornata.',
    bodyHTML: `
      <ul class="guide-list">
        <li><strong>Dettare testi con la voce (🎙️ Detta):</strong> nei campi di testo di Note, Diario, Appuntamenti, Attività e Ricerca Globale clicca <strong>🎙️ Detta</strong> e parla normalmente in italiano. Puoi dettare anche la punteggiatura dicendo <em>«punto»</em>, <em>«virgola»</em>, <em>«punto interrogativo»</em>, <em>«punto esclamativo»</em>, <em>«due punti»</em> oppure <em>«a capo»</em>.</li>
        <li><strong>Ascoltare i contenuti (🔊 Ascolta):</strong> tocca l’icona <strong>🔊</strong> su una nota, un appuntamento, un’attività o clicca <strong>🔊 Ascolta riepilogo</strong> nella Dashboard per ascoltare il programma della giornata. Funziona anche offline.</li>
        <li><strong>Personalizzare la voce:</strong> in <a href="#/settings"><strong>Backup e Opzioni</strong></a> puoi scegliere la voce italiana del tuo dispositivo e la velocità di lettura (Calma, Normale, Scorrevole).</li>
      </ul>
    `
  },
  {
    id: 'sync',
    icon: '🔄',
    title: '5. Sincronizzazione tra PC, Tablet e Mobile (Google Drive)',
    keywords: 'sincronizzazione google drive cloud dispositivi pc tablet mobile ricollega automatico',
    summary: 'Mantieni i tuoi dati allineati gratuitamente su tutti i tuoi dispositivi usando il tuo Google Drive personale.',
    bodyHTML: `
      <p>La sincronizzazione usa il <strong>tuo Google Drive personale</strong> con il permesso minimo <code>drive.file</code>: l’app può leggere e scrivere <em>solo</em> il proprio file <code>my-digital-planner-sync.json</code> e non ha alcun accesso agli altri tuoi file su Drive.</p>
      <ol class="guide-list">
        <li><strong>Prima attivazione (su ciascun dispositivo):</strong> clicca <strong>«🔄 Sincronizza Drive»</strong> nel menu laterale (o in alto su mobile, oppure in <a href="#/settings">Backup e Opzioni</a>) e accedi con il tuo account Google.</li>
        <li><strong>Sincronizzazione automatica e indicatore di stato:</strong> dopo la prima connessione, l’app sincronizza automaticamente in background pochi secondi dopo ogni modifica, all’apertura dell’app e al ritorno online (supportando anche archivi grandi con molti allegati). Sotto al pulsante Drive vedi sempre lo stato aggiornato (<em>«Sincronizzato alle HH:MM»</em> o <em>«Modifiche locali in attesa»</em>).</li>
        <li><strong>Cosa significa «🔄 Ricollega Drive»:</strong> per sicurezza di Google, la sessione di accesso dura circa 1 ora. Quando scade, il pulsante diventa <em>«🔄 Ricollega Drive»</em>: basta un solo clic per riattivare la sessione e allineare subito eventuali modifiche.</li>
        <li><strong>Se condividi l’app con amici o familiari:</strong> ognuno collega il <em>proprio</em> account Google Drive personale. I dati restano completamente separati e privati per ciascuna persona.</li>
      </ol>
    `
  },
  {
    id: 'backup',
    icon: '🛡️',
    title: '6. Festività, Backup Manuale, Tema, Categorie e FAQ',
    keywords: 'festività pasqua pasquetta patrono santo backup json ripristino unisci sostituisci tema scuro chiaro categorie stampa pdf faq aiuto',
    summary: 'Festività italiane e Santo Patrono, salvataggi di sicurezza, stampa PDF, personalizzazione e risposte ai dubbi più comuni.',
    bodyHTML: `
      <ul class="guide-list">
        <li><strong>🇮🇹 Festività Italiane e Santo Patrono:</strong> tutte le 12 festività nazionali italiane (incluse Pasqua e Pasquetta) compaiono automaticamente in Agenda e Mini-Calendario per ogni anno. In <a href="#/settings"><strong>Backup e Opzioni</strong></a> puoi attivare/disattivare le festività e inserire il <strong>Santo Patrono della tua città</strong> (nome, giorno e mese) così si ripeterà automaticamente ogni anno.</li>
        <li><strong>🖨️ Stampa e Salvataggio PDF:</strong> in <em>Agenda</em>, <em>Finanze</em>, <em>Viaggi</em> e <em>Diario/Note</em> clicca <strong>🖨️ Stampa / PDF</strong> per ottenere un foglio pulito senza menu né pulsanti, pronto da stampare o salvare in PDF.</li>
        <li><strong>Backup JSON di sicurezza:</strong> in <a href="#/settings"><strong>Backup e Opzioni</strong></a> puoi scaricare in qualunque momento un <em>Backup Completo</em> (con tutti gli allegati) o un <em>Backup Leggero</em> (solo dati testuali). Al ripristino puoi scegliere <strong>Unisci ai dati attuali</strong> (non cancella nulla) oppure <strong>Sostituisci tutto</strong>.</li>
        <li><strong>Tema Chiaro e Scuro:</strong> usa il pulsante <strong>☾ / ☀</strong> in basso a sinistra (o in alto su mobile) per passare tra il tema caldo <em>Carta Calda</em> e il tema scuro <em>Espresso</em>.</li>
        <li><strong>Categorie personalizzate:</strong> in <em>Backup e Opzioni</em> puoi creare, rinominare o cambiare colore alle categorie usate in Agenda, Attività, Note, Finanze e Archivio.</li>
      </ul>
      <div style="margin-top:14px;padding:12px 14px;border-radius:var(--radius-md);background:var(--bg-surface-alt);border:1px solid var(--border-subtle);display:grid;gap:8px;font-size:0.87rem;">
        <strong>Domande frequenti rapide:</strong>
        <div><strong>• Posso usarla in aereo o senza Internet?</strong> Sì, tutto funziona normalmente offline. Appena torni online i dati si sincronizzano con Google Drive.</div>
        <div><strong>• Se cambio telefono perdo i miei dati?</strong> No: ti basta aprire l’app sul nuovo dispositivo e cliccare <em>«Sincronizza Drive»</em> (oppure importare il tuo file di backup JSON).</div>
        <div><strong>• Posso cancellare un evento su un dispositivo e farlo sparire sull’altro?</strong> Sì, le eliminazioni vengono sincronizzate automaticamente su tutti i dispositivi collegati.</div>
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
          <p class="page-subtitle">Tutto quello che serve per conoscere e usare al meglio My Digital Planner su PC, Tablet e Mobile</p>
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
          <input type="search" id="guide-search" class="input" style="flex:1;min-width:220px;" value="${escapeHTML(query)}" placeholder="Cerca nella guida (es. Google Calendar, Drive, voce, backup, installare...)" aria-label="Cerca nel manuale">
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
          ? `<div class="card empty-state">Nessun argomento trovato per «${escapeHTML(query)}». Prova con una parola chiave diversa (es. Agenda, Drive, Voce, Backup).</div>`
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
        'Benvenuto nel manuale di My Digital Planner. Questa applicazione ti permette di gestire agenda, attività, obiettivi, abitudini, finanze personali, diario, note, viaggi e documenti, sia online che offline. Tutti i dati restano privati sul tuo dispositivo e puoi sincronizzarli gratuitamente tra computer, tablet e telefono usando il tuo Google Drive personale. Puoi inoltre dettare i testi con la voce, ascoltare i tuoi appunti e inviare i singoli appuntamenti a Google Calendar con un clic.',
        { id: 'guide-intro', label: 'Introduzione al manuale' }
      );
    });
  };

  render();

  return () => {
    stopSpeaking();
  };
}

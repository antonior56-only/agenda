import { formatDateIT } from './utils.js';
import { showToast } from '../components/toast.js';

/**
 * Motore centralizzato di Dettatura (Speech-to-Text) e Lettura Vocale (Text-to-Speech) in italiano.
 * Utilizza esclusivamente le Web Speech API native del browser (nessun servizio a pagamento).
 */

const LS_RATE_KEY = 'mdp_voice_rate';
const LS_VOICE_KEY = 'mdp_voice_uri';

let activeSpeakingId = null;
let speechQueue = [];
let speechCancelled = false;

let activeRecognition = null;
let activeDictationTarget = null;
let activeDictationBtn = null;
let activeDictationStatusEl = null;
const lastDictationUndoMap = new WeakMap();

export function undoLastDictation(inputEl) {
  if (!inputEl) return false;
  const snap = lastDictationUndoMap.get(inputEl);
  if (!snap) return false;
  inputEl.value = snap.value;
  try {
    inputEl.setSelectionRange(snap.cursor, snap.cursor);
  } catch (_) {}
  lastDictationUndoMap.delete(inputEl);
  inputEl.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/* ==================== PREFERENZE VOCE ==================== */

export function getVoicePrefs() {
  let rate = 1.0;
  let voiceURI = '';
  try {
    const savedRate = parseFloat(localStorage.getItem(LS_RATE_KEY));
    if (!Number.isNaN(savedRate) && savedRate >= 0.6 && savedRate <= 1.6) {
      rate = savedRate;
    }
    voiceURI = localStorage.getItem(LS_VOICE_KEY) || '';
  } catch (_) {}
  return { rate, voiceURI };
}

export function saveVoicePrefs({ rate, voiceURI } = {}) {
  try {
    if (rate !== undefined) {
      const clamped = Math.max(0.6, Math.min(1.6, Number(rate) || 1.0));
      localStorage.setItem(LS_RATE_KEY, String(clamped));
    }
    if (voiceURI !== undefined) {
      localStorage.setItem(LS_VOICE_KEY, String(voiceURI || ''));
    }
  } catch (_) {}
}

export function isTTSSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

export function isDictationSupported() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
}

export function getAvailableItalianVoices() {
  if (!isTTSSupported()) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  const italian = voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('it'));
  return italian.length > 0 ? italian : voices;
}

/* ==================== LOGICA PURA (TESTABILE) ==================== */

/**
 * Divide un testo lungo in frasi brevi (<= maxLen caratteri) per evitare il blocco
 * di ~15 secondi tipico di SpeechSynthesis su Chrome/Android con testi lunghi.
 */
export function splitTextIntoSpeechChunks(rawText, maxLen = 210) {
  const cleaned = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!?;\n])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= maxLen) {
      chunks.push(sentence);
      continue;
    }
    // Se una frase è priva di punteggiatura e molto lunga, spezza sui confini di parola
    const words = sentence.split(' ');
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxLen) {
        current += ` ${word}`;
      } else {
        chunks.push(current);
        current = word;
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
}

/**
 * Normalizza i comandi vocali di punteggiatura italiana più comuni durante la dettatura.
 */
export function normalizeItalianDictationCommands(transcript) {
  let text = String(transcript || '');
  if (!text.trim()) return '';

  text = text
    .replace(/\b(a capo|nuova riga)\b/gi, '\n')
    .replace(/\bpunto interrogativo\b/gi, '?')
    .replace(/\bpunto esclamativo\b/gi, '!')
    .replace(/\bpunto e virgola\b/gi, ';')
    .replace(/\bdue punti\b/gi, ':')
    .replace(/\bvirgola\b/gi, ',')
    .replace(/\bpunto\b/gi, '.');

  // Rimuove spazi superflui prima della punteggiatura
  text = text.replace(/\s+([.,!?;:])/g, '$1');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n');
  return text.trim();
}

/**
 * Inserisce il testo dettato alla posizione del cursore senza cancellare il testo esistente.
 */
export function insertDictatedText(currentValue, selectionStart, selectionEnd, rawDictated) {
  const original = String(currentValue ?? '');
  const normalized = normalizeItalianDictationCommands(rawDictated);
  if (!normalized) {
    const pos = typeof selectionStart === 'number' ? selectionStart : original.length;
    return { value: original, cursor: pos };
  }

  const start =
    typeof selectionStart === 'number' && selectionStart >= 0
      ? Math.min(selectionStart, original.length)
      : original.length;
  const end =
    typeof selectionEnd === 'number' && selectionEnd >= start
      ? Math.min(selectionEnd, original.length)
      : start;

  const before = original.slice(0, start);
  const after = original.slice(end);

  const startsWithPunct = /^[.,!?;:\n]/.test(normalized);
  const needsLeadingSpace =
    before.length > 0 && !/[\s\n]$/.test(before) && !startsWithPunct;

  const shouldCapitalize =
    before.trim().length === 0 || /[.!?\n]\s*$/.test(before);

  let piece = normalized;
  if (shouldCapitalize && piece.length > 0) {
    piece = piece.charAt(0).toUpperCase() + piece.slice(1);
  }

  const prefix = needsLeadingSpace ? ' ' : '';
  const needsTrailingSpace = after.length > 0 && !/^[\s.,!?;:\n]/.test(after);
  const suffix = needsTrailingSpace ? ' ' : '';

  const nextValue = `${before}${prefix}${piece}${suffix}${after}`;
  const nextCursor = before.length + prefix.length + piece.length;

  return { value: nextValue, cursor: nextCursor };
}

/* ==================== COSTRUTTORI TESTI PARLATI ==================== */

const PRIORITY_SPOKEN = {
  high: 'priorità alta',
  medium: 'priorità media',
  low: 'priorità bassa'
};

const HORIZON_SPOKEN = {
  daily: 'giornaliera',
  weekly: 'settimanale',
  monthly: 'mensile'
};

export function buildNoteSpeechText(note, categoryName = '', linkedEventTitle = '') {
  if (!note) return '';
  const parts = [`Nota: ${note.title || 'senza titolo'}.`];
  if (categoryName) parts.push(`Categoria ${categoryName}.`);
  if (linkedEventTitle) parts.push(`Associata all'appuntamento ${linkedEventTitle}.`);
  if (note.content && note.content.trim()) {
    parts.push(note.content.trim());
  } else {
    parts.push('Nessun contenuto aggiuntivo.');
  }
  return parts.join(' ');
}

export function buildEventSpeechText(ev, categoryName = '') {
  if (!ev) return '';
  const parts = [
    `Appuntamento: ${ev.title}.`,
    `Data: ${formatDateIT(ev.date, 'full')}, alle ore ${ev.startTime || '09:00'}, durata ${ev.durationMin || 60} minuti.`
  ];
  if (categoryName) parts.push(`Categoria ${categoryName}.`);
  if (ev.location) parts.push(`Luogo: ${ev.location}.`);
  if (ev.description) parts.push(`Dettagli: ${ev.description}.`);
  if (ev.isCompleted) parts.push('Appuntamento già completato.');
  return parts.join(' ');
}

export function buildTaskSpeechText(task, categoryName = '') {
  if (!task) return '';
  const h = HORIZON_SPOKEN[task.horizon] || 'giornaliera';
  const p = PRIORITY_SPOKEN[task.priority] || 'priorità media';
  const parts = [`Attività ${h}: ${task.title}, ${p}.`];
  if (categoryName) parts.push(`Categoria ${categoryName}.`);
  if (task.dueDate) parts.push(`Scadenza: ${formatDateIT(task.dueDate, 'full')}.`);
  parts.push(
    task.status === 'done'
      ? 'Stato: completata.'
      : `Avanzamento: ${Number(task.progressPct || 0)} percento.`
  );
  if (task.description) parts.push(`Dettagli: ${task.description}.`);
  return parts.join(' ');
}

export function buildDashboardBriefingText(snap) {
  if (!snap) return '';
  const parts = [`Riepilogo di ${formatDateIT(snap.todayYMD, 'full')}.`];

  if (snap.todayEvents.length === 0) {
    parts.push('Oggi non hai appuntamenti in agenda.');
  } else {
    parts.push(
      `Oggi hai ${snap.todayEvents.length} ${
        snap.todayEvents.length === 1 ? 'appuntamento' : 'appuntamenti'
      } in programma.`
    );
    for (const ev of snap.todayEvents) {
      parts.push(
        `Alle ${ev.startTime}, ${ev.title}${ev.location ? `, presso ${ev.location}` : ''}.`
      );
    }
  }

  if (snap.totalPendingTasks === 0) {
    parts.push('Non hai attività in sospeso.');
  } else {
    parts.push(
      `Hai ${snap.totalPendingTasks} ${
        snap.totalPendingTasks === 1 ? 'attività da completare' : 'attività da completare'
      }.`
    );
    for (const tk of snap.pendingTasks.slice(0, 5)) {
      parts.push(`${tk.title}, ${PRIORITY_SPOKEN[tk.priority] || 'priorità media'}.`);
    }
  }

  const pinned = (snap.recentNotes || []).filter((n) => n.pinned);
  if (pinned.length > 0) {
    parts.push(
      `Note fissate in evidenza: ${pinned
        .map((n) => `${n.title}. ${(n.content || '').slice(0, 160)}`)
        .join('. ')}.`
    );
  }

  if (Array.isArray(snap.activeProjects) && snap.activeProjects.length > 0) {
    parts.push(
      `Hai ${snap.activeProjects.length} obiettivi in corso: ${snap.activeProjects
        .slice(0, 3)
        .map((p) => `${p.title} al ${p.computedProgress ?? p.manualProgressPct ?? 0} percento`)
        .join(', ')}.`
    );
  }

  if (snap.habitsCompletedToday !== undefined && snap.totalHabits > 0) {
    parts.push(
      `Benessere di oggi: ${snap.habitsCompletedToday} abitudini completate su ${snap.totalHabits}.`
    );
  }

  if (snap.financeMonth) {
    const netEur = (Number(snap.financeMonth.netCents || 0) / 100).toFixed(2).replace('.', ',');
    const expEur = (Number(snap.financeMonth.expenseCents || 0) / 100).toFixed(2).replace('.', ',');
    parts.push(
      `Bilancio del mese: uscite ${expEur} euro, saldo netto ${netEur} euro.`
    );
  }

  return parts.join(' ');
}

export function buildFinanceSummarySpeechText(analytics) {
  if (!analytics) return '';
  const toEur = (c) => `${(Number(c || 0) / 100).toFixed(2).replace('.', ',')} euro`;
  const parts = [
    `Riepilogo finanziario di ${analytics.monthLabel}.`,
    `Entrate del mese: ${toEur(analytics.monthIncomeCents)}.`,
    `Uscite del mese: ${toEur(analytics.monthExpenseCents)}.`,
    `Bilancio netto mensile: ${toEur(analytics.monthNetCents)}.`,
    `Bilancio netto annuale ${analytics.year}: ${toEur(analytics.yearNetCents)}.`
  ];
  if (analytics.byCategory.length > 0) {
    const top = analytics.byCategory[0];
    parts.push(`Voce di spesa principale: ${top.name}, con ${toEur(top.amountCents)} (${top.pct} percento).`);
  }
  return parts.join(' ');
}

export function buildTripSpeechText(trip) {
  if (!trip) return '';
  const toEur = (c) => `${(Number(c || 0) / 100).toFixed(2).replace('.', ',')} euro`;
  const parts = [`Viaggio: ${trip.title}.`];
  if (trip.destination) parts.push(`Destinazione: ${trip.destination}.`);
  if (trip.startDate && trip.endDate) {
    parts.push(`Dal ${formatDateIT(trip.startDate, 'full')} al ${formatDateIT(trip.endDate, 'full')}.`);
  }
  if (trip.budgetCents > 0) {
    parts.push(`Budget previsto: ${toEur(trip.budgetCents)}, spesi ${toEur(trip.spentCents || 0)}.`);
  }
  if (trip.bookingsText) parts.push(`Prenotazioni: ${trip.bookingsText}.`);
  if (trip.itineraryText) parts.push(`Itinerario: ${trip.itineraryText}.`);
  if (trip.notes) parts.push(`Note e documenti: ${trip.notes}.`);
  return parts.join(' ');
}

export function buildDocumentSpeechText(doc, categoryName = '') {
  if (!doc) return '';
  const parts = [`Documento in archivio: ${doc.title}.`];
  if (categoryName) parts.push(`Categoria ${categoryName}.`);
  if (doc.fileName) parts.push(`File allegato: ${doc.fileName}.`);
  if (doc.description) parts.push(`Note descrittive: ${doc.description}.`);
  return parts.join(' ');
}

export function buildProjectSpeechText(project, categoryName = '') {
  if (!project) return '';
  const pct = Number(project.computedProgress ?? project.manualProgressPct ?? 0);
  const parts = [`Obiettivo: ${project.title}. Avanzamento ${pct} percento.`];
  if (categoryName) parts.push(`Categoria ${categoryName}.`);
  if (project.deadline) parts.push(`Scadenza: ${formatDateIT(project.deadline, 'full')}.`);
  if (project.description) parts.push(`Descrizione: ${project.description}.`);
  return parts.join(' ');
}

export function buildDiarySpeechText(entry) {
  if (!entry) return '';
  const parts = [`Pagina di diario di ${formatDateIT(entry.date, 'full')}.`];
  if (entry.moodLabel) parts.push(`Stato d'animo: ${entry.moodLabel}.`);
  if (entry.title && entry.title !== 'Nota senza titolo') parts.push(`${entry.title}.`);
  if (entry.content) parts.push(entry.content);
  return parts.join(' ');
}

export function buildHabitsSummarySpeechText(dateYMD, habitItems = []) {
  const parts = [`Riepilogo abitudini e benessere di ${formatDateIT(dateYMD, 'full')}.`];
  if (habitItems.length === 0) {
    parts.push('Nessuna abitudine configurata.');
    return parts.join(' ');
  }
  for (const item of habitItems) {
    parts.push(
      `${item.name}: ${item.todayValue} su ${item.dailyTarget} ${item.unit}.`
    );
  }
  return parts.join(' ');
}

/* ==================== SINTESI VOCALE (TTS) ==================== */

function renderFloatingSpeechBar(label = 'Lettura vocale in corso...') {
  removeFloatingSpeechBar();
  const bar = document.createElement('div');
  bar.id = 'mdp-speech-bar';
  bar.className = 'speech-floating-bar';
  bar.setAttribute('role', 'status');

  const textSpan = document.createElement('span');
  textSpan.className = 'speech-floating-text';
  textSpan.textContent = `🔊 ${label}`;

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'btn btn-danger btn-sm';
  stopBtn.textContent = '⏹ Ferma';
  stopBtn.addEventListener('click', () => stopSpeaking());

  bar.append(textSpan, stopBtn);
  document.body.appendChild(bar);
}

function removeFloatingSpeechBar() {
  document.getElementById('mdp-speech-bar')?.remove();
}

function updateSpeakButtonsUI() {
  document.querySelectorAll('[data-speak-id]').forEach((btn) => {
    const isActive = Boolean(activeSpeakingId && btn.dataset.speakId === activeSpeakingId);
    btn.classList.toggle('voice-active', isActive);
  });
}

export function stopSpeaking() {
  speechCancelled = true;
  speechQueue = [];
  activeSpeakingId = null;
  if (isTTSSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
  removeFloatingSpeechBar();
  updateSpeakButtonsUI();
}

export function speakText(text, { id = 'custom', label = 'Lettura vocale in corso' } = {}) {
  if (!isTTSSupported()) {
    showToast('La lettura vocale non è supportata su questo browser.', 'warning');
    return false;
  }

  // Se si clicca di nuovo sullo stesso elemento mentre parla, interrompe (toggle)
  if (activeSpeakingId && activeSpeakingId === id) {
    stopSpeaking();
    return false;
  }

  // Ferma eventuale dettatura aperta per evitare che il microfono catturi la voce sintetizzata
  stopDictation();
  stopSpeaking();

  const chunks = splitTextIntoSpeechChunks(text);
  if (chunks.length === 0) {
    showToast('Nessun testo da leggere.', 'warning');
    return false;
  }

  speechCancelled = false;
  activeSpeakingId = id;
  speechQueue = [...chunks];
  renderFloatingSpeechBar(label);
  updateSpeakButtonsUI();

  const prefs = getVoicePrefs();
  const voices = getAvailableItalianVoices();
  const chosenVoice =
    voices.find((v) => v.voiceURI === prefs.voiceURI) ||
    voices.find((v) => String(v.lang || '').toLowerCase().startsWith('it')) ||
    null;

  const playNext = () => {
    if (speechCancelled || speechQueue.length === 0) {
      if (!speechCancelled) {
        activeSpeakingId = null;
        removeFloatingSpeechBar();
        updateSpeakButtonsUI();
      }
      return;
    }

    const piece = speechQueue.shift();
    const utterance = new window.SpeechSynthesisUtterance(piece);
    utterance.lang = chosenVoice?.lang || 'it-IT';
    if (chosenVoice) utterance.voice = chosenVoice;
    utterance.rate = prefs.rate;

    utterance.onend = () => {
      if (!speechCancelled) playNext();
    };

    utterance.onerror = (ev) => {
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      stopSpeaking();
      showToast('Impossibile riprodurre la voce selezionata.', 'error');
    };

    window.speechSynthesis.speak(utterance);
  };

  playNext();
  return true;
}

/* ==================== DETTATURA VOCALE (STT) ==================== */

export function stopDictation() {
  if (activeRecognition) {
    try {
      activeRecognition.onend = null;
      activeRecognition.stop();
    } catch (_) {}
    activeRecognition = null;
  }
  if (activeDictationBtn) {
    activeDictationBtn.classList.remove('dictating');
    activeDictationBtn.textContent = '🎙️ Detta';
    activeDictationBtn.setAttribute('aria-pressed', 'false');
  }
  if (activeDictationStatusEl) {
    activeDictationStatusEl.textContent = '';
  }
  activeDictationTarget = null;
  activeDictationBtn = null;
  activeDictationStatusEl = null;
}

export function toggleDictationForInput(inputEl, buttonEl, statusEl = null) {
  if (!inputEl) return;

  if (activeRecognition && activeDictationTarget === inputEl) {
    stopDictation();
    return;
  }

  stopSpeaking();
  stopDictation();

  if (!isDictationSupported()) {
    showToast(
      'Dettatura diretta disponibile su Chrome ed Edge. Su Windows puoi anche premere Win + H (o usare il microfono della tastiera su smartphone).',
      'warning',
      5200
    );
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new SpeechRec();
  recognition.lang = 'it-IT';
  recognition.continuous = true;
  recognition.interimResults = true;

  activeRecognition = recognition;
  activeDictationTarget = inputEl;
  activeDictationBtn = buttonEl;
  activeDictationStatusEl = statusEl;

  if (buttonEl) {
    buttonEl.classList.add('dictating');
    buttonEl.textContent = '🔴 Ferma dettatura';
    buttonEl.setAttribute('aria-pressed', 'true');
  }
  if (statusEl) {
    statusEl.textContent = 'In ascolto in italiano... parla pure.';
  }
  inputEl.focus();

  recognition.onresult = (event) => {
    let interimTranscript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const transcript = res[0]?.transcript || '';
      if (res.isFinal) {
        const prevVal = inputEl.value;
        const prevCursor =
          typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : prevVal.length;
        const { value, cursor } = insertDictatedText(
          prevVal,
          inputEl.selectionStart,
          inputEl.selectionEnd,
          transcript
        );
        if (value !== prevVal) {
          lastDictationUndoMap.set(inputEl, { value: prevVal, cursor: prevCursor });
          const undoBtn = document.querySelector(`[data-undo-dictate-for="${inputEl.id}"]`);
          if (undoBtn) undoBtn.hidden = false;
        }
        inputEl.value = value;
        try {
          inputEl.setSelectionRange(cursor, cursor);
        } catch (_) {}
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        interimTranscript += transcript;
      }
    }

    if (statusEl) {
      statusEl.textContent = interimTranscript
        ? `🎙️ "${interimTranscript.trim()}..."`
        : 'In ascolto... (puoi dire "virgola", "punto", "a capo")';
    }
  };

  recognition.onerror = (event) => {
    const code = event.error;
    stopDictation();
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      showToast('Accesso al microfono negato. Consenti il microfono nel browser.', 'error', 4500);
    } else if (code === 'network') {
      showToast(
        'Il motore di dettatura del browser richiede Internet. Offline usa Win + H o il microfono della tastiera.',
        'warning',
        5000
      );
    } else if (code === 'audio-capture') {
      showToast('Nessun microfono rilevato sul dispositivo.', 'error');
    } else if (code !== 'no-speech' && code !== 'aborted') {
      showToast(`Dettatura interrotta (${code}).`, 'warning');
    }
  };

  recognition.onend = () => {
    stopDictation();
  };

  try {
    recognition.start();
  } catch (_) {
    stopDictation();
    showToast('Impossibile avviare il microfono.', 'error');
  }
}

export function stopAllVoiceActivity() {
  stopDictation();
  stopSpeaking();
}

/* ==================== HELPER UI PER CAMPI DI TESTO ==================== */

export function renderVoiceFieldControls(targetInputId, { showListen = true } = {}) {
  return `
    <span class="voice-field-actions">
      <button type="button" class="btn-voice-chip" data-dictate-for="${targetInputId}" aria-pressed="false" title="Detta con la voce in italiano">🎙️ Detta</button>
      <button type="button" class="btn-voice-chip" data-undo-dictate-for="${targetInputId}" hidden title="Annulla l'ultima frase dettata">↶ Annulla frase</button>
      ${
        showListen
          ? `<button type="button" class="btn-voice-chip" data-listen-for="${targetInputId}" data-speak-id="field-${targetInputId}" title="Ascolta il testo di questo campo">🔊 Ascolta</button>`
          : ''
      }
    </span>
  `;
}

export function bindVoiceFieldControls(rootEl) {
  if (!rootEl) return;

  rootEl.querySelectorAll('[data-dictate-for]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.dictateFor;
      const inputEl = rootEl.querySelector(`#${targetId}`);
      const statusEl = rootEl.querySelector(`[data-voice-status="${targetId}"]`);
      toggleDictationForInput(inputEl, btn, statusEl);
    });
  });

  rootEl.querySelectorAll('[data-undo-dictate-for]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.undoDictateFor;
      const inputEl = rootEl.querySelector(`#${targetId}`);
      if (undoLastDictation(inputEl)) {
        btn.hidden = true;
        showToast('Ultima frase dettata annullata.', 'info');
      }
    });
  });

  rootEl.querySelectorAll('[data-listen-for]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.listenFor;
      const inputEl = rootEl.querySelector(`#${targetId}`);
      if (!inputEl) return;
      speakText(inputEl.value, {
        id: `field-${targetId}`,
        label: 'Lettura del testo inserito'
      });
    });
  });
}

// Ferma automaticamente microfono o lettura se l'utente cambia pagina
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    stopAllVoiceActivity();
  });
  if (isTTSSupported() && 'onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {});
  }
}

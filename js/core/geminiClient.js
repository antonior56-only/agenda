/**
 * Client opzionale per Google Gemini API (chiave API personale salvata localmente).
 * L'app funziona completamente offline senza chiave; le funzioni AI si attivano solo se l'utente configura la propria chiave.
 */

const LS_GEMINI_KEY = 'mdp_gemini_api_key_v1';
const LS_GEMINI_MODEL = 'mdp_gemini_model_v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export function getGeminiApiKey() {
  try {
    return (localStorage.getItem(LS_GEMINI_KEY) || '').trim();
  } catch (_) {
    return '';
  }
}

export function hasGeminiApiKey() {
  return getGeminiApiKey().length > 10;
}

export function saveGeminiApiKey(rawKey) {
  const cleaned = String(rawKey || '').trim();
  try {
    if (cleaned) localStorage.setItem(LS_GEMINI_KEY, cleaned);
    else localStorage.removeItem(LS_GEMINI_KEY);
  } catch (_) {}
  return cleaned;
}

export function clearGeminiApiKey() {
  try {
    localStorage.removeItem(LS_GEMINI_KEY);
  } catch (_) {}
}

export function getGeminiModel() {
  try {
    return (localStorage.getItem(LS_GEMINI_MODEL) || '').trim() || DEFAULT_GEMINI_MODEL;
  } catch (_) {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function saveGeminiModel(model) {
  const clean = String(model || '').trim() || DEFAULT_GEMINI_MODEL;
  try {
    localStorage.setItem(LS_GEMINI_MODEL, clean);
  } catch (_) {}
  return clean;
}

function extractJsonFromText(raw) {
  const s = String(raw || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  return JSON.parse(candidate);
}

export async function callGeminiGenerate({ prompt, systemInstruction = '', jsonMode = false } = {}) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Configura prima la tua chiave API Gemini in «Backup e Opzioni».');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Le funzioni AI Gemini richiedono una connessione Internet attiva.');
  }

  const model = getGeminiModel();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const body = {
    contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
    generationConfig: {
      temperature: 0.25,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {})
    }
  };
  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) detail = errJson.error.message;
    } catch (_) {}
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(`Chiave API Gemini non valida o non autorizzata (${detail}).`);
    }
    throw new Error(`Errore servizio Gemini: ${detail}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n').trim();
  if (!text) {
    throw new Error('Gemini non ha restituito alcun contenuto.');
  }
  return text;
}

export async function aiOrganizeNote({ title = '', content = '' }) {
  const raw = await callGeminiGenerate({
    systemInstruction:
      'Sei un assistente personale italiano. Riordina appunti grezzi senza inventare mai fatti, date o importi non presenti nel testo. Rispondi solo in JSON valido.',
    prompt: `Riordina questa nota in italiano e restituisci un JSON con questa struttura esatta:
{
  "title": "titolo chiaro e sintetico",
  "cleanContent": "testo riordinato in paragrafi o elenco puntato chiaro",
  "tags": ["tag1", "tag2"],
  "checklistItems": ["eventuale azione concreta 1", "eventuale azione concreta 2"]
}

Titolo attuale: ${title || '(nessuno)'}
Contenuto:
${content}`,
    jsonMode: true
  });
  return extractJsonFromText(raw);
}

export async function aiAnalyzeMeeting({ title = '', date = '', participants = '', content = '' }) {
  const raw = await callGeminiGenerate({
    systemInstruction:
      'Sei un assistente per verbali di riunione in italiano. Non inventare mai informazioni assenti negli appunti. Rispondi solo in JSON valido.',
    prompt: `Analizza questi appunti di riunione e restituisci un JSON con questa struttura esatta:
{
  "summary": "riepilogo sintetico della riunione (3-5 righe)",
  "decisions": "decisioni prese, una per riga",
  "actions": "azioni da fare con eventuale responsabile/scadenza se presenti, una per riga",
  "followUpEmail": "bozza di email professionale di riepilogo in italiano pronta da inviare ai partecipanti"
}

Titolo riunione: ${title || '(senza titolo)'}
Data: ${date || '(non indicata)'}
Partecipanti: ${participants || '(non indicati)'}
Appunti / Trascrizione:
${content}`,
    jsonMode: true
  });
  return extractJsonFromText(raw);
}

export async function aiAskAcrossNotes(question, notesList = []) {
  const activeSlice = notesList.slice(0, 15);
  const contextText = activeSlice
    .map((n, idx) => {
      const meta = n.meetingMeta
        ? ` [Riunione ${n.meetingMeta.date || ''} · Partecipanti: ${n.meetingMeta.participants || '-'}]`
        : '';
      const body = [
        n.content || '',
        n.meetingMeta?.decisions ? `Decisioni: ${n.meetingMeta.decisions}` : '',
        n.meetingMeta?.actions ? `Azioni: ${n.meetingMeta.actions}` : ''
      ]
        .filter(Boolean)
        .join('\n');
      return `--- NOTA ${idx + 1}: "${n.title}"${meta} ---\n${body.slice(0, 1800)}`;
    })
    .join('\n\n');

  return callGeminiGenerate({
    systemInstruction:
      'Rispondi in italiano basandoti ESCLUSIVAMENTE sulle note fornite. Cita sempre il titolo della nota da cui prendi l’informazione. Se l’informazione non è presente nelle note, dillo chiaramente senza inventare.',
    prompt: `Domanda dell'utente: ${question}\n\nNote disponibili (${activeSlice.length}):\n${contextText}`,
    jsonMode: false
  });
}

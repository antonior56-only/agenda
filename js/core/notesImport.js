import { generateUUID } from './utils.js';

/**
 * Parser per importazione note da Google Keep (Takeout .json) e Samsung Notes (.txt).
 * Modulo puro e testabile.
 */

export function normalizeTagsList(rawTags) {
  const arr = Array.isArray(rawTags)
    ? rawTags
    : String(rawTags || '')
        .split(/[,;#\n]+/)
        .map((t) => t.trim());
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    const clean = String(raw || '')
      .replace(/^#+/, '')
      .trim()
      .slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Converte un file JSON di Google Keep Takeout in un oggetto nota per My Digital Planner.
 */
export function parseGoogleKeepJSON(jsonText, fileName = '') {
  let obj;
  try {
    obj = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  } catch (_) {
    return null;
  }

  if (!obj || typeof obj !== 'object') return null;

  const isChecklist = Array.isArray(obj.listContent) && obj.listContent.length > 0;
  const checklistItems = isChecklist
    ? obj.listContent
        .map((row) => ({
          id: generateUUID(),
          text: String(row?.text || '').trim(),
          checked: Boolean(row?.isChecked)
        }))
        .filter((row) => row.text.length > 0)
    : [];

  const textContent = String(obj.textContent || '').trim();
  const fallbackTitle = String(fileName || '')
    .replace(/\.json$/i, '')
    .replace(/^\d{4}-\d{2}-\d{2}T[\d_:.+-]+$/, '')
    .trim();

  const title =
    String(obj.title || '').trim() ||
    fallbackTitle ||
    (textContent ? textContent.split(/\r?\n/)[0].slice(0, 60) : '') ||
    (checklistItems[0]?.text?.slice(0, 60) || 'Nota Google Keep');

  if (!textContent && checklistItems.length === 0 && !obj.title) {
    return null;
  }

  const labels = Array.isArray(obj.labels)
    ? obj.labels.map((l) => l?.name || l).filter(Boolean)
    : [];

  const createdMs = Number(obj.createdTimestampUsec || 0) / 1000;
  const editedMs = Number(obj.userEditedTimestampUsec || 0) / 1000;

  return {
    type: 'note',
    noteKind: isChecklist ? 'checklist' : 'note',
    title: title.slice(0, 160),
    content: isChecklist
      ? checklistItems.map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n')
      : textContent,
    checklistItems,
    tags: normalizeTagsList([...labels, 'Google Keep']),
    pinned: Boolean(obj.isPinned),
    archived: Boolean(obj.isArchived),
    trashed: Boolean(obj.isTrashed),
    importedFrom: 'google-keep',
    createdAt: createdMs > 0 ? new Date(createdMs).toISOString() : undefined,
    updatedAt: editedMs > 0 ? new Date(editedMs).toISOString() : undefined
  };
}

/**
 * Converte un file .txt esportato da Samsung Notes in nota di testo o checklist.
 */
export function parseSamsungNotesTxt(rawText, fileName = '') {
  const text = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!text) return null;

  const baseTitle = String(fileName || '')
    .replace(/\.txt$/i, '')
    .trim();

  const lines = text.split('\n');
  const checkboxRe = /^(?:[-*•]\s*)?(\[[ xX✓✔]\]|[☐☑☒□■✓✔])\s*(.+)$/;
  const checklistItems = [];
  let nonCheckLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(checkboxRe);
    if (m) {
      const marker = m[1];
      const checked = /x|✓|✔|☑|☒|■/i.test(marker);
      checklistItems.push({
        id: generateUUID(),
        text: m[2].trim(),
        checked
      });
    } else {
      nonCheckLines++;
    }
  }

  const isChecklist = checklistItems.length > 0 && checklistItems.length >= nonCheckLines;
  const title =
    baseTitle ||
    (lines[0] ? lines[0].replace(checkboxRe, '$2').trim().slice(0, 80) : 'Nota Samsung Notes');

  return {
    type: 'note',
    noteKind: isChecklist ? 'checklist' : 'note',
    title: title.slice(0, 160),
    content: isChecklist
      ? checklistItems.map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`).join('\n')
      : text,
    checklistItems: isChecklist ? checklistItems : [],
    tags: ['Samsung Notes'],
    pinned: false,
    archived: false,
    trashed: false,
    importedFrom: 'samsung-notes'
  };
}

// F7.1 · Búsqueda determinista para la paleta y los directorios: insensible a acentos, mayúsculas y espacios repetidos, igual
// en ES y EN. Sin red: solo ordena lo que ya está cargado. El orden es estable (puntuación, grupo, etiqueta, identificador).

export const SEARCH_MIN_CHARS = 2;

/** Texto comparable: sin diacríticos (á→a, ñ→n, ü→u), en minúsculas y con los espacios colapsados. */
export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Términos de una consulta normalizada (vacía si no llega al mínimo de caracteres útiles). */
export function queryTerms(query, min = SEARCH_MIN_CHARS) {
  const normalized = normalizeSearchText(query);
  if (normalized.replace(/\s/g, '').length < min) return [];
  return normalized.split(' ').filter(Boolean);
}

/** ¿Contiene el texto la consulta? (mismo criterio que la paleta; útil para filtros simples). */
export function matchesSearch(text, query) {
  const terms = queryTerms(query, 1);
  if (!terms.length) return true;
  const haystack = normalizeSearchText(text);
  return terms.every((term) => haystack.includes(term));
}

const words = (text) => text.split(/[\s·,.;:/()\-–—]+/).filter(Boolean);

/**
 * Puntuación de una entrada (menor es mejor) o null si no coincide. Cada término debe aparecer en la etiqueta o en las
 * palabras clave. 0: etiqueta idéntica · 1: la etiqueta empieza por la consulta · 2: todos los términos empiezan una palabra de
 * la etiqueta · 3: todos están en la etiqueta · 4: alguno solo en las palabras clave.
 */
export function scoreEntry(label, keywords, terms) {
  if (!terms.length) return null;
  const text = normalizeSearchText(label);
  const extra = normalizeSearchText((keywords || []).join(' '));
  const query = terms.join(' ');
  let inLabel = 0;
  let prefixes = 0;
  const labelWords = words(text);
  for (const term of terms) {
    const labelHit = text.includes(term);
    if (!labelHit && !extra.includes(term)) return null;
    if (labelHit) inLabel += 1;
    if (labelWords.some((word) => word.startsWith(term))) prefixes += 1;
  }
  if (text === query) return 0;
  if (text.startsWith(query)) return 1;
  if (prefixes === terms.length) return 2;
  if (inLabel === terms.length) return 3;
  return 4;
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/**
 * Ordena entradas `{ id, group, label, keywords }` para una consulta. `groupOrder` fija el orden entre grupos con la misma
 * puntuación. Devuelve [] por debajo del mínimo de caracteres.
 */
export function rankEntries(entries, query, { min = SEARCH_MIN_CHARS, limit = 40, groupOrder = [] } = {}) {
  const terms = queryTerms(query, min);
  if (!terms.length) return [];
  const groupRank = (group) => {
    const index = groupOrder.indexOf(group);
    return index < 0 ? groupOrder.length : index;
  };
  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry.label, entry.keywords, terms) }))
    .filter((item) => item.score !== null)
    .sort((a, b) => a.score - b.score
      || groupRank(a.entry.group) - groupRank(b.entry.group)
      || collator.compare(a.entry.label, b.entry.label)
      || collator.compare(a.entry.hint || '', b.entry.hint || '')
      || String(a.entry.id).localeCompare(String(b.entry.id)))
    .slice(0, limit)
    .map((item) => item.entry);
}

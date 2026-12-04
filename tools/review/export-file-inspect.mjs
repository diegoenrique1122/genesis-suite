// Inspector ESTRUCTURAL y redactado de exportaciones PDF/Excel descargadas desde Genesis OS.
//
// Comprueba firma real y apertura; cuenta páginas, hojas y filas; cuenta formatos de fecha, marcadores de idioma y
// unidades. No imprime valores de celdas, textos del PDF, nombres de archivo ni rutas: cada archivo se identifica por
// su posición, extensión, tamaño y un prefijo sha256. Los encabezados de las hojas (constantes del código) se muestran
// solo si no parecen datos personales. No copia, mueve ni borra los archivos.
//
// Uso: node tools/review/export-file-inspect.mjs <archivo> [<archivo> ...] [--json <salida.json>]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { inflateSync } from 'node:zlib';

const ES = ['Fecha', 'Peso', 'Rutina', 'Serie', 'Series', 'Repeticiones', 'Nutrición', 'Nutricion', 'Perfil', 'Disciplina', 'Resumen',
  'Comida', 'Día', 'Sesiones', 'Ejercicio', 'Cumplimiento', 'Recuperación', 'Alcance', 'Concepto', 'Detalle', 'Telemetría',
  'Auditoría', 'Exportado', 'Unidad', 'Atleta', 'Calendario', 'Sueño', 'Grupo', 'Estado', 'Carga'];
const EN = ['Date', 'Weight', 'Routine', 'Set', 'Sets', 'Reps', 'Repetitions', 'Nutrition', 'Profile', 'Discipline', 'Summary',
  'Meal', 'Day', 'Sessions', 'Exercise', 'Compliance', 'Recovery', 'Scope', 'Concept', 'Detail', 'Telemetry', 'Audit',
  'Exported', 'Unit', 'Athlete', 'Calendar', 'Sleep', 'Group', 'Status', 'Load'];
const KNOWN_TITLES = ['HISTORIAL Y CUMPLIMIENTO', 'CALENDARIO NUTRICIONAL VIP', 'CALENDARIO NUTRICIONAL HEREDADO'];

const wordCount = (texts, words) => {
  const res = words.map((word) => new RegExp(`(^|[^\\p{L}])${word}(?![\\p{L}])`, 'u'));
  return texts.reduce((sum, text) => sum + res.filter((re) => re.test(text)).length, 0);
};

export function dateFormats(texts) {
  const out = { iso: 0, 'd/m/a': 0, 'm/d/a': 0, 'ambigua d/m o m/d': 0 };
  for (const text of texts) {
    out.iso += (text.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []).length;
    for (const [, a, b] of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/\d{2,4}\b/g)) {
      if (Number(a) > 12) out['d/m/a'] += 1;
      else if (Number(b) > 12) out['m/d/a'] += 1;
      else out['ambigua d/m o m/d'] += 1;
    }
  }
  return out;
}

export function unitCounts(texts) {
  const out = { kg: 0, lb: 0 };
  for (const text of texts) {
    out.kg += (text.match(/(^|[^\p{L}])kg(?![\p{L}])/gu) || []).length;
    out.lb += (text.match(/(^|[^\p{L}])lbs?(?![\p{L}])/gu) || []).length;
  }
  return out;
}

// Un encabezado se muestra solo si parece una etiqueta del código: sin @, sin cifras largas y corto.
export const safeHeader = (value) => {
  const text = String(value ?? '').trim();
  if (!text || text.length > 48 || /@|\d{4,}|https?:/i.test(text)) return '<omitido>';
  return text;
};

function decodePdfString(raw) {
  return raw.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (match, code) => {
    if (/^[0-7]+$/.test(code)) return String.fromCharCode(parseInt(code, 8));
    return { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[code];
  });
}

export function pdfTexts(buffer) {
  const latin = buffer.toString('latin1');
  const texts = [];
  for (const match of latin.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const dict = latin.slice(Math.max(0, latin.lastIndexOf('<<', match.index)), match.index);
    let data = Buffer.from(match[1], 'latin1');
    if (/FlateDecode/.test(dict)) {
      try { data = inflateSync(data); } catch { continue; }
    }
    const content = data.toString('latin1');
    for (const token of content.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) texts.push(decodePdfString(token[1]));
    for (const array of content.matchAll(/\[((?:\\.|[^\]])*)\]\s*TJ/g)) {
      texts.push([...array[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((part) => decodePdfString(part[1])).join(''));
    }
  }
  return texts;
}

async function inspectXlsx(buffer) {
  const XLSX = await import('xlsx');
  const book = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const sheets = [];
  const headerTexts = [...book.SheetNames];
  const allTexts = [];
  let dateCells = 0;
  for (const name of book.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: false, defval: null });
    const header = (rows[0] || []).map((cell) => String(cell ?? ''));
    headerTexts.push(...header);
    for (const row of rows) for (const cell of row) if (cell !== null) allTexts.push(String(cell));
    for (const cell of Object.values(book.Sheets[name])) if (cell?.t === 'd') dateCells += 1;
    sheets.push({ hoja: safeHeader(name), filas_de_datos: Math.max(0, rows.length - 1), columnas: header.length, encabezados: header.map(safeHeader) });
  }
  return {
    hojas: sheets,
    idioma_encabezados: { es: wordCount(headerTexts, ES), en: wordCount(headerTexts, EN) },
    unidades_en_encabezados: unitCounts(headerTexts),
    unidades_en_celdas: unitCounts(allTexts),
    fechas_texto: dateFormats(allTexts),
    celdas_tipo_fecha: dateCells,
  };
}

function inspectPdf(buffer) {
  const latin = buffer.toString('latin1');
  const texts = pdfTexts(buffer);
  return {
    paginas: (latin.match(/\/Type\s*\/Page(?![a-z])/g) || []).length,
    fin_pdf: /%%EOF\s*$/.test(latin),
    fragmentos_de_texto: texts.length,
    titulos_conocidos: KNOWN_TITLES.filter((title) => texts.some((text) => text.toUpperCase().includes(title))),
    idioma: { es: wordCount(texts, ES), en: wordCount(texts, EN) },
    unidades: unitCounts(texts),
    fechas: dateFormats(texts),
  };
}

export async function inspectFile(path, index) {
  const buffer = readFileSync(path);
  const ext = extname(path).toLowerCase();
  const base = { archivo: `#${index + 1}`, extension: ext, kb: Math.round(buffer.length / 102.4) / 10, sha256: createHash('sha256').update(buffer).digest('hex').slice(0, 12) };
  if (ext === '.pdf') {
    const firma = buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    return { ...base, firma_valida: firma, ...(firma ? inspectPdf(buffer) : {}) };
  }
  if (ext === '.xlsx') {
    const firma = buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    if (!firma) return { ...base, firma_valida: false };
    try { return { ...base, firma_valida: true, abre: true, ...(await inspectXlsx(buffer)) }; } catch (error) { return { ...base, firma_valida: true, abre: false, error: error.message.slice(0, 120) }; }
  }
  return { ...base, error: 'extensión no admitida (solo .pdf y .xlsx)' };
}

async function main() {
  const args = process.argv.slice(2);
  const jsonAt = args.indexOf('--json');
  const jsonOut = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : null;
  if (!args.length) throw new Error('Indica al menos un archivo .pdf o .xlsx');
  const results = [];
  for (const [index, path] of args.entries()) results.push(await inspectFile(path, index));
  const text = JSON.stringify(results, null, 2);
  console.log(text);
  if (jsonOut) writeFileSync(jsonOut, text + '\n');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/review/export-file-inspect.mjs')) {
  main().catch((error) => { console.error(`ERROR ${error.message}`); process.exit(1); });
}

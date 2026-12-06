// F6.4 · ZIP sin compresión (método STORE) con CRC-32, sin dependencias, y verificación completa del archivo generado:
// cabeceras locales, directorio central, registro final, tamaños y CRC de cada entrada recalculado sobre los bytes del ZIP.
// Las fotos ya vienen comprimidas (WebP/JPEG): STORE no pierde nada y el archivo se abre con cualquier herramienta estándar.
// Un ZIP es solo una copia: por sí solo no autoriza ni provoca ningún borrado.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(Date.UTC(2026, 0, 1));
  const year = Math.min(Math.max(d.getUTCFullYear(), 1980), 2107);
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** Nombres seguros: relativos, sin «..», sin barras iniciales ni caracteres de control. */
export function isSafeZipName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 200 && !name.startsWith('/') && !name.includes('\\')
    && !name.split('/').some((part) => part === '' || part === '.' || part === '..') && ![...name].some((ch) => ch.charCodeAt(0) < 0x20);
}

/** entries: [{ name, bytes: Uint8Array, date? }] → Uint8Array (ZIP STORE, nombres UTF-8). */
export function buildStoreZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_ENTRIES) throw new Error('ZIP_ENTRIES_INVALID');
  const names = new Set();
  const prepared = entries.map((entry) => {
    if (!isSafeZipName(entry?.name) || names.has(entry.name) || !(entry.bytes instanceof Uint8Array)) throw new Error('ZIP_ENTRY_INVALID');
    names.add(entry.name);
    return { name: encoder.encode(entry.name), bytes: entry.bytes, crc: crc32(entry.bytes), stamp: dosDateTime(entry.date) };
  });
  const localSize = prepared.reduce((sum, e) => sum + 30 + e.name.length + e.bytes.length, 0);
  const centralSize = prepared.reduce((sum, e) => sum + 46 + e.name.length, 0);
  if (localSize + centralSize + 22 > MAX_BYTES) throw new Error('ZIP_TOO_LARGE');
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let offset = 0;
  const offsets = [];
  for (const e of prepared) {
    offsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // versión necesaria 2.0
    view.setUint16(offset + 6, 0x0800, true); // nombres en UTF-8
    view.setUint16(offset + 8, 0, true); // STORE
    view.setUint16(offset + 10, e.stamp.time, true);
    view.setUint16(offset + 12, e.stamp.date, true);
    view.setUint32(offset + 14, e.crc, true);
    view.setUint32(offset + 18, e.bytes.length, true);
    view.setUint32(offset + 22, e.bytes.length, true);
    view.setUint16(offset + 26, e.name.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(e.name, offset + 30);
    out.set(e.bytes, offset + 30 + e.name.length);
    offset += 30 + e.name.length + e.bytes.length;
  }
  const centralStart = offset;
  prepared.forEach((e, i) => {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, e.stamp.time, true);
    view.setUint16(offset + 14, e.stamp.date, true);
    view.setUint32(offset + 16, e.crc, true);
    view.setUint32(offset + 20, e.bytes.length, true);
    view.setUint32(offset + 24, e.bytes.length, true);
    view.setUint16(offset + 28, e.name.length, true);
    // extra, comentario, disco, atributos internos y externos = 0
    view.setUint32(offset + 42, offsets[i], true);
    out.set(e.name, offset + 46);
    offset += 46 + e.name.length;
  });
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, offset - centralStart, true);
  view.setUint32(offset + 16, centralStart, true);
  return out;
}

/**
 * Lee el ZIP desde el registro final, recorre el directorio central, comprueba cada cabecera local y recalcula el CRC de cada
 * entrada. Con `expected` ([{ name, size, crc }]) exige exactamente esas entradas. Devuelve { ok, entries, error }.
 */
export function verifyStoreZip(bytes, expected = null) {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) return { ok: false, error: 'ZIP_TRUNCATED' };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    if (view.getUint32(end, true) !== 0x06054b50) return { ok: false, error: 'ZIP_END_MISSING' };
    const count = view.getUint16(end + 10, true);
    const centralSize = view.getUint32(end + 12, true);
    const centralStart = view.getUint32(end + 16, true);
    if (centralStart + centralSize !== end || view.getUint16(end + 8, true) !== count) return { ok: false, error: 'ZIP_CENTRAL_INVALID' };
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const entries = [];
    let offset = centralStart;
    for (let i = 0; i < count; i += 1) {
      if (view.getUint32(offset, true) !== 0x02014b50) return { ok: false, error: 'ZIP_CENTRAL_ENTRY_INVALID' };
      const method = view.getUint16(offset + 10, true);
      const crc = view.getUint32(offset + 16, true);
      const size = view.getUint32(offset + 20, true);
      const nameLength = view.getUint16(offset + 28, true);
      const skip = view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
      const local = view.getUint32(offset + 42, true);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
      if (method !== 0 || size !== view.getUint32(offset + 24, true) || !isSafeZipName(name)) return { ok: false, error: 'ZIP_ENTRY_UNSUPPORTED' };
      if (view.getUint32(local, true) !== 0x04034b50 || view.getUint32(local + 14, true) !== crc
        || view.getUint32(local + 18, true) !== size || view.getUint16(local + 26, true) !== nameLength) {
        return { ok: false, error: 'ZIP_LOCAL_HEADER_MISMATCH' };
      }
      const dataStart = local + 30 + nameLength + view.getUint16(local + 28, true);
      if (dataStart + size > centralStart) return { ok: false, error: 'ZIP_DATA_OUT_OF_RANGE' };
      if (crc32(bytes.subarray(dataStart, dataStart + size)) !== crc) return { ok: false, error: 'ZIP_CRC_MISMATCH' };
      entries.push({ name, size, crc });
      offset += 46 + nameLength + skip;
    }
    if (offset !== end) return { ok: false, error: 'ZIP_CENTRAL_INVALID' };
    if (expected) {
      const want = new Map(expected.map((e) => [e.name, e]));
      if (want.size !== entries.length || entries.some((e) => !want.has(e.name) || want.get(e.name).size !== e.size
        || (want.get(e.name).crc !== undefined && want.get(e.name).crc !== e.crc))) {
        return { ok: false, error: 'ZIP_CONTENT_MISMATCH', entries };
      }
    }
    return { ok: true, entries };
  } catch {
    return { ok: false, error: 'ZIP_UNREADABLE' };
  }
}

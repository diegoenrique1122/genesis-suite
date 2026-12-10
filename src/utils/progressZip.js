// F6.4 · ZIP opcional de las fotos de evaluación corporal (alta y progreso; nunca comidas). Sin dependencias de red: quien
// llama aporta `fetchBytes` (en la app, URLs firmadas del propio acceso). Se verifica entero antes de ofrecerlo.
// Es una copia: por sí solo no autoriza ni provoca ningún borrado.
import { buildStoreZip, crc32, verifyStoreZip } from './zipStore.js';

const VIEWS = [['front', 'frente'], ['side', 'perfil'], ['back', 'espalda']];
const EXTENSION = /\.(webp|jpe?g|png|heic)$/i;
const validDate = (date) => date instanceof Date && !Number.isNaN(date.getTime());
const isMealPath = (path) => typeof path === 'string' && path.split('/')[1] === 'daily_meals';

/** Entradas del ZIP: alta (semana 0) separada del progreso; nombres estables; sin rutas de comida ni URLs externas. */
export function progressZipEntries(photoSets = []) {
  const entries = [];
  const used = new Set();
  for (const set of [...photoSets].sort((a, b) => (Number(a?.week_number) || 0) - (Number(b?.week_number) || 0))) {
    const week = Number(set?.week_number);
    if (!Number.isInteger(week) || week < 0) continue;
    const folder = week === 0 ? 'alta' : `progreso/semana-${String(week).padStart(2, '0')}`;
    for (const [key, label] of VIEWS) {
      const path = set[`${key}_path`] || set[`${key}_url`];
      if (!path || isMealPath(path) || /^https?:/i.test(path)) continue;
      const extension = (EXTENSION.exec(path)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
      let name = `${folder}/${label}.${extension}`;
      for (let n = 2; used.has(name); n += 1) name = `${folder}/${label}-${n}.${extension}`;
      used.add(name);
      entries.push({ name, path, date: set.uploaded_at ? new Date(set.uploaded_at) : null, week });
    }
  }
  return entries;
}

function manifest(included, missing, generatedAt) {
  const lines = [
    'GENESIS OS · Fotos de evaluación corporal / Body assessment photos',
    `Generado / Generated: ${generatedAt.toISOString()}`,
    '',
    'Este ZIP es una copia. Por sí solo no autoriza ni provoca ningún borrado.',
    'This ZIP is a copy. On its own it does not authorize or trigger any deletion.',
    '',
    'Incluidas / Included (nombre · bytes · CRC-32):',
    ...included.map((e) => `  ${e.name} · ${e.size} · ${e.crc.toString(16).padStart(8, '0')}`),
  ];
  if (missing.length) lines.push('', 'No disponibles / Not available:', ...missing.map((e) => `  ${e.name}`));
  return new TextEncoder().encode(`${lines.join('\r\n')}\r\n`);
}

/** Construye y verifica el ZIP. Lanza si no hay ninguna foto o si la verificación falla (no se ofrece un ZIP dudoso). */
export async function buildProgressZip({ photoSets, fetchBytes, now = new Date(), concurrency = 4 }) {
  if (typeof fetchBytes !== 'function') throw new Error('PROGRESS_ZIP_FETCH_MISSING');
  const planned = progressZipEntries(photoSets);
  if (!planned.length) throw new Error('PROGRESS_ZIP_EMPTY');
  const results = new Array(planned.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, planned.length) }, async () => {
    while (next < planned.length) {
      const index = next++;
      try { results[index] = { ...planned[index], bytes: await fetchBytes(planned[index].path) }; }
      catch { results[index] = { ...planned[index], bytes: null }; }
    }
  }));
  const included = results.filter((e) => e.bytes instanceof Uint8Array && e.bytes.length > 0)
    .map((e) => ({ name: e.name, bytes: e.bytes, date: validDate(e.date) ? e.date : now, size: e.bytes.length, crc: crc32(e.bytes) }));
  const missing = results.filter((e) => !(e.bytes instanceof Uint8Array) || e.bytes.length === 0);
  if (!included.length) throw new Error('PROGRESS_ZIP_NOTHING_AVAILABLE');
  const readme = { name: 'LEEME-README.txt', bytes: manifest(included, missing, now), date: now };
  const entries = [...included, readme];
  const zip = buildStoreZip(entries);
  const verification = verifyStoreZip(zip, entries.map((e) => ({ name: e.name, size: e.bytes.length, crc: crc32(e.bytes) })));
  if (!verification.ok) throw new Error(verification.error || 'PROGRESS_ZIP_VERIFY_FAILED');
  return { zip, included: included.length, missing: missing.length, verification };
}

// F5 · Evidencia saneada para docs/audits/f5-trainerpro/lab a partir de los resultados del laboratorio (.lab/f5, no versionado).
//   node scripts/lab/f5-evidence.mjs suite <entrada.json> <salida.json>      -> suites SQL: id, estado y descripción; el detalle
//                                                                             solo en las comprobaciones que fallan, sin UUID
//   node scripts/lab/f5-evidence.mjs regressions <salida.json> <a.json>...  -> resumen correctas/total por suite
//   node scripts/lab/f5-evidence.mjs copy <entrada.json> <salida.json>       -> copia (ciclos y escala ya no llevan identificadores)
// Nunca copia claves, correos ni identificadores: los resultados de las suites usan cuentas sintéticas que se revierten.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { REPO, fail } from './f0-lib.mjs';

const read = (path) => JSON.parse(readFileSync(resolve(REPO, path), 'utf8'));
const write = (path, value) => writeFileSync(resolve(REPO, path), `${JSON.stringify(value, null, 2)}\n`);
const scrub = (text) => String(text ?? '')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '«uuid»')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '«correo»')
  .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '«token»')
  .slice(0, 300);
const leak = (value) => /eyJ[\w-]{10,}|sb_secret_|sb_publishable_|@example\.test|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  .test(JSON.stringify(value));

const [mode, ...args] = process.argv.slice(2);
if (mode === 'suite') {
  const [input, output] = args;
  const raw = read(input);
  const value = {
    target: raw.target,
    at: raw.at,
    suites: raw.report.map((file) => ({
      file: file.file,
      ms: file.ms,
      passed: file.results.filter((r) => r.ok).length,
      total: file.results.length,
      results: file.results.map((r) => (r.ok
        ? { id: r.id, ok: true, description: r.description }
        : { id: r.id, ok: false, description: r.description, detail: scrub(r.detail) })),
    })),
  };
  if (leak(value)) fail(`${output}: la evidencia contiene identificadores o claves; no se escribe.`);
  write(output, value);
  console.log(`${output}: ${value.suites.map((s) => `${s.file} ${s.passed}/${s.total}`).join(' · ')}`);
} else if (mode === 'regressions') {
  const [output, ...inputs] = args;
  const value = { at: new Date().toISOString(), suites: inputs.map((input) => {
    const raw = read(input);
    const results = raw.report.flatMap((file) => file.results);
    return { source: basename(input), target: raw.target, passed: results.filter((r) => r.ok).length, total: results.length };
  }) };
  write(output, value);
  console.log(`${output}: ${value.suites.map((s) => `${s.source} ${s.passed}/${s.total}`).join(' · ')}`);
} else if (mode === 'copy') {
  const [input, output] = args;
  const value = read(input);
  if (leak(value)) fail(`${input}: contiene identificadores o claves; no se copia.`);
  write(output, value);
  console.log(`${output}: copiado`);
} else {
  fail('uso: f5-evidence.mjs suite|regressions|copy …');
}

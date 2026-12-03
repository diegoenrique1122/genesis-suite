// Deriva entre dos respaldos del MISMO proyecto sin migraciones entre ellos (p. ej. prod-D → prod-E antes de la ventana).
//   node tools/release/compare-backups.mjs <dir anterior> <dir nuevo> [--json <archivo>]
// Exige: mismo ref, huella de catálogo idéntica, historial idéntico y respaldo nuevo sin tablas cambiadas durante el volcado.
// Informa (sin datos personales: solo nombres de tabla y recuentos) qué tablas cambiaron por el uso real entre ambos.
// Un cambio de datos no bloquea por sí solo: el ensayo se repite sobre el respaldo NUEVO, que es el que se compara después.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { arg, fail, readJson } from './release-common.mjs';

const dirs = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--json');
if (dirs.length !== 2) fail('uso: compare-backups.mjs <dir anterior> <dir nuevo> [--json <archivo>]');
const [prevDir, nextDir] = dirs.map((d) => resolve(d));
const load = (dir) => ({
  manifest: readJson(join(dir, 'manifest.json')),
  snap: readJson(join(dir, 'snapshot.json')),
  history: readJson(join(dir, 'history.json')).map((m) => m.version).sort(),
});
const prev = load(prevDir);
const next = load(nextDir);
const tables = [...new Set([...Object.keys(prev.snap.snapshot), ...Object.keys(next.snap.snapshot)])].sort();
const changed = tables
  .filter((t) => JSON.stringify(prev.snap.snapshot[t]) !== JSON.stringify(next.snap.snapshot[t]))
  .map((t) => ({ table: t, rows_before: prev.snap.snapshot[t]?.n ?? null, rows_after: next.snap.snapshot[t]?.n ?? null }));
const checks = {
  mismo_proyecto: prev.manifest.ref === next.manifest.ref,
  catalogo_identico: JSON.stringify(prev.snap.fingerprint) === JSON.stringify(next.snap.fingerprint),
  historial_identico: JSON.stringify(prev.history) === JSON.stringify(next.history),
  volcado_estable: (next.snap.changed_during_backup ?? []).length === 0,
  mismas_tablas: tables.every((t) => t in prev.snap.snapshot && t in next.snap.snapshot),
};
const report = {
  ref: next.manifest.ref,
  previous: { dir: prevDir, finished_at: prev.manifest.finished_at, history: prev.history.length, last: prev.history.at(-1) },
  next: { dir: nextDir, finished_at: next.manifest.finished_at, history: next.history.length, last: next.history.at(-1) },
  tables: tables.length,
  identical_tables: tables.length - changed.length,
  changed,
  checks,
  pass: Object.values(checks).every(Boolean),
};
console.log(`DERIVA ${report.ref}: ${prev.manifest.finished_at} → ${next.manifest.finished_at}`);
console.log(`  historial ${report.previous.history} → ${report.next.history} (último ${report.next.last}) · catálogo ${checks.catalogo_identico ? 'idéntico' : 'DISTINTO'} · tablas ${report.identical_tables}/${report.tables} sin cambios`);
for (const c of changed) console.log(`  datos cambiados por uso: ${c.table} (${c.rows_before} → ${c.rows_after} filas)`);
console.log(`  ${Object.entries(checks).map(([k, v]) => `${k}=${v}`).join(' · ')}`);
console.log(report.pass ? 'RESULTADO: sin deriva de esquema ni historial.' : 'RESULTADO: deriva no prevista — no seguir sin analizarla.');
const out = arg('--json');
if (out) writeFileSync(resolve(out), `${JSON.stringify(report, null, 2)}\n`);
process.exit(report.pass ? 0 : 1);

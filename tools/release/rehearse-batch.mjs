// Ensayo del lote F1–F4 sobre la copia RESTAURADA de un respaldo (laboratorio desechable genesis-restore, Docker).
//   node tools/release/restore-rehearse.mjs --backup <dir>                    (1. restaurar y comparar; deja el laboratorio en marcha)
//   node tools/release/rehearse-batch.mjs --backup <dir> --commit <sha>      (2. este ensayo)
// Pasos: comprueba que el laboratorio es exactamente el respaldo (datos y catálogo); aplica las 9 migraciones en orden desde
// los blobs de Git (sha256 fijado en batch-f1-f4.mjs); mide huella de catálogo e impacto en datos por paso; ejecuta las suites
// SQL acumuladas (F0, alta, F1–F4) en transacciones que se revierten; revierte el lote en orden inverso (cada paso debe volver
// a la huella previa y, al final, a los datos del respaldo) y lo reaplica (mismas huellas). Escribe
// <dir>/expected-fingerprint-f1-f4.json, ligado al commit y al manifiesto del respaldo, que exige el registro en producción.
// Si el lote declara archivos de reversión (batch.revert.archives, p. ej. private.f6_archive_* de F6: una tabla con filas se
// archiva en lugar de eliminarse y reaplicar la recupera), las huellas se comparan sin esos archivos (se eliminan dentro de una
// transacción que se deshace), cada archivo debe ser byte a byte su tabla de origen y tras reaplicar no puede quedar ninguno.
// Si declara filas semilla con marca de tiempo propia (batch.revert.reseeded), esas tablas se comparan al reaplicar sin esa
// columna. Sin declaración, el ensayo es el de siempre.
// Una suite puede declarar un tercer elemento: SQL previo que corre dentro de su misma transacción revertida.
// Nunca escribe en un proyecto alojado. No imprime datos personales (solo nombres de tablas y recuentos).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  FINGERPRINT_SQL, SNAPSHOT_SQL, arg, compareMaps, fail, gitBlob, localJson, psqlContainer, readJson, redact, resolveCommit, sha256, writeJson,
} from './release-common.mjs';
import { selectedBatch } from './batches.mjs';

// Lote: --batch f1-f4 (por defecto) o --batch d13 (tools/release/batches.mjs).
const BATCH = selectedBatch();
const BATCH_F1_F4 = BATCH.migrations;
const BATCH_PREVIOUS = BATCH.previous;
const BATCH_SUITES = BATCH.suites;
const ARCHIVES = BATCH.revert?.archives ?? null;
const RESEEDED = BATCH.revert?.reseeded ?? {};

const LAB = Object.freeze({ id: 'genesis-restore', container: 'supabase_db_genesis-restore' });
const backup = resolve(arg('--backup', { required: true }));
const commit = resolveCommit(arg('--commit', { required: true }));
const started = new Date().toISOString();

// ---------- 0. Respaldo y laboratorio ----------
const manifest = readJson(join(backup, 'manifest.json'));
for (const f of manifest.files) if (sha256(readFileSync(join(backup, f.name))) !== f.sha256) fail(`${f.name} no coincide con el manifiesto.`);
const manifestSha = sha256(readFileSync(join(backup, 'manifest.json')));
const history = readJson(join(backup, 'history.json'));
if (history.length !== BATCH_PREVIOUS.history || history.at(-1).version !== BATCH_PREVIOUS.version) {
  fail(`el historial del respaldo no es el previsto (${history.length}, última ${history.at(-1)?.version}); se esperaba ${BATCH_PREVIOUS.history} hasta ${BATCH_PREVIOUS.version}.`);
}
const present = BATCH_F1_F4.filter((m) => history.some((h) => h.version === m.version || h.name === m.name));
if (present.length) fail(`el respaldo ya registra versiones del lote: ${present.map((m) => m.version).join(', ')}.`);
const label = spawnSync('docker', ['inspect', LAB.container, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}'], { encoding: 'utf8' }).stdout.trim();
if (label !== LAB.id) fail(`el laboratorio ${LAB.id} no está en marcha; ejecuta antes tools/release/restore-rehearse.mjs --backup ${backup}.`);

const run = (sql, what, opts = { single: false, tuples: false }) => {
  const r = psqlContainer(LAB.container, sql, opts);
  if (r.status !== 0) fail(`${what}: ${redact(r.stderr).slice(0, 1200)}`);
  return r;
};
const json = (sql) => localJson(LAB.container, sql);
const PHASE_FP_SQL = `select ${gitBlob(commit, 'scripts/lab/f3-fingerprint.sql').toString('utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const phaseFp = () => {
  const r = run(`${PHASE_FP_SQL};`, 'huella de fase', { single: false, tuples: true });
  return r.stdout.trim().split('\n').filter(Boolean).pop();
};
const state = () => ({ phase: phaseFp(), catalog: json(FINGERPRINT_SQL) });
const sameState = (a, b) => a.phase === b.phase && JSON.stringify(a.catalog) === JSON.stringify(b.catalog);
// Archivos de reversión declarados por el lote que existen ahora (esquema.tabla).
const archiveTables = () => (ARCHIVES ? json(`select json_build_object('t', coalesce(json_agg(n.nspname || '.' || c.relname order by c.relname), '[]'::json))::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = '${ARCHIVES.schema}' and c.relkind = 'r' and c.relname like '${ARCHIVES.prefix.replace(/_/g, '\\_')}%'`).t : []);
// Huella sin los archivos: se eliminan dentro de una transacción que se deshace. Sin CASCADE: un archivo del que dependa otro
// objeto hace fallar el ensayo en lugar de ocultarlo.
const lastLine = (r) => r.stdout.trim().split('\n').filter(Boolean).pop();
const stateWithoutArchives = () => {
  const names = archiveTables();
  if (!names.length) return state();
  const wrap = (sql) => `begin;\ndrop table ${names.join(', ')};\n${sql};\nrollback;`;
  return {
    phase: lastLine(run(wrap(PHASE_FP_SQL), 'huella de fase sin archivos', { single: false, tuples: true })),
    catalog: JSON.parse(lastLine(run(wrap(FINGERPRINT_SQL), 'huella de catálogo sin archivos', { single: false, tuples: true }))),
  };
};
const without = (map, names) => Object.fromEntries(Object.entries(map).filter(([t]) => !names.includes(t)));
// Filas semilla sin su marca de tiempo (recuento y hash de las filas sin las columnas declaradas).
const reseededHash = () => Object.fromEntries(Object.entries(RESEEDED).map(([t, cols]) => {
  const row = `(to_jsonb(x)${cols.map((c) => ` - '${c}'`).join('')})::text`;
  return [t, json(`select json_build_object('n', count(*), 'h', md5(coalesce(string_agg(${row}, ',' order by ${row}), '')))::text from ${t} x`)];
}));
const text = (path, expected, what) => {
  const blob = gitBlob(commit, path);
  const hash = sha256(blob);
  if (hash !== expected) fail(`${what} ${path} en ${commit.slice(0, 12)} no es el texto probado (sha256 ${hash}).`);
  if (blob.includes(0x0d)) fail(`${path} contiene CR.`);
  return blob.toString('utf8');
};
const migrations = BATCH_F1_F4.map((m) => ({ ...m, sql: text(m.path, m.sha256, 'migración'), revertSql: text(m.revert, m.revertSha256, 'reversión') }));

const expected = readJson(join(backup, 'snapshot.json'));
const snapshotBase = json(SNAPSHOT_SQL);
const labDiffs = compareMaps('laboratorio≠respaldo', expected.snapshot, snapshotBase);
const catalogDiffs = compareMaps('catálogo≠respaldo', expected.fingerprint, json(FINGERPRINT_SQL));
if (labDiffs.length || catalogDiffs.length) fail('el laboratorio no es la copia exacta del respaldo; restaura de nuevo antes de ensayar.');
console.log(`ENSAYO ${BATCH.label} · respaldo ${manifest.ref} (${manifest.finished_at}) · commit ${commit.slice(0, 12)} · laboratorio = respaldo (${Object.keys(snapshotBase).length} tablas)`);

// ---------- 1. Aplicación en orden ----------
const base = state();
const steps = [];
let previous = base;
let snapshotPrev = snapshotBase;
for (const m of migrations) {
  const t0 = Date.now();
  run(m.sql, `aplicación de ${m.version} ${m.name}`);
  const after = state();
  const snapshot = json(SNAPSHOT_SQL);
  const changed = Object.keys(snapshot).filter((t) => t in snapshotPrev && JSON.stringify(snapshot[t]) !== JSON.stringify(snapshotPrev[t]))
    .map((t) => ({ table: t, rows_before: Number(snapshotPrev[t].n), rows_after: Number(snapshot[t].n) }));
  const created = Object.keys(snapshot).filter((t) => !(t in snapshotPrev)).map((t) => ({ table: t, rows: Number(snapshot[t].n) }));
  const dropped = Object.keys(snapshotPrev).filter((t) => !(t in snapshot));
  steps.push({ key: m.key, version: m.version, name: m.name, sha256: m.sha256, before: previous, after, ms: Date.now() - t0, data: { changed, created, dropped } });
  console.log(`  ✓ ${m.version} ${m.name} · ${Date.now() - t0} ms · tablas nuevas ${created.length} (${created.reduce((a, c) => a + c.rows, 0)} filas) · tablas con datos cambiados ${changed.length}${changed.length ? ` (${changed.map((c) => `${c.table} ${c.rows_before}→${c.rows_after}`).join(', ')})` : ''}${dropped.length ? ` · tablas retiradas ${dropped.join(', ')}` : ''}`);
  previous = after;
  snapshotPrev = snapshot;
}
const afterAll = previous;
const snapshotAfter = snapshotPrev;
const reseededAfter = reseededHash();

// ---------- 2. Suites acumuladas ----------
const harness = gitBlob(commit, 'supabase/tests/f0/00_harness.sql').toString('utf8');
const emit = gitBlob(commit, 'supabase/tests/f0/99_emit.sql').toString('utf8');
const suites = {};
let failedTotal = 0;
for (const [dir, file, prelude] of BATCH_SUITES) {
  const body = gitBlob(commit, `supabase/tests/${dir}/${file}`).toString('utf8');
  const parts = [...(prelude ? [prelude] : []), ...(dir === 'onboarding' ? [body] : [harness, body, emit])];
  const r = psqlContainer(LAB.container, parts.join('\n'), { single: true, tuples: true });
  const m = `${r.stdout}\n${r.stderr}`.match(/F0_RESULTS_BEGIN([A-Za-z0-9+/=]+)F0_RESULTS_END/);
  if (!m) fail(`suite ${dir}/${file}: sin resultados (${redact(r.stderr).slice(0, 600)})`);
  const results = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  const failed = results.filter((x) => !x.ok);
  for (const x of failed) console.log(`  ✗ ${dir}/${file} ${x.id} ${x.description} → ${redact(x.detail ?? '').slice(0, 300)}`);
  suites[`${dir}/${file}`] = { total: results.length, failed: failed.length, failed_ids: failed.map((x) => x.id) };
  failedTotal += failed.length;
}
const totalTests = Object.values(suites).reduce((a, s) => a + s.total, 0);
const residue = json("select json_build_object('n', (select count(*) from auth.users where email like 'f0-%@example.test' or email like 'qa-%@example.com'))::text").n;
const afterSuites = json(SNAPSHOT_SQL);
const suiteLeak = compareMaps('datos tras suites', snapshotAfter, afterSuites);
console.log(`  ${failedTotal ? '✗' : '✓'} suites: ${totalTests - failedTotal}/${totalTests} · residuos ${residue} · datos tras suites ${suiteLeak.length ? 'DISTINTOS' : 'idénticos'}`);

// ---------- 3. Reversión en orden inverso ----------
const revertChecks = [];
for (const step of [...steps].reverse()) {
  const m = migrations.find((x) => x.key === step.key);
  run(m.revertSql, `reversión de ${m.version}`);
  const now = stateWithoutArchives();
  revertChecks.push({ version: m.version, equals_before: sameState(now, step.before) });
  if (!sameState(now, step.before)) console.log(`  ✗ reversión de ${m.version}: la huella no vuelve al estado previo`);
}
const reverted = stateWithoutArchives();
const snapshotReverted = json(SNAPSHOT_SQL);
// Cada archivo es su tabla de origen (que ya no existe) byte a byte, con los datos que tenía justo antes de revertir.
const archived = archiveTables();
const archiveChecks = archived.map((t) => {
  const source = t.replace(`${ARCHIVES.schema}.${ARCHIVES.prefix}`, `${ARCHIVES.schema}.`);
  const identical = source in afterSuites && !(source in snapshotReverted)
    && JSON.stringify(snapshotReverted[t]) === JSON.stringify(afterSuites[source]);
  if (!identical) console.log(`  ✗ archivo ${t}: no es la tabla ${source} tal como estaba antes de revertir`);
  return { archive: t, source, rows: Number(snapshotReverted[t]?.n ?? -1), identical };
});
if (archived.length) console.log(`  ${archiveChecks.every((a) => a.identical) ? '✓' : '✗'} archivos de la reversión (diseño del lote): ${archiveChecks.map((a) => `${a.archive} (${a.rows} filas)`).join(', ')}`);
const revertDataDiffs = compareMaps('datos tras revertir', snapshotBase, without(snapshotReverted, archived));
console.log(`  ${revertChecks.every((c) => c.equals_before) && sameState(reverted, base) && !revertDataDiffs.length ? '✓' : '✗'} reversión completa: huella = base ${sameState(reverted, base)}${archived.length ? ' (sin los archivos)' : ''} · datos = respaldo ${!revertDataDiffs.length}`);

// ---------- 4. Reaplicación ----------
const reapplyChecks = [];
for (const step of steps) {
  const m = migrations.find((x) => x.key === step.key);
  run(m.sql, `reaplicación de ${m.version}`);
  const now = stateWithoutArchives();
  reapplyChecks.push({ version: m.version, equals_after: sameState(now, step.after) });
  if (!sameState(now, step.after)) console.log(`  ✗ reaplicación de ${m.version}: la huella no es la de la primera aplicación`);
}
const leftover = archiveTables();
if (leftover.length) console.log(`  ✗ archivos que quedan tras reaplicar: ${leftover.join(', ')}`);
const snapshotReapplied = json(SNAPSHOT_SQL);
const reseededNames = Object.keys(RESEEDED);
const reapplyDataDiffs = compareMaps('datos tras reaplicar', without(snapshotAfter, reseededNames), without(snapshotReapplied, reseededNames));
const reseededReapplied = reseededHash();
const reseededDiffs = compareMaps('filas semilla tras reaplicar (sin su marca de tiempo)', reseededAfter, reseededReapplied);
const reapplyOk = reapplyChecks.every((c) => c.equals_after) && !leftover.length && !reapplyDataDiffs.length && !reseededDiffs.length;
console.log(`  ${reapplyOk ? '✓' : '✗'} reaplicación: huellas por paso idénticas ${reapplyChecks.every((c) => c.equals_after)} · datos ${!reapplyDataDiffs.length && !reseededDiffs.length ? 'idénticos' : 'DISTINTOS'}${reseededNames.length ? ` (semillas sin ${Object.entries(RESEEDED).map(([t, c]) => `${t}.${c.join('/')}`).join(', ')})` : ''}${archived.length ? ` · archivos recuperados ${!leftover.length}` : ''}`);

const cycle = {
  revert_each_step_equals_previous: revertChecks.every((c) => c.equals_before),
  revert_all_equals_base: sameState(reverted, base),
  data_after_revert_equals_backup: revertDataDiffs.length === 0,
  revert_archives_identical_to_source: archiveChecks.every((a) => a.identical),
  reapply_each_step_equals_first_apply: reapplyChecks.every((c) => c.equals_after),
  reapply_leaves_no_archives: leftover.length === 0,
  data_after_reapply_equals_first_apply: reapplyDataDiffs.length === 0 && reseededDiffs.length === 0,
  suites_left_no_data: suiteLeak.length === 0,
};
const pass = failedTotal === 0 && Number(residue) === 0 && Object.values(cycle).every(Boolean);
const result = {
  batch: BATCH.name, ref: manifest.ref, backup_manifest_sha256: manifestSha, backup_finished_at: manifest.finished_at, release_commit: commit,
  started_at: started, finished_at: new Date().toISOString(), pass,
  previous: BATCH_PREVIOUS, base, after_all: afterAll,
  steps: steps.map(({ key, version, name, sha256: hash, before, after, ms, data }) => ({ key, version, name, sha256: hash, before, after, ms, data })),
  suites, tests_total: totalTests, tests_failed: failedTotal, residue: Number(residue), cycle,
  ...(ARCHIVES ? { revert_archives: { declared: ARCHIVES, found: archiveChecks } } : {}),
  ...(reseededNames.length ? { reseeded: { columns_ignored: RESEEDED, after_apply: reseededAfter, after_reapply: reseededReapplied } } : {}),
};
const out = join(backup, `expected-fingerprint-${BATCH.name}.json`);
writeJson(out, result);
console.log(`ENSAYO ${BATCH.label} ${pass ? 'SUPERADO' : 'NO SUPERADO'} · huellas esperadas: ${out}`);
process.exit(pass ? 0 : 1);

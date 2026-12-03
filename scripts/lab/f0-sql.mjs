// Ejecuta las suites SQL/RLS de F0 contra Docker local (genesis-f0, o el elegido con GENESIS_LAB) o contra el proyecto de revisión.
//   node scripts/lab/f0-sql.mjs --target local   [suite...]
//   node scripts/lab/f0-sql.mjs --target staging [suite...]
//   --suite-dir supabase/tests/f1   ejecuta otras suites con el MISMO arnés de F0 (00_harness.sql + 99_emit.sql).
// Cada suite = 00_harness.sql + suite + 99_emit.sql en UNA transacción que se revierte siempre.
// Tras cada suite se comprueba que no quedó ninguna cuenta ficticia (f0-*@example.test).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, STAGING, assertLocalTarget, assertStagingLink, extractResults, fail, psqlLocal, queryLocal, queryStaging, rowsStaging } from './f0-lib.mjs';

const args = process.argv.slice(2);
const targetIndex = args.indexOf('--target');
const target = targetIndex >= 0 ? args[targetIndex + 1] : null;
if (!['local', 'staging'].includes(target)) fail('uso: node scripts/lab/f0-sql.mjs --target local|staging [suite.sql ...]');
const jsonIndex = args.indexOf('--json');
const jsonOut = jsonIndex >= 0 ? args[jsonIndex + 1] : null;
// --with-migration <archivo>: ensayo transaccional. La migración se antepone a cada suite dentro de la MISMA
// transacción que se revierte al final, así que se valida sobre el catálogo real sin persistir nada.
// Se admite varias veces: las migraciones se anteponen en el orden indicado (p. ej., objetivos y después el índice de F1).
const migrationFiles = args.flatMap((a, i) => (a === '--with-migration' ? [args[i + 1]] : []));
const migrationFile = migrationFiles.length ? migrationFiles.join(' + ') : null;
const suiteDirIndex = args.indexOf('--suite-dir');
const suiteDir = suiteDirIndex >= 0 ? args[suiteDirIndex + 1] : 'supabase/tests/f0';
if (!/^supabase\/tests\/[\w-]+$/.test(suiteDir)) fail('--suite-dir debe ser una carpeta de supabase/tests/.');
const selected = args.filter((a, i) => !a.startsWith('--') && !['--target', '--json', '--with-migration', '--suite-dir'].includes(args[i - 1]));
const migrationBody = migrationFiles
  .map((file) => readFileSync(resolve(REPO, file), 'utf8').split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n'))
  .join('\n');

const dir = resolve(REPO, 'supabase/tests/f0');
const harness = readFileSync(resolve(dir, '00_harness.sql'), 'utf8');
const emit = readFileSync(resolve(dir, '99_emit.sql'), 'utf8');
const suitesDir = resolve(REPO, suiteDir);
const suites = readdirSync(suitesDir).filter((f) => /^[1-8]\d_.*\.sql$/.test(f)).sort()
  .filter((f) => selected.length === 0 || selected.some((s) => f.startsWith(s) || f === s));
if (suites.length === 0) fail('no hay suites que ejecutar.');

const RESIDUE_SQL = "select count(*)::int as n from auth.users where email like 'f0-%@example.test'";

function residue() {
  if (target === 'local') return Number(queryLocal(RESIDUE_SQL)[0][0]);
  return Number(rowsStaging(RESIDUE_SQL)[0].n);
}

function runSuite(file) {
  const text = `${migrationBody}\n${harness}\n${readFileSync(resolve(suitesDir, file), 'utf8')}\n${emit}`;
  const started = Date.now();
  let raw;
  if (target === 'local') {
    const r = psqlLocal(text, { single: true, tuples: true });
    raw = `${r.stdout}\n${r.stderr}`;
  } else {
    const tmpDir = resolve(REPO, F0_LAB.workdir);
    mkdirSync(tmpDir, { recursive: true });
    const tmp = resolve(tmpDir, `suite-${process.pid}-${file}`);
    writeFileSync(tmp, text);
    try {
      const r = queryStaging({ file: tmp });
      raw = `${r.stdout}\n${r.stderr}`;
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  const ms = Date.now() - started;
  const results = extractResults(raw);
  if (!results) {
    return { file, ms, results: [], error: redact(raw).split('\n').filter((l) => /ERROR|error|Error/.test(l)).join('\n').slice(0, 1200) || 'sin resultados' };
  }
  return { file, ms, results };
}

try {
  if (target === 'local') assertLocalTarget();
  else assertStagingLink();
  const label = target === 'local' ? `Docker local ${F0_LAB.id} (puerto ${F0_LAB.db})` : `${STAGING.name} (${STAGING.ref})`;
  console.log(`F0 SQL/RLS · destino: ${label}`);
  if (migrationFile) console.log(`F0 SQL/RLS · ensayo transaccional con ${migrationFile} (se revierte con cada suite; no se persiste)`);

  const before = residue();
  if (before !== 0) fail(`hay ${before} cuentas f0-*@example.test antes de empezar: no se ejecuta para no mezclar datos.`);

  let failures = 0;
  const report = [];
  for (const file of suites) {
    const out = runSuite(file);
    report.push(out);
    console.log(`\n▶ ${file} (${(out.ms / 1000).toFixed(1)} s)`);
    if (out.error) {
      failures += 1;
      console.log(`  ✗ la suite no devolvió resultados: ${out.error}`);
      continue;
    }
    for (const r of out.results) {
      if (!r.ok) failures += 1;
      console.log(`  ${r.ok ? '✓' : '✗'} ${r.id.padEnd(6)} ${r.description}${r.ok ? '' : `\n           → ${redact(r.detail ?? '')}`}`);
    }
    const left = residue();
    if (left !== 0) {
      failures += 1;
      console.log(`  ✗ RESIDUOS: quedaron ${left} cuentas ficticias tras la suite.`);
    } else {
      console.log('  ✓ sin residuos (0 cuentas f0-*@example.test tras la suite)');
    }
  }

  const total = report.reduce((n, r) => n + r.results.length, 0);
  const passed = report.reduce((n, r) => n + r.results.filter((x) => x.ok).length, 0);
  console.log(`\nF0 SQL/RLS · ${target}: ${passed}/${total} comprobaciones correctas, ${failures} fallos.`);
  if (jsonOut) writeFileSync(resolve(REPO, jsonOut), JSON.stringify({ target, at: new Date().toISOString(), report }, null, 2));
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  fail(error.message);
}

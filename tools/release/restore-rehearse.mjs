// Demuestra que un respaldo de tools/release/backup.mjs es RECUPERABLE y ensaya F0 → corrección sobre esa copia, en local.
//   node tools/release/restore-rehearse.mjs --backup <dir>                         (restaurar y comparar)
//   node tools/release/restore-rehearse.mjs --backup <dir> --rehearse --commit <sha>
//     [--revert-first]   solo para validar la herramienta con un respaldo de REVISIÓN que ya tiene F0 + corrección.
// Laboratorio desechable `genesis-restore` (Docker, puertos 5447x): se recrea desde cero en cada ejecución. Nunca escribe en
// un proyecto alojado. Con --rehearse escribe <dir>/expected-fingerprint.json: la huella esperada tras F0 y tras la
// corrección, que el registro de producción (tools/release/register.mjs) exige antes de insertar.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  FINGERPRINT_SQL, MIGRATIONS, REFS, REPO, SNAPSHOT_SQL, arg, compareMaps, fail, flag, gitBlob, localJson, migrationText, psqlContainer,
  readJson, redact, resolveCommit, revertText, sha256, writeJson,
} from './release-common.mjs';

const LAB = Object.freeze({ id: 'genesis-restore', container: 'supabase_db_genesis-restore', workdir: '.lab/restore' });
const backup = resolve(arg('--backup', { required: true }));
const rehearse = flag('--rehearse');
const revertFirst = flag('--revert-first');

// ---------- 1. Integridad del respaldo ----------
const manifest = readJson(join(backup, 'manifest.json'));
for (const f of manifest.files) {
  const hash = sha256(readFileSync(join(backup, f.name)));
  if (hash !== f.sha256) fail(`${f.name} no coincide con el manifiesto.`);
}
const manifestSha = sha256(readFileSync(join(backup, 'manifest.json')));
if (revertFirst && manifest.ref !== REFS.review) fail('--revert-first solo se admite con un respaldo del proyecto de revisión.');
const commit = rehearse ? resolveCommit(arg('--commit', { required: true })) : null;
console.log(`RESTAURACIÓN · respaldo de ${manifest.ref} (${manifest.finished_at}) · ${manifest.files.length} archivos íntegros`);

// ---------- 2. Laboratorio desechable ----------
const supabase = (args) => spawnSync(`npx --no-install supabase ${args} --workdir ${LAB.workdir}`, { cwd: REPO, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });
if (docker(['info']).status !== 0) fail('Docker no está disponible.');
mkdirSync(resolve(REPO, LAB.workdir, 'supabase'), { recursive: true });
const config = readFileSync(resolve(REPO, 'tools/local-lab/f0/config.toml'), 'utf8')
  .replace(/project_id = "genesis-f0"/, `project_id = "${LAB.id}"`).replace(/5446(\d)/g, '5447$1');
if (!config.includes(`project_id = "${LAB.id}"`) || /5446\d/.test(config)) fail('no se pudo preparar la configuración del laboratorio.');
writeFileSync(resolve(REPO, LAB.workdir, 'supabase/config.toml'), config);
if (docker(['ps', '--format', '{{.Names}}']).stdout.split('\n').includes(LAB.container)) {
  const stop = supabase('stop --no-backup');
  if (stop.status !== 0) fail(`no se pudo recrear el laboratorio: ${redact(stop.stderr).slice(-300)}`);
}
const start = supabase('start');
if (start.status !== 0) fail(`el laboratorio no arrancó: ${redact(start.stderr).slice(-400)}`);
const label = docker(['inspect', LAB.container, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}']).stdout.trim();
if (label !== LAB.id) fail(`destino local inesperado: ${label}.`);
const run = (sql, what, opts = { single: true, tuples: false }) => {
  const r = psqlContainer(LAB.container, sql, opts);
  if (r.status !== 0) fail(`${what}: ${redact(r.stderr).slice(0, 800)}`);
  return r;
};
const json = (sql) => localJson(LAB.container, sql);

// ---------- 3. Carga: roles, esquema, disparadores de Auth, políticas de Storage y datos ----------
// Las líneas de roles de plataforma que el laboratorio no tiene (p. ej. realtime desactivado) se omiten y se informan.
// Los roles se cargan con el superusuario del laboratorio: el volcado de producción ajusta roles reservados de la
// plataforma (p. ej. `ALTER ROLE "supabase_admin" SET statement_timeout`), que `postgres` no puede modificar.
const localRoles = new Set(json("select json_agg(rolname)::text from pg_roles"));
const skippedRoles = [];
const rolesSql = readFileSync(join(backup, 'roles.sql'), 'utf8').split('\n').filter((line) => {
  const missing = [...line.matchAll(/(?:ROLE|TO|FROM) "([^"]+)"/g)].map((m) => m[1]).filter((r) => !localRoles.has(r));
  if (missing.length) skippedRoles.push(...missing);
  return missing.length === 0;
}).join('\n');
run(rolesSql, 'roles', { single: true, tuples: false, user: 'supabase_admin' });
if (skippedRoles.length) console.log(`  · roles de plataforma ausentes en el laboratorio, líneas omitidas: ${[...new Set(skippedRoles)].join(', ')}`);
const schema = readFileSync(join(backup, 'schema.sql'), 'utf8').split('\n')
  .filter((line) => !/^(CREATE SCHEMA IF NOT EXISTS "public";|ALTER SCHEMA "public" OWNER|COMMENT ON SCHEMA "public")/.test(line))
  .filter((line) => !/^ALTER TABLE ONLY .* ALTER COLUMN .* SET \(pg_attver=\d+\);$/.test(line))
  .join('\n');
const neutralize = ['TABLES', 'SEQUENCES', 'FUNCTIONS']
  .map((kind) => `alter default privileges for role postgres in schema public revoke all on ${kind} from anon, authenticated, service_role;`).join('\n');
run(`${neutralize}\n${schema}`, 'esquema');
const preimage = readJson(join(backup, 'preimage.json'));
run((preimage.auth_trigger_ddl ?? []).join('\n') || 'select 1;', 'disparadores de auth.users');
run((preimage.storage_policy_ddl ?? []).join('\n') || 'select 1;', 'políticas de storage.objects');
// Auth y Storage son servicios gestionados: la versión local puede no tener alguna columna nueva del alojado. Solo en
// esos dos esquemas se omiten las columnas inexistentes en local (se informa cuáles); public/private se cargan tal cual
// o la restauración falla. La comparación de auth/storage usa identidades (ids, rutas), no columnas internas.
const localCols = json(`select coalesce(json_object_agg(t, cols), '{}'::json)::text from (select table_schema || '.' || table_name as t, json_agg(column_name::text) as cols
  from information_schema.columns where table_schema in ('auth','storage') group by 1) x`);
const adjustments = [];
const out = []; let block = null;
for (const line of readFileSync(join(backup, 'data.sql'), 'utf8').split('\n')) {
  if (block) {
    if (line === '\\.') {
      if (!block.skip) out.push(block.header, ...block.rows, line);
      if (block.note) adjustments.push(`${block.table}: ${block.note} (${block.rows.length} filas)`);
      block = null;
    } else block.rows.push(block.keep ? line.split('\t').filter((_, i) => block.keep.includes(i)).join('\t') : line);
    continue;
  }
  const m = line.match(/^COPY "(auth|storage)"\."([^"]+)" \((.+)\) FROM stdin;$/);
  if (!m) { out.push(line); continue; }
  const table = `${m[1]}.${m[2]}`;
  const cols = m[3].split(', ').map((c) => c.replace(/^"|"$/g, ''));
  const local = localCols[table];
  if (!local) { block = { table, rows: [], skip: true, note: 'tabla ausente en el laboratorio, omitida' }; continue; }
  const keep = cols.map((c, i) => (local.includes(c) ? i : -1)).filter((i) => i >= 0);
  const dropped = cols.filter((c) => !local.includes(c));
  block = { table, rows: [], keep: dropped.length ? keep : null, note: dropped.length ? `columnas sin equivalente local omitidas: ${dropped.join(', ')}` : null,
    header: dropped.length ? `COPY "${m[1]}"."${m[2]}" (${keep.map((i) => `"${cols[i]}"`).join(', ')}) FROM stdin;` : line };
}
// Los datos se cargan con el superusuario del laboratorio desechable (algunas tablas de Storage pertenecen a su servicio).
run(out.join('\n'), 'datos', { single: true, tuples: false, user: 'supabase_admin' });
for (const a of adjustments) console.log(`  · ${a}`);
console.log('  ✓ cargado: roles, esquema public/private, disparadores de Auth, políticas de Storage y datos');

// ---------- 4. Comparación con el respaldo ----------
const expected = readJson(join(backup, 'snapshot.json'));
const restored = json(SNAPSHOT_SQL);
const restoredFp = json(FINGERPRINT_SQL);
const dataDiffs = compareMaps('datos', expected.snapshot, restored);
const fpDiffs = compareMaps('catálogo', expected.fingerprint, restoredFp);
const rows = Object.values(restored).reduce((a, b) => a + Number(b.n), 0);
console.log(`RESTAURACIÓN: ${Object.keys(restored).length - dataDiffs.length}/${Object.keys(expected.snapshot).length} tablas idénticas (${rows} filas) · catálogo ${fpDiffs.length ? 'DISTINTO' : 'idéntico'}`);
if (dataDiffs.length || fpDiffs.length) fail('el respaldo no se restaura de forma idéntica; no continuar.');
if (!rehearse) process.exit(0);

// ---------- 5. Ensayo F0 → corrección sobre la copia restaurada ----------
const [f0, fix] = MIGRATIONS;
const apply = (sql, what) => run(sql, what);
const discipline = () => json("select coalesce(json_agg(json_build_object('id', ap.id, 'discipline_metrics', to_jsonb(ap) -> 'discipline_metrics') order by ap.id), '[]'::json)::text from public.athletes_profile ap where to_jsonb(ap) -> 'discipline_metrics' is not null and to_jsonb(ap) -> 'discipline_metrics' <> 'null'::jsonb");
if (revertFirst) {
  apply(revertText(commit, fix), 'reversión previa de la corrección');
  apply(revertText(commit, f0), 'reversión previa de F0');
  console.log('  · validación con revisión: F0 y la corrección revertidas antes del ensayo');
}
const base = json(FINGERPRINT_SQL);
const disciplineBefore = discipline();
const snapshotBase = json(SNAPSHOT_SQL);
if (base.requires_three_photos === null) fail('el alta no existe en la copia restaurada.');

apply(migrationText(commit, f0), 'F0');
const afterF0 = json(FINGERPRINT_SQL);
const archived = json('select json_build_object(\'archived\', (select count(*) from private.athlete_discipline_snapshots), \'column_left\', (select count(*) from public.athletes_profile ap where to_jsonb(ap) -> \'discipline_metrics\' is not null and to_jsonb(ap) -> \'discipline_metrics\' <> \'null\'::jsonb))::text');
apply(migrationText(commit, fix), 'corrección del alta');
const afterFix = json(FINGERPRINT_SQL);
console.log(`  ✓ F0 aplicada (discipline_metrics: ${disciplineBefore.length} archivados = ${archived.archived}, quedan en la columna ${archived.column_left}) · corrección aplicada (exige 3 fotos: ${afterFix.requires_three_photos})`);

const suite = (parts, what) => {
  const r = psqlContainer(LAB.container, parts.join('\n'), { single: true, tuples: true });
  const m = `${r.stdout}\n${r.stderr}`.match(/F0_RESULTS_BEGIN([A-Za-z0-9+/=]+)F0_RESULTS_END/);
  if (!m) fail(`${what}: sin resultados (${redact(r.stderr).slice(0, 400)})`);
  const results = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  const failed = results.filter((x) => !x.ok);
  for (const x of failed) console.log(`  ✗ ${what} ${x.id} ${x.description} → ${redact(x.detail ?? '')}`);
  return { total: results.length, failed: failed.length };
};
const blob = (path) => gitBlob(commit, path).toString('utf8');
const harness = blob('supabase/tests/f0/00_harness.sql'); const emit = blob('supabase/tests/f0/99_emit.sql');
const suites = {
  f0_characterization: suite([harness, blob('supabase/tests/f0/10_characterization.sql'), emit], '10'),
  f0_plan_caps_permissions: suite([harness, blob('supabase/tests/f0/20_plan_caps_permissions.sql'), emit], '20'),
  optional_photos: suite([blob('supabase/tests/onboarding/optional_photos_restore.sql')], 'fotos'),
};
const residue = json("select json_build_object('n', (select count(*) from auth.users where email like 'f0-%@example.test'))::text").n;
const total = Object.values(suites).reduce((a, s) => a + s.total, 0);
const failedSuites = Object.values(suites).reduce((a, s) => a + s.failed, 0);
console.log(`  ✓ suites: ${total - failedSuites}/${total} (F0 ${suites.f0_characterization.total + suites.f0_plan_caps_permissions.total}, corrección ${suites.optional_photos.total}) · residuos ${residue}`);

apply(revertText(commit, fix), 'reversión de la corrección');
const revertedFix = json(FINGERPRINT_SQL);
apply(revertText(commit, f0), 'reversión de F0');
const reverted = json(FINGERPRINT_SQL);
const disciplineRestored = discipline();
const snapshotReverted = json(SNAPSHOT_SQL);
apply(migrationText(commit, f0), 'reaplicación de F0');
const reF0 = json(FINGERPRINT_SQL);
apply(migrationText(commit, fix), 'reaplicación de la corrección');
const reFix = json(FINGERPRINT_SQL);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cycle = {
  revert_fix_equals_after_f0: same(revertedFix, afterF0),
  revert_f0_equals_base: same(reverted, base),
  discipline_restored_exactly: same(disciplineRestored, disciplineBefore),
  data_after_revert_equals_base: compareMaps('datos tras revertir', snapshotBase, snapshotReverted).length === 0,
  reapply_f0_equals_after_f0: same(reF0, afterF0),
  reapply_fix_equals_after_fix: same(reFix, afterFix),
};
console.log(`  ✓ ciclo: ${Object.entries(cycle).map(([k, v]) => `${k}=${v}`).join(' · ')}`);
const pass = failedSuites === 0 && residue === 0 && Object.values(cycle).every(Boolean) && Number(archived.archived) === disciplineBefore.length && Number(archived.column_left) === 0;

const result = {
  ref: manifest.ref, backup_manifest_sha256: manifestSha, backup_finished_at: manifest.finished_at, release_commit: commit, created_at: new Date().toISOString(),
  revert_first: revertFirst, pass,
  migrations: MIGRATIONS.map((m) => ({ key: m.key, version: m.version, name: m.name, sha256: m.sha256 })),
  base, after_f0: afterF0, after_fix: afterFix,
  discipline: { before: disciplineBefore.length, archived: Number(archived.archived), left_in_column: Number(archived.column_left) },
  suites, residue, cycle,
};
writeJson(join(backup, 'expected-fingerprint.json'), result);
console.log(`ENSAYO ${pass ? 'SUPERADO' : 'NO SUPERADO'} · huellas esperadas: ${join(backup, 'expected-fingerprint.json')}`);
if (!existsSync(join(backup, 'expected-fingerprint.json'))) fail('no se escribió la huella esperada.');
process.exit(pass ? 0 : 1);

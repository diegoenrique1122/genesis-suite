// F5 · Instalación persistente y registro verificable en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f5-staging-install.mjs status
//   node scripts/lab/f5-staging-install.mjs rehearse                 -> ensayo F5.1 + F5.2 en una transacción que se revierte
//   node scripts/lab/f5-staging-install.mjs apply f51|f52|f53|f54        -> ensayo de una sola migración (se revierte siempre;
//                                                                            compara también filas y contenido de las tablas previas)
//   node scripts/lab/f5-staging-install.mjs apply f51|f52|f53|f54 --execute  -> aplica y exige la huella probada en Docker genesis-f5
//   node scripts/lab/f5-staging-install.mjs register f51|f52|f53|f54 [--execute]
// Migraciones: 20261205010000_genesis_f5_training_execution_audit (F5.1), 20261205020000_genesis_f5_training_insights (F5.2) y
// 20261205030000_genesis_f5_training_insights_facts (F5.2b, rendimiento: hechos derivados al registrar la sesión) y
// 20261205040000_genesis_f5_triage_coverage_plan (F5.7, rendimiento de «Hoy»: plan de la cobertura guardado en la sesión).
// Mismo procedimiento que EVAL/EVAL.5, con la huella de scripts/lab/f3-fingerprint.sql:
// - el texto es el blob de Git del commit actual (sha256 comprobado), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de staging debe ser EXACTAMENTE el estado previo probado (eval5 = revisión de hoy = base del
//   laboratorio genesis-f5); después, exactamente el estado medido en Docker genesis-f5 (ciclos de migración F5.1 y F5.2);
// - el ensayo combinado compara además, dentro de la misma transacción, filas y contenido de TODAS las tablas previas
//   (public, private, auth.users, storage) antes y después de las dos migraciones;
// - el registro inserta UNA fila solo si el texto, la ausencia previa, el orden y el catálogo cuadran, en la misma transacción.
// Reversiones probadas en Docker: supabase/rollbacks/20261205020000_….revert.sql y luego 20261205010000_….revert.sql.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Huellas medidas en Docker genesis-f5 (docs/audits/f5-trainerpro/lab/f5.1-migration-cycle.json y f5.2-migration-cycle.json):
// eval5 = base (revisión hoy, EVAL.5); f51 = con F5.1; f52 = con F5.1 + F5.2 (misma al aplicar y al reaplicar);
// f53 = con F5.2b (docs/audits/f5-trainerpro/lab/f5.2b-migration-cycle.json; su reversión devuelve exactamente f52).
// f54 = con F5.7 (docs/audits/f5-trainerpro/lab/f5.7-migration-cycle.json; su reversión devuelve exactamente f53).
const STATES = {
  eval5: '213|82|41|52|220959a0908e64cfd64e1e4377d68c37|e0995e2c01eea2db2a1e02e48b615382|a7969120f2c546826a8c250cedb51afc|7f9fb3ee301cab6d042932913af64371|2ed1c1f7f849208592aa30b76a0adf4d|833bb7f994791b5b3cd1da074d423d47',
  f51: '214|82|41|53|bdb74dde7c9631e0ee12cb79fce583f1|e0995e2c01eea2db2a1e02e48b615382|9cec3cd98e39bd367feb000e5a21ef0b|7f9fb3ee301cab6d042932913af64371|9db64f4012b547f101f01ec0dfd918e3|114cc5ae35f2151ee1a92ed4415b5018',
  f52: '218|82|42|54|0f2299f6905a2673a79157f458962358|e0995e2c01eea2db2a1e02e48b615382|7ee882dd1d8b7fd7211c4782fda69dda|7f9fb3ee301cab6d042932913af64371|12c4640679048aaaa6052758887de88c|031c5707dec59e87da6fcbfbb5fa9716',
  f53: '221|82|44|56|a9c97a008f38f3948bcfacb28dead094|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2',
  f54: '221|82|44|56|3ef67ee0aaeda80fcdc506d28592e88a|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2',
};
const MIGRATIONS = {
  f51: { version: '20261205010000', name: 'genesis_f5_training_execution_audit', before: 'eval5', after: 'f51', previous: '20261204234500' },
  f52: { version: '20261205020000', name: 'genesis_f5_training_insights', before: 'f51', after: 'f52', previous: '20261205010000' },
  f53: { version: '20261205030000', name: 'genesis_f5_training_insights_facts', before: 'f52', after: 'f53', previous: '20261205020000' },
  f54: { version: '20261205040000', name: 'genesis_f5_triage_coverage_plan', before: 'f53', after: 'f54', previous: '20261205030000' },
};
const TAG = '$f5_migration_text$';
// Filas y contenido de cada tabla previa (misma consulta que scripts/lab/f0-data-snapshot.mjs).
const SNAP_SQL = `select c.oid::regclass::text as t,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', c.oid::regclass), false, true, '')))[1]::text as n,
    (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from %s x', ',', '', c.oid::regclass), false, true, '')))[1]::text as h
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where (s.nspname in ('public', 'private') and c.relkind = 'r')
     or c.oid in ('auth.users'::regclass, 'storage.objects'::regclass, 'storage.buckets'::regclass)`;

const [action, which] = process.argv.slice(2);
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';

function migrationText(m) {
  const path = `supabase/migrations/${m.version}_${m.name}.sql`;
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}
const bodyOf = (text) => text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
function runFile(sqlText, label) {
  const dir = resolve(REPO, '.lab/f5');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `staging-${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}
const errorLines = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F5_/.test(l)).join(' ').slice(0, 800);

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const rows = rowsStaging(`select
      (select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations where version in ('20261204234500','20261205010000','20261205020000','20261205030000','20261205040000')) as f5,
      (select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations where version > '20261204234500') as later,
      (select max(version) from supabase_migrations.schema_migrations) as last,
      (select count(*) from supabase_migrations.schema_migrations) as total`)[0];
  console.log(`F5 staging · estado del catálogo: ${stateOf(fp)}\n  huella ${fp}\n  EVAL.5/F5 registradas: ${rows.f5 ?? 'ninguna'} · posteriores a EVAL.5: ${rows.later ?? 'ninguna'} · última ${rows.last} · historial: ${rows.total}`);
  process.exit(0);
}

if (action === 'rehearse') {
  const before = fingerprint();
  if (before !== STATES.eval5) fail(`el catálogo de staging no es el estado previo probado (eval5):\n  esperado ${STATES.eval5}\n  actual   ${before}`);
  const m1 = migrationText(MIGRATIONS.f51);
  const m2 = migrationText(MIGRATIONS.f52);
  const sql = `begin;
create temporary table f5_rehearsal_before on commit drop as ${SNAP_SQL};
${bodyOf(m1.text)}
do $f51$ declare v text; begin select (${FP_SQL}) into v; if v <> '${STATES.f51}' then raise exception 'F5_REHEARSAL_F51_STATE %', v; end if; end $f51$;
${bodyOf(m2.text)}
do $f52$
declare v text; v_tables int; v_changed text;
begin
  select (${FP_SQL}) into v;
  select count(*), string_agg(b.t, ',' order by b.t) filter (where a.t is null or a.n is distinct from b.n or a.h is distinct from b.h)
    into v_tables, v_changed
    from f5_rehearsal_before b left join (${SNAP_SQL}) a on a.t = b.t;
  raise exception 'F5_REHEARSAL_OK tables=% changed=% fp=%', v_tables, coalesce(v_changed, 'none'), v;
end $f52$;
`;
  const r = runFile(sql, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  const ok = out.match(/F5_REHEARSAL_OK tables=(\d+) changed=(\S+) fp=([0-9a-f|]+)/);
  if (!ok) fail(`ensayo combinado no superado: ${errorLines(out)}`);
  if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
  const [, tables, changed, fp] = ok;
  const good = changed === 'none' && fp === STATES.f52;
  console.log(`F5 · ensayo combinado en staging (F5.1 sha256 ${m1.sha256.slice(0, 12)}…, F5.2 sha256 ${m2.sha256.slice(0, 12)}…): revertido.
  huella tras F5.1 = estado f51 probado en Docker (comprobado dentro del ensayo)
  huella tras F5.2 ${fp}
  ${fp === STATES.f52 ? 'IDÉNTICA al estado f52 probado en Docker' : 'DISTINTA del estado f52 probado en Docker'}
  tablas previas comparadas dentro de la transacción: ${tables}; con filas o contenido distintos: ${changed}`);
  process.exit(good ? 0 : 1);
}

if (!['apply', 'register'].includes(action) || !MIGRATIONS[which]) fail('uso: f5-staging-install.mjs status | rehearse | apply f51|f52|f53|f54 [--execute] | register f51|f52|f53|f54 [--execute]');
const M = MIGRATIONS[which];
const { path, text, sha256 } = migrationText(M);

if (action === 'apply') {
  const before = fingerprint();
  if (before === STATES[M.after]) fail(`${M.name} ya está aplicada en staging (catálogo = estado ${M.after}); no se reaplica.`);
  if (before !== STATES[M.before]) fail(`el catálogo de staging no es el estado previo probado (${M.before}):\n  esperado ${STATES[M.before]}\n  actual   ${before}`);
  if (!execute) {
    const r = runFile(`begin;
create temporary table f5_dry_before on commit drop as ${SNAP_SQL};
${bodyOf(text)}
do $dry$
declare v_tables int; v_changed text;
begin
  select count(*), string_agg(b.t, ',' order by b.t) filter (where a.t is null or a.n is distinct from b.n or a.h is distinct from b.h)
    into v_tables, v_changed
    from f5_dry_before b left join (${SNAP_SQL}) a on a.t = b.t;
  raise exception 'F5_APPLY_DRY_RUN_OK tables=% changed=% fp=%', v_tables, coalesce(v_changed, 'none'), (${FP_SQL});
end $dry$;
`, `apply-dry-${which}`);
    const out = `${r.stdout}\n${r.stderr}`;
    const ok = out.match(/F5_APPLY_DRY_RUN_OK tables=(\d+) changed=(\S+) fp=([0-9a-f|]+)/);
    if (!ok) fail(`ensayo de ${path} no superado: ${errorLines(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    const [, tables, changed, fp] = ok;
    console.log(`F5 · ensayo de aplicación de ${M.version} en staging: correcto y revertido (sha256 ${sha256.slice(0, 12)}…).
  huella dentro del ensayo ${fp}
  ${fp === STATES[M.after] ? `IDÉNTICA al estado ${M.after} probado en Docker` : `DISTINTA del estado ${M.after} probado en Docker`}
  tablas previas comparadas dentro de la transacción: ${tables}; con filas o contenido distintos: ${changed}`);
    process.exit(fp === STATES[M.after] && changed === 'none' ? 0 : 1);
  }
  const r = runFile(text, `apply-${which}`);
  if (r.status !== 0) {
    const lines = redact(`${r.stdout}\n${r.stderr}`).split('\n').map((l) => l.trim()).filter(Boolean);
    const errors = lines.filter((l) => /ERROR|GENESIS_|F5_/.test(l));
    fail(`aplicación de ${path} fallida (estado ${r.status}; la transacción no aplicó nada): ${(errors.length ? errors : lines.slice(-6)).join(' ').slice(0, 800)}`);
  }
  const after = fingerprint();
  if (after !== STATES[M.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${M.after}):\n  esperado ${STATES[M.after]}\n  actual   ${after}`);
  console.log(`F5 · ${M.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${M.after}).\n  huella ${after}`);
  process.exit(0);
}

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F5_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F5_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F5_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F5_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[M.after]}' then
    raise exception 'F5_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f5-staging-install; catalogo verificado = estado probado en Docker genesis-f5; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F5_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
const r = runFile(sql, `register-${which}`);
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F5_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F5_REGISTER_DRY_RUN_OK') { console.log(`F5 · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F5 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

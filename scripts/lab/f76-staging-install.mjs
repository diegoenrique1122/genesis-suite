// F7.6 de diciembre · Instalación persistente, registro, activación y reversión verificables en el proyecto de REVISIÓN
// (genesis-f5-review, tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f76-staging-install.mjs status
//   node scripts/lab/f76-staging-install.mjs snapshot save|compare [--as <nombre>]  -> instantánea externa (solo lectura)
//   node scripts/lab/f76-staging-install.mjs rehearse              -> aplicar las dos → registrar → revertir, en UNA transacción revertida
//   node scripts/lab/f76-staging-install.mjs apply [--execute]     -> aplica la principal y el disparo (ensayo sin --execute)
//   node scripts/lab/f76-staging-install.mjs register [--execute]  -> registra las dos versiones, en orden
//   node scripts/lab/f76-staging-install.mjs revert [--execute]    -> revierte el disparo y la principal y retira el historial
//   node tools/review/with-review-keys.mjs --with-secret scripts/lab/f76-staging-install.mjs secrets set [--execute]
//   node scripts/lab/f76-staging-install.mjs processing on|off [--execute]
// Migraciones:
//   20261209200000_genesis_f7_6_program_drafts: CREA private.program_draft_tasks, private.training_plan_drafts,
//     private.program_draft_approvals, private.program_draft_settings (una fila, procesamiento apagado) y
//     private.athlete_reported_time_zones; disparadores nuevos en private.nutrition_survey_answers, public.athlete_programs,
//     private.protocol_reassessment_requests, public.athletes_profile y private.nutrition_proposals; RPC
//     public.genesis_program_drafts y public.genesis_report_time_zone (authenticated) y public.genesis_program_draft_worker
//     (service_role); redefine private.genesis_triage_cards, _actions y _link y la restricción de categorías de
//     private.triage_decisions (añade PROGRAM_DRAFT). No cambia ninguna fila existente.
//   20261209200100_genesis_f7_6_program_drafts_dispatch: private.genesis_dispatch_program_drafts() y el trabajo de cron
//     «genesis-program-drafts-every-minute» (sale sin hacer nada si el procesamiento está apagado o faltan los secretos).
// Reversiones: supabase/rollbacks/20261209200100_…dispatch.revert.sql y luego 20261209200000_….revert.sql.
// Mismo procedimiento que F7.4 (scripts/lab/f74-staging-install.mjs): el texto es el blob de Git del commit actual (sha256
// comprobado, sin CR); antes de aplicar, el catálogo de revisión debe ser EXACTAMENTE la base medida en Docker genesis-f7 y, en
// la MISMA transacción, el resultado debe ser exactamente el estado aplicado medido allí (scripts/lab/f76-migration-cycle.mjs:
// «base» y «applied» de .lab/f7/f76-migration-cycle.json). Si algo no cuadra, la transacción se revierte entera. La guarda
// de datos calcula el hash de las filas de las tablas que existían antes y comprueba que las únicas tablas nuevas son las
// cinco de F7.6 (vacías; la de ajustes con su única fila apagada) y que en cron solo aparece el trabajo de F7.6.
// Los secretos de Vault se crean con la clave secreta del proyecto (solo en memoria, entregada por with-review-keys.mjs): la
// consulta viaja como argumento del CLI, nunca en un archivo, y la salida se filtra. Nunca se imprimen valores de Vault.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, STAGING, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Medidas en Docker genesis-f7 (.lab/f7/f76-migration-cycle.json, ciclo 21/21 del 9 dic 2026, 21:47 UTC, con el texto actual):
// base = revisión hoy (F7.4 instalada, historial 106; = estado f74 de F7.4); f76 = con las dos migraciones de F7.6 (misma
// huella al aplicar y al reaplicar). La reversión sin filas devuelve la base exacta.
const STATES = {
  base: '257|82|47|67|32e3e2e7f8180d678a3b0e524f08424e|e0995e2c01eea2db2a1e02e48b615382|5f72238015d93312b4eb4e34d46b75a7|7f9fb3ee301cab6d042932913af64371|994287aa7c68d6e1441d489952782e4e|2bbb1c887947d7f91bc21da96ae602cb',
  f76: '281|82|52|72|ba96c713fa29b48b571c5a4008590e91|e0995e2c01eea2db2a1e02e48b615382|b4ac2d6c32c773eaec021cd5dd556429|7f9fb3ee301cab6d042932913af64371|6e33a33d9fcf6571a636587995459bea|9ddddb2d06222d719300f13fff49bacc',
};
const MIGRATIONS = [
  { version: '20261209200000', name: 'genesis_f7_6_program_drafts' },
  { version: '20261209200100', name: 'genesis_f7_6_program_drafts_dispatch' },
];
const PREVIOUS = '20261209010000';
const NEW_TABLES = ['private.athlete_reported_time_zones', 'private.program_draft_approvals', 'private.program_draft_settings',
  'private.program_draft_tasks', 'private.training_plan_drafts'];
const NEW_TABLES_SQL = NEW_TABLES.join(',');
const JOB = 'genesis-program-drafts-every-minute';
const SECRET_NAMES = ['genesis_program_drafts_url', 'genesis_program_drafts_key'];
const TAG = '$f76_migration_text$';
const OUT = resolve(REPO, '.lab/f76');

const action = process.argv[2];
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';

// Tablas previas (lista fijada al empezar) y hash de sus filas; el cron sin el trabajo de F7.6, aparte.
const GUARD_SETUP = `create temp table f76_tables on commit drop as
  select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables
  where schemaname in ('public', 'private')
    and tablename not in ('program_draft_tasks', 'training_plan_drafts', 'program_draft_approvals', 'program_draft_settings', 'athlete_reported_time_zones')
    and tablename not like 'f76\\_archive\\_%'
  union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects';
create function pg_temp.f76_data_hash() returns text language plpgsql as $h$
declare r record; acc text := ''; h text;
begin
  for r in select t from f76_tables order by 1 loop
    execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || count(*) from %s x', ',', '-', r.t) into h;
    acc := acc || r.t || '=' || h || ';';
  end loop;
  return md5(acc);
end
$h$;
create function pg_temp.f76_new_tables() returns text language sql as $n$
  select coalesce(string_agg(t, ',' order by t), '') from (
    select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
    except select t from f76_tables) x;
$n$;
create function pg_temp.f76_other_jobs() returns text language sql as $c$
  select coalesce(md5(string_agg(jobname || ':' || schedule || ':' || command || ':' || active::text, ',' order by jobname)), '-') || ':' || count(*)
  from cron.job where jobname is distinct from '${JOB}';
$c$;
-- Tablas de F7.6 sin filas (la de ajustes: su única fila, apagada), si existen. Consulta dinámica: PL/pgSQL planifica la
-- expresión entera y una referencia estática a una tabla que todavía no existe (base) o ya no existe (tras revertir) falla
-- aunque to_regclass(...) is null la descarte.
create function pg_temp.f76_rows_clear() returns boolean language plpgsql as $e$
declare v boolean;
begin
  if to_regclass('private.program_draft_tasks') is null then return true; end if;
  execute 'select not exists (select 1 from private.program_draft_tasks) and not exists (select 1 from private.training_plan_drafts)
      and not exists (select 1 from private.program_draft_approvals) and not exists (select 1 from private.athlete_reported_time_zones)
      and (select count(*) from private.program_draft_settings) = 1
      and not (select processing_enabled from private.program_draft_settings where id)' into v;
  return coalesce(v, false);
end
$e$;`;
const F76_EMPTY = 'pg_temp.f76_rows_clear()';
const JOBS_F76 = `(select count(*) from cron.job where jobname = '${JOB}')`;

function gitText(path) {
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail(`${path}: el texto contiene el delimitador reservado.`);
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}
const migrationText = (m) => gitText(`supabase/migrations/${m.version}_${m.name}.sql`);
const revertText = (m) => gitText(`supabase/rollbacks/${m.version}_${m.name}.revert.sql`);
const stripTx = (text) => text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
function runFile(sqlText, label) {
  mkdirSync(OUT, { recursive: true });
  const file = resolve(OUT, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}
const errorLine = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F76_/.test(l)).join(' ').slice(0, 600);

// La reversión retira también las filas del historial (si están registradas), en la MISMA transacción.
const UNREGISTER = `do $unregister$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${MIGRATIONS[1].version}') then
    raise exception 'F76_REVERT_LATER_VERSION_PRESENT';
  end if;
  delete from supabase_migrations.schema_migrations
  where (version, name) in (('${MIGRATIONS[0].version}', '${MIGRATIONS[0].name}'), ('${MIGRATIONS[1].version}', '${MIGRATIONS[1].name}'));
end
$unregister$;`;
const registerBlock = (texts, label, createdBy) => `do $register$
declare
  v_main text := ${TAG}${texts[0].text}${TAG};
  v_dispatch text := ${TAG}${texts[1].text}${TAG};
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_main, 'UTF8')), 'hex') <> '${texts[0].sha256}'
     or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_dispatch, 'UTF8')), 'hex') <> '${texts[1].sha256}' then
    raise exception 'F76_${label}_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version in ('${MIGRATIONS[0].version}', '${MIGRATIONS[1].version}')
             or name in ('${MIGRATIONS[0].name}', '${MIGRATIONS[1].name}')) then
    raise exception 'F76_${label}_ALREADY_REGISTERED';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${PREVIOUS}') then
    raise exception 'F76_${label}_PREVIOUS_NOT_REGISTERED';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${PREVIOUS}') then
    raise exception 'F76_${label}_LATER_VERSION_PRESENT';
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by) values
    ('${MIGRATIONS[0].version}', '${MIGRATIONS[0].name}', array[v_main], '${createdBy}; sha256 ${texts[0].sha256.slice(0, 12)}'),
    ('${MIGRATIONS[1].version}', '${MIGRATIONS[1].name}', array[v_dispatch], '${createdBy}; sha256 ${texts[1].sha256.slice(0, 12)}');
end
$register$;`;

// Comprobaciones de estado dentro de la transacción: catálogo, datos, tablas nuevas, filas de F7.6 y cron.
const stateCheck = ({ label, expected, expectedNew, jobs }) => `do $check_${label.toLowerCase()}$
declare v_fp text; v_new text;
begin
  if pg_temp.f76_data_hash() <> (select h from f76_guard) then raise exception 'F76_${label}_DATA_CHANGED'; end if;
  v_new := pg_temp.f76_new_tables();
  if v_new <> '${expectedNew}' then raise exception 'F76_${label}_UNEXPECTED_TABLES %', v_new; end if;
  if not ${F76_EMPTY} then raise exception 'F76_${label}_F76_ROWS_PRESENT'; end if;
  if ${JOBS_F76} <> ${jobs} then raise exception 'F76_${label}_JOB_COUNT %', ${JOBS_F76}; end if;
  if pg_temp.f76_other_jobs() <> (select jobs from f76_guard) then raise exception 'F76_${label}_OTHER_JOBS_CHANGED'; end if;
  if to_regclass('private.f76_archive_program_draft_tasks') is not null then raise exception 'F76_${label}_ARCHIVE_PRESENT'; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${expected}' then raise exception 'F76_${label}_CATALOG_NOT_TESTED_STATE %', v_fp; end if;
end
$check_${label.toLowerCase()}$;`;
const GUARD_START = `${GUARD_SETUP}
create temp table f76_guard on commit drop as select pg_temp.f76_data_hash() as h, pg_temp.f76_other_jobs() as jobs,
  (select count(*) from supabase_migrations.schema_migrations) as n;`;

// CLI con la consulta como argumento (sin shell ni archivo): para los secretos de Vault.
function inlineQuery(sql) {
  assertStagingLink();
  const cli = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
  if (!existsSync(cli)) fail('no se encontró el CLI de Supabase en node_modules.');
  const r = spawnSync(process.execPath, [cli, 'db', 'query', '--linked', sql], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, SUPABASE_YES: '' } });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const registered = rowsStaging(`select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('${PREVIOUS}','${MIGRATIONS[0].version}','${MIGRATIONS[1].version}')`)[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  const last = rowsStaging('select max(version) as v from supabase_migrations.schema_migrations')[0].v;
  const residue = rowsStaging("select count(*) as n from auth.users where email like 'f0-%@example.test' or email like 'qa-f76-%'")[0].n;
  const s = rowsStaging(`select to_regclass('private.program_draft_tasks') is not null as tables,
    to_regprocedure('public.genesis_program_drafts(text,uuid,jsonb)') is not null as rpc,
    to_regprocedure('private.genesis_dispatch_program_drafts()') is not null as dispatch,
    (select count(*) from cron.job where jobname = '${JOB}') as job,
    to_regclass('private.f76_archive_program_draft_tasks') is not null as archive,
    (select count(*) from vault.secrets where name in ('${SECRET_NAMES.join("','")}')) as secrets,
    coalesce((select ds.decrypted_secret = 'https://${STAGING.ref}.supabase.co' from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[0]}'), false) as url_ok`)[0];
  let detail = '';
  if (s.tables) {
    const d = rowsStaging(`select (select processing_enabled from private.program_draft_settings where id) as on,
      (select count(*) from private.program_draft_tasks) as tasks, (select count(*) from private.training_plan_drafts) as drafts,
      (select count(*) from private.program_draft_approvals) as approvals, (select count(*) from private.athlete_reported_time_zones) as zones`)[0];
    detail = `\n  procesamiento: ${d.on ? 'ACTIVADO' : 'apagado'} · tareas ${d.tasks} · borradores ${d.drafts} · aprobaciones ${d.approvals} · zonas ${d.zones}`;
  }
  const cycle = resolve(REPO, '.lab/f7/f76-migration-cycle.json');
  const measured = existsSync(cycle) ? JSON.parse(readFileSync(cycle, 'utf8')) : null;
  const cycleNote = measured ? (measured.base === STATES.base && measured.applied === STATES.f76 ? 'iguales a este script' : 'DISTINTAS de este script')
    : 'sin ciclo local';
  console.log(`F7.6 revisión · estado del catálogo: ${stateOf(fp)}
  huella ${fp}
  versiones previa/F7.6 registradas: ${registered ?? 'ninguna'} · historial: ${total} (última ${last}) · cuentas f0-*/qa-f76-* residuales: ${residue}
  tablas F7.6: ${s.tables ? 'sí' : 'no'} · RPC: ${s.rpc ? 'sí' : 'no'} · disparo: ${s.dispatch ? 'sí' : 'no'} · trabajo cron: ${s.job} · archivo f76_archive_*: ${s.archive ? 'SÍ' : 'no'}
  secretos de Vault de F7.6: ${s.secrets}/2${Number(s.secrets) ? ` (URL de revisión: ${s.url_ok ? 'sí' : 'NO'})` : ''}${detail}
  huellas medidas en Docker: ${cycleNote}`);
  process.exit(0);
}

if (action === 'snapshot') {
  // Recuento y md5 de cada tabla de public y private, auth.users, auth.identities y storage.objects, y huella de cron.
  const mode = process.argv[3];
  if (!['save', 'compare'].includes(mode)) fail('uso: f76-staging-install.mjs snapshot save|compare [--as <nombre>]');
  const name = process.argv[4] === '--as' ? process.argv[5] : 'before';
  if (!/^[a-z0-9-]{1,40}$/.test(name ?? '')) fail('--as admite solo minúsculas, dígitos y guiones');
  const rows = rowsStaging(`select s.t, (xpath('/row/h/text()', query_to_xml(format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) as h from %s x', ',', '-', ':', s.t), false, true, '')))[1]::text as h
    from (select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
          union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects') s order by s.t`);
  const cron = rowsStaging(`select (xpath('/row/h/text()', query_to_xml('select coalesce(md5(string_agg(jobname || '':'' || schedule || '':'' || command || '':'' || active::text, '','' order by jobname)), ''-'') || '':'' || count(*) as h from cron.job where jobname is distinct from ''${JOB}''', false, true, '')))[1]::text as h`)[0].h;
  const job = Number(rowsStaging(`select count(*) as n from cron.job where jobname = '${JOB}'`)[0].n);
  const snap = { at: new Date().toISOString(), fingerprint: fingerprint(), cron, job, tables: Object.fromEntries(rows.map((r) => [r.t, r.h])) };
  const file = resolve(OUT, `snapshot-${name}.json`);
  if (mode === 'save') {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`);
    console.log(`F7.6 · instantánea «${name}» guardada: ${rows.length} tablas · cron (sin F7.6) ${cron} · trabajo F7.6 ${job} · huella ${stateOf(snap.fingerprint)}`);
    process.exit(0);
  }
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const changed = Object.keys(before.tables).filter((t) => before.tables[t] !== snap.tables[t]);
  const added = Object.keys(snap.tables).filter((t) => !(t in before.tables));
  const expectedAdded = stateOf(snap.fingerprint) === 'f76' && stateOf(before.fingerprint) === 'base'
    ? added.filter((t) => NEW_TABLES.includes(t) && (t === 'private.program_draft_settings' ? /:1$/.test(snap.tables[t]) : /^-:0$/.test(snap.tables[t]))) : [];
  const unexpected = added.filter((t) => !expectedAdded.includes(t));
  console.log(`F7.6 · instantánea comparada con la de ${before.at}:
  tablas previas: ${Object.keys(before.tables).length} · con cambios: ${changed.length ? changed.join(', ') : 'ninguna'}
  tablas nuevas: ${added.length ? added.map((t) => `${t} (${snap.tables[t]}${expectedAdded.includes(t) ? ', esperada de F7.6' : ', NO ESPERADA'})`).join(', ') : 'ninguna'}
  cron sin F7.6: ${before.cron === cron ? 'igual' : `DISTINTO (${before.cron} → ${cron})`} · trabajo F7.6: ${before.job} → ${job}
  huella del catálogo: ${before.fingerprint === snap.fingerprint ? `igual (${stateOf(snap.fingerprint)})` : `${stateOf(before.fingerprint)} → ${stateOf(snap.fingerprint)}`}`);
  process.exit(changed.length || unexpected.length || before.cron !== cron ? 1 : 0);
}

if (action === 'rehearse') {
  // Todo en UNA transacción que se revierte siempre: aplicar las dos → huella f76, datos intactos, solo las cinco tablas
  // nuevas (sin filas de F7.6), un trabajo de cron → registrar las dos → revertir las dos y retirar el historial → base
  // exacta, sin tablas nuevas ni trabajo, datos intactos. Nada queda en revisión.
  const texts = MIGRATIONS.map(migrationText);
  const reverts = MIGRATIONS.map(revertText);
  const before = fingerprint();
  if (before !== STATES.base) fail(`el catálogo de revisión no es la base probada:\n  esperado ${STATES.base}\n  actual   ${before}`);
  const r = runFile(`begin;
${GUARD_START}
${stripTx(texts[0].text)}
${stripTx(texts[1].text)}
${stateCheck({ label: 'REHEARSE_APPLY', expected: STATES.f76, expectedNew: NEW_TABLES_SQL, jobs: 1 })}
${registerBlock(texts, 'REHEARSE', 'f76-staging-install rehearse (revertido)')}
do $count$ begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f76_guard) + 2 then raise exception 'F76_REHEARSE_REGISTER_COUNT'; end if;
end $count$;
${stripTx(reverts[1].text)}
${stripTx(reverts[0].text)}
${UNREGISTER}
do $count2$ begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f76_guard) then raise exception 'F76_REHEARSE_UNREGISTER_COUNT'; end if;
end $count2$;
${stateCheck({ label: 'REHEARSE_REVERT', expected: STATES.base, expectedNew: '', jobs: 0 })}
do $done$ begin raise exception 'F76_REHEARSE_OK'; end $done$;
`, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  if (!/F76_REHEARSE_OK/.test(out)) fail(`ensayo completo no superado: ${errorLine(out)}`);
  if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F7.6 · ensayo completo en revisión (una transacción revertida):
  aplicar ${texts[0].sha256.slice(0, 12)}… y ${texts[1].sha256.slice(0, 12)}… → huella = estado f76 de Docker, filas previas intactas, solo las 5 tablas de F7.6 (sin filas; ajustes apagados), 1 trabajo de cron
  registrar ${MIGRATIONS[0].version} y ${MIGRATIONS[1].version} tras ${PREVIOUS} (mismos sha256, sin versión posterior)
  revertir ${reverts[1].sha256.slice(0, 12)}… y ${reverts[0].sha256.slice(0, 12)}… y retirar el historial → huella = base exacta, sin tablas nuevas ni trabajo, filas previas intactas
  después: catálogo de revisión sin cambios (${stateOf(fingerprint())}); historial ${total}`);
  process.exit(0);
}

if (action === 'apply' || action === 'revert') {
  const isApply = action === 'apply';
  const label = isApply ? 'APPLY' : 'REVERT';
  const before = fingerprint();
  if (isApply && before === STATES.f76) fail('F7.6 ya está aplicada en revisión (catálogo = estado f76); no se reaplica.');
  if (!isApply && before === STATES.base) fail('F7.6 no está aplicada en revisión (catálogo = base); no hay nada que revertir.');
  const from = isApply ? 'base' : 'f76';
  const to = isApply ? 'f76' : 'base';
  if (before !== STATES[from]) fail(`el catálogo de revisión no es el estado previo probado (${from}):\n  esperado ${STATES[from]}\n  actual   ${before}`);
  if (!isApply) {
    const n = rowsStaging(`select (select count(*) from private.program_draft_tasks) + (select count(*) from private.training_plan_drafts)
      + (select count(*) from private.program_draft_approvals) + (select count(*) from private.athlete_reported_time_zones)
      + (select count(*) from private.triage_decisions where category = 'PROGRAM_DRAFT') as n,
      (select processing_enabled from private.program_draft_settings where id) as on`)[0];
    if (Number(n.n) !== 0) fail(`F7.6 tiene ${n.n} filas: limpia antes los datos QA del encargo. Con datos reales, revertir los archivaría en private.f76_archive_* y eso requiere una decisión expresa.`);
    if (n.on) fail('el procesamiento está activado: apágalo antes (processing off --execute).');
  }
  const sources = isApply ? MIGRATIONS.map(migrationText) : [revertText(MIGRATIONS[1]), revertText(MIGRATIONS[0])];
  const r = runFile(`begin;
${GUARD_START}
${sources.map((s) => stripTx(s.text)).join('\n')}
${isApply ? '' : UNREGISTER}
${stateCheck({ label, expected: STATES[to], expectedNew: isApply ? NEW_TABLES_SQL : '', jobs: isApply ? 1 : 0 })}
${execute ? 'commit;' : `do $dry$ begin raise exception 'F76_${label}_DRY_RUN_OK'; end $dry$;`}
`, label.toLowerCase());
  const out = `${r.stdout}\n${r.stderr}`;
  if (!execute) {
    if (!new RegExp(`F76_${label}_DRY_RUN_OK`).test(out)) fail(`ensayo de ${isApply ? 'aplicación' : 'reversión'} no superado: ${errorLine(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
    console.log(`F7.6 · ensayo de ${isApply ? 'aplicación' : 'reversión'} en revisión: correcto y revertido (${sources.map((s) => s.sha256.slice(0, 12)).join(' y ')}…).
  dentro del ensayo: huella = estado ${to} probado en Docker; filas previas sin cambios; ${isApply ? 'solo las 5 tablas de F7.6 (sin filas) y 1 trabajo de cron' : 'sin tablas de F7.6, sin trabajo ni archivo'}; catálogo de revisión sin cambios después`);
    process.exit(0);
  }
  if (r.status !== 0) fail(`${isApply ? 'aplicación' : 'reversión'} no realizada (la transacción no confirmó nada): ${errorLine(out)}`);
  const after = fingerprint();
  if (after !== STATES[to]) fail(`confirmada, pero el catálogo NO es el estado probado (${to}):\n  esperado ${STATES[to]}\n  actual   ${after}`);
  console.log(`F7.6 · ${isApply ? 'aplicadas la principal y el disparo' : 'revertidos el disparo y la principal y retirado el historial'} en revisión. Catálogo idéntico al estado ${to} probado en Docker; filas previas sin cambios.\n  huella ${after}`);
  process.exit(0);
}

if (action === 'register') {
  const texts = MIGRATIONS.map(migrationText);
  const sql = `begin;
do $fp$ declare v_fp text; begin
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f76}' then raise exception 'F76_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp; end if;
end $fp$;
${registerBlock(texts, 'REGISTER', 'f76-staging-install; catalogo verificado = estado f76 probado en Docker genesis-f7')}
${execute ? 'commit;' : "do $dry$ begin raise exception 'F76_REGISTER_DRY_RUN_OK'; end $dry$;"}
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version in ('${MIGRATIONS[0].version}', '${MIGRATIONS[1].version}') order by version;`;
  const r = runFile(sql, 'register');
  const out = `${r.stdout}\n${r.stderr}`;
  const reason = out.match(/F76_REGISTER_[A-Z_]+/)?.[0];
  if (!execute) {
    if (reason === 'F76_REGISTER_DRY_RUN_OK') { console.log(`F7.6 · registro (ensayo) de ${MIGRATIONS.map((m) => m.version).join(' y ')}: todas las guardas se cumplen; revertido.`); process.exit(0); }
    fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
  }
  if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
  const rows = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows ?? [];
  const okRows = rows.length === 2 && rows.every((row, i) => row.version === MIGRATIONS[i].version && row.sentencias === 1 && row.sha256_texto === texts[i].sha256);
  if (!okRows) fail(`las filas registradas no son las esperadas: ${JSON.stringify(rows.map((row) => ({ version: row.version, sentencias: row.sentencias })))}`);
  console.log(`F7.6 · registro: ${rows.map((row) => `${row.version} (${row.sha256_texto.slice(0, 12)}…)`).join(' y ')} · 1 sentencia cada una · historial con ${rows[0].total} versiones.`);
  process.exit(0);
}

if (action === 'secrets') {
  // Crea o actualiza los dos secretos de Vault que lee el disparo: URL del proyecto de revisión y su clave secreta.
  if (process.argv[3] !== 'set') fail('uso: with-review-keys.mjs --with-secret scripts/lab/f76-staging-install.mjs secrets set [--execute]');
  const key = process.env.GENESIS_REVIEW_SECRET_KEY;
  if (!/^sb_secret_[\w-]{20,}$/.test(key ?? '')) fail('falta GENESIS_REVIEW_SECRET_KEY (usa with-review-keys.mjs --with-secret).');
  if (fingerprint() !== STATES.f76) fail('F7.6 no está aplicada en revisión: primero apply y register.');
  const url = `https://${STAGING.ref}.supabase.co`;
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const upsert = (name, value, description) => `case when exists (select 1 from vault.secrets where name = ${q(name)})
      then (select vault.update_secret(s.id, ${q(value)}, ${q(name)}, ${q(description)}) from vault.secrets s where s.name = ${q(name)})::text
      else vault.create_secret(${q(value)}, ${q(name)}, ${q(description)})::text end`;
  const sql = execute
    ? `select ${upsert(SECRET_NAMES[0], url, 'F7.6 disparo: URL del proyecto')} is not null as url, ${upsert(SECRET_NAMES[1], key, 'F7.6 disparo: clave secreta del proyecto')} is not null as key`
    : `select count(*) as n from vault.secrets where name in (${SECRET_NAMES.map(q).join(', ')})`;
  const r = inlineQuery(sql);
  const out = redact(`${r.stdout}\n${r.stderr}`).split(key).join('<secreto>');
  if (r.status !== 0) fail(`secretos no ${execute ? 'guardados' : 'consultados'}: ${out.slice(0, 400)}`);
  const check = rowsStaging(`select (select count(*) from vault.secrets where name in (${SECRET_NAMES.map(q).join(', ')})) as n,
    coalesce((select ds.decrypted_secret = ${q(url)} from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[0]}'), false) as url_ok,
    coalesce((select ds.decrypted_secret like 'sb\\_secret\\_%' from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[1]}'), false) as key_shape`)[0];
  console.log(`F7.6 · secretos de Vault ${execute ? 'guardados' : '(ensayo: no se cambió nada)'}: ${check.n}/2 · URL de revisión: ${check.url_ok ? 'sí' : 'no'} · clave con forma de clave secreta: ${check.key_shape ? 'sí' : 'no'} (valores nunca impresos)`);
  process.exit(execute && !(Number(check.n) === 2 && check.url_ok && check.key_shape) ? 1 : 0);
}

if (action === 'processing') {
  const mode = process.argv[3];
  if (!['on', 'off'].includes(mode)) fail('uso: f76-staging-install.mjs processing on|off [--execute]');
  if (fingerprint() !== STATES.f76) fail('F7.6 no está aplicada en revisión.');
  if (mode === 'on') {
    const s = rowsStaging(`select (select count(*) from vault.secrets where name in ('${SECRET_NAMES.join("','")}')) as n,
      (select count(*) from cron.job where jobname = '${JOB}' and active) as job`)[0];
    if (Number(s.n) !== 2 || Number(s.job) !== 1) fail(`antes de activar: secretos ${s.n}/2 y trabajo de cron activo ${s.job}/1.`);
  }
  const before = rowsStaging('select (select count(*) from private.program_draft_tasks) as tasks, (select count(*) from private.training_plan_drafts) as drafts')[0];
  if (execute) {
    const r = runFile(`update private.program_draft_settings set processing_enabled = ${mode === 'on'} where id;
select processing_enabled as on from private.program_draft_settings where id;`, 'processing');
    if (r.status !== 0) fail(`no se cambió el interruptor: ${errorLine(`${r.stdout}\n${r.stderr}`)}`);
  }
  const after = rowsStaging('select (select processing_enabled from private.program_draft_settings where id) as on, (select count(*) from private.program_draft_tasks) as tasks, (select count(*) from private.training_plan_drafts) as drafts')[0];
  console.log(`F7.6 · procesamiento ${execute ? (after.on ? 'ACTIVADO' : 'apagado') : `sin cambios (ensayo; ahora ${after.on ? 'activado' : 'apagado'})`} · tareas ${before.tasks} → ${after.tasks} · borradores ${before.drafts} → ${after.drafts} (activar no crea tareas: no hay relleno de la cartera)`);
  process.exit(0);
}

fail('uso: f76-staging-install.mjs status | snapshot save|compare [--as <n>] | rehearse | apply [--execute] | register [--execute] | revert [--execute] | secrets set [--execute] | processing on|off [--execute]');

// F8 de diciembre · Instalación persistente, registro, despliegue, activación y reversión verificables en el proyecto de
// REVISIÓN (genesis-f5-review, tmavvpogmyhecocmhrtz), SIEMPRE en simulación. Nunca producción.
//   node scripts/lab/f8-staging-install.mjs status
//   node scripts/lab/f8-staging-install.mjs snapshot save|compare [--as <nombre>]  -> instantánea externa (solo lectura)
//   node scripts/lab/f8-staging-install.mjs rehearse              -> aplicar las dos → registrar → revertir, en UNA transacción revertida
//   node scripts/lab/f8-staging-install.mjs apply [--execute]     -> aplica la principal y el disparo (ensayo sin --execute)
//   node scripts/lab/f8-staging-install.mjs register [--execute]  -> registra las dos versiones, en orden
//   node scripts/lab/f8-staging-install.mjs revert [--execute]    -> revierte el disparo y la principal y retira el historial
//   node scripts/lab/f8-staging-install.mjs functions [--execute] -> despliega las tres funciones de correo (--no-verify-jwt --use-api)
//   node scripts/lab/f8-staging-install.mjs app-origin [--execute] -> secreto de funciones GENESIS_APP_ORIGIN (origen de la interfaz local)
//   node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-staging-install.mjs secrets set [--execute]
//   node scripts/lab/f8-staging-install.mjs processing on|off [--execute]
// Migraciones:
//   20261210010000_genesis_f8_email_engine: CREA las 15 tablas private.email_* (RLS sin políticas ni permisos de cliente;
//     ajustes con su única fila APAGADA y en «sandbox» y la clave HMAC de los tokens de baja, una fila), el disparador
//     trg_genesis_email_coach_change (AFTER UPDATE OF coach_id) en public.athletes_profile, las RPC public.genesis_email_studio
//     y public.genesis_email_consents (authenticated) y public.genesis_email_worker, genesis_email_unsubscribe y
//     genesis_email_provider_event (service_role). No cambia ninguna fila existente (F6 incluida).
//   20261210010100_genesis_f8_email_dispatch: private.genesis_email_tick() y el trabajo de cron «genesis-email-every-minute»
//     (sale sin llamar a nada si el procesamiento está apagado, en pausa global, sin trabajo listo o sin los secretos de Vault).
// Reversiones: supabase/rollbacks/20261210010100_…dispatch.revert.sql y luego 20261210010000_….revert.sql.
// Funciones Edge (verify_jwt = false; las autoriza su propio mecanismo): genesis-email-dispatch (clave secreta del proyecto,
// solo la llama el cron), genesis-email-unsubscribe (token opaco de baja, sin sesión) y genesis-email-webhook (firma Svix con
// EMAIL_WEBHOOK_SECRET; sin secreto responde 503). Guarda de simulación EN EL CÓDIGO: LIVE_ALLOWED_PROJECT_REFS = [] (ningún
// proyecto puede enviar de verdad, aunque se configure EMAIL_DELIVERY_MODE=live y una clave); además la base solo admite
// filas «sandbox» (CHECK). En revisión no se configura ninguna credencial de proveedor.
// Mismo procedimiento que F7.4 y F7.6: el texto es el blob de Git del commit actual (sha256 comprobado, sin CR); antes de
// aplicar, el catálogo de revisión debe ser EXACTAMENTE la base medida en Docker genesis-f8 y, en la MISMA transacción, el
// resultado debe ser exactamente el estado aplicado medido allí (scripts/lab/f8-migration-cycle.mjs: «base» y «applied» de
// .lab/f8/f8-migration-cycle.json). Si algo no cuadra, la transacción se revierte entera. La guarda de datos calcula el hash
// de las filas de las tablas que existían antes y comprueba que las únicas tablas nuevas son las 15 de F8 (vacías salvo los
// ajustes y la clave de tokens) y que en cron solo aparece el trabajo de F8.
// Los secretos de Vault se crean con la clave secreta del proyecto (solo en memoria, entregada por with-review-keys.mjs): la
// consulta viaja como argumento del CLI, nunca en un archivo, y la salida se filtra. Nunca se imprimen valores de Vault.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, STAGING, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Medidas en Docker genesis-f8 (.lab/f8/f8-migration-cycle.json, ciclo 22/22 con el texto actual): base = revisión hoy (F7.6
// instalada, historial 108; = estado f76 del instalador de F7.6, comprobado en solo lectura el 10 dic 2026); f8 = con las dos
// migraciones de F8 (misma huella al aplicar y al reaplicar). La reversión sin filas devuelve la base exacta.
const STATES = {
  base: '281|82|52|72|ba96c713fa29b48b571c5a4008590e91|e0995e2c01eea2db2a1e02e48b615382|b4ac2d6c32c773eaec021cd5dd556429|7f9fb3ee301cab6d042932913af64371|6e33a33d9fcf6571a636587995459bea|9ddddb2d06222d719300f13fff49bacc',
  f8: '314|82|53|87|e2e6b803e21fd7954625d56bf3e39026|e0995e2c01eea2db2a1e02e48b615382|f98b271c6e762a41e3b701c4fd878476|7f9fb3ee301cab6d042932913af64371|797b85201c4a7220d063e0a2f3ede572|25b7ca2634a889304e580f5679e2d7af',
};
const MIGRATIONS = [
  { version: '20261210010000', name: 'genesis_f8_email_engine' },
  { version: '20261210010100', name: 'genesis_f8_email_dispatch' },
];
const PREVIOUS = '20261209200100';
const F8_TABLES = ['email_audit', 'email_campaign_revisions', 'email_campaigns', 'email_coach_consent_events', 'email_coach_consents',
  'email_events', 'email_outbox', 'email_provider_events', 'email_quota_usage', 'email_rules', 'email_scan_state', 'email_settings',
  'email_suppressions', 'email_token_keys', 'email_unsubscribe_tokens'];
const NEW_TABLES = F8_TABLES.map((t) => `private.${t}`);
const NEW_TABLES_SQL = NEW_TABLES.join(',');
const JOB = 'genesis-email-every-minute';
const SECRET_NAMES = ['genesis_email_url', 'genesis_email_key'];
const FUNCTIONS = ['genesis-email-dispatch', 'genesis-email-unsubscribe', 'genesis-email-webhook'];
// La interfaz de la aceptación se sirve en local (vite preview del arnés tools/review/f8-email-browser.mjs --target review).
// Un origen de bucle local solo lo admite la simulación: si algún día se abriera el envío real, la función fallaría cerrada.
const APP_ORIGIN = 'http://127.0.0.1:5334';
const TAG = '$f8_migration_text$';
const OUT = resolve(REPO, '.lab/f8/review');
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');

const action = process.argv[2];
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
const cli = (args) => {
  if (!existsSync(CLI)) fail('no se encontró el CLI de Supabase en node_modules.');
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, SUPABASE_YES: '' } });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};

// Tablas previas (lista fijada al empezar) y hash de sus filas; el cron sin el trabajo de F8, aparte.
const GUARD_SETUP = `create temp table f8_tables on commit drop as
  select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables
  where schemaname in ('public', 'private')
    and not (schemaname = 'private' and tablename in (${F8_TABLES.map((t) => `'${t}'`).join(', ')}))
    and tablename not like 'f8\\_archive\\_%'
  union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects';
create function pg_temp.f8_data_hash() returns text language plpgsql as $h$
declare r record; acc text := ''; h text;
begin
  for r in select t from f8_tables order by 1 loop
    execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || count(*) from %s x', ',', '-', r.t) into h;
    acc := acc || r.t || '=' || h || ';';
  end loop;
  return md5(acc);
end
$h$;
create function pg_temp.f8_new_tables() returns text language sql as $n$
  select coalesce(string_agg(t, ',' order by t), '') from (
    select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
    except select t from f8_tables) x;
$n$;
create function pg_temp.f8_other_jobs() returns text language sql as $c$
  select coalesce(md5(string_agg(jobname || ':' || schedule || ':' || command || ':' || active::text, ',' order by jobname)), '-') || ':' || count(*)
  from cron.job where jobname is distinct from '${JOB}';
$c$;
-- Tablas de F8 sin filas (salvo los ajustes: su única fila, apagada, sin pausa y en simulación; y la clave de tokens: una fila),
-- si existen. Consulta dinámica: PL/pgSQL planifica la expresión entera y una referencia estática a una tabla que todavía no
-- existe (base) o ya no existe (tras revertir) falla aunque to_regclass(...) is null la descarte.
create function pg_temp.f8_rows_clear() returns boolean language plpgsql as $e$
declare v boolean;
begin
  if to_regclass('private.email_outbox') is null then return true; end if;
  execute 'select ${F8_TABLES.filter((t) => !['email_settings', 'email_token_keys'].includes(t)).map((t) => `not exists (select 1 from private.${t})`).join(' and ')}
      and (select count(*) from private.email_token_keys) = 1 and (select count(*) from private.email_settings) = 1
      and (select not processing_enabled and not global_pause and delivery_mode = ''sandbox'' from private.email_settings where id)' into v;
  return coalesce(v, false);
end
$e$;`;
const F8_EMPTY = 'pg_temp.f8_rows_clear()';
const JOBS_F8 = `(select count(*) from cron.job where jobname = '${JOB}')`;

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
const errorLine = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F8_/.test(l)).join(' ').slice(0, 600);

// La reversión retira también las filas del historial (si están registradas), en la MISMA transacción.
const UNREGISTER = `do $unregister$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${MIGRATIONS[1].version}') then
    raise exception 'F8_REVERT_LATER_VERSION_PRESENT';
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
    raise exception 'F8_${label}_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version in ('${MIGRATIONS[0].version}', '${MIGRATIONS[1].version}')
             or name in ('${MIGRATIONS[0].name}', '${MIGRATIONS[1].name}')) then
    raise exception 'F8_${label}_ALREADY_REGISTERED';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${PREVIOUS}') then
    raise exception 'F8_${label}_PREVIOUS_NOT_REGISTERED';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${PREVIOUS}') then
    raise exception 'F8_${label}_LATER_VERSION_PRESENT';
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by) values
    ('${MIGRATIONS[0].version}', '${MIGRATIONS[0].name}', array[v_main], '${createdBy}; sha256 ${texts[0].sha256.slice(0, 12)}'),
    ('${MIGRATIONS[1].version}', '${MIGRATIONS[1].name}', array[v_dispatch], '${createdBy}; sha256 ${texts[1].sha256.slice(0, 12)}');
end
$register$;`;

// Comprobaciones de estado dentro de la transacción: catálogo, datos, tablas nuevas, filas de F8 y cron.
const stateCheck = ({ label, expected, expectedNew, jobs }) => `do $check_${label.toLowerCase()}$
declare v_fp text; v_new text;
begin
  if pg_temp.f8_data_hash() <> (select h from f8_guard) then raise exception 'F8_${label}_DATA_CHANGED'; end if;
  v_new := pg_temp.f8_new_tables();
  if v_new <> '${expectedNew}' then raise exception 'F8_${label}_UNEXPECTED_TABLES %', v_new; end if;
  if not ${F8_EMPTY} then raise exception 'F8_${label}_F8_ROWS_PRESENT'; end if;
  if ${JOBS_F8} <> ${jobs} then raise exception 'F8_${label}_JOB_COUNT %', ${JOBS_F8}; end if;
  if pg_temp.f8_other_jobs() <> (select jobs from f8_guard) then raise exception 'F8_${label}_OTHER_JOBS_CHANGED'; end if;
  if to_regclass('private.f8_archive_email_outbox') is not null then raise exception 'F8_${label}_ARCHIVE_PRESENT'; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${expected}' then raise exception 'F8_${label}_CATALOG_NOT_TESTED_STATE %', v_fp; end if;
end
$check_${label.toLowerCase()}$;`;
const GUARD_START = `${GUARD_SETUP}
create temp table f8_guard on commit drop as select pg_temp.f8_data_hash() as h, pg_temp.f8_other_jobs() as jobs,
  (select count(*) from supabase_migrations.schema_migrations) as n;`;

// CLI con la consulta como argumento (sin shell ni archivo): para los secretos de Vault.
function inlineQuery(sql) {
  assertStagingLink();
  return cli(['db', 'query', '--linked', sql]);
}
// Funciones desplegadas en revisión (nombre, versión, estado y verify_jwt) y nombres de los secretos de funciones (sin valores).
function hosted() {
  const f = cli(['functions', 'list', '--project-ref', STAGING.ref, '-o', 'json']);
  const s = cli(['secrets', 'list', '--project-ref', STAGING.ref, '-o', 'json']);
  let functions = null;
  let secrets = null;
  try { functions = JSON.parse(f.stdout).map((x) => ({ slug: x.slug, version: x.version, status: x.status, jwt: x.verify_jwt })); } catch { functions = null; }
  try { secrets = JSON.parse(s.stdout).map((x) => x.name).sort(); } catch { secrets = null; }
  return { functions, secrets };
}
// Árbol de Git del commit actual de cada función y de la copia del motor (lo que se despliega, exacto).
const trees = () => Object.fromEntries([...FUNCTIONS, '_shared'].map((name) => [name,
  execFileSync('git', ['rev-parse', `HEAD:supabase/functions/${name}`], { cwd: REPO, encoding: 'utf8' }).trim()]));

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const registered = rowsStaging(`select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('${PREVIOUS}','${MIGRATIONS[0].version}','${MIGRATIONS[1].version}')`)[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  const last = rowsStaging('select max(version) as v from supabase_migrations.schema_migrations')[0].v;
  const residue = rowsStaging("select count(*) as n from auth.users where email like 'f0-%@example.test' or email like 'qa-f8-%'")[0].n;
  const s = rowsStaging(`select to_regclass('private.email_outbox') is not null as tables,
    to_regprocedure('public.genesis_email_studio(text,jsonb)') is not null as rpc,
    to_regprocedure('private.genesis_email_tick()') is not null as dispatch,
    (select count(*) from cron.job where jobname = '${JOB}') as job,
    to_regclass('private.f8_archive_email_outbox') is not null as archive,
    (select count(*) from vault.secrets where name in ('${SECRET_NAMES.join("','")}')) as secrets,
    coalesce((select ds.decrypted_secret = 'https://${STAGING.ref}.supabase.co' from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[0]}'), false) as url_ok`)[0];
  let detail = '';
  if (s.tables) {
    const d = rowsStaging(`select (select processing_enabled from private.email_settings where id) as on,
      (select global_pause from private.email_settings where id) as pause, (select delivery_mode from private.email_settings where id) as mode,
      (select count(*) from private.email_outbox) as outbox, (select count(*) from private.email_campaigns) as campaigns,
      (select count(*) from private.email_rules) as rules, (select count(*) from private.email_coach_consents) as consents,
      (select count(*) from private.email_suppressions) as suppressions`)[0];
    detail = `\n  procesamiento: ${d.on ? 'ACTIVADO' : 'apagado'} · pausa global: ${d.pause ? 'SÍ' : 'no'} · modo: ${d.mode} · cola ${d.outbox} · campañas ${d.campaigns} · reglas ${d.rules} · permisos ${d.consents} · supresiones ${d.suppressions}`;
  }
  const h = hosted();
  const cycle = resolve(REPO, '.lab/f8/f8-migration-cycle.json');
  const measured = existsSync(cycle) ? JSON.parse(readFileSync(cycle, 'utf8')) : null;
  const cycleNote = measured ? (measured.base === STATES.base && measured.applied === STATES.f8 ? 'iguales a este script' : 'DISTINTAS de este script')
    : 'sin ciclo local';
  const fns = h.functions ? FUNCTIONS.map((name) => { const x = h.functions.find((f) => f.slug === name); return x ? `${name} v${x.version} ${x.status} jwt=${x.jwt}` : `${name}: no`; }).join(' · ') : '(no disponible)';
  console.log(`F8 revisión · estado del catálogo: ${stateOf(fp)}
  huella ${fp}
  versiones previa/F8 registradas: ${registered ?? 'ninguna'} · historial: ${total} (última ${last}) · cuentas f0-*/qa-f8-* residuales: ${residue}
  tablas F8: ${s.tables ? 'sí' : 'no'} · RPC: ${s.rpc ? 'sí' : 'no'} · disparo: ${s.dispatch ? 'sí' : 'no'} · trabajo cron: ${s.job} · archivo f8_archive_*: ${s.archive ? 'SÍ' : 'no'}
  secretos de Vault de F8: ${s.secrets}/2${Number(s.secrets) ? ` (URL de revisión: ${s.url_ok ? 'sí' : 'NO'})` : ''}${detail}
  funciones: ${fns}
  secretos de funciones (solo nombres): ${h.secrets ? h.secrets.filter((n) => !n.startsWith('SUPABASE_')).join(', ') || 'ninguno propio' : '(no disponible)'}
  huellas medidas en Docker: ${cycleNote}`);
  process.exit(0);
}

if (action === 'snapshot') {
  // Recuento y md5 de cada tabla de public y private, auth.users, auth.identities y storage.objects, y huella de cron.
  const mode = process.argv[3];
  if (!['save', 'compare'].includes(mode)) fail('uso: f8-staging-install.mjs snapshot save|compare [--as <nombre>]');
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
    console.log(`F8 · instantánea «${name}» guardada: ${rows.length} tablas · cron (sin F8) ${cron} · trabajo F8 ${job} · huella ${stateOf(snap.fingerprint)}`);
    process.exit(0);
  }
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const changed = Object.keys(before.tables).filter((t) => before.tables[t] !== snap.tables[t]);
  const added = Object.keys(snap.tables).filter((t) => !(t in before.tables));
  const expectedAdded = stateOf(snap.fingerprint) === 'f8' && stateOf(before.fingerprint) === 'base'
    ? added.filter((t) => NEW_TABLES.includes(t) && (['private.email_settings', 'private.email_token_keys'].includes(t) ? /:1$/.test(snap.tables[t]) : /^-:0$/.test(snap.tables[t]))) : [];
  const unexpected = added.filter((t) => !expectedAdded.includes(t));
  console.log(`F8 · instantánea comparada con la de ${before.at}:
  tablas previas: ${Object.keys(before.tables).length} · con cambios: ${changed.length ? changed.join(', ') : 'ninguna'}
  tablas nuevas: ${added.length ? added.map((t) => `${t} (${snap.tables[t]}${expectedAdded.includes(t) ? ', esperada de F8' : ', NO ESPERADA'})`).join(', ') : 'ninguna'}
  cron sin F8: ${before.cron === cron ? 'igual' : `DISTINTO (${before.cron} → ${cron})`} · trabajo F8: ${before.job} → ${job}
  huella del catálogo: ${before.fingerprint === snap.fingerprint ? `igual (${stateOf(snap.fingerprint)})` : `${stateOf(before.fingerprint)} → ${stateOf(snap.fingerprint)}`}`);
  process.exit(changed.length || unexpected.length || before.cron !== cron ? 1 : 0);
}

if (action === 'rehearse') {
  // Todo en UNA transacción que se revierte siempre: aplicar las dos → huella f8, datos intactos, solo las 15 tablas nuevas
  // (ajustes apagados y clave de tokens; nada más), un trabajo de cron → registrar las dos → revertir las dos y retirar el
  // historial → base exacta, sin tablas nuevas ni trabajo, datos intactos. Nada queda en revisión.
  const texts = MIGRATIONS.map(migrationText);
  const reverts = MIGRATIONS.map(revertText);
  const before = fingerprint();
  if (before !== STATES.base) fail(`el catálogo de revisión no es la base probada:\n  esperado ${STATES.base}\n  actual   ${before}`);
  const r = runFile(`begin;
${GUARD_START}
${stripTx(texts[0].text)}
${stripTx(texts[1].text)}
${stateCheck({ label: 'REHEARSE_APPLY', expected: STATES.f8, expectedNew: NEW_TABLES_SQL, jobs: 1 })}
${registerBlock(texts, 'REHEARSE', 'f8-staging-install rehearse (revertido)')}
do $count$ begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f8_guard) + 2 then raise exception 'F8_REHEARSE_REGISTER_COUNT'; end if;
end $count$;
${stripTx(reverts[1].text)}
${stripTx(reverts[0].text)}
${UNREGISTER}
do $count2$ begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f8_guard) then raise exception 'F8_REHEARSE_UNREGISTER_COUNT'; end if;
end $count2$;
${stateCheck({ label: 'REHEARSE_REVERT', expected: STATES.base, expectedNew: '', jobs: 0 })}
do $done$ begin raise exception 'F8_REHEARSE_OK'; end $done$;
`, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  if (!/F8_REHEARSE_OK/.test(out)) fail(`ensayo completo no superado: ${errorLine(out)}`);
  if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F8 · ensayo completo en revisión (una transacción revertida):
  aplicar ${texts[0].sha256.slice(0, 12)}… y ${texts[1].sha256.slice(0, 12)}… → huella = estado f8 de Docker, filas previas intactas, solo las 15 tablas de F8 (ajustes apagados en simulación y clave de tokens; nada más), 1 trabajo de cron
  registrar ${MIGRATIONS[0].version} y ${MIGRATIONS[1].version} tras ${PREVIOUS} (mismos sha256, sin versión posterior)
  revertir ${reverts[1].sha256.slice(0, 12)}… y ${reverts[0].sha256.slice(0, 12)}… y retirar el historial → huella = base exacta, sin tablas nuevas ni trabajo, filas previas intactas
  después: catálogo de revisión sin cambios (${stateOf(fingerprint())}); historial ${total}`);
  process.exit(0);
}

if (action === 'apply' || action === 'revert') {
  const isApply = action === 'apply';
  const label = isApply ? 'APPLY' : 'REVERT';
  const before = fingerprint();
  if (isApply && before === STATES.f8) fail('F8 ya está aplicada en revisión (catálogo = estado f8); no se reaplica.');
  if (!isApply && before === STATES.base) fail('F8 no está aplicada en revisión (catálogo = base); no hay nada que revertir.');
  const from = isApply ? 'base' : 'f8';
  const to = isApply ? 'f8' : 'base';
  if (before !== STATES[from]) fail(`el catálogo de revisión no es el estado previo probado (${from}):\n  esperado ${STATES[from]}\n  actual   ${before}`);
  if (!isApply) {
    const n = rowsStaging(`select ${F8_TABLES.filter((t) => !['email_settings', 'email_token_keys'].includes(t)).map((t) => `(select count(*) from private.${t})`).join(' + ')} as n,
      (select processing_enabled from private.email_settings where id) as on`)[0];
    if (Number(n.n) !== 0) fail(`F8 tiene ${n.n} filas: limpia antes los datos QA del encargo. Con datos reales, revertir los archivaría en private.f8_archive_* y eso requiere una decisión expresa.`);
    if (n.on) fail('el procesamiento está activado: apágalo antes (processing off --execute).');
  }
  const sources = isApply ? MIGRATIONS.map(migrationText) : [revertText(MIGRATIONS[1]), revertText(MIGRATIONS[0])];
  const r = runFile(`begin;
${GUARD_START}
${sources.map((s) => stripTx(s.text)).join('\n')}
${isApply ? '' : UNREGISTER}
${stateCheck({ label, expected: STATES[to], expectedNew: isApply ? NEW_TABLES_SQL : '', jobs: isApply ? 1 : 0 })}
${execute ? 'commit;' : `do $dry$ begin raise exception 'F8_${label}_DRY_RUN_OK'; end $dry$;`}
`, label.toLowerCase());
  const out = `${r.stdout}\n${r.stderr}`;
  if (!execute) {
    if (!new RegExp(`F8_${label}_DRY_RUN_OK`).test(out)) fail(`ensayo de ${isApply ? 'aplicación' : 'reversión'} no superado: ${errorLine(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
    console.log(`F8 · ensayo de ${isApply ? 'aplicación' : 'reversión'} en revisión: correcto y revertido (${sources.map((s) => s.sha256.slice(0, 12)).join(' y ')}…).
  dentro del ensayo: huella = estado ${to} probado en Docker; filas previas sin cambios; ${isApply ? 'solo las 15 tablas de F8 (ajustes apagados y clave de tokens) y 1 trabajo de cron' : 'sin tablas de F8, sin trabajo ni archivo'}; catálogo de revisión sin cambios después`);
    process.exit(0);
  }
  if (r.status !== 0) fail(`${isApply ? 'aplicación' : 'reversión'} no realizada (la transacción no confirmó nada): ${errorLine(out)}`);
  const after = fingerprint();
  if (after !== STATES[to]) fail(`confirmada, pero el catálogo NO es el estado probado (${to}):\n  esperado ${STATES[to]}\n  actual   ${after}`);
  console.log(`F8 · ${isApply ? 'aplicadas la principal y el disparo' : 'revertidos el disparo y la principal y retirado el historial'} en revisión. Catálogo idéntico al estado ${to} probado en Docker; filas previas sin cambios.\n  huella ${after}`);
  process.exit(0);
}

if (action === 'register') {
  const texts = MIGRATIONS.map(migrationText);
  const sql = `begin;
do $fp$ declare v_fp text; begin
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f8}' then raise exception 'F8_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp; end if;
end $fp$;
${registerBlock(texts, 'REGISTER', 'f8-staging-install; catalogo verificado = estado f8 probado en Docker genesis-f8')}
${execute ? 'commit;' : "do $dry$ begin raise exception 'F8_REGISTER_DRY_RUN_OK'; end $dry$;"}
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version in ('${MIGRATIONS[0].version}', '${MIGRATIONS[1].version}') order by version;`;
  const r = runFile(sql, 'register');
  const out = `${r.stdout}\n${r.stderr}`;
  const reason = out.match(/F8_REGISTER_[A-Z_]+/)?.[0];
  if (!execute) {
    if (reason === 'F8_REGISTER_DRY_RUN_OK') { console.log(`F8 · registro (ensayo) de ${MIGRATIONS.map((m) => m.version).join(' y ')}: todas las guardas se cumplen; revertido.`); process.exit(0); }
    fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
  }
  if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
  const rows = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows ?? [];
  const okRows = rows.length === 2 && rows.every((row, i) => row.version === MIGRATIONS[i].version && row.sentencias === 1 && row.sha256_texto === texts[i].sha256);
  if (!okRows) fail(`las filas registradas no son las esperadas: ${JSON.stringify(rows.map((row) => ({ version: row.version, sentencias: row.sentencias })))}`);
  console.log(`F8 · registro: ${rows.map((row) => `${row.version} (${row.sha256_texto.slice(0, 12)}…)`).join(' y ')} · 1 sentencia cada una · historial con ${rows[0].total} versiones.`);
  process.exit(0);
}

if (action === 'functions') {
  // Despliega las tres funciones del commit actual (sin cambios pendientes en supabase/functions) con --no-verify-jwt --use-api.
  if (fingerprint() !== STATES.f8) fail('F8 no está aplicada en revisión: primero apply y register.');
  const dirty = execFileSync('git', ['status', '--porcelain', '--', 'supabase/functions', 'supabase/config.toml'], { cwd: REPO, encoding: 'utf8' }).trim();
  if (dirty) fail(`hay cambios sin commit en supabase/functions o config.toml: lo desplegado no sería el commit.\n${dirty}`);
  const t = trees();
  if (!execute) {
    console.log(`F8 · despliegue (ensayo, no se cambió nada): ${FUNCTIONS.join(', ')} con --no-verify-jwt --use-api desde ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim()}
  árboles de Git: ${Object.entries(t).map(([k, v]) => `${k} ${v.slice(0, 12)}`).join(' · ')}`);
    process.exit(0);
  }
  for (const name of FUNCTIONS) {
    const r = cli(['functions', 'deploy', name, '--project-ref', STAGING.ref, '--no-verify-jwt', '--use-api']);
    if (r.status !== 0) fail(`${name}: despliegue fallido: ${redact(`${r.stdout}\n${r.stderr}`).slice(-500)}`);
  }
  const h = hosted();
  const ok = FUNCTIONS.every((name) => h.functions?.some((f) => f.slug === name && f.status === 'ACTIVE' && f.jwt === false));
  console.log(`F8 · funciones desplegadas: ${FUNCTIONS.map((name) => { const x = h.functions?.find((f) => f.slug === name); return x ? `${name} v${x.version} ${x.status} jwt=${x.jwt}` : `${name}: NO`; }).join(' · ')}
  árboles de Git: ${Object.entries(t).map(([k, v]) => `${k} ${v.slice(0, 12)}`).join(' · ')}`);
  process.exit(ok ? 0 : 1);
}

if (action === 'app-origin') {
  // Único secreto de funciones que necesita el procesador en revisión (no es secreto: el origen de la interfaz local).
  if (!execute) { console.log(`F8 · GENESIS_APP_ORIGIN (ensayo): se fijaría a ${APP_ORIGIN} en ${STAGING.ref}; nada cambiado.`); process.exit(0); }
  const r = cli(['secrets', 'set', `GENESIS_APP_ORIGIN=${APP_ORIGIN}`, '--project-ref', STAGING.ref]);
  if (r.status !== 0) fail(`no se fijó GENESIS_APP_ORIGIN: ${redact(`${r.stdout}\n${r.stderr}`).slice(-300)}`);
  const h = hosted();
  console.log(`F8 · GENESIS_APP_ORIGIN fijado (${APP_ORIGIN}) · secretos propios: ${h.secrets?.filter((n) => !n.startsWith('SUPABASE_')).join(', ') ?? '(no disponible)'}`);
  process.exit(h.secrets?.includes('GENESIS_APP_ORIGIN') ? 0 : 1);
}

if (action === 'secrets') {
  // Crea o actualiza los dos secretos de Vault que lee el disparo: URL del proyecto de revisión y su clave secreta.
  if (process.argv[3] !== 'set') fail('uso: with-review-keys.mjs --with-secret scripts/lab/f8-staging-install.mjs secrets set [--execute]');
  const key = process.env.GENESIS_REVIEW_SECRET_KEY;
  if (!/^sb_secret_[\w-]{20,}$/.test(key ?? '')) fail('falta GENESIS_REVIEW_SECRET_KEY (usa with-review-keys.mjs --with-secret).');
  if (fingerprint() !== STATES.f8) fail('F8 no está aplicada en revisión: primero apply y register.');
  const url = `https://${STAGING.ref}.supabase.co`;
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const upsert = (name, value, description) => `case when exists (select 1 from vault.secrets where name = ${q(name)})
      then (select vault.update_secret(s.id, ${q(value)}, ${q(name)}, ${q(description)}) from vault.secrets s where s.name = ${q(name)})::text
      else vault.create_secret(${q(value)}, ${q(name)}, ${q(description)})::text end`;
  const sql = execute
    ? `select ${upsert(SECRET_NAMES[0], url, 'F8 disparo: URL del proyecto')} is not null as url, ${upsert(SECRET_NAMES[1], key, 'F8 disparo: clave secreta del proyecto')} is not null as key`
    : `select count(*) as n from vault.secrets where name in (${SECRET_NAMES.map(q).join(', ')})`;
  const r = inlineQuery(sql);
  const out = redact(`${r.stdout}\n${r.stderr}`).split(key).join('<secreto>');
  if (r.status !== 0) fail(`secretos no ${execute ? 'guardados' : 'consultados'}: ${out.slice(0, 400)}`);
  const check = rowsStaging(`select (select count(*) from vault.secrets where name in (${SECRET_NAMES.map(q).join(', ')})) as n,
    coalesce((select ds.decrypted_secret = ${q(url)} from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[0]}'), false) as url_ok,
    coalesce((select ds.decrypted_secret like 'sb\\_secret\\_%' from vault.decrypted_secrets ds where ds.name = '${SECRET_NAMES[1]}'), false) as key_shape`)[0];
  console.log(`F8 · secretos de Vault ${execute ? 'guardados' : '(ensayo: no se cambió nada)'}: ${check.n}/2 · URL de revisión: ${check.url_ok ? 'sí' : 'no'} · clave con forma de clave secreta: ${check.key_shape ? 'sí' : 'no'} (valores nunca impresos)`);
  process.exit(execute && !(Number(check.n) === 2 && check.url_ok && check.key_shape) ? 1 : 0);
}

if (action === 'processing') {
  const mode = process.argv[3];
  if (!['on', 'off'].includes(mode)) fail('uso: f8-staging-install.mjs processing on|off [--execute]');
  if (fingerprint() !== STATES.f8) fail('F8 no está aplicada en revisión.');
  if (mode === 'on') {
    const s = rowsStaging(`select (select count(*) from vault.secrets where name in ('${SECRET_NAMES.join("','")}')) as n,
      (select count(*) from cron.job where jobname = '${JOB}' and active) as job,
      (select delivery_mode from private.email_settings where id) as mode`)[0];
    if (Number(s.n) !== 2 || Number(s.job) !== 1 || s.mode !== 'sandbox') fail(`antes de activar: secretos ${s.n}/2, trabajo de cron activo ${s.job}/1 y modo ${s.mode} (debe ser sandbox).`);
    const h = hosted();
    if (!FUNCTIONS.every((name) => h.functions?.some((f) => f.slug === name && f.status === 'ACTIVE')) || !h.secrets?.includes('GENESIS_APP_ORIGIN')) {
      fail('antes de activar: las tres funciones desplegadas y GENESIS_APP_ORIGIN fijado.');
    }
  }
  const before = rowsStaging('select (select count(*) from private.email_outbox) as outbox')[0];
  if (execute) {
    const r = runFile(`update private.email_settings set processing_enabled = ${mode === 'on'} where id;
select processing_enabled as on from private.email_settings where id;`, 'processing');
    if (r.status !== 0) fail(`no se cambió el interruptor: ${errorLine(`${r.stdout}\n${r.stderr}`)}`);
  }
  const after = rowsStaging('select (select processing_enabled from private.email_settings where id) as on, (select count(*) from private.email_outbox) as outbox')[0];
  console.log(`F8 · procesamiento ${execute ? (after.on ? 'ACTIVADO' : 'apagado') : `sin cambios (ensayo; ahora ${after.on ? 'activado' : 'apagado'})`} · cola ${before.outbox} → ${after.outbox} (activar no encola nada: las reglas nacen apagadas y nunca escriben a la cartera antigua)`);
  process.exit(0);
}

fail('uso: f8-staging-install.mjs status | snapshot save|compare [--as <n>] | rehearse | apply [--execute] | register [--execute] | revert [--execute] | functions [--execute] | app-origin [--execute] | secrets set [--execute] | processing on|off [--execute]');

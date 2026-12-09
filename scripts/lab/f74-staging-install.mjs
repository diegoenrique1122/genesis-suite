// F7.4 de diciembre · Instalación persistente, registro y reversión verificables en el proyecto de REVISIÓN
// (genesis-f5-review, tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f74-staging-install.mjs status
//   node scripts/lab/f74-staging-install.mjs snapshot save|compare [--as <nombre>] -> instantánea externa (solo lectura)
//   node scripts/lab/f74-staging-install.mjs rehearse                -> aplicar → registrar → revertir en UNA transacción revertida
//   node scripts/lab/f74-staging-install.mjs apply                   -> ensayo en revisión (se revierte siempre)
//   node scripts/lab/f74-staging-install.mjs apply --execute         -> aplica SOLO con la aprobación de Diego
//   node scripts/lab/f74-staging-install.mjs register [--execute]
//   node scripts/lab/f74-staging-install.mjs revert [--execute]      -> reversión exacta y retirada del historial (ensayo sin --execute)
// Migración: 20261209010000_genesis_f7_4_custom_badges. CREA private.coach_badge_templates y private.coach_badge_awards (vacías,
// RLS sin permisos de cliente), 4 índices, 1 disparador de guarda y 12 funciones (11 privadas sin EXECUTE para clientes y la RPC
// public.genesis_coach_badges, EXECUTE solo authenticated). No cambia ninguna fila ni tabla existente; las claves foráneas de
// las tablas nuevas hacia coaches_profile y athletes_profile añaden los disparadores internos de integridad de PostgreSQL.
// Reversión: supabase/rollbacks/20261209010000_genesis_f7_4_custom_badges.revert.sql.
// Mismo procedimiento que F7.2 (scripts/lab/f7-staging-install.mjs), con dos diferencias porque F7.4 crea tablas:
// - la guarda de datos calcula el hash de las filas de las tablas que existían ANTES (lista fijada al empezar la transacción:
//   public y private sin las de F7.4, auth.users, auth.identities y storage.objects) y comprueba aparte que las únicas tablas
//   nuevas son las dos de F7.4 y están vacías;
// - revertir se niega si las tablas de F7.4 tienen filas: la reversión con filas archivaría logros en private.f74_archive_* y
//   eso requiere una decisión expresa (en revisión, primero se limpian los datos QA del encargo).
// Como en F7.2: el texto es el blob de Git del commit actual (sha256 comprobado, sin CR), nunca la copia de trabajo; antes de
// aplicar, el catálogo de revisión debe ser EXACTAMENTE la base medida en Docker genesis-f7, y dentro de la MISMA transacción el
// resultado debe ser exactamente el estado aplicado medido en Docker (scripts/lab/f74-migration-cycle.mjs, C.2 = C.7); si algo
// no cuadra, la transacción se revierte entera. El registro inserta UNA fila solo si el texto, la ausencia previa, el orden y el
// catálogo cuadran, en la misma transacción.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Medidas en Docker genesis-f7 (.lab/f7/f74-migration-cycle.json, ciclo 19/19 del 9 dic 2026): base = revisión hoy (F7.2
// instalada, historial 105; F7.3 no tiene migración); f74 = con F7.4 (misma huella al aplicar y al reaplicar). La reversión sin
// filas devuelve la base exacta.
const STATES = {
  base: '245|82|46|65|6924d181ba9da364e8d5ff1015276359|e0995e2c01eea2db2a1e02e48b615382|fa3c0371504b20f2703e284bf6216b72|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70',
  f74: '257|82|47|67|32e3e2e7f8180d678a3b0e524f08424e|e0995e2c01eea2db2a1e02e48b615382|5f72238015d93312b4eb4e34d46b75a7|7f9fb3ee301cab6d042932913af64371|994287aa7c68d6e1441d489952782e4e|2bbb1c887947d7f91bc21da96ae602cb',
};
const M = { version: '20261209010000', name: 'genesis_f7_4_custom_badges', previous: '20261207010000' };
const NEW_TABLES = ['private.coach_badge_awards', 'private.coach_badge_templates'];
const TAG = '$f74_migration_text$';

const action = process.argv[2];
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';

// Lista de tablas previas (fijada al empezar) y hash de sus filas; se calcula dos veces dentro de la misma transacción.
const GUARD_SETUP = `create temp table f74_tables on commit drop as
  select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables
  where schemaname in ('public', 'private') and tablename not in ('coach_badge_templates', 'coach_badge_awards') and tablename not like 'f74\\_archive\\_%'
  union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects';
create function pg_temp.f74_data_hash() returns text language plpgsql as $h$
declare r record; acc text := ''; h text;
begin
  for r in select t from f74_tables order by 1 loop
    execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || count(*) from %s x', ',', '-', r.t) into h;
    acc := acc || r.t || '=' || h || ';';
  end loop;
  return md5(acc);
end
$h$;
-- Tablas de public y private que no estaban al empezar (nombres ordenados, separados por comas).
create function pg_temp.f74_new_tables() returns text language sql as $n$
  select coalesce(string_agg(t, ',' order by t), '') from (
    select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
    except select t from f74_tables) x;
$n$;`;
const NEW_TABLES_SQL = NEW_TABLES.join(',');
// Las tablas de F7.4 recién creadas están vacías (si existen).
const EMPTY_F74 = `(to_regclass('private.coach_badge_templates') is null or not exists (select 1 from private.coach_badge_templates))
    and (to_regclass('private.coach_badge_awards') is null or not exists (select 1 from private.coach_badge_awards))`;

function gitText(path) {
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail(`${path}: el texto contiene el delimitador reservado.`);
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}
const stripTx = (text) => text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
function runFile(sqlText, label) {
  const dir = resolve(REPO, '.lab/f74');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}
const errorLine = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F74_/.test(l)).join(' ').slice(0, 600);

// La reversión retira también la fila del historial (si está registrada), en la MISMA transacción, como en F6 y F7.2.
const UNREGISTER = `do $unregister$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F74_REVERT_LATER_VERSION_PRESENT';
  end if;
  delete from supabase_migrations.schema_migrations where version = '${M.version}' and name = '${M.name}';
end
$unregister$;`;

function guardedScript({ body, expected, expectedNew, label, extra = '', pre = '' }) {
  return `begin;
${GUARD_SETUP}
create temp table f74_guard on commit drop as select pg_temp.f74_data_hash() as h;
${pre}
${body}
${extra}
do $guard$
declare v_fp text; v_new text;
begin
  if pg_temp.f74_data_hash() <> (select h from f74_guard) then
    raise exception 'F74_${label}_DATA_CHANGED';
  end if;
  v_new := pg_temp.f74_new_tables();
  if v_new <> '${expectedNew}' then
    raise exception 'F74_${label}_UNEXPECTED_TABLES %', v_new;
  end if;
  if not (${EMPTY_F74}) then
    raise exception 'F74_${label}_F74_ROWS_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${expected}' then
    raise exception 'F74_${label}_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  ${execute ? '' : `raise exception 'F74_${label}_DRY_RUN_OK %', v_fp;`}
end
$guard$;
${execute ? 'commit;' : ''}`;
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const registered = rowsStaging(`select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('${M.previous}','${M.version}')`)[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  const last = rowsStaging('select max(version) as v from supabase_migrations.schema_migrations')[0].v;
  const residue = rowsStaging("select count(*) as n from auth.users where email like 'f0-%@example.test'")[0].n;
  const f74 = rowsStaging(`select to_regclass('private.coach_badge_templates') is not null as tables,
    to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null as rpc,
    to_regclass('private.f74_archive_coach_badge_templates') is not null or to_regclass('private.f74_archive_coach_badge_awards') is not null as archive`)[0];
  console.log(`F7.4 revisión · estado del catálogo: ${stateOf(fp)}
  huella ${fp}
  versiones previa/F7.4 registradas: ${registered ?? 'ninguna'} · historial: ${total} (última ${last}) · cuentas f0-* residuales: ${residue}
  tablas F7.4: ${f74.tables ? 'sí' : 'no'} · RPC F7.4: ${f74.rpc ? 'sí' : 'no'} · archivo private.f74_archive_*: ${f74.archive ? 'SÍ' : 'no'}`);
  process.exit(0);
}
if (action === 'snapshot') {
  // Instantánea externa de los datos (además de la guarda dentro de la transacción): recuento y md5 de cada tabla de public y
  // private, auth.users, auth.identities y storage.objects, y huella de los trabajos de cron. Solo lectura.
  //   snapshot save     -> .lab/f74/snapshot-before.json
  //   snapshot compare  -> compara con la guardada; las dos tablas de F7.4 solo se aceptan como nuevas si el catálogo es f74 y
  //                        están vacías
  //   --as <nombre>     -> otra instantánea (.lab/f74/snapshot-<nombre>.json), p. ej. para una batería alojada sin tocar la
  //                        de la instalación
  const mode = process.argv[3];
  if (!['save', 'compare'].includes(mode)) fail('uso: f74-staging-install.mjs snapshot save|compare [--as <nombre>]');
  const name = process.argv[4] === '--as' ? process.argv[5] : 'before';
  if (!/^[a-z0-9-]{1,40}$/.test(name ?? '')) fail('--as admite solo minúsculas, dígitos y guiones');
  const rows = rowsStaging(`select s.t, (xpath('/row/h/text()', query_to_xml(format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) as h from %s x', ',', '-', ':', s.t), false, true, '')))[1]::text as h
    from (select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
          union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects') s order by s.t`);
  const cron = rowsStaging(`select case when to_regclass('cron.job') is null then 'sin cron' else (xpath('/row/h/text()', query_to_xml('select coalesce(md5(string_agg(jobname || '':'' || schedule || '':'' || command || '':'' || active::text, '','' order by jobname)), ''-'') || '':'' || count(*) as h from cron.job', false, true, '')))[1]::text end as h`)[0].h;
  const snap = { at: new Date().toISOString(), fingerprint: fingerprint(), cron, tables: Object.fromEntries(rows.map((r) => [r.t, r.h])) };
  const file = resolve(REPO, `.lab/f74/snapshot-${name}.json`);
  if (mode === 'save') {
    mkdirSync(resolve(REPO, '.lab/f74'), { recursive: true });
    writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`);
    console.log(`F7.4 · instantánea «${name}» guardada: ${rows.length} tablas · cron ${cron} · huella ${stateOf(snap.fingerprint)} (${snap.fingerprint.slice(0, 40)}…)`);
    process.exit(0);
  }
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const changed = Object.keys(before.tables).filter((t) => before.tables[t] !== snap.tables[t]);
  const added = Object.keys(snap.tables).filter((t) => !(t in before.tables));
  const expectedAdded = stateOf(snap.fingerprint) === 'f74' && stateOf(before.fingerprint) === 'base'
    ? added.filter((t) => NEW_TABLES.includes(t) && /^-:0$/.test(snap.tables[t])) : [];
  const unexpected = added.filter((t) => !expectedAdded.includes(t));
  console.log(`F7.4 · instantánea comparada con la de ${before.at}:
  tablas previas: ${Object.keys(before.tables).length} · con cambios: ${changed.length ? changed.join(', ') : 'ninguna'}
  tablas nuevas: ${added.length ? added.map((t) => `${t} (${snap.tables[t]}${expectedAdded.includes(t) ? ', vacía, esperada de F7.4' : ', NO ESPERADA'})`).join(', ') : 'ninguna'}
  cron: ${before.cron === cron ? 'igual' : `DISTINTO (${before.cron} → ${cron})`}
  huella del catálogo: ${before.fingerprint === snap.fingerprint ? `igual (${stateOf(snap.fingerprint)})` : `${stateOf(before.fingerprint)} → ${stateOf(snap.fingerprint)}`}`);
  process.exit(changed.length || unexpected.length || before.cron !== cron ? 1 : 0);
}
if (!['rehearse', 'apply', 'register', 'revert'].includes(action)) fail('uso: f74-staging-install.mjs status | snapshot save|compare | rehearse | apply [--execute] | register [--execute] | revert [--execute]');

if (action === 'rehearse') {
  // Lote completo en UNA transacción que se revierte siempre: aplicar → huella f74, datos intactos, solo las dos tablas nuevas y
  // vacías → registrar (guardas) → revertir → huella base exacta, sin tablas nuevas y datos intactos. Nada queda en revisión.
  const mig = gitText(`supabase/migrations/${M.version}_${M.name}.sql`);
  const rev = gitText(`supabase/rollbacks/${M.version}_${M.name}.revert.sql`);
  const before = fingerprint();
  if (before !== STATES.base) fail(`el catálogo de revisión no es la base probada:\n  esperado ${STATES.base}\n  actual   ${before}`);
  const r = runFile(`begin;
${GUARD_SETUP}
create temp table f74_guard on commit drop as select pg_temp.f74_data_hash() as h,
  (select count(*) from supabase_migrations.schema_migrations) as n;
${stripTx(mig.text)}
do $applied$
declare v_text text := ${TAG}${mig.text}${TAG}; v_fp text; v_new text;
begin
  if pg_temp.f74_data_hash() <> (select h from f74_guard) then raise exception 'F74_REHEARSE_APPLY_DATA_CHANGED'; end if;
  v_new := pg_temp.f74_new_tables();
  if v_new <> '${NEW_TABLES_SQL}' then raise exception 'F74_REHEARSE_APPLY_UNEXPECTED_TABLES %', v_new; end if;
  if not (${EMPTY_F74}) then raise exception 'F74_REHEARSE_APPLY_F74_ROWS_PRESENT'; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f74}' then raise exception 'F74_REHEARSE_APPLY_NOT_TESTED_STATE %', v_fp; end if;
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${mig.sha256}' then
    raise exception 'F74_REHEARSE_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F74_REHEARSE_ALREADY_REGISTERED';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F74_REHEARSE_PREVIOUS_NOT_REGISTERED';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F74_REHEARSE_LATER_VERSION_PRESENT';
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f74-staging-install rehearse (revertido)');
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f74_guard) + 1 then
    raise exception 'F74_REHEARSE_REGISTER_COUNT';
  end if;
end
$applied$;
${stripTx(rev.text)}
${UNREGISTER}
do $reverted$
declare v_fp text; v_new text;
begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f74_guard) then
    raise exception 'F74_REHEARSE_UNREGISTER_COUNT';
  end if;
  if pg_temp.f74_data_hash() <> (select h from f74_guard) then raise exception 'F74_REHEARSE_REVERT_DATA_CHANGED'; end if;
  v_new := pg_temp.f74_new_tables();
  if v_new <> '' then raise exception 'F74_REHEARSE_REVERT_TABLES_LEFT %', v_new; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.base}' then raise exception 'F74_REHEARSE_REVERT_NOT_BASE %', v_fp; end if;
  raise exception 'F74_REHEARSE_OK';
end
$reverted$;
`, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  if (!/F74_REHEARSE_OK/.test(out)) fail(`ensayo completo no superado: ${errorLine(out)}`);
  if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F7.4 · ensayo completo en revisión (una transacción revertida):
  aplicar ${mig.sha256.slice(0, 12)}… → huella = estado f74 de Docker, filas previas intactas, solo ${NEW_TABLES.join(' y ')} nuevas y vacías
  registrar ${M.version} tras ${M.previous} (texto con el mismo sha256, sin versión posterior)
  revertir ${rev.sha256.slice(0, 12)}… y retirar la fila del historial → huella = base exacta, sin tablas nuevas, filas previas intactas
  después: catálogo de revisión sin cambios (${stateOf(fingerprint())}); historial ${total}`);
  process.exit(0);
}

if (action === 'apply' || action === 'revert') {
  const isApply = action === 'apply';
  const source = isApply
    ? gitText(`supabase/migrations/${M.version}_${M.name}.sql`)
    : gitText(`supabase/rollbacks/${M.version}_${M.name}.revert.sql`);
  const from = isApply ? 'base' : 'f74';
  const to = isApply ? 'f74' : 'base';
  const label = isApply ? 'APPLY' : 'REVERT';
  const before = fingerprint();
  if (isApply && before === STATES.f74) fail('F7.4 ya está aplicada en revisión (catálogo = estado f74); no se reaplica.');
  if (!isApply && before === STATES.base) fail('F7.4 no está aplicada en revisión (catálogo = base); no hay nada que revertir.');
  if (before !== STATES[from]) fail(`el catálogo de revisión no es el estado previo probado (${from}):\n  esperado ${STATES[from]}\n  actual   ${before}`);
  if (!isApply) {
    const rows = rowsStaging('select (select count(*) from private.coach_badge_templates) + (select count(*) from private.coach_badge_awards) as n')[0].n;
    if (Number(rows) !== 0) fail(`las tablas de F7.4 tienen ${rows} filas: limpia antes los datos QA del encargo. Con datos reales, revertir los archivaría en private.f74_archive_* y eso requiere una decisión expresa.`);
  }
  // Al aplicar, las únicas tablas nuevas deben ser las dos de F7.4 (vacías); al revertir, ninguna (la lista previa ya las excluye).
  const r = runFile(guardedScript({ body: stripTx(source.text), expected: STATES[to], expectedNew: isApply ? NEW_TABLES_SQL : '', label, extra: isApply ? '' : UNREGISTER }), label.toLowerCase());
  const out = `${r.stdout}\n${r.stderr}`;
  if (!execute) {
    const fp = out.match(new RegExp(`F74_${label}_DRY_RUN_OK ([0-9a-f|]+)`))?.[1];
    if (!fp) fail(`ensayo de ${source.path} no superado: ${errorLine(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
    console.log(`F7.4 · ensayo de ${isApply ? 'aplicación' : 'reversión'} en revisión: correcto y revertido (sha256 ${source.sha256.slice(0, 12)}…).
  huella dentro del ensayo ${fp} = estado ${to} probado en Docker
  filas de las tablas previas sin cambios dentro de la transacción; ${isApply ? `tablas nuevas: ${NEW_TABLES.join(' y ')} (vacías)` : 'sin tablas de F7.4 ni archivo'}; catálogo de revisión sin cambios después`);
    process.exit(0);
  }
  if (r.status !== 0) fail(`${isApply ? 'aplicación' : 'reversión'} de ${source.path} no realizada (la transacción no confirmó nada): ${errorLine(out)}`);
  const after = fingerprint();
  if (after !== STATES[to]) fail(`confirmada, pero el catálogo NO es el estado probado (${to}):\n  esperado ${STATES[to]}\n  actual   ${after}`);
  console.log(`F7.4 · ${isApply ? 'aplicada' : 'revertida y retirada del historial'} en revisión (sha256 ${source.sha256.slice(0, 12)}…). Catálogo idéntico al estado ${to} probado en Docker; filas previas sin cambios.\n  huella ${after}`);
  process.exit(0);
}

const { text, sha256 } = gitText(`supabase/migrations/${M.version}_${M.name}.sql`);
const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F74_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F74_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F74_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F74_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f74}' then
    raise exception 'F74_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f74-staging-install; catalogo verificado = estado f74 probado en Docker genesis-f7; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F74_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
const r = runFile(sql, 'register');
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F74_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F74_REGISTER_DRY_RUN_OK') { console.log(`F7.4 · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F7.4 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

// F5.2b · Genera supabase/migrations/20261205030000_genesis_f5_training_insights_facts.sql y su reversión.
//   node scripts/lab/f5-build-facts-migration.mjs          -> escribe ambos archivos
//   node scripts/lab/f5-build-facts-migration.mjs --check  -> comprueba que los archivos versionados son los generados
// Rendimiento (hallazgo de la aceptación acotada en revisión, F5.5): la cola de «Hoy» recalculaba en cada lectura el JSON de
// todas las sesiones de la ventana. Las sesiones son inmutables, así que los hechos por ejercicio y las apariciones por
// identidad se derivan UNA vez al registrarlas (disparador por sentencia) con la MISMA derivación que hacía la lectura.
// La nueva lectura es la de F5.2 con la fuente cambiada (scripts/lab/f5-facts-transform.mjs); la migración comprueba en la
// misma transacción que la salida es idéntica para todos los atletas con sesiones y todos los coaches.
// La reversión reinstala el texto EXACTO de F5.2 y retira lo derivado (no son datos de auditoría: se rederivan al reinstalar).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { f52InsightRowsBlock, factsInsightRowsBlock } from './f5-facts-transform.mjs';

const REPO = resolve(import.meta.dirname, '..', '..');
export const OUT = 'supabase/migrations/20261205030000_genesis_f5_training_insights_facts.sql';
export const REVERT = 'supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql';
const SIG = "'private.genesis_training_insight_rows(uuid[],uuid,timestamptz,text)'::regprocedure";
// md5 de pg_get_functiondef (sin CR) de insight_rows de F5.2 instalada en Docker genesis-f5 y en revisión (5 dic 2026).
export const F52_INSIGHT_ROWS_MD5 = 'a2e31664376ba7dc52cb8757e8c987e9';
const FN_MD5 = `md5(replace(pg_catalog.pg_get_functiondef(${SIG}), chr(13), ''))`;

const FACT_COLUMNS = ['session_id', 'ord', 'athlete_id', 'local_date', 'completed_at', 'week_start', 'has_detail', 'idx', 'rx_name',
  'rx_label', 'rx_equipment', 'rx_prescription', 'rx_pattern', 'rx_identity', 'rx_identity_source', 'rx_group', 'recorded', 'sub',
  'om', 'done', 'skipped', 'b_0_4', 'b_5', 'b_gt_5', 'b_unrec', 'eligible', 'best', 'rules_version', 'catalog_version'];
const OCC_COLUMNS = ['session_id', 'identity', 'athlete_id', 'local_date', 'completed_at', 'in_session', 'idx', 'pre_gap', 'role',
  'equipment', 'prescription', 'source', 'done', 'eligible', 'best', 'rules_version', 'catalog_version'];

const TABLES = `create table private.training_exercise_facts (
  session_id uuid not null references public.athlete_training_sessions (id) on delete cascade,
  ord integer not null,
  athlete_id uuid not null,
  local_date date not null,
  completed_at timestamptz not null,
  week_start date not null,
  -- Nulo cuando la sesión no tiene la clave «exercises» (p. ej. '{}'): misma semántica de tres valores que la lectura de F5.2.
  has_detail boolean,
  idx integer not null,
  rx_name text,
  rx_label text,
  rx_equipment text,
  rx_prescription text not null,
  rx_pattern text,
  rx_identity text,
  rx_identity_source text not null,
  rx_group text,
  recorded boolean not null,
  sub jsonb,
  om jsonb,
  done integer not null,
  skipped integer not null,
  b_0_4 integer not null,
  b_5 integer not null,
  b_gt_5 integer not null,
  b_unrec integer not null,
  eligible integer not null,
  best jsonb,
  rules_version text not null,
  catalog_version text not null,
  primary key (session_id, ord)
);
create index training_exercise_facts_athlete_date_idx on private.training_exercise_facts (athlete_id, local_date);
alter table private.training_exercise_facts enable row level security;
revoke all on table private.training_exercise_facts from public, anon, authenticated, service_role;
comment on table private.training_exercise_facts is
  'F5.2b · Hechos por ejercicio prescrito de cada sesión de Trainer Pro (identidad, grupo, sustitución, omisión y series '
  'agregadas por categoría de RIR y e1RM representativo), derivados UNA vez al registrar la sesión, que es inmutable. '
  'Derivados, no auditoría: la fuente sigue siendo public.athlete_training_sessions. Sin acceso de clientes.';

create table private.training_exercise_occurrences (
  session_id uuid not null references public.athlete_training_sessions (id) on delete cascade,
  identity text not null,
  athlete_id uuid not null,
  local_date date not null,
  completed_at timestamptz not null,
  in_session integer not null,
  idx integer not null,
  pre_gap text,
  role text not null,
  equipment text,
  prescription text,
  source text not null,
  done integer not null,
  eligible integer not null,
  best jsonb,
  rules_version text not null,
  catalog_version text not null,
  primary key (session_id, identity)
);
create index training_exercise_occurrences_rank_idx on private.training_exercise_occurrences
  (athlete_id, identity, local_date desc, completed_at desc, session_id desc);
alter table private.training_exercise_occurrences enable row level security;
revoke all on table private.training_exercise_occurrences from public, anon, authenticated, service_role;
comment on table private.training_exercise_occurrences is
  'F5.2b · Apariciones por identidad comparable y sesión (prescrito o sustituto con catálogo), derivadas de '
  'private.training_exercise_facts al registrar la sesión. Base de las tendencias. Sin acceso de clientes.';`;

const FACTS_FN = readFileSync(resolve(REPO, 'scripts/lab/f5-facts-derivation.sql'), 'utf8').replace(/\r\n/g, '\n').trim();

const CAPTURE = `create or replace function private.genesis_training_exercise_facts_capture()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_ids uuid[];
begin
  select pg_catalog.array_agg(n.id) into v_ids from changed_sessions n;
  if v_ids is null then
    return null;
  end if;
  -- Las sesiones son de solo inserción para los clientes (RPC). Si un administrador cambiara una con SQL, sus filas
  -- derivadas se rehacen aquí para que nunca queden desfasadas.
  if tg_op = 'UPDATE' then
    delete from private.training_exercise_occurrences o where o.session_id = any(v_ids);
    delete from private.training_exercise_facts f where f.session_id = any(v_ids);
  end if;
  insert into private.training_exercise_facts (${FACT_COLUMNS.join(', ')})
  select ${FACT_COLUMNS.map((c) => `f.${c}`).join(', ')} from private.genesis_training_exercise_facts(v_ids) f;
  insert into private.training_exercise_occurrences (${OCC_COLUMNS.join(', ')})
  select ${OCC_COLUMNS.map((c) => `o.${c}`).join(', ')} from private.genesis_training_exercise_occurrences(v_ids) o;
  return null;
end;
$$;
comment on function private.genesis_training_exercise_facts_capture() is
  'F5.2b · Deriva hechos y apariciones de las sesiones insertadas (o rehace las de las actualizadas), por sentencia. '
  'No valida ni modifica la sesión: la validación sigue siendo la de la RPC de Trainer Pro.';

create trigger genesis_f5_training_exercise_facts
after insert on public.athlete_training_sessions
referencing new table as changed_sessions
for each statement execute function private.genesis_training_exercise_facts_capture();

create trigger genesis_f5_training_exercise_facts_refresh
after update on public.athlete_training_sessions
referencing new table as changed_sessions
for each statement execute function private.genesis_training_exercise_facts_capture();`;

const DATA_BEFORE = (table) => `create temporary table ${table} on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select md5(coalesce(string_agg(to_jsonb(r)::text, ',' order by r.id), '')) from private.training_volume_references r) as references_hash,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash;`;
const DATA_ASSERT = (table, code) => `  if (select (b.sessions, b.sessions_hash, b.references_hash, b.decisions_hash, b.events_hash) from ${table} b)
     is distinct from (select (x.sessions, x.sessions_hash, x.references_hash, x.decisions_hash, x.events_hash) from (
       select
         (select count(*) from public.athlete_training_sessions) as sessions,
         (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
           ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
         (select md5(coalesce(string_agg(to_jsonb(r)::text, ',' order by r.id), '')) from private.training_volume_references r) as references_hash,
         (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
         (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash) x) then
    raise exception '${code}';
  end if;`;
// Salida de la lectura para todos los atletas con sesiones (READ) y todos los coaches con atletas (CARDS), en el mismo instante.
const OUTPUTS = (table) => `create temporary table ${table} on commit drop as
select k.mode, k.key,
  (select md5(coalesce(string_agg(r.athlete_id::text || r.kind || r.payload::text, '#' order by r.athlete_id, r.kind, r.payload::text), ''))
   from private.genesis_training_insight_rows(k.athletes, k.coach, now(), k.mode) r) as h
from (
  select 'READ'::text as mode, ap.id as key, array[ap.id] as athletes, ap.coach_id as coach
  from public.athletes_profile ap
  where exists (select 1 from public.athlete_training_sessions s where s.athlete_id = ap.id)
  union all
  select 'CARDS', cp.id, array(select ap.id from public.athletes_profile ap where ap.coach_id = cp.id order by ap.id), cp.id
  from public.coaches_profile cp
  where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id)
) k;`;
const OUTPUTS_ASSERT = (a, b, code) => `  if exists (select 1 from ${a} x full join ${b} y on y.mode = x.mode and y.key = x.key
             where x.h is distinct from y.h) then
    raise exception '${code}';
  end if;`;

const facts = factsInsightRowsBlock(REPO);
const f52 = f52InsightRowsBlock(REPO);

const migration = `-- GENESIS OS — F5.2b · Hechos de entrenamiento derivados al registrar la sesión (rendimiento de la cola «Hoy» y de la
-- lectura F5). Lote de diciembre, 5 dic 2026. Requiere F5.2 (20261205020000) sin cambios. Generada por
-- scripts/lab/f5-build-facts-migration.mjs (no editar a mano).
--
-- Por qué: la aceptación acotada en revisión (F5.5) midió la cola de «Hoy» de un coach Élite con 149 atletas y Trainer Pro
-- detallado en 2,2 s de media en el servidor (F4 sola: 1,0 s). La lectura F5 expandía en cada lectura el JSON de todas las
-- sesiones de la ventana de 8 semanas. Las sesiones son inmutables (solo inserción), así que esa derivación se hace una vez.
--
-- Tablas que toca:
-- - CREA private.training_exercise_facts (un registro por ejercicio prescrito de cada sesión) y
--   private.training_exercise_occurrences (apariciones por identidad comparable y sesión). Derivadas, privadas, sin acceso de
--   clientes, con borrado en cascada desde la sesión. Se rellenan con las sesiones existentes en esta misma transacción.
-- - AÑADE a public.athlete_training_sessions dos disparadores por sentencia: AFTER INSERT (deriva las filas de las sesiones
--   nuevas) y AFTER UPDATE (las rehace si un administrador cambiara una sesión con SQL; los clientes no pueden). No validan,
--   no cambian la sesión ni la RPC de escritura (misma vía, misma validación de F5.1).
-- - LEE (sin escribir) sesiones, el catálogo F5.1 y los parámetros de F5.2.
-- Funciones: crea private.genesis_training_exercise_facts(uuid[]), private.genesis_training_exercise_occurrences(uuid[]) y
-- private.genesis_training_exercise_facts_capture(); redefine private.genesis_training_insight_rows (misma firma, mismos
-- permisos, misma salida: se comprueba en esta transacción para todos los atletas con sesiones y todos los coaches).
-- Reglas sin cambios (f5-insights-1, f5-muscle-groups-1, f5-catalog-1). Un cambio de reglas o de catálogo exige una migración
-- que vuelva a derivar las filas (las filas guardan la versión con la que se derivaron y la lectura filtra por ella).
--
-- Reversión: supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql (reinstala el texto exacto de
-- F5.2 y retira lo derivado; sesiones, referencias y decisiones intactas; misma salida).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regprocedure('private.genesis_training_insights_params()') is null
     or to_regclass('private.training_volume_references') is null
     or to_regclass('private.training_exercise_catalog') is null then
    raise exception 'GENESIS_F5_FACTS_REQUIRES_F52';
  end if;
  if to_regclass('private.training_exercise_facts') is not null
     or to_regclass('private.training_exercise_occurrences') is not null
     or exists (select 1 from pg_catalog.pg_trigger
                where tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')) then
    raise exception 'GENESIS_F5_FACTS_ALREADY_APPLIED';
  end if;
  if ${FN_MD5} <> '${F52_INSIGHT_ROWS_MD5}' then
    raise exception 'GENESIS_F5_FACTS_BASELINE_MISMATCH insight_rows';
  end if;
end
$preflight$;

${DATA_BEFORE('f5_facts_data_before')}

-- Salida de la lectura de F5.2 antes de cambiar nada (mismo instante: now() es fijo en la transacción).
${OUTPUTS('f5_facts_outputs_before')}

-- ------------------------------------------------------------------------------------------------ tablas derivadas
${TABLES}

-- ------------------------------------------------------------------------------------------------ derivación (una vez)
${FACTS_FN}

-- ------------------------------------------------------------------------------------------------ captura al registrar
${CAPTURE}

-- ------------------------------------------------------------------------------------------------ relleno de lo existente
insert into private.training_exercise_facts (${FACT_COLUMNS.join(', ')})
select ${FACT_COLUMNS.map((c) => `f.${c}`).join(', ')}
from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s)) f;
insert into private.training_exercise_occurrences (${OCC_COLUMNS.join(', ')})
select ${OCC_COLUMNS.map((c) => `o.${c}`).join(', ')}
from private.genesis_training_exercise_occurrences(array(select s.id from public.athlete_training_sessions s)) o;
-- Estadísticas del planificador para las tablas recién rellenadas (sin ellas la nueva lectura elige planes peores).
analyze private.training_exercise_facts;
analyze private.training_exercise_occurrences;

-- ------------------------------------------------------------------------------------------------ lectura desde los hechos
${facts}
-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_training_exercise_facts(uuid[]) from public, anon, authenticated;
revoke all on function private.genesis_training_exercise_occurrences(uuid[]) from public, anon, authenticated;
revoke all on function private.genesis_training_exercise_facts_capture() from public, anon, authenticated;
revoke all on function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ aserciones
${OUTPUTS('f5_facts_outputs_after')}

do $assert$
begin
${DATA_ASSERT('f5_facts_data_before', 'GENESIS_F5_FACTS_DATA_CHANGED')}
${OUTPUTS_ASSERT('f5_facts_outputs_before', 'f5_facts_outputs_after', 'GENESIS_F5_FACTS_OUTPUT_CHANGED')}
  -- El relleno es exactamente la derivación de todas las sesiones existentes.
  if (select count(*) from private.training_exercise_facts)
     <> (select count(*) from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s)))
     or (select count(*) from private.training_exercise_occurrences)
     <> (select count(*) from private.genesis_training_exercise_occurrences(array(select s.id from public.athlete_training_sessions s))) then
    raise exception 'GENESIS_F5_FACTS_BACKFILL_INCOMPLETE';
  end if;
  if has_table_privilege('authenticated', 'private.training_exercise_facts', 'select')
     or has_table_privilege('anon', 'private.training_exercise_facts', 'select')
     or has_table_privilege('authenticated', 'private.training_exercise_occurrences', 'select')
     or has_table_privilege('anon', 'private.training_exercise_occurrences', 'select')
     or has_function_privilege('authenticated', 'private.genesis_training_exercise_facts(uuid[])', 'execute')
     or has_function_privilege('authenticated', ${SIG}, 'execute') then
    raise exception 'GENESIS_F5_FACTS_GRANTS';
  end if;
  if (select count(*) from pg_catalog.pg_trigger
      where tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')
        and tgrelid = 'public.athlete_training_sessions'::regclass and tgenabled = 'O') <> 2 then
    raise exception 'GENESIS_F5_FACTS_TRIGGER_MISSING';
  end if;
end
$assert$;

commit;
`;

const revert = `-- GENESIS OS — Reversión de F5.2b (20261205030000_genesis_f5_training_insights_facts). Generada por
-- scripts/lab/f5-build-facts-migration.mjs (no editar a mano).
-- Reinstala el texto EXACTO de private.genesis_training_insight_rows de F5.2 y retira el disparador, las funciones de
-- derivación y las dos tablas derivadas. Lo retirado es derivado (se vuelve a derivar al reinstalar): sesiones, referencias,
-- decisiones y registro de la cola no cambian, y la salida de la lectura es la misma (se comprueba).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.training_exercise_facts') is null
     or to_regclass('private.training_exercise_occurrences') is null
     or (select count(*) from pg_catalog.pg_trigger
         where tgname in ('genesis_f5_training_exercise_facts', 'genesis_f5_training_exercise_facts_refresh')) <> 2 then
    raise exception 'GENESIS_F5_FACTS_NOT_APPLIED';
  end if;
end
$preflight$;

${DATA_BEFORE('f5_facts_revert_data_before')}

${OUTPUTS('f5_facts_revert_outputs_before')}

drop trigger genesis_f5_training_exercise_facts_refresh on public.athlete_training_sessions;
drop trigger genesis_f5_training_exercise_facts on public.athlete_training_sessions;
drop function private.genesis_training_exercise_facts_capture();

${f52}
revoke all on function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text) from public, anon, authenticated;

drop function private.genesis_training_exercise_occurrences(uuid[]);
drop function private.genesis_training_exercise_facts(uuid[]);
drop table private.training_exercise_occurrences;
drop table private.training_exercise_facts;

${OUTPUTS('f5_facts_revert_outputs_after')}

do $assert$
begin
  if ${FN_MD5} <> '${F52_INSIGHT_ROWS_MD5}' then
    raise exception 'GENESIS_F5_FACTS_REVERT_NOT_F52';
  end if;
${DATA_ASSERT('f5_facts_revert_data_before', 'GENESIS_F5_FACTS_REVERT_DATA_CHANGED')}
${OUTPUTS_ASSERT('f5_facts_revert_outputs_before', 'f5_facts_revert_outputs_after', 'GENESIS_F5_FACTS_REVERT_OUTPUT_CHANGED')}
end
$assert$;

commit;
`;

const same = (path, text) => { try { return readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n') === text; } catch { return false; } };
if (process.argv.includes('--check')) {
  const ok = same(OUT, migration) && same(REVERT, revert);
  console.log(ok ? 'F5.2b: migración y reversión coinciden con el generador.' : 'F5.2b: los archivos versionados NO coinciden con el generador.');
  process.exit(ok ? 0 : 1);
}
writeFileSync(resolve(REPO, OUT), migration);
writeFileSync(resolve(REPO, REVERT), revert);
console.log(`F5.2b: escritos ${OUT} (${migration.length} B) y ${REVERT} (${revert.length} B).`);

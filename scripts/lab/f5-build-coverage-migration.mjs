// F5.7 · Genera supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql y su reversión.
//   node scripts/lab/f5-build-coverage-migration.mjs          -> escribe ambos archivos
//   node scripts/lab/f5-build-coverage-migration.mjs --check  -> comprueba que los archivos versionados son los generados
// Rendimiento de «Hoy» (bloqueo de F5.5/F5.6): la cola del coach llama a private.genesis_triage_coverage_trend una vez por atleta
// Élite y esta a private.genesis_triage_coverage_days. Ambas son funciones SQL con `set search_path` (no se pueden integrar en la
// consulta que las llama), y en PostgreSQL 17 el estado de ejecución de coverage_trend se crea y destruye en CADA llamada, así
// que coverage_days se vuelve a analizar y planificar 100 veces por lectura (perfil track_functions en Docker, 149 atletas:
// 454 de 848 ms de la lectura).
// Cambio: coverage_days pasa a PL/pgSQL con `return query` y EXACTAMENTE la misma consulta (texto byte a byte de F4,
// extraído aquí del archivo de F4 instalado). PL/pgSQL guarda el plan de esa consulta en la sesión: se planifica unas pocas
// veces por conexión en lugar de una vez por atleta y lectura. `#variable_conflict use_column` reproduce la resolución de
// nombres de una función SQL (las columnas ganan a los parámetros de salida). Misma firma, volatilidad, search_path, dueño y
// permisos. Ni tablas, ni datos, ni reglas cambian; la migración comprueba en su transacción que la salida es idéntica.
// La reversión reinstala el texto EXACTO de F4 (md5 de pg_get_functiondef 048bc665…).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..');
export const OUT = 'supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql';
export const REVERT = 'supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql';
const F4 = 'supabase/migrations/20261202203000_genesis_f4_coach_triage.sql';
const SIG = "'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure";
// md5 de pg_get_functiondef (sin CR) de coverage_days de F4, instalada en Docker genesis-f5 y en revisión (5 dic 2026).
export const F4_COVERAGE_DAYS_MD5 = '048bc665e36f30d4e6f5068b91b37e64';
// md5 de la versión PL/pgSQL de esta migración (medido en Docker genesis-f5 al aplicarla).
export const F57_COVERAGE_DAYS_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const FN_MD5 = `md5(replace(pg_catalog.pg_get_functiondef(${SIG}), chr(13), ''))`;

// Bloque `create or replace function private.genesis_triage_coverage_days … $$;` tal cual está en la migración de F4.
export function f4CoverageDaysBlock(repo = REPO) {
  const src = readFileSync(resolve(repo, F4), 'utf8').replace(/\r\n/g, '\n');
  const start = src.indexOf('create or replace function private.genesis_triage_coverage_days(');
  if (start < 0 || src.indexOf('create or replace function private.genesis_triage_coverage_days(', start + 1) >= 0) {
    throw new Error('F4: no hay exactamente una definición de coverage_days');
  }
  const end = src.indexOf('\n$$;', start);
  if (end < 0) throw new Error('F4: fin de coverage_days no encontrado');
  return src.slice(start, end + 4);
}

// La misma función en PL/pgSQL: cabecera de F4 con `language plpgsql` y la consulta de F4 sin tocar dentro de `return query`.
export function planCachedBlock(f4) {
  const marker = 'as $$\n';
  const at = f4.indexOf(marker);
  const head = f4.slice(0, at + marker.length);
  const query = f4.slice(at + marker.length, f4.lastIndexOf('\n$$;'));
  if (!head.includes("\nlanguage sql\nstable\nset search_path to ''\n") || !query.trimEnd().endsWith('order by p.d;')) {
    throw new Error('F4: la cabecera o el final de coverage_days no son los esperados');
  }
  return `${head.replace('\nlanguage sql\n', '\nlanguage plpgsql\n')}#variable_conflict use_column
begin
  return query
${query}
end;
$$;`;
}

const REVOKE = 'revoke all on function private.genesis_triage_coverage_days(uuid, date, date) from public, anon, authenticated;';

// Datos que la cola lee (no deben cambiar): sesiones, Disciplina, diarios y decisiones/eventos de la cola.
const DATA = `select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text, ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select count(*) from private.discipline_day_contexts) as contexts,
  (select count(*) from private.discipline_day_events) as day_events,
  (select count(*) from private.discipline_training_schedules) as schedules,
  (select count(*) from public.daily_logs) as daily_logs,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d) as decisions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash`;
const DATA_BEFORE = (table) => `create temporary table ${table} on commit drop as
${DATA};`;
const DATA_ASSERT = (table, code) => `  if (select to_jsonb(b) from ${table} b) is distinct from (select to_jsonb(x) from (${DATA.replace(/\n/g, '\n    ')}) x) then
    raise exception '${code}';
  end if;`;

// Permisos y dueño de la función (no deben cambiar).
const ACL = `select p.proacl::text as acl, p.proowner::regrole::text as owner, p.provolatile, p.prosecdef, p.proconfig::text as config
from pg_catalog.pg_proc p where p.oid = ${SIG}`;
const ACL_BEFORE = (table) => `create temporary table ${table} on commit drop as
${ACL};`;
const ACL_ASSERT = (table, code) => `  if (select to_jsonb(b) from ${table} b) is distinct from (select to_jsonb(x) from (${ACL.replace(/\n/g, '\n    ')}) x) then
    raise exception '${code}';
  end if;`;

// Salida en el mismo instante: cobertura por atleta (las dos semanas ISO cerradas que usa la tendencia, en la zona del atleta;
// 60 días hasta ayer; y una ventana que cruza hoy) y TODAS las tarjetas de cada coach con atletas.
const OUTPUTS = (table) => `create temporary table ${table} on commit drop as
with z as (
  select z.athlete_id, z.zone, (now() at time zone z.zone)::date as today
  from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap)) z
), w as (
  select z.athlete_id, v.k, v.f, v.t
  from z cross join lateral (values
    ('weeks', z.today - (extract(isodow from z.today)::integer - 1) - 14, z.today - (extract(isodow from z.today)::integer - 1) - 1),
    ('d60', z.today - 60, z.today - 1),
    ('cross', z.today - 7, z.today + 7)) v(k, f, t)
)
select 'DAYS'::text as kind, w.athlete_id::text || ':' || w.k as key,
  (select md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), ''))
   from private.genesis_triage_coverage_days(w.athlete_id, w.f, w.t) c) as h
from w
union all
select 'CARDS', cp.id::text,
  (select md5(coalesce(string_agg(to_jsonb(x)::text, '#' order by x.card_key), ''))
   from private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now(), null) x)
from public.coaches_profile cp
where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id);`;
const OUTPUTS_ASSERT = (a, b, code) => `  if exists (select 1 from ${a} x full join ${b} y on y.kind = x.kind and y.key = x.key
             where x.h is distinct from y.h) then
    raise exception '${code}';
  end if;`;

const f4 = f4CoverageDaysBlock(REPO);
const cached = planCachedBlock(f4);

const migration = `-- GENESIS OS — F5.7 · Rendimiento de «Hoy»: plan de la cobertura de Disciplina guardado en la sesión. Lote de diciembre,
-- 5 dic 2026. Requiere F5.2b (20261205030000) y la cobertura de F4 sin cambios. Generada por
-- scripts/lab/f5-build-coverage-migration.mjs (no editar a mano).
--
-- Por qué: en la aceptación alojada de F5 (F5.5/F5.6), la cola de «Hoy» de un coach Élite con 149 atletas costaba 973 ms de
-- servidor en revisión (con red, 1 092 ms; criterio: media < 1 s). El perfil por función en Docker (track_functions) mostró
-- que private.genesis_triage_coverage_days consumía 454 de 848 ms: la llama private.genesis_triage_coverage_trend una vez por
-- atleta Élite y, al ser ambas funciones SQL con search_path fijo (no integrables), PostgreSQL 17 vuelve a analizar y planificar
-- la consulta de coverage_days en CADA llamada (100 por lectura). Llamada directamente, con el plan reutilizado, la misma
-- consulta cuesta 118 ms para los 100 atletas; a través de coverage_trend, 293 ms.
--
-- Cambio: private.genesis_triage_coverage_days pasa a PL/pgSQL con \`return query\` y la consulta de F4 SIN CAMBIOS (mismo texto).
-- PL/pgSQL guarda el plan en la sesión. Misma firma, columnas, volatilidad (stable), search_path, dueño y permisos. Ninguna regla
-- de cobertura, de Disciplina ni de la cola cambia: esta misma transacción comprueba que la cobertura de cada atleta (tres
-- ventanas) y TODAS las tarjetas de cada coach son idénticas antes y después, y que los datos y permisos no cambian.
--
-- Tablas que toca: ninguna (ni crea, ni altera, ni escribe). Lee las que ya leía la función: athlete_programs,
-- discipline_training_schedules, discipline_day_contexts, athlete_training_sessions, athletes_profile y daily_logs.
-- Funciones: redefine private.genesis_triage_coverage_days(uuid, date, date). Ninguna otra.
-- Escrituras: sin efecto (no hay disparadores ni datos derivados nuevos).
--
-- Reversión: supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql (reinstala el texto exacto de F4;
-- misma salida). Orden inverso del lote: esta reversión antes que la de F5.2b.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.training_exercise_facts') is null
     or to_regprocedure('private.genesis_triage_coverage_trend(uuid,text,timestamptz)') is null
     or to_regprocedure('private.genesis_triage_coverage_days(uuid,date,date)') is null then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REQUIRES_F52B';
  end if;
  if ${FN_MD5} = '${F57_COVERAGE_DAYS_MD5}' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_ALREADY_APPLIED';
  end if;
  if ${FN_MD5} <> '${F4_COVERAGE_DAYS_MD5}' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_SOURCE_CHANGED';
  end if;
end
$preflight$;

${DATA_BEFORE('f5_coverage_data_before')}

${ACL_BEFORE('f5_coverage_acl_before')}

${OUTPUTS('f5_coverage_outputs_before')}

-- Cobertura F3 por día de un atleta (F4). Misma consulta que en 20261202203000_genesis_f4_coach_triage.sql; en PL/pgSQL para
-- que su plan se guarde en la sesión en lugar de volver a planificarse en cada llamada desde genesis_triage_coverage_trend.
${cached}

${REVOKE}

${OUTPUTS('f5_coverage_outputs_after')}

do $assert$
begin
  if ${FN_MD5} <> '${F57_COVERAGE_DAYS_MD5}'
     or (select l.lanname from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid = p.prolang where p.oid = ${SIG}) <> 'plpgsql' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_TEXT_MISMATCH';
  end if;
${ACL_ASSERT('f5_coverage_acl_before', 'GENESIS_F5_COVERAGE_PLAN_ACL_CHANGED')}
${DATA_ASSERT('f5_coverage_data_before', 'GENESIS_F5_COVERAGE_PLAN_DATA_CHANGED')}
${OUTPUTS_ASSERT('f5_coverage_outputs_before', 'f5_coverage_outputs_after', 'GENESIS_F5_COVERAGE_PLAN_OUTPUT_CHANGED')}
end
$assert$;

commit;
`;

const revert = `-- GENESIS OS — Reversión de F5.7 (20261205040000_genesis_f5_triage_coverage_plan). Generada por
-- scripts/lab/f5-build-coverage-migration.mjs (no editar a mano).
-- Reinstala private.genesis_triage_coverage_days con el texto EXACTO de F4 (función SQL; md5 ${F4_COVERAGE_DAYS_MD5}).
-- Tablas que toca: ninguna. Comprueba en la misma transacción que la salida (cobertura y tarjetas), los datos y los permisos
-- no cambian. Orden inverso del lote: ejecutar antes que la reversión de F5.2b.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regprocedure('private.genesis_triage_coverage_days(uuid,date,date)') is null
     or ${FN_MD5} <> '${F57_COVERAGE_DAYS_MD5}' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_NOT_APPLIED';
  end if;
end
$preflight$;

${DATA_BEFORE('f5_coverage_revert_data_before')}

${ACL_BEFORE('f5_coverage_revert_acl_before')}

${OUTPUTS('f5_coverage_revert_outputs_before')}

${f4}

${REVOKE}

${OUTPUTS('f5_coverage_revert_outputs_after')}

do $assert$
begin
  if ${FN_MD5} <> '${F4_COVERAGE_DAYS_MD5}' then
    raise exception 'GENESIS_F5_COVERAGE_PLAN_REVERT_NOT_F4';
  end if;
${ACL_ASSERT('f5_coverage_revert_acl_before', 'GENESIS_F5_COVERAGE_PLAN_REVERT_ACL_CHANGED')}
${DATA_ASSERT('f5_coverage_revert_data_before', 'GENESIS_F5_COVERAGE_PLAN_REVERT_DATA_CHANGED')}
${OUTPUTS_ASSERT('f5_coverage_revert_outputs_before', 'f5_coverage_revert_outputs_after', 'GENESIS_F5_COVERAGE_PLAN_REVERT_OUTPUT_CHANGED')}
end
$assert$;

commit;
`;

export { migration, revert };
const same = (path, text) => { try { return readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n') === text; } catch { return false; } };
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename);
if (!isMain) {
  // Importado por otro script (ciclo, equivalencia): solo exporta.
} else if (process.argv.includes('--check')) {
  const ok = same(OUT, migration) && same(REVERT, revert);
  console.log(ok ? 'F5.7: migración y reversión coinciden con el generador.' : 'F5.7: los archivos versionados NO coinciden con el generador.');
  process.exit(ok ? 0 : 1);
} else if (process.argv.includes('--print-function')) {
  process.stdout.write(`${cached}\n`);
} else {
  writeFileSync(resolve(REPO, OUT), migration);
  writeFileSync(resolve(REPO, REVERT), revert);
  console.log(`F5.7: escritos ${OUT} (${migration.length} B) y ${REVERT} (${revert.length} B).`);
}

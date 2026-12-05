// F5.1 · Genera supabase/migrations/20261205010000_genesis_f5_training_execution_audit.sql y su reversión.
//   node scripts/lab/f5-build-execution-migration.mjs          -> escribe ambos archivos
//   node scripts/lab/f5-build-execution-migration.mjs --check  -> comprueba que los archivos versionados son los generados
// La implementación privada se deriva del TEXTO EXACTO de D4 (20261125120000) con sustituciones que deben coincidir una sola
// vez cada una: si D4 cambiara, el generador se detiene. La reversión reinstala ese mismo texto de D4, carácter por carácter.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogInsertSql, CATALOG_VERSION, MUSCLE_GROUP_CODES } from './f5-catalog-sql.mjs';
import { COACH_EXERCISE_CATALOG } from '../../src/data/coachExerciseCatalog.js';

const REPO = resolve(import.meta.dirname, '..', '..');
const D4 = 'supabase/migrations/20261125120000_genesis_training_substitution_d4.sql';
const OUT = 'supabase/migrations/20261205010000_genesis_f5_training_execution_audit.sql';
const REVERT = 'supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql';
// md5 de pg_get_functiondef (sin CR) de la implementación D4 instalada: Docker genesis-f5 = revisión (4 dic 2026).
const D4_IMPL_MD5 = 'b04df4f39e10be39610b2c383c262ecf';
const IMPL = 'private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)';

const lf = (text) => text.replace(/\r\n/g, '\n');
const d4 = lf(readFileSync(resolve(REPO, D4), 'utf8'));
const start = d4.indexOf('create or replace function\n  private.genesis_athlete_complete_training_session_impl(');
const endMarker = '\nend;\n$$;';
const end = d4.indexOf(endMarker, start) + endMarker.length;
if (start < 0 || end <= start) throw new Error('no se encontró la implementación en D4');
const d4Function = d4.slice(start, end);

let fn = d4Function;
const replaceOnce = (from, to, label) => {
  const count = fn.split(from).length - 1;
  if (count !== 1) throw new Error(`sustitución «${label}»: ${count} coincidencias (se esperaba 1)`);
  fn = fn.replace(from, () => to);
};

// 1. Variables nuevas.
replaceOnce(`  v_executed_name text;\n`, `  v_executed_name text;

  -- F5 (contract_revision f5-execution-1): auditoría de sustituciones y omisiones.
  v_f5 boolean := false;
  v_f5_params jsonb := private.genesis_f5_execution_params();
  v_reason text;
  v_note text;
  v_executed_catalog_id text;
  v_catalog private.training_exercise_catalog%rowtype;
  v_substitution_out jsonb;
  v_has_skipped boolean;
  v_omission_out jsonb;
`, 'variables');

// 2. Raíz: se admite contract_revision.
replaceOnce(`      where root_key.key_name not in (
        'schema_version',
        'weight_unit',
        'exercises'
      )`, `      where root_key.key_name not in (
        'schema_version',
        'weight_unit',
        'exercises',
        'contract_revision'
      )`, 'claves raíz');

// 3. Revisión del contrato: solo f5-execution-1 y solo con schema_version 2.
replaceOnce(`    v_schema_version :=
      (
        v_performance_input ->> 'schema_version'
      )::numeric::integer;
`, `    v_schema_version :=
      (
        v_performance_input ->> 'schema_version'
      )::numeric::integer;

    -- F5: revisión explícita del contrato. Sin ella, v1 y v2 se validan exactamente como en D4.
    if v_performance_input ? 'contract_revision' then
      if pg_catalog.jsonb_typeof(
           v_performance_input -> 'contract_revision'
         ) is distinct from 'string'
         or (v_performance_input ->> 'contract_revision')
              is distinct from (v_f5_params ->> 'contract_revision')
         or v_schema_version <> 2 then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_CONTRACT_UNSUPPORTED';
      end if;

      v_f5 := true;
    end if;
`, 'revisión del contrato');

// 4. Claves de ejercicio: omission solo con F5.
replaceOnce(`        and (
          v_schema_version <> 2
          or exercise_key.key_name <> 'substitution'
        )
      ) then`, `        and (
          v_schema_version <> 2
          or exercise_key.key_name <> 'substitution'
        )
        and (
          not v_f5
          or exercise_key.key_name <> 'omission'
        )
      ) then`, 'claves de ejercicio');

// 5. Reinicio por ejercicio.
replaceOnce(`      v_executed_name := null;
`, `      v_executed_name := null;
      v_executed_catalog_id := null;
      v_substitution_out := null;
      v_omission_out := null;
      v_has_skipped := false;
`, 'reinicio por ejercicio');

// 6. Claves de la sustitución: con F5 también executed_catalog_id, reason y note.
replaceOnce(`          where substitution_key.key_name <> 'executed_name'
        ) then`, `          where substitution_key.key_name <> 'executed_name'
            and (
              not v_f5
              or substitution_key.key_name not in (
                'executed_catalog_id',
                'reason',
                'note'
              )
            )
        ) then`, 'claves de la sustitución');

// 7. Auditoría de la sustitución (después de validar el nombre como en D4).
replaceOnce(`             )
           ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

      end if;
`, `             )
           ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        v_substitution_out :=
          pg_catalog.jsonb_build_object(
            'executed_name',
            v_executed_name
          );

        -- F5: motivo obligatorio, nota opcional, ejercicio del catálogo opcional (validado en el servidor) y autor y hora
        -- que fija el servidor. La sustitución solo describe ESTA ejecución: la rutina aprobada no cambia.
        if v_f5 then
          v_reason := v_exercise -> 'substitution' ->> 'reason';

          if pg_catalog.jsonb_typeof(
               v_exercise -> 'substitution' -> 'reason'
             ) is distinct from 'string'
             or not (v_f5_params -> 'reasons') ? v_reason then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
          end if;

          v_note := null;

          if v_exercise -> 'substitution' ? 'note'
             and v_exercise -> 'substitution' -> 'note' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'substitution' -> 'note'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_note :=
              pg_catalog.btrim(
                pg_catalog.regexp_replace(
                  v_exercise -> 'substitution' ->> 'note',
                  '\\s+',
                  ' ',
                  'g'
                )
              );

            if pg_catalog.char_length(v_note) not between 1 and (v_f5_params ->> 'note_max_chars')::integer
               or v_note ~ '[[:cntrl:]]' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;
          end if;

          if v_exercise -> 'substitution' ? 'executed_catalog_id'
             and v_exercise -> 'substitution' -> 'executed_catalog_id' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'substitution' -> 'executed_catalog_id'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_executed_catalog_id :=
              v_exercise -> 'substitution' ->> 'executed_catalog_id';

            select c.*
            into v_catalog
            from private.training_exercise_catalog c
            where c.catalog_version = v_f5_params ->> 'catalog_version'
              and c.catalog_id = v_executed_catalog_id;

            -- El nombre ejecutado debe ser el de esa entrada (en español o en inglés) y distinta del ejercicio prescrito.
            if v_catalog.catalog_id is null
               or pg_catalog.lower(v_executed_name) not in (
                 pg_catalog.lower(v_catalog.name_es),
                 pg_catalog.lower(v_catalog.name_en)
               )
               or v_executed_catalog_id is not distinct from (v_snapshot_exercise ->> 'catalog_id') then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_substitution_out :=
              v_substitution_out ||
              pg_catalog.jsonb_build_object(
                'executed_catalog_id',
                v_catalog.catalog_id,
                'catalog_version',
                v_catalog.catalog_version,
                'executed_muscle_group',
                v_catalog.muscle_group,
                'executed_equipment',
                v_catalog.equipment
              );
          end if;

          v_substitution_out :=
            v_substitution_out ||
            pg_catalog.jsonb_strip_nulls(
              pg_catalog.jsonb_build_object(
                'reason',
                v_reason,
                'note',
                v_note
              )
            ) ||
            pg_catalog.jsonb_build_object(
              'recorded_by_role',
              'ATHLETE',
              'recorded_at',
              v_now
            );
        end if;

      end if;
`, 'auditoría de la sustitución');

// 8. Una serie omitida marca el ejercicio (para exigir el motivo de la omisión).
replaceOnce(`        if v_set_status = 'SKIPPED' then
`, `        if v_set_status = 'SKIPPED' then

          v_has_skipped := true;
`, 'serie omitida');

// 9. Omisión auditada y salida del ejercicio.
replaceOnce(`      end loop;

      v_normalized_exercises :=
        v_normalized_exercises ||
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'exercise_index',
            v_exercise_index,

            'exercise_name',
            v_snapshot_exercise ->> 'name',

            'sets',
            v_normalized_sets
          )
          || case
               when v_executed_name is null
                 then '{}'::jsonb
               else pg_catalog.jsonb_build_object(
                 'substitution',
                 pg_catalog.jsonb_build_object(
                   'executed_name',
                   v_executed_name
                 )
               )
             end
        );
`, `      end loop;

      -- F5: si alguna serie del ejercicio se omitió, el motivo es obligatorio; sin series omitidas no se admite omisión.
      if v_f5 then
        if v_exercise ? 'omission'
           and v_exercise -> 'omission' <> 'null'::jsonb then
          if not v_has_skipped
             or pg_catalog.jsonb_typeof(
                  v_exercise -> 'omission'
                ) <> 'object'
             or exists (
               select 1
               from pg_catalog.jsonb_object_keys(
                 v_exercise -> 'omission'
               ) as omission_key(key_name)
               where omission_key.key_name not in (
                 'reason',
                 'note'
               )
             )
             or pg_catalog.jsonb_typeof(
                  v_exercise -> 'omission' -> 'reason'
                ) is distinct from 'string'
             or not (v_f5_params -> 'reasons') ? (v_exercise -> 'omission' ->> 'reason') then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
          end if;

          v_note := null;

          if v_exercise -> 'omission' ? 'note'
             and v_exercise -> 'omission' -> 'note' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'omission' -> 'note'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
            end if;

            v_note :=
              pg_catalog.btrim(
                pg_catalog.regexp_replace(
                  v_exercise -> 'omission' ->> 'note',
                  '\\s+',
                  ' ',
                  'g'
                )
              );

            if pg_catalog.char_length(v_note) not between 1 and (v_f5_params ->> 'note_max_chars')::integer
               or v_note ~ '[[:cntrl:]]' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
            end if;
          end if;

          v_omission_out :=
            pg_catalog.jsonb_strip_nulls(
              pg_catalog.jsonb_build_object(
                'reason',
                v_exercise -> 'omission' ->> 'reason',
                'note',
                v_note
              )
            ) ||
            pg_catalog.jsonb_build_object(
              'recorded_by_role',
              'ATHLETE',
              'recorded_at',
              v_now
            );
        elsif v_has_skipped then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
        end if;
      end if;

      v_normalized_exercises :=
        v_normalized_exercises ||
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'exercise_index',
            v_exercise_index,

            'exercise_name',
            v_snapshot_exercise ->> 'name',

            'sets',
            v_normalized_sets
          )
          || case
               when v_executed_name is null
                 then '{}'::jsonb
               else pg_catalog.jsonb_build_object(
                 'substitution',
                 v_substitution_out
               )
             end
          || case
               when v_omission_out is null
                 then '{}'::jsonb
               else pg_catalog.jsonb_build_object(
                 'omission',
                 v_omission_out
               )
             end
        );
`, 'omisión y salida del ejercicio');

// 10. Raíz normalizada: la revisión F5 queda guardada.
replaceOnce(`        'exercises',
        v_normalized_exercises
      );
`, `        'exercises',
        v_normalized_exercises
      )
      || case
           when v_f5
             then pg_catalog.jsonb_build_object(
               'contract_revision',
               v_f5_params ->> 'contract_revision'
             )
           else '{}'::jsonb
         end;
`, 'raíz normalizada');

const groups = Object.values(MUSCLE_GROUP_CODES).map((c) => `'${c}'`).join(', ');

const migration = `-- GENESIS OS — F5.1 · Contrato de ejecución auditado de Trainer Pro (lote de diciembre, 5 dic 2026).
-- Requiere D4 (20261125120000) instalada sin cambios y D13 (catálogo de zonas). Contrato: docs/F5_CHECKPOINT.md, sección 1.
--
-- Qué cambia (solo funciones y una tabla de referencia; NINGUNA fila existente cambia):
-- 1. private.training_exercise_catalog: copia fija y versionada (${CATALOG_VERSION}) del catálogo del coach
--    (src/data/coachExerciseCatalog.js; generada por scripts/lab/f5-catalog-sql.mjs). Grupo principal (código estable), equipo,
--    patrón y alias históricos exactos del generador. Sin músculos secundarios. Privada: sin permisos para clientes.
-- 2. private.genesis_f5_execution_params(): revisión del contrato (f5-execution-1), versión del catálogo, motivos y longitud
--    máxima de la nota.
-- 3. private.genesis_athlete_complete_training_session_impl (misma firma, mismos permisos, misma RPC pública): se amplía el
--    contrato v2. Con "contract_revision": "f5-execution-1" (solo con schema_version 2):
--    - sustitución: executed_name (como D4) + reason obligatorio + note opcional (≤ 200) + executed_catalog_id opcional
--      (debe existir en el catálogo vigente, su nombre debe coincidir y ser distinto del prescrito). El servidor añade
--      catalog_version, executed_muscle_group, executed_equipment, recorded_by_role = ATHLETE y recorded_at;
--    - omisión: si alguna serie del ejercicio es SKIPPED, "omission": {reason, note?} es obligatorio (y no se admite sin
--      series omitidas). El servidor añade recorded_by_role y recorded_at;
--    - la raíz guardada conserva schema_version 2 y añade contract_revision.
--    Sin contract_revision, v1 y v2 se validan y guardan EXACTAMENTE como en D4. Las sesiones siguen siendo de solo inserción
--    e inmutables; una sustitución solo describe esa ejecución (la rutina aprobada y las sesiones anteriores no cambian).
--    Errores nuevos: GENESIS_TRAINING_SESSION_PERFORMANCE_CONTRACT_UNSUPPORTED y …_OMISSION_INVALID.
--
-- Reversión: supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql (reinstala el texto exacto de
-- D4 y retira el catálogo y los parámetros; las sesiones guardadas, con o sin auditoría F5, se conservan y siguen siendo
-- legibles por los lectores anteriores porque el formato guardado sigue siendo v2).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

create temporary table f5_execution_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select p.proacl::text from pg_catalog.pg_proc p where p.oid = to_regprocedure('${IMPL}')) as impl_acl,
  (select p.proacl::text from pg_catalog.pg_proc p
     where p.oid = to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)')) as rpc_acl;

do $preflight$
declare
  v_md5 text;
begin
  if to_regclass('private.training_exercise_catalog') is not null
     or to_regprocedure('private.genesis_f5_execution_params()') is not null then
    raise exception 'GENESIS_F5_EXECUTION_ALREADY_APPLIED';
  end if;
  if to_regprocedure('${IMPL}') is null
     or to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)') is null
     or to_regclass('public.athlete_training_sessions') is null then
    raise exception 'GENESIS_F5_EXECUTION_REQUIRES_D4';
  end if;
  select md5(replace(pg_catalog.pg_get_functiondef('${IMPL}'::regprocedure), chr(13), '')) into v_md5;
  if v_md5 is distinct from '${D4_IMPL_MD5}' then
    raise exception 'GENESIS_F5_EXECUTION_BASELINE_MISMATCH %', v_md5;
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ catálogo versionado
create table private.training_exercise_catalog (
  catalog_version text not null check (catalog_version ~ '^f5-catalog-[1-9][0-9]*$'),
  catalog_id text not null check (catalog_id ~ '^exercise-[a-z0-9]+(-[a-z0-9]+)*$' and pg_catalog.char_length(catalog_id) <= 140),
  name_es text not null check (pg_catalog.char_length(name_es) between 1 and 120),
  name_en text not null check (pg_catalog.char_length(name_en) between 1 and 120),
  muscle_group text not null check (muscle_group in (${groups})),
  muscle_label_es text not null check (pg_catalog.char_length(muscle_label_es) between 1 and 40),
  region text,
  equipment text not null check (equipment in ('BARBELL', 'DUMBBELL', 'CABLE', 'MACHINE', 'BAND', 'BODYWEIGHT', 'OTHER')),
  movement_pattern text not null,
  aliases text[] not null default '{}',
  primary key (catalog_version, catalog_id)
);
alter table private.training_exercise_catalog enable row level security;
revoke all on table private.training_exercise_catalog from public, anon, authenticated, service_role;
comment on table private.training_exercise_catalog is
  'F5 · Copia fija y versionada del catálogo del coach (grupo principal con código estable, equipo, patrón y alias históricos '
  'exactos). Una versión no se edita: un catálogo nuevo es otra versión, así la clasificación guardada en cada sesión no se '
  'reescribe. Sin músculos secundarios.';

${catalogInsertSql()}

-- ------------------------------------------------------------------------------------------------ parámetros
create function private.genesis_f5_execution_params()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'contract_revision', 'f5-execution-1',
    'catalog_version', '${CATALOG_VERSION}',
    'reasons', pg_catalog.jsonb_build_array('EQUIPMENT_UNAVAILABLE', 'PAIN_OR_DISCOMFORT', 'FATIGUE', 'TIME',
      'COACH_INSTRUCTION', 'OTHER'),
    'note_max_chars', 200);
$$;
revoke all on function private.genesis_f5_execution_params() from public, anon, authenticated;
comment on function private.genesis_f5_execution_params() is
  'F5 · Revisión del contrato de ejecución auditado, versión del catálogo, motivos de sustitución u omisión y nota máxima.';

-- ------------------------------------------------------------------------------------------------ implementación
${fn}

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
begin
  if (select count(*) from private.training_exercise_catalog where catalog_version = '${CATALOG_VERSION}') <> ${COACH_EXERCISE_CATALOG.length} then
    raise exception 'GENESIS_F5_EXECUTION_CATALOG_INCOMPLETE';
  end if;
  if (select (count(*), md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
        ',' order by s.id), ''))) from public.athlete_training_sessions s)
     is distinct from (select (b.sessions, b.sessions_hash) from f5_execution_before b) then
    raise exception 'GENESIS_F5_EXECUTION_DATA_CHANGED';
  end if;
  -- Mismos permisos que antes en la RPC y la implementación; el catálogo no es legible por ningún cliente.
  if (select (b.impl_acl, b.rpc_acl) from f5_execution_before b) is distinct from (
       (select p.proacl::text from pg_catalog.pg_proc p where p.oid = to_regprocedure('${IMPL}')),
       (select p.proacl::text from pg_catalog.pg_proc p
          where p.oid = to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)')))
     or pg_catalog.has_function_privilege('anon', 'public.genesis_athlete_complete_training_session(integer, text, jsonb)', 'execute')
     or pg_catalog.has_table_privilege('authenticated', 'private.training_exercise_catalog', 'select')
     or pg_catalog.has_table_privilege('anon', 'private.training_exercise_catalog', 'select')
     or pg_catalog.has_function_privilege('authenticated', 'private.genesis_f5_execution_params()', 'execute') then
    raise exception 'GENESIS_F5_EXECUTION_GRANTS_INVALID';
  end if;
end
$assert$;

commit;
`;

const revert = `-- GENESIS OS — Reversión de F5.1 (20261205010000_genesis_f5_training_execution_audit).
-- Reinstala el texto EXACTO de la implementación D4 (20261125120000) y retira el catálogo versionado y los parámetros de F5.
-- NO toca ninguna sesión: las guardadas con auditoría F5 (contract_revision f5-execution-1) se conservan y siguen siendo
-- legibles por los lectores anteriores (formato guardado v2; las claves de auditoría se ignoran). Sin la F5 instalada, un
-- payload con contract_revision vuelve a rechazarse con error explícito (claves no admitidas en D4).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

create temporary table f5_execution_revert_before on commit drop as
select (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text), ',' order by s.id), ''))
     from public.athlete_training_sessions s) as sessions_hash;

do $preflight$
begin
  if to_regclass('private.training_exercise_catalog') is null
     or to_regprocedure('private.genesis_f5_execution_params()') is null then
    raise exception 'GENESIS_F5_EXECUTION_NOT_APPLIED';
  end if;
  if to_regprocedure('private.genesis_training_insights_params()') is not null then
    raise exception 'GENESIS_F5_EXECUTION_REVERT_INSIGHTS_FIRST';
  end if;
end
$preflight$;

${d4Function}

drop function private.genesis_f5_execution_params();
drop table private.training_exercise_catalog;

do $assert$
begin
  if md5(replace(pg_catalog.pg_get_functiondef('${IMPL}'::regprocedure), chr(13), '')) <> '${D4_IMPL_MD5}' then
    raise exception 'GENESIS_F5_EXECUTION_REVERT_NOT_D4';
  end if;
  if (select (count(*), md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text), ',' order by s.id), '')))
        from public.athlete_training_sessions s)
     is distinct from (select (b.sessions, b.sessions_hash) from f5_execution_revert_before b) then
    raise exception 'GENESIS_F5_EXECUTION_REVERT_DATA_CHANGED';
  end if;
end
$assert$;

commit;
`;

if (process.argv.includes('--check')) {
  const same = (path, text) => lf(readFileSync(resolve(REPO, path), 'utf8')) === text;
  const ok = same(OUT, migration) && same(REVERT, revert);
  console.log(ok ? 'F5.1: migración y reversión coinciden con el generador.' : 'F5.1: los archivos versionados NO coinciden con el generador.');
  process.exit(ok ? 0 : 1);
}
writeFileSync(resolve(REPO, OUT), migration);
writeFileSync(resolve(REPO, REVERT), revert);
console.log(`F5.1: escritos ${OUT} (${migration.length} B) y ${REVERT} (${revert.length} B).`);

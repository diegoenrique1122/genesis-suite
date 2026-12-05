// F5.1 · Ciclo de la migración 20261205010000_genesis_f5_training_execution_audit en Docker.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-execution-migration-cycle.mjs
// Escenario A (sin datos F5): aplicar → reaplicar (rechazo) → revertir (huella EXACTA de la base) → revertir otra vez
// (rechazo) → catálogo divergente o sin D4 (rechazo) → reaplicar (misma huella que la primera vez). Ni la migración ni la
// reversión cambian datos.
// Escenario B (con datos F5): en UNA transacción que se revierte siempre (arnés de F0, cuentas f0-*@example.test):
// aplicar, guardar sesiones con auditoría F5 y sin ella, revertir y comprobar que las sesiones se conservan byte a byte,
// que el coach las sigue leyendo, que D4 vuelve a estar instalada (la revisión F5 se rechaza y v1/v2 se aceptan) y que se
// puede reinstalar sin tocar lo guardado. Además (C.6c), la reversión real se niega si F5.2 está instalada.
// Termina con F5.1 aplicada (el laboratorio queda listo para F5.2).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('el ciclo de F5.1 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const NAME = '20261205010000_genesis_f5_training_execution_audit';
const D4_MD5 = 'b04df4f39e10be39610b2c383c262ecf';
// Texto canónico sin CR (igual al blob de Git que se instala y se registra).
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = text(`supabase/migrations/${NAME}.sql`);
const REVERT = text(`supabase/rollbacks/${NAME}.revert.sql`);
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
const IMPL = "'private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)'::regprocedure";
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text), ',' order by s.id) from public.athlete_training_sessions s),
  (select string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.routine_status, ''), ',' order by a.id) from public.athletes_profile a),
  (select count(*) from public.athlete_programs)::text,
  (select count(*) from auth.users)::text))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regclass('private.training_exercise_catalog') is not null")[0][0] === 't';
const implMd5 = () => queryLocal(`select md5(replace(pg_get_functiondef(${IMPL}), chr(13), ''))`)[0][0];
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);

// Escenario B: todo dentro de una transacción (psql -1) que termina con la excepción del arnés.
const SCENARIO_B = `${body(MIGRATION)}
${HARNESS}
create temp table f5b_saved (id uuid primary key, perf_md5 text not null, snap_md5 text not null) on commit drop;
do $f5b$
declare
  co uuid; at uuid; au uuid; out text;
  routine jsonb := (select jsonb_agg(jsonb_build_object('day', d, 'title', 'Día ' || d, 'exercises', jsonb_build_array(
      jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'sets', 2, 'reps', '8', 'rir', '2'),
      jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12', 'rir', '2'))) order by d)
    from generate_series(1, 6) d);
begin
  co := pg_temp.f0_coach('ELITE', 'f5b-coach');
  at := pg_temp.f0_athlete(co, 'ELITE', 'f5b-athlete');
  au := pg_temp.f0_athlete_uid(at);
  perform pg_temp.f0_seat(at);
  update public.athletes_profile set training_plan = routine, routine_status = 'APPROVED' where id = at;
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(1, %L, %L::jsonb)::text', 'America/Bogota',
    '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": [
      {"exercise_index": 0, "omission": {"reason": "PAIN_OR_DISCOMFORT"}, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 60, "reps": 8, "rir": 2}, {"set_number": 2, "status": "SKIPPED"}]},
      {"exercise_index": 1, "substitution": {"executed_name": "Elevaciones laterales en polea", "executed_catalog_id": "exercise-elevaciones-laterales-en-polea", "reason": "EQUIPMENT_UNAVAILABLE"},
       "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 5, "reps": 12, "rir": 3}]}]}'));
  perform pg_temp.f0_record('B.1', 'Con F5.1 instalada se guarda una sesión con sustitución y omisión auditadas', out like 'OK:%"contract_revision": "f5-execution-1"%', left(out, 300));
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(2, %L, %L::jsonb)::text', 'America/Bogota',
    '{"schema_version": 1, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 62.5, "reps": 8, "rir": 2}]}]}'));
  perform pg_temp.f0_record('B.2', 'Y una sesión v1 sin revisión (formato anterior)', out like 'OK:%', left(out, 300));
  insert into f5b_saved select s.id, md5(s.performance_data::text), md5(s.workout_snapshot::text)
    from public.athlete_training_sessions s where s.athlete_id = at;
  perform set_config('f5b.athlete', at::text, true);
  perform set_config('f5b.athlete_uid', au::text, true);
  perform set_config('f5b.coach_uid', co::text, true);
end
$f5b$;
${body(REVERT)}
do $f5b_after$
declare
  at uuid := current_setting('f5b.athlete')::uuid; au uuid := current_setting('f5b.athlete_uid')::uuid;
  co uuid := current_setting('f5b.coach_uid')::uuid; out text; n integer;
begin
  select count(*) into n from public.athlete_training_sessions s join f5b_saved b on b.id = s.id
    where md5(s.performance_data::text) = b.perf_md5 and md5(s.workout_snapshot::text) = b.snap_md5;
  perform pg_temp.f0_record('B.3', 'Tras revertir: las 2 sesiones siguen ahí, byte a byte (no se borra ni se reescribe la auditoría)',
    n = 2 and (select count(*) from f5b_saved) = 2 and (select count(*) from public.athlete_training_sessions where athlete_id = at) = 2, n::text);
  perform pg_temp.f0_record('B.4', 'Tras revertir: la implementación es exactamente D4 y el catálogo y los parámetros ya no existen',
    md5(replace(pg_get_functiondef(${IMPL}), chr(13), '')) = '${D4_MD5}'
      and to_regclass('private.training_exercise_catalog') is null and to_regprocedure('private.genesis_f5_execution_params()') is null);
  out := pg_temp.f0_as(co, format('select string_agg(performance_data ->> ''contract_revision'' || '':'' || (performance_data -> ''exercises'' -> 1 -> ''substitution'' ->> ''reason''), '','') from public.athlete_training_sessions where athlete_id = %L and performance_data ? ''contract_revision''', at));
  perform pg_temp.f0_record('B.5', 'Tras revertir: el coach asignado sigue leyendo la auditoría guardada (RLS intacta)',
    out = 'OK:f5-execution-1:EQUIPMENT_UNAVAILABLE', out);
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(3, %L, %L::jsonb)::text', 'America/Bogota',
    '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": []}'));
  perform pg_temp.f0_record('B.6', 'Tras revertir: una sesión nueva con revisión F5 se rechaza de forma explícita (no se guarda a medias)',
    out like 'ERR:P0001:GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID%', out);
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(3, %L, %L::jsonb)::text', 'America/Bogota',
    '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 1, "substitution": {"executed_name": "Pájaros"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'));
  perform pg_temp.f0_record('B.7', 'Tras revertir: v2 de D4 (sustitución y omisión sin motivo) se sigue aceptando', out like 'OK:%', left(out, 200));
  insert into f5b_saved select s.id, md5(s.performance_data::text), md5(s.workout_snapshot::text)
    from public.athlete_training_sessions s where s.athlete_id = at on conflict (id) do nothing;
end
$f5b_after$;
drop table f5_execution_before;
${body(MIGRATION)}
do $f5b_reinstall$
declare n integer;
begin
  select count(*) into n from public.athlete_training_sessions s join f5b_saved b on b.id = s.id
    where md5(s.performance_data::text) = b.perf_md5 and md5(s.workout_snapshot::text) = b.snap_md5;
  perform pg_temp.f0_record('B.8', 'Reinstalar F5.1 con esas sesiones presentes: correcto y las 3 sesiones quedan intactas',
    n = 3 and to_regclass('private.training_exercise_catalog') is not null, n::text);
end
$f5b_reinstall$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F5.1 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (queryLocal("select to_regprocedure('private.genesis_training_insights_params()') is not null")[0][0] === 't') {
    fail('F5.2 está aplicada en el laboratorio: revierte F5.2 antes de ciclar F5.1 (orden inverso obligatorio).');
  }
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base: D4 instalada sin cambios y F5.1 ausente; se toma la huella del catálogo y de los datos', !applied() && implMd5() === D4_MD5, implMd5());

  // ---------------------------------------------------------------- escenario A: sin datos F5
  let r = run(MIGRATION);
  state = fingerprint();
  check('C.2', 'Aplicar sobre la base: correcto (preflight con la huella de D4 y aserciones internas)', r.status === 0 && applied() && state !== base, r.stderr);
  check('C.2b', 'Aplicar no cambia datos', data() === dataBase);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F5_EXECUTION_ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_EXECUTION_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REVERT);
  check('C.4', 'A · Revertir sin datos F5: huella EXACTA de la base y la implementación vuelve a ser D4',
    r.status === 0 && fingerprint() === base && !applied() && implMd5() === D4_MD5, r.stderr || fingerprint());
  check('C.4b', 'Revertir no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_F5_EXECUTION_NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_EXECUTION_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  const drift = run(`begin;
    do $d$ begin execute replace(pg_get_functiondef(${IMPL}), 'AS $function$', E'AS $function$\\n-- deriva'); end $d$;
    ${body(MIGRATION)}
    rollback;`);
  check('C.6', 'Implementación distinta de D4 instalada: la migración se niega (GENESIS_F5_EXECUTION_BASELINE_MISMATCH)',
    drift.status !== 0 && /GENESIS_F5_EXECUTION_BASELINE_MISMATCH/.test(drift.stderr) && fingerprint() === base, drift.stderr);
  const noD4 = run(`begin; drop function public.genesis_athlete_complete_training_session(integer, text, jsonb);
    ${body(MIGRATION)}
    rollback;`);
  check('C.6b', 'Sin la RPC de D4: la migración se niega (GENESIS_F5_EXECUTION_REQUIRES_D4)',
    noD4.status !== 0 && /GENESIS_F5_EXECUTION_REQUIRES_D4/.test(noD4.stderr) && fingerprint() === base, noD4.stderr);
  const order = run(`begin;
    ${body(MIGRATION)}
    create function private.genesis_training_insights_params() returns jsonb language sql as $p$ select '{}'::jsonb $p$;
    ${body(REVERT)}
    rollback;`);
  check('C.6c', 'Con F5.2 presente, la reversión de F5.1 se niega (GENESIS_F5_EXECUTION_REVERT_INSIGHTS_FIRST): orden inverso obligatorio',
    order.status !== 0 && /GENESIS_F5_EXECUTION_REVERT_INSIGHTS_FIRST/.test(order.stderr) && fingerprint() === base, order.stderr);
  r = run(MIGRATION);
  check('C.7', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());
  check('C.7b', 'Reaplicar no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.8', 'Vuelta a la base para el escenario B (huella exacta)', r.status === 0 && fingerprint() === base, r.stderr);

  // ---------------------------------------------------------------- escenario B: con datos F5 (transacción aislada)
  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  for (const x of emitted ?? []) check(x.id, x.description, x.ok, x.detail);
  check('B.10', 'Escenario B: la transacción se revirtió (huella de la base, datos de la base y sin cuentas f0-*)',
    fingerprint() === base && data() === dataBase && residue() === 0);

  r = run(MIGRATION);
  check('C.9', 'Fin: F5.1 aplicada de nuevo con la huella esperada (laboratorio listo para F5.2)', r.status === 0 && fingerprint() === state, r.stderr);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F5.1 · ciclo: ${results.length - failed}/${results.length} correctas · base ${base} · f5.1 ${state}`);
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f5/execution-cycle-result.json'), JSON.stringify({ at: new Date().toISOString(), base, f51: state, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

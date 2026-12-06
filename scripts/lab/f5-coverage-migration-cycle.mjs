// F5.7 · Ciclo de la migración 20261205040000_genesis_f5_triage_coverage_plan en Docker (requiere F5.2b aplicada).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-coverage-migration-cycle.mjs
// Escenario A (sin datos nuevos): aplicar → reaplicar (rechazo) → revertir (huella EXACTA de f53 y texto exacto de F4) →
// revertir otra vez (rechazo) → cobertura de F4 distinta o F5.2b ausente (rechazo) → reaplicar (misma huella). Ningún paso
// cambia datos.
// Escenario B (con datos, en UNA transacción que se revierte siempre, arnés de F0): con F5.7, sesión por la RPC real de Trainer
// Pro (con omisión por dolor) y declaración por la RPC real de Disciplina; la cola del coach tiene su tarjeta de cobertura;
// revertir conserva sesiones, eventos de Disciplina y decisiones/eventos de la cola byte a byte y la cola es la misma; con la
// reversión las dos RPC siguen escribiendo; reinstalar devuelve la misma cola.
// Termina con F5.7 aplicada.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('el ciclo de F5.7 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const NAME = '20261205040000_genesis_f5_triage_coverage_plan';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = text(`supabase/migrations/${NAME}.sql`);
const REVERT = text(`supabase/rollbacks/${NAME}.revert.sql`);
const FACTS_REVERT = text('supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
const DAYS = "'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure";
const F4_MD5 = '048bc665e36f30d4e6f5068b91b37e64';
const F57_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const F53 = '221|82|44|56|a9c97a008f38f3948bcfacb28dead094|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2';
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text), ',' order by s.id) from public.athlete_training_sessions s),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.discipline_day_events e),
  (select string_agg(to_jsonb(c)::text, ',' order by c.id) from private.discipline_day_contexts c),
  (select string_agg(to_jsonb(d)::text, ',' order by d.id) from private.triage_decisions d),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.triage_events e),
  (select string_agg(to_jsonb(f)::text, ',' order by f.session_id, f.ord) from private.training_exercise_facts f),
  (select count(*) from public.daily_logs)::text, (select count(*) from auth.users)::text))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const daysMd5 = () => queryLocal(`select md5(replace(pg_get_functiondef(${DAYS}), chr(13), ''))`)[0][0];
const facts = () => queryLocal("select to_regclass('private.training_exercise_facts') is not null")[0][0] === 't';
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);

const ROUTINE = `jsonb_build_array(jsonb_build_object('day', 1, 'title', 'Día 1', 'exercises', jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12-15', 'rir', '2'))),
  jsonb_build_object('day', 2, 'title', 'Día 2', 'exercises', jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8', 'rir', '2'))))`;
const TEMPS = 'drop table f5_coverage_data_before, f5_coverage_acl_before, f5_coverage_outputs_before, f5_coverage_outputs_after;';
const REVERT_TEMPS = 'drop table f5_coverage_revert_data_before, f5_coverage_revert_acl_before, f5_coverage_revert_outputs_before, f5_coverage_revert_outputs_after;';
const SCENARIO_B = `${body(MIGRATION)}
${TEMPS}
${HARNESS}
create temp table f5c_state (k text primary key, v text not null) on commit drop;
create function pg_temp.f5c_queue(p_co uuid) returns text language sql as $$
  select pg_temp.f0_as(p_co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', '{"limit":25}'))
    || pg_temp.f0_as(p_co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', '{"queue":"RECORDS","limit":25}'));
$$;
create function pg_temp.f5c_kept(p_a uuid) returns text language sql as $$
  select md5(concat_ws('|',
    (select string_agg(s.id::text || md5(s.performance_data::text) || md5(s.workout_snapshot::text), ',' order by s.id) from public.athlete_training_sessions s where s.athlete_id = p_a),
    (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.discipline_day_events e where e.athlete_id = p_a),
    (select string_agg(to_jsonb(d)::text, ',' order by d.id) from private.triage_decisions d where d.athlete_id = p_a),
    (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.triage_events e where e.athlete_id = p_a)));
$$;
do $f5cb$
declare
  tz text := 'America/Bogota';
  today date := (now() at time zone 'America/Bogota')::date;
  mon date;
  co uuid; a uuid; au uuid; p uuid; out text; out2 text; q text; d date; ver uuid := gen_random_uuid(); card text;
begin
  mon := today - (extract(isodow from today)::integer - 1);
  co := pg_temp.f0_coach('ELITE', 'f5cb-co');
  a := pg_temp.f0_athlete(co, 'ELITE', 'f5cb-a');
  au := pg_temp.f0_athlete_uid(a);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select a, ap.coach_id, 'ELITE', 'BOTH', 12, 'WEEK', ((today - 30)::timestamp at time zone tz), ((today + 54)::timestamp at time zone tz), 'ACTIVE'
  from public.athletes_profile ap where ap.id = a returning id into p;
  update public.athletes_profile set training_plan = ${ROUTINE}, routine_status = 'APPROVED', goal = 'MAINTENANCE' where id = a;
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (a, today - 30, tz, '{1,2,3,4,5,6,7}', '{}', co, 'COACH');
  -- Dos semanas ISO cerradas: comidas 3/3 → 1/3 (caída de nutrición).
  for d in select g::date from generate_series(mon - 14, mon - 1, interval '1 day') g loop
    insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
    values (a, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
      jsonb_build_object('state', 'PLANNED', 'version_id', ver, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
        jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'f5cb');
    perform pg_temp.f0_daily_log_fixture(au, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d, 'revision', 1,
      'meals', case when d < mon - 7 then jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO'),
        jsonb_build_object('key', 'meal:' || ver || ':m2', 'status', 'REALIZADO'), jsonb_build_object('key', 'meal:' || ver || ':m3', 'status', 'REALIZADO'))
        else jsonb_build_array(jsonb_build_object('key', 'meal:' || ver || ':m1', 'status', 'REALIZADO')) end));
  end loop;
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(1, %L, %L::jsonb)::text', tz,
    '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 95, "reps": 8, "rir": 2}]}, {"exercise_index": 1, "omission": {"reason": "PAIN_OR_DISCOMFORT"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'));
  q := pg_temp.f5c_queue(co);
  card := 'coverage:nutrition:' || a || ':' || (mon - 7);
  perform pg_temp.f0_record('B.1', 'Con F5.7: sesión por la RPC real (omisión por dolor auditada) registrada; la cola del coach tiene la tarjeta de cobertura y la de dolor',
    out like 'OK:%' and q like '%' || card || '%' and q like '%pain_signal:%', left(out, 200) || ' ' || left(q, 200));
  insert into f5c_state values ('athlete', a::text), ('athlete_user', au::text), ('coach', co::text), ('queue', md5(q)),
    ('kept', pg_temp.f5c_kept(a)), ('card', card);
end
$f5cb$;
${body(REVERT)}
${REVERT_TEMPS}
do $f5cb_after$
declare
  a uuid := (select v::uuid from f5c_state where k = 'athlete');
  au uuid := (select v::uuid from f5c_state where k = 'athlete_user');
  co uuid := (select v::uuid from f5c_state where k = 'coach');
  tz text := 'America/Bogota';
  today date := (now() at time zone 'America/Bogota')::date;
  out text; out2 text; q text;
begin
  perform pg_temp.f0_record('B.2', 'Tras revertir: sesiones, eventos de Disciplina y decisiones/eventos de la cola intactos byte a byte; la cola del coach es la misma; cobertura con el texto EXACTO de F4',
    pg_temp.f5c_kept(a) = (select v from f5c_state where k = 'kept') and md5(pg_temp.f5c_queue(co)) = (select v from f5c_state where k = 'queue')
      and md5(replace(pg_get_functiondef(${DAYS}), chr(13), '')) = '${F4_MD5}');
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(2, %L, %L::jsonb)::text', tz,
    '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 90, "reps": 8, "rir": 2}]}]}'));
  out2 := pg_temp.f0_as(au, format('select public.genesis_discipline(%L, null, %L::date, %L::jsonb)::text', 'DECLARE_TRAINING', today - 1,
    jsonb_build_object('status', 'REALIZADO', 'request_id', gen_random_uuid(), 'expected_revision', 0)));
  perform pg_temp.f0_record('B.3', 'Con la reversión, la RPC de Trainer Pro y la de Disciplina siguen escribiendo (vías únicas sin cambios)',
    out like 'OK:%' and out2 like 'OK:%', left(out, 200) || ' / ' || left(out2, 200));
  q := pg_temp.f5c_queue(co);
  insert into f5c_state values ('queue2', md5(q)), ('kept2', pg_temp.f5c_kept(a));
end
$f5cb_after$;
${body(MIGRATION)}
${TEMPS}
do $f5cb_reinstall$
declare
  a uuid := (select v::uuid from f5c_state where k = 'athlete');
  co uuid := (select v::uuid from f5c_state where k = 'coach');
begin
  perform pg_temp.f0_record('B.4', 'Reinstalar: la cola del coach es la misma que con la reversión y los datos (incluidas las escrituras nuevas) no cambian',
    md5(pg_temp.f5c_queue(co)) = (select v from f5c_state where k = 'queue2') and pg_temp.f5c_kept(a) = (select v from f5c_state where k = 'kept2')
      and md5(replace(pg_get_functiondef(${DAYS}), chr(13), '')) = '${F57_MD5}');
end
$f5cb_reinstall$;
${EMIT}`;

let base = null;
let state = null;
let residueBase = 0;
try {
  console.log(`F5.7 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (!facts()) fail('F5.2b no está aplicada en el laboratorio: F5.7 la requiere.');
  if (daysMd5() === F57_MD5) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  residueBase = residue();
  check('C.1', 'Base: F5.2b aplicada y cobertura con el texto exacto de F4 (md5 048bc665…); huella f53',
    facts() && daysMd5() === F4_MD5 && base === F53, `${daysMd5()} ${base}`);

  let r = run(MIGRATION);
  state = fingerprint();
  check('C.2', 'Aplicar: correcto (preflight, salida idéntica de cobertura y tarjetas, datos y permisos sin cambios)',
    r.status === 0 && daysMd5() === F57_MD5 && state !== base, r.stderr);
  check('C.2b', 'Aplicar no cambia datos', data() === dataBase);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F5_COVERAGE_PLAN_ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_COVERAGE_PLAN_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REVERT);
  check('C.4', 'A · Revertir: huella EXACTA de la base (f53) y cobertura con el texto exacto de F4',
    r.status === 0 && fingerprint() === base && daysMd5() === F4_MD5, r.stderr || fingerprint());
  check('C.4b', 'Revertir no cambia datos (sesiones, Disciplina, decisiones y eventos de la cola, hechos)', data() === dataBase);
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_F5_COVERAGE_PLAN_NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_COVERAGE_PLAN_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  const drift = run(`begin;
    do $d$ begin execute replace(pg_get_functiondef(${DAYS}), 'AS $function$', E'AS $function$\\n-- deriva'); end $d$;
    ${body(MIGRATION)}
    rollback;`);
  check('C.6', 'Cobertura de F4 distinta: la migración se niega (GENESIS_F5_COVERAGE_PLAN_SOURCE_CHANGED)',
    drift.status !== 0 && /GENESIS_F5_COVERAGE_PLAN_SOURCE_CHANGED/.test(drift.stderr) && fingerprint() === base, drift.stderr);
  const noFacts = run(`begin;
    ${body(FACTS_REVERT)}
    ${body(MIGRATION)}
    rollback;`);
  check('C.6b', 'Sin F5.2b: la migración se niega (GENESIS_F5_COVERAGE_PLAN_REQUIRES_F52B)',
    noFacts.status !== 0 && /GENESIS_F5_COVERAGE_PLAN_REQUIRES_F52B/.test(noFacts.stderr) && fingerprint() === base, noFacts.stderr);
  r = run(MIGRATION);
  check('C.7', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());
  check('C.7b', 'Reaplicar no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.8', 'Vuelta a la base para el escenario B (huella exacta)', r.status === 0 && fingerprint() === base, r.stderr);

  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  for (const x of emitted ?? []) check(x.id, x.description, x.ok, x.detail);
  check('B.5', 'Escenario B: la transacción se revirtió (huella y datos de la base, sin cuentas f0-* nuevas)',
    fingerprint() === base && data() === dataBase && residue() === residueBase);

  r = run(MIGRATION);
  check('C.9', 'Fin: F5.7 aplicada de nuevo con la huella esperada', r.status === 0 && fingerprint() === state && daysMd5() === F57_MD5, r.stderr);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F5.7 · ciclo: ${results.length - failed}/${results.length} correctas · base ${base} · f5.7 ${state}`);
  mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
  writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.7-migration-cycle.json'),
    `${JSON.stringify({ at: new Date().toISOString(), base, f54: state, results }, null, 2)}\n`);
  process.exit(failed === 0 ? 0 : 1);
}

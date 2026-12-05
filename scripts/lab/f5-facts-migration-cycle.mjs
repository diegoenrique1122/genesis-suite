// F5.2b · Ciclo de la migración 20261205030000_genesis_f5_training_insights_facts en Docker (requiere F5.2 aplicada).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-facts-migration-cycle.mjs
// Escenario A (sin datos nuevos): aplicar → reaplicar (rechazo) → revertir F5.2 con F5.2b presente (rechazo) → revertir
// (huella EXACTA de F5.2 y texto exacto de su lectura) → revertir otra vez (rechazo) → lectura de F5.2 distinta o F5.2 ausente
// (rechazo) → reaplicar (misma huella). Ningún paso cambia datos.
// Escenario B (con datos, en UNA transacción que se revierte siempre, arnés de F0): sesiones por la RPC real con F5.2b; revertir
// conserva las sesiones byte a byte y la salida de la lectura F5 y de la cola de «Hoy» del coach; con F5.2b revertida la RPC
// sigue registrando; reinstalar deriva también esa sesión y la salida vuelve a ser la misma.
// Termina con F5.2b aplicada.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('el ciclo de F5.2b se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const NAME = '20261205030000_genesis_f5_training_insights_facts';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = text(`supabase/migrations/${NAME}.sql`);
const REVERT = text(`supabase/rollbacks/${NAME}.revert.sql`);
const F52_REVERT = text('supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
const ROWS = "'private.genesis_training_insight_rows(uuid[],uuid,timestamptz,text)'::regprocedure";
const F52_MD5 = 'a2e31664376ba7dc52cb8757e8c987e9';
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text), ',' order by s.id) from public.athlete_training_sessions s),
  (select string_agg(to_jsonb(d)::text, ',' order by d.id) from private.triage_decisions d),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.triage_events e),
  (select string_agg(to_jsonb(r)::text, ',' order by r.id) from private.training_volume_references r),
  (select string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.goal, ''), ',' order by a.id) from public.athletes_profile a),
  (select count(*) from auth.users)::text))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regclass('private.training_exercise_facts') is not null")[0][0] === 't';
const f52 = () => queryLocal("select to_regprocedure('private.genesis_training_insights_params()') is not null")[0][0] === 't';
const rowsMd5 = () => queryLocal(`select md5(replace(pg_get_functiondef(${ROWS}), chr(13), ''))`)[0][0];
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);
const coverage = () => queryLocal(`select (select count(*) from private.training_exercise_facts)
  = (select count(*) from private.genesis_training_exercise_facts(array(select id from public.athlete_training_sessions)))
  and (select count(*) from private.training_exercise_occurrences)
  = (select count(*) from private.genesis_training_exercise_occurrences(array(select id from public.athlete_training_sessions)))`.replace(/\s+/g, ' '))[0][0] === 't';

const ROUTINE = `jsonb_build_array(jsonb_build_object('day', 1, 'title', 'Día 1', 'exercises', jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 2, 'reps', '12-15', 'rir', '2'))),
  jsonb_build_object('day', 2, 'title', 'Día 2', 'exercises', jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8', 'rir', '2'))))`;
const SCENARIO_B = `${body(MIGRATION)}
${HARNESS}
create temp table f5h_state (k text primary key, v text not null) on commit drop;
create function pg_temp.f5h_view(p_co uuid, p_a uuid) returns text language sql as $$
  select md5(pg_temp.f0_as(p_co, format('select public.genesis_training_insights(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', p_a)))
    || pg_temp.f0_as(p_co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', p_a))));
$$;
do $f5b$
declare
  co uuid; a uuid; au uuid; p uuid; out text;
  wk date := pg_catalog.date_trunc('week', (now() at time zone 'UTC')::date::timestamp)::date;
begin
  co := pg_temp.f0_coach('ELITE', 'f5hb-co');
  a := pg_temp.f0_athlete(co, 'ELITE', 'f5hb-a');
  au := pg_temp.f0_athlete_uid(a);
  p := pg_temp.f0_seat(a);
  update public.athletes_profile set training_plan = ${ROUTINE}, routine_status = 'APPROVED', goal = 'MAINTENANCE' where id = a;
  -- Historial (forma de la RPC con fechas pasadas) y una sesión de hoy por la RPC real con revisión F5.
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p, a, ap.coach_id, 1, d.day, 'UTC', ${ROUTINE} -> 0,
    jsonb_build_object('schema_version', 2, 'weight_unit', 'KG', 'exercises', jsonb_build_array(jsonb_build_object('exercise_index', 0,
      'sets', jsonb_build_array(jsonb_build_object('set_number', 1, 'status', 'COMPLETED', 'weight', d.w, 'reps', 8, 'rir', 2))))),
    d.day::timestamp at time zone 'UTC' + interval '18 hours'
  from public.athletes_profile ap, (values (wk - 12, 100), (wk - 5, 97.5)) d(day, w)
  where ap.id = a;
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(1, %L, %L::jsonb)::text', 'UTC',
    '{"schema_version": 2, "weight_unit": "KG", "contract_revision": "f5-execution-1", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 95, "reps": 8, "rir": 2}]}, {"exercise_index": 1, "omission": {"reason": "PAIN_OR_DISCOMFORT"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'));
  perform pg_temp.f0_record('B.1', 'Con F5.2b: la sesión de hoy por la RPC real queda registrada y derivada (hechos de 3 sesiones)',
    out like 'OK:%' and (select count(distinct f.session_id) from private.training_exercise_facts f where f.athlete_id = a) = 3, left(out, 300));
  perform pg_temp.f0_record('B.2', 'La lectura del coach muestra la tendencia a la baja de Press de Banca (100 → 97,5 → 95) en la cola',
    pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a)))
      like '%PERFORMANCE_TREND%', 'sin tarjeta de tendencia');
  insert into f5h_state values ('athlete', a::text), ('athlete_user', au::text), ('coach', co::text),
    ('view', pg_temp.f5h_view(co, a)),
    ('sessions', (select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) from public.athlete_training_sessions s
      where s.athlete_id = a));
end
$f5b$;
${body(REVERT)}
do $f5b_after$
declare
  a uuid := (select v::uuid from f5h_state where k = 'athlete');
  au uuid := (select v::uuid from f5h_state where k = 'athlete_user');
  co uuid := (select v::uuid from f5h_state where k = 'coach');
  out text;
begin
  perform pg_temp.f0_record('B.3', 'Tras revertir F5.2b: sesiones intactas byte a byte y la lectura F5 y la cola del coach son las mismas',
    (select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) from public.athlete_training_sessions s
      where s.athlete_id = a) = (select v from f5h_state where k = 'sessions')
      and pg_temp.f5h_view(co, a) = (select v from f5h_state where k = 'view'));
  perform pg_temp.f0_record('B.4', 'Sin tablas derivadas ni disparadores; la lectura es el texto EXACTO de F5.2',
    to_regclass('private.training_exercise_facts') is null and to_regclass('private.training_exercise_occurrences') is null
      and not exists (select 1 from pg_trigger where tgname like 'genesis_f5_training_exercise_facts%')
      and md5(replace(pg_get_functiondef(${ROWS}), chr(13), '')) = '${F52_MD5}');
  out := pg_temp.f0_as(au, format('select public.genesis_athlete_complete_training_session(2, %L, %L::jsonb)::text', 'UTC',
    '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "status": "COMPLETED", "weight": 90, "reps": 8, "rir": 2}]}]}'));
  perform pg_temp.f0_record('B.5', 'Con F5.2b revertida la RPC sigue registrando sesiones (vía única de escritura sin cambios)',
    out like 'OK:%', left(out, 300));
  insert into f5h_state values ('view2', pg_temp.f5h_view(co, a));
end
$f5b_after$;
-- Temporales de la primera instalación y de la reversión (on commit drop): se retiran para reinstalar en la misma transacción.
drop table f5_facts_data_before, f5_facts_outputs_before, f5_facts_outputs_after;
drop table f5_facts_revert_data_before, f5_facts_revert_outputs_before, f5_facts_revert_outputs_after;
${body(MIGRATION)}
do $f5b_reinstall$
declare
  a uuid := (select v::uuid from f5h_state where k = 'athlete');
  co uuid := (select v::uuid from f5h_state where k = 'coach');
begin
  perform pg_temp.f0_record('B.6', 'Reinstalar: el relleno deriva también la sesión registrada sin F5.2b (4 sesiones, igual que la derivación)',
    (select count(distinct f.session_id) from private.training_exercise_facts f where f.athlete_id = a) = 4
      and (select md5(string_agg(to_jsonb(f)::text, ',' order by f.session_id, f.ord)) from private.training_exercise_facts f where f.athlete_id = a)
        = (select md5(string_agg(to_jsonb(d)::text, ',' order by d.session_id, d.ord))
           from private.genesis_training_exercise_facts(array(select s.id from public.athlete_training_sessions s where s.athlete_id = a)) d));
  perform pg_temp.f0_record('B.7', 'Reinstalar: la lectura F5 y la cola del coach son las mismas que con F5.2 sola',
    pg_temp.f5h_view(co, a) = (select v from f5h_state where k = 'view2'));
end
$f5b_reinstall$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F5.2b · ciclo de migración en Docker ${F0_LAB.id}`);
  if (!f52()) fail('F5.2 no está aplicada en el laboratorio: F5.2b la requiere.');
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base: F5.2 aplicada (lectura con el texto exacto de F5.2) y F5.2b ausente; huella del catálogo y de los datos',
    f52() && !applied() && rowsMd5() === F52_MD5, rowsMd5());

  let r = run(MIGRATION);
  state = fingerprint();
  check('C.2', 'Aplicar: correcto (preflight, relleno, salida idéntica para todos los atletas y coaches, datos y permisos)',
    r.status === 0 && applied() && state !== base, r.stderr);
  check('C.2b', 'Aplicar no cambia datos y el relleno cubre todas las sesiones', data() === dataBase && coverage());
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F5_FACTS_ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_FACTS_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(F52_REVERT);
  check('C.4', 'Revertir F5.2 con F5.2b presente: rechazado (GENESIS_F5_INSIGHTS_FACTS_INSTALLED) sin cambios',
    r.status !== 0 && /GENESIS_F5_INSIGHTS_FACTS_INSTALLED/.test(r.stderr) && fingerprint() === state && applied(), r.stderr);
  r = run(REVERT);
  check('C.5', 'A · Revertir: huella EXACTA de la base y lectura con el texto exacto de F5.2 (md5 a2e31664…)',
    r.status === 0 && fingerprint() === base && !applied() && rowsMd5() === F52_MD5, r.stderr || fingerprint());
  check('C.5b', 'Revertir no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.6', 'Revertir otra vez: rechazado (GENESIS_F5_FACTS_NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_FACTS_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  const drift = run(`begin;
    do $d$ begin execute replace(pg_get_functiondef(${ROWS}), 'AS $function$', E'AS $function$\\n-- deriva'); end $d$;
    ${body(MIGRATION)}
    rollback;`);
  check('C.7', 'Lectura de F5.2 distinta: la migración se niega (GENESIS_F5_FACTS_BASELINE_MISMATCH)',
    drift.status !== 0 && /GENESIS_F5_FACTS_BASELINE_MISMATCH/.test(drift.stderr) && fingerprint() === base, drift.stderr);
  const noF52 = run(`begin;
    ${body(F52_REVERT)}
    ${body(MIGRATION)}
    rollback;`);
  check('C.7b', 'Sin F5.2: la migración se niega (GENESIS_F5_FACTS_REQUIRES_F52)',
    noF52.status !== 0 && /GENESIS_F5_FACTS_REQUIRES_F52/.test(noF52.stderr) && fingerprint() === base, noF52.stderr);
  r = run(MIGRATION);
  check('C.8', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());
  check('C.8b', 'Reaplicar no cambia datos', data() === dataBase && coverage());
  r = run(REVERT);
  check('C.9', 'Vuelta a la base para el escenario B (huella exacta)', r.status === 0 && fingerprint() === base, r.stderr);

  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  for (const x of emitted ?? []) check(x.id, x.description, x.ok, x.detail);
  check('B.8', 'Escenario B: la transacción se revirtió (huella y datos de la base, sin cuentas f0-*)',
    fingerprint() === base && data() === dataBase && residue() === 0);

  r = run(MIGRATION);
  check('C.10', 'Fin: F5.2b aplicada de nuevo con la huella esperada', r.status === 0 && fingerprint() === state && coverage(), r.stderr);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F5.2b · ciclo: ${results.length - failed}/${results.length} correctas · base ${base} · f5.2b ${state}`);
  mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
  writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.2b-migration-cycle.json'),
    `${JSON.stringify({ at: new Date().toISOString(), base, f52b: state, results }, null, 2)}\n`);
  process.exit(failed === 0 ? 0 : 1);
}

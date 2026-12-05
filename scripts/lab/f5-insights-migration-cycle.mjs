// F5.2 · Ciclo de la migración 20261205020000_genesis_f5_training_insights en Docker (requiere F5.1 aplicada).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-insights-migration-cycle.mjs
// Escenario A (sin datos F5): aplicar → reaplicar (rechazo) → revertir (huella EXACTA, F4 restaurada) → revertir otra vez
// (rechazo) → derivas de F4, restricción distinta, sin F5.1 o archivo pendiente (rechazo) → reaplicar (misma huella).
// Escenario B (con datos F5, en UNA transacción que se revierte siempre, arnés de F0): con una referencia del coach y una
// tarjeta descartada, revertir guarda ambas en el archivo privado (inaccesible para clientes), deja F4 exacta y conserva
// sesiones, registro de la cola y decisiones de F4; reinstalar devuelve la referencia y la decisión y retira el archivo.
// Termina con F5.2 aplicada.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('el ciclo de F5.2 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const NAME = '20261205020000_genesis_f5_training_insights';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = text(`supabase/migrations/${NAME}.sql`);
const REVERT = text(`supabase/rollbacks/${NAME}.revert.sql`);
const F51_REVERT = text('supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
const CARDS = "'private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)'::regprocedure";
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(s.id::text || ':' || md5(s.performance_data::text), ',' order by s.id) from public.athlete_training_sessions s),
  (select string_agg(to_jsonb(d)::text, ',' order by d.id) from private.triage_decisions d),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.triage_events e),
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
const applied = () => queryLocal("select to_regprocedure('private.genesis_training_insights_params()') is not null")[0][0] === 't';
const f51 = () => queryLocal("select to_regclass('private.training_exercise_catalog') is not null")[0][0] === 't';
const archive = () => queryLocal("select to_regclass('private.f5_insights_archive') is not null")[0][0] === 't';
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);

const SCENARIO_B = `${body(MIGRATION)}
${HARNESS}
create temp table f5b_state (k text primary key, v text not null) on commit drop;
do $f5b$
declare
  co uuid; a uuid; p uuid; out text; cards jsonb; c jsonb;
  wk date := pg_catalog.date_trunc('week', (now() at time zone 'UTC')::date::timestamp)::date;
  today date := (now() at time zone 'UTC')::date;
  snap jsonb := jsonb_build_object('day', 1, 'title', 'Día 1', 'exercises', jsonb_build_array(jsonb_build_object('name', 'Press de Banca',
    'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'sets', 3, 'reps', '8', 'rir', '2')));
begin
  co := pg_temp.f0_coach('ELITE', 'f5b2-co');
  a := pg_temp.f0_athlete(co, 'ELITE', 'f5b2-a');
  p := pg_temp.f0_seat(a);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = a;
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p, a, ap.coach_id, 1, d.day, 'UTC', snap,
    jsonb_build_object('schema_version', 2, 'weight_unit', 'KG', 'exercises', jsonb_build_array(jsonb_build_object('exercise_index', 0,
      'sets', jsonb_build_array(jsonb_build_object('set_number', 1, 'status', 'COMPLETED', 'weight', d.w, 'reps', 8, 'rir', 2))))),
    least(d.day::timestamp at time zone 'UTC' + interval '18 hours', now() - interval '1 minute')
  from public.athletes_profile ap, (values (wk - 12, 100), (wk - 5, 97.5), (today, 95)) d(day, w)
  where ap.id = a;
  out := pg_temp.f0_as(co, format('select public.genesis_training_insights(%L, %L::jsonb)::text', 'SET_REFERENCE',
    jsonb_build_object('request_id', gen_random_uuid(), 'scope', 'ATHLETE', 'athlete_id', a, 'muscle_group', 'CHEST', 'mrv', 10,
      'expected_revision', 0)));
  perform pg_temp.f0_record('B.1', 'Con F5.2: el coach configura una referencia (Pecho, MRV 10)', out like 'OK:%"APPLIED"%', left(out, 300));
  out := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a)));
  c := (select x from jsonb_array_elements(substr(out, 4)::jsonb -> 'cards') x where x ->> 'category' = 'PERFORMANCE_TREND');
  out := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'DISMISS', jsonb_build_object(
    'request_id', gen_random_uuid(), 'athlete_id', a, 'card_key', c ->> 'key', 'fact_stamp', c ->> 'stamp', 'expected_revision', 0)));
  perform pg_temp.f0_record('B.2', 'Y descarta la tarjeta de tendencia (decisión F5 en la cola de F4)', out like 'OK:%"APPLIED"%', left(out, 300));
  insert into f5b_state values ('athlete', a::text), ('coach', co::text), ('card', c ->> 'key'), ('stamp', c ->> 'stamp'),
    ('sessions', (select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) from public.athlete_training_sessions s
      where s.athlete_id = a)),
    ('events', (select count(*)::text from private.triage_events));
end
$f5b$;
${body(REVERT)}
do $f5b_after$
declare
  a uuid := (select v::uuid from f5b_state where k = 'athlete');
  co uuid := (select v::uuid from f5b_state where k = 'coach');
  out text;
begin
  perform pg_temp.f0_record('B.3', 'Tras revertir: la referencia y la decisión F5 están en el archivo privado; ninguna decisión F5 queda en la cola',
    (select count(*) from private.f5_insights_archive where source = 'training_volume_references') = 1
      and (select count(*) from private.f5_insights_archive where source = 'triage_decisions') = 1
      and not exists (select 1 from private.triage_decisions d where d.athlete_id = a));
  perform pg_temp.f0_expect('B.4', 'El archivo no es accesible para clientes autenticados',
    pg_temp.f0_as(co, 'select count(*)::text from private.f5_insights_archive'), '^ERR:42501');
  perform pg_temp.f0_record('B.5', 'Sesiones intactas byte a byte y registro de la cola (triage_events) intacto',
    (select md5(string_agg(s.id::text || md5(s.performance_data::text), ',' order by s.id)) from public.athlete_training_sessions s
      where s.athlete_id = a) = (select v from f5b_state where k = 'sessions')
      and (select count(*)::text from private.triage_events) = (select v from f5b_state where k = 'events'));
  out := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a)));
  perform pg_temp.f0_record('B.6', 'La cola de F4 funciona como antes de F5.2 (sin tarjetas F5) y la lectura F5 ya no existe',
    out like 'OK:%' and position('PERFORMANCE_TREND' in out) = 0
      and to_regprocedure('public.genesis_training_insights(text, jsonb)') is null, left(out, 300));
end
$f5b_after$;
drop table f5_insights_before;
${body(MIGRATION)}
do $f5b_reinstall$
declare
  a uuid := (select v::uuid from f5b_state where k = 'athlete');
  co uuid := (select v::uuid from f5b_state where k = 'coach');
  out text; j jsonb; c jsonb;
begin
  out := pg_temp.f0_as(co, format('select public.genesis_training_insights(%L, %L::jsonb)::text', 'READ', jsonb_build_object('athlete_id', a)));
  j := substr(out, 4)::jsonb;
  perform pg_temp.f0_record('B.7', 'Reinstalar: la referencia vuelve con su revisión y el archivo vacío se retira',
    to_regclass('private.f5_insights_archive') is null
      and (select v -> 'effective' ->> 'mrv' from jsonb_array_elements(j -> 'references') v where v ->> 'group' = 'CHEST') = '10'
      and (select v -> 'effective' ->> 'revision' from jsonb_array_elements(j -> 'references') v where v ->> 'group' = 'CHEST') = '1',
    left(out, 300));
  out := pg_temp.f0_as(co, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', 'READ',
    jsonb_build_object('athlete_id', a, 'state', 'DISMISSED')));
  c := (select x from jsonb_array_elements(substr(out, 4)::jsonb -> 'cards') x where x ->> 'category' = 'PERFORMANCE_TREND');
  perform pg_temp.f0_record('B.8', 'Reinstalar: la tarjeta sigue descartada (misma clave y sello: la decisión volvió)',
    c ->> 'key' = (select v from f5b_state where k = 'card') and c ->> 'stamp' = (select v from f5b_state where k = 'stamp')
      and c ->> 'state' = 'DISMISSED', left(out, 300));
end
$f5b_reinstall$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F5.2 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (!f51()) fail('F5.1 no está aplicada en el laboratorio: F5.2 la requiere.');
  if (queryLocal("select to_regclass('private.training_exercise_facts') is not null")[0][0] === 't') {
    fail('F5.2b está aplicada en el laboratorio: revierte F5.2b antes de ciclar F5.2 (orden inverso obligatorio).');
  }
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  if (archive()) fail('hay un archivo F5 pendiente en el laboratorio; no se parte de una base limpia.');
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base: F5.1 aplicada, F5.2 ausente y sin archivo; se toma la huella del catálogo y de los datos', f51() && !applied());

  let r = run(MIGRATION);
  state = fingerprint();
  check('C.2', 'Aplicar sobre la base: correcto (preflight de F4 y aserciones internas de datos y permisos)', r.status === 0 && applied() && state !== base, r.stderr);
  check('C.2b', 'Aplicar no cambia datos', data() === dataBase);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F5_INSIGHTS_ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_INSIGHTS_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REVERT);
  check('C.4', 'A · Revertir sin datos F5: huella EXACTA de la base (F4 restaurada) y sin archivo',
    r.status === 0 && fingerprint() === base && !applied() && !archive(), r.stderr || fingerprint());
  check('C.4b', 'Revertir no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_F5_INSIGHTS_NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F5_INSIGHTS_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  const drift = run(`begin;
    do $d$ begin execute replace(pg_get_functiondef(${CARDS}), 'AS $function$', E'AS $function$\\n-- deriva'); end $d$;
    ${body(MIGRATION)}
    rollback;`);
  check('C.6', 'Tarjetas de F4 distintas: la migración se niega (GENESIS_F5_INSIGHTS_BASELINE_MISMATCH cards)',
    drift.status !== 0 && /GENESIS_F5_INSIGHTS_BASELINE_MISMATCH cards/.test(drift.stderr) && fingerprint() === base, drift.stderr);
  const constraint = run(`begin;
    alter table private.triage_decisions drop constraint triage_decisions_category_check;
    alter table private.triage_decisions add constraint triage_decisions_category_check check (category is not null);
    ${body(MIGRATION)}
    rollback;`);
  check('C.6b', 'Restricción de categorías distinta: la migración se niega (BASELINE_MISMATCH category_check)',
    constraint.status !== 0 && /GENESIS_F5_INSIGHTS_BASELINE_MISMATCH category_check/.test(constraint.stderr) && fingerprint() === base, constraint.stderr);
  const noF51 = run(`begin;
    ${body(F51_REVERT)}
    ${body(MIGRATION)}
    rollback;`);
  check('C.6c', 'Sin F5.1: la migración se niega (GENESIS_F5_INSIGHTS_REQUIRES_F51)',
    noF51.status !== 0 && /GENESIS_F5_INSIGHTS_REQUIRES_F51/.test(noF51.stderr) && fingerprint() === base, noF51.stderr);
  const pending = run(`begin;
    ${body(MIGRATION)}
    create table private.f5_insights_archive (id integer);
    ${body(REVERT)}
    rollback;`);
  check('C.6d', 'Archivo pendiente de una reversión anterior: la reversión se niega (GENESIS_F5_INSIGHTS_ARCHIVE_PENDING)',
    pending.status !== 0 && /GENESIS_F5_INSIGHTS_ARCHIVE_PENDING/.test(pending.stderr) && fingerprint() === base, pending.stderr);
  r = run(MIGRATION);
  check('C.7', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());
  check('C.7b', 'Reaplicar no cambia datos', data() === dataBase);
  r = run(REVERT);
  check('C.8', 'Vuelta a la base para el escenario B (huella exacta)', r.status === 0 && fingerprint() === base, r.stderr);

  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  for (const x of emitted ?? []) check(x.id, x.description, x.ok, x.detail);
  check('B.9', 'Escenario B: la transacción se revirtió (huella y datos de la base, sin archivo ni cuentas f0-*)',
    fingerprint() === base && data() === dataBase && !archive() && residue() === 0);

  r = run(MIGRATION);
  check('C.9', 'Fin: F5.2 aplicada de nuevo con la huella esperada', r.status === 0 && fingerprint() === state, r.stderr);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F5.2 · ciclo: ${results.length - failed}/${results.length} correctas · base ${base} · f5.2 ${state}`);
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f5/insights-cycle-result.json'), JSON.stringify({ at: new Date().toISOString(), base, f52: state, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

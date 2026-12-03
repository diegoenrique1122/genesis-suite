// F4 · Paridad de la cobertura del servidor (private.genesis_triage_coverage_days) con la del cliente de F3
// (buildDayView + rangeSummary de src/utils/disciplineToday.js) sobre los MISMOS hechos que devuelve RANGE.
//   GENESIS_LAB=genesis-f4 node scripts/lab/f4-coverage-parity.mjs
// Una sola transacción en Docker que siempre se revierte: fixtures variados (previsto con varias comidas, sin comidas,
// tipo de día requerido, sin plan, pausa, sin contexto, LEGACY, declaraciones duplicadas y de otra versión, comidas
// extra, entreno declarado, «sin registrar», sesiones de Trainer Pro y dos calendarios), lectura RANGE como coach y
// cálculo SQL de la bandeja. Compara por día la planificación y los numeradores/denominadores, y el resumen de 14 días.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDayView, rangeSummary } from '../../src/utils/disciplineToday.js';
import { F0_LAB, REPO, fail, psqlLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('la paridad de F4 se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');

const SQL = `begin;
${harness}
create temp table f4p_out (k text primary key, v jsonb);
do $p$
declare
  tz text := 'America/Bogota';
  today date := (statement_timestamp() at time zone 'America/Bogota')::date;
  ce uuid; a uuid; u uuid; prog uuid; v1 uuid := gen_random_uuid(); v2 uuid := gen_random_uuid();
  m1 uuid := gen_random_uuid(); m2 uuid := gen_random_uuid(); m3 uuid := gen_random_uuid(); d date; i integer; out text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f4p-ce');
  a := pg_temp.f0_athlete(ce, 'ELITE', 'f4p-a'); u := pg_temp.f0_athlete_uid(a);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  values (a, pg_temp.f0_coach_pid(ce), 'ELITE', 'BOTH', 12, 'WEEK', (today - 10)::timestamp at time zone tz, (today + 74)::timestamp at time zone tz, 'ACTIVE')
  returning id into prog;
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role, created_at)
  values (a, today - 30, tz, '{1,3,5}', '{2,4,6}', ce, 'COACH', now() - interval '30 days'),
    (a, today - 6, tz, '{1,2,3,4,5}', '{6,7}', ce, 'COACH', now() - interval '6 days');
  for i in 1..14 loop
    d := today - 15 + i;
    -- Contexto previsto según el día (i = 4 sin contexto; i = 5 LEGACY sin contexto).
    if i not in (4, 5) then
      insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
      values (a, d, tz, (d::timestamp + interval '6 hours') at time zone tz, 'SCHEDULE', true, case
        when i in (1, 2, 3, 9, 12, 13, 14) then jsonb_build_object('state', 'PLANNED', 'version_id', v1,
          'meals', jsonb_build_array(jsonb_build_object('meal_id', m1, 'meal_number', 1), jsonb_build_object('meal_id', m2, 'meal_number', 2)))
        when i = 6 then '{"state":"NO_MEALS"}'::jsonb
        when i = 7 then '{"state":"DAY_TYPE_REQUIRED"}'::jsonb
        when i = 8 then '{"state":"NO_PLAN"}'::jsonb
        when i = 10 then '{"state":"PROGRAM_PAUSED"}'::jsonb
        else jsonb_build_object('state', 'PLANNED', 'version_id', v2, 'meals', jsonb_build_array(jsonb_build_object('meal_id', m3, 'meal_number', 1)))
      end, 'f4p');
    end if;
    -- Un segundo contexto más reciente el día 13 (cambio de versión): manda el último.
    if i = 13 then
      insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
      values (a, d, tz, (d::timestamp + interval '9 hours') at time zone tz, 'SCHEDULE', true,
        jsonb_build_object('state', 'PLANNED', 'version_id', v2, 'meals', jsonb_build_array(jsonb_build_object('meal_id', m3, 'meal_number', 1))), 'f4p2');
    end if;
    if i = 5 then
      perform pg_temp.f0_daily_log_fixture(u, d, '{"meals":[{"meal_num":1,"status":"YES"},{"meal_num":2,"status":"NO"}],"training":{"completed":"YES"}}');
    elsif i in (1, 2, 3, 9, 11, 12, 13) then
      perform pg_temp.f0_daily_log_fixture(u, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d, 'revision', 1,
        'meals', case i
          when 1 then jsonb_build_array(jsonb_build_object('key', 'meal:' || v1 || ':' || m1, 'status', 'REALIZADO'),
            jsonb_build_object('key', 'meal:' || v1 || ':' || m2, 'status', 'PARCIAL'))
          when 2 then jsonb_build_array(jsonb_build_object('key', 'meal:' || v1 || ':' || m1, 'status', 'NO_REALIZADO'),
            jsonb_build_object('key', 'meal:' || v1 || ':' || m2, 'status', 'SIN_REGISTRAR'))
          when 3 then jsonb_build_array(jsonb_build_object('key', 'meal:' || v1 || ':' || m1, 'status', 'REALIZADO'),
            jsonb_build_object('key', 'meal:' || v1 || ':' || m1, 'status', 'SIN_REGISTRAR'), 'texto', jsonb_build_object('key', 'meal:' || v2 || ':' || m3, 'status', 'REALIZADO'))
          when 9 then jsonb_build_array(jsonb_build_object('key', 'meal:' || v1 || ':' || m2, 'status', 'RAREZA'))
          when 13 then jsonb_build_array(jsonb_build_object('key', 'meal:' || v1 || ':' || m1, 'status', 'REALIZADO'))
          else '[]'::jsonb end,
        'extras', jsonb_build_array(jsonb_build_object('key', 'extra:1', 'id', gen_random_uuid(), 'label', 'Fruta', 'revision', 1)),
        'training_declaration', case i when 1 then '{"status":"REALIZADO"}'::jsonb when 2 then '{"status":"SIN_REGISTRAR"}'::jsonb
          when 3 then '{"status":"NO_REALIZADO"}'::jsonb when 11 then '{"status":"PARCIAL"}'::jsonb end,
        'day_type_declaration', case when i = 12 then '{"value":"REST"}'::jsonb end));
    end if;
    if i in (9, 12, 14) then
      insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
      values (prog, a, pg_temp.f0_coach_pid(ce), i, d, tz, '{"title":"F4","exercises":[]}', '{}', (d::timestamp + interval '18 hours') at time zone tz);
    end if;
  end loop;
  out := pg_temp.f0_as(ce, format('select public.genesis_discipline(%L, %L::uuid, %L::date, %L::jsonb)::text', 'RANGE', a, today - 1, '{"days":14}'));
  if out not like 'OK:%' then raise exception 'RANGE: %', out; end if;
  insert into f4p_out values ('range', substr(out, 4)::jsonb);
  insert into f4p_out select 'sql', jsonb_agg(to_jsonb(c) order by c.local_date) from private.genesis_triage_coverage_days(a, today - 14, today - 1) c;
  insert into f4p_out select 'writes', to_jsonb((select count(*) from private.discipline_day_contexts where athlete_id = a));
end
$p$;
select jsonb_build_object('range', (select v from f4p_out where k = 'range'), 'sql', (select v from f4p_out where k = 'sql'),
  'contexts', (select v from f4p_out where k = 'writes'))::text;
rollback;`;

const r = psqlLocal(SQL, { single: false, tuples: true });
if (r.status !== 0) fail(`transacción de paridad: ${r.stderr.slice(0, 800)}`);
const line = r.stdout.split('\n').find((l) => l.startsWith('{"sql"') || l.startsWith('{"range"') || l.startsWith('{"contexts"'));
if (!line) fail(`sin salida: ${r.stdout.slice(0, 400)}`);
const out = JSON.parse(line);
const days = out.range.days;
const sqlRows = new Map(out.sql.map((row) => [row.local_date, row]));

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 600) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 600)}`}`);
};
console.log(`F4 · paridad de cobertura SQL ↔ cliente F3 en Docker ${F0_LAB.id}`);
const views = days.map(buildDayView);
const mismatches = [];
const seen = new Set();
for (const view of views) {
  const row = sqlRows.get(view.localDate);
  const js = { nutrition_planning: view.nutrition.planning, nutrition_planned: view.nutrition.metrics.planned,
    nutrition_registered: view.nutrition.metrics.registered, training_planning: view.training.planning,
    training_planned: view.training.metrics.planned, training_registered: view.training.metrics.registered };
  seen.add(view.nutrition.planning); seen.add(`T:${view.training.planning}`);
  const sql = row && { nutrition_planning: row.nutrition_planning, nutrition_planned: row.nutrition_planned,
    nutrition_registered: row.nutrition_registered, training_planning: row.training_planning,
    training_planned: row.training_planned, training_registered: row.training_registered };
  if (!sql || JSON.stringify(sql) !== JSON.stringify(js)) mismatches.push({ day: view.localDate, js, sql });
}
check('Q.1', `14 días cerrados comparados (${days.length} de RANGE, ${out.sql.length} de SQL)`, days.length === 14 && out.sql.length === 14
  && days.every((d) => d.day_status === 'CLOSED'));
check('Q.2', 'Por día: misma planificación y mismos previstos/registrados en nutrición y entrenamiento', mismatches.length === 0, JSON.stringify(mismatches));
const summary = rangeSummary(views);
const sum = (k) => out.sql.reduce((n, row) => n + row[k], 0);
check('Q.3', 'Resumen de 14 días: numeradores y denominadores idénticos a rangeSummary (sin promediar porcentajes)',
  summary.nutrition.total.planned === sum('nutrition_planned') && summary.nutrition.total.registered === sum('nutrition_registered')
  && summary.training.total.planned === sum('training_planned') && summary.training.total.registered === sum('training_registered'),
  JSON.stringify({ js: [summary.nutrition.total, summary.training.total], sql: [sum('nutrition_planned'), sum('nutrition_registered'), sum('training_planned'), sum('training_registered')] }));
const needed = ['KNOWN', 'NONE', 'DAY_TYPE_REQUIRED', 'NO_PLAN', 'UNKNOWN', 'LEGACY', 'T:PLANNED', 'T:REST'];
check('Q.4', `Cobertura de casos: ${needed.join(', ')}`, needed.every((k) => seen.has(k)), [...seen].join(','));
check('Q.5', 'Ni la bandeja ni RANGE de días cerrados capturan contextos (13 del fixture: 12 días + 1 cambio de versión)', Number(out.contexts) === 13, out.contexts);
const failed = results.filter((x) => !x.ok).length;
console.log(`F4 · paridad: ${results.length - failed}/${results.length} correctas (transacción revertida)`);
mkdirSync(resolve(REPO, '.lab/f4'), { recursive: true });
writeFileSync(resolve(REPO, '.lab/f4/parity-result.json'), JSON.stringify({ at: new Date().toISOString(), results, mismatches }, null, 2));
process.exit(failed === 0 ? 0 : 1);

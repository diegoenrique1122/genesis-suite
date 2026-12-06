// F5.2b · Equivalencia formal de la lectura desde hechos derivados (20261205030000) frente a la de F5.2, en Docker genesis-f5.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-facts-equivalence.mjs [correo-del-coach-de-escala]
// En UNA transacción que se revierte siempre: calcula la salida de F5.2 (READ por atleta con sesiones y CARDS por coach) en
// varios instantes (ahora, −4 d, +9 d, −21 d: desplaza las ventanas de 8 semanas, de 2 semanas y de 14 días de dolor), aplica
// el cuerpo de la migración F5.2b (que además comprueba por sí misma la salida en «ahora»), vuelve a calcularla con la nueva
// lectura y compara fila a fila (md5 de las filas ordenadas y recuento). Mide también la lectura CARDS del coach de escala
// antes y después. Sin escrituras persistentes.
// Datos: los del laboratorio (con el coach de escala si existe) MÁS, dentro de la misma transacción, los de las suites
// supabase/tests/f5/10 y 20 (v1, v2, revisión F5 por la RPC; historial con tendencias, sustituciones, dolor, libras,
// personalizados) y un fixture de casos límite insertado como filas antiguas: '{}', sin «exercises», «exercises» que no es
// lista, elementos que no son objetos, series que no son lista, RIR no entero, repeticiones fuera de rango, carga 0, libras,
// índices fuera de la instantánea y una instantánea sin lista de ejercicios.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('la equivalencia de F5.2b se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const coachEmail = process.argv[2] ?? 'f0-f5scale-coach@example.test';
const NAME = '20261205030000_genesis_f5_training_insights_facts';
const MIGRATION = readFileSync(resolve(REPO, `supabase/migrations/${NAME}.sql`), 'utf8').replace(/\r\n/g, '\n');
const body = MIGRATION.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
if (queryLocal("select to_regclass('private.training_exercise_facts') is not null")[0][0] === 't') {
  fail('F5.2b ya está aplicada en el laboratorio: la equivalencia parte de F5.2 sin hechos (revierte F5.2b antes).');
}
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const SUITES = ['supabase/tests/f5/10_execution_contract.sql', 'supabase/tests/f5/20_training_insights.sql'].map(text).join('\n');
const EDGE = `do $edge$
declare
  co uuid; a uuid; p uuid;
  wk date := date_trunc('week', (now() at time zone 'UTC')::date::timestamp)::date;
  snap jsonb := jsonb_build_array(
    jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'sets', 3, 'reps', '8', 'rir', '2'),
    jsonb_build_object('name', 'Sentadilla Libre', 'muscle', 'Cuádriceps', 'sets', 3, 'reps', '5', 'rir', '2'),
    '"texto"'::jsonb,
    jsonb_build_object('name', 'Mi ejercicio', 'muscle', 'Personalizado', 'sets', 2, 'reps', '10'));
begin
  co := pg_temp.f0_coach('ELITE', 'f5x-co');
  a := pg_temp.f0_athlete(co, 'ELITE', 'f5x-a');
  p := pg_temp.f0_seat(a);
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, performance_data, completed_at)
  select p, a, ap.coach_id, d.day, wk - d.back, 'UTC',
    jsonb_build_object('day', d.day, 'exercises', case when d.day = 8 then '{}'::jsonb else snap end), d.perf,
    (wk - d.back)::timestamp at time zone 'UTC' + interval '18 hours'
  from public.athletes_profile ap, (values
    (1, 20, '{}'::jsonb),
    (2, 15, '{"schema_version": 1}'::jsonb),
    (3, 13, '{"schema_version": 2, "exercises": {}}'::jsonb),
    (4, 9, '{"schema_version": 2, "weight_unit": "LB", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 200, "reps": 8, "rir": 2}, {"set_number": 2, "weight": 210, "reps": 11, "rir": 1}, {"set_number": 3, "weight": 0, "reps": 5, "rir": 0}]}, {"exercise_index": 1, "sets": {}}]}'::jsonb),
    (5, 6, '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 90, "reps": 8, "rir": 2.5}, {"set_number": 2, "weight": 95, "reps": 8, "rir": 2}]}, "x", {"exercise_index": 7, "sets": []}]}'::jsonb),
    (6, 2, '{"schema_version": 2, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 92.5, "reps": 8, "rir": 2}]}, {"exercise_index": 1, "omission": {"reason": "PAIN_OR_DISCOMFORT"}, "sets": [{"set_number": 1, "status": "SKIPPED"}]}]}'::jsonb),
    (7, 1, '{"schema_version": 2, "exercises": []}'::jsonb),
    (8, 3, '{"schema_version": 2, "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 50, "reps": 8, "rir": 2}]}]}'::jsonb)
  ) d(day, back, perf)
  where ap.id = a;
end
$edge$;`;
const coach = queryLocal(`select cp.id from public.coaches_profile cp join public.users_master u on u.id = cp.user_id
  where u.email = '${coachEmail.replaceAll("'", "''")}'`.replace(/\n/g, ' '))[0]?.[0] ?? '';

const OUT = (table) => `create temp table ${table} on commit drop as
select i.k as inst, x.mode, x.key, x.n, x.h
from (values ('now', interval '0'), ('-4d', interval '-4 days'), ('+9d', interval '9 days'), ('-21d', interval '-21 days')) i(k, off)
cross join lateral (
  select k.mode, k.key, (select count(*) from private.genesis_training_insight_rows(k.athletes, k.coach, now() + i.off, k.mode)) as n,
    (select md5(coalesce(string_agg(r.athlete_id::text || '|' || r.kind || '|' || r.payload::text, E'\\n'
       order by r.athlete_id, r.kind, r.payload::text), ''))
     from private.genesis_training_insight_rows(k.athletes, k.coach, now() + i.off, k.mode) r) as h
  from (
    select 'READ'::text as mode, ap.id as key, array[ap.id] as athletes, ap.coach_id as coach
    from public.athletes_profile ap
    where exists (select 1 from public.athlete_training_sessions s where s.athlete_id = ap.id)
    union all
    select 'CARDS', cp.id, array(select ap.id from public.athletes_profile ap where ap.coach_id = cp.id order by ap.id), cp.id
    from public.coaches_profile cp
    where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id)
  ) k
) x;`;
const TIME = (label) => coach ? `do $t$
declare t0 timestamptz; n integer; a uuid[] := array(select ap.id from public.athletes_profile ap where ap.coach_id = '${coach}');
begin
  for k in 1..6 loop
    t0 := clock_timestamp();
    select count(*) into n from private.genesis_training_insight_rows(a, '${coach}', now(), 'CARDS');
    raise notice 'TIME|${label}|%|%', k, round(extract(epoch from clock_timestamp() - t0) * 1000);
  end loop;
end $t$;` : '';

const sql = `begin;
${HARNESS}
${SUITES}
${EDGE}
${OUT('eq_before')}
${TIME('F52')}
${body}
${OUT('eq_after')}
${TIME('F52B')}
select 'SUMMARY', (select count(*) from eq_before), (select count(*) from eq_after),
  (select count(*) from eq_before b join eq_after a using (inst, mode, key) where a.h = b.h and a.n = b.n),
  (select count(*) from eq_before b full join eq_after a using (inst, mode, key) where a.h is distinct from b.h or a.n is distinct from b.n),
  (select sum(n) from eq_before), (select count(*) from eq_before where mode = 'READ'), (select count(*) from eq_before where mode = 'CARDS'),
  (select count(*) from private.training_exercise_facts), (select count(*) from private.training_exercise_occurrences),
  (select count(*) from public.athlete_training_sessions);
select 'DIFF', b.inst, b.mode, b.key, b.n, a.n from eq_before b full join eq_after a using (inst, mode, key)
where a.h is distinct from b.h or a.n is distinct from b.n limit 10;
rollback;`;

console.log(`F5.2b · equivalencia en Docker ${F0_LAB.id}${coach ? ' (con el coach de escala)' : ' (sin coach de escala)'}`);
const started = Date.now();
const r = psqlLocal(sql, { single: false, tuples: true });
const lines = `${r.stdout}`.split('\n').map((l) => l.trim()).filter(Boolean);
const notices = r.stderr.split('\n').filter((l) => l.includes('TIME|')).map((l) => l.slice(l.indexOf('TIME|')).split('|'));
const summary = lines.find((l) => l.startsWith('SUMMARY'))?.split('|');
const diffs = lines.filter((l) => l.startsWith('DIFF'));
if (r.status !== 0 || !summary) fail(`la equivalencia no terminó: ${r.stderr.split('\n').filter((l) => /ERROR|DETAIL|CONTEXT/.test(l)).join(' ').slice(0, 800)}`);
const [, before, after, equal, different, rows, reads, cards, facts, occurrences, sessions] = summary.map((x) => x.trim());
const times = (label) => notices.filter((n) => n[1] === label).map((n) => Number(n[3]));
const warm = (xs) => xs.slice(1);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const report = {
  at: new Date().toISOString(), lab: F0_LAB.id, scaleCoach: Boolean(coach),
  instants: ['now', '-4d', '+9d', '-21d'], comparisons: Number(before), afterComparisons: Number(after), equal: Number(equal),
  different: Number(different), outputRows: Number(rows), readKeys: Number(reads), cardKeys: Number(cards), sessions: Number(sessions),
  facts: Number(facts), occurrences: Number(occurrences), diffs: diffs.length,
  cardsMs: { f52: times('F52'), f52b: times('F52B'), f52WarmMean: mean(warm(times('F52'))), f52bWarmMean: mean(warm(times('F52B'))) },
  elapsedMs: Date.now() - started,
};
const ok = report.comparisons > 0 && report.comparisons === report.afterComparisons && report.equal === report.comparisons
  && report.different === 0 && report.diffs === 0;
console.log(`  ${ok ? '✓' : '✗'} ${report.equal}/${report.comparisons} salidas idénticas (READ ${report.readKeys / 4} atletas y CARDS ${report.cardKeys / 4} coaches × 4 instantes; ${report.outputRows} filas)`);
console.log(`    datos: laboratorio${coach ? ' con el coach de escala' : ''} + suites F5 10 y 20 + fixture de casos límite (en la transacción)`);
console.log(`    hechos ${report.facts} · apariciones ${report.occurrences} · sesiones ${report.sessions}`);
if (coach) console.log(`    CARDS del coach de escala (caliente): F5.2 ${report.cardsMs.f52WarmMean?.toFixed(0)} ms → F5.2b ${report.cardsMs.f52bWarmMean?.toFixed(0)} ms`);
for (const d of diffs) console.log(`    diferencia: ${d.replace(/[0-9a-f-]{36}/g, '<uuid>')}`);
mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.2b-equivalence.json'), `${JSON.stringify({ ok, ...report }, null, 2)}\n`);
process.exit(ok ? 0 : 1);

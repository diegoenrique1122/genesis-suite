// F7.2 de diciembre · Ciclo de la migración de analítica comercial en Docker (genesis-f7): aplicar, revertir y reaplicar.
//   GENESIS_LAB=genesis-f7 node scripts/lab/f7-migration-cycle.mjs
// Escenario A (catálogo): aplicar cambia la huella sin cambiar datos; aplicar dos veces se niega; revertir devuelve la huella
// EXACTA de la base; revertir dos veces se niega; reaplicar devuelve la misma huella que la primera aplicación.
// Escenario B (con datos) en UNA transacción que se revierte siempre (arnés de F0, cuentas f0-*@example.test): la RPC responde,
// revertir no toca ninguna fila de las fuentes y retira la RPC, y reaplicar devuelve exactamente la misma respuesta.
// Termina con F7.2 aplicada (laboratorio listo para las mediciones).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f7') fail('el ciclo de F7.2 se ejecuta en el laboratorio genesis-f7 (GENESIS_LAB=genesis-f7).');
const NAME = '20261207010000_genesis_f7_2_commercial_analytics';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIG = text(`supabase/migrations/${NAME}.sql`);
const REV = text(`supabase/rollbacks/${NAME}.revert.sql`);
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
// Huella de las filas de todas las fuentes que lee la analítica (y de las cuentas).
const SOURCES = ['auth.users', 'public.users_master', 'public.coaches_profile', 'public.athletes_profile', 'public.athlete_programs',
  'public.athlete_training_sessions', 'public.athlete_nutrition_plans', 'public.athlete_nutrition_plan_versions',
  'public.coach_athlete_invitations', 'public.audit_logs', 'private.nutrition_survey_answers', 'private.discipline_day_events',
  'private.triage_events', 'private.protocol_reassessment_requests', 'private.discipline_training_schedules'];
const DATA_HASH = `select md5(concat_ws('|', ${SOURCES.map((t) => `(select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') || count(*) from ${t} x)`).join(', ')}))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH)[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is not null")[0][0] === 't';
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);

const SCENARIO_B = `${HARNESS}
create temp table f7b (k text primary key, v text not null) on commit drop;
create function pg_temp.f7b_hash() returns text language sql as $h$ ${DATA_HASH.replace(/^select /, 'select ')} $h$;
do $f7b$
declare ce uuid; sa uuid; a uuid; p uuid; out text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f7b-coach');
  sa := pg_temp.f0_super_admin('f7b-admin');
  a := pg_temp.f0_athlete(ce, 'ELITE', 'f7b-athlete');
  update public.athletes_profile set created_at = now() - interval '40 days' where id = a;
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at,
    status, created_at, updated_at)
  values (a, pg_temp.f0_coach_pid(ce), 'ELITE', 'BOTH', 8, 'WEEK', now() - interval '38 days', now() + interval '18 days', 'ACTIVE',
    now() - interval '38 days', now() - interval '38 days') returning id into p;
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, completed_at, created_at)
  values (p, a, pg_temp.f0_coach_pid(ce), 1, (now() - interval '37 days')::date, 'UTC', '{}'::jsonb, now() - interval '37 days', now() - interval '37 days');
  out := pg_temp.f0_as(ce, 'select public.genesis_commercial_analytics(''FUNNEL'', ''{"range":"90"}'')::text')
    || '#' || pg_temp.f0_as(ce, 'select public.genesis_commercial_analytics(''COHORT'', ''{"range":"ALL"}'')::text')
    || '#' || pg_temp.f0_as(sa, 'select public.genesis_commercial_analytics(''COHORT'', ''{"range":"90"}'')::text');
  perform pg_temp.f0_record('B.1', 'Con datos: la RPC responde a Coach Élite y Super Admin', out not like '%ERR:%', left(out, 300));
  insert into f7b values ('ce', ce::text), ('sa', sa::text), ('out', out), ('data', pg_temp.f7b_hash());
end
$f7b$;
${body(REV)}
do $f7b_reverted$
declare ce uuid := (select v::uuid from f7b where k = 'ce'); out text;
begin
  perform pg_temp.f0_record('B.2', 'Revertir con datos: ninguna fila de las fuentes cambia', pg_temp.f7b_hash() = (select v from f7b where k = 'data'));
  out := pg_temp.f0_as(ce, 'select public.genesis_commercial_analytics(''FUNNEL'', ''{}'')::text');
  perform pg_temp.f0_record('B.3', 'Revertir con datos: la RPC desaparece (42883) para el cliente', out like 'ERR:42883%', out);
end
$f7b_reverted$;
${body(MIG)}
do $f7b_reapplied$
declare ce uuid := (select v::uuid from f7b where k = 'ce'); sa uuid := (select v::uuid from f7b where k = 'sa'); out text;
begin
  out := pg_temp.f0_as(ce, 'select public.genesis_commercial_analytics(''FUNNEL'', ''{"range":"90"}'')::text')
    || '#' || pg_temp.f0_as(ce, 'select public.genesis_commercial_analytics(''COHORT'', ''{"range":"ALL"}'')::text')
    || '#' || pg_temp.f0_as(sa, 'select public.genesis_commercial_analytics(''COHORT'', ''{"range":"90"}'')::text');
  perform pg_temp.f0_record('B.4', 'Reaplicar: misma respuesta exacta que antes de revertir (mismo corte dentro de la transacción)',
    out = (select v from f7b where k = 'out'), left(out, 200));
  perform pg_temp.f0_record('B.5', 'Reaplicar: las fuentes siguen intactas', pg_temp.f7b_hash() = (select v from f7b where k = 'data'));
end
$f7b_reapplied$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F7.2 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (applied()) {
    const r = run(REV);
    if (r.status !== 0) fail(`no se pudo partir de la base: ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base sin F7.2 y huella del catálogo tomada', !applied());

  let r = run(MIG);
  state = fingerprint();
  check('C.2', 'Aplicar F7.2: correcto (aserciones internas), cambia el catálogo y no cambia datos', r.status === 0 && state !== base && data() === dataBase, r.stderr);
  r = run(MIG);
  check('C.3', 'Aplicar otra vez: se niega (GENESIS_F72_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F72_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REV);
  check('C.4', 'Revertir: huella EXACTA de la base y sin cambios de datos', r.status === 0 && fingerprint() === base && data() === dataBase, r.stderr || fingerprint());
  r = run(REV);
  check('C.5', 'Revertir otra vez: se niega (GENESIS_F72_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F72_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);
  r = run(MIG);
  check('C.6', 'Reaplicar: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());

  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  else for (const item of emitted) check(item.id, item.description, item.ok, item.detail);
  check('C.7', 'Tras el escenario B: huella igual a la aplicada, datos sin cambios y sin cuentas f0-* residuales',
    fingerprint() === state && data() === dataBase && residue() === 0);
} finally {
  const failed = results.filter((item) => !item.ok).length;
  mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f7/migration-cycle.json'), `${JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id,
    base, applied: state, results }, null, 2)}\n`);
  console.log(`F7.2 · ciclo de migración: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
  process.exitCode = failed ? 1 : 0;
}

// F5 · Perfil de la cola de «Hoy» con 149 atletas: cuánto cuesta F4 sola y cuánto añaden las tarjetas F5 (lectura de F5.2 y
// lectura desde hechos de F5.2b), con el mismo volumen y en el mismo destino. Una sola transacción que SIEMPRE se revierte
// (las reversiones de F5.2b y F5.2, y en su caso la instalación de F5.2b, se aplican dentro).
//   F5_PROFILE_PHASES=facts,f5,f4 (por defecto, las tres): facts = con F5.2b; f5 = con F5.2 sin hechos; f4 = sin F5.2.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-profile-queue.mjs --target local     (datos de f5-scale.mjs con F5_SCALE_KEEP=1)
//   node scripts/lab/f5-profile-queue.mjs --target staging                         (siembra propia f0-f5prof-*, revertida)
// Mide, con la sesión authenticated real del coach: la cola completa (READ) con F5; como postgres, el cálculo F5 de tarjetas
// (genesis_training_insight_rows en modo CARDS) aislado; y la cola sin F5 tras la reversión de F5.2 dentro de la transacción.
// No deja datos ni cambios de catálogo (se comprueba al final).
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, assertStagingLink, extractResults, fail, psqlLocal, queryLocal, queryStaging, rowsStaging } from './f0-lib.mjs';
import { seed } from './f5-scale-seed.mjs';

const args = process.argv.slice(2);
const target = args[args.indexOf('--target') + 1];
if (!['local', 'staging'].includes(target)) fail('uso: f5-profile-queue.mjs --target local|staging');
if (target === 'local' && F0_LAB.id !== 'genesis-f5') fail('el perfil local usa GENESIS_LAB=genesis-f5.');
const RUNS = Number(process.env.F5_PROFILE_RUNS ?? (target === 'local' ? 10 : 5));
const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const bodyOf = (path) => readFileSync(resolve(REPO, path), 'utf8')
  .split(/\r?\n/).filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const REVERT = bodyOf('supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql');
const FACTS = bodyOf('supabase/migrations/20261205030000_genesis_f5_training_insights_facts.sql');
const FACTS_REVERT = bodyOf('supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql');
const PHASES = (process.env.F5_PROFILE_PHASES ?? 'facts,f5,f4').split(',').map((x) => x.trim());
if (!PHASES.length || PHASES.some((x) => !['facts', 'f5', 'f4'].includes(x))) fail('F5_PROFILE_PHASES admite facts, f5 y f4.');
const ANALYZE = ['1', 'all'].includes(process.env.F5_PROFILE_ANALYZE) ? process.env.F5_PROFILE_ANALYZE : false;
// Solo las tablas de hechos de F5.2b (las que lee la parte F5 de la cola). Analizar las 5 364 sesiones sembradas (jsonb grande)
// tarda ≈ 80 s en revisión y supera el límite de ≈ 100 s de la API de gestión (corrida del 5-dic 04:13 UTC: 524, sin residuos).
// F5_PROFILE_ANALYZE=all añade el resto de tablas que llena la siembra (para medir F4 sola en igualdad de condiciones); de las
// sesiones, solo las columnas que no son jsonb (las que filtran y unen las consultas).
const ANALYZE_TABLES = ['private.training_exercise_facts', 'private.training_exercise_occurrences',
  ...(process.env.F5_PROFILE_ANALYZE === 'all' ? ['public.athlete_training_sessions (id, program_id, athlete_id, coach_id, routine_day, local_date, time_zone, completed_at, created_at)',
    'public.users_master', 'public.athletes_profile', 'public.coaches_profile', 'public.athlete_programs', 'public.daily_logs', 'public.chat_messages',
    'private.discipline_day_contexts', 'private.discipline_day_events', 'private.discipline_training_schedules', 'private.nutrition_proposals'] : [])];
const PREFIX = 'f0-f5prof';
const RESIDUE = `select count(*)::int as n from auth.users where email like '${PREFIX}-%@example.test'`;
const COACH = randomUUID(); const COACH_SID = randomUUID();

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, p50: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1),
  mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) });

if (target === 'staging') assertStagingLink();
const factsInstalled = target === 'staging'
  ? rowsStaging("select to_regclass('private.training_exercise_facts') is not null as v")[0].v === true
  : queryLocal("select to_regclass('private.training_exercise_facts') is not null")[0][0] === 't';
if (ANALYZE && (target !== 'staging' || !factsInstalled)) fail('F5_PROFILE_ANALYZE=1 solo en revisión y con F5.2b instalada (analiza sus tablas de hechos).');

const stagingSetup = `insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '${COACH}', 'authenticated', 'authenticated', '${PREFIX}-coach@example.test', now(),
  '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach perfil F5"}', now(), now());
update public.users_master set account_status = 'ACTIVE' where id = '${COACH}';
update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${COACH}';
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${COACH_SID}', '${COACH}', now(), now(), 'aal1');
insert into private.training_volume_references (coach_id, scope, classification_version, muscle_group, mev, mrv, revision, request_id, author_user_id)
select cp.id, 'COACH_DEFAULT', 'f5-muscle-groups-1', g, 8, 16, 1, gen_random_uuid(), '${COACH}'
from public.coaches_profile cp, unnest(array['CHEST','BACK','SHOULDERS','BICEPS','TRICEPS','FOREARMS','QUADRICEPS','HAMSTRINGS','GLUTES','ADDUCTORS','ABDUCTORS','CALVES','CORE']) g
where cp.user_id = '${COACH}';
${seed(1, 149, COACH, PREFIX)}
${ANALYZE ? `-- F5_PROFILE_ANALYZE=1: estadísticas del planificador con los datos sembrados en ESTA transacción (sin ellas, el planificador
-- usa las del proyecto, de unas pocas filas). Nota: ANALYZE actualiza reltuples/relpages de pg_class en el sitio y eso no se
-- revierte con la transacción; el autovacuum lo corrige al procesar las filas revertidas. Se informa en la evidencia.
analyze ${ANALYZE_TABLES.join(', ')};` : ''}
select set_config('genesis.prof_coach_user', '${COACH}', true), set_config('genesis.prof_sid', '${COACH_SID}', true);`;

const localSetup = `select set_config('genesis.prof_coach_user', (select id::text from auth.users where email = 'f0-f5scale-coach@example.test'), true);
select set_config('genesis.prof_sid', (select s.id::text from auth.sessions s where s.user_id = current_setting('genesis.prof_coach_user')::uuid limit 1), true);
do $g$ begin if current_setting('genesis.prof_sid', true) is null or current_setting('genesis.prof_sid', true) = '' then
  raise exception 'F5_PROFILE_NO_LOCAL_DATA (ejecuta f5-scale.mjs con F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1)'; end if; end $g$;`;

const asCoach = (body) => `select set_config('request.jwt.claims', json_build_object('sub', current_setting('genesis.prof_coach_user'),
  'role', 'authenticated', 'aal', 'aal1', 'session_id', current_setting('genesis.prof_sid'))::text, true);
set local role authenticated;
${body}
reset role;
select set_config('request.jwt.claims', '', true);`;
const queue = (phase) => asCoach(`do $q$ declare t0 timestamptz; r jsonb; begin
  r := public.genesis_coach_triage('READ', '{}');
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
    insert into pq values ('${phase}', 'queue', extract(epoch from clock_timestamp() - t0) * 1000,
      format('ok=%s abiertas=%s', r ->> 'ok', r -> 'totals' ->> 'OPEN')); end loop; end $q$;`);

const cards = (phase) => `do $c$ declare t0 timestamptz; n int; cp uuid; a uuid[]; begin
  select id into cp from public.coaches_profile where user_id = current_setting('genesis.prof_coach_user')::uuid;
  a := array(select ap.id from public.athletes_profile ap where ap.coach_id = cp);
  perform count(*) from private.genesis_training_insight_rows(a, cp, now(), 'CARDS');
  for i in 1..${RUNS} loop t0 := clock_timestamp(); select count(*) into n from private.genesis_training_insight_rows(a, cp, now(), 'CARDS');
    insert into pq values ('${phase}', 'f5_cards_rows', extract(epoch from clock_timestamp() - t0) * 1000, format('filas=%s atletas=%s', n, cardinality(a))); end loop;
end $c$;`;
const phasesSql = [];
if (factsInstalled) {
  if (PHASES.includes('facts')) phasesSql.push(queue('with_facts'), cards('with_facts'));
  if (PHASES.includes('f5') || PHASES.includes('f4')) phasesSql.push(FACTS_REVERT);
  if (PHASES.includes('f5')) phasesSql.push(queue('with_f5'), cards('with_f5'));
} else {
  if (PHASES.includes('f5')) phasesSql.push(queue('with_f5'), cards('with_f5'));
  if (PHASES.includes('facts')) {
    phasesSql.push(FACTS, queue('with_facts'), cards('with_facts'));
    if (PHASES.includes('f4')) phasesSql.push(FACTS_REVERT);
  }
}
if (PHASES.includes('f4')) {
  phasesSql.push(REVERT, `do $g$ begin if to_regprocedure('public.genesis_training_insights(text,jsonb)') is not null then
  raise exception 'F5_PROFILE_REVERT_NOT_IN_EFFECT'; end if; end $g$;`, queue('f4_only'));
}

const sql = `${target === 'staging' ? "set local statement_timeout = '90s';\n" : ''}set local lock_timeout = '5s';
do $g$ begin
  if to_regprocedure('public.genesis_training_insights(text,jsonb)') is null then raise exception 'F5_PROFILE_F52_NOT_INSTALLED'; end if;
end $g$;
create temp table pq (phase text, k text, ms float8, note text);
grant all on pq to authenticated;
${target === 'staging' ? stagingSetup : localSetup}
${phasesSql.join('\n')}
do $emit$
declare v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\\n', '') into v_payload from pq t;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$emit$;
`;

const fingerprint = () => (target === 'staging' ? rowsStaging(`${FP_SQL} as fp`)[0].fp : queryLocal(FP_SQL.replace(/\s+/g, ' '))[0].join('|'));
const before = fingerprint();
if (target === 'staging' && rowsStaging(RESIDUE)[0].n !== 0) fail(`hay cuentas ${PREFIX}-* de una corrida anterior.`);
const started = Date.now();
let raw;
if (target === 'staging') {
  const dir = resolve(REPO, '.lab/f5');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `profile-${process.pid}.sql`);
  writeFileSync(file, sql);
  try { const r = queryStaging({ file }); raw = `${r.stdout}\n${r.stderr}`; } finally { rmSync(file, { force: true }); }
} else {
  const r = psqlLocal(`begin;\n${sql}\nrollback;`, { single: false, tuples: true });
  raw = `${r.stdout}\n${r.stderr}`;
}
const seconds = +((Date.now() - started) / 1000).toFixed(1);
const rows = extractResults(raw);
const after = fingerprint();
const left = target === 'staging' ? rowsStaging(RESIDUE)[0].n : 0;
if (!rows) fail(`sin resultados (${seconds} s): ${redact(raw).split('\n').filter((l) => /ERROR|F5_|GENESIS_|timeout/i.test(l)).join(' ').slice(0, 800)}`);
const pick = (phase, k) => rows.filter((r) => r.phase === phase && r.k === k);
const report = {
  target, at: new Date().toISOString(), runs: RUNS, seconds,
  phases: PHASES, factsInstalled, analyzeAfterSeed: ANALYZE,
  ...Object.fromEntries(['with_facts', 'with_f5', 'f4_only'].filter((phase) => pick(phase, 'queue').length).map((phase) => [phase, {
    queue: stats(pick(phase, 'queue').map((r) => r.ms)), queueNote: [...new Set(pick(phase, 'queue').map((r) => r.note))],
    ...(pick(phase, 'f5_cards_rows').length ? { cards: stats(pick(phase, 'f5_cards_rows').map((r) => r.ms)),
      cardsNote: pick(phase, 'f5_cards_rows')[0].note } : {}),
  }])),
  catalogUnchanged: after === before, residue: left,
};
console.log(JSON.stringify(report, null, 2));
mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
writeFileSync(resolve(REPO, `.lab/f5/profile-${target}-${Date.now()}.json`), JSON.stringify(report, null, 2));
process.exit(report.catalogUnchanged && left === 0 ? 0 : 1);

// F5.7 · Perfil que DETECTA el defecto de rendimiento de «Hoy» (trabajo repetido: replanificar la cobertura en cada llamada), en
// Docker genesis-f5 con la escala conservada (GENESIS_LAB=genesis-f5 F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs).
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-coverage-profile.mjs
// En UNA transacción que se revierte, para cada versión de private.genesis_triage_coverage_days (F4 = SQL; F5.7 = PL/pgSQL),
// alternando el orden (F4, F5.7, F4, F5.7) para no favorecer a ninguna por la caché:
//   directa  = cobertura de los 100 atletas Élite llamada desde la consulta de nivel superior (el plan se reutiliza);
//   tendencia = la misma cobertura llamada por private.genesis_triage_coverage_trend, como hace la cola;
//   cociente = tendencia / directa. Con el defecto (F4) la tendencia cuesta ≈ 2,5 veces la directa (replanificación por llamada).
//   Lectura READ del coach (rol authenticated) con track_functions: tiempo propio de coverage_days por lectura.
// Criterio de la prueba: con F5.7, cociente ≤ 1,5 (con F4 se informa y debe superarlo: si no, la prueba no detectaría nada).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('el perfil de F5.7 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const REPS = Number(process.env.F5_COVERAGE_PROFILE_REPS ?? 5);
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const bodyOf = (path) => text(path).split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = bodyOf('supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql');
const REVERT = bodyOf('supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql');
const F57_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const FN_MD5 = "md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))";
const installed = queryLocal(`select ${FN_MD5}`)[0][0] === F57_MD5 ? 'F57' : 'F4';
const coach = queryLocal("select u.id from public.users_master u where u.email = 'f0-f5scale-coach@example.test'")[0]?.[0];
if (!coach) fail('no hay coach de escala (F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs).');

const MEASURE = (label) => `do $m$
declare t0 timestamptz; n integer; v_sid uuid;
begin
  for k in 1..${REPS + 1} loop
    t0 := clock_timestamp();
    select count(*) into n from f5p_elite e cross join lateral private.genesis_triage_coverage_days(e.id, e.mon - 14, e.mon - 1) c;
    raise notice 'T|${label}|direct|%|%', k, round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
    t0 := clock_timestamp();
    select count(*) into n from f5p_elite e cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_coverage_trend(e.id, e.zone, now())) t;
    raise notice 'T|${label}|trend|%|%', k, round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  end loop;
  select s.id into v_sid from auth.sessions s where s.user_id = '${coach}' order by s.created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', '${coach}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sid)::text, true);
  -- Instantánea antes de las lecturas: el desglose por lectura READ es la diferencia hasta el final de la fase.
  insert into f5p_fn select '${label}:pre', f.funcname, f.calls, f.self_time, f.total_time from pg_stat_xact_user_functions f
  where f.funcname in ('genesis_triage_coverage_days', 'genesis_triage_coverage_trend', 'genesis_coach_triage', 'genesis_training_insight_rows', 'genesis_triage_cards');
  for k in 1..${REPS + 1} loop
    execute 'set local role authenticated';
    t0 := clock_timestamp();
    perform public.genesis_coach_triage('READ', '{}'::jsonb);
    raise notice 'T|${label}|read|%|%', k, round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $m$;
insert into f5p_fn select '${label}', f.funcname, f.calls, f.self_time, f.total_time from pg_stat_xact_user_functions f
where f.funcname in ('genesis_triage_coverage_days', 'genesis_triage_coverage_trend', 'genesis_coach_triage', 'genesis_training_insight_rows', 'genesis_triage_cards');`;

// Las tablas temporales de la migración y de la reversión (on commit drop) se retiran tras cada cambio para poder repetirlo.
const TO = (target) => (target === 'F57'
  ? `${MIGRATION}\ndrop table f5_coverage_data_before, f5_coverage_acl_before, f5_coverage_outputs_before, f5_coverage_outputs_after;`
  : `${REVERT}\ndrop table f5_coverage_revert_data_before, f5_coverage_revert_acl_before, f5_coverage_revert_outputs_before, f5_coverage_revert_outputs_after;`);
const order = installed === 'F4' ? ['F4', 'F57', 'F4', 'F57'] : ['F57', 'F4', 'F57', 'F4'];
let state = installed;
const steps = order.map((s, i) => {
  const sw = s === state ? '' : TO(s);
  state = s;
  return `${sw}\n${MEASURE(`${s}#${i + 1}`)}`;
}).join('\n');

const sql = `begin;
set local track_functions = 'all';
create temp table f5p_elite as
select ap.id, z.zone, (now() at time zone z.zone)::date - (extract(isodow from (now() at time zone z.zone)::date)::integer - 1) as mon
from public.athletes_profile ap join public.users_master u on u.id = ap.user_id
join private.genesis_triage_zones(array(select a2.id from public.athletes_profile a2 join public.users_master u2 on u2.id = a2.user_id
  where u2.email like 'f0-f5scale-%')) z on z.athlete_id = ap.id
where u.email like 'f0-f5scale-%' and upper(ap.b2c_plan) = 'ELITE';
create temp table f5p_fn (label text, fn text, calls bigint, self_ms double precision, total_ms double precision);
${steps}
select 'FN', label, fn, calls, round(self_ms::numeric, 1), round(total_ms::numeric, 1) from f5p_fn order by label, fn;
select 'ELITE', count(*) from f5p_elite;
rollback;`;

console.log(`F5.7 · perfil de la cobertura en Docker ${F0_LAB.id} (instalada: ${installed}; orden ${order.join(' → ')}; ${REPS} medidas tras 1 de calentamiento)`);
const r = psqlLocal(sql, { single: false, tuples: true });
if (r.status !== 0) fail(`el perfil no terminó: ${r.stderr.split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);
const T = r.stderr.split('\n').filter((l) => l.includes('T|')).map((l) => l.slice(l.indexOf('T|')).split('|'))
  .map(([, label, what, k, ms]) => ({ label, version: label.split('#')[0], what, k: Number(k), ms: Number(ms) }));
const fnRows = r.stdout.split('\n').filter((l) => l.startsWith('FN|')).map((l) => l.split('|'));
const elite = Number(r.stdout.split('\n').find((l) => l.startsWith('ELITE|'))?.split('|')[1]);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const warm = (version, what) => T.filter((t) => t.version === version && t.what === what && t.k > 1).map((t) => t.ms);
const summary = {};
for (const v of ['F4', 'F57']) {
  const direct = warm(v, 'direct'); const trend = warm(v, 'trend'); const read = warm(v, 'read');
  // track_functions acumula en la transacción: la diferencia entre la fila de una fase y la anterior da la de la fase.
  summary[v] = { directMs: +mean(direct).toFixed(1), trendMs: +mean(trend).toFixed(1), ratio: +(mean(trend) / mean(direct)).toFixed(2),
    readMs: +mean(read).toFixed(1), samples: { direct, trend, read } };
}
// Tiempo propio de coverage_days por llamada a la tendencia y por lectura, por fase (diferencias acumuladas).
const perPhase = [];
let prev = {};
for (const label of order.map((s, i) => `${s}#${i + 1}`)) {
  const rows = Object.fromEntries(fnRows.filter((x) => x[1] === label).map((x) => [x[2], { calls: Number(x[3]), self: Number(x[4]), total: Number(x[5]) }]));
  const d = (fn, k) => (rows[fn]?.[k] ?? 0) - (prev[fn]?.[k] ?? 0);
  perPhase.push({ label, coverageDaysCalls: d('genesis_triage_coverage_days', 'calls'), coverageDaysSelfMs: +d('genesis_triage_coverage_days', 'self').toFixed(1),
    reads: d('genesis_coach_triage', 'calls'), readTotalMs: +d('genesis_coach_triage', 'total').toFixed(1) });
  prev = rows;
}
for (const p of perPhase) p.coverageDaysSelfMsPerCall = p.coverageDaysCalls ? +(p.coverageDaysSelfMs / p.coverageDaysCalls).toFixed(3) : null;
// Desglose por lectura READ (solo las lecturas de cada fase: final − instantánea previa, dividido por el número de lecturas).
const readBreakdown = {};
for (const label of order.map((s, i) => `${s}#${i + 1}`)) {
  const at = (l) => Object.fromEntries(fnRows.filter((x) => x[1] === l).map((x) => [x[2], { calls: Number(x[3]), self: Number(x[4]), total: Number(x[5]) }]));
  const post = at(label); const pre = at(`${label}:pre`);
  const reads = (post.genesis_coach_triage?.calls ?? 0) - (pre.genesis_coach_triage?.calls ?? 0);
  readBreakdown[label] = { reads, perRead: Object.fromEntries(Object.keys(post).map((fn) => [fn, {
    calls: +(((post[fn].calls - (pre[fn]?.calls ?? 0)) / reads)).toFixed(1),
    selfMs: +(((post[fn].self - (pre[fn]?.self ?? 0)) / reads)).toFixed(1),
    totalMs: +(((post[fn].total - (pre[fn]?.total ?? 0)) / reads)).toFixed(1) }])) };
}
const ok = summary.F57.ratio <= 1.5 && summary.F4.ratio > 1.5;
const report = { at: new Date().toISOString(), lab: F0_LAB.id, eliteAthletes: elite, reps: REPS, order, installedAtStart: installed,
  criterion: 'F5.7: tendencia/directa ≤ 1,5 (sin replanificación por llamada); F4 debe superarlo (la prueba detecta el defecto)',
  summary, perPhase, readBreakdown, ok };
console.log(`  ${summary.F57.ratio <= 1.5 ? '✓' : '✗'} F5.7: tendencia ${summary.F57.trendMs} ms / directa ${summary.F57.directMs} ms = ${summary.F57.ratio} (≤ 1,5)`);
console.log(`  ${summary.F4.ratio > 1.5 ? '✓' : '✗'} F4 (defecto): tendencia ${summary.F4.trendMs} ms / directa ${summary.F4.directMs} ms = ${summary.F4.ratio} (> 1,5: la prueba lo detecta)`);
console.log(`    lectura READ del coach (${elite} Élite de 149): F4 ${summary.F4.readMs} ms · F5.7 ${summary.F57.readMs} ms`);
for (const p of perPhase) console.log(`    ${p.label}: coverage_days ${p.coverageDaysCalls} llamadas, propio ${p.coverageDaysSelfMs} ms (${p.coverageDaysSelfMsPerCall} ms/llamada)`);
for (const [label, b] of Object.entries(readBreakdown)) {
  const f = (fn) => b.perRead[fn] ? `${b.perRead[fn].calls} llamadas · propio ${b.perRead[fn].selfMs} · total ${b.perRead[fn].totalMs} ms` : '—';
  console.log(`    por lectura READ ${label} (${b.reads}): coach_triage ${f('genesis_coach_triage')} | coverage_days ${f('genesis_triage_coverage_days')} | coverage_trend ${f('genesis_triage_coverage_trend')} | insight_rows ${f('genesis_training_insight_rows')}`);
}
mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.7-coverage-profile.json'), `${JSON.stringify(report, null, 2)}\n`);
process.exit(ok ? 0 : 1);

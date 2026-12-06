// F5 · Aceptación de rendimiento ACOTADA en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz), con F5.1 y F5.2 instaladas (y,
// en su caso, F5.2b). Nunca producción.
//   F5_STAGING_SIZE=105|149 node scripts/lab/f5-staging-scale.mjs              (una medida por llamada; solo servidor)
//   F5_STAGING_SIZE=149 F5_STAGING_MODE=pages node scripts/lab/f5-staging-scale.mjs   (recorrido completo de la cola, aparte)
//   node tools/review/with-review-keys.mjs scripts/lab/f5-staging-scale.mjs      (además, viaje de red HTTP de referencia)
//   F5_STAGING_SIZE=149 F5_STAGING_MODE=ab F5_STAGING_AB_ORDER=f4-first|f57-first node scripts/lab/f5-staging-scale.mjs
//     (F5.7: misma siembra y mismas estadísticas; la cola con la cobertura de F4 y con la de F5.7 en la MISMA transacción,
//      aplicando la migración o su reversión dentro de ella; el orden se alterna entre corridas)
// Cada llamada a la API de gestión tiene un límite de ≈ 100 s (Cloudflare 524): por eso cada tamaño y el recorrido de la cola
// van en llamadas separadas, secuenciales, nunca en paralelo.
// Como scripts/lab/d13-staging-scale.mjs: todo ocurre en UNA transacción que siempre se revierte. Siembra el mismo volumen
// que scripts/lab/f5-scale.mjs (coach Élite; 105 o 149 atletas activos con el historial de F4 y Trainer Pro detallado:
// 9 semanas × 4 sesiones × 6 ejercicios × 4 series, sustituciones con catálogo, omisiones por dolor, atletas en libras,
// 13 referencias generales y 20 de atleta) con cuentas f0-f5stscale-*@example.test y mide, con la sesión authenticated real
// del coach (como PostgREST), la cola de «Hoy» (genesis_coach_triage READ, con tarjetas F5) y la lectura F5 de un atleta
// (genesis_training_insights READ). Criterio del lote: media < 1 s y ninguna muestra > 2 s. Los resultados salen en una
// excepción intencional: no queda ningún dato. Al final comprueba que no hay residuos y que el catálogo no cambió (f52 o f53).
// Límites (se informan): sin frío (la base alojada no se reinicia), sin concurrencia (una transacción = una conexión) y el
// tiempo es de servidor; el viaje de red se mide aparte con una petición mínima y se suma como referencia.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, extractResults, fail, queryStaging, rowsStaging } from './f0-lib.mjs';
import { seed as seedRange } from './f5-scale-seed.mjs';

const seed = (from, to) => seedRange(from, to, COACH, 'f0-f5stscale');

const RUNS = Number(process.env.F5_STAGING_SCALE_RUNS ?? 10);
const WARMUP = 2;
const REF = 'tmavvpogmyhecocmhrtz';
const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const STATES = {
  // f54 = con F5.7 (cobertura en PL/pgSQL), medida en Docker genesis-f5 (docs/audits/f5-trainerpro/lab/f5.7-migration-cycle.json).
  f54: '221|82|44|56|3ef67ee0aaeda80fcdc506d28592e88a|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2',
  f52: '218|82|42|54|0f2299f6905a2673a79157f458962358|e0995e2c01eea2db2a1e02e48b615382|7ee882dd1d8b7fd7211c4782fda69dda|7f9fb3ee301cab6d042932913af64371|12c4640679048aaaa6052758887de88c|031c5707dec59e87da6fcbfbb5fa9716',
  f53: '221|82|44|56|a9c97a008f38f3948bcfacb28dead094|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2',
};
const SIZE = Number(process.env.F5_STAGING_SIZE ?? 0);
const MODE = process.env.F5_STAGING_MODE ?? 'measure';
if (![105, 149].includes(SIZE) || !['measure', 'pages', 'ab'].includes(MODE)) {
  fail('uso: F5_STAGING_SIZE=105|149 [F5_STAGING_MODE=measure|pages|ab] node scripts/lab/f5-staging-scale.mjs');
}
const AB_ORDER = process.env.F5_STAGING_AB_ORDER ?? 'f4-first';
if (MODE === 'ab' && !['f4-first', 'f57-first'].includes(AB_ORDER)) fail('F5_STAGING_AB_ORDER admite f4-first o f57-first.');
const bodyOf = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n')
  .split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const F57_MIGRATION = bodyOf('supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql');
const F57_REVERT = bodyOf('supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql');
// F5_STAGING_ANALYZE=all (solo con F5.2b, estado f53): ANALYZE tras la siembra de todas las tablas que llena (mismo criterio que
// F5_PROFILE_ANALYZE=all en f5-profile-queue.mjs). Sin él, el planificador usa las estadísticas del proyecto (2 sesiones, 8 hechos).
const ANALYZE = process.env.F5_STAGING_ANALYZE === 'all';
const ANALYZE_TABLES = ['private.training_exercise_facts', 'private.training_exercise_occurrences',
  'public.athlete_training_sessions (id, program_id, athlete_id, coach_id, routine_day, local_date, time_zone, completed_at, created_at)',
  'public.users_master', 'public.athletes_profile', 'public.coaches_profile', 'public.athlete_programs', 'public.daily_logs', 'public.chat_messages',
  'private.discipline_day_contexts', 'private.discipline_day_events', 'private.discipline_training_schedules', 'private.nutrition_proposals'];
const RESIDUE = "select count(*)::int as n from auth.users where email like 'f0-f5stscale-%@example.test'";
const COACH = randomUUID(); const COACH_SID = randomUUID();
const claims = JSON.stringify({ sub: COACH, role: 'authenticated', aal: 'aal1', session_id: COACH_SID });

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(7)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, p50: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1),
  mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) });
const fmt = (s) => `p50 ${s.p50.toFixed(0)} · p95 ${s.p95.toFixed(0)} · máx ${s.max.toFixed(0)} · media ${s.mean.toFixed(0)} ms (n=${s.n})`;


// Volumen y medida de un tamaño con la sesión authenticated real del coach.
const measure = (size) => `
insert into f5st_t (size, k, ms, ok, note) select ${size}, 'volume', 0, true, format('%s atletas activos; %s sesiones (%s con auditoría F5), %s series, %s eventos F3, %s mensajes, %s referencias',
  private.genesis_coach_active_athlete_count((select id from public.coaches_profile where user_id = '${COACH}'), null),
  (select count(*) from public.athlete_training_sessions where coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from public.athlete_training_sessions where coach_id = (select id from public.coaches_profile where user_id = '${COACH}') and performance_data ? 'contract_revision'),
  (select sum(jsonb_array_length(e -> 'sets')) from public.athlete_training_sessions s, jsonb_array_elements(s.performance_data -> 'exercises') e
    where s.coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from private.discipline_day_events e join public.athletes_profile ap on ap.id = e.athlete_id where ap.coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from public.chat_messages where sender_id = '${COACH}' or recipient_id = '${COACH}'),
  (select count(*) from private.training_volume_references where coach_id = (select id from public.coaches_profile where user_id = '${COACH}')));
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
do $t$ declare t0 timestamptz; r jsonb; heavy uuid; cur jsonb; pages int := 0; n_trend int := 0; n_volume int := 0; n_pain int := 0; total int; begin
  select ap.id into heavy from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id
    where cp.user_id = '${COACH}' order by ap.full_name limit 1;
${MODE === 'ab' ? `  t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
  insert into f5st_t values (${size}, 'triage_first_' || current_setting('genesis.f5st_phase'), extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, octet_length(r::text)::text);
  for i in 1..${WARMUP} loop r := public.genesis_coach_triage('READ', '{}'); end loop;
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
    insert into f5st_t values (${size}, 'triage_' || current_setting('genesis.f5st_phase'), extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, md5(r::text)); end loop;` : MODE === 'measure' ? `  t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
  insert into f5st_t values (${size}, 'triage_first', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, octet_length(r::text)::text);
  for i in 1..${WARMUP} loop r := public.genesis_coach_triage('READ', '{}'); end loop;
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
    insert into f5st_t values (${size}, 'triage', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, null); end loop;
  t0 := clock_timestamp(); r := public.genesis_training_insights('READ', jsonb_build_object('athlete_id', heavy));
  insert into f5st_t values (${size}, 'insights_first', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, octet_length(r::text)::text);
  for i in 1..${WARMUP} loop r := public.genesis_training_insights('READ', jsonb_build_object('athlete_id', heavy)); end loop;
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_training_insights('READ', jsonb_build_object('athlete_id', heavy));
    insert into f5st_t values (${size}, 'insights', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, null); end loop;` : `
  -- Recorrido completo de la cola: tarjetas F5 abiertas por categoría (cada página medida).
  loop
    t0 := clock_timestamp();
    r := public.genesis_coach_triage('READ', case when cur is null then '{}'::jsonb else jsonb_build_object('cursor', cur) end);
    insert into f5st_t values (${size}, 'page', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, octet_length(r::text)::text);
    pages := pages + 1;
    if pages = 1 then total := (r -> 'totals' ->> 'OPEN')::int; end if;
    select n_trend + count(*) filter (where c ->> 'category' = 'PERFORMANCE_TREND'), n_volume + count(*) filter (where c ->> 'category' = 'VOLUME_REFERENCE'),
      n_pain + count(*) filter (where c ->> 'category' = 'PAIN_SIGNAL') into n_trend, n_volume, n_pain from jsonb_array_elements(r -> 'cards') c;
    cur := r -> 'next_cursor';
    exit when cur is null or jsonb_typeof(cur) = 'null' or pages >= 60;
  end loop;
  insert into f5st_t values (${size}, 'cards', 0, true, format('abiertas %s; F5: tendencia %s, volumen %s, dolor %s; %s páginas', total, n_trend, n_volume, n_pain, pages));`}
end $t$;
reset role;
select set_config('request.jwt.claims', '', true);`;

// Fases A/B: el estado de partida lo fija el catálogo instalado (f53 = cobertura de F4; f54 = F5.7).
let INSTALLED = null;
const abPhases = () => {
  const first = AB_ORDER === 'f4-first' ? 'f4' : 'f57';
  const second = first === 'f4' ? 'f57' : 'f4';
  const to = (target) => `${target === 'f57' ? F57_MIGRATION : F57_REVERT}
set local statement_timeout = '95s';
insert into f5st_t select ${SIZE}, 'switched_' || '${target}', extract(epoch from clock_timestamp()) * 1000, true, null;`;
  const installed = INSTALLED === 'f54' ? 'f57' : 'f4';
  return `${first === installed ? '' : to(first)}
select set_config('genesis.f5st_phase', '${first}', true);
${measure(SIZE)}
${to(second)}
select set_config('genesis.f5st_phase', '${second}', true);
${measure(SIZE)}`;
};

const sql = () => `set local statement_timeout = '95s';
set local lock_timeout = '5s';
do $g$ begin
  if to_regprocedure('public.genesis_training_insights(text,jsonb)') is null then raise exception 'F5_STAGING_SCALE_NOT_INSTALLED'; end if;
  if exists (select 1 from auth.users where email like 'f0-f5stscale-%@example.test') then raise exception 'F5_STAGING_SCALE_RESIDUE_BEFORE'; end if;
end $g$;
create temp table f5st_t (size int, k text, ms float8, ok boolean, note text);
grant all on f5st_t to authenticated;
insert into f5st_t select 0, 'start', extract(epoch from clock_timestamp()) * 1000, true, null;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '${COACH}', 'authenticated', 'authenticated', 'f0-f5stscale-coach@example.test', now(),
  '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach escala F5 revision"}', now(), now());
update public.users_master set account_status = 'ACTIVE' where id = '${COACH}';
update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${COACH}';
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${COACH_SID}', '${COACH}', now(), now(), 'aal1');
insert into private.training_volume_references (coach_id, scope, classification_version, muscle_group, mev, mrv, revision, request_id, author_user_id)
select cp.id, 'COACH_DEFAULT', 'f5-muscle-groups-1', g, 8, 16, 1, gen_random_uuid(), '${COACH}'
from public.coaches_profile cp, unnest(array['CHEST','BACK','SHOULDERS','BICEPS','TRICEPS','FOREARMS','QUADRICEPS','HAMSTRINGS','GLUTES','ADDUCTORS','ABDUCTORS','CALVES','CORE']) g
where cp.user_id = '${COACH}';
${seed(1, SIZE)}
insert into f5st_t select ${SIZE}, 'seeded', extract(epoch from clock_timestamp()) * 1000, true, null;
${ANALYZE ? `-- F5_STAGING_ANALYZE=all: estadísticas del planificador para los datos sembrados en esta transacción (como las tendría el
-- autoanalyze con datos reales). De las sesiones, solo columnas no jsonb (analizar el jsonb tarda ≈ 80 s aquí).
analyze ${ANALYZE_TABLES.join(', ')};
insert into f5st_t select ${SIZE}, 'analyzed', extract(epoch from clock_timestamp()) * 1000, true, null;` : ''}
${MODE === 'ab' ? abPhases() : measure(SIZE)}
do $emit$
declare v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\\n', '') into v_payload from f5st_t t;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$emit$;
`;

// Viaje de red de referencia: petición mínima a PostgREST de la revisión (raíz de la API con la clave pública), sin sesión.
async function networkProbe() {
  const key = process.env.GENESIS_REVIEW_PUBLIC_KEY;
  if (!key) return null;
  const url = `https://${REF}.supabase.co/rest/v1/rpc/genesis_training_insights`;
  const once = async () => {
    const t0 = performance.now();
    const res = await fetch(url, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{"p_action":"READ","p_payload":{}}' });
    await res.text();
    return { ms: performance.now() - t0, status: res.status };
  };
  for (let i = 0; i < WARMUP; i += 1) await once();
  const xs = [];
  for (let i = 0; i < RUNS; i += 1) xs.push(await once());
  return { ...stats(xs.map((x) => x.ms)), statuses: [...new Set(xs.map((x) => x.status))] };
}

assertStagingLink();
const report = { at: new Date().toISOString(), runs: RUNS, warmup: WARMUP, size: SIZE, mode: MODE, target: `${REF} (genesis-f5-review)` };
const stateOf = (fp) => Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? null;
let exit = 1;
let fpBefore = null;
try {
  console.log(`F5 · aceptación acotada en revisión (${SIZE} atletas, ${MODE === 'measure' ? `${RUNS} medidas tras ${WARMUP} de calentamiento`
    : MODE === 'ab' ? `F4 frente a F5.7 (${AB_ORDER}), ${RUNS} medidas tras ${WARMUP} de calentamiento por fase` : 'recorrido completo de la cola'}; una transacción que se revierte)`);
  fpBefore = rowsStaging(`${FP_SQL} as fp`)[0].fp;
  report.state = stateOf(fpBefore);
  if (!report.state) fail('el catálogo de revisión no está en un estado probado (f52 = F5.1 + F5.2, f53 = además F5.2b, f54 = además F5.7).');
  report.analyzeAfterSeed = ANALYZE;
  if (ANALYZE && !['f53', 'f54'].includes(report.state)) fail('F5_STAGING_ANALYZE=all exige F5.2b (estado f53 o f54).');
  if (MODE === 'ab' && !['f53', 'f54'].includes(report.state)) fail('F5_STAGING_MODE=ab exige el estado f53 (antes de F5.7) o f54 (con F5.7).');
  INSTALLED = report.state;
  report.abOrder = MODE === 'ab' ? AB_ORDER : undefined;
  console.log(`  · catálogo en el estado ${report.state}`);
  if (rowsStaging(RESIDUE)[0].n !== 0) fail('hay cuentas f0-f5stscale-* de una corrida anterior.');
  report.network = await networkProbe();
  if (report.network) console.log(`  · viaje de red de referencia (petición mínima, ${report.network.statuses.join('/')}): ${fmt(report.network)}`);
  const dir = resolve(REPO, '.lab/f5');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `staging-scale-${process.pid}.sql`);
  writeFileSync(file, sql());
  const started = Date.now();
  let raw;
  try { const r = queryStaging({ file }); raw = `${r.stdout}\n${r.stderr}`; } finally { rmSync(file, { force: true }); }
  report.seconds = +((Date.now() - started) / 1000).toFixed(1);
  const rows = extractResults(raw);
  if (!rows) throw new Error(redact(raw).split('\n').filter((l) => /ERROR|F5_|GENESIS_|timeout/i.test(l)).join(' ').slice(0, 800) || 'sin resultados');
  const start = rows.find((r) => r.k === 'start').ms;
  console.log(`  · transacción de ${report.seconds} s (cliente)`);
  report.sizes = {};
  if (MODE === 'ab') {
    const size = SIZE;
    const pick = (k) => rows.filter((r) => r.size === size && r.k === k);
    const phase = (p) => ({
      first: { ms: +pick(`triage_first_${p}`)[0].ms.toFixed(1), ok: pick(`triage_first_${p}`)[0].ok, bytes: Number(pick(`triage_first_${p}`)[0].note) },
      triage: stats(pick(`triage_${p}`).map((r) => r.ms)), samples: pick(`triage_${p}`).map((r) => +r.ms.toFixed(1)),
      errors: pick(`triage_${p}`).filter((r) => !r.ok).length + (pick(`triage_first_${p}`)[0].ok ? 0 : 1),
      outputs: [...new Set(pick(`triage_${p}`).map((r) => r.note))],
    });
    const s = {
      seededAfterSeconds: +((pick('seeded')[0].ms - start) / 1000).toFixed(1),
      ...(ANALYZE ? { analyzeSeconds: +((pick('analyzed')[0].ms - pick('seeded')[0].ms) / 1000).toFixed(1) } : {}),
      volume: pick('volume')[0]?.note, order: AB_ORDER, f4: phase('f4'), f57: phase('f57'),
    };
    s.sameOutput = s.f4.outputs.length === 1 && s.f57.outputs.length === 1 && s.f4.outputs[0] === s.f57.outputs[0];
    report.sizes[size] = s;
    console.log(`  ${size} atletas · ${s.volume}`);
    console.log(`    cola con cobertura F4 (servidor): primera ${s.f4.first.ms.toFixed(0)} ms · ${fmt(s.f4.triage)} · errores ${s.f4.errors}`);
    console.log(`    cola con F5.7 (servidor):         primera ${s.f57.first.ms.toFixed(0)} ms · ${fmt(s.f57.triage)} · errores ${s.f57.errors}`);
    check(`R.${size}ab`, 'F4 frente a F5.7 en la misma transacción: salida de la cola idéntica (md5) y sin errores',
      s.sameOutput && s.f4.errors === 0 && s.f57.errors === 0, `${s.f4.outputs.length}/${s.f57.outputs.length} salidas distintas por fase`);
  }
  if (MODE === 'pages') {
    const size = SIZE;
    const pick = (k) => rows.filter((r) => r.size === size && r.k === k);
    const pages = pick('page');
    const s = {
      seededAfterSeconds: +((pick('seeded')[0].ms - start) / 1000).toFixed(1), volume: pick('volume')[0]?.note,
      pages: stats(pages.map((r) => r.ms)), pageErrors: pages.filter((r) => !r.ok).length,
      firstPageBytes: Number(pages[0]?.note ?? 0), cards: pick('cards')[0]?.note,
    };
    report.sizes[size] = s;
    console.log(`  ${size} atletas · ${s.volume}`);
    console.log(`    páginas de la cola (servidor): ${fmt(s.pages)} · errores ${s.pageErrors} · 1.ª página ${s.firstPageBytes} B`);
    console.log(`    ${s.cards}`);
    check(`R.${size}p`, 'Recorrido completo de la cola: tarjetas F5 de las tres categorías, sin errores y 1.ª página ≤ 32 KiB',
      /tendencia [1-9]\d*, volumen [1-9]\d*, dolor [1-9]\d*/.test(s.cards ?? '') && s.pageErrors === 0 && s.firstPageBytes <= 32768,
      `${s.cards} · ${s.firstPageBytes} B`);
  }
  for (const size of MODE === 'measure' ? [SIZE] : []) {
    const pick = (k) => rows.filter((r) => r.size === size && r.k === k);
    const s = {
      seededAfterSeconds: +((pick('seeded')[0].ms - start) / 1000).toFixed(1),
      ...(ANALYZE ? { analyzeSeconds: +((pick('analyzed')[0].ms - pick('seeded')[0].ms) / 1000).toFixed(1) } : {}),
      volume: pick('volume')[0]?.note,
      triageFirst: { ms: +pick('triage_first')[0].ms.toFixed(1), ok: pick('triage_first')[0].ok, bytes: Number(pick('triage_first')[0].note) },
      triage: stats(pick('triage').map((r) => r.ms)), triageErrors: pick('triage').filter((r) => !r.ok).length,
      insightsFirst: { ms: +pick('insights_first')[0].ms.toFixed(1), ok: pick('insights_first')[0].ok, bytes: Number(pick('insights_first')[0].note) },
      insights: stats(pick('insights').map((r) => r.ms)), insightsErrors: pick('insights').filter((r) => !r.ok).length,
    };
    report.sizes[size] = s;
    console.log(`  ${size} atletas · ${s.volume}`);
    console.log(`    cola «Hoy» (servidor): primera ${s.triageFirst.ms.toFixed(0)} ms (${s.triageFirst.bytes} B) · ${fmt(s.triage)} · errores ${s.triageErrors}`);
    console.log(`    lectura F5 de un atleta (servidor): primera ${s.insightsFirst.ms.toFixed(0)} ms · ${fmt(s.insights)} · errores ${s.insightsErrors}`);
    const net = report.network?.p95 ?? 0;
    check(`R.${size}a`, `Volumen: ${size} atletas activos (conteo canónico de F0)`, new RegExp(`^${size} atletas activos`).test(s.volume ?? ''), s.volume);
    check(`R.${size}b`, `Cola «Hoy»: media < 1 s y ninguna muestra > 2 s${net ? ' (servidor + p95 del viaje de red)' : ' (servidor)'}; sin errores`,
      s.triage.mean + net < 1000 && s.triage.max + net < 2000 && s.triageFirst.ms + net < 2000 && s.triageErrors === 0 && s.triageFirst.ok,
      `media ${s.triage.mean} + ${net.toFixed(0)} ms · máx ${Math.max(s.triage.max, s.triageFirst.ms).toFixed(0)} + ${net.toFixed(0)} ms`);
    check(`R.${size}c`, `Lectura F5 de un atleta: media < 1 s y ninguna muestra > 2 s; sin errores`,
      s.insights.mean + net < 1000 && s.insights.max + net < 2000 && s.insightsFirst.ms + net < 2000 && s.insightsErrors === 0 && s.insightsFirst.ok,
      `media ${s.insights.mean} + ${net.toFixed(0)} ms`);
  }
  exit = 0;
} catch (error) {
  check('R.X', 'ejecución de la medida', false, error.message.slice(0, 800));
} finally {
  const left = rowsStaging(RESIDUE)[0].n;
  const fp = rowsStaging(`${FP_SQL} as fp`)[0].fp;
  check('R.Z', 'Sin residuos (0 cuentas f0-f5stscale-*) y catálogo de revisión sin cambios', left === 0 && fp === fpBefore,
    `${left} · ${stateOf(fp) ?? fp}`);
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/f5/staging-scale-${report.state ?? 'x'}-${SIZE}-${MODE}${ANALYZE ? '-analyze' : ''}.json`), JSON.stringify(report, null, 2));
  const ok = results.filter((r) => r.ok).length;
  console.log(`F5 · aceptación acotada en revisión: ${ok}/${results.length} correctas`);
  process.exit(exit === 0 && ok === results.length ? 0 : 1);
}

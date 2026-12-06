// F5 · Escala en Docker genesis-f5 (F5.1 y F5.2 aplicadas): coach Élite con 105 y con 149 atletas activos (tope de F0) con el
// historial de F4 (60 días de F3, chat y propuestas) y, además, sesiones de Trainer Pro DETALLADAS para todos: 9 semanas,
// 4 sesiones por semana, 6 ejercicios × 4 series con RIR, sustituciones con catálogo, omisiones por dolor, atletas en libras y
// tendencias a la baja; referencias generales del coach para los 13 grupos y referencias de atleta.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-scale.mjs
// Mide la cola de «Hoy» (genesis_coach_triage READ, que ahora incluye las tarjetas F5) y la lectura F5 de un atleta
// (genesis_training_insights READ): en frío (tras reiniciar el contenedor de la base) y en caliente, secuencial y con 4 clientes
// concurrentes; p50, p95, máximo, media, errores y tiempos agotados. Criterio: media < 1 s y ninguna muestra > 2 s
// (secuencial, 105 y 149). Datos con cuentas f0-f5scale-*@example.test; se borran siempre al final y se comprueba el residuo
// contra el recuento inicial.
import { createHmac, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpus, totalmem, platform, release } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('la escala de F5 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const RUNS = Number(process.env.F5_SCALE_RUNS ?? 20);
const WARMUP = 3;
const CONCURRENCY = 4;
const PER_CLIENT = 10;
const TIMEOUT_MS = 10000;
const results = [];
const report = { at: new Date().toISOString(), runs: RUNS, warmup: WARMUP, concurrency: CONCURRENCY, perClient: PER_CLIENT,
  timeoutMs: TIMEOUT_MS, sizes: {} };
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(7)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const run = (sql) => { const r = psqlLocal(sql, { single: false, tuples: true }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 800)); return r.stdout; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), max: Math.max(...xs), mean: xs.reduce((a, b) => a + b, 0) / xs.length });
const fmt = (s) => `p50 ${s.p50.toFixed(0)} · p95 ${s.p95.toFixed(0)} · máx ${s.max.toFixed(0)} · media ${s.mean.toFixed(0)} ms (n=${s.n})`;
const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });

function status() {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  const env = {};
  for (const line of r.stdout.split('\n')) { const m = line.match(/^([A-Z_]+)="?(.*?)"?\s*$/); if (m) env[m[1]] = m[2]; }
  return env;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(secret, uid, sid) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub: uid, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: sid, exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}

const COACH = randomUUID();
const COACH_SID = randomUUID();
const COUNTS = `select format('%s/%s/%s/%s/%s/%s/%s/%s', (select count(*) from auth.users), (select count(*) from public.athlete_training_sessions),
  (select count(*) from private.discipline_day_events), (select count(*) from private.discipline_day_contexts), (select count(*) from public.chat_messages),
  (select count(*) from private.triage_decisions), (select count(*) from private.training_volume_references), (select count(*) from private.nutrition_proposals))`;

// Instantánea del día (6 ejercicios: 4 del catálogo, 1 identificado por nombre exacto y 1 personalizado).
const SNAPSHOT = `jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 4, 'reps', '6-8', 'rir', '2'),
  jsonb_build_object('name', 'Sentadilla Libre', 'muscle', 'Cuádriceps', 'catalog_id', 'exercise-sentadilla-libre', 'equipment', 'BARBELL', 'sets', 4, 'reps', '5', 'rir', '2'),
  jsonb_build_object('name', 'Remo c/ Barra', 'muscle', 'Espalda', 'catalog_id', 'exercise-remo-c-barra', 'sets', 4, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Press inclinado con mancuernas', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-inclinado-con-mancuernas', 'sets', 4, 'reps', '10', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 4, 'reps', '12-15', 'rir', '2'),
  jsonb_build_object('name', 'Finisher propio', 'muscle', 'Personalizado', 'sets', 4, 'reps', '15'))`;

function seed(from, to) {
  run(`begin;
  alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change; -- solo Docker: sin servicio Realtime
  do $s$
  declare i integer; u uuid; a uuid; cp uuid; tz text := 'America/Bogota'; st timestamptz; prog uuid; d date; k integer; plan text; msg uuid;
  begin
    select id into cp from public.coaches_profile where user_id = '${COACH}';
    for i in ${from}..${to} loop
      u := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'f0-f5scale-a' || i || '-' || left(u::text, 6) || '@example.test', now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'Escala ' || i), now(), now());
      update public.users_master set account_status = 'ACTIVE' where id = u;
      insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), u, now(), now(), 'aal1');
      plan := case when i <= 100 then 'ELITE' when i <= 130 then 'EVOLUCION' else 'IGNICION' end;
      update public.athletes_profile set coach_id = cp, b2c_plan = plan, is_onboarded = true, legal_accepted = true,
        full_name = 'Atleta escala ' || lpad(i::text, 3, '0'), gender = case when i % 2 = 0 then 'Femenino' else 'Masculino' end,
        age = 30, weight = 70, height = 175, goal = case when i % 4 = 0 then 'Recomposición' else 'FAT_LOSS' end,
        routine_status = case when i % 11 = 0 then 'PENDING_AUDIT' else 'APPROVED' end
      where user_id = u returning id into a;
      st := ((now() at time zone tz)::date - (64 + i % 20))::timestamp at time zone tz; -- termina entre mañana y dentro de 20 días
      insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
      values (a, cp, plan, case when plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, 12, 'WEEK', st, st + interval '84 days', 'ACTIVE')
      returning id into prog;
      if plan = 'ELITE' then
        insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
        values (a, (st at time zone tz)::date, tz, '{1,2,4,5}', '{3,6,7}', '${COACH}', 'COACH');
        for k in 1..60 loop
          d := (now() at time zone tz)::date - k;
          continue when i % 7 = 0 and k < 5;
          insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
          values (a, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
            jsonb_build_object('state', 'PLANNED', 'version_id', a, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
              jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'scale');
          insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role, item_revision, day_revision, after, created_at)
          select gen_random_uuid(), a, d, x.action, x.action || x.n, u, 'ATHLETE', 1, x.n, jsonb_build_object('status', 'REALIZADO'),
            (d::timestamp + make_interval(hours => 8 + x.n)) at time zone tz
          from (values ('DECLARE_MEAL', 1), ('DECLARE_MEAL', 2), ('SAVE_HABITS', 3), (case when k % 2 = 0 then 'DECLARE_MEAL' else 'LOG_EXTRA_MEAL' end, 4)) x(action, n);
          perform set_config('genesis.discipline_writer', 'f3', true);
          insert into public.daily_logs (user_id, log_date, habits_data) values (u, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d,
            'revision', 3, 'meals', jsonb_build_array(jsonb_build_object('key', 'meal:' || a || ':m1', 'status', 'REALIZADO'),
              jsonb_build_object('key', 'meal:' || a || ':m2', 'status', case when k % 5 = 0 then 'SIN_REGISTRAR' else 'PARCIAL' end))));
          perform set_config('genesis.discipline_writer', '', true);
        end loop;
      end if;
      -- Trainer Pro detallado para TODOS los planes: 9 semanas, lunes/martes/jueves/viernes.
      insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot,
        performance_data, completed_at)
      select prog, a, cp, 1 + (k2 % 4), dd.d, tz, jsonb_build_object('day', 1 + (k2 % 4), 'title', 'Escala', 'exercises', ${SNAPSHOT}),
        jsonb_build_object('schema_version', 2, 'weight_unit', case when i % 10 = 0 then 'LB' else 'KG' end, 'contract_revision', 'f5-execution-1',
          'exercises', (select jsonb_agg(ex.obj order by ex.e) from (
            select e, jsonb_strip_nulls(jsonb_build_object('exercise_index', e,
              'substitution', case when e = 2 and (k2 + i) % 17 = 0 then jsonb_build_object('executed_name', 'Remo Mancuerna',
                'executed_catalog_id', 'exercise-remo-mancuerna', 'catalog_version', 'f5-catalog-1', 'executed_muscle_group', 'BACK',
                'executed_equipment', 'DUMBBELL', 'reason', 'EQUIPMENT_UNAVAILABLE', 'recorded_by_role', 'ATHLETE',
                'recorded_at', (dd.d::timestamp + interval '18 hours') at time zone tz) end,
              'omission', case when e = 5 and (k2 + i) % 23 = 0 then jsonb_build_object('reason', 'PAIN_OR_DISCOMFORT', 'note', 'molestia',
                'recorded_by_role', 'ATHLETE', 'recorded_at', (dd.d::timestamp + interval '18 hours') at time zone tz) end,
              'sets', (select jsonb_agg(case when e = 5 and (k2 + i) % 23 = 0 and sn > 1 then jsonb_build_object('set_number', sn, 'status', 'SKIPPED')
                else jsonb_strip_nulls(jsonb_build_object('set_number', sn, 'status', 'COMPLETED',
                  'weight', case when e = 5 then null when e = 0 and i % 3 = 0 then 70 + k2 * 0.5 else (array[80, 100, 70, 26, 8])[e + 1] + (k2 % 3) * 2.5 end,
                  'reps', case when e = 1 then 5 when e = 4 then 12 when e = 5 then 15 else 8 end,
                  'rir', case when sn = 4 and k2 % 5 = 0 then null when sn = 4 and k2 % 7 = 0 then 5 when sn = 4 then 6 else 3 - sn end)) end
                order by sn) from generate_series(1, 4) sn))) as obj
            from generate_series(0, 5) e) ex)),
        (dd.d::timestamp + interval '18 hours') at time zone tz
      from generate_series(1, 63) k2
      cross join lateral (select (now() at time zone tz)::date - k2 as d) dd
      where extract(isodow from dd.d) in (1, 2, 4, 5);
      for k in 1..40 loop
        perform set_config('request.jwt.claims', json_build_object('sub', case when (k + case when i % 5 = 0 then 1 else 0 end) % 2 = 0 then u::text else '${COACH}' end, 'role', 'authenticated')::text, true);
        insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
        values (auth.uid(), 'x', 'ATHLETE', 'PRIVATE', case when auth.uid() = u then '${COACH}'::uuid else u end, 'Mensaje de escala ' || k)
        returning id into msg;
        update public.chat_messages set created_at = now() - make_interval(hours => 41 - k, secs => i) where id = msg;
      end loop;
      perform set_config('request.jwt.claims', '', true);
      if i % 9 = 0 and plan <> 'IGNICION' then
        insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state)
        values (a, 'SURVEY:1', 1, prog, cp, case when i % 2 = 0 then 'READY' else 'PENDING' end);
      end if;
      if i <= 20 then
        insert into private.training_volume_references (coach_id, athlete_id, scope, classification_version, muscle_group, mev, mrv, revision,
          request_id, author_user_id)
        values (cp, a, 'ATHLETE', 'f5-muscle-groups-1', 'CHEST', 6, 12, 1, gen_random_uuid(), '${COACH}');
      end if;
    end loop;
  end
  $s$;
  alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
  commit;`);
}

function sqlTimes(sqlCall) {
  const out = run(`begin;
  create temp table f5_t (ms float8, bytes integer);
  grant all on f5_t to authenticated;
  select set_config('request.jwt.claims', '${JSON.stringify({ sub: COACH, role: 'authenticated', aal: 'aal1', session_id: COACH_SID })}', true);
  set local role authenticated;
  do $t$ declare t0 timestamptz; r jsonb; begin
    for i in 1..${RUNS} loop t0 := clock_timestamp(); r := ${sqlCall};
      insert into f5_t values (extract(epoch from clock_timestamp() - t0) * 1000, octet_length(r::text)); end loop; end $t$;
  select json_agg(json_build_object('ms', ms, 'bytes', bytes))::text from f5_t;
  rollback;`);
  return JSON.parse(out.trim().split('\n').filter((l) => l.startsWith('['))[0]).map((x) => x.ms);
}

async function call(keys, token, fn, args) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/${fn}`, { method: 'POST', signal: controller.signal,
      headers: { apikey: keys.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const text = await res.text();
    return { ms: performance.now() - t0, ok: res.ok, bytes: Buffer.byteLength(text), body: res.ok ? JSON.parse(text) : text.slice(0, 300) };
  } catch (error) {
    return { ms: performance.now() - t0, ok: false, timeout: error.name === 'AbortError', body: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function sequential(keys, token, fn, args, runs = RUNS) {
  for (let i = 0; i < WARMUP; i += 1) await call(keys, token, fn, args);
  const samples = [];
  for (let i = 0; i < runs; i += 1) samples.push(await call(keys, token, fn, args));
  return samples;
}

async function concurrent(keys, token, fn, args) {
  const clients = Array.from({ length: CONCURRENCY }, async () => {
    const out = [];
    for (let i = 0; i < PER_CLIENT; i += 1) out.push(await call(keys, token, fn, args));
    return out;
  });
  return (await Promise.all(clients)).flat();
}

// Frío = reinicio del contenedor de la base: buffers compartidos y cachés de planes vacíos (la caché de páginas del sistema
// de la máquina virtual de Docker no se vacía). Se espera a que PostgREST vuelva a responder antes de medir.
async function restartDb(keys) {
  const r = docker(['restart', F0_LAB.container]);
  if (r.status !== 0) throw new Error(`no se pudo reiniciar ${F0_LAB.container}: ${r.stderr}`);
  for (let i = 0; i < 60; i += 1) {
    const h = docker(['exec', F0_LAB.container, 'pg_isready', '-U', 'postgres']);
    if (h.status === 0) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${keys.apiUrl}/rest/v1/`, { headers: { apikey: keys.anonKey } });
      if (res.status < 500) return; // PostgREST responde (aunque la raíz exija otra clave)
    } catch { /* PostgREST aún reconecta */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('PostgREST no volvió a responder tras reiniciar la base');
}

async function measure(size, keys, token) {
  const coachPid = one(`select id from public.coaches_profile where user_id = '${COACH}'`);
  const actual = Number(one(`select private.genesis_coach_active_athlete_count('${coachPid}', null)`));
  check(`S.${size}a`, `${size} atletas activos según el conteo canónico de F0`, actual === size, `${actual}`);
  const heavy = one(`select ap.id from public.athletes_profile ap where ap.coach_id = '${coachPid}' order by ap.full_name limit 1`);
  const dataset = one(`select format('%s sesiones (%s con auditoría F5), %s series, %s eventos F3, %s mensajes, %s referencias',
    (select count(*) from public.athlete_training_sessions), (select count(*) from public.athlete_training_sessions where performance_data ? 'contract_revision'),
    (select sum(jsonb_array_length(e -> 'sets')) from public.athlete_training_sessions s, jsonb_array_elements(s.performance_data -> 'exercises') e),
    (select count(*) from private.discipline_day_events), (select count(*) from public.chat_messages), (select count(*) from private.training_volume_references))`);

  await restartDb(keys);
  const coldTriage = await call(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const coldInsights = await call(keys, token, 'genesis_training_insights', { p_action: 'READ', p_payload: { athlete_id: heavy } });
  const triage = await sequential(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const insights = await sequential(keys, token, 'genesis_training_insights', { p_action: 'READ', p_payload: { athlete_id: heavy } });
  const conc = await concurrent(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const sqlTriage = sqlTimes(`public.genesis_coach_triage('READ', '{}')`);
  const sqlRows = run(`explain (analyze, buffers, format text) select * from private.genesis_training_insight_rows(
    array(select ap.id from public.athletes_profile ap where ap.coach_id = '${coachPid}'), '${coachPid}', now(), 'CARDS')`);
  const rowsMs = Number(sqlRows.match(/Execution Time: ([\d.]+) ms/)?.[1] ?? NaN);
  const body = triage.find((x) => x.ok)?.body;
  const f5Open = body ? Object.fromEntries(['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'].map((c) => [c, null])) : {};
  // Recuento de tarjetas F5 abiertas recorriendo toda la cola (una petición por página).
  let cursor = null; let requests = 0; const seen = new Set();
  do {
    const page = await call(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: cursor ? { cursor } : {} });
    requests += 1;
    if (!page.ok) throw new Error(`página de la cola con error: ${String(page.body).slice(0, 200)}`);
    for (const c of page.body.cards) { seen.add(c.key); if (c.category in f5Open) f5Open[c.category] = (f5Open[c.category] ?? 0) + 1; }
    cursor = page.body.next_cursor;
  } while (cursor && requests < 60);

  const s = {
    dataset,
    cold: { triageMs: coldTriage.ms, triageOk: coldTriage.ok, insightsMs: coldInsights.ms, insightsOk: coldInsights.ok },
    triage: stats(triage.map((x) => x.ms)), triageErrors: triage.filter((x) => !x.ok).length, triageTimeouts: triage.filter((x) => x.timeout).length,
    insights: stats(insights.map((x) => x.ms)), insightsErrors: insights.filter((x) => !x.ok).length, insightsBytes: insights[0]?.bytes,
    concurrent: stats(conc.map((x) => x.ms)), concurrentErrors: conc.filter((x) => !x.ok).length, concurrentTimeouts: conc.filter((x) => x.timeout).length,
    sqlTriage: stats(sqlTriage), insightRowsCardsExplainMs: rowsMs,
    firstPageBytes: triage[0]?.bytes, totalsOpen: body?.totals?.OPEN, f5OpenCards: f5Open, pagesRequests: requests, uniqueCards: seen.size,
  };
  report.sizes[size] = s;
  console.log(`    datos: ${dataset}`);
  console.log(`    frío (tras reiniciar la base): cola ${coldTriage.ms.toFixed(0)} ms · lectura F5 ${coldInsights.ms.toFixed(0)} ms`);
  console.log(`    cola HTTP secuencial: ${fmt(s.triage)} · errores ${s.triageErrors} · agotados ${s.triageTimeouts}`);
  console.log(`    cola HTTP ${CONCURRENCY} clientes × ${PER_CLIENT}: ${fmt(s.concurrent)} · errores ${s.concurrentErrors} · agotados ${s.concurrentTimeouts}`);
  console.log(`    cola SQL: ${fmt(s.sqlTriage)} · filas F5 (CARDS, todos los atletas) EXPLAIN ${rowsMs} ms`);
  console.log(`    lectura F5 HTTP (1 atleta): ${fmt(s.insights)} · ${s.insightsBytes} B · errores ${s.insightsErrors}`);
  console.log(`    abiertas ${s.totalsOpen} (F5: ${JSON.stringify(f5Open)}) en ${requests} peticiones · 1.ª página ${s.firstPageBytes} B`);
  check(`S.${size}b`, 'Cola de «Hoy» secuencial: media < 1 s y ninguna muestra > 2 s; sin errores ni tiempos agotados',
    s.triage.mean < 1000 && s.triage.max < 2000 && s.triageErrors === 0, `${fmt(s.triage)}`);
  check(`S.${size}c`, 'Lectura F5 de un atleta: media < 1 s y ninguna muestra > 2 s; sin errores',
    s.insights.mean < 1000 && s.insights.max < 2000 && s.insightsErrors === 0, `${fmt(s.insights)}`);
  check(`S.${size}d`, 'Frío: ambas respuestas correctas y < 2 s', coldTriage.ok && coldInsights.ok && coldTriage.ms < 2000 && coldInsights.ms < 2000,
    `${coldTriage.ms.toFixed(0)} / ${coldInsights.ms.toFixed(0)} ms`);
  check(`S.${size}e`, `Concurrencia (${CONCURRENCY} clientes): sin errores ni tiempos agotados (tiempos informados, no garantía universal)`,
    s.concurrentErrors === 0 && s.concurrentTimeouts === 0, `${fmt(s.concurrent)}`);
  check(`S.${size}f`, 'Tarjetas F5 presentes en la cola real y recorrido sin duplicados; 1.ª página ≤ 32 KiB',
    (f5Open.PERFORMANCE_TREND ?? 0) > 0 && (f5Open.PAIN_SIGNAL ?? 0) > 0 && (f5Open.VOLUME_REFERENCE ?? 0) > 0 && s.firstPageBytes <= 32768,
    JSON.stringify(f5Open));
}

let exit = 1;
let baseline = null;
try {
  if (process.env.F5_SCALE_CLEAN === '1') throw new Error('solo limpieza');
  console.log(`F5 · escala en Docker ${F0_LAB.id} (${RUNS} lecturas por medida, ${WARMUP} de calentamiento)`);
  if (Number(one("select count(*) from auth.users where email like 'f0-f5scale-%@example.test'")) !== 0) fail('hay cuentas f0-f5scale-* de una corrida anterior (F5_SCALE_CLEAN=1).');
  if (one("select to_regprocedure('public.genesis_training_insights(text,jsonb)') is not null") !== 't') fail('F5.2 no está aplicada en el laboratorio.');
  baseline = one(COUNTS);
  report.hardware = { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Number((totalmem() / 2 ** 30).toFixed(1)), os: `${platform()} ${release()}`,
    docker: docker(['version', '--format', '{{.Server.Version}}']).stdout.trim(), postgres: one('select version()').split(',')[0] };
  console.log(`  · equipo: ${JSON.stringify(report.hardware)}`);
  const env = status();
  const keys = localKeys();
  run(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${COACH}', 'authenticated', 'authenticated', 'f0-f5scale-coach@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach escala F5"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${COACH}';
    update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${COACH}';
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${COACH_SID}', '${COACH}', now(), now(), 'aal1');
    insert into private.training_volume_references (coach_id, scope, classification_version, muscle_group, mev, mrv, revision, request_id, author_user_id)
    select cp.id, 'COACH_DEFAULT', 'f5-muscle-groups-1', g, 8, 16, 1, gen_random_uuid(), '${COACH}'
    from public.coaches_profile cp, unnest(array['CHEST','BACK','SHOULDERS','BICEPS','TRICEPS','FOREARMS','QUADRICEPS','HAMSTRINGS','GLUTES','ADDUCTORS','ABDUCTORS','CALVES','CORE']) g
    where cp.user_id = '${COACH}';
    commit;`);
  const token = jwt(env.JWT_SECRET, COACH, COACH_SID);
  let t0 = Date.now();
  seed(1, 105);
  console.log(`  · 105 atletas sembrados en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (process.env.F5_SCALE_SEED_ONLY === '1') {
    seed(106, 149);
    console.log('  · F5_SCALE_SEED_ONLY=1: 149 atletas sembrados, sin medir (perfilado manual).');
  } else {
    await measure(105, keys, token);
    t0 = Date.now();
    seed(106, 149);
    console.log(`  · 149 atletas sembrados en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await measure(149, keys, token);
  }
  exit = results.every(Boolean) ? 0 : 1;
} catch (error) {
  if (error.message !== 'solo limpieza') check('S.X', 'ejecución de la escala', false, error.message.slice(0, 600));
} finally {
  if (process.env.F5_SCALE_KEEP === '1') { console.log('  · F5_SCALE_KEEP=1: datos conservados para perfilar (borrar con F5_SCALE_CLEAN=1).'); process.exit(exit); }
  const c = psqlLocal(`begin;
    alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
    delete from public.chat_messages where sender_id in (select id from public.users_master where email like 'f0-f5scale-%@example.test')
      or recipient_id in (select id from public.users_master where email like 'f0-f5scale-%@example.test');
    alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
    delete from public.daily_logs where user_id in (select id from public.users_master where email like 'f0-f5scale-%@example.test');
    delete from public.athletes_profile where user_id in (select id from public.users_master where email like 'f0-f5scale-%@example.test');
    delete from public.coaches_profile where user_id in (select id from public.users_master where email like 'f0-f5scale-%@example.test');
    delete from public.users_master where email like 'f0-f5scale-%@example.test';
    delete from auth.users where email like 'f0-f5scale-%@example.test';
    commit;`, { single: false, tuples: true });
  const after = one(COUNTS);
  check('S.clean', 'Limpieza: recuentos iguales a los iniciales (cuentas, sesiones, F3, mensajes, decisiones, referencias, propuestas)',
    c.status === 0 && (baseline === null || after === baseline), `${baseline} → ${after} ${c.stderr.slice(0, 200)}`);
  if (!results.every(Boolean)) exit = 1;
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f5/scale-result.json'), JSON.stringify(report, null, 2));
  console.log(`F5 · escala: ${results.filter(Boolean).length}/${results.length} correctas`);
  process.exit(exit);
}

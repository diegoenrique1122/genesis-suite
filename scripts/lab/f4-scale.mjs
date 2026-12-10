// F4 · Escala de la bandeja en Docker genesis-f4 (F4 aplicada): coach Élite con 105 y con 149 atletas activos (tope real de
// F0, nunca desactivado ni superado) e historial realista (60 días de F3, sesiones, chat, propuestas, objetivos heredados).
//   GENESIS_LAB=genesis-f4 node scripts/lab/f4-scale.mjs
// Mide, para cada tamaño: EXPLAIN (ANALYZE, BUFFERS) del cálculo de tarjetas, mediana y p95 del RPC en SQL (sesión
// authenticated) y por HTTP (PostgREST con JWT firmado por el laboratorio), bytes JSON de la primera página, páginas y
// peticiones para recorrer todas las abiertas. Comprueba que el atleta 150 se rechaza (GENESIS_COACH_ATHLETE_LIMIT_REACHED)
// y justifica los dos índices de F4 midiendo el mismo cálculo sin ellos (en una transacción que se revierte).
// Datos con cuentas f0-f4scale-*@example.test; se borran siempre al final.
// F7.6: también en genesis-f7 con F7.6 aplicada (procesamiento apagado). Cada alta crea sus tareas reales por los disparadores
// (una tarjeta PROGRAM_DRAFT por atleta: peor caso) y un tercio queda con borrador de entrenamiento listo. Además mide el mismo
// «Hoy» con los cuerpos exactos de F5 (A/B en una transacción que se revierte) para ver el coste de la tarjeta nueva.
import { createHmac, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';

if (!['genesis-f4', 'genesis-f7'].includes(F0_LAB.id)) fail('la escala de F4 se ejecuta en el laboratorio genesis-f4 (o genesis-f7 con F7.6).');
const F76 = F0_LAB.id === 'genesis-f7';
const OUT = F76 ? '.lab/f7' : '.lab/f4';
// Cuerpos exactos de F5 de «Hoy» (sección generada de la reversión de F7.6) para la comparación A/B.
const F5_TRIAGE = F76 ? (() => {
  const rev = readFileSync(resolve(REPO, 'supabase/rollbacks/20261209200000_genesis_f7_6_program_drafts.revert.sql'), 'utf8').replace(/\r\n/g, '\n');
  const from = rev.indexOf('-- @@F76_TRIAGE_RESTORE_BEGIN@@');
  const to = rev.indexOf('-- @@F76_TRIAGE_RESTORE_END@@');
  if (from < 0 || to < 0) fail('no se encontró la sección de F5 en la reversión de F7.6.');
  return rev.slice(from, to);
})() : '';
const RUNS = Number(process.env.F4_SCALE_RUNS ?? 15);
const results = [];
const report = { at: new Date().toISOString(), sizes: {} };
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const run = (sql) => { const r = psqlLocal(sql, { single: false, tuples: true }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 800)); return r.stdout; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const median = (xs) => pct(xs, 50);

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
const OTHER = randomUUID();

function seed(from, to) {
  // Atletas from..to: alta real (disparador de auth.users), perfil, programa (con la guarda de capacidad ACTIVA), calendario,
  // 60 días de F3, sesiones, chat y propuestas. Una transacción por bloque.
  run(`begin;
  alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change; -- solo Docker: sin servicio Realtime
  do $s$
  declare i integer; u uuid; a uuid; cp uuid; tz text := 'America/Bogota'; st timestamptz; prog uuid; d date; k integer; plan text; msg uuid;
  begin
    select id into cp from public.coaches_profile where user_id = '${COACH}';
    for i in ${from}..${to} loop
      u := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'f0-f4scale-a' || i || '-' || left(u::text, 6) || '@example.test', now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'Escala ' || i), now(), now());
      update public.users_master set account_status = 'ACTIVE' where id = u;
      insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), u, now(), now(), 'aal1');
      plan := case when i <= 100 then 'ELITE' when i <= 130 then 'EVOLUCION' else 'IGNICION' end;
      update public.athletes_profile set coach_id = cp, b2c_plan = plan, is_onboarded = true, legal_accepted = true,
        full_name = 'Atleta escala ' || lpad(i::text, 3, '0'), gender = case when i % 2 = 0 then 'Femenino' else 'Masculino' end,
        age = 30, weight = 70, height = 175, goal = case when i % 4 = 0 then 'Recomposición' else 'FAT_LOSS' end,
        routine_status = case when i % 11 = 0 then 'PENDING_AUDIT' else 'APPROVED' end
      where user_id = u returning id into a;
      st := ((now() at time zone tz)::date - (i % 80 + 1))::timestamp at time zone tz;
      insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
      values (a, cp, plan, case when plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, 12, 'WEEK', st, st + interval '84 days', 'ACTIVE')
      returning id into prog;
      if plan = 'ELITE' then
        insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
        values (a, (st at time zone tz)::date, tz, '{1,2,3,4,5}', '{6,7}', '${COACH}', 'COACH');
        for k in 1..least(60, i % 80 + 1) loop
          d := (now() at time zone tz)::date - k;
          continue when i % 7 = 0 and k < 5;  -- algunos sin registro reciente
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
          if extract(isodow from d) in (1, 3, 5) then
            insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
            values (prog, a, cp, 1 + k % 5, d, tz, '{"title":"Escala","exercises":[]}', '{}', (d::timestamp + interval '18 hours') at time zone tz);
          end if;
        end loop;
      end if;
      -- 40 mensajes privados alternos; en uno de cada cinco atletas el último es del atleta (conversación pendiente).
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
    end loop;
  end
  $s$;
  alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
  commit;`);
}

// F7.6: un tercio de los atletas con borrador de entrenamiento listo (como si el procesador hubiera pasado).
function seedDrafts() {
  run(`begin;
  with t as (
    select t.id, t.athlete_id, t.program_id, t.source_key from private.program_draft_tasks t
    join public.athletes_profile ap on ap.id = t.athlete_id
    join public.users_master u on u.id = ap.user_id
    where u.email like 'f0-f4scale-%' and t.service = 'TRAINING' and t.state = 'PENDING'
      and not exists (select 1 from private.training_plan_drafts d where d.athlete_id = t.athlete_id and d.source_key = t.source_key)
      and abs(hashtext(t.athlete_id::text)) % 3 = 0
  ), d as (
    insert into private.training_plan_drafts (athlete_id, program_id, task_id, source_key, state, engine_status, plan, generated_plan,
      rationale, engine_version, rules_version)
    select t.athlete_id, t.program_id, t.id, t.source_key, 'READY', 'READY', p.plan, p.plan, '{"load":"COACH_TO_SET"}',
      'genesis-training-draft/1.0.0', 'training-rules/2026-12-v1'
    from t cross join (select jsonb_agg(jsonb_build_object('day', g, 'title', 'Día ' || g, 'focus', 'Escala', 'week_day', g,
      'exercises', jsonb_build_array(jsonb_build_object('name', 'Press de Banca', 'sets', 3, 'reps', '8-12', 'rir', '2', 'restSets', '120s'))))
      as plan from generate_series(1, 4) g) p
    returning id, task_id
  )
  update private.program_draft_tasks x set state = 'DONE', outcome = 'READY', draft_ref = d.id, attempts = 1,
    completed_at = clock_timestamp(), updated_at = clock_timestamp()
  from d where x.id = d.task_id;
  commit;`);
}

function sqlTimes(extra = '') {
  const out = run(`begin;
  ${extra}
  create temp table f4_t (ms float8, bytes integer);
  grant all on f4_t to authenticated;
  select set_config('request.jwt.claims', '${JSON.stringify({ sub: COACH, role: 'authenticated', aal: 'aal1', session_id: COACH_SID })}', true);
  set local role authenticated;
  do $t$ declare t0 timestamptz; r jsonb; begin
    r := public.genesis_coach_triage('READ', '{}'); -- lectura de calentamiento (no se mide)
    for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
      insert into f4_t values (extract(epoch from clock_timestamp() - t0) * 1000, octet_length(r::text)); end loop; end $t$;
  select json_agg(json_build_object('ms', ms, 'bytes', bytes))::text from f4_t;
  rollback;`);
  return JSON.parse(out.trim().split('\n').filter((l) => l.startsWith('['))[0]);
}

async function httpTimes(keys, token) {
  const times = []; let bytes = 0; let body;
  for (let i = 0; i < RUNS; i += 1) {
    const t0 = performance.now();
    const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/genesis_coach_triage`, { method: 'POST',
      headers: { apikey: keys.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_action: 'READ', p_payload: {} }) });
    const text = await res.text();
    times.push(performance.now() - t0);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    bytes = Buffer.byteLength(text); body = JSON.parse(text);
  }
  // Recorrido completo de abiertas (todas las colas) con el cursor: peticiones y tarjetas.
  let cursor = null; let requests = 0; let cards = 0; const keysSeen = new Set();
  do {
    const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/genesis_coach_triage`, { method: 'POST',
      headers: { apikey: keys.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_action: 'READ', p_payload: cursor ? { cursor } : {} }) });
    const page = await res.json(); requests += 1; cards += page.cards.length; page.cards.forEach((c) => keysSeen.add(c.key));
    cursor = page.next_cursor;
  } while (cursor && requests < 50);
  return { times, bytes, body, requests, cards, unique: keysSeen.size };
}

function explain(label, extra = '') {
  const out = run(`begin; ${extra}
  explain (analyze, buffers, format text) select * from private.genesis_triage_cards(
    (select id from public.coaches_profile where user_id = '${COACH}'), '${COACH}', 'ELITE', now(), null);
  rollback;`);
  const lines = out.trim().split('\n');
  const exec = lines.find((l) => /Execution Time/.test(l)) ?? '';
  const buf = lines.find((l) => /Buffers:/.test(l)) ?? '';
  mkdirSync(resolve(REPO, OUT), { recursive: true });
  writeFileSync(resolve(REPO, `${OUT}/explain-${label}.txt`), out);
  return { exec: Number(exec.match(/([\d.]+) ms/)?.[1] ?? NaN), buffers: buf.trim() };
}

async function measure(size, keys, token) {
  const actual = Number(one(`select private.genesis_coach_active_athlete_count((select id from public.coaches_profile where user_id = '${COACH}'), null)`));
  check(`S.${size}a`, `${size} atletas activos según el conteo canónico de F0 (tope 149 intacto)`, actual === size, `${actual}`);
  const ex = explain(`${size}`);
  const sql = sqlTimes();
  const http = await httpTimes(keys, token);
  const s = { sqlMedian: median(sql.map((x) => x.ms)), sqlP95: pct(sql.map((x) => x.ms), 95),
    httpMedian: median(http.times), httpP95: pct(http.times, 95), firstPageBytes: http.bytes,
    firstPageCards: http.body.cards.length, totalsOpen: http.body.totals.OPEN, notEvaluable: http.body.not_evaluable.total,
    pagesRequests: http.requests, pagedCards: http.cards, uniqueCards: http.unique, explainMs: ex.exec, explainBuffers: ex.buffers };
  report.sizes[size] = s;
  console.log(`    SQL mediana ${s.sqlMedian.toFixed(1)} ms · p95 ${s.sqlP95.toFixed(1)} ms · HTTP mediana ${s.httpMedian.toFixed(1)} ms · p95 ${s.httpP95.toFixed(1)} ms`);
  console.log(`    1.ª página ${s.firstPageCards} tarjetas · ${s.firstPageBytes} B · abiertas ${s.totalsOpen} en ${s.pagesRequests} peticiones · no evaluables ${s.notEvaluable}`);
  console.log(`    EXPLAIN ANALYZE ${s.explainMs} ms · ${s.explainBuffers}`);
  check(`S.${size}b`, 'Primera página ≤ 25 tarjetas y ≤ 32 KiB de JSON', s.firstPageCards <= 25 && s.firstPageBytes <= 32768, `${s.firstPageBytes} B`);
  check(`S.${size}c`, 'Respuesta < 2 s (p95 HTTP) y recorrido completo sin duplicados (una petición por página, sin N+1)',
    s.httpP95 < 2000 && s.uniqueCards === s.pagedCards && s.pagedCards === s.totalsOpen && s.pagesRequests === Math.max(1, Math.ceil(s.totalsOpen / 25)),
    `${s.pagedCards}/${s.totalsOpen} en ${s.pagesRequests}`);
  if (F76) {
    // Misma lectura con los cuerpos de F5 (sin la tarjeta PROGRAM_DRAFT), en una transacción que se revierte.
    const cardsF76 = Number(one(`select count(*) from private.genesis_triage_cards((select id from public.coaches_profile where user_id = '${COACH}'),
      '${COACH}', 'ELITE', now(), null) where category = 'PROGRAM_DRAFT'`));
    const f5 = sqlTimes(F5_TRIAGE);
    const exF5 = explain(`${size}-f5`, F5_TRIAGE);
    s.programDraftCards = cardsF76;
    s.f5SqlMedian = median(f5.map((x) => x.ms));
    s.f5SqlP95 = pct(f5.map((x) => x.ms), 95);
    s.f5ExplainMs = exF5.exec;
    console.log(`    F5 (sin PROGRAM_DRAFT): SQL mediana ${s.f5SqlMedian.toFixed(1)} ms · p95 ${s.f5SqlP95.toFixed(1)} ms · EXPLAIN ${s.f5ExplainMs} ms · tarjetas PROGRAM_DRAFT con F7.6: ${cardsF76}`);
    check(`S.${size}d`, `F7.6: una tarjeta PROGRAM_DRAFT por atleta con tareas (${cardsF76}) y «Hoy» por debajo del mismo límite (p95 HTTP < 2 s)`,
      cardsF76 === size && s.httpP95 < 2000, `${cardsF76} tarjetas`);
  }
}

let exit = 1;
// Filas que la limpieza debe dejar como estaban (en un laboratorio limpio, todo a cero).
const LEFT = `select format('%s/%s/%s/%s/%s/%s', (select count(*) from auth.users where email like 'f0-f4scale-%'),
    (select count(*) from private.discipline_day_events), (select count(*) from private.discipline_day_contexts),
    (select count(*) from public.athlete_training_sessions), (select count(*) from public.chat_messages), (select count(*) from private.triage_decisions))`;
const before = one(LEFT);
try {
  if (process.env.F4_SCALE_CLEAN === '1') throw new Error('solo limpieza');
  console.log(`F4 · escala en Docker ${F0_LAB.id} (${RUNS} lecturas por medida)`);
  if (Number(one("select count(*) from auth.users where email like 'f0-f4scale-%@example.test'")) !== 0) fail('hay cuentas f0-f4scale-* de una corrida anterior.');
  if (one("select to_regprocedure('public.genesis_coach_triage(text,jsonb)') is not null") !== 't') fail('F4 no está aplicada en el laboratorio.');
  if (F76 && one("select to_regclass('private.program_draft_tasks') is not null and not (select processing_enabled from private.program_draft_settings where id)") !== 't') {
    fail('la escala de F7.6 necesita F7.6 aplicada con el procesamiento apagado.');
  }
  const env = status();
  const keys = localKeys();
  run(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${COACH}', 'authenticated', 'authenticated', 'f0-f4scale-coach@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach escala"}', now(), now()),
      ('00000000-0000-0000-0000-000000000000', '${OTHER}', 'authenticated', 'authenticated', 'f0-f4scale-other@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach ajeno"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id in ('${COACH}', '${OTHER}');
    update public.coaches_profile set b2b_plan = 'ELITE' where user_id in ('${COACH}', '${OTHER}');
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${COACH_SID}', '${COACH}', now(), now(), 'aal1');
    commit;`);
  const token = jwt(env.JWT_SECRET, COACH, COACH_SID);
  let t0 = Date.now();
  seed(1, 105);
  if (F76) seedDrafts();
  console.log(`  · 105 atletas sembrados en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await measure(105, keys, token);
  t0 = Date.now();
  seed(106, 149);
  if (F76) seedDrafts();
  console.log(`  · 149 atletas sembrados en ${((Date.now() - t0) / 1000).toFixed(1)} s · volumen: ${one(`select format('%s eventos F3, %s contextos, %s sesiones, %s mensajes', (select count(*) from private.discipline_day_events), (select count(*) from private.discipline_day_contexts), (select count(*) from public.athlete_training_sessions), (select count(*) from public.chat_messages))`)}`);
  await measure(149, keys, token);

  // Atleta 150: el tope de F0 lo rechaza (la guarda sigue activa; no se desactiva nada).
  const r150 = psqlLocal(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${randomUUID()}', 'authenticated', 'authenticated', 'f0-f4scale-a150@example.test', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"Escala 150"}', now(), now());
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${COACH}'), b2c_plan = 'ELITE'
      where user_id = (select id from public.users_master where email = 'f0-f4scale-a150@example.test');
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select ap.id, ap.coach_id, 'ELITE', 'BOTH', 12, 'WEEK', now(), now() + interval '84 days', 'ACTIVE' from public.athletes_profile ap
    join public.users_master u on u.id = ap.user_id where u.email = 'f0-f4scale-a150@example.test';
    commit;`, { single: false, tuples: true });
  check('S.150', 'Atleta 150: rechazado por el tope de F0 (GENESIS_COACH_ATHLETE_LIMIT_REACHED); siguen 149',
    r150.status !== 0 && /GENESIS_COACH_ATHLETE_LIMIT_REACHED/.test(r150.stderr)
      && Number(one(`select private.genesis_coach_active_athlete_count((select id from public.coaches_profile where user_id = '${COACH}'), null)`)) === 149,
    r150.stderr.split('\n').find((l) => /ERROR/.test(l)) ?? '');

  // Justificación de los índices de F4: el mismo cálculo sin ellos (se revierte).
  const without = explain('149-sin-indices', 'drop index public.chat_messages_private_pair_idx; drop index private.discipline_day_events_record_idx;');
  report.withoutIndexes = without;
  console.log(`    sin índices de F4: EXPLAIN ANALYZE ${without.exec} ms · ${without.buffers}`);
  check('S.idx', 'Índices de F4 justificados: sin ellos el cálculo lee más bloques (y tarda más)',
    Number(without.buffers.match(/hit=(\d+)/)?.[1] ?? 0) > Number(report.sizes[149].explainBuffers.match(/hit=(\d+)/)?.[1] ?? 0),
    `con ${report.sizes[149].explainBuffers} · sin ${without.buffers}`);
  exit = results.every(Boolean) ? 0 : 1;
} catch (error) {
  if (error.message !== 'solo limpieza') check('S.X', 'ejecución de la escala', false, error.message.slice(0, 600));
} finally {
  if (process.env.F4_SCALE_KEEP === '1') { console.log('  · F4_SCALE_KEEP=1: datos de escala conservados para perfilar (borrar con F4_SCALE_CLEAN=1).'); process.exit(exit); }
  const c = psqlLocal(`begin;
    alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
    delete from public.chat_messages where sender_id in (select id from public.users_master where email like 'f0-f4scale-%@example.test')
      or recipient_id in (select id from public.users_master where email like 'f0-f4scale-%@example.test');
    alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
    delete from public.athletes_profile where user_id in (select id from public.users_master where email like 'f0-f4scale-%@example.test');
    delete from public.coaches_profile where user_id in (select id from public.users_master where email like 'f0-f4scale-%@example.test');
    delete from public.users_master where email like 'f0-f4scale-%@example.test';
    delete from auth.users where email like 'f0-f4scale-%@example.test';
    commit;`, { single: false, tuples: true });
  const left = one(LEFT);
  check('S.clean', `Limpieza: 0 cuentas de escala y las filas de prueba como antes de empezar (eventos, contextos, sesiones, mensajes, decisiones: ${before})`,
    c.status === 0 && left === before && left.startsWith('0/'), `${left} ${c.stderr.slice(0, 200)}`);
  if (!results.every(Boolean)) exit = 1;
  mkdirSync(resolve(REPO, OUT), { recursive: true });
  writeFileSync(resolve(REPO, `${OUT}/${F76 ? 'f76-' : ''}scale-result.json`), JSON.stringify(report, null, 2));
  console.log(`F4 · escala: ${results.filter(Boolean).length}/${results.length} correctas`);
  process.exit(exit);
}

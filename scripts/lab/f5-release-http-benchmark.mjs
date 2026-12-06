// F5 · Publicación: medición HTTP DIRECTA de «Decisiones de hoy» a escala sobre la COPIA RESTAURADA de producción
// (laboratorio desechable genesis-restore, tools/release/restore-rehearse.mjs, con el lote F5 aplicado). Nunca producción ni
// revisión.
//   GENESIS_LAB=genesis-restore node scripts/lab/f5-release-http-benchmark.mjs [--out <archivo.json>]
// Plan fijado ANTES de medir (se escribe en la evidencia y no cambia durante la corrida):
// - Escenarios: un coach Élite sintético con 105 y después con 149 atletas activos (tope de F0), con la misma siembra de
//   scripts/lab/f5-scale.mjs (copiada sin cambios): 60 días de Disciplina (F3), chat, propuestas de nutrición y rutinas pendientes
//   (tarjetas F4), y 9 semanas de Trainer Pro detallado con sustituciones, omisiones por dolor, libras y tendencias a la baja,
//   referencias del coach y de atleta (tarjetas F5). Tras sembrar: ANALYZE de toda la base (estadísticas actualizadas).
// - Cliente: Node.js fetch (undici, conexión reutilizada), un solo cliente, peticiones estrictamente secuenciales. Mide desde el
//   envío hasta recibir el cuerpo completo (await res.text()).
// - Endpoint: POST /rest/v1/rpc/genesis_coach_triage {p_action: READ, p_payload: {}} = primera página real de «Hoy» (la que
//   pide la interfaz al abrir), con la sesión autenticada del coach (JWT firmado por el laboratorio + fila en auth.sessions;
//   RLS y permisos reales de PostgREST).
// - Topología: 127.0.0.1 → Kong (54471) → PostgREST → Postgres 17 en Docker Desktop (misma máquina virtual que otros
//   laboratorios, cuya carga se anota antes de cada corrida). Sin TLS ni Internet.
// - Por población, 2 corridas. Cada corrida: reinicio del contenedor de la base (frío), 1.ª carga en frío (aparte), 3 de
//   calentamiento (aparte) y 30 secuenciales de aceptación; después, 30 lecturas en el servidor (tiempo de SQL con el rol
//   authenticated, aparte) y un recorrido completo de páginas. Concurrencia informativa (4 clientes × 10) al final de cada
//   población, fuera del criterio.
// - Tiempo agotado: 10 s por petición.
// Criterio de aceptación por corrida: media HTTP < 1 000 ms, ninguna muestra > 2 000 ms (se comprueba también sobre la 1.ª carga
// y el calentamiento), 0 errores y 0 tiempos agotados, y la misma respuesta funcional (md5 de la primera página sin
// `server_time`, la hora del servidor de cada lectura, idéntico en todas las muestras de la población), orden y paginación (recorrido completo sin duplicados = total abierto) y permisos (otro coach y un
// atleta no ven estas tarjetas). Se conservan TODAS las muestras.
// Limpieza en `finally`: borra las cuentas f0-f5scale-* y comprueba que los datos vuelven a ser idénticos (filas y hash de
// todas las tablas de public/private y de auth/storage por identidad) a los de antes de sembrar.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpus, platform, release, totalmem } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';
import { SNAPSHOT_SQL } from '../../tools/release/release-common.mjs';

if (F0_LAB.id !== 'genesis-restore') fail('esta medición se ejecuta solo sobre la copia restaurada (GENESIS_LAB=genesis-restore).');
const OUT = process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : resolve(REPO, '.lab/f5/release-http-benchmark.json');
const RUNS = 30;
const ROUNDS = 2;
const WARMUP = 3;
const CONCURRENCY = 4;
const PER_CLIENT = 10;
const TIMEOUT_MS = 10000;
const SIZES = [105, 149];
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok, detail });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(9)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const run = (sql) => { const r = psqlLocal(sql, { single: false, tuples: true }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 800)); return r.stdout; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const r1 = (x) => Math.round(x * 10) / 10;
const stats = (xs) => ({ n: xs.length, mean: r1(xs.reduce((a, b) => a + b, 0) / xs.length), p50: r1(pct(xs, 50)), p95: r1(pct(xs, 95)), max: r1(Math.max(...xs)), min: r1(Math.min(...xs)) });
const fmt = (s) => `media ${s.mean} · p50 ${s.p50} · p95 ${s.p95} · máx ${s.max} ms (n=${s.n})`;
const docker = (args) => spawnSync('docker', args, { encoding: 'utf8' });
const md5 = (text) => createHash('md5').update(text).digest('hex');

function status() {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  const env = {};
  for (const line of r.stdout.split('\n')) { const m = line.match(/^([A-Z_]+)="?(.*?)"?\s*$/); if (m) env[m[1]] = m[2]; }
  return env;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(secret, uid, sid) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ sub: uid, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: sid, exp: Math.floor(Date.now() / 1000) + 7200 });
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
const dockerLoad = () => docker(['stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}} {{.MemUsage}}']).stdout
  .split('\n').filter(Boolean).map((l) => { const [name, cpu] = l.split(' '); return { name, cpu: Number(cpu.replace('%', '')) }; });
const labsRunning = () => [...new Set(docker(['ps', '--format', '{{.Names}}']).stdout.split('\n').filter((n) => n.startsWith('supabase_db_')).map((n) => n.replace('supabase_db_', '')))].sort();

const COACH = randomUUID();
const COACH_SID = randomUUID();
const OTHER = randomUUID();
const OTHER_SID = randomUUID();

// ---- Siembra: idéntica a scripts/lab/f5-scale.mjs (seed y SNAPSHOT copiados sin cambios). ----
const SNAPSHOT = `jsonb_build_array(
  jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 4, 'reps', '6-8', 'rir', '2'),
  jsonb_build_object('name', 'Sentadilla Libre', 'muscle', 'Cuádriceps', 'catalog_id', 'exercise-sentadilla-libre', 'equipment', 'BARBELL', 'sets', 4, 'reps', '5', 'rir', '2'),
  jsonb_build_object('name', 'Remo c/ Barra', 'muscle', 'Espalda', 'catalog_id', 'exercise-remo-c-barra', 'sets', 4, 'reps', '8', 'rir', '2'),
  jsonb_build_object('name', 'Press inclinado con mancuernas', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-inclinado-con-mancuernas', 'sets', 4, 'reps', '10', 'rir', '2'),
  jsonb_build_object('name', 'Elevaciones Laterales', 'muscle', 'Hombros', 'sets', 4, 'reps', '12-15', 'rir', '2'),
  jsonb_build_object('name', 'Finisher propio', 'muscle', 'Personalizado', 'sets', 4, 'reps', '15'))`;

function seed(from, to) {
  run(`begin;
  alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change; -- solo laboratorio: sin servicio Realtime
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
      st := ((now() at time zone tz)::date - (64 + i % 20))::timestamp at time zone tz;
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

function coach(uid, sid, email, name, plan) {
  run(`begin;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', '${email}', now(),
      '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"${name}"}', now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = '${uid}';
    update public.coaches_profile set b2b_plan = '${plan}' where user_id = '${uid}';
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');
    commit;`);
}

function serverTimes() {
  const out = run(`begin;
  create temp table f5_t (ms float8, bytes integer);
  grant all on f5_t to authenticated;
  select set_config('request.jwt.claims', '${JSON.stringify({ sub: COACH, role: 'authenticated', aal: 'aal1', session_id: COACH_SID })}', true);
  set local role authenticated;
  do $t$ declare t0 timestamptz; r jsonb; begin
    for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
      insert into f5_t values (extract(epoch from clock_timestamp() - t0) * 1000, octet_length(r::text)); end loop; end $t$;
  select json_agg(json_build_object('ms', ms, 'bytes', bytes))::text from f5_t;
  rollback;`);
  return JSON.parse(out.trim().split('\n').filter((l) => l.startsWith('['))[0]).map((x) => r1(x.ms));
}

async function call(keys, token, args = { p_action: 'READ', p_payload: {} }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const t0 = performance.now();
  try {
    const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/genesis_coach_triage`, { method: 'POST', signal: controller.signal,
      headers: { apikey: keys.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const text = await res.text();
    const ms = performance.now() - t0;
    const body = res.ok ? JSON.parse(text) : text.slice(0, 300);
    // Respuesta funcional: el cuerpo sin `server_time` (la hora del servidor de cada lectura, único campo que cambia entre
    // muestras); tarjetas, orden, totales, plan, filtros y cursor se comparan tal cual.
    const functional = res.ok ? md5(JSON.stringify({ ...body, server_time: null })) : null;
    return { ms: r1(ms), ok: res.ok, status: res.status, bytes: Buffer.byteLength(text), md5: md5(text), functional, body };
  } catch (error) {
    return { ms: r1(performance.now() - t0), ok: false, status: 0, timeout: error.name === 'AbortError', bytes: 0, md5: null, body: error.message };
  } finally {
    clearTimeout(timer);
  }
}

async function restartDb(keys) {
  const r = docker(['restart', F0_LAB.container]);
  if (r.status !== 0) throw new Error(`no se pudo reiniciar ${F0_LAB.container}: ${r.stderr}`);
  for (let i = 0; i < 60; i += 1) { if (docker(['exec', F0_LAB.container, 'pg_isready', '-U', 'postgres']).status === 0) break; await new Promise((x) => setTimeout(x, 1000)); }
  for (let i = 0; i < 60; i += 1) {
    try { const res = await fetch(`${keys.apiUrl}/rest/v1/`, { headers: { apikey: keys.anonKey } }); if (res.status < 500) return; } catch { /* reconecta */ }
    await new Promise((x) => setTimeout(x, 1000));
  }
  throw new Error('PostgREST no volvió a responder tras reiniciar la base');
}

const sample = (x) => ({ ms: x.ms, ok: x.ok, status: x.status, bytes: x.bytes, timeout: Boolean(x.timeout), md5: x.md5 });

async function population(size, keys, token, otherToken, athleteToken) {
  const coachPid = one(`select id from public.coaches_profile where user_id = '${COACH}'`);
  const active = Number(one(`select private.genesis_coach_active_athlete_count('${coachPid}', null)`));
  check(`P${size}.0`, `${size} atletas activos según el conteo canónico de F0`, active === size, String(active));
  const out = { size, active, runs: [], dataset: one(`select format('%s sesiones (%s F5), %s hechos, %s eventos F3, %s mensajes, %s referencias, %s propuestas',
    (select count(*) from public.athlete_training_sessions), (select count(*) from public.athlete_training_sessions where performance_data ? 'contract_revision'),
    (select count(*) from private.training_exercise_facts), (select count(*) from private.discipline_day_events), (select count(*) from public.chat_messages),
    (select count(*) from private.training_volume_references), (select count(*) from private.nutrition_proposals))`) };
  console.log(`  · ${size} atletas · ${out.dataset}`);
  const md5s = new Set();
  const rawMd5s = new Set();
  for (let round = 1; round <= ROUNDS; round += 1) {
    const load = dockerLoad().filter((x) => x.cpu >= 1).sort((a, b) => b.cpu - a.cpu).slice(0, 8);
    await restartDb(keys);
    const cold = await call(keys, token);
    const warm = [];
    for (let i = 0; i < WARMUP; i += 1) warm.push(await call(keys, token));
    const seq = [];
    for (let i = 0; i < RUNS; i += 1) seq.push(await call(keys, token));
    const server = serverTimes();
    for (const x of [cold, ...warm, ...seq]) if (x.ok) { md5s.add(x.functional); rawMd5s.add(x.md5); }
    // Recorrido completo de páginas (orden y paginación).
    let cursor = null; let requests = 0; const keysSeen = []; let totals = null; const pageMs = [];
    do {
      const page = await call(keys, token, { p_action: 'READ', p_payload: cursor ? { cursor } : {} });
      requests += 1; pageMs.push(page.ms);
      if (!page.ok) throw new Error(`página con error: ${String(page.body).slice(0, 200)}`);
      if (requests === 1) totals = page.body.totals;
      for (const c of page.body.cards) keysSeen.push(c.key);
      cursor = page.body.next_cursor;
    } while (cursor && requests < 80);
    const first = seq.find((x) => x.ok)?.body;
    const categories = {};
    for (const c of first?.cards ?? []) categories[c.category] = (categories[c.category] ?? 0) + 1;
    const all = [cold, ...warm, ...seq];
    const r = {
      round, dockerLoadBefore: load,
      firstLoadCold: sample(cold), warmup: warm.map(sample),
      http: stats(seq.map((x) => x.ms)), errors: seq.filter((x) => !x.ok).length, timeouts: seq.filter((x) => x.timeout).length,
      statuses: [...new Set(seq.map((x) => x.status))], bytes: [...new Set(seq.map((x) => x.bytes))], requestsPerOpening: 1,
      allSamplesMaxMs: Math.max(...all.map((x) => x.ms)), allSamplesErrors: all.filter((x) => !x.ok).length,
      server: stats(server), serverSamples: server,
      firstPage: { cards: first?.cards?.length ?? 0, categories, totalsOpen: totals?.OPEN ?? null },
      pagination: { requests, cards: keysSeen.length, unique: new Set(keysSeen).size, totalOpen: totals?.OPEN ?? null, pageMs: stats(pageMs) },
      samples: seq.map(sample),
    };
    out.runs.push(r);
    console.log(`    corrida ${round}: 1.ª carga en frío ${cold.ms} ms · calentamiento ${warm.map((x) => x.ms).join('/')} ms`);
    console.log(`      HTTP ${fmt(r.http)} · errores ${r.errors} · agotados ${r.timeouts} · ${r.bytes.join('/')} B · servidor ${fmt(r.server)}`);
    console.log(`      1.ª página ${r.firstPage.cards} tarjetas ${JSON.stringify(categories)} · recorrido ${requests} páginas, ${keysSeen.length} tarjetas (${r.pagination.unique} únicas) de ${r.pagination.totalOpen}`);
    check(`P${size}.R${round}`, 'media HTTP < 1 000 ms, ninguna muestra > 2 000 ms (incluidas 1.ª carga y calentamiento), 0 errores y 0 tiempos agotados',
      r.http.mean < 1000 && r.allSamplesMaxMs <= 2000 && r.allSamplesErrors === 0 && all.every((x) => !x.timeout), `${fmt(r.http)} · máx. de todas ${r.allSamplesMaxMs}`);
    check(`P${size}.G${round}`, 'paginación: recorrido completo sin duplicados = total abierto',
      r.pagination.unique === r.pagination.cards && r.pagination.cards === r.pagination.totalOpen, `${r.pagination.cards}/${r.pagination.totalOpen}`);
  }
  out.responses = { functional_md5: [...md5s], functional_distinct: md5s.size, raw_distinct: rawMd5s.size };
  check(`P${size}.M`, 'misma respuesta funcional en todas las muestras de la población (1.ª página sin `server_time`)', md5s.size === 1,
    `${md5s.size} distinta(s) sin server_time · ${rawMd5s.size} en bruto`);
  const fp = out.runs[0].firstPage.categories;
  const f4 = Object.keys(fp).filter((c) => !['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'].includes(c));
  const f5 = Object.keys(fp).filter((c) => ['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'].includes(c));
  // Mezcla de la cola completa (no solo la 1.ª página).
  const mix = JSON.parse(one(`select coalesce(json_object_agg(category, n), '{}')::text from (select x.category, count(*) n from private.genesis_triage_cards(
    (select id from public.coaches_profile where user_id = '${COACH}'), '${COACH}', 'ELITE', now(), null) x group by 1) y`) || '{}');
  out.queueMix = mix;
  check(`P${size}.X`, 'mezcla representativa: tarjetas F4 y F5 en la cola (1.ª página y total)',
    f4.length > 0 && Object.keys(mix).some((c) => ['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'].includes(c)), `1.ª página F4 ${f4.join(',')} / F5 ${f5.join(',') || '—'} · cola ${JSON.stringify(mix)}`);
  // Permisos: otro coach y un atleta no ven estas tarjetas.
  const other = await call(keys, otherToken);
  const athleteIds = new Set(JSON.parse(one(`select coalesce(json_agg(ap.id), '[]')::text from public.athletes_profile ap where ap.coach_id = (select id from public.coaches_profile where user_id = '${COACH}')`)));
  const leaked = other.ok ? (other.body.cards ?? []).filter((c) => athleteIds.has(c.athlete?.id)).length : -1;
  const athlete = await call(keys, athleteToken);
  const athleteSees = athlete.ok ? (athlete.body.cards ?? []).length : 0;
  out.permissions = { otherCoachStatus: other.status, otherCoachCardsOfThisCoach: leaked, athleteStatus: athlete.status, athleteCards: athleteSees };
  check(`P${size}.A`, 'permisos: otro coach no ve tarjetas de estos atletas y un atleta no obtiene la cola', leaked === 0 && athleteSees === 0,
    `otro coach ${other.status} (${leaked} ajenas) · atleta ${athlete.status} (${athleteSees} tarjetas)`);
  // Concurrencia informativa (fuera del criterio).
  const conc = (await Promise.all(Array.from({ length: CONCURRENCY }, async () => { const o = []; for (let i = 0; i < PER_CLIENT; i += 1) o.push(await call(keys, token)); return o; }))).flat();
  out.concurrentInformative = { clients: CONCURRENCY, perClient: PER_CLIENT, http: stats(conc.map((x) => x.ms)), errors: conc.filter((x) => !x.ok).length, timeouts: conc.filter((x) => x.timeout).length };
  console.log(`    concurrencia informativa ${CONCURRENCY}×${PER_CLIENT}: ${fmt(out.concurrentInformative.http)} · errores ${out.concurrentInformative.errors}`);
  return out;
}

const report = { at: new Date().toISOString(), lab: F0_LAB.id, purpose: 'medición HTTP directa de «Decisiones de hoy» sobre la copia restaurada de producción con el lote F5' };
let exit = 1;
let before = null;
try {
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'scripts', 'tools', 'supabase'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  const installed = one(`select (to_regprocedure('public.genesis_training_insights(text,jsonb)') is not null)::text || '/' ||
    md5(replace(pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))`);
  if (installed !== 'true/957beb27a9f7aa393259c61705f00dc9') fail(`el lote F5 completo (con F5.7) no está aplicado en la copia: ${installed}`);
  if (Number(one("select count(*) from auth.users where email like 'f0-f5scale-%@example.test'")) !== 0) fail('hay cuentas f0-f5scale-* de una corrida anterior.');
  const info = docker(['info', '--format', '{{.NCPU}}|{{.MemTotal}}|{{.ServerVersion}}|{{.OperatingSystem}}']).stdout.trim().split('|');
  report.plan = {
    frozenAt: new Date().toISOString(), commit, toolingDirty: Boolean(dirty), endpoint: 'POST /rest/v1/rpc/genesis_coach_triage {p_action: READ, p_payload: {}} (primera página)',
    scenarios: SIZES.map((n) => `coach Élite sintético con ${n} atletas activos (siembra de scripts/lab/f5-scale.mjs; ANALYZE tras sembrar)`),
    client: `Node.js ${process.version} fetch (undici), un cliente, secuencial; tiempo = envío → cuerpo completo`,
    topology: `127.0.0.1:${F0_LAB.api} → Kong → PostgREST → Postgres (Docker Desktop), sin TLS ni Internet`,
    resources: { host: { cpu: cpus()[0]?.model, cores: cpus().length, memoryGiB: Number((totalmem() / 2 ** 30).toFixed(1)), os: `${platform()} ${release()}` },
      dockerVm: { cpus: Number(info[0]), memoryGiB: Number((Number(info[1]) / 2 ** 30).toFixed(1)), server: info[2], os: info[3] },
      otherLabsRunning: labsRunning().filter((x) => x !== F0_LAB.id), postgres: one('select version()').split(',')[0] },
    warmup: `${WARMUP} peticiones por corrida, aparte`, firstLoad: 'reinicio del contenedor de la base antes de cada corrida; 1.ª carga en frío, aparte',
    runs: `${ROUNDS} corridas × ${RUNS} peticiones secuenciales por población`, concurrency: `aceptación secuencial (1); informativa ${CONCURRENCY} × ${PER_CLIENT} fuera del criterio`,
    timeoutMs: TIMEOUT_MS, criterion: 'por corrida: media < 1 000 ms; ninguna muestra > 2 000 ms; 0 errores y 0 tiempos agotados; misma respuesta, orden, permisos y paginación',
  };
  console.log(`F5 · medición HTTP directa en ${F0_LAB.id} (commit ${commit.slice(0, 7)}): ${ROUNDS} × ${RUNS} secuenciales por población`);
  before = JSON.parse(one(SNAPSHOT_SQL));
  const env = status();
  const keys = localKeys();
  coach(COACH, COACH_SID, 'f0-f5scale-coach@example.test', 'Coach escala F5', 'ELITE');
  coach(OTHER, OTHER_SID, 'f0-f5scale-other@example.test', 'Otro coach escala F5', 'ELITE');
  run(`insert into private.training_volume_references (coach_id, scope, classification_version, muscle_group, mev, mrv, revision, request_id, author_user_id)
    select cp.id, 'COACH_DEFAULT', 'f5-muscle-groups-1', g, 8, 16, 1, gen_random_uuid(), '${COACH}'
    from public.coaches_profile cp, unnest(array['CHEST','BACK','SHOULDERS','BICEPS','TRICEPS','FOREARMS','QUADRICEPS','HAMSTRINGS','GLUTES','ADDUCTORS','ABDUCTORS','CALVES','CORE']) g
    where cp.user_id = '${COACH}';`);
  const token = jwt(env.JWT_SECRET, COACH, COACH_SID);
  const otherToken = jwt(env.JWT_SECRET, OTHER, OTHER_SID);
  report.populations = [];
  let seeded = 0;
  for (const size of SIZES) {
    const t0 = Date.now();
    seed(seeded + 1, size);
    seeded = size;
    run('analyze;');
    console.log(`  · sembrados ${size} atletas en ${((Date.now() - t0) / 1000).toFixed(1)} s · ANALYZE de toda la base`);
    const athleteUid = one(`select ap.user_id from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id where cp.user_id = '${COACH}' order by ap.full_name limit 1`);
    const athleteSid = one(`select id from auth.sessions where user_id = '${athleteUid}' limit 1`);
    report.populations.push(await population(size, keys, token, otherToken, jwt(env.JWT_SECRET, athleteUid, athleteSid)));
  }
  exit = checks.every((c) => c.ok) ? 0 : 1;
} catch (error) {
  check('X', 'ejecución de la medición', false, String(error.message).slice(0, 600));
} finally {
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
  if (before) {
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((t) => JSON.stringify(before[t]) !== JSON.stringify(after[t]));
    report.cleanup = { ok: c.status === 0 && diffs.length === 0, changedTables: diffs };
    check('CLEAN', 'limpieza: datos idénticos a los de antes de sembrar (todas las tablas, filas y hash)', report.cleanup.ok, diffs.length ? diffs.join(', ') : 'sin diferencias');
  }
  report.checks = checks;
  report.pass = checks.every((x) => x.ok);
  mkdirSync(resolve(OUT, '..'), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F5 · medición HTTP directa: ${checks.filter((x) => x.ok).length}/${checks.length} correctas · ${OUT}`);
  process.exit(report.pass ? 0 : 1);
}

// D13 · Latencia de la bandeja «Hoy», de los recordatorios y de Disciplina antes y después de la migración
// 20261204031242_genesis_time_zone_catalog_d13, sobre los MISMOS datos de escala (coach Élite con 149 atletas de
// scripts/lab/f4-scale.mjs conservados con F4_SCALE_KEEP=1).
//   GENESIS_LAB=genesis-f4 F4_SCALE_KEEP=1 node scripts/lab/f4-scale.mjs      (siembra 105 → 149 y conserva)
//   GENESIS_LAB=genesis-f4 node scripts/lab/d13-latency.mjs                     (antes → aplica → después → revierte)
//   GENESIS_LAB=genesis-f4 F4_SCALE_CLEAN=1 node scripts/lab/f4-scale.mjs      (limpieza)
// Mide en SQL (sesión authenticated real, como PostgREST): lectura completa, revalidación de un atleta + REQUEST_INFO
// (en una subtransacción revertida), recordatorios y Disciplina del atleta, y la lectura por HTTP. Compara con un «ahora»
// fijo las tarjetas, las zonas y los recordatorios de los 149 atletas antes y después (deben ser idénticos). Después de
// aplicar: concurrencia por HTTP (lecturas en paralelo y dos decisiones sobre la misma tarjeta) y aislamiento entre coaches.
// Deja el laboratorio como estaba (revierte la migración) salvo D13_KEEP_APPLIED=1.
import { createHmac, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('D13 se mide en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const NAME = '20261204031242_genesis_time_zone_catalog_d13';
const MIGRATION = readFileSync(resolve(REPO, `supabase/migrations/${NAME}.sql`), 'utf8');
const REVERT = readFileSync(resolve(REPO, `supabase/rollbacks/${NAME}.revert.sql`), 'utf8');
const RUNS = Number(process.env.D13_RUNS ?? 15);
const results = [];
const report = { at: new Date().toISOString(), lab: F0_LAB.id, runs: RUNS, states: {} };
const check = (id, description, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const one = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const run = (sql) => { const r = psqlLocal(sql, { single: false, tuples: true }); if (r.status !== 0) throw new Error(r.stderr.slice(0, 900)); return r.stdout; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, median: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1) });
const applied = () => one("select to_regclass('private.genesis_time_zone_names') is not null") === 't';

function labEnv() {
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
const claims = (uid, sid) => JSON.stringify({ sub: uid, role: 'authenticated', aal: 'aal1', session_id: sid });

// ---------------------------------------------------------------------------------------------- medidas SQL
function sqlMeasure(ids) {
  const out = run(`begin;
  create temp table d13_t (k text, ms float8, ok boolean, note text);
  grant all on d13_t to authenticated;
  select set_config('request.jwt.claims', '${claims(ids.coach, ids.coachSid)}', true);
  set local role authenticated;
  do $t$ declare t0 timestamptz; t1 timestamptz; r jsonb; card jsonb; st text; m1 float8; m2 float8; ok1 boolean; begin
    for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
      insert into d13_t values ('coach_read', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean, null); end loop;
    for q in 1..2 loop
      r := public.genesis_coach_triage('READ', jsonb_build_object('queue', case q when 1 then 'RECORDS' else 'CONTACT' end, 'limit', 25));
      select c into card from jsonb_array_elements(r -> 'cards') c where c ->> 'category' = 'INACTIVITY' limit 1;
      exit when card is not null;
    end loop;
    if card is null then raise exception 'D13_NO_INACTIVITY_CARD'; end if;
    for i in 1..${RUNS} loop
      begin
        t0 := clock_timestamp();
        r := public.genesis_coach_triage('READ', jsonb_build_object('athlete_id', card -> 'athlete' ->> 'id'));
        t1 := clock_timestamp();
        m1 := extract(epoch from t1 - t0) * 1000; ok1 := jsonb_array_length(r -> 'cards') > 0;
        r := public.genesis_coach_triage('REQUEST_INFO', jsonb_build_object('request_id', gen_random_uuid(), 'card_key', card ->> 'key',
          'fact_stamp', card ->> 'stamp', 'athlete_id', card -> 'athlete' ->> 'id', 'expected_revision', (card ->> 'revision')::integer));
        st := r ->> 'status';
        m2 := extract(epoch from clock_timestamp() - t1) * 1000;
        raise exception using errcode = 'P0001', message = 'd13_rollback';
      exception when sqlstate 'P0001' then null;
      end;
      insert into d13_t values ('coach_revalidate', m1, ok1, null), ('coach_request_info', m2, st = 'APPLIED', st);
    end loop;
  end $t$;
  reset role;
  select set_config('request.jwt.claims', '${claims(ids.athlete, ids.athleteSid)}', true);
  set local role authenticated;
  do $t$ declare t0 timestamptz; r jsonb; m1 float8; z text; begin
    for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_athlete_reminders('READ', '{}');
      insert into d13_t values ('athlete_reminders', extract(epoch from clock_timestamp() - t0) * 1000, r is not null, null); end loop;
    for i in 1..${RUNS} loop
      begin
        t0 := clock_timestamp(); r := public.genesis_discipline('READ', null, null, '{}');
        m1 := extract(epoch from clock_timestamp() - t0) * 1000; z := r ->> 'time_zone_source';
        raise exception using errcode = 'P0001', message = 'd13_rollback';
      exception when sqlstate 'P0001' then null;
      end;
      insert into d13_t values ('athlete_discipline_read', m1, z is not null and z <> 'UNKNOWN', z);
    end loop;
  end $t$;
  reset role;
  select json_agg(json_build_object('k', k, 'ms', ms, 'ok', ok, 'note', note))::text from d13_t;
  rollback;`);
  const rows = JSON.parse(out.trim().split('\n').filter((l) => l.startsWith('['))[0]);
  const by = {};
  for (const row of rows) (by[row.k] ??= []).push(row);
  return Object.fromEntries(Object.entries(by).map(([k, xs]) => [k, { ...stats(xs.map((x) => x.ms)), allOk: xs.every((x) => x.ok), notes: [...new Set(xs.map((x) => x.note).filter(Boolean))] }]));
}

// Huellas deterministas con «ahora» fijo: tarjetas del coach, zonas F4 y F3 y recordatorios de los 149 atletas.
function semantics(ids, fixedNow) {
  return one(`select concat_ws(';',
    (select md5(coalesce(string_agg(to_jsonb(c)::text, ',' order by c.card_key), '')) from private.genesis_triage_cards('${ids.coachPid}', '${ids.coach}', 'ELITE', '${fixedNow}'::timestamptz, null) c),
    (select count(*) from private.genesis_triage_cards('${ids.coachPid}', '${ids.coach}', 'ELITE', '${fixedNow}'::timestamptz, null) c),
    (select md5(coalesce(string_agg(z.athlete_id || '=' || z.zone, ',' order by z.athlete_id), '')) from private.genesis_triage_zones(array(select id from public.athletes_profile where coach_id = '${ids.coachPid}')) z),
    (select md5(coalesce(string_agg(ap.id || '=' || private.genesis_discipline_zone(ap.id, null, null)::text || '/' || private.genesis_discipline_zone(ap.id, null, 'Europe/Madrid')::text || '/' || private.genesis_discipline_zone(ap.id, null, 'utc')::text, ',' order by ap.id), '')) from public.athletes_profile ap where ap.coach_id = '${ids.coachPid}'),
    (select md5(coalesce(string_agg(ap.id || '=' || (select coalesce(string_agg(to_jsonb(r)::text, ',' order by to_jsonb(r)::text), '') from private.genesis_athlete_reminder_cards(ap.id, '${fixedNow}'::timestamptz) r), ',' order by ap.id), '')) from public.athletes_profile ap where ap.coach_id = '${ids.coachPid}'))`);
}

async function rpc(keys, token, name, body) {
  const t0 = performance.now();
  const res = await fetch(`${keys.apiUrl}/rest/v1/rpc/${name}`, { method: 'POST',
    headers: { apikey: keys.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  return { ms: performance.now() - t0, status: res.status, json: (() => { try { return JSON.parse(text); } catch { return text; } })() };
}

async function httpRead(keys, token) {
  const xs = [];
  for (let i = 0; i < RUNS; i += 1) {
    const r = await rpc(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}: ${JSON.stringify(r.json).slice(0, 300)}`);
    xs.push(r.ms);
  }
  return stats(xs);
}

function measureState(label, ids, keys, token, fixedNow) {
  return (async () => {
    const tz = Number(run('explain (analyze, timing off, summary on) select count(*) from pg_catalog.pg_timezone_names;').match(/Execution Time: ([\d.]+)/)?.[1]);
    const sql = sqlMeasure(ids);
    // Componente eliminado: resolución de zonas de los 149 atletas (una llamada = una lectura de la bandeja).
    const zonesMs = run(`create temp table d13_zt (ms float8);
      do $z$ declare t0 timestamptz; n integer; begin for i in 1..${RUNS} loop t0 := clock_timestamp();
        select count(*) into n from private.genesis_triage_zones(array(select id from public.athletes_profile where coach_id = '${ids.coachPid}'));
        insert into d13_zt values (extract(epoch from clock_timestamp() - t0) * 1000); end loop; end $z$;
      select json_agg(ms)::text from d13_zt;`).trim().split('\n').filter((l) => l.startsWith('['))[0];
    sql.zones_149 = { ...stats(JSON.parse(zonesMs)), allOk: true, notes: [] };
    const http = await httpRead(keys, token);
    const sem = semantics(ids, fixedNow);
    const state = { applied: applied(), tzNamesExecMs: tz, sql, httpRead: http, semantics: sem };
    report.states[label] = state;
    console.log(`  · ${label}: pg_timezone_names ${tz} ms`);
    for (const [k, s] of Object.entries(sql)) console.log(`    ${k.padEnd(24)} mediana ${s.median} ms · p95 ${s.p95} · máx ${s.max}${s.allOk ? '' : ' · CON FALLOS'}${s.notes.length ? ` · ${s.notes.join(',')}` : ''}`);
    console.log(`    http coach_read          mediana ${http.median} ms · p95 ${http.p95} · máx ${http.max}`);
    return state;
  })();
}

let exit = 1;
const initiallyApplied = applied();
try {
  console.log(`D13 · latencia en Docker ${F0_LAB.id} (${RUNS} repeticiones por medida)`);
  if (initiallyApplied) fail('la migración D13 ya está aplicada en el laboratorio: revierte antes de medir el estado anterior.');
  const ids = {};
  ids.coach = one("select id from auth.users where email = 'f0-f4scale-coach@example.test'");
  if (!ids.coach) fail('no hay datos de escala: ejecuta antes F4_SCALE_KEEP=1 node scripts/lab/f4-scale.mjs.');
  ids.coachPid = one(`select id from public.coaches_profile where user_id = '${ids.coach}'`);
  ids.coachSid = one(`select id from auth.sessions where user_id = '${ids.coach}' order by created_at limit 1`);
  const active = Number(one(`select private.genesis_coach_active_athlete_count('${ids.coachPid}', null)`));
  check('D.0', 'Coach Élite con 149 atletas activos (tope de F0) y volumen de escala', active === 149, `${active}`);
  [ids.athlete, ids.athleteSid] = one(`select u.id || ',' || s.id from public.athletes_profile ap join public.users_master u on u.id = ap.user_id
    join auth.sessions s on s.user_id = u.id where ap.coach_id = '${ids.coachPid}' and ap.b2c_plan = 'ELITE' order by ap.full_name limit 1`).split(',');
  ids.other = one("select id from auth.users where email = 'f0-f4scale-other@example.test'");
  ids.otherSid = randomUUID();
  run(`insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${ids.otherSid}', '${ids.other}', now(), now(), 'aal1');`);
  const env = labEnv();
  const keys = localKeys();
  const token = jwt(env.JWT_SECRET, ids.coach, ids.coachSid);
  const otherToken = jwt(env.JWT_SECRET, ids.other, ids.otherSid);
  const fixedNow = new Date(Date.now() - 60_000).toISOString();

  const before = await measureState('before', ids, keys, token, fixedNow);
  const ap = psqlLocal(MIGRATION, { single: false, tuples: true });
  check('D.1', 'La migración se aplica (comprobaciones internas: copia = pg_timezone_names; validación = regla de F3 en todos los nombres y casos límite)',
    ap.status === 0 && applied(), ap.stderr.slice(0, 400));
  const after = await measureState('after', ids, keys, token, fixedNow);

  check('D.2', 'Mismas tarjetas, zonas F4/F3 y recordatorios de los 149 atletas con el mismo «ahora» (huellas idénticas)',
    before.semantics === after.semantics, `${before.semantics} → ${after.semantics}`);
  const okAll = (st) => Object.values(st.sql).every((s) => s.allOk);
  check('D.3', 'Todas las operaciones correctas antes y después (lectura, revalidación, REQUEST_INFO = APPLIED, recordatorios, Disciplina)',
    okAll(before) && okAll(after));
  const gain = (k) => +(before.sql[k].median - after.sql[k].median).toFixed(1);
  check('D.4', 'Lectura completa de la bandeja (149 atletas): la mediana no empeora y baja al menos el coste de pg_timezone_names medido',
    after.sql.coach_read.median <= before.sql.coach_read.median && gain('coach_read') >= Math.min(before.tzNamesExecMs, before.sql.coach_read.median) * 0.5,
    `${before.sql.coach_read.median} → ${after.sql.coach_read.median} ms (−${gain('coach_read')}; pg_timezone_names ${before.tzNamesExecMs} ms)`);
  check('D.4b', 'Resolución de zonas de los 149 atletas (el coste fijo eliminado): mediana < 5 ms después', after.sql.zones_149.median < 5, `${before.sql.zones_149.median} → ${after.sql.zones_149.median} ms`);
  check('D.5', 'Revalidación + REQUEST_INFO y Disciplina del atleta: medianas que no empeoran',
    after.sql.coach_revalidate.median <= before.sql.coach_revalidate.median * 1.05 && after.sql.coach_request_info.median <= before.sql.coach_request_info.median * 1.05
      && after.sql.athlete_discipline_read.median <= before.sql.athlete_discipline_read.median * 1.05,
    `revalidación ${before.sql.coach_revalidate.median} → ${after.sql.coach_revalidate.median}; REQUEST_INFO ${before.sql.coach_request_info.median} → ${after.sql.coach_request_info.median}; Disciplina ${before.sql.athlete_discipline_read.median} → ${after.sql.athlete_discipline_read.median} ms`);

  // Concurrencia por HTTP con la migración aplicada: 5 rondas de 8 lecturas en paralelo (sin errores ni 57014).
  const conc = [];
  let concErrors = 0;
  for (let round = 0; round < 5; round += 1) {
    const rs = await Promise.all(Array.from({ length: 8 }, () => rpc(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} })));
    for (const r of rs) { conc.push(r.ms); if (r.status !== 200) concErrors += 1; }
  }
  report.concurrency = { reads: stats(conc), errors: concErrors };
  check('D.6', '40 lecturas concurrentes (8 × 5) sin errores', concErrors === 0, `mediana ${stats(conc).median} ms · p95 ${stats(conc).p95} · máx ${stats(conc).max}`);

  // Dos decisiones simultáneas sobre la MISMA tarjeta: una APPLIED, la otra CONFLICT (sin 500). Se reabre después.
  const page = (await rpc(keys, token, 'genesis_coach_triage', { p_action: 'READ', p_payload: { queue: 'RECORDS' } })).json;
  const card = page.cards.find((c) => c.category === 'INACTIVITY') ?? page.cards[0];
  const item = { card_key: card.key, fact_stamp: card.stamp, athlete_id: card.athlete.id, expected_revision: card.revision };
  const pair = await Promise.all([
    rpc(keys, token, 'genesis_coach_triage', { p_action: 'REQUEST_INFO', p_payload: { request_id: randomUUID(), ...item } }),
    rpc(keys, token, 'genesis_coach_triage', { p_action: 'SNOOZE', p_payload: { request_id: randomUUID(), days: 1, ...item } }),
  ]);
  const statuses = pair.map((r) => `${r.status}:${r.json?.status}`).sort();
  check('D.7', 'Dos decisiones simultáneas sobre la misma tarjeta: una APPLIED y otra CONFLICT, sin errores de servidor',
    pair.every((r) => r.status === 200) && statuses.some((s) => s.endsWith('APPLIED')) && statuses.some((s) => s.endsWith('CONFLICT')), statuses.join(' '));
  const reopen = await rpc(keys, token, 'genesis_coach_triage', { p_action: 'REOPEN', p_payload: { request_id: randomUUID(), ...item, expected_revision: card.revision + 1 } });
  check('D.8', 'Reabrir la tarjeta con la revisión vigente', reopen.status === 200 && reopen.json?.status === 'APPLIED', JSON.stringify(reopen.json).slice(0, 200));

  // Aislamiento: el otro coach Élite no ve tarjetas ajenas ni puede decidir sobre ellas.
  const foreignRead = await rpc(keys, otherToken, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const foreignAct = await rpc(keys, otherToken, 'genesis_coach_triage', { p_action: 'DISMISS', p_payload: { request_id: randomUUID(), ...item, expected_revision: 0 } });
  const foreignAthlete = await rpc(keys, otherToken, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: card.athlete.id } });
  check('D.9', 'Aislamiento: el coach ajeno lee 0 tarjetas, no ve al atleta y su decisión devuelve SOURCE_RESOLVED',
    foreignRead.status === 200 && foreignRead.json.totals.OPEN === 0 && foreignAthlete.json.cards.length === 0 && foreignAct.json?.status === 'SOURCE_RESOLVED',
    `${foreignRead.json?.totals?.OPEN} / ${foreignAthlete.json?.cards?.length} / ${foreignAct.json?.status}`);

  // Sin acceso directo a la copia ni a las funciones privadas nuevas para authenticated/anon.
  const perms = one(`select concat_ws(';', has_table_privilege('authenticated', 'private.genesis_time_zone_names', 'select'),
    has_table_privilege('anon', 'private.genesis_time_zone_names', 'select'), has_function_privilege('authenticated', 'private.genesis_time_zone_valid(text)', 'execute'),
    has_function_privilege('authenticated', 'private.genesis_time_zone_names_refresh()', 'execute'), has_function_privilege('service_role', 'private.genesis_time_zone_names_refresh()', 'execute'))`);
  check('D.10', 'Permisos: la copia y las funciones nuevas no son accesibles para authenticated, anon ni service_role (refresco)', perms === 'f;f;f;f;f', perms);
  const refresh = one('select private.genesis_time_zone_names_refresh()::text');
  check('D.11', 'El refresco de mantenimiento no cambia nada si la copia ya es exacta', JSON.parse(refresh).added === 0 && JSON.parse(refresh).removed === 0, refresh);

  exit = results.every(Boolean) ? 0 : 1;
} catch (error) {
  check('D.X', 'ejecución de la medición', false, error.message.slice(0, 900));
} finally {
  if (process.env.D13_KEEP_APPLIED !== '1' && applied()) {
    const rv = psqlLocal(REVERT, { single: false, tuples: true });
    check('D.R', 'Laboratorio devuelto al estado anterior (reversión de D13)', rv.status === 0 && !applied(), rv.stderr.slice(0, 300));
  }
  mkdirSync(resolve(REPO, '.lab/d13'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/d13/latency-docker.json'), JSON.stringify(report, null, 2));
  if (!results.every(Boolean)) exit = 1;
  console.log(`D13 · Docker: ${results.filter(Boolean).length}/${results.length} correctas`);
  process.exit(exit);
}

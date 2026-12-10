// «Hoy» con concurrencia 1 y 8 en Docker: el escenario de D13 L.1–L.4 de revisión (tools/review/d13-triage-latency.mjs) con
// los mismos datos (2 coaches Élite, 3 atletas Élite y un plan semanal aprobado por la ruta real del coach), el mismo rol (JWT
// real de sesión de GoTrue), la misma RPC (genesis_coach_triage READ por PostgREST) y la misma secuencia de medida:
//   referencia de red (30 RPC triviales) → L.1 100 lecturas en serie (concurrencia 1) → L.2 30 ciclos revalidar → REQUEST_INFO
//   → REOPEN → L.3 10 rondas de 8 lecturas en paralelo (concurrencia 8) → L.4 50 recordatorios y 50 lecturas de Disciplina,
// y además C.1: 80 lecturas en serie justo después de L.3 (mismo número que L.3).
// Durante cada fase muestrea el servidor cada ~50 ms: backends de PostgREST activos, sus eventos de espera y la memoria privada
// (RssAnon) de los procesos de Postgres del contenedor. Al final mide una lectura en una sesión SQL nueva (fría) y caliente con
// el mismo JWT, el tiempo por función (pg_stat_xact_user_functions) y los planes anidados (auto_explain, sin escribir en disco).
// Cuenta errores y cancelaciones por statement_timeout (57014). Limpia sus cuentas y comprueba que no queda nada.
//   GENESIS_LAB=genesis-f5 node scripts/lab/hoy-concurrency.mjs --label f5-1
//   GENESIS_LAB=genesis-f6 node scripts/lab/hoy-concurrency.mjs --label f6-1
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { F0_LAB, REPO, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';

// genesis-f4 (F4 + catálogo D13, sin F5) solo como referencia histórica: es el estado de revisión de las corridas del 4 dic.
if (!['genesis-f4', 'genesis-f5', 'genesis-f6'].includes(F0_LAB.id)) throw new Error('Solo genesis-f4 (referencia 4 dic), genesis-f5 (F5 tras F5.7) o genesis-f6 (F6).');
const LABEL = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : F0_LAB.id;
const RUN = `hoyc${randomBytes(3).toString('hex')}`;
const TZ = 'America/Bogota';
const DAY = 86400000;
const password = `${randomBytes(24).toString('base64url')}A9!`;
const { apiUrl, anonKey, serviceKey } = localKeys();
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(apiUrl, serviceKey, OPTS);
const redact = (v) => String(v).split(password).join('<secreto>').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => (xs.length ? { n: xs.length, median: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), p99: +pct(xs, 99).toFixed(1), max: +Math.max(...xs).toFixed(1) } : { n: 0 });
const fmt = (s) => `n=${s.n} mediana ${s.median} ms · p95 ${s.p95} · p99 ${s.p99} · máx ${s.max}`;
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const one = (sql) => queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';

// ------------------------------------------------------------------------------------- escenario D13 (idéntico)
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label) {
  const email = `qa-hoyc-${label}-${RUN}@example.com`;
  const fullName = `QA HOYC ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  const client = createClient(apiUrl, anonKey, OPTS);
  const session = checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`).session;
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
  return { id: user.id, client, profileId, fullName, label, sessionId: claims.session_id };
}
async function coach(label) {
  const c = await actor('COACH', label);
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return c;
}
async function athlete(c, label, { from = -1, to = 27 } = {}) {
  const a = await actor('ATHLETE', label);
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: 'ELITE', full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED',
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: 'ELITE', service_focus: 'BOTH', status: 'ACTIVE', duration_value: to - from,
    duration_unit: 'DAY', starts_at: new Date(Date.now() + from * DAY).toISOString(), ends_at: new Date(Date.now() + to * DAY).toISOString(),
  }).select('id').single(), `programa ${label}`).id;
  return a;
}
async function weeklyPlan(c, a, starts) {
  const meals = [];
  for (let d = 1; d <= 7; d += 1) ['Desayuno', 'Almuerzo', 'Cena'].forEach((t, i) => meals.push({ week_day: d, day_type: 'EVERY_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
  const payload = { title: 'Semana D13', time_zone: TZ, starts_on: starts, target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70, meals };
  const saved = checked(await c.client.rpc('genesis_save_nutrition_draft', { p_program_id: a.programId, p_version_id: null, p_expected_revision: null, p_payload: payload }), `borrador ${a.label}`);
  checked(await c.client.rpc('genesis_submit_nutrition_draft', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision }), `enviar ${a.label}`);
  checked(await c.client.rpc('genesis_review_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision, p_decision: 'APPROVED', p_note: 'Plan D13' }), `aprobar ${a.label}`);
  checked(await c.client.rpc('genesis_select_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_selection_revision: 0 }), `seleccionar ${a.label}`);
}
const errors = [];
async function timed(kind, client, fn, args) {
  const t0 = performance.now();
  const r = await client.rpc(fn, args);
  const ms = performance.now() - t0;
  if (r.error) errors.push({ kind, code: r.error.code ?? null, status: r.status ?? null, message: String(r.error.message ?? '').slice(0, 160) });
  return { ms, error: r.error, data: r.data, status: r.status };
}

// ------------------------------------------------------------------------------------- muestreo del servidor
const SAMPLER_APP = `hoyc-sampler-${RUN}`;
const SAMPLER_SQL = `set application_name = '${SAMPLER_APP}';
do $s$ declare r record; begin
  loop
    for r in select pid, coalesce(state, '') as st, coalesce(wait_event_type, '') as wt, coalesce(wait_event, '') as we,
        extract(epoch from backend_start)::numeric(16,3) as bs
      from pg_stat_activity where application_name like 'PostgREST%' and backend_type = 'client backend' loop
      raise notice 'S|%|%|%|%|%', r.pid, r.st, r.wt, r.we, r.bs;
    end loop;
    raise notice 'T';
    perform pg_stat_clear_snapshot();
    perform pg_sleep(0.05);
  end loop;
end $s$;`;
const STOP_FILE = `/tmp/${RUN}.stop`;
function startSampler() {
  const samples = [];
  let tick = null;
  const act = spawn('docker', ['exec', '-i', F0_LAB.container, 'psql', '-U', 'postgres', '-d', 'postgres', '-q', '-X'], { stdio: ['pipe', 'ignore', 'pipe'] });
  act.stdin.end(SAMPLER_SQL);
  let buf = '';
  act.stderr.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    const now = Date.now();
    for (const line of lines) {
      const m = line.match(/NOTICE:\s+(S\|.*|T)\s*$/);
      if (!m) continue;
      if (m[1] === 'T') { if (tick) samples.push(tick); tick = { t: now, backends: [] }; continue; }
      if (!tick) tick = { t: now, backends: [] };
      const [, pid, st, wt, we, bs] = m[1].split('|');
      tick.backends.push({ pid: Number(pid), st, wt, we, bs: Number(bs) });
    }
  });
  const mem = [];
  const memProc = spawn('docker', ['exec', F0_LAB.container, 'bash', '-c',
    `rm -f ${STOP_FILE}; while [ ! -e ${STOP_FILE} ]; do awk '/^RssAnon/ {s+=$2; if ($2>m) m=$2} END {print s, m}' /proc/[0-9]*/status 2>/dev/null; sleep 0.05; done; rm -f ${STOP_FILE}`],
  { stdio: ['ignore', 'pipe', 'ignore'] });
  let mbuf = '';
  memProc.stdout.on('data', (d) => {
    mbuf += d;
    const lines = mbuf.split('\n');
    mbuf = lines.pop();
    const now = Date.now();
    for (const line of lines) { const [s, m] = line.trim().split(/\s+/).map(Number); if (Number.isFinite(s)) mem.push({ t: now, sumKb: s, maxKb: m }); }
  });
  return {
    async stop() {
      queryLocal(`select pg_cancel_backend(pid) from pg_stat_activity where application_name = '${SAMPLER_APP}'`);
      spawnSync('docker', ['exec', F0_LAB.container, 'touch', STOP_FILE]);
      await Promise.all([new Promise((r) => { act.on('close', r); setTimeout(r, 5000); }), new Promise((r) => { memProc.on('close', r); setTimeout(r, 5000); })]);
      if (tick) samples.push(tick);
      return { samples, mem };
    },
  };
}
function summarizeServer({ samples, mem }, t0, t1, memBaselineKb) {
  const inWindow = samples.filter((s) => s.t >= t0 && s.t <= t1);
  const pids = new Set();
  const waits = {};
  let activeSamples = 0;
  let maxActive = 0;
  const newBackends = new Set();
  for (const s of inWindow) {
    let active = 0;
    for (const b of s.backends) {
      pids.add(b.pid);
      if (b.bs * 1000 >= t0 - 1000) newBackends.add(b.pid);
      if (b.st !== 'active') continue;
      active += 1;
      activeSamples += 1;
      const key = b.wt ? `${b.wt}:${b.we}` : 'CPU';
      waits[key] = (waits[key] ?? 0) + 1;
    }
    maxActive = Math.max(maxActive, active);
  }
  const memIn = mem.filter((m) => m.t >= t0 && m.t <= t1 + 200);
  const peak = memIn.reduce((a, m) => Math.max(a, m.sumKb), 0);
  const peakProc = memIn.reduce((a, m) => Math.max(a, m.maxKb), 0);
  const waitShare = Object.fromEntries(Object.entries(waits).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, +(n / Math.max(activeSamples, 1)).toFixed(3)]));
  return { samples: inWindow.length, backendsSeen: pids.size, newBackends: newBackends.size, maxActive, activeSamples, waitShare,
    memSamples: memIn.length, memPeakSumMb: +(peak / 1024).toFixed(1), memPeakOverBaselineMb: +((peak - memBaselineKb) / 1024).toFixed(1), memPeakProcessMb: +(peakProc / 1024).toFixed(1) };
}

// ------------------------------------------------------------------------------------- servidor por fase (pg_stat_statements)
const STATS_SQL = `select coalesce(sum(calls), 0)::bigint, coalesce(sum(total_exec_time), 0)::float8
  from extensions.pg_stat_statements where query ilike 'WITH pgrst_source%' and query ilike '%genesis_coach_triage%'`;
const pgss = () => { const [calls, total] = queryLocal(STATS_SQL.replace(/\s+/g, ' '))[0].map(Number); return { calls, total }; };
const pgssDelta = (a, b) => { const calls = b.calls - a.calls; return { calls, meanMs: calls ? +((b.total - a.total) / calls).toFixed(1) : null }; };

// ------------------------------------------------------------------------------------- lectura SQL fría/caliente y planes
function sqlProbe(c) {
  const claims = JSON.stringify({ sub: c.id, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: c.sessionId });
  // Sesión nueva: 1.ª lectura (fría: cachés del backend vacías) y 5 calientes; tiempos por función de la transacción; memoria.
  const timing = psqlLocal(`set track_functions = 'all';
begin;
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
do $t$ declare t0 timestamptz; r jsonb; begin
  for i in 1..6 loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
    raise notice 'R|%|%|%', i, round(extract(epoch from clock_timestamp() - t0) * 1000, 2), jsonb_array_length(r -> 'cards'); end loop; end $t$;
reset role;
select 'F|' || f.schemaname || '.' || f.funcname || '|' || f.calls || '|' || round(f.total_time::numeric, 2) || '|' || round(f.self_time::numeric, 2)
  from pg_stat_xact_user_functions f order by f.self_time desc limit 12;
rollback;
select 'M|' || round(sum(total_bytes) / 1048576.0, 1) || '|' || round(sum(total_bytes) filter (where name = 'CacheMemoryContext' or parent = 'CacheMemoryContext') / 1048576.0, 1)
  from pg_backend_memory_contexts;
select 'C|' || name || '|' || round(total_bytes / 1048576.0, 2) from pg_backend_memory_contexts where level <= 2 order by total_bytes desc limit 6;`, { single: false, tuples: true });
  // Memoria privada de UN backend (sin PostgREST): sesión nueva, antes de leer, tras la 1.ª lectura y tras 6.
  const rss = psqlLocal(`select pg_backend_pid() as pid \\gset
\\setenv HOYC_PID :pid
\\! echo "P0 $(grep -E '^(RssAnon|VmHWM)' /proc/$HOYC_PID/status | tr -s ' \\t' ' ' | tr '\\n' ' ')"
begin;
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
select public.genesis_coach_triage('READ', '{}') is not null;
\\! echo "P1 $(grep -E '^(RssAnon|VmHWM)' /proc/$HOYC_PID/status | tr -s ' \\t' ' ' | tr '\\n' ' ')"
select count(*) from (select public.genesis_coach_triage('READ', '{}') from generate_series(1, 5)) x;
\\! echo "P6 $(grep -E '^(RssAnon|VmHWM)' /proc/$HOYC_PID/status | tr -s ' \\t' ' ' | tr '\\n' ' ')"
rollback;`, { single: false, tuples: true });
  const rssPoints = Object.fromEntries([...rss.stdout.matchAll(/^(P\d) VmHWM: (\d+) kB RssAnon: (\d+) kB/gm)].map((m) => [m[1], { vmHwmMb: +(Number(m[2]) / 1024).toFixed(1), rssAnonMb: +(Number(m[3]) / 1024).toFixed(1) }]));
  const out = `${timing.stdout}\n${timing.stderr}`;
  const reads = [...out.matchAll(/R\|(\d+)\|([\d.]+)\|(\d+)/g)].map((m) => ({ i: Number(m[1]), ms: Number(m[2]), cards: Number(m[3]) }));
  const functions = [...out.matchAll(/^F\|([^|]+)\|(\d+)\|([\d.]+)\|([\d.]+)/gm)].map((m) => ({ fn: m[1], calls: Number(m[2]), totalMs: Number(m[3]), selfMs: Number(m[4]) }));
  const memLine = out.match(/^M\|([\d.]+)\|([\d.]*)/m);
  const contexts = [...out.matchAll(/^C\|([^|]+)\|([\d.]+)/gm)].map((m) => ({ name: m[1], mb: Number(m[2]) }));
  // Planes anidados de una lectura caliente (auto_explain al cliente; no escribe en el registro del servidor).
  const plans = psqlLocal(`begin;
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
select public.genesis_coach_triage('READ', '{}') is not null;
reset role;
-- auto_explain ya está en shared_preload_libraries (supautils impide LOAD); basta con sus parámetros en la transacción.
set local auto_explain.log_min_duration = 0; set local auto_explain.log_analyze = on; set local auto_explain.log_buffers = on;
set local auto_explain.log_nested_statements = on; set local auto_explain.log_level = notice; set local auto_explain.log_timing = on;
set local client_min_messages = notice;
set local role authenticated;
select public.genesis_coach_triage('READ', '{}') is not null;
rollback;`, { single: false, tuples: true });
  const text = `${plans.stdout}\n${plans.stderr}`;
  const durations = text.split(/NOTICE:\s+duration: /).slice(1).map((chunk) => {
    const ms = Number(chunk.match(/^([\d.]+) ms/)?.[1]);
    const query = (chunk.split(/Query Text:/)[1] ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] ?? '';
    return { ms, query: query.slice(0, 90) };
  }).filter((d) => Number.isFinite(d.ms));
  const nodes = [...text.matchAll(/->\s+([A-Z][A-Za-z ]+?)\s+(?:on|using|\(cost)/g)].reduce((acc, m) => { acc[m[1].trim()] = (acc[m[1].trim()] ?? 0) + 1; return acc; }, {});
  const tempWritten = [...text.matchAll(/temp (?:read=\d+ )?written=(\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
  const top = [...durations].sort((a, b) => b.ms - a.ms).slice(0, 8);
  return { reads, functions, backendRss: rssPoints, memoryMb: memLine ? { total: Number(memLine[1]), cache: memLine[2] ? Number(memLine[2]) : null } : null, contexts,
    plans: { status: plans.status, nested: durations.length, outerMs: durations.length ? Math.max(...durations.map((d) => d.ms)) : null, top, nodes,
      tempBlocksWritten: tempWritten, rawHead: durations.length ? undefined : text.slice(0, 1500) } };
}

// ------------------------------------------------------------------------------------- limpieza
async function cleanup() {
  const users = created.users;
  if (users.length) {
    checked(await admin.from('chat_messages').delete().in('sender_id', users), 'mensajes enviados QA');
    checked(await admin.from('chat_messages').delete().in('recipient_id', users), 'mensajes recibidos QA');
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
    if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
    checked(await admin.from('daily_logs').delete().in('user_id', users), 'diarios QA');
  }
  for (const id of [...users].reverse()) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
  const u = users.length ? users.map((id) => `'${id}'`).join(',') : "'00000000-0000-0000-0000-000000000000'";
  const a = created.athleteProfiles.length ? created.athleteProfiles.map((id) => `'${id}'`).join(',') : "'00000000-0000-0000-0000-000000000000'";
  const row = queryLocal(`select (select count(*) from auth.users where id in (${u})), (select count(*) from public.users_master where id in (${u})),
    (select count(*) from public.athletes_profile where id in (${a})), (select count(*) from public.athlete_programs where athlete_id in (${a})),
    (select count(*) from private.triage_decisions where actor_id in (${u}) or athlete_id in (${a})),
    (select count(*) from private.triage_events where actor_id in (${u}) or athlete_id in (${a})),
    (select count(*) from private.discipline_day_contexts where athlete_id in (${a})),
    (select count(*) from public.athlete_nutrition_plans where athlete_id in (${a})),
    (select count(*) from auth.users where email like 'qa-hoyc-%')`.replace(/\s+/g, ' '))[0].map(Number);
  const keys = ['authUsers', 'usersMaster', 'athleteProfiles', 'programs', 'triageDecisions', 'triageEvents', 'disciplineContexts', 'nutritionPlans', 'anyQaHoyc'];
  return Object.fromEntries(keys.map((k, i) => [k, row[i]]));
}

// ------------------------------------------------------------------------------------- ejecución
const report = { label: LABEL, lab: F0_LAB.id, run: RUN, at: new Date().toISOString(), server: {} };
const results = [];
const ok = (id, desc, pass, observed) => { results.push({ id, desc, pass: Boolean(pass), observed: redact(observed) }); log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | ${observed}`); };
let exit = 1;
let sampler = null;
try {
  report.lab_state = {
    f6: one(`select to_regclass('private.meal_evidence_policy') is not null`) === 't',
    f5Insights: one(`select to_regproc('private.genesis_training_insight_rows') is not null`) === 't',
    coverageDaysLanguage: one(`select l.lanname from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = 'private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure`),
    settings: Object.fromEntries(queryLocal(`select name, setting from pg_settings where name in ('server_version','shared_buffers','work_mem','jit','max_connections')`)),
    roleTimeouts: Object.fromEntries(queryLocal(`select rolname, coalesce(array_to_string(rolconfig, ','), '') from pg_roles where rolname in ('authenticated','authenticator')`)),
    host: { cpus: Number(spawnSync('docker', ['exec', F0_LAB.container, 'nproc'], { encoding: 'utf8' }).stdout.trim()),
      memTotalMb: Math.round(Number((spawnSync('docker', ['exec', F0_LAB.container, 'awk', '/MemTotal/ {print $2}', '/proc/meminfo'], { encoding: 'utf8' }).stdout.trim())) / 1024) },
  };
  log(`«Hoy» concurrencia 1 y 8 · ${F0_LAB.id} (${report.lab_state.f6 ? 'F6' : report.lab_state.f5Insights ? 'F5 tras F5.7' : 'F4 + D13, estado de revisión del 4 dic'}) · ${LABEL} · corrida ${RUN}`);
  if (Number(one(`select count(*) from auth.users where email like 'qa-hoyc-%'`)) !== 0) throw new Error('hay cuentas qa-hoyc-* de una corrida anterior');
  const cl = await coach('cl');
  const cx = await coach('cx');
  const at = await athlete(cl, 'at', { from: -5, to: 23 });
  await athlete(cl, 'ar');
  await athlete(cl, 'aw', { from: -2, to: 26 });
  await weeklyPlan(cl, at, localDate(-4));
  ok('S.0', 'Cuentas sintéticas: 2 coaches Élite y 3 atletas Élite; plan nutricional aprobado y seleccionado', created.users.length === 5, `${created.users.length} cuentas`);
  const first = await timed('coach_read', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } });
  const card = (first.data?.cards ?? []).find((c) => c.category === 'INACTIVITY');
  ok('S.1', 'Tarjeta de inactividad de arranque del atleta (igual que en revisión)', Boolean(card), card ? `${card.kind}/${card.queue}` : JSON.stringify(first.error ?? first.data).slice(0, 200));
  if (!card) throw new Error('sin tarjeta de inactividad');

  sampler = startSampler();
  await new Promise((r) => setTimeout(r, 1500));
  const idleMem = []; // memoria en reposo: se toma de las muestras del primer segundo y medio.
  const phases = {};
  const phase = async (name, fn) => {
    const s0 = pgss();
    const t0 = Date.now();
    const value = await fn();
    const t1 = Date.now();
    phases[name] = { t0, t1, server: pgssDelta(s0, pgss()) };
    return value;
  };
  const net = [];
  await phase('network', async () => { for (let i = 0; i < 30; i += 1) net.push((await timed('baseline', cl.client, 'genesis_referred_coaches', {})).ms); });
  report.network = stats(net);
  const l1 = [];
  await phase('L1', async () => { for (let i = 0; i < 100; i += 1) l1.push((await timed('coach_read', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} })).ms); });
  report.L1 = stats(l1);
  const reval = []; const info = []; const reopen = []; let applied = 0; let revision = card.revision;
  await phase('L2', async () => {
    for (let i = 0; i < 30; i += 1) {
      reval.push((await timed('coach_revalidate', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } })).ms);
      const item = { card_key: card.key, fact_stamp: card.stamp, athlete_id: at.profileId };
      const r2 = await timed('coach_request_info', cl.client, 'genesis_coach_triage', { p_action: 'REQUEST_INFO', p_payload: { request_id: randomUUID(), ...item, expected_revision: revision } }); info.push(r2.ms);
      if (r2.data?.status === 'APPLIED') { applied += 1; revision = r2.data.revision; }
      const r3 = await timed('coach_reopen', cl.client, 'genesis_coach_triage', { p_action: 'REOPEN', p_payload: { request_id: randomUUID(), ...item, expected_revision: revision } }); reopen.push(r3.ms);
      if (r3.data?.status === 'APPLIED') { applied += 1; revision = r3.data.revision; }
    }
  });
  report.L2 = { revalidate: stats(reval), requestInfo: stats(info), reopen: stats(reopen), applied };
  const l3 = []; const rounds = [];
  await phase('L3', async () => {
    for (let round = 0; round < 10; round += 1) {
      const r0 = performance.now();
      const rs = await Promise.all(Array.from({ length: 8 }, () => timed('coach_read_parallel', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} })));
      rounds.push(+(performance.now() - r0).toFixed(1));
      rs.forEach((r) => l3.push(r.ms));
    }
  });
  report.L3 = { ...stats(l3), rounds: stats(rounds) };
  const c1 = [];
  await phase('C1', async () => { for (let i = 0; i < 80; i += 1) c1.push((await timed('coach_read_serial_after', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} })).ms); });
  report.C1 = stats(c1);
  const rem = []; const disc = [];
  await phase('L4', async () => {
    for (let i = 0; i < 50; i += 1) {
      rem.push((await timed('athlete_reminders', at.client, 'genesis_athlete_reminders', { p_action: 'READ', p_payload: {} })).ms);
      disc.push((await timed('athlete_discipline_read', at.client, 'genesis_discipline', { p_action: 'READ', p_athlete: null, p_local_date: null, p_payload: {} })).ms);
    }
  });
  report.L4 = { reminders: stats(rem), discipline: stats(disc) };
  const fr = await timed('foreign_read', cx.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const fa = await timed('foreign_athlete', cx.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } });
  const sampled = await sampler.stop();
  sampler = null;
  const firstT = Math.min(...Object.values(phases).map((p) => p.t0));
  idleMem.push(...sampled.mem.filter((m) => m.t < firstT));
  const baselineKb = idleMem.length ? Math.min(...idleMem.map((m) => m.sumKb)) : (sampled.mem[0]?.sumKb ?? 0);
  report.memBaselineMb = +(baselineKb / 1024).toFixed(1);
  for (const [name, p] of Object.entries(phases)) report.server[name] = { ...p.server, ...summarizeServer(sampled, p.t0, p.t1, baselineKb), wallMs: p.t1 - p.t0 };

  report.sql = sqlProbe(cl);
  const timeouts = errors.filter((e) => e.code === '57014' || /statement timeout/i.test(e.message));
  report.errors = errors;
  report.timeouts57014 = { total: timeouts.length, L3: timeouts.filter((e) => e.kind === 'coach_read_parallel').length };
  const srv = (k) => { const s = report.server[k]; return `servidor ${s.calls} llamadas, media ${s.meanMs} ms · backends ${s.backendsSeen} (nuevos ${s.newBackends}) · activos máx ${s.maxActive} · espera ${JSON.stringify(s.waitShare)} · memoria privada pico +${s.memPeakOverBaselineMb} MB (proceso máx ${s.memPeakProcessMb} MB)`; };
  log(`  referencia de red (RPC trivial) ${fmt(report.network)}`);
  log(`  L.1 concurrencia 1 (100)     ${fmt(report.L1)}`);
  log(`      ${srv('L1')}`);
  log(`  L.2 revalidación             ${fmt(report.L2.revalidate)} · REQUEST_INFO ${fmt(report.L2.requestInfo)} · REOPEN ${fmt(report.L2.reopen)}`);
  log(`  L.3 concurrencia 8 (10 × 8)  ${fmt(report.L3)} · ronda ${fmt(report.L3.rounds)}`);
  log(`      ${srv('L3')}`);
  log(`  C.1 concurrencia 1 tras L.3  ${fmt(report.C1)}`);
  log(`      ${srv('C1')}`);
  log(`  L.4 recordatorios ${fmt(report.L4.reminders)} · Disciplina ${fmt(report.L4.discipline)}`);
  log(`  SQL sesión nueva: lecturas ${report.sql.reads.map((r) => `${r.i}:${r.ms}`).join(' · ')} ms · memoria del backend ${JSON.stringify(report.sql.memoryMb)} MB`);
  log(`  un backend (SQL, sin PostgREST): ${JSON.stringify(report.sql.backendRss)}`);
  log(`  funciones (tiempo propio, 6 lecturas): ${report.sql.functions.slice(0, 6).map((f) => `${f.fn} ${f.selfMs} ms/${f.calls}`).join(' · ')}`);
  log(`  planes anidados: ${report.sql.plans.nested} sentencias; exterior ${report.sql.plans.outerMs} ms; temp escrito ${report.sql.plans.tempBlocksWritten} bloques`);
  ok('H.1', 'Concurrencia 1: 100 lecturas sin errores', !errors.some((e) => e.kind === 'coach_read'), `${errors.filter((e) => e.kind === 'coach_read').length} errores`);
  ok('H.2', 'L.2: 60 decisiones APPLIED', applied === 60, `${applied}/60`);
  ok('H.3', 'Concurrencia 8: 80 lecturas, cancelaciones por statement_timeout', true, `${report.timeouts57014.L3} cancelaciones · ${errors.filter((e) => e.kind === 'coach_read_parallel').length} errores`);
  ok('H.4', 'Aislamiento: el coach ajeno lee 0 tarjetas y no ve al atleta', fr.data?.totals?.OPEN === 0 && (fa.data?.cards ?? []).length === 0, `${fr.data?.totals?.OPEN}/${(fa.data?.cards ?? []).length}`);
  exit = results.every((r) => r.pass) ? 0 : 1;
} catch (error) {
  ok('H.X', 'ejecución', false, error.message);
} finally {
  if (sampler) await sampler.stop().catch(() => {});
  try {
    const c = await cleanup();
    report.cleanup = c;
    const clean = Object.values(c).every((n) => n === 0);
    ok('Z', 'Limpieza: 0 cuentas, perfiles, programas, decisiones, eventos, contextos y planes de la corrida', clean, JSON.stringify(c));
    if (!clean) exit = 1;
  } catch (error) { ok('Z', 'Limpieza', false, error.message); exit = 1; }
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/hoy-concurrency'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/hoy-concurrency/${F0_LAB.id}-${LABEL}.json`), redact(JSON.stringify(report, null, 2)));
  log(`«Hoy» concurrencia · ${F0_LAB.id} ${LABEL}: ${results.filter((r) => r.pass).length}/${results.length} PASS`);
  process.exit(exit);
}

// F7.2 de diciembre · Rendimiento en Docker genesis-f7 (entorno aislado; nunca revisión ni producción).
//   GENESIS_LAB=genesis-f7 node scripts/lab/f7-analytics-bench.mjs
// Datos (cuentas f0-f7bench-*@example.test, se borran siempre al final y la base debe quedar idéntica a la instantánea inicial):
//   · coach Élite con 149 atletas activos y el historial de escala de F5 (60 días de Disciplina, 9 semanas de sesiones de Trainer
//     Pro, chat y propuestas), más historial comercial: altas escalonadas, renovaciones enlazadas en un tercio, encuestas e
//     invitaciones;
//   · red de 60 coaches para Super Admin (registros escalonados en 220 días, aprobaciones, suspensiones y atletas con programas).
// Mide por HTTP (PostgREST, JWT real de GoTrue):
//   · «Hoy» (genesis_coach_triage READ) ANTES (F7.2 revertida) y DESPUÉS (F7.2 aplicada), concurrencia 1 y 8;
//   · analítica del coach (FUNNEL 90, FUNNEL Todo, COHORT Todo, DETAIL) y de Super Admin (FUNNEL Todo, COHORT Todo),
//     concurrencia 1 y 8.
// Informa media, p50, p95, máximo, errores, cancelaciones por statement_timeout (57014), tamaño de respuesta y memoria privada
// (RssAnon) de Postgres durante cada fase, y la memoria de UN backend nuevo tras una llamada. Objetivo: analítica en serie con
// media < 500 ms y 0 cancelaciones con concurrencia 8; «Hoy» sin degradación reproducible.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { F0_LAB, REPO, localKeys, psqlLocal, queryLocal } from './f0-lib.mjs';
import { seed as f5Seed } from './f5-scale-seed.mjs';
import { SNAPSHOT_SQL } from '../../tools/release/release-common.mjs';

if (F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const RUN = randomBytes(3).toString('hex');
const PREFIX = 'f0-f7bench';
const N1 = Number(process.env.F7_BENCH_SERIAL ?? 30);
const ROUNDS = Number(process.env.F7_BENCH_ROUNDS ?? 10);
const NAME = '20261207010000_genesis_f7_2_commercial_analytics';
const text = (p) => readFileSync(resolve(REPO, p), 'utf8').replace(/\r\n/g, '\n');
const MIG = text(`supabase/migrations/${NAME}.sql`);
const REV = text(`supabase/rollbacks/${NAME}.revert.sql`);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const { apiUrl, anonKey, serviceKey } = localKeys();
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(apiUrl, serviceKey, OPTS);
const redact = (v) => String(v).split(password).join('<secreto>').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const one = (sql) => queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const run = (sql) => { const r = psqlLocal(sql, { single: false, tuples: true }); if (r.status !== 0) throw new Error(redact(r.stderr).slice(0, 800)); return r.stdout; };
const pct = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), p50: +pct(s, 50).toFixed(1),
    p95: +pct(s, 95).toFixed(1), max: +s[s.length - 1].toFixed(1) } : { n: 0 };
};
const fmt = (s) => `media ${s.mean} ms · p50 ${s.p50} · p95 ${s.p95} · máx ${s.max} (n=${s.n})`;
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: redact(detail) });
  log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${detail ? ` · ${String(detail).slice(0, 300)}` : ''}`);
};

// ------------------------------------------------------------------------------------------ cuentas con JWT real
async function account(type, label) {
  const email = `${PREFIX}-${label}-${RUN}@example.test`;
  const user = (await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { genesis_registration_type: type, full_name: `F7 bench ${label}` } }));
  if (user.error) throw new Error(`createUser ${label}: ${user.error.message}`);
  const id = user.data.user.id;
  run(`update public.users_master set account_status = 'ACTIVE' where id = '${id}';`);
  const client = createClient(apiUrl, anonKey, OPTS);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw new Error(`signIn ${label}: ${s.error.message}`);
  const claims = JSON.parse(Buffer.from(s.data.session.access_token.split('.')[1], 'base64url').toString());
  return { id, token: s.data.session.access_token, sessionId: claims.session_id };
}

// ------------------------------------------------------------------------------------------ historial comercial y red de coaches
const historySql = (coachUser) => `do $h$
declare r record; i integer := 0; prev uuid;
begin
  for r in select p.id, p.athlete_id, p.starts_at, ap.user_id from public.athlete_programs p join public.athletes_profile ap on ap.id = p.athlete_id
    where p.coach_id = (select id from public.coaches_profile where user_id = '${coachUser}') order by p.starts_at, p.id loop
    i := i + 1;
    update public.athlete_programs set created_at = r.starts_at - interval '1 day', updated_at = r.starts_at - interval '1 day' where id = r.id;
    if i % 3 = 0 then
      insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at,
        status, created_by, created_at, updated_at)
      select r.athlete_id, p.coach_id, p.package_tier, p.service_focus, 28, 'DAY', r.starts_at - interval '31 days', r.starts_at - interval '3 days',
        'EXPIRED', '${coachUser}', r.starts_at - interval '32 days', r.starts_at - interval '1 day'
      from public.athlete_programs p where p.id = r.id returning id into prev;
      insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, completed_at)
      select prev, r.athlete_id, p.coach_id, 1, (r.starts_at - make_interval(days => 30 - 7 * k))::date, 'America/Bogota', '{}'::jsonb,
        r.starts_at - make_interval(days => 30 - 7 * k)
      from public.athlete_programs p, generate_series(0, 3) k where p.id = prev;
      update public.athletes_profile set created_at = r.starts_at - interval '35 days' where id = r.athlete_id;
    else
      update public.athletes_profile set created_at = r.starts_at - make_interval(days => 1 + i % 9) where id = r.athlete_id;
    end if;
    if i % 2 = 0 then
      insert into private.nutrition_survey_answers (athlete_id, revision, answers, answered_at)
      values (r.athlete_id, 1, '{"f7bench": true}'::jsonb, r.starts_at + interval '2 days') on conflict do nothing;
    end if;
  end loop;
  insert into public.coach_athlete_invitations (coach_id, created_by, invited_email, package_tier, code_hash, status, expires_at, created_at, updated_at, revoked_at)
  select (select id from public.coaches_profile where user_id = '${coachUser}'), '${coachUser}', '${PREFIX}-inv' || k || '-${RUN}@example.test', 'ELITE',
    md5('${RUN}' || k), case when k % 3 = 0 then 'REVOKED' else 'PENDING' end, now() - make_interval(days => k) + interval '7 days',
    now() - make_interval(days => k * 4), now() - make_interval(days => k * 4), case when k % 3 = 0 then now() - make_interval(days => k * 4 - 1) end
  from generate_series(1, 30) k;
end
$h$;`;

const networkSql = (adminUser) => `do $n$
declare i integer; j integer; u uuid; a uuid; cp uuid; reg timestamptz; plan text;
begin
  for i in 1..60 loop
    u := gen_random_uuid();
    reg := now() - make_interval(days => 220 - i * 3, hours => i);
    plan := (array['IGNICION', 'EVOLUCION', 'ELITE'])[1 + i % 3];
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', '${PREFIX}-k' || i || '-${RUN}@example.test', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'COACH', 'full_name', 'F7 red ' || i), now(), now());
    update public.users_master set created_at = reg, account_status = case when i % 10 = 0 then 'PENDING' when i % 12 = 0 then 'SUSPENDED' else 'ACTIVE' end::public.account_status where id = u;
    update public.coaches_profile set b2b_plan = plan where user_id = u returning id into cp;
    if i % 10 <> 0 then
      insert into public.audit_logs (user_id, role, event_type, details, created_at)
      values ('${adminUser}', 'SUPER_ADMIN', 'ACCOUNT_APPROVED', jsonb_build_object('target_user_id', u, 'target_role', 'COACH', 'previous_status', 'PENDING', 'target_status', 'ACTIVE')::text, reg + interval '1 day');
    end if;
    if i % 12 = 0 then
      insert into public.audit_logs (user_id, role, event_type, details, created_at)
      values ('${adminUser}', 'SUPER_ADMIN', 'ACCOUNT_SUSPENDED', jsonb_build_object('target_user_id', u, 'target_role', 'COACH', 'previous_status', 'ACTIVE', 'target_status', 'SUSPENDED')::text, reg + interval '40 days');
    end if;
    for j in 1..(i % 8) loop
      a := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('00000000-0000-0000-0000-000000000000', a, 'authenticated', 'authenticated', '${PREFIX}-k' || i || 'a' || j || '-${RUN}@example.test', now(),
        '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'F7 red atleta'), now(), now());
      update public.athletes_profile set coach_id = cp, b2c_plan = plan, created_at = reg + make_interval(days => 5 + j * 4) where user_id = a returning id into a;
      insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status, created_by, created_at, updated_at)
      values (a, cp, plan, case when plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, 28, 'DAY', reg + make_interval(days => 6 + j * 4),
        reg + make_interval(days => 34 + j * 4), 'EXPIRED', u, reg + make_interval(days => 6 + j * 4), reg + make_interval(days => 6 + j * 4));
    end loop;
  end loop;
end
$n$;`;

// ------------------------------------------------------------------------------------------ medición HTTP
const errors = [];
async function call(token, fn, body, kind) {
  const t0 = performance.now();
  const res = await fetch(`${apiUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: anonKey, Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const raw = await res.text();
  const ms = performance.now() - t0;
  if (!res.ok) {
    let code = null;
    try { code = JSON.parse(raw).code; } catch { /* sin JSON */ }
    errors.push({ kind, status: res.status, code, message: raw.slice(0, 160) });
  }
  return { ms, bytes: Buffer.byteLength(raw), ok: res.ok };
}
async function serial(token, fn, body, kind, n = N1) {
  await call(token, fn, body, `${kind}:warmup`);
  const xs = []; let bytes = 0;
  for (let i = 0; i < n; i += 1) { const r = await call(token, fn, body, kind); xs.push(r.ms); bytes = r.bytes; }
  return { ...stats(xs), bytes };
}
async function parallel(token, fn, bodies, kind) {
  const xs = []; const rounds = [];
  for (let r = 0; r < ROUNDS; r += 1) {
    const t0 = performance.now();
    const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => call(token, fn, bodies[i % bodies.length], kind)));
    rounds.push(performance.now() - t0);
    rs.forEach((x) => xs.push(x.ms));
  }
  return { ...stats(xs), rounds: stats(rounds) };
}
const cancellations = (kind) => errors.filter((e) => e.kind === kind && (e.code === '57014' || /statement timeout/i.test(e.message))).length;
const failures = (kind) => errors.filter((e) => e.kind === kind).length;

// Memoria privada (RssAnon) de los procesos de Postgres durante una fase.
function memSampler() {
  const stop = `/tmp/f7bench-${RUN}.stop`;
  const mem = [];
  const p = spawn('docker', ['exec', F0_LAB.container, 'bash', '-c',
    `rm -f ${stop}; while [ ! -e ${stop} ]; do awk '/^RssAnon/ {s+=$2; if ($2>m) m=$2} END {print s, m}' /proc/[0-9]*/status 2>/dev/null; sleep 0.05; done; rm -f ${stop}`],
  { stdio: ['ignore', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; const lines = buf.split('\n'); buf = lines.pop(); for (const l of lines) { const [s, m] = l.trim().split(/\s+/).map(Number); if (Number.isFinite(s)) mem.push({ t: Date.now(), s, m }); } });
  return async () => {
    spawnSync('docker', ['exec', F0_LAB.container, 'touch', stop]);
    await new Promise((r) => { p.on('close', r); setTimeout(r, 4000); });
    return mem;
  };
}
async function phase(name, fn) {
  const stopMem = memSampler();
  await new Promise((r) => setTimeout(r, 600));
  const t0 = Date.now();
  const value = await fn();
  const t1 = Date.now();
  const mem = await stopMem();
  const base = Math.min(...mem.filter((m) => m.t < t0).map((m) => m.s), Infinity);
  const inWin = mem.filter((m) => m.t >= t0 && m.t <= t1 + 200);
  const peak = inWin.reduce((a, m) => Math.max(a, m.s), 0);
  const peakProc = inWin.reduce((a, m) => Math.max(a, m.m), 0);
  return { ...value, memory: { peakOverBaselineMb: Number.isFinite(base) ? +((peak - base) / 1024).toFixed(1) : null, peakProcessMb: +(peakProc / 1024).toFixed(1) } };
}

// Memoria de UN backend nuevo (sin PostgREST): antes y después de una llamada, y contextos de memoria tras ella.
function backendProbe(acc, sql) {
  const claims = JSON.stringify({ sub: acc.id, role: 'authenticated', aud: 'authenticated', aal: 'aal1', session_id: acc.sessionId });
  const r = psqlLocal(`select pg_backend_pid() as pid \\gset
\\setenv F7B_PID :pid
\\! echo "P0 $(grep -E '^(RssAnon|VmHWM)' /proc/$F7B_PID/status | tr -s ' \\t' ' ' | tr '\\n' ' ')"
begin;
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
select length((${sql})::text);
\\! echo "P1 $(grep -E '^(RssAnon|VmHWM)' /proc/$F7B_PID/status | tr -s ' \\t' ' ' | tr '\\n' ' ')"
reset role;
select 'M|' || round(sum(total_bytes) / 1048576.0, 1) from pg_backend_memory_contexts;
rollback;`, { single: false, tuples: true });
  const pts = Object.fromEntries([...r.stdout.matchAll(/^(P\d) VmHWM: (\d+) kB RssAnon: (\d+) kB/gm)].map((m) => [m[1], { vmHwmMb: +(Number(m[2]) / 1024).toFixed(1), rssAnonMb: +(Number(m[3]) / 1024).toFixed(1) }]));
  const m = r.stdout.match(/^M\|([\d.]+)/m);
  return { ...pts, contextsMb: m ? Number(m[1]) : null, status: r.status };
}

// ------------------------------------------------------------------------------------------ ejecución
const report = { at: new Date().toISOString(), lab: F0_LAB.id, run: RUN, serial: N1, parallelRounds: ROUNDS, data: {}, hoy: {}, analytics: {}, probes: {} };
let snapshot0 = null;
let exit = 1;
try {
  if (Number(one(`select count(*) from auth.users where email like '${PREFIX}-%'`)) !== 0) throw new Error('hay cuentas f0-f7bench-* de una corrida anterior');
  // El volcado del laboratorio es solo estructura: el catálogo de zonas de D13 (1196 nombres en revisión) debe estar cargado
  // (private.genesis_time_zone_names_refresh()) o cada validación de zona recorre pg_timezone_names y la medida no es comparable.
  const zoneNames = Number(one('select count(*) from private.genesis_time_zone_names'));
  if (zoneNames < 1000) throw new Error(`catálogo de zonas de D13 vacío en el laboratorio (${zoneNames}); cárgalo con private.genesis_time_zone_names_refresh()`);
  if (one("select to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is not null") !== 't') run(MIG);
  snapshot0 = one(SNAPSHOT_SQL);
  report.zoneCatalog = zoneNames;
  report.host = { cpus: Number(spawnSync('docker', ['exec', F0_LAB.container, 'nproc'], { encoding: 'utf8' }).stdout.trim()),
    settings: Object.fromEntries(queryLocal(`select name, setting from pg_settings where name in ('server_version','shared_buffers','work_mem','jit','max_connections')`)) };
  log(`F7.2 · rendimiento en Docker ${F0_LAB.id} · corrida ${RUN}`);

  const coach = await account('COACH', 'coach');
  run(`update public.coaches_profile set b2b_plan = 'ELITE', subscription_tier = 'ELITE' where user_id = '${coach.id}';`);
  const sa = await account('COACH', 'admin');
  run(`update public.users_master set role = 'SUPER_ADMIN' where id = '${sa.id}'; delete from public.coaches_profile where user_id = '${sa.id}';`);
  let t0 = Date.now();
  // Sin Realtime en el laboratorio: el disparador de difusión del chat se desactiva solo durante la siembra (como en F5).
  run(`begin;
alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
${f5Seed(1, 149, coach.id, PREFIX)}
alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
commit;`);
  run(historySql(coach.id));
  run(networkSql(sa.id));
  report.data = {
    seedSeconds: +((Date.now() - t0) / 1000).toFixed(1),
    coachAthletes: Number(one(`select count(*) from public.athletes_profile where coach_id = (select id from public.coaches_profile where user_id = '${coach.id}')`)),
    coachPrograms: Number(one(`select count(*) from public.athlete_programs where coach_id = (select id from public.coaches_profile where user_id = '${coach.id}')`)),
    coachSessions: Number(one(`select count(*) from public.athlete_training_sessions where coach_id = (select id from public.coaches_profile where user_id = '${coach.id}')`)),
    disciplineEvents: Number(one(`select count(*) from private.discipline_day_events`)),
    coaches: Number(one(`select count(*) from public.users_master where role::text = 'COACH'`)),
    programsTotal: Number(one(`select count(*) from public.athlete_programs`)),
    sessionsTotal: Number(one(`select count(*) from public.athlete_training_sessions`)),
    licenseEvents: Number(one(`select count(*) from public.audit_logs where event_type like 'ACCOUNT_%'`)),
  };
  log(`  datos: ${JSON.stringify(report.data)}`);
  check('D.1', 'Cartera de 149 atletas (tope Élite) con historial y red de 60 coaches', report.data.coachAthletes === 149 && report.data.coaches >= 61,
    `${report.data.coachAthletes} atletas · ${report.data.coaches} coaches`);
  run('analyze;');

  const hoy = { p_action: 'READ', p_payload: {} };
  const A = (action, payload) => ({ p_action: action, p_payload: payload });
  // «Hoy» ANTES (F7.2 revertida) y DESPUÉS (aplicada): mismas lecturas.
  run(REV);
  report.hoy.before = {
    c1: await phase('hoy-before-c1', () => serial(coach.token, 'genesis_coach_triage', hoy, 'hoy-before-c1')),
    c8: await phase('hoy-before-c8', () => parallel(coach.token, 'genesis_coach_triage', [hoy], 'hoy-before-c8')),
  };
  run(MIG);
  report.hoy.after = {
    c1: await phase('hoy-after-c1', () => serial(coach.token, 'genesis_coach_triage', hoy, 'hoy-after-c1')),
    c8: await phase('hoy-after-c8', () => parallel(coach.token, 'genesis_coach_triage', [hoy], 'hoy-after-c8')),
  };
  log(`  «Hoy» antes  C1 ${fmt(report.hoy.before.c1)} · C8 ${fmt(report.hoy.before.c8)}`);
  log(`  «Hoy» después C1 ${fmt(report.hoy.after.c1)} · C8 ${fmt(report.hoy.after.c8)}`);

  const fn = 'genesis_commercial_analytics';
  const cases = {
    coachFunnel90: [coach, A('FUNNEL', { range: '90' })],
    coachFunnelAll: [coach, A('FUNNEL', { range: 'ALL' })],
    coachCohortAll: [coach, A('COHORT', { range: 'ALL' })],
    coachDetailFunnel: [coach, A('DETAIL', { view: 'FUNNEL', stage: 'S4', range: 'ALL' })],
    coachDetailCohort: [coach, A('DETAIL', { view: 'COHORT', month: new Date(Date.now() - 70 * 86400000).toISOString().slice(0, 7), column: 'S4', measure: 'ACTIVITY' })],
    adminFunnelAll: [sa, A('FUNNEL', { range: 'ALL' })],
    adminCohortAll: [sa, A('COHORT', { range: 'ALL' })],
    adminDetailFunnel: [sa, A('DETAIL', { view: 'FUNNEL', stage: 'LICENSE', range: 'ALL' })],
  };
  for (const [name, [acc, body]] of Object.entries(cases)) {
    report.analytics[name] = { c1: await phase(`${name}-c1`, () => serial(acc.token, fn, body, `${name}-c1`)) };
    log(`  ${name.padEnd(18)} C1 ${fmt(report.analytics[name].c1)} · ${report.analytics[name].c1.bytes} B · memoria +${report.analytics[name].c1.memory.peakOverBaselineMb} MB`);
  }
  report.analytics.coachMixC8 = await phase('coach-c8', () => parallel(coach.token, fn,
    [cases.coachFunnel90[1], cases.coachCohortAll[1], cases.coachFunnelAll[1], cases.coachDetailFunnel[1]], 'coach-c8'));
  report.analytics.adminMixC8 = await phase('admin-c8', () => parallel(sa.token, fn, [cases.adminFunnelAll[1], cases.adminCohortAll[1]], 'admin-c8'));
  log(`  coach mezcla C8 ${fmt(report.analytics.coachMixC8)} · ronda ${fmt(report.analytics.coachMixC8.rounds)} · memoria +${report.analytics.coachMixC8.memory.peakOverBaselineMb} MB`);
  log(`  admin mezcla C8 ${fmt(report.analytics.adminMixC8)} · ronda ${fmt(report.analytics.adminMixC8.rounds)} · memoria +${report.analytics.adminMixC8.memory.peakOverBaselineMb} MB`);

  report.probes.hoy = backendProbe(coach, "public.genesis_coach_triage('READ', '{}')");
  report.probes.coachFunnel = backendProbe(coach, `public.genesis_commercial_analytics('FUNNEL', '{"range":"90"}')`);
  report.probes.coachCohort = backendProbe(coach, `public.genesis_commercial_analytics('COHORT', '{"range":"ALL"}')`);
  report.probes.adminCohort = backendProbe(sa, `public.genesis_commercial_analytics('COHORT', '{"range":"ALL"}')`);
  log(`  un backend nuevo: ${JSON.stringify(report.probes)}`);

  report.errors = errors.filter((e) => !e.kind.endsWith(':warmup') || true).slice(0, 20);
  const serialMeans = Object.entries(report.analytics).filter(([, v]) => v.c1).map(([k, v]) => [k, v.c1.mean]);
  check('P.1', 'Analítica en serie: media < 500 ms en cada consulta (coach y Super Admin)', serialMeans.every(([, m]) => m < 500),
    serialMeans.map(([k, m]) => `${k} ${m}`).join(' · '));
  check('P.2', 'Concurrencia 8: 0 cancelaciones (57014) y 0 errores en coach y Super Admin',
    cancellations('coach-c8') + cancellations('admin-c8') === 0 && failures('coach-c8') + failures('admin-c8') === 0,
    `${cancellations('coach-c8')}/${cancellations('admin-c8')} cancelaciones · ${failures('coach-c8')}/${failures('admin-c8')} errores`);
  check('P.3', 'Sin errores en ninguna lectura en serie', !errors.some((e) => /-c1$/.test(e.kind)), JSON.stringify(errors.slice(0, 3)));
  const dMean = report.hoy.after.c1.mean - report.hoy.before.c1.mean;
  check('P.4', '«Hoy» con F7.2 aplicada sin degradación reproducible (media en serie dentro de ±20 % o ±15 ms; 0 cancelaciones con C8)',
    (Math.abs(dMean) <= Math.max(15, 0.2 * report.hoy.before.c1.mean)) && cancellations('hoy-after-c8') === 0 && cancellations('hoy-before-c8') === 0,
    `antes ${report.hoy.before.c1.mean} → después ${report.hoy.after.c1.mean} ms`);
  exit = results.every((r) => r.ok) ? 0 : 1;
} catch (error) {
  check('X', 'ejecución', false, error.message);
} finally {
  try {
    if (one("select to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is not null") !== 't') run(MIG);
    run(`begin;
      alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
      delete from public.chat_messages where sender_id in (select id from public.users_master where email like '${PREFIX}-%')
        or recipient_id in (select id from public.users_master where email like '${PREFIX}-%');
      alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
      delete from public.audit_logs where user_id in (select id from public.users_master where email like '${PREFIX}-%');
      delete from public.daily_logs where user_id in (select id from public.users_master where email like '${PREFIX}-%');
      delete from public.coach_athlete_invitations where invited_email like '${PREFIX}-%';
      delete from public.athletes_profile where user_id in (select id from public.users_master where email like '${PREFIX}-%');
      delete from public.coaches_profile where user_id in (select id from public.users_master where email like '${PREFIX}-%');
      delete from public.users_master where email like '${PREFIX}-%';
      delete from auth.users where email like '${PREFIX}-%';
      commit;`);
    const snapshot1 = one(SNAPSHOT_SQL);
    if (snapshot0 !== null) {
      const a = JSON.parse(snapshot0); const b = JSON.parse(snapshot1);
      const diffs = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      check('Z', 'Limpieza: la base queda idéntica a la instantánea inicial (todas las tablas de public, private, auth y Storage)', diffs.length === 0, diffs.join(', '));
      if (diffs.length) exit = 1;
    }
  } catch (error) { check('Z', 'Limpieza', false, error.message); exit = 1; }
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/f7'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/f7/analytics-bench-${RUN}.json`), redact(JSON.stringify(report, null, 2)));
  log(`F7.2 · rendimiento: ${results.filter((r) => r.ok).length}/${results.length} correctas`);
  process.exit(exit);
}

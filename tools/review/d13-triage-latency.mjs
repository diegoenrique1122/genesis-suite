// D13 · Latencia real de la bandeja «Hoy», de los recordatorios y de Disciplina en el proyecto de REVISIÓN, por HTTP
// (PostgREST, JWT de sesión real), con cuentas sintéticas propias de la corrida. Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/d13-triage-latency.mjs --label antes|despues
// Reproduce las condiciones del fallo C.2 (coach Élite pequeño: 3 atletas; tarjeta de inactividad de arranque) y mide:
//   L.1  100 lecturas completas de la bandeja, en serie;
//   L.2  30 ciclos revalidar atleta → REQUEST_INFO → REOPEN (las mutaciones que hace el chat y la tarjeta);
//   L.3  10 rondas de 8 lecturas en paralelo;
//   L.4  50 lecturas de recordatorios y 50 de Disciplina del atleta (Disciplina READ puede capturar el contexto del día);
//   L.5  aislamiento: otro coach Élite no ve ni decide sobre la tarjeta.
// Cuenta errores HTTP y cancelaciones por statement_timeout (57014). Limpia todo al final, también si algo falla.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const REPO = resolve(import.meta.dirname, '../..');
const LABEL = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'medida';
const API = `https://${REF}.supabase.co`;
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY (usa with-review-keys.mjs).');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `d13${randomBytes(3).toString('hex')}`;
const TZ = 'America/Bogota';
const DAY = 86400000;
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };
const results = [];
const ok = (id, desc, pass, observed) => { results.push({ id, desc, pass: Boolean(pass), observed: redact(observed) }); log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | ${observed}`); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, median: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), p99: +pct(xs, 99).toFixed(1), max: +Math.max(...xs).toFixed(1) });
const fmt = (s) => `n=${s.n} mediana ${s.median} ms · p95 ${s.p95} · p99 ${s.p99} · máx ${s.max}`;
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label) {
  const email = `qa-d13-${label}-${RUN}@example.com`;
  const fullName = `QA D13 ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, client, profileId, fullName, label };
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
// Plan semanal F2 por la ruta real del coach (como f4-hosted-e2e): hace evaluable la inactividad de arranque.
async function weeklyPlan(c, a, starts) {
  const meals = [];
  for (let d = 1; d <= 7; d += 1) ['Desayuno', 'Almuerzo', 'Cena'].forEach((t, i) => meals.push({ week_day: d, day_type: 'EVERY_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
  const payload = { title: 'Semana D13', time_zone: TZ, starts_on: starts, target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70, meals };
  const saved = checked(await c.client.rpc('genesis_save_nutrition_draft', { p_program_id: a.programId, p_version_id: null, p_expected_revision: null, p_payload: payload }), `borrador ${a.label}`);
  checked(await c.client.rpc('genesis_submit_nutrition_draft', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision }), `enviar ${a.label}`);
  checked(await c.client.rpc('genesis_review_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision, p_decision: 'APPROVED', p_note: 'Plan D13' }), `aprobar ${a.label}`);
  checked(await c.client.rpc('genesis_select_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_selection_revision: 0 }), `seleccionar ${a.label}`);
}

// Llamada RPC cronometrada: no lanza; devuelve tiempo, error (código PostgREST/SQLSTATE) y datos.
const errors = [];
async function timed(kind, client, fn, args) {
  const t0 = performance.now();
  const r = await client.rpc(fn, args);
  const ms = performance.now() - t0;
  if (r.error) errors.push({ kind, code: r.error.code ?? null, status: r.status ?? null, message: String(r.error.message ?? '').slice(0, 160) });
  return { ms, error: r.error, data: r.data, status: r.status };
}

async function cleanup() {
  const report = {};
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
  const countOf = async (table, column, values) => {
    if (!values.length) return 0;
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return count;
  };
  report.authUsers = 0;
  for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) report.authUsers += 1; }
  report.usersMaster = await countOf('users_master', 'id', users);
  report.profiles = (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles));
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.messages = (await countOf('chat_messages', 'sender_id', users)) + (await countOf('chat_messages', 'recipient_id', users));
  report.notifications = await countOf('system_notifications', 'recipient_id', users);
  report.dailyLogs = await countOf('daily_logs', 'user_id', users);
  // Tablas privadas (sin acceso por la API): recuento de solo lectura por SQL en revisión, con los ids de la corrida.
  if (users.length) {
    const { rowsStaging } = await import('../../scripts/lab/f0-lib.mjs');
    const u = users.map((id) => `'${id}'`).join(',');
    const a = created.athleteProfiles.length ? created.athleteProfiles.map((id) => `'${id}'`).join(',') : "'00000000-0000-0000-0000-000000000000'";
    const row = rowsStaging(`select (select count(*) from private.triage_decisions where actor_id in (${u}) or athlete_id in (${a})) as decisions,
      (select count(*) from private.triage_events where actor_id in (${u}) or athlete_id in (${a})) as events,
      (select count(*) from private.discipline_day_contexts where athlete_id in (${a})) as contexts,
      (select count(*) from public.athlete_nutrition_plans where athlete_id in (${a})) as nutrition_plans`.replace(/\s+/g, ' '))[0];
    Object.assign(report, { triageDecisions: Number(row.decisions), triageEvents: Number(row.events), disciplineContexts: Number(row.contexts), nutritionPlans: Number(row.nutrition_plans) });
  }
  return report;
}

const report = { label: LABEL, run: RUN, at: new Date().toISOString(), project: REF };
let exit = 1;
try {
  log(`D13 · latencia alojada en revisión (${REF}) · ${LABEL} · corrida ${RUN}`);
  const version = await (await fetch('https://genesis-os-review.diegoenrique1122.workers.dev/version.json', { cache: 'no-store' })).json();
  report.servedCommit = version.commit;
  const cl = await coach('cl');
  const cx = await coach('cx');
  const at = await athlete(cl, 'at', { from: -5, to: 23 });
  await athlete(cl, 'ar');
  await athlete(cl, 'aw', { from: -2, to: 26 });
  await weeklyPlan(cl, at, localDate(-4));
  ok('S.0', 'Cuentas sintéticas de la corrida: 2 coaches Élite y 3 atletas Élite; plan nutricional aprobado y seleccionado', created.users.length === 5, `${created.users.length} cuentas`);

  // Tarjeta de inactividad de arranque del atleta «at» (sin registros desde el inicio y con plan nutricional en vigor).
  const first = await timed('coach_read', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } });
  const card = (first.data?.cards ?? []).find((c) => c.category === 'INACTIVITY');
  ok('S.1', 'La bandeja del coach muestra la tarjeta de inactividad de arranque del atleta', Boolean(card), card ? `${card.kind}/${card.queue}` : JSON.stringify(first.error ?? first.data).slice(0, 200));
  if (!card) throw new Error('sin tarjeta de inactividad: no se puede medir L.2');

  // Referencia de red: RPC trivial autenticada (lector de coaches referidos, sin filas) con el mismo cliente.
  const net = [];
  for (let i = 0; i < 30; i += 1) net.push((await timed('baseline', cl.client, 'genesis_referred_coaches', {})).ms);
  report.network = stats(net);
  // Tiempo de ejecución en el servidor de ESTA corrida: diferencia de pg_stat_statements (llamadas PostgREST de las 3 RPC).
  const { rowsStaging } = await import('../../scripts/lab/f0-lib.mjs');
  const STATS_SQL = `select case when query ilike '%genesis_coach_triage%' then 'triage' when query ilike '%genesis_athlete_reminders%' then 'reminders'
    else 'discipline' end as rpc, sum(calls)::bigint as calls, sum(total_exec_time)::float8 as total from extensions.pg_stat_statements
    where query ilike 'WITH pgrst_source%' and (query ilike '%genesis_coach_triage%' or query ilike '%genesis_athlete_reminders%' or query ilike '%"genesis_discipline"%' or query ilike '%genesis_discipline(%') group by 1`.replace(/\s+/g, ' ');
  const statsBefore = Object.fromEntries(rowsStaging(STATS_SQL).map((r) => [r.rpc, r]));

  // L.1 lecturas completas en serie.
  const l1 = [];
  for (let i = 0; i < 100; i += 1) { const r = await timed('coach_read', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} }); l1.push(r.ms); }
  report.L1 = stats(l1);

  // L.2 ciclos revalidar → REQUEST_INFO → REOPEN.
  const reval = []; const info = []; const reopen = []; let applied = 0; let revision = card.revision;
  for (let i = 0; i < 30; i += 1) {
    const r1 = await timed('coach_revalidate', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } }); reval.push(r1.ms);
    const item = { card_key: card.key, fact_stamp: card.stamp, athlete_id: at.profileId };
    const r2 = await timed('coach_request_info', cl.client, 'genesis_coach_triage', { p_action: 'REQUEST_INFO', p_payload: { request_id: randomUUID(), ...item, expected_revision: revision } }); info.push(r2.ms);
    if (r2.data?.status === 'APPLIED') { applied += 1; revision = r2.data.revision; }
    const r3 = await timed('coach_reopen', cl.client, 'genesis_coach_triage', { p_action: 'REOPEN', p_payload: { request_id: randomUUID(), ...item, expected_revision: revision } }); reopen.push(r3.ms);
    if (r3.data?.status === 'APPLIED') { applied += 1; revision = r3.data.revision; }
  }
  report.L2 = { revalidate: stats(reval), requestInfo: stats(info), reopen: stats(reopen), applied };

  // L.3 concurrencia.
  const l3 = [];
  for (let round = 0; round < 10; round += 1) {
    const rs = await Promise.all(Array.from({ length: 8 }, () => timed('coach_read_parallel', cl.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} })));
    rs.forEach((r) => l3.push(r.ms));
  }
  report.L3 = stats(l3);

  // L.4 recordatorios y Disciplina del atleta.
  const rem = []; const disc = [];
  for (let i = 0; i < 50; i += 1) {
    rem.push((await timed('athlete_reminders', at.client, 'genesis_athlete_reminders', { p_action: 'READ', p_payload: {} })).ms);
    disc.push((await timed('athlete_discipline_read', at.client, 'genesis_discipline', { p_action: 'READ', p_athlete: null, p_local_date: null, p_payload: {} })).ms);
  }
  report.L4 = { reminders: stats(rem), discipline: stats(disc) };

  // L.5 aislamiento.
  const fr = await timed('foreign_read', cx.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  const fa = await timed('foreign_athlete', cx.client, 'genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: at.profileId } });
  const fd = await timed('foreign_dismiss', cx.client, 'genesis_coach_triage', { p_action: 'DISMISS', p_payload: { request_id: randomUUID(), card_key: card.key, fact_stamp: card.stamp, athlete_id: at.profileId, expected_revision: 0 } });

  const statsAfter = Object.fromEntries(rowsStaging(STATS_SQL).map((r) => [r.rpc, r]));
  report.server = Object.fromEntries(['triage', 'reminders', 'discipline'].map((k) => {
    const calls = Number(statsAfter[k]?.calls ?? 0) - Number(statsBefore[k]?.calls ?? 0);
    const total = Number(statsAfter[k]?.total ?? 0) - Number(statsBefore[k]?.total ?? 0);
    return [k, { calls, meanMs: calls ? +(total / calls).toFixed(1) : null }];
  }));
  const timeouts = errors.filter((e) => e.code === '57014' || /statement timeout/i.test(e.message)).length;
  report.errors = errors;
  report.timeouts57014 = timeouts;
  log(`  referencia de red (RPC trivial) ${fmt(report.network)}`);
  log(`  servidor (pg_stat_statements de esta corrida): bandeja ${report.server.triage.calls} llamadas, media ${report.server.triage.meanMs} ms · recordatorios ${report.server.reminders.calls}, ${report.server.reminders.meanMs} ms · Disciplina ${report.server.discipline.calls}, ${report.server.discipline.meanMs} ms`);
  log(`  L.1 lectura completa       ${fmt(report.L1)}`);
  log(`  L.2 revalidación           ${fmt(report.L2.revalidate)}`);
  log(`  L.2 REQUEST_INFO           ${fmt(report.L2.requestInfo)}`);
  log(`  L.2 REOPEN                 ${fmt(report.L2.reopen)}`);
  log(`  L.3 lecturas en paralelo   ${fmt(report.L3)}`);
  log(`  L.4 recordatorios          ${fmt(report.L4.reminders)}`);
  log(`  L.4 Disciplina (READ)      ${fmt(report.L4.discipline)}`);
  ok('L.0', `paquete de revisión servido (${String(version.commit).slice(0, 7)}) y proyecto ${REF}`, version.supabase_ref === REF, `${version.supabase_ref}`);
  ok('L.1', '100 lecturas completas en serie sin errores', !errors.some((e) => e.kind === 'coach_read'), `${errors.filter((e) => e.kind === 'coach_read').length} errores`);
  ok('L.2', '30 ciclos revalidar → REQUEST_INFO → REOPEN: 60 decisiones APPLIED, sin errores', applied === 60 && !errors.some((e) => /coach_(revalidate|request_info|reopen)/.test(e.kind)), `${applied}/60`);
  ok('L.3', '80 lecturas en paralelo (10 × 8) sin errores', !errors.some((e) => e.kind === 'coach_read_parallel'), `${errors.filter((e) => e.kind === 'coach_read_parallel').length} errores`);
  ok('L.4', '50 recordatorios y 50 lecturas de Disciplina sin errores', !errors.some((e) => /athlete_/.test(e.kind)), `${errors.filter((e) => /athlete_/.test(e.kind)).length} errores`);
  ok('L.5', 'Aislamiento: el coach ajeno lee 0 tarjetas, no ve al atleta y su decisión devuelve SOURCE_RESOLVED',
    fr.data?.totals?.OPEN === 0 && (fa.data?.cards ?? []).length === 0 && fd.data?.status === 'SOURCE_RESOLVED', `${fr.data?.totals?.OPEN}/${(fa.data?.cards ?? []).length}/${fd.data?.status}`);
  ok('L.6', 'Ninguna cancelación por statement_timeout (57014) en las 412 llamadas', timeouts === 0, `${timeouts}`);
  exit = results.every((r) => r.pass) ? 0 : 1;
} catch (error) {
  ok('L.X', 'ejecución', false, error.message);
} finally {
  try {
    const c = await cleanup();
    report.cleanup = c;
    const clean = Object.values(c).every((n) => n === 0);
    ok('Z', 'Limpieza: 0 cuentas, perfiles, programas, mensajes, avisos y diarios de la corrida', clean, JSON.stringify(c));
    if (!clean) exit = 1;
  } catch (error) { ok('Z', 'Limpieza', false, error.message); exit = 1; }
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/d13'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/d13/review-latency-${LABEL}.json`), redact(JSON.stringify(report, null, 2)));
  log(`D13 · revisión ${LABEL}: ${results.filter((r) => r.pass).length}/${results.length} PASS`);
  process.exit(exit);
}

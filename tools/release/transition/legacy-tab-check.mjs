// Transición a Cloudflare · PESTAÑAS ANTIGUAS AUTENTICADAS frente al bloqueo de Netlify. Solo revisión; nunca producción.
//   node tools/review/with-review-keys.mjs tools/release/transition/gate.mjs --target review apply
//   node tools/review/with-review-keys.mjs tools/release/transition/legacy-tab-check.mjs
//   node tools/review/with-review-keys.mjs tools/release/transition/gate.mjs --target review revert
// `gate.mjs check` solo prueba lecturas anónimas. Esta comprobación usa sesiones REALES (Supabase Auth) de un coach y un
// atleta QA, con la cabecera Origin de la interfaz antigua (https://genesis-os-pro.netlify.app, commit 2eb55d3), y recorre
// los caminos de escritura que esa interfaz tiene de verdad:
//   - PostgREST (bloqueado): perfil, guardado antiguo de Disciplina (RPC save_daily_discipline_checkin y columna
//     discipline_metrics), RPC nuevo de Disciplina, chat (insert en chat_messages), avisos y bandeja del coach.
//   - Fuera de PostgREST (NO cubierto por el bloqueo; se mide y se documenta): Auth (inicio de sesión y renovación),
//     Storage (foto de comida de Disciplina en la carpeta propia) y la función Edge genesis-athlete-boundary (acciones que
//     llama la interfaz antigua), que escribe con autoridad de servidor y valida el contrato vigente.
// Después confirma que las mismas cuentas funcionan desde el origen de Cloudflare y que ningún intento dejó datos.
// Cuentas qa-legacytab-<rol>-<corrida>@example.com; limpieza en `finally` con comprobación de residuos.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const API = `https://${REF}.supabase.co`;
const LEGACY = 'https://genesis-os-pro.netlify.app';
const CURRENT = 'https://genesis-os.diegoenrique1122.workers.dev';
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan las claves de revisión (usa tools/review/with-review-keys.mjs).');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(API, adminKey, OPTS);
const RUN = randomBytes(4).toString('hex');
const password = `${randomBytes(24).toString('base64url')}A9!`;
const users = [];
const objects = [];
const results = [];
const ok = (id, what, pass, observed) => { results.push({ id, what, pass: Boolean(pass), observed }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${what} | ${observed}`); };
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code ?? ''} ${r.error.message}`); return r.data; };
const moved = (r) => r.status === 503 && r.error?.code === 'GENESIS_MOVED';
const show = (r) => `${r.status ?? '—'}${r.error?.code ? ` ${r.error.code}` : ''}`;
const originClient = (origin) => createClient(API, publicKey, { ...OPTS, global: { headers: { Origin: origin } } });

async function actor(type, label) {
  const email = `qa-legacytab-${label}-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `QA legacytab ${label}` } }), `alta ${label}`).user;
  users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id), `activar ${label}`);
  return { id: user.id, email };
}

// Bloqueo activo: lectura anónima desde el origen antiguo → 503 GENESIS_MOVED. Si no, no se crea ninguna cuenta.
const probe = await fetch(`${API}/rest/v1/users_master?select=id&limit=1`, { headers: { apikey: publicKey, Origin: LEGACY, Accept: 'application/json' } });
const probeBody = await probe.json().catch(() => ({}));
if (!(probe.status === 503 && probeBody.code === 'GENESIS_MOVED')) {
  console.log(`DETENIDO: el bloqueo no está activo en revisión (${probe.status} ${probeBody.code ?? ''}). Aplica gate.mjs --target review apply.`);
  process.exit(2);
}
ok('T0', 'bloqueo activo en revisión (lectura anónima desde Netlify)', true, `${probe.status} ${probeBody.code}`);

let fatal = null;
const residue = {};
let athleteProfileId = null;
try {
  const coach = await actor('COACH', 'coach');
  const athlete = await actor('ATHLETE', 'athlete');
  const cp = checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('user_id', coach.id).select('id').single(), 'plan coach');
  const ap = checked(await admin.from('athletes_profile').update({
    coach_id: cp.id, full_name: `QA legacytab ${RUN}`, age: 30, weight: 80, height: 175, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, b2c_plan: 'ELITE',
  }).eq('user_id', athlete.id).select('id, discipline_metrics').single(), 'perfil atleta');
  athleteProfileId = ap.id;
  checked(await admin.from('athlete_programs').insert({ athlete_id: ap.id, coach_id: cp.id, package_tier: 'ELITE', service_focus: 'BOTH', status: 'ACTIVE', duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString() }), 'programa');
  const metricsBefore = JSON.stringify(ap.discipline_metrics ?? null);

  // Auth desde el origen antiguo: no está cubierto por el bloqueo (se documenta; no escribe datos de la app).
  const la = originClient(LEGACY);
  const lc = originClient(LEGACY);
  const sa = await la.auth.signInWithPassword({ email: athlete.email, password });
  const sc = await lc.auth.signInWithPassword({ email: coach.email, password });
  ok('A.1', 'Auth: inicio de sesión desde el origen antiguo responde (fuera del bloqueo, esperado)', !sa.error && !sc.error, sa.error?.message ?? 'sesión emitida');
  const refreshed = await la.auth.refreshSession();
  ok('A.2', 'Auth: renovación de sesión de una pestaña antigua responde (fuera del bloqueo, esperado)', !refreshed.error, refreshed.error?.message ?? 'token renovado');

  // PostgREST con sesión autenticada desde el origen antiguo: todo 503 GENESIS_MOVED.
  const today = new Date().toISOString().slice(0, 10);
  const legacyPayload = { time_zone: 'America/Bogota', metrics: { water: 2, sleep: 7, steps: 8000 }, training: { completed: true, difficulty_note: 'QA legacytab' }, meals: [] };
  // Cargas válidas para el esquema vigente: con columnas o firmas inexistentes PostgREST responde PGRST204/PGRST202 antes
  // de ejecutar db_pre_request y la comprobación no demostraría el bloqueo.
  const attempts = [
    ['P.1', 'atleta: lectura de su perfil', () => la.from('athletes_profile').select('id').eq('user_id', athlete.id)],
    ['P.2', 'atleta: guardado antiguo de Disciplina (RPC save_daily_discipline_checkin)', () => la.rpc('save_daily_discipline_checkin', { p_payload: legacyPayload })],
    ['P.3', 'atleta: escritura antigua de discipline_metrics', () => la.from('athletes_profile').update({ discipline_metrics: { qa: RUN } }).eq('id', ap.id).select('id')],
    ['P.4', 'atleta: insert directo en daily_logs', () => la.from('daily_logs').insert({ user_id: athlete.id, log_date: today, habits_data: legacyPayload }).select('id')],
    ['P.5', 'atleta: RPC nuevo de Disciplina desde la interfaz antigua', () => la.rpc('genesis_discipline', { p_action: 'READ', p_athlete: ap.id, p_local_date: today, p_payload: {} })],
    ['P.6', 'coach: chat (insert en chat_messages, camino de la interfaz antigua)', () => lc.from('chat_messages').insert({ sender_id: coach.id, recipient_id: athlete.id, channel_type: 'PRIVATE', message: `QA legacytab ${RUN}` }).select('id')],
    ['P.7', 'coach: bandeja de avisos', () => lc.from('system_notifications').select('id').limit(1)],
    ['P.8', 'coach: RPC de la bandeja Hoy (F4)', () => lc.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: {} })],
    ['P.9', 'coach: lectura de sus atletas', () => lc.from('athletes_profile').select('id').eq('coach_id', cp.id)],
  ];
  for (const [id, what, run] of attempts) {
    let r;
    for (let i = 0; i < 5; i += 1) { r = await run(); if (moved(r)) break; await new Promise((s) => setTimeout(s, 1000)); }
    ok(id, `${what} → 503 GENESIS_MOVED`, moved(r), show(r));
  }

  // Mismas cuentas desde el origen de Cloudflare: sin bloqueo.
  const ca = originClient(CURRENT);
  const cc = originClient(CURRENT);
  checked(await ca.auth.signInWithPassword({ email: athlete.email, password }), 'sesión atleta Cloudflare');
  checked(await cc.auth.signInWithPassword({ email: coach.email, password }), 'sesión coach Cloudflare');
  const own = await ca.from('athletes_profile').select('id').eq('user_id', athlete.id);
  ok('C.1', 'atleta desde Cloudflare: lee su perfil', own.status === 200 && own.data?.length === 1, show(own));
  const triage = await cc.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: {} });
  ok('C.2', 'coach desde Cloudflare: la bandeja responde sin bloqueo', triage.status !== 503 && triage.error?.code !== 'GENESIS_MOVED', show(triage));

  // Storage desde el origen antiguo (no cubierto): foto de comida en la carpeta propia, como la interfaz antigua.
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
  const path = `${ap.id}/daily_meals/meal_1_qa-legacytab-${RUN}.png`;
  const up = await la.storage.from('athlete_evidence').upload(path, png, { contentType: 'image/png', upsert: false });
  if (!up.error) objects.push(path);
  ok('S.1', 'Storage: subida de foto de comida desde una pestaña antigua (fuera del bloqueo; se mide)', true, up.error ? `rechazada: ${up.error.message}` : 'aceptada (objeto huérfano: el guardado que lo referenciaría está bloqueado)');

  // Edge desde el origen antiguo (no cubierto): acciones que llama la interfaz antigua; validan con autoridad de servidor.
  const edge = async (body) => {
    const r = await la.functions.invoke('genesis-athlete-boundary', { body });
    let payload = r.data;
    if (r.error?.context?.json) payload = await r.error.context.json().catch(() => null);
    return { status: r.error?.context?.status ?? 200, code: payload?.code ?? (payload?.ok ? 'ok' : null) };
  };
  const draft = await edge({ action: 'SAVE_ONBOARDING_DRAFT', draft: { step: 2, fullName: 'QA legacytab' } });
  ok('E.1', 'Edge: borrador de alta para un atleta ya activado desde una pestaña antigua (se mide; el servidor decide)', true, `${draft.status} ${draft.code}`);
  const badges = await edge({ action: 'EVALUATE_BADGES', athleteId: ap.id });
  ok('E.2', 'Edge: evaluación de insignias desde una pestaña antigua (se mide; lógica de servidor sin cambios en F1–F4)', true, `${badges.status} ${badges.code}`);

  // Ningún intento por PostgREST dejó datos; la foto subida no está referenciada en ningún registro.
  const after = checked(await admin.from('athletes_profile').select('discipline_metrics').eq('id', ap.id).single(), 'perfil después');
  const counts = await Promise.all([
    admin.from('daily_logs').select('id', { count: 'exact', head: true }).eq('user_id', athlete.id),
    admin.from('chat_messages').select('id', { count: 'exact', head: true }).eq('sender_id', coach.id),
  ]);
  const noData = counts[0].count === 0 && counts[1].count === 0 && JSON.stringify(after.discipline_metrics ?? null) === metricsBefore;
  ok('D.1', 'sin datos de las escrituras bloqueadas (daily_logs 0, chat 0, discipline_metrics sin cambios)', noData, `daily_logs ${counts[0].count} · chat ${counts[1].count} · discipline_metrics ${JSON.stringify(after.discipline_metrics ?? null) === metricsBefore ? 'igual' : 'CAMBIÓ'}`);
  for (const c of [la, lc, ca, cc]) await c.auth.signOut().catch(() => {});
} catch (error) {
  fatal = error;
  console.log(`FATAL: ${String(error?.stack ?? error).split('\n').slice(0, 3).join(' ')}`);
} finally {
  if (objects.length) await admin.storage.from('athlete_evidence').remove(objects);
  if (athleteProfileId) {
    const { data } = await admin.storage.from('athlete_evidence').list(`${athleteProfileId}/daily_meals`, { limit: 100 });
    const left = (data ?? []).filter((o) => o.id).map((o) => `${athleteProfileId}/daily_meals/${o.name}`);
    if (left.length) await admin.storage.from('athlete_evidence').remove(left);
    await admin.from('system_notifications').delete().eq('resource_id', athleteProfileId);
  }
  if (users.length) {
    await admin.from('system_notifications').delete().in('recipient_id', users);
    await admin.from('audit_logs').delete().in('user_id', users);
  }
  for (const id of [...users].reverse()) await admin.auth.admin.deleteUser(id);
  if (users.length) {
    const count = async (table, column, values) => (await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values)).count ?? -1;
    residue.auth = (await Promise.all(users.map((id) => admin.auth.admin.getUserById(id)))).filter((r) => r.data?.user).length;
    residue.users_master = await count('users_master', 'id', users);
    residue.athletes = await count('athletes_profile', 'user_id', users);
    residue.coaches = await count('coaches_profile', 'user_id', users);
    residue.avisos = (await count('system_notifications', 'recipient_id', users)) + (athleteProfileId ? await count('system_notifications', 'resource_id', [athleteProfileId]) : 0);
    residue.objetos = athleteProfileId ? ((await admin.storage.from('athlete_evidence').list(`${athleteProfileId}/daily_meals`, { limit: 100 })).data ?? []).filter((o) => o.id).length : 0;
  }
  const clean = Object.values(residue).every((n) => n === 0);
  ok('Z', 'limpieza: cuentas, perfiles, avisos y objetos de la corrida', clean, JSON.stringify(residue));
  const passed = results.filter((r) => r.pass).length;
  const dir = resolve(import.meta.dirname, '../../../.lab/review-evidence');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, `legacy-tab-${RUN}.json`), JSON.stringify({ run: RUN, at: new Date().toISOString(), legacy_origin: LEGACY, results, fatal: fatal ? String(fatal.message ?? fatal) : null }, null, 2));
  console.log(`PESTAÑAS ANTIGUAS AUTENTICADAS · revisión · corrida ${RUN}: ${passed}/${results.length}${fatal ? ' · con error' : ''}`);
  process.exit(!fatal && passed === results.length ? 0 : 1);
}

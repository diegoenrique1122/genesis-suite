// F4 · Aceptación E2E de la bandeja «Hoy» del coach y de los recordatorios del atleta con servicios reales (Auth, RPC, RLS,
// Realtime del chat) y el paquete compilado de esta rama, servido con `vite preview` y con las compuertas
// VITE_TRAINER_PRO_V2_WRITE y VITE_COACH_ATHLETE_INVITATIONS AUSENTES.
//   node tools/review/with-review-keys.mjs tools/review/f4-hosted-e2e.mjs            → revisión (genesis-f5-review)
//   GENESIS_LAB=genesis-f4 node tools/review/f4-hosted-e2e.mjs --target local         → laboratorio Docker (sin Realtime: el
//                                                                                      envío del chat se marca «no aplica»)
// Nunca producción (kfcprkjhlcimdfcxputm): cualquier petición a ese proyecto se bloquea y se cuenta.
// Recorrido: 7 perfiles (Super Admin, coach Ignición/Evolución/Élite, atleta Ignición/Evolución/Élite) con tarjetas por plan;
// borrador de chat editable con confirmación explícita y marcado tras el envío; cancelación sin envío; revocación de Women's
// con la página del coach abierta; conflicto entre dos sesiones del mismo coach; enlaces a la ficha; recordatorios del atleta
// descartables; lector canónico de coaches referidos; ES/EN, escritorio y móvil; lecturas que no cambian datos.
// Cuentas qa-f4-*-<corrida>@example.com; limpieza en `finally` (cuentas, mensajes, avisos y filas privadas de F4) con comprobación.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TARGET = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : 'review';
if (!['review', 'local'].includes(TARGET)) throw new Error('--target review|local');
const PORT = 5199;
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite preview local; ver served-app.mjs.
const SERVED = servedApp();
if (SERVED && TARGET !== 'review') throw new Error('GENESIS_APP_URL solo se admite con --target review');
const APP = SERVED?.origin ?? `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f4${randomBytes(3).toString('hex')}`;
const FLAGS = ['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS'];
const SHOTS = resolve(REPO, `.lab/f4/e2e-shots-${TARGET}`);
const TZ = 'America/Bogota';
const DAY = 86400000;
mkdirSync(SHOTS, { recursive: true });

const lab = await import('../../scripts/lab/f0-lib.mjs');
let API; let publicKey; let adminKey;
if (TARGET === 'local') {
  const k = lab.localKeys();
  API = k.apiUrl; publicKey = k.anonKey; adminKey = k.serviceKey;
} else {
  API = `https://${REF}.supabase.co`;
  publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
  adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
  if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
}
const API_HOST = new URL(API);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const na = (id, desc, why) => {
  results.push({ id, desc, expected: 'n/a', observed: why, pass: true, notApplicable: true });
  log(`N/A  ${id} | ${desc} | ${why}`);
};
// Espera a que un localizador llegue a `target` elementos (máx. `timeout` ms) y devuelve el recuento final y el tiempo.
// Sustituye esperas fijas tras relecturas asíncronas; la aserción sobre el recuento no cambia.
const settleCount = async (locator, target, timeout = 10000) => {
  const start = Date.now();
  let count = await locator.count();
  while (count !== target && Date.now() - start < timeout) { await new Promise((r) => setTimeout(r, 200)); count = await locator.count(); }
  return { count, ms: Date.now() - start };
};
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));
const expectResponse = (page, predicate, timeout = 60000) => { const p = page.waitForResponse(predicate, { timeout }); p.catch(() => {}); return p; };
const isTriage = (action) => (r) => r.url().includes('/rpc/genesis_coach_triage') && r.request().method() === 'POST' && r.request().postDataJSON()?.p_action === action;
const isReminders = (action) => (r) => r.url().includes('/rpc/genesis_athlete_reminders') && r.request().method() === 'POST' && r.request().postDataJSON()?.p_action === action;
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const sqlRows = (sql) => (TARGET === 'local'
  ? lab.queryLocal(sql.replace(/\s+/g, ' '))
  : lab.rowsStaging(sql).map((row) => Object.values(row).map(String)));
// Identidad real de una sesión iniciada (sub, rol, aal y session_id del JWT), para fijarla en una transacción SQL del laboratorio.
const jwtClaims = (token) => {
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  return { sub: claims.sub, role: claims.role, aal: claims.aal, session_id: claims.session_id };
};
const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function assertKeysBelongToTarget() {
  if (TARGET === 'local') return;
  for (const [name, key] of [['pública', publicKey], ['administración', adminKey]]) {
    const parts = key.split('.');
    if (parts.length === 3) {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (claims.ref && claims.ref !== REF) throw new Error(`La clave ${name} no es del proyecto de revisión`);
    }
    const response = await fetch(`${API}/auth/v1/settings`, { headers: { apikey: key } });
    if (response.status !== 200) throw new Error(`La clave ${name} no autentica contra ${REF} (HTTP ${response.status})`);
  }
}
function childEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  return env;
}
function build() {
  const env = childEnv();
  const outDir = resolve(REPO, '.lab/review-dist', `f4-${TARGET}-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  return { outDir, hasTarget: js.includes(API_HOST.host), hasForbidden: js.includes(FORBIDDEN_REF), flagsInEnv: FLAGS.filter((k) => k in env).length, envFiles: readdirSync(REPO).filter((f) => /^\.env/.test(f)).length };
}
async function preview(outDir) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env: childEnv(), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) return child; } catch { /* arrancando */ } await sleep(300); }
  child.kill();
  throw new Error('vite preview no respondió');
}

const VIEWPORTS = {
  escritorio: { viewport: { width: 1280, height: 900 } },
  movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const sink = { blocked: new Set(), forbidden: 0, errors: [] };
let browser;
async function session(who, vpName = 'escritorio', locale = 'es') {
  const context = await browser.newContext({ ...VIEWPORTS[vpName], locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^(https?|wss?):$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.host === SERVED?.host || url.host === API_HOST.host) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const alerts = [];
  page.on('pageerror', (e) => { sink.errors.push(redact(e.message).slice(0, 200)); });
  page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  return { context, page, alerts, close: () => context.close() };
}

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-f4-${label}-${RUN}@example.com`;
  const fullName = `QA F4 ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, profileId, fullName, label, locale };
}
async function coach(plan, label, opts) {
  const c = await actor('COACH', label, opts);
  checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return { ...c, plan };
}
const ROUTINE = [{ day: 1, title: 'F4 Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
// Atleta con programa ACTIVO en las fechas pedidas (días respecto de ahora). Élite y Evolución: BOTH; Ignición: TRAINING.
async function athlete(c, plan, label, { gender = 'Masculino', goal = 'MUSCLE_GAIN', locale = 'es', from = -1, to = 27, routineStatus = 'APPROVED', selectedApp = null } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 179, gender, goal,
    is_onboarded: true, legal_accepted: true, routine_status: routineStatus, training_plan: ROUTINE, ...(selectedApp ? { selected_app_single: selectedApp } : {}),
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: plan === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
    duration_value: to - from, duration_unit: 'DAY', starts_at: new Date(Date.now() + from * DAY).toISOString(), ends_at: new Date(Date.now() + to * DAY).toISOString(),
  }).select('id').single(), `programa ${label}`).id;
  return a;
}
// Plan semanal F2 por la ruta real del coach (borrador, envío, aprobación y selección), en vigor desde `starts`.
async function weeklyPlan(c, a, starts) {
  const meals = [];
  for (let d = 1; d <= 7; d += 1) ['Desayuno', 'Almuerzo', 'Cena'].forEach((t, i) => meals.push({ week_day: d, day_type: 'EVERY_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
  const payload = { title: 'Semana F4', time_zone: TZ, starts_on: starts, target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70, meals };
  const saved = checked(await c.client.rpc('genesis_save_nutrition_draft', { p_program_id: a.programId, p_version_id: null, p_expected_revision: null, p_payload: payload }), `borrador ${a.label}`);
  checked(await c.client.rpc('genesis_submit_nutrition_draft', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision }), `enviar ${a.label}`);
  checked(await c.client.rpc('genesis_review_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision, p_decision: 'APPROVED', p_note: 'Plan F4' }), `aprobar ${a.label}`);
  checked(await c.client.rpc('genesis_select_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_selection_revision: 0 }), `seleccionar ${a.label}`);
  return saved.version_id;
}
const triage = (who, action, payload = {}) => who.client.rpc('genesis_coach_triage', { p_action: action, p_payload: payload });
const cardOf = async (who, category, athleteId, state = 'OPEN') => {
  const data = checked(await triage(who, 'READ', { athlete_id: athleteId, state }), `READ ${who.label}`);
  return (data.cards || []).find((c) => c.category === category) ?? null;
};
const privateMessages = async (from, to) => {
  const { count, error } = await admin.from('chat_messages').select('*', { count: 'exact', head: true }).eq('channel_type', 'PRIVATE').eq('sender_id', from.id).eq('recipient_id', to.id);
  if (error) throw new Error(`contar mensajes: ${error.message}`);
  return count;
};
async function openToday(s, label = /^\s*(Hoy|Today)\s*$/) {
  const loaded = expectResponse(s.page, isTriage('READ'));
  await s.page.goto(`${APP}/coach`);
  await s.page.locator('nav').getByRole('button', { name: label }).click();
  const response = await loaded;
  await s.page.locator('[data-testid="coach-triage"]').waitFor();
  await s.page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor();
  await s.page.waitForTimeout(300);
  return response;
}
const card = (page, category, athlete) => page.locator(`[data-testid="triage-card"][data-category="${category}"]`).filter({ hasText: athlete.fullName });
const categoriesOn = async (page) => (await page.locator('[data-testid="triage-card"]').evaluateAll((els) => els.map((e) => e.dataset.category))).sort();
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function cleanup() {
  const report = {};
  const users = created.users;
  if (users.length && TARGET === 'local') {
    // Docker sin Realtime: el borrado se hace con el disparador de difusión desactivado solo durante la transacción.
    const list = users.map((id) => `'${id}'`).join(',');
    lab.queryLocal(`begin; alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change; delete from public.chat_messages where sender_id in (${list}) or recipient_id in (${list}); alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change; commit;`);
  } else if (users.length) {
    checked(await admin.from('chat_messages').delete().in('sender_id', users), 'mensajes enviados QA');
    checked(await admin.from('chat_messages').delete().in('recipient_id', users), 'mensajes recibidos QA');
  }
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (users.length) {
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
    checked(await admin.from('daily_logs').delete().in('user_id', users), 'diarios QA');
  }
  // Referidos primero (coaches_profile.referred_by_coach_id no se borra en cascada) y cuentas en orden inverso: atletas antes que
  // los coaches que firmaron sus planes.
  if (created.coachProfiles.length) checked(await admin.from('coaches_profile').update({ referred_by_coach_id: null }).in('id', created.coachProfiles), 'referidos QA');
  for (const id of [...users].reverse()) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
  const countOf = async (table, column, values) => {
    if (!values.length) return 0;
    const { count: n, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return n;
  };
  report.authUsers = 0;
  for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) report.authUsers += 1; }
  report.usersMaster = await countOf('users_master', 'id', users);
  report.profiles = (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles));
  report.messages = (await countOf('chat_messages', 'sender_id', users)) + (await countOf('chat_messages', 'recipient_id', users));
  report.notifications = (await countOf('system_notifications', 'recipient_id', users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.plans = await countOf('athlete_nutrition_plans', 'athlete_id', created.athleteProfiles);
  const uids = users.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  const aids = created.athleteProfiles.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  report.privateRows = Number(sqlRows(`select (select count(*) from private.triage_decisions where actor_id in (${uids}) or athlete_id in (${aids}))
    + (select count(*) from private.triage_events where actor_id in (${uids}) or athlete_id in (${aids}))
    + (select count(*) from private.womens_performance_shares where athlete_id in (${aids})) as n`)[0][0]);
  return report;
}

let server; let fatal = null;
try {
  await assertKeysBelongToTarget();
  ok('G0', `destino: ${TARGET === 'local' ? `laboratorio Docker ${lab.F0_LAB.id}` : 'genesis-f5-review'} (nunca producción)`, TARGET === 'local' ? `127.0.0.1:${lab.F0_LAB.api}` : REF,
    TARGET === 'local' ? API_HOST.host : API_HOST.hostname.split('.')[0]);
  const installed = sqlRows("select (to_regprocedure('public.genesis_coach_triage(text,jsonb)') is not null)::text as v")[0][0];
  if (installed !== 'true') throw new Error('F4 no está instalada en el destino.');
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  ok('K0', 'paquete de F4: apunta al destino, sin el ref de producción, sin compuertas en el entorno ni archivos .env',
    'true/false/0/0', `${bundle.hasTarget}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);

  // ------------------------------------------------------------------ cuentas QA (7 perfiles + atletas del recorrido)
  const sa = await actor('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl', { locale: 'en' });
  const cx = await coach('ELITE', 'cx');
  checked(await admin.from('coaches_profile').update({ referred_by_coach_id: cl.profileId }).eq('id', cx.profileId).select('id').single(), 'referido cx');
  // Ignición: rutina por auditar (revisiones). Evolución: objetivo heredado ambiguo, renovación e hito 28.
  const ai = await athlete(ci, 'IGNICION', 'ai', { goal: 'FAT_LOSS', routineStatus: 'PENDING_AUDIT', selectedApp: 'TRAINING' });
  const ae = await athlete(ce, 'EVOLUCION', 'ae', { goal: 'Recomposición', from: -30, to: 5 });
  // Élite: «al» (mujer, EN) con renovación e hito, chat pendiente y Women's compartido; «at» en arranque sin registros con plan
  // nutricional en vigor; «ar» con objetivo ambiguo (conflicto entre sesiones).
  const al = await athlete(cl, 'ELITE', 'al', { gender: 'Femenino', locale: 'en', from: -30, to: 5 });
  const at = await athlete(cl, 'ELITE', 'at', { from: -5, to: 23 });
  const ar = await athlete(cl, 'ELITE', 'ar', { goal: 'Recomposición' });
  await weeklyPlan(cl, at, localDate(-4));
  if (TARGET === 'local') {
    // Docker sin Realtime: la atleta envía su mensaje con su identidad (guarda del chat intacta) en una transacción que solo
    // desactiva el disparador de difusión mientras dura; al confirmar vuelve a estar activo.
    lab.queryLocal(`begin; alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
      select set_config('request.jwt.claims', '${JSON.stringify(jwtClaims((await al.client.auth.getSession()).data.session.access_token))}', true); set local role authenticated;
      insert into public.chat_messages (channel_type, recipient_id, message) values ('PRIVATE', '${cl.id}', 'QA F4 privado ${RUN}');
      reset role; alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change; commit;`.replace(/\s+/g, ' '));
  } else {
    checked(await al.client.from('chat_messages').insert({ channel_type: 'PRIVATE', recipient_id: cl.id, message: `QA F4 privado ${RUN}` }).select('id').single(), 'mensaje al');
  }
  checked(await al.client.rpc('genesis_womens_performance_share', { p_focus: 'TRAINING', p_share_summary: false }), 'Women’s al');
  ok('S0', 'datos QA: Super Admin (con su perfil base), 4 coaches y 5 atletas; plan F2 aprobado y seleccionado por el coach; mensaje y Women\'s compartido por la atleta', '5/5',
    `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  server = SERVED ? null : await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // D.0 Instantánea de datos de origen antes de las lecturas.
  const snapshot = async () => {
    const users = created.users;
    const n = async (table, column, values) => (await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values)).count;
    return [await n('chat_messages', 'sender_id', users), await n('system_notifications', 'recipient_id', users), await n('athlete_programs', 'athlete_id', created.athleteProfiles),
      await n('athlete_nutrition_plans', 'athlete_id', created.athleteProfiles),
      sqlRows(`select count(*) from private.triage_events where actor_id in (${users.map((u) => `'${u}'`).join(',')})`)[0][0]].join('/');
  };
  const before = await snapshot();

  // H.1 Coach Élite (escritorio, EN): las cuatro colas con tarjetas concretas, sin UUID ni contenido de mensajes.
  const CL = await session(cl, 'escritorio', 'en');
  {
    const response = await openToday(CL, /^\s*Today\s*$/);
    const body = await response.json();
    const cats = await categoriesOn(CL.page);
    const text = await CL.page.locator('[data-testid="coach-triage"]').innerText();
    const heading = await CL.page.locator('#coach-triage-title').innerText();
    const notEval = await CL.page.locator('[data-testid="triage-not-evaluable"]').count();
    await CL.page.screenshot({ path: join(SHOTS, 'H1-coach-elite-en.png'), fullPage: true });
    const expected = ['CHAT', 'GOAL_AMBIGUOUS', 'INACTIVITY', 'MILESTONE', 'RENEWAL', 'WOMENS'];
    ok('H.1', 'coach Élite (EN): chat pendiente, Women\'s, arranque sin registros, renovación, hito y objetivo ambiguo; sin UUID ni texto del mensaje; resumen de no evaluables; ≤ 32 KiB',
      `${expected.join(',')}/Today/false/false/1/true`,
      `${[...new Set(cats)].join(',')}/${heading}/${UUID_TEXT.test(text)}/${text.includes(`QA F4 privado ${RUN}`)}/${notEval}/${JSON.stringify(body).length <= 32768}`);
    const startup = await card(CL.page, 'INACTIVITY', at).innerText();
    ok('H.1b', 'arranque: motivo, día de programa, horas ≥ 72, ancla «program start» y zona explícita', 'true/true/true',
      `${/No records during startup \(program day 6\)/.test(startup)}/${/program start/.test(startup)}/${/America\/Bogota/.test(startup)}`);
  }

  // H.2 Coach Evolución (móvil, ES): sin Women's ni registros de Disciplina; continuidad; no evaluable por plan; sin desbordes.
  {
    const s = await session(ce, 'movil', 'es');
    await openToday(s, /^\s*Hoy\s*$/);
    const cats = [...new Set(await categoriesOn(s.page))].join(',');
    const heading = await s.page.locator('#coach-triage-title').innerText();
    await s.page.locator('[data-testid="triage-not-evaluable"] summary').click();
    const notEval = await s.page.locator('[data-testid="triage-not-evaluable"]').innerText();
    const dx = await overflow(s.page);
    await s.page.screenshot({ path: join(SHOTS, 'H2-coach-evolucion-movil-es.png'), fullPage: true });
    await s.close();
    ok('H.2', 'coach Evolución (móvil, ES): objetivo ambiguo, hito y renovación; ni Women\'s ni inactividad; «sin cadencia autorizada»; sin desbordamiento horizontal',
      'GOAL_AMBIGUOUS,MILESTONE,RENEWAL/Hoy/true/0', `${cats}/${heading}/${/sin cadencia de registro autorizada/.test(notEval)}/${Math.max(0, dx)}`);
  }

  // H.3 Coach Ignición (escritorio, ES): rutina por auditar; «Revisar» abre la ficha en la pestaña de entrenamiento.
  {
    const s = await session(ci, 'escritorio', 'es');
    await openToday(s, /^\s*Hoy\s*$/);
    const cats = [...new Set(await categoriesOn(s.page))].join(',');
    await card(s.page, 'ROUTINE', ai).locator('button[data-action="REVIEW"]').click();
    await s.page.waitForURL(/\/coach\/client\/[0-9a-f-]+\?tab=training/);
    const url = new URL(s.page.url());
    await s.close();
    ok('H.3', 'coach Ignición: solo la rutina por auditar (sin propuestas ni nutrición versionada); «Revisar» abre la ficha en Entreno',
      `ROUTINE/${ai.profileId}/training`, `${cats}/${url.pathname.split('/').pop()}/${url.searchParams.get('tab')}`);
  }

  // H.4 Super Admin y atletas: sin bandeja (contrato intacto, sin acceso privado nuevo).
  {
    const denied = async (who) => (/GENESIS_TRIAGE_ACCESS_DENIED/.test((await triage(who, 'READ')).error?.message ?? 'OK') ? 'DENIED' : 'OPEN');
    const s = await session(sa, 'escritorio', 'es');
    const path = new URL(s.page.url()).pathname;
    await s.close();
    ok('H.4', 'Super Admin, atleta Ignición, Evolución y Élite: la bandeja del coach se rechaza en el servidor; Super Admin entra a su panel',
      'DENIED/DENIED/DENIED/DENIED//super-admin', `${await denied(sa)}/${await denied(ai)}/${await denied(ae)}/${await denied(al)}/${path}`);
  }
  const afterReads = await snapshot();
  ok('D.1', 'las lecturas no envían mensajes, ni crean avisos, ni cambian programas o planes, ni registran eventos', before, afterReads);

  // L.1 «Responder» abre el chat con la atleta seleccionada y sin borrador; «Revisar» de inactividad abre Seguimiento.
  {
    await card(CL.page, 'CHAT', al).locator('button[data-action="REPLY"]').click();
    await CL.page.waitForURL(/\/chat$/);
    await CL.page.waitForTimeout(1500);
    const selected = await CL.page.locator('button').filter({ hasText: al.fullName.toUpperCase() }).first().getAttribute('class').catch(() => '');
    const input = await CL.page.locator('input[aria-label="Message"]').inputValue();
    const banner = await CL.page.locator('[data-testid="chat-triage-banner"]').count();
    await openToday(CL, /^\s*Today\s*$/);
    await card(CL.page, 'INACTIVITY', at).locator('button[data-action="REVIEW"]').click();
    await CL.page.waitForURL(/\?tab=discipline/);
    await CL.page.locator('[data-testid="coach-week-summary"], [data-testid="discipline-elite-only"]').first().waitFor();
    const week = await CL.page.locator('[data-testid="coach-week-summary"]').count();
    ok('L.1', '«Responder»: chat directo con la atleta seleccionada, sin borrador; «Revisar» de inactividad: ficha en Seguimiento (Disciplina)', 'true//0/1',
      `${/bg-neutral-800/.test(selected ?? '')}/${input}/${banner}/${week}`);
  }

  // C.1 Pedir información: borrador editable, nada se envía solo; confirmación explícita; marcado tras el envío.
  {
    await openToday(CL, /^\s*Today\s*$/);
    const draftCard = await cardOf(cl, 'INACTIVITY', at.profileId);
    await card(CL.page, 'INACTIVITY', at).locator('button[data-action="REQUEST_INFO"]').click();
    await CL.page.waitForURL(/\/chat$/);
    await CL.page.locator('[data-testid="chat-triage-banner"]').waitFor();
    const input = CL.page.locator('input[aria-label="Message"]');
    const prefill = await input.inputValue();
    await CL.page.waitForTimeout(2500);
    const sentBefore = await privateMessages(cl, at);
    ok('C.1', 'borrador preparado para el atleta correcto, sin datos íntimos y SIN envío automático', 'true/true/0',
      `${/^Hi QA,/.test(prefill) && /recent records/.test(prefill)}/${!/weight|cycle|women|kg/i.test(prefill)}/${sentBefore}`);
    const realtime = await input.isEnabled().catch(() => false);
    if (TARGET === 'local' && !realtime) {
      na('C.2', 'envío confirmado y marcado de la tarjeta', 'el laboratorio Docker no tiene Realtime (el chat no habilita el envío); se comprueba en revisión');
    } else {
      await input.waitFor({ state: 'visible' });
      await CL.page.waitForFunction(() => !document.querySelector('input[aria-label="Message"]')?.disabled, null, { timeout: 30000 });
      await input.fill(`${prefill} Thanks!`);
      await CL.page.locator('button[aria-label="Send message"]').click();
      const confirm = CL.page.locator('[data-testid="chat-triage-confirm"]');
      await CL.page.locator('[data-testid="chat-triage-confirm"][data-status="VALID"]').waitFor();
      const quoted = await confirm.locator('blockquote').innerText();
      const notYet = await privateMessages(cl, at);
      const marked = expectResponse(CL.page, isTriage('REQUEST_INFO'));
      await CL.page.locator('[data-testid="chat-triage-confirm-send"]').click();
      const markRaw = await marked;
      const markResponse = await markRaw.json();
      // Diagnóstico (no cambia la aserción): si la decisión no devuelve el contrato esperado, registrar HTTP y código de error.
      if (!markResponse?.status) log(`  C.2 diagnóstico REQUEST_INFO: HTTP ${markRaw.status()} · ${JSON.stringify({ code: markResponse?.code ?? null, message: String(markResponse?.message ?? '').slice(0, 200), details: String(markResponse?.details ?? '').slice(0, 200), hint: markResponse?.hint ?? null })}`);
      await CL.page.locator('[data-testid="chat-triage-notice"]').waitFor();
      const notice = await CL.page.locator('[data-testid="chat-triage-notice"]').innerText();
      const { data: stored } = await admin.from('chat_messages').select('message').eq('sender_id', cl.id).eq('recipient_id', at.id);
      const info = await cardOf(cl, 'INACTIVITY', at.profileId, 'INFO_REQUESTED');
      await CL.page.screenshot({ path: join(SHOTS, 'C2-chat-confirmado-en.png'), fullPage: true });
      ok('C.2', 'confirmación con el texto editado y revalidación VALID; envío al confirmar; tarjeta marcada «información pedida» (misma clave, revisión 1)',
        `true/0/1/true/APPLIED/INFO_REQUESTED/${draftCard?.key}/1/true`,
        `${quoted.endsWith('Thanks!')}/${notYet}/${stored?.length}/${stored?.[0]?.message?.endsWith('Thanks!')}/${markResponse.status}/${info?.state}/${info?.key}/${info?.revision}/${/Message sent/.test(notice)}`);
      // C.3 Recargar el chat no vuelve a preparar el borrador.
      await CL.page.reload();
      await CL.page.waitForTimeout(2000);
      ok('C.3', 'recargar el chat no vuelve a preparar el borrador', '0', String(await CL.page.locator('[data-testid="chat-triage-banner"]').count()));
    }
  }

  // C.4 Felicitar y cancelar: el borrador se descarta sin enviar nada y la tarjeta sigue abierta.
  {
    await openToday(CL, /^\s*Today\s*$/);
    await card(CL.page, 'MILESTONE', al).locator('button[data-action="CONGRATULATE"]').click();
    await CL.page.locator('[data-testid="chat-triage-banner"]').waitFor();
    const prefill = await CL.page.locator('input[aria-label="Message"]').inputValue();
    await CL.page.locator('[data-testid="chat-triage-banner"] button').click();
    const after = await CL.page.locator('input[aria-label="Message"]').inputValue();
    await CL.page.waitForTimeout(1000);
    const milestone = await cardOf(cl, 'MILESTONE', al.profileId);
    ok('C.4', 'felicitar → borrador con el hito; «Descartar borrador» lo vacía, no envía y la tarjeta sigue abierta', 'true//0/OPEN/0',
      `${/28 full days/.test(prefill)}/${after}/${await privateMessages(cl, al)}/${milestone?.state}/${milestone?.revision}`);
  }

  // W.1 Revocación de Women's con la bandeja del coach abierta: la decisión se rechaza como dato y la tarjeta desaparece.
  {
    await openToday(CL, /^\s*Today\s*$/);
    const visible = await card(CL.page, 'WOMENS', al).count();
    checked(await al.client.rpc('genesis_womens_performance_share', { p_focus: null, p_share_summary: false }), 'revocar Women’s');
    await card(CL.page, 'WOMENS', al).locator('button[data-action="SNOOZE"]').click();
    const decided = expectResponse(CL.page, isTriage('SNOOZE'));
    await card(CL.page, 'WOMENS', al).locator('button[data-snooze="1"]').click();
    const result = await (await decided).json();
    await CL.page.locator('[data-testid="triage-notice"]').waitFor();
    const notice = await CL.page.locator('[data-testid="triage-notice"]').innerText();
    const settledW = await settleCount(card(CL.page, 'WOMENS', al), 0);
    const still = settledW.count;
    log(`  W.1 relectura tras SOURCE_RESOLVED: ${settledW.ms} ms`);
    ok('W.1', 'Women\'s revocado con la página abierta: aplazar devuelve SOURCE_RESOLVED, aviso «ya no aplica» y la tarjeta desaparece al releer',
      '1/SOURCE_RESOLVED/true/0/null', `${visible}/${result.status}/${/no longer applies/.test(notice)}/${still}/${(await cardOf(cl, 'WOMENS', al.profileId))?.key ?? null}`);
  }

  // K.1 Dos sesiones del mismo coach sobre la misma tarjeta: la segunda recibe conflicto y ve el estado actual.
  {
    const B = await session(cl, 'movil', 'en');
    await openToday(B, /^\s*Today\s*$/);
    await openToday(CL, /^\s*Today\s*$/);
    await card(CL.page, 'GOAL_AMBIGUOUS', ar).locator('button[data-action="DISMISS"]').click();
    const dismissed = expectResponse(CL.page, isTriage('DISMISS'));
    await card(CL.page, 'GOAL_AMBIGUOUS', ar).locator('button[data-reason="HANDLED"]').click();
    const first = await (await dismissed).json();
    await card(B.page, 'GOAL_AMBIGUOUS', ar).locator('button[data-action="SNOOZE"]').click();
    const snoozed = expectResponse(B.page, isTriage('SNOOZE'));
    await card(B.page, 'GOAL_AMBIGUOUS', ar).locator('button[data-snooze="3"]').click();
    const second = await (await snoozed).json();
    await B.page.locator('[data-testid="triage-notice"]').waitFor();
    const notice = await B.page.locator('[data-testid="triage-notice"]').innerText();
    // La relectura de B tras el conflicto es asíncrona: antes se contaba a los 800 ms fijos y falló una vez (1 tarjeta aún
    // visible; repetición sin cambios 24/24). Ahora se espera a que desaparezca (máx. 10 s) y se registra cuánto tardó.
    const settledB = await settleCount(card(B.page, 'GOAL_AMBIGUOUS', ar), 0);
    const leftOnB = settledB.count;
    log(`  K.1 relectura de B tras CONFLICT: ${settledB.ms} ms`);
    const dx = await overflow(B.page);
    await B.page.screenshot({ path: join(SHOTS, 'K1-conflicto-movil-en.png'), fullPage: true });
    await B.close();
    const current = await cardOf(cl, 'GOAL_AMBIGUOUS', ar.profileId, 'DISMISSED');
    ok('K.1', 'A descarta; B (móvil, página antigua) aplaza la misma tarjeta → CONFLICT visible, B relee y la tarjeta ya no está pendiente; queda DISMISSED revisión 1; sin desbordes',
      'APPLIED/CONFLICT/true/0/DISMISSED/1/0', `${first.status}/${second.status}/${/Another session changed this card/.test(notice)}/${leftOnB}/${current?.state}/${current?.revision}/${Math.max(0, dx)}`);
    // K.2 Reabrir desde «Descartadas» la devuelve a pendientes (revisión 2).
    const listed = expectResponse(CL.page, isTriage('READ'));
    await CL.page.locator('[data-testid="triage-state"]').selectOption('DISMISSED');
    await listed;
    await CL.page.waitForTimeout(500);
    const reopened = expectResponse(CL.page, isTriage('REOPEN'));
    await card(CL.page, 'GOAL_AMBIGUOUS', ar).locator('button[data-action="REOPEN"]').click();
    const r = await (await reopened).json();
    const open = await cardOf(cl, 'GOAL_AMBIGUOUS', ar.profileId);
    ok('K.2', '«Descartadas» → Reabrir: la tarjeta vuelve a pendientes (revisión 2); descartar no borró el origen', 'APPLIED/OPEN/2', `${r.status}/${open?.state}/${open?.revision}`);
  }

  // A.1 Recordatorios del atleta (EN, móvil): renovación e hito; descartar es idempotente y persiste.
  {
    const A = await session(al, 'movil', 'en');
    await A.page.locator('[data-testid="athlete-reminders"]').waitFor();
    const cats = (await A.page.locator('[data-testid="athlete-reminder"]').evaluateAll((els) => els.map((e) => e.dataset.category))).sort().join(',');
    const text = await A.page.locator('[data-testid="athlete-reminders"]').innerText();
    const dismissed = expectResponse(A.page, isReminders('DISMISS'));
    await A.page.locator('[data-testid="athlete-reminder"][data-category="MILESTONE"] [data-testid="athlete-reminder-dismiss"]').click();
    const result = await (await dismissed).json();
    await A.page.waitForTimeout(500);
    const gone = await A.page.locator('[data-testid="athlete-reminder"][data-category="MILESTONE"]').count();
    await A.page.reload();
    await A.page.locator('[data-testid="athlete-reminders"]').waitFor();
    const afterReload = (await A.page.locator('[data-testid="athlete-reminder"]').evaluateAll((els) => els.map((e) => e.dataset.category))).join(',');
    const dx = await overflow(A.page);
    await A.page.screenshot({ path: join(SHOTS, 'A1-recordatorios-movil-en.png'), fullPage: true });
    await A.close();
    ok('A.1', 'atleta Élite (EN, móvil): renovación e hito sin cobros ni puntuaciones; descartar el hito lo retira y persiste tras recargar; sin desbordes',
      'MILESTONE,RENEWAL/true/APPLIED/0/RENEWAL/0', `${cats}/${!/score|%|pay|charge/i.test(text)}/${result.status}/${gone}/${afterReload}/${Math.max(0, dx)}`);
    const again = checked(await al.client.rpc('genesis_athlete_reminders', { p_action: 'DISMISS', p_payload: { request_id: crypto.randomUUID(), key: `milestone:${al.programId}:28` } }), 'redescartar');
    const rem = checked(await ae.client.rpc('genesis_athlete_reminders', { p_action: 'READ', p_payload: {} }), 'READ ae');
    const ign = checked(await ai.client.rpc('genesis_athlete_reminders', { p_action: 'READ', p_payload: {} }), 'READ ai');
    ok('A.2', 'descartar otra vez: ALREADY_DISMISSED; atleta Evolución ve renovación e hito; atleta Ignición (programa reciente) sin recordatorios',
      'ALREADY_DISMISSED/MILESTONE,RENEWAL/0', `${again.status}/${rem.reminders.map((r) => r.category).sort().join(',')}/${ign.reminders.length}`);
  }

  // R.1 Capacidad heredada: los coaches referidos se leen con el conteo canónico de F0 (no la columna heredada).
  {
    const rows = checked(await cl.client.rpc('genesis_referred_coaches'), 'referidos');
    const s = await session(cl, 'escritorio', 'en');
    await s.page.goto(`${APP}/coach/settings`);
    await s.page.getByRole('tab', { name: /Invite coaches/ }).first().click();
    await s.page.getByText(cx.fullName).first().waitFor();
    const text = await s.page.locator('main').innerText();
    await s.close();
    ok('R.1', 'coaches referidos: lector canónico (0 atletas activos / tope 149) en el servidor y en Ajustes', '1/0/149/true',
      `${rows.length}/${rows[0]?.active_athletes}/${rows[0]?.limit}/${/Active athletes: 0 \/ 149/.test(text)}`);
  }
  await CL.close();

  ok('N0', 'red: 0 peticiones al proyecto de producción', '0', String(sink.forbidden));
  ok('N1', 'sin errores de página', '0', String(sink.errors.length));
  if (sink.errors.length) log('  errores de página:', sink.errors.slice(0, 5).join(' | '));
} catch (error) {
  fatal = error;
  log(`FATAL: ${error.stack ?? error.message}`);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  try {
    const report = await cleanup();
    ok('Z', 'limpieza: 0 cuentas, perfiles, mensajes, avisos, programas, planes y filas privadas (F4 y Women\'s) de la corrida',
      '0/0/0/0/0/0/0/0', `${report.authUsers}/${report.usersMaster}/${report.profiles}/${report.messages}/${report.notifications}/${report.programs}/${report.plans}/${report.privateRows}`);
  } catch (error) {
    ok('Z', 'limpieza', 'ok', `falló: ${error.message}`, false);
  }
  const pass = results.filter((r) => r.pass).length;
  const fail = results.length - pass;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f4-${TARGET}-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: SERVED ? APP : 'vite preview local', target: TARGET === 'local' ? `${lab.F0_LAB.id} (Docker)` : REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F4 E2E ${TARGET.toUpperCase()} ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

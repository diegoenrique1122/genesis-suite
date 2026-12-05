// F5 · Aceptación E2E de Trainer Pro auditado, Entreno, Historial y las tarjetas F5 de «Hoy» con servicios reales (Auth, RPC,
// RLS) y DOS paquetes compilados de esta rama, servidos con `vite preview`:
//   - candidata identificada «V2 encendida» (VITE_TRAINER_PRO_V2_WRITE=true, solo en esta prueba) y
//   - paquete con la compuerta AUSENTE (como producción), para comprobar que sin ella nada cambia.
//   GENESIS_LAB=genesis-f5 node tools/review/f5-hosted-e2e.mjs --target local          → laboratorio Docker
//   node tools/review/with-review-keys.mjs tools/review/f5-hosted-e2e.mjs                → revisión (genesis-f5-review)
// Nunca producción (kfcprkjhlcimdfcxputm): cualquier petición a ese proyecto se bloquea y se cuenta.
// Recorrido: 7 perfiles (Super Admin, coach Ignición/Evolución/Élite, atleta Ignición/Evolución/Élite). La atleta Élite registra
// en Trainer Pro una sustitución por un ejercicio del catálogo y series omitidas por dolor (el motivo es obligatorio: sin él no
// se guarda nada); Disciplina muestra la sesión como parcial sin volver a preguntar; el coach Élite configura referencias
// (conflicto entre dos sesiones, ámbito general, quitar), lee Entreno e Historial (misma fuente, exportaciones) y gestiona las
// tres tarjetas F5 en «Hoy»; ES/EN, escritorio y móvil. Cuentas qa-f5-*-<corrida>@example.com; limpieza en `finally` con
// comprobación de residuos (cuentas, perfiles, programas, sesiones, referencias y decisiones de la cola; con F5.2b, también
// hechos y apariciones derivados, y T.6b comprueba que la sesión guardada desde el navegador queda derivada por el disparador).
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TARGET = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : 'review';
if (!['review', 'local'].includes(TARGET)) throw new Error('--target review|local');
const PORTS = { on: 5197, off: 5198 };
const APPS = { on: `http://127.0.0.1:${PORTS.on}`, off: `http://127.0.0.1:${PORTS.off}` };
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f5${randomBytes(3).toString('hex')}`;
const SHOTS = resolve(REPO, `.lab/f5/e2e-shots-${TARGET}`);
const TZ = 'America/Bogota';
const DAY = 86400000;
mkdirSync(SHOTS, { recursive: true });

const lab = await import('../../scripts/lab/f0-lib.mjs');
let API; let publicKey; let adminKey;
if (TARGET === 'local') {
  if (!['genesis-f5', 'genesis-restore'].includes(lab.F0_LAB.id)) throw new Error('Con --target local usa GENESIS_LAB=genesis-f5 o genesis-restore');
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
// Un paso que falla no detiene el recorrido: se registra y se sigue con el siguiente bloque.
const step = async (id, desc, fn) => {
  try { await fn(); } catch (error) { ok(id, desc, 'sin error', `ERROR ${String(error?.message ?? error).split('\n')[0].slice(0, 220)}`, false); }
};
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));
const expectResponse = (page, predicate, timeout = 60000) => { const p = page.waitForResponse(predicate, { timeout }); p.catch(() => {}); return p; };
const isRpc = (name, action) => (r) => r.url().includes(`/rpc/${name}`) && r.request().method() === 'POST'
  && (!action || r.request().postDataJSON()?.p_action === action);
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const sqlRows = (sql) => (TARGET === 'local'
  ? lab.queryLocal(sql.replace(/\s+/g, ' '))
  : lab.rowsStaging(sql).map((row) => Object.values(row).map(String)));
const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim();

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
function childEnv(v2) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  if (v2) env.VITE_TRAINER_PRO_V2_WRITE = 'true';
  return env;
}
function build(kind) {
  const env = childEnv(kind === 'on');
  const outDir = resolve(REPO, '.lab/review-dist', `f5-${TARGET}-${kind}-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Compilación ${kind} falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  const dirty = spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'vite.config.js', 'package.json'], { cwd: REPO, encoding: 'utf8' }).stdout.trim() !== '';
  return { outDir, commit, dirty, hasTarget: js.includes(API_HOST.host), hasForbidden: js.includes(FORBIDDEN_REF), envFiles: readdirSync(REPO).filter((f) => /^\.env/.test(f)).length };
}
async function preview(outDir, kind) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORTS[kind]), '--strictPort', '--bypass-lock', '--outDir', outDir], { cwd: REPO, env: childEnv(kind === 'on'), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APPS[kind])).ok) return child; } catch { /* arrancando */ } await sleep(300); }
  child.kill();
  throw new Error(`vite preview (${kind}) no respondió`);
}

const VIEWPORTS = {
  escritorio: { viewport: { width: 1280, height: 900 } },
  movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const sink = { blocked: new Set(), forbidden: 0, errors: [] };
let browser;
async function session(who, { vp = 'escritorio', locale = 'es', app = 'on' } = {}) {
  const context = await browser.newContext({ ...VIEWPORTS[vp], locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ, acceptDownloads: true });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^(https?|wss?):$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && Object.values(PORTS).map(String).includes(url.port)) || url.host === API_HOST.host) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const alerts = [];
  page.on('pageerror', (e) => { sink.errors.push(redact(e.message).slice(0, 200)); });
  page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
  await page.goto(`${APPS[app]}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  const waitAlert = async (re, ms = 15000) => { for (let i = 0; i < ms / 250 && !alerts.some((m) => re.test(m)); i++) await sleep(250); return alerts.some((m) => re.test(m)); };
  return { context, page, alerts, waitAlert, app: APPS[app], close: () => context.close() };
}

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-f5-${label}-${RUN}@example.com`;
  const fullName = `QA F5 ${label} ${RUN}`;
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
const EXERCISES = [
  { name: 'Press de Banca', muscle: 'Pecho', catalog_id: 'exercise-press-de-banca', equipment: 'OTHER', movement_pattern: 'Empuje horizontal', sets: 3, reps: '8', rir: '1', restSets: '90s' },
  { name: 'Remo c/ Barra', muscle: 'Espalda', catalog_id: 'exercise-remo-c-barra', equipment: 'BARBELL', movement_pattern: 'Tracción horizontal', sets: 3, reps: '10', rir: '2', restSets: '90s' },
  { name: 'Mi ejercicio QA', muscle: 'Personalizado', sets: 2, reps: '12', rir: '2', restSets: '60s' },
];
const ROUTINE = [1, 2, 3].map((day) => ({ day, title: `F5 Día ${day}`, exercises: EXERCISES }));
async function athlete(c, plan, label, { goal = 'MUSCLE_GAIN', locale = 'es', selectedApp = null } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal,
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE, ...(selectedApp ? { selected_app_single: selectedApp } : {}),
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: plan === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
    duration_value: 60, duration_unit: 'DAY', starts_at: new Date(Date.now() - 30 * DAY).toISOString(), ends_at: new Date(Date.now() + 30 * DAY).toISOString(),
  }).select('id').single(), `programa ${label}`).id;
  a.coach = c;
  return a;
}
// Sesiones anteriores (datos QA de la corrida): mismo formato que guarda el servidor (formato 2 de D4, con exercise_name).
async function pastSession(a, daysAgo, exercises) {
  checked(await admin.from('athlete_training_sessions').insert({
    program_id: a.programId, athlete_id: a.profileId, coach_id: a.coach.profileId, routine_day: 1, local_date: localDate(-daysAgo), time_zone: TZ,
    workout_snapshot: ROUTINE[0], performance_data: { schema_version: 2, weight_unit: 'KG', exercises },
    completed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
  }).select('id').single(), `sesión anterior ${a.label} -${daysAgo}`);
}
const sets = (n, weight, reps, rir) => Array.from({ length: n }, (_, i) => ({ set_number: i + 1, status: 'COMPLETED', weight, reps, rir }));
const todaySession = async (a) => (checked(await admin.from('athlete_training_sessions').select('performance_data, local_date').eq('athlete_id', a.profileId)
  .eq('local_date', localDate(0)), `sesión de hoy ${a.label}`) ?? []);
const insights = (who, action, payload) => who.client.rpc('genesis_training_insights', { p_action: action, p_payload: payload });
const refCount = (c) => Number(sqlRows(`select count(*) from private.training_volume_references where coach_id = '${c.profileId}'`)[0][0]);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function openTrainer(s) {
  await s.page.goto(`${s.app}/client/entrenamiento`);
  await s.page.locator('input[aria-label="Press de Banca serie 1 peso"]').waitFor({ timeout: 30000 });
  const day1 = s.page.getByRole('button', { name: /Día\s*1\b/ }).first();
  if (await day1.count()) await day1.click();
  const kg = s.page.getByRole('button', { name: 'KG', exact: true });
  if (await kg.count()) await kg.click();
}
const field = (page, name, set, what) => page.locator(`input[aria-label="${name} serie ${set} ${what}"]`);
async function fillSet(page, name, set, [weight, reps, rir]) {
  await field(page, name, set, 'peso').fill(String(weight));
  await field(page, name, set, 'repeticiones').fill(String(reps));
  await field(page, name, set, 'RIR').fill(String(rir));
}
async function openProfileTab(s, a, tab) {
  await s.page.goto(`${s.app}/coach/client/${a.profileId}?tab=${tab}`);
}
async function openHistory(s, a) {
  await openProfileTab(s, a, 'history');
  await s.page.getByTestId('athlete-statistics').locator(':scope > summary').click();
  await s.page.getByTestId('insights-history').waitFor();
  await s.page.locator('[data-testid="insights-window"], [data-testid="insights-history-error"]').first().waitFor({ timeout: 30000 });
}
async function openSummary(s, a) {
  const read = expectResponse(s.page, isRpc('genesis_training_insights', 'READ'));
  await openProfileTab(s, a, 'training');
  await read;
  await s.page.getByTestId('insights-summary').locator('[data-testid="insights-window"], [data-testid="insights-summary-error"]').first().waitFor({ timeout: 30000 });
}
async function openToday(s) {
  const loaded = expectResponse(s.page, isRpc('genesis_coach_triage', 'READ'));
  await s.page.goto(`${s.app}/coach`);
  await s.page.locator('nav').getByRole('button', { name: /^\s*(Hoy|Today)\s*$/ }).click();
  await loaded;
  await s.page.locator('[data-testid="coach-triage"]').waitFor();
  await s.page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor();
  await s.page.waitForTimeout(300);
}
const triageCard = (page, category, a) => page.locator(`[data-testid="triage-card"][data-category="${category}"]`).filter({ hasText: a.fullName });
const editor = (page) => page.getByTestId('reference-editor');
async function saveReference(page, { group, scope = 'ATHLETE', mv = '', mev = '', mrv = '' }, action = 'save') {
  const e = editor(page);
  await e.getByTestId('reference-group').selectOption(group);
  await e.getByTestId('reference-scope').selectOption(scope);
  for (const [key, value] of [['MV', mv], ['MEV', mev], ['MRV', mrv]]) await e.locator(`input[aria-label^="${key} ·"]`).fill(String(value));
  const done = expectResponse(page, isRpc('genesis_training_insights', action === 'save' ? 'SET_REFERENCE' : 'CLEAR_REFERENCE'), 30000);
  await e.getByTestId(action === 'save' ? 'reference-save' : 'reference-clear').click();
  return done;
}
const notice = async (page) => clean(await editor(page).getByTestId('reference-notice').textContent());
const waitNotice = async (page, re) => { for (let i = 0; i < 60; i++) { if (re.test(await notice(page))) return true; await sleep(250); } return false; };

async function cleanup() {
  const report = {};
  const users = created.users;
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (users.length) {
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
    checked(await admin.from('daily_logs').delete().in('user_id', users), 'diarios QA');
  }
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
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.sessions = await countOf('athlete_training_sessions', 'athlete_id', created.athleteProfiles);
  report.notifications = (await countOf('system_notifications', 'recipient_id', users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  const uids = users.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  const aids = created.athleteProfiles.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  const cids = created.coachProfiles.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  report.privateRows = Number(sqlRows(`select (select count(*) from private.training_volume_references where author_user_id in (${uids}) or coach_id in (${cids}) or athlete_id in (${aids}))
    + (select count(*) from private.triage_decisions where actor_id in (${uids}) or athlete_id in (${aids}))
    + (select count(*) from private.triage_events where actor_id in (${uids}) or athlete_id in (${aids}))
    ${FACTS ? `+ (select count(*) from private.training_exercise_facts where athlete_id in (${aids}))
    + (select count(*) from private.training_exercise_occurrences where athlete_id in (${aids}))` : ''} as n`)[0][0]);
  return report;
}

const servers = [];
let fatal = null;
let FACTS = false;
try {
  await assertKeysBelongToTarget();
  ok('G0', `destino: ${TARGET === 'local' ? `laboratorio Docker ${lab.F0_LAB.id}` : 'genesis-f5-review'} (nunca producción)`, TARGET === 'local' ? `127.0.0.1:${lab.F0_LAB.api}` : REF,
    TARGET === 'local' ? API_HOST.host : API_HOST.hostname.split('.')[0]);
  const installed = sqlRows(`select (to_regprocedure('public.genesis_training_insights(text,jsonb)') is not null)::text || '/'
    || (to_regprocedure('private.genesis_f5_execution_params()') is not null)::text as v`)[0][0];
  if (installed !== 'true/true') throw new Error(`F5.1 y F5.2 no están instaladas en el destino (${installed}).`);
  FACTS = sqlRows("select (to_regclass('private.training_exercise_facts') is not null)::text as v")[0][0] === 'true';
  log(`  F5.2b (hechos derivados): ${FACTS ? 'instalada' : 'no instalada'}`);
  const bundleOn = build('on');
  const bundleOff = build('off');
  ok('K0', 'paquetes: ambos apuntan al destino, sin el ref de producción ni archivos .env; candidata identificada por commit sin cambios locales en src',
    `true/false/true/false/0/false`, `${bundleOn.hasTarget}/${bundleOn.hasForbidden}/${bundleOff.hasTarget}/${bundleOff.hasForbidden}/${bundleOn.envFiles}/${bundleOn.dirty}`);
  log(`candidata V2 encendida: commit ${bundleOn.commit} (corrida ${RUN}); paquete sin compuerta: mismo commit`);

  // ------------------------------------------------------------------ cuentas QA (7 perfiles)
  const sa = await actor('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl');
  const ai = await athlete(ci, 'IGNICION', 'ai', { selectedApp: 'TRAINING' });
  const ae = await athlete(ce, 'EVOLUCION', 'ae');
  const al = await athlete(cl, 'ELITE', 'al', { goal: 'FAT_LOSS' });
  // Historial de la atleta Élite: Press de Banca con e1RM 126,7 → 123,5 → 120,3 kg (semanas -3, -2, -1); la semana -1 con un
  // sustituto escrito a mano del remo (D4: sin motivo ni catálogo → no comparable).
  await pastSession(al, 21, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 100, 8, 1) }]);
  await pastSession(al, 14, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 97.5, 8, 1) }]);
  await pastSession(al, 7, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 95, 8, 1) },
    { exercise_index: 1, exercise_name: 'Remo c/ Barra', substitution: { executed_name: 'Remo en máquina QA' }, sets: sets(2, 50, 10, 2) }]);
  ok('S0', 'datos QA: Super Admin, 3 coaches y 3 atletas con programa activo y rutina aprobada; 3 sesiones anteriores de la atleta Élite',
    '4/3', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  for (const [kind, bundle] of [['on', bundleOn], ['off', bundleOff]]) servers.push(await preview(bundle.outDir, kind));
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // ================================================================== Trainer Pro (atletas)
  await step('T.1', 'Trainer Pro Élite', async () => {
    const A = await session(al, { vp: 'movil' });
    await openTrainer(A);
    const sub = A.page.locator('button[aria-label="Remo c/ Barra hice otro ejercicio"]');
    const skip = A.page.locator('button[aria-label="Press de Banca serie 3 omitir"]');
    ok('T.0', 'candidata V2 encendida: Trainer Pro ofrece «Hice otro ejercicio» y omitir serie', 'true/true', `${await sub.count() > 0}/${await skip.count() > 0}`);
    await fillSet(A.page, 'Press de Banca', 1, [60, 8, 1]);
    await fillSet(A.page, 'Press de Banca', 2, [60, 8, 2]);
    await skip.click();
    await sub.click();
    const catalog = A.page.locator('select[aria-label="Remo c/ Barra ejercicio del catálogo"]');
    const prescribedOffered = await catalog.locator('option[value="exercise-remo-c-barra"]').count();
    await catalog.selectOption('exercise-jalon-al-pecho');
    const nameValue = await A.page.locator('input[aria-label="Remo c/ Barra ejercicio ejecutado"]').inputValue();
    for (let n = 1; n <= 3; n += 1) await fillSet(A.page, 'Remo c/ Barra', n, [45, 10, 2]);
    for (let n = 1; n <= 2; n += 1) await fillSet(A.page, 'Mi ejercicio QA', n, [20, 12, 2]);
    // Se valida en el orden de los ejercicios: primero la omisión del Press (0) y después la sustitución del Remo (1).
    await A.page.getByRole('button', { name: /Completar Día 1/ }).click();
    const noOmission = await A.waitAlert(/Indica el motivo por el que omitiste series de Press de Banca/);
    ok('T.1', 'series omitidas sin motivo: aviso claro y no se guarda nada', 'true/0', `${noOmission}/${(await todaySession(al)).length}`);
    await A.page.getByTestId('omission-0').locator('select').selectOption('PAIN_OR_DISCOMFORT');
    const painNote = await A.page.getByTestId('omission-0').locator('[role="note"]').count();
    await A.page.locator('input[aria-label="Press de Banca nota de las series omitidas"]').fill('  QA molestia   en el hombro ');
    A.alerts.length = 0;
    await A.page.getByRole('button', { name: /Completar Día 1/ }).click();
    const noReason = await A.waitAlert(/Indica el motivo por el que hiciste otro ejercicio en lugar de Remo c\/ Barra/);
    ok('T.2', 'sustitución sin motivo: aviso claro y no se guarda nada; el catálogo no ofrece el propio prescrito y rellena el nombre',
      'true/0/0/Jalón al Pecho', `${noReason}/${(await todaySession(al)).length}/${prescribedOffered}/${nameValue}`);
    await A.page.locator('select[aria-label="Remo c/ Barra motivo de la sustitución"]').selectOption('EQUIPMENT_UNAVAILABLE');
    await A.page.screenshot({ path: join(SHOTS, 'T-trainer-pro-movil.png'), fullPage: true });
    A.alerts.length = 0;
    const saved = expectResponse(A.page, isRpc('genesis_athlete_complete_training_session'));
    await A.page.getByRole('button', { name: /Completar Día 1/ }).click();
    await saved;
    const success = await A.waitAlert(/completado y guardado/);
    const rows = await todaySession(al);
    const p = rows[0]?.performance_data ?? {};
    const e0 = p.exercises?.find((e) => e.exercise_index === 0) ?? {};
    const e1 = p.exercises?.find((e) => e.exercise_index === 1) ?? {};
    const at = Date.parse(e1.substitution?.recorded_at ?? '');
    ok('T.3', 'se guarda una sesión con la revisión f5-execution-1; aviso de dolor visible al elegir ese motivo', 'true/1/f5-execution-1/1',
      `${success}/${rows.length}/${p.contract_revision}/${painNote}`);
    ok('T.4', 'sustitución auditada: catálogo, versión, grupo y equipo del servidor, motivo, autor ATHLETE y hora del servidor',
      'Jalón al Pecho/exercise-jalon-al-pecho/f5-catalog-1/BACK/CABLE/EQUIPMENT_UNAVAILABLE/ATHLETE/true',
      [e1.substitution?.executed_name, e1.substitution?.executed_catalog_id, e1.substitution?.catalog_version, e1.substitution?.executed_muscle_group,
        e1.substitution?.executed_equipment, e1.substitution?.reason, e1.substitution?.recorded_by_role, Math.abs(Date.now() - at) < 10 * 60000].join('/'));
    ok('T.5', 'omisión auditada: motivo de dolor, nota normalizada, autor y hora del servidor; series 2 completadas y 1 omitida',
      'PAIN_OR_DISCOMFORT/QA molestia en el hombro/ATHLETE/true/COMPLETED,COMPLETED,SKIPPED',
      `${e0.omission?.reason}/${e0.omission?.note}/${e0.omission?.recorded_by_role}/${Boolean(e0.omission?.recorded_at)}/${(e0.sets ?? []).map((s) => s.status).join(',')}`);
    const plan = checked(await admin.from('athletes_profile').select('training_plan').eq('id', al.profileId).single(), 'rutina').training_plan;
    ok('T.6', 'la rutina aprobada no cambia por la sustitución (comparación profunda; jsonb no conserva el orden de las claves)', 'true', String(isDeepStrictEqual(plan, ROUTINE)));
    if (FACTS) {
      const derived = sqlRows(`select ((select md5(string_agg(to_jsonb(f)::text, ',' order by f.session_id, f.ord)) from private.training_exercise_facts f
          where f.athlete_id = '${al.profileId}')
        = (select md5(string_agg(to_jsonb(d)::text, ',' order by d.session_id, d.ord)) from private.genesis_training_exercise_facts(
          array(select s.id from public.athlete_training_sessions s where s.athlete_id = '${al.profileId}')) d))::text
        || '/' || (select count(*) from private.training_exercise_occurrences o where o.athlete_id = '${al.profileId}'
          and o.role = 'SUBSTITUTE' and o.identity = 'exercise-jalon-al-pecho')::text as v`)[0][0];
      ok('T.6b', 'F5.2b: la sesión guardada desde el navegador queda derivada por el disparador (igual que la derivación), con la aparición del sustituto',
        'true/1', derived);
    }
    // Disciplina (F3): la sesión fija el día como parcial y no vuelve a preguntar «¿entrenaste?».
    const loaded = expectResponse(A.page, isRpc('genesis_discipline', 'READ'));
    await A.page.goto(`${A.app}/client/disciplina`);
    await loaded;
    await A.page.locator('[data-testid="training-session-summary"]').first().waitFor({ timeout: 30000 });
    const summary = clean(await A.page.locator('[data-testid="training-session-summary"]').first().textContent());
    const questions = await A.page.locator('[data-testid="discipline-training"] [role="group"]').count();
    await A.page.screenshot({ path: join(SHOTS, 'D-disciplina-movil.png'), fullPage: true });
    ok('D.1', 'Disciplina muestra la sesión auditada como parcial (7 completadas y 1 omitida de 8) sin volver a preguntar por el entrenamiento',
      'true/0', `${/7 series completadas y 1 omitidas de 8/.test(summary)}/${questions}`);
    const declare = await al.client.rpc('genesis_discipline', { p_action: 'DECLARE_TRAINING', p_athlete: null, p_local_date: localDate(0),
      p_payload: { request_id: randomUUID(), expected_revision: 0, status: 'REALIZADO', device_time_zone: TZ } });
    ok('D.2', 'el servidor rechaza una declaración manual del entrenamiento de un día con sesión registrada', 'GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED',
      (declare.error?.message ?? 'aceptada').match(/GENESIS_[A-Z_]+/)?.[0] ?? declare.error?.message ?? 'aceptada');
    // El atleta no lee el análisis del coach.
    const denied = await insights(al, 'READ', { athlete_id: al.profileId });
    ok('T.7', 'la atleta no puede leer el análisis de entrenamiento del coach (ACCESS_DENIED)', 'true', String(/GENESIS_TRAINING_INSIGHTS_ACCESS_DENIED/.test(denied.error?.message ?? '')));
    await A.close();
  });

  await step('T.8', 'Trainer Pro Ignición', async () => {
    const A = await session(ai);
    await openTrainer(A);
    await A.page.locator('button[aria-label="Press de Banca hice otro ejercicio"]').click();
    await A.page.locator('input[aria-label="Press de Banca ejercicio ejecutado"]').fill('Press en máquina QA');
    const hint = await A.page.getByTestId('substitution-0').getByText(/no se compara en las tendencias/).count();
    await A.page.locator('select[aria-label="Press de Banca motivo de la sustitución"]').selectOption('TIME');
    for (let n = 1; n <= 3; n += 1) await fillSet(A.page, 'Press de Banca', n, [40, 10, 2]);
    const saved = expectResponse(A.page, isRpc('genesis_athlete_complete_training_session'));
    await A.page.getByRole('button', { name: /Completar Día 1/ }).click();
    await saved;
    const success = await A.waitAlert(/completado y guardado/);
    const sub = (await todaySession(ai))[0]?.performance_data?.exercises?.find((e) => e.exercise_index === 0)?.substitution ?? {};
    ok('T.8', 'atleta Ignición: sustituto escrito a mano con motivo; aviso de que no se compara; sin catálogo no se inventa ninguno',
      'true/1/Press en máquina QA/TIME/false', `${success}/${hint}/${sub.executed_name}/${sub.reason}/${'executed_catalog_id' in sub}`);
    await A.close();
  });

  await step('T.9', 'Trainer Pro sin compuerta', async () => {
    const A = await session(ae, { app: 'off' });
    await openTrainer(A);
    const actions = await A.page.locator('button[aria-label$="hice otro ejercicio"], button[aria-label$="omitir"]').count();
    for (let n = 1; n <= 3; n += 1) await fillSet(A.page, 'Press de Banca', n, [70, 8, 2]);
    const saved = expectResponse(A.page, isRpc('genesis_athlete_complete_training_session'));
    await A.page.getByRole('button', { name: /Completar Día 1/ }).click();
    await saved;
    const success = await A.waitAlert(/completado y guardado/);
    const p = (await todaySession(ae))[0]?.performance_data ?? {};
    ok('T.9', 'paquete SIN compuerta: sin sustituciones ni omisiones y se guarda en el formato 1, sin revisión del contrato',
      '0/true/1/false', `${actions}/${success}/${p.schema_version}/${'contract_revision' in p}`);
    await A.close();
  });

  // ================================================================== permisos en el servidor
  await step('P.1', 'permisos', async () => {
    const saRead = await insights(sa, 'READ', { athlete_id: al.profileId });
    const saSet = await insights(sa, 'SET_REFERENCE', { request_id: randomUUID(), scope: 'COACH_DEFAULT', muscle_group: 'CHEST', expected_revision: 0, mrv: 10 });
    const ciSet = await insights(ci, 'SET_REFERENCE', { request_id: randomUUID(), scope: 'ATHLETE', athlete_id: ai.profileId, muscle_group: 'CHEST', expected_revision: 0, mrv: 10 });
    const ceOther = await insights(ce, 'READ', { athlete_id: al.profileId });
    const athletes = await Promise.all([ai, ae].map((a) => insights(a, 'READ', { athlete_id: a.profileId })));
    const code = (r) => (r.error?.message ?? '').match(/GENESIS_TRAINING_INSIGHTS_[A-Z_]+/)?.[0]?.replace('GENESIS_TRAINING_INSIGHTS_', '') ?? 'OK';
    ok('P.1', 'Super Admin lee sin poder configurar; Ignición no configura; un coach no asignado y los atletas no leen',
      'OK/false/denegado/PLAN_REQUIRED/ACCESS_DENIED/ACCESS_DENIED,ACCESS_DENIED',
      `${code(saRead)}/${saRead.data?.can_edit_references}/${saSet.error ? 'denegado' : 'permitido'}/${code(ciSet)}/${code(ceOther)}/${athletes.map(code).join(',')}`);
    const s = await session(sa);
    const path = new URL(s.page.url()).pathname;
    await s.close();
    ok('P.2', 'Super Admin entra a su panel (no a la ficha de un atleta)', '/super-admin', path);
  });

  // ================================================================== coach Élite: Entreno (resumen y referencias)
  const CL = await session(cl);
  await step('E.1', 'Entreno', async () => {
    await openSummary(CL, al);
    const panel = CL.page.getByTestId('insights-summary');
    const text = clean(await panel.textContent());
    const trend = await panel.locator('[data-testid="insights-trend"][data-status="DECLINING"]').filter({ hasText: 'Press de Banca' }).count();
    ok('E.1', 'Entreno: ventana, contexto energético (consumo real desconocido, salvaguarda sin déficit demostrado), tendencia a la baja, dolor reciente y editor',
      'true/true/true/1/true/1', `${/Últimas 8 semanas/.test(text)}/${/Consumo real.*Desconocido/.test(text)}/${/Salvaguarda conservadora activa: objetivo de pérdida de grasa\. No demuestra un déficit real/.test(text)}/${trend}/${/1 sesión con dolor o molestia en los últimos 14 días/.test(text)}/${await editor(CL.page).count()}`);
    ok('E.2', 'leer Entreno no escribe: 0 referencias del coach', '0', String(refCount(cl)));
    const saved = await (await saveReference(CL.page, { group: 'CHEST', mev: 1, mrv: 1 })).json();
    await waitNotice(CL.page, /Referencia guardada \(revisión 1\)/);
    await CL.page.getByTestId('insights-week-current').locator('[data-status="ABOVE_MRV"]').first().waitFor({ timeout: 15000 });
    const row = clean(await CL.page.getByTestId('insights-week-current').locator('tr').filter({ hasText: 'Pecho' }).first().textContent());
    ok('E.3', 'guardar Pecho (MEV 1, MRV 1) en este atleta: revisión 1; la semana actual queda «Por encima del MRV» con 2 series RIR 0–4',
      'APPLIED/1/true/1', `${saved.status}/${saved.reference?.revision}/${/Pecho.*2.*— \/ 1 \/ 1.*Este atleta.*Por encima del MRV/.test(row)}/${refCount(cl)}`);
    await editor(CL.page).getByTestId('reference-group').selectOption('CHEST');
    for (const [key, value] of [['MV', '3'], ['MEV', '2'], ['MRV', '']]) await editor(CL.page).locator(`input[aria-label^="${key} ·"]`).fill(value);
    await editor(CL.page).getByTestId('reference-save').click();
    ok('E.4', 'MV > MEV: aviso de incoherencia antes de enviar y ninguna fila nueva', 'true/1',
      `${await waitNotice(CL.page, /MV ≤ MEV ≤ MRV/)}/${refCount(cl)}`);
    const same = await (await saveReference(CL.page, { group: 'CHEST', mev: 1, mrv: 1 })).json();
    ok('E.5', 'guardar los mismos valores: UNCHANGED con aviso «Sin cambios» y sin fila nueva', 'UNCHANGED/true/1',
      `${same.status}/${await waitNotice(CL.page, /Sin cambios/)}/${refCount(cl)}`);
    // Conflicto real entre dos sesiones del mismo coach (Espalda, este atleta).
    const CL2 = await session(cl, { vp: 'movil' });
    await openSummary(CL2, al);
    const first = await (await saveReference(CL.page, { group: 'BACK', mev: 4, mrv: 10 })).json();
    const stale = await (await saveReference(CL2.page, { group: 'BACK', mev: 5, mrv: 12 })).json();
    const conflictShown = await waitNotice(CL2.page, /Otra sesión cambió esta referencia \(revisión 1\)/);
    await CL2.page.locator('[data-testid="reference-current"]').filter({ hasText: '— / 4 / 10' }).waitFor({ timeout: 15000 });
    const retry = await (await saveReference(CL2.page, { group: 'BACK', mev: 5, mrv: 12 })).json();
    const dx = await overflow(CL2.page);
    await CL2.page.screenshot({ path: join(SHOTS, 'E-entreno-movil-conflicto.png'), fullPage: true });
    await CL2.close();
    ok('E.6', 'dos sesiones del coach: la segunda recibe CONFLICT con aviso, se recarga con el valor vigente y al volver a guardar obtiene la revisión 2; sin desbordes en móvil',
      'APPLIED/CONFLICT/true/APPLIED/2/0', `${first.status}/${stale.status}/${conflictShown}/${retry.status}/${retry.reference?.revision}/${Math.max(0, dx)}`);
    const general = await (await saveReference(CL.page, { group: 'QUADRICEPS', scope: 'COACH_DEFAULT', mev: 6, mrv: 12 })).json();
    await CL.page.locator('[data-testid="reference-clear"]').waitFor({ timeout: 15000 });
    const cleared = await (await saveReference(CL.page, { group: 'QUADRICEPS', scope: 'COACH_DEFAULT' }, 'clear')).json();
    await waitNotice(CL.page, /Referencia quitada \(revisión 2\)/);
    await editor(CL.page).getByTestId('reference-current').filter({ hasText: 'Sin referencia en este ámbito' }).waitFor({ timeout: 15000 }).catch(() => {});
    const current = clean(await editor(CL.page).getByTestId('reference-current').textContent());
    ok('E.7', 'referencia general del coach (Cuádriceps): se guarda y se quita como nueva revisión; después «Sin referencia en este ámbito»',
      'APPLIED/APPLIED/2/true', `${general.status}/${cleared.status}/${cleared.reference?.revision}/${/Sin referencia en este ámbito/.test(current)}`);
    await CL.page.screenshot({ path: join(SHOTS, 'E-entreno-escritorio.png'), fullPage: true });
    await CL.page.getByTestId('insights-open-history').click();
    await CL.page.getByTestId('athlete-statistics').waitFor();
    ok('E.8', '«Ver detalle en Historial» abre la pestaña Historial de la misma ficha', 'true', String(await CL.page.getByTestId('athlete-statistics').count() === 1));
  });

  // ================================================================== coach Élite: Historial (misma fuente) y exportaciones
  await step('H.1', 'Historial', async () => {
    await openHistory(CL, al);
    const h = CL.page.getByTestId('insights-history');
    const text = clean(await h.textContent());
    const trendText = clean(await h.locator('[data-testid="insights-trend"]').filter({ hasText: 'Press de Banca' }).first().textContent());
    const notComparable = clean(await h.getByTestId('insights-not-comparable').textContent());
    ok('H.1', 'Historial: tendencia del Press (123,5 → 120,3 → 76 kg) con limitaciones, dolor con la nota del atleta, no comparables (personalizado y sustituto a mano)',
      'true/true/true/true/true', `${/Tendencia de rendimiento a la baja/.test(trendText)}/${/123,5 → 120,3 → 76/.test(trendText)}/${/QA molestia en el hombro/.test(text)}/${/Mi ejercicio QA/.test(notComparable)}/${/Remo en máquina QA/.test(notComparable)}`);
    ok('H.2', 'Historial ya no calcula en el navegador la distribución ni la fuerza estimada (secciones retiradas); método documentado', '0/0/true',
      `${await CL.page.getByText('Distribución del estímulo', { exact: true }).count()}/${await CL.page.getByText('Fuerza estimada por sesión', { exact: true }).count()}/${/e1RM = carga \(kg\) × \(1 \+ repeticiones \/ 30\)/.test(clean(await h.getByTestId('insights-method').textContent()))}`);
    // Informe de la sesión de hoy: auditoría guardada por el servidor.
    const card = CL.page.getByTestId('session-card').first();
    await card.getByRole('button').first().click();
    await card.getByTestId('substitution-audit-1').waitFor({ timeout: 15000 });
    const subAudit = clean(await card.getByTestId('substitution-audit-1').textContent());
    const omAudit = clean(await card.getByTestId('omission-audit-0').textContent());
    ok('H.3', 'informe de la sesión: revisión del contrato, motivo y autor de la sustitución, omisión por dolor con aviso sin diagnóstico',
      '1/true/true/true/1', `${await card.getByTestId('contract-revision').count()}/${/Equipo no disponible/.test(subAudit)}/${/Registrado por el atleta/.test(subAudit)}/${/QA molestia en el hombro/.test(omAudit)}/${await card.getByTestId('omission-audit-0-pain').count()}`);
    const excel = CL.page.getByRole('button', { name: /Exportar Excel/ });
    await excel.waitFor();
    const download = CL.page.waitForEvent('download', { timeout: 30000 });
    await excel.click();
    const file = join(SHOTS, `historial-${RUN}.xlsx`);
    await (await download).saveAs(file);
    const { read, utils } = await import('xlsx');
    const book = read(readFileSync(file));
    const trends = utils.sheet_to_json(book.Sheets.Tendencias ?? {}, { header: 1 });
    const pressRow = trends.find((row) => row[0] === 'Press de Banca') ?? [];
    ok('H.4', 'Excel: hojas de la misma fuente (Volumen, Patrones, Referencias, Tendencias, No comparables, Dolor) y la tendencia con los mismos valores',
      'true/Tendencia de rendimiento a la baja/123.5/120.3/76', `${['Volumen', 'Patrones', 'Referencias', 'Tendencias', 'No comparables', 'Dolor'].every((n) => book.SheetNames.includes(n))}/${pressRow[1]}/${pressRow[3]}/${pressRow[4]}/${pressRow[5]}`);
    const pdf = CL.page.waitForEvent('download', { timeout: 30000 });
    await CL.page.getByRole('button', { name: /Descargar PDF/ }).click();
    ok('H.5', 'PDF generado con las secciones del servidor', 'true', String(/\.pdf$/.test((await pdf).suggestedFilename())));
    await CL.page.screenshot({ path: join(SHOTS, 'H-historial-escritorio.png'), fullPage: true });
  });

  // ================================================================== «Hoy»: tarjetas F5
  await step('Q.1', '«Hoy»', async () => {
    await openToday(CL);
    const kinds = {};
    for (const cat of ['PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL']) {
      const cards = triageCard(CL.page, cat, al);
      kinds[cat] = `${await cards.count()}:${await cards.first().getAttribute('data-kind').catch(() => '')}`;
    }
    const all = clean(await CL.page.locator('[data-testid="triage-card"]').filter({ hasText: al.fullName }).allTextContents().then((t) => t.join(' ')));
    ok('Q.1', '«Hoy» del coach Élite: una tarjeta por evidencia (tendencia; volumen de Pecho en la semana actual y en la anterior, con salvaguarda energética; dolor), sin UUID',
      '1:DECLINING_ENERGY_SAFEGUARD/2:ABOVE_MRV_ENERGY_SAFEGUARD/1:REPORTED/false/true/true/true',
      `${kinds.PERFORMANCE_TREND}/${kinds.VOLUME_REFERENCE}/${kinds.PAIN_SIGNAL}/${UUID_TEXT.test(all)}/${/Tendencia de rendimiento a la baja: Press de Banca/.test(all)}/${/Pecho: por encima del MRV esta semana/.test(all)}/${/Pecho: por encima del MRV la semana pasada/.test(all)}`);
    await CL.page.screenshot({ path: join(SHOTS, 'Q-hoy-escritorio.png'), fullPage: true });
    await triageCard(CL.page, 'PAIN_SIGNAL', al).locator('button[data-action="REVIEW"]').click();
    await CL.page.waitForURL(/\?tab=history/);
    await CL.page.getByTestId('athlete-statistics').waitFor();
    const painUrl = new URL(CL.page.url());
    await openToday(CL);
    await triageCard(CL.page, 'VOLUME_REFERENCE', al).first().locator('button[data-action="REVIEW"]').click();
    await CL.page.waitForURL(/\?tab=training/);
    await CL.page.getByTestId('insights-summary').waitFor();
    const volUrl = new URL(CL.page.url());
    ok('Q.2', '«Revisar»: dolor abre Historial y volumen abre Entreno de la misma atleta', `${al.profileId}/history/${al.profileId}/training`,
      `${painUrl.pathname.split('/').pop()}/${painUrl.searchParams.get('tab')}/${volUrl.pathname.split('/').pop()}/${volUrl.searchParams.get('tab')}`);
    await openToday(CL);
    const dismissed = expectResponse(CL.page, isRpc('genesis_coach_triage', 'DISMISS'));
    const trendCard = triageCard(CL.page, 'PERFORMANCE_TREND', al);
    await trendCard.locator('button[data-action="DISMISS"]').click();
    await trendCard.locator('button[data-reason="HANDLED"]').click();
    const result = await (await dismissed).json();
    const snoozed = expectResponse(CL.page, isRpc('genesis_coach_triage', 'SNOOZE'));
    const painCard = triageCard(CL.page, 'PAIN_SIGNAL', al);
    await painCard.locator('button[data-action="SNOOZE"]').click();
    await painCard.locator('button[data-snooze="1"]').click();
    const snoozeResult = await (await snoozed).json();
    await openToday(CL);
    const open = `${await triageCard(CL.page, 'PERFORMANCE_TREND', al).count()}/${await triageCard(CL.page, 'PAIN_SIGNAL', al).count()}/${await triageCard(CL.page, 'VOLUME_REFERENCE', al).count()}`;
    await CL.page.getByTestId('triage-state').selectOption('DISMISSED');
    await CL.page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor();
    await CL.page.waitForTimeout(800);
    const inDismissed = await triageCard(CL.page, 'PERFORMANCE_TREND', al).count();
    ok('Q.3', 'descartar la tendencia y aplazar el dolor persisten tras recargar (el volumen sigue pendiente); la tendencia aparece en «Descartadas»',
      'APPLIED/APPLIED/0/0/2/1', `${result.status}/${snoozeResult.status}/${open}/${inDismissed}`);
  });

  // ================================================================== EN y móvil
  await step('L.1', 'EN', async () => {
    checked(await admin.from('user_preferences').upsert({ user_id: cl.id, preferred_locale: 'en' }, { onConflict: 'user_id' }), 'idioma cl en');
    const E = await session(cl, { vp: 'movil', locale: 'en' });
    await openSummary(E, al);
    const text = clean(await E.page.getByTestId('insights-summary').textContent());
    const dx = await overflow(E.page);
    await E.page.screenshot({ path: join(SHOTS, 'L-entreno-movil-en.png'), fullPage: true });
    await E.close();
    ok('L.1', 'Entreno en inglés y móvil: etiquetas EN (sin español residual de F5) y sin desbordes', 'true/true/true/false/0',
      `${/Training analysis · summary/.test(text)}/${/Downward performance trend/.test(text)}/${/Actual intake.*Unknown/.test(text)}/${/Consumo real|Tendencia de rendimiento/.test(text)}/${Math.max(0, dx)}`);
    checked(await admin.from('user_preferences').upsert({ user_id: cl.id, preferred_locale: 'es' }, { onConflict: 'user_id' }), 'idioma cl es');
  });
  await CL.close();

  // ================================================================== coaches Evolución e Ignición
  await step('C.1', 'Evolución sin compuerta', async () => {
    const C = await session(ce, { app: 'off' });
    await openSummary(C, ae);
    const text = clean(await C.page.getByTestId('insights-summary').textContent());
    const editorCount = await editor(C.page).count();
    await openHistory(C, ae);
    const volume = clean(await C.page.getByTestId('insights-volume').textContent());
    await C.close();
    ok('C.1', 'coach Evolución con el paquete SIN compuerta: la lectura no depende de la compuerta, cuenta la sesión v1 y ofrece el editor',
      'true/1/true', `${/1 sesiones guardadas/.test(text)}/${editorCount}/${/Pecho/.test(volume)}`);
  });
  await step('C.2', 'Ignición', async () => {
    const C = await session(ci);
    await openSummary(C, ai);
    const readOnly = await C.page.getByTestId('reference-read-only').count();
    const editorCount = await editor(C.page).count();
    await openHistory(C, ai);
    const notComparable = clean(await C.page.getByTestId('insights-not-comparable').textContent());
    await openToday(C);
    const f5Cards = await C.page.locator('[data-testid="triage-card"][data-category="PERFORMANCE_TREND"], [data-testid="triage-card"][data-category="VOLUME_REFERENCE"]').count();
    await C.close();
    ok('C.2', 'coach Ignición: solo lectura (sin editor), el sustituto escrito a mano figura como no comparable y sin tarjetas de tendencia ni volumen',
      '1/0/true/0', `${readOnly}/${editorCount}/${/Press en máquina QA/.test(notComparable)}/${f5Cards}`);
  });

  ok('N0', 'red: 0 peticiones al proyecto de producción', '0', String(sink.forbidden));
  ok('N1', 'sin errores de página', '0', String(sink.errors.length));
  if (sink.errors.length) log('  errores de página:', sink.errors.slice(0, 5).join(' | '));
} catch (error) {
  fatal = error;
  log(`FATAL: ${error.stack ?? error.message}`);
} finally {
  await browser?.close().catch(() => {});
  for (const server of servers) server.kill();
  try {
    const report = await cleanup();
    ok('Z', 'limpieza: 0 cuentas, perfiles, programas, sesiones, avisos y filas privadas de F5 y de la cola de la corrida',
      '0/0/0/0/0/0/0', `${report.authUsers}/${report.usersMaster}/${report.profiles}/${report.programs}/${report.sessions}/${report.notifications}/${report.privateRows}`);
  } catch (error) {
    ok('Z', 'limpieza', 'ok', `falló: ${error.message}`, false);
  }
  const pass = results.filter((r) => r.pass).length;
  const fail = results.length - pass;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f5-${TARGET}-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: 'vite preview local (V2 encendida y sin compuerta)',
    target: TARGET === 'local' ? `${lab.F0_LAB.id} (Docker)` : REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F5 E2E ${TARGET.toUpperCase()} ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

// F3 · Aceptación E2E de Disciplina «Hoy» con servicios reales (Auth, RPC, RLS, Storage) y el paquete compilado de esta rama,
// servido con `vite preview` y con las compuertas VITE_TRAINER_PRO_V2_WRITE y VITE_COACH_ATHLETE_INVITATIONS AUSENTES.
//   node tools/review/with-review-keys.mjs tools/review/f3-hosted-e2e.mjs            → revisión (genesis-f5-review)
//   GENESIS_LAB=genesis-f3 node tools/review/f3-hosted-e2e.mjs --target local         → laboratorio Docker (ensayo de la interfaz)
// Nunca producción (kfcprkjhlcimdfcxputm): cualquier petición a ese proyecto se bloquea y se cuenta.
// Recorrido (P): plan semanal F2 con variantes entreno/descanso aprobado y seleccionado por el coach Élite con sus RPC; el coach
// define en la interfaz el calendario (hoy entreno); el atleta (móvil, ES) ve lo previsto sin nada marcado, declara una comida
// sin foto, ve su sesión de Trainer Pro sin que se le vuelva a preguntar, provoca un conflicto desde otra sesión (escritorio),
// adjunta una foto opcional, reintenta tras un corte de red sin duplicar, deja una foto huérfana que se limpia, registra una
// comida fuera del plan y hábitos con vacíos; el coach cambia la versión durante el día y lee el histórico (escritorio, EN).
// Escenarios: día de descanso con actividad adicional (sesión sin detalle), día sin interacción, acceso cruzado, privacidad de
// Women's y elegibilidad de 7 perfiles × 4 apps en escritorio y móvil.
// Cuentas qa-f3-*-<corrida>@example.com; limpieza en `finally` (cuentas, diarios, fotos y filas privadas de F3) con comprobación.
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
const RUN = `f3${randomBytes(3).toString('hex')}`;
const FLAGS = ['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS'];
const SHOTS = resolve(REPO, `.lab/f3/e2e-shots-${TARGET}`);
const TZ = 'America/Bogota';
const PHOTO = resolve(REPO, '.lab/f3/meal.png');
mkdirSync(SHOTS, { recursive: true });

const lab = TARGET === 'local' ? await import('../../scripts/lab/f0-lib.mjs') : await import('../../scripts/lab/f0-lib.mjs');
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
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));
const expectResponse = (page, predicate, timeout = 60000) => { const p = page.waitForResponse(predicate, { timeout }); p.catch(() => {}); return p; };
const isDiscipline = (action) => (r) => r.url().includes('/rpc/genesis_discipline') && r.request().method() === 'POST' && r.request().postDataJSON()?.p_action === action;
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const isoDow = (date) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
// SQL de solo lectura para comprobar filas privadas (el esquema private no se expone por PostgREST).
const sqlRows = (sql) => (TARGET === 'local'
  ? lab.queryLocal(sql.replace(/\s+/g, ' '))
  : lab.rowsStaging(sql).map((row) => Object.values(row).map(String)));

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
  const outDir = resolve(REPO, '.lab/review-dist', `f3-${TARGET}-${RUN}`);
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
    if (!/^https?:$/.test(url.protocol)) return route.continue();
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
  const email = `qa-f3-${label}-${RUN}@example.com`;
  const fullName = `QA F3 ${label} ${RUN}`;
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
const ROUTINE = [{ day: 1, title: 'F3 Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
async function athlete(c, plan, label, { gender = 'Masculino', goal = 'MUSCLE_GAIN', locale = 'es', selectedApp = null } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c?.profileId ?? null, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 179, gender, goal,
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE, ...(selectedApp ? { selected_app_single: selectedApp } : {}),
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: plan === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
    duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString(),
  }).select('id').single(), `programa ${label}`).id;
  return a;
}
// Plan semanal (7 días) con el flujo real de F2: borrador, envío, aprobación y selección por el coach.
async function weeklyPlan(c, a, { variants = true, title = 'Semana F3', starts = localDate(-1), selectionRevision = 0, mealsTraining = ['Desayuno de entreno', 'Almuerzo de entreno', 'Cena de entreno'], mealsRest = ['Desayuno de descanso', 'Cena de descanso'] } = {}) {
  const meals = [];
  for (let d = 1; d <= 7; d += 1) {
    if (variants) {
      mealsTraining.forEach((t, i) => meals.push({ week_day: d, day_type: 'TRAINING_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
      mealsRest.forEach((t, i) => meals.push({ week_day: d, day_type: 'REST_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Avena', quantity: 60, quantity_unit: 'G' }] }));
    } else {
      mealsTraining.forEach((t, i) => meals.push({ week_day: d, day_type: 'EVERY_DAY', meal_number: i + 1, title: t, items: [{ position: 1, food_name: 'Arroz', quantity: 100, quantity_unit: 'G' }] }));
    }
  }
  const payload = { title, time_zone: TZ, starts_on: starts, target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70, meals };
  const saved = checked(await c.client.rpc('genesis_save_nutrition_draft', { p_program_id: a.programId, p_version_id: null, p_expected_revision: null, p_payload: payload }), `borrador ${a.label}`);
  checked(await c.client.rpc('genesis_submit_nutrition_draft', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision }), `enviar ${a.label}`);
  checked(await c.client.rpc('genesis_review_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_revision: saved.draft_revision, p_decision: 'APPROVED', p_note: 'Plan F3' }), `aprobar ${a.label}`);
  checked(await c.client.rpc('genesis_select_nutrition_version', { p_program_id: a.programId, p_version_id: saved.version_id, p_expected_selection_revision: selectionRevision }), `seleccionar ${a.label}`);
  return saved.version_id;
}
const rpc = (who, action, athleteId, date, payload = {}) => who.client.rpc('genesis_discipline', { p_action: action, p_athlete: athleteId, p_local_date: date, p_payload: payload });
const recordOf = async (a, date = localDate(0)) => (await admin.from('daily_logs').select('habits_data').eq('user_id', a.id).eq('log_date', date).maybeSingle()).data?.habits_data ?? null;
async function mealObjects(a) {
  const root = `${a.profileId}/daily_meals`;
  const out = [];
  const { data: top } = await admin.storage.from('athlete_evidence').list(root, { limit: 100 });
  for (const entry of top ?? []) {
    if (entry.id) { out.push(`${root}/${entry.name}`); continue; }
    const { data: inner } = await admin.storage.from('athlete_evidence').list(`${root}/${entry.name}`, { limit: 100 });
    for (const f of inner ?? []) if (f.id) out.push(`${root}/${entry.name}/${f.name}`);
  }
  return out;
}
const mealCard = (page, n) => page.locator(`[data-testid="meal-item"][data-meal-number="${n}"]`);
// Respuestas marcadas (comidas, entrenamiento y tipo de día); el conmutador Hoy/Ayer no es una respuesta.
const pressed = (page, scope) => page.locator(`${scope} main button[aria-pressed="true"]`).count();
async function openToday(s) {
  const loaded = expectResponse(s.page, isDiscipline('READ'));
  await s.page.goto(`${APP}/client/disciplina`);
  await loaded;
  await s.page.locator('[data-testid="discipline-planned"]').waitFor();
  await s.page.waitForTimeout(500);
}
async function openCoachDiscipline(s, a) {
  const loaded = expectResponse(s.page, isDiscipline('RANGE'));
  await s.page.goto(`${APP}/coach/client/${a.profileId}`);
  await s.page.getByRole('button', { name: /^\s*(Seguimiento|Follow-up|Tracking)\s*$/i }).click();
  await loaded;
  await s.page.locator('[data-testid="coach-week-summary"]').waitFor();
  await s.page.waitForTimeout(500);
}

async function cleanup() {
  const report = {};
  const users = created.users;
  for (const pid of created.athleteProfiles) {
    const paths = await mealObjects({ profileId: pid }).catch(() => []);
    if (paths.length) await admin.storage.from('athlete_evidence').remove(paths);
  }
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (users.length) {
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
    checked(await admin.from('daily_logs').delete().in('user_id', users), 'diarios QA');
  }
  for (const id of users) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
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
  report.notifications = (await countOf('system_notifications', 'recipient_id', users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.plans = await countOf('athlete_nutrition_plans', 'athlete_id', created.athleteProfiles);
  report.dailyLogs = await countOf('daily_logs', 'user_id', users);
  report.sessions = await countOf('athlete_training_sessions', 'athlete_id', created.athleteProfiles);
  report.objects = 0;
  for (const pid of created.athleteProfiles) report.objects += (await mealObjects({ profileId: pid }).catch(() => [])).length;
  const ids = created.athleteProfiles.map((id) => `'${id}'`).join(',') || "'00000000-0000-0000-0000-000000000000'";
  report.f3Rows = Number(sqlRows(`select (select count(*) from private.discipline_training_schedules where athlete_id in (${ids}))
    + (select count(*) from private.discipline_day_contexts where athlete_id in (${ids}))
    + (select count(*) from private.discipline_day_events where athlete_id in (${ids}))
    + (select count(*) from private.athlete_discipline_snapshots where athlete_id in (${ids})) as n`)[0][0]);
  return report;
}

let server; let fatal = null;
try {
  await assertKeysBelongToTarget();
  ok('G0', `destino: ${TARGET === 'local' ? 'laboratorio Docker genesis-f3' : 'genesis-f5-review'} (nunca producción)`, TARGET === 'local' ? '127.0.0.1:54501' : REF,
    TARGET === 'local' ? API_HOST.host : API_HOST.hostname.split('.')[0]);
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  ok('K0', 'paquete de F3: apunta al destino, sin el ref de producción, sin compuertas en el entorno ni archivos .env',
    'true/false/0/0', `${bundle.hasTarget}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);
  if (!existsSync(PHOTO)) {
    // PNG de 8×8 generado aquí (sin datos personales): la compresión de F1 lo convierte en WebP/JPEG.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');
    writeFileSync(PHOTO, png);
  }

  // ------------------------------------------------------------------ cuentas QA (7 perfiles + atletas del recorrido)
  const sa = await actor('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl', { locale: 'en' });
  const cx = await coach('ELITE', 'cx');
  const ai = await athlete(ci, 'IGNICION', 'ai', { goal: 'FAT_LOSS', selectedApp: 'TRAINING' });
  const ae = await athlete(ce, 'EVOLUCION', 'ae');
  const al = await athlete(cl, 'ELITE', 'al', { gender: 'Femenino', goal: 'FAT_LOSS', locale: 'en' });
  const at = await athlete(cl, 'ELITE', 'at');
  const ar = await athlete(cl, 'ELITE', 'ar', { locale: 'en' });
  const an = await athlete(cl, 'ELITE', 'an');
  const versionAt = await weeklyPlan(cl, at);
  await weeklyPlan(cl, ar);
  await weeklyPlan(cl, an, { variants: false, mealsTraining: ['Desayuno', 'Almuerzo', 'Cena'] });
  ok('S0', 'datos QA: Super Admin, 4 coaches y 6 atletas; planes semanales F2 aprobados y seleccionados con las RPC del coach', '5/6', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  server = SERVED ? null : await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  const today = localDate(0);
  const dow = isoDow(today);

  // P.1 El coach Élite (escritorio, EN) define en la interfaz el calendario de «at»: hoy entreno, mañana descanso.
  {
    const c = await session(cl, 'escritorio', 'en');
    await openCoachDiscipline(c, at);
    const editor = c.page.locator('[data-testid="training-schedule-editor"]');
    await editor.locator(`button[data-weekday="${dow}"]`).click();
    const next = dow === 7 ? 1 : dow + 1;
    await editor.locator(`button[data-weekday="${next}"]`).click();
    await editor.locator(`button[data-weekday="${next}"]`).click();
    const saved = expectResponse(c.page, isDiscipline('SET_SCHEDULE'));
    await editor.locator('[data-testid="schedule-save"]').click();
    const response = await saved;
    await c.page.locator('[data-testid="schedule-current"]').waitFor();
    const current = await c.page.locator('[data-testid="schedule-current"]').innerText();
    await c.page.screenshot({ path: join(SHOTS, 'P1-coach-calendario-en.png'), fullPage: true });
    await c.close();
    ok('P.1', 'el coach Élite define el calendario en la interfaz (EN): hoy entreno, mañana descanso, desde hoy y en la zona del plan',
      `200/true/${TZ}`, `${response.status()}/${current.includes(today)}/${current.includes(TZ) ? TZ : current}`);
    checked(await rpc(cl, 'SET_SCHEDULE', ar.profileId, null, { request_id: crypto.randomUUID(), expected_schedule_id: null, time_zone: TZ, effective_from: today,
      training_days: [], rest_days: [dow] }), 'calendario ar');
  }

  // P.2 El atleta (móvil, ES) abre Disciplina: lo previsto con la variante de entreno y nada marcado de antemano.
  const A = await session(at, 'movil', 'es');
  {
    await openToday(A);
    const dayType = await A.page.locator('[data-testid="planned-day-type"]').innerText();
    const nutritionText = await A.page.locator('[data-testid="planned-nutrition"]').innerText();
    const meals = await A.page.locator('[data-testid="meal-item"]').count();
    const anyPressed = await pressed(A.page, '[data-testid="discipline-today"]');
    const metrics = await A.page.locator('[data-testid="nutrition-metrics"]').innerText();
    await A.page.screenshot({ path: join(SHOTS, 'P2-atleta-hoy-movil-es.png'), fullPage: true });
    ok('P.2', 'atleta (móvil, ES): hoy entreno por el calendario del coach, variante de entreno con 3 comidas y ninguna respuesta preseleccionada',
      'true/true/3/0/0 de 3 con registro', `${/Entrenamiento/.test(dayType) && /calendario de tu coach/.test(dayType)}/${/variante de entrenamiento/.test(nutritionText)}/${meals}/${anyPressed}/${metrics}`);
  }

  // P.3 Declaración de una comida sin foto.
  {
    const saved = expectResponse(A.page, isDiscipline('DECLARE_MEAL'));
    await mealCard(A.page, 1).locator('button[data-status="REALIZADO"]').click();
    const response = await saved;
    await mealCard(A.page, 1).getByText('Guardado').waitFor();
    const status = await mealCard(A.page, 1).locator('[data-testid="meal-status"]').innerText();
    const rec = await recordOf(at);
    ok('P.3', 'comida declarada sin foto: REALIZADO con su versión e identidad; ninguna foto exigida ni subida',
      `200/Realizado/REALIZADO/${versionAt}/false/0`,
      `${response.status()}/${status}/${rec?.meals?.[0]?.status}/${rec?.meals?.[0]?.plan_version_id}/${Boolean(rec?.meals?.[0]?.photo_path)}/${(await mealObjects(at)).length}`);
  }

  // P.4 Día de descanso de «ar» (escritorio, EN) con su variante.
  {
    const r = await session(ar, 'escritorio', 'en');
    await openToday(r);
    const dayType = await r.page.locator('[data-testid="planned-day-type"]').innerText();
    const meals = await r.page.locator('[data-testid="meal-item"]').count();
    const training = await r.page.locator('[data-testid="planned-training"]').innerText();
    await r.page.screenshot({ path: join(SHOTS, 'P4-descanso-escritorio-en.png'), fullPage: true });
    await r.close();
    ok('P.4', 'día de descanso explícito (EN, escritorio): variante de descanso con 2 comidas; entrenamiento no programado',
      'true/2/true', `${/Rest/.test(dayType) && /coach’s schedule/.test(dayType)}/${meals}/${/not scheduled \(rest\)/.test(training)}`);
  }

  // P.5 Sesiones reales de Trainer Pro: «at» con detalle parcial (1 de 3 series, formato 1) y «ar» sin detalle en su descanso.
  {
    const partial = { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, weight: 60, reps: 8, rir: 2 }] }] };
    const s1 = checked(await at.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: partial }), 'sesión at');
    checked(await ar.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {} }), 'sesión ar');
    await openToday(A);
    const summary = await A.page.locator('[data-testid="training-session-summary"]').innerText();
    const questions = await A.page.locator('[data-testid="discipline-training"] [role="group"]').count();
    const metrics = await A.page.locator('[data-testid="training-metrics"]').innerText();
    ok('P.5', 'Disciplina muestra la sesión registrada (1 de 3 series, el resto sin dato) sin volver a preguntar por el entrenamiento',
      'true/true/0/1 registrada sin detalle; 1 de 1 con registro', `${s1?.ok}/${/1 de 3 series con registro; el resto sin dato/.test(summary)}/${questions}/${metrics}`);
    const r = await session(ar, 'movil', 'en');
    await openToday(r);
    const restSummary = await r.page.locator('[data-testid="training-session-summary"]').innerText();
    const restText = await r.page.locator('[data-testid="discipline-training"]').innerText();
    const restMetrics = await r.page.locator('[data-testid="training-metrics"]').innerText();
    await r.close();
    ok('P.5b', 'sesión sin detalle en día de descanso: «registrada; ejecución detallada no disponible», actividad adicional sin penalización',
      'true/true/Not applicable', `${/Session recorded; detailed execution not available/.test(restSummary)}/${/additional activity, with no penalty/.test(restText)}/${restMetrics}`);
  }

  // P.6 Conflicto: la misma comida desde el móvil (A) y desde otra sesión de escritorio con datos obsoletos (B).
  const B = await session(at, 'escritorio', 'es');
  {
    await openToday(B);
    const savedA = expectResponse(A.page, isDiscipline('DECLARE_MEAL'));
    await mealCard(A.page, 2).locator('button[data-status="PARCIAL"]').click();
    await savedA;
    await mealCard(A.page, 2).getByText('Guardado').waitFor();
    const savedB = expectResponse(B.page, isDiscipline('DECLARE_MEAL'));
    await mealCard(B.page, 2).locator('button[data-status="NO_REALIZADO"]').click();
    const conflict = await savedB;
    await B.page.locator('[data-testid="discipline-conflict"]').waitFor();
    await B.page.screenshot({ path: join(SHOTS, 'P6-conflicto-escritorio.png'), fullPage: true });
    const reload = expectResponse(B.page, isDiscipline('READ'));
    await B.page.locator('[data-testid="discipline-conflict"]').getByRole('button', { name: /Recargar|Reload/ }).click();
    await reload;
    await B.page.waitForTimeout(500);
    const statusB = await mealCard(B.page, 2).locator('[data-testid="meal-status"]').innerText();
    const rec = await recordOf(at);
    ok('P.6', 'edición obsoleta desde otra sesión: conflicto visible, no sobrescribe; al recargar se ve el cambio del móvil',
      'false/Parcial/PARCIAL/2', `${conflict.ok()}/${statusB}/${rec.meals.find((m) => m.meal_num === 2)?.status}/${rec.meals.length}`);
  }

  // P.7 Foto opcional en la comida 3 sin responder: se adjunta como contexto y el estado sigue siendo «Sin registrar».
  {
    const before = await A.page.locator('[data-testid="nutrition-metrics"]').innerText();
    const upload = expectResponse(A.page, (r) => r.url().includes('/storage/v1/object/athlete_evidence/') && r.request().method() === 'POST');
    const saved = expectResponse(A.page, isDiscipline('DECLARE_MEAL'));
    await mealCard(A.page, 3).locator('[data-testid="meal-photo-input"]').setInputFiles(PHOTO);
    const up = await upload;
    await saved;
    await mealCard(A.page, 3).getByText('Guardado').waitFor();
    const status = await mealCard(A.page, 3).locator('[data-testid="meal-status"]').innerText();
    const after = await A.page.locator('[data-testid="nutrition-metrics"]').innerText();
    const objects = await mealObjects(at);
    const rec = await recordOf(at);
    ok('P.7', 'foto opcional: comprimida y guardada en Storage privado; el estado sigue «Sin registrar» y las métricas no cambian',
      `200/Sin registrar/${before}/1/true`, `${up.status()}/${status}/${after}/${objects.length}/${objects[0] === rec.meals.find((m) => m.meal_num === 3)?.photo_path}`);
  }

  // P.8 Reintento tras un corte de red: el servidor aplicó la primera petición; el reintento usa el mismo request_id y no duplica.
  {
    const revBefore = (await recordOf(at)).revision;
    let cut = 0;
    await A.page.route('**/rest/v1/rpc/genesis_discipline', async (route) => {
      if (route.request().postDataJSON()?.p_action !== 'DECLARE_MEAL' || cut > 0) return route.continue();
      cut += 1;
      await route.fetch();   // llega al servidor y se aplica…
      return route.abort('failed'); // …pero el navegador no recibe la respuesta
    });
    await mealCard(A.page, 3).locator('button[data-status="REALIZADO"]').click();
    await mealCard(A.page, 3).getByRole('button', { name: /Reintentar|Retry/ }).waitFor();
    const revMiddle = (await recordOf(at)).revision;
    await A.page.unroute('**/rest/v1/rpc/genesis_discipline');
    const retried = expectResponse(A.page, isDiscipline('DECLARE_MEAL'));
    await mealCard(A.page, 3).getByRole('button', { name: /Reintentar|Retry/ }).click();
    const body = await (await retried).json();
    await mealCard(A.page, 3).getByText('Guardado').waitFor();
    const revAfter = (await recordOf(at)).revision;
    ok('P.8', 'corte de red tras aplicar: «Reintentar» reenvía la misma petición; el servidor la reconoce (replayed) y la revisión sube una sola vez',
      `${revBefore + 1}/true/${revBefore + 1}`, `${revMiddle}/${body.replayed}/${revAfter}`);
  }

  // P.9 Foto de una subida cuya declaración falla (conflicto desde B, obsoleto): el objeto temporal propio se limpia.
  {
    const before = await mealObjects(at);
    const upload = expectResponse(B.page, (r) => r.url().includes('/storage/v1/object/athlete_evidence/') && r.request().method() === 'POST');
    const declared = expectResponse(B.page, isDiscipline('DECLARE_MEAL'));
    const removed = expectResponse(B.page, (r) => r.url().includes('/storage/v1/object/athlete_evidence') && r.request().method() === 'DELETE');
    await mealCard(B.page, 3).locator('[data-testid="meal-photo-input"]').setInputFiles(PHOTO);
    const up = await upload;
    const d = await declared;
    const del = await removed;
    await B.page.waitForTimeout(800);
    const after = await mealObjects(at);
    ok('P.9', 'subida fallida (conflicto): la foto temporal propia se borra; la evidencia ya referenciada sigue intacta',
      `200/false/200/${before.length}/true`, `${up.status()}/${d.ok()}/${del.status()}/${after.length}/${before.every((p) => after.includes(p))}`);
  }

  // P.10 Comida fuera del plan sin foto y hábitos con vacíos (null, no 0).
  {
    await A.page.locator('[data-testid="meals-extra"] input[maxlength="80"]').fill('Fruta a media tarde');
    const extra = expectResponse(A.page, isDiscipline('LOG_EXTRA_MEAL'));
    await A.page.locator('[data-testid="meals-extra"]').getByRole('button', { name: /Añadir|Add/ }).click();
    await extra;
    await A.page.locator('[data-field="water"]').fill('2,5');
    const habits = expectResponse(A.page, isDiscipline('SAVE_HABITS'));
    await A.page.locator('[data-testid="discipline-habits"] button[type="submit"]').click();
    await habits;
    await A.page.locator('[data-testid="discipline-habits"]').getByText('Guardado').waitFor();
    const metrics = await A.page.locator('[data-testid="nutrition-metrics"]').innerText();
    const rec = await recordOf(at);
    await A.page.screenshot({ path: join(SHOTS, 'P10-atleta-completo-movil-es.png'), fullPage: true });
    ok('P.10', 'comida fuera del plan (no cuenta) y hábitos: 2,5 L; sueño y pasos vacíos quedan null',
      '1/Fruta a media tarde/2.5/null/null/2 realizadas y 1 parcial; 3 de 3 con registro',
      `${rec.extras.length}/${rec.extras[0]?.label}/${rec.habits.water}/${rec.habits.sleep}/${rec.habits.steps}/${metrics}`);
  }

  // P.11 Cambio de versión durante el día: el coach aprueba y selecciona una versión nueva (2 comidas de entreno) que rige hoy.
  let versionTwo;
  {
    versionTwo = await weeklyPlan(cl, at, { title: 'Semana F3 v2', starts: today, selectionRevision: 1, mealsTraining: ['Desayuno nuevo', 'Cena nueva'], mealsRest: ['Descanso nuevo'] });
    await openToday(A);
    const meals = await A.page.locator('[data-testid="meal-item"]').count();
    const superseded = await A.page.locator('[data-testid="meals-superseded"] li').count();
    const metrics = await A.page.locator('[data-testid="nutrition-metrics"]').innerText();
    const rec = await recordOf(at);
    ok('P.11', 'cambio de plan el mismo día: lo previsto pasa a la versión 2 (2 comidas); las 3 declaraciones de la versión 1 se conservan aparte, sin inflar el denominador',
      `2/3/0 de 2 con registro/3/${versionAt}`, `${meals}/${superseded}/${metrics}/${rec.meals.length}/${rec.meals[0].plan_version_id}`);
    await B.close();
  }

  // P.12 El coach (escritorio, EN) lee el histórico del día con versión y fuente.
  {
    const c = await session(cl, 'escritorio', 'en');
    await openCoachDiscipline(c, at);
    const planned = await c.page.locator('[data-testid="coach-planned"]').innerText();
    const tp = await c.page.locator('[data-testid="coach-trainer-pro"]').innerText();
    const meals = await c.page.locator('[data-testid="coach-meals"]').innerText();
    const self = await c.page.locator('[data-testid="coach-self-report"]').innerText();
    await c.page.locator('[data-testid="coach-technical"] summary').click();
    const tech = await c.page.locator('[data-testid="coach-technical"]').innerText();
    const week = await c.page.locator('[data-testid="week-nutrition-open"]').innerText();
    await c.page.screenshot({ path: join(SHOTS, 'P12-coach-historico-en.png'), fullPage: true });
    await c.close();
    ok('P.12', 'coach Élite (EN): previsto con versión 2 y aviso de cambio en el día; Trainer Pro sin clasificar por detalle insuficiente; declaraciones de la versión 1 como superadas; detalle técnico; hábitos sin dato visibles',
      'true/true/true/true/true/true', `${/version 2/.test(planned) && /changed during the day/.test(planned)}/${/Unclassified \(insufficient detail\)/.test(tp)}/${/superseded that day; not counted/.test(meals) && /version 1/.test(meals)}/${tech.includes(versionTwo)}/${/Sleep —/.test(self) && /Water 2.5 L/.test(self)}/${/0 of 2 with a record/.test(week)}`);
  }

  // P.13 Día sin interacción: «an» abre Disciplina y no toca nada; el coach no ve ningún realizado.
  {
    const n = await session(an, 'movil', 'es');
    await openToday(n);
    const anyPressed = await pressed(n.page, '[data-testid="discipline-today"]');
    const metrics = await n.page.locator('[data-testid="nutrition-metrics"]').innerText();
    const training = await n.page.locator('[data-testid="planned-training"]').innerText();
    await n.close();
    const range = checked(await rpc(cl, 'RANGE', an.profileId, null, { days: 7 }), 'RANGE an');
    const todayFacts = range.days.at(-1);
    ok('P.13', 'día sin interacción: nada preseleccionado, 0 de 3 con registro, sin calendario = planificación desconocida (sin descanso ni incumplimiento inventados); sin registro diario creado',
      '0/0 de 3 con registro/true/null/OPEN', `${anyPressed}/${metrics}/${/planificación desconocida/.test(training)}/${todayFacts.record}/${todayFacts.day_status}`);
  }

  // P.14 Acceso cruzado y elegibilidad en servidor.
  {
    const deny = async (who, athleteId) => (await rpc(who, 'READ', athleteId, null)).error?.message ?? 'OK';
    const results14 = [await deny(ce, at.profileId), await deny(ci, at.profileId), await deny(cx, at.profileId), await deny(al, at.profileId), await deny(ae, null),
      (await rpc(sa, 'READ', at.profileId, null)).error ? 'ERR' : 'OK', (await rpc(sa, 'DECLARE_MEAL', at.profileId, today, {})).error?.message ?? 'OK'];
    const c = await session(ce, 'escritorio', 'es');
    await c.page.goto(`${APP}/coach/client/${ae.profileId}`);
    await c.page.getByRole('button', { name: /^\s*(Seguimiento|Follow-up|Tracking)\s*$/i }).click();
    const eliteOnly = await c.page.locator('[data-testid="discipline-elite-only"]').count();
    await c.close();
    ok('P.14', 'servidor: Evolución, Ignición, Élite ajeno y otro atleta rechazados; atleta Evolución no elegible; Super Admin solo lectura; UI de Evolución sin Disciplina',
      'DENIED/DENIED/DENIED/DENIED/NOT_ELIGIBLE/OK/FORBIDDEN/1',
      `${results14.slice(0, 4).map((m) => (/ACCESS_DENIED/.test(m) ? 'DENIED' : m)).join('/')}/${/NOT_ELIGIBLE/.test(results14[4]) ? 'NOT_ELIGIBLE' : results14[4]}/${results14[5]}/${/WRITE_FORBIDDEN/.test(results14[6]) ? 'FORBIDDEN' : results14[6]}/${eliteOnly}`);
  }

  // P.15 Privacidad de Women's: Disciplina no lee ni devuelve datos de Women's.
  {
    const range = checked(await rpc(cl, 'RANGE', al.profileId, null, { days: 7 }), 'RANGE al');
    const text = JSON.stringify(range).toLowerCase();
    const defs = sqlRows("select coalesce(string_agg(pg_get_functiondef(p.oid), ' '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.proname like 'genesis_discipline%' and p.proname <> 'genesis_discipline_snapshot'")[0].join('|').toLowerCase();
    ok('P.15', 'Women\'s: la respuesta de Disciplina no contiene datos hormonales ni del diario, y las funciones de F3 no leen sus tablas',
      'false/false', `${/hormonal|womens|period_started|symptom/.test(text)}/${/womens_performance|hormonal_data/.test(defs)}`);
  }

  // G. elegibilidad: 7 perfiles × 4 apps (escritorio y móvil).
  {
    const APPS = { trainerPro: '/client/entrenamiento', architect: '/client/arquitecto', discipline: '/client/disciplina', hormonal: '/client/womens-performance' };
    const expected = { sa: [], ci: [], ce: [], cl: [], ai: ['trainerPro'], ae: ['trainerPro', 'architect'], al: ['trainerPro', 'architect', 'discipline', 'hormonal'] };
    const who = { sa, ci, ce, cl, ai, ae, al };
    const denials = ['Esta aplicación no está incluida en tu plan o no cumple las reglas de elegibilidad.', 'This application is not included in your plan or does not meet eligibility rules.',
      'Tu cuenta no tiene autorización para acceder a este recurso.', 'Your account is not authorized to access this resource.',
      'Tu rol o plan actual no permite utilizar este modo operacional.', 'Your current role or plan cannot use this operational mode.',
      'Genesis no encontró el perfil operacional Athlete requerido para esta experiencia.', 'Genesis could not find the Athlete operational profile required for this experience.'];
    for (const vp of ['escritorio', 'movil']) {
      let mismatches = 0; const notesG = [];
      for (const [key, user] of Object.entries(who)) {
        const s = await session(user, vp, user.locale);
        for (const [appKey, path] of Object.entries(APPS)) {
          await s.page.goto(`${APP}${path}`);
          await s.page.waitForLoadState('networkidle').catch(() => {});
          await s.page.waitForTimeout(500);
          const text = await s.page.evaluate(() => document.body.innerText || '');
          const at2 = new URL(s.page.url()).pathname;
          const denied = denials.some((d) => text.includes(d)) || at2 !== path;
          const allowed = expected[key].includes(appKey);
          if (allowed === denied || (allowed && text.trim().length < 40)) { mismatches += 1; notesG.push(`${key}${appKey}:${denied ? 'bloqueada' : 'abierta'}@${at2}`); }
        }
        await s.close();
      }
      ok(`G.${vp}`, `7 perfiles × 4 apps (${vp}): acceso solo donde corresponde y bloqueo esperado en el resto`, '0', String(mismatches), mismatches === 0);
      if (notesG.length) log('  discrepancias:', notesG.join(' '));
    }
  }
  await A.close();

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
    ok('Z', 'limpieza: 0 cuentas, perfiles, avisos, programas, planes, diarios, sesiones, fotos y filas privadas de F3 de la corrida',
      '0/0/0/0/0/0/0/0/0/0', `${report.authUsers}/${report.usersMaster}/${report.profiles}/${report.notifications}/${report.programs}/${report.plans}/${report.dailyLogs}/${report.sessions}/${report.objects}/${report.f3Rows}`);
  } catch (error) {
    ok('Z', 'limpieza', 'ok', `falló: ${error.message}`, false);
  }
  const pass = results.filter((r) => r.pass).length;
  const fail = results.length - pass;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f3-${TARGET}-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: SERVED ? APP : 'vite preview local', target: TARGET === 'local' ? 'genesis-f3 (Docker)' : REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F3 E2E ${TARGET.toUpperCase()} ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

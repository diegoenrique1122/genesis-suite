// F2 · Aceptación E2E en el proyecto AISLADO de revisión (genesis-f5-review, tmavvpogmyhecocmhrtz). Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/f2-hosted-e2e.mjs
// Servicios reales (Auth, RPC, RLS) con sesiones reales y el paquete compilado de esta rama, servido con `vite preview`, con las
// compuertas VITE_TRAINER_PRO_V2_WRITE y VITE_COACH_ATHLETE_INVITATIONS AUSENTES.
// Recorrido principal (J): el atleta responde la encuesta (móvil, ES, America/Bogota) → propuesta automática sin el coach
// conectado → el coach abre la explicación → fija una comida → sustituye un alimento → regenera → guarda → recarga → aprueba
// para una fecha futura → hoy sigue su plan → repite una semana futura.
// Escenarios (X): alergia reconocida (escritorio, EN), alergia no reconocida, rechazo de suplementos, objetivo ambiguo, sin coach,
// coach Ignición (solo lectura), coach ajeno, reintento y dos solicitudes simultáneas, coach Élite en EN y móvil, Disciplina con
// plan semanal y elegibilidad de los 7 perfiles en las 4 apps (escritorio y móvil).
// Ajustes de la revisión de cierre: alergia no reconocida → ficha sin menú, guarda del servidor y aclaración del coach en la
// interfaz con zona confirmada (X.2); interrupción entre guardar la encuesta y FULFILL con recuperación al volver a abrir la app
// (X.12); cambio de objetivo con la actividad heredada confirmada por el atleta (X.13), cambiada por el atleta (X.14) o ausente,
// pedida sola (X.15).
// Cuentas qa-f2-*-<corrida>@example.com; limpieza en `finally` y comprobación de residuos.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { createNutritionProposalService, generateAfterRevision, proposalPayload } from '../../src/services/nutritionProposalService.js';
import { legacyFoodPreferences } from '../../src/utils/legacyFoodPreferences.js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { answer, questionCount, send, waitForQuestion } from './questionnaire-ui.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const PORT = 5198;
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite preview local; ver served-app.mjs.
const SERVED = servedApp();
const APP = SERVED?.origin ?? `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f2${randomBytes(3).toString('hex')}`;
const FLAGS = ['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS'];
const SHOTS = resolve(REPO, '.lab/f2/e2e-shots');
const TZ = 'America/Bogota';
mkdirSync(SHOTS, { recursive: true });

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
const password = `${randomBytes(24).toString('base64url')}A9!`;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');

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
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

async function assertKeysBelongToReview() {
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
  const outDir = resolve(REPO, '.lab/review-dist', `f2-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  return { outDir, hasReview: js.includes(REF), hasForbidden: js.includes(FORBIDDEN_REF), flagsInEnv: FLAGS.filter((k) => k in env).length, envFiles: readdirSync(REPO).filter((f) => /^\.env/.test(f)).length };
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
async function session(who, vpName = 'escritorio', locale = 'es', { before = null } = {}) {
  const context = await browser.newContext({ ...VIEWPORTS[vpName], locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.host === SERVED?.host || url.hostname === `${REF}.supabase.co`) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const alerts = [];
  page.on('pageerror', (e) => { sink.errors.push(redact(e.message).slice(0, 200)); });
  page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
  if (before) await before(page);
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
  const email = `qa-f2-${label}-${RUN}@example.com`;
  const fullName = `QA F2 ${label} ${RUN}`;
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
const ROUTINE = [{ day: 1, title: 'F2 Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
async function athlete(c, plan, label, { gender = 'Masculino', goal = 'MUSCLE_GAIN', locale = 'es', seat = true, selectedApp = null } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c?.profileId ?? null, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 179, gender, goal,
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE, ...(selectedApp ? { selected_app_single: selectedApp } : {}),
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  if (seat && c) a.programId = await seatProgram(a, c, plan);
  return a;
}
async function seatProgram(a, c, tier) {
  return checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: tier, service_focus: tier === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
    duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString(),
  }).select('id').single(), `programa ${a.label}`).id;
}
const answers = (extra = {}) => ({ goal: 'Ganar músculo', foods: 'pollo, pavo, arroz, avena, aceite de oliva, banano, brócoli', allergies: 'Ninguna', avoid: '',
  schedule: 'Mañanas', meals: '4', activityLevel: 'MODERATE', trainingSessions: '4', ...extra });
// Encuesta respondida por la API con la sesión real del atleta y propuesta calculada como en su navegador.
async function answerByApi(a, extra = {}) {
  checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId }), 'encuesta READ');
  const pending = checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId }), 'encuesta READ');
  const saved = checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId, p_action: 'SAVE', p_revision: pending.revision, p_answers: answers(extra) }), 'encuesta SAVE');
  const catalog = checked(await a.client.rpc('genesis_nutrition_food_catalog', { p_query: null }), 'catálogo');
  const service = createNutritionProposalService(a.client);
  const generated = await service.generate({ athleteId: a.profileId, survey: saved, catalog, foodGroups: legacyFoodPreferences(saved?.legacyPreferences), deviceTimeZone: TZ });
  return { saved, generated, catalog };
}
// El esquema private no se expone por PostgREST: las comprobaciones de servidor usan la RPC de lectura con la sesión adecuada.
const readAs = async (who, a, versionId = null) => checked(await who.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: a.profileId, p_payload: versionId ? { version_id: versionId } : null }), 'READ');
const versionsOf = async (a) => {
  const plan = (await admin.from('athlete_nutrition_plans').select('id').eq('athlete_id', a.profileId).maybeSingle()).data;
  if (!plan) return [];
  return checked(await admin.from('athlete_nutrition_plan_versions').select('id,version_number,status,origin,source_reference,authored_by,starts_on,ends_on,draft_revision,title,time_zone').eq('plan_id', plan.id).order('version_number'), 'versiones');
};
const mealsOf = async (versionId) => checked(await admin.from('athlete_nutrition_meals').select('id,week_day,day_type,meal_number,title').eq('version_id', versionId), 'comidas');
const itemsOf = async (mealIds) => checked(await admin.from('athlete_nutrition_meal_items').select('meal_id,position,food_name,quantity,source_reference').in('meal_id', mealIds), 'alimentos');
const surveyOf = async (a) => checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId }), `encuesta ${a.label}`).latest;
const isProposalCall = (action) => (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === action;
const isSurveyCall = (action) => (r) => r.url().includes('/rpc/genesis_nutrition_survey') && r.request().postDataJSON()?.p_action === action;
const sameInstant = (x, y) => Boolean(x && y) && new Date(x).getTime() === new Date(y).getTime();
// Cambio de objetivo con las RPC reales: el coach solicita, el atleta responde (sin actividad: la evaluación no la pregunta).
const GOAL_ANSWERS = { age: 31, weight: 78, height: 179, gender: 'Masculino', injuries: '', foods: 'pollo, pavo, arroz, avena, aceite de oliva, banano, brócoli',
  allergies: 'Ninguna', avoid: '', schedule: 'Mañanas', meals: '4' };
async function goalChange(c, a, { approve = true, goal = 'FAT_LOSS' } = {}) {
  const req = checked(await c.client.rpc('genesis_goal_change', { p_athlete: a.profileId, p_action: 'REQUEST', p_request: null, p_revision: null, p_answers: null, p_note: 'Revisar objetivo (F2)' }), `REQUEST ${a.label}`);
  const sub = checked(await a.client.rpc('genesis_goal_change', { p_athlete: null, p_action: 'SUBMIT', p_request: req.request.id, p_revision: req.request.revision, p_answers: { ...GOAL_ANSWERS, goal }, p_note: null }), `SUBMIT ${a.label}`);
  if (!approve) return sub;
  return checked(await c.client.rpc('genesis_goal_change', { p_athlete: a.profileId, p_action: 'APPROVE', p_request: req.request.id, p_revision: sub.request.revision, p_answers: null, p_note: 'Aprobado' }), `APPROVE ${a.label}`);
}
async function waitForState(who, a, states, seconds = 60) {
  let proposal = null;
  for (let i = 0; i < seconds; i += 1) {
    proposal = (await readAs(who, a)).proposal;
    if (states.includes(proposal?.state)) return proposal;
    await sleep(1000);
  }
  return proposal;
}
async function signature(versionId, weekDay, mealNumber) {
  const meal = (await mealsOf(versionId)).find((m) => m.week_day === weekDay && m.meal_number === mealNumber && m.day_type === 'EVERY_DAY');
  if (!meal) return null;
  const items = (await itemsOf([meal.id])).sort((x, y) => x.position - y.position);
  return JSON.stringify({ title: meal.title, items: items.map((i) => [i.food_name, Number(i.quantity), i.source_reference]) });
}

async function cleanup() {
  const report = {};
  const users = created.users;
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
  report.auditLogs = await countOf('audit_logs', 'user_id', users);
  return report;
}

let server; let fatal = null;
try {
  await assertKeysBelongToReview();
  ok('G0', 'claves y URL corresponden solo a genesis-f5-review', REF, new URL(API).hostname.split('.')[0]);
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  ok('K0', 'paquete de F2: apunta a revisión, sin el ref de producción, sin compuertas en el entorno ni archivos .env',
    'true/false/0/0', `${bundle.hasReview}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);

  // ------------------------------------------------------------------ cuentas QA
  const sa = await actor('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl', { locale: 'en' });
  const ai = await athlete(ci, 'IGNICION', 'ai', { goal: 'FAT_LOSS', selectedApp: 'TRAINING' });
  const ae = await athlete(ce, 'EVOLUCION', 'ae');
  const al = await athlete(cl, 'ELITE', 'al', { gender: 'Femenino', goal: 'FAT_LOSS', locale: 'en' });
  const j1 = await athlete(ce, 'EVOLUCION', 'j1');
  const j2 = await athlete(ce, 'EVOLUCION', 'j2', { locale: 'en', goal: 'MAINTENANCE' });
  const j3 = await athlete(ce, 'EVOLUCION', 'j3', { goal: 'MAINTENANCE' });
  const j4 = await athlete(ce, 'EVOLUCION', 'j4', { goal: 'MUSCLE_GAIN' });
  const j5 = await athlete(ce, 'EVOLUCION', 'j5', { goal: 'Recomposición' });
  const j6 = await athlete(ce, 'EVOLUCION', 'j6', { goal: 'MAINTENANCE', seat: false });
  checked(await admin.from('athletes_profile').update({ coach_id: null }).eq('id', j6.profileId).select('id').single(), 'quitar coach j6');
  const j8 = await athlete(ce, 'EVOLUCION', 'j8', { goal: 'MAINTENANCE' });
  const j9 = await athlete(ce, 'EVOLUCION', 'j9', { goal: 'MAINTENANCE' });
  const j10 = await athlete(ce, 'EVOLUCION', 'j10', { goal: 'MAINTENANCE' });
  const j11 = await athlete(ce, 'EVOLUCION', 'j11', { goal: 'MAINTENANCE' });
  const j12 = await athlete(ce, 'EVOLUCION', 'j12', { goal: 'MAINTENANCE' });
  const j13 = await athlete(ce, 'EVOLUCION', 'j13', { goal: 'MAINTENANCE' });
  ok('S0', 'datos QA: Super Admin, 3 coaches (Ignición, Evolución, Élite) y 15 atletas', '4/15', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  // Plan vigente de j1 desde ayer (versión clásica aprobada y seleccionada por el coach con sus RPC reales).
  const classicPayload = { title: 'Plan actual F2', time_zone: TZ, starts_on: localDate(-1), target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70,
    meals: [1, 2, 3].map((n) => ({ week_day: 0, day_type: 'EVERY_DAY', meal_number: n, title: `Comida ${n}`, items: [{ position: 1, food_name: 'Avena', quantity: 60, quantity_unit: 'G' }] })) };
  const savedA = checked(await ce.client.rpc('genesis_save_nutrition_draft', { p_program_id: j1.programId, p_version_id: null, p_expected_revision: null, p_payload: classicPayload }), 'borrador clásico');
  checked(await ce.client.rpc('genesis_submit_nutrition_draft', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_revision: savedA.draft_revision }), 'enviar clásico');
  checked(await ce.client.rpc('genesis_review_nutrition_version', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_revision: savedA.draft_revision, p_decision: 'APPROVED', p_note: 'Plan base' }), 'aprobar clásico');
  checked(await ce.client.rpc('genesis_select_nutrition_version', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_selection_revision: 0 }), 'seleccionar clásico');
  const planA = savedA.version_id;

  server = SERVED ? null : await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // ------------------------------------------------------------------ J. recorrido principal
  // J.1 El atleta responde en la interfaz (móvil, ES) sin ningún coach conectado.
  checked(await ce.client.rpc('genesis_nutrition_survey', { p_athlete: j1.profileId }), 'crear solicitud de encuesta');
  {
    const a = await session(j1, 'movil');
    await a.page.goto(`${APP}/client/arquitecto`);
    const GOAL_LABEL = '¿Qué objetivo quieres acordar con tu entrenador?';
    await waitForQuestion(a.page, 'goal', GOAL_LABEL, { timeout: 45000 });
    await answer(a.page, 'goal', GOAL_LABEL, 'Ganar músculo');
    await answer(a.page, 'foods', 'Alimentos que disfrutas y puedes conseguir (separados por comas)', answers().foods);
    await answer(a.page, 'allergies', 'Alergias o intolerancias. Escribe “ninguna” si corresponde', 'Ninguna');
    await answer(a.page, 'activityLevel', 'Nivel de actividad habitual', 'MODERATE');
    await answer(a.page, 'trainingSessions', 'Sesiones de entrenamiento por semana', '4');
    await answer(a.page, 'meals', 'Comidas al día', '4');
    const saved = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_survey') && r.request().postDataJSON()?.p_action === 'SAVE');
    const fulfilled = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'FULFILL', 90000);
    await send(a.page, { name: 'Enviar respuestas al entrenador' });
    const [s, f] = [await saved, await fulfilled];
    const body = await f.json();
    await a.page.getByText('Tu propuesta semanal está lista y tu entrenador la revisará antes de aprobarla.').waitFor({ timeout: 30000 });
    await a.page.screenshot({ path: join(SHOTS, 'J1-atleta-movil-es.png'), fullPage: true });
    await a.close();
    ok('J.1', 'el atleta responde (móvil, ES) y su navegador completa la propuesta: el servidor la guarda sin el coach conectado', '200/200/true/READY',
      `${s.status()}/${f.status()}/${body.created}/${body.proposal?.state}`);
  }
  const versionsJ = await versionsOf(j1);
  const draftP = versionsJ.find((v) => v.source_reference?.startsWith('GENESIS_ENGINE:'));
  ok('J.1b', 'borrador de la propuesta: DRAFT, ATHLETE_PROPOSAL, autor = atleta, 7 × 4 comidas, empieza mañana (Bogotá)', `DRAFT/ATHLETE_PROPOSAL/true/28/${localDate(1)}`,
    `${draftP?.status}/${draftP?.origin}/${draftP?.authored_by === j1.id}/${draftP ? (await mealsOf(draftP.id)).length : 0}/${draftP?.starts_on}`);
  const notes = checked(await admin.from('system_notifications').select('type,message').eq('recipient_id', ce.id).eq('resource_id', j1.profileId), 'avisos coach');
  ok('J.1c', 'el coach recibe un único aviso NUTRITION_PROPOSAL sin datos de la encuesta', '1/false', `${notes.filter((n) => n.type === 'NUTRITION_PROPOSAL').length}/${notes.some((n) => /pollo|alerg/i.test(n.message))}`);

  // J.2–J.6 El coach (escritorio, ES): explicación, candado, sustitución, regeneración, guardado y recarga.
  const sig1Before = await signature(draftP.id, 1, 1);
  {
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${j1.profileId}?tab=nutrition`);
    const state = c.page.getByTestId('proposal-state');
    await state.waitFor({ timeout: 45000 });
    ok('J.2', 'la tarea del coach muestra la propuesta lista para revisar', 'READY', await state.getAttribute('data-state'));
    await c.page.getByTestId('proposal-rationale').locator('summary').click();
    const rationaleText = await c.page.getByTestId('proposal-rationale').innerText();
    ok('J.2b', 'el coach abre «Cómo se calculó»: método, factor de actividad con ejercicio incluido, datos con unidad y sin suplementos', 'true',
      String(/MIFFLIN_ST_JEOR/.test(rationaleText) && /incluye el ejercicio declarado/.test(rationaleText) && /78 kg/.test(rationaleText) && /ninguna sugerencia automática/.test(rationaleText)));
    await c.page.screenshot({ path: join(SHOTS, 'J2-coach-rationale-es.png'), fullPage: true });
    await c.page.getByRole('button', { name: 'Comparar con el plan vigente', exact: true }).click();
    const table = c.page.locator('table').filter({ hasText: 'Plan vigente frente al borrador (por día)' });
    await table.waitFor({ timeout: 30000 });
    const rows = await table.locator('tbody tr').count();
    const notComputable = await table.getByText('No calculable').count();
    ok('J.2c', 'comparar vigente y borrador: 7 días y, como el plan actual tiene nutrientes desconocidos, la diferencia no se inventa', '7/true', `${rows}/${notComputable === 7}`);

    await c.page.getByRole('button', { name: 'Abrir borrador de la propuesta', exact: true }).click();
    const meal1 = c.page.locator('[data-testid="draft-meal"][data-slot="1:EVERY_DAY:1"]');
    await meal1.waitFor({ timeout: 45000 });
    const locked = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'LOCK');
    await meal1.getByRole('button', { name: 'Fijar comida' }).click();
    const lockStatus = (await locked).status();
    await c.page.waitForFunction(() => document.querySelector('[data-testid="draft-meal"][data-slot="1:EVERY_DAY:1"]')?.getAttribute('data-locked') === 'true');
    const locks = (await readAs(ce, j1, draftP.id)).locks;
    ok('J.3', 'el coach fija la comida 1 del lunes por su clave estable; queda guardada y la interfaz la bloquea', '200/1:EVERY_DAY:1/true',
      `${lockStatus}/${locks.map((l) => `${l.weekDay}:${l.dayType}:${l.mealNumber}`).join(',')}/${await meal1.evaluate((el) => el.disabled)}`);

    // Sustitución en una comida libre: el primer alimento (proteína) pasa a otra proteína del catálogo.
    const meal2 = c.page.locator('[data-testid="draft-meal"][data-slot="1:EVERY_DAY:2"]');
    const ref = meal2.getByLabel('Referencia nutricional').first();
    const current = await ref.inputValue();
    const replacement = current === 'USDA_FDC:171477' ? 'USDA_FDC:171481' : 'USDA_FDC:171477';
    await ref.selectOption(replacement);
    const saved = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_save_nutrition_draft'));
    await c.page.getByRole('button', { name: 'Guardar borrador' }).click();
    const saveStatus = (await saved).status();
    await c.page.waitForTimeout(1500);
    const meal2Rows = (await mealsOf(draftP.id)).find((m) => m.week_day === 1 && m.meal_number === 2);
    const meal2Items = (await itemsOf([meal2Rows.id])).sort((x, y) => x.position - y.position);
    ok('J.4', 'sustituir un alimento recalcula con el catálogo y se guarda; la comida fijada no cambia', `200/${replacement}/true`,
      `${saveStatus}/${meal2Items[0]?.source_reference}/${(await signature(draftP.id, 1, 1)) === sig1Before}`);

    // Regenerar: explícito, conserva la fijada y vuelve a calcular las libres.
    const regen = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'REGENERATE', 90000);
    await c.page.getByRole('button', { name: 'Regenerar', exact: true }).click();
    const regenStatus = (await regen).status();
    await c.page.waitForTimeout(1500);
    const afterRegen = (await itemsOf([(await mealsOf(draftP.id)).find((m) => m.week_day === 1 && m.meal_number === 2).id])).sort((x, y) => x.position - y.position);
    const trace = (await readAs(ce, j1)).proposal.trace.map((t) => t.kind);
    ok('J.5', 'regenerar: la comida fijada queda idéntica, la libre se recalcula y queda traza (ajuste manual y regeneración)', `200/true/true/true`,
      `${regenStatus}/${(await signature(draftP.id, 1, 1)) === sig1Before}/${afterRegen[0]?.source_reference !== replacement}/${trace.includes('MANUAL_EDIT') && trace.includes('REGENERATE')}`);

    // Guardar un ajuste y recargar: el candado sigue en la interfaz y en el servidor.
    await c.page.reload();
    await c.page.getByRole('button', { name: 'Abrir borrador de la propuesta', exact: true }).click();
    const meal3 = c.page.locator('[data-testid="draft-meal"][data-slot="2:EVERY_DAY:3"]');
    await meal3.waitFor({ timeout: 45000 });
    await meal3.getByLabel('Nombre').fill('Martes · Comida 3 (ajustada por el coach)');
    const saved2 = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_save_nutrition_draft'));
    await c.page.getByRole('button', { name: 'Guardar borrador' }).click();
    const save2 = (await saved2).status();
    await c.page.reload();
    await c.page.getByRole('button', { name: 'Abrir borrador de la propuesta', exact: true }).click();
    await c.page.locator('[data-testid="draft-meal"][data-slot="1:EVERY_DAY:1"]').waitFor({ timeout: 45000 });
    const lockedAfterReload = await c.page.locator('[data-testid="draft-meal"][data-slot="1:EVERY_DAY:1"]').getAttribute('data-locked');
    const title3 = (await mealsOf(draftP.id)).find((m) => m.week_day === 2 && m.meal_number === 3)?.title;
    ok('J.6', 'guardar y recargar: el ajuste persiste y la comida sigue fijada tras recargar', '200/true/Martes · Comida 3 (ajustada por el coach)',
      `${save2}/${lockedAfterReload}/${title3}`);
    await c.page.screenshot({ path: join(SHOTS, 'J6-editor-candado-es.png'), fullPage: true });
    await c.page.getByRole('button', { name: 'Cancelar' }).last().click();

    // J.7 Enviar, aprobar y seleccionar para una fecha futura: hoy sigue el plan actual.
    const item = c.page.locator('li').filter({ hasText: `Versión ${draftP.version_number} ·` });
    await item.getByRole('button', { name: 'Enviar a revisión' }).click();
    await item.getByRole('button', { name: 'Confirmar' }).click();
    await item.getByRole('button', { name: 'Aprobar' }).waitFor({ timeout: 30000 });
    await item.getByRole('button', { name: 'Aprobar' }).click();
    await item.getByLabel('Nota de revisión (obligatoria)').fill('Aprobada para la semana próxima.');
    await item.getByRole('button', { name: 'Confirmar' }).click();
    await item.getByRole('button', { name: 'Seleccionar' }).waitFor({ timeout: 30000 });
    await item.getByRole('button', { name: 'Seleccionar' }).click();
    const selected = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_select_nutrition_version'));
    await item.getByRole('button', { name: 'Confirmar' }).click();
    const selBody = await (await selected).json();
    await item.getByTestId('scheduled-badge').waitFor({ timeout: 30000 });
    const effective = checked(await j1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: j1.programId, p_day_type: 'EVERY_DAY' }), 'vigencia atleta');
    const proposalState = (await readAs(ce, j1)).proposal.state;
    ok('J.7', 'aprobar ≠ vigente: seleccionarla para mañana la programa y la tarea se cierra', `${draftP.id}/CLOSED`, `${selBody.scheduled_version_id}/${proposalState}`);
    ok('J.8', 'hoy el atleta sigue con su plan actual y ve el cambio programado', `EFFECTIVE/${planA}/${draftP.id}/${localDate(1)}`,
      `${effective.state}/${effective.effective_plan?.version_id}/${effective.scheduled_version_id}/${effective.scheduled_starts_on}`);

    // J.9 Repetir una semana futura (encadenada detrás de la programada).
    await item.getByRole('button', { name: 'Repetir semana' }).click();
    await item.getByLabel('Desde').fill(localDate(8));
    await item.getByLabel('Hasta (no incluido, opcional)').fill(localDate(15));
    const repeated = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_repeat_nutrition_week'));
    await item.getByRole('button', { name: 'Repetir y programar' }).click();
    const repBody = await (await repeated).json();
    await c.page.waitForTimeout(1500);
    await c.page.screenshot({ path: join(SHOTS, 'J9-versiones-programadas-es.png'), fullPage: true });
    await c.close();
    const versionsAfter = await versionsOf(j1);
    const rep = versionsAfter.find((v) => v.id === repBody.version_id);
    const original = versionsAfter.find((v) => v.id === draftP.id);
    const eff2 = checked(await j1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: j1.programId, p_day_type: 'EVERY_DAY' }), 'vigencia atleta 2');
    ok('J.9', 'repetir semana: versión NUEVA aprobada (REPEAT:origen) en cola tras la programada; la aprobada no cambia y hoy sigue el plan actual',
      `APPROVED/REPEAT:${draftP.id}/${localDate(8)}/2/${localDate(1)}/${planA}`,
      `${rep?.status}/${rep?.source_reference}/${rep?.starts_on}/${(eff2.scheduled ?? []).length}/${original?.starts_on}/${eff2.effective_plan?.version_id}`);
  }

  // ------------------------------------------------------------------ X. escenarios
  // X.1 Alergia reconocida, atleta en EN y escritorio.
  checked(await ce.client.rpc('genesis_nutrition_survey', { p_athlete: j2.profileId }), 'solicitud j2');
  {
    const a = await session(j2, 'escritorio', 'en');
    await a.page.goto(`${APP}/client/arquitecto`);
    const GOAL_LABEL_EN = 'Which goal would you like to agree on with your coach?';
    await waitForQuestion(a.page, 'goal', GOAL_LABEL_EN, { timeout: 45000 });
    await answer(a.page, 'goal', GOAL_LABEL_EN, 'Maintain');
    await answer(a.page, 'foods', 'Foods you enjoy and can obtain (comma-separated)', 'pollo, arroz, leche, yogur, aceite de oliva');
    await answer(a.page, 'allergies', 'Allergies or intolerances. Write “none” if applicable', 'lácteos');
    await answer(a.page, 'activityLevel', 'Usual activity level', 'LIGHT');
    await answer(a.page, 'trainingSessions', 'Training sessions per week', '2');
    await answer(a.page, 'meals', 'Meals per day', '3');
    const fulfilled = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'FULFILL', 90000);
    await send(a.page, { name: 'Send answers to coach' });
    const body = await (await fulfilled).json();
    await a.page.screenshot({ path: join(SHOTS, 'X1-atleta-escritorio-en.png'), fullPage: true });
    await a.close();
    const v = (await versionsOf(j2)).find((x) => x.source_reference?.startsWith('GENESIS_ENGINE:'));
    const items = v ? await itemsOf((await mealsOf(v.id)).map((m) => m.id)) : [];
    const milk = items.filter((i) => ['USDA_FDC:171265', 'USDA_FDC:170894'].includes(i.source_reference)).length;
    const rationale = (await readAs(ce, j2)).proposal.rationale;
    ok('X.1', 'alergia reconocida (EN, escritorio): leche y yogur excluidos, ningún alimento con leche en el borrador', 'READY/0/leche,yogur',
      `${body.proposal?.state}/${milk}/${(rationale.foods?.excluded ?? []).join(',')}`);
  }
  // X.2–X.5 por la API con sesiones reales.
  // X.2 Alergia no reconocida (ajuste 3). La encuesta se guarda; un menú con una aclaración inventada en el cliente se rechaza; el
  // navegador del atleta envía la ficha de revisión SIN menú; el coach registra la aclaración en la interfaz y, como j3 no tiene
  // plan, confirma la zona de forma explícita; solo entonces se prepara el menú.
  {
    checked(await j3.client.rpc('genesis_nutrition_survey', { p_athlete: j3.profileId }), 'encuesta j3');
    const pending3 = checked(await j3.client.rpc('genesis_nutrition_survey', { p_athlete: j3.profileId }), 'encuesta j3');
    const saved3 = checked(await j3.client.rpc('genesis_nutrition_survey', { p_athlete: j3.profileId, p_action: 'SAVE', p_revision: pending3.revision, p_answers: answers({ allergies: 'kiwi' }) }), 'SAVE j3');
    const catalog3 = checked(await j3.client.rpc('genesis_nutrition_food_catalog', { p_query: null }), 'catálogo j3');
    const job3 = (await readAs(j3, j3)).proposal;
    const invented = proposalPayload({ survey: saved3, profile: saved3.profile, catalog: catalog3, timeZone: TZ, clarifications: [{ term: 'kiwi', allergenTags: [], avoid: true }] }).payload;
    const forced = await j3.client.rpc('genesis_nutrition_proposal', { p_action: 'FULFILL', p_athlete: j3.profileId, p_proposal: job3.id, p_expected_revision: job3.revision, p_payload: invented });
    ok('X.2', 'guarda del servidor: un menú con una aclaración inventada en el cliente se rechaza y no crea nada', 'READY/true/0',
      `${invented.engine_status}/${/GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED/.test(forced.error?.message ?? '')}/${(await versionsOf(j3)).length}`);
    const gen3 = await createNutritionProposalService(j3.client).generate({ athleteId: j3.profileId, survey: saved3, catalog: catalog3, foodGroups: legacyFoodPreferences(saved3?.legacyPreferences), deviceTimeZone: TZ });
    const read2 = await readAs(ce, j3);
    const r2 = read2.proposal.rationale;
    ok('X.2b', 'alergia no reconocida: ficha REVIEW_REQUIRED sin menú (no equivale a «ninguna»), término pendiente y aviso', 'REVIEW_REQUIRED/0/kiwi/1/true/true',
      `${gen3.data?.proposal?.state}/${(await versionsOf(j3)).length}/${(read2.pendingAllergies ?? []).join(',')}/${r2.restrictions?.unrecognizedAllergyCount}/${r2.warnings.some((w) => /no reconoce/.test(w))}/${(r2.missing ?? []).includes('allergyClarification')}`);
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${j3.profileId}?tab=nutrition`);
    const form = c.page.getByTestId('allergy-clarification');
    await form.waitFor({ timeout: 45000 });
    // Ninguna vía prepara menú mientras falta la aclaración: ni la tarea (Preparar/Reintentar) ni la precarga manual.
    const prepareWhilePending = await c.page.getByRole('button', { name: /^(Preparar propuesta|Reintentar|Crear borrador manual desde la encuesta)$/ }).count();
    await c.page.getByTestId('survey-allergy-pending').waitFor({ timeout: 30000 });
    const legacyNote = await c.page.getByTestId('survey-allergy-pending').count();
    await c.page.screenshot({ path: join(SHOTS, 'X2-coach-aclaracion-es.png'), fullPage: true });
    await form.getByLabel('Evitar los alimentos que lo mencionen').check();
    await form.getByLabel('Nota de la aclaración (obligatoria)').fill('Alergia al kiwi confirmada con el atleta: evitarlo.');
    const clarified = expectResponse(c.page, isProposalCall('CLARIFY_ALLERGIES'));
    await form.getByRole('button', { name: 'Registrar aclaración', exact: true }).click();
    const clarBody = await (await clarified).json();
    const zone = c.page.getByTestId('time-zone-confirmation');
    await zone.waitFor({ timeout: 30000 });
    const prepare = c.page.getByRole('button', { name: 'Preparar propuesta', exact: true });
    await prepare.waitFor({ timeout: 30000 });
    const disabledBefore = await prepare.isDisabled();
    await zone.getByLabel('Zona horaria (IANA)', { exact: true }).fill('America/Lima');
    await zone.getByLabel('Confirmo que es la zona horaria del atleta').check();
    const fulfilled = expectResponse(c.page, isProposalCall('FULFILL'), 90000);
    await prepare.click();
    const fBody = await (await fulfilled).json();
    await c.page.locator('[data-testid="proposal-state"][data-state="READY"]').waitFor({ timeout: 30000 });
    // Con la aclaración registrada, la precarga manual vuelve a estar disponible (aplica la aclaración).
    // EVAL: la precarga manual se llama ahora «Crear borrador manual desde la encuesta» (antes «Preparar propuesta semanal»).
    await c.page.getByRole('button', { name: 'Crear borrador manual desde la encuesta', exact: true }).waitFor({ timeout: 30000 });
    const legacyAfter = await c.page.getByRole('button', { name: 'Crear borrador manual desde la encuesta', exact: true }).count();
    await c.page.screenshot({ path: join(SHOTS, 'X2-coach-zona-confirmada-es.png'), fullPage: true });
    await c.close();
    const after = (await readAs(ce, j3)).proposal;
    const kinds = after.trace.map((t) => t.kind);
    const generated = after.trace.filter((t) => t.kind === 'GENERATED').pop();
    const clar = after.allergyClarifications?.[0];
    const v3 = (await versionsOf(j3)).find((x) => x.source_reference?.startsWith('GENESIS_ENGINE:'));
    ok('X.2c', 'el coach registra la aclaración en la interfaz (ninguna vía de preparar menú mientras falta, tampoco la precarga manual) y, sin zona del plan, confirma la zona: menú READY con la restricción, zona confirmada y aclaración trazada antes de generar',
      `0/1/1/PENDING/true/READY/America/Lima/CONFIRMED/kiwi/true/${ce.id}/1/true`,
      `${prepareWhilePending}/${legacyNote}/${legacyAfter}/${clarBody.proposal?.state}/${disabledBefore}/${fBody.proposal?.state}/${v3?.time_zone}/${generated?.timeZoneSource}/${clar?.term}/${clar?.avoid}/${clar?.by}/${after.rationale?.restrictions?.clarifiedAllergyCount}/${kinds.lastIndexOf('ALLERGY_CLARIFIED') < kinds.lastIndexOf('GENERATED')}`);
  }
  await answerByApi(j4, { avoid: 'suplementos, brócoli' });
  const r4 = (await readAs(ce, j4)).proposal.rationale;
  ok('X.3', 'rechazo de suplementos: preferencia registrada, cero sugerencias y no se confunde con alergia a la leche', 'DECLINED/0/',
    `${r4.restrictions?.supplementPreference}/${r4.supplements?.suggestions?.length}/${(r4.restrictions?.allergenTags ?? []).join(',')}`);
  const x4 = await answerByApi(j5);
  ok('X.4', 'objetivo heredado ambiguo: ficha REVIEW_REQUIRED sin cifras ni borrador', 'REVIEW_REQUIRED/0',
    `${x4.generated.data?.proposal?.state}/${(await versionsOf(j5)).length}`);
  const x5 = await answerByApi(j6);
  const j6Notes = checked(await admin.from('system_notifications').select('type').eq('resource_id', j6.profileId), 'avisos j6');
  log('  X.5 avisos existentes sobre el atleta (otros flujos): ' + j6Notes.map((n) => n.type).join(','));
  ok('X.5', 'sin coach: propuesta BLOCKED (NO_COACH) visible para el atleta, sin aviso de propuesta para nadie', 'BLOCKED/NO_COACH/0',
    `${x5.generated.data?.proposal?.state}/${x5.generated.data?.proposal?.blockReason}/${j6Notes.filter((n) => n.type === 'NUTRITION_PROPOSAL').length}`);
  // X.6 Coach Ignición: solo lectura en la interfaz y rechazo en el servidor.
  const x6 = await answerByApi(ai);
  {
    const c = await session(ci, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${ai.profileId}?tab=nutrition`);
    await c.page.getByText('Solo lectura: tu plan de coach no permite preparar ni aprobar propuestas nutricionales.').waitFor({ timeout: 45000 }).catch(() => {});
    const readOnly = await c.page.getByText('Solo lectura: tu plan de coach no permite preparar ni aprobar propuestas nutricionales.').count();
    const prepareButtons = await c.page.getByRole('button', { name: /Preparar propuesta|Reintentar/ }).count();
    await c.close();
    const forced = await ci.client.rpc('genesis_nutrition_proposal', { p_action: 'PREPARE', p_athlete: ai.profileId });
    ok('X.6', 'coach Ignición: propuesta BLOCKED (COACH_READ_ONLY), ninguna acción en su interfaz y el servidor rechaza preparar', 'BLOCKED/COACH_READ_ONLY/0/true',
      `${x6.generated.data?.proposal?.state}/${x6.generated.data?.proposal?.blockReason}/${prepareButtons}/${/GENESIS_PROPOSAL_FORBIDDEN/.test(forced.error?.message ?? '')}`);
    log(`  X.6 texto de solo lectura visible: ${readOnly}`);
  }
  const foreign = await cl.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: j1.profileId });
  ok('X.7', 'coach ajeno: no puede leer ni actuar sobre la propuesta de otro atleta', 'true', String(/GENESIS_PROPOSAL_FORBIDDEN/.test(foreign.error?.message ?? '')));
  // X.8 Reintento y dos solicitudes simultáneas (atleta y coach) sobre la misma propuesta pendiente.
  {
    const pending = checked(await j8.client.rpc('genesis_nutrition_survey', { p_athlete: j8.profileId }), 'encuesta j8');
    const saved = checked(await j8.client.rpc('genesis_nutrition_survey', { p_athlete: j8.profileId, p_action: 'SAVE', p_revision: pending.revision, p_answers: answers({ meals: '3' }) }), 'SAVE j8');
    const catalog = checked(await j8.client.rpc('genesis_nutrition_food_catalog', { p_query: null }), 'catálogo j8');
    const job = (await readAs(j8, j8)).proposal;
    const { payload } = proposalPayload({ survey: saved, profile: saved.profile, catalog, timeZone: TZ });
    // j8 no tiene plan: la zona se envía confirmada (el coach no puede usar la suya en silencio; ajuste 4).
    const call = (who) => who.client.rpc('genesis_nutrition_proposal', { p_action: 'FULFILL', p_athlete: j8.profileId, p_proposal: job.id, p_expected_revision: job.revision, p_payload: { ...payload, time_zone_confirmed: true } });
    const [r1, rc] = await Promise.all([call(j8), call(ce)]);
    const retry = await call(j8);
    const created = [r1.data?.created, rc.data?.created].filter(Boolean).length;
    ok('X.8', 'dos FULFILL simultáneos (atleta y coach) y un reintento: una sola versión creada, el resto recibe la existente', '1/false/1',
      `${created}/${retry.data?.created}/${(await versionsOf(j8)).length}`);
  }
  // X.9 Coach Élite en inglés y móvil: la tarea y su explicación se muestran traducidas.
  await answerByApi(al);
  {
    const c = await session(cl, 'movil', 'en');
    await c.page.goto(`${APP}/coach/client/${al.profileId}?tab=nutrition`);
    await c.page.getByText('El Arquitecto automatic proposal').waitFor({ timeout: 45000 });
    const state = await c.page.getByTestId('proposal-state').getAttribute('data-state');
    await c.page.getByTestId('proposal-rationale').locator('summary').click();
    const text = await c.page.getByTestId('proposal-rationale').innerText();
    await c.page.screenshot({ path: join(SHOTS, 'X9-coach-elite-movil-en.png'), fullPage: true });
    await c.close();
    ok('X.9', 'coach Élite (EN, móvil): tarea y «How it was calculated» en inglés', 'READY/true', `${state}/${/How it was calculated/.test(text) && /Supplements: no automatic suggestions/.test(text)}`);
  }
  // X.10 Disciplina con un plan semanal de 7 días: el atleta registra las comidas de hoy.
  {
    const pending = checked(await j9.client.rpc('genesis_nutrition_survey', { p_athlete: j9.profileId }), 'encuesta j9');
    const saved = checked(await j9.client.rpc('genesis_nutrition_survey', { p_athlete: j9.profileId, p_action: 'SAVE', p_revision: pending.revision, p_answers: answers({ meals: '3' }) }), 'SAVE j9');
    const catalog = checked(await j9.client.rpc('genesis_nutrition_food_catalog', { p_query: null }), 'catálogo j9');
    const job = (await readAs(j9, j9)).proposal;
    // Con «ahora» = ayer, la propuesta empieza hoy (mañana respecto a ayer): así puede quedar vigente hoy.
    const { payload } = proposalPayload({ survey: saved, profile: saved.profile, catalog, timeZone: TZ, now: new Date(Date.now() - 86400000) });
    checked(await j9.client.rpc('genesis_nutrition_proposal', { p_action: 'FULFILL', p_athlete: j9.profileId, p_proposal: job.id, p_expected_revision: job.revision, p_payload: payload }), 'FULFILL j9');
    const v = (await versionsOf(j9)).find((y) => y.source_reference?.startsWith('GENESIS_ENGINE:'));
    checked(await ce.client.rpc('genesis_submit_nutrition_draft', { p_program_id: j9.programId, p_version_id: v.id, p_expected_revision: v.draft_revision }), 'enviar j9');
    checked(await ce.client.rpc('genesis_review_nutrition_version', { p_program_id: j9.programId, p_version_id: v.id, p_expected_revision: v.draft_revision, p_decision: 'APPROVED', p_note: 'Semana vigente' }), 'aprobar j9');
    checked(await ce.client.rpc('genesis_select_nutrition_version', { p_program_id: j9.programId, p_version_id: v.id, p_expected_selection_revision: 0 }), 'seleccionar j9');
    const eff = checked(await j9.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: j9.programId, p_day_type: 'EVERY_DAY' }), 'vigencia j9');
    const todayMeals = eff.effective_plan?.meals ?? [];
    const checkin = await j9.client.rpc('save_daily_discipline_checkin', { p_payload: {
      time_zone: TZ, metrics: { water: '2', sleep: '7', steps: '8000' }, training: { completed: 'YES' }, plan_version_id: v.id, resolved_day_type: 'EVERY_DAY',
      meals: todayMeals.map((m) => ({ meal_num: m.meal_number, status: 'YES', meal_id: m.id, plan_version_id: v.id })) } });
    if (!/GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED/.test(checkin.error?.message ?? '')) {
      ok('X.10', 'Disciplina registra hoy un plan semanal de 7 días (3 comidas del día resuelto)', `EFFECTIVE/${localDate(0)}/3/null/${v.id}`,
        `${eff.state}/${v.starts_on}/${todayMeals.length}/${checkin.error ? checkin.error.message : 'null'}/${checkin.data?.[0]?.saved_payload?.plan_version_id}`);
    } else {
      // F3.1: el camino antiguo está retirado (respuesta comprobada arriba); la misma garantía se comprueba por la vía vigente,
      // public.genesis_discipline, que exige un atleta Élite: el fixture lo pasa a ese plan.
      checked(await admin.from('athletes_profile').update({ b2c_plan: 'ELITE' }).eq('id', j9.profileId).select('id').single(), 'plan Élite j9');
      const read = checked(await j9.client.rpc('genesis_discipline', { p_action: 'READ', p_athlete: null, p_local_date: null, p_payload: { device_time_zone: TZ } }), 'READ j9');
      const planned = read.context?.nutrition?.meals ?? [];
      const errors = [];
      for (const m of planned) {
        const r = await j9.client.rpc('genesis_discipline', { p_action: 'DECLARE_MEAL', p_athlete: null, p_local_date: read.local_date,
          p_payload: { request_id: crypto.randomUUID(), expected_revision: 0, plan_version_id: read.context.nutrition.version_id, meal_id: m.meal_id, status: 'REALIZADO' } });
        if (r.error) errors.push(r.error.message);
      }
      const record = (await admin.from('daily_logs').select('habits_data').eq('user_id', j9.id).eq('log_date', read.local_date).maybeSingle()).data?.habits_data;
      ok('X.10', 'Disciplina (F3; camino antiguo retirado) registra hoy un plan semanal de 7 días (3 comidas del día resuelto)', `EFFECTIVE/${localDate(0)}/3/3/null/${v.id}`,
        `${eff.state}/${v.starts_on}/${todayMeals.length}/${planned.length}/${errors.length ? errors.join(';') : 'null'}/${[...new Set((record?.meals ?? []).map((m) => m.plan_version_id))].join(',')}`);
    }
  }

  // X.11 Reevaluación nutricional aprobada por el coach en la interfaz: mismo evento normalizado (nueva revisión de la encuesta)
  // y su navegador prepara la propuesta de esa revisión en el mismo paso; la anterior queda reemplazada.
  {
    const before = (await readAs(ce, j3)).proposal;
    const req = checked(await ce.client.rpc('genesis_protocol_reevaluation', { p_athlete: j3.profileId, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Actualizar la base nutricional.' }), 'REQUEST j3');
    checked(await j3.client.rpc('genesis_protocol_reevaluation', { p_athlete: j3.profileId, p_action: 'SUBMIT', p_request: req.request.id, p_revision: req.request.revision,
      p_answers: { nutrition: answers({ meals: '3', activityLevel: 'HIGH' }) } }), 'SUBMIT j3');
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${j3.profileId}`);
    const panel = c.page.getByTestId('protocol-reevaluation-panel');
    await panel.waitFor({ timeout: 45000 });
    if (!(await panel.evaluate((el) => el.open))) await panel.locator('summary').first().click();
    await panel.getByLabel('Indicaciones de la revisión').fill('Aprobada: nueva base nutricional.');
    const fulfilled = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'FULFILL', 90000);
    // EVAL: el botón se llama «Aprobar evaluación» (misma acción APPROVE).
    await panel.getByRole('button', { name: 'Aprobar evaluación', exact: true }).click();
    const body = await (await fulfilled).json();
    await c.close();
    const after = (await readAs(ce, j3)).proposal;
    ok('X.11', 'reevaluación aprobada en la interfaz: nueva revisión, su propuesta queda lista sin pasos extra y la anterior se reemplaza',
      `${before.surveyRevision + 1}/READY/true`, `${after.surveyRevision}/${after.state}/${body.created === true && after.id !== before.id}`);
  }

  // X.12 Interrupción (ajuste 1): el atleta guarda la encuesta y la app se cierra antes de completar FULFILL (la petición se corta).
  checked(await ce.client.rpc('genesis_nutrition_survey', { p_athlete: j10.profileId }), 'solicitud j10');
  {
    const a = await session(j10, 'movil');
    await a.page.route('**/rest/v1/rpc/genesis_nutrition_proposal', (route) => (route.request().postDataJSON()?.p_action === 'FULFILL' ? route.abort('internetdisconnected') : route.fallback()));
    await a.page.goto(`${APP}/client/arquitecto`);
    const GOAL_LABEL = '¿Qué objetivo quieres acordar con tu entrenador?';
    await waitForQuestion(a.page, 'goal', GOAL_LABEL, { timeout: 45000 });
    await answer(a.page, 'goal', GOAL_LABEL, 'Mantener');
    await answer(a.page, 'foods', 'Alimentos que disfrutas y puedes conseguir (separados por comas)', answers().foods);
    await answer(a.page, 'allergies', 'Alergias o intolerancias. Escribe “ninguna” si corresponde', 'Ninguna');
    await answer(a.page, 'activityLevel', 'Nivel de actividad habitual', 'MODERATE');
    await answer(a.page, 'trainingSessions', 'Sesiones de entrenamiento por semana', '4');
    await answer(a.page, 'meals', 'Comidas al día', '4');
    const saved = expectResponse(a.page, isSurveyCall('SAVE'));
    const cut = a.page.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.postDataJSON()?.p_action === 'FULFILL', timeout: 90000 });
    await send(a.page, { name: 'Enviar respuestas al entrenador' });
    const saveStatus = (await saved).status();
    await cut;
    await a.page.getByText('Respuestas enviadas al entrenador. La propuesta automática no se pudo preparar ahora; tu entrenador puede prepararla desde tu ficha.').waitFor({ timeout: 30000 });
    await a.close();
    const s10 = await surveyOf(j10);
    const p10 = (await readAs(ce, j10)).proposal;
    ok('X.12', 'interrupción tras guardar: la respuesta queda guardada (200), la propuesta de esa revisión PENDING y sin borrador',
      `200/${answers().foods}/${s10.revision}/PENDING/0`, `${saveStatus}/${s10.answers.foods}/${p10?.surveyRevision}/${p10?.state}/${(await versionsOf(j10)).length}`);
    // Volver a abrir la app (portal del atleta): la recupera sola, una vez.
    const fulfills = [];
    const b = await session(j10, 'movil', 'es', { before: (page) => page.on('response', (r) => { if (isProposalCall('FULFILL')(r)) fulfills.push(r); }) });
    const recovered = await waitForState(ce, j10, ['READY', 'REVIEW_REQUIRED']);
    const bodies = await Promise.all(fulfills.map((r) => r.json().catch(() => null)));
    await b.page.goto(`${APP}/client/arquitecto`);
    const own = b.page.getByTestId('own-proposal');
    await own.waitFor({ timeout: 45000 });
    const ownState = await own.getAttribute('data-state');
    await b.page.screenshot({ path: join(SHOTS, 'X12-recuperada-movil-es.png'), fullPage: true });
    await b.page.goto(`${APP}/client`);
    await b.page.waitForLoadState('networkidle').catch(() => {});
    await sleep(3000);
    await b.close();
    const s10b = await surveyOf(j10);
    ok('X.12b', 'al volver a abrir la app se recupera sola: un único FULFILL creado, READY, una versión y la respuesta intacta; abrirla otra vez no repite nada',
      `READY/1/true/READY/1/${s10.revision}/true`,
      `${recovered?.state}/${fulfills.length}/${bodies[0]?.created}/${ownState}/${(await versionsOf(j10)).length}/${s10b.revision}/${JSON.stringify(s10b.answers) === JSON.stringify(s10.answers)}`);
  }

  // X.13 Cambio de objetivo (ajuste 2) aprobado por el coach en la interfaz: la nueva revisión reutiliza la última actividad
  // declarada, con su revisión y fecha; el coach lo ve pendiente de confirmar y el atleta la confirma en su interfaz.
  {
    await answerByApi(j11, { activityLevel: 'HIGH', trainingSessions: '5' });
    const prior = await surveyOf(j11);
    await goalChange(ce, j11, { approve: false });
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${j11.profileId}`);
    const cp = c.page.getByTestId('goal-change-panel');
    await cp.waitFor({ timeout: 45000 });
    await cp.getByLabel('Indicaciones de la revisión').fill('Aprobado: nuevo objetivo de pérdida de grasa.');
    const fulfilled = expectResponse(c.page, isProposalCall('FULFILL'), 90000);
    await cp.getByRole('button', { name: 'Aprobar objetivo', exact: true }).click();
    const body = await (await fulfilled).json();
    await c.page.goto(`${APP}/coach/client/${j11.profileId}?tab=nutrition`);
    const box = c.page.getByTestId('activity-inherited');
    await box.waitFor({ timeout: 45000 });
    const coachText = await box.innerText();
    await c.page.screenshot({ path: join(SHOTS, 'X13-coach-actividad-heredada-es.png'), fullPage: true });
    await c.close();
    const latest = await surveyOf(j11);
    const job = (await readAs(ce, j11)).proposal;
    const input = job.rationale?.inputs?.activityLevel;
    ok('X.13', 'cambio de objetivo aprobado en la interfaz: nueva revisión con la última actividad declarada (HIGH, 5), su revisión y fecha de origen; propuesta lista y el coach la ve pendiente de confirmar',
      `${prior.revision + 1}/HIGH/5/${prior.revision}/true/READY/SURVEY_INHERITED/${prior.revision}/true`,
      `${latest.revision}/${latest.answers.activityLevel}/${latest.answers.trainingSessions}/${latest.answers.activitySource?.revision}/${sameInstant(latest.answers.activitySource?.answeredAt, prior.answeredAt)}/${body.proposal?.state}/${input?.provenance}/${input?.revision}/${coachText.includes(`revisión ${prior.revision}`) && /Pendiente de confirmar/.test(coachText)}`);
    const a = await session(j11, 'movil');
    await a.page.goto(`${APP}/client/arquitecto`);
    const own = a.page.getByTestId('own-activity-inherited');
    await own.waitFor({ timeout: 45000 });
    const confirmed = expectResponse(a.page, isProposalCall('CONFIRM_ACTIVITY'));
    await own.getByRole('button', { name: 'Sí, confirmar', exact: true }).click();
    const confirmStatus = (await confirmed).status();
    await a.page.getByTestId('own-activity-confirmed').waitFor({ timeout: 30000 });
    await a.page.screenshot({ path: join(SHOTS, 'X13-atleta-confirma-movil-es.png'), fullPage: true });
    await a.close();
    const conf = (await readAs(ce, j11)).proposal.activityConfirmation;
    ok('X.13b', 'el atleta confirma la actividad heredada en su interfaz: queda registrada (rol, fecha y revisión de origen) sin nueva revisión',
      `200/OWNER/${prior.revision}/true/${latest.revision}`, `${confirmStatus}/${conf?.role}/${conf?.sourceRevision}/${Boolean(conf?.at)}/${(await surveyOf(j11)).revision}`);
  }

  // X.14 Cambio de objetivo con actividad heredada que el atleta CAMBIA en su interfaz (formulario corto, sin repetir la encuesta).
  {
    await answerByApi(j12, { activityLevel: 'HIGH', trainingSessions: '5' });
    await goalChange(ce, j12);
    const gen = await generateAfterRevision(ce.client, j12.profileId); // lo que hace el navegador del coach al aprobar
    const before = (await readAs(ce, j12)).proposal;
    const s0 = await surveyOf(j12);
    const a = await session(j12, 'escritorio');
    await a.page.goto(`${APP}/client/arquitecto`);
    const own = a.page.getByTestId('own-activity-inherited');
    await own.waitFor({ timeout: 45000 });
    await own.getByRole('button', { name: 'Cambiar', exact: true }).click();
    const form = a.page.getByTestId('activity-form');
    await answer(form, 'activityLevel', 'Nivel de actividad habitual', 'LIGHT');
    await answer(form, 'trainingSessions', 'Sesiones de entrenamiento por semana', '2');
    const updated = expectResponse(a.page, isSurveyCall('UPDATE_ACTIVITY'));
    const fulfilled = expectResponse(a.page, isProposalCall('FULFILL'), 90000);
    await send(form, { name: 'Guardar mi actividad' });
    const updateStatus = (await updated).status();
    const fBody = await (await fulfilled).json();
    await a.page.screenshot({ path: join(SHOTS, 'X14-atleta-cambia-actividad-es.png'), fullPage: true });
    await a.close();
    const s1 = await surveyOf(j12);
    const old = checked(await ce.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: j12.profileId, p_proposal: before.id }), 'READ anterior j12').proposal;
    ok('X.14', 'el atleta cambia solo su actividad: nueva revisión (LIGHT, 2) sin procedencia heredada, resto de respuestas intacto, propuesta nueva lista y la anterior reemplazada',
      `READY/200/${s0.revision + 1}/LIGHT/2/false/true/READY/SUPERSEDED`,
      `${gen?.state}/${updateStatus}/${s1.revision}/${s1.answers.activityLevel}/${s1.answers.trainingSessions}/${'activitySource' in s1.answers}/${s1.answers.foods === s0.answers.foods && s1.answers.goal === s0.answers.goal && s1.answers.allergies === s0.answers.allergies && s1.answers.meals === s0.answers.meals}/${fBody.proposal?.state}/${old?.state}`);
  }

  // X.15 Cambio de objetivo SIN actividad declarada antes (nunca respondió la encuesta): no se inventa. Sin plan, el navegador del
  // coach no prepara nada y su ficha exige confirmar la zona; el atleta, al abrir la app, deja la ficha que pide solo ese dato y lo
  // aporta en su interfaz.
  {
    await goalChange(ce, j13);
    const gen = await generateAfterRevision(ce.client, j13.profileId);
    const p0 = (await readAs(ce, j13)).proposal;
    const s0 = await surveyOf(j13);
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${j13.profileId}?tab=nutrition`);
    const zone = c.page.getByTestId('time-zone-confirmation');
    await zone.waitFor({ timeout: 45000 });
    const prepareDisabled = await c.page.getByRole('button', { name: 'Preparar propuesta', exact: true }).isDisabled();
    await c.page.screenshot({ path: join(SHOTS, 'X15-coach-zona-requerida-es.png'), fullPage: true });
    await c.close();
    ok('X.15', 'sin actividad previa no se inventa; sin zona del plan el coach no prepara en silencio: su ficha exige confirmar la zona',
      'null/PENDING/false/false/true', `${gen}/${p0?.state}/${'activityLevel' in s0.answers}/${'activitySource' in s0.answers}/${prepareDisabled}`);
    const a = await session(j13, 'movil');
    const sheet = await waitForState(ce, j13, ['REVIEW_REQUIRED', 'READY']);
    await a.page.goto(`${APP}/client/arquitecto`);
    // EVAL.5: el formulario universal de datos que faltan pide SOLO lo que la respuesta vigente no tiene (aquí, la actividad).
    const missing = a.page.getByTestId('own-survey-missing');
    await missing.waitFor({ timeout: 45000 });
    const form = missing.getByTestId('missing-form');
    const askedFields = await form.getAttribute('data-fields');
    const askedInputs = await questionCount(form);
    await answer(form, 'activityLevel', 'Nivel de actividad habitual', 'MODERATE');
    await answer(form, 'trainingSessions', 'Sesiones de entrenamiento por semana', '3');
    const updated = expectResponse(a.page, isSurveyCall('COMPLETE_MISSING'));
    const fulfilled = expectResponse(a.page, isProposalCall('FULFILL'), 90000);
    await send(form, { name: 'Guardar los datos que faltan' });
    const updatedResponse = await updated;
    const updateStatus = updatedResponse.status();
    const sentKeys = Object.keys(updatedResponse.request().postDataJSON()?.p_answers ?? {}).sort().join(',');
    const fBody = await (await fulfilled).json();
    await a.page.screenshot({ path: join(SHOTS, 'X15-atleta-aporta-actividad-movil-es.png'), fullPage: true });
    await a.close();
    const s1 = await surveyOf(j13);
    const p1 = (await readAs(ce, j13)).proposal;
    const restKept = ['goal', 'foods', 'allergies', 'avoid', 'schedule', 'meals'].every((key) => s1.answers[key] === s0.answers[key]);
    ok('X.15b', 'al abrir la app la ficha pide solo la actividad; el atleta aporta solo esos datos en su interfaz: nueva revisión (origen «datos que faltaban», cuestionario vigente) con el resto intacto y propuesta lista con la zona de su dispositivo',
      `REVIEW_REQUIRED/activityLevel/activityLevel,trainingSessions/2/activityLevel,trainingSessions/200/${s0.revision + 1}/MODERATE/3/MISSING_UPDATE:${s0.revision}/2/true/READY/ATHLETE_DEVICE`,
      `${sheet?.state}/${(sheet?.rationale?.missing ?? []).join(',')}/${askedFields}/${askedInputs}/${sentKeys}/${updateStatus}/${s1.revision}/${s1.answers.activityLevel}/${s1.answers.trainingSessions}/${s1.answers.origin?.kind}:${s1.answers.origin?.fromRevision}/${s1.answers.questionnaireVersion}/${restKept}/${fBody.proposal?.state}/${p1.trace.filter((t) => t.kind === 'GENERATED').pop()?.timeZoneSource}`);
  }

  // ------------------------------------------------------------------ G. elegibilidad: 7 perfiles × 4 apps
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
          const at = new URL(s.page.url()).pathname;
          const denied = denials.some((d) => text.includes(d)) || at !== path;
          const allowed = expected[key].includes(appKey);
          if (allowed === denied || (allowed && text.trim().length < 40)) { mismatches += 1; notesG.push(`${key}${appKey}:${denied ? 'bloqueada' : 'abierta'}@${at}`); }
        }
        await s.close();
      }
      ok(`G.${vp}`, `7 perfiles × 4 apps (${vp}): acceso solo donde corresponde y bloqueo esperado en el resto`, '0', String(mismatches), mismatches === 0);
      if (notesG.length) log('  discrepancias:', notesG.join(' '));
    }
  }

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
    ok('Z', 'limpieza: 0 cuentas, perfiles, avisos, programas, planes, diarios y audit_logs QA',
      '0/0/0/0/0/0/0/0', `${report.authUsers}/${report.usersMaster}/${report.profiles}/${report.notifications}/${report.programs}/${report.plans}/${report.dailyLogs}/${report.auditLogs}`);
  } catch (error) {
    ok('Z', 'limpieza', 'ok', `falló: ${error.message}`, false);
  }
  const pass = results.filter((r) => r.pass).length;
  const fail = results.length - pass;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f2-hosted-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: SERVED ? APP : 'vite preview local', target: REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F2 E2E ALOJADA ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

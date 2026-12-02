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
// Cuentas qa-f2-*-<corrida>@example.com; limpieza en `finally` y comprobación de residuos.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { createNutritionProposalService, proposalPayload } from '../../src/services/nutritionProposalService.js';
import { legacyFoodPreferences } from '../../src/utils/legacyFoodPreferences.js';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const PORT = 5198;
const APP = `http://127.0.0.1:${PORT}`;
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
async function session(who, vpName = 'escritorio', locale = 'es') {
  const context = await browser.newContext({ ...VIEWPORTS[vpName], locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.hostname === `${REF}.supabase.co`) return route.continue();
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
  const generated = await service.generate({ athleteId: a.profileId, survey: saved, catalog, foodGroups: legacyFoodPreferences(saved?.legacyPreferences), timeZone: TZ });
  return { saved, generated, catalog };
}
// El esquema private no se expone por PostgREST: las comprobaciones de servidor usan la RPC de lectura con la sesión adecuada.
const readAs = async (who, a, versionId = null) => checked(await who.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: a.profileId, p_payload: versionId ? { version_id: versionId } : null }), 'READ');
const versionsOf = async (a) => {
  const plan = (await admin.from('athlete_nutrition_plans').select('id').eq('athlete_id', a.profileId).maybeSingle()).data;
  if (!plan) return [];
  return checked(await admin.from('athlete_nutrition_plan_versions').select('id,version_number,status,origin,source_reference,authored_by,starts_on,ends_on,draft_revision,title').eq('plan_id', plan.id).order('version_number'), 'versiones');
};
const mealsOf = async (versionId) => checked(await admin.from('athlete_nutrition_meals').select('id,week_day,day_type,meal_number,title').eq('version_id', versionId), 'comidas');
const itemsOf = async (mealIds) => checked(await admin.from('athlete_nutrition_meal_items').select('meal_id,position,food_name,quantity,source_reference').in('meal_id', mealIds), 'alimentos');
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
  const bundle = build();
  ok('K0', 'paquete de F2: apunta a revisión, sin el ref de producción, sin compuertas en el entorno ni archivos .env',
    'true/false/0/0', `${bundle.hasReview}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);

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
  ok('S0', 'datos QA: Super Admin, 3 coaches (Ignición, Evolución, Élite) y 11 atletas', '4/11', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  // Plan vigente de j1 desde ayer (versión clásica aprobada y seleccionada por el coach con sus RPC reales).
  const classicPayload = { title: 'Plan actual F2', time_zone: TZ, starts_on: localDate(-1), target_calories_kcal: 2300, target_protein_g: 140, target_carbs_g: 270, target_fat_g: 70,
    meals: [1, 2, 3].map((n) => ({ week_day: 0, day_type: 'EVERY_DAY', meal_number: n, title: `Comida ${n}`, items: [{ position: 1, food_name: 'Avena', quantity: 60, quantity_unit: 'G' }] })) };
  const savedA = checked(await ce.client.rpc('genesis_save_nutrition_draft', { p_program_id: j1.programId, p_version_id: null, p_expected_revision: null, p_payload: classicPayload }), 'borrador clásico');
  checked(await ce.client.rpc('genesis_submit_nutrition_draft', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_revision: savedA.draft_revision }), 'enviar clásico');
  checked(await ce.client.rpc('genesis_review_nutrition_version', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_revision: savedA.draft_revision, p_decision: 'APPROVED', p_note: 'Plan base' }), 'aprobar clásico');
  checked(await ce.client.rpc('genesis_select_nutrition_version', { p_program_id: j1.programId, p_version_id: savedA.version_id, p_expected_selection_revision: 0 }), 'seleccionar clásico');
  const planA = savedA.version_id;

  server = await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // ------------------------------------------------------------------ J. recorrido principal
  // J.1 El atleta responde en la interfaz (móvil, ES) sin ningún coach conectado.
  checked(await ce.client.rpc('genesis_nutrition_survey', { p_athlete: j1.profileId }), 'crear solicitud de encuesta');
  {
    const a = await session(j1, 'movil');
    await a.page.goto(`${APP}/client/arquitecto`);
    const goalField = a.page.getByLabel('¿Qué objetivo quieres acordar con tu entrenador?');
    await goalField.waitFor({ timeout: 45000 });
    await goalField.fill('Ganar músculo');
    await a.page.getByLabel('Alimentos que disfrutas y puedes conseguir (separados por comas)').fill(answers().foods);
    await a.page.getByLabel('Alergias o intolerancias. Escribe “ninguna” si corresponde').fill('Ninguna');
    await a.page.getByLabel('Nivel de actividad habitual').selectOption('MODERATE');
    await a.page.getByLabel('Sesiones de entrenamiento por semana').fill('4');
    await a.page.getByLabel('Comidas al día').selectOption('4');
    const saved = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_survey') && r.request().postDataJSON()?.p_action === 'SAVE');
    const fulfilled = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'FULFILL', 90000);
    await a.page.getByRole('button', { name: 'Enviar respuestas al entrenador', exact: true }).click();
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
    const goal = a.page.getByLabel('Which goal would you like to agree on with your coach?');
    await goal.waitFor({ timeout: 45000 });
    await goal.fill('Maintain');
    await a.page.getByLabel('Foods you enjoy and can obtain (comma-separated)').fill('pollo, arroz, leche, yogur, aceite de oliva');
    await a.page.getByLabel('Allergies or intolerances. Write “none” if applicable').fill('lácteos');
    await a.page.getByLabel('Usual activity level').selectOption('LIGHT');
    await a.page.getByLabel('Training sessions per week').fill('2');
    await a.page.getByLabel('Meals per day').selectOption('3');
    const fulfilled = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_proposal') && r.request().postDataJSON()?.p_action === 'FULFILL', 90000);
    await a.page.getByRole('button', { name: 'Send answers to coach', exact: true }).click();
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
  const x2 = await answerByApi(j3, { allergies: 'kiwi' });
  const r2 = (await readAs(ce, j3)).proposal.rationale;
  ok('X.2', 'alergia no reconocida: no equivale a «ninguna»; se marca y se avisa', 'READY/1/true',
    `${x2.generated.data?.proposal?.state}/${r2.restrictions?.unrecognizedAllergyCount}/${r2.warnings.some((w) => /no reconoce/.test(w))}`);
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
    const call = (who) => who.client.rpc('genesis_nutrition_proposal', { p_action: 'FULFILL', p_athlete: j8.profileId, p_proposal: job.id, p_expected_revision: job.revision, p_payload: payload });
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
    ok('X.10', 'Disciplina registra hoy un plan semanal de 7 días (3 comidas del día resuelto)', `EFFECTIVE/${localDate(0)}/3/null/${v.id}`,
      `${eff.state}/${v.starts_on}/${todayMeals.length}/${checkin.error ? checkin.error.message : 'null'}/${checkin.data?.[0]?.saved_payload?.plan_version_id}`);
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
    await panel.getByRole('button', { name: 'Aprobar reevaluación', exact: true }).click();
    const body = await (await fulfilled).json();
    await c.close();
    const after = (await readAs(ce, j3)).proposal;
    ok('X.11', 'reevaluación aprobada en la interfaz: nueva revisión, su propuesta queda lista sin pasos extra y la anterior se reemplaza',
      `${before.surveyRevision + 1}/READY/true`, `${after.surveyRevision}/${after.state}/${body.created === true && after.id !== before.id}`);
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
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), target: REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F2 E2E ALOJADA ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

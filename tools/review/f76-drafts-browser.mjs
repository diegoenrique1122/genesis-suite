// F7.6 · Borradores automáticos en REVISIÓN (genesis-f5-review, tmavvpogmyhecocmhrtz) con el navegador. Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/f76-drafts-browser.mjs
// Requisitos (node scripts/lab/f76-staging-install.mjs status): F7.6 aplicada y registrada, función genesis-program-drafts
// desplegada, secretos de Vault y procesamiento ACTIVADO. El paquete se compila de esta copia y se sirve con vite preview.
// Cuentas qa-f76-<etiqueta>-<corrida>@example.com; al final se borran con todo lo suyo (cascada) y se comprueba que no queda
// nada de F7.6 de la corrida. Nadie llama a la función desde aquí: los borradores los prepara el disparo programado.
// Recorridos:
//   R1 (ES, escritorio, coach Élite): el coach activa el programa (ambos servicios); el atleta responde El Arquitecto en la
//      interfaz y cierra el navegador (su página no calcula ni envía FULFILL); el coach aprueba sus respuestas de
//      entrenamiento (reevaluación). En «Hoy»: una tarjeta con «Revisar nutrición» y «Revisar entrenamiento»; cada botón abre
//      su borrador exacto con el detalle; aprobar = 3 clics por plan; entrenamiento editado y guardado antes de aprobar; la
//      tarjeta desaparece; el atleta ve su rutina aprobada y su plan de nutrición. «Pedir aclaración» abre el chat con un
//      borrador editable y no envía nada.
//   R2 (EN, móvil, coach Evolución): encuesta antes del programa; respuestas de entrenamiento con una limitación →
//      «Requiere revisión»; textos en inglés; aprobación en el móvil; el atleta (EN, móvil) ve su rutina.
//   R3 (coach Élite que baja a Ignición): borradores listos → el coach baja de plan → solo lectura (sin Editar ni Aprobar).
//   R4 (solo entrenamiento, sin respuestas): «Faltan datos» con los cuatro campos; «Pedir los datos que faltan» abre la
//      evaluación de entrenamiento (sin enviarla).
//   R5 coach ajeno: la ficha no muestra los borradores y la RPC responde FORBIDDEN.
//   Contraste (tema oscuro y claro) de la tarjeta y de los paneles; tiempo de «Hoy» hasta la tarjeta.
// Salida: .lab/f76/review/browser-<corrida>/ (capturas e informe; fuera de Git). Sin correos, UUID, claves ni contraseñas.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { answer, send } from './questionnaire-ui.mjs';
import { measureSurface } from './a11y-audit.mjs';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';
import { REFS, assertLinked, cliQuery } from '../release/release-common.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const PORT = 5316;
const APP = `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f76${randomBytes(3).toString('hex')}`;
const TZ = 'America/Bogota';
const WAIT_MS = Number(process.env.F76_BROWSER_WAIT_MS ?? 240000);
const OUT = resolve(REPO, '.lab/f76/review', `browser-${RUN}`);
mkdirSync(OUT, { recursive: true });
assertLinked(REFS.review);

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan las claves de revisión (usa with-review-keys.mjs)');
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) if (secret) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message ?? result.error.code}`); return result.data; };
const en = (es) => EN_INTERFACE[es] ?? es;
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass: Boolean(pass) });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));

const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const head = git('rev-parse', 'HEAD');
const srcDirty = git('status', '--porcelain', '--', 'src').length > 0;

// ---------------------------------------------------------------------------------------------- paquete y servidor
function childEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  return env;
}
function build() {
  const outDir = resolve(REPO, '.lab/review-dist', `f76-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env: childEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  // Patrones de tools/review/public-secret-scan.mjs: una clave secreta real o un JWT de service_role. El texto «sb_secret_»
  // a secas aparece en supabase-js (comprobación del formato de la clave) y no es ninguna clave.
  const secretLike = /sb_secret_[A-Za-z0-9_-]{10,}/.test(js) || /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS/.test(js);
  return { outDir, hasReview: js.includes(REF), hasForbidden: js.includes(FORBIDDEN_REF), secretLike };
}
async function preview(outDir) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env: childEnv(), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) return child; } catch { /* arrancando */ } await sleep(300); }
  child.kill();
  throw new Error('vite preview no respondió');
}

// ------------------------------------------------------------------------------------------------------ cuentas QA
const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-f76-${label}-${RUN}@example.com`;
  const fullName = `QA F76 ${label} ${RUN}`;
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
async function coach(plan, label, opts = {}) {
  const c = await actor('COACH', label, opts);
  checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan, theme_id: 'dark' }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return { ...c, plan };
}
// Atleta ya dado de alta con su coach (como tras el alta de F7.5), sin rutina ni programa.
async function athlete(c, plan, label, { goal = 'MUSCLE_GAIN', locale = 'es' } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 178, gender: 'Masculino', goal,
    is_onboarded: true, legal_accepted: true, routine_status: 'NEW', training_plan: null,
  }).eq('id', a.profileId).select('id').single(), `alta ${label}`);
  return a;
}
const activate = async (c, a, tier, focus) => checked(await c.client.rpc('genesis_coach_activate_athlete_program', {
  p_athlete_id: a.profileId, p_package_tier: tier, p_service_focus: focus, p_duration_value: 8, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString(),
}), `activar programa ${a.label}`);
const SURVEY = { goal: 'Ganar músculo', foods: 'pollo, arroz, avena, huevo, plátano, yogur', allergies: 'Ninguna', avoid: '', schedule: '',
  meals: '3', activityLevel: 'MODERATE', trainingSessions: '4' };
const SURVEY_LABELS = {
  goal: '¿Qué objetivo quieres acordar con tu entrenador?', foods: 'Alimentos que disfrutas y puedes conseguir', allergies: 'Alergias o intolerancias',
  avoid: 'Alimentos que prefieres evitar', activityLevel: 'Nivel de actividad habitual', trainingSessions: 'Sesiones de entrenamiento por semana',
  meals: 'Comidas al día', schedule: 'Horarios, presupuesto y tiempo disponible para cocinar',
};
// Encuesta por la API con la sesión del atleta (su dispositivo informa la zona al abrir el portal, como en la interfaz).
async function surveyByApi(a, extra = {}) {
  checked(await a.client.rpc('genesis_report_time_zone', { p_time_zone: TZ }), `zona ${a.label}`);
  const pending = checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId }), `encuesta READ ${a.label}`);
  return checked(await a.client.rpc('genesis_nutrition_survey', { p_athlete: a.profileId, p_action: 'SAVE', p_revision: pending.revision, p_answers: { ...SURVEY, ...extra } }), `encuesta SAVE ${a.label}`);
}
// Respuestas de entrenamiento: el coach pide la reevaluación (solo entrenamiento), el atleta responde y el coach aprueba.
async function trainingAnswers(c, a, training) {
  const rpc = (who, args) => who.client.rpc('genesis_protocol_reevaluation', { p_athlete: a.profileId, ...args });
  const requested = checked(await rpc(c, { p_action: 'REQUEST', p_scopes: ['TRAINING'], p_note: 'F7.6: datos de entrenamiento' }), `REQUEST ${a.label}`);
  const submitted = checked(await rpc(a, { p_action: 'SUBMIT', p_request: requested.request.id, p_revision: requested.request.revision, p_answers: { training } }), `SUBMIT ${a.label}`);
  return checked(await rpc(c, { p_action: 'APPROVE', p_request: submitted.request.id, p_revision: submitted.request.revision, p_note: 'Aprobada (F7.6)' }), `APPROVE ${a.label}`);
}
const draftsRead = async (c, a) => c.client.rpc('genesis_program_drafts', { p_action: 'READ', p_athlete: a.profileId, p_payload: {} });
const stateOf = (read, service) => read?.services?.find((s) => s.service === service)?.state ?? null;
async function waitFor(c, a, wanted, label) {
  const started = Date.now();
  let read = null;
  while (Date.now() - started < WAIT_MS) {
    read = checked(await draftsRead(c, a), `READ ${label}`);
    const states = Object.fromEntries(Object.keys(wanted).map((s) => [s, stateOf(read, s)]));
    if (Object.entries(wanted).every(([s, w]) => states[s] === w)) return { read, ms: Date.now() - started };
    await sleep(5000);
  }
  return { read, ms: Date.now() - started, timeout: true };
}
// Tablas de private (no expuestas): lectura por el CLI enlazado a revisión. Solo recuentos.
function privateCount(sql) {
  const r = cliQuery(sql);
  const a = r.stdout.indexOf('{'); const b = r.stdout.lastIndexOf('}');
  if (r.status !== 0 || a < 0) throw new Error(`consulta privada fallida: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  return JSON.parse(r.stdout.slice(a, b + 1)).rows?.[0] ?? {};
}

// ------------------------------------------------------------------------------------------------------- navegador
const VIEWPORTS = {
  escritorio: { viewport: { width: 1280, height: 900 } },
  movil: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};
const sink = { blocked: new Set(), forbidden: 0, errors: [] };
let browser;
async function session(who, vp = 'escritorio') {
  const context = await browser.newContext({ ...VIEWPORTS[vp], locale: who.locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ, reducedMotion: 'reduce' });
  await context.addInitScript((value) => window.localStorage.setItem('genesis.preferred-locale', value), who.locale);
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
  const rpcs = [];
  page.on('pageerror', (e) => sink.errors.push(redact(e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return;
    let body = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    rpcs.push({ name: url.pathname.slice('/rest/v1/rpc/'.length), action: body?.p_action ?? null });
  });
  // Como en F7.4: hasta 3 intentos (el reloj del contenedor puede dar PGRST303 al primer inicio) y sin la invitación de la guía.
  let landed = false;
  for (let attempt = 1; attempt <= 3 && !landed; attempt += 1) {
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().waitFor({ timeout: 60000 });
    await page.locator('input[type="email"]').first().fill(who.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    landed = await page.waitForURL(/\/(coach|client)/, { timeout: 60000 }).then(() => true, () => false);
    if (!landed) await sleep(1500);
  }
  if (!landed) throw new Error(`no se pudo iniciar sesión (${who.label})`);
  await dismissInvite(page);
  return { context, page, rpcs, close: () => context.close() };
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
// Trainer Pro: elige el día de la primera sesión del plan y espera el control de la serie 1 de su primer ejercicio.
async function seesExercise(page, plan, locale) {
  const first = Array.isArray(plan) ? plan[0] : null;
  const name = first?.exercises?.[0]?.name;
  if (!name) return false;
  await page.goto(`${APP}/client/entrenamiento`);
  await dismissInvite(page);
  const dayButton = page.getByRole('button', { name: new RegExp(`${locale === 'en' ? 'Day' : 'Día'}\\s*${first.day}\\b`) }).first();
  if (await dayButton.waitFor({ timeout: 20000 }).then(() => true, () => false)) await dayButton.click();
  const label = `${name} ${locale === 'en' ? 'set' : 'serie'} 1 ${locale === 'en' ? 'weight' : 'peso'}`;
  return page.locator(`input[aria-label="${label.replace(/"/g, '\\"')}"]`).first().waitFor({ timeout: 30000 }).then(() => true, () => false);
}
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
// Clics contados por recorrido (solo los del coach para revisar y aprobar; escribir no cuenta como clic).
const clicks = {};
async function click(flow, locator) {
  clicks[flow] = (clicks[flow] ?? 0) + 1;
  await locator.click();
}
const bodyOf = (request) => { try { return request.postDataJSON(); } catch { return null; } };
const isRpc = (name, action) => (r) => r.url().includes(`/rpc/${name}`) && bodyOf(r.request())?.p_action === action;
const card = (page, a) => page.locator('[data-testid="triage-card"][data-category="PROGRAM_DRAFT"]').filter({ hasText: a.fullName });
async function openToday(page, a) {
  const started = Date.now();
  const triage = page.waitForResponse(isRpc('genesis_coach_triage', 'READ'), { timeout: 60000 });
  await page.goto(`${APP}/coach?view=today`);
  const response = await triage;
  await page.getByTestId('coach-triage').waitFor({ timeout: 60000 });
  await page.locator('form[role="search"] input[type="search"]').fill(a.fullName);
  await page.locator('form[role="search"] input[type="search"]').press('Enter');
  const found = await card(page, a).first().waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  const timing = response.request().timing();
  return { found, ms: Date.now() - started, rpcMs: Math.round(timing.responseEnd > 0 ? timing.responseEnd : -1) };
}
const PROFILE = Object.freeze({
  choiceInputs: '.f76-no-choice', textFields: 'input:not([type="radio"]):not([type="checkbox"]), textarea, select',
  targets: 'button, a[href], summary, select, textarea, input:not([type="radio"]):not([type="checkbox"])',
  clipped: 'h3, h4', motion: '.f76-no-motion', graphics: '.f76-no-graphics', userContent: 'input, textarea, select, .sr-only',
});
const THEME_BG = { dark: '#0a0a0a', light: '#f5f5f5' };
const contrast = {};
async function measure(page, selector, key, theme) {
  const data = await page.evaluate(measureSurface, { selector, themeBg: THEME_BG[theme], profile: PROFILE }).catch(() => null);
  if (!data) return;
  const texts = data.texts.filter((t) => !t.exempt);
  const fails = texts.filter((t) => t.ratio < t.need);
  const worst = texts.reduce((w, t) => (!w || t.ratio < w.ratio ? t : w), null);
  contrast[key] = { theme: data.theme, texts: texts.length, fails: fails.slice(0, 5).map((t) => `${t.ratio}:1 «${t.text}» ${t.fg}/${t.bg}`), min: worst ? `${worst.ratio}:1 «${worst.text}»` : '—', overflow: data.overflow.page };
}

// --------------------------------------------------------------------------------------------------------- limpieza
async function cleanup() {
  const report = {};
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (created.users.length) {
    checked(await admin.from('chat_messages').delete().in('sender_id', created.users), 'mensajes QA');
    checked(await admin.from('chat_messages').delete().in('recipient_id', created.users), 'mensajes a QA');
    checked(await admin.from('system_notifications').delete().in('recipient_id', created.users), 'avisos QA');
    checked(await admin.from('audit_logs').delete().in('user_id', created.users), 'audit_logs QA');
    checked(await admin.from('daily_logs').delete().in('user_id', created.users), 'diarios QA');
  }
  for (const id of created.users) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
  const countOf = async (table, column, values) => {
    if (!values.length) return 0;
    const { count: n, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return n;
  };
  report.authUsers = 0;
  for (const id of created.users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) report.authUsers += 1; }
  report.profiles = (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles));
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.plans = await countOf('athlete_nutrition_plans', 'athlete_id', created.athleteProfiles);
  report.notifications = (await countOf('system_notifications', 'recipient_id', created.users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  report.messages = (await countOf('chat_messages', 'sender_id', created.users)) + (await countOf('chat_messages', 'recipient_id', created.users));
  const ids = created.athleteProfiles.map((id) => `'${id}'`).join(',') || 'null';
  Object.assign(report, privateCount(`select
    (select count(*) from private.program_draft_tasks where athlete_id in (${ids})) as tasks,
    (select count(*) from private.training_plan_drafts where athlete_id in (${ids})) as drafts,
    (select count(*) from private.program_draft_approvals where athlete_id in (${ids})) as approvals,
    (select count(*) from private.athlete_reported_time_zones where athlete_id in (${ids})) as zones,
    (select count(*) from private.triage_decisions where athlete_id in (${ids})) as decisions,
    (select count(*) from private.nutrition_proposals where athlete_id in (${ids})) as proposals,
    (select count(*) from auth.users where email like 'qa-f76-%-${RUN}@example.com') as residue`));
  return report;
}

// ------------------------------------------------------------------------------------------------------- recorridos
let server; let fatal = null; let cleaned = null;
const timings = {};
try {
  const status = privateCount(`select (select processing_enabled from private.program_draft_settings where id) as enabled,
    (select count(*) from cron.job where jobname = 'genesis-program-drafts-every-minute' and active) as job,
    (select count(*) from vault.secrets where name in ('genesis_program_drafts_url', 'genesis_program_drafts_key')) as secrets`);
  ok('G0', 'revisión con F7.6 lista: procesamiento activado, trabajo de cron activo y los dos secretos', 'true/1/2', `${status.enabled}/${status.job}/${status.secrets}`);
  if (status.enabled !== true) throw new Error('el procesamiento no está activado en revisión');
  const bundle = build();
  ok('K0', `paquete de esta copia (${head.slice(0, 7)}${srcDirty ? ' + cambios en src' : ''}): apunta a revisión, no a producción, sin claves secretas`, 'true/false/false',
    `${bundle.hasReview}/${bundle.hasForbidden}/${bundle.secretLike}`);
  server = await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // --- cuentas y datos (en paralelo con el disparo programado: nadie llama a la función desde aquí)
  const ce = await coach('ELITE', 'ce');
  const cv = await coach('EVOLUCION', 'cv', { locale: 'en' });
  const cd = await coach('ELITE', 'cd');
  const cx = await coach('ELITE', 'cx');
  const a1 = await athlete(ce, 'ELITE', 'a1');
  const a2 = await athlete(cv, 'EVOLUCION', 'a2', { locale: 'en' });
  const a3 = await athlete(cd, 'ELITE', 'a3');
  const a4 = await athlete(ce, 'IGNICION', 'a4');

  // R1: programa primero; la encuesta en la interfaz del atleta, que cierra el navegador al enviar.
  const p1 = await activate(ce, a1, 'ELITE', 'BOTH');
  const s1 = await session(a1);
  await s1.page.goto(`${APP}/client/arquitecto`);
  await s1.page.getByRole('heading', { name: 'Encuesta nutricional', exact: true }).waitFor({ timeout: 60000 });
  for (const [field, value] of Object.entries(SURVEY).filter(([, v]) => v !== '')) await answer(s1.page, field, SURVEY_LABELS[field], value);
  await send(s1.page, { name: 'Enviar respuestas al entrenador' });
  const savedText = 'Respuestas enviadas al entrenador. Tu propuesta semanal se prepara automáticamente: puedes cerrar la app.';
  const saved = await s1.page.getByText(savedText, { exact: true }).waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
  await shot(s1.page, 'R1-0-atleta-encuesta-enviada');
  const fulfill = s1.rpcs.filter((r) => r.name === 'genesis_nutrition_proposal' && ['FULFILL', 'REGENERATE'].includes(r.action)).length;
  const zone = s1.rpcs.filter((r) => r.name === 'genesis_report_time_zone').length;
  await s1.close();
  ok('R1.1', 'el atleta envía la encuesta en la interfaz: aviso de preparación automática, su navegador informa la zona y NO calcula (0 FULFILL) y se cierra',
    'true/true/0', `${saved}/${zone > 0}/${fulfill}`);
  await trainingAnswers(ce, a1, { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo', limitations: '' });

  // R2: encuesta antes del programa; entrenamiento con una limitación.
  await surveyByApi(a2);
  await activate(cv, a2, 'EVOLUCION', 'BOTH');
  await trainingAnswers(cv, a2, { experience: 'BEGINNER', daysPerWeek: '3', sessionMinutes: '45', equipment: 'Mancuernas y bandas elásticas', limitations: 'Molestia en el hombro derecho' });
  // R3: ambos listos y después el coach baja a Ignición.
  await surveyByApi(a3);
  await activate(cd, a3, 'ELITE', 'BOTH');
  await trainingAnswers(cd, a3, { experience: 'ADVANCED', daysPerWeek: '5', sessionMinutes: '75', equipment: 'Gimnasio completo', limitations: '' });
  // R4: solo entrenamiento (paquete Ignición del atleta con coach Élite), sin respuestas.
  await activate(ce, a4, 'IGNICION', 'TRAINING');

  const w1 = await waitFor(ce, a1, { NUTRITION: 'READY', TRAINING: 'READY' }, 'a1');
  const w2 = await waitFor(cv, a2, { NUTRITION: 'READY', TRAINING: 'REVIEW_REQUIRED' }, 'a2');
  const w3 = await waitFor(cd, a3, { NUTRITION: 'READY', TRAINING: 'READY' }, 'a3');
  const w4 = await waitFor(ce, a4, { TRAINING: 'MISSING_DATA' }, 'a4');
  Object.assign(timings, { a1: w1.ms, a2: w2.ms, a3: w3.ms, a4: w4.ms });
  ok('S.1', `el servidor prepara sin navegador abierto: R1 nutrición y entrenamiento listos (${Math.round(w1.ms / 1000)} s)`, 'READY/READY', `${stateOf(w1.read, 'NUTRITION')}/${stateOf(w1.read, 'TRAINING')}`);
  ok('S.2', `R2 (encuesta antes del programa, limitación): nutrición lista y entrenamiento «Requiere revisión» (${Math.round(w2.ms / 1000)} s)`, 'READY/REVIEW_REQUIRED/LIMITATIONS_REPORTED',
    `${stateOf(w2.read, 'NUTRITION')}/${stateOf(w2.read, 'TRAINING')}/${w2.read?.services?.find((s) => s.service === 'TRAINING')?.reason ?? null}`);
  ok('S.3', 'R3: los dos borradores listos', 'READY/READY', `${stateOf(w3.read, 'NUTRITION')}/${stateOf(w3.read, 'TRAINING')}`);
  ok('S.4', 'R4 (solo entrenamiento, sin respuestas): «Faltan datos» con los cuatro campos y sin servicio de nutrición', 'MISSING_DATA/experience,daysPerWeek,sessionMinutes,equipment/1',
    `${stateOf(w4.read, 'TRAINING')}/${(w4.read?.services?.find((s) => s.service === 'TRAINING')?.missing ?? []).join(',')}/${w4.read?.services?.length ?? 0}`);
  const queued = privateCount(`select count(*) as n, count(*) filter (where state = 'FAILED') as failed, count(*) filter (where attempts > 1) as retried
    from private.program_draft_tasks
    where athlete_id in ('${a1.profileId}','${a2.profileId}','${a3.profileId}','${a4.profileId}') and state <> 'SUPERSEDED'`);
  ok('S.5', `sin duplicados: una tarea vigente por servicio (R1–R3 dos, R4 una) y ninguna fallida (${queued.retried} con más de un intento)`, '7/0', `${queued.n}/${queued.failed}`);

  // --- R1: «Hoy» → revisar y aprobar cada plan (ES, escritorio)
  const c1 = await session(ce);
  const today1 = await openToday(c1.page, a1);
  timings.today = today1;
  const buttons = await card(c1.page, a1).locator('[data-action="REVIEW"]').evaluateAll((els) => els.map((el) => `${el.dataset.service}:${el.textContent.trim()}`));
  const cardText = today1.found ? await card(c1.page, a1).first().textContent() : '';
  await shot(c1.page, 'R1-1-hoy');
  ok('R1.2', `«Hoy»: una sola tarjeta del atleta, «Listo para revisar», con un botón por servicio (${today1.ms} ms hasta la tarjeta)`,
    '1/READY/NUTRITION:Revisar nutrición,TRAINING:Revisar entrenamiento', `${await card(c1.page, a1).count()}/${await card(c1.page, a1).first().getAttribute('data-kind').catch(() => null)}/${buttons.join(',')}`);
  ok('R1.3', 'la tarjeta dice el estado de cada servicio y que revisar no aprueba nada', 'true/true/true',
    `${cardText.includes('Nutrición: Listo para revisar')}/${cardText.includes('Entrenamiento: Listo para revisar')}/${cardText.includes('Revisar no aprueba nada')}`);
  await measure(c1.page, '[data-testid="triage-card"][data-category="PROGRAM_DRAFT"]', 'hoy-oscuro', 'dark');

  await click('nutricion', card(c1.page, a1).locator('[data-action="REVIEW"][data-service="NUTRITION"]'));
  await c1.page.waitForURL(/tab=nutrition&borrador=/, { timeout: 30000 });
  const nReview = c1.page.getByTestId('nutrition-draft-review');
  await nReview.waitFor({ timeout: 60000 });
  await c1.page.getByTestId('nutrition-draft-week').waitFor({ timeout: 60000 });
  const nText = await nReview.textContent();
  await shot(c1.page, 'R1-2-nutricion-borrador');
  ok('R1.4', '«Revisar nutrición» abre el borrador exacto: estado, resumen semanal con kcal y macros, respuestas usadas y plan actual',
    'READY/true/true/true', `${await nReview.getAttribute('data-state')}/${/kcal/.test(nText)}/${nText.includes('Respuestas usadas')}/${nText.includes('Plan actual')}`);
  await measure(c1.page, '[data-testid="nutrition-draft-review"]', 'nutricion-oscuro', 'dark');
  await click('nutricion', c1.page.getByTestId('nutrition-draft-approve'));
  await c1.page.getByTestId('nutrition-draft-confirm-box').waitFor();
  const approveN = c1.page.waitForResponse(isRpc('genesis_program_drafts', 'APPROVE_NUTRITION'), { timeout: 60000 });
  await click('nutricion', c1.page.getByTestId('nutrition-draft-confirm'));
  const approvedN = await (await approveN).json().catch(() => null);
  await c1.page.getByTestId('nutrition-draft-approved').waitFor({ timeout: 60000 }).catch(() => {});
  await shot(c1.page, 'R1-3-nutricion-aprobada');
  ok('R1.5', `nutrición aprobada con 3 clics desde «Hoy» (Revisar → Aprobar → Confirmar): ${approvedN?.effectiveMode ?? '—'} desde ${approvedN?.effectiveFrom ?? '—'}`,
    '3/true/APPROVED', `${clicks.nutricion}/${approvedN?.ok === true}/${await nReview.getAttribute('data-state')}`);

  // Entrenamiento: desde «Hoy» otra vez (la tarjeta sigue, ahora solo con entrenamiento abierto).
  const today2 = await openToday(c1.page, a1);
  const buttons2 = await card(c1.page, a1).locator('[data-action="REVIEW"]').evaluateAll((els) => els.map((el) => el.dataset.service));
  ok('R1.6', 'tras aprobar la nutrición, la misma tarjeta queda solo con entrenamiento', 'true/TRAINING', `${today2.found}/${buttons2.join(',')}`);
  await click('entrenamiento', card(c1.page, a1).locator('[data-action="REVIEW"][data-service="TRAINING"]'));
  await c1.page.waitForURL(/tab=training&borrador=/, { timeout: 30000 });
  const tPanel = c1.page.getByTestId('training-draft-panel');
  await c1.page.getByTestId('training-draft-week').waitFor({ timeout: 60000 });
  const tText = await tPanel.textContent();
  await shot(c1.page, 'R1-4-entrenamiento-borrador');
  ok('R1.7', '«Revisar entrenamiento» abre el borrador exacto: semana con descansos, datos usados, por qué este reparto y frente a la rutina actual',
    'READY/7/3/true/true', `${await tPanel.getAttribute('data-state')}/${await c1.page.locator('[data-testid="training-draft-week"] li[data-rest]').count()}/${await c1.page.locator('[data-testid="training-draft-week"] li[data-rest="true"]').count()}/${tText.includes('Por qué este reparto')}/${tText.includes('Frente a la rutina actual')}`);
  await measure(c1.page, '[data-testid="training-draft-panel"]', 'entrenamiento-oscuro', 'dark');
  // «Pedir aclaración»: abre la conversación directa con el atleta con un borrador EDITABLE en el campo; nunca envía nada.
  // No cuenta como clic de aprobación.
  const sentBy = async () => (await admin.from('chat_messages').select('id', { count: 'exact', head: true })
    .eq('sender_id', ce.id).eq('recipient_id', a1.id)).count ?? -1;
  const sentBefore = await sentBy();
  await c1.page.getByTestId('training-draft-clarify').click();
  const toChat = await c1.page.waitForURL(/\/chat\?con=[^&]+&aclarar=training/, { timeout: 30000 }).then(() => true, () => false);
  const prefilled = await c1.page.waitForFunction((t) => [...document.querySelectorAll('input[aria-label="Mensaje"]')].some((el) => el.value.includes(t)),
    'Estoy revisando tu plan de entrenamiento antes de aprobarlo', { timeout: 30000 }).then(() => true, () => false);
  await shot(c1.page, 'R1-4b-pedir-aclaracion');
  await c1.page.waitForTimeout(2000);
  const sentAfter = await sentBy();
  ok('R1.7b', '«Pedir aclaración» abre la conversación con el atleta y deja un borrador editable en el campo, sin enviar nada',
    'true/true/0', `${toChat}/${prefilled}/${sentAfter - sentBefore}`);
  await c1.page.goBack();
  await c1.page.getByTestId('training-draft-week').waitFor({ timeout: 60000 });
  // Editar: repeticiones del primer ejercicio y guardar (sin aprobar).
  await click('entrenamiento-editado', c1.page.getByTestId('training-draft-edit'));
  await c1.page.getByTestId('training-draft-editor').waitFor();
  await c1.page.getByLabel('Reps 1', { exact: true }).fill('6-8');
  const saveT = c1.page.waitForResponse(isRpc('genesis_program_drafts', 'SAVE_TRAINING'), { timeout: 60000 });
  await click('entrenamiento-editado', c1.page.getByTestId('training-draft-save'));
  const savedT = await (await saveT).json().catch(() => null);
  await c1.page.getByTestId('training-draft-editor').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
  const pendingText = await c1.page.getByTestId('training-draft-pending').textContent().catch(() => '');
  ok('R1.8', 'editar y guardar el borrador: revisión 2, sigue sin aprobar y «Cambios pendientes» lo indica', '2/READY/true',
    `${savedT?.draft?.revision ?? null}/${await tPanel.getAttribute('data-state')}/${/editaste este borrador \(1\)/.test(pendingText)}`);
  await click('entrenamiento', c1.page.getByTestId('training-draft-approve'));
  await c1.page.getByTestId('training-draft-confirm-box').waitFor();
  const approveT = c1.page.waitForResponse(isRpc('genesis_program_drafts', 'APPROVE_TRAINING'), { timeout: 60000 });
  await click('entrenamiento', c1.page.getByTestId('training-draft-confirm'));
  const approvedT = await (await approveT).json().catch(() => null);
  await c1.page.getByTestId('training-draft-approved').waitFor({ timeout: 60000 }).catch(() => {});
  await shot(c1.page, 'R1-5-entrenamiento-aprobado');
  ok('R1.9', 'entrenamiento aprobado con 3 clics (Revisar → Aprobar → Confirmar; editar y guardar suman 2): rige de inmediato', '3/2/IMMEDIATE/APPROVED',
    `${clicks.entrenamiento}/${clicks['entrenamiento-editado']}/${approvedT?.effectiveMode ?? null}/${await tPanel.getAttribute('data-state')}`);
  const read1 = checked(await draftsRead(ce, a1), 'READ a1');
  const approvalsMine = (read1.approvals ?? []).filter((x) => x.approvedByMe).map((x) => x.service).sort().join(',');
  ok('R1.10', 'cada aprobación queda registrada con quién (el coach), qué versión y cuándo, por separado', 'NUTRITION,TRAINING/true',
    `${approvalsMine}/${(read1.approvals ?? []).every((x) => x.approvedAt)}`);
  const today3 = await openToday(c1.page, a1);
  ok('R1.11', 'con los dos planes aprobados, la tarjeta del atleta desaparece de «Hoy» (sin avisos duplicados)', 'false', String(today3.found));
  await c1.close();

  // Lo que ve el atleta R1: su rutina aprobada (con la edición del coach) y su plan de nutrición.
  const s1b = await session(a1);
  const routine = checked(await admin.from('athletes_profile').select('routine_status,training_plan').eq('id', a1.profileId).single(), 'rutina a1');
  const seesRoutine = await seesExercise(s1b.page, routine.training_plan, 'es');
  await shot(s1b.page, 'R1-6-atleta-rutina');
  ok('R1.12', 'el atleta ve en Trainer Pro la rutina aprobada (APPROVED): el día y la serie 1 del primer ejercicio; la edición del coach (6-8) es la que rige',
    'APPROVED/6-8/true', `${routine.routine_status}/${routine.training_plan?.[0]?.exercises?.[0]?.reps}/${seesRoutine}`);
  // Vigencia: F2 empieza la propuesta el día local siguiente (localDatePlus(zona, 1)). Si la fecha de inicio es posterior a hoy
  // en la zona del atleta, hoy no rige: el plan efectivo dice VERSION_SCHEDULED y El Arquitecto avisa de que está programado;
  // si ya rige, el plan efectivo es esa versión y el atleta ve «Versión N».
  const effective = await a1.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: p1.program_id, p_day_type: 'EVERY_DAY' });
  const versionNumber = approvedN?.versionNumber;
  const todayLocal = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const startsLater = Boolean(approvedN?.effectiveFrom) && approvedN.effectiveFrom > todayLocal;
  await s1b.page.goto(`${APP}/client/arquitecto`);
  await s1b.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const visible = (text) => s1b.page.getByText(text, { exact: false }).first().isVisible({ timeout: 15000 }).catch(() => false);
  const seesScheduled = await visible('Tu plan está programado y aparecerá cuando comience su vigencia.');
  const seesVersion = versionNumber ? await visible(`Versión ${versionNumber}`) : false;
  await shot(s1b.page, 'R1-7-atleta-nutricion');
  // La lectura semanal siempre nombra la versión seleccionada (selected_version_id), también mientras está programada; la
  // versión que rige hoy es la de effective_plan (null salvo en EFFECTIVE).
  const inForce = Boolean(approvedN?.versionId) && effective.data?.effective_plan?.version_id === approvedN.versionId;
  ok('R1.13', `el atleta recibe la nutrición según su vigencia (${approvedN?.effectiveMode ?? '—'} desde ${approvedN?.effectiveFrom ?? '—'}, hoy ${todayLocal} en su zona): `
    + (startsLater ? 'aún no rige, plan efectivo «programado» y aviso en El Arquitecto' : 'ya rige y la ve en El Arquitecto'),
    startsLater ? 'false/VERSION_SCHEDULED/true' : 'true/true',
    startsLater ? `${inForce}/${effective.data?.state ?? null}/${seesScheduled}` : `${inForce}/${seesVersion}`);
  await s1b.close();

  // --- R2: EN y móvil (coach Evolución)
  const c2 = await session(cv, 'movil');
  const today4 = await openToday(c2.page, a2);
  const buttonsEn = await card(c2.page, a2).locator('[data-action="REVIEW"]').evaluateAll((els) => els.map((el) => el.textContent.trim()));
  const cardEn = today4.found ? await card(c2.page, a2).first().textContent() : '';
  await shot(c2.page, 'R2-1-today-en-mobile');
  ok('R2.1', '«Hoy» en inglés y móvil: título y estados en inglés, un botón por servicio', 'true/Review nutrition,Review training/true',
    `${/Program draft/.test(cardEn)}/${buttonsEn.join(',')}/${cardEn.includes('Training: Needs review')}`);
  await click('movil', card(c2.page, a2).locator('[data-action="REVIEW"][data-service="TRAINING"]'));
  await c2.page.waitForURL(/tab=training&borrador=/, { timeout: 30000 });
  await c2.page.getByTestId('training-draft-week').waitFor({ timeout: 60000 });
  const t2Text = await c2.page.getByTestId('training-draft-panel').textContent();
  const overflow = await c2.page.evaluate(() => document.scrollingElement.scrollWidth > window.innerWidth + 1);
  await shot(c2.page, 'R2-2-training-review-required');
  ok('R2.2', 'borrador de entrenamiento en inglés: «Needs review» con el motivo (limitación) y sin desbordar en móvil', 'true/true/false',
    `${t2Text.includes(en('Requiere revisión'))}/${t2Text.includes('the athlete reported injuries or limitations')}/${overflow}`);
  await measure(c2.page, '[data-testid="training-draft-panel"]', 'training-en-movil-oscuro', 'dark');
  await click('movil', c2.page.getByTestId('training-draft-approve'));
  await c2.page.getByTestId('training-draft-confirm-box').waitFor();
  await click('movil', c2.page.getByTestId('training-draft-confirm'));
  await c2.page.getByTestId('training-draft-approved').waitFor({ timeout: 60000 }).catch(() => {});
  ok('R2.3', 'aprobación en el móvil (EN) con 3 clics', '3/APPROVED', `${clicks.movil}/${await c2.page.getByTestId('training-draft-panel').getAttribute('data-state')}`);
  await c2.close();
  const s2 = await session(a2, 'movil');
  const routine2 = checked(await admin.from('athletes_profile').select('routine_status,training_plan').eq('id', a2.profileId).single(), 'rutina a2');
  const sees2 = await seesExercise(s2.page, routine2.training_plan, 'en');
  await shot(s2.page, 'R2-3-athlete-routine-en-mobile');
  ok('R2.4', 'el atleta (EN, móvil) ve su rutina aprobada', 'APPROVED/true', `${routine2.routine_status}/${sees2}`);
  await s2.close();

  // --- R3: el coach baja a Ignición → solo lectura
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'IGNICION', subscription_tier: 'IGNICION' }).eq('id', cd.profileId).select('id').single(), 'bajar a Ignición');
  const c3 = await session(cd);
  await c3.page.goto(`${APP}/coach/client/${a3.profileId}?tab=training`);
  await c3.page.getByTestId('training-draft-week').waitFor({ timeout: 60000 }).catch(() => {});
  const roT = { edit: await c3.page.getByTestId('training-draft-edit').count(), approve: await c3.page.getByTestId('training-draft-approve').count(),
    notice: await c3.page.getByText('Solo lectura: tu plan de coach no permite editar ni aprobar rutinas.', { exact: true }).count() };
  await shot(c3.page, 'R3-1-ignicion-entrenamiento');
  await c3.page.goto(`${APP}/coach/client/${a3.profileId}?tab=nutrition`);
  await c3.page.getByTestId('nutrition-draft-review').waitFor({ timeout: 60000 }).catch(() => {});
  const roN = { approve: await c3.page.getByTestId('nutrition-draft-approve').count(), edit: await c3.page.getByTestId('nutrition-draft-edit').count() };
  await shot(c3.page, 'R3-2-ignicion-nutricion');
  const denied = await draftsRead(cd, a3);
  const write = await cd.client.rpc('genesis_program_drafts', { p_action: 'APPROVE_TRAINING', p_athlete: a3.profileId, p_payload: { draftId: denied.data?.training?.draft?.id, expectedRevision: denied.data?.training?.draft?.revision } });
  ok('R3.1', 'coach bajado a Ignición: ve los borradores en solo lectura (sin Editar ni Aprobar) y el servidor rechaza aprobar', 'VIEWER/0/0/1/0/0/true',
    `${denied.data?.access}/${roT.edit}/${roT.approve}/${roT.notice}/${roN.approve}/${roN.edit}/${/FORBIDDEN/.test(write.error?.message ?? '')}`);
  await c3.close();

  // --- R4: faltan datos de entrenamiento → pedirlos con el flujo existente
  const c4 = await session(ce);
  await c4.page.goto(`${APP}/coach/client/${a4.profileId}?tab=training`);
  await c4.page.getByTestId('training-draft-missing').waitFor({ timeout: 60000 });
  const missingText = await c4.page.getByTestId('training-draft-missing').textContent();
  await shot(c4.page, 'R4-1-faltan-datos');
  await c4.page.getByTestId('training-draft-request-data').click();
  const evalOpen = await c4.page.locator('[data-testid="protocol-reevaluation-panel"][open]').waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  await shot(c4.page, 'R4-2-pedir-datos');
  ok('R4.1', '«Faltan datos» nombra los cuatro campos y «Pedir los datos que faltan» abre la evaluación existente (sin enviarla)', 'true/true',
    `${['experiencia de entrenamiento', 'días por semana', 'minutos por sesión', 'equipamiento disponible'].every((t) => missingText.includes(t))}/${evalOpen}`);
  // Tema claro del coach: contraste de la tarjeta y de un panel.
  checked(await admin.from('coaches_profile').update({ theme_id: 'light' }).eq('id', ce.profileId).select('id').single(), 'tema claro');
  await c4.page.goto(`${APP}/coach/client/${a4.profileId}?tab=training`);
  await c4.page.getByTestId('training-draft-missing').waitFor({ timeout: 60000 });
  await measure(c4.page, '[data-testid="training-draft-panel"]', 'entrenamiento-claro', 'light');
  const today5 = await openToday(c4.page, a4);
  if (today5.found) await measure(c4.page, '[data-testid="triage-card"][data-category="PROGRAM_DRAFT"]', 'hoy-claro', 'light');
  await shot(c4.page, 'R4-3-hoy-claro');
  await c4.close();

  // --- R5: coach ajeno
  const c5 = await session(cx);
  await c5.page.goto(`${APP}/coach/client/${a1.profileId}?tab=training`);
  await c5.page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await sleep(2000);
  const foreignPanel = await c5.page.getByTestId('training-draft-panel').count();
  const foreign = await draftsRead(cx, a1);
  await shot(c5.page, 'R5-1-coach-ajeno');
  ok('R5.1', 'coach ajeno: sin panel de borradores en la ficha y la RPC responde FORBIDDEN', '0/true', `${foreignPanel}/${/FORBIDDEN/.test(foreign.error?.message ?? '')}`);
  await c5.close();

  // --- contraste y red
  const fails = Object.entries(contrast).flatMap(([key, c]) => c.fails.map((f) => `${key}: ${f}`));
  ok('A.1', `contraste del texto ≥ 4,5:1 (3:1 si es grande) en la tarjeta y los paneles, tema oscuro y claro (${Object.keys(contrast).length} superficies)`, '0', String(fails.length));
  ok('N.0', 'red: 0 peticiones a producción y ningún otro host; sin errores de página', '0//0', `${sink.forbidden}/${[...sink.blocked].join(',')}/${sink.errors.length}`);
} catch (error) {
  fatal = error;
  log('ERROR', error.stack ?? error.message);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  try {
    cleaned = await cleanup();
    ok('L.1', 'limpieza: cuentas, perfiles, programas, planes, avisos, mensajes, tareas, borradores, aprobaciones, zonas, decisiones y propuestas de la corrida = 0',
      '0', String(Object.values(cleaned).reduce((n, v) => n + Number(v), 0)));
  } catch (error) {
    log('ERROR limpieza', error.message);
    fatal ||= error;
  }
}
const failed = results.filter((r) => !r.pass);
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ at: new Date().toISOString(), commit: head, src_dirty: srcDirty, run: RUN, results, clicks, timings,
  contrast: JSON.parse(redact(JSON.stringify(contrast))), cleanup: cleaned, page_errors: sink.errors.slice(0, 10), fatal: fatal ? redact(fatal.message) : null }, null, 2)}\n`);
log(`clics: ${JSON.stringify(clicks)} · tiempos: ${JSON.stringify(timings)}`);
log(`F7.6 navegador en revisión · ${results.length - failed.length}/${results.length} PASS · ${OUT}`);
process.exit(fatal || failed.length ? 1 : 0);

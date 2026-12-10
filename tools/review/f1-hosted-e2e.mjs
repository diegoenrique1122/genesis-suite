// F1 · Aceptación E2E en el proyecto AISLADO de revisión (genesis-f5-review, tmavvpogmyhecocmhrtz). Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/f1-hosted-e2e.mjs
// Servicios reales: Edge genesis-athlete-boundary, Auth, Storage y RPC con sesiones reales. Paquete compilado de esta rama con
// las compuertas VITE_TRAINER_PRO_V2_WRITE y VITE_COACH_ATHLETE_INVITATIONS AUSENTES, servido con `vite preview`.
// Recorridos:
//   A. Alta con MAINTENANCE y sin fotos (móvil, ES).
//   B. Alta con una foto real comprimida en el navegador (escritorio, EN): objeto WebP/JPEG ≤ 1080 px, menor que el original.
//   C. Cambio de objetivo con revisión del coach y encuesta nutricional reabierta (objetivo legible, no código).
//   D. Reevaluación sin pérdida de historial.
//   E. Atleta heredado («Recomposición») operativo, sin recálculo de su plan y con aviso de aclaración.
//   F. Foto de comida y fotos de progreso recuperables después de subir (Disciplina, Élite).
//   G. Elegibilidad de los 7 perfiles en las 4 apps (bloqueo esperado), escritorio y móvil.
// Fotos reales sin personas, solo en local (.lab/f1/pd-photos, fuera de Git, no se distribuyen), de Wikimedia Commons:
// «Good Food Display - NCI Visuals Online» (dominio público); Discóbolo, Palazzo Massimo (CC BY-SA 4.0, Livioandronico2013);
// «David von Michelangelo» (CC BY-SA 3.0, Rico Heil). Cuentas qa-f1-*-<corrida>@example.com,
// limpieza en `finally` (objetos de Storage por la API, avisos, audit_logs y cuentas) y comprobación de residuos.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';
import { readImageHeader } from '../../src/utils/imageCompression.js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { answer, choiceControl, choiceOptions, choiceValue, choose, readAnswer, send, waitForQuestion } from './questionnaire-ui.mjs';
import { linkedQuery } from '../../scripts/lab/linked-query.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const EDGE = `${API}/functions/v1/genesis-athlete-boundary`;
const PORT = 5197;
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite preview local; ver served-app.mjs.
const SERVED = servedApp();
const APP = SERVED?.origin ?? `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `f1${randomBytes(3).toString('hex')}`;
const CODES = { EVOLUCION: `QAF1E${RUN.toUpperCase()}`, ELITE: `QAF1L${RUN.toUpperCase()}`, IGNICION: `QAF1I${RUN.toUpperCase()}` };
const FLAGS = ['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS'];
const PHOTOS = resolve(REPO, '.lab/f1/pd-photos');
const SHOTS = resolve(REPO, '.lab/f1/e2e-shots');
mkdirSync(SHOTS, { recursive: true });

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
const password = `${randomBytes(24).toString('base64url')}A9!`;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
for (const f of ['food-nci.jpg', 'body-Discobolusi.jpg', 'body-DavidvonMi.jpg']) if (!existsSync(join(PHOTOS, f))) throw new Error(`Falta la foto de prueba ${f} (ver la cabecera)`);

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
const t = (locale, text) => (locale === 'en' ? (EN_INTERFACE[text] ?? text) : text);
// Una espera de respuesta que vence mientras el flujo espera otra cosa no debe tumbar el proceso antes del finally
// (la limpieza tiene que ejecutarse siempre): el rechazo se gestiona aquí y vuelve a lanzarse al hacer await.
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));
const expectResponse = (page, predicate, timeout = 60000) => { const p = page.waitForResponse(predicate, { timeout }); p.catch(() => {}); return p; };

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
  const outDir = resolve(REPO, '.lab/review-dist', `f1-${RUN}`);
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
  const context = await browser.newContext({ ...VIEWPORTS[vpName], locale: locale === 'en' ? 'en-US' : 'es-ES' });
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
  const errors = [];
  page.on('pageerror', (e) => { errors.push(redact(e.message).slice(0, 200)); sink.errors.push(redact(e.message).slice(0, 200)); });
  page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  return { context, page, alerts, errors, close: () => context.close() };
}

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-f1-${label}-${RUN}@example.com`;
  const fullName = `QA F1 ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  const signed = checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`).session;
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, token: signed.access_token, profileId, fullName, label, locale };
}
// El código de invitación se asigna con el rol de base de datos del CLI (enlazado y verificado a revisión): con la clave de
// servicio falla por el disparador private.normalize_coach_invite_codes() (SECURITY INVOKER), hallazgo anterior a F0.
function runReviewSql(sqlText, mustContain) {
  const ref = readFileSync(resolve(REPO, 'supabase/.temp/project-ref'), 'utf8').trim();
  if (ref !== REF) throw new Error('El CLI no está enlazado al proyecto de revisión');
  mkdirSync(resolve(REPO, '.lab'), { recursive: true });
  const file = resolve(REPO, '.lab', `qa-f1-${RUN}-${Date.now()}.sql`);
  writeFileSync(file, sqlText);
  try {
    const env = { ...process.env, SUPABASE_YES: '' };
    for (const key of Object.keys(env)) if (key.startsWith('GENESIS_')) delete env[key];
    const r = linkedQuery(file, { cwd: REPO, env });
    if (r.status !== 0 || (mustContain && !r.stdout.includes(mustContain))) throw new Error(`SQL QA no aplicado: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  } finally { rmSync(file, { force: true }); }
}
async function coach(plan, label, opts) {
  const c = await actor('COACH', label, opts);
  checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  const column = { IGNICION: 'invite_code_ignicion', EVOLUCION: 'invite_code_evolucion', ELITE: 'invite_code_elite' }[plan];
  if (!/^[0-9a-f-]{36}$/.test(c.profileId) || !/^[A-Z0-9]+$/.test(CODES[plan])) throw new Error('valores QA no válidos');
  runReviewSql(`update public.coaches_profile set ${column} = '${CODES[plan]}' where id = '${c.profileId}' returning id;\n`, c.profileId);
  return { ...c, plan };
}
const ROUTINE = [{ day: 1, title: 'F1 Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
async function fixtureAthlete(c, plan, label, { gender = 'Masculino', goal = 'MUSCLE_GAIN', selectedApp = null, seat = true } = {}) {
  const a = await actor('ATHLETE', label);
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 30, weight: 72, height: 176, gender, goal,
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE, ...(selectedApp ? { selected_app_single: selectedApp } : {}),
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  if (seat) await seatProgram(a, c, plan);
  return a;
}
async function seatProgram(a, c, tier) {
  checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: tier, service_focus: tier === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
    duration_value: 4, duration_unit: 'WEEK', starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString(),
  }), `programa ${a.label}`);
}
async function edge(who, body) {
  const response = await fetch(EDGE, { method: 'POST', headers: { apikey: publicKey, Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json = {}; try { json = await response.json(); } catch { /* sin cuerpo */ }
  return { status: response.status, body: json };
}
const profile = async (pid, cols = 'id,goal,is_onboarded,b2c_plan,custom_macros,routine_status,coach_id') => checked(await admin.from('athletes_profile').select(cols).eq('id', pid).single(), 'perfil');

async function listRecursive(prefix) {
  const out = [];
  const { data, error } = await admin.storage.from('athlete_evidence').list(prefix, { limit: 1000 });
  if (error) throw new Error(`listar ${prefix}: ${error.message}`);
  for (const item of data ?? []) {
    if (item.id) out.push(`${prefix}/${item.name}`);
    else out.push(...await listRecursive(`${prefix}/${item.name}`));
  }
  return out;
}
async function objectHeader(path) {
  const { data, error } = await admin.storage.from('athlete_evidence').download(path);
  if (error) throw new Error(`descargar ${path}: ${error.message}`);
  const bytes = new Uint8Array(await data.arrayBuffer());
  const folder = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').pop();
  const listed = checked(await admin.storage.from('athlete_evidence').list(folder, { limit: 100, search: name }), 'metadatos del objeto');
  const mimetype = listed.find((o) => o.name === name)?.metadata?.mimetype ?? null;
  return { size: bytes.length, mimetype, ...readImageHeader(bytes) };
}

// Imágenes que la página muestra desde Storage firmado y que de verdad cargaron (naturalWidth > 0).
const loadedEvidenceImages = (page) => page.evaluate(async () => {
  const imgs = [...document.querySelectorAll('img')].filter((i) => i.src.includes('/storage/v1/object/sign/athlete_evidence/'));
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; setTimeout(r, 8000); }))));
  return imgs.map((i) => ({ w: i.naturalWidth, path: decodeURIComponent(new URL(i.src).pathname.split('/athlete_evidence/')[1] || '') }));
});

async function cleanup() {
  const report = {};
  let removed = 0;
  for (const pid of created.athleteProfiles) {
    const paths = await listRecursive(pid);
    if (paths.length) { checked(await admin.storage.from('athlete_evidence').remove(paths), 'borrar objetos QA'); removed += paths.length; }
  }
  report.objectsRemoved = removed;
  const users = created.users;
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (users.length) checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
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
  report.photos = await countOf('athlete_photos', 'athlete_id', created.athleteProfiles);
  report.dailyLogs = await countOf('daily_logs', 'user_id', users);
  report.auditLogs = await countOf('audit_logs', 'user_id', users);
  let left = 0;
  for (const pid of created.athleteProfiles) left += (await listRecursive(pid)).length;
  report.objectsLeft = left;
  return report;
}

// ------------------------------------------------------------------------------------------------ alta por la interfaz
async function onboard(who, { code, goal, gender = 'Masculino', photoFile = null, vp = 'movil' }) {
  const L = who.locale;
  const s = await session(who, vp, L);
  const { page } = s;
  await page.waitForURL(/\/client\/onboarding/, { timeout: 60000 });
  await page.getByPlaceholder(t(L, 'Ej: PRO-123456')).fill(code);
  await page.getByPlaceholder(t(L, 'Nombre y Apellido')).fill(who.fullName);
  await page.getByPlaceholder('25', { exact: true }).fill('30');
  if (gender !== 'Masculino') await page.locator('select').filter({ has: page.locator('option[value="Femenino"]') }).first().selectOption(gender);
  await page.getByRole('button', { name: t(L, 'Siguiente'), exact: true }).click();
  await page.getByPlaceholder('70.5', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByPlaceholder('70.5', { exact: true }).fill('68');
  await page.getByPlaceholder('175', { exact: true }).fill('170');
  const select = page.getByTestId('onboarding-goal');
  const options = await choiceOptions(select);
  const initial = await choiceValue(select);
  await choose(select, goal);
  await page.getByRole('button', { name: t(L, 'Siguiente'), exact: true }).click();
  await page.getByTestId('defer-onboarding-photos').waitFor({ timeout: 30000 });
  let upload = null;
  if (photoFile) {
    const uploadResponse = expectResponse(page, (r) => r.url().includes('/storage/v1/object/athlete_evidence/') && r.request().method() === 'POST', 90000);
    const draftSaved = expectResponse(page, (r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.draft?.frontPath, 90000);
    await page.locator('input[type="file"]').first().setInputFiles(photoFile);
    const up = await uploadResponse;
    upload = { status: up.status(), contentType: (await up.request().allHeaders())['content-type'] ?? '', path: decodeURIComponent(new URL(up.url()).pathname.split('/object/athlete_evidence/')[1] || '') };
    await draftSaved;
    await page.getByText(t(L, 'Cargada'), { exact: true }).first().waitFor({ timeout: 30000 });
  }
  await page.getByTestId('defer-onboarding-photos').click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 15000 });
  await dialog.getByRole('button', { name: t(L, photoFile ? 'Continuar con estas fotos' : 'Continuar sin fotos'), exact: true }).click();
  await page.locator('label:has(input[type=checkbox])').click();
  const complete = expectResponse(page, (r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'COMPLETE_ONBOARDING', 60000);
  await page.getByRole('button', { name: t(L, 'Firmar y Acceder'), exact: true }).click();
  const response = await complete;
  const request = response.request().postDataJSON();
  await page.waitForURL(/\/client$/, { timeout: 60000 });
  await page.screenshot({ path: join(SHOTS, `alta-${who.label}-${vp}-${L}.png`) });
  await s.close();
  return { options, initial, status: response.status(), sentGoal: request.goal, upload };
}

let server; let fatal = null;
try {
  await assertKeysBelongToReview();
  ok('G0', 'claves y URL corresponden solo a genesis-f5-review', REF, new URL(API).hostname.split('.')[0]);
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  ok('K0', 'paquete de F1: apunta a revisión, sin el ref de producción, sin compuertas en el entorno ni archivos .env',
    'true/false/0/0', `${bundle.hasReview}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);

  // ------------------------------------------------------------------ cuentas QA (7 perfiles + recorridos)
  const sa = await actor('COACH', 'sa');
  {
    const { error } = await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single();
    if (error) runReviewSql(`update public.users_master set role = 'SUPER_ADMIN' where id = '${sa.id}' returning id;\n`, sa.id);
  }
  const ci = await coach('IGNICION', 'ci');
  const ce = await coach('EVOLUCION', 'ce');
  const cl = await coach('ELITE', 'cl', { locale: 'en' });
  const ai = await fixtureAthlete(ci, 'IGNICION', 'ai', { goal: 'FAT_LOSS', selectedApp: 'TRAINING' });
  const ae = await fixtureAthlete(ce, 'EVOLUCION', 'ae', { goal: 'MUSCLE_GAIN' });
  const a1 = await actor('ATHLETE', 'a1');
  const al = await actor('ATHLETE', 'al', { locale: 'en' });
  const lg = await actor('ATHLETE', 'legado');
  ok('S0', 'datos QA: Super Admin, 3 coaches (Ignición, Evolución, Élite) y 5 atletas', '4/5', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  server = SERVED ? null : await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // ------------------------------------------------------------------ A. alta con MAINTENANCE y sin fotos (móvil, ES)
  const A = await onboard(a1, { code: CODES.EVOLUCION, goal: 'MAINTENANCE', vp: 'movil' });
  ok('A.1', 'selector de objetivo: los 4 códigos como valor, etiquetas en español y sin preselección',
    'MAINTENANCE,MUSCLE_GAIN,RECOMPOSITION,FAT_LOSS|Equilibrio / mantenimiento|', `${A.options.filter((o) => o.value).map((o) => o.value).join(',')}|${A.options.find((o) => o.value === 'MAINTENANCE')?.label}|${A.initial}`);
  ok('A.2', 'alta sin fotos completada por la Edge real enviando el código MAINTENANCE', '200/MAINTENANCE', `${A.status}/${A.sentGoal}`);
  const pA = await profile(a1.profileId);
  const week0A = checked(await admin.from('athlete_photos').select('front_path,side_path,back_path').eq('athlete_id', a1.profileId).eq('week_number', 0), 'semana 0 A');
  ok('A.3', 'perfil guardado con el código (sin traducir) y sin rutas de fotos', 'MAINTENANCE/true/0', `${pA.goal}/${pA.is_onboarded}/${week0A.flatMap((r) => [r.front_path, r.side_path, r.back_path]).filter(Boolean).length}`);

  // ------------------------------------------------------------------ B. alta con foto real comprimida (escritorio, EN)
  const original = readFileSync(join(PHOTOS, 'body-Discobolusi.jpg'));
  const B = await onboard(al, { code: CODES.ELITE, goal: 'FAT_LOSS', gender: 'Femenino', vp: 'escritorio', photoFile: join(PHOTOS, 'body-Discobolusi.jpg') });
  ok('B.1', 'selector en inglés con los mismos códigos', 'Fat loss while preserving muscle|FAT_LOSS', `${B.options.find((o) => o.value === 'FAT_LOSS')?.label}|${B.sentGoal}`);
  const objB = await objectHeader(B.upload.path);
  ok('B.2', 'Storage recibió la foto comprimida: tipo de contenido, extensión y bytes coherentes',
    'true', String(B.upload.status === 200 && ['image/webp', 'image/jpeg'].includes(objB.type) && objB.mimetype === objB.type && B.upload.path.endsWith(objB.type === 'image/webp' ? '.webp' : '.jpg')),
    undefined);
  results[results.length - 1].observed = redact(`${B.upload.status} · MIME en Storage ${objB.mimetype} · bytes ${objB.type} · .${B.upload.path.split('.').pop()}`);
  ok('B.3', 'objeto ≤ 1080 px de lado mayor, proporción conservada y mucho menor que el original (5,3 MB)',
    'true', String(Math.max(objB.width, objB.height) === 1080 && Math.abs(objB.width / objB.height - 3235 / 5409) < 0.01 && objB.size < original.length / 10),
    undefined);
  results[results.length - 1].observed = `${objB.width}×${objB.height}, ${Math.round(objB.size / 1024)} KB de ${Math.round(original.length / 1024)} KB`;
  const pB = await profile(al.profileId);
  const week0B = checked(await admin.from('athlete_photos').select('front_path').eq('athlete_id', al.profileId).eq('week_number', 0).single(), 'semana 0 B');
  ok('B.4', 'alta completada con la foto declarada y el objetivo FAT_LOSS', '200/FAT_LOSS/true', `${B.status}/${pB.goal}/${week0B.front_path === B.upload.path}`);

  // ------------------------------------------------------------------ C. cambio de objetivo y encuesta (coach ES escritorio, atleta ES móvil)
  {
    let c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${a1.profileId}`);
    const panel = c.page.getByTestId('goal-change-panel');
    await panel.waitFor();
    await panel.locator('summary').click();
    const current = (await c.page.getByTestId('goal-current').innerText()).trim();
    await panel.locator('textarea').fill('Revisar el objetivo tras las primeras semanas.');
    const requested = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_goal_change') && r.request().method() === 'POST' && r.request().postDataJSON()?.p_action === 'REQUEST');
    await panel.getByRole('button', { name: 'Solicitar cambio de objetivo', exact: true }).click();
    ok('C.1', 'el coach ve el objetivo vigente legible y solicita la revisión', 'Equilibrio / mantenimiento/200', `${current}/${(await requested).status()}`);
    await c.close();

    let a = await session(a1, 'movil');
    const ap = a.page.getByTestId('goal-change-panel');
    await ap.waitFor();
    const sel = await choiceControl(ap, 'goal', 'Nuevo objetivo propuesto');
    const disabled = (await choiceOptions(sel)).filter((option) => option.disabled && option.value).map((option) => option.value).join(',');
    await choose(sel, 'MUSCLE_GAIN');
    await answer(ap, 'foods', 'Alimentos que disfrutas y puedes conseguir', 'Pollo, arroz, avena, frutas');
    await answer(ap, 'allergies', 'Alergias o intolerancias (o “ninguna”)', 'Ninguna');
    // F7.4.B: las comidas ya no vienen marcadas (antes «4» por defecto); se responde ese mismo valor de forma explícita.
    await answer(ap, 'meals', 'Comidas al día', '4');
    const submitted = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_goal_change') && r.request().postDataJSON()?.p_action === 'SUBMIT');
    await send(ap, { name: 'Enviar evaluación al coach' });
    const submitBody = (await submitted).request().postDataJSON();
    ok('C.2', 'el atleta no puede proponer su mismo objetivo y envía MUSCLE_GAIN como código', 'MAINTENANCE/MUSCLE_GAIN', `${disabled}/${submitBody.p_answers?.goal}`);
    ok('C.3', 'mientras se revisa, el objetivo vigente se conserva', 'MAINTENANCE', (await profile(a1.profileId)).goal);
    await a.close();

    c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${a1.profileId}`);
    const cp = c.page.getByTestId('goal-change-panel');
    await cp.getByLabel('Indicaciones de la revisión').fill('Aprobado: ajustar rutina y nutrición en sus borradores.');
    const approved = expectResponse(c.page, (r) => r.url().includes('/rpc/genesis_goal_change') && r.request().postDataJSON()?.p_action === 'APPROVE');
    await cp.getByRole('button', { name: 'Aprobar objetivo', exact: true }).click();
    const approvedBody = await (await approved).json();
    await c.page.reload();
    await c.page.getByTestId('profile-goal').waitFor();
    const shown = (await c.page.getByTestId('profile-goal').innerText()).trim();
    ok('C.4', 'aprobación del coach: objetivo MUSCLE_GAIN, historial con el anterior y etiqueta legible en la ficha',
      'MUSCLE_GAIN/MAINTENANCE→MUSCLE_GAIN/Ganancia muscular', `${(await profile(a1.profileId)).goal}/${approvedBody.history?.[0]?.previous_goal}→${approvedBody.history?.[0]?.proposed_goal}/${shown}`);
    // Encuesta reabierta por el coach: el atleta ve el objetivo legible (no el código) y su respuesta no cambia el objetivo.
    // EVAL: «Solicitar actualización nutricional» (RESET desde la interfaz) se consolidó en «Actualizar evaluación» de General
    // (tools/review/evaluation-continuity-e2e.mjs). RESET sigue en el servidor para pestañas antiguas; aquí se usa por la RPC del
    // coach para conservar lo que prueba este paso: el atleta ve el objetivo legible y su respuesta no cambia el objetivo.
    await c.page.goto(`${APP}/coach/client/${a1.profileId}?tab=nutrition`);
    await c.page.getByTestId('survey-request-evaluation').waitFor();
    const legacyButtons = await c.page.getByRole('button', { name: /Solicitar actualización nutricional/ }).count();
    const surveyBefore = checked(await ce.client.rpc('genesis_nutrition_survey', { p_athlete: a1.profileId }), 'encuesta antes del RESET');
    const reset = await ce.client.rpc('genesis_nutrition_survey', { p_athlete: a1.profileId, p_action: 'RESET', p_revision: surveyBefore.revision });
    ok('C.5', 'el coach reabre la encuesta (RPC; en la interfaz el único canal es «Actualizar evaluación») sin tocar el objetivo', '0/true',
      `${legacyButtons}/${!reset.error && reset.data?.pending === true}`);
    await c.close();

    a = await session(a1, 'movil');
    await a.page.goto(`${APP}/client/arquitecto`);
    // Sin programa nutricional y con la rutina en NEW, El Arquitecto pide primero la recalibración heredada (capa a pantalla
    // completa). Se completa como lo haría el atleta: muestra el objetivo vigente legible y ya no lo reescribe.
    const recalibrate = a.page.getByRole('button', { name: /Iniciar Recalibración/ });
    await recalibrate.waitFor({ timeout: 30000 }).catch(() => {});
    if (await recalibrate.isVisible()) {
      const shownGoal = await a.page.getByLabel('Objetivo vigente').inputValue();
      const before = await profile(a1.profileId, 'goal,weight');
      const alertsBefore = a.alerts.length;
      await recalibrate.click();
      for (let i = 0; i < 30 && a.alerts.length === alertsBefore; i += 1) await sleep(500);
      const after = await profile(a1.profileId, 'goal,weight');
      ok('C.5b', 'recalibración heredada: objetivo legible de solo lectura y sin reescribirlo al guardar', 'Ganancia muscular/MUSCLE_GAIN→MUSCLE_GAIN',
        `${shownGoal}/${before.goal}→${after.goal}`);
    }
    const GOAL_LABEL = '¿Qué objetivo quieres acordar con tu entrenador?';
    await waitForQuestion(a.page, 'goal', GOAL_LABEL);
    const prefilled = await readAnswer(a.page, 'goal', GOAL_LABEL);
    await answer(a.page, 'activityLevel', 'Nivel de actividad habitual', 'MODERATE');
    // F7.4.B: sesiones y comidas ya no vienen marcadas (antes «3» y «4»): si no hay respuesta anterior, se responde lo mismo.
    if (!(await readAnswer(a.page, 'trainingSessions', 'Sesiones de entrenamiento por semana'))) await answer(a.page, 'trainingSessions', 'Sesiones de entrenamiento por semana', '3');
    if (!(await readAnswer(a.page, 'meals', 'Comidas al día'))) await answer(a.page, 'meals', 'Comidas al día', '4');
    const goalField = a.page.getByLabel(GOAL_LABEL);
    if (await goalField.count()) {
      const invalid = await goalField.evaluate((el) => (el.form?.noValidate ? [] : [...el.form.elements].filter((x) => !x.checkValidity()).map((x) => `${x.tagName}:${x.labels?.[0]?.innerText?.slice(0, 40) ?? x.name}:${x.validationMessage}`)));
      if (invalid.length) log('  C.6 campos no válidos antes de enviar:', invalid.join(' | '));
    }
    await a.page.screenshot({ path: join(SHOTS, 'encuesta-reabierta-movil.png'), fullPage: true });
    const saved = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_nutrition_survey') && r.request().postDataJSON()?.p_action === 'SAVE');
    await send(a.page, { name: 'Enviar respuestas al entrenador' });
    ok('C.6', 'encuesta reabierta: el objetivo aparece legible (no MUSCLE_GAIN) y la respuesta se guarda', 'Ganancia muscular/200', `${prefilled}/${(await saved).status()}`);
    ok('C.7', 'responder la encuesta no cambia el objetivo vigente', 'MUSCLE_GAIN', (await profile(a1.profileId)).goal);
    await a.close();
  }

  // ------------------------------------------------------------------ D. reevaluación sin pérdida de historial
  {
    const before = checked(await a1.client.rpc('genesis_nutrition_survey', { p_athlete: a1.profileId }), 'encuesta antes');
    const goalHistoryBefore = checked(await a1.client.rpc('genesis_goal_change', { p_athlete: a1.profileId }), 'historial antes').history;
    const ceClient = ce.client;
    const req = checked(await ceClient.rpc('genesis_protocol_reevaluation', { p_athlete: a1.profileId, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Actualizar la base nutricional.' }), 'reevaluación REQUEST');
    const a = await session(a1, 'escritorio');
    const panel = a.page.getByTestId('protocol-reevaluation-panel');
    await panel.waitFor();
    // EVAL: el atleta abre el formulario con «Revisar mi evaluación» (acción recomendada del aviso).
    await panel.getByTestId('reevaluation-review-own').click();
    // F7.4.B: el objetivo se lee igual en las dos interfaces. En la base se rellenan los obligatorios vacíos; en el cuestionario
    // de selección cada respuesta anterior aparece como «Sigue igual» y se envía tal cual, por el resumen.
    const prefilled = await readAnswer(panel, 'goal', 'Objetivo que quieres trabajar');
    if (!(await panel.locator('[data-q-field]').count())) {
      const inputs = panel.locator('textarea[required], input[required]:not([type=checkbox]):not([type=radio])');
      for (let i = 0; i < await inputs.count(); i += 1) { const el = inputs.nth(i); if (!(await el.inputValue())) await el.fill('Ninguna'); }
      const required = panel.locator('select[required]');
      for (let i = 0; i < await required.count(); i += 1) { const el = required.nth(i); if (!(await el.inputValue())) await el.selectOption({ index: 1 }); }
    }
    const sent = expectResponse(a.page, (r) => r.url().includes('/rpc/genesis_protocol_reevaluation') && r.request().postDataJSON()?.p_action === 'SUBMIT');
    await send(panel, { testId: 'reevaluation-submit' });
    const sentResponse = await sent;
    const sentBody = await sentResponse.json();
    if (!sentBody?.request?.id) {
      const shown = await panel.getByRole('alert').allInnerTexts().catch(() => []);
      throw new Error(`SUBMIT de la reevaluación sin solicitud (HTTP ${sentResponse.status()}): ${redact(JSON.stringify(sentBody)).slice(0, 400)} · interfaz: ${shown.join(' | ').slice(0, 200)}`);
    }
    await a.close();
    checked(await ceClient.rpc('genesis_protocol_reevaluation', { p_athlete: a1.profileId, p_action: 'APPROVE', p_request: sentBody.request.id, p_revision: sentBody.request.revision, p_note: 'Aprobada.' }), 'reevaluación APPROVE');
    const after = checked(await a1.client.rpc('genesis_nutrition_survey', { p_athlete: a1.profileId }), 'encuesta después');
    const goalHistoryAfter = checked(await a1.client.rpc('genesis_goal_change', { p_athlete: a1.profileId }), 'historial después').history;
    ok('D.1', 'reevaluación desde la interfaz con el objetivo legible precargado', 'Ganancia muscular/PENDING_ATHLETE', `${prefilled}/${req.request.status}`);
    ok('D.2', 'tras aprobarla: nueva revisión de encuesta, historial de objetivos intacto y objetivo sin cambios',
      `${before.latest.revision + 1}/${goalHistoryBefore.length}/MUSCLE_GAIN`, `${after.latest.revision}/${goalHistoryAfter.length}/${(await profile(a1.profileId)).goal}`);
  }

  // ------------------------------------------------------------------ E. atleta heredado («Recomposición») sin recálculo
  {
    const res = await edge(lg, { action: 'COMPLETE_ONBOARDING', code: CODES.EVOLUCION, fullName: lg.fullName, age: 34, weight: 80, height: 178, gender: 'Masculino', goal: 'Recomposición', injuries: 'Ninguna', frontPath: null, sidePath: null, backPath: null, legalAccepted: true, photosDeferred: true });
    ok('E.1', 'la interfaz anterior (texto heredado) sigue pudiendo dar de alta: Edge 200 y el texto se guarda tal cual', '200/Recomposición', `${res.status}/${(await profile(lg.profileId)).goal}`);
    const macros = { totals: { calories: 2050, protein: 150, carbs: 210, fats: 68 }, meals: [{ p: 30, c: 42, f: 17 }], weekly_calendar: [] };
    checked(await admin.from('athletes_profile').update({ custom_macros: macros, routine_status: 'APPROVED', training_plan: ROUTINE }).eq('id', lg.profileId).select('id').single(), 'plan heredado');
    const before = await profile(lg.profileId);
    const a = await session(lg, 'escritorio');
    await a.page.goto(`${APP}/client/arquitecto`);
    await a.page.getByTestId('arquitecto-kcal').waitFor();
    const kcal = (await a.page.getByTestId('arquitecto-kcal').innerText()).replace(/\D/g, '');
    const review = await a.page.getByTestId('arquitecto-macro-review').count();
    await a.close();
    const c = await session(ce, 'escritorio');
    await c.page.goto(`${APP}/coach/client/${lg.profileId}`);
    await c.page.getByTestId('profile-goal').waitFor();
    const label = (await c.page.getByTestId('profile-goal').innerText()).trim();
    const badge = await c.page.getByTestId('profile-goal-clarify').count();
    await c.page.getByTestId('goal-change-panel').locator('summary').click();
    const note = await c.page.getByTestId('goal-clarification').innerText();
    await c.page.goto(`${APP}/coach/client/${lg.profileId}?tab=nutrition`);
    await c.page.waitForTimeout(2500);
    await c.close();
    const after = await profile(lg.profileId);
    ok('E.2', 'El Arquitecto muestra el plan aprobado (2050 kcal) sin recalcular ni pedir revisión', '2050/0', `${kcal}/${review}`);
    ok('E.3', 'el coach ve el valor heredado legible, la marca «por aclarar» y cómo aclararlo', 'true', String(label.startsWith('Recomposición (Mantenimiento)') && badge === 1 && /revisión voluntaria/.test(note)), undefined);
    results[results.length - 1].observed = `${label} · insignia ${badge} · nota ${/revisión voluntaria/.test(note)}`;
    ok('E.4', 'tras abrir app, ficha y nutrición: objetivo y plan aprobados intactos', 'true', String(after.goal === 'Recomposición' && JSON.stringify(after.custom_macros) === JSON.stringify(before.custom_macros) && after.routine_status === 'APPROVED'));
  }

  // ------------------------------------------------------------------ F. Disciplina: comida y progreso recuperables (Élite, EN)
  {
    await seatProgram(al, cl, 'ELITE');
    const a = await session(al, 'movil', 'en');
    await a.page.goto(`${APP}/client/disciplina`);
    // Con el informe fotográfico cerrado, el primer campo de archivo es el de la primera comida.
    const mealInput = a.page.locator('input[type="file"]').first();
    await mealInput.waitFor({ state: 'attached' });
    const mealUpload = expectResponse(a.page, (r) => r.url().includes('/storage/v1/object/athlete_evidence/') && r.url().includes('daily_meals') && r.request().method() === 'POST', 90000);
    await mealInput.setInputFiles(join(PHOTOS, 'food-nci.jpg'));
    const meal = await mealUpload;
    const mealPath = decodeURIComponent(new URL(meal.url()).pathname.split('/object/athlete_evidence/')[1] || '');
    await a.page.waitForTimeout(2500);
    const mealShown = (await loadedEvidenceImages(a.page)).filter((i) => i.path === mealPath);
    const mealObj = await objectHeader(mealPath);
    ok('F.1', 'foto de comida: comprimida (≤ 720 px), en Storage y visible de nuevo por URL firmada',
      'true', String(meal.status() === 200 && Math.max(mealObj.width, mealObj.height) === 720 && mealObj.mimetype === mealObj.type && mealShown.length === 1 && mealShown[0].w > 0), undefined);
    results[results.length - 1].observed = `${meal.status()} ${mealObj.type} ${mealObj.width}×${mealObj.height} ${Math.round(mealObj.size / 1024)} KB · mostrada ${mealShown.map((i) => i.w).join(',')}`;
    // Informe fotográfico: las tres se preparan antes de subir ninguna.
    await a.page.getByText(t('en', 'Foto Informe para Coach')).click();
    const inputs = a.page.locator('input[type="file"]');
    await inputs.nth(0).setInputFiles(join(PHOTOS, 'body-DavidvonMi.jpg'));
    await inputs.nth(1).setInputFiles(join(PHOTOS, 'body-Discobolusi.jpg'));
    await inputs.nth(2).setInputFiles(join(PHOTOS, 'body-DavidvonMi.jpg'));
    await a.page.locator('input[type="number"][step="0.1"]').first().fill('67.5');
    const uploads = [];
    a.page.on('response', (r) => { if (r.url().includes('/storage/v1/object/athlete_evidence/') && r.request().method() === 'POST' && /\/week_\d+\//.test(r.url())) uploads.push(r.status()); });
    await a.page.locator('form').filter({ has: a.page.locator('input[type="file"]') }).locator('button[type="submit"]').click();
    for (let i = 0; i < 60 && a.alerts.length === 0; i += 1) await sleep(1000);
    await a.close();
    const rows = checked(await admin.from('athlete_photos').select('week_number,front_path,side_path,back_path,weight_recorded').eq('athlete_id', al.profileId).gt('week_number', 0), 'progreso');
    const row = rows[0] ?? {};
    const heads = [];
    for (const p of [row.front_path, row.side_path, row.back_path].filter(Boolean)) heads.push(await objectHeader(p));
    ok('F.2', 'informe de progreso: 3 fotos comprimidas (≤ 1080 px), tipo coherente y peso guardado',
      'true', String(uploads.length === 3 && uploads.every((s) => s === 200) && heads.length === 3 && heads.every((h) => Math.max(h.width, h.height) === 1080 && ['image/webp', 'image/jpeg'].includes(h.type) && h.mimetype === h.type) && Number(row.weight_recorded) === 67.5), undefined);
    results[results.length - 1].observed = `${uploads.join(',')} · ${heads.map((h) => `${h.type.slice(6)} ${h.width}×${h.height} ${Math.round(h.size / 1024)}KB`).join(' | ')} · ${row.weight_recorded}`;
    const c = await session(cl, 'escritorio', 'en');
    // La galería es una pestaña (el parámetro ?tab solo admite training y nutrition): se abre y se recorren sus semanas.
    await c.page.goto(`${APP}/coach/client/${al.profileId}`);
    await c.page.getByRole('button', { name: /^(Gallery|Galería)$/i }).click();
    await c.page.waitForTimeout(2500);
    const shown = new Set();
    const weeks = c.page.getByRole('button', { name: /^(Week|Semana) \d+/i });
    for (let i = 0; i < Math.max(1, await weeks.count()); i += 1) {
      if (await weeks.count()) await weeks.nth(i).click();
      await c.page.waitForTimeout(2500);
      for (const img of await loadedEvidenceImages(c.page)) if (img.w > 0) shown.add(img.path);
    }
    const weekCount = await weeks.count();
    const expected = [B.upload.path, row.front_path, row.side_path, row.back_path].filter(Boolean);
    await c.page.screenshot({ path: join(SHOTS, 'galeria-coach-elite-en.png') });
    await c.close();
    ok('F.3', 'el coach Élite recupera desde Storage privado la foto del alta y las 3 de progreso', 'true', String(expected.every((p) => shown.has(p))), undefined);
    results[results.length - 1].observed = `${expected.filter((p) => shown.has(p)).length}/${expected.length} esperadas cargadas (${shown.size} imágenes en total, ${weekCount} botones de semana)`;
  }

  // ------------------------------------------------------------------ G. elegibilidad: 7 perfiles × 4 apps
  {
    const APPS = { trainerPro: '/client/entrenamiento', architect: '/client/arquitecto', discipline: '/client/disciplina', hormonal: '/client/womens-performance' };
    const expected = {
      sa: [], ci: [], ce: [], cl: [],
      ai: ['trainerPro'],
      ae: ['trainerPro', 'architect'],
      al: ['trainerPro', 'architect', 'discipline', 'hormonal'],
    };
    const who = { sa, ci, ce, cl, ai, ae, al };
    const denials = ['Esta aplicación no está incluida en tu plan o no cumple las reglas de elegibilidad.', 'This application is not included in your plan or does not meet eligibility rules.',
      'Tu cuenta no tiene autorización para acceder a este recurso.', 'Your account is not authorized to access this resource.',
      'Tu rol o plan actual no permite utilizar este modo operacional.', 'Your current role or plan cannot use this operational mode.',
      'Genesis no encontró el perfil operacional Athlete requerido para esta experiencia.', 'Genesis could not find the Athlete operational profile required for this experience.'];
    for (const vp of ['escritorio', 'movil']) {
      let mismatches = 0; const notes = [];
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
          if (allowed === denied || (allowed && text.trim().length < 40)) { mismatches += 1; notes.push(`${key}${appKey}:${denied ? 'bloqueada' : 'abierta'}@${at}`); }
        }
        await s.close();
      }
      ok(`G.${vp}`, `7 perfiles × 4 apps (${vp}): acceso solo donde corresponde y bloqueo esperado en el resto`, '0', String(mismatches), mismatches === 0);
      if (notes.length) log('  discrepancias:', notes.join(' '));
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
    ok('Z', 'limpieza: 0 cuentas, perfiles, avisos, programas, fotos, diarios, audit_logs y objetos QA',
      '0/0/0/0/0/0/0/0/0', `${report.authUsers}/${report.usersMaster}/${report.profiles}/${report.notifications}/${report.programs}/${report.photos}/${report.dailyLogs}/${report.auditLogs}/${report.objectsLeft}`);
    log(`  limpieza: ${report.objectsRemoved} objetos QA borrados por la API de Storage`);
  } catch (error) {
    ok('Z', 'limpieza', 'ok', `falló: ${error.message}`, false);
  }
  const pass = results.filter((r) => r.pass).length;
  const fail = results.length - pass;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f1-hosted-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), app: SERVED ? APP : 'vite preview local', target: REF, fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F1 E2E ALOJADA ${RUN}: ${pass} PASS, ${fail} FAIL${fatal ? ' (con error fatal)' : ''}. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(fail === 0 && !fatal ? 0 : 1);
}

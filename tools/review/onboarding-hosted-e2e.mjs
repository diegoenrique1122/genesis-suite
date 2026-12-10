// Aceptación E2E del alta (F0 + corrección de fotos opcionales) en el proyecto AISLADO de revisión.
// Destino único: genesis-f5-review (https://tmavvpogmyhecocmhrtz.supabase.co). Nunca producción.
// - Claves solo en memoria (GENESIS_REVIEW_PUBLIC_KEY / GENESIS_REVIEW_ADMIN_KEY); la contraseña QA es aleatoria por corrida.
// - Toda la salida pasa por `redact` (claves, JWT, correos, UUID, contraseña y el código nominal).
// - Compila la rama candidata con las compuertas de compilación AUSENTES (VITE_TRAINER_PRO_V2_WRITE y
//   VITE_COACH_ATHLETE_INVITATIONS) y la sirve con `vite preview`; el navegador solo puede hablar con la app local y con
//   el proyecto de revisión (lo dirigido a producción se aborta y se cuenta).
// - Usa la Edge Function real `genesis-athlete-boundary`, Auth y Storage reales. No modifica RPC ni esquema.
// - Cuentas QA `qa-alta-*-<corrida>@example.com` (2 coaches, 5 atletas). Limpieza en `finally`, incluso ante error:
//   objetos de Storage por la API, avisos al Super Admin sobre los atletas QA (resource_id, sin cascada), `audit_logs`
//   de las cuentas QA (su clave se anula al borrar la cuenta) y cuentas (el resto cae en cascada). Después comprueba
//   por consulta que no queda nada. Comprobación independiente recomendada: instantánea de datos antes/después.
// Requisitos: `npm i --no-save playwright-core` y Chrome o Edge. Uso: node tools/review/onboarding-hosted-e2e.mjs
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { choose } from './questionnaire-ui.mjs';
import { linkedQuery } from '../../scripts/lab/linked-query.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const EDGE = `${API}/functions/v1/genesis-athlete-boundary`;
const PORT = 5199;
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite preview local; ver served-app.mjs.
const SERVED = servedApp();
const APP = SERVED?.origin ?? `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `alt${randomBytes(3).toString('hex')}`;
const COACH_CODE = `QAALTA${RUN.toUpperCase()}`;
const FLAGS = ['VITE_TRAINER_PRO_V2_WRITE', 'VITE_COACH_ATHLETE_INVITATIONS'];

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
const password = `${randomBytes(24).toString('base64url')}A9!`;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
if (new URL(API).hostname !== `${REF}.supabase.co`) throw new Error('Destino distinto del proyecto de revisión');

const SECRETS = [publicKey, adminKey, password, process.env.GENESIS_QA_PASSWORD].filter(Boolean);
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
    .replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/INV-[0-9A-F]{32}/g, '<código-nominal>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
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

// PNG real (64×64, RGB) generado en memoria: una foto válida para el bucket privado.
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
function png(w = 64, h = 64) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = w * 3 + 1; const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const o = y * row + 1 + x * 3; raw[o] = 180; raw[o + 1] = 90 + (y % 60); raw[o + 2] = 40 + (x % 50); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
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
  const outDir = resolve(REPO, '.lab/review-dist', `onboarding-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`Compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  const envFiles = readdirSync(REPO).filter((f) => /^\.env/.test(f));
  return { outDir, hasReview: js.includes(REF), hasForbidden: js.includes(FORBIDDEN_REF), flagsInEnv: FLAGS.filter((k) => k in env).length, envFiles: envFiles.length };
}

async function preview(outDir) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], {
    cwd: REPO, env: childEnv(), stdio: 'ignore',
  });
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(APP)).ok) return child; } catch { /* arrancando */ }
    await sleep(300);
  }
  child.kill();
  throw new Error('vite preview no respondió');
}

const sink = { blocked: new Set(), forbidden: 0, errors: [] };
async function guardedPage(browser, viewport) {
  const context = await browser.newContext({ locale: 'es-ES', viewport });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.host === SERVED?.host || url.hostname === `${REF}.supabase.co`) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  const alerts = [];
  page.on('pageerror', (e) => sink.errors.push(redact(e.message).slice(0, 200)));
  page.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });
  return { context, page, alerts };
}

async function login(page, email) {
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client)/, { timeout: 60000 });
}

const admin = createClient(API, adminKey, OPTS);
const created = { athletes: [], coaches: [], athleteProfiles: [], coachProfiles: [] };

async function actor(type, label, fullName) {
  const email = `qa-alta-${label}-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { genesis_registration_type: type, full_name: fullName },
  }), `createUser ${label}`).user;
  (type === 'COACH' ? created.coaches : created.athletes).push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: 'es' }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  const session = checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`).session;
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, token: session.access_token, profileId, fullName };
}

// El código de invitación lo asigna el Super Admin en el producto (sesión autenticada). Con la clave de servicio no se
// puede: el disparador previo private.normalize_coach_invite_codes() es SECURITY INVOKER y service_role no tiene USAGE
// sobre `private` (anterior a F0). Aquí se asigna con el rol de base de datos del CLI, enlazado y verificado a revisión.
function assignInviteCode(profileId, code) {
  const ref = readFileSync(resolve(REPO, 'supabase/.temp/project-ref'), 'utf8').trim();
  if (ref !== REF) throw new Error('El CLI no está enlazado al proyecto de revisión');
  if (!/^[0-9a-f-]{36}$/.test(profileId) || !/^[A-Z0-9]+$/.test(code)) throw new Error('Valores no válidos para el código QA');
  mkdirSync(resolve(REPO, '.lab'), { recursive: true });
  const file = resolve(REPO, '.lab', `qa-code-${RUN}.sql`);
  writeFileSync(file, `update public.coaches_profile set invite_code_evolucion = '${code}' where id = '${profileId}' returning id;\n`);
  try {
    const env = { ...process.env, SUPABASE_YES: '' };
    for (const key of Object.keys(env)) if (key.startsWith('GENESIS_')) delete env[key];
    const r = linkedQuery(file, { cwd: REPO, env });
    if (r.status !== 0 || !r.stdout.includes(profileId)) throw new Error(`código QA no asignado: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  } finally {
    rmSync(file, { force: true });
  }
}

async function edge(who, body) {
  const response = await fetch(EDGE, {
    method: 'POST',
    headers: { apikey: publicKey, Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let json = {}; try { json = await response.json(); } catch { /* sin cuerpo */ }
  return { status: response.status, body: json };
}
const onboardingBody = (who, code, extra = {}) => ({
  action: 'COMPLETE_ONBOARDING', code, fullName: who.fullName, age: 30, weight: 80, height: 175, gender: 'Masculino',
  goal: 'Ganancia Muscular', injuries: 'Ninguna', frontPath: null, sidePath: null, backPath: null, legalAccepted: true, ...extra,
});

async function authUserCount() {
  let total = 0;
  for (let page = 1; page < 50; page += 1) {
    const { users } = checked(await admin.auth.admin.listUsers({ page, perPage: 200 }), 'listUsers');
    total += users.length;
    if (users.length < 200) break;
  }
  return total;
}

const profileOf = async (userId) => checked(await admin.from('athletes_profile').select('id,coach_id,is_onboarded,b2c_plan,full_name').eq('user_id', userId).single(), 'perfil');
const programsOf = async (pid) => checked(await admin.from('athlete_programs').select('coach_id,package_tier,status').eq('athlete_id', pid), 'programas');
const week0Of = async (pid) => checked(await admin.from('athlete_photos').select('front_path,side_path,back_path,weight_recorded').eq('athlete_id', pid).eq('week_number', 0), 'fotos semana 0');

async function evidenceObjects(pid) {
  const paths = [];
  for (const view of ['front', 'side', 'back']) {
    const { data, error } = await admin.storage.from('athlete_evidence').list(`${pid}/week_0/${view}`, { limit: 100 });
    if (error) throw new Error(`listar objetos: ${error.message}`);
    for (const o of data ?? []) if (o.id) paths.push(`${pid}/week_0/${view}/${o.name}`);
  }
  return paths;
}

async function cleanup() {
  const report = {};
  let removed = 0;
  for (const pid of created.athleteProfiles) {
    const paths = await evidenceObjects(pid);
    if (paths.length) { checked(await admin.storage.from('athlete_evidence').remove(paths), 'borrar objetos QA'); removed += paths.length; }
  }
  report.objectsRemoved = removed;
  const users = [...created.athletes, ...created.coaches];
  // El alta también avisa al Super Admin (genesis_athlete_complete_onboarding, resource_id = atleta): no cae en cascada.
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'borrar avisos sobre atletas QA');
  if (users.length) checked(await admin.from('audit_logs').delete().in('user_id', users), 'borrar audit_logs QA');
  for (const id of [...created.athletes, ...created.coaches]) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) log('borrado de cuenta QA falló:', error.message);
  }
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
  report.preferences = await countOf('user_preferences', 'user_id', users);
  report.notifications = (await countOf('system_notifications', 'recipient_id', users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles));
  report.programs = await countOf('athlete_programs', 'athlete_id', created.athleteProfiles);
  report.photos = await countOf('athlete_photos', 'athlete_id', created.athleteProfiles);
  report.invitations = await countOf('coach_athlete_invitations', 'coach_id', created.coachProfiles);
  report.drafts = await countOf('athlete_onboarding_drafts', 'user_id', users);
  report.auditLogs = await countOf('audit_logs', 'user_id', users);
  let objectsLeft = 0;
  for (const pid of created.athleteProfiles) objectsLeft += (await evidenceObjects(pid)).length;
  report.objectsLeft = objectsLeft;
  return report;
}

let browser; let server; let baselineUsers = null; let fatal = null;
try {
  await assertKeysBelongToReview();
  ok('G0', 'claves y URL corresponden solo a genesis-f5-review', REF, new URL(API).hostname.split('.')[0]);
  baselineUsers = await authUserCount();

  // ---------- Paquete candidato (compuertas ausentes) ----------
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  ok('K0', 'paquete candidato: apunta a revisión, sin el ref de producción, sin compuertas en el entorno de compilación ni archivos .env',
    'true/false/0/0', `${bundle.hasReview}/${bundle.hasForbidden}/${bundle.flagsInEnv}/${bundle.envFiles}`);
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);

  // ---------- Datos QA ----------
  const coach = await actor('COACH', 'coach', `QA Alta Coach ${RUN}`);
  const foreignCoach = await actor('COACH', 'coach-ajeno', `QA Alta Coach Ajeno ${RUN}`);
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'EVOLUCION', subscription_tier: 'EVOLUCION' }).eq('id', coach.profileId).select('id').single(), 'plan coach');
  assignInviteCode(coach.profileId, COACH_CODE);
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'EVOLUCION', subscription_tier: 'EVOLUCION' }).eq('id', foreignCoach.profileId).select('id').single(), 'plan coach ajeno');
  const zero = await actor('ATHLETE', 'cero', `QA Alta Cero ${RUN}`);
  const onePhoto = await actor('ATHLETE', 'foto', `QA Alta Foto ${RUN}`);
  const intruder = await actor('ATHLETE', 'ajena', `QA Alta Ajena ${RUN}`);
  const nominal = await actor('ATHLETE', 'nominal', `QA Alta Nominal ${RUN}`);
  const reuse = await actor('ATHLETE', 'reuso', `QA Alta Reuso ${RUN}`);
  ok('S0', 'datos QA: 2 coaches Evolución (uno con código propio) y 5 atletas sin alta', '2/5', `${created.coaches.length}/${created.athletes.length}`);

  server = SERVED ? null : await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  const photoFile = resolve(REPO, '.lab/review-dist', `qa-frente-${RUN}.png`);
  // En modo servido no hay compilación local que cree .lab/review-dist.
  mkdirSync(resolve(REPO, '.lab/review-dist'), { recursive: true });
  writeFileSync(photoFile, png());

  // Alta real por la interfaz: código del coach, datos, fotos (0 o 1) y términos.
  async function onboardInBrowser(who, { photo = false } = {}) {
    const { context, page, alerts } = await guardedPage(browser, { width: 430, height: 1400 });
    await login(page, who.email);
    await page.waitForURL(/\/client\/onboarding/, { timeout: 60000 });
    await page.getByPlaceholder('Ej: PRO-123456').fill(COACH_CODE);
    await page.getByPlaceholder('Nombre y Apellido').fill(who.fullName);
    await page.getByPlaceholder('25', { exact: true }).fill('30');
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByPlaceholder('70.5', { exact: true }).waitFor({ timeout: 30000 });
    await page.getByPlaceholder('70.5', { exact: true }).fill('80');
    await page.getByPlaceholder('175', { exact: true }).fill('175');
    // F1: el objetivo ya no viene preseleccionado; se elige uno de los cuatro códigos.
    await choose(page.getByTestId('onboarding-goal'), 'MUSCLE_GAIN');
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByTestId('defer-onboarding-photos').waitFor({ timeout: 30000 });
    let upload = null;
    if (photo) {
      const uploadResponse = page.waitForResponse((r) => r.url().includes('/storage/v1/object/athlete_evidence/') && r.request().method() === 'POST', { timeout: 60000 });
      const draftSaved = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.draft?.frontPath, { timeout: 60000 });
      await page.locator('input[type="file"]').first().setInputFiles(photoFile);
      const up = await uploadResponse;
      upload = { status: up.status(), path: decodeURIComponent(new URL(up.url()).pathname.split('/object/athlete_evidence/')[1] || '') };
      await draftSaved;
      await page.getByText('Cargada', { exact: true }).first().waitFor({ timeout: 30000 });
    }
    await page.getByTestId('defer-onboarding-photos').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 15000 });
    await dialog.getByRole('button', { name: photo ? 'Continuar con estas fotos' : 'Continuar sin fotos', exact: true }).click();
    const note = (await page.getByRole('note').first().innerText({ timeout: 15000 })).trim();
    await page.locator('label:has(input[type=checkbox])').click();
    const completeResponse = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'COMPLETE_ONBOARDING', { timeout: 60000 });
    await page.getByRole('button', { name: 'Firmar y Acceder', exact: true }).click();
    const response = await completeResponse;
    const request = response.request().postDataJSON();
    let body = {}; try { body = await response.json(); } catch { /* sin cuerpo */ }
    await page.waitForURL(/\/client$/, { timeout: 60000 });
    await context.close();
    return { note, request, status: response.status(), body, upload, alerts };
  }

  // ---------- 1. Alta desde el navegador omitiendo las fotos ----------
  const r0 = await onboardInBrowser(zero);
  ok('A0.1', 'navegador: alta omitiendo fotos (aviso «0/3», photosDeferred, 3 rutas nulas, 200 OK, plan Evolución)',
    'true/true/null,null,null/200/true/EVOLUCION',
    `${/Fotos iniciales: 0\/3/.test(r0.note)}/${r0.request.photosDeferred}/${r0.request.frontPath},${r0.request.sidePath},${r0.request.backPath}/${r0.status}/${r0.body.ok}/${r0.body.athlete_plan}`);
  const p0 = await profileOf(zero.id);
  const own0 = checked(await zero.client.from('athletes_profile').select('is_onboarded,coach_id').eq('user_id', zero.id), 'perfil propio');
  const prog0 = await programsOf(p0.id);
  const w0 = await week0Of(p0.id);
  ok('A0.2', 'perfil confirmado (también por la sesión del atleta), asignado al coach con plan Evolución, en Sala de Espera (sin programa hasta que el coach lo active) y semana 0 con peso y sin rutas',
    'true/true/true/EVOLUCION/0/1:80:null,null,null',
    `${p0.is_onboarded}/${own0[0]?.is_onboarded === true && own0[0]?.coach_id === coach.profileId}/${p0.coach_id === coach.profileId}/${p0.b2c_plan}/${prog0.length}/${w0.length}:${w0[0]?.weight_recorded}:${w0[0]?.front_path},${w0[0]?.side_path},${w0[0]?.back_path}`);

  // ---------- 2. Alta aportando una foto válida ----------
  const r1 = await onboardInBrowser(onePhoto, { photo: true });
  const ownFolder = `${onePhoto.profileId}/week_0/front/`;
  ok('A1.1', 'navegador: foto subida a la carpeta propia (Storage 200) y alta con esa foto (aviso «1/3», 200 OK)',
    'true/true/true/null,null/200/true',
    `${r1.upload?.status === 200}/${r1.upload?.path?.startsWith(ownFolder)}/${/Fotos iniciales: 1\/3/.test(r1.note) && r1.request.frontPath === r1.upload?.path}/${r1.request.sidePath},${r1.request.backPath}/${r1.status}/${r1.body.ok}`);
  const p1 = await profileOf(onePhoto.id);
  const w1 = await week0Of(p1.id);
  const objects1 = await evidenceObjects(p1.id);
  ok('A1.2', 'semana 0 con la ruta de la foto propia y el objeto presente en el bucket privado; perfil asignado',
    'true/null,null/1/true', `${w1[0]?.front_path === r1.upload?.path}/${w1[0]?.side_path},${w1[0]?.back_path}/${objects1.length}/${p1.is_onboarded && p1.coach_id === coach.profileId}`);
  const photoPath = r1.upload?.path;

  // ---------- 3. Fotos ajenas ----------
  const intrusion = await intruder.client.storage.from('athlete_evidence').upload(`${onePhoto.profileId}/week_0/front/qa-ajena-${RUN}.png`, png(), { contentType: 'image/png' });
  const signedByIntruder = await intruder.client.storage.from('athlete_evidence').createSignedUrl(photoPath, 60);
  const downloadByIntruder = await intruder.client.storage.from('athlete_evidence').download(photoPath);
  ok('F.1', 'Storage: otro atleta no puede subir a la carpeta ajena, ni firmar ni descargar la foto ajena', 'true/true/true',
    `${Boolean(intrusion.error)}/${Boolean(signedByIntruder.error || !signedByIntruder.data?.signedUrl)}/${Boolean(downloadByIntruder.error)}`);
  const foreignAttempt = await edge(intruder, onboardingBody(intruder, COACH_CODE, { frontPath: photoPath, photosDeferred: true }));
  const pIntruder = await profileOf(intruder.id);
  ok('F.2', 'Edge real: alta declarando la foto de otro atleta rechazada (400 FRONT_PHOTO_PATH_OWNERSHIP_INVALID), sin alta ni programa',
    '400/FRONT_PHOTO_PATH_OWNERSHIP_INVALID/false/0', `${foreignAttempt.status}/${foreignAttempt.body.code}/${pIntruder.is_onboarded}/${(await programsOf(pIntruder.id)).length}`);
  const foreignProfiles = checked(await foreignCoach.client.from('athletes_profile').select('id').in('id', [p0.id, p1.id]), 'coach ajeno perfiles');
  const foreignSigned = await foreignCoach.client.storage.from('athlete_evidence').createSignedUrl(photoPath, 60);
  const foreignNotices = checked(await foreignCoach.client.from('system_notifications').select('id'), 'coach ajeno avisos');
  ok('F.3', 'coach ajeno: 0 perfiles, sin acceso a la foto y sin avisos', '0/true/0',
    `${foreignProfiles.length}/${Boolean(foreignSigned.error || !foreignSigned.data?.signedUrl)}/${foreignNotices.length}`);

  // ---------- 4. Invitación nominal y reutilización ----------
  const invitation = checked(await coach.client.rpc('genesis_coach_create_athlete_invitation', { p_email: nominal.email, p_package_tier: 'EVOLUCION' }), 'crear invitación nominal');
  SECRETS.push(invitation.code);
  ok('I.1', 'el coach crea una invitación nominal por su RPC (sin la compuerta de interfaz): PENDING, Evolución', 'PENDING/EVOLUCION/true',
    `${invitation.status}/${invitation.package_tier}/${/^INV-[0-9A-F]{32}$/.test(invitation.code)}`);
  const resolved = await edge(nominal, { action: 'RESOLVE_COACH_INVITE', code: invitation.code });
  const accepted = await edge(nominal, onboardingBody(nominal, invitation.code, { photosDeferred: true }));
  const invRow = checked(await admin.from('coach_athlete_invitations').select('status').eq('id', invitation.id).single(), 'invitación');
  const pN = await profileOf(nominal.id);
  ok('I.2', 'Edge real: el invitado resuelve y completa el alta sin fotos; invitación ACCEPTED; asignado al coach',
    '200/200/EVOLUCION/ACCEPTED/true', `${resolved.status}/${accepted.status}/${accepted.body.athlete_plan}/${invRow.status}/${pN.is_onboarded && pN.coach_id === coach.profileId}`);

  {
    const { context, page, alerts } = await guardedPage(browser, { width: 430, height: 1400 });
    await login(page, reuse.email);
    await page.waitForURL(/\/client\/onboarding/, { timeout: 60000 });
    await page.getByPlaceholder('Ej: PRO-123456').fill(invitation.code);
    await page.getByPlaceholder('Nombre y Apellido').fill(reuse.fullName);
    await page.getByPlaceholder('25', { exact: true }).fill('30');
    const resolveResponse = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'RESOLVE_COACH_INVITE', { timeout: 60000 });
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    const res = await resolveResponse;
    let code = ''; try { code = (await res.json()).code; } catch { /* sin cuerpo */ }
    for (let i = 0; i < 40 && !alerts.length; i += 1) await sleep(250);
    const stayed = (await page.getByPlaceholder('Ej: PRO-123456').count()) === 1 && (await page.getByPlaceholder('70.5', { exact: true }).count()) === 0;
    ok('I.3', 'navegador: otra cuenta con el código nominal ya usado recibe el rechazo y no avanza del paso 1', 'true/true/true',
      `${res.status() >= 400}/${alerts.some((m) => /Error/.test(m))}/${stayed}`);
    log(`  rechazo observado en la interfaz: HTTP ${res.status()} ${code}`);
    await context.close();
  }
  const reused = await edge(reuse, onboardingBody(reuse, invitation.code, { photosDeferred: true }));
  const pReuse = await profileOf(reuse.id);
  ok('I.4', 'Edge real: completar el alta con la invitación ya consumida se rechaza (404 INVALID_OR_UNAUTHORIZED_INVITE_CODE), sin alta',
    '404/INVALID_OR_UNAUTHORIZED_INVITE_CODE/false', `${reused.status}/${reused.body.code}/${pReuse.is_onboarded}`);

  // ---------- 5. Lo que ve el coach ----------
  {
    const { context, page } = await guardedPage(browser, { width: 1280, height: 1600 });
    await login(page, coach.email);
    await page.waitForURL(/\/coach/, { timeout: 60000 });
    await page.getByRole('button', { name: 'Abrir notificaciones' }).first().waitFor({ timeout: 45000 });
    ok('C.0', 'panel del coach sin «Invitar atleta» (compuerta de invitaciones apagada en el paquete)', '0', String(await page.getByText('Invitar atleta', { exact: true }).count()));
    await page.getByRole('button', { name: 'Abrir notificaciones' }).first().click();
    const panel = page.getByRole('dialog', { name: 'Centro de notificaciones' });
    await panel.getByText(/completó su alta/).first().waitFor({ timeout: 45000 });
    const panelText = await panel.innerText();
    const line = (who, n) => new RegExp(`${esc(who.fullName)} completó su alta\\. Fotos iniciales registradas: ${n}/3`).test(panelText);
    ok('C.1', 'navegador: el coach recibe 3 avisos legibles con el número real de fotos (0/3, 1/3, 0/3) y sin texto mal codificado',
      '3/true/true/true/false', `${(panelText.match(/Nuevo atleta/g) || []).length}/${line(zero, 0)}/${line(onePhoto, 1)}/${line(nominal, 0)}/${/[ÂÃ]/.test(panelText)}`);
    await panel.getByRole('button', { name: 'Cerrar notificaciones' }).click();
    const titles = checked(await coach.client.from('system_notifications').select('title,type').eq('recipient_id', coach.id), 'avisos coach');
    ok('C.2', 'avisos en la base vistos por el coach: 3 NEW_ATHLETE con título «¡Nuevo Atleta…» bien codificado', '3/3/0',
      `${titles.filter((t) => t.type === 'NEW_ATHLETE').length}/${titles.filter((t) => t.title?.startsWith('¡Nuevo Atleta')).length}/${titles.filter((t) => /[ÂÃ]/.test(t.title || '')).length}`);
    await page.getByRole('button', { name: 'Seguimiento', exact: true }).first().click();
    const inRoster = async (who) => (await page.getByRole('button', { name: new RegExp(`${esc(who.fullName)}.*Ver estadísticas e historial`) }).count()) > 0;
    await page.getByRole('button', { name: new RegExp(`${esc(zero.fullName)}.*Ver estadísticas e historial`) }).first().waitFor({ timeout: 45000 });
    ok('C.3', 'navegador: roster del coach con los 3 atletas dados de alta y sin los rechazados', 'true/true/true/false/false',
      `${await inRoster(zero)}/${await inRoster(onePhoto)}/${await inRoster(nominal)}/${await inRoster(intruder)}/${await inRoster(reuse)}`);

    // Ficha del atleta desde el roster (Seguimiento → General), como lo hace el coach.
    const openFromRoster = async (who) => {
      await page.goto(`${APP}/coach`);
      await page.getByRole('button', { name: 'Seguimiento', exact: true }).first().click();
      const entry = page.getByRole('button', { name: new RegExp(`${esc(who.fullName)}.*Ver estadísticas e historial`) }).first();
      await entry.waitFor({ timeout: 45000 });
      await entry.click();
      await page.waitForURL(/tab=overview/, { timeout: 45000 });
      // En `main` (2eb55d3) las estadísticas viven en «Historial»; el conteo de fotos iniciales y el programa, en «General».
      await page.getByTestId('initial-photo-count').waitFor({ timeout: 30000 });
      // El contador se muestra como «N/3 vistas registradas»; se compara la fracción.
      const text = (await page.getByTestId('initial-photo-count').innerText()).trim();
      return text.match(/^\d\/3/)?.[0] ?? text;
    };
    const count1 = await openFromRoster(onePhoto);
    await page.getByRole('button', { name: 'Galería', exact: true }).click();
    const front = page.locator('img[alt="Frente"]').first();
    await front.waitFor({ timeout: 30000 });
    await page.waitForFunction(() => { const img = document.querySelector('img[alt="Frente"]'); return img && img.complete && img.naturalWidth > 0; }, null, { timeout: 30000 });
    const width = await front.evaluate((img) => img.naturalWidth);
    ok('C.4', 'ficha del atleta con 1 foto: «1/3», la foto de frente se carga (64 px) y perfil y espalda sin foto', '1/3/64/true/true',
      `${count1}/${width}/${await page.getByText('Sin foto de perfil', { exact: true }).isVisible()}/${await page.getByText('Sin foto de espalda', { exact: true }).isVisible()}`);
    const count0 = await openFromRoster(zero);
    // Asignación completa: el coach activa el programa desde la ficha (aquí aplica el tope de F0).
    await page.getByTestId('coach-capacity').waitFor({ timeout: 30000 });
    const capacityBefore = (await page.getByTestId('coach-capacity').innerText()).replace(/\s+/g, ' ');
    const offered = `${await page.locator('option[value="IGNICION"]').count() > 0}/${await page.locator('option[value="EVOLUCION"]').count() > 0}/${await page.locator('option[value="ELITE"]').count()}`;
    const activation = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/genesis_coach_activate_athlete_program'), { timeout: 60000 });
    await page.getByTestId('program-activate').click();
    const activated = await activation;
    await page.getByTestId('program-status').waitFor({ timeout: 45000 });
    const status = await page.getByTestId('program-status').getAttribute('data-state');
    const prog0After = await programsOf(p0.id);
    ok('C.5a', 'navegador: el coach activa el programa desde la ficha (capacidad «0 / 15», solo planes vendibles sin Élite, RPC 200, «Vigente», programa Evolución activo)',
      'true/true/true/0/200/active/1:EVOLUCION:ACTIVE',
      `${/0 \/ 15/.test(capacityBefore)}/${offered}/${activated.status()}/${status}/${prog0After.length}:${prog0After[0]?.package_tier}:${prog0After[0]?.status}`);
    await page.getByRole('button', { name: 'Galería', exact: true }).click();
    await page.getByText('Sin foto de frente', { exact: true }).waitFor({ timeout: 30000 });
    ok('C.5', 'ficha del atleta sin fotos: «0/3» y las tres vistas sin foto', '0/3/true/true/true',
      `${count0}/${await page.getByText('Sin foto de frente', { exact: true }).isVisible()}/${await page.getByText('Sin foto de perfil', { exact: true }).isVisible()}/${await page.getByText('Sin foto de espalda', { exact: true }).isVisible()}`);
    await context.close();
  }
  const capacity = checked(await coach.client.rpc('genesis_coach_athlete_capacity'), 'capacidad');
  ok('C.6', 'límite por plan tras activar: Evolución 1 de 15 activos (14 libres); las altas en Sala de Espera no consumen plaza', 'EVOLUCION/15/1/14', `${capacity.plan}/${capacity.limit}/${capacity.active}/${capacity.available}`);
  const eliteAttempt = await coach.client.rpc('genesis_coach_activate_athlete_program', {
    p_athlete_id: p1.id, p_package_tier: 'ELITE', p_service_focus: 'BOTH', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString(),
  });
  ok('C.7', 'servidor: un coach Evolución no puede activar un programa Élite (rechazo y sin programa)', 'true/0',
    `${Boolean(eliteAttempt.error)}/${(await programsOf(p1.id)).length}`);
  log(`  rechazo Élite observado: ${eliteAttempt.error?.message ?? '—'}`);

  // ---------- 6. Trainer Pro en el paquete candidato: escritura v1 (compuerta V2 apagada) ----------
  const ex = (name, sets) => ({ name, muscle: 'QA', sets, reps: '8-10', rir: 2, restSets: '90s' });
  const plan = [1, 2, 3, 4, 5, 6].map((day) => ({ day, title: `Rutina QA Alta D${day}`, exercises: [ex('Press de Banca', 3), ex('Remo con Barra', 2)] }));
  try {
    checked(await admin.from('athletes_profile').update({ training_plan: plan, routine_status: 'APPROVED' }).eq('id', p0.id).select('id').single(), 'rutina QA');
    const { context, page } = await guardedPage(browser, { width: 430, height: 1900 });
    await login(page, zero.email);
    await page.goto(`${APP}/client/entrenamiento`);
    const loaded = await page.locator('input[aria-label="Press de Banca serie 1 peso"]').waitFor({ timeout: 45000 }).then(() => true, () => false);
    const controls = `${await page.locator('button[aria-label$=" omitir"]').count()}/${await page.locator('button[aria-label$="omitir series restantes"]').count()}/${await page.locator('button[aria-label$="hice otro ejercicio"]').count()}`;
    ok('T.1', 'Trainer Pro (atleta Evolución) en el paquete candidato: modo v1, sin omitir, omitir restantes ni sustituciones', 'true/0/0/0', `${loaded}/${controls}`);
    await context.close();
  } catch (error) {
    ok('T.1', 'Trainer Pro (atleta Evolución) en el paquete candidato: modo v1', 'sin error', redact(error.message).slice(0, 200));
  }

  ok('N0', 'red: 0 peticiones al proyecto de producción', '0', String(sink.forbidden));
  ok('N1', 'sin errores de página', '0', String(sink.errors.length));
  if (sink.errors.length) log('  errores:', sink.errors.slice(0, 3).join(' || '));
} catch (error) {
  fatal = redact(error?.stack || error?.message || error).slice(0, 800);
  log('ERROR:', fatal);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { server?.kill(); } catch { /* sin acción */ }
  try {
    const left = await cleanup();
    const total = baselineUsers === null ? null : await authUserCount();
    log(`  limpieza: ${left.objectsRemoved} objetos QA borrados por la API de Storage`);
    ok('Z', 'limpieza: 0 cuentas, usuarios, perfiles, preferencias, avisos, programas, fotos, invitaciones, borradores, audit_logs y objetos QA; total de cuentas igual al inicial',
      `0/0/0/0/0/0/0/0/0/0/0/${baselineUsers}`,
      `${left.authUsers}/${left.usersMaster}/${left.profiles}/${left.preferences}/${left.notifications}/${left.programs}/${left.photos}/${left.invitations}/${left.drafts}/${left.auditLogs}/${left.objectsLeft}/${total}`);
  } catch (error) { ok('Z', 'limpieza', 'sin error', redact(error.message)); }
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  const dir = resolve(REPO, '.lab/review-evidence');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `onboarding-hosted-${RUN}.json`);
  writeFileSync(file, `${JSON.stringify({ run: RUN, target: REF, date: new Date().toISOString(), results, fatal, blockedHosts: [...sink.blocked] }, null, 2)}\n`);
  log(`RESUMEN ALTA E2E ALOJADA ${RUN}: ${passed} PASS, ${failed} FAIL${fatal ? ', con error' : ''}. Evidencia: .lab/review-evidence/onboarding-hosted-${RUN}.json`);
  process.exitCode = failed === 0 && !fatal ? 0 : 1;
  setTimeout(() => process.exit(), 1500).unref();
}

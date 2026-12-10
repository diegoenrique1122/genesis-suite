// F8 · Publicación · ensayo de las dos interfaces en la COPIA RESTAURADA de producción (genesis-restore). Nunca producción.
//   GENESIS_LAB=genesis-restore node tools/review/f8-window-compat.mjs --old-app-dir <copia en el commit servido> \
//     --old-commit <sha servido> --candidate <sha del PR> --expected <expected-fingerprint-f8.json>
// Requisitos:
//   - la copia con el lote F8 aplicado por el ensayo (huella = after_all de --expected), F8 apagada, sin campañas ni cola, y el
//     procesamiento de borradores de F7.6 ENCENDIDO, como en producción;
//   - las funciones servidas en otra terminal (f8-email-e2e.mjs --prepare las copia todas en .lab/restore/supabase/functions):
//     npx supabase functions serve --workdir .lab/restore --no-verify-jwt --env-file <archivo fuera del repo>
// Las dos interfaces se compilan contra la API de la copia (sin compuertas) y se sirven con vite preview. Cuentas
// qa-f8w-<etiqueta>-<corrida>@example.com creadas por la API de administración de la copia; al final se borran con lo suyo.
// Recorrido:
//   G  servidor e interfaces exactos, F8 apagada y F7.6 encendida; secretos del disparo de F7.6 solo en el Vault de la copia.
//   O y N  la MISMA comprobación en la interfaz servida (O) y en la candidata (N), cada una con su atleta: encuesta enviada, los
//      dos borradores preparados por el cron sin navegador abierto, panel del coach, tarjeta de «Hoy» con sus dos botones,
//      aprobar la nutrición no aprueba el entrenamiento, aprobación aparte del entrenamiento, la tarjeta desaparece y la atleta
//      ve su rutina. Sin respuestas >= 400. La interfaz servida no hace ninguna llamada de F8.
//   C  Campañas en la candidata: Coach Élite y Super Admin la abren; Evolución e Ignición no la tienen (navegación, enlace
//      directo, Ctrl+K ni RPC); la audiencia del coach son SOLO sus atletas con permiso para él y la de plataforma solo coaches
//      con «Artículos y ofertas»; retirar el permiso vacía la audiencia.
//   Z  F8 siguió apagada y sin cola con su cron corriendo, red (0 peticiones a producción), secretos retirados y limpieza.
// Salida: .lab/f8/window-compat-<corrida>/ (capturas e informe; fuera de Git). Sin correos, UUID, claves ni contraseñas.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { answer, send } from './questionnaire-ui.mjs';
import { FINGERPRINT_SQL, localJson, psqlContainer, readJson } from '../release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const argValue = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const OLD_DIR = argValue('--old-app-dir') && resolve(argValue('--old-app-dir'));
const OLD_COMMIT = argValue('--old-commit');
const CANDIDATE = argValue('--candidate');
const EXPECTED = argValue('--expected');
if (!OLD_DIR || !OLD_COMMIT || !CANDIDATE || !EXPECTED) {
  throw new Error('uso: --old-app-dir <copia> --old-commit <sha> --candidate <sha> --expected <huellas esperadas>');
}
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-restore') throw new Error('solo sobre la copia restaurada (GENESIS_LAB=genesis-restore)');
lab.assertLocalTarget();
const CONTAINER = lab.F0_LAB.container;
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const KONG = 'http://supabase_kong_genesis-restore:8000';
const JOB = 'genesis-program-drafts-every-minute';
const F8_JOB = 'genesis-email-every-minute';
const F8_CALL = /genesis_email_(studio|consents)|functions\/v1\/genesis-email/;
const SECRET_NAMES = ['genesis_program_drafts_url', 'genesis_program_drafts_key'];
const UIS = { old: { port: 5199, name: 'servida' }, new: { port: 5198, name: 'candidata' } };
const appOf = (ui) => `http://127.0.0.1:${UIS[ui].port}`;
const TZ = 'America/Bogota';
const WAIT_MS = Number(process.env.F8W_WAIT_MS ?? 240000);
const RUN = `f8w${randomBytes(3).toString('hex')}`;
const OUT = resolve(REPO, '.lab/f8', `window-compat-${RUN}`);
mkdirSync(OUT, { recursive: true });
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };

const env = (() => {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${lab.F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) throw new Error('supabase status falló');
  const out = {};
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  if (out.API_URL !== `http://127.0.0.1:${lab.F0_LAB.api}`) throw new Error('API local inesperada');
  for (const key of ['ANON_KEY', 'SERVICE_ROLE_KEY', 'SECRET_KEY']) if (!out[key]) throw new Error(`falta ${key} en el estado local`);
  return out;
})();
const API = env.API_URL;
const API_HOST = new URL(API);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [env.ANON_KEY, env.SERVICE_ROLE_KEY, env.SECRET_KEY, env.PUBLISHABLE_KEY, password].filter(Boolean);
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message ?? result.error.code}`); return result.data; };
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass: Boolean(pass) });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const step = async (id, desc, fn) => {
  try { await fn(); } catch (e) { ok(id, desc, 'sin error', `ERROR ${String(e?.message ?? e).split('\n')[0].slice(0, 220)}`, false); }
};
process.on('unhandledRejection', (error) => log(`aviso: rechazo no gestionado (${String(error?.message ?? error).split('\n')[0].slice(0, 160)})`));

// ------------------------------------------------------------------------------------------------- SQL en la copia
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
function sql(text) {
  const r = psqlContainer(CONTAINER, text, { single: false });
  if (r.status !== 0) throw new Error(`SQL en la copia falló: ${redact(r.stderr).trim().slice(0, 400)}`);
  return r.stdout.trim();
}
const sqlJson = (text) => JSON.parse(sql(text).split('\n').filter(Boolean).pop());
const f8State = () => sqlJson(`select json_build_object('enabled', (select processing_enabled from private.email_settings where id),
  'mode', (select delivery_mode from private.email_settings where id), 'rules', (select count(*) from private.email_rules where enabled),
  'campaigns', (select count(*) from private.email_campaigns), 'outbox', (select count(*) from private.email_outbox),
  'events', (select count(*) from private.email_events))::text`);
const f8Text = (s) => `${s.enabled}/${s.mode}/${s.rules}/${s.campaigns}/${s.outbox}/${s.events}`;

// ------------------------------------------------------------------------------------------- paquetes y servidores
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' }).stdout.trim();
function childEnv() {
  const out = { ...process.env };
  for (const key of Object.keys(out)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete out[key];
  out.VITE_SUPABASE_URL = API;
  out.VITE_SUPABASE_ANON_KEY = env.ANON_KEY;
  return out;
}
function build(ui, dir) {
  const outDir = resolve(REPO, '.lab/review-dist', `${RUN}-${ui}`);
  const r = spawnSync(process.execPath, [join(dir, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: dir, env: childEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`compilación ${UIS[ui].name}: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  const secretLike = /sb_secret_[A-Za-z0-9_-]{10,}/.test(js) || /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS/.test(js);
  const gates = (js.match(/VITE_TRAINER_PRO_V2_WRITE:"true"|VITE_COACH_ATHLETE_INVITATIONS:"true"/g) || []).length;
  return { outDir, lab: js.includes(API_HOST.host), forbidden: js.includes(FORBIDDEN_REF), secretLike, gates };
}
async function preview(ui, dir, outDir) {
  const child = spawn(process.execPath, [join(dir, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(UIS[ui].port), '--strictPort', '--outDir', outDir], { cwd: dir, env: childEnv(), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(appOf(ui))).ok) return child; } catch { /* arrancando */ } await sleep(300); }
  child.kill();
  throw new Error(`vite preview (${UIS[ui].name}) no respondió`);
}

// ------------------------------------------------------------------------------------------------------ cuentas QA
const admin = createClient(API, env.SERVICE_ROLE_KEY, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-f8w-${label}-${RUN}@example.com`;
  const fullName = `QA F8W ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, env.ANON_KEY, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, profileId, fullName, label, locale };
}
async function athlete(c, plan, label) {
  const a = await actor('ATHLETE', label);
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan, full_name: a.fullName, age: 31, weight: 78, height: 178, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, routine_status: 'NEW', training_plan: null,
  }).eq('id', a.profileId).select('id').single(), `alta ${label}`);
  return a;
}
const activate = async (c, a) => checked(await c.client.rpc('genesis_coach_activate_athlete_program', {
  p_athlete_id: a.profileId, p_package_tier: 'ELITE', p_service_focus: 'BOTH', p_duration_value: 8, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString(),
}), `activar programa ${a.label}`);
const SURVEY = { goal: 'Ganar músculo', foods: 'pollo, arroz, avena, huevo, plátano, yogur', allergies: 'Ninguna', avoid: '', schedule: '',
  meals: '3', activityLevel: 'MODERATE', trainingSessions: '4' };
const SURVEY_LABELS = {
  goal: '¿Qué objetivo quieres acordar con tu entrenador?', foods: 'Alimentos que disfrutas y puedes conseguir', allergies: 'Alergias o intolerancias',
  avoid: 'Alimentos que prefieres evitar', activityLevel: 'Nivel de actividad habitual', trainingSessions: 'Sesiones de entrenamiento por semana',
  meals: 'Comidas al día', schedule: 'Horarios, presupuesto y tiempo disponible para cocinar',
};
async function trainingAnswers(c, a) {
  const rpc = (who, args) => who.client.rpc('genesis_protocol_reevaluation', { p_athlete: a.profileId, ...args });
  const requested = checked(await rpc(c, { p_action: 'REQUEST', p_scopes: ['TRAINING'], p_note: 'F8 ventana: datos de entrenamiento' }), `REQUEST ${a.label}`);
  const submitted = checked(await rpc(a, { p_action: 'SUBMIT', p_request: requested.request.id, p_revision: requested.request.revision,
    p_answers: { training: { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo', limitations: '' } } }), `SUBMIT ${a.label}`);
  return checked(await rpc(c, { p_action: 'APPROVE', p_request: submitted.request.id, p_revision: submitted.request.revision, p_note: 'Aprobada (F8 ventana)' }), `APPROVE ${a.label}`);
}
const draftsRead = async (c, a) => checked(await c.client.rpc('genesis_program_drafts', { p_action: 'READ', p_athlete: a.profileId, p_payload: {} }), `READ ${a.label}`);
const stateOf = (read, service) => read?.services?.find((s) => s.service === service)?.state ?? null;
async function waitFor(c, a, wanted) {
  const started = Date.now();
  let read = null;
  while (Date.now() - started < WAIT_MS) {
    read = await draftsRead(c, a);
    if (Object.entries(wanted).every(([s, w]) => stateOf(read, s) === w)) return { read, ms: Date.now() - started };
    await sleep(5000);
  }
  return { read, ms: Date.now() - started, timeout: true };
}

// ------------------------------------------------------------------------------------------------------- navegador
// La copia conserva direcciones absolutas de producción en DATOS (marca de agua de la plataforma y logo de un coach). El navegador
// las pediría como imagen: se abortan igual que todo lo demás, pero se cuentan aparte solo si la dirección es exactamente una de
// las guardadas. Cualquier otra petición a producción es un fallo.
const storedImages = new Set(JSON.parse(sql(`select coalesce(json_agg(split_part(u, '?', 1)), '[]'::json)::text from (
  select watermark_url as u from public.super_admin_settings union select brand_logo_url from public.coaches_profile) x where u like '%${FORBIDDEN_REF}%'`)));
const sink = { forbidden: 0, forbiddenPaths: new Set(), dataImages: {}, blocked: new Set(), errors: [], http: [], f8: { old: 0, new: 0 } };
let browser;
const bodyOf = (request) => { try { return request.postDataJSON(); } catch { return null; } };
const isRpc = (name, action) => (r) => r.url().includes(`/rpc/${name}`) && bodyOf(r.request())?.p_action === action;
async function session(ui, who, { vp = 'escritorio' } = {}) {
  const viewport = vp === 'movil' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 900 } };
  const context = await browser.newContext({ ...viewport, locale: 'es-ES', timezoneId: TZ, reducedMotion: 'reduce' });
  await context.addInitScript((value) => window.localStorage.setItem('genesis.preferred-locale', value), who.locale);
  const port = String(UIS[ui].port);
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^(https?|wss?):$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) {
      const request = route.request();
      if (request.method() === 'GET' && request.resourceType() === 'image' && storedImages.has(`${url.origin}${url.pathname}`)) {
        const key = `${UIS[ui].name}:${who.label}`;
        sink.dataImages[key] = (sink.dataImages[key] ?? 0) + 1;
      } else {
        sink.forbidden += 1;
        sink.forbiddenPaths.add(`${UIS[ui].name}:${who.label}:${request.method()}:${request.resourceType()}:${redact(url.pathname).slice(0, 80)}`);
      }
      return route.abort();
    }
    if ((url.hostname === '127.0.0.1' && url.port === port) || url.host === API_HOST.host) return route.continue();
    sink.blocked.add(`${UIS[ui].name}:${url.hostname}`);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const f8Calls = [];
  page.on('pageerror', (e) => sink.errors.push(`${UIS[ui].name}: ${redact(e.message).slice(0, 200)}`));
  page.on('dialog', (d) => d.accept());
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS' || !F8_CALL.test(url.pathname)) return;
    f8Calls.push(bodyOf(request)?.p_action ?? url.pathname);
    sink.f8[ui] += 1;
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.host !== API_HOST.host || response.status() < 400) return;
    sink.http.push({ ui: UIS[ui].name, who: who.label, path: url.pathname, status: response.status(), action: bodyOf(response.request())?.p_action ?? null });
  });
  let landed = false;
  for (let attempt = 1; attempt <= 3 && !landed; attempt += 1) {
    await page.goto(`${appOf(ui)}/`);
    await page.locator('input[type="email"]').first().waitFor({ timeout: 60000 });
    await page.locator('input[type="email"]').first().fill(who.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    landed = await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 }).then(() => true, () => false);
    if (!landed) await sleep(1500);
  }
  if (!landed) throw new Error(`no se pudo iniciar sesión (${UIS[ui].name}, ${who.label})`);
  await dismissInvite(page);
  return { page, f8Calls, close: () => context.close() };
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true }).catch(() => {});
const draftCard = (page, a) => page.locator('[data-testid="triage-card"][data-category="PROGRAM_DRAFT"]').filter({ hasText: a.fullName });
async function openToday(ui, page, a) {
  const triage = page.waitForResponse(isRpc('genesis_coach_triage', 'READ'), { timeout: 60000 });
  await page.goto(`${appOf(ui)}/coach?view=today`);
  await triage;
  await page.getByTestId('coach-triage').waitFor({ timeout: 60000 });
  await page.locator('form[role="search"] input[type="search"]').fill(a.fullName);
  await page.locator('form[role="search"] input[type="search"]').press('Enter');
  return draftCard(page, a).first().waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
}
const httpFailures = (ui) => sink.http.filter((h) => h.ui === UIS[ui].name && h.status !== 406);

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
  const ids = created.athleteProfiles.map(lit).join(',') || 'null';
  const users = created.users.map(lit).join(',') || 'null';
  const coaches = created.coachProfiles.map(lit).join(',') || 'null';
  Object.assign(report, sqlJson(`select json_build_object(
    'authUsers', (select count(*) from auth.users where id in (${users})),
    'profiles', (select count(*) from public.athletes_profile where id in (${ids})) + (select count(*) from public.coaches_profile where id in (${coaches})),
    'programs', (select count(*) from public.athlete_programs where athlete_id in (${ids})),
    'plans', (select count(*) from public.athlete_nutrition_plans where athlete_id in (${ids})),
    'tasks', (select count(*) from private.program_draft_tasks where athlete_id in (${ids})),
    'drafts', (select count(*) from private.training_plan_drafts where athlete_id in (${ids})),
    'approvals', (select count(*) from private.program_draft_approvals where athlete_id in (${ids})),
    'zones', (select count(*) from private.athlete_reported_time_zones where athlete_id in (${ids})),
    'decisions', (select count(*) from private.triage_decisions where athlete_id in (${ids})),
    'proposals', (select count(*) from private.nutrition_proposals where athlete_id in (${ids})),
    'consents', (select count(*) from private.email_coach_consents where athlete_user_id in (${users})),
    'consentEvents', (select count(*) from private.email_coach_consent_events where athlete_user_id in (${users})),
    'preferences', (select count(*) from private.email_preferences where user_id in (${users})),
    'residue', (select count(*) from auth.users where email like ${lit(`qa-f8w-%-${RUN}@example.com`)}))::text`));
  return report;
}

// ------------------------------------------------------------------------------------------------------- recorrido
const servers = [];
const createdSecrets = [];
let fatal = null; let cleaned = null;
const timings = {};
const head = git(REPO, 'rev-parse', 'HEAD');
const srcDirty = git(REPO, 'status', '--porcelain', '--', 'src', 'index.html', 'public', 'vite.config.js', 'package.json');
const oldHead = git(OLD_DIR, 'rev-parse', 'HEAD');
const oldDirty = git(OLD_DIR, 'status', '--porcelain', '--', 'src', 'index.html', 'public', 'vite.config.js', 'package.json');
const studio = (who, action, payload = {}) => who.client.rpc('genesis_email_studio', { p_action: action, p_payload: payload });
const offers = async (who, coach, granted) => checked(await who.client.rpc('genesis_email_consents', { p_action: 'SET',
  p_payload: { purpose: 'COACH_OFFERS', granted, locale: 'es', coach_id: coach.profileId } }), `permiso ${who.label}`);
const genesisOffers = async (who) => checked(await who.client.rpc('genesis_email_preferences', { p_action: 'SET',
  p_payload: { locale: 'es', text_version: 'email-2026-12-v1', source: 'SETTINGS', changes: [{ category: 'ARTICLES_OFFERS', granted: true }] } }), `opt-in ${who.label}`);

// La misma comprobación de F7.6 en las dos interfaces: L = letra del bloque, a = atleta de esa interfaz.
async function draftsJourney(ui, L, ce, a) {
  const name = UIS[ui].name;
  await step(`${L}.1`, `encuesta en la interfaz ${name}`, async () => {
    const s = await session(ui, a);
    await s.page.goto(`${appOf(ui)}/client/arquitecto`);
    await s.page.getByRole('heading', { name: 'Encuesta nutricional', exact: true }).waitFor({ timeout: 60000 });
    for (const [field, value] of Object.entries(SURVEY).filter(([, v]) => v !== '')) await answer(s.page, field, SURVEY_LABELS[field], value);
    await send(s.page, { name: 'Enviar respuestas al entrenador' });
    const saved = await s.page.getByText('Respuestas enviadas al entrenador. Tu propuesta semanal se prepara automáticamente: puedes cerrar la app.', { exact: true })
      .waitFor({ timeout: 60000 }).then(() => true).catch(() => false);
    await shot(s.page, `${L}1-${name}-encuesta`);
    await s.close();
    ok(`${L}.1`, `${name}: la atleta envía la encuesta, ve el aviso de preparación automática y cierra la app`, 'true', String(saved));
  });
  await trainingAnswers(ce, a);
  const w = await waitFor(ce, a, { NUTRITION: 'READY', TRAINING: 'READY' });
  timings[`${ui}_drafts_ms`] = w.ms;
  const routineNew = checked(await admin.from('athletes_profile').select('routine_status').eq('id', a.profileId).single(), 'rutina').routine_status;
  const tasks = sqlJson(`select json_build_object('live', count(*) filter (where state <> 'SUPERSEDED'), 'failed', count(*) filter (where state = 'FAILED'))::text
    from private.program_draft_tasks where athlete_id = ${lit(a.profileId)}`);
  ok(`${L}.2`, `${name}: el cron de F7.6 prepara los dos borradores sin navegador abierto (${Math.round(w.ms / 1000)} s), una tarea por servicio, ninguna fallida y nada aprobado solo`,
    'READY/READY/2/0/0/NEW', `${stateOf(w.read, 'NUTRITION')}/${stateOf(w.read, 'TRAINING')}/${tasks.live}/${tasks.failed}/${(w.read?.approvals ?? []).length}/${routineNew}`);
  await step(`${L}.3`, `revisar y aprobar en la interfaz ${name}`, async () => {
    const s = await session(ui, ce);
    await s.page.goto(`${appOf(ui)}/coach`);
    const seat = await s.page.getByTestId('coach-seat-usage').first().getAttribute('data-state', { timeout: 60000 }).catch(() => null);
    await shot(s.page, `${L}3-${name}-panel`);
    ok(`${L}.3`, `${name}: el panel del coach carga con su uso de plazas`, 'available', String(seat));
    const found = await openToday(ui, s.page, a);
    const buttons = await draftCard(s.page, a).locator('[data-action="REVIEW"]').evaluateAll((els) => els.map((el) => `${el.dataset.service}:${el.textContent.trim()}`));
    await shot(s.page, `${L}4-${name}-hoy`);
    ok(`${L}.4`, `${name}: «Hoy» tiene una sola tarjeta de la atleta, lista para revisar, con «Revisar nutrición» y «Revisar entrenamiento»`,
      'true/1/READY/NUTRITION:Revisar nutrición,TRAINING:Revisar entrenamiento',
      `${found}/${await draftCard(s.page, a).count()}/${await draftCard(s.page, a).first().getAttribute('data-kind').catch(() => null)}/${buttons.join(',')}`);
    await draftCard(s.page, a).locator('[data-action="REVIEW"][data-service="NUTRITION"]').click();
    await s.page.waitForURL(/tab=nutrition&borrador=/, { timeout: 30000 });
    const nReview = s.page.getByTestId('nutrition-draft-review');
    await nReview.waitFor({ timeout: 60000 });
    const nBefore = await nReview.getAttribute('data-state');
    await s.page.getByTestId('nutrition-draft-approve').click();
    await s.page.getByTestId('nutrition-draft-confirm-box').waitFor();
    const approveN = s.page.waitForResponse(isRpc('genesis_program_drafts', 'APPROVE_NUTRITION'), { timeout: 60000 });
    await s.page.getByTestId('nutrition-draft-confirm').click();
    const approvedN = await (await approveN).json().catch(() => null);
    await s.page.getByTestId('nutrition-draft-approved').waitFor({ timeout: 60000 }).catch(() => {});
    const mid = await draftsRead(ce, a);
    const foundMid = await openToday(ui, s.page, a);
    const buttonsMid = await draftCard(s.page, a).locator('[data-action="REVIEW"]').evaluateAll((els) => els.map((el) => el.dataset.service));
    ok(`${L}.5`, `${name}: aprobar la nutrición no aprueba el entrenamiento; la tarjeta queda solo con entrenamiento`,
      'READY/true/APPROVED/READY/NUTRITION/true/TRAINING',
      `${nBefore}/${approvedN?.ok === true}/${stateOf(mid, 'NUTRITION')}/${stateOf(mid, 'TRAINING')}/${(mid.approvals ?? []).map((x) => x.service).sort().join(',')}/${foundMid}/${buttonsMid.join(',')}`);
    await draftCard(s.page, a).locator('[data-action="REVIEW"][data-service="TRAINING"]').click();
    await s.page.waitForURL(/tab=training&borrador=/, { timeout: 30000 });
    await s.page.getByTestId('training-draft-week').waitFor({ timeout: 60000 });
    const tBefore = await s.page.getByTestId('training-draft-panel').getAttribute('data-state');
    await s.page.getByTestId('training-draft-approve').click();
    await s.page.getByTestId('training-draft-confirm-box').waitFor();
    const approveT = s.page.waitForResponse(isRpc('genesis_program_drafts', 'APPROVE_TRAINING'), { timeout: 60000 });
    await s.page.getByTestId('training-draft-confirm').click();
    const approvedT = await (await approveT).json().catch(() => null);
    await s.page.getByTestId('training-draft-approved').waitFor({ timeout: 60000 }).catch(() => {});
    const end = await draftsRead(ce, a);
    const foundEnd = await openToday(ui, s.page, a);
    await shot(s.page, `${L}6-${name}-hoy-final`);
    ok(`${L}.6`, `${name}: el entrenamiento se aprueba aparte; dos aprobaciones del coach y la tarjeta desaparece de «Hoy»`, 'READY/true/NUTRITION,TRAINING/false',
      `${tBefore}/${approvedT?.ok === true}/${(end.approvals ?? []).filter((x) => x.approvedByMe).map((x) => x.service).sort().join(',')}/${foundEnd}`);
    await s.close();
  });
  await step(`${L}.7`, `la atleta ve su rutina en la interfaz ${name}`, async () => {
    const routine = checked(await admin.from('athletes_profile').select('routine_status,training_plan').eq('id', a.profileId).single(), 'rutina');
    const first = Array.isArray(routine.training_plan) ? routine.training_plan[0] : null;
    const s = await session(ui, a, { vp: 'movil' });
    await s.page.goto(`${appOf(ui)}/client/entrenamiento`);
    await dismissInvite(s.page);
    const dayButton = s.page.getByRole('button', { name: new RegExp(`Día\\s*${first?.day ?? 1}\\b`) }).first();
    if (await dayButton.waitFor({ timeout: 20000 }).then(() => true, () => false)) await dayButton.click();
    const label = `${first?.exercises?.[0]?.name ?? '—'} serie 1 peso`;
    const sees = await s.page.locator(`input[aria-label="${label.replace(/"/g, '\\"')}"]`).first().waitFor({ timeout: 30000 }).then(() => true, () => false);
    await shot(s.page, `${L}7-${name}-rutina`);
    await s.close();
    ok(`${L}.7`, `${name} (móvil): la atleta ve en Trainer Pro la rutina aprobada`, 'APPROVED/true', `${routine.routine_status}/${sees}`);
  });
  const http = httpFailures(ui);
  ok(`${L}.8`, `${name}: ninguna respuesta >= 400 de la API (sin contar 406 de lecturas vacías)${http.length ? ` → ${JSON.stringify(http.slice(0, 5))}` : ''}`, '0', String(http.length));
}

try {
  // --- G: servidor e interfaces exactos
  const expected = readJson(EXPECTED);
  const phaseSql = readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim();
  const phase = psqlContainer(CONTAINER, phaseSql, { single: false }).stdout.trim().split('\n').filter(Boolean).pop();
  const catalog = localJson(CONTAINER, FINGERPRINT_SQL);
  ok('G.0', `copia = servidor ensayado (huella de fase y de catálogo = after_all del ensayo con ${String(expected.release_commit ?? '').slice(0, 7)})`,
    'true/true', `${phase === expected.after_all.phase}/${JSON.stringify(catalog) === JSON.stringify(expected.after_all.catalog)}`);
  const s0 = f8State();
  const drafts0 = sql('select processing_enabled from private.program_draft_settings where id');
  const vault0 = sql(`select count(*) from vault.secrets where name in (${[...SECRET_NAMES, 'genesis_email_url', 'genesis_email_key'].map(lit).join(', ')})`);
  ok('G.1', 'partida: F8 apagada, sandbox, sin reglas activas, campañas, cola ni eventos; F7.6 encendida como en producción; Vault de la copia sin secretos de disparo',
    'false/sandbox/0/0/0/0|t|0', `${f8Text(s0)}|${drafts0}|${vault0}`);
  if (f8Text(s0) !== 'false/sandbox/0/0/0/0' || drafts0 !== 't' || vault0 !== '0') throw new Error('la copia no está en el estado de partida');
  ok('G.2', 'interfaces: servida y candidata en sus commits exactos, sin cambios', `${OLD_COMMIT}/limpia|${CANDIDATE}/limpia`,
    `${oldHead}/${oldDirty ? 'con cambios' : 'limpia'}|${head}/${srcDirty ? 'con cambios' : 'limpia'}`);
  if (oldHead !== OLD_COMMIT || oldDirty || head !== CANDIDATE || srcDirty) throw new Error('las interfaces no son los commits indicados');
  const bOld = build('old', OLD_DIR);
  const bNew = build('new', REPO);
  ok('G.3', 'paquetes contra la copia: API local, sin producción, sin claves secretas y con las compuertas ausentes (servida | candidata)',
    'true/false/false/0|true/false/false/0', `${bOld.lab}/${bOld.forbidden}/${bOld.secretLike}/${bOld.gates}|${bNew.lab}/${bNew.forbidden}/${bNew.secretLike}/${bNew.gates}`);
  servers.push(await preview('old', OLD_DIR, bOld.outDir), await preview('new', REPO, bNew.outDir));
  const ping = await fetch(`${API}/functions/v1/genesis-program-drafts`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.SECRET_KEY }, body: '{}' }).catch(() => null);
  if (ping?.status !== 200) throw new Error('genesis-program-drafts no responde: sirve las funciones de .lab/restore en otra terminal');
  const started = sql("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
  for (const [name, value] of [[SECRET_NAMES[0], KONG], [SECRET_NAMES[1], env.SECRET_KEY]]) {
    sql(`select vault.create_secret(${lit(value)}, ${lit(name)});`);
    createdSecrets.push(name);
  }

  // --- cuentas
  const coach = async (label, plan) => {
    const c = await actor('COACH', label);
    checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan, theme_id: 'dark' }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
    return c;
  };
  const ce = await coach('ce', 'ELITE'); const ce2 = await coach('ce2', 'ELITE');
  const cv = await coach('cv', 'EVOLUCION'); const ci = await coach('ci', 'IGNICION');
  const sa = await actor('COACH', 'sa');
  sql(`update public.users_master set role = 'SUPER_ADMIN' where id = ${lit(sa.id)};`);
  const a = await athlete(ce, 'ELITE', 'a'); const b = await athlete(ce, 'ELITE', 'b');
  await activate(ce, a); await activate(ce, b);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // --- O y N: F7.6 en las dos interfaces con el servidor de F8
  await draftsJourney('old', 'O', ce, a);
  ok('O.9', 'servida: ninguna llamada de F8', '0', String(sink.f8.old));
  await draftsJourney('new', 'N', ce, b);
  ok('N.9', 'candidata: panel, «Hoy», ficha y portal sin ninguna llamada de F8 fuera de Campañas', '0', String(sink.f8.new));

  // --- C: Campañas en la candidata
  const other = await athlete(ce2, 'ELITE', 'o');
  await offers(a, ce, true); // permiso para SU coach
  await genesisOffers(b); // solo «Artículos y ofertas» de Genesis: no autoriza al coach
  await offers(other, ce2, true); // permiso para OTRO coach
  await genesisOffers(ce); // coach con «Artículos y ofertas»: audiencia de plataforma
  const open = async (who, path, scope) => {
    const s = await session('new', who);
    const n = s.f8Calls.length;
    await s.page.goto(`${appOf('new')}${path}`);
    await dismissInvite(s.page);
    const view = s.page.locator(`[data-testid="email-campaigns"][data-scope="${scope}"][data-state="ready"]`);
    const ready = await view.waitFor({ timeout: 60000 }).then(() => true, () => false);
    await s.page.waitForTimeout(800);
    const nav = await s.page.locator('nav.genesis-cc-nav:visible [data-view="CAMPAIGNS"]').count();
    const banner = await s.page.getByTestId('email-simulation-banner').count();
    const off = await s.page.getByTestId('email-processing').textContent().then((t) => /Procesamiento apagado/.test(t), () => false);
    const on = await s.page.locator('[data-testid="email-rule"][data-enabled="true"]').count();
    const calls = s.f8Calls.slice(n).join(',');
    await shot(s.page, `C-${who.label}-campanas`);
    await s.close();
    return `${ready}/${nav > 0}/${banner > 0}/${off}/${on}/${calls}`;
  };
  await step('C.1', 'Campañas del Coach Élite', async () => ok('C.1', 'Coach Élite: «Campañas» en la navegación, simulación visible, procesamiento apagado, 0 reglas activas y una sola lectura',
    'true/true/true/true/0/OVERVIEW', await open(ce, '/coach?view=campaigns', 'COACH')));
  await step('C.2', 'Campañas del Super Admin', async () => ok('C.2', 'Super Admin: «Campañas» de plataforma, simulación visible, procesamiento apagado, 0 reglas activas y una sola lectura',
    'true/true/true/true/0/OVERVIEW', await open(sa, '/super-admin?view=campaigns', 'PLATFORM')));
  for (const [id, who, plan] of [['C.3', cv, 'Evolución'], ['C.4', ci, 'Ignición']]) {
    await step(id, `${plan} sin Campañas`, async () => {
      const s = await session('new', who);
      await s.page.goto(`${appOf('new')}/coach?view=campaigns`);
      await dismissInvite(s.page);
      const roster = await s.page.locator('nav.genesis-cc-nav:visible [data-view="ROSTER"][aria-current="page"]').waitFor({ timeout: 60000 }).then(() => true, () => false);
      await s.page.waitForTimeout(800);
      const view = await s.page.locator('[data-testid="email-campaigns"]').count();
      const nav = await s.page.locator('[data-view="CAMPAIGNS"]').count();
      await s.page.keyboard.press('Control+k');
      await s.page.locator('[data-testid="command-palette-input"]').waitFor();
      await s.page.locator('[data-testid="command-palette-input"]').pressSequentially('campañas', { delay: 15 });
      await s.page.waitForTimeout(300);
      const palette = await s.page.locator('[data-testid="command-palette"] [role="option"][data-palette-id="view:campaigns"]').count();
      await shot(s.page, `${id}-${who.label}-sin-campanas`);
      const calls = s.f8Calls.length;
      await s.close();
      const denied = [];
      for (const action of ['OVERVIEW', 'CAMPAIGN_AUDIENCE', 'CAMPAIGN_SAVE']) denied.push((await studio(who, action, { segment: 'ALL_ATHLETES', name: 'x' })).error?.message ?? 'PERMITIDA');
      ok(id, `${plan}: el enlace directo vuelve a «Mi Tribu», sin vista, navegación ni Ctrl+K, cero llamadas, y el servidor la rechaza`,
        'true/0/0/0/0/GENESIS_EMAIL_STUDIO_PLAN_REQUIRED', `${roster}/${view}/${nav}/${palette}/${calls}/${[...new Set(denied)].join(',')}`);
    });
  }
  const athleteDenied = (await studio(a, 'OVERVIEW')).error?.message ?? 'PERMITIDA';
  ok('C.5', 'un atleta no puede leer Campañas', 'GENESIS_EMAIL_STUDIO_ACCESS_DENIED', athleteDenied);
  const aud = checked(await studio(ce, 'CAMPAIGN_AUDIENCE', { segment: 'ALL_ATHLETES' }), 'audiencia ce');
  ok('C.6', 'audiencia del Coach Élite: solo SUS atletas (2) y solo la que le dio permiso (1); el opt-in de Genesis no cuenta y la atleta de otro coach no aparece',
    '2/1/{"NO_CONSENT":1}/true', `${aud.total}/${aud.eligible}/${JSON.stringify(aud.excluded)}/${aud.simulated}`);
  const platform = checked(await studio(sa, 'CAMPAIGN_AUDIENCE', { segment: 'ALL_COACHES' }), 'audiencia plataforma');
  const coaches = sqlJson(`select json_build_object('total', (select count(*) from public.coaches_profile cp join public.users_master u on u.id = cp.user_id where u.role::text = 'COACH'),
    'granted', (select count(*) from public.coaches_profile cp join public.users_master u on u.id = cp.user_id join private.email_preferences p on p.user_id = cp.user_id
      where u.role::text = 'COACH' and u.account_status::text = 'ACTIVE' and p.category = 'ARTICLES_OFFERS' and p.granted))::text`);
  const asAthletes = (await studio(sa, 'CAMPAIGN_AUDIENCE', { segment: 'ALL_ATHLETES' })).error?.message ?? 'PERMITIDA';
  ok('C.7', 'audiencia de plataforma: solo cuentas de coach y solo las que aceptaron «Artículos y ofertas»; no puede dirigirse a atletas',
    `${coaches.total}/${coaches.granted}/GENESIS_EMAIL_AUDIENCE_INVALID`, `${platform.total}/${platform.eligible}/${asAthletes}`);
  await offers(a, ce, false);
  const after = checked(await studio(ce, 'CAMPAIGN_AUDIENCE', { segment: 'ALL_ATHLETES' }), 'audiencia tras retirar');
  ok('C.8', 'retirar el permiso saca a la atleta de la audiencia', '2/0', `${after.total}/${after.eligible}`);
  const newHttp = httpFailures('new');
  ok('C.9', `candidata: ninguna respuesta >= 400 en Campañas${newHttp.length ? ` → ${JSON.stringify(newHttp.slice(0, 5))}` : ''}`, '0', String(newHttp.length));

  // --- F8 apagada con los trabajos corriendo
  const runs = sqlJson(`select json_object_agg(jobname, json_build_object('ok', ok, 'other', other))::text from (
    select j.jobname, count(*) filter (where d.status = 'succeeded') as ok, count(*) filter (where d.status not in ('succeeded', 'running', 'starting')) as other
    from cron.job j join cron.job_run_details d on d.jobid = j.jobid where d.start_time >= ${lit(started)}::timestamptz group by 1) x`);
  timings.cron = runs;
  ok('Z.0', `F8 siguió apagada y sin cola mientras su cron corría (${runs[F8_JOB]?.ok ?? 0} veces) junto al de F7.6 (${runs[JOB]?.ok ?? 0})`,
    'false/sandbox/0/0/0/0|true/0|true/0', `${f8Text(f8State())}|${Number(runs[F8_JOB]?.ok) >= 2}/${runs[F8_JOB]?.other}|${Number(runs[JOB]?.ok) >= 2}/${runs[JOB]?.other}`);
} catch (error) {
  fatal = error;
  log('ERROR', error.stack ?? error.message);
} finally {
  ok('Z.1', `red: 0 peticiones a producción y sin errores de página en las dos interfaces (aparte, imágenes guardadas en los datos copiados, abortadas: ${JSON.stringify(sink.dataImages)})${sink.forbidden ? ` → ${[...sink.forbiddenPaths].slice(0, 6).join(' | ')}` : ''}`, '0/0', `${sink.forbidden}/${sink.errors.length}`);
  await browser?.close().catch(() => {});
  for (const server of servers) server?.kill();
  try {
    for (const name of createdSecrets) sql(`delete from vault.secrets where name = ${lit(name)};`);
    ok('Z.2', 'al terminar: secretos del disparo retirados de la copia y F7.6 encendida como al empezar', '0/t',
      `${sql(`select count(*) from vault.secrets where name in (${SECRET_NAMES.map(lit).join(', ')})`)}/${sql('select processing_enabled from private.program_draft_settings where id')}`);
  } catch (error) {
    log('ERROR secretos', error.message);
    fatal ||= error;
  }
  try {
    cleaned = await cleanup();
    ok('Z.3', 'limpieza de la corrida: cuentas, perfiles, programas, planes, tareas, borradores, aprobaciones, decisiones y permisos = 0',
      '0', String(Object.values(cleaned).reduce((n, v) => n + Number(v), 0)));
  } catch (error) {
    log('ERROR limpieza', error.message);
    fatal ||= error;
  }
}
const failed = results.filter((r) => !r.pass);
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ at: new Date().toISOString(), lab: `${lab.F0_LAB.id} (Docker, copia restaurada de producción)`,
  old_ui_commit: OLD_COMMIT, candidate_commit: CANDIDATE, run: RUN, results, timings, cleanup: cleaned, blocked_hosts: [...sink.blocked], data_images_aborted: sink.dataImages,
  http_errors: sink.http, page_errors: sink.errors.slice(0, 10), fatal: fatal ? redact(fatal.message) : null }, null, 2)}\n`);
log(`F8 ventana en la copia · ${results.length - failed.length}/${results.length} PASS · ${OUT.replace(REPO, '.')}`);
process.exit(fatal || failed.length ? 1 : 0);

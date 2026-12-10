// Aceptación posterior a la migración a Cloudflare · HUECOS de cobertura de las puertas anteriores, contra el paquete SERVIDO
// por el Worker de revisión y Supabase de revisión (tmavvpogmyhecocmhrtz). Nunca producción.
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev GENESIS_APP_COMMIT=<sha> \
//     node tools/review/with-review-keys.mjs tools/review/acceptance-gaps-e2e.mjs
// Cubre lo que ningún arnés comprobaba sobre la app servida:
//   CAP  tope de Ignición (5) en servidor e interfaz, doble clic al activar y activaciones SIMULTÁNEAS por el último cupo;
//   INV  código inexistente en la interfaz, invitación nominal expirada, revocada y usada con otro correo (Edge real);
//   R    acceso directo a rutas de otro perfil, ficha de un atleta ajeno, salida, sesión caducada y cuenta suspendida;
//   M    peticiones manipuladas con sesiones reales (escalada de rol o plan, lecturas y escrituras ajenas, RPC de otro rol);
//   CH   chat entre coach y atleta: Realtime sin recargar, sin duplicados, reconexión tras corte de red y aislamiento.
// Cuentas QA `qa-acc-<rol>-<corrida>@example.com` con contraseña aleatoria; limpieza en `finally` con recuento posterior.
// Toda la salida pasa por `redact` (claves, JWT, correos, UUID, contraseña y códigos nominales).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
const SERVED = servedApp();
if (!SERVED) throw new Error('acceptance-gaps-e2e solo funciona con GENESIS_APP_URL (paquete servido por Cloudflare).');
const APP = SERVED.origin;
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `acc${randomBytes(3).toString('hex')}`;
const DAY = 86400000;
const AUTH_KEY = `sb-${REF}-auth-token`;
const REPO = resolve(import.meta.dirname, '../..');
const COACH_CODE = `QAACC${RUN.toUpperCase()}`;

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
const password = `${randomBytes(24).toString('base64url')}A9!`;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');

const SECRETS = [publicKey, adminKey, password].filter(Boolean);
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
const errText = (e) => (e ? [e.message, e.details, e.hint, e.code].filter(Boolean).join(' ') : '');

const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
// Un caso que lanza no detiene la corrida: queda como FAIL con su error y se sigue con el siguiente.
async function step(id, desc, fn) {
  try { await fn(); } catch (error) { ok(id, desc, 'sin error', redact(error?.message ?? error).slice(0, 260), false); }
}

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

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-acc-${label}-${RUN}@example.com`;
  const fullName = `QA Acc ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  const session = checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`).session;
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  return { id: user.id, email, client, token: session.access_token, profileId, fullName, label, locale };
}
async function coach(plan, label, opts) {
  const c = await actor('COACH', label, opts);
  checked(await admin.from('coaches_profile').update({ b2b_plan: plan, subscription_tier: plan }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return { ...c, plan };
}
// Atleta ya dado de alta con su coach. Con `plan`, además un programa ACTIVO (las plazas se cuentan en servidor).
async function athlete(c, label, { plan = null, locale = 'es' } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: plan ?? 'IGNICION', full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true,
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  if (plan) {
    a.programId = checked(await admin.from('athlete_programs').insert({
      athlete_id: a.profileId, coach_id: c.profileId, package_tier: plan, service_focus: plan === 'IGNICION' ? 'TRAINING' : 'BOTH', status: 'ACTIVE',
      duration_value: 28, duration_unit: 'DAY', starts_at: new Date(Date.now() - DAY).toISOString(), ends_at: new Date(Date.now() + 27 * DAY).toISOString(),
    }).select('id').single(), `programa ${label}`).id;
  }
  return a;
}
const activeProgramsOf = async (coachProfileId) => {
  const { count, error } = await admin.from('athlete_programs').select('*', { count: 'exact', head: true }).eq('coach_id', coachProfileId).in('status', ['ACTIVE', 'SCHEDULED', 'PAUSED']).gt('ends_at', new Date().toISOString());
  if (error) throw new Error(`contar programas: ${error.message}`);
  return count;
};
const activate = (c, a, tier = c.plan === 'IGNICION' ? 'IGNICION' : 'EVOLUCION') => c.client.rpc('genesis_coach_activate_athlete_program', {
  p_athlete_id: a.profileId, p_package_tier: tier, p_service_focus: tier === 'IGNICION' ? 'TRAINING' : 'BOTH', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString(),
});
async function edge(token, body) {
  const response = await fetch(EDGE, { method: 'POST', headers: { apikey: publicKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json = {}; try { json = await response.json(); } catch { /* sin cuerpo */ }
  return { status: response.status, body: json };
}
// Código de invitación del coach: como en onboarding-hosted-e2e, con el rol del CLI enlazado y verificado a revisión
// (el disparador private.normalize_coach_invite_codes() impide hacerlo con la clave de servicio).
function assignInviteCode(profileId, code) {
  if (readFileSync(resolve(REPO, 'supabase/.temp/project-ref'), 'utf8').trim() !== REF) throw new Error('El CLI no está enlazado al proyecto de revisión');
  if (!/^[0-9a-f-]{36}$/.test(profileId) || !/^[A-Z0-9]+$/.test(code)) throw new Error('Valores no válidos para el código QA');
  mkdirSync(resolve(REPO, '.lab'), { recursive: true });
  const file = resolve(REPO, '.lab', `qa-code-${RUN}.sql`);
  writeFileSync(file, `update public.coaches_profile set invite_code_evolucion = '${code}' where id = '${profileId}' returning id;
`);
  try {
    const env = { ...process.env, SUPABASE_YES: '' };
    for (const key of Object.keys(env)) if (key.startsWith('GENESIS_')) delete env[key];
    const r = linkedQuery(file, { cwd: REPO, env });
    if (r.status !== 0 || !r.stdout.includes(profileId)) throw new Error(`código QA no asignado: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  } finally {
    rmSync(file, { force: true });
  }
}
const onboardingBody = (who, code) => ({
  action: 'COMPLETE_ONBOARDING', code, fullName: who.fullName, age: 30, weight: 80, height: 175, gender: 'Masculino',
  goal: 'MUSCLE_GAIN', injuries: 'Ninguna', frontPath: null, sidePath: null, backPath: null, legalAccepted: true, photosDeferred: true,
});

// ---------- Navegador ----------
const sink = { forbidden: 0, errors: [] };
let browser;
async function guardedPage(viewport = { width: 1280, height: 1000 }, locale = 'es-ES') {
  const context = await browser.newContext({ locale, viewport });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if (url.host === SERVED.host || url.hostname === `${REF}.supabase.co`) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  const dialogs = [];
  const navigations = [];
  page.on('pageerror', (e) => sink.errors.push(redact(e.message).slice(0, 200)));
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) navigations.push(new URL(f.url()).pathname); });
  return { context, page, dialogs, navigations };
}
async function login(page, who) {
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
}
const path = (page) => new URL(page.url()).pathname;
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(ms); };

async function cleanup() {
  const report = {};
  const users = created.users;
  if (users.length) {
    checked(await admin.from('chat_messages').delete().in('sender_id', users), 'mensajes enviados QA');
    checked(await admin.from('chat_messages').delete().in('recipient_id', users), 'mensajes recibidos QA');
  }
  if (created.athleteProfiles.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  if (users.length) {
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
  }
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
  report.invitations = await countOf('coach_athlete_invitations', 'coach_id', created.coachProfiles);
  report.sessions = await countOf('athlete_training_sessions', 'athlete_id', created.athleteProfiles);
  report.drafts = await countOf('athlete_onboarding_drafts', 'user_id', users);
  report.auditLogs = await countOf('audit_logs', 'user_id', users);
  return report;
}

let fatal = null;
try {
  await assertKeysBelongToReview();
  ok('G0', 'claves y URL corresponden solo a genesis-f5-review', REF, new URL(API).hostname.split('.')[0]);
  const bundle = await assertServedCandidate(SERVED);
  ok('K0.S', `paquete servido por ${SERVED.host}: version.json de revisión, commit esperado, árbol limpio y compuertas apagadas`, bundle.expectedCommit, bundle.commit, bundle.commitOk);

  // ---------- Datos QA ----------
  const ign = await coach('IGNICION', 'ign');
  const ignAthletes = [];
  for (let i = 1; i <= 7; i += 1) ignAthletes.push(await athlete(ign, `ign${i}`));
  const evo = await coach('EVOLUCION', 'evo');
  const evoA = await athlete(evo, 'evoa', { plan: 'EVOLUCION' });
  const evoB = await athlete(evo, 'evob', { plan: 'EVOLUCION' });
  const other = await coach('EVOLUCION', 'otro');
  const otherA = await athlete(other, 'otroa', { plan: 'EVOLUCION' });
  const susp = await athlete(evo, 'susp', { plan: 'EVOLUCION' });
  const freshBad = await actor('ATHLETE', 'codigo');
  const invExp = await actor('ATHLETE', 'invexp');
  const invRev = await actor('ATHLETE', 'invrev');
  const invWrong = await actor('ATHLETE', 'invotro');
  const draftA = await actor('ATHLETE', 'borrador');
  const evoEn = await coach('EVOLUCION', 'evoen', { locale: 'en' });
  const evoEnA = await athlete(evoEn, 'evoena', { locale: 'en' });
  ok('S0', 'datos QA: 4 coaches (Ignición, 3 Evolución) y 17 atletas', '4/17', `${created.coachProfiles.length}/${created.athleteProfiles.length}`);

  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  // ================= CAP · tope de Ignición =================
  await step('CAP.1', 'capacidad inicial del coach Ignición', async () => {
    const cap = checked(await ign.client.rpc('genesis_coach_athlete_capacity'), 'capacidad');
    ok('CAP.1', 'servidor: capacidad inicial del coach Ignición = IGNICION 5, 0 activos, 5 libres', 'IGNICION/5/0/5', `${cap.plan}/${cap.limit}/${cap.active}/${cap.available}`);
  });
  await step('CAP.2', 'activación por la interfaz con doble clic', async () => {
    const { context, page, dialogs } = await guardedPage();
    await login(page, ign);
    let rpcCalls = 0;
    page.on('request', (r) => { if (r.url().includes('/rest/v1/rpc/genesis_coach_activate_athlete_program')) rpcCalls += 1; });
    await page.goto(`${APP}/coach/client/${ignAthletes[0].profileId}`);
    await page.getByTestId('coach-capacity').waitFor({ timeout: 45000 });
    const capText = (await page.getByTestId('coach-capacity').innerText()).replace(/\s+/g, ' ');
    // Un coach Ignición solo vende Ignición: no se muestra selector de plan (solo existe con más de un plan vendible).
    const offered = `${await page.locator('option[value="EVOLUCION"]').count()}/${await page.locator('option[value="ELITE"]').count()}`;
    const done = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/genesis_coach_activate_athlete_program'), { timeout: 60000 });
    await page.getByTestId('program-activate').dblclick();
    const response = await done;
    await page.getByTestId('program-status').waitFor({ timeout: 45000 });
    await settle(page, 1000);
    const active = await activeProgramsOf(ign.profileId);
    const tier = checked(await admin.from('athlete_programs').select('package_tier').eq('athlete_id', ignAthletes[0].profileId), 'programa')[0]?.package_tier;
    ok('CAP.2', 'navegador (coach Ignición): capacidad «0 / 5», sin Evolución ni Élite a la venta, doble clic → 1 llamada, RPC 200 y 1 programa Ignición activo',
      'true/0/0/1/200/1/IGNICION', `${/0 \/ 5/.test(capText)}/${offered}/${rpcCalls}/${response.status()}/${active}/${tier}`);
    ok('CAP.2b', 'diálogo de confirmación de activación sin códigos internos (plan y unidad legibles)', 'sin códigos', dialogs[0] ?? '(sin diálogo)',
      Boolean(dialogs[0]) && !/\b(IGNICION|EVOLUCION|ELITE|DAY|WEEK|MONTH|YEAR)\b/.test(dialogs[0]));
    await context.close();
  });
  await step('CAP.3', 'activaciones secuenciales hasta 3 de 5', async () => {
    const r2 = await activate(ign, ignAthletes[1]);
    const r3 = await activate(ign, ignAthletes[2]);
    ok('CAP.3', 'servidor: dos activaciones más por RPC → 3 de 5 activos', 'ok/ok/3', `${r2.error ? errText(r2.error) : 'ok'}/${r3.error ? errText(r3.error) : 'ok'}/${await activeProgramsOf(ign.profileId)}`);
  });
  await step('CAP.4', 'carrera por los dos últimos cupos', async () => {
    const race = await Promise.all(ignAthletes.slice(3, 7).map((a) => activate(ign, a)));
    const okCount = race.filter((r) => !r.error).length;
    const limited = race.filter((r) => r.error && errText(r.error).includes('GENESIS_COACH_ATHLETE_LIMIT_REACHED')).length;
    const other = race.filter((r) => r.error && !errText(r.error).includes('GENESIS_COACH_ATHLETE_LIMIT_REACHED')).map((r) => errText(r.error).slice(0, 80));
    ok('CAP.4', 'servidor: 4 activaciones SIMULTÁNEAS por los 2 últimos cupos → 2 aceptadas, 2 rechazadas por tope, 5 activos (nunca 6)',
      '2/2/0/5', `${okCount}/${limited}/${other.length}/${await activeProgramsOf(ign.profileId)}`);
    if (other.length) log('  otros errores:', other.join(' || '));
    const cap = checked(await ign.client.rpc('genesis_coach_athlete_capacity'), 'capacidad');
    ok('CAP.5', 'servidor: capacidad tras la carrera = 5 / 5, 0 libres', '5/5/0', `${cap.active}/${cap.limit}/${cap.available}`);
  });
  await step('CAP.6', 'interfaz al tope', async () => {
    const programs = checked(await admin.from('athlete_programs').select('athlete_id').eq('coach_id', ign.profileId), 'programas');
    const free = ignAthletes.find((a) => !programs.some((p) => p.athlete_id === a.profileId));
    const { context, page } = await guardedPage();
    await login(page, ign);
    let rpcCalls = 0;
    page.on('request', (r) => { if (r.url().includes('/rest/v1/rpc/genesis_coach_activate_athlete_program')) rpcCalls += 1; });
    await page.goto(`${APP}/coach/client/${free.profileId}`);
    await page.getByTestId('coach-capacity').waitFor({ timeout: 45000 });
    const state = await page.getByTestId('coach-capacity').getAttribute('data-state');
    const capText = (await page.getByTestId('coach-capacity').innerText()).replace(/\s+/g, ' ');
    const alertText = (await page.getByTestId('coach-capacity-limit').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const disabled = await page.getByTestId('program-activate').isDisabled();
    await page.getByTestId('program-activate').click({ force: true }).catch(() => {});
    await page.waitForTimeout(800);
    ok('CAP.6', 'navegador al tope: «5 / 5», estado full, aviso de tope con salida a Ajustes, botón desactivado y ninguna llamada',
      'full/true/true/true/0', `${state}/${/5 \/ 5/.test(capText)}/${/tope de atletas activos/.test(alertText)}/${disabled}/${rpcCalls}`);
    await context.close();
    const forced = await activate(ign, free);
    ok('CAP.7', 'servidor: activar el 6.º con la interfaz eludida → GENESIS_COACH_ATHLETE_LIMIT_REACHED (plan, tope y activos en el detalle)',
      'true/IGNICION/5/5', `${errText(forced.error).includes('GENESIS_COACH_ATHLETE_LIMIT_REACHED')}/${(() => { try { const d = JSON.parse(forced.error?.details ?? '{}'); return `${d.plan}/${d.limit}/${d.active}`; } catch { return '?'; } })()}`);
    const evoTier = await activate(ign, free, 'EVOLUCION');
    ok('CAP.8', 'servidor: un coach Ignición no puede vender Evolución (GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED)', 'true', String(errText(evoTier.error).includes('GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED')));
  });

  // ================= INV · invitaciones y códigos =================
  await step('INV.1', 'código inexistente en la interfaz', async () => {
    const { context, page, dialogs } = await guardedPage({ width: 430, height: 1400 });
    await login(page, freshBad);
    await page.waitForURL(/\/client\/onboarding/, { timeout: 60000 });
    await page.getByPlaceholder('Ej: PRO-123456').fill(`QAINEXISTENTE${RUN.toUpperCase()}`);
    await page.getByPlaceholder('Nombre y Apellido').fill(freshBad.fullName);
    await page.getByPlaceholder('25', { exact: true }).fill('30');
    const resolved = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'RESOLVE_COACH_INVITE', { timeout: 60000 });
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    const res = await resolved;
    for (let i = 0; i < 40 && !dialogs.length; i += 1) await sleep(250);
    const stayed = (await page.getByPlaceholder('Ej: PRO-123456').count()) === 1 && (await page.getByPlaceholder('70.5', { exact: true }).count()) === 0;
    const prof = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id').eq('id', freshBad.profileId).single(), 'perfil');
    ok('INV.1', 'navegador: código inexistente rechazado por la Edge, aviso visible, sigue en el paso 1 y sin alta ni coach', 'true/true/true/false/null',
      `${res.status() >= 400}/${dialogs.length > 0}/${stayed}/${prof.is_onboarded}/${prof.coach_id}`);
    log(`  aviso mostrado: ${dialogs[0] ?? '(ninguno)'}`);
    await context.close();
  });
  await step('INV.2', 'invitación nominal expirada', async () => {
    const inv = checked(await evo.client.rpc('genesis_coach_create_athlete_invitation', { p_email: invExp.email, p_package_tier: 'EVOLUCION' }), 'crear invitación');
    checked(await admin.from('coach_athlete_invitations').update({ expires_at: new Date(Date.now() - 60000).toISOString() }).eq('id', inv.invitation_id ?? inv.id).select('id').single(), 'caducar invitación');
    const res = await edge(invExp.token, onboardingBody(invExp, inv.code));
    const prof = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id').eq('id', invExp.profileId).single(), 'perfil');
    const listed = checked(await evo.client.rpc('genesis_coach_list_athlete_invitations'), 'listar');
    const row = (Array.isArray(listed) ? listed : listed?.invitations ?? []).find((x) => (x.id ?? x.invitation_id) === (inv.invitation_id ?? inv.id));
    ok('INV.2', 'Edge real: invitación nominal EXPIRADA rechazada (404 INVALID_OR_UNAUTHORIZED_INVITE_CODE), sin alta; el coach la ve EXPIRED',
      '404/INVALID_OR_UNAUTHORIZED_INVITE_CODE/false/EXPIRED', `${res.status}/${res.body.code}/${prof.is_onboarded}/${row?.status}`);
  });
  await step('INV.3', 'invitación nominal revocada', async () => {
    const inv = checked(await evo.client.rpc('genesis_coach_create_athlete_invitation', { p_email: invRev.email, p_package_tier: 'EVOLUCION' }), 'crear invitación');
    checked(await evo.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: inv.invitation_id ?? inv.id }), 'revocar');
    const res = await edge(invRev.token, onboardingBody(invRev, inv.code));
    const prof = checked(await admin.from('athletes_profile').select('is_onboarded').eq('id', invRev.profileId).single(), 'perfil');
    ok('INV.3', 'Edge real: invitación REVOCADA rechazada con el mismo código genérico, sin alta', '404/INVALID_OR_UNAUTHORIZED_INVITE_CODE/false', `${res.status}/${res.body.code}/${prof.is_onboarded}`);
  });
  await step('INV.4', 'invitación nominal con otro correo', async () => {
    const inv = checked(await evo.client.rpc('genesis_coach_create_athlete_invitation', { p_email: `qa-acc-nadie-${RUN}@example.com`, p_package_tier: 'EVOLUCION' }), 'crear invitación');
    const res = await edge(invWrong.token, onboardingBody(invWrong, inv.code));
    const prof = checked(await admin.from('athletes_profile').select('is_onboarded').eq('id', invWrong.profileId).single(), 'perfil');
    const row = checked(await admin.from('coach_athlete_invitations').select('status').eq('id', inv.invitation_id ?? inv.id).single(), 'invitación');
    ok('INV.4', 'Edge real: invitación nominal usada por OTRO correo rechazada, sin alta y la invitación sigue PENDING', '404/INVALID_OR_UNAUTHORIZED_INVITE_CODE/false/PENDING',
      `${res.status}/${res.body.code}/${prof.is_onboarded}/${row.status}`);
  });

  await step('INV.5', 'recuperación del borrador de alta', async () => {
    assignInviteCode(evo.profileId, COACH_CODE);
    const { context, page } = await guardedPage({ width: 430, height: 1400 });
    await login(page, draftA);
    await page.waitForURL(/\/client\/onboarding/, { timeout: 60000 });
    await page.getByPlaceholder('Ej: PRO-123456').fill(COACH_CODE);
    await page.getByPlaceholder('Nombre y Apellido').fill(draftA.fullName);
    await page.getByPlaceholder('25', { exact: true }).fill('34');
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByPlaceholder('70.5', { exact: true }).waitFor({ timeout: 30000 });
    await page.getByPlaceholder('70.5', { exact: true }).fill('81');
    await page.getByPlaceholder('175', { exact: true }).fill('176');
    await choose(page.getByTestId('onboarding-goal'), 'FAT_LOSS');
    const draftSaved = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().postDataJSON()?.action === 'SAVE_ONBOARDING_DRAFT', { timeout: 60000 });
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByTestId('defer-onboarding-photos').waitFor({ timeout: 30000 });
    await draftSaved;
    await page.waitForTimeout(1000);
    // Interrupción: recarga completa (como cerrar y volver a abrir la app).
    await page.reload();
    const resumed = await page.getByTestId('defer-onboarding-photos').waitFor({ timeout: 45000 }).then(() => true, () => false);
    const drafts = checked(await admin.from('athlete_onboarding_drafts').select('*').eq('user_id', draftA.id), 'borradores');
    const d = drafts[0] ?? {};
    const data = d.draft ?? d.payload ?? d.data ?? d;
    const prof = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id').eq('id', draftA.profileId).single(), 'perfil');
    ok('INV.5', 'alta interrumpida en el paso de fotos: tras recargar vuelve al mismo paso, 1 borrador con código, edad, peso, estatura y objetivo, y aún sin alta ni coach',
      'true/1/34/81/176/FAT_LOSS/false/null', `${resumed}/${drafts.length}/${data.age}/${data.weight}/${data.height}/${data.goal}/${prof.is_onboarded}/${prof.coach_id}`);
    if (!drafts.length || data.age === undefined) log(`  columnas del borrador: ${Object.keys(d).join(',')}`);
    await context.close();
  });

  // ================= R · rutas, sesión y estados de cuenta =================
  await step('R.1', 'ruta profunda sin sesión', async () => {
    const { context, page, navigations } = await guardedPage();
    await page.goto(`${APP}/coach/notifications`);
    await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 });
    await settle(page);
    ok('R.1', 'sin sesión: /coach/notifications muestra el acceso, sin datos ni bucle de navegación (≤ 3 navegaciones)', 'true/true',
      `${await page.locator('input[type="password"]').count() > 0}/${navigations.length <= 3}`);
    log(`  navegaciones: ${navigations.join(' → ')}`);
    await context.close();
  });
  await step('R.2', 'atleta en rutas de otro perfil', async () => {
    const { context, page } = await guardedPage();
    await login(page, evoA);
    const seen = [];
    for (const target of ['/coach', '/coach/settings', `/coach/client/${evoB.profileId}`, '/super-admin']) {
      await page.goto(`${APP}${target}`);
      await settle(page, 1200);
      seen.push(`${target.replace(evoB.profileId, ':id')}→${path(page)}`);
    }
    const leaked = await page.getByText(evoB.fullName).count();
    ok('R.2', 'atleta: /coach, /coach/settings, /coach/client/:id y /super-admin redirigen a /client, sin datos de otro atleta', 'true/0',
      `${seen.every((s) => s.endsWith('→/client'))}/${leaked}`);
    log(`  ${seen.join(' · ')}`);
    await context.close();
  });
  await step('R.3', 'coach en rutas de otro perfil', async () => {
    const { context, page } = await guardedPage();
    await login(page, evo);
    const seen = [];
    // /client admite el rol COACH con «modo atleta» (inmersión prevista en el diseño); sin perfil de atleta la guarda
    // debe DENEGAR o redirigir a /coach, nunca mostrar una pantalla de atleta.
    for (const target of ['/client', '/client/disciplina', '/client/arquitecto', '/super-admin']) {
      await page.goto(`${APP}${target}`);
      await settle(page, 1200);
      const denied = await page.getByText(/Acceso restringido|no encontr[óo] el perfil operacional|no permite utilizar este modo/).count() > 0;
      seen.push(`${target}→${path(page)}${denied ? ' (denegado)' : ''}`);
    }
    ok('R.3', 'coach: /client, /client/disciplina, /client/arquitecto y /super-admin → acceso denegado o redirección a /coach, sin pantalla de atleta', 'true',
      String(seen.every((s) => s.endsWith('→/coach') || s.endsWith('(denegado)'))));
    log(`  ${seen.join(' · ')}`);
    // Ficha de un atleta de OTRO coach por URL directa.
    await page.goto(`${APP}/coach/client/${otherA.profileId}`);
    await settle(page, 2500);
    const leaked = await page.getByText(otherA.fullName).count();
    const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 160);
    ok('R.4', 'coach: la ficha de un atleta de otro coach por URL directa no muestra su nombre ni sus datos', '0', String(leaked));
    log(`  pantalla mostrada: ${body}`);
    await context.close();
  });
  await step('R.5', 'cerrar sesión', async () => {
    const { context, page } = await guardedPage();
    await login(page, evoA);
    await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
    await page.locator('input[type="email"]').first().waitFor({ timeout: 30000 });
    const token = await page.evaluate((k) => localStorage.getItem(k), AUTH_KEY);
    await page.goto(`${APP}/client/disciplina`);
    await page.locator('input[type="email"]').first().waitFor({ timeout: 30000 });
    await settle(page, 800);
    const back = await page.getByText(evoA.fullName).count();
    ok('R.5', 'atleta: «Cerrar sesión» vuelve al acceso, borra la sesión local y una ruta protegida posterior pide acceso sin datos', 'null/true/0',
      `${token}/${await page.locator('input[type="password"]').count() > 0}/${back}`);
    await context.close();
  });
  await step('R.6', 'sesión caducada', async () => {
    const { context, page, navigations } = await guardedPage();
    await login(page, evoA);
    // Sesión guardada con el token vencido y una renovación inválida (como tras días sin abrir la app o una revocación).
    await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.expires_at = Math.floor(Date.now() / 1000) - 3600;
      s.refresh_token = 'invalido-qa';
      localStorage.setItem(k, JSON.stringify(s));
    }, AUTH_KEY);
    navigations.length = 0;
    await page.goto(`${APP}/client/disciplina`);
    const onLogin = await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
    await settle(page, 2500);
    const marker = await page.evaluate(() => sessionStorage.getItem('genesis:stale-bundle-reload-at'));
    ok('R.6', 'sesión caducada sin renovación posible: vuelve al acceso, sin bucle (≤ 4 navegaciones) ni recarga de recuperación de módulos', 'true/true/null',
      `${onLogin}/${navigations.length <= 4}/${marker}`);
    log(`  navegaciones: ${navigations.join(' → ')}`);
    await context.close();
  });
  await step('R.7', 'cuenta suspendida', async () => {
    checked(await admin.from('users_master').update({ account_status: 'SUSPENDED' }).eq('id', susp.id).select('id').single(), 'suspender');
    const { context, page } = await guardedPage();
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().fill(susp.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    const shown = await page.getByText('Cuenta suspendida').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
    await page.goto(`${APP}/client/disciplina`);
    await settle(page, 1500);
    const still = await page.getByText('Cuenta suspendida').count();
    const cap = checked(await evo.client.rpc('genesis_coach_athlete_capacity'), 'capacidad');
    ok('R.7', 'cuenta suspendida: pantalla «Cuenta suspendida» también en rutas profundas; no ocupa plaza del coach (2 activos de 3 programas)', 'true/true/2',
      `${shown}/${still > 0}/${cap.active}`);
    await context.close();
  });

  // ================= M · peticiones manipuladas =================
  await step('M.1', 'escalada de rol', async () => {
    const tryRole = await evoA.client.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', evoA.id).select('role');
    const after = checked(await admin.from('users_master').select('role,account_status').eq('id', evoA.id).single(), 'rol');
    const tryStatus = await susp.client.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', susp.id).select('account_status');
    const suspAfter = checked(await admin.from('users_master').select('account_status').eq('id', susp.id).single(), 'estado');
    ok('M.1', 'atleta: cambiar su rol a SUPER_ADMIN o reactivarse a sí mismo no surte efecto', 'ATHLETE/SUSPENDED',
      `${after.role}/${suspAfter.account_status}`);
    log(`  respuestas: rol ${tryRole.error ? errText(tryRole.error).slice(0, 90) : `${tryRole.data?.length ?? 0} filas`} · estado ${tryStatus.error ? errText(tryStatus.error).slice(0, 90) : `${tryStatus.data?.length ?? 0} filas`}`);
  });
  await step('M.2', 'escalada de plan', async () => {
    const tryCoach = await ign.client.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', ign.profileId).select('b2b_plan');
    const coachAfter = checked(await admin.from('coaches_profile').select('b2b_plan,subscription_tier').eq('id', ign.profileId).single(), 'plan coach');
    const tryAthlete = await evoA.client.from('athletes_profile').update({ b2c_plan: 'ELITE', coach_id: other.profileId }).eq('id', evoA.profileId).select('b2c_plan');
    const athleteAfter = checked(await admin.from('athletes_profile').select('b2c_plan,coach_id').eq('id', evoA.profileId).single(), 'plan atleta');
    const tryProgram = await evoA.client.from('athlete_programs').insert({ athlete_id: evoA.profileId, coach_id: evo.profileId, package_tier: 'ELITE', service_focus: 'BOTH', status: 'ACTIVE', duration_value: 1, duration_unit: 'YEAR', starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 365 * DAY).toISOString() });
    const programs = checked(await admin.from('athlete_programs').select('package_tier').eq('athlete_id', evoA.profileId), 'programas');
    ok('M.2', 'coach Ignición no se sube a Élite; atleta no cambia su plan ni su coach ni se crea un programa Élite', 'IGNICION/IGNICION/EVOLUCION/true/true/1:EVOLUCION',
      `${coachAfter.b2b_plan}/${coachAfter.subscription_tier}/${athleteAfter.b2c_plan}/${athleteAfter.coach_id === evo.profileId}/${Boolean(tryProgram.error)}/${programs.length}:${programs.map((p) => p.package_tier).join(',')}`);
    log(`  respuestas: coach ${tryCoach.error ? errText(tryCoach.error).slice(0, 90) : `${tryCoach.data?.length ?? 0} filas`} · atleta ${tryAthlete.error ? errText(tryAthlete.error).slice(0, 90) : `${tryAthlete.data?.length ?? 0} filas`}`);
  });
  await step('M.3', 'lecturas ajenas', async () => {
    const a1 = await evoA.client.from('athletes_profile').select('id').in('id', [evoB.profileId, otherA.profileId]);
    const a2 = await evoA.client.from('athlete_programs').select('id').in('athlete_id', [evoB.profileId, otherA.profileId]);
    const c1 = await other.client.from('athletes_profile').select('id').in('id', [evoA.profileId, evoB.profileId]);
    const c2 = await other.client.from('athlete_programs').select('id').eq('coach_id', evo.profileId);
    const c3 = await other.client.from('daily_logs').select('id').in('user_id', [evoA.id, evoB.id]);
    const n = (r) => (r.error ? `err` : r.data.length);
    ok('M.3', 'lecturas ajenas: atleta → perfiles y programas de otros 0; coach ajeno → perfiles, programas y diarios de atletas de otro coach 0', '0/0/0/0/0',
      `${n(a1)}/${n(a2)}/${n(c1)}/${n(c2)}/${n(c3)}`);
  });
  await step('M.4', 'RPC de otro rol', async () => {
    const asAthlete = await activate({ ...evo, client: evoA.client }, evoB);
    const foreign = await activate(other, evoB);
    const triage = await evoA.client.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: {} });
    ok('M.4', 'RPC de coach con sesión de atleta → GENESIS_PROGRAM_ACTOR_FORBIDDEN; coach ajeno → COACH_NOT_ASSIGNED; bandeja del coach con sesión de atleta → rechazo',
      'true/true/true', `${errText(asAthlete.error).includes('GENESIS_PROGRAM_ACTOR_FORBIDDEN')}/${errText(foreign.error).includes('GENESIS_PROGRAM_COACH_NOT_ASSIGNED')}/${Boolean(triage.error) || triage.data?.ok === false}`);
  });

  // ================= T · Trainer Pro: lb, series vacías, doble guardado e historial tras cambiar la rutina =================
  await step('T.1', 'registro en lb', async () => {
    const routine = [{ day: 1, title: `Acc D1 ${RUN}`, exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 2, reps: '8', rir: 2, restSets: '90s' }] }];
    checked(await admin.from('athletes_profile').update({ training_plan: routine, routine_status: 'APPROVED' }).eq('id', evoB.profileId).select('id').single(), 'rutina evoB');
    const { context, page, dialogs } = await guardedPage({ width: 390, height: 1400 });
    await login(page, evoB);
    let rpcCalls = 0;
    page.on('request', (r) => { if (r.url().includes('/rest/v1/rpc/genesis_athlete_complete_training_session')) rpcCalls += 1; });
    await page.goto(`${APP}/client/entrenamiento`);
    await page.locator('input[aria-label="Sentadilla serie 1 peso"]').waitFor({ timeout: 45000 });
    const lbDefault = await page.getByRole('button', { name: 'LB', exact: true }).getAttribute('aria-pressed');
    await page.locator('input[aria-label="Sentadilla serie 1 peso"]').fill('100');
    await page.locator('input[aria-label="Sentadilla serie 1 repeticiones"]').fill('8');
    await page.locator('input[aria-label="Sentadilla serie 1 RIR"]').fill('2');
    const saved = page.waitForResponse((r) => r.url().includes('/rest/v1/rpc/genesis_athlete_complete_training_session'), { timeout: 60000 });
    await page.getByRole('button', { name: /Completar Día/ }).dblclick();
    const response = await saved;
    await page.waitForTimeout(2500);
    const rows = checked(await admin.from('athlete_training_sessions').select('performance_data,workout_snapshot').eq('athlete_id', evoB.profileId), 'sesiones');
    const perf = rows[0]?.performance_data ?? {};
    const sets = perf.exercises?.[0]?.sets ?? [];
    const set1 = sets.find((s) => s.set_number === 1) ?? {};
    const set2 = sets.find((s) => s.set_number === 2);
    const set2Empty = !set2 || (set2.weight == null && set2.reps == null);
    ok('T.1', 'atleta (móvil): lb por defecto; 100 lb × 8 @RIR 2 en la serie 1 y la 2 vacía; doble clic → 1 llamada y 1 sesión; se guarda LB/100 sin convertir ni inventar la serie 2',
      'true/1/200/1/LB/100/8/2/true', `${lbDefault}/${rpcCalls}/${response.status()}/${rows.length}/${perf.weight_unit}/${set1.weight}/${set1.reps}/${set1.rir}/${set2Empty}`);
    if (dialogs.length) log(`  diálogos: ${dialogs.join(' | ')}`);
    await context.close();
    // El coach cambia la rutina después: la sesión registrada conserva su instantánea y sigue en el historial.
    checked(await admin.from('athletes_profile').update({ training_plan: [{ day: 1, title: 'Rutina nueva', exercises: [{ name: 'Peso Muerto', muscle: 'Espalda', sets: 3, reps: '5', rir: 2, restSets: '120s' }] }] }).eq('id', evoB.profileId).select('id').single(), 'cambiar rutina');
    const coachS = await guardedPage();
    await login(coachS.page, evo);
    await coachS.page.goto(`${APP}/coach/client/${evoB.profileId}?tab=history`);
    const card = coachS.page.getByTestId('athlete-statistics');
    await card.waitFor({ timeout: 45000 });
    await card.locator(':scope > summary').click();
    const report = coachS.page.getByTestId('training-report');
    await report.waitFor({ timeout: 45000 });
    await coachS.page.getByTestId('report-loading').waitFor({ state: 'detached', timeout: 45000 }).catch(() => {});
    await settle(coachS.page, 1500);
    // Cada sesión es una tarjeta plegada (fecha · día · título de la rutina registrada); el detalle se abre con su botón.
    const cards = report.getByTestId('session-card');
    const cardCount = await cards.count();
    const cardText = cardCount ? (await cards.first().innerText()).replace(/\s+/g, ' ') : '';
    if (cardCount) await cards.first().getByRole('button').first().click();
    const detail = report.getByTestId('session-detail');
    await detail.waitFor({ timeout: 20000 }).catch(() => {});
    const detailText = (await detail.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const after = checked(await admin.from('athlete_training_sessions').select('workout_snapshot').eq('athlete_id', evoB.profileId), 'sesiones');
    const snapshotKept = JSON.stringify(after[0]?.workout_snapshot ?? {}).includes('Sentadilla');
    const wrongKg = /\b100(?:[.,]0+)?\s*kg\b/i.test(detailText);
    ok('T.2', 'tras cambiar la rutina: la sesión conserva su instantánea; el historial del coach muestra 1 sesión con el título registrado y, al abrirla, Sentadilla con 100 lb (nunca 100 kg) y la serie 2 sin registro',
      'true/1/true/true/true/false/true', `${snapshotKept}/${cardCount}/${cardText.includes(`Acc D1 ${RUN}`)}/${/Sentadilla/.test(detailText)}/${/\b100(?:[.,]0+)?\s*lb\b/i.test(detailText)}/${wrongKg}/${await detail.locator('[data-state="absent"]').count() > 0}`);
    log(`  tarjeta: ${cardText.slice(0, 120)} · detalle: ${detailText.slice(0, 220)}`);
    await coachS.context.close();
  });

  // ================= CH · chat Realtime =================
  await step('CH.1', 'chat Realtime', async () => {
    const msg = (n) => `QA chat ${RUN} mensaje ${n}`;
    const coachS = await guardedPage();
    const athS = await guardedPage({ width: 390, height: 844 });
    await login(coachS.page, evo);
    await login(athS.page, evoA);
    const openConversation = async (page, name) => {
      await page.goto(`${APP}/chat`);
      const contact = page.locator('button').filter({ hasText: new RegExp(name, 'i') }).first();
      await contact.waitFor({ timeout: 45000 });
      await contact.click();
      await page.locator('button[aria-label="Enviar mensaje"] svg.lucide-send').waitFor({ timeout: 45000 }).catch(() => {});
      await settle(page, 1500);
    };
    await openConversation(coachS.page, evoA.fullName);
    await openConversation(athS.page, evo.fullName);
    const send = async (page, text) => {
      await page.getByLabel('Mensaje', { exact: true }).fill(text);
      await page.getByRole('button', { name: 'Enviar mensaje' }).click();
    };
    const seenIn = async (page, text, ms = 20000) => page.getByText(text, { exact: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
    const t0 = Date.now();
    await send(coachS.page, msg(1));
    const got1 = await seenIn(athS.page, msg(1));
    const latency = Date.now() - t0;
    await send(athS.page, msg(2));
    const got2 = await seenIn(coachS.page, msg(2));
    ok('CH.1', 'Realtime sin recargar: coach → atleta (móvil) y atleta → coach', 'true/true', `${got1}/${got2}`);
    log(`  latencia observada coach→atleta: ${latency} ms`);
    await send(coachS.page, msg(3));
    await seenIn(athS.page, msg(3));
    await athS.page.waitForTimeout(1500);
    const dupes = await Promise.all([1, 2, 3].map(async (n) => `${await athS.page.getByText(msg(n), { exact: true }).count()}${await coachS.page.getByText(msg(n), { exact: true }).count()}`));
    const rows = checked(await admin.from('chat_messages').select('id', { count: 'exact' }).or(`sender_id.eq.${evo.id},sender_id.eq.${evoA.id}`), 'mensajes');
    ok('CH.2', 'sin duplicados: cada mensaje aparece una vez en cada pantalla y hay 3 filas en la base', '11,11,11/3', `${dupes.join(',')}/${rows.length}`);
    // Reconexión: el atleta pierde la red, el coach escribe y el atleta recupera la conversación al volver.
    await athS.context.setOffline(true);
    await athS.page.waitForTimeout(4000);
    await send(coachS.page, msg(4));
    await coachS.page.getByText(msg(4), { exact: true }).first().waitFor({ timeout: 20000 });
    await athS.page.waitForTimeout(3000);
    await athS.context.setOffline(false);
    const got4 = await seenIn(athS.page, msg(4), 45000);
    let got4AfterReload = got4;
    if (!got4) { await athS.page.reload(); await openConversation(athS.page, evo.fullName); got4AfterReload = await seenIn(athS.page, msg(4), 20000); }
    ok('CH.3', 'reconexión: el mensaje enviado durante el corte llega al volver la red sin recargar', 'true', String(got4));
    if (!got4) log(`  sin recarga no llegó; tras recargar: ${got4AfterReload}`);
    await coachS.context.close();
    await athS.context.close();
    // Aislamiento: otro coach no lee la conversación ni ve a la atleta en su directorio.
    const foreignRead = await other.client.from('chat_messages').select('id').or(`sender_id.eq.${evo.id},recipient_id.eq.${evo.id}`);
    const outsider = await guardedPage();
    await login(outsider.page, other);
    await outsider.page.goto(`${APP}/chat`);
    await settle(outsider.page, 2500);
    const listed = await outsider.page.locator('button').filter({ hasText: new RegExp(evoA.fullName, 'i') }).count();
    const injected = await other.client.from('chat_messages').insert({ channel_type: 'PRIVATE', sender_id: evo.id, recipient_id: evoA.id, message: 'suplantado' });
    ok('CH.4', 'aislamiento: un coach ajeno lee 0 mensajes, no ve a la atleta en su directorio y no puede enviar en nombre de otro', '0/0/true',
      `${foreignRead.error ? 'err' : foreignRead.data.length}/${listed}/${Boolean(injected.error)}`);
    await outsider.context.close();
  });

  // ================= EN · textos del coach en inglés =================
  await step('EN.1', 'activación en inglés', async () => {
    const { context, page, dialogs } = await guardedPage({ width: 1280, height: 1000 }, 'en-US');
    await login(page, evoEn);
    await page.goto(`${APP}/coach/client/${evoEnA.profileId}`);
    await page.getByTestId('program-activate').waitFor({ timeout: 45000 });
    await page.getByTestId('program-activate').click();
    await page.getByTestId('program-status').waitFor({ timeout: 45000 }).catch(() => {});
    ok('EN.1', 'coach en inglés: el diálogo de confirmación de activación está en inglés y sin códigos internos', 'inglés sin códigos', dialogs[0] ?? '(sin diálogo)',
      Boolean(dialogs[0]) && !/[¿áéíóú]|\bdurante\b|\b(IGNICION|EVOLUCION|ELITE|DAY|WEEK|MONTH|YEAR)\b/.test(dialogs[0]));
    await context.close();
  });

  ok('N0', 'red: 0 peticiones al proyecto de producción', '0', String(sink.forbidden));
  ok('N1', 'sin errores de página', '0', String(sink.errors.length));
  if (sink.errors.length) log('  errores:', sink.errors.slice(0, 5).join(' || '));
} catch (error) {
  fatal = redact(error?.stack || error?.message || error).slice(0, 800);
  log('ERROR:', fatal);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try {
    const report = await cleanup();
    const left = Object.entries(report).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`);
    ok('Z', 'limpieza: 0 cuentas, perfiles, mensajes, avisos, programas, invitaciones y audit_logs QA', 'sin restos', left.length ? left.join(' ') : 'sin restos');
  } catch (error) {
    ok('Z', 'limpieza', 'sin error', redact(error.message), false);
  }
  const failed = results.filter((r) => !r.pass);
  log(`\nRESULTADO acceptance-gaps (${RUN}): ${results.length - failed.length}/${results.length}${fatal ? ' · con error fatal' : ''}`);
  for (const f of failed) log(`  FALLA ${f.id}: ${f.desc}`);
  process.exitCode = failed.length || fatal ? 1 : 0;
}

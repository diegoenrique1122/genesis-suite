// PUSH-ST · Prueba alojada de la prueba de push de la propia cuenta, SOLO en revisión (tmavvpogmyhecocmhrtz). Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/push-self-test-hosted-e2e.mjs [--no-ui]
// Requiere la migración 20261204170000_genesis_push_self_test instalada en revisión.
//   R   contrato de la RPC con sesiones reales: anónimo rechazado, sin suscripción, QUEUED, un único aviso, entregas solo para las
//       suscripciones activas de quien la pide, límite de 5 minutos, inglés, atleta, sin parámetro de destinatario y sin
//       cambios en suscripciones ni avisos de otras cuentas.
//   UI  el código candidato (vite local) contra Supabase de revisión: «Activar» registra una suscripción con la RPC real y
//       aparece «Enviar prueba»; el clic encola la prueba y muestra el mensaje; el segundo clic muestra el límite; el aviso
//       llega a la bandeja y su clic abre el inicio del rol. El servicio de push del navegador se SIMULA (revisión no tiene
//       claves VAPID): esto NO prueba la entrega real a un dispositivo.
//   D   observación del despachador de revisión sobre las entregas QA (informativa).
// Cuentas `qa-pst-<rol>-<corrida>@example.com` con contraseña aleatoria; limpieza en `finally` con recuento posterior.
// Toda la salida pasa por `redact` (claves, JWT, correos, UUID, endpoints y contraseña).
import { createECDH, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const API = `https://${REF}.supabase.co`;
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `pst${randomBytes(3).toString('hex')}`;
const REPO = resolve(import.meta.dirname, '../..');
const WITH_UI = !process.argv.includes('--no-ui');
const PORT = 5197;
const APP = `http://127.0.0.1:${PORT}`;

const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
if (readFileSync(resolve(REPO, 'supabase/.temp/project-ref'), 'utf8').trim() !== REF) throw new Error('El CLI no está enlazado a revisión');
const password = `${randomBytes(24).toString('base64url')}A9!`;

const SECRETS = [publicKey, adminKey, password];
function redact(value) {
  let text = String(value);
  for (const secret of SECRETS) text = text.split(secret).join('<secreto>');
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
    .replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/https:\/\/fcm\.googleapis\.com\/\S+/g, '<endpoint>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...parts) => process.stdout.write(`${redact(parts.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error.message}`); return result.data; };

const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
async function step(id, desc, fn) {
  try { await fn(); } catch (error) { ok(id, desc, 'sin error', redact(error?.message ?? error).slice(0, 260), false); }
}

const admin = createClient(API, adminKey, OPTS);
const users = [];
async function actor(type, label, locale = 'es') {
  const email = `qa-pst-${label}-${RUN}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `QA PST ${label}` } }), `createUser ${label}`).user;
  users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, publicKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  return { id: user.id, email, client, label };
}
// Suscripción ficticia registrada con la RPC real (endpoint de FCM inexistente: el servicio la rechazará si se despacha).
const fakeKey = () => createECDH('prime256v1').generateKeys().toString('base64url');
const subscribe = async (who, n) => checked(await who.client.rpc('genesis_register_push_subscription', {
  p_endpoint: `https://fcm.googleapis.com/fcm/send/qa-pst-${RUN}-${who.label}-${n}`,
  p_p256dh: fakeKey(), p_auth_secret: randomBytes(16).toString('base64url'), p_expires_at: null, p_user_agent: 'QA PUSH-ST',
}), `suscripción ${who.label}-${n}`);
const selfTest = (who, locale = 'es') => who.client.rpc('genesis_request_push_self_test', { p_locale: locale });
const notices = async (ids) => checked(await admin.from('system_notifications').select('id,recipient_id,recipient_role,title,message,type,resource_type,resource_id,read').in('recipient_id', ids).eq('type', 'PUSH_SELF_TEST'), 'avisos');
const jobsOf = async (notificationIds) => (notificationIds.length ? checked(await admin.from('push_delivery_jobs').select('id,notification_id,recipient_id,subscription_id,status').in('notification_id', notificationIds), 'entregas') : []);
const subsOf = async (ids) => checked(await admin.from('push_subscriptions').select('id,user_id,disabled_at,expires_at').in('user_id', ids), 'suscripciones');
const foreignSelfTests = async () => {
  let query = admin.from('system_notifications').select('*', { count: 'exact', head: true }).eq('type', 'PUSH_SELF_TEST');
  if (users.length) query = query.not('recipient_id', 'in', `(${users.join(',')})`);
  const { count, error } = await query;
  if (error) throw new Error(`avisos ajenos: ${error.message}`);
  return count;
};

async function cleanup() {
  if (users.length) checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos QA');
  if (users.length) checked(await admin.from('push_subscriptions').delete().in('user_id', users), 'suscripciones QA');
  if (users.length) checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit_logs QA');
  for (const id of [...users].reverse()) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado de cuenta QA falló:', error.message); }
  const countIn = async (table, column) => {
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, users);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return count;
  };
  let authUsers = 0;
  for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) authUsers += 1; }
  return {
    authUsers, usersMaster: await countIn('users_master', 'id'), notifications: await countIn('system_notifications', 'recipient_id'),
    subscriptions: await countIn('push_subscriptions', 'user_id'), jobs: await countIn('push_delivery_jobs', 'recipient_id'), auditLogs: await countIn('audit_logs', 'user_id'),
  };
}

let browser; let dev; let fatal = null;
try {
  const foreignBefore = await foreignSelfTests();
  const coachA = await actor('COACH', 'a');
  const coachB = await actor('COACH', 'b', 'en');
  const coachNone = await actor('COACH', 'none');
  const athlete = await actor('ATHLETE', 'ath');
  for (const [who, n] of [[coachA, 1], [coachA, 2], [coachA, 3], [coachB, 1], [athlete, 1]]) await subscribe(who, n);
  const subsA = await subsOf([coachA.id]);
  checked(await admin.from('push_subscriptions').update({ disabled_at: new Date().toISOString() }).eq('id', subsA[2].id).select('id').single(), 'desactivar suscripción 3 de A');
  const subsBefore = JSON.stringify((await subsOf(users)).sort((x, y) => x.id.localeCompare(y.id)));
  log(`corrida ${RUN}: 4 cuentas QA, 5 suscripciones ficticias (1 de A desactivada)`);

  await step('R.1', 'Anónimo: la RPC no es ejecutable', async () => {
    const anon = createClient(API, publicKey, OPTS);
    const r = await anon.rpc('genesis_request_push_self_test', { p_locale: 'es' });
    ok('R.1', 'Anónimo: la RPC no es ejecutable', 'error', r.error ? 'error' : JSON.stringify(r.data));
  });
  await step('R.2', 'Sin suscripción: NO_ACTIVE_SUBSCRIPTION y ningún aviso', async () => {
    const r = await selfTest(coachNone);
    ok('R.2', 'Sin suscripción: NO_ACTIVE_SUBSCRIPTION y ningún aviso', 'NO_ACTIVE_SUBSCRIPTION|0', `${r.data?.code ?? r.error?.message}|${(await notices([coachNone.id])).length}`);
  });
  let noticeA;
  await step('R.3', 'Coach A: QUEUED con 2 entregas (2 activas de 3)', async () => {
    const r = await selfTest(coachA);
    ok('R.3', 'Coach A: QUEUED con 2 entregas (2 activas de 3)', 'true|QUEUED|2', `${r.data?.allowed}|${r.data?.code ?? r.error?.message}|${r.data?.deliveries}`);
  });
  await step('R.4', 'Un único aviso PUSH_SELF_TEST de A, sin recurso, rol COACH, texto ES', async () => {
    const list = await notices([coachA.id]);
    noticeA = list[0];
    ok('R.4', 'Un único aviso PUSH_SELF_TEST de A, sin recurso, rol COACH, texto ES', '1|COACH|null|null|Prueba de avisos|false',
      `${list.length}|${noticeA?.recipient_role}|${noticeA?.resource_type}|${noticeA?.resource_id}|${noticeA?.title}|${noticeA?.read}`);
  });
  await step('R.5', 'Entregas de A: solo sus suscripciones activas', async () => {
    const jobs = await jobsOf([noticeA.id]);
    const active = new Set(subsA.slice(0, 2).map((s) => s.id));
    ok('R.5', 'Entregas de A: solo sus suscripciones activas', '2|true|true', `${jobs.length}|${jobs.every((j) => active.has(j.subscription_id))}|${jobs.every((j) => j.recipient_id === coachA.id)}`);
  });
  await step('R.6', 'Segunda petición de A: RATE_LIMITED y sigue habiendo un aviso', async () => {
    const r = await selfTest(coachA);
    ok('R.6', 'Segunda petición de A: RATE_LIMITED y sigue habiendo un aviso', 'RATE_LIMITED|1', `${r.data?.code ?? r.error?.message}|${(await notices([coachA.id])).length}`);
  });
  let noticeB;
  await step('R.7', 'Coach B (inglés): QUEUED con 1 entrega y texto EN', async () => {
    const r = await selfTest(coachB, 'en');
    [noticeB] = await notices([coachB.id]);
    ok('R.7', 'Coach B (inglés): QUEUED con 1 entrega y texto EN', 'QUEUED|1|Push test', `${r.data?.code ?? r.error?.message}|${r.data?.deliveries}|${noticeB?.title}`);
  });
  await step('R.8', 'Aislamiento: la entrega de B solo usa su suscripción; A no recibe nada nuevo', async () => {
    const jobsB = await jobsOf([noticeB.id]);
    const subsB = await subsOf([coachB.id]);
    ok('R.8', 'Aislamiento: la entrega de B solo usa su suscripción; A no recibe nada nuevo', `1|${subsB[0].id}|1`, `${jobsB.length}|${jobsB[0]?.subscription_id}|${(await notices([coachA.id])).length}`);
  });
  await step('R.9', 'Atleta: QUEUED y aviso con rol ATHLETE', async () => {
    const r = await selfTest(athlete);
    const [notice] = await notices([athlete.id]);
    ok('R.9', 'Atleta: QUEUED y aviso con rol ATHLETE', 'QUEUED|ATHLETE', `${r.data?.code ?? r.error?.message}|${notice?.recipient_role}`);
  });
  await step('R.10', 'No existe parámetro de destinatario (firma única p_locale)', async () => {
    const r = await coachNone.client.rpc('genesis_request_push_self_test', { p_locale: 'es', p_recipient_id: coachA.id });
    ok('R.10', 'No existe parámetro de destinatario (firma única p_locale)', 'PGRST202|1', `${r.error?.code ?? 'sin error'}|${(await notices([coachA.id])).length}`);
  });
  await step('R.11', 'Suscripciones intactas y ningún aviso PUSH_SELF_TEST fuera de las cuentas QA', async () => {
    const subsAfter = JSON.stringify((await subsOf(users)).sort((x, y) => x.id.localeCompare(y.id)));
    ok('R.11', 'Suscripciones intactas y ningún aviso PUSH_SELF_TEST fuera de las cuentas QA', `true|${foreignBefore}`, `${subsAfter === subsBefore}|${await foreignSelfTests()}`);
  });

  if (WITH_UI) {
    // Clave pública P-256 de un solo uso para la compilación local: habilita el botón; nada se firma con ella.
    const vapidPublic = createECDH('prime256v1').generateKeys().toString('base64url');
    const env = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_ANON_KEY: publicKey, VITE_GENESIS_VAPID_PUBLIC_KEY: vapidPublic };
    delete env.GENESIS_REVIEW_ADMIN_KEY;
    dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: REPO, env, stdio: 'ignore' });
    for (let i = 0; ; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } if (i > 100) throw new Error('Vite no arrancó'); await sleep(200); }
    const ui = await actor('COACH', 'ui');
    browser = await chromium.launch({ executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync) });
    const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
    await context.grantPermissions(['notifications'], { origin: APP });
    // Simula el servicio de push del navegador (sin FCM): mismo contrato que PushSubscription para la app.
    await context.addInitScript(({ endpoint, p256dh, auth }) => {
      const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0)).buffer;
      const make = () => ({ endpoint, expirationTime: null, options: { userVisibleOnly: true }, getKey: (k) => b64(k === 'p256dh' ? p256dh : auth),
        toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }), unsubscribe: async () => { localStorage.removeItem('qa-pst-sub'); return true; } });
      PushManager.prototype.getSubscription = async function getSubscription() { return localStorage.getItem('qa-pst-sub') ? make() : null; };
      PushManager.prototype.subscribe = async function subscribe() { localStorage.setItem('qa-pst-sub', '1'); return make(); };
    }, { endpoint: `https://fcm.googleapis.com/fcm/send/qa-pst-${RUN}-ui-1`, p256dh: fakeKey(), auth: randomBytes(16).toString('base64url') });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(APP);
    await page.locator('input[type=email]').fill(ui.email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/\/coach$/, { timeout: 30000 });
    const openCenter = async () => {
      await page.getByRole('button', { name: 'Abrir notificaciones', exact: true }).click();
      const center = page.getByRole('dialog', { name: 'Centro de notificaciones', exact: true });
      await center.waitFor();
      return center;
    };
    let center = await openCenter();
    await step('U.1', 'Sin suscripción no aparece «Enviar prueba»; «Activar» registra la suscripción con la RPC real', async () => {
      const before = await center.getByRole('button', { name: 'Enviar prueba', exact: true }).count();
      await center.getByRole('button', { name: 'Activar', exact: true }).click();
      await center.getByText('Dispositivo registrado para Push.', { exact: true }).waitFor({ timeout: 20000 });
      const subs = await subsOf([ui.id]);
      ok('U.1', 'Sin suscripción no aparece «Enviar prueba»; «Activar» registra la suscripción con la RPC real', '0|1|true', `${before}|${subs.length}|${subs[0]?.disabled_at === null}`);
    });
    await step('U.2', '«Enviar prueba» encola un aviso propio y muestra el mensaje', async () => {
      await center.getByRole('button', { name: 'Enviar prueba', exact: true }).click();
      await center.getByText('Prueba en cola: debería llegar en menos de un minuto a tus dispositivos con Push activado.', { exact: true }).waitFor({ timeout: 20000 });
      const list = await notices([ui.id]);
      const jobs = await jobsOf(list.map((n) => n.id));
      ok('U.2', '«Enviar prueba» encola un aviso propio y muestra el mensaje', '1|1', `${list.length}|${jobs.length}`);
    });
    await step('U.3', 'Segundo clic: mensaje de límite y ningún aviso nuevo', async () => {
      await center.getByRole('button', { name: 'Enviar prueba', exact: true }).click();
      await center.getByText('Ya pediste una prueba hace poco. Espera 5 minutos.', { exact: true }).waitFor({ timeout: 20000 });
      ok('U.3', 'Segundo clic: mensaje de límite y ningún aviso nuevo', 1, (await notices([ui.id])).length);
    });
    // La campana solo vive en el panel /coach, que es también el destino del aviso: se comprueba cierre, ruta y lectura.
    await step('U.4', 'El aviso aparece en la bandeja (tras recargar) y su clic lleva al inicio del coach y lo marca leído', async () => {
      await page.keyboard.press('Escape');
      await page.goto(`${APP}/coach`);
      center = await openCenter();
      const item = center.getByRole('button').filter({ hasText: 'Aviso de prueba solicitado desde tu cuenta.' });
      await item.first().waitFor({ timeout: 20000 });
      await item.first().click();
      await page.waitForURL(/\/coach$/, { timeout: 15000 });
      let read = false;
      for (let i = 0; i < 30 && !read; i += 1) { read = (await notices([ui.id]))[0]?.read === true; if (!read) await sleep(150); }
      ok('U.4', 'El aviso aparece en la bandeja (tras recargar) y su clic lleva al inicio del coach y lo marca leído', '/coach|0|true',
        `${new URL(page.url()).pathname}|${await page.getByRole('dialog', { name: 'Centro de notificaciones', exact: true }).count()}|${read}`);
    });
    await step('U.5', '«Desactivar» quita «Enviar prueba» y desactiva la suscripción propia', async () => {
      center = await openCenter();
      await center.getByRole('button', { name: 'Desactivar', exact: true }).click();
      await center.getByText('Push desactivado en este navegador.', { exact: true }).waitFor({ timeout: 20000 });
      const subs = await subsOf([ui.id]);
      ok('U.5', '«Desactivar» quita «Enviar prueba» y desactiva la suscripción propia', '0|true', `${await center.getByRole('button', { name: 'Enviar prueba', exact: true }).count()}|${subs.every((s) => s.disabled_at !== null)}`);
    });
    ok('U.6', 'Sin errores de página', 0, pageErrors.length);
  }

  // D · Despachador de revisión (cron cada minuto) sobre las entregas QA: solo se informa.
  const all = await notices(users);
  let statuses = {};
  for (let i = 0; i < 9; i += 1) {
    const jobs = await jobsOf(all.map((n) => n.id));
    statuses = jobs.reduce((acc, j) => ({ ...acc, [j.status]: (acc[j.status] ?? 0) + 1 }), {});
    if (!statuses.PENDING && !statuses.pending) break;
    await sleep(10000);
  }
  log(`INFO D.1 | estado de las entregas QA tras el despachador de revisión: ${JSON.stringify(statuses)}`);
} catch (error) {
  fatal = error;
  log('ERROR fatal:', error?.message ?? error);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dev) dev.kill();
  const report = await cleanup().catch((e) => ({ error: e.message }));
  log(`LIMPIEZA ${JSON.stringify(report)}`);
  const failed = results.filter((r) => !r.pass).length;
  const residue = Object.values(report).some((v) => typeof v !== 'number' || v !== 0);
  log(`RESUMEN ${results.length - failed}/${results.length} PASS · residuos ${residue ? 'SÍ' : 'no'}${fatal ? ' · ERROR FATAL' : ''}`);
  process.exit(failed || residue || fatal ? 1 : 0);
}

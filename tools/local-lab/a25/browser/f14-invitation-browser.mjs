// Alta iniciada por el coach con invitación nominal (navegador). SOLO genesis-a25 y cuentas ficticias.
// Recorrido: «Invitar atleta» (coach) → enlace → registro del atleta con sus credenciales → onboarding con las tres fotos →
// el atleta aparece vinculado en el panel del coach. También: correo distinto, revocación, coach ajeno, compatibilidad con códigos
// genéricos y la compuerta apagada (paquete compilado sin la variable).
//
// Lo que NO es real aquí (el laboratorio no lo tiene) y cómo se sustituye; ver docs/GENESIS_F1_4_INVITACION_NOMINAL.md:
//  - Registro (Auth): el laboratorio tiene el alta pública desactivada. La llamada de registro del navegador (`/auth/v1/signup`) se
//    atiende desde esta prueba con la API de administración de GoTrue (misma cuenta, mismo disparador de alta) y devuelve una SESIÓN
//    REAL de GoTrue. Las contraseñas son efímeras, las escribe el atleta en el formulario y solo viven en memoria.
//  - Función Edge `genesis-athlete-boundary`: no hay entorno de funciones. La petición del navegador se atiende desde esta prueba con
//    la MISMA cadena de servidor que ejecuta la función (RPC de frontera con service_role, actor y sesión leídos del JWT real). La
//    capa HTTP de la función Edge (verificación de JWT, CORS, mapeo de códigos) NO se ejecuta.
//  - Storage: la subida de las tres fotos se atiende desde esta prueba y deja tres filas en una tabla temporal `storage.objects`
//    (solo el nombre que la función lee); la API real de Storage NO se ejecuta.
// Ningún código ni enlace se imprime, se captura en pantalla ni se guarda: al final se comprueba en el informe y en los registros.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { CONTAINER, REPO, assertTarget, record, results, sql, writeReport } from '../harness.mjs';
import { NOAUTH, bootstrapLab } from '../bootstrap.mjs';
import { APP_URL, buildApp, launch, login, newGuardedContext, startApp, startPreview, watch } from './browser-harness.mjs';

const RUN = randomBytes(3).toString('hex');
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261130120000_genesis_athlete_nominal_invitation.sql'), 'utf8');
const RESOLVE = "'public.resolve_coach_invite(text)'::regprocedure";
const COMPLETE = "'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure";
const defB64 = (fn) => sql(`select encode(convert_to(pg_get_functiondef(${fn}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
const defText = (b64) => Buffer.from(b64, 'base64').toString('utf8');
const adminSql = (text) => {
  assertTarget();
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL (supabase_admin) falló: ${r.stderr.trim()}`);
  return r.stdout;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), pass);
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

assertTarget();
let app; let browser; let exitCode = 1; let def0; let applied = false; let storageCreated = false; let triggerInstalled = false;
const made = []; const secrets = []; const dialogsAll = [];
const sink = { errors: [], bad: [], apiRequests: 0, blocked: new Set(), tolerate: false };

try {
  const boot = await bootstrapLab({ run: `f14b${RUN}`, probe: false });
  const { A, env, credentials } = boot;
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
  const coachEId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
  const coachBId = sql(`select id from public.coaches_profile where user_id='${A.coachB.id}';`)[0][0];

  def0 = { resolve: defB64(RESOLVE), complete: defB64(COMPLETE) };
  sql(MIGRATION); applied = true;
  adminSql('create trigger on_genesis_auth_user_created after insert on auth.users for each row execute function private.handle_genesis_auth_signup();');
  triggerInstalled = true;
  if (adminSql("select to_regclass('storage.objects') is null;").trim() === 't') {
    adminSql(`create table storage.buckets (id text primary key, name text);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz default now());
grant usage on schema storage to postgres; grant all on storage.buckets, storage.objects to postgres;
insert into storage.buckets values ('athlete_evidence', 'athlete_evidence');`);
    storageCreated = true;
  }
  ok('M0', 'migración aplicada solo en genesis-a25 (las dos funciones cambian de definición)', 'true', String(defB64(RESOLVE) !== def0.resolve && defB64(COMPLETE) !== def0.complete));

  const statusOfEmail = (email) => sql(`select status from public.coach_athlete_invitations where invited_email='${email}' order by created_at desc limit 1;`)[0]?.[0] ?? 'ninguna';
  const athleteRow = (email) => sql(`select (ap.coach_id is not null)::text, coalesce(ap.is_onboarded,false)::text, coalesce(ap.b2c_plan,'-') from public.athletes_profile ap join public.users_master u on u.id=ap.user_id where u.email='${email}';`)[0]?.join('/') ?? 'sin perfil';

  // ---------- Emulación de lo que el laboratorio no tiene (ver cabecera) ----------
  const corsFor = (request) => ({
    'access-control-allow-origin': '*',
    'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
  });
  const edgeLog = [];
  const sessionClaims = (bearer) => {
    try { return JSON.parse(Buffer.from(String(bearer).replace(/^Bearer /i, '').split('.')[1], 'base64url').toString('utf8')); } catch { return {}; }
  };
  const fail = (action, code, status) => ({ status, contentType: 'application/json', body: JSON.stringify({ ok: false, allowed: false, code, action }) });
  async function installEmulation(context) {
    await context.route('**/auth/v1/signup**', async (route) => {
      const request = route.request();
      const headers = corsFor(request);
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = request.postDataJSON();
      const created = await admin.auth.admin.createUser({ email: body.email, password: body.password, email_confirm: true, user_metadata: body.data });
      if (created.error) return route.fulfill({ status: 422, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ code: 422, msg: 'No se pudo crear la cuenta' }) });
      const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
      const si = await client.auth.signInWithPassword({ email: body.email, password: body.password });
      return route.fulfill({ status: 200, headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ ...si.data.session, user: si.data.user }) });
    });
    await context.route('**/functions/v1/genesis-athlete-boundary', async (route) => {
      const request = route.request();
      const cors = corsFor(request);
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const body = request.postDataJSON() ?? {};
      const claims = sessionClaims(request.headers().authorization);
      const action = String(body.action ?? '').toUpperCase();
      const actor = { p_actor_user_id: claims.sub, p_actor_session_id: claims.session_id };
      const reply = (r) => route.fulfill({ ...r, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
      edgeLog.push(action);
      if (!claims.sub || !claims.session_id) return reply(fail(action, 'AUTH_CLAIMS_INVALID', 401));
      if (action === 'GET_ONBOARDING_DRAFT') return reply({ status: 200, body: JSON.stringify({ ok: true, allowed: true, code: 'OK', action, draft: null }) });
      if (action === 'SAVE_ONBOARDING_DRAFT') return reply({ status: 200, body: JSON.stringify({ ok: true, allowed: true, code: 'OK', action, draft: body.draft }) });
      if (action === 'RESOLVE_COACH_INVITE') {
        const code = String(body.code ?? '').toUpperCase();
        const { data, error } = await admin.rpc('genesis_athlete_resolve_coach_invite', { ...actor, p_code: code });
        if (error) return reply(fail(action, 'BOUNDARY_EXECUTION_FAILED', 500));
        if (!data?.allowed) return reply(fail(action, data?.code ?? 'INVITE_NOT_FOUND', 404));
        return reply({ status: 200, body: JSON.stringify({ ok: true, allowed: true, code: 'OK', action, coach_id: data.coach_id, coach_user_id: data.coach_user_id, coach_name: data.coach_name, athlete_plan: String(data.athlete_plan).toUpperCase() }) });
      }
      if (action === 'COMPLETE_ONBOARDING') {
        const { data, error } = await admin.rpc('genesis_athlete_complete_onboarding', {
          ...actor, p_code: String(body.code ?? '').toUpperCase(), p_full_name: body.fullName, p_age: body.age, p_weight: body.weight, p_height: body.height, p_gender: body.gender, p_goal: body.goal,
          p_injuries: body.injuries, p_front_url: body.frontPath, p_side_url: body.sidePath, p_back_url: body.backPath, p_legal_accepted: body.legalAccepted === true,
        });
        if (error) return reply(fail(action, (error.message.match(/[A-Z][A-Z_]{6,}/)?.[0]) ?? 'BOUNDARY_EXECUTION_FAILED', 400));
        if (!data?.allowed) return reply(fail(action, data?.code ?? 'ACTOR_FORBIDDEN', 403));
        return reply({ status: 200, body: JSON.stringify({ ok: true, allowed: true, code: 'OK', action, athlete_id: data.athlete_id, coach_id: data.coach_id, coach_user_id: data.coach_user_id, athlete_plan: String(data.athlete_plan).toUpperCase() }) });
      }
      return reply({ status: 200, body: JSON.stringify({ ok: true, allowed: true, code: 'OK', action }) });
    });
    await context.route('**/storage/v1/object/athlete_evidence/**', async (route) => {
      const request = route.request();
      const cors = corsFor(request);
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const claims = sessionClaims(request.headers().authorization);
      const name = decodeURIComponent(new URL(request.url()).pathname.split('/storage/v1/object/athlete_evidence/')[1]);
      // La política real de Storage exige que la primera carpeta sea el propio atleta: se comprueba igual.
      const owns = sql(`select count(*) from public.athletes_profile where id='${name.split('/')[0].replace(/[^0-9a-f-]/gi, '')}' and user_id='${String(claims.sub).replace(/[^0-9a-f-]/gi, '')}';`)[0][0] === '1';
      if (!owns) return route.fulfill({ status: 403, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) });
      sql(`insert into storage.objects (bucket_id, name, owner) values ('athlete_evidence', '${name.replace(/'/g, "''")}', '${String(claims.sub).replace(/[^0-9a-f-]/gi, '')}');`);
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ Id: randomBytes(8).toString('hex'), Key: `athlete_evidence/${name}` }) });
    });
  }

  const newPage = async (tag, { emulate = false } = {}) => {
    const ctx = await newGuardedContext(browser, { viewport: { width: 1200, height: 1700 } }, sink);
    if (emulate) await installEmulation(ctx);
    const page = await ctx.newPage();
    watch(page, sink, tag);
    page.on('dialog', async (d) => { dialogsAll.push({ tag, type: d.type(), message: d.message() }); await d.accept(); });
    return { ctx, page, tag };
  };
  const coachLogin = async (who, tag) => {
    const c = await newPage(tag);
    await login(c.page, A[who].email, credentials[who]);
    return c;
  };
  const openPanel = async (page) => {
    await page.getByTestId('coach-invitations').waitFor({ timeout: 40000 });
    if (!(await page.getByTestId('invite-email').count())) await page.getByTestId('invite-toggle').click();
    await page.getByTestId('invite-email').waitFor({ timeout: 10000 });
  };
  const createInvite = async (page, email, tier) => {
    await page.getByTestId('invite-email').fill(email);
    await page.getByTestId('invite-tier').selectOption(tier);
    await page.getByTestId('invite-create').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="invite-created"]') || document.querySelector('[data-testid="invite-error"]'), null, { timeout: 20000 });
  };
  // Alta del atleta desde el enlace (o sin él): registro, onboarding de 4 pasos con tres fotos y envío.
  async function athleteJourney({ link = null, email, name, codeToType = null, stopAfterResolve = false, tag }) {
    const a = await newPage(tag, { emulate: true });
    const password = randomBytes(12).toString('base64url');
    await a.page.goto(link ?? `${APP_URL}/register/athlete`);
    const notice = await a.page.getByTestId('invite-notice').count();
    const urlHasInvite = /invite=/.test(a.page.url());
    await a.page.locator('input[type="email"]').fill(email);
    await a.page.locator('input[type="password"]').fill(password);
    await a.page.locator('form button[type="submit"]').click();
    await a.page.waitForURL(/\/client\/onboarding/, { timeout: 40000 });
    const codeInput = a.page.locator('input[placeholder="Ej: PRO-123456"]');
    await codeInput.waitFor({ timeout: 30000 });
    const prefilled = (await codeInput.inputValue()).length > 0;
    if (codeToType) await codeInput.fill(codeToType);
    await a.page.locator('input[placeholder="Nombre y Apellido"]').fill(name);
    await a.page.locator('input[placeholder="25"]').fill('31');
    const dialogsBefore = dialogsAll.length;
    await a.page.locator('form button[type="submit"]').click();
    const out = { a, notice, urlHasInvite, prefilled, reachedStep2: false, error: null };
    try {
      await a.page.locator('input[placeholder="70.5"]').waitFor({ timeout: 12000 });
      out.reachedStep2 = true;
      out.atStep2 = `${athleteRow(email)}/${statusOfEmail(email)}`;
    } catch {
      out.error = dialogsAll.slice(dialogsBefore).map((d) => d.message).join(' | ') || '(sin aviso)';
      return out;
    }
    if (stopAfterResolve) return out;
    await a.page.locator('input[placeholder="70.5"]').fill('80');
    await a.page.locator('input[placeholder="175"]').fill('176');
    await a.page.locator('form button[type="submit"]').click();
    const files = a.page.locator('input[type="file"]');
    await files.first().waitFor({ state: 'attached', timeout: 10000 });
    for (let i = 0; i < 3; i += 1) {
      await files.nth(i).setInputFiles({ name: `foto${i}.png`, mimeType: 'image/png', buffer: PNG });
      await a.page.waitForFunction((n) => document.body.innerText.split('Cargada').length - 1 >= n, i + 1, { timeout: 20000 });
    }
    await a.page.locator('form button[type="submit"]').click();
    await a.page.locator('label').filter({ has: a.page.locator('input[type="checkbox"]') }).click(); // la casilla está oculta: se acepta con su etiqueta, como el atleta
    const before = dialogsAll.length;
    await a.page.locator('form button[type="submit"]').click();
    for (let i = 0; i < 60 && !dialogsAll.slice(before).some((d) => d.type === 'alert'); i += 1) await sleep(250);
    out.finalAlert = dialogsAll.slice(before).find((d) => d.type === 'alert')?.message ?? '';
    return out;
  }

  app = await startApp(env, { invitations: true });
  browser = await launch();
  // Calentamiento: la primera carga del servidor de desarrollo optimiza dependencias y puede superar los 30 s por defecto.
  const warm = await newPage('warm');
  await warm.page.goto(`${APP_URL}/register/athlete`, { timeout: 180000 });
  await warm.page.locator('input[type="email"]').waitFor({ timeout: 120000 });
  await warm.ctx.close();

  // ---------- J1: el coach crea invitaciones desde «Invitar atleta» ----------
  const emailMain = `a25-f14b${RUN}-atleta@a25.test`;
  const emailWrongInvite = `a25-f14b${RUN}-invitado@a25.test`;
  const emailRevoke = `a25-f14b${RUN}-revocado@a25.test`;
  const c = await coachLogin('coachE', 'coach');
  await openPanel(c.page);
  ok('J1.1', 'el panel del coach muestra «Invitar atleta» (compuerta encendida) con los tres paquetes para un coach Élite', 'true/3', `${(await c.page.getByTestId('coach-invitations').innerText()).includes('Invitar atleta')}/${await c.page.getByTestId('invite-tier').locator('option').count()}`);
  await createInvite(c.page, emailMain, 'ELITE');
  const linkMain = await c.page.getByTestId('invite-link').inputValue();
  secrets.push(linkMain.split('invite=')[1] ? decodeURIComponent(linkMain.split('invite=')[1]) : 'x');
  ok('J1.2', 'al crear, el coach recibe el enlace una sola vez (mismo origen, ruta de registro del atleta y código en el parámetro) y la invitación queda PENDIENTE', 'true/PENDING', `${linkMain.startsWith(`${APP_URL}/register/athlete?invite=INV-`)}/${statusOfEmail(emailMain)}`);
  ok('J1.3', 'la lista del coach muestra la invitación pendiente con el correo y la opción de revocar, sin código visible', 'PENDING/1/false', `${await c.page.locator(`[data-testid="invite-row"][data-email="${emailMain}"]`).getAttribute('data-status')}/${await c.page.locator(`[data-testid="invite-row"][data-email="${emailMain}"] [data-testid="invite-revoke"]`).count()}/${(await c.page.getByTestId('invite-list').innerText()).includes('INV-')}`);
  await createInvite(c.page, emailMain, 'IGNICION');
  ok('J1.4', 'invitar de nuevo al mismo correo mientras hay una pendiente se rechaza con aviso y sin fila nueva', 'true/1', `${/pendiente/i.test((await c.page.getByTestId('invite-error').innerText()) || '')}/${sql(`select count(*) from public.coach_athlete_invitations where invited_email='${emailMain}';`)[0][0]}`);
  const b = await coachLogin('coachB', 'coachB');
  await openPanel(b.page);
  ok('J1.5', 'un coach Ignición solo ve los paquetes que su plan permite (sin Élite)', '2/false', `${await b.page.getByTestId('invite-tier').locator('option').count()}/${(await b.page.getByTestId('invite-tier').innerText()).includes('Élite')}`);
  ok('J1.6', 'el otro coach no ve la invitación del primero', '0', String(await b.page.locator(`[data-testid="invite-row"][data-email="${emailMain}"]`).count()));
  await b.ctx.close();

  // ---------- J2: recorrido completo del atleta con el enlace ----------
  const j = await athleteJourney({ link: linkMain, email: emailMain, name: 'Atleta Invitado F14', tag: 'atleta' });
  ok('J2.1', 'abrir el enlace muestra el aviso de invitación, el código se retira de la URL y se precarga en el onboarding', 'true/false/true', `${j.notice > 0}/${j.urlHasInvite}/${j.prefilled}`);
  ok('J2.2', 'el atleta se registró con sus propias credenciales: cuenta ATLETA activa creada por el registro', 'ATHLETE/ACTIVE', sql(`select role::text, account_status::text from public.users_master where email='${emailMain}';`)[0]?.join('/'));
  ok('J2.3', 'resolver la invitación no vinculó al atleta: al llegar al paso 2 seguía sin coach y con la invitación PENDIENTE', 'true/false/PENDING', `${j.reachedStep2}/${j.atStep2?.split('/')[0] === 'true' ? 'true' : 'false'}/${j.atStep2?.split('/').pop()}`);
  ok('J2.4', 'el alta completa terminó con el aviso de contrato firmado', 'true', String(/Contrato firmado/.test(j.finalAlert ?? '')));
  ok('J2.5', 'el atleta quedó vinculado con el paquete invitado (Élite) y el alta completa; la invitación pasó a ACEPTADA', 'true/true/ELITE/ACCEPTED', `${athleteRow(emailMain)}/${statusOfEmail(emailMain)}`);
  ok('J2.6', 'las tres fotos se subieron a athlete_evidence (tres objetos de la semana 0) y quedaron registradas en la fila de la semana 0', '3/3', `${sql(`select count(*) from storage.objects o join public.athletes_profile ap on o.name like ap.id::text || '/week_0/%' join public.users_master u on u.id=ap.user_id where u.email='${emailMain}';`)[0][0]}/${sql(`select (front_path is not null)::int+(side_path is not null)::int+(back_path is not null)::int from public.athlete_photos p join public.athletes_profile ap on ap.id=p.athlete_id join public.users_master u on u.id=ap.user_id where u.email='${emailMain}' and p.week_number=0;`)[0][0]}`);
  ok('J2.7', 'el navegador del atleta llegó a su portal y la función de frontera atendió resolver y completar', 'true/true', `${/\/client(\/|$)/.test(j.a.page.url()) && !/onboarding/.test(j.a.page.url())}/${edgeLog.includes('RESOLVE_COACH_INVITE') && edgeLog.includes('COMPLETE_ONBOARDING')}`);
  await j.a.ctx.close();
  made.push(emailMain);

  // ---------- J3: el atleta aparece vinculado en el panel del coach ----------
  await c.page.goto(`${APP_URL}/coach`);
  await c.page.getByText('Atleta Invitado F14').first().waitFor({ timeout: 40000 });
  ok('J3.1', 'el atleta aparece en el panel del coach (roster) con su nombre', 'true', 'true');
  await openPanel(c.page);
  ok('J3.2', 'la lista de invitaciones del coach la muestra como ACEPTADA y sin opción de revocar', 'ACCEPTED/0', `${await c.page.locator(`[data-testid="invite-row"][data-email="${emailMain}"]`).getAttribute('data-status')}/${await c.page.locator(`[data-testid="invite-row"][data-email="${emailMain}"] [data-testid="invite-revoke"]`).count()}`);
  ok('J3.3', 'el coach recibió el aviso de «Sala de Espera» del atleta', '1', sql(`select count(*) from public.system_notifications where recipient_id='${A.coachE.id}' and type='NEW_ATHLETE' and message like '%Atleta Invitado F14%';`)[0][0]);

  // ---------- J4: correo distinto ----------
  await createInvite(c.page, emailWrongInvite, 'EVOLUCION');
  const linkWrong = await c.page.getByTestId('invite-link').inputValue();
  secrets.push(decodeURIComponent(linkWrong.split('invite=')[1]));
  const emailOther = `a25-f14b${RUN}-otro@a25.test`;
  const w = await athleteJourney({ link: linkWrong, email: emailOther, name: 'Otro Atleta F14', stopAfterResolve: true, tag: 'otro' });
  ok('J4.1', 'un atleta con OTRO correo abre el enlace: no pasa del paso 1 (aviso de código no válido), sin vincular y la invitación sigue PENDIENTE', 'false/false/PENDING', `${w.reachedStep2}/${athleteRow(emailOther).startsWith('true')}/${statusOfEmail(emailWrongInvite)}`);
  await w.a.ctx.close();

  // ---------- J5: revocar desde el panel ----------
  await c.page.goto(`${APP_URL}/coach`);
  await openPanel(c.page);
  await c.page.locator(`[data-testid="invite-row"][data-email="${emailWrongInvite}"] [data-testid="invite-revoke"]`).click();
  await c.page.locator(`[data-testid="invite-row"][data-email="${emailWrongInvite}"][data-status="REVOKED"]`).waitFor({ timeout: 20000 });
  ok('J5.1', 'el coach revoca la invitación desde el panel: queda REVOCADA en pantalla y en la base de datos, sin opción de revocar de nuevo', 'REVOKED/REVOKED/0', `${await c.page.locator(`[data-testid="invite-row"][data-email="${emailWrongInvite}"]`).getAttribute('data-status')}/${statusOfEmail(emailWrongInvite)}/${await c.page.locator(`[data-testid="invite-row"][data-email="${emailWrongInvite}"] [data-testid="invite-revoke"]`).count()}`);
  const rv = await athleteJourney({ link: linkWrong, email: emailWrongInvite, name: 'Revocado Atleta F14', stopAfterResolve: true, tag: 'revocada' });
  ok('J5.2', 'el atleta con el correo correcto pero con la invitación revocada no avanza y no se vincula', 'false/false', `${rv.reachedStep2}/${athleteRow(emailWrongInvite).startsWith('true')}`);
  await rv.a.ctx.close();

  // ---------- J6: invitación vencida ----------
  await createInvite(c.page, emailRevoke, 'IGNICION');
  const linkExpired = await c.page.getByTestId('invite-link').inputValue();
  secrets.push(decodeURIComponent(linkExpired.split('invite=')[1]));
  sql(`update public.coach_athlete_invitations set expires_at = now() - interval '1 minute' where invited_email='${emailRevoke}';`);
  const ex = await athleteJourney({ link: linkExpired, email: emailRevoke, name: 'Vencido Atleta F14', stopAfterResolve: true, tag: 'vencida' });
  ok('J6.1', 'una invitación vencida no avanza aunque el correo coincida', 'false/false', `${ex.reachedStep2}/${athleteRow(emailRevoke).startsWith('true')}`);
  await ex.a.ctx.close();
  await c.page.goto(`${APP_URL}/coach`);
  await openPanel(c.page);
  ok('J6.2', 'la lista del coach la muestra como CADUCADA sin opción de revocar', 'EXPIRED/0', `${await c.page.locator(`[data-testid="invite-row"][data-email="${emailRevoke}"]`).getAttribute('data-status')}/${await c.page.locator(`[data-testid="invite-row"][data-email="${emailRevoke}"] [data-testid="invite-revoke"]`).count()}`);

  // ---------- J7: código genérico con la compuerta encendida ----------
  sql(`update public.coaches_profile set invite_code_ignicion='F14B-IGN-${RUN}' where id='${coachEId}';`);
  const emailGen = `a25-f14b${RUN}-generico@a25.test`;
  const g = await athleteJourney({ email: emailGen, name: 'Generico Atleta F14', codeToType: `F14B-IGN-${RUN}`, tag: 'generico' });
  ok('J7.1', 'con la compuerta encendida, el código genérico por plan sigue funcionando de punta a punta (vincula con el plan del código)', 'true/true/true/IGNICION', `${g.prefilled === false}/${g.reachedStep2}/${athleteRow(emailGen).split('/')[0]}/${athleteRow(emailGen).split('/')[2]}`);
  await g.a.ctx.close();
  made.push(emailGen, emailOther, emailWrongInvite, emailRevoke);

  // ---------- J8: coach ajeno y atleta no ven el panel de otro coach ----------
  const e2 = await coachLogin('coachE2', 'ajeno');
  await openPanel(e2.page);
  ok('J8.1', 'un coach ajeno no ve ninguna de las invitaciones del primero', '0', String(await e2.page.getByTestId('invite-row').count()));
  await e2.ctx.close();
  await c.ctx.close();

  // ---------- J9: compuerta apagada (paquete compilado sin la variable) ----------
  app.stop(); app = null; await sleep(1500);
  const outDir = buildApp(env, 'absent', `f14-off-${RUN}`);
  const preview = await startPreview(outDir);
  try {
    const off = await coachLogin('coachE', 'coach-off');
    await off.page.getByText('Radar Global de Atletas').first().waitFor({ timeout: 40000 });
    ok('J9.1', 'con la compuerta apagada el panel del coach no tiene «Invitar atleta» y el resto del panel funciona', '0/true', `${await off.page.getByTestId('coach-invitations').count()}/true`);
    await off.ctx.close();
    const emailOff = `a25-f14b${RUN}-apagada@a25.test`;
    sql(`update public.coaches_profile set invite_code_evolucion='F14B-EVO-${RUN}' where id='${coachEId}';`);
    const o = await athleteJourney({ link: `${APP_URL}/register/athlete?invite=INV-${'A'.repeat(32)}`, email: emailOff, name: 'Apagada Atleta F14', codeToType: `F14B-EVO-${RUN}`, tag: 'apagada' });
    ok('J9.2', 'con la compuerta apagada el registro ignora ?invite= (sin aviso, sin precarga) y el alta con código genérico sigue igual', '0/false/true/true', `${o.notice}/${o.prefilled}/${o.reachedStep2}/${athleteRow(emailOff).split('/')[0]}`);
    await o.a.ctx.close();
    made.push(emailOff);
  } finally { preview.stop(); }

  // ---------- Higiene: errores de página y secretos ----------
  const unexpected = sink.errors.filter((e) => !/Failed to load resource|400|403|404|ERR_FAILED|realtime\/v1\/websocket|Genesis coach invite resolution: AthleteBoundaryError/i.test(e));
  ok('E1', 'sin errores de página inesperados (los rechazos del servidor son esperados; el laboratorio no tiene Realtime; la app registra el rechazo de un código no válido)', '0', String(unexpected.length));
  if (unexpected.length) console.log('detalle:', unexpected.slice(0, 4).join(' || '));
  ok('E2', 'ninguna petición salió del laboratorio (solo la aplicación y la API local)', '0', String(sink.blocked.size));
  exitCode = results.every((r) => r.ok) ? 0 : 1;
} catch (e) {
  console.log('Invitación navegador error:', e.message);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  try { app?.stop(); } catch { /* sin acción */ }
  const step = (label, fn) => { try { fn(); } catch (e) { console.log(`${label}:`, e.message); } };
  step('limpieza', () => {
    const emails = made.map((m) => `'${m}'`).join(',');
    if (emails) {
      sql(`delete from public.system_notifications where type='NEW_ATHLETE' and message like '%F14%'; delete from public.athlete_photos where athlete_id in (select ap.id from public.athletes_profile ap join public.users_master u on u.id=ap.user_id where u.email in (${emails})); delete from public.athlete_onboarding_drafts where user_id in (select id from public.users_master where email in (${emails})); delete from public.athletes_profile where user_id in (select id from public.users_master where email in (${emails})); delete from public.users_master where email in (${emails});`);
    }
    sql(`update public.coaches_profile set invite_code_ignicion=null, invite_code_evolucion=null, invite_code_elite=null where id in (select id from public.coaches_profile where invite_code_ignicion like 'F14B-%' or invite_code_evolucion like 'F14B-%');`);
  });
  step('restauración', () => {
    if (!applied) return;
    sql(`${defText(def0.resolve)};\n${defText(def0.complete)};`);
    sql('drop function if exists public.genesis_coach_create_athlete_invitation(text, text); drop function if exists public.genesis_coach_list_athlete_invitations(); drop function if exists public.genesis_coach_revoke_athlete_invitation(uuid); drop table if exists public.coach_athlete_invitations; drop function if exists private.genesis_invitation_code_hash(text);');
    applied = false;
    const same = defB64(RESOLVE) === def0.resolve && defB64(COMPLETE) === def0.complete;
    ok('Z', 'laboratorio restaurado: las dos funciones vuelven a su definición inicial (idéntica byte a byte) y la tabla de invitaciones desaparece', 'true', String(same && sql("select to_regclass('public.coach_athlete_invitations') is null;")[0][0] === 't'));
  });
  step('Storage y disparador', () => {
    if (triggerInstalled) adminSql('drop trigger if exists on_genesis_auth_user_created on auth.users;');
    if (storageCreated) adminSql('drop table if exists storage.objects; drop table if exists storage.buckets;');
  });
  const file = writeReport(`f14-browser-${RUN}`);
  const text = readFileSync(file, 'utf8') + JSON.stringify([...sink.errors, ...sink.bad]) + JSON.stringify(dialogsAll);
  const leaked = secrets.filter((s) => s.length > 8 && text.includes(s)).length;
  record('E3', 'ningún código de invitación aparece en el informe, en los errores de consola ni en los avisos', '0', String(leaked), leaked === 0);
  console.log(`RESUMEN INVITACIÓN NAVEGADOR RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${file}`);
  process.exit(results.every((r) => r.ok) && exitCode === 0 ? 0 : 1);
}

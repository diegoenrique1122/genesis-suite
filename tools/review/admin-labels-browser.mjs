// D9 · Super Admin muestra etiquetas (no códigos) en analítica, tabla de coaches, solicitudes y directorio, en ES y EN, y el
// filtro y el desglose siguen usando los valores canónicos. Solo sobre el paquete SERVIDO por el Worker de revisión.
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev GENESIS_APP_COMMIT=<sha> \
//     node tools/review/with-review-keys.mjs tools/review/admin-labels-browser.mjs
// Cuentas QA propias de revisión (Super Admin, coach Evolución, 2 atletas) y una solicitud UPGRADE; limpieza en `finally`.
// Cualquier petición al proyecto de producción se corta y cuenta como fallo.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
import { accountStatusLabel, adminPlanLabel, coachRequestLabel } from '../../src/utils/adminDisplayText.js';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const SERVED = servedApp();
if (!SERVED) throw new Error('admin-labels-browser solo funciona con GENESIS_APP_URL (paquete servido por Cloudflare).');
const APP = SERVED.origin;
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `adl${randomBytes(3).toString('hex')}`;
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY');
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [publicKey, adminKey, password];
const redact = (value) => {
  let text = String(value);
  for (const s of SECRETS) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
};
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
let passed = 0; let failed = 0;
const ok = (id, what, expected, observed) => {
  const good = JSON.stringify(expected) === JSON.stringify(observed);
  if (good) passed += 1; else failed += 1;
  log(`${good ? 'PASS' : 'FAIL'} ${id} | ${what} | esperado: ${JSON.stringify(expected)} | observado: ${JSON.stringify(observed)}`);
};
const CODES = /\b(IGNICION|EVOLUCION|ELITE|ACTIVE|PENDING|SUSPENDED|UPGRADE|DOWNGRADE|SIN_PLAN)\b/;

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [], requests: [] };
async function actor(type, label) {
  const email = `qa-adl-${label}-${RUN}@example.com`;
  const fullName = `QA Etiquetas ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: 'es' }, { onConflict: 'user_id' }), `idioma ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  (type === 'COACH' ? created.coachProfiles : created.athleteProfiles).push(profileId);
  checked(await admin.from(table).update({ full_name: fullName }).eq('id', profileId).select('id').single(), `nombre ${label}`);
  return { id: user.id, email, profileId, fullName };
}

async function cleanup() {
  const users = created.users;
  // La solicitud dispara un aviso a TODOS los Super Admin (también a cuentas QA preexistentes): se borra por recurso.
  if (created.requests.length) checked(await admin.from('system_notifications').delete().in('resource_id', created.requests), 'avisos de la solicitud');
  if (created.coachProfiles.length) checked(await admin.from('admin_requests').delete().in('coach_id', created.coachProfiles), 'solicitudes');
  if (users.length) {
    checked(await admin.from('system_notifications').delete().in('recipient_id', users), 'avisos');
    checked(await admin.from('audit_logs').delete().in('user_id', users), 'audit');
  }
  for (const id of [...users].reverse()) { const { error } = await admin.auth.admin.deleteUser(id); if (error) log('borrado QA falló:', error.message); }
  const countOf = async (table, column, values) => {
    if (!values.length) return 0;
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
    if (error) throw new Error(`contar ${table}: ${error.message}`);
    return count;
  };
  let auth = 0;
  for (const id of users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) auth += 1; }
  return {
    auth,
    usersMaster: await countOf('users_master', 'id', users),
    profiles: (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles)),
    requests: await countOf('admin_requests', 'coach_id', created.coachProfiles),
    requestNotices: await countOf('system_notifications', 'resource_id', created.requests),
    preferences: await countOf('user_preferences', 'user_id', users),
  };
}

// Lecturas del DOM con textContent (texto crudo, sin text-transform).
const readDashboard = (names) => {
  const raw = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const section = document.querySelector('[data-testid="admin-analytics"]');
  const select = section?.querySelector('select');
  const coachRow = [...document.querySelectorAll('tr')].find((tr) => raw(tr.querySelector('td p')) === names.coach);
  const card = [...document.querySelectorAll('h3')].find((h) => raw(h) === names.coach)?.parentElement;
  return {
    options: select ? [...select.options].map((o) => [o.value, raw(o)]) : null,
    meters: section ? [...section.querySelectorAll('[role="meter"]')].map((m) => m.getAttribute('aria-label')) : null,
    coachPlan: raw(coachRow?.children[2]),
    coachStatus: raw(coachRow?.children[4]),
    request: raw(card?.querySelector('strong')),
    // Plan y estado de TODAS las filas de coaches (cuentas reales de revisión incluidas).
    coachCells: [...document.querySelectorAll('tr')].filter((tr) => tr.children.length === 6 && tr.querySelector('td p'))
      .flatMap((tr) => [raw(tr.children[2]), raw(tr.children[4])]),
  };
};
const readDirectory = (names) => {
  const raw = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const rows = [...document.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(raw));
  return {
    filter: document.querySelector('select[aria-label="Filtrar por entrenador"], select[aria-label="Filter by coach"]')?.value ?? null,
    plans: names.athletes.map((n) => rows.find((r) => r[0] === n)?.[2] ?? null),
    allPlans: rows.map((r) => r[2]),
  };
};

let browser;
let fatal = null;
let forbidden = 0;
const pageErrors = [];
try {
  const bundle = await assertServedCandidate(SERVED);
  log(`paquete servido: ${bundle.commit ?? ''} (${APP})`);

  const sa = await actor('COACH', 'sa');
  checked(await admin.from('users_master').update({ role: 'SUPER_ADMIN' }).eq('id', sa.id).select('id').single(), 'super admin');
  const coach = await actor('COACH', 'coach');
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'EVOLUCION', subscription_tier: 'EVOLUCION' }).eq('id', coach.profileId).select('id').single(), 'plan coach');
  const athletes = [];
  for (const [label, plan] of [['evo', 'EVOLUCION'], ['ign', 'IGNICION']]) {
    const a = await actor('ATHLETE', label);
    checked(await admin.from('athletes_profile').update({ coach_id: coach.profileId, b2c_plan: plan }).eq('id', a.profileId).select('id').single(), `vincular ${label}`);
    athletes.push(a);
  }
  created.requests.push(checked(await admin.from('admin_requests').insert({ coach_id: coach.profileId, request_type: 'UPGRADE', requested_plan: 'ELITE', note: `QA ${RUN}`, status: 'PENDING' }).select('id').single(), 'solicitud').id);
  const names = { coach: coach.fullName, athletes: athletes.map((a) => a.fullName) };

  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname.includes(FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
    if (url.host === new URL(APP).host || url.hostname === `${REF}.supabase.co`) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => pageErrors.push(redact(e.message).slice(0, 160)));
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(sa.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/super-admin/, { timeout: 60000 });

  for (const locale of ['es', 'en']) {
    const L = locale.toUpperCase();
    if (locale === 'en') {
      checked(await admin.from('user_preferences').upsert({ user_id: sa.id, preferred_locale: 'en' }, { onConflict: 'user_id' }), 'idioma en');
      await page.goto(`${APP}/super-admin`);
    }
    await page.waitForFunction((l) => document.documentElement.lang === l, locale, { timeout: 30000 });
    await page.locator('[data-testid="admin-analytics"] select').waitFor({ timeout: 30000 });
    await page.waitForFunction((n) => [...document.querySelectorAll('h3')].some((h) => h.textContent.trim() === n), names.coach, { timeout: 30000 });
    const plans = ['IGNICION', 'EVOLUCION', 'ELITE'];
    let d = await page.evaluate(readDashboard, names);
    ok(`${L}.1`, 'filtro de licencia: valores canónicos y textos con etiqueta', [['ALL', locale === 'en' ? 'All' : 'Todas'], ...plans.map((p) => [p, adminPlanLabel(p, locale)])], d.options);
    ok(`${L}.2`, 'tabla de coaches: plan y estado con etiqueta', [adminPlanLabel('EVOLUCION', locale), accountStatusLabel('ACTIVE', locale)], [d.coachPlan, d.coachStatus]);
    ok(`${L}.3`, 'solicitud pendiente: tipo y plan con etiqueta', coachRequestLabel('UPGRADE', 'ELITE', locale), d.request);
    await page.locator('[data-testid="admin-analytics"] select').selectOption('EVOLUCION');
    await page.locator('[data-testid="admin-analytics"] button[aria-label^="' + names.coach + ':"]').waitFor({ timeout: 15000 });
    d = await page.evaluate(readDashboard, names);
    ok(`${L}.4`, 'filtro EVOLUCION: medidores con nombre accesible de etiqueta, sin códigos', plans.map((p) => adminPlanLabel(p, locale)), d.meters.filter((m) => plans.some((p) => m === adminPlanLabel(p, locale)) || CODES.test(m)));
    await page.locator('[data-testid="admin-analytics"] button[aria-label^="' + names.coach + ':"]').click();
    await page.getByRole('heading', { name: locale === 'en' ? 'Athlete directory' : 'Directorio de atletas', exact: true }).waitFor({ timeout: 15000 });
    const dir = await page.evaluate(readDirectory, names);
    ok(`${L}.5`, 'desglose: el directorio filtra por el coach (valor canónico) y muestra el plan del atleta con etiqueta', [coach.profileId, adminPlanLabel('EVOLUCION', locale), adminPlanLabel('IGNICION', locale)], [dir.filter, ...dir.plans]);
    ok(`${L}.6`, 'directorio: ninguna fila muestra el plan del atleta como código', [], [...new Set(dir.allPlans.filter((p) => CODES.test(p)))]);
    ok(`${L}.7`, 'tabla de coaches: ninguna fila muestra plan o estado como código', [], [...new Set(d.coachCells.filter((c) => CODES.test(c)))]);
    log(`  ${L}: ${dir.allPlans.length} atletas y ${d.coachCells.length / 2} coaches revisados`);
  }
  ok('N.0', 'red: 0 peticiones al proyecto de producción', 0, forbidden);
  ok('N.1', 'sin errores de página', [], pageErrors);
} catch (error) {
  fatal = redact(error?.stack || error?.message || error).slice(0, 800);
  log('ERROR:', fatal);
} finally {
  try { await browser?.close(); } catch { /* sin acción */ }
  let report = null;
  try { report = await cleanup(); } catch (error) { log('limpieza con error:', redact(error.message)); }
  const left = report ? Object.entries(report).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`) : ['desconocido'];
  ok('Z', 'limpieza: cuentas, perfiles, preferencias, solicitudes QA y sus avisos a otros Super Admin', [], left);
  log(`RESUMEN D9 SUPER ADMIN ${RUN}: ${passed} PASS, ${failed} FAIL${fatal ? ' · con error fatal' : ''}`);
  process.exitCode = fatal || failed ? 1 : 0;
}

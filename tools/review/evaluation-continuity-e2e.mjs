// EVAL · Aceptación E2E de «Actualizar evaluación» en el proyecto AISLADO de revisión (genesis-f5-review). Nunca producción.
//   node tools/review/with-review-keys.mjs tools/review/evaluation-continuity-e2e.mjs
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev [GENESIS_APP_COMMIT=<sha>] node tools/review/with-review-keys.mjs …
// Servicios reales (Auth, RPC, RLS) con sesiones reales y el paquete de esta rama (vite build + preview) o el publicado en revisión.
// Casos reproducidos con cuentas sintéticas (nunca las reales): J (encuesta válida sin propuesta), X (respuesta del cuestionario v1
// a la que le falta la actividad), C2 (alta sin programa), N2 (atleta nuevo con programa solo de entrenamiento y datos heredados).
// Recorridos: coach (estado y siguiente paso, motivo, confirmación previa, reemplazo, aprobación), atleta (aviso, «Revisar mi
// evaluación» con precarga y datos que faltan, pestaña antigua), dos pestañas del coach, semáforo sin reinicio, El Arquitecto
// heredado sin borrar datos, avisos y destino, ES/EN, claro/oscuro, móvil/escritorio, contraste, foco, aislamiento.
// Cuentas qa-eval-*-<corrida>@example.com; limpieza en `finally` y comprobación de residuos (también en el esquema private).
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { notificationTarget } from '../../src/services/notificationTarget.js';
import { rowsStaging } from '../../scripts/lab/f0-lib.mjs';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { answer, blocksIncomplete, firstQuestionLabel, questionCount, questionPresent, readAnswer, send, surveyOffered, waitForQuestion } from './questionnaire-ui.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const PORT = 5199;
const SERVED = servedApp();
const APP = SERVED?.origin ?? `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const RUN = `ev${randomBytes(3).toString('hex')}`;
const SHOTS = resolve(REPO, '.lab/eval/e2e-shots');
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
// Un paso que falla no detiene el resto: se registra como FAIL con su motivo.
async function step(id, desc, fn) {
  try { await fn(); } catch (error) {
    // Primera línea del error y el localizador que esperaba; captura de todas las pestañas abiertas para diagnosticar.
    const lines = String(error?.message ?? error).split('\n');
    const waiting = lines.find((line) => /waiting for|locator resolved/.test(line)) ?? '';
    ok(id, desc, 'sin error', `${lines[0]} ${waiting.trim()}`.slice(0, 400), false);
    let n = 0;
    for (const context of browser?.contexts() ?? []) for (const page of context.pages()) { n += 1; await shot(page, `fail-${id}-${n}`); }
  }
}
const sql = (text) => rowsStaging(text);
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;

function childEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  return env;
}
function build() {
  const outDir = resolve(REPO, '.lab/review-dist', `eval-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env: childEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`Compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  return { outDir, hasReview: js.includes(REF), hasForbidden: js.includes(FORBIDDEN_REF) };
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
// stale: simula una pestaña en segundo plano (el navegador congela sus temporizadores): no se refresca sola.
async function session(who, { vp = 'escritorio', stale = false } = {}) {
  const context = await browser.newContext({ ...VIEWPORTS[vp], locale: who.locale === 'en' ? 'en-US' : 'es-ES' });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.host === SERVED?.host || url.hostname === `${REF}.supabase.co`) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  if (stale) {
    await context.addInitScript(() => {
      const original = window.setInterval;
      window.setInterval = (fn, ms, ...args) => (ms >= 30000 ? 0 : original(fn, ms, ...args));
      window.addEventListener('focus', (event) => event.stopImmediatePropagation(), true);
    });
  }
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
const shot = async (page, name) => { try { await page.screenshot({ path: resolve(SHOTS, `${RUN}-${name}.png`), fullPage: false }); } catch { /* opcional */ } };

const admin = createClient(API, adminKey, OPTS);
const created = { users: [], athleteProfiles: [], coachProfiles: [] };
async function actor(type, label, { locale = 'es' } = {}) {
  const email = `qa-eval-${label}-${RUN}@example.com`;
  const fullName = `QA EVAL ${label} ${RUN}`;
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
async function coach(label, opts) {
  const c = await actor('COACH', label, opts);
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', c.profileId).select('id').single(), `plan ${label}`);
  return c;
}
const ROUTINE = [{ day: 1, title: 'EVAL Día 1', exercises: [{ name: 'Sentadilla', muscle: 'Pierna', sets: 3, reps: '8', rir: 2, restSets: '90s' }] }];
async function athlete(c, label, { focus = 'BOTH', routine = 'APPROVED', program = true, locale = 'es', extra = {} } = {}) {
  const a = await actor('ATHLETE', label, { locale });
  // Un programa de un solo enfoque (solo entrenamiento o solo nutrición) es del plan Ignición (athlete_programs_focus_by_tier_chk).
  const tier = focus === 'BOTH' ? 'ELITE' : 'IGNICION';
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: tier, full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, routine_status: routine, training_plan: ROUTINE, ...extra,
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  if (program) {
    checked(await admin.from('athlete_programs').insert({
      athlete_id: a.profileId, coach_id: c.profileId, package_tier: tier, service_focus: focus, status: 'ACTIVE', duration_value: 4, duration_unit: 'WEEK',
      starts_at: new Date(Date.now() - 86400000).toISOString(), ends_at: new Date(Date.now() + 27 * 86400000).toISOString(),
    }).select('id').single(), `programa ${label}`);
  }
  return a;
}
// Respuesta anterior a F2 (sin propuesta): se inserta y se retira la tarea que crea el disparador, como en la suite SQL.
function legacyAnswer(a, answers) {
  sql(`insert into private.nutrition_survey_requests (athlete_id, revision, pending) values (${q(a.profileId)}, 1, false)
         on conflict (athlete_id) do update set revision = 1, pending = false;
       insert into private.nutrition_survey_answers (athlete_id, revision, answers) values (${q(a.profileId)}, 1, ${q(JSON.stringify(answers))}::jsonb);
       delete from private.nutrition_proposals where athlete_id = ${q(a.profileId)};
       delete from public.system_notifications where resource_id = ${q(a.profileId)};
       select 1 as ok`);
}
const evaluationOf = async (who, a) => checked(await who.client.rpc('genesis_protocol_reevaluation', { p_athlete: a.profileId }), 'READ evaluación');
const openRequests = (a) => Number(sql(`select count(*)::int as n from private.protocol_reassessment_requests where athlete_id = ${q(a.profileId)} and status in ('PENDING_ATHLETE','PENDING_COACH')`)[0].n);
const statusesOf = (a) => sql(`select coalesce(string_agg(status, ',' order by requested_at, id), '') as s from private.protocol_reassessment_requests where athlete_id = ${q(a.profileId)}`)[0].s;
const answersOf = (a) => sql(`select revision, md5(answers::text) as h, answers->'origin'->>'kind' as origin, answers->>'questionnaireVersion' as qv
  from private.nutrition_survey_answers where athlete_id = ${q(a.profileId)} order by revision`);
const notices = async (recipient, type, resource) => checked(await admin.from('system_notifications').select('id,type,title,recipient_role,resource_type,resource_id').eq('recipient_id', recipient).eq('type', type).eq('resource_id', resource), 'avisos');
const nextStepOn = async (page) => page.getByTestId('protocol-reevaluation-panel').getAttribute('data-next-step');
const waitNextStep = async (page, expected, timeout = 30000) => {
  const end = Date.now() + timeout;
  let last = '';
  while (Date.now() < end) { last = await nextStepOn(page).catch(() => ''); if (last === expected) return last; await sleep(400); }
  return last;
};
// Contraste del texto de un elemento frente a su fondo efectivo (mezcla alfa con los ancestros).
const contrastOf = (locator) => locator.evaluate((el) => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(',').map((x) => Number.parseFloat(x)); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const layers = [];
  for (let node = el; node; node = node.parentElement) { const bg = parse(getComputedStyle(node).backgroundColor); if (bg[3] > 0) layers.push(bg); if (bg[3] >= 1) break; }
  let base = [255, 255, 255];
  for (const [r, g, b, a] of layers.reverse()) base = [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
  const fg = parse(getComputedStyle(el).color);
  const mix = [fg[0] * fg[3] + base[0] * (1 - fg[3]), fg[1] * fg[3] + base[1] * (1 - fg[3]), fg[2] * fg[3] + base[2] * (1 - fg[3])];
  const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [l1, l2] = [lum(mix), lum(base)].sort((x, y) => y - x);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
});

async function cleanup() {
  const ids = created.athleteProfiles.map(q).join(',');
  if (ids) {
    sql(`delete from private.protocol_reassessment_requests where athlete_id in (${ids});
         delete from private.athlete_goal_changes where athlete_id in (${ids});
         delete from private.nutrition_proposals where athlete_id in (${ids});
         delete from private.nutrition_survey_answers where athlete_id in (${ids});
         delete from private.nutrition_survey_requests where athlete_id in (${ids});
         select 1 as ok`);
    checked(await admin.from('system_notifications').delete().in('resource_id', created.athleteProfiles), 'avisos sobre atletas QA');
  }
  if (created.users.length) {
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
  let authUsers = 0;
  for (const id of created.users) { const { data } = await admin.auth.admin.getUserById(id); if (data?.user) authUsers += 1; }
  const priv = ids ? sql(`select (select count(*) from private.protocol_reassessment_requests where athlete_id in (${ids}))
      + (select count(*) from private.athlete_goal_changes where athlete_id in (${ids}))
      + (select count(*) from private.nutrition_proposals where athlete_id in (${ids}))
      + (select count(*) from private.nutrition_survey_answers where athlete_id in (${ids}))
      + (select count(*) from private.nutrition_survey_requests where athlete_id in (${ids})) as n`)[0].n : 0;
  const leftover = Number(sql(`select count(*)::int as n from auth.users where email like 'qa-eval-%-${RUN}@example.com'`)[0].n);
  return [authUsers, await countOf('users_master', 'id', created.users),
    (await countOf('athletes_profile', 'id', created.athleteProfiles)) + (await countOf('coaches_profile', 'id', created.coachProfiles)),
    (await countOf('system_notifications', 'recipient_id', created.users)) + (await countOf('system_notifications', 'resource_id', created.athleteProfiles)),
    await countOf('athlete_programs', 'athlete_id', created.athleteProfiles), Number(priv), leftover].join('/');
}

let server; let fatal = null;
try {
  const bundle = SERVED ? await assertServedCandidate(SERVED) : build();
  if (SERVED) ok('K0.S', `paquete servido por ${SERVED.host}: revisión, commit esperado y árbol limpio`, bundle.expectedCommit, bundle.commit, bundle.commitOk);
  else ok('K0', 'paquete de esta rama: apunta a revisión y no contiene el ref de producción', 'true/false', `${bundle.hasReview}/${bundle.hasForbidden}`);
  const fp = sql(`select to_regprocedure('private.genesis_evaluation_summary(uuid)') is not null as eval`)[0].eval;
  ok('K1', 'EVAL instalada en revisión (servidor)', true, fp);

  // ------------------------------------------------------------------ cuentas QA (sintéticas)
  const ce = await coach('ce');
  const co = await coach('co');
  const V2 = { goal: 'Ganar masa muscular', foods: 'huevo, arepa, pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: 'Tardes', meals: '4', activityLevel: 'MODERATE', trainingSessions: '4' };
  const { activityLevel, trainingSessions, ...V1 } = V2;
  if (!activityLevel || !trainingSessions) throw new Error('fixture');
  const aj = await athlete(ce, 'aj');
  legacyAnswer(aj, V2);
  const ax = await athlete(ce, 'ax');
  legacyAnswer(ax, { ...V1, foods: 'avena, yogur, pollo, arroz' });
  const a2 = await athlete(ce, 'a2', { program: false, locale: 'en' });
  const LEGACY = {
    food_preferences: { proteins: ['pollo', 'huevo'], carbs: ['arroz', 'avena'], fats: ['aguacate', 'oliva'] },
    custom_macros: { totals: { protein: 150, carbs: 250, fats: 60 }, meals: [], weekly_calendar: [] },
  };
  const an = await athlete(ce, 'an', { focus: 'TRAINING', routine: 'NEW', extra: LEGACY });
  // N2 heredado con acceso a El Arquitecto: plan Élite sin programa de nutrición, rutina NEW y datos heredados.
  const al = await athlete(ce, 'al', { program: false, routine: 'NEW', extra: LEGACY });
  ok('S0', 'fixtures: J sin propuesta, X con cuestionario v1, C2 sin programa, N2 nuevo con datos heredados', 'PREPARE_PROPOSAL/COMPLETE_MISSING/SURVEY_WAITS_PROGRAM/NUTRITION_NOT_INCLUDED',
    [(await evaluationOf(ce, aj)).evaluation.nextStep, (await evaluationOf(ce, ax)).evaluation.nextStep, (await evaluationOf(ce, a2)).evaluation.nextStep, (await evaluationOf(ce, an)).evaluation.nextStep].join('/'));
  // EVAL.5 · M: respuesta antigua a la que le faltan varios datos que el cuestionario vigente necesita (horario, comidas y actividad).
  const M_ANSWERS = { goal: 'Ganar masa muscular', foods: 'huevo, arepa, pollo, arroz, avena', allergies: 'Ninguna', avoid: 'Pescado' };
  const am = await athlete(ce, 'am');
  legacyAnswer(am, M_ANSWERS);
  const mSurvey = checked(await am.client.rpc('genesis_nutrition_survey', { p_athlete: null }), 'encuesta M');
  ok('S0b', 'fixture M: el servidor indica exactamente los datos que faltan y el siguiente paso', 'schedule,meals,activityLevel,trainingSessions/COMPLETE_MISSING',
    `${(mSurvey.missing ?? []).join(',')}/${(await evaluationOf(ce, am)).evaluation.nextStep}`);

  if (!SERVED) server = await preview(bundle.outDir);
  browser = await chromium.launch({ executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync) });

  // ------------------------------------------------------------------ J: encuesta válida sin propuesta
  await step('V1', 'J: preparar la propuesta sin volver a preguntar', async () => {
    const s = await session(ce);
    await s.page.goto(`${APP}/coach/client/${aj.profileId}?tab=overview`);
    await s.page.getByTestId('evaluation-status').waitFor();
    ok('V1.1', 'J: General explica el siguiente paso único (preparar la propuesta)', 'PREPARE_PROPOSAL', await nextStepOn(s.page));
    ok('V1.2', 'J: el texto dice que no hace falta volver a preguntar', true, await s.page.getByText('No hace falta volver a preguntar', { exact: false }).first().isVisible());
    await s.page.getByTestId('evaluation-open-nutrition').click();
    const prepare = s.page.getByRole('button', { name: 'Preparar propuesta', exact: true });
    await prepare.waitFor();
    ok('V1.3', 'J: «Abrir Nutrición» lleva a la pestaña con «Preparar propuesta»', true, await prepare.isVisible());
    // Sin zona horaria del plan no se inventa: el coach la indica y la confirma antes de preparar.
    ok('V1.3b', 'J: sin zona horaria confirmada no se puede preparar (no se inventa)', true, await prepare.isDisabled());
    await s.page.getByLabel('Zona horaria (IANA)').fill('America/Bogota');
    await s.page.getByLabel('Confirmo que es la zona horaria del atleta').check();
    await prepare.click();
    let state = '';
    for (let i = 0; i < 60 && !['READY', 'REVIEW_REQUIRED'].includes(state); i += 1) {
      await sleep(1000);
      state = checked(await ce.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: aj.profileId, p_payload: null }), 'READ propuesta').proposal?.state ?? '';
    }
    ok('V1.4', 'J: la propuesta queda como borrador (READY), no aprobada', true, ['READY', 'REVIEW_REQUIRED'].includes(state), true && ['READY', 'REVIEW_REQUIRED'].includes(state));
    ok('V1.5', 'J: la encuesta sigue teniendo una sola revisión (no se re-preguntó)', 1, answersOf(aj).length);
    await s.close();
  });

  // ------------------------------------------------------------------ X: actualización con precarga, dos pestañas y reemplazo
  const c1 = await session(ce);
  const c2 = await session(ce, { stale: true });
  await step('V2', 'X: Nutrición consolida la solicitud en «Actualizar evaluación»', async () => {
    await c1.page.goto(`${APP}/coach/client/${ax.profileId}?tab=nutrition`);
    await c1.page.getByTestId('survey-missing').waitFor();
    ok('V2.1', 'X: la encuesta muestra versión del cuestionario y lo que falta', true,
      (await c1.page.getByTestId('survey-missing').innerText()).includes('Nivel de actividad') && (await c1.page.getByText('cuestionario v1', { exact: false }).count()) > 0);
    ok('V2.2', 'X: ya no hay botón para reabrir la encuesta por un segundo canal', 0, await c1.page.getByRole('button', { name: 'Solicitar actualización nutricional' }).count());
    ok('V2.3', 'X: «Preparar propuesta semanal» se aclaró como borrador manual', 0, await c1.page.getByRole('button', { name: 'Preparar propuesta semanal' }).count());
    await c1.page.getByTestId('survey-request-evaluation').click();
    await c1.page.getByTestId('reevaluation-compose').waitFor();
    ok('V2.4', 'X: lleva a General con el formulario y el motivo nutricional preseleccionado', true,
      await c1.page.getByRole('radio', { name: 'Actualizar nutrición (preferencias, comidas o actividad)' }).isChecked());
  });
  await step('V3', 'X: dos pestañas del coach; la segunda queda antigua', async () => {
    await c2.page.goto(`${APP}/coach/client/${ax.profileId}?tab=overview`);
    await c2.page.getByTestId('reevaluation-compose').waitFor();
    await c2.page.getByRole('radio', { name: 'Aclarar una respuesta' }).check();
    await c2.page.getByTestId('reevaluation-review-request').click();
    await c2.page.getByTestId('reevaluation-confirm').waitFor();
    // Pestaña 1: motivo, indicaciones, confirmación previa y envío.
    await c1.page.getByRole('radio', { name: 'Completar datos que faltan' }).check();
    await c1.page.getByLabel('Indicaciones para el atleta').fill('Indica tu actividad actual.');
    await c1.page.getByTestId('reevaluation-review-request').click();
    const confirm = c1.page.getByTestId('reevaluation-confirm');
    await confirm.waitFor();
    const text = await confirm.innerText();
    ok('V3.1', 'confirmación previa: atleta, alcance, motivo, datos a revisar (con lo que falta), qué se conserva y estado del plan', true,
      [ax.fullName, 'Nutrición', 'Completar datos que faltan. Indica tu actividad actual.', 'Nivel de actividad (falta)', 'Se conserva todo', 'Programa: Activo'].every((part) => text.includes(part)), true);
    ok('V3.2', 'el envío no ocurre hasta confirmar', 0, openRequests(ax));
    await shot(c1.page, 'coach-confirm');
    await c1.page.getByRole('button', { name: 'Volver a editar' }).click();
    await c1.page.getByTestId('reevaluation-review-request').click();
    await c1.page.getByTestId('reevaluation-send').click();
    await c1.page.getByText('Solicitud enviada.', { exact: false }).waitFor();
    ok('V3.3', 'una sola solicitud abierta; siguiente paso: esperar al atleta', '1/REASSESSMENT_PENDING_ATHLETE', `${openRequests(ax)}/${await waitNextStep(c1.page, 'REASSESSMENT_PENDING_ATHLETE')}`);
    const n = await notices(ax.id, 'PROTOCOL_REASSESSMENT_REQUEST', ax.profileId);
    ok('V3.4', 'un solo aviso al atleta con el título acordado y destino /client', '1/Actualiza tu evaluación//client', `${n.length}/${n[0]?.title}/${n[0] ? notificationTarget(n[0]) : ''}`);
    // Pestaña 2 (antigua): confirma sobre una solicitud que ya existe.
    await c2.page.getByTestId('reevaluation-send').click();
    await c2.page.getByText('Ya hay una solicitud abierta', { exact: false }).waitFor();
    await c2.page.getByTestId('reevaluation-replace').waitFor();
    ok('V3.5', 'pestaña antigua: mensaje accionable y muestra la solicitud vigente para continuarla', '1/1', `${openRequests(ax)}/${(await notices(ax.id, 'PROTOCOL_REASSESSMENT_REQUEST', ax.profileId)).length}`);
  });
  await c2.close();

  // Atleta: El Arquitecto con la solicitud abierta y pestaña que quedará antigua.
  await step('V4', 'X: un solo canal de respuesta para el atleta', async () => {
    const s = await session(ax);
    await s.page.goto(`${APP}/client/arquitecto`);
    await s.page.getByTestId('survey-reassessment-open').waitFor();
    ok('V4.1', 'El Arquitecto remite a «Revisar mi evaluación» y no ofrece otro formulario (ni encuesta, ni actividad, ni datos que faltan)', '0/0/0',
      `${await surveyOffered(s.page)}/${await s.page.getByTestId('activity-form').count()}/${await s.page.getByTestId('missing-form').count()}`);
    await s.close();
  });
  const athleteTab = await session(ax, { vp: 'movil', stale: true });
  await step('V5', 'X: aviso y «Revisar mi evaluación» con precarga (móvil)', async () => {
    const page = athleteTab.page;
    await page.goto(`${APP}/client`);
    const banner = page.getByTestId('reevaluation-athlete-banner');
    await banner.waitFor();
    ok('V5.1', 'mensaje recomendado al atleta', true, (await banner.innerText()).includes('Tu historial y tu plan vigente se conservarán.'));
    ok('V5.2', 'contraste del aviso (tema oscuro) ≥ 4,5:1', true, (await contrastOf(banner.locator('p').nth(1))) >= 4.5, (await contrastOf(banner.locator('p').nth(1))) >= 4.5);
    await page.getByRole('button', { name: 'Revisar mi evaluación' }).click();
    const form = page.getByTestId('reevaluation-athlete-form');
    await form.waitFor();
    await sleep(200);
    ok('V5.3', 'foco en el primer campo del formulario', true, await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="reevaluation-athlete-form"]'))));
    ok('V5.4', 'respuestas anteriores precargadas; lo que falta, vacío y resaltado', 'avena, yogur, pollo, arroz//2',
      `${await readAnswer(page, 'foods', 'Alimentos que disfrutas y puedes conseguir')}/${await readAnswer(page, 'activityLevel', 'Nivel de actividad habitual')}/${await form.getByText('Falta en tu respuesta anterior', { exact: false }).count()}`);
    ok('V5.5', 'sin desbordamiento horizontal en móvil', true, await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1));
    await answer(page, 'activityLevel', 'Nivel de actividad habitual', 'HIGH');
    await answer(page, 'trainingSessions', 'Sesiones de entrenamiento por semana', '5');
    await shot(page, 'athlete-form-mobile');
  });

  // Coach: reemplaza (añade entrenamiento) mientras el atleta tiene el formulario abierto.
  await step('V6', 'X: el coach reemplaza la solicitud abierta', async () => {
    await c1.page.goto(`${APP}/coach/client/${ax.profileId}?tab=overview`);
    await c1.page.getByTestId('reevaluation-replace').click();
    await c1.page.getByTestId('reevaluation-compose').waitFor();
    await c1.page.getByRole('radio', { name: 'Revisión del coach (nutrición y entrenamiento)' }).check();
    await c1.page.getByTestId('reevaluation-review-request').click();
    ok('V6.1', 'confirmación de reemplazo', true, await c1.page.getByText('Confirma el reemplazo').isVisible());
    await c1.page.getByRole('button', { name: 'Confirmar reemplazo' }).click();
    await c1.page.getByText('Solicitud reemplazada.', { exact: false }).waitFor();
    ok('V6.2', 'la anterior queda cancelada y hay una sola abierta; un aviso nuevo (2 en total)', 'CANCELLED,PENDING_ATHLETE/1/2',
      `${statusesOf(ax)}/${openRequests(ax)}/${(await notices(ax.id, 'PROTOCOL_REASSESSMENT_REQUEST', ax.profileId)).length}`);
  });
  await step('V7', 'X: pestaña antigua del atleta y envío de la solicitud vigente', async () => {
    const page = athleteTab.page;
    await send(page, { testId: 'reevaluation-submit' });
    await page.getByText('La solicitud cambió en otra sesión', { exact: false }).waitFor();
    ok('V7.1', 'el envío sobre la solicitud reemplazada se rechaza con un mensaje accionable', 'PENDING_ATHLETE', statusesOf(ax).split(',').pop());
    await waitForQuestion(page, 'experience', 'Experiencia de entrenamiento');
    ok('V7.2', 'la pestaña se actualiza a la solicitud vigente sin perder lo escrito', 'HIGH/5',
      `${await readAnswer(page, 'activityLevel', 'Nivel de actividad habitual')}/${await readAnswer(page, 'trainingSessions', 'Sesiones de entrenamiento por semana')}`);
    await answer(page, 'experience', 'Experiencia de entrenamiento', 'INTERMEDIATE');
    await answer(page, 'daysPerWeek', 'Días disponibles por semana', '4');
    await answer(page, 'sessionMinutes', 'Minutos disponibles por sesión', '60');
    await answer(page, 'equipment', 'Equipamiento disponible', 'Gimnasio completo');
    await send(page, { testId: 'reevaluation-submit' });
    await page.getByText('Evaluación enviada.', { exact: false }).waitFor();
    ok('V7.3', 'enviada: el coach revisa; un solo aviso al coach', 'PENDING_COACH/1',
      `${statusesOf(ax).split(',').pop()}/${(await notices(ce.id, 'PROTOCOL_REASSESSMENT_REVIEW', ax.profileId)).length}`);
  });
  await athleteTab.close();

  await step('V8', 'X: el coach aprueba; nueva revisión con origen; nada se borra', async () => {
    const before = answersOf(ax);
    const profileBefore = checked(await admin.from('athletes_profile').select('goal,routine_status,is_onboarded,food_preferences,weight').eq('id', ax.profileId).single(), 'perfil');
    await c1.page.goto(`${APP}/coach/client/${ax.profileId}?tab=overview`);
    await c1.page.getByLabel('Indicaciones de la revisión').fill('Aprobada: preparo tu propuesta.');
    await c1.page.getByTestId('reevaluation-approve').click();
    await c1.page.getByText('Evaluación aprobada.', { exact: false }).waitFor();
    const after = answersOf(ax);
    ok('V8.1', 'nueva revisión 2 con origen REASSESSMENT y cuestionario v2; la revisión 1 intacta', `2/REASSESSMENT/2/${before[0].h}`,
      `${after.length}/${after[1]?.origin}/${after[1]?.qv}/${after[0].h}`);
    const profileAfter = checked(await admin.from('athletes_profile').select('goal,routine_status,is_onboarded,food_preferences,weight').eq('id', ax.profileId).single(), 'perfil');
    ok('V8.2', 'objetivo, estado global, alta y datos del perfil sin cambios', JSON.stringify(profileBefore), JSON.stringify(profileAfter));
    // X no tiene plan nutricional (ni zona del plan): el navegador del coach no inventa la zona; la propuesta de la revisión 2
    // queda por preparar y el siguiente paso lo dice. Con plan, se prepararía al aprobar (suite SQL y V1 cubren ese camino).
    ok('V8.3', 'sin zona del plan no se inventa: siguiente paso «preparar la propuesta» de la revisión nueva', 'PREPARE_PROPOSAL', await waitNextStep(c1.page, 'PREPARE_PROPOSAL'));
    // Avisos: el atleta recibe uno («aprobada», destino /client). El coach que aprueba no se avisa a sí mismo
    // (private.genesis_profile_notification ignora al propio actor), así que no hay «Base nutricional lista» para él.
    const approved = await notices(ax.id, 'PROTOCOL_REASSESSMENT_APPROVED', ax.profileId);
    const self = await notices(ce.id, 'NUTRITION_BASE_READY', ax.profileId);
    ok('V8.4', 'un aviso individual al atleta con destino /client; ninguno al propio coach', '1//client/0',
      `${approved.length}/${approved[0] ? notificationTarget(approved[0]) : ''}/${self.length}`);
    await c1.page.getByTestId('evaluation-open-nutrition').click();
    const prepare = c1.page.getByRole('button', { name: 'Preparar propuesta', exact: true });
    await prepare.waitFor();
    await c1.page.getByLabel('Zona horaria (IANA)').fill('America/Bogota');
    await c1.page.getByLabel('Confirmo que es la zona horaria del atleta').check();
    await prepare.click();
    let state = '';
    for (let i = 0; i < 60 && !['READY', 'REVIEW_REQUIRED'].includes(state); i += 1) {
      await sleep(1000);
      state = checked(await ce.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: ax.profileId, p_payload: null }), 'READ propuesta').proposal?.state ?? '';
    }
    const summary = (await evaluationOf(ce, ax)).evaluation;
    ok('V8.5', 'propuesta de la revisión 2 como borrador (no aprobada); siguiente paso: revisarla', 'true/2/PROPOSAL_READY',
      `${['READY', 'REVIEW_REQUIRED'].includes(state)}/${summary.proposal?.surveyRevision}/${summary.nextStep}`);
  });

  // ------------------------------------------------------------------ semáforo
  await step('V9', 'semáforo: controla revisión y acceso; no reinicia', async () => {
    const select = c1.page.getByRole('combobox', { name: 'Estado Global del Protocolo' });
    ok('V9.1', 'sin opción «Nuevo» cuando el protocolo ya avanzó', 0, await select.locator('option[value="NEW"]').count());
    await select.selectOption('PENDING_AUDIT');
    await sleep(1500);
    const status = checked(await admin.from('athletes_profile').select('routine_status').eq('id', ax.profileId).single(), 'estado').routine_status;
    ok('V9.2', 'Aprobado → En auditoría sigue disponible', 'PENDING_AUDIT', status);
    const back = await ce.client.from('athletes_profile').update({ routine_status: 'NEW' }).eq('id', ax.profileId).select('id');
    ok('V9.3', 'volver a «Nuevo» por la API se rechaza en el servidor', true, String(back.error?.message ?? '').includes('GENESIS_ROUTINE_RESET_RETIRED'));
    const s = await session(ce);
    await s.page.goto(`${APP}/coach/client/${an.profileId}?tab=overview`);
    const sel = s.page.getByRole('combobox', { name: 'Estado Global del Protocolo' });
    await sel.waitFor();
    ok('V9.4', 'atleta nuevo: «Nuevo» se muestra como estado inicial, deshabilitado', 'true/true',
      `${(await sel.locator('option[value="NEW"]').count()) === 1}/${await sel.locator('option[value="NEW"]').isDisabled()}`);
    ok('V9.5', 'programa solo de entrenamiento: el siguiente paso lo dice', 'NUTRITION_NOT_INCLUDED', await nextStepOn(s.page));
    await s.close();
  });

  // ------------------------------------------------------------------ El Arquitecto heredado (N2: atleta Élite sin programa de nutrición, rutina NEW y datos heredados)
  await step('V10', 'El Arquitecto heredado: no borra preferencias ni dieta y tiene salida', async () => {
    const before = checked(await admin.from('athletes_profile').select('food_preferences,custom_macros').eq('id', al.profileId).single(), 'antes');
    const s = await session(al);
    await s.page.goto(`${APP}/client/arquitecto`);
    const weight = s.page.getByPlaceholder('Ej: 75.5');
    await weight.waitFor();
    ok('V10.1', 'el paso tiene salida al portal (no bloquea la plataforma)', true, (await s.page.getByRole('button', { name: 'Volver al Portal' }).count()) >= 1);
    await weight.fill('80');
    await s.page.getByRole('button', { name: 'Iniciar Recalibración' }).click();
    await sleep(2500);
    const after = checked(await admin.from('athletes_profile').select('food_preferences,custom_macros,weight,routine_status').eq('id', al.profileId).single(), 'después');
    ok('V10.2', 'solo cambia el peso: preferencias y dieta conservadas', `${JSON.stringify(before.food_preferences)}|${JSON.stringify(before.custom_macros)}|80`,
      `${JSON.stringify(after.food_preferences)}|${JSON.stringify(after.custom_macros)}|${Number(after.weight)}`);
    ok('V10.3', 'con preferencias previas no se abre el laboratorio: pasa a revisión del coach', 'PENDING_AUDIT/0', `${after.routine_status}/${await s.page.getByText('Laboratorio Biológico').count()}`);
    await s.close();
  });

  // ------------------------------------------------------------------ C2 en inglés y tema claro (marca del coach)
  await step('V11', 'C2: paso pendiente sin programa (EN, tema claro, escritorio)', async () => {
    checked(await admin.from('coaches_profile').update({ theme_id: 'light' }).eq('id', ce.profileId).select('id').single(), 'tema claro');
    const s = await session(a2);
    await s.page.goto(`${APP}/client`);
    const card = s.page.getByTestId('evaluation-next-step');
    await card.waitFor();
    ok('V11.1', 'EN: título y texto del paso pendiente traducidos', true,
      (await s.page.getByText('Update assessment', { exact: false }).count()) > 0 && (await card.innerText()).includes('will become available when your coach activates your program'));
    const theme = await s.page.evaluate(() => document.querySelector('.genesis-theme-root')?.getAttribute('data-theme-id'));
    const ratio = await contrastOf(card.locator('p').first());
    ok('V11.2', 'tema claro de la marca del coach y contraste ≥ 4,5:1', 'light/true', `${theme}/${ratio >= 4.5}`);
    ok('V11.3', 'la encuesta no se pidió sin programa (no aparece como pendiente de responder)', 'SURVEY_WAITS_PROGRAM', (await evaluationOf(a2, a2)).evaluation.nextStep);
    await shot(s.page, 'c2-en-light');
    await s.close();
  });

  // ------------------------------------------------------------------ aislamiento
  await step('V12', 'aislamiento entre coaches', async () => {
    const read = await co.client.rpc('genesis_protocol_reevaluation', { p_athlete: ax.profileId });
    const request = await co.client.rpc('genesis_protocol_reevaluation', { p_athlete: ax.profileId, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'ajeno' });
    ok('V12.1', 'un coach ajeno no lee ni solicita (42501)', '42501/42501', `${read.error?.code}/${request.error?.code}`);
  });

  // ------------------------------------------------------------------ envío con un solo módulo (regresión)
  // La precarga deja vacío ('') lo que no tiene respuesta anterior. Si el módulo no pedido viajaba, el servidor fallaba con
  // 22P02 (private.genesis_protocol_training_base convierte días y minutos a entero): solo nutrición —el caso de N y J— no se
  // podía enviar. Se prueba desde la interfaz con atletas sin respuestas anteriores del otro módulo.
  const latestRequest = (a) => sql(`select status,
      coalesce((select string_agg(k, ',' order by k) from jsonb_object_keys(coalesce(answers, '{}'::jsonb)) k), '') as keys,
      coalesce(training_base->>'sessionsPerWeek', '') as sessions
    from private.protocol_reassessment_requests where athlete_id = ${q(a.profileId)} order by requested_at desc, id desc limit 1`)[0];
  // EVAL.5 · Datos que faltan (universal). Va antes de V13 porque V13 abre una solicitud para J. Una respuesta completa (aunque
  // no registre la versión del cuestionario: J) no pide nada; a una respuesta antigua con varios huecos (M) se le piden SOLO esos
  // datos en El Arquitecto; se guarda una revisión nueva y se conservan las demás respuestas, la revisión anterior y el plan.
  const profileOf = (a) => sql(`select concat_ws('|', goal, routine_status, md5(coalesce(training_plan::text, '')), md5(coalesce(custom_macros::text, '')),
      md5(coalesce(food_preferences::text, ''))) as p from public.athletes_profile where id = ${q(a.profileId)}`)[0].p;
  const revisionOf = (a, revision) => sql(`select answers->>'goal' as goal, answers->>'foods' as foods, answers->>'allergies' as allergies,
      answers->>'avoid' as avoid, answers->>'schedule' as schedule, answers->>'meals' as meals, answers->>'activityLevel' as activity,
      answers->>'trainingSessions' as sessions, answers->'origin'->>'fromRevision' as "from", answers->'origin'->>'fields' as fields
    from private.nutrition_survey_answers where athlete_id = ${q(a.profileId)} and revision = ${Number(revision)}`)[0] ?? {};
  const fillMissing = async (form) => {
    await answer(form, 'schedule', 'Horarios, presupuesto y tiempo disponible para cocinar', 'Mañanas; cocino los domingos');
    await answer(form, 'meals', 'Comidas al día', '3');
    await answer(form, 'activityLevel', 'Nivel de actividad habitual', 'LIGHT');
    await answer(form, 'trainingSessions', 'Sesiones de entrenamiento por semana', '2');
  };
  await step('V14', 'datos que faltan: solo se pide lo que falta y se conservan respuestas, revisión anterior y plan', async () => {
    let s = await session(aj);
    await s.page.goto(`${APP}/client/arquitecto`);
    await s.page.getByText('Respondida · revisión', { exact: false }).waitFor();
    ok('V14.1', 'J (respuesta completa sin versión registrada): El Arquitecto no pide ningún dato ni la encuesta', '0/0',
      `${await s.page.getByTestId('own-survey-missing').count()}/${await surveyOffered(s.page)}`);
    await s.close();

    const before = answersOf(am);
    const planBefore = profileOf(am);
    s = await session(am);
    const stale = await session(am, { vp: 'movil', stale: true });
    await s.page.goto(`${APP}/client/arquitecto`);
    await stale.page.goto(`${APP}/client/arquitecto`);
    await stale.page.getByTestId('missing-form').waitFor();
    const box = s.page.getByTestId('own-survey-missing');
    await box.waitFor();
    const form = box.getByTestId('missing-form');
    ok('V14.2', 'M: se piden solo los 4 datos que faltan (horario, comidas, actividad, sesiones); ni la encuesta completa ni lo ya respondido',
      'schedule,meals,activityLevel,trainingSessions/4/0/0',
      `${await form.getAttribute('data-fields')}/${await questionCount(form)}/${await questionPresent(form, 'foods', 'Alimentos que disfrutas')}/${await surveyOffered(s.page)}`);
    await shot(s.page, 'missing-form');
    // Tema del atleta (claro por defecto): el aviso y las etiquetas deben leerse (≥ 4,5:1), no casi blancos sobre blanco.
    const theme = await s.page.locator('.genesis-theme-root').first().getAttribute('data-theme-id').catch(() => '');
    const contrasts = [await contrastOf(box.locator('p').first()), await contrastOf(await firstQuestionLabel(form))];
    ok('V14.2b', `M: contraste del aviso y de las etiquetas del formulario (tema ${theme || 'por defecto'}) ≥ 4,5:1`, '≥ 4.5',
      contrasts.join(' / '), contrasts.every((value) => value >= 4.5));
    ok('V14.3', 'M: no se puede guardar hasta completar cada dato con un valor válido', true, await blocksIncomplete(form, 'Guardar los datos que faltan'));
    await fillMissing(form);
    const sent = s.page.waitForResponse((r) => r.url().includes('/rpc/genesis_nutrition_survey') && r.request().postDataJSON()?.p_action === 'COMPLETE_MISSING');
    await send(form, { name: 'Guardar los datos que faltan' });
    const response = await sent;
    const keys = Object.keys(response.request().postDataJSON()?.p_answers ?? {}).sort().join(',');
    await s.page.getByText('Datos guardados.', { exact: false }).waitFor({ timeout: 90000 });
    await shot(s.page, 'missing-saved');
    const after = answersOf(am);
    const rev1 = revisionOf(am, 1);
    const rev2 = revisionOf(am, 2);
    ok('V14.4', 'M: viajan solo los datos que faltaban; nueva revisión 2 con origen «datos que faltaban» (desde la 1, con sus campos) y cuestionario v2',
      '200/activityLevel,meals,schedule,trainingSessions/2/MISSING_UPDATE/2/1/["schedule", "meals", "activityLevel", "trainingSessions"]',
      `${response.status()}/${keys}/${after.length}/${after[1]?.origin}/${after[1]?.qv}/${rev2.from}/${rev2.fields}`);
    ok('V14.5', 'M: la revisión 1 queda intacta y la 2 conserva objetivo, alimentos, alergias y evitar, con los datos aportados',
      `${before[0]?.h}/${M_ANSWERS.goal}|${M_ANSWERS.foods}|${M_ANSWERS.allergies}|${M_ANSWERS.avoid}|Mañanas; cocino los domingos|3|LIGHT|2`,
      `${after[0]?.h}/${[rev2.goal, rev2.foods, rev2.allergies, rev2.avoid, rev2.schedule, rev2.meals, rev2.activity, rev2.sessions].join('|')}`);
    ok('V14.5b', 'M: la revisión 1 sigue sin los datos que faltaban (no se reescribe el historial)', '///', `${rev1.schedule ?? ''}/${rev1.meals ?? ''}/${rev1.activity ?? ''}/${rev1.sessions ?? ''}`);
    ok('V14.6', 'M: el plan vigente, el objetivo, las preferencias y el semáforo no cambian', planBefore, profileOf(am));
    ok('V14.7', 'M: el siguiente paso deja de ser «completar datos» y El Arquitecto ya no pide nada', 'false/0',
      `${(await evaluationOf(ce, am)).evaluation.nextStep === 'COMPLETE_MISSING'}/${await s.page.getByTestId('own-survey-missing').count()}`);
    await s.close();
    // Pestaña antigua (móvil): intenta guardar sobre la revisión anterior.
    const old = stale.page.getByTestId('missing-form');
    await fillMissing(old);
    await send(old, { name: 'Guardar los datos que faltan' });
    await stale.page.getByText('La encuesta cambió en otra sesión', { exact: false }).waitFor();
    ok('V14.8', 'pestaña antigua (móvil): mensaje accionable, el formulario desaparece y no se crea otra revisión', '0/2',
      `${await stale.page.getByTestId('missing-form').count()}/${answersOf(am).length}`);
    await shot(stale.page, 'missing-stale');
    const proposalLine = stale.page.getByTestId('own-proposal');
    const proposalContrast = (await proposalLine.count()) ? await contrastOf(proposalLine) : 0;
    ok('V14.8b', 'pestaña antigua (móvil): el estado de la propuesta se lee (≥ 4,5:1)', '≥ 4.5', proposalContrast, proposalContrast >= 4.5);
    await stale.close();
    const c = await session(ce);
    await c.page.goto(`${APP}/coach/client/${am.profileId}?tab=nutrition`);
    await c.page.getByText('cuestionario v2 · Datos que faltaban', { exact: false }).waitFor();
    ok('V14.9', 'coach: la revisión muestra su origen y el cuestionario v2, sin datos pendientes', 0, await c.page.getByTestId('survey-missing').count());
    await c.close();
  });

  await step('V13', 'envío desde la interfaz con un solo módulo (sin respuestas anteriores del otro)', async () => {
    checked(await ce.client.rpc('genesis_protocol_reevaluation', { p_athlete: aj.profileId, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Actualiza solo nutrición.' }), 'REQUEST nutrición');
    let s = await session(aj);
    await s.page.goto(`${APP}/client`);
    await s.page.getByRole('button', { name: 'Revisar mi evaluación' }).click();
    let form = s.page.getByTestId('reevaluation-athlete-form');
    await form.waitFor();
    ok('V13.1', 'solo nutrición: el formulario no muestra campos de entrenamiento', 0, await questionPresent(form, 'experience', 'Experiencia de entrenamiento'));
    await send(form, { testId: 'reevaluation-submit' });
    await s.page.getByText('Evaluación enviada.', { exact: false }).waitFor();
    let row = latestRequest(aj);
    ok('V13.2', 'solo nutrición (precargada de la encuesta) enviada: PENDING_COACH, se guarda solo «nutrition» y sin base de entrenamiento',
      'PENDING_COACH/nutrition/', `${row.status}/${row.keys}/${row.sessions}`);
    await s.close();

    checked(await ce.client.rpc('genesis_protocol_reevaluation', { p_athlete: an.profileId, p_action: 'REQUEST', p_scopes: ['TRAINING'], p_note: 'Actualiza solo entrenamiento.' }), 'REQUEST entrenamiento');
    s = await session(an);
    await s.page.goto(`${APP}/client`);
    await s.page.getByRole('button', { name: 'Revisar mi evaluación' }).click();
    form = s.page.getByTestId('reevaluation-athlete-form');
    await form.waitFor();
    ok('V13.3', 'solo entrenamiento: el formulario no muestra campos de nutrición', 0, await questionPresent(form, 'trainingSessions', 'Sesiones de entrenamiento por semana'));
    await answer(form, 'experience', 'Experiencia de entrenamiento', 'BEGINNER');
    await answer(form, 'daysPerWeek', 'Días disponibles por semana', '3');
    await answer(form, 'sessionMinutes', 'Minutos disponibles por sesión', '40');
    await answer(form, 'equipment', 'Equipamiento disponible', 'Bandas y peso corporal');
    await send(form, { testId: 'reevaluation-submit' });
    await s.page.getByText('Evaluación enviada.', { exact: false }).waitFor();
    row = latestRequest(an);
    ok('V13.4', 'solo entrenamiento enviada: PENDING_COACH, se guarda solo «training» y la base usa sus 3 días',
      'PENDING_COACH/training/3', `${row.status}/${row.keys}/${row.sessions}`);
    await s.close();
  });
  await c1.close();

  ok('N0', 'red: 0 peticiones al proyecto de producción', 0, sink.forbidden);
  ok('N1', 'sin errores de página', 0, sink.errors.length, sink.errors.length === 0);
  if (sink.errors.length) log('errores de página:', sink.errors.slice(0, 5).join(' | '));
} catch (error) {
  fatal = error;
  log('ERROR FATAL:', String(error?.stack ?? error).split('\n').slice(0, 4).join(' '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  try {
    const residue = await cleanup();
    ok('Z', 'limpieza: 0 cuentas, perfiles, avisos, programas, filas private y cuentas qa-eval de esta corrida', '0/0/0/0/0/0/0', residue);
  } catch (error) { ok('Z', 'limpieza', 'sin error', error.message, false); }
  const failed = results.filter((r) => !r.pass).length + (fatal ? 1 : 0);
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `eval-hosted-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, served: SERVED?.host ?? 'local', at: new Date().toISOString(), results, fatal: fatal ? redact(fatal.message) : null }, null, 2));
  log(`RESUMEN EVAL E2E ALOJADA ${RUN}: ${results.filter((r) => r.pass).length} PASS, ${failed} FAIL. Evidencia: ${evidence}`);
  process.exit(failed ? 1 : 0);
}

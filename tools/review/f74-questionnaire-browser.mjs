// F7.4 de diciembre (entregable B) · Accesibilidad y aspecto del cuestionario de selección, SOLO en el laboratorio Docker
// genesis-f7 (nunca producción ni revisión):
//   GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-browser.mjs
// Compila esta copia con las claves del laboratorio y recorre la matriz tema (oscuro/claro: preajuste del Coach Élite) × idioma
// (ES/EN: preferencia de la cuenta) × pantalla (escritorio 1280 px / móvil 390 px), con movimiento reducido.
// Superficies (cuentas sintéticas f0-f74a<corrida>-*@example.test; nada se envía, solo se mira y se elige):
//   alta (paso del objetivo; el borrador lo sirve una Edge Function que el laboratorio no tiene, así que SOLO su respuesta se
//   simula en el navegador), encuesta inicial (sin tocar, con errores y con respuestas), su resumen, «Completar datos»,
//   reevaluación de nutrición y entrenamiento con respuestas anteriores, y cambio de objetivo.
// En cada una: nombre accesible de cada control y grupo (árbol de accesibilidad de Chromium), contraste del texto ≥ 4,5:1 (3:1 si
// es grande), indicadores no textuales ≥ 3:1 (borde y marca de lo elegido, marca o borde de lo no elegido, borde de los campos de
// texto), foco visible ≥ 2 px y ≥ 3:1 en cada parada de Tab, objetivos táctiles ≥ 44 px, sin desbordamiento horizontal, sin
// textos del otro idioma y sin transiciones ni animaciones con «reducir movimiento». En la encuesta, además, teclado de punta a
// punta: Espacio y flechas en las opciones, Enter para revisar (foco al resumen), «Editar» y «Volver a editar» devuelven el foco.
// Capturas en .lab/f74/a11y/<corrida>/. Limpieza en `finally`: base del laboratorio idéntica a la instantánea.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import { QUESTIONNAIRE_PROFILE as PROFILE, axNames, measureSurface, tabWalk } from './a11y-audit.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const k = lab.localKeys();
const API = k.apiUrl;
const FORBIDDEN = ['kfcprkjhlcimdfcxputm', 'tmavvpogmyhecocmhrtz'];
const RUN = randomBytes(3).toString('hex');
const TAG = `f74a${RUN}`;
const OUT = resolve(REPO, '.lab/f74/a11y', RUN);
mkdirSync(OUT, { recursive: true });
const PORT = 5320;
const THEMES = { dark: '#0a0a0a', light: '#f5f5f5' };
const LOCALES = ['es', 'en'];
// Solo para depurar: F74_A11Y_ONLY=dark-es limita la matriz (la evidencia se toma siempre con la matriz completa).
const ONLY = process.env.F74_A11Y_ONLY ? process.env.F74_A11Y_ONLY.split(',') : null;
const COMBOS = Object.keys(THEMES).flatMap((theme) => LOCALES.map((locale) => [theme, locale])).filter(([theme, locale]) => !ONLY || ONLY.includes(`${theme}-${locale}`));
const VIEWPORTS = [{ id: 'desktop', size: { width: 1280, height: 900 } }, { id: 'mobile', size: { width: 390, height: 844 } }];
const WRITE_ACTIONS = new Set(['SAVE', 'SUBMIT', 'COMPLETE_MISSING', 'UPDATE_ACTIVITY', 'REQUEST', 'APPROVE', 'CANCEL', 'REPLACE']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const one = (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};

const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 900) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(16)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};

// ------------------------------------------------------------------------------------------------ datos
const catalogSql = () => {
  const lines = readFileSync(resolve(REPO, 'supabase/migrations/20261129041502_nutrition_verified_food_catalog.sql'), 'utf8').split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('insert into private.nutrition_food_catalog'));
  const end = lines.findIndex((l, i) => i > start && /;\s*$/.test(l));
  const allergens = readFileSync(resolve(REPO, 'supabase/migrations/20261129044929_nutrition_catalog_allergen_tags.sql'), 'utf8')
    .split(/\r?\n/).filter((l) => l.startsWith('update private.nutrition_food_catalog set allergens')).join('\n');
  const f2 = readFileSync(resolve(REPO, 'supabase/migrations/20261202005535_genesis_f2_nutrition_proposals.sql'), 'utf8').split(/\r?\n/);
  const from = f2.findIndex((l) => l.startsWith('update private.nutrition_food_catalog c set preparation_state'));
  const to = f2.findIndex((l, i) => i > from && /;\s*$/.test(l));
  if (start < 0 || end < 0 || from < 0 || to < 0) throw new Error('no se encontró el catálogo de referencia en las migraciones');
  return `${lines.slice(start, end + 1).join('\n')}\n${allergens}\n${f2.slice(from, to + 1).join('\n')}\n`;
};
const LEGACY = '{"proteins":["egg_whites","whey"],"carbs":["white_rice","potato"],"fats":["avocado"]}';
// «Completar datos»: respuesta antigua sin actividad ni sesiones.
const B_V1 = '{"goal":"Recomposición corporal","foods":"Pollo, arroz, aguacate","allergies":"Ninguna","avoid":"","schedule":"Como fuera los martes","meals":"4"}';
// Reevaluación y cambio de objetivo: respuesta completa anterior (con una alergia conocida y un alimento a evitar).
const C_V1 = '{"goal":"Pérdida de grasa","foods":"Pollo, arroz, avena, frutas","allergies":"Maní","avoid":"Atún","activityLevel":"MODERATE","trainingSessions":"3","meals":"4","schedule":"Entreno por la tarde; presupuesto medio"}';
const D_V1 = '{"goal":"Ganancia muscular","foods":"Pollo, arroz","allergies":"Ninguna","avoid":"","activityLevel":"LIGHT","trainingSessions":"2","meals":"3","schedule":"Sin cambios"}';
const DRAFT = { step: 2, coachCode: 'QA-COACH', fullName: 'Atleta Cuestionario A QA', age: 30, weight: 72, height: 175, gender: 'Masculino', goal: null, injuries: '', legalAccepted: false, frontPath: null, sidePath: null, backPath: null };

function setupSql() {
  const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  return `${harness}
do $setup$
declare ce uuid; aa uuid; ab uuid; ac uuid; ad uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  update public.coaches_profile set full_name = 'Coach Elite QA', theme_id = 'dark' where user_id = ce;
  aa := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-aa');
  ab := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ab');
  ac := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ac');
  ad := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ad');
  update public.athletes_profile set full_name = 'Atleta Cuestionario A QA', goal = 'MUSCLE_GAIN', food_preferences = '${LEGACY}'::jsonb where id = aa;
  update public.athletes_profile set full_name = 'Atleta Cuestionario B QA' where id = ab;
  update public.athletes_profile set full_name = 'Atleta Cuestionario C QA', goal = 'FAT_LOSS' where id = ac;
  update public.athletes_profile set full_name = 'Atleta Cuestionario D QA', goal = 'MUSCLE_GAIN' where id = ad;
  perform pg_temp.f0_seat(aa);
  perform pg_temp.f0_seat(ab);
  perform pg_temp.f0_seat(ac);
  perform pg_temp.f0_seat(ad);
  insert into private.nutrition_survey_requests(athlete_id, revision, pending) values (ab, 1, false), (ac, 1, false), (ad, 1, false);
  insert into private.nutrition_survey_answers(athlete_id, revision, answers) values
    (ab, 1, '${B_V1}'::jsonb), (ac, 1, '${C_V1}'::jsonb), (ad, 1, '${D_V1}'::jsonb);
end $setup$;`;
}
function ids() {
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ('ce'), ('aa'), ('ab'), ('ac'), ('ad')) x(k)
    join auth.users u on u.email like 'f0-${TAG}-' || x.k || '-________@example.test'
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  return JSON.parse(json);
}

// ------------------------------------------------------------------------------------------------ compilación, servidor y sesión
function buildBundle(outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida: ${String(b.stderr).slice(-400)}`);
  return env;
}
async function coachClient(email, password) {
  const client = createClient(API, k.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (!error) return client;
    await sleep(1500);
  }
  throw new Error('el coach no pudo iniciar sesión');
}
async function coachRpc(client, name, params) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const { data, error } = await client.rpc(name, params);
    if (!error) return data;
    if (!/PGRST303|JWT issued at future/i.test(error.message || '')) throw new Error(`${name}: ${error.message}`);
    await sleep(1500);
  }
  throw new Error(`${name}: reloj del contenedor`);
}

let browser = null;
let forbidden = 0;
const rpcLog = [];
const boundaryLog = [];
async function open(locale, { mockBoundary = false } = {}) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[0].size, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  await ctx.addInitScript((value) => window.localStorage.setItem('genesis.preferred-locale', value), locale);
  await ctx.route('**/*', (route) => {
    if (FORBIDDEN.some((ref) => route.request().url().includes(ref))) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  if (mockBoundary) {
    // Solo la respuesta de la Edge Function del alta (no existe en el laboratorio): borrador en el paso del objetivo.
    await ctx.route(`${API}/functions/v1/genesis-athlete-boundary`, (route) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      let action = 'UNKNOWN';
      try { action = route.request().postDataJSON()?.action ?? action; } catch { /* sin cuerpo */ }
      if (!/_ONBOARDING_DRAFT$/.test(action)) { boundaryLog.push(`${action} (sin simular)`); return route.continue(); }
      boundaryLog.push(action);
      const body = { ok: true, allowed: true, code: 'OK', action, ...(action === 'GET_ONBOARDING_DRAFT' ? { draft: DRAFT } : {}) };
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    });
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return;
    let body = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    rpcLog.push({ name: url.pathname.slice('/rest/v1/rpc/'.length), action: body?.p_action ?? null });
  });
  return { ctx, page };
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
async function login(page, email, password, appUrl) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await page.goto(`${appUrl}/`);
    await page.locator('input[type="email"]').first().waitFor();
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    try { await page.waitForURL(/\/client(\/|$|\?)/, { timeout: 25000 }); await dismissInvite(page); return; } catch { /* reloj del contenedor (PGRST303): reintento */ }
    await sleep(1500);
  }
  throw new Error(`no se pudo iniciar sesión como ${email.slice(0, 18)}…`);
}

// Las mediciones (contraste, indicadores, foco, nombres, objetivos, desbordamiento y movimiento) están en ./a11y-audit.mjs.

// ------------------------------------------------------------------------------------------------ superficies
const SELECTORS = {
  onboarding: '[data-testid="onboarding-goal"]',
  survey: '[data-testid="survey-form"]',
  'survey-errors': '[data-testid="survey-form"]',
  'survey-filled': '[data-testid="survey-form"]',
  summary: '[data-testid="survey-form-summary"]',
  missing: '[data-testid="missing-form"]',
  reassessment: '[data-testid="reevaluation-athlete-form"]',
  goal: '[data-testid="goal-change-form"]',
};
const results = {};
async function inspect(page, surface, combo, { walk = true } = {}) {
  const selector = SELECTORS[surface];
  const themeBg = THEMES[combo.theme];
  const data = await page.evaluate(measureSurface, { selector, themeBg, profile: PROFILE });
  if (!data) throw new Error(`no se encontró ${surface} (${combo.key})`);
  data.names = await axNames(page, selector);
  if (walk) data.focus = await tabWalk(page, selector, themeBg, PROFILE);
  await page.locator(selector).screenshot({ path: resolve(OUT, `${surface}-${combo.key}.png`), animations: 'disabled' });
  (results[surface] ||= {})[combo.key] = data;
  return data;
}

const q = (scope, field) => scope.locator(`[data-q-field="${field}"]`);
async function athleteA(page, appUrl, combo, keyboard) {
  // Alta, paso del objetivo (borrador simulado).
  await page.goto(`${appUrl}/client/onboarding`);
  await page.locator(SELECTORS.onboarding).waitFor();
  await inspect(page, 'onboarding', combo);
  await page.locator(`${SELECTORS.onboarding} label:has(input[value="RECOMPOSITION"])`).click();
  keyboard.onboardingPick = await page.locator(SELECTORS.onboarding).getAttribute('data-q-value');

  // Encuesta inicial: sin tocar, con errores y con respuestas; luego el resumen. Todo con teclado salvo abrir la página.
  await page.goto(`${appUrl}/client/arquitecto`);
  const form = page.locator(SELECTORS.survey);
  await form.waitFor();
  await inspect(page, 'survey', combo);
  await form.locator('[data-q-review]').focus();
  await page.keyboard.press('Enter');
  await form.locator('.genesis-q-form__alert').waitFor();
  keyboard.errorFocus = await page.evaluate(() => document.activeElement?.closest('[data-q-field]')?.getAttribute('data-q-field') ?? '');
  await inspect(page, 'survey-errors', combo, { walk: false });

  await q(form, 'foods').locator('input[value="CHICKEN"]').focus();
  await page.keyboard.press('Space');
  await q(form, 'foods').locator('input[value="RICE"]').focus();
  await page.keyboard.press('Space');
  keyboard.space = await q(form, 'foods').locator('input:checked').evaluateAll((els) => els.map((el) => el.value).join(','));
  await q(form, 'allergies').locator('input[name$="-none"]').focus();
  await page.keyboard.press('Space');
  keyboard.none = `${await q(form, 'allergies').locator('input[name$="-none"]').isChecked()}:${await q(form, 'allergies').locator('.genesis-q__other input').isDisabled()}`;
  await q(form, 'activityLevel').locator('input[value="SEDENTARY"]').focus();
  await page.keyboard.press('Space');
  const before = await q(form, 'activityLevel').getAttribute('data-q-value');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  keyboard.arrows = `${before}>${await q(form, 'activityLevel').getAttribute('data-q-value')}`;
  await q(form, 'trainingSessions').locator('input[value="2"]').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  keyboard.quick = await q(form, 'trainingSessions').getAttribute('data-q-value');
  keyboard.note = await page.getByTestId('survey-activity-note').getAttribute('data-note');
  await q(form, 'meals').locator('input[value="4"]').focus();
  await page.keyboard.press('Space');
  keyboard.meals = await q(form, 'meals').getAttribute('data-q-value');
  await inspect(page, 'survey-filled', combo);

  await form.locator('[data-q-review]').focus();
  await page.keyboard.press('Enter');
  const summary = page.locator(SELECTORS.summary);
  await summary.waitFor();
  keyboard.summaryFocus = await page.evaluate((sel) => document.activeElement?.tagName === 'H4' && Boolean(document.activeElement.closest(sel)), SELECTORS.summary);
  await inspect(page, 'summary', combo);
  await summary.locator('.genesis-q-summary__edit').first().focus();
  await page.keyboard.press('Enter');
  await form.waitFor();
  keyboard.editFocus = await page.evaluate(() => document.activeElement?.closest('[data-q-block]')?.getAttribute('data-q-block') ?? '');
  await form.locator('[data-q-review]').focus();
  await page.keyboard.press('Enter');
  await summary.waitFor();
  await summary.locator('.genesis-q-summary__back').focus();
  await page.keyboard.press('Enter');
  await form.waitFor();
  keyboard.backFocus = await page.evaluate(() => document.activeElement?.hasAttribute('data-q-review') ?? false);
  // Movimiento: con «reducir» no hay transiciones (medido arriba); sin él existen y son cortas.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  keyboard.motionDefault = await page.evaluate((sel) => Math.max(0, ...[...document.querySelectorAll(`${sel} .genesis-q__chip-face, ${sel} .genesis-q__card-face, ${sel} .genesis-q__pill-face`)]
    .flatMap((el) => getComputedStyle(el).transitionDuration.split(',').map((x) => Number.parseFloat(x) * (x.trim().endsWith('ms') ? 0.001 : 1)))), SELECTORS.survey);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}
async function athleteB(page, appUrl, combo) {
  await page.goto(`${appUrl}/client/arquitecto`);
  const form = page.locator(SELECTORS.missing);
  await form.waitFor({ timeout: 60000 });
  await q(form, 'activityLevel').locator('label:has(input[value="MODERATE"])').click();
  await q(form, 'trainingSessions').locator('label:has(input[value="3"])').click();
  await inspect(page, 'missing', combo);
}
async function athleteC(page, appUrl, combo) {
  await page.goto(`${appUrl}/client`);
  await dismissInvite(page);
  await page.getByTestId('reevaluation-review-own').click();
  const form = page.locator(SELECTORS.reassessment);
  await form.waitFor();
  for (const field of ['foods', 'allergies', 'activityLevel', 'trainingSessions']) await q(form, field).locator('.genesis-q__previous label').nth(1).click();
  await q(form, 'experience').locator('label:has(input[value="INTERMEDIATE"])').click();
  await inspect(page, 'reassessment', combo);
}
async function athleteD(page, appUrl, combo) {
  await page.goto(`${appUrl}/client`);
  await dismissInvite(page);
  const form = page.locator(SELECTORS.goal);
  await form.waitFor();
  await q(form, 'goal').locator('label:has(input[value="FAT_LOSS"])').click();
  await inspect(page, 'goal', combo);
}

// ------------------------------------------------------------------------------------------------ ejecución
const ES_UI = ['Sigue igual', 'Cambiar respuesta', 'Revisar respuestas', 'Otro número', 'Otros alimentos', 'Otra alergia', 'Ninguna', 'Responde esta pregunta',
  'Proteínas y lácteos', 'Tu respuesta anterior', 'Tu objetivo vigente', 'Revisa antes de enviar', 'Volver a editar', 'Sin respuesta', 'Recomposición corporal'];
const EN_UI = ['Still the same', 'Change answer', 'Review answers', 'Other number', 'Other foods', 'Other allergy', 'None', 'Please answer',
  'Protein and dairy', 'Your previous answer', 'Your current goal', 'Review before sending', 'Back to editing', 'No answer', 'Body recomposition'];
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, run: RUN };
let exit = 1;
let server = null;
let before = null;
const keyboardRuns = {};
try {
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  console.log(`F7.4.B · accesibilidad del cuestionario en ${lab.F0_LAB.id} · ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);
  const outDir = resolve(REPO, '.lab/review-dist', 'f74-a11y');
  const env = buildBundle(outDir);
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  if (Number(one('select count(*) from private.nutrition_food_catalog')) !== 0) throw new Error('el catálogo del laboratorio no está vacío');
  before = JSON.parse(one(SNAPSHOT_SQL));
  psql(`${catalogSql()}\n${setupSql()}`);
  const U = ids();
  const password = `${randomBytes(18).toString('base64url')}A9!`;
  psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
    recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
    phone_change_token = '', reauthentication_token = '' where email like 'f0-${TAG}-%';`);
  const appUrl = `http://127.0.0.1:${PORT}`;
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(appUrl)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const coach = await coachClient(U.ce.email, password);
  await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete, p_action: 'REQUEST', p_scopes: ['NUTRITION', 'TRAINING'], p_note: 'Revisión QA de accesibilidad' });
  await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.ad.athlete, p_action: 'REQUEST', p_note: 'Cambio de objetivo QA de accesibilidad' });
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();

  for (const theme of Object.keys(THEMES)) {
    if (!COMBOS.some(([t]) => t === theme)) continue;
    psql(`update public.coaches_profile set theme_id = '${theme}' where id = '${U.ce.coach}';`);
    for (const locale of LOCALES) {
      if (!COMBOS.some(([t, l]) => t === theme && l === locale)) continue;
      psql(`insert into public.user_preferences(user_id, preferred_locale) select id, '${locale}' from auth.users where email like 'f0-${TAG}-%'
        on conflict (user_id) do update set preferred_locale = excluded.preferred_locale;`);
      for (const [who, run, mockBoundary] of [['aa', athleteA, true], ['ab', athleteB, false], ['ac', athleteC, false], ['ad', athleteD, false]]) {
        const { ctx, page } = await open(locale, { mockBoundary });
        try {
          await login(page, U[who].email, password, appUrl);
          for (const viewport of VIEWPORTS) {
            await page.setViewportSize(viewport.size);
            const combo = { theme, locale, viewport: viewport.id, key: `${theme}-${locale}-${viewport.id}` };
            const keyboard = {};
            await run(page, appUrl, combo, keyboard);
            if (who === 'aa') keyboardRuns[combo.key] = keyboard;
          }
        } finally {
          await ctx.close();
        }
      }
      console.log(`  · ${theme}/${locale} recorrido`);
    }
  }

  // ---------------------------------------------------------------------------------------------- comprobaciones
  const combos = (surface) => Object.entries(results[surface] || {});
  const EXPECTED = COMBOS.length * VIEWPORTS.length;
  const worst = (list) => list.reduce((min, item) => (item.ratio < min.ratio ? item : min), { ratio: Infinity });
  const fmt = (item, key) => (item && Number.isFinite(item.ratio) ? `${item.ratio}:1 «${item.text}» ${item.where ?? `${item.kind} ${item.what}`} (${key})` : 'sin elementos');
  for (const surface of Object.keys(SELECTORS)) {
    const entries = combos(surface);
    if (entries.length !== EXPECTED) { check(`X.${surface}`, `${surface}: recorrida en las ${EXPECTED} combinaciones`, false, `${entries.length}`); continue; }
    const unnamed = entries.flatMap(([key, d]) => (d.names || []).filter((n) => !n.name).map((n) => `${n.role} (${key})`));
    const controls = entries[0][1].names?.length ?? 0;
    check(`N.${surface}`, `${surface}: cada control y grupo tiene nombre accesible (árbol de Chromium), en las ${EXPECTED} combinaciones`, controls > 0 && unnamed.length === 0,
      unnamed.slice(0, 4).join(' · ') || `${controls} controles y grupos con nombre`);
    const textFails = entries.flatMap(([key, d]) => d.texts.filter((t) => !t.exempt && t.ratio < t.need).map((t) => ({ ...t, key })));
    const textWorst = entries.map(([key, d]) => ({ key, w: worst(d.texts.filter((t) => !t.exempt)) })).reduce((a, b) => (b.w.ratio < a.w.ratio ? b : a));
    check(`T.${surface}`, `${surface}: contraste del texto ≥ 4,5:1 (3:1 si es grande) en claro y oscuro`, textFails.length === 0,
      textFails.length ? textFails.slice(0, 3).map((t) => `${t.ratio}:1 «${t.text}» ${t.where} ${t.fg}/${t.bg} (${t.key})`).join(' · ') : `mínimo ${fmt(textWorst.w, textWorst.key)}`);
    const gradients = entries.flatMap(([key, d]) => d.texts.filter((t) => t.gradient).map(() => key));
    if (gradients.length) report[`gradients.${surface}`] = [...new Set(gradients)];
    const stateItems = entries.flatMap(([key, d]) => d.state.map((s) => ({ ...s, key })));
    if (stateItems.length) {
      const fails = stateItems.filter((s) => s.ratio < 3);
      const w = worst(stateItems);
      check(`S.${surface}`, `${surface}: lo elegido se distingue con borde y marca ≥ 3:1`, fails.length === 0,
        fails.length ? fails.slice(0, 3).map((s) => fmt(s, s.key)).join(' · ') : `mínimo ${fmt(w, w.key)}`);
    }
    // WCAG 1.4.11: el borde de un campo de texto lo identifica (obligatorio ≥ 3:1). Una opción con texto se identifica por su
    // texto; su borde sin elegir se registra solo como información (el estado elegido se mide arriba).
    const boundaryItems = entries.flatMap(([key, d]) => d.boundary.map((s) => ({ ...s, key })));
    const fields = boundaryItems.filter((s) => s.required);
    if (fields.length) {
      const fails = fields.filter((s) => s.ratio < 3);
      const w = worst(fields);
      check(`B.${surface}`, `${surface}: cada campo de texto se identifica por su borde o su relleno ≥ 3:1`, fails.length === 0,
        fails.length ? `${fails.length} · ${[...new Set(fails.map((s) => `${s.what} ${s.ratio}:1 «${s.text}» (${s.key})`))].slice(0, 4).join(' · ')}` : `mínimo ${fmt(w, w.key)}`);
    }
    const options = boundaryItems.filter((s) => !s.required);
    if (options.length) report[`options.${surface}`] = Object.fromEntries(['marca vacía', 'borde'].map((what) => [what, Math.min(...options.filter((s) => s.what === what).map((s) => s.ratio))]));
    const walks = entries.filter(([, d]) => d.focus);
    if (walks.length) {
      const bad = walks.flatMap(([key, d]) => d.focus.stops.filter((s) => !s.shown || s.ratio < 3)
        .map((s) => `${s.tag} ${s.type} «${s.text}» ${s.style} ${s.width}px ${s.color} sobre ${s.against} = ${s.ratio}:1 [${s.cls}] (${key})${s.debug ? ` ${JSON.stringify(s.debug)}` : ''}`));
      const trapped = walks.filter(([, d]) => d.focus.trapped).map(([key]) => key);
      const counts = [...new Set(walks.map(([, d]) => d.focus.stops.length))].join('/');
      const minRatio = Math.min(...walks.flatMap(([, d]) => d.focus.stops.map((s) => s.ratio)));
      check(`F.${surface}`, `${surface}: con Tab cada parada muestra foco visible (≥ 2 px, ≥ 3:1) y el foco sale sin quedar atrapado`,
        bad.length === 0 && trapped.length === 0 && walks.every(([, d]) => d.focus.stops.length > 0),
        bad.slice(0, 3).join(' · ') || (trapped.length ? `atrapado en ${trapped.join(', ')}` : `${counts} paradas; anillo mínimo ${minRatio}:1; salida ${[...new Set(walks.map(([, d]) => d.focus.exit))].join('/')}`));
    }
    const small = entries.flatMap(([key, d]) => d.targets.filter((t) => t.w < 43.5 || t.h < 43.5).map((t) => `${t.where} «${t.text}» ${t.w}×${t.h} (${key})`));
    const minTarget = Math.min(...entries.flatMap(([, d]) => d.targets.map((t) => Math.min(t.w, t.h))));
    check(`G.${surface}`, `${surface}: objetivos táctiles ≥ 44 px (opciones, campos y botones)`, small.length === 0, small.slice(0, 3).join(' · ') || `mínimo ${minTarget} px`);
    const overflow = entries.filter(([, d]) => d.overflow.page || d.overflow.outsideViewport.length || d.overflow.clipped.length)
      .map(([key, d]) => `${key}: ${d.overflow.page ? 'página ' : ''}${d.overflow.outsideViewport.join(',')} ${d.overflow.clipped.join(',')}`);
    check(`O.${surface}`, `${surface}: sin desbordamiento horizontal ni texto recortado (390 y 1280 px)`, overflow.length === 0, overflow.slice(0, 3).join(' · '));
    const leftovers = entries.flatMap(([key, d]) => {
      const locale = key.split('-')[1];
      const foreign = (locale === 'en' ? ES_UI : EN_UI).filter((s) => new RegExp(`(^|[^\\p{L}])${s}([^\\p{L}]|$)`, 'u').test(d.uiText));
      return [...(d.lang === locale ? [] : [`lang=${d.lang} (${key})`]), ...foreign.map((s) => `«${s}» (${key})`)];
    });
    check(`L.${surface}`, `${surface}: sin textos de interfaz del otro idioma y html lang correcto`, leftovers.length === 0, leftovers.slice(0, 4).join(' · '));
    const moving = entries.filter(([, d]) => d.motion.maxTransition > 0.001 || d.motion.animations > 0).map(([key, d]) => `${key}: ${d.motion.maxTransition}s/${d.motion.animations}`);
    check(`M.${surface}`, `${surface}: con «reducir movimiento» no hay transiciones ni animaciones (≤ 1 ms)`, moving.length === 0, moving.slice(0, 3).join(' · '));
    const themeOff = entries.filter(([key, d]) => d.theme !== key.split('-')[0]).map(([key, d]) => `${key}: ${d.theme}`);
    check(`Θ.${surface}`, `${surface}: el tema aplicado es el del coach en cada combinación`, themeOff.length === 0, themeOff.join(' · '));
  }
  const kb = Object.entries(keyboardRuns);
  const every = (fn) => kb.length === EXPECTED && kb.every(([, r]) => fn(r));
  const show = (field) => [...new Set(kb.map(([, r]) => String(r[field])))].join(' | ');
  check('K.errors', 'Enter en «Revisar» con todo vacío: aviso y el foco va a la primera pregunta con error (alimentos)', every((r) => r.errorFocus === 'foods'), show('errorFocus'));
  check('K.space', 'Espacio marca casillas (Pollo y Arroz)', every((r) => r.space === 'CHICKEN,RICE'), show('space'));
  check('K.none', 'Espacio en «Ninguna»: queda marcada y bloquea «Otra»', every((r) => r.none === 'true:true'), show('none'));
  check('K.arrows', 'flechas dentro del grupo de tarjetas: Sedentaria → Moderada', every((r) => r.arrows === 'SEDENTARY>MODERATE'), show('arrows'));
  check('K.quick', 'opciones rápidas: Espacio y flecha derecha (2 → 3) y la nota del límite compartido', every((r) => r.quick === '3' && r.note === 'SHARED_LIMIT'), `${show('quick')} · ${show('note')}`);
  check('K.meals', 'comidas con Espacio (4)', every((r) => r.meals === '4'), show('meals'));
  check('K.enter', 'Enter en «Revisar respuestas» abre el resumen con el foco en su título', every((r) => r.summaryFocus === true), show('summaryFocus'));
  check('K.edit', '«Editar» con Enter vuelve al formulario con el foco en la primera pregunta del bloque', every((r) => r.editFocus === 'goal'), show('editFocus'));
  check('K.back', '«Volver a editar» con Enter devuelve el foco a «Revisar respuestas»', every((r) => r.backFocus === true), show('backFocus'));
  check('K.onboarding', 'alta: la tarjeta «Recomposición corporal» se elige y ninguna venía marcada', every((r) => r.onboardingPick === 'RECOMPOSITION')
    && Object.values(results.onboarding || {}).every((d) => d.state.length === 0), show('onboardingPick'));
  check('M.default', 'sin «reducir movimiento» las transiciones existen y son cortas (≤ 0,2 s)', every((r) => r.motionDefault > 0 && r.motionDefault <= 0.2), show('motionDefault'));
  const writes = rpcLog.filter((c) => WRITE_ACTIONS.has(String(c.action)));
  check('W.none', 'solo se mira y se elige: ninguna escritura del atleta (SAVE, SUBMIT, COMPLETE_MISSING, UPDATE_ACTIVITY…)', writes.length === 0,
    writes.map((c) => `${c.name}:${c.action}`).slice(0, 4).join(' · ') || `${rpcLog.length} llamadas RPC de lectura o preparación`);
  check('W.boundary', 'alta: solo se simuló el borrador (GET/SAVE_ONBOARDING_DRAFT); lo demás siguió su camino normal', boundaryLog.includes('GET_ONBOARDING_DRAFT')
    && boundaryLog.filter((a) => !a.endsWith('(sin simular)')).every((a) => /_ONBOARDING_DRAFT$/.test(a)), [...new Set(boundaryLog)].join(', '));
  report.results = results;
  report.keyboard = keyboardRuns;
  report.rpc = rpcLog.reduce((acc, c) => { const key = `${c.name}:${c.action ?? '-'}`; acc[key] = (acc[key] ?? 0) + 1; return acc; }, {});
  exit = 0;
} catch (error) {
  const lines = String(error?.stack ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución del arnés', false, lines.slice(0, 4).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (before) {
    const r = lab.psqlLocal(`begin;
delete from public.audit_logs where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.system_notifications where recipient_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.user_preferences where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.users_master where id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from auth.users where email like 'f0-${TAG}-%';
delete from private.nutrition_food_catalog;
commit;`, { single: false, tuples: true });
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
    check('CLEAN', 'limpieza: base del laboratorio idéntica a la instantánea inicial (todas las tablas, auth y storage; catálogo vacío otra vez)',
      r.status === 0 && diffs.length === 0, diffs.join(', ') || (r.status === 0 ? '' : String(r.stderr).slice(0, 300)));
  }
  check('PROD', 'ninguna petición a producción ni a revisión', forbidden === 0, `${forbidden}`);
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f74-a11y-${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.4.B · accesibilidad: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

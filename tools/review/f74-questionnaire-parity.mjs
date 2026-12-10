// F7.4 de diciembre (entregable B) · Paridad OBLIGATORIA base↔candidata del cuestionario de selección, en el laboratorio
// Docker genesis-f7. Nunca producción ni revisión.
//   GENESIS_LAB=genesis-f7 node tools/review/f74-questionnaire-parity.mjs [--base bbea90c] [--only base|candidate]
// Compila la base (git archive del commit, en .lab/f74/base-src) y la candidata (esta copia) con las claves del laboratorio,
// y ejecuta los MISMOS escenarios con cada interfaz: la base con sus textos y desplegables, la candidata con opciones, «Otro»,
// «Sigue igual» y resumen. Compara lo que sale hacia el servidor (p_answers de cada envío y la carga FULFILL con la que El
// Arquitecto guarda cada propuesta), las respuestas guardadas (todas las revisiones), las propuestas y las solicitudes.
// Escenarios (cuentas sintéticas f0-f74p<corrida>-*@example.test, contraseña aleatoria en memoria):
//   S1 encuesta inicial SIN datos previos (objetivo vigente «Ganancia muscular»), con preferencias heredadas (alimentos de la encuesta antigua), alergia conocida y
//      no reconocida («Maní, kiwi»), corrección antes de enviar (se añade «Huevo» tras revisar) y Moderada con 3 sesiones.
//   S2 reevaluación PARCIAL (solo nutrición): actividad Sedentaria con CERO sesiones y alergia corregida; el coach aprueba y la
//      nueva revisión alimenta a El Arquitecto (propuesta preparada al abrir la pantalla).
//   S3 cambio de objetivo (Pérdida de grasa, «Ninguna» explícita, 3 comidas); el coach aprueba; la revisión hereda la
//      actividad y el atleta la cambia (Ligera, 2 sesiones): UPDATE_ACTIVITY y su propuesta.
//   S4 «Completar datos»: respuesta antigua sin actividad; solo se piden y envían esos dos datos (COMPLETE_MISSING).
//   S5 reevaluación PARCIAL (solo entrenamiento): experiencia, días, minutos y equipamiento; el coach aprueba.
//   S6 atleta C con el auxiliar COMPARTIDO de los arneses de regresión (tools/review/questionnaire-ui.mjs), mismo código en la
//      base y en la candidata: encuesta, reevaluación cuya solicitud se reemplaza en otra sesión mientras el atleta responde
//      (rechazo, vuelta al formulario sin perder lo escrito y envío) y cambio de objetivo con tarjetas/desplegable.
//      La alta (objetivo del perfil) pasa por una Edge Function que el laboratorio no sirve: se cubre con las pruebas unitarias
//      (mismos cuatro códigos) y con los arneses alojados de F1 y de alta en revisión.
// La candidata registra además comprobaciones propias (sin preselección, «Ninguna» explícita, nota del límite compartido,
// aviso de alergia no reconocida, resumen y «Editar», solo módulos pedidos, solo lo que falta). La única diferencia esperada
// con la base es que la base enviaba 4 comidas y 3 sesiones sin que la persona las eligiera: aquí se eligen siempre de forma
// explícita (con el mismo valor) y se documenta aparte. Limpieza en `finally`: base del laboratorio idéntica a la instantánea.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import * as qui from './questionnaire-ui.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const BASE = arg('--base') ?? 'bbea90c';
const ONLY = arg('--only');
if (ONLY && !['base', 'candidate'].includes(ONLY)) throw new Error('--only admite base o candidate');
const { composeChoices } = await import('../../src/utils/questionnaireChoices.js');
const OUT = resolve(REPO, '.lab/f74/parity');
mkdirSync(OUT, { recursive: true });
const k = lab.localKeys();
const API = k.apiUrl;
const FORBIDDEN = ['kfcprkjhlcimdfcxputm', 'tmavvpogmyhecocmhrtz'];
const RUN = randomBytes(3).toString('hex');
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
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(10)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};

// ------------------------------------------------------------------------------------------------ intención de cada escenario
// Lo que la persona responde. La base lo recibe escrito (el texto exacto que compone la candidata); la candidata, con opciones.
const S1 = {
  foods: { chips: ['Pollo', 'Arroz', 'Avena'], other: 'frutas' },
  foodsCorrected: { chips: ['Pollo', 'Huevo', 'Arroz', 'Avena'], other: 'frutas' },
  allergies: { chips: ['Maní'], other: 'kiwi' },
  avoid: { chips: ['Atún'], other: '' },
  activityLevel: 'MODERATE', trainingSessions: '3', meals: '4', schedule: 'Entreno por la mañana; presupuesto medio',
};
const S2 = { activityLevel: 'SEDENTARY', trainingSessions: '0', allergies: { chips: ['Maní'], other: '' } };
const S3 = { goal: 'FAT_LOSS', foods: { chips: ['Pollo', 'Arroz'], other: '' }, allergies: { none: true }, schedule: 'Sin cambios', meals: '3' };
const S3b = { activityLevel: 'LIGHT', trainingSessions: '2' };
const S4 = { activityLevel: 'HIGH', trainingSessions: '6' };
const S5 = { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo' };
const FOOD_VALUES = { Pollo: 'CHICKEN', Huevo: 'EGG', Arroz: 'RICE', Avena: 'OATS', Atún: 'TUNA' };
const ALLERGY_VALUES = { Maní: 'PEANUT' };
const valuesOf = (labels, map) => labels.map((label) => map[label]);
const textOf = (kind, spec) => composeChoices(kind, {
  none: Boolean(spec.none), selected: valuesOf(spec.chips || [], kind === 'allergies' ? ALLERGY_VALUES : FOOD_VALUES), other: spec.other || '',
}, 'es');

// ------------------------------------------------------------------------------------------------ compilación y servidor
function buildBundle(cwd, outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida en ${cwd}: ${String(b.stderr).slice(-400)}`);
  return env;
}
function extractBase() {
  const baseDir = resolve(REPO, '.lab/f74/base-src');
  rmSync(baseDir, { recursive: true, force: true });
  mkdirSync(baseDir, { recursive: true });
  const archive = spawnSync('git', ['archive', '--format=tar', BASE], { cwd: REPO, maxBuffer: 512 * 1024 * 1024 });
  if (archive.status !== 0) throw new Error('git archive falló');
  const untar = spawnSync('tar', ['-x', '-C', '.lab/f74/base-src'], { cwd: REPO, input: archive.stdout, maxBuffer: 512 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`tar falló: ${String(untar.stderr).slice(0, 200)}`);
  return baseDir;
}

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
const B_V1 = '{"goal":"Recomposición corporal","foods":"Pollo, arroz, aguacate","allergies":"Ninguna","avoid":"","schedule":"Como fuera los martes","meals":"4"}';

function setupSql(tag) {
  const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  return `${harness}
do $setup$
declare ce uuid; aa uuid; ab uuid; ac uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${tag}-ce');
  update public.coaches_profile set full_name = 'Coach Elite QA', theme_id = 'dark' where user_id = ce;
  aa := pg_temp.f0_athlete(ce, 'ELITE', '${tag}-aa');
  ab := pg_temp.f0_athlete(ce, 'ELITE', '${tag}-ab');
  ac := pg_temp.f0_athlete(ce, 'ELITE', '${tag}-ac');
  update public.athletes_profile set full_name = 'Atleta Cuestionario A QA', goal = 'MUSCLE_GAIN', food_preferences = '${LEGACY}'::jsonb where id = aa;
  update public.athletes_profile set full_name = 'Atleta Cuestionario B QA' where id = ab;
  update public.athletes_profile set full_name = 'Atleta Cuestionario C QA', goal = 'MAINTENANCE' where id = ac;
  perform pg_temp.f0_seat(aa);
  perform pg_temp.f0_seat(ab);
  perform pg_temp.f0_seat(ac);
  insert into private.nutrition_survey_requests(athlete_id, revision, pending) values (ab, 1, false);
  insert into private.nutrition_survey_answers(athlete_id, revision, answers) values (ab, 1, '${B_V1}'::jsonb);
end $setup$;`;
}

function ids(tag) {
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ('ce'), ('aa'), ('ab'), ('ac')) x(k)
    join auth.users u on u.email like 'f0-${tag}-' || x.k || '-________@example.test'
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  return JSON.parse(json);
}

// Estado guardado de un atleta: todas las revisiones de la encuesta, propuestas, reevaluaciones y cambios de objetivo.
function stored(athleteId) {
  const q = (sql) => JSON.parse(one(sql) || 'null');
  return {
    survey: q(`select json_build_object('revision', revision, 'pending', pending)::text from private.nutrition_survey_requests where athlete_id = '${athleteId}'`),
    answers: q(`select coalesce(json_agg(json_build_object('revision', revision, 'answers', answers) order by revision), '[]')::text from private.nutrition_survey_answers where athlete_id = '${athleteId}'`),
    proposals: q(`select coalesce(json_agg(to_jsonb(p) order by p.survey_revision, p.created_at), '[]')::text from private.nutrition_proposals p where athlete_id = '${athleteId}'`),
    reassessments: q(`select coalesce(json_agg(json_build_object('status', status, 'scopes', scopes, 'answers', answers, 'request_note', request_note, 'review_note', review_note) order by requested_at), '[]')::text from private.protocol_reassessment_requests where athlete_id = '${athleteId}'`),
    goalChanges: q(`select coalesce(json_agg(json_build_object('status', status, 'answers', answers, 'before_profile', before_profile, 'review_note', review_note) order by requested_at), '[]')::text from private.athlete_goal_changes where athlete_id = '${athleteId}'`),
    profile: q(`select json_build_object('goal', goal, 'age', age, 'weight', weight, 'height', height, 'gender', gender)::text from public.athletes_profile where id = '${athleteId}'`),
  };
}

// Normalización para comparar corridas distintas: identificadores y marcas de tiempo cambian; todo lo demás debe coincidir.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const STAMP_INSIDE = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?/g;
function normalize(value, map = new Map()) {
  if (Array.isArray(value)) return value.map((item) => normalize(item, map));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key], map)]));
  if (typeof value === 'string' && UUID.test(value)) { if (!map.has(value)) map.set(value, `<id:${map.size + 1}>`); return map.get(value); }
  if (typeof value === 'string' && STAMP.test(value)) return '<tiempo>';
  // La nota del plan incrusta la marca de la revisión («Encuesta 2 · 2026-12-09T06:44:38.640265+00:00»).
  if (typeof value === 'string') return value.replace(STAMP_INSIDE, '<tiempo>');
  return value;
}

// ------------------------------------------------------------------------------------------------ navegador
let browser = null;
let forbidden = 0;
async function context() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  await ctx.addInitScript(() => window.localStorage.setItem('genesis.preferred-locale', 'es'));
  await ctx.route('**/*', (route) => {
    if (FORBIDDEN.some((ref) => route.request().url().includes(ref))) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  return ctx;
}
function capture(page) {
  const calls = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'POST' || !url.pathname.startsWith('/rest/v1/rpc/')) return;
    let body = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    calls.push({ name: url.pathname.slice('/rest/v1/rpc/'.length), body });
  });
  return calls;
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
const rpcAfter = (calls, from, name, action) => calls.slice(from).filter((c) => c.name === name && (!action || c.body?.p_action === action));

// Controles. Base: etiquetas y desplegables de siempre. Candidata: preguntas [data-q-field] con opciones.
const question = (scope, field) => scope.locator(`[data-q-field="${field}"]`);
const clickChoice = (q, value) => q.locator(`label:has(input[value="${value}"])`).first().click();
async function changeMode(q) {
  if ((await q.getAttribute('data-q-mode')) === 'KEEP') await q.locator('label', { hasText: 'Cambiar respuesta' }).first().click();
}
async function setChips(q, spec, map) {
  await changeMode(q);
  if (spec.none) { await q.locator('label.genesis-q__chip--none').click(); return; }
  const checked = await q.locator('input[type="checkbox"]:checked').evaluateAll((els) => els.map((el) => el.value).filter((v) => v && v !== 'on'));
  for (const value of checked) await clickChoice(q, value);
  for (const label of spec.chips || []) await clickChoice(q, map[label]);
  await q.locator('.genesis-q__other input').fill(spec.other || '');
}
async function setQuick(q, value) {
  await changeMode(q);
  await clickChoice(q, value);
}
async function setText(q, value) {
  await changeMode(q);
  await q.locator('textarea, input[type="text"]').first().fill(value);
}
async function reviewAndSend(scope, page, sendName) {
  await scope.getByRole('button', { name: 'Revisar respuestas', exact: true }).click();
  await page.getByRole('button', { name: sendName, exact: true }).click();
}

// La propuesta de la última revisión deja de estar PENDING (o no existe): así el siguiente paso no compite con la recuperación.
async function settle(athleteId, minRevision = 0) {
  for (let i = 0; i < 120; i += 1) {
    const row = one(`select coalesce(max(s.revision), 0) || ':' || coalesce((select p.state from private.nutrition_proposals p
      where p.athlete_id = '${athleteId}' and p.survey_revision = max(s.revision) order by p.created_at desc limit 1), '-')
      from private.nutrition_survey_answers s where s.athlete_id = '${athleteId}'`);
    const [revision, state] = row.split(':');
    if (Number(revision) >= minRevision && state !== 'PENDING') { await sleep(400); return `${revision}:${state}`; }
    await sleep(500);
  }
  throw new Error(`la propuesta de ${athleteId.slice(0, 8)} sigue pendiente`);
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}

// ------------------------------------------------------------------------------------------------ escenarios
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

async function runLabel(label, srcDir, port) {
  const tag = `f74p${label === 'base' ? 'b' : 'c'}${RUN}`;
  const password = `${randomBytes(18).toString('base64url')}A9!`;
  const result = { label, tag, steps: {}, ui: [], stored: {} };
  const outDir = resolve(REPO, '.lab/review-dist', `f74-parity-${label}`);
  const env = buildBundle(srcDir, outDir);
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  if (Number(one('select count(*) from private.nutrition_food_catalog')) !== 0) throw new Error('el catálogo del laboratorio no está vacío');
  const before = JSON.parse(one(SNAPSHOT_SQL));
  let server = null;
  let U = null;
  try {
    psql(`${catalogSql()}\n${setupSql(tag)}`);
    U = ids(tag);
    const idList = Object.values(U).map((u) => `'${u.user}'`).join(', ');
    psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
      phone_change_token = '', reauthentication_token = '' where id in (${idList});`);
    const appUrl = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
    for (let i = 0; i < 80; i += 1) { try { if ((await fetch(appUrl)).ok) break; } catch { /* arrancando */ } await sleep(300); }
    const coach = await coachClient(U.ce.email, password);
    const ui = (id, description, ok, detail = '') => result.ui.push({ id, description, ok: Boolean(ok), detail: String(detail).slice(0, 400) });

    // ----------------------------------------------------------------------------------------- atleta A
    const ctxA = await context();
    const pageA = await ctxA.newPage();
    pageA.setDefaultTimeout(30000);
    const callsA = capture(pageA);
    await login(pageA, U.aa.email, password, appUrl);

    // S1 · encuesta inicial
    await pageA.goto(`${appUrl}/client/arquitecto`);
    const selection = label === 'candidate';
    let mark = callsA.length;
    if (selection) {
      const form = pageA.getByTestId('survey-form');
      await form.waitFor();
      const legacy = await pageA.getByText('Preferencias de la encuesta anterior').count();
      ui('S1.legacy', 'las preferencias de la encuesta antigua siguen a la vista (solo lectura)', legacy === 1, `${legacy}`);
      const none = [];
      for (const field of ['activityLevel', 'trainingSessions', 'meals']) none.push(await question(form, field).locator('input:checked').count());
      ui('S1.nopre', 'sin preselección: nivel de actividad, sesiones y comidas sin marcar (antes venían 4 comidas y 3 sesiones)', none.every((n) => n === 0), none.join('/'));
      const goal = question(form, 'goal');
      ui('S1.goal', 'objetivo precargado desde el perfil y rotulado «Tu objetivo vigente» (Sigue igual)',
        (await goal.getAttribute('data-q-mode')) === 'KEEP' && (await goal.innerText()).includes('Tu objetivo vigente'), await goal.getAttribute('data-q-value'));
      await form.getByRole('button', { name: 'Revisar respuestas', exact: true }).click();
      const invalid = await form.locator('.genesis-q--invalid').evaluateAll((els) => els.map((el) => el.getAttribute('data-q-field')));
      ui('S1.required', 'sin responder no se puede revisar: alimentos, alergias, actividad, sesiones y comidas marcados; el objetivo vigente no',
        invalid.join(',') === 'foods,allergies,activityLevel,trainingSessions,meals' && await form.getByRole('alert').count() === 1, invalid.join(','));
      const focused = await pageA.evaluate(() => document.activeElement?.closest('[data-q-field]')?.getAttribute('data-q-field') ?? '');
      ui('S1.focus', 'el foco va a la primera pregunta con error', focused === 'foods', focused);
      await setChips(question(form, 'foods'), S1.foods, FOOD_VALUES);
      await setChips(question(form, 'allergies'), S1.allergies, ALLERGY_VALUES);
      ui('S1.unknown', 'una alergia no reconocida se avisa como pendiente de revisión, nunca como «ninguna»',
        await pageA.getByTestId('survey-allergy-review').isVisible());
      await setChips(question(form, 'avoid'), S1.avoid, FOOD_VALUES);
      await clickChoice(question(form, 'activityLevel'), S1.activityLevel);
      await setQuick(question(form, 'trainingSessions'), S1.trainingSessions);
      const note = pageA.getByTestId('survey-activity-note');
      ui('S1.shared', 'Moderada con 3 sesiones: se explica el límite compartido y se guarda lo elegido (sin corregir)',
        (await note.getAttribute('data-note')) === 'SHARED_LIMIT' && (await question(form, 'activityLevel').getAttribute('data-q-value')) === 'MODERATE');
      await setQuick(question(form, 'meals'), S1.meals);
      await setText(question(form, 'schedule'), S1.schedule);
      await form.getByRole('button', { name: 'Revisar respuestas', exact: true }).click();
      const summary = pageA.getByTestId('survey-form-summary');
      await summary.waitFor();
      ui('S1.summary', 'resumen por bloques antes de enviar, con «Editar» por bloque y el foco en su título',
        await summary.locator('[data-q-summary]').count() === 4 && await pageA.evaluate(() => document.activeElement?.tagName === 'H4'),
        await summary.locator('[data-q-summary]').evaluateAll((els) => els.map((el) => el.getAttribute('data-q-summary')).join(',')));
      await summary.locator('[data-q-summary="food"]').getByRole('button').click();
      const back = await pageA.evaluate(() => document.activeElement?.closest('[data-q-block]')?.getAttribute('data-q-block') ?? '');
      ui('S1.edit', '«Editar» vuelve a la pregunta del bloque con lo elegido intacto', back === 'food'
        && (await question(form, 'foods').getAttribute('data-q-value')) === textOf('foods', S1.foods), back);
      await clickChoice(question(form, 'foods'), FOOD_VALUES.Huevo);
      await reviewAndSend(form, pageA, 'Enviar respuestas al entrenador');
    } else {
      const form = pageA.locator('form').filter({ has: pageA.getByRole('button', { name: 'Enviar respuestas al entrenador' }) });
      await form.waitFor();
      await form.getByLabel('Alimentos que disfrutas y puedes conseguir (separados por comas)').fill(textOf('foods', S1.foods));
      await form.getByLabel('Alergias o intolerancias. Escribe “ninguna” si corresponde').fill(textOf('allergies', S1.allergies));
      await form.getByLabel('Alimentos que prefieres evitar').fill(textOf('avoid', S1.avoid));
      await form.getByLabel('Nivel de actividad habitual').selectOption(S1.activityLevel);
      await form.getByLabel('Sesiones de entrenamiento por semana').fill(S1.trainingSessions);
      await form.getByLabel('Comidas al día').selectOption(S1.meals);
      await form.getByLabel('Horarios, presupuesto y tiempo disponible para cocinar').fill(S1.schedule);
      // Corrección antes de enviar: la persona añade «Huevo» a sus alimentos.
      await form.getByLabel('Alimentos que disfrutas y puedes conseguir (separados por comas)').fill(textOf('foods', S1.foodsCorrected));
      await form.getByRole('button', { name: 'Enviar respuestas al entrenador', exact: true }).click();
    }
    result.settled = { S1: await settle(U.aa.athlete, 1) };
    result.steps.S1 = { save: rpcAfter(callsA, mark, 'genesis_nutrition_survey', 'SAVE').map((c) => c.body), fulfill: rpcAfter(callsA, mark, 'genesis_nutrition_proposal', 'FULFILL').map((c) => c.body) };

    // S2 · reevaluación parcial (nutrición): el coach la pide; el atleta responde; el coach aprueba.
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.aa.athlete, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Revisión QA de nutrición' });
    await pageA.goto(`${appUrl}/client`);
    await dismissInvite(pageA);
    await pageA.getByTestId('reevaluation-review-own').click();
    mark = callsA.length;
    const rform = pageA.getByTestId('reevaluation-athlete-form');
    await rform.waitFor();
    if (selection) {
      const modes = await rform.locator('[data-q-field]').evaluateAll((els) => els.map((el) => `${el.getAttribute('data-q-field')}:${el.getAttribute('data-q-mode')}`));
      ui('S2.keep', 'reevaluación: cada respuesta anterior aparece como «Sigue igual» (incluidas comidas y sesiones elegidas)',
        modes.length === 8 && modes.every((m) => m.endsWith(':KEEP')), modes.join(' '));
      ui('S2.scope', 'solo el módulo pedido (nutrición): ninguna pregunta de entrenamiento', await question(rform, 'experience').count() === 0);
      await setQuick(question(rform, 'activityLevel'), S2.activityLevel);
      await setQuick(question(rform, 'trainingSessions'), S2.trainingSessions);
      await setChips(question(rform, 'allergies'), S2.allergies, ALLERGY_VALUES);
      await reviewAndSend(rform, pageA, 'Enviar evaluación al coach');
    } else {
      await rform.getByLabel('Nivel de actividad habitual').selectOption(S2.activityLevel);
      await rform.getByLabel('Sesiones de entrenamiento por semana').fill(S2.trainingSessions);
      await rform.getByLabel('Alergias o intolerancias').fill(textOf('allergies', S2.allergies));
      await pageA.getByTestId('reevaluation-submit').click();
    }
    await rform.waitFor({ state: 'detached' });
    result.steps.S2 = { submit: rpcAfter(callsA, mark, 'genesis_protocol_reevaluation', 'SUBMIT').map((c) => c.body) };
    const reqA = await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.aa.athlete });
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.aa.athlete, p_action: 'APPROVE', p_request: reqA.request.id, p_revision: reqA.request.revision, p_note: 'Aprobada QA' });
    mark = callsA.length;
    await pageA.goto(`${appUrl}/client/arquitecto`);
    result.settled.S2 = await settle(U.aa.athlete, 2);
    result.steps.S2.fulfill = rpcAfter(callsA, mark, 'genesis_nutrition_proposal', 'FULFILL').map((c) => c.body);

    // S3 · cambio de objetivo y actividad heredada
    await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.aa.athlete, p_action: 'REQUEST', p_note: 'Cambio de objetivo QA' });
    await pageA.goto(`${appUrl}/client`);
    const panel = pageA.getByTestId('goal-change-panel');
    await panel.waitFor();
    mark = callsA.length;
    if (selection) {
      const gform = pageA.getByTestId('goal-change-form');
      await gform.waitFor();
      const goalQ = question(gform, 'goal');
      const disabled = await goalQ.locator('input[type="radio"]:disabled').evaluateAll((els) => els.map((el) => el.value).join(','));
      ui('S3.cards', 'cambio de objetivo: cuatro tarjetas, ninguna marcada y solo la vigente («Ganancia muscular») deshabilitada y rotulada',
        await goalQ.locator('input[type="radio"]').count() === 4 && await goalQ.locator('input:checked').count() === 0 && disabled === 'MUSCLE_GAIN'
          && (await goalQ.innerText()).includes('Objetivo vigente: elige uno distinto'), disabled);
      ui('S3.meals', 'comidas sin marcar (antes venían 4) y sexo tomado del perfil', await question(gform, 'meals').locator('input:checked').count() === 0
        && (await question(gform, 'gender').getAttribute('data-q-value')) === 'Masculino');
      await clickChoice(goalQ, S3.goal);
      await setChips(question(gform, 'foods'), S3.foods, FOOD_VALUES);
      const allergies = question(gform, 'allergies');
      await clickChoice(allergies, 'PEANUT');
      await allergies.locator('label.genesis-q__chip--none').click();
      ui('S3.none', '«Ninguna» es explícita y exclusiva: al marcarla se desmarca lo demás y se bloquea «Otra»',
        (await allergies.getAttribute('data-q-value')) === 'Ninguna' && await allergies.locator('input[value="PEANUT"]').isChecked() === false
          && await allergies.locator('.genesis-q__other input').isDisabled());
      await setText(question(gform, 'schedule'), S3.schedule);
      await setQuick(question(gform, 'meals'), S3.meals);
      await reviewAndSend(gform, pageA, 'Enviar evaluación al coach');
      await gform.waitFor({ state: 'detached' });
    } else {
      await panel.getByLabel('Nuevo objetivo propuesto').selectOption(S3.goal);
      await panel.getByLabel('Alimentos que disfrutas y puedes conseguir').fill(textOf('foods', S3.foods));
      await panel.getByLabel('Alergias o intolerancias (o “ninguna”)').fill(textOf('allergies', S3.allergies));
      await panel.getByLabel('Horarios, presupuesto y tiempo para cocinar').fill(S3.schedule);
      await panel.getByLabel('Comidas al día').selectOption(S3.meals);
      await panel.getByRole('button', { name: 'Enviar evaluación al coach', exact: true }).click();
      await panel.getByLabel('Nuevo objetivo propuesto').waitFor({ state: 'detached' });
    }
    result.steps.S3 = { submit: rpcAfter(callsA, mark, 'genesis_goal_change', 'SUBMIT').map((c) => c.body) };
    const gc = await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.aa.athlete });
    await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.aa.athlete, p_action: 'APPROVE', p_request: gc.request.id, p_revision: gc.request.revision, p_note: 'Objetivo aprobado QA' });
    mark = callsA.length;
    await pageA.goto(`${appUrl}/client/arquitecto`);
    result.settled.S3 = await settle(U.aa.athlete, 3);
    await pageA.getByTestId('own-activity-inherited').waitFor({ timeout: 45000 });
    result.steps.S3.fulfill = rpcAfter(callsA, mark, 'genesis_nutrition_proposal', 'FULFILL').map((c) => c.body);
    await pageA.getByTestId('own-activity-inherited').getByRole('button', { name: 'Cambiar', exact: true }).click();
    mark = callsA.length;
    const aform = pageA.getByTestId('activity-form');
    await aform.waitFor();
    if (selection) {
      ui('S3.activity', 'actividad heredada: tarjetas con la respuesta vigente marcada (Sedentaria · 0 sesiones)',
        (await question(aform, 'activityLevel').getAttribute('data-q-value')) === 'SEDENTARY' && (await question(aform, 'trainingSessions').getAttribute('data-q-value')) === '0');
      await clickChoice(question(aform, 'activityLevel'), S3b.activityLevel);
      await setQuick(question(aform, 'trainingSessions'), S3b.trainingSessions);
      await reviewAndSend(aform, pageA, 'Guardar mi actividad');
    } else {
      await aform.getByLabel('Nivel de actividad habitual').selectOption(S3b.activityLevel);
      await aform.getByLabel('Sesiones de entrenamiento por semana').fill(S3b.trainingSessions);
      await aform.getByRole('button', { name: 'Guardar mi actividad', exact: true }).click();
    }
    await pageA.getByTestId('activity-form').waitFor({ state: 'detached', timeout: 45000 });
    result.settled.S3b = await settle(U.aa.athlete, 4);
    result.steps.S3.activity = rpcAfter(callsA, mark, 'genesis_nutrition_survey', 'UPDATE_ACTIVITY').map((c) => c.body);
    result.steps.S3.activityFulfill = rpcAfter(callsA, mark, 'genesis_nutrition_proposal', 'FULFILL').map((c) => c.body);
    await ctxA.close();

    // ----------------------------------------------------------------------------------------- atleta B
    const ctxB = await context();
    const pageB = await ctxB.newPage();
    pageB.setDefaultTimeout(30000);
    const callsB = capture(pageB);
    await login(pageB, U.ab.email, password, appUrl);
    mark = callsB.length;
    await pageB.goto(`${appUrl}/client/arquitecto`);
    result.settled.S4a = await settle(U.ab.athlete, 1);
    const mform = pageB.getByTestId('missing-form');
    await mform.waitFor({ timeout: 45000 });
    const fields = await mform.getAttribute('data-fields');
    if (selection) {
      const shown = await mform.locator('[data-q-field]').evaluateAll((els) => els.map((el) => el.getAttribute('data-q-field')).join(','));
      ui('S4.only', '«Completar datos» pide solo lo que falta (actividad y sesiones), sin repetir la encuesta', fields === 'activityLevel,trainingSessions' && shown === fields, `${fields} · ${shown}`);
      await clickChoice(question(mform, 'activityLevel'), S4.activityLevel);
      await setQuick(question(mform, 'trainingSessions'), S4.trainingSessions);
      await reviewAndSend(mform, pageB, 'Guardar los datos que faltan');
    } else {
      await pageB.getByTestId('missing-activityLevel').selectOption(S4.activityLevel);
      await pageB.getByTestId('missing-trainingSessions').fill(S4.trainingSessions);
      await mform.getByRole('button', { name: 'Guardar los datos que faltan', exact: true }).click();
    }
    await pageB.getByTestId('missing-form').waitFor({ state: 'detached', timeout: 45000 });
    result.settled.S4 = await settle(U.ab.athlete, 2);
    result.steps.S4 = { fields, complete: rpcAfter(callsB, mark, 'genesis_nutrition_survey', 'COMPLETE_MISSING').map((c) => c.body),
      fulfill: rpcAfter(callsB, mark, 'genesis_nutrition_proposal', 'FULFILL').map((c) => c.body) };

    // S5 · reevaluación parcial (entrenamiento)
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ab.athlete, p_action: 'REQUEST', p_scopes: ['TRAINING'], p_note: 'Revisión QA de entrenamiento' });
    await pageB.goto(`${appUrl}/client`);
    await dismissInvite(pageB);
    await pageB.getByTestId('reevaluation-review-own').click();
    mark = callsB.length;
    const tform = pageB.getByTestId('reevaluation-athlete-form');
    await tform.waitFor();
    if (selection) {
      ui('S5.scope', 'solo el módulo pedido (entrenamiento): ninguna pregunta de nutrición',
        await question(tform, 'foods').count() === 0 && await question(tform, 'experience').count() === 1);
      await clickChoice(question(tform, 'experience'), S5.experience);
      await setQuick(question(tform, 'daysPerWeek'), S5.daysPerWeek);
      await setQuick(question(tform, 'sessionMinutes'), S5.sessionMinutes);
      await setText(question(tform, 'equipment'), S5.equipment);
      await reviewAndSend(tform, pageB, 'Enviar evaluación al coach');
    } else {
      await tform.getByLabel('Experiencia de entrenamiento').selectOption(S5.experience);
      await tform.getByLabel('Días disponibles por semana').fill(S5.daysPerWeek);
      await tform.getByLabel('Minutos disponibles por sesión').fill(S5.sessionMinutes);
      await tform.getByLabel('Equipamiento disponible').fill(S5.equipment);
      await pageB.getByTestId('reevaluation-submit').click();
    }
    await tform.waitFor({ state: 'detached' });
    result.steps.S5 = { submit: rpcAfter(callsB, mark, 'genesis_protocol_reevaluation', 'SUBMIT').map((c) => c.body) };
    const reqB = await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ab.athlete });
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ab.athlete, p_action: 'APPROVE', p_request: reqB.request.id, p_revision: reqB.request.revision, p_note: 'Aprobada QA' });
    await ctxB.close();

    // ----------------------------------------------------------------------------------------- atleta C (auxiliar compartido)
    // S6 · mismos pasos y MISMO código en la base y en la candidata: el auxiliar decide si responde con desplegables y campos
    // (base) o con tarjetas, opciones rápidas, «Otro» y resumen (candidata). Así se valida antes de usarlo en revisión.
    const ctxC = await context();
    const pageC = await ctxC.newPage();
    pageC.setDefaultTimeout(30000);
    const callsC = capture(pageC);
    await login(pageC, U.ac.email, password, appUrl);
    await pageC.goto(`${appUrl}/client/arquitecto`);
    mark = callsC.length;
    const GOAL_Q = '¿Qué objetivo quieres acordar con tu entrenador?';
    await qui.waitForQuestion(pageC, 'goal', GOAL_Q, { timeout: 45000 });
    const s6 = { goalBefore: await qui.readAnswer(pageC, 'goal', GOAL_Q) };
    await qui.answer(pageC, 'goal', GOAL_Q, 'Ganar músculo');
    await qui.answer(pageC, 'foods', 'Alimentos que disfrutas y puedes conseguir (separados por comas)', 'pollo, arroz, avena, frutas');
    await qui.answer(pageC, 'allergies', 'Alergias o intolerancias. Escribe “ninguna” si corresponde', 'Ninguna');
    await qui.answer(pageC, 'activityLevel', 'Nivel de actividad habitual', 'MODERATE');
    await qui.answer(pageC, 'trainingSessions', 'Sesiones de entrenamiento por semana', '4');
    await qui.answer(pageC, 'meals', 'Comidas al día', '4');
    await qui.send(pageC, { name: 'Enviar respuestas al entrenador' });
    result.settled.S6 = await settle(U.ac.athlete, 1);
    result.steps.S6 = { save: rpcAfter(callsC, mark, 'genesis_nutrition_survey', 'SAVE').map((c) => c.body) };
    // Reevaluación: el atleta empieza a responder y el coach reemplaza la solicitud en otra sesión (añade entrenamiento).
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete, p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Revisión QA (C)' });
    await pageC.goto(`${appUrl}/client`);
    await dismissInvite(pageC);
    await pageC.getByTestId('reevaluation-review-own').click();
    await pageC.getByTestId('reevaluation-athlete-form').waitFor();
    s6.foodsPrefilled = await qui.readAnswer(pageC, 'foods', 'Alimentos que disfrutas y puedes conseguir');
    await qui.answer(pageC, 'activityLevel', 'Nivel de actividad habitual', 'HIGH');
    await qui.answer(pageC, 'trainingSessions', 'Sesiones de entrenamiento por semana', '5');
    const openC = await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete });
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete, p_action: 'REPLACE', p_request: openC.request.id, p_revision: openC.request.revision, p_scopes: ['NUTRITION', 'TRAINING'], p_note: 'Revisión QA (C) con entrenamiento' });
    mark = callsC.length;
    await qui.send(pageC, { testId: 'reevaluation-submit' });
    await pageC.getByText('La solicitud cambió en otra sesión', { exact: false }).waitFor();
    await qui.waitForQuestion(pageC, 'experience', 'Experiencia de entrenamiento');
    s6.kept = `${await qui.readAnswer(pageC, 'activityLevel', 'Nivel de actividad habitual')}/${await qui.readAnswer(pageC, 'trainingSessions', 'Sesiones de entrenamiento por semana')}`;
    await qui.answer(pageC, 'experience', 'Experiencia de entrenamiento', 'BEGINNER');
    await qui.answer(pageC, 'daysPerWeek', 'Días disponibles por semana', '3');
    await qui.answer(pageC, 'sessionMinutes', 'Minutos disponibles por sesión', '40');
    await qui.answer(pageC, 'equipment', 'Equipamiento disponible', 'Bandas y peso corporal');
    await qui.send(pageC, { testId: 'reevaluation-submit' });
    await pageC.getByText('Evaluación enviada.', { exact: false }).waitFor();
    result.steps.S6.submits = rpcAfter(callsC, mark, 'genesis_protocol_reevaluation', 'SUBMIT').map((c) => c.body);
    const reqC = await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete });
    await coachRpc(coach, 'genesis_protocol_reevaluation', { p_athlete: U.ac.athlete, p_action: 'APPROVE', p_request: reqC.request.id, p_revision: reqC.request.revision, p_note: 'Aprobada QA (C)' });
    await pageC.goto(`${appUrl}/client/arquitecto`);
    result.settled.S6b = await settle(U.ac.athlete, 2);
    // Cambio de objetivo: tarjetas (candidata) o desplegable (base) con el vigente deshabilitado; datos físicos y preferencias.
    await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.ac.athlete, p_action: 'REQUEST', p_note: 'Cambio de objetivo QA (C)' });
    await pageC.goto(`${appUrl}/client`);
    const panelC = pageC.getByTestId('goal-change-panel');
    await panelC.waitFor();
    mark = callsC.length;
    const goalControl = await qui.choiceControl(panelC, 'goal', 'Nuevo objetivo propuesto');
    s6.goalOptions = (await qui.choiceOptions(goalControl)).filter((option) => option.value).map((option) => `${option.value}:${option.label}:${option.disabled}`).join(' | ');
    await qui.choose(goalControl, 'FAT_LOSS');
    s6.goalChosen = `${await qui.choiceValue(goalControl)}:${await qui.chosenLabel(goalControl)}`;
    await qui.answer(panelC, 'weight', 'Peso actual (kg)', '75');
    await qui.answer(panelC, 'foods', 'Alimentos que disfrutas y puedes conseguir', 'Pollo, arroz, aguacate');
    await qui.answer(panelC, 'allergies', 'Alergias o intolerancias (o “ninguna”)', 'Ninguna');
    await qui.answer(panelC, 'injuries', 'Lesiones o limitaciones actuales', 'Ninguna');
    await qui.answer(panelC, 'meals', 'Comidas al día', '4');
    await qui.send(panelC, { name: 'Enviar evaluación al coach' });
    await pageC.getByText('Evaluación enviada. Tu objetivo actual se conserva hasta la aprobación del coach.', { exact: true }).waitFor();
    result.steps.S6.goal = rpcAfter(callsC, mark, 'genesis_goal_change', 'SUBMIT').map((c) => c.body);
    const gcC = await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.ac.athlete });
    await coachRpc(coach, 'genesis_goal_change', { p_athlete: U.ac.athlete, p_action: 'APPROVE', p_request: gcC.request.id, p_revision: gcC.request.revision, p_note: 'Objetivo aprobado QA (C)' });
    await pageC.goto(`${appUrl}/client/arquitecto`);
    result.settled.S6c = await settle(U.ac.athlete, 3);
    result.steps.S6.ui = s6;
    await ctxC.close();

    result.stored = { A: stored(U.aa.athlete), B: stored(U.ab.athlete), C: stored(U.ac.athlete) };
    result.ids = U;
  } finally {
    server?.kill();
    const r = lab.psqlLocal(`begin;
delete from public.audit_logs where user_id in (select id from auth.users where email like 'f0-${tag}-%');
delete from public.system_notifications where recipient_id in (select id from auth.users where email like 'f0-${tag}-%');
delete from public.user_preferences where user_id in (select id from auth.users where email like 'f0-${tag}-%');
delete from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${tag}-%');
delete from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${tag}-%');
delete from public.users_master where id in (select id from auth.users where email like 'f0-${tag}-%');
delete from auth.users where email like 'f0-${tag}-%';
delete from private.nutrition_food_catalog;
commit;`, { single: false, tuples: true });
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
    result.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs, stderr: r.status === 0 ? '' : String(r.stderr).slice(0, 300) };
  }
  return result;
}

// ------------------------------------------------------------------------------------------------ comparación
function compare(base, cand) {
  const same = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
  const show = (a, b) => (same(a, b) ? '' : `base ${JSON.stringify(normalize(a)).slice(0, 380)} ≠ candidata ${JSON.stringify(normalize(b)).slice(0, 380)}`);
  const pairs = [
    ['P.S1.save', 'S1 encuesta inicial: p_answers del envío idéntico (sin datos previos, heredadas, alergia conocida y no reconocida, corrección)', base.steps.S1.save, cand.steps.S1.save],
    ['P.S1.prop', 'S1 propuesta de El Arquitecto: carga FULFILL idéntica', base.steps.S1.fulfill, cand.steps.S1.fulfill],
    ['P.S2.submit', 'S2 reevaluación parcial (nutrición, cero sesiones): p_answers del envío idéntico', base.steps.S2.submit, cand.steps.S2.submit],
    ['P.S2.prop', 'S2 propuesta de la revisión aprobada: FULFILL idéntica', base.steps.S2.fulfill, cand.steps.S2.fulfill],
    ['P.S3.submit', 'S3 cambio de objetivo: p_answers del envío idéntico («Ninguna» explícita, 3 comidas)', base.steps.S3.submit, cand.steps.S3.submit],
    ['P.S3.prop', 'S3 propuesta de la revisión del nuevo objetivo (actividad heredada): FULFILL idéntica', base.steps.S3.fulfill, cand.steps.S3.fulfill],
    ['P.S3.act', 'S3 UPDATE_ACTIVITY: p_answers idéntico', base.steps.S3.activity, cand.steps.S3.activity],
    ['P.S3.actprop', 'S3 propuesta tras cambiar la actividad: FULFILL idéntica', base.steps.S3.activityFulfill, cand.steps.S3.activityFulfill],
    ['P.settled', 'mismo estado final de cada propuesta tras cada paso (revisión:estado)', base.settled, cand.settled],
    ['P.S4.fields', 'S4 el servidor pide los mismos datos que faltan', base.steps.S4.fields, cand.steps.S4.fields],
    ['P.S4.complete', 'S4 COMPLETE_MISSING: p_answers idéntico (solo lo que faltaba)', base.steps.S4.complete, cand.steps.S4.complete],
    ['P.S4.prop', 'S4 propuesta tras completar: FULFILL idéntica', base.steps.S4.fulfill, cand.steps.S4.fulfill],
    ['P.S5.submit', 'S5 reevaluación parcial (entrenamiento): p_answers del envío idéntico', base.steps.S5.submit, cand.steps.S5.submit],
    ['P.A.answers', 'atleta A: todas las revisiones guardadas idénticas (historial completo, nada sobrescrito)', base.stored.A.answers, cand.stored.A.answers],
    ['P.A.props', 'atleta A: propuestas guardadas idénticas (estado, motivo, borrador y aclaraciones)', base.stored.A.proposals, cand.stored.A.proposals],
    ['P.A.reqs', 'atleta A: reevaluaciones y cambios de objetivo guardados idénticos', [base.stored.A.reassessments, base.stored.A.goalChanges, base.stored.A.profile], [cand.stored.A.reassessments, cand.stored.A.goalChanges, cand.stored.A.profile]],
    ['P.B.answers', 'atleta B: revisiones guardadas idénticas', base.stored.B.answers, cand.stored.B.answers],
    ['P.B.props', 'atleta B: propuestas guardadas idénticas', base.stored.B.proposals, cand.stored.B.proposals],
    ['P.B.reqs', 'atleta B: reevaluación de entrenamiento (respuestas y base de rutina) idéntica', base.stored.B.reassessments, cand.stored.B.reassessments],
    ['P.S6.ui', 'S6 auxiliar compartido: lo que lee y elige es igual (objetivo precargado, alimentos precargados, lo escrito tras el reemplazo, opciones del objetivo con el vigente deshabilitado y la elegida)', base.steps.S6.ui, cand.steps.S6.ui],
    ['P.S6.save', 'S6 encuesta con el auxiliar: p_answers del envío idéntico', base.steps.S6.save, cand.steps.S6.save],
    ['P.S6.submits', 'S6 reevaluación reemplazada en otra sesión: el envío rechazado y el definitivo, idénticos', base.steps.S6.submits, cand.steps.S6.submits],
    ['P.S6.goal', 'S6 cambio de objetivo con el auxiliar: p_answers del envío idéntico', base.steps.S6.goal, cand.steps.S6.goal],
    ['P.C.answers', 'atleta C: revisiones guardadas idénticas', base.stored.C.answers, cand.stored.C.answers],
    ['P.C.props', 'atleta C: propuestas guardadas idénticas', base.stored.C.proposals, cand.stored.C.proposals],
    ['P.C.reqs', 'atleta C: reevaluaciones (cancelada y aprobada), cambio de objetivo y perfil idénticos', [base.stored.C.reassessments, base.stored.C.goalChanges, base.stored.C.profile], [cand.stored.C.reassessments, cand.stored.C.goalChanges, cand.stored.C.profile]],
  ];
  for (const [id, description, a, b] of pairs) {
    const present = Array.isArray(a) ? a.length > 0 && Array.isArray(b) && b.length > 0 : a !== undefined && b !== undefined;
    check(id, description, present && same(a, b), present ? show(a, b) : 'sin datos capturados');
  }
  const revisions = (s) => s.answers.map((x) => x.revision).join(',');
  check('P.hist', 'historial: cada flujo añade una revisión nueva (A: 1→4, B: 1→2, C: 1→3) y ninguna anterior cambia',
    revisions(cand.stored.A) === '1,2,3,4' && revisions(cand.stored.B) === '1,2' && revisions(cand.stored.C) === '1,2,3',
    `A ${revisions(cand.stored.A)} · B ${revisions(cand.stored.B)} · C ${revisions(cand.stored.C)}`);
  const kept = (r) => r.steps.S6.ui.kept;
  check('S6.kept', 'reemplazo en otra sesión: en ambas interfaces se vuelve al formulario sin perder lo escrito (HIGH/5)', kept(base) === 'HIGH/5' && kept(cand) === 'HIGH/5', `${kept(base)} · ${kept(cand)}`);
}

// ------------------------------------------------------------------------------------------------ ejecución
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, base: BASE, run: RUN };
let exit = 1;
try {
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  console.log(`F7.4.B · paridad del cuestionario en ${lab.F0_LAB.id} · base ${BASE} frente a ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  const results = {};
  if (ONLY !== 'candidate') results.base = await runLabel('base', extractBase(), 5318);
  if (ONLY !== 'base') results.candidate = await runLabel('candidate', REPO, 5319);
  for (const [label, r] of Object.entries(results)) {
    for (const u of r.ui) check(`C.${u.id}`, u.description, u.ok, u.detail);
    check(`CLEAN.${label}`, `limpieza (${label}): base del laboratorio idéntica a la instantánea inicial (todas las tablas, auth y storage; catálogo vacío otra vez)`,
      r.cleanup.ok, r.cleanup.changedTables.join(', ') || r.cleanup.stderr);
  }
  if (results.base && results.candidate) compare(results.base, results.candidate);
  check('PROD', 'ninguna petición a producción ni a revisión', forbidden === 0, `${forbidden}`);
  report.results = Object.fromEntries(Object.entries(results).map(([label, r]) => [label, { ...r, ids: undefined }]));
  exit = 0;
} catch (error) {
  const lines = String(error?.stack ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución de la paridad', false, lines.slice(0, 4).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f74-parity-${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.4.B · paridad: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

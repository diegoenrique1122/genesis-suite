// F7.5 · ¿Qué recibe el coach tras el alta NUEVA de un atleta reiniciado? Casos reales en revisión (nunca producción):
//   node tools/review/with-review-keys.mjs tools/review/f75-coach-receives-browser.mjs \
//     --backups <dir de respaldo de athlete-reset>[,<dir>…]
// Atletas QA ya reiniciados con tools/admin/athlete-reset.mjs; cada uno vuelve con SU coach anterior (el del respaldo). Como
// los coaches QA no tienen códigos genéricos, el coach crea una invitación nominal con su RPC real (acción del coach).
// Por caso: invitación → alta por la interfaz (cuestionario F7.4, sin fotos) → activación del programa por el coach (RPC real)
// → encuesta de El Arquitecto por la interfaz → preparación de la propuesta (la hace el navegador del atleta al enviar) →
// lo que ve el coach en su ficha (Nutrición y Entreno) y lo que ve el atleta en Trainer Pro. Sin aprobar nada: la revisión y
// la aprobación son del coach. Comprueba también repeticiones (alta y activación), recarga y que no se recicla nada del
// respaldo (respuestas, calorías, rutinas, historial).
// Sesiones: enlace mágico de administración por cuenta (las contraseñas no se conocen y NO se cambian); se cierran al final.
// No borra nada: la limpieza (nuevo reinicio, invitaciones y avisos de esta corrida) es un paso aparte.
// Salida: .lab/f75/review/coach-<corrida>/ (capturas, informe y ids creados; fuera de Git). Sin correos, UUID ni tokens.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { answer, choose, send } from './questionnaire-ui.mjs';
import { REFS, assertLinked, cliQuery } from '../release/release-common.mjs';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const EDGE = `${API}/functions/v1/genesis-athlete-boundary`;
const PORT = 5302;
const APP = `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const RUN = randomBytes(3).toString('hex');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan las claves de revisión (usa with-review-keys.mjs)');
const OUT = resolve(REPO, '.lab/f75/review', `coach-${RUN}`);
mkdirSync(OUT, { recursive: true });
const STARTED = new Date().toISOString();
assertLinked(REFS.review);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * Tablas de `private` (no expuestas por la API): lectura por el CLI enlazado y verificado a revisión. Un fallo LANZA (nunca
 * termina el proceso), así el `finally` cierra siempre las sesiones abiertas.
 */
function privateRows(table, columns, aid) {
  if (!UUID_RE.test(aid) || !/^[a-z_]+$/.test(table)) throw new Error('consulta no válida');
  const r = cliQuery(`select coalesce(json_agg(to_jsonb(x)), '[]'::json)::text as rows from private.${table} x where x.athlete_id = '${aid}'`);
  const a = r.stdout.indexOf('{'); const b = r.stdout.lastIndexOf('}');
  if (r.status !== 0 || a < 0) throw new Error(`lectura de private.${table} fallida: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  const keep = columns.split(',').map((c) => c.trim());
  return JSON.parse(JSON.parse(r.stdout.slice(a, b + 1)).rows[0].rows).map((row) => Object.fromEntries(keep.map((k) => [k, row[k] ?? null])));
}

const SURVEY = {
  goal: 'Bajar grasa conservando fuerza (QA F75)',
  foods: 'Pollo, arroz, avena, lentejas, plátano, yogur',
  allergies: 'Ninguna',
  avoid: 'Marisco',
  activityLevel: 'MODERATE',
  trainingSessions: '4',
  meals: '3',
  schedule: 'Desayuno 07:30, comida 14:00 y cena 20:30; presupuesto medio; 30 minutos para cocinar',
};
// Alergia que el analizador no reconoce: la propuesta debe quedar en revisión (sin cifras) hasta que el coach la aclare.
const SURVEY_ALLERGY = { ...SURVEY, allergies: 'Kiwano' };
const LABELS = {
  goal: '¿Qué objetivo quieres acordar con tu entrenador?', foods: 'Alimentos que disfrutas y puedes conseguir', allergies: 'Alergias o intolerancias',
  avoid: 'Alimentos que prefieres evitar', activityLevel: 'Nivel de actividad habitual', trainingSessions: 'Sesiones de entrenamiento por semana',
  meals: 'Comidas al día', schedule: 'Horarios, presupuesto y tiempo disponible para cocinar',
};
const CASES = [
  { id: 'C1', label: 'qa-recorrido-atleta-5d72dc-ee36', title: 'Ambos (Élite, coach Élite)', name: 'QA F75 Ambos', goal: 'MUSCLE_GAIN', invite: 'ELITE', tier: 'ELITE', focus: 'BOTH', survey: SURVEY, trainer: true },
  { id: 'C2', label: 'qa-nutrition-athlete-70ebe240', title: 'Nutrición (Ignición, coach Élite)', name: 'QA F75 Nutricion', goal: 'FAT_LOSS', invite: 'IGNICION', tier: 'IGNICION', focus: 'NUTRITION', survey: SURVEY, trainer: false },
  { id: 'C3', label: 'qa-controles-atleta-ignicion-2849069c54', title: 'Entrenamiento (Ignición, coach Ignición)', name: 'QA F75 Entreno', goal: 'MUSCLE_GAIN', invite: 'IGNICION', tier: 'IGNICION', focus: 'TRAINING', survey: null, trainer: true },
  { id: 'C4', label: 'qa-controles-atleta-elite-2849069c54', title: 'Ambos con alergia no reconocida (Élite, coach Élite)', name: 'QA F75 Alergia', goal: 'FAT_LOSS', invite: 'ELITE', tier: 'ELITE', focus: 'BOTH', survey: SURVEY_ALLERGY, trainer: true },
  { id: 'C5', label: 'qa-womens-ignicion-61f7a2935b', title: 'Nutrición con coach Ignición (solo lectura)', name: 'QA F75 Coach Ignicion', goal: 'FAT_LOSS', invite: 'IGNICION', tier: 'IGNICION', focus: 'NUTRITION', survey: SURVEY, trainer: false },
];

const SECRETS = [publicKey, adminKey];
function redact(value) {
  let text = String(value);
  for (const s of SECRETS) if (s) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>').replace(/INV-[0-9A-F]{32}/g, '<código-nominal>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message ?? r.error.code}`); return r.data; };
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};

const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const head = git('rev-parse', 'HEAD');
const srcDirty = git('status', '--porcelain', '--', 'src').length > 0;

function childEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GENESIS_') || k.startsWith('VITE_')) delete env[k];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  return env;
}
function build() {
  const outDir = resolve(REPO, '.lab/review-dist', `f75-coach-${RUN}`);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env: childEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`compilación falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  return { outDir, hasReview: js.includes(REF), hasForbidden: js.includes(FORBIDDEN_REF) };
}
async function preview(outDir) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env: childEnv(), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(APP)).ok) return child; } catch { /* arrancando */ }
    await sleep(300);
  }
  child.kill();
  throw new Error('vite preview no respondió');
}

const sink = { blocked: new Set(), forbidden: 0, errors: [] };
const admin = createClient(API, adminKey, OPTS);
const opened = [];

/** Sesión nueva por enlace mágico de administración (la contraseña no se toca). */
async function magicSession(userId) {
  const user = checked(await admin.auth.admin.getUserById(userId), 'cuenta').user;
  SECRETS.push(user.email);
  const link = checked(await admin.auth.admin.generateLink({ type: 'magiclink', email: user.email }), 'enlace mágico');
  const client = createClient(API, publicKey, OPTS);
  const { session } = checked(await client.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token }), 'verificación');
  SECRETS.push(session.access_token, session.refresh_token);
  opened.push(client);
  return { client, session, email: user.email, token: session.access_token };
}

/** Contexto de navegador con la sesión entregada en el fragmento de la URL de destino (como un enlace del correo). */
async function browserFor(browser, who, path) {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 1000 } });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^https?:$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.hostname === `${REF}.supabase.co`) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => sink.errors.push(redact(e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  const s = who.session;
  const fragment = new URLSearchParams({ access_token: s.access_token, expires_at: String(s.expires_at), expires_in: String(s.expires_in), refresh_token: s.refresh_token, token_type: 'bearer', type: 'magiclink' });
  await page.goto(`${APP}${path}#${fragment}`);
  return { context, page };
}
async function settle(page) {
  let last = null; let stable = 0;
  for (let i = 0; i < 80 && stable < 4; i += 1) {
    await sleep(250);
    const now = new URL(page.url()).pathname;
    stable = now === last ? stable + 1 : 0;
    last = now;
  }
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  return new URL(page.url()).pathname;
}
const visible = (page, text) => page.getByText(text, { exact: false }).first().isVisible({ timeout: 2000 }).catch(() => false);
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });

async function edge(who, body) {
  const response = await fetch(EDGE, { method: 'POST', headers: { apikey: publicKey, Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json = {}; try { json = await response.json(); } catch { /* sin cuerpo */ }
  return { status: response.status, body: json };
}

// ---------- Respaldos: atleta (uid) → coach anterior y filas anteriores (para comprobar que nada se recicla) ----------
const previous = new Map();
for (const dir of (arg('--backups') ?? '').split(',').filter(Boolean)) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  if (manifest.ref !== REF) throw new Error('respaldo de otro proyecto');
  const rows = (t) => JSON.parse(readFileSync(join(dir, 'rows', `${t}.json`), 'utf8'));
  const profiles = rows('public.athletes_profile');
  const programs = rows('public.athlete_programs');
  manifest.scope.uids.forEach((uid, i) => {
    const profile = profiles.find((p) => p.user_id === uid);
    previous.set(manifest.scope.labels[i], { uid, aid: profile.id, coachId: manifest.previous[uid]?.coach_id ?? null, profile, programIds: programs.filter((p) => p.athlete_id === profile.id).map((p) => p.id) });
  });
}
for (const c of CASES) if (!previous.has(c.label)) throw new Error(`falta el respaldo de ${c.label}`);

const created = { invitations: [], programs: [], athletes: [], coaches: [] };
const summary = [];
let browser; let server; let fatal = null;
try {
  const bundle = build();
  ok('K0', `paquete de esta copia (${head.slice(0, 7)}${srcDirty ? ' + cambios en src' : ''}): apunta a revisión y no a producción`, 'true/false', `${bundle.hasReview}/${bundle.hasForbidden}`);
  server = await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  for (const c of CASES) {
    const prev = previous.get(c.label);
    const coachRow = checked(await admin.from('coaches_profile').select('id,user_id,b2b_plan').eq('id', prev.coachId).single(), 'coach anterior');
    const before = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id').eq('id', prev.aid).single(), 'perfil');
    ok(`${c.id}.0`, `${c.title}: atleta reiniciado y pendiente; su coach anterior (${coachRow.b2b_plan}) sigue activo`, 'false/null', `${before.is_onboarded}/${before.coach_id}`);
    created.athletes.push(prev.uid); created.coaches.push(coachRow.user_id);
    const coach = await magicSession(coachRow.user_id);
    const athlete = await magicSession(prev.uid);
    const info = { case: c.id, title: c.title, athlete: c.label, coachPlan: coachRow.b2b_plan, invite: c.invite, tier: c.tier, focus: c.focus };

    // 1) Acción del coach: invitación nominal con su RPC real.
    const invitation = checked(await coach.client.rpc('genesis_coach_create_athlete_invitation', { p_email: athlete.email, p_package_tier: c.invite }), 'invitación');
    SECRETS.push(invitation.code);
    created.invitations.push(invitation.id);
    ok(`${c.id}.1`, 'el coach crea una invitación nominal (PENDING) para el correo del atleta', `PENDING/${c.invite}`, `${invitation.status}/${invitation.package_tier}`);

    // 2) Alta por la interfaz del atleta: código del coach, datos nuevos, sin fotos, términos.
    const ath = await browserFor(browser, athlete, '/client');
    const landed = await settle(ath.page);
    ok(`${c.id}.2a`, 'el atleta entra y llega al cuestionario inicial', '/client/onboarding', landed);
    const page = ath.page;
    await page.getByPlaceholder('Ej: PRO-123456').fill(invitation.code);
    await page.getByPlaceholder('Nombre y Apellido').fill(c.name);
    await page.getByPlaceholder('25', { exact: true }).fill('31');
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByPlaceholder('70.5', { exact: true }).waitFor({ timeout: 30000 });
    await page.getByPlaceholder('70.5', { exact: true }).fill('78');
    await page.getByPlaceholder('175', { exact: true }).fill('178');
    await choose(page.getByTestId('onboarding-goal'), c.goal);
    await page.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await page.getByTestId('defer-onboarding-photos').waitFor({ timeout: 30000 });
    await page.getByTestId('defer-onboarding-photos').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: 15000 });
    await dialog.getByRole('button', { name: 'Continuar sin fotos', exact: true }).click();
    await page.locator('label:has(input[type=checkbox])').click();
    await shot(page, `${c.id}-1-alta-resumen`);
    const completeResponse = page.waitForResponse((r) => r.url().startsWith(EDGE) && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'COMPLETE_ONBOARDING', { timeout: 60000 });
    await page.getByRole('button', { name: 'Firmar y Acceder', exact: true }).click();
    const completed = await completeResponse;
    let completedBody = {}; try { completedBody = await completed.json(); } catch { /* sin cuerpo */ }
    await page.waitForURL(/\/client$/, { timeout: 60000 });
    const portalPath = await settle(page);
    await shot(page, `${c.id}-2-portal-sala-de-espera`);
    const after = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id,b2c_plan,full_name,goal,weight,height,routine_status,training_plan,selected_app_single').eq('id', prev.aid).single(), 'perfil');
    const inv = checked(await admin.from('coach_athlete_invitations').select('status').eq('id', invitation.id).single(), 'invitación');
    ok(`${c.id}.2b`, 'alta completada por la interfaz (200) → portal; mismo coach que antes del reinicio; plan de la invitación; invitación ACCEPTED',
      `200/true/${portalPath === '/client'}/true/${c.invite}/ACCEPTED`, `${completed.status()}/${completedBody.ok}/${portalPath === '/client'}/${after.coach_id === prev.coachId}/${after.b2c_plan}/${inv.status}`);
    info.onboarding = { status: completed.status(), plan: after.b2c_plan, sameCoach: after.coach_id === prev.coachId };

    // Nada reciclado del respaldo: nombre, objetivo y medidas nuevas; sin rutina; sin programas, sesiones ni historial anteriores.
    const old = prev.profile;
    const sessions = checked(await admin.from('athlete_training_sessions').select('id').eq('athlete_id', prev.aid), 'sesiones');
    const facts = privateRows('training_exercise_facts', 'athlete_id', prev.aid);
    ok(`${c.id}.2c`, 'sin reciclar: nombre y medidas nuevos, rutina NEW sin plan de entrenamiento, 0 sesiones, sin programas anteriores',
      `${c.name}/78/178/NEW/null/0/0`, `${after.full_name}/${Number(after.weight)}/${Number(after.height)}/${after.routine_status}/${after.training_plan === null ? 'null' : 'plan'}/${sessions.length}/${(await admin.from('athlete_programs').select('id').eq('athlete_id', prev.aid)).data.filter((p) => prev.programIds.includes(p.id)).length}`);
    info.recycled = { previousName: old.full_name === after.full_name, previousRoutine: old.routine_status, previousPrograms: prev.programIds.length, sessionsNow: sessions.length, factsNow: facts?.length ?? null };

    // Repetición del alta con el mismo código: rechazada, sin cambios.
    const repeat = await edge(athlete, { action: 'COMPLETE_ONBOARDING', code: invitation.code, fullName: `${c.name} bis`, age: 40, weight: 90, height: 170, gender: 'Masculino', goal: 'Ganancia Muscular', injuries: 'Ninguna', frontPath: null, sidePath: null, backPath: null, legalAccepted: true, photosDeferred: true });
    const afterRepeat = checked(await admin.from('athletes_profile').select('full_name,weight').eq('id', prev.aid).single(), 'perfil');
    ok(`${c.id}.2d`, 'repetir el alta (mismo código) se rechaza y no cambia nada', `false/${c.name}/78`, `${repeat.status === 200}/${afterRepeat.full_name}/${Number(afterRepeat.weight)}`);
    info.repeatOnboarding = { status: repeat.status, code: repeat.body?.code ?? repeat.body?.error ?? null };

    // 3) Acción del coach: activar el programa (RPC real). Una segunda activación se rechaza.
    const activation = checked(await coach.client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: prev.aid, p_package_tier: c.tier, p_service_focus: c.focus, p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString() }), 'activación');
    created.programs.push(activation.program_id);
    const again = await coach.client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: prev.aid, p_package_tier: c.tier, p_service_focus: c.focus, p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: new Date().toISOString() });
    const programs = checked(await admin.from('athlete_programs').select('id,status,package_tier,service_focus').eq('athlete_id', prev.aid), 'programas');
    ok(`${c.id}.3`, 'el coach activa el programa; una segunda activación se rechaza (un solo programa)', `true/${c.tier}/${c.focus}/true/1`,
      `${activation.ok}/${activation.package_tier}/${activation.service_focus}/${/OPEN_PROGRAM_EXISTS/.test(again.error?.message ?? '')}/${programs.length}`);
    info.program = { status: activation.status, tier: activation.package_tier, focus: activation.service_focus, secondActivation: again.error ? 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS' : 'ACEPTADA' };

    // 4) Encuesta de El Arquitecto (nutrición) y propuesta.
    if (c.survey) {
      await page.goto(`${APP}/client/arquitecto`);
      await page.getByRole('heading', { name: 'Encuesta nutricional', exact: true }).waitFor({ timeout: 60000 });
      for (const [field, value] of Object.entries(c.survey)) await answer(page, field, LABELS[field], value);
      await shot(page, `${c.id}-3-encuesta`);
      await send(page, { name: 'Enviar respuestas al entrenador' });
      await page.getByText('Respuestas enviadas al entrenador.', { exact: true }).waitFor({ timeout: 60000 });
      let proposal = null;
      for (let i = 0; i < 60; i += 1) {
        const read = checked(await coach.client.rpc('genesis_nutrition_proposal', { p_action: 'READ', p_athlete: prev.aid }), 'propuesta');
        proposal = read?.proposal ?? null;
        if (proposal && proposal.state !== 'PENDING') break;
        await sleep(1000);
      }
      await settle(page);
      await shot(page, `${c.id}-4-arquitecto-tras-enviar`);
      const proposals = privateRows('nutrition_proposals', 'id, state, survey_revision', prev.aid);
      const answers = privateRows('nutrition_survey_answers', 'revision', prev.aid);
      const nutrition = { state: proposal?.state ?? null, engineStatus: proposal?.engineStatus ?? null, blockReason: proposal?.blockReason ?? null, surveyRevision: proposal?.surveyRevision ?? null, proposals: proposals.length, answers: answers.length };
      if (proposal?.versionId) {
        const v = checked(await admin.from('athlete_nutrition_plan_versions').select('status,target_calories_kcal,target_protein_g,target_carbs_g,target_fat_g,origin').eq('id', proposal.versionId).single(), 'versión');
        const meals = checked(await admin.from('athlete_nutrition_meals').select('id,title').eq('version_id', proposal.versionId), 'comidas');
        const items = meals.length ? checked(await admin.from('athlete_nutrition_meal_items').select('food_name').in('meal_id', meals.map((m) => m.id)), 'alimentos') : [];
        Object.assign(nutrition, { version: v.status, origin: v.origin, kcal: Number(v.target_calories_kcal), protein: Number(v.target_protein_g), carbs: Number(v.target_carbs_g), fat: Number(v.target_fat_g), meals: meals.length, foods: [...new Set(items.map((x) => x.food_name))].slice(0, 12) });
      }
      if (proposal?.rationale) nutrition.missing = proposal.rationale.missing ?? proposal.rationale.reasons ?? null;
      info.nutrition = nutrition;
      const expected = c.id === 'C4' ? 'REVIEW_REQUIRED' : c.id === 'C5' ? 'BLOCKED' : 'READY';
      ok(`${c.id}.4a`, `propuesta preparada al enviar la encuesta (navegador del atleta): ${expected}; una sola propuesta y una sola revisión de la encuesta`, `${expected}/1/1/1`,
        `${nutrition.state}/${nutrition.proposals}/${nutrition.answers}/${nutrition.surveyRevision}`);
      if (expected === 'READY') ok(`${c.id}.4b`, 'borrador con cifras (kcal y macros), comidas y alimentos de la encuesta; sin aprobar (DRAFT)', 'true/DRAFT/true',
        `${nutrition.kcal > 0 && nutrition.protein > 0 && nutrition.carbs > 0 && nutrition.fat > 0}/${nutrition.version}/${(nutrition.foods ?? []).some((f) => /pollo|arroz|avena|lentejas|pl[aá]tano|yogur/i.test(f))}`);
      if (c.id === 'C5') ok(`${c.id}.4b`, 'coach Ignición: la propuesta queda bloqueada por plan del coach (solo lectura), sin cifras', 'COACH_READ_ONLY/null', `${nutrition.blockReason}/${nutrition.kcal ?? null}`);
      if (c.id === 'C4') ok(`${c.id}.4b`, 'alergia no reconocida: ficha de revisión sin cifras (sin versión) hasta que el coach la aclare', 'REVIEW_REQUIRED/false', `${nutrition.engineStatus}/${Boolean(proposal?.versionId)}`);
      // Recarga de El Arquitecto: no duplica la propuesta ni la encuesta.
      await page.reload();
      await settle(page);
      await sleep(3000);
      const proposalsAfter = privateRows('nutrition_proposals', 'id', prev.aid);
      const answersAfter = privateRows('nutrition_survey_answers', 'revision', prev.aid);
      ok(`${c.id}.4c`, 'recargar El Arquitecto no duplica la propuesta ni la encuesta', '1/1', `${proposalsAfter.length}/${answersAfter.length}`);
    }

    // 5) Trainer Pro del atleta: plantilla local hasta que el atleta la envíe (no se envía aquí).
    if (c.trainer) {
      await page.goto(`${APP}/client/entrenamiento`);
      const tp = await settle(page);
      const template = await visible(page, 'Estructura generada') || await visible(page, 'ESTRUCTURA GENERADA');
      await shot(page, `${c.id}-5-trainer-pro`);
      const profileNow = checked(await admin.from('athletes_profile').select('routine_status,training_plan').eq('id', prev.aid).single(), 'perfil');
      ok(`${c.id}.5`, 'Trainer Pro muestra una plantilla generada en el navegador; en el servidor no hay rutina (NEW, sin plan)', `/client/entrenamiento/true/NEW/null`,
        `${tp}/${template}/${profileNow.routine_status}/${profileNow.training_plan === null ? 'null' : 'plan'}`);
      info.trainer = { athleteSeesTemplate: template, routineStatus: profileNow.routine_status, serverPlan: profileNow.training_plan !== null };
    }
    await ath.context.close();

    // 6) Lo que ve el coach en la ficha del atleta.
    const co = await browserFor(browser, coach, `/coach/client/${prev.aid}?tab=nutrition`);
    await settle(co.page);
    await co.page.getByText(c.name, { exact: false }).first().waitFor({ timeout: 60000 }).catch(() => {});
    await sleep(1500);
    await shot(co.page, `${c.id}-6-coach-nutricion`);
    const nutritionTexts = {};
    for (const t of ['Borrador listo para revisar', 'Ficha de revisión (sin cifras)', 'Bloqueada', 'El plan del coach (Ignición) solo permite consultar la nutrición.', 'aclaración de alergias no reconocidas', 'Kiwano', 'kcal']) nutritionTexts[t] = await visible(co.page, t);
    await co.page.goto(`${APP}/coach/client/${prev.aid}?tab=training`);
    await settle(co.page);
    await sleep(1500);
    await shot(co.page, `${c.id}-7-coach-entreno`);
    const trainingTexts = {};
    for (const t of ['Atleta no ha generado su matriz base en Trainer Pro.', 'La edición y aprobación de rutinas requiere el plan Coach Evolución o Élite.']) trainingTexts[t] = await visible(co.page, t);
    info.coachSees = { nutrition: Object.keys(nutritionTexts).filter((k) => nutritionTexts[k]), training: Object.keys(trainingTexts).filter((k) => trainingTexts[k]) };
    ok(`${c.id}.6`, 'Entreno del coach: «Atleta no ha generado su matriz base en Trainer Pro.» (no recibe rutina)', 'true', String(trainingTexts['Atleta no ha generado su matriz base en Trainer Pro.']));
    await co.context.close();

    // Avisos que recibió el coach por esta alta (desde el inicio de la corrida).
    const notices = checked(await admin.from('system_notifications').select('type').eq('recipient_id', coachRow.user_id).gte('created_at', STARTED).eq('resource_id', prev.aid), 'avisos');
    info.coachNotifications = notices.map((n) => n.type);
    summary.push(info);
  }
  ok('N0', 'red: 0 peticiones a producción y ningún otro host contactado', '0/', `${sink.forbidden}/${[...sink.blocked].join(',')}`);
} catch (e) {
  fatal = e;
  log('ERROR', e.stack ?? e.message);
} finally {
  for (const c of opened) await c.auth.signOut({ scope: 'local' }).catch(() => {});
  await browser?.close().catch(() => {});
  server?.kill();
}
const failed = results.filter((r) => !r.pass);
writeFileSync(join(OUT, 'created.json'), `${JSON.stringify({ run: RUN, started: STARTED, ...created }, null, 2)}\n`);
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify({ at: new Date().toISOString(), commit: head, src_dirty: srcDirty, results, summary: JSON.parse(redact(JSON.stringify(summary))), page_errors: sink.errors.slice(0, 10), fatal: fatal ? redact(fatal.message) : null }, null, 2)}\n`);
log(JSON.stringify(summary, null, 1));
log(`F7.5 qué recibe el coach · ${results.length - failed.length}/${results.length} PASS · ${OUT}`);
process.exit(fatal || failed.length ? 1 : 0);

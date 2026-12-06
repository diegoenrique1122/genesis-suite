// F5 · Publicación · compatibilidad de la interfaz que sirve producción ANTES del merge con el servidor F5 (ventana entre la
// aplicación de las migraciones y la publicación del paquete nuevo). Solo sobre la copia restaurada de producción.
//   GENESIS_LAB=genesis-restore node tools/review/f5-old-ui-compat.mjs --app-dir <copia de la interfaz publicada> --commit <sha>
// La interfaz publicada se compila desde --app-dir (que debe estar exactamente en --commit, sin cambios en src) con la API del
// laboratorio y las compuertas AUSENTES, y se sirve con `vite preview`. Cuentas qa-f5c-*-<corrida>@example.com creadas por la
// API de administración del laboratorio; la copia se restaura de nuevo después (no se borran sesiones: son inmutables).
// Recorrido:
//   C.1 una atleta Élite con tres sesiones anteriores (e1RM a la baja) registra HOY, por la RPC real, una sesión F5 con omisión
//       por dolor → la cola del coach tiene tarjetas PERFORMANCE_TREND y PAIN_SIGNAL (categorías que la interfaz antigua no conoce);
//   C.2 «Hoy» de la interfaz antigua (escritorio, ES) las muestra como aviso genérico con sus acciones, sin errores de página;
//   C.3 «Revisar» lleva a la ficha de la atleta (la interfaz antigua no conoce la pestaña «history»: abre el resumen);
//   C.4 «Posponer 3 días» desde la interfaz antigua queda guardado en el servidor;
//   C.5 móvil (EN): la tarjeta se ve sin desbordar;
//   C.6 otra atleta registra en Trainer Pro de la interfaz antigua (formato 1, compuerta apagada) y el servidor F5 lo guarda
//       exactamente en formato 1 (sin revisión del contrato).
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const REPO = resolve(import.meta.dirname, '../..');
const argValue = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const APP_DIR = argValue('--app-dir') && resolve(argValue('--app-dir'));
const COMMIT = argValue('--commit');
if (!APP_DIR || !COMMIT) throw new Error('uso: --app-dir <copia> --commit <sha>');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-restore') throw new Error('solo sobre la copia restaurada (GENESIS_LAB=genesis-restore)');
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const PORT = 5199;
const APP = `http://127.0.0.1:${PORT}`;
const TZ = 'America/Bogota';
const DAY = 86400000;
const RUN = `f5c${randomBytes(3).toString('hex')}`;
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const keys = lab.localKeys();
const API = keys.apiUrl;
const API_HOST = new URL(API);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const SECRETS = [keys.anonKey, keys.serviceKey, password];
const redact = (value) => {
  let text = String(value);
  for (const s of SECRETS) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
};
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};
const step = async (id, desc, fn) => {
  try { await fn(); } catch (e) { ok(id, desc, 'sin error', `ERROR ${String(e?.message ?? e).split('\n')[0].slice(0, 220)}`, false); }
};
const localDate = (days = 0) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- interfaz publicada
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: APP_DIR, encoding: 'utf8' }).stdout.trim();
const dirty = spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'vite.config.js', 'package.json'], { cwd: APP_DIR, encoding: 'utf8' }).stdout.trim();
function childEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GENESIS_') || k.startsWith('VITE_')) delete env[k];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = keys.anonKey;
  return env;
}
const outDir = resolve(REPO, '.lab/review-dist', `f5-old-ui-${RUN}`);

const admin = createClient(API, keys.serviceKey, OPTS);
const created = [];
async function actor(type, label, locale = 'es') {
  const email = `qa-f5c-${label}-${RUN}@example.com`;
  const fullName = `QA F5C ${label} ${RUN}`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: fullName } }), `createUser ${label}`).user;
  created.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single(), `activar ${label}`);
  checked(await admin.from('user_preferences').upsert({ user_id: user.id, preferred_locale: locale }, { onConflict: 'user_id' }), `idioma ${label}`);
  const client = createClient(API, keys.anonKey, OPTS);
  checked(await client.auth.signInWithPassword({ email, password }), `signIn ${label}`);
  const table = type === 'COACH' ? 'coaches_profile' : 'athletes_profile';
  const profileId = checked(await admin.from(table).select('id').eq('user_id', user.id).single(), `perfil ${label}`).id;
  return { id: user.id, email, client, profileId, fullName, label };
}
const EXERCISES = [
  { name: 'Press de Banca', muscle: 'Pecho', catalog_id: 'exercise-press-de-banca', equipment: 'OTHER', movement_pattern: 'Empuje horizontal', sets: 3, reps: '8', rir: '1', restSets: '90s' },
  { name: 'Remo c/ Barra', muscle: 'Espalda', catalog_id: 'exercise-remo-c-barra', equipment: 'BARBELL', movement_pattern: 'Tracción horizontal', sets: 3, reps: '10', rir: '2', restSets: '90s' },
];
const ROUTINE = [1, 2, 3].map((day) => ({ day, title: `F5C Día ${day}`, exercises: EXERCISES }));
async function athlete(c, label, locale = 'es') {
  const a = await actor('ATHLETE', label, locale);
  checked(await admin.from('athletes_profile').update({
    coach_id: c.profileId, b2c_plan: 'ELITE', full_name: a.fullName, age: 31, weight: 78, height: 179, gender: 'Masculino', goal: 'MUSCLE_GAIN',
    is_onboarded: true, legal_accepted: true, routine_status: 'APPROVED', training_plan: ROUTINE,
  }).eq('id', a.profileId).select('id').single(), `fixture ${label}`);
  a.programId = checked(await admin.from('athlete_programs').insert({
    athlete_id: a.profileId, coach_id: c.profileId, package_tier: 'ELITE', service_focus: 'BOTH', status: 'ACTIVE',
    duration_value: 60, duration_unit: 'DAY', starts_at: new Date(Date.now() - 30 * DAY).toISOString(), ends_at: new Date(Date.now() + 30 * DAY).toISOString(),
  }).select('id').single(), `programa ${label}`).id;
  a.coach = c;
  return a;
}
const sets = (n, weight, reps, rir) => Array.from({ length: n }, (_, i) => ({ set_number: i + 1, status: 'COMPLETED', weight, reps, rir }));
async function pastSession(a, daysAgo, exercises) {
  checked(await admin.from('athlete_training_sessions').insert({
    program_id: a.programId, athlete_id: a.profileId, coach_id: a.coach.profileId, routine_day: 1, local_date: localDate(-daysAgo), time_zone: TZ,
    workout_snapshot: ROUTINE[0], performance_data: { schema_version: 2, weight_unit: 'KG', exercises },
    completed_at: new Date(Date.now() - daysAgo * DAY).toISOString(),
  }).select('id').single(), `sesión anterior ${a.label} -${daysAgo}`);
}
const triage = async (c, payload) => checked(await c.client.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: payload }), 'READ');

let browser; let server;
const sink = { forbidden: 0, blocked: new Set(), errors: [] };
async function session(who, { vp = 'escritorio', locale = 'es' } = {}) {
  const viewport = vp === 'movil' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 900 } };
  const context = await browser.newContext({ ...viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: TZ });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (!/^(https?|wss?):$/.test(url.protocol)) return route.continue();
    if (url.hostname.includes(FORBIDDEN_REF)) { sink.forbidden += 1; return route.abort(); }
    if ((url.hostname === '127.0.0.1' && url.port === String(PORT)) || url.host === API_HOST.host) return route.continue();
    sink.blocked.add(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (e) => sink.errors.push(redact(e.message).slice(0, 200)));
  page.on('dialog', async (d) => { await d.accept(); });
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  return { context, page };
}
async function openToday(page, label = /^\s*(Hoy|Today)\s*$/) {
  await page.goto(`${APP}/coach`);
  await page.locator('nav').getByRole('button', { name: label }).click();
  await page.locator('[data-testid="coach-triage"]').waitFor();
  await page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor();
  await page.waitForTimeout(500);
}
const cardOn = (page, category, a) => page.locator(`[data-testid="triage-card"][data-category="${category}"]`).filter({ hasText: a.fullName });

let fatal = null;
try {
  ok('G0', 'interfaz publicada: copia en el commit indicado y sin cambios en src', `${COMMIT}/limpia`, `${head}/${dirty ? 'con cambios' : 'limpia'}`);
  if (head !== COMMIT || dirty) throw new Error('la copia de la interfaz no es el commit publicado');
  const build = spawnSync(process.execPath, [join(APP_DIR, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: APP_DIR, env: childEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (build.status !== 0) throw new Error(`compilación: ${redact(build.stdout + build.stderr).slice(-400)}`);
  const js = readdirSync(join(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  ok('G1', 'paquete de la interfaz publicada contra el laboratorio, sin producción y con las compuertas ausentes', 'true/false/0',
    `${js.includes(API_HOST.host)}/${js.includes(FORBIDDEN_REF)}/${(js.match(/VITE_TRAINER_PRO_V2_WRITE:"true"|VITE_COACH_ATHLETE_INVITATIONS:"true"/g) || []).length}`);
  server = spawn(process.execPath, [join(APP_DIR, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: APP_DIR, env: childEnv(), stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }

  const c = await actor('COACH', 'oc');
  checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('id', c.profileId).select('id').single(), 'plan coach');
  const a = await athlete(c, 'oa');
  const b = await athlete(c, 'ob');
  await pastSession(a, 21, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 100, 8, 1) }]);
  await pastSession(a, 14, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 97.5, 8, 1) }]);
  await pastSession(a, 7, [{ exercise_index: 0, exercise_name: 'Press de Banca', sets: sets(3, 95, 8, 1) }]);

  await step('C.1', 'sesión F5 de hoy por la RPC real y tarjetas F5 en la cola', async () => {
    const r = checked(await a.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {
      schema_version: 2, weight_unit: 'KG', contract_revision: 'f5-execution-1', exercises: [
        { exercise_index: 0, sets: sets(3, 92.5, 8, 1) },
        { exercise_index: 1, omission: { reason: 'PAIN_OR_DISCOMFORT' }, sets: [{ set_number: 1, status: 'SKIPPED' }] }] } }), 'sesión F5');
    const cards = (await triage(c, { athlete_id: a.profileId, state: 'OPEN' })).cards || [];
    const cats = cards.map((x) => x.category).filter((x) => ['PERFORMANCE_TREND', 'PAIN_SIGNAL', 'VOLUME_REFERENCE'].includes(x)).sort();
    ok('C.1', 'sesión F5 (omisión por dolor) registrada; la cola tiene PAIN_SIGNAL y PERFORMANCE_TREND de la atleta', 'true/PAIN_SIGNAL,PERFORMANCE_TREND',
      `${r?.performance_data?.contract_revision === 'f5-execution-1'}/${cats.join(',')}`);
  });

  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  await step('C.2', '«Hoy» de la interfaz publicada con tarjetas F5', async () => {
    const S = await session(c);
    await openToday(S.page);
    const out = [];
    for (const cat of ['PERFORMANCE_TREND', 'PAIN_SIGNAL']) {
      const el = cardOn(S.page, cat, a);
      const title = (await el.locator('h3').first().textContent())?.trim();
      const actions = (await el.locator('[data-action]').evaluateAll((els) => els.map((e) => e.dataset.action))).join(',');
      out.push(`${cat}:${title}:${actions}`);
    }
    ok('C.2', 'interfaz publicada: las dos tarjetas F5 se ven como «Aviso de la bandeja» con Revisar, Posponer y Descartar',
      'PERFORMANCE_TREND:Aviso de la bandeja:REVIEW,SNOOZE,DISMISS|PAIN_SIGNAL:Aviso de la bandeja:REVIEW,SNOOZE,DISMISS', out.join('|'));
    await cardOn(S.page, 'PAIN_SIGNAL', a).locator('[data-action="REVIEW"]').click();
    await S.page.waitForURL(/\/coach\/client\/[0-9a-f-]+\?tab=/, { timeout: 30000 });
    const url = new URL(S.page.url());
    await S.page.waitForTimeout(1500);
    ok('C.3', '«Revisar» abre la ficha de la atleta (pestaña desconocida «history» → resumen, comportamiento de la interfaz publicada)',
      `/coach/client/${a.profileId}?tab=overview`, `${url.pathname}${url.search}`);
    await openToday(S.page);
    const trend = cardOn(S.page, 'PERFORMANCE_TREND', a);
    await trend.locator('[data-action="SNOOZE"]').click();
    const saved = S.page.waitForResponse((r) => r.url().includes('/rpc/genesis_coach_triage') && r.request().postDataJSON()?.p_action === 'SNOOZE', { timeout: 30000 });
    await trend.locator('[data-snooze="3"]').click();
    const res = await saved;
    const snoozed = ((await triage(c, { athlete_id: a.profileId, state: 'SNOOZED' })).cards || []).map((x) => x.category);
    ok('C.4', '«Posponer 3 días» desde la interfaz publicada queda guardado en el servidor', '200/true', `${res.status()}/${snoozed.includes('PERFORMANCE_TREND')}`);
    await S.context.close();
  });

  await step('C.5', 'móvil (EN)', async () => {
    // El idioma de la interfaz sale de la preferencia guardada del usuario, no del navegador.
    checked(await admin.from('user_preferences').upsert({ user_id: c.id, preferred_locale: 'en' }, { onConflict: 'user_id' }), 'idioma EN');
    const S = await session(c, { vp: 'movil', locale: 'en' });
    await openToday(S.page, /^\s*(Hoy|Today)\s*$/);
    const title = (await cardOn(S.page, 'PAIN_SIGNAL', a).locator('h3').first().textContent())?.trim();
    const over = await S.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok('C.5', 'móvil EN: la tarjeta de dolor se ve («Inbox notice») sin desbordar', 'Inbox notice/0', `${title}/${Math.max(0, over)}`);
    await S.context.close();
  });

  await step('C.6', 'Trainer Pro de la interfaz publicada (formato 1)', async () => {
    const S = await session(b, { vp: 'movil' });
    await S.page.goto(`${APP}/client/entrenamiento`);
    const weight = S.page.locator('input[aria-label="Press de Banca serie 1 peso"]');
    await weight.waitFor({ timeout: 30000 });
    await weight.fill('80');
    await S.page.locator('input[aria-label="Press de Banca serie 1 repeticiones"]').fill('8');
    const saved = S.page.waitForResponse((r) => r.url().includes('/rpc/genesis_athlete_complete_training_session'), { timeout: 30000 });
    await S.page.getByRole('button', { name: /Completar Día\s*1/ }).click();
    const res = await saved;
    await S.page.waitForTimeout(1000);
    const rows = checked(await admin.from('athlete_training_sessions').select('performance_data').eq('athlete_id', b.profileId), 'sesión ob');
    const pd = rows[0]?.performance_data ?? {};
    ok('C.6', 'la atleta guarda desde Trainer Pro publicado: formato 1 sin revisión F5, con la serie registrada', '200/1/1/false/80',
      `${res.status()}/${rows.length}/${pd.schema_version}/${'contract_revision' in pd}/${pd.exercises?.[0]?.sets?.[0]?.weight}`);
    await S.context.close();
  });
} catch (error) {
  fatal = error;
  log(`ERROR FATAL: ${error.message}`);
} finally {
  ok('Z', 'sin peticiones a producción ni errores de página', '0/0', `${sink.forbidden}/${sink.errors.length}`);
  await browser?.close();
  server?.kill();
  const pass = results.filter((r) => r.pass).length;
  mkdirSync(resolve(REPO, '.lab/review-evidence'), { recursive: true });
  const evidence = resolve(REPO, '.lab/review-evidence', `f5-old-ui-${RUN}.json`);
  writeFileSync(evidence, JSON.stringify({ run: RUN, at: new Date().toISOString(), ui_commit: COMMIT, target: `${lab.F0_LAB.id} (Docker)`,
    page_errors: sink.errors, blocked_hosts: [...sink.blocked], fatal: fatal ? redact(fatal.message) : null, results }, null, 2));
  log(`RESUMEN F5 INTERFAZ PUBLICADA ${RUN}: ${pass}/${results.length} PASS. Evidencia: ${evidence.replace(REPO, '.')}`);
  process.exit(pass === results.length && !fatal ? 0 : 1);
}

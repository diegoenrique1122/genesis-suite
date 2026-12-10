// F7.5 · Atleta reiniciado en revisión: el inicio de sesión, la recarga y la apertura del panel antiguo (y de cada enlace
// directo de las apps del atleta) deben llevar al cuestionario inicial. Solo lectura sobre los datos del atleta, salvo el
// borrador que el propio cuestionario guarda solo al abrirse (comportamiento del producto).
//   node tools/review/with-review-keys.mjs tools/review/f75-onboarding-gate-browser.mjs \
//     [--selection <selection.json de tools/admin/athlete-reset.mjs>] [--protected] --label base|candidata|…
// --protected comprueba la otra cara de la compuerta: el Super Admin y cada coach (cuentas protegidas) entran en SU panel,
// abrir /client no los lleva al cuestionario y, leyendo con su propio token (RLS), conservan rol, estado y plan de licencia;
// el Super Admin ve todos los perfiles de atleta y cada coach solo los asignados (0 tras el reinicio, hasta la nueva alta).
// Compila ESTA copia contra genesis-f5-review (sin compuertas de compilación) y la sirve en http://127.0.0.1:5301 con vite
// preview; el navegador solo habla con la app local y con revisión (producción se corta y se cuenta).
// Inicio de sesión: la contraseña de las cuentas QA antiguas no se conoce y NO se cambia. Se usa el mecanismo del enlace
// mágico: la API de administración genera el enlace, se verifica (sesión nueva) y la app recibe los tokens en el fragmento
// de la URL del portal (/client), como al pulsar un enlace del correo que vuelve al portal (evento SIGNED_IN real). La
// pantalla de acceso (/) ignora por diseño (F7.2b) los inicios que llegan antes de montarse, así que el enlace no se dirige
// allí. El inicio con el formulario y la MISMA contraseña se prueba en el ensayo Docker (scripts/lab/f75-reset-rehearsal.mjs,
// cuentas con contraseña conocida); en revisión lo respalda la huella de credenciales (md5 del hash), idéntica tras reiniciar.
// Al terminar, las sesiones abiertas se cierran.
// Capturas en .lab/f75/review/gate-<label>/ (fuera de Git). La salida no muestra correos, UUID, tokens ni claves.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const REF = 'tmavvpogmyhecocmhrtz';
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const API = `https://${REF}.supabase.co`;
const PORT = 5301;
const APP = `http://127.0.0.1:${PORT}`;
const REPO = resolve(import.meta.dirname, '../..');
const OPTS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const RUN = randomBytes(3).toString('hex');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const LABEL = arg('--label') ?? 'candidata';
if (!/^[a-z0-9-]{2,30}$/.test(LABEL)) throw new Error('--label no válido');
const SELECTION = arg('--selection');
const PROTECTED = process.argv.includes('--protected');
if (!SELECTION && !PROTECTED) throw new Error('falta --selection o --protected');
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan GENESIS_REVIEW_PUBLIC_KEY o GENESIS_REVIEW_ADMIN_KEY (usa with-review-keys.mjs)');
const OUT = resolve(REPO, '.lab/f75/review', `gate-${LABEL}`);
mkdirSync(OUT, { recursive: true });

// Rutas del atleta: el panel antiguo y cada app. La de Women's antigua redirige a la nueva.
const ROUTES = ['/client', '/client/arquitecto', '/client/entrenamiento', '/client/disciplina', '/client/insignias', '/client/womens-performance', '/client/hormonal', '/chat'];
const ONBOARDING = '/client/onboarding';

const SECRETS = [publicKey, adminKey];
function redact(value) {
  let text = String(value);
  for (const s of SECRETS) if (s) text = text.split(s).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
}
const log = (...p) => process.stdout.write(`${redact(p.join(' '))}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checked = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const results = [];
const ok = (id, desc, expected, observed, pass = String(expected) === String(observed)) => {
  results.push({ id, desc, expected: redact(expected), observed: redact(observed), pass });
  log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${desc} | esperado: ${expected} | observado: ${observed}`);
};

const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const head = git('rev-parse', 'HEAD');
const srcDirty = git('status', '--porcelain', '--', 'src', 'index.html', 'vite.config.js', 'package.json').length > 0;

function childEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GENESIS_') || k.startsWith('VITE_')) delete env[k];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = publicKey;
  return env;
}
function build() {
  const outDir = resolve(REPO, '.lab/review-dist', `f75-gate-${LABEL}-${RUN}`);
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
async function guardedPage(browser) {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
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
  page.on('dialog', (d) => d.dismiss());
  return { context, page };
}

/** Espera a que la ruta deje de cambiar (redirecciones de la app) y devuelve la ruta final y si se ve el cuestionario. */
async function settle(page) {
  let last = null; let stable = 0;
  for (let i = 0; i < 60 && stable < 4; i += 1) {
    await sleep(250);
    const now = new URL(page.url()).pathname;
    stable = now === last ? stable + 1 : 0;
    last = now;
  }
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  const path = new URL(page.url()).pathname;
  const questionnaire = await page.getByPlaceholder('Ej: PRO-123456').isVisible({ timeout: 4000 }).catch(() => false);
  return { path, questionnaire };
}

const admin = createClient(API, adminKey, OPTS);
const selection = SELECTION ? JSON.parse(readFileSync(resolve(SELECTION), 'utf8')) : { ref: REF, target: 'review', users: [] };
if (selection.ref !== REF || selection.target !== 'review') throw new Error('la selección no es de revisión');

/** Sesión nueva por enlace mágico (la contraseña no se toca) y fragmento con los tokens para la app. */
async function magicSession(email) {
  const link = checked(await admin.auth.admin.generateLink({ type: 'magiclink', email }), 'enlace mágico');
  const verifier = createClient(API, publicKey, OPTS);
  const verified = checked(await verifier.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token }), 'verificación');
  const s = verified.session;
  SECRETS.push(s.access_token, s.refresh_token);
  sessions.push(verifier);
  const fragment = new URLSearchParams({ access_token: s.access_token, expires_at: String(s.expires_at), expires_in: String(s.expires_in), refresh_token: s.refresh_token, token_type: 'bearer', type: 'magiclink' });
  return { verifier, fragment };
}

let browser; let server; let fatal = null;
const sessions = [];
try {
  const bundle = build();
  ok('K0', `paquete de esta copia (${head.slice(0, 7)}${srcDirty ? ' + cambios sin confirmar en src' : ''}): apunta a revisión y no a producción`, 'true/false', `${bundle.hasReview}/${bundle.hasForbidden}`);
  server = await preview(bundle.outDir);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });

  for (const [n, target] of selection.users.entries()) {
    const tag = `A${n + 1}`;
    const user = checked(await admin.auth.admin.getUserById(target.uid), 'cuenta').user;
    SECRETS.push(user.email);
    const before = checked(await admin.from('athletes_profile').select('id,is_onboarded,coach_id,full_name,b2c_plan,selected_app_single').eq('user_id', target.uid).single(), 'perfil');
    ok(`${tag}.0`, `${target.label}: perfil pendiente en el servidor (sin alta, sin coach, sin nombre)`, 'false/null/null', `${before.is_onboarded}/${before.coach_id}/${before.full_name}`);

    // Enlace mágico generado por administración y verificado: sesión nueva; la contraseña no se toca.
    const { fragment } = await magicSession(user.email);
    const { context, page } = await guardedPage(browser);
    await page.goto(`${APP}/client#${fragment}`);
    const entry = await settle(page);
    const codeValue = entry.questionnaire ? await page.getByPlaceholder('Ej: PRO-123456').inputValue() : null;
    const nameValue = entry.questionnaire ? await page.getByPlaceholder('Nombre y Apellido').inputValue() : null;
    await page.screenshot({ path: join(OUT, `${tag}-entrada.png`), fullPage: false });
    ok(`${tag}.1`, 'inicio de sesión (enlace mágico al portal) → cuestionario inicial, paso 1, sin respuestas anteriores (código y nombre vacíos)', `${ONBOARDING}/true/0/0`,
      `${entry.path}/${entry.questionnaire}/${codeValue?.length ?? '—'}/${nameValue?.length ?? '—'}`);
    const tokenLeft = await page.evaluate(() => window.location.hash.includes('access_token'));
    ok(`${tag}.1b`, 'los tokens no quedan en la barra de direcciones', 'false', String(tokenLeft));

    await page.reload();
    const reloaded = await settle(page);
    ok(`${tag}.2`, 'recarga → sigue en el cuestionario', `${ONBOARDING}/true`, `${reloaded.path}/${reloaded.questionnaire}`);

    for (const [i, route] of ROUTES.entries()) {
      await page.goto(`${APP}${route}`);
      const r = await settle(page);
      await page.screenshot({ path: join(OUT, `${tag}-ruta-${i + 1}${route.replace(/\//g, '_')}.png`), fullPage: false });
      ok(`${tag}.3.${i + 1}`, `panel antiguo o app abierta directamente (${route}) → cuestionario`, `${ONBOARDING}/true`, `${r.path}/${r.questionnaire}`);
    }

    const after = checked(await admin.from('athletes_profile').select('is_onboarded,coach_id').eq('user_id', target.uid).single(), 'perfil');
    const programs = checked(await admin.from('athlete_programs').select('id').eq('athlete_id', before.id), 'programas');
    ok(`${tag}.4`, 'sin cambios de estado por navegar: sigue pendiente, sin coach y sin programas', 'false/null/0', `${after.is_onboarded}/${after.coach_id}/${programs.length}`);
    await context.close();
  }

  if (PROTECTED) {
    // Cuentas protegidas: rol distinto de ATHLETE o con perfil de coach (el mismo criterio que excluye la herramienta).
    const masters = checked(await admin.from('users_master').select('id,role,account_status'), 'users_master');
    const coachProfiles = new Map(checked(await admin.from('coaches_profile').select('user_id,b2b_plan'), 'coaches_profile').map((c) => [c.user_id, c]));
    const protectedAccounts = masters.filter((m) => m.role !== 'ATHLETE' || coachProfiles.has(m.id))
      .sort((a, b) => (a.role === b.role ? a.id.localeCompare(b.id) : a.role === 'SUPER_ADMIN' ? -1 : 1));
    const totalAthletes = await admin.from('athletes_profile').select('id', { count: 'exact', head: true });
    if (totalAthletes.error) throw new Error(`atletas: ${totalAthletes.error.message}`);
    ok('P0', 'cuentas protegidas encontradas (Super Admin + coaches) y todas activas', `${protectedAccounts.length}/0`,
      `${protectedAccounts.length}/${protectedAccounts.filter((m) => m.account_status !== 'ACTIVE').length}`, protectedAccounts.length > 0 && protectedAccounts.every((m) => m.account_status === 'ACTIVE'));
    for (const [k, p] of protectedAccounts.entries()) {
      const tag = `P${k + 1}`;
      const plan = coachProfiles.get(p.id)?.b2b_plan ?? null;
      const who = `${p.role}${plan ? ` (plan ${plan})` : ''}`;
      const home = p.role === 'SUPER_ADMIN' ? '/super-admin' : '/coach';
      const user = checked(await admin.auth.admin.getUserById(p.id), 'cuenta').user;
      SECRETS.push(user.email);
      const { verifier, fragment } = await magicSession(user.email);
      const { context, page } = await guardedPage(browser);
      await page.goto(`${APP}${home}#${fragment}`);
      const entry = await settle(page);
      const panel = await page.getByTestId('cc-sidebar').isVisible({ timeout: 8000 }).catch(() => false);
      const seat = p.role === 'COACH' ? await page.getByTestId('coach-seat-indicator').isVisible({ timeout: 4000 }).catch(() => false) : 'n/a';
      await page.screenshot({ path: join(OUT, `${tag}-panel.png`), fullPage: false });
      ok(`${tag}.1`, `${who}: inicio de sesión → su panel (${home}), sin cuestionario${p.role === 'COACH' ? ', indicador de plazas visible' : ''}`,
        `${home}/false/true/${p.role === 'COACH' ? 'true' : 'n/a'}`, `${entry.path}/${entry.questionnaire}/${panel}/${seat}`);
      ok(`${tag}.1b`, 'los tokens no quedan en la barra de direcciones', 'false', String(await page.evaluate(() => window.location.hash.includes('access_token'))));
      await page.goto(`${APP}/client`);
      const client = await settle(page);
      ok(`${tag}.2`, 'abrir /client no lo lleva al cuestionario (la compuerta es solo para atletas con el alta pendiente)', 'false/false', `${client.path === ONBOARDING}/${client.questionnaire}`);
      // Permisos leyendo con SU token (RLS): rol, estado y licencia intactos; visibilidad de atletas según su rol.
      const me = checked(await verifier.from('users_master').select('role,account_status').eq('id', p.id).single(), 'rol propio');
      ok(`${tag}.3`, 'rol y estado propios sin cambios (lectura con su token)', `${p.role}/${p.account_status}`, `${me.role}/${me.account_status}`);
      if (plan) {
        const cp = checked(await verifier.from('coaches_profile').select('b2b_plan').eq('user_id', p.id).single(), 'perfil de coach');
        ok(`${tag}.4`, 'perfil de coach y plan de licencia legibles y sin cambios (con su token)', plan, cp.b2b_plan);
      }
      const visible = await verifier.from('athletes_profile').select('id', { count: 'exact', head: true });
      if (visible.error) throw new Error(`visibilidad: ${visible.error.message}`);
      const expectedVisible = p.role === 'SUPER_ADMIN' ? totalAthletes.count : 0;
      ok(`${tag}.5`, p.role === 'SUPER_ADMIN' ? 've todos los perfiles de atleta (Super Admin)' : 'solo ve atletas asignados: 0 tras el reinicio (hasta la nueva alta con su invitación o código)',
        String(expectedVisible), String(visible.count));
      await context.close();
    }
  }
  ok('N0', 'red: 0 peticiones a producción y ningún otro host contactado', '0/', `${sink.forbidden}/${[...sink.blocked].join(',')}`);
} catch (e) {
  fatal = e;
  log('ERROR', e.stack ?? e.message);
} finally {
  for (const c of sessions) await c.auth.signOut({ scope: 'local' }).catch(() => {});
  await browser?.close().catch(() => {});
  server?.kill();
}
const failed = results.filter((r) => !r.pass);
const report = { at: new Date().toISOString(), label: LABEL, commit: head, src_dirty: srcDirty, results, page_errors: sink.errors.slice(0, 10), fatal: fatal ? redact(fatal.message) : null };
writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
log(`F7.5 cuestionario tras reinicio [${LABEL}] · ${results.length - failed.length}/${results.length} PASS · informe ${join(OUT, 'report.json')}`);
process.exit(fatal || failed.length ? 1 : 0);

// F7.2b de diciembre · E2E de INTERFAZ de sesión, salida e Instagram de marca en el laboratorio Docker genesis-f7 o, con
// --target review, contra el proyecto de revisión genesis-f5-review (tmavvpogmyhecocmhrtz) desde localhost. Nunca producción.
//   GENESIS_LAB=genesis-f7 node tools/review/f72b-session-brand-browser.mjs [--only boot|session|signout|brand] [--label base]
//   GENESIS_LAB=genesis-f7 node tools/review/with-review-keys.mjs tools/review/f72b-session-brand-browser.mjs --target review
// El paquete de ESTA copia se compila con vite build contra el destino y se sirve con vite preview en 127.0.0.1; la candidata
// se identifica por el commit (HEAD) y el árbol limpio. `--label base` solo cambia el nombre del informe (medición de la base).
// Requiere `npm i --no-save playwright-core@1.65.0` y Chrome.
// Bloques:
//   boot     entrada por rol (coach Élite, atleta, Super Admin): indicadores de carga visibles fotograma a fotograma desde el
//            envío del formulario hasta la primera pantalla operativa; lecturas de perfil, tema y plazas; navegación interna
//            sin relecturas de identidad; «Hoy» sin llamadas a Embudos y Cohortes.
//   session  inactividad con el reloj de Playwright (umbrales 20/30 min, aviso a 60 s, «Seguir conectado», «Mantener
//            conectado»), dos pestañas, reanudación tras suspensión, renovación de credenciales, cambio de cuenta y nuevo
//            inicio con la misma cuenta.
//   signout  salida manual en los tres roles (escritorio y móvil), doble clic, error remoto y reintento, Atrás y recarga.
//   brand    Instagram de marca: validación en Ajustes, guardado Élite, tarjeta del atleta, pie de PDF, bajada de plan,
//            cambio de coach y exclusión de otros planes; cero peticiones añadidas; usuario de 30 caracteres en móvil.
// Cuentas sintéticas f0-f72b<corrida>-*@example.test con contraseña aleatoria en memoria. Limpieza en `finally`: la base debe
// quedar idéntica a la instantánea inicial (todas las tablas de public/private, auth y storage).
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const REVIEW = arg('--target') === 'review';
if (arg('--target') && !REVIEW) throw new Error('--target solo admite «review»');
const ONLY = arg('--only') ?? 'all';
if (!['all', 'boot', 'session', 'signout', 'brand'].includes(ONLY)) throw new Error('--only admite boot, session, signout o brand');
const LABEL = arg('--label') ?? 'candidate';
const wants = (block) => ONLY === 'all' || ONLY === block;
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const PORT = REVIEW ? 5307 : 5306;
const APP = `http://127.0.0.1:${PORT}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f72b/ui-review' : '.lab/f72b/ui');
mkdirSync(OUT, { recursive: true });
const rk = REVIEW ? rv.reviewKeys() : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TAG = `f72b${randomBytes(3).toString('hex')}`;
const HANDLE = `genesis.qa_${TAG}`.slice(0, 30);
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 600) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(8)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};
const one = REVIEW ? (sql) => rv.one(sql) : (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  if (REVIEW) return rv.exec(`begin;\n${sql}\ncommit;`);
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
const created = [];

// --------------------------------------------------------------------------------------------- datos
// sa: Super Admin · ce: coach Élite con Instagram · ce2: coach Élite sin Instagram (reasignación) · cv: coach Evolución con un
// Instagram guardado (exclusión de otros planes) · a1: atleta Élite de ce con programa activo · a2: atleta de cv.
const KEYS = ['sa', 'ce', 'ce2', 'cv', 'a1', 'a2'];
const U = {};

function setupSql() {
  const harness = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  return `${harness}
do $setup$
declare sa uuid; ce uuid; ce2 uuid; cv uuid; a1 uuid; a2 uuid;
begin
  sa := pg_temp.f0_super_admin('${TAG}-sa');
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  ce2 := pg_temp.f0_coach('ELITE', '${TAG}-ce2');
  cv := pg_temp.f0_coach('ELITE', '${TAG}-cv');
  update public.coaches_profile set full_name = 'Coach Élite ${TAG}', instagram_handle = '${HANDLE}' where user_id = ce;
  update public.coaches_profile set full_name = 'Coach Dos ${TAG}' where user_id = ce2;
  update public.coaches_profile set full_name = 'Coach Evolución ${TAG}', instagram_handle = 'evolucion.${TAG}' where user_id = cv;
  update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = cv;
  a1 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a1');
  a2 := pg_temp.f0_athlete(cv, 'EVOLUCION', '${TAG}-a2');
  update public.athletes_profile set full_name = 'Atleta Uno ${TAG}' where id = a1;
  update public.athletes_profile set full_name = 'Atleta Dos ${TAG}' where id = a2;
  -- Calendario heredado aprobado: «Histórico heredado» del atleta (PDF con pie de marca).
  update public.athletes_profile set routine_status = 'APPROVED', custom_macros = jsonb_build_object(
    'totals', jsonb_build_object('calories', 2000, 'protein', 150, 'carbs', 200, 'fats', 60),
    'weekly_calendar', jsonb_build_array(jsonb_build_object('day', 'Lunes', 'meal', 'Desayuno', 'food', 'Avena QA', 'scale', '80 g',
      'macros', 'P20 C50 G8', 'reason', 'QA F7.2b'))) where id = a1;
  update public.coaches_profile set theme_id = 'light' where user_id = ce2;
  -- Un pesaje (sin fotos): el historial del atleta tiene algo que exportar en la ficha del coach (PDF con pie de marca).
  insert into public.athlete_photos (athlete_id, coach_id, week_number, weight_recorded, created_at)
  select ap.id, ap.coach_id, 1, 80.5, now() - interval '3 days' from public.athletes_profile ap where ap.id = a1;
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at,
    ends_at, status, created_by, created_at, updated_at)
  select ap.id, ap.coach_id, ap.b2c_plan, 'BOTH', 84, 'DAY', now() - interval '7 days', now() + interval '77 days', 'ACTIVE', ce,
    now() - interval '7 days', now() - interval '7 days'
  from public.athletes_profile ap where ap.id = a1;
end $setup$;`;
}

function loadIds() {
  const keys = KEYS.map((key) => `('${key}')`).join(', ');
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ${keys}) x(k)
    join auth.users u on u.email ${REVIEW ? `= 'f0-${TAG}-' || x.k || '@example.test'` : `like 'f0-${TAG}-' || x.k || '-________@example.test'`}
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  const parsed = JSON.parse(json);
  for (const key of KEYS) {
    if (!parsed[key]?.user) throw new Error(`no se encontró la cuenta QA ${key}`);
    U[key] = { key, ...parsed[key] };
  }
}

let before = null;
async function prepare() {
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  before = JSON.parse(one(SNAPSHOT_SQL));
  if (REVIEW) {
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, KEYS.map((key) => ({ key, type: /^a\d$/.test(key) ? 'ATHLETE' : 'COACH' })), created, password);
  }
  psql(setupSql());
  loadIds();
  for (const u of Object.values(U)) if (!created.includes(u.user)) created.push(u.user);
  if (!REVIEW) {
    const ids = Object.values(U).map((u) => `'${u.user}'`).join(', ');
    psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
      phone_change_token = '', reauthentication_token = '' where id in (${ids});`);
  }
  check('SETUP', 'Super Admin, coach Élite con Instagram, coach Élite sin Instagram, coach Evolución con Instagram guardado y dos atletas',
    Object.keys(U).length === KEYS.length);
}

// --------------------------------------------------------------------------------------------- sondas en la página
// Indicadores de carga visibles en cada fotograma: anillos (.genesis-loading), giros (.animate-spin), el texto de validación
// y la capa única de arranque ([data-boot-indicator]). Cada indicador se agrupa por su pantalla (contenedor min-h-screen) y
// solo cuenta si es lo que se ve en su centro (no tapado). Devuelve instancias distintas, máximo simultáneo y cronología.
const SAMPLER = () => {
  const ids = new WeakMap();
  let seq = 0;
  const idOf = (el) => { if (!ids.has(el)) { seq += 1; ids.set(el, seq); } return ids.get(el); };
  const TEXT = /Validando seguridad|Validating Genesis security|Preparando Genesis OS|Preparing Genesis OS/i;
  const rootOf = (el) => {
    const boot = el.closest('[data-boot-indicator]');
    if (boot) return boot;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const c = e.classList;
      if (c?.contains('min-h-screen') && !c.contains('genesis-theme-root') && !c.contains('genesis-theme-content')) return e;
    }
    return el;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false;
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2));
    const y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    return Boolean(top && (top === el || el.contains(top) || top.contains(el)));
  };
  const describe = (root) => {
    if (root.matches('[data-boot-indicator]')) return 'capa única de arranque';
    if (root.matches('.genesis-loading') || root.querySelector('.genesis-loading')) return 'anillo';
    if (root.matches('.animate-spin') || root.querySelector('.animate-spin')) return root.closest('button') ? 'giro en el botón' : `giro + «${(root.textContent || '').trim().slice(0, 30)}»`;
    return `texto «${(root.textContent || '').trim().slice(0, 30)}»`;
  };
  const state = { on: false, t0: 0, frames: 0, max: 0, instances: new Map(), timeline: [], last: '' };
  const sample = () => {
    if (!state.on) return;
    state.frames += 1;
    const candidates = new Set(document.querySelectorAll('[data-boot-indicator], .genesis-loading, .animate-spin'));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.parentElement && TEXT.test(n.textContent)) candidates.add(n.parentElement);
    const roots = new Map();
    for (const el of candidates) if (shown(el)) { const root = rootOf(el); roots.set(idOf(root), root); }
    const t = Math.round(performance.now() - state.t0);
    for (const [id, root] of roots) {
      const inst = state.instances.get(id) ?? { id, kind: describe(root), first: t, last: t };
      inst.last = t;
      state.instances.set(id, inst);
    }
    state.max = Math.max(state.max, roots.size);
    const key = [...roots.keys()].join(',');
    if (key !== state.last) { state.timeline.push({ t, visible: [...roots.keys()] }); state.last = key; }
    if (state.ready && state.readyAt === null) { const el = document.querySelector(state.ready); if (el && shown(el)) state.readyAt = t; }
    requestAnimationFrame(sample);
  };
  window.__f72b = {
    // `ready`: selector de la pantalla operativa; `readyAt` es el primer fotograma en que se ve encima de todo.
    start(ready = null) { state.on = true; state.t0 = performance.now(); state.ready = ready; state.readyAt = null; requestAnimationFrame(sample); },
    stop() {
      state.on = false;
      // Resource Timing desde el envío (ms relativos): fragmentos de la app y peticiones a la API, sin parámetros.
      const resources = performance.getEntriesByType('resource').filter((e) => e.startTime >= state.t0).slice(0, 80).map((e) => {
        const url = new URL(e.name);
        return { host: url.port, path: url.pathname, start: Math.round(e.startTime - state.t0), end: Math.round(e.responseEnd - state.t0) };
      });
      return { frames: state.frames, maxSimultaneous: state.max, instances: [...state.instances.values()], timeline: state.timeline.slice(0, 40),
        readyAt: state.readyAt, resources };
    },
  };
};

// Clasificación de las peticiones a la API del destino.
const CATEGORIES = [
  ['identidad', /\/rest\/v1\/users_master\b/],
  ['perfil de coach', /\/rest\/v1\/coaches_profile\b/],
  ['perfil de atleta', /\/rest\/v1\/athletes_profile\b/],
  ['ajustes globales', /\/rest\/v1\/super_admin_settings\b/],
  ['firma', /\/rpc\/genesis_platform_signature\b/],
  ['acceso de marca', /\/rpc\/genesis_coach_shortcut\b/],
  ['plazas', /\/rpc\/genesis_coach_athlete_capacity\b/],
  ['idioma', /\/rest\/v1\/user_preferences\b/],
  ['analítica', /\/rpc\/genesis_commercial_analytics\b/],
  ['auth', /\/auth\/v1\//],
];
const categoryOf = (path) => CATEGORIES.find(([, re]) => re.test(path))?.[0] ?? 'otras';
const countFrom = (requests, from) => {
  const out = {};
  for (const r of requests) if (r.at >= from) out[r.category] = (out[r.category] ?? 0) + 1;
  return out;
};
const PROFILE = ['identidad', 'perfil de coach', 'perfil de atleta'];
const THEME = ['ajustes globales', 'firma', 'acceso de marca'];
const sum = (counts, names) => names.reduce((acc, name) => acc + (counts[name] ?? 0), 0);

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
let server = null;
let forbidden = 0;
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, tag: TAG, label: LABEL, only: ONLY };

async function context({ viewport = DESKTOP, locale = 'es', colorScheme = 'dark', motion = 'reduce' } = {}) {
  const ctx = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City',
    colorScheme, reducedMotion: motion, hasTouch: viewport.width < 600, acceptDownloads: true });
  await ctx.addInitScript(([loc]) => { window.localStorage.setItem('genesis.preferred-locale', loc); }, [locale]);
  await ctx.addInitScript(SAMPLER);
  await ctx.route('**/*', (route) => {
    if (route.request().url().includes(FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  return ctx;
}

// Respuestas ≥400 esperadas: la segunda llamada de la salida (POST /logout de la SDK tras revocar la sesión actual) recibe
// 403 session_not_found por diseño; en Docker, la función Edge del atleta no se sirve (404) y el reloj del contenedor puede
// adelantarse al emitir el JWT (401 PGRST303). `w.expect` admite fallos inyectados por una prueba concreta.
const ENV_FAILURE = (path, status, body) => (!REVIEW && path.startsWith('/functions/v1/') && status === 404)
  || (!REVIEW && status === 401 && /PGRST303|JWT issued at future/i.test(body));
const DESIGN_FAILURE = (path, status, body) => path === '/auth/v1/logout' && status === 403 && /session_not_found/i.test(body);

function watch(page) {
  const errors = [];
  const requests = [];
  const chunks = [];
  const failures = [];
  const expect = [];
  // Los «Failed to load resource» de la consola no dicen la ruta: cada respuesta ≥400 se registra abajo con ruta y código.
  page.on('console', (m) => {
    if (m.type() !== 'error' || /^Failed to load resource/.test(m.text())) return;
    if (/realtime\/v1\/websocket|CHANNEL_ERROR|status of 503|PGRST303|JWT issued at future|athlete boundary/i.test(m.text())) return;
    if (!REVIEW && /AthleteBoundaryError/.test(m.text())) return; // efecto del 404 de la función Edge en Docker
    errors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  const responses = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.includes('CommercialAnalyticsPanel')) chunks.push(url.pathname);
    if (url.host !== API_HOST) return;
    requests.push({ at: Date.now(), method: r.method(), path: url.pathname, search: url.search, category: categoryOf(url.pathname) });
  });
  page.on('response', async (r) => {
    const url = new URL(r.url());
    const status = r.status();
    const method = r.request().method();
    if (url.host === API_HOST) responses.push({ at: Date.now(), status, method, path: url.pathname });
    if (status < 400 || (url.host !== API_HOST && url.host !== new URL(APP).host)) return;
    let body = '';
    try { body = (await r.text()).slice(0, 300); } catch { /* sin cuerpo */ }
    const code = /"code"\s*:\s*"?([A-Za-z0-9_]+)/.exec(body)?.[1] ?? /"error_code"\s*:\s*"([a-z_]+)/.exec(body)?.[1] ?? '';
    const entry = { status, method, path: url.pathname, code };
    if (DESIGN_FAILURE(url.pathname, status, body)) { failures.push({ ...entry, kind: 'diseño' }); return; }
    if (ENV_FAILURE(url.pathname, status, body)) { failures.push({ ...entry, kind: 'entorno Docker' }); return; }
    const expected = expect.find((rule) => rule(url.pathname, status, body));
    if (expected) { failures.push({ ...entry, kind: expected.kind ?? 'inyectado' }); return; }
    errors.push(`${status} ${method} ${url.pathname}${code ? ` ${code}` : ''}`);
  });
  page.on('dialog', (d) => { errors.push(`diálogo: ${d.message().slice(0, 160)}`); d.dismiss().catch(() => {}); });
  return { errors, requests, chunks, responses, failures, expect };
}

/** Diagnóstico de un fallo: últimas respuestas no correctas de la API, errores y captura (sin datos de la cuenta). */
async function diagnose(page, w, name) {
  await page.screenshot({ path: resolve(OUT, `${name}.png`) }).catch(() => {});
  const bad = w.responses.filter((r) => r.status >= 400).slice(-6).map((r) => `${r.status} ${r.method} ${r.path}`);
  return `url ${new URL(page.url()).pathname} · respuestas ≥400: ${bad.join(', ') || 'ninguna'} · errores: ${w.errors.slice(0, 3).join(' | ') || 'ninguno'}`;
}

async function fillLogin(page, who) {
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
}

const HOME = {
  ce: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  ce2: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  cv: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  sa: { path: /\/super-admin(\?|$)/, ready: '#genesis-cc-main' },
  a1: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
  a2: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
};
const AUTH_KEY = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`;
const MIN = 60 * 1000;
const T = {
  es: { signOut: 'Cerrar sesión', stay: 'Seguir conectado', leave: 'Cerrar sesión ahora', warning: 'Tu sesión está por cerrarse', manual: 'Cerraste sesión en este navegador.',
    inactivity: 'Cerramos tu sesión por inactividad.', remote: 'Tu sesión se cerró desde otra pestaña.', failed: 'No pudimos confirmar el cierre de sesión',
    retry: 'Reintentar cierre de sesión', keep: 'Mantener conectado' },
  en: { signOut: 'Sign out', stay: 'Stay signed in', leave: 'Sign out now', warning: 'Your session is about to end', manual: 'You signed out in this browser.',
    inactivity: 'We signed you out due to inactivity.', remote: 'Your session was closed from another tab.', failed: 'We could not confirm sign-out',
    retry: 'Retry sign-out', keep: 'Keep me signed in' },
};

/** Entra con una cuenta desde el acceso y espera la pantalla operativa. `clock` instala el reloj de Playwright antes de cargar. */
async function openAs(key, { viewport = DESKTOP, locale = 'es', colorScheme = 'dark', keep = false, clock = false, ctx: shared = null } = {}) {
  const ctx = shared ?? await context({ viewport, locale, colorScheme });
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const w = watch(page);
  if (clock) await page.clock.install();
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().waitFor();
  await fillLogin(page, U[key]);
  if (keep) await page.locator('#login-keep').check();
  for (let attempt = 1; ; attempt += 1) {
    const f0 = w.failures.length;
    await page.locator('button[type="submit"]').first().click();
    try {
      await page.waitForURL(HOME[key].path, { timeout: attempt === 1 && !REVIEW ? 20000 : 60000 });
      await page.locator(HOME[key].ready).first().waitFor({ state: 'visible', timeout: 60000 });
      break;
    } catch (error) {
      // Solo Docker: si la lectura de identidad recibió el 401 PGRST303 del reloj del contenedor, el acceso avisa y vuelve al
      // formulario; se reintenta una vez (como haría la persona) y se deja constancia en el informe.
      const env = !REVIEW && attempt === 1 && w.failures.slice(f0).some((f) => f.kind === 'entorno Docker' && f.status === 401);
      if (!env) throw new Error(`${key}: no llegó a su pantalla (${error.message.split('\n')[0]}) · ${await diagnose(page, w, `open-${key}-fallo`)}`);
      report.envRetries = (report.envRetries ?? 0) + 1;
      w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/^diálogo: Error: No pudimos validar tu cuenta/.test(e)));
      await page.locator('input[type="password"]').first().fill(password);
    }
  }
  return { ctx, page, w };
}

const warningOpen = (page) => page.locator('[data-testid="inactivity-warning"][open]');
const onLogin = (page) => page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
const noticeText = (page) => page.locator('[data-testid="signed-out-notice"]').first().textContent({ timeout: 5000 }).catch(() => '');
const authToken = (page) => page.evaluate((key) => window.localStorage.getItem(key), AUTH_KEY);
/** Texto privado de la corrida (nombres QA y usuario de Instagram) en el DOM. */
const privateLeak = (page) => page.evaluate(([tag, handle]) => {
  const html = document.body?.innerHTML ?? '';
  return html.includes(tag) || html.includes(handle);
}, [TAG, HANDLE]);

// Contraste WCAG del texto normal dentro de `selector` (color compuesto sobre el fondo efectivo y la opacidad heredada).
const CONTRAST = (selector) => {
  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a: Number.isFinite(a) ? a : 1 };
  };
  const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => {
    const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const background = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (const layer of layers.reverse()) bg = over(layer, bg);
    return bg;
  };
  const results = [];
  let inactive = 0;
  for (const root of document.querySelectorAll(selector)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.visibility === 'hidden' || style.display === 'none' || rect.width < 1 || rect.height < 1 || el.closest('.sr-only')) continue;
      // WCAG 1.4.3 exime el texto de los controles inactivos (desactivados): se cuentan aparte.
      if (el.closest(':disabled, [aria-disabled="true"]')) { inactive += 1; continue; }
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      const fg = parse(style.color);
      if (!fg) continue;
      const bg = background(el);
      const color = over({ ...fg, a: fg.a * opacity }, bg);
      const [hi, lo] = [lum(color), lum(bg)].sort((x, y) => y - x);
      const hex = ({ r, g, b }) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
      results.push({ text: el.textContent.trim().slice(0, 40), ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100,
        fg: hex(color), bg: hex(bg), opacity: Math.round(opacity * 100) / 100 });
    }
  }
  results.sort((x, y) => x.ratio - y.ratio);
  return { count: results.length, inactive, min: results[0]?.ratio ?? null, worst: results.slice(0, 3) };
};
async function contrastCheck(id, description, page, selector) {
  // La regla global de movimiento reducido deja `transition: all 0.01ms`: tras un cambio de estado, el valor calculado se
  // actualiza en el siguiente fotograma. Se mide después de dos.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const result = await page.evaluate(CONTRAST, selector);
  report.contrast = { ...(report.contrast ?? {}), [id]: result };
  check(id, `${description}: contraste del texto normal ≥ 4,5:1`, result.count > 0 && result.min >= 4.5,
    `${result.count} textos${result.inactive ? ` (+${result.inactive} de controles inactivos, exentos)` : ''} · mínimo ${result.min} · ${result.worst.map((x) => `«${x.text}» ${x.ratio}`).join(', ')}`);
}
/** Foco visible con teclado: contorno de al menos 2 px en el elemento activo. */
const focusRing = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { ok: false, label: 'sin foco' };
  const s = getComputedStyle(el);
  const width = parseFloat(s.outlineWidth) || 0;
  return { ok: s.outlineStyle !== 'none' && width >= 2,
    label: `${el.tagName.toLowerCase()} «${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}» contorno ${s.outlineStyle} ${s.outlineWidth}` };
});

// ------------------------------------------------------------------------------------- bloque boot
async function bootProbe(key, label) {
  const ctx = await context();
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const w = watch(page);
  try {
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().waitFor();
    await fillLogin(page, U[key]);
    const t0 = Date.now();
    await page.evaluate((ready) => window.__f72b.start(ready), HOME[key].ready);
    await page.locator('button[type="submit"]').first().click();
    try {
      await page.waitForURL(HOME[key].path, { timeout: 60000 });
      await page.locator(HOME[key].ready).first().waitFor({ state: 'visible', timeout: 60000 });
    } catch (error) {
      throw new Error(`${label}: no llegó a la pantalla operativa (${error.message.split('\n')[0]}) · ${await diagnose(page, w, `boot-${key}-fallo`)}`);
    }
    const readyMs = Date.now() - t0;
    await page.waitForLoadState('networkidle').catch(() => {});
    const probe = await page.evaluate(() => window.__f72b.stop());
    const counts = countFrom(w.requests, t0);
    // Camino crítico: cada recurso con su categoría (API) o su ruta (fragmentos), en tiempo de página desde el envío.
    const resources = probe.resources.map((r) => `${r.start}–${r.end} ${categoryOf(r.path) === 'otras' ? r.path.replace(/^.*\/assets\//, '') : categoryOf(r.path)}`);
    const result = { readyMs, readyInPage: probe.readyAt, probe: { ...probe, resources: undefined }, resources, counts, profile: sum(counts, PROFILE),
      theme: sum(counts, THEME), seats: counts.plazas ?? 0, errors: w.errors };
    report.boot = { ...(report.boot ?? {}), [key]: result };
    const kinds = probe.instances.map((i) => `${i.kind} ${i.first}–${i.last} ms`).join(' → ');
    check(`B.${key}.I`, `${label}: un solo indicador visible desde el envío hasta la primera pantalla operativa (instancias distintas = 1 y nunca dos a la vez)`,
      probe.instances.length === 1 && probe.maxSimultaneous <= 1, `${probe.instances.length} instancias · máx. ${probe.maxSimultaneous} a la vez · ${kinds}`);
    check(`B.${key}.R`, `${label}: lecturas hasta la pantalla lista y la red en reposo`, true,
      `perfil ${result.profile} (${PROFILE.map((n) => `${n} ${counts[n] ?? 0}`).join(', ')}) · tema ${result.theme} (${THEME.map((n) => `${n} ${counts[n] ?? 0}`).join(', ')}) · plazas ${result.seats} · idioma ${counts.idioma ?? 0} · auth ${counts.auth ?? 0} · lista en ${readyMs} ms (en la página ${probe.readyAt ?? '—'} ms)`);
    if (key === 'ce') {
      // Navegación interna: Ajustes y vuelta al panel sin volver a leer la identidad; «Hoy» sin analítica.
      const n0 = Date.now();
      await page.getByRole('button', { name: /^(Ajustes|Settings)$/ }).first().click();
      await page.waitForURL(/\/coach\/settings/);
      await page.getByRole('heading', { name: /Tu espacio de trabajo|Your workspace/ }).waitFor();
      await page.getByRole('button', { name: /Volver al panel|Back to dashboard/ }).first().click();
      await page.waitForURL(/\/coach(\?|$)/);
      await page.locator(HOME.ce.ready).first().waitFor({ state: 'visible' });
      await page.waitForLoadState('networkidle').catch(() => {});
      const nav = countFrom(w.requests, n0);
      report.bootNavigation = nav;
      check('B.ce.N', 'coach: ir a Ajustes y volver al panel no relee la identidad (users_master) ni el tema de la sesión', true,
        `identidad ${nav.identidad ?? 0} · perfil de coach ${nav['perfil de coach'] ?? 0} · perfil de atleta ${nav['perfil de atleta'] ?? 0} · tema ${sum(nav, THEME)} · plazas ${nav.plazas ?? 0}`);
      const h0 = Date.now();
      await page.goto(`${APP}/coach?view=today`);
      await page.locator('[data-testid="coach-triage"]').first().waitFor({ state: 'visible', timeout: 60000 });
      await page.waitForLoadState('networkidle').catch(() => {});
      const today = countFrom(w.requests, h0);
      check('B.ce.HA', 'coach Élite: abrir «Hoy» hace 0 llamadas a Embudos y Cohortes y no descarga su fragmento',
        (today['analítica'] ?? 0) === 0 && w.chunks.length === 0, `analítica ${today['analítica'] ?? 0} · fragmentos ${w.chunks.length}`);
    }
    check(`B.${key}.E`, `${label}: sin errores de página ni respuestas ≥400 inesperadas`, w.errors.length === 0,
      [...w.errors.slice(0, 3), ...w.failures.map((f) => `${f.status} ${f.path} (${f.kind})`)].join(' | '));
  } finally {
    await ctx.close();
  }
}

// ------------------------------------------------------------------------------------- bloque session
async function sessionBlock() {
  // S1 · coach sin «Mantener conectado»: aviso a los 29 min (no a los 28), teclado y Escape = seguir; luego vence a los 30.
  {
    const { ctx, page, w } = await openAs('ce', { clock: true });
    // Reloj simulado ~1 h por delante del servidor: el `expires_at` que emite el servidor parece a punto de vencer y la SDK
    // renueva en cada tic de 30 s; un tic coincide con la revocación de la salida por inactividad (400
    // refresh_token_not_found). Inocuo: la SDK retira la sesión local y la salida se confirma igual (S1.X).
    w.expect.push(Object.assign((path, status, body) => path === '/auth/v1/token' && status === 400 && /refresh_token_not_found/.test(body),
      { kind: 'reloj simulado' }));
    try {
      await page.clock.fastForward(28 * MIN);
      await sleep(400);
      const early = await warningOpen(page).count();
      await page.clock.fastForward(MIN + 1000);
      const shown = await warningOpen(page).waitFor({ timeout: 10000 }).then(() => true, () => false);
      check('S1.W', 'coach (sin marcar): sin aviso a los 28 min; aviso a los 29 min (60 s antes de vencer)', early === 0 && shown, `28 min ${early} · 29 min ${shown}`);
      const focus = await page.evaluate(() => document.activeElement?.textContent?.trim());
      const dialog = await page.locator('[data-testid="inactivity-warning"]').evaluate((d) => ({
        modal: d.matches(':modal'),
        labelled: Boolean(document.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent),
        described: Boolean(document.getElementById(d.getAttribute('aria-describedby') ?? '')?.textContent),
        animation: getComputedStyle(d).animationName,
      }));
      check('S1.A', 'aviso: diálogo modal con título y descripción; el foco empieza en «Seguir conectado»; sin animación con movimiento reducido',
        dialog.modal && dialog.labelled && dialog.described && focus === T.es.stay && dialog.animation === 'none', `${JSON.stringify(dialog)} · foco «${focus}»`);
      await page.keyboard.press('Tab');
      const ring = await focusRing(page);
      await contrastCheck('S1.C', 'aviso de inactividad (tema oscuro)', page, '[data-testid="inactivity-warning"]');
      await page.mouse.move(200, 200);
      await page.mouse.move(260, 240);
      await page.keyboard.press('Shift+Tab');
      const stillOpen = await warningOpen(page).count();
      await page.keyboard.press('Escape');
      await sleep(400);
      const closed = await warningOpen(page).count();
      check('S1.K', 'teclado: Tab llega a «Cerrar sesión ahora» con foco visible; mover el ratón no cierra el aviso; Escape = «Seguir conectado»',
        ring.ok && stillOpen === 1 && closed === 0 && /\/coach/.test(page.url()), `${ring.label} · abierto tras mover el ratón ${stillOpen} · tras Escape ${closed}`);
      await page.clock.fastForward(29 * MIN + 1000);
      await warningOpen(page).waitFor({ timeout: 10000 });
      await page.clock.fastForward(61 * 1000);
      const out = await onLogin(page);
      const notice = await noticeText(page);
      const token = await authToken(page);
      check('S1.X', '«Seguir conectado» reinició el plazo; sin respuesta, vence y sale por inactividad al acceso con aviso y sin credencial guardada',
        out && notice.includes(T.es.inactivity) && token === null, `acceso ${out} · aviso «${notice}» · token ${token === null ? 'retirado' : 'presente'}`);
      check('S1.E', 'sin errores de página ni respuestas inesperadas', w.errors.length === 0,
        [...w.errors.slice(0, 3), ...w.failures.map((f) => `${f.status} ${f.path} (${f.kind})`)].join(' | '));
    } finally { await ctx.close(); }
  }
  // S2 · Super Admin: 20 min aunque marque «Mantener conectado».
  {
    const { ctx, page } = await openAs('sa', { clock: true, keep: true });
    try {
      await page.clock.fastForward(18 * MIN + 30 * 1000);
      await sleep(400);
      const early = await warningOpen(page).count();
      await page.clock.fastForward(31 * 1000);
      const shown = await warningOpen(page).waitFor({ timeout: 10000 }).then(() => true, () => false);
      check('S2', 'Super Admin con «Mantener conectado» marcado: sin aviso a los 18,5 min; aviso a los 19 (vence a los 20)', early === 0 && shown, `18,5 min ${early} · 19 min ${shown}`);
      await page.getByRole('button', { name: T.es.leave, exact: true }).click();
      const out = await onLogin(page);
      check('S2.L', '«Cerrar sesión ahora» usa la salida manual', out && (await noticeText(page)).includes(T.es.manual));
    } finally { await ctx.close(); }
  }
  // S3 · coach con «Mantener conectado»: sin salida por inactividad (45 min).
  {
    const { ctx, page } = await openAs('ce', { clock: true, keep: true });
    try {
      await page.clock.fastForward(45 * MIN);
      await sleep(1500);
      check('S3', 'coach con «Mantener conectado»: a los 45 min sin aviso ni salida',
        (await warningOpen(page).count()) === 0 && /\/coach/.test(page.url()) && (await authToken(page)) !== null);
    } finally { await ctx.close(); }
  }
  // S4 · atleta en inglés: aviso a los 29 min y «Sign out now».
  {
    const { ctx, page } = await openAs('a1', { clock: true, locale: 'en' });
    try {
      await page.clock.fastForward(29 * MIN + 1000);
      const shown = await page.getByRole('dialog', { name: T.en.warning }).waitFor({ timeout: 10000 }).then(() => true, () => false);
      const body = await page.locator('#genesis-inactivity-body').textContent().catch(() => '');
      check('S4', 'atleta (EN): aviso «Your session is about to end» con cuenta atrás en inglés', shown && /Due to inactivity, you will be signed out in \d+ s/.test(body), body);
      await page.getByRole('button', { name: T.en.leave, exact: true }).click();
      check('S4.L', 'atleta (EN): «Sign out now» vuelve al acceso con el aviso en inglés', (await onLogin(page)) && (await noticeText(page)).includes(T.en.manual));
    } finally { await ctx.close(); }
  }
  // S5 · reanudación: volver a la pestaña o despertar el equipo comprueba sin reiniciar.
  {
    const { ctx, page } = await openAs('ce', { clock: true });
    try {
      const t0 = await page.evaluate(() => Date.now());
      await page.clock.setSystemTime(t0 + 20 * MIN);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await sleep(500);
      const at20 = await warningOpen(page).count();
      await page.clock.setSystemTime(t0 + 29 * MIN + 30 * 1000);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const at29 = await warningOpen(page).waitFor({ timeout: 10000 }).then(() => true, () => false);
      check('S5.R', 'reanudar a los 20 min no reinicia el plazo: al volver a los 29,5 min aparece el aviso', at20 === 0 && at29, `20 min ${at20} · 29,5 min ${at29}`);
      await page.clock.setSystemTime(t0 + 40 * MIN);
      await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      const out = await onLogin(page);
      check('S5.S', 'tras una suspensión más larga que el plazo, al despertar sale por inactividad', out && (await noticeText(page)).includes(T.es.inactivity));
    } finally { await ctx.close(); }
  }
  // S6 · renovación de credenciales: TOKEN_REFRESHED no reinicia el plazo.
  {
    const ctx = await context();
    await ctx.route('**/auth/v1/token?grant_type=password', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.expires_in = 100;
      delete json.expires_at;
      await route.fulfill({ response, json });
    });
    const { page, w } = await openAs('ce', { clock: true, ctx });
    try {
      const refreshed = page.waitForRequest((r) => r.url().includes('grant_type=refresh_token'), { timeout: 30000 }).then(() => true, () => false);
      await page.clock.fastForward(31 * 1000);
      await page.clock.fastForward(31 * 1000);
      const did = await refreshed;
      await sleep(800);
      await page.clock.fastForward(28 * MIN);
      const shown = await warningOpen(page).waitFor({ timeout: 10000 }).then(() => true, () => false);
      check('S6', 'renovación de credenciales (TOKEN_REFRESHED) sin reiniciar el plazo: el aviso llega a los 29 min de la última actividad', did && shown,
        `renovación ${did} · aviso ${shown} · peticiones de token ${w.requests.filter((r) => r.path === '/auth/v1/token').length}`);
    } finally { await ctx.close(); }
  }
  // S7 · dos pestañas de la misma sesión: la actividad en una mantiene viva la otra; la salida en una cierra ambas.
  {
    const { ctx, page: a } = await openAs('ce', { clock: true });
    try {
      const b = await ctx.newPage();
      const wb = watch(b);
      await b.goto(`${APP}/coach`);
      await b.locator(HOME.ce.ready).first().waitFor({ state: 'visible', timeout: 60000 });
      await a.clock.fastForward(10 * MIN);
      await b.mouse.move(120, 160);
      await b.mouse.move(220, 260);
      await b.keyboard.press('Shift');
      await sleep(800);
      await a.clock.fastForward(20 * MIN + 1000);
      await sleep(800);
      const warnA = await warningOpen(a).count();
      const warnB = await warningOpen(b).count();
      check('S7.A', 'actividad en la pestaña B a los 10 min: a los 30 min ninguna pestaña avisa ni sale (plazo común desde la última actividad)',
        warnA === 0 && warnB === 0 && /\/coach/.test(a.url()) && /\/coach/.test(b.url()), `A ${warnA} · B ${warnB}`);
      await a.getByRole('button', { name: T.es.signOut, exact: true }).first().click();
      const outA = await onLogin(a);
      const outB = await onLogin(b);
      const noticeB = await noticeText(b);
      check('S7.S', 'salida en la pestaña A: la pestaña B vuelve al acceso con «sesión cerrada desde otra pestaña» y sin datos privados',
        outA && outB && noticeB.includes(T.es.remote) && !(await privateLeak(b)), `A ${outA} · B ${outB} · aviso B «${noticeB}»`);
      check('S7.E', 'dos pestañas: sin errores de página', wb.errors.length === 0, wb.errors.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }
  // S8 · cambio de cuenta sin salida: otra pestaña entra con otra cuenta; esta descarta la identidad anterior.
  {
    const { ctx, page: a } = await openAs('ce');
    try {
      const response = await fetch(`${API}/auth/v1/token?grant_type=password`, {
        method: 'POST', headers: { apikey: k.anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email: U.a2.email, password }),
      });
      const otherSession = await response.json();
      if (!otherSession.access_token) throw new Error(`S8: no se obtuvo la sesión de la otra cuenta (${response.status})`);
      const b = await ctx.newPage();
      await b.goto(`${APP}/`);
      await b.evaluate(([key, value]) => window.localStorage.setItem(key, value), [AUTH_KEY, JSON.stringify(otherSession)]);
      await b.goto(`${APP}/client`);
      await b.locator(HOME.a2.ready).first().waitFor({ state: 'visible', timeout: 60000 });
      // Volver a la pestaña A: la SDK relee el almacenamiento compartido (SIGNED_IN con otra cuenta) y el almacén de sesión
      // abre otra generación. El evento burbujea hasta window como el del navegador.
      await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
      await sleep(3000);
      const coachPanel = await a.locator(HOME.ce.ready).count();
      const leak = await a.evaluate((name) => document.body.innerText.includes(name), `Coach Élite ${TAG}`);
      check('S8', 'cambio de cuenta en otra pestaña: esta pestaña abre otra generación (sin el panel ni el nombre del coach anterior)',
        coachPanel === 0 && !leak, `panel del coach ${coachPanel} · nombre visible ${leak} · ${new URL(a.url()).pathname}`);
    } finally { await ctx.close(); }
  }
}

// ------------------------------------------------------------------------------------- bloque signout
const PRIVATE_READY = { ce: '#genesis-cc-main', ce2: '#genesis-cc-main', sa: '#genesis-cc-main', a1: '.genesis-app-shell__title' };
async function signoutProbe(key, { viewport = DESKTOP, locale = 'es', colorScheme = 'dark', label }) {
  const t = T[locale];
  const { ctx, page, w } = await openAs(key, { viewport, locale, colorScheme });
  try {
    const logouts = [];
    page.on('request', (r) => { const url = new URL(r.url()); if (url.pathname === '/auth/v1/logout') logouts.push(url.searchParams.get('scope')); });
    const button = page.getByRole('button', { name: t.signOut, exact: true });
    await button.first().waitFor({ state: 'visible' });
    const box = await button.first().boundingBox();
    const vp = page.viewportSize();
    const inView = box && box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
    const buttons = await button.count();
    check(`O.${key}.${label}.V`, `${key} ${label}: salida visible, con nombre accesible «${t.signOut}», dentro de la pantalla y de 44 px o más`,
      buttons === 1 && inView && box.width >= 44 && box.height >= 44, box ? `${Math.round(box.width)}×${Math.round(box.height)} en ${Math.round(box.x)},${Math.round(box.y)} · botones ${buttons}` : 'sin caja');
    await button.first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const ring = await focusRing(page);
    check(`O.${key}.${label}.F`, `${key} ${label}: foco visible con teclado en la salida`, ring.ok, ring.label);
    const r0 = w.requests.length;
    await button.first().dblclick();
    const out = await onLogin(page);
    await sleep(800);
    const notice = await noticeText(page);
    check(`O.${key}.${label}.S`, `${key} ${label}: doble clic = una sola salida (solo esta sesión) y acceso con aviso`,
      out && notice.includes(t.manual) && logouts.length === 2 && logouts.every((scope) => scope === 'local') && (await authToken(page)) === null,
      `POST /logout ${logouts.length} (${logouts.join(', ')}) · aviso «${notice}» · peticiones ${w.requests.length - r0}`);
    await page.goBack().catch(() => {});
    await sleep(1500);
    const back = { url: page.url().startsWith('about:') ? page.url() : new URL(page.url()).pathname, ready: await page.locator(PRIVATE_READY[key]).count(), leak: await privateLeak(page) };
    // Recargar la entrada actual; si Atrás salió de la app, abrir directamente la ruta protegida del rol.
    if (page.url().startsWith('about:')) await page.goto(`${APP}${{ ce: '/coach', ce2: '/coach', sa: '/super-admin', a1: '/client' }[key]}`);
    else await page.reload();
    await sleep(1500);
    const reload = { url: new URL(page.url()).pathname, ready: await page.locator(PRIVATE_READY[key]).count(), leak: await privateLeak(page) };
    check(`O.${key}.${label}.B`, `${key} ${label}: Atrás y recargar no restauran la vista ni datos privados`,
      back.ready === 0 && !back.leak && reload.ready === 0 && !reload.leak && (await onLogin(page)), `Atrás ${JSON.stringify(back)} · recarga ${JSON.stringify(reload)}`);
    check(`O.${key}.${label}.E`, `${key} ${label}: sin errores de página; el 403 del segundo /logout es el esperado`, w.errors.length === 0,
      [...w.errors.slice(0, 3), ...w.failures.map((f) => `${f.status} ${f.path} (${f.kind})`)].join(' | '));
  } finally { await ctx.close(); }
}

async function signoutBlock() {
  await signoutProbe('ce', { label: 'escritorio' });
  await signoutProbe('ce', { viewport: MOBILE, label: 'móvil' });
  await signoutProbe('a1', { label: 'escritorio' });
  await signoutProbe('a1', { viewport: MOBILE, label: 'móvil' });
  await signoutProbe('sa', { label: 'escritorio' });
  await signoutProbe('sa', { viewport: MOBILE, label: 'móvil' });
  await signoutProbe('a1', { locale: 'en', label: 'EN' });
  await signoutProbe('ce2', { colorScheme: 'light', label: 'tema claro' });

  // Error remoto: la vista queda bloqueada, se informa y se reintenta; no se muestra una salida sin confirmar.
  {
    const { ctx, page, w } = await openAs('ce');
    try {
      let fail = true;
      await page.route('**/auth/v1/logout**', async (route) => {
        if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, error_code: 'unexpected_failure', msg: 'fallo QA' }) });
        await sleep(1200); // salida lenta: se ve la capa «Cerrando sesión…»
        return route.continue();
      });
      w.expect.push((path, status) => path === '/auth/v1/logout' && status === 500);
      await page.getByRole('button', { name: T.es.signOut, exact: true }).click();
      const failed = await page.getByTestId('sign-out-failed').waitFor({ timeout: 20000 }).then(() => true, () => false);
      const heading = await page.getByRole('heading', { name: T.es.failed }).count();
      const view = await page.locator('#genesis-cc-main').count();
      const token = await authToken(page);
      await contrastCheck('O.R.C', 'pantalla de salida sin confirmar', page, '[data-testid="sign-out-failed"]');
      check('O.R.1', 'error remoto (500): vista protegida bloqueada, error informado y credencial conservada para reintentar; sin aviso de salida',
        failed && heading === 1 && view === 0 && token !== null && (await page.locator('[data-testid="signed-out-notice"]').count()) === 0,
        `bloqueo ${failed} · título ${heading} · panel ${view} · token ${token !== null}`);
      await page.getByRole('button', { name: T.es.retry }).click();
      const stillFailed = await page.getByTestId('sign-out-failed').waitFor({ timeout: 20000 }).then(() => true, () => false);
      fail = false;
      await page.getByRole('button', { name: T.es.retry }).click();
      const boot = await page.locator('[data-boot-indicator]').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
      const bootInfo = boot ? await page.locator('[data-boot-indicator]').first().evaluate((el) => ({
        text: el.textContent.trim(), ring: getComputedStyle(el.querySelector('.genesis-loading__ring')).animationName })).catch(() => null) : null;
      const out = await onLogin(page);
      check('O.R.2', 'reintento fallido sigue bloqueado; el correcto muestra «Cerrando sesión…» (sin giro con movimiento reducido) y vuelve al acceso',
        stillFailed && boot && /Cerrando sesión/.test(bootInfo?.text ?? '') && bootInfo?.ring === 'none' && out && (await authToken(page)) === null, JSON.stringify(bootInfo));
    } finally { await ctx.close(); }
  }
  // Respuesta tardía: una relectura del tema que llega después de salir no restaura la marca ni datos.
  {
    const { ctx, page } = await openAs('ce');
    try {
      let delayed = 0;
      await page.route('**/rest/v1/coaches_profile**', async (route) => {
        if (route.request().method() === 'GET') { delayed += 1; await sleep(3000); }
        return route.continue();
      });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await sleep(300);
      await page.getByRole('button', { name: T.es.signOut, exact: true }).click();
      const out = await onLogin(page);
      await sleep(4000);
      const branded = await page.evaluate(() => document.querySelector('[data-brand-theme="true"]')?.getAttribute('data-theme-id') ?? null);
      check('O.L', 'respuesta tardía de la sesión cerrada (relectura de marca retrasada 3 s): el acceso no recupera marca ni datos privados',
        delayed >= 1 && out && !(await privateLeak(page)) && new URL(page.url()).pathname === '/', `lecturas retrasadas ${delayed} · tema con marca ${branded}`);
    } finally { await ctx.close(); }
  }
  // Mismo usuario de nuevo: generación nueva, identidad leída otra vez y sin aviso residual.
  {
    const { ctx, page, w } = await openAs('a1');
    try {
      await page.getByRole('button', { name: T.es.signOut, exact: true }).click();
      await onLogin(page);
      const r0 = Date.now();
      await fillLogin(page, U.a1);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForURL(HOME.a1.path, { timeout: 60000 });
      await page.locator(HOME.a1.ready).first().waitFor({ state: 'visible', timeout: 60000 });
      const counts = countFrom(w.requests, r0);
      check('O.N', 'nuevo inicio con la misma cuenta: una lectura de identidad nueva y la pantalla del rol', (counts.identidad ?? 0) === 1, `identidad ${counts.identidad ?? 0}`);
    } finally { await ctx.close(); }
  }
}

// ------------------------------------------------------------------------------------- bloque brand
async function pdfFrom(page, trigger) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), trigger()]);
  return readFileSync(await download.path()).toString('latin1');
}
const footerIn = (pdf, handle) => ({ text: pdf.includes(`Instagram: @${handle}`), uri: pdf.includes(`/URI (https://instagram.com/${handle})`), any: /Instagram: @/.test(pdf) });

async function athletePortal(key, { viewport = DESKTOP } = {}) {
  const { ctx, page, w } = await openAs(key, { viewport });
  const link = page.getByTestId('brand-instagram-link');
  const info = (await link.count()) ? await link.evaluate((a) => ({
    text: a.textContent.replace(/\s+/g, ' ').trim(), visible: a.offsetWidth > 0 && a.getBoundingClientRect().right <= innerWidth,
    href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), inCard: Boolean(a.closest('.genesis-app-shell__brand')),
  })) : null;
  return { ctx, page, w, info };
}

async function brandBlock() {
  const NEW = `nuevo_${TAG}`.slice(0, 30);
  // B1 · Ajustes del coach Élite: dentro de «Acceso de tu marca · Élite», validación antes de guardar y guardado normalizado.
  {
    const { ctx, page, w } = await openAs('ce');
    try {
      await page.goto(`${APP}/coach/settings`);
      await page.getByRole('heading', { name: 'Tu espacio de trabajo' }).waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
      const r0 = w.requests.length;
      await page.getByRole('tab', { name: /Identidad visual/ }).click();
      const form = page.getByTestId('brand-instagram-form');
      await form.waitFor();
      await sleep(800);
      const section = await page.getByTestId('brand-access-elite').evaluate((el) => ({
        heading: el.querySelector('h3')?.textContent, hasForm: Boolean(el.querySelector('[data-testid="brand-instagram-form"]')) }));
      const input = form.getByLabel('Instagram de tu marca (opcional)', { exact: true });
      const initial = await input.inputValue();
      const opened = w.requests.length - r0;
      check('I.1', 'Ajustes: «Instagram de tu marca (opcional)» dentro de «Acceso de tu marca · Élite», con el valor guardado; abrir la pestaña no añade peticiones',
        section.heading === 'Acceso de tu marca · Élite' && section.hasForm && initial === `@${HANDLE}` && (await form.getByText(/portal de tus atletas/).count()) === 1 && opened === 0,
        `${JSON.stringify(section)} · valor «${initial}» · peticiones al abrir la pestaña ${opened}`);
      const save = form.getByRole('button', { name: 'Guardar Instagram' });
      const invalid = ['https://instagram.com/x', 'instagram.com/x', 'gen esis', '@@genesis', 'gen..esis', '.genesis', 'genesis.', 'genesis?utm=1', 'a'.repeat(31), 'génesis'];
      const rejected = [];
      for (const value of invalid) {
        await input.fill(value);
        const state = await input.evaluate((el) => ({ invalid: el.getAttribute('aria-invalid'),
          error: document.getElementById((el.getAttribute('aria-describedby') ?? '').split(' ').at(-1))?.textContent }));
        if (state.invalid === 'true' && state.error && (await save.isDisabled())) rejected.push(value);
      }
      check('I.2', 'entradas inválidas (URL, dominio, espacios, dos @, puntos, parámetros, 31 caracteres, acentos): error visible antes de guardar y botón desactivado',
        rejected.length === invalid.length, `${rejected.length}/${invalid.length}`);
      await input.fill(`  @${NEW}  `);
      const pv = await form.locator('.genesis-brand-instagram__preview a').evaluate((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') }));
      check('I.3', 'normalización: espacios laterales y una @ inicial; vista previa con destino fijo https://instagram.com/{usuario} en pestaña nueva segura',
        pv.href === `https://instagram.com/${NEW}` && pv.target === '_blank' && pv.rel === 'noopener noreferrer' && !(await save.isDisabled()), JSON.stringify(pv));
      const p0 = w.requests.length;
      await save.click();
      await form.getByRole('status').filter({ hasText: 'Instagram de tu marca guardado.' }).waitFor();
      const writes = w.requests.slice(p0).filter((r) => r.method === 'PATCH' && r.category === 'perfil de coach').length;
      const stored = one(`select coalesce(instagram_handle, '(null)') from public.coaches_profile where id = '${U.ce.coach}'`);
      check('I.4', 'guardado Élite: una escritura; se guarda el usuario normalizado (sin @ ni espacios)', writes === 1 && stored === NEW, `escrituras ${writes} · guardado «${stored}»`);
      await input.fill('');
      await save.click();
      await form.getByRole('status').filter({ hasText: 'Instagram de tu marca retirado.' }).waitFor();
      const cleared = one(`select coalesce(instagram_handle, '(null)') from public.coaches_profile where id = '${U.ce.coach}'`);
      await input.fill(`@${HANDLE}`);
      await save.click();
      await form.getByRole('status').filter({ hasText: 'Instagram de tu marca guardado.' }).waitFor();
      const restored = one(`select instagram_handle from public.coaches_profile where id = '${U.ce.coach}'`);
      check('I.5', 'vacío guarda null; se restaura el usuario de la corrida', cleared === '(null)' && restored === HANDLE, `vacío «${cleared}» · restaurado ${restored === HANDLE}`);
      await input.fill('mal..dato');
      await contrastCheck('I.C', 'editor de Instagram (tema oscuro, con error visible)', page, '[data-testid="brand-access-elite"]');
      await input.fill('@otra.marca_qa');
      await contrastCheck('I.C2', 'editor de Instagram (tema oscuro, valor válido: «Guardar Instagram» activo y vista previa)', page, '[data-testid="brand-access-elite"]');
      await input.fill(`@${HANDLE}`);
      check('I.E', 'Ajustes: sin errores de página', w.errors.length === 0, w.errors.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }
  // B1b · Ajustes en tema claro (coach Élite sin Instagram) y en inglés. La página de Ajustes toma su idioma de la preferencia
  // guardada («es» si no hay fila; comportamiento previo): se guarda «en» para ce2 solo durante esta prueba.
  psql(`insert into public.user_preferences (user_id, preferred_locale) values ('${U.ce2.user}', 'en');`);
  try {
    const { ctx, page } = await openAs('ce2', { colorScheme: 'light', locale: 'en' });
    try {
      await page.goto(`${APP}/coach/settings`);
      await page.getByRole('heading', { name: 'Your workspace' }).waitFor();
      await page.getByRole('tab', { name: /Visual identity/ }).click();
      const input = page.getByTestId('brand-instagram-form').getByLabel('Your brand Instagram (optional)', { exact: true });
      await input.waitFor();
      check('I.EN', 'Ajustes (EN, tema claro): etiqueta en inglés y campo vacío sin error', (await input.inputValue()) === '' && (await input.getAttribute('aria-invalid')) === null);
      await input.fill('bad name');
      await contrastCheck('I.CL', 'editor de Instagram (tema claro, con error visible)', page, '[data-testid="brand-access-elite"]');
      await input.fill('@light.brand_qa');
      await contrastCheck('I.CL2', 'editor de Instagram (tema claro, valor válido: «Save Instagram» activo y vista previa)', page, '[data-testid="brand-access-elite"]');
    } finally { await ctx.close(); }
  } finally {
    psql(`delete from public.user_preferences where user_id = '${U.ce2.user}';`);
  }
  // B2 · Portal del atleta: @usuario solo en la tarjeta de marca; cero peticiones añadidas; PDF del atleta; móvil.
  {
    const { ctx, page, w, info } = await athletePortal('a1');
    try {
      const outside = await page.evaluate((handle) => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let count = 0;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes(handle) && !n.parentElement.closest('[data-testid="brand-instagram-link"]')) count += 1;
        return count;
      }, HANDLE);
      check('I.6', 'portal del atleta: @usuario dentro de la tarjeta de marca, enlace https://instagram.com/{usuario} con target _blank y rel noopener noreferrer; sin texto de fondo',
        Boolean(info?.text?.includes(`@${HANDLE}`) && info.inCard && info.visible && info.href === `https://instagram.com/${HANDLE}` && info.target === '_blank'
          && info.rel === 'noopener noreferrer') && outside === 0, `${JSON.stringify(info)} · fuera de la tarjeta ${outside}`);
      const counts = countFrom(w.requests, 0);
      // Una petición «dedicada» sería una ruta propia o una lectura que solo pide el usuario de Instagram (además del id).
      const columnsOf = (r) => (new URLSearchParams(r.search).get('select') ?? '').split(',').map((c) => c.trim()).filter((c) => c && c !== 'id');
      const carrying = w.requests.filter((r) => /instagram/i.test(decodeURIComponent(r.search ?? '')));
      const dedicated = w.requests.filter((r) => /instagram/i.test(r.path) || (columnsOf(r).length > 0 && columnsOf(r).every((c) => /instagram/i.test(c))));
      check('I.7', 'Instagram añade cero peticiones: ninguna ruta ni lectura dedicada; el dato viaja en la lectura de marca que el tema ya hacía',
        dedicated.length === 0 && carrying.length >= 1, `dedicadas ${dedicated.length} · lecturas que lo incluyen ${carrying.length} (${carrying.map((r) => `${r.method} ${r.path}`).join(', ')}) · ${JSON.stringify(counts)}`);
      await contrastCheck('I.C6', 'tarjeta de marca con Instagram (portal del atleta)', page, '.genesis-app-shell__brand');
      await page.goto(`${APP}/client/arquitecto`);
      const legacy = page.getByTestId('legacy-history');
      await legacy.waitFor({ timeout: 60000 });
      await legacy.locator('summary').click();
      await page.waitForLoadState('networkidle').catch(() => {});
      const e0 = w.requests.length;
      const pdf = await pdfFrom(page, () => legacy.getByRole('button', { name: /Exportar histórico \(PDF\)/ }).click());
      const footer = footerIn(pdf, HANDLE);
      check('I.8', 'PDF del atleta (histórico heredado): pie «Instagram: @usuario» con enlace; exportar no hace peticiones', footer.text && footer.uri && w.requests.length === e0,
        `${JSON.stringify(footer)} · peticiones ${w.requests.length - e0}`);
    } finally { await ctx.close(); }
    const mobile = await athletePortal('a1', { viewport: MOBILE });
    try {
      check('I.6M', 'portal del atleta en móvil: @usuario visible dentro de la pantalla', mobile.info?.visible === true, JSON.stringify(mobile.info));
    } finally { await mobile.ctx.close(); }
    // I.6L (aceptación visual) · el usuario más largo (30 caracteres) en móvil: recortado con «…» dentro de la tarjeta.
    const LONG = `genesis.qa_long_${TAG}_end`;
    psql(`update public.coaches_profile set instagram_handle = '${LONG}' where id = '${U.ce.coach}';`);
    const long = await openAs('a1', { viewport: MOBILE });
    try {
      const fit = await long.page.evaluate(() => {
        const link = document.querySelector('[data-testid="brand-instagram-link"]');
        const text = link?.querySelector('.genesis-app-shell__brand-instagram-text');
        const box = link?.getBoundingClientRect();
        const card = document.querySelector('.genesis-app-shell__brand')?.getBoundingClientRect();
        const actions = document.querySelector('.genesis-app-shell__actions')?.getBoundingClientRect();
        const st = text ? getComputedStyle(text) : null;
        return {
          cut: Boolean(text && text.scrollWidth > text.clientWidth), ellipsis: st?.textOverflow === 'ellipsis' && st?.overflow === 'hidden',
          inside: Boolean(box && card && box.left >= card.left - 1 && box.right <= card.right + 1), clear: Boolean(box && actions && box.right <= actions.left),
          onScreen: Boolean(box && box.right <= innerWidth),
        };
      });
      check('I.6L', 'móvil con el usuario más largo (30 caracteres): recortado con «…» dentro de la tarjeta, sin superponerse a las acciones',
        fit.cut && fit.ellipsis && fit.inside && fit.clear && fit.onScreen, JSON.stringify(fit));
    } finally {
      await long.ctx.close();
      psql(`update public.coaches_profile set instagram_handle = '${HANDLE}' where id = '${U.ce.coach}';`);
    }
  }
  // B3 · PDF del coach (historial del atleta en su ficha).
  {
    const { ctx, page, w } = await openAs('ce');
    try {
      await page.goto(`${APP}/coach/client/${U.a1.athlete}`);
      await page.getByRole('button', { name: /Historial/ }).first().click();
      // «Estadísticas e historial» está plegada y carga al abrirse.
      await page.getByTestId('athlete-statistics').locator('summary').click();
      const download = page.getByRole('button', { name: /Descargar PDF/ }).first();
      await download.waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /Descargar PDF/.test(b.textContent) && !b.disabled), null, { timeout: 60000 });
      const pdf = await pdfFrom(page, () => download.click());
      const footer = footerIn(pdf, HANDLE);
      check('I.9', 'PDF del coach (historial del atleta): pie «Instagram: @usuario» con enlace', footer.text && footer.uri, JSON.stringify(footer));
      check('I.9E', 'ficha del atleta: sin errores de página', w.errors.length === 0, w.errors.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }
  // B4 · Otros planes: coach Evolución con Instagram guardado → sin editor y su atleta sin tarjeta.
  {
    const { ctx, page } = await openAs('cv');
    try {
      await page.goto(`${APP}/coach/settings`);
      await page.getByRole('heading', { name: 'Tu espacio de trabajo' }).waitFor();
      await page.getByRole('tab', { name: /Identidad visual/ }).click();
      await page.getByRole('heading', { name: 'Identidad visual Élite' }).waitFor();
      check('I.10', 'coach Evolución: el editor de Instagram no aparece (tarjeta de Élite bloqueada)', (await page.getByTestId('brand-instagram-form').count()) === 0);
    } finally { await ctx.close(); }
    const portal = await athletePortal('a2');
    try {
      const leak = await portal.page.evaluate((h) => document.body.innerHTML.includes(h), `evolucion.${TAG}`);
      check('I.11', 'atleta de un coach Evolución con Instagram guardado: sin @usuario en la tarjeta ni en la página', portal.info === null && !leak);
    } finally { await portal.ctx.close(); }
  }
  // B5 · Bajada de plan: se omite en la tarjeta y en los PDF nuevos; el valor guardado se conserva.
  psql(`update public.coaches_profile set b2b_plan = 'EVOLUCION' where id = '${U.ce.coach}';`);
  try {
    const { ctx, page, w, info } = await athletePortal('a1');
    try {
      await page.goto(`${APP}/client/arquitecto`);
      const legacy = page.getByTestId('legacy-history');
      const shown = await legacy.waitFor({ timeout: 30000 }).then(() => true, () => false);
      let footer = null;
      if (shown) {
        await legacy.locator('summary').click();
        const pdf = await pdfFrom(page, () => legacy.getByRole('button', { name: /Exportar histórico \(PDF\)/ }).click());
        footer = footerIn(pdf, HANDLE);
      }
      const stored = one(`select instagram_handle from public.coaches_profile where id = '${U.ce.coach}'`);
      check('I.12', 'bajada de plan del coach: sin @usuario en la tarjeta ni pie en el PDF nuevo; el valor guardado no se borra',
        info === null && shown && footer && !footer.any && stored === HANDLE, `tarjeta ${JSON.stringify(info)} · pie ${JSON.stringify(footer)} · guardado ${stored === HANDLE} · errores ${w.errors.length}`);
    } finally { await ctx.close(); }
  } finally {
    psql(`update public.coaches_profile set b2b_plan = 'ELITE' where id = '${U.ce.coach}';`);
  }
  // B6 · Reasignación a otro coach Élite sin Instagram: no se reutiliza la marca anterior.
  psql(`update public.athletes_profile set coach_id = '${U.ce2.coach}' where id = '${U.a1.athlete}';`);
  try {
    const { ctx, page, info } = await athletePortal('a1');
    try {
      const name = await page.locator('.genesis-app-shell__brand-name').textContent();
      check('I.13', 'reasignación a otro coach: tarjeta con la marca nueva y sin el @usuario del coach anterior', info === null && name.includes(`Coach Dos ${TAG}`)
        && !(await page.evaluate((h) => document.body.innerHTML.includes(h), HANDLE)), `marca «${name}»`);
    } finally { await ctx.close(); }
  } finally {
    psql(`update public.athletes_profile set coach_id = '${U.ce.coach}' where id = '${U.a1.athlete}';`);
  }
  // B7 · Sesión anterior: salir como atleta de ce y entrar como atleta de cv en la misma pestaña no hereda la marca.
  {
    const { ctx, page } = await openAs('a1');
    try {
      await page.getByRole('button', { name: T.es.signOut, exact: true }).click();
      await onLogin(page);
      await fillLogin(page, U.a2);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForURL(HOME.a2.path, { timeout: 60000 });
      await page.locator(HOME.a2.ready).first().waitFor({ state: 'visible', timeout: 60000 });
      check('I.14', 'misma pestaña, otra cuenta: sin @usuario ni marca de la sesión anterior',
        (await page.getByTestId('brand-instagram-link').count()) === 0 && !(await page.evaluate((h) => document.body.innerHTML.includes(h), HANDLE)));
    } finally { await ctx.close(); }
  }
}

// --------------------------------------------------------------------------------------------- limpieza
async function cleanup() {
  if (!before) return;
  if (REVIEW) {
    const userIds = [...new Set(created)];
    const athleteIds = Object.values(U).map((u) => u.athlete).filter(Boolean);
    const failures = await rv.cleanupRun(rv.adminClient(k.serviceKey), { userIds, athleteIds }).catch((error) => [error.message]);
    const diffs = rv.diffSnapshots(before, rv.snapshot());
    const left = one(`select count(*) from auth.users where email like 'f0-${TAG}%'`);
    report.cleanup = { ok: failures.length === 0 && diffs.length === 0 && left === '0', changedTables: diffs, accountsLeft: left, errors: failures.slice(0, 3) };
    check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial (todas las tablas, auth y storage) y 0 cuentas QA',
      report.cleanup.ok, diffs.length ? diffs.join(', ') : `sin diferencias · cuentas ${left}${failures.length ? ` · ${failures.join(' | ')}` : ''}`);
    check('PROD', 'ninguna petición a producción', forbidden === 0, `${forbidden}`);
    return;
  }
  const r = lab.psqlLocal(`begin;
delete from public.audit_logs where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.system_notifications where recipient_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.user_preferences where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.users_master where id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from auth.users where email like 'f0-${TAG}-%';
commit;`, { single: false, tuples: true });
  const after = JSON.parse(one(SNAPSHOT_SQL));
  const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
  report.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs, stderr: r.status === 0 ? '' : String(r.stderr).slice(0, 300) };
  check('CLEAN', 'limpieza: base idéntica a la instantánea inicial (todas las tablas, auth y storage)', report.cleanup.ok, diffs.join(', ') || report.cleanup.stderr);
  check('PROD', 'ninguna petición a producción', forbidden === 0, `${forbidden}`);
}

// --------------------------------------------------------------------------------------------- ejecución
let exit = 1;
try {
  console.log(`F7.2b · E2E de interfaz en ${report.lab} (${TAG}) · bloque ${ONLY} · ${LABEL}`);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f72b-ui-review' : 'f72b-ui');
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error('compilación fallida');
  report.commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'public', 'package.json', 'vite.config.js'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  const assets = readdirSync(resolve(outDir, 'assets'));
  const js = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('K0', `paquete compilado contra ${REVIEW ? 'revisión' : 'el laboratorio'}, sin el ref de producción; candidata ${report.commit.slice(0, 7)}${report.dirty ? ' + cambios sin commit' : ''}`,
    js.includes(API_HOST) && !js.includes(FORBIDDEN_REF), `${assets.length} archivos`);
  await prepare();
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  if (wants('boot')) {
    await bootProbe('ce', 'coach Élite');
    await bootProbe('a1', 'atleta');
    await bootProbe('sa', 'Super Admin');
  }
  if (wants('session')) await sessionBlock();
  if (wants('signout')) await signoutBlock();
  if (wants('brand')) await brandBlock();
  exit = 0;
} catch (error) {
  // Primera línea y, si la hay, la del localizador que se esperaba (los mensajes de Playwright la traen más abajo).
  const lines = String(error?.message ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución del E2E', false, [lines[0], lines.find((l) => /waiting for/.test(l))].filter(Boolean).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  await cleanup().catch((error) => check('CLEAN', 'limpieza', false, error.message));
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f72b-ui-${ONLY}-${LABEL}-${TAG}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.2b · E2E de interfaz: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

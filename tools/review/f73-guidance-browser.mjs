// F7.3 de diciembre · E2E de INTERFAZ de recorridos guiados, Ayuda (Playbook), Modo Ejemplo y barra lateral del Command Center,
// en el laboratorio Docker genesis-f7 o, con --target review, contra genesis-f5-review (tmavvpogmyhecocmhrtz) desde localhost.
// Nunca producción.
//   GENESIS_LAB=genesis-f7 node tools/review/f73-guidance-browser.mjs [--only sidebar|tours|demo|help] [--label base]
//   GENESIS_LAB=genesis-f7 node tools/review/with-review-keys.mjs tools/review/f73-guidance-browser.mjs --target review
// El paquete de ESTA copia se compila con vite build contra el destino (compuertas apagadas: escritura v2 de Trainer Pro
// apagada) y se sirve con vite preview en 127.0.0.1; la candidata se identifica por el commit (HEAD) y el árbol limpio.
// Requiere `npm i --no-save playwright-core@1.65.0` y Chrome.
// Bloques:
//   sidebar  firma «Tecnología GENESIS OS» frente a ES/EN y «Cerrar sesión»: 1280×720, 1366×768 y 1440×900, barra expandida y
//            contraída, claro y oscuro; geometría, visibilidad y clic con ratón y teclado; acceso móvil a idioma y salida.
//   tours    los siete perfiles (Super Admin, coach Ignición/Evolución/Élite, atleta Ignición/Evolución/Élite) en escritorio y
//            móvil, ES/EN, claro/oscuro: inicio voluntario, contador, Anterior/Siguiente/Saltar, Escape, foco de vuelta,
//            registro por cuenta y perfil, repetir desde Ayuda, paso ausente, control deshabilitado, historial y desmontaje,
//            cambio de cuenta, teclado, lector de pantalla y movimiento reducido.
//   demo     Modo Ejemplo del coach por plan: entrada desde el estado vacío y desde Ayuda, aviso permanente, acciones
//            bloqueadas, memoria, exportación de ejemplo, salida por el camino habitual, recarga, salida de sesión real,
//            error de carga real (nunca un vacío engañoso) y prueba de red (0 rutas de datos reales en la demo) separada del
//            tráfico de autenticación y del refresco de marca; «Hoy» real con su patrón de lectura y 0 llamadas a analítica;
//            inactividad real durante la demo y vaciado del búfer del socket de la vista real con el socket retenido (D.17).
//   help     guías por rol, plan, apps y compuertas (atleta no elegible para Women's, escritura v2 apagada), foco y contraste.
// Cuentas sintéticas f0-f73<corrida>-*@example.test con contraseña aleatoria en memoria. Limpieza en `finally`: la base debe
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
if (!['all', 'sidebar', 'tours', 'demo', 'help'].includes(ONLY)) throw new Error('--only admite sidebar, tours, demo o help');
const LABEL = arg('--label') ?? 'candidate';
const wants = (block) => ONLY === 'all' || ONLY === block;
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const PORT = REVIEW ? 5309 : 5308;
const APP = `http://127.0.0.1:${PORT}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f73/ui-review' : '.lab/f73/ui');
mkdirSync(OUT, { recursive: true });
const rk = REVIEW ? rv.reviewKeys() : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TAG = `f73${randomBytes(3).toString('hex')}`;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 700) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(9)} ${description}${detail ? ` · ${String(detail).slice(0, 300)}` : ''}`);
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
// sa: Super Admin · ci: coach Ignición SIN atletas (estado vacío) · cv: coach Evolución con ai (Ignición, sin programa: apps
// deshabilitadas) y av (Evolución, programa activo) · ce: coach Élite con aef (Élite, mujer: elegible para Women's) y aem
// (Élite, hombre: no elegible), ambos con programa activo.
const KEYS = ['sa', 'ci', 'cv', 'ce', 'ai', 'av', 'aef', 'aem'];
const COACH_KEYS = ['sa', 'ci', 'cv', 'ce'];
const U = {};

function setupSql() {
  const harness = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  return `${harness}
do $setup$
declare sa uuid; ci uuid; cv uuid; ce uuid; ai uuid; av uuid; aef uuid; aem uuid;
begin
  sa := pg_temp.f0_super_admin('${TAG}-sa');
  ci := pg_temp.f0_coach('IGNICION', '${TAG}-ci');
  cv := pg_temp.f0_coach('EVOLUCION', '${TAG}-cv');
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  update public.coaches_profile set full_name = 'Coach Ignicion QA' where user_id = ci;
  update public.coaches_profile set full_name = 'Coach Evolucion QA' where user_id = cv;
  update public.coaches_profile set full_name = 'Coach Elite QA', theme_id = 'dark' where user_id = ce;
  ai := pg_temp.f0_athlete(cv, 'IGNICION', '${TAG}-ai');
  av := pg_temp.f0_athlete(cv, 'EVOLUCION', '${TAG}-av');
  aef := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-aef', 'FEMALE');
  aem := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-aem');
  update public.athletes_profile set full_name = 'Atleta Ignicion QA' where id = ai;
  update public.athletes_profile set full_name = 'Atleta Evolucion QA' where id = av;
  update public.athletes_profile set full_name = 'Atleta Elite Ana QA' where id = aef;
  update public.athletes_profile set full_name = 'Atleta Elite Beto QA' where id = aem;
  perform pg_temp.f0_seat(av);
  perform pg_temp.f0_seat(aef);
  perform pg_temp.f0_seat(aem);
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
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, KEYS.map((key) => ({ key, type: COACH_KEYS.includes(key) ? 'COACH' : 'ATHLETE' })), created, password);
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
  const seats = one(`select count(*) from public.athlete_programs where athlete_id in ('${U.av.athlete}', '${U.aef.athlete}', '${U.aem.athlete}') and status = 'ACTIVE'`);
  check('SETUP', 'Super Admin, coaches Ignición (sin atletas), Evolución y Élite, y cuatro atletas (Ignición sin programa; Evolución, Élite mujer y Élite hombre con programa)',
    Object.keys(U).length === KEYS.length && seats === '3', `programas activos ${seats}`);
}
const setCoachTheme = (themeId) => psql(`update public.coaches_profile set theme_id = '${themeId}' where id = '${U.ce.coach}';`);
const resetLocalePreference = (key) => psql(`delete from public.user_preferences where user_id = '${U[key].user}';`);

// --------------------------------------------------------------------------------------------- red
// Tráfico de la app a la API del destino, por familias. «marca (fondo)» son exactamente las lecturas de ThemeContext (al
// enfocar, al volver a la pestaña y cada 60 s); «auth» la sesión. Todo lo demás son rutas de datos.
const BRAND_BG = (path, search) => (/\/rest\/v1\/coaches_profile$/.test(path) && /select=id%2Cfull_name%2Cb2b_plan%2Ctheme_id/.test(search))
  || (/\/rest\/v1\/athletes_profile$/.test(path) && /^\?select=coach_id&/.test(search))
  || /\/rest\/v1\/super_admin_settings$/.test(path)
  || /\/rpc\/genesis_platform_signature$/.test(path)
  || /\/rpc\/genesis_coach_shortcut$/.test(path);
const familyOf = (path, search) => (/^\/auth\/v1\//.test(path) ? 'auth' : BRAND_BG(path, search) ? 'marca (fondo)' : 'datos');

let browser = null;
let server = null;
let forbidden = 0;
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, tag: TAG, label: LABEL, only: ONLY };

async function context({ viewport = DESKTOP, locale = 'es', motion = 'reduce', adminTheme = null } = {}) {
  const ctx = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City',
    reducedMotion: motion, hasTouch: viewport.width < 600, acceptDownloads: true });
  await ctx.addInitScript(([loc, theme]) => {
    window.localStorage.setItem('genesis.preferred-locale', loc);
    if (theme) window.localStorage.setItem('genesis_admin_theme', theme);
  }, [locale, adminTheme]);
  // Registro en la página de cada llamada (fetch y envío por WebSocket) con el estado de la demo en ese instante. Sirve para
  // atribuir las peticiones de la ventana de la demo (D.5, D.10, D.12): la vista real puede emitir una lectura justo antes de
  // que la demo se monte (p. ej., el centro de avisos al quedar suscrito); con la demo montada no debe salir ninguna.
  await ctx.addInitScript(() => {
    const demoMounted = () => Boolean(document.querySelector('[data-testid="demo-banner"]'));
    const calls = [];
    Object.defineProperty(window, '__genesisCalls', { value: calls });
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      try {
        const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
        const url = new URL(raw, window.location.href);
        const method = String(init?.method ?? (typeof input === 'object' && input?.method) ?? 'GET').toUpperCase();
        calls.push({ kind: 'fetch', at: Date.now(), method, host: url.host, path: url.pathname, search: url.search, demo: demoMounted() });
      } catch { /* sin registro: la llamada sigue igual */ }
      return originalFetch(input, init);
    };
    const originalSend = window.WebSocket.prototype.send;
    window.WebSocket.prototype.send = function send(data) {
      try {
        let event = 'binario';
        let topic = null;
        let joinRef = null;
        let ref = null;
        if (typeof data === 'string') {
          const msg = JSON.parse(data);
          [joinRef, ref, topic, event] = Array.isArray(msg) ? msg : [msg.join_ref ?? null, msg.ref ?? null, msg.topic ?? null, msg.event ?? null];
        }
        calls.push({ kind: 'ws', at: Date.now(), event, topic, joinRef, ref, demo: demoMounted() });
      } catch { /* sin registro: el envío sigue igual */ }
      return originalSend.call(this, data);
    };
  });
  await ctx.route('**/*', (route) => {
    if (route.request().url().includes(FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  return ctx;
}

// Respuestas ≥400 esperadas: 403 session_not_found del segundo POST /logout (diseño); en Docker, 404 de la función Edge del
// atleta y 401 PGRST303 del reloj del contenedor. `w.expect` admite fallos inyectados por una prueba concreta.
const ENV_FAILURE = (path, status, body) => (!REVIEW && path.startsWith('/functions/v1/') && status === 404)
  || (!REVIEW && status === 401 && /PGRST303|JWT issued at future/i.test(body));
const DESIGN_FAILURE = (path, status, body) => path === '/auth/v1/logout' && status === 403 && /session_not_found/i.test(body);

/** Evento y tema de un mensaje de Realtime (protocolo 2.0.0: [join_ref, ref, topic, event, payload]; 1.0.0: objeto). */
const realtimeFrame = (payload) => {
  try {
    const msg = JSON.parse(typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8'));
    return Array.isArray(msg) ? { topic: msg[2] ?? null, event: msg[3] ?? null } : { topic: msg.topic ?? null, event: msg.event ?? null };
  } catch {
    return { topic: null, event: 'binario' };
  }
};
// Mensajes de transporte (no suscriben ni piden datos): latido, salida de un canal ya existente y renovación del token.
const REALTIME_TRANSPORT = new Set(['heartbeat', 'phx_leave', 'access_token']);

function watch(page) {
  const errors = [];
  const requests = [];
  const sockets = [];
  const failures = [];
  const expect = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' || /^Failed to load resource/.test(m.text())) return;
    if (/realtime\/v1\/websocket|CHANNEL_ERROR|status of 503|PGRST303|JWT issued at future|athlete boundary/i.test(m.text())) return;
    if (!REVIEW && /AthleteBoundaryError/.test(m.text())) return;
    if (expect.some((rule) => rule.console?.test(m.text()))) return;
    errors.push(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  // Tiempo real: cada socket con los mensajes que ENVÍA (evento y tema) y si llegó a recibir algo (conectado).
  page.on('websocket', (ws) => {
    const url = new URL(ws.url());
    const entry = { at: Date.now(), path: url.pathname, sent: [], received: 0 };
    sockets.push(entry);
    ws.on('framesent', (frame) => entry.sent.push({ at: Date.now(), ...realtimeFrame(frame.payload) }));
    ws.on('framereceived', () => { entry.received += 1; });
  });
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.host !== API_HOST) return;
    let action = null;
    if (/\/rpc\//.test(url.pathname)) { try { action = JSON.parse(r.postData() || '{}').p_action ?? null; } catch { action = null; } }
    requests.push({ at: Date.now(), method: r.method(), type: r.resourceType(), path: url.pathname, search: url.search, action, family: familyOf(url.pathname, url.search) });
  });
  page.on('response', async (r) => {
    const url = new URL(r.url());
    const status = r.status();
    if (status < 400 || (url.host !== API_HOST && url.host !== new URL(APP).host)) return;
    let body = '';
    try { body = (await r.text()).slice(0, 300); } catch { /* sin cuerpo */ }
    const entry = { status, method: r.request().method(), path: url.pathname };
    if (DESIGN_FAILURE(url.pathname, status, body)) { failures.push({ ...entry, kind: 'diseño' }); return; }
    if (ENV_FAILURE(url.pathname, status, body)) { failures.push({ ...entry, kind: 'entorno Docker' }); return; }
    const expected = expect.find((rule) => rule.http?.(url.pathname, status, body));
    if (expected) { failures.push({ ...entry, kind: expected.kind ?? 'inyectado' }); return; }
    errors.push(`${status} ${entry.method} ${url.pathname}`);
  });
  page.on('dialog', (d) => { errors.push(`diálogo: ${d.message().slice(0, 160)}`); d.dismiss().catch(() => {}); });
  return { errors, requests, sockets, failures, expect };
}

async function diagnose(page, w, name) {
  await page.screenshot({ path: resolve(OUT, `${name}.png`) }).catch(() => {});
  return `url ${new URL(page.url()).pathname} · errores: ${w.errors.slice(0, 3).join(' | ') || 'ninguno'}`;
}

const HOME = {
  sa: { path: /\/super-admin(\?|$)/, ready: '#genesis-cc-main' },
  ci: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  cv: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  ce: { path: /\/coach(\?|$)/, ready: '#genesis-cc-main' },
  ai: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
  av: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
  aef: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
  aem: { path: /\/client(\?|$)/, ready: '.genesis-app-shell__title' },
};

async function login(page, w, key) {
  await page.locator('input[type="email"]').first().waitFor();
  const start = w.failures.length;
  for (let attempt = 1; ; attempt += 1) {
    await page.locator('input[type="email"]').first().fill(U[key].email);
    await page.locator('input[type="password"]').first().fill(password);
    const f0 = w.failures.length;
    await page.locator('button[type="submit"]').first().click();
    try {
      await page.waitForURL(HOME[key].path, { timeout: attempt === 1 && !REVIEW ? 20000 : 60000 });
      await page.locator(HOME[key].ready).first().waitFor({ state: 'visible', timeout: 60000 });
      // Docker: si el acceso recibió el 401 PGRST303 del reloj del contenedor, su aviso no es un error de la app.
      if (!REVIEW && w.failures.slice(start).some((f) => f.kind === 'entorno Docker' && f.status === 401)) {
        await sleep(300);
        w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/^diálogo: Error: No pudimos validar tu cuenta/.test(e)));
      }
      return;
    } catch (error) {
      const env = !REVIEW && attempt === 1 && w.failures.slice(f0).some((f) => f.kind === 'entorno Docker' && f.status === 401);
      if (!env) throw new Error(`${key}: no llegó a su pantalla (${error.message.split('\n')[0]}) · ${await diagnose(page, w, `login-${key}-fallo`)}`);
      report.envRetries = (report.envRetries ?? 0) + 1;
      w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/^diálogo: Error: No pudimos validar tu cuenta/.test(e)));
    }
  }
}

async function openAs(key, opts = {}) {
  const ctx = opts.ctx ?? await context(opts);
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const w = watch(page);
  if (opts.beforeLogin) await opts.beforeLogin(page, w);
  await page.goto(`${APP}/`);
  await login(page, w, key);
  return { ctx, page, w };
}

const L = {
  es: { help: 'Ayuda', signOut: 'Cerrar sesión', counter: (c, t) => `Paso ${c} de ${t}`, next: 'Siguiente', finish: 'Terminar', repeat: 'Repetir recorrido',
    start: 'Iniciar recorrido', banner: 'Modo demostración · Datos ficticios', disabled: 'Acción deshabilitada en modo ejemplo', language: 'Idioma',
    loadError: 'No se pudo cargar tu roster.', invite: 'Invitación al recorrido guiado', commandCenter: 'Centro de Control', skipped: 'Saltaste este recorrido' },
  en: { help: 'Help', signOut: 'Sign out', counter: (c, t) => `Step ${c} of ${t}`, next: 'Next', finish: 'Finish', repeat: 'Repeat tour',
    start: 'Start tour', banner: 'Demo mode · Fictional data', disabled: 'Action disabled in example mode', language: 'Language',
    loadError: 'Your roster could not be loaded.', invite: 'Guided tour invitation', commandCenter: 'Command Center', skipped: 'You skipped this tour' },
};

const RECORDS = () => Object.keys(window.localStorage).filter((key) => key.startsWith('genesis.guide.tour.v1.'))
  .map((key) => ({ key, value: window.localStorage.getItem(key) }));
const frames = (page, n = 2) => page.evaluate((count) => new Promise((done) => {
  let left = count;
  const tick = () => { left -= 1; if (left <= 0) done(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

/** Estado del recorrido abierto: paso, posición, destino resaltado, botones y foco. */
const TOUR_STATE = () => {
  const dialog = document.querySelector('[data-testid="guided-tour"]');
  if (!dialog || !dialog.open) return null;
  const card = dialog.querySelector('.genesis-tour__card');
  const r = card.getBoundingClientRect();
  const active = document.activeElement;
  return {
    step: dialog.dataset.step, index: Number(dialog.dataset.index), total: Number(dialog.dataset.total), target: dialog.dataset.target,
    counter: dialog.querySelector('[data-testid="tour-counter"]')?.textContent ?? '',
    title: dialog.querySelector('#genesis-tour-title')?.textContent ?? '',
    body: dialog.querySelector('#genesis-tour-body')?.textContent ?? '',
    note: Boolean(dialog.querySelector('[data-testid="tour-note"]')),
    prevDisabled: dialog.querySelector('[data-testid="tour-prev"]')?.disabled ?? null,
    skipVisible: Boolean(dialog.querySelector('[data-testid="tour-skip"]')?.getClientRects().length),
    nextLabel: dialog.querySelector('[data-testid="tour-next"]')?.textContent ?? '',
    focus: active?.dataset?.testid ?? active?.tagName?.toLowerCase() ?? null,
    focusInside: dialog.contains(active),
    live: dialog.querySelector('[data-testid="tour-live"]')?.textContent ?? '',
    card: { top: r.top, left: r.left, right: r.right, bottom: r.bottom, ready: card.dataset.ready, side: card.dataset.side },
    viewport: { width: innerWidth, height: innerHeight },
  };
};
const tourState = (page) => page.evaluate(TOUR_STATE);
async function waitTourReady(page) {
  await page.locator('[data-testid="guided-tour"] .genesis-tour__card[data-ready="true"]').waitFor({ timeout: 15000 });
  await frames(page, 2);
  return tourState(page);
}

/** Recorre todos los pasos con «Siguiente» y termina; devuelve los estados vistos. */
async function walkTour(page) {
  const seen = [];
  for (let guard = 0; guard < 10; guard += 1) {
    const state = await waitTourReady(page);
    seen.push(state);
    await page.getByTestId('tour-next').click();
    if (state.index + 1 >= state.total) break;
    await page.locator(`[data-testid="guided-tour"][data-index="${state.index + 1}"]`).waitFor({ timeout: 10000 });
  }
  await page.getByTestId('guided-tour').waitFor({ state: 'detached', timeout: 10000 });
  await frames(page, 3);
  return seen;
}

async function openHelp(page) {
  await page.getByTestId('help-open').click();
  await page.locator('[data-testid="help-dialog"][open]').waitFor();
}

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
      if (el.closest(':disabled, [aria-disabled="true"]')) { inactive += 1; continue; }
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      const fg = parse(style.color);
      if (!fg) continue;
      const bg = background(el);
      const color = over({ ...fg, a: fg.a * opacity }, bg);
      const [hi, lo] = [lum(color), lum(bg)].sort((x, y) => y - x);
      results.push({ text: el.textContent.trim().slice(0, 40), ratio: Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100 });
    }
  }
  results.sort((x, y) => x.ratio - y.ratio);
  return { count: results.length, inactive, min: results[0]?.ratio ?? null, worst: results.slice(0, 3) };
};
async function contrastCheck(id, description, page, selector) {
  await frames(page, 2);
  const result = await page.evaluate(CONTRAST, selector);
  report.contrast = { ...(report.contrast ?? {}), [id]: result };
  check(id, `${description}: contraste del texto normal ≥ 4,5:1`, result.count > 0 && result.min >= 4.5,
    `${result.count} textos${result.inactive ? ` (+${result.inactive} inactivos, exentos)` : ''} · mínimo ${result.min} · ${result.worst.map((x) => `«${x.text}» ${x.ratio}`).join(', ')}`);
}
const focusRing = (page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { ok: false, label: 'sin foco' };
  const s = getComputedStyle(el);
  const width = parseFloat(s.outlineWidth) || 0;
  const ring = /rgb/.test(s.boxShadow) && s.boxShadow !== 'none';
  return { ok: (s.outlineStyle !== 'none' && width >= 2) || ring,
    label: `${el.tagName.toLowerCase()} «${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}» contorno ${s.outlineStyle} ${s.outlineWidth}${ring ? ' + anillo' : ''}` };
});

// ------------------------------------------------------------------------------------- bloque sidebar
/** Geometría del pie de la barra lateral y de la salida: firma, ES/EN y «Cerrar sesión» (solape, visibilidad y quién recibe el clic). */
const SIDEBAR_GEOMETRY = () => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
  const hit = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(top && (top === el || el.contains(top)));
  };
  const overlap = (a, b) => Boolean(a && b && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom);
  const inView = (r) => Boolean(r && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5);
  const signatures = [...document.querySelectorAll('[data-testid="platform-signature"]')];
  const sig = signatures.find((el) => el.getClientRects().length) ?? null;
  const footer = document.querySelector('[data-testid="cc-sidebar-footer"]');
  const lang = [...(footer?.querySelectorAll('.genesis-locale-toggle button') ?? [])];
  const signOut = [...document.querySelectorAll('.genesis-cc__actions button')].find((b) => /^(Cerrar sesión|Sign out)$/.test(b.getAttribute('aria-label') || ''));
  const sidebar = document.querySelector('[data-testid="cc-sidebar"]');
  const s = rect(sig);
  return {
    signatures: signatures.length, placement: sig?.dataset.placement ?? null, sig: s,
    lang: lang.map((b) => ({ label: b.getAttribute('aria-label'), view: inView(rect(b)), hit: hit(b), overlap: overlap(s, rect(b)) })),
    signOut: signOut ? { view: inView(rect(signOut)), hit: hit(signOut), overlap: overlap(s, rect(signOut)) } : null,
    collapsed: sidebar?.dataset.collapsed ?? null, sidebarWidth: Math.round(rect(sidebar)?.w ?? 0),
    sigText: sig ? (sig.textContent || '').trim() : '',
  };
};

// El selector ES/EN queda «aria-disabled» mientras guarda el idioma en la cuenta (la pulsación se ignora hasta terminar). El
// clic de Playwright ya espera a que esté habilitado; antes de cada pulsación de teclado se espera lo mismo (en revisión el
// guardado tarda más que en Docker).
const localeIdle = (page) => page.waitForFunction(
  () => ![...document.querySelectorAll('.genesis-locale-toggle button')].some((b) => b.getAttribute('aria-disabled') === 'true'),
  null, { timeout: 15000 },
);

async function sidebarBlock() {
  const t = L.es;
  const combos = [];
  for (const themeId of ['dark', 'light']) {
    setCoachTheme(themeId);
    for (const viewport of [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
      const { ctx, page, w } = await openAs('ce', { viewport });
      try {
        await page.locator(`.genesis-theme-root[data-theme-id="${themeId}"]`).waitFor({ timeout: 20000 });
        await page.locator('[data-testid="platform-signature"][data-placement="sidebar"]').waitFor({ timeout: 20000 });
        for (const state of ['expanded', 'collapsed']) {
          if (state === 'collapsed') {
            await page.getByTestId('cc-sidebar-toggle').click();
            await page.locator('[data-testid="cc-sidebar"][data-collapsed="true"]').waitFor();
          }
          await frames(page, 3);
          const g = await page.evaluate(SIDEBAR_GEOMETRY);
          const ok = g.signatures === 1 && g.placement === 'sidebar' && g.lang.length === 2
            && g.lang.every((b) => b.view && b.hit && !b.overlap) && g.signOut?.view && g.signOut.hit && !g.signOut.overlap
            && (state === 'collapsed' ? g.collapsed === 'true' && g.sidebarWidth <= 80 : g.collapsed === 'false');
          const id = `S.${combos.length + 1}`;
          combos.push({ themeId, viewport, state, g });
          if (!ok) await page.screenshot({ path: resolve(OUT, `sidebar-${themeId}-${viewport.width}-${state}.png`) });
          check(id, `firma acoplada sin tapar ES/EN ni «Cerrar sesión» · ${viewport.width}×${viewport.height} · ${state === 'expanded' ? 'expandida' : 'contraída'} · ${themeId === 'dark' ? 'oscuro' : 'claro'}`,
            ok, `firmas ${g.signatures} (${g.placement}) · ES/EN ${g.lang.map((b) => `${b.view ? 'v' : '-'}${b.hit ? 'c' : '-'}${b.overlap ? 'S' : ''}`).join(' ')} · salida ${g.signOut ? `${g.signOut.view ? 'v' : '-'}${g.signOut.hit ? 'c' : '-'}${g.signOut.overlap ? 'S' : ''}` : 'ausente'} · ancho ${g.sidebarWidth}`);
          if (viewport.width === 1280 && state === 'expanded') {
            await contrastCheck(`S.C${themeId === 'dark' ? 1 : 2}`, `pie de la barra lateral (${themeId === 'dark' ? 'oscuro' : 'claro'})`, page, '[data-testid="cc-sidebar-footer"]');
          }
        }
        // Volver a expandir con el teclado (Enter) y comprobar la preferencia del dispositivo tras recargar.
        if (viewport.width === 1366 && themeId === 'dark') {
          await page.reload();
          await page.locator('#genesis-cc-main').waitFor();
          const kept = await page.getByTestId('cc-sidebar').getAttribute('data-collapsed');
          await page.getByTestId('cc-sidebar-toggle').focus();
          await page.keyboard.press('Enter');
          const after = await page.getByTestId('cc-sidebar').getAttribute('data-collapsed');
          const expanded = await page.getByTestId('cc-sidebar-toggle').getAttribute('aria-expanded');
          check('S.K1', 'contraer/expandir: preferencia del dispositivo tras recargar y botón operable con Enter (aria-expanded)', kept === 'true' && after === 'false' && expanded === 'true',
            `tras recargar ${kept} · con Enter ${after} · aria-expanded ${expanded}`);
        }
        if (viewport.width === 1440 && themeId === 'light') {
          // Ratón: EN y vuelta a ES desde el pie (la firma no intercepta el clic).
          if ((await page.getByTestId('cc-sidebar').getAttribute('data-collapsed')) === 'true') await page.getByTestId('cc-sidebar-toggle').click();
          await page.getByRole('button', { name: `${t.language}: EN` }).click();
          await page.getByRole('button', { name: 'Language: ES' }).waitFor({ timeout: 15000 });
          const en = await page.getByTestId('cc-location').textContent();
          await page.getByRole('button', { name: 'Language: ES' }).click();
          await page.getByRole('button', { name: `${t.language}: EN` }).waitFor({ timeout: 15000 });
          await localeIdle(page);
          check('S.M1', 'ratón: ES/EN cambia el idioma desde el pie de la barra lateral', /Command Center/.test(en), `«${en}»`);
          // Teclado: Tab desde ES hasta EN (foco de teclado), Espacio cambia a inglés; Mayús+Tab a ES y Enter vuelve; foco visible.
          await page.getByRole('button', { name: `${t.language}: ES` }).focus();
          await page.keyboard.press('Tab');
          const onEn = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
          const ring = await focusRing(page);
          await page.keyboard.press('Space');
          await page.getByRole('button', { name: 'Language: ES' }).waitFor({ timeout: 15000 });
          await localeIdle(page);
          await page.keyboard.press('Shift+Tab');
          const onEs = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
          await page.keyboard.press('Enter');
          await page.getByRole('button', { name: `${t.language}: EN` }).waitFor({ timeout: 15000 });
          await localeIdle(page);
          check('S.M2', 'teclado: Tab llega a ES/EN, Espacio y Enter cambian el idioma y el foco es visible',
            ring.ok && onEn === `${t.language}: EN` && onEs === 'Language: ES', `${ring.label} · foco ${onEn} → ${onEs}`);
          // Salida con el ratón: llega al acceso.
          await page.getByRole('button', { name: t.signOut, exact: true }).click();
          const out = await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
          check('S.M3', '«Cerrar sesión» recibe el clic (no tapado) y cierra la sesión', out);
        }
        if (w.errors.length) check(`S.E${viewport.width}${themeId[0]}`, 'sin errores de consola ni respuestas inesperadas', false, w.errors.slice(0, 3).join(' | '));
      } finally { await ctx.close(); }
    }
  }
  report.sidebar = combos.map(({ themeId, viewport, state, g }) => ({ themeId, viewport: `${viewport.width}x${viewport.height}`, state, ...g }));
  setCoachTheme('dark');
  // S.M1/S.M2 guardan el idioma en la cuenta (user_preferences): se vuelve al estado inicial de la cuenta QA (sin preferencia)
  // para que los bloques siguientes abran en el idioma de su contexto.
  resetLocalePreference('ce');

  // Móvil: salida en la barra superior (no tapada) e idioma en Ajustes → Preferencias (camino del coach en móvil).
  {
    const { ctx, page, w } = await openAs('ce', { viewport: MOBILE });
    try {
      const g = await page.evaluate(SIDEBAR_GEOMETRY);
      const floating = await page.locator('[data-testid="platform-signature"]').count();
      await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
      await page.waitForURL(/\/coach\/settings/);
      const select = page.getByLabel('Idioma preferido');
      await select.waitFor({ timeout: 30000 });
      const langHit = await select.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return Boolean(top && (top === el || el.contains(top)));
      });
      await page.goBack();
      await page.locator('#genesis-cc-main').waitFor();
      await page.getByRole('button', { name: t.signOut, exact: true }).click();
      const out = await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
      check('S.MOB', 'móvil 390 px: «Cerrar sesión» visible y no tapada en la barra superior; idioma en Ajustes → Preferencias sin tapar; una sola firma',
        g.signOut?.view && g.signOut.hit && !g.signOut.overlap && langHit && out && floating <= 1 && w.errors.length === 0,
        `salida ${JSON.stringify(g.signOut)} · idioma ${langHit} · firmas ${floating} · errores ${w.errors.slice(0, 2).join(' | ')}`);
    } finally { await ctx.close(); }
  }
  // Compatibilidad: una sola firma (la flotante) en el portal del atleta de escritorio.
  {
    const { ctx, page } = await openAs('aef');
    try {
      await page.locator('[data-testid="platform-signature"]').first().waitFor({ timeout: 20000 }).catch(() => {});
      const signatures = await page.locator('[data-testid="platform-signature"]').evaluateAll((els) => els.map((el) => el.dataset.placement));
      check('S.ATH', 'portal del atleta: una sola firma, la flotante de siempre', signatures.length === 1 && signatures[0] === 'floating', JSON.stringify(signatures));
    } finally { await ctx.close(); }
  }
}

// ------------------------------------------------------------------------------------- bloque tours
const EXPECT = {
  sa: { steps: ['overview', 'licenses', 'analytics', 'palette', 'signout'], guides: [] },
  ce: { steps: ['today', 'drafts', 'board', 'palette', 'training', 'analytics'], guides: ['coach-today', 'coach-draft', 'coach-renewals'] },
  cv: { steps: ['today', 'drafts', 'board', 'palette', 'training'], guides: ['coach-today', 'coach-draft', 'coach-renewals'] },
  ci: { steps: ['today', 'reviews', 'board', 'palette', 'training'], guides: ['coach-today', 'coach-renewals'] },
  ai: { steps: ['apps', 'trainerPro', 'chat', 'help'], guides: ['athlete-workout'], disabled: ['trainerPro'] },
  av: { steps: ['apps', 'trainerPro', 'architect', 'chat', 'help'], guides: ['athlete-workout', 'athlete-portions'] },
  aef: { steps: ['apps', 'trainerPro', 'architect', 'discipline', 'womens', 'chat'], guides: ['athlete-workout', 'athlete-portions', 'athlete-discipline', 'athlete-womens'] },
  aem: { steps: ['apps', 'trainerPro', 'architect', 'discipline', 'chat', 'help'], guides: ['athlete-workout', 'athlete-portions', 'athlete-discipline'] },
};
const ROLE = { sa: 'Super Admin', ce: 'coach Élite', cv: 'coach Evolución', ci: 'coach Ignición', ai: 'atleta Ignición', av: 'atleta Evolución', aef: 'atleta Élite (Women’s)', aem: 'atleta Élite (no elegible)' };

/** Un perfil completo: invitación voluntaria, recorrido, registro, recarga, repetir desde Ayuda con Escape y guías. */
async function tourRun(key, { viewport = DESKTOP, locale = 'es', theme = 'dark' } = {}) {
  const t = L[locale];
  const where = `${ROLE[key]} · ${viewport.width < 600 ? 'móvil' : 'escritorio'} · ${locale.toUpperCase()} · ${theme === 'dark' ? 'oscuro' : 'claro'}`;
  const id = `T.${key}.${viewport.width < 600 ? 'm' : 'd'}`;
  if (['ce', 'aef', 'aem'].includes(key)) setCoachTheme(theme);
  const { ctx, page, w } = await openAs(key, { viewport, locale, adminTheme: key === 'sa' ? theme : null });
  const expected = EXPECT[key];
  try {
    const themeOk = ['ce', 'aef', 'aem', 'sa'].includes(key) ? await page.locator(`.genesis-theme-root[data-theme-id="${theme}"]`).count() === 1 : theme === 'dark';
    // 1 · Inicio voluntario: invitación visible, ningún recorrido abierto solo.
    const invite = page.getByRole('region', { name: t.invite });
    await invite.waitFor({ timeout: 20000 });
    await sleep(800);
    const autoOpened = await page.getByTestId('guided-tour').count();
    const help = page.getByRole('button', { name: t.help, exact: true });
    const helpVisible = await help.isVisible();
    check(`${id}.1`, `${where}: invitación discreta y ningún recorrido abierto sin pedirlo; «${t.help}» con nombre accesible`, themeOk && autoOpened === 0 && helpVisible,
      `tema ${themeOk} · abiertos ${autoOpened} · Ayuda ${helpVisible}`);
    // 2 · Recorrido completo desde la invitación. La medición de escrituras se limita a las ventanas del recorrido (la carga del
    // portal hace sus lecturas por RPC y su evaluación de insignias de siempre; no dependen de la guía).
    const windows = [];
    let opened = Date.now();
    await page.getByTestId('tour-invitation-start').click();
    const first = await waitTourReady(page);
    const firstOk = first.index === 0 && first.counter === t.counter(1, first.total) && first.prevDisabled === true && first.skipVisible && first.focus === 'tour-next'
      && first.total >= 4 && first.total <= 6;
    const seen = await walkTour(page);
    windows.push([opened, Date.now()]);
    const steps = seen.map((s) => s.step);
    const targeted = seen.filter((s) => s.target !== 'none').length;
    const inside = seen.every((s) => s.card.top >= 0 && s.card.left >= 0 && s.card.right <= s.viewport.width + 0.5 && s.card.bottom <= s.viewport.height + 0.5);
    const disabledNoted = (expected.disabled ?? []).every((step) => seen.find((s) => s.step === step)?.note);
    const lastLabel = seen.at(-1)?.nextLabel;
    const records = await page.evaluate(RECORDS);
    const record = records.length === 1 ? JSON.parse(records[0].value) : null;
    const focusAfter = await page.evaluate(() => document.activeElement?.dataset?.testid ?? null);
    const inviteGone = (await page.getByTestId('tour-invitation').count()) === 0;
    check(`${id}.2`, `${where}: ${expected.steps.length} pasos esperados, contador, Anterior deshabilitado y Saltar en el paso 1, foco en Siguiente; cada paso resalta su control y la tarjeta cabe en pantalla`,
      firstOk && JSON.stringify(steps) === JSON.stringify(expected.steps) && targeted === steps.length && inside && disabledNoted && lastLabel === t.finish,
      `pasos ${steps.join(',')} · con destino ${targeted}/${steps.length} · ${first.counter} · foco ${first.focus} · dentro ${inside} · nota ${disabledNoted} · último «${lastLabel}»`);
    check(`${id}.3`, `${where}: al terminar se guarda solo {completado, versión} bajo una clave resumida; la invitación desaparece y el foco vuelve a «${t.help}»`,
      record && record.s === 'completed' && record.v === 1 && Object.keys(record).length === 2 && !records[0].key.includes(U[key].user) && inviteGone && focusAfter === 'help-open',
      `registro ${JSON.stringify(record)} · claves ${records.length} · foco ${focusAfter}`);
    // 3 · Recarga: sin invitación. Repetir desde Ayuda y salir con Escape (= saltado); el foco vuelve a Ayuda.
    await page.reload();
    await page.locator(HOME[key].ready).first().waitFor({ state: 'visible' });
    await sleep(600);
    const inviteAfterReload = await page.getByTestId('tour-invitation').count();
    await openHelp(page);
    const status = await page.getByTestId('help-tour-status').textContent();
    const repeat = await page.getByTestId('help-tour').textContent();
    const guides = await page.locator('[data-testid="help-guides"] > li').evaluateAll((els) => els.map((el) => el.dataset.guide));
    const demoSection = await page.getByTestId('help-demo').count();
    await contrastCheck(`${id}.C`, `${where}: panel de Ayuda`, page, '[data-testid="help-dialog"]');
    opened = Date.now();
    await page.getByTestId('help-tour').click();
    const again = await waitTourReady(page);
    await contrastCheck(`${id}.CT`, `${where}: tarjeta del recorrido`, page, '[data-testid="guided-tour"] .genesis-tour__card');
    await page.keyboard.press('Escape');
    await page.getByTestId('guided-tour').waitFor({ state: 'detached', timeout: 10000 });
    await frames(page, 3);
    windows.push([opened, Date.now()]);
    const afterEscape = await page.evaluate(RECORDS);
    const focusEscape = await page.evaluate(() => document.activeElement?.dataset?.testid ?? null);
    check(`${id}.4`, `${where}: tras recargar no hay invitación; Ayuda muestra «${t.repeat}», relanza desde el paso 1 y Escape lo cierra como saltado con el foco en «${t.help}»`,
      inviteAfterReload === 0 && repeat === t.repeat && /recorrido|tour/i.test(status) && again.index === 0
        && afterEscape.length === 1 && JSON.parse(afterEscape[0].value).s === 'skipped' && focusEscape === 'help-open',
      `invitación ${inviteAfterReload} · «${repeat}» · paso ${again.index} · registro ${afterEscape[0]?.value} · foco ${focusEscape}`);
    check(`${id}.5`, `${where}: guías de la Ayuda según rol, plan y apps (${expected.guides.length}); Modo Ejemplo solo para coaches`,
      JSON.stringify(guides) === JSON.stringify(expected.guides) && demoSection === (['ci', 'cv', 'ce'].includes(key) ? 1 : 0),
      `guías ${guides.join(',') || '—'} · demo ${demoSection}`);
    // Dentro de las ventanas: ninguna petición de datos que no sea GET, salvo los sondeos de lectura conocidos (acción READ/ninguna).
    const during = w.requests.filter((r) => r.family === 'datos' && windows.some(([a, b]) => r.at >= a && r.at <= b));
    const pollRead = (r) => /\/rpc\/(genesis_coach_triage|genesis_pilot_metric|get_coach_roster_activity|genesis_coach_athlete_capacity|genesis_athlete_reminders)$/.test(r.path)
      && (r.action === null || r.action === 'READ');
    const noWrites = during.filter((r) => r.method !== 'GET' && !pollRead(r));
    check(`${id}.6`, `${where}: sin errores; mientras el recorrido está abierto no hay ninguna escritura de datos (la guía no guarda, aprueba ni envía nada)`,
      w.errors.length === 0 && noWrites.length === 0,
      `${w.errors.slice(0, 3).join(' | ') || 'sin errores'} · peticiones de datos en el recorrido ${during.length} (${during.map((r) => `${r.method} ${r.path.replace(/^\/rest\/v1\//, '')}${r.action ? `:${r.action}` : ''}`).slice(0, 4).join(', ') || '—'}) · escrituras ${noWrites.length}`);
    return { steps, guides, seen };
  } catch (error) {
    check(`${id}.X`, `${where}: ejecución`, false, `${error.message.split('\n')[0]} · ${await diagnose(page, w, `${id}-fallo`)}`);
    return null;
  } finally { await ctx.close(); }
}

async function toursBlock() {
  // Matriz: cada perfil al menos una vez; escritorio y móvil, ES y EN, claro y oscuro repartidos entre perfiles.
  const runs = [
    ['sa', { viewport: DESKTOP, locale: 'es', theme: 'dark' }],
    ['sa', { viewport: MOBILE, locale: 'en', theme: 'light' }],
    ['ce', { viewport: DESKTOP, locale: 'en', theme: 'light' }],
    ['ce', { viewport: MOBILE, locale: 'es', theme: 'dark' }],
    ['cv', { viewport: MOBILE, locale: 'es', theme: 'dark' }],
    ['ci', { viewport: DESKTOP, locale: 'en', theme: 'dark' }],
    ['ai', { viewport: MOBILE, locale: 'en', theme: 'dark' }],
    ['av', { viewport: DESKTOP, locale: 'es', theme: 'dark' }],
    ['aef', { viewport: MOBILE, locale: 'es', theme: 'light' }],
    ['aem', { viewport: DESKTOP, locale: 'en', theme: 'light' }],
  ];
  report.tours = {};
  for (const [key, opts] of runs) report.tours[`${key}-${opts.viewport.width}-${opts.locale}-${opts.theme}`] = await tourRun(key, opts).then((r) => r && { steps: r.steps, guides: r.guides });
  setCoachTheme('dark');

  // Paso ausente: con la búsqueda oculta en pantalla, su paso se omite (el resto sigue); fuera de «Hoy», borradores y tablero
  // se explican sobre el botón «Hoy»; dentro de «Hoy», sobre la cola y el selector de disposición.
  {
    const { ctx, page, w } = await openAs('ce');
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      await page.addStyleTag({ content: '[data-tour="search"] { display: none !important; }' });
      await openHelp(page);
      await page.getByTestId('help-tour').click();
      const seen = await walkTour(page);
      const steps = seen.map((s) => s.step);
      const drafts = seen.find((s) => s.step === 'drafts')?.target;
      check('T.MISS', 'control ausente en pantalla (búsqueda oculta): su paso se omite y el recorrido sigue con los demás',
        !steps.includes('palette') && steps.length === 5 && seen.every((s) => s.target !== 'search'), steps.join(','));
      await page.getByRole('button', { name: 'Hoy', exact: true }).first().click();
      await page.getByTestId('coach-triage').waitFor();
      await openHelp(page);
      await page.getByTestId('help-tour').click();
      const inToday = await walkTour(page);
      const draftsToday = inToday.find((s) => s.step === 'drafts')?.target;
      const boardToday = inToday.find((s) => s.step === 'board')?.target;
      check('T.FALL', 'destino alternativo: fuera de «Hoy» borradores sobre el botón «Hoy»; dentro, sobre la cola «Revisiones» y el selector de disposición',
        drafts === 'nav-TODAY' && draftsToday === 'today-queue-REVIEWS' && boardToday === 'today-layout' && w.errors.length === 0,
        `fuera ${drafts} · dentro ${draftsToday} / ${boardToday}`);
    } finally { await ctx.close(); }
  }

  // Historial y desmontaje: con el recorrido abierto, Adelante sale del portal; no queda recorrido ni registro, y al volver la
  // invitación sigue ahí.
  {
    const { ctx, page, w } = await openAs('av');
    try {
      await page.getByTestId('tour-invitation').waitFor();
      await page.locator('[data-tour="app-trainerPro"]').click();
      await page.waitForURL(/\/client\/entrenamiento/);
      await page.goBack();
      await page.getByTestId('tour-invitation').waitFor();
      await page.getByTestId('tour-invitation-start').click();
      await waitTourReady(page);
      await page.goForward();
      await page.waitForURL(/\/client\/entrenamiento/);
      await sleep(800);
      const open = await page.locator('[data-testid="guided-tour"]').count();
      const recordsAway = await page.evaluate(RECORDS);
      await page.goBack();
      await page.getByTestId('tour-invitation').waitFor({ timeout: 20000 });
      check('T.HIST', 'historial: Adelante con el recorrido abierto desmonta el portal sin dejar recorrido ni registro; al volver sigue la invitación',
        open === 0 && recordsAway.length === 0 && w.errors.length === 0, `abiertos ${open} · registros ${recordsAway.length} · errores ${w.errors.slice(0, 2).join(' | ')}`);
    } finally { await ctx.close(); }
  }

  // Cambio de cuenta en la misma pestaña: el registro es de cada cuenta y perfil.
  {
    const { ctx, page, w } = await openAs('cv');
    try {
      await page.getByTestId('tour-invitation-start').click();
      await waitTourReady(page);
      await page.getByTestId('tour-skip').click();
      await page.getByTestId('guided-tour').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: L.es.signOut, exact: true }).click();
      await login(page, w, 'ci');
      const ciInvite = await page.getByTestId('tour-invitation').waitFor({ timeout: 20000 }).then(() => true, () => false);
      await page.getByRole('button', { name: L.es.signOut, exact: true }).click();
      await login(page, w, 'cv');
      await sleep(800);
      const cvInvite = await page.getByTestId('tour-invitation').count();
      await openHelp(page);
      const status = await page.getByTestId('help-tour-status').textContent();
      const records = await page.evaluate(RECORDS);
      check('T.ACCT', 'cambio de cuenta: otra cuenta del mismo navegador ve su invitación; al volver, la primera conserva «saltado» (claves separadas)',
        ciInvite && cvInvite === 0 && status.startsWith(L.es.skipped) && records.length === 1, `ci ${ciInvite} · cv ${cvInvite} · «${status}» · claves ${records.length}`);
    } finally { await ctx.close(); }
  }

  // Teclado y lector de pantalla (Super Admin): Enter avanza, Anterior vuelve y el foco pasa a Siguiente en el paso 1; el foco
  // no sale del diálogo; nombre y descripción del diálogo y región viva.
  {
    const { ctx, page, w } = await openAs('sa');
    try {
      const invite = page.getByRole('region', { name: L.es.invite });
      await invite.waitFor();
      await page.getByTestId('tour-invitation-start').focus();
      await page.keyboard.press('Enter');
      const s1 = await waitTourReady(page);
      const dialog = page.getByRole('dialog', { name: s1.title });
      const named = await dialog.count();
      const described = await page.getByTestId('guided-tour').getAttribute('aria-describedby');
      const snapshot = await page.getByTestId('guided-tour').ariaSnapshot().catch(() => '');
      await page.keyboard.press('Enter');
      await page.locator('[data-testid="guided-tour"][data-index="1"]').waitFor();
      const s2 = await waitTourReady(page);
      await page.getByTestId('tour-prev').focus();
      await page.keyboard.press('Enter');
      await page.locator('[data-testid="guided-tour"][data-index="0"]').waitFor();
      const back = await waitTourReady(page);
      const trail = [];
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press('Tab');
        trail.push(await page.evaluate(() => ({ inside: Boolean(document.activeElement?.closest('[data-testid="guided-tour"]')), id: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName })));
      }
      const ring = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { ok: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2, id: el?.dataset?.testid ?? el?.tagName };
      });
      check('T.KEY', 'teclado: Enter inicia y avanza; Anterior vuelve y el foco pasa a Siguiente; Tab no sale del diálogo; foco visible',
        s1.focus === 'tour-next' && s2.index === 1 && s2.focus === 'tour-next' && back.index === 0 && back.focus === 'tour-next' && trail.every((x) => x.inside || x.id === 'BODY') && trail.some((x) => x.inside) && ring.ok,
        `foco ${s1.focus}/${s2.focus}/${back.focus} · Tab ${trail.map((x) => `${x.inside ? '' : '!'}${x.id}`).join(',')} · anillo ${ring.id} ${ring.ok}`);
      check('T.SR', 'lector de pantalla: diálogo con nombre (título del paso) y descripción (cuerpo); la región viva anuncia «Paso N de M. Título. Cuerpo»',
        named === 1 && described === 'genesis-tour-body' && back.live === `${L.es.counter(1, back.total)}. ${back.title}. ${back.body}`,
        `nombre ${named} · descrito ${described} · «${back.live.slice(0, 80)}»`);
      report.ariaSnapshot = snapshot.slice(0, 1200);
      await page.keyboard.press('Escape');
      await page.getByTestId('guided-tour').waitFor({ state: 'detached' });
      if (w.errors.length) check('T.KEY.E', 'sin errores en la prueba de teclado', false, w.errors.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }

  // Movimiento reducido: sin animación con «reduce»; con «no-preference», la entrada con los tokens de F7.1.
  {
    const animation = async (motion) => {
      const { ctx, page } = await openAs('sa', { motion });
      try {
        const invite = await page.getByTestId('tour-invitation').evaluate((el) => getComputedStyle(el).animationName);
        await page.getByTestId('tour-invitation-start').click();
        await waitTourReady(page);
        const content = await page.locator('.genesis-tour__content').evaluate((el) => getComputedStyle(el).animationName);
        return { invite, content };
      } finally { await ctx.close(); }
    };
    const reduce = await animation('reduce');
    const full = await animation('no-preference');
    check('T.RM', 'movimiento reducido: invitación y pasos sin animación; sin preferencia, entrada genesis-enter',
      reduce.invite === 'none' && reduce.content === 'none' && full.content === 'genesis-enter' && full.invite === 'genesis-enter', `${JSON.stringify(reduce)} · ${JSON.stringify(full)}`);
  }
}

// ------------------------------------------------------------------------------------- bloque demo
const windowOf = (w, from, to = Infinity) => w.requests.filter((r) => r.at >= from && r.at <= to);
const familyCount = (list) => list.reduce((acc, r) => ({ ...acc, [r.family]: (acc[r.family] ?? 0) + 1 }), {});
/**
 * Atribución de la ventana de la demo [from, to] con el registro de la página (ver `context`). Cada petición de datos que vio
 * la red debe tener su llamada en la página; solo se aceptan las que la vista real emitió ANTES de montar la demo, y con la demo
 * montada no puede salir ninguna (ni petición de datos ni suscripción o mensaje de datos por el socket).
 */
async function demoAttribution(page, w, from, to = Date.now()) {
  const log = await page.evaluate(() => window.__genesisCalls ?? []);
  const span = (c) => c.at >= from - 2000 && c.at <= to;
  const net = windowOf(w, from, to).filter((r) => r.family === 'datos');
  const calls = log.filter((c) => c.kind === 'fetch' && c.host === API_HOST && span(c) && familyOf(c.path, c.search) === 'datos');
  const inDemo = calls.filter((c) => c.demo);
  const pool = calls.filter((c) => !c.demo);
  const before = [];
  const unexplained = net.filter((r) => {
    const i = pool.findIndex((c) => c.path === r.path && c.method === r.method);
    if (i < 0) return true;
    before.push(...pool.splice(i, 1));
    return false;
  });
  // Vaciado del búfer del socket: si la vista real se desmonta antes de que abra el socket, Phoenix guarda el `phx_join` y el
  // `phx_leave` de su canal y los envía seguidos al abrir (realtime-js 2.112.2 aplaza la desconexión y no vacía el búfer). Esa
  // pareja (mismo tema y mismo join_ref, consecutiva) es la baja de un canal de la vista real, no una suscripción de la demo.
  const wsAll = log.filter((c) => c.kind === 'ws' && span(c));
  const flushed = new Set();
  wsAll.forEach((c, i) => {
    const next = wsAll[i + 1];
    if (c.demo && c.event === 'phx_join' && next && next.event === 'phx_leave' && next.topic === c.topic
      && c.joinRef != null && next.joinRef === c.joinRef && next.at - c.at <= 50) flushed.add(c);
  });
  const sends = wsAll.filter((c) => !REALTIME_TRANSPORT.has(c.event));
  // Cobertura del registro en toda la sesión de la página: si no recogiera las llamadas de la app, la atribución no valdría.
  const coverage = { net: w.requests.filter((r) => r.family === 'datos' && r.type === 'fetch').length,
    page: log.filter((c) => c.kind === 'fetch' && c.host === API_HOST && familyOf(c.path, c.search) === 'datos').length };
  return { net, inDemo, before, unexplained, wsInDemo: sends.filter((c) => c.demo && !flushed.has(c)), wsFlushed: [...flushed],
    wsBefore: sends.filter((c) => !c.demo), coverage };
}
const callList = (list) => list.map((c) => `${c.method} ${c.path}`).join(', ') || '0';
/** Ejecuta una acción en la demo y comprueba que produce un aviso NUEVO de acción deshabilitada, sin navegar. */
async function noticeAfter(page, action, label) {
  const noticeId = () => page.evaluate(() => document.querySelector('[data-testid="demo-notice"] [data-notice-id]')?.dataset.noticeId ?? '0');
  const before = await noticeId();
  const url = page.url();
  await action();
  const fresh = await page.waitForFunction((prev) => {
    const el = document.querySelector('[data-testid="demo-notice"] [data-notice-id]');
    return Boolean(el && el.dataset.noticeId !== prev);
  }, before, { timeout: 5000 }).then(() => true, () => false);
  await frames(page, 2);
  const text = (await page.getByTestId('demo-notice').textContent()) ?? '';
  return { ok: fresh && text.startsWith(L.es.disabled) && (!label || text.includes(label)) && page.url() === url, text: fresh ? text : `sin aviso nuevo («${text}»)` };
}

async function demoBlock() {
  // D1–D6 · Coach Ignición sin atletas: estado vacío con «Explorar con cartera de ejemplo»; demo de 5 atletas; acciones
  // bloqueadas; memoria; prueba de red; salida por el camino habitual; recarga.
  {
    const { ctx, page, w } = await openAs('ci');
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      const cta = page.getByTestId('demo-enter');
      await cta.waitFor({ timeout: 20000 });
      const empty = await page.getByText('Aún no tienes atletas asignados.').count();
      const errorState = await page.getByTestId('coach-load-error').count();
      check('D.1', 'coach sin atletas: estado vacío real con «Explorar con cartera de ejemplo» (sin estado de error)', empty === 1 && errorState === 0, `vacío ${empty} · error ${errorState}`);
      const socketsBefore = w.sockets.length;
      const t0 = Date.now();
      await cta.click();
      await page.getByTestId('demo-banner').waitFor();
      await page.getByTestId('coach-triage').waitFor();
      await page.getByTestId('triage-card').first().waitFor({ timeout: 15000 });
      const banner = await page.getByTestId('demo-banner').textContent();
      const cards = await page.getByTestId('triage-card').evaluateAll((els) => els.map((el) => el.dataset.category));
      const url = new URL(page.url());
      check('D.2', 'entrar: aviso «Modo demostración · Datos ficticios» con salida, vista «Hoy» y tarjetas solo de categorías Ignición',
        banner.includes(L.es.banner) && url.searchParams.get('view') === 'today' && cards.length > 0
          && cards.every((c) => ['CHAT', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'MILESTONE', 'RENEWAL', 'EXPIRED'].includes(c)),
        `${cards.length} tarjetas: ${[...new Set(cards)].join(',')} · vista ${url.search}`);
      // Memoria: aplazar una tarjeta 1 día la saca de «Abiertas» sin red (una que no sea de chat: «Responder» se prueba después).
      const firstCard = page.getByTestId('triage-card').filter({ has: page.locator('[data-action="SNOOZE"]'), hasNot: page.locator('[data-action="REPLY"]') }).first();
      const snoozedName = await firstCard.locator('h3').textContent();
      await firstCard.locator('[data-action="SNOOZE"]').click();
      await page.locator('[data-snooze="1"]').first().click();
      await page.getByTestId('triage-notice').waitFor({ timeout: 10000 }).catch(() => {});
      await frames(page, 4);
      const afterSnooze = await page.getByTestId('triage-card').count();
      // Bloqueadas: Revisar, Responder, «Abrir ficha» del tablero, fila del roster y de Seguimiento, Ajustes, avisos, Comunicaciones,
      // códigos y paleta (atleta ficticio y acción).
      const blocked = {};
      blocked.review = await noticeAfter(page, () => page.locator('[data-action="REVIEW"]').first().click(), 'Revisar');
      blocked.reply = await noticeAfter(page, () => page.locator('[data-action="REPLY"]').first().click(), 'Responder');
      await page.locator('[data-testid="triage-layout"] [data-layout="board"]').click();
      await page.getByTestId('flow-board').waitFor();
      blocked.file = await noticeAfter(page, () => page.getByRole('button', { name: /^Abrir ficha/ }).first().click(), 'Abrir ficha');
      blocked.settings = await noticeAfter(page, () => page.getByRole('button', { name: 'Ajustes', exact: true }).click(), 'Ajustes');
      blocked.bell = await noticeAfter(page, () => page.getByTestId('demo-notifications').click(), 'Notificaciones');
      await page.getByRole('button', { name: 'Mi Tribu', exact: true }).first().click();
      await page.locator('#genesis-cc-main button').filter({ hasText: 'Ana Demo' }).first().waitFor({ timeout: 15000 });
      const rosterRows = await page.locator('#genesis-cc-main button').filter({ hasText: 'Demo' }).count();
      const seats = await page.getByTestId('coach-seat-usage').textContent();
      blocked.roster = await noticeAfter(page, () => page.locator('#genesis-cc-main button').filter({ hasText: 'Ana Demo' }).first().click(), 'Ficha del atleta');
      blocked.comms = await noticeAfter(page, () => page.getByRole('button', { name: /Red de Comunicaciones/ }).click(), 'Chat');
      blocked.codes = await noticeAfter(page, () => page.getByRole('button', { name: /Adquisición de Clientes/ }).click(), 'Códigos');
      const invitations = await page.locator('#coach-invitations-anchor').count();
      await page.getByRole('button', { name: 'Seguimiento', exact: true }).first().click();
      blocked.tracking = await noticeAfter(page, () => page.locator('#genesis-cc-main button').filter({ hasText: 'Ana Demo' }).first().click(), 'Ficha del atleta');
      await page.keyboard.press('Control+K');
      await page.getByTestId('command-palette').waitFor();
      await page.getByTestId('command-palette-input').fill('Ana Demo');
      const paletteHint = await page.locator('.genesis-palette__option').first().textContent();
      blocked.palette = await noticeAfter(page, () => page.locator('.genesis-palette__option').first().click(), 'Ficha del atleta');
      const okBlocked = Object.values(blocked).every((b) => b.ok);
      check('D.3', 'bloqueadas con «Acción deshabilitada en modo ejemplo» y sin navegar: Revisar, Responder, Abrir ficha, Ajustes, avisos, fila del roster, Comunicaciones, códigos, Seguimiento y paleta',
        okBlocked && invitations === 0, Object.entries(blocked).filter(([, b]) => !b.ok).map(([k2, b]) => `${k2}: «${b.text}»`).join(' | ') || `todas · invitaciones ocultas ${invitations === 0}`);
      check('D.4', 'cartera ficticia Ignición: 5 atletas, plazas rotuladas «(ejemplo)», paleta con atletas «Ficha de ejemplo (no disponible)», aplazar en memoria',
        rosterRows === 5 && /\(ejemplo\)/.test(seats) && /Ficha de ejemplo/.test(paletteHint) && afterSnooze === cards.length - 1,
        `roster ${rosterRows} · «${seats}» · paleta «${paletteHint.slice(0, 60)}» · tarjetas ${cards.length}→${afterSnooze} («${snoozedName.slice(0, 30)}»)`);
      const t1 = Date.now();
      const inDemo = windowOf(w, t0, t1);
      // La ventana empieza antes del clic, así que puede recoger lo último que emite la vista real (p. ej., la lectura del centro
      // de avisos al quedar suscrito). Se atribuye con el registro de la página: solo vale lo emitido antes de montar la demo.
      const attr = await demoAttribution(page, w, t0, t1);
      // Tiempo real visto por la red: suscripciones (phx_join) y mensajes de datos. El latido, la salida de un canal ya existente
      // y el token son transporte (en Docker no hay servicio de tiempo real: el cliente reintenta con espera creciente). Lo que no
      // es transporte debe venir de la vista real antes de montar la demo; con la demo montada, nada.
      const rtSent = w.sockets.flatMap((s) => s.sent).filter((f) => f.at >= t0 && f.at <= t1);
      const joins = rtSent.filter((f) => f.event === 'phx_join');
      const dataFrames = rtSent.filter((f) => !REALTIME_TRANSPORT.has(f.event));
      const opened = w.sockets.slice(socketsBefore).filter((s) => s.at <= t1);
      report.demoNetwork = {
        families: familyCount(inDemo),
        data: attr.net.map((r) => `${r.method} ${r.path}`),
        issuedWithDemo: attr.inDemo.map((c) => `${c.method} ${c.path}`),
        issuedBeforeDemo: attr.before.map((c) => `${c.method} ${c.path}`),
        unexplained: attr.unexplained.map((r) => `${r.method} ${r.path}`),
        realtime: { socketsOpened: opened.length, connected: opened.filter((s) => s.received > 0).length, joins: joins.map((f) => f.topic),
          dataFrames: dataFrames.length, transportFrames: rtSent.length - dataFrames.length,
          sentWithDemo: attr.wsInDemo.map((c) => c.event), sentBeforeDemo: attr.wsBefore.map((c) => c.event),
          flushedLeftChannels: attr.wsFlushed.map((c) => String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')) },
      };
      check('D.5', 'prueba de red en la demo: con la demo montada, 0 llamadas a rutas de datos reales (RPC, tablas, Storage, funciones, chat) y 0 suscripciones o mensajes de tiempo real; aparte, auth, refresco de marca, transporte y lo que la vista real emitió antes de montarla o dejó en el búfer del socket al darse de baja',
        attr.inDemo.length === 0 && attr.unexplained.length === 0 && attr.wsInDemo.length === 0 && dataFrames.length <= attr.wsBefore.length + attr.wsFlushed.length
          && !inDemo.some((r) => /\/(storage|functions)\/v1\//.test(r.path)) && attr.coverage.net > 0 && attr.coverage.page >= attr.coverage.net,
        `registro de la página ${attr.coverage.page} de ${attr.coverage.net} peticiones de datos de la sesión · ${JSON.stringify(familyCount(inDemo))} · datos con la demo montada ${callList(attr.inDemo)} · de la vista real antes de montarla ${callList(attr.before)} · sin explicar ${callList(attr.unexplained)} · tiempo real: con la demo montada ${attr.wsInDemo.length}, vaciado del búfer de la vista real ${attr.wsFlushed.map((c) => String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')).join(', ') || 0}, suscripciones ${joins.length}, mensajes de datos ${dataFrames.length}, transporte ${rtSent.length - dataFrames.length}, sockets abiertos ${opened.length} (conectados ${opened.filter((s) => s.received > 0).length})`);
      // Salida: aviso fuera, parámetros guardados y lectura real por su camino habitual.
      await page.getByTestId('demo-exit').click();
      await page.getByTestId('demo-banner').waitFor({ state: 'detached' });
      await page.getByTestId('demo-enter').waitFor({ timeout: 20000 });
      await sleep(1200);
      const after = windowOf(w, t1).filter((r) => r.family === 'datos').map((r) => r.path);
      const exitUrl = new URL(page.url());
      check('D.6', 'salir: sin aviso, vista real restaurada (parámetros previos) y datos reales releídos por su camino habitual',
        exitUrl.search === '' && after.some((p) => /athletes_profile/.test(p)) && after.some((p) => /get_coach_roster_activity/.test(p)),
        `url «${exitUrl.search}» · lecturas ${[...new Set(after)].join(', ')}`);
      // Recarga con la demo activa: se descarta.
      await page.getByTestId('demo-enter').click();
      await page.getByTestId('demo-banner').waitFor();
      await page.reload();
      await page.locator('#genesis-cc-main').waitFor();
      await sleep(800);
      check('D.7', 'recargar con la demo activa la descarta (vive solo en memoria)', (await page.getByTestId('demo-banner').count()) === 0);
      // Cerrar sesión durante la demo es real. (Tras la recarga la vista real es «Hoy», que la demo dejó en la URL: se entra desde Ayuda.)
      await openHelp(page);
      await page.getByTestId('help-demo').click();
      await page.getByTestId('demo-banner').waitFor();
      await page.getByRole('button', { name: L.es.signOut, exact: true }).click();
      const out = await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
      await login(page, w, 'ci');
      await sleep(600);
      check('D.8', '«Cerrar sesión» durante la demo cierra la sesión real; al volver a entrar no hay demo', out && (await page.getByTestId('demo-banner').count()) === 0);
      if (w.errors.length) check('D.E1', 'sin errores en la demo de Ignición', false, w.errors.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }

  // D9–D10 · Coach Evolución: «Hoy» real (lectura + métrica, 0 analítica) y demo desde Ayuda (9 atletas, sin señales Élite ni
  // dolor con v2 apagada, sin analítica), sin red de datos.
  {
    const { ctx, page, w } = await openAs('cv');
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      const t0 = Date.now();
      await page.getByRole('button', { name: 'Hoy', exact: true }).first().click();
      await page.getByTestId('coach-triage').waitFor();
      await page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor({ timeout: 30000 });
      await sleep(1500);
      const real = windowOf(w, t0);
      const reads = real.filter((r) => /genesis_coach_triage$/.test(r.path));
      const metric = real.filter((r) => /genesis_pilot_metric$/.test(r.path)).length;
      const analytics = real.filter((r) => /genesis_commercial_analytics$/.test(r.path)).length;
      check('D.9', '«Hoy» real: su patrón de lectura (1 lectura READ y la métrica TRIAGE_VIEW) y 0 llamadas a Embudos y cohortes',
        reads.length === 1 && reads[0].action === 'READ' && metric === 1 && analytics === 0, `lecturas ${reads.map((r) => r.action).join(',')} · métrica ${metric} · analítica ${analytics}`);
      const t1 = Date.now();
      await openHelp(page);
      await page.getByTestId('help-demo').click();
      await page.getByTestId('demo-banner').waitFor();
      await page.getByTestId('triage-card').first().waitFor();
      const cards = await page.getByTestId('triage-card').evaluateAll((els) => els.map((el) => el.dataset.category));
      await page.getByRole('button', { name: 'Mi Tribu', exact: true }).first().click();
      await page.locator('#genesis-cc-main button').filter({ hasText: 'Ana Demo' }).first().waitFor({ timeout: 15000 });
      const rosterRows = await page.locator('#genesis-cc-main button').filter({ hasText: 'Demo' }).count();
      const analyticsNav = await page.locator('[data-tour="nav-ANALYTICS"]').count();
      const attr = await demoAttribution(page, w, t1);
      check('D.10', 'demo Evolución desde Ayuda: 9 atletas, sin Women’s/inactividad/cobertura ni dolor (v2 apagada), sin analítica y 0 rutas de datos con la demo montada',
        rosterRows === 9 && cards.length > 0 && !cards.some((c) => ['WOMENS', 'INACTIVITY', 'COVERAGE', 'PAIN_SIGNAL'].includes(c)) && analyticsNav === 0
          && attr.inDemo.length === 0 && attr.unexplained.length === 0 && attr.wsInDemo.length === 0,
        `roster ${rosterRows} · ${[...new Set(cards)].join(',')} · analítica ${analyticsNav} · datos con la demo montada ${callList(attr.inDemo)} · de la vista real antes de montarla ${callList(attr.before)} · sin explicar ${callList(attr.unexplained)} · socket con la demo montada ${attr.wsInDemo.map((c) => `${c.event} ${String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')}`).join(', ') || 0}, vaciado del búfer de la vista real ${attr.wsFlushed.map((c) => String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')).join(', ') || 0}, antes ${attr.wsBefore.map((c) => c.event).join(', ') || 0}`);
      // Salida desde Ayuda (la del aviso se prueba en D.6): el botón indica la demo activa, Ayuda se cierra y vuelve la vista real.
      await openHelp(page);
      const helpDemo = page.getByTestId('help-demo');
      const helpState = await helpDemo.getAttribute('data-state');
      const helpLabel = (await helpDemo.innerText()).trim();
      await helpDemo.click();
      await page.getByTestId('demo-banner').waitFor({ state: 'detached' });
      await page.locator('[data-testid="help-dialog"][open]').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
      const helpClosed = (await page.locator('[data-testid="help-dialog"][open]').count()) === 0;
      const back = new URL(page.url());
      check('D.11', 'salir desde Ayuda de la demo abierta desde «Hoy»: el botón indica la demo activa, Ayuda se cierra y vuelve la vista real guardada',
        helpState === 'active' && helpClosed && back.searchParams.get('view') === 'today' && w.errors.length === 0,
        `botón «${helpLabel}» (${helpState}) · Ayuda ${helpClosed ? 'cerrada' : 'abierta'} · «${back.search}» · ${w.errors.slice(0, 2).join(' | ')}`);
    } finally { await ctx.close(); }
  }

  // D12–D14 · Coach Élite: 10 atletas con señales Élite; «Embudos y cohortes» de ejemplo sin red; CSV rotulado; móvil.
  for (const theme of ['dark', 'light']) {
    setCoachTheme(theme);
    const mobile = theme === 'light';
    const { ctx, page, w } = await openAs('ce', { viewport: mobile ? MOBILE : DESKTOP });
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      const t0 = Date.now();
      await openHelp(page);
      await page.getByTestId('help-demo').click();
      await page.getByTestId('demo-banner').waitFor();
      await page.getByTestId('triage-card').first().waitFor();
      const cards = await page.getByTestId('triage-card').evaluateAll((els) => els.map((el) => el.dataset.category));
      await contrastCheck(`D.C${mobile ? 'm' : 'd'}`, `aviso del Modo Ejemplo (${theme === 'dark' ? 'oscuro, escritorio' : 'claro, móvil'})`, page, '[data-testid="demo-banner"]');
      const bannerBox = await page.getByTestId('demo-banner').boundingBox();
      const exitHit = await page.getByTestId('demo-exit').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return Boolean(top && (top === el || el.contains(top)));
      });
      if (!mobile) {
        await page.locator('[data-tour="nav-ANALYTICS"]').first().click();
        await page.getByTestId('ca-funnel').waitFor({ timeout: 20000 });
        const meta = await page.getByTestId('commercial-analytics').textContent();
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('ca-export').click()]);
        const name = download.suggestedFilename();
        const csv = readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
        const attr = await demoAttribution(page, w, t0);
        const parts = {
          señales: cards.some((c) => ['WOMENS', 'INACTIVITY', 'COVERAGE'].includes(c)),
          rótulo: /ejemplo-datos-ficticios/.test(meta),
          nombre: /^genesis-ejemplo-datos-ficticios-coach-funnel-/.test(name),
          fila: /,NOTE,EXAMPLE,/.test(csv[1] ?? ''),
          red: attr.inDemo.length === 0 && attr.unexplained.length === 0,
          socket: attr.wsInDemo.length === 0,
        };
        check('D.12', 'demo Élite: 10 atletas con señales Élite (Women’s, inactividad, cobertura); Embudos y cohortes de ejemplo sin red; CSV rotulado y nombre propio',
          Object.values(parts).every(Boolean),
          `${Object.entries(parts).filter(([, ok]) => !ok).map(([k2]) => `falla ${k2}`).join(' · ') || 'todo correcto'} · ${[...new Set(cards)].join(',')} · «${name}» · fila 1 «${(csv[1] ?? '').slice(0, 140)}» · datos con la demo montada ${callList(attr.inDemo)} · de la vista real antes de montarla ${callList(attr.before)} · sin explicar ${callList(attr.unexplained)} · socket con la demo montada ${attr.wsInDemo.map((c) => `${c.event} ${String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')}`).join(', ') || 0}, vaciado del búfer de la vista real ${attr.wsFlushed.map((c) => String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>')).join(', ') || 0}, antes ${attr.wsBefore.map((c) => c.event).join(', ') || 0}`);
      }
      check(`D.13${mobile ? 'm' : 'd'}`, `aviso del Modo Ejemplo visible y con salida operable (${mobile ? 'móvil' : 'escritorio'})`, Boolean(bannerBox && bannerBox.y >= 0 && bannerBox.y < 220) && exitHit,
        `aviso y=${Math.round(bannerBox?.y ?? -1)} · salida ${exitHit}`);
      await page.getByTestId('demo-exit').click();
      await page.getByTestId('demo-banner').waitFor({ state: 'detached' });
      if (w.errors.length) check(`D.E${mobile ? 'm' : 'd'}`, 'sin errores en la demo Élite', false, w.errors.slice(0, 3).join(' | '));
    } finally { await ctx.close(); }
  }
  setCoachTheme('dark');

  // D15 · Error de la carga real: estado de error con reintento (nunca el vacío engañoso); el reintento carga lo real.
  {
    let failing = true;
    const { ctx, page, w } = await openAs('cv', {
      beforeLogin: async (p, watcher) => {
        watcher.expect.push({ http: (path, status) => path === '/rest/v1/athletes_profile' && status === 503, kind: 'inyectado', console: /Error:/ });
        await p.route('**/rest/v1/athletes_profile?select=id%2Cuser_id%2Cfull_name*', (route) => (failing
          ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"QA F7.3: fallo inyectado"}' })
          : route.continue()));
      },
    });
    try {
      await page.getByTestId('coach-load-error').waitFor({ timeout: 20000 });
      const text = await page.getByTestId('coach-load-error').textContent();
      const empty = await page.getByText('Aún no tienes atletas asignados.').count();
      const cta = await page.getByTestId('demo-enter').count();
      failing = false;
      await page.getByTestId('coach-load-retry').click();
      await page.getByTestId('coach-load-error').waitFor({ state: 'detached', timeout: 20000 });
      const rows = await page.locator('#genesis-cc-main button').filter({ hasText: 'QA' }).count();
      check('D.15', 'error de la carga real: «No se pudo cargar tu roster.» con Reintentar, sin estado vacío ni demo; el reintento muestra el roster real',
        text.includes(L.es.loadError) && empty === 0 && cta === 0 && rows === 2 && w.errors.length === 0, `vacío ${empty} · CTA ${cta} · filas ${rows} · ${w.errors.slice(0, 2).join(' | ')}`);
    } finally { await ctx.close(); }
  }

  // D16 · Inactividad durante la demo: es la real de F7.2b (coach sin «Mantener conectado»: aviso a los 29 min, salida a los
  // 30), con el reloj de Playwright. La salida lleva al acceso con su aviso y la demo deja de existir.
  {
    const MIN = 60 * 1000;
    const { ctx, page, w } = await openAs('ci', {
      beforeLogin: async (p, watcher) => {
        // Como en F7.2b: con el reloj adelantado, un tic de renovación del token puede coincidir con la revocación de la salida
        // (400 refresh_token_not_found). Es inocuo y se registra aparte.
        watcher.expect.push({ http: (path, status, body) => path === '/auth/v1/token' && status === 400 && /refresh_token_not_found/.test(body),
          kind: 'reloj simulado' });
        await p.clock.install();
      },
    });
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      await page.getByTestId('demo-enter').click();
      await page.getByTestId('demo-banner').waitFor();
      await page.clock.fastForward(29 * MIN + 1000);
      const warned = await page.locator('[data-testid="inactivity-warning"][open]').waitFor({ timeout: 10000 }).then(() => true, () => false);
      const bannerWhileWarned = await page.getByTestId('demo-banner').count();
      await page.clock.fastForward(61 * 1000);
      const out = await page.locator('input[type="email"]').first().waitFor({ timeout: 45000 }).then(() => true, () => false);
      const notice = await page.locator('[data-testid="signed-out-notice"]').first().textContent({ timeout: 5000 }).catch(() => '');
      const banner = await page.getByTestId('demo-banner').count();
      check('D.16', 'inactividad durante la demo: la real de F7.2b (aviso a los 29 min, salida a los 30) cierra la sesión, avisa en el acceso y descarta la demo',
        warned && bannerWhileWarned === 1 && out && /inactividad/i.test(notice) && banner === 0 && w.errors.length === 0,
        `aviso ${warned} (demo ${bannerWhileWarned}) · acceso ${out} · «${notice.trim()}» · demo ${banner} · ${w.errors.slice(0, 2).join(' | ')}`);
    } finally { await ctx.close(); }
  }

  // D17 · Vaciado del búfer del socket, de forma determinista. La ruta de Playwright retiene la apertura del socket de tiempo
  // real hasta que la demo está montada: el centro de avisos de la vista real se suscribe y se da de baja sin socket abierto, y
  // Phoenix guarda su `phx_join` y su `phx_leave`. Al liberar el socket, en revisión los envía seguidos con la demo ya montada:
  // la atribución los clasifica como vaciado del búfer de la vista real y no admite ningún otro envío ni llamada de datos. En
  // Docker no hay servicio de tiempo real: el socket no llega a abrir y no se envía nada.
  {
    let release = () => {};
    const gate = new Promise((done) => { release = done; });
    const { ctx, page, w } = await openAs('ci', {
      beforeLogin: (p) => p.routeWebSocket(/\/realtime\/v1\/websocket/, async (ws) => {
        await gate;
        ws.connectToServer();
      }),
    });
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      const t0 = Date.now();
      await page.getByTestId('demo-enter').click();
      await page.getByTestId('demo-banner').waitFor();
      await frames(page, 2);
      const held = await page.evaluate(() => window.__genesisCalls.filter((c) => c.kind === 'ws').length);
      const tRelease = Date.now();
      release();
      if (REVIEW) {
        await page.waitForFunction(() => window.__genesisCalls.some((c) => c.kind === 'ws' && c.event === 'phx_leave' && c.demo), null, { timeout: 20000 })
          .catch(() => {});
      }
      await sleep(REVIEW ? 1500 : 4000);
      const attr = await demoAttribution(page, w, t0);
      const topic = (c) => String(c.topic ?? '').replace(/:[0-9a-f-]{36}$/, ':<usuario>');
      const flushed = attr.wsFlushed.map(topic);
      const pairOf = attr.wsFlushed[0];
      const log = await page.evaluate(() => window.__genesisCalls.filter((c) => c.kind === 'ws'));
      const pair = pairOf ? log.filter((c) => c.topic === pairOf.topic && c.joinRef === pairOf.joinRef) : [];
      const gap = pair.length === 2 ? pair[1].at - pair[0].at : null;
      const network = w.sockets.flatMap((s) => s.sent).filter((f) => f.at >= tRelease).map((f) => `${f.event} ${topic(f)}`);
      const clean = attr.inDemo.length === 0 && attr.unexplained.length === 0 && attr.wsInDemo.length === 0 && w.errors.length === 0;
      report.realtimeFlush = { heldSendsBeforeRelease: held, flushedLeftChannels: flushed, joinLeaveGapMs: gap, socketFramesAfterRelease: network,
        otherSendsWithDemo: attr.wsInDemo.map((c) => `${c.event} ${topic(c)}`), dataWithDemo: attr.inDemo.map((c) => `${c.method} ${c.path}`) };
      check('D.17', REVIEW
        ? 'socket de tiempo real retenido hasta montar la demo: al abrir, el join y el leave guardados del centro de avisos salen seguidos y se clasifican como vaciado del búfer de la vista real; con la demo montada, ningún otro envío ni llamada de datos'
        : 'socket de tiempo real retenido hasta montar la demo (Docker, sin servicio de tiempo real): no llega a abrir y con la demo montada no sale ninguna suscripción, mensaje ni llamada de datos',
      held === 0 && (REVIEW ? flushed.some((t) => /genesis-notifications/.test(t)) : attr.wsFlushed.length === 0) && clean,
      `envíos antes de liberar ${held} · vaciado ${flushed.join(', ') || 0}${gap === null ? '' : ` (${gap} ms entre join y leave)`} · red del socket tras liberar ${network.join(', ') || 0} · otros envíos con la demo montada ${report.realtimeFlush.otherSendsWithDemo.join(', ') || 0} · datos con la demo montada ${callList(attr.inDemo)} · sin explicar ${callList(attr.unexplained)}${w.errors.length ? ` · errores ${w.errors.slice(0, 2).join(' | ')}` : ''}`);
    } finally {
      release();
      await ctx.close();
    }
  }
}

// ------------------------------------------------------------------------------------- bloque help
async function helpBlock() {
  // Guías concretas: Women’s solo para la atleta elegible, con su permiso; escritura v2 apagada: sin sustituciones ni dolor.
  const guideTexts = async (key, opts = {}) => {
    const { ctx, page, w } = await openAs(key, opts);
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      await openHelp(page);
      const guides = await page.locator('[data-testid="help-guides"] > li').evaluateAll((els) => els.map((el) => ({ id: el.dataset.guide, text: el.textContent })));
      // Con el teclado (Tab) hasta la primera guía: `:focus-visible` solo aplica al foco de teclado.
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.tagName === 'SUMMARY')) break;
      }
      const ring = await focusRing(page);
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="help-dialog"][open]').waitFor({ state: 'detached' }).catch(() => {});
      await frames(page, 2);
      const focus = await page.evaluate(() => document.activeElement?.dataset?.testid ?? null);
      return { guides, ring, focus, errors: w.errors };
    } finally { await ctx.close(); }
  };
  const aef = await guideTexts('aef');
  const aem = await guideTexts('aem', { locale: 'en' });
  const womens = aef.guides.find((g) => g.id === 'athlete-womens')?.text ?? '';
  check('H.1', 'Women’s: la atleta elegible ve «Pedir una adaptación» con «Permiso de tu coach Élite»; la no elegible no ve esa guía',
    /Permiso de tu coach Élite/.test(womens) && /Conceder permiso/.test(womens) && !aem.guides.some((g) => g.id === 'athlete-womens'),
    `elegible ${aef.guides.map((g) => g.id).join(',')} · no elegible ${aem.guides.map((g) => g.id).join(',')}`);
  const workout = aef.guides.find((g) => g.id === 'athlete-workout')?.text ?? '';
  check('H.2', 'escritura v2 apagada: la guía de entreno no menciona sustituciones', !/sustituci|substitution/i.test(workout) && /Completar día/.test(workout), workout.slice(0, 140));
  check('H.3', 'Ayuda: foco visible en las guías; Escape cierra y el foco vuelve a «Ayuda»', aef.ring.ok && aef.focus === 'help-open' && aem.focus === 'help-open' && aef.errors.length === 0 && aem.errors.length === 0,
    `${aef.ring.label} · foco ${aef.focus}/${aem.focus}`);
  // Coach con v2 apagada: el paso de entreno no habla de dolor; Super Admin sin guías ni Modo Ejemplo.
  {
    const { ctx, page, w } = await openAs('ce');
    try {
      await page.getByTestId('tour-invitation-start').click();
      let body = '';
      for (let i = 0; i < 6; i += 1) {
        const s = await waitTourReady(page);
        if (s.step === 'training') { body = s.body; break; }
        await page.getByTestId('tour-next').click();
      }
      await page.keyboard.press('Escape');
      check('H.4', 'coach Élite con v2 apagada: «Entreno y alertas» explica tendencias, inactividad y cobertura, sin dolor informado',
        /inactividad/.test(body) && !/dolor/i.test(body) && w.errors.length === 0, body.slice(0, 160));
    } finally { await ctx.close(); }
  }
  {
    const { ctx, page, w } = await openAs('sa', { locale: 'en' });
    try {
      await page.getByTestId('tour-invitation-dismiss').click();
      await openHelp(page);
      const empty = await page.getByText('There are no quick guides for this screen.').count();
      const demo = await page.getByTestId('help-demo').count();
      check('H.5', 'Super Admin: Ayuda con recorrido, sin guías de coach o atleta ni Modo Ejemplo', empty === 1 && demo === 0 && w.errors.length === 0, `vacío ${empty} · demo ${demo}`);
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
  console.log(`F7.3 · E2E de interfaz en ${report.lab} (${TAG}) · bloque ${ONLY} · ${LABEL}`);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f73-ui-review' : 'f73-ui');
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
  if (wants('sidebar')) await sidebarBlock();
  if (wants('tours')) await toursBlock();
  if (wants('demo')) await demoBlock();
  if (wants('help')) await helpBlock();
  exit = 0;
} catch (error) {
  const lines = String(error?.message ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución del E2E', false, [lines[0], lines.find((l) => /waiting for/.test(l))].filter(Boolean).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  await cleanup().catch((error) => check('CLEAN', 'limpieza', false, error.message));
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f73-ui-${ONLY}-${LABEL}-${TAG}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.3 · E2E de interfaz: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

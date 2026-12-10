// F7.2 de diciembre · E2E de INTERFAZ de «Embudos y cohortes» en el laboratorio Docker genesis-f7 o, con --target review, en el
// proyecto de revisión genesis-f5-review (tmavvpogmyhecocmhrtz). Nunca producción.
//   GENESIS_LAB=genesis-f7 node tools/review/f72-analytics-browser.mjs
//   GENESIS_LAB=genesis-f7 node tools/review/with-review-keys.mjs tools/review/f72-analytics-browser.mjs --target review
// En revisión: cuentas QA con la API de administración de Auth (claves solo en memoria), arnés de F0 redirigido a ellas
// (tools/review/f6-review-common.mjs), limpieza con la instantánea completa y aislamiento por rol también a través de la API
// (JWT reales contra PostgREST: anónimo, atleta, Evolución, Élite y Super Admin).
// Requiere `npm i --no-save playwright-core@1.65.0` y Chrome. Paquete de esta rama compilado con vite build contra el laboratorio
// y servido con vite preview; la candidata se identifica por el commit (HEAD) y el árbol limpio.
// Comprueba: navegación directa, Ctrl+K, recarga y Atrás/Adelante con los filtros en la URL; carga perezosa (el fragmento del
// panel y la RPC solo al abrir la vista; cero llamadas desde «Hoy», el tablero, el roster y la ficha); una llamada por filtro
// efectivo (la medida y los filtros ya vistos no llaman); detalle con ficha y chat; CSV (BOM, CRLF, sin identificadores);
// Evolución sin acceso; Super Admin con plan actual y «ver coach»; contraste AA, nombres accesibles y desbordes en escritorio y
// móvil, ES/EN, tema oscuro y claro; foco visible y movimiento reducido.
// Cuentas sintéticas f0-f72<corrida>-*@example.test con contraseña aleatoria en memoria. Limpieza en `finally`: la base debe
// quedar idéntica a la instantánea inicial (todas las tablas de public/private, auth y storage).
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const targetIndex = process.argv.indexOf('--target');
const REVIEW = targetIndex >= 0 && process.argv[targetIndex + 1] === 'review';
if (targetIndex >= 0 && !REVIEW) throw new Error('--target solo admite «review»');
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const PORT = REVIEW ? 5303 : 5302;
const APP = `http://127.0.0.1:${PORT}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f72/ui-review' : '.lab/f72/ui');
mkdirSync(OUT, { recursive: true });
const rk = REVIEW ? rv.reviewKeys() : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const TAG = `f72${randomBytes(3).toString('hex')}`;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 500) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(8)} ${description}${detail ? ` · ${String(detail).slice(0, 240)}` : ''}`);
};
const one = REVIEW ? (sql) => rv.one(sql) : (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  if (REVIEW) return rv.exec(`begin;\n${sql}\ncommit;`);
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
/** Escritura de una sola sentencia (en revisión, con su propia transacción). */
const write = (sql) => (REVIEW ? rv.exec(sql) : one(`${sql} returning 1`));
const created = [];

// --------------------------------------------------------------------------------------------- datos
const KEYS = ['sa', 'ce', 'cv', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'v1'];
const NAMES = { a1: 'Ángela Núñez', a2: 'Bruno Peña', a3: 'Camila Ibáñez', a4: 'Diego Sáenz', a5: 'Elena Ávila', a6: 'Fabián Ruiz', a7: 'Gala Muñoz', a8: 'Hugo León', v1: 'Iván Gómez' };
const U = {};

function setupSql() {
  const harness = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  const athlete = (key, coach, plan, regDays) => `${key} := pg_temp.f0_athlete(${coach}, '${plan}', '${TAG}-${key}');
  update public.athletes_profile set full_name = '${NAMES[key]} ${TAG}', created_at = now() - interval '${regDays} days' where id = ${key};`;
  return `${harness}
create function pg_temp.f72_prog(p_athlete uuid, p_coach uuid, p_start_days integer, p_days integer, p_status text) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at,
    status, created_by, created_at, updated_at)
  select ap.id, ap.coach_id, ap.b2c_plan, case when ap.b2c_plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, p_days, 'DAY',
    now() - make_interval(days => p_start_days), now() - make_interval(days => p_start_days - p_days), p_status, p_coach,
    now() - make_interval(days => p_start_days), now() - make_interval(days => p_start_days)
  from public.athletes_profile ap where ap.id = p_athlete returning id into v;
  return v;
end $f$;
create function pg_temp.f72_weekly(p_program uuid, p_from_days integer, p_weeks integer) returns void language sql as $f$
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, completed_at, created_at)
  select p.id, p.athlete_id, p.coach_id, 1, (now() - make_interval(days => p_from_days - 7 * w - 1))::date, 'UTC', '{"f72": true}'::jsonb,
    now() - make_interval(days => p_from_days - 7 * w - 1), now() - make_interval(days => p_from_days - 7 * w - 1)
  from public.athlete_programs p cross join generate_series(0, p_weeks - 1) w where p.id = p_program;
$f$;
do $setup$
declare sa uuid; ce uuid; cv uuid; a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; a7 uuid; a8 uuid; v1 uuid; p uuid;
begin
  sa := pg_temp.f0_super_admin('${TAG}-sa');
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  cv := pg_temp.f0_coach('EVOLUCION', '${TAG}-cv');
  update public.coaches_profile set full_name = 'Coach Élite ${TAG}' where user_id = ce;
  update public.coaches_profile set full_name = 'Coach Evolución ${TAG}' where user_id = cv;
  update public.users_master set created_at = now() - interval '80 days' where id in (ce, cv);
  insert into public.audit_logs (user_id, role, event_type, details, created_at)
  select sa, 'SUPER_ADMIN', 'ACCOUNT_APPROVED', jsonb_build_object('target_user_id', x, 'target_role', 'COACH', 'previous_status', 'PENDING',
    'target_status', 'ACTIVE')::text, now() - interval '79 days' from unnest(array[ce, cv]) x;
  ${athlete('a1', 'ce', 'ELITE', 75)}
  p := pg_temp.f72_prog(a1, ce, 70, 84, 'ACTIVE'); perform pg_temp.f72_weekly(p, 70, 10);
  ${athlete('a2', 'ce', 'ELITE', 60)}
  p := pg_temp.f72_prog(a2, ce, 50, 28, 'EXPIRED'); perform pg_temp.f72_weekly(p, 50, 3);
  ${athlete('a3', 'ce', 'ELITE', 40)}
  p := pg_temp.f72_prog(a3, ce, 35, 56, 'ACTIVE'); perform pg_temp.f72_weekly(p, 35, 4);
  ${athlete('a4', 'ce', 'ELITE', 20)}
  ${athlete('a5', 'ce', 'ELITE', 10)}
  p := pg_temp.f72_prog(a5, ce, 5, 28, 'ACTIVE');
  ${athlete('a6', 'ce', 'ELITE', 110)}
  p := pg_temp.f72_prog(a6, ce, 100, 84, 'EXPIRED'); perform pg_temp.f72_weekly(p, 100, 12);
  ${athlete('a7', 'ce', 'ELITE', 110)}
  p := pg_temp.f72_prog(a7, ce, 98, 84, 'EXPIRED'); perform pg_temp.f72_weekly(p, 98, 6);
  ${athlete('a8', 'ce', 'ELITE', 105)}
  p := pg_temp.f72_prog(a8, ce, 96, 84, 'EXPIRED'); perform pg_temp.f72_weekly(p, 96, 12);
  ${athlete('v1', 'cv', 'EVOLUCION', 30)}
  p := pg_temp.f72_prog(v1, cv, 25, 56, 'ACTIVE'); perform pg_temp.f72_weekly(p, 25, 3);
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
  if (one("select to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is not null") !== 't') throw new Error('F7.2 no está aplicada en el laboratorio');
  if (Number(one('select count(*) from private.genesis_time_zone_names')) < 1000) throw new Error('catálogo de zonas vacío: ejecuta private.genesis_time_zone_names_refresh()');
  before = JSON.parse(one(SNAPSHOT_SQL));
  if (REVIEW) {
    // El Super Admin del arnés también nace como COACH (f0_super_admin lo promueve).
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, KEYS.map((key) => ({ key, type: /^[av]\d$/.test(key) ? 'ATHLETE' : 'COACH' })), created, password);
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
  check('SETUP', 'Super Admin, coach Élite (8 atletas con historia), coach Evolución (1 atleta)', Object.keys(U).length === KEYS.length);
}

const setLocale = (userId, locale) => write(`insert into public.user_preferences (user_id, preferred_locale) values ('${userId}', '${locale}')
  on conflict (user_id) do update set preferred_locale = excluded.preferred_locale`);
const setCoachTheme = (theme) => write(`update public.coaches_profile set theme_id = '${theme}' where id = '${U.ce.coach}'`);

// --------------------------------------------------------------------------------------------- aislamiento por rol (API)
// Llamadas reales a la RPC por PostgREST con la sesión de cada perfil (no por la interfaz): anónimo, atleta, coach Evolución,
// coach Élite (solo su cartera; sin filtro de plan) y Super Admin (agregado sin identificadores).
async function roleIsolation() {
  const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
  const as = async (who) => {
    const client = createClient(API, k.anonKey, OPTS);
    if (who) {
      const { error } = await client.auth.signInWithPassword({ email: who.email, password });
      if (error) throw new Error(`inicio de sesión QA ${who.key}: ${error.message}`);
    }
    return client;
  };
  const call = async (client, action, payload = {}) => {
    const { data, error } = await client.rpc('genesis_commercial_analytics', { p_action: action, p_payload: payload });
    return { data, code: error?.code ?? null, message: error?.message ?? '' };
  };
  const anon = await call(await as(null), 'FUNNEL');
  const athlete = await call(await as(U.a1), 'FUNNEL');
  const evo = await as(U.cv);
  const evoFunnel = await call(evo, 'FUNNEL');
  const evoDetail = await call(evo, 'DETAIL', { view: 'FUNNEL', stage: 'ENTRY' });
  check('RL.1', 'API sin sesión, atleta y coach Evolución: rechazados (anónimo sin EXECUTE; ACCESS_DENIED; PLAN_REQUIRED en agregado y detalle)',
    anon.code !== null && anon.data === null && athlete.code === '42501' && /GENESIS_ANALYTICS_ACCESS_DENIED/.test(athlete.message)
      && evoFunnel.code === '42501' && /PLAN_REQUIRED/.test(evoFunnel.message) && evoDetail.code === '42501' && /PLAN_REQUIRED/.test(evoDetail.message),
    `anon ${anon.code} · atleta ${athlete.code} ${athlete.message.slice(0, 40)} · evolución ${evoFunnel.code}/${evoDetail.code}`);
  const elite = await as(U.ce);
  const ownIds = new Set(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'].map((key) => U[key].athlete));
  const detail = [];
  for (const status of ['REACHED', 'NOT_REACHED', 'FUTURE', 'UNKNOWN']) {
    const r = await call(elite, 'DETAIL', { range: 'ALL', view: 'FUNNEL', stage: 'ENTRY', status, page: '0' });
    if (r.code) detail.push({ status, error: r.code });
    for (const item of r.data?.items ?? []) detail.push({ status, athleteId: item.athleteId });
  }
  const funnel = await call(elite, 'FUNNEL', { range: 'ALL' });
  const planFilter = await call(elite, 'FUNNEL', { plan: 'ELITE' });
  const ids = detail.map((d) => d.athleteId).filter(Boolean);
  check('RL.2', 'API coach Élite: el detalle de la entrada («Todo») solo trae su cartera (8 atletas propios, ninguno ajeno ni el de Evolución); el agregado no lleva identificadores; sin filtro de plan',
    !detail.some((d) => d.error) && ids.length === 8 && ids.every((id) => ownIds.has(id)) && !ids.includes(U.v1.athlete)
      && !funnel.code && !UUID_TEXT.test(JSON.stringify(funnel.data)) && planFilter.code === '22023' && /PLAN_FILTER_INVALID/.test(planFilter.message),
    `${ids.length} en el detalle · ajenos ${ids.filter((id) => !ownIds.has(id)).length} · filtro de plan ${planFilter.code}`);
  const admin = await as(U.sa);
  const adminFunnel = await call(admin, 'FUNNEL', { range: 'ALL', plan: 'ELITE' });
  const adminCohort = await call(admin, 'COHORT', { range: 'ALL' });
  check('RL.3', 'API Super Admin: embudo y cohortes de coaches sin identificadores (el detalle es el único con ids, solo al abrirlo)',
    !adminFunnel.code && !adminCohort.code && !UUID_TEXT.test(JSON.stringify(adminFunnel.data)) && !UUID_TEXT.test(JSON.stringify(adminCohort.data)),
    `${adminFunnel.code ?? 'ok'} · ${adminCohort.code ?? 'ok'}`);
}

// --------------------------------------------------------------------------------------------- auditoría en la página
async function audit(page, selectors) {
  return page.evaluate((sels) => {
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const parse = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return { rgb: [d[0], d[1], d[2]], a: d[3] / 255 }; };
    const mix = (top, a, base) => top.map((v, i) => v * a + base[i] * (1 - a));
    const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const background = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c.a > 0) layers.push(c); if (c.a >= 0.999) break; }
      let base = layers.length && layers[layers.length - 1].a >= 0.999 ? layers.pop().rgb : [255, 255, 255];
      for (const layer of layers.reverse()) base = mix(layer.rgb, layer.a, base);
      return base;
    };
    const opacity = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
    let measured = 0; const failures = []; let worst = null; const seen = new Set();
    for (const sel of sels) {
      for (const root of document.querySelectorAll(sel)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (seen.has(n)) continue; seen.add(n);
          const text = n.textContent.replace(/\s+/g, ' ').trim(); const el = n.parentElement;
          if (!text || !el || el.closest('option, script, style, [aria-hidden="true"], .sr-only')) continue;
          const st = getComputedStyle(el);
          if (st.visibility === 'hidden' || st.display === 'none' || !el.getClientRects().length) continue;
          if (el.closest('button:disabled, select:disabled, [aria-disabled="true"]')) continue;
          const bg = background(el); const fgc = parse(st.color); const fg = mix(mix(fgc.rgb, fgc.a, bg), opacity(el), bg);
          const r = Math.round(ratio(fg, bg) * 100) / 100; const size = parseFloat(st.fontSize);
          const min = size >= 24 || (Number(st.fontWeight) >= 700 && size >= 18.66) ? 3 : 4.5;
          measured += 1;
          if (!worst || r < worst.ratio) worst = { ratio: r, text: text.slice(0, 60) };
          if (r < min) failures.push({ ratio: r, min, text: text.slice(0, 50), cls: String(el.className || '').slice(0, 70) });
        }
      }
    }
    const unnamed = [];
    for (const sel of sels) for (const root of document.querySelectorAll(sel)) {
      for (const el of root.querySelectorAll('button, a[href], select, input')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const name = (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!name) unnamed.push(el.outerHTML.slice(0, 100));
      }
    }
    // Recorte: cualquier elemento visible del panel que se salga del viewport (fuera de un contenedor con desplazamiento propio).
    const clipped = [];
    for (const sel of sels) for (const root of document.querySelectorAll(sel)) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        if (el.closest('.genesis-ca__scroll') && !el.classList.contains('genesis-ca__scroll')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.right > window.innerWidth + 1) clipped.push(`${String(el.className || el.tagName).slice(0, 40)}@${Math.round(r.right)}`);
      }
    }
    return { measured, failures, worst, unnamed, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, clipped };
  }, selectors);
}
function assess(id, label, result) {
  check(`${id}.C`, `${label}: contraste AA`, result.measured > 0 && result.failures.length === 0,
    `${result.measured} textos · peor ${result.worst?.ratio ?? '—'}:1 («${result.worst?.text ?? ''}»)${result.failures.length ? ` · ${JSON.stringify(result.failures.slice(0, 3))}` : ''}`);
  check(`${id}.N`, `${label}: controles con nombre accesible`, result.unnamed.length === 0, result.unnamed.slice(0, 2).join(' | '));
  check(`${id}.L`, `${label}: sin desbordamiento horizontal ni recortes (todo dentro del viewport salvo tablas con desplazamiento propio)`,
    !result.overflow && result.clipped.length === 0, result.clipped.slice(0, 4).join(' | '));
}

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
let server = null;
let forbidden = 0;
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, tag: TAG };

async function session(who, { viewport = DESKTOP, locale = 'es', adminTheme = null, motion = 'reduce' } = {}) {
  setLocale(who.user, locale);
  const context = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City',
    colorScheme: adminTheme === 'light' ? 'light' : 'dark', reducedMotion: motion, hasTouch: viewport.width < 600, acceptDownloads: true });
  await context.addInitScript(([loc, theme]) => {
    window.localStorage.setItem('genesis.preferred-locale', loc);
    if (theme) window.localStorage.setItem('genesis_admin_theme', theme);
  }, [locale, adminTheme]);
  await context.route('**/*', (route) => {
    if (route.request().url().includes(FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  const calls = [];
  const chunks = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/realtime\/v1\/websocket|CHANNEL_ERROR|status of 503|PGRST303|JWT issued at future|athlete boundary/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.includes('CommercialAnalyticsPanel')) chunks.push(url.pathname);
    if (url.host !== API_HOST || !url.pathname.endsWith('/rpc/genesis_commercial_analytics')) return;
    let body = {};
    try { body = JSON.parse(r.postData() || '{}'); } catch { body = {}; }
    calls.push({ action: body.p_action, payload: body.p_payload, at: Date.now() });
  });
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill(who.email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(/\/(coach|super-admin)/, { timeout: 60000 });
  return { context, page, errors, calls, chunks };
}

const shot = (page, name) => page.screenshot({ path: resolve(OUT, `${name}.png`), fullPage: true }).catch(() => {});
const urlOf = (page) => { const u = new URL(page.url()); return `${u.pathname}${u.search}`; };
const visibleNav = (page) => page.locator('nav.genesis-cc-nav:visible');
const ready = (page) => page.locator('[data-testid="commercial-analytics"][aria-busy="false"]').waitFor({ timeout: 30000 });
const settle = async (page) => { await ready(page); await sleep(250); };
/** Descarga el CSV del panel; si no llega, falla con el estado del botón y los errores de la página. */
async function downloadCsv(s, file) {
  const button = s.page.locator('[data-testid="ca-export"]');
  const waiting = s.page.waitForEvent('download', { timeout: 15000 }).catch((error) => error);
  const clicked = await button.click({ timeout: 10000 }).then(() => null, (error) => error);
  const download = await waiting;
  if (clicked || download instanceof Error) {
    const state = await button.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const open = [...document.querySelectorAll('dialog')].filter((d) => d.open).map((d) => `${d.className}|${d.dataset.testid || ''}|${d.getAttribute('aria-labelledby') || ''}|${d.innerText.slice(0, 60).replace(/\s+/g, ' ')}`);
      return { disabled: b.disabled, top: top === b || b.contains(top) ? 'self' : String(top?.className || top?.tagName).slice(0, 80), open };
    }).catch(() => null);
    const why = String((clicked || download).message || '').split(String.fromCharCode(10)).filter((l) => /intercept|enabled|visible|stable|Timeout/.test(l)).slice(0, 3).join(' / ');
    await shot(s.page, 'download-blocked');
    throw new Error(`sin descarga: ${why} · botón ${JSON.stringify(state)} · errores ${s.errors.slice(0, 3).join(' | ')}`);
  }
  await download.saveAs(file);
  return download.suggestedFilename();
}
async function openPalette(page) {
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="command-palette-input"]').waitFor();
}

// ---------------------------------------------------------------------------------------------------- coach Élite escritorio
async function coachDesktop() {
  const s = await session(U.ce, { viewport: DESKTOP, locale: 'es' });
  const { page } = s;
  try {
    // Roster, «Hoy» (lista y tablero) y la ficha: ni la RPC de analítica ni el fragmento del panel.
    await page.goto(`${APP}/coach`);
    await page.locator('nav.genesis-cc-nav:visible [data-view="ROSTER"]').waitFor();
    await page.goto(`${APP}/coach?view=today`);
    await page.locator('[data-testid="triage-layout"]').waitFor();
    await page.goto(`${APP}/coach?view=today&layout=board`);
    await sleep(1200);
    await page.goto(`${APP}/coach/client/${U.a1.athlete}?tab=overview`);
    await sleep(1800);
    await page.goto(`${APP}/coach?view=tracking`);
    await sleep(800);
    check('L.1', 'Roster, «Hoy» (lista y tablero), Seguimiento y ficha: 0 llamadas de analítica y fragmento del panel sin descargar',
      s.calls.length === 0 && s.chunks.length === 0, `${s.calls.length} llamadas · ${s.chunks.length} fragmentos`);

    // Navegación directa desde el menú: una sola llamada (FUNNEL 90) y el fragmento se descarga ahora.
    await page.goto(`${APP}/coach`);
    await visibleNav(page).locator('[data-view="ANALYTICS"]').click();
    await settle(page);
    check('N.1', 'Menú → «Embudos y cohortes»: URL ?view=analytics, 1 llamada FUNNEL con rango 90 y zona del navegador; fragmento cargado al abrir',
      urlOf(page) === '/coach?view=analytics' && s.calls.length === 1 && s.calls[0].action === 'FUNNEL' && s.calls[0].payload?.range === '90'
        && s.calls[0].payload?.zone === 'America/Mexico_City' && s.chunks.length >= 1, `${urlOf(page)} · ${JSON.stringify(s.calls)}`);
    const stages = await page.locator('[data-testid="ca-funnel"] [data-stage]').evaluateAll((els) => els.map((e) => e.dataset.stage));
    check('F.1', 'Embudo: 6 etapas en orden (alta → programa → plan verificable → S4 → S8 → S10)', stages.join(',') === 'ENTRY,PROGRAM,PLAN,S4,S8,S10', stages.join(','));
    const entryText = await page.locator('[data-stage="ENTRY"] .genesis-ca__stage-count').innerText();
    check('F.2', 'Alta del periodo de 90 días = 5 (los registrados hace 105–110 días quedan fuera)', entryText.trim() === '5', entryText);
    const comparison = await page.locator('[data-testid="ca-comparison"]').innerText();
    check('F.3', 'Comparación oculta con motivo en texto (cobertura o muestra)', /Comparación oculta/.test(comparison), comparison);
    await page.locator('[data-stage="S4"]').hover();
    const readout = await page.locator('[data-testid="ca-readout"]').innerText();
    check('F.4', 'Lectura bajo el puntero con cifra, tasa del paso y denominador', /Semana 4: \d+ · .*del paso anterior \(\d+\/\d+\)/.test(readout), readout);
    assess('CE1', 'coach Élite escritorio ES oscuro · embudo', await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, 'coach-desktop-funnel');

    // Filtros efectivos: 30 → 1 llamada; volver a 90 → 0 (caché); pestaña Cohortes → 1; medida → 0; volver a Embudo → 0.
    let n = s.calls.length;
    await page.locator('[data-testid="ca-range"] [data-value="30"]').click();
    await settle(page);
    const r30 = s.calls.length - n; n = s.calls.length;
    await page.locator('[data-testid="ca-range"] [data-value="90"]').click();
    await settle(page);
    const r90 = s.calls.length - n; n = s.calls.length;
    await page.locator('[data-testid="ca-tab"] [data-value="COHORT"]').click();
    await page.locator('[data-testid="ca-heatmap"]').waitFor();
    await settle(page);
    const rc = s.calls.length - n; n = s.calls.length;
    await page.locator('[data-testid="ca-measure"] [data-value="VIGENCY"]').click();
    await page.locator('[data-testid="ca-heatmap"][data-measure="VIGENCY"]').waitFor();
    await page.locator('[data-testid="ca-measure"] [data-value="CONTINUITY"]').click();
    await page.locator('[data-testid="ca-heatmap"][data-measure="CONTINUITY"]').waitFor();
    await sleep(300);
    const rm = s.calls.length - n; n = s.calls.length;
    check('LZ.1', 'Una llamada por filtro efectivo: 30 días = 1, volver a 90 = 0, Cohortes = 1, cambiar de medida = 0',
      r30 === 1 && r90 === 0 && rc === 1 && rm === 0, `30:${r30} 90:${r90} cohortes:${rc} medida:${rm}`);
    check('U.1', 'Filtros en la URL sin valores por defecto', urlOf(page) === '/coach?view=analytics&ca=cohort&measure=continuity', urlOf(page));
    const months = await page.locator('[data-testid="ca-heatmap"] tbody th[scope="row"]').allInnerTexts();
    check('H.1', 'Mapa de calor: cohortes por mes de inicio del programa de origen (al menos 2 meses)', months.length >= 2, months.join(' | '));
    const cells = await page.locator('[data-testid="ca-heatmap"] .genesis-ca__cell').evaluateAll((els) => els.map((e) => ({ state: e.dataset.state, level: e.dataset.level, text: e.innerText.replace(/\s+/g, ' ').trim(), label: e.getAttribute('aria-label') })));
    check('H.2', 'Cada celda lleva texto (tasa con n/denominador o estado en palabras) y nombre accesible; el color solo con evidencia suficiente',
      cells.length > 0 && cells.every((c) => c.text && c.label && (c.level === 'none' || c.state === 'MEASURED')), JSON.stringify(cells.slice(0, 4)));
    await page.locator('[data-testid="ca-measure"] [data-value="ACTIVITY"]').click();
    await page.locator('[data-testid="ca-heatmap"][data-measure="ACTIVITY"]').waitFor();
    assess('CE2', 'coach Élite escritorio ES oscuro · cohortes', await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, 'coach-desktop-cohorts');

    // Foco visible con teclado en una celda.
    const firstCell = page.locator('[data-testid="ca-heatmap"] .genesis-ca__cell:not(:disabled)').first();
    await firstCell.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const outline = await page.evaluate(() => { const el = document.activeElement; const st = getComputedStyle(el); return { style: st.outlineStyle, width: parseFloat(st.outlineWidth), color: st.outlineColor, cls: String(el.className) }; });
    check('A.1', 'Foco visible con teclado en las celdas (contorno sólido ≥ 2 px)', outline.style === 'solid' && outline.width >= 2 && /genesis-ca__cell/.test(outline.cls), JSON.stringify(outline));

    // Detalle de celda: una llamada DETAIL, nombres y enlaces autorizados.
    n = s.calls.length;
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="ca-detail"]').waitFor();
    await page.locator('[data-testid="ca-detail-list"], [data-testid="ca-detail"] .genesis-ca__empty').first().waitFor();
    const detailCalls = s.calls.slice(n);
    const detailText = await page.locator('[data-testid="ca-detail"]').innerText();
    check('D.1', 'Celda → detalle: 1 llamada DETAIL (COHORT) con mes, columna y medida; sin identificadores visibles',
      detailCalls.length === 1 && detailCalls[0].action === 'DETAIL' && detailCalls[0].payload?.view === 'COHORT' && !UUID_TEXT.test(detailText),
      JSON.stringify(detailCalls));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.genesis-ca__dialog')?.open);

    // Detalle de etapa del embudo con ficha y chat.
    await page.locator('[data-testid="ca-tab"] [data-value="FUNNEL"]').click();
    await settle(page);
    n = s.calls.length;
    await page.locator('[data-stage="PROGRAM"]').click();
    await page.locator('[data-testid="ca-detail-list"]').waitFor();
    const items = await page.locator('[data-testid="ca-detail-list"] li').allInnerTexts();
    const chat = await page.locator('[data-testid="ca-detail-list"] li').filter({ hasText: NAMES.a1 }).getByRole('button', { name: 'Abrir chat' }).count();
    check('D.2', 'Etapa → detalle: «Alcanzado» lista a los 4 atletas con programa (Ángela, Bruno, Camila, Elena), con «Abrir ficha» y «Abrir chat»',
      s.calls.length - n === 1 && items.length === 4 && [NAMES.a1, NAMES.a2, NAMES.a3, NAMES.a5].every((name) => items.some((t) => t.includes(name))) && chat === 1,
      `${items.length} · ${items.map((t) => t.split('\n')[0]).join(' | ')}`);
    await page.locator('[data-testid="ca-detail-status"] [data-value="NOT_REACHED"]').click();
    await page.waitForFunction((name) => document.querySelector('[data-testid="ca-detail"]')?.innerText.includes(name), NAMES.a4);
    check('D.3', '«No alcanzado» muestra al atleta sin programa (Diego)', (await page.locator('[data-testid="ca-detail"]').innerText()).includes(NAMES.a4));
    assess('CE3', 'coach Élite escritorio ES oscuro · detalle', await audit(page, ['[data-testid="ca-detail"]']));
    await page.locator('[data-testid="ca-detail-status"] [data-value="REACHED"]').click();
    await page.evaluate(() => { window.__caPanel = document.querySelector('[data-testid="commercial-analytics"]'); });
    await page.locator('[data-testid="ca-detail-list"] li').filter({ hasText: NAMES.a1 }).getByRole('button', { name: 'Abrir ficha' }).click();
    await page.waitForURL(/\/coach\/client\//);
    await page.locator('[data-testid="commercial-analytics"]').waitFor({ state: 'detached' });
    check('D.4', '«Abrir ficha» lleva a la ficha autorizada', urlOf(page) === `/coach/client/${U.a1.athlete}?tab=overview`, urlOf(page));
    // Atrás vuelve a la analítica con sus filtros (embudo, 90).
    n = s.calls.length;
    await page.goBack();
    await settle(page);
    const remount = await page.evaluate(() => ({ same: window.__caPanel === document.querySelector('[data-testid="commercial-analytics"]'),
      marker: typeof window.__caPanel, open: [...document.querySelectorAll('dialog')].filter((d) => d.open).length }));
    check('B.1', 'Atrás desde la ficha: vuelve a «Embudos y cohortes» con la URL intacta, el panel se monta de nuevo (1 llamada) y sin diálogo abierto',
      urlOf(page) === '/coach?view=analytics' && !remount.same && remount.open === 0 && s.calls.length - n === 1,
      `${urlOf(page)} · ${JSON.stringify(remount)} · llamadas ${s.calls.length - n}`);

    // CSV.
    const file = resolve(OUT, 'coach-funnel.csv');
    const fileName = await downloadCsv(s, file);
    const raw = readFileSync(file, 'utf8');
    const lines = raw.replace(/^\uFEFF/, '').split('\r\n');
    check('X.1', 'CSV: BOM UTF-8, CRLF, cabecera de agregados, filas de etapas y cobertura, sin identificadores ni nombres',
      raw.startsWith('\uFEFF') && lines[0].startsWith('scope,view,range,window_from') && lines.some((l) => l.includes(',STAGE,S4,')) && lines.some((l) => l.includes(',COVERAGE,'))
        && !UUID_TEXT.test(raw) && !Object.values(NAMES).some((name) => raw.includes(name)), `${lines.length} líneas · ${fileName}`);

    // Recarga con filtros y Atrás/Adelante entre vistas.
    await page.goto(`${APP}/coach?view=analytics&ca=cohort&range=180&measure=vigency`);
    await page.locator('[data-testid="ca-heatmap"][data-measure="VIGENCY"]').waitFor();
    const pressed = await page.locator('[data-testid="ca-range"] [aria-pressed="true"]').getAttribute('data-value');
    check('U.2', 'Enlace directo / recarga con ?ca=cohort&range=180&measure=vigency restaura pestaña, periodo y medida', pressed === '180');
    await settle(page);
    const n0 = s.calls.length;
    await visibleNav(page).locator('[data-view="TODAY"]').click();
    await page.locator('[data-testid="triage-layout"]').waitFor();
    await sleep(800);
    const n1 = s.calls.length;
    const todayUrl = urlOf(page);
    await page.goBack();
    await page.locator('[data-testid="ca-heatmap"]').waitFor();
    await settle(page);
    const n2 = s.calls.length;
    const back = urlOf(page);
    await page.goForward();
    await page.locator('[data-testid="triage-layout"]').waitFor();
    await sleep(800);
    const n3 = s.calls.length;
    check('B.2', 'Atrás/Adelante entre «Hoy» y la analítica: «Hoy» sin filtros de analítica y la analítica con los suyos',
      todayUrl === '/coach?view=today' && back === '/coach?view=analytics&ca=cohort&range=180&measure=vigency' && urlOf(page) === '/coach?view=today', `${todayUrl} ← ${back}`);
    check('L.2', '«Hoy» al salir y al volver con Adelante: 0 llamadas de analítica; volver con Atrás a la analítica: 1 (vista reabierta)',
      n1 - n0 === 0 && n2 - n1 === 1 && n3 - n2 === 0, `hoy ${n1 - n0} · atrás ${n2 - n1} · adelante ${n3 - n2}`);

    // Paleta Ctrl+K.
    await openPalette(page);
    await page.locator('[data-testid="command-palette-input"]').pressSequentially('embudo', { delay: 15 });
    await sleep(150);
    const first = await page.locator('[data-testid="command-palette"] [role="option"]').first().getAttribute('data-palette-id');
    await page.keyboard.press('Enter');
    await page.locator('[data-testid="commercial-analytics"]').waitFor();
    check('K.1', 'Ctrl+K «embudo» → primera opción «Embudos y cohortes» y Enter abre la vista', first === 'view:analytics' && urlOf(page).startsWith('/coach?view=analytics'), `${first} · ${urlOf(page)}`);
    check('E.1', 'Sin errores de consola ni de página', s.errors.length === 0, s.errors.slice(0, 3).join(' | '));
  } finally {
    await s.context.close();
  }
}

// ---------------------------------------------------------------------------------------------------- coach Élite móvil EN claro
async function coachMobileLight() {
  setCoachTheme('light');
  const s = await session(U.ce, { viewport: MOBILE, locale: 'en' });
  const { page } = s;
  try {
    await page.goto(`${APP}/coach?view=analytics`);
    await settle(page);
    const title = await page.locator('[data-testid="commercial-analytics"] h2').first().innerText();
    const theme = await page.evaluate(() => document.querySelector('.genesis-theme-root')?.dataset.themeId);
    check('M.1', 'Móvil EN, tema claro: título en inglés y una sola llamada', title === 'Funnels and cohorts' && theme === 'light' && s.calls.length === 1, `${title} · ${theme} · ${s.calls.length}`);
    assess('CE4', 'coach Élite móvil EN claro · embudo', await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, 'coach-mobile-en-light-funnel');
    await page.locator('[data-testid="ca-tab"] [data-value="COHORT"]').click();
    await page.locator('[data-testid="ca-heatmap"]').waitFor();
    await settle(page);
    const head = await page.locator('[data-testid="ca-heatmap"] thead').innerText();
    check('M.2', 'Columnas de cohorte en inglés (W0–W12)', /W0[\s\S]*W12/.test(head), head.replace(/\s+/g, ' '));
    assess('CE5', 'coach Élite móvil EN claro · cohortes', await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, 'coach-mobile-en-light-cohorts');
    // Movimiento reducido: sin animación del indicador de carga ni de entrada.
    const reduced = await page.evaluate(() => { const el = document.createElement('span'); el.className = 'genesis-ca__spin'; document.body.append(el); const a = getComputedStyle(el).animationName; el.remove(); return `${a}|${getComputedStyle(document.querySelector('[data-testid="commercial-analytics"]')).animationName}`; });
    check('R.1', 'prefers-reduced-motion: sin animaciones en el panel', reduced === 'none|none', reduced);
    check('E.2', 'Sin errores de consola ni de página', s.errors.length === 0, s.errors.slice(0, 3).join(' | '));
  } finally {
    await s.context.close();
    setCoachTheme('dark');
  }
  const m = await session(U.ce, { viewport: MOBILE, locale: 'en', motion: 'no-preference' });
  try {
    await m.page.goto(`${APP}/coach?view=analytics`);
    await settle(m.page);
    const anim = await m.page.evaluate(() => { const el = document.createElement('span'); el.className = 'genesis-ca__spin'; document.body.append(el); const a = getComputedStyle(el).animationName; el.remove(); return a; });
    check('R.2', 'Con movimiento permitido el indicador de carga sí gira', anim === 'genesis-ca-spin', anim);
  } finally {
    await m.context.close();
  }
}

// ---------------------------------------------------------------------------------------------------- coach Evolución
async function coachEvolution() {
  const s = await session(U.cv, { viewport: DESKTOP, locale: 'es' });
  const { page } = s;
  try {
    await page.goto(`${APP}/coach?view=analytics`);
    await page.locator('nav.genesis-cc-nav:visible [data-view="ROSTER"][aria-current="page"]').waitFor();
    await sleep(1200);
    const nav = await visibleNav(page).locator('[data-view="ANALYTICS"]').count();
    await openPalette(page);
    await page.locator('[data-testid="command-palette-input"]').pressSequentially('embudo', { delay: 15 });
    await sleep(150);
    const options = await page.locator('[data-testid="command-palette"] [role="option"]').evaluateAll((els) => els.map((e) => e.dataset.paletteId));
    await page.keyboard.press('Escape');
    check('V.1', 'Coach Evolución: sin entrada en el menú ni en la paleta; el enlace directo cae en «Mi Tribu»; 0 llamadas de analítica',
      nav === 0 && !options.includes('view:analytics') && s.calls.length === 0 && s.chunks.length === 0, `menú ${nav} · paleta ${options.join(',')} · ${s.calls.length}`);
  } finally {
    await s.context.close();
  }
}

// ---------------------------------------------------------------------------------------------------- Super Admin
async function superAdmin({ id, label, viewport, locale, theme }) {
  const s = await session(U.sa, { viewport, locale, adminTheme: theme });
  const { page } = s;
  try {
    await page.goto(`${APP}/super-admin`);
    await page.locator('nav.genesis-cc-nav:visible [data-view="DASHBOARD"]').waitFor();
    await sleep(800);
    check(`${id}.L`, `${label}: el resumen no llama a la analítica ni descarga el panel`, s.calls.length === 0 && s.chunks.length === 0, `${s.calls.length}`);
    await visibleNav(page).locator('[data-view="ANALYTICS"]').click();
    await settle(page);
    const stages = await page.locator('[data-testid="ca-funnel"] [data-stage]').evaluateAll((els) => els.map((e) => e.dataset.stage));
    check(`${id}.F`, `${label}: embudo de coaches (registro → licencia → primer atleta → tracción 5+)`, stages.join(',') === 'ENTRY,LICENSE,FIRST_ATHLETE,TRACTION_5'
      && s.calls.length === 1 && s.calls[0].action === 'FUNNEL', `${stages.join(',')} · ${s.calls.length}`);
    assess(`${id}1`, `${label} · embudo`, await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, `admin-${id}-funnel`);
    let n = s.calls.length;
    await page.locator('[data-testid="ca-plan"]').selectOption('ELITE');
    await settle(page);
    check(`${id}.P`, `${label}: «Plan actual» Élite → 1 llamada con plan ELITE y ?plan=elite en la URL`,
      s.calls.length - n === 1 && s.calls.at(-1).payload?.plan === 'ELITE' && /plan=elite/.test(urlOf(page)), `${urlOf(page)}`);
    const entry = await page.locator('[data-stage="ENTRY"] .genesis-ca__stage-count').innerText();
    n = s.calls.length;
    await page.locator('[data-stage="ENTRY"]').click();
    await page.locator('[data-testid="ca-detail-list"]').waitFor();
    const coachItem = page.locator('[data-testid="ca-detail-list"] li').filter({ hasText: `Coach Élite ${TAG}` });
    const evoItem = page.locator('[data-testid="ca-detail-list"] li').filter({ hasText: `Coach Evolución ${TAG}` });
    // En revisión hay otros coaches Élite registrados en los últimos 90 días: la entrada es ≥ 1 y el coach QA debe estar.
    const entryOk = REVIEW ? Number(entry.trim()) >= 1 : entry.trim() === '1';
    check(`${id}.D`, `${label}: detalle con el coach Élite (sin el de Evolución), sin identificadores visibles`,
      entryOk && (await coachItem.count()) === 1 && (await evoItem.count()) === 0 && !UUID_TEXT.test(await page.locator('[data-testid="ca-detail"]').innerText()) && s.calls.length - n === 1, entry);
    await coachItem.getByRole('button').click();
    await page.waitForFunction(() => !document.querySelector('.genesis-ca__dialog')?.open);
    await page.locator(`#genesis-admin-coach-${U.ce.coach}`).waitFor();
    check(`${id}.O`, `${label}: «Ver coach» abre el resumen con ese coach desplegado y limpia los filtros de la URL`,
      urlOf(page) === '/super-admin' && (await page.locator(`#genesis-admin-coach-${U.ce.coach} [aria-expanded="true"]`).count()) === 1, urlOf(page));
    await page.goBack();
    await settle(page);
    await page.locator('[data-testid="ca-tab"] [data-value="COHORT"]').click();
    await page.locator('[data-testid="ca-heatmap"]').waitFor();
    await settle(page);
    const head = await page.locator('[data-testid="ca-heatmap"] thead').innerText();
    check(`${id}.H`, `${label}: cohortes M0–M6 por mes de registro`, /M0[\s\S]*M6/.test(head), head.replace(/\s+/g, ' '));
    assess(`${id}2`, `${label} · cohortes`, await audit(page, ['[data-testid="commercial-analytics"]']));
    await shot(page, `admin-${id}-cohorts`);
    const file = resolve(OUT, `admin-${id}-cohort.csv`);
    const fileName = await downloadCsv(s, file);
    const raw = readFileSync(file, 'utf8');
    check(`${id}.X`, `${label}: CSV de cohortes con plan ELITE, celdas por medida y sin identificadores ni nombres`,
      raw.includes(',COHORT_CELL,') && raw.includes(',ELITE,') && !UUID_TEXT.test(raw) && !raw.includes(TAG), fileName);
    check(`${id}.E`, `${label}: sin errores de consola ni de página`, s.errors.length === 0, s.errors.slice(0, 3).join(' | '));
  } finally {
    await s.context.close();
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
  console.log(`F7.2 · E2E de interfaz en ${report.lab} (${TAG})`);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const outDir = resolve(REPO, '.lab/review-dist', 'f72-ui');
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error('compilación fallida');
  report.commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'public', 'package.json', 'vite.config.js'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  const assets = readdirSync(resolve(outDir, 'assets'));
  const js = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('K0', `paquete compilado contra ${REVIEW ? 'revisión' : 'el laboratorio'}, sin el ref de producción, con el panel en un fragmento propio; candidata ${report.commit.slice(0, 7)}${report.dirty ? ' + cambios sin commit' : ''}`,
    js.includes(API_HOST) && !js.includes(FORBIDDEN_REF) && assets.some((f) => /^CommercialAnalyticsPanel-.*\.js$/.test(f)), assets.filter((f) => f.startsWith('Commercial')).join(','));
  await prepare();
  await roleIsolation();
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  await coachDesktop();
  await coachMobileLight();
  await coachEvolution();
  await superAdmin({ id: 'SA1', label: 'Super Admin escritorio EN claro', viewport: DESKTOP, locale: 'en', theme: 'light' });
  await superAdmin({ id: 'SA2', label: 'Super Admin móvil ES oscuro', viewport: MOBILE, locale: 'es', theme: 'dark' });
  exit = 0;
} catch (error) {
  check('X', 'ejecución del E2E', false, String(error?.message ?? error).split('\n')[0]);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  await cleanup().catch((error) => check('CLEAN', 'limpieza', false, error.message));
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  writeFileSync(resolve(OUT, 'f72-ui.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.2 · E2E de interfaz: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${resolve(OUT, 'f72-ui.json')}`);
  process.exit(report.pass ? 0 : 1);
}

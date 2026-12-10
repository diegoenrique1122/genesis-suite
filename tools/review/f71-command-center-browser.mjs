// F7.1 · E2E de INTERFAZ del Command Center (Coach y Super Admin): marco compartido, vistas en la URL, paleta Ctrl+K / Cmd+K,
// «Decisiones de hoy» / «Tablero de flujo», plazas del servidor, modal de códigos, movimiento y marca blanca. Laboratorio Docker
// genesis-f6 o, con --target review, el proyecto de revisión genesis-f5-review (tmavvpogmyhecocmhrtz; nunca producción).
//   GENESIS_LAB=genesis-f6 node tools/review/f71-command-center-browser.mjs
//   GENESIS_LAB=genesis-f7 node tools/review/f71-command-center-browser.mjs   (regresión de F7.1 con F7.2 aplicada)
//   GENESIS_LAB=genesis-f6 node tools/review/with-review-keys.mjs --with-secret tools/review/f71-command-center-browser.mjs --target review
//   ... --only snooze   -> solo los recorridos de «Aplazar» desde el tablero (CE3 y CE4), para corridas consecutivas
// Requiere `npm i --no-save playwright-core@1.65.0` y Chrome instalado. Paquete de esta rama compilado con vite build contra el
// destino (compuertas V2 e invitaciones con su valor por defecto: apagadas) y servido con vite preview. La candidata se identifica
// por el commit (HEAD) y por el árbol limpio; el informe JSON lo registra.
// Siete perfiles: Super Admin; coach Ignición, Evolución y Élite; atleta Ignición, Evolución y Élite femenina. Atletas de apoyo
// con estados REALES del contrato de «Hoy» (nada de tarjetas inventadas): rutina por auditar, objetivo heredado ambiguo, hito y
// renovación, arranque sin registros, chat sin responder, solicitud de Women's y sala de espera sin programa; Ignición al tope
// de 5 plazas. Colisiones: Atención > Encuesta/Borrador > Hito/Renovación > Activo.
// Movimiento: las pruebas deterministas usan prefers-reduced-motion: reduce; un contexto con movimiento activo mide duraciones,
// propiedades animadas, el fondo del diálogo (fijo) y los desplazamientos de diseño.
// Cuentas sintéticas f0-f71<corrida>-*@example.test; contraseña aleatoria en memoria. Limpieza en `finally`: solo filas y cuentas
// de la corrida; la base debe quedar idéntica a la instantánea inicial (todas las tablas de public/private, auth y storage).
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import { FLOW_COLUMNS } from '../../src/utils/flowBoard.js';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (!['genesis-f6', 'genesis-f7'].includes(lab.F0_LAB.id)) throw new Error('usa GENESIS_LAB=genesis-f6 (o genesis-f7 desde F7.2: mismo esquema más la analítica comercial)');
const targetIndex = process.argv.indexOf('--target');
// --only snooze: solo los recorridos de «Aplazar» desde el tablero (CE3 completo y CE4), con su propia preparación y limpieza.
const onlyIndex = process.argv.indexOf('--only');
const ONLY = onlyIndex >= 0 ? process.argv[onlyIndex + 1] : null;
if (ONLY !== null && ONLY !== 'snooze') throw new Error('--only solo admite «snooze»');
const REVIEW = targetIndex >= 0 && process.argv[targetIndex + 1] === 'review';
if (targetIndex >= 0 && !REVIEW) throw new Error('--target solo admite «review»');
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const PORT = REVIEW ? 5299 : 5298;
const APP = `http://127.0.0.1:${PORT}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f71/ui-review' : '.lab/f71/ui');
mkdirSync(OUT, { recursive: true });
const rk = REVIEW ? rv.reviewKeys({ secret: true }) : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
const OPTS = { auth: { persistSession: false, autoRefreshToken: false } };
const TAG = `f71${randomBytes(3).toString('hex')}`;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const created = [];
let forbidden = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 500) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(10)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};
const one = REVIEW ? (sql) => rv.one(sql) : (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  if (REVIEW) return rv.exec(`begin;\n${sql}\ncommit;`);
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
const runSql = (sql) => (REVIEW ? rv.exec(sql) : lab.queryLocal(sql.replace(/\s+/g, ' ')));
const harness = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// --------------------------------------------------------------------------------------------- cuentas y datos
const COACHES = ['admin', 'ci', 'ce', 'cl', 'cx'];
const ATHLETES = ['ai', 'ae', 'aem', 'al', 'at', 'ar', 'aw', 'ak', 'fill-1', 'fill-2', 'fill-3', 'fill-4'];
const NAMES = {
  ai: 'Iñaki Ruiz', ae: 'Élodie Martín', aem: 'Emilia Sáenz', al: 'Lucía Ñúñez', at: 'Tomás Ibáñez', ar: 'Raúl Peña',
  aw: 'Wendy Ávila', ak: 'Kevin Gómez',
};
const U = {};
const nameOf = (key) => `${NAMES[key]} ${TAG}`;

function setupSql() {
  const athlete = (key, coach, plan, gender = 'MALE') => `${key} := pg_temp.f0_athlete(${coach}, '${plan}', '${TAG}-${key}', '${gender}');
  update public.athletes_profile set full_name = '${nameOf(key)}', goal = 'Pérdida de Grasa' where id = ${key};`;
  return `${harness}
create or replace function pg_temp.f71_program(p_athlete uuid, p_from integer, p_to integer)
returns void
language sql
as $f71p$
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select ap.id, ap.coach_id, ap.b2c_plan, case when ap.b2c_plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, p_to - p_from, 'DAY',
    now() + p_from * interval '1 day', now() + p_to * interval '1 day', 'ACTIVE'
  from public.athletes_profile ap where ap.id = p_athlete;
$f71p$;
do $setup$
declare
  sa uuid; ci uuid; ce uuid; cl uuid; cx uuid;
  ai uuid; ae uuid; aem uuid; al uuid; at uuid; ar uuid; aw uuid; ak uuid; v_out text;
begin
  sa := pg_temp.f0_super_admin('${TAG}-admin');
  ci := pg_temp.f0_coach('IGNICION', '${TAG}-ci');
  ce := pg_temp.f0_coach('EVOLUCION', '${TAG}-ce');
  cl := pg_temp.f0_coach('ELITE', '${TAG}-cl');
  cx := pg_temp.f0_coach('ELITE', '${TAG}-cx');
  -- Ignición: rutina por auditar (ROUTINE) y 4 plazas más: tope 5 / 5.
  ${athlete('ai', 'ci', 'IGNICION')}
  update public.athletes_profile set routine_status = 'PENDING_AUDIT', selected_app_single = 'TRAINING',
    training_plan = '[{"day":1,"title":"F7.1 Día 1","exercises":[{"name":"Sentadilla","muscle":"Pierna","sets":3,"reps":"8","rir":2,"restSets":"90s"}]}]'::jsonb
  where id = ai;
  perform pg_temp.f71_program(ai, -1, 27);
  perform pg_temp.f0_fill(ci, 'IGNICION', 4, '${TAG}-fill');
  update public.athletes_profile set goal = 'Pérdida de Grasa' where coach_id = pg_temp.f0_coach_pid(ci) and id <> ai;
  -- Evolución: objetivo ambiguo + hito + renovación (Encuesta/Borrador gana a Hito/Renovación) y solo hito + renovación.
  ${athlete('ae', 'ce', 'EVOLUCION')}
  update public.athletes_profile set goal = 'Recomposición' where id = ae;
  perform pg_temp.f71_program(ae, -30, 5);
  ${athlete('aem', 'ce', 'EVOLUCION')}
  perform pg_temp.f71_program(aem, -30, 5);
  -- Élite: atleta femenina con chat sin responder, Women's, hito y renovación (Atención); chat sin responder con objetivo
  -- ambiguo (Atención gana a Encuesta); objetivo ambiguo solo (Encuesta); sala de espera sin programa; activo sin tarjetas.
  ${athlete('al', 'cl', 'ELITE', 'FEMALE')}
  perform pg_temp.f71_program(al, -30, 5);
  ${athlete('at', 'cl', 'ELITE')}
  update public.athletes_profile set goal = 'Recomposición' where id = at;
  perform pg_temp.f71_program(at, -5, 23);
  ${athlete('ar', 'cl', 'ELITE')}
  update public.athletes_profile set goal = 'Recomposición' where id = ar;
  perform pg_temp.f71_program(ar, -1, 27);
  ${athlete('aw', 'cl', 'ELITE')}
  ${athlete('ak', 'cl', 'ELITE')}
  perform pg_temp.f71_program(ak, -1, 27);
  v_out := pg_temp.f0_as(pg_temp.f0_athlete_uid(al), $q$select public.genesis_womens_performance_share('TRAINING', false)::text$q$);
  if v_out not like 'OK:%' then raise exception 'F71_WOMENS %', v_out; end if;
  -- Mensaje de la atleta con su identidad (guarda del chat intacta); el disparador de difusión se desactiva solo en esta transacción.
  execute 'alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change';
  v_out := pg_temp.f0_as(pg_temp.f0_athlete_uid(al), format($q$insert into public.chat_messages (channel_type, recipient_id, message)
    values ('PRIVATE', %L, 'QA F7.1 ${TAG}') returning id::text$q$, cl));
  if v_out not like 'OK:%' then raise exception 'F71_CHAT %', v_out; end if;
  v_out := pg_temp.f0_as(pg_temp.f0_athlete_uid(at), format($q$insert into public.chat_messages (channel_type, recipient_id, message)
    values ('PRIVATE', %L, 'QA F7.1 ${TAG} (2)') returning id::text$q$, cl));
  execute 'alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change';
  if v_out not like 'OK:%' then raise exception 'F71_CHAT2 %', v_out; end if;
end $setup$;`;
}

function loadIds() {
  const keys = [...COACHES, ...ATHLETES].map((key) => `('${key}')`).join(', ');
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ${keys}) x(k)
    join auth.users u on u.email = 'f0-${TAG}-' || x.k || '@example.test' or u.email like 'f0-${TAG}-' || x.k || '-________@example.test'
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  const parsed = JSON.parse(json);
  for (const key of [...COACHES, ...ATHLETES]) {
    if (!parsed[key]?.user) throw new Error(`no se encontró la cuenta QA ${key}`);
    U[key] = { key, ...parsed[key], name: NAMES[key] ? nameOf(key) : null };
  }
}

async function prepare() {
  if (Number(one(`select count(*) from auth.users where email like 'f0-f71%@example.test'`)) !== 0) throw new Error('hay cuentas f0-f71* de una corrida anterior');
  before = JSON.parse(one(SNAPSHOT_SQL));
  if (REVIEW) {
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, [
      ...COACHES.map((key) => ({ key, type: 'COACH' })), ...ATHLETES.map((key) => ({ key, type: 'ATHLETE' })),
    ], created, password);
  }
  psql(setupSql());
  loadIds();
  if (!REVIEW) {
    const ids = Object.values(U).map((u) => `'${u.user}'`).join(', ');
    psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
      phone_change_token = '', reauthentication_token = '' where id in (${ids});`);
  }
  for (const u of Object.values(U)) created.push(u.user);
  const coachCode = one(`select coalesce(coach_code, '') from public.coaches_profile where id = '${U.cl.coach}'`);
  check('SETUP', '7 perfiles + atletas de apoyo con estados reales; Women\'s compartido y chat sin responder por la atleta', Object.keys(U).length === 17,
    `${Object.keys(U).length} cuentas · código del coach Élite ${coachCode ? 'asignado' : 'sin asignar'}`);
}

function setLocale(userId, locale) {
  runSql(`insert into public.user_preferences (user_id, preferred_locale) values ('${userId}', '${locale}')
    on conflict (user_id) do update set preferred_locale = excluded.preferred_locale`);
}
function setCoachTheme(theme) {
  runSql(`update public.coaches_profile set theme_id = '${theme}' where id = '${U.cl.coach}'`);
}
async function apiClient(who) {
  const client = createClient(API, k.anonKey, OPTS);
  const { error } = await client.auth.signInWithPassword({ email: who.email, password });
  if (error) throw new Error(`inicio de sesión QA ${who.key}: ${error.message}`);
  return client;
}

// --------------------------------------------------------------------------------------------- auditorías dentro de la página
async function audit(page, selectors) {
  return page.evaluate((sels) => {
    const cv = document.createElement('canvas');
    cv.width = 1; cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const cache = new Map();
    const parse = (c) => {
      if (cache.has(c)) return cache.get(c);
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = '#000';
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      const out = { rgb: [d[0], d[1], d[2]], a: d[3] / 255 };
      cache.set(c, out);
      return out;
    };
    const mix = (top, a, base) => top.map((v, i) => v * a + base[i] * (1 - a));
    const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const background = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.a > 0) layers.push(c);
        if (c.a >= 0.999) break;
      }
      let base = layers.length && layers[layers.length - 1].a >= 0.999 ? layers.pop().rgb : [255, 255, 255];
      for (const layer of layers.reverse()) base = mix(layer.rgb, layer.a, base);
      return base;
    };
    const opacity = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
    let measured = 0;
    const failures = [];
    let worst = null;
    const seen = new Set();
    for (const sel of sels) {
      for (const root of document.querySelectorAll(sel)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (seen.has(n)) continue;
          seen.add(n);
          const text = n.textContent.replace(/\s+/g, ' ').trim();
          const el = n.parentElement;
          if (!text || !el || el.closest('option, script, style, [aria-hidden="true"]')) continue;
          const st = getComputedStyle(el);
          if (st.visibility === 'hidden' || st.display === 'none' || !el.getClientRects().length) continue;
          if (el.closest('.sr-only')) continue;
          if (el.closest('button:disabled, fieldset:disabled, [aria-disabled="true"], input:disabled, select:disabled')) continue;
          const bg = background(el);
          const fgc = parse(st.color);
          const fg = mix(mix(fgc.rgb, fgc.a, bg), opacity(el), bg);
          const r = Math.round(ratio(fg, bg) * 100) / 100;
          const size = parseFloat(st.fontSize);
          const min = size >= 24 || (Number(st.fontWeight) >= 700 && size >= 18.66) ? 3 : 4.5;
          measured += 1;
          if (!worst || r < worst.ratio) worst = { ratio: r, text: text.slice(0, 60), min };
          if (r < min) failures.push({ ratio: r, min, text: text.slice(0, 50), cls: String(el.className || '').slice(0, 70) });
        }
      }
    }
    // Controles visibles sin nombre accesible dentro de las zonas auditadas.
    const unnamed = [];
    for (const sel of sels) {
      for (const root of document.querySelectorAll(sel)) {
        for (const el of root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role="option"], [role="combobox"]')) {
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          if (!r.width || !r.height || st.visibility === 'hidden' || st.display === 'none') continue;
          const labelled = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ');
          const name = (el.getAttribute('aria-label') || labelled || el.labels?.[0]?.textContent || el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || el.value || '')
            .replace(/\s+/g, ' ').trim();
          if (!name) unnamed.push(el.outerHTML.slice(0, 100));
        }
      }
    }
    const broken = [...document.images].filter((i) => i.complete && i.getAttribute('src') && i.naturalWidth === 0).length;
    return { measured, failures, worst, unnamed, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, broken };
  }, selectors);
}

function assess(id, label, result, { allowOverflow = false } = {}) {
  if (result.failures.length) (report.contrastFailures ??= {})[id] = result.failures;
  check(`${id}.C`, `${label}: contraste AA (≥ 4,5:1; 3:1 en texto grande)`, result.measured > 0 && result.failures.length === 0,
    `${result.measured} textos · peor ${result.worst?.ratio ?? '—'}:1 («${result.worst?.text ?? ''}»)${result.failures.length ? ` · ${result.failures.length} fallos ${JSON.stringify(result.failures.slice(0, 4))}` : ''}`);
  check(`${id}.N`, `${label}: controles visibles con nombre accesible`, result.unnamed.length === 0, result.unnamed.slice(0, 3).join(' | '));
  check(`${id}.L`, `${label}: sin desbordamiento horizontal ni imágenes rotas`, (allowOverflow || !result.overflow) && result.broken === 0,
    `desborde ${result.overflow} · rotas ${result.broken}`);
}

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
let server = null;
let before = null;
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, tag: TAG, only: ONLY, timings: {}, motion: {} };

async function session(who, { viewport = DESKTOP, locale = 'es', adminTheme = null, motion = 'reduce', login = true } = {}) {
  if (who) setLocale(who.user, locale);
  const context = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Bogota',
    colorScheme: adminTheme === 'light' ? 'light' : 'dark', reducedMotion: motion, hasTouch: viewport.width < 600 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  await context.addInitScript(([loc, theme]) => {
    window.localStorage.setItem('genesis.preferred-locale', loc);
    if (theme) window.localStorage.setItem('genesis_admin_theme', theme);
    window.__motion = [];
    window.__cls = [];
    document.addEventListener('animationstart', (e) => {
      const anim = e.target.getAnimations?.().find((a) => a.animationName === e.animationName);
      const frames = anim?.effect?.getKeyframes?.() ?? [];
      window.__motion.push({ type: 'animation', name: e.animationName, pseudo: e.pseudoElement || '', cls: String(e.target.className?.baseVal ?? e.target.className ?? e.target.tagName).slice(0, 80),
        duration: anim?.effect?.getTiming?.().duration ?? null,
        props: [...new Set(frames.flatMap((f) => Object.keys(f)).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)))] });
    }, true);
    document.addEventListener('transitionrun', (e) => {
      const st = getComputedStyle(e.target);
      const props = st.transitionProperty.split(',').map((s) => s.trim());
      const durations = st.transitionDuration.split(',').map((s) => (s.trim().endsWith('ms') ? parseFloat(s) : parseFloat(s) * 1000));
      const i = props.indexOf(e.propertyName) >= 0 ? props.indexOf(e.propertyName) : props.indexOf('all');
      window.__motion.push({ type: 'transition', name: e.propertyName, pseudo: e.pseudoElement || '', cls: String(e.target.className?.baseVal ?? e.target.className ?? e.target.tagName).slice(0, 80),
        duration: durations[i >= 0 ? i % durations.length : 0] ?? null });
    }, true);
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.__cls.push({ value: entry.value, recent: entry.hadRecentInput, t: Math.round(entry.startTime),
          sources: (entry.sources || []).map((s) => String(s.node?.className?.baseVal ?? s.node?.className ?? s.node?.nodeName ?? '').slice(0, 60)) });
      }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* sin soporte */ }
  }, [locale, adminTheme]);
  await context.route('**/*', (route) => {
    if (route.request().url().includes(FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  const environment = [];
  const httpFailures = [];
  const api = [];
  const lazy = [];
  const clean =(text) => String(text).replace(/apikey=[^&\s']+/g, 'apikey=<retirada>').slice(0, 200);
  const environmental = REVIEW
    ? (text) => /realtime\/v1\/websocket/i.test(text)
    : (text) => /realtime\/v1\/websocket|CHANNEL_ERROR|athlete boundary request|AthleteBoundaryError|status of 503|status of 401|PGRST303|JWT issued at future/i.test(text);
  page.on('console', (m) => { if (m.type() === 'error') (environmental(m.text()) ? environment : errors).push(clean(m.text())); });
  page.on('pageerror', (e) => errors.push(clean(e.message)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (/CommercialAnalyticsPanel/.test(url.pathname)) lazy.push(url.pathname);
    if (url.host !== API_HOST) return;
    let action = null;
    if (url.pathname.endsWith('/rpc/genesis_coach_triage')) { try { action = JSON.parse(r.postData() || '{}').p_action ?? null; } catch { action = null; } }
    api.push({ method: r.method(), path: url.pathname, search: url.search, action, at: Date.now() });
  });
  page.on('response', async (r) => {
    if (r.status() < 400) return;
    const url = new URL(r.url());
    if (!REVIEW && url.pathname.startsWith('/functions/v1/') && r.status() === 503) return;
    const body = await r.text().catch(() => '');
    // Laboratorio: la API local rechaza a veces un token recién emitido por desfase de reloj entre contenedores (PGRST303,
    // «JWT issued at future»). Es del entorno Docker, no de la interfaz: se cuenta aparte.
    if (!REVIEW && r.status() === 401 && /PGRST303/.test(body)) { environment.push(`${url.pathname} 401 PGRST303`); return; }
    httpFailures.push(`${r.request().method()} ${url.pathname} ${r.status()} ${body.replace(/\s+/g, ' ').slice(0, 120)}`);
  });
  if (who && login) {
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().fill(who.email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  }
  return { context, page, errors, environment, httpFailures, api, lazy };
}

const shot = (page, name) => page.screenshot({ path: resolve(OUT, `${name}.png`), fullPage: true }).catch(() => {});
const triageReads = (s, from = 0) => s.api.slice(from).filter((r) => r.action === 'READ').length;
const visibleNav = (page) => page.locator('nav.genesis-cc-nav:visible');
const activeView = (page) => visibleNav(page).locator('[aria-current="page"]').getAttribute('data-view');
const paletteOpen = (page) => page.locator('[data-testid="command-palette"]').evaluate((d) => d.open);
const focusedTestId = (page) => page.evaluate(() => document.activeElement?.dataset?.testid || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName || '');
const urlOf = (page) => { const u = new URL(page.url()); return `${u.pathname}${u.search}`; };
async function waitCoach(page) {
  await page.locator('#genesis-cc-main').waitFor();
  await page.locator('[data-testid="coach-seat-indicator"]').first().waitFor({ state: 'attached' });
}
async function waitBoard(page) {
  await page.locator('[data-testid="flow-board"]').waitFor();
  await page.locator('[data-testid="flow-board-coverage"]').waitFor();
  await sleep(300);
}
async function boardMap(page) {
  return page.locator('[data-testid="flow-item"]').evaluateAll((els) => els.map((el) => ({
    athlete: el.dataset.athlete, column: el.dataset.column,
    cards: [...el.querySelectorAll('[data-testid="flow-card"]')].map((c) => c.dataset.category).sort(),
    text: el.innerText.replace(/\s+/g, ' ').slice(0, 200),
  })));
}
const columnOf = (map, who) => map.filter((item) => item.athlete === who.athlete).map((item) => item.column).join('+') || 'ausente';
async function openPalette(page, via = 'keyboard') {
  if (via === 'keyboard') await page.keyboard.press('Control+k');
  else await page.locator('[data-testid="command-palette-open"]').click();
  await page.locator('[data-testid="command-palette-input"]').waitFor();
  await page.waitForFunction(() => document.activeElement?.dataset?.testid === 'command-palette-input', null, { timeout: 5000 });
}
async function paletteType(page, text) {
  const input = page.locator('[data-testid="command-palette-input"]');
  await input.fill('');
  await input.pressSequentially(text, { delay: 15 });
  await sleep(120);
  return page.locator('[data-testid="command-palette"] [role="option"]').evaluateAll((els) => els.map((e) => e.dataset.paletteId));
}
function finalErrors(id, label, s) {
  check(`${id}.X`, `${label}: sin errores de consola ni respuestas HTTP >= 400`, s.errors.length === 0 && s.httpFailures.length === 0,
    `${[...s.errors, ...s.httpFailures].slice(0, 3).join(' | ')}${s.environment.length ? ` · entorno del laboratorio: ${s.environment.length} (Realtime/Edge no servidos)` : ''}`);
}
// Retira de los errores de la sesión exactamente `count` entradas esperadas (fallos provocados por la prueba); el resto cuenta.
function expectFailures(list, pattern, count) {
  let removed = 0;
  for (let i = list.length - 1; i >= 0 && removed < count; i -= 1) if (pattern.test(list[i])) { list.splice(i, 1); removed += 1; }
  return removed;
}
// «Hoy» y el tablero no cargan la analítica comercial de F7.2: ni su RPC ni el fragmento perezoso del panel.
function noAnalytics(id, label, s) {
  const calls = s.api.filter((r) => r.path.endsWith('/rpc/genesis_commercial_analytics')).length;
  check(`${id}.HA`, `${label}: 0 llamadas a la analítica comercial (RPC y fragmento del panel)`, calls === 0 && s.lazy.length === 0,
    `RPC ${calls} · fragmento ${s.lazy.length}`);
}

// --------------------------------------------------------------------------------------------- decisiones desde el tablero
// Recorrido real de una decisión, sin esperas fijas (corrección de CE3.D tras su fallo intermitente en revisión):
//   clic → UNA petición de la acción → su respuesta (resultado de negocio) → la relectura que la interfaz pide DESPUÉS de esa
//   respuesta → la interfaz aplica esa relectura («Actualizar» vuelve a estar habilitado) → tablero → recarga y servidor.
// La interfaz muestra el aviso en cuanto llega la respuesta y relee «Hoy» a continuación; el tablero solo cambia cuando esa
// relectura vuelve. Leerlo a un tiempo fijo desde el aviso (antes, 1,2 s) dependía de la latencia de esa relectura.
const TRIAGE_PATH = '/rest/v1/rpc/genesis_coach_triage';
const TRIAGE_ROUTE = `**${TRIAGE_PATH}`;
const triageBody = (request) => { try { return JSON.parse(request.postData() || '{}'); } catch { return {}; } };
const isTriage = (request, action) => request.method() === 'POST' && new URL(request.url()).pathname.endsWith(TRIAGE_PATH)
  && triageBody(request).p_action === action;
const cardSelector = (who, category) => `[data-testid="flow-item"][data-athlete="${who.athlete}"] [data-testid="flow-card"][data-category="${category}"]`;
// La lectura en curso deshabilita «Actualizar»; al aplicarse (tarjetas, sobre y estado en el mismo render) vuelve a habilitarse.
const refreshReady = (page) => page.waitForFunction(() => {
  const button = [...document.querySelectorAll('[data-testid="coach-triage"] button')].find((b) => /^(Refresh|Actualizar)$/.test(b.textContent.trim()));
  return Boolean(button) && !button.disabled && Boolean(document.querySelector('[data-testid="flow-board-coverage"]'));
});
const refreshBusy = (page) => page.evaluate(() => {
  const button = [...document.querySelectorAll('[data-testid="coach-triage"] button')].find((b) => /^(Refresh|Actualizar)$/.test(b.textContent.trim()));
  return Boolean(button?.disabled);
});
async function reloadBoard(page) {
  const read = page.waitForResponse((r) => isTriage(r.request(), 'READ'));
  await page.reload();
  const response = await read;
  await refreshReady(page);
  return response.status();
}
// Estado visible de una tarjeta y del aviso, leído de una vez.
const cardState = (page, who, category) => page.evaluate((sel) => {
  const notice = document.querySelector('[data-testid="triage-notice"]');
  const card = document.querySelector(sel);
  return { tone: notice?.getAttribute('data-tone') ?? null, text: notice?.innerText.split('\n')[0].slice(0, 90) ?? '', card: Boolean(card),
    enabled: card ? [...card.querySelectorAll('button')].every((b) => !b.disabled) : false,
    disabled: card ? [...card.querySelectorAll('button')].every((b) => b.disabled) : false };
}, cardSelector(who, category));
// Marca en la página (reloj de la página) cuándo aparece el aviso de éxito y cuándo desaparece la tarjeta del tablero.
async function watchCard(page, who, category) {
  await page.evaluate((sel) => {
    const w = { notice: null, tone: null, gone: null };
    const tick = () => {
      const n = document.querySelector('[data-testid="triage-notice"]');
      if (w.notice === null && n && n.getAttribute('data-tone') !== 'error') { w.notice = Date.now(); w.tone = n.getAttribute('data-tone'); }
      if (w.gone === null && !document.querySelector(sel)) w.gone = Date.now();
    };
    const observer = new MutationObserver(tick);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    w.stop = () => { observer.disconnect(); return { notice: w.notice, tone: w.tone, gone: w.gone }; };
    window.__decision = w;
  }, cardSelector(who, category));
}
const stopWatch = (page) => page.evaluate(() => window.__decision?.stop() ?? null);
// Ejecuta `act` y sigue la cadena: respuesta de la acción → relectura pedida después → la interfaz la aplica.
async function decideOnBoard(page, action, act) {
  const t = { sentAt: null, answeredAt: null, rereadSentAt: null, rereadAt: null, settledAt: null };
  const rereads = new Set();
  const onRequest = (request) => {
    if (t.sentAt === null && isTriage(request, action)) t.sentAt = Date.now();
    if (t.answeredAt !== null && isTriage(request, 'READ')) { rereads.add(request); t.rereadSentAt ??= Date.now(); }
  };
  const onResponse = (response) => { if (t.answeredAt === null && isTriage(response.request(), action)) t.answeredAt = Date.now(); };
  page.on('request', onRequest);
  page.on('response', onResponse);
  try {
    const decided = page.waitForResponse((r) => isTriage(r.request(), action));
    const reread = page.waitForResponse((r) => rereads.has(r.request()));
    reread.catch(() => {});
    await act();
    const response = await decided;
    const out = { status: response.status(), payload: triageBody(response.request()).p_payload ?? {}, body: await response.json().catch(() => null), t };
    // Sin respuesta válida la interfaz no relee (aviso de error): no hay relectura que esperar.
    if (response.status() >= 400) return out;
    const read = await reread;
    t.rereadAt = Date.now();
    out.readStatus = read.status();
    out.readBody = await read.json().catch(() => null);
    await refreshReady(page);
    t.settledAt = Date.now();
    return out;
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
  }
}
const ms = (a, b) => (a !== null && b !== null ? b - a : null);
// Lectura del servidor con la sesión del coach (contrato de «Hoy»), para la clave de la tarjeta y la persistencia.
async function serverCard(client, who, category, state) {
  const { data, error } = await client.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: { state, athlete_id: who.athlete } });
  if (error) throw new Error(`lectura de «Hoy» (${state}): ${error.message}`);
  return (data?.cards ?? []).find((c) => c.category === category) ?? null;
}
const decisionRow = (who, key) => one(`select coalesce(string_agg(state || '~' || coalesce(to_char(snooze_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ''), ','), '')
  from private.triage_decisions where athlete_id = '${who.athlete}' and card_key = '${String(key).replace(/'/g, "''")}'`);
const sameInstant = (a, b) => Boolean(a && b) && Math.abs(new Date(`${b}Z`).getTime() - new Date(a).getTime()) < 1000;

// --------------------------------------------------------------------------------------------- coach Élite
async function coachEliteDesktop() {
  setCoachTheme('dark');
  const s = await session(U.cl, { viewport: DESKTOP, locale: 'es' });
  const { page } = s;
  const id = 'CE1';
  try {
    await waitCoach(page);
    const capacity = (await (await apiClient(U.cl)).rpc('genesis_coach_athlete_capacity')).data;
    const seat = (await page.locator('[data-testid="coach-seat-indicator"]').innerText()).replace(/\s+/g, ' ');
    const usage = (await page.locator('[data-testid="coach-seat-usage"]').innerText()).replace(/\s+/g, ' ');
    check(`${id}.P`, 'plazas del coach Élite desde el servidor (genesis_coach_athlete_capacity): barra lateral y resumen «activos / 149»',
      capacity?.limit === 149 && seat.includes(`${capacity.active} / 149`) && usage.includes(`${capacity.active} / 149`) && capacity.active === 4,
      `servidor ${JSON.stringify(capacity)} · barra «${seat}» · resumen «${usage.slice(0, 80)}»`);
    const shell = await page.evaluate(() => ({
      sidebar: getComputedStyle(document.querySelector('.genesis-cc__sidebar')).display,
      mobileNav: getComputedStyle(document.querySelector('.genesis-cc__mobile-nav')).display,
      location: document.querySelector('[data-testid="cc-location"]')?.innerText.replace(/\s+/g, ' '),
      search: document.querySelector('[data-testid="command-palette-open"]')?.getAttribute('aria-label'),
      shortcut: document.querySelector('[data-testid="command-palette-open"]')?.getAttribute('aria-keyshortcuts'),
      locale: !!document.querySelector('.genesis-cc__sidebar [aria-label^="Idioma"], .genesis-cc__sidebar [aria-label^="Language"]'),
    }));
    const navNames = await visibleNav(page).locator('button').allInnerTexts();
    // Coach Élite: F7.2 añadió «Embudos y cohortes» y F7.4 de diciembre «Insignias» (vista solo del Coach Élite).
    check(`${id}.S`, 'marco de escritorio: barra lateral, navegación con ubicación actual, búsqueda visible con atajo e idioma',
      shell.sidebar === 'flex' && shell.mobileNav === 'none' && JSON.stringify(navNames.map((n) => n.trim())) === '["Mi Tribu","Hoy","Seguimiento","Embudos y cohortes","Insignias"]'
        && (await activeView(page)) === 'ROSTER' && /Centro de Control/.test(shell.location) && /Mi Tribu/.test(shell.location)
        && shell.search === 'Búsqueda rápida' && /Control\+K/.test(shell.shortcut) && shell.locale,
      `${JSON.stringify(shell)} · ${navNames.join('/')}`);
    await shot(page, 'ce1-roster');
    assess(`${id}.R`, 'escritorio ES oscuro · Mi Tribu (marco completo)', await audit(page, ['.genesis-cc']));

    // Vistas en la URL: clic, recarga, Atrás/Adelante; el cambio de lista a tablero no relee la cola.
    let mark = s.api.length;
    await visibleNav(page).getByRole('button', { name: 'Hoy' }).click();
    await page.waitForURL(/\?view=today$/);
    await page.locator('[data-testid="triage-cards"], [data-testid="triage-empty"]').first().waitFor();
    const readsOpen = triageReads(s, mark);
    await page.reload();
    await page.locator('[data-testid="triage-cards"]').waitFor();
    const afterReload = await activeView(page);
    mark = s.api.length;
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await page.waitForURL(/view=today&layout=board/);
    await waitBoard(page);
    const readsSwitch = triageReads(s, mark);
    await page.goBack();
    await page.waitForURL(/\?view=today$/);
    await page.locator('[data-testid="triage-cards"]').waitFor();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/coach' && !u.search);
    const backRoster = await activeView(page);
    await page.goForward();
    await page.goForward();
    await page.waitForURL(/layout=board/);
    await waitBoard(page);
    check(`${id}.U`, 'vistas en la URL: Hoy (1 lectura), recarga conserva la vista, lista→tablero sin releer, Atrás/Adelante restauran',
      readsOpen === 1 && afterReload === 'TODAY' && readsSwitch === 0 && backRoster === 'ROSTER' && (await activeView(page)) === 'TODAY',
      `lecturas ${readsOpen}/${readsSwitch} · recarga ${afterReload} · atrás ${backRoster} · ${urlOf(page)}`);

    // Tablero: columnas, colisiones, cobertura y enlaces.
    const columns = await page.locator('[data-testid="flow-column"]').evaluateAll((els) => els.map((e) => e.dataset.column));
    const map = await boardMap(page);
    const once = ['al', 'at', 'ar', 'aw', 'ak'].every((key) => map.filter((m) => m.athlete === U[key].athlete).length === 1);
    const al = map.find((m) => m.athlete === U.al.athlete);
    const at = map.find((m) => m.athlete === U.at.athlete);
    check(`${id}.B1`, 'tablero: 4 columnas en orden y cada atleta UNA vez',
      JSON.stringify(columns) === JSON.stringify(FLOW_COLUMNS) && once && map.length === 5, `${columns.join(',')} · ${map.length} atletas`);
    check(`${id}.B2`, 'colisiones con estados reales: chat + Women\'s + hito + renovación → Atención; chat + objetivo ambiguo → Atención',
      columnOf(map, U.al) === 'ATTENTION' && ['CHAT', 'MILESTONE', 'RENEWAL', 'WOMENS'].every((c) => al?.cards.includes(c))
        && columnOf(map, U.at) === 'ATTENTION' && ['CHAT', 'GOAL_AMBIGUOUS'].every((c) => at?.cards.includes(c)),
      `al ${columnOf(map, U.al)} [${al?.cards}] · at ${columnOf(map, U.at)} [${at?.cards}]`);
    const ak = map.find((m) => m.athlete === U.ak.athlete);
    const aw = map.find((m) => m.athlete === U.aw.athlete);
    check(`${id}.B3`, 'objetivo ambiguo → Encuesta/Borrador; sala de espera (roster) → Encuesta/Borrador; activo sin tarjetas → «Activo», sin decir «al día»',
      columnOf(map, U.ar) === 'SURVEY_DRAFT' && columnOf(map, U.aw) === 'SURVEY_DRAFT' && /sala de espera/.test(aw?.text ?? '')
        && columnOf(map, U.ak) === 'ACTIVE' && /Sin tarjeta abierta entre las cargadas/.test(ak?.text ?? '') && !/al día/i.test(ak?.text ?? ''),
      `ar ${columnOf(map, U.ar)} · aw ${columnOf(map, U.aw)} · ak ${columnOf(map, U.ak)}`);
    const coverage = page.locator('[data-testid="flow-board-coverage"]');
    const coverageText = (await coverage.innerText()).replace(/\s+/g, ' ');
    check(`${id}.B4`, 'cobertura declarada: página completa, número de tarjetas cargadas y orden de prioridad visibles',
      (await coverage.getAttribute('data-complete')) === 'true' && /Cubre las \d+ tarjetas abiertas y los 5 atletas/.test(coverageText)
        && /Atención > Encuesta \/ Borrador > Hito \/ Renovación > Activo/.test(coverageText), coverageText.slice(0, 200));
    await shot(page, 'ce1-tablero');
    assess(`${id}.T`, 'escritorio ES oscuro · Tablero de flujo', await audit(page, ['[data-testid="coach-triage"]', '.genesis-cc__topbar']));
    // «Abrir ficha» del activo sin tarjetas y «Revisar» de una tarjeta: su revisión; Atrás vuelve al tablero.
    await page.getByRole('button', { name: `Abrir ficha: ${U.ak.name}` }).click();
    await page.waitForURL(new RegExp(`/coach/client/${U.ak.athlete}\\?tab=overview$`));
    await page.locator('button[aria-pressed="true"]').filter({ hasText: /General/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
    const pressed = await page.locator('button[aria-pressed="true"]').filter({ hasText: /General/ }).count();
    await page.goBack();
    await page.waitForURL(/layout=board/);
    await waitBoard(page);
    await page.locator(`[data-testid="flow-item"][data-athlete="${U.ar.athlete}"] [data-testid="flow-card"][data-category="GOAL_AMBIGUOUS"] button[data-action="REVIEW"]`).click();
    await page.waitForURL(new RegExp(`/coach/client/${U.ar.athlete}\\?tab=(overview|training|nutrition|discipline|history)$`));
    await page.goBack();
    await page.waitForURL(/layout=board/);
    await waitBoard(page);
    check(`${id}.B5`, '«Abrir ficha» (General) y «Revisar» de la tarjeta (objetivo ambiguo) enlazan con su revisión; Atrás devuelve al tablero', pressed === 1, urlOf(page));

    // Paleta: Ctrl+K, 1 carácter sin búsqueda, sin acentos ni mayúsculas, flechas, Intro, Escape y foco devuelto.
    await page.goto(`${APP}/coach`);
    await waitCoach(page);
    mark = s.api.length;
    const t0 = Date.now();
    await openPalette(page, 'keyboard');
    report.timings.paletteOpenMs = Date.now() - t0;
    const defaults = await page.locator('[data-testid="command-palette"] [role="option"]').evaluateAll((els) => els.map((e) => e.dataset.paletteId));
    const oneChar = await paletteType(page, 'ñ');
    const status1 = await page.locator('[data-testid="command-palette-status"]').innerText();
    const nunez = await paletteType(page, 'nunez');
    const status2 = await page.locator('[data-testid="command-palette-status"]').innerText();
    const accents = await paletteType(page, 'ÑÚÑEZ NUTRI');
    check(`${id}.K1`, 'paleta: Ctrl+K abre con foco en la búsqueda; con 1 carácter muestra vistas y acciones; sin invitaciones (compuerta apagada)',
      defaults.includes('view:board') && !defaults.includes('action:invitations') && JSON.stringify(oneChar) === JSON.stringify(defaults) && /Vistas y acciones/.test(status1),
      `${defaults.length} entradas · «${status1}»`);
    const expected = ['overview', 'training', 'nutrition', 'discipline', 'chat'].map((d) => `athlete:${U.al.athlete}:${d}`).sort();
    check(`${id}.K2`, 'búsqueda ES/EN sin acentos ni mayúsculas: «nunez» → los 5 destinos de la atleta (General, Entreno, Nutrición, Seguimiento, Chat)',
      JSON.stringify([...nunez].sort()) === JSON.stringify(expected) && /5 resultados/.test(status2) && accents[0] === `athlete:${U.al.athlete}:nutrition`,
      `${nunez.length} · «${status2}» · primero con acentos ${accents[0]?.split(':').pop()}`);
    await paletteType(page, 'nunez');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const selected = await page.locator('[data-testid="command-palette"] [role="option"][aria-selected="true"]').getAttribute('data-palette-id');
    const activedescendant = await page.locator('[data-testid="command-palette-input"]').getAttribute('aria-activedescendant');
    const selectedId = await page.locator('[data-testid="command-palette"] [role="option"][aria-selected="true"]').getAttribute('id');
    await page.keyboard.press('Enter');
    const destination = selected.split(':').pop();
    const target = destination === 'chat' ? new RegExp(`/chat\\?con=${U.al.user}$`) : new RegExp(`/coach/client/${U.al.athlete}\\?tab=${destination}$`);
    await page.waitForURL(target);
    check(`${id}.K3`, 'flechas mueven la opción activa (aria-activedescendant) e Intro abre ese destino; sin lecturas nuevas para buscar',
      activedescendant === selectedId && triageReads(s, mark) === 0, `${destination} · ${urlOf(page)}`);
    await page.goBack();
    await waitCoach(page);
    await openPalette(page, 'button');
    await paletteType(page, 'ho');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="command-palette"]')?.open);
    const focusBack = await focusedTestId(page);
    await openPalette(page, 'keyboard');
    await paletteType(page, 'tablero');
    await page.keyboard.press('Enter');
    await page.waitForURL(/view=today&layout=board/);
    check(`${id}.K4`, 'Escape cierra y devuelve el foco al botón de búsqueda; «Tablero de flujo» desde la paleta abre Hoy en tablero',
      focusBack === 'command-palette-open', `foco ${focusBack} · ${urlOf(page)}`);
    await waitBoard(page);
    await openPalette(page, 'keyboard');
    await paletteType(page, 'nunez');
    await shot(page, 'ce1-paleta');
    assess(`${id}.KP`, 'escritorio ES oscuro · paleta abierta', await audit(page, ['[data-testid="command-palette"]']));
    await page.keyboard.press('Escape');

    // Chat por atleta (?con=) validado contra los contactos cargados; un id ajeno no rompe el chat.
    await page.goto(`${APP}/chat?con=${U.al.user}`);
    const selectedContact = page.locator('button.bg-neutral-800').filter({ hasText: U.al.name.toUpperCase() });
    await selectedContact.first().waitFor({ timeout: 30000 }).catch(() => {});
    const chatOk = await selectedContact.count();
    await page.goto(`${APP}/chat?con=${randomUUID()}`);
    await page.locator('main, #root > *').first().waitFor();
    await sleep(2500);
    const foreign = await page.locator('button.bg-neutral-800').filter({ hasText: U.al.name.toUpperCase() }).count();
    check(`${id}.CH`, 'chat con ?con=<usuario del roster> abre esa conversación; un id ajeno se ignora (vista por defecto del chat, sin error)', chatOk === 1 && foreign === 0,
      `seleccionado ${chatOk} · con id ajeno ${foreign}`);

    // Modal de códigos: diálogo nativo, Escape y foco devuelto; copiar solo tras confirmar el portapapeles; error accesible.
    await page.goto(`${APP}/coach`);
    await waitCoach(page);
    const opener = page.locator('#genesis-cc-main button[aria-haspopup="dialog"]');
    await opener.click();
    const dialog = page.locator('[data-testid="coach-acquisition-dialog"]');
    await dialog.locator('[data-testid="acquisition-code-IGN"]').waitFor();
    const modal = await dialog.evaluate((d) => ({ open: d.open, modal: d.matches(':modal'), focusInside: d.contains(document.activeElement) }));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="coach-acquisition-dialog"]')?.open);
    const returned = await page.evaluate(() => document.activeElement?.getAttribute('aria-haspopup') === 'dialog' && !!document.activeElement.closest('#genesis-cc-main'));
    check(`${id}.M1`, 'modal de códigos: <dialog> modal con el foco dentro; Escape cierra y devuelve el foco al botón que lo abrió', modal.open && modal.modal && modal.focusInside && returned,
      `${JSON.stringify(modal)} · foco devuelto ${returned}`);
    await opener.click();
    await dialog.locator('[data-testid="acquisition-code-IGN"]').waitFor();
    const codeText = (await dialog.locator('[data-testid="acquisition-code-IGN"] p.font-mono').innerText()).trim();
    const ignButton = dialog.locator('[data-testid="acquisition-code-IGN"] button');
    const status = dialog.locator('[data-testid="acquisition-copy-status"]');
    if (await ignButton.isEnabled()) {
      await ignButton.click();
      await page.waitForFunction(() => document.querySelector('[data-testid="acquisition-copy-status"]')?.dataset.state === 'copied');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const okText = await status.innerText();
      await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('QA: portapapeles denegado')); });
      await dialog.locator('[data-testid="acquisition-code-EVO"] button').click();
      await page.waitForFunction(() => document.querySelector('[data-testid="acquisition-copy-status"]')?.dataset.state === 'error');
      const errRole = await status.getAttribute('role');
      const errText = await status.innerText();
      const stillEnabled = await dialog.locator('[data-testid="acquisition-code-EVO"] button').isEnabled();
      check(`${id}.M2`, 'copiar: «copiado» solo tras confirmar el portapapeles (contenido real); error con role=alert y el botón sigue disponible',
        copied === codeText && /Código Ignición copiado/.test(okText) && errRole === 'alert' && /No se pudo copiar/.test(errText) && stillEnabled,
        `${copied === codeText ? 'contenido igual' : 'contenido distinto'} · «${okText}» · ${errRole} «${errText.slice(0, 60)}»`);
    } else {
      check(`${id}.M2`, 'sin código asignado: el botón de copiar queda deshabilitado (ES/EN por el dato, no por el texto)', /Pendiente/.test(codeText), codeText);
    }
    await shot(page, 'ce1-codigos');
    assess(`${id}.MD`, 'escritorio ES oscuro · modal de códigos', await audit(page, ['[data-testid="coach-acquisition-dialog"]']));
    await page.getByRole('button', { name: 'Cerrar adquisición de clientes' }).click();
    finalErrors(id, 'coach Élite escritorio ES oscuro', s);
  } catch (error) {
    await shot(page, 'ce1-error');
    check(`${id}.ERR`, 'recorrido del coach Élite (escritorio ES) sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

async function coachEliteMobile() {
  setCoachTheme('light');
  const s = await session(U.cl, { viewport: MOBILE, locale: 'en' });
  const { page } = s;
  const id = 'CE2';
  try {
    await waitCoach(page);
    const shell = await page.evaluate(() => ({
      sidebar: getComputedStyle(document.querySelector('.genesis-cc__sidebar')).display,
      mobileNav: getComputedStyle(document.querySelector('.genesis-cc__mobile-nav')).display,
      searchVisible: !!document.querySelector('[data-testid="command-palette-open"]')?.getClientRects().length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      accent: getComputedStyle(document.querySelector('.genesis-theme-root')).getPropertyValue('--genesis-accent').trim(),
    }));
    const navNames = await visibleNav(page).locator('button').allInnerTexts();
    const usage = await page.locator('[data-testid="coach-seat-usage"]').innerText();
    check(`${id}.S`, 'marco móvil EN (marca Élite «light»): navegación compacta, búsqueda visible, plazas, sin desbordamiento',
      shell.sidebar === 'none' && shell.mobileNav !== 'none' && shell.searchVisible && shell.overflow <= 0 && JSON.stringify(navNames.map((n) => n.trim())) === '["My Roster","Today","Tracking","Funnels and cohorts","Badges"]'
        && /4 \/ 149/.test(usage) && shell.accent.toLowerCase() === '#2563eb', `${JSON.stringify(shell)} · ${navNames.join('/')}`);
    await shot(page, 'ce2-roster');
    assess(`${id}.R`, 'móvil EN claro · My Roster', await audit(page, ['.genesis-cc']));
    await visibleNav(page).getByRole('button', { name: 'Today' }).click();
    await page.waitForURL(/\?view=today$/);
    await page.locator('[data-testid="triage-cards"]').waitFor();
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await waitBoard(page);
    const dx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const notes = await page.locator('[data-testid="flow-board-coverage"]').innerText();
    check(`${id}.B`, 'tablero en móvil EN: columnas apiladas sin desbordamiento; cobertura en inglés', dx <= 0 && /Covers all \d+ open cards/.test(notes), `dx ${dx}`);
    await shot(page, 'ce2-tablero');
    assess(`${id}.T`, 'móvil EN claro · Flow board', await audit(page, ['[data-testid="coach-triage"]']));
    await openPalette(page, 'button');
    const ibanez = await paletteType(page, 'ibanez train');
    await shot(page, 'ce2-paleta');
    assess(`${id}.KP`, 'móvil EN claro · paleta', await audit(page, ['[data-testid="command-palette"]']));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[data-testid="command-palette"]')?.open);
    const focusBack = await focusedTestId(page);
    check(`${id}.K`, 'paleta móvil (botón visible): «ibanez train» → Entreno del atleta; Escape devuelve el foco al botón', ibanez[0] === `athlete:${U.at.athlete}:training` && focusBack === 'command-palette-open',
      `${ibanez[0]} · foco ${focusBack}`);

    // Ficha: la pestaña en la URL (recarga, Atrás) y contraste de Nutrición con la marca clara (heredado y versionado).
    await page.goto(`${APP}/coach/client/${U.aw.athlete}?tab=nutrition`);
    await page.locator('button[aria-pressed="true"]').filter({ hasText: /Nutrition and display/ }).waitFor();
    await page.reload();
    await page.locator('button[aria-pressed="true"]').filter({ hasText: /Nutrition and display/ }).waitFor();
    await sleep(1500);
    await shot(page, 'ce2-ficha-nutricion-heredada');
    assess(`${id}.NH`, 'móvil EN claro · ficha · Nutrition (plan heredado con «Override»)', await audit(page, ['#root']));
    await page.locator('button[aria-pressed]').filter({ hasText: /^\s*Training\s*$/ }).click();
    await page.waitForURL(/tab=training$/);
    await page.goBack();
    await page.waitForURL(/tab=nutrition$/);
    const back = await page.locator('button[aria-pressed="true"]').innerText();
    check(`${id}.F`, 'ficha: ?tab= se conserva al recargar; cambiar de pestaña deja historial y Atrás vuelve a Nutrition', /Nutrition and display/i.test(back), back.trim());
    finalErrors(id, 'coach Élite móvil EN claro', s);
  } catch (error) {
    await shot(page, 'ce2-error');
    check(`${id}.ERR`, 'recorrido del coach Élite (móvil EN) sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// Marca Élite extrema (crimson), movimiento activo, revocación y reasignación de Women's, doble envío.
async function coachEliteBrandAndWomens() {
  setCoachTheme('crimson');
  const s = await session(U.cl, { viewport: DESKTOP, locale: 'en', motion: 'no-preference' });
  const { page } = s;
  const id = 'CE3';
  try {
    await waitCoach(page);
    await sleep(600);
    const accent = await page.evaluate(() => getComputedStyle(document.querySelector('.genesis-theme-root')).getPropertyValue('--genesis-accent').trim());
    await shot(page, 'ce3-crimson-roster');
    assess(`${id}.R`, 'escritorio EN marca crimson · My Roster', await audit(page, ['.genesis-cc']));
    // Movimiento activo: píldora, paleta, tarjetas; duraciones y propiedades; el fondo del diálogo no se anima.
    await page.evaluate(() => { window.__motion = []; window.__cls = []; });
    await visibleNav(page).getByRole('button', { name: 'Today' }).click();
    await page.locator('[data-testid="triage-cards"]').waitFor();
    await sleep(500);
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await waitBoard(page);
    await sleep(500);
    await openPalette(page, 'keyboard');
    await sleep(400);
    const motion = await page.evaluate(() => ({ motion: window.__motion, cls: window.__cls }));
    await page.keyboard.press('Escape');
    const own = motion.motion.filter((m) => /genesis-(press|lift|cc-nav|layout-switch|enter|fade|dialog|flow|palette)/.test(m.cls) || /^genesis-/.test(m.name));
    // Chrome notifica cada transición por propiedad completa: border-color llega como border-top-color, border-right-color…
    const allowed = (name) => ['transform', 'opacity', 'color', 'background-color', 'border-color'].includes(name) || /^border-(top|right|bottom|left)-color$/.test(name);
    const geometry = own.filter((m) => (m.type === 'animation' ? m.props.some((p) => !['transform', 'opacity'].includes(p)) : !allowed(m.name)));
    const outOfRange = own.filter((m) => m.duration !== null && (m.duration < 120 || m.duration > 260));
    const backdrop = motion.motion.filter((m) => m.pseudo === '::backdrop');
    const shifts = motion.cls.filter((e) => !e.recent).reduce((a, e) => a + e.value, 0);
    report.motion.active = { events: own.map((m) => `${m.type}:${m.name}:${m.duration}ms:${m.cls.split(' ').find((c) => c.startsWith('genesis-')) ?? m.cls.slice(0, 20)}`), shifts: Number(shifts.toFixed(4)),
      shiftsWithInput: Number(motion.cls.reduce((a, e) => a + e.value, 0).toFixed(4)) };
    check(`${id}.MV`, 'movimiento activo: píldora, tablero y paleta animan solo transform/opacity (o color) en 120–260 ms; fondo del diálogo fijo; CLS < 0,1',
      own.some((m) => /pill/.test(m.cls)) && own.some((m) => m.type === 'animation') && geometry.length === 0 && outOfRange.length === 0 && backdrop.length === 0 && shifts < 0.1,
      `${own.length} eventos · geometría ${geometry.length} · fuera de rango ${JSON.stringify(outOfRange.slice(0, 2))} · fondo ${backdrop.length} · CLS ${shifts.toFixed(4)}`);
    await shot(page, 'ce3-crimson-tablero');
    assess(`${id}.T`, 'escritorio EN marca crimson · Flow board', await audit(page, ['[data-testid="coach-triage"]', '.genesis-cc__sidebar']));
    check(`${id}.AC`, 'marca crimson aplicada al marco', accent.toLowerCase() === '#ef4444', accent);

    // Error: un corte de red inyectado UNA vez en el aplazamiento desde el tablero. La tarjeta y sus acciones se conservan, el
    // aviso de error está en la región accesible (role=status, aria-live) con «Retry», y no se muestra ningún éxito.
    const goal = page.locator(`[data-testid="flow-item"][data-athlete="${U.ar.athlete}"] [data-testid="flow-card"][data-category="GOAL_AMBIGUOUS"]`);
    let cut = 0;
    const errorsBefore = s.errors.length;
    const cutOnce = (route) => {
      if (cut === 0 && /"p_action":"SNOOZE"/.test(route.request().postData() || '')) { cut += 1; return route.abort('internetdisconnected'); }
      return route.fallback();
    };
    await page.route('**/rest/v1/rpc/genesis_coach_triage', cutOnce);
    await goal.locator('button[data-action="SNOOZE"]').click();
    await goal.locator('button[data-snooze="1"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="triage-notice"]')?.getAttribute('data-tone') === 'error', null, { timeout: 20000 }).catch(() => {});
    await page.unroute('**/rest/v1/rpc/genesis_coach_triage', cutOnce);
    const failure = await page.evaluate((athlete) => {
      const notice = document.querySelector('[data-testid="triage-notice"]');
      const region = notice?.closest('[aria-live]');
      const card = document.querySelector(`[data-testid="flow-item"][data-athlete="${athlete}"] [data-testid="flow-card"][data-category="GOAL_AMBIGUOUS"]`);
      return { tone: notice?.getAttribute('data-tone') ?? null, text: notice?.innerText.split('\n')[0].slice(0, 90) ?? '', role: region?.getAttribute('role'),
        live: region?.getAttribute('aria-live'), retry: [...(notice?.querySelectorAll('button') ?? [])].some((b) => /retry/i.test(b.innerText)),
        card: Boolean(card), enabled: card ? [...card.querySelectorAll('button')].every((b) => !b.disabled) : false };
    }, U.ar.athlete);
    const mapError = await boardMap(page);
    // Los errores de consola del corte inyectado son esperados; cualquier otro sigue contando en CE3.X.
    const added = s.errors.splice(errorsBefore);
    const injected = added.filter((e) => /ERR_INTERNET_DISCONNECTED|Failed to fetch|genesis_coach_triage/i.test(e));
    s.errors.push(...added.filter((e) => !injected.includes(e)));
    await shot(page, 'ce3-error-red');
    check(`${id}.E`, 'error de red al aplazar desde el tablero: aviso de error accesible (status/aria-live) con «Retry», tarjeta y acciones conservadas, sin éxito',
      cut === 1 && failure.tone === 'error' && failure.role === 'status' && failure.live === 'polite' && failure.retry && failure.card && failure.enabled
        && columnOf(mapError, U.ar) !== 'ACTIVE', `cortes ${cut} · ${JSON.stringify(failure)} · ar ${columnOf(mapError, U.ar)} · errores de consola esperados ${injected.length}`);
    assess(`${id}.EN`, 'escritorio EN marca crimson · aviso de error', await audit(page, ['[data-testid="triage-notice"]']));
    // Se cierra el aviso de error para que el doble envío espere el aviso nuevo (tras la respuesta del servidor).
    await page.locator('[data-testid="triage-notice"] button').last().click();
    await page.locator('[data-testid="triage-notice"]').waitFor({ state: 'detached' });

    // CE3.D · Doble clic en «1 day» de aplazar, con el recorrido real y sin espera fija (D1–D4). Reutiliza el request_id del
    // intento cortado (misma intención), como el reintento.
    const coach = await apiClient(U.cl);
    const goalKey = (await serverCard(coach, U.ar, 'GOAL_AMBIGUOUS', 'OPEN'))?.key ?? null;
    const mark = s.api.length;
    await goal.locator('button[data-action="SNOOZE"]').click();
    await watchCard(page, U.ar, 'GOAL_AMBIGUOUS');
    const d = await decideOnBoard(page, 'SNOOZE', () => goal.locator('button[data-snooze="1"]').dblclick());
    const shown = await cardState(page, U.ar, 'GOAL_AMBIGUOUS');
    const mapAfter = await boardMap(page);
    const watched = await stopWatch(page);
    const reloadStatus = await reloadBoard(page);
    const mapReloaded = await boardMap(page);
    const saved = await serverCard(coach, U.ar, 'GOAL_AMBIGUOUS', 'SNOOZED');
    const row = decisionRow(U.ar, goalKey);
    const snoozes = s.api.slice(mark).filter((r) => r.action === 'SNOOZE').length;
    const arAfter = mapAfter.find((m) => m.athlete === U.ar.athlete);
    const arReloaded = mapReloaded.find((m) => m.athlete === U.ar.athlete);
    const untilMs = d.body?.snooze_until ? new Date(d.body.snooze_until).getTime() - Date.now() : null;
    const tm = { actionMs: ms(d.t.sentAt, d.t.answeredAt), answerToRereadMs: ms(d.t.answeredAt, d.t.rereadSentAt), rereadMs: ms(d.t.rereadSentAt, d.t.rereadAt),
      rereadToBoardMs: ms(d.t.rereadAt, d.t.settledAt), noticeToBoardMs: ms(watched?.notice ?? null, watched?.gone ?? null) };
    tm.fixed1200WouldSeeNewBoard = tm.noticeToBoardMs === null ? null : tm.noticeToBoardMs <= 1200;
    report.timings.ce3d = tm;
    const rowUntil = row.split('~')[1];
    check(`${id}.D1`, 'aplazar desde el tablero: UNA sola petición pese al doble clic, dirigida a la tarjeta de objetivo ambiguo del atleta (clave y atleta del servidor, 1 día)',
      Boolean(goalKey) && snoozes === 1 && d.payload.card_key === goalKey && d.payload.athlete_id === U.ar.athlete && d.payload.days === 1,
      `envíos ${snoozes} · clave ${d.payload.card_key === goalKey ? '= tarjeta' : 'distinta'} · atleta ${d.payload.athlete_id === U.ar.athlete ? '= ar' : 'distinto'} · días ${d.payload.days}`);
    check(`${id}.D2`, 'respuesta de la acción: HTTP 200, ok, APPLIED, estado SNOOZED de esa tarjeta y vuelta en ~24 h; aviso de éxito',
      d.status === 200 && d.body?.ok === true && d.body?.status === 'APPLIED' && d.body?.state === 'SNOOZED' && d.body?.key === goalKey
        && untilMs !== null && Math.abs(untilMs - 86400000) < 15 * 60000 && shown.tone === 'ok' && watched?.tone === 'ok',
      `HTTP ${d.status} · ${d.body?.status}/${d.body?.state} · vuelve en ${untilMs === null ? '—' : (untilMs / 3600000).toFixed(2)} h · aviso ${shown.tone} · acción ${tm.actionMs} ms`);
    check(`${id}.D3`, 'la relectura pedida tras la respuesta ya no trae la tarjeta y el tablero la aplica: el atleta pasa a «Activo» sin ella',
      d.readStatus === 200 && Array.isArray(d.readBody?.cards) && !d.readBody.cards.some((c) => c.key === goalKey)
        && columnOf(mapAfter, U.ar) === 'ACTIVE' && !arAfter?.cards.includes('GOAL_AMBIGUOUS') && !shown.card,
      `relectura HTTP ${d.readStatus} en ${tm.rereadMs} ms (pedida ${tm.answerToRereadMs} ms tras la respuesta) · aplicada ${tm.rereadToBoardMs} ms después · aviso→tablero ${tm.noticeToBoardMs} ms · ar ${columnOf(mapAfter, U.ar)} [${arAfter?.cards ?? ''}]`);
    check(`${id}.D4`, 'persistencia: tras recargar sigue en «Activo» sin la tarjeta; el servidor la devuelve aplazada (lectura SNOOZED y decisión guardada con el mismo vencimiento)',
      reloadStatus === 200 && columnOf(mapReloaded, U.ar) === 'ACTIVE' && !arReloaded?.cards.includes('GOAL_AMBIGUOUS')
        && saved?.key === goalKey && saved?.state === 'SNOOZED' && row.split(',').length === 1 && row.startsWith('SNOOZED~') && sameInstant(d.body?.snooze_until, rowUntil),
      `recarga HTTP ${reloadStatus} · ar ${columnOf(mapReloaded, U.ar)} · lectura SNOOZED ${saved ? saved.state : 'sin la tarjeta'} · decisión ${row.split('~')[0] || 'ninguna'}${sameInstant(d.body?.snooze_until, rowUntil) ? ' (mismo vencimiento)' : ''}`);

    // Revocación de Women's con el tablero abierto: aplazar → «ya no aplica» y la tarjeta desaparece; la atleta sigue en Atención.
    const womens = page.locator(`[data-testid="flow-item"][data-athlete="${U.al.athlete}"] [data-testid="flow-card"][data-category="WOMENS"]`);
    const visible = await womens.count();
    const al = await apiClient(U.al);
    const revoked = await al.rpc('genesis_womens_performance_permission', { p_grant: false, p_share_summary: false });
    // Misma cadena que CE3.D (sin la espera fija de 1 s que había aquí): respuesta SOURCE_RESOLVED → relectura → tablero.
    await womens.locator('button[data-action="SNOOZE"]').click();
    const w = await decideOnBoard(page, 'SNOOZE', () => womens.locator('button[data-snooze="1"]').click());
    const notice = await page.locator('[data-testid="triage-notice"]').innerText();
    const mapRevoked = await boardMap(page);
    const alRevoked = mapRevoked.find((m) => m.athlete === U.al.athlete);
    check(`${id}.W1`, 'Women\'s revocado con el tablero abierto: «ya no aplica», la tarjeta desaparece y la atleta sigue en Atención por el chat',
      visible === 1 && !revoked.error && w.status === 200 && w.body?.ok === false && w.body?.status === 'SOURCE_RESOLVED' && w.readStatus === 200
        && /no longer applies/i.test(notice) && !alRevoked?.cards.includes('WOMENS') && alRevoked?.column === 'ATTENTION',
      `${visible} · ${revoked.error?.message ?? 'revocado'} · respuesta ${w.body?.status} · relectura ${ms(w.t.rereadSentAt, w.t.rereadAt)} ms · «${notice.slice(0, 80)}» · [${alRevoked?.cards}]`);
    // Reasignación: vuelve a compartir y se reasigna a otro coach Élite → el anterior deja de verla; el nuevo no hereda la solicitud.
    const shared = await al.rpc('genesis_womens_performance_share', { p_focus: 'TRAINING', p_share_summary: false });
    runSql(`update public.athletes_profile set coach_id = '${U.cx.coach}' where id = '${U.al.athlete}'`);
    await page.reload();
    await waitBoard(page);
    const mapMoved = await boardMap(page);
    const cx = await apiClient(U.cx);
    const cxRead = await cx.rpc('genesis_coach_triage', { p_action: 'READ', p_payload: { athlete_id: U.al.athlete } });
    const cxCats = (cxRead.data?.cards ?? []).map((c) => c.category);
    const permission = one(`select count(*) from private.womens_performance_permissions where athlete_id = '${U.al.athlete}' and revoked_at is null`);
    check(`${id}.W2`, 'reasignación a otro coach Élite: el anterior ya no ve a la atleta ni su Women\'s; el nuevo no hereda la solicitud; permiso revocado',
      !shared.error && columnOf(mapMoved, U.al) === 'ausente' && !cxRead.error && !cxCats.includes('WOMENS') && permission === '0',
      `${shared.error?.message ?? 'compartido'} · antes ${columnOf(mapMoved, U.al)} · nuevo [${cxCats}] · permisos activos ${permission}`);
    noAnalytics(id, 'coach Élite: Mi Tribu, «Hoy», tablero y paleta', s);
    finalErrors(id, 'coach Élite marca crimson (movimiento activo)', s);
  } catch (error) {
    await shot(page, 'ce3-error');
    check(`${id}.ERR`, 'recorrido del coach Élite (crimson, Women\'s) sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// CE4 · Verificaciones controladas de «Aplazar» desde el tablero sobre la tarjeta de objetivo ambiguo de at (sigue en Atención
// por su chat): un error 500 inyectado que no llega a la base, un rechazo REAL del servidor (días no válidos en el cuerpo) y
// una respuesta lenta: la prueba retiene la respuesta del aplazamiento y después la relectura, con la latencia de la relectura
// de la corrida 1 (2 825 ms en el servidor, registros de la API de revisión). Sin esperas fijas en las comprobaciones.
const SLOW_REREAD_MS = 2900;
async function coachSnoozeControls() {
  const s = await session(U.cl, { viewport: DESKTOP, locale: 'en' });
  const { page } = s;
  const id = 'CE4';
  try {
    await waitCoach(page);
    const first = page.waitForResponse((r) => isTriage(r.request(), 'READ'));
    await page.goto(`${APP}/coach?view=today&layout=board`);
    await first;
    await refreshReady(page);
    const coach = await apiClient(U.cl);
    const key = (await serverCard(coach, U.at, 'GOAL_AMBIGUOUS', 'OPEN'))?.key ?? null;
    const card = page.locator(cardSelector(U.at, 'GOAL_AMBIGUOUS'));
    const closeNotice = async () => {
      await page.locator('[data-testid="triage-notice"] button').last().click();
      await page.locator('[data-testid="triage-notice"]').waitFor({ state: 'detached' });
    };

    // 1) HTTP 500 inyectado por la prueba (la petición no llega a la base): aviso de error, nunca de éxito.
    let mark = s.api.length;
    const fail = (route) => (isTriage(route.request(), 'SNOOZE')
      ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'error 500 inyectado por la prueba', details: null, hint: null }) })
      : route.fallback());
    await page.route(TRIAGE_ROUTE, fail);
    await card.locator('button[data-action="SNOOZE"]').click();
    const e500 = await decideOnBoard(page, 'SNOOZE', () => card.locator('button[data-snooze="1"]').click());
    await page.locator('[data-testid="triage-notice"]').waitFor();
    await page.unroute(TRIAGE_ROUTE, fail);
    const after500 = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
    const reads500 = triageReads(s, mark);
    const rows500 = decisionRow(U.at, key);
    check(`${id}.S5`, 'error 500 del servidor al aplazar: aviso de error (nunca de éxito), tarjeta y acciones intactas, sin relectura y sin decisión guardada',
      Boolean(key) && e500.status === 500 && after500.tone === 'error' && !/snoozed|aplazada/i.test(after500.text) && after500.card && after500.enabled && reads500 === 0 && rows500 === '',
      `HTTP ${e500.status} · aviso ${after500.tone} «${after500.text.slice(0, 60)}» · tarjeta ${after500.card} · acciones ${after500.enabled ? 'activas' : 'bloqueadas'} · relecturas ${reads500} · decisión ${rows500 || 'ninguna'}`);
    await closeNotice();

    // 2) Rechazo REAL del servidor: la prueba cambia solo los días del cuerpo (2, no permitido); la base valida y rechaza.
    mark = s.api.length;
    const tamper = (route) => {
      if (!isTriage(route.request(), 'SNOOZE')) return route.fallback();
      const body = triageBody(route.request());
      body.p_payload.days = 2;
      return route.fallback({ postData: JSON.stringify(body) });
    };
    await page.route(TRIAGE_ROUTE, tamper);
    await card.locator('button[data-action="SNOOZE"]').click();
    const e400 = await decideOnBoard(page, 'SNOOZE', () => card.locator('button[data-snooze="1"]').click());
    await page.locator('[data-testid="triage-notice"]').waitFor();
    await page.unroute(TRIAGE_ROUTE, tamper);
    const after400 = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
    const reads400 = triageReads(s, mark);
    const reload400 = await reloadBoard(page);
    const kept = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
    const rows400 = decisionRow(U.at, key);
    check(`${id}.S4`, 'rechazo real del servidor (GENESIS_TRIAGE_SNOOZE_INVALID): aviso de error con su texto, nunca de éxito; tras recargar la tarjeta sigue abierta y no hay decisión',
      e400.status >= 400 && /GENESIS_TRIAGE_SNOOZE_INVALID/.test(JSON.stringify(e400.body)) && after400.tone === 'error' && /1, 3 or 7 days/.test(after400.text)
        && !/snoozed|aplazada/i.test(after400.text) && after400.card && after400.enabled && reads400 === 0 && reload400 === 200 && kept.card && rows400 === '',
      `HTTP ${e400.status} ${e400.body?.message ?? ''} · aviso ${after400.tone} «${after400.text.slice(0, 60)}» · relecturas ${reads400} · tras recargar tarjeta ${kept.card} · decisión ${rows400 || 'ninguna'}`);

    // 3) Respuesta lenta: el servidor responde, la prueba retiene esa respuesta y comprueba el estado intermedio; luego retiene la
    //    relectura (latencia simulada de la corrida 1) y comprueba que el aviso ya está y el tablero todavía no cambió.
    mark = s.api.length;
    let releaseAction;
    const actionGate = new Promise((r) => { releaseAction = r; });
    let actionHeld;
    const actionReady = new Promise((r) => { actionHeld = r; });
    let rereadHeld;
    const rereadReady = new Promise((r) => { rereadHeld = r; });
    let releaseReread;
    const rereadGate = new Promise((r) => { releaseReread = r; });
    let seenAction = false;
    let seenReread = false;
    const slow = async (route) => {
      const request = route.request();
      if (!seenAction && isTriage(request, 'SNOOZE')) {
        seenAction = true;
        const response = await route.fetch();
        actionHeld(response.status());
        await actionGate;
        return route.fulfill({ response });
      }
      if (seenAction && !seenReread && isTriage(request, 'READ')) {
        seenReread = true;
        const heldAt = Date.now();
        const response = await route.fetch();
        rereadHeld(Date.now() - heldAt);
        await Promise.all([rereadGate, new Promise((r) => { setTimeout(r, Math.max(0, SLOW_REREAD_MS - (Date.now() - heldAt))); })]);
        return route.fulfill({ response });
      }
      return route.fallback();
    };
    await page.route(TRIAGE_ROUTE, slow);
    await card.locator('button[data-action="SNOOZE"]').click();
    await watchCard(page, U.at, 'GOAL_AMBIGUOUS');
    let duringAction = null;
    let duringReread = null;
    let busyDuringReread = null;
    const slowRun = await decideOnBoard(page, 'SNOOZE', async () => {
      await card.locator('button[data-snooze="1"]').click();
      await actionReady;
      duringAction = { ...(await cardState(page, U.at, 'GOAL_AMBIGUOUS')), sent: s.api.slice(mark).filter((r) => r.action === 'SNOOZE').length };
      releaseAction();
      await page.locator('[data-testid="triage-notice"]').waitFor();
      await rereadReady;
      duringReread = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
      busyDuringReread = await refreshBusy(page);
      releaseReread();
    });
    await page.unroute(TRIAGE_ROUTE, slow);
    const afterSlow = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
    const mapSlow = await boardMap(page);
    const watchedSlow = await stopWatch(page);
    const reloadSlow = await reloadBoard(page);
    const persisted = await cardState(page, U.at, 'GOAL_AMBIGUOUS');
    const mapPersisted = await boardMap(page);
    const savedSlow = await serverCard(coach, U.at, 'GOAL_AMBIGUOUS', 'SNOOZED');
    const rowSlow = decisionRow(U.at, key);
    const sentSlow = s.api.slice(mark).filter((r) => r.action === 'SNOOZE').length;
    const noticeToBoard = ms(watchedSlow?.notice ?? null, watchedSlow?.gone ?? null);
    report.timings.ce4slow = { simulatedRereadMs: SLOW_REREAD_MS, rereadMs: ms(slowRun.t.rereadSentAt, slowRun.t.rereadAt), noticeToBoardMs: noticeToBoard,
      fixed1200WouldSeeNewBoard: noticeToBoard === null ? null : noticeToBoard <= 1200 };
    check(`${id}.L1`, 'respuesta lenta del aplazamiento: mientras no llega, ni aviso ni cambio; la tarjeta queda bloqueada (sin segundo envío)',
      duringAction?.tone === null && duringAction?.card && duringAction?.disabled && duringAction?.sent === 1,
      `aviso ${duringAction?.tone ?? 'ninguno'} · tarjeta ${duringAction?.card} · acciones ${duringAction?.disabled ? 'bloqueadas' : 'activas'} · envíos ${duringAction?.sent}`);
    check(`${id}.L2`, 'relectura lenta: con el aviso de éxito ya visible el tablero aún no cambia («Actualizar» ocupado); al llegar, la tarjeta desaparece y el atleta sigue en Atención por su chat',
      slowRun.status === 200 && slowRun.body?.state === 'SNOOZED' && duringReread?.tone === 'ok' && duringReread?.card && busyDuringReread === true
        && slowRun.readStatus === 200 && !afterSlow.card && columnOf(mapSlow, U.at) === 'ATTENTION' && noticeToBoard !== null && noticeToBoard > 1200,
      `aviso ${duringReread?.tone} con la tarjeta ${duringReread?.card ? 'aún visible' : 'ya retirada'} · «Actualizar» ${busyDuringReread ? 'ocupado' : 'libre'} · relectura ${report.timings.ce4slow.rereadMs} ms · aviso→tablero ${noticeToBoard} ms (una lectura fija a 1,2 s habría visto el tablero anterior: ${noticeToBoard > 1200 ? 'sí' : 'no'}) · at ${columnOf(mapSlow, U.at)}`);
    check(`${id}.L3`, 'persistencia tras la respuesta lenta: UNA petición; tras recargar la tarjeta no vuelve y el servidor la guarda aplazada',
      sentSlow === 1 && reloadSlow === 200 && !persisted.card && columnOf(mapPersisted, U.at) === 'ATTENTION' && savedSlow?.key === key && sameInstant(slowRun.body?.snooze_until, rowSlow.split('~')[1]) && savedSlow?.state === 'SNOOZED' && rowSlow.startsWith('SNOOZED~'),
      `envíos ${sentSlow} · recarga HTTP ${reloadSlow} · tarjeta ${persisted.card ? 'visible' : 'ausente'} · lectura SNOOZED ${savedSlow?.state ?? 'sin la tarjeta'} · decisión ${rowSlow.split('~')[0] || 'ninguna'}`);

    // Fallos provocados por la prueba: un 500 y un 400 de la RPC (red y consola). Cualquier otro sigue contando en CE4.X.
    const http = expectFailures(s.httpFailures, /rpc\/genesis_coach_triage (500|400)/, 2);
    const logged = expectFailures(s.errors, /status of (500|400)/, 2);
    report.ce4ExpectedFailures = { http, console: logged };
    noAnalytics(id, 'coach Élite: «Hoy» (tablero) con aplazamientos', s);
    finalErrors(id, `coach Élite: aplazamientos controlados (fallos provocados retirados: HTTP ${http}, consola ${logged})`, s);
  } catch (error) {
    await shot(page, 'ce4-error');
    check(`${id}.ERR`, 'verificaciones controladas de «Aplazar» sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// Movimiento reducido: ninguna animación ni transición propia; mismas vistas.
async function reducedMotionProbe() {
  setCoachTheme('dark');
  const s = await session(U.cl, { viewport: DESKTOP, locale: 'es', motion: 'reduce' });
  const { page } = s;
  try {
    await waitCoach(page);
    await page.evaluate(() => { window.__motion = []; });
    await visibleNav(page).getByRole('button', { name: 'Hoy' }).click();
    await page.locator('[data-testid="triage-cards"]').waitFor();
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await waitBoard(page);
    await openPalette(page, 'keyboard');
    await sleep(400);
    const events = await page.evaluate(() => window.__motion);
    const own = events.filter((m) => /genesis-(press|lift|cc-nav|layout-switch|enter|fade|dialog|flow|palette)/.test(m.cls) || /^genesis-/.test(m.name));
    report.motion.reduced = own.length;
    check('RM', 'prefers-reduced-motion: sin animaciones ni transiciones propias (vistas, tablero y paleta funcionan igual)', own.length === 0,
      own.slice(0, 3).map((m) => `${m.type}:${m.name}`).join(', '));
  } finally {
    await s.context.close();
  }
}

// --------------------------------------------------------------------------------------------- coaches Ignición y Evolución
async function coachIgnition() {
  const s = await session(U.ci, { viewport: DESKTOP, locale: 'es' });
  const { page } = s;
  const id = 'CI';
  try {
    await waitCoach(page);
    const seat = page.locator('[data-testid="coach-seat-indicator"]');
    const seatText = (await seat.innerText()).replace(/\s+/g, ' ');
    const usage = (await page.locator('[data-testid="coach-seat-usage"]').innerText()).replace(/\s+/g, ' ');
    check(`${id}.P`, 'Ignición al tope: «5 / 5» del servidor, estado lleno y aviso semántico (sin ámbar 300)',
      /5 \/ 5/.test(seatText) && /Tope alcanzado/.test(seatText) && (await seat.getAttribute('data-state')) === 'full' && /5 \/ 5/.test(usage)
        && (await page.locator('.text-amber-300').count()) === 0, `${seatText} · ${usage.slice(0, 60)}`);
    await visibleNav(page).getByRole('button', { name: 'Hoy' }).click();
    await page.locator('[data-testid="triage-cards"]').waitFor();
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await waitBoard(page);
    const map = await boardMap(page);
    const ai = map.find((m) => m.athlete === U.ai.athlete);
    check(`${id}.B`, 'tablero Ignición: rutina por auditar → Atención (tarjeta ROUTINE + señal del roster); las 4 plazas restantes en «Activo»',
      ai?.column === 'ATTENTION' && ai.cards.includes('ROUTINE') && /pendiente de auditoría/.test(ai.text) && map.filter((m) => m.column === 'ACTIVE').length === 4,
      `ai ${ai?.column} [${ai?.cards}] · activos ${map.filter((m) => m.column === 'ACTIVE').length}`);
    await page.locator(`[data-testid="flow-item"][data-athlete="${U.ai.athlete}"] [data-testid="flow-card"][data-category="ROUTINE"] button[data-action="REVIEW"]`).click();
    await page.waitForURL(new RegExp(`/coach/client/${U.ai.athlete}\\?tab=training$`));
    await page.goBack();
    await waitBoard(page);
    await openPalette(page, 'keyboard');
    const results = await paletteType(page, 'inaki');
    await page.keyboard.press('Escape');
    check(`${id}.K`, 'paleta Ignición: General, Entreno y Chat; sin Nutrición ni Seguimiento (no los gestiona el plan); «Revisar» abre Entreno',
      JSON.stringify(results.map((r) => r.split(':').pop()).sort()) === '["chat","overview","training"]', results.map((r) => r.split(':').pop()).join(','));
    await page.goto(`${APP}/coach`);
    await waitCoach(page);
    await page.locator('#genesis-cc-main button[aria-haspopup="dialog"]').click();
    const dialog = page.locator('[data-testid="coach-acquisition-dialog"]');
    await dialog.locator('[data-testid="acquisition-code-PRO"]').waitFor();
    const locked = await Promise.all(['EVO', 'PRO'].map((code) => dialog.locator(`[data-testid="acquisition-code-${code}"] button`).isDisabled()));
    check(`${id}.M`, 'códigos: Evolución y Élite bloqueados para Ignición (botón deshabilitado)', locked.every(Boolean), JSON.stringify(locked));
    await shot(page, 'ci-codigos');
    assess(`${id}.MD`, 'escritorio ES · modal de códigos (Ignición)', await audit(page, ['[data-testid="coach-acquisition-dialog"]']));
    await page.keyboard.press('Escape');
    finalErrors(id, 'coach Ignición', s);
  } catch (error) {
    await shot(page, 'ci-error');
    check(`${id}.ERR`, 'recorrido del coach Ignición sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

async function coachEvolution() {
  const s = await session(U.ce, { viewport: MOBILE, locale: 'es' });
  const { page } = s;
  const id = 'CV';
  try {
    await waitCoach(page);
    const usage = (await page.locator('[data-testid="coach-seat-usage"]').innerText()).replace(/\s+/g, ' ');
    check(`${id}.P`, 'Evolución: plazas «2 / 15» del servidor', /2 \/ 15/.test(usage), usage.slice(0, 60));
    await page.goto(`${APP}/coach?view=today&layout=board`);
    await waitBoard(page);
    const map = await boardMap(page);
    const ae = map.find((m) => m.athlete === U.ae.athlete);
    const aem = map.find((m) => m.athlete === U.aem.athlete);
    const cats = map.flatMap((m) => m.cards);
    check(`${id}.B`, 'Evolución (enlace directo al tablero): ambiguo + hito + renovación → Encuesta/Borrador; solo hito + renovación → Hito/Renovación; sin Women\'s ni inactividad',
      ae?.column === 'SURVEY_DRAFT' && ['GOAL_AMBIGUOUS', 'MILESTONE', 'RENEWAL'].every((c) => ae.cards.includes(c)) && aem?.column === 'MILESTONE_RENEWAL'
        && !cats.includes('WOMENS') && !cats.includes('INACTIVITY'), `ae ${ae?.column} [${ae?.cards}] · aem ${aem?.column} [${aem?.cards}]`);
    await shot(page, 'cv-tablero');
    assess(`${id}.T`, 'móvil ES oscuro · Tablero (Evolución)', await audit(page, ['.genesis-cc']));
    await openPalette(page, 'button');
    const results = await paletteType(page, 'elodie');
    await page.keyboard.press('Escape');
    check(`${id}.K`, 'paleta Evolución: General, Entreno, Nutrición y Chat; sin Seguimiento (módulo Élite)',
      JSON.stringify(results.map((r) => r.split(':').pop()).sort()) === '["chat","nutrition","overview","training"]', results.map((r) => r.split(':').pop()).join(','));
    finalErrors(id, 'coach Evolución móvil', s);
  } catch (error) {
    await shot(page, 'cv-error');
    check(`${id}.ERR`, 'recorrido del coach Evolución sin excepción', false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// --------------------------------------------------------------------------------------------- Super Admin
async function superAdmin(combo) {
  const s = await session(U.admin, { viewport: combo.viewport, locale: combo.locale, adminTheme: combo.theme });
  const { page } = s;
  const id = combo.id;
  const en = combo.locale === 'en';
  try {
    await page.waitForURL(/\/super-admin/);
    await page.locator('#genesis-cc-main').waitFor();
    await sleep(800);
    const navNames = (await visibleNav(page).locator('button').allInnerTexts()).map((n) => n.trim());
    // F7.2 de diciembre: «Embudos y cohortes» se añade al final del menú de Super Admin (y del coach Élite).
    const expectedNav = en ? ['Overview', 'Athletes', 'Settings', 'Pilot metrics', 'Funnels and cohorts'] : ['Resumen', 'Atletas', 'Ajustes', 'Métricas del piloto', 'Embudos y cohortes'];
    const toggles = await page.locator('.genesis-cc [aria-label^="Idioma"]:visible, .genesis-cc [aria-label^="Language"]:visible').count();
    check(`${id}.S`, `marco Super Admin (${combo.label}): navegación con estado accesible, idioma visible y sin desbordamiento`,
      JSON.stringify(navNames) === JSON.stringify(expectedNav) && (await activeView(page)) === 'DASHBOARD' && toggles >= 1
        && (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${navNames.join('/')} · idioma ${toggles}`);
    await shot(page, `${id}-resumen`);
    assess(`${id}.R`, `${combo.label} · Super Admin (resumen)`, await audit(page, ['.genesis-cc']));
    // Selector existente: el botón «Métricas del piloto» sigue funcionando; ?view=metrics se recarga y Atrás vuelve.
    await page.getByRole('button', { name: en ? 'Pilot metrics' : 'Métricas del piloto' }).click();
    await page.waitForURL(/\?view=metrics$/);
    await page.locator('[data-testid="pilot-metrics"]').waitFor();
    await page.reload();
    await page.locator('[data-testid="pilot-metrics"]').waitFor();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/super-admin' && !u.search);
    check(`${id}.U`, 'vistas en la URL: Métricas del piloto se conserva al recargar y Atrás vuelve al resumen', (await activeView(page)) === 'DASHBOARD', urlOf(page));
    // Paleta: solo lo cargado; coach por nombre y atleta del directorio sin acentos; cobertura declarada; sin Women's ni diarios.
    await openPalette(page, combo.viewport.width < 600 ? 'button' : 'keyboard');
    const coachHits = await paletteType(page, `${TAG}-cl`);
    const status = await page.locator('[data-testid="command-palette-status"]').innerText();
    const allText = await page.locator('[data-testid="command-palette"]').innerText();
    const athleteHits = await paletteType(page, `nunez ${TAG.slice(0, 6)}`);
    const optionsText = await page.locator('[data-testid="command-palette"] [role="listbox"]').innerText();
    check(`${id}.K1`, 'paleta del Super Admin: coach por nombre y atleta sin acentos; cobertura «cargados»; nada de Women\'s, diarios ni ids',
      coachHits.some((h) => /^coach:.+:detail$/.test(h)) && athleteHits[0]?.startsWith('athlete:') && (en ? /loaded/ : /cargados/).test(status)
        && !/women|diario|journal/i.test(`${allText} ${optionsText}`) && !UUID_TEXT.test(optionsText),
      `coach ${coachHits.slice(0, 3).join(',')} · atleta ${athleteHits.slice(0, 2).join(',')} · «${status}»`);
    await shot(page, `${id}-paleta`);
    assess(`${id}.KP`, `${combo.label} · paleta del Super Admin`, await audit(page, ['[data-testid="command-palette"]']));
    await page.keyboard.press('Enter');
    await page.waitForURL(/\?view=athletes$/);
    await sleep(500);
    const search = page.getByRole('textbox', { name: en ? 'Search athlete' : 'Buscar atleta' });
    const directory = await page.locator('#genesis-cc-main').innerText();
    await search.fill('ÑUÑEZ');
    await sleep(300);
    const filtered = await page.locator('#genesis-cc-main').innerText();
    check(`${id}.K2`, 'Intro sobre el atleta abre el directorio filtrado; la búsqueda del directorio ignora acentos y mayúsculas',
      directory.includes(U.al.name) && filtered.includes(U.al.name), `${urlOf(page)}`);
    await shot(page, `${id}-directorio`);
    assess(`${id}.D`, `${combo.label} · directorio de atletas`, await audit(page, ['#genesis-cc-main']));
    finalErrors(id, `Super Admin ${combo.label}`, s);
  } catch (error) {
    await shot(page, `${id}-error`);
    check(`${id}.ERR`, `recorrido del Super Admin (${combo.label}) sin excepción`, false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// --------------------------------------------------------------------------------------------- atletas (apps intactas, marca heredada)
async function athlete(who, combo, routes) {
  const s = await session(who, { viewport: combo.viewport, locale: combo.locale });
  const { page } = s;
  const id = combo.id;
  try {
    await page.waitForURL(/\/client/);
    const results = [];
    for (const route of routes) {
      await page.goto(`${APP}${route.path}`);
      if (route.wait) await page.locator(route.wait).first().waitFor({ timeout: 45000 });
      await sleep(1500);
      const path = new URL(page.url()).pathname;
      results.push(`${route.path}→${path === route.path ? 'ok' : path}`);
      await shot(page, `${id}-${route.path.split('/').pop()}`);
      if (route.audit) assess(`${id}.${route.audit}`, `${combo.label} · ${route.path}`, await audit(page, [route.auditSelector || '#root']));
    }
    check(`${id}.A`, `${combo.label}: ${routes.map((r) => r.name).join(', ')} siguen funcionando (ruta conservada)`, results.every((r) => r.endsWith('ok')), results.join(' · '));
    if (combo.accent) {
      await page.waitForFunction((want) => getComputedStyle(document.querySelector('.genesis-theme-root')).getPropertyValue('--genesis-accent').trim().toLowerCase() === want,
        combo.accent, { timeout: 10000 }).catch(() => {});
    }
    const accent = await page.evaluate(() => getComputedStyle(document.querySelector('.genesis-theme-root')).getPropertyValue('--genesis-accent').trim());
    if (combo.accent) check(`${id}.M`, `${combo.label}: el portal hereda la marca del coach Élite`, accent.toLowerCase() === combo.accent, accent);
    finalErrors(id, combo.label, s);
  } catch (error) {
    await shot(page, `${id}-error`);
    check(`${id}.ERR`, `${combo.label} sin excepción`, false, `${String(error.message).split('\n')[0]} (${urlOf(page)})`);
  } finally {
    await s.context.close();
  }
}

// --------------------------------------------------------------------------------------------- público (registro y acceso)
async function publicPages(combo) {
  const s = await session(null, { viewport: combo.viewport, locale: combo.locale, login: false });
  const { page } = s;
  try {
    for (const path of ['/', '/register/athlete', '/register/coach']) {
      await page.goto(`${APP}${path}`);
      await page.locator('input[type="email"], input').first().waitFor();
      await sleep(600);
      const tag = path === '/' ? 'acceso' : path.split('/').pop();
      await shot(page, `${combo.id}-${tag}`);
      assess(`${combo.id}.${tag.slice(0, 3).toUpperCase()}`, `${combo.label} · ${path} (apariencia fija)`, await audit(page, ['#root']));
    }
    finalErrors(combo.id, `páginas públicas ${combo.label}`, s);
  } catch (error) {
    check(`${combo.id}.ERR`, `páginas públicas ${combo.label} sin excepción`, false, String(error.message).split('\n')[0]);
  } finally {
    await s.context.close();
  }
}

// --------------------------------------------------------------------------------------------- limpieza
async function cleanup() {
  if (!before) return;
  const userIds = [...new Set(created)];
  if (REVIEW) {
    const athleteIds = Object.values(U).map((u) => u.athlete).filter(Boolean);
    const failures = await rv.cleanupRun(rv.adminClient(k.serviceKey), { userIds, athleteIds }).catch((error) => [error.message]);
    const diffs = rv.diffSnapshots(before, rv.snapshot());
    const left = one(`select count(*) from auth.users where email like 'f0-${TAG}%'`);
    report.cleanup = { ok: failures.length === 0 && diffs.length === 0 && left === '0', changedTables: diffs, errors: failures.slice(0, 3) };
  } else {
    const users = userIds.map((v) => `'${v}'`).join(', ');
    const r = users ? lab.psqlLocal(`begin;
alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
delete from public.chat_messages where sender_id in (${users}) or recipient_id in (${users});
alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
delete from public.system_notifications where recipient_id in (${users});
delete from public.system_notifications where resource_id in (select id from public.athletes_profile where user_id in (${users}));
delete from public.audit_logs where user_id in (${users});
delete from public.daily_logs where user_id in (${users});
delete from public.user_preferences where user_id in (${users});
delete from public.athletes_profile where user_id in (${users});
delete from public.coaches_profile where user_id in (${users});
delete from public.users_master where id in (${users});
delete from auth.users where id in (${users});
commit;`, { single: false, tuples: true }) : { status: 0 };
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
    report.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs, stderr: r.status === 0 ? '' : String(r.stderr).slice(0, 300) };
  }
  report.forbiddenRequests = forbidden;
  check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la de antes (todas las tablas, auth y storage)', report.cleanup.ok,
    report.cleanup.changedTables.length ? report.cleanup.changedTables.join(', ') : 'sin diferencias');
  check('PROD', 'ninguna petición a producción (bloqueadas y contadas)', forbidden === 0, `${forbidden}`);
}

// --------------------------------------------------------------------------------------------- ejecución
let exit = 1;
try {
  console.log(`F7.1 · E2E de interfaz en ${report.lab} (${TAG})`);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f71-ui-review' : 'f71-ui');
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error('compilación fallida');
  report.commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'public', 'package.json', 'vite.config.js'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  const indexHtml = readFileSync(resolve(outDir, 'index.html'), 'utf8');
  const js = readdirSync(resolve(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('K0', `paquete compilado contra el destino (${REVIEW ? 'revisión' : 'laboratorio'}), sin el ref de producción; candidata ${report.commit.slice(0, 7)}${report.dirty ? ' + cambios sin commit' : ''}`,
    js.includes(API_HOST) && !`${indexHtml}${js}`.includes(FORBIDDEN_REF), `árbol ${report.dirty ? 'con cambios' : 'limpio'}`);
  await prepare();
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();

  if (ONLY === 'snooze') {
    await coachEliteBrandAndWomens();
    await coachSnoozeControls();
  } else {
    await publicPages({ id: 'P1', label: 'móvil ES', viewport: MOBILE, locale: 'es' });
    await publicPages({ id: 'P2', label: 'escritorio EN', viewport: DESKTOP, locale: 'en' });
    setCoachTheme('crimson');
    await athlete(U.al, { id: 'AL', label: 'atleta Élite (móvil ES, marca crimson heredada)', viewport: MOBILE, locale: 'es', accent: '#ef4444' }, [
      { name: 'Inicio', path: '/client', wait: 'main, #root > *' },
      { name: 'Trainer Pro', path: '/client/entrenamiento', wait: '#root > *' },
      { name: 'El Arquitecto', path: '/client/arquitecto', wait: '#root > *' },
      { name: 'Disciplina', path: '/client/disciplina', wait: '[data-testid="discipline-today"]' },
      { name: 'Women\'s', path: '/client/womens-performance', wait: '[aria-labelledby="womens-route-title"]', audit: 'WP', auditSelector: '[aria-labelledby="womens-route-title"]' },
    ]);
    await athlete(U.ai, { id: 'AI', label: 'atleta Ignición (escritorio EN)', viewport: DESKTOP, locale: 'en' }, [
      { name: 'Trainer Pro', path: '/client/entrenamiento', wait: '#root > *' },
    ]);
    await athlete(U.ae, { id: 'AE', label: 'atleta Evolución (móvil EN)', viewport: MOBILE, locale: 'en' }, [
      { name: 'Trainer Pro', path: '/client/entrenamiento', wait: '#root > *' },
      { name: 'El Arquitecto', path: '/client/arquitecto', wait: '#root > *' },
    ]);
    await coachEliteDesktop();
    await coachEliteMobile();
    await reducedMotionProbe();
    await coachIgnition();
    await coachEvolution();
    await superAdmin({ id: 'SA1', label: 'escritorio EN claro', viewport: DESKTOP, locale: 'en', theme: 'light' });
    await superAdmin({ id: 'SA2', label: 'móvil ES oscuro', viewport: MOBILE, locale: 'es', theme: 'dark' });
    await coachEliteBrandAndWomens();
    await coachSnoozeControls();
  }
  exit = 0;
} catch (error) {
  check('X', 'ejecución del E2E', false, String(error?.message ?? error).split('\n')[0]);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  await cleanup().catch((error) => check('CLEAN', 'limpieza', false, error.message));
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = ONLY ? `f71-ui-${ONLY}-${TAG}.json` : 'f71-ui.json';
  writeFileSync(resolve(OUT, file), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F7.1 · E2E de interfaz${ONLY ? ` (--only ${ONLY})` : ''}: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${resolve(OUT, file)}`);
  process.exit(report.pass ? 0 : 1);
}

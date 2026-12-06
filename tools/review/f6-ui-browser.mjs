// F6 · E2E de INTERFAZ en el laboratorio Docker genesis-f6 o, con --target review, en el proyecto de revisión genesis-f5-review
// (tmavvpogmyhecocmhrtz; nunca producción). Paquete de esta rama compilado con vite build contra el destino (sin compuertas: V2
// e invitaciones con su configuración por defecto) y servido con vite preview.
//   GENESIS_LAB=genesis-f6 node tools/review/f6-ui-browser.mjs
//   GENESIS_LAB=genesis-f6 node tools/review/with-review-keys.mjs --with-secret tools/review/f6-ui-browser.mjs --target review
// Requiere `npm i --no-save playwright-core@1.65.0` y Chrome instalado.
// En revisión: cuentas QA con la API de administración de Auth (f6-review-common.mjs), fechas envejecidas solo en los objetos
// de la corrida, archivado con la función DESPLEGADA (EXECUTE_SYNTHETIC tras la guarda de candidatas exactas), toda petición a
// producción bloqueada y contada, y solo los errores de Realtime cuentan como entorno (la frontera del atleta sí está servida).
// Cuentas sintéticas f0-f6ui<corrida>-*@example.test (coach Élite, atleta Élite femenina con programa, Super Admin) creadas con el
// arnés de F0; contraseñas aleatorias en memoria. Datos: tres fotos extra de comida del día (activa, revisada y vencida) subidas
// con la API de Storage, la revisada marcada por la RPC real del coach, fechas envejecidas solo en el laboratorio y archivadas
// con runRetention (la lógica exacta de la función interna, modo EXECUTE_SYNTHETIC); una foto de alta para el ZIP.
// Combinaciones por pares (cada par de valores de tamaño, idioma y tema aparece al menos una vez):
//   móvil 390×844 ES oscuro · móvil EN claro · escritorio 1280×900 ES claro · escritorio EN oscuro.
// En cada pantalla nueva o cambiada: textos en el idioma, contraste WCAG AA del texto de los componentes de F6 (capas
// semitransparentes y opacidad compuestas; controles deshabilitados exentos), desbordamiento horizontal, imágenes rotas y
// errores de consola. Acciones reales: permiso, solicitud de adaptación, declaración clínica (aviso y vuelta a «sin indicar»),
// correo (guardar y baja), «Marcar evidencia revisada», ZIP verificado (y abierto con Python zipfile) y CSV de métricas.
// Limpieza en `finally`: borra objetos, filas y cuentas de la corrida y comprueba que la base vuelve a ser idéntica a la de antes
// (todas las tablas de public/private, auth y storage por identidad).
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import { uiText } from '../../src/i18n/interfaceText.js';
import { verifyStoreZip } from '../../src/utils/zipStore.js';
import { runRetention } from '../../supabase/functions/genesis-meal-evidence-retention/retention.js';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f6') throw new Error('usa GENESIS_LAB=genesis-f6');
const targetIndex = process.argv.indexOf('--target');
const REVIEW = targetIndex >= 0 && process.argv[targetIndex + 1] === 'review';
if (targetIndex >= 0 && !REVIEW) throw new Error('--target solo admite «review»');
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const PORT = REVIEW ? 5297 : 5296;
const APP = `http://127.0.0.1:${PORT}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f6/ui-review' : '.lab/f6/ui');
mkdirSync(OUT, { recursive: true });
const rk = REVIEW ? rv.reviewKeys({ secret: true }) : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const created = [];
let forbidden = 0;
const TAG = `f6ui${randomBytes(3).toString('hex')}`;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(10)} ${description}${detail ? ` · ${String(detail).slice(0, 220)}` : ''}`);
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
const service = createClient(API, k.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const t = (text, locale) => uiText(text, locale).trim();

const COMBOS = [
  { id: 'movil-es-oscuro', viewport: { width: 390, height: 844 }, locale: 'es', theme: 'dark' },
  { id: 'movil-en-claro', viewport: { width: 390, height: 844 }, locale: 'en', theme: 'light' },
  { id: 'escritorio-es-claro', viewport: { width: 1280, height: 900 }, locale: 'es', theme: 'light' },
  { id: 'escritorio-en-oscuro', viewport: { width: 1280, height: 900 }, locale: 'en', theme: 'dark' },
];

// --------------------------------------------------------------------------------------------- auditoría dentro de la página
async function audit(page, selectors) {
  return page.evaluate((sels) => {
    // Cualquier formato de color (rgb, oklch, color(srgb …), color-mix) se normaliza pintándolo en un lienzo de 1×1.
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
    for (const sel of sels) {
      for (const root of document.querySelectorAll(sel)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = n.textContent.replace(/\s+/g, ' ').trim();
          const el = n.parentElement;
          if (!text || !el || el.closest('option, script, style')) continue;
          const st = getComputedStyle(el);
          if (st.visibility === 'hidden' || st.display === 'none' || !el.getClientRects().length) continue;
          if (el.closest('button:disabled, fieldset:disabled, [aria-disabled="true"], input:disabled, select:disabled')) continue;
          const bg = background(el);
          const fgc = parse(st.color);
          const fg = mix(mix(fgc.rgb, fgc.a, bg), opacity(el), bg);
          const r = Math.round(ratio(fg, bg) * 100) / 100;
          const size = parseFloat(st.fontSize);
          const min = size >= 24 || (Number(st.fontWeight) >= 700 && size >= 18.66) ? 3 : 4.5;
          measured += 1;
          if (!worst || r < worst.ratio) worst = { ratio: r, text: text.slice(0, 60), min };
          if (r < min) failures.push({ ratio: r, min, text: text.slice(0, 60), selector: sel });
        }
      }
    }
    const broken = [...document.images].filter((i) => i.complete && i.getAttribute('src') && i.naturalWidth === 0).length;
    return { measured, failures, worst, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, broken,
      // Texto sin text-transform: el idioma se comprueba sobre el texto real, no sobre su presentación en mayúsculas.
      text: document.body.textContent.replace(/\s+/g, ' ') };
  }, selectors);
}

function assess(id, label, result, { expect = [], forbid = [] } = {}) {
  check(`${id}.C`, `${label}: contraste AA del texto de F6`, result.measured > 0 && result.failures.length === 0,
    `${result.measured} textos · peor ${result.worst?.ratio ?? '—'}:1 («${result.worst?.text ?? ''}»)${result.failures.length ? ` · fallos ${JSON.stringify(result.failures.slice(0, 3))}` : ''}`);
  check(`${id}.L`, `${label}: sin desbordamiento horizontal ni imágenes rotas`, !result.overflow && result.broken === 0, `desborde ${result.overflow} · rotas ${result.broken}`);
  const missing = expect.filter((s) => !result.text.includes(s));
  const present = forbid.filter((s) => result.text.includes(s));
  check(`${id}.T`, `${label}: textos en el idioma (sin mezcla en los de F6)`, missing.length === 0 && present.length === 0,
    `${missing.length ? `faltan ${JSON.stringify(missing)}` : ''}${present.length ? ` sobran ${JSON.stringify(present)}` : ''}`);
}

// --------------------------------------------------------------------------------------------- preparación
let ids = null;
const paths = {};
let before = null;
let runStart = null;
let server = null;
let browser = null;
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, tag: TAG, combos: COMBOS.map((c) => c.id) };

async function webp([r, g, b]) {
  return new Uint8Array(await sharp({ create: { width: 160, height: 120, channels: 3, background: { r, g, b } } }).webp({ quality: 80 }).toBuffer());
}
async function upload(path, bytes) {
  const response = await fetch(`${API}/storage/v1/object/athlete_evidence/${path}`, {
    method: 'POST', body: bytes,
    headers: { Authorization: `Bearer ${k.serviceKey}`, apikey: k.serviceKey, 'Content-Type': 'image/webp', 'x-upsert': 'true' },
  });
  if (!response.ok) throw new Error(`subida sintética falló (${response.status})`);
}

async function prepare() {
  if (Number(one("select count(*) from auth.users where email like 'f0-f6ui%@example.test'")) !== 0) throw new Error('hay cuentas f0-f6ui* de una corrida anterior');
  before = JSON.parse(one(SNAPSHOT_SQL));
  if (REVIEW) await prepareReviewAccounts();
  else prepareLabAccounts();
  const today = one("select (now() at time zone 'UTC')::date::text");
  ids.today = today;
  Object.assign(paths, {
    active: `${ids.athlete}/daily_meals/${today}/extra_${randomUUID()}.webp`,
    reviewed: `${ids.athlete}/daily_meals/${today}/extra_${randomUUID()}.webp`,
    expired: `${ids.athlete}/daily_meals/${today}/extra_${randomUUID()}.webp`,
    onboarding: `${ids.athlete}/week_0/front_${randomUUID()}.webp`,
  });
  await upload(paths.active, await webp([200, 120, 40]));
  await upload(paths.reviewed, await webp([60, 160, 90]));
  await upload(paths.expired, await webp([40, 90, 200]));
  await upload(paths.onboarding, await webp([150, 150, 150]));
  psql(`${harness}
do $s2$
begin
  update storage.objects set created_at = now() - interval '80 hours' where bucket_id = 'athlete_evidence' and name = '${paths.expired}';
  update storage.objects set created_at = now() - interval '30 hours' where bucket_id = 'athlete_evidence' and name = '${paths.reviewed}';
  perform pg_temp.f0_daily_log_fixture('${ids.athleteUser}'::uuid, '${today}'::date, jsonb_build_object('schema_version', '5',
    'time_zone', 'UTC', 'local_date', '${today}', 'revision', 1, 'extras', jsonb_build_array(
      jsonb_build_object('key', 'extra:e1', 'id', 'e1', 'label', 'Batido', 'photo_path', '${paths.active}', 'revision', 1, 'recorded_at', now()),
      jsonb_build_object('key', 'extra:e2', 'id', 'e2', 'label', 'Ensalada', 'photo_path', '${paths.reviewed}', 'revision', 1, 'recorded_at', now()),
      jsonb_build_object('key', 'extra:e3', 'id', 'e3', 'label', 'Arepa', 'photo_path', '${paths.expired}', 'revision', 1, 'recorded_at', now()))));
  if pg_temp.f0_as('${ids.coach}'::uuid, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', '${ids.athlete}', '${paths.reviewed}')) not like 'OK:%' then
    raise exception 'F6UI_REVIEW_FAILED';
  end if;
  update private.meal_evidence_lifecycle set reviewed_at = now() - interval '25 hours' where object_path = '${paths.reviewed}';
  insert into public.athlete_photos (athlete_id, coach_id, week_number, front_path) values ('${ids.athlete}', '${ids.coachProfile}', 0, '${paths.onboarding}');
end $s2$;`);
  runStart = one('select now()::text');
  let retention;
  if (REVIEW) {
    // Guarda: solo las dos fotos de esta corrida pueden ser candidatas sintéticas vencidas; si hay otra, no se borra nada.
    const guard = rv.syntheticDueMatches([paths.reviewed, paths.expired]);
    if (!guard.ok) throw new Error(`GUARDA: ${guard.count} candidatas sintéticas en lugar de las 2 de esta corrida; no se ejecuta EXECUTE_SYNTHETIC`);
    const response = await fetch(rv.RETENTION_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: rk.secretKey }, body: JSON.stringify({ mode: 'EXECUTE_SYNTHETIC', limit: 50 }),
    });
    const json = await response.json().catch(() => null);
    retention = { ok: response.status === 200 && json?.claimed === 2, counts: json?.counts };
  } else {
    retention = await runRetention({
      rpc: (name, args) => service.rpc(name, args),
      removeObjects: (list) => service.storage.from('athlete_evidence').remove(list),
    }, { mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  }
  const states = one(`select string_agg(coalesce(archive_reason, 'ACTIVE'), ',' order by archive_reason) from private.meal_evidence_lifecycle
    where object_path in ('${paths.reviewed}', '${paths.expired}')`);
  check('SETUP', `cuentas sintéticas, 4 fotos subidas por Storage; revisada y vencida archivadas por ${REVIEW ? 'la función desplegada' : 'runRetention'} (EXECUTE_SYNTHETIC)`,
    retention.ok && retention.counts?.deleted === 2 && Number(one(`select count(*) from storage.objects where name in ('${paths.reviewed}', '${paths.expired}')`)) === 0,
    `${JSON.stringify(retention.counts)} · ${states}`);
}

function prepareLabAccounts() {
  const out = psql(`${harness}
create temp table f6ui_ids (k text primary key, v text);
do $setup$
declare ce uuid; a uuid; au uuid; sa uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  a := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ath', 'FEMALE');
  perform pg_temp.f0_seat(a);
  au := pg_temp.f0_athlete_uid(a);
  update public.athletes_profile set goal = 'Pérdida de Grasa' where id = a;
  sa := pg_temp.f0_super_admin('${TAG}-admin');
  update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
    recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
    phone_change_token = '', reauthentication_token = '' where id in (ce, au, sa);
  insert into f6ui_ids values ('coach', ce), ('athlete', a), ('athleteUser', au), ('admin', sa), ('coachProfile', pg_temp.f0_coach_pid(ce));
end $setup$;
select 'IDS=' || json_object_agg(k, v)::text from f6ui_ids;`);
  ids = JSON.parse(out.split('\n').find((l) => l.startsWith('IDS=')).slice(4));
  ids.emails = Object.fromEntries(['coach', 'athleteUser', 'admin'].map((key) => [key, one(`select email from auth.users where id = '${ids[key]}'`)]));
}

// Revisión: cuentas Auth completas creadas con la API de administración; el arnés redirigido completa coach, atleta y plaza.
async function prepareReviewAccounts() {
  const { users } = await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, [
    { key: 'coach', type: 'COACH' }, { key: 'ath', type: 'ATHLETE' }, { key: 'admin', type: 'COACH' },
  ], created, password);
  psql(`${harness}
do $setup$
declare ce uuid; a uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  a := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ath', 'FEMALE');
  perform pg_temp.f0_seat(a);
  update public.athletes_profile set goal = 'Pérdida de Grasa' where id = a;
  perform pg_temp.f0_super_admin('${TAG}-admin');
end $setup$;`);
  ids = { coach: users.coach.id, athleteUser: users.ath.id, admin: users.admin.id };
  ids.athlete = one(`select id from public.athletes_profile where user_id = '${ids.athleteUser}'`);
  ids.coachProfile = one(`select id from public.coaches_profile where user_id = '${ids.coach}'`);
  if (!ids.athlete || !ids.coachProfile) throw new Error('no se obtuvieron los perfiles QA');
  ids.emails = { coach: users.coach.email, athleteUser: users.ath.email, admin: users.admin.email };
}

function setLocale(userId, locale) {
  runSql(`insert into public.user_preferences (user_id, preferred_locale) values ('${userId}', '${locale}')
    on conflict (user_id) do update set preferred_locale = excluded.preferred_locale`);
}

// --------------------------------------------------------------------------------------------- navegador
async function session(combo, email, userId, { admin = false } = {}) {
  if (userId) setLocale(userId, combo.locale);
  const context = await browser.newContext({ viewport: combo.viewport, locale: combo.locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'UTC',
    colorScheme: combo.theme === 'light' ? 'light' : 'dark', acceptDownloads: true });
  await context.addInitScript(([loc, theme]) => {
    window.localStorage.setItem('genesis.preferred-locale', loc);
    window.localStorage.setItem('genesis_admin_theme', theme);
  }, [combo.locale, combo.theme]);
  // Revisión: cualquier petición a producción se bloquea y se cuenta (debe quedar en 0).
  if (REVIEW) {
    await context.route('**/*', (route) => {
      if (route.request().url().includes(rv.FORBIDDEN_REF)) { forbidden += 1; return route.abort(); }
      return route.continue();
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  // Errores de consola. En el laboratorio son de ENTORNO (se cuentan aparte) los de Realtime y los 503 de /functions/v1 (allí
  // no se sirve genesis-athlete-boundary, EVALUATE_BADGES). En revisión la frontera sí está servida: solo el WebSocket de
  // Realtime cuenta como entorno. Cualquier otra respuesta HTTP >= 400 o error de consola cuenta como fallo. La apikey se
  // retira del texto guardado.
  const errors = [];
  const environment = [];
  const httpFailures = [];
  const clean = (text) => String(text).replace(/apikey=[^&\s']+/g, 'apikey=<retirada>').slice(0, 200);
  const environmental = REVIEW
    ? (text) => /realtime\/v1\/websocket/i.test(text)
    : (text) => /realtime\/v1\/websocket|athlete boundary request|AthleteBoundaryError|status of 503/i.test(text);
  page.on('console', (m) => { if (m.type() === 'error') (environmental(m.text()) ? environment : errors).push(clean(m.text())); });
  page.on('pageerror', (e) => errors.push(clean(e.message)));
  page.on('response', (r) => {
    if (r.status() < 400) return;
    const url = new URL(r.url());
    if (!REVIEW && url.pathname.startsWith('/functions/v1/') && r.status() === 503) return;
    httpFailures.push(`${r.request().method()} ${url.pathname} ${r.status()}`);
  });
  const signed = [];
  page.on('request', (req) => { if (req.url().includes('/storage/v1/object/sign/')) signed.push(decodeURIComponent(req.url())); });
  if (email) {
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(admin ? /\/super-admin/ : /\/(client|coach)/, { timeout: 60000 });
  }
  return { context, page, errors, environment, httpFailures, signed };
}

const shot = (page, name) => page.screenshot({ path: resolve(OUT, `${name}.png`), fullPage: true }).catch(() => {});

async function athleteFlow(combo, index) {
  const { context, page, errors, environment, httpFailures, signed } = await session(combo, ids.emails.athleteUser, ids.athleteUser);
  const L = combo.locale;
  const id = `A${index + 1}`;
  try {
    // «Mi ruta»
    await page.goto(`${APP}/client/womens-performance`);
    const route = page.locator('[aria-labelledby="womens-route-title"]');
    await route.getByRole('heading', { name: t('Mi ruta', L) }).waitFor();
    await route.getByText(t('Objetivo', L), { exact: true }).waitFor();
    await sleep(800);
    const facts = (await route.innerText()).replace(/\s+/g, ' ');
    check(`${id}.R`, `${combo.id} · «Mi ruta»: objetivo y bloque desde las versiones vigentes; semana del bloque`,
      facts.includes(L === 'en' ? 'Fat loss' : 'Pérdida de grasa') && /\b1 \/ 4\b/.test(facts), facts.slice(0, 160));
    if (index === 0) {
      await route.getByRole('button', { name: t('Seguir el plan', L) }).click();
      await route.getByText(t('Sigues con tu plan aprobado. No se cambió nada.', L)).waitFor();
      const sharesBefore = one(`select count(*) from private.womens_performance_shares where athlete_id = '${ids.athlete}'`);
      check(`${id}.F`, '«Seguir el plan» solo confirma: sin solicitudes ni cambios', sharesBefore === '0');
      await route.getByRole('button', { name: t('Conceder permiso', L) }).click();
      await route.getByText(t('Permiso concedido.', L), { exact: true }).waitFor();
      await route.getByRole('button', { name: t('Pedir adaptación', L) }).click();
      await route.locator('select').first().selectOption('NUTRITION');
      await route.getByRole('button', { name: t('Enviar solicitud', L) }).click();
      await route.getByText(t('Solicitud de adaptación enviada a tu coach.', L)).waitFor();
      const share = one(`select count(*) || ';' || count(client_request_id) || ';' || string_agg(focus, ',') from private.womens_performance_shares where athlete_id = '${ids.athlete}' and revoked_at is null`);
      check(`${id}.P`, 'permiso y «Pedir adaptación»: una solicitud activa con identificador de envío y tema', share === '1;1;NUTRITION', share);
    } else {
      await route.getByRole('button', { name: t('Retirar solicitud', L) }).waitFor();
      check(`${id}.P`, `${combo.id} · la solicitud activa se ve con su tema y se puede retirar`, (await route.innerText()).includes(t('Nutrición', L)));
    }
    if (index === 1 || index === 2) {
      const yes = index === 1;
      await route.locator('select').filter({ has: page.locator(`option[value="YES"]`) }).first().selectOption(yes ? 'YES' : '');
      await route.getByRole('button', { name: t('Guardar declaración', L) }).click();
      await route.getByText(t('Declaración guardada.', L)).waitFor();
      await sleep(1200);
      const note = await route.locator('[role="note"]').count();
      check(`${id}.G`, yes ? 'Embarazo declarado: aviso de revisión profesional' : 'Vuelta a «sin indicar» (null): sin aviso', yes ? note === 1 : note === 0, `avisos ${note}`);
    }
    await shot(page, `${combo.id}-atleta-mi-ruta`);
    assess(`${id}.MR`, `${combo.id} · «Mi ruta»`, await audit(page, ['[aria-labelledby="womens-route-title"]']),
      { expect: [t('Mi ruta', L), t('Seguir el plan', L), t('Permiso de tu coach Élite', L)], forbid: L === 'en' ? ['Mi ruta', 'Seguir el plan', 'Sin informar'] : ['My route'] });

    // Disciplina: estados archivados sin imagen rota y sin pedir URL firmada de lo archivado
    await page.goto(`${APP}/client/disciplina`);
    await page.locator('[data-testid="meal-evidence-state"]').first().waitFor();
    await page.waitForFunction(() => [...document.images].some((i) => i.complete && i.naturalWidth > 0 && /\/storage\/v1\/object\/sign\//.test(i.src)), null, { timeout: 30000 });
    const states = await page.locator('[data-testid="meal-evidence-state"]').evaluateAll((els) => els.map((e) => e.dataset.state).sort());
    const archivedSigned = signed.filter((u) => u.includes(paths.reviewed) || u.includes(paths.expired)).length;
    check(`${id}.D`, `${combo.id} · Disciplina: revisada y vencida en texto; la activa se ve; sin URL firmada de lo archivado`,
      JSON.stringify(states) === '["ARCHIVED_EXPIRED","ARCHIVED_REVIEWED"]' && archivedSigned === 0, `${states.join(',')} · firmadas archivadas ${archivedSigned}`);
    await shot(page, `${combo.id}-atleta-disciplina`);
    assess(`${id}.DI`, `${combo.id} · Disciplina (estados archivados)`, await audit(page, ['[data-testid="meal-evidence-state"]']),
      { expect: [t('Evidencia revisada y archivada', L), t('Foto vencida y archivada', L)], forbid: L === 'en' ? ['Evidencia revisada y archivada', 'Foto vencida y archivada'] : [] });

    // Correo en Preferencias (B2B2C: tres categorías; lo promocional sin marcar hasta que se elige)
    await page.goto(`${APP}/client`);
    await page.getByRole('button', { name: L === 'en' ? /Preferences/i : /Preferencias/i }).first().click();
    const panel = page.locator('[data-testid="email-preferences"]');
    await panel.locator('input[type="checkbox"]').first().waitFor();
    const boxes = await panel.locator('input[type="checkbox"]').evaluateAll((els) => els.map((e) => e.checked));
    if (index === 0) {
      check(`${id}.E0`, 'Correo (atleta): tres categorías; operativos sí; seguimiento y ofertas sin marcar', JSON.stringify(boxes) === '[true,false,false]', JSON.stringify(boxes));
      await panel.locator('input[type="checkbox"]').nth(2).check();
      await panel.getByRole('button', { name: t('Guardar correo', L) }).click();
      await panel.getByText(t('Preferencias de correo guardadas.', L)).waitFor();
      const row = one(`select granted || ';' || source || ';' || locale || ';' || text_version from private.email_preferences where user_id = '${ids.athleteUser}' and category = 'ARTICLES_OFFERS'`);
      check(`${id}.E1`, 'Elección expresa guardada con origen, idioma y versión del texto', row === `true;SETTINGS;${L};email-2026-12-v1`, row);
    } else if (index === 1) {
      await panel.getByRole('button', { name: t('Darme de baja de todo salvo los avisos operativos', L) }).click();
      await panel.getByText(t('Baja registrada: solo quedan los avisos operativos.', L)).waitFor();
      const rows = one(`select string_agg(category || '=' || granted || ':' || source, ',' order by category) from private.email_preferences where user_id = '${ids.athleteUser}'`);
      const events = one(`select count(*) from private.email_preference_events where user_id = '${ids.athleteUser}' and source = 'UNSUBSCRIBE'`);
      check(`${id}.E2`, 'Baja en un paso: retira lo promocional, deja los operativos y queda en el historial',
        rows.includes('ARTICLES_OFFERS=false:UNSUBSCRIBE') && !rows.includes('OPERATIONAL=false') && Number(events) >= 1, `${rows} · eventos ${events}`);
    }
    await shot(page, `${combo.id}-atleta-correo`);
    assess(`${id}.EM`, `${combo.id} · correo en Preferencias`, await audit(page, ['[data-testid="email-preferences"]']),
      { expect: [t('Correo electrónico', L), t('Avisos operativos', L)], forbid: L === 'en' ? ['Avisos operativos', 'Guardar correo'] : [] });
    check(`${id}.X`, `${combo.id} · sin errores de consola ni respuestas HTTP >= 400 (atleta)`, errors.length === 0 && httpFailures.length === 0,
      `${[...errors, ...httpFailures].slice(0, 3).join(' | ')}${environment.length ? ` · entorno del laboratorio: ${environment.length} (Realtime/Edge no servidos)` : ''}`);
  } catch (error) {
    await shot(page, `${combo.id}-atleta-error`);
    check(`${id}.ERR`, `${combo.id} · recorrido de la atleta sin excepción`, false, `${String(error.message).split('\n')[0]} (${new URL(page.url()).pathname})`);
  } finally {
    await context.close();
  }
}

async function coachFlow(combo, index) {
  runSql(`update public.coaches_profile set theme_id = '${combo.theme}' where id = '${ids.coachProfile}'`);
  const { context, page, errors, environment, httpFailures } = await session(combo, ids.emails.coach, ids.coach);
  const L = combo.locale;
  const id = `C${index + 1}`;
  try {
    await page.goto(`${APP}/coach`);
    await page.locator('nav').getByRole('button', { name: /^\s*(Hoy|Today)\s*$/ }).first().click({ timeout: 15000 }).catch(() => {});
    await page.locator('[data-testid="triage-card"]').first().waitFor({ timeout: 60000 });
    const cards = await page.locator('[data-testid="triage-card"]').allInnerTexts();
    check(`${id}.H`, `${combo.id} · «Hoy» muestra la solicitud Women's de la atleta`, cards.some((c) => /Women/i.test(c)), `${cards.length} tarjetas`);
    await sleep(1500);
    check(`${id}.V`, `${combo.id} · evento TRIAGE_VIEW enviado sin bloquear (una fila por coach y día)`,
      one(`select count(*) from private.pilot_metric_events where actor_id = '${ids.coach}' and kind = 'TRIAGE_VIEW'`) === '1');

    await page.goto(`${APP}/coach/client/${ids.athlete}`);
    await page.getByRole('button', { name: t('Seguimiento', L) }).click();
    await page.locator('[data-testid="coach-day-detail"]').waitFor();
    await page.locator('[data-testid="coach-meal-evidence"]').nth(2).waitFor();
    // Los estados llegan en una lectura aparte (UNKNOWN mientras carga): se espera a que ninguno siga en UNKNOWN antes de leerlos.
    // Sin esta espera la comprobación dependía de la latencia del servidor (F7.1: falló igual en la base 981e8e8 con revisión lenta).
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="coach-meal-evidence"]')].every((e) => e.dataset.state !== 'UNKNOWN'),
      null, { timeout: 20000 }).catch(() => {});
    const states = await page.locator('[data-testid="coach-meal-evidence"]').evaluateAll((els) => els.map((e) => e.dataset.state).sort());
    if (index === 0) {
      check(`${id}.M0`, 'Panel del coach: activa sin revisar con «Marcar evidencia revisada»; revisada y vencida archivadas en texto',
        JSON.stringify(states) === '["ACTIVE","ARCHIVED_EXPIRED","ARCHIVED_REVIEWED"]', states.join(','));
      await page.getByRole('button', { name: t('Marcar evidencia revisada', L) }).click();
      await page.getByText(new RegExp(`${t('Revisada', L)} · ${t('se archiva el', L)}`)).waitFor();
      const due = one(`select round(extract(epoch from (least(received_at + interval '72 hours', reviewed_at + interval '24 hours') - now())) / 3600)::text from private.meal_evidence_lifecycle where object_path = '${paths.active}'`);
      check(`${id}.M1`, 'Revisión real del coach Élite: la activa vencerá 24 h después (no se borra ahora)', due === '24' || due === '23', `${due} h`);
    } else {
      await page.getByText(new RegExp(`${t('Revisada', L)} · ${t('se archiva el', L)}`)).waitFor();
      check(`${id}.M`, `${combo.id} · panel del coach: revisada con su fecha de archivo; archivadas en texto`, states.length === 3);
    }
    await shot(page, `${combo.id}-coach-seguimiento`);
    assess(`${id}.CM`, `${combo.id} · evidencia en el panel del coach`, await audit(page, ['[data-testid="coach-meal-evidence"]']),
      { expect: [t('Evidencia revisada y archivada', L), t('Foto vencida y archivada', L)], forbid: L === 'en' ? ['Marcar evidencia revisada', 'Foto vencida y archivada'] : [] });

    await page.getByRole('button', { name: t('Galería', L) }).click();
    const zipBox = page.locator('[data-testid="progress-zip"]');
    await zipBox.waitFor();
    if (index === 0 || index === 3) {
      const [download] = await Promise.all([page.waitForEvent('download'), zipBox.getByRole('button', { name: t('Descargar ZIP verificado', L) }).click()]);
      const file = resolve(OUT, `${combo.id}-progreso.zip`);
      await download.saveAs(file);
      const bytes = new Uint8Array(readFileSync(file));
      const verified = verifyStoreZip(bytes);
      const py = spawnSync('python', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(), len(z.namelist()))', file], { encoding: 'utf8' });
      check(`${id}.Z`, `${combo.id} · ZIP verificado: alta sin comidas + LEEME; se abre con Python zipfile`,
        verified.ok && JSON.stringify(verified.entries.map((e) => e.name)) === '["alta/frente.webp","LEEME-README.txt"]' && py.stdout.trim() === 'None 2',
        `${verified.entries?.map((e) => e.name).join(',')} · python «${py.stdout.trim()}»`);
      await zipBox.getByText(new RegExp(t('ZIP verificado:', L))).waitFor();
    }
    await shot(page, `${combo.id}-coach-galeria`);
    assess(`${id}.ZB`, `${combo.id} · ZIP en la galería`, await audit(page, ['[data-testid="progress-zip"]']),
      { expect: [t('Descargar ZIP verificado', L)], forbid: L === 'en' ? ['Descargar ZIP verificado'] : [] });

    await page.goto(`${APP}/coach/settings`);
    const panel = page.locator('[data-testid="email-preferences"]');
    await panel.locator('input[type="checkbox"]').first().waitFor();
    const boxes = await panel.locator('input[type="checkbox"]').count();
    const text = await panel.innerText();
    check(`${id}.E`, `${combo.id} · correo del coach (B2B): dos categorías, sin seguimiento del coach`, boxes === 2 && !text.includes(t('Seguimiento de tu coach', L)), `${boxes} casillas`);
    await shot(page, `${combo.id}-coach-ajustes`);
    assess(`${id}.CE`, `${combo.id} · correo en Ajustes del coach`, await audit(page, ['[data-testid="email-preferences"]']),
      { expect: [t('Correo electrónico', L)], forbid: L === 'en' ? ['Correo electrónico'] : [] });
    check(`${id}.X`, `${combo.id} · sin errores de consola ni respuestas HTTP >= 400 (coach)`, errors.length === 0 && httpFailures.length === 0,
      `${[...errors, ...httpFailures].slice(0, 3).join(' | ')}${environment.length ? ` · entorno del laboratorio: ${environment.length} (Realtime/Edge no servidos)` : ''}`);
  } catch (error) {
    await shot(page, `${combo.id}-coach-error`);
    check(`${id}.ERR`, `${combo.id} · recorrido del coach sin excepción`, false, `${String(error.message).split('\n')[0]} (${new URL(page.url()).pathname})`);
  } finally {
    await context.close();
  }
}

async function adminFlow(combo, index) {
  const { context, page, errors, environment, httpFailures } = await session(combo, ids.emails.admin, ids.admin, { admin: true });
  const L = combo.locale;
  const id = `S${index + 1}`;
  try {
    // La pestaña usa copy() de SuperAdminDashboard, no el catálogo.
    await page.getByRole('button', { name: L === 'en' ? 'Pilot metrics' : 'Métricas del piloto' }).click();
    const panel = page.locator('[data-testid="pilot-metrics"]');
    await panel.locator('[data-metric="triage_action_rate"]').waitFor();
    await sleep(800);
    const text = await panel.innerText();
    check(`${id}.M`, `${combo.id} · métricas del piloto: grupos, «Sin datos» y tasa de acción rotulada (no precisión)`,
      text.includes(t('Tasa de acción, no de precisión.', L)) && text.includes(t('Sin datos', L)) && text.includes(t('Proyección lineal (no observada)', L)), text.slice(0, 160).replace(/\s+/g, ' '));
    if (index === 0) {
      const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: t('Exportar CSV', L) }).click()]);
      const file = resolve(OUT, 'metricas.csv');
      await download.saveAs(file);
      const csv = readFileSync(file, 'utf8').split('\n');
      check(`${id}.CSV`, 'CSV de agregados: cabecera fija, una fila por métrica, sin identificadores',
        csv[0] === 'metric,group,label,value,unit,n,status,from,to,measured_at' && csv.some((l) => l.startsWith('triage_action_rate,')) && !csv.join('\n').includes(ids.athlete) && !csv.join('\n').includes('@'), `${csv.length - 2} filas`);
    }
    await shot(page, `${combo.id}-admin-metricas`);
    assess(`${id}.SM`, `${combo.id} · métricas del piloto`, await audit(page, ['[data-testid="pilot-metrics"]']),
      { expect: [t('Métricas del piloto', L)], forbid: L === 'en' ? ['Métricas del piloto', 'Sin datos'] : ['Pilot metrics'] });
    check(`${id}.X`, `${combo.id} · sin errores de consola ni respuestas HTTP >= 400 (Super Admin)`, errors.length === 0 && httpFailures.length === 0,
      `${[...errors, ...httpFailures].slice(0, 3).join(' | ')}${environment.length ? ` · entorno del laboratorio: ${environment.length} (Realtime/Edge no servidos)` : ''}`);
  } catch (error) {
    await shot(page, `${combo.id}-admin-error`);
    check(`${id}.ERR`, `${combo.id} · recorrido de Super Admin sin excepción`, false, `${String(error.message).split('\n')[0]} (${new URL(page.url()).pathname})`);
  } finally {
    await context.close();
  }
}

async function registerFlow(combo, index) {
  const { context, page, errors, environment, httpFailures } = await session(combo, null, null);
  const L = combo.locale;
  const id = `R${index + 1}`;
  try {
    for (const [kind, expected] of [['athlete', 2], ['coach', 1]]) {
      await page.goto(`${APP}/register/${kind}`);
      const box = page.locator('[data-testid="signup-email-choices"]');
      await box.waitFor();
      const states = await box.locator('input[type="checkbox"]').evaluateAll((els) => els.map((e) => e.checked));
      check(`${id}.${kind[0].toUpperCase()}`, `${combo.id} · alta ${kind === 'athlete' ? 'atleta (B2B2C)' : 'coach (B2B)'}: ${expected} casilla(s) de correo, todas sin marcar`,
        states.length === expected && states.every((s) => s === false), JSON.stringify(states));
      await shot(page, `${combo.id}-alta-${kind}`);
      assess(`${id}.${kind[0].toUpperCase()}A`, `${combo.id} · casillas de correo en el alta (${kind})`, await audit(page, ['[data-testid="signup-email-choices"]']),
        { expect: [t('Correo (opcional)', L)], forbid: L === 'en' ? ['Correo (opcional)'] : [] });
    }
    check(`${id}.X`, `${combo.id} · sin errores de consola ni respuestas HTTP >= 400 (alta)`, errors.length === 0 && httpFailures.length === 0,
      `${[...errors, ...httpFailures].slice(0, 3).join(' | ')}${environment.length ? ` · entorno del laboratorio: ${environment.length} (Realtime/Edge no servidos)` : ''}`);
  } catch (error) {
    check(`${id}.ERR`, `${combo.id} · alta sin excepción`, false, String(error.message).split('\n')[0]);
  } finally {
    await context.close();
  }
}

// --------------------------------------------------------------------------------------------- limpieza
async function cleanupReview() {
  const userIds = [...new Set([...created, ...(ids ? ['coach', 'athleteUser', 'admin'].map((key) => ids[key]).filter(Boolean) : [])])];
  const failures = await rv.cleanupRun(rv.adminClient(k.serviceKey), {
    userIds, athleteIds: ids?.athlete ? [ids.athlete] : [], paths: Object.values(paths), runStart,
  }).catch((error) => [error.message]);
  const diffs = rv.diffSnapshots(before, rv.snapshot());
  const left = one(`select count(*) from auth.users where email like 'f0-${TAG}%'`);
  report.cleanup = { ok: failures.length === 0 && diffs.length === 0 && left === '0', changedTables: diffs, errors: failures.slice(0, 3) };
  report.forbiddenRequests = forbidden;
  check('CLEAN', 'limpieza: base idéntica a la de antes (todas las tablas, auth y storage por identidad)', report.cleanup.ok,
    `${diffs.length ? diffs.join(', ') : 'sin diferencias'}${failures.length ? ` · ${failures.join(' | ')}` : ''} · cuentas restantes ${left}`);
  check('PROD', 'ninguna petición a producción (bloqueadas y contadas)', forbidden === 0, `${forbidden}`);
}

async function cleanup() {
  if (!before) return;
  if (REVIEW) { await cleanupReview(); return; }
  const objects = Object.values(paths);
  if (objects.length) await service.storage.from('athlete_evidence').remove(objects).catch(() => {});
  const users = ids ? ['coach', 'athleteUser', 'admin'].map((key) => ids[key]).filter(Boolean).map((v) => `'${v}'`).join(', ') : '';
  const list = objects.map((p) => `'${p}'`).join(', ') || "''";
  const r = lab.psqlLocal(`begin;
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'athlete_evidence' and name in (${list});
delete from private.meal_evidence_lifecycle where object_path in (${list});
${runStart ? `delete from private.meal_evidence_purge_runs where started_at >= '${runStart}'::timestamptz;` : ''}
${users ? `alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
delete from public.chat_messages where sender_id in (${users}) or recipient_id in (${users});
alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
delete from public.athlete_photos where athlete_id in (select id from public.athletes_profile where user_id in (${users}));
delete from public.daily_logs where user_id in (${users});
delete from public.user_preferences where user_id in (${users});
delete from public.athletes_profile where user_id in (${users});
delete from public.coaches_profile where user_id in (${users});
delete from public.users_master where id in (${users});
delete from auth.users where id in (${users});` : ''}
commit;`, { single: false, tuples: true });
  const after = JSON.parse(one(SNAPSHOT_SQL));
  const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
  report.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs, stderr: r.status === 0 ? '' : r.stderr.slice(0, 300) };
  check('CLEAN', 'limpieza: base idéntica a la de antes (todas las tablas, auth y storage por identidad)', report.cleanup.ok, diffs.length ? diffs.join(', ') : 'sin diferencias');
}

// --------------------------------------------------------------------------------------------- ejecución
let exit = 1;
try {
  console.log(`F6 · E2E de interfaz en ${report.lab} (${TAG})`);
  await prepare();
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f6-ui-review' : 'f6-ui');
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error('compilación fallida');
  report.commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  for (const [i, combo] of COMBOS.entries()) await athleteFlow(combo, i);
  for (const [i, combo] of COMBOS.entries()) await coachFlow(combo, i);
  for (const [i, combo] of [COMBOS[0], COMBOS[3]].entries()) await adminFlow({ ...combo, theme: i === 0 ? 'dark' : 'light' }, i);
  for (const [i, combo] of COMBOS.entries()) await registerFlow(combo, i);
  exit = 0;
} catch (error) {
  check('X', 'ejecución del E2E', false, String(error?.message ?? error).split('\n')[0]);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  await cleanup().catch((error) => check('CLEAN', 'limpieza', false, error.message));
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  writeFileSync(resolve(OUT, 'f6-ui.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F6 · E2E de interfaz: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${resolve(OUT, 'f6-ui.json')}`);
  process.exit(report.pass ? 0 : 1);
}

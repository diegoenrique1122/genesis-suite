// F8 de diciembre · Correos y campañas en el navegador (SIEMPRE simulación). Nunca producción.
//   GENESIS_LAB=genesis-f8 node tools/review/f8-email-browser.mjs
//     → laboratorio Docker genesis-f8 con F8 aplicada (scripts/lab/f8-migration-cycle.mjs) y las funciones servidas
//       (scripts/lab/f8-email-e2e.mjs --prepare + supabase functions serve): la página de baja habla con la función real.
//     → también sobre la copia restaurada de producción (GENESIS_LAB=genesis-restore) con el lote F8 aplicado y las funciones servidas.
//   GENESIS_LAB=genesis-f8 node tools/review/with-review-keys.mjs tools/review/f8-email-browser.mjs --target review
//     → revisión (genesis-f5-review), SOLO con el lote de F8 ya instalado y aprobado por Diego: si falta, se detiene antes de
//       crear nada. Cuentas QA por la API de Auth (f0-f8b<corrida>-<papel>@example.test) y limpieza propia.
// Requisito en ambos destinos: procesamiento de correo APAGADO y sin trabajo pendiente ajeno (el arnés escanea y reclama él
// mismo, como un procesador, solo lo suyo). Nadie envía nada: lo «enviado» queda como simulado (SANDBOX_LOGGED).
// Compila esta copia contra el destino y recorre tema (oscuro/claro) × idioma (ES/EN) × pantalla (1280 px / 390 px), con
// movimiento reducido. Cuentas sintéticas: Coach Élite (con sus atletas), Coach Evolución (sin campañas), Super Admin.
// Por combinación:
//   - Coach Élite: «Mi Tribu», «Hoy», el tablero, la analítica, las insignias y la ficha SIN ninguna llamada de correo ni
//     descarga de sus fragmentos; «Campañas» con una sola lectura (OVERVIEW), simulación visible, procesamiento apagado,
//     automatizaciones apagadas y la campaña simulada de la preparación con sus resultados y motivos de omisión. Regla con el
//     teclado (activar y apagar, el foco se queda); borrador nuevo (foco inicial, enlace http rechazado en vivo, vista previa
//     aislada: sandbox, CSP, sin scripts, idioma, ancho y formato); revisión con la audiencia AGREGADA igual a la del servidor
//     (motivos: sin permiso del coach aunque haya opt-in de Genesis, supresión), confirmación con el teclado y programación;
//     pausar, reanudar, ver (Escape devuelve el foco), cancelar con confirmación, duplicar (borrador) y eliminar la copia.
//   - Atleta: el portal sin llamadas de correo; Ajustes con los permisos de SU coach (seguimiento exige la categoría de F6;
//     ofertas se concede y se retira, y persiste al recargar).
//   - Página pública /correo/baja#t=…: describe sin cambiar nada (la base lo confirma), el fragmento desaparece, aplica la baja
//     (consentimiento retirado, token usado), es idempotente («ya»), sin token («falta») y token inválido; sin redirecciones,
//     sin el token en ninguna URL y con un único enlace de salida («/»).
//   - Super Admin: el resumen sin llamadas; «Campañas» de plataforma (vacía al principio), pausa global y límites (valor no
//     válido rechazado en vivo, guardar y restaurar), borrador de plataforma con su audiencia de coaches y eliminación.
// Una vez: Coach Evolución → ?view=campaigns vuelve a «Mi Tribu» sin llamadas y la paleta no ofrece «Campañas»; Coach Élite →
// Ctrl+K «campañas» abre la vista.
// Accesibilidad en cada superficie (vista, editor, revisión, detalle, cancelar, Ajustes del atleta, página de baja, vista de
// plataforma): nombres accesibles, contraste del texto ≥ 4,5:1, iconos ≥ 3:1, campos ≥ 3:1, foco visible con Tab, objetivos
// ≥ 44 px, sin desbordamiento, sin textos del otro idioma, sin movimiento con «reducir» y tema correcto.
// Salida: .lab/f8/browser[-review]/<corrida>/ (capturas e informe; fuera de Git). Nunca imprime correos, tokens ni claves.
// Limpieza: base idéntica a la instantánea (todas las tablas, auth y storage) y ajustes y cuotas restaurados.
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';
import { emailStudioText, reasonLabel } from '../../src/utils/emailStudio.js';
import { axNames, disclosureGroups, focusStop, measureSurface, tabWalk, unnamedControls } from './a11y-audit.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const REVIEW = arg('--target') === 'review';
if (arg('--target') && !REVIEW) throw new Error('--target solo admite «review»');
const COPY = lab.F0_LAB.id === 'genesis-restore' && !REVIEW;
if (lab.F0_LAB.id !== 'genesis-f8' && !COPY) throw new Error('usa GENESIS_LAB=genesis-f8 (o genesis-restore, la copia de publicación)');
const rv = REVIEW ? await import('./f6-review-common.mjs') : null;
const rk = REVIEW ? rv.reviewKeys() : null;
const k = REVIEW ? { apiUrl: rv.API, anonKey: rk.publicKey, serviceKey: rk.adminKey } : lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const PRODUCTION_REF = 'kfcprkjhlcimdfcxputm';
const FORBIDDEN = REVIEW ? [PRODUCTION_REF] : [PRODUCTION_REF, 'tmavvpogmyhecocmhrtz'];
const RUN = randomBytes(3).toString('hex');
const TAG = `f8b${RUN}`;
const OUT = resolve(REPO, REVIEW ? '.lab/f8/browser-review' : COPY ? '.lab/f8/browser-copy' : '.lab/f8/browser', RUN);
mkdirSync(OUT, { recursive: true });
const PORT = REVIEW ? 5334 : 5331;
const APP = `http://127.0.0.1:${PORT}`;
const THEMES = { dark: '#0a0a0a', light: '#f5f5f5' };
const LOCALES = ['es', 'en'];
const ONLY = process.env.F8_BROWSER_ONLY ? process.env.F8_BROWSER_ONLY.split(',') : null;
const COMBOS = Object.keys(THEMES).flatMap((theme) => LOCALES.map((locale) => [theme, locale])).filter(([theme, locale]) => !ONLY || ONLY.includes(`${theme}-${locale}`));
const VIEWPORTS = [{ id: 'desktop', size: { width: 1280, height: 900 } }, { id: 'mobile', size: { width: 390, height: 844 } }];
const STUDIO_RPC = 'genesis_email_studio';
const CONSENTS_RPC = 'genesis_email_consents';
const UNSUB_FN = 'genesis-email-unsubscribe';
const CHUNKS = /\/assets\/(EmailCampaignsPanel|emailStudio|EmailUnsubscribe)-[\w-]+\.js$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
// Una fila: en el laboratorio las columnas llegan separadas por «|» y se vuelven a unir (en revisión, usa una sola columna).
const one = REVIEW ? (sql) => rv.one(sql) : (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.join('|') ?? '';
const psql = (sql) => {
  if (REVIEW) return rv.exec(`begin;\n${sql}\ncommit;`);
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
const HARNESS = REVIEW ? rv.reviewHarness : readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
const SUITE = readFileSync(resolve(REPO, 'supabase/tests/f8/10_email_engine.sql'), 'utf8').replace(/\r\n/g, '\n');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $f8$'));
// Bloque CONFIRMADO con el arnés y los ayudantes de la suite de F8; devuelve los pares k=v que el bloque deja en f8b_out
// (en memoria: nunca se imprimen).
function committedKV(block) {
  const body = `${HARNESS}\n${HELPERS}\ncreate temp table f8b_out (k text primary key, v text not null);\ndo $f8b$\n${block}\n$f8b$;`;
  if (REVIEW) {
    // La tabla temporal sobrevive al commit dentro de la misma conexión del CLI: la última sentencia devuelve sus filas.
    return Object.fromEntries(rv.rows(`begin;\n${body}\ncommit;\nselect k as c1, v as c2 from f8b_out order by k;`));
  }
  const r = lab.psqlLocal(`begin;\n${body}\nselect 'KV|' || k || '=' || v from f8b_out order by k;\ncommit;`, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return Object.fromEntries(r.stdout.split('\n').filter((l) => l.startsWith('KV|')).map((l) => {
    const s = l.slice(3).trim();
    return [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)];
  }));
}
// ce: Coach Élite · cv: Coach Evolución · ad: Super Admin · ae: atleta de Ajustes (opt-in de Genesis, sin permiso del coach) ·
// av: atleta sin permisos · as: con permiso de ofertas pero dirección suprimida · u1–u4: con permiso de ofertas (reciben la
// campaña simulada y su token de baja; uno por combinación) · be: atleta del Coach Evolución.
const KEYS = ['ce', 'cv', 'ad', 'ae', 'av', 'as', 'u1', 'u2', 'u3', 'u4', 'be'];
const COACH_KEYS = ['ce', 'cv', 'ad'];
const TOKEN_KEYS = ['u1', 'u2', 'u3', 'u4'];
const HISTORY = 'QA historial';
const WAITING = 'QA en espera';
const created = [];
const password = `${randomBytes(18).toString('base64url')}A9!`;
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 900) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(16)} ${description}${detail ? ` · ${String(detail).slice(0, 260)}` : ''}`);
};

// ------------------------------------------------------------------------------------------------ datos
const CONTENT = {
  es: { subject: 'Nuevo bloque de verano', preheader: 'Plazas para julio', body: 'Hola,\nabrimos el bloque de verano. Responde a este correo si te interesa.', cta_label: 'Ver el bloque', cta_url: 'https://qa.genesis.example/bloque' },
  en: { subject: 'New summer block', preheader: 'Spots for July', body: 'Hi,\nthe summer block is open. Reply to this email if you are interested.', cta_label: 'See the block', cta_url: 'https://qa.genesis.example/block' },
};
function setupSql() {
  return `${HARNESS}
${HELPERS}
do $setup$
declare ce uuid; cv uuid; ad uuid; ae uuid; av uuid; asu uuid; u1 uuid; u2 uuid; u3 uuid; u4 uuid; be uuid; x uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  cv := pg_temp.f0_coach('EVOLUCION', '${TAG}-cv');
  ad := pg_temp.f0_super_admin('${TAG}-ad');
  update public.coaches_profile set full_name = 'Coach Correo QA', theme_id = 'dark', instagram_handle = '@qa.correo' where user_id = ce;
  update public.coaches_profile set full_name = 'Coach Evolución QA' where user_id = cv;
  update public.coaches_profile set full_name = 'Admin Correo QA' where user_id = ad;
  ae := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-ae');
  av := pg_temp.f0_athlete(ce, 'EVOLUCION', '${TAG}-av');
  asu := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-as');
  u1 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-u1');
  u2 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-u2');
  u3 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-u3');
  u4 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-u4');
  be := pg_temp.f0_athlete(cv, 'ELITE', '${TAG}-be');
  update public.athletes_profile set full_name = 'Atleta Ajustes QA' where id = ae;
  update public.athletes_profile set full_name = 'Atleta sin permiso QA' where id = av;
  update public.athletes_profile set full_name = 'Atleta suprimida QA' where id = asu;
  update public.athletes_profile set full_name = 'Atleta Baja QA' where id in (u1, u2, u3, u4);
  update public.athletes_profile set full_name = 'Atleta Evolución QA' where id = be;
  foreach x in array array[ae, av, asu, u1, u2, u3, u4, be] loop perform pg_temp.f0_seat(x); end loop;
  -- Opt-in de GENESIS (F6) del atleta de Ajustes: no autoriza campañas de su coach (motivo NO_CONSENT en la audiencia).
  perform pg_temp.f8_f6(pg_temp.f0_athlete_uid(ae), 'ARTICLES_OFFERS', true);
  -- Permiso de ofertas de SU coach (Ajustes, RPC real) para la suprimida y los cuatro de la baja.
  foreach x in array array[asu, u1, u2, u3, u4] loop perform pg_temp.f8_scope(pg_temp.f0_athlete_uid(x), 'COACH_OFFERS'); end loop;
  insert into private.email_suppressions (email_hash, reason, source)
  select private.genesis_email_hash(u.email), 'HARD_BOUNCE', 'PROVIDER_WEBHOOK' from auth.users u where u.id = pg_temp.f0_athlete_uid(asu);
  -- El Coach Élite acepta «Artículos y ofertas» de Genesis (audiencia de plataforma); el Coach Evolución no.
  perform pg_temp.f8_f6(ce, 'ARTICLES_OFFERS', true);
end $setup$;`;
}
// Campaña ya simulada: el coach la programa (RPC real), se materializa, se reclama como un procesador y se liquida como
// SANDBOX_LOGGED. Devuelve los tokens de baja de u1–u4 (solo en memoria). El escaneo y el reclamo exigen el procesamiento
// encendido: se enciende y se vuelve a apagar DENTRO de esta misma transacción, así que ninguna otra sesión (ni el cron) lo ve
// encendido nunca.
// Segunda campaña, «en espera»: el coach ya gastó hoy 4 envíos y, con su cuota diaria a 4 (solo dentro de esta transacción),
// el reclamo deja sus 4 envíos en cola con el motivo QUOTA_OWNER_DAILY hasta el día siguiente (la vista explica por qué esperan).
// Cada baja posterior (u1–u4, una por combinación) los convierte en omitidos con CONSENT_REVOKED: la revocación bloquea lo pendiente.
function historySql(ceUser) {
  const content = JSON.stringify(CONTENT).replace(/'/g, "''");
  const save = (name) => `pg_temp.f8j(pg_temp.f8s(${lit(ceUser)}::uuid, 'CAMPAIGN_SAVE', jsonb_build_object('name', ${lit(name)}, 'content', '${content}'::jsonb,
    'audience', jsonb_build_object('segment', 'ALL_ATHLETES'))))`;
  const schedule = (idVar) => `pg_temp.f8j(pg_temp.f8s(${lit(ceUser)}::uuid, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', ${idVar}, 'expected_version', (j ->> 'draftVersion')::integer, 'confirm', true)))`;
  return `
declare j jsonb; cid uuid; wid uuid; lease uuid := gen_random_uuid(); it jsonb; n integer := 0; v_prev boolean; v_quota integer;
begin
  select processing_enabled into v_prev from private.email_settings where id;
  update private.email_settings set processing_enabled = true where id;
  j := ${save(HISTORY)};
  cid := (j ->> 'id')::uuid;
  j := ${schedule('cid')};
  if j ->> 'status' is distinct from 'SCHEDULED' then raise exception 'F8B_SCHEDULE_FAILED'; end if;
  perform private.genesis_email_scan(clock_timestamp());
  j := pg_temp.f8_claim(lease, 10);
  for it in select * from jsonb_array_elements(coalesce(j -> 'items', '[]'::jsonb)) loop
    insert into f8b_out select 'token:' || u.id::text, it -> 'unsubscribe' ->> 'token' from auth.users u where lower(u.email) = lower(it ->> 'to');
    perform pg_temp.f8_settle(lease, (it ->> 'send_id')::uuid, 'SANDBOX_LOGGED');
    n := n + 1;
  end loop;
  perform private.genesis_email_scan(clock_timestamp());
  j := ${save(WAITING)};
  wid := (j ->> 'id')::uuid;
  j := ${schedule('wid')};
  if j ->> 'status' is distinct from 'SCHEDULED' then raise exception 'F8B_SCHEDULE_FAILED'; end if;
  perform private.genesis_email_scan(clock_timestamp());
  select owner_daily_quota into v_quota from private.email_settings where id;
  update private.email_settings set owner_daily_quota = 4 where id;
  j := pg_temp.f8_claim(gen_random_uuid(), 10);
  if jsonb_array_length(coalesce(j -> 'items', '[]'::jsonb)) <> 0 then raise exception 'F8B_WAITING_CLAIMED'; end if;
  update private.email_settings set owner_daily_quota = v_quota, processing_enabled = v_prev where id;
  insert into f8b_out values ('claimed', n::text), ('campaign', cid::text),
    ('status', (select status from private.email_campaigns where id = cid)),
    ('waitingDeferred', coalesce(j ->> 'deferred', '0')), ('waitingStatus', (select status from private.email_campaigns where id = wid)),
    ('waitingQueued', (select count(*) from private.email_outbox where campaign_id = wid and status = 'queued' and reason = 'QUOTA_OWNER_DAILY')::text);
end`;
}
function ids() {
  const json = one(`select json_object_agg(x.k, json_build_object('user', u.id, 'email', u.email, 'athlete', ap.id, 'coach', cp.id))::text
    from (values ${KEYS.map((key) => `('${key}')`).join(', ')}) x(k)
    join auth.users u on u.email ${REVIEW ? `= 'f0-${TAG}-' || x.k || '@example.test'` : `like 'f0-${TAG}-' || x.k || '-________@example.test'`}
    left join public.athletes_profile ap on ap.user_id = u.id
    left join public.coaches_profile cp on cp.user_id = u.id`);
  const parsed = JSON.parse(json);
  for (const key of KEYS) if (!parsed?.[key]?.user) throw new Error(`no se encontró la cuenta QA ${key}`);
  return parsed;
}
function buildBundle(outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida: ${String(b.stderr).slice(-400)}`);
  return env;
}
const consentOf = (user) => one(`select coalesce((select granted::text || '/' || source from private.email_coach_consents
  where athlete_user_id = ${lit(user)}::uuid and purpose = 'COACH_OFFERS'), 'none')`);

// ------------------------------------------------------------------------------------------------ navegador
let browser = null;
let forbidden = 0;
const forbiddenPaths = new Set();
// Solo en la copia de producción: los datos restaurados guardan la marca de agua de la plataforma y el logo de un coach con su
// dirección absoluta. Se abortan igual; se cuentan aparte únicamente si son una imagen con exactamente esa dirección.
let dataImages = 0;
const storedImages = new Set(COPY ? JSON.parse(one(`select coalesce(json_agg(split_part(u, '?', 1)), '[]'::json)::text from (select watermark_url as u
  from public.super_admin_settings union select brand_logo_url from public.coaches_profile) x where u like '%${PRODUCTION_REF}%'`)) : []);
const external = new Set();
const f8Log = [];
const tokens = {};
async function open(locale, { admin = null, viewport = VIEWPORTS[0].size } = {}) {
  const ctx = await browser.newContext({ viewport, locale: locale === 'en' ? 'en-US' : 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  // También corre en el iframe aislado de la vista previa (sin acceso a localStorage): ahí no hace nada.
  await ctx.addInitScript(([value, theme]) => {
    try {
      window.localStorage.setItem('genesis.preferred-locale', value);
      if (theme) window.localStorage.setItem('genesis_admin_theme', theme);
    } catch { /* documento aislado */ }
  }, [locale, admin]);
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (FORBIDDEN.some((ref) => url.includes(ref))) {
      const request = route.request();
      if (request.method() === 'GET' && request.resourceType() === 'image' && storedImages.has(url.split('?')[0])) dataImages += 1;
      else {
        forbidden += 1;
        forbiddenPaths.add(`${request.method()} ${request.resourceType()} ${new URL(url).pathname.replace(/[0-9a-f-]{36}/g, '<uuid>').slice(0, 80)}`);
      }
      return route.abort();
    }
    if (/^https?:/.test(url)) {
      const host = new URL(url).host;
      if (host !== `127.0.0.1:${PORT}` && host !== API_HOST) { external.add(host); return route.abort(); }
    }
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const seen = { f8: [], chunks: [], urls: [], statuses: [], audience: [], errors: [] };
  page.on('pageerror', (error) => seen.errors.push(String(error?.message ?? error).slice(0, 200)));
  page.on('request', (request) => {
    const url = new URL(request.url());
    seen.urls.push({ url: request.url(), nav: request.isNavigationRequest(), method: request.method(), post: request.postData() ?? '' });
    if (CHUNKS.test(url.pathname)) seen.chunks.push(url.pathname.split('/').pop().replace(/-[\w-]+\.js$/, ''));
    let body = null;
    if (request.method() === 'POST') { try { body = request.postDataJSON(); } catch { body = null; } }
    let entry = null;
    if (url.pathname === `/rest/v1/rpc/${STUDIO_RPC}`) entry = `studio:${body?.p_action ?? '?'}`;
    else if (url.pathname === `/rest/v1/rpc/${CONSENTS_RPC}`) entry = `consents:${body?.p_action ?? '?'}`;
    else if (url.pathname.startsWith('/functions/v1/genesis-email-')) entry = request.method() === 'OPTIONS' ? null : `fn:${body?.action ?? request.method()}`;
    if (entry) { seen.f8.push(entry); f8Log.push(entry); }
  });
  page.on('response', async (response) => {
    seen.statuses.push(response.status());
    const url = new URL(response.url());
    if (url.pathname !== `/rest/v1/rpc/${STUDIO_RPC}`) return;
    let body = null;
    try { body = response.request().postDataJSON(); } catch { body = null; }
    if (body?.p_action !== 'CAMPAIGN_AUDIENCE') return;
    try { seen.audience.push(await response.json()); } catch { /* sin cuerpo */ }
  });
  return { ctx, page, seen };
}
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
async function login(page, email, landing) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await page.goto(`${APP}/`);
    await page.locator('input[type="email"]').first().waitFor();
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').first().click();
    try { await page.waitForURL(landing, { timeout: REVIEW ? 60000 : 25000 }); await dismissInvite(page); return; } catch { /* reintento */ }
    await sleep(1500);
  }
  throw new Error('no se pudo iniciar sesión con una cuenta QA');
}
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await sleep(500); };
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const focusInfo = (page) => page.evaluate(() => {
  const el = document.activeElement;
  return {
    tag: el?.tagName ?? '',
    testid: el?.getAttribute('data-testid') ?? el?.closest('[data-testid]')?.getAttribute('data-testid') ?? '',
    dialog: el?.closest('dialog[open]')?.getAttribute('data-testid') ?? '',
    inView: Boolean(el?.closest('[data-testid="email-campaigns"]')),
  };
});
const dialogOpen = (page, testid) => page.locator(`[data-testid="${testid}"]`).evaluate((d) => d.open).catch(() => false);
const waitClosed = (page, testid) => page.waitForFunction((id) => !document.querySelector(`[data-testid="${id}"]`)?.open, testid);
const visibleNav = (page) => page.locator('nav.genesis-cc-nav:visible');
// Espera (máx. 10 s) a que la base confirme un cambio; devuelve el último valor leído.
async function until(done, read) {
  for (let i = 0; i < 40; i += 1) { if (done()) break; await sleep(250); }
  return read();
}

// ------------------------------------------------------------------------------------------------ superficies
const PROFILE = Object.freeze({
  choiceInputs: '.genesis-em__no-choice-input',
  textFields: '.genesis-cb__field input:not([type="radio"]):not([type="checkbox"]), .genesis-cb__field textarea, .genesis-cb__field select',
  targets: 'button, a[href], summary, select, textarea, input:not([type="radio"]):not([type="checkbox"]), .genesis-em__radio, .genesis-em__check, label:has(> input[type="checkbox"])',
  clipped: '.genesis-cb__card, .genesis-em__rule, .genesis-em__reasons li, .genesis-em__status-row li, .genesis-em__chips li, .genesis-em__status, .genesis-cb__summary dd, .genesis-em__totals dd',
  motion: '.genesis-em__switch-track, .genesis-em__switch-thumb, .genesis-cb__chevron, .genesis-ca__button, .genesis-ca__link',
  graphics: '.genesis-ca__icon-button svg',
  userContent: '.genesis-em__campaign h4, .genesis-cb__summary dd, .genesis-em__preview-meta dd, .genesis-em__preview-text, input, textarea, select, option, .sr-only, #email-view-title, #email-review-title',
});
const SELECTORS = {
  view: '[data-testid="email-campaigns"][data-scope="COACH"]',
  editor: '[data-testid="email-campaign-editor"]',
  review: '[data-testid="email-review-dialog"]',
  viewer: '[data-testid="email-view-dialog"]',
  cancel: '[data-testid="email-cancel-dialog"]',
  consents: '[data-testid="email-preferences"]',
  unsub: '[data-testid="email-unsubscribe"]',
  platform: '[data-testid="email-campaigns"][data-scope="PLATFORM"]',
};
const results = {};
// La página de baja ES toda la página: no hay nada delante de su primer control, así que el Mayús+Tab de tabWalk sacaría el foco
// del documento (y la vuelta depende del navegador). Se recorre como la primera visita con teclado: un clic en el fondo devuelve
// el foco al documento, se suelta cualquier foco y cada Tab avanza desde el principio hasta salir de la página.
async function pageTabWalk(page, selector, themeBg, max = 40) {
  await page.mouse.click(2, 2);
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  await page.keyboard.press('Tab');
  const stops = [];
  let exit = '';
  for (let i = 0; i < max; i += 1) {
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const stop = await page.evaluate(focusStop, { selector, themeBg, profile: PROFILE });
    if (!stop.inside) { exit = stop.tag; break; }
    stops.push(stop);
    await page.keyboard.press('Tab');
  }
  return { stops, exit, trapped: stops.length >= max };
}
// Al final de la página (desplazamiento máximo de la ventana y de los contenedores con scroll que la contienen) ningún elemento
// AJENO a la superficie, por ejemplo el dock fijo de mensajería del Super Admin, tapa un control de la mitad inferior: se miran
// el centro y cuatro puntos interiores de cada control. Esos controles ya no pueden subir más; los de arriba pueden destaparse
// desplazando. Lo que tapa un elemento de la propia superficie (pie fijo de un diálogo con su propio scroll) no cuenta aquí.
// Restaura el desplazamiento. (Las capturas de un elemento más alto que la ventana dibujan los elementos fijos al pie de la
// ventana ampliada: esa superposición de la imagen no existe en pantalla; esta medida sí, y capture() la evita en la imagen.)
async function occlusion(page, selector) {
  return page.evaluate(async (sel) => {
    const root = document.querySelector(sel);
    if (!root) return null;
    const scrollers = [];
    for (let el = root.parentElement; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) scrollers.push(el);
    }
    const all = [...scrollers, document.scrollingElement];
    const saved = all.map((el) => el.scrollTop);
    for (const el of all) el.scrollTop = el.scrollHeight;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const covered = [];
    let checked = 0;
    for (const el of root.querySelectorAll('button, a[href], summary, select, textarea, input')) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.top < vh / 2 || r.bottom > vh || r.left < 0 || r.right > vw) continue;
      if (getComputedStyle(el).visibility === 'hidden') continue;
      checked += 1;
      const points = [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]];
      const hit = points.map(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))
        .find((h) => h && h !== el && !el.contains(h) && !h.contains(el) && !root.contains(h));
      if (hit) {
        covered.push(`${el.tagName.toLowerCase()} «${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}» bajo ${String(hit.className || hit.tagName).slice(0, 40)}`);
      }
    }
    all.forEach((el, i) => { el.scrollTop = saved[i]; });
    return { checked, covered };
  }, selector);
}
async function inspect(page, surface, combo, viewport) {
  const selector = SELECTORS[surface];
  const themeBg = THEMES[surface === 'unsub' ? 'dark' : combo.theme];
  const key = `${combo.theme}-${combo.locale}-${viewport}`;
  await frames(page);
  const data = await page.evaluate(measureSurface, { selector, themeBg, profile: PROFILE });
  if (!data) throw new Error(`no se encontró ${surface} (${key})`);
  data.occlusion = await occlusion(page, selector);
  data.names = await axNames(page, selector);
  data.focus = surface === 'unsub' ? await pageTabWalk(page, selector, themeBg) : await tabWalk(page, selector, themeBg, PROFILE);
  await capture(page, selector, resolve(OUT, `${surface}-${key}.png`));
  (results[surface] ||= {})[key] = data;
}
// Captura de la superficie. Si es más alta que la ventana, Chromium la pinta sobre un lienzo ampliado y recoloca lo fijo
// (dock de mensajería, firma de plataforma) al pie de ese lienzo, encima de controles que en pantalla no tapa. Solo en ese
// caso, y solo durante la captura, se ocultan los elementos fijos o pegajosos AJENOS a la superficie; la superposición real
// la mide occlusion() (X.*) y lo que la superficie tiene dentro no se toca.
async function capture(page, selector, path) {
  const hidden = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root || root.getBoundingClientRect().height <= window.innerHeight) return 0;
    let marked = 0;
    for (const el of document.body.querySelectorAll('*')) {
      if (root.contains(el) || el.contains(root)) continue;
      if (/^(fixed|sticky)$/.test(getComputedStyle(el).position)) { el.setAttribute('data-f8-capture-hide', ''); marked += 1; }
    }
    return marked;
  }, selector);
  const options = { path, animations: 'disabled' };
  if (hidden) options.style = '[data-f8-capture-hide] { visibility: hidden !important; }';
  await page.locator(selector).screenshot(options);
  if (hidden) await page.evaluate(() => document.querySelectorAll('[data-f8-capture-hide]').forEach((el) => el.removeAttribute('data-f8-capture-hide')));
}
async function both(page, surface, combo) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport.size);
    await inspect(page, surface, combo, viewport.id);
  }
  await page.setViewportSize(VIEWPORTS[0].size);
}
const campaignCard = (page, name) => page.locator('[data-testid="email-campaign"]').filter({ has: page.locator('h4', { hasText: name }) });
async function waitStatus(page, name, status) {
  await page.waitForFunction(([n, s]) => [...document.querySelectorAll('[data-testid="email-campaign"]')]
    .some((c) => c.querySelector('h4')?.textContent === n && c.dataset.status === s), [name, status]);
}
const audienceUi = (page, selector) => page.locator(selector).evaluate((root) => ({
  total: Number(root.querySelector('[data-testid="email-audience-total"]')?.textContent),
  eligible: Number(root.querySelector('[data-testid="email-audience-eligible"]')?.textContent),
  excluded: Number(root.querySelector('[data-testid="email-audience-excluded"]')?.textContent),
  reasons: Object.fromEntries([...root.querySelectorAll('[data-testid="email-audience-reasons"] li')].map((li) => [li.dataset.reason, Number(li.querySelector('strong')?.textContent)])),
}));
const sameAudience = (ui, server) => Boolean(server) && ui.total === server.total && ui.eligible === server.eligible
  && ui.excluded === server.total - server.eligible && JSON.stringify(Object.entries(ui.reasons).sort()) === JSON.stringify(Object.entries(server.excluded ?? {}).sort());

async function fillContent(dialog, locale, content, { insecureFirst = false } = {}) {
  await dialog.locator(`[data-testid="email-campaign-locale"] button[data-value="${locale}"]`).click();
  for (const field of ['subject', 'preheader', 'body', 'cta_label']) await dialog.getByTestId(`email-campaign-${field}`).fill(content[field]);
  let insecure = null;
  if (insecureFirst) {
    await dialog.getByTestId('email-campaign-cta_url').fill(content.cta_url.replace('https://', 'http://'));
    insecure = (await dialog.getByTestId('email-campaign-content-error').textContent()).trim();
  }
  await dialog.getByTestId('email-campaign-cta_url').fill(content.cta_url);
  const after = (await dialog.getByTestId('email-campaign-content-error').textContent()).trim();
  return { insecure, after };
}

async function coachRun(page, seen, combo, U, flow) {
  // Cero llamadas de correo: «Mi Tribu», «Hoy», tablero, analítica, insignias y ficha.
  for (const [name, path, marker] of [
    ['roster', '/coach', 'nav.genesis-cc-nav:visible [data-view="ROSTER"][aria-current="page"]'],
    ['today', '/coach?view=today', '[data-testid="coach-triage"]'],
    ['board', '/coach?view=today&layout=board', '[data-testid="flow-board"]'],
    ['analytics', '/coach?view=analytics', '[data-testid="ca-readout"], [data-testid="ca-funnel"], [data-testid="ca-funnel-empty"]'],
    ['badges', '/coach?view=badges', '[data-testid="badges-manager"][data-state="ready"]'],
    ['profile', `/coach/client/${U.ae.athlete}`, '[data-testid="profile-award-badge"]'],
  ]) {
    const n = seen.f8.length;
    const c = seen.chunks.length;
    await page.goto(`${APP}${path}`);
    await dismissInvite(page);
    await page.locator(marker).first().waitFor();
    await settle(page);
    flow.zero[name] = { f8: seen.f8.slice(n), chunks: seen.chunks.slice(c) };
  }

  // «Campañas»: una lectura al abrirse y su fragmento.
  let n = seen.f8.length;
  const c = seen.chunks.length;
  await page.goto(`${APP}/coach?view=campaigns`);
  await dismissInvite(page);
  await page.locator(`${SELECTORS.view}[data-state="ready"]`).waitFor();
  await settle(page);
  flow.open = { f8: seen.f8.slice(n), chunks: seen.chunks.slice(c) };
  flow.view = await page.locator(SELECTORS.view).evaluate((root, [history, waiting]) => {
    const cardOf = (name) => [...root.querySelectorAll('[data-testid="email-campaign"]')].find((el) => el.querySelector('h4')?.textContent === name);
    const map = (list, attr) => Object.fromEntries([...list].map((li) => [li.dataset[attr], Number(li.querySelector('strong')?.textContent)]));
    const summary = (card) => (card ? { status: card.dataset.status, stats: map(card.querySelectorAll('[data-testid="email-campaign-stats"] li'), 'stat'),
      reasons: map(card.querySelectorAll('[data-testid="email-campaign-reasons"] li'), 'reason'),
      deferred: map(card.querySelectorAll('[data-testid="email-campaign-deferred"] li'), 'reason'),
      deferredTitle: card.querySelector('[data-kind="deferred"] > summary')?.textContent.trim() ?? null,
      deferredNote: card.querySelector('[data-kind="deferred"] > p')?.textContent.trim() ?? null,
      deferredLabels: [...card.querySelectorAll('[data-testid="email-campaign-deferred"] li > span')].map((el) => el.textContent.trim()) } : null);
    return {
      banner: Boolean(root.querySelector('[data-testid="email-simulation-banner"]')),
      processing: root.querySelector('[data-testid="email-processing"] [data-processing]')?.dataset.processing ?? null,
      rules: [...root.querySelectorAll('[data-testid="email-rule"]')].map((r) => `${r.dataset.trigger}:${r.dataset.enabled}`),
      history: summary(cardOf(history)),
      waiting: summary(cardOf(waiting)),
    };
  }, [HISTORY, WAITING]);
  await both(page, 'view', combo);

  // Regla con el teclado: activar y apagar; el foco sigue en el interruptor.
  const toggle = page.locator('[data-testid="email-rule"][data-trigger="INACTIVITY_72H"] [data-testid="email-rule-toggle"]');
  n = seen.f8.length;
  await toggle.focus();
  await page.keyboard.press('Space');
  await page.locator('[data-testid="email-rule"][data-trigger="INACTIVITY_72H"][data-enabled="true"]').waitFor();
  await frames(page);
  const focusOn = (await focusInfo(page)).testid;
  const checkedOn = await toggle.getAttribute('aria-checked');
  await page.keyboard.press('Space');
  await page.locator('[data-testid="email-rule"][data-trigger="INACTIVITY_72H"][data-enabled="false"]').waitFor();
  await frames(page);
  flow.rule = { f8: seen.f8.slice(n), focusOn, focusOff: (await focusInfo(page)).testid, checkedOn, checkedOff: await toggle.getAttribute('aria-checked') };

  // Borrador nuevo.
  const name = `QA ${combo.theme} ${combo.locale} ${RUN}`;
  await page.getByTestId('email-campaign-new').click();
  const editor = page.locator(SELECTORS.editor);
  await editor.getByTestId('email-campaign-name').waitFor();
  await frames(page);
  flow.editorFocus = (await focusInfo(page)).testid;
  flow.emptyPreview = await editor.getByTestId('email-campaign-preview-empty').count();
  await editor.getByTestId('email-campaign-name').fill(name);
  const es = await fillContent(editor, 'es', CONTENT.es, { insecureFirst: true });
  await fillContent(editor, 'en', CONTENT.en);
  const frame = editor.getByTestId('email-campaign-preview-frame');
  await frame.waitFor();
  flow.preview = await frame.evaluate((f, subject) => ({
    sandbox: f.getAttribute('sandbox'), referrer: f.getAttribute('referrerpolicy'),
    csp: /http-equiv="Content-Security-Policy"[^>]*default-src 'none'/.test(f.srcdoc), script: /<script/i.test(f.srcdoc),
    subject: f.srcdoc.includes(subject), cta: f.srcdoc.includes('href="https://qa.genesis.example/block"'), http: f.srcdoc.includes('http://qa.genesis.example'),
  }), CONTENT.en.subject);
  flow.preview.https = es;
  flow.preview.subjectEn = (await editor.getByTestId('email-campaign-preview-subject').textContent()).trim();
  await editor.locator('[data-testid="email-campaign-preview-width"] button[data-value="mobile"]').click();
  flow.preview.width = await editor.locator('.genesis-em__preview-stage').getAttribute('data-width');
  await editor.locator('[data-testid="email-campaign-preview-format"] button[data-value="text"]').click();
  flow.preview.text = (await editor.getByTestId('email-campaign-preview-text').textContent()).includes('the summer block is open');
  await editor.locator('[data-testid="email-campaign-preview-locale"] button[data-value="es"]').click();
  flow.preview.subjectEs = (await editor.getByTestId('email-campaign-preview-subject').textContent()).trim();
  await editor.locator('[data-testid="email-campaign-preview-format"] button[data-value="html"]').click();
  await editor.locator('[data-testid="email-campaign-preview-width"] button[data-value="desktop"]').click();
  await both(page, 'editor', combo);
  n = seen.f8.length;
  await editor.getByTestId('email-campaign-save').click();
  await waitClosed(page, 'email-campaign-editor');
  await waitStatus(page, name, 'DRAFT');
  await settle(page);
  flow.save = seen.f8.slice(n);

  // Revisar: audiencia agregada igual a la del servidor; confirmar con el teclado y programar.
  n = seen.f8.length;
  const audiences = seen.audience.length;
  await campaignCard(page, name).getByTestId('email-campaign-review').click();
  await page.locator(`${SELECTORS.review}[data-state="ready"]`).waitFor();
  await frames(page);
  flow.reviewFocus = (await focusInfo(page)).dialog;
  flow.reviewRead = seen.f8.slice(n);
  flow.audience = { ui: await audienceUi(page, SELECTORS.review), server: seen.audience[audiences] ?? null };
  flow.scheduleDisabled = await page.getByTestId('email-review-schedule').isDisabled();
  await both(page, 'review', combo);
  n = seen.f8.length;
  await page.getByTestId('email-review-confirm').focus();
  await page.keyboard.press('Space');
  await page.getByTestId('email-review-schedule').click();
  await waitClosed(page, 'email-review-dialog');
  await waitStatus(page, name, 'SCHEDULED');
  await settle(page);
  flow.schedule = seen.f8.slice(n);

  // Pausar y reanudar.
  n = seen.f8.length;
  await campaignCard(page, name).getByTestId('email-campaign-pause').click();
  await waitStatus(page, name, 'PAUSED');
  await campaignCard(page, name).getByTestId('email-campaign-resume').click();
  await waitStatus(page, name, 'SCHEDULED');
  await settle(page);
  flow.pauseResume = seen.f8.slice(n);

  // Ver la revisión congelada; Escape devuelve el foco al botón.
  n = seen.f8.length;
  await campaignCard(page, name).getByTestId('email-campaign-view').focus();
  await page.keyboard.press('Enter');
  await page.locator(`${SELECTORS.viewer}[data-state="ready"]`).waitFor();
  flow.viewRead = seen.f8.slice(n);
  flow.frozen = (await page.locator(SELECTORS.viewer).textContent()).length > 0;
  await both(page, 'viewer', combo);
  await page.keyboard.press('Escape');
  await waitClosed(page, 'email-view-dialog');
  await frames(page);
  flow.viewReturn = (await focusInfo(page)).testid;

  // Cancelar con confirmación.
  n = seen.f8.length;
  await campaignCard(page, name).getByTestId('email-campaign-cancel').click();
  await page.locator(SELECTORS.cancel).waitFor();
  await frames(page);
  flow.cancelOpen = await dialogOpen(page, 'email-cancel-dialog');
  await both(page, 'cancel', combo);
  await page.getByTestId('email-cancel-dialog-confirm').click();
  await waitStatus(page, name, 'CANCELLED');
  await settle(page);
  flow.cancel = seen.f8.slice(n);
  flow.afterCancelFocus = await focusInfo(page);

  // Duplicar (nace borrador) y eliminar la copia.
  n = seen.f8.length;
  const before = await page.locator('[data-testid="email-campaign"]').count();
  await campaignCard(page, name).getByTestId('email-campaign-duplicate').click();
  await page.waitForFunction((count) => document.querySelectorAll('[data-testid="email-campaign"]').length === count + 1, before);
  const copy = page.locator('[data-testid="email-campaign"][data-status="DRAFT"]').filter({ hasText: name });
  flow.copyName = (await copy.locator('h4').textContent()).trim();
  await copy.getByTestId('email-campaign-delete').click();
  await page.locator('[data-testid="email-delete-dialog"]').waitFor();
  await page.getByTestId('email-delete-dialog-confirm').click();
  await page.waitForFunction((count) => document.querySelectorAll('[data-testid="email-campaign"]').length === count, before);
  await settle(page);
  flow.duplicateDelete = seen.f8.slice(n);

  // Paleta Ctrl+K desde «Hoy».
  await page.goto(`${APP}/coach?view=today`);
  await dismissInvite(page);
  await page.locator('[data-testid="coach-triage"]').first().waitFor();
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="command-palette-input"]').waitFor();
  await page.locator('[data-testid="command-palette-input"]').pressSequentially(combo.locale === 'en' ? 'campaigns' : 'campañas', { delay: 15 });
  await sleep(150);
  flow.palette = await page.locator('[data-testid="command-palette"] [role="option"]').first().getAttribute('data-palette-id');
  await page.keyboard.press('Enter');
  await page.locator(`${SELECTORS.view}[data-state="ready"]`).waitFor();
  flow.paletteUrl = new URL(page.url()).search;
}

async function athleteRun(page, seen, combo, U, flow) {
  await settle(page);
  flow.zero.portal = { f8: [...seen.f8], chunks: [...seen.chunks] };
  const openPrefs = async () => {
    await page.getByRole('button', { name: combo.locale === 'en' ? 'Preferences' : 'Preferencias', exact: true }).click();
    await page.locator('[data-testid="email-coach-consents"]').waitFor();
    await settle(page);
  };
  let n = seen.f8.length;
  await openPrefs();
  flow.prefsRead = seen.f8.slice(n);
  const consents = page.locator('[data-testid="email-coach-consents"]');
  flow.consentState = {
    eligible: await consents.getAttribute('data-eligible'),
    offersDisabled: await page.getByTestId('email-coach-consent-COACH_OFFERS').isDisabled(),
    followDisabled: await page.getByTestId('email-coach-consent-COACH_FOLLOW_UP').isDisabled(),
  };
  // Seguimiento exige la categoría de F6: al marcarla (sin guardar) se habilita; al desmarcarla vuelve a bloquearse.
  await page.getByTestId('email-preference-COACH_FOLLOW_UP').check();
  flow.consentState.followAfterF6 = await page.getByTestId('email-coach-consent-COACH_FOLLOW_UP').isDisabled();
  await page.getByTestId('email-preference-COACH_FOLLOW_UP').uncheck();
  flow.consentState.followAfterUndo = await page.getByTestId('email-coach-consent-COACH_FOLLOW_UP').isDisabled();
  await both(page, 'consents', combo);
  // Conceder ofertas, guardar, recargar; retirar, guardar, recargar.
  n = seen.f8.length;
  await page.getByTestId('email-coach-consent-COACH_OFFERS').check();
  await page.getByTestId('email-preferences-save').click();
  await page.locator('[data-testid="email-preferences-message"][role="status"]').waitFor();
  flow.grant = { f8: seen.f8.slice(n), db: consentOf(U.ae.user) };
  await page.reload();
  await dismissInvite(page);
  await openPrefs();
  flow.grant.reloaded = await page.getByTestId('email-coach-consent-COACH_OFFERS').isChecked();
  n = seen.f8.length;
  await page.getByTestId('email-coach-consent-COACH_OFFERS').uncheck();
  await page.getByTestId('email-preferences-save').click();
  await page.locator('[data-testid="email-preferences-message"][role="status"]').waitFor();
  flow.revoke = { f8: seen.f8.slice(n), db: consentOf(U.ae.user) };
  await page.reload();
  await dismissInvite(page);
  await openPrefs();
  flow.revoke.reloaded = await page.getByTestId('email-coach-consent-COACH_OFFERS').isChecked();
}

async function unsubscribeRun(page, seen, combo, U, key, flow) {
  const token = tokens[U[key].user];
  if (!token) throw new Error(`sin token de baja para ${key}`);
  // Solo la huella viaja en el SQL (como la guarda la base): el token no sale del proceso.
  const hash = createHash('sha256').update(token, 'utf8').digest('hex');
  const tokenRow = () => one(`select coalesce((select (used_at is not null)::text from private.email_unsubscribe_tokens where token_hash = ${lit(hash)}), 'none')`);
  const out = { before: { consent: consentOf(U[key].user), used: tokenRow() } };
  await page.goto(`${APP}/correo/baja#t=${token}`);
  await page.locator(`${SELECTORS.unsub}[data-state="ready"]`).waitFor();
  await settle(page);
  out.hash = await page.evaluate(() => window.location.hash);
  out.message = (await page.getByTestId('email-unsubscribe-message').textContent()).trim();
  out.links = await page.locator(SELECTORS.unsub).evaluate((root) => [...root.querySelectorAll('a')].map((a) => a.getAttribute('href')));
  out.described = { consent: consentOf(U[key].user), used: tokenRow() };
  await both(page, 'unsub', combo);
  await page.getByTestId('email-unsubscribe-confirm').click();
  await page.locator(`${SELECTORS.unsub}[data-state="done"]`).waitFor();
  out.applied = { consent: consentOf(U[key].user), used: tokenRow() };
  await page.reload();
  await page.locator(`${SELECTORS.unsub}[data-state="missing"]`).waitFor();
  out.missing = true;
  // Desde /correo/baja, ir a /correo/baja#t=… solo cambiaría el fragmento (sin recargar): se pasa antes por una página en blanco,
  // como al abrir el enlace desde el correo.
  await page.goto('about:blank');
  await page.goto(`${APP}/correo/baja#t=${token}`);
  await page.locator(`${SELECTORS.unsub}[data-state="already"]`).waitFor();
  out.already = true;
  await page.goto('about:blank');
  await page.goto(`${APP}/correo/baja#t=${randomBytes(32).toString('base64url')}`);
  await page.locator(`${SELECTORS.unsub}[data-state="invalid"]`).waitFor();
  out.invalid = true;
  out.f8 = [...seen.f8];
  out.leak = seen.urls.filter((r) => (!r.nav && r.url.includes(token)) || (r.post.includes(token) && !r.url.includes(`/functions/v1/${UNSUB_FN}`))).length;
  out.redirects = seen.statuses.filter((s) => s >= 300 && s < 400).length;
  out.hosts = [...new Set(seen.urls.map((r) => new URL(r.url).host))];
  flow.unsub = out;
}

async function adminRun(page, seen, combo, flow, first) {
  await page.locator('nav.genesis-cc-nav:visible [data-view="DASHBOARD"]').first().waitFor();
  await settle(page);
  flow.zero.admin = { f8: [...seen.f8], chunks: [...seen.chunks] };
  let n = seen.f8.length;
  await page.goto(`${APP}/super-admin?view=campaigns`);
  await dismissInvite(page);
  await page.locator(`${SELECTORS.platform}[data-state="ready"]`).waitFor();
  await settle(page);
  flow.adminOpen = seen.f8.slice(n);
  flow.platform = await page.locator(SELECTORS.platform).evaluate((root) => ({
    rules: [...root.querySelectorAll('[data-testid="email-rule"]')].map((r) => `${r.dataset.trigger}:${r.dataset.enabled}`),
    settings: Boolean(root.querySelector('[data-testid="email-settings"]')),
    campaigns: root.querySelectorAll('[data-testid="email-campaign"]').length,
    empty: Boolean(root.querySelector('.genesis-empty-state')) && !root.querySelector('[data-testid="email-campaign-list"]'),
  }));
  flow.platform.first = first;
  await both(page, 'platform', combo);
  // Pausa global: activar y quitar.
  n = seen.f8.length;
  await page.getByTestId('email-global-pause').click();
  await page.locator('[data-testid="email-global-pause"][data-paused="true"]').waitFor();
  const pausedRow = await page.locator('[data-testid="email-processing"] [data-paused="true"]').count();
  await page.getByTestId('email-global-pause').click();
  await page.locator('[data-testid="email-global-pause"][data-paused="false"]').waitFor();
  flow.pause = { f8: seen.f8.slice(n), pausedRow, after: one('select global_pause::text from private.email_settings where id') };
  // Límites: valor no válido rechazado en vivo; guardar 99 y restaurar el original.
  const field = page.getByTestId('email-setting-owner_daily_quota');
  const original = await field.inputValue();
  await field.fill('abc');
  const invalid = { aria: await field.getAttribute('aria-invalid'), saveDisabled: await page.getByTestId('email-settings-save').isDisabled() };
  n = seen.f8.length;
  const quota = () => one('select owner_daily_quota::text from private.email_settings where id');
  await field.fill('99');
  await page.getByTestId('email-settings-save').click();
  const saved = await until(() => quota() === '99', quota);
  await page.waitForFunction(() => document.querySelector('[data-testid="email-setting-owner_daily_quota"]')?.value === '99');
  await page.getByTestId('email-setting-owner_daily_quota').fill(original);
  await page.getByTestId('email-settings-save').click();
  const restored = await until(() => quota() === original, quota);
  await settle(page);
  flow.limits = { invalid, f8: seen.f8.slice(n), saved, restored, original };
  // Borrador de plataforma: audiencia de coaches con motivos; se elimina.
  const name = `QA plataforma ${combo.theme} ${combo.locale} ${RUN}`;
  n = seen.f8.length;
  await page.getByTestId('email-campaign-new').click();
  const editor = page.locator(SELECTORS.editor);
  await editor.getByTestId('email-campaign-name').waitFor();
  await editor.getByTestId('email-campaign-name').fill(name);
  flow.platformSegment = await editor.getByTestId('email-campaign-segment').inputValue();
  await fillContent(editor, 'es', CONTENT.es);
  await fillContent(editor, 'en', CONTENT.en);
  await editor.getByTestId('email-campaign-save').click();
  await waitClosed(page, 'email-campaign-editor');
  await waitStatus(page, name, 'DRAFT');
  const audiences = seen.audience.length;
  await campaignCard(page, name).getByTestId('email-campaign-review').click();
  await page.locator(`${SELECTORS.review}[data-state="ready"]`).waitFor();
  flow.platformAudience = { ui: await audienceUi(page, SELECTORS.review), server: seen.audience[audiences] ?? null };
  await page.keyboard.press('Escape');
  await waitClosed(page, 'email-review-dialog');
  await campaignCard(page, name).getByTestId('email-campaign-delete').click();
  await page.locator('[data-testid="email-delete-dialog"]').waitFor();
  await page.getByTestId('email-delete-dialog-confirm').click();
  await page.waitForFunction((nm) => ![...document.querySelectorAll('[data-testid="email-campaign"] h4')].some((h) => h.textContent === nm), name);
  await settle(page);
  flow.platformDraft = seen.f8.slice(n);
}

async function nonEliteRun(page, seen, report) {
  const n = seen.f8.length;
  const c = seen.chunks.length;
  await page.goto(`${APP}/coach?view=campaigns`);
  await dismissInvite(page);
  await page.locator('nav.genesis-cc-nav:visible [data-view="ROSTER"][aria-current="page"]').waitFor();
  await settle(page);
  const view = await page.locator('[data-testid="email-campaigns"]').count();
  const nav = await visibleNav(page).locator('[data-view="CAMPAIGNS"]').count();
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="command-palette-input"]').waitFor();
  await page.locator('[data-testid="command-palette-input"]').pressSequentially('campañas', { delay: 15 });
  await sleep(200);
  const options = await page.locator('[data-testid="command-palette"] [role="option"]').evaluateAll((els) => els.map((e) => e.dataset.paletteId));
  await page.keyboard.press('Escape');
  report.nonElite = { view, nav, options, f8: seen.f8.slice(n), chunks: seen.chunks.slice(c), url: new URL(page.url()).search };
}

// ------------------------------------------------------------------------------------------------ ejecución
const ES_UI = ['Nueva campaña', 'Actualizar', 'Automatizaciones', 'Editar', 'Revisar y programar', 'Pausar', 'Reanudar', 'Cancelar campaña', 'Duplicar',
  'Eliminar', 'Guardar borrador', 'Cancelar', 'Cerrar', 'Vista previa', 'Modo simulación', 'Activa', 'Apagada', 'Volver', 'Programar en simulación',
  'Audiencia en este momento', 'Límites que se aplican', 'Cuándo', 'Procesamiento apagado', 'Pausa global', 'Guardar límites', 'Últimos 30 días',
  'Sin envíos todavía', 'Idioma del contenido', 'Escritorio', 'Solo texto', 'Nombre interno', 'Baja de correos', 'Confirmar la baja', 'Ir a Genesis',
  'Seguimiento por correo', 'Ofertas y novedades'];
const EN_UI = ['New campaign', 'Refresh', 'Automations', 'Edit', 'Review and schedule', 'Pause', 'Resume', 'Cancel campaign', 'Duplicate',
  'Delete', 'Save draft', 'Cancel', 'Close', 'Preview', 'Simulation mode', 'On', 'Off', 'Go back', 'Schedule in simulation',
  'Audience right now', 'Limits that apply', 'When', 'Processing off', 'Global pause', 'Save limits', 'Last 30 days',
  'No sends yet', 'Content language', 'Desktop', 'Plain text', 'Internal name', 'Email unsubscribe', 'Confirm unsubscribe', 'Go to Genesis',
  'Email follow-up', 'Offers and news'];
const report = { at: new Date().toISOString(), lab: REVIEW ? `genesis-f5-review (${lab.STAGING.ref})` : lab.F0_LAB.id, run: RUN };
let exit = 1;
let server = null;
let before = null;
let settingsBefore = null;
let quotaBefore = null;
let U = {};
const flows = {};
try {
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src', 'index.html', 'public', 'package.json', 'vite.config.js'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  console.log(`F8 · correos en el navegador en ${report.lab} · ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);
  // F8 instalada, procesamiento apagado y sin trabajo ajeno que el escaneo o el reclamo del arnés pudieran tocar.
  const ready = one(`select concat_ws('|', to_regprocedure('public.genesis_email_studio(text,jsonb)') is not null,
    to_regprocedure('private.genesis_email_scan(timestamp with time zone)') is not null,
    (select processing_enabled from private.email_settings where id),
    (select count(*) from private.email_campaigns where status in ('SCHEDULED', 'SENDING')),
    (select count(*) from private.email_outbox where status in ('queued', 'sending', 'uncertain')),
    (select count(*) from private.email_rules where enabled))`);
  if (ready !== 't|t|f|0|0|0' && ready !== 'true|true|false|0|0|0') {
    throw new Error(`F8 no está lista en ${report.lab} (instalada|escaneo|procesamiento|campañas|cola|reglas = ${ready}): no se crea ninguna cuenta`);
  }
  const ping = await fetch(`${API}/functions/v1/${UNSUB_FN}`, { method: 'GET' }).catch(() => null);
  if (!ping || ping.status !== 200) throw new Error(`la función ${UNSUB_FN} no responde (${ping?.status ?? 'sin red'}): sírvela antes`);
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  const outDir = resolve(REPO, '.lab/review-dist', REVIEW ? 'f8-email-review' : 'f8-email');
  const env = buildBundle(outDir);
  const assets = readdirSync(resolve(outDir, 'assets'));
  const js = assets.filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('K0', `paquete compilado contra ${REVIEW ? 'revisión' : 'el laboratorio'}, sin el ref de producción${REVIEW ? '' : ' ni el de revisión'}; candidata ${report.head.slice(0, 7)}${report.dirty ? ' + cambios sin commit' : ''}`,
    js.includes(API_HOST) && FORBIDDEN.every((ref) => !js.includes(ref)) && !js.includes('api.resend.com'), `${assets.length} archivos`);
  before = JSON.parse(one(SNAPSHOT_SQL));
  settingsBefore = one('select row_to_json(s)::text from private.email_settings s where id');
  quotaBefore = one(`select coalesce(json_agg(q), '[]'::json)::text from private.email_quota_usage q where scope in ('GLOBAL', 'PLATFORM')`);
  if (REVIEW) {
    await rv.createAccounts(rv.adminClient(k.serviceKey), TAG, KEYS.map((key) => ({ key, type: COACH_KEYS.includes(key) ? 'COACH' : 'ATHLETE' })), created, password);
  }
  psql(setupSql());
  U = ids();
  for (const u of Object.values(U)) if (!created.includes(u.user)) created.push(u.user);
  if (!REVIEW) {
    psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
      recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
      phone_change_token = '', reauthentication_token = '' where email like 'f0-${TAG}-%';`);
  }
  const kv = committedKV(historySql(U.ce.user));
  for (const [key, value] of Object.entries(kv)) if (key.startsWith('token:')) tokens[key.slice(6)] = value;
  report.history = { claimed: kv.claimed, status: kv.status, waiting: { deferred: kv.waitingDeferred, queued: kv.waitingQueued, status: kv.waitingStatus } };
  check('H.setup', 'preparación: la campaña del coach se programa, se materializa y sus 4 envíos se simulan (SANDBOX_LOGGED); tokens de baja de los 4 destinatarios; una segunda campaña queda con sus 4 envíos en cola por la cuota diaria del coach',
    kv.claimed === '4' && kv.status === 'COMPLETED' && TOKEN_KEYS.every((key) => /^[A-Za-z0-9_-]{43}$/.test(tokens[U[key].user] ?? ''))
      && kv.waitingDeferred === '4' && kv.waitingQueued === '4' && kv.waitingStatus === 'SENDING',
    `${kv.claimed} simulados · ${kv.status} · ${TOKEN_KEYS.filter((key) => tokens[U[key].user]).length} tokens · en espera ${kv.waitingQueued}/${kv.waitingDeferred} · ${kv.waitingStatus}`);

  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();

  let index = 0;
  for (const [theme, locale] of COMBOS) {
    psql(`update public.coaches_profile set theme_id = '${theme}' where id = '${U.ce.coach}';
      insert into public.user_preferences(user_id, preferred_locale) select id, '${locale}' from auth.users where email like 'f0-${TAG}-%'
      on conflict (user_id) do update set preferred_locale = excluded.preferred_locale;`);
    const combo = { theme, locale };
    const flow = { zero: {}, index, locale };
    flows[`${theme}-${locale}`] = flow;
    for (const [role, run] of [
      ['coach', async ({ page, seen }) => { await login(page, U.ce.email, /\/coach(\/|$|\?)/); await coachRun(page, seen, combo, U, flow); }],
      ['athlete', async ({ page, seen }) => { await login(page, U.ae.email, /\/client(\/|$|\?)/); await athleteRun(page, seen, combo, U, flow); }],
      ['unsub', async ({ page, seen }) => unsubscribeRun(page, seen, combo, U, TOKEN_KEYS[index], flow)],
      ['admin', async ({ page, seen }) => { await login(page, U.ad.email, /\/super-admin(\/|$|\?)/); await adminRun(page, seen, combo, flow, index === 0); }],
    ]) {
      const s = await open(locale, { admin: role === 'admin' ? theme : null });
      try {
        await run(s);
        flow[`${role}Errors`] = s.seen.errors;
      } finally { await s.ctx.close(); }
    }
    index += 1;
    console.log(`  · ${theme}/${locale} recorrido`);
  }
  {
    const s = await open('es');
    try {
      await login(s.page, U.cv.email, /\/coach(\/|$|\?)/);
      await nonEliteRun(s.page, s.seen, report);
    } finally { await s.ctx.close(); }
  }

  // ---------------------------------------------------------------------------------------------- comprobaciones
  const EXPECTED = COMBOS.length * VIEWPORTS.length;
  const worst = (list) => list.reduce((min, item) => (item.ratio < min.ratio ? item : min), { ratio: Infinity });
  for (const surface of Object.keys(SELECTORS)) {
    const entries = Object.entries(results[surface] || {});
    if (entries.length !== EXPECTED) { check(`X.${surface}`, `${surface}: recorrida en las ${EXPECTED} combinaciones`, false, `${entries.length}`); continue; }
    const unnamed = unnamedControls(entries);
    const disclosures = disclosureGroups(entries);
    check(`N.${surface}`, `${surface}: cada control y grupo tiene nombre accesible (árbol de Chromium)`, unnamed.length === 0 && (entries[0][1].names?.length ?? 0) > 0,
      unnamed.slice(0, 4).join(' · ') || `${entries[0][1].names.length} controles y grupos${disclosures.length ? ` (desplegables nombrados por su resumen: ${disclosures.join(', ')})` : ''}`);
    const textFails = entries.flatMap(([key, d]) => d.texts.filter((t) => !t.exempt && t.ratio < t.need).map((t) => ({ ...t, key })));
    const tw = entries.map(([key, d]) => ({ key, w: worst(d.texts.filter((t) => !t.exempt)) })).reduce((a, b) => (b.w.ratio < a.w.ratio ? b : a));
    check(`T.${surface}`, `${surface}: contraste del texto ≥ 4,5:1 (3:1 si es grande) en claro y oscuro`, textFails.length === 0,
      textFails.length ? textFails.slice(0, 3).map((t) => `${t.ratio}:1 «${t.text}» ${t.where} ${t.fg}/${t.bg} (${t.key})`).join(' · ') : `mínimo ${tw.w.ratio}:1 «${tw.w.text}» ${tw.w.where} (${tw.key})`);
    const icons = entries.flatMap(([key, d]) => d.graphics.filter((g) => !g.exempt).map((g) => ({ ...g, key })));
    if (icons.length) {
      const fails = icons.filter((g) => g.ratio < 3);
      const w = worst(icons);
      check(`I.${surface}`, `${surface}: iconos de controles sin texto ≥ 3:1`, fails.length === 0,
        fails.length ? fails.slice(0, 3).map((g) => `${g.ratio}:1 «${g.text}» (${g.key})`).join(' · ') : `mínimo ${w.ratio}:1 «${w.text}» (${w.key})`);
    }
    const fields = entries.flatMap(([key, d]) => d.boundary.filter((b) => b.required).map((b) => ({ ...b, key })));
    if (fields.length) {
      const fails = fields.filter((b) => b.ratio < 3);
      const w = worst(fields);
      check(`B.${surface}`, `${surface}: cada campo de texto se identifica por su borde o su relleno ≥ 3:1`, fails.length === 0,
        fails.length ? `${fails.length} · ${[...new Set(fails.map((b) => `${b.ratio}:1 «${b.text}» (${b.key})`))].slice(0, 3).join(' · ')}` : `mínimo ${w.ratio}:1 «${w.text}» (${w.key})`);
    }
    const bad = entries.flatMap(([key, d]) => d.focus.stops.filter((s) => !s.shown || s.ratio < 3)
      .map((s) => `${s.tag} «${s.text}» ${s.style} ${s.width}px ${s.color} sobre ${s.against} = ${s.ratio}:1 [${s.cls}] (${key})`));
    const empty = entries.filter(([, d]) => d.focus.stops.length === 0).map(([key]) => key);
    const minRing = Math.min(...entries.flatMap(([, d]) => d.focus.stops.map((s) => s.ratio)));
    check(`F.${surface}`, `${surface}: con Tab cada parada muestra foco visible (≥ 2 px, ≥ 3:1) sin quedar atrapado`, bad.length === 0 && empty.length === 0 && entries.every(([, d]) => !d.focus.trapped),
      bad.slice(0, 2).join(' · ') || (empty.length ? `sin paradas en ${empty.join(', ')}` : `${[...new Set(entries.map(([, d]) => d.focus.stops.length))].join('/')} paradas; anillo mínimo ${minRing}:1`));
    const small = entries.flatMap(([key, d]) => d.targets.filter((t) => t.w < 43.5 || t.h < 43.5).map((t) => `${t.where} «${t.text}» ${t.w}×${t.h} (${key})`));
    const minTarget = Math.min(...entries.flatMap(([, d]) => d.targets.map((t) => Math.min(t.w, t.h))));
    check(`G.${surface}`, `${surface}: objetivos táctiles ≥ 44 px`, small.length === 0, small.slice(0, 3).join(' · ') || `mínimo ${minTarget} px`);
    const overflow = entries.filter(([, d]) => d.overflow.page || d.overflow.outsideViewport.length || d.overflow.clipped.length)
      .map(([key, d]) => `${key}: ${d.overflow.page ? 'página ' : ''}${d.overflow.outsideViewport.join(',')} ${d.overflow.clipped.join(',')}`);
    check(`O.${surface}`, `${surface}: sin desbordamiento horizontal ni texto recortado (390 y 1280 px)`, overflow.length === 0, overflow.slice(0, 3).join(' · '));
    const hidden = entries.flatMap(([key, d]) => (d.occlusion?.covered ?? []).map((c) => `${c} (${key})`));
    const missing = entries.filter(([, d]) => !d.occlusion).map(([key]) => key);
    check(`X.${surface}`, `${surface}: al final de la página nada fijo (p. ej. el dock de mensajería) tapa un control (390 y 1280 px)`,
      hidden.length === 0 && missing.length === 0,
      hidden.slice(0, 3).join(' · ') || (missing.length ? `sin medida en ${missing.join(', ')}` : `${entries.reduce((n, [, d]) => n + d.occlusion.checked, 0)} controles comprobados en la mitad inferior`));
    const leftovers = entries.flatMap(([key, d]) => {
      const locale = key.split('-')[1];
      const foreign = (locale === 'en' ? ES_UI : EN_UI).filter((s) => new RegExp(`(^|[^\\p{L}])${s}([^\\p{L}]|$)`, 'u').test(d.uiText));
      return [...(d.lang === locale ? [] : [`lang=${d.lang} (${key})`]), ...foreign.map((s) => `«${s}» (${key})`)];
    });
    check(`L.${surface}`, `${surface}: sin textos de interfaz del otro idioma y html lang correcto`, leftovers.length === 0, leftovers.slice(0, 4).join(' · '));
    const moving = entries.filter(([, d]) => d.motion.maxTransition > 0.001 || d.motion.animations > 0).map(([key, d]) => `${key}: ${d.motion.maxTransition}s/${d.motion.animations}`);
    check(`M.${surface}`, `${surface}: con «reducir movimiento» no hay transiciones ni animaciones (≤ 1 ms)`, moving.length === 0, moving.slice(0, 3).join(' · '));
    const themeOff = entries.filter(([key, d]) => d.theme !== (surface === 'unsub' ? 'dark' : key.split('-')[0])).map(([key, d]) => `${key}: ${d.theme}`);
    check(`Θ.${surface}`, `${surface}: tema aplicado (el del coach o el del Super Admin; la página pública usa el de Genesis)`, themeOff.length === 0, themeOff.join(' · '));
  }
  const fl = Object.entries(flows);
  const every = (fn) => fl.length === COMBOS.length && fl.every(([, f]) => { try { return Boolean(fn(f)); } catch { return false; } });
  const show = (fn) => [...new Set(fl.map(([, f]) => { try { return JSON.stringify(fn(f)); } catch (e) { return `!${e.message}`; } }))].join(' | ').slice(0, 400);
  for (const view of ['roster', 'today', 'board', 'analytics', 'badges', 'profile', 'portal', 'admin']) {
    check(`Z.${view}`, `${{ roster: '«Mi Tribu»', today: '«Hoy»', board: 'tablero de flujo', analytics: 'analítica', badges: 'insignias', profile: 'ficha del atleta', portal: 'portal del atleta', admin: 'resumen del Super Admin' }[view]}: cero llamadas de correo (RPC y funciones) y ningún fragmento de correo descargado`,
      every((f) => f.zero[view] && f.zero[view].f8.length === 0 && f.zero[view].chunks.length === 0), show((f) => f.zero[view]));
  }
  check('Z.open', '«Campañas» descarga su fragmento al abrirse y hace una sola lectura (OVERVIEW)',
    every((f) => f.open.f8.join(',') === 'studio:OVERVIEW' && f.open.chunks.includes('EmailCampaignsPanel')), show((f) => f.open));
  check('V.state', 'vista: simulación visible, procesamiento apagado y las 6 automatizaciones del coach nacen apagadas',
    every((f) => f.view.banner && f.view.processing === 'false' && f.view.rules.length === 6 && f.view.rules.every((r) => r.endsWith(':false'))), show((f) => [f.view.banner, f.view.processing, f.view.rules]));
  check('V.history', 'campaña ya simulada: COMPLETADA con 4 simulados y 3 omitidos con su motivo (2 sin permiso del coach, 1 suprimida)',
    every((f) => f.view.history?.status === 'COMPLETED' && f.view.history.stats.simulated === 4 && f.view.history.stats.skipped === 3
      && f.view.history.reasons.NO_CONSENT === 2 && f.view.history.reasons.SUPPRESSED === 1
      && Object.keys(f.view.history.deferred).length === 0 && f.view.history.deferredTitle === null), show((f) => f.view.history));
  // En la combinación i ya se dieron de baja i destinatarios (u1…ui): sus envíos pendientes pasaron de «en cola» a omitidos.
  check('V.deferred', 'campaña en espera: lo que sigue en cola explica por qué espera (cuota diaria del remitente, con su etiqueta y nota) y cada baja previa lo convierte en omitido por baja',
    every((f) => {
      const w = f.view.waiting;
      const t = emailStudioText(f.locale);
      const waiting = 4 - f.index;
      return w?.status === 'SENDING' && w.stats.queued === waiting && w.deferred.QUOTA_OWNER_DAILY === waiting && Object.keys(w.deferred).length === 1
        && w.deferredTitle === t.deferredReasons && w.deferredNote === t.deferredNote
        && w.deferredLabels.join() === reasonLabel('QUOTA_OWNER_DAILY', f.locale)
        && w.reasons.NO_CONSENT === 2 && w.reasons.SUPPRESSED === 1 && (w.reasons.CONSENT_REVOKED ?? 0) === f.index
        && w.stats.skipped === 3 + f.index;
    }), show((f) => ({ i: f.index, ...f.view.waiting })));
  check('R.keyboard', 'automatización con el teclado: Espacio activa y apaga (RULE_SET ×2, el servidor responde) y el foco se queda en el interruptor',
    every((f) => f.rule.f8.filter((a) => a === 'studio:RULE_SET').length === 2 && f.rule.checkedOn === 'true' && f.rule.checkedOff === 'false'
      && f.rule.focusOn === 'email-rule-toggle' && f.rule.focusOff === 'email-rule-toggle'), show((f) => f.rule));
  check('E.editor', 'editor: el foco entra en el nombre, la vista previa vacía lo explica y un enlace http se rechaza en vivo (https lo corrige)',
    every((f) => f.editorFocus === 'email-campaign-name' && f.emptyPreview === 1 && f.preview.https.insecure.length > 0 && f.preview.https.after === ''), show((f) => [f.editorFocus, f.emptyPreview, f.preview.https]));
  check('E.preview', 'vista previa aislada: iframe sandbox="" sin referente, CSP que no carga nada, sin scripts ni http; idioma, ancho y formato conmutables',
    every((f) => f.preview.sandbox === '' && f.preview.referrer === 'no-referrer' && f.preview.csp && !f.preview.script && !f.preview.http && f.preview.subject
      && f.preview.cta && f.preview.subjectEn === CONTENT.en.subject && f.preview.subjectEs === CONTENT.es.subject && f.preview.width === 'mobile' && f.preview.text),
    show((f) => f.preview));
  check('E.save', 'guardar el borrador: una sola escritura (CAMPAIGN_SAVE) y la tarjeta aparece como borrador',
    every((f) => f.save.filter((a) => a !== 'studio:OVERVIEW').join(',') === 'studio:CAMPAIGN_SAVE'), show((f) => f.save));
  check('A.audience', 'revisión: lee la campaña y la audiencia (CAMPAIGN_GET + CAMPAIGN_AUDIENCE); los totales y motivos mostrados son los del servidor; el opt-in de Genesis no cuenta (NO_CONSENT) y la supresión se ve',
    every((f) => [...f.reviewRead].sort().join(',') === 'studio:CAMPAIGN_AUDIENCE,studio:CAMPAIGN_GET' && sameAudience(f.audience.ui, f.audience.server)
      && f.audience.server.total === 7 && f.audience.server.excluded.NO_CONSENT >= 2 && f.audience.server.excluded.SUPPRESSED === 1 && f.reviewFocus === 'email-review-dialog'),
    show((f) => f.audience));
  check('A.schedule', 'programar exige la confirmación (Espacio en la casilla) y una sola escritura (CAMPAIGN_SCHEDULE) → «Programada»',
    every((f) => f.scheduleDisabled === true && f.schedule.filter((a) => a !== 'studio:OVERVIEW').join(',') === 'studio:CAMPAIGN_SCHEDULE'), show((f) => [f.scheduleDisabled, f.schedule]));
  check('A.pause', 'pausar y reanudar (CAMPAIGN_PAUSE, CAMPAIGN_RESUME)', every((f) => f.pauseResume.filter((a) => a !== 'studio:OVERVIEW').join(',') === 'studio:CAMPAIGN_PAUSE,studio:CAMPAIGN_RESUME'), show((f) => f.pauseResume));
  check('A.view', 'ver la revisión congelada (CAMPAIGN_GET) y Escape devuelve el foco al botón «Ver»',
    every((f) => f.viewRead.join(',') === 'studio:CAMPAIGN_GET' && f.frozen && f.viewReturn === 'email-campaign-view'), show((f) => [f.viewRead, f.viewReturn]));
  check('A.cancel', 'cancelar pide confirmación y hace una sola escritura (CAMPAIGN_CANCEL) → «Cancelada»; el foco no se pierde',
    every((f) => f.cancelOpen && f.cancel.filter((a) => a !== 'studio:OVERVIEW').join(',') === 'studio:CAMPAIGN_CANCEL' && f.afterCancelFocus.tag !== 'BODY'), show((f) => [f.cancel, f.afterCancelFocus]));
  check('A.duplicate', 'duplicar crea un borrador (CAMPAIGN_DUPLICATE) y la copia se elimina con confirmación (CAMPAIGN_DELETE)',
    every((f) => f.duplicateDelete.filter((a) => a !== 'studio:OVERVIEW').join(',') === 'studio:CAMPAIGN_DUPLICATE,studio:CAMPAIGN_DELETE' && f.copyName.length > 0), show((f) => [f.duplicateDelete, f.copyName]));
  check('K.palette', 'Ctrl+K «campañas»/«campaigns»: primera opción «Campañas» y Enter abre la vista', every((f) => f.palette === 'view:campaigns' && f.paletteUrl === '?view=campaigns'), show((f) => [f.palette, f.paletteUrl]));
  check('C.read', 'Ajustes del atleta: lee sus permisos con ámbito (READ) además de F6; el coach Élite es elegible',
    every((f) => f.prefsRead.join(',') === 'consents:READ' && f.consentState.eligible === 'true'), show((f) => [f.prefsRead, f.consentState.eligible]));
  check('C.followUp', 'seguimiento del coach exige la categoría de F6: bloqueado, se habilita al marcarla (sin guardar) y vuelve a bloquearse; ofertas disponible',
    every((f) => f.consentState.followDisabled === true && f.consentState.followAfterF6 === false && f.consentState.followAfterUndo === true && f.consentState.offersDisabled === false),
    show((f) => f.consentState));
  check('C.offers', 'ofertas del coach: conceder y retirar (SET ×2), cada cambio en la base y tras recargar',
    every((f) => f.grant.f8.join(',') === 'consents:SET,consents:READ' && f.grant.db === 'true/SETTINGS' && f.grant.reloaded === true
      && f.revoke.f8.join(',') === 'consents:SET,consents:READ' && f.revoke.db === 'false/SETTINGS' && f.revoke.reloaded === false),
    show((f) => [f.grant, f.revoke]));
  check('U.describe', 'baja: abrir la página no cambia nada (permiso vigente y token sin usar) y el fragmento con el token desaparece',
    every((f) => f.unsub.before.consent === 'true/SETTINGS' && f.unsub.described.consent === 'true/SETTINGS' && f.unsub.described.used === 'false' && f.unsub.hash === ''),
    show((f) => [f.unsub.before, f.unsub.described, f.unsub.hash]));
  check('U.apply', 'baja: «Confirmar» retira el permiso de ofertas de ESE coach (fuente UNSUBSCRIBE) y marca el token; repetir dice «ya», sin token «falta», token inválido «no válido»',
    every((f) => f.unsub.applied.consent === 'false/UNSUBSCRIBE' && f.unsub.applied.used === 'true' && f.unsub.missing && f.unsub.already && f.unsub.invalid),
    show((f) => [f.unsub.applied, f.unsub.missing, f.unsub.already, f.unsub.invalid]));
  check('U.message', 'baja: el mensaje nombra el propósito y al remitente (el coach), sin direcciones', every((f) => /Coach Correo QA/.test(f.unsub.message) && !/@/.test(f.unsub.message)), show((f) => f.unsub.message));
  check('U.safe', 'baja: solo POST a la función (DESCRIBE ×3, APPLY ×1), sin redirecciones, el token en ninguna URL y un único enlace de salida «/»',
    every((f) => f.unsub.f8.join(',') === 'fn:DESCRIBE,fn:APPLY,fn:DESCRIBE,fn:DESCRIBE' && f.unsub.redirects === 0 && f.unsub.leak === 0
      && JSON.stringify(f.unsub.links) === '["/"]' && f.unsub.hosts.every((h) => h === `127.0.0.1:${PORT}` || h === API_HOST)),
    show((f) => [f.unsub.f8, f.unsub.redirects, f.unsub.leak, f.unsub.links, f.unsub.hosts]));
  check('P.open', 'Super Admin: «Campañas» de plataforma con una lectura (OVERVIEW), la bienvenida del coach como automatización, ajustes y vacía al principio',
    every((f) => f.adminOpen.join(',') === 'studio:OVERVIEW' && f.platform.rules.join(',') === 'COACH_WELCOME:false' && f.platform.settings
      && (!f.platform.first || (f.platform.campaigns === 0 && f.platform.empty))), show((f) => f.platform));
  check('P.pause', 'pausa global: activar y quitar (SETTINGS_SET ×2), aviso visible mientras dura; al final sin pausa',
    every((f) => f.pause.f8.filter((a) => a === 'studio:SETTINGS_SET').length === 2 && f.pause.pausedRow === 1 && f.pause.after === 'false'), show((f) => f.pause));
  check('P.limits', 'límites: un valor no válido se marca y bloquea «Guardar»; 99 se guarda y el original se restaura (SETTINGS_SET ×2)',
    every((f) => f.limits.invalid.aria === 'true' && f.limits.invalid.saveDisabled && f.limits.saved === '99' && f.limits.restored === f.limits.original
      && f.limits.f8.filter((a) => a === 'studio:SETTINGS_SET').length === 2), show((f) => f.limits));
  check('P.audience', 'borrador de plataforma: audiencia de coaches igual a la del servidor (opt-in de Genesis; sin atletas) y se elimina',
    every((f) => f.platformSegment === 'ALL_COACHES' && sameAudience(f.platformAudience.ui, f.platformAudience.server) && f.platformAudience.server.purpose === 'ARTICLES_OFFERS'
      && f.platformAudience.server.eligible >= 1 && f.platformDraft.filter((a) => !['studio:OVERVIEW', 'studio:CAMPAIGN_GET', 'studio:CAMPAIGN_AUDIENCE'].includes(a)).join(',') === 'studio:CAMPAIGN_SAVE,studio:CAMPAIGN_DELETE'),
    show((f) => [f.platformSegment, f.platformAudience, f.platformDraft]));
  const ne = report.nonElite;
  check('Q.nonElite', 'Coach Evolución: ?view=campaigns vuelve a «Mi Tribu», sin vista ni entrada en la navegación, la paleta no ofrece «Campañas» y cero llamadas de correo',
    ne && ne.view === 0 && ne.nav === 0 && !ne.options.includes('view:campaigns') && ne.f8.length === 0 && ne.chunks.length === 0, JSON.stringify(ne));
  check('J.errors', 'sin errores de página (coach, atleta, baja y Super Admin)', every((f) => ['coach', 'athlete', 'unsub', 'admin'].every((r) => (f[`${r}Errors`] ?? []).length === 0)),
    show((f) => ['coach', 'athlete', 'unsub', 'admin'].flatMap((r) => f[`${r}Errors`] ?? []).slice(0, 3)));
  const writes = f8Log.filter((a) => !['studio:OVERVIEW', 'studio:CAMPAIGN_GET', 'studio:CAMPAIGN_AUDIENCE', 'consents:READ', 'fn:DESCRIBE'].includes(a));
  const count = (a) => writes.filter((x) => x === a).length;
  const n = COMBOS.length;
  const expected = { 'studio:RULE_SET': 2 * n, 'studio:CAMPAIGN_SAVE': 2 * n, 'studio:CAMPAIGN_SCHEDULE': n, 'studio:CAMPAIGN_PAUSE': n, 'studio:CAMPAIGN_RESUME': n,
    'studio:CAMPAIGN_CANCEL': n, 'studio:CAMPAIGN_DUPLICATE': n, 'studio:CAMPAIGN_DELETE': 2 * n, 'studio:SETTINGS_SET': 4 * n, 'consents:SET': 2 * n, 'fn:APPLY': n };
  check('W.writes', 'escrituras: exactamente las del recorrido (ninguna otra acción de correo)',
    Object.entries(expected).every(([a, c]) => count(a) === c) && writes.length === Object.values(expected).reduce((x, y) => x + y, 0),
    `${writes.length}: ${[...new Set(writes)].map((a) => `${a.replace('studio:', '')}×${count(a)}`).join(', ')}`);
  check('EXT', 'ninguna petición a otro host que la aplicación y la API del destino (ni proveedor de correo ni terceros)', external.size === 0, [...external].join(', '));
  report.results = results;
  report.flows = flows;
  exit = 0;
} catch (error) {
  const lines = String(error?.stack ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución del arnés', false, lines.slice(0, 4).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (before) {
    // Primero lo de F8 de la corrida (por cuentas y coaches QA; sirve aunque la preparación fallara a medias), los ajustes y
    // las cuotas globales tal como estaban; después F6 y las cuentas.
    const f8Cleanup = `
create temp table f8b_u on commit drop as select id from auth.users where email like 'f0-${TAG}-%';
create temp table f8b_c on commit drop as select id from public.coaches_profile where user_id in (select id from f8b_u);
create temp table f8b_k on commit drop as select id from private.email_campaigns where coach_id in (select id from f8b_c) or created_by in (select id from f8b_u);
create temp table f8b_o on commit drop as select id from private.email_outbox where recipient_id in (select id from f8b_u) or coach_id in (select id from f8b_c) or campaign_id in (select id from f8b_k);
delete from private.email_events where outbox_id in (select id from f8b_o);
delete from private.email_provider_events where outbox_id in (select id from f8b_o);
delete from private.email_unsubscribe_tokens where outbox_id in (select id from f8b_o) or user_id in (select id from f8b_u);
delete from private.email_suppressions where email_hash in (select private.genesis_email_hash(u.email) from auth.users u where u.id in (select id from f8b_u));
delete from private.email_outbox where id in (select id from f8b_o);
delete from private.email_audit where entity_id in (select id from f8b_k) or actor_id in (select id from f8b_u)
  or entity_id in (select id from private.email_rules where coach_id in (select id from f8b_c));
-- Borrar la campaña arrastra sus revisiones (la referencia a la revisión programada desaparece con la propia fila).
delete from private.email_campaigns where id in (select id from f8b_k);
delete from private.email_rules where coach_id in (select id from f8b_c);
delete from private.email_coach_consent_events where athlete_user_id in (select id from f8b_u) or coach_id in (select id from f8b_c);
delete from private.email_coach_consents where athlete_user_id in (select id from f8b_u) or coach_id in (select id from f8b_c);
delete from private.email_quota_usage where scope in (select 'COACH:' || id::text from f8b_c);
delete from private.email_quota_usage where scope in ('GLOBAL', 'PLATFORM');
insert into private.email_quota_usage select * from json_populate_recordset(null::private.email_quota_usage, ${lit(quotaBefore ?? '[]')}::json);
update private.email_settings s set processing_enabled = b.processing_enabled, global_pause = b.global_pause, delivery_mode = b.delivery_mode,
  global_daily_quota = b.global_daily_quota, global_monthly_quota = b.global_monthly_quota, owner_daily_quota = b.owner_daily_quota,
  recipient_daily_limit = b.recipient_daily_limit, recipient_weekly_limit = b.recipient_weekly_limit, batch_size = b.batch_size,
  max_attempts = b.max_attempts, lease_seconds = b.lease_seconds, idempotency_window_hours = b.idempotency_window_hours,
  updated_at = b.updated_at, updated_by = b.updated_by
from json_populate_record(null::private.email_settings, ${lit(settingsBefore ?? '{}')}::json) b where s.id and ${settingsBefore ? 'true' : 'false'};
delete from private.email_preference_events where user_id in (select id from f8b_u);
delete from private.email_preferences where user_id in (select id from f8b_u);`;
    if (REVIEW) {
      let failures = [];
      try {
        rv.exec(`begin;\n${f8Cleanup}\ndelete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from f8b_u));\ncommit;`);
        const userIds = [...new Set([...created, ...rv.rows(`select id::text as c1 from auth.users where email like 'f0-${TAG}-%'`).map(([id]) => id)])];
        const athleteIds = Object.values(U).map((u) => u.athlete).filter(Boolean);
        failures = await rv.cleanupRun(rv.adminClient(k.serviceKey), { userIds, athleteIds });
      } catch (error) { failures.push(error.message); }
      const diffs = rv.diffSnapshots(before, rv.snapshot());
      const left = one(`select count(*) from auth.users where email like 'f0-${TAG}%'`);
      report.cleanup = { ok: failures.length === 0 && diffs.length === 0 && left === '0', changedTables: diffs, accountsLeft: left, errors: failures.slice(0, 3) };
      check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial (todas las tablas, auth y storage), ajustes y cuotas restaurados y 0 cuentas QA',
        report.cleanup.ok, diffs.length ? diffs.join(', ') : `sin diferencias · cuentas ${left}${failures.length ? ` · ${failures.join(' | ')}` : ''}`);
    } else {
      const r = lab.psqlLocal(`begin;
${f8Cleanup}
delete from public.audit_logs where user_id in (select id from f8b_u);
delete from public.system_notifications where recipient_id in (select id from f8b_u);
delete from public.user_preferences where user_id in (select id from f8b_u);
delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from f8b_u));
delete from public.athletes_profile where user_id in (select id from f8b_u);
delete from public.coaches_profile where user_id in (select id from f8b_u);
delete from public.users_master where id in (select id from f8b_u);
delete from auth.users where id in (select id from f8b_u);
commit;`, { single: false, tuples: true });
      const after = JSON.parse(one(SNAPSHOT_SQL));
      const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
      report.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs };
      check('CLEAN', 'limpieza: base del laboratorio idéntica a la instantánea inicial (todas las tablas, auth y storage), ajustes y cuotas restaurados',
        r.status === 0 && diffs.length === 0, [diffs.join(', '), r.status === 0 ? '' : String(r.stderr).slice(0, 300)].filter(Boolean).join(' · '));
    }
  }
  check('PROD', REVIEW ? 'ninguna petición a producción' : 'ninguna petición a producción ni a revisión', forbidden === 0,
    `${forbidden}${forbidden ? ` → ${[...forbiddenPaths].slice(0, 6).join(' | ')}` : ''}${COPY ? ` (aparte, imágenes guardadas en los datos copiados, abortadas: ${dataImages})` : ''}`);
  report.checks = checks;
  report.pass = exit === 0 && checks.every((c) => c.ok);
  const file = resolve(OUT, `f8-email-browser-${REVIEW ? 'review-' : ''}${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F8 · correos en el navegador: ${checks.filter((c) => c.ok).length}/${checks.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

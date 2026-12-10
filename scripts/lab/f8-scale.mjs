// F8 de diciembre · Escala con 149 atletas, SOLO en el laboratorio Docker genesis-f8 (nunca revisión ni producción).
//   GENESIS_LAB=genesis-f8 node scripts/lab/f8-scale.mjs
// Datos sintéticos f0-f8s<corrida>-*: un Coach Élite con 149 atletas con plaza y con historia ANTERIOR a la activación
// (programa activado hace 30 días que ya pasó S4, insignia de hace 10 días y calendario de entrenamiento desde hace 11 días sin
// registros: inactividad de F4 evaluable y ya vencida). 143 dieron permiso de ofertas a su coach (Ajustes, RPC real), 3 de
// ellos con la dirección suprimida; 6 no. Todo se borra al final y la base debe quedar idéntica a la instantánea inicial
// (ajustes y cuotas incluidos). El procesamiento solo se enciende DENTRO de las transacciones que lo necesitan.
// Catálogo de zonas: el laboratorio nace de un volcado SOLO de estructura, así que la copia de D13
// (private.genesis_time_zone_names, 1196 nombres en revisión) está vacía y cada validación de zona recorre pg_timezone_names
// (~27 ms por llamada: el escaneo de 149 atletas pasa de ~0,1 s a ~18 s). Las transacciones que escanean la cargan como en
// revisión si está vacía y la vacían de nuevo antes de confirmar (cambio neto cero).
// S.1 Activar las 6 automatizaciones con esa cartera: el escaneo no encola nada (nunca se escribe a la cartera antigua).
// S.2 HTTP directo como el coach (umbral de D13): OVERVIEW y CAMPAIGN_AUDIENCE de «Todos mis atletas» (149): media < 1 s,
//     ninguna muestra > 2 s, sin errores; la audiencia es agregada (140 elegibles; 6 sin permiso, 3 suprimidas).
// S.3 Campaña a 149 con la cuota global diaria a 100 (solo dentro de la transacción): materializa 149 filas (140 en cola,
//     9 omitidas con su motivo) y se reclama por lotes como el procesador: 100 simulados (SANDBOX_LOGGED) con send_id y token
//     únicos y 40 en cola con QUOTA_GLOBAL_DAILY hasta el día siguiente (UTC). Tiempos de materializar, reclamar y liquidar.
// S.4 El Centro de mando lo explica (HTTP): 100 simulados, 40 en espera con su motivo (deferredReasons) y 9 omitidos.
// S.5 Interfaz (Chrome del sistema, paquete compilado contra el laboratorio): «Campañas» lista con la campaña en espera y su
//     motivo; «Revisar y programar» de un borrador a 149 muestra la audiencia agregada (sin lista de personas). Respuesta →
//     pintado < 2 s en cada muestra.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../../tools/release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('./f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f8') throw new Error('usa GENESIS_LAB=genesis-f8 (la escala solo corre en el laboratorio Docker)');
const SIZE = 149;
const CONSENTED = 143;
const SUPPRESSED = 3;
const ELIGIBLE = CONSENTED - SUPPRESSED;
const QUOTA = 100;
const DEFERRED = ELIGIBLE - QUOTA;
const HTTP_RUNS = Number(process.env.F8_SCALE_HTTP_RUNS ?? 20);
const UI_RUNS = Number(process.env.F8_SCALE_UI_RUNS ?? 3);
const RUN = randomBytes(3).toString('hex');
const TAG = `f8s${RUN}`;
const OUT = resolve(REPO, '.lab/f8/scale', RUN);
mkdirSync(OUT, { recursive: true });
const k = lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN = ['kfcprkjhlcimdfcxputm', 'tmavvpogmyhecocmhrtz'];
const PORT = 5336;
const APP = `http://127.0.0.1:${PORT}`;
const STUDIO_RPC = 'genesis_email_studio';
const SENT = 'QA escala';
const DRAFT = 'QA escala borrador';
const TRIGGERS = ['PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED'];
const CONTENT = {
  es: { subject: 'Bloque de verano', preheader: 'Plazas para julio', body: 'Hola,\nabrimos el bloque de verano.', cta_label: 'Ver el bloque', cta_url: 'https://qa.genesis.example/bloque' },
  en: { subject: 'Summer block', preheader: 'Spots for July', body: 'Hi,\nthe summer block is open.', cta_label: 'See the block', cta_url: 'https://qa.genesis.example/block' },
};
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const one = (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.join('|') ?? '';
const HARNESS = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
const SUITE = readFileSync(resolve(REPO, 'supabase/tests/f8/10_email_engine.sql'), 'utf8').replace(/\r\n/g, '\n');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $f8$'));
const checks = [];
const check = (id, description, ok, detail = '') => {
  checks.push({ id, description, ok: Boolean(ok), detail: String(detail ?? '').slice(0, 900) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(10)} ${description}${detail ? ` · ${String(detail).slice(0, 300)}` : ''}`);
};
const stats = (xs) => {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { n: 0, mean: NaN, p50: NaN, p95: NaN, max: NaN };
  const pct = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
  return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), p50: +pct(50).toFixed(1), p95: +pct(95).toFixed(1), max: +s[s.length - 1].toFixed(1) };
};
// Bloque CONFIRMADO con el arnés de F0 y los ayudantes de la suite de F8; devuelve los pares k=v que deja en f8s_out.
function committedKV(block) {
  const r = lab.psqlLocal(`${HARNESS}\n${HELPERS}\ncreate temp table f8s_out (k text primary key, v text not null);\ndo $f8s$\n${block}\n$f8s$;
select 'KV|' || k || '=' || v from f8s_out order by k;`, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${String(r.stderr).slice(0, 600)}`);
  return Object.fromEntries(r.stdout.split('\n').filter((line) => line.startsWith('KV|')).map((line) => {
    const pair = line.slice(3);
    const i = pair.indexOf('=');
    return [pair.slice(0, i), pair.slice(i + 1)];
  }));
}
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, run: RUN, httpRuns: HTTP_RUNS, uiRuns: UI_RUNS,
  data: { athletes: SIZE, consented: CONSENTED, suppressed: SUPPRESSED, eligible: ELIGIBLE, quota: QUOTA } };
report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
report.dirty = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).length;
console.log(`F8 · escala con ${SIZE} atletas en ${lab.F0_LAB.id} · ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);

// --------------------------------------------------------------------------------------------- SQL
function setupSql() {
  return `
declare ce uuid; cep uuid; x uuid; uid uuid; i integer;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  cep := pg_temp.f0_coach_pid(ce);
  update public.coaches_profile set full_name = 'Coach Escala QA', theme_id = 'dark' where id = cep;
  for i in 1..${SIZE} loop
    x := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a' || i);
    uid := pg_temp.f0_athlete_uid(x);
    update public.athletes_profile set full_name = 'Atleta Escala QA ' || i where id = x;
    -- Plaza = programa ACTIVO activado por el coach hace 30 días (S4 ya pasó), insignia de hace 10 días y calendario desde hace
    -- 11 días sin registros: toda la historia es anterior a la activación de las automatizaciones.
    perform pg_temp.f8_program(x, now() - interval '30 days', now() + interval '60 days', now() - interval '30 days');
    perform pg_temp.f8_badge(x, now() - interval '10 days');
    perform pg_temp.f8_schedule(x, ce, ((now() - interval '11 days') at time zone 'America/Bogota')::date);
    if i <= ${CONSENTED} then perform pg_temp.f8_scope(uid, 'COACH_OFFERS'); end if;
    if i > ${ELIGIBLE} and i <= ${CONSENTED} then
      insert into private.email_suppressions (email_hash, reason, source)
      select private.genesis_email_hash(u.email), 'HARD_BOUNCE', 'PROVIDER_WEBHOOK' from auth.users u where u.id = uid;
    end if;
  end loop;
  insert into f8s_out values ('coach', ce::text), ('coachProfile', cep::text),
    ('athletes', (select count(*) from public.athletes_profile where coach_id = cep)::text),
    ('consents', (select count(*) from private.email_coach_consents where coach_id = cep and purpose = 'COACH_OFFERS' and granted)::text);
end`;
}
// Carga la copia de zonas de D13 si está vacía (como en revisión) y la vuelve a dejar vacía al final de la misma transacción.
const ZONES_IN = `v_seeded := not exists (select 1 from private.genesis_time_zone_names);
  if v_seeded then insert into private.genesis_time_zone_names (name) select name from pg_catalog.pg_timezone_names; end if;
  insert into f8s_out values ('zoneCatalog', case when v_seeded then 'cargada en la transacción' else 'presente' end) on conflict (k) do nothing;`;
const ZONES_OUT = 'if v_seeded then delete from private.genesis_time_zone_names; end if;';
// S.1: activar las 6 reglas (RPC real, como el coach) y escanear con el procesamiento encendido SOLO en esta transacción.
function activationSql(ce, cep) {
  return `
declare j jsonb; t text; v_prev boolean; t0 timestamptz; v_seeded boolean;
begin
  ${ZONES_IN}
  foreach t in array array[${TRIGGERS.map(lit).join(', ')}] loop
    if pg_temp.f8s(${lit(ce)}::uuid, 'RULE_SET', jsonb_build_object('trigger', t, 'enabled', true)) not like 'OK:%' then
      raise exception 'F8S_RULE_SET %', t;
    end if;
  end loop;
  -- La cartera antigua existe: cuántos están inactivos según F4 y cuántos programas ya cruzaron S4 antes de activar.
  insert into f8s_out values ('inactive', (select count(*) from public.athletes_profile a
      join private.genesis_triage_zones(array(select id from public.athletes_profile where coach_id = ${lit(cep)}::uuid)) z on z.athlete_id = a.id
      where a.coach_id = ${lit(cep)}::uuid and private.genesis_triage_inactivity(a.id, z.zone, clock_timestamp()) ->> 'status' = 'INACTIVE')::text),
    ('pastS4', (select count(*) from public.athlete_programs p where p.coach_id = ${lit(cep)}::uuid and p.status = 'ACTIVE'
      and p.starts_at + interval '28 days' < clock_timestamp())::text),
    ('pastBadges', (select count(*) from private.coach_badge_awards a where a.issuer_coach_id = ${lit(cep)}::uuid)::text);
  select processing_enabled into v_prev from private.email_settings where id;
  update private.email_settings set processing_enabled = true where id;
  t0 := clock_timestamp();
  j := private.genesis_email_scan(clock_timestamp());
  insert into f8s_out values ('scanMs', round(extract(epoch from clock_timestamp() - t0) * 1000)::text), ('scan', j::text);
  update private.email_settings set processing_enabled = v_prev where id;
  insert into f8s_out values ('ruleRows', (select count(*) from private.email_outbox where coach_id = ${lit(cep)}::uuid and source_kind = 'RULE')::text),
    ('rulesOn', (select count(*) from private.email_rules where coach_id = ${lit(cep)}::uuid and enabled)::text);
  ${ZONES_OUT}
end`;
}
// S.3: programar (RPC real) y procesar como el procesador, con la cuota global diaria a QUOTA unidades libres (y la del
// remitente holgada) SOLO dentro de esta transacción. Los tokens de baja nunca salen de la base: solo se cuentan.
function pipelineSql(ce, cep, cid, version) {
  return `
declare j jsonb; it jsonb; lease uuid; v_prev boolean; v_gq integer; v_oq integer; t0 timestamptz; v_seeded boolean;
  claimed integer := 0; deferred integer := 0; batches integer := 0; tokens integer := 0; stopped text := '';
  ms_materialize numeric; ms_claim numeric := 0; ms_settle numeric := 0; ms_claim_max numeric := 0; m numeric; items integer;
begin
  ${ZONES_IN}
  j := pg_temp.f8j(pg_temp.f8s(${lit(ce)}::uuid, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', ${lit(cid)}::uuid,
    'expected_version', ${Number(version)}, 'confirm', true)));
  if j ->> 'status' is distinct from 'SCHEDULED' then raise exception 'F8S_SCHEDULE_FAILED'; end if;
  select processing_enabled, global_daily_quota, owner_daily_quota into v_prev, v_gq, v_oq from private.email_settings where id;
  update private.email_settings set processing_enabled = true, global_daily_quota = pg_temp.f8_quota('GLOBAL') + ${QUOTA},
    owner_daily_quota = greatest(owner_daily_quota, 1000) where id;
  t0 := clock_timestamp();
  perform private.genesis_email_scan(clock_timestamp());
  ms_materialize := extract(epoch from clock_timestamp() - t0) * 1000;
  insert into f8s_out values ('materialized', (select count(*) from private.email_outbox where campaign_id = ${lit(cid)}::uuid)::text),
    ('queuedAfterMaterialize', (select count(*) from private.email_outbox where campaign_id = ${lit(cid)}::uuid and status = 'queued')::text);
  loop
    lease := gen_random_uuid();
    t0 := clock_timestamp();
    j := pg_temp.f8_claim(lease, 50);
    m := extract(epoch from clock_timestamp() - t0) * 1000;
    ms_claim := ms_claim + m;
    ms_claim_max := greatest(ms_claim_max, m);
    batches := batches + 1;
    if j ? 'error' then raise exception 'F8S_CLAIM %', j ->> 'error'; end if;
    items := jsonb_array_length(coalesce(j -> 'items', '[]'::jsonb));
    deferred := deferred + coalesce((j ->> 'deferred')::integer, 0);
    if j ->> 'stopped' is not null and position(j ->> 'stopped' in stopped) = 0 then stopped := stopped || (j ->> 'stopped') || ' '; end if;
    exit when items = 0 and coalesce((j ->> 'deferred')::integer, 0) = 0;
    t0 := clock_timestamp();
    for it in select * from jsonb_array_elements(coalesce(j -> 'items', '[]'::jsonb)) loop
      if coalesce(it -> 'unsubscribe' ->> 'token', '') ~ '^[A-Za-z0-9_-]{43}$' then tokens := tokens + 1; end if;
      if (pg_temp.f8_settle(lease, (it ->> 'send_id')::uuid, 'SANDBOX_LOGGED') ->> 'applied')::boolean is not true then
        raise exception 'F8S_SETTLE';
      end if;
      claimed := claimed + 1;
    end loop;
    ms_settle := ms_settle + extract(epoch from clock_timestamp() - t0) * 1000;
    exit when batches > 60;
  end loop;
  perform private.genesis_email_scan(clock_timestamp());
  update private.email_settings set processing_enabled = v_prev, global_daily_quota = v_gq, owner_daily_quota = v_oq where id;
  ${ZONES_OUT}
  insert into f8s_out values ('claimed', claimed::text), ('deferred', deferred::text), ('batches', batches::text),
    ('tokens', tokens::text), ('stopped', btrim(stopped)),
    ('msMaterialize', round(ms_materialize)::text), ('msClaim', round(ms_claim)::text), ('msClaimMax', round(ms_claim_max)::text),
    ('msSettle', round(ms_settle)::text),
    ('statuses', (select string_agg(status || ':' || coalesce(reason, '-') || '=' || n, ',' order by status, reason) from (
      select status, reason, count(*) as n from private.email_outbox where campaign_id = ${lit(cid)}::uuid group by status, reason) s)),
    ('distinctSends', (select count(distinct send_id) from private.email_outbox where campaign_id = ${lit(cid)}::uuid and status = 'sandbox_logged')::text),
    ('tokenRows', (select count(*) from private.email_unsubscribe_tokens t join private.email_outbox o on o.id = t.outbox_id
      where o.campaign_id = ${lit(cid)}::uuid)::text),
    ('deferredTomorrow', (select count(*) from private.email_outbox where campaign_id = ${lit(cid)}::uuid and status = 'queued'
      and reason = 'QUOTA_GLOBAL_DAILY' and available_at = (date_trunc('day', clock_timestamp() at time zone 'UTC') + interval '1 day') at time zone 'UTC')::text),
    ('campaignStatus', (select status from private.email_campaigns where id = ${lit(cid)}::uuid));
end`;
}

// --------------------------------------------------------------------------------------------- HTTP
async function tokenFor(email) {
  const response = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: k.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error('sin sesión para el coach de escala');
  return body.access_token;
}
async function studio(token, action, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const t0 = performance.now();
  try {
    const r = await fetch(`${API}/rest/v1/rpc/${STUDIO_RPC}`, {
      method: 'POST', signal: controller.signal,
      headers: { apikey: k.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_action: action, p_payload: payload }),
    });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = null; }
    return { ms: performance.now() - t0, status: r.status, ok: r.ok, bytes: text.length, body, timeout: false };
  } catch (error) {
    return { ms: performance.now() - t0, status: 0, ok: false, bytes: 0, body: null, timeout: error.name === 'AbortError' };
  } finally {
    clearTimeout(timer);
  }
}
async function httpLatency(id, label, token, action, payload, validate) {
  for (let i = 0; i < 3; i += 1) await studio(token, action, payload);
  const samples = [];
  for (let i = 0; i < HTTP_RUNS; i += 1) samples.push(await studio(token, action, payload));
  const s = stats(samples.map((x) => x.ms));
  const errors = samples.filter((x) => !x.timeout && !(x.ok && validate(x.body))).length;
  const timeouts = samples.filter((x) => x.timeout).length;
  (report.http ||= {})[id] = { action, ...s, errors, timeouts, bytes: samples[0]?.bytes ?? 0 };
  check(`D13.${id}`, `HTTP directo ${label}: media < 1 s, ninguna > 2 s, sin errores ni tiempos agotados`,
    s.mean < 1000 && s.max <= 2000 && errors === 0 && timeouts === 0,
    `media ${s.mean} · p95 ${s.p95} · máx ${s.max} ms · ${samples[0]?.bytes ?? 0} B · errores ${errors} · agotados ${timeouts}`);
  return samples[samples.length - 1]?.body ?? null;
}

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
let server = null;
let forbidden = 0;
const external = new Set();
function buildBundle(outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida: ${String(b.stderr).slice(-400)}`);
  return env;
}
async function uiRun(coachEmail) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { try { window.localStorage.setItem('genesis.preferred-locale', 'es'); } catch { /* aislado */ } });
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (FORBIDDEN.some((ref) => url.includes(ref))) { forbidden += 1; return route.abort(); }
    if (/^https?:/.test(url)) {
      const host = new URL(url).host;
      if (host !== `127.0.0.1:${PORT}` && host !== API_HOST) { external.add(host); return route.abort(); }
    }
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error).slice(0, 200)));
  const isStudio = (action) => (response) => {
    if (new URL(response.url()).pathname !== `/rest/v1/rpc/${STUDIO_RPC}`) return false;
    try { return response.request().postDataJSON()?.p_action === action; } catch { return false; }
  };
  const out = { view: [], review: [] };
  try {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.goto(`${APP}/`);
      await page.locator('input[type="email"]').first().fill(coachEmail);
      await page.locator('input[type="password"]').first().fill(password);
      await page.locator('button[type="submit"]').first().click();
      try { await page.waitForURL(/\/coach(\/|$|\?)/, { timeout: 25000 }); break; } catch { if (attempt === 3) throw new Error('no se pudo iniciar sesión con el coach de escala'); }
      await sleep(1500);
    }
    const invite = page.getByTestId('tour-invitation-dismiss');
    try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
    const view = page.locator('[data-testid="email-campaigns"][data-scope="COACH"]');
    for (let i = 0; i < UI_RUNS; i += 1) {
      const t0 = Date.now();
      const response = page.waitForResponse(isStudio('OVERVIEW'));
      await page.goto(`${APP}/coach?view=campaigns`);
      await response;
      const t1 = Date.now();
      await page.locator('[data-testid="email-campaigns"][data-state="ready"]').waitFor();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const t2 = Date.now();
      out.view.push({ total: t2 - t0, ui: t2 - t1 });
    }
    out.card = await view.evaluate((root, name) => {
      const card = [...root.querySelectorAll('[data-testid="email-campaign"]')].find((el) => el.querySelector('h4')?.textContent === name);
      const map = (list, attr) => Object.fromEntries([...list].map((li) => [li.dataset[attr], Number(li.querySelector('strong')?.textContent)]));
      return card ? { status: card.dataset.status, stats: map(card.querySelectorAll('[data-testid="email-campaign-stats"] li'), 'stat'),
        deferred: map(card.querySelectorAll('[data-testid="email-campaign-deferred"] li'), 'reason'),
        deferredLabels: [...card.querySelectorAll('[data-testid="email-campaign-deferred"] li > span')].map((el) => el.textContent.trim()),
        reasons: map(card.querySelectorAll('[data-testid="email-campaign-reasons"] li'), 'reason') } : null;
    }, SENT);
    const draftCard = view.locator('[data-testid="email-campaign"]').filter({ has: page.locator('h4', { hasText: DRAFT }) });
    for (let i = 0; i < UI_RUNS; i += 1) {
      const t0 = Date.now();
      const response = page.waitForResponse(isStudio('CAMPAIGN_AUDIENCE'));
      await draftCard.getByTestId('email-campaign-review').click();
      await response;
      const t1 = Date.now();
      const dialog = page.locator('[data-testid="email-review-dialog"][data-state="ready"]');
      await dialog.waitFor();
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const t2 = Date.now();
      out.review.push({ total: t2 - t0, ui: t2 - t1 });
      if (i === 0) {
        out.audience = await dialog.evaluate((root) => ({
          total: Number(root.querySelector('[data-testid="email-audience-total"]')?.textContent),
          eligible: Number(root.querySelector('[data-testid="email-audience-eligible"]')?.textContent),
          excluded: Number(root.querySelector('[data-testid="email-audience-excluded"]')?.textContent),
          reasons: Object.fromEntries([...root.querySelectorAll('[data-testid="email-audience-reasons"] li')].map((li) => [li.dataset.reason, Number(li.querySelector('strong')?.textContent)])),
          names: (root.textContent.match(/Atleta Escala QA/g) ?? []).length,
          listItems: root.querySelectorAll('li').length,
        }));
      }
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="email-review-dialog"][open]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    }
    await page.screenshot({ path: resolve(OUT, 'campanas-escala.png'), fullPage: false });
  } finally {
    out.errors = errors;
    await ctx.close();
  }
  return out;
}

// --------------------------------------------------------------------------------------------- recorrido
let before = null;
let settingsBefore = null;
let quotaBefore = null;
let exit = 1;
try {
  before = JSON.parse(one(SNAPSHOT_SQL));
  settingsBefore = one('select row_to_json(s)::text from private.email_settings s where id');
  quotaBefore = one(`select coalesce(json_agg(q), '[]'::json)::text from private.email_quota_usage q where scope in ('GLOBAL', 'PLATFORM')`);
  if (!settingsBefore) throw new Error('F8 no está instalada en el laboratorio');
  const settings = JSON.parse(settingsBefore);
  check('S.0', 'punto de partida: F8 instalada, procesamiento apagado, sin pausa y en simulación',
    settings.processing_enabled === false && settings.global_pause === false && settings.delivery_mode === 'sandbox',
    `procesamiento ${settings.processing_enabled} · pausa ${settings.global_pause} · ${settings.delivery_mode}`);

  let t0 = Date.now();
  const setup = committedKV(setupSql());
  report.setup = { ms: Date.now() - t0, athletes: setup.athletes, consents: setup.consents };
  const ce = setup.coach;
  const cep = setup.coachProfile;
  const coachEmail = one(`select email from auth.users where id = ${lit(ce)}::uuid`);
  check('S.data', `datos: ${SIZE} atletas con plaza e historia previa; ${CONSENTED} con permiso de ofertas de su coach`,
    setup.athletes === String(SIZE) && setup.consents === String(CONSENTED), `${setup.athletes} atletas · ${setup.consents} permisos · ${report.setup.ms} ms`);

  const act = committedKV(activationSql(ce, cep));
  report.activation = act;
  check('S.1', 'activar las 6 automatizaciones con 149 atletas con historia (inactivos según F4, S4 ya cruzado, insignias previas): el escaneo no encola nada',
    act.rulesOn === '6' && act.ruleRows === '0' && Number(act.inactive) === SIZE && Number(act.pastS4) === SIZE && Number(act.pastBadges) === SIZE
      && JSON.parse(act.scan).scanned === true,
    `reglas ${act.rulesOn} · filas ${act.ruleRows} · inactivos ${act.inactive} · S4 cruzado ${act.pastS4} · insignias ${act.pastBadges} · catálogo de zonas ${act.zoneCatalog}`);
  check('S.1t', 'tiempo del escaneo con las 6 reglas y 149 atletas (catálogo de zonas como en revisión) < 2 s, muy por debajo del minuto del disparo',
    Number(act.scanMs) < 2000, `${act.scanMs} ms`);

  lab.psqlLocal(`update auth.users set encrypted_password = extensions.crypt(${lit(password)}, extensions.gen_salt('bf')), confirmation_token = '',
    recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
    phone_change_token = '', reauthentication_token = '' where id = ${lit(ce)}::uuid;`);
  const token = await tokenFor(coachEmail);
  const saved = {};
  for (const name of [SENT, DRAFT]) {
    const r = await studio(token, 'CAMPAIGN_SAVE', { name, content: CONTENT, audience: { segment: 'ALL_ATHLETES' } });
    if (!r.ok || !r.body?.id) throw new Error(`CAMPAIGN_SAVE ${name}: ${r.status}`);
    saved[name] = r.body;
  }
  const isAudience = (body) => body?.total === SIZE && body.eligible === ELIGIBLE && body.excluded?.NO_CONSENT === SIZE - CONSENTED
    && body.excluded?.SUPPRESSED === SUPPRESSED && Object.keys(body.excluded).length === 2;
  await httpLatency('overview', 'OVERVIEW del coach (149 atletas)', token, 'OVERVIEW', {}, (b) => Array.isArray(b?.campaigns) && b.campaigns.length === 2);
  const audience = await httpLatency('audience', `CAMPAIGN_AUDIENCE de «Todos mis atletas» (${SIZE})`, token, 'CAMPAIGN_AUDIENCE', { campaign_id: saved[SENT].id }, isAudience);
  check('S.2', `audiencia agregada a escala: ${SIZE} en total, ${ELIGIBLE} elegibles; ${SIZE - CONSENTED} sin permiso del coach y ${SUPPRESSED} suprimidas; sin datos por persona`,
    isAudience(audience) && !JSON.stringify(audience).includes('@') && !JSON.stringify(audience).includes('Atleta Escala QA'),
    JSON.stringify({ total: audience?.total, eligible: audience?.eligible, excluded: audience?.excluded }));

  const pipe = committedKV(pipelineSql(ce, cep, saved[SENT].id, saved[SENT].draftVersion));
  report.pipeline = pipe;
  const expectedStatuses = [`queued:QUOTA_GLOBAL_DAILY=${DEFERRED}`, `sandbox_logged:-=${QUOTA}`, `skipped:NO_CONSENT=${SIZE - CONSENTED}`, `skipped:SUPPRESSED=${SUPPRESSED}`].join(',');
  check('S.3', `campaña a ${SIZE}: ${SIZE} filas (${ELIGIBLE} en cola y ${SIZE - ELIGIBLE} omitidas); con la cuota global a ${QUOTA}, ${QUOTA} simulados con send_id y token únicos y ${DEFERRED} en cola hasta el día siguiente con QUOTA_GLOBAL_DAILY`,
    pipe.materialized === String(SIZE) && pipe.queuedAfterMaterialize === String(ELIGIBLE) && pipe.claimed === String(QUOTA)
      && pipe.distinctSends === String(QUOTA) && pipe.tokens === String(QUOTA) && pipe.tokenRows === String(QUOTA)
      && pipe.deferred === String(DEFERRED) && pipe.deferredTomorrow === String(DEFERRED) && pipe.stopped === 'QUOTA_GLOBAL_DAILY'
      && pipe.statuses === expectedStatuses && pipe.campaignStatus === 'SENDING',
    `${pipe.statuses} · lotes ${pipe.batches} · materializar ${pipe.msMaterialize} ms · reclamar ${pipe.msClaim} ms (máx ${pipe.msClaimMax}) · liquidar ${pipe.msSettle} ms`);
  check('S.3t', 'tiempos del procesamiento a escala: materializar < 2 s y cada reclamo < 1 s',
    Number(pipe.msMaterialize) < 2000 && Number(pipe.msClaimMax) < 1000, `materializar ${pipe.msMaterialize} ms · reclamo más lento ${pipe.msClaimMax} ms`);

  const overview = await httpLatency('overview2', 'OVERVIEW del coach con la campaña procesada', token, 'OVERVIEW', {}, (b) => Array.isArray(b?.campaigns));
  const sent = overview?.campaigns?.find((c) => c.name === SENT);
  check('S.4', `el Centro de mando lo explica: ${QUOTA} simulados, ${DEFERRED} en espera con su motivo (deferredReasons) y ${SIZE - ELIGIBLE} omitidos con el suyo`,
    sent?.status === 'SENDING' && sent.stats?.sandbox_logged === QUOTA && sent.stats?.queued === DEFERRED
      && JSON.stringify(sent.deferredReasons) === JSON.stringify({ QUOTA_GLOBAL_DAILY: DEFERRED })
      && sent.skippedReasons?.NO_CONSENT === SIZE - CONSENTED && sent.skippedReasons?.SUPPRESSED === SUPPRESSED,
    JSON.stringify({ status: sent?.status, stats: sent?.stats, deferredReasons: sent?.deferredReasons, skippedReasons: sent?.skippedReasons }));

  t0 = Date.now();
  const outDir = resolve(REPO, '.lab/review-dist', 'f8-scale');
  const env = buildBundle(outDir);
  const js = readdirSync(resolve(outDir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(resolve(outDir, 'assets', f), 'utf8')).join('\n');
  check('S.K', 'paquete compilado contra el laboratorio, sin el ref de producción ni el de revisión',
    js.includes(API) && FORBIDDEN.every((ref) => !js.includes(ref)), `${Math.round((Date.now() - t0) / 1000)} s`);
  server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  const ui = await uiRun(coachEmail);
  report.ui = ui;
  const view = stats(ui.view.map((x) => x.ui));
  const review = stats(ui.review.map((x) => x.ui));
  check('S.5', `interfaz a escala: «Campañas» muestra la campaña en espera con su motivo; la revisión de un borrador a ${SIZE} muestra la audiencia agregada sin lista de personas`,
    ui.card?.status === 'SENDING' && ui.card.stats?.simulated === QUOTA && ui.card.deferred?.QUOTA_GLOBAL_DAILY === DEFERRED
      && ui.card.deferredLabels.join() === 'Cuota diaria global' && ui.audience?.total === SIZE && ui.audience.eligible === ELIGIBLE
      && ui.audience.excluded === SIZE - ELIGIBLE && ui.audience.reasons.NO_CONSENT === SIZE - CONSENTED && ui.audience.reasons.SUPPRESSED === SUPPRESSED
      && ui.audience.names === 0 && ui.audience.listItems < 20 && ui.errors.length === 0,
    JSON.stringify({ card: ui.card, audience: ui.audience, errors: ui.errors.slice(0, 2) }));
  check('S.5t', 'tiempos de interfaz (respuesta → pintado) < 2 s en cada muestra; clic → listo se informa aparte',
    view.max < 2000 && review.max < 2000,
    `«Campañas» interfaz media ${view.mean} (máx ${view.max}) ms, total media ${stats(ui.view.map((x) => x.total)).mean} ms · revisión interfaz media ${review.mean} (máx ${review.max}) ms, clic → listo media ${stats(ui.review.map((x) => x.total)).mean} ms`);
  check('EXT', 'ninguna petición a otro host que la aplicación y la API del laboratorio; ninguna a producción ni a revisión',
    external.size === 0 && forbidden === 0, `${[...external].join(', ') || 'ninguna externa'} · prohibidas ${forbidden}`);
  exit = 0;
} catch (error) {
  const lines = String(error?.stack ?? error).split('\n').map((l) => l.trim()).filter(Boolean);
  check('X', 'ejecución de la prueba de escala', false, lines.slice(0, 4).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
  if (before) {
    const r = lab.psqlLocal(`begin;
create temp table f8s_u on commit drop as select id from auth.users where email like 'f0-${TAG}-%';
create temp table f8s_c on commit drop as select id from public.coaches_profile where user_id in (select id from f8s_u);
create temp table f8s_a on commit drop as select id from public.athletes_profile where user_id in (select id from f8s_u) or coach_id in (select id from f8s_c);
create temp table f8s_k on commit drop as select id from private.email_campaigns where coach_id in (select id from f8s_c) or created_by in (select id from f8s_u);
create temp table f8s_o on commit drop as select id from private.email_outbox where recipient_id in (select id from f8s_u) or coach_id in (select id from f8s_c) or campaign_id in (select id from f8s_k);
delete from private.email_events where outbox_id in (select id from f8s_o);
delete from private.email_provider_events where outbox_id in (select id from f8s_o);
delete from private.email_unsubscribe_tokens where outbox_id in (select id from f8s_o) or user_id in (select id from f8s_u);
delete from private.email_suppressions where email_hash in (select private.genesis_email_hash(u.email) from auth.users u where u.id in (select id from f8s_u));
delete from private.email_outbox where id in (select id from f8s_o);
delete from private.email_audit where entity_id in (select id from f8s_k) or actor_id in (select id from f8s_u)
  or entity_id in (select id from private.email_rules where coach_id in (select id from f8s_c));
delete from private.email_campaigns where id in (select id from f8s_k);
delete from private.email_rules where coach_id in (select id from f8s_c);
delete from private.email_coach_consent_events where athlete_user_id in (select id from f8s_u) or coach_id in (select id from f8s_c);
delete from private.email_coach_consents where athlete_user_id in (select id from f8s_u) or coach_id in (select id from f8s_c);
delete from private.email_quota_usage where scope in (select 'COACH:' || id::text from f8s_c);
delete from private.email_quota_usage where scope in ('GLOBAL', 'PLATFORM');
insert into private.email_quota_usage select * from json_populate_recordset(null::private.email_quota_usage, ${lit(quotaBefore ?? '[]')}::json);
update private.email_settings s set processing_enabled = b.processing_enabled, global_pause = b.global_pause, delivery_mode = b.delivery_mode,
  global_daily_quota = b.global_daily_quota, global_monthly_quota = b.global_monthly_quota, owner_daily_quota = b.owner_daily_quota,
  recipient_daily_limit = b.recipient_daily_limit, recipient_weekly_limit = b.recipient_weekly_limit, batch_size = b.batch_size,
  max_attempts = b.max_attempts, lease_seconds = b.lease_seconds, idempotency_window_hours = b.idempotency_window_hours,
  updated_at = b.updated_at, updated_by = b.updated_by
from json_populate_record(null::private.email_settings, ${lit(settingsBefore ?? '{}')}::json) b where s.id and ${settingsBefore ? 'true' : 'false'};
delete from private.email_preference_events where user_id in (select id from f8s_u);
delete from private.email_preferences where user_id in (select id from f8s_u);
delete from private.discipline_training_schedules where athlete_id in (select id from f8s_a);
delete from private.coach_badge_awards where athlete_id in (select id from f8s_a);
delete from public.audit_logs where user_id in (select id from f8s_u);
delete from public.system_notifications where recipient_id in (select id from f8s_u);
delete from public.user_preferences where user_id in (select id from f8s_u);
delete from public.athlete_programs where athlete_id in (select id from f8s_a);
delete from public.athletes_profile where id in (select id from f8s_a);
delete from public.coaches_profile where id in (select id from f8s_c);
delete from public.users_master where id in (select id from f8s_u);
delete from auth.users where id in (select id from f8s_u);
commit;`, { single: false, tuples: true });
    const after = JSON.parse(one(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
    report.cleanup = { ok: r.status === 0 && diffs.length === 0, changedTables: diffs };
    check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial (todas las tablas, auth y storage), ajustes y cuotas restaurados',
      r.status === 0 && diffs.length === 0, [diffs.join(', ') || 'sin diferencias', r.status === 0 ? '' : String(r.stderr).slice(0, 300)].filter(Boolean).join(' · '));
  }
  const failed = checks.filter((c) => !c.ok);
  report.checks = checks;
  report.pass = failed.length === 0 && exit === 0;
  const file = resolve(OUT, `f8-scale-${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`F8 · escala: ${checks.length - failed.length}/${checks.length} correctas · ${file}`);
  process.exitCode = report.pass ? 0 : 1;
}

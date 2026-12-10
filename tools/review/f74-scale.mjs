// F7.4 de diciembre · Escala con 149 atletas, SOLO en el laboratorio Docker genesis-f7 (nunca revisión ni producción): la
// base bbea90c (f7-3-closed) frente a esta rama, con el mismo laboratorio, las mismas claves y el mismo navegador.
//   GENESIS_LAB=genesis-f7 node tools/review/f74-scale.mjs [--base bbea90c]
// La base se extrae con `git archive` en .lab/f74/base-src (ignorado) y se compila con las claves del laboratorio.
// Datos sintéticos f0-f74s<corrida>-*: Coach Élite con 149 atletas con plaza (Élite, Evolución e Ignición alternados: política
// B de Diego, 9 dic 2026), 24 plantillas activas (el máximo) y 30 archivadas, 4 entregas por atleta y una atleta con 168
// (24 plantillas × 7 días: caso extremo de la vitrina, que no pagina). En total, 760 entregas. Todo se borra al final y la
// base debe quedar idéntica a la instantánea inicial.
// 1. Navegador, base frente a candidata (3 recorridos por variante): peticiones al iniciar sesión en «Mi Tribu» y al abrir
//    «Hoy», el tablero de flujo, la analítica, «Mi Tribu» y una recarga; y el portal de la atleta. La candidata no añade
//    peticiones, no llama a la RPC de insignias ni descarga sus fragmentos, y no añade lecturas duplicadas.
// 2. HTTP directo (umbral de D13): COACH_OVERVIEW, COACH_RECIPIENTS (149), COACH_AWARDS (primera y última página) y
//    MY_BADGES (168): media < 1 s, ninguna muestra > 2 s, sin errores ni tiempos agotados.
// 3. Interfaz de la candidata: «Insignias» (gestor listo), «Otorgar» (lista de 149) y «Mis insignias» (168 medallas): tiempo
//    de interfaz (respuesta → pintado) < 2 s, informado aparte de clic → respuesta (que incluye descargar el fragmento perezoso).
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'bbea90c';
const RUNS = Number(process.env.F74_SCALE_RUNS ?? 3);
const HTTP_RUNS = Number(process.env.F74_HTTP_RUNS ?? 20);
const SIZE = 149;
const ACTIVE = 24;
const ARCHIVED = 30;
const PER_ATHLETE = 4;
const HEAVY_DAYS = 7;
const HEAVY = ACTIVE * HEAVY_DAYS;
const TOTAL_AWARDS = (SIZE - 1) * PER_ATHLETE + HEAVY;
const PAGE = 25;
const RUN = randomBytes(3).toString('hex');
const TAG = `f74s${RUN}`;
const OUT = resolve(REPO, '.lab/f74/scale', RUN);
mkdirSync(OUT, { recursive: true });
const k = lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const FORBIDDEN = ['kfcprkjhlcimdfcxputm', 'tmavvpogmyhecocmhrtz'];
const BADGE_RPC = 'genesis_coach_badges';
const CHUNKS = /\/assets\/(CoachBadgesManager|AwardBadgeDialog|AthleteBadges|BadgeTemplateEditor|demoBadges)-[\w-]+\.js$/;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const one = (sql) => lab.queryLocal(sql.replace(/\s+/g, ' '))[0]?.[0] ?? '';
const psql = (sql) => {
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.slice(0, 600)}`);
  return r.stdout;
};
const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(12)} ${description}${detail ? ` · ${String(detail).slice(0, 280)}` : ''}`);
};
const stats = (xs) => {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { n: 0, mean: NaN, p50: NaN, p95: NaN, max: NaN };
  const pct = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
  return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), p50: +pct(50).toFixed(1), p95: +pct(95).toFixed(1), max: +s[s.length - 1].toFixed(1) };
};
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, base: BASE, run: RUN, runs: RUNS, httpRuns: HTTP_RUNS,
  data: { athletes: SIZE, activeTemplates: ACTIVE, archivedTemplates: ARCHIVED, awards: TOTAL_AWARDS, heavyAthleteAwards: HEAVY } };

// --------------------------------------------------------------------------------------------- compilaciones
function buildBundle(cwd, outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida en ${cwd}: ${String(b.stderr).slice(-400)}`);
  return env;
}

// --------------------------------------------------------------------------------------------- datos
let before = null;
const users = {};
function seed() {
  psql(`${harness}
do $seed$
declare c uuid; a uuid; i integer;
begin
  c := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  update public.coaches_profile set full_name = 'Coach Escala QA' where user_id = c;
  for i in 1..${SIZE} loop
    a := pg_temp.f0_athlete(c, (array['ELITE', 'EVOLUCION', 'IGNICION'])[1 + (i % 3)], '${TAG}-a' || i);
    perform pg_temp.f0_seat(a);
    update public.athletes_profile set full_name = 'Atleta Escala ' || lpad(i::text, 3, '0') where id = a;
  end loop;
end $seed$;`);
  // Insignias: 24 activas, 30 archivadas; 4 entregas por atleta y 168 para la atleta a1 (la mitad sin ver).
  psql(`do $badges$
declare cp uuid; heavy uuid;
begin
  select p.id into cp from public.coaches_profile p join auth.users u on u.id = p.user_id where u.email like 'f0-${TAG}-coach-%@example.test';
  select ap.id into heavy from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like 'f0-${TAG}-a1-%@example.test';
  insert into private.coach_badge_templates (coach_id, title, description, icon, accent, created_at, updated_at)
  select cp, 'Escala activa ' || lpad(g::text, 2, '0'), 'Plantilla de escala ' || g,
    (array['MEDAL', 'TROPHY', 'STAR', 'FLAME', 'CALENDAR_CHECK', 'TARGET', 'DUMBBELL', 'SHIELD', 'HEART_HANDSHAKE', 'MOUNTAIN', 'SUNRISE', 'SPROUT'])[1 + (g % 12)],
    (array['BRAND', 'GOLD', 'EMERALD', 'SKY', 'VIOLET', 'ROSE'])[1 + (g % 6)], now() - make_interval(days => 40 - g), now() - make_interval(days => 40 - g)
  from generate_series(1, ${ACTIVE}) g;
  insert into private.coach_badge_templates (coach_id, title, icon, accent, created_at, updated_at, archived_at)
  select cp, 'Escala archivada ' || lpad(g::text, 2, '0'), 'MEDAL', 'GOLD', now() - interval '90 days', now() - make_interval(days => 60 - g), now() - make_interval(days => 60 - g)
  from generate_series(1, ${ARCHIVED}) g;
  insert into private.coach_badge_awards (template_id, issuer_coach_id, athlete_id, request_id, awarded_at, award_day, award_time_zone, title,
    description, icon, accent, issuer_name, note, seen_at)
  select t.id, cp, x.id, gen_random_uuid(), now() - make_interval(days => d, mins => x.n::integer), (now() - make_interval(days => d))::date,
    'America/Mexico_City', t.title, t.description, t.icon, t.accent, 'Coach Escala QA', case when d % 2 = 0 then 'Nota de escala ' || x.n end,
    case when d > 0 then now() end
  from (select ap.id, row_number() over (order by ap.full_name) as n from public.athletes_profile ap where ap.coach_id = cp and ap.id <> heavy) x
  cross join generate_series(0, ${PER_ATHLETE - 1}) d
  join lateral (select * from private.coach_badge_templates t where t.coach_id = cp and t.archived_at is null
                order by t.title offset ((x.n + d) % ${ACTIVE}) limit 1) t on true;
  insert into private.coach_badge_awards (template_id, issuer_coach_id, athlete_id, request_id, awarded_at, award_day, award_time_zone, title,
    description, icon, accent, issuer_name, note, seen_at)
  select t.id, cp, heavy, gen_random_uuid(), now() - make_interval(days => d, mins => t.n::integer), (now() - make_interval(days => d))::date,
    'America/Mexico_City', t.title, t.description, t.icon, t.accent, 'Coach Escala QA', 'Nota de escala', case when (d + t.n) % 2 = 0 then now() end
  from (select t.*, row_number() over (order by t.title) as n from private.coach_badge_templates t where t.coach_id = cp and t.archived_at is null) t
  cross join generate_series(0, ${HEAVY_DAYS - 1}) d;
end $badges$;`);
  for (const [key, pattern] of [['coach', 'coach'], ['athlete', 'a1']]) {
    const row = lab.queryLocal(`select id, email from auth.users where email like 'f0-${TAG}-${pattern}-%@example.test'`)[0];
    users[key] = { id: row[0], email: row[1] };
  }
  psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
    recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
    phone_change_token = '', reauthentication_token = '' where id in ('${users.coach.id}', '${users.athlete.id}');
  insert into public.user_preferences (user_id, preferred_locale) values ('${users.coach.id}', 'es'), ('${users.athlete.id}', 'es')
  on conflict (user_id) do update set preferred_locale = 'es';`);
  return JSON.parse(one(`select json_build_object(
      'athletes', (select count(*) from public.athletes_profile ap join auth.users u on u.id = ap.user_id where u.email like 'f0-${TAG}-a%'),
      'active', (select count(*) from private.coach_badge_templates t join public.coaches_profile p on p.id = t.coach_id join auth.users u on u.id = p.user_id
                 where u.email like 'f0-${TAG}-%' and t.archived_at is null),
      'archived', (select count(*) from private.coach_badge_templates t join public.coaches_profile p on p.id = t.coach_id join auth.users u on u.id = p.user_id
                   where u.email like 'f0-${TAG}-%' and t.archived_at is not null),
      'awards', (select count(*) from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id join auth.users u on u.id = ap.user_id
                 where u.email like 'f0-${TAG}-%'),
      'heavy', (select count(*) from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id where ap.user_id = '${users.athlete.id}'),
      'heavyUnseen', (select count(*) from private.coach_badge_awards a join public.athletes_profile ap on ap.id = a.athlete_id
                      where ap.user_id = '${users.athlete.id}' and a.seen_at is null))::text`));
}
function cleanup() {
  const r = lab.psqlLocal(`begin;
delete from private.coach_badge_awards where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from private.coach_badge_templates where coach_id in (select id from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from public.audit_logs where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.system_notifications where recipient_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.user_preferences where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.athlete_programs where athlete_id in (select id from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%'));
delete from public.athletes_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.coaches_profile where user_id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from public.users_master where id in (select id from auth.users where email like 'f0-${TAG}-%');
delete from auth.users where email like 'f0-${TAG}-%';
commit;`, { single: false, tuples: true });
  const after = JSON.parse(one(SNAPSHOT_SQL));
  const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
  check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial (todas las tablas, auth y storage)',
    r.status === 0 && diffs.length === 0, diffs.join(', ') || (r.status === 0 ? 'sin diferencias' : String(r.stderr).slice(0, 300)));
}

// --------------------------------------------------------------------------------------------- HTTP directo (D13)
async function tokenFor(email) {
  const response = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: k.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error(`sin token para ${email.slice(0, 16)}…`);
  return body.access_token;
}
async function httpLatency(id, label, token, action, payload, validate) {
  const call = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const t0 = performance.now();
    try {
      const r = await fetch(`${API}/rest/v1/rpc/${BADGE_RPC}`, {
        method: 'POST', signal: controller.signal,
        headers: { apikey: k.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_action: action, p_payload: payload }),
      });
      const text = await r.text();
      const ms = performance.now() - t0;
      let body = null;
      try { body = JSON.parse(text); } catch { body = null; }
      return { ms, ok: r.ok && validate(body), timeout: false, bytes: text.length, body };
    } catch (error) {
      return { ms: performance.now() - t0, ok: false, timeout: error.name === 'AbortError', bytes: 0 };
    } finally {
      clearTimeout(timer);
    }
  };
  for (let i = 0; i < 3; i += 1) await call();
  const samples = [];
  for (let i = 0; i < HTTP_RUNS; i += 1) samples.push(await call());
  const s = stats(samples.map((x) => x.ms));
  const errors = samples.filter((x) => !x.ok && !x.timeout).length;
  const timeouts = samples.filter((x) => x.timeout).length;
  (report.http ||= {})[id] = { action, payload, ...s, errors, timeouts, bytes: samples[0]?.bytes ?? 0 };
  check(`D13.${id}`, `HTTP directo ${label}: media < 1 s, ninguna > 2 s, sin errores ni tiempos agotados`,
    s.mean < 1000 && s.max <= 2000 && errors === 0 && timeouts === 0,
    `media ${s.mean} · p95 ${s.p95} · máx ${s.max} ms · ${samples[0]?.bytes ?? 0} B · errores ${errors} · agotados ${timeouts}`);
}

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
let forbidden = 0;
const servers = [];
async function serve(outDir, port, env) {
  const server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock', '--outDir', outDir], { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push(server);
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${port}`)).ok) return `http://127.0.0.1:${port}`; } catch { /* arrancando */ }
    if (server.exitCode !== null) break;
    await sleep(300);
  }
  throw new Error(`vite preview no respondió en ${port} (salida ${server.exitCode}): ${log.slice(-800)}`);
}
const keyOf = (r) => `${r.method} ${r.path}${r.search} ${r.body}`;
const isBadge = (r) => r.path === `/rest/v1/rpc/${BADGE_RPC}`;
async function phaseSummary(list, chunks) {
  let bytes = 0;
  for (const r of list) bytes += (await r.request.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize;
  const counts = new Map();
  for (const r of list) counts.set(keyOf(r), (counts.get(keyOf(r)) ?? 0) + 1);
  return {
    requests: list.length, bytes,
    badgeCalls: list.filter(isBadge).map((r) => { try { return JSON.parse(r.body).p_action; } catch { return '?'; } }),
    badgeChunks: chunks,
    duplicates: [...counts.entries()].filter(([, n]) => n > 1).map(([key, n]) => `${n}× ${key.slice(0, 90)}`),
    endpoints: [...new Set(list.map((r) => r.path.replace('/rest/v1/', '').replace('/auth/v1/', 'auth:')))].sort(),
  };
}
async function openPage() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'America/Mexico_City', reducedMotion: 'reduce' });
  await context.addInitScript(() => window.localStorage.setItem('genesis.preferred-locale', 'es'));
  await context.route('**/*', (route) => {
    if (FORBIDDEN.some((ref) => route.request().url().includes(ref))) { forbidden += 1; return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const requests = [];
  const chunks = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (CHUNKS.test(url.pathname)) chunks.push({ at: requests.length, name: url.pathname.split('/').pop().replace(/-[\w-]+\.js$/, '') });
    if (url.host !== API_HOST || url.pathname.startsWith('/realtime/')) return;
    requests.push({ method: r.method(), path: url.pathname, search: url.search, body: r.postData() || '', request: r });
  });
  const mark = () => ({ requests: requests.length, chunks: chunks.length });
  const since = (m) => phaseSummary(requests.slice(m.requests), chunks.slice(m.chunks).map((c) => c.name));
  return { context, page, errors, mark, since };
}
const idle = (page) => page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
async function dismissInvite(page) {
  const invite = page.getByTestId('tour-invitation-dismiss');
  try { await invite.waitFor({ state: 'visible', timeout: 2500 }); await invite.click(); } catch { /* sin invitación */ }
}
async function login(page, email, landing) {
  await page.goto(`${page.app}/`);
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(landing);
}
const nav = (page, name) => page.locator('nav').getByRole('button', { name: new RegExp(`^\\s*${name}\\s*$`) }).first().click();
const badgeResponse = (page, action) => page.waitForResponse((r) => new URL(r.url()).pathname === `/rest/v1/rpc/${BADGE_RPC}` && (r.request().postData() || '').includes(`"${action}"`));

async function coachSession(app, variant, run) {
  const { context, page, errors, mark, since } = await openPage();
  page.app = app;
  const out = { variant, run };
  try {
    let m = mark();
    await login(page, users.coach.email, /\/coach/);
    await page.locator('[data-testid="coach-seat-usage"]').waitFor();
    await idle(page);
    out.load = await since(m);
    await dismissInvite(page);

    m = mark();
    await nav(page, 'Hoy');
    await page.locator('[data-testid="triage-card"]').first().waitFor();
    await idle(page);
    out.today = await since(m);

    m = mark();
    await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
    await page.locator('[data-testid="flow-board"]').waitFor();
    await idle(page);
    out.board = await since(m);

    m = mark();
    await nav(page, 'Embudos y cohortes');
    await page.locator('[data-testid="ca-readout"], [data-testid="ca-funnel"], [data-testid="ca-funnel-empty"]').first().waitFor();
    await idle(page);
    out.analytics = await since(m);

    m = mark();
    await nav(page, 'Mi Tribu');
    await page.locator('[data-testid="coach-seat-usage"]').waitFor();
    await idle(page);
    out.roster = await since(m);

    m = mark();
    await page.reload();
    await page.locator('[data-testid="coach-seat-usage"]').waitFor();
    await idle(page);
    out.reload = await since(m);
    await dismissInvite(page);

    if (variant === 'candidata') {
      // «Insignias»: clic → respuesta COACH_OVERVIEW → gestor listo con las 24 activas.
      m = mark();
      const t0 = Date.now();
      const overview = badgeResponse(page, 'COACH_OVERVIEW');
      await nav(page, 'Insignias');
      await overview;
      const tResp = Date.now();
      await page.locator('[data-testid="badges-manager"][data-state="ready"]').waitFor();
      await page.locator('[data-testid="badge-template"]').nth(ACTIVE - 1).waitFor();
      const tReady = Date.now();
      await idle(page);
      out.badges = { ...(await since(m)), totalMs: tReady - t0, serverMs: tResp - t0, uiMs: tReady - tResp,
        templates: await page.getByTestId('badge-template').count() };

      // «Otorgar»: clic → COACH_RECIPIENTS → lista con los 149.
      m = mark();
      const r0 = Date.now();
      const recipients = badgeResponse(page, 'COACH_RECIPIENTS');
      await page.getByTestId('badges-award-open').click();
      await recipients;
      const rResp = Date.now();
      await page.locator('[data-testid="award-recipient"] option:not([value=""])').nth(SIZE - 1).waitFor({ state: 'attached' });
      const rReady = Date.now();
      await idle(page);
      const options = await page.locator('[data-testid="award-recipient"] option:not([value=""])').evaluateAll((els) => ({
        total: els.length, eligible: els.filter((el) => !el.disabled).length }));
      out.recipients = { ...(await since(m)), totalMs: rReady - r0, serverMs: rResp - r0, uiMs: rReady - rResp, ...options };
      await page.keyboard.press('Escape');
    }
  } catch (error) {
    out.error = String(error.message).split('\n')[0];
    await page.screenshot({ path: resolve(OUT, `coach-${variant}-${run}-error.png`), fullPage: true }).catch(() => {});
  } finally {
    out.pageErrors = errors;
    await context.close();
  }
  return out;
}

async function athleteSession(app, variant, run) {
  const { context, page, errors, mark, since } = await openPage();
  page.app = app;
  const out = { variant, run };
  try {
    const m = mark();
    await login(page, users.athlete.email, /\/client(\/|$|\?)/);
    await page.locator('[data-tour="app-chat"]').first().waitFor();
    await idle(page);
    out.portal = await since(m);
    await dismissInvite(page);
    if (variant === 'candidata') {
      const s = mark();
      const t0 = Date.now();
      const mine = badgeResponse(page, 'MY_BADGES');
      await page.locator('[data-tour="app-badges"]').first().click();
      await mine;
      const tResp = Date.now();
      await page.locator('[data-testid="my-badges"][data-state="ready"]').waitFor();
      await page.getByTestId('my-badge').nth(HEAVY - 1).waitFor();
      const tReady = Date.now();
      await idle(page);
      out.showcase = { ...(await since(s)), totalMs: tReady - t0, serverMs: tResp - t0, uiMs: tReady - tResp,
        badges: await page.getByTestId('my-badge').count(),
        unseen: await page.getByTestId('my-badge').filter({ has: page.getByTestId('my-badge-new') }).count() };
    }
  } catch (error) {
    out.error = String(error.message).split('\n')[0];
    await page.screenshot({ path: resolve(OUT, `athlete-${variant}-${run}-error.png`), fullPage: true }).catch(() => {});
  } finally {
    out.pageErrors = errors;
    await context.close();
  }
  return out;
}

// --------------------------------------------------------------------------------------------- ejecución
let exit = 1;
try {
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  console.log(`F7.4 · escala con ${SIZE} atletas en ${lab.F0_LAB.id} · base ${BASE} frente a ${report.head.slice(0, 7)}${report.dirty ? ' + cambios' : ''} (${RUN})`);
  if (Number(one(`select count(*) from auth.users where email like 'f0-%@example.test'`)) !== 0) throw new Error('hay cuentas f0-* de otra corrida');
  const baseDir = resolve(REPO, '.lab/f74/base-src');
  rmSync(baseDir, { recursive: true, force: true });
  mkdirSync(baseDir, { recursive: true });
  const archive = spawnSync('git', ['archive', '--format=tar', BASE], { cwd: REPO, maxBuffer: 512 * 1024 * 1024 });
  if (archive.status !== 0) throw new Error('git archive falló');
  // Ruta relativa: el tar de Git para Windows interpreta «C:» como un host remoto.
  const untar = spawnSync('tar', ['-x', '-C', '.lab/f74/base-src'], { cwd: REPO, input: archive.stdout, maxBuffer: 512 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`tar falló: ${String(untar.stderr).slice(0, 200)}`);
  const baseOut = resolve(REPO, '.lab/review-dist/f74-scale-base');
  const candOut = resolve(REPO, '.lab/review-dist/f74-scale-cand');
  const env = buildBundle(baseDir, baseOut);
  buildBundle(REPO, candOut);
  const deps = spawnSync('git', ['diff', '--name-only', BASE, 'HEAD', '--', 'package.json', 'package-lock.json'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  check('DEPS', 'sin dependencias nuevas (package.json y package-lock.json iguales a la base)', deps === '', deps || 'sin cambios');

  before = JSON.parse(one(SNAPSHOT_SQL));
  const t0 = Date.now();
  const seeded = seed();
  report.seeded = seeded;
  check('SEED', `datos de escala: ${SIZE} atletas, ${ACTIVE} activas y ${ARCHIVED} archivadas, ${TOTAL_AWARDS} entregas (${HEAVY} de la atleta del caso extremo)`,
    seeded.athletes === SIZE && seeded.active === ACTIVE && seeded.archived === ARCHIVED && seeded.awards === TOTAL_AWARDS && seeded.heavy === HEAVY,
    `${JSON.stringify(seeded)} en ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // HTTP directo con la sesión del coach y de la atleta.
  const coachToken = await tokenFor(users.coach.email);
  const athleteToken = await tokenFor(users.athlete.email);
  const lastPage = Math.floor((TOTAL_AWARDS - 1) / PAGE);
  await httpLatency('overview', `COACH_OVERVIEW (${ACTIVE} activas, ${ARCHIVED} archivadas, 10 recientes)`, coachToken, 'COACH_OVERVIEW', {},
    (b) => b?.templates?.length === ACTIVE && b?.archived?.length === ARCHIVED && b?.recent?.length === 10);
  await httpLatency('recipients', `COACH_RECIPIENTS (${SIZE} atletas, todos elegibles)`, coachToken, 'COACH_RECIPIENTS', {},
    (b) => b?.items?.length === SIZE && b.items.every((item) => item.eligible));
  await httpLatency('awards0', `COACH_AWARDS página 0 (${PAGE} de ${TOTAL_AWARDS})`, coachToken, 'COACH_AWARDS', { page: 0 },
    (b) => b?.items?.length === PAGE && b?.total === TOTAL_AWARDS);
  await httpLatency('awardsLast', `COACH_AWARDS última página (${lastPage})`, coachToken, 'COACH_AWARDS', { page: lastPage },
    (b) => b?.items?.length === TOTAL_AWARDS - lastPage * PAGE && b?.total === TOTAL_AWARDS);
  await httpLatency('mine', `MY_BADGES (${HEAVY} entregas de una atleta)`, athleteToken, 'MY_BADGES', {},
    (b) => b?.coach?.length === HEAVY);

  const baseApp = await serve(baseOut, 5322, env);
  const candApp = await serve(candOut, 5323, env);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  report.coach = { base: [], candidate: [] };
  report.athlete = { base: [], candidate: [] };
  for (let run = 0; run < RUNS; run += 1) {
    report.coach.base.push(await coachSession(baseApp, 'base', run));
    report.coach.candidate.push(await coachSession(candApp, 'candidata', run));
    report.athlete.base.push(await athleteSession(baseApp, 'base', run));
    report.athlete.candidate.push(await athleteSession(candApp, 'candidata', run));
  }

  // ------------------------------------------------------------------------------------------- comprobaciones
  const all = [...report.coach.base, ...report.coach.candidate, ...report.athlete.base, ...report.athlete.candidate];
  const failed = all.filter((r) => r.error || r.pageErrors.length);
  check('RUN', `${RUNS} recorridos por variante (coach y atleta) sin excepciones ni errores de página`, failed.length === 0,
    failed.map((r) => `${r.variant}#${r.run}: ${r.error ?? r.pageErrors[0]}`).join(' | '));
  const phases = { load: 'inicio de sesión («Mi Tribu»)', today: '«Hoy»', board: 'tablero de flujo', analytics: 'analítica', roster: '«Mi Tribu»', reload: 'recarga' };
  const per = (list, phase, fn) => list.map((r) => (r[phase] ? fn(r[phase]) : '—'));
  for (const [phase, label] of Object.entries(phases)) {
    const [b, c] = [report.coach.base, report.coach.candidate];
    const zero = [...b, ...c].every((r) => r[phase] && r[phase].badgeCalls.length === 0 && r[phase].badgeChunks.length === 0);
    const counts = `peticiones base ${per(b, phase, (x) => x.requests).join('/')} → candidata ${per(c, phase, (x) => x.requests).join('/')}`;
    check(`REQ.${phase}`, `${label} con ${SIZE} atletas: la candidata no añade peticiones, ni llamadas a la RPC de insignias ni sus fragmentos`,
      zero && c.every((r, i) => r[phase] && b[i]?.[phase] && r[phase].requests <= b[i][phase].requests), counts);
    const dupB = [...new Set(b.flatMap((r) => r[phase]?.duplicates ?? []))];
    const dupC = [...new Set(c.flatMap((r) => r[phase]?.duplicates ?? []))];
    check(`D11.${phase}`, `${label}: la candidata no añade lecturas duplicadas`, dupC.every((d) => dupB.includes(d)),
      `base ${dupB.join(' ; ') || 'ninguna'} · candidata ${dupC.join(' ; ') || 'ninguna'}`);
  }
  {
    const [b, c] = [report.athlete.base, report.athlete.candidate];
    const zero = [...b, ...c].every((r) => r.portal && r.portal.badgeCalls.length === 0 && r.portal.badgeChunks.length === 0);
    check('REQ.portal', `portal de la atleta (${HEAVY} entregas): la candidata no añade peticiones, ni llamadas a la RPC de insignias ni sus fragmentos`,
      zero && c.every((r, i) => r.portal && b[i]?.portal && r.portal.requests <= b[i].portal.requests),
      `peticiones base ${per(b, 'portal', (x) => x.requests).join('/')} → candidata ${per(c, 'portal', (x) => x.requests).join('/')}`);
    const dupB = [...new Set(b.flatMap((r) => r.portal?.duplicates ?? []))];
    const dupC = [...new Set(c.flatMap((r) => r.portal?.duplicates ?? []))];
    check('D11.portal', 'portal de la atleta: la candidata no añade lecturas duplicadas', dupC.every((d) => dupB.includes(d)),
      `base ${dupB.join(' ; ') || 'ninguna'} · candidata ${dupC.join(' ; ') || 'ninguna'}`);
  }
  const c = report.coach.candidate;
  const a = report.athlete.candidate;
  check('OPEN.badges', `«Insignias» con ${SIZE} atletas: una sola lectura (COACH_OVERVIEW), su fragmento y las ${ACTIVE} activas pintadas`,
    c.every((r) => r.badges && r.badges.badgeCalls.join(',') === 'COACH_OVERVIEW' && r.badges.badgeChunks.includes('CoachBadgesManager') && r.badges.templates === ACTIVE),
    c.map((r) => (r.badges ? `${r.badges.badgeCalls.join(',')} · ${r.badges.templates} · ${r.badges.requests} peticiones` : '—')).join(' | '));
  check('OPEN.recipients', `«Otorgar»: una sola lectura (COACH_RECIPIENTS) y los ${SIZE} atletas en la lista, todos elegibles (política B)`,
    c.every((r) => r.recipients && r.recipients.badgeCalls.join(',') === 'COACH_RECIPIENTS' && r.recipients.total === SIZE && r.recipients.eligible === SIZE),
    c.map((r) => (r.recipients ? `${r.recipients.badgeCalls.join(',')} · ${r.recipients.total}/${r.recipients.eligible}` : '—')).join(' | '));
  check('OPEN.showcase', `«Mis insignias»: una sola lectura (MY_BADGES) y las ${HEAVY} medallas pintadas, con las no vistas marcadas`,
    a.every((r) => r.showcase && r.showcase.badgeCalls.join(',') === 'MY_BADGES' && r.showcase.badges === HEAVY && r.showcase.unseen === report.seeded.heavyUnseen),
    a.map((r) => (r.showcase ? `${r.showcase.badgeCalls.join(',')} · ${r.showcase.badges} · nuevas ${r.showcase.unseen}` : '—')).join(' | '));
  for (const [id, list, key, label] of [['UI.badges', c, 'badges', '«Insignias»'], ['UI.recipients', c, 'recipients', '«Otorgar»'], ['UI.showcase', a, 'showcase', '«Mis insignias»']]) {
    const ui = stats(list.map((r) => r[key]?.uiMs));
    const total = stats(list.map((r) => r[key]?.totalMs));
    const response = stats(list.map((r) => r[key]?.serverMs));
    (report.ui ||= {})[key] = { ui, total, clickToResponse: response };
    check(id, `${label}: tiempo de interfaz (respuesta → pintado) < 2 s, informado aparte de la red`, ui.n === RUNS && ui.max < 2000,
      `interfaz media ${ui.mean} ms (máx ${ui.max}) · clic → respuesta (con la descarga del fragmento perezoso) media ${response.mean} ms · clic → listo media ${total.mean} ms (máx ${total.max})`);
  }
  exit = 0;
} catch (error) {
  check('X', 'ejecución', false, String(error?.stack ?? error).split('\n').slice(0, 3).join(' · '));
} finally {
  await browser?.close().catch(() => {});
  for (const server of servers) server.kill();
  if (before) { try { cleanup(); } catch (error) { check('CLEAN', 'limpieza', false, error.message); } }
  check('PROD', 'ninguna petición a producción ni a revisión', forbidden === 0, `${forbidden}`);
  report.checks = results;
  report.pass = exit === 0 && results.every((r) => r.ok);
  const clean = JSON.parse(JSON.stringify(report, (key, value) => (key === 'request' || key === 'body' ? undefined : value)));
  const file = resolve(OUT, `f74-scale-${RUN}.json`);
  writeFileSync(file, `${JSON.stringify(clean, null, 2)}\n`);
  console.log(`F7.4 · escala: ${results.filter((r) => r.ok).length}/${results.length} correctas · ${file}`);
  process.exit(report.pass ? 0 : 1);
}

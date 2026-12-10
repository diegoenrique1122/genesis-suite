// F7.1 · Escala 105 y 149 atletas en el laboratorio Docker genesis-f6 (entorno aislado; nunca revisión ni producción):
// peticiones ANTES (línea base 981e8e8) y DESPUÉS (esta rama) al abrir «Hoy», buscar un atleta y cambiar de vista; lecturas
// duplicadas (D11); D13 por HTTP directo (media < 1 s, ninguna muestra > 2 s, cero errores o tiempos agotados) y, aparte, el
// tiempo de interfaz; tamaño total del paquete y JS inicial medidos igual en las dos compilaciones.
//   GENESIS_LAB=genesis-f6 node tools/review/f71-scale-requests.mjs [--base 981e8e8]
// La línea base se extrae con `git archive` en .lab/f71/base-src (ignorado) y se compila con las mismas claves del laboratorio.
// Datos: coach Élite f0-f71s<corrida>-coach con atletas del arnés F0 con plaza (objetivo heredado ambiguo → una tarjeta abierta
// por atleta, páginas de 25); se borran al final y la base debe quedar idéntica a la instantánea inicial.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f6') throw new Error('usa GENESIS_LAB=genesis-f6');
const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : '981e8e8';
const RUNS = Number(process.env.F71_SCALE_RUNS ?? 3);
const HTTP_RUNS = Number(process.env.F71_HTTP_RUNS ?? 20);
const OUT = resolve(REPO, '.lab/f71/scale');
mkdirSync(OUT, { recursive: true });
const k = lab.localKeys();
const API = k.apiUrl;
const API_HOST = new URL(API).host;
const TAG = `f71s${randomBytes(3).toString('hex')}`;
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
  results.push({ id, description, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(8)} ${description}${detail ? ` · ${String(detail).slice(0, 240)}` : ''}`);
};
const stats = (xs) => {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { n: 0, mean: NaN, p50: NaN, p95: NaN, max: NaN };
  const pct = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
  return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), p50: +pct(50).toFixed(1), p95: +pct(95).toFixed(1), max: +s[s.length - 1].toFixed(1) };
};
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, base: BASE, tag: TAG, runs: RUNS, httpRuns: HTTP_RUNS, sizes: {}, build: {} };

// --------------------------------------------------------------------------------------------- compilaciones
function buildBundle(cwd, outDir) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
  env.VITE_SUPABASE_URL = API;
  env.VITE_SUPABASE_ANON_KEY = k.anonKey;
  const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (b.status !== 0) throw new Error(`compilación fallida en ${cwd}: ${b.stderr.slice(-400)}`);
  return env;
}
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
function measureBuild(outDir) {
  const files = walk(outDir);
  const total = files.reduce((a, f) => a + statSync(f).size, 0);
  const js = files.filter((f) => f.endsWith('.js'));
  const css = files.filter((f) => f.endsWith('.css'));
  const html = readFileSync(join(outDir, 'index.html'), 'utf8');
  const initial = [...new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[\w.-]+\.js)"/g)].map((m) => m[1]))];
  const initialBytes = initial.reduce((a, f) => a + statSync(join(outDir, f)).size, 0);
  const initialGzip = initial.reduce((a, f) => a + gzipSync(readFileSync(join(outDir, f))).length, 0);
  return {
    totalBytes: total, files: files.length, jsBytes: js.reduce((a, f) => a + statSync(f).size, 0), jsFiles: js.length,
    cssBytes: css.reduce((a, f) => a + statSync(f).size, 0), cssGzip: css.reduce((a, f) => a + gzipSync(readFileSync(f)).length, 0),
    initialJs: initial, initialJsBytes: initialBytes, initialJsGzip: initialGzip,
  };
}

// --------------------------------------------------------------------------------------------- datos
let before = null;
let coach = null;
function seed(from, to) {
  psql(`${harness}
do $seed$
declare c uuid; a uuid; i integer;
begin
  select u.id into c from auth.users u where u.email like 'f0-${TAG}-coach-%@example.test';
  if c is null then c := pg_temp.f0_coach('ELITE', '${TAG}-coach'); end if;
  for i in ${from}..${to} loop
    a := pg_temp.f0_athlete(c, 'ELITE', '${TAG}-a' || i);
    perform pg_temp.f0_seat(a);
    if i = 7 then update public.athletes_profile set full_name = 'Lucía Ñúñez ${TAG}' where id = a; end if;
  end loop;
end $seed$;`);
}
function prepareCoach() {
  // queryLocal ya separa las columnas por «|»: fila = [id, email].
  coach = lab.queryLocal(`select id, email from auth.users where email like 'f0-${TAG}-coach-%@example.test'`)[0];
  psql(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')), confirmation_token = '',
    recovery_token = '', email_change_token_new = '', email_change = '', email_change_token_current = '', phone_change = '',
    phone_change_token = '', reauthentication_token = '' where id = '${coach[0]}';
  insert into public.user_preferences (user_id, preferred_locale) values ('${coach[0]}', 'es') on conflict (user_id) do update set preferred_locale = 'es';`);
}
function cleanup() {
  const users = lab.queryLocal(`select id from auth.users where email like 'f0-${TAG}-%@example.test'`).map((r) => `'${r[0]}'`).join(', ');
  if (users) {
    const r = lab.psqlLocal(`begin;
alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
delete from public.chat_messages where sender_id in (${users}) or recipient_id in (${users});
alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
delete from public.system_notifications where recipient_id in (${users});
delete from public.audit_logs where user_id in (${users});
delete from public.user_preferences where user_id in (${users});
delete from public.athletes_profile where user_id in (${users});
delete from public.coaches_profile where user_id in (${users});
delete from public.users_master where id in (${users});
delete from auth.users where id in (${users});
commit;`, { single: false, tuples: true });
    if (r.status !== 0) throw new Error(`limpieza: ${r.stderr.slice(0, 300)}`);
  }
  const after = JSON.parse(one(SNAPSHOT_SQL));
  const diffs = Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name]));
  check('CLEAN', 'limpieza: solo datos QA de la corrida; base idéntica a la instantánea inicial', diffs.length === 0, diffs.join(', ') || 'sin diferencias');
}

// --------------------------------------------------------------------------------------------- D13 por HTTP directo
async function httpLatency(size) {
  const token = await (await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: k.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: coach[1], password }),
  })).json();
  if (!token.access_token) throw new Error('sin token del coach de escala');
  const call = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const t0 = performance.now();
    try {
      const r = await fetch(`${API}/rest/v1/rpc/genesis_coach_triage`, {
        method: 'POST', signal: controller.signal,
        headers: { apikey: k.anonKey, Authorization: `Bearer ${token.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_action: 'READ', p_payload: {} }),
      });
      const body = await r.json().catch(() => null);
      return { ms: performance.now() - t0, ok: r.ok && Array.isArray(body?.cards), timeout: false, total: body?.totals?.OPEN ?? null };
    } catch (error) {
      return { ms: performance.now() - t0, ok: false, timeout: error.name === 'AbortError' };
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
  report.sizes[size].http = { ...s, errors, timeouts, openTotal: samples[0]?.total };
  check(`D13.${size}`, `HTTP directo «Hoy» READ con ${size} atletas: media < 1 s, ninguna > 2 s, sin errores ni tiempos agotados`,
    s.mean < 1000 && s.max <= 2000 && errors === 0 && timeouts === 0, `media ${s.mean} · p95 ${s.p95} · máx ${s.max} ms · errores ${errors} · agotados ${timeouts} · abiertas ${samples[0]?.total}`);
}

// --------------------------------------------------------------------------------------------- navegador
let browser = null;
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
  throw new Error(`vite preview no respondió en ${port} (salida ${server.exitCode}): ${log.slice(-1200)}`);
}
const keyOf = (r) => `${r.method} ${r.path}${r.search} ${r.body}`;
// Diagnóstico de concurrencia (2026-12-07): cuántas lecturas READ de la bandeja están en vuelo a la vez (inicio de la petición →
// fin de la respuesta o fallo). Una sola pestaña del coach nunca debería superponer dos.
const isTriageRead = (r) => /genesis_coach_triage/.test(r.path) && /"READ"/.test(r.body);
function maxInFlight(list) {
  const events = list.flatMap((r) => [[r.t0, 1], [r.t1 ?? Number.POSITIVE_INFINITY, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let max = 0;
  for (const [, delta] of events) { current += delta; max = Math.max(max, current); }
  return max;
}
async function phaseSummary(list) {
  let bytes = 0;
  for (const r of list) bytes += (await r.request.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize;
  const counts = new Map();
  for (const r of list) counts.set(keyOf(r), (counts.get(keyOf(r)) ?? 0) + 1);
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([key, n]) => `${n}× ${key.slice(0, 90)}`);
  return { requests: list.length,
    triageReads: list.filter(isTriageRead).length, triageMaxInFlight: maxInFlight(list.filter(isTriageRead)), maxInFlight: maxInFlight(list), bytes, duplicates,
    endpoints: [...new Set(list.map((r) => r.path.replace('/rest/v1/', '').replace('/auth/v1/', 'auth:')))].sort() };
}

async function measure(app, variant, run) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'America/Bogota', reducedMotion: 'reduce' });
  await context.addInitScript(() => window.localStorage.setItem('genesis.preferred-locale', 'es'));
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const requests = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 160)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.host !== API_HOST || url.pathname.startsWith('/realtime/')) return;
    requests.push({ method: r.method(), path: url.pathname, search: url.search, body: r.postData() || '', request: r, t0: Date.now(), t1: null });
  });
  const finished = (r) => { const entry = requests.find((x) => x.request === r); if (entry && entry.t1 === null) entry.t1 = Date.now(); };
  page.on('requestfinished', finished);
  page.on('requestfailed', finished);
  const mark = () => requests.length;
  const out = { variant, run };
  try {
    await page.goto(`${app}/`);
    await page.locator('input[type="email"]').first().fill(coach[1]);
    await page.locator('input[type="password"]').first().fill(password);
    let m = mark();
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(/\/coach/);
    await page.locator('[data-testid="coach-seat-usage"]').waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
    out.load = await phaseSummary(requests.slice(m));

    // Abrir «Hoy»: peticiones, tiempo del servidor y de interfaz.
    m = mark();
    const t0 = Date.now();
    const read = page.waitForResponse((r) => r.url().includes('/rpc/genesis_coach_triage') && /"READ"/.test(r.request().postData() || ''));
    await page.locator('nav').getByRole('button', { name: /^\s*Hoy\s*$/ }).first().click();
    await read;
    const tRead = Date.now();
    await page.locator('[data-testid="triage-card"]').first().waitFor();
    const tCards = Date.now();
    await page.waitForLoadState('networkidle').catch(() => {});
    out.today = { ...(await phaseSummary(requests.slice(m))), totalMs: tCards - t0, serverMs: tRead - t0, uiMs: tCards - tRead };

    // Buscar un atleta: antes, el buscador de «Hoy» (servidor); después, la paleta (sin peticiones) y el mismo buscador.
    if (variant === 'candidata') {
      m = mark();
      const s0 = Date.now();
      await page.keyboard.press('Control+k');
      await page.locator('[data-testid="command-palette-input"]').fill('nunez');
      await page.locator('[data-testid="command-palette"] [role="option"]').first().waitFor();
      out.searchMs = Date.now() - s0;
      await page.waitForTimeout(400);
      out.search = await phaseSummary(requests.slice(m));
      out.searchHits = await page.locator('[data-testid="command-palette"] [role="option"]').count();
      await page.keyboard.press('Escape');
    }
    m = mark();
    const q0 = Date.now();
    const searched = page.waitForResponse((r) => r.url().includes('/rpc/genesis_coach_triage') && /"search":"Ñúñez"/.test(r.request().postData() || ''));
    await page.locator('[data-testid="coach-triage"] input[type="search"]').fill('Ñúñez');
    await page.locator('[data-testid="coach-triage"] form[role="search"] button[type="submit"]').click();
    await searched;
    await page.locator('[data-testid="triage-card"]').first().waitFor();
    out.searchTodayMs = Date.now() - q0;
    await page.waitForLoadState('networkidle').catch(() => {});
    out.searchToday = await phaseSummary(requests.slice(m));

    // Cambiar de vista: Mi Tribu → Seguimiento → Hoy (y, después, lista → tablero).
    m = mark();
    for (const name of ['Mi Tribu', 'Seguimiento', 'Hoy']) {
      await page.locator('nav').getByRole('button', { name: new RegExp(`^\\s*${name}\\s*$`) }).first().click();
      await page.waitForTimeout(250);
    }
    await page.locator('[data-testid="triage-card"]').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
    out.switch = await phaseSummary(requests.slice(m));

    // Recarga con la sesión ya abierta (el caso de D11: «cada carga»): cada lectura de rol, marca e idioma una sola vez.
    m = mark();
    // Una base anterior a F7.1 vuelve a la vista por defecto (Mi Tribu); la candidata conserva ?view=today y vuelve a «Hoy» (lee
    // la bandeja). F7.3: una base posterior a F7.1 (--base 6de61e4) también conserva la vista, así que en la base vale cualquiera.
    await page.reload();
    await page.locator('nav').getByRole('button', { name: /^\s*Hoy\s*$/ }).first().waitFor();
    if (variant === 'candidata') await page.locator('[data-testid="triage-card"]').first().waitFor();
    else await page.locator('[data-testid="coach-seat-usage"], [data-testid="triage-card"]').first().waitFor();
    await page.waitForLoadState('networkidle').catch(() => {});
    out.reload = { ...(await phaseSummary(requests.slice(m))), url: new URL(page.url()).search };
    if (variant === 'candidata') {
      m = mark();
      await page.locator('[data-testid="triage-layout"] button[data-layout="board"]').click();
      await page.locator('[data-testid="flow-board"]').waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
      out.board = { ...(await phaseSummary(requests.slice(m))), items: await page.locator('[data-testid="flow-item"]').count(),
        complete: await page.locator('[data-testid="flow-board-coverage"]').getAttribute('data-complete') };
    }
  } catch (error) {
    out.error = String(error.message).split('\n')[0];
    await page.screenshot({ path: resolve(OUT, `${variant}-${run}-error.png`), fullPage: true }).catch(() => {});
  } finally {
    out.pageErrors = errors;
    out.session = { requests: requests.length, triageReads: requests.filter(isTriageRead).length, triageMaxInFlight: maxInFlight(requests.filter(isTriageRead)) };
    await context.close();
  }
  return out;
}

// --------------------------------------------------------------------------------------------- ejecución
let exit = 1;
try {
  console.log(`F7.1 · escala 105/149 en ${lab.F0_LAB.id} · base ${BASE} frente a ${spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim()} (${TAG})`);
  if (Number(one(`select count(*) from auth.users where email like 'f0-f71s%@example.test'`)) !== 0) throw new Error('hay cuentas f0-f71s* de una corrida anterior');
  // Línea base con git archive (sin tocar ninguna otra copia de trabajo).
  const baseDir = resolve(REPO, '.lab/f71/base-src');
  rmSync(baseDir, { recursive: true, force: true });
  mkdirSync(baseDir, { recursive: true });
  const archive = spawnSync('git', ['archive', '--format=tar', BASE], { cwd: REPO, maxBuffer: 512 * 1024 * 1024 });
  if (archive.status !== 0) throw new Error('git archive falló');
  // Ruta relativa: el tar de Git para Windows interpreta «C:» como un host remoto.
  const untar = spawnSync('tar', ['-x', '-C', '.lab/f71/base-src'], { cwd: REPO, input: archive.stdout, maxBuffer: 512 * 1024 * 1024 });
  if (untar.status !== 0) throw new Error(`tar falló: ${String(untar.stderr).slice(0, 200)}`);
  const baseOut = resolve(REPO, '.lab/review-dist/f71-scale-base');
  const candOut = resolve(REPO, '.lab/review-dist/f71-scale-cand');
  const env = buildBundle(baseDir, baseOut);
  buildBundle(REPO, candOut);
  report.head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  report.dirty = Boolean(spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: REPO, encoding: 'utf8' }).stdout.trim());
  report.build.base = measureBuild(baseOut);
  report.build.candidate = measureBuild(candOut);
  const b0 = report.build.base;
  const b1 = report.build.candidate;
  console.log(`  · paquete total ${b0.totalBytes} → ${b1.totalBytes} B (${((b1.totalBytes / b0.totalBytes - 1) * 100).toFixed(2)} %); JS inicial ${b0.initialJsBytes} → ${b1.initialJsBytes} B (gzip ${b0.initialJsGzip} → ${b1.initialJsGzip}); CSS ${b0.cssBytes} → ${b1.cssBytes} B`);
  const deps = spawnSync('git', ['diff', '--name-only', BASE, 'HEAD', '--', 'package.json', 'package-lock.json', 'supabase'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  check('DEPS', 'sin cambios de dependencias ni de backend (package.json, package-lock.json, supabase/) respecto de la base', deps === '', deps || 'sin cambios');

  before = JSON.parse(one(SNAPSHOT_SQL));
  const baseApp = await serve(baseOut, 5310, env);
  const candApp = await serve(candOut, 5311, env);
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  report.browser = browser.version();
  for (const [size, from, to] of [[105, 1, 105], [149, 106, 149]]) {
    const t0 = Date.now();
    seed(from, to);
    if (size === 105) prepareCoach();
    console.log(`  · ${size} atletas sembrados en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    report.sizes[size] = { base: [], candidate: [] };
    await httpLatency(size);
    for (let run = 0; run < RUNS; run += 1) {
      report.sizes[size].base.push(await measure(baseApp, 'base', run));
      report.sizes[size].candidate.push(await measure(candApp, 'candidata', run));
    }
    const sz = report.sizes[size];
    const failed = [...sz.base, ...sz.candidate].filter((r) => r.error || r.pageErrors.length);
    check(`RUN.${size}`, `${size} atletas: ${RUNS} recorridos por variante sin excepciones ni errores de página`, failed.length === 0,
      failed.map((r) => `${r.variant}#${r.run}: ${r.error ?? r.pageErrors[0]}`).join(' | '));
    const first = (list, key) => list.find((r) => r[key])?.[key];
    const [b, c] = [sz.base, sz.candidate];
    const sum = (phase) => `${first(b, phase)?.requests ?? '—'} → ${first(c, phase)?.requests ?? '—'}`;
    check(`REQ.${size}`, `${size} atletas: peticiones antes → después (carga · Hoy · buscar en Hoy · cambiar de vista); la candidata no añade lecturas`,
      first(c, 'today')?.requests <= first(b, 'today')?.requests && first(c, 'switch')?.requests <= first(b, 'switch')?.requests
        && first(c, 'searchToday')?.requests <= first(b, 'searchToday')?.requests,
      `carga ${sum('load')} · Hoy ${sum('today')} · buscar ${sum('searchToday')} · vistas ${sum('switch')}`);
    check(`LOAD.${size}`, `${size} atletas: la carga de /coach solo añade la lectura de plazas del servidor (genesis_coach_athlete_capacity)`,
      first(c, 'load')?.requests - first(b, 'load')?.requests <= 1 && first(c, 'load')?.endpoints.some((e) => /genesis_coach_athlete_capacity/.test(e)),
      `${first(b, 'load')?.requests} → ${first(c, 'load')?.requests} · nuevos ${first(c, 'load')?.endpoints.filter((e) => !first(b, 'load')?.endpoints.includes(e)).join(',')}`);
    check(`PAL.${size}`, `${size} atletas: buscar con la paleta no hace peticiones y encuentra a la atleta sin acentos`,
      c.every((r) => r.search?.requests === 0 && r.searchHits >= 1), c.map((r) => `${r.search?.requests} peticiones · ${r.searchHits} resultados · ${r.searchMs} ms`).join(' | '));
    check(`BRD.${size}`, `${size} atletas: lista → tablero sin peticiones nuevas; el tablero declara página incompleta (25 de ${size})`,
      c.every((r) => r.board?.requests === 0 && r.board?.complete === 'false'), c.map((r) => `${r.board?.requests} · ${r.board?.items} atletas · completo ${r.board?.complete}`).join(' | '));
    // D11: tras la carga con sesión (recarga) y en Hoy, buscar, vistas y tablero no puede haber ninguna lectura duplicada. El
    // inicio de sesión desde el formulario se compara con la base (Login.jsx lee el rol para enrutar, además de ThemeContext).
    const phases = ['reload', 'today', 'searchToday', 'switch', 'board'];
    const dupsOf = (list, keys) => [...new Set(list.flatMap((r) => keys.flatMap((p) => r[p]?.duplicates ?? [])))];
    const [candDups, baseDups] = [dupsOf(c, phases), dupsOf(b, phases)];
    const [candLogin, baseLogin] = [dupsOf(c, ['load']), dupsOf(b, ['load'])];
    report.sizes[size].duplicates = { base: baseDups, candidate: candDups, loginBase: baseLogin, loginCandidate: candLogin };
    check(`D11.${size}`, `${size} atletas: sin lecturas duplicadas al recargar con sesión, en Hoy, al buscar, al cambiar de vista ni en el tablero; el inicio de sesión no duplica más que la base`,
      candDups.length === 0 && c.every((r) => r.reload) && candLogin.length <= baseLogin.length,
      `recarga y vistas: base ${baseDups.join(' ; ') || 'ninguna'} · candidata ${candDups.join(' ; ') || 'ninguna'} · recarga ${first(b, 'reload')?.requests} → ${first(c, 'reload')?.requests} · inicio de sesión: base ${baseLogin.length} · candidata ${candLogin.length}`);
    // Diagnóstico de concurrencia: la interfaz nunca superpone dos lecturas READ de la bandeja (base y candidata), por fase y en
    // toda la sesión (inicio de sesión → Hoy → buscar → vistas → recarga → tablero).
    const inflight = (list) => list.map((r) => `${r.session?.triageReads ?? '—'} lecturas · máx. ${r.session?.triageMaxInFlight ?? '—'} a la vez`
      + ` (${['today', 'searchToday', 'switch', 'reload', 'board'].map((p) => `${p} ${r[p]?.triageReads ?? '—'}/${r[p]?.triageMaxInFlight ?? '—'}`).join(' ')})`).join(' | ');
    check(`INF.${size}`, `${size} atletas: base y candidata nunca tienen más de una lectura READ de la bandeja en vuelo a la vez`,
      [...b, ...c].every((r) => r.session && r.session.triageMaxInFlight <= 1),
      `base ${inflight(b)} · candidata ${inflight(c)}`);
    const ui = (list) => stats(list.map((r) => r.today?.uiMs).filter(Number.isFinite));
    const total = (list) => stats(list.map((r) => r.today?.totalMs).filter(Number.isFinite));
    report.sizes[size].ui = { base: ui(b), candidate: ui(c), totalBase: total(b), totalCandidate: total(c) };
    check(`UI.${size}`, `${size} atletas: tiempo de interfaz de «Hoy» (tarjetas pintadas tras la respuesta), informado aparte del servidor`,
      ui(c).max < 2000, `base media ${ui(b).mean} ms (máx ${ui(b).max}) · candidata media ${ui(c).mean} ms (máx ${ui(c).max}) · total clic→tarjetas ${total(b).mean} → ${total(c).mean} ms`);
  }
  exit = 0;
} catch (error) {
  check('X', 'ejecución', false, String(error?.message ?? error).split('\n')[0]);
} finally {
  await browser?.close().catch(() => {});
  for (const server of servers) server.kill();
  if (before) { try { cleanup(); } catch (error) { check('CLEAN', 'limpieza', false, error.message); } }
  report.checks = results;
  report.pass = exit === 0 && results.every((r) => r.ok);
  const clean = JSON.parse(JSON.stringify(report, (key, value) => (key === 'request' ? undefined : value)));
  writeFileSync(resolve(OUT, 'f71-scale.json'), `${JSON.stringify(clean, null, 2)}\n`);
  console.log(`F7.1 · escala: ${results.filter((r) => r.ok).length}/${results.length} correctas · ${resolve(OUT, 'f71-scale.json')}`);
  process.exit(report.pass ? 0 : 1);
}

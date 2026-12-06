// F5.7 · Tiempo de INTERFAZ de «Hoy», medido aparte del servidor, en el laboratorio Docker genesis-f5 con la escala conservada
// (coach Élite f0-f5scale-coach con 149 atletas: GENESIS_LAB=genesis-f5 F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs).
//   GENESIS_LAB=genesis-f5 node tools/review/f5-today-ui-timing.mjs
// Paquete compilado de esta rama SIN la compuerta V2 (como producción), servido con `vite preview`; Chrome sin interfaz.
// Por cada apertura de «Hoy» (clic en la navegación): peticiones a la API y bytes recibidos, tiempos de la petición READ de la
// cola según el navegador (Resource Timing: espera del servidor y descarga) y tiempo hasta que las tarjetas están pintadas
// (render = tarjetas visibles − fin de la respuesta READ). Primera apertura tras iniciar sesión aparte de las siguientes.
// Solo laboratorio: la contraseña del coach sintético se fija con la clave de servicio local y no se imprime.
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const REPO = resolve(import.meta.dirname, '../..');
const lab = await import('../../scripts/lab/f0-lib.mjs');
if (lab.F0_LAB.id !== 'genesis-f5') throw new Error('usa GENESIS_LAB=genesis-f5');
const N = Number(process.env.F5_UI_RUNS ?? 12);
const PORT = 5199;
const APP = `http://127.0.0.1:${PORT}`;
const k = lab.localKeys();
const API = k.apiUrl;
const password = `${randomBytes(24).toString('base64url')}A9!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; };
const stats = (xs) => ({ n: xs.length, p50: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1),
  mean: +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) });

const coachId = lab.queryLocal("select id from auth.users where email = 'f0-f5scale-coach@example.test'")[0]?.[0];
if (!coachId) throw new Error('no hay coach de escala (F5_SCALE_SEED_ONLY=1 F5_SCALE_KEEP=1 node scripts/lab/f5-scale.mjs)');
// El coach de escala se creó insertando en auth.users (sin tokens): Auth necesita cadenas vacías para cargarlo. Solo laboratorio.
const setPw = lab.psqlLocal(`update auth.users set encrypted_password = extensions.crypt('${password}', extensions.gen_salt('bf')),
  confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
  email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
  email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
  phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
  where id = '${coachId}';`, { single: true, tuples: true });
if (setPw.status !== 0) throw new Error('no se pudo preparar el inicio de sesión del coach sintético');

const env = { ...process.env };
for (const key of Object.keys(env)) if (key.startsWith('GENESIS_') || key.startsWith('VITE_')) delete env[key];
env.VITE_SUPABASE_URL = API;
env.VITE_SUPABASE_ANON_KEY = k.anonKey;
const outDir = resolve(REPO, '.lab/review-dist', 'f5-ui-timing');
const b = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], { cwd: REPO, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (b.status !== 0) throw new Error('compilación fallida');
const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--outDir', outDir], { cwd: REPO, env, stdio: 'ignore' });
let browser;
const report = { at: new Date().toISOString(), lab: lab.F0_LAB.id, commit, bundle: 'sin compuerta V2 (como producción)', runs: N, athletes: 149 };
let exit = 1;
try {
  for (let i = 0; i < 80; i += 1) { try { if ((await fetch(APP)).ok) break; } catch { /* arrancando */ } await sleep(300); }
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'es-ES', timezoneId: 'America/Bogota' });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  await page.goto(`${APP}/`);
  await page.locator('input[type="email"]').first().fill('f0-f5scale-coach@example.test');
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  try {
    await page.waitForURL(/\/coach/, { timeout: 60000 });
  } catch (error) {
    // Diagnóstico sin datos sensibles: ruta, texto visible abreviado y captura local (ignorada por Git).
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    await page.screenshot({ path: resolve(REPO, '.lab/f5/today-ui-timing-login-failure.png') }).catch(() => {});
    throw new Error(`sin acceso a /coach tras iniciar sesión (ruta ${new URL(page.url()).pathname}; texto: ${body})`);
  }
  const opens = [];
  for (let i = 0; i <= N; i += 1) {
    await page.goto(`${APP}/coach`);
    await page.locator('nav').getByRole('button', { name: /^\s*(Hoy|Today)\s*$/ }).waitFor();
    await sleep(400);
    await page.evaluate(() => performance.clearResourceTimings());
    const requests = [];
    const onFinished = async (req) => {
      if (!req.url().startsWith(API)) return;
      const res = await req.response().catch(() => null);
      const body = res ? await res.body().catch(() => Buffer.alloc(0)) : Buffer.alloc(0);
      requests.push({ path: new URL(req.url()).pathname, action: req.postDataJSON?.()?.p_action ?? null, status: res?.status() ?? 0, bytes: body.length });
    };
    page.on('requestfinished', onFinished);
    // Dentro de la página: instante en que aparece la primera tarjeta en el DOM y el siguiente fotograma (pintado), sin la latencia
    // de sondeo del automatizador.
    const t0 = await page.evaluate(() => {
      window.__f5cards = null;
      const mark = () => requestAnimationFrame(() => { window.__f5cards = performance.now(); });
      const obs = new MutationObserver(() => {
        if (document.querySelector('[data-testid="triage-card"]')) { obs.disconnect(); mark(); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      return performance.now();
    });
    await page.locator('nav').getByRole('button', { name: /^\s*(Hoy|Today)\s*$/ }).click();
    await page.locator('[data-testid="triage-card"]').first().waitFor({ state: 'visible' });
    await page.waitForFunction(() => window.__f5cards !== null);
    const tCards = await page.evaluate(() => window.__f5cards);
    await sleep(600);
    page.off('requestfinished', onFinished);
    const read = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/rpc/genesis_coach_triage'))
      .map((e) => ({ start: e.startTime, end: e.responseEnd })));
    const cards = await page.locator('[data-testid="triage-card"]').count();
    const r0 = read[0];
    opens.push({
      clickToCardsMs: +(tCards - t0).toFixed(1),
      readTotalMs: r0 ? +(r0.end - r0.start).toFixed(1) : null,
      renderAfterReadMs: r0 ? +(tCards - r0.end).toFixed(1) : null,
      beforeReadMs: r0 ? +(r0.start - t0).toFixed(1) : null,
      readRequests: read.length, readBytes: requests.find((x) => x.action === 'READ')?.bytes ?? null, apiRequests: requests.length,
      apiBytes: requests.reduce((a, x) => a + x.bytes, 0), byPath: requests.map((x) => `${x.path}${x.action ? `:${x.action}` : ''}:${x.status}`), cards,
    });
  }
  const [first, ...rest] = opens;
  report.firstOpen = first;
  const pick = (key) => stats(rest.map((o) => o[key]).filter((x) => x !== null));
  report.warm = { clickToCards: pick('clickToCardsMs'), readTotal: pick('readTotalMs'),
    renderAfterRead: pick('renderAfterReadMs'), beforeRead: pick('beforeReadMs'), apiRequests: pick('apiRequests'), apiBytes: pick('apiBytes'),
    readRequests: [...new Set(rest.map((o) => o.readRequests))], readBytes: [...new Set(rest.map((o) => o.readBytes))], cards: [...new Set(rest.map((o) => o.cards))] };
  report.requestsOnOpen = [...new Set(rest.flatMap((o) => o.byPath))];
  report.opens = opens;
  console.log(`F5.7 · interfaz de «Hoy» en Docker (149 atletas, paquete sin compuerta, commit ${commit}); ${N} aperturas tras la primera`);
  console.log(`  primera apertura: clic → tarjetas ${first.clickToCardsMs} ms (READ ${first.readTotalMs} ms, render ${first.renderAfterReadMs} ms)`);
  console.log(`  siguientes: clic → tarjetas media ${report.warm.clickToCards.mean} · p95 ${report.warm.clickToCards.p95} · máx ${report.warm.clickToCards.max} ms`);
  console.log(`    READ en el navegador media ${report.warm.readTotal.mean} ms (duración según el navegador; sin Timing-Allow-Origin no expone sus fases); render tras la respuesta media ${report.warm.renderAfterRead.mean} · máx ${report.warm.renderAfterRead.max} ms`);
  console.log(`    peticiones a la API por apertura: ${report.warm.apiRequests.mean} (READ de la cola: ${report.warm.readRequests.join('/')}); bytes ${report.warm.apiBytes.mean}; respuesta READ ${report.warm.readBytes.join('/')} B; tarjetas ${report.warm.cards.join('/')}`);
  console.log(`    rutas: ${report.requestsOnOpen.join(', ')}`);
  exit = 0;
} catch (error) {
  console.log(`ERROR ${String(error?.message ?? error).split('\n')[0].slice(0, 300)}`);
} finally {
  await browser?.close().catch(() => {});
  server.kill();
  // La contraseña del coach sintético se retira (vuelve a no tener contraseña utilizable).
  lab.queryLocal(`update auth.users set encrypted_password = null where id = '${coachId}'`);
  mkdirSync(resolve(REPO, '.lab/f5'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f5/today-ui-timing-local.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.exit(exit);
}

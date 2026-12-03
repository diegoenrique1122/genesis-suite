// Service worker, caché y rutas profundas EN EL NAVEGADOR sobre la candidata servida por Cloudflare (revisión) o, con
// --production-public, sobre el dominio oficial sin sesión (GENESIS_APP_COMMIT=<sha> node tools/review/served-sw-browser.mjs --production-public).
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev [GENESIS_APP_COMMIT=<sha>] \
//     node tools/review/with-review-keys.mjs tools/review/served-sw-browser.mjs
// Complementa a scripts/hosting/cloudflare-verify-served.mjs (comprobaciones HTTP) con lo que solo se ve en un navegador real:
// el service worker se registra en el ámbito raíz, no tiene manejador `fetch` ni crea cachés (la app nunca se sirve desde una
// copia vieja), se actualiza sin quedarse en espera, las rutas profundas cargan y sobreviven a la recarga con el SW activo, y
// una carga limpia no deja la marca anti-bucle de staleBundleRecovery. Sin cuentas ni escrituras: no inicia sesión.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { assertServedCandidate, servedApp } from './served-app.mjs';

// --production-public: el mismo recorrido sobre el dominio OFICIAL, sin claves ni sesión. Todas las llamadas a Supabase ya se
// responden localmente (ver más abajo), así que nada llega al proyecto de producción. Exige GENESIS_APP_COMMIT.
const PRODUCTION = process.argv.includes('--production-public');
const PRODUCTION_URL = 'https://genesis-os.diegoenrique1122.workers.dev';
const SERVED = PRODUCTION ? { origin: PRODUCTION_URL, host: new URL(PRODUCTION_URL).host } : servedApp();
if (!SERVED) throw new Error('served-sw-browser solo funciona con GENESIS_APP_URL (candidata servida por Cloudflare) o --production-public.');
async function productionIdentity() {
  const want = process.env.GENESIS_APP_COMMIT?.trim();
  if (!want) throw new Error('--production-public exige GENESIS_APP_COMMIT');
  const info = await (await fetch(`${SERVED.origin}/version.json`, { headers: { 'cache-control': 'no-cache' } })).json();
  const flagsOff = Object.values(info.flags ?? {}).every((v) => v === 'false') && Object.keys(info.flags ?? {}).length === 2;
  if (info.target !== 'production' || info.worker !== 'genesis-os' || info.supabase_ref !== 'kfcprkjhlcimdfcxputm' || info.dirty !== false || !info.commit?.startsWith(want) || !flagsOff) {
    throw new Error(`producción no sirve el commit esperado con compuertas apagadas: ${info.target} ${info.commit}`);
  }
  return { commit: info.commit };
}
const REPO = resolve(import.meta.dirname, '../..');
const results = [];
const ok = (id, what, pass, observed) => { results.push({ id, what, pass: Boolean(pass), observed }); console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${what} | ${observed}`); };

const bundle = PRODUCTION ? await productionIdentity() : await assertServedCandidate(SERVED);
ok('K0.S', `paquete servido por ${SERVED.host}: commit esperado y paquete apto`, true, bundle.commit);
const swText = await (await fetch(`${SERVED.origin}/genesis-sw.js`, { headers: { 'cache-control': 'no-cache' } })).text();
ok('W.0', 'genesis-sw.js servido sin manejador fetch (no intercepta ni cachea la app)', !/addEventListener\(\s*["']fetch["']/.test(swText) && /addEventListener\(\s*["']push["']/.test(swText), `${swText.length} bytes`);

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath });
const errors = [];
try {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  // Ninguna llamada a Supabase hace falta aquí: se bloquean para no depender de la red de datos.
  await context.route('https://*.supabase.co/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));

  await page.goto(`${SERVED.origin}/register/athlete`);
  await page.locator('h1').first().waitFor();
  const meta = await page.locator('meta[name="genesis-build"]').getAttribute('content');
  ok('W.1', 'ruta profunda pública carga con la identidad del paquete servido', meta?.startsWith(`${PRODUCTION ? 'production' : 'review'} ${bundle.commit.slice(0, 12)}`), meta);

  const reg = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    return { scope: r.scope, script: r.active?.scriptURL ?? null, waiting: Boolean(r.waiting), updateViaCache: r.updateViaCache };
  });
  ok('W.2', 'service worker activo en el ámbito raíz', reg.scope === `${SERVED.origin}/` && reg.script === `${SERVED.origin}/genesis-sw.js`, JSON.stringify(reg));

  await page.reload();
  await page.locator('h1').first().waitFor();
  const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  const cacheKeys = await page.evaluate(async () => (await caches.keys()).length);
  ok('W.3', 'tras recargar, la página está controlada por el SW y no existe ninguna caché de la app', controlled && cacheKeys === 0, `controlada ${controlled} · cachés ${cacheKeys}`);

  const nav = await page.evaluate(() => {
    const e = performance.getEntriesByType('navigation')[0];
    return { type: e?.type, status: e?.responseStatus ?? null, transfer: e?.transferSize ?? null };
  });
  ok('W.4', 'la recarga del documento llega de la red (el SW no lo sirve desde caché)', nav.type === 'reload' && nav.status === 200, JSON.stringify(nav));

  const update = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration('/');
    await r.update();
    await new Promise((s) => setTimeout(s, 1000));
    return { waiting: Boolean(r.waiting), installing: Boolean(r.installing), active: Boolean(r.active) };
  });
  ok('W.5', 'actualización del SW sin quedar en espera (skipWaiting/clients.claim)', update.active && !update.waiting, JSON.stringify(update));

  for (const path of ['/coach/notifications', '/client/disciplina', '/coach/client/00000000-0000-4000-8000-000000000000?tab=history', '/chat']) {
    const response = await page.goto(`${SERVED.origin}${path}`);
    await page.locator('#root > *').first().waitFor();
    const url = new URL(page.url());
    await page.reload();
    await page.locator('#root > *').first().waitFor();
    ok(`W.6 ${path.split('?')[0]}`, 'ruta profunda protegida: carga, recarga y vuelve al acceso sin sesión', response?.status() === 200 && url.origin === SERVED.origin, `${response?.status()} → ${url.pathname}`);
  }

  const mark = await page.evaluate(() => sessionStorage.getItem('genesis:stale-bundle-reload-at'));
  ok('W.7', 'carga limpia sin marca anti-bucle de módulos antiguos', mark === null, String(mark));
  ok('W.8', 'sin errores de página', errors.length === 0, errors.slice(0, 2).join(' | ') || '0');
} finally {
  await browser.close();
}
const passed = results.filter((r) => r.pass).length;
const dir = resolve(REPO, '.lab/review-evidence');
mkdirSync(dir, { recursive: true });
writeFileSync(resolve(dir, `served-sw-${PRODUCTION ? 'production-' : ''}${bundle.commit.slice(0, 7)}.json`), JSON.stringify({ app: SERVED.origin, commit: bundle.commit, at: new Date().toISOString(), results }, null, 2));
console.log(`SERVICE WORKER Y RUTAS · ${SERVED.host} · ${passed}/${results.length}`);
process.exit(passed === results.length ? 0 : 1);

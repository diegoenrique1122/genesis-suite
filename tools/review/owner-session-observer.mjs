// Observador PASIVO de una sesión propia del dueño de la cuenta (recorrido autenticado manual).
//
// Abre el Chrome instalado, con un perfil temporal vacío (sin contraseñas ni sesiones guardadas), en el dominio indicado.
// La persona inicia sesión y navega ella misma; esta herramienta no teclea, no hace clic y no lee ni guarda
// credenciales, cookies, almacenamiento, cabeceras ni cuerpos. Solo registra, redactado:
//   - rutas visitadas (identificadores sustituidos);
//   - errores y avisos de consola y errores de página;
//   - respuestas HTTP >= 400 y peticiones fallidas (método, host y ruta sin consulta);
//   - escrituras hacia Supabase (método y tabla o RPC), para acreditar qué se guardó;
//   - hosts contactados (para detectar orígenes ajenos);
//   - descargas: se guardan con un nombre neutro FUERA del repositorio y se inspeccionan con export-file-inspect.
// Termina cuando se cierra la ventana o al agotar --minutes. El informe redactado se escribe en --out.
// Con --expect-user <prefijo> comprueba la identidad SIN leer cuerpos ni tokens: toma el identificador de la primera consulta
// del perfil propio (users_master?id=eq.<uuid>) y solo informa «coincide» o «no coincide» con el prefijo esperado.
//
// Uso: node tools/review/owner-session-observer.mjs --url <https://…workers.dev/> [--out <dir>] [--downloads <dir>]
//        [--minutes 45] [--commit <sha>] [--expect-user <prefijo de 8 hex>] [--selftest]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, relative, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { inspectFile } from './export-file-inspect.mjs';
import { redact, redactUrl, supabaseWrite } from './owner-session-redaction.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const ALLOWED_APP_HOSTS = new Set(['genesis-os.diegoenrique1122.workers.dev', 'genesis-os-review.diegoenrique1122.workers.dev']);

// Primera consulta del perfil propio tras iniciar sesión: GET /rest/v1/users_master?…&id=eq.<uuid>. Devuelve 'coincide',
// 'no coincide' o null si la URL no es esa consulta. Nunca devuelve ni registra el identificador.
export function ownProfileMatch(rawUrl, expectedPrefix) {
  const url = new URL(rawUrl);
  if (url.pathname !== '/rest/v1/users_master') return null;
  const id = /^eq.([0-9a-f-]{36})$/i.exec(url.searchParams.get('id') ?? '')?.[1]?.toLowerCase();
  if (!id) return null;
  return id.startsWith(expectedPrefix) ? 'coincide' : 'no coincide';
}

function parseArgs(argv) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = { minutes: 45, selftest: false, out: join(REPO, '.lab/owner-session', stamp), downloads: join(homedir(), 'genesis-private-exports', stamp) };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--selftest') { out.selftest = true; continue; }
    const value = argv[++i];
    if (key === '--url') out.url = value;
    else if (key === '--out') out.out = resolve(value);
    else if (key === '--downloads') out.downloads = resolve(value);
    else if (key === '--minutes') out.minutes = Number(value);
    else if (key === '--commit') out.commit = value;
    else if (key === '--expect-user') out.expectUser = String(value).toLowerCase();
    else throw new Error(`Argumento desconocido: ${key}`);
  }
  const app = new URL(out.url || 'about:blank');
  if (app.protocol !== 'https:' || !ALLOWED_APP_HOSTS.has(app.host)) throw new Error('--url debe ser el dominio de producción o de revisión en Cloudflare');
  if (!relative(REPO, out.downloads).startsWith('..')) throw new Error('--downloads debe quedar fuera del repositorio');
  if (!(out.minutes > 0 && out.minutes <= 120)) throw new Error('--minutes entre 1 y 120');
  if (out.expectUser !== undefined && !/^[0-9a-f]{8}$/.test(out.expectUser)) throw new Error('--expect-user: 8 caracteres hexadecimales');
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const origin = new URL(args.url).origin;
  const version = await (await fetch(`${origin}/version.json`, { cache: 'no-store' })).json();
  if (args.commit && version.commit !== args.commit) throw new Error(`El dominio sirve ${version.commit}, no ${args.commit}`);
  const supabaseHost = `${version.supabase_ref}.supabase.co`;
  mkdirSync(args.out, { recursive: true });

  const report = {
    herramienta: 'owner-session-observer', inicio: new Date().toISOString(), destino: origin, commit_servido: version.commit,
    target: version.target, supabase_ref: version.supabase_ref, banderas: version.flags,
    rutas: [], consola: [], errores_pagina: [], http_errores: [], peticiones_fallidas: [], escrituras: [], hosts: {}, descargas: [],
    identidad: args.expectUser ? 'sin comprobar' : 'no solicitada',
  };
  const log = (line) => console.log(redact(line, 300));
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  const browser = await chromium.launch({ executablePath, headless: args.selftest });
  const context = await browser.newContext({ acceptDownloads: true, viewport: args.selftest ? { width: 1280, height: 800 } : null });
  let downloadCount = 0;
  const pending = [];

  const watch = (page) => {
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      const { host, path } = redactUrl(frame.url());
      const last = report.rutas.at(-1);
      if (last && last.host === host && last.path === path) return;
      report.rutas.push({ t: new Date().toISOString(), host, path });
      log(`ruta ${host} ${path}`);
    });
    page.on('console', (msg) => {
      if (!['error', 'warning'].includes(msg.type())) return;
      const entry = { t: new Date().toISOString(), tipo: msg.type(), texto: redact(msg.text()) };
      report.consola.push(entry);
      log(`consola ${entry.tipo}: ${entry.texto}`);
    });
    page.on('pageerror', (error) => {
      const entry = { t: new Date().toISOString(), texto: redact(error.message) };
      report.errores_pagina.push(entry);
      log(`ERROR de página: ${entry.texto}`);
    });
    page.on('download', (download) => {
      const n = ++downloadCount;
      const ext = extname(download.suggestedFilename()).toLowerCase() || '.bin';
      const target = join(args.downloads, `export-${n}${ext}`);
      pending.push((async () => {
        mkdirSync(args.downloads, { recursive: true });
        await download.saveAs(target);
        const inspection = await inspectFile(target, n - 1);
        report.descargas.push({ t: new Date().toISOString(), ruta_pagina: redactUrl(page.url()).path, ...inspection });
        log(`descarga #${n} ${ext} firma=${inspection.firma_valida} ${inspection.paginas ? `páginas=${inspection.paginas}` : ''}${inspection.hojas ? `hojas=${inspection.hojas.length}` : ''}`);
      })().catch((error) => log(`ERROR descarga #${n}: ${error.message}`)));
    });
  };

  context.on('page', watch);
  context.on('request', (request) => {
    const { host } = redactUrl(request.url());
    report.hosts[host] = (report.hosts[host] || 0) + 1;
    if (args.expectUser && report.identidad === 'sin comprobar' && host === supabaseHost) {
      const verdict = ownProfileMatch(request.url(), args.expectUser);
      if (verdict) {
        report.identidad = verdict;
        log(verdict === 'coincide' ? 'identidad: la sesión corresponde a la cuenta esperada' : 'identidad: NO corresponde a la cuenta esperada. Cierra la ventana y no continúes.');
      }
    }
    if (host === supabaseHost && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      const entry = supabaseWrite(request.method(), request.url());
      report.escrituras.push({ t: new Date().toISOString(), peticion: entry });
      log(`escritura ${entry}`);
    }
  });
  context.on('response', (response) => {
    if (response.status() < 400) return;
    const { host, path } = redactUrl(response.url());
    const entry = { t: new Date().toISOString(), metodo: response.request().method(), host, path, estado: response.status() };
    report.http_errores.push(entry);
    log(`HTTP ${entry.estado} ${entry.metodo} ${host} ${path}`);
  });
  context.on('requestfailed', (request) => {
    const { host, path } = redactUrl(request.url());
    const entry = { t: new Date().toISOString(), metodo: request.method(), host, path, error: redact(request.failure()?.errorText, 80) };
    report.peticiones_fallidas.push(entry);
    log(`fallida ${entry.metodo} ${host} ${path} ${entry.error}`);
  });

  const page = await context.newPage();
  watch(page);
  await page.goto(args.url, { waitUntil: 'domcontentloaded' });
  log(`listo: ventana abierta en ${origin} (${version.target}, ${version.commit.slice(0, 7)}). Inicia sesión tú; ciérrala al terminar.`);

  if (args.selftest) {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.goto(new URL('/register/athlete', origin).href, { waitUntil: 'networkidle' }).catch(() => {});
  } else {
    await new Promise((done) => {
      const timer = setTimeout(done, args.minutes * 60000);
      browser.on('disconnected', () => { clearTimeout(timer); done(); });
      context.on('close', () => { clearTimeout(timer); done(); });
      const check = setInterval(() => { if (context.pages().length === 0) { clearInterval(check); clearTimeout(timer); done(); } }, 1000);
    });
  }
  await Promise.allSettled(pending);
  await browser.close().catch(() => {});

  report.fin = new Date().toISOString();
  report.resumen = {
    rutas: report.rutas.length, errores_consola: report.consola.filter((e) => e.tipo === 'error').length,
    avisos_consola: report.consola.filter((e) => e.tipo === 'warning').length, errores_pagina: report.errores_pagina.length,
    http_errores: report.http_errores.length, peticiones_fallidas: report.peticiones_fallidas.length,
    escrituras: [...new Set(report.escrituras.map((e) => e.peticion))], descargas: report.descargas.length,
    hosts_ajenos: Object.keys(report.hosts).filter((host) => host !== new URL(origin).host && host !== supabaseHost),
    identidad: report.identidad,
  };
  writeFileSync(join(args.out, 'owner-session.json'), JSON.stringify(report, null, 2) + '\n');
  log(`FIN informe en ${relative(REPO, join(args.out, 'owner-session.json'))}; descargas fuera del repositorio: ${report.descargas.length}`);
  console.log(JSON.stringify(report.resumen));
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/review/owner-session-observer.mjs')) {
  main().catch((error) => { console.error(`ERROR ${redact(error.message)}`); process.exit(1); });
}

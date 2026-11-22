// Utilidades de la validación en navegador (F5.3/F5.4). Requisito: `npm i --no-save playwright-core` (no se
// versiona como dependencia) y Chrome o Edge instalados. La aplicación se sirve con Vite apuntando SOLO al stack
// local de genesis-a25; las claves viajan en el entorno del proceso hijo y nunca se imprimen ni se guardan.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { redact } from '../../../../scripts/lab/lib.mjs';
import { CFG, REPO } from '../harness.mjs';

export const APP_PORT = 5199;
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];

export function findBrowser() {
  const path = BROWSERS.find((p) => existsSync(p));
  if (!path) throw new Error('No se encontró Chrome ni Edge.');
  return path;
}

// Variable de compilación de la compuerta de escritura v2 de Trainer Pro (ver src/utils/trainerProFlags.js).
const V2_FLAG = 'VITE_TRAINER_PRO_V2_WRITE';
// flag: 'true' | 'false' | 'absent' (la variable no se define). El resto de variables del proceso padre no se heredan para la compuerta.
const INVITE_FLAG = 'VITE_COACH_ATHLETE_INVITATIONS';
const flagEnv = (flag) => {
  const e = { ...process.env };
  delete e[V2_FLAG];
  delete e[INVITE_FLAG];
  if (flag === 'true' || flag === 'false') e[V2_FLAG] = flag;
  return e;
};

// Servidor de desarrollo. Las pruebas de la escritura v2 lo arrancan con la compuerta ENCENDIDA (v2Write = true, por defecto);
// los modos apagado/ausente se verifican con el paquete compilado (buildApp + startPreview).
export async function startApp(env, { v2Write = true, invitations = false } = {}) {
  if (env.API_URL !== CFG.apiUrl) throw new Error('El destino de la aplicación no es el stack local de genesis-a25.');
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort'], {
    cwd: REPO,
    env: { ...flagEnv(v2Write ? 'true' : 'absent'), ...(invitations ? { [INVITE_FLAG]: 'true' } : {}), VITE_SUPABASE_URL: env.API_URL, VITE_SUPABASE_ANON_KEY: env.ANON_KEY },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });
  for (let i = 0; i < 120; i++) {
    if (exited) throw new Error(`Vite terminó antes de arrancar: ${redact(log).slice(-300)}`);
    try {
      if ((await fetch(APP_URL)).ok) return { stop: () => child.kill() };
    } catch { /* aún arrancando */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`Vite no respondió a tiempo: ${redact(log).slice(-300)}`);
}

// Paquete COMPILADO para un modo de la compuerta, fuera del repositorio (.lab, ignorado por Git). La URL y la clave pública del
// stack local de genesis-a25 se inyectan en la compilación (efímeras, solo laboratorio).
export function buildApp(env, flag, name, { invitations = false } = {}) {
  if (env.API_URL !== CFG.apiUrl) throw new Error('El destino de la aplicación no es el stack local de genesis-a25.');
  const outDir = resolve(REPO, CFG.workdir, 'dist', name);
  const r = spawnSync(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: REPO,
    env: { ...flagEnv(flag), ...(invitations ? { [INVITE_FLAG]: 'true' } : {}), VITE_SUPABASE_URL: env.API_URL, VITE_SUPABASE_ANON_KEY: env.ANON_KEY },
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`La compilación (${name}) falló: ${redact(`${r.stdout}${r.stderr}`).slice(-400)}`);
  return outDir;
}

// Sirve un paquete compilado con `vite preview` en el puerto de la aplicación de laboratorio.
export async function startPreview(outDir) {
  const child = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(APP_PORT), '--strictPort', '--outDir', outDir], {
    cwd: REPO,
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });
  for (let i = 0; i < 60; i++) {
    if (exited) throw new Error(`vite preview terminó antes de arrancar: ${redact(log).slice(-300)}`);
    try { if ((await fetch(APP_URL)).ok) return { stop: () => child.kill() }; } catch { /* aún arrancando */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  child.kill();
  throw new Error(`vite preview no respondió a tiempo: ${redact(log).slice(-300)}`);
}

export const launch = () => chromium.launch({ executablePath: findBrowser(), headless: true });

// Contexto con guarda de red: solo la aplicación y la API local; todo lo demás se aborta y se registra.
export async function newGuardedContext(browser, options, sink) {
  const context = await browser.newContext(options);
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return route.continue();
    const local = url.hostname === '127.0.0.1' && (url.port === String(APP_PORT) || url.port === String(CFG.api));
    if (local) {
      if (url.port === String(CFG.api)) sink.apiRequests += 1;
      return route.continue();
    }
    sink.blocked.add(url.host);
    return route.abort();
  });
  return context;
}

// Recolecta errores de página y consola. Los fallos de carga de recursos externos bloqueados no cuentan.
export function watch(page, sink, tag) {
  // Respuestas HTTP con error de la API local (solo método y ruta, sin parámetros ni cuerpos).
  page.on('response', (r) => {
    if (r.url().includes(`:${CFG.api}`) && r.status() >= 400) sink.bad.push(`${tag} ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  page.on('pageerror', (error) => sink.errors.push(`[${tag}] pageerror: ${redact(error.message).slice(0, 200)}`));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = redact(msg.text());
    // Mientras una prueba corta la red a propósito (sink.tolerate), los errores de carga resultantes son esperados.
    if (sink.tolerate && /Failed to load resource|ERR_FAILED|Failed to fetch|Genesis nutrition|Genesis effective nutrition/.test(text)) return;
    if (/Failed to load resource/i.test(text) && msg.location()?.url && !msg.location().url.startsWith(APP_URL) && !msg.location().url.includes(`:${CFG.api}`)) return;
    sink.errors.push(`[${tag}] console.error: ${text.slice(0, 200)}`);
  });
}

export async function login(page, email, password) {
  await page.goto(`${APP_URL}/`);
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  try {
    await page.waitForURL(/\/(coach|client|super-admin)/, { timeout: 60000 });
  } catch (e) {
    // Diagnóstico acotado del tiempo de espera de inicio de sesión: ruta actual (sin parámetros) y texto de aviso visible. Sin credenciales.
    const path = (() => { try { return new URL(page.url()).pathname; } catch { return '?'; } })();
    const notice = await page.locator('[role="alert"], [role="status"], .error, .toast').first().innerText({ timeout: 1000 }).catch(() => '(sin aviso visible)');
    throw new Error(`login sin redirección en 60 s: ruta=${path}; aviso=${redact(String(notice)).replace(/\s+/g, ' ').slice(0, 120)}`);
  }
}

export function evidenceDir(run) {
  const dir = resolve(REPO, CFG.workdir, 'browser', run);
  mkdirSync(dir, { recursive: true });
  return dir;
}

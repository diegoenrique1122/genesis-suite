// F7.1 · Candidata de revisión servida en local, SIN desplegar: compila con `cloudflare-build.mjs --target review` (la misma
// salida que publicaría el Worker de revisión: version.json con commit, destino y árbol limpio; compuertas apagadas), la sirve
// en http://127.0.0.1:5297 con `vite preview` y ejecuta en serie los arneses de «paquete servido» (D9, D10, barrido…) con
// GENESIS_APP_URL apuntando a ese origen y GENESIS_APP_LOOPBACK=1. Las claves llegan solo en memoria desde with-review-keys.
//   node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs \
//     tools/review/register-contrast-browser.mjs tools/review/admin-labels-browser.mjs tools/review/ui-sweep-browser.mjs
// Línea base para comparar (p. ej. el barrido antes/después): --source <copia extraída con git archive> --commit <sha completo>
// compila ESA copia con su propio cloudflare-build (la identidad llega por WORKERS_CI_COMMIT_SHA; version.json dirá
// source=workers-builds aunque la compilación es local) y los arneses comprueban ese commit.
// Nunca producción: cada arnés comprueba la candidata (assertServedCandidate) y corta cualquier petición a producción.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveTarget } from '../../scripts/hosting/cloudflare-targets.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const PORT = 5297;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); if (i < 0) return null; const [value] = argv.splice(i, 2).slice(1); return value; };
const SOURCE = option('--source');
const BASE_COMMIT = option('--commit');
if (Boolean(SOURCE) !== Boolean(BASE_COMMIT) || (BASE_COMMIT && !/^[0-9a-f]{40}$/.test(BASE_COMMIT))) throw new Error('--source y --commit <sha completo> van juntos');
const APP_DIR = SOURCE ? resolve(REPO, SOURCE) : REPO;
if (SOURCE && !APP_DIR.startsWith(resolve(REPO, '.lab'))) throw new Error('--source debe estar bajo .lab/');
const scripts = argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!scripts.length) throw new Error('indica al menos un arnés de paquete servido');
for (const script of scripts) if (!existsSync(resolve(REPO, script))) throw new Error(`no existe ${script}`);
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
if (!publicKey) throw new Error('Falta GENESIS_REVIEW_PUBLIC_KEY: ejecuta con tools/review/with-review-keys.mjs');

const commit = BASE_COMMIT ?? spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const env = { ...process.env, VITE_SUPABASE_ANON_KEY: publicKey };
for (const key of Object.keys(env)) if (key.startsWith('VITE_') && key !== 'VITE_SUPABASE_ANON_KEY') delete env[key];
if (SOURCE) {
  env.WORKERS_CI_COMMIT_SHA = BASE_COMMIT;
  env.WORKERS_CI_BRANCH = 'linea-base';
  // La copia extraída no trae dependencias: se enlazan las de esta copia (mismo package-lock; lo comprueba f71-scale-requests).
  // Si una compilación anterior dejó ahí solo su caché (.vite), se sustituye por el enlace.
  const modules = resolve(APP_DIR, 'node_modules');
  if (existsSync(modules) && !existsSync(resolve(modules, 'vite/bin/vite.js')) && readdirSync(modules).every((name) => name.startsWith('.'))) {
    rmSync(modules, { recursive: true, force: true });
  }
  if (!existsSync(modules)) symlinkSync(resolve(REPO, 'node_modules'), modules, 'junction');
}
console.log(`F7.1 · ${SOURCE ? 'línea base' : 'candidata'} de revisión servida en local (${commit.slice(0, 7)}) · sin despliegue`);
const build = spawnSync(process.execPath, [resolve(APP_DIR, 'scripts/hosting/cloudflare-build.mjs'), '--target', 'review'], { cwd: APP_DIR, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const outDir = resolve(APP_DIR, resolveTarget('review').outDir);
const server = spawn(process.execPath, [resolve(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT),
  '--strictPort', '--bypass-lock', '--outDir', outDir], { cwd: REPO, env: { ...process.env }, stdio: ['ignore', 'ignore', 'pipe'] });
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += d; });
let up = false;
for (let i = 0; i < 100 && !up; i += 1) {
  try { up = (await fetch(`${ORIGIN}/version.json`)).ok; } catch { /* arrancando */ }
  if (!up) { if (server.exitCode !== null) break; await sleep(300); }
}
const results = [];
try {
  if (!up) throw new Error(`vite preview no respondió en ${PORT}: ${serverLog.slice(-400)}`);
  for (const script of scripts) {
    console.log(`\n=== ${script} · ${ORIGIN}`);
    const r = spawnSync(process.execPath, [resolve(REPO, script)], {
      cwd: REPO, stdio: 'inherit',
      env: { ...process.env, GENESIS_APP_URL: ORIGIN, GENESIS_APP_LOOPBACK: '1', GENESIS_APP_COMMIT: commit },
    });
    results.push({ script, status: r.status });
  }
} finally {
  server.kill();
}
console.log(`\nF7.1 · arneses servidos: ${results.map((r) => `${r.script.split('/').pop()} ${r.status === 0 ? 'OK' : `salida ${r.status}`}`).join(' · ')}`);
process.exit(results.length === scripts.length && results.every((r) => r.status === 0) ? 0 : 1);

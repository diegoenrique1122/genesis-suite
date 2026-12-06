// F7.1 · Candidata de revisión servida en local, SIN desplegar: compila con `cloudflare-build.mjs --target review` (la misma
// salida que publicaría el Worker de revisión: version.json con commit, destino y árbol limpio; compuertas apagadas), la sirve
// en http://127.0.0.1:5297 con `vite preview` y ejecuta en serie los arneses de «paquete servido» (D9, D10, barrido…) con
// GENESIS_APP_URL apuntando a ese origen y GENESIS_APP_LOOPBACK=1. Las claves llegan solo en memoria desde with-review-keys.
//   node tools/review/with-review-keys.mjs tools/review/f71-served-candidate.mjs \
//     tools/review/register-contrast-browser.mjs tools/review/admin-labels-browser.mjs tools/review/ui-sweep-browser.mjs
// Nunca producción: cada arnés comprueba la candidata (assertServedCandidate) y corta cualquier petición a producción.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveTarget } from '../../scripts/hosting/cloudflare-targets.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const PORT = 5297;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const scripts = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!scripts.length) throw new Error('indica al menos un arnés de paquete servido');
for (const script of scripts) if (!existsSync(resolve(REPO, script))) throw new Error(`no existe ${script}`);
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
if (!publicKey) throw new Error('Falta GENESIS_REVIEW_PUBLIC_KEY: ejecuta con tools/review/with-review-keys.mjs');

const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
const env = { ...process.env, VITE_SUPABASE_ANON_KEY: publicKey };
for (const key of Object.keys(env)) if (key.startsWith('VITE_') && key !== 'VITE_SUPABASE_ANON_KEY') delete env[key];
console.log(`F7.1 · candidata de revisión servida en local (${commit.slice(0, 7)}) · sin despliegue`);
const build = spawnSync(process.execPath, [resolve(REPO, 'scripts/hosting/cloudflare-build.mjs'), '--target', 'review'], { cwd: REPO, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const outDir = resolve(REPO, resolveTarget('review').outDir);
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

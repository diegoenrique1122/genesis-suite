// Compilación reproducible de Génesis OS para Cloudflare Workers (assets estáticos).
//   node scripts/hosting/cloudflare-build.mjs --target review|production [--offline] [--allow-dirty]
// Entrada: el commit actual de Git y la variable VITE_SUPABASE_ANON_KEY (clave PÚBLICA del proyecto destino; en Workers
// Builds es una variable de compilación). Todo lo demás sale de scripts/hosting/cloudflare-targets.mjs.
// Salida: dist-cloudflare/<destino>/ (el directorio de assets de wrangler.jsonc), con:
//   - sin `_redirects` (Netlify lo necesita; en Workers la alternativa SPA es `not_found_handling` y la regla /* provoca bucle);
//   - `_headers` y, en revisión, `robots.txt` de no indexación;
//   - `version.json` y <meta name="genesis-build"> con commit, rama, destino y proyecto de Supabase;
//   - comprobación del paquete (destino, compuertas efectivas, sin secretos ni archivos no publicables).
// Nunca imprime la clave pública ni ninguna otra clave. No despliega: eso lo hace `wrangler deploy` (Workers Builds o local).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { checkBundle } from './cloudflare-bundle-check.mjs';
import { buildEnvironment, classifyPublicKey, headersFile, resolveTarget, robotsFile, supabaseUrlFor } from './cloudflare-targets.mjs';

const REPO = resolve(import.meta.dirname, '..', '..');
const fail = (message) => { console.error(`CLOUDFLARE BUILD: ${message}`); process.exit(1); };
const argValue = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };

let target;
try { target = resolveTarget(argValue('--target')); } catch (error) { fail(error.message); }
const offline = process.argv.includes('--offline');
const allowDirty = process.argv.includes('--allow-dirty');

// ---------- Identidad del código ----------
const git = (...args) => spawnSync('git', args, { cwd: REPO, encoding: 'utf8' });
const ci = process.env.WORKERS_CI === '1' || Boolean(process.env.WORKERS_CI_COMMIT_SHA);
const commit = (process.env.WORKERS_CI_COMMIT_SHA || git('rev-parse', 'HEAD').stdout || '').trim();
const branch = (process.env.WORKERS_CI_BRANCH || git('rev-parse', '--abbrev-ref', 'HEAD').stdout || '').trim();
if (!/^[0-9a-f]{40}$/.test(commit)) fail('no se pudo determinar el commit (se exige un commit de Git completo).');
const dirty = git('status', '--porcelain', '--untracked-files=no').stdout.trim().length > 0;
if (dirty && (target.requireCleanTree && !allowDirty)) fail('el árbol tiene cambios sin commit; producción solo se compila desde un commit limpio.');

// ---------- Entorno de compilación ----------
const { env, errors, dropped } = buildEnvironment(target, process.env);
if (errors.length) fail(errors.join('; '));
const key = classifyPublicKey(env.VITE_SUPABASE_ANON_KEY, target.supabaseRef);
if (!key.ok) fail(key.reason);
if (key.needsOnlineCheck) {
  if (offline) fail('la clave pública no declara su proyecto; sin --offline se comprueba contra el destino.');
  let status = 0;
  try {
    const response = await fetch(`${supabaseUrlFor(target.supabaseRef)}/auth/v1/settings`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY } });
    status = response.status;
  } catch (error) {
    fail(`no se pudo comprobar la clave pública contra ${target.supabaseRef}: ${error.message}`);
  }
  if (status !== 200) fail(`la clave pública no autentica contra ${target.supabaseRef} (HTTP ${status}); ¿clave de otro proyecto?`);
}
if (dropped.length) console.log(`  · variables VITE_* descartadas (no previstas para el navegador): ${dropped.join(', ')}`);

// ---------- Compilación ----------
const outDir = resolve(REPO, target.outDir);
const vite = resolve(REPO, 'node_modules/vite/bin/vite.js');
if (!existsSync(vite)) fail('falta Vite; instala las dependencias con `npm ci`.');
const built = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'], {
  cwd: REPO, env: { ...env, NODE_ENV: 'production' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
});
if (built.status !== 0) {
  const scrub = (text) => text.split(env.VITE_SUPABASE_ANON_KEY).join('<clave>');
  fail(`vite build falló:\n${scrub(`${built.stdout}\n${built.stderr}`).slice(-2000)}`);
}

// ---------- Adaptación a Workers ----------
rmSync(join(outDir, '_redirects'), { force: true });
writeFileSync(join(outDir, '_headers'), headersFile(target));
const robots = robotsFile(target);
if (robots) writeFileSync(join(outDir, 'robots.txt'), robots);
const version = {
  app: 'genesis-os',
  target: target.key,
  worker: target.worker,
  commit,
  branch,
  dirty,
  built_at: new Date().toISOString(),
  source: ci ? 'workers-builds' : 'local',
  supabase_ref: target.supabaseRef,
  flags: Object.fromEntries(Object.entries(target.flags)),
  push_public_key: Boolean(env.VITE_GENESIS_VAPID_PUBLIC_KEY),
};
writeFileSync(join(outDir, 'version.json'), `${JSON.stringify(version, null, 2)}\n`);
const indexPath = join(outDir, 'index.html');
const index = readFileSync(indexPath, 'utf8');
const meta = `<meta name="genesis-build" content="${target.key} ${commit.slice(0, 12)}${dirty ? ' dirty' : ''}" />`;
if (!index.includes('</head>')) fail('index.html sin </head>.');
writeFileSync(indexPath, index.replace('</head>', `    ${meta}\n  </head>`));

// ---------- Comprobación del paquete ----------
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const files = walk(outDir).map((path) => ({ name: relative(outDir, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') }));
const report = checkBundle(files, target, { expectVapid: target.vapidPublicKey ? true : null });
if (!report.ok) fail(`el paquete no supera la comprobación:\n  - ${report.problems.join('\n  - ')}`);
const bytes = walk(outDir).reduce((sum, path) => sum + statSync(path).size, 0);
console.log(`CLOUDFLARE BUILD ${target.key} · ${target.worker} · commit ${commit.slice(0, 12)}${dirty ? ' (con cambios sin commit)' : ''} · rama ${branch}`);
console.log(`  ${files.length} archivos, ${(bytes / 1024).toFixed(0)} KiB en ${target.outDir} · Supabase ${target.supabaseRef}`);
console.log(`  compuertas: ${Object.entries(report.facts.flags).map(([k, v]) => `${k}=${v.effective}`).join(', ')} · push VAPID: ${report.facts.vapid ? 'sí' : 'no'} · clave pública: ${key.kind}`);
console.log(`  variables incrustadas: ${report.facts.inlinedEnv.join(', ')}`);

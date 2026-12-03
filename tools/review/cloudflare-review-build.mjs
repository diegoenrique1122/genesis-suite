// Compilación LOCAL del destino de revisión de Cloudflare con la clave pública del proyecto de revisión, solo en memoria.
//   node tools/review/with-review-keys.mjs tools/review/cloudflare-review-build.mjs [--deploy-dry-run]
// Equivale a lo que Workers Builds hace con la variable de compilación VITE_SUPABASE_ANON_KEY. Con --deploy-dry-run ejecuta
// además `wrangler deploy --env review --dry-run` (valida wrangler.jsonc y los assets sin publicar ni iniciar sesión).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const REPO = resolve(import.meta.dirname, '..', '..');
const key = process.env.GENESIS_REVIEW_PUBLIC_KEY;
if (!key) { console.error('Falta GENESIS_REVIEW_PUBLIC_KEY (usa tools/review/with-review-keys.mjs).'); process.exit(2); }
const env = { ...process.env, VITE_SUPABASE_ANON_KEY: key };
delete env.GENESIS_REVIEW_ADMIN_KEY;
const build = spawnSync(process.execPath, [resolve(REPO, 'scripts/hosting/cloudflare-build.mjs'), '--target', 'review'], { cwd: REPO, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);
if (process.argv.includes('--deploy-dry-run')) {
  const dry = spawnSync(process.execPath, [resolve(REPO, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--env', 'review', '--dry-run'], {
    cwd: REPO, env: { ...env, VITE_SUPABASE_ANON_KEY: '' }, stdio: 'inherit',
  });
  process.exit(dry.status ?? 1);
}

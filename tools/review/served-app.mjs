// Modo «paquete servido» para las pruebas de navegador de revisión: en lugar de compilar y servir la app en 127.0.0.1
// (vite build + preview, o vite dev), el navegador usa la candidata PUBLICADA en Cloudflare contra Supabase de revisión.
//   GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev [GENESIS_APP_COMMIT=<sha>] \
//     node tools/review/with-review-keys.mjs tools/review/f4-hosted-e2e.mjs
// Solo admite el Worker de revisión (nunca producción). Antes de crear cuentas QA comprueba, sobre lo que sirve Cloudflare,
// que version.json es del destino de revisión, que el commit servido es el esperado (GENESIS_APP_COMMIT o, si falta, HEAD
// de esta copia) sin árbol sucio, y que el paquete alcanzable apunta solo a revisión con las compuertas apagadas.
// F7.1 · Con GENESIS_APP_LOOPBACK=1 admite además http://127.0.0.1:<puerto> (o localhost): la MISMA salida de
// `cloudflare-build.mjs --target review` servida en local, sin desplegar (tools/review/f71-served-candidate.mjs). Las
// comprobaciones de la candidata (version.json de revisión, commit exacto, árbol limpio, paquete solo hacia revisión) no cambian.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { assetReferences, checkBundle } from '../../scripts/hosting/cloudflare-bundle-check.mjs';
import { BUILD_FLAGS, TARGETS, flagIsOn } from '../../scripts/hosting/cloudflare-targets.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const ALLOWED_HOSTS = new Set([new URL(TARGETS.review.url).host]);
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);

/** Candidata de revisión compilada y servida en local (opt-in explícito); nunca un host remoto. */
export const isLoopbackCandidate = (url, env = process.env) => env.GENESIS_APP_LOOPBACK === '1'
  && url.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(url.hostname) && Boolean(url.port);

/** @returns {null | { origin: string, host: string }} */
export function servedApp(env = process.env) {
  const raw = env.GENESIS_APP_URL;
  if (!raw) return null;
  const url = new URL(raw);
  if (!isLoopbackCandidate(url, env) && (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.host))) {
    throw new Error(`GENESIS_APP_URL solo admite la candidata de revisión (${[...ALLOWED_HOSTS].join(', ')})`);
  }
  return { origin: url.origin, host: url.host };
}

export const appOrigin = (localOrigin, env = process.env) => servedApp(env)?.origin ?? localOrigin;

function expectedCommit(env) {
  if (env.GENESIS_APP_COMMIT) return env.GENESIS_APP_COMMIT.trim();
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function get(origin, path) {
  const r = await fetch(`${origin}${path}`, { headers: { accept: path === '/' ? 'text/html' : '*/*', 'cache-control': 'no-cache' } });
  return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text() };
}

/**
 * Lee lo que sirve Cloudflare y devuelve los mismos hechos que la compilación local de las pruebas (K0), más la identidad.
 * @returns {Promise<{ outDir: null, served: true, commit: string|null, expectedCommit: string|null, commitOk: boolean,
 *   hasReview: boolean, hasTarget: boolean, hasForbidden: boolean, flagsInEnv: number, pushPublicKey: boolean, envFiles: number, problems: string[] }>}
 */
export async function servedBundle(app, env = process.env) {
  const target = TARGETS.review;
  const version = await get(app.origin, '/version.json');
  let info = null;
  try { info = JSON.parse(version.text); } catch { /* no es JSON: la candidata no se generó con cloudflare-build */ }
  const index = await get(app.origin, '/');
  const files = [{ name: 'index.html', text: index.text }];
  const queue = assetReferences(index.text);
  const seen = new Set();
  let missing = 0;
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const r = await get(app.origin, `/${path}`);
    if (r.status !== 200 || r.type.includes('text/html')) { missing += 1; continue; }
    files.push({ name: path, text: r.text });
    if (path.endsWith('.js')) for (const ref of assetReferences(r.text)) if (!seen.has(ref)) queue.push(ref);
  }
  const report = checkBundle(files, target, { expectVapid: null });
  const want = expectedCommit(env);
  const commit = info?.commit ?? null;
  const problems = [...report.problems];
  if (!info || info.target !== 'review' || info.supabase_ref !== target.supabaseRef) problems.push('version.json no es de la candidata de revisión');
  if (missing) problems.push(`${missing} módulos referenciados no se pudieron descargar`);
  const commitOk = Boolean(want && commit && commit.startsWith(want) && info?.dirty === false);
  const effectiveOn = BUILD_FLAGS.filter((k) => flagIsOn(info?.flags?.[k]) || report.facts?.flags?.[k]?.effective === true).length;
  const allText = files.map((f) => f.text).join('\n');
  return {
    outDir: null,
    served: true,
    commit,
    expectedCommit: want,
    commitOk,
    hasReview: allText.includes(target.supabaseRef),
    hasTarget: allText.includes(`${target.supabaseRef}.supabase.co`),
    hasForbidden: allText.includes(TARGETS.production.supabaseRef),
    flagsInEnv: effectiveOn,
    pushPublicKey: info?.push_public_key === true,
    envFiles: problems.filter((p) => /archivo no publicable/.test(p)).length,
    problems,
  };
}

/** Lanza si lo servido no es la candidata esperada; así ninguna prueba crea cuentas QA contra un paquete equivocado. */
export async function assertServedCandidate(app, env = process.env) {
  const bundle = await servedBundle(app, env);
  if (!bundle.commitOk) throw new Error(`Cloudflare sirve ${bundle.commit ?? 'un paquete sin version.json'}; se esperaba ${bundle.expectedCommit ?? '?'} sin árbol sucio`);
  if (bundle.problems.length) throw new Error(`paquete servido no apto: ${bundle.problems.join('; ')}`);
  return bundle;
}

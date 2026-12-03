// Verifica el paquete que Cloudflare SIRVE realmente (no la compilación local).
//   node scripts/hosting/cloudflare-verify-served.mjs --target review|production [--url <origen>] [--commit <sha>] [--json <archivo>]
// Comprueba: identidad (version.json y <meta genesis-build> = commit esperado y destino), todos los módulos alcanzables desde
// index.html (destino de Supabase, compuertas efectivas, sin secretos), cabeceras (no indexación en revisión, service worker
// sin caché), rutas profundas y recarga directa (index.html 200), `_redirects` no publicado y respuesta a un asset inexistente
// (documenta la alternativa SPA). Solo lecturas HTTP públicas; no inicia sesión ni toca Supabase.
import { writeFileSync } from 'node:fs';
import { assetReferences, checkBundle } from './cloudflare-bundle-check.mjs';
import { resolveTarget } from './cloudflare-targets.mjs';

const argValue = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const target = resolveTarget(argValue('--target'));
const origin = (argValue('--url') ?? target.url).replace(/\/+$/, '');
const expectedCommit = argValue('--commit');
const jsonOut = argValue('--json');

const results = [];
const record = (id, description, pass, observed) => {
  results.push({ id, description, pass: Boolean(pass), observed });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} | ${description} | ${observed}`);
};
const get = async (path, init = {}) => {
  const response = await fetch(`${origin}${path}`, { redirect: 'manual', cache: 'no-store', ...init });
  const text = await response.text();
  return { status: response.status, type: response.headers.get('content-type') ?? '', headers: response.headers, text };
};

// Identidad
const index = await get('/', { headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } });
record('S.1', 'index.html servido', index.status === 200 && index.type.includes('text/html'), `${index.status} ${index.type}`);
const version = await get('/version.json');
let info = null;
try { info = JSON.parse(version.text); } catch { /* sin version.json */ }
record('S.2', 'version.json del destino', info?.target === target.key && info?.supabase_ref === target.supabaseRef && info?.worker === target.worker,
  info ? `${info.target} · ${info.worker} · ${info.supabase_ref} · ${info.source}` : `HTTP ${version.status}`);
if (expectedCommit) {
  record('S.3', 'commit servido = commit esperado', info?.commit?.startsWith(expectedCommit) && !info?.dirty, `${info?.commit ?? '—'}${info?.dirty ? ' (dirty)' : ''}`);
}
const meta = index.text.match(/<meta name="genesis-build" content="([^"]+)"/)?.[1] ?? null;
record('S.4', '<meta genesis-build> coherente con version.json', meta && info && meta.startsWith(`${target.key} ${info.commit.slice(0, 12)}`), meta ?? 'ausente');

// Paquete alcanzable
const files = [{ name: 'index.html', text: index.text }];
const queue = assetReferences(index.text);
const seen = new Set();
let missing = 0;
while (queue.length) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  seen.add(path);
  const r = await get(`/${path}`);
  const isAsset = r.status === 200 && !r.type.includes('text/html');
  if (!isAsset) { missing += 1; continue; }
  files.push({ name: path, text: r.text });
  if (path.endsWith('.js')) for (const ref of assetReferences(r.text)) if (!seen.has(ref)) queue.push(ref);
}
for (const extra of ['genesis-sw.js', 'manifest.webmanifest']) {
  const r = await get(`/${extra}`);
  if (r.status === 200) files.push({ name: extra, text: r.text });
}
record('S.5', 'módulos alcanzables descargados sin faltantes', missing === 0 && files.length > 10, `${files.length} archivos, ${missing} faltantes`);
const report = checkBundle(files, target, { expectVapid: target.vapidPublicKey ? true : null });
record('S.6', 'paquete: destino, compuertas efectivas y sin secretos', report.ok, report.ok
  ? `Supabase ${target.supabaseRef}; ${Object.entries(report.facts.flags).map(([k, v]) => `${k}=${v.effective}`).join(', ')}; VAPID ${report.facts.vapid}`
  : report.problems.join(' | '));

// Cabeceras y rutas
const robotsHeader = index.headers.get('x-robots-tag');
record('S.7', target.indexable ? 'sin política de no indexación (igual que Netlify)' : 'no indexación en revisión (X-Robots-Tag)',
  target.indexable ? !robotsHeader : /noindex/.test(robotsHeader ?? ''), robotsHeader ?? 'sin cabecera');
if (!target.indexable) {
  const robots = await get('/robots.txt');
  record('S.8', 'robots.txt de revisión', robots.status === 200 && /Disallow: \//.test(robots.text) && !robots.type.includes('text/html'), `${robots.status} ${robots.type}`);
}
const sw = await get('/genesis-sw.js');
record('S.9', 'service worker JavaScript sin caché', sw.status === 200 && /javascript/.test(sw.type) && /no-cache/.test(sw.headers.get('cache-control') ?? ''),
  `${sw.status} ${sw.type} · ${sw.headers.get('cache-control')}`);
record('S.10', 'cabeceras de seguridad', index.headers.get('x-content-type-options') === 'nosniff' && index.headers.get('x-frame-options') === 'DENY',
  `nosniff=${index.headers.get('x-content-type-options')} frame=${index.headers.get('x-frame-options')}`);
for (const [i, path] of ['/coach/notifications', '/client/disciplina', '/coach/client/00000000-0000-4000-8000-000000000000?tab=overview', '/chat', '/register/athlete'].entries()) {
  const r = await get(path, { headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html' } });
  record(`S.11.${i + 1}`, `recarga directa de ${path.split('?')[0]}`, r.status === 200 && r.type.includes('text/html') && r.text.includes('id="root"'), `${r.status} ${r.type}`);
}
const redirects = await get('/_redirects');
record('S.12', '_redirects no publicado como archivo', !(redirects.status === 200 && redirects.text.trim().startsWith('/*')), `${redirects.status} ${redirects.type}`);
const ghost = await get('/assets/genesis-missing-0000000.js');
record('S.13', 'asset inexistente: alternativa SPA documentada (HTML, nunca JS de otra versión)', ghost.type.includes('text/html') || ghost.status === 404, `${ghost.status} ${ghost.type}`);

const passed = results.filter((r) => r.pass).length;
console.log(`VERIFICACIÓN SERVIDA ${target.key} (${origin}): ${passed}/${results.length}`);
if (jsonOut) {
  writeFileSync(jsonOut, `${JSON.stringify({ target: target.key, origin, checked_at: new Date().toISOString(), version: info, results }, null, 2)}\n`);
}
process.exit(passed === results.length ? 0 : 1);

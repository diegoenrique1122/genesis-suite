// Escaneo público (solo GET, sin cuentas) de los recursos servidos por una URL: index.html, sw.js, manifest y todos los
// módulos JS/CSS enlazados (recursivo por imports relativos). Busca referencias a la IA retirada y patrones de clave.
// Nunca imprime una coincidencia de clave: solo el archivo y el tipo de patrón.
// Uso: node tools/review/public-secret-scan.mjs <url> [<url> ...]
const PATTERNS = [
  ['ref:generate-athlete-analysis', /generate-athlete-analysis/],
  ['ref:gemini', /gemini/i],
  ['ref:generativelanguage', /generativelanguage\.googleapis/],
  ['key:google-api (AIza…)', /AIza[0-9A-Za-z_-]{35}/],
  ['key:VITE_GEMINI_API_KEY', /VITE_GEMINI_API_KEY/],
  ['key:service_role JWT', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS/],
  ['key:sb_secret_', /sb_secret_[A-Za-z0-9_-]{10,}/],
  ['key:VAPID_PRIVATE', /VAPID_PRIVATE_KEY/],
];

async function get(url) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
  const text = res.ok ? await res.text() : '';
  return { status: res.status, text };
}

async function scan(base) {
  const origin = new URL(base).origin;
  const queue = ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/manifest.json', '/version.json'];
  const seen = new Set();
  const findings = [];
  let files = 0;
  let bytes = 0;
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    let r;
    try { r = await get(origin + path); } catch (e) { findings.push({ path, pattern: 'fetch-error', detail: String(e.message).slice(0, 80) }); continue; }
    if (r.status !== 200 || !r.text) continue;
    files += 1;
    bytes += r.text.length;
    for (const [name, re] of PATTERNS) if (re.test(r.text)) findings.push({ path, pattern: name });
    const refs = new Set();
    for (const m of r.text.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css|mjs))"/g)) refs.add(m[1]);
    for (const m of r.text.matchAll(/["'`](\/?assets\/[A-Za-z0-9._-]+\.(?:js|css|mjs))["'`]/g)) refs.add(m[1].startsWith('/') ? m[1] : '/' + m[1]);
    for (const m of r.text.matchAll(/(?:import\(|from\s*)["'](\.\/[A-Za-z0-9._-]+\.js)["']/g)) refs.add(new URL(m[1], origin + path).pathname);
    for (const ref of refs) if (!seen.has(ref)) queue.push(ref);
  }
  return { url: origin, files, bytes, findings };
}

const urls = process.argv.slice(2);
if (!urls.length) { console.error('uso: public-secret-scan.mjs <url> [...]'); process.exit(2); }
let failed = false;
for (const url of urls) {
  const out = await scan(url);
  const refs = out.findings.filter((f) => f.pattern.startsWith('ref:'));
  const keys = out.findings.filter((f) => f.pattern.startsWith('key:'));
  const errs = out.findings.filter((f) => f.pattern === 'fetch-error');
  console.log(`${keys.length || errs.length ? 'FAIL' : 'PASS'} ${out.url}: ${out.files} archivos, ${out.bytes} bytes; claves=${keys.length}, referencias IA=${refs.length}, errores=${errs.length}`);
  for (const f of out.findings) console.log(`  - ${f.pattern} en ${f.path}${f.detail ? ` (${f.detail})` : ''}`);
  if (keys.length || errs.length) failed = true;
}
process.exit(failed ? 1 : 0);

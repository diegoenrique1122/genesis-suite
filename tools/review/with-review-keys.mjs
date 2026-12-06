// Ejecuta un arnés de revisión con las claves del proyecto AISLADO genesis-f5-review (tmavvpogmyhecocmhrtz) solo en memoria.
//   node tools/review/with-review-keys.mjs [--with-secret] <script.mjs> [argumentos...]
// - Comprueba que el CLI de esta copia de trabajo está enlazado al proyecto de revisión y que ninguna variable lo redirige.
// - Pide las claves con `supabase projects api-keys` (API de gestión), sin escribirlas en disco ni imprimirlas.
// - Las entrega al proceso hijo como GENESIS_REVIEW_PUBLIC_KEY / GENESIS_REVIEW_ADMIN_KEY y filtra su salida: cualquier
//   aparición de una clave se sustituye por <secreto> antes de mostrarse.
// - Con --with-secret (opcional, solo para probar funciones Edge con autoridad de servidor) pide también la clave secreta
//   (sb_secret_…, con --reveal) y la anónima heredada, y las entrega como GENESIS_REVIEW_SECRET_KEY / GENESIS_REVIEW_ANON_KEY.
// Nunca apunta a producción (kfcprkjhlcimdfcxputm).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REF = 'tmavvpogmyhecocmhrtz';
const NAME = 'genesis-f5-review';
const REPO = resolve(import.meta.dirname, '..', '..');
const die = (message) => { console.error(`CLAVES: ${message}`); process.exit(2); };

const argv = process.argv.slice(2);
const withSecret = argv[0] === '--with-secret';
const [script, ...args] = withSecret ? argv.slice(1) : argv;
if (!script) die('uso: node tools/review/with-review-keys.mjs [--with-secret] <script.mjs> [argumentos...]');
if (!existsSync(resolve(REPO, script))) die(`no existe ${script}`);

for (const name of ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES']) {
  if (process.env[name]) die(`la variable ${name} está definida; desactívala antes de continuar.`);
}
const refFile = resolve(REPO, 'supabase/.temp/project-ref');
const linkedFile = resolve(REPO, 'supabase/.temp/linked-project.json');
if (!existsSync(refFile) || readFileSync(refFile, 'utf8').trim() !== REF) die(`el CLI no está enlazado a ${REF}. Detenido.`);
if (existsSync(linkedFile)) {
  const linked = JSON.parse(readFileSync(linkedFile, 'utf8'));
  if (linked.ref !== REF || linked.name !== NAME) die(`linked-project.json no corresponde a ${NAME}. Detenido.`);
}

const listed = spawnSync(`npx --no-install supabase projects api-keys --project-ref ${REF}${withSecret ? ' --reveal' : ''} -o json`, {
  cwd: REPO, shell: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
});
let keys;
try { keys = JSON.parse(listed.stdout); } catch { die('el CLI no devolvió la lista de claves (¿sesión del CLI caducada?).'); }
const pick = (predicate) => keys.find(predicate)?.api_key;
const publicKey = pick((k) => k.type === 'publishable' && /^sb_publishable_/.test(k.api_key ?? ''))
  ?? pick((k) => k.name === 'anon' && /^eyJ/.test(k.api_key ?? ''));
const adminKey = pick((k) => k.name === 'service_role' && /^eyJ/.test(k.api_key ?? ''));
if (!publicKey || !adminKey) die('faltan la clave pública o la de servicio del proyecto de revisión.');
const extra = {};
if (withSecret) {
  extra.GENESIS_REVIEW_SECRET_KEY = pick((k) => k.type === 'secret' && /^sb_secret_[\w-]{20,}$/.test(k.api_key ?? ''));
  extra.GENESIS_REVIEW_ANON_KEY = pick((k) => k.name === 'anon' && /^eyJ/.test(k.api_key ?? ''));
  if (!extra.GENESIS_REVIEW_SECRET_KEY || !extra.GENESIS_REVIEW_ANON_KEY) die('faltan la clave secreta o la anónima del proyecto de revisión.');
}

const secrets = [publicKey, adminKey, ...Object.values(extra)];
const scrub = (chunk) => {
  let text = chunk.toString('utf8');
  for (const secret of secrets) text = text.split(secret).join('<secreto>');
  return text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>');
};

const child = spawn(process.execPath, [resolve(REPO, script), ...args], {
  cwd: REPO,
  env: { ...process.env, GENESIS_REVIEW_PUBLIC_KEY: publicKey, GENESIS_REVIEW_ADMIN_KEY: adminKey, ...extra },
  stdio: ['inherit', 'pipe', 'pipe'],
});
child.stdout.on('data', (d) => process.stdout.write(scrub(d)));
child.stderr.on('data', (d) => process.stderr.write(scrub(d)));
child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 1));

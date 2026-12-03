// Bloqueo reversible de la interfaz antigua de Netlify (legacy-origin-gate.sql): estado, comprobación HTTP, aplicación y retirada.
//   node tools/release/transition/gate.mjs --target local   status|check|apply|revert|cycle   (laboratorio genesis-restore)
//   node tools/review/with-review-keys.mjs tools/release/transition/gate.mjs --target review  status|check|apply|revert|cycle
//   node tools/release/transition/gate.mjs --target production --ref kfcprkjhlcimdfcxputm status|check|apply|revert
//     (producción: solo desde una copia cuyo CLI esté enlazado a producción; la clave pública se pide al CLI, en memoria)
// `check` envía lecturas anónimas inocuas (users_master?select=id&limit=1 → [] o 401 según permisos; nunca datos) con distintos orígenes y comprueba que
// solo los de Netlify reciben 503 GENESIS_MOVED cuando el bloqueo está activo. `cycle` = aplicar, comprobar, revertir y
// comprobar que todo vuelve al estado previo (rol authenticator, esquema y huella de catálogo public/private).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FINGERPRINT_SQL, REFS, REPO, arg, assertLinked, cliQuery, cliRows, fail, psqlContainer, redact } from '../release-common.mjs';

const target = arg('--target', { required: true });
const action = process.argv.find((a) => ['status', 'check', 'apply', 'revert', 'cycle'].includes(a)) ?? 'status';
const GATE = readFileSync(resolve(import.meta.dirname, 'legacy-origin-gate.sql'), 'utf8');
const REVERT = readFileSync(resolve(import.meta.dirname, 'legacy-origin-gate.revert.sql'), 'utf8');
const LOCAL = 'supabase_db_genesis-restore';

let api; let publicKey;
let sql;
if (target === 'local') {
  const status = spawnSync('npx --no-install supabase status --workdir .lab/restore -o json', { cwd: REPO, shell: true, encoding: 'utf8' });
  const s = JSON.parse(status.stdout.slice(status.stdout.indexOf('{')));
  api = s.API_URL; publicKey = s.ANON_KEY;
  sql = (text) => { const r = psqlContainer(LOCAL, text, { single: false, tuples: true }); if (r.status !== 0) fail(redact(r.stderr).slice(0, 600)); return r.stdout.trim().split('\n').filter(Boolean); };
} else if (target === 'review' || target === 'production') {
  const ref = target === 'review' ? REFS.review : arg('--ref', { required: true });
  if (target === 'production' && ref !== REFS.production) fail('producción exige --ref kfcprkjhlcimdfcxputm.');
  assertLinked(ref);
  api = `https://${ref}.supabase.co`;
  publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
  if (target === 'production' || !publicKey) {
    const listed = spawnSync(`npx --no-install supabase projects api-keys --project-ref ${ref} -o json`, { cwd: REPO, shell: true, encoding: 'utf8' });
    const keys = JSON.parse(listed.stdout);
    publicKey = keys.find((k) => k.type === 'publishable')?.api_key ?? keys.find((k) => k.name === 'anon')?.api_key;
  }
  if (!publicKey) fail('sin clave pública del destino.');
  sql = (text) => {
    if (/^\s*(select|with)\b/i.test(text)) return cliRows(text).map((row) => Object.values(row).map(String).join('|'));
    const r = cliQuery(text);
    if (r.status !== 0) fail(redact(`${r.stdout}${r.stderr}`).slice(0, 600));
    return [];
  };
} else fail('--target local|review|production');

const STATUS_SQL = `select concat_ws('|',
  coalesce((select string_agg(c, ',' order by c) from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.%'), 'sin pgrst'),
  (select count(*) from pg_namespace where nspname = 'genesis_transition'),
  (select md5((${FINGERPRINT_SQL.replace(/ as fingerprint$/, '')})::text)))`;
const status = () => { const [pgrst, schema, fp] = sql(STATUS_SQL).pop().split('|'); return { pgrst, schema: Number(schema), catalog_md5: fp }; };

const ORIGINS = [
  ['https://genesis-os-pro.netlify.app', true],
  ['https://main--genesis-os-pro.netlify.app', true],
  ['https://6b0cf5da7319addf2c27d645--genesis-os-pro.netlify.app', true],
  ['https://genesis-os.diegoenrique1122.workers.dev', false],
  ['https://genesis-os-review.diegoenrique1122.workers.dev', false],
  ['https://genesis-os-pro.netlify.app.example.com', false],
  [null, false],
];
async function probe(origin, path = '/rest/v1/users_master?select=id&limit=1', method = 'GET', body) {
  const headers = { apikey: publicKey, Authorization: `Bearer ${publicKey}`, Accept: 'application/json' };
  if (!publicKey.startsWith('eyJ')) delete headers.Authorization;
  if (origin) headers.Origin = origin;
  if (body) headers['Content-Type'] = 'application/json';
  // PostgREST recarga la configuración de forma asíncrona: se reintenta brevemente hasta estabilizar.
  const r = await fetch(`${api}${path}`, { method, headers, body });
  const text = await r.text();
  let code = null;
  try { code = JSON.parse(text).code ?? null; } catch { /* cuerpo no JSON */ }
  return { status: r.status, code };
}
async function check(expectActive) {
  const results = [];
  for (const [origin, isLegacy] of ORIGINS) {
    const blocked = expectActive && isLegacy;
    let got;
    for (let i = 0; i < 20; i += 1) {
      got = await probe(origin);
      if ((got.status === 503 && got.code === 'GENESIS_MOVED') === blocked) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    // Permitido = responde como sin bloqueo (la lectura anónima de prueba da 200 [] o 401 según los permisos del proyecto).
    const pass = blocked ? got.status === 503 && got.code === 'GENESIS_MOVED' : got.status !== 503 && got.code !== 'GENESIS_MOVED';
    results.push({ origin: origin ?? '(sin Origin)', expected: blocked ? '503 GENESIS_MOVED' : 'sin bloqueo', observed: `${got.status}${got.code ? ` ${got.code}` : ''}`, pass });
  }
  // Escritura por RPC desde el origen antiguo (sin sesión): con el bloqueo, 503 antes de llegar a la función.
  // La función debe existir ANTES y DESPUÉS del lote F1–F4 (el bloqueo se aplica en producción antes del lote): con una
  // función inexistente PostgREST responde 404 PGRST202 sin ejecutar db_pre_request. genesis_platform_signature la usa la
  // interfaz antigua, ninguna de las 9 migraciones la toca y anon no tiene EXECUTE (sin bloqueo: 401 42501, nada se escribe).
  const rpc = await probe('https://genesis-os-pro.netlify.app', '/rest/v1/rpc/genesis_platform_signature', 'POST', JSON.stringify({ p_visible: true }));
  const rpcPass = expectActive ? rpc.status === 503 && rpc.code === 'GENESIS_MOVED' : rpc.status !== 503;
  results.push({ origin: 'https://genesis-os-pro.netlify.app (RPC POST)', expected: expectActive ? '503 GENESIS_MOVED' : 'sin 503', observed: `${rpc.status}${rpc.code ? ` ${rpc.code}` : ''}`, pass: rpcPass });
  for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.origin} → esperado ${r.expected} · observado ${r.observed}`);
  return results.every((r) => r.pass);
}

const before = status();
console.log(`BLOQUEO NETLIFY · ${target} · ${api.replace(/^https?:\/\//, '')} · rol authenticator: ${before.pgrst} · esquema genesis_transition: ${before.schema ? 'sí' : 'no'}`);
if (action === 'status') process.exit(0);
if (action === 'check') process.exit((await check(before.schema > 0 && before.pgrst.includes('genesis_transition'))) ? 0 : 1);
if (action === 'apply') { sql(GATE); const s = status(); console.log(`  aplicado · ${s.pgrst}`); process.exit((await check(true)) ? 0 : 1); }
if (action === 'revert') { sql(REVERT); const s = status(); console.log(`  retirado · ${s.pgrst}`); process.exit((await check(false)) && s.schema === 0 ? 0 : 1); }
// cycle
if (before.schema || before.pgrst !== 'sin pgrst') fail('cycle exige partir sin bloqueo y sin pgrst.* en authenticator.');
const offOk = await check(false);
sql(GATE);
const on = status();
const onOk = await check(true);
sql(GATE); // idempotencia
const again = status();
sql(REVERT);
const after = status();
const offAgainOk = await check(false);
const cycle = {
  sin_bloqueo_inicial: offOk,
  activo_bloquea_solo_netlify: onOk,
  catalogo_publico_intacto_con_bloqueo: on.catalog_md5 === before.catalog_md5,
  idempotente: JSON.stringify(again) === JSON.stringify(on),
  retirada_restablece_rol_y_esquema: after.pgrst === before.pgrst && after.schema === 0,
  catalogo_igual_tras_retirar: after.catalog_md5 === before.catalog_md5,
  sin_bloqueo_tras_retirar: offAgainOk,
};
console.log(`  ciclo: ${Object.entries(cycle).map(([k, v]) => `${k}=${v}`).join(' · ')}`);
process.exit(Object.values(cycle).every(Boolean) ? 0 : 1);

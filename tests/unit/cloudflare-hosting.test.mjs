// Migración a Cloudflare · destinos, entorno de compilación, comprobación del paquete, Netlify y recuperación de paquetes antiguos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PRODUCTION_VAPID_PUBLIC_KEY, TARGETS, buildEnvironment, classifyPublicKey, headersFile, resolveTarget, robotsFile,
} from '../../scripts/hosting/cloudflare-targets.mjs';
import { assetReferences, checkBundle, inlinedEnvValues } from '../../scripts/hosting/cloudflare-bundle-check.mjs';
import { netlifyShouldBuild } from '../../scripts/hosting/netlify-ignore.mjs';
import {
  STALE_BUNDLE_RELOAD_KEY, STALE_BUNDLE_RELOAD_WINDOW_MS, installStaleBundleRecovery, shouldReloadForStaleBundle,
} from '../../src/services/staleBundleRecovery.js';

const jwt = (claims) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.c2lnbmF0dXJlLXBydWViYQ`;
const review = TARGETS.review;
const production = TARGETS.production;

test('revisión y producción son Workers, proyectos y directorios distintos', () => {
  assert.notEqual(review.worker, production.worker);
  assert.notEqual(review.supabaseRef, production.supabaseRef);
  assert.notEqual(review.outDir, production.outDir);
  assert.equal(review.wranglerEnv, 'review');
  assert.equal(production.wranglerEnv, null);
  // Workers Builds: el Worker con entorno se llama <name>-<entorno>; revisión = genesis-os + -review.
  assert.equal(review.worker, `${production.worker}-${review.wranglerEnv}`);
  assert.throws(() => resolveTarget('staging'), /destino desconocido/);
  const wrangler = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal((wrangler.match(/"name": "/g) ?? []).length, 1);
  assert.match(wrangler, /"name": "genesis-os"/);
  assert.match(wrangler, /"review": {/);
  assert.match(wrangler, /"directory": "\.\/dist-cloudflare\/review"/);
  assert.match(wrangler, /"directory": "\.\/dist-cloudflare\/production"/);
  assert.equal((wrangler.match(/"not_found_handling": "single-page-application"/g) ?? []).length, 2);
});

test('la clave VAPID pública de producción es la de netlify.toml', () => {
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.equal(toml.match(/VITE_GENESIS_VAPID_PUBLIC_KEY = "([^"]+)"/)[1], PRODUCTION_VAPID_PUBLIC_KEY);
});

test('las compuertas siguen apagadas en ambos destinos', () => {
  for (const target of [review, production]) {
    assert.deepEqual(target.flags, { VITE_TRAINER_PRO_V2_WRITE: 'false', VITE_COACH_ATHLETE_INVITATIONS: 'false' });
  }
});

test('clave pública: solo anon o publishable del proyecto destino', () => {
  assert.equal(classifyPublicKey('', review.supabaseRef).ok, false);
  assert.match(classifyPublicKey('sb_secret_abcdefgh123', review.supabaseRef).reason, /SECRETA/);
  assert.deepEqual(classifyPublicKey('sb_publishable_abcDEF123_x', review.supabaseRef), { ok: true, kind: 'publishable', needsOnlineCheck: true });
  assert.match(classifyPublicKey(jwt({ role: 'service_role', ref: review.supabaseRef }), review.supabaseRef).reason, /service_role/);
  assert.match(classifyPublicKey(jwt({ role: 'anon', ref: production.supabaseRef }), review.supabaseRef).reason, /otro proyecto/);
  assert.deepEqual(classifyPublicKey(jwt({ role: 'anon', ref: review.supabaseRef }), review.supabaseRef), { ok: true, kind: 'jwt-anon', needsOnlineCheck: false });
});

test('entorno de compilación: URL del destino, compuertas versionadas y variables VITE ajenas descartadas', () => {
  const { env, errors, dropped } = buildEnvironment(review, {
    PATH: '/bin', VITE_SUPABASE_ANON_KEY: 'k', VITE_GEMINI_API_KEY: 'AIza-no', VITE_OTRA: 'x',
  });
  assert.deepEqual(errors, []);
  assert.equal(env.VITE_SUPABASE_URL, 'https://tmavvpogmyhecocmhrtz.supabase.co');
  assert.equal(env.VITE_TRAINER_PRO_V2_WRITE, 'false');
  assert.equal(env.VITE_COACH_ATHLETE_INVITATIONS, 'false');
  assert.equal(env.PATH, '/bin');
  assert.equal('VITE_GEMINI_API_KEY' in env, false);
  assert.deepEqual(dropped, ['VITE_GEMINI_API_KEY', 'VITE_OTRA']);
  assert.equal('VITE_GENESIS_VAPID_PUBLIC_KEY' in env, false);

  const prod = buildEnvironment(production, { VITE_SUPABASE_ANON_KEY: 'k' });
  assert.equal(prod.env.VITE_SUPABASE_URL, 'https://kfcprkjhlcimdfcxputm.supabase.co');
  assert.equal(prod.env.VITE_GENESIS_VAPID_PUBLIC_KEY, PRODUCTION_VAPID_PUBLIC_KEY);

  assert.match(buildEnvironment(review, { VITE_SUPABASE_URL: 'https://kfcprkjhlcimdfcxputm.supabase.co' }).errors[0], /no coincide/);
  assert.match(buildEnvironment(production, { VITE_TRAINER_PRO_V2_WRITE: 'true' }).errors[0], /contradice/);
  assert.match(buildEnvironment(production, { VITE_GENESIS_VAPID_PUBLIC_KEY: 'Botra' }).errors[0], /no es la versionada/);
});

test('cabeceras y robots: revisión sin indexar; service worker y versión sin caché', () => {
  assert.match(headersFile(review), /X-Robots-Tag: noindex, nofollow/);
  assert.doesNotMatch(headersFile(production), /X-Robots-Tag/);
  for (const target of [review, production]) {
    assert.match(headersFile(target), /\/genesis-sw\.js\n {2}Cache-Control: no-cache/);
    assert.match(headersFile(target), /\/version\.json\n {2}Cache-Control: no-store/);
  }
  assert.equal(robotsFile(review), 'User-agent: *\nDisallow: /\n');
  assert.equal(robotsFile(production), null);
});

const bundle = (envObject, extra = []) => [
  { name: 'index.html', text: '<html><head></head><body><div id="root"></div><script src="/assets/index-AbCdEf12.js"></script></body></html>' },
  { name: 'assets/index-AbCdEf12.js', text: `const u="https://tmavvpogmyhecocmhrtz.supabase.co";import("./Chat-ZyXwVu98.js");` },
  { name: 'assets/invitationFlags-Qq11Ww22.js', text: `var e=${envObject};` },
  ...extra,
];
const OFF = '{BASE_URL:"/",DEV:!1,MODE:"production",PROD:!0,SSR:!1,VITE_COACH_ATHLETE_INVITATIONS:"false",VITE_SUPABASE_ANON_KEY:"sb_publishable_x1y2z3w4",VITE_SUPABASE_URL:"https://tmavvpogmyhecocmhrtz.supabase.co",VITE_TRAINER_PRO_V2_WRITE:`false`}';

test('paquete correcto de revisión', () => {
  const r = checkBundle(bundle(OFF), review, { expectVapid: null });
  assert.deepEqual(r.problems, []);
  assert.equal(r.facts.flags.VITE_TRAINER_PRO_V2_WRITE.effective, false);
  assert.equal(r.facts.flags.VITE_COACH_ATHLETE_INVITATIONS.occurrences, 1);
  assert.deepEqual(inlinedEnvValues(OFF, 'VITE_TRAINER_PRO_V2_WRITE'), ['false']);
});

test('el paquete se rechaza con compuerta encendida, secretos, otro proyecto o archivos no publicables', () => {
  const on = OFF.replace('VITE_TRAINER_PRO_V2_WRITE:`false`', 'VITE_TRAINER_PRO_V2_WRITE:" TRUE "');
  assert.match(checkBundle(bundle(on), review).problems.join(), /VITE_TRAINER_PRO_V2_WRITE efectiva=true/);
  const gemini = OFF.replace('{BASE_URL', '{VITE_GEMINI_API_KEY:"AIzaSyA1234567890abcdefghijklmnopqrstuv",BASE_URL');
  const problems = checkBundle(bundle(gemini), review).problems.join();
  assert.match(problems, /Google/);
  assert.match(problems, /VITE_GEMINI_API_KEY/);
  const service = bundle(OFF, [{ name: 'assets/x-11112222.js', text: `"${jwt({ role: 'service_role', ref: 'tmavvpogmyhecocmhrtz' })}"` }]);
  assert.match(checkBundle(service, review).problems.join(), /service_role/);
  const prodRef = bundle(OFF, [{ name: 'assets/y-11112222.js', text: '"https://kfcprkjhlcimdfcxputm.supabase.co"' }]);
  assert.match(checkBundle(prodRef, review).problems.join(), /otro proyecto/);
  const files = bundle(OFF, [{ name: '_redirects', text: '/* /index.html 200' }, { name: '.env.production', text: '' }, { name: 'backup.sql', text: '' }]);
  assert.equal(checkBundle(files, review).problems.filter((p) => p.startsWith('archivo no publicable')).length, 3);
  assert.match(checkBundle(bundle(OFF), production, { expectVapid: true }).problems.join(), /no apunta a kfcprkjhlcimdfcxputm/);
});

test('referencias de assets en index.html y en módulos', () => {
  const refs = assetReferences('<script type="module" src="/assets/index-x0CDJ9ut.js"></script><link rel="stylesheet" href="/assets/index-DKCwGir5.css">import("./Chat-D-FTsiJ7.js")');
  assert.deepEqual(refs.sort(), ['assets/Chat-D-FTsiJ7.js', 'assets/index-DKCwGir5.css', 'assets/index-x0CDJ9ut.js']);
});

test('Netlify omite compilaciones salvo habilitación explícita', () => {
  assert.equal(netlifyShouldBuild({}), false);
  assert.equal(netlifyShouldBuild({ GENESIS_NETLIFY_BUILDS: 'true' }), false);
  assert.equal(netlifyShouldBuild({ GENESIS_NETLIFY_BUILDS: ' Enabled ' }), true);
});

const memoryStorage = () => {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
};

test('paquete antiguo: una sola recarga por ventana, sin bucles', () => {
  const storage = memoryStorage();
  assert.equal(shouldReloadForStaleBundle(storage, 1_000_000), true);
  assert.equal(storage.map.get(STALE_BUNDLE_RELOAD_KEY), '1000000');
  assert.equal(shouldReloadForStaleBundle(storage, 1_000_000 + STALE_BUNDLE_RELOAD_WINDOW_MS - 1), false);
  assert.equal(shouldReloadForStaleBundle(storage, 1_000_000 + STALE_BUNDLE_RELOAD_WINDOW_MS), true);
  assert.equal(shouldReloadForStaleBundle({ getItem: () => { throw new Error('bloqueado'); } }), false);
});

test('vite:preloadError recarga una vez y evita el error por defecto solo cuando recarga', () => {
  const listeners = {};
  let reloads = 0;
  const win = { addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: (n) => { delete listeners[n]; }, location: { reload: () => { reloads += 1; } } };
  const storage = memoryStorage();
  const dispose = installStaleBundleRecovery(win, storage);
  const event = () => ({ prevented: false, preventDefault() { this.prevented = true; } });
  const first = event();
  listeners['vite:preloadError'](first);
  const second = event();
  listeners['vite:preloadError'](second);
  assert.equal(reloads, 1);
  assert.equal(first.prevented, true);
  assert.equal(second.prevented, false);
  dispose();
  assert.equal(listeners['vite:preloadError'], undefined);
});

test('CLI enlazado: solo se reintenta el 5xx de la API de gestión al preparar el rol (antes de enviar el SQL)', async () => {
  const { TRANSIENT_LOGIN_ROLE } = await import('../../scripts/lab/linked-query.mjs');
  // Salida real observada el 3 dic 2026 (502 de Cloudflare delante de la API de gestión).
  assert.equal(TRANSIENT_LOGIN_ROLE.test('{"_tag":"Error","error":{"code":"LegacyDbConfigLoginRoleStatusError","message":"unexpected login role status 502: {\\"title\\":\\"Error 502: Bad gateway\\"}"}}'), true);
  assert.equal(TRANSIENT_LOGIN_ROLE.test('LegacyDbConfigLoginRoleStatusError: unexpected login role status 503'), true);
  // Permisos o autenticación del CLI: no es transitorio.
  assert.equal(TRANSIENT_LOGIN_ROLE.test('LegacyDbConfigLoginRoleStatusError: unexpected login role status 401'), false);
  assert.equal(TRANSIENT_LOGIN_ROLE.test('LegacyDbConfigLoginRoleStatusError: unexpected login role status 403'), false);
  // Errores del SQL o durante la consulta: nunca se repiten (podrían haber ejecutado algo).
  assert.equal(TRANSIENT_LOGIN_ROLE.test('ERROR: duplicate key value violates unique constraint (SQLSTATE 23505)'), false);
  assert.equal(TRANSIENT_LOGIN_ROLE.test('failed to execute query: status 502 Bad Gateway'), false);
});

test('bloqueo de Netlify: la sonda RPC de gate.mjs usa una función que el lote F1–F4 no crea ni modifica', async () => {
  // En producción el bloqueo se aplica ANTES del lote; con una función inexistente PostgREST responde 404 PGRST202 sin
  // ejecutar db_pre_request y la comprobación del paso 3 fallaría (visto en el ensayo del orden de la ventana sobre prod-E).
  const { BATCH_F1_F4 } = await import('../../tools/release/batch-f1-f4.mjs');
  const gate = readFileSync(new URL('../../tools/release/transition/gate.mjs', import.meta.url), 'utf8');
  const probes = [...gate.matchAll(/\/rest\/v1\/rpc\/([a-z0-9_]+)/g)].map((m) => m[1]);
  assert.ok(probes.length >= 1, 'gate.mjs debe sondear al menos un RPC');
  for (const name of probes) {
    for (const step of BATCH_F1_F4) {
      const sql = readFileSync(new URL(`../../${step.path}`, import.meta.url), 'utf8');
      assert.equal(sql.toLowerCase().includes(name), false, `${step.version} toca ${name}`);
    }
  }
});

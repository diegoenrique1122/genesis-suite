// F8 de diciembre · Motor de correos de extremo a extremo en el laboratorio Docker genesis-f8, SIEMPRE en simulación:
// disparo real (pg_cron → Vault → http) a las funciones Edge reales (supabase functions serve) con la copia del motor, RPC
// reales y cuentas sintéticas f0-f8e2e*@example.test (sin Auth: el arnés de F0 no envía correos).
// Pasos:
//   1. GENESIS_LAB=genesis-f8 node scripts/lab/f8-migration-cycle.mjs           (F8 aplicada, sin filas, procesamiento apagado)
//   2. F8_E2E_ENV_FILE=<fuera del repo> GENESIS_LAB=genesis-f8 node scripts/lab/f8-email-e2e.mjs --prepare
//      (copia las tres funciones y _shared a .lab/f8lab/supabase/functions y escribe el entorno: EMAIL_DELIVERY_MODE=live con
//      una clave FICTICIA para probar que la guarda bloquea el envío real, y un secreto de webhook aleatorio de esta pasada)
//   3. en otra terminal: npx supabase functions serve --workdir .lab/f8lab --no-verify-jwt --env-file <ese archivo>
//   4. F8_E2E_ENV_FILE=<el mismo> GENESIS_LAB=genesis-f8 node scripts/lab/f8-email-e2e.mjs
// Publicación: los pasos 2–4 sirven igual con GENESIS_LAB=genesis-restore (copia restaurada de producción con el lote F8 aplicado,
// workdir .lab/restore). Ahí --prepare copia TODAS las funciones del commit y usa el origen oficial de la aplicación.
// Recorridos: autenticación de las tres funciones; activar reglas sin cartera antigua; hecho nuevo → cron → envío simulado;
// webhook firmado y deduplicado; baja (GET sin cambios, página DESCRIBE/APPLY, un clic idempotente) con omisión de lo
// pendiente; caída entre envío y registro; aceptación incierta; dos procesadores a la vez con cuota global corta; pausa
// global; rebote → supresión; el procesador en Node con un espía de red (solo se permite la API local); respuestas y logs sin
// direcciones, tokens ni secretos. Limpia siempre lo suyo y deja el procesamiento apagado. Nunca imprime claves ni tokens.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal } from './f0-lib.mjs';
import { TARGETS } from '../hosting/cloudflare-targets.mjs';
import { signWebhook } from '../../src/utils/emailWebhook.js';
import { dispatchConfig, dispatchTransports, runEmailDispatch } from '../../supabase/functions/genesis-email-dispatch/processor.js';

const COPY = F0_LAB.id === 'genesis-restore';
if (F0_LAB.id !== 'genesis-f8' && !COPY) fail('solo para el laboratorio genesis-f8 o la copia genesis-restore (GENESIS_LAB).');
assertLocalTarget();
const ENV_FILE = process.env.F8_E2E_ENV_FILE ? resolve(process.env.F8_E2E_ENV_FILE) : null;
if (!ENV_FILE) fail('define F8_E2E_ENV_FILE con una ruta FUERA del repositorio (p. ej. el directorio temporal de la sesión).');
if (ENV_FILE.toLowerCase().startsWith(REPO.toLowerCase())) fail('el archivo de entorno no puede estar dentro del repositorio.');
const SERVED = ['genesis-email-dispatch', 'genesis-email-unsubscribe', 'genesis-email-webhook', '_shared'];
const APP_ORIGIN = COPY ? TARGETS.production.url : 'http://localhost:5173';
const DUMMY_KEY = 're_f8_dummy_not_a_real_key';

if (process.argv.includes('--prepare')) {
  const target = resolve(REPO, F0_LAB.workdir, 'supabase/functions');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  if (COPY) cpSync(resolve(REPO, 'supabase/functions'), target, { recursive: true });
  else for (const name of SERVED) cpSync(resolve(REPO, 'supabase/functions', name), resolve(target, name), { recursive: true });
  writeFileSync(ENV_FILE, [
    `GENESIS_APP_ORIGIN=${APP_ORIGIN}`,
    `GENESIS_FUNCTIONS_PUBLIC_URL=http://127.0.0.1:${F0_LAB.api}/functions/v1`,
    'EMAIL_DELIVERY_MODE=live',
    `EMAIL_PROVIDER_API_KEY=${DUMMY_KEY}`,
    'EMAIL_FROM_ADDRESS=envios@genesis.example',
    `EMAIL_WEBHOOK_SECRET=whsec_${randomBytes(32).toString('base64')}`,
    '',
  ].join('\n'));
  console.log(`Funciones copiadas a ${F0_LAB.workdir}/supabase/functions y entorno escrito (fuera del repositorio).`);
  console.log(`Sírvelas con: npx supabase functions serve --workdir ${F0_LAB.workdir} --no-verify-jwt --env-file "<F8_E2E_ENV_FILE>"`);
  process.exit(0);
}

const FN_ENV = Object.fromEntries(readFileSync(ENV_FILE, 'utf8').split('\n').filter((l) => l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const WEBHOOK_SECRET = FN_ENV.EMAIL_WEBHOOK_SECRET;
if (!/^whsec_/.test(WEBHOOK_SECRET || '')) fail('el archivo de entorno no tiene EMAIL_WEBHOOK_SECRET: ejecuta antes --prepare.');
for (const name of SERVED) {
  const a = resolve(REPO, 'supabase/functions', name);
  const b = resolve(REPO, F0_LAB.workdir, 'supabase/functions', name);
  if (!existsSync(b)) fail(`falta la copia servida de ${name}: ejecuta --prepare.`);
  const diff = spawnSync('git', ['diff', '--no-index', '--quiet', '--ignore-cr-at-eol', a, b], { cwd: REPO });
  if (diff.status !== 0) fail(`la copia servida de ${name} difiere del repositorio: ejecuta --prepare y reinicia el servidor.`);
}

const TAG = `f8e2e${Date.now().toString(36)}`;
const KONG = `http://supabase_kong_${F0_LAB.id}:8000`;
const WAIT_MS = Number(process.env.F8_E2E_WAIT_MS ?? 200000);
const SECRETS = ['genesis_email_url', 'genesis_email_key'];
const STARTED = new Date();
const env = (() => {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) fail('supabase status falló.');
  const out = {};
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  if (out.API_URL !== `http://127.0.0.1:${F0_LAB.api}`) fail('API local inesperada.');
  for (const key of ['SECRET_KEY', 'ANON_KEY', 'PUBLISHABLE_KEY']) if (!out[key]) fail(`falta ${key} en el estado local.`);
  return out;
})();
const FN = (name) => `${env.API_URL}/functions/v1/${name}`;
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const SUITE = text('supabase/tests/f8/10_email_engine.sql');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $f8$'));

const results = [];
const report = { at: STARTED.toISOString(), lab: F0_LAB.id, timings: {} };
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${ok ? '' : ` → ${String(detail).slice(0, 300)}`}`);
};
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const rows = (sqlText) => queryLocal(sqlText.replace(/\s+/g, ' '));
const one = (sqlText) => rows(sqlText)[0]?.join('|') ?? null;
const exec = (sqlText) => {
  const r = psqlLocal(sqlText, { single: false, tuples: true });
  if (r.status !== 0) throw new Error(`SQL falló: ${r.stderr.slice(0, 400)}`);
  return r.stdout;
};
// Bloque con el arnés y los ayudantes de la suite, CONFIRMADO (lo ven el cron y las funciones). Devuelve «k=v» emitidos.
function committed(block) {
  const out = exec(`begin;
${HARNESS}
${HELPERS}
create temp table f8e2e_out (k text primary key, v text not null);
do $e2e$
${block}
$e2e$;
select 'KV|' || k || '=' || v from f8e2e_out order by k;
commit;`);
  return Object.fromEntries(out.split('\n').filter((l) => l.startsWith('KV|')).map((l) => {
    const s = l.slice(3).trim();
    return [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)];
  }));
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const seen = { bodies: [], tokens: new Set() };

async function call(name, { method = 'POST', headers = {}, body = undefined, query = '' } = {}) {
  const response = await fetch(`${FN(name)}${query}`, { method, headers, body });
  const raw = await response.text();
  seen.bodies.push(raw);
  let json = null;
  try { json = JSON.parse(raw); } catch { /* texto */ }
  return { status: response.status, json, text: raw, headers: response.headers };
}
const dispatch = (body = {}, key = env.SECRET_KEY, method = 'POST') => call('genesis-email-dispatch', {
  method, headers: { 'Content-Type': 'application/json', ...(key ? { apikey: key } : {}) },
  body: method === 'POST' ? JSON.stringify(body) : undefined,
});
async function webhook(payload, { id = `evt_${TAG}_${Math.random().toString(36).slice(2, 10)}`, secret = WEBHOOK_SECRET, at = Math.floor(Date.now() / 1000) } = {}) {
  const body = JSON.stringify(payload);
  const signature = await signWebhook({ secret, id, timestamp: String(at), body });
  return { id, response: await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json', 'svix-id': id,
    'svix-timestamp': String(at), 'svix-signature': signature }, body }) };
}

const MINE = `(select id from auth.users where email like '%${TAG}%')`;
const outbox = (sendId) => rows(`select status, coalesce(reason, '-'), attempts, mode, coalesce(provider_message_id, '-'),
  (snapshot is null)::text from private.email_outbox where send_id = ${lit(sendId)}::uuid`)[0] ?? null;
async function waitFor(label, predicate) {
  const started = Date.now();
  while (Date.now() - started < WAIT_MS) {
    if (predicate()) {
      report.timings[label] = Date.now() - started;
      return true;
    }
    await sleep(3000);
  }
  report.timings[label] = null;
  return false;
}
// Escaneo inmediato (el del cron puede coincidir: si está ocupado, espera y repite dentro de la misma transacción).
const SCAN_RETRY = `
  loop
    j := public.genesis_email_worker('SCAN', '{}'::jsonb);
    exit when coalesce((j ->> 'busy')::boolean, false) = false or n > 40;
    n := n + 1;
    perform pg_sleep(0.25);
  end loop;`;
const scanNow = () => committed(`
declare j jsonb; n integer := 0;
begin
  ${SCAN_RETRY}
  insert into f8e2e_out values ('scan', j::text);
end`).scan;
// Premio nuevo (F7.4) + escaneo + fila APARCADA (disponible dentro de un día) en UNA transacción: ni el cron ni otro
// procesador la ven lista antes de que la prueba la reclame o la libere. Devuelve el id de envío.
const enqueueParked = (athlete) => committed(`
declare j jsonb; n integer := 0; v uuid; s uuid;
begin
  v := pg_temp.f8_badge(${lit(athlete)}::uuid, clock_timestamp());
  ${SCAN_RETRY}
  update private.email_outbox set available_at = clock_timestamp() + interval '1 day' where event_key = 'BADGE:' || v
  returning send_id into s;
  insert into f8e2e_out values ('send', coalesce(s::text, 'none'));
end`).send;
// El cron dispara en el segundo :00 de cada minuto: los pasos sensibles a carreras con él se hacen entre :05 y :45.
async function safeSecond() {
  while (new Date().getSeconds() < 5 || new Date().getSeconds() > 45) await sleep(500);
}
// Reclamo directo como lo haría un procesador (para obtener el token o simular caídas). Devuelve el elemento o null.
function claimDirect(sendId, lease) {
  const out = committed(`
declare j jsonb;
begin
  perform pg_temp.f8_only(array[pg_temp.f8_id(${lit(sendId)}::uuid)]);
  j := pg_temp.f8_claim(${lit(lease)}::uuid, 10);
  insert into f8e2e_out select 'item', i::text from jsonb_array_elements(coalesce(j -> 'items', '[]'::jsonb)) i
    where i ->> 'send_id' = ${lit(sendId)};
end`);
  const item = out.item ? JSON.parse(out.item) : null;
  if (item?.unsubscribe?.token) seen.tokens.add(item.unsubscribe.token);
  return item;
}
const settleDirect = (lease, sendId, outcome, extra = {}) => committed(`
begin
  insert into f8e2e_out values ('r', pg_temp.f8_settle(${lit(lease)}::uuid, ${lit(sendId)}::uuid, ${lit(outcome)}, ${lit(JSON.stringify(extra))}::jsonb)::text);
end`).r;
// Lo demás que hay en la cola (no de esta pasada) no debe estorbar: solo deja listos los envíos indicados.
const onlyReady = (sendIds) => committed(`
begin
  perform pg_temp.f8_only(array(select id from private.email_outbox where send_id = any (${lit(`{${sendIds.join(',')}}`)}::uuid[])));
end`);

let createdSecrets = [];
let ids = null;

async function main() {
  console.log(`F8 · correos de extremo a extremo en ${F0_LAB.id} (cron + Vault + http + Edge Runtime + RPC reales; SIMULACIÓN; datos sintéticos)`);
  const ready = one(`select concat_ws('|', to_regclass('private.email_outbox') is not null, to_regprocedure('private.genesis_email_tick()') is not null,
    (select processing_enabled from private.email_settings where id), (select delivery_mode from private.email_settings where id),
    (select count(*) from private.email_outbox) + (select count(*) from private.email_rules) + (select count(*) from private.email_campaigns),
    (select count(*) from cron.job where jobname = 'genesis-email-every-minute'))`);
  if (ready !== 't|t|f|sandbox|0|1') fail(`laboratorio no preparado (${ready}): ejecuta antes el ciclo de migración de F8.`);

  // --------------------------------------------------------------------------------------------- P. funciones servidas
  const ping = await dispatch().catch(() => null);
  if (!ping) fail('las funciones no responden: sírvelas (ver la cabecera de este script).');
  check('P.01', 'Procesador servido: con la clave secreta responde 200, procesamiento apagado, simulación y live BLOQUEADO (proyecto local)',
    ping.status === 200 && ping.json?.ok === true && ping.json?.stopped === 'PROCESSING_DISABLED' && ping.json?.mode === 'sandbox'
      && ping.json?.liveBlocked === true && ping.json?.liveBlockedReason === 'LOCAL_OR_UNKNOWN_PROJECT' && ping.json?.claimed === 0,
    JSON.stringify(ping.json));
  const denied = await Promise.all([dispatch({}, null), dispatch({}, env.ANON_KEY), dispatch({}, env.PUBLISHABLE_KEY)]);
  const get = await dispatch(null, env.SECRET_KEY, 'GET');
  const bad = await Promise.all([dispatch({ limit: 51 }), dispatch({ limit: 2, to: 'x' }), dispatch({ limit: '3' })]);
  check('P.02', 'Procesador: sin clave, anónima o publicable → 401; GET → 405; cuerpo inválido → 400',
    denied.every((r) => r.status === 401) && get.status === 405 && bad.every((r) => r.status === 400 && r.json?.code === 'EMAIL_DISPATCH_REQUEST_INVALID'),
    [...denied, get, ...bad].map((r) => r.status).join(','));
  const unsigned = await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json' }, body: '{"type":"email.delivered"}' });
  const forged = await webhook({ type: 'email.delivered', data: {} }, { secret: `whsec_${randomBytes(32).toString('base64')}` });
  const stale = await webhook({ type: 'email.delivered', data: {} }, { at: Math.floor(Date.now() / 1000) - 3600 });
  const webhookGet = await call('genesis-email-webhook', { method: 'GET' });
  check('P.03', 'Webhook: sin firma → 400, firma de otro secreto → 401, fuera de plazo → 401, GET → 405; nada registrado',
    unsigned.status === 400 && forged.response.status === 401 && forged.response.json?.code === 'SIGNATURE_INVALID'
      && stale.response.status === 401 && stale.response.json?.code === 'TIMESTAMP_OUT_OF_RANGE' && webhookGet.status === 405
      && one('select count(*) from private.email_provider_events') === '0',
    `${unsigned.status} ${forged.response.status} ${stale.response.status} ${webhookGet.status}`);
  const unsubGet = await call('genesis-email-unsubscribe', { method: 'GET', query: `?t=${'A'.repeat(43)}` });
  const preflight = await fetch(FN('genesis-email-unsubscribe'), { method: 'OPTIONS', headers: { Origin: APP_ORIGIN,
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  check('P.04', 'Baja: GET → 200 texto sin redirección ni eco del token; preflight CORS de la página permitido',
    unsubGet.status === 200 && /text\/plain/.test(unsubGet.headers.get('content-type') || '') && !unsubGet.headers.get('location')
      && !unsubGet.text.includes('A'.repeat(43)) && preflight.status < 300 && Boolean(preflight.headers.get('access-control-allow-origin')),
    `${unsubGet.status} ${preflight.status}`);

  for (const [name, value] of [[SECRETS[0], KONG], [SECRETS[1], env.SECRET_KEY]]) {
    const exists = one(`select count(*) from vault.secrets where name = ${lit(name)}`) !== '0';
    if (exists) exec(`select vault.update_secret((select id from vault.secrets where name = ${lit(name)}), ${lit(value)});`);
    else { exec(`select vault.create_secret(${lit(value)}, ${lit(name)});`); createdSecrets.push(name); }
  }
  check('P.05', 'Secretos del disparo en Vault (URL interna del laboratorio y clave secreta), sin imprimirlos',
    one(`select count(*) from vault.decrypted_secrets where name in (${SECRETS.map(lit).join(', ')}) and decrypted_secret <> ''`) === '2');

  // --------------------------------------------------------------------------------------------- semilla
  ids = committed(`
declare ce uuid; sa uuid; a uuid; u uuid; i integer;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  sa := pg_temp.f0_super_admin('${TAG}-sa');
  update public.coaches_profile set full_name = 'Marca E2E', theme_id = 'emerald', instagram_handle = '@marca.e2e' where user_id = ce;
  insert into f8e2e_out values ('ce', ce), ('sa', sa), ('cep', pg_temp.f0_coach_pid(ce)::text);
  for i in 1..12 loop
    a := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a' || i); u := pg_temp.f0_athlete_uid(a);
    perform pg_temp.f8_follow(u);
    insert into f8e2e_out values ('a' || i, a), ('u' || i, u);
  end loop;
  -- Hechos antiguos (antes de activar las reglas): un premio de hace 2 días y un programa activado hace 10.
  perform pg_temp.f8_badge((select v::uuid from f8e2e_out where k = 'a12'), clock_timestamp() - interval '2 days');
  perform pg_temp.f8_program((select v::uuid from f8e2e_out where k = 'a11'), clock_timestamp() - interval '10 days',
    clock_timestamp() + interval '60 days', clock_timestamp() - interval '10 days');
end`);
  if (!ids.ce || !ids.u12) fail('la semilla no devolvió las cuentas.');

  // --------------------------------------------------------------------------------------------- E.01 activación sin cartera
  const enable = committed(`
declare r1 text; r2 text;
begin
  r1 := pg_temp.f8s(${lit(ids.ce)}::uuid, 'RULE_SET', '{"trigger":"BADGE_AWARDED","enabled":true}');
  r2 := pg_temp.f8s(${lit(ids.ce)}::uuid, 'RULE_SET', '{"trigger":"PROGRAM_ACTIVATED","enabled":true}');
  insert into f8e2e_out values ('r', r1 || ' / ' || r2);
end`);
  exec('update private.email_settings set processing_enabled = true where id;');
  const scanned = JSON.parse(scanNow() || '{}');
  check('E.01', 'Activar reglas no encola la cartera antigua (premio de hace 2 días, programa de hace 10): escaneo hecho y cero envíos',
    !/ERR:/.test(enable.r) && scanned.scanned !== false && one(`select count(*) from private.email_outbox where recipient_id in ${MINE}`) === '0',
    `${enable.r} ${JSON.stringify(scanned)}`);

  // --------------------------------------------------------------------------------------------- E.02 hecho nuevo → cron → envío
  const award1 = committed(`begin insert into f8e2e_out values ('v', pg_temp.f8_badge(${lit(ids.a1)}::uuid, clock_timestamp())::text); end`).v;
  const ok2 = await waitFor('E.02', () => {
    const s = one(`select status from private.email_outbox where event_key = ${lit(`BADGE:${award1}`)}`);
    return s === 'sandbox_logged';
  });
  const send1 = one(`select send_id from private.email_outbox where event_key = ${lit(`BADGE:${award1}`)}`);
  const row1 = send1 ? outbox(send1) : null;
  const ev1 = send1 ? rows(`select e.kind, coalesce(e.detail ->> 'transport', '-'), coalesce(e.detail ->> 'live_blocked', '-')
    from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid order by e.id`) : [];
  const runs = one(`select count(*) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
    where j.jobname = 'genesis-email-every-minute' and d.start_time >= ${lit(STARTED.toISOString())}::timestamptz and d.status = 'succeeded'`);
  check('E.02', 'Premio nuevo → el cron lo encola y lo despacha la función real: SANDBOX_LOGGED, transporte de simulación, live bloqueado, sin id del proveedor y sin instantánea',
    ok2 && row1?.[0] === 'sandbox_logged' && row1?.[2] === '1' && row1?.[3] === 'sandbox' && row1?.[4] === '-' && row1?.[5] === 'true'
      && ev1.some((e) => e[0] === 'CLAIMED') && ev1.some((e) => e[0] === 'SANDBOX_LOGGED' && e[1] === 'sandbox' && e[2] === 'true')
      && Number(runs) >= 1,
    `${JSON.stringify(row1)} ${JSON.stringify(ev1)} runs=${runs}`);

  // --------------------------------------------------------------------------------------------- E.03 webhook
  const d1 = await webhook({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'sbx_1', tags: [{ name: 'send_id', value: send1 }] } });
  const d1again = await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json', 'svix-id': d1.id,
    'svix-timestamp': String(Math.floor(Date.now() / 1000)), 'svix-signature': await signWebhook({ secret: WEBHOOK_SECRET, id: d1.id,
      timestamp: String(Math.floor(Date.now() / 1000)), body: JSON.stringify({ type: 'email.delivered', data: { tags: [{ name: 'send_id', value: send1 }] } }) }) },
  body: JSON.stringify({ type: 'email.delivered', data: { tags: [{ name: 'send_id', value: send1 }] } }) });
  const evCount = one(`select count(*) from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid`);
  check('E.03', 'Webhook firmado: entregado (simulado) aplicado una vez; el mismo id de evento repetido es duplicado y no cambia estados',
    d1.response.status === 200 && d1.response.json?.effect === 'DELIVERED' && outbox(send1)?.[0] === 'delivered'
      && d1again.status === 200 && d1again.json?.duplicate === true
      && one(`select count(*) from private.email_provider_events where event_id = ${lit(d1.id)}`) === '1'
      && evCount === one(`select count(*) from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid`),
    `${d1.response.status} ${JSON.stringify(d1.response.json)} ${d1again.status} ${JSON.stringify(d1again.json)}`);

  // --------------------------------------------------------------------------------------------- E.04 baja
  // El procesador «de la prueba» reclama el envío (para conocer su token, que solo viaja en el correo) y lo registra.
  const send2 = enqueueParked(ids.a2);
  const leaseA = '0000f8e2-0000-4000-8000-000000000001';
  const item2 = claimDirect(send2, leaseA);
  settleDirect(leaseA, send2, 'SANDBOX_LOGGED', { detail: { transport: 'sandbox' } });
  const token = item2?.unsubscribe?.token;
  const pending2 = enqueueParked(ids.a2);
  const consent = () => one(`select granted::text from private.email_coach_consents where athlete_user_id = ${lit(ids.u2)}::uuid
    and coach_id = ${lit(ids.cep)}::uuid and purpose = 'COACH_FOLLOW_UP'`);
  const used = () => one(`select (used_at is not null)::text from private.email_unsubscribe_tokens t join private.email_outbox o on o.id = t.outbox_id
    where o.send_id = ${lit(send2)}::uuid`);
  const g = await call('genesis-email-unsubscribe', { method: 'GET', query: `?t=${token}` });
  const describe = await call('genesis-email-unsubscribe', { headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'DESCRIBE', token }) });
  const beforeApply = { consent: consent(), used: used(), pending: outbox(pending2)?.[0] };
  check('E.04', 'Baja: GET y la página (DESCRIBE) no cambian nada; muestran propósito y remitente sin direcciones',
    Boolean(token) && g.status === 200 && describe.status === 200 && describe.json?.ok === true && describe.json?.purpose === 'COACH_FOLLOW_UP'
      && describe.json?.sender === 'Marca E2E' && describe.json?.alreadyApplied === false
      && beforeApply.consent === 'true' && beforeApply.used === 'false' && beforeApply.pending === 'queued',
    `${g.status} ${JSON.stringify(describe.json)} ${JSON.stringify(beforeApply)}`);
  const oneClick = await call('genesis-email-unsubscribe', { query: `?t=${token}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const eventsAfter = one(`select count(*) from private.email_coach_consent_events where athlete_user_id = ${lit(ids.u2)}::uuid`);
  const again = await call('genesis-email-unsubscribe', { query: `?t=${token}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const page = await call('genesis-email-unsubscribe', { headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'APPLY', token }) });
  check('E.05', 'Baja de un clic (POST sin sesión): retira el seguimiento de ESE coach, omite lo pendiente (CONSENT_REVOKED) y es idempotente',
    oneClick.status === 200 && consent() === 'false' && used() === 'true'
      && outbox(pending2)?.[0] === 'skipped' && outbox(pending2)?.[1] === 'CONSENT_REVOKED'
      && again.status === 200 && page.json?.ok === true && page.json?.applied === false
      && one(`select count(*) from private.email_coach_consent_events where athlete_user_id = ${lit(ids.u2)}::uuid`) === eventsAfter,
    `${oneClick.status} ${consent()} ${used()} ${JSON.stringify(outbox(pending2))} ${again.status} ${JSON.stringify(page.json)}`);
  const invalid = await call('genesis-email-unsubscribe', { query: `?t=${'B'.repeat(43)}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const noBody = await call('genesis-email-unsubscribe', { query: `?t=${token}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' });
  check('E.06', 'Baja: token desconocido → 400 sin pistas; POST sin el cuerpo de RFC 8058 → 400 sin tocar la base',
    invalid.status === 400 && noBody.status === 400, `${invalid.status} ${noBody.status}`);

  // --------------------------------------------------------------------------------------------- E.07 caída entre envío y registro
  const send3 = enqueueParked(ids.a3);
  const leaseB = '0000f8e2-0000-4000-8000-000000000002';
  const item3 = claimDirect(send3, leaseB);
  // El «proceso» cae sin liquidar; su arriendo vence (se adelanta el reloj del arriendo, no el del envío).
  exec(`update private.email_outbox set lease_expires_at = clock_timestamp() - interval '1 second' where send_id = ${lit(send3)}::uuid;`);
  const ok7 = await waitFor('E.07', () => outbox(send3)?.[0] === 'sandbox_logged');
  const tokens3 = one(`select count(*) from private.email_unsubscribe_tokens t join private.email_outbox o on o.id = t.outbox_id where o.send_id = ${lit(send3)}::uuid`);
  const ev3 = rows(`select e.kind from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send3)}::uuid order by e.id`).map((r) => r[0]);
  check('E.07', 'Caída entre envío y registro: el arriendo vence, el cron lo recupera y lo reenvía con el MISMO id (intento 2, mismo token)',
    Boolean(item3) && ok7 && outbox(send3)?.[2] === '2' && tokens3 === '1' && ev3.includes('LEASE_EXPIRED') && ev3.filter((k) => k === 'CLAIMED').length === 2,
    `${JSON.stringify(outbox(send3))} tokens=${tokens3} ${ev3.join(',')}`);

  // --------------------------------------------------------------------------------------------- E.08 aceptación incierta
  const send4 = enqueueParked(ids.a4);
  const leaseC = '0000f8e2-0000-4000-8000-000000000003';
  claimDirect(send4, leaseC);
  const unc = JSON.parse(settleDirect(leaseC, send4, 'UNCERTAIN', { code: 'NETWORK_ERROR', detail: { transport: 'sandbox' } }) || '{}');
  const queuedUnc = outbox(send4);
  // La reconciliación espera 60 s; se adelanta la espera para no alargar la prueba.
  exec(`update private.email_outbox set available_at = clock_timestamp() where send_id = ${lit(send4)}::uuid;`);
  const ok8 = await waitFor('E.08', () => outbox(send4)?.[0] === 'sandbox_logged');
  check('E.08', 'Aceptación incierta: queda en cola para reconciliar (UNCERTAIN_RECONCILE) y se reintenta con el MISMO id hasta registrarse',
    unc.status === 'queued' && queuedUnc?.[1] === 'UNCERTAIN_RECONCILE' && ok8 && outbox(send4)?.[2] === '2',
    `${JSON.stringify(unc)} ${JSON.stringify(queuedUnc)} ${JSON.stringify(outbox(send4))}`);

  // --------------------------------------------------------------------------------------------- E.09 concurrencia + cuota
  const sends = [5, 6, 7, 8, 9, 10].map((i) => enqueueParked(ids[`a${i}`]));
  const usedBefore = Number(one(`select coalesce((select used from private.email_quota_usage where scope = 'GLOBAL' and period = 'DAY'
    and period_start = (clock_timestamp() at time zone 'UTC')::date), 0)`));
  const quota = committed(`begin insert into f8e2e_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET',
    jsonb_build_object('global_daily_quota', ${usedBefore + 3}))); end`).r;
  await safeSecond();
  onlyReady(sends);
  const [p1, p2] = await Promise.all([dispatch({ limit: 10 }), dispatch({ limit: 10 })]);
  const states = sends.map((s) => outbox(s));
  const claimedTwice = one(`select count(*) from (select o.id from private.email_events e join private.email_outbox o on o.id = e.outbox_id
    where o.send_id = any (${lit(`{${sends.join(',')}}`)}::uuid[]) and e.kind = 'CLAIMED' group by o.id having count(*) > 1) x`);
  const usedAfter = Number(one(`select used from private.email_quota_usage where scope = 'GLOBAL' and period = 'DAY'
    and period_start = (clock_timestamp() at time zone 'UTC')::date`));
  check('E.09', 'Dos procesadores a la vez con cuota global corta: exactamente 3 envíos, 3 diferidos con motivo QUOTA_GLOBAL_DAILY, nadie reclamado dos veces',
    !/ERR:/.test(quota) && p1.status === 200 && p2.status === 200
      && states.filter((s) => s?.[0] === 'sandbox_logged').length === 3
      && states.filter((s) => s?.[0] === 'queued' && s?.[1] === 'QUOTA_GLOBAL_DAILY').length === 3
      && claimedTwice === '0' && usedAfter === usedBefore + 3,
    `${JSON.stringify(p1.json)} ${JSON.stringify(p2.json)} ${JSON.stringify(states)} used ${usedBefore}->${usedAfter}`);
  committed(`begin insert into f8e2e_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_daily_quota":100}')); end`);

  // --------------------------------------------------------------------------------------------- E.10 pausa global
  const pause = committed(`begin insert into f8e2e_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_pause":true}')); end`).r;
  const award11 = committed(`begin insert into f8e2e_out values ('v', pg_temp.f8_badge(${lit(ids.a11)}::uuid, clock_timestamp())::text); end`).v;
  const status11 = () => one(`select status from private.email_outbox where event_key = ${lit(`BADGE:${award11}`)}`);
  const pausedScan = JSON.parse(scanNow() || '{}');
  const paused = await dispatch({ limit: 5 });
  await sleep(65000);
  const during = status11();
  committed(`begin insert into f8e2e_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_pause":false}')); end`);
  const ok10 = await waitFor('E.10', () => status11() === 'sandbox_logged');
  check('E.10', 'Pausa global: ni el escaneo, ni el procesador, ni el cron actúan durante más de un minuto (GLOBAL_PAUSE); al reanudar sale',
    !/ERR:/.test(pause) && pausedScan.scanned === false && paused.json?.stopped === 'GLOBAL_PAUSE' && paused.json?.claimed === 0
      && during === null && ok10,
    `${JSON.stringify(pausedScan)} ${JSON.stringify(paused.json)} ${during} ${status11()}`);

  // --------------------------------------------------------------------------------------------- E.11 rebote → supresión
  const bounceSend = sends.find((s) => outbox(s)?.[0] === 'sandbox_logged');
  const bounced = await webhook({ type: 'email.bounced', created_at: new Date().toISOString(),
    data: { email_id: 'sbx_b', bounce: { type: 'Permanent' }, tags: [{ name: 'send_id', value: bounceSend }] } });
  const bouncedUser = one(`select recipient_id from private.email_outbox where send_id = ${lit(bounceSend)}::uuid`);
  const bouncedAthlete = one(`select id from public.athletes_profile where user_id = ${lit(bouncedUser)}::uuid`);
  committed(`begin insert into f8e2e_out values ('v', pg_temp.f8_badge(${lit(bouncedAthlete)}::uuid, clock_timestamp())::text); end`);
  scanNow();
  const ok11 = await waitFor('E.11', () => one(`select status from private.email_outbox where recipient_id = ${lit(bouncedUser)}::uuid
    order by id desc limit 1`) === 'skipped');
  const lastReason = one(`select reason from private.email_outbox where recipient_id = ${lit(bouncedUser)}::uuid order by id desc limit 1`);
  check('E.11', 'Rebote definitivo por webhook firmado: envío «bounced», dirección suprimida (por hash) y lo siguiente se omite con su motivo',
    bounced.response.json?.effect === 'BOUNCED_SUPPRESSED' && outbox(bounceSend)?.[0] === 'bounced' && ok11 && lastReason === 'SUPPRESSED',
    `${JSON.stringify(bounced.response.json)} ${lastReason}`);

  // --------------------------------------------------------------------------------------------- E.12 espía de red (Node)
  const send12 = enqueueParked(ids.a12);
  await safeSecond();
  onlyReady([send12]);
  const realFetch = globalThis.fetch;
  const outside = [];
  const allowed = `${env.API_URL}/rest/v1/rpc/`;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(allowed)) {
      outside.push(String(url).replace(/[?#].*$/, ''));
      throw new Error('red externa prohibida');
    }
    return realFetch(url, init);
  };
  let nodeSummary = null;
  try {
    const nodeEnv = { ...FN_ENV, SUPABASE_URL: env.API_URL };
    const config = dispatchConfig(nodeEnv);
    const rpc = async (name, args) => {
      const r = await fetch(`${allowed}${name}`, { method: 'POST', headers: { apikey: env.SECRET_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(args) });
      const payload = await r.json().catch(() => null);
      return r.ok ? { data: payload, error: null } : { data: null, error: { message: payload?.message || `HTTP ${r.status}` } };
    };
    nodeSummary = await runEmailDispatch({ rpc, transports: dispatchTransports(config, nodeEnv, globalThis.fetch) }, config, { limit: 5 });
  } finally {
    globalThis.fetch = realFetch;
  }
  check('E.12', 'El mismo procesador en Node con un espía de red y live pedido: cero llamadas fuera de la API local; registra en simulación',
    outside.length === 0 && nodeSummary?.mode === 'sandbox' && nodeSummary?.liveBlocked === true && outbox(send12)?.[0] === 'sandbox_logged',
    `${outside.join(',')} ${JSON.stringify(nodeSummary)} ${JSON.stringify(outbox(send12))}`);
  exec('update private.email_settings set processing_enabled = false where id;');

  // --------------------------------------------------------------------------------------------- E.13 higiene
  const addresses = rows(`select email from auth.users where email like '%${TAG}%'`).map((r) => r[0]);
  const leaks = seen.bodies.filter((b) => addresses.some((a) => b.includes(a)) || [...seen.tokens].some((t) => b.includes(t))
    || b.includes(WEBHOOK_SECRET) || b.includes(DUMMY_KEY) || /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]/.test(b));
  const logs = spawnSync('docker', ['logs', '--since', STARTED.toISOString(), `supabase_edge_runtime_${F0_LAB.id}`], { encoding: 'utf8' });
  const logText = `${logs.stdout}\n${logs.stderr}`;
  const logLeaks = [...addresses, ...seen.tokens, WEBHOOK_SECRET, DUMMY_KEY].filter((s) => s && logText.includes(s)).length;
  check('E.13', 'Respuestas de las tres funciones y logs del Edge Runtime sin direcciones, tokens, secreto del webhook ni clave',
    leaks.length === 0 && logs.status === 0 && logLeaks === 0, `respuestas=${leaks.length} logs=${logLeaks} status=${logs.status}`);
  const kong = spawnSync('docker', ['logs', '--since', STARTED.toISOString(), `supabase_kong_${F0_LAB.id}`], { encoding: 'utf8' });
  report.kongLogsContainOneClickToken = [...seen.tokens].some((t) => `${kong.stdout}\n${kong.stderr}`.includes(t));
  report.dispatchSummaries = [p1.json, p2.json, paused.json, nodeSummary].map((s) => (s ? { claimed: s.claimed, outcomes: s.outcomes,
    stopped: s.stopped, mode: s.mode, liveBlocked: s.liveBlocked } : null));
}

function cleanup() {
  try {
    exec('update private.email_settings set processing_enabled = false, global_pause = false, global_daily_quota = 100 where id;');
    for (const name of createdSecrets) exec(`delete from vault.secrets where name = ${lit(name)};`);
    // El laboratorio partía sin filas de F8 (comprobado al empezar): todo lo que hay es de esta pasada.
    exec(`begin;
delete from private.email_events; delete from private.email_unsubscribe_tokens; delete from private.email_provider_events;
delete from private.email_suppressions; delete from private.email_outbox; delete from private.email_campaigns;
delete from private.email_scan_state; delete from private.email_rules; delete from private.email_audit;
delete from private.email_coach_consent_events; delete from private.email_coach_consents; delete from private.email_quota_usage;
delete from auth.users where email like '%${TAG}%';
update private.email_settings set updated_by = null, updated_at = now() where id;
commit;`);
    const left = one(`select (select count(*) from auth.users where email like '%${TAG}%') + (select count(*) from private.email_outbox)
      + (select count(*) from private.email_rules) + (select count(*) from private.email_campaigns) + (select count(*) from private.email_audit)
      + (select count(*) from private.email_provider_events) + (select count(*) from private.email_suppressions)
      + (select count(*) from private.email_coach_consents) + (select count(*) from private.email_quota_usage)`);
    const off = one("select processing_enabled::text || '/' || global_pause::text || '/' || global_daily_quota from private.email_settings where id");
    console.log(left === '0' && off === 'false/false/100'
      ? `  Limpieza: cuentas y filas ${TAG} eliminadas (quedan 0), procesamiento apagado${createdSecrets.length ? ', secretos de la prueba retirados' : ''}.`
      : `  Limpieza incompleta (quedan ${left}, ajustes ${off}).`);
  } catch (error) {
    console.log(`  Limpieza con error: ${String(error?.message).slice(0, 200)}`);
  }
}

try {
  await main();
} catch (error) {
  check('J.ERR', 'La prueba terminó sin excepción', false, error?.message);
} finally {
  cleanup();
}
const failed = results.filter((r) => !r.ok).length;
mkdirSync(resolve(REPO, '.lab/f8'), { recursive: true });
writeFileSync(resolve(REPO, `.lab/f8/f8-email-e2e${COPY ? '-copy' : ''}.json`), `${JSON.stringify({ ...report, results }, null, 2)}\n`);
console.log(`F8 E2E · ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
process.exit(failed ? 1 : 0);

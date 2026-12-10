// F8 de diciembre · Aceptación ALOJADA del motor de correos en revisión (genesis-f5-review, tmavvpogmyhecocmhrtz), SIEMPRE en
// simulación. Solo con el lote de F8 instalado y aprobado por Diego (scripts/lab/f8-staging-install.mjs: apply, register,
// functions, app-origin y secrets set) y el procesamiento APAGADO. Se ejecuta en serie, sin otros arneses a la vez:
//   node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-review-acceptance.mjs
//   node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-review-acceptance.mjs --cleanup <corrida>
//     (solo si una corrida se interrumpió: procesamiento apagado, sin pausa, cuota diaria 100, filas y cuentas de esa corrida
//      fuera y secretos temporales retirados)
// Mismos recorridos que scripts/lab/f8-email-e2e.mjs en Docker, pero contra las funciones DESPLEGADAS y el cron real:
//   P. autenticación de las tres funciones: sin clave, anónima, publicable, GET y cuerpo inválido; webhook sin secreto → 503;
//      baja por GET sin cambios ni redirección. Secretos de funciones TEMPORALES de la corrida: EMAIL_WEBHOOK_SECRET aleatorio
//      y EMAIL_DELIVERY_MODE=live SIN clave de proveedor. Sirven para probar la firma del webhook y que la guarda del código
//      bloquea el envío real en revisión (PROJECT_NOT_AUTHORIZED).
//   E. cuentas QA f0-<corrida>-*@example.test creadas por la API de administración (sin correos de Auth) y reglas del coach QA
//      (sin cartera antigua). El procesamiento se ACTIVA solo durante la corrida. Recorridos:
//      - insignia nueva → cron → función → SANDBOX_LOGGED;
//      - webhook firmado y deduplicado;
//      - baja: GET/DESCRIBE sin cambios, un clic idempotente, lo pendiente omitido;
//      - caída con arriendo vencido y aceptación incierta;
//      - dos procesadores a la vez con cuota global corta;
//      - pausa global;
//      - rebote → supresión;
//      - el procesador en Node con un espía de red apuntando a revisión.
//   L. limpieza: filas de la corrida, ajustes y cuotas como estaban, cuentas QA, secretos temporales retirados y
//      procesamiento APAGADO. La instantánea completa (public/private fila a fila; auth y storage por identidad) debe ser igual
//      a la inicial.
// No crea programas: el procesador de borradores de F7.6 está activo en revisión. La cartera antigua de programas la cubren la
// suite SQL (revertida) y Docker. Nunca imprime claves, tokens, direcciones ni el secreto del webhook.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, STAGING, fail } from './f0-lib.mjs';
import { signWebhook } from '../../src/utils/emailWebhook.js';
import { dispatchConfig, dispatchTransports, runEmailDispatch } from '../../supabase/functions/genesis-email-dispatch/processor.js';
import * as rv from '../../tools/review/f6-review-common.mjs';

const keys = rv.reviewKeys({ secret: true });
const API = rv.API;
if (API !== `https://${STAGING.ref}.supabase.co` || API.includes(rv.FORBIDDEN_REF)) fail('destino inesperado.');
const FN = (name) => `${API}/functions/v1/${name}`;
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
const APP_ORIGIN = 'http://127.0.0.1:5334';
const RUN_SECRETS = ['EMAIL_WEBHOOK_SECRET', 'EMAIL_DELIVERY_MODE'];
const FUNCTIONS = ['genesis-email-dispatch', 'genesis-email-unsubscribe', 'genesis-email-webhook'];
const WAIT_MS = Number(process.env.F8_REVIEW_WAIT_MS ?? 240000);
const ATHLETES = 12;
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;
const one = (sql) => rv.one(sql);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const cli = (args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, SUPABASE_YES: '' } });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};
function functionSecretNames() {
  const r = cli(['secrets', 'list', '--project-ref', STAGING.ref, '-o', 'json']);
  try { return JSON.parse(r.stdout).map((x) => x.name).sort(); } catch { return null; }
}
function unsetRunSecrets() {
  const r = cli(['secrets', 'unset', ...RUN_SECRETS, '--project-ref', STAGING.ref, '--yes']);
  const names = functionSecretNames();
  return { ok: r.status === 0 && Array.isArray(names) && RUN_SECRETS.every((n) => !names.includes(n)), names };
}
// Filas de F8 de una corrida (por cuentas y coaches QA; sirve aunque la preparación fallara a medias) y preferencias de F6
// de esas cuentas. Los ajustes se restauran aparte.
const runRowsCleanup = (tag) => `
create temp table f8r_u on commit drop as select id from auth.users where email like ${lit(`f0-${tag}-%@example.test`)};
create temp table f8r_c on commit drop as select id from public.coaches_profile where user_id in (select id from f8r_u);
create temp table f8r_o on commit drop as select id from private.email_outbox where recipient_id in (select id from f8r_u) or coach_id in (select id from f8r_c);
delete from private.email_events where outbox_id in (select id from f8r_o);
delete from private.email_provider_events where outbox_id in (select id from f8r_o) or event_id like ${lit(`evt_${tag}%`)};
delete from private.email_unsubscribe_tokens where outbox_id in (select id from f8r_o) or user_id in (select id from f8r_u);
delete from private.email_suppressions where email_hash in (select private.genesis_email_hash(u.email) from auth.users u where u.id in (select id from f8r_u));
delete from private.email_outbox where id in (select id from f8r_o);
delete from private.email_audit where actor_id in (select id from f8r_u) or entity_id in (select id from private.email_rules where coach_id in (select id from f8r_c));
delete from private.email_rules where coach_id in (select id from f8r_c);
delete from private.email_coach_consent_events where athlete_user_id in (select id from f8r_u) or coach_id in (select id from f8r_c);
delete from private.email_coach_consents where athlete_user_id in (select id from f8r_u) or coach_id in (select id from f8r_c);
delete from private.email_quota_usage where scope in (select 'COACH:' || id::text from f8r_c);
delete from private.email_preference_events where user_id in (select id from f8r_u);
delete from private.email_preferences where user_id in (select id from f8r_u);`;

// ------------------------------------------------------------------------------------------- limpieza de una corrida previa
if (process.argv[2] === '--cleanup') {
  const tag = process.argv[3] ?? '';
  if (!/^f8r[0-9a-f]{6}$/.test(tag)) fail('uso: … f8-review-acceptance.mjs --cleanup f8r<6 hex>');
  rv.exec('update private.email_settings set processing_enabled = false where id;');
  rv.exec(`begin;${runRowsCleanup(tag)}
delete from private.email_quota_usage where scope in ('GLOBAL', 'PLATFORM');
update private.email_settings set global_pause = false, global_daily_quota = 100 where id;
commit;`);
  const userIds = rv.rows(`select id::text as c1 from auth.users where email like ${lit(`f0-${tag}-%@example.test`)}`).map(([id]) => id);
  const athleteIds = userIds.length ? rv.rows(`select id::text as c1 from public.athletes_profile where user_id in (${userIds.map(lit).join(', ')})`).map(([id]) => id) : [];
  const failures = await rv.cleanupRun(rv.adminClient(keys.adminKey), { userIds, athleteIds });
  const secrets = unsetRunSecrets();
  const left = one(`select count(*) as c1 from auth.users where email like ${lit(`f0-${tag}-%@example.test`)}`);
  console.log(`F8 · limpieza de ${tag}: cuentas restantes ${left}, secretos temporales ${secrets.ok ? 'retirados' : 'NO retirados'}, procesamiento apagado${failures.length ? `, errores: ${failures.join(' | ')}` : ''}.`);
  process.exit(left === '0' && secrets.ok && !failures.length ? 0 : 1);
}

const TAG = `f8r${randomBytes(3).toString('hex')}`;
const WEBHOOK_SECRET = `whsec_${randomBytes(32).toString('base64')}`;
const STARTED = new Date();
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const SUITE = text('supabase/tests/f8/10_email_engine.sql');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $f8$'));
const results = [];
const report = { at: STARTED.toISOString(), project: `${STAGING.name} (${STAGING.ref})`, run: TAG, timings: {} };
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${ok ? '' : ` → ${String(detail).slice(0, 300)}`}`);
};
const seen = { bodies: [], tokens: new Set() };
// Bloque CONFIRMADO con el arnés de revisión (cuentas Auth reales) y los ayudantes de la suite de F8. Devuelve los pares k=v
// que el bloque deja en f8r_out (la tabla temporal sobrevive al commit dentro de la misma conexión del CLI).
function committed(block) {
  const body = `${rv.reviewHarness}\n${HELPERS}\ncreate temp table f8r_out (k text primary key, v text not null);\ndo $f8r$\n${block}\n$f8r$;`;
  return Object.fromEntries(rv.rows(`begin;\n${body}\ncommit;\nselect k as c1, v as c2 from f8r_out order by k;`));
}
async function call(name, { method = 'POST', headers = {}, body = undefined, query = '' } = {}) {
  const response = await fetch(`${FN(name)}${query}`, { method, headers, body, redirect: 'manual' });
  const raw = await response.text();
  seen.bodies.push(raw);
  let json = null;
  try { json = JSON.parse(raw); } catch { /* texto */ }
  return { status: response.status, json, text: raw, headers: response.headers };
}
const dispatch = (body = {}, key = keys.secretKey, method = 'POST') => call('genesis-email-dispatch', {
  method, headers: { 'Content-Type': 'application/json', ...(key ? { apikey: key } : {}) },
  body: method === 'POST' ? JSON.stringify(body) : undefined,
});
async function webhook(payload, { id = `evt_${TAG}_${Math.random().toString(36).slice(2, 10)}`, secret = WEBHOOK_SECRET, at = Math.floor(Date.now() / 1000) } = {}) {
  const body = JSON.stringify(payload);
  const signature = await signWebhook({ secret, id, timestamp: String(at), body });
  return { id, response: await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json', 'svix-id': id,
    'svix-timestamp': String(at), 'svix-signature': signature }, body }) };
}
const MINE = `(select id from auth.users where email like ${lit(`f0-${TAG}-%@example.test`)})`;
const outbox = (sendId) => {
  const v = one(`select concat_ws('|', status, coalesce(reason, '-'), attempts, mode, coalesce(provider_message_id, '-'), (snapshot is null)::text) as c1
    from private.email_outbox where send_id = ${lit(sendId)}::uuid`);
  return v ? v.split('|') : null;
};
async function waitFor(label, predicate, limit = WAIT_MS) {
  const started = Date.now();
  while (Date.now() - started < limit) {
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
  insert into f8r_out values ('scan', j::text);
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
  insert into f8r_out values ('send', coalesce(s::text, 'none'));
end`).send;
// El cron dispara en el segundo :00 de cada minuto. Cada consulta por el CLI tarda unos segundos, así que los pasos sensibles
// a carreras con él empiezan entre :03 y :25.
async function safeSecond() {
  while (new Date().getSeconds() < 3 || new Date().getSeconds() > 25) await sleep(500);
}
// Reclamo directo como lo haría un procesador (para obtener el token o simular caídas). Devuelve el elemento o null.
function claimDirect(sendId, lease) {
  const out = committed(`
declare j jsonb;
begin
  perform pg_temp.f8_only(array[pg_temp.f8_id(${lit(sendId)}::uuid)]);
  j := pg_temp.f8_claim(${lit(lease)}::uuid, 10);
  insert into f8r_out select 'item', i::text from jsonb_array_elements(coalesce(j -> 'items', '[]'::jsonb)) i
    where i ->> 'send_id' = ${lit(sendId)};
end`);
  const item = out.item ? JSON.parse(out.item) : null;
  if (item?.unsubscribe?.token) seen.tokens.add(item.unsubscribe.token);
  return item;
}
const settleDirect = (lease, sendId, outcome, extra = {}) => committed(`
begin
  insert into f8r_out values ('r', pg_temp.f8_settle(${lit(lease)}::uuid, ${lit(sendId)}::uuid, ${lit(outcome)}, ${lit(JSON.stringify(extra))}::jsonb)::text);
end`).r;
// Solo deja listos los envíos indicados (la cola partía vacía: todo lo demás es de esta corrida).
const onlyReady = (sendIds) => committed(`
begin
  perform pg_temp.f8_only(array(select id from private.email_outbox where send_id = any (${lit(`{${sendIds.join(',')}}`)}::uuid[])));
end`);

const created = [];
let before = null;
let settingsBefore = null;
let secretsSet = false;
let ids = null;

async function main() {
  console.log(`F8 · aceptación alojada en ${STAGING.name} (${STAGING.ref}) · corrida ${TAG} · cron + Vault + http + funciones desplegadas + RPC reales; SIMULACIÓN`);
  // --------------------------------------------------------------------------------------------- R. precondiciones
  const ready = one(`select concat_ws('|',
    (select count(*) from supabase_migrations.schema_migrations where version in ('20261210010000', '20261210010100')),
    (select count(*) from cron.job where jobname = 'genesis-email-every-minute' and active),
    (select count(*) from vault.secrets where name in ('genesis_email_url', 'genesis_email_key')),
    (select processing_enabled::text || '/' || global_pause::text || '/' || delivery_mode from private.email_settings where id),
    (select count(*) from private.email_outbox) + (select count(*) from private.email_rules) + (select count(*) from private.email_campaigns)
      + (select count(*) from private.email_audit) + (select count(*) from private.email_coach_consents) + (select count(*) from private.email_suppressions)
      + (select count(*) from private.email_quota_usage) + (select count(*) from private.email_provider_events) + (select count(*) from private.email_scan_state)
      + (select count(*) from private.email_events) + (select count(*) from private.email_unsubscribe_tokens) + (select count(*) from private.email_coach_consent_events),
    (select count(*) from auth.users where email like 'f0-%@example.test')) as c1`);
  const names = functionSecretNames();
  check('R.00', 'Revisión preparada: F8 registrada, cron activo, Vault 2/2, procesamiento apagado y en simulación, cola vacía, sin cuentas QA; GENESIS_APP_ORIGIN presente, sin secretos temporales ni clave de proveedor',
    ready === '2|1|2|false/false/sandbox|0|0' && Array.isArray(names) && names.includes('GENESIS_APP_ORIGIN')
      && RUN_SECRETS.every((n) => !names.includes(n)) && !names.includes('EMAIL_PROVIDER_API_KEY'),
    `${ready} · secretos propios: ${(names ?? []).filter((n) => !n.startsWith('SUPABASE_')).join(', ')}`);
  if (results.some((r) => !r.ok)) return;
  before = rv.snapshot();
  settingsBefore = one('select row_to_json(s)::text as c1 from private.email_settings s where id');

  // --------------------------------------------------------------------------------------------- P. funciones desplegadas
  const ping = await dispatch();
  check('P.01', 'Procesador desplegado: con la clave secreta responde 200, procesamiento apagado, simulación, 0 reclamados',
    ping.status === 200 && ping.json?.ok === true && ping.json?.stopped === 'PROCESSING_DISABLED' && ping.json?.mode === 'sandbox'
      && ping.json?.liveBlocked === false && ping.json?.claimed === 0, `${ping.status} ${JSON.stringify(ping.json)}`);
  const denied = await Promise.all([dispatch({}, null), dispatch({}, keys.anonKey), dispatch({}, keys.publicKey)]);
  const get = await dispatch(null, keys.secretKey, 'GET');
  const bad = await Promise.all([dispatch({ limit: 51 }), dispatch({ limit: 2, to: 'x' }), dispatch({ limit: '3' })]);
  check('P.02', 'Procesador: sin clave, anónima o publicable → 401; GET → 405; cuerpo inválido → 400',
    denied.every((r) => r.status === 401) && get.status === 405 && bad.every((r) => r.status === 400 && r.json?.code === 'EMAIL_DISPATCH_REQUEST_INVALID'),
    [...denied, get, ...bad].map((r) => r.status).join(','));
  const closed = await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json' }, body: '{"type":"email.delivered"}' });
  const closedSigned = await webhook({ type: 'email.delivered', data: {} });
  check('P.03', 'Webhook sin EMAIL_WEBHOOK_SECRET configurado: falla cerrado (503 WEBHOOK_NOT_CONFIGURED) aunque llegue firmado; nada registrado',
    closed.status === 503 && closed.json?.code === 'WEBHOOK_NOT_CONFIGURED' && closedSigned.response.status === 503
      && one('select count(*) as c1 from private.email_provider_events') === '0', `${closed.status} ${closedSigned.response.status}`);
  const unsubGet = await call('genesis-email-unsubscribe', { method: 'GET', query: `?t=${'A'.repeat(43)}` });
  const preflight = await fetch(FN('genesis-email-unsubscribe'), { method: 'OPTIONS', headers: { Origin: APP_ORIGIN,
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  const unknownPost = await call('genesis-email-unsubscribe', { query: `?t=${'C'.repeat(43)}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  check('P.04', 'Baja: GET → 200 texto sin redirección ni eco del token; preflight CORS desde la interfaz local permitido; un clic con token desconocido → 400',
    unsubGet.status === 200 && /text\/plain/.test(unsubGet.headers.get('content-type') || '') && !unsubGet.headers.get('location')
      && !unsubGet.text.includes('A'.repeat(43)) && preflight.status < 300 && Boolean(preflight.headers.get('access-control-allow-origin'))
      && unknownPost.status === 400, `${unsubGet.status} ${preflight.status} ${unknownPost.status}`);

  // Secretos TEMPORALES de la corrida (archivo fuera del repositorio, borrado al instante; nunca se imprimen).
  const envFile = resolve(tmpdir(), `f8-review-${TAG}-${process.pid}.env`);
  secretsSet = true;
  try {
    writeFileSync(envFile, `EMAIL_WEBHOOK_SECRET=${WEBHOOK_SECRET}\nEMAIL_DELIVERY_MODE=live\n`, { mode: 0o600 });
    const r = cli(['secrets', 'set', '--env-file', envFile, '--project-ref', STAGING.ref]);
    if (r.status !== 0) throw new Error('no se pudieron fijar los secretos temporales');
  } finally {
    rmSync(envFile, { force: true });
  }
  // Los secretos nuevos llegan a las funciones en segundos; se espera a que ambas los vean (máximo 3 minutos).
  let live = null;
  let opened = null;
  let okLive = false;
  let polls = 0;
  const waitStarted = Date.now();
  while (!okLive && Date.now() - waitStarted < 180000) {
    polls += 1;
    live = await dispatch();
    opened = await call('genesis-email-webhook', { headers: { 'Content-Type': 'application/json' }, body: '{"type":"email.delivered"}' });
    okLive = live.json?.liveBlocked === true && opened.status === 400;
    if (!okLive) await sleep(5000);
  }
  report.timings['P.05'] = okLive ? Date.now() - waitStarted : null;
  check('P.05', 'Con EMAIL_DELIVERY_MODE=live configurado en revisión, la guarda del código lo bloquea: simulación, liveBlocked, PROJECT_NOT_AUTHORIZED; el webhook ya exige firma (400 sin ella)',
    okLive && live?.status === 200 && live.json?.mode === 'sandbox' && live.json?.liveBlocked === true
      && live.json?.liveBlockedReason === 'PROJECT_NOT_AUTHORIZED' && opened?.json?.code === 'HEADERS_INVALID',
    `${live?.status} ${JSON.stringify(live?.json)} ${opened?.status} ${JSON.stringify(opened?.json)}`);
  const forged = await webhook({ type: 'email.delivered', data: {} }, { secret: `whsec_${randomBytes(32).toString('base64')}` });
  const stale = await webhook({ type: 'email.delivered', data: {} }, { at: Math.floor(Date.now() / 1000) - 3600 });
  const webhookGet = await call('genesis-email-webhook', { method: 'GET' });
  check('P.06', 'Webhook: firma de otro secreto → 401, fuera de plazo → 401, GET → 405; nada registrado',
    forged.response.status === 401 && forged.response.json?.code === 'SIGNATURE_INVALID'
      && stale.response.status === 401 && stale.response.json?.code === 'TIMESTAMP_OUT_OF_RANGE' && webhookGet.status === 405
      && one('select count(*) as c1 from private.email_provider_events') === '0',
    `${forged.response.status} ${stale.response.status} ${webhookGet.status}`);

  // --------------------------------------------------------------------------------------------- semilla (cuentas QA)
  const specs = [{ key: 'ce', type: 'COACH' }, { key: 'sa', type: 'COACH' },
    ...Array.from({ length: ATHLETES }, (_, i) => ({ key: `a${i + 1}`, type: 'ATHLETE' }))];
  await rv.createAccounts(rv.adminClient(keys.adminKey), TAG, specs, created);
  ids = committed(`
declare ce uuid; sa uuid; a uuid; u uuid; i integer;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-ce');
  sa := pg_temp.f0_super_admin('${TAG}-sa');
  update public.coaches_profile set full_name = 'Marca QA F8', theme_id = 'emerald', instagram_handle = '@marca.qa.f8' where user_id = ce;
  insert into f8r_out values ('ce', ce), ('sa', sa), ('cep', pg_temp.f0_coach_pid(ce)::text);
  for i in 1..${ATHLETES} loop
    a := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a' || i); u := pg_temp.f0_athlete_uid(a);
    perform pg_temp.f8_follow(u);
    insert into f8r_out values ('a' || i, a), ('u' || i, u);
  end loop;
  -- Hecho antiguo (antes de activar las reglas): un premio de hace 2 días.
  perform pg_temp.f8_badge((select v::uuid from f8r_out where k = 'a12'), clock_timestamp() - interval '2 days');
end`);
  if (!ids.ce || !ids[`u${ATHLETES}`]) throw new Error('la semilla no devolvió las cuentas.');

  // --------------------------------------------------------------------------------------------- E.01 activación sin cartera
  const enable = committed(`
declare r1 text; r2 text;
begin
  r1 := pg_temp.f8s(${lit(ids.ce)}::uuid, 'RULE_SET', '{"trigger":"BADGE_AWARDED","enabled":true}');
  r2 := pg_temp.f8s(${lit(ids.ce)}::uuid, 'RULE_SET', '{"trigger":"PROGRAM_ACTIVATED","enabled":true}');
  insert into f8r_out values ('r', r1 || ' / ' || r2);
end`);
  rv.exec('update private.email_settings set processing_enabled = true where id;');
  const scanned = JSON.parse(scanNow() || '{}');
  check('E.01', 'Activar reglas no encola la cartera antigua (premio de hace 2 días): escaneo hecho y cero envíos',
    !/ERR:/.test(enable.r ?? 'ERR:') && scanned.scanned !== false && one(`select count(*) as c1 from private.email_outbox where recipient_id in ${MINE}`) === '0',
    `${enable.r} ${JSON.stringify(scanned)}`);

  // --------------------------------------------------------------------------------------------- E.02 hecho nuevo → cron → envío
  const award1 = committed(`begin insert into f8r_out values ('v', pg_temp.f8_badge(${lit(ids.a1)}::uuid, clock_timestamp())::text); end`).v;
  const ok2 = await waitFor('E.02', () => one(`select status as c1 from private.email_outbox where event_key = ${lit(`BADGE:${award1}`)}`) === 'sandbox_logged');
  const send1 = one(`select send_id::text as c1 from private.email_outbox where event_key = ${lit(`BADGE:${award1}`)}`);
  const row1 = send1 ? outbox(send1) : null;
  const ev1 = send1 ? rv.rows(`select concat_ws('|', e.kind, coalesce(e.detail ->> 'transport', '-'), coalesce(e.detail ->> 'live_blocked', '-')) as c1
    from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid order by e.id`).map(([v]) => v.split('|')) : [];
  const runs = one(`select count(*) as c1 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
    where j.jobname = 'genesis-email-every-minute' and d.start_time >= ${lit(STARTED.toISOString())}::timestamptz and d.status = 'succeeded'`);
  check('E.02', 'Premio nuevo → el cron lo encola y lo despacha la función desplegada: SANDBOX_LOGGED, transporte de simulación, live bloqueado, sin id del proveedor y sin instantánea',
    ok2 && row1?.[0] === 'sandbox_logged' && row1?.[2] === '1' && row1?.[3] === 'sandbox' && row1?.[4] === '-' && row1?.[5] === 'true'
      && ev1.some((e) => e[0] === 'CLAIMED') && ev1.some((e) => e[0] === 'SANDBOX_LOGGED' && e[1] === 'sandbox' && e[2] === 'true')
      && Number(runs) >= 1,
    `${JSON.stringify(row1)} ${JSON.stringify(ev1)} runs=${runs}`);

  // --------------------------------------------------------------------------------------------- E.03 webhook
  const delivered = { type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'sbx_1', tags: [{ name: 'send_id', value: send1 }] } };
  const d1 = await webhook(delivered);
  const evBefore = one(`select count(*) as c1 from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid`);
  const d1again = await webhook(delivered, { id: d1.id });
  check('E.03', 'Webhook firmado: entregado (simulado) aplicado una vez; el mismo id de evento repetido es duplicado y no cambia estados',
    d1.response.status === 200 && d1.response.json?.effect === 'DELIVERED' && outbox(send1)?.[0] === 'delivered'
      && d1again.response.status === 200 && d1again.response.json?.duplicate === true
      && one(`select count(*) as c1 from private.email_provider_events where event_id = ${lit(d1.id)}`) === '1'
      && evBefore === one(`select count(*) as c1 from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send1)}::uuid`),
    `${d1.response.status} ${JSON.stringify(d1.response.json)} ${d1again.response.status} ${JSON.stringify(d1again.response.json)}`);

  // --------------------------------------------------------------------------------------------- E.04–E.06 baja
  const send2 = enqueueParked(ids.a2);
  const leaseA = '0000f8a0-0000-4000-8000-000000000001';
  const item2 = claimDirect(send2, leaseA);
  settleDirect(leaseA, send2, 'SANDBOX_LOGGED', { detail: { transport: 'sandbox' } });
  const token = item2?.unsubscribe?.token;
  const pending2 = enqueueParked(ids.a2);
  const consent = () => one(`select granted::text as c1 from private.email_coach_consents where athlete_user_id = ${lit(ids.u2)}::uuid
    and coach_id = ${lit(ids.cep)}::uuid and purpose = 'COACH_FOLLOW_UP'`);
  const used = () => one(`select (used_at is not null)::text as c1 from private.email_unsubscribe_tokens t join private.email_outbox o on o.id = t.outbox_id
    where o.send_id = ${lit(send2)}::uuid`);
  // Huella de TODAS las preferencias de correo de esa persona (F6 y por coach, con su historial) y de su supresión.
  const preferences = () => one(`select md5(concat_ws('#',
    (select coalesce(string_agg(x::text, ',' order by x::text), '-') from private.email_preferences x where x.user_id = ${lit(ids.u2)}::uuid),
    (select coalesce(string_agg(x::text, ',' order by x::text), '-') from private.email_preference_events x where x.user_id = ${lit(ids.u2)}::uuid),
    (select coalesce(string_agg(x::text, ',' order by x::text), '-') from private.email_coach_consents x where x.athlete_user_id = ${lit(ids.u2)}::uuid),
    (select coalesce(string_agg(x::text, ',' order by x::text), '-') from private.email_coach_consent_events x where x.athlete_user_id = ${lit(ids.u2)}::uuid),
    (select count(*) from private.email_suppressions s where s.email_hash = (select private.genesis_email_hash(u.email) from auth.users u where u.id = ${lit(ids.u2)}::uuid)))) as c1`);
  const preferencesBefore = preferences();
  const g = await call('genesis-email-unsubscribe', { method: 'GET', query: `?t=${token}` });
  const describe = await call('genesis-email-unsubscribe', { headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'DESCRIBE', token }) });
  const beforeApply = { consent: consent(), used: used(), pending: outbox(pending2)?.[0], samePreferences: preferences() === preferencesBefore };
  check('E.04', 'Baja: abrir el enlace (GET) y la página (DESCRIBE) no cambian nada: preferencias, historial y supresión idénticos; muestran propósito y remitente sin direcciones',
    Boolean(token) && g.status === 200 && !g.headers.get('location') && describe.status === 200 && describe.json?.ok === true
      && describe.json?.purpose === 'COACH_FOLLOW_UP' && describe.json?.sender === 'Marca QA F8' && describe.json?.alreadyApplied === false
      && beforeApply.consent === 'true' && beforeApply.used === 'false' && beforeApply.pending === 'queued'
      && /^[0-9a-f]{32}$/.test(preferencesBefore) && beforeApply.samePreferences,
    `${g.status} ${JSON.stringify(describe.json)} ${JSON.stringify(beforeApply)}`);
  const oneClick = await call('genesis-email-unsubscribe', { query: `?t=${token}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const eventsAfter = one(`select count(*) as c1 from private.email_coach_consent_events where athlete_user_id = ${lit(ids.u2)}::uuid`);
  const again = await call('genesis-email-unsubscribe', { query: `?t=${token}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const page = await call('genesis-email-unsubscribe', { headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'APPLY', token }) });
  const pendingAfter = outbox(pending2);
  check('E.05', 'Baja de un clic (POST sin sesión): retira el seguimiento de ESE coach, omite lo pendiente (CONSENT_REVOKED) y es idempotente',
    oneClick.status === 200 && !oneClick.headers.get('location') && consent() === 'false' && used() === 'true' && preferences() !== preferencesBefore
      && pendingAfter?.[0] === 'skipped' && pendingAfter?.[1] === 'CONSENT_REVOKED'
      && again.status === 200 && page.json?.ok === true && page.json?.applied === false
      && one(`select count(*) as c1 from private.email_coach_consent_events where athlete_user_id = ${lit(ids.u2)}::uuid`) === eventsAfter,
    `${oneClick.status} ${consent()} ${used()} ${JSON.stringify(pendingAfter)} ${again.status} ${JSON.stringify(page.json)}`);
  const invalid = await call('genesis-email-unsubscribe', { query: `?t=${'B'.repeat(43)}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  const noBody = await call('genesis-email-unsubscribe', { query: `?t=${token}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' });
  check('E.06', 'Baja: token desconocido → 400 sin pistas; POST sin el cuerpo de RFC 8058 → 400 sin tocar la base',
    invalid.status === 400 && noBody.status === 400, `${invalid.status} ${noBody.status}`);

  // --------------------------------------------------------------------------------------------- E.07 caída entre envío y registro
  const send3 = enqueueParked(ids.a3);
  const leaseB = '0000f8a0-0000-4000-8000-000000000002';
  const item3 = claimDirect(send3, leaseB);
  // El «proceso» cae sin liquidar; su arriendo vence (se adelanta el reloj del arriendo, no el del envío).
  rv.exec(`update private.email_outbox set lease_expires_at = clock_timestamp() - interval '1 second' where send_id = ${lit(send3)}::uuid;`);
  const ok7 = await waitFor('E.07', () => outbox(send3)?.[0] === 'sandbox_logged');
  const tokens3 = one(`select count(*) as c1 from private.email_unsubscribe_tokens t join private.email_outbox o on o.id = t.outbox_id where o.send_id = ${lit(send3)}::uuid`);
  const ev3 = rv.rows(`select e.kind as c1 from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.send_id = ${lit(send3)}::uuid order by e.id`).map((r) => r[0]);
  check('E.07', 'Caída entre envío y registro: el arriendo vence, el cron lo recupera y lo reenvía con el MISMO id (intento 2, mismo token)',
    Boolean(item3) && ok7 && outbox(send3)?.[2] === '2' && tokens3 === '1' && ev3.includes('LEASE_EXPIRED') && ev3.filter((k) => k === 'CLAIMED').length === 2,
    `${JSON.stringify(outbox(send3))} tokens=${tokens3} ${ev3.join(',')}`);

  // --------------------------------------------------------------------------------------------- E.08 aceptación incierta
  const send4 = enqueueParked(ids.a4);
  const leaseC = '0000f8a0-0000-4000-8000-000000000003';
  claimDirect(send4, leaseC);
  const unc = JSON.parse(settleDirect(leaseC, send4, 'UNCERTAIN', { code: 'NETWORK_ERROR', detail: { transport: 'sandbox' } }) || '{}');
  const queuedUnc = outbox(send4);
  // La reconciliación espera 60 s; se adelanta la espera para no alargar la prueba.
  rv.exec(`update private.email_outbox set available_at = clock_timestamp() where send_id = ${lit(send4)}::uuid;`);
  const ok8 = await waitFor('E.08', () => outbox(send4)?.[0] === 'sandbox_logged');
  check('E.08', 'Aceptación incierta: queda en cola para reconciliar (UNCERTAIN_RECONCILE) y se reintenta con el MISMO id hasta registrarse',
    unc.status === 'queued' && queuedUnc?.[1] === 'UNCERTAIN_RECONCILE' && ok8 && outbox(send4)?.[2] === '2',
    `${JSON.stringify(unc)} ${JSON.stringify(queuedUnc)} ${JSON.stringify(outbox(send4))}`);

  // --------------------------------------------------------------------------------------------- E.09 concurrencia + cuota
  const sends = [5, 6, 7, 8, 9, 10].map((i) => enqueueParked(ids[`a${i}`]));
  const quotaToday = `select coalesce((select used from private.email_quota_usage where scope = 'GLOBAL' and period = 'DAY'
    and period_start = (clock_timestamp() at time zone 'UTC')::date), 0) as c1`;
  const usedBefore = Number(one(quotaToday));
  const quota = committed(`begin insert into f8r_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET',
    jsonb_build_object('global_daily_quota', ${usedBefore + 3}))); end`).r;
  await safeSecond();
  onlyReady(sends);
  const [p1, p2] = await Promise.all([dispatch({ limit: 10 }), dispatch({ limit: 10 })]);
  const states = sends.map((s) => outbox(s));
  const claimedTwice = one(`select count(*) as c1 from (select o.id from private.email_events e join private.email_outbox o on o.id = e.outbox_id
    where o.send_id = any (${lit(`{${sends.join(',')}}`)}::uuid[]) and e.kind = 'CLAIMED' group by o.id having count(*) > 1) x`);
  const usedAfter = Number(one(quotaToday));
  check('E.09', 'Dos procesadores a la vez con cuota global corta: exactamente 3 envíos, 3 diferidos con motivo QUOTA_GLOBAL_DAILY, nadie reclamado dos veces',
    !/ERR:/.test(quota ?? 'ERR:') && p1.status === 200 && p2.status === 200
      && states.filter((s) => s?.[0] === 'sandbox_logged').length === 3
      && states.filter((s) => s?.[0] === 'queued' && s?.[1] === 'QUOTA_GLOBAL_DAILY').length === 3
      && claimedTwice === '0' && usedAfter === usedBefore + 3,
    `${JSON.stringify(p1.json)} ${JSON.stringify(p2.json)} ${JSON.stringify(states)} used ${usedBefore}->${usedAfter}`);
  committed(`begin insert into f8r_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_daily_quota":100}')); end`);

  // --------------------------------------------------------------------------------------------- E.10 pausa global
  const pause = committed(`begin insert into f8r_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_pause":true}')); end`).r;
  const award11 = committed(`begin insert into f8r_out values ('v', pg_temp.f8_badge(${lit(ids.a11)}::uuid, clock_timestamp())::text); end`).v;
  const status11 = () => one(`select status as c1 from private.email_outbox where event_key = ${lit(`BADGE:${award11}`)}`);
  const pausedScan = JSON.parse(scanNow() || '{}');
  const paused = await dispatch({ limit: 5 });
  await sleep(65000);
  const during = status11();
  committed(`begin insert into f8r_out values ('r', pg_temp.f8s(${lit(ids.sa)}::uuid, 'SETTINGS_SET', '{"global_pause":false}')); end`);
  const ok10 = await waitFor('E.10', () => status11() === 'sandbox_logged');
  check('E.10', 'Pausa global: ni el escaneo, ni el procesador, ni el cron actúan durante más de un minuto (GLOBAL_PAUSE); al reanudar sale',
    !/ERR:/.test(pause ?? 'ERR:') && pausedScan.scanned === false && paused.json?.stopped === 'GLOBAL_PAUSE' && paused.json?.claimed === 0
      && during === '' && ok10,
    `${JSON.stringify(pausedScan)} ${JSON.stringify(paused.json)} «${during}» ${status11()}`);

  // --------------------------------------------------------------------------------------------- E.11 rebote → supresión
  const bounceSend = sends.find((s) => outbox(s)?.[0] === 'sandbox_logged');
  const bounced = await webhook({ type: 'email.bounced', created_at: new Date().toISOString(),
    data: { email_id: 'sbx_b', bounce: { type: 'Permanent' }, tags: [{ name: 'send_id', value: bounceSend }] } });
  const bouncedUser = one(`select recipient_id::text as c1 from private.email_outbox where send_id = ${lit(bounceSend)}::uuid`);
  const bouncedAthlete = one(`select id::text as c1 from public.athletes_profile where user_id = ${lit(bouncedUser)}::uuid`);
  committed(`begin insert into f8r_out values ('v', pg_temp.f8_badge(${lit(bouncedAthlete)}::uuid, clock_timestamp())::text); end`);
  scanNow();
  const last = () => one(`select concat_ws('|', status, coalesce(reason, '-')) as c1 from private.email_outbox where recipient_id = ${lit(bouncedUser)}::uuid
    order by id desc limit 1`);
  const ok11 = await waitFor('E.11', () => last().startsWith('skipped|'));
  check('E.11', 'Rebote definitivo por webhook firmado: envío «bounced», dirección suprimida (por hash) y lo siguiente se omite con su motivo',
    bounced.response.json?.effect === 'BOUNCED_SUPPRESSED' && outbox(bounceSend)?.[0] === 'bounced' && ok11 && last() === 'skipped|SUPPRESSED',
    `${JSON.stringify(bounced.response.json)} ${last()}`);

  // --------------------------------------------------------------------------------------------- E.12 espía de red (Node)
  const send12 = enqueueParked(ids.a12);
  await safeSecond();
  onlyReady([send12]);
  const realFetch = globalThis.fetch;
  const outside = [];
  const allowed = `${API}/rest/v1/rpc/`;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith(allowed)) {
      outside.push(String(url).replace(/[?#].*$/, ''));
      throw new Error('red externa prohibida');
    }
    return realFetch(url, init);
  };
  let nodeSummary = null;
  try {
    const nodeEnv = { GENESIS_APP_ORIGIN: APP_ORIGIN, SUPABASE_URL: API, EMAIL_DELIVERY_MODE: 'live' };
    const config = dispatchConfig(nodeEnv);
    const rpc = async (name, args) => {
      const r = await fetch(`${allowed}${name}`, { method: 'POST', headers: { apikey: keys.secretKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(args) });
      const payload = await r.json().catch(() => null);
      return r.ok ? { data: payload, error: null } : { data: null, error: { message: payload?.message || `HTTP ${r.status}` } };
    };
    nodeSummary = await runEmailDispatch({ rpc, transports: dispatchTransports(config, nodeEnv, globalThis.fetch) }, config, { limit: 5 });
  } finally {
    globalThis.fetch = realFetch;
  }
  check('E.12', 'El mismo procesador en Node contra revisión, con un espía de red y live pedido: cero llamadas fuera de la API de revisión; registra en simulación (PROJECT_NOT_AUTHORIZED)',
    outside.length === 0 && nodeSummary?.mode === 'sandbox' && nodeSummary?.liveBlocked === true
      && nodeSummary?.liveBlockedReason === 'PROJECT_NOT_AUTHORIZED' && outbox(send12)?.[0] === 'sandbox_logged',
    `${outside.join(',')} ${JSON.stringify(nodeSummary)} ${JSON.stringify(outbox(send12))}`);
  rv.exec('update private.email_settings set processing_enabled = false where id;');

  // --------------------------------------------------------------------------------------------- E.13 higiene
  const addresses = rv.rows(`select email as c1 from auth.users where email like ${lit(`f0-${TAG}-%@example.test`)}`).map((r) => r[0]);
  const leaks = seen.bodies.filter((b) => addresses.some((a) => b.includes(a)) || [...seen.tokens].some((t) => b.includes(t))
    || b.includes(WEBHOOK_SECRET) || /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]/.test(b));
  // El recorrido completo hace 28 llamadas más 2 por cada sondeo de P.05 (depende de lo que tarden en llegar los secretos).
  check('E.13', 'Respuestas de las tres funciones sin direcciones, tokens ni el secreto del webhook',
    leaks.length === 0 && seen.bodies.length >= 28 + 2 * polls, `respuestas con fugas: ${leaks.length} de ${seen.bodies.length} (mínimo ${28 + 2 * polls})`);
  report.responsesChecked = seen.bodies.length;

  // --------------------------------------------------------------------------------------------- E.14 ningún proveedor
  const transports = one(`select concat_ws('|', count(*) filter (where e.kind = 'SANDBOX_LOGGED'),
      count(*) filter (where e.kind = 'SANDBOX_LOGGED' and e.detail ->> 'transport' is distinct from 'sandbox'),
      count(*) filter (where coalesce(e.detail ->> 'transport', 'sandbox') <> 'sandbox' or e.kind in ('ACCEPTED', 'SENT')),
      (select count(*) from private.email_outbox x where x.recipient_id in ${MINE} and x.mode <> 'sandbox')) as c1
    from private.email_events e join private.email_outbox o on o.id = e.outbox_id where o.recipient_id in ${MINE}`).split('|').map(Number);
  const secretNames = functionSecretNames();
  report.transports = { simulated: transports[0], otherTransport: transports[2], liveRows: transports[3] };
  check('E.14', 'Cero llamadas a proveedores: todos los envíos de la corrida salieron por el transporte de simulación (sin red), ninguna fila en live y sin clave de proveedor en las funciones',
    transports[0] >= 8 && transports[1] === 0 && transports[2] === 0 && transports[3] === 0
      && Array.isArray(secretNames) && !secretNames.includes('EMAIL_PROVIDER_API_KEY'), transports.join('|'));
  report.dispatchSummaries = [p1.json, p2.json, paused.json, nodeSummary].map((s) => (s ? { claimed: s.claimed, outcomes: s.outcomes,
    stopped: s.stopped, mode: s.mode, liveBlocked: s.liveBlocked, liveBlockedReason: s.liveBlockedReason } : null));
  report.addressesForLogCheck = addresses.length;
}

async function cleanup() {
  // Sin instantánea inicial la corrida no empezó (precondiciones): no se toca nada.
  if (!before) {
    report.cleanup = { skipped: true };
    return;
  }
  const notes = [];
  try { rv.exec('update private.email_settings set processing_enabled = false where id;'); } catch (error) { notes.push(`apagar: ${error.message}`); }
  try {
    rv.exec(`begin;${runRowsCleanup(TAG)}
delete from private.email_quota_usage where scope in ('GLOBAL', 'PLATFORM');
update private.email_settings s set processing_enabled = b.processing_enabled, global_pause = b.global_pause, delivery_mode = b.delivery_mode,
  global_daily_quota = b.global_daily_quota, global_monthly_quota = b.global_monthly_quota, owner_daily_quota = b.owner_daily_quota,
  recipient_daily_limit = b.recipient_daily_limit, recipient_weekly_limit = b.recipient_weekly_limit, batch_size = b.batch_size,
  max_attempts = b.max_attempts, lease_seconds = b.lease_seconds, idempotency_window_hours = b.idempotency_window_hours,
  updated_at = b.updated_at, updated_by = b.updated_by
from json_populate_record(null::private.email_settings, ${lit(settingsBefore)}::json) b where s.id;
commit;`);
  } catch (error) { notes.push(`filas: ${error.message}`); }
  try {
    const userIds = [...new Set([...created, ...rv.rows(`select id::text as c1 from auth.users where email like ${lit(`f0-${TAG}-%@example.test`)}`).map(([id]) => id)])];
    const athleteIds = ids ? Array.from({ length: ATHLETES }, (_, i) => ids[`a${i + 1}`]).filter(Boolean) : [];
    notes.push(...await rv.cleanupRun(rv.adminClient(keys.adminKey), { userIds, athleteIds }));
  } catch (error) { notes.push(`cuentas: ${error.message}`); }
  let secrets = { ok: true, names: null };
  if (secretsSet) secrets = unsetRunSecrets();
  const state = one(`select concat_ws('|', (select processing_enabled::text || '/' || global_pause::text || '/' || delivery_mode from private.email_settings where id),
    (select count(*) from private.email_outbox) + (select count(*) from private.email_rules) + (select count(*) from private.email_audit)
      + (select count(*) from private.email_coach_consents) + (select count(*) from private.email_suppressions) + (select count(*) from private.email_quota_usage)
      + (select count(*) from private.email_provider_events) + (select count(*) from private.email_events) + (select count(*) from private.email_unsubscribe_tokens),
    (select count(*) from auth.users where email like 'f0-%@example.test')) as c1`);
  const diffs = rv.diffSnapshots(before, rv.snapshot());
  report.cleanup = { state, changedTables: diffs, secretsRemoved: secrets.ok, notes: notes.slice(0, 5) };
  check('L.01', 'Limpieza: procesamiento APAGADO, sin pausa y en simulación; cola de F8 vacía; 0 cuentas QA; secretos temporales retirados; instantánea completa igual a la inicial',
    state === 'false/false/sandbox|0|0' && secrets.ok && diffs.length === 0 && notes.length === 0,
    `${state} · secretos ${secrets.ok ? 'retirados' : 'NO retirados'} · ${diffs.join(', ') || 'sin diferencias'}${notes.length ? ` · ${notes.join(' | ')}` : ''}`);
}

try {
  await main();
} catch (error) {
  check('J.ERR', 'La aceptación terminó sin excepción', false, error?.message);
} finally {
  await cleanup();
}
const failed = results.filter((r) => !r.ok).length;
mkdirSync(resolve(REPO, '.lab/f8/review'), { recursive: true });
writeFileSync(resolve(REPO, `.lab/f8/review/f8-review-acceptance-${TAG}.json`), `${JSON.stringify({ ...report, results }, null, 2)}\n`);
console.log(`F8 · aceptación alojada ${TAG}: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
process.exit(failed ? 1 : 0);

// F7.6 · Activación controlada del procesador de borradores en un proyecto con F7.6 ya aplicada y registrada: producción en
// la ventana del lote F6–F7.6 (tools/release/batch-f6-f76.mjs) o revisión. Nunca aprueba, activa planes, envía ni borra.
//   node tools/release/f76-activate.mjs --ref <ref> status
//   node tools/release/f76-activate.mjs --ref <ref> probe                  -> funciones: 401 sin clave o con la publicable, 405
//                                                                           con GET; con el procesamiento APAGADO, 200 sin reclamar
//   node tools/release/f76-activate.mjs --ref <ref> secrets [--execute]    -> URL y clave secreta del proyecto en Vault
//   node tools/release/f76-activate.mjs --ref <ref> processing on|off [--execute] [--watch <segundos>]
// Salvaguardas:
// - El CLI de esta copia debe estar enlazado a <ref> (assertLinked). F7.6 debe estar aplicada y registrada: tablas, RPC,
//   disparo y las dos versiones en el historial.
// - Las claves se piden al CLI (`projects api-keys --reveal`) y se quedan en memoria: nunca en disco ni en la salida. La
//   consulta que guarda el secreto viaja como argumento del CLI, sin archivo, y su salida se filtra. Los valores de Vault
//   solo se comparan dentro de la consulta: nunca se leen ni se imprimen.
// - «processing on» exige secretos 2/2 (la URL del propio proyecto y una clave con forma sb_secret_), el trabajo de cron
//   activo y la función desplegada. Mide tareas, borradores, aprobaciones y zonas antes de activar. Con --watch las vuelve a
//   medir tras varios disparos, para comprobar que activar no crea trabajo (sin relleno de la cartera) y que las ejecuciones
//   del cron terminan bien. Si aparecen tareas nuevas, se listan por motivo de encolado: son altas reales, no relleno.
// - La función de retención de F6 solo se sondea sin clave, con la publicable y con GET. Nunca se piden DRY_RUN ni EXECUTE,
//   y no se programa ninguna purga.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, arg, assertLinked, cliRows, fail, flag, redact } from './release-common.mjs';

const ref = arg('--ref', { required: true });
assertLinked(ref);
const positional = [];
for (let i = 2; i < process.argv.length; i += 1) {
  const value = process.argv[i];
  if (value === '--ref' || value === '--watch') { i += 1; continue; }
  if (!value.startsWith('--')) positional.push(value);
}
const [action, mode] = positional;
const execute = flag('--execute');
const JOB = 'genesis-program-drafts-every-minute';
const SECRET_NAMES = Object.freeze(['genesis_program_drafts_url', 'genesis_program_drafts_key']);
const VERSIONS = Object.freeze(['20261209200000', '20261209200100']);
const PROJECT_URL = `https://${ref}.supabase.co`;
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
if (!existsSync(CLI)) fail('no se encontró el CLI de Supabase en node_modules.');
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const cleanEnv = () => {
  const env = { ...process.env };
  for (const name of ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES']) delete env[name];
  return env;
};
const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: cleanEnv() });

function state() {
  return cliRows(`select
    to_regclass('private.program_draft_tasks') is not null as tables,
    to_regprocedure('public.genesis_program_drafts(text,uuid,jsonb)') is not null as rpc,
    to_regprocedure('public.genesis_program_draft_worker(text,jsonb)') is not null as worker,
    to_regprocedure('private.genesis_dispatch_program_drafts()') is not null as dispatch,
    (select count(*) from supabase_migrations.schema_migrations where version in (${VERSIONS.map(q).join(', ')})) as registered,
    (select count(*) from supabase_migrations.schema_migrations) as history,
    (select max(version) from supabase_migrations.schema_migrations) as last,
    (select count(*) from cron.job where jobname = ${q(JOB)} and active) as job,
    (select count(*) from vault.secrets where name in (${SECRET_NAMES.map(q).join(', ')})) as secrets,
    coalesce((select ds.decrypted_secret = ${q(PROJECT_URL)} from vault.decrypted_secrets ds where ds.name = ${q(SECRET_NAMES[0])}), false) as url_ok,
    coalesce((select ds.decrypted_secret like 'sb\\_secret\\_%' from vault.decrypted_secrets ds where ds.name = ${q(SECRET_NAMES[1])}), false) as key_shape`)[0];
}
function requireInstalled(s) {
  if (!(s.tables && s.rpc && s.worker && s.dispatch) || Number(s.registered) !== 2) {
    fail(`F7.6 no está aplicada y registrada en ${ref} (tablas ${s.tables}, RPC ${s.rpc}, procesador ${s.worker}, disparo ${s.dispatch}, versiones ${s.registered}/2).`);
  }
}
function counts() {
  return cliRows(`select (select processing_enabled from private.program_draft_settings where id) as enabled,
    (select count(*) from private.program_draft_tasks) as tasks,
    (select coalesce(json_object_agg(state, n), '{}'::json) from (select state, count(*) as n from private.program_draft_tasks group by state) s) as by_state,
    (select coalesce(json_object_agg(enqueue_reason, n), '{}'::json) from (select enqueue_reason, count(*) as n from private.program_draft_tasks group by enqueue_reason) s) as by_reason,
    (select count(*) from private.training_plan_drafts) as drafts,
    (select count(*) from private.program_draft_approvals) as approvals,
    (select count(*) from private.athlete_reported_time_zones) as zones,
    clock_timestamp() as at`)[0];
}
const describe = (c) => `procesamiento ${c.enabled ? 'ACTIVADO' : 'apagado'} · tareas ${c.tasks} ${JSON.stringify(c.by_state)} · borradores ${c.drafts} · aprobaciones ${c.approvals} · zonas ${c.zones}`;
function functions() {
  const r = cli(['functions', 'list', '--project-ref', ref, '-o', 'json']);
  const a = r.stdout.indexOf('['); const b = r.stdout.lastIndexOf(']');
  if (r.status !== 0 || a < 0) fail(`no se pudo listar las funciones: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  return JSON.parse(r.stdout.slice(a, b + 1)).map((f) => ({ slug: f.slug, status: f.status, version: f.version, verifyJwt: f.verify_jwt, updatedAt: f.updated_at }));
}
const describeFunctions = (list) => list.map((f) => `${f.slug} v${f.version} ${f.status}${f.verifyJwt ? '' : ' (sin verify_jwt)'}`).join(' · ');
function keys() {
  const r = cli(['projects', 'api-keys', '--project-ref', ref, '--reveal', '-o', 'json']);
  let list;
  try { list = JSON.parse(r.stdout.slice(r.stdout.indexOf('['), r.stdout.lastIndexOf(']') + 1)); } catch { fail('el CLI no devolvió la lista de claves (¿sesión del CLI caducada?).'); }
  const pick = (predicate) => list.find(predicate)?.api_key;
  const secret = pick((k) => k.type === 'secret' && /^sb_secret_[\w-]{20,}$/.test(k.api_key ?? ''));
  const publishable = pick((k) => k.type === 'publishable' && /^sb_publishable_[\w-]{10,}$/.test(k.api_key ?? ''));
  if (!secret || !publishable) fail(`el proyecto ${ref} no tiene clave secreta (sb_secret_) o publicable: el disparo de F7.6 no puede autenticarse.`);
  return { secret, publishable };
}
const scrub = (text, k) => redact([k?.secret, k?.publishable].filter(Boolean).reduce((t, v) => t.split(v).join('<clave>'), String(text)));

const s = state();
requireInstalled(s);

if (action === 'status') {
  const c = counts();
  console.log(`F7.6 · ${ref} · historial ${s.history} (última ${s.last}; versiones de F7.6 ${s.registered}/2)`);
  console.log(`  tablas, RPC, procesador y disparo: sí · trabajo de cron activo: ${s.job} · secretos de Vault ${s.secrets}/2 (URL del proyecto: ${s.url_ok ? 'sí' : 'no'}; clave con forma sb_secret_: ${s.key_shape ? 'sí' : 'no'})`);
  console.log(`  ${describe(c)}`);
  console.log(`  motivos de encolado: ${JSON.stringify(c.by_reason)}`);
  console.log(`  funciones: ${describeFunctions(functions())}`);
  process.exit(0);
}

if (action === 'probe') {
  const c = counts();
  const k = keys();
  const call = async (name, init) => {
    const r = await fetch(`${PROJECT_URL}/functions/v1/${name}`, init);
    let body = null;
    try { body = await r.json(); } catch { body = null; }
    return { status: r.status, body };
  };
  const json = { 'content-type': 'application/json' };
  const out = {};
  for (const name of ['genesis-program-drafts', 'genesis-meal-evidence-retention']) {
    out[name] = {
      none: (await call(name, { method: 'POST', headers: json, body: '{}' })).status,
      publishable: (await call(name, { method: 'POST', headers: { ...json, apikey: k.publishable, authorization: `Bearer ${k.publishable}` }, body: '{}' })).status,
      get: (await call(name, { method: 'GET', headers: { apikey: k.secret } })).status,
    };
  }
  let processor = 'no se llamó (procesamiento activado: el disparo programado es quien la llama)';
  if (!c.enabled) {
    const r = await call('genesis-program-drafts', { method: 'POST', headers: { ...json, apikey: k.secret }, body: '{}' });
    const numbers = Object.fromEntries(Object.entries(r.body ?? {}).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean'));
    processor = `${r.status} · ${scrub(JSON.stringify(numbers), k)} · campos ${Object.keys(r.body ?? {}).sort().join(',')}`;
  }
  const expected = (o) => o.none === 401 && o.publishable === 401 && o.get === 405;
  console.log(`F7.6 · sonda de funciones en ${ref} (${describe(c)})`);
  for (const [name, o] of Object.entries(out)) console.log(`  ${name}: sin clave ${o.none} · publicable ${o.publishable} · GET ${o.get} → ${expected(o) ? 'correcto' : 'NO ESPERADO'}`);
  console.log(`  genesis-program-drafts con la clave secreta: ${processor}`);
  const after = counts();
  console.log(`  después: ${describe(after)}`);
  const ok = Object.values(out).every(expected) && (c.enabled || processor.startsWith('200')) && Number(after.drafts) === Number(c.drafts) && Number(after.approvals) === Number(c.approvals);
  process.exit(ok ? 0 : 1);
}

if (action === 'secrets') {
  const k = keys();
  const upsert = (name, value, description) => `case when exists (select 1 from vault.secrets where name = ${q(name)})
      then (select vault.update_secret(s.id, ${q(value)}, ${q(name)}, ${q(description)}) from vault.secrets s where s.name = ${q(name)})::text
      else vault.create_secret(${q(value)}, ${q(name)}, ${q(description)})::text end`;
  if (execute) {
    const sql = `select ${upsert(SECRET_NAMES[0], PROJECT_URL, 'F7.6 disparo: URL del proyecto')} is not null as url, ${upsert(SECRET_NAMES[1], k.secret, 'F7.6 disparo: clave secreta del proyecto')} is not null as key`;
    const r = cli(['db', 'query', '--linked', sql]);
    if (r.status !== 0) fail(`secretos no guardados: ${scrub(`${r.stdout}\n${r.stderr}`, k).slice(0, 400)}`);
  }
  const after = state();
  console.log(`F7.6 · secretos de Vault en ${ref} ${execute ? 'guardados' : '(ensayo: no se cambió nada)'}: ${after.secrets}/2 · URL del proyecto: ${after.url_ok ? 'sí' : 'no'} · clave con forma sb_secret_: ${after.key_shape ? 'sí' : 'no'}`);
  process.exit(execute && !(Number(after.secrets) === 2 && after.url_ok && after.key_shape) ? 1 : 0);
}

if (action === 'processing') {
  if (!['on', 'off'].includes(mode)) fail('uso: f76-activate.mjs --ref <ref> processing on|off [--execute] [--watch <segundos>]');
  if (mode === 'on') {
    if (Number(s.secrets) !== 2 || !s.url_ok || !s.key_shape) fail(`antes de activar: secretos ${s.secrets}/2, URL del proyecto ${s.url_ok}, clave ${s.key_shape}.`);
    if (Number(s.job) !== 1) fail(`antes de activar: trabajo de cron activo ${s.job}/1.`);
    const fn = functions().find((f) => f.slug === 'genesis-program-drafts');
    if (!fn || fn.status !== 'ACTIVE' || fn.verifyJwt) fail(`antes de activar: la función genesis-program-drafts no está desplegada como se espera (${fn ? `${fn.status}, verify_jwt ${fn.verifyJwt}` : 'ausente'}).`);
  }
  const before = counts();
  console.log(`F7.6 · ${ref} · antes: ${describe(before)}`);
  if (!execute) {
    console.log(`  ensayo: no se cambió nada (procesamiento ${mode === 'on' ? 'se activaría' : 'se apagaría'}).`);
    process.exit(0);
  }
  const changed = cliRows(`update private.program_draft_settings set processing_enabled = ${mode === 'on'}, updated_at = clock_timestamp() where id
    returning processing_enabled as enabled, updated_at as at`)[0];
  console.log(`  ${changed.enabled ? 'ACTIVADO' : 'apagado'} a las ${new Date(changed.at).toISOString()}`);
  const watch = Number(arg('--watch') ?? 0);
  if (watch > 0) {
    const until = Date.now() + watch * 1000;
    while (Date.now() < until) {
      await sleep(Math.min(30000, until - Date.now()));
      const c = counts();
      console.log(`  +${Math.round((Date.now() - (until - watch * 1000)) / 1000)} s · ${describe(c)}`);
    }
    const runs = cliRows(`select count(*) filter (where d.status = 'succeeded') as ok, count(*) filter (where d.status <> 'succeeded') as other,
      coalesce(string_agg(distinct d.status, ',') filter (where d.status <> 'succeeded'), '') as statuses
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where j.jobname = ${q(JOB)} and d.start_time >= ${q(changed.at)}::timestamptz`)[0];
    const after = counts();
    const newTasks = Number(after.tasks) - Number(before.tasks);
    console.log(`  tras ${watch} s: tareas ${before.tasks} → ${after.tasks} · borradores ${before.drafts} → ${after.drafts} · aprobaciones ${before.approvals} → ${after.approvals}`);
    console.log(`  ejecuciones del cron desde el cambio: ${runs.ok} correctas${Number(runs.other) ? `, ${runs.other} con estado ${runs.statuses}` : ''}`);
    if (newTasks > 0) console.log(`  tareas nuevas durante la observación (altas reales, no relleno): motivos ${JSON.stringify(after.by_reason)}`);
    if (Number(after.approvals) !== Number(before.approvals)) fail('las aprobaciones cambiaron durante la observación: revisar de inmediato.');
    if (Number(runs.other) > 0) process.exit(1);
  }
  process.exit(0);
}

fail('uso: f76-activate.mjs --ref <ref> status | probe | secrets [--execute] | processing on|off [--execute] [--watch <segundos>]');

// F8 · Funciones, configuración, comprobación y reversión del motor de correos en un proyecto con el lote F8 aplicado
// (tools/release/batch-f8.mjs). SIEMPRE en simulación y con el procesamiento APAGADO: esta herramienta no sabe encenderlo, no
// guarda los secretos de Vault del disparo, no configura proveedor, remitente ni webhook, y no envía nada.
//   node tools/release/f8-release.mjs --ref <ref> --commit <sha> --expected <expected-fingerprint-f8.json> <acción>
//     status                        estado de solo lectura
//     functions [--execute]         despliega las tres funciones desde el commit (árboles de Git aceptados)
//     source                        descarga las tres funciones desplegadas y las compara con el commit
//     app-origin [--execute]        GENESIS_APP_ORIGIN = origen oficial; nunca sobrescribe otro valor
//     probe                         respuestas de las tres funciones y sandbox efectivo, sin escribir nada
//     watch <segundos>              el cron de F8 corre y no despacha; el de borradores de F7.6 sigue bien
//     processing off [--execute]    apaga el procesamiento (emergencia)
//     revert dispatch|all [--execute] [--target local]
//                                   dispatch: retira el cron y su función (la cola y los ajustes se quedan);
//                                   all: disparo y motor, y retira sus versiones del historial. Con filas, F8 queda archivada en
//                                   private.f8_archive_* y las preferencias y bajas de F6 se conservan. Ensayo revertido sin --execute.
//   --secrets-before <archivo>      huellas de las variables de funciones tomadas por preflight-f8.mjs --secrets-out (fuera del
//                                   repo): functions, app-origin y status comprueban que ninguna compartida cambió.
// Salvaguardas: el CLI de esta copia debe estar enlazado a <ref>; las claves se piden al CLI, se quedan en memoria y la salida se
// filtra; el catálogo debe ser el estado ensayado sobre el respaldo. Ninguna acción toca las funciones ni el cron de F7.6.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { TARGETS } from '../../scripts/hosting/cloudflare-targets.mjs';
import { BATCH_F8, BATCH_F8_FORBIDDEN_ENV, BATCH_F8_FUNCTIONS, BATCH_F8_JOB, BATCH_F8_PREVIOUS, BATCH_F8_SHARED_TREE, BATCH_F8_VAULT } from './batch-f8.mjs';
import { REPO, arg, assertLinked, cliQuery, cliRows, fail, flag, gitBlob, psqlContainer, readJson, redact, resolveCommit, sha256 } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const commit = resolveCommit(arg('--commit', { required: true }));
const expected = readJson(resolve(arg('--expected', { required: true })));
const execute = flag('--execute');
const local = arg('--target') === 'local';
const positional = [];
for (let i = 2; i < process.argv.length; i += 1) {
  if (['--ref', '--commit', '--expected', '--target', '--secrets-before'].includes(process.argv[i])) { i += 1; continue; }
  if (!process.argv[i].startsWith('--')) positional.push(process.argv[i]);
}
const [action, mode] = positional;
if (local && action !== 'revert') fail('--target local solo existe para revert.');
if (!local) assertLinked(ref);
if (expected.ref !== ref || expected.batch !== 'f8' || expected.pass !== true || expected.release_commit !== commit) {
  fail('las huellas esperadas no son de un ensayo superado de F8 con este proyecto y este commit.');
}
const target = Object.values(TARGETS).find((t) => t.supabaseRef === ref);
const SLUGS = Object.keys(BATCH_F8_FUNCTIONS);
const PROJECT_URL = `https://${ref}.supabase.co`;
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
if (!existsSync(CLI)) fail('no se encontró el CLI de Supabase en node_modules.');
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const cli = (args, opts = {}) => {
  const env = { ...process.env };
  for (const name of ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES']) delete env[name];
  return spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env, ...opts });
};
const cliList = (args) => {
  const r = cli([...args, '--project-ref', ref, '-o', 'json']);
  const a = r.stdout.indexOf('['); const b = r.stdout.lastIndexOf(']');
  if (r.status !== 0 || a < 0) fail(`el CLI no respondió a «${args.join(' ')}»: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  return JSON.parse(r.stdout.slice(a, b + 1));
};
const PHASE_FP_SQL = `select ${gitBlob(commit, 'scripts/lab/f3-fingerprint.sql').toString('utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const functions = () => cliList(['functions', 'list']).map((f) => ({ slug: f.slug, version: f.version, status: f.status, verify_jwt: f.verify_jwt })).sort((a, b) => a.slug.localeCompare(b.slug));
const describeFunctions = (list) => list.map((f) => `${f.slug} v${f.version} ${f.status}${f.verify_jwt ? '' : ' (sin verify_jwt)'}`).join(' · ');
const digests = () => Object.fromEntries(cliList(['secrets', 'list']).map((s) => [s.name, s.value]).sort());
const beforeFile = arg('--secrets-before') ? readJson(resolve(arg('--secrets-before'))) : null;

function state() {
  const s = cliRows(`select (${PHASE_FP_SQL}) as phase,
    (select count(*) from supabase_migrations.schema_migrations) as history, (select max(version) from supabase_migrations.schema_migrations) as last,
    (select count(*) from supabase_migrations.schema_migrations where version in (${BATCH_F8.map((m) => q(m.version)).join(', ')})) as registered,
    (select count(*) from cron.job where jobname = ${q(BATCH_F8_JOB)} and active) as job,
    (select count(*) from vault.secrets where name in (${BATCH_F8_VAULT.map(q).join(', ')})) as vault,
    to_regclass('private.email_outbox') is not null as tables`)[0];
  if (!s.tables) return { ...s, f8: null };
  s.f8 = cliRows(`select (select processing_enabled from private.email_settings where id) as enabled,
    (select global_pause from private.email_settings where id) as pause, (select delivery_mode from private.email_settings where id) as mode,
    (select count(*) from private.email_rules where enabled) as rules_on, (select count(*) from private.email_campaigns) as campaigns,
    (select count(*) from private.email_outbox) as outbox, (select count(*) from private.email_events) as events,
    (select count(*) from private.email_provider_events) as provider_events, (select count(*) from private.email_unsubscribe_tokens) as tokens,
    (select count(*) from private.email_coach_consents) as consents, (select count(*) from private.email_suppressions) as suppressions,
    (select count(*) from private.email_outbox where mode <> 'sandbox') as live_rows`)[0];
  return s;
}
const f76 = () => cliRows(`select (select processing_enabled from private.program_draft_settings where id) as enabled,
  (select count(*) from private.program_draft_tasks) as tasks, (select count(*) from private.program_draft_tasks where state = 'FAILED') as failed,
  (select count(*) from cron.job where jobname = 'genesis-program-drafts-every-minute' and active) as job`)[0];
const describeF8 = (f) => (f ? `procesamiento ${f.enabled ? 'ENCENDIDO' : 'apagado'} · pausa ${f.pause ? 'sí' : 'no'} · modo ${f.mode} · reglas activas ${f.rules_on} · campañas ${f.campaigns} · cola ${f.outbox} · eventos ${f.events} · eventos del proveedor ${f.provider_events} · tokens ${f.tokens} · permisos ${f.consents} · supresiones ${f.suppressions}` : 'F8 no instalada');
const applied = (s) => s.phase === expected.after_all.phase && Number(s.registered) === BATCH_F8.length && s.f8;
function requireApplied() {
  const s = state();
  if (!applied(s)) fail(`el lote F8 no está aplicado y registrado con el estado ensayado (registradas ${s.registered}/${BATCH_F8.length}).`);
  if (s.f8.enabled || s.f8.mode !== 'sandbox') fail(`F8 debe estar apagada y en simulación (${describeF8(s.f8)}).`);
  return s;
}
// Variables compartidas: nada de lo que había antes cambia; solo puede aparecer GENESIS_APP_ORIGIN.
function sharedUnchanged(now) {
  if (!beforeFile) return { ok: null, text: 'sin --secrets-before' };
  const changed = Object.keys(beforeFile.digests).filter((n) => now[n] !== beforeFile.digests[n]);
  const added = Object.keys(now).filter((n) => !(n in beforeFile.digests));
  const ok = changed.length === 0 && added.every((n) => n === 'GENESIS_APP_ORIGIN');
  return { ok, text: `${Object.keys(beforeFile.digests).length - changed.length}/${Object.keys(beforeFile.digests).length} variables anteriores sin cambios${changed.length ? ` (CAMBIADAS: ${changed.join(', ')})` : ''} · nuevas: ${added.join(', ') || 'ninguna'}` };
}
const originState = (d) => (!d.GENESIS_APP_ORIGIN ? 'ausente' : d.GENESIS_APP_ORIGIN === sha256(target.url) ? 'origen oficial' : 'OTRO VALOR');
// Las funciones que ya existían conservan su versión.
function othersUnchanged(list) {
  if (!beforeFile) return { ok: null, text: 'sin --secrets-before' };
  const before = beforeFile.functions.filter((f) => !SLUGS.includes(f.slug));
  const changed = before.filter((b) => JSON.stringify(list.find((f) => f.slug === b.slug)) !== JSON.stringify(b)).map((b) => b.slug);
  return { ok: changed.length === 0, text: `${before.length - changed.length}/${before.length} funciones anteriores sin cambios${changed.length ? ` (CAMBIADAS: ${changed.join(', ')})` : ''}` };
}

if (action === 'status') {
  const s = state(); const list = functions(); const d = digests(); const drafts = f76();
  const shared = sharedUnchanged(d); const others = othersUnchanged(list);
  const forbidden = Object.keys(d).filter((n) => BATCH_F8_FORBIDDEN_ENV.includes(n));
  console.log(`F8 · ${ref} · ${new Date().toISOString()} · historial ${s.history} (última ${s.last}; versiones de F8 ${s.registered}/${BATCH_F8.length})`);
  console.log(`  catálogo: ${s.phase === expected.after_all.phase ? 'estado F8 ensayado' : s.phase === expected.base.phase ? 'base sin F8' : `DISTINTO (${s.phase})`}`);
  console.log(`  ${describeF8(s.f8)}`);
  console.log(`  trabajo de cron de F8 activo: ${s.job} · secretos de Vault del disparo: ${s.vault}/2`);
  console.log(`  funciones: ${describeFunctions(list)} · ${others.text}`);
  console.log(`  GENESIS_APP_ORIGIN: ${originState(d)} · variables del proveedor, modo o webhook: ${forbidden.join(', ') || 'ninguna'} · ${shared.text}`);
  console.log(`  F7.6: procesamiento ${drafts.enabled ? 'ACTIVADO' : 'apagado'} · tareas ${drafts.tasks} · fallidas ${drafts.failed} · cron activo ${drafts.job}`);
  process.exit(forbidden.length || shared.ok === false || others.ok === false || (s.f8 && (s.f8.enabled || s.f8.mode !== 'sandbox')) ? 1 : 0);
}

if (action === 'functions') {
  requireApplied();
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--', 'supabase/functions', 'supabase/config.toml'], { cwd: REPO, encoding: 'utf8' }).trim();
  if (head !== commit || dirty) fail('la copia de trabajo no es el commit indicado o tiene cambios en supabase/functions: lo desplegado no sería lo ensayado.');
  const trees = { ...BATCH_F8_FUNCTIONS, _shared: BATCH_F8_SHARED_TREE };
  for (const [name, want] of Object.entries(trees)) {
    const got = execFileSync('git', ['rev-parse', `${commit}:supabase/functions/${name}`], { cwd: REPO, encoding: 'utf8' }).trim();
    if (got !== want) fail(`${name}: el árbol ${got.slice(0, 12)} no es el aceptado en revisión (${want.slice(0, 12)}).`);
  }
  console.log(`F8 · funciones desde ${commit.slice(0, 7)} a ${ref}: ${Object.entries(trees).map(([n, t]) => `${n} ${t.slice(0, 12)}`).join(' · ')}`);
  if (!execute) { console.log('  ensayo: no se desplegó nada.'); process.exit(0); }
  for (const name of SLUGS) {
    const r = cli(['functions', 'deploy', name, '--project-ref', ref, '--no-verify-jwt', '--use-api']);
    if (r.status !== 0) fail(`${name}: despliegue fallido; detenido: ${redact(`${r.stdout}\n${r.stderr}`).slice(-500)}`);
    console.log(`  ✓ ${name} desplegada`);
  }
  const list = functions(); const others = othersUnchanged(list);
  const ok = SLUGS.every((s) => list.some((f) => f.slug === s && f.status === 'ACTIVE' && f.verify_jwt === false));
  console.log(`  ${ok ? '✓' : '✗'} ${describeFunctions(list)}\n  ${others.ok === false ? '✗' : '✓'} ${others.text}`);
  process.exit(ok && others.ok !== false ? 0 : 1);
}

if (action === 'source') {
  const walk = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  let bad = 0;
  for (const name of SLUGS) {
    const dir = mkdtempSync(join(tmpdir(), 'f8-src-'));
    try {
      const r = cli(['functions', 'download', name, '--project-ref', ref, '--use-api', '--workdir', dir]);
      if (r.status !== 0) fail(`${name}: no se pudo descargar: ${redact(`${r.stdout}\n${r.stderr}`).slice(-300)}`);
      const root = join(dir, 'supabase', 'functions');
      let same = 0; const diff = [];
      for (const file of walk(root)) {
        const path = relative(root, file).replace(/\\/g, '/');
        const g = spawnSync('git', ['show', `${commit}:supabase/functions/${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
        const lf = (b) => b.toString('utf8').replace(/\r\n/g, '\n').trimEnd();
        if (g.status === 0 && lf(g.stdout) === lf(readFileSync(file))) same += 1; else diff.push(path);
      }
      if (diff.length || !same) bad += 1;
      console.log(`  ${diff.length || !same ? '✗' : '✓'} ${name}: ${same} archivos iguales a ${commit.slice(0, 7)}${diff.length ? ` · distintos o sin par: ${diff.join(', ')}` : ''}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  process.exit(bad ? 1 : 0);
}

if (action === 'app-origin') {
  requireApplied();
  const before = digests();
  const now = originState(before);
  console.log(`F8 · GENESIS_APP_ORIGIN en ${ref}: ${now} · valor previsto ${target.url}`);
  if (now === 'OTRO VALOR') fail('ya existe con otro valor: no se sobrescribe.');
  if (now === 'origen oficial' || !execute) { console.log(now === 'ausente' ? '  ensayo: no se cambió nada.' : '  ya tiene el origen oficial; nada que cambiar.'); process.exit(0); }
  const r = cli(['secrets', 'set', `GENESIS_APP_ORIGIN=${target.url}`, '--project-ref', ref]);
  if (r.status !== 0) fail(`no se fijó: ${redact(`${r.stdout}\n${r.stderr}`).slice(-300)}`);
  const after = digests(); const shared = sharedUnchanged(after);
  const changed = Object.keys(before).filter((n) => before[n] !== after[n]);
  console.log(`  ${originState(after) === 'origen oficial' && !changed.length ? '✓' : '✗'} fijado: ${originState(after)} · variables que ya existían cambiadas: ${changed.join(', ') || 'ninguna'} · ${shared.text}`);
  process.exit(originState(after) === 'origen oficial' && !changed.length && shared.ok !== false ? 0 : 1);
}

if (action === 'probe') {
  const s0 = requireApplied();
  const keyList = cli(['projects', 'api-keys', '--project-ref', ref, '--reveal', '-o', 'json']);
  let keys;
  try { keys = JSON.parse(keyList.stdout.slice(keyList.stdout.indexOf('['), keyList.stdout.lastIndexOf(']') + 1)); } catch { fail('el CLI no devolvió las claves.'); }
  const secret = keys.find((k) => k.type === 'secret' && /^sb_secret_[\w-]{20,}$/.test(k.api_key ?? ''))?.api_key;
  const publishable = keys.find((k) => k.type === 'publishable' && /^sb_publishable_[\w-]{10,}$/.test(k.api_key ?? ''))?.api_key;
  if (!secret || !publishable) fail('faltan la clave secreta o la publicable del proyecto.');
  const scrub = (t) => redact([secret, publishable].reduce((x, v) => x.split(v).join('<clave>'), String(t)));
  const call = async (name, init, query = '') => {
    const r = await fetch(`${PROJECT_URL}/functions/v1/${name}${query}`, { redirect: 'manual', ...init });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* texto */ }
    return { status: r.status, body, text, headers: r.headers };
  };
  const json = { 'content-type': 'application/json' };
  const results = [];
  const check = (what, ok, got) => { results.push(ok); console.log(`  ${ok ? '✓' : '✗'} ${what}: ${scrub(got)}`); };
  console.log(`F8 · sonda de funciones en ${ref} · ${new Date().toISOString()} · ${describeF8(s0.f8)}`);
  const none = await call('genesis-email-dispatch', { method: 'POST', headers: json, body: '{}' });
  const pub = await call('genesis-email-dispatch', { method: 'POST', headers: { ...json, apikey: publishable, authorization: `Bearer ${publishable}` }, body: '{}' });
  const get = await call('genesis-email-dispatch', { method: 'GET', headers: { apikey: secret } });
  check('dispatch sin clave / publicable / GET (401/401/405)', `${none.status}/${pub.status}/${get.status}` === '401/401/405', `${none.status}/${pub.status}/${get.status}`);
  const d = await call('genesis-email-dispatch', { method: 'POST', headers: { ...json, apikey: secret }, body: '{}' });
  check('dispatch con la clave secreta: 200, apagado, nada reclamado, modo efectivo sandbox y sin pedir live',
    d.status === 200 && d.body?.ok === true && d.body?.stopped === 'PROCESSING_DISABLED' && d.body?.claimed === 0 && d.body?.mode === 'sandbox' && d.body?.liveBlocked === false,
    `${d.status} ${JSON.stringify(d.body)}`);
  const wGet = await call('genesis-email-webhook', { method: 'GET' });
  const w = await call('genesis-email-webhook', { method: 'POST', headers: json, body: '{"type":"email.delivered"}' });
  check('webhook sin secreto configurado: GET 405 y POST 503 sin procesar', wGet.status === 405 && w.status === 503, `${wGet.status}/${w.status} ${JSON.stringify(w.body)}`);
  const u = await call('genesis-email-unsubscribe', { method: 'GET' }, `?t=${'A'.repeat(43)}`);
  check('baja GET: 200 en texto, sin redirección ni eco del token', u.status === 200 && /text\/plain/.test(u.headers.get('content-type') ?? '') && !u.headers.get('location') && !u.text.includes('A'.repeat(43)), `${u.status} ${u.headers.get('content-type')}`);
  const uPost = await call('genesis-email-unsubscribe', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }, `?t=${'A'.repeat(43)}`);
  check('baja POST con un token inexistente: 400, sin efecto', uPost.status === 400, String(uPost.status));
  const cors = await call('genesis-email-unsubscribe', { method: 'OPTIONS', headers: { Origin: target.url, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  check('baja: la página oficial puede llamarla (CORS)', cors.status < 300 && ['*', target.url].includes(cors.headers.get('access-control-allow-origin')), `${cors.status} ${cors.headers.get('access-control-allow-origin')}`);
  const s1 = state();
  check('la sonda no dejó filas ni cambió ajustes', JSON.stringify(s1.f8) === JSON.stringify(s0.f8), describeF8(s1.f8));
  process.exit(results.every(Boolean) ? 0 : 1);
}

if (action === 'watch') {
  const seconds = Number(mode ?? 0);
  if (!(seconds >= 60 && seconds <= 900)) fail('watch <segundos> (60–900).');
  const s0 = requireApplied(); const d0 = f76();
  const from = String(Object.values(cliRows("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as t")[0])[0]);
  console.log(`F8 · observación de ${seconds} s en ${ref} desde ${from}`);
  await sleep(seconds * 1000);
  const runs = cliRows(`select j.jobname as job, count(d.*) filter (where d.status = 'succeeded') as ok,
      count(d.*) filter (where d.status not in ('succeeded', 'running', 'starting')) as other,
      coalesce(round(max(extract(epoch from d.end_time - d.start_time) * 1000)::numeric, 1), 0) as max_ms
    from cron.job j left join cron.job_run_details d on d.jobid = j.jobid and d.start_time >= ${q(from)}::timestamptz group by 1 order by 1`);
  for (const r of runs) console.log(`  cron ${r.job}: ${r.ok} correctas, ${r.other} con otro estado, máximo ${r.max_ms} ms`);
  const s1 = state(); const d1 = f76();
  console.log(`  F8 antes:   ${describeF8(s0.f8)}\n  F8 después: ${describeF8(s1.f8)}`);
  console.log(`  F7.6: procesamiento ${d1.enabled ? 'ACTIVADO' : 'apagado'} · tareas ${d0.tasks} → ${d1.tasks} · fallidas ${d0.failed} → ${d1.failed}`);
  const enough = Math.floor(seconds / 60);
  const ok = runs.every((r) => Number(r.ok) >= enough && Number(r.other) === 0) && runs.some((r) => r.job === BATCH_F8_JOB)
    && Number(s1.f8.outbox) === Number(s0.f8.outbox) && Number(s1.f8.events) === Number(s0.f8.events) && !s1.f8.enabled && d1.enabled && Number(d1.failed) === Number(d0.failed);
  console.log(`  ${ok ? '✓' : '✗'} F8 apagada no despacha y los demás trabajos siguen bien`);
  process.exit(ok ? 0 : 1);
}

if (action === 'processing') {
  if (mode !== 'off') fail('solo «processing off»: encender F8 necesita su propio encargo.');
  if (execute) cliRows('update private.email_settings set processing_enabled = false, updated_at = clock_timestamp() where id and processing_enabled returning id');
  console.log(`F8 · ${ref}: ${describeF8(state().f8)}${execute ? '' : ' (ensayo: no se cambió nada)'}`);
  process.exit(0);
}

if (action === 'revert') {
  if (!['dispatch', 'all'].includes(mode)) fail('uso: revert dispatch|all [--execute] [--target local]');
  const [engine, dispatch] = BATCH_F8;
  const text = (m) => {
    const blob = gitBlob(commit, m.revert);
    if (sha256(blob) !== m.revertSha256 || blob.includes(0x0d)) fail(`${m.revert} no es la reversión ensayada.`);
    return blob.toString('utf8').split('\n').filter((l) => !/^\s*(begin|commit);\s*$/i.test(l)).join('\n');
  };
  const steps = mode === 'all' ? [dispatch, engine] : [dispatch];
  const want = mode === 'all' ? expected.base.phase : expected.steps[0].after.phase;
  const versions = steps.map((m) => q(m.version)).join(', ');
  // La huella se mide sin los archivos private.f8_archive_* (se eliminan en una subtransacción que se deshace).
  const sql = `begin;
do $guard$ begin
  if (select processing_enabled from private.email_settings where id) then raise exception 'F8_REVERT_PROCESSING_ON'; end if;
  if (${PHASE_FP_SQL}) <> '${expected.after_all.phase}' then raise exception 'F8_REVERT_CATALOG_NOT_EXPECTED'; end if;
  if (select max(version) from supabase_migrations.schema_migrations) <> '${dispatch.version}' then raise exception 'F8_REVERT_LATER_VERSION'; end if;
end $guard$;
create temp table f8_revert_guard on commit drop as select md5(coalesce((select string_agg(x::text, ',' order by x::text) from private.email_preferences x), '')
  || coalesce((select string_agg(x::text, ',' order by x::text) from private.email_preference_events x), '')) as f6,
  (select md5(coalesce(string_agg(jobname || schedule || command || active::text, ',' order by jobname), '')) from cron.job where jobname <> '${BATCH_F8_JOB}') as jobs;
${steps.map(text).join('\n')}
delete from supabase_migrations.schema_migrations where version in (${versions});
do $check$
declare v_fp text; v_archives text; v_rows bigint := 0;
begin
  select string_agg(format('private.%I', tablename), ', ') into v_archives from pg_tables where schemaname = 'private' and tablename like 'f8\\_archive\\_%';
  if v_archives is not null then v_rows := (select count(*) from private.f8_archive_email_outbox) + (select count(*) from private.f8_archive_email_coach_consents) + (select count(*) from private.f8_archive_email_campaigns); end if;
  begin
    if v_archives is not null then execute 'drop table ' || v_archives || ' cascade'; end if;
    v_fp := (${PHASE_FP_SQL});
    raise exception 'F8_REVERT_MEASURED';
  exception when raise_exception then
    if sqlerrm <> 'F8_REVERT_MEASURED' then raise; end if;
  end;
  if v_fp <> '${want}' then raise exception 'F8_REVERT_FINGERPRINT_MISMATCH %', v_fp; end if;
  if (select f6 from f8_revert_guard) <> md5(coalesce((select string_agg(x::text, ',' order by x::text) from private.email_preferences x), '')
    || coalesce((select string_agg(x::text, ',' order by x::text) from private.email_preference_events x), '')) then raise exception 'F8_REVERT_F6_CHANGED'; end if;
  if (select jobs from f8_revert_guard) <> (select md5(coalesce(string_agg(jobname || schedule || command || active::text, ',' order by jobname), '')) from cron.job) then raise exception 'F8_REVERT_JOBS_CHANGED'; end if;
  ${execute ? `raise notice 'F8_REVERT_OK archivos=% filas=%', coalesce(array_length(string_to_array(v_archives, ', '), 1), 0), v_rows;` : `raise exception 'F8_REVERT_DRY_RUN_OK archivos=% filas=%', coalesce(array_length(string_to_array(v_archives, ', '), 1), 0), v_rows;`}
end $check$;
commit;
select (select count(*) from supabase_migrations.schema_migrations) || '|' || (select count(*) from pg_tables where schemaname = 'private' and tablename like 'f8\\_archive\\_%')
  || '|' || (select count(*) from cron.job where jobname = '${BATCH_F8_JOB}') as state;`;
  const r = local ? psqlContainer('supabase_db_genesis-restore', sql, { single: false }) : cliQuery(sql);
  const out = `${r.stdout}\n${r.stderr}`;
  const where = local ? 'la copia genesis-restore' : ref;
  if (!execute) {
    const m = out.match(/F8_REVERT_DRY_RUN_OK archivos=(\d+) filas=(\d+)/);
    if (!m) fail(`ensayo de reversión no superado en ${where}: ${redact(out).split('\n').filter((l) => /ERROR|F8_|GENESIS_/.test(l)).join(' ').slice(0, 500)}`);
    console.log(`F8 · reversión «${mode}» ensayada y deshecha en ${where}: huella = ${mode === 'all' ? 'base sin F8' : 'motor sin disparo'} · archivos ${m[1]} · F6 y los demás trabajos de cron intactos`);
    process.exit(0);
  }
  const line = out.match(/(\d+)\|(\d+)\|(\d+)/);
  if (r.status !== 0 || !line) fail(`reversión no realizada en ${where} (la transacción no confirmó nada): ${redact(out).split('\n').filter((l) => /ERROR|F8_|GENESIS_/.test(l)).join(' ').slice(0, 500)}`);
  console.log(`F8 · reversión «${mode}» hecha en ${where}: historial ${line[1]} (previa del lote ${BATCH_F8_PREVIOUS.history}) · tablas archivadas ${line[2]} · trabajo de cron de F8 ${line[3]} · F6 y los demás trabajos intactos`);
  process.exit(0);
}

fail('acción: status | functions | source | app-origin | probe | watch <s> | processing off | revert dispatch|all');

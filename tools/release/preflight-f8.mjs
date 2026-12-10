// Comprobación previa de SOLO LECTURA del lote F8 (tools/release/batch-f8.mjs) en el proyecto enlazado, con veredicto.
// No escribe en la base de datos ni en las funciones y no pide claves con --reveal.
//   node tools/release/preflight-f8.mjs --ref <ref> --commit <sha> --expected-f76 <expected-fingerprint-f6-f76.json>
//     --served <sha servido> [--out <archivo>] [--secrets-out <archivo FUERA del repo>]
// Comprueba:
// - historial: total y última versión iguales a la previa del lote (102, 20261209200100) y ninguna versión de F8 ni posterior;
// - catálogo: huella de fase y de catálogo iguales al estado final de la ventana de la Fase 7; ninguna tabla ni archivo de F8;
// - extensiones pg_cron, http, pgcrypto y Vault; trabajos de cron: exactamente el push y los borradores de F7.6;
// - Vault sin los secretos del disparo de F8 (solo nombres; nunca valores);
// - funciones: las cinco de la Fase 7 ACTIVE y ninguna de F8; variables de funciones (solo nombres): ninguna del proveedor ni
//   del webhook, y GENESIS_APP_ORIGIN ausente o ya con el origen oficial (se compara su huella, no se sobrescribe);
// - procesador de borradores de F7.6 activado y sin tareas fallidas;
// - sitio oficial: version.json con el commit servido, el proyecto y las banderas apagadas;
// - recuentos generales, sin datos personales.
// --secrets-out guarda fuera del repositorio nombre → huella de las variables de las funciones, para demostrar después que
// ninguna compartida cambió (tools/release/f8-release.mjs). No son valores.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { TARGETS } from '../../scripts/hosting/cloudflare-targets.mjs';
import { BATCH_F8, BATCH_F8_FORBIDDEN_ENV, BATCH_F8_FUNCTIONS, BATCH_F8_PREVIOUS, BATCH_F8_TABLES, BATCH_F8_VAULT } from './batch-f8.mjs';
import { FINGERPRINT_SQL, REPO, arg, assertLinked, assertOutsideRepo, cliRows, fail, gitBlob, readJson, redact, resolveCommit, sha256, writeJson } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const commit = resolveCommit(arg('--commit', { required: true }));
const expected = readJson(arg('--expected-f76', { required: true })).after_all;
const served = arg('--served', { required: true });
const out = arg('--out');
const secretsOut = arg('--secrets-out');
if (secretsOut) assertOutsideRepo(secretsOut);
assertLinked(ref);
const target = Object.values(TARGETS).find((t) => t.supabaseRef === ref);
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
if (!existsSync(CLI)) fail('no se encontró el CLI de Supabase en node_modules.');
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const PHASE_FP_SQL = `select ${gitBlob(commit, 'scripts/lab/f3-fingerprint.sql').toString('utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const one = (sql) => Object.values(cliRows(sql)[0])[0];
const cli = (args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const a = r.stdout.indexOf('['); const b = r.stdout.lastIndexOf(']');
  if (r.status !== 0 || a < 0) fail(`el CLI no respondió a «${args.slice(0, 2).join(' ')}»: ${redact(`${r.stdout}${r.stderr}`).slice(0, 300)}`);
  return JSON.parse(r.stdout.slice(a, b + 1));
};

const history = cliRows(`select (select count(*) from supabase_migrations.schema_migrations) as total,
  (select max(version) from supabase_migrations.schema_migrations) as last,
  (select count(*) from supabase_migrations.schema_migrations where version in (${BATCH_F8.map((m) => q(m.version)).join(', ')})) as batch_registered,
  (select count(*) from supabase_migrations.schema_migrations where version > ${q(BATCH_F8_PREVIOUS.version)}) as after_previous`)[0];
const phase = String(one(PHASE_FP_SQL));
const catalog = JSON.parse(one(FINGERPRINT_SQL));
const present = cliRows(`select coalesce(string_agg(t, ',' order by t), '') as present from unnest(array[${BATCH_F8_TABLES
  .flatMap((t) => [t, t.replace('private.', 'private.f8_archive_')]).map(q).join(', ')}]) t where to_regclass(t) is not null`)[0].present;
const env = cliRows(`select
  (select coalesce(string_agg(e.extname || ' ' || e.extversion || ' (' || n.nspname || ')', ', ' order by e.extname), '') from pg_extension e join pg_namespace n on n.oid = e.extnamespace
     where e.extname in ('pg_cron', 'http', 'supabase_vault', 'pgcrypto')) as extensions,
  to_regclass('vault.decrypted_secrets') is not null as vault,
  (select coalesce(json_agg(json_build_object('job', jobname, 'schedule', schedule, 'active', active) order by jobname), '[]'::json) from cron.job) as cron_jobs,
  (select coalesce(json_agg(name order by name), '[]'::json) from vault.secrets) as vault_secret_names,
  (select json_build_object('enabled', (select processing_enabled from private.program_draft_settings where id),
     'by_state', (select coalesce(json_object_agg(state, n), '{}'::json) from (select state, count(*) as n from private.program_draft_tasks group by state) s),
     'failed', (select count(*) from private.program_draft_tasks where state = 'FAILED'),
     'drafts', (select count(*) from private.training_plan_drafts), 'approvals', (select count(*) from private.program_draft_approvals))) as f76,
  (select json_object_agg(j.jobname, (select json_build_object('ok', count(*) filter (where d.status = 'succeeded'), 'other', count(*) filter (where d.status <> 'succeeded'))
     from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '1 hour' and d.status not in ('running', 'starting'))) from cron.job j) as cron_last_hour`)[0];
const counts = cliRows(`select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.athletes_profile) as athletes,
  (select count(*) from public.coaches_profile) as coaches,
  (select count(*) from public.athlete_programs) as programs,
  (select count(*) from private.email_preferences) as f6_email_preferences,
  (select count(*) from private.coach_badge_awards) as badge_awards,
  (select count(*) from storage.objects) as storage_objects,
  (select count(*) from auth.users where email like 'f0-%@example.test' or email like 'qa-%@example.com') as qa_accounts`)[0];
const functions = cli(['functions', 'list', '--project-ref', ref, '-o', 'json']).map((f) => ({ slug: f.slug, version: f.version, status: f.status, verify_jwt: f.verify_jwt })).sort((a, b) => a.slug.localeCompare(b.slug));
const secrets = cli(['secrets', 'list', '--project-ref', ref, '-o', 'json']);
const secretNames = secrets.map((s) => s.name).sort();
const origin = secrets.find((s) => s.name === 'GENESIS_APP_ORIGIN');
const originState = !origin ? 'ausente' : origin.value === sha256(target.url) ? 'origen oficial' : 'OTRO VALOR';
const keyTypes = cli(['projects', 'api-keys', '--project-ref', ref, '-o', 'json']).map((k) => `${k.type ?? 'legacy'}:${k.name}`).sort();
const version = await (await fetch(`${target.url}/version.json`, { cache: 'no-store' })).json();

const PHASE7_FUNCTIONS = ['genesis-account-lifecycle', 'genesis-athlete-boundary', 'genesis-meal-evidence-retention', 'genesis-program-drafts', 'genesis-push-delivery'];
const checks = [
  ['historial = previa del lote', `${history.total}/${history.last}`, `${BATCH_F8_PREVIOUS.history}/${BATCH_F8_PREVIOUS.version}`],
  ['ninguna versión del lote ni posterior registrada', `${history.batch_registered}/${history.after_previous}`, '0/0'],
  ['catálogo = estado final de la ventana de la Fase 7 (fase y catálogo)', `${phase === expected.phase}/${JSON.stringify(catalog) === JSON.stringify(expected.catalog)}`, 'true/true'],
  ['ninguna tabla ni archivo de F8', present || '(ninguna)', '(ninguna)'],
  ['pg_cron, http, pgcrypto en extensions y Vault', `${/pg_cron/.test(env.extensions)}/${/\bhttp\b/.test(env.extensions)}/${/pgcrypto [^,]*\(extensions\)/.test(env.extensions)}/${env.vault}`, 'true/true/true/true'],
  ['trabajos de cron: solo push y borradores, activos', env.cron_jobs.map((j) => `${j.job}:${j.active}`).join(','), 'genesis-program-drafts-every-minute:true,genesis-push-delivery-every-minute:true'],
  ['cron sin fallos en la última hora', Object.values(env.cron_last_hour ?? {}).map((x) => x.other).join('/'), '0/0'],
  ['Vault sin secretos del disparo de F8', env.vault_secret_names.filter((n) => BATCH_F8_VAULT.includes(n)).join(',') || '(ninguno)', '(ninguno)'],
  ['funciones de la Fase 7 activas y ninguna de F8', functions.map((f) => `${f.slug}:${f.status}`).join(','), PHASE7_FUNCTIONS.map((s) => `${s}:ACTIVE`).join(',')],
  ['funciones de F8 sin desplegar', functions.filter((f) => f.slug in BATCH_F8_FUNCTIONS).map((f) => f.slug).join(',') || '(ninguna)', '(ninguna)'],
  ['sin variables del proveedor ni del webhook', secretNames.filter((n) => BATCH_F8_FORBIDDEN_ENV.includes(n)).join(',') || '(ninguna)', '(ninguna)'],
  ['GENESIS_APP_ORIGIN ausente o con el origen oficial', String(originState !== 'OTRO VALOR'), 'true'],
  ['procesador de F7.6 activado y sin tareas fallidas', `${env.f76.enabled}/${env.f76.failed}`, 'true/0'],
  ['sin cuentas QA', String(counts.qa_accounts), '0'],
  ['clave secreta (sb_secret_) y publicable disponibles', `${keyTypes.some((k) => k.startsWith('secret:'))}/${keyTypes.some((k) => k.startsWith('publishable:'))}`, 'true/true'],
  ['sitio oficial: commit servido, proyecto y banderas apagadas', `${version.commit}/${version.supabase_ref}/${Object.values(version.flags ?? {}).join(',')}`, `${resolveCommit(served)}/${ref}/false,false`],
];
const pass = checks.every(([, got, want]) => got === want);
const report = {
  ref, commit, at: new Date().toISOString(), pass, checks: checks.map(([what, got, want]) => ({ what, got, want, ok: got === want })),
  history, phase, catalog, extensions: env.extensions, cron_jobs: env.cron_jobs, cron_last_hour: env.cron_last_hour, vault_secret_names: env.vault_secret_names,
  functions, function_secret_names: secretNames, app_origin: originState, key_types: keyTypes, f76: env.f76, counts, served: version,
};
console.log(`Preflight F8 · ${ref} · commit ${commit.slice(0, 7)} · ${report.at}`);
for (const c of report.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.what}: ${c.got}${c.ok ? '' : ` (esperado ${c.want})`}`);
console.log(`  huella de fase ${phase}`);
console.log(`  extensiones: ${env.extensions}`);
console.log(`  cron en la última hora: ${JSON.stringify(env.cron_last_hour)}`);
console.log(`  secretos de Vault (nombres): ${env.vault_secret_names.join(', ') || 'ninguno'}`);
console.log(`  funciones: ${functions.map((f) => `${f.slug} v${f.version} ${f.status}${f.verify_jwt ? '' : ' (sin verify_jwt)'}`).join(' · ')}`);
console.log(`  variables de funciones (nombres): ${secretNames.join(', ') || 'ninguna'} · GENESIS_APP_ORIGIN ${originState}`);
console.log(`  F7.6: ${JSON.stringify(env.f76)}`);
console.log(`  recuentos: ${JSON.stringify(counts)}`);
console.log(`Veredicto: ${pass ? 'APTO para respaldo y ensayo' : 'NO APTO: revisar las comprobaciones marcadas'}`);
if (out) writeJson(out, report);
if (secretsOut) writeJson(secretsOut, { ref, at: report.at, functions, digests: Object.fromEntries(secrets.map((s) => [s.name, s.value]).sort()) });
process.exit(pass ? 0 : 1);

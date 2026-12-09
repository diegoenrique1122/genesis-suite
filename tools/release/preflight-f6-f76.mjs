// Comprobación previa de SOLO LECTURA del lote F6–F7.6 (tools/release/batch-f6-f76.mjs) en el proyecto enlazado, con veredicto.
// No escribe en la base de datos y no pide claves con --reveal.
//   node tools/release/preflight-f6-f76.mjs --ref <ref> --commit <sha> [--expected-f5 <expected-fingerprint-f5.json>] [--out <archivo>]
// Comprueba:
// - historial: total y última versión iguales a la previa del lote (95, 20261205040000) y ninguna versión del lote registrada;
// - catálogo: huella de fase igual al after_all de la ventana de F5 (con --expected-f5), y ninguna tabla del lote presente;
// - extensiones pg_cron, http y Vault (las del push, 20261128051632), trabajos de cron (nombre y estado) y nombres de los
//   secretos de Vault (nunca valores); ningún trabajo de F7.6 ni de retención de F6;
// - funciones Edge desplegadas y tipos de claves del proyecto (sin revelar valores): el disparo de F7.6 necesita una clave
//   secreta sb_secret_;
// - recuentos generales, sin datos personales, y statement_timeout de los roles de la API (nota D13 L.3).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { BATCH_F6_F76, BATCH_F6_F76_PREVIOUS } from './batch-f6-f76.mjs';
import { FINGERPRINT_SQL, REPO, arg, assertLinked, cliRows, fail, gitBlob, readJson, redact, resolveCommit, writeJson } from './release-common.mjs';

const ref = arg('--ref', { required: true });
const commit = resolveCommit(arg('--commit', { required: true }));
const expectedF5 = arg('--expected-f5');
const out = arg('--out');
assertLinked(ref);
const CLI = resolve(REPO, 'node_modules/supabase/dist/supabase.js');
if (!existsSync(CLI)) fail('no se encontró el CLI de Supabase en node_modules.');
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const PHASE_FP_SQL = `select ${gitBlob(commit, 'scripts/lab/f3-fingerprint.sql').toString('utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const BATCH_TABLES = Object.freeze([
  'private.meal_evidence_lifecycle', 'private.meal_evidence_policy', 'private.meal_evidence_purge_runs',
  'private.womens_performance_clinical', 'private.womens_performance_permissions',
  'private.email_preference_events', 'private.email_preferences', 'private.pilot_metric_events', 'private.pilot_nutrition_baselines',
  'private.coach_badge_awards', 'private.coach_badge_templates',
  'private.athlete_reported_time_zones', 'private.program_draft_approvals', 'private.program_draft_settings',
  'private.program_draft_tasks', 'private.training_plan_drafts',
]);
const versions = BATCH_F6_F76.map((m) => m.version);
const one = (sql) => Object.values(cliRows(sql)[0])[0];

const history = cliRows(`select (select count(*) from supabase_migrations.schema_migrations) as total,
  (select max(version) from supabase_migrations.schema_migrations) as last,
  (select count(*) from supabase_migrations.schema_migrations where version in (${versions.map(q).join(', ')})) as batch_registered,
  (select count(*) from supabase_migrations.schema_migrations where version > ${q(BATCH_F6_F76_PREVIOUS.version)}) as after_previous`)[0];
const phase = String(one(`${PHASE_FP_SQL}`));
const catalog = JSON.parse(one(FINGERPRINT_SQL));
const present = cliRows(`select coalesce(string_agg(t, ',' order by t), '') as present from unnest(array[${BATCH_TABLES.map(q).join(', ')}]) t where to_regclass(t) is not null`)[0].present;
const env = cliRows(`select
  (select coalesce(string_agg(extname || ' ' || extversion, ', ' order by extname), '') from pg_extension where extname in ('pg_cron', 'http', 'supabase_vault', 'pg_net')) as extensions,
  to_regclass('vault.decrypted_secrets') is not null as vault,
  (select coalesce(json_agg(json_build_object('job', jobname, 'schedule', schedule, 'active', active) order by jobname), '[]'::json) from cron.job) as cron_jobs,
  (select coalesce(json_agg(name order by name), '[]'::json) from vault.secrets) as vault_secret_names,
  (select coalesce(json_object_agg(r.rolname, coalesce((select split_part(c, '=', 2) from unnest(r.rolconfig) c where c like 'statement_timeout=%'), '(sin valor propio)')), '{}'::json)
     from pg_roles r where r.rolname in ('authenticator', 'authenticated', 'anon', 'service_role')) as statement_timeouts`)[0];
const counts = cliRows(`select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.athletes_profile) as athletes,
  (select count(*) from public.coaches_profile) as coaches,
  (select count(*) from public.athlete_programs) as programs,
  (select count(*) from private.nutrition_survey_answers) as survey_answers,
  (select coalesce(json_object_agg(state, n), '{}'::json) from (select state, count(*) as n from private.nutrition_proposals group by state) s) as proposals_by_state,
  (select count(*) from public.athlete_nutrition_plans) as nutrition_plans,
  (select count(*) from storage.objects) as storage_objects`)[0];
const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const fnList = cli(['functions', 'list', '--project-ref', ref, '-o', 'json']);
const functions = (() => {
  const a = fnList.stdout.indexOf('['); const b = fnList.stdout.lastIndexOf(']');
  if (fnList.status !== 0 || a < 0) fail(`no se pudo listar las funciones: ${redact(`${fnList.stdout}${fnList.stderr}`).slice(0, 300)}`);
  return JSON.parse(fnList.stdout.slice(a, b + 1)).map((f) => ({ slug: f.slug, version: f.version, status: f.status, verify_jwt: f.verify_jwt }));
})();
const keyList = cli(['projects', 'api-keys', '--project-ref', ref, '-o', 'json']);
const keyTypes = (() => {
  try {
    const list = JSON.parse(keyList.stdout.slice(keyList.stdout.indexOf('['), keyList.stdout.lastIndexOf(']') + 1));
    return list.map((k) => `${k.type ?? 'legacy'}:${k.name}`).sort();
  } catch { return fail('el CLI no devolvió la lista de claves (¿sesión del CLI caducada?).'); }
})();

const expected = expectedF5 ? readJson(expectedF5).after_all : null;
const jobs = env.cron_jobs.map((j) => j.job);
const checks = [
  ['historial = previa del lote', `${history.total}/${history.last}`, `${BATCH_F6_F76_PREVIOUS.history}/${BATCH_F6_F76_PREVIOUS.version}`],
  ['ninguna versión del lote ni posterior registrada', `${history.batch_registered}/${history.after_previous}`, '0/0'],
  ['huella de fase = after_all de la ventana de F5', expected ? String(phase === expected.phase && JSON.stringify(catalog) === JSON.stringify(expected.catalog)) : 'sin --expected-f5', expected ? 'true' : 'sin --expected-f5'],
  ['ninguna tabla del lote presente', present || '(ninguna)', '(ninguna)'],
  ['pg_cron, http y Vault disponibles', `${/pg_cron/.test(env.extensions)}/${/\bhttp\b/.test(env.extensions)}/${env.vault}`, 'true/true/true'],
  ['sin trabajos de cron de F7.6 ni de retención', String(jobs.some((j) => /program-drafts|retention|meal-evidence/.test(j))), 'false'],
  ['sin secretos de Vault de F7.6', String(env.vault_secret_names.some((n) => n.startsWith('genesis_program_drafts'))), 'false'],
  ['funciones del lote sin desplegar', functions.filter((f) => ['genesis-program-drafts', 'genesis-meal-evidence-retention'].includes(f.slug)).map((f) => f.slug).join(',') || '(ninguna)', '(ninguna)'],
  ['clave secreta (sb_secret_) y publicable disponibles', `${keyTypes.some((k) => k.startsWith('secret:'))}/${keyTypes.some((k) => k.startsWith('publishable:'))}`, 'true/true'],
];
const pass = checks.every(([, got, want]) => got === want);
const report = {
  ref, commit, at: new Date().toISOString(), pass,
  checks: checks.map(([what, got, want]) => ({ what, got, want, ok: got === want })),
  history, phase, catalog, extensions: env.extensions, cron_jobs: env.cron_jobs, vault_secret_names: env.vault_secret_names,
  statement_timeouts: env.statement_timeouts, functions, key_types: keyTypes, counts,
};
console.log(`Preflight F6–F7.6 · ${ref} · commit ${commit.slice(0, 7)} · ${report.at}`);
for (const c of report.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.what}: ${c.got}${c.ok ? '' : ` (esperado ${c.want})`}`);
console.log(`  huella de fase ${phase}`);
console.log(`  extensiones: ${env.extensions} · cron: ${env.cron_jobs.map((j) => `${j.job} (${j.schedule}${j.active ? '' : ', inactivo'})`).join(', ') || 'ninguno'}`);
console.log(`  secretos de Vault (nombres): ${env.vault_secret_names.join(', ') || 'ninguno'}`);
console.log(`  funciones: ${functions.map((f) => `${f.slug} v${f.version} ${f.status}${f.verify_jwt ? '' : ' (sin verify_jwt)'}`).join(' · ') || 'ninguna'}`);
console.log(`  tipos de clave: ${keyTypes.join(', ')}`);
console.log(`  statement_timeout: ${JSON.stringify(env.statement_timeouts)}`);
console.log(`  recuentos: ${JSON.stringify(counts)}`);
console.log(`Veredicto: ${pass ? 'APTO para respaldo y ensayo' : 'NO APTO: revisar las comprobaciones marcadas'}`);
if (out) writeJson(out, report);
process.exit(pass ? 0 : 1);

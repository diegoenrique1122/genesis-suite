// Utilidades comunes de publicación de F0 + corrección del alta. Sin efectos al importarse.
// Reglas: el proyecto destino se declara SIEMPRE con --ref y debe coincidir con el enlace del CLI de esta copia;
// las migraciones se leen del blob de Git (nunca de la copia de trabajo: con core.autocrlf la copia lleva CRLF) y se
// comprueba su sha256 contra el texto probado. No imprime claves, correos ni UUID.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { linkedQuery } from '../../scripts/lab/linked-query.mjs';

export const REPO = resolve(import.meta.dirname, '..', '..');
export const REFS = Object.freeze({ production: 'kfcprkjhlcimdfcxputm', review: 'tmavvpogmyhecocmhrtz' });

// Textos probados (staging y Docker). El orden es el de aplicación.
export const MIGRATIONS = Object.freeze([
  Object.freeze({
    key: 'f0', version: '20261130160000', name: 'genesis_f0_plan_caps_permissions',
    path: 'supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql',
    revert: 'supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql',
    sha256: '3429656f3c3812f099e53317241e7ede0cfde345031e0d6f7ea6c16135e0ed25',
  }),
  Object.freeze({
    key: 'fix', version: '20261130170000', name: 'genesis_onboarding_optional_photos_restore',
    path: 'supabase/migrations/20261130170000_genesis_onboarding_optional_photos_restore.sql',
    revert: 'supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql',
    sha256: '523ec036f9c8aa24c357fb1ffceaaeea69aec4f00b595b486dd54e3b45afa1fc',
  }),
]);

export function fail(message) {
  console.error(`RELEASE: ${message}`);
  process.exit(1);
}

export function redact(value) {
  return String(value)
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')
    .replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/(password|passwd|pwd)=\S+/gi, '$1=<secreto>');
}

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export function arg(name, { required = false } = {}) {
  const i = process.argv.indexOf(name);
  const value = i >= 0 ? process.argv[i + 1] : undefined;
  if (required && (!value || value.startsWith('--'))) fail(`falta ${name}.`);
  return value;
}
export const flag = (name) => process.argv.includes(name);

// El CLI de ESTA copia debe estar enlazado al proyecto declarado; ninguna variable debe poder redirigirlo.
const REDIRECTING_ENV = ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES'];
export function assertLinked(ref) {
  if (!Object.values(REFS).includes(ref)) fail(`ref no reconocido: ${ref}.`);
  for (const v of REDIRECTING_ENV) if (process.env[v]) fail(`la variable ${v} está definida; podría redirigir el CLI.`);
  const file = resolve(REPO, 'supabase/.temp/project-ref');
  const linked = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  if (linked !== ref) fail(`el CLI de esta copia está enlazado a «${linked || 'ninguno'}», no a ${ref}. Detenido.`);
}

export function resolveCommit(commit) {
  const r = spawnSync('git', ['rev-parse', '--verify', `${commit}^{commit}`], { cwd: REPO, encoding: 'utf8' });
  if (r.status !== 0) fail(`commit no válido: ${commit}.`);
  return r.stdout.trim();
}

export function gitBlob(commit, path) {
  const r = spawnSync('git', ['show', `${commit}:${path}`], { cwd: REPO, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`no existe ${path} en ${commit}.`);
  return r.stdout;
}

// Texto exacto de una migración probada, desde Git, con su hash comprobado y sin CR.
export function migrationText(commit, migration) {
  const blob = gitBlob(commit, migration.path);
  const hash = sha256(blob);
  if (hash !== migration.sha256) fail(`${migration.path} en ${commit} no es el texto probado (sha256 ${hash}).`);
  if (blob.includes(0x0d)) fail(`${migration.path} contiene CR.`);
  return blob.toString('utf8');
}
export const revertText = (commit, migration) => gitBlob(commit, migration.revert).toString('utf8');

// Directorios con datos reales: siempre FUERA del repositorio.
export function assertOutsideRepo(dir) {
  const rel = relative(REPO, resolve(dir));
  if (!rel.startsWith('..') && !isAbsolute(rel)) fail(`${dir} está dentro del repositorio; los respaldos van fuera de Git.`);
}

function sanitizedEnv() {
  const env = { ...process.env, SUPABASE_YES: '' };
  for (const key of Object.keys(env)) if (key.startsWith('GENESIS_')) delete env[key];
  return env;
}

// Consulta al proyecto enlazado (API de gestión). El SQL viaja siempre en archivo.
export function cliQuery(sql) {
  const dir = resolve(REPO, '.lab/release');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `q-${process.pid}-${Date.now()}.sql`);
  writeFileSync(file, sql);
  try {
    // Reintenta solo el 5xx de la API de gestión al preparar el rol del CLI (antes de enviar el SQL; ver linked-query.mjs).
    const r = linkedQuery(file, { cwd: REPO, env: sanitizedEnv() });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally {
    rmSync(file, { force: true });
  }
}
export function cliRows(sql) {
  const r = cliQuery(sql);
  const a = r.stdout.indexOf('{'); const b = r.stdout.lastIndexOf('}');
  if (r.status !== 0 || a < 0) fail(`consulta remota fallida: ${redact(`${r.stdout}${r.stderr}`).slice(0, 500)}`);
  const parsed = JSON.parse(r.stdout.slice(a, b + 1));
  if (!parsed.rows) fail(`consulta remota sin filas: ${redact(r.stdout).slice(0, 500)}`);
  return parsed.rows;
}
export function cliDump(args, outFile) {
  const r = spawnSync(`npx --no-install supabase db dump --linked ${args} -f "${outFile}"`, {
    cwd: REPO, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: sanitizedEnv(),
  });
  if (r.status !== 0 || !existsSync(outFile)) fail(`volcado fallido (${args}): ${redact(r.stderr).slice(-500)}`);
}

export function psqlContainer(container, sqlText, { single = true, tuples = true, user = 'postgres' } = {}) {
  const args = ['exec', '-i', container, 'psql', '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'];
  if (single) args.push('-1');
  if (tuples) args.push('-At');
  const r = spawnSync('docker', args, { input: sqlText, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
export function localJson(container, sql) {
  const r = psqlContainer(container, sql, { single: false });
  if (r.status !== 0) fail(`consulta local fallida: ${redact(r.stderr).slice(0, 600)}`);
  return JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop());
}
export const remoteJson = (sql) => JSON.parse(Object.values(cliRows(sql)[0])[0]);

// Huella del catálogo (misma definición que el laboratorio de F0) + estado del alta. Devuelve UNA columna JSON.
const ONBOARDING = "'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'";
export const FINGERPRINT_SQL = `select json_build_object(
  'functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')),
  'policies', (select count(*) from pg_policies where schemaname in ('public','private')),
  'triggers', (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal),
  'tables', (select count(*) from pg_tables where schemaname in ('public','private')),
  'fn_hash', (select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'),
  'pol_hash', (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private')),
  'acl_hash', (select md5(coalesce((select string_agg(c.oid::regclass::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x), ',' order by c.oid::regclass::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p')), '')
     || coalesce((select string_agg(p.oid::regprocedure::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) x), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')), ''))),
  'storage_pol_hash', (select md5(coalesce(string_agg(policyname || ':' || permissive || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by policyname), '')) from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  'onboarding_hash', case when to_regprocedure(${ONBOARDING}) is null then null else md5(replace(pg_get_functiondef(${ONBOARDING}::regprocedure), chr(13), '')) end,
  'requires_three_photos', case when to_regprocedure(${ONBOARDING}) is null then null else position('THREE_PHOTOS_REQUIRED' in pg_get_functiondef(${ONBOARDING}::regprocedure)) > 0 end
)::text as fingerprint`;

// Instantánea de datos: filas y hash por tabla de public/private (fila completa); en auth/storage solo identidad
// (ids o rutas), porque las columnas internas de Auth/Storage dependen de la versión del servicio.
export const SNAPSHOT_SQL = `select coalesce(json_object_agg(t, json_build_object('n', n, 'h', h) order by t), '{}'::json)::text as snapshot from (
  select c.oid::regclass::text as t,
    (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s', c.oid::regclass), false, true, '')))[1]::text::bigint as n,
    (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) as h from %s x', ',', '', c.oid::regclass), false, true, '')))[1]::text as h
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname in ('public', 'private') and c.relkind = 'r'
  union all select 'auth.users', (select count(*) from auth.users), (select md5(coalesce(string_agg(id::text, ',' order by id), '')) from auth.users)
  union all select 'auth.identities', (select count(*) from auth.identities), (select md5(coalesce(string_agg(user_id::text || ':' || provider, ',' order by user_id, provider), '')) from auth.identities)
  union all select 'storage.buckets', (select count(*) from storage.buckets), (select md5(coalesce(string_agg(id, ',' order by id), '')) from storage.buckets)
  union all select 'storage.objects', (select count(*) from storage.objects), (select md5(coalesce(string_agg(bucket_id || '/' || name, ',' order by bucket_id, name), '')) from storage.objects)
) x`;

export function compareMaps(label, expected, actual) {
  const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
  const diffs = names.filter((n) => JSON.stringify(expected[n]) !== JSON.stringify(actual[n]));
  for (const n of diffs) console.log(`  ≠ ${label} ${n}: esperado ${JSON.stringify(expected[n] ?? null)} · actual ${JSON.stringify(actual[n] ?? null)}`);
  return diffs;
}

export function writeJson(file, value) { writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

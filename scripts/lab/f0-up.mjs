// Levanta el laboratorio local de F0 (genesis-f0) como espejo del esquema del proyecto de revisión.
// Orden: Docker -> config -> start -> identidad -> esquema (volcado de staging, solo estructura) -> disparador
// de alta en auth.users -> bucket privado de evidencias -> huella comparada con staging.
// No usa db reset, no borra volúmenes y nunca escribe en el remoto (el volcado es de solo lectura).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dockerOrExit, redact, supabase } from './lib.mjs';
import { F0_LAB, REPO, assertLocalTarget, assertStagingLink, fail, psqlLocal, queryLocal, rowsStaging } from './f0-lib.mjs';

const dir = resolve(REPO, F0_LAB.workdir);
const dumpFile = resolve(dir, 'schema.staging.sql');
const triggerFile = resolve(dir, 'auth-triggers.staging.sql');

// Huella del catálogo: conteos y hashes de cuerpos de función (sin CR) y de políticas RLS.
export const FINGERPRINT_SQL = `select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')) as functions,
  (select count(*) from pg_policies where schemaname in ('public','private')) as policies,
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal) as triggers,
  (select count(*) from pg_tables where schemaname in ('public','private')) as tables,
  (select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f') as fn_hash,
  (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private')) as pol_hash,
  (select md5(coalesce((select string_agg(c.oid::regclass::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x), ',' order by c.oid::regclass::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p')), '')
     || coalesce((select string_agg(p.oid::regprocedure::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) x), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')), ''))) as acl_hash,
  (select md5(coalesce(string_agg(policyname || ':' || permissive || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by policyname), '')) from pg_policies where schemaname = 'storage' and tablename = 'objects') as storage_pol_hash`;

const storagePolicyFile = resolve(dir, 'storage-policies.staging.sql');
// DDL idempotente de las políticas de storage.objects tal como están en staging.
const STORAGE_POLICY_DDL_SQL = `select format('drop policy if exists %I on storage.objects; create policy %I on storage.objects as %s for %s to %s%s%s;',
    policyname, policyname, permissive, cmd, array_to_string(roles, ', '),
    case when qual is not null then ' using (' || qual || ')' else '' end,
    case when with_check is not null then ' with check (' || with_check || ')' else '' end) as ddl
  from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname`;

function dumpStagingSchema() {
  assertStagingLink();
  console.log('F0: volcando el esquema public/private del proyecto de revisión (solo lectura, sin datos)...');
  const r = spawnSync('npx --no-install supabase db dump --linked -s public,private -f .lab/f0/schema.staging.sql', {
    cwd: REPO, encoding: 'utf8', shell: true, env: { ...process.env, SUPABASE_YES: '' },
  });
  if (r.status !== 0 || !existsSync(dumpFile)) fail(`el volcado falló: ${redact(r.stderr).slice(-400)}`);
  const rows = rowsStaging("select pg_get_triggerdef(t.oid) || ';' as def from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal and t.tgname like 'on_genesis_%' order by t.tgname");
  if (rows.length === 0) fail('staging no devolvió el disparador de alta de auth.users.');
  writeFileSync(triggerFile, rows.map((row) => row.def).join('\n') + '\n');
}

try {
  dockerOrExit();
  mkdirSync(resolve(dir, 'supabase'), { recursive: true });
  copyFileSync(resolve(REPO, 'tools/local-lab/f0/config.toml'), resolve(dir, 'supabase/config.toml'));

  const running = spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).stdout.split('\n').includes(F0_LAB.container);
  if (running) console.log('F0: el stack genesis-f0 ya está en marcha; se reutiliza.');
  else supabase(['start'], { workdir: F0_LAB.workdir });

  assertLocalTarget();
  console.log(`F0: destino local verificado (${F0_LAB.id}, puerto ${F0_LAB.db}).`);

  const present = queryLocal("select to_regclass('public.users_master') is not null;")[0]?.[0] === 't';
  if (present) {
    console.log('F0: el esquema ya está cargado; no se recarga.');
  } else {
    const tables = Number(queryLocal("select count(*) from pg_tables where schemaname in ('public','private');")[0]?.[0]);
    if (tables !== 0) fail(`esquema ausente pero hay ${tables} tablas en public/private: estado ambiguo, no se toca.`);
    if (!existsSync(dumpFile) || !existsSync(triggerFile)) dumpStagingSchema();
    const raw = readFileSync(dumpFile, 'utf8');
    if (!raw.includes('CREATE TABLE IF NOT EXISTS "public"."users_master"')) fail('el volcado no contiene el esquema esperado.');
    // El stack nuevo ya trae el esquema public. pg_attver es una opción de columna interna del Postgres alojado (17.12)
    // que la imagen local no reconoce.
    const filtered = raw.split('\n')
      .filter((line) => !/^(CREATE SCHEMA IF NOT EXISTS "public";|ALTER SCHEMA "public" OWNER|COMMENT ON SCHEMA "public")/.test(line))
      .filter((line) => !/^ALTER TABLE ONLY .* ALTER COLUMN .* SET \(pg_attver=\d+\);$/.test(line))
      .join('\n');
    // Los privilegios por defecto de Supabase concederían ALL a anon/authenticated sobre cada objeto creado por el
    // volcado, y pg_dump no emite REVOKE para ellos. Se retiran antes de cargar; las líneas ALTER DEFAULT PRIVILEGES
    // del propio volcado (al final) restauran después los de staging. Así los permisos quedan idénticos a staging.
    const neutralize = ['TABLES', 'SEQUENCES', 'FUNCTIONS']
      .map((kind) => `alter default privileges for role postgres in schema public revoke all on ${kind} from anon, authenticated, service_role;`)
      .join('\n');
    const load = psqlLocal(`${neutralize}\n${filtered}`, { single: true, tuples: false });
    if (load.status !== 0) fail(`la carga del esquema falló: ${redact(load.stderr).slice(0, 800)}`);
    const trig = psqlLocal(readFileSync(triggerFile, 'utf8'), { single: true, tuples: false });
    if (trig.status !== 0) fail(`el disparador de alta no se pudo crear: ${redact(trig.stderr).slice(0, 400)}`);
    console.log('F0: esquema de revisión cargado (estructura, 0 filas) y disparador de alta creado.');
  }

  queryLocal("insert into storage.buckets (id, name, public) values ('athlete_evidence', 'athlete_evidence', false) on conflict (id) do nothing;");

  // Políticas de storage.objects: el volcado solo cubre public/private. Se copian las de staging (idempotente)
  // para que las pruebas de fotos privadas (alta, comidas de Disciplina) se evalúen con las mismas reglas.
  if (!existsSync(storagePolicyFile)) {
    const policies = rowsStaging(STORAGE_POLICY_DDL_SQL);
    if (policies.length === 0) fail('staging no devolvió políticas de storage.objects.');
    writeFileSync(storagePolicyFile, policies.map((row) => row.ddl).join('\n') + '\n');
  }
  const storageLoad = psqlLocal(readFileSync(storagePolicyFile, 'utf8'), { single: true, tuples: false });
  if (storageLoad.status !== 0) fail(`las políticas de storage.objects no se pudieron crear: ${redact(storageLoad.stderr).slice(0, 400)}`);

  const [local] = queryLocal(FINGERPRINT_SQL);
  console.log(`F0: huella local   -> funciones ${local[0]}, políticas ${local[1]}, disparadores ${local[2]}, tablas ${local[3]}, hash funciones ${local[4]}, hash políticas ${local[5]}, hash permisos ${local[6]}, hash storage ${local[7]}`);
  try {
    const [remote] = rowsStaging(FINGERPRINT_SQL);
    console.log(`F0: huella staging -> funciones ${remote.functions}, políticas ${remote.policies}, disparadores ${remote.triggers}, tablas ${remote.tables}, hash funciones ${remote.fn_hash}, hash políticas ${remote.pol_hash}, hash permisos ${remote.acl_hash}, hash storage ${remote.storage_pol_hash}`);
    const same = String(remote.fn_hash) === local[4] && String(remote.pol_hash) === local[5] && String(remote.acl_hash) === local[6] && String(remote.storage_pol_hash) === local[7];
    console.log(same
      ? 'F0: el laboratorio local es un espejo exacto del catálogo de staging.'
      : 'F0: el catálogo local difiere de staging (esperado solo si una de las dos bases tiene migraciones posteriores al volcado, p. ej. la de F0).');
  } catch (error) {
    console.log(`F0: no se pudo leer la huella de staging (${error.message}); el laboratorio local sigue utilizable.`);
  }
  console.log(`F0: laboratorio listo. API local http://127.0.0.1:${F0_LAB.api}. Pruebas: npm run test:sql:local`);
} catch (error) {
  fail(error.message);
}

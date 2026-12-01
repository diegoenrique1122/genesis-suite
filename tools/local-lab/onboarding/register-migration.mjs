// Registro explícito y verificable de 20261130170000_genesis_onboarding_optional_photos_restore en el historial del
// proyecto de revisión, cuando la migración se ejecutó a mano en el editor SQL (que no escribe en
// supabase_migrations.schema_migrations). Solo inserta UNA fila y solo si, en la misma transacción:
//   1. el texto registrado es exactamente el archivo probado (sha256);
//   2. esa versión/nombre no está ya registrada;
//   3. el catálogo instalado es idéntico al estado probado en Docker con F0 + esta corrección
//      (hash de funciones y de la función de alta, políticas, disparadores, tablas) y ya no exige 3 fotos.
// No toca ninguna otra fila. Por defecto es un ENSAYO (se revierte); --execute confirma.
//   node tools/local-lab/onboarding/register-migration.mjs [--execute]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const STAGING_REF = 'tmavvpogmyhecocmhrtz';
const FILE = 'supabase/migrations/20261130170000_genesis_onboarding_optional_photos_restore.sql';
const VERSION = '20261130170000';
const NAME = 'genesis_onboarding_optional_photos_restore';
const EXPECTED_SHA256 = '523ec036f9c8aa24c357fb1ffceaaeea69aec4f00b595b486dd54e3b45afa1fc';
// Estado probado en Docker genesis-f0 con F0 + esta corrección (idéntico a staging antes de aplicarla, salvo la función de alta).
const TESTED = { fn: 'cabaa466dbb88a07632124f7cf300056', onboarding: '073409264aa80a3ee6c8cdc15e2ed2ac', pol: 'e0995e2c01eea2db2a1e02e48b615382', triggers: 35, tables: 43 };
const TAG = '$fix_migration_text$';
const die = (m) => { console.error(`ALTA: ${m}`); process.exit(1); };

const refFile = resolve(REPO, 'supabase/.temp/project-ref');
if (!existsSync(refFile) || readFileSync(refFile, 'utf8').trim() !== STAGING_REF) die(`el CLI no está enlazado a ${STAGING_REF}. Detenido.`);
for (const v of ['SUPABASE_PROJECT_ID', 'SUPABASE_DB_URL', 'DATABASE_URL']) if (process.env[v]) die(`la variable ${v} está definida.`);

const execute = process.argv.includes('--execute');
const text = readFileSync(resolve(REPO, FILE), 'utf8');
const sha = createHash('sha256').update(text, 'utf8').digest('hex');
if (sha !== EXPECTED_SHA256) die(`el archivo no es la versión probada (sha256 ${sha}).`);
if (text.includes(TAG)) die('el texto contiene el delimitador reservado.');
const fn = 'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)';

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fn text; v_onboarding text; v_pol text; v_triggers integer; v_tables integer;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${EXPECTED_SHA256}' then
    raise exception 'FIX_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${VERSION}' or name = '${NAME}') then
    raise exception 'FIX_REGISTER_ALREADY_PRESENT';
  end if;
  if position('THREE_PHOTOS_REQUIRED' in pg_get_functiondef('${fn}'::regprocedure)) > 0 then
    raise exception 'FIX_REGISTER_NOT_INSTALLED';
  end if;
  select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text))
    into v_fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f';
  v_onboarding := md5(replace(pg_get_functiondef('${fn}'::regprocedure), chr(13), ''));
  select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname))
    into v_pol from pg_policies where schemaname in ('public','private');
  select count(*) into v_triggers from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public','private') and not t.tgisinternal;
  select count(*) into v_tables from pg_tables where schemaname in ('public','private');
  if v_fn <> '${TESTED.fn}' or v_onboarding <> '${TESTED.onboarding}' or v_pol <> '${TESTED.pol}'
     or v_triggers <> ${TESTED.triggers} or v_tables <> ${TESTED.tables} then
    raise exception 'FIX_REGISTER_CATALOG_NOT_TESTED_STATE fn=% alta=% pol=% triggers=% tables=%', v_fn, v_onboarding, v_pol, v_triggers, v_tables;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${VERSION}', '${NAME}', array[v_text], 'manual-sql-editor; registrado tras verificar catalogo = estado probado');
  ${execute ? '' : "raise exception 'FIX_REGISTER_DRY_RUN_OK: todas las condiciones se cumplen; ensayo revertido';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${VERSION}';`;

mkdirSync(resolve(REPO, '.lab'), { recursive: true });
const file = resolve(REPO, '.lab', `register-${process.pid}.sql`);
writeFileSync(file, sql);
try {
  const r = spawnSync(`npx --no-install supabase db query --linked -f "${file}"`, { cwd: REPO, encoding: 'utf8', shell: true, env: { ...process.env, SUPABASE_YES: '' } });
  const out = `${r.stdout}\n${r.stderr}`;
  const reason = out.match(/FIX_REGISTER_[A-Z_]+[^"\\]*/)?.[0];
  if (!execute) {
    if (reason?.startsWith('FIX_REGISTER_DRY_RUN_OK')) { console.log(`ALTA · registro (ensayo): ${reason}`); process.exit(0); }
    die(`ensayo de registro no superado: ${reason ?? out.split('\n').filter((l) => /error/i.test(l)).join(' ').slice(0, 400)}`);
  }
  if (r.status !== 0 || reason) die(`registro no realizado: ${reason ?? out.slice(0, 400)}`);
  const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
  if (!row || row.sha256_texto !== EXPECTED_SHA256 || row.sentencias !== 1) die(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
  console.log(`ALTA · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto} · historial con ${row.total} versiones.`);
} finally {
  rmSync(file, { force: true });
}

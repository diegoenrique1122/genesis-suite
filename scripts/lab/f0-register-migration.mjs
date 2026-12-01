// Registro explícito y verificable de la migración de F0 en el historial del proyecto de revisión, para el caso en que
// se ejecutó a mano en el editor SQL (que no escribe en supabase_migrations.schema_migrations).
//
// Solo inserta UNA fila (versión 20261130160000) y solo si TODO se cumple en la misma transacción:
//   1. el texto registrado es exactamente el archivo probado (sha256 3429656f…);
//   2. esa versión/nombre no está ya registrada;
//   3. el catálogo instalado es idéntico al estado probado en Docker (hash de funciones y políticas, disparadores, tablas).
// No toca ninguna otra fila del historial. Por defecto es un ENSAYO (todo se revierte); --execute confirma.
//   node scripts/lab/f0-register-migration.mjs            -> ensayo, no escribe
//   node scripts/lab/f0-register-migration.mjs --execute  -> registra y muestra la fila resultante
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, fail, queryStaging } from './f0-lib.mjs';

const FILE = 'supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql';
const VERSION = '20261130160000';
const NAME = 'genesis_f0_plan_caps_permissions';
const EXPECTED_SHA256 = '3429656f3c3812f099e53317241e7ede0cfde345031e0d6f7ea6c16135e0ed25';
// Estado probado (Docker genesis-f0 con F0, idéntico a staging antes de F0): funciones | políticas | disparadores | tablas.
const TESTED = { fn: 'e4b74b2cca601ed8b9e202ceb6a4cad4', pol: 'e0995e2c01eea2db2a1e02e48b615382', triggers: 35, tables: 43 };
const TAG = '$f0_migration_text$';

const execute = process.argv.includes('--execute');
const text = readFileSync(resolve(REPO, FILE), 'utf8');
const sha = createHash('sha256').update(text, 'utf8').digest('hex');
if (sha !== EXPECTED_SHA256) fail(`el archivo no es la versión probada (sha256 ${sha}).`);
if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fn text;
  v_pol text;
  v_triggers integer;
  v_tables integer;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${EXPECTED_SHA256}' then
    raise exception 'F0_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${VERSION}' or name = '${NAME}') then
    raise exception 'F0_REGISTER_ALREADY_PRESENT';
  end if;
  select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text))
    into v_fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f';
  select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname))
    into v_pol from pg_policies where schemaname in ('public','private');
  select count(*) into v_triggers from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public','private') and not t.tgisinternal;
  select count(*) into v_tables from pg_tables where schemaname in ('public','private');
  if v_fn <> '${TESTED.fn}' or v_pol <> '${TESTED.pol}' or v_triggers <> ${TESTED.triggers} or v_tables <> ${TESTED.tables} then
    raise exception 'F0_REGISTER_CATALOG_NOT_TESTED_STATE fn=% pol=% triggers=% tables=%', v_fn, v_pol, v_triggers, v_tables;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${VERSION}', '${NAME}', array[v_text], 'manual-sql-editor; registrado tras verificar catalogo = estado probado');
  ${execute ? '' : "raise exception 'F0_REGISTER_DRY_RUN_OK: todas las condiciones se cumplen; ensayo revertido';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${VERSION}';`;

const dir = resolve(REPO, F0_LAB.workdir);
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `register-${process.pid}.sql`);
writeFileSync(file, sql);
try {
  const r = queryStaging({ file });
  const out = `${r.stdout}\n${r.stderr}`;
  const reason = out.match(/F0_REGISTER_[A-Z_]+[^"\\]*/)?.[0];
  if (!execute) {
    if (reason?.startsWith('F0_REGISTER_DRY_RUN_OK')) { console.log(`F0 · registro (ensayo): ${reason}`); process.exit(0); }
    fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
  }
  if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
  const json = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
  const row = json.rows?.[0];
  if (!row || row.sha256_texto !== EXPECTED_SHA256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
  console.log(`F0 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto} · historial con ${row.total} versiones.`);
} finally {
  rmSync(file, { force: true });
}

// Registro explícito y verificable de UNA migración (F0 o la corrección del alta) tras aplicarla a mano en el editor SQL.
// Sustituye a los registros ligados a revisión (scripts/lab/f0-register-migration.mjs y
// tools/local-lab/onboarding/register-migration.mjs): aquí la huella esperada NO está fijada en el código, sale del ensayo
// sobre un respaldo del MISMO proyecto (tools/release/restore-rehearse.mjs → expected-fingerprint.json).
//   node tools/release/register.mjs --ref <ref> --expected <dir>/expected-fingerprint.json --migration f0|fix --commit <sha> [--execute]
//   node tools/release/register.mjs ... --target local     (prueba contra el laboratorio genesis-restore; nunca remoto)
// Guardas, en la misma transacción que el INSERT: texto = blob de Git con el sha256 probado; versión y nombre ausentes;
// para la corrección, F0 ya registrada; catálogo instalado = huella del ensayo para ese paso. Solo inserta UNA fila.
// Por defecto es un ensayo que se revierte.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FINGERPRINT_SQL, MIGRATIONS, arg, assertLinked, cliQuery, fail, flag, migrationText, psqlContainer, redact, resolveCommit,
} from './release-common.mjs';

const ref = arg('--ref', { required: true });
const expectedFile = resolve(arg('--expected', { required: true }));
const key = arg('--migration', { required: true });
const commit = resolveCommit(arg('--commit', { required: true }));
const execute = flag('--execute');
const local = arg('--target') === 'local';

const migration = MIGRATIONS.find((m) => m.key === key);
if (!migration) fail('--migration debe ser f0 o fix.');
const expected = JSON.parse(readFileSync(expectedFile, 'utf8'));
if (expected.ref !== ref) fail(`la huella esperada es de ${expected.ref}, no de ${ref}: no se reutilizan huellas de otro proyecto.`);
if (expected.pass !== true) fail('el ensayo de esa huella no se superó.');
if (expected.release_commit !== commit) fail(`la huella se ensayó con ${expected.release_commit.slice(0, 7)}, no con ${commit.slice(0, 7)}.`);
if (!local && expected.revert_first) fail('esa huella viene de una validación con --revert-first; para registrar hace falta un ensayo sobre un respaldo previo a la aplicación.');
if (!local) assertLinked(ref);

const stage = key === 'f0' ? expected.after_f0 : expected.after_fix;
const text = migrationText(commit, migration);
const TAG = '$release_migration_text$';
if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
const previous = MIGRATIONS[MIGRATIONS.indexOf(migration) - 1];
const createdBy = `release:${key}; ${ref}; catalogo verificado = ensayo sobre respaldo ${expected.backup_manifest_sha256.slice(0, 12)}; commit ${commit.slice(0, 7)}`;

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp jsonb;
  v_cols text[];
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${migration.sha256}' then
    raise exception 'RELEASE_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${migration.version}' or name = '${migration.name}') then
    raise exception 'RELEASE_REGISTER_ALREADY_PRESENT';
  end if;
  ${previous ? `if not exists (select 1 from supabase_migrations.schema_migrations where version = '${previous.version}') then
    raise exception 'RELEASE_REGISTER_PREVIOUS_NOT_REGISTERED ${previous.version}';
  end if;` : ''}
  select f.fingerprint::jsonb into v_fp from (${FINGERPRINT_SQL}) f;
  if v_fp <> '${JSON.stringify(stage)}'::jsonb then
    raise exception 'RELEASE_REGISTER_CATALOG_NOT_REHEARSED_STATE %', v_fp::text;
  end if;
  select array_agg(column_name::text) into v_cols from information_schema.columns
    where table_schema = 'supabase_migrations' and table_name = 'schema_migrations';
  if 'created_by' = any(v_cols) then
    insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
    values ('${migration.version}', '${migration.name}', array[v_text], '${createdBy}');
  else
    insert into supabase_migrations.schema_migrations (version, name, statements)
    values ('${migration.version}', '${migration.name}', array[v_text]);
  end if;
  ${execute ? '' : "raise exception 'RELEASE_REGISTER_DRY_RUN_OK';"}
end
$register$;
select json_build_object('version', version, 'name', name, 'statements', array_length(statements, 1),
  'sha256', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex'),
  'total', (select count(*) from supabase_migrations.schema_migrations))::text as registered
from supabase_migrations.schema_migrations where version = '${migration.version}';`;

let raw; let registered = null;
if (local) {
  const r = psqlContainer('supabase_db_genesis-restore', sql, { single: true, tuples: true });
  raw = `${r.stdout}\n${r.stderr}`;
  if (r.status === 0) registered = r.stdout.trim().split('\n').filter(Boolean).pop() ?? null;
} else {
  const r = cliQuery(sql);
  raw = `${r.stdout}\n${r.stderr}`;
  const a = r.stdout.indexOf('{'); const b = r.stdout.lastIndexOf('}');
  if (r.status === 0 && a >= 0) registered = JSON.parse(r.stdout.slice(a, b + 1)).rows?.[0]?.registered ?? null;
}
const reason = raw.match(/RELEASE_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
const where = local ? 'laboratorio genesis-restore' : ref;
if (!execute) {
  if (reason === 'RELEASE_REGISTER_DRY_RUN_OK') { console.log(`REGISTRO (ensayo) ${key} en ${where}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado en ${where}: ${reason ?? redact(raw).slice(0, 400)}`);
}
if (reason) fail(`registro no realizado en ${where}: ${reason}`);
const row = registered ? JSON.parse(registered) : {};
if (row.sha256 !== migration.sha256 || row.statements !== 1) fail(`la fila registrada no es la esperada: ${redact(JSON.stringify(row))}`);
console.log(`REGISTRO ${key} en ${where}: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256.slice(0, 12)}… · historial con ${row.total} versiones.`);

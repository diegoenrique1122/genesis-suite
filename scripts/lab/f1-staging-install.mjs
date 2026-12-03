// F1 · Instalación persistente y registro verificable en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f1-staging-install.mjs status
//   node scripts/lab/f1-staging-install.mjs apply goals|indexes            -> ensayo en staging (se revierte siempre)
//   node scripts/lab/f1-staging-install.mjs apply goals|indexes --execute  -> aplica y exige la huella probada en Docker
//   node scripts/lab/f1-staging-install.mjs register goals|indexes [--execute]
// Mismo procedimiento validado en F0 (scripts/lab/f0-register-migration.mjs), ampliado:
// - el texto es el blob de Git del commit actual (sha256 comprobado), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de staging debe ser EXACTAMENTE el estado previo probado en Docker (huella completa:
//   funciones, políticas, permisos, Storage, índices y recuentos); después, exactamente el estado posterior probado;
// - el registro inserta UNA fila (su versión) solo si el texto, la ausencia previa, el orden y el catálogo cuadran,
//   todo en la misma transacción. Por defecto todo es un ensayo que se revierte.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select concat_ws('|',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')),
  (select count(*) from pg_policies where schemaname in ('public','private')),
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal),
  (select count(*) from pg_tables where schemaname in ('public','private')),
  (select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'),
  (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private')),
  (select md5(coalesce((select string_agg(c.oid::regclass::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x), ',' order by c.oid::regclass::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p')), '')
     || coalesce((select string_agg(p.oid::regprocedure::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) x), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')), ''))),
  (select md5(coalesce(string_agg(policyname || ':' || permissive || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by policyname), '')) from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  (select md5(coalesce(string_agg(schemaname || '.' || indexname || ':' || indexdef, ',' order by schemaname, indexname), '')) from pg_indexes where schemaname in ('public','private'))
)`;

// Huellas medidas en Docker genesis-f1 (espejo exacto de staging) con scripts/lab/f1-migration-cycle.mjs all.
const STATES = {
  base: '132|82|35|43|cabaa466dbb88a07632124f7cf300056|e0995e2c01eea2db2a1e02e48b615382|7fb6269fb8c7f267dbe41eff06b8acab|e3acb4653e41da9ada6212f090a8eb88|5ad5aa07a56ce7b0b87bf8a8da30ab50',
  goals: '134|82|35|43|4c777849cc4664936e5cf37174b2a3ce|e0995e2c01eea2db2a1e02e48b615382|937be74929f9d3d9d631bc2540c6d2c3|e3acb4653e41da9ada6212f090a8eb88|5ad5aa07a56ce7b0b87bf8a8da30ab50',
  indexes: '134|82|35|43|4c777849cc4664936e5cf37174b2a3ce|e0995e2c01eea2db2a1e02e48b615382|937be74929f9d3d9d631bc2540c6d2c3|e3acb4653e41da9ada6212f090a8eb88|2b10b3291701895e7db1d3130479d29d',
};
const MIGRATIONS = {
  goals: { version: '20261201222303', name: 'genesis_f1_goal_contract', before: 'base', after: 'goals', previous: '20261130170000' },
  indexes: { version: '20261201225919', name: 'genesis_f1_notification_activity_index', before: 'goals', after: 'indexes', previous: '20261201222303' },
};
const TAG = '$f1_migration_text$';

const [action, key] = process.argv.slice(2);
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;

function migrationText(m) {
  const path = `supabase/migrations/${m.version}_${m.name}.sql`;
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}

function runFile(sqlText, label) {
  const dir = resolve(REPO, '.lab/f1');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const state = Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
  const versions = rowsStaging("select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('20261201222303','20261201225919')")[0].v;
  console.log(`F1 staging · estado del catálogo: ${state}\n  huella ${fp}\n  versiones F1 registradas: ${versions ?? 'ninguna'}`);
  process.exit(0);
}
const m = MIGRATIONS[key];
if (!m || !['apply', 'register'].includes(action)) fail('uso: f1-staging-install.mjs status | apply goals|indexes [--execute] | register goals|indexes [--execute]');
const { path, text, sha256 } = migrationText(m);

if (action === 'apply') {
  const before = fingerprint();
  if (before === STATES[m.after]) fail(`${m.name} ya está aplicada en staging (catálogo = estado ${m.after}); no se reaplica.`);
  if (before !== STATES[m.before]) fail(`el catálogo de staging no es el estado previo probado (${m.before}):\n  esperado ${STATES[m.before]}\n  actual   ${before}`);
  const body = text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
  if (!execute) {
    // Ensayo: la migración completa en una transacción que termina con una excepción intencional (nada persiste).
    const r = runFile(`begin;\n${body}\ndo $dry$ begin raise exception 'F1_APPLY_DRY_RUN_OK'; end $dry$;\n`, `apply-dry-${key}`);
    const out = `${r.stdout}\n${r.stderr}`;
    if (!/F1_APPLY_DRY_RUN_OK/.test(out)) fail(`ensayo de ${path} no superado: ${redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F1_/.test(l)).join(' ').slice(0, 600)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    console.log(`F1 · ensayo de aplicación de ${m.version} en staging: correcto y revertido (sha256 ${sha256.slice(0, 12)}…).`);
    process.exit(0);
  }
  const r = runFile(text, `apply-${key}`);
  if (r.status !== 0) fail(`aplicación de ${path} fallida (la transacción no aplicó nada): ${redact(`${r.stdout}\n${r.stderr}`).split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);
  const after = fingerprint();
  if (after !== STATES[m.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${m.after}):\n  esperado ${STATES[m.after]}\n  actual   ${after}`);
  console.log(`F1 · ${m.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${m.after}).\n  huella ${after}`);
  process.exit(0);
}

// register
const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F1_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${m.version}' or name = '${m.name}') then
    raise exception 'F1_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${m.previous}') then
    raise exception 'F1_REGISTER_PREVIOUS_NOT_REGISTERED ${m.previous}';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[m.after]}' then
    raise exception 'F1_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${m.version}', '${m.name}', array[v_text], 'f1-staging-install; catalogo verificado = estado probado en Docker genesis-f1; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F1_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${m.version}';`;
const r = runFile(sql, `register-${key}`);
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F1_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F1_REGISTER_DRY_RUN_OK') { console.log(`F1 · registro (ensayo) de ${m.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F1 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

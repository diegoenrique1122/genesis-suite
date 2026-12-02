// F2 · Instalación persistente y registro verificable en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f2-staging-install.mjs status
//   node scripts/lab/f2-staging-install.mjs apply proposals|schedule|queue|adjust            -> ensayo en staging (se revierte siempre)
//   node scripts/lab/f2-staging-install.mjs apply proposals|schedule|queue|adjust --execute  -> aplica y exige la huella probada en Docker
//   node scripts/lab/f2-staging-install.mjs register proposals|schedule|queue|adjust [--execute]
// Mismo procedimiento que F1 (scripts/lab/f1-staging-install.mjs), con la huella ampliada a las COLUMNAS de las tablas
// (la vigencia futura añade una), igual que scripts/lab/f2-migration-cycle.mjs:
// - el texto es el blob de Git del commit actual (sha256 comprobado), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de staging debe ser EXACTAMENTE el estado previo probado en Docker; después, exactamente el
//   estado posterior probado;
// - el registro inserta UNA fila (su versión) solo si el texto, la ausencia previa, el orden y el catálogo cuadran, todo en la
//   misma transacción. Por defecto todo es un ensayo que se revierte.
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
  (select md5(coalesce(string_agg(schemaname || '.' || indexname || ':' || indexdef, ',' order by schemaname, indexname), '')) from pg_indexes where schemaname in ('public','private')),
  (select md5(coalesce(string_agg(c.oid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by c.oid::regclass::text, a.attnum), '')) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped)
)`;

// Huellas medidas en Docker genesis-f2 (espejo exacto de staging tras F1) con scripts/lab/f2-migration-cycle.mjs all.
const STATES = {
  base: '134|82|35|43|4c777849cc4664936e5cf37174b2a3ce|e0995e2c01eea2db2a1e02e48b615382|937be74929f9d3d9d631bc2540c6d2c3|e3acb4653e41da9ada6212f090a8eb88|2b10b3291701895e7db1d3130479d29d|28874babb115d9355755f394023110ce',
  proposals: '148|82|37|45|886407b1872701789d318fcf3b2a885e|e0995e2c01eea2db2a1e02e48b615382|4ad8dd49af69a9a71dcf0a7c4a766004|e3acb4653e41da9ada6212f090a8eb88|e818ed69b031727e26216ff47a7ef6bc|757c6e8ef6aa91938e9f249d15317e01',
  schedule: '157|82|38|45|97ac0d18f5f47618ab9f63bb4878a19f|e0995e2c01eea2db2a1e02e48b615382|4773f947d43c76b29aca55aff9aa5243|e3acb4653e41da9ada6212f090a8eb88|e6bd3c517fb237c38bdba54c6c360dfb|9ba5a26ec65ecb4d3a19b12a41037fea',
  queue: '162|82|38|46|d78d650f5fa9fe1d7f4c7b5b3cb37768|e0995e2c01eea2db2a1e02e48b615382|06a0ac5f1a9acb3eeedce695ba66e894|e3acb4653e41da9ada6212f090a8eb88|53da665f136cade1676ff2aa4e38519f|ca65ef6bbc4097eb641b797ba19c9aca',
  adjust: '166|82|39|46|85877dd9ef75ed0302cbcbab70c34f5f|e0995e2c01eea2db2a1e02e48b615382|2854a1e3d0474a7283a527d2165f615b|e3acb4653e41da9ada6212f090a8eb88|53da665f136cade1676ff2aa4e38519f|75de4aa52493a3a2719e97e253bc6b6f',
};
const MIGRATIONS = {
  proposals: { version: '20261202005535', name: 'genesis_f2_nutrition_proposals', before: 'base', after: 'proposals', previous: '20261201225919' },
  schedule: { version: '20261202011916', name: 'genesis_f2_nutrition_schedule', before: 'proposals', after: 'schedule', previous: '20261202005535' },
  queue: { version: '20261202014755', name: 'genesis_f2_nutrition_schedule_queue', before: 'schedule', after: 'queue', previous: '20261202011916' },
  adjust: { version: '20261202032725', name: 'genesis_f2_nutrition_review_adjustments', before: 'queue', after: 'adjust', previous: '20261202014755' },
};
const TAG = '$f2_migration_text$';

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
  const dir = resolve(REPO, '.lab/f2');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const state = Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
  const versions = rowsStaging("select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('20261202005535','20261202011916','20261202014755','20261202032725')")[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F2 staging · estado del catálogo: ${state}\n  huella ${fp}\n  versiones F2 registradas: ${versions ?? 'ninguna'} · historial: ${total}`);
  process.exit(0);
}
const m = MIGRATIONS[key];
if (!m || !['apply', 'register'].includes(action)) fail('uso: f2-staging-install.mjs status | apply proposals|schedule|queue|adjust [--execute] | register proposals|schedule|queue|adjust [--execute]');
const { path, text, sha256 } = migrationText(m);

if (action === 'apply') {
  const before = fingerprint();
  if (before === STATES[m.after]) fail(`${m.name} ya está aplicada en staging (catálogo = estado ${m.after}); no se reaplica.`);
  if (before !== STATES[m.before]) fail(`el catálogo de staging no es el estado previo probado (${m.before}):\n  esperado ${STATES[m.before]}\n  actual   ${before}`);
  const body = text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
  if (!execute) {
    // Ensayo: la migración completa en una transacción que termina con una excepción intencional (nada persiste).
    const r = runFile(`begin;\n${body}\ndo $dry$ begin raise exception 'F2_APPLY_DRY_RUN_OK'; end $dry$;\n`, `apply-dry-${key}`);
    const out = `${r.stdout}\n${r.stderr}`;
    if (!/F2_APPLY_DRY_RUN_OK/.test(out)) fail(`ensayo de ${path} no superado: ${redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F2_/.test(l)).join(' ').slice(0, 600)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    console.log(`F2 · ensayo de aplicación de ${m.version} en staging: correcto y revertido (sha256 ${sha256.slice(0, 12)}…).`);
    process.exit(0);
  }
  const r = runFile(text, `apply-${key}`);
  if (r.status !== 0) fail(`aplicación de ${path} fallida (la transacción no aplicó nada): ${redact(`${r.stdout}\n${r.stderr}`).split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);
  const after = fingerprint();
  if (after !== STATES[m.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${m.after}):\n  esperado ${STATES[m.after]}\n  actual   ${after}`);
  console.log(`F2 · ${m.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${m.after}).\n  huella ${after}`);
  process.exit(0);
}

// register
const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F2_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${m.version}' or name = '${m.name}') then
    raise exception 'F2_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${m.previous}') then
    raise exception 'F2_REGISTER_PREVIOUS_NOT_REGISTERED ${m.previous}';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[m.after]}' then
    raise exception 'F2_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${m.version}', '${m.name}', array[v_text], 'f2-staging-install; catalogo verificado = estado probado en Docker genesis-f2; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F2_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${m.version}';`;
const r = runFile(sql, `register-${key}`);
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F2_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F2_REGISTER_DRY_RUN_OK') { console.log(`F2 · registro (ensayo) de ${m.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F2 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

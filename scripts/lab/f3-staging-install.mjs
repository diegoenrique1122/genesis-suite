// F3 · Instalación persistente y registro verificable en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f3-staging-install.mjs status
//   node scripts/lab/f3-staging-install.mjs apply [today|closure]              -> ensayo en staging (se revierte siempre)
//   node scripts/lab/f3-staging-install.mjs apply [today|closure] --execute    -> aplica y exige la huella probada en Docker genesis-f3
//   node scripts/lab/f3-staging-install.mjs register [today|closure] [--execute]
// today = 20261202161645 (Disciplina «Hoy»); closure = 20261202181702 (F3.1, cierre del camino antiguo de escritura).
// Mismo procedimiento que F1/F2 (scripts/lab/f2-staging-install.mjs), con la huella de scripts/lab/f3-fingerprint.sql:
// - el texto es el blob de Git del commit actual (sha256 comprobado), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de staging debe ser EXACTAMENTE el estado previo probado en Docker («adjust» de F2);
//   después, exactamente el estado F3 probado (ciclo C.2/C.6/C.9 de scripts/lab/f3-migration-cycle.mjs);
// - el registro inserta UNA fila solo si el texto, la ausencia previa, el orden y el catálogo cuadran, en la misma transacción.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Huellas medidas en Docker genesis-f3 (espejo exacto de revisión tras F2) con scripts/lab/f3-migration-cycle.mjs.
const STATES = {
  adjust: '166|82|39|46|85877dd9ef75ed0302cbcbab70c34f5f|e0995e2c01eea2db2a1e02e48b615382|2854a1e3d0474a7283a527d2165f615b|e3acb4653e41da9ada6212f090a8eb88|53da665f136cade1676ff2aa4e38519f|75de4aa52493a3a2719e97e253bc6b6f',
  f3: '183|82|40|49|8c3fc92b3f3f15abbac0d57874441f96|e0995e2c01eea2db2a1e02e48b615382|875d159b77802d7c21e2dcb927ae58aa|7f9fb3ee301cab6d042932913af64371|499f64bde3aab6f3499b0e7638830e0d|61ca3ce23a4b8b8db03df6d94d2c85fa',
  f31: '183|82|40|49|4dc25577b2340c67d3440e69848b4332|e0995e2c01eea2db2a1e02e48b615382|73a0f840ad2e2aff0d417e80c26391cd|7f9fb3ee301cab6d042932913af64371|499f64bde3aab6f3499b0e7638830e0d|61ca3ce23a4b8b8db03df6d94d2c85fa',
};
const MIGRATIONS = {
  today: { version: '20261202161645', name: 'genesis_f3_discipline_today', before: 'adjust', after: 'f3', previous: '20261202032725' },
  closure: { version: '20261202181702', name: 'genesis_f3_discipline_legacy_write_closure', before: 'f3', after: 'f31', previous: '20261202161645' },
};
const TAG = '$f3_migration_text$';

const action = process.argv[2];
const M = MIGRATIONS[['today', 'closure'].includes(process.argv[3]) ? process.argv[3] : 'today'];
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;

function migrationText() {
  const path = `supabase/migrations/${M.version}_${M.name}.sql`;
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}
function runFile(sqlText, label) {
  const dir = resolve(REPO, '.lab/f3');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const state = Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
  const registered = rowsStaging("select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('20261202161645','20261202181702')")[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F3 staging · estado del catálogo: ${state}\n  huella ${fp}\n  versiones F3 registradas: ${registered ?? 'ninguna'} · historial: ${total}`);
  process.exit(0);
}
if (!['apply', 'register'].includes(action)) fail('uso: f3-staging-install.mjs status | apply [today|closure] [--execute] | register [today|closure] [--execute]');
const { path, text, sha256 } = migrationText();

if (action === 'apply') {
  const before = fingerprint();
  if (before === STATES[M.after]) fail(`${M.name} ya está aplicada en staging (catálogo = estado ${M.after}); no se reaplica.`);
  if (before !== STATES[M.before]) fail(`el catálogo de staging no es el estado previo probado (${M.before}):\n  esperado ${STATES[M.before]}\n  actual   ${before}`);
  const body = text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
  if (!execute) {
    const r = runFile(`begin;\n${body}\ndo $dry$ begin raise exception 'F3_APPLY_DRY_RUN_OK %', (${FP_SQL}); end $dry$;\n`, 'apply-dry');
    const out = `${r.stdout}\n${r.stderr}`;
    const fp = out.match(/F3_APPLY_DRY_RUN_OK ([0-9a-f|]+)/)?.[1];
    if (!fp) fail(`ensayo de ${path} no superado: ${redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F3_/.test(l)).join(' ').slice(0, 600)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    console.log(`F3 · ensayo de aplicación de ${M.version} en staging: correcto y revertido (sha256 ${sha256.slice(0, 12)}…).\n  huella dentro del ensayo ${fp}\n  ${fp === STATES[M.after] ? 'IDÉNTICA al estado F3 probado en Docker' : 'DISTINTA del estado F3 probado en Docker'}`);
    process.exit(fp === STATES[M.after] ? 0 : 1);
  }
  const r = runFile(text, 'apply');
  if (r.status !== 0) fail(`aplicación de ${path} fallida (la transacción no aplicó nada): ${redact(`${r.stdout}\n${r.stderr}`).split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);
  const after = fingerprint();
  if (after !== STATES[M.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${M.after}):\n  esperado ${STATES[M.after]}\n  actual   ${after}`);
  console.log(`F3 · ${M.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${M.after}).\n  huella ${after}`);
  process.exit(0);
}

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F3_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F3_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F3_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[M.after]}' then
    raise exception 'F3_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f3-staging-install; catalogo verificado = estado probado en Docker genesis-f3; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F3_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
const r = runFile(sql, 'register');
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F3_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F3_REGISTER_DRY_RUN_OK') { console.log(`F3 · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F3 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

// EVAL · Instalación persistente y registro verificable en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/evaluation-staging-install.mjs status
//   node scripts/lab/evaluation-staging-install.mjs apply              -> ensayo en staging (se revierte siempre)
//   node scripts/lab/evaluation-staging-install.mjs apply --execute    -> aplica y exige la huella probada en Docker genesis-f4
//   node scripts/lab/evaluation-staging-install.mjs register [--execute]
// Migración: 20261204230000_genesis_evaluation_continuity («Actualizar evaluación», continuidad de evaluación y propuesta).
// Mismo procedimiento que la instalación de PUSH-ST, con la huella de scripts/lab/f3-fingerprint.sql:
// - el texto es el blob de Git del commit actual (sha256 comprobado), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de staging debe ser EXACTAMENTE el estado de revisión de hoy (D13 + PUSH-ST, igual que
//   Docker genesis-f4 antes de EVAL); después, exactamente el estado EVAL medido en Docker genesis-f4 (ciclo de migración);
// - el registro inserta UNA fila solo si el texto, la ausencia previa, el orden y el catálogo cuadran, en la misma transacción.
// Reversión exacta: supabase/rollbacks/20261204230000_genesis_evaluation_continuity.revert.sql (ciclo probado en Docker).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// pst: revisión hoy (D13 + PUSH-ST) = Docker genesis-f4 antes de EVAL. eval: medido en Docker genesis-f4 tras aplicar EVAL
// (scripts/lab/eval-migration-cycle.mjs, pasos C.2 y C.7: misma huella al aplicar y al reaplicar).
const STATES = {
  pst: '207|82|40|52|c985af3e2ae97ecd7098a539557acc4b|e0995e2c01eea2db2a1e02e48b615382|9d2b3a151a92125f424ce628bd308637|7f9fb3ee301cab6d042932913af64371|2ed1c1f7f849208592aa30b76a0adf4d|833bb7f994791b5b3cd1da074d423d47',
  eval: '212|82|41|52|fe319e11626e3b2be2b501f3c5c75d03|e0995e2c01eea2db2a1e02e48b615382|39cd68ad32ea29354d6834393e189c40|7f9fb3ee301cab6d042932913af64371|2ed1c1f7f849208592aa30b76a0adf4d|833bb7f994791b5b3cd1da074d423d47',
};
const M = { version: '20261204230000', name: 'genesis_evaluation_continuity', before: 'pst', after: 'eval', previous: '20261204170000' };
const TAG = '$eval_migration_text$';

const action = process.argv[2];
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
  const dir = resolve(REPO, '.lab/eval');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const state = Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
  const registered = rowsStaging(`select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('${M.previous}','${M.version}')`)[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`EVAL staging · estado del catálogo: ${state}\n  huella ${fp}\n  versiones PUSH-ST/EVAL registradas: ${registered ?? 'ninguna'} · historial: ${total}`);
  process.exit(0);
}
if (!['apply', 'register'].includes(action)) fail('uso: evaluation-staging-install.mjs status | apply [--execute] | register [--execute]');
const { path, text, sha256 } = migrationText();

if (action === 'apply') {
  const before = fingerprint();
  if (before === STATES[M.after]) fail(`${M.name} ya está aplicada en staging (catálogo = estado ${M.after}); no se reaplica.`);
  if (before !== STATES[M.before]) fail(`el catálogo de staging no es el estado previo probado (${M.before}):\n  esperado ${STATES[M.before]}\n  actual   ${before}`);
  const body = text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
  if (!execute) {
    const r = runFile(`begin;\n${body}\ndo $dry$ begin raise exception 'EVAL_APPLY_DRY_RUN_OK %', (${FP_SQL}); end $dry$;\n`, 'apply-dry');
    const out = `${r.stdout}\n${r.stderr}`;
    const fp = out.match(/EVAL_APPLY_DRY_RUN_OK ([0-9a-f|]+)/)?.[1];
    if (!fp) fail(`ensayo de ${path} no superado: ${redact(out).split('\n').filter((l) => /ERROR|GENESIS_|EVAL_/.test(l)).join(' ').slice(0, 600)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en staging (no debería).');
    console.log(`EVAL · ensayo de aplicación de ${M.version} en staging: correcto y revertido (sha256 ${sha256.slice(0, 12)}…).\n  huella dentro del ensayo ${fp}\n  ${fp === STATES[M.after] ? 'IDÉNTICA al estado EVAL probado en Docker' : 'DISTINTA del estado EVAL probado en Docker'}`);
    process.exit(fp === STATES[M.after] ? 0 : 1);
  }
  const r = runFile(text, 'apply');
  if (r.status !== 0) {
    // Si no hay líneas de error reconocibles (fallo de conexión o de la CLI), muestra el final de la salida redactada.
    const lines = redact(`${r.stdout}\n${r.stderr}`).split('\n').map((l) => l.trim()).filter(Boolean);
    const errors = lines.filter((l) => /ERROR|GENESIS_|EVAL_/.test(l));
    fail(`aplicación de ${path} fallida (estado ${r.status}; la transacción no aplicó nada): ${(errors.length ? errors : lines.slice(-6)).join(' ').slice(0, 800)}`);
  }
  const after = fingerprint();
  if (after !== STATES[M.after]) fail(`aplicada, pero el catálogo NO es el estado probado (${M.after}):\n  esperado ${STATES[M.after]}\n  actual   ${after}`);
  console.log(`EVAL · ${M.version} aplicada en staging. Catálogo idéntico al estado probado en Docker (${M.after}).\n  huella ${after}`);
  process.exit(0);
}

const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'EVAL_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'EVAL_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'EVAL_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'EVAL_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES[M.after]}' then
    raise exception 'EVAL_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'evaluation-staging-install; catalogo verificado = estado probado en Docker genesis-f4; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'EVAL_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
const r = runFile(sql, 'register');
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/EVAL_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'EVAL_REGISTER_DRY_RUN_OK') { console.log(`EVAL · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`EVAL · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

// F7.2 de diciembre · Instalación persistente, registro y reversión verificables en el proyecto de REVISIÓN
// (genesis-f5-review, tmavvpogmyhecocmhrtz). Nunca producción.
//   node scripts/lab/f7-staging-install.mjs status
//   node scripts/lab/f7-staging-install.mjs snapshot save|compare   -> instantánea externa de los datos (solo lectura)
//   node scripts/lab/f7-staging-install.mjs apply                -> ensayo en revisión (se revierte siempre)
//   node scripts/lab/f7-staging-install.mjs apply --execute      -> aplica SOLO con la aprobación de Diego
//   node scripts/lab/f7-staging-install.mjs register [--execute]
//   node scripts/lab/f7-staging-install.mjs revert [--execute]   -> reversión exacta y retirada del historial, en una transacción (ensayo sin --execute)
// Migración: 20261207010000_genesis_f7_2_commercial_analytics (7 funciones nuevas; ninguna tabla, columna, índice, política,
// disparador, cron ni fila). Reversión: supabase/rollbacks/20261207010000_genesis_f7_2_commercial_analytics.revert.sql.
// Mismo procedimiento que D13 y F6 (scripts/lab/d13-staging-install.mjs, f6-staging-install.mjs):
// - el texto es el blob de Git del commit actual (sha256 comprobado, sin CR), nunca la copia de trabajo;
// - antes de aplicar, el catálogo de revisión debe ser EXACTAMENTE la base medida en Docker genesis-f7 (espejo de revisión);
//   dentro de la MISMA transacción, el catálogo resultante debe ser exactamente el estado aplicado medido en Docker
//   (scripts/lab/f7-migration-cycle.mjs, C.2 = C.6) y las filas de todas las tablas de public y private, auth.users,
//   auth.identities y storage.objects no deben cambiar; si algo no cuadra, la transacción se revierte entera;
// - el registro inserta UNA fila solo si el texto, la ausencia previa, el orden y el catálogo cuadran, en la misma transacción.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
// Medidas en Docker genesis-f7 (.lab/f7/migration-cycle.json, ciclo 12/12): base = revisión hoy (F6 + D13 + diagnóstico de
// concurrencia, sin F7.2); f72 = con F7.2 (misma huella al aplicar y al reaplicar). La reversión devuelve la base exacta.
const STATES = {
  base: '238|82|46|65|756226c219e0169383eeb7d3a06c3303|e0995e2c01eea2db2a1e02e48b615382|91a8e3e7357a22d1b557367529bf91df|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70',
  f72: '245|82|46|65|6924d181ba9da364e8d5ff1015276359|e0995e2c01eea2db2a1e02e48b615382|fa3c0371504b20f2703e284bf6216b72|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70',
};
const M = { version: '20261207010000', name: 'genesis_f7_2_commercial_analytics', previous: '20261206030000' };
const TAG = '$f72_migration_text$';

const action = process.argv[2];
const execute = process.argv.includes('--execute');
const fingerprint = () => rowsStaging(`${FP_SQL} as fp`)[0].fp;

// Huella de las filas de todas las tablas previas (se calcula dos veces dentro de la misma transacción).
const DATA_HASH_FN = `create function pg_temp.f72_data_hash() returns text language plpgsql as $h$
declare r record; acc text := ''; h text;
begin
  for r in
    select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
    union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects'
    order by 1
  loop
    execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || count(*) from %s x', ',', '-', r.t) into h;
    acc := acc || r.t || '=' || h || ';';
  end loop;
  return md5(acc);
end
$h$;`;

function gitText(path) {
  const blob = execFileSync('git', ['show', `HEAD:${path}`], { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });
  const text = blob.toString('utf8');
  if (text.includes('\r')) fail(`${path}: el blob contiene CR.`);
  if (text.includes(TAG)) fail(`${path}: el texto contiene el delimitador reservado.`);
  return { path, text, sha256: createHash('sha256').update(blob).digest('hex') };
}
const stripTx = (text) => text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
function runFile(sqlText, label) {
  const dir = resolve(REPO, '.lab/f72');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${label}-${process.pid}.sql`);
  writeFileSync(file, sqlText);
  try { return queryStaging({ file }); } finally { rmSync(file, { force: true }); }
}
const errorLine = (out) => redact(out).split('\n').filter((l) => /ERROR|GENESIS_|F72_/.test(l)).join(' ').slice(0, 600);

// Cuerpo transaccional común de aplicar y revertir: datos intactos y huella exacta, o no se confirma nada.
// La reversión retira también la fila del historial (si está registrada), en la MISMA transacción, como en F6.
const UNREGISTER = `do $unregister$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F72_REVERT_LATER_VERSION_PRESENT';
  end if;
  delete from supabase_migrations.schema_migrations where version = '${M.version}' and name = '${M.name}';
end
$unregister$;`;

function guardedScript({ body, expected, label, extra = '' }) {
  return `begin;
${DATA_HASH_FN}
create temp table f72_guard on commit drop as select pg_temp.f72_data_hash() as h;
${body}
${extra}
do $guard$
declare v_fp text;
begin
  if pg_temp.f72_data_hash() <> (select h from f72_guard) then
    raise exception 'F72_${label}_DATA_CHANGED';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${expected}' then
    raise exception 'F72_${label}_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  ${execute ? '' : `raise exception 'F72_${label}_DRY_RUN_OK %', v_fp;`}
end
$guard$;
${execute ? 'commit;' : ''}`;
}

assertStagingLink();
if (action === 'status') {
  const fp = fingerprint();
  const state = Object.entries(STATES).find(([, v]) => v === fp)?.[0] ?? 'DESCONOCIDO';
  const registered = rowsStaging(`select string_agg(version, ',' order by version) as v from supabase_migrations.schema_migrations where version in ('${M.previous}','${M.version}')`)[0].v;
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  const residue = rowsStaging("select count(*) as n from auth.users where email like 'f0-%@example.test'")[0].n;
  console.log(`F7.2 revisión · estado del catálogo: ${state}\n  huella ${fp}\n  versiones previa/F7.2 registradas: ${registered ?? 'ninguna'} · historial: ${total} · cuentas f0-* residuales: ${residue}`);
  process.exit(0);
}
if (action === 'snapshot') {
  // Instantánea externa de los datos (además de la guarda dentro de la transacción): recuento y md5 de cada tabla previa de
  // public y private, auth.users, auth.identities y storage.objects, y huella de los trabajos de cron. Solo lectura.
  //   snapshot save     -> .lab/f72/snapshot-before.json
  //   snapshot compare  -> compara con la guardada y lista las tablas que cambiaron (las que solo existen después, aparte)
  const mode = process.argv[3];
  if (!['save', 'compare'].includes(mode)) fail('uso: f7-staging-install.mjs snapshot save|compare');
  const rows = rowsStaging(`select s.t, (xpath('/row/h/text()', query_to_xml(format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) as h from %s x', ',', '-', ':', s.t), false, true, '')))[1]::text as h
    from (select format('%I.%I', schemaname, tablename) as t from pg_catalog.pg_tables where schemaname in ('public', 'private')
          union all select 'auth.users' union all select 'auth.identities' union all select 'storage.objects') s order by s.t`);
  const cron = rowsStaging(`select case when to_regclass('cron.job') is null then 'sin cron' else (xpath('/row/h/text()', query_to_xml('select coalesce(md5(string_agg(jobname || '':'' || schedule || '':'' || command || '':'' || active::text, '','' order by jobname)), ''-'') || '':'' || count(*) as h from cron.job', false, true, '')))[1]::text end as h`)[0].h;
  const snap = { at: new Date().toISOString(), fingerprint: fingerprint(), cron, tables: Object.fromEntries(rows.map((r) => [r.t, r.h])) };
  const file = resolve(REPO, '.lab/f72/snapshot-before.json');
  if (mode === 'save') {
    mkdirSync(resolve(REPO, '.lab/f72'), { recursive: true });
    writeFileSync(file, `${JSON.stringify(snap, null, 2)}\n`);
    console.log(`F7.2 · instantánea guardada: ${rows.length} tablas · cron ${cron} · huella ${snap.fingerprint.slice(0, 40)}…`);
    process.exit(0);
  }
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const changed = Object.keys(before.tables).filter((t) => before.tables[t] !== snap.tables[t]);
  const added = Object.keys(snap.tables).filter((t) => !(t in before.tables));
  console.log(`F7.2 · instantánea comparada con la de ${before.at}:
  tablas previas: ${Object.keys(before.tables).length} · con cambios: ${changed.length ? changed.join(', ') : 'ninguna'} · tablas nuevas: ${added.length ? added.join(', ') : 'ninguna'}
  cron: ${before.cron === cron ? 'igual' : `DISTINTO (${before.cron} → ${cron})`}
  huella del catálogo: ${before.fingerprint === snap.fingerprint ? 'igual' : `${Object.entries(STATES).find(([, v]) => v === before.fingerprint)?.[0] ?? '?'} → ${Object.entries(STATES).find(([, v]) => v === snap.fingerprint)?.[0] ?? 'DESCONOCIDA'}`}`);
  process.exit(changed.length || added.length || before.cron !== cron ? 1 : 0);
}
if (!['rehearse', 'apply', 'register', 'revert'].includes(action)) fail('uso: f7-staging-install.mjs status | snapshot save|compare | rehearse | apply [--execute] | register [--execute] | revert [--execute]');

if (action === 'rehearse') {
  // Lote completo en UNA transacción que se revierte siempre: aplicar → huella f72 y datos intactos → registrar (guardas) →
  // revertir → huella base exacta y datos intactos. Nada queda en revisión.
  const mig = gitText(`supabase/migrations/${M.version}_${M.name}.sql`);
  const rev = gitText(`supabase/rollbacks/${M.version}_${M.name}.revert.sql`);
  const before = fingerprint();
  if (before !== STATES.base) fail(`el catálogo de revisión no es la base probada:\n  esperado ${STATES.base}\n  actual   ${before}`);
  const r = runFile(`begin;
${DATA_HASH_FN}
create temp table f72_guard on commit drop as select pg_temp.f72_data_hash() as h,
  (select count(*) from supabase_migrations.schema_migrations) as n;
${stripTx(mig.text)}
do $applied$
declare v_text text := ${TAG}${mig.text}${TAG}; v_fp text;
begin
  if pg_temp.f72_data_hash() <> (select h from f72_guard) then raise exception 'F72_REHEARSE_APPLY_DATA_CHANGED'; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f72}' then raise exception 'F72_REHEARSE_APPLY_NOT_TESTED_STATE %', v_fp; end if;
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${mig.sha256}' then
    raise exception 'F72_REHEARSE_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F72_REHEARSE_ALREADY_REGISTERED';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F72_REHEARSE_PREVIOUS_NOT_REGISTERED';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F72_REHEARSE_LATER_VERSION_PRESENT';
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f7-staging-install rehearse (revertido)');
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f72_guard) + 1 then
    raise exception 'F72_REHEARSE_REGISTER_COUNT';
  end if;
end
$applied$;
${stripTx(rev.text)}
${UNREGISTER}
do $reverted$
declare v_fp text;
begin
  if (select count(*) from supabase_migrations.schema_migrations) <> (select n from f72_guard) then
    raise exception 'F72_REHEARSE_UNREGISTER_COUNT';
  end if;
  if pg_temp.f72_data_hash() <> (select h from f72_guard) then raise exception 'F72_REHEARSE_REVERT_DATA_CHANGED'; end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.base}' then raise exception 'F72_REHEARSE_REVERT_NOT_BASE %', v_fp; end if;
  raise exception 'F72_REHEARSE_OK';
end
$reverted$;
`, 'rehearse');
  const out = `${r.stdout}\n${r.stderr}`;
  if (!/F72_REHEARSE_OK/.test(out)) fail(`ensayo completo no superado: ${errorLine(out)}`);
  if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
  const total = rowsStaging('select count(*) as n from supabase_migrations.schema_migrations')[0].n;
  console.log(`F7.2 · ensayo completo en revisión (una transacción revertida):
  aplicar ${mig.sha256.slice(0, 12)}… → huella = estado f72 de Docker, filas previas intactas
  registrar ${M.version} tras ${M.previous} (texto con el mismo sha256, sin versión posterior)
  revertir ${rev.sha256.slice(0, 12)}… y retirar la fila del historial → huella = base exacta, filas previas intactas
  después: catálogo de revisión sin cambios; historial ${total}`);
  process.exit(0);
}

if (action === 'apply' || action === 'revert') {
  const isApply = action === 'apply';
  const source = isApply
    ? gitText(`supabase/migrations/${M.version}_${M.name}.sql`)
    : gitText(`supabase/rollbacks/${M.version}_${M.name}.revert.sql`);
  const from = isApply ? 'base' : 'f72';
  const to = isApply ? 'f72' : 'base';
  const label = isApply ? 'APPLY' : 'REVERT';
  const before = fingerprint();
  if (isApply && before === STATES.f72) fail('F7.2 ya está aplicada en revisión (catálogo = estado f72); no se reaplica.');
  if (!isApply && before === STATES.base) fail('F7.2 no está aplicada en revisión (catálogo = base); no hay nada que revertir.');
  if (before !== STATES[from]) fail(`el catálogo de revisión no es el estado previo probado (${from}):\n  esperado ${STATES[from]}\n  actual   ${before}`);
  const r = runFile(guardedScript({ body: stripTx(source.text), expected: STATES[to], label, extra: isApply ? '' : UNREGISTER }), label.toLowerCase());
  const out = `${r.stdout}\n${r.stderr}`;
  if (!execute) {
    const fp = out.match(new RegExp(`F72_${label}_DRY_RUN_OK ([0-9a-f|]+)`))?.[1];
    if (!fp) fail(`ensayo de ${source.path} no superado: ${errorLine(out)}`);
    if (fingerprint() !== before) fail('el ensayo dejó cambios en revisión (no debería).');
    console.log(`F7.2 · ensayo de ${isApply ? 'aplicación' : 'reversión'} en revisión: correcto y revertido (sha256 ${source.sha256.slice(0, 12)}…).\n  huella dentro del ensayo ${fp} = estado ${to} probado en Docker\n  filas de las tablas previas sin cambios dentro de la transacción; catálogo de revisión sin cambios después`);
    process.exit(0);
  }
  if (r.status !== 0) fail(`${isApply ? 'aplicación' : 'reversión'} de ${source.path} no realizada (la transacción no confirmó nada): ${errorLine(out)}`);
  const after = fingerprint();
  if (after !== STATES[to]) fail(`confirmada, pero el catálogo NO es el estado probado (${to}):\n  esperado ${STATES[to]}\n  actual   ${after}`);
  console.log(`F7.2 · ${isApply ? 'aplicada' : 'revertida y retirada del historial'} en revisión (sha256 ${source.sha256.slice(0, 12)}…). Catálogo idéntico al estado ${to} probado en Docker; filas previas sin cambios.\n  huella ${after}`);
  process.exit(0);
}

const { text, sha256 } = gitText(`supabase/migrations/${M.version}_${M.name}.sql`);
const sql = `do $register$
declare
  v_text text := ${TAG}${text}${TAG};
  v_fp text;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${sha256}' then
    raise exception 'F72_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${M.version}' or name = '${M.name}') then
    raise exception 'F72_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${M.previous}') then
    raise exception 'F72_REGISTER_PREVIOUS_NOT_REGISTERED ${M.previous}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${M.version}') then
    raise exception 'F72_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${FP_SQL}) into v_fp;
  if v_fp <> '${STATES.f72}' then
    raise exception 'F72_REGISTER_CATALOG_NOT_TESTED_STATE %', v_fp;
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${M.version}', '${M.name}', array[v_text], 'f7-staging-install; catalogo verificado = estado f72 probado en Docker genesis-f7; sha256 ${sha256.slice(0, 12)}');
  ${execute ? '' : "raise exception 'F72_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version, name, array_length(statements, 1) as sentencias,
  pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex') as sha256_texto,
  (select count(*) from supabase_migrations.schema_migrations) as total
from supabase_migrations.schema_migrations where version = '${M.version}';`;
const r = runFile(sql, 'register');
const out = `${r.stdout}\n${r.stderr}`;
const reason = out.match(/F72_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
if (!execute) {
  if (reason === 'F72_REGISTER_DRY_RUN_OK') { console.log(`F7.2 · registro (ensayo) de ${M.version}: todas las guardas se cumplen; revertido.`); process.exit(0); }
  fail(`ensayo de registro no superado: ${reason ?? redact(out).slice(0, 500)}`);
}
if (r.status !== 0 || reason) fail(`registro no realizado: ${reason ?? redact(out).slice(0, 500)}`);
const row = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).rows?.[0];
if (!row || row.sha256_texto !== sha256 || row.sentencias !== 1) fail(`la fila registrada no es la esperada: ${JSON.stringify(row)}`);
console.log(`F7.2 · registro: versión ${row.version} · ${row.name} · 1 sentencia · sha256 ${row.sha256_texto.slice(0, 12)}… · historial con ${row.total} versiones.`);

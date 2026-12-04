// Instalación y registro verificables del lote F1–F4 (tools/release/batch-f1-f4.mjs) en PRODUCCIÓN, paso a paso.
// La huella esperada de cada paso sale del ensayo sobre un respaldo del MISMO proyecto (tools/release/rehearse-batch.mjs →
// expected-fingerprint-f1-f4.json); nunca de revisión.
//   node tools/release/apply-batch.mjs --ref <ref> --expected <archivo> --commit <sha> preflight
//   node tools/release/apply-batch.mjs ... apply <clave> [--execute]     ensayo en transacción revertida / aplicación
//   node tools/release/apply-batch.mjs ... register <clave> [--execute]  ensayo / registro de UNA fila con guardas
//   node tools/release/apply-batch.mjs ... run --execute                 para cada paso pendiente: ensayo → aplicación →
//                                                                         verificación → registro; se detiene al primer fallo
//   --target local: mismo procedimiento contra el laboratorio genesis-restore (con `history-load` carga antes el historial
//   del respaldo en supabase_migrations.schema_migrations para ensayar también el registro). Nunca escribe en revisión.
// Reglas: el texto es el blob de Git con el sha256 fijado; no se reaplica nada registrado; cada paso exige que el catálogo
// sea EXACTAMENTE el estado ensayado previo y, tras aplicar, el posterior; el registro va en la misma transacción que sus
// guardas (texto, ausencia, versión previa registrada, sin versiones posteriores, catálogo = estado ensayado).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  FINGERPRINT_SQL, arg, assertLinked, cliQuery, fail, flag, gitBlob, psqlContainer, readJson, redact, resolveCommit, sha256,
} from './release-common.mjs';
import { selectedBatch } from './batches.mjs';

// Lote: --batch f1-f4 (por defecto) o --batch d13 (tools/release/batches.mjs).
const BATCH = selectedBatch();
const BATCH_F1_F4 = BATCH.migrations;
const BATCH_PREVIOUS = BATCH.previous;

const ref = arg('--ref', { required: true });
const expectedFile = resolve(arg('--expected', { required: true }));
const commit = resolveCommit(arg('--commit', { required: true }));
const execute = flag('--execute');
const local = arg('--target') === 'local';
const ACTIONS = ['preflight', 'apply', 'register', 'run', 'history-load', 'status'];
const action = process.argv.find((a) => ACTIONS.includes(a));
if (!action) fail(`acción: ${ACTIONS.join(' | ')}`);
const stepKey = ['apply', 'register'].includes(action) ? process.argv[process.argv.indexOf(action) + 1] : null;

const expected = readJson(expectedFile);
if (expected.ref !== ref) fail(`la huella esperada es de ${expected.ref}, no de ${ref}.`);
if ((expected.batch ?? 'f1-f4') !== BATCH.name) fail(`la huella esperada es del lote ${expected.batch ?? 'f1-f4'}, no de ${BATCH.name}.`);
if (expected.pass !== true) fail('el ensayo de esa huella no se superó.');
if (expected.release_commit !== commit) fail(`la huella se ensayó con ${expected.release_commit.slice(0, 12)}, no con ${commit.slice(0, 12)}.`);
if (!local) assertLinked(ref);
const where = local ? 'laboratorio genesis-restore' : ref;

const steps = BATCH_F1_F4.map((m, i) => {
  const rehearsed = expected.steps.find((s) => s.version === m.version);
  if (!rehearsed || rehearsed.sha256 !== m.sha256) fail(`el ensayo no cubre ${m.version} con el texto fijado.`);
  const blob = gitBlob(commit, m.path);
  if (sha256(blob) !== m.sha256 || blob.includes(0x0d)) fail(`${m.path} en ${commit.slice(0, 12)} no es el texto probado.`);
  return { ...m, index: i, text: blob.toString('utf8'), before: rehearsed.before, after: rehearsed.after, previousVersion: i ? BATCH_F1_F4[i - 1].version : BATCH_PREVIOUS.version };
});
const PHASE_FP_SQL = `select ${gitBlob(commit, 'scripts/lab/f3-fingerprint.sql').toString('utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;

// ---------- Ejecución SQL en el destino ----------
function exec(sqlText) {
  if (local) {
    const r = psqlContainer('supabase_db_genesis-restore', sqlText, { single: false, tuples: true });
    return { ok: r.status === 0, out: `${r.stdout}\n${r.stderr}`, lines: r.stdout.trim().split('\n').filter(Boolean) };
  }
  const r = cliQuery(sqlText);
  let lines = [];
  const a = r.stdout.indexOf('{'); const b = r.stdout.lastIndexOf('}');
  if (r.status === 0 && a >= 0) { try { lines = (JSON.parse(r.stdout.slice(a, b + 1)).rows ?? []).map((row) => Object.values(row).map(String).join('|')); } catch { /* sin filas */ } }
  return { ok: r.status === 0, out: `${r.stdout}\n${r.stderr}`, lines };
}
const one = (sqlText, what) => { const r = exec(sqlText); if (!r.ok) fail(`${what}: ${redact(r.out).slice(0, 800)}`); return r.lines.at(-1); };
const state = () => ({ phase: one(`${PHASE_FP_SQL};`, 'huella de fase'), catalog: JSON.parse(one(`${FINGERPRINT_SQL};`, 'huella de catálogo')) });
const same = (a, b) => a.phase === b.phase && JSON.stringify(a.catalog) === JSON.stringify(b.catalog);
const registeredVersions = () => (one("select coalesce(string_agg(version, ',' order by version), '') from supabase_migrations.schema_migrations;", 'historial') ?? '')
  .split(',').filter(Boolean);

function situation() {
  const versions = registeredVersions();
  const done = steps.filter((s) => versions.includes(s.version));
  const prefixOk = done.every((s, i) => s.index === i);
  const later = versions.filter((v) => v > BATCH_F1_F4.at(-1).version);
  const next = steps.find((s) => !versions.includes(s.version)) ?? null;
  return { versions, done, prefixOk, later, next };
}

function preflight() {
  const s = situation();
  const problems = [];
  if (!s.versions.includes(BATCH_PREVIOUS.version)) problems.push(`falta ${BATCH_PREVIOUS.version} en el historial`);
  if (s.versions.length !== BATCH_PREVIOUS.history + s.done.length) problems.push(`historial con ${s.versions.length} versiones; se esperaban ${BATCH_PREVIOUS.history + s.done.length}`);
  if (!s.prefixOk) problems.push('las versiones del lote registradas no son un prefijo contiguo');
  if (s.later.length) problems.push(`versiones posteriores al lote: ${s.later.join(', ')}`);
  const now = state();
  const expectedNow = s.next ? s.next.before : expected.after_all;
  const pending = s.next ? `próximo ${s.next.version} ${s.next.name}` : 'lote completo';
  // Un paso aplicado pero sin registrar deja el catálogo en su estado posterior: se informa para registrarlo, no se reaplica.
  const appliedUnregistered = s.next && same(now, s.next.after);
  if (!same(now, expectedNow) && !appliedUnregistered) problems.push(`el catálogo no es el estado ensayado (${pending})`);
  console.log(`PREFLIGHT ${where} · historial ${s.versions.length} · lote registrado ${s.done.length}/${steps.length} · ${pending}${appliedUnregistered ? ' (APLICADO, falta registrar)' : ''}`);
  console.log(`  huella de fase actual ${now.phase.split('|').slice(0, 4).join('|')}… · esperada ${(appliedUnregistered ? s.next.after : expectedNow).phase.split('|').slice(0, 4).join('|')}…`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  return { ...s, now, appliedUnregistered, problems };
}

function applyStep(step, doIt) {
  const s = preflight();
  if (s.problems.length) fail('preflight no superado; no se aplica nada.');
  if (s.next?.key !== step.key) fail(`${step.key} no es el paso siguiente (${s.next?.key ?? 'ninguno'}).`);
  if (s.appliedUnregistered) fail(`${step.version} ya está aplicada (catálogo = estado posterior); falta registrarla, no se reaplica.`);
  if (!doIt) {
    const body = step.text.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
    const r = exec(`begin;\n${body}\ndo $dry$ begin raise exception 'RELEASE_APPLY_DRY_RUN_OK %', (${PHASE_FP_SQL}); end $dry$;\n`);
    const fp = r.out.match(/RELEASE_APPLY_DRY_RUN_OK ([0-9a-f|]+)/)?.[1];
    if (!fp) fail(`ensayo de ${step.version} no superado: ${redact(r.out).split('\n').filter((l) => /ERROR|GENESIS_|RELEASE_/.test(l)).join(' ').slice(0, 600)}`);
    if (!same(state(), s.now)) fail('el ensayo dejó cambios (no debería).');
    const ok = fp === step.after.phase;
    console.log(`  ${ok ? '✓' : '✗'} ensayo ${step.version} ${step.name}: revertido · huella dentro del ensayo ${ok ? 'IDÉNTICA' : 'DISTINTA'} al ensayo sobre el respaldo`);
    return ok;
  }
  const r = exec(step.text);
  if (!r.ok) fail(`aplicación de ${step.version} fallida (la transacción no aplicó nada): ${redact(r.out).split('\n').filter((l) => /ERROR|GENESIS_/.test(l)).join(' ').slice(0, 600)}`);
  const after = state();
  if (!same(after, step.after)) fail(`${step.version} aplicada, pero el catálogo NO es el estado ensayado. Detenido: no se registra. Huella ${after.phase}`);
  console.log(`  ✓ aplicada ${step.version} ${step.name} · catálogo = estado ensayado`);
  return true;
}

function registerStep(step, doIt) {
  const TAG = '$release_migration_text$';
  if (step.text.includes(TAG)) fail('el texto contiene el delimitador reservado.');
  const createdBy = `release:${step.key}; ${ref}; catalogo verificado = ensayo sobre respaldo ${expected.backup_manifest_sha256.slice(0, 12)}; commit ${commit.slice(0, 7)}`;
  const sql = `do $register$
declare
  v_text text := ${TAG}${step.text}${TAG};
  v_phase text;
  v_fp jsonb;
begin
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text, 'UTF8')), 'hex') <> '${step.sha256}' then
    raise exception 'RELEASE_REGISTER_TEXT_HASH_MISMATCH';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${step.version}' or name = '${step.name}') then
    raise exception 'RELEASE_REGISTER_ALREADY_PRESENT';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '${step.previousVersion}') then
    raise exception 'RELEASE_REGISTER_PREVIOUS_NOT_REGISTERED ${step.previousVersion}';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '${step.version}') then
    raise exception 'RELEASE_REGISTER_LATER_VERSION_PRESENT';
  end if;
  select (${PHASE_FP_SQL}) into v_phase;
  select f.fingerprint::jsonb into v_fp from (${FINGERPRINT_SQL}) f;
  if v_phase <> '${step.after.phase}' or v_fp <> '${JSON.stringify(step.after.catalog)}'::jsonb then
    raise exception 'RELEASE_REGISTER_CATALOG_NOT_REHEARSED_STATE';
  end if;
  insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
  values ('${step.version}', '${step.name}', array[v_text], '${createdBy}');
  ${doIt ? '' : "raise exception 'RELEASE_REGISTER_DRY_RUN_OK';"}
end
$register$;
select version || '|' || array_length(statements, 1) || '|' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(statements[1], 'UTF8')), 'hex')
  || '|' || (select count(*) from supabase_migrations.schema_migrations)
from supabase_migrations.schema_migrations where version = '${step.version}';`;
  const r = exec(sql);
  const reason = r.out.match(/RELEASE_REGISTER_[A-Z_]+(?: [0-9]+)?/)?.[0];
  if (!doIt) {
    if (reason !== 'RELEASE_REGISTER_DRY_RUN_OK') fail(`ensayo de registro de ${step.version} no superado: ${reason ?? redact(r.out).slice(0, 400)}`);
    console.log(`  ✓ registro (ensayo) ${step.version}: guardas cumplidas; revertido`);
    return true;
  }
  if (!r.ok || reason) fail(`registro de ${step.version} no realizado: ${reason ?? redact(r.out).slice(0, 400)}`);
  const [version, statements, hash, total] = (r.lines.at(-1) ?? '').split('|');
  if (version !== step.version || statements !== '1' || hash !== step.sha256) fail(`la fila registrada de ${step.version} no es la esperada.`);
  console.log(`  ✓ registrada ${step.version} · 1 sentencia · sha256 ${hash.slice(0, 12)}… · historial ${total}`);
  return true;
}

// ---------- Acciones ----------
if (action === 'history-load') {
  if (!local) fail('history-load solo existe para el laboratorio.');
  const history = readJson(join(resolve(expectedFile, '..'), 'history.json'));
  const values = history.map((h) => `(${[h.version, h.name, h.created_by].map((v) => (v == null ? 'null' : `$h$${v}$h$`)).join(', ')}, array[${(h.statements ?? []).map((t) => `$h$${t}$h$`).join(', ')}]::text[])`).join(',\n');
  one(`create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text, created_by text, idempotency_key text unique, rollback text[]);
truncate supabase_migrations.schema_migrations;
insert into supabase_migrations.schema_migrations (version, name, created_by, statements) values ${values};
select count(*) from supabase_migrations.schema_migrations;`, 'carga del historial');
  console.log(`HISTORIAL del respaldo cargado en el laboratorio: ${registeredVersions().length} versiones`);
  process.exit(0);
}
if (action === 'preflight' || action === 'status') process.exit(preflight().problems.length ? 1 : 0);
if (action === 'apply' || action === 'register') {
  const step = steps.find((s) => s.key === stepKey || s.version === stepKey);
  if (!step) fail(`paso desconocido: ${stepKey} (${steps.map((s) => s.key).join(', ')})`);
  if (action === 'apply') process.exit(applyStep(step, execute) ? 0 : 1);
  const s = preflight();
  if (!s.appliedUnregistered || s.next?.key !== step.key) fail(`${step.version} no está aplicada y pendiente de registro.`);
  process.exit(registerStep(step, execute) ? 0 : 1);
}
// run
if (!execute) {
  const s = preflight();
  if (s.problems.length) process.exit(1);
  console.log('Ensayo de run: solo se ensaya el paso siguiente (los posteriores dependen de él). Repetir con --execute.');
  process.exit(s.next ? (applyStep(s.next, false) ? 0 : 1) : 0);
}
for (;;) {
  const s = preflight();
  if (s.problems.length) fail('preflight no superado; detenido.');
  if (!s.next) break;
  if (!s.appliedUnregistered) {
    if (!applyStep(s.next, false)) fail(`el ensayo de ${s.next.version} no reproduce la huella ensayada; detenido antes de aplicar.`);
    applyStep(s.next, true);
  }
  registerStep(s.next, false);
  registerStep(s.next, true);
}
const final = state();
console.log(`LOTE ${BATCH.label} en ${where}: ${same(final, expected.after_all) ? 'COMPLETO · catálogo = estado final ensayado' : 'catálogo DISTINTO del estado final ensayado'} · historial ${registeredVersions().length}`);
process.exit(same(final, expected.after_all) ? 0 : 1);

// F7.5 · Reinicio administrativo de atletas de PRUEBA, con respaldo verificado, auditoría y recuperación.
// Destinos: el laboratorio Docker genesis-f7 o el proyecto de revisión genesis-f5-review. Producción está EXCLUIDA: la
// herramienta no admite otro destino y se detiene si el CLI, la URL o una variable apuntan a kfcprkjhlcimdfcxputm.
//
//   GENESIS_LAB=genesis-f7 node tools/admin/athlete-reset.mjs <orden> --target docker …
//   node tools/review/with-review-keys.mjs tools/admin/athlete-reset.mjs <orden> --target review …
//
// Órdenes (los directorios de salida contienen datos de cuentas: SIEMPRE fuera del repositorio):
//   inventory --like <patrón LIKE>[,<patrón>…] --out <dir>
//       Solo lectura. Cuentas candidatas, motivo de exclusión (rol, perfil de coach, estado), recuentos por tabla y bucket,
//       registros señalados (compartidos), conservados, sesiones, vínculo con el coach y cuentas protegidas.
//       Escribe <dir>/inventory.json y <dir>/selection.json (solo atletas reiniciables).
//   backup --selection <selection.json> --out <dir>
//       Solo lectura. Filas completas de los objetivos (texto jsonb canónico), objetos de Storage descargados, huellas y
//       manifiesto sha256. Verificación de ida y vuelta en el servidor: las filas del archivo, materializadas con el tipo de
//       cada tabla, dan la misma huella que las filas vivas; los objetos coinciden en tamaño y MD5 (ETag).
//   reset --backup <dir> --run-id f75-… --confirm <8 primeros de la huella del alcance> [--simulate-failure] [--stop-before-storage]
//       Una transacción REPEATABLE READ: exclusión de cuentas protegidas en el servidor, huella de datos = respaldo, borrado
//       (cascada canónica del perfil + filas del usuario), perfil pendiente con la misma identidad, sesiones revocadas,
//       comprobación de estado limpio, de daños colaterales y de credenciales, y auditoría. Después borra por la API de
//       Storage SOLO los objetos del respaldo. Repetible: con el mismo id de corrida no vuelve a aplicar la base y completa
//       lo que falte de Storage.
//   check --backup <dir>
//       Solo lectura. Estado limpio (base + Storage), credenciales idénticas a las del respaldo, rol y auditoría.
//   restore --backup <dir> --run-id f75-… --confirm <8>
//       Recuperación: re-sube los objetos (si faltan) y restaura TODAS las filas en una transacción, con los disparadores de
//       negocio desactivados solo dentro de ella; comprueba que la huella vuelve a ser la del respaldo.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  AUDIT, CASCADE_CLOSURE_SQL, COLUMNS_SQL, FK_EDGES_SQL, KEPT, PROFILE_TABLE, REFS, RESET_TABLES, accountLabel, assertTarget,
  assertUuids, auditStorageSql, backupSql, cascadeMismatch, checkSql, inventorySql, md5, resetSql, restoreOrderViolations,
  restoreSql, rowsObjectText, scopeFingerprint, sha256, storageOwnersSql, storageStatusSql, verifyBackupTableSql,
} from './athlete-reset-lib.mjs';

const REPO = resolve(import.meta.dirname, '..', '..');
const TOOL = 'tools/admin/athlete-reset.mjs';
const argv = process.argv.slice(2);
const command = argv[0];
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined; };
const has = (name) => argv.includes(name);
const redact = (text) => String(text)
  .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>').replace(/sb_(publishable|secret)_[\w-]+/g, '<clave>')
  .replace(/[\w.+-]+@(?!example\.(?:com|test)\b)[\w-]+\.[\w.]+/g, '<correo>')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
function fail(message, code = 1) {
  console.error(`REINICIO: ${redact(message)}`);
  process.exit(code);
}
const need = (name) => opt(name) ?? fail(`falta ${name}.`);

// ---------- Guardas de destino ----------
for (const v of ['SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES']) {
  if (process.env[v]) fail(`la variable ${v} está definida; podría redirigir el CLI.`);
}
const targetName = opt('--target');
try { assertTarget(targetName); } catch (e) { fail(e.message); }

function assertOutside(dir) {
  const rel = relative(REPO, resolve(dir));
  if (!rel.startsWith('..') && !rel.includes(':')) fail(`${dir} está dentro del repositorio: los respaldos van fuera de Git.`);
}
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const toolCommit = () => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();

class SqlError extends Error {}
async function makeTarget(name) {
  if (name === 'docker') {
    if (process.env.GENESIS_LAB !== 'genesis-f7') fail('el destino docker exige GENESIS_LAB=genesis-f7.');
    const lab = await import('../../scripts/lab/f0-lib.mjs');
    if (lab.F0_LAB.id !== 'genesis-f7') fail('laboratorio inesperado.');
    const keys = lab.localKeys();
    return {
      name, ref: 'docker:genesis-f7', api: keys.apiUrl, adminKey: keys.serviceKey,
      sql(text) {
        const r = lab.psqlLocal(text, { single: true, tuples: true });
        if (r.status !== 0) throw new SqlError(redact(r.stderr).split('\n').filter((l) => /ERROR|DETAIL|CONTEXT/.test(l)).slice(0, 4).join(' | ') || `psql ${r.status}`);
        const line = r.stdout.split('\n').map((l) => l.trim()).filter(Boolean).pop();
        if (!line) throw new SqlError('sin resultado');
        return line;
      },
    };
  }
  const common = await import('../release/release-common.mjs');
  common.assertLinked(REFS.review);
  const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
  if (!adminKey) fail('faltan las claves de revisión: ejecuta a través de tools/review/with-review-keys.mjs.');
  const api = `https://${REFS.review}.supabase.co`;
  if (api.includes(REFS.production)) fail('destino prohibido.');
  return {
    name, ref: REFS.review, api, adminKey,
    sql(text) {
      const r = common.cliQuery(text);
      const out = `${r.stdout}\n${r.stderr}`;
      if (r.status !== 0) throw new SqlError(redact(out).split('\n').filter((l) => /ERROR|error|F75_/.test(l)).slice(0, 4).join(' | ') || `CLI ${r.status}`);
      const a = r.stdout.indexOf('{');
      const parsed = JSON.parse(r.stdout.slice(a, r.stdout.lastIndexOf('}') + 1));
      const row = parsed.rows?.[0];
      if (!row) throw new SqlError('sin filas');
      return Object.values(row)[0];
    },
  };
}
const T = await makeTarget(targetName);
const sqlJson = (text) => JSON.parse(T.sql(text));
const admin = createClient(T.api, T.adminKey, { auth: { persistSession: false, autoRefreshToken: false } });

function assertCatalog() {
  const closure = JSON.parse(T.sql(CASCADE_CLOSURE_SQL));
  const m = cascadeMismatch(closure);
  if (m.missing.length || m.extra.length) fail(`el catálogo no coincide con el previsto (faltan ${m.missing.join(',') || '—'}; sobran ${m.extra.join(',') || '—'}). Actualiza RESET_TABLES antes de seguir.`);
  const violations = restoreOrderViolations(JSON.parse(T.sql(FK_EDGES_SQL)));
  if (violations.length) fail(`orden de restauración incompatible con las claves foráneas: ${violations.map((v) => `${v.child}→${v.parent}`).join(', ')}`);
  return closure.length;
}

function loadBackup(dir) {
  const manifest = readJson(join(dir, 'manifest.json'));
  if (manifest.target !== T.name || manifest.ref !== T.ref) fail(`el respaldo es de ${manifest.target}/${manifest.ref}, no de ${T.name}/${T.ref}.`);
  for (const f of manifest.files) {
    const h = sha256(readFileSync(join(dir, f.name)));
    if (h !== f.sha256) fail(`${f.name} no coincide con el manifiesto (respaldo alterado).`);
  }
  const uids = assertUuids(manifest.scope.uids, 'objetivos');
  if (scopeFingerprint(uids) !== manifest.scope.scope_fp) fail('la huella del alcance del manifiesto no corresponde a sus ids.');
  return { manifest, uids, manifestSha: sha256(readFileSync(join(dir, 'manifest.json'))) };
}
function requireConfirm(manifest) {
  const c = opt('--confirm');
  if (c !== manifest.scope.scope_fp.slice(0, 8)) fail(`confirma el alcance con --confirm ${manifest.scope.scope_fp.slice(0, 8)} (${manifest.scope.labels.length} atletas: ${manifest.scope.labels.join(', ')}).`);
}
const areaTotals = (tables) => {
  const out = {};
  for (const { t, area } of RESET_TABLES) if (Number(tables[t] ?? 0) > 0) out[area] = (out[area] ?? 0) + Number(tables[t]);
  return out;
};
const fmt = (obj) => Object.entries(obj).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k} ${v}`).join(' · ') || '—';

// ---------- inventory ----------
async function inventory() {
  const out = resolve(need('--out'));
  assertOutside(out);
  mkdirSync(out, { recursive: true });
  const patterns = need('--like').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const tables = assertCatalog();
  const inv = sqlJson(inventorySql(patterns));
  const at = new Date().toISOString();
  writeJson(join(out, 'inventory.json'), { target: T.name, ref: T.ref, at, patterns, ...inv });
  console.log(`INVENTARIO ${T.name} (${T.ref}) · ${at} · cascada del perfil: ${tables} tablas + ${RESET_TABLES.filter((t) => !t.cascade).length} del usuario`);
  console.log(`  cuentas en el proyecto: ${inv.accounts_total} · atletas: ${inv.athletes_total} · protegidas (Super Admin, coach o con perfil de coach): ${inv.protected.total} (Super Admin ${inv.protected.super_admins}, coach ${inv.protected.coaches})`);
  const selected = [];
  for (const c of inv.candidates) {
    const label = accountLabel(c.email, c.uid);
    const p = c.profile ?? {};
    const coach = c.coach ? `${accountLabel(c.coach.email, c.coach.coach_id)} (${c.coach.b2b_plan}; códigos genéricos ${c.coach.generic_codes})` : 'sin coach';
    if (c.excluded) { console.log(`  ✗ ${label}: EXCLUIDA (${c.excluded})`); continue; }
    selected.push({ uid: c.uid, aid: c.aid, label, auth_created: c.auth_created });
    const storage = Object.values(c.storage).reduce((a, b) => a + Number(b), 0);
    console.log(`  ✓ ${label} · alta ${p.is_onboarded ? 'completada' : 'pendiente'} · ${p.b2c_plan}/${p.selected_app_single} · rutina ${p.routine_status} · coach ${coach}`);
    console.log(`      se borra: ${fmt(areaTotals(c.tables))} · Storage ${storage} · sesiones ${c.sessions}`);
    console.log(`      se conserva: ${fmt(c.kept) } · señalado (no se borra): ${fmt(c.flagged)}`);
  }
  const uids = selected.map((s) => s.uid);
  const selection = { target: T.name, ref: T.ref, at, patterns, users: selected, scope_fp: uids.length ? scopeFingerprint(uids) : null };
  writeJson(join(out, 'selection.json'), selection);
  console.log(`  objetivos reiniciables: ${selected.length}${selected.length ? ` · huella del alcance ${selection.scope_fp.slice(0, 8)}` : ''} · selección: ${join(out, 'selection.json')}`);
  console.log(`  se conserva siempre: ${KEPT.map((k) => k.t).join('; ')}`);
}

// ---------- backup ----------
async function backup() {
  const selection = readJson(resolve(need('--selection')));
  if (selection.target !== T.name || selection.ref !== T.ref) fail('la selección es de otro destino.');
  const out = resolve(need('--out'));
  assertOutside(out);
  if (existsSync(out) && readdirSync(out).length) fail(`${out} ya existe y no está vacío.`);
  mkdirSync(join(out, 'rows'), { recursive: true });
  const uids = assertUuids(selection.users.map((u) => u.uid), 'objetivos');
  if (scopeFingerprint(uids) !== selection.scope_fp) fail('la selección no corresponde a su huella.');
  assertCatalog();
  const started = new Date().toISOString();
  const bk = JSON.parse(T.sql(backupSql(uids)));
  if (bk.aids?.length !== uids.length) fail(`perfiles encontrados ${bk.aids?.length ?? 0} ≠ objetivos ${uids.length}.`);
  if (bk.foreign_buckets.length) fail(`hay objetos de los objetivos fuera de los buckets de atleta (${bk.foreign_buckets.join(', ')}): revisar a mano.`);

  // Filas: un archivo por tabla, texto jsonb tal cual.
  const verification = {};
  for (const [table, text] of Object.entries(bk.rows)) {
    const file = `rows/${table}.json`;
    writeFileSync(join(out, file), text);
    const n = JSON.parse(text).length;
    if (n !== Number(bk.fingerprint[table]?.n)) fail(`${table}: ${n} filas en el archivo ≠ ${bk.fingerprint[table]?.n} en la huella.`);
    if (n === 0) { verification[table] = { n, match: true }; continue; }
    const v = JSON.parse(T.sql(verifyBackupTableSql(table, text, uids)));
    if (!v.match) fail(`${table}: la ida y vuelta del respaldo no coincide con los datos vivos.`);
    verification[table] = { n, match: true };
  }

  // Objetos de Storage: descarga y verificación de bytes.
  const storage = [];
  for (const o of bk.storage) {
    const { data, error } = await admin.storage.from(o.bucket).download(o.name);
    if (error || !data) fail(`no se pudo descargar un objeto de ${o.bucket}: ${error?.message ?? 'sin datos'}`);
    const bytes = Buffer.from(await data.arrayBuffer());
    const file = join('storage', o.bucket, ...o.name.split('/'));
    mkdirSync(dirname(join(out, file)), { recursive: true });
    writeFileSync(join(out, file), bytes);
    const etag = String(o.metadata?.eTag ?? '').replace(/"/g, '');
    const md5hex = md5(bytes);
    const sizeOk = Number(o.metadata?.size) === bytes.length;
    const etagOk = !etag || etag.includes('-') ? null : etag === md5hex;
    if (!sizeOk || etagOk === false) fail(`objeto de ${o.bucket} con bytes distintos de sus metadatos (tamaño ${sizeOk}, etag ${etagOk}).`);
    storage.push({ ...o, file: file.split(sep).join('/'), bytes: bytes.length, sha256: sha256(bytes), md5: md5hex, size_ok: sizeOk, etag_ok: etagOk });
  }

  // La huella no debe haber cambiado durante el respaldo.
  const again = JSON.parse(T.sql(checkSql(uids)));
  if (JSON.stringify(again.fingerprint) !== JSON.stringify(bk.fingerprint)) fail('los datos cambiaron durante el respaldo; repetir en una ventana sin actividad.');

  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(out, dir))) {
      const rel = dir ? `${dir}/${name}` : name;
      if (statSync(join(out, rel)).isDirectory()) walk(rel); else if (rel !== 'manifest.json') files.push({ name: rel, bytes: statSync(join(out, rel)).size, sha256: sha256(readFileSync(join(out, rel))) });
    }
  };
  walk('');
  const labels = selection.users.map((u) => u.label);
  const manifest = {
    tool: TOOL, tool_commit: toolCommit(), target: T.name, ref: T.ref, started_at: started, finished_at: new Date().toISOString(),
    scope: { uids, aids: bk.aids, labels, scope_fp: selection.scope_fp },
    fingerprint: bk.fingerprint, credentials: bk.credentials, previous: bk.previous, sessions: bk.sessions,
    storage, verification, files,
  };
  writeJson(join(out, 'manifest.json'), manifest);
  const rowsTotal = Object.entries(bk.fingerprint).filter(([k]) => k !== PROFILE_TABLE && k !== 'storage.objects').reduce((a, [, v]) => a + Number(v.n), 0);
  console.log(`RESPALDO ${T.name} · ${uids.length} atletas (${labels.join(', ')}) · ${rowsTotal} filas + ${uids.length} perfiles en ${Object.keys(bk.rows).length} tablas · ${storage.length} objetos (${storage.reduce((a, s) => a + s.bytes, 0)} B)`);
  console.log(`  verificación de ida y vuelta: ${Object.values(verification).filter((v) => v.n > 0).length} tablas con filas, todas idénticas a los datos vivos · objetos con tamaño y MD5 verificados: ${storage.length}/${storage.length}`);
  console.log(`  manifiesto ${join(out, 'manifest.json')} · sha256 ${sha256(readFileSync(join(out, 'manifest.json'))).slice(0, 16)}… · huella del alcance ${selection.scope_fp.slice(0, 8)}`);
}

// ---------- storage helpers ----------
async function removeObjects(objects) {
  const byBucket = {};
  for (const o of objects) (byBucket[o.bucket] ??= []).push(o.name);
  let removed = 0;
  for (const [bucket, names] of Object.entries(byBucket)) {
    for (let i = 0; i < names.length; i += 100) {
      const { data, error } = await admin.storage.from(bucket).remove(names.slice(i, i + 100));
      if (error) throw new Error(`Storage ${bucket}: ${error.message}`);
      removed += data?.length ?? 0;
    }
  }
  return removed;
}
function storageStatus(uids, objects) {
  return JSON.parse(T.sql(storageStatusSql(uids, objects.map(({ bucket, name }) => ({ bucket, name })))));
}

function printCheck(manifest, uids, { expectFresh }) {
  const ck = JSON.parse(T.sql(checkSql(uids)));
  const credsSame = JSON.stringify(ck.credentials) === JSON.stringify(manifest.credentials);
  const roles = Object.values(ck.roles ?? {});
  const rolesOk = roles.length === uids.length && roles.every((r) => r === 'ATHLETE:ACTIVE');
  console.log(`  credenciales (correo, contraseña, identidades, confirmación, rol): ${credsSame ? 'idénticas al respaldo' : 'DISTINTAS'} · cuentas ATHLETE:ACTIVE ${roles.filter((r) => r === 'ATHLETE:ACTIVE').length}/${uids.length}`);
  if (expectFresh) console.log(`  estado «recién dado de alta» (base + Storage): ${ck.problems.length ? `PROBLEMAS ${JSON.stringify(ck.problems)}` : 'limpio'} · sesiones abiertas ahora: ${ck.sessions}`);
  return { ck, ok: credsSame && rolesOk && (!expectFresh || ck.problems.length === 0) };
}

// ---------- reset ----------
async function reset() {
  const dir = resolve(need('--backup'));
  const { manifest, uids, manifestSha } = loadBackup(dir);
  requireConfirm(manifest);
  const runId = need('--run-id');
  assertCatalog();
  const audit = { tool: TOOL, tool_commit: toolCommit(), target: T.name, backup_manifest_sha256: manifestSha };
  console.log(`REINICIO ${T.name} · corrida ${runId} · ${uids.length} atletas (${manifest.scope.labels.join(', ')})`);
  let result;
  try {
    result = JSON.parse(T.sql(resetSql({ runId, uids, scopeFp: manifest.scope.scope_fp, expected: manifest.fingerprint, audit, simulateFailure: has('--simulate-failure') })));
  } catch (e) {
    if (!(e instanceof SqlError)) throw e;
    const code = (e.message.match(/F75_[A-Z_]+/) ?? ['error'])[0];
    console.log(`  base: ABORTADA sin cambios (${code})${code === 'error' ? ` · ${e.message.slice(0, 300)}` : ''}`);
    process.exit(code === 'F75_SIMULATED_FAILURE' ? 3 : 1);
  }
  if (result.status === 'ALREADY_APPLIED') console.log('  base: la corrida ya estaba aplicada (no se repite).');
  else console.log(`  base: APLICADA · ${fmt(areaTotals(result.deleted))} · perfiles recreados ${result.profiles_recreated} · sesiones revocadas ${result.sessions_revoked} · objetos pendientes ${result.storage_pending.length}`);
  if (has('--stop-before-storage')) { console.log('  Storage: NO tocado (--stop-before-storage: simulación de interrupción tras confirmar la base).'); process.exit(4); }
  const removed = await removeObjects(manifest.storage);
  const st = storageStatus(uids, manifest.storage);
  if (st.remaining_expected !== 0) fail(`quedan ${st.remaining_expected} objetos del respaldo sin borrar; repetir la misma orden.`);
  T.sql(auditStorageSql({ runId, uids, event: AUDIT.storage, count: manifest.storage.length }));
  console.log(`  Storage: ${removed} objetos borrados ahora · del respaldo quedan 0${st.other_target_objects ? ` · AVISO: ${st.other_target_objects} objetos posteriores al respaldo (no se tocan)` : ''}`);
  const { ok } = printCheck(manifest, uids, { expectFresh: true });
  process.exit(ok ? 0 : 1);
}

// ---------- check ----------
async function check() {
  const dir = resolve(need('--backup'));
  const { manifest, uids } = loadBackup(dir);
  console.log(`COMPROBACIÓN ${T.name} · ${uids.length} atletas (${manifest.scope.labels.join(', ')})`);
  const { ck, ok } = printCheck(manifest, uids, { expectFresh: !has('--expect-restored') });
  if (has('--expect-restored')) {
    const same = JSON.stringify(ck.fingerprint) === JSON.stringify(manifest.fingerprint);
    console.log(`  huella de datos = respaldo (filas + perfiles + Storage): ${same ? 'sí' : 'NO'}`);
    process.exit(ok && same ? 0 : 1);
  }
  console.log(`  auditoría: ${(ck.audit ?? []).map((a) => `${a.event}:${a.run_id}`).join(', ') || '—'}`);
  process.exit(ok ? 0 : 1);
}

// ---------- restore ----------
async function restore() {
  const dir = resolve(need('--backup'));
  const { manifest, uids, manifestSha } = loadBackup(dir);
  requireConfirm(manifest);
  const runId = need('--run-id');
  assertCatalog();
  console.log(`RESTAURACIÓN ${T.name} · corrida ${runId} · ${uids.length} atletas (${manifest.scope.labels.join(', ')})`);
  // 1) Objetos: se re-suben los que falten (idempotente; si existe uno con el mismo nombre debe tener los mismos bytes).
  let uploaded = 0;
  for (const o of manifest.storage) {
    const bytes = readFileSync(join(dir, ...o.file.split('/')));
    if (sha256(bytes) !== o.sha256) fail('objeto del respaldo alterado.');
    const { error } = await admin.storage.from(o.bucket).upload(o.name, bytes, {
      contentType: o.metadata?.mimetype ?? 'application/octet-stream', cacheControl: String(o.metadata?.cacheControl ?? '3600').replace(/^max-age=/, ''), upsert: false,
    });
    if (error) {
      if (!/exists|duplicate/i.test(error.message)) fail(`no se pudo subir un objeto a ${o.bucket}: ${error.message}`);
      const { data } = await admin.storage.from(o.bucket).download(o.name);
      if (!data || sha256(Buffer.from(await data.arrayBuffer())) !== o.sha256) fail(`ya existe un objeto distinto con el mismo nombre en ${o.bucket}.`);
    } else uploaded += 1;
  }
  // 2) Filas: una transacción.
  const columns = JSON.parse(T.sql(COLUMNS_SQL));
  const rowsText = rowsObjectText(Object.fromEntries([PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)].map((t) => [t, readFileSync(join(dir, 'rows', `${t}.json`), 'utf8')])));
  const audit = { tool: TOOL, tool_commit: toolCommit(), target: T.name, backup_manifest_sha256: manifestSha };
  let result;
  try {
    result = JSON.parse(T.sql(restoreSql({ runId, uids, rowsText, expected: manifest.fingerprint, columns, audit })));
  } catch (e) {
    if (!(e instanceof SqlError)) throw e;
    console.log(`  base: ABORTADA sin cambios (${(e.message.match(/F75_[A-Z_]+/) ?? ['error'])[0]}) · ${e.message.slice(0, 400)}`);
    process.exit(1);
  }
  if (result.status === 'ALREADY_APPLIED') console.log('  base: la restauración ya estaba aplicada.');
  else console.log(`  base: RESTAURADA · ${fmt(areaTotals(result.inserted))} · perfiles ${uids.length}`);
  // 3) Propietario y metadatos de usuario de los objetos (la API los sube como servicio).
  const owners = JSON.parse(T.sql(storageOwnersSql(manifest.storage)));
  T.sql(auditStorageSql({ runId, uids, event: AUDIT.restoreStorage, count: manifest.storage.length }));
  console.log(`  Storage: ${uploaded} objetos subidos ahora · propietario restaurado en ${owners.updated}/${manifest.storage.length}`);
  const ck = JSON.parse(T.sql(checkSql(uids)));
  const same = JSON.stringify(ck.fingerprint) === JSON.stringify(manifest.fingerprint);
  const credsSame = JSON.stringify(ck.credentials) === JSON.stringify(manifest.credentials);
  console.log(`  huella de datos = respaldo (filas + perfiles + Storage): ${same ? 'sí' : 'NO'} · credenciales idénticas: ${credsSame ? 'sí' : 'NO'}`);
  process.exit(same && credsSame ? 0 : 1);
}

const COMMANDS = { inventory, backup, reset, check, restore };
if (!COMMANDS[command]) fail(`orden desconocida: ${command ?? '(ninguna)'} (${Object.keys(COMMANDS).join(', ')}).`);
await COMMANDS[command]();

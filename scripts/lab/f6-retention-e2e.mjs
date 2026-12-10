// F6.1 · Prueba de extremo a extremo de genesis-meal-evidence-retention en el laboratorio Docker genesis-f6:
// Edge Runtime real (supabase functions serve), API de Storage real y RPC real, solo con cuentas y objetos sintéticos.
//   1) npx supabase functions serve genesis-meal-evidence-retention --workdir .lab/f6lab   (otra terminal)
//   2) GENESIS_LAB=genesis-f6 node scripts/lab/f6-retention-e2e.mjs
// Crea un coach y dos atletas Élite (f0-f6e2e-*@example.test; uno pasa a dominio no sintético), sube 7 objetos, envejece
// las fechas en la base local, invoca la función y comprueba Storage + SQL. Al final borra todo lo que creó (también si falla).
// Nunca imprime claves ni rutas de objetos.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { F0_LAB, REPO, assertLocalTarget, fail, queryLocal, psqlLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f6') fail('solo para el laboratorio genesis-f6 (GENESIS_LAB=genesis-f6).');
assertLocalTarget();

const TAG = `f6e2e${Date.now().toString(36)}`;
const env = (() => {
  const r = spawnSync(`npx --no-install supabase status -o env --workdir ${F0_LAB.workdir}`, { cwd: REPO, encoding: 'utf8', shell: true });
  if (r.status !== 0) fail('supabase status falló.');
  const out = {};
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  if (out.API_URL !== `http://127.0.0.1:${F0_LAB.api}`) fail('API local inesperada.');
  for (const key of ['SECRET_KEY', 'SERVICE_ROLE_KEY', 'ANON_KEY', 'PUBLISHABLE_KEY']) if (!out[key]) fail(`falta ${key} en el estado local.`);
  return out;
})();
const FN = `${env.API_URL}/functions/v1/genesis-meal-evidence-retention`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${ok ? '' : ` → ${String(detail).slice(0, 200)}`}`);
};
const sql = (text) => queryLocal(text.replace(/\s+/g, ' '));
const one = (text) => sql(text)[0]?.[0] ?? null;

async function call(body, key = env.SECRET_KEY, method = 'POST') {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.apikey = key;
  const response = await fetch(FN, { method, headers, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  let json = null;
  try { json = await response.json(); } catch { /* sin cuerpo JSON */ }
  return { status: response.status, json };
}

async function upload(path) {
  const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x1a, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x0d, 0, 0, 0, 0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]);
  const response = await fetch(`${env.API_URL}/storage/v1/object/athlete_evidence/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, apikey: env.SERVICE_ROLE_KEY, 'Content-Type': 'image/webp', 'x-upsert': 'true' },
    body: bytes,
  });
  if (!response.ok) throw new Error(`subida sintética falló (${response.status})`);
}

async function removeObjects(paths) {
  if (!paths.length) return;
  await fetch(`${env.API_URL}/storage/v1/object/athlete_evidence`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`, apikey: env.SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
}

const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
let ids = null;
const paths = {};

async function main() {
  console.log(`F6.1 · retención de extremo a extremo en ${F0_LAB.id} (Edge Runtime + Storage + RPC reales; datos sintéticos)`);
  const ping = await call({ mode: 'DRY_RUN' }).catch(() => null);
  if (!ping) fail('la función no responde: arranca «npx supabase functions serve genesis-meal-evidence-retention --workdir .lab/f6lab».');

  // --- cuentas sintéticas (se confirman: la limpieza final las borra)
  const setup = psqlLocal(`begin;
${harness}
do $$
declare ce uuid; a1 uuid; a2 uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a1');
  a2 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a2');
  perform pg_temp.f0_seat(a1); perform pg_temp.f0_seat(a2);
  -- a2 deja de ser sintética para comprobar que EXECUTE_SYNTHETIC no la toca.
  update auth.users set email = replace(email, '@example.test', '@genesis-real.invalid') where id = pg_temp.f0_athlete_uid(a2);
  create table if not exists pg_temp.f6e2e_ids (k text primary key, v uuid);
  insert into pg_temp.f6e2e_ids values ('coach', ce), ('a1', a1), ('a2', a2), ('a1u', pg_temp.f0_athlete_uid(a1)), ('a2u', pg_temp.f0_athlete_uid(a2));
end $$;
select k || '=' || v from pg_temp.f6e2e_ids order by k;
commit;`, { single: false });
  if (setup.status !== 0) throw new Error(`alta sintética falló: ${setup.stderr.slice(0, 300)}`);
  ids = Object.fromEntries(setup.stdout.split('\n').filter((l) => l.includes('=')).map((l) => l.trim().split('=')));
  if (!ids.a1 || !ids.a2 || !ids.coach) throw new Error('no se obtuvieron los identificadores sintéticos.');

  Object.assign(paths, {
    // Formato vigente de F3 (carpeta de fecha) y formato anterior a F3 (plano): los dos se reconocen.
    expired: `${ids.a1}/daily_meals/2026-12-02/desayuno_${TAG}-expired.webp`,
    reviewed: `${ids.a1}/daily_meals/2026-12-04/almuerzo_${TAG}-reviewed.webp`,
    fresh: `${ids.a1}/daily_meals/${TAG}-fresh.webp`,
    progress: `${ids.a1}/week_1/${TAG}-progress.webp`,
    onboarding: `${ids.a1}/week_0/${TAG}-front.webp`,
    ambiguous: `${ids.a1}/daily_meals/legacy/${TAG}-ambiguous.webp`,
    real: `${ids.a2}/daily_meals/${TAG}-real.webp`,
  });
  for (const path of Object.values(paths)) await upload(path);
  check('X.01', 'Siete objetos sintéticos subidos con la API de Storage', Number(one(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name like '%${TAG}%'`)) === 7);

  // --- envejecer fechas (solo laboratorio) y revisar una foto por la RPC real del coach Élite
  const aged = psqlLocal(`begin;
${harness}
do $$
begin
  update storage.objects set created_at = now() - interval '73 hours' where bucket_id = 'athlete_evidence'
    and name in ('${paths.expired}', '${paths.progress}', '${paths.onboarding}', '${paths.ambiguous}', '${paths.real}');
  update storage.objects set created_at = now() - interval '30 hours' where bucket_id = 'athlete_evidence' and name = '${paths.reviewed}';
  perform pg_temp.f0_daily_log_fixture('${ids.a1u}'::uuid, current_date - 1, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(jsonb_build_object('key', 'meal:e2e:m1', 'status', 'REALIZADO', 'photo_path', '${paths.reviewed}'))));
  if pg_temp.f0_as('${ids.coach}'::uuid, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', '${ids.a1}', '${paths.reviewed}')) not like 'OK:%' then
    raise exception 'F6E2E_REVIEW_FAILED';
  end if;
  update private.meal_evidence_lifecycle set reviewed_at = now() - interval '25 hours' where object_path = '${paths.reviewed}';
end $$;
commit;`, { single: false });
  if (aged.status !== 0) throw new Error(`preparación de fechas falló: ${aged.stderr.slice(0, 300)}`);
  check('X.02', 'Revisión del coach Élite por la RPC real; fechas envejecidas solo en el laboratorio', one(`select count(*) from private.meal_evidence_lifecycle where object_path = '${paths.reviewed}' and reviewed_at is not null`) === '1');

  // --- autenticación del servidor
  const noKey = await call({ mode: 'DRY_RUN' }, null);
  const anon = await call({ mode: 'DRY_RUN' }, env.ANON_KEY);
  const pub = await call({ mode: 'DRY_RUN' }, env.PUBLISHABLE_KEY);
  check('X.03', 'Sin clave, con la clave anónima o con la publicable: 401 y sin datos', [noKey, anon, pub].every((r) => r.status === 401 && !JSON.stringify(r.json ?? {}).includes('daily_meals')),
    [noKey.status, anon.status, pub.status].join(','));
  const get = await call(null, env.SECRET_KEY, 'GET');
  check('X.04', 'Clave secreta con GET: 405', get.status === 405, get.status);
  const bad = await Promise.all([call({ mode: 'PURGE' }), call({ mode: 'EXECUTE_SYNTHETIC', limit: 51 }), call({ mode: 'DRY_RUN', path: paths.expired })]);
  check('X.05', 'Cuerpo inválido (modo, límite > 50, campos extra): 400', bad.every((r) => r.status === 400 && r.json?.code === 'RETENTION_REQUEST_INVALID'), bad.map((r) => r.status).join(','));

  // --- simulación
  const before = Number(one(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name like '%${TAG}%'`));
  const dry = await call({ mode: 'DRY_RUN', limit: 50 });
  const after = Number(one(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name like '%${TAG}%'`));
  check('X.06', 'DRY_RUN: 200, política f6-docker-72h-24h con ejecución desactivada, candidatos y ambiguas contadas, nada borrado',
    dry.status === 200 && dry.json?.policyVersion === 'f6-docker-72h-24h' && dry.json?.executeEnabled === false
      && dry.json?.candidates >= 3 && dry.json?.ambiguous >= 1 && before === 7 && after === 7 && !JSON.stringify(dry.json).includes('daily_meals'),
    JSON.stringify(dry.json));

  // --- ejecución real bloqueada por la política
  const exec = await call({ mode: 'EXECUTE', limit: 50 });
  check('X.07', 'EXECUTE con la política desactivada: 409 RETENTION_EXECUTION_DISABLED y nada borrado',
    exec.status === 409 && exec.json?.code === 'RETENTION_EXECUTION_DISABLED'
      && Number(one(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name like '%${TAG}%'`)) === 7, `${exec.status} ${JSON.stringify(exec.json)}`);

  // --- borrado real de objetos sintéticos
  const run = await call({ mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  const present = (path) => one(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name = '${path}'`) === '1';
  check('X.08', 'EXECUTE_SYNTHETIC: 200, dos reclamadas, borradas por Storage y archivadas (vencida y revisada)', run.status === 200 && run.json?.claimed === 2
    && run.json?.counts?.deleted === 2 && run.json?.counts?.failed === 0 && JSON.stringify(run.json?.results) === '["ARCHIVED","ARCHIVED"]', `${run.status} ${JSON.stringify(run.json)}`);
  check('X.09', 'Storage: vencida y revisada ya no existen; reciente, progreso, alta, ambigua y no sintética intactas',
    !present(paths.expired) && !present(paths.reviewed) && present(paths.fresh) && present(paths.progress) && present(paths.onboarding)
      && present(paths.ambiguous) && present(paths.real));
  const states = Object.fromEntries(sql(`select object_path, state || ':' || coalesce(archive_reason, '-') from private.meal_evidence_lifecycle where object_path like '%${TAG}%'`));
  check('X.10', 'SQL: EXPIRED y REVIEWED archivadas; la no sintética sigue activa', states[paths.expired] === 'ARCHIVED:EXPIRED'
    && states[paths.reviewed] === 'ARCHIVED:REVIEWED' && (states[paths.real] ?? 'ACTIVE:-') === 'ACTIVE:-', JSON.stringify(Object.values(states)));
  const status = psqlLocal(`begin;
${harness}
select pg_temp.f0_as('${ids.a1u}'::uuid, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', '${ids.a1}',
  array['${paths.expired}', '${paths.reviewed}', '${paths.fresh}']));
rollback;`, { single: false });
  const statusJson = JSON.parse(status.stdout.trim().split('\n').pop().replace(/^OK:/, '') || '{}');
  check('X.11', 'Estado visible para la atleta: ARCHIVED_EXPIRED, ARCHIVED_REVIEWED y ACTIVE (sin imagen rota)',
    statusJson[paths.expired]?.state === 'ARCHIVED_EXPIRED' && statusJson[paths.reviewed]?.state === 'ARCHIVED_REVIEWED' && statusJson[paths.fresh]?.state === 'ACTIVE',
    status.stderr.slice(0, 200));

  // --- idempotencia
  const again = await call({ mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  check('X.12', 'Segunda pasada: nada que reclamar y Storage sin cambios', again.status === 200 && again.json?.claimed === 0
    && present(paths.fresh) && present(paths.real), JSON.stringify(again.json));
  const runs = sql(`select mode, coalesce(claimed, 0), finished_at is not null from private.meal_evidence_purge_runs order by started_at desc limit 3`);
  check('X.13', 'Ejecuciones registradas con recuentos y cierre (sin rutas en el registro)', runs.length === 3 && runs.every((r) => r[2] === 't'), JSON.stringify(runs));
}

async function cleanup() {
  const created = Object.values(paths);
  await removeObjects(created).catch(() => {});
  if (!ids) return;
  const users = [ids.coach, ids.a1u, ids.a2u].filter(Boolean).map((id) => `'${id}'`).join(', ');
  const r = psqlLocal(`begin;
select set_config('storage.allow_delete_query', 'true', true);
delete from private.meal_evidence_lifecycle where object_path like '%${TAG}%';
delete from private.meal_evidence_purge_runs where started_at > now() - interval '1 hour';
delete from public.daily_logs where user_id in (${users});
delete from auth.users where id in (${users});
commit;`, { single: false });
  const left = one(`select (select count(*) from storage.objects where name like '%${TAG}%') + (select count(*) from auth.users where email like '%${TAG}%')`);
  console.log(r.status === 0 && left === '0' ? `  Limpieza: objetos, filas y cuentas ${TAG} eliminados (quedan 0).` : `  Limpieza incompleta (${left ?? '?'}): ${r.stderr.slice(0, 200)}`);
}

try {
  await main();
} catch (error) {
  check('X.ERR', 'La prueba terminó sin excepción', false, error?.message);
} finally {
  await cleanup();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`F6.1 E2E · ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
process.exit(failed ? 1 : 0);

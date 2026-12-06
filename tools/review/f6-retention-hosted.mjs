// F6.1 · Aceptación ALOJADA de genesis-meal-evidence-retention en genesis-f5-review (tmavvpogmyhecocmhrtz), función desplegada.
//   node tools/review/with-review-keys.mjs --with-secret tools/review/f6-retention-hosted.mjs
// Mismo guion que la prueba del laboratorio (scripts/lab/f6-retention-e2e.mjs), contra la función, Storage y la RPC alojados:
//   - cuentas QA creadas para esta corrida (coach Élite y dos atletas Élite; la segunda pasa a un dominio no sintético) y
//     7 fotos SINTÉTICAS subidas para esta corrida; solo sus fechas se envejecen (72 h / 30 h) para que venzan;
//   - GUARDA antes de borrar: la lista de candidatas sintéticas vencidas (PLAN sin reclamar, revertido) debe ser EXACTAMENTE
//     las dos fotos de esta corrida (recuento y md5 de las rutas). Si hay cualquier otra, se detiene sin borrar nada;
//   - EXECUTE sigue bloqueado (409) y la política queda como estaba (execute_enabled = false; sin cron).
// Al final borra todo lo de la corrida y comprueba que la base es idéntica a la de antes (instantánea completa).
// Nunca imprime claves ni rutas de objetos.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BUCKET, REPO, RETENTION_URL, adminClient, cleanupRun, createAccounts, diffSnapshots, exec, one, probe, reviewHarness,
  reviewKeys, rows, snapshot,
} from './f6-review-common.mjs';

const keys = reviewKeys({ secret: true });
const admin = adminClient(keys.adminKey);
const TAG = `f6rh${Date.now().toString(36)}`;
const OUT = resolve(REPO, '.lab/f6/accept');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${ok ? '' : ` → ${String(detail).slice(0, 240)}`}`);
};

async function call(body, key = keys.secretKey, method = 'POST') {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.apikey = key;
  const response = await fetch(RETENTION_URL, { method, headers, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  let json = null;
  try { json = await response.json(); } catch { /* sin cuerpo JSON */ }
  return { status: response.status, json };
}

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x1a, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0x0d, 0, 0, 0, 0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]);
async function upload(path) {
  const { error } = await admin.storage.from(BUCKET).upload(path, WEBP, { contentType: 'image/webp', upsert: false });
  if (error) throw new Error(`subida sintética falló (${error.statusCode ?? error.message})`);
}

const created = [];
const ids = {};
const paths = {};
let before = null;
let runStart = null;
const count = (where) => Number(one(`select count(*) from storage.objects where bucket_id = '${BUCKET}' and ${where}`));

async function main() {
  console.log(`F6.1 · aceptación alojada de la retención en genesis-f5-review (función desplegada; corrida ${TAG})`);
  if (Number(one("select count(*) from auth.users where email like 'f0-f6rh%'")) !== 0) throw new Error('quedan cuentas f0-f6rh* de otra corrida');
  const policy = one('select version || \':\' || execute_enabled from private.meal_evidence_policy where active');
  if (policy !== 'f6-docker-72h-24h:false') throw new Error(`política inesperada antes de empezar: ${policy}`);
  before = snapshot();

  // --- cuentas QA de esta corrida
  const { users } = await createAccounts(admin, TAG, [
    { key: 'coach', type: 'COACH' }, { key: 'a1', type: 'ATHLETE' }, { key: 'a2', type: 'ATHLETE' },
  ], created);
  exec(`begin;
${reviewHarness}
do $setup$
declare ce uuid; a1 uuid; a2 uuid;
begin
  ce := pg_temp.f0_coach('ELITE', '${TAG}-coach');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a1');
  a2 := pg_temp.f0_athlete(ce, 'ELITE', '${TAG}-a2');
  perform pg_temp.f0_seat(a1); perform pg_temp.f0_seat(a2);
  -- a2 deja de ser sintética para comprobar que EXECUTE_SYNTHETIC no la toca.
  update auth.users set email = replace(email, '@example.test', '@genesis-real.invalid') where id = pg_temp.f0_athlete_uid(a2);
end $setup$;
commit;`);
  Object.assign(ids, Object.fromEntries(rows(`select case user_id when '${users.a1.id}' then 'a1' else 'a2' end as c1, id as c2 from public.athletes_profile
    where user_id in ('${users.a1.id}', '${users.a2.id}')`)));
  Object.assign(ids, { coach: users.coach.id, a1u: users.a1.id, a2u: users.a2.id });
  if (!ids.a1 || !ids.a2) throw new Error('no se obtuvieron los perfiles de atleta QA.');

  Object.assign(paths, {
    expired: `${ids.a1}/daily_meals/2026-12-02/desayuno_${TAG}-expired.webp`,
    reviewed: `${ids.a1}/daily_meals/2026-12-04/almuerzo_${TAG}-reviewed.webp`,
    fresh: `${ids.a1}/daily_meals/${TAG}-fresh.webp`,
    progress: `${ids.a1}/week_1/${TAG}-progress.webp`,
    onboarding: `${ids.a1}/week_0/${TAG}-front.webp`,
    ambiguous: `${ids.a1}/daily_meals/legacy/${TAG}-ambiguous.webp`,
    real: `${ids.a2}/daily_meals/${TAG}-real.webp`,
  });
  for (const path of Object.values(paths)) await upload(path);
  check('X.01', 'Siete objetos sintéticos de esta corrida subidos con la API de Storage', count(`name like '%${TAG}%'`) === 7);

  // --- envejecer SOLO las fechas de estos objetos y revisar una foto por la RPC real del coach Élite
  exec(`begin;
${reviewHarness}
do $aged$
begin
  update storage.objects set created_at = now() - interval '73 hours' where bucket_id = '${BUCKET}'
    and name in ('${paths.expired}', '${paths.progress}', '${paths.onboarding}', '${paths.ambiguous}', '${paths.real}');
  update storage.objects set created_at = now() - interval '30 hours' where bucket_id = '${BUCKET}' and name = '${paths.reviewed}';
  perform pg_temp.f0_daily_log_fixture('${ids.a1u}'::uuid, current_date - 1, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(jsonb_build_object('key', 'meal:e2e:m1', 'status', 'REALIZADO', 'photo_path', '${paths.reviewed}'))));
  if pg_temp.f0_as('${ids.coach}'::uuid, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', '${ids.a1}', '${paths.reviewed}')) not like 'OK:%' then
    raise exception 'F6RH_REVIEW_FAILED';
  end if;
  update private.meal_evidence_lifecycle set reviewed_at = now() - interval '25 hours' where object_path = '${paths.reviewed}';
end $aged$;
commit;`);
  check('X.02', 'Revisión del coach Élite por la RPC real; fechas envejecidas solo en los objetos de esta corrida',
    one(`select count(*) from private.meal_evidence_lifecycle where object_path = '${paths.reviewed}' and reviewed_at is not null`) === '1');
  runStart = one('select now()::text');

  // --- autenticación del servidor
  const noKey = await call({ mode: 'DRY_RUN' }, null);
  const anon = await call({ mode: 'DRY_RUN' }, keys.anonKey);
  const pub = await call({ mode: 'DRY_RUN' }, keys.publicKey);
  check('X.03', 'Sin clave, con la clave anónima o con la publicable: 401 y sin datos',
    [noKey, anon, pub].every((r) => r.status === 401 && !JSON.stringify(r.json ?? {}).includes('daily_meals')), [noKey.status, anon.status, pub.status].join(','));
  const get = await call(null, keys.secretKey, 'GET');
  check('X.04', 'Clave secreta con GET: 405', get.status === 405, get.status);
  const bad = [];
  for (const body of [{ mode: 'PURGE' }, { mode: 'EXECUTE_SYNTHETIC', limit: 51 }, { mode: 'DRY_RUN', path: paths.expired }]) bad.push(await call(body));
  check('X.05', 'Cuerpo inválido (modo, límite > 50, campos extra): 400', bad.every((r) => r.status === 400 && r.json?.code === 'RETENTION_REQUEST_INVALID'), bad.map((r) => r.status).join(','));

  // --- simulación
  const mine = `name like '%${TAG}%'`;
  const n0 = count(mine);
  const dry = await call({ mode: 'DRY_RUN', limit: 50 });
  const n1 = count(mine);
  check('X.06', 'DRY_RUN: 200, política f6-docker-72h-24h con ejecución desactivada, candidatas y ambiguas contadas, nada borrado',
    dry.status === 200 && dry.json?.policyVersion === 'f6-docker-72h-24h' && dry.json?.executeEnabled === false
      && dry.json?.candidates >= 3 && dry.json?.ambiguous >= 1 && n0 === 7 && n1 === 7 && !JSON.stringify(dry.json).includes('daily_meals'),
    `${dry.status} candidatas ${dry.json?.candidates} ambiguas ${dry.json?.ambiguous} objetos ${n0}/${n1}`);

  // --- ejecución real bloqueada por la política
  const execReal = await call({ mode: 'EXECUTE', limit: 50 });
  check('X.07', 'EXECUTE con la política desactivada: 409 RETENTION_EXECUTION_DISABLED y nada borrado',
    execReal.status === 409 && execReal.json?.code === 'RETENTION_EXECUTION_DISABLED' && count(mine) === 7, `${execReal.status} ${execReal.json?.code ?? ''}`);

  // --- GUARDA: las candidatas sintéticas vencidas son exactamente las dos fotos de esta corrida
  const expected = [paths.expired, paths.reviewed].sort();
  const guard = probe(`do $guard$
declare v jsonb; n integer; h text;
begin
  v := public.genesis_meal_evidence_purge('PLAN', jsonb_build_object('mode', 'EXECUTE_SYNTHETIC', 'limit', 50));
  select count(*), md5(coalesce(string_agg(c ->> 'path', ',' order by (c ->> 'path') collate "C"), '')) into n, h
  from jsonb_array_elements(v -> 'candidates') c;
  raise exception 'F6GUARD:%|%:F6GUARD', n, h;
end $guard$;`, 'F6GUARD');
  const expectedGuard = `2|${createHash('md5').update(expected.join(',')).digest('hex')}`;
  check('G.01', 'Guarda: las candidatas sintéticas vencidas son exactamente las 2 fotos de esta corrida (nada ajeno)', guard === expectedGuard,
    `candidatas sintéticas ${guard.split('|')[0]} (esperadas 2; md5 ${guard === expectedGuard ? 'igual' : 'distinto'})`);
  if (guard !== expectedGuard) throw new Error('GUARDA: hay candidatas sintéticas ajenas a esta corrida; no se ejecuta EXECUTE_SYNTHETIC.');

  // --- borrado real de los objetos sintéticos de esta corrida
  const run = await call({ mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  const present = (path) => count(`name = '${path}'`) === 1;
  check('X.08', 'EXECUTE_SYNTHETIC: 200, dos reclamadas, borradas por Storage y archivadas (vencida y revisada)', run.status === 200 && run.json?.claimed === 2
    && run.json?.counts?.deleted === 2 && run.json?.counts?.failed === 0 && JSON.stringify(run.json?.results) === '["ARCHIVED","ARCHIVED"]',
    `${run.status} reclamadas ${run.json?.claimed} ${JSON.stringify(run.json?.counts ?? {})} ${JSON.stringify(run.json?.results ?? [])}`);
  check('X.09', 'Storage: vencida y revisada ya no existen; reciente, progreso, alta, ambigua y no sintética intactas',
    !present(paths.expired) && !present(paths.reviewed) && present(paths.fresh) && present(paths.progress) && present(paths.onboarding)
      && present(paths.ambiguous) && present(paths.real));
  const states = Object.fromEntries(rows(`select object_path as c1, state || ':' || coalesce(archive_reason, '-') as c2
    from private.meal_evidence_lifecycle where object_path like '%${TAG}%'`));
  const observed = [states[paths.expired], states[paths.reviewed], states[paths.real] ?? 'ACTIVE:-'];
  check('X.10', 'SQL: EXPIRED y REVIEWED archivadas; la no sintética sigue activa',
    JSON.stringify(observed) === JSON.stringify(['ARCHIVED:EXPIRED', 'ARCHIVED:REVIEWED', 'ACTIVE:-']), `vencida/revisada/no sintética: ${observed.join(', ')}`);
  const visible = probe(`begin;
${reviewHarness}
do $status$
declare v jsonb; out text;
begin
  out := pg_temp.f0_as('${ids.a1u}'::uuid, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', '${ids.a1}',
    array['${paths.expired}', '${paths.reviewed}', '${paths.fresh}']));
  v := nullif(regexp_replace(out, '^OK:', ''), '')::jsonb;
  raise exception 'F6STATUS:%|%|%:F6STATUS', v -> '${paths.expired}' ->> 'state', v -> '${paths.reviewed}' ->> 'state', v -> '${paths.fresh}' ->> 'state';
end $status$;`, 'F6STATUS');
  check('X.11', 'Estado visible para la atleta: ARCHIVED_EXPIRED, ARCHIVED_REVIEWED y ACTIVE (sin imagen rota)',
    visible === 'ARCHIVED_EXPIRED|ARCHIVED_REVIEWED|ACTIVE', visible);

  // --- idempotencia
  const again = await call({ mode: 'EXECUTE_SYNTHETIC', limit: 50 });
  check('X.12', 'Segunda pasada: nada que reclamar y Storage sin cambios', again.status === 200 && again.json?.claimed === 0
    && present(paths.fresh) && present(paths.real) && count(mine) === 5, `${again.status} reclamadas ${again.json?.claimed}`);
  const runs = rows(`select mode as c1, coalesce(claimed, 0)::text as c2, (finished_at is not null)::text as c3 from private.meal_evidence_purge_runs
    where started_at >= '${runStart}'::timestamptz order by started_at`);
  const pathColumns = one(`select count(*) from information_schema.columns where table_schema = 'private' and table_name = 'meal_evidence_purge_runs'
    and (column_name like '%path%' or column_name like '%object%')`);
  check('X.13', 'Ejecuciones registradas con recuentos y cierre (DRY_RUN, sintética 2, sintética 0; sin rutas en el registro)',
    JSON.stringify(runs) === JSON.stringify([['DRY_RUN', '0', 'true'], ['EXECUTE_SYNTHETIC', '2', 'true'], ['EXECUTE_SYNTHETIC', '0', 'true']]) && pathColumns === '0',
    `${JSON.stringify(runs)} · columnas con rutas ${pathColumns}`);
  const after = one('select version || \':\' || execute_enabled from private.meal_evidence_policy where active');
  const cron = one("select count(*) from cron.job where command ilike '%meal-evidence%' or command ilike '%meal_evidence%' or jobname ilike '%retention%'");
  check('X.14', 'Tras la prueba: política igual (ejecución desactivada) y ningún cron de retención', after === 'f6-docker-72h-24h:false' && cron === '0', `${after} · cron ${cron}`);
}

async function cleanup() {
  if (!before) return;
  const failures = await cleanupRun(admin, {
    userIds: created, athleteIds: [ids.a1, ids.a2].filter(Boolean), paths: Object.values(paths), runStart,
  }).catch((error) => [error.message]);
  const diffs = diffSnapshots(before, snapshot());
  const left = one(`select (select count(*) from storage.objects where name like '%${TAG}%') + (select count(*) from auth.users where email like 'f0-${TAG}%')`);
  check('CLEAN', 'Limpieza: objetos, filas y cuentas de la corrida borrados; base idéntica a la de antes (instantánea completa)',
    failures.length === 0 && diffs.length === 0 && left === '0', `${failures.join(' | ')} · tablas distintas: ${diffs.join(', ') || 'ninguna'} · restos ${left}`);
}

let fatal = null;
try {
  await main();
} catch (error) {
  fatal = error?.message ?? String(error);
  check('X.ERR', 'La prueba terminó sin excepción', false, fatal);
} finally {
  await cleanup().catch((error) => check('CLEAN', 'Limpieza', false, error.message));
}
const failed = results.filter((r) => !r.ok).length;
writeFileSync(resolve(OUT, 'retention-hosted.json'), `${JSON.stringify({ at: new Date().toISOString(), tag: TAG, results, fatal }, null, 2)}\n`);
console.log(`F6.1 alojada · ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
process.exit(failed ? 1 : 0);

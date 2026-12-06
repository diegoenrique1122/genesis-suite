// F6 · Ciclo de las tres migraciones de F6 en Docker (genesis-f6): aplicar, revertir y reaplicar, sin datos y con datos F6.
//   GENESIS_LAB=genesis-f6 node scripts/lab/f6-migration-cycle.mjs
// Escenario A (sin datos F6): orden obligatorio (F6.2 sin F6.1 y F6.3 sin F6.2 se niegan), aplicar dos veces se niega,
// revertir fuera de orden se niega, revertir devuelve la huella EXACTA de la base, revertir dos veces se niega y reaplicar
// devuelve la misma huella que la primera aplicación. Ni las migraciones ni las reversiones cambian datos existentes.
// Escenario B (con datos F6) en UNA transacción que se revierte siempre (arnés de F0, cuentas f0-*@example.test): permiso,
// solicitud, declaración clínica, revisión de una foto de comida, ejecución DRY_RUN, preferencia de correo y métrica; revertir
// conserva cada tabla con filas como private.f6_archive_* (byte a byte, sin acceso de clientes) y no toca Storage ni los
// registros; reaplicar recupera exactamente lo archivado. Termina con F6 aplicada.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f6') fail('el ciclo de F6 se ejecuta en el laboratorio genesis-f6 (GENESIS_LAB=genesis-f6).');
const NAMES = ['20261206010000_genesis_f6_meal_evidence_lifecycle', '20261206020000_genesis_f6_womens_route',
  '20261206030000_genesis_f6_preferences_metrics'];
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIG = NAMES.map((name) => text(`supabase/migrations/${name}.sql`));
const REV = NAMES.map((name) => text(`supabase/rollbacks/${name}.revert.sql`));
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ');
const F6_TABLES = ['meal_evidence_policy', 'meal_evidence_lifecycle', 'meal_evidence_purge_runs', 'womens_performance_permissions',
  'womens_performance_clinical', 'email_preferences', 'email_preference_events', 'pilot_metric_events', 'pilot_nutrition_baselines'];
const DATA_HASH = `select md5(concat_ws('|',
  (select count(*) from auth.users)::text, (select count(*) from public.athletes_profile)::text,
  (select count(*) from public.daily_logs)::text, (select count(*) from storage.objects)::text,
  (select coalesce(md5(string_agg(s.athlete_id::text || s.focus || s.shared_at::text, ',' order by s.athlete_id)), '-') from private.womens_performance_shares s),
  (select coalesce(md5(string_agg(c.athlete_id::text || c.day::text, ',' order by c.athlete_id, c.day)), '-') from private.womens_performance_checkins c)))`;

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const data = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal(`select (to_regclass('private.meal_evidence_policy') is not null)::int
  + (to_regprocedure('public.genesis_womens_performance_route(text)') is not null)::int
  + (to_regclass('private.email_preferences') is not null)::int`.replace(/\s+/g, ' '))[0][0];
const archives = () => Number(queryLocal("select count(*) from pg_tables where schemaname = 'private' and tablename like 'f6\\_archive\\_%'")[0][0]);
const residue = () => Number(queryLocal("select count(*) from auth.users where email like 'f0-%@example.test'")[0][0]);
const inTx = (...parts) => run(`begin;\n${parts.join('\n')}\nrollback;`);

const hashFn = `create function pg_temp.f6b_hash(p_table text) returns text language plpgsql as $h$
declare v text;
begin
  if to_regclass(p_table) is null then return 'absent'; end if;
  execute format('select coalesce(md5(string_agg(x::text, %L order by x::text)), %L) || %L || count(*) from %s x', ',', 'empty', '#', p_table) into v;
  return v;
end $h$;`;

const SCENARIO_B = `${HARNESS}
${hashFn}
create temp table f6b_hash (t text primary key, h text not null) on commit drop;
create temp table f6b_ids (k text primary key, v text not null) on commit drop;
do $f6b$
declare
  ce uuid; aw uuid; awu uuid; out text; path text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f6b-coach');
  aw := pg_temp.f0_athlete(ce, 'ELITE', 'f6b-athlete', 'FEMALE');
  awu := pg_temp.f0_athlete_uid(aw);
  perform pg_temp.f0_seat(aw);
  path := aw::text || '/daily_meals/' || current_date::text || '/cena_' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name, owner_id, metadata, created_at)
  values ('athlete_evidence', path, awu::text, '{"mimetype":"image/webp","size":100}', now() - interval '2 hours');
  perform pg_temp.f0_daily_log_fixture(awu, current_date, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(jsonb_build_object('key', 'meal:b:m1', 'status', 'REALIZADO', 'photo_path', path))));
  insert into f6b_ids values ('aw', aw::text), ('awu', awu::text), ('ce', ce::text), ('path', path);

  out := pg_temp.f0_as(awu, 'select public.genesis_womens_performance_permission(true, true)::text')
    || pg_temp.f0_as(awu, format('select public.genesis_womens_performance_share(%L, true, %L::uuid)::text', 'NUTRITION', gen_random_uuid()))
    || pg_temp.f0_as(awu, 'select public.genesis_womens_performance_clinical(true, null, null, null)::text')
    || pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', aw, path))
    || pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit": 5, "mode": "DRY_RUN"}''::jsonb)::text')
    || pg_temp.f0_as(awu, 'select public.genesis_email_preferences(''SET'', ''{"locale": "es", "text_version": "email-2026-12-v1", "source": "SETTINGS", "changes": [{"category": "ARTICLES_OFFERS", "granted": true}]}''::jsonb)::text')
    || pg_temp.f0_as(awu, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', 1200)::text');
  perform pg_temp.f0_record('B.1', 'Datos F6 creados por las RPC reales: permiso, solicitud, declaración clínica, revisión, DRY_RUN, preferencia y métrica',
    out not like '%ERR:%' and (select count(*) from private.meal_evidence_lifecycle) >= 1
      and (select count(*) from private.womens_performance_permissions where revoked_at is null) >= 1, out);
  insert into f6b_hash select t, pg_temp.f6b_hash('private.' || t) from unnest(array[${F6_TABLES.map((t) => `'${t}'`).join(', ')}]) t;
  insert into f6b_hash select 'shares', pg_temp.f6b_hash('private.womens_performance_shares');
  insert into f6b_hash select 'logs', md5(string_agg(d.habits_data::text, ',' order by d.log_date)) from public.daily_logs d where d.user_id = awu;
end
$f6b$;
${body(REV[2])}
${body(REV[1])}
${body(REV[0])}
do $f6b_reverted$
declare
  awu uuid := (select v::uuid from f6b_ids where k = 'awu');
  path text := (select v from f6b_ids where k = 'path');
  n integer; out text;
begin
  select count(*) into n from f6b_hash h where h.t <> all (array['shares', 'logs']) and h.h not like 'empty#0'
    and pg_temp.f6b_hash('private.f6_archive_' || h.t) = h.h and to_regclass('private.' || h.t) is null;
  perform pg_temp.f0_record('B.2', 'Revertir con datos: cada tabla F6 con filas queda como private.f6_archive_* idéntica (byte a byte); ninguna activa',
    n = (select count(*) from f6b_hash h where h.t <> all (array['shares', 'logs']) and h.h not like 'empty#0') and n >= 7, n::text);
  perform pg_temp.f0_record('B.3', 'Las tablas F6 vacías se eliminan (sin archivo vacío)',
    not exists (select 1 from f6b_hash h where h.h like 'empty#0' and (to_regclass('private.f6_archive_' || h.t) is not null or to_regclass('private.' || h.t) is not null)));
  perform pg_temp.f0_record('B.4', 'Funciones F6 retiradas y RPC de F0 restituidas (share(text, boolean) para authenticated)',
    to_regprocedure('public.genesis_womens_performance_route(text)') is null and to_regprocedure('public.genesis_meal_evidence_status(uuid, text[])') is null
      and to_regprocedure('public.genesis_email_preferences(text, jsonb)') is null and to_regprocedure('public.genesis_pilot_metric(text, integer, text, integer)') is null
      and has_function_privilege('authenticated', 'public.genesis_womens_performance_share(text, boolean)', 'execute'));
  perform pg_temp.f0_record('B.5', 'Storage, registro diario y solicitud compartida intactos (la solicitud conserva sus columnas porque tienen datos)',
    exists (select 1 from storage.objects where bucket_id = 'athlete_evidence' and name = path)
      and (select md5(string_agg(d.habits_data::text, ',' order by d.log_date)) from public.daily_logs d where d.user_id = awu) = (select h from f6b_hash where t = 'logs')
      and pg_temp.f6b_hash('private.womens_performance_shares') = (select h from f6b_hash where t = 'shares'));
  out := pg_temp.f0_as(awu, 'select public.genesis_womens_performance_read(null)::text');
  perform pg_temp.f0_record('B.6', 'Tras revertir, la lectura de F0 sigue funcionando para la atleta', out like 'OK:%"available": true%', left(out, 200));
  out := pg_temp.f0_as(awu, 'select count(*)::text from private.f6_archive_womens_performance_clinical');
  perform pg_temp.f0_record('B.7', 'El archivo no es accesible para clientes (42501)', out like 'ERR:42501%', out);
end
$f6b_reverted$;
${body(MIG[0])}
${body(MIG[1])}
${body(MIG[2])}
do $f6b_reapplied$
declare
  aw uuid := (select v::uuid from f6b_ids where k = 'aw');
  awu uuid := (select v::uuid from f6b_ids where k = 'awu');
  path text := (select v from f6b_ids where k = 'path');
  n integer; out text; j jsonb;
begin
  select count(*) into n from f6b_hash h where h.t <> all (array['shares', 'logs']) and pg_temp.f6b_hash('private.' || h.t) = h.h;
  perform pg_temp.f0_record('B.8', 'Reaplicar recupera exactamente lo archivado (9 tablas con el mismo contenido) y no deja archivos',
    n = 9 and not exists (select 1 from pg_tables where schemaname = 'private' and tablename like 'f6\\_archive\\_%'), n::text);
  out := pg_temp.f0_as(awu, 'select public.genesis_womens_performance_read(null)::text');
  j := nullif(substr(out, 4), '')::jsonb;
  perform pg_temp.f0_record('B.9', 'Tras reaplicar: permiso vigente con resumen, declaración clínica y guarda de revisión profesional',
    j -> 'permission' ->> 'shareSummary' = 'true' and j -> 'clinical' ->> 'pregnancy' = 'true' and j -> 'guard' ->> 'professionalReview' = 'true'
      and j -> 'share' ->> 'focus' = 'NUTRITION', left(out, 300));
  out := pg_temp.f0_as(awu, format('select public.genesis_meal_evidence_status(%L::uuid, array[%L])::text', aw, path));
  perform pg_temp.f0_record('B.10', 'Tras reaplicar: la foto de comida (formato F3) sigue ACTIVE con su revisión',
    (substr(out, 4)::jsonb -> path ->> 'state') = 'ACTIVE' and (substr(out, 4)::jsonb -> path ->> 'reviewedAt') is not null, out);
  out := pg_temp.f0_as(awu, 'select public.genesis_email_preferences(''READ'')::text');
  perform pg_temp.f0_record('B.11', 'Tras reaplicar: la preferencia expresa de artículos y ofertas se conserva',
    (substr(out, 4)::jsonb -> 'preferences' -> 'ARTICLES_OFFERS' ->> 'granted') = 'true', out);
  perform pg_temp.f0_record('B.12', 'Tras reaplicar: la política activa sigue con la ejecución real desactivada',
    (select count(*) from private.meal_evidence_policy where active and not execute_enabled) = 1);
end
$f6b_reapplied$;
${EMIT}`;

let base = null;
let state = null;
let s1 = null;
let s2 = null;
try {
  console.log(`F6 · ciclo de migraciones en Docker ${F0_LAB.id}`);
  // Partir de la base: revertir lo que esté aplicado, en orden inverso.
  for (const [index, probe] of [[2, "to_regclass('private.email_preferences')"], [1, "to_regprocedure('public.genesis_womens_performance_route(text)')"],
    [0, "to_regclass('private.meal_evidence_policy')"]]) {
    if (queryLocal(`select ${probe} is not null`)[0][0] === 't') {
      const r = run(REV[index]);
      if (r.status !== 0) fail(`no se pudo partir de la base (reversión ${NAMES[index]}): ${r.stderr.slice(0, 300)}`);
    }
  }
  if (archives() !== 0) fail('hay tablas private.f6_archive_* en el laboratorio: revísalas antes de ciclar (no se borran automáticamente).');
  base = fingerprint();
  const dataBase = data();
  check('C.1', 'Base sin F6 (ninguna de las tres aplicada, sin archivos) y huella del catálogo tomada', applied() === '0' && archives() === 0);

  let r = inTx(body(MIG[1]));
  check('C.2', 'F6.2 sin F6.1: se niega (GENESIS_F6_WOMENS_REQUIRES_F61) sin cambios', r.status !== 0 && /GENESIS_F6_WOMENS_REQUIRES_F61/.test(r.stderr) && fingerprint() === base, r.stderr);
  r = inTx(body(MIG[0]), body(MIG[2]));
  check('C.3', 'F6.3 sin F6.2: se niega (GENESIS_F6_PREFERENCES_REQUIRES_F62) sin cambios', r.status !== 0 && /GENESIS_F6_PREFERENCES_REQUIRES_F62/.test(r.stderr) && fingerprint() === base, r.stderr);

  r = run(MIG[0]);
  s1 = fingerprint();
  check('C.4', 'Aplicar F6.1: correcto (aserciones internas) y no cambia datos', r.status === 0 && s1 !== base && data() === dataBase, r.stderr);
  r = run(MIG[0]);
  check('C.5', 'Aplicar F6.1 otra vez: se niega (GENESIS_F6_EVIDENCE_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F6_EVIDENCE_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === s1, r.stderr);
  r = run(MIG[1]);
  s2 = fingerprint();
  check('C.6', 'Aplicar F6.2: correcto y no cambia datos', r.status === 0 && s2 !== s1 && data() === dataBase, r.stderr);
  r = run(MIG[1]);
  check('C.6b', 'Aplicar F6.2 otra vez: se niega (GENESIS_F6_WOMENS_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F6_WOMENS_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === s2, r.stderr);
  r = run(MIG[2]);
  state = fingerprint();
  check('C.7', 'Aplicar F6.3: correcto y no cambia datos', r.status === 0 && state !== s2 && data() === dataBase, r.stderr);
  r = run(MIG[2]);
  check('C.8', 'Aplicar F6.3 otra vez: se niega (GENESIS_F6_PREFERENCES_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F6_PREFERENCES_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === state, r.stderr);

  r = inTx(body(REV[0]));
  check('C.9', 'Revertir F6.1 con F6.2 presente: se niega (GENESIS_F6_EVIDENCE_REVERT_ORDER)', r.status !== 0 && /GENESIS_F6_EVIDENCE_REVERT_ORDER/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = inTx(body(REV[1]));
  check('C.10', 'Revertir F6.2 con F6.3 presente: se niega (GENESIS_F6_WOMENS_REVERT_ORDER)', r.status !== 0 && /GENESIS_F6_WOMENS_REVERT_ORDER/.test(r.stderr) && fingerprint() === state, r.stderr);

  r = run(REV[2]);
  check('C.11', 'A · Revertir F6.3 sin datos: huella exacta tras F6.2', r.status === 0 && fingerprint() === s2, r.stderr);
  r = run(REV[1]);
  check('C.12', 'A · Revertir F6.2 sin datos: huella exacta tras F6.1', r.status === 0 && fingerprint() === s1, r.stderr);
  r = run(REV[0]);
  check('C.13', 'A · Revertir F6.1 sin datos: huella EXACTA de la base, sin archivos y sin cambios de datos',
    r.status === 0 && fingerprint() === base && archives() === 0 && data() === dataBase, r.stderr || fingerprint());
  r = run(REV[0]);
  check('C.14', 'Revertir F6.1 otra vez: se niega (GENESIS_F6_EVIDENCE_NOT_APPLIED)', r.status !== 0 && /GENESIS_F6_EVIDENCE_NOT_APPLIED/.test(r.stderr) && fingerprint() === base, r.stderr);

  for (const sql of MIG) {
    r = run(sql);
    if (r.status !== 0) break;
  }
  check('C.15', 'Reaplicar las tres: misma huella que la primera aplicación', r.status === 0 && fingerprint() === state, r.stderr || fingerprint());

  // ---------------------------------------------------------------- escenario B: con datos F6 (transacción aislada)
  const b = psqlLocal(SCENARIO_B, { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  else for (const item of emitted) check(item.id, item.description, item.ok, item.detail);
  check('C.16', 'Tras el escenario B: huella igual a la aplicada, sin archivos y sin cuentas f0-* residuales',
    fingerprint() === state && archives() === 0 && residue() === 0 && data() === dataBase);
} finally {
  const failed = results.filter((item) => !item.ok).length;
  mkdirSync(resolve(REPO, '.lab/f6'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f6/migration-cycle.json'), `${JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id,
    base, afterF61: s1, afterF62: s2, applied: state, results }, null, 2)}\n`);
  console.log(`F6 · ciclo de migraciones: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
  process.exitCode = failed ? 1 : 0;
}

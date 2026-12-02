// F3 · Ciclo aplicar → revertir → reaplicar de 20261202161645_genesis_f3_discipline_today en Docker genesis-f3.
//   GENESIS_LAB=genesis-f3 node scripts/lab/f3-migration-cycle.mjs
// Comprueba, sobre el espejo exacto del catálogo de revisión:
//   - exactitud sin datos de F3 (la reversión devuelve la huella base exacta, «adjust» de F2);
//   - conservación con datos de F3 (la reversión NO borra calendario, contexto, eventos ni registros schema 5; reaplicar los
//     reutiliza intactos y deja la misma huella F3);
//   - idempotencia de las guardas (aplicar dos veces y revertir dos veces se rechazan sin cambios).
// Los datos de prueba (cuentas f0-f3cycle-*@example.test) se retiran siempre al final. Termina con F3 aplicada.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (!['genesis-f3', 'genesis-f4'].includes(F0_LAB.id)) fail('el ciclo de F3 se ejecuta en el laboratorio genesis-f3 (GENESIS_LAB=genesis-f3).');
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261202161645_genesis_f3_discipline_today.sql'), 'utf8');
const REVERT = readFileSync(resolve(REPO, 'supabase/rollbacks/20261202161645_genesis_f3_discipline_today.revert.sql'), 'utf8');
// F3.1 · cierre del camino antiguo de escritura (se aplica sobre F3; se revierte antes que F3).
const MIGRATION2 = readFileSync(resolve(REPO, 'supabase/migrations/20261202181702_genesis_f3_discipline_legacy_write_closure.sql'), 'utf8');
const REVERT2 = readFileSync(resolve(REPO, 'supabase/rollbacks/20261202181702_genesis_f3_discipline_legacy_write_closure.revert.sql'), 'utf8');
const FP = readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ');
export const STATES = {
  base: '166|82|39|46|85877dd9ef75ed0302cbcbab70c34f5f|e0995e2c01eea2db2a1e02e48b615382|2854a1e3d0474a7283a527d2165f615b|e3acb4653e41da9ada6212f090a8eb88|53da665f136cade1676ff2aa4e38519f|75de4aa52493a3a2719e97e253bc6b6f',
};

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
// concat_ws ya separa con «|»: queryLocal parte por ese mismo carácter, así que se vuelve a unir la fila.
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regprocedure('public.genesis_discipline(text,uuid,date,jsonb)') is not null")[0][0] === 't';
const count = (sql) => Number(queryLocal(sql)[0][0]);
const closureApplied = () => queryLocal("select coalesce(obj_description('public.save_daily_discipline_checkin(jsonb)'::regprocedure, 'pg_proc'), '') like 'F3.1%'")[0][0] === 't';

const FIXTURE = `
do $fx$
declare v_uid uuid := gen_random_uuid(); v_ath uuid; v_coach uuid := gen_random_uuid(); v_today date := (now() at time zone 'America/Bogota')::date;
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', v_coach, 'authenticated', 'authenticated', 'f0-f3cycle-coach-' || left(v_coach::text, 8) || '@example.test', now(),
    '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"F3 ciclo coach"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', 'f0-f3cycle-ath-' || left(v_uid::text, 8) || '@example.test', now(),
    '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"F3 ciclo atleta"}', now(), now());
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id = v_coach;
  update public.athletes_profile set b2c_plan = 'ELITE', coach_id = (select id from public.coaches_profile where user_id = v_coach)
  where user_id = v_uid returning id into v_ath;
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (v_ath, v_today, 'America/Bogota', '{1,3,5}', '{2,4}', v_coach, 'COACH');
  insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, day_type_source, training_applicable, nutrition, fingerprint)
  values (v_ath, v_today, 'America/Bogota', 'UNKNOWN', true, '{"state":"NO_PLAN"}', 'f3cycle');
  insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role, item_revision, day_revision, after)
  values (gen_random_uuid(), v_ath, v_today, 'SAVE_HABITS', 'habits', v_uid, 'ATHLETE', 1, 1, '{"water":2}');
  perform set_config('genesis.discipline_writer', 'f3', true);
  insert into public.daily_logs (user_id, log_date, habits_data)
  values (v_uid, v_today, jsonb_build_object('schema_version', 5, 'source', 'MANUAL_DISCIPLINE', 'time_zone', 'America/Bogota',
    'local_date', v_today, 'revision', 1, 'meals', '[]'::jsonb, 'extras', '[]'::jsonb, 'habits', jsonb_build_object('water', 2, 'revision', 1)));
  perform set_config('genesis.discipline_writer', '', true);
end
$fx$;`;
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(to_jsonb(s)::text, ',' order by s.id) from private.discipline_training_schedules s join public.athletes_profile a on a.id = s.athlete_id join public.users_master u on u.id = a.user_id where u.email like 'f0-f3cycle-%'),
  (select string_agg(to_jsonb(c)::text, ',' order by c.id) from private.discipline_day_contexts c join public.athletes_profile a on a.id = c.athlete_id join public.users_master u on u.id = a.user_id where u.email like 'f0-f3cycle-%'),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.discipline_day_events e join public.athletes_profile a on a.id = e.athlete_id join public.users_master u on u.id = a.user_id where u.email like 'f0-f3cycle-%'),
  (select string_agg(d.habits_data::text, ',' order by d.id) from public.daily_logs d join public.users_master u on u.id = d.user_id where u.email like 'f0-f3cycle-%')))`;
const CLEANUP = "delete from auth.users where email like 'f0-f3cycle-%@example.test';";

let f3State = null;
let f31State = null;
try {
  console.log(`F3 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (count("select count(*) from auth.users where email like 'f0-f3cycle-%@example.test'") !== 0) fail('hay cuentas f0-f3cycle-* de una corrida anterior.');
  if (applied() && closureApplied()) {
    const r = run(REVERT2);
    if (r.status !== 0) fail(`no se pudo revertir F3.1 para partir de la base: ${r.stderr.slice(0, 300)}`);
  }
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  check('C.1', 'Base: catálogo idéntico al estado probado de revisión (adjust de F2)', fingerprint() === STATES.base, fingerprint());

  let r = run(MIGRATION);
  f3State = fingerprint();
  check('C.2', 'Aplicar sobre la base: correcto, sin datos cambiados (comprobación final de la migración)', r.status === 0 && applied(), r.stderr);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F3_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F3_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === f3State, r.stderr);
  r = run(REVERT);
  check('C.4', 'Revertir sin datos de F3: huella EXACTA de la base (tablas, funciones, permisos, índices, columnas y Storage)', r.status === 0 && fingerprint() === STATES.base, fingerprint());
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_F3_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F3_NOT_APPLIED/.test(r.stderr) && fingerprint() === STATES.base, r.stderr);
  r = run(MIGRATION);
  check('C.6', 'Reaplicar: misma huella F3 que la primera aplicación', r.status === 0 && fingerprint() === f3State, fingerprint());

  r = run(FIXTURE);
  if (r.status !== 0) fail(`fixture: ${r.stderr.slice(0, 400)}`);
  const dataBefore = queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
  r = run(REVERT);
  const kept = count("select (to_regclass('private.discipline_day_events') is not null)::int + (to_regclass('private.discipline_day_contexts') is not null)::int + (to_regclass('private.discipline_training_schedules') is not null)::int");
  check('C.7', 'Revertir CON datos de F3: conserva las tres tablas y sus filas (aviso GENESIS_F3_REVERT_KEEPS_DATA), retira RPC, guarda y política',
    r.status === 0 && /GENESIS_F3_REVERT_KEEPS_DATA/.test(r.stderr) && kept === 3 && !applied()
      && count("select count(*) from pg_policies where policyname = 'storage_athlete_evidence_delete_unreferenced_meal'") === 0
      && count("select count(*) from pg_trigger where tgname = 'trg_genesis_discipline_guard_record'") === 0, r.stderr);
  check('C.8', 'Datos de F3 intactos tras revertir (calendario, contexto, eventos y registro schema 5)',
    queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0] === dataBefore);
  r = run(MIGRATION);
  check('C.9', 'Reaplicar con datos conservados: misma huella F3 y las mismas filas, sin tocarlas', r.status === 0 && fingerprint() === f3State
    && queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0] === dataBefore, r.stderr || fingerprint());
  const legacy = run(`do $l$ declare v_uid uuid; begin
    select u.id into v_uid from public.users_master u where u.email like 'f0-f3cycle-ath-%';
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    update public.daily_logs set habits_data = habits_data || '{"schema_version":4}' where user_id = v_uid;
  end $l$;`);
  check('C.10', 'Tras reaplicar, la guarda vuelve a proteger el registro F3 conservado', legacy.status !== 0 && /GENESIS_DISCIPLINE_RECORD_REQUIRES_F3/.test(legacy.stderr), legacy.stderr);

  // ---------------------------------------------------------------- F3.1 (con los datos de F3 presentes)
  const dataF3 = () => queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
  r = run(MIGRATION2);
  f31State = fingerprint();
  check('C.12', 'F3.1 sobre F3 con datos de F3: aplicada (preflight y comprobación final) y datos intactos', r.status === 0 && closureApplied() && dataF3() === dataBefore, r.stderr);
  r = run(MIGRATION2);
  check('C.13', 'F3.1 otra vez: rechazada (GENESIS_F3_1_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F3_1_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === f31State, r.stderr);
  r = run(REVERT2);
  check('C.14', 'Revertir F3.1: huella EXACTA de F3 (funciones, permisos y disparadores) y datos intactos', r.status === 0 && fingerprint() === f3State && dataF3() === dataBefore, fingerprint());
  r = run(REVERT2);
  check('C.15', 'Revertir F3.1 otra vez: rechazado (GENESIS_F3_1_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F3_1_NOT_APPLIED/.test(r.stderr) && fingerprint() === f3State, r.stderr);
  r = run(MIGRATION2);
  check('C.16', 'Reaplicar F3.1: misma huella y datos intactos', r.status === 0 && fingerprint() === f31State && dataF3() === dataBefore, fingerprint());
  const strict = run(`insert into public.daily_logs (user_id, log_date, habits_data)
    select u.id, current_date - 3, '{"schema_version":4}'::jsonb from public.users_master u where u.email like 'f0-f3cycle-ath-%';`);
  const retired = run("select public.save_daily_discipline_checkin('{}'::jsonb);");
  check('C.17', 'Con F3.1: ni una sesión de mantenimiento sin la marca escribe el registro diario, y el RPC antiguo está retirado',
    strict.status !== 0 && /GENESIS_DISCIPLINE_RECORD_REQUIRES_F3/.test(strict.stderr) && retired.status !== 0 && /GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED/.test(retired.stderr), `${strict.stderr} ${retired.stderr}`);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  run(CLEANUP);
  const left = count("select count(*) from auth.users where email like 'f0-f3cycle-%@example.test'");
  const leftRows = applied() ? count('select (select count(*) from private.discipline_training_schedules) + (select count(*) from private.discipline_day_contexts) + (select count(*) from private.discipline_day_events)') : -1;
  check('C.11', 'Limpieza: 0 cuentas f0-f3cycle-*, 0 filas de F3; F3 y F3.1 aplicadas con su huella', left === 0 && leftRows === 0 && applied() && closureApplied() && fingerprint() === f31State, `${left}/${leftRows}`);
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F3 · ciclo: ${results.length - failed}/${results.length} correctas · huella F3 ${f3State} · huella F3.1 ${f31State}`);
  mkdirSync(resolve(REPO, '.lab/f3'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f3/cycle-result.json'), JSON.stringify({ at: new Date().toISOString(), base: STATES.base, f3: f3State, f31: f31State, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

// F4 · Ciclo aplicar → revertir → reaplicar de 20261202203000_genesis_f4_coach_triage en Docker genesis-f4.
//   GENESIS_LAB=genesis-f4 node scripts/lab/f4-migration-cycle.mjs
// Comprueba, sobre el espejo exacto del catálogo de revisión (estado f31, tras F3.1):
//   - exactitud sin datos de F4 (la reversión devuelve la huella base exacta);
//   - conservación con datos de F4 (la reversión NO borra decisiones ni eventos de la bandeja; reaplicar los reutiliza
//     intactos y deja la misma huella F4);
//   - idempotencia de las guardas (aplicar dos veces y revertir dos veces se rechazan sin cambios);
//   - la migración no cambia datos existentes (comprobación final dentro de la propia migración).
// Los datos de prueba (cuentas f0-f4cycle-*@example.test) se retiran siempre al final. Termina con F4 aplicada.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f4') fail('el ciclo de F4 se ejecuta en el laboratorio genesis-f4 (GENESIS_LAB=genesis-f4).');
const NAME = '20261202203000_genesis_f4_coach_triage';
const MIGRATION = readFileSync(resolve(REPO, `supabase/migrations/${NAME}.sql`), 'utf8');
const REVERT = readFileSync(resolve(REPO, `supabase/rollbacks/${NAME}.revert.sql`), 'utf8');
const FP = readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ');
export const STATES = {
  // Revisión tras F3.1 (scripts/lab/f3-staging-install.mjs, estado f31).
  base: '183|82|40|49|4dc25577b2340c67d3440e69848b4332|e0995e2c01eea2db2a1e02e48b615382|73a0f840ad2e2aff0d417e80c26391cd|7f9fb3ee301cab6d042932913af64371|499f64bde3aab6f3499b0e7638830e0d|61ca3ce23a4b8b8db03df6d94d2c85fa',
};

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const fingerprint = () => queryLocal(FP.replace(/\s+/g, ' '))[0].join('|');
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const applied = () => queryLocal("select to_regprocedure('public.genesis_coach_triage(text,jsonb)') is not null")[0][0] === 't';
const tables = () => Number(queryLocal("select (to_regclass('private.triage_decisions') is not null)::int + (to_regclass('private.triage_events') is not null)::int")[0][0]);
const count = (sql) => Number(queryLocal(sql)[0][0]);

const FIXTURE = `
do $fx$
declare v_coach uuid := gen_random_uuid(); v_uid uuid := gen_random_uuid(); v_ath uuid;
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', v_coach, 'authenticated', 'authenticated', 'f0-f4cycle-coach-' || left(v_coach::text, 8) || '@example.test', now(),
    '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"F4 ciclo coach"}', now(), now()),
    ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', 'f0-f4cycle-ath-' || left(v_uid::text, 8) || '@example.test', now(),
    '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"F4 ciclo atleta"}', now(), now());
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id = v_coach;
  update public.athletes_profile set b2c_plan = 'ELITE', coach_id = (select id from public.coaches_profile where user_id = v_coach)
  where user_id = v_uid returning id into v_ath;
  insert into private.triage_decisions (actor_id, actor_role, athlete_id, card_key, category, fact_stamp, state, reason)
  values (v_coach, 'COACH', v_ath, 'goal_ambiguous:' || v_ath, 'GOAL_AMBIGUOUS', 'x', 'DISMISSED', 'HANDLED'),
    (v_uid, 'ATHLETE', v_ath, 'return:' || v_ath || ':1', 'RETURN', '1', 'DISMISSED', 'HANDLED');
  insert into private.triage_events (request_id, actor_id, actor_role, action, athlete_id, card_key, fingerprint, result)
  values (gen_random_uuid(), v_coach, 'COACH', 'DISMISS', v_ath, 'goal_ambiguous:' || v_ath, md5('x'), '{"ok":true}');
end
$fx$;`;
const DATA_HASH = `select md5(concat_ws('|',
  (select string_agg(to_jsonb(d)::text, ',' order by d.id) from private.triage_decisions d join public.users_master u on u.id = d.actor_id where u.email like 'f0-f4cycle-%'),
  (select string_agg(to_jsonb(e)::text, ',' order by e.id) from private.triage_events e join public.users_master u on u.id = e.actor_id where u.email like 'f0-f4cycle-%')))`;
const CLEANUP = "delete from auth.users where email like 'f0-f4cycle-%@example.test';";

let f4State = null;
try {
  console.log(`F4 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (count("select count(*) from auth.users where email like 'f0-f4cycle-%@example.test'") !== 0) fail('hay cuentas f0-f4cycle-* de una corrida anterior.');
  if (applied()) {
    const r = run(REVERT);
    if (r.status !== 0) fail(`no se pudo partir de la base (reversión): ${r.stderr.slice(0, 300)}`);
  }
  check('C.1', 'Base: catálogo idéntico al estado probado de revisión (f31, tras F3.1)', fingerprint() === STATES.base && tables() === 0, fingerprint());

  let r = run(MIGRATION);
  f4State = fingerprint();
  check('C.2', 'Aplicar sobre la base: correcto (preflight F3/F3.1/F0 y comprobación final de datos sin cambios)', r.status === 0 && applied(), r.stderr);
  r = run(MIGRATION);
  check('C.3', 'Aplicar otra vez: rechazado (GENESIS_F4_PREFLIGHT_ALREADY_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F4_PREFLIGHT_ALREADY_APPLIED/.test(r.stderr) && fingerprint() === f4State, r.stderr);
  r = run(REVERT);
  check('C.4', 'Revertir sin datos de F4: huella EXACTA de la base (funciones, políticas, permisos, índices, columnas y Storage)', r.status === 0 && fingerprint() === STATES.base && tables() === 0, fingerprint());
  r = run(REVERT);
  check('C.5', 'Revertir otra vez: rechazado (GENESIS_F4_NOT_APPLIED) sin cambios', r.status !== 0 && /GENESIS_F4_NOT_APPLIED/.test(r.stderr) && fingerprint() === STATES.base, r.stderr);
  r = run(MIGRATION);
  check('C.6', 'Reaplicar: misma huella F4 que la primera aplicación', r.status === 0 && fingerprint() === f4State, fingerprint());

  r = run(FIXTURE);
  if (r.status !== 0) fail(`fixture: ${r.stderr.slice(0, 400)}`);
  const dataBefore = queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0];
  r = run(REVERT);
  check('C.7', 'Revertir CON datos de F4: conserva decisiones y eventos (aviso GENESIS_F4_REVERT_KEEPS_DATA) y retira RPC, reglas e índices',
    r.status === 0 && /GENESIS_F4_REVERT_KEEPS_DATA/.test(r.stderr) && tables() === 2 && !applied()
      && count("select count(*) from pg_indexes where indexname in ('chat_messages_private_pair_idx','discipline_day_events_record_idx')") === 0, r.stderr);
  check('C.8', 'Datos de F4 intactos tras revertir', queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0] === dataBefore);
  r = run(MIGRATION);
  check('C.9', 'Reaplicar con datos conservados: reutiliza las tablas, misma huella F4 y las mismas filas', r.status === 0 && fingerprint() === f4State
    && queryLocal(DATA_HASH.replace(/\s+/g, ' '))[0][0] === dataBefore, r.stderr || fingerprint());
  const partial = run(`begin; ${REVERT.replace(/^\s*begin;\s*$/m, '').replace(/^\s*commit;\s*$/m, '')}
    drop table private.triage_events; ${MIGRATION.replace(/^\s*begin;\s*$/m, '').replace(/^\s*commit;\s*$/m, '')} rollback;`);
  check('C.10', 'Solo una de las dos tablas presente: la migración se niega (GENESIS_F4_PREFLIGHT_PARTIAL_TABLES)',
    partial.status !== 0 && /GENESIS_F4_PREFLIGHT_PARTIAL_TABLES/.test(partial.stderr) && fingerprint() === f4State, partial.stderr);
} catch (error) {
  check('C.X', 'ejecución del ciclo', false, error.message);
} finally {
  run(CLEANUP);
  const left = count("select count(*) from auth.users where email like 'f0-f4cycle-%@example.test'");
  const rows = applied() ? count('select (select count(*) from private.triage_decisions) + (select count(*) from private.triage_events)') : -1;
  check('C.11', 'Limpieza: 0 cuentas f0-f4cycle-*, 0 filas de F4 (cascada); F4 aplicada con su huella', left === 0 && rows === 0 && applied() && fingerprint() === f4State, `${left}/${rows}`);
  const failed = results.filter((x) => !x.ok).length;
  console.log(`F4 · ciclo: ${results.length - failed}/${results.length} correctas · huella F4 ${f4State}`);
  mkdirSync(resolve(REPO, '.lab/f4'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/f4/cycle-result.json'), JSON.stringify({ at: new Date().toISOString(), base: STATES.base, f4: f4State, results }, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

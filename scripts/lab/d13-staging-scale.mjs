// D13 · Medida en el proyecto de REVISIÓN (tmavvpogmyhecocmhrtz) con un coach Élite de 149 atletas. Nunca producción.
//   node scripts/lab/d13-staging-scale.mjs
// Todo ocurre en UNA transacción que siempre se revierte (como las suites de F0): siembra el mismo volumen que
// scripts/lab/f4-scale.mjs (149 atletas activos, 60 días de F3, sesiones, chat, propuestas) con cuentas f0-d13scale-*@example.test,
// mide con la sesión authenticated real del coach y de un atleta (como PostgREST) con D13 instalada («despues»), aplica dentro
// de la misma transacción la reversión exacta de D13 y repite la medida («antes»). Los resultados salen en una excepción
// intencional: no queda ningún dato ni ningún cambio de catálogo. Al final comprueba que no hay residuos y que el catálogo
// sigue en el estado D13.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { REPO, assertStagingLink, extractResults, fail, queryStaging, rowsStaging } from './f0-lib.mjs';

const RUNS = Number(process.env.D13_SCALE_RUNS ?? 12);
const NAME = '20261204031242_genesis_time_zone_catalog_d13';
const FP_SQL = `select ${readFileSync(resolve(REPO, 'scripts/lab/f3-fingerprint.sql'), 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('--')).join(' ').trim().replace(/^select\s+/i, '').replace(/;\s*$/, '')}`;
const D13_STATE = '206|82|40|52|493ad835b017d37d197fa49c966f8307|e0995e2c01eea2db2a1e02e48b615382|1e1cda3f0845696833064dda78ca78aa|7f9fb3ee301cab6d042932913af64371|2ed1c1f7f849208592aa30b76a0adf4d|833bb7f994791b5b3cd1da074d423d47';
const REVERT = readFileSync(resolve(REPO, `supabase/rollbacks/${NAME}.revert.sql`), 'utf8')
  .split(/\r?\n/).filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const RESIDUE = "select count(*)::int as n from auth.users where email like 'f0-d13scale-%@example.test'";

const COACH = randomUUID(); const COACH_SID = randomUUID(); const ATH = randomUUID(); const ATH_SID = randomUUID();
const claims = (uid, sid) => JSON.stringify({ sub: uid, role: 'authenticated', aal: 'aal1', session_id: sid });

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, ok: Boolean(ok) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(6)} ${description}${detail ? ` · ${detail}` : ''}`);
};
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
const stats = (xs) => ({ n: xs.length, median: +pct(xs, 50).toFixed(1), p95: +pct(xs, 95).toFixed(1), max: +Math.max(...xs).toFixed(1) });

const seed = `
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '${COACH}', 'authenticated', 'authenticated', 'f0-d13scale-coach@example.test', now(),
  '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"COACH","full_name":"Coach escala D13"}', now(), now());
update public.users_master set account_status = 'ACTIVE' where id = '${COACH}';
update public.coaches_profile set b2b_plan = 'ELITE' where user_id = '${COACH}';
insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${COACH_SID}', '${COACH}', now(), now(), 'aal1');
do $s$
declare i integer; u uuid; a uuid; cp uuid; tz text := 'America/Bogota'; st timestamptz; prog uuid; d date; k integer; plan text; msg uuid;
begin
  select id into cp from public.coaches_profile where user_id = '${COACH}';
  for i in 1..149 loop
    u := case when i = 1 then '${ATH}'::uuid else gen_random_uuid() end;
    insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'f0-d13scale-a' || i || '-' || left(u::text, 6) || '@example.test', now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('genesis_registration_type', 'ATHLETE', 'full_name', 'Escala ' || i), now(), now());
    update public.users_master set account_status = 'ACTIVE' where id = u;
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (case when i = 1 then '${ATH_SID}'::uuid else gen_random_uuid() end, u, now(), now(), 'aal1');
    plan := case when i <= 100 then 'ELITE' when i <= 130 then 'EVOLUCION' else 'IGNICION' end;
    update public.athletes_profile set coach_id = cp, b2c_plan = plan, is_onboarded = true, legal_accepted = true,
      full_name = 'Atleta escala ' || lpad(i::text, 3, '0'), gender = case when i % 2 = 0 then 'Femenino' else 'Masculino' end,
      age = 30, weight = 70, height = 175, goal = case when i % 4 = 0 then 'Recomposición' else 'FAT_LOSS' end,
      routine_status = case when i % 11 = 0 then 'PENDING_AUDIT' else 'APPROVED' end
    where user_id = u returning id into a;
    st := ((now() at time zone tz)::date - (i % 80 + 1))::timestamp at time zone tz;
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    values (a, cp, plan, case when plan = 'IGNICION' then 'TRAINING' else 'BOTH' end, 12, 'WEEK', st, st + interval '84 days', 'ACTIVE')
    returning id into prog;
    if plan = 'ELITE' then
      insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
      values (a, (st at time zone tz)::date, tz, '{1,2,3,4,5}', '{6,7}', '${COACH}', 'COACH');
      for k in 1..least(60, i % 80 + 1) loop
        d := (now() at time zone tz)::date - k;
        continue when i % 7 = 0 and k < 5;
        insert into private.discipline_day_contexts (athlete_id, local_date, time_zone, captured_at, day_type_source, training_applicable, nutrition, fingerprint)
        values (a, d, tz, (d::timestamp + interval '7 hours') at time zone tz, 'SCHEDULE', true,
          jsonb_build_object('state', 'PLANNED', 'version_id', a, 'meals', jsonb_build_array(jsonb_build_object('meal_id', 'm1'),
            jsonb_build_object('meal_id', 'm2'), jsonb_build_object('meal_id', 'm3'))), 'scale');
        insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role, item_revision, day_revision, after, created_at)
        select gen_random_uuid(), a, d, x.action, x.action || x.n, u, 'ATHLETE', 1, x.n, jsonb_build_object('status', 'REALIZADO'),
          (d::timestamp + make_interval(hours => 8 + x.n)) at time zone tz
        from (values ('DECLARE_MEAL', 1), ('DECLARE_MEAL', 2), ('SAVE_HABITS', 3), (case when k % 2 = 0 then 'DECLARE_MEAL' else 'LOG_EXTRA_MEAL' end, 4)) x(action, n);
        perform set_config('genesis.discipline_writer', 'f3', true);
        insert into public.daily_logs (user_id, log_date, habits_data) values (u, d, jsonb_build_object('schema_version', 5, 'time_zone', tz, 'local_date', d,
          'revision', 3, 'meals', jsonb_build_array(jsonb_build_object('key', 'meal:' || a || ':m1', 'status', 'REALIZADO'),
            jsonb_build_object('key', 'meal:' || a || ':m2', 'status', case when k % 5 = 0 then 'SIN_REGISTRAR' else 'PARCIAL' end))));
        perform set_config('genesis.discipline_writer', '', true);
        if extract(isodow from d) in (1, 3, 5) then
          insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
          values (prog, a, cp, 1 + k % 5, d, tz, '{"title":"Escala","exercises":[]}', '{}', (d::timestamp + interval '18 hours') at time zone tz);
        end if;
      end loop;
    end if;
    for k in 1..40 loop
      perform set_config('request.jwt.claims', json_build_object('sub', case when (k + case when i % 5 = 0 then 1 else 0 end) % 2 = 0 then u::text else '${COACH}' end, 'role', 'authenticated')::text, true);
      insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
      values (auth.uid(), 'x', 'ATHLETE', 'PRIVATE', case when auth.uid() = u then '${COACH}'::uuid else u end, 'Mensaje de escala ' || k)
      returning id into msg;
      update public.chat_messages set created_at = now() - make_interval(hours => 41 - k, secs => i) where id = msg;
    end loop;
    perform set_config('request.jwt.claims', '', true);
    if i % 9 = 0 and plan <> 'IGNICION' then
      insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state)
      values (a, 'SURVEY:1', 1, prog, cp, case when i % 2 = 0 then 'READY' else 'PENDING' end);
    end if;
  end loop;
end
$s$;
insert into d13s_t select 'seed', 'volume', 0, true, format('%s atletas activos; %s eventos F3, %s contextos, %s sesiones, %s mensajes',
  private.genesis_coach_active_athlete_count((select id from public.coaches_profile where user_id = '${COACH}'), null),
  (select count(*) from private.discipline_day_events e join public.athletes_profile ap on ap.id = e.athlete_id where ap.coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from private.discipline_day_contexts c join public.athletes_profile ap on ap.id = c.athlete_id where ap.coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from public.athlete_training_sessions where coach_id = (select id from public.coaches_profile where user_id = '${COACH}')),
  (select count(*) from public.chat_messages where sender_id = '${COACH}' or recipient_id = '${COACH}'));`;

// Medida de una fase con la sesión authenticated real (coach y atleta 1, ELITE con calendario).
const measure = (phase) => `
select set_config('request.jwt.claims', '${claims(COACH, COACH_SID)}', true);
set local role authenticated;
do $t$ declare t0 timestamptz; t1 timestamptz; r jsonb; card jsonb; st text; m1 float8; m2 float8; ok1 boolean; begin
  r := public.genesis_coach_triage('READ', '{}');
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_coach_triage('READ', '{}');
    insert into d13s_t values ('${phase}', 'coach_read', extract(epoch from clock_timestamp() - t0) * 1000, (r ->> 'ok')::boolean,
      format('abiertas %s', r -> 'totals' ->> 'OPEN')); end loop;
  for q in 1..2 loop
    r := public.genesis_coach_triage('READ', jsonb_build_object('queue', case q when 1 then 'RECORDS' else 'CONTACT' end, 'limit', 25));
    select c into card from jsonb_array_elements(r -> 'cards') c where c ->> 'category' = 'INACTIVITY' limit 1;
    exit when card is not null;
  end loop;
  if card is null then raise exception 'D13_SCALE_NO_INACTIVITY_CARD'; end if;
  for i in 1..${RUNS} loop
    begin
      t0 := clock_timestamp();
      r := public.genesis_coach_triage('READ', jsonb_build_object('athlete_id', card -> 'athlete' ->> 'id'));
      t1 := clock_timestamp();
      m1 := extract(epoch from t1 - t0) * 1000; ok1 := jsonb_array_length(r -> 'cards') > 0;
      r := public.genesis_coach_triage('REQUEST_INFO', jsonb_build_object('request_id', gen_random_uuid(), 'card_key', card ->> 'key',
        'fact_stamp', card ->> 'stamp', 'athlete_id', card -> 'athlete' ->> 'id', 'expected_revision', (card ->> 'revision')::integer));
      st := r ->> 'status';
      m2 := extract(epoch from clock_timestamp() - t1) * 1000;
      raise exception using errcode = 'P0001', message = 'd13_rollback';
    exception when sqlstate 'P0001' then null;
    end;
    insert into d13s_t values ('${phase}', 'coach_revalidate', m1, ok1, null), ('${phase}', 'coach_request_info', m2, st = 'APPLIED', st);
  end loop;
end $t$;
reset role;
select set_config('request.jwt.claims', '${claims(ATH, ATH_SID)}', true);
set local role authenticated;
do $t$ declare t0 timestamptz; r jsonb; m1 float8; z text; begin
  for i in 1..${RUNS} loop t0 := clock_timestamp(); r := public.genesis_athlete_reminders('READ', '{}');
    insert into d13s_t values ('${phase}', 'athlete_reminders', extract(epoch from clock_timestamp() - t0) * 1000, r is not null, null); end loop;
  for i in 1..${RUNS} loop
    begin
      t0 := clock_timestamp(); r := public.genesis_discipline('READ', null, null, '{}');
      m1 := extract(epoch from clock_timestamp() - t0) * 1000; z := r ->> 'time_zone_source';
      raise exception using errcode = 'P0001', message = 'd13_rollback';
    exception when sqlstate 'P0001' then null;
    end;
    insert into d13s_t values ('${phase}', 'athlete_discipline_read', m1, z = 'TRAINING_SCHEDULE', z);
  end loop;
end $t$;
reset role;
select set_config('request.jwt.claims', '', true);`;

const sql = `set local statement_timeout = '170s';
set local lock_timeout = '5s';
do $g$ begin
  if to_regclass('private.genesis_time_zone_names') is null then raise exception 'D13_SCALE_NOT_APPLIED'; end if;
  if exists (select 1 from auth.users where email like 'f0-d13scale-%@example.test') then raise exception 'D13_SCALE_RESIDUE_BEFORE'; end if;
end $g$;
create temp table d13s_t (phase text, k text, ms float8, ok boolean, note text);
grant all on d13s_t to authenticated;
${seed}
${measure('despues')}
${REVERT}
do $g$ begin if to_regclass('private.genesis_time_zone_names') is not null then raise exception 'D13_SCALE_REVERT_NOT_IN_EFFECT'; end if; end $g$;
${measure('antes')}
do $emit$
declare v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\\n', '') into v_payload from d13s_t t;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$emit$;
`;

assertStagingLink();
const report = { at: new Date().toISOString(), runs: RUNS };
let exit = 1;
try {
  console.log(`D13 · escala en revisión (149 atletas, ${RUNS} medidas por operación, una transacción que se revierte)`);
  if (rowsStaging(`${FP_SQL} as fp`)[0].fp !== D13_STATE) fail('el catálogo de revisión no está en el estado D13.');
  if (rowsStaging(RESIDUE)[0].n !== 0) fail('hay cuentas f0-d13scale-* de una corrida anterior.');
  const dir = resolve(REPO, '.lab/d13');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `staging-scale-${process.pid}.sql`);
  writeFileSync(file, sql);
  const started = Date.now();
  let raw;
  try { const r = queryStaging({ file }); raw = `${r.stdout}\n${r.stderr}`; } finally { rmSync(file, { force: true }); }
  report.seconds = +((Date.now() - started) / 1000).toFixed(1);
  const rows = extractResults(raw);
  if (!rows) throw new Error(redact(raw).split('\n').filter((l) => /ERROR|D13_|GENESIS_/.test(l)).join(' ').slice(0, 800) || 'sin resultados');
  report.volume = rows.find((r) => r.phase === 'seed')?.note;
  console.log(`  · transacción de ${report.seconds} s · ${report.volume}`);
  for (const phase of ['antes', 'despues']) {
    report[phase] = {};
    for (const k of ['coach_read', 'coach_revalidate', 'coach_request_info', 'athlete_reminders', 'athlete_discipline_read']) {
      const xs = rows.filter((r) => r.phase === phase && r.k === k);
      report[phase][k] = { ...stats(xs.map((x) => x.ms)), allOk: xs.every((x) => x.ok), notes: [...new Set(xs.map((x) => x.note).filter(Boolean))] };
    }
  }
  for (const k of Object.keys(report.antes)) {
    console.log(`  ${k.padEnd(24)} antes ${JSON.stringify(report.antes[k].median)} ms (p95 ${report.antes[k].p95}) → después ${report.despues[k].median} ms (p95 ${report.despues[k].p95})`);
  }
  const all = [...Object.values(report.antes), ...Object.values(report.despues)];
  check('E.1', 'Volumen: 149 atletas activos con historial (tope de F0 intacto)', /^149 atletas activos/.test(report.volume ?? ''), report.volume);
  check('E.2', 'Todas las operaciones correctas en ambas fases (lectura, revalidación, REQUEST_INFO = APPLIED, recordatorios, zona del calendario)',
    all.every((x) => x.allOk), all.map((x) => x.notes.join('/')).join(' '));
  check('E.3', 'Criterio 3 · lectura completa con 149 atletas: p95 < 2 s después de D13', report.despues.coach_read.p95 < 2000, `${report.despues.coach_read.p95} ms`);
  check('E.4', 'Criterio 3 · revalidación + REQUEST_INFO: p95 < 1 s después de D13',
    report.despues.coach_revalidate.p95 + report.despues.coach_request_info.p95 < 1000,
    `${report.despues.coach_revalidate.p95} + ${report.despues.coach_request_info.p95} ms`);
  check('E.5', 'Ninguna operación empeora con D13 (mediana después ≤ antes)',
    Object.keys(report.antes).every((k) => report.despues[k].median <= report.antes[k].median), '');
  exit = 0;
} catch (error) {
  check('E.X', 'ejecución de la medida', false, error.message.slice(0, 800));
} finally {
  const left = rowsStaging(RESIDUE)[0].n;
  const fp = rowsStaging(`${FP_SQL} as fp`)[0].fp;
  check('E.Z', 'Sin residuos (0 cuentas f0-d13scale-*) y catálogo de revisión aún en el estado D13 (la reversión de prueba no persistió)', left === 0 && fp === D13_STATE, `${left} · ${fp === D13_STATE ? 'D13' : fp}`);
  report.results = results;
  mkdirSync(resolve(REPO, '.lab/d13'), { recursive: true });
  writeFileSync(resolve(REPO, '.lab/d13/staging-scale.json'), JSON.stringify(report, null, 2));
  const ok = results.filter((r) => r.ok).length;
  console.log(`D13 · escala en revisión: ${ok}/${results.length} correctas`);
  process.exit(exit === 0 && ok === results.length ? 0 : 1);
}

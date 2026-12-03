// Ciclo de vida de las migraciones de F2 en el laboratorio local (solo Docker genesis-f2, espejo de staging):
//   A (base) -> semilla (revisión de encuesta y borrador manual ANTERIORES) -> aplicar (B) -> propuesta, borrador y candado
//   -> revertir (C: funciones como la base; borradores, propuestas y candados CONSERVADOS) -> reaplicar (D == B).
//   GENESIS_LAB=genesis-f2 node scripts/lab/f2-migration-cycle.mjs [proposals|schedule|all]
// La huella incluye funciones, políticas, permisos, Storage, disparadores, tablas e índices. En C se excluyen solo las dos
// tablas de auditoría que la reversión conserva a propósito (private.nutrition_proposals y private.nutrition_meal_locks).
// Deja el laboratorio con las migraciones aplicadas y sin filas de prueba.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from './lib.mjs';
import { F0_LAB, REPO, assertLocalTarget, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f2') fail('el ciclo de F2 solo se ejecuta en el laboratorio genesis-f2 (GENESIS_LAB=genesis-f2).');

export const F2_MIGRATIONS = Object.freeze({
  proposals: {
    migration: 'supabase/migrations/20261202005535_genesis_f2_nutrition_proposals.sql',
    revert: 'supabase/rollbacks/20261202005535_genesis_f2_nutrition_proposals.revert.sql',
    applied: "select (to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is not null)::text",
  },
  schedule: {
    migration: 'supabase/migrations/20261202011916_genesis_f2_nutrition_schedule.sql',
    revert: 'supabase/rollbacks/20261202011916_genesis_f2_nutrition_schedule.revert.sql',
    applied: "select (to_regprocedure('private.genesis_nutrition_effective_version_id(uuid,timestamp with time zone)') is not null)::text",
  },
  queue: {
    migration: 'supabase/migrations/20261202014755_genesis_f2_nutrition_schedule_queue.sql',
    revert: 'supabase/rollbacks/20261202014755_genesis_f2_nutrition_schedule_queue.revert.sql',
    applied: "select (to_regprocedure('public.genesis_unschedule_nutrition_version(uuid,uuid,integer)') is not null)::text",
  },
  adjust: {
    migration: 'supabase/migrations/20261202032725_genesis_f2_nutrition_review_adjustments.sql',
    revert: 'supabase/rollbacks/20261202032725_genesis_f2_nutrition_review_adjustments.revert.sql',
    applied: "select (to_regprocedure('private.genesis_nutrition_unrecognized_allergies(text)') is not null)::text",
  },
});
// La reversión de los ajustes conserva estas columnas si tienen datos (aclaraciones y confirmaciones).
const ADJUST_COLUMNS = ['private.nutrition_proposals.allergy_clarifications', 'private.nutrition_proposals.activity_confirmation'];
const QUEUE_TABLE = 'private.nutrition_version_schedule';
const PRESERVED = ['private.nutrition_proposals', 'private.nutrition_meal_locks'];
// La reversión de la vigencia futura conserva la columna de programaciones (y su índice parcial).
const PRESERVED_COLUMN = 'public.athlete_nutrition_plans.scheduled_version_id';
const PRESERVED_INDEX = 'public.athlete_nutrition_plans_scheduled_version_idx';

const fp = (exclude = [], { column = '', index = '', columns = [] } = {}) => {
  const ex = exclude.length ? exclude.map((t) => `'${t}'`).join(',') : "''";
  return `select concat_ws('|',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')),
  (select count(*) from pg_policies where schemaname in ('public','private')),
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and not t.tgisinternal),
  (select count(*) from pg_tables where schemaname in ('public','private') and schemaname || '.' || tablename not in (${ex})),
  (select md5(string_agg(p.oid::regprocedure::text || ':' || md5(replace(pg_get_functiondef(p.oid), chr(13), '')), ',' order by p.oid::regprocedure::text)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f'),
  (select md5(string_agg(schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private')),
  (select md5(coalesce((select string_agg(c.oid::regclass::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x), ',' order by c.oid::regclass::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v','m','S','p') and c.oid::regclass::text not in (${ex})), '')
     || coalesce((select string_agg(p.oid::regprocedure::text || '=' || (select string_agg(x::text, ' ' order by x::text) from unnest(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) x), ',' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private')), ''))),
  (select md5(coalesce(string_agg(policyname || ':' || permissive || ':' || cmd || ':' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by policyname), '')) from pg_policies where schemaname = 'storage' and tablename = 'objects'),
  (select md5(coalesce(string_agg(schemaname || '.' || indexname || ':' || indexdef, ',' order by schemaname, indexname), '')) from pg_indexes where schemaname in ('public','private') and schemaname || '.' || tablename not in (${ex}) and schemaname || '.' || indexname <> '${index}'),
  (select md5(coalesce(string_agg(c.oid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by c.oid::regclass::text, a.attnum), '')) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and c.oid::regclass::text not in (${ex}) and n.nspname || '.' || c.relname || '.' || a.attname <> '${column}' and n.nspname || '.' || c.relname || '.' || a.attname not in (${columns.length ? columns.map((x) => `'${x}'`).join(',') : "''"}))
)`.replace(/\n/g, ' ');
};

const fingerprint = (exclude = [], extra = {}) => queryLocal(fp(exclude, extra))[0].join('|');
const run = (file) => {
  const r = psqlLocal(readFileSync(resolve(REPO, file), 'utf8'), { single: false, tuples: false });
  // Lanza (no sale del proceso) para que la limpieza de la semilla se ejecute también ante un fallo.
  if (r.status !== 0) throw new Error(`${file} falló: ${redact(r.stderr).split('\n').filter((l) => /ERROR|CONTEXT/.test(l)).join(' ').slice(0, 600)}`);
};
const value = (sql) => queryLocal(sql.replace(/\n/g, ' '))[0]?.[0] ?? '';
const results = [];
const check = (id, description, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : ` → ${detail}`}`);
};
const as = (uid, sql) => {
  const r = psqlLocal(`select set_config('request.jwt.claims', json_build_object('sub', '${uid}', 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', '${uid}', true);
${sql}`, { single: true, tuples: true });
  return r.status === 0 ? `OK:${r.stdout.trim().split('\n').pop()}` : `ERR:${redact(r.stderr).split('\n').find((l) => /ERROR/.test(l)) ?? ''}`;
};

// Cuentas de prueba f0-cycle-*: la semilla se confirma (commit) para atravesar la aplicación y la reversión.
const SEEDS = {
  coach: 'f2000000-0000-4000-8000-000000000001',
  athlete: 'f2000000-0000-4000-8000-000000000002',
  athlete2: 'f2000000-0000-4000-8000-000000000003',
};
const seedUser = (id, tag, type) => queryLocal(`begin;
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated', 'f0-cycle-${tag}@example.test', now(),
          '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"${type}","full_name":"F2 ciclo ${tag}"}', now(), now());
  commit;`);
const athleteId = () => value(`select id from public.athletes_profile where user_id = '${SEEDS.athlete}'`);

function seed() {
  seedUser(SEEDS.coach, 'f2-coach', 'COACH');
  seedUser(SEEDS.athlete, 'f2-athlete', 'ATHLETE');
  queryLocal(`begin;
    update public.users_master set account_status = 'ACTIVE' where id in ('${SEEDS.coach}', '${SEEDS.athlete}');
    update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = '${SEEDS.coach}';
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${SEEDS.coach}'),
      b2c_plan = 'EVOLUCION', is_onboarded = true, legal_accepted = true, full_name = 'F2 ciclo', gender = 'Femenino', age = 34, weight = 62, height = 165,
      goal = 'MAINTENANCE' where user_id = '${SEEDS.athlete}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'EVOLUCION', 'BOTH', 4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
    from public.athletes_profile where user_id = '${SEEDS.athlete}';
    insert into private.nutrition_survey_requests (athlete_id, revision, pending) select id, 1, false from public.athletes_profile where user_id = '${SEEDS.athlete}';
    insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    select id, 1, '{"goal":"Mantener","foods":"pollo, arroz","allergies":"Ninguna","avoid":"","schedule":"Tardes","meals":"2","activityLevel":"LIGHT","trainingSessions":"2"}'::jsonb
    from public.athletes_profile where user_id = '${SEEDS.athlete}';
    insert into public.athlete_nutrition_plans (athlete_id, program_id)
    select p.athlete_id, p.id from public.athlete_programs p join public.athletes_profile a on a.id = p.athlete_id where a.user_id = '${SEEDS.athlete}';
    insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by)
    select n.id, 1, 'Manual previo', 'America/Bogota', current_date, 1900, 110, 220, 60, '${SEEDS.coach}'
    from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${SEEDS.athlete}';
    insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
    select v.id, 0, 'EVERY_DAY', 1, 'Desayuno previo' from public.athlete_nutrition_plan_versions v where v.title = 'Manual previo';
    insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
    select m.id, 1, 'Avena', 50, 'G' from public.athlete_nutrition_meals m where m.title = 'Desayuno previo';
    commit;`);
}

const legacyRows = () => value(`select md5(string_agg(x, ',' order by x)) from (
  select to_jsonb(v)::text x from public.athlete_nutrition_plan_versions v where v.title = 'Manual previo'
  union all select to_jsonb(m)::text from public.athlete_nutrition_meals m join public.athlete_nutrition_plan_versions v on v.id = m.version_id where v.title = 'Manual previo'
  union all select to_jsonb(i)::text from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id = i.meal_id where m.title = 'Desayuno previo') s`);
const f2Rows = () => value(`select md5(string_agg(x, ',' order by x)) from (
  select to_jsonb(v)::text x from public.athlete_nutrition_plan_versions v where v.source_reference like 'GENESIS_ENGINE:%'
  union all select to_jsonb(m)::text from public.athlete_nutrition_meals m join public.athlete_nutrition_plan_versions v on v.id = m.version_id where v.source_reference like 'GENESIS_ENGINE:%'
  union all select to_jsonb(p)::text from private.nutrition_proposals p
  union all select to_jsonb(l)::text from private.nutrition_meal_locks l) s`);

const fulfill = (revision) => as(SEEDS.athlete, `with s as (select private.genesis_nutrition_engine_targets('${athleteId()}', ${revision}) t),
  j as (select id, revision from private.nutrition_proposals where athlete_id = '${athleteId()}' and survey_revision = ${revision})
select public.genesis_nutrition_proposal('FULFILL', '${athleteId()}', j.id, j.revision, jsonb_build_object('engine_status', 'READY',
  'rationale', jsonb_build_object('engineVersion', 'genesis-architect-engine/2.0.0', 'rulesVersion', 'nutrition-rules/2026-12-v1', 'status', 'READY',
    'source', jsonb_build_object('kind', 'NUTRITION_SURVEY', 'surveyRevision', ${revision}), 'inputs', '{}'::jsonb),
  'draft', jsonb_build_object('title', 'Ciclo F2', 'time_zone', 'America/Bogota', 'starts_on', current_date + 1,
    'target_calories_kcal', s.t->'calories', 'target_protein_g', s.t->'protein', 'target_carbs_g', s.t->'carbs', 'target_fat_g', s.t->'fat',
    'meals', (select jsonb_agg(jsonb_build_object('week_day', d, 'day_type', 'EVERY_DAY', 'meal_number', 1, 'title', 'Día ' || d,
      'items', jsonb_build_array(jsonb_build_object('position', 1, 'food_name', 'Ciclo', 'quantity', 100, 'quantity_unit', 'G')))) from generate_series(1, 7) d))))->>'created'
from s, j;`);

function cycleProposals() {
  const { migration, revert, applied } = F2_MIGRATIONS.proposals;
  if (value(applied) !== 'false') fail('la migración de propuestas ya está aplicada: el ciclo parte de la base.');
  console.log('F2 · ciclo de la migración de propuestas (genesis-f2)');
  const a = fingerprint();
  const aEx = fingerprint(PRESERVED);
  run(migration);
  run(revert);
  check('E1', 'sin datos de F2: aplicar y revertir devuelve EXACTAMENTE el catálogo base (tablas vacías retiradas)', fingerprint() === a, `${a}\n             vs ${fingerprint()}`);
  seed();
  const legacy = legacyRows();
  check('S1', 'semilla: revisión de encuesta y borrador manual anteriores a F2', legacy.length === 32);

  run(migration);
  const b = fingerprint();
  check('B1', 'aplicar: sin generación masiva (0 propuestas para la revisión anterior)', value('select count(*) from private.nutrition_proposals') === '0');
  check('B2', 'aplicar: el borrador manual anterior no cambia', legacyRows() === legacy);
  check('B3', 'aplicar: catálogo con 20 estados de preparación documentados',
    value('select count(*) from private.nutrition_food_catalog where preparation_state is not null') === '20');
  queryLocal(`begin; insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    select athlete_id, 2, answers from private.nutrition_survey_answers where athlete_id = '${athleteId()}' and revision = 1;
    update private.nutrition_survey_requests set revision = 2 where athlete_id = '${athleteId()}'; commit;`);
  check('B4', 'aplicar: una revisión nueva crea su propuesta PENDING',
    value(`select state from private.nutrition_proposals where athlete_id = '${athleteId()}' and survey_revision = 2`) === 'PENDING');
  const created = fulfill(2);
  check('B5', 'aplicar: FULFILL del atleta crea el borrador (created=true)', created === 'OK:true', created);
  const version = value(`select version_id from private.nutrition_proposals where athlete_id = '${athleteId()}' and survey_revision = 2`);
  const rev = value(`select draft_revision from public.athlete_nutrition_plan_versions where id = '${version}'`);
  const lock = as(SEEDS.coach, `select public.genesis_nutrition_proposal('LOCK', '${athleteId()}',
    (select id from private.nutrition_proposals where version_id = '${version}'), ${rev},
    '{"week_day":3,"day_type":"EVERY_DAY","meal_number":1}'::jsonb)->'proposal'->>'state';`);
  check('B6', 'aplicar: el coach fija una comida', lock === 'OK:READY', lock);
  let rejected = false;
  try { run(migration); } catch { rejected = true; }
  check('B7', 'reaplicar sobre la migración aplicada: el preflight lo detiene', rejected);
  const f2 = f2Rows();

  run(revert);
  const c = fingerprint(PRESERVED);
  check('C1', 'revertir: catálogo idéntico a la base fuera de las dos tablas de auditoría conservadas', c === aEx, `${aEx}\n             vs ${c}`);
  check('C2', 'revertir: borrador de F2, propuestas y candados CONSERVADOS (sin borrar datos)', f2Rows() === f2);
  check('C3', 'revertir: el borrador manual anterior sigue idéntico', legacyRows() === legacy);
  check('C4', 'revertir: el catálogo vuelve a su forma anterior (sin preparation_state)',
    value("select count(*) from information_schema.columns where table_schema = 'private' and table_name = 'nutrition_food_catalog' and column_name = 'preparation_state'") === '0');
  check('C5', 'revertir: una revisión nueva ya no crea propuestas (sin disparador)', (() => {
    queryLocal(`begin; insert into private.nutrition_survey_answers (athlete_id, revision, answers)
      select athlete_id, 3, answers from private.nutrition_survey_answers where athlete_id = '${athleteId()}' and revision = 1; commit;`);
    return value(`select count(*) from private.nutrition_proposals where athlete_id = '${athleteId()}' and survey_revision = 3`) === '0';
  })());

  run(migration);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b}\n             vs ${d}`);
  check('D2', 'reaplicar: datos de F2 intactos y reutilizados', f2Rows() === f2);
  const lockedMeals = value(`select jsonb_agg(case when (m->>'week_day')::int = 3 then jsonb_set(m, '{title}', '"Cambiada"') else m end)::text
    from public.athlete_nutrition_meals x cross join lateral (select jsonb_build_object('week_day', x.week_day, 'day_type', x.day_type,
      'meal_number', x.meal_number, 'title', x.title, 'items', '[]'::jsonb) m) y where x.version_id = '${version}'`);
  const enforce = psqlLocal(`select private.genesis_nutrition_assert_meal_locks('${version}', '${lockedMeals}'::jsonb);`, { single: true, tuples: true });
  check('D3', 'reaplicar: el candado conservado vuelve a protegerse', enforce.status !== 0 && /GENESIS_NUTRITION_MEAL_LOCKED/.test(enforce.stderr));
  return { a, b, c, d, aEx };
}

// ---------------------------------------------------------------------------------------------------- vigencia futura
const SESSION = { athlete: 'f2000000-0000-4000-8000-0000000000a1', athlete2: 'f2000000-0000-4000-8000-0000000000a2' };
const TZ = 'America/Bogota';
// Disciplina es SECURITY INVOKER: se ejecuta con rol authenticated y una sesión real (la RLS la exige).
const asAthlete = (uid, sid, sql) => {
  const r = psqlLocal(`select set_config('request.jwt.claims', json_build_object('sub', '${uid}', 'role', 'authenticated', 'aal', 'aal1', 'session_id', '${sid}')::text, true);
select set_config('request.jwt.claim.sub', '${uid}', true);
set local role authenticated;
${sql}`, { single: true, tuples: true });
  return r.status === 0 ? `OK:${r.stdout.trim().split('\n').pop()}` : `ERR:${redact(r.stderr).split('\n').find((l) => /ERROR/.test(l)) ?? ''}`;
};
const approvedSql = (athleteUser, title, startsExpr, weekly, meals) => `
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by)
  select n.id, (select coalesce(max(version_number), 0) + 1 from public.athlete_nutrition_plan_versions where plan_id = n.id), '${title}', '${TZ}', ${startsExpr}, 2000, 140, 220, 60, '${SEEDS.coach}'
  from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${athleteUser}';
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
  select v.id, d, 'EVERY_DAY', m, '${title} ' || d || '-' || m from public.athlete_nutrition_plan_versions v,
    generate_series(${weekly ? 1 : 0}, ${weekly ? 7 : 0}) d, generate_series(1, ${meals}) m where v.title = '${title}';
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select m.id, 1, 'Ciclo', 100, 'G' from public.athlete_nutrition_meals m join public.athlete_nutrition_plan_versions v on v.id = m.version_id where v.title = '${title}';
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where title = '${title}';
  update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = '${SEEDS.coach}', reviewed_at = clock_timestamp(), review_note = 'Ciclo' where title = '${title}';`;
const versionIdOf = (title) => value(`select id from public.athlete_nutrition_plan_versions where title = '${title}'`);
const programOf = (uid) => value(`select p.id from public.athlete_programs p join public.athletes_profile a on a.id = p.athlete_id where a.user_id = '${uid}'`);

function seedSchedule() {
  seedUser(SEEDS.coach, 'f2s-coach', 'COACH');
  seedUser(SEEDS.athlete, 'f2s-athlete', 'ATHLETE');
  seedUser(SEEDS.athlete2, 'f2s-athlete2', 'ATHLETE');
  const athletes = [[SEEDS.athlete, SESSION.athlete], [SEEDS.athlete2, SESSION.athlete2]];
  queryLocal(`begin;
    update public.users_master set account_status = 'ACTIVE' where id in ('${SEEDS.coach}', '${SEEDS.athlete}', '${SEEDS.athlete2}');
    update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = '${SEEDS.coach}';
    ${athletes.map(([uid, sid]) => `
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values ('${sid}', '${uid}', now(), now(), 'aal1');
    update public.athletes_profile set coach_id = (select id from public.coaches_profile where user_id = '${SEEDS.coach}'),
      b2c_plan = 'EVOLUCION', is_onboarded = true, legal_accepted = true, full_name = 'F2 ciclo', gender = 'Masculino', age = 30, weight = 75, height = 178,
      goal = 'MAINTENANCE' where user_id = '${uid}';
    insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
    select id, coach_id, 'EVOLUCION', 'BOTH', 4, 'WEEK', now() - interval '2 days', now() + interval '26 days', 'ACTIVE' from public.athletes_profile where user_id = '${uid}';
    insert into public.athlete_nutrition_plans (athlete_id, program_id)
    select p.athlete_id, p.id from public.athlete_programs p join public.athletes_profile a on a.id = p.athlete_id where a.user_id = '${uid}';`).join('\n')}
    ${approvedSql(SEEDS.athlete, 'Ciclo semanal', `(now() at time zone '${TZ}')::date - 1`, true, 3)}
    ${approvedSql(SEEDS.athlete, 'Ciclo futura', `(now() at time zone '${TZ}')::date + 3`, true, 3)}
    ${approvedSql(SEEDS.athlete2, 'Ciclo clasica', `(now() at time zone '${TZ}')::date - 1`, false, 2)}
    ${approvedSql(SEEDS.athlete2, 'Ciclo vigente programada', `(now() at time zone '${TZ}')::date - 1`, false, 2)}
    update public.athlete_nutrition_plans n set active_version_id = (select id from public.athlete_nutrition_plan_versions where title = 'Ciclo semanal')
    from public.athletes_profile a where a.id = n.athlete_id and a.user_id = '${SEEDS.athlete}';
    update public.athlete_nutrition_plans n set active_version_id = (select id from public.athlete_nutrition_plan_versions where title = 'Ciclo clasica')
    from public.athletes_profile a where a.id = n.athlete_id and a.user_id = '${SEEDS.athlete2}';
    commit;`);
}

const checkinWeekly = () => {
  const version = versionIdOf('Ciclo semanal');
  const payload = value(`select jsonb_build_object('time_zone', '${TZ}', 'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '9000'),
    'training', jsonb_build_object('completed', 'YES'), 'plan_version_id', '${version}', 'resolved_day_type', 'EVERY_DAY',
    'meals', jsonb_agg(jsonb_build_object('meal_num', m.meal_number, 'status', 'YES', 'meal_id', m.id, 'plan_version_id', '${version}') order by m.meal_number))::text
    from public.athlete_nutrition_meals m where m.version_id = '${version}' and m.week_day = extract(isodow from (now() at time zone '${TZ}'))::int`);
  const r = asAthlete(SEEDS.athlete, SESSION.athlete, `select saved_payload->>'plan_version_id' from public.save_daily_discipline_checkin('${payload}'::jsonb);`);
  queryLocal(`delete from public.daily_logs where user_id = '${SEEDS.athlete}';`);
  return r;
};
const effectiveOf = (uid) => as(uid, `select public.genesis_get_effective_nutrition_plan('${programOf(uid)}', 'EVERY_DAY')->'effective_plan'->>'version_id';`);
const versionsHash = () => value(`select md5(string_agg(to_jsonb(v)::text, ',' order by v.id)) from public.athlete_nutrition_plan_versions v where v.title like 'Ciclo %'`);

function cycleSchedule() {
  const { migration, revert, applied } = F2_MIGRATIONS.schedule;
  if (value(F2_MIGRATIONS.proposals.applied) !== 'true') fail('la vigencia futura requiere la migración de propuestas aplicada.');
  if (value(applied) !== 'false') fail('la migración de vigencia futura ya está aplicada: el ciclo parte de su base.');
  console.log('F2 · ciclo de la migración de vigencia futura (genesis-f2)');
  const a = fingerprint();
  const aEx = fingerprint([], { column: PRESERVED_COLUMN, index: PRESERVED_INDEX });
  run(migration);
  run(revert);
  check('E1', 'sin programaciones: aplicar y revertir devuelve EXACTAMENTE el catálogo previo (columna vacía retirada)', fingerprint() === a, `${a}\n             vs ${fingerprint()}`);
  seedSchedule();
  const weekly = versionIdOf('Ciclo semanal');
  const future = versionIdOf('Ciclo futura');
  const classic = versionIdOf('Ciclo clasica');
  const promoted = versionIdOf('Ciclo vigente programada');
  const base = checkinWeekly();
  check('S1', 'base (antes de F2): Disciplina NO puede registrar un plan de 7 días (defecto previo documentado)',
    base.startsWith('ERR') && /meal records do not match/.test(base), base);
  check('S2', 'base: las versiones vigentes son las seleccionadas', effectiveOf(SEEDS.athlete) === `OK:${weekly}` && effectiveOf(SEEDS.athlete2) === `OK:${classic}`);

  run(migration);
  check('B1', 'aplicar: ninguna versión vigente cambia', effectiveOf(SEEDS.athlete) === `OK:${weekly}` && effectiveOf(SEEDS.athlete2) === `OK:${classic}`);
  const fixed = checkinWeekly();
  check('B2', 'aplicar: Disciplina registra el plan de 7 días con las comidas de hoy', fixed === `OK:${weekly}`, fixed);
  const rev = value(`select selection_revision from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${SEEDS.athlete}'`);
  const scheduled = as(SEEDS.coach, `select public.genesis_schedule_nutrition_version('${programOf(SEEDS.athlete)}', '${future}', ${rev})->>'scheduled_version_id';`);
  check('B3', 'aplicar: el coach programa la versión futura y hoy sigue la actual', scheduled === `OK:${future}` && effectiveOf(SEEDS.athlete) === `OK:${weekly}`, scheduled);
  queryLocal(`update public.athlete_nutrition_plans n set scheduled_version_id = '${promoted}' from public.athletes_profile a where a.id = n.athlete_id and a.user_id = '${SEEDS.athlete2}';`);
  check('B4', 'aplicar: una programación cuya fecha ya llegó es la vigente (resolutor único)', effectiveOf(SEEDS.athlete2) === `OK:${promoted}`);
  const versions = versionsHash();
  const b = fingerprint();
  let rejected = false;
  try { run(migration); } catch { rejected = true; }
  check('B5', 'reaplicar sobre la migración aplicada: el preflight lo detiene', rejected);

  run(revert);
  const c = fingerprint([], { column: PRESERVED_COLUMN, index: PRESERVED_INDEX });
  check('C1', 'revertir: catálogo idéntico a la base salvo la columna de programaciones conservada', c === aEx, `${aEx}\n             vs ${c}`);
  check('C2', 'revertir: la programación ya vigente se consolida y el atleta conserva su plan de hoy',
    effectiveOf(SEEDS.athlete2) === `OK:${promoted}`
    && value(`select (active_version_id = '${promoted}' and scheduled_version_id is null)::text from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${SEEDS.athlete2}'`) === 'true');
  check('C3', 'revertir: la programación futura se conserva (inerte) y hoy sigue la actual',
    effectiveOf(SEEDS.athlete) === `OK:${weekly}`
    && value(`select scheduled_version_id from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${SEEDS.athlete}'`) === future);
  check('C4', 'revertir: versiones intactas (ninguna se borra ni se modifica)', versionsHash() === versions);
  const reverted = checkinWeekly();
  check('C5', 'revertir: vuelve el comportamiento anterior de Disciplina (por eso la interfaz de F2 se retira antes)', reverted.startsWith('ERR'), reverted);

  run(migration);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b}\n             vs ${d}`);
  check('D2', 'reaplicar: la programación conservada vuelve a regir en su fecha y hoy sigue la actual',
    effectiveOf(SEEDS.athlete) === `OK:${weekly}` && value(`select private.genesis_nutrition_effective_version_id(n.id, ((now() at time zone '${TZ}')::date + 3)::timestamp at time zone '${TZ}') from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${SEEDS.athlete}'`) === future);
  const again = checkinWeekly();
  check('D3', 'reaplicar: Disciplina vuelve a registrar el plan de 7 días', again === `OK:${weekly}`, again);
  return { a, b, c, d, aEx };
}

// ---------------------------------------------------------------------------------------------------- cola de vigencias
const planOf = (uid) => value(`select n.id from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${uid}'`);
const revisionOf = (uid) => value(`select selection_revision from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where a.user_id = '${uid}'`);
const effectiveAt = (uid, daysAhead) => value(`select private.genesis_nutrition_effective_version_id('${planOf(uid)}',
  (((now() at time zone '${TZ}')::date + ${daysAhead})::timestamp at time zone '${TZ}') + interval '1 hour')`);
const queueHash = () => value(`select coalesce(md5(string_agg(version_id::text || plan_id::text, ',' order by version_id)), '') from ${QUEUE_TABLE}`);

function cycleQueue() {
  const { migration, revert, applied } = F2_MIGRATIONS.queue;
  if (value(F2_MIGRATIONS.schedule.applied) !== 'true') fail('la cola requiere la vigencia futura aplicada.');
  if (value(applied) !== 'false') fail('la cola ya está aplicada: el ciclo parte de su base.');
  console.log('F2 · ciclo de la migración de la cola de vigencias (genesis-f2)');
  const a = fingerprint();
  const aEx = fingerprint([QUEUE_TABLE]);
  run(migration);
  run(revert);
  check('E1', 'cola vacía: aplicar y revertir devuelve EXACTAMENTE el catálogo previo (tabla vacía retirada)', fingerprint() === a, `${a}\n             vs ${fingerprint()}`);
  seedSchedule();
  const weekly = versionIdOf('Ciclo semanal');
  const future = versionIdOf('Ciclo futura');
  const promoted = versionIdOf('Ciclo vigente programada');
  // Estado de la base (modelo de una sola programada): la futura en la columna y, en el otro plan, una ya vigente.
  const scheduled = as(SEEDS.coach, `select public.genesis_schedule_nutrition_version('${programOf(SEEDS.athlete)}', '${future}', ${revisionOf(SEEDS.athlete)})->>'scheduled_version_id';`);
  queryLocal(`update public.athlete_nutrition_plans n set scheduled_version_id = '${promoted}' from public.athletes_profile a where a.id = n.athlete_id and a.user_id = '${SEEDS.athlete2}';`);
  check('Q0', 'base: una programada futura y otra ya vigente (modelo de una sola)', scheduled === `OK:${future}` && effectiveOf(SEEDS.athlete2) === `OK:${promoted}`, scheduled);
  const occupied = as(SEEDS.coach, `select public.genesis_repeat_nutrition_week('${programOf(SEEDS.athlete)}', '${weekly}', (now() at time zone '${TZ}')::date + 10, null, ${revisionOf(SEEDS.athlete)})->>'version_id';`);
  check('Q1', 'base: «Repetir semana» con otra programada se rechaza (motivo de esta migración)', /GENESIS_NUTRITION_SCHEDULE_OCCUPIED/.test(occupied), occupied);

  run(migration);
  check('B1', 'aplicar: ninguna versión vigente cambia', effectiveOf(SEEDS.athlete) === `OK:${weekly}` && effectiveOf(SEEDS.athlete2) === `OK:${promoted}`);
  check('B2', 'aplicar: las dos programaciones pasan a la cola y la columna desaparece',
    value(`select count(*) from ${QUEUE_TABLE}`) === '2'
    && value("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'athlete_nutrition_plans' and column_name = 'scheduled_version_id'") === '0');
  const r1 = as(SEEDS.coach, `select public.genesis_repeat_nutrition_week('${programOf(SEEDS.athlete)}', '${future}', (now() at time zone '${TZ}')::date + 10, (now() at time zone '${TZ}')::date + 17, ${revisionOf(SEEDS.athlete)})->>'version_id';`);
  const r2 = as(SEEDS.coach, `select public.genesis_repeat_nutrition_week('${programOf(SEEDS.athlete)}', '${future}', (now() at time zone '${TZ}')::date + 17, (now() at time zone '${TZ}')::date + 24, ${revisionOf(SEEDS.athlete)})->>'version_id';`);
  check('B3', 'aplicar: «Repetir semana» se encadena (dos semanas más tras la programada)', r1.startsWith('OK:') && r2.startsWith('OK:'), `${r1} ${r2}`);
  check('B4', 'aplicar: el resolutor elige la programada que ya empezó más reciente en cada fecha',
    effectiveAt(SEEDS.athlete, 0) === weekly && effectiveAt(SEEDS.athlete, 3) === future
    && effectiveAt(SEEDS.athlete, 10) === r1.slice(3) && effectiveAt(SEEDS.athlete, 18) === r2.slice(3));
  const queue = queueHash();
  const versions = versionsHash();
  const b = fingerprint();
  let rejected = false;
  try { run(migration); } catch { rejected = true; }
  check('B5', 'reaplicar sobre la migración aplicada: el preflight lo detiene', rejected);

  run(revert);
  const c = fingerprint([QUEUE_TABLE]);
  check('C1', 'revertir: catálogo idéntico a la vigencia futura salvo la cola conservada', c === aEx, `${aEx}\n             vs ${c}`);
  check('C2', 'revertir: la ya vigente se consolida y nadie cambia de plan hoy',
    effectiveOf(SEEDS.athlete) === `OK:${weekly}` && effectiveOf(SEEDS.athlete2) === `OK:${promoted}`
    && value(`select active_version_id from public.athlete_nutrition_plans where id = '${planOf(SEEDS.athlete2)}'`) === promoted);
  check('C3', 'revertir: la próxima programada vuelve a la columna; la cola y las versiones se conservan',
    value(`select scheduled_version_id from public.athlete_nutrition_plans where id = '${planOf(SEEDS.athlete)}'`) === future
    && queueHash() === queue && versionsHash() === versions);

  run(migration);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b}\n             vs ${d}`);
  check('D2', 'reaplicar: cola reutilizada; las semanas encadenadas vuelven a regir en su fecha',
    queueHash() === queue && effectiveAt(SEEDS.athlete, 10) === r1.slice(3) && effectiveAt(SEEDS.athlete, 18) === r2.slice(3) && effectiveAt(SEEDS.athlete, 0) === weekly);
  return { a, b, c, d, aEx };
}

// ---------------------------------------------------------------------------------------------------- ajustes de la revisión
function cycleAdjust() {
  const { migration, revert, applied } = F2_MIGRATIONS.adjust;
  if (value(F2_MIGRATIONS.queue.applied) !== 'true') fail('los ajustes requieren las tres migraciones anteriores de F2.');
  if (value(applied) !== 'false') fail('los ajustes ya están aplicados: el ciclo parte de su base.');
  console.log('F2 · ciclo de la migración de ajustes de la revisión de cierre (genesis-f2)');
  const a = fingerprint();
  const aEx = fingerprint([], { columns: ADJUST_COLUMNS });
  run(migration);
  run(revert);
  check('E1', 'sin aclaraciones ni confirmaciones: aplicar y revertir devuelve EXACTAMENTE el catálogo previo', fingerprint() === a, `${a}\n             vs ${fingerprint()}`);
  seed();
  const athlete = athleteId();
  // Revisión 1 con actividad y una alergia no reconocida (la semilla ya trae una revisión con LIGHT y «Ninguna»).
  queryLocal(`begin; update private.nutrition_survey_answers set answers = answers || '{"allergies":"kiwi"}'::jsonb where athlete_id = '${athlete}' and revision = 1; commit;`);
  run(migration);
  const b = fingerprint();
  queryLocal(`begin; insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    select athlete_id, 2, answers - 'activityLevel' - 'trainingSessions' from private.nutrition_survey_answers where athlete_id = '${athlete}' and revision = 1;
    update private.nutrition_survey_requests set revision = 2 where athlete_id = '${athlete}'; commit;`);
  const inherited = value(`select (answers->>'activityLevel') || '/' || (answers #>> '{activitySource,revision}') from private.nutrition_survey_answers where athlete_id = '${athlete}' and revision = 2`);
  check('B1', 'aplicar: una revisión sin actividad hereda la última declarada con su revisión de origen', inherited === 'LIGHT/1', inherited);
  const job = queryLocal(`select id, revision from private.nutrition_proposals where athlete_id = '${athlete}' and survey_revision = 2`)[0];
  const clarified = as(SEEDS.coach, `select public.genesis_nutrition_proposal('CLARIFY_ALLERGIES', '${athlete}', '${job[0]}', ${job[1]},
    '{"clarifications":[{"term":"kiwi","avoid":true,"note":"Excluir kiwi"}]}'::jsonb)->>'pendingAllergies';`);
  check('B2', 'aplicar: el coach registra la aclaración de la alergia no reconocida', clarified === 'OK:[]', clarified);
  const data = value(`select md5(string_agg(x, ',' order by x)) from (select to_jsonb(p)::text x from private.nutrition_proposals p
    union all select to_jsonb(s)::text from private.nutrition_survey_answers s) t`);
  let rejected = false;
  try { run(migration); } catch { rejected = true; }
  check('B3', 'reaplicar sobre la migración aplicada: el preflight lo detiene', rejected);

  run(revert);
  const c = fingerprint([], { columns: ADJUST_COLUMNS });
  check('C1', 'revertir: catálogo idéntico al previo salvo las columnas de aclaraciones conservadas', c === aEx, `${aEx}\n             vs ${c}`);
  check('C2', 'revertir: respuestas (con su actividad heredada) y aclaraciones CONSERVADAS', value(`select md5(string_agg(x, ',' order by x)) from (select to_jsonb(p)::text x from private.nutrition_proposals p
    union all select to_jsonb(s)::text from private.nutrition_survey_answers s) t`) === data);
  run(migration);
  const d = fingerprint();
  check('D1', 'reaplicar: mismo catálogo que la primera aplicación', d === b, `${b}\n             vs ${d}`);
  check('D2', 'reaplicar: la aclaración conservada vuelve a contar (sin alergias pendientes)',
    value(`select cardinality(private.genesis_nutrition_pending_allergies(p)) from private.nutrition_proposals p where id = '${job[0]}'`) === '0');
  return { a, b, c, d, aEx };
}

function cleanup() {
  const ids = Object.values(SEEDS).map((id) => `'${id}'`).join(',');
  queryLocal(`begin;
    delete from public.daily_logs where user_id in (${ids});
    delete from public.system_notifications where recipient_id in (${ids});
    delete from public.athletes_profile where user_id in (${ids});
    delete from public.coaches_profile where user_id in (${ids});
    delete from public.users_master where id in (${ids});
    delete from auth.users where id in (${ids});
    commit;`);
  const left = value(`select coalesce(string_agg(format('%s=%s', t, n), ' '), '') from (
      select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text::int n
      from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname in ('public','private') and c.relkind = 'r'
        and c.oid::regclass::text <> 'private.nutrition_food_catalog') x where n > 0`);
  check('L', 'limpieza: 0 filas de prueba en public/private (el catálogo de referencia se conserva)', left === '', left);
}

try {
  assertLocalTarget();
  if (value("select count(*) from auth.users where email like 'f0-%@example.test'") !== '0') fail('el laboratorio tiene cuentas f0-* antes de empezar.');
  const which = process.argv[2] ?? 'proposals';
  if (!['proposals', 'schedule', 'queue', 'adjust', 'all'].includes(which)) fail('uso: f2-migration-cycle.mjs proposals|schedule|queue|adjust|all');
  let prints;
  if (which === 'all') {
    // Base sin F2 → propuestas (ciclo completo) → vigencia futura (ciclo completo). Termina con las dos aplicadas.
    prints = cycleProposals();
    cleanup();
    prints = cycleSchedule();
    cleanup();
    prints = cycleQueue();
    cleanup();
    prints = cycleAdjust();
  } else {
    prints = ({ proposals: cycleProposals, schedule: cycleSchedule, queue: cycleQueue, adjust: cycleAdjust })[which]();
  }
  cleanup();
  console.log(`\nHuellas  A base ${prints.a}\n         B F2   ${prints.b}\n         C rev  ${prints.c} (sin tablas conservadas; base: ${prints.aEx})\n         D F2   ${prints.d}`);
  console.log(`F2 · ciclo: ${results.filter(Boolean).length}/${results.length} correctas. El laboratorio queda con la migración aplicada.`);
  process.exit(results.every(Boolean) ? 0 : 1);
} catch (error) {
  try { cleanup(); } catch { /* el error original es el relevante */ }
  fail(error.message);
}

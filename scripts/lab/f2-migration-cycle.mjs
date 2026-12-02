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
});
const PRESERVED = ['private.nutrition_proposals', 'private.nutrition_meal_locks'];

const fp = (exclude = []) => {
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
  (select md5(coalesce(string_agg(schemaname || '.' || indexname || ':' || indexdef, ',' order by schemaname, indexname), '')) from pg_indexes where schemaname in ('public','private') and schemaname || '.' || tablename not in (${ex})),
  (select md5(coalesce(string_agg(c.oid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by c.oid::regclass::text, a.attnum), '')) from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public','private') and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and c.oid::regclass::text not in (${ex}))
)`.replace(/\n/g, ' ');
};

const fingerprint = (exclude = []) => queryLocal(fp(exclude))[0].join('|');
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

function cleanup() {
  const ids = Object.values(SEEDS).map((id) => `'${id}'`).join(',');
  queryLocal(`begin;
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
  if (!['proposals'].includes(which)) fail('uso: f2-migration-cycle.mjs proposals');
  const prints = cycleProposals();
  cleanup();
  console.log(`\nHuellas  A base ${prints.a}\n         B F2   ${prints.b}\n         C rev  ${prints.c} (sin tablas conservadas; base: ${prints.aEx})\n         D F2   ${prints.d}`);
  console.log(`F2 · ciclo: ${results.filter(Boolean).length}/${results.length} correctas. El laboratorio queda con la migración aplicada.`);
  process.exit(results.every(Boolean) ? 0 : 1);
} catch (error) {
  try { cleanup(); } catch { /* el error original es el relevante */ }
  fail(error.message);
}

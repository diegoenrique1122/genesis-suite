-- GENESIS OS — F2 (lote de actualización, dic 2026) · Propuesta automática de El Arquitecto, candados y catálogo.
--
-- Qué cambia:
--   1. private.nutrition_proposals: una propuesta por (atleta, revisión de la encuesta) = tarea de revisión del coach.
--      La crea un disparador en la MISMA transacción que inserta la revisión (respuesta del atleta, cambio de objetivo o
--      reevaluación aprobados: los tres insertan una revisión en private.nutrition_survey_answers, así que es un único
--      evento normalizado). No depende de que el coach esté conectado ni de un efecto de la interfaz.
--      Estados: PENDING (falta calcular), READY (borrador creado), REVIEW_REQUIRED (ficha sin cifras), BLOCKED (sin coach,
--      coach de solo lectura, asignación incoherente, sin programa nutricional o programa no editable), SUPERSEDED (llegó
--      una revisión más nueva), IN_REVIEW (borrador enviado a revisión) y CLOSED (aprobado, rechazado o cerrado).
--   2. public.genesis_nutrition_proposal(acción, atleta, propuesta, revisión esperada, datos): READ, PREPARE (explícita,
--      solo la revisión vigente), FULFILL (persiste el resultado del motor, atómico e idempotente), REGENERATE, LOCK,
--      UNLOCK, SET_PRECISION y CLOSE. El servidor valida origen, propietario, permisos, estado, revisión vigente y que las
--      cifras coincidan con las reglas del motor calculadas aquí con los datos actuales (un resultado obsoleto se rechaza).
--   3. private.nutrition_meal_locks: candados por la clave estable de la comida (día, tipo de día, número de comida).
--      private.genesis_nutrition_write (SAVE) rechaza cambiar o quitar una comida fijada y deja traza del ajuste manual.
--   4. Catálogo de referencia: preparation_state (RAW, DRY, COOKED, DRAINED o NULL = no documentado) solo cuando la
--      descripción USDA lo dice. public.genesis_nutrition_food_catalog: lo devuelve, lo puede leer el atleta (lo necesita para
--      generar su propuesta) y se cierra el hueco de un rol nulo.
--
-- Qué NO cambia: ninguna versión, comida, plan, selección, encuesta, reevaluación ni historial existente; no se generan
-- propuestas para revisiones anteriores (solo las nuevas y la acción explícita PREPARE sobre la revisión vigente). Disciplina,
-- Women's, entrenamiento, F0, fotos y F1 no se tocan. Sin sugerencias de suplementos.
-- Reversión: supabase/rollbacks/20261202005535_genesis_f2_nutrition_proposals.revert.sql (conserva las tablas nuevas y sus
-- filas: borradores y auditoría no se borran).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)') is null
     or to_regprocedure('public.genesis_nutrition_food_catalog(text)') is null
     or to_regprocedure('public.genesis_nutrition_survey(uuid,text,integer,jsonb)') is null
     or to_regclass('private.nutrition_survey_answers') is null
     or to_regclass('private.nutrition_food_catalog') is null
     or to_regprocedure('private.genesis_profile_notification(uuid,text,text,uuid,text,text)') is null then
    raise exception 'GENESIS_F2_PROPOSALS_BASELINE_MISSING';
  end if;
  if to_regprocedure('public.genesis_coach_athlete_capacity()') is null
     or to_regprocedure('private.genesis_goal_code(text)') is null then
    raise exception 'GENESIS_F2_REQUIRES_F0_F1';
  end if;
  if to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is not null then
    raise exception 'GENESIS_F2_PROPOSALS_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ tablas
-- IF NOT EXISTS: la reversión conserva estas tablas (auditoría) y la reaplicación las reutiliza.
create table if not exists private.nutrition_proposals (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes_profile(id) on delete cascade,
  source_key text not null check (source_key ~ '^SURVEY:[1-9][0-9]{0,8}$'),
  survey_revision integer not null check (survey_revision between 1 and 1000000000),
  -- Referencias informativas SIN clave foránea: el disparador de la encuesta (que ya bloquea la fila del atleta) no debe
  -- tomar bloqueos de clave sobre el programa ni el coach, que otras operaciones bloquean antes que al atleta (evita
  -- interbloqueos). La elegibilidad se vuelve a resolver en cada acción; nunca se confía en estos valores.
  program_id uuid,
  coach_id uuid,
  state text not null default 'PENDING'
    check (state in ('PENDING','READY','REVIEW_REQUIRED','BLOCKED','SUPERSEDED','IN_REVIEW','CLOSED')),
  block_reason text
    check (block_reason in ('NO_COACH','COACH_READ_ONLY','ASSIGNMENT_MISMATCH','NO_NUTRITION_PROGRAM','PROGRAM_NOT_WRITABLE')),
  engine_status text check (engine_status in ('READY','REVIEW_REQUIRED','PROFESSIONAL_REVIEW','INFEASIBLE')),
  version_id uuid references public.athlete_nutrition_plan_versions(id) on delete set null,
  rationale jsonb check (rationale is null or (jsonb_typeof(rationale) = 'object' and octet_length(rationale::text) <= 65536)),
  engine_version text check (engine_version is null or length(engine_version) between 1 and 100),
  rules_version text check (rules_version is null or length(rules_version) between 1 and 100),
  precision_mode text not null default 'GOOD' check (precision_mode in ('OPTIMAL','BETTER','GOOD','HABITS')),
  attempts integer not null default 0 check (attempts between 0 and 1000),
  revision integer not null default 1 check (revision between 1 and 1000000000),
  trace jsonb not null default '[]'::jsonb check (jsonb_typeof(trace) = 'array' and jsonb_array_length(trace) <= 200),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint nutrition_proposals_source_key unique (athlete_id, source_key),
  constraint nutrition_proposals_revision_key check (source_key = 'SURVEY:' || survey_revision),
  constraint nutrition_proposals_block_chk check (state <> 'BLOCKED' or block_reason is not null)
);
alter table private.nutrition_proposals drop constraint if exists nutrition_proposals_program_id_fkey;
alter table private.nutrition_proposals drop constraint if exists nutrition_proposals_coach_id_fkey;
create index if not exists nutrition_proposals_athlete_idx on private.nutrition_proposals (athlete_id, survey_revision desc);
create index if not exists nutrition_proposals_version_idx on private.nutrition_proposals (version_id) where version_id is not null;
create index if not exists nutrition_proposals_open_coach_idx on private.nutrition_proposals (coach_id, created_at desc)
  where state in ('PENDING','READY','REVIEW_REQUIRED');
create index if not exists nutrition_proposals_program_idx on private.nutrition_proposals (program_id) where program_id is not null;
comment on table private.nutrition_proposals is
  'F2 · Propuesta automática de El Arquitecto por (atleta, revisión de encuesta) y tarea de revisión del coach. Sin datos de Women''s.';

create table if not exists private.nutrition_meal_locks (
  version_id uuid not null references public.athlete_nutrition_plan_versions(id) on delete cascade,
  week_day smallint not null check (week_day between 0 and 7),
  day_type text not null check (day_type in ('EVERY_DAY','TRAINING_DAY','REST_DAY')),
  meal_number integer not null check (meal_number between 1 and 20),
  locked_by uuid references public.users_master(id) on delete set null,
  locked_at timestamptz not null default clock_timestamp(),
  primary key (version_id, week_day, day_type, meal_number)
);
create index if not exists nutrition_meal_locks_locked_by_idx on private.nutrition_meal_locks (locked_by) where locked_by is not null;
comment on table private.nutrition_meal_locks is
  'F2 · Comidas fijadas de un borrador por su clave estable (día, tipo de día, número). SAVE no puede cambiarlas.';

alter table private.nutrition_proposals enable row level security;
alter table private.nutrition_meal_locks enable row level security;
revoke all on table private.nutrition_proposals, private.nutrition_meal_locks from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ catálogo
alter table private.nutrition_food_catalog add column if not exists preparation_state text
  check (preparation_state is null or preparation_state in ('RAW','DRY','COOKED','DRAINED'));
comment on column private.nutrition_food_catalog.preparation_state is
  'F2 · Estado al que corresponden los valores por 100 g según la descripción USDA. NULL = no documentado. Nunca se convierte crudo/cocido.';
update private.nutrition_food_catalog c set preparation_state = v.state
from (values
  ('USDA_FDC:168878', 'COOKED'), ('USDA_FDC:168483', 'COOKED'), ('USDA_FDC:173735', 'COOKED'), ('USDA_FDC:173757', 'COOKED'),
  ('USDA_FDC:172421', 'COOKED'), ('USDA_FDC:170093', 'COOKED'), ('USDA_FDC:169737', 'COOKED'), ('USDA_FDC:168917', 'COOKED'),
  ('USDA_FDC:171794', 'COOKED'), ('USDA_FDC:173424', 'COOKED'), ('USDA_FDC:171481', 'COOKED'), ('USDA_FDC:171477', 'COOKED'),
  ('USDA_FDC:175168', 'COOKED'), ('USDA_FDC:169967', 'COOKED'),
  ('USDA_FDC:173904', 'DRY'),
  ('USDA_FDC:171705', 'RAW'), ('USDA_FDC:173944', 'RAW'), ('USDA_FDC:171688', 'RAW'), ('USDA_FDC:168462', 'RAW'),
  ('USDA_FDC:171986', 'DRAINED')
) as v(code, state)
where c.source_code = v.code and c.preparation_state is distinct from v.state;

create or replace function public.genesis_nutrition_food_catalog(p_query text default null::text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  q text := lower(btrim(coalesce(p_query, '')));
  actor_role text;
begin
  select role::text into actor_role from public.users_master
  where id = auth.uid() and account_status::text = 'ACTIVE';
  -- F2: un rol nulo (sin sesión o cuenta inactiva) ya no pasa; el atleta lee el catálogo de referencia para su propuesta.
  if actor_role is null or actor_role not in ('COACH','SUPER_ADMIN','ATHLETE') then
    raise exception 'GENESIS_NUTRITION_CATALOG_FORBIDDEN' using errcode = '42501';
  end if;
  if length(q) > 100 then
    raise exception 'GENESIS_NUTRITION_CATALOG_QUERY_INVALID' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'sourceCode', c.source_code, 'fdcId', c.fdc_id, 'name', c.name_es,
      'description', c.description_en, 'aliases', c.aliases, 'category', c.category,
      'allergens', c.allergens, 'defaultGrams', c.default_grams, 'basisGrams', c.basis_grams,
      'calories', c.calories_kcal, 'protein', c.protein_g, 'carbs', c.carbs_g, 'fat', c.fat_g,
      'preparationState', c.preparation_state,
      'sourceName', c.source_name, 'sourceVersion', c.source_version,
      'sourceUrl', c.source_url, 'verifiedAt', c.verified_at
    ) order by c.name_es)
    from private.nutrition_food_catalog c
    where c.active and (q = '' or lower(c.name_es) like '%' || q || '%'
      or lower(c.description_en) like '%' || q || '%'
      or lower(array_to_string(c.aliases, ' ')) like '%' || q || '%')
  ), '[]'::jsonb);
end;
$function$;

-- ------------------------------------------------------------------------------------------------ auxiliares
-- Traza acotada (las 200 entradas más recientes).
create or replace function private.genesis_nutrition_trace_push(p_trace jsonb, p_kind text, p_actor uuid, p_extra jsonb default '{}'::jsonb)
returns jsonb
language sql
volatile
set search_path to ''
as $$
  select (case when jsonb_array_length(coalesce(p_trace, '[]'::jsonb)) >= 200 then p_trace - 0 else coalesce(p_trace, '[]'::jsonb) end)
    || jsonb_build_array(jsonb_build_object('at', clock_timestamp(), 'kind', p_kind, 'actor', p_actor) || coalesce(p_extra, '{}'::jsonb));
$$;

create or replace function private.genesis_nutrition_proposal_trace(p_version uuid, p_kind text, p_actor uuid, p_draft_revision integer)
returns void
language sql
volatile
set search_path to ''
as $$
  update private.nutrition_proposals
  set trace = private.genesis_nutrition_trace_push(trace, p_kind, p_actor, jsonb_build_object('draftRevision', p_draft_revision)),
      updated_at = clock_timestamp()
  where version_id = p_version;
$$;

-- Reglas del motor (espejo de src/utils/nutritionRules.js, misma versión): el servidor recalcula los objetivos con los datos
-- ACTUALES del perfil y la revisión de la encuesta. Solo valida; el rationale completo lo produce el motor.
create or replace function private.genesis_nutrition_engine_targets(p_athlete uuid, p_revision integer)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  a public.athletes_profile%rowtype;
  v_activity text;
  v_factor numeric;
  v_sex text;
  v_code text;
  v_missing text[] := '{}';
  v_resting numeric;
  v_budget numeric;
  v_protein numeric;
  v_fat numeric;
  v_rest numeric;
begin
  select * into a from public.athletes_profile where id = p_athlete;
  select s.answers->>'activityLevel' into v_activity
  from private.nutrition_survey_answers s where s.athlete_id = p_athlete and s.revision = p_revision;
  v_factor := case v_activity when 'SEDENTARY' then 1.2 when 'LIGHT' then 1.375 when 'MODERATE' then 1.55
    when 'HIGH' then 1.725 when 'VERY_HIGH' then 1.9 end;
  v_sex := case when upper(btrim(coalesce(a.gender, ''))) in ('FEMALE','FEMENINO','MUJER') then 'FEMALE'
    when upper(btrim(coalesce(a.gender, ''))) in ('MALE','MASCULINO','HOMBRE') then 'MALE' end;
  v_code := private.genesis_goal_code(a.goal);
  if a.age is null or a.age <= 0 then v_missing := v_missing || 'age'::text; end if;
  if a.weight is null or a.weight <= 0 then v_missing := v_missing || 'weight'::text; end if;
  if a.height is null or a.height <= 0 then v_missing := v_missing || 'height'::text; end if;
  if v_sex is null then v_missing := v_missing || 'sex'::text; end if;
  if v_factor is null then v_missing := v_missing || 'activityLevel'::text; end if;
  if v_code is null then v_missing := v_missing || 'goal'::text; end if;
  if cardinality(v_missing) > 0 then
    return jsonb_build_object('status', 'REVIEW_REQUIRED', 'missing', to_jsonb(v_missing));
  end if;
  if a.age not between 18 and 75 or a.weight not between 35 and 250 or a.height not between 130 and 220 then
    return jsonb_build_object('status', 'PROFESSIONAL_REVIEW');
  end if;
  v_resting := (10 * a.weight) + (6.25 * a.height) - (5 * a.age) + case v_sex when 'MALE' then 5 else -161 end;
  v_budget := round(v_resting * v_factor * case v_code when 'FAT_LOSS' then 0.9 when 'MUSCLE_GAIN' then 1.1 else 1 end);
  v_protein := round(a.weight * case v_code when 'FAT_LOSS' then 2 else 1.8 end);
  v_fat := round(a.weight * 0.8);
  v_rest := v_budget - (v_protein * 4) - (v_fat * 9);
  if v_rest < 0 then
    return jsonb_build_object('status', 'INFEASIBLE');
  end if;
  return jsonb_build_object('status', 'READY', 'rulesVersion', 'nutrition-rules/2026-12-v1', 'goal', v_code,
    'calories', v_budget, 'protein', v_protein, 'carbs', round(v_rest / 4), 'fat', v_fat);
end;
$$;

-- ¿Coinciden los objetivos de un borrador con el cálculo del servidor (±1 por redondeo)? NULL o ausentes = no.
create or replace function private.genesis_nutrition_targets_match(p_draft jsonb, p_server jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce(p_server->>'status' = 'READY'
    and abs((p_draft->>'target_calories_kcal')::numeric - (p_server->>'calories')::numeric) <= 1
    and abs((p_draft->>'target_protein_g')::numeric - (p_server->>'protein')::numeric) <= 1
    and abs((p_draft->>'target_carbs_g')::numeric - (p_server->>'carbs')::numeric) <= 1
    and abs((p_draft->>'target_fat_g')::numeric - (p_server->>'fat')::numeric) <= 1, false);
$$;

-- Programa y coach que pueden recibir la propuesta ahora. block_reason nulo = elegible.
create or replace function private.genesis_nutrition_proposal_eligibility(p_athlete uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $$
declare
  a public.athletes_profile%rowtype;
  p public.athlete_programs%rowtype;
  c public.coaches_profile%rowtype;
  v_reason text;
begin
  select * into a from public.athletes_profile where id = p_athlete;
  select * into p from public.athlete_programs
  where athlete_id = p_athlete and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED')
  order by created_at desc limit 1;
  if a.coach_id is not null then
    select * into c from public.coaches_profile where id = a.coach_id;
  end if;
  if a.coach_id is null or c.id is null or not exists (
       select 1 from public.users_master u where u.id = c.user_id and u.account_status::text = 'ACTIVE') then
    v_reason := 'NO_COACH';
  elsif c.b2b_plan is null or c.b2b_plan not in ('EVOLUCION','ELITE') then
    v_reason := 'COACH_READ_ONLY';
  elsif p.id is null or p.service_focus is null or p.service_focus not in ('NUTRITION','BOTH') then
    v_reason := 'NO_NUTRITION_PROGRAM';
  elsif p.coach_id is distinct from a.coach_id then
    v_reason := 'ASSIGNMENT_MISMATCH';
  elsif p.status not in ('SCHEDULED','ACTIVE') or p.ends_at is null or p.ends_at <= clock_timestamp() then
    v_reason := 'PROGRAM_NOT_WRITABLE';
  end if;
  return jsonb_build_object('program_id', p.id, 'coach_id', a.coach_id, 'coach_user', c.user_id, 'block_reason', v_reason);
end;
$$;

-- Firma comparable de una comida: la del payload y la guardada producen el mismo JSON si el contenido es igual.
create or replace function private.genesis_nutrition_meal_signature(p_meal jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select jsonb_build_object(
    'title', p_meal->>'title',
    'local_time', ((p_meal->>'local_time')::time)::text,
    'instructions', coalesce(p_meal->>'instructions', ''),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', (i->>'position')::integer, 'food_name', i->>'food_name', 'quantity', (i->>'quantity')::numeric,
        'quantity_unit', i->>'quantity_unit', 'portion_description', i->>'portion_description',
        'preparation', coalesce(i->>'preparation', ''),
        'calories_kcal', (i->>'calories_kcal')::numeric, 'protein_g', (i->>'protein_g')::numeric,
        'carbs_g', (i->>'carbs_g')::numeric, 'fat_g', (i->>'fat_g')::numeric,
        'nutrient_source', coalesce(i->>'nutrient_source', 'COACH_DECLARED'), 'source_reference', i->>'source_reference'
      ) order by (i->>'position')::integer)
      from jsonb_array_elements(case when jsonb_typeof(p_meal->'items') = 'array' then p_meal->'items' else '[]'::jsonb end) i
    ), '[]'::jsonb));
$$;

create or replace function private.genesis_nutrition_meal_row_signature(p_meal_id uuid)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select jsonb_build_object(
    'title', m.title,
    'local_time', m.local_time::text,
    'instructions', m.instructions,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', i.position, 'food_name', i.food_name, 'quantity', i.quantity,
        'quantity_unit', i.quantity_unit, 'portion_description', i.portion_description,
        'preparation', i.preparation,
        'calories_kcal', i.calories_kcal, 'protein_g', i.protein_g, 'carbs_g', i.carbs_g, 'fat_g', i.fat_g,
        'nutrient_source', i.nutrient_source, 'source_reference', i.source_reference
      ) order by i.position)
      from public.athlete_nutrition_meal_items i where i.meal_id = m.id
    ), '[]'::jsonb))
  from public.athlete_nutrition_meals m where m.id = p_meal_id;
$$;

-- Candados: cada comida fijada debe llegar en el payload con la misma clave y el mismo contenido.
create or replace function private.genesis_nutrition_assert_meal_locks(p_version uuid, p_meals jsonb)
returns void
language plpgsql
stable
set search_path to ''
as $$
declare
  l private.nutrition_meal_locks%rowtype;
  v_meal_id uuid;
  v_payload jsonb;
begin
  for l in select * from private.nutrition_meal_locks where version_id = p_version
           order by week_day, day_type, meal_number loop
    v_meal_id := null;
    select m.id into v_meal_id from public.athlete_nutrition_meals m
    where m.version_id = p_version and m.week_day = l.week_day and m.day_type = l.day_type and m.meal_number = l.meal_number;
    if v_meal_id is null then continue; end if;
    v_payload := null;
    select value into v_payload from jsonb_array_elements(p_meals)
    where coalesce((value->>'week_day')::smallint, 0) = l.week_day
      and coalesce(value->>'day_type', 'EVERY_DAY') = l.day_type
      and (value->>'meal_number')::integer = l.meal_number
    limit 1;
    if v_payload is null
       or private.genesis_nutrition_meal_signature(v_payload) is distinct from private.genesis_nutrition_meal_row_signature(v_meal_id) then
      raise exception 'GENESIS_NUTRITION_MEAL_LOCKED'
        using detail = l.week_day || ':' || l.day_type || ':' || l.meal_number, errcode = '55000';
    end if;
  end loop;
end;
$$;

-- Inserción de comidas y alimentos con las MISMAS validaciones que private.genesis_nutrition_write (SAVE).
create or replace function private.genesis_nutrition_insert_meals(p_version uuid, p_meals jsonb)
returns void
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_meal jsonb;
  v_item jsonb;
  v_meal_id uuid;
begin
  if jsonb_typeof(p_meals) is distinct from 'array' or jsonb_array_length(p_meals) > 60 then
    raise exception 'GENESIS_NUTRITION_MEALS_INVALID';
  end if;
  for v_meal in select value from jsonb_array_elements(p_meals) loop
    if jsonb_typeof(v_meal) is distinct from 'object' then
      raise exception 'GENESIS_NUTRITION_MEAL_INVALID';
    end if;
    if exists (select 1 from jsonb_object_keys(v_meal) k where k not in
      ('week_day','day_type','meal_number','title','local_time','instructions','items')) then
      raise exception 'GENESIS_NUTRITION_MEAL_FIELD_INVALID';
    end if;
    if jsonb_typeof(v_meal->'items') is distinct from 'array'
       or jsonb_array_length(v_meal->'items') > 100 then
      raise exception 'GENESIS_NUTRITION_ITEMS_INVALID';
    end if;
    insert into public.athlete_nutrition_meals
      (version_id, week_day, day_type, meal_number, title, local_time, instructions)
    values (p_version, coalesce((v_meal->>'week_day')::smallint, 0),
      coalesce(v_meal->>'day_type', 'EVERY_DAY'), (v_meal->>'meal_number')::integer,
      v_meal->>'title', (v_meal->>'local_time')::time, coalesce(v_meal->>'instructions', ''))
    returning id into v_meal_id;
    for v_item in select value from jsonb_array_elements(v_meal->'items') loop
      if jsonb_typeof(v_item) is distinct from 'object' then
        raise exception 'GENESIS_NUTRITION_ITEM_INVALID';
      end if;
      if exists (select 1 from jsonb_object_keys(v_item) k where k not in
        ('position','food_name','quantity','quantity_unit','portion_description',
         'preparation','calories_kcal','protein_g','carbs_g','fat_g',
         'nutrient_source','source_reference')) then
        raise exception 'GENESIS_NUTRITION_ITEM_FIELD_INVALID';
      end if;
      insert into public.athlete_nutrition_meal_items
        (meal_id, position, food_name, quantity, quantity_unit, portion_description,
         preparation, calories_kcal, protein_g, carbs_g, fat_g, nutrient_source, source_reference)
      values (v_meal_id, (v_item->>'position')::integer, v_item->>'food_name',
        (v_item->>'quantity')::numeric, v_item->>'quantity_unit',
        v_item->>'portion_description', coalesce(v_item->>'preparation', ''),
        (v_item->>'calories_kcal')::numeric, (v_item->>'protein_g')::numeric,
        (v_item->>'carbs_g')::numeric, (v_item->>'fat_g')::numeric,
        coalesce(v_item->>'nutrient_source', 'COACH_DECLARED'), v_item->>'source_reference');
    end loop;
  end loop;
end;
$$;

-- Rationale: solo las claves del motor (sin datos de Women's ni texto clínico), con la revisión y el estado coherentes,
-- y nunca con sugerencias de suplementos.
create or replace function private.genesis_nutrition_rationale_valid(p_rationale jsonb, p_revision integer, p_status text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select coalesce(jsonb_typeof(p_rationale) = 'object'
    and octet_length(p_rationale::text) <= 65536
    and not exists (select 1 from jsonb_object_keys(p_rationale) k where k not in
      ('engineVersion','rulesVersion','generatedAt','source','inputs','energy','macros','restrictions','missing','flags',
       'precision','supplements','warnings','status','foods','optimization'))
    and jsonb_typeof(p_rationale->'inputs') = 'object'
    and not exists (select 1 from jsonb_object_keys(p_rationale->'inputs') k where k not in
      ('weight','height','age','sex','activityLevel','trainingSessions','mealsPerDay','goal'))
    and coalesce(p_rationale->>'engineVersion', '') like 'genesis-architect-engine/%'
    and length(p_rationale->>'engineVersion') <= 100
    and length(coalesce(p_rationale->>'rulesVersion', '')) between 1 and 100
    and coalesce(p_rationale->'source'->>'surveyRevision', '') ~ '^[0-9]{1,9}$'
    and (p_rationale->'source'->>'surveyRevision')::integer = p_revision
    and p_rationale->>'status' = p_status
    and jsonb_typeof(coalesce(p_rationale->'supplements'->'suggestions', '[]'::jsonb)) = 'array'
    and jsonb_array_length(coalesce(p_rationale->'supplements'->'suggestions', '[]'::jsonb)) = 0, false);
$$;

create or replace function private.genesis_nutrition_proposal_json(p_job private.nutrition_proposals, p_access text)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select case when p_job.id is null then null
    when p_access = 'OWNER' then jsonb_build_object(
      'id', p_job.id, 'state', p_job.state, 'blockReason', p_job.block_reason, 'engineStatus', p_job.engine_status,
      'surveyRevision', p_job.survey_revision, 'revision', p_job.revision, 'createdAt', p_job.created_at,
      'updatedAt', p_job.updated_at, 'access', p_access)
    else jsonb_build_object(
      'id', p_job.id, 'state', p_job.state, 'blockReason', p_job.block_reason, 'engineStatus', p_job.engine_status,
      'surveyRevision', p_job.survey_revision, 'sourceKey', p_job.source_key, 'revision', p_job.revision,
      'programId', p_job.program_id, 'versionId', p_job.version_id, 'precisionMode', p_job.precision_mode,
      'attempts', p_job.attempts, 'engineVersion', p_job.engine_version, 'rulesVersion', p_job.rules_version,
      'rationale', p_job.rationale, 'trace', p_job.trace, 'createdAt', p_job.created_at, 'updatedAt', p_job.updated_at,
      'access', p_access,
      'version', (select jsonb_build_object('id', v.id, 'status', v.status, 'draftRevision', v.draft_revision,
          'versionNumber', v.version_number, 'origin', v.origin)
        from public.athlete_nutrition_plan_versions v where v.id = p_job.version_id))
  end;
$$;

-- ------------------------------------------------------------------------------------------------ disparadores
-- Nueva revisión de la encuesta (respuesta, cambio de objetivo o reevaluación aprobados) = una propuesta y una tarea.
create or replace function private.genesis_nutrition_proposal_on_revision()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_elig jsonb;
  v_reason text;
  v_id uuid;
begin
  update private.nutrition_proposals
  set state = 'SUPERSEDED', revision = revision + 1, updated_at = clock_timestamp(),
      trace = private.genesis_nutrition_trace_push(trace, 'SUPERSEDED', auth.uid(), jsonb_build_object('bySurveyRevision', new.revision))
  where athlete_id = new.athlete_id and survey_revision < new.revision
    and state in ('PENDING','READY','REVIEW_REQUIRED','BLOCKED');

  v_elig := private.genesis_nutrition_proposal_eligibility(new.athlete_id);
  v_reason := v_elig->>'block_reason';
  insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state, block_reason, trace)
  values (new.athlete_id, 'SURVEY:' || new.revision, new.revision, (v_elig->>'program_id')::uuid, (v_elig->>'coach_id')::uuid,
    case when v_reason is null then 'PENDING' else 'BLOCKED' end, v_reason,
    private.genesis_nutrition_trace_push('[]'::jsonb, 'CREATED', auth.uid(), jsonb_build_object('blockReason', v_reason)))
  on conflict (athlete_id, source_key) do nothing
  returning id into v_id;

  -- Una sola notificación por revisión, sin datos sensibles. Nunca al propio actor; nunca a un coach de solo lectura.
  if v_id is not null and v_reason is null then
    perform private.genesis_profile_notification((v_elig->>'coach_user')::uuid, 'NUTRITION_PROPOSAL', 'ATHLETE', new.athlete_id,
      'Propuesta nutricional por revisar',
      'Hay una nueva revisión de la encuesta nutricional. La propuesta semanal aparece en la ficha del atleta.');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_genesis_nutrition_proposal_on_revision on private.nutrition_survey_answers;
create trigger trg_genesis_nutrition_proposal_on_revision
after insert on private.nutrition_survey_answers
for each row execute function private.genesis_nutrition_proposal_on_revision();

-- El borrador de la propuesta sigue su ciclo: enviado → IN_REVIEW; aprobado o rechazado → CLOSED.
create or replace function private.genesis_nutrition_proposal_follow_version()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.status is not distinct from old.status then return new; end if;
  update private.nutrition_proposals
  set state = case new.status when 'PENDING_REVIEW' then 'IN_REVIEW' when 'DRAFT' then state else 'CLOSED' end,
      revision = revision + 1, updated_at = clock_timestamp(),
      trace = private.genesis_nutrition_trace_push(trace, 'VERSION_' || new.status, auth.uid(),
        jsonb_build_object('draftRevision', new.draft_revision))
  where version_id = new.id and state in ('READY','IN_REVIEW');
  return new;
end;
$$;

drop trigger if exists trg_genesis_nutrition_proposal_follow_version on public.athlete_nutrition_plan_versions;
create trigger trg_genesis_nutrition_proposal_follow_version
after update of status on public.athlete_nutrition_plan_versions
for each row execute function private.genesis_nutrition_proposal_follow_version();

-- ------------------------------------------------------------------------------------------------ RPC
create or replace function public.genesis_nutrition_proposal(
  p_action text, p_athlete uuid, p_proposal uuid default null, p_expected_revision integer default null, p_payload jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  a public.athletes_profile%rowtype;
  v_access text;
  v_coach public.coaches_profile%rowtype;
  v_job private.nutrition_proposals%rowtype;
  v_elig jsonb;
  v_reason text;
  v_program uuid;
  v_plan uuid;
  v_latest integer;
  v_server jsonb;
  v_status text;
  v_draft jsonb;
  v_rationale jsonb;
  v_version public.athlete_nutrition_plan_versions%rowtype;
  v_number integer;
  v_mode text;
  v_week_day smallint;
  v_day_type text;
  v_meal_number integer;
  v_version_id uuid;
  v_created boolean := false;
begin
  if v_actor is null then raise exception 'GENESIS_NUTRITION_AUTH_REQUIRED' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('READ','PREPARE','FULFILL','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE') then
    raise exception 'GENESIS_PROPOSAL_ACTION_INVALID' using errcode = '22023';
  end if;
  if p_payload is not null and (jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 1048576) then
    raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  select u.role::text into v_role from public.users_master u where u.id = v_actor and u.account_status::text = 'ACTIVE';
  if v_role is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;

  -- Orden de bloqueo común con private.genesis_nutrition_write: programa → atleta → plan → propuesta → versión.
  if p_action = 'READ' then
    select * into a from public.athletes_profile where id = p_athlete;
  else
    select id into v_program from public.athlete_programs
    where athlete_id = p_athlete and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED')
    order by created_at desc limit 1 for update;
    select * into a from public.athletes_profile where id = p_athlete for share;
  end if;
  if a.id is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;
  if v_role = 'SUPER_ADMIN' then
    v_access := 'ADMIN';
  elsif a.user_id = v_actor then
    v_access := 'OWNER';
  elsif v_role = 'COACH' then
    select * into v_coach from public.coaches_profile c where c.user_id = v_actor and c.id = a.coach_id;
    if v_coach.id is not null then
      v_access := case when v_coach.b2b_plan in ('EVOLUCION','ELITE') then 'EDITOR' else 'VIEWER' end;
    end if;
  end if;
  if v_access is null then raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501'; end if;
  if p_action in ('PREPARE','REGENERATE','LOCK','UNLOCK','SET_PRECISION','CLOSE') and v_access not in ('EDITOR','ADMIN') then
    raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501';
  end if;
  if p_action = 'FULFILL' and v_access not in ('OWNER','EDITOR','ADMIN') then
    raise exception 'GENESIS_PROPOSAL_FORBIDDEN' using errcode = '42501';
  end if;
  if v_program is not null then
    select id into v_plan from public.athlete_nutrition_plans where program_id = v_program and athlete_id = p_athlete for update;
  end if;
  select max(revision) into v_latest from private.nutrition_survey_answers where athlete_id = p_athlete;

  -- ---------------------------------------------------------------- READ
  if p_action = 'READ' then
    if p_proposal is not null then
      select * into v_job from private.nutrition_proposals where id = p_proposal and athlete_id = p_athlete;
    else
      select * into v_job from private.nutrition_proposals where athlete_id = p_athlete order by survey_revision desc limit 1;
    end if;
    v_version_id := coalesce(case when v_access <> 'OWNER'
      and coalesce(p_payload->>'version_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (p_payload->>'version_id')::uuid end, v_job.version_id);
    return jsonb_build_object(
      'proposal', private.genesis_nutrition_proposal_json(v_job, v_access),
      'latestSurveyRevision', v_latest,
      'access', v_access,
      'locks', case when v_access = 'OWNER' or v_version_id is null then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object('weekDay', l.week_day, 'dayType', l.day_type, 'mealNumber', l.meal_number,
          'lockedAt', l.locked_at) order by l.week_day, l.day_type, l.meal_number)
        from private.nutrition_meal_locks l
        join public.athlete_nutrition_plan_versions v on v.id = l.version_id
        join public.athlete_nutrition_plans n on n.id = v.plan_id and n.athlete_id = p_athlete
        where l.version_id = v_version_id), '[]'::jsonb) end);
  end if;

  -- ---------------------------------------------------------------- PREPARE (explícita; solo la revisión vigente)
  if p_action = 'PREPARE' then
    if v_latest is null then raise exception 'GENESIS_PROPOSAL_NO_SURVEY'; end if;
    v_elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
    v_reason := v_elig->>'block_reason';
    insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state, block_reason, trace)
    values (p_athlete, 'SURVEY:' || v_latest, v_latest, (v_elig->>'program_id')::uuid, (v_elig->>'coach_id')::uuid,
      case when v_reason is null then 'PENDING' else 'BLOCKED' end, v_reason,
      private.genesis_nutrition_trace_push('[]'::jsonb, 'PREPARED', v_actor, jsonb_build_object('blockReason', v_reason)))
    on conflict (athlete_id, source_key) do nothing
    returning * into v_job;
    if v_job.id is not null then
      v_created := true;
    else
      select * into v_job from private.nutrition_proposals where athlete_id = p_athlete and source_key = 'SURVEY:' || v_latest for update;
      if p_expected_revision is not null and p_expected_revision <> v_job.revision then
        raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
      end if;
      if v_job.state in ('PENDING','BLOCKED','REVIEW_REQUIRED') then
        update private.nutrition_proposals
        set state = case when v_reason is null then 'PENDING' else 'BLOCKED' end,
            block_reason = coalesce(v_reason, block_reason),
            program_id = (v_elig->>'program_id')::uuid, coach_id = (v_elig->>'coach_id')::uuid,
            attempts = least(attempts + 1, 1000), revision = revision + 1, updated_at = clock_timestamp(),
            trace = private.genesis_nutrition_trace_push(trace, 'RETRY', v_actor, jsonb_build_object('blockReason', v_reason))
        where id = v_job.id returning * into v_job;
      end if;
    end if;
    return jsonb_build_object('created', v_created, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- Las demás acciones operan sobre una propuesta concreta de este atleta.
  select * into v_job from private.nutrition_proposals where id = p_proposal and athlete_id = p_athlete for update;
  if v_job.id is null then raise exception 'GENESIS_PROPOSAL_NOT_FOUND'; end if;

  -- ---------------------------------------------------------------- FULFILL (atómico e idempotente)
  if p_action = 'FULFILL' then
    -- Ya resuelta (otra llamada simultánea o un reintento): se devuelve la existente sin crear nada.
    if v_job.engine_status is not null and v_job.state in ('READY','REVIEW_REQUIRED','IN_REVIEW','CLOSED') then
      return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
    end if;
    if v_job.state = 'SUPERSEDED' or v_job.survey_revision is distinct from v_latest then
      raise exception 'GENESIS_PROPOSAL_STALE';
    end if;
    if v_job.state not in ('PENDING','BLOCKED') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    v_elig := private.genesis_nutrition_proposal_eligibility(p_athlete);
    v_reason := v_elig->>'block_reason';
    if v_reason is not null then
      -- El bloqueo se guarda (no se lanza) para que quede visible.
      update private.nutrition_proposals
      set state = 'BLOCKED', block_reason = v_reason, revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'BLOCKED', v_actor, jsonb_build_object('blockReason', v_reason))
      where id = v_job.id returning * into v_job;
      return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
    end if;
    if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in
         ('engine_status','rationale','draft','precision_mode')) then
      raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    v_status := p_payload->>'engine_status';
    v_rationale := p_payload->'rationale';
    v_draft := p_payload->'draft';
    v_mode := coalesce(p_payload->>'precision_mode', v_job.precision_mode);
    if v_status is null or v_status not in ('READY','REVIEW_REQUIRED','PROFESSIONAL_REVIEW','INFEASIBLE')
       or v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS')
       or not private.genesis_nutrition_rationale_valid(v_rationale, v_job.survey_revision, v_status) then
      raise exception 'GENESIS_PROPOSAL_RATIONALE_INVALID' using errcode = '22023';
    end if;
    v_server := private.genesis_nutrition_engine_targets(p_athlete, v_job.survey_revision);
    if v_status = 'READY' then
      if jsonb_typeof(v_draft) is distinct from 'object'
         or exists (select 1 from jsonb_object_keys(v_draft) k where k not in
           ('title','time_zone','starts_on','ends_on','target_calories_kcal','target_protein_g','target_carbs_g','target_fat_g','plan_note','meals'))
         or jsonb_typeof(v_draft->'meals') is distinct from 'array' or jsonb_array_length(v_draft->'meals') not between 1 and 60 then
        raise exception 'GENESIS_PROPOSAL_DRAFT_INVALID' using errcode = '22023';
      end if;
      if not private.genesis_nutrition_targets_match(v_draft, v_server) then
        raise exception 'GENESIS_PROPOSAL_STALE_CONTEXT';
      end if;
      if v_plan is null then
        insert into public.athlete_nutrition_plans (athlete_id, program_id) values (p_athlete, v_program) returning id into v_plan;
      end if;
      select coalesce(max(version_number), 0) + 1 into v_number from public.athlete_nutrition_plan_versions where plan_id = v_plan;
      insert into public.athlete_nutrition_plan_versions
        (plan_id, version_number, title, time_zone, starts_on, ends_on, target_calories_kcal, target_protein_g, target_carbs_g,
         target_fat_g, plan_note, origin, source_reference, authored_by)
      values (v_plan, v_number, v_draft->>'title', v_draft->>'time_zone', (v_draft->>'starts_on')::date, (v_draft->>'ends_on')::date,
        (v_draft->>'target_calories_kcal')::numeric, (v_draft->>'target_protein_g')::numeric, (v_draft->>'target_carbs_g')::numeric,
        (v_draft->>'target_fat_g')::numeric, coalesce(v_draft->>'plan_note', ''),
        case when v_access = 'OWNER' then 'ATHLETE_PROPOSAL' else 'COACH_AUTHORED' end,
        'GENESIS_ENGINE:' || v_job.source_key, v_actor)
      returning * into v_version;
      perform private.genesis_nutrition_insert_meals(v_version.id, v_draft->'meals');
      update private.nutrition_proposals
      set state = 'READY', engine_status = v_status, version_id = v_version.id, rationale = v_rationale,
          engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion', precision_mode = v_mode,
          program_id = v_program, coach_id = a.coach_id, attempts = least(attempts + 1, 1000), revision = revision + 1,
          updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'GENERATED', v_actor,
            jsonb_build_object('versionId', v_version.id, 'draftRevision', v_version.draft_revision))
      where id = v_job.id returning * into v_job;
    else
      if v_draft is not null and jsonb_typeof(v_draft) <> 'null' then
        raise exception 'GENESIS_PROPOSAL_DRAFT_INVALID' using errcode = '22023';
      end if;
      update private.nutrition_proposals
      set state = 'REVIEW_REQUIRED', engine_status = v_status, rationale = v_rationale,
          engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion', precision_mode = v_mode,
          program_id = v_program, coach_id = a.coach_id, attempts = least(attempts + 1, 1000), revision = revision + 1,
          updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'REVIEW_SHEET', v_actor, jsonb_build_object('engineStatus', v_status))
      where id = v_job.id returning * into v_job;
    end if;
    return jsonb_build_object('created', true, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- ---------------------------------------------------------------- SET_PRECISION / CLOSE (revisión de la propuesta)
  if p_action in ('SET_PRECISION','CLOSE') then
    if p_expected_revision is null or p_expected_revision <> v_job.revision then
      raise exception 'GENESIS_PROPOSAL_STALE_REVISION';
    end if;
    if p_action = 'SET_PRECISION' then
      v_mode := p_payload->>'precision_mode';
      if v_mode is null or v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS') then
        raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
      end if;
      if v_job.state not in ('PENDING','READY','REVIEW_REQUIRED') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
      update private.nutrition_proposals
      set precision_mode = v_mode, revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'PRECISION', v_actor, jsonb_build_object('precisionMode', v_mode))
      where id = v_job.id returning * into v_job;
    else
      if v_job.state not in ('REVIEW_REQUIRED','BLOCKED','PENDING') then raise exception 'GENESIS_PROPOSAL_STATE_INVALID'; end if;
      update private.nutrition_proposals
      set state = 'CLOSED', revision = revision + 1, updated_at = clock_timestamp(),
          trace = private.genesis_nutrition_trace_push(trace, 'CLOSED', v_actor, '{}'::jsonb)
      where id = v_job.id returning * into v_job;
    end if;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- ---------------------------------------------------------------- REGENERATE / LOCK / UNLOCK (borrador de la propuesta)
  select * into v_version from public.athlete_nutrition_plan_versions where id = v_job.version_id and plan_id = v_plan for update;
  if v_version.id is null or v_version.status <> 'DRAFT' or v_job.state <> 'READY' then
    raise exception 'GENESIS_PROPOSAL_STATE_INVALID';
  end if;
  if p_expected_revision is null or p_expected_revision <> v_version.draft_revision then
    raise exception 'GENESIS_NUTRITION_STALE_REVISION';
  end if;

  if p_action in ('LOCK','UNLOCK') then
    v_week_day := (p_payload->>'week_day')::smallint;
    v_day_type := p_payload->>'day_type';
    v_meal_number := (p_payload->>'meal_number')::integer;
    if v_week_day is null or v_day_type is null or v_meal_number is null then
      raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
    end if;
    if p_action = 'LOCK' then
      if not exists (select 1 from public.athlete_nutrition_meals m where m.version_id = v_version.id
          and m.week_day = v_week_day and m.day_type = v_day_type and m.meal_number = v_meal_number) then
        raise exception 'GENESIS_PROPOSAL_MEAL_NOT_FOUND';
      end if;
      insert into private.nutrition_meal_locks (version_id, week_day, day_type, meal_number, locked_by)
      values (v_version.id, v_week_day, v_day_type, v_meal_number, v_actor)
      on conflict do nothing;
    else
      delete from private.nutrition_meal_locks
      where version_id = v_version.id and week_day = v_week_day and day_type = v_day_type and meal_number = v_meal_number;
    end if;
    update private.nutrition_proposals
    set updated_at = clock_timestamp(),
        trace = private.genesis_nutrition_trace_push(trace, p_action, v_actor,
          jsonb_build_object('slot', v_week_day || ':' || v_day_type || ':' || v_meal_number))
    where id = v_job.id returning * into v_job;
    return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
  end if;

  -- REGENERATE: explícita, trazada, respeta candados (los comprueba SAVE) y valida las cifras con los datos actuales.
  if p_payload is null or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('rationale','draft','precision_mode')) then
    raise exception 'GENESIS_PROPOSAL_PAYLOAD_INVALID' using errcode = '22023';
  end if;
  v_rationale := p_payload->'rationale';
  v_draft := p_payload->'draft';
  v_mode := coalesce(p_payload->>'precision_mode', v_job.precision_mode);
  if v_job.survey_revision is distinct from v_latest then raise exception 'GENESIS_PROPOSAL_STALE'; end if;
  if v_mode not in ('OPTIMAL','BETTER','GOOD','HABITS')
     or not private.genesis_nutrition_rationale_valid(v_rationale, v_job.survey_revision, 'READY') then
    raise exception 'GENESIS_PROPOSAL_RATIONALE_INVALID' using errcode = '22023';
  end if;
  v_server := private.genesis_nutrition_engine_targets(p_athlete, v_job.survey_revision);
  if jsonb_typeof(v_draft) is distinct from 'object' or not private.genesis_nutrition_targets_match(v_draft, v_server) then
    raise exception 'GENESIS_PROPOSAL_STALE_CONTEXT';
  end if;
  perform set_config('genesis.nutrition_change_kind', 'REGENERATE', true);
  perform private.genesis_nutrition_write('SAVE', v_program, v_version.id, v_version.draft_revision, v_draft);
  perform set_config('genesis.nutrition_change_kind', '', true);
  update private.nutrition_proposals
  set rationale = v_rationale, engine_version = v_rationale->>'engineVersion', rules_version = v_rationale->>'rulesVersion',
      precision_mode = v_mode, revision = revision + 1, updated_at = clock_timestamp()
  where id = v_job.id returning * into v_job;
  return jsonb_build_object('created', false, 'proposal', private.genesis_nutrition_proposal_json(v_job, v_access));
end;
$$;

-- ------------------------------------------------------------------------------------------------ parche de SAVE
do $patch_write$
declare
  fn constant regprocedure := 'private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)'::regprocedure;
  source text;
  anchors constant text[] := array[
    E'    delete from public.athlete_nutrition_meals where version_id=v_id;\n',
    E'    end loop;\n  elsif p_action=''SUBMIT'' then\n'
  ];
  replacements constant text[] := array[
    E'    -- F2: las comidas fijadas (candados) no pueden cambiar ni desaparecer al guardar.\n'
    || E'    if p_version_id is not null then\n'
    || E'      perform private.genesis_nutrition_assert_meal_locks(v_id, p_payload->''meals'');\n'
    || E'    end if;\n'
    || E'    delete from public.athlete_nutrition_meals where version_id=v_id;\n',
    E'    end loop;\n'
    || E'    -- F2: traza del ajuste manual (o de la regeneración explícita) en la propuesta automática de esta versión, si existe.\n'
    || E'    if p_version_id is not null then\n'
    || E'      perform private.genesis_nutrition_proposal_trace(v_id, coalesce(nullif(current_setting(''genesis.nutrition_change_kind'', true), ''''), ''MANUAL_EDIT''), v_actor, v_version.draft_revision);\n'
    || E'    end if;\n'
    || E'  elsif p_action=''SUBMIT'' then\n'
  ];
  i integer;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  for i in 1 .. 2 loop
    if (length(source) - length(replace(source, anchors[i], ''))) / length(anchors[i]) <> 1 then
      raise exception 'GENESIS_F2_WRITE_ANCHOR_NOT_FOUND %', i;
    end if;
    source := replace(source, anchors[i], replacements[i]);
  end loop;
  execute source;
end
$patch_write$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_trace_push(jsonb,text,uuid,jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_proposal_trace(uuid,text,uuid,integer) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_engine_targets(uuid,integer) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_targets_match(jsonb,jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_proposal_eligibility(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_meal_signature(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_meal_row_signature(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_assert_meal_locks(uuid,jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_insert_meals(uuid,jsonb) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_rationale_valid(jsonb,integer,text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_proposal_json(private.nutrition_proposals,text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_proposal_on_revision() from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_proposal_follow_version() from public, anon, authenticated, service_role;
revoke all on function public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb) from public, anon;
grant execute on function public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb) to authenticated;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
declare
  write_def text := replace(pg_catalog.pg_get_functiondef('private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)'::regprocedure), E'\r', '');
  catalog_def text := pg_catalog.pg_get_functiondef('public.genesis_nutrition_food_catalog(text)'::regprocedure);
begin
  if (length(write_def) - length(replace(write_def, 'private.genesis_nutrition_assert_meal_locks(v_id', ''))) / length('private.genesis_nutrition_assert_meal_locks(v_id') <> 1
     or (length(write_def) - length(replace(write_def, 'private.genesis_nutrition_proposal_trace(v_id', ''))) / length('private.genesis_nutrition_proposal_trace(v_id') <> 1
     or position('actor_role is null or actor_role not in' in catalog_def) = 0
     or position('''preparationState''' in catalog_def) = 0 then
    raise exception 'GENESIS_F2_PROPOSALS_ASSERTION_FAILED: definitions';
  end if;
  if (select count(*) from private.nutrition_food_catalog) >= 26
     and (select count(*) from private.nutrition_food_catalog where preparation_state is not null) <> 20 then
    raise exception 'GENESIS_F2_PROPOSALS_ASSERTION_FAILED: catalog states';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_genesis_nutrition_proposal_on_revision' and not tgisinternal)
     or not exists (select 1 from pg_trigger where tgname = 'trg_genesis_nutrition_proposal_follow_version' and not tgisinternal) then
    raise exception 'GENESIS_F2_PROPOSALS_ASSERTION_FAILED: triggers';
  end if;
  if has_function_privilege('anon', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_nutrition_engine_targets(uuid,integer)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_nutrition_insert_meals(uuid,jsonb)', 'execute')
     or has_table_privilege('authenticated', 'private.nutrition_proposals', 'select')
     or has_table_privilege('anon', 'private.nutrition_meal_locks', 'select') then
    raise exception 'GENESIS_F2_PROPOSALS_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;

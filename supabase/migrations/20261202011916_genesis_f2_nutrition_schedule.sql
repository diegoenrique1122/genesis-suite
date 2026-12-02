-- GENESIS OS — F2 (lote de actualización, dic 2026) · Vigencia futura y «Repetir semana» en El Arquitecto.
--
-- Problema: un plan tiene un único puntero (active_version_id). Seleccionar una versión que empieza en el futuro dejaba al
-- atleta SIN plan hasta esa fecha (VERSION_SCHEDULED): una vigencia futura reemplazaba la de hoy.
--
-- Qué cambia:
--   1. athlete_nutrition_plans.scheduled_version_id: versión APROBADA del mismo plan que entrará en vigor en su fecha
--      (starts_on en su zona horaria). Hasta entonces sigue vigente la seleccionada.
--   2. private.genesis_nutrition_effective_version_id(plan, instante): ÚNICO resolutor de la versión vigente. Lo usan la
--      lectura semanal (que es la que leen el atleta, el coach y el registro de Disciplina) y la lectura diaria.
--   3. Selección: si la versión elegida empieza en el futuro y hoy hay un plan vigente, se PROGRAMA (no reemplaza hoy).
--      Una programación ya vigente se consolida (pasa a seleccionada) antes de cualquier cambio de selección.
--   4. public.genesis_schedule_nutrition_version (programar o cancelar la programación) y public.genesis_repeat_nutrition_week
--      (copia una versión aprobada como versión NUEVA para una fecha futura, la aprueba con contenido idéntico y la programa;
--      la versión original no se modifica).
--   5. save_daily_discipline_checkin: reconoce la versión vigente aunque venga de la programación, y cuenta y valida solo las
--      comidas del día de la semana resuelto (antes contaba las de toda la semana, así que un plan de 7 días no podía
--      registrarse). Los identificadores de comida y versión que usa Disciplina no cambian; el tipo de día tampoco.
--
-- Qué NO cambia: versiones, comidas, selecciones e historial existentes; ningún plan cambia de versión vigente al aplicar.
-- Reversión: supabase/rollbacks/20261202011916_genesis_f2_nutrition_schedule.revert.sql (consolida las programaciones que ya
-- estén vigentes para que nadie pierda su plan de hoy y conserva la columna con las futuras).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_select(uuid,uuid,integer)') is null
     or to_regprocedure('private.genesis_nutrition_read_weekly(uuid,text)') is null
     or to_regprocedure('private.genesis_nutrition_read(uuid,text)') is null
     or to_regprocedure('public.save_daily_discipline_checkin(jsonb)') is null
     or to_regprocedure('private.genesis_guard_nutrition_plan()') is null then
    raise exception 'GENESIS_F2_SCHEDULE_BASELINE_MISSING';
  end if;
  if to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is null then
    raise exception 'GENESIS_F2_SCHEDULE_REQUIRES_PROPOSALS';
  end if;
  if to_regprocedure('private.genesis_nutrition_effective_version_id(uuid,timestamp with time zone)') is not null then
    raise exception 'GENESIS_F2_SCHEDULE_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ columna
-- IF NOT EXISTS: la reversión conserva las programaciones futuras y la reaplicación las reutiliza.
alter table public.athlete_nutrition_plans add column if not exists scheduled_version_id uuid;
do $fk$
begin
  if not exists (select 1 from pg_constraint where conname = 'athlete_nutrition_scheduled_version_fk') then
    alter table public.athlete_nutrition_plans add constraint athlete_nutrition_scheduled_version_fk
      foreign key (scheduled_version_id, id) references public.athlete_nutrition_plan_versions(id, plan_id);
  end if;
end
$fk$;
create index if not exists athlete_nutrition_plans_scheduled_version_idx
  on public.athlete_nutrition_plans (scheduled_version_id, id) where scheduled_version_id is not null;
-- Reaplicación tras una reversión: una programación conservada que ya no es válida (coincide con la seleccionada o dejó de
-- estar aprobada) se descarta antes de activar la guarda. En la primera aplicación no hay filas.
update public.athlete_nutrition_plans n set scheduled_version_id = null
where n.scheduled_version_id is not null and (n.scheduled_version_id = n.active_version_id or not exists (
  select 1 from public.athlete_nutrition_plan_versions v where v.id = n.scheduled_version_id and v.plan_id = n.id and v.status = 'APPROVED'));
comment on column public.athlete_nutrition_plans.scheduled_version_id is
  'F2 · Versión aprobada que entra en vigor en su starts_on (zona de la versión). Hasta entonces rige active_version_id.';

-- ------------------------------------------------------------------------------------------------ resolutor único
create or replace function private.genesis_nutrition_effective_version_id(p_plan uuid, p_at timestamptz)
returns uuid
language sql
stable
set search_path to ''
as $$
  select case
    when s.id is not null and (p_at at time zone s.time_zone)::date >= s.starts_on then s.id
    else n.active_version_id
  end
  from public.athlete_nutrition_plans n
  left join public.athlete_nutrition_plan_versions s
    on s.id = n.scheduled_version_id and s.plan_id = n.id and s.status = 'APPROVED'
  where n.id = p_plan;
$$;

-- Una programación que ya está vigente pasa a ser la selección (no cambia lo que ve el atleta).
create or replace function private.genesis_nutrition_promote_scheduled(p_plan uuid, p_at timestamptz)
returns boolean
language plpgsql
volatile
set search_path to ''
as $$
begin
  update public.athlete_nutrition_plans
  set active_version_id = scheduled_version_id, scheduled_version_id = null, selection_revision = selection_revision + 1,
      selected_at = p_at
  where id = p_plan and scheduled_version_id is not null
    and private.genesis_nutrition_effective_version_id(id, p_at) = scheduled_version_id;
  return found;
end;
$$;

-- Autorización y bloqueos de una acción de selección: mismo orden y mismas reglas que private.genesis_nutrition_select.
create or replace function private.genesis_nutrition_selection_lock(p_program_id uuid)
returns public.athlete_nutrition_plans
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_program public.athlete_programs%rowtype;
  v_athlete public.athletes_profile%rowtype;
  v_coach public.coaches_profile%rowtype;
  v_plan public.athlete_nutrition_plans%rowtype;
begin
  if v_actor is null then raise exception 'GENESIS_NUTRITION_AUTH_REQUIRED'; end if;
  select role::text into v_role from public.users_master
    where id = v_actor and account_status::text = 'ACTIVE' for share;
  if v_role is null or v_role not in ('COACH','SUPER_ADMIN') then
    raise exception 'GENESIS_NUTRITION_ACTOR_FORBIDDEN';
  end if;
  select * into v_program from public.athlete_programs where id = p_program_id for update;
  if not found then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  select * into v_athlete from public.athletes_profile where id = v_program.athlete_id for share;
  if not found then raise exception 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN'; end if;
  perform 1 from public.users_master where id = v_athlete.user_id and account_status::text = 'ACTIVE' for share;
  if not found then raise exception 'GENESIS_NUTRITION_ATHLETE_INACTIVE'; end if;
  if v_role = 'COACH' then
    select * into v_coach from public.coaches_profile where id = v_program.coach_id for share;
    if not found or v_coach.user_id is distinct from v_actor
       or v_athlete.coach_id is distinct from v_coach.id
       or v_coach.b2b_plan is null or v_coach.b2b_plan not in ('EVOLUCION','ELITE') then
      raise exception 'GENESIS_NUTRITION_COACH_FORBIDDEN';
    end if;
  end if;
  if v_program.service_focus is null or v_program.service_focus not in ('NUTRITION','BOTH')
     or v_program.status is null or v_program.status not in ('SCHEDULED','ACTIVE')
     or v_program.starts_at is null or v_program.ends_at is null
     or v_program.ends_at <= clock_timestamp() then
    raise exception 'GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE';
  end if;
  select * into v_plan from public.athlete_nutrition_plans
    where program_id = p_program_id and athlete_id = v_program.athlete_id for update;
  if not found then raise exception 'GENESIS_NUTRITION_PLAN_REQUIRED'; end if;
  return v_plan;
end;
$$;

create or replace function private.genesis_nutrition_selection_json(p_plan public.athlete_nutrition_plans, p_program_id uuid, p_at timestamptz)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select jsonb_build_object('plan_id', p_plan.id, 'program_id', p_program_id,
    'selected_version_id', p_plan.active_version_id, 'scheduled_version_id', p_plan.scheduled_version_id,
    'scheduled_starts_on', (select v.starts_on from public.athlete_nutrition_plan_versions v where v.id = p_plan.scheduled_version_id),
    'effective_version_id', private.genesis_nutrition_effective_version_id(p_plan.id, p_at),
    'selection_revision', p_plan.selection_revision, 'selected_by', p_plan.selected_by, 'selected_at', p_plan.selected_at);
$$;

-- ------------------------------------------------------------------------------------------------ programar
create or replace function private.genesis_nutrition_schedule(p_program_id uuid, p_version_id uuid, p_expected_selection_revision integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_plan public.athlete_nutrition_plans%rowtype;
  v_program public.athlete_programs%rowtype;
  v_version public.athlete_nutrition_plan_versions%rowtype;
  v_now timestamptz;
begin
  v_plan := private.genesis_nutrition_selection_lock(p_program_id);
  if p_expected_selection_revision is distinct from v_plan.selection_revision then
    raise exception 'GENESIS_NUTRITION_STALE_SELECTION';
  end if;
  v_now := clock_timestamp();
  select * into v_program from public.athlete_programs where id = p_program_id;
  if private.genesis_nutrition_promote_scheduled(v_plan.id, v_now) then
    select * into v_plan from public.athlete_nutrition_plans where id = v_plan.id;
  end if;
  if p_version_id is null then
    if v_plan.scheduled_version_id is not null then
      update public.athlete_nutrition_plans
      set scheduled_version_id = null, selection_revision = selection_revision + 1, selected_by = auth.uid(), selected_at = v_now
      where id = v_plan.id returning * into v_plan;
    end if;
    return private.genesis_nutrition_selection_json(v_plan, p_program_id, v_now);
  end if;
  select * into v_version from public.athlete_nutrition_plan_versions where id = p_version_id and plan_id = v_plan.id for share;
  if not found then raise exception 'GENESIS_NUTRITION_VERSION_FORBIDDEN'; end if;
  if v_version.status <> 'APPROVED' then raise exception 'GENESIS_NUTRITION_APPROVED_REQUIRED'; end if;
  if v_version.starts_on <= (v_now at time zone v_version.time_zone)::date or v_version.id = v_plan.active_version_id then
    raise exception 'GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED';
  end if;
  if (v_version.starts_on::timestamp at time zone v_version.time_zone) >= v_program.ends_at then
    raise exception 'GENESIS_NUTRITION_VERSION_OUTSIDE_PROGRAM';
  end if;
  if v_plan.scheduled_version_id is distinct from p_version_id then
    update public.athlete_nutrition_plans
    set scheduled_version_id = p_version_id, selection_revision = selection_revision + 1, selected_by = auth.uid(), selected_at = v_now
    where id = v_plan.id returning * into v_plan;
  end if;
  return private.genesis_nutrition_selection_json(v_plan, p_program_id, v_now);
end;
$$;

-- ------------------------------------------------------------------------------------------------ repetir semana
create or replace function private.genesis_nutrition_repeat_week(p_program_id uuid, p_source_version_id uuid, p_starts_on date,
  p_ends_on date, p_expected_selection_revision integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_plan public.athlete_nutrition_plans%rowtype;
  v_program public.athlete_programs%rowtype;
  v_source public.athlete_nutrition_plan_versions%rowtype;
  v_new public.athlete_nutrition_plan_versions%rowtype;
  v_number integer;
  v_now timestamptz;
begin
  v_plan := private.genesis_nutrition_selection_lock(p_program_id);
  if p_expected_selection_revision is distinct from v_plan.selection_revision then
    raise exception 'GENESIS_NUTRITION_STALE_SELECTION';
  end if;
  v_now := clock_timestamp();
  select * into v_program from public.athlete_programs where id = p_program_id;
  if private.genesis_nutrition_promote_scheduled(v_plan.id, v_now) then
    select * into v_plan from public.athlete_nutrition_plans where id = v_plan.id;
  end if;
  select * into v_source from public.athlete_nutrition_plan_versions where id = p_source_version_id and plan_id = v_plan.id for share;
  if not found then raise exception 'GENESIS_NUTRITION_VERSION_FORBIDDEN'; end if;
  if v_source.status <> 'APPROVED' then raise exception 'GENESIS_NUTRITION_APPROVED_REQUIRED'; end if;
  if p_starts_on is null or p_starts_on <= (v_now at time zone v_source.time_zone)::date then
    raise exception 'GENESIS_NUTRITION_SCHEDULE_FUTURE_REQUIRED';
  end if;
  if p_ends_on is not null and p_ends_on <= p_starts_on then
    raise exception 'GENESIS_NUTRITION_REPEAT_DATES_INVALID';
  end if;
  if (p_starts_on::timestamp at time zone v_source.time_zone) >= v_program.ends_at then
    raise exception 'GENESIS_NUTRITION_VERSION_OUTSIDE_PROGRAM';
  end if;
  if v_plan.scheduled_version_id is not null then
    raise exception 'GENESIS_NUTRITION_SCHEDULE_OCCUPIED';
  end if;
  select coalesce(max(version_number), 0) + 1 into v_number from public.athlete_nutrition_plan_versions where plan_id = v_plan.id;
  insert into public.athlete_nutrition_plan_versions
    (plan_id, version_number, title, time_zone, starts_on, ends_on, target_calories_kcal, target_protein_g, target_carbs_g,
     target_fat_g, plan_note, origin, source_reference, authored_by)
  values (v_plan.id, v_number, left(v_source.title, 120), v_source.time_zone, p_starts_on, p_ends_on,
    v_source.target_calories_kcal, v_source.target_protein_g, v_source.target_carbs_g, v_source.target_fat_g, v_source.plan_note,
    'COACH_AUTHORED', 'REPEAT:' || v_source.id, v_actor)
  returning * into v_new;
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title, local_time, instructions)
  select v_new.id, m.week_day, m.day_type, m.meal_number, m.title, m.local_time, m.instructions
  from public.athlete_nutrition_meals m where m.version_id = v_source.id;
  insert into public.athlete_nutrition_meal_items
    (meal_id, position, food_name, quantity, quantity_unit, portion_description, preparation, calories_kcal, protein_g, carbs_g,
     fat_g, nutrient_source, source_reference)
  select nm.id, i.position, i.food_name, i.quantity, i.quantity_unit, i.portion_description, i.preparation, i.calories_kcal,
    i.protein_g, i.carbs_g, i.fat_g, i.nutrient_source, i.source_reference
  from public.athlete_nutrition_meal_items i
  join public.athlete_nutrition_meals om on om.id = i.meal_id and om.version_id = v_source.id
  join public.athlete_nutrition_meals nm on nm.version_id = v_new.id and nm.week_day = om.week_day
    and nm.day_type = om.day_type and nm.meal_number = om.meal_number;
  -- Mismo contenido que una versión ya aprobada: se envía y se aprueba con nota explícita (las guardas exigen ese recorrido).
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp()
  where id = v_new.id;
  update public.athlete_nutrition_plan_versions
  set status = 'APPROVED', reviewed_by = v_actor, reviewed_at = clock_timestamp(),
      review_note = 'Repetición de la versión ' || v_source.version_number || ' aprobada: contenido idéntico, nuevas fechas.'
  where id = v_new.id returning * into v_new;
  update public.athlete_nutrition_plans
  set scheduled_version_id = v_new.id, selection_revision = selection_revision + 1, selected_by = v_actor, selected_at = v_now
  where id = v_plan.id returning * into v_plan;
  return private.genesis_nutrition_selection_json(v_plan, p_program_id, v_now)
    || jsonb_build_object('version_id', v_new.id, 'version_number', v_new.version_number, 'source_version_id', v_source.id);
end;
$$;

create or replace function public.genesis_schedule_nutrition_version(p_program_id uuid, p_version_id uuid, p_expected_selection_revision integer)
returns jsonb
language sql
set search_path to ''
as $$
  select private.genesis_nutrition_schedule(p_program_id, p_version_id, p_expected_selection_revision);
$$;

create or replace function public.genesis_repeat_nutrition_week(p_program_id uuid, p_source_version_id uuid, p_starts_on date,
  p_ends_on date, p_expected_selection_revision integer)
returns jsonb
language sql
set search_path to ''
as $$
  select private.genesis_nutrition_repeat_week(p_program_id, p_source_version_id, p_starts_on, p_ends_on, p_expected_selection_revision);
$$;

-- Aviso al atleta al programar un cambio (sin detalles del plan).
create or replace function private.genesis_notify_nutrition_schedule()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare athlete_user uuid;
begin
  if new.scheduled_version_id is null or old.scheduled_version_id is not distinct from new.scheduled_version_id then return new; end if;
  select user_id into athlete_user from public.athletes_profile where id = new.athlete_id;
  perform private.genesis_profile_notification(athlete_user, 'NUTRITION_UPDATED', 'ATHLETE', new.athlete_id,
    'Cambio de plan nutricional programado',
    'Tu plan nutricional tiene un cambio programado. Tu plan de hoy no cambia; revisa la fecha en El Arquitecto.');
  return new;
end;
$$;
drop trigger if exists trg_genesis_notify_nutrition_schedule on public.athlete_nutrition_plans;
create trigger trg_genesis_notify_nutrition_schedule
after update of scheduled_version_id on public.athlete_nutrition_plans
for each row execute function private.genesis_notify_nutrition_schedule();

-- ------------------------------------------------------------------------------------------------ parches anclados
do $patch$
declare
  v_fn regprocedure;
  v_source text;
  v_anchor text;
  v_replacement text;
  v_patches jsonb := jsonb_build_array(
    -- Guarda del plan: la programada es aprobada, del mismo plan y distinta de la seleccionada; un plan nace sin programación.
    jsonb_build_array('private.genesis_guard_nutrition_plan()',
      E'  new.updated_at := clock_timestamp();\n  return new;\n',
      E'  -- F2: versión programada válida (aprobada, del mismo plan, distinta de la seleccionada); un plan nace sin programación.\n'
      || E'  if tg_op = ''INSERT'' and new.scheduled_version_id is not null then\n'
      || E'    raise exception ''GENESIS_NUTRITION_PLAN_MUST_START_EMPTY'';\n'
      || E'  end if;\n'
      || E'  if new.scheduled_version_id is not null and (new.scheduled_version_id = new.active_version_id or not exists (\n'
      || E'    select 1 from public.athlete_nutrition_plan_versions v\n'
      || E'    where v.id = new.scheduled_version_id and v.plan_id = new.id and v.status = ''APPROVED'')) then\n'
      || E'    raise exception ''GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID'';\n'
      || E'  end if;\n'
      || E'  new.updated_at := clock_timestamp();\n  return new;\n'),
    -- Lectura semanal: versión vigente por el resolutor único; informa la programación pendiente.
    jsonb_build_array('private.genesis_nutrition_read_weekly(uuid,text)',
      E'    where id=v_plan.active_version_id and plan_id=v_plan.id and status=''APPROVED'';\n',
      E'    where id=private.genesis_nutrition_effective_version_id(v_plan.id,v_now) and plan_id=v_plan.id and status=''APPROVED'';\n'),
    jsonb_build_array('private.genesis_nutrition_read_weekly(uuid,text)',
      E'    ''selected_time_zone'',v_version.time_zone,''requested_day_type'',p_day_type,\n',
      E'    ''selected_time_zone'',v_version.time_zone,''requested_day_type'',p_day_type,\n'
      || E'    ''scheduled_version_id'',case when v_plan.scheduled_version_id is distinct from v_version.id then v_plan.scheduled_version_id end,\n'
      || E'    ''scheduled_starts_on'',(select s.starts_on from public.athlete_nutrition_plan_versions s\n'
      || E'      where s.id=v_plan.scheduled_version_id and s.id is distinct from v_version.id),\n'),
    jsonb_build_array('private.genesis_nutrition_read(uuid,text)',
      E'    where id=v_plan.active_version_id and plan_id=v_plan.id and status=''APPROVED'';\n',
      E'    where id=private.genesis_nutrition_effective_version_id(v_plan.id,v_now) and plan_id=v_plan.id and status=''APPROVED'';\n'),
    -- Selección: consolidar una programación vigente; una versión futura no reemplaza el plan vigente hoy (se programa).
    jsonb_build_array('private.genesis_nutrition_select(uuid,uuid,integer)',
      E'  if v_plan.active_version_id is distinct from p_version_id then\n'
      || E'    update public.athlete_nutrition_plans\n'
      || E'      set active_version_id=p_version_id, selection_revision=selection_revision+1,\n'
      || E'          selected_by=v_actor, selected_at=v_now\n'
      || E'      where id=v_plan.id returning * into v_plan;\n'
      || E'  end if;\n',
      E'  -- F2: una programación que ya está vigente pasa a ser la selección antes de cambiar nada.\n'
      || E'  if private.genesis_nutrition_promote_scheduled(v_plan.id, v_now) then\n'
      || E'    select * into v_plan from public.athlete_nutrition_plans where id=v_plan.id;\n'
      || E'  end if;\n'
      || E'  -- F2: una versión que empieza en el futuro no reemplaza el plan vigente hoy: se programa.\n'
      || E'  if v_version.starts_on > (v_now at time zone v_version.time_zone)::date\n'
      || E'     and v_plan.active_version_id is distinct from p_version_id\n'
      || E'     and exists (select 1 from public.athlete_nutrition_plan_versions av where av.id=v_plan.active_version_id\n'
      || E'       and private.genesis_nutrition_effective_state(v_program.status::text, v_program.starts_at, v_program.ends_at,\n'
      || E'         av.starts_on, av.ends_on, av.time_zone, v_now)=''EFFECTIVE'') then\n'
      || E'    if v_plan.scheduled_version_id is distinct from p_version_id then\n'
      || E'      update public.athlete_nutrition_plans\n'
      || E'        set scheduled_version_id=p_version_id, selection_revision=selection_revision+1,\n'
      || E'            selected_by=v_actor, selected_at=v_now\n'
      || E'        where id=v_plan.id returning * into v_plan;\n'
      || E'    end if;\n'
      || E'  elsif v_plan.active_version_id is distinct from p_version_id then\n'
      || E'    update public.athlete_nutrition_plans\n'
      || E'      set active_version_id=p_version_id,\n'
      || E'          scheduled_version_id=case when scheduled_version_id=p_version_id then null else scheduled_version_id end,\n'
      || E'          selection_revision=selection_revision+1,\n'
      || E'          selected_by=v_actor, selected_at=v_now\n'
      || E'      where id=v_plan.id returning * into v_plan;\n'
      || E'  end if;\n'),
    jsonb_build_array('private.genesis_nutrition_select(uuid,uuid,integer)',
      E'    ''selected_by'',v_plan.selected_by,''selected_at'',v_plan.selected_at);\n',
      E'    ''selected_by'',v_plan.selected_by,''selected_at'',v_plan.selected_at,\n'
      || E'    ''scheduled_version_id'',v_plan.scheduled_version_id);\n'),
    -- Disciplina: versión vigente (también si viene de la programación) y solo las comidas del día de la semana resuelto.
    jsonb_build_array('public.save_daily_discipline_checkin(jsonb)',
      E'      and p.active_version_id = v_plan_version_id;\n',
      E'      and v_plan_version_id in (p.active_version_id, p.scheduled_version_id);\n'),
    jsonb_build_array('public.save_daily_discipline_checkin(jsonb)',
      E'    where m.version_id = v_plan_version_id\n      and m.day_type = v_resolved_day_type;\n',
      E'    where m.version_id = v_plan_version_id\n      and m.day_type = v_resolved_day_type\n'
      || E'      and m.week_day = (v_effective_plan #>> ''{effective_plan,resolved_week_day}'')::smallint;\n'),
    jsonb_build_array('public.save_daily_discipline_checkin(jsonb)',
      E'        and m.meal_number = v_meal_num;\n',
      E'        and m.meal_number = v_meal_num\n'
      || E'        and m.week_day = (v_effective_plan #>> ''{effective_plan,resolved_week_day}'')::smallint;\n')
  );
  v_patch jsonb;
begin
  for v_patch in select value from jsonb_array_elements(v_patches) loop
    v_fn := (v_patch->>0)::regprocedure;
    v_anchor := v_patch->>1;
    v_replacement := v_patch->>2;
    select replace(pg_catalog.pg_get_functiondef(v_fn), E'\r', '') into v_source;
    if (length(v_source) - length(replace(v_source, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'GENESIS_F2_SCHEDULE_ANCHOR_NOT_FOUND % · %', v_fn, left(v_anchor, 60);
    end if;
    execute replace(v_source, v_anchor, v_replacement);
  end loop;
end
$patch$;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_effective_version_id(uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_promote_scheduled(uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_selection_lock(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_selection_json(public.athlete_nutrition_plans,uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.genesis_notify_nutrition_schedule() from public, anon, authenticated, service_role;
-- Mismo patrón que la selección: función privada SECURITY DEFINER invocable por authenticated a través del envoltorio público.
revoke all on function private.genesis_nutrition_schedule(uuid,uuid,integer) from public, anon, service_role;
revoke all on function private.genesis_nutrition_repeat_week(uuid,uuid,date,date,integer) from public, anon, service_role;
grant execute on function private.genesis_nutrition_schedule(uuid,uuid,integer) to authenticated;
grant execute on function private.genesis_nutrition_repeat_week(uuid,uuid,date,date,integer) to authenticated;
revoke all on function public.genesis_schedule_nutrition_version(uuid,uuid,integer) from public, anon;
revoke all on function public.genesis_repeat_nutrition_week(uuid,uuid,date,date,integer) from public, anon;
grant execute on function public.genesis_schedule_nutrition_version(uuid,uuid,integer) to authenticated;
grant execute on function public.genesis_repeat_nutrition_week(uuid,uuid,date,date,integer) to authenticated;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
declare
  v_def text;
begin
  v_def := pg_catalog.pg_get_functiondef('private.genesis_nutrition_read_weekly(uuid,text)'::regprocedure);
  if position('genesis_nutrition_effective_version_id(v_plan.id,v_now)' in v_def) = 0 or position('v_plan.active_version_id' in v_def) > 0 then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: read_weekly';
  end if;
  v_def := pg_catalog.pg_get_functiondef('private.genesis_nutrition_read(uuid,text)'::regprocedure);
  if position('genesis_nutrition_effective_version_id(v_plan.id,v_now)' in v_def) = 0 then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: read';
  end if;
  v_def := pg_catalog.pg_get_functiondef('public.save_daily_discipline_checkin(jsonb)'::regprocedure);
  if position('p.active_version_id = v_plan_version_id' in v_def) > 0
     or (length(v_def) - length(replace(v_def, '{effective_plan,resolved_week_day}', ''))) / length('{effective_plan,resolved_week_day}') <> 2 then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: discipline';
  end if;
  v_def := pg_catalog.pg_get_functiondef('private.genesis_nutrition_select(uuid,uuid,integer)'::regprocedure);
  if position('genesis_nutrition_promote_scheduled' in v_def) = 0 then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: select';
  end if;
  -- Ningún plan cambia de versión vigente al aplicar (todavía no hay programaciones).
  if exists (select 1 from public.athlete_nutrition_plans n
             where private.genesis_nutrition_effective_version_id(n.id, clock_timestamp()) is distinct from n.active_version_id) then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: effective versions changed';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_nutrition_effective_version_id(uuid,timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.genesis_repeat_nutrition_week(uuid,uuid,date,date,integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_schedule_nutrition_version(uuid,uuid,integer)', 'execute')
     or not has_function_privilege('authenticated', 'private.genesis_nutrition_repeat_week(uuid,uuid,date,date,integer)', 'execute') then
    raise exception 'GENESIS_F2_SCHEDULE_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;

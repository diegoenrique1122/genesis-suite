-- GENESIS OS — F2 · Reversión de 20261202014755_genesis_f2_nutrition_schedule_queue (cola de vigencias futuras).
--
-- 1. Consolida en active_version_id la versión que HOY rige por la cola: con las funciones anteriores el atleta sigue viendo
--    el mismo plan.
-- 2. Recrea athlete_nutrition_plans.scheduled_version_id con la PRÓXIMA programada de cada plan (el modelo anterior admite una).
-- 3. Devuelve las funciones a las definiciones de 20261202011916 (copiadas literalmente de esa migración) y retira las de la cola.
-- 4. CONSERVA private.nutrition_version_schedule si tiene filas (inerte sin la migración); reaplicar la reutiliza. Si está
--    vacía, se retira: la reversión es exacta.
--
-- Cuándo NO revertir: con varias semanas programadas en uso, revertir deja solo la próxima en vigor automático; se prefiere
-- corregir hacia delante.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('public.genesis_unschedule_nutrition_version(uuid,uuid,integer)') is null then
    raise exception 'GENESIS_F2_QUEUE_NOT_APPLIED';
  end if;
end
$preflight$;

update public.athlete_nutrition_plans n
set active_version_id = private.genesis_nutrition_effective_version_id(n.id, clock_timestamp()),
    selection_revision = n.selection_revision + 1, selected_at = clock_timestamp()
where private.genesis_nutrition_effective_version_id(n.id, clock_timestamp()) is distinct from n.active_version_id;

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
comment on column public.athlete_nutrition_plans.scheduled_version_id is
  'F2 · Versión aprobada que entra en vigor en su starts_on (zona de la versión). Hasta entonces rige active_version_id.';
update public.athlete_nutrition_plans n
set scheduled_version_id = private.genesis_nutrition_next_scheduled(n.id, clock_timestamp())
where private.genesis_nutrition_next_scheduled(n.id, clock_timestamp()) is not null;

drop trigger if exists trg_genesis_notify_nutrition_schedule_queue on private.nutrition_version_schedule;

do $unpatch$
declare
  v_fn regprocedure;
  v_source text;
  v_anchor text;
  v_replacement text;
  v_patches jsonb := jsonb_build_array(
    -- Guarda del plan: la validación de la columna desaparece con la columna (la cola valida al encolar).
    jsonb_build_array('private.genesis_guard_nutrition_plan()',
      E'  -- F2: versión programada válida (aprobada, del mismo plan, distinta de la seleccionada); un plan nace sin programación.\n'
      || E'  if tg_op = ''INSERT'' and new.scheduled_version_id is not null then\n'
      || E'    raise exception ''GENESIS_NUTRITION_PLAN_MUST_START_EMPTY'';\n'
      || E'  end if;\n'
      || E'  if new.scheduled_version_id is not null and (new.scheduled_version_id = new.active_version_id or not exists (\n'
      || E'    select 1 from public.athlete_nutrition_plan_versions v\n'
      || E'    where v.id = new.scheduled_version_id and v.plan_id = new.id and v.status = ''APPROVED'')) then\n'
      || E'    raise exception ''GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID'';\n'
      || E'  end if;\n'
      || E'  new.updated_at := clock_timestamp();\n  return new;\n',
      E'  new.updated_at := clock_timestamp();\n  return new;\n'),
    -- Lectura semanal: próxima programada, lista de programadas y origen de la vigente.
    jsonb_build_array('private.genesis_nutrition_read_weekly(uuid,text)',
      E'    ''scheduled_version_id'',case when v_plan.scheduled_version_id is distinct from v_version.id then v_plan.scheduled_version_id end,\n'
      || E'    ''scheduled_starts_on'',(select s.starts_on from public.athlete_nutrition_plan_versions s\n'
      || E'      where s.id=v_plan.scheduled_version_id and s.id is distinct from v_version.id),\n',
      E'    ''scheduled_version_id'',private.genesis_nutrition_next_scheduled(v_plan.id,v_now),\n'
      || E'    ''scheduled_starts_on'',(select s.starts_on from public.athlete_nutrition_plan_versions s\n'
      || E'      where s.id=private.genesis_nutrition_next_scheduled(v_plan.id,v_now)),\n'
      || E'    ''scheduled'',private.genesis_nutrition_scheduled_list(v_plan.id,v_now),\n'
      || E'    ''selected_from_schedule'',(v_version.id is not null and v_version.id is distinct from v_plan.active_version_id),\n'),
    -- Selección: una versión futura con plan vigente entra en la cola.
    jsonb_build_array('private.genesis_nutrition_select(uuid,uuid,integer)',
      E'    if v_plan.scheduled_version_id is distinct from p_version_id then\n'
      || E'      update public.athlete_nutrition_plans\n'
      || E'        set scheduled_version_id=p_version_id, selection_revision=selection_revision+1,\n'
      || E'            selected_by=v_actor, selected_at=v_now\n'
      || E'        where id=v_plan.id returning * into v_plan;\n'
      || E'    end if;\n',
      E'    if private.genesis_nutrition_enqueue(v_plan.id, p_version_id, v_actor) then\n'
      || E'      update public.athlete_nutrition_plans\n'
      || E'        set selection_revision=selection_revision+1, selected_by=v_actor, selected_at=v_now\n'
      || E'        where id=v_plan.id returning * into v_plan;\n'
      || E'    end if;\n'),
    jsonb_build_array('private.genesis_nutrition_select(uuid,uuid,integer)',
      E'  elsif v_plan.active_version_id is distinct from p_version_id then\n'
      || E'    update public.athlete_nutrition_plans\n'
      || E'      set active_version_id=p_version_id,\n'
      || E'          scheduled_version_id=case when scheduled_version_id=p_version_id then null else scheduled_version_id end,\n',
      E'  elsif v_plan.active_version_id is distinct from p_version_id then\n'
      || E'    delete from private.nutrition_version_schedule where version_id=p_version_id;\n'
      || E'    update public.athlete_nutrition_plans\n'
      || E'      set active_version_id=p_version_id,\n'),
    jsonb_build_array('private.genesis_nutrition_select(uuid,uuid,integer)',
      E'    ''scheduled_version_id'',v_plan.scheduled_version_id);\n',
      E'    ''scheduled_version_id'',private.genesis_nutrition_next_scheduled(v_plan.id, v_now));\n'),
    -- Disciplina: la versión debe ser del plan del atleta; que esté vigente lo decide la lectura (sin punteros).
    jsonb_build_array('public.save_daily_discipline_checkin(jsonb)',
      E'      and v_plan_version_id in (p.active_version_id, p.scheduled_version_id);\n',
      E'      and exists (select 1 from public.athlete_nutrition_plan_versions pv\n'
      || E'        where pv.id = v_plan_version_id and pv.plan_id = p.id);\n')
  );
  v_patch jsonb;
begin
  for v_patch in select value from jsonb_array_elements(v_patches) loop
    v_fn := (v_patch->>0)::regprocedure;
    v_anchor := v_patch->>2;
    v_replacement := v_patch->>1;
    select replace(pg_catalog.pg_get_functiondef(v_fn), E'\r', '') into v_source;
    if (length(v_source) - length(replace(v_source, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'GENESIS_F2_QUEUE_REVERT_ANCHOR_NOT_FOUND % · %', v_fn, left(v_anchor, 60);
    end if;
    execute replace(v_source, v_anchor, v_replacement);
  end loop;
end
$unpatch$;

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
revoke all on function private.genesis_notify_nutrition_schedule() from public, anon, authenticated, service_role;

drop function if exists public.genesis_unschedule_nutrition_version(uuid,uuid,integer);
drop function if exists private.genesis_nutrition_unschedule(uuid,uuid,integer);
drop function if exists private.genesis_notify_nutrition_schedule_queue();
drop function if exists private.genesis_nutrition_enqueue(uuid,uuid,uuid);
drop function if exists private.genesis_nutrition_scheduled_list(uuid,timestamptz);
drop function if exists private.genesis_nutrition_next_scheduled(uuid,timestamptz);

do $empty$
begin
  if not exists (select 1 from private.nutrition_version_schedule) then
    drop table private.nutrition_version_schedule;
  end if;
end
$empty$;

do $assert$
begin
  if position('nutrition_version_schedule' in pg_catalog.pg_get_functiondef('private.genesis_nutrition_effective_version_id(uuid,timestamptz)'::regprocedure)) > 0
     or position('nutrition_version_schedule' in pg_catalog.pg_get_functiondef('private.genesis_nutrition_select(uuid,uuid,integer)'::regprocedure)) > 0
     or position('p.scheduled_version_id' in pg_catalog.pg_get_functiondef('public.save_daily_discipline_checkin(jsonb)'::regprocedure)) = 0
     or position('scheduled_version_id' in pg_catalog.pg_get_functiondef('private.genesis_guard_nutrition_plan()'::regprocedure)) = 0 then
    raise exception 'GENESIS_F2_QUEUE_REVERT_ASSERTION_FAILED: definitions';
  end if;
end
$assert$;

commit;

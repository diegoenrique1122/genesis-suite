-- GENESIS OS — F2 (lote de actualización, dic 2026) · Cola de vigencias futuras («Repetir semana» encadenable).
--
-- Problema detectado al preparar la aceptación E2E: 20261202011916 guarda UNA sola versión programada por plan. Tras aprobar
-- la propuesta para la semana próxima, «Repetir semana» para la siguiente se rechazaba (GENESIS_NUTRITION_SCHEDULE_OCCUPIED):
-- un coach no podía encadenar semanas.
--
-- Qué cambia:
--   1. private.nutrition_version_schedule: cola de versiones APROBADAS programadas por plan (una fila por versión).
--      La versión vigente en un instante es la programada de inicio más reciente que ya empezó (en la zona de la versión);
--      si ninguna empezó, la seleccionada. Mismo resolutor único: private.genesis_nutrition_effective_version_id.
--   2. Programar, repetir semana y seleccionar una futura añaden a la cola; dos programadas no pueden empezar el mismo día.
--      public.genesis_unschedule_nutrition_version cancela una programación concreta.
--   3. La lectura semanal informa la próxima programada, la lista de programadas y si la vigente viene de la cola.
--   4. Disciplina reconoce la versión vigente sin depender de punteros del plan (la versión debe ser de su plan y estar
--      vigente según la lectura, como antes).
--   5. La columna athlete_nutrition_plans.scheduled_version_id se migra a la cola y se elimina.
--
-- Qué NO cambia: ninguna versión vigente (comprobado al final), selecciones, versiones, comidas ni registros.
-- Reversión: supabase/rollbacks/20261202014755_genesis_f2_nutrition_schedule_queue.revert.sql (consolida las programaciones ya
-- vigentes, devuelve la próxima futura a la columna y conserva la cola).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_effective_version_id(uuid,timestamp with time zone)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public'
       and table_name = 'athlete_nutrition_plans' and column_name = 'scheduled_version_id') then
    raise exception 'GENESIS_F2_QUEUE_REQUIRES_SCHEDULE';
  end if;
  if to_regprocedure('public.genesis_unschedule_nutrition_version(uuid,uuid,integer)') is not null then
    raise exception 'GENESIS_F2_QUEUE_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- Ninguna versión vigente puede cambiar al aplicar: se guarda la foto antes y se compara al final.
create temp table f2_queue_effective_before on commit drop as
select n.id as plan_id, private.genesis_nutrition_effective_version_id(n.id, clock_timestamp()) as version_id
from public.athlete_nutrition_plans n;

-- ------------------------------------------------------------------------------------------------ cola
create table if not exists private.nutrition_version_schedule (
  version_id uuid primary key,
  plan_id uuid not null,
  scheduled_by uuid references public.users_master(id) on delete set null,
  scheduled_at timestamptz not null default clock_timestamp(),
  constraint nutrition_version_schedule_version_fk foreign key (version_id, plan_id)
    references public.athlete_nutrition_plan_versions(id, plan_id) on delete cascade
);
create index if not exists nutrition_version_schedule_plan_idx on private.nutrition_version_schedule (plan_id);
create index if not exists nutrition_version_schedule_by_idx on private.nutrition_version_schedule (scheduled_by) where scheduled_by is not null;
comment on table private.nutrition_version_schedule is
  'F2 · Versiones aprobadas programadas por plan. Rige la de inicio más reciente que ya empezó; si ninguna, la seleccionada.';
alter table private.nutrition_version_schedule enable row level security;
revoke all on table private.nutrition_version_schedule from public, anon, authenticated, service_role;

insert into private.nutrition_version_schedule (version_id, plan_id, scheduled_by, scheduled_at)
select n.scheduled_version_id, n.id, n.selected_by, coalesce(n.selected_at, clock_timestamp())
from public.athlete_nutrition_plans n
where n.scheduled_version_id is not null
on conflict (version_id) do nothing;

-- ------------------------------------------------------------------------------------------------ resolutor y auxiliares
create or replace function private.genesis_nutrition_effective_version_id(p_plan uuid, p_at timestamptz)
returns uuid
language sql
stable
set search_path to ''
as $$
  select coalesce(
    (select q.version_id
     from private.nutrition_version_schedule q
     join public.athlete_nutrition_plan_versions v on v.id = q.version_id and v.plan_id = q.plan_id and v.status = 'APPROVED'
     where q.plan_id = p_plan and (p_at at time zone v.time_zone)::date >= v.starts_on
     order by v.starts_on desc, q.scheduled_at desc
     limit 1),
    (select n.active_version_id from public.athlete_nutrition_plans n where n.id = p_plan));
$$;

-- Próxima programada que todavía no empezó (la que verá el atleta después).
create or replace function private.genesis_nutrition_next_scheduled(p_plan uuid, p_at timestamptz)
returns uuid
language sql
stable
set search_path to ''
as $$
  select q.version_id
  from private.nutrition_version_schedule q
  join public.athlete_nutrition_plan_versions v on v.id = q.version_id and v.plan_id = q.plan_id and v.status = 'APPROVED'
  where q.plan_id = p_plan and (p_at at time zone v.time_zone)::date < v.starts_on
  order by v.starts_on, q.scheduled_at
  limit 1;
$$;

create or replace function private.genesis_nutrition_scheduled_list(p_plan uuid, p_at timestamptz)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('version_id', v.id, 'version_number', v.version_number, 'starts_on', v.starts_on,
      'ends_on', v.ends_on, 'time_zone', v.time_zone) order by v.starts_on, q.scheduled_at), '[]'::jsonb)
  from private.nutrition_version_schedule q
  join public.athlete_nutrition_plan_versions v on v.id = q.version_id and v.plan_id = q.plan_id and v.status = 'APPROVED'
  where q.plan_id = p_plan and (p_at at time zone v.time_zone)::date < v.starts_on;
$$;

-- Añade a la cola una versión aprobada del plan. Dos programadas no pueden empezar el mismo día (sería ambiguo).
create or replace function private.genesis_nutrition_enqueue(p_plan uuid, p_version uuid, p_actor uuid)
returns boolean
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_starts date;
begin
  select v.starts_on into v_starts from public.athlete_nutrition_plan_versions v
  where v.id = p_version and v.plan_id = p_plan and v.status = 'APPROVED';
  if v_starts is null then raise exception 'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID'; end if;
  if exists (select 1 from public.athlete_nutrition_plans n where n.id = p_plan and n.active_version_id = p_version) then
    raise exception 'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID';
  end if;
  if exists (select 1 from private.nutrition_version_schedule q
             join public.athlete_nutrition_plan_versions v on v.id = q.version_id
             where q.plan_id = p_plan and q.version_id <> p_version and v.starts_on = v_starts) then
    raise exception 'GENESIS_NUTRITION_SCHEDULE_OCCUPIED';
  end if;
  insert into private.nutrition_version_schedule (version_id, plan_id, scheduled_by)
  values (p_version, p_plan, p_actor)
  on conflict (version_id) do nothing;
  return found;
end;
$$;

-- La programada que ya rige pasa a ser la seleccionada; las anteriores a ella salen de la cola (ya no pueden regir).
create or replace function private.genesis_nutrition_promote_scheduled(p_plan uuid, p_at timestamptz)
returns boolean
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_target uuid;
  v_starts date;
begin
  select q.version_id, v.starts_on into v_target, v_starts
  from private.nutrition_version_schedule q
  join public.athlete_nutrition_plan_versions v on v.id = q.version_id and v.plan_id = q.plan_id and v.status = 'APPROVED'
  where q.plan_id = p_plan and (p_at at time zone v.time_zone)::date >= v.starts_on
  order by v.starts_on desc, q.scheduled_at desc
  limit 1;
  if v_target is null then return false; end if;
  delete from private.nutrition_version_schedule q
  using public.athlete_nutrition_plan_versions v
  where q.plan_id = p_plan and v.id = q.version_id and v.starts_on <= v_starts;
  update public.athlete_nutrition_plans
  set active_version_id = v_target, selection_revision = selection_revision + 1, selected_at = p_at
  where id = p_plan and active_version_id is distinct from v_target;
  return true;
end;
$$;

create or replace function private.genesis_nutrition_selection_json(p_plan public.athlete_nutrition_plans, p_program_id uuid, p_at timestamptz)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select jsonb_build_object('plan_id', p_plan.id, 'program_id', p_program_id,
    'selected_version_id', p_plan.active_version_id,
    'scheduled_version_id', private.genesis_nutrition_next_scheduled(p_plan.id, p_at),
    'scheduled_starts_on', (select v.starts_on from public.athlete_nutrition_plan_versions v
      where v.id = private.genesis_nutrition_next_scheduled(p_plan.id, p_at)),
    'scheduled', private.genesis_nutrition_scheduled_list(p_plan.id, p_at),
    'effective_version_id', private.genesis_nutrition_effective_version_id(p_plan.id, p_at),
    'selection_revision', p_plan.selection_revision, 'selected_by', p_plan.selected_by, 'selected_at', p_plan.selected_at);
$$;

-- ------------------------------------------------------------------------------------------------ programar / cancelar
-- p_version_id nulo: cancela TODAS las programaciones del plan.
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
    delete from private.nutrition_version_schedule where plan_id = v_plan.id;
    if found then
      update public.athlete_nutrition_plans
      set selection_revision = selection_revision + 1, selected_by = auth.uid(), selected_at = v_now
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
  if private.genesis_nutrition_enqueue(v_plan.id, p_version_id, auth.uid()) then
    update public.athlete_nutrition_plans
    set selection_revision = selection_revision + 1, selected_by = auth.uid(), selected_at = v_now
    where id = v_plan.id returning * into v_plan;
  end if;
  return private.genesis_nutrition_selection_json(v_plan, p_program_id, v_now);
end;
$$;

create or replace function private.genesis_nutrition_unschedule(p_program_id uuid, p_version_id uuid, p_expected_selection_revision integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_plan public.athlete_nutrition_plans%rowtype;
  v_now timestamptz;
begin
  v_plan := private.genesis_nutrition_selection_lock(p_program_id);
  if p_expected_selection_revision is distinct from v_plan.selection_revision then
    raise exception 'GENESIS_NUTRITION_STALE_SELECTION';
  end if;
  v_now := clock_timestamp();
  if private.genesis_nutrition_promote_scheduled(v_plan.id, v_now) then
    select * into v_plan from public.athlete_nutrition_plans where id = v_plan.id;
  end if;
  delete from private.nutrition_version_schedule where plan_id = v_plan.id and version_id = p_version_id;
  if not found then raise exception 'GENESIS_NUTRITION_SCHEDULED_VERSION_INVALID'; end if;
  update public.athlete_nutrition_plans
  set selection_revision = selection_revision + 1, selected_by = auth.uid(), selected_at = v_now
  where id = v_plan.id returning * into v_plan;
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
  if exists (select 1 from private.nutrition_version_schedule q join public.athlete_nutrition_plan_versions v on v.id = q.version_id
             where q.plan_id = v_plan.id and v.starts_on = p_starts_on) then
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
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp()
  where id = v_new.id;
  update public.athlete_nutrition_plan_versions
  set status = 'APPROVED', reviewed_by = v_actor, reviewed_at = clock_timestamp(),
      review_note = 'Repetición de la versión ' || v_source.version_number || ' aprobada: contenido idéntico, nuevas fechas.'
  where id = v_new.id returning * into v_new;
  perform private.genesis_nutrition_enqueue(v_plan.id, v_new.id, v_actor);
  update public.athlete_nutrition_plans
  set selection_revision = selection_revision + 1, selected_by = v_actor, selected_at = v_now
  where id = v_plan.id returning * into v_plan;
  return private.genesis_nutrition_selection_json(v_plan, p_program_id, v_now)
    || jsonb_build_object('version_id', v_new.id, 'version_number', v_new.version_number, 'source_version_id', v_source.id);
end;
$$;

create or replace function public.genesis_unschedule_nutrition_version(p_program_id uuid, p_version_id uuid, p_expected_selection_revision integer)
returns jsonb
language sql
set search_path to ''
as $$
  select private.genesis_nutrition_unschedule(p_program_id, p_version_id, p_expected_selection_revision);
$$;

-- Aviso al atleta al programar un cambio (sin detalles del plan): ahora al entrar en la cola.
create or replace function private.genesis_notify_nutrition_schedule_queue()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare athlete uuid; athlete_user uuid;
begin
  select n.athlete_id, a.user_id into athlete, athlete_user
  from public.athlete_nutrition_plans n join public.athletes_profile a on a.id = n.athlete_id where n.id = new.plan_id;
  perform private.genesis_profile_notification(athlete_user, 'NUTRITION_UPDATED', 'ATHLETE', athlete,
    'Cambio de plan nutricional programado',
    'Tu plan nutricional tiene un cambio programado. Tu plan de hoy no cambia; revisa la fecha en El Arquitecto.');
  return new;
end;
$$;
drop trigger if exists trg_genesis_notify_nutrition_schedule_queue on private.nutrition_version_schedule;
create trigger trg_genesis_notify_nutrition_schedule_queue
after insert on private.nutrition_version_schedule
for each row execute function private.genesis_notify_nutrition_schedule_queue();

-- ------------------------------------------------------------------------------------------------ parches anclados
do $patch$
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
      || E'  end if;\n',
      ''),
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
    v_anchor := v_patch->>1;
    v_replacement := v_patch->>2;
    select replace(pg_catalog.pg_get_functiondef(v_fn), E'\r', '') into v_source;
    if (length(v_source) - length(replace(v_source, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'GENESIS_F2_QUEUE_ANCHOR_NOT_FOUND % · %', v_fn, left(v_anchor, 60);
    end if;
    execute replace(v_source, v_anchor, v_replacement);
  end loop;
end
$patch$;

-- ------------------------------------------------------------------------------------------------ fuera la columna
drop trigger if exists trg_genesis_notify_nutrition_schedule on public.athlete_nutrition_plans;
drop function if exists private.genesis_notify_nutrition_schedule();
drop index if exists public.athlete_nutrition_plans_scheduled_version_idx;
alter table public.athlete_nutrition_plans drop constraint if exists athlete_nutrition_scheduled_version_fk;
alter table public.athlete_nutrition_plans drop column if exists scheduled_version_id;

-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_next_scheduled(uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_scheduled_list(uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_enqueue(uuid,uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_notify_nutrition_schedule_queue() from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_unschedule(uuid,uuid,integer) from public, anon, service_role;
grant execute on function private.genesis_nutrition_unschedule(uuid,uuid,integer) to authenticated;
revoke all on function public.genesis_unschedule_nutrition_version(uuid,uuid,integer) from public, anon;
grant execute on function public.genesis_unschedule_nutrition_version(uuid,uuid,integer) to authenticated;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
begin
  if exists (select 1 from f2_queue_effective_before b
             where private.genesis_nutrition_effective_version_id(b.plan_id, clock_timestamp()) is distinct from b.version_id) then
    raise exception 'GENESIS_F2_QUEUE_ASSERTION_FAILED: effective versions changed';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public','private') and p.prokind = 'f'
               and position('scheduled_version_id' in replace(pg_get_functiondef(p.oid), '''scheduled_version_id''', '')) > 0) then
    raise exception 'GENESIS_F2_QUEUE_ASSERTION_FAILED: a function still reads the dropped column';
  end if;
  if position('resolved_week_day' in pg_catalog.pg_get_functiondef('public.save_daily_discipline_checkin(jsonb)'::regprocedure)) = 0 then
    raise exception 'GENESIS_F2_QUEUE_ASSERTION_FAILED: discipline weekday fix lost';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_nutrition_enqueue(uuid,uuid,uuid)', 'execute')
     or has_table_privilege('authenticated', 'private.nutrition_version_schedule', 'select')
     or not has_function_privilege('authenticated', 'public.genesis_unschedule_nutrition_version(uuid,uuid,integer)', 'execute') then
    raise exception 'GENESIS_F2_QUEUE_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;

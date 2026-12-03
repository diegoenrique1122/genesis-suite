-- GENESIS OS — F2 · Reversión de 20261202011916_genesis_f2_nutrition_schedule.
--
-- 1. Consolida las programaciones que YA están vigentes (pasan a active_version_id): con las funciones anteriores, el atleta
--    sigue viendo exactamente el mismo plan hoy.
-- 2. Devuelve las funciones a su definición anterior (guarda del plan, lecturas, selección y registro de Disciplina) y
--    retira el resolutor, la programación, «Repetir semana» y el aviso de programación.
-- 3. CONSERVA la columna scheduled_version_id si quedan programaciones futuras (inertes sin la migración) y todas las versiones
--    creadas por «Repetir semana» (son versiones aprobadas normales). Reaplicar la migración las vuelve a usar. Si no queda
--    ninguna programación, la columna se retira: la reversión es exacta.
--
-- Cuándo NO revertir: con programaciones reales en uso se prefiere corregir hacia delante; mientras esté revertido, una
-- programación futura no entra en vigor sola (el coach tendría que seleccionarla en su fecha).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_effective_version_id(uuid,timestamp with time zone)') is null then
    raise exception 'GENESIS_F2_SCHEDULE_NOT_APPLIED';
  end if;
end
$preflight$;

update public.athlete_nutrition_plans n
set active_version_id = n.scheduled_version_id, scheduled_version_id = null, selection_revision = n.selection_revision + 1,
    selected_at = clock_timestamp()
where n.scheduled_version_id is not null
  and private.genesis_nutrition_effective_version_id(n.id, clock_timestamp()) = n.scheduled_version_id;

drop trigger if exists trg_genesis_notify_nutrition_schedule on public.athlete_nutrition_plans;

do $unpatch$
declare
  v_fn regprocedure;
  v_source text;
  v_patched text;
  v_original text;
  v_patches jsonb := jsonb_build_array(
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
    v_original := v_patch->>1;
    v_patched := v_patch->>2;
    select replace(pg_catalog.pg_get_functiondef(v_fn), E'\r', '') into v_source;
    if (length(v_source) - length(replace(v_source, v_patched, ''))) / length(v_patched) <> 1 then
      raise exception 'GENESIS_F2_SCHEDULE_REVERT_ANCHOR_NOT_FOUND % · %', v_fn, left(v_patched, 60);
    end if;
    execute replace(v_source, v_patched, v_original);
  end loop;
end
$unpatch$;

drop function if exists public.genesis_repeat_nutrition_week(uuid,uuid,date,date,integer);
drop function if exists public.genesis_schedule_nutrition_version(uuid,uuid,integer);
drop function if exists private.genesis_nutrition_repeat_week(uuid,uuid,date,date,integer);
drop function if exists private.genesis_nutrition_schedule(uuid,uuid,integer);
drop function if exists private.genesis_notify_nutrition_schedule();
drop function if exists private.genesis_nutrition_selection_json(public.athlete_nutrition_plans,uuid,timestamptz);
drop function if exists private.genesis_nutrition_selection_lock(uuid);
drop function if exists private.genesis_nutrition_promote_scheduled(uuid,timestamptz);
drop function if exists private.genesis_nutrition_effective_version_id(uuid,timestamptz);

do $empty$
begin
  if not exists (select 1 from public.athlete_nutrition_plans where scheduled_version_id is not null) then
    drop index if exists public.athlete_nutrition_plans_scheduled_version_idx;
    alter table public.athlete_nutrition_plans drop constraint if exists athlete_nutrition_scheduled_version_fk;
    alter table public.athlete_nutrition_plans drop column scheduled_version_id;
  end if;
end
$empty$;

do $assert$
begin
  if position('scheduled_version_id' in pg_catalog.pg_get_functiondef('private.genesis_guard_nutrition_plan()'::regprocedure)) > 0
     or position('effective_version_id' in pg_catalog.pg_get_functiondef('private.genesis_nutrition_read_weekly(uuid,text)'::regprocedure)) > 0
     or position('promote_scheduled' in pg_catalog.pg_get_functiondef('private.genesis_nutrition_select(uuid,uuid,integer)'::regprocedure)) > 0
     or position('resolved_week_day' in pg_catalog.pg_get_functiondef('public.save_daily_discipline_checkin(jsonb)'::regprocedure)) > 0 then
    raise exception 'GENESIS_F2_SCHEDULE_REVERT_ASSERTION_FAILED: definitions';
  end if;
end
$assert$;

commit;

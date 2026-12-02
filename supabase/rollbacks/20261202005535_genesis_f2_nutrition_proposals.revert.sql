-- GENESIS OS — F2 · Reversión de 20261202005535_genesis_f2_nutrition_proposals.
--
-- Devuelve las FUNCIONES a su definición anterior: quita los dos bloques de F2 de private.genesis_nutrition_write, restaura
-- public.genesis_nutrition_food_catalog tal como estaba, retira los disparadores, la RPC y los auxiliares de F2, y la columna
-- de referencia preparation_state del catálogo (dato de referencia derivado de la descripción USDA; se recalcula al reaplicar).
--
-- NO borra datos: si private.nutrition_proposals o private.nutrition_meal_locks tienen filas, se CONSERVAN (auditoría,
-- rationale y candados) y los borradores creados por F2 siguen siendo versiones normales del plan; sin la migración nadie las
-- lee ni escribe (sin permisos para anon/authenticated) y reaplicarla las reutiliza (CREATE TABLE IF NOT EXISTS).
-- Si las dos están vacías, se retiran: la reversión es exacta (mismo catálogo que antes de aplicar).
--
-- Cuándo NO revertir: si ya hay propuestas reales en uso, se prefiere corregir hacia delante (fix forward) con una migración
-- nueva; revertir deja las tareas abiertas sin interfaz hasta reaplicar.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is null then
    raise exception 'GENESIS_F2_PROPOSALS_NOT_APPLIED';
  end if;
end
$preflight$;

drop trigger if exists trg_genesis_nutrition_proposal_on_revision on private.nutrition_survey_answers;
drop trigger if exists trg_genesis_nutrition_proposal_follow_version on public.athlete_nutrition_plan_versions;

do $unpatch_write$
declare
  fn constant regprocedure := 'private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)'::regprocedure;
  source text;
  patched constant text[] := array[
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
  original constant text[] := array[
    E'    delete from public.athlete_nutrition_meals where version_id=v_id;\n',
    E'    end loop;\n  elsif p_action=''SUBMIT'' then\n'
  ];
  i integer;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  for i in 1 .. 2 loop
    if (length(source) - length(replace(source, patched[i], ''))) / length(patched[i]) <> 1 then
      raise exception 'GENESIS_F2_WRITE_REVERT_ANCHOR_NOT_FOUND %', i;
    end if;
    source := replace(source, patched[i], original[i]);
  end loop;
  execute source;
end
$unpatch_write$;

drop function if exists public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb);
drop function if exists private.genesis_nutrition_proposal_on_revision();
drop function if exists private.genesis_nutrition_proposal_follow_version();
drop function if exists private.genesis_nutrition_proposal_json(private.nutrition_proposals,text);
drop function if exists private.genesis_nutrition_rationale_valid(jsonb,integer,text);
drop function if exists private.genesis_nutrition_insert_meals(uuid,jsonb);
drop function if exists private.genesis_nutrition_assert_meal_locks(uuid,jsonb);
drop function if exists private.genesis_nutrition_meal_row_signature(uuid);
drop function if exists private.genesis_nutrition_meal_signature(jsonb);
drop function if exists private.genesis_nutrition_proposal_eligibility(uuid);
drop function if exists private.genesis_nutrition_targets_match(jsonb,jsonb);
drop function if exists private.genesis_nutrition_engine_targets(uuid,integer);
drop function if exists private.genesis_nutrition_proposal_trace(uuid,text,uuid,integer);
drop function if exists private.genesis_nutrition_trace_push(jsonb,text,uuid,jsonb);

-- Definición anterior exacta del catálogo (A2.x, 20261129041502).
CREATE OR REPLACE FUNCTION public.genesis_nutrition_food_catalog(p_query text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q text := lower(btrim(coalesce(p_query, '')));
  actor_role text;
begin
  select role::text into actor_role from public.users_master
  where id = auth.uid() and account_status::text = 'ACTIVE';
  if actor_role not in ('COACH','SUPER_ADMIN') then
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

alter table private.nutrition_food_catalog drop column if exists preparation_state;

do $empty$
begin
  if not exists (select 1 from private.nutrition_proposals) and not exists (select 1 from private.nutrition_meal_locks) then
    drop table private.nutrition_meal_locks;
    drop table private.nutrition_proposals;
  end if;
end
$empty$;

do $assert$
declare
  write_def text := pg_catalog.pg_get_functiondef('private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)'::regprocedure);
  catalog_def text := pg_catalog.pg_get_functiondef('public.genesis_nutrition_food_catalog(text)'::regprocedure);
begin
  if position('F2:' in write_def) > 0 or position('genesis_nutrition_assert_meal_locks' in write_def) > 0
     or position('preparationState' in catalog_def) > 0 or position('ATHLETE' in catalog_def) > 0 then
    raise exception 'GENESIS_F2_PROPOSALS_REVERT_ASSERTION_FAILED: definitions';
  end if;
  if to_regprocedure('private.genesis_nutrition_engine_targets(uuid,integer)') is not null
     or exists (select 1 from pg_trigger where tgname like 'trg_genesis_nutrition_proposal_%') then
    raise exception 'GENESIS_F2_PROPOSALS_REVERT_ASSERTION_FAILED: objects';
  end if;
end
$assert$;

commit;

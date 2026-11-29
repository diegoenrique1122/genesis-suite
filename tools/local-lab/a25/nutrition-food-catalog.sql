\set ON_ERROR_STOP on

begin;

alter table public.athlete_nutrition_meal_items disable trigger trg_genesis_nutrition_item_guard;

do $$
declare
  coach_user uuid;
  athlete_user uuid;
  result jsonb;
  denied boolean := false;
  tamper_denied boolean := false;
  target_meal uuid;
  next_position integer;
begin
  select id into coach_user from public.users_master
  where role::text = 'COACH' and account_status::text = 'ACTIVE' limit 1;
  select id into athlete_user from public.users_master
  where role::text = 'ATHLETE' and account_status::text = 'ACTIVE' limit 1;
  if coach_user is null or athlete_user is null then raise exception 'CATALOG_TEST_FIXTURE_MISSING'; end if;

  if has_table_privilege('authenticated', 'private.nutrition_food_catalog', 'SELECT') then
    raise exception 'CATALOG_PRIVATE_TABLE_EXPOSED';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', coach_user, 'role', 'authenticated')::text, true);
  result := public.genesis_nutrition_food_catalog(null);
  if jsonb_array_length(result) <> 26 then raise exception 'CATALOG_EXPECTED_26'; end if;

  result := public.genesis_nutrition_food_catalog('pollo');
  if jsonb_array_length(result) <> 1
    or result->0->>'sourceCode' <> 'USDA_FDC:171477'
    or (result->0->>'protein')::numeric <> 31 then
    raise exception 'CATALOG_SEARCH_OR_NUTRIENTS_INVALID';
  end if;
  result := public.genesis_nutrition_food_catalog('leche');
  if not (result->0->'allergens' @> '["MILK"]'::jsonb) then
    raise exception 'CATALOG_ALLERGEN_TAG_MISSING';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', athlete_user, 'role', 'authenticated')::text, true);
  begin
    perform public.genesis_nutrition_food_catalog(null);
  exception when sqlstate '42501' then denied := true;
  end;
  if not denied then raise exception 'CATALOG_ATHLETE_WAS_NOT_DENIED'; end if;

  select m.id, coalesce(max(i.position), 0) + 1 into target_meal, next_position
  from public.athlete_nutrition_meals m
  left join public.athlete_nutrition_meal_items i on i.meal_id = m.id
  group by m.id having coalesce(max(i.position), 0) <= 98 limit 1;
  if target_meal is null then raise exception 'CATALOG_MEAL_FIXTURE_MISSING'; end if;
  insert into public.athlete_nutrition_meal_items
    (meal_id,position,food_name,quantity,quantity_unit,portion_description,calories_kcal,protein_g,carbs_g,fat_g,nutrient_source,source_reference)
  values(target_meal,next_position,'Pechuga de pollo cocida',120,'G','120 g',198,37.2,0,4.28,'FOOD_CATALOG','USDA_FDC:171477');
  begin
    insert into public.athlete_nutrition_meal_items
      (meal_id,position,food_name,quantity,quantity_unit,portion_description,calories_kcal,protein_g,carbs_g,fat_g,nutrient_source,source_reference)
    values(target_meal,next_position + 1,'Pechuga de pollo cocida',120,'G','120 g',999,37.2,0,4.28,'FOOD_CATALOG','USDA_FDC:171477');
  exception when sqlstate '22023' then tamper_denied := true;
  end;
  if not tamper_denied then raise exception 'CATALOG_TAMPERED_MACROS_ACCEPTED'; end if;

  raise notice 'PASS NUTRITION CATALOG: 26 USDA foods, coach search and private-table authorization';
end;
$$;

alter table public.athlete_nutrition_meal_items enable trigger trg_genesis_nutrition_item_guard;

rollback;


begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

alter table private.nutrition_food_catalog
  add column allergens text[] not null default '{}'
  check (cardinality(allergens) <= 10 and array_position(allergens, null) is null
    and allergens <@ array['MILK','EGG','FISH','SHELLFISH','TREE_NUT','PEANUT','WHEAT','SOY','SESAME','GLUTEN']::text[]);

update private.nutrition_food_catalog set allergens = array['EGG'] where fdc_id = 173424;
update private.nutrition_food_catalog set allergens = array['FISH'] where fdc_id in (175168,171986);
update private.nutrition_food_catalog set allergens = array['TREE_NUT'] where fdc_id = 170567;
update private.nutrition_food_catalog set allergens = array['PEANUT'] where fdc_id = 172470;
update private.nutrition_food_catalog set allergens = array['MILK'] where fdc_id in (171265,170894);
update private.nutrition_food_catalog set allergens = array['WHEAT','GLUTEN'] where fdc_id = 169737;

create or replace function public.genesis_nutrition_food_catalog(p_query text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
$$;

revoke execute on function public.genesis_nutrition_food_catalog(text) from public, anon;
grant execute on function public.genesis_nutrition_food_catalog(text) to authenticated;

commit;

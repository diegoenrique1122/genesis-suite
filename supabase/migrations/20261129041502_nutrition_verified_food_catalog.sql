begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

create table private.nutrition_food_catalog (
  source_code text primary key,
  fdc_id bigint not null unique,
  name_es text not null,
  description_en text not null,
  aliases text[] not null default '{}',
  category text not null check (category in ('PROTEIN','CARBOHYDRATE','FAT','DAIRY','FRUIT','VEGETABLE')),
  default_grams numeric(8,2) not null check (default_grams > 0 and default_grams <= 1000),
  basis_grams numeric(8,2) not null default 100 check (basis_grams = 100),
  calories_kcal numeric(10,3) not null check (calories_kcal >= 0),
  protein_g numeric(10,3) not null check (protein_g >= 0),
  carbs_g numeric(10,3) not null check (carbs_g >= 0),
  fat_g numeric(10,3) not null check (fat_g >= 0),
  source_name text not null default 'USDA FoodData Central',
  source_version text not null,
  source_url text not null,
  verified_at date not null,
  active boolean not null default true,
  check (source_code = 'USDA_FDC:' || fdc_id::text),
  check (cardinality(aliases) <= 30 and array_position(aliases, null) is null)
);

alter table private.nutrition_food_catalog enable row level security;
revoke all on private.nutrition_food_catalog from public, anon, authenticated;

insert into private.nutrition_food_catalog
  (source_code,fdc_id,name_es,description_en,aliases,category,default_grams,calories_kcal,protein_g,carbs_g,fat_g,source_version,source_url,verified_at)
values
('USDA_FDC:171477',171477,'Pechuga de pollo cocida','Chicken, broilers or fryers, breast, meat only, cooked, roasted',array['pollo','pechuga de pollo','chicken breast'],'PROTEIN',120,165,31,0,3.57,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171477/nutrients','2026-11-28'),
('USDA_FDC:171481',171481,'Pavo cocido','Turkey, whole, meat only, cooked, roasted',array['pavo','pechuga de pavo','turkey'],'PROTEIN',120,159,29.1,0,3.84,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171481/nutrients','2026-11-28'),
('USDA_FDC:171794',171794,'Carne molida 90/10 cocida','Beef, ground, 90% lean meat / 10% fat, crumbles, cooked, pan-browned',array['carne','carne molida','res','beef'],'PROTEIN',120,230,28.4,0,12,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171794/nutrients','2026-11-28'),
('USDA_FDC:175168',175168,'Salmón del Atlántico cocido','Fish, salmon, Atlantic, farmed, cooked, dry heat',array['salmon','salmón','pescado salmon'],'PROTEIN',120,206,22.1,0,12.4,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/175168/nutrients','2026-11-28'),
('USDA_FDC:171986',171986,'Atún en agua escurrido','Fish, tuna, light, canned in water, without salt, drained solids',array['atun','atún','tuna'],'PROTEIN',120,116,25.5,0,0.82,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171986/nutrients','2026-11-28'),
('USDA_FDC:173424',173424,'Huevo cocido','Egg, whole, cooked, hard-boiled',array['huevo','huevos','egg'],'PROTEIN',100,155,12.6,1.12,10.6,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173424/nutrients','2026-11-28'),
('USDA_FDC:168878',168878,'Arroz blanco cocido','Rice, white, long-grain, regular, enriched, cooked',array['arroz','arroz blanco','rice'],'CARBOHYDRATE',150,130,2.69,28.2,0.28,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/168878/nutrients','2026-11-28'),
('USDA_FDC:173904',173904,'Avena seca','Cereals, oats, regular and quick, not fortified, dry',array['avena','hojuelas de avena','oats'],'CARBOHYDRATE',50,379,13.2,67.7,6.52,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173904/nutrients','2026-11-28'),
('USDA_FDC:172421',172421,'Lentejas cocidas','Lentils, mature seeds, cooked, boiled, without salt',array['lenteja','lentejas','lentils'],'CARBOHYDRATE',150,116,9.02,20.1,0.38,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/172421/nutrients','2026-11-28'),
('USDA_FDC:173735',173735,'Fríjoles negros cocidos','Beans, black, mature seeds, cooked, boiled, without salt',array['frijol','fríjol','frijoles','fríjoles','caraotas','black beans'],'CARBOHYDRATE',150,132,8.86,23.7,0.54,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173735/nutrients','2026-11-28'),
('USDA_FDC:173757',173757,'Garbanzos cocidos','Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled, without salt',array['garbanzo','garbanzos','chickpeas'],'CARBOHYDRATE',150,164,8.86,27.4,2.59,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173757/nutrients','2026-11-28'),
('USDA_FDC:170093',170093,'Papa horneada con piel','Potatoes, baked, flesh and skin, without salt',array['papa','papas','patata','potato'],'CARBOHYDRATE',180,93,2.5,21.2,0.13,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/170093/nutrients','2026-11-28'),
('USDA_FDC:168483',168483,'Batata horneada','Sweet potato, cooked, baked in skin, flesh, without salt',array['batata','camote','boniato','sweet potato'],'CARBOHYDRATE',180,90,2.01,20.7,0.15,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/168483/nutrients','2026-11-28'),
('USDA_FDC:169737',169737,'Pasta cocida','Pasta, cooked, enriched, without added salt',array['pasta','espagueti','spaghetti'],'CARBOHYDRATE',150,158,5.8,30.9,0.93,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/169737/nutrients','2026-11-28'),
('USDA_FDC:173241',173241,'Tortilla de maíz','Tortillas, ready-to-bake or -fry, corn, without added salt',array['tortilla','tortilla de maiz','tortilla de maíz','corn tortilla'],'CARBOHYDRATE',60,222,5.7,46.6,2.5,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173241/nutrients','2026-11-28'),
('USDA_FDC:168917',168917,'Quinua cocida','Quinoa, cooked',array['quinua','quinoa'],'CARBOHYDRATE',150,120,4.4,21.3,1.92,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/168917/nutrients','2026-11-28'),
('USDA_FDC:171705',171705,'Aguacate crudo','Avocados, raw, all commercial varieties',array['aguacate','palta','avocado'],'FAT',70,160,2,8.53,14.7,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171705/nutrients','2026-11-28'),
('USDA_FDC:170567',170567,'Almendras','Nuts, almonds',array['almendra','almendras','almonds'],'FAT',25,579,21.2,21.6,49.9,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/170567/nutrients','2026-11-28'),
('USDA_FDC:172470',172470,'Mantequilla de maní sin sal','Peanut butter, smooth style, without salt',array['mantequilla de mani','mantequilla de maní','crema de cacahuate','peanut butter'],'FAT',20,598,22.2,22.3,51.4,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/172470/nutrients','2026-11-28'),
('USDA_FDC:171413',171413,'Aceite de oliva','Oil, olive, salad or cooking',array['aceite','aceite de oliva','olive oil'],'FAT',10,884,0,0,100,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171413/nutrients','2026-11-28'),
('USDA_FDC:171265',171265,'Leche entera','Milk, whole, 3.25% milkfat, with added vitamin D',array['leche','leche entera','whole milk'],'DAIRY',240,61,3.15,4.8,3.25,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171265/nutrients','2026-11-28'),
('USDA_FDC:170894',170894,'Yogur griego natural sin grasa','Yogurt, Greek, plain, nonfat (Includes foods for USDA''s Food Distribution Program)',array['yogur','yogurt','yogur griego','greek yogurt'],'DAIRY',170,59,10.2,3.6,0.39,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/170894/nutrients','2026-11-28'),
('USDA_FDC:173944',173944,'Banano crudo','Bananas, raw',array['banano','banana','platano','plátano'],'FRUIT',120,89,1.09,22.8,0.33,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/173944/nutrients','2026-11-28'),
('USDA_FDC:171688',171688,'Manzana cruda con piel','Apples, raw, with skin (Includes foods for USDA''s Food Distribution Program)',array['manzana','apple'],'FRUIT',180,52,0.26,13.8,0.17,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/171688/nutrients','2026-11-28'),
('USDA_FDC:169967',169967,'Brócoli cocido','Broccoli, cooked, boiled, drained, without salt',array['brocoli','brócoli','broccoli'],'VEGETABLE',100,35,2.38,7.18,0.41,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/169967/nutrients','2026-11-28'),
('USDA_FDC:168462',168462,'Espinaca cruda','Spinach, raw',array['espinaca','spinach'],'VEGETABLE',100,23,2.86,3.63,0.39,'SR Legacy 04/2018','https://fdc.nal.usda.gov/fdc-app.html#/food-details/168462/nutrients','2026-11-28');

create function private.validate_nutrition_catalog_item()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c private.nutrition_food_catalog;
begin
  if new.nutrient_source <> 'FOOD_CATALOG' then return new; end if;
  select * into c from private.nutrition_food_catalog
  where source_code = new.source_reference and active;
  if c.source_code is null or new.quantity_unit <> 'G' or new.food_name <> c.name_es
    or new.calories_kcal is null or abs(new.calories_kcal - round(c.calories_kcal * new.quantity / c.basis_grams, 2)) > 0.011
    or new.protein_g is null or abs(new.protein_g - round(c.protein_g * new.quantity / c.basis_grams, 2)) > 0.011
    or new.carbs_g is null or abs(new.carbs_g - round(c.carbs_g * new.quantity / c.basis_grams, 2)) > 0.011
    or new.fat_g is null or abs(new.fat_g - round(c.fat_g * new.quantity / c.basis_grams, 2)) > 0.011 then
    raise exception 'GENESIS_NUTRITION_CATALOG_VALUE_INVALID' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function private.validate_nutrition_catalog_item() from public, anon, authenticated;

create trigger validate_nutrition_catalog_item
before insert or update of food_name, quantity, quantity_unit, calories_kcal, protein_g, carbs_g, fat_g, nutrient_source, source_reference
on public.athlete_nutrition_meal_items
for each row execute function private.validate_nutrition_catalog_item();

create function public.genesis_nutrition_food_catalog(p_query text default null)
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
      'defaultGrams', c.default_grams, 'basisGrams', c.basis_grams,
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

comment on table private.nutrition_food_catalog is
  'Curated per-100-g nutrient references copied from USDA FoodData Central; not a prescription and not directly exposed through Data API.';

commit;

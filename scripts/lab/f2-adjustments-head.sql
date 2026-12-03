-- GENESIS OS — F2 (lote de actualización, dic 2026) · Ajustes de la revisión de cierre de F2.
--
-- Qué cambia (sin editar las tres migraciones de F2 ya instaladas):
--   1. Actividad en el cambio de objetivo: una revisión de la encuesta que llega sin nivel de actividad (el cambio de objetivo
--      copia preferencias pero no la actividad) toma la ÚLTIMA actividad declarada por ese atleta, con la revisión y la fecha de
--      origen (answers.activitySource). Si no hay ninguna, no se inventa: la propuesta queda en ficha de revisión y se pide solo
--      ese dato. El atleta puede cambiarla sin repetir la encuesta (genesis_nutrition_survey UPDATE_ACTIVITY, nueva revisión) y
--      el atleta o el coach pueden confirmarla (CONFIRM_ACTIVITY, registrada en la propuesta).
--   2. Alergias no reconocidas: el servidor las detecta con el mismo criterio que el motor
--      (private.genesis_nutrition_unrecognized_allergies, paridad probada) y no acepta un menú (FULFILL/REGENERATE con borrador)
--      hasta que el coach registra su aclaración (CLARIFY_ALLERGIES: alérgenos y/o evitar, con nota, autor y fecha).
--   3. Zona horaria: un borrador usa la zona del plan del atleta (la de su última versión). Si no la hay, el atleta usa la de
--      su propio dispositivo y el coach debe confirmarla de forma explícita (time_zone_confirmed). Una zona distinta de la del
--      plan también exige confirmación explícita.
--   4. La lectura informa la zona del plan, las alergias pendientes de aclarar, las aclaraciones y la confirmación de actividad.
--
-- Qué NO cambia: propuestas, borradores, versiones, selecciones, cola de vigencias ni respuestas existentes.
-- Reversión: supabase/rollbacks/<esta versión>_genesis_f2_nutrition_review_adjustments.revert.sql (restaura las definiciones
-- instaladas por 20261202005535; conserva las aclaraciones y confirmaciones si existen).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_unschedule_nutrition_version(uuid,uuid,integer)') is null
     or to_regprocedure('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)') is null then
    raise exception 'GENESIS_F2_ADJUST_REQUIRES_F2';
  end if;
  if to_regprocedure('private.genesis_nutrition_unrecognized_allergies(text)') is not null then
    raise exception 'GENESIS_F2_ADJUST_ALREADY_APPLIED';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ columnas
alter table private.nutrition_proposals add column if not exists allergy_clarifications jsonb not null default '[]'::jsonb
  check (jsonb_typeof(allergy_clarifications) = 'array' and jsonb_array_length(allergy_clarifications) <= 20);
alter table private.nutrition_proposals add column if not exists activity_confirmation jsonb
  check (activity_confirmation is null or jsonb_typeof(activity_confirmation) = 'object');
comment on column private.nutrition_proposals.allergy_clarifications is
  'F2 · Aclaraciones del coach para alergias no reconocidas de esta revisión (término, alérgenos/evitar, nota, autor, fecha).';
comment on column private.nutrition_proposals.activity_confirmation is
  'F2 · Confirmación de la actividad heredada de una revisión anterior (quién, rol, cuándo, revisión de origen).';

-- ------------------------------------------------------------------------------------------------ alergias no reconocidas
-- Espejo exacto de parseNutritionRestrictions (src/utils/nutritionOptimizer.js): normaliza (minúsculas, sin tildes), trocea por
-- comas, punto y coma, saltos de línea, barras y «y/e/and», descarta «ninguna» y lo que contiene un término de alérgeno conocido.
create or replace function private.genesis_nutrition_unrecognized_allergies(p_text text)
returns text[]
language sql
immutable
set search_path to ''
as $$
  with base as (
    select btrim(translate(lower(coalesce(p_text, '')), 'áàäâãåéèëêíìïîóòöôõúùüûñçý', 'aaaaaaeeeeiiiiooooouuuuncy'), E' \t\n\r\f\v') as t
  ), parts as (
    select btrim(f, E' \t\n\r\f\v') as f, o
    from base, regexp_split_to_table(base.t, E'[,;\n/]|\\s+y\\s+|\\s+e\\s+|\\s+and\\s+') with ordinality as s(f, o)
    where base.t not in ('', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida')
  ), kept as (
    select f, min(o) as o from parts
    where f not in ('', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida')
      and not exists (select 1 from unnest(array['leche','lacteo','lacteos','lactosa','milk','dairy','huevo','huevos','egg',
        'pescado','atun','salmon','fish','tuna','marisco','mariscos','camaron','camarones','langostino','shellfish',
        'nuez','nueces','almendra','almendras','frutos secos','tree nut','mani','cacahuate','cacahuetes','peanut',
        'trigo','wheat','soja','soya','soy','sesamo','ajonjoli','sesame','gluten']) as term where position(term in f) > 0)
    group by f
  )
  select coalesce(array_agg(f order by o), '{}'::text[]) from kept;
$$;

-- Alergias de la revisión de una propuesta que siguen sin aclaración del coach.
create or replace function private.genesis_nutrition_pending_allergies(p_job private.nutrition_proposals)
returns text[]
language sql
stable
set search_path to ''
as $$
  select coalesce(array_agg(u.t order by u.o), '{}'::text[])
  from unnest(private.genesis_nutrition_unrecognized_allergies((
    select s.answers->>'allergies' from private.nutrition_survey_answers s
    where s.athlete_id = p_job.athlete_id and s.revision = p_job.survey_revision))) with ordinality as u(t, o)
  where not exists (select 1 from jsonb_array_elements(coalesce(p_job.allergy_clarifications, '[]'::jsonb)) e where e->>'term' = u.t);
$$;

-- ------------------------------------------------------------------------------------------------ zona horaria del plan
-- La del atleta en Genesis: la de la versión más reciente de sus planes (cualquiera de sus estados). NULL si no hay ninguna.
create or replace function private.genesis_nutrition_plan_time_zone(p_athlete uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select v.time_zone
  from public.athlete_nutrition_plan_versions v
  join public.athlete_nutrition_plans n on n.id = v.plan_id
  where n.athlete_id = p_athlete
  order by v.created_at desc, v.version_number desc
  limit 1;
$$;

-- ------------------------------------------------------------------------------------------------ actividad heredada
create or replace function private.genesis_nutrition_inherit_activity()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_src record;
begin
  if coalesce(new.answers->>'activityLevel', '') in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH') then
    return new;
  end if;
  select s.revision, s.answered_at, s.answers into v_src
  from private.nutrition_survey_answers s
  where s.athlete_id = new.athlete_id and s.revision < new.revision
    and coalesce(s.answers->>'activityLevel', '') in ('SEDENTARY','LIGHT','MODERATE','HIGH','VERY_HIGH')
  order by s.revision desc
  limit 1;
  -- Sin ninguna actividad declarada antes: no se inventa (la propuesta pedirá solo ese dato).
  if v_src.revision is null then return new; end if;
  new.answers := (new.answers - 'activitySource') || jsonb_build_object(
      'activityLevel', v_src.answers->>'activityLevel',
      'activitySource', (case when jsonb_typeof(v_src.answers->'activitySource') = 'object' then v_src.answers->'activitySource'
        else jsonb_build_object('revision', v_src.revision, 'answeredAt', v_src.answered_at) end) || jsonb_build_object('inherited', true))
    || case when coalesce(new.answers->>'trainingSessions', '') ~ '^(0|[1-9]|1[0-4])$' then '{}'::jsonb
            when coalesce(v_src.answers->>'trainingSessions', '') ~ '^(0|[1-9]|1[0-4])$'
              then jsonb_build_object('trainingSessions', v_src.answers->>'trainingSessions')
            else '{}'::jsonb end;
  return new;
end;
$$;

drop trigger if exists trg_genesis_nutrition_inherit_activity on private.nutrition_survey_answers;
create trigger trg_genesis_nutrition_inherit_activity
before insert on private.nutrition_survey_answers
for each row execute function private.genesis_nutrition_inherit_activity();

-- ------------------------------------------------------------------------------------------------ encuesta: solo la actividad
do $patch_survey$
declare
  fn constant regprocedure := 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure;
  source text;
  anchor constant text := E' elsif p_action<>''READ'' then raise exception ''NUTRITION_SURVEY_INVALID_ACTION'';\n';
  replacement constant text :=
       E' elsif p_action=''UPDATE_ACTIVITY'' then\n'
    || E'   -- F2: el atleta confirma o cambia solo su actividad: nueva revisión con el resto de respuestas de la última.\n'
    || E'   if not own then raise exception ''NUTRITION_SURVEY_OWNER_REQUIRED'' using errcode=''42501''; end if;\n'
    || E'   if p_revision is distinct from r.revision or r.pending then raise exception ''NUTRITION_SURVEY_STALE''; end if;\n'
    || E'   if jsonb_typeof(p_answers) is distinct from ''object''\n'
    || E'     or exists (select 1 from jsonb_object_keys(p_answers) k where k not in (''activityLevel'',''trainingSessions''))\n'
    || E'     or coalesce(p_answers->>''activityLevel'','''') not in (''SEDENTARY'',''LIGHT'',''MODERATE'',''HIGH'',''VERY_HIGH'')\n'
    || E'     or coalesce(p_answers->>''trainingSessions'','''') !~ ''^(0|[1-9]|1[0-4])$''\n'
    || E'   then raise exception ''NUTRITION_SURVEY_INVALID''; end if;\n'
    || E'   insert into private.nutrition_survey_answers(athlete_id,revision,answers)\n'
    || E'   select a.id,r.revision+1,(s.answers-''activitySource'')||jsonb_build_object(''activityLevel'',p_answers->>''activityLevel'',''trainingSessions'',p_answers->>''trainingSessions'')\n'
    || E'   from private.nutrition_survey_answers s where s.athlete_id=a.id order by s.revision desc limit 1;\n'
    || E'   if not found then raise exception ''NUTRITION_SURVEY_INVALID''; end if;\n'
    || E'   update private.nutrition_survey_requests set revision=revision+1,pending=false where athlete_id=a.id returning * into r;\n'
    || anchor;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  if (length(source) - length(replace(source, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'GENESIS_F2_ADJUST_SURVEY_ANCHOR_NOT_FOUND';
  end if;
  execute replace(source, anchor, replacement);
end
$patch_survey$;

-- ------------------------------------------------------------------------------------------------ lectura de la propuesta
-- @@JSON@@

-- ------------------------------------------------------------------------------------------------ RPC de propuestas
-- Definición de 20261202005535 con: CLARIFY_ALLERGIES, CONFIRM_ACTIVITY, guardas de alergias y de zona horaria en FULFILL y
-- REGENERATE, y zona del plan / alergias pendientes en READ.
-- @@RPC@@

-- GENESIS OS — F2 · Reversión de los ajustes de la revisión de cierre (…_genesis_f2_nutrition_review_adjustments).
--
-- Restaura EXACTAMENTE las definiciones de la RPC de propuestas y de su lectura instaladas por 20261202005535 (copiadas
-- literalmente de esa migración), quita la acción UPDATE_ACTIVITY de la encuesta, el disparador de actividad heredada y los
-- auxiliares. Conserva los datos: las respuestas con actividad heredada siguen siendo revisiones normales, y las aclaraciones de
-- alergias y confirmaciones de actividad se conservan si existe alguna (columnas vacías: se retiran y la reversión es exacta).
-- Cuándo NO revertir: con aclaraciones en uso, revertir deja de exigirlas antes del menú; se prefiere corregir hacia delante.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('private.genesis_nutrition_unrecognized_allergies(text)') is null then
    raise exception 'GENESIS_F2_ADJUST_NOT_APPLIED';
  end if;
end
$preflight$;

drop trigger if exists trg_genesis_nutrition_inherit_activity on private.nutrition_survey_answers;

do $unpatch_survey$
declare
  fn constant regprocedure := 'public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure;
  source text;
  original constant text := E' elsif p_action<>''READ'' then raise exception ''NUTRITION_SURVEY_INVALID_ACTION'';\n';
  patched constant text :=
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
    || original;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  if (length(source) - length(replace(source, patched, ''))) / length(patched) <> 1 then
    raise exception 'GENESIS_F2_ADJUST_REVERT_ANCHOR_NOT_FOUND';
  end if;
  execute replace(source, patched, original);
end
$unpatch_survey$;

-- Definiciones de 20261202005535.
-- @@JSON@@

-- @@RPC@@

drop function if exists private.genesis_nutrition_inherit_activity();
drop function if exists private.genesis_nutrition_plan_time_zone(uuid);
drop function if exists private.genesis_nutrition_pending_allergies(private.nutrition_proposals);
drop function if exists private.genesis_nutrition_unrecognized_allergies(text);

do $empty$
begin
  if not exists (select 1 from private.nutrition_proposals where allergy_clarifications <> '[]'::jsonb or activity_confirmation is not null) then
    alter table private.nutrition_proposals drop column if exists allergy_clarifications;
    alter table private.nutrition_proposals drop column if exists activity_confirmation;
  end if;
end
$empty$;

do $assert$
begin
  if position('CLARIFY_ALLERGIES' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)'::regprocedure)) > 0
     or position('UPDATE_ACTIVITY' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure)) > 0
     or exists (select 1 from pg_trigger where tgname = 'trg_genesis_nutrition_inherit_activity') then
    raise exception 'GENESIS_F2_ADJUST_REVERT_ASSERTION_FAILED';
  end if;
end
$assert$;

commit;

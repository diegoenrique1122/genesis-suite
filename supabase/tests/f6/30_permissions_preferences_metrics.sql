-- GENESIS F6 · Suite 30 · Matriz de permisos (Disciplina, fotos, marca blanca, insignias), preferencias de correo y métricas
-- del piloto (F6.3). Arnés de F0 en UNA transacción que se revierte siempre.

create function pg_temp.f6p(p_uid uuid, p_sql text) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as(p_uid, p_sql);
  if v_out like 'OK:%' then return nullif(substr(v_out, 4), '')::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;
create function pg_temp.f6disc(p_uid uuid, p_athlete uuid) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select (public.genesis_discipline(''READ'', %L::uuid, current_date, ''{}''::jsonb) ->> ''athlete_id'')', p_athlete));
$$;
create function pg_temp.f6canread(p_uid uuid, p_name text) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select private.can_read_athlete_evidence_object(%L)::text', p_name));
$$;

do $f6_perm$
declare
  ce uuid; cevo uuid; cign uuid; cother uuid; cnew uuid; sa uuid;
  a1 uuid; a1u uuid; aevo uuid; aevou uuid;
  j jsonb; out text; v_plan uuid; v_version uuid; v_proposal uuid; v_item uuid; v_count bigint;
  meal text; onboarding text; progress text;
begin
  ce := pg_temp.f0_coach('ELITE', 'f6p-elite');
  cevo := pg_temp.f0_coach('EVOLUCION', 'f6p-evo');
  cign := pg_temp.f0_coach('IGNICION', 'f6p-ign');
  cother := pg_temp.f0_coach('ELITE', 'f6p-other');
  cnew := pg_temp.f0_coach('ELITE', 'f6p-new');
  sa := pg_temp.f0_super_admin('f6p-admin');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f6p-a1');
  a1u := pg_temp.f0_athlete_uid(a1);
  aevo := pg_temp.f0_athlete(cevo, 'EVOLUCION', 'f6p-aevo');
  aevou := pg_temp.f0_athlete_uid(aevo);
  perform pg_temp.f0_seat(a1);
  meal := a1::text || '/daily_meals/m.webp';
  onboarding := a1::text || '/week_0/front_1.webp';
  progress := a1::text || '/week_2/front_1.webp';

  -- ---------------------------------------------------------------------------------------------- Disciplina (perfiles)
  perform pg_temp.f0_record('P.01', 'Disciplina: atleta propietaria Élite, coach Élite asignado y Super Admin leen; otros planes, coach ajeno y no Élite no',
    pg_temp.f6disc(a1u, a1) = 'OK:' || a1 and pg_temp.f6disc(ce, a1) = 'OK:' || a1 and pg_temp.f6disc(sa, a1) = 'OK:' || a1
    and pg_temp.f6disc(aevou, aevo) ~ 'GENESIS_DISCIPLINE_NOT_ELIGIBLE' and pg_temp.f6disc(cother, a1) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED'
    and pg_temp.f6disc(cevo, aevo) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED' and pg_temp.f6disc(a1u, aevo) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_record('P.02', 'Fotos de comida: propietaria, coach Élite asignado y Super Admin; coach ajeno y coach no Élite no',
    pg_temp.f6canread(a1u, meal) = 'OK:true' and pg_temp.f6canread(ce, meal) = 'OK:true' and pg_temp.f6canread(sa, meal) = 'OK:true'
    and pg_temp.f6canread(cother, meal) = 'OK:false' and pg_temp.f6canread(cevo, aevo::text || '/daily_meals/m.webp') = 'OK:false');
  perform pg_temp.f0_record('P.03', 'Alta y progreso siguen otra regla (lectura del perfil): propietaria y coach asignado sí; coach ajeno no',
    pg_temp.f6canread(a1u, onboarding) = 'OK:true' and pg_temp.f6canread(ce, progress) = 'OK:true'
    and pg_temp.f6canread(cother, onboarding) = 'OK:false' and pg_temp.f6canread(cother, progress) = 'OK:false');
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(cnew) where id = a1;
  perform pg_temp.f0_record('P.04', 'Acceso revocado por reasignación: el coach anterior pierde Disciplina y fotos en la siguiente consulta',
    pg_temp.f6disc(ce, a1) ~ 'GENESIS_DISCIPLINE_ACCESS_DENIED' and pg_temp.f6canread(ce, meal) = 'OK:false'
    and pg_temp.f6canread(ce, progress) = 'OK:false' and pg_temp.f6disc(cnew, a1) = 'OK:' || a1);
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce) where id = a1;

  -- ---------------------------------------------------------------------------------------------- marca blanca
  perform pg_temp.f0_record('P.05', 'instagram_handle protegido en el servidor: un coach no Élite no lo cambia (antes de F6 sí podía)',
    pg_temp.f0_as(cevo, format('update public.coaches_profile set instagram_handle = %L where user_id = %L returning instagram_handle', '@f6evo', cevo))
      ~ 'GENESIS_WHITE_LABEL_ELITE_REQUIRED'
    and pg_temp.f0_as(cign, format('update public.coaches_profile set instagram_handle = %L where user_id = %L returning instagram_handle', '@f6ign', cign))
      ~ 'GENESIS_WHITE_LABEL_ELITE_REQUIRED');
  perform pg_temp.f0_record('P.06', 'Coach Élite y Super Admin sí lo cambian; un coach no Élite sigue editando campos que no son de marca',
    pg_temp.f0_as(ce, format('update public.coaches_profile set instagram_handle = %L where user_id = %L returning instagram_handle', '@f6elite', ce)) = 'OK:@f6elite'
    and pg_temp.f0_as(sa, format('update public.coaches_profile set instagram_handle = %L where user_id = %L returning instagram_handle', '@f6sa', cevo)) = 'OK:@f6sa'
    and pg_temp.f0_as(cevo, format('update public.coaches_profile set full_name = %L where user_id = %L returning full_name', 'F6 Evo Nuevo', cevo)) = 'OK:F6 Evo Nuevo');
  perform pg_temp.f0_record('P.07', 'El resto de la marca blanca sigue protegido (logo, tema, marca de agua) para no Élite',
    pg_temp.f0_as(cevo, format('update public.coaches_profile set brand_logo_url = %L where user_id = %L returning id::text', 'x.png', cevo)) ~ 'GENESIS_WHITE_LABEL_ELITE_REQUIRED'
    and pg_temp.f0_as(cevo, format('update public.coaches_profile set theme_id = %L where user_id = %L returning id::text', 'light', cevo)) ~ 'GENESIS_WHITE_LABEL_ELITE_REQUIRED'
    and pg_temp.f0_as(cevo, format('update public.coaches_profile set watermark_opacity = 30 where user_id = %L returning id::text', cevo)) ~ 'GENESIS_WHITE_LABEL_ELITE_REQUIRED');
  perform pg_temp.f0_record('P.08', 'Lecturas que el producto ya autoriza se conservan: la atleta lee la marca de su coach y la firma de plataforma',
    pg_temp.f0_as(a1u, format('select instagram_handle from public.coaches_profile where id = %L', pg_temp.f0_coach_pid(ce))) = 'OK:@f6elite'
    and pg_temp.f0_as(a1u, 'select count(*)::text from public.super_admin_settings') ~ '^OK:\d+$');
  perform pg_temp.f0_record('P.09', 'communication_mode: columna sin uso ni regla (por defecto BOTH); F6 no le da significado ni la cambia',
    (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'coaches_profile'
      and column_name = 'communication_mode') = '''BOTH''::text'
    and (select communication_mode from public.coaches_profile where user_id = ce) = 'BOTH');

  -- ---------------------------------------------------------------------------------------------- insignias
  insert into public.badges_dictionary (badge_code, badge_name) values ('F6_TEST', 'F6 prueba') returning id into v_item;
  insert into public.athlete_earned_badges (athlete_id, badge_id) values (a1, v_item);
  perform pg_temp.f0_record('P.10', 'Insignias: la atleta y su coach leen la suya; coach ajeno no; evaluar solo por la frontera del servidor; sin escritura del navegador',
    pg_temp.f0_as(a1u, format('select count(*)::text from public.athlete_earned_badges where athlete_id = %L', a1)) = 'OK:1'
    and pg_temp.f0_as(ce, format('select count(*)::text from public.athlete_earned_badges where athlete_id = %L', a1)) = 'OK:1'
    and pg_temp.f0_as(cother, format('select count(*)::text from public.athlete_earned_badges where athlete_id = %L', a1)) = 'OK:0'
    and pg_temp.f0_as(a1u, format('select (public.evaluate_athlete_badges(%L)).new_badges::text', a1)) ~ '^ERR:42501'
    and not has_table_privilege('authenticated', 'public.athlete_earned_badges', 'insert'));
  v_item := null;

  -- ---------------------------------------------------------------------------------------------- preferencias de correo
  j := pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''READ'')::text');
  perform pg_temp.f0_record('P.11', 'Atleta (B2B2C), sin decisiones: avisos operativos activados por defecto; seguimiento y ofertas desmarcados',
    j ->> 'audience' = 'B2B2C' and j #>> '{preferences,OPERATIONAL,granted}' = 'true' and j #>> '{preferences,OPERATIONAL,explicit}' = 'false'
    and j #>> '{preferences,COACH_FOLLOW_UP,granted}' = 'false' and j #>> '{preferences,ARTICLES_OFFERS,granted}' = 'false', left(j::text, 300));
  j := pg_temp.f6p(ce, 'select public.genesis_email_preferences(''READ'')::text');
  perform pg_temp.f0_record('P.12', 'Coach (B2B): solo avisos operativos y artículos/ofertas; el seguimiento del coach no aplica',
    j ->> 'audience' = 'B2B' and not (j -> 'preferences' ? 'COACH_FOLLOW_UP')
    and pg_temp.f6p(ce, 'select public.genesis_email_preferences(''SET'', ''{"locale":"es","text_version":"email-2026-12-v1","source":"SETTINGS","changes":[{"category":"COACH_FOLLOW_UP","granted":true}]}'')::text') ->> 'error'
      ~ 'CATEGORY_INVALID');
  j := pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''SET'', ''{"locale":"en","text_version":"email-2026-12-v1","source":"SIGNUP","changes":[{"category":"COACH_FOLLOW_UP","granted":true},{"category":"ARTICLES_OFFERS","granted":false}]}'')::text');
  perform pg_temp.f0_record('P.13', 'Elección expresa en el alta: idioma, versión del texto, origen y fecha quedan guardados (estado e historial)',
    j #>> '{preferences,COACH_FOLLOW_UP,granted}' = 'true' and j #>> '{preferences,COACH_FOLLOW_UP,locale}' = 'en'
    and j #>> '{preferences,COACH_FOLLOW_UP,textVersion}' = 'email-2026-12-v1' and j #>> '{preferences,COACH_FOLLOW_UP,source}' = 'SIGNUP'
    and (select count(*) from private.email_preference_events where user_id = a1u) = 2, left(j::text, 300));
  perform pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''SET'', ''{"locale":"en","text_version":"email-2026-12-v1","source":"SETTINGS","changes":[{"category":"COACH_FOLLOW_UP","granted":true}]}'')::text');
  perform pg_temp.f0_record('P.14', 'Repetir la misma elección no ensucia el historial',
    (select count(*) from private.email_preference_events where user_id = a1u) = 2);
  j := pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''UNSUBSCRIBE'', ''{"locale":"es","text_version":"email-2026-12-v1"}'')::text');
  perform pg_temp.f0_record('P.15', 'Baja en un paso: retira lo promocional, registra la revocación (origen UNSUBSCRIBE) y no toca los operativos',
    j #>> '{preferences,COACH_FOLLOW_UP,granted}' = 'false' and j #>> '{preferences,ARTICLES_OFFERS,granted}' = 'false'
    and j #>> '{preferences,OPERATIONAL,explicit}' = 'false'
    and (select count(*) from private.email_preference_events where user_id = a1u and source = 'UNSUBSCRIBE' and not granted) = 1, left(j::text, 300));
  perform pg_temp.f0_record('P.16', 'Entradas inválidas rechazadas; Super Admin sin audiencia; tablas privadas inaccesibles',
    pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''SET'', ''{"locale":"fr","text_version":"email-2026-12-v1","source":"SETTINGS","changes":[{"category":"OPERATIONAL","granted":false}]}'')::text') ->> 'error' ~ 'PAYLOAD_INVALID'
    and pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''SET'', ''{"locale":"es","source":"SETTINGS","changes":[{"category":"OPERATIONAL","granted":false}]}'')::text') ->> 'error' ~ 'PAYLOAD_INVALID'
    and pg_temp.f6p(a1u, 'select public.genesis_email_preferences(''SET'', ''{"locale":"es","text_version":"email-2026-12-v1","source":"SETTINGS","changes":[{"category":"OPERATIONAL","granted":"yes"}]}'')::text') ->> 'error' ~ 'CATEGORY_INVALID'
    and pg_temp.f6p(sa, 'select public.genesis_email_preferences(''READ'')::text') ->> 'error' ~ 'NOT_APPLICABLE'
    and pg_temp.f0_as(a1u, 'select count(*)::text from private.email_preferences') ~ '^ERR:42501'
    and not has_function_privilege('anon', 'public.genesis_email_preferences(text,jsonb)', 'execute'));

  -- ---------------------------------------------------------------------------------------------- métricas del piloto
  j := pg_temp.f6p(sa, format('select public.genesis_pilot_metrics(%L::date, %L::date)::text', current_date - 30, current_date));
  perform pg_temp.f0_record('P.17', 'Métricas sin datos del periodo: n = 0 y valores nulos (la interfaz muestra «Sin datos»), con uso y denominador',
    (j #>> '{nutritionPrep,elapsed,n}')::int = 0 and j #> '{nutritionPrep,elapsed,medianHours}' = 'null'::jsonb
    and (j #>> '{disciplineSave,n}')::int = 0 and (j #>> '{usage,databaseBytes}')::bigint > 0
    and (j #>> '{usage,activeAthletes}')::int >= 2, left(j::text, 300));
  perform pg_temp.f0_record('P.18', 'Métricas solo para Super Admin: atleta y coach Élite rechazados; rango inválido rechazado',
    pg_temp.f6p(a1u, 'select public.genesis_pilot_metrics(current_date, current_date)::text') ->> 'error' ~ 'ACCESS_DENIED'
    and pg_temp.f6p(ce, 'select public.genesis_pilot_metrics(current_date, current_date)::text') ->> 'error' ~ 'ACCESS_DENIED'
    and pg_temp.f6p(sa, 'select public.genesis_pilot_metrics(current_date, current_date - 1)::text') ->> 'error' ~ 'RANGE_INVALID');
  -- Las llamadas van antes de la afirmación: las subconsultas sin correlación pueden evaluarse primero.
  out := pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', 42000)::text')
    || pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', 18000)::text')
    || pg_temp.f0_as(ce, 'select public.genesis_pilot_metric(''TRIAGE_VIEW'', null, null, 7)::text')
    || pg_temp.f0_as(ce, 'select public.genesis_pilot_metric(''TRIAGE_VIEW'', null, null, 4)::text')
    || pg_temp.f0_as(ce, 'select public.genesis_pilot_metric(''PERMISSION_ERROR'', null, ''GENESIS_DISCIPLINE_ACCESS_DENIED'')::text');
  perform pg_temp.f0_record('P.19', 'Eventos mínimos: guardado de Disciplina (atleta), vista de «Hoy» (coach, una por día con el máximo) y error de permiso',
    out = 'OK:OK:OK:OK:OK:'
    and (select count(*) from private.pilot_metric_events where actor_id = ce and kind = 'TRIAGE_VIEW') = 1
    and (select count from private.pilot_metric_events where actor_id = ce and kind = 'TRIAGE_VIEW') = 7, out);
  perform pg_temp.f0_record('P.20', 'Eventos sin texto libre: rol/tipo cruzados, código con espacios y duraciones fuera de rango rechazados',
    pg_temp.f0_as(ce, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', 1000)::text') ~ 'INVALID'
    and pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''TRIAGE_VIEW'', null, null, 3)::text') ~ 'INVALID'
    and pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''PERMISSION_ERROR'', null, ''hola, mi diario dice'')::text') ~ 'INVALID'
    and pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', -1)::text') ~ 'INVALID'
    and not exists (select 1 from information_schema.columns where table_schema = 'private' and table_name = 'pilot_metric_events'
      and data_type = 'text' and column_name not in ('actor_role', 'kind', 'code')));

  -- Propuesta F2 sintética: la salida del motor queda en huellas y una edición del coach se cuenta.
  insert into public.athlete_nutrition_plans (athlete_id, program_id)
  values (a1, (select id from public.athlete_programs where athlete_id = a1 limit 1)) returning id into v_plan;
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, target_calories_kcal,
    target_protein_g, target_carbs_g, target_fat_g, authored_by)
  values (v_plan, 1, 'F6 motor', 'UTC', current_date - 1, 2000, 150, 220, 60, ce) returning id into v_version;
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title)
  select v_version, 0, 'EVERY_DAY', n, 'Comida ' || n from generate_series(1, 3) n;
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select id, 1, 'Alimento ' || meal_number, 100, 'G' from public.athlete_nutrition_meals where version_id = v_version;
  insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, state, created_at)
  values (a1, 'SURVEY:1', 1, 'PENDING', now() - interval '5 hours') returning id into v_proposal;
  update private.nutrition_proposals set state = 'READY', version_id = v_version where id = v_proposal;
  perform pg_temp.f0_record('P.21', 'Al quedar lista la propuesta se guardan solo huellas md5 (3 comidas, 3 ítems), sin textos',
    (select cardinality(meal_hashes) = 3 and cardinality(item_hashes) = 3 and array_to_string(item_hashes, '') !~ 'Alimento'
     from private.pilot_nutrition_baselines where version_id = v_version));
  select id into v_item from public.athlete_nutrition_meal_items i
  where i.meal_id = (select id from public.athlete_nutrition_meals where version_id = v_version and meal_number = 2);
  update public.athlete_nutrition_meal_items set quantity = 150 where id = v_item;
  update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = clock_timestamp() where id = v_version;
  update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = ce, reviewed_at = clock_timestamp(),
    review_note = 'F6' where id = v_version;
  insert into private.triage_decisions (actor_id, actor_role, athlete_id, card_key, category, fact_stamp, state, reason) values
    (ce, 'COACH', a1, 'chat:' || a1 || ':1', 'CHAT', '1', 'DISMISSED', 'HANDLED'),
    (ce, 'COACH', a1, 'inactivity:' || a1 || ':1', 'INACTIVITY', '1', 'DISMISSED', 'NOT_RELEVANT'),
    (ce, 'COACH', a1, 'proposal:' || a1 || ':1', 'PROPOSAL', '1', 'INFO_REQUESTED', 'INFO_REQUESTED');
  j := pg_temp.f6p(sa, format('select public.genesis_pilot_metrics(%L::date, %L::date)::text', current_date - 1, current_date));
  perform pg_temp.f0_record('P.22', 'Edición frente al motor: 1 de 3 comidas y 1 de 3 porciones editadas; tiempo transcurrido ~5 h',
    (j #>> '{nutritionEdits,versions}')::int = 1 and (j #>> '{nutritionEdits,mealsEdited}')::int = 1
    and (j #>> '{nutritionEdits,itemsEdited}')::int = 1 and (j #>> '{nutritionEdits,itemsTotal}')::int = 3
    and (j #>> '{nutritionPrep,elapsed,n}')::int = 1 and (j #>> '{nutritionPrep,elapsed,medianHours}')::numeric between 4.9 and 5.1,
    left(j::text, 500));
  perform pg_temp.f0_record('P.23', 'Tasa de acción de «Hoy»: revisadas, información pedida y descartadas frente a tarjetas-día (no precisión)',
    (j #>> '{triageActions,reviewed}')::int = 1 and (j #>> '{triageActions,infoRequested}')::int = 1
    and (j #>> '{triageActions,dismissed}')::int = 1 and (j #>> '{triageActions,cardDays}')::int = 7
    and j #>> '{triageActions,note}' like '%no de precisión%');
  perform pg_temp.f0_record('P.24', 'Disciplina apertura → guardado (mediana 30 s de 18 y 42 s) y errores de permiso por código, sin identificadores',
    (j #>> '{disciplineSave,n}')::int = 2 and (j #>> '{disciplineSave,medianSeconds}')::numeric = 30
    and (j #>> '{permissionErrors,GENESIS_DISCIPLINE_ACCESS_DENIED}')::int = 1
    and position(ce::text in j::text) = 0 and position(a1u::text in j::text) = 0);
end
$f6_perm$;

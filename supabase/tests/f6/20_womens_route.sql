-- GENESIS F6 · Suite 20 · Women's Performance «Mi ruta», permiso, solicitud deduplicada, guarda clínica y revocación (F6.2).
-- Arnés de F0 en UNA transacción que se revierte siempre. Los perfiles se crean con las funciones del arnés.

create function pg_temp.f6w(p_uid uuid, p_sql text) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as(p_uid, p_sql);
  if v_out like 'OK:%' then return nullif(substr(v_out, 4), '')::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;
create function pg_temp.f6read(p_uid uuid, p_athlete uuid default null) returns jsonb language sql as $$
  select pg_temp.f6w(p_uid, format('select public.genesis_womens_performance_read(%L::uuid)::text', p_athlete));
$$;
create function pg_temp.f6triage(p_uid uuid) returns jsonb language sql as $$
  select pg_temp.f6w(p_uid, 'select public.genesis_coach_triage(''READ'', ''{"state":"OPEN"}''::jsonb)::text');
$$;
create function pg_temp.f6card(p_read jsonb, p_athlete uuid) returns jsonb language sql immutable as $$
  select c from jsonb_array_elements(coalesce(p_read -> 'cards', '[]'::jsonb)) c
  where c ->> 'category' = 'WOMENS' and c #>> '{athlete,id}' = p_athlete::text limit 1;
$$;

do $f6_womens$
declare
  ce uuid; ce2 uuid; cevo uuid; sa uuid;
  w uuid; wu uuid; m uuid; mu uuid; wi uuid; wiu uuid;
  j jsonb; j2 jsonb; r jsonb; card jsonb; cid uuid := gen_random_uuid(); req uuid; req2 uuid;
  plan_before text; chat_before bigint; notif_before bigint;
begin
  ce := pg_temp.f0_coach('ELITE', 'f6w-elite');
  ce2 := pg_temp.f0_coach('ELITE', 'f6w-elite2');
  cevo := pg_temp.f0_coach('EVOLUCION', 'f6w-evo');
  sa := pg_temp.f0_super_admin('f6w-admin');
  w := pg_temp.f0_athlete(ce, 'ELITE', 'f6w-w', 'FEMALE');
  wu := pg_temp.f0_athlete_uid(w);
  m := pg_temp.f0_athlete(ce, 'ELITE', 'f6w-m', 'MALE');
  mu := pg_temp.f0_athlete_uid(m);
  wi := pg_temp.f0_athlete(ce, 'IGNICION', 'f6w-wi', 'FEMALE');
  wiu := pg_temp.f0_athlete_uid(wi);
  insert into private.womens_performance_checkins (athlete_id, day, period_start, energy, recovery, symptoms) values
    (w, current_date - 3, true, 2, 2, '{CRAMPS}'), (w, current_date - 2, false, 3, 2, '{}'), (w, current_date - 1, false, 2, 3, '{FATIGUE}');
  select md5(coalesce(training_plan::text, '') || '|' || coalesce(nutrition_plan::text, '') || '|' || coalesce(goal, '')) into plan_before
  from public.athletes_profile where id = w;

  -- ---------------------------------------------------------------------------------------------- «Mi ruta»
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_route(null)::text');
  perform pg_temp.f0_record('W.01', 'Mi ruta sin programa ni zona: objetivo con el contrato F1 (ambiguo = null); bloque, semana y actividad de hoy sin informar',
    (j ->> 'available')::boolean and j ->> 'goal' is not distinct from private.genesis_goal_code('Recomposición') and j -> 'block' = 'null'::jsonb and j -> 'week' = 'null'::jsonb
    and j -> 'today' = 'null'::jsonb and j #>> '{guard,professionalReview}' = 'false', left(j::text, 300));
  perform pg_temp.f0_seat(w);
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_route(''UTC'')::text');
  perform pg_temp.f0_record('W.02', 'Con programa vigente y zona del dispositivo: bloque y semana 1 de 4; tipo de día sin calendario = null; 0 sesiones',
    j #>> '{block,serviceFocus}' = 'BOTH' and (j ->> 'week')::int = 1 and (j ->> 'weeks')::int = 4
    and j #> '{today,dayType}' = 'null'::jsonb and (j #>> '{today,trainingSessions}')::int = 0
    and j #> '{today,recovery}' = 'null'::jsonb and j ->> 'timeZone' = 'UTC', left(j::text, 400));
  perform pg_temp.f0_record('W.03', 'Mi ruta no lee ni infiere el ciclo: sin claves de ciclo, fase, ovulación, fertilidad u hormonas',
    position('cycle' in lower(j::text)) = 0 and position('phase' in lower(j::text)) = 0 and position('ovul' in lower(j::text)) = 0
    and position('fertil' in lower(j::text)) = 0 and position('hormon' in lower(j::text)) = 0 and position('period' in lower(j::text)) = 0);
  perform pg_temp.f0_record('W.04', 'Mi ruta solo para la atleta elegible: atleta masculino, plan no Élite y coach reciben available=false',
    (pg_temp.f6w(mu, 'select public.genesis_womens_performance_route(null)::text') ->> 'available')::boolean = false
    and (pg_temp.f6w(wiu, 'select public.genesis_womens_performance_route(null)::text') ->> 'available')::boolean = false
    and (pg_temp.f6w(ce, 'select public.genesis_womens_performance_route(null)::text') ->> 'available')::boolean = false
    and not has_function_privilege('anon', 'public.genesis_womens_performance_route(text)', 'execute'));

  -- ---------------------------------------------------------------------------------------------- permiso y solicitud
  select count(*) into chat_before from public.chat_messages;
  select count(*) into notif_before from public.system_notifications;
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, false)::text');
  r := pg_temp.f6read(ce, w);
  perform pg_temp.f0_record('W.05', 'Permiso sin solicitud: la atleta lo ve; el coach no ve nada hasta que haya una solicitud',
    (j ->> 'granted')::boolean and pg_temp.f6read(wu) #>> '{permission,shareSummary}' = 'false'
    and (r ->> 'available')::boolean = false, left(r::text, 200));
  j := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''TRAINING'', true, %L::uuid)::text', cid));
  req := (j ->> 'requestId')::uuid;
  perform pg_temp.f0_record('W.06', 'Solicitud con resumen pedido pero permiso sin resumen: se envía sin resumen',
    req is not null and not (j ->> 'deduplicated')::boolean and not (j ->> 'shareSummary')::boolean, left(j::text, 200));
  j2 := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''TRAINING'', true, %L::uuid)::text', cid));
  perform pg_temp.f0_record('W.07', 'Reintento con el mismo identificador: misma solicitud (deduplicada), misma hora; una sola tarjeta en «Hoy»',
    (j2 ->> 'deduplicated')::boolean and (j2 ->> 'requestId')::uuid = req
    and (select count(*) from jsonb_array_elements(pg_temp.f6triage(ce) -> 'cards') c where c ->> 'category' = 'WOMENS'
      and c #>> '{athlete,id}' = w::text) = 1, left(j2::text, 200));
  r := pg_temp.f6read(ce, w);
  perform pg_temp.f0_record('W.08', 'Coach Élite asignado: tema y solicitud, sin resumen ni datos del diario',
    (r ->> 'available')::boolean and r #>> '{share,focus}' = 'TRAINING' and r #> '{share,summary}' = 'null'::jsonb
    and position((current_date - 3)::text in r::text) = 0 and position('CRAMPS' in r::text) = 0, left(r::text, 300));
  perform pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, true)::text');
  j := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''RECOVERY'', true, %L::uuid)::text', gen_random_uuid()));
  req2 := (j ->> 'requestId')::uuid;
  r := pg_temp.f6read(ce, w);
  perform pg_temp.f0_record('W.09', 'Con permiso de resumen: el coach ve medias agregadas (sin fechas ni entradas del diario); nueva solicitud = nueva tarjeta',
    req2 <> req and r #>> '{share,focus}' = 'RECOVERY' and (r #>> '{share,summary,observedDays}')::int = 3
    and r #> '{share,summary}' ?& array['observedDays', 'averageEnergy', 'averageRecovery', 'symptomDays']
    and r #>> '{share,summary}' !~ '\d{4}-\d{2}-\d{2}' and position('FATIGUE' in r::text) = 0, left(r::text, 300));
  card := pg_temp.f6card(pg_temp.f6triage(ce), w);
  perform pg_temp.f0_record('W.10', 'Tarjeta de «Hoy» del coach: solo foco y fecha de la solicitud vigente',
    card ->> 'key' = 'womens:' || req2 and card -> 'evidence' = jsonb_build_object('focus', 'RECOVERY', 'shared_at', card #> '{evidence,shared_at}'),
    coalesce(card::text, '-'));
  perform pg_temp.f0_record('W.11', 'Coach ajeno, coach no Élite y Super Admin no leen la solicitud ni el diario',
    (pg_temp.f6read(ce2, w) ->> 'available')::boolean = false and (pg_temp.f6read(cevo, w) ->> 'available')::boolean = false
    and (pg_temp.f6read(sa, w) ->> 'available')::boolean = false
    and pg_temp.f0_as(sa, 'select count(*)::text from private.womens_performance_checkins') ~ '^ERR:42501'
    and pg_temp.f0_as(ce, 'select count(*)::text from private.womens_performance_clinical') ~ '^ERR:42501');

  -- ---------------------------------------------------------------------------------------------- respuesta y retirada
  perform pg_temp.f0_record('W.12', 'El coach responde a la solicitud vigente; la atleta ve la respuesta',
    pg_temp.f0_as(ce, format('select public.genesis_womens_performance_reply(%L::uuid, %L::uuid, ''Revisamos el descanso esta semana'')::text', w, req2)) like 'OK:%'
    and pg_temp.f6read(wu) #>> '{share,response}' = 'Revisamos el descanso esta semana');
  j := pg_temp.f6w(wu, format('select public.genesis_womens_performance_withdraw(%L::uuid)::text', req2));
  perform pg_temp.f0_record('W.13', 'Retirar la solicitud: el coach deja de verla y de poder responder; el permiso sigue',
    (j ->> 'withdrawn')::boolean and (pg_temp.f6read(ce, w) ->> 'available')::boolean = false
    and pg_temp.f0_as(ce, format('select public.genesis_womens_performance_reply(%L::uuid, %L::uuid, ''x'')::text', w, req2)) ~ 'SHARE_NOT_ACTIVE'
    and pg_temp.f6read(wu) -> 'permission' is not null and pg_temp.f6card(pg_temp.f6triage(ce), w) is null);
  j := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''NUTRITION'', false, %L::uuid)::text', gen_random_uuid()));
  req := (j ->> 'requestId')::uuid;
  perform pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(false, false)::text');
  perform pg_temp.f0_record('W.14', 'Revocar el permiso: solicitud, tarjeta, lectura y respuesta del coach cortadas en la siguiente consulta',
    (pg_temp.f6read(ce, w) ->> 'available')::boolean = false and pg_temp.f6card(pg_temp.f6triage(ce), w) is null
    and pg_temp.f0_as(ce, format('select public.genesis_womens_performance_reply(%L::uuid, %L::uuid, ''x'')::text', w, req)) ~ 'ACCESS_DENIED'
    and (select revoked_at is not null from private.womens_performance_shares where athlete_id = w)
    and (select revoked_reason = 'ATHLETE' from private.womens_performance_permissions where athlete_id = w));

  perform pg_temp.f0_record('W.23', 'Sin copias persistentes: ningún mensaje de chat ni notificación creados por permiso, solicitudes, respuesta, retirada y revocación',
    (select count(*) from public.chat_messages) = chat_before and (select count(*) from public.system_notifications) = notif_before);
  -- ---------------------------------------------------------------------------------------------- reasignación y plan del coach
  perform pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, true)::text');
  j := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''TRAINING'', true, %L::uuid)::text', gen_random_uuid()));
  req := (j ->> 'requestId')::uuid;
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce2) where id = w;
  perform pg_temp.f0_record('W.15', 'Reasignación: el coach anterior pierde tarjeta, lectura y respuesta; el nuevo no hereda nada; permiso revocado',
    (pg_temp.f6read(ce, w) ->> 'available')::boolean = false and pg_temp.f6card(pg_temp.f6triage(ce), w) is null
    and pg_temp.f0_as(ce, format('select public.genesis_womens_performance_reply(%L::uuid, %L::uuid, ''x'')::text', w, req)) ~ 'ACCESS_DENIED'
    and (pg_temp.f6read(ce2, w) ->> 'available')::boolean = false and pg_temp.f6card(pg_temp.f6triage(ce2), w) is null
    and (select revoked_reason = 'PROFILE_CHANGE' from private.womens_performance_permissions where athlete_id = w));
  perform pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, false)::text');
  perform pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''TRAINING'', false, %L::uuid)::text', gen_random_uuid()));
  update public.coaches_profile set b2b_plan = 'EVOLUCION' where id = pg_temp.f0_coach_pid(ce2);
  perform pg_temp.f0_record('W.16', 'El coach deja de ser Élite: pierde el acceso en la siguiente consulta; la atleta no puede pedir ni conceder',
    (pg_temp.f6read(ce2, w) ->> 'available')::boolean = false
    and pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''TRAINING'', false, %L::uuid)::text', gen_random_uuid())) ->> 'error' ~ 'ACCESS_DENIED'
    and pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, false)::text') ->> 'error' ~ 'ACCESS_DENIED');
  update public.coaches_profile set b2b_plan = 'ELITE' where id = pg_temp.f0_coach_pid(ce2);
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce) where id = w;

  -- ---------------------------------------------------------------------------------------------- guarda clínica
  perform pg_temp.f0_record('W.17', 'Sin declaración, con valores desconocidos o sin registros recientes: sin aviso (null nunca activa nada)',
    pg_temp.f6w(wu, 'select public.genesis_womens_performance_route(null)::text') #>> '{guard,professionalReview}' = 'false'
    and pg_temp.f6w(wu, 'select public.genesis_womens_performance_clinical(null, null, null, null)::text') ->> 'professionalReview' = 'false');
  perform pg_temp.f0_record('W.18', 'Ausencia menstrual inesperada sin objetivo FAT_LOSS: sin aviso; con FAT_LOSS: aviso y bloqueo de intensificar',
    pg_temp.f6w(wu, 'select public.genesis_womens_performance_clinical(null, null, null, true)::text') ->> 'professionalReview' = 'false');
  update public.athletes_profile set goal = 'Pérdida de Grasa' where id = w;
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_route(null)::text');
  perform pg_temp.f0_record('W.19', 'FAT_LOSS + ausencia inesperada comunicada: professionalReview e intensifyBlocked',
    j ->> 'goal' = 'FAT_LOSS' and j #>> '{guard,professionalReview}' = 'true' and j #>> '{guard,intensifyBlocked}' = 'true', left(j::text, 200));
  update public.athletes_profile set goal = 'Recomposición' where id = w;
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_clinical(true, null, false, null)::text');
  perform pg_temp.f6w(wu, 'select public.genesis_womens_performance_permission(true, false)::text');
  j2 := pg_temp.f6w(wu, format('select public.genesis_womens_performance_share(''NUTRITION'', false, %L::uuid)::text', gen_random_uuid()));
  r := pg_temp.f6read(ce, w);
  perform pg_temp.f0_record('W.20', 'Embarazo declarado: aviso con cualquier objetivo; la solicitud lleva solo la marca, sin detalle clínico para el coach',
    j ->> 'professionalReview' = 'true' and (j2 ->> 'professionalReview')::boolean
    and r #>> '{share,professionalReview}' = 'true' and position('pregnan' in lower(r::text)) = 0
    and position('postpartum' in lower(r::text)) = 0 and r -> 'clinical' is null, left(r::text, 300));
  perform pg_temp.f0_record('W.21', 'La declaración clínica solo la escribe la propia atleta (coach y Super Admin rechazados)',
    pg_temp.f0_as(ce, 'select public.genesis_womens_performance_clinical(true, null, null, null)::text') ~ 'ACCESS_DENIED'
    and pg_temp.f0_as(sa, 'select public.genesis_womens_performance_clinical(true, null, null, null)::text') ~ 'ACCESS_DENIED');
  perform pg_temp.f0_record('W.22', 'Nada cambia automáticamente: plan de entrenamiento, nutrición y objetivo idénticos tras permiso, solicitudes y declaración',
    (select md5(coalesce(training_plan::text, '') || '|' || coalesce(nutrition_plan::text, '') || '|' || coalesce(goal, ''))
     from public.athletes_profile where id = w) = plan_before);

  -- ---------------------------------------------------------------------------------------------- compatibilidad
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_share(p_focus => null)::text');
  perform pg_temp.f0_record('W.24', 'Interfaz anterior: compartir sin tema retira permiso y solicitudes',
    (j ->> 'revoked')::boolean and (pg_temp.f6read(ce, w) ->> 'available')::boolean = false
    and (select revoked_at is not null from private.womens_performance_permissions where athlete_id = w));
  j := pg_temp.f6w(wu, 'select public.genesis_womens_performance_share(p_focus => ''RECOVERY'', p_share_summary => true)::text');
  perform pg_temp.f0_record('W.25', 'Interfaz anterior: compartir con tema crea el permiso (origen REQUEST) con el alcance pedido',
    j ->> 'requestId' is not null and (j ->> 'shareSummary')::boolean
    and (select source = 'REQUEST' and share_summary and revoked_at is null from private.womens_performance_permissions where athlete_id = w)
    and (pg_temp.f6read(ce, w) #>> '{share,summary,observedDays}')::int = 3);
  perform pg_temp.f0_record('W.26', 'Permisos de ejecución: solo authenticated; la guarda y el coach Élite son privados',
    not has_function_privilege('anon', 'public.genesis_womens_performance_share(text,boolean,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_womens_performance_clinical(boolean,boolean,boolean,boolean)', 'execute')
    and not has_function_privilege('authenticated', 'private.womens_performance_guard(uuid)', 'execute')
    and to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is null);
end
$f6_womens$;

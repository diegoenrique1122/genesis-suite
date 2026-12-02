-- GENESIS F4 · Bandeja del coach y recordatorios del atleta por los RPC reales (sesiones authenticated del arnés de F0).
-- Permisos por plan y rol, privacidad (sin texto de mensajes ni datos íntimos), ciclo de vida de las decisiones (revisión
-- esperada, idempotencia, aplazamiento, descarte, reapertura, reasignación), paginación y contadores, parámetros
-- manipulados, tareas de F2 reutilizadas, capacidad de F0 intacta y lector canónico de coaches referidos.
-- La concurrencia entre dos sesiones reales se prueba aparte (scripts/lab/f4-concurrency.mjs).

create function pg_temp.f4t(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_coach_triage(%L, %L::jsonb)::text', p_action, p_payload));
$$;
create function pg_temp.f4r(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_athlete_reminders(%L, %L::jsonb)::text', p_action, p_payload));
$$;
create function pg_temp.f4j(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;
-- Lectura completa (todas las colas) en un estado.
create function pg_temp.f4read(p_uid uuid, p_state text default 'OPEN', p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select pg_temp.f4j(pg_temp.f4t(p_uid, 'READ', jsonb_build_object('state', p_state) || p_extra));
$$;
create function pg_temp.f4card(p_read jsonb, p_category text, p_athlete uuid) returns jsonb language sql immutable as $$
  select c from jsonb_array_elements(coalesce(p_read -> 'cards', '[]'::jsonb)) c
  where c ->> 'category' = p_category and c #>> '{athlete,id}' = p_athlete::text limit 1;
$$;
-- Mutación sobre una tarjeta leída (revisión y sello de la lectura). Devuelve el JSON del resultado o el error.
create function pg_temp.f4m(p_uid uuid, p_action text, p_card jsonb, p_extra jsonb default '{}'::jsonb, p_req uuid default null)
returns text language sql as $$
  select pg_temp.f4t(p_uid, p_action, jsonb_build_object('request_id', coalesce(p_req, gen_random_uuid()),
    'athlete_id', p_card #>> '{athlete,id}', 'card_key', p_card ->> 'key', 'fact_stamp', p_card ->> 'stamp',
    'expected_revision', (p_card ->> 'revision')::int) || p_extra);
$$;
create function pg_temp.f4_msg(p_from uuid, p_to uuid, p_text text, p_ago interval) returns uuid language plpgsql as $$
declare v_out text; v_id uuid;
begin
  v_out := pg_temp.f0_as(p_from, format('insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message)
    values (%L, ''x'', ''ATHLETE'', %L, %L, %L) returning id::text', p_from, case when p_to is null then 'GLOBAL_WALL' else 'PRIVATE' end, p_to, p_text));
  if v_out not like 'OK:%' then raise exception 'fixture chat: %', v_out; end if;
  v_id := substr(v_out, 4)::uuid;
  update public.chat_messages set created_at = now() - p_ago where id = v_id;
  return v_id;
end;
$$;
create function pg_temp.f4_prog(p_athlete uuid, p_status text, p_starts timestamptz, p_ends timestamptz, p_focus text default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  select ap.id, ap.coach_id, ap.b2c_plan, coalesce(p_focus, case when ap.b2c_plan = 'IGNICION' then 'TRAINING' else 'BOTH' end),
    greatest(1, extract(day from (p_ends - p_starts))::integer), 'DAY', p_starts, p_ends, p_status
  from public.athletes_profile ap where ap.id = p_athlete returning id into v;
  return v;
end;
$$;

do $f4$
declare
  ce uuid; cv uuid; ci uuid; cx uuid; sa uuid; cep uuid; cxp uuid; cvp uuid;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; u1 uuid; u2 uuid; u3 uuid; u4 uuid; u5 uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; m1 uuid; m2 uuid; m3 uuid; share uuid := gen_random_uuid(); prop uuid; gc uuid;
  r jsonb; c jsonb; c2 jsonb; out text; j jsonb; req uuid; n integer; msgs integer; notifs integer; cap text; tz text := 'America/Bogota';
  keys text[]; page2 jsonb; i integer; extra uuid;
begin
  -- Solo en Docker (sin el servicio Realtime): la difusión del chat no existe; se desactiva dentro de esta transacción revertida.
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'realtime' and p.proname = 'broadcast_changes') then
    alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
  end if;
  ce := pg_temp.f0_coach('ELITE', 'f4-ce'); cep := pg_temp.f0_coach_pid(ce);
  cv := pg_temp.f0_coach('EVOLUCION', 'f4-cv'); cvp := pg_temp.f0_coach_pid(cv);
  ci := pg_temp.f0_coach('IGNICION', 'f4-ci');
  cx := pg_temp.f0_coach('ELITE', 'f4-cx'); cxp := pg_temp.f0_coach_pid(cx);
  sa := pg_temp.f0_super_admin('f4-sa');

  -- A1: Élite, en arranque (día 6), sin registros, con calendario; comparte Women's con su coach.
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a1', 'FEMALE'); u1 := pg_temp.f0_athlete_uid(a1);
  p1 := pg_temp.f4_prog(a1, 'ACTIVE', now() - interval '5 days', now() + interval '79 days');
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (a1, ((now() - interval '5 days') at time zone tz)::date, tz, '{1,2,3,4,5,6,7}', '{}', ce, 'COACH');
  insert into private.womens_performance_shares (athlete_id, coach_id, request_id, focus, shared_at, share_summary)
  values (a1, cep, share, 'RECOVERY', now() - interval '1 hour', true);
  -- A2: Élite, activo (sesión de ayer), conversación pendiente: respuesta del coach y dos mensajes posteriores del atleta.
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a2'); u2 := pg_temp.f0_athlete_uid(a2);
  p2 := pg_temp.f4_prog(a2, 'ACTIVE', now() - interval '40 days', now() + interval '44 days');
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
  values (p2, a2, cep, 1, ((now() - interval '1 day') at time zone tz)::date, tz, '{}', '{}', now() - interval '1 day');
  perform pg_temp.f4_msg(ce, u2, 'Hola, ¿qué tal la semana?', interval '3 hours');
  m1 := pg_temp.f4_msg(u2, ce, 'MENSAJE-PRIVADO-F4 con datos personales', interval '2 hours');
  m2 := pg_temp.f4_msg(u2, ce, 'Otro mensaje privado', interval '1 hour');
  perform pg_temp.f4_msg(u2, null, 'Mensaje en el muro de la comunidad', interval '30 minutes');
  -- A3: Evolución con propuesta F2 lista pero sin menú y cambio de objetivo pendiente del coach.
  a3 := pg_temp.f0_athlete(cv, 'EVOLUCION', 'f4-a3'); u3 := pg_temp.f0_athlete_uid(a3);
  p3 := pg_temp.f4_prog(a3, 'ACTIVE', now() - interval '30 days', now() + interval '54 days');
  insert into private.nutrition_proposals (athlete_id, source_key, survey_revision, program_id, coach_id, state)
  values (a3, 'SURVEY:1', 1, p3, cvp, 'READY') returning id into prop;
  insert into private.athlete_goal_changes (athlete_id, coach_id, status, before_profile, request_note, submitted_at)
  values (a3, cvp, 'PENDING_COACH', '{}', 'F4', now() - interval '2 days') returning id into gc;
  -- A4: Ignición (solo entrenamiento) con rutina pendiente de auditoría.
  a4 := pg_temp.f0_athlete(ci, 'IGNICION', 'f4-a4'); u4 := pg_temp.f0_athlete_uid(a4);
  p4 := pg_temp.f4_prog(a4, 'ACTIVE', now() - interval '10 days', now() + interval '18 days');
  update public.athletes_profile set routine_status = 'PENDING_AUDIT' where id = a4;
  update public.athletes_profile set goal = 'FAT_LOSS' where id in (a1, a2);

  msgs := (select count(*) from public.chat_messages);
  notifs := (select count(*) from public.system_notifications);
  cap := pg_temp.f0_as(ce, 'select public.genesis_coach_athlete_capacity()::text');

  -- ---------------------------------------------------------------------------------------------- permisos
  r := pg_temp.f4read(ce);
  perform pg_temp.f0_record('T.01', 'Coach Élite: lectura calculada en apertura (sin cron) con contadores por cola y estado y ≤ 25 tarjetas',
    r ->> 'computed' = 'ON_READ' and (r ->> 'page_size')::int = 25 and jsonb_array_length(r -> 'cards') <= 25
    and r -> 'counts' ?& array['CONTACT', 'REVIEWS', 'CONTINUITY', 'RECORDS'] and r #>> '{counts,CONTACT,OPEN}' is not null, left(r::text, 300));
  c := pg_temp.f4card(r, 'CHAT', a2);
  perform pg_temp.f0_record('T.02', 'Conversación pendiente (2 mensajes del atleta tras la respuesta del coach): enlace al chat, sin texto de mensajes',
    c ->> 'queue' = 'CONTACT' and (c #>> '{evidence,messages}')::int = 2 and c ->> 'key' = 'chat:' || a2 || ':' || m1
    and c #>> '{link,path}' = '/chat' and c #>> '{link,athlete_user_id}' = u2::text
    and position('MENSAJE-PRIVADO-F4' in r::text) = 0 and position('privado' in r::text) = 0, coalesce(c::text, '-'));
  perform pg_temp.f0_record('T.03', 'Mensajes de comunidad no son peticiones personales (sin tarjeta para el muro)',
    (select count(*) from jsonb_array_elements(r -> 'cards') x where x ->> 'category' = 'CHAT') = 1);
  c := pg_temp.f4card(r, 'WOMENS', a1);
  perform pg_temp.f0_record('T.04', 'Women''s compartido (coach Élite asignado, consentimiento activo): resumen mínimo (foco y fecha), nada del diario',
    c ->> 'queue' = 'CONTACT' and c -> 'evidence' = jsonb_build_object('focus', 'RECOVERY', 'shared_at', c #> '{evidence,shared_at}')
    and c #>> '{link,tab}' = 'overview', coalesce(c::text, '-'));
  c := pg_temp.f4card(r, 'INACTIVITY', a1);
  perform pg_temp.f0_record('T.05', 'Episodio sin registro en arranque (día 6): cola de contacto, motivo y fecha concretos, enlace a Seguimiento',
    c ->> 'kind' = 'STARTUP' and c ->> 'queue' = 'CONTACT' and (c #>> '{evidence,hours}')::int >= 72
    and c #>> '{evidence,anchor_kind}' = 'PROGRAM_START' and c #>> '{link,tab}' = 'discipline' and c -> 'actions' ? 'REQUEST_INFO', coalesce(c::text, '-'));
  perform pg_temp.f0_record('T.06', 'Sin UUID como texto principal: la tarjeta lleva nombre del atleta; Élite activo (A2) sin inactividad',
    pg_temp.f4card(r, 'INACTIVITY', a1) #>> '{athlete,name}' = 'F0 f4-a1' and pg_temp.f4card(r, 'INACTIVITY', a2) is null);
  r := pg_temp.f4read(cv);
  perform pg_temp.f0_record('T.07', 'Coach Evolución: propuesta F2 «borrador sin menú» (nunca «lista para aprobar») y cambio de objetivo; sin Women''s ni Disciplina',
    pg_temp.f4card(r, 'PROPOSAL', a3) @> '{"kind":"DRAFT_WITHOUT_MENU","queue":"REVIEWS","evidence":{"has_menu":false}}'
    and pg_temp.f4card(r, 'GOAL_CHANGE', a3) ->> 'queue' = 'REVIEWS'
    and not exists (select 1 from jsonb_array_elements(r -> 'cards') x where x ->> 'category' in ('WOMENS', 'INACTIVITY', 'COVERAGE'))
    and (r #>> '{not_evaluable,reasons,NO_AUTHORIZED_CADENCE}')::int = 1, left(r::text, 400));
  r := pg_temp.f4read(ci);
  perform pg_temp.f0_record('T.08', 'Coach Ignición: rutina por auditar (básica); sin propuestas ni fin de versión nutricional; seguimiento no evaluable',
    pg_temp.f4card(r, 'ROUTINE', a4) @> '{"queue":"REVIEWS","link":{"tab":"training"}}'
    and not exists (select 1 from jsonb_array_elements(r -> 'cards') x where x ->> 'category' in ('PROPOSAL', 'NUTRITION_END', 'WOMENS', 'INACTIVITY'))
    and (r #>> '{not_evaluable,total}')::int = 1, left(r::text, 400));
  r := pg_temp.f4read(cx);
  perform pg_temp.f0_record('T.09', 'Coach ajeno: nada de los atletas de otro coach (0 tarjetas, 0 no evaluables)',
    jsonb_array_length(r -> 'cards') = 0 and (r #>> '{totals,OPEN}')::int = 0 and (r #>> '{not_evaluable,total}')::int = 0);
  perform pg_temp.f0_expect('T.10', 'Super Admin: sin bandeja (conserva su contrato; sin acceso privado nuevo)', pg_temp.f4t(sa, 'READ'), 'GENESIS_TRIAGE_ACCESS_DENIED');
  perform pg_temp.f0_expect('T.11', 'Atleta: sin bandeja del coach', pg_temp.f4t(u1, 'READ'), 'GENESIS_TRIAGE_ACCESS_DENIED');
  perform pg_temp.f0_expect('T.12', 'Sin identidad: rechazado', pg_temp.f4t(null, 'READ'), 'GENESIS_TRIAGE_AUTH_REQUIRED');
  perform pg_temp.f0_record('T.13', 'Permisos mínimos: anon sin EXECUTE; authenticated sin acceso a funciones privadas ni tablas de F4',
    not has_function_privilege('anon', 'public.genesis_coach_triage(text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_athlete_reminders(text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_referred_coaches()', 'execute')
    and has_function_privilege('authenticated', 'public.genesis_coach_triage(text,jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_triage_cards(uuid,uuid,text,timestamptz,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_triage_inactivity(uuid,text,timestamptz)', 'execute')
    and not has_table_privilege('authenticated', 'private.triage_decisions', 'select')
    and not has_table_privilege('service_role', 'private.triage_events', 'select')
    and (select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.genesis_coach_triage(text,jsonb)'::regprocedure));
  perform pg_temp.f0_record('T.14', 'Parámetros manipulados: coach_id del navegador ignorado; filtros, límite y cursor inválidos rechazados',
    jsonb_array_length(pg_temp.f4read(cx, 'OPEN', jsonb_build_object('coach_id', cep, 'p_coach', cep)) -> 'cards') = 0
    and pg_temp.f4t(ce, 'READ', '{"limit":26}') ~ 'GENESIS_TRIAGE_FILTER_INVALID'
    and pg_temp.f4t(ce, 'READ', '{"queue":"ALL"}') ~ 'GENESIS_TRIAGE_FILTER_INVALID'
    and pg_temp.f4t(ce, 'READ', '{"state":"DELETED"}') ~ 'GENESIS_TRIAGE_FILTER_INVALID'
    and pg_temp.f4t(ce, 'READ', '{"cursor":{"priority":"x","key":"k"}}') ~ 'GENESIS_TRIAGE_CURSOR_INVALID'
    and pg_temp.f4t(ce, 'READ', '{"now":"2030-01-01T00:00:00Z"}') like 'OK:%'
    and pg_temp.f4t(ce, 'APPROVE', '{"request_id":"00000000-0000-4000-8000-000000000001"}') ~ 'GENESIS_TRIAGE_ACTION_INVALID');
  r := pg_temp.f4read(ce, 'OPEN', '{"search":"f4-a2"}');
  perform pg_temp.f0_record('T.15', 'Búsqueda filtrada en servidor (tarjetas, contadores y totales) y comodines escapados',
    (select bool_and(x #>> '{athlete,name}' = 'F0 f4-a2') from jsonb_array_elements(r -> 'cards') x)
    and (r #>> '{totals,OPEN}')::int = jsonb_array_length(r -> 'cards')
    and jsonb_array_length(pg_temp.f4read(ce, 'OPEN', '{"search":"%"}') -> 'cards') = 0, left(r::text, 300));
  r := pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a2));
  perform pg_temp.f0_record('T.16', 'Revalidación por atleta: solo tarjetas de ese atleta; un atleta de otro coach devuelve una lectura vacía; id inválido rechazado',
    jsonb_array_length(r -> 'cards') > 0
    and (select bool_and(x #>> '{athlete,id}' = a2::text) from jsonb_array_elements(r -> 'cards') x)
    and (r #>> '{totals,OPEN}')::int = jsonb_array_length(r -> 'cards')
    and r #>> '{filters,athlete_id}' = a2::text
    and jsonb_array_length(pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a3)) -> 'cards') = 0
    and (pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a3)) #>> '{not_evaluable,total}')::int = 0
    and pg_temp.f4t(ce, 'READ', '{"athlete_id":"x"}') ~ 'GENESIS_TRIAGE_FILTER_INVALID', left(r::text, 300));
  -- Sin acceso: con la cuenta del atleta suspendida no hay tarjetas ni resumen para el coach y el atleta no lee
  -- recordatorios; al reactivarla vuelven los mismos hechos (no se escribió nada mientras tanto).
  n := (select count(*) from private.triage_decisions) + (select count(*) from private.triage_events);
  update public.users_master set account_status = 'SUSPENDED' where id = u1;
  r := pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a1));
  out := pg_temp.f4r(u1, 'READ');
  update public.users_master set account_status = 'ACTIVE' where id = u1;
  perform pg_temp.f0_record('T.17', 'Sin acceso (cuenta del atleta suspendida): 0 tarjetas y 0 no evaluables para el coach, recordatorios rechazados; al reactivar vuelven sin escrituras',
    jsonb_array_length(r -> 'cards') = 0 and (r #>> '{totals,OPEN}')::int = 0 and (r #>> '{not_evaluable,total}')::int = 0
    and out ~ 'GENESIS_REMINDERS_ACCESS_DENIED'
    and pg_temp.f4card(pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a1)), 'WOMENS', a1) is not null
    and pg_temp.f4card(pg_temp.f4read(ce, 'OPEN', jsonb_build_object('athlete_id', a1)), 'INACTIVITY', a1) is not null
    and (select count(*) from private.triage_decisions) + (select count(*) from private.triage_events) = n,
    format('%s / %s', left(r::text, 200), left(out, 120)));

  -- ---------------------------------------------------------------------------------------------- ciclo de vida
  r := pg_temp.f4read(ce);
  c := pg_temp.f4card(r, 'INACTIVITY', a1);
  req := gen_random_uuid();
  j := pg_temp.f4j(pg_temp.f4m(ce, 'SNOOZE', c, '{"days":3}', req));
  perform pg_temp.f0_record('L.01', 'Aplazar 3 días: estado SNOOZED, revisión 1, vence por tiempo del servidor (now + 72 h)',
    j @> '{"ok":true,"status":"APPLIED","state":"SNOOZED","revision":1}' and (j ->> 'snooze_until')::timestamptz = now() + interval '72 hours', j::text);
  perform pg_temp.f0_record('L.02', 'Misma petición repetida: mismo resultado (idempotente, replayed) y sin duplicar eventos',
    pg_temp.f4j(pg_temp.f4m(ce, 'SNOOZE', c, '{"days":3}', req)) @> '{"replayed":true,"status":"APPLIED","revision":1}'
    and (select count(*) from private.triage_events where request_id = req) = 1);
  perform pg_temp.f0_expect('L.03', 'Mismo request_id con otro contenido: rechazado', pg_temp.f4m(ce, 'DISMISS', c, '{}', req), 'GENESIS_TRIAGE_REQUEST_REUSED');
  j := pg_temp.f4j(pg_temp.f4m(ce, 'DISMISS', c));
  perform pg_temp.f0_record('L.04', 'Acción con revisión antigua (otra sesión ya decidió): CONFLICT sin cambios',
    j @> '{"ok":false,"status":"CONFLICT","current_revision":1,"current_state":"SNOOZED"}'
    and (select revision from private.triage_decisions where actor_id = ce and card_key = c ->> 'key') = 1, j::text);
  r := pg_temp.f4read(ce);
  perform pg_temp.f0_record('L.05', 'Aplazada: fuera de abiertas, en el filtro SNOOZED con su vencimiento; contadores coherentes',
    pg_temp.f4card(r, 'INACTIVITY', a1) is null and pg_temp.f4card(pg_temp.f4read(ce, 'SNOOZED'), 'INACTIVITY', a1) ->> 'snooze_until' is not null
    and (r #>> '{counts,CONTACT,SNOOZED}')::int = 1);
  update private.triage_decisions set snooze_until = now() - interval '1 second' where actor_id = ce and card_key = c ->> 'key';
  c2 := pg_temp.f4card(pg_temp.f4read(ce), 'INACTIVITY', a1);
  perform pg_temp.f0_record('L.06', 'Aplazamiento vencido: vuelve a abierta (misma revisión 1, sin escribir en la lectura)',
    c2 ->> 'state' = 'OPEN' and (c2 ->> 'revision')::int = 1 and c2 ->> 'key' = c ->> 'key'
    and (select updated_at from private.triage_decisions where actor_id = ce and card_key = c ->> 'key') = now());
  j := pg_temp.f4j(pg_temp.f4m(ce, 'DISMISS', c2));
  perform pg_temp.f0_record('L.07', 'Descartar: no borra la fuente (programa y calendario intactos) y no envía nada',
    j @> '{"status":"APPLIED","state":"DISMISSED","revision":2,"reason":"HANDLED"}'
    and (select count(*) from public.athlete_programs where athlete_id = a1) = 1
    and (select count(*) from private.discipline_training_schedules where athlete_id = a1) = 1, j::text);
  c2 := pg_temp.f4card(pg_temp.f4read(ce, 'DISMISSED'), 'INACTIVITY', a1);
  j := pg_temp.f4j(pg_temp.f4m(ce, 'REOPEN', c2));
  perform pg_temp.f0_record('L.08', 'Reabrir: estado OPEN con revisión 3',
    j @> '{"status":"APPLIED","state":"OPEN","revision":3}' and pg_temp.f4card(pg_temp.f4read(ce), 'INACTIVITY', a1) ->> 'revision' = '3', j::text);
  -- El acuse administrativo del chat no es una respuesta: un mensaje nuevo del atleta reabre la tarjeta.
  c := pg_temp.f4card(pg_temp.f4read(ce), 'CHAT', a2);
  j := pg_temp.f4j(pg_temp.f4m(ce, 'DISMISS', c));
  perform pg_temp.f0_record('L.09', 'Chat: descartar es un acuse administrativo (ACKNOWLEDGED), no una respuesta ni un mensaje',
    j @> '{"state":"DISMISSED","reason":"ACKNOWLEDGED"}' and (select count(*) from public.chat_messages) = msgs, j::text);
  m3 := pg_temp.f4_msg(u2, ce, 'Tercer mensaje', interval '10 minutes');
  c2 := pg_temp.f4card(pg_temp.f4read(ce), 'CHAT', a2);
  perform pg_temp.f0_record('L.10', 'Un mensaje nuevo del atleta reabre la conversación (mismo episodio, sello nuevo, 3 mensajes)',
    c2 ->> 'key' = c ->> 'key' and c2 ->> 'state' = 'OPEN' and (c2 #>> '{evidence,messages}')::int = 3 and c2 ->> 'stamp' = m3::text, coalesce(c2::text, '-'));
  j := pg_temp.f4j(pg_temp.f4m(ce, 'SNOOZE', c));
  perform pg_temp.f0_record('L.11', 'Acción con sello antiguo (llegó otro mensaje): STALE, sin decisión nueva',
    j @> '{"ok":false,"status":"STALE"}' and j ->> 'current_stamp' = m3::text, j::text);
  perform pg_temp.f4_msg(ce, u2, 'Respuesta del coach', interval '5 minutes');
  j := pg_temp.f4j(pg_temp.f4m(ce, 'SNOOZE', c2));
  perform pg_temp.f0_record('L.12', 'La respuesta del coach resuelve la conversación; una acción sobre ella devuelve SOURCE_RESOLVED',
    pg_temp.f4card(pg_temp.f4read(ce), 'CHAT', a2) is null and j @> '{"ok":false,"status":"SOURCE_RESOLVED"}', j::text);
  msgs := (select count(*) from public.chat_messages);
  notifs := (select count(*) from public.system_notifications);  -- incluye los avisos de chat de los mensajes del fixture

  -- Women's: revocar retira la tarjeta en la siguiente lectura y las acciones revalidan
  c := pg_temp.f4card(pg_temp.f4read(ce), 'WOMENS', a1);
  update private.womens_performance_shares set revoked_at = now() where athlete_id = a1;
  perform pg_temp.f0_record('L.13', 'Women''s revocado: sin tarjeta en la siguiente lectura y la acción pendiente devuelve SOURCE_RESOLVED',
    pg_temp.f4card(pg_temp.f4read(ce), 'WOMENS', a1) is null and pg_temp.f4j(pg_temp.f4m(ce, 'SNOOZE', c)) ->> 'status' = 'SOURCE_RESOLVED');
  update private.womens_performance_shares set revoked_at = null where athlete_id = a1;
  -- Reasignación: las decisiones privadas no viajan; el coach anterior pierde las tarjetas; Women's no pasa al nuevo coach.
  c := pg_temp.f4card(pg_temp.f4read(ce), 'INACTIVITY', a1);
  perform pg_temp.f4j(pg_temp.f4m(ce, 'DISMISS', c));
  update public.athletes_profile set coach_id = cxp where id = a1;
  r := pg_temp.f4read(cx);
  perform pg_temp.f0_record('L.14', 'Cambio de coach: el nuevo ve el episodio ABIERTO (revisión 0), no el descarte del anterior; Women''s no se transfiere',
    pg_temp.f4card(r, 'INACTIVITY', a1) @> '{"state":"OPEN","revision":0}' and pg_temp.f4card(r, 'WOMENS', a1) is null
    and pg_temp.f4card(pg_temp.f4read(ce, 'DISMISSED'), 'INACTIVITY', a1) is null
    and pg_temp.f4j(pg_temp.f4m(ce, 'REOPEN', c || '{"revision":4}')) ->> 'status' = 'SOURCE_RESOLVED', left(r::text, 300));
  update public.athletes_profile set coach_id = cep where id = a1;

  -- Fuente resuelta durante la acción y tareas de F2 reutilizadas (estado de la propuesta intacto)
  c := pg_temp.f4card(pg_temp.f4read(cv), 'PROPOSAL', a3);
  j := pg_temp.f4j(pg_temp.f4m(cv, 'DISMISS', c));
  perform pg_temp.f0_record('L.15', 'Descartar la tarjeta de una propuesta F2 no aprueba ni rechaza: la propuesta sigue READY (misma revisión)',
    j ->> 'status' = 'APPLIED' and (select state = 'READY' and revision = 1 from private.nutrition_proposals where id = prop), j::text);
  update private.nutrition_proposals set state = 'SUPERSEDED', revision = 2 where id = prop;
  perform pg_temp.f0_record('L.16', 'Propuesta sustituida (SUPERSEDED): sin tarjeta; acción pendiente → SOURCE_RESOLVED, sin decisión nueva',
    pg_temp.f4card(pg_temp.f4read(cv, 'DISMISSED'), 'PROPOSAL', a3) is null
    and pg_temp.f4j(pg_temp.f4m(cv, 'SNOOZE', c || '{"revision":1}')) ->> 'status' = 'SOURCE_RESOLVED');
  update private.nutrition_proposals set state = 'PENDING', revision = 3 where id = prop;
  c := pg_temp.f4card(pg_temp.f4read(cv), 'PROPOSAL', a3);
  perform pg_temp.f0_record('L.17', 'Un hecho nuevo (otra revisión de la propuesta) no hereda el descarte: abierta como «pendiente sin cálculo»',
    c @> '{"state":"OPEN","kind":"PENDING_CALCULATION","revision":1}', coalesce(c::text, '-'));
  perform pg_temp.f0_expect('L.18', 'Pedir información no está disponible para propuestas (sin aprobaciones ni rechazos desde la bandeja)',
    pg_temp.f4m(cv, 'REQUEST_INFO', c), '"status" *: *"NOT_ALLOWED"');
  perform pg_temp.f0_expect('L.19', 'Atleta de otro coach en el payload: SOURCE_RESOLVED (nunca toca decisiones ajenas)',
    pg_temp.f4m(ce, 'SNOOZE', c), '"status" *: *"SOURCE_RESOLVED"');

  -- ---------------------------------------------------------------------------------------------- lotes y paginación
  for i in 1..27 loop
    extra := pg_temp.f0_athlete(ce, 'ELITE', 'f4-p' || lpad(i::text, 2, '0'));
    perform pg_temp.f4_prog(extra, 'ACTIVE', now() - interval '20 days', now() + interval '8 days');  -- 28 d: en renovación
  end loop;
  r := pg_temp.f4read(ce, 'OPEN', '{"queue":"CONTINUITY"}');
  page2 := pg_temp.f4read(ce, 'OPEN', jsonb_build_object('queue', 'CONTINUITY', 'cursor', r -> 'next_cursor'));
  select array_agg(x ->> 'key') into keys from (select jsonb_array_elements(r -> 'cards') x union all select jsonb_array_elements(page2 -> 'cards')) t;
  perform pg_temp.f0_record('L.20', 'Paginación estable: 25 + resto, cursor con desempate por clave, sin duplicados; contador = total',
    jsonb_array_length(r -> 'cards') = 25 and r -> 'next_cursor' ? 'key' and jsonb_typeof(page2 -> 'next_cursor') = 'null'
    and cardinality(keys) = (r #>> '{counts,CONTINUITY,OPEN}')::int and cardinality(keys) = (select count(distinct k) from unnest(keys) k),
    format('%s+%s / %s', jsonb_array_length(r -> 'cards'), jsonb_array_length(page2 -> 'cards'), r #>> '{counts,CONTINUITY,OPEN}'));
  perform pg_temp.f0_record('L.21', 'Primera página por debajo de 32 KiB de JSON', octet_length(r::text) < 32768, octet_length(r::text)::text);
  j := pg_temp.f4j(pg_temp.f4t(ce, 'BATCH', jsonb_build_object('request_id', gen_random_uuid(), 'action', 'SNOOZE', 'days', 7,
    'items', (select jsonb_agg(jsonb_build_object('athlete_id', x #>> '{athlete,id}', 'card_key', x ->> 'key', 'fact_stamp', x ->> 'stamp',
      'expected_revision', (x ->> 'revision')::int)) from (select x from jsonb_array_elements(r -> 'cards') x limit 3) t)
      || jsonb_build_array(jsonb_build_object('athlete_id', a2, 'card_key', 'chat:' || a2 || ':' || m1, 'fact_stamp', 'x', 'expected_revision', 0)))));
  perform pg_temp.f0_record('L.22', 'Lote administrativo (aplazar 3 renovaciones): aplicado por tarjeta; el chat no entra en lotes; sin aprobaciones',
    jsonb_array_length(j -> 'items') = 4 and (select count(*) from jsonb_array_elements(j -> 'items') x where x ->> 'status' = 'APPLIED') = 3
    and j -> 'items' -> 3 ->> 'status' in ('SOURCE_RESOLVED', 'NOT_ALLOWED'), j::text);
  perform pg_temp.f0_expect('L.23', 'Lote de más de 25 elementos o con acción no administrativa: rechazado',
    pg_temp.f4t(ce, 'BATCH', jsonb_build_object('request_id', gen_random_uuid(), 'action', 'APPROVE', 'items', '[{}]'::jsonb)), 'GENESIS_TRIAGE_BATCH_INVALID');
  perform pg_temp.f0_record('L.24', 'Ni lecturas ni decisiones envían mensajes ni avisos (solo los 27 avisos de alta de programa del fixture); capacidad de F0 = conteo real',
    (select count(*) from public.chat_messages) = msgs and (select count(*) from public.system_notifications) = notifs + 27
    and pg_temp.f0_as(ce, 'select public.genesis_coach_athlete_capacity()::text') <> cap
    and (pg_temp.f4j(pg_temp.f0_as(ce, 'select public.genesis_coach_athlete_capacity()::text')) ->> 'active')::int = 29,
    format('%s/%s', (select count(*) from public.system_notifications) - notifs, pg_temp.f0_as(ce, 'select public.genesis_coach_athlete_capacity()::text')));

  -- ---------------------------------------------------------------------------------------------- recordatorios del atleta
  a5 := pg_temp.f0_athlete(ce, 'ELITE', 'f4-a5'); u5 := pg_temp.f0_athlete_uid(a5);
  p5 := pg_temp.f4_prog(a5, 'ACTIVE', now() - interval '35 days', now() + interval '5 days');  -- 40 d: renovación (80 %) e hito 28
  j := pg_temp.f4j(pg_temp.f4r(u5, 'READ'));
  perform pg_temp.f0_record('A.01', 'Atleta: sus recordatorios (renovación con días restantes e hito de 28 días), sin puntuaciones ni promesas',
    jsonb_array_length(j -> 'reminders') = 2 and j -> 'reminders' -> 0 @> '{"category":"RENEWAL","evidence":{"remaining_days":5}}'
    and j -> 'reminders' -> 1 @> '{"category":"MILESTONE","evidence":{"milestone":28}}'
    and position('score' in lower(j::text)) = 0, j::text);
  req := gen_random_uuid();
  out := pg_temp.f4r(u5, 'DISMISS', jsonb_build_object('request_id', req, 'key', j -> 'reminders' -> 1 ->> 'key'));
  perform pg_temp.f0_record('A.02', 'Descartar el hito: idempotente (repetir la petición y descartar otra vez no cambia nada)',
    pg_temp.f4j(out) ->> 'status' = 'APPLIED'
    and pg_temp.f4j(pg_temp.f4r(u5, 'DISMISS', jsonb_build_object('request_id', req, 'key', j -> 'reminders' -> 1 ->> 'key'))) ->> 'replayed' = 'true'
    and pg_temp.f4j(pg_temp.f4r(u5, 'DISMISS', jsonb_build_object('request_id', gen_random_uuid(), 'key', j -> 'reminders' -> 1 ->> 'key'))) ->> 'status' = 'ALREADY_DISMISSED'
    and jsonb_array_length(pg_temp.f4j(pg_temp.f4r(u5, 'READ')) -> 'reminders') = 1, out);
  perform pg_temp.f0_record('A.03', 'Independiente del coach: la tarjeta del hito del coach sigue abierta',
    pg_temp.f4card(pg_temp.f4read(ce, 'OPEN', '{"search":"f4-a5"}'), 'MILESTONE', a5) ->> 'state' = 'OPEN');
  perform pg_temp.f0_record('A.04', 'Atleta: no descarta recordatorios ajenos; coach no usa el RPC del atleta; sin identidad, rechazado',
    pg_temp.f4j(pg_temp.f4r(u5, 'DISMISS', jsonb_build_object('request_id', gen_random_uuid(), 'key', 'renewal:' || p1))) ->> 'status' = 'SOURCE_RESOLVED'
    and pg_temp.f4r(ce, 'READ') ~ 'GENESIS_REMINDERS_ACCESS_DENIED' and pg_temp.f4r(null, 'READ') ~ 'GENESIS_REMINDERS_AUTH_REQUIRED');
  j := pg_temp.f4j(pg_temp.f4r(u1, 'READ'));
  perform pg_temp.f0_record('A.05', 'Élite sin registros: recordatorio amable de retorno (descartable), sin culpas ni puntuación',
    exists (select 1 from jsonb_array_elements(j -> 'reminders') x where x ->> 'category' = 'RETURN'), j::text);

  -- ---------------------------------------------------------------------------------------------- capacidad heredada
  update public.coaches_profile set referred_by_coach_id = cep where id = cxp;
  j := pg_temp.f4j(pg_temp.f0_as(ce, 'select public.genesis_referred_coaches()::text'));
  perform pg_temp.f0_record('C.01', 'Coaches referidos: conteo canónico de F0 y tope del plan (no la columna heredada)',
    jsonb_array_length(j) = 1 and j -> 0 @> jsonb_build_object('id', cxp, 'plan', 'ELITE', 'limit', 149, 'active_athletes', 0), j::text);
  perform pg_temp.f0_record('C.02', 'Columnas heredadas marcadas LEGACY, sin nuevo contador editable ni disparador',
    col_description('public.coaches_profile'::regclass, (select attnum from pg_attribute where attrelid = 'public.coaches_profile'::regclass and attname = 'active_clients_count')) like 'LEGACY%'
    and col_description('public.coaches_profile'::regclass, (select attnum from pg_attribute where attrelid = 'public.coaches_profile'::regclass and attname = 'max_clients_limit')) like 'LEGACY%'
    and not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.coaches_profile'::regclass
      and p.prosrc ilike '%active_clients_count%' and p.proname <> 'guard_coach_profile_authority'));
  perform pg_temp.f0_expect('C.03', 'Lector canónico solo para coaches', pg_temp.f0_as(u1, 'select public.genesis_referred_coaches()::text'), 'GENESIS_CAPACITY_COACH_REQUIRED');
end
$f4$;

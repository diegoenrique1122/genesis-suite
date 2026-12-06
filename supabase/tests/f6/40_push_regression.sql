-- GENESIS F6 · Suite 40 · Regresión de push con las migraciones de F6 aplicadas. F6 no toca objetos de push ni inserta en
-- system_notifications (W.05–W.07 de la suite 20 lo comprueban en su flujo); aquí se ejercita la cadena real completa:
-- alta de suscripción → notificación → trabajo en cola → reclamación del emisor → liquidación con cerca de intento → baja.
-- Arnés de F0 en UNA transacción que se revierte siempre. Extremos ficticios https://push.example.test (nunca se envía nada).

create function pg_temp.f6push_jobs(p_notification uuid) returns text language sql as $$
  select coalesce(string_agg(status || ':' || attempt_count::text, ',' order by created_at), '')
  from public.push_delivery_jobs where notification_id = p_notification;
$$;
create function pg_temp.f6push_notify(p_recipient uuid, p_title text) returns uuid language sql as $$
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type)
  values ('ATHLETE', p_recipient, p_title, 'F6 · regresión de push', 'SYSTEM') returning id;
$$;

do $f6_push$
declare
  ce uuid; a1 uuid; a1u uuid; a2 uuid; a2u uuid;
  endpoint text := 'https://push.example.test/f6-' || gen_random_uuid()::text;
  p256dh text := 'BF6' || replace(gen_random_uuid()::text, '-', '') || 'abcdefABCDEF';
  secret text := 'f6' || replace(gen_random_uuid()::text, '-', '');
  out text; j jsonb; n1 uuid; n2 uuid; n3 uuid; v_job uuid; v_attempt int; v_sub uuid;
begin
  ce := pg_temp.f0_coach('ELITE', 'f6push-elite');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f6push-a1', 'FEMALE');
  a1u := pg_temp.f0_athlete_uid(a1);
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f6push-a2');
  a2u := pg_temp.f0_athlete_uid(a2);

  perform pg_temp.f0_record('PU.01', 'Permisos de push intactos: anon no registra; authenticated no reclama ni liquida; service_role sí',
    not has_function_privilege('anon', 'public.genesis_register_push_subscription(text,text,text,timestamp with time zone,text)', 'execute')
    and has_function_privilege('authenticated', 'public.genesis_register_push_subscription(text,text,text,timestamp with time zone,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.genesis_claim_push_delivery_jobs(integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.genesis_settle_push_delivery(uuid,integer,text,integer,text,integer)', 'execute')
    and has_function_privilege('service_role', 'public.genesis_claim_push_delivery_jobs(integer)', 'execute')
    and has_function_privilege('service_role', 'public.genesis_settle_push_delivery(uuid,integer,text,integer,text,integer)', 'execute'));

  out := pg_temp.f0_as(a1u, format('select public.genesis_register_push_subscription(%L, %L, %L, null, %L)::text',
    endpoint, p256dh, secret, 'F6 regresión'));
  j := case when out like 'OK:%' then substr(out, 4)::jsonb else jsonb_build_object('error', out) end;
  v_sub := (j ->> 'subscription_id')::uuid;
  perform pg_temp.f0_record('PU.02', 'La atleta registra su suscripción por la RPC pública (allowed, OK) y la fila es suya',
    (j ->> 'allowed')::boolean and j ->> 'code' = 'OK'
    and exists (select 1 from public.push_subscriptions s where s.id = v_sub and s.user_id = a1u and s.disabled_at is null), left(out, 200));
  out := pg_temp.f0_as(a2u, format('select public.genesis_register_push_subscription(%L, %L, %L, null, null)::text',
    endpoint, 'BOther' || replace(gen_random_uuid()::text, '-', ''), 'other' || replace(gen_random_uuid()::text, '-', '')));
  perform pg_temp.f0_record('PU.03', 'Otra cuenta no se apropia del mismo extremo con otras claves (SUBSCRIPTION_OWNERSHIP_CONFLICT)',
    out like 'OK:%' and substr(out, 4)::jsonb ->> 'code' = 'SUBSCRIPTION_OWNERSHIP_CONFLICT', left(out, 200));

  n1 := pg_temp.f6push_notify(a1u, 'F6 push 1');
  perform pg_temp.f0_record('PU.04', 'Una notificación a la atleta encola exactamente un trabajo PENDING para su suscripción',
    pg_temp.f6push_jobs(n1) = 'PENDING:0'
    and (select count(*) from public.push_delivery_jobs where notification_id = n1 and subscription_id = v_sub and recipient_id = a1u) = 1,
    pg_temp.f6push_jobs(n1));
  perform pg_temp.f6push_notify(a2u, 'F6 push sin suscripción');
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type)
  values ('ATHLETE', null, 'F6 push sin destinatario', 'F6 · regresión de push', 'SYSTEM') returning id into n3;
  perform pg_temp.f0_record('PU.05', 'Sin suscripción no hay trabajo; una notificación sin destinatario tampoco encola',
    not exists (select 1 from public.push_delivery_jobs where recipient_id = a2u) and pg_temp.f6push_jobs(n3) = '');

  out := pg_temp.f0_as_service(format(
    'select string_agg(job_id::text || '','' || attempt_count::text || '','' || (endpoint = %L and title = ''F6 push 1'' and recipient_id = %L::uuid)::text, '';'')'
    || ' from public.genesis_claim_push_delivery_jobs(50) where notification_id = %L::uuid', endpoint, a1u, n1));
  v_job := split_part(split_part(substr(out, 4), ';', 1), ',', 1)::uuid;
  v_attempt := nullif(split_part(split_part(substr(out, 4), ';', 1), ',', 2), '')::int;
  perform pg_temp.f0_record('PU.06', 'El emisor (service_role) reclama el trabajo: PROCESSING, intento 1, con el extremo y el texto de la notificación',
    v_attempt = 1 and split_part(substr(out, 4), ',', 3) = 'true' and pg_temp.f6push_jobs(n1) = 'PROCESSING:1', left(out, 200));
  out := pg_temp.f0_as_service(format('select public.genesis_settle_push_delivery(%L::uuid, 2, ''DELIVERED'', 201, null, null)::text', v_job));
  perform pg_temp.f0_record('PU.07', 'La liquidación con un intento distinto se rechaza (GENESIS_PUSH_SETTLE_STALE_CLAIM)',
    out ~ 'GENESIS_PUSH_SETTLE_STALE_CLAIM' and pg_temp.f6push_jobs(n1) = 'PROCESSING:1', left(out, 200));
  out := pg_temp.f0_as_service(format('select public.genesis_settle_push_delivery(%L::uuid, 1, ''DELIVERED'', 201, null, null)::text', v_job));
  perform pg_temp.f0_record('PU.08', 'Liquidación DELIVERED 201 y su repetición idempotente (ALREADY_SETTLED)',
    pg_temp.f6push_jobs(n1) = 'DELIVERED:1'
    and pg_temp.f0_as_service(format('select public.genesis_settle_push_delivery(%L::uuid, 1, ''DELIVERED'', 201, null, null)::text', v_job)) ~ 'ALREADY_SETTLED',
    left(out, 200));

  n2 := pg_temp.f6push_notify(a1u, 'F6 push 2');
  out := pg_temp.f0_as_service(format(
    'select string_agg(job_id::text || '','' || attempt_count::text, '';'') from public.genesis_claim_push_delivery_jobs(50) where notification_id = %L::uuid', n2));
  v_job := split_part(substr(out, 4), ',', 1)::uuid;
  out := pg_temp.f0_as_service(format('select public.genesis_settle_push_delivery(%L::uuid, 1, ''GONE'', 410, ''GONE'', null)::text', v_job));
  perform pg_temp.f0_record('PU.09', 'Respuesta 410 (GONE): trabajo DEAD y la suscripción queda desactivada',
    pg_temp.f6push_jobs(n2) = 'DEAD:1' and exists (select 1 from public.push_subscriptions where id = v_sub and disabled_at is not null), left(out, 200));

  out := pg_temp.f0_as(a1u, format('select public.genesis_register_push_subscription(%L, %L, %L, null, null)::text', endpoint, p256dh, secret));
  out := pg_temp.f0_as(a1u, format('select public.genesis_unregister_push_subscription(%L)::text', endpoint));
  n3 := pg_temp.f6push_notify(a1u, 'F6 push 3');
  perform pg_temp.f0_record('PU.10', 'Reactivar y dar de baja por la RPC: tras la baja, una notificación nueva no encola nada',
    out like 'OK:%' and pg_temp.f6push_jobs(n3) = '', left(out, 200));
end;
$f6_push$;

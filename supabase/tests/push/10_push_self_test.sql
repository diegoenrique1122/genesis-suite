-- GENESIS PUSH-ST · Prueba de push dirigida a la propia cuenta (20261204170000_genesis_push_self_test).
--   GENESIS_LAB=genesis-f4 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/push \
--     --with-migration supabase/migrations/20261204170000_genesis_push_self_test.sql
-- Arnés de F0: cuentas f0-*@example.test en UNA transacción que siempre se revierte (también la migración).
-- Comprueba que la prueba solo crea un aviso para quien la pide, solo encola sus suscripciones activas, respeta el límite,
-- exige cuenta activa y suscripción, no notifica a terceros y no queda expuesta a anon.

create temp table pst_fx (k text primary key, v uuid) on commit drop;
insert into pst_fx values ('a', pg_temp.f0_coach('ELITE', 'psta'));
insert into pst_fx values ('b', pg_temp.f0_coach('ELITE', 'pstb'));
insert into pst_fx values ('sa', pg_temp.f0_super_admin('pstsa'));
insert into pst_fx values ('en', pg_temp.f0_coach('ELITE', 'psten'));
insert into pst_fx values ('none', pg_temp.f0_coach('ELITE', 'pstn'));
insert into pst_fx values ('susp', pg_temp.f0_coach('ELITE', 'psts'));
insert into pst_fx values ('ath', pg_temp.f0_athlete((select v from pst_fx where k = 'a'), 'ELITE', 'psth'));

create function pg_temp.pst(p_key text) returns uuid language sql stable as $$ select v from pst_fx where k = p_key $$;
create function pg_temp.pst_ath_uid() returns uuid language sql stable as $$ select pg_temp.f0_athlete_uid(pg_temp.pst('ath')) $$;

-- Suscripciones ficticias registradas con la RPC real (endpoint https de prueba; nunca se despachan en la transacción).
create function pg_temp.pst_subscribe(p_uid uuid, p_tag text) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format(
    'select public.genesis_register_push_subscription(%L, %L, %L)::text',
    'https://fcm.googleapis.com/fcm/send/f0-pst-' || p_tag || '-' || left(p_uid::text, 8),
    'BPst' || repeat('A', 60) || p_tag,
    'Pst' || repeat('B', 12) || p_tag));
$$;

select pg_temp.f0_expect('S.0a', 'Suscripción 1 de A registrada con la RPC real', pg_temp.pst_subscribe(pg_temp.pst('a'), 'a1'), '"allowed": ?true');
select pg_temp.f0_expect('S.0b', 'Suscripción 2 de A registrada', pg_temp.pst_subscribe(pg_temp.pst('a'), 'a2'), '"allowed": ?true');
select pg_temp.f0_expect('S.0c', 'Suscripción 3 de A registrada (se desactivará)', pg_temp.pst_subscribe(pg_temp.pst('a'), 'a3'), '"allowed": ?true');
select pg_temp.f0_expect('S.0d', 'Suscripción 4 de A registrada (caducará)', pg_temp.pst_subscribe(pg_temp.pst('a'), 'a4'), '"allowed": ?true');
select pg_temp.f0_expect('S.0e', 'Suscripción de B registrada', pg_temp.pst_subscribe(pg_temp.pst('b'), 'b1'), '"allowed": ?true');
select pg_temp.f0_expect('S.0f', 'Suscripción del Super Admin registrada', pg_temp.pst_subscribe(pg_temp.pst('sa'), 's1'), '"allowed": ?true');
select pg_temp.f0_expect('S.0g', 'Suscripción de la cuenta EN registrada', pg_temp.pst_subscribe(pg_temp.pst('en'), 'e1'), '"allowed": ?true');
select pg_temp.f0_expect('S.0h', 'Suscripción del atleta de A registrada', pg_temp.pst_subscribe(pg_temp.pst_ath_uid(), 'h1'), '"allowed": ?true');
select pg_temp.f0_expect('S.0i', 'Suscripción de la cuenta que se suspenderá registrada', pg_temp.pst_subscribe(pg_temp.pst('susp'), 'p1'), '"allowed": ?true');
update public.push_subscriptions set disabled_at = now() where endpoint like '%f0-pst-a3-%';
update public.push_subscriptions set created_at = now() - interval '2 days', expires_at = now() - interval '1 minute' where endpoint like '%f0-pst-a4-%';

-- Línea base de avisos y entregas de TODAS las cuentas (para comprobar que no se notifica a terceros).
create temp table pst_before on commit drop as
  select (select count(*) from public.system_notifications) as notifs, (select count(*) from public.push_delivery_jobs) as jobs;

-- S.1 · Sin identidad: no crea nada.
select pg_temp.f0_expect('S.1', 'Sesión autenticada sin identidad → AUTH_REQUIRED',
  pg_temp.f0_as(null, 'select public.genesis_request_push_self_test()::text'), '"code": ?"AUTH_REQUIRED"');

-- S.2 · Cuenta activa sin suscripciones: no crea nada.
select pg_temp.f0_expect('S.2', 'Cuenta sin suscripción activa → NO_ACTIVE_SUBSCRIPTION',
  pg_temp.f0_as(pg_temp.pst('none'), 'select public.genesis_request_push_self_test()::text'), '"code": ?"NO_ACTIVE_SUBSCRIPTION"');

-- S.3 · Cuenta no activa: no crea nada aunque tenga suscripción.
update public.users_master set account_status = 'SUSPENDED' where id = pg_temp.pst('susp');
select pg_temp.f0_expect('S.3', 'Cuenta SUSPENDED con suscripción → ACCOUNT_NOT_ACTIVE (o rechazo de la RLS restrictiva)',
  pg_temp.f0_as(pg_temp.pst('susp'), 'select public.genesis_request_push_self_test()::text'), '"code": ?"ACCOUNT_NOT_ACTIVE"|^ERR:');

select pg_temp.f0_record('S.4', 'Rechazos S.1–S.3 sin avisos ni entregas nuevas',
  (select count(*) from public.system_notifications) = (select notifs from pst_before)
  and (select count(*) from public.push_delivery_jobs) = (select jobs from pst_before), null);

-- S.5 · Prueba de A: un aviso solo para A y una entrega por cada suscripción ACTIVA de A (2 de 4).
select pg_temp.f0_expect('S.5', 'A pide la prueba → QUEUED con 2 entregas (excluye la desactivada y la caducada)',
  pg_temp.f0_as(pg_temp.pst('a'), 'select public.genesis_request_push_self_test()::text'), '"code": ?"QUEUED".*"deliveries": ?2|"deliveries": ?2.*"code": ?"QUEUED"');

select pg_temp.f0_record('S.6', 'Exactamente un aviso nuevo en todo el sistema, de A, tipo PUSH_SELF_TEST, sin recurso, rol COACH, no leído',
  (select count(*) from public.system_notifications) = (select notifs from pst_before) + 1
  and exists (select 1 from public.system_notifications n where n.recipient_id = pg_temp.pst('a') and n.type = 'PUSH_SELF_TEST'
    and n.resource_type is null and n.resource_id is null and n.recipient_role = 'COACH' and n.read = false
    and n.title = 'Prueba de avisos'),
  (select count(*) from public.system_notifications)::text);

select pg_temp.f0_record('S.7', 'Entregas nuevas: exactamente 2, todas de A, a sus suscripciones activas; ninguna para B, el Super Admin, su atleta ni otras',
  (select count(*) from public.push_delivery_jobs) = (select jobs from pst_before) + 2
  and (select count(*) from public.push_delivery_jobs j join public.system_notifications n on n.id = j.notification_id
       where n.type = 'PUSH_SELF_TEST' and j.recipient_id = pg_temp.pst('a')) = 2
  and not exists (select 1 from public.push_delivery_jobs j join public.push_subscriptions s on s.id = j.subscription_id
       join public.system_notifications n on n.id = j.notification_id
       where n.type = 'PUSH_SELF_TEST' and (s.user_id <> pg_temp.pst('a') or s.disabled_at is not null or s.expires_at < now())),
  null);

-- S.8 · Límite: otra petición inmediata no crea nada.
select pg_temp.f0_expect('S.8', 'Segunda petición de A en menos de 5 minutos → RATE_LIMITED',
  pg_temp.f0_as(pg_temp.pst('a'), 'select public.genesis_request_push_self_test()::text'), '"code": ?"RATE_LIMITED"');
select pg_temp.f0_record('S.9', 'Tras RATE_LIMITED sigue habiendo un solo aviso PUSH_SELF_TEST de A',
  (select count(*) from public.system_notifications n where n.recipient_id = pg_temp.pst('a') and n.type = 'PUSH_SELF_TEST') = 1, null);

-- S.10 · Pasado el intervalo, se admite otra (se envejece el aviso anterior dentro de la transacción).
update public.system_notifications set created_at = now() - interval '6 minutes'
where recipient_id = pg_temp.pst('a') and type = 'PUSH_SELF_TEST';
select pg_temp.f0_expect('S.10', 'Pasados 5 minutos, A puede pedir otra → QUEUED',
  pg_temp.f0_as(pg_temp.pst('a'), 'select public.genesis_request_push_self_test()::text'), '"code": ?"QUEUED"');

-- S.11 · Idioma y rol: la cuenta EN recibe texto en inglés; el Super Admin, rol SUPER_ADMIN.
select pg_temp.f0_expect('S.11a', 'Cuenta EN pide la prueba en inglés → QUEUED',
  pg_temp.f0_as(pg_temp.pst('en'), 'select public.genesis_request_push_self_test(''en'')::text'), '"code": ?"QUEUED"');
select pg_temp.f0_record('S.11b', 'El aviso EN tiene título y mensaje en inglés y sin datos personales',
  exists (select 1 from public.system_notifications n where n.recipient_id = pg_temp.pst('en') and n.type = 'PUSH_SELF_TEST'
    and n.title = 'Push test' and n.message like 'Test alert requested from your account.%'), null);
select pg_temp.f0_expect('S.11c', 'Super Admin pide la prueba → QUEUED con 1 entrega',
  pg_temp.f0_as(pg_temp.pst('sa'), 'select public.genesis_request_push_self_test()::text'), '"deliveries": ?1');
select pg_temp.f0_record('S.11d', 'El aviso del Super Admin lleva rol SUPER_ADMIN (destino por rol del SW: /super-admin)',
  exists (select 1 from public.system_notifications n where n.recipient_id = pg_temp.pst('sa') and n.type = 'PUSH_SELF_TEST'
    and n.recipient_role = 'SUPER_ADMIN'), null);
select pg_temp.f0_expect('S.11e', 'Un idioma no admitido usa español',
  pg_temp.f0_as(pg_temp.pst_ath_uid(), 'select public.genesis_request_push_self_test(''fr'')::text'), '"code": ?"QUEUED"');
select pg_temp.f0_record('S.11f', 'El aviso del atleta está en español, rol ATHLETE',
  exists (select 1 from public.system_notifications n where n.recipient_id = pg_temp.pst_ath_uid() and n.type = 'PUSH_SELF_TEST'
    and n.title = 'Prueba de avisos' and n.recipient_role = 'ATHLETE'), null);

-- S.12 · B nunca recibió nada.
select pg_temp.f0_record('S.12', 'B (otro coach con suscripción) no recibió avisos ni entregas',
  not exists (select 1 from public.system_notifications n where n.recipient_id = pg_temp.pst('b'))
  and not exists (select 1 from public.push_delivery_jobs j where j.recipient_id = pg_temp.pst('b')), null);

-- S.13 · Superficie: anon y service_role sin permiso; authenticated con permiso; SECURITY DEFINER con search_path vacío.
select pg_temp.f0_record('S.13', 'Permisos: authenticated sí; anon, public y service_role no; SECURITY DEFINER; search_path vacío',
  has_function_privilege('authenticated', 'public.genesis_request_push_self_test(text)', 'execute')
  and not has_function_privilege('anon', 'public.genesis_request_push_self_test(text)', 'execute')
  and not has_function_privilege('service_role', 'public.genesis_request_push_self_test(text)', 'execute')
  and (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
       where p.oid = 'public.genesis_request_push_self_test(text)'::regprocedure), null);

-- S.14 · Sin parámetro de destinatario: la única firma es (text).
select pg_temp.f0_record('S.14', 'La única firma es genesis_request_push_self_test(text): no admite destinatario',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'genesis_request_push_self_test') = 1
  and (select pg_get_function_identity_arguments(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'genesis_request_push_self_test') = 'p_locale text', null);

-- S.15 · No se modificó ninguna suscripción por la prueba.
select pg_temp.f0_record('S.15', 'Las suscripciones siguen igual: 9 de prueba, 1 desactivada, 1 caducada, ninguna desactivada por la función',
  (select count(*) from public.push_subscriptions where endpoint like '%f0-pst-%') = 9
  and (select count(*) from public.push_subscriptions where endpoint like '%f0-pst-%' and disabled_at is not null) = 1, null);

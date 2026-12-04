-- PUSH-ST · Prueba de push dirigida a la propia cuenta (aceptación de push en el dominio de Cloudflare, diciembre de 2026).
--
-- Motivo: no existía ningún evento real que permitiera una prueba individual sin modificar datos de atletas, programas,
-- nutrición u objetivos, sin crear cuentas y sin notificar a terceros. Insertar avisos a mano con privilegios saltaría el
-- contrato de avisos. Esta función es la vía soportada para que una persona compruebe que SUS dispositivos reciben push.
--
-- public.genesis_request_push_self_test(p_locale text default 'es') returns jsonb
--   · Destinatario = auth.uid(). No existe parámetro de destinatario: la función no puede notificar a otra cuenta.
--   · Solo cuentas ACTIVE con al menos una suscripción push propia activa; si no, no crea nada (NO_ACTIVE_SUBSCRIPTION).
--   · Crea UN aviso PUSH_SELF_TEST sin recurso. El disparador existente trg_genesis_enqueue_push_deliveries encola una
--     entrega por cada suscripción activa de esa misma cuenta; el cron existente la despacha. El clic abre la ruta por rol.
--   · Límite: una prueba cada 5 minutos por cuenta (RATE_LIMITED), con bloqueo consultivo por cuenta ante concurrencia.
--   · Textos fijos sin datos personales, en español o inglés según p_locale.
--   · No lee ni modifica atletas, programas, preferencias ni suscripciones.
--
-- Nada de lo instalado se edita. Reversión: supabase/rollbacks/20261204170000_genesis_push_self_test.revert.sql
begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preconditions$
begin
  if to_regclass('public.system_notifications') is null
     or to_regclass('public.push_subscriptions') is null
     or to_regclass('public.push_delivery_jobs') is null
     or to_regclass('public.users_master') is null then
    raise exception 'GENESIS_PUSH_SELF_TEST_PREFLIGHT_TABLES_MISSING';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_trigger t
    where t.tgrelid = 'public.system_notifications'::regclass
      and t.tgname = 'trg_genesis_enqueue_push_deliveries'
      and not t.tgisinternal
  ) then
    raise exception 'GENESIS_PUSH_SELF_TEST_PREFLIGHT_ENQUEUE_TRIGGER_MISSING';
  end if;
  if to_regprocedure('public.genesis_request_push_self_test(text)') is not null then
    raise exception 'GENESIS_PUSH_SELF_TEST_PREFLIGHT_ALREADY_APPLIED';
  end if;
end
$preconditions$;

create function public.genesis_request_push_self_test(p_locale text default 'es')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_english boolean := p_locale = 'en';
  v_active integer;
  v_notification uuid;
  v_deliveries integer;
begin
  if v_uid is null then
    return pg_catalog.jsonb_build_object('allowed', false, 'code', 'AUTH_REQUIRED');
  end if;

  select identity.role::text
    into v_role
  from public.users_master as identity
  where identity.id = v_uid
    and identity.account_status::text = 'ACTIVE';

  if v_role is null then
    return pg_catalog.jsonb_build_object('allowed', false, 'code', 'ACCOUNT_NOT_ACTIVE');
  end if;

  -- Serializa las peticiones de la misma cuenta para que el límite no se salte con llamadas simultáneas.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('genesis_push_self_test:' || v_uid::text, 0)
  );

  select pg_catalog.count(*)::integer
    into v_active
  from public.push_subscriptions as subscription
  where subscription.user_id = v_uid
    and subscription.disabled_at is null
    and (subscription.expires_at is null or subscription.expires_at > pg_catalog.now());

  if v_active = 0 then
    return pg_catalog.jsonb_build_object('allowed', false, 'code', 'NO_ACTIVE_SUBSCRIPTION');
  end if;

  if exists (
    select 1
    from public.system_notifications as notification
    where notification.recipient_id = v_uid
      and notification.type = 'PUSH_SELF_TEST'
      and notification.created_at > pg_catalog.now() - interval '5 minutes'
  ) then
    return pg_catalog.jsonb_build_object('allowed', false, 'code', 'RATE_LIMITED');
  end if;

  insert into public.system_notifications (
    recipient_role, recipient_id, title, message, type, resource_type, resource_id, read
  )
  values (
    v_role,
    v_uid,
    case when v_english then 'Push test' else 'Prueba de avisos' end,
    case when v_english
      then 'Test alert requested from your account. It contains no personal data.'
      else 'Aviso de prueba solicitado desde tu cuenta. No contiene datos personales.' end,
    'PUSH_SELF_TEST',
    null,
    null,
    false
  )
  returning id into v_notification;

  select pg_catalog.count(*)::integer
    into v_deliveries
  from public.push_delivery_jobs as job
  where job.notification_id = v_notification;

  return pg_catalog.jsonb_build_object('allowed', true, 'code', 'QUEUED', 'deliveries', v_deliveries);
end;
$function$;

comment on function public.genesis_request_push_self_test(text) is
  'Prueba de push para la propia cuenta: un aviso PUSH_SELF_TEST para auth.uid(), solo con suscripción activa, una cada 5 minutos.';

revoke all on function public.genesis_request_push_self_test(text) from public, anon, service_role;
grant execute on function public.genesis_request_push_self_test(text) to authenticated;

do $postconditions$
declare
  v_proc regprocedure := to_regprocedure('public.genesis_request_push_self_test(text)');
begin
  if v_proc is null then
    raise exception 'GENESIS_PUSH_SELF_TEST_MISSING';
  end if;
  if not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = v_proc) then
    raise exception 'GENESIS_PUSH_SELF_TEST_NOT_SECURITY_DEFINER';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_proc p
    where p.oid = v_proc and p.proconfig @> array['search_path=""']
  ) then
    raise exception 'GENESIS_PUSH_SELF_TEST_SEARCH_PATH';
  end if;
  if not pg_catalog.has_function_privilege('authenticated', v_proc, 'execute')
     or pg_catalog.has_function_privilege('anon', v_proc, 'execute') then
    raise exception 'GENESIS_PUSH_SELF_TEST_GRANTS';
  end if;
end
$postconditions$;

commit;

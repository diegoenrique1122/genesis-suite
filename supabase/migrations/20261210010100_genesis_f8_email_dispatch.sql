-- GENESIS OS — F8 de diciembre · Disparo periódico del motor de correos (pg_cron cada minuto → función Edge interna).
-- Requiere 20261210010000_genesis_f8_email_engine.sql y las extensiones pg_cron, http y Vault (las mismas del push y de F7.6).
-- No crea extensiones.
--
-- Qué hace:
--   private.genesis_email_tick() sale sin hacer nada si el procesamiento está apagado o en pausa global, o si ya hay otro
--   disparo en curso. Si hay envíos listos o arriendos vencidos (filas ya confirmadas), hace un POST síncrono (máximo 45 s)
--   a /functions/v1/genesis-email-dispatch con la clave de Vault en la cabecera (sin dejarla en tablas). DESPUÉS escanea las
--   reglas y campañas (private.genesis_email_scan): lo que encola se confirma al terminar y sale en el disparo siguiente
--   (≤ 1 min). Sin secretos de Vault (genesis_email_url, genesis_email_key) avisa y no llama a nada. El trabajo cron
--   «genesis-email-every-minute» la llama cada minuto.
--
-- Tablas que toca: ninguna de la aplicación directamente (el escaneo escribe en private.email_outbox, email_events,
-- email_scan_state, email_campaigns y email_audit de F8); cron.job gana una fila.
-- Activación (aparte): secretos de Vault y processing_enabled = true. Para detener: processing_enabled = false, la pausa
-- global del Centro de mando o cron.unschedule('genesis-email-every-minute'). Lo pendiente se conserva y espera.
-- Reversión: supabase/rollbacks/20261210010100_genesis_f8_email_dispatch.revert.sql.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regclass('private.email_outbox') is null or to_regprocedure('private.genesis_email_scan(timestamp with time zone)') is null then
    raise exception 'GENESIS_F8_DISPATCH_REQUIRES_F8';
  end if;
  if to_regprocedure('private.genesis_email_tick()') is not null then
    raise exception 'GENESIS_F8_DISPATCH_ALREADY_APPLIED';
  end if;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_catalog.pg_extension where extname = 'http')
     or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'GENESIS_F8_DISPATCH_REQUIRES_PG_CRON_HTTP_VAULT';
  end if;
  if exists (select 1 from cron.job where jobname = 'genesis-email-every-minute') then
    raise exception 'GENESIS_F8_DISPATCH_JOB_EXISTS';
  end if;
end
$preflight$;

create function private.genesis_email_tick()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_s private.email_settings;
  v_ready boolean;
  v_url text;
  v_key text;
  v_status integer;
begin
  -- Un solo disparo a la vez: el anterior puede seguir esperando a la función Edge.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('genesis_email_tick', 0)) then
    return null;
  end if;
  select * into v_s from private.email_settings s where s.id;
  if not coalesce(v_s.processing_enabled, false) or v_s.global_pause then
    return null;
  end if;
  select exists (select 1 from private.email_outbox o where o.status = 'queued' and o.available_at <= pg_catalog.clock_timestamp())
      or exists (select 1 from private.email_outbox o where o.status = 'sending' and o.lease_expires_at < pg_catalog.clock_timestamp())
  into v_ready;
  if v_ready then
    select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'genesis_email_url';
    select ds.decrypted_secret into v_key from vault.decrypted_secrets ds where ds.name = 'genesis_email_key';
    if v_url is null or v_key is null then
      raise warning 'GENESIS_EMAIL_DISPATCH_NOT_CONFIGURED';
    else
      -- La credencial queda en memoria; nunca en tablas ni registros.
      begin
        perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '45000');
        select r.status into v_status from extensions.http((
          'POST', v_url || '/functions/v1/genesis-email-dispatch',
          array[extensions.http_header('apikey', v_key)], 'application/json', '{}'
        )::extensions.http_request) r;
      exception when others then
        raise warning 'GENESIS_EMAIL_DISPATCH_FAILED %', sqlstate;
      end;
      if v_status is not null and v_status <> 200 then
        raise warning 'GENESIS_EMAIL_DISPATCH_HTTP_%', v_status;
      end if;
    end if;
  end if;
  perform private.genesis_email_scan(pg_catalog.clock_timestamp());
  return v_status;
end;
$$;

revoke all on function private.genesis_email_tick() from public, anon, authenticated, service_role;
comment on function private.genesis_email_tick() is
  'F8 · Disparo del motor de correos (pg_cron). Sin hacer nada si está apagado o en pausa; con trabajo confirmado, POST '
  'síncrono a genesis-email-dispatch; después escanea reglas y campañas. Devuelve el estado HTTP o NULL.';

select cron.schedule('genesis-email-every-minute', '* * * * *', 'select private.genesis_email_tick();');

do $postflight$
begin
  if not exists (select 1 from cron.job where jobname = 'genesis-email-every-minute'
                 and command = 'select private.genesis_email_tick();' and schedule = '* * * * *') then
    raise exception 'GENESIS_F8_DISPATCH_JOB_MISSING';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_email_tick()', 'execute')
     or has_function_privilege('anon', 'private.genesis_email_tick()', 'execute')
     or has_function_privilege('service_role', 'private.genesis_email_tick()', 'execute') then
    raise exception 'GENESIS_F8_DISPATCH_GRANTS_INVALID';
  end if;
  if (select processing_enabled or delivery_mode <> 'sandbox' from private.email_settings where id) then
    raise exception 'GENESIS_F8_DISPATCH_PROCESSING_MUST_START_DISABLED';
  end if;
end
$postflight$;

commit;

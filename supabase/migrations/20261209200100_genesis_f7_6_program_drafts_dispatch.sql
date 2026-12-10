-- GENESIS OS — F7.6 de diciembre · Disparo periódico del procesador de borradores (pg_cron cada minuto → función Edge interna).
-- Requiere 20261209200000_genesis_f7_6_program_drafts.sql y las extensiones pg_cron, http y Vault (las mismas del push,
-- 20261128051632_push_dispatch_schedule.sql). No crea extensiones.
--
-- Qué hace:
--   private.genesis_dispatch_program_drafts() sale sin llamar a nada si el procesamiento está desactivado
--   (private.program_draft_settings.processing_enabled), si no hay tareas listas ni arriendos vencidos, si ya hay otro disparo
--   en curso o si faltan los secretos de Vault genesis_program_drafts_url y genesis_program_drafts_key. Con trabajo, hace un
--   POST síncrono (máximo 45 s) a /functions/v1/genesis-program-drafts con la clave en la cabecera, sin dejar la credencial en
--   tablas (igual que el push). El trabajo cron «genesis-program-drafts-every-minute» la llama cada minuto.
--
-- Tablas que toca: ninguna de la aplicación (lee private.program_draft_settings y private.program_draft_tasks); cron.job gana
-- una fila.
-- Activación (aparte): secretos de Vault y processing_enabled = true. Para detener: processing_enabled = false o
-- cron.unschedule('genesis-program-drafts-every-minute'). Las tareas se conservan y esperan.
-- Reversión: supabase/rollbacks/20261209200100_genesis_f7_6_program_drafts_dispatch.revert.sql.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regclass('private.program_draft_tasks') is null or to_regclass('private.program_draft_settings') is null then
    raise exception 'GENESIS_F76_DISPATCH_REQUIRES_F76';
  end if;
  if to_regprocedure('private.genesis_dispatch_program_drafts()') is not null then
    raise exception 'GENESIS_F76_DISPATCH_ALREADY_APPLIED';
  end if;
  if not exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_catalog.pg_extension where extname = 'http')
     or to_regclass('vault.decrypted_secrets') is null then
    raise exception 'GENESIS_F76_DISPATCH_REQUIRES_PG_CRON_HTTP_VAULT';
  end if;
  if exists (select 1 from cron.job where jobname = 'genesis-program-drafts-every-minute') then
    raise exception 'GENESIS_F76_DISPATCH_JOB_EXISTS';
  end if;
end
$preflight$;

create function private.genesis_dispatch_program_drafts()
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_enabled boolean;
  v_ready boolean;
  v_url text;
  v_key text;
  v_status integer;
begin
  -- Un solo disparo a la vez: el anterior puede seguir esperando a la función Edge.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('genesis_dispatch_program_drafts', 0)) then
    return null;
  end if;
  select s.processing_enabled into v_enabled from private.program_draft_settings s where s.id;
  if not coalesce(v_enabled, false) then
    return null;
  end if;
  select exists (select 1 from private.program_draft_tasks t
                 where t.state in ('PENDING', 'RETRY') and t.available_at <= pg_catalog.clock_timestamp())
      or exists (select 1 from private.program_draft_tasks t
                 where t.state = 'RUNNING' and t.lease_expires_at < pg_catalog.clock_timestamp())
  into v_ready;
  if not v_ready then
    return null;
  end if;
  select ds.decrypted_secret into v_url from vault.decrypted_secrets ds where ds.name = 'genesis_program_drafts_url';
  select ds.decrypted_secret into v_key from vault.decrypted_secrets ds where ds.name = 'genesis_program_drafts_key';
  if v_url is null or v_key is null then
    raise warning 'GENESIS_PROGRAM_DRAFTS_DISPATCH_NOT_CONFIGURED';
    return null;
  end if;
  -- La credencial queda en memoria; nunca en las tablas de pg_net ni en registros.
  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '45000');
    select r.status into v_status from extensions.http((
      'POST', v_url || '/functions/v1/genesis-program-drafts',
      array[extensions.http_header('apikey', v_key)], 'application/json', '{}'
    )::extensions.http_request) r;
  exception when others then
    raise warning 'GENESIS_PROGRAM_DRAFTS_DISPATCH_FAILED %', sqlstate;
    return null;
  end;
  if v_status <> 200 then
    raise warning 'GENESIS_PROGRAM_DRAFTS_DISPATCH_HTTP_%', v_status;
  end if;
  return v_status;
end;
$$;

revoke all on function private.genesis_dispatch_program_drafts() from public, anon, authenticated, service_role;
comment on function private.genesis_dispatch_program_drafts() is
  'F7.6 · Disparo del procesador de borradores (pg_cron). Sale sin hacer nada si está desactivado, sin trabajo o sin '
  'secretos; si hay trabajo, POST síncrono a genesis-program-drafts. Devuelve el estado HTTP o NULL.';

select cron.schedule('genesis-program-drafts-every-minute', '* * * * *', 'select private.genesis_dispatch_program_drafts();');

do $postflight$
begin
  if not exists (select 1 from cron.job where jobname = 'genesis-program-drafts-every-minute'
                 and command = 'select private.genesis_dispatch_program_drafts();' and schedule = '* * * * *') then
    raise exception 'GENESIS_F76_DISPATCH_JOB_MISSING';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_dispatch_program_drafts()', 'execute')
     or has_function_privilege('anon', 'private.genesis_dispatch_program_drafts()', 'execute')
     or has_function_privilege('service_role', 'private.genesis_dispatch_program_drafts()', 'execute') then
    raise exception 'GENESIS_F76_DISPATCH_GRANTS_INVALID';
  end if;
  if (select processing_enabled from private.program_draft_settings where id) then
    raise exception 'GENESIS_F76_DISPATCH_PROCESSING_MUST_START_DISABLED';
  end if;
end
$postflight$;

commit;

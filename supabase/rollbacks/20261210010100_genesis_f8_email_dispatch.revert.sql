-- GENESIS OS — Reversión de 20261210010100_genesis_f8_email_dispatch.sql (F8 · disparo periódico del motor de correos).
-- Retira el trabajo cron «genesis-email-every-minute» y private.genesis_email_tick(). No toca la cola ni los ajustes: lo
-- pendiente se conserva y espera. Los secretos de Vault genesis_email_url / genesis_email_key, si se crearon para una
-- prueba, se retiran aparte (los crea y borra el instalador o el arnés, nunca esta migración).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_email_tick()') is null then
    raise exception 'GENESIS_F8_DISPATCH_REVERT_NOT_APPLIED';
  end if;
end
$preflight$;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'genesis-email-every-minute';
drop function private.genesis_email_tick();

do $postflight$
begin
  if exists (select 1 from cron.job where jobname = 'genesis-email-every-minute')
     or to_regprocedure('private.genesis_email_tick()') is not null then
    raise exception 'GENESIS_F8_DISPATCH_REVERT_INCOMPLETE';
  end if;
end
$postflight$;

commit;

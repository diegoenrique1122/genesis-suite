-- GENESIS OS — Reversión de 20261209200100_genesis_f7_6_program_drafts_dispatch.sql (cron y disparo del procesador de F7.6).
-- Quita el trabajo cron «genesis-program-drafts-every-minute» y private.genesis_dispatch_program_drafts(). No toca tareas,
-- borradores ni el interruptor. Los secretos de Vault genesis_program_drafts_url y genesis_program_drafts_key, si existen, se
-- quedan (nada los lee sin esta función); se retiran aparte con vault.secrets si se desea.

begin;

set local lock_timeout = '5s';

do $preflight$
begin
  if to_regprocedure('private.genesis_dispatch_program_drafts()') is null then
    raise exception 'GENESIS_F76_DISPATCH_REVERT_NOT_APPLIED';
  end if;
end
$preflight$;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'genesis-program-drafts-every-minute';
drop function private.genesis_dispatch_program_drafts();

do $postflight$
begin
  if exists (select 1 from cron.job where jobname = 'genesis-program-drafts-every-minute')
     or to_regprocedure('private.genesis_dispatch_program_drafts()') is not null then
    raise exception 'GENESIS_F76_DISPATCH_REVERT_INCOMPLETE';
  end if;
end
$postflight$;

commit;

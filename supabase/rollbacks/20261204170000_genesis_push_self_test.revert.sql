-- PUSH-ST · Reversión de 20261204170000_genesis_push_self_test (prueba de push dirigida a la propia cuenta).
--
-- Retira la función. No borra avisos PUSH_SELF_TEST ya creados ni sus entregas: pertenecen a la bandeja y al registro
-- operativo de cada persona (puede borrarlos desde la app). No toca suscripciones, el disparador de entregas ni el cron.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $preflight$
begin
  if to_regprocedure('public.genesis_request_push_self_test(text)') is null then
    raise exception 'GENESIS_PUSH_SELF_TEST_NOT_APPLIED';
  end if;
end
$preflight$;

drop function public.genesis_request_push_self_test(text);

commit;

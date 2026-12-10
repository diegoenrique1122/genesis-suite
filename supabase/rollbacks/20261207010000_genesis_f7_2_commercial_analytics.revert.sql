-- GENESIS OS — Reversión de F7.2 de diciembre (20261207010000_genesis_f7_2_commercial_analytics).
-- Borra solo las 7 funciones de la analítica comercial: la RPC public.genesis_commercial_analytics(text, jsonb) y las 6
-- privadas genesis_ca_*. La migración no creó tablas, columnas, índices, políticas ni disparadores, y no cambió filas ni
-- funciones existentes, así que no hay nada que archivar ni restituir.
-- Tablas que toca: NINGUNA.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_commercial_analytics(text,jsonb)') is null then
    raise exception 'GENESIS_F72_NOT_APPLIED';
  end if;
end
$preflight$;

drop function public.genesis_commercial_analytics(text, jsonb);
drop function private.genesis_ca_cell_state(bigint, bigint, bigint, bigint);
drop function private.genesis_ca_rate(bigint, bigint);
drop function private.genesis_ca_admin_coaches(timestamptz);
drop function private.genesis_ca_coach_weeks(uuid, timestamptz);
drop function private.genesis_ca_coach_athletes(uuid, timestamptz);
drop function private.genesis_ca_params();

do $assert$
begin
  if exists (
    select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname like 'genesis\_ca\_%')
       or (n.nspname = 'public' and p.proname = 'genesis_commercial_analytics')
  ) then
    raise exception 'GENESIS_F72_REVERT_ASSERT';
  end if;
end
$assert$;

commit;

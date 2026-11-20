-- Reversión de d5-A2-definer-revoke.apply.sql: vuelve al estado de 20260903012045_genesis_security_invoker_rpc_remediation_002b6c3a.sql y al grant de 002b4a.sql:391.
alter function public.save_daily_discipline_checkin(jsonb) security invoker;
grant insert, update on table public.daily_logs to authenticated;
comment on function public.save_daily_discipline_checkin(jsonb) is
  'Persists the authenticated athlete check-in under caller RLS; SECURITY INVOKER is required.';

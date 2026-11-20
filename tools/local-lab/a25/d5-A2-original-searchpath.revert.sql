-- Reversión de la variante comparativa: invoker, search_path vacío (002b6c3a) y grant de 002b4a.sql:391.
alter function public.save_daily_discipline_checkin(jsonb) security invoker;
alter function public.save_daily_discipline_checkin(jsonb) set search_path = '';
grant insert, update on table public.daily_logs to authenticated;
comment on function public.save_daily_discipline_checkin(jsonb) is
  'Persists the authenticated athlete check-in under caller RLS; SECURITY INVOKER is required.';

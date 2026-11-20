-- VARIANTE COMPARATIVA (solo laboratorio): A2 con el search_path ORIGINAL de 002b5a2b2a (public, private, storage, pg_temp). NO es el candidato; existe para compararlo con A2 (search_path vacío).
-- La RPC pasa a SECURITY DEFINER (como en su versión original 002b5a2b2a, con el mismo search_path) y se cierra la escritura directa de `authenticated`
-- sobre public.daily_logs. Revierte a propósito la decisión 002B6.C.3.A («invoker») SOLO para esta función; requiere decisión explícita de Diego.
comment on function public.save_daily_discipline_checkin(jsonb) is 'variante comparativa';
-- La RPC ya valida auth.uid(), rol ATHLETE activo y todo el contenido, por lo que no recibe identidad ni datos del llamante sin validar.
alter function public.save_daily_discipline_checkin(jsonb) security definer;
alter function public.save_daily_discipline_checkin(jsonb) set search_path = public, private, storage, pg_temp;
revoke insert, update on table public.daily_logs from authenticated;

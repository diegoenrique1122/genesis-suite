-- D5 CANDIDATO A2 (solo laboratorio genesis-a25; NO es una migración y no se aplica en el remoto).
-- La RPC pasa a SECURITY DEFINER (como en su versión original 002b5a2b2a, con el mismo search_path) y se cierra la escritura directa de `authenticated`
-- sobre public.daily_logs. Revierte a propósito la decisión 002B6.C.3.A («invoker») SOLO para esta función; requiere decisión explícita de Diego.
-- La RPC ya valida auth.uid(), rol ATHLETE activo y todo el contenido, por lo que no recibe identidad ni datos del llamante sin validar.
alter function public.save_daily_discipline_checkin(jsonb) security definer;
alter function public.save_daily_discipline_checkin(jsonb) set search_path = public, private, storage, pg_temp;
revoke insert, update on table public.daily_logs from authenticated;

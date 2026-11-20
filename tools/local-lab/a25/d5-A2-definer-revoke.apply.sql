-- D5 CANDIDATO A2 (solo laboratorio genesis-a25; NO es una migración y no se aplica en el remoto).
-- La RPC pasa a SECURITY DEFINER CONSERVANDO el search_path vacío que le dejó 002B6.C.3.A (todas sus referencias ya están calificadas: se verifica en f5-d5-a2-authorization.test.mjs),
-- y se cierra la escritura directa de `authenticated` sobre public.daily_logs. Revierte para ESTA función la decisión «invoker» de 002B6.C.3.A (requiere decisión explícita, ya autorizada como candidata).
-- La RPC valida auth.uid(), rol ATHLETE activo, el ámbito de la fila y de las fotos: la identidad y el alcance ya no los impone la RLS sino la propia función.
alter function public.save_daily_discipline_checkin(jsonb) security definer;
revoke insert, update on table public.daily_logs from authenticated;
comment on function public.save_daily_discipline_checkin(jsonb) is
  'Persists the authenticated athlete check-in. SECURITY DEFINER with empty search_path: identity (auth.uid()), ATHLETE role, row scope and photo scope are enforced inside the function; direct INSERT/UPDATE on public.daily_logs is closed to authenticated (D5).';

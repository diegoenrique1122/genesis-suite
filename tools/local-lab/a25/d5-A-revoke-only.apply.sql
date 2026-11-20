-- CANDIDATO A (solo REVOKE). RESULTADO EN EL LABORATORIO: ROMPE la RPC, porque desde 20260903012045_…_002b6c3a.sql save_daily_discipline_checkin es SECURITY INVOKER (también en el remoto, comprobado en solo lectura).
-- D5 (CANDIDATO, solo laboratorio genesis-a25; NO es una migración y no se aplica en el remoto).
-- Cierra la escritura directa de `authenticated` sobre public.daily_logs: la RPC public.save_daily_discipline_checkin
-- (SECURITY DEFINER, propietaria postgres) sigue escribiendo porque su propietario conserva los privilegios.
-- Se conservan SELECT (RLS) y DELETE (la RLS solo lo permite al Super Admin). No toca athletes_profile.discipline_metrics.
-- Lo ejecuta tools/local-lab/a25/f5-d5-direct-write.test.mjs tras confirmar el destino; la reversión es d5-A-revoke-only.revert.sql.
revoke insert, update on table public.daily_logs from authenticated;

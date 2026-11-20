-- Reversión de d5-A-revoke-only.apply.sql (solo laboratorio genesis-a25): restaura INSERT y UPDATE de `authenticated`
-- sobre public.daily_logs tal como los dejó 20260824210000_genesis_telemetry_schedules_rls_002b4a.sql:391 (grant select, insert, update, delete).
grant insert, update on table public.daily_logs to authenticated;

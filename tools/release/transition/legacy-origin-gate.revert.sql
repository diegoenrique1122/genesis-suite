-- GENESIS OS · Retira el bloqueo de la interfaz antigua de Netlify (tools/release/transition/legacy-origin-gate.sql).
-- Deja el rol authenticator sin pgrst.db_pre_request (estado previo verificado en revisión y producción el 2 dic 2026) y
-- elimina el esquema genesis_transition. Idempotente. No modifica datos.
begin;
alter role authenticator reset pgrst.db_pre_request;
drop schema if exists genesis_transition cascade;
commit;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

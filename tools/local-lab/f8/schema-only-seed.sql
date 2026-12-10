-- F8 · Regresiones en el laboratorio genesis-f8. El laboratorio nace de un volcado SOLO de estructura del proyecto de revisión
-- (scripts/lab/f0-up.mjs), así que le faltan las filas que las migraciones de F6, F7.6 y D13 insertan al aplicarse (y que
-- revisión y producción sí tienen). Este archivo se antepone a cada suite DENTRO de su transacción, que se revierte siempre:
--   GENESIS_LAB=genesis-f8 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f76
--     --with-migration tools/local-lab/f8/schema-only-seed.sql
-- (igual con supabase/tests/f6). Resultado del 9 dic 2026 con F8 instalada: F6 93/93, F7.6 50/50 (F7 133/133 sin semilla).
insert into private.program_draft_settings (id) values (true) on conflict do nothing;
insert into private.meal_evidence_policy (version, received_ttl, reviewed_ttl, execute_enabled, active, note)
values ('f6-docker-72h-24h', interval '72 hours', interval '24 hours', false, true, 'semilla del laboratorio (transacción revertida)')
on conflict (version) do nothing;
insert into private.genesis_time_zone_names (name) select name from pg_catalog.pg_timezone_names on conflict do nothing;

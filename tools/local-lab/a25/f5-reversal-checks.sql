-- F5: comprobaciones de SOLO LECTURA tras una reversión. Hay dos opciones DISTINTAS y cada una tiene sus propias comprobaciones.
--   psql -At -F '|' -v mode=disabled -f f5-reversal-checks.sql   -- «desactivar»: solo se desactiva el disparador de la guarda
--   psql -At -F '|' -v mode=full     -f f5-reversal-checks.sql   -- «reversión completa»: se eliminan los objetos de la propuesta
-- Salida: (id, OK|FALLA, detalle). Ninguna comprobación modifica nada.
--
-- Opción «desactivar» (alter table public.athletes_profile disable trigger trg_guard_athlete_legacy_nutrition):
--   conserva las dos funciones y el disparador de bloqueo de athlete_programs; la guarda deja de actuar, así que las escrituras heredadas
--   vuelven a guardarse aunque el atleta tenga programa de nutrición. No borra nada y se revierte con «enable trigger».
-- Opción «reversión completa» (cuatro drop de la propuesta): elimina los dos disparadores y las dos funciones; mismo efecto sobre las
--   escrituras heredadas, y además la activación deja de tomar el bloqueo FOR SHARE. Para volver a protegerlas hay que reinstalar la propuesta.
-- En ambas, los datos ya escritos permanecen y las guardas y funciones anteriores a la propuesta no se tocan.
\if :{?mode}
\else
  \echo 'falta -v mode=disabled|full'
  \quit
\endif
with t as (
  select tgname, tgrelid::regclass::text as tbl, tgenabled::text as en from pg_catalog.pg_trigger
  where not tgisinternal and tgname in ('trg_guard_athlete_legacy_nutrition', 'trg_lock_athlete_for_program')
), f as (
  select proname from pg_catalog.pg_proc
  where pronamespace = 'private'::regnamespace and proname in ('guard_athlete_legacy_nutrition', 'lock_athlete_for_program', 'athlete_has_nutrition_program')
), checks as (
  select 'R00 modo válido' as id, :'mode' in ('disabled', 'full') as ok, :'mode' as detail
  union all
  select 'R01 guarda de autoridad anterior intacta',
         to_regprocedure('private.guard_athlete_profile_authority()') is not null
         and exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_guard_athlete_profile_authority' and tgenabled = 'O'), ''
  union all
  select 'R02 RPC de activación y RLS de athlete_programs intactas',
         to_regprocedure('public.genesis_coach_activate_athlete_program(uuid,text,text,integer,text,timestamptz)') is not null
         and (select relrowsecurity from pg_catalog.pg_class where oid = 'public.athlete_programs'::regclass), ''
  union all
  select 'R03 función de consulta de la revisión 2 ausente', not exists (select 1 from f where proname = 'athlete_has_nutrition_program'), ''
  union all
  -- Opción «desactivar»
  select 'R10 [desactivar] disparador de la guarda presente y DESACTIVADO',
         :'mode' <> 'disabled' or exists (select 1 from t where tgname = 'trg_guard_athlete_legacy_nutrition' and tbl = 'athletes_profile' and en = 'D'),
         coalesce((select 'tgenabled=' || en from t where tgname = 'trg_guard_athlete_legacy_nutrition'), 'ausente')
  union all
  select 'R11 [desactivar] disparador de bloqueo de athlete_programs sigue ACTIVO',
         :'mode' <> 'disabled' or exists (select 1 from t where tgname = 'trg_lock_athlete_for_program' and tbl = 'athlete_programs' and en = 'O'),
         coalesce((select 'tgenabled=' || en from t where tgname = 'trg_lock_athlete_for_program'), 'ausente')
  union all
  select 'R12 [desactivar] las dos funciones se conservan',
         :'mode' <> 'disabled' or (select count(*) from f where proname in ('guard_athlete_legacy_nutrition', 'lock_athlete_for_program')) = 2, ''
  union all
  -- Opción «reversión completa»
  select 'R20 [completa] ningún disparador de la propuesta', :'mode' <> 'full' or not exists (select 1 from t), (select count(*)::text from t)
  union all
  select 'R21 [completa] ninguna función de la propuesta', :'mode' <> 'full' or not exists (select 1 from f), (select count(*)::text from f)
)
select id, case when ok then 'OK' else 'FALLA' end, coalesce(detail, '') from checks order by id;

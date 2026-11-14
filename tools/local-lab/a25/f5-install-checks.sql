-- F5: comprobaciones de SOLO LECTURA tras instalar la propuesta (laboratorio o entorno de revisión). No modifica nada.
-- Salida: una fila por comprobación con (id, ok, detalle). Ejecutar con un rol que pueda leer el catálogo.
-- psql -At -F '|' -f f5-install-checks.sql
with fn as (
  select p.oid, p.proname, p.prosecdef, p.proconfig, p.proowner, p.proacl,
         pg_catalog.pg_get_userbyid(p.proowner) as owner_name
  from pg_catalog.pg_proc p
  where p.pronamespace = 'private'::regnamespace
    and p.proname in ('guard_athlete_legacy_nutrition', 'lock_athlete_for_program')
), own as (
  select fn.proname, fn.owner_name, r.rolsuper, r.rolbypassrls
  from fn join pg_catalog.pg_roles r on r.oid = fn.proowner
), tbl as (
  select c.oid, c.relname, c.relowner, c.relforcerowsecurity, c.relrowsecurity
  from pg_catalog.pg_class c
  where c.oid in ('public.athletes_profile'::regclass, 'public.athlete_programs'::regclass)
), roles_to_check as (
  select unnest(array['anon', 'authenticated', 'service_role', 'authenticator']) as rolname
), checks as (
  select 'C00 funciones presentes' as id,
         (select count(*) from fn) = 2 as ok,
         (select string_agg(proname, ',' order by proname) from fn) as detail
  union all
  select 'C01 sin función de consulta de la revisión 2',
         to_regprocedure('private.athlete_has_nutrition_program(uuid)') is null, ''
  union all
  select 'C02 SECURITY DEFINER y search_path vacío (' || proname || ')',
         prosecdef and coalesce(proconfig @> array['search_path=""'], false), 'proconfig=' || coalesce(proconfig::text, 'null')
  from fn
  union all
  -- Propietario efectivo frente a RLS: superusuario, BYPASSRLS, o propietario de la tabla sin FORCE ROW LEVEL SECURITY.
  select 'C03 propietario ' || own.owner_name || ' ignora RLS sobre ' || tbl.relname || ' (' || own.proname || ')',
         own.rolsuper or own.rolbypassrls or (tbl.relowner = (select proowner from fn where fn.proname = own.proname) and not tbl.relforcerowsecurity),
         'super=' || own.rolsuper || ' bypassrls=' || own.rolbypassrls || ' forcerls=' || tbl.relforcerowsecurity
  from own cross join tbl
  union all
  -- La guarda necesita leer athlete_programs; el bloqueo necesita SELECT y un privilegio de escritura sobre athletes_profile (FOR SHARE).
  select 'C04 propietario puede leer athlete_programs (guarda)',
         bool_and(has_table_privilege(owner_name, 'public.athlete_programs', 'SELECT')), string_agg(owner_name, ',')
  from own where proname = 'guard_athlete_legacy_nutrition'
  union all
  select 'C05 propietario puede FOR SHARE en athletes_profile (bloqueo)',
         bool_and(has_table_privilege(owner_name, 'public.athletes_profile', 'SELECT')
                  and (has_table_privilege(owner_name, 'public.athletes_profile', 'UPDATE')
                       or has_table_privilege(owner_name, 'public.athletes_profile', 'DELETE'))), string_agg(owner_name, ',')
  from own where proname = 'lock_athlete_for_program'
  union all
  -- EXECUTE: nadie salvo el propietario (ni PUBLIC, ni anon, ni authenticated, ni service_role, ni authenticator).
  select 'C06 EXECUTE ' || fn.proname || ' denegado a ' || r.rolname,
         not has_function_privilege(r.rolname, fn.oid, 'EXECUTE'), ''
  from fn cross join roles_to_check r
  where exists (select 1 from pg_catalog.pg_roles x where x.rolname = r.rolname)
  union all
  select 'C07 EXECUTE ' || fn.proname || ' sin concesión a PUBLIC',
         not exists (select 1 from aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a where a.grantee = 0), ''
  from fn
  union all
  select 'C08 trigger ' || t.tgname || ' activo (' || t.tgrelid::regclass || ')',
         t.tgenabled = 'O', 'tgenabled=' || t.tgenabled::text
  from pg_catalog.pg_trigger t
  where not t.tgisinternal and t.tgname in ('trg_guard_athlete_legacy_nutrition', 'trg_lock_athlete_for_program')
  union all
  select 'C09 triggers enlazados a su función y tabla',
         (select count(*) from pg_catalog.pg_trigger t join fn on fn.oid = t.tgfoid
           where not t.tgisinternal
             and ((t.tgname = 'trg_guard_athlete_legacy_nutrition' and t.tgrelid = 'public.athletes_profile'::regclass and fn.proname = 'guard_athlete_legacy_nutrition')
               or (t.tgname = 'trg_lock_athlete_for_program' and t.tgrelid = 'public.athlete_programs'::regclass and fn.proname = 'lock_athlete_for_program'))) = 2, ''
  union all
  select 'C10 guarda de autoridad existente intacta',
         to_regprocedure('private.guard_athlete_profile_authority()') is not null
         and exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_guard_athlete_profile_authority' and tgenabled = 'O'), ''
  union all
  select 'C11 RLS activa en athlete_programs y ninguna política de escritura (insert/update/delete/all)',
         (select relrowsecurity from tbl where relname = 'athlete_programs')
         and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'athlete_programs' and cmd <> 'SELECT'),
         (select coalesce(string_agg(policyname || ':' || cmd, ','), 'solo lectura') from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'athlete_programs')
  union all
  select 'C12 guarda con rechazo de aislamiento (revisión 4 o posterior)',
         coalesce((select prosrc like '%GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED%' from pg_catalog.pg_proc where oid = to_regprocedure('private.guard_athlete_legacy_nutrition()')), false), ''
  union all
  -- Informativa: privilegios de tabla de escritura sobre athlete_programs (la RLS sin política de escritura es lo que los bloquea).
  select 'C13 informativa: privilegios de escritura de authenticated/anon sobre athlete_programs', true,
         'authenticated insert=' || has_table_privilege('authenticated', 'public.athlete_programs', 'INSERT') || ' update=' || has_table_privilege('authenticated', 'public.athlete_programs', 'UPDATE')
         || '; anon insert=' || has_table_privilege('anon', 'public.athlete_programs', 'INSERT') || ' update=' || has_table_privilege('anon', 'public.athlete_programs', 'UPDATE')
)
select id, case when id like 'C13%' then 'INFO' when ok then 'OK' else 'FALLA' end, coalesce(detail, '') from checks order by id;

-- F5: huella de CATÁLOGO de solo lectura (sin leer datos de usuarios). Sirve para comparar el laboratorio
-- con el proyecto remoto sobre lo que la propuesta usa. Se ejecuta igual en ambos; no modifica nada.
-- Salida: sección|clave|valor (los cuerpos y las definiciones se reducen a un hash corto de 8 caracteres).
-- No demuestra equivalencia total del esquema: solo cubre lo listado aquí (ver docs/GENESIS_F5_ALIGNMENT.md).
with tbls as (
  select c.oid, c.relname, pg_catalog.pg_get_userbyid(c.relowner) as owner, c.relrowsecurity, c.relforcerowsecurity, c.relkind
  from pg_catalog.pg_class c
  where c.oid in ('public.athletes_profile'::regclass, 'public.athlete_programs'::regclass)
), rls as (
  select unnest(array['anon', 'authenticated', 'service_role', 'authenticator', 'postgres']) as r
), out as (
  select 'T' as s, relname::text as k,
         'owner=' || owner || ' rls=' || relrowsecurity::text || ' force=' || relforcerowsecurity::text || ' kind=' || relkind::text as v from tbls
  union all
  -- privilegios efectivos de tabla (S select, I insert, U update, D delete, T truncate, R references, G trigger)
  select 'G', t.relname || ' ' || rls.r,
         (case when has_table_privilege(rls.r, t.oid, 'SELECT') then 'S' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'INSERT') then 'I' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'UPDATE') then 'U' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'DELETE') then 'D' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'TRUNCATE') then 'T' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'REFERENCES') then 'R' else '-' end)
      || (case when has_table_privilege(rls.r, t.oid, 'TRIGGER') then 'G' else '-' end)
  from tbls t cross join rls
  union all
  -- columnas con UPDATE efectivo por rol (cuenta y hash de la lista)
  select 'GC', t.relname || ' ' || rls.r || ' update-cols',
         count(*) filter (where has_column_privilege(rls.r, t.oid, a.attname, 'UPDATE'))::text || ' of ' || count(*)::text
         || ' h=' || left(md5(coalesce(string_agg(a.attname, ',' order by a.attname) filter (where has_column_privilege(rls.r, t.oid, a.attname, 'UPDATE')), '')), 8)
  from tbls t cross join rls
  join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  group by t.relname, rls.r
  union all
  -- columnas (nombre, tipo, nulabilidad, valor por defecto)
  select 'C', t.relname, count(*)::text || ' cols h=' || left(md5(string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text
         || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attname)), 8)
  from tbls t join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  group by t.relname
  union all
  -- restricciones
  select 'K', t.relname || ' ' || co.conname, co.contype::text || ' h=' || left(md5(pg_get_constraintdef(co.oid)), 8)
  from tbls t join pg_catalog.pg_constraint co on co.conrelid = t.oid
  union all
  -- políticas RLS
  select 'P', t.relname || ' ' || p.polname,
         p.polcmd::text || ' permissive=' || p.polpermissive::text
         || ' roles=' || coalesce((select string_agg(case when x = 0 then 'PUBLIC' else pg_get_userbyid(x) end, ',' order by x) from unnest(p.polroles) x), '')
         || ' q=' || left(md5(coalesce(pg_get_expr(p.polqual, p.polrelid), '')), 8)
         || ' wc=' || left(md5(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')), 8)
  from tbls t join pg_catalog.pg_policy p on p.polrelid = t.oid
  union all
  -- triggers (excluye los de la propuesta, que se comparan aparte)
  select 'R', t.relname || ' ' || tg.tgname, 'enabled=' || tg.tgenabled::text
  from tbls t join pg_catalog.pg_trigger tg on tg.tgrelid = t.oid
  where not tg.tgisinternal and tg.tgname not in ('trg_guard_athlete_legacy_nutrition', 'trg_lock_athlete_for_program')
  union all
  -- atributos y configuración de los roles
  select 'ROL', r.rolname::text,
         'super=' || r.rolsuper::text || ' bypassrls=' || r.rolbypassrls::text || ' createrole=' || r.rolcreaterole::text || ' login=' || r.rolcanlogin::text
         || ' cfg=' || coalesce((select string_agg(c, ';' order by c) from unnest(r.rolconfig) c), '-')
  from pg_catalog.pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'authenticator', 'postgres')
  union all
  -- USAGE de esquema
  select 'ESQ', n.nspname::text || ' ' || rls.r,
         (case when has_schema_privilege(rls.r, n.oid, 'USAGE') then 'U' else '-' end) || (case when has_schema_privilege(rls.r, n.oid, 'CREATE') then 'C' else '-' end)
  from pg_catalog.pg_namespace n cross join rls where n.nspname in ('public', 'private')
  union all
  -- funciones de public y private (excluye las dos de la propuesta)
  select 'F', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
         'owner=' || pg_get_userbyid(p.proowner) || ' secdef=' || p.prosecdef::text
         || ' cfg=' || coalesce(p.proconfig::text, '-')
         || ' acl=' || left(md5(coalesce((select string_agg(case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end || ':' || a.privilege_type, ',' order by a.grantee, a.privilege_type)
                         from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a), '')), 8)
         || ' src=' || left(md5(p.prosrc), 8)
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f'
    and not (n.nspname = 'private' and p.proname in ('guard_athlete_legacy_nutrition', 'lock_athlete_for_program'))
)
select s || '|' || k || '|' || v from out order by s, k;

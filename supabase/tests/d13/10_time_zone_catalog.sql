-- GENESIS D13 · Catálogo propio de nombres de zona horaria (20261204031242_genesis_time_zone_catalog_d13).
--   GENESIS_LAB=genesis-f4 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/d13 \
--     --with-migration supabase/migrations/20261204031242_genesis_time_zone_catalog_d13.sql
-- Arnés de F0: cuentas f0-*@example.test en UNA transacción que siempre se revierte (también la migración).
-- Comprueba que la validación nueva es la MISMA regla de F3, que la resolución de zona de F3 y de la bandeja F4 conserva el
-- orden de fuentes y el respaldo UTC, cómo se comporta ante una actualización de tzdata y que nada nuevo queda expuesto.

create temp table d13_live on commit drop as select tz.name from pg_catalog.pg_timezone_names tz;
create function pg_temp.d13_rule(p_zone text) returns boolean language sql stable as $$
  select p_zone is not null and pg_catalog.length(p_zone) between 1 and 100 and p_zone in (select l.name from d13_live l);
$$;

-- T.1 · La copia es exactamente pg_timezone_names.
select pg_temp.f0_record('T.1', 'La copia private.genesis_time_zone_names es exactamente pg_timezone_names (mismos nombres, sin extras)',
  not exists (select name from d13_live except select name from private.genesis_time_zone_names)
  and not exists (select name from private.genesis_time_zone_names except select name from d13_live)
  and (select count(*) from private.genesis_time_zone_names) = (select count(*) from d13_live),
  (select count(*) from private.genesis_time_zone_names)::text || ' / ' || (select count(*) from d13_live)::text);

-- T.2 · Misma regla que F3 para todos los nombres y casos límite (nueva función y la de F3 reescrita).
select pg_temp.f0_record('T.2', 'genesis_time_zone_valid y genesis_discipline_zone_valid = regla de F3 en todos los nombres y en casos límite',
  not exists (
    select 1 from (select name as z from d13_live union all select x from unnest(array[null, '', ' ', 'UTC', 'utc', 'Etc/UTC', 'GMT',
      'America/Bogota', 'america/bogota', 'AMERICA/BOGOTA', 'Europe/Madrid', 'EST5EDT', 'UTC+5', '+05:00', 'PST', 'posixrules',
      'localtime', 'No/Existe', 'America/Bogota ', repeat('A', 101)]) x) t
    where private.genesis_time_zone_valid(t.z) is distinct from pg_temp.d13_rule(t.z)
       or private.genesis_discipline_zone_valid(t.z) is distinct from pg_temp.d13_rule(t.z)),
  null);

-- Fixtures: coach Élite, un atleta con calendario (Bogotá), otro sin fuentes y otro con un registro F3 de zona inválida.
create temp table d13_fx (k text primary key, v uuid) on commit drop;
insert into d13_fx values ('coach', pg_temp.f0_coach('ELITE', 'd13c'));
insert into d13_fx values ('a_sched', pg_temp.f0_athlete((select v from d13_fx where k = 'coach'), 'ELITE', 'd13s'));
insert into d13_fx values ('a_none', pg_temp.f0_athlete((select v from d13_fx where k = 'coach'), 'ELITE', 'd13n'));
insert into d13_fx values ('a_bad', pg_temp.f0_athlete((select v from d13_fx where k = 'coach'), 'ELITE', 'd13b'));
insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
values ((select v from d13_fx where k = 'a_sched'), current_date - 7, 'America/Bogota', '{1,2,3,4,5}', '{6,7}',
  (select v from d13_fx where k = 'coach'), 'COACH');
select pg_temp.f0_daily_log_fixture(pg_temp.f0_athlete_uid((select v from d13_fx where k = 'a_bad')), current_date - 1,
  jsonb_build_object('schema_version', 5, 'time_zone', 'Mars/Olympus', 'local_date', current_date - 1, 'revision', 1));

-- T.3 · Orden de fuentes de F3 (calendario antes que dispositivo; dispositivo solo sin otra fuente; inválidas ignoradas).
select pg_temp.f0_record('T.3', 'F3 · zona: calendario > dispositivo; sin fuentes → dispositivo válido; zona inválida (registro o dispositivo) → ignorada',
  private.genesis_discipline_zone((select v from d13_fx where k = 'a_sched'), null, 'Europe/Madrid')
      = '{"zone": "America/Bogota", "source": "TRAINING_SCHEDULE"}'::jsonb
  and private.genesis_discipline_zone((select v from d13_fx where k = 'a_none'), null, 'Europe/Madrid')
      = '{"zone": "Europe/Madrid", "source": "DEVICE"}'::jsonb
  and private.genesis_discipline_zone((select v from d13_fx where k = 'a_none'), null, 'europe/madrid')
      = '{"zone": null, "source": "UNKNOWN"}'::jsonb
  and private.genesis_discipline_zone((select v from d13_fx where k = 'a_bad'), current_date - 1, 'UTC')
      = '{"zone": "UTC", "source": "DEVICE"}'::jsonb,
  concat_ws(' | ', private.genesis_discipline_zone((select v from d13_fx where k = 'a_sched'), null, 'Europe/Madrid')::text,
    private.genesis_discipline_zone((select v from d13_fx where k = 'a_none'), null, 'europe/madrid')::text,
    private.genesis_discipline_zone((select v from d13_fx where k = 'a_bad'), current_date - 1, 'UTC')::text));

-- T.4 · Bandeja F4: misma zona por atleta y respaldo UTC (zona inválida en el registro, sin otras fuentes).
select pg_temp.f0_record('T.4', 'F4 · zonas: calendario → America/Bogota; sin fuentes → UTC; registro con zona inválida → UTC; una fila por atleta',
  (select string_agg(z.zone, ',' order by fx.k) from private.genesis_triage_zones(array(select v from d13_fx where k like 'a_%')) z
     join d13_fx fx on fx.v = z.athlete_id) = 'UTC,UTC,America/Bogota'
  and (select count(*) from private.genesis_triage_zones(array(select v from d13_fx where k like 'a_%'))) = 3
  and private.genesis_triage_zone((select v from d13_fx where k = 'a_sched')) = 'America/Bogota',
  (select string_agg(fx.k || '=' || z.zone, ',' order by fx.k) from private.genesis_triage_zones(array(select v from d13_fx where k like 'a_%')) z
     join d13_fx fx on fx.v = z.athlete_id));

-- T.5 · La bandeja y Disciplina siguen funcionando por el RPC real como coach y atleta (sesión authenticated).
select pg_temp.f0_expect('T.5a', 'Bandeja del coach (READ) por el RPC con la sesión del coach',
  pg_temp.f0_as((select v from d13_fx where k = 'coach'), $q$select (public.genesis_coach_triage('READ', '{}') ->> 'ok')$q$), '^OK:true$');
select pg_temp.f0_expect('T.5b', 'Disciplina del atleta (READ) devuelve la zona del calendario',
  pg_temp.f0_as(pg_temp.f0_athlete_uid((select v from d13_fx where k = 'a_sched')),
    $q$select public.genesis_discipline('READ', null, null, '{}') ->> 'time_zone'$q$), '^OK:America/Bogota$');
select pg_temp.f0_expect('T.5c', 'Recordatorios del atleta (READ) por el RPC',
  pg_temp.f0_as(pg_temp.f0_athlete_uid((select v from d13_fx where k = 'a_sched')),
    $q$select (public.genesis_athlete_reminders('READ', '{}') is not null)::text$q$), '^OK:true$');

-- T.6 · tzdata añade una zona que aún no está en la copia: sigue siendo válida (respaldo a la vista) y el refresco la añade.
-- El refresco va en su propia sentencia: una sentencia no ve los cambios que hace una función volátil llamada desde ella.
delete from private.genesis_time_zone_names where name = 'America/Bogota';
create temp table d13_refresh (step text primary key, out jsonb, valid_before boolean, zone_before text) on commit drop;
insert into d13_refresh select 'add', null, private.genesis_time_zone_valid('America/Bogota'),
  private.genesis_triage_zone((select v from d13_fx where k = 'a_sched'));
update d13_refresh set out = private.genesis_time_zone_names_refresh() where step = 'add';
select pg_temp.f0_record('T.6', 'Zona presente en pg_timezone_names pero ausente de la copia: válida igualmente; el refresco la añade (added = 1)',
  r.valid_before and r.zone_before = 'America/Bogota' and (r.out ->> 'added')::integer = 1 and (r.out ->> 'removed')::integer = 0
  and exists (select 1 from private.genesis_time_zone_names where name = 'America/Bogota'), r.out::text)
from d13_refresh r where r.step = 'add';

-- T.7 · Nombre que ya no existe en tzdata pero sigue en la copia: el refresco lo retira (la copia vuelve a ser exacta).
insert into private.genesis_time_zone_names (name) values ('Mars/Olympus');
insert into d13_refresh select 'remove', null, private.genesis_time_zone_valid('Mars/Olympus'), null;
update d13_refresh set out = private.genesis_time_zone_names_refresh() where step = 'remove';
select pg_temp.f0_record('T.7', 'Nombre retirado de tzdata y aún en la copia: válido mientras está en la copia; el refresco lo retira (removed = 1) y deja de serlo',
  r.valid_before and (r.out ->> 'removed')::integer = 1 and (r.out ->> 'added')::integer = 0
  and not private.genesis_time_zone_valid('Mars/Olympus')
  and not exists (select name from d13_live except select name from private.genesis_time_zone_names)
  and not exists (select name from private.genesis_time_zone_names except select name from d13_live), r.out::text)
from d13_refresh r where r.step = 'remove';

-- T.8 · Nada nuevo expuesto: ni la copia ni las funciones privadas para anon/authenticated (ni el refresco para service_role).
select pg_temp.f0_record('T.8', 'Permisos: copia y funciones nuevas inaccesibles para anon y authenticated; refresco tampoco para service_role; RLS activa',
  not has_table_privilege('authenticated', 'private.genesis_time_zone_names', 'select')
  and not has_table_privilege('anon', 'private.genesis_time_zone_names', 'select')
  and not has_table_privilege('service_role', 'private.genesis_time_zone_names', 'select')
  and not has_function_privilege('authenticated', 'private.genesis_time_zone_valid(text)', 'execute')
  and not has_function_privilege('anon', 'private.genesis_time_zone_valid(text)', 'execute')
  and not has_function_privilege('authenticated', 'private.genesis_time_zone_names_refresh()', 'execute')
  and not has_function_privilege('service_role', 'private.genesis_time_zone_names_refresh()', 'execute')
  and not has_function_privilege('authenticated', 'private.genesis_discipline_zone_valid(text)', 'execute')
  and not has_function_privilege('authenticated', 'private.genesis_triage_zones(uuid[])', 'execute')
  and (select relrowsecurity from pg_class where oid = 'private.genesis_time_zone_names'::regclass), null);
select pg_temp.f0_expect('T.8b', 'Un atleta no puede leer la copia directamente',
  pg_temp.f0_as(pg_temp.f0_athlete_uid((select v from d13_fx where k = 'a_sched')),
    $q$select count(*)::text from private.genesis_time_zone_names$q$), '^ERR:42501');

-- T.9 · Las RPC ya no recorren pg_timezone_names cuando las zonas son válidas (sin enumeración en el camino habitual).
select pg_temp.f0_record('T.9', 'Cuerpos: genesis_triage_zones y genesis_discipline_zone_valid ya no citan pg_timezone_names (solo la validación de respaldo)',
  pg_get_functiondef('private.genesis_triage_zones(uuid[])'::regprocedure) not like '%pg_timezone_names%'
  and pg_get_functiondef('private.genesis_discipline_zone_valid(text)'::regprocedure) not like '%pg_timezone_names%'
  and pg_get_functiondef('private.genesis_time_zone_valid(text)'::regprocedure) like '%genesis_time_zone_names n where n.name = p_zone%', null);

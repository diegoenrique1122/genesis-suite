-- GENESIS F0 · arnés SQL común (lo antepone scripts/lab/f0-sql.mjs a cada suite).
--
-- Contrato de aislamiento: cada suite se ejecuta como UNA sola transacción (psql -1 en Docker local; consulta única
-- en el proyecto de revisión) y termina SIEMPRE con una excepción intencional que transporta los resultados en
-- base64. Esa excepción revierte todo: cuentas, perfiles, programas y registros ficticios no llegan a persistir.
-- Las cuentas usan el dominio reservado example.test y el prefijo f0-, y el ejecutor comprueba después que no quedó
-- ninguna. No se leen ni modifican datos existentes: solo se crean filas nuevas dentro de la transacción.

set local statement_timeout = '170s';
set local lock_timeout = '5s';

create temp table f0_results (
  seq serial primary key,
  id text not null,
  description text not null,
  ok boolean not null,
  detail text
);

-- Registra un resultado.
create function pg_temp.f0_record(p_id text, p_description text, p_ok boolean, p_detail text default null)
returns void
language sql
as $$
  insert into f0_results (id, description, ok, detail)
  values (p_id, p_description, coalesce(p_ok, false), p_detail);
$$;

-- Cuenta Auth ficticia: el disparador de alta real crea users_master y el perfil (COACH o ATHLETE).
create function pg_temp.f0_user(p_type text, p_tag text)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    'f0-' || lower(p_tag) || '-' || left(v_id::text, 8) || '@example.test', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('genesis_registration_type', p_type, 'full_name', 'F0 ' || p_tag),
    now(), now()
  );
  update public.users_master set account_status = 'ACTIVE' where id = v_id;
  -- La RLS exige un session_id del JWT que exista en auth.sessions (private.genesis_requester_active).
  insert into auth.sessions (id, user_id, created_at, updated_at, aal)
  values (gen_random_uuid(), v_id, now(), now(), 'aal1');
  return v_id;
end;
$$;

-- Coach activo con un plan B2B. Devuelve el id de usuario.
create function pg_temp.f0_coach(p_plan text, p_tag text)
returns uuid
language plpgsql
as $$
declare
  v_uid uuid;
begin
  v_uid := pg_temp.f0_user('COACH', p_tag);
  update public.coaches_profile set b2b_plan = p_plan where user_id = v_uid;
  return v_uid;
end;
$$;

create function pg_temp.f0_coach_pid(p_uid uuid)
returns uuid
language sql
volatile
as $$
  select id from public.coaches_profile where user_id = p_uid;
$$;

-- Super Admin activo (cuenta de alta como coach elevada a SUPER_ADMIN, como en la plataforma).
create function pg_temp.f0_super_admin(p_tag text)
returns uuid
language plpgsql
as $$
declare
  v_uid uuid;
begin
  v_uid := pg_temp.f0_user('COACH', p_tag);
  update public.users_master set role = 'SUPER_ADMIN' where id = v_uid;
  return v_uid;
end;
$$;

-- Atleta con el alta completada y asignado a un coach. Devuelve el id del perfil de atleta.
create function pg_temp.f0_athlete(p_coach_uid uuid, p_plan text, p_tag text, p_gender text default 'MALE')
returns uuid
language plpgsql
as $$
declare
  v_uid uuid;
  v_pid uuid;
begin
  v_uid := pg_temp.f0_user('ATHLETE', p_tag);
  -- Valores del dominio real (validate_athlete_domain_authority): género y objetivo en español, medidas en rango.
  update public.athletes_profile
  set coach_id = pg_temp.f0_coach_pid(p_coach_uid),
      b2c_plan = p_plan,
      is_onboarded = true,
      legal_accepted = true,
      full_name = 'F0 ' || p_tag,
      gender = case when upper(p_gender) in ('FEMALE', 'FEMENINO') then 'Femenino' else 'Masculino' end,
      age = 30,
      weight = 70,
      height = 175,
      goal = 'Recomposición'
  where user_id = v_uid
  returning id into v_pid;
  return v_pid;
end;
$$;

create function pg_temp.f0_athlete_uid(p_athlete uuid)
returns uuid
language sql
volatile
as $$
  select user_id from public.athletes_profile where id = p_athlete;
$$;

-- Programa que ocupa plaza (ACTIVE, vigente 4 semanas) insertado como fixture.
create function pg_temp.f0_seat(p_athlete uuid, p_tier text default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into public.athlete_programs (
    athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status
  )
  select ap.id, ap.coach_id, coalesce(p_tier, ap.b2c_plan),
         case when coalesce(p_tier, ap.b2c_plan) = 'IGNICION' then 'TRAINING' else 'BOTH' end,
         4, 'WEEK', now() - interval '1 day', now() + interval '27 days', 'ACTIVE'
  from public.athletes_profile ap
  where ap.id = p_athlete
  returning id into v_id;
  return v_id;
end;
$$;

-- n atletas con plaza ocupada para un coach.
create function pg_temp.f0_fill(p_coach_uid uuid, p_plan text, p_count integer, p_tag text)
returns integer
language plpgsql
as $$
declare
  i integer;
begin
  for i in 1..p_count loop
    perform pg_temp.f0_seat(pg_temp.f0_athlete(p_coach_uid, p_plan, p_tag || '-' || i));
  end loop;
  return p_count;
end;
$$;

-- Ejecuta SQL como un usuario autenticado (rol authenticated + JWT con sub). Devuelve 'OK:<texto>' o 'ERR:<sqlstate>:<mensaje>'.
-- p_uid nulo = sesión autenticada sin identidad.
create function pg_temp.f0_as(p_uid uuid, p_sql text)
returns text
language plpgsql
as $$
declare
  v_out text;
  v_session uuid;
begin
  select s.id into v_session from auth.sessions s where s.user_id = p_uid order by s.created_at limit 1;
  perform set_config('request.jwt.claims',
    case when p_uid is null then ''
         else json_build_object('sub', p_uid::text, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_session::text)::text end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute 'set local role authenticated';
  begin
    execute p_sql into v_out;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    return 'OK:' || coalesce(v_out, '');
  exception when others then
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    return 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
end;
$$;

-- Sesión Auth ficticia de un usuario (la usa la frontera del atleta: genesis_actor_session_is_valid).
create function pg_temp.f0_session(p_uid uuid)
returns uuid
language sql
volatile
as $$
  select s.id from auth.sessions s where s.user_id = p_uid order by s.created_at limit 1;
$$;

-- Ejecuta SQL como service_role, igual que la Edge Function genesis-athlete-boundary. Devuelve 'OK:…' o 'ERR:…'.
create function pg_temp.f0_as_service(p_sql text)
returns text
language plpgsql
as $$
declare
  v_out text;
begin
  execute 'set local role service_role';
  begin
    execute p_sql into v_out;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    return 'OK:' || coalesce(v_out, '');
  exception when others then
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    return 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
end;
$$;

-- Afirmaciones compactas sobre la salida de f0_as.
create function pg_temp.f0_expect(p_id text, p_description text, p_out text, p_pattern text)
returns boolean
language plpgsql
as $$
declare
  v_ok boolean := coalesce(p_out ~ p_pattern, false);
begin
  perform pg_temp.f0_record(p_id, p_description, v_ok, left(p_out, 300));
  return v_ok;
end;
$$;

-- Payload mínimo de borrador nutricional (mismo formato que las pruebas A2.2/A2.3). Empieza ayer: «hoy» en UTC
-- puede ser todavía ayer en la zona del atleta y la versión quedaría programada (VERSION_SCHEDULED).
create function pg_temp.f0_nutrition_payload(p_title text)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'title', p_title, 'time_zone', 'America/New_York', 'starts_on', current_date - 1,
    'target_calories_kcal', 2000, 'target_protein_g', 120, 'target_carbs_g', 240, 'target_fat_g', 60,
    'meals', jsonb_build_array(jsonb_build_object(
      'day_type', 'EVERY_DAY', 'meal_number', 1, 'title', 'F0 meal',
      'items', jsonb_build_array(jsonb_build_object('position', 1, 'food_name', 'F0 food', 'quantity', 100, 'quantity_unit', 'G'))
    ))
  );
$$;

-- F3.1 · ¿Está retirado el camino antiguo de escritura de Disciplina? Las suites comprueban el contrato VIGENTE del catálogo:
-- con F3.1, el camino antiguo debe rechazarse y la misma garantía se comprueba por public.genesis_discipline.
create function pg_temp.f0_discipline_legacy_retired()
returns boolean
language sql
stable
as $$
  select coalesce(obj_description(to_regprocedure('public.save_daily_discipline_checkin(jsonb)'), 'pg_proc'), '') like 'F3.1%';
$$;

-- Registro diario ya existente como fixture (p. ej., para probar quién lo lee). Con F3.1 solo el RPC de F3 escribe el
-- registro diario; un fixture lo crea como mantenimiento explícito, con la marca que exige la guarda (sin efecto antes de F3).
create function pg_temp.f0_daily_log_fixture(p_uid uuid, p_date date, p_payload jsonb)
returns void
language plpgsql
as $$
begin
  perform set_config('genesis.discipline_writer', 'f3', true);
  insert into public.daily_logs (user_id, log_date, habits_data) values (p_uid, p_date, p_payload);
  perform set_config('genesis.discipline_writer', '', true);
end;
$$;

-- Escritura de Disciplina por la vía vigente (F3) con petición nueva.
create function pg_temp.f0_discipline(p_uid uuid, p_action text, p_date date, p_payload jsonb)
returns text
language sql
as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_discipline(%L, null, %L::date, %L::jsonb)::text', p_action, p_date,
    p_payload || jsonb_build_object('request_id', gen_random_uuid())));
$$;

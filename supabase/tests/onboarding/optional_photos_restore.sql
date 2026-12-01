-- GENESIS · Prueba de la corrección del alta con fotos opcionales (autocontenida).
-- Se ejecuta DESPUÉS de la migración, en la misma transacción, y termina SIEMPRE con una excepción intencional que lleva
-- los resultados en base64 (marcadores F0_RESULTS_BEGIN/END): nada persiste. Cuentas ficticias f0-alta-*@example.test.
-- Usa la ruta real del alta: la frontera del atleta (genesis_athlete_complete_onboarding) como service_role.

set local statement_timeout = '120s';

create temp table t_results (seq serial, id text, description text, ok boolean, detail text);

create function pg_temp.t_user(p_type text, p_tag text)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    'f0-alta-' || p_tag || '-' || left(v_id::text, 8) || '@example.test', now(), '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('genesis_registration_type', p_type, 'full_name', 'F0 alta ' || p_tag), now(), now());
  update public.users_master set account_status = 'ACTIVE' where id = v_id;
  insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), v_id, now(), now(), 'aal1');
  return v_id;
end;
$$;

create function pg_temp.t_onboard(p_user uuid, p_code text, p_front text, p_side text, p_back text)
returns text
language plpgsql
as $$
declare
  v_out text;
  v_session uuid := (select s.id from auth.sessions s where s.user_id = p_user limit 1);
begin
  execute 'set local role service_role';
  begin
    select (public.genesis_athlete_complete_onboarding(p_user, v_session, p_code, 'F0 Alta', 30, 70, 175, 'Masculino',
      'Recomposición', null, p_front, p_side, p_back, true) ->> 'athlete_plan') into v_out;
    execute 'reset role';
    return 'OK:' || coalesce(v_out, '');
  exception when others then
    execute 'reset role';
    return 'ERR:' || sqlerrm;
  end;
end;
$$;

do $t$
declare
  coach uuid; code text := 'F0ALTA' || left(replace(gen_random_uuid()::text, '-', ''), 8);
  a0 uuid; a1 uuid; a3 uuid; bad uuid; missing uuid;
  p0 uuid; p1 uuid; p3 uuid; pbad uuid; pmissing uuid;
  out text; def text;
  rec record;
begin
  coach := pg_temp.t_user('COACH', 'coach');
  update public.coaches_profile set b2b_plan = 'IGNICION', invite_code_ignicion = code where user_id = coach;
  a0 := pg_temp.t_user('ATHLETE', 'a0'); p0 := (select id from public.athletes_profile where user_id = a0);
  a1 := pg_temp.t_user('ATHLETE', 'a1'); p1 := (select id from public.athletes_profile where user_id = a1);
  a3 := pg_temp.t_user('ATHLETE', 'a3'); p3 := (select id from public.athletes_profile where user_id = a3);
  bad := pg_temp.t_user('ATHLETE', 'bad'); pbad := (select id from public.athletes_profile where user_id = bad);
  missing := pg_temp.t_user('ATHLETE', 'missing'); pmissing := (select id from public.athletes_profile where user_id = missing);
  insert into storage.objects (bucket_id, name) values
    ('athlete_evidence', p1 || '/week_0/front/f0.webp'),
    ('athlete_evidence', p3 || '/week_0/front/f0.webp'),
    ('athlete_evidence', p3 || '/week_0/side/f0.webp'),
    ('athlete_evidence', p3 || '/week_0/back/f0.webp');

  def := pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure);
  insert into t_results (id, description, ok) values ('P.1', 'El servidor ya no exige las 3 fotos', position('THREE_PHOTOS_REQUIRED' in def) = 0);

  out := pg_temp.t_onboard(a0, code, null, null, null);
  insert into t_results (id, description, ok, detail) values ('P.2', 'Alta sin fotos completada', out = 'OK:IGNICION', out);
  out := pg_temp.t_onboard(a1, code, p1 || '/week_0/front/f0.webp', null, null);
  insert into t_results (id, description, ok, detail) values ('P.3', 'Alta con 1 foto propia completada', out = 'OK:IGNICION', out);
  out := pg_temp.t_onboard(a3, code, p3 || '/week_0/front/f0.webp', p3 || '/week_0/side/f0.webp', p3 || '/week_0/back/f0.webp');
  insert into t_results (id, description, ok, detail) values ('P.4', 'Alta con las 3 fotos completada', out = 'OK:IGNICION', out);
  out := pg_temp.t_onboard(bad, code, p3 || '/week_0/front/f0.webp', null, null);
  insert into t_results (id, description, ok, detail) values ('P.5', 'Foto de otro atleta: rechazada', out ~ 'FRONT_PHOTO_PATH_OWNERSHIP_INVALID', out);
  out := pg_temp.t_onboard(missing, code, pmissing || '/week_0/front/f0.webp', null, null);
  insert into t_results (id, description, ok, detail) values ('P.6', 'Foto declarada pero inexistente en Storage: rechazada', out ~ 'ONBOARDING_EVIDENCE_OBJECT_MISSING', out);

  select string_agg(title || ' — ' || message, ' ¦ ' order by created_at) into out
  from public.system_notifications where recipient_id = coach;
  insert into t_results (id, description, ok, detail) values ('P.7', 'Aviso al coach legible y con el número real de fotos',
    out ~ '¡Nuevo Atleta' and out !~ '[ÂÃ]' and out ~ 'Fotos iniciales registradas: 0/3' and out ~ 'Fotos iniciales registradas: 3/3', left(out, 300));
  select * into rec from public.athlete_photos where athlete_id = p0 and week_number = 0;
  insert into t_results (id, description, ok, detail) values ('P.8', 'Alta sin fotos: registro de semana 0 con peso y sin rutas inventadas',
    rec.weight_recorded = 70 and rec.front_path is null and rec.side_path is null and rec.back_path is null, coalesce(rec.weight_recorded::text, 'sin fila'));
exception when others then
  insert into t_results (id, description, ok, detail) values ('P', 'fixture de la prueba de fotos opcionales', false, sqlstate || ':' || sqlerrm);
end
$t$;

do $emit$
declare
  v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by r.seq), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\n', '')
    into v_payload from t_results r;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$emit$;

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

-- Convivencia con F0 (si está instalada) y con la invitación nominal: la corrección no debe relajar la venta por plan,
-- ni la invitación de un solo uso, ni los permisos de las funciones de alta e invitación.
do $t2$
declare
  f0 boolean := to_regprocedure('private.genesis_coach_plan_can_sell(text,text)') is not null;
  ce uuid; cpid uuid; code_elite text := 'F0ALTE' || left(replace(gen_random_uuid()::text, '-', ''), 8);
  inv_code text := 'INV-F0ALTA' || upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
  a_elite uuid; a_nominal uuid; a_email text; out text; def text; inv_status text;
  fn constant text := 'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)';
begin
  ce := pg_temp.t_user('COACH', 'coach-evo');
  update public.coaches_profile set b2b_plan = 'EVOLUCION', invite_code_elite = code_elite where user_id = ce returning id into cpid;

  -- P.9 Venta por plan sin fotos: el código Élite de un coach Evolución sigue rechazado con F0.
  a_elite := pg_temp.t_user('ATHLETE', 'elite-code');
  out := pg_temp.t_onboard(a_elite, code_elite, null, null, null);
  insert into t_results (id, description, ok, detail) values ('P.9',
    case when f0 then 'Sin fotos, el código Élite de un coach Evolución sigue rechazado (regla de F0)' else 'Sin F0 instalada: la regla de venta previa no cambia' end,
    case when f0 then out ~ 'INVALID_OR_UNAUTHORIZED_INVITE_CODE' else out = 'OK:ELITE' end, out);

  -- P.10 Invitación nominal de un solo uso, sin fotos: se acepta y queda consumida.
  a_nominal := pg_temp.t_user('ATHLETE', 'nominal');
  select email into a_email from auth.users where id = a_nominal;
  insert into public.coach_athlete_invitations (coach_id, created_by, invited_email, package_tier, code_hash, expires_at)
  values (cpid, ce, a_email, 'EVOLUCION', private.genesis_invitation_code_hash(inv_code), now() + interval '7 days');
  out := pg_temp.t_onboard(a_nominal, inv_code, null, null, null);
  select status into inv_status from public.coach_athlete_invitations where code_hash = private.genesis_invitation_code_hash(inv_code);
  insert into t_results (id, description, ok, detail) values ('P.10', 'Invitación nominal aceptada sin fotos y consumida (ACCEPTED)',
    out = 'OK:EVOLUCION' and inv_status = 'ACCEPTED', out || ' · ' || coalesce(inv_status, '—'));
  out := pg_temp.t_onboard(pg_temp.t_user('ATHLETE', 'reuse'), inv_code, null, null, null);
  insert into t_results (id, description, ok, detail) values ('P.11', 'La invitación consumida no se puede reutilizar', out ~ 'INVALID_OR_UNAUTHORIZED_INVITE_CODE', out);

  -- P.12 Permisos intactos de alta e invitaciones.
  insert into t_results (id, description, ok, detail) values ('P.12', 'Permisos sin cambios: alta solo por la frontera (service_role), invitaciones solo por sus RPC',
    not has_function_privilege('authenticated', fn, 'execute')
    and not has_function_privilege('anon', fn, 'execute')
    and has_function_privilege('service_role', 'public.genesis_athlete_complete_onboarding(uuid,uuid,text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.genesis_coach_create_athlete_invitation(text,text)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_coach_create_athlete_invitation(text,text)', 'execute')
    and not has_table_privilege('authenticated', 'public.coach_athlete_invitations', 'select')
    and not has_table_privilege('anon', 'public.coach_athlete_invitations', 'select'), null);

  -- P.13 La lógica previa sigue en la función: invitación nominal y, si F0 está instalada, su regla de venta.
  def := pg_catalog.pg_get_functiondef(fn::regprocedure);
  insert into t_results (id, description, ok, detail) values ('P.13', 'La función conserva la invitación nominal y la regla de venta de F0',
    position('coach_athlete_invitations' in def) > 0 and (not f0 or position('genesis_coach_id_can_sell' in def) > 0),
    case when f0 then 'F0 instalada' else 'F0 ausente' end);
exception when others then
  insert into t_results (id, description, ok, detail) values ('P2', 'fixture de convivencia con F0 e invitaciones', false, sqlstate || ':' || sqlerrm);
end
$t2$;

do $emit$
declare
  v_payload text;
begin
  select translate(encode(convert_to(coalesce(jsonb_agg(to_jsonb(r) order by r.seq), '[]'::jsonb)::text, 'UTF8'), 'base64'), E'\n', '')
    into v_payload from t_results r;
  raise exception 'F0_RESULTS_BEGIN%F0_RESULTS_END', v_payload;
end
$emit$;

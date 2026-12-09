-- GENESIS F7.2 de diciembre · Suite 10 · Analítica comercial (embudos y cohortes).
-- Arnés de F0 en UNA transacción que se revierte siempre. Fechas relativas a now() (el corte de la RPC dentro de la
-- transacción) y siempre <= now(). Robusta a datos previos del proyecto de revisión: la cobertura se siembra a 400 días,
-- los datos de Super Admin se comparan como diferencias contra una línea base y el detalle se recorre página a página.

create function pg_temp.f72_day(p_n integer) returns timestamptz language sql stable as $$
  select (date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') - make_interval(days => p_n) + interval '3 hours';
$$;

create function pg_temp.f72(p_uid uuid, p_action text, p_payload jsonb) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as(p_uid, format('select public.genesis_commercial_analytics(%L, %L::jsonb)::text', p_action, p_payload::text));
  if v_out like 'OK:%' then return nullif(substr(v_out, 4), '')::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;

create function pg_temp.f72_err(p_uid uuid, p_action text, p_payload jsonb) returns text language sql as $$
  select coalesce(pg_temp.f72(p_uid, p_action, p_payload) ->> 'error', 'NO_ERROR');
$$;

create function pg_temp.f72_stage(p_j jsonb, p_id text) returns jsonb language sql immutable as $$
  select s from jsonb_array_elements(coalesce(p_j -> 'stages', '[]'::jsonb)) s where s ->> 'id' = p_id;
$$;

create function pg_temp.f72_ind(p_j jsonb, p_id text) returns jsonb language sql immutable as $$
  select s from jsonb_array_elements(coalesce(p_j -> 'indicators' -> 'activity', '[]'::jsonb)) s where s ->> 'id' = p_id;
$$;

create function pg_temp.f72_cell(p_j jsonb, p_month text, p_col text) returns jsonb language sql immutable as $$
  select c -> 'cells' -> p_col from jsonb_array_elements(coalesce(p_j -> 'cohorts', '[]'::jsonb)) c where c ->> 'month' = p_month;
$$;

-- Estado de un id en el detalle, recorriendo todas las páginas. Embudo: prueba cada estado; cohorte: lee «status».
create function pg_temp.f72_find(p_uid uuid, p_payload jsonb, p_id uuid, p_key text default 'athleteId') returns text
language plpgsql as $$
declare j jsonb; st text; pg integer; v text;
begin
  if p_payload ->> 'view' = 'FUNNEL' then
    foreach st in array array['REACHED', 'NOT_REACHED', 'FUTURE', 'UNKNOWN'] loop
      pg := 0;
      loop
        j := pg_temp.f72(p_uid, 'DETAIL', p_payload || jsonb_build_object('status', st, 'page', pg::text));
        if j ? 'error' then return j ->> 'error'; end if;
        if exists (select 1 from jsonb_array_elements(j -> 'items') x where x ->> p_key = p_id::text) then return st; end if;
        exit when (pg + 1) * (j ->> 'pageSize')::integer >= (j ->> 'total')::integer;
        pg := pg + 1;
      end loop;
    end loop;
    return 'NONE';
  end if;
  pg := 0;
  loop
    j := pg_temp.f72(p_uid, 'DETAIL', p_payload || jsonb_build_object('page', pg::text));
    if j ? 'error' then return j ->> 'error'; end if;
    select x ->> 'status' into v from jsonb_array_elements(j -> 'items') x where x ->> p_key = p_id::text;
    if v is not null then return v; end if;
    exit when (pg + 1) * (j ->> 'pageSize')::integer >= (j ->> 'total')::integer;
    pg := pg + 1;
  end loop;
  return 'NONE';
end;
$$;

create function pg_temp.f72_prog(p_athlete uuid, p_coach_uid uuid, p_tier text, p_focus text, p_start timestamptz, p_days integer,
  p_status text, p_created timestamptz, p_updated timestamptz default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit,
    starts_at, ends_at, status, created_by, created_at, updated_at)
  values (p_athlete, pg_temp.f0_coach_pid(p_coach_uid), p_tier, p_focus, p_days, 'DAY', p_start, p_start + make_interval(days => p_days),
    p_status, p_coach_uid, p_created, coalesce(p_updated, p_created))
  returning id into v;
  return v;
end;
$$;

create function pg_temp.f72_sess(p_program uuid, p_local date, p_tz text) returns void language sql as $$
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone,
    workout_snapshot, completed_at, created_at)
  select p.id, p.athlete_id, p.coach_id, 1, p_local, p_tz, '{"f72": true}'::jsonb,
    (p_local + time '12:00') at time zone p_tz, (p_local + time '12:00') at time zone p_tz
  from public.athlete_programs p where p.id = p_program;
$$;

create function pg_temp.f72_disc(p_athlete uuid, p_local date, p_status text) returns void language sql as $$
  insert into private.discipline_day_events (request_id, athlete_id, local_date, action, item_key, actor_id, actor_role,
    item_revision, day_revision, before, after, created_at)
  select gen_random_uuid(), ap.id, p_local, 'DECLARE_MEAL', 'meal:1', ap.user_id, 'ATHLETE', 1, 1, null,
    jsonb_build_object('status', p_status), (p_local + time '12:00') at time zone 'UTC'
  from public.athletes_profile ap where ap.id = p_athlete;
$$;

-- Versión nutricional con zona; aprobada en p_at (o solo borrador si p_approve = false).
create function pg_temp.f72_version(p_program uuid, p_author uuid, p_tz text, p_at timestamptz, p_approve boolean default true)
returns uuid language plpgsql as $$
declare v_plan uuid; v uuid;
begin
  select n.id into v_plan from public.athlete_nutrition_plans n where n.program_id = p_program;
  if v_plan is null then
    insert into public.athlete_nutrition_plans (athlete_id, program_id, created_at, updated_at)
    select p.athlete_id, p.id, p_at, p_at from public.athlete_programs p where p.id = p_program returning id into v_plan;
  end if;
  insert into public.athlete_nutrition_plan_versions (plan_id, version_number, title, time_zone, starts_on, ends_on,
    target_calories_kcal, target_protein_g, target_carbs_g, target_fat_g, authored_by, created_at)
  values (v_plan, 1, 'F72 plan', p_tz, (p_at at time zone p_tz)::date, (p_at at time zone p_tz)::date + 83, 2100, 150, 230, 65, p_author, p_at)
  returning id into v;
  insert into public.athlete_nutrition_meals (version_id, week_day, day_type, meal_number, title) values (v, 0, 'EVERY_DAY', 1, 'F72 comida');
  insert into public.athlete_nutrition_meal_items (meal_id, position, food_name, quantity, quantity_unit)
  select m.id, 1, 'Alimento', 100, 'G' from public.athlete_nutrition_meals m where m.version_id = v;
  if p_approve then
    update public.athlete_nutrition_plan_versions set status = 'PENDING_REVIEW', submitted_at = p_at where id = v;
    update public.athlete_nutrition_plan_versions set status = 'APPROVED', reviewed_by = p_author, reviewed_at = p_at,
      review_note = 'Fixture F7.2' where id = v;
  end if;
  return v;
end;
$$;

create function pg_temp.f72_license(p_actor uuid, p_target uuid, p_event text, p_prev text, p_next text, p_at timestamptz)
returns void language sql as $$
  insert into public.audit_logs (user_id, role, event_type, details, created_at)
  values (p_actor, 'SUPER_ADMIN', p_event, jsonb_build_object('target_user_id', p_target, 'target_role', 'COACH',
    'previous_status', p_prev, 'target_status', p_next)::text, p_at);
$$;

do $f72$
declare
  sa uuid; ce uuid; cforeign uuid; cnew uuid; cevo uuid; cign uuid; csusp uuid; cb uuid; cseed uuid;
  ka uuid; kb uuid; kc uuid; kd uuid;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; a7 uuid; a8 uuid; a10 uuid; a11 uuid; a12 uuid; a13 uuid; aseed uuid;
  p1 uuid; p2a uuid; p2b uuid; p3 uuid; p6 uuid; p8 uuid; p10 uuid; p11 uuid; p12 uuid; p13a uuid; p13b uuid; pseed uuid;
  s date; i integer; xa uuid; tmp uuid; bprev uuid;
  base jsonb; j jsonb; k jsonb; st jsonb; c jsonb; out text; txt text;
  coaches uuid[] := '{}';
  m1 text; m2 text; m2b text; m3 text; m5 text; m6 text; m8 text; m10 text; m11 text; m13a text; m13b text; mcb text; mka text; mkb text; mkc text;
  n_fix integer; n_lic integer; n_unknown integer;
begin
  -- ------------------------------------------------------------------------------------------ línea base de Super Admin
  sa := pg_temp.f0_super_admin('f72-admin');
  base := pg_temp.f72(sa, 'FUNNEL', '{"range":"ALL"}');
  perform pg_temp.f0_record('CA.00', 'Línea base: Super Admin lee el embudo antes de crear datos de prueba', base ? 'stages', left(base::text, 300));

  -- ------------------------------------------------------------------------------------------ cobertura sembrada (400 días)
  cseed := pg_temp.f0_coach('ELITE', 'f72-seed'); coaches := coaches || cseed;
  update public.users_master set created_at = pg_temp.f72_day(401) where id = cseed;
  perform pg_temp.f72_license(sa, cseed, 'ACCOUNT_APPROVED', 'PENDING', 'ACTIVE', pg_temp.f72_day(400));
  aseed := pg_temp.f0_athlete(cseed, 'ELITE', 'f72-seed-a');
  update public.athletes_profile set created_at = pg_temp.f72_day(401) where id = aseed;
  pseed := pg_temp.f72_prog(aseed, cseed, 'ELITE', 'BOTH', pg_temp.f72_day(400), 7, 'EXPIRED', pg_temp.f72_day(400));
  perform pg_temp.f72_sess(pseed, (pg_temp.f72_day(400) at time zone 'UTC')::date, 'UTC');
  perform pg_temp.f72_disc(aseed, (pg_temp.f72_day(400) at time zone 'UTC')::date, 'REALIZADO');
  perform pg_temp.f72_version(pseed, cseed, 'UTC', pg_temp.f72_day(400));

  -- ------------------------------------------------------------------------------------------ coaches y permisos
  ce := pg_temp.f0_coach('ELITE', 'f72-elite'); coaches := coaches || ce;
  cforeign := pg_temp.f0_coach('ELITE', 'f72-foreign'); coaches := coaches || cforeign;
  cnew := pg_temp.f0_coach('ELITE', 'f72-new'); coaches := coaches || cnew;
  cevo := pg_temp.f0_coach('EVOLUCION', 'f72-evo'); coaches := coaches || cevo;
  cign := pg_temp.f0_coach('IGNICION', 'f72-ign'); coaches := coaches || cign;
  csusp := pg_temp.f0_coach('ELITE', 'f72-susp'); coaches := coaches || csusp;
  update public.users_master set account_status = 'SUSPENDED' where id = csusp;

  -- ------------------------------------------------------------------------------------------ cartera del Coach Élite (CE)
  -- A1: Élite, ambos focos, 84 días, zona America/Mexico_City (por su versión aprobada), sesiones cada semana 0..10.
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a1');
  update public.athletes_profile set created_at = pg_temp.f72_day(80) where id = a1;
  p1 := pg_temp.f72_prog(a1, ce, 'ELITE', 'BOTH', pg_temp.f72_day(78), 84, 'ACTIVE', pg_temp.f72_day(79));
  perform pg_temp.f72_version(p1, ce, 'America/Mexico_City', pg_temp.f72_day(77));
  s := (pg_temp.f72_day(78) at time zone 'America/Mexico_City')::date;
  perform pg_temp.f72_sess(p1, s + 6, 'America/Mexico_City');
  for i in 1..10 loop perform pg_temp.f72_sess(p1, s + 7 * i, 'America/Mexico_City'); end loop;
  insert into private.nutrition_survey_answers (athlete_id, revision, answers, answered_at)
  values (a1, 1, '{"f72": "fixture"}'::jsonb, pg_temp.f72_day(79));

  -- A2: renovación enlazada con interrupción de 5 días (P2a EXPIRED cerrado en la misma marca que crea P2b).
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a2');
  update public.athletes_profile set created_at = pg_temp.f72_day(60) where id = a2;
  p2a := pg_temp.f72_prog(a2, ce, 'ELITE', 'BOTH', pg_temp.f72_day(58), 28, 'EXPIRED', pg_temp.f72_day(59), pg_temp.f72_day(26));
  p2b := pg_temp.f72_prog(a2, ce, 'ELITE', 'BOTH', pg_temp.f72_day(25), 28, 'ACTIVE', pg_temp.f72_day(26));
  s := (pg_temp.f72_day(58) at time zone 'UTC')::date;
  perform pg_temp.f72_sess(p2a, s + 1, 'UTC'); perform pg_temp.f72_sess(p2a, s + 8, 'UTC');
  perform pg_temp.f72_sess(p2a, s + 15, 'UTC'); perform pg_temp.f72_sess(p2a, s + 22, 'UTC');
  perform pg_temp.f72_sess(p2b, s + 34, 'UTC'); perform pg_temp.f72_sess(p2b, s + 35, 'UTC');
  perform pg_temp.f72_sess(p2b, s + 42, 'UTC'); perform pg_temp.f72_sess(p2b, s + 49, 'UTC');

  -- A3: Élite sin plan verificable (ni aprobación ni sesiones); actividad solo por Disciplina en S0 y ninguna en S1.
  a3 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a3');
  update public.athletes_profile set created_at = pg_temp.f72_day(40) where id = a3;
  p3 := pg_temp.f72_prog(a3, ce, 'ELITE', 'BOTH', pg_temp.f72_day(35), 56, 'ACTIVE', pg_temp.f72_day(36));
  perform pg_temp.f72_disc(a3, (pg_temp.f72_day(35) at time zone 'UTC')::date + 2, 'REALIZADO');

  -- A4: alta sin programa.
  a4 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a4');
  update public.athletes_profile set created_at = pg_temp.f72_day(20) where id = a4;

  -- A5: tuvo programa con otro coach y fue reasignado a CE: atribución no reconstruible para CE.
  a5 := pg_temp.f0_athlete(cforeign, 'ELITE', 'f72-a5');
  update public.athletes_profile set created_at = pg_temp.f72_day(50) where id = a5;
  perform pg_temp.f72_prog(a5, cforeign, 'ELITE', 'BOTH', pg_temp.f72_day(48), 28, 'EXPIRED', pg_temp.f72_day(48));
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce) where id = a5;

  -- A6: fuera de la ventana de 90 días; sin renovación.
  a6 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a6');
  update public.athletes_profile set created_at = pg_temp.f72_day(100) where id = a6;
  p6 := pg_temp.f72_prog(a6, ce, 'ELITE', 'BOTH', pg_temp.f72_day(99), 28, 'EXPIRED', pg_temp.f72_day(99), pg_temp.f72_day(71));
  perform pg_temp.f72_sess(p6, (pg_temp.f72_day(99) at time zone 'UTC')::date + 1, 'UTC');

  -- A7: atleta del coach ajeno.
  a7 := pg_temp.f0_athlete(cforeign, 'ELITE', 'f72-a7');

  -- A8: programa legado en PAUSED (vigencia desconocida).
  a8 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a8');
  update public.athletes_profile set created_at = pg_temp.f72_day(45) where id = a8;
  p8 := pg_temp.f72_prog(a8, ce, 'ELITE', 'BOTH', pg_temp.f72_day(44), 84, 'PAUSED', pg_temp.f72_day(44));
  perform pg_temp.f72_sess(p8, (pg_temp.f72_day(44) at time zone 'UTC')::date + 1, 'UTC');

  -- A10: Ignición solo nutrición: ninguna fuente elegible de actividad (cobertura insuficiente).
  a10 := pg_temp.f0_athlete(ce, 'IGNICION', 'f72-a10');
  update public.athletes_profile set created_at = pg_temp.f72_day(31) where id = a10;
  p10 := pg_temp.f72_prog(a10, ce, 'IGNICION', 'NUTRITION', pg_temp.f72_day(30), 56, 'ACTIVE', pg_temp.f72_day(30));

  -- A11: frontera de semana en America/Mexico_City (borrador nutricional fija la zona): una sola sesión en el día local 7.
  a11 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a11');
  update public.athletes_profile set created_at = pg_temp.f72_day(52) where id = a11;
  p11 := pg_temp.f72_prog(a11, ce, 'ELITE', 'BOTH', pg_temp.f72_day(50), 56, 'ACTIVE', pg_temp.f72_day(51));
  perform pg_temp.f72_version(p11, ce, 'America/Mexico_City', pg_temp.f72_day(51), false);
  perform pg_temp.f72_sess(p11, (pg_temp.f72_day(50) at time zone 'America/Mexico_City')::date + 7, 'America/Mexico_City');

  -- A12: venció hace más de 14 días sin renovar.
  a12 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a12');
  update public.athletes_profile set created_at = pg_temp.f72_day(85) where id = a12;
  p12 := pg_temp.f72_prog(a12, ce, 'ELITE', 'BOTH', pg_temp.f72_day(84), 28, 'EXPIRED', pg_temp.f72_day(84), pg_temp.f72_day(56));

  -- A13: renovación enlazada con interrupción de 23 días (> 14): renovada, pero empieza otra unidad de cohorte.
  a13 := pg_temp.f0_athlete(ce, 'ELITE', 'f72-a13');
  update public.athletes_profile set created_at = pg_temp.f72_day(88) where id = a13;
  p13a := pg_temp.f72_prog(a13, ce, 'ELITE', 'BOTH', pg_temp.f72_day(87), 14, 'EXPIRED', pg_temp.f72_day(87), pg_temp.f72_day(50));
  p13b := pg_temp.f72_prog(a13, ce, 'ELITE', 'BOTH', pg_temp.f72_day(50), 28, 'EXPIRED', pg_temp.f72_day(50), pg_temp.f72_day(22));

  -- Invitaciones de CE: aceptada y vigente en cartera, aceptada pero el atleta ya es de otro coach, pendiente, revocada y caducada.
  insert into public.coach_athlete_invitations (coach_id, created_by, invited_email, package_tier, code_hash, status, expires_at,
    created_at, updated_at, accepted_at, accepted_user_id, accepted_athlete_id, revoked_at)
  values
    (pg_temp.f0_coach_pid(ce), ce, 'f72-inv1@example.test', 'ELITE', md5('f72-1' || random()), 'ACCEPTED', pg_temp.f72_day(20),
      pg_temp.f72_day(30), pg_temp.f72_day(21), pg_temp.f72_day(21), pg_temp.f0_athlete_uid(a4), a4, null),
    (pg_temp.f0_coach_pid(ce), ce, 'f72-inv2@example.test', 'ELITE', md5('f72-2' || random()), 'ACCEPTED', pg_temp.f72_day(20),
      pg_temp.f72_day(30), pg_temp.f72_day(21), pg_temp.f72_day(21), pg_temp.f0_athlete_uid(a7), a7, null),
    (pg_temp.f0_coach_pid(ce), ce, 'f72-inv3@example.test', 'ELITE', md5('f72-3' || random()), 'PENDING', now() + interval '5 days',
      pg_temp.f72_day(2), pg_temp.f72_day(2), null, null, null, null),
    (pg_temp.f0_coach_pid(ce), ce, 'f72-inv4@example.test', 'ELITE', md5('f72-4' || random()), 'REVOKED', pg_temp.f72_day(10),
      pg_temp.f72_day(30), pg_temp.f72_day(29), null, null, null, pg_temp.f72_day(29)),
    (pg_temp.f0_coach_pid(ce), ce, 'f72-inv5@example.test', 'ELITE', md5('f72-5' || random()), 'PENDING', pg_temp.f72_day(15),
      pg_temp.f72_day(30), pg_temp.f72_day(30), null, null, null, null);

  -- ------------------------------------------------------------------------------------------ coach de volumen (CB)
  -- 21 altas en los últimos 30 días (6 con programa del mismo día y sesiones S0..S2; 5 activas en S2) y 6 altas en el
  -- periodo anterior (2 programas antes del corte desplazado y 1 creado después, que no debe contar en la comparación).
  cb := pg_temp.f0_coach('ELITE', 'f72-bulk'); coaches := coaches || cb;
  for i in 1..21 loop
    xa := pg_temp.f0_athlete(cb, 'ELITE', 'f72-b' || i);
    update public.athletes_profile set created_at = pg_temp.f72_day(25) where id = xa;
    if i <= 6 then
      tmp := pg_temp.f72_prog(xa, cb, 'ELITE', 'BOTH', pg_temp.f72_day(24), 28, 'ACTIVE', pg_temp.f72_day(24));
      s := (pg_temp.f72_day(24) at time zone 'UTC')::date;
      perform pg_temp.f72_sess(tmp, s, 'UTC');
      perform pg_temp.f72_sess(tmp, s + 7, 'UTC');
      if i <= 5 then perform pg_temp.f72_sess(tmp, s + 14, 'UTC'); end if;
    end if;
  end loop;
  for i in 1..6 loop
    xa := pg_temp.f0_athlete(cb, 'ELITE', 'f72-p' || i);
    update public.athletes_profile set created_at = pg_temp.f72_day(45) where id = xa;
    if i = 1 then bprev := xa; end if;
    if i <= 2 then
      perform pg_temp.f72_prog(xa, cb, 'ELITE', 'BOTH', pg_temp.f72_day(40), 1, 'EXPIRED', pg_temp.f72_day(40));
    elsif i = 3 then
      perform pg_temp.f72_prog(xa, cb, 'ELITE', 'BOTH', pg_temp.f72_day(20), 1, 'EXPIRED', pg_temp.f72_day(20));
    end if;
  end loop;

  -- ------------------------------------------------------------------------------------------ coaches para Super Admin
  -- KA: alta hace 215 días, aprobado, suspendido (160) y reactivado (140); 5 atletas con primer programa 200..160.
  ka := pg_temp.f0_coach('ELITE', 'f72-ka'); coaches := coaches || ka;
  update public.users_master set created_at = pg_temp.f72_day(215) where id = ka;
  perform pg_temp.f72_license(sa, ka, 'ACCOUNT_APPROVED', 'PENDING', 'ACTIVE', pg_temp.f72_day(214));
  perform pg_temp.f72_license(sa, ka, 'ACCOUNT_SUSPENDED', 'ACTIVE', 'SUSPENDED', pg_temp.f72_day(160));
  perform pg_temp.f72_license(sa, ka, 'ACCOUNT_REACTIVATED', 'SUSPENDED', 'ACTIVE', pg_temp.f72_day(140));
  for i in 0..4 loop
    xa := pg_temp.f0_athlete(ka, 'ELITE', 'f72-ka' || i);
    perform pg_temp.f72_prog(xa, ka, 'ELITE', 'BOTH', pg_temp.f72_day(200 - 10 * i), 1, 'EXPIRED', pg_temp.f72_day(200 - 10 * i));
  end loop;
  -- KB: activo sin eventos de licencia (historial desconocido).
  kb := pg_temp.f0_coach('EVOLUCION', 'f72-kb'); coaches := coaches || kb;
  update public.users_master set created_at = pg_temp.f72_day(214) where id = kb;
  -- KC: Ignición, pendiente de aprobación desde hace 20 días.
  kc := pg_temp.f0_coach('IGNICION', 'f72-kc'); coaches := coaches || kc;
  update public.users_master set created_at = pg_temp.f72_day(20), account_status = 'PENDING' where id = kc;
  -- KD: aprobado hace 24 días, un primer atleta.
  kd := pg_temp.f0_coach('ELITE', 'f72-kd'); coaches := coaches || kd;
  update public.users_master set created_at = pg_temp.f72_day(25) where id = kd;
  perform pg_temp.f72_license(sa, kd, 'ACCOUNT_APPROVED', 'PENDING', 'ACTIVE', pg_temp.f72_day(24));
  xa := pg_temp.f0_athlete(kd, 'ELITE', 'f72-kd-a');
  perform pg_temp.f72_prog(xa, kd, 'ELITE', 'BOTH', pg_temp.f72_day(22), 1, 'EXPIRED', pg_temp.f72_day(22));
  -- 5 coaches registrados en el periodo anterior de 30 días (muestra para la comparación de Super Admin).
  for i in 1..5 loop
    xa := pg_temp.f0_coach('EVOLUCION', 'f72-kp' || i); coaches := coaches || xa;
    update public.users_master set created_at = pg_temp.f72_day(45) where id = xa;
  end loop;

  m1 := to_char(pg_temp.f72_day(78) at time zone 'UTC', 'YYYY-MM');
  m2 := to_char(pg_temp.f72_day(58) at time zone 'UTC', 'YYYY-MM');
  m2b := to_char(pg_temp.f72_day(25) at time zone 'UTC', 'YYYY-MM');
  m3 := to_char(pg_temp.f72_day(35) at time zone 'UTC', 'YYYY-MM');
  m5 := to_char(pg_temp.f72_day(48) at time zone 'UTC', 'YYYY-MM');
  m6 := to_char(pg_temp.f72_day(99) at time zone 'UTC', 'YYYY-MM');
  m8 := to_char(pg_temp.f72_day(44) at time zone 'UTC', 'YYYY-MM');
  m10 := to_char(pg_temp.f72_day(30) at time zone 'UTC', 'YYYY-MM');
  m11 := to_char(pg_temp.f72_day(50) at time zone 'UTC', 'YYYY-MM');
  m13a := to_char(pg_temp.f72_day(87) at time zone 'UTC', 'YYYY-MM');
  m13b := to_char(pg_temp.f72_day(50) at time zone 'UTC', 'YYYY-MM');
  mcb := to_char(pg_temp.f72_day(24) at time zone 'UTC', 'YYYY-MM');
  mka := to_char(pg_temp.f72_day(215) at time zone 'UTC', 'YYYY-MM');
  mkb := to_char(pg_temp.f72_day(214) at time zone 'UTC', 'YYYY-MM');
  mkc := to_char(pg_temp.f72_day(20) at time zone 'UTC', 'YYYY-MM');

  -- ============================================================================================ permisos
  perform pg_temp.f0_record('CA.01', 'Sin identidad: 42501 GENESIS_ANALYTICS_AUTH_REQUIRED; anon no tiene EXECUTE',
    pg_temp.f72_err(null, 'FUNNEL', '{}') ~ '^ERR:42501:GENESIS_ANALYTICS_AUTH_REQUIRED'
    and not has_function_privilege('anon', 'public.genesis_commercial_analytics(text,jsonb)', 'execute'),
    pg_temp.f72_err(null, 'FUNNEL', '{}'));
  perform pg_temp.f0_record('CA.02', 'Coach Evolución e Ignición: 42501 GENESIS_ANALYTICS_PLAN_REQUIRED en agregado y detalle',
    pg_temp.f72_err(cevo, 'FUNNEL', '{}') ~ 'GENESIS_ANALYTICS_PLAN_REQUIRED'
    and pg_temp.f72_err(cign, 'COHORT', '{}') ~ 'GENESIS_ANALYTICS_PLAN_REQUIRED'
    and pg_temp.f72_err(cevo, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY"}') ~ 'GENESIS_ANALYTICS_PLAN_REQUIRED',
    pg_temp.f72_err(cevo, 'FUNNEL', '{}'));
  perform pg_temp.f0_record('CA.03', 'Atleta: 42501 GENESIS_ANALYTICS_ACCESS_DENIED',
    pg_temp.f72_err(pg_temp.f0_athlete_uid(a1), 'FUNNEL', '{}') ~ '^ERR:42501:GENESIS_ANALYTICS_ACCESS_DENIED',
    pg_temp.f72_err(pg_temp.f0_athlete_uid(a1), 'FUNNEL', '{}'));
  perform pg_temp.f0_record('CA.04', 'Coach Élite suspendido: 42501 GENESIS_ANALYTICS_ACCESS_DENIED (cuenta activa en cada llamada)',
    pg_temp.f72_err(csusp, 'FUNNEL', '{}') ~ '^ERR:42501:GENESIS_ANALYTICS_ACCESS_DENIED', pg_temp.f72_err(csusp, 'FUNNEL', '{}'));
  perform pg_temp.f0_record('CA.05', 'Funciones privadas sin EXECUTE para authenticated; un Coach Élite no puede llamarlas',
    not has_function_privilege('authenticated', 'private.genesis_ca_coach_athletes(uuid,timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_ca_coach_weeks(uuid,timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_ca_admin_coaches(timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_ca_params()', 'execute')
    and pg_temp.f0_as(ce, format('select count(*)::text from private.genesis_ca_coach_athletes(%L::uuid, now())', pg_temp.f0_coach_pid(cforeign))) ~ '^ERR:42501',
    pg_temp.f0_as(ce, format('select count(*)::text from private.genesis_ca_coach_athletes(%L::uuid, now())', pg_temp.f0_coach_pid(cforeign))));
  perform pg_temp.f0_record('CA.06', 'El coach no puede usar el filtro de plan de Super Admin; Super Admin sí',
    pg_temp.f72_err(ce, 'FUNNEL', '{"plan":"ELITE"}') ~ 'GENESIS_ANALYTICS_PLAN_FILTER_INVALID'
    and pg_temp.f72_err(sa, 'FUNNEL', '{"plan":"ELITE"}') = 'NO_ERROR',
    pg_temp.f72_err(ce, 'FUNNEL', '{"plan":"ELITE"}'));

  -- ============================================================================================ validación de parámetros
  perform pg_temp.f0_record('CA.07', 'Parámetros inválidos: 22023 con código propio, validados como texto antes de convertir',
    pg_temp.f72_err(ce, 'DROP', '{}') ~ '^ERR:22023:GENESIS_ANALYTICS_ACTION_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '[]') ~ 'GENESIS_ANALYTICS_PAYLOAD_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"range":90}') ~ 'GENESIS_ANALYTICS_PAYLOAD_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"coach":"x"}') ~ 'GENESIS_ANALYTICS_PAYLOAD_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', jsonb_build_object('zone', repeat('x', 1001))) ~ 'GENESIS_ANALYTICS_PAYLOAD_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"range":"45"}') ~ 'GENESIS_ANALYTICS_RANGE_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"range":"90; select 1"}') ~ 'GENESIS_ANALYTICS_RANGE_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"zone":"Mars/Base"}') ~ 'GENESIS_ANALYTICS_ZONE_INVALID'
    and pg_temp.f72_err(ce, 'FUNNEL', '{"stage":"ENTRY"}') ~ 'GENESIS_ANALYTICS_PAYLOAD_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"TABLE"}') ~ 'GENESIS_ANALYTICS_VIEW_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","page":"401"}') ~ 'GENESIS_ANALYTICS_PAGE_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","page":"-1"}') ~ 'GENESIS_ANALYTICS_PAGE_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","page":"1e3"}') ~ 'GENESIS_ANALYTICS_PAGE_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","status":"ALL"}') ~ 'GENESIS_ANALYTICS_STATUS_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"LICENSE"}') ~ 'GENESIS_ANALYTICS_STAGE_INVALID'
    and pg_temp.f72_err(sa, 'DETAIL', '{"view":"FUNNEL","stage":"S4"}') ~ 'GENESIS_ANALYTICS_STAGE_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"COHORT","month":"2026-13","column":"S0","measure":"ACTIVITY"}') ~ 'GENESIS_ANALYTICS_MONTH_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"COHORT","month":"2026-11","column":"S3","measure":"ACTIVITY"}') ~ 'GENESIS_ANALYTICS_COLUMN_INVALID'
    and pg_temp.f72_err(sa, 'DETAIL', '{"view":"COHORT","month":"2026-11","column":"S0","measure":"ACTIVITY"}') ~ 'GENESIS_ANALYTICS_COLUMN_INVALID'
    and pg_temp.f72_err(ce, 'DETAIL', '{"view":"COHORT","month":"2026-11","column":"S0","measure":"MOOD"}') ~ 'GENESIS_ANALYTICS_MEASURE_INVALID',
    pg_temp.f72_err(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","page":"1e3"}'));

  -- ============================================================================================ embudo del Coach Élite (90 días)
  j := pg_temp.f72(ce, 'FUNNEL', '{"range":"90"}');
  perform pg_temp.f0_record('CA.10', 'Embudo CE 90 d: altas atribuibles 9 (A6 fuera de ventana) y 1 omitida por atribución (A5 reasignado)',
    (j -> 'population' ->> 'entries')::int = 9 and (j -> 'population' ->> 'omittedAttribution')::int = 1
    and (pg_temp.f72_stage(j, 'ENTRY') ->> 'count')::int = 9, left(j::text, 300));
  st := pg_temp.f72_stage(j, 'PROGRAM');
  perform pg_temp.f0_record('CA.11', 'PROGRAMA 8 de 9: tasa global 88.9 y respecto a la etapa anterior 88.9',
    (st ->> 'count')::int = 8 and (st ->> 'rateGlobal')::numeric = 88.9 and (st ->> 'rateStep')::numeric = 88.9, st::text);
  st := pg_temp.f72_stage(j, 'PLAN');
  perform pg_temp.f0_record('CA.12', 'PLAN verificable 4 (aprobación nutricional o primera sesión): 44.4 global, 50.0 sobre PROGRAMA',
    (st ->> 'count')::int = 4 and (st ->> 'eligible')::int = 8 and (st ->> 'rateGlobal')::numeric = 44.4 and (st ->> 'rateStep')::numeric = 50.0, st::text);
  st := pg_temp.f72_stage(j, 'S4');
  perform pg_temp.f0_record('CA.13', 'S4 = 3 de 3 cumplidos; A8 en PAUSED cuenta como desconocido y oculta la tasa global',
    (st ->> 'count')::int = 3 and (st ->> 'eligible')::int = 3 and (st ->> 'unknown')::int = 1 and (st ->> 'future')::int = 0
    and st -> 'rateGlobal' = 'null'::jsonb and (st ->> 'rateStep')::numeric = 100.0, st::text);
  st := pg_temp.f72_stage(j, 'S8');
  k := pg_temp.f72_stage(j, 'S10');
  perform pg_temp.f0_record('CA.14', 'S8 = 2 (A11 futuro); S10 = 1 (A2 futuro): hitos de tiempo transcurrido, no de actividad',
    (st ->> 'count')::int = 2 and (st ->> 'eligible')::int = 2 and (st ->> 'future')::int = 1
    and (k ->> 'count')::int = 1 and (k ->> 'eligible')::int = 1 and (k ->> 'future')::int = 1, st::text || ' ' || k::text);
  k := j -> 'indicators' -> 'renewal';
  perform pg_temp.f0_record('CA.15', 'Renovación ≠ S10: 2 renovadas de 3 debidas (una con interrupción de 23 d), 5 aún no debidas; 66.7',
    (k ->> 'eligible')::int = 3 and (k ->> 'renewed')::int = 2 and (k ->> 'gapOverDays')::int = 1 and (k ->> 'future')::int = 5
    and (k ->> 'rate')::numeric = 66.7, k::text);
  k := j -> 'indicators' -> 'survey';
  perform pg_temp.f0_record('CA.16', 'Encuesta como indicador propio: 1 de 8 con programa que incluye nutrición',
    (k ->> 'eligible')::int = 8 and (k ->> 'completed')::int = 1 and (k ->> 'rate')::numeric = 12.5, k::text);
  k := j -> 'indicators' -> 'invitations';
  perform pg_temp.f0_record('CA.17', 'Invitaciones: 5 emitidas, 4 resueltas, 1 aceptada que sigue en cartera (la del atleta reasignado no), 1 pendiente',
    (k ->> 'issued')::int = 5 and (k ->> 'resolved')::int = 4 and (k ->> 'accepted')::int = 1 and (k ->> 'pending')::int = 1
    and (k ->> 'rate')::numeric = 25.0, k::text);
  perform pg_temp.f0_record('CA.18', 'Actividad en la semana previa a cada hito: S4 2 de 4 observables; S8 2 de 2 (2 futuros); S10 1 de 1 (3 futuros)',
    (pg_temp.f72_ind(j, 'S4') ->> 'observable')::int = 4 and (pg_temp.f72_ind(j, 'S4') ->> 'active')::int = 2
    and (pg_temp.f72_ind(j, 'S4') ->> 'rate')::numeric = 50.0
    and (pg_temp.f72_ind(j, 'S8') ->> 'observable')::int = 2 and (pg_temp.f72_ind(j, 'S8') ->> 'active')::int = 2
    and (pg_temp.f72_ind(j, 'S8') ->> 'future')::int = 2
    and (pg_temp.f72_ind(j, 'S10') ->> 'eligible')::int = 1 and (pg_temp.f72_ind(j, 'S10') ->> 'future')::int = 3,
    (j -> 'indicators' -> 'activity')::text);
  perform pg_temp.f0_record('CA.19', 'Comparación de CE oculta por muestra insuficiente (periodo anterior < 5 altas) con motivo explícito',
    j -> 'comparison' = '{"available": false, "reason": "SAMPLE"}'::jsonb, (j -> 'comparison')::text);
  txt := j::text || pg_temp.f72(ce, 'COHORT', '{"range":"ALL"}')::text;
  perform pg_temp.f0_record('CA.20', 'Los agregados no llevan identificadores ni nombres (ni de atletas ni de usuarios)',
    position(a1::text in txt) = 0 and position(pg_temp.f0_athlete_uid(a1)::text in txt) = 0 and position(a2::text in txt) = 0
    and position(p1::text in txt) = 0 and position('F0 ' in txt) = 0 and position('userId' in txt) = 0, left(txt, 200));

  -- ============================================================================================ detalle del embudo
  perform pg_temp.f0_record('CA.21', 'Detalle por etapa y estado: A1 S10 alcanzado, A2 S10 futuro, A8 S4 desconocido, A3 PLAN no alcanzado, A5 ENTRY desconocido',
    pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S10","range":"90"}', a1) = 'REACHED'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S10","range":"90"}', a2) = 'FUTURE'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S4","range":"90"}', a8) = 'UNKNOWN'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"PLAN","range":"90"}', a3) = 'NOT_REACHED'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"ENTRY","range":"90"}', a5) = 'UNKNOWN'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"RENEWAL","range":"90"}', a12) = 'NOT_REACHED'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"RENEWAL","range":"90"}', a13) = 'REACHED'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S8","range":"90"}', a11) = 'FUTURE'
    and pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S10","range":"90"}', a11) = 'NONE',
    pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"S10","range":"90"}', a2));
  j := pg_temp.f72(ce, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","range":"90"}');
  perform pg_temp.f0_record('CA.22', 'Detalle con campos operativos mínimos (sin correo, diario, síntomas, fotos ni Women''s)',
    (j ->> 'total')::int = 9 and not exists (
      select 1 from jsonb_array_elements(j -> 'items') it, jsonb_object_keys(it) kk
      where kk not in ('athleteId', 'userId', 'name', 'plan', 'registeredAt', 'programStart', 'programEnd', 'planAt', 'renewedAt')),
    left(j::text, 300));
  perform pg_temp.f0_record('CA.23', 'Un coach nunca ve atletas ajenos: A7 no aparece en el detalle de CE',
    pg_temp.f72_find(ce, '{"view":"FUNNEL","stage":"ENTRY","range":"ALL"}', a7) = 'NONE', null);

  -- Paginación (CB: 27 altas en 90 días).
  j := pg_temp.f72(cb, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","range":"90"}');
  k := pg_temp.f72(cb, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","range":"90","page":"1"}');
  c := pg_temp.f72(cb, 'DETAIL', '{"view":"FUNNEL","stage":"ENTRY","range":"90","page":"2"}');
  perform pg_temp.f0_record('CA.24', 'Paginación de 25: 27 altas = 25 + 2 + 0, sin repetidos entre páginas',
    (j ->> 'total')::int = 27 and jsonb_array_length(j -> 'items') = 25 and jsonb_array_length(k -> 'items') = 2
    and jsonb_array_length(c -> 'items') = 0
    and not exists (select 1 from jsonb_array_elements(j -> 'items') a, jsonb_array_elements(k -> 'items') b where a ->> 'athleteId' = b ->> 'athleteId'),
    (j ->> 'total') || ' ' || jsonb_array_length(k -> 'items'));

  -- ============================================================================================ periodos equivalentes
  j := pg_temp.f72(cb, 'FUNNEL', '{"range":"30"}');
  k := j -> 'comparison';
  perform pg_temp.f0_record('CA.25', 'Comparación 30 d equivalente: mismo corte desplazado; el programa creado tras el corte anterior no cuenta',
    (k ->> 'available')::boolean and (pg_temp.f72_stage(k, 'ENTRY') ->> 'count')::int = 6
    and (pg_temp.f72_stage(k, 'PROGRAM') ->> 'count')::int = 2 and (pg_temp.f72_stage(k, 'PROGRAM') ->> 'rateStep')::numeric = 33.3
    and (pg_temp.f72_stage(j, 'ENTRY') ->> 'count')::int = 21 and (pg_temp.f72_stage(j, 'PROGRAM') ->> 'count')::int = 6
    and (pg_temp.f72_stage(j, 'PROGRAM') ->> 'rateGlobal')::numeric = 28.6,
    k::text);
  perform pg_temp.f0_record('CA.26', '«Todo» nunca compara (ALL_RANGE) y la ventana no tiene inicio',
    pg_temp.f72(cb, 'FUNNEL', '{"range":"ALL"}') -> 'comparison' = '{"available": false, "reason": "ALL_RANGE"}'::jsonb
    and pg_temp.f72(cb, 'FUNNEL', '{"range":"ALL"}') -> 'window' -> 'from' = 'null'::jsonb, null);
  j := pg_temp.f72(cb, 'FUNNEL', '{"range":"180"}');
  perform pg_temp.f0_record('CA.27', 'Cobertura: la comparación solo se ofrece si el periodo anterior empieza después del primer registro de cada fuente',
    case when (j -> 'coverage' ->> 'programs')::timestamptz > (j -> 'window' ->> 'from')::timestamptz - interval '180 days'
      then j -> 'comparison' ->> 'reason' = 'COVERAGE' else j -> 'comparison' ->> 'reason' is distinct from 'COVERAGE' end,
    (j -> 'comparison')::text);

  -- ============================================================================================ cohortes del Coach Élite
  j := pg_temp.f72(ce, 'COHORT', '{"range":"ALL"}');
  perform pg_temp.f0_record('CA.30', 'Cohortes por mes de inicio: 10 unidades (renovación enlazada = 1 unidad; interrupción > 14 d = otra unidad; A5 omitido)',
    (select sum((x ->> 'units')::int) from jsonb_array_elements(j -> 'cohorts') x) = 10
    and j -> 'columns' = '["S0", "S1", "S2", "S4", "S8", "S10", "S12"]'::jsonb, left(j::text, 300));
  perform pg_temp.f0_record('CA.31', 'Frontera de semana en la zona del atleta (America/Mexico_City): la sesión del día local 7 es S1, no S0',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m11, 'column', 'S0', 'measure', 'ACTIVITY'), a11) = 'INACTIVE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m11, 'column', 'S1', 'measure', 'ACTIVITY'), a11) = 'ACTIVE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S0', 'measure', 'ACTIVITY'), a1) = 'ACTIVE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S1', 'measure', 'ACTIVITY'), a1) = 'ACTIVE',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m11, 'column', 'S0', 'measure', 'ACTIVITY'), a11));
  perform pg_temp.f0_record('CA.32', 'A1: continuidad comprobada hasta S10; S12 futura en actividad y vigencia',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S10', 'measure', 'CONTINUITY'), a1) = 'CONTINUOUS'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S12', 'measure', 'ACTIVITY'), a1) = 'FUTURE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S12', 'measure', 'VIGENCY'), a1) = 'FUTURE',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S10', 'measure', 'CONTINUITY'), a1));
  perform pg_temp.f0_record('CA.33', 'A2: en S4 la vigencia es NO (cae en la interrupción) y la continuidad SÍ (renovación enlazada ≤ 14 d)',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m2, 'column', 'S4', 'measure', 'VIGENCY'), a2) = 'NOT_VIGENT'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m2, 'column', 'S4', 'measure', 'CONTINUITY'), a2) = 'CONTINUOUS'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m2b, 'column', 'S0', 'measure', 'ACTIVITY'), a2) = 'NONE',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m2, 'column', 'S4', 'measure', 'VIGENCY'), a2));
  perform pg_temp.f0_record('CA.34', 'Legado PAUSED: vigencia y continuidad desconocidas; la actividad sí se mide',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m8, 'column', 'S0', 'measure', 'VIGENCY'), a8) = 'UNKNOWN'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m8, 'column', 'S0', 'measure', 'CONTINUITY'), a8) = 'UNKNOWN'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m8, 'column', 'S0', 'measure', 'ACTIVITY'), a8) = 'ACTIVE',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m8, 'column', 'S0', 'measure', 'VIGENCY'), a8));
  perform pg_temp.f0_record('CA.35', 'Sin fuente elegible (Ignición solo nutrición): sin cobertura, nunca 0 %; Disciplina Élite mide 1 y 0 con cobertura',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m10, 'column', 'S0', 'measure', 'ACTIVITY'), a10) = 'UNCOVERED'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m3, 'column', 'S0', 'measure', 'ACTIVITY'), a3) = 'ACTIVE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m3, 'column', 'S1', 'measure', 'ACTIVITY'), a3) = 'INACTIVE',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m10, 'column', 'S0', 'measure', 'ACTIVITY'), a10));
  perform pg_temp.f0_record('CA.36', 'Renovación con interrupción > 14 d: dos unidades de A13 en meses distintos; A5 en ninguna',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m13a, 'column', 'S0', 'measure', 'VIGENCY'), a13) <> 'NONE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m13b, 'column', 'S0', 'measure', 'VIGENCY'), a13) <> 'NONE'
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m5, 'column', 'S0', 'measure', 'VIGENCY'), a5) = 'NONE',
    null);
  k := pg_temp.f72(ce, 'COHORT', '{"range":"30"}');
  perform pg_temp.f0_record('CA.37', 'Filtro de periodo en cohortes: con 30 días no aparece el mes de A6 (inicio hace 99 días)',
    not exists (select 1 from jsonb_array_elements(k -> 'cohorts') x where x ->> 'month' = m6)
    and exists (select 1 from jsonb_array_elements(j -> 'cohorts') x where x ->> 'month' = m6), null);
  c := pg_temp.f72_cell(j, m1, 'S12');
  -- Según el día del mes, el mes de A1 (inicio hace 78 días) incluye también a A6 (hace 99 días), cuya S12 ya se cumplió sin
  -- programa vigente; la celda es entonces OUT_OF_FORCE por la regla de private.genesis_ca_cell_state (F7.4 H.2). La
  -- comprobación no depende del calendario: A1 aún no cumple S12 y el estado de la celda es el que dictan sus recuentos.
  perform pg_temp.f0_record('CA.38', 'Celda con estados explícitos: S12 del mes de A1 = FUTURE para A1 y estado de la celda según sus recuentos',
    pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S12', 'measure', 'ACTIVITY'), a1) = 'FUTURE'
    and (c -> 'activity' ->> 'future')::int >= 1
    and c -> 'activity' ->> 'state' = case
      when (c -> 'activity' ->> 'eligible')::int + (c -> 'activity' ->> 'outOfForce')::int = 0 then 'FUTURE'
      when (c -> 'activity' ->> 'eligible')::int = 0 then 'OUT_OF_FORCE'
      when (c -> 'activity' ->> 'observable')::int = 0 then 'NO_EVIDENCE' else 'MEASURED' end,
    c::text);

  -- Mejor cohorte (CB: 6 unidades del mismo mes; S2 observable 6 de 6 y activa 5).
  j := pg_temp.f72(cb, 'COHORT', '{"range":"90"}');
  c := pg_temp.f72_cell(j, mcb, 'S2');
  perform pg_temp.f0_record('CA.39', 'Mejor cohorte solo con muestra >= 5 y cobertura >= 80 %: S2 de CB = 83.3; S4 futura no compite',
    (c -> 'activity' ->> 'observable')::int = 6 and (c -> 'activity' ->> 'active')::int = 5
    and (j -> 'best' -> 'S2' ->> 'month') = mcb and (j -> 'best' -> 'S2' ->> 'rate')::numeric = 83.3
    and not (j -> 'best' ? 'S4') and (j -> 'indicators' -> 'S2' ->> 'coverage')::numeric = 100.0,
    (j -> 'best')::text || ' ' || c::text);
  perform pg_temp.f0_record('CA.44', 'Unidad sin programa vigente en la semana: OUT_OF_FORCE (no «sin cobertura» ni inactiva); vigencia NO y continuidad rota; 9 = 6 vigentes + 2 fuera + 1 futura',
    (j -> 'indicators' -> 'S2' ->> 'units')::int = 9 and (j -> 'indicators' -> 'S2' ->> 'eligible')::int = 6
    and (j -> 'indicators' -> 'S2' ->> 'outOfForce')::int = 2 and (j -> 'indicators' -> 'S2' ->> 'uncovered')::int = 0
    and pg_temp.f72_find(cb, jsonb_build_object('view', 'COHORT', 'month', to_char(pg_temp.f72_day(40) at time zone 'UTC', 'YYYY-MM'),
      'column', 'S2', 'measure', 'ACTIVITY'), bprev) = 'OUT_OF_FORCE'
    and pg_temp.f72_find(cb, jsonb_build_object('view', 'COHORT', 'month', to_char(pg_temp.f72_day(40) at time zone 'UTC', 'YYYY-MM'),
      'column', 'S2', 'measure', 'VIGENCY'), bprev) = 'NOT_VIGENT'
    and pg_temp.f72_find(cb, jsonb_build_object('view', 'COHORT', 'month', to_char(pg_temp.f72_day(40) at time zone 'UTC', 'YYYY-MM'),
      'column', 'S2', 'measure', 'CONTINUITY'), bprev) = 'BROKEN',
    (j -> 'indicators' -> 'S2')::text);
  j := pg_temp.f72(cnew, 'COHORT', '{"range":"ALL"}');
  perform pg_temp.f0_record('CA.40', 'Cartera vacía: cohortes vacías, sin indicadores ni mejor cohorte',
    j -> 'cohorts' = '[]'::jsonb and j -> 'indicators' = '{}'::jsonb and j -> 'best' = '{}'::jsonb, left(j::text, 200));
  j := pg_temp.f72(cnew, 'FUNNEL', '{"range":"90"}');
  k := pg_temp.f72(cforeign, 'FUNNEL', '{"range":"90"}');
  perform pg_temp.f0_record('CA.41', 'Sin denominador no hay tasa (nulo); con denominador y numerador medido 0 sí hay 0 %',
    (pg_temp.f72_stage(j, 'ENTRY') ->> 'count')::int = 0 and pg_temp.f72_stage(j, 'PROGRAM') -> 'rateGlobal' = 'null'::jsonb
    and (pg_temp.f72_stage(k, 'ENTRY') ->> 'count')::int = 1 and (pg_temp.f72_stage(k, 'PROGRAM') ->> 'rateGlobal')::numeric = 0.0,
    (pg_temp.f72_stage(k, 'PROGRAM'))::text);

  -- ============================================================================================ reasignación
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(cnew) where id = a2;
  j := pg_temp.f72(ce, 'FUNNEL', '{"range":"90"}');
  k := pg_temp.f72(cnew, 'FUNNEL', '{"range":"90"}');
  perform pg_temp.f0_record('CA.42', 'Reasignación: el coach anterior deja de ver al atleta en la siguiente consulta; el nuevo lo ve omitido (hechos de otro coach)',
    (j -> 'population' ->> 'entries')::int = 8
    and pg_temp.f72_find(ce, jsonb_build_object('view', 'COHORT', 'month', m2, 'column', 'S0', 'measure', 'ACTIVITY'), a2) = 'NONE'
    and (k -> 'population' ->> 'entries')::int = 0 and (k -> 'population' ->> 'omittedAttribution')::int = 1
    and pg_temp.f72_find(cnew, jsonb_build_object('view', 'COHORT', 'month', m2, 'column', 'S0', 'measure', 'ACTIVITY'), a2) = 'NONE',
    (j -> 'population')::text || ' ' || (k -> 'population')::text);
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce) where id = a2;
  perform pg_temp.f0_record('CA.43', 'Coach ajeno: el detalle de A1 no existe para él (ni agregado ni detalle cruzan carteras)',
    pg_temp.f72_find(cforeign, jsonb_build_object('view', 'COHORT', 'month', m1, 'column', 'S0', 'measure', 'ACTIVITY'), a1) = 'NONE'
    and pg_temp.f72_find(cforeign, '{"view":"FUNNEL","stage":"ENTRY","range":"ALL"}', a1) = 'NONE'
    and pg_temp.f72_find(cforeign, '{"view":"FUNNEL","stage":"ENTRY","range":"ALL"}', a5) = 'NONE', null);

  -- ============================================================================================ Super Admin
  j := pg_temp.f72(sa, 'FUNNEL', '{"range":"ALL"}');
  select count(*) into n_fix from unnest(coaches) u;
  select count(*) filter (where u.account_status::text <> 'PENDING' and not exists (
           select 1 from public.audit_logs a where a.event_type = 'ACCOUNT_APPROVED' and a.details like '%' || u.id::text || '%')),
         count(*) filter (where exists (
           select 1 from public.audit_logs a where a.event_type = 'ACCOUNT_APPROVED' and a.details like '%' || u.id::text || '%'))
    into n_unknown, n_lic
  from public.users_master u where u.id = any (coaches);
  perform pg_temp.f0_record('CA.50', 'Super Admin «Todo»: altas +' || n_fix || ', licencias +' || n_lic || ', licencias desconocidas +' || n_unknown || ' respecto a la línea base',
    (pg_temp.f72_stage(j, 'ENTRY') ->> 'count')::int - (pg_temp.f72_stage(base, 'ENTRY') ->> 'count')::int = n_fix
    and (pg_temp.f72_stage(j, 'LICENSE') ->> 'count')::int - (pg_temp.f72_stage(base, 'LICENSE') ->> 'count')::int = n_lic
    and (pg_temp.f72_stage(j, 'LICENSE') ->> 'unknown')::int - (pg_temp.f72_stage(base, 'LICENSE') ->> 'unknown')::int = n_unknown
    and j ->> 'planBasis' = 'CURRENT' and j -> 'comparison' ->> 'reason' = 'ALL_RANGE',
    (j -> 'stages')::text);
  perform pg_temp.f0_record('CA.51', 'Embudo de coaches: KA llega a tracción 5; KD a primer atleta; KB licencia desconocida; KC pendiente',
    pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"TRACTION_5","range":"ALL"}', ka, 'userId') = 'REACHED'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"TRACTION_15","range":"ALL"}', ka, 'userId') = 'NOT_REACHED'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"FIRST_ATHLETE","range":"ALL"}', kd, 'userId') = 'REACHED'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"TRACTION_5","range":"ALL"}', kd, 'userId') = 'NOT_REACHED'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"LICENSE","range":"ALL"}', kb, 'userId') = 'UNKNOWN'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"FIRST_ATHLETE","range":"ALL"}', kb, 'userId') = 'NONE'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"LICENSE","range":"ALL"}', kc, 'userId') = 'NOT_REACHED',
    pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"TRACTION_5","range":"ALL"}', ka, 'userId'));
  perform pg_temp.f0_record('CA.52', 'Filtro «Plan actual»: Ignición incluye a KC y excluye a KA',
    pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"ENTRY","range":"ALL","plan":"IGNICION"}', kc, 'userId') = 'REACHED'
    and pg_temp.f72_find(sa, '{"view":"FUNNEL","stage":"ENTRY","range":"ALL","plan":"IGNICION"}', ka, 'userId') = 'NONE', null);
  perform pg_temp.f0_record('CA.53', 'Cohorte de KA: actividad M0 y M1 sí, M2 no; vigencia M1 no (suspendido al cierre) y M2 sí; continuidad rota desde M1',
    pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M0', 'measure', 'ACTIVITY'), ka, 'userId') = 'ACTIVE'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M1', 'measure', 'ACTIVITY'), ka, 'userId') = 'ACTIVE'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M2', 'measure', 'ACTIVITY'), ka, 'userId') = 'INACTIVE'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M0', 'measure', 'VIGENCY'), ka, 'userId') = 'VIGENT'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M1', 'measure', 'VIGENCY'), ka, 'userId') = 'NOT_VIGENT'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M2', 'measure', 'VIGENCY'), ka, 'userId') = 'VIGENT'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M0', 'measure', 'CONTINUITY'), ka, 'userId') = 'CONTINUOUS'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M1', 'measure', 'CONTINUITY'), ka, 'userId') = 'BROKEN'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M2', 'measure', 'CONTINUITY'), ka, 'userId') = 'BROKEN',
    pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M1', 'measure', 'VIGENCY'), ka, 'userId'));
  perform pg_temp.f0_record('CA.54', 'Estados desconocidos se conservan: KB sin historial = UNKNOWN; KC con M0 sin cumplir = FUTURE',
    pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mkb, 'column', 'M0', 'measure', 'VIGENCY'), kb, 'userId') = 'UNKNOWN'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mkb, 'column', 'M0', 'measure', 'CONTINUITY'), kb, 'userId') = 'UNKNOWN'
    and pg_temp.f72_find(sa, jsonb_build_object('view', 'COHORT', 'month', mkc, 'column', 'M0', 'measure', 'VIGENCY'), kc, 'userId') = 'FUTURE',
    null);
  j := pg_temp.f72(sa, 'FUNNEL', '{"range":"30"}');
  perform pg_temp.f0_record('CA.55', 'Comparación de Super Admin 30 d disponible con >= 5 altas en ambos periodos',
    (j -> 'comparison' ->> 'available')::boolean and (pg_temp.f72_stage(j -> 'comparison', 'ENTRY') ->> 'count')::int >= 5,
    (j -> 'comparison')::text);
  j := pg_temp.f72(sa, 'COHORT', '{"range":"ALL"}');
  txt := j::text || pg_temp.f72(sa, 'FUNNEL', '{"range":"ALL"}')::text;
  perform pg_temp.f0_record('CA.56', 'Agregados de Super Admin sin identificadores; columnas M0..M6 de 30 días',
    position(ka::text in txt) = 0 and position(pg_temp.f0_coach_pid(ka)::text in txt) = 0 and position('F0 ' in txt) = 0
    and j -> 'columns' = '["M0", "M1", "M2", "M3", "M4", "M5", "M6"]'::jsonb and (j ->> 'monthDays')::int = 30, null);
  j := pg_temp.f72(sa, 'DETAIL', jsonb_build_object('view', 'COHORT', 'month', mka, 'column', 'M0', 'measure', 'ACTIVITY'));
  perform pg_temp.f0_record('CA.57', 'Detalle de Super Admin con campos mínimos del coach',
    not exists (select 1 from jsonb_array_elements(j -> 'items') it, jsonb_object_keys(it) kk
      where kk not in ('coachId', 'userId', 'name', 'plan', 'registeredAt', 'licenseAt', 'status')), left(j::text, 300));

  -- ============================================================================================ catálogo
  perform pg_temp.f0_record('CA.60', 'Catálogo: 7 funciones nuevas; la RPC es STABLE, SECURITY DEFINER, search_path vacío y sin DML',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname = 'private' and p.proname like 'genesis_ca\_%') or (n.nspname = 'public' and p.proname = 'genesis_commercial_analytics')) = 7
    and (select p.provolatile = 's' and p.prosecdef and p.proconfig = array['search_path=""']
         and p.prosrc !~* '\m(insert|update|delete|truncate)\M\s'
         from pg_proc p where p.oid = 'public.genesis_commercial_analytics(text,jsonb)'::regprocedure),
    null);
  perform pg_temp.f0_record('CA.61', 'Fuentes excluidas: ninguna función nueva lee diarios, fotos, Women''s, síntomas ni chat',
    not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where ((n.nspname = 'private' and p.proname like 'genesis_ca\_%') or (n.nspname = 'public' and p.proname = 'genesis_commercial_analytics'))
        and p.prosrc ~* '(daily_logs|photo|womens|cycle|symptom|chat|message|journal|diary|triage_zones)'), null);
end
$f72$;

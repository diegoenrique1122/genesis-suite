-- GENESIS F0 · Suite 20 · Reglas comerciales de F0 (topes 5 / 15 / 149 y permisos por plan) — casos (a)–(f).
-- Antes de la migración de F0 esta suite FALLA en los topes y en Evolución (documenta la brecha); después debe pasar.
-- Datos 100 % ficticios dentro de una transacción que se revierte (ver 00_harness.sql).

-- (a) Coach Ignición: 5 atletas activos; el n.º 6 se bloquea. Solo vende Ignición; sin edición de entrenamiento ni nutrición.
do $a$
declare
  ci uuid; x5 uuid; x6 uuid; extra uuid; out text;
begin
  ci := pg_temp.f0_coach('IGNICION', 'a-ci');
  perform pg_temp.f0_fill(ci, 'IGNICION', 4, 'a-seat');
  x5 := pg_temp.f0_athlete(ci, 'IGNICION', 'a-x5');
  x6 := pg_temp.f0_athlete(ci, 'IGNICION', 'a-x6');

  out := pg_temp.f0_as(ci, 'select public.genesis_coach_athlete_capacity()::text');
  perform pg_temp.f0_record('a.1', 'Capacidad informada por el servidor: tope 5, 4 activos',
    out ~ '"limit": 5' and out ~ '"active": 4' and out ~ '"plan": "IGNICION"', left(out, 300));
  perform pg_temp.f0_expect('a.2', 'Activar el atleta n.º 5 se permite',
    pg_temp.f0_as(ci, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''IGNICION'', ''TRAINING'', 4, ''WEEK'', null)::text', x5)), '^OK:');
  perform pg_temp.f0_expect('a.3', 'Activar el atleta n.º 6 se bloquea en servidor',
    pg_temp.f0_as(ci, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''IGNICION'', ''TRAINING'', 4, ''WEEK'', null)::text', x6)), '^ERR:P0001:GENESIS_COACH_ATHLETE_LIMIT_REACHED');
  perform pg_temp.f0_record('a.4', 'El bloqueo no dejó un programa a medias para el n.º 6',
    not exists (select 1 from public.athlete_programs where athlete_id = x6));
  perform pg_temp.f0_expect('a.5', 'Ignición no emite invitaciones Evolución',
    pg_temp.f0_as(ci, 'select public.genesis_coach_create_athlete_invitation(''f0-a-inv-evo@example.test'', ''EVOLUCION'')::text'), '^ERR:.*GENESIS_INVITE_PACKAGE_NOT_AUTHORIZED');
  perform pg_temp.f0_expect('a.6', 'Ignición sí emite invitaciones Ignición',
    pg_temp.f0_as(ci, 'select public.genesis_coach_create_athlete_invitation(''f0-a-inv-ign@example.test'', ''IGNICION'') ->> ''package_tier'''), '^OK:IGNICION$');
  perform pg_temp.f0_expect('a.7', 'Ignición no edita el entrenamiento (gestión básica)',
    pg_temp.f0_as(ci, format('with u as (update public.athletes_profile set coach_note = ''F0'' where id = %L returning 1) select count(*)::text from u', x5)), '^ERR:.*IGNICION cannot override');
  perform pg_temp.f0_expect('a.8', 'Ignición no crea versiones nutricionales (solo lectura)',
    pg_temp.f0_as(ci, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)::text',
      (select id from public.athlete_programs where athlete_id = x5), pg_temp.f0_nutrition_payload('F0 a'))), '^ERR:.*GENESIS_NUTRITION_COACH_FORBIDDEN');
exception when others then
  perform pg_temp.f0_record('a', 'fixture del caso (a)', false, sqlstate || ':' || sqlerrm);
end
$a$;

-- (b) Coach Evolución: edita y aprueba TrainerPro y El Arquitecto; tope 15; sin códigos Élite ni módulos Élite.
do $b$
declare
  ce uuid; ce_pid uuid; y15 uuid; y16 uuid; y17 uuid; z uuid; z_uid uuid; pending uuid; pending_pid uuid;
  prog uuid; v1 uuid; out text; code_elite text; code_evo text; sfx text := left(replace(gen_random_uuid()::text, '-', ''), 10);
begin
  ce := pg_temp.f0_coach('EVOLUCION', 'b-ce');
  ce_pid := pg_temp.f0_coach_pid(ce);
  perform pg_temp.f0_fill(ce, 'EVOLUCION', 14, 'b-seat');
  y15 := pg_temp.f0_athlete(ce, 'EVOLUCION', 'b-y15');
  y16 := pg_temp.f0_athlete(ce, 'EVOLUCION', 'b-y16');
  y17 := pg_temp.f0_athlete(ce, 'IGNICION', 'b-y17');

  -- Tope 15.
  perform pg_temp.f0_expect('b.1', 'Activar el atleta n.º 15 se permite',
    pg_temp.f0_as(ce, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''EVOLUCION'', ''BOTH'', 4, ''WEEK'', null)::text', y15)), '^OK:');
  perform pg_temp.f0_expect('b.2', 'Activar el atleta n.º 16 se bloquea en servidor',
    pg_temp.f0_as(ce, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''EVOLUCION'', ''BOTH'', 4, ''WEEK'', null)::text', y16)), '^ERR:P0001:GENESIS_COACH_ATHLETE_LIMIT_REACHED');
  out := pg_temp.f0_as(ce, 'select public.genesis_coach_athlete_capacity()::text');
  perform pg_temp.f0_record('b.3', 'Capacidad: tope 15, 15 activos, 0 disponibles', out ~ '"limit": 15' and out ~ '"active": 15' and out ~ '"available": 0', left(out, 300));

  -- TrainerPro: editar y aprobar la rutina de su atleta.
  perform pg_temp.f0_expect('b.4', 'Evolución edita y aprueba la rutina en TrainerPro',
    pg_temp.f0_as(ce, format('with u as (update public.athletes_profile set training_plan = %L::jsonb, routine_status = ''APPROVED'', coach_note = ''F0 Evolución'' where id = %L returning routine_status) select string_agg(routine_status, '','') from u',
      '[{"day":1,"title":"F0 Día 1","exercises":[{"name":"Sentadilla","sets":3,"reps":"8","rir":2}]}]', y15)), '^OK:APPROVED$');

  -- El Arquitecto: borrador -> revisión -> aprobación -> selección.
  prog := (select id from public.athlete_programs where athlete_id = y15 and status = 'ACTIVE');
  out := pg_temp.f0_as(ce, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''', prog, pg_temp.f0_nutrition_payload('F0 b')));
  perform pg_temp.f0_expect('b.5', 'Evolución crea un borrador nutricional', out, '^OK:[0-9a-f-]{36}$');
  if out ~ '^OK:[0-9a-f-]{36}$' then
    v1 := substr(out, 4)::uuid;
    perform pg_temp.f0_expect('b.6', 'Evolución envía y aprueba la versión',
      pg_temp.f0_as(ce, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text || public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''F0 Evolución'')::text', prog, v1, prog, v1)), '^OK:');
    perform pg_temp.f0_expect('b.7', 'Evolución selecciona la versión aprobada como vigente',
      pg_temp.f0_as(ce, format('select public.genesis_select_nutrition_version(%L::uuid, %L::uuid, 0)::text', prog, v1)), '^OK:');
  end if;

  -- Sin códigos ni planes Élite.
  perform pg_temp.f0_expect('b.8', 'Evolución no emite invitaciones Élite',
    pg_temp.f0_as(ce, 'select public.genesis_coach_create_athlete_invitation(''f0-b-inv-elite@example.test'', ''ELITE'')::text'), '^ERR:.*GENESIS_INVITE_PACKAGE_NOT_AUTHORIZED');
  perform pg_temp.f0_expect('b.9', 'Evolución sí emite invitaciones Evolución',
    pg_temp.f0_as(ce, 'select public.genesis_coach_create_athlete_invitation(''f0-b-inv-evo@example.test'', ''EVOLUCION'') ->> ''package_tier'''), '^OK:EVOLUCION$');
  perform pg_temp.f0_expect('b.10', 'Evolución no activa programas Élite',
    pg_temp.f0_as(ce, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', y17)), '^ERR:.*GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED');
  perform pg_temp.f0_expect('b.11', 'Evolución no puede subir a un atleta a Élite',
    pg_temp.f0_as(ce, format('with u as (update public.athletes_profile set b2c_plan = ''ELITE'' where id = %L returning 1) select count(*)::text from u', y17)), '^ERR:.*cannot assign requested athlete plan');

  -- Códigos genéricos: el código Élite de un coach Evolución ya no se resuelve ni da de alta.
  code_elite := 'F0E' || sfx;
  code_evo := 'F0V' || sfx;
  update public.coaches_profile set invite_code_elite = code_elite, invite_code_evolucion = code_evo where id = ce_pid;
  pending := pg_temp.f0_user('ATHLETE', 'b-pending');
  pending_pid := (select id from public.athletes_profile where user_id = pending);
  insert into storage.objects (bucket_id, name) values
    ('athlete_evidence', pending_pid || '/week_0/front/f0.webp'),
    ('athlete_evidence', pending_pid || '/week_0/side/f0.webp'),
    ('athlete_evidence', pending_pid || '/week_0/back/f0.webp');
  -- Ruta real del alta: Edge Function genesis-athlete-boundary (service_role) con la sesión del atleta.
  perform pg_temp.f0_expect('b.12', 'El código Élite de un coach Evolución no se resuelve',
    pg_temp.f0_as_service(format('select public.genesis_athlete_resolve_coach_invite(%L::uuid, %L::uuid, %L) ->> ''code''', pending, pg_temp.f0_session(pending), code_elite)), '^OK:INVITE_NOT_FOUND$');
  perform pg_temp.f0_expect('b.13', 'El alta con código Élite de un coach Evolución se rechaza',
    pg_temp.f0_as_service(format('select public.genesis_athlete_complete_onboarding(%L::uuid, %L::uuid, %L, ''F0 Pendiente'', 30, 70, 175, ''Masculino'', ''Recomposición'', null, %L, %L, %L, true)::text',
      pending, pg_temp.f0_session(pending), code_elite, pending_pid || '/week_0/front/f0.webp', pending_pid || '/week_0/side/f0.webp', pending_pid || '/week_0/back/f0.webp')), '^ERR:.*INVALID_OR_UNAUTHORIZED_INVITE_CODE');
  perform pg_temp.f0_expect('b.14', 'El código Evolución del mismo coach sí da de alta (control positivo)',
    pg_temp.f0_as_service(format('select public.genesis_athlete_complete_onboarding(%L::uuid, %L::uuid, %L, ''F0 Pendiente'', 30, 70, 175, ''Masculino'', ''Recomposición'', null, %L, %L, %L, true) ->> ''athlete_plan''',
      pending, pg_temp.f0_session(pending), code_evo, pending_pid || '/week_0/front/f0.webp', pending_pid || '/week_0/side/f0.webp', pending_pid || '/week_0/back/f0.webp')), '^OK:EVOLUCION$');

  -- Módulos Élite: Disciplina, Women's Performance y marca blanca.
  z := pg_temp.f0_athlete(ce, 'ELITE', 'b-legacy-elite', 'FEMALE');
  z_uid := pg_temp.f0_athlete_uid(z);
  perform pg_temp.f0_daily_log_fixture(z_uid, current_date, '{"meals":[]}'::jsonb);
  perform pg_temp.f0_expect('b.15', 'Evolución no lee Disciplina (daily_logs) ni de su propio atleta',
    pg_temp.f0_as(ce, format('select count(*)::text from public.daily_logs where user_id = %L', z_uid)), '^OK:0$');
  perform pg_temp.f0_expect('b.16', 'La atleta no puede compartir Women''s con un coach Evolución',
    pg_temp.f0_as(z_uid, 'select public.genesis_womens_performance_share(''TRAINING'', true)::text'), '^ERR:42501:WOMENS_PERFORMANCE_ACCESS_DENIED');
  -- Consentimiento previo (p. ej. de antes de F0) insertado como fixture para probar la lectura del coach.
  insert into private.womens_performance_shares (athlete_id, coach_id, focus, share_summary) values (z, ce_pid, 'TRAINING', true)
  on conflict (athlete_id) do update set coach_id = excluded.coach_id, focus = excluded.focus, share_summary = true, revoked_at = null;
  perform pg_temp.f0_expect('b.17', 'Evolución no lee Women''s aunque exista un consentimiento previo',
    pg_temp.f0_as(ce, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', z)), '^OK:false$');
  perform pg_temp.f0_expect('b.18', 'Evolución no responde en Women''s',
    pg_temp.f0_as(ce, format('select public.genesis_womens_performance_reply(%L::uuid, (select request_id from private.womens_performance_shares where athlete_id = %L), ''F0'')::text', z, z)), '^ERR:');
  perform pg_temp.f0_expect('b.19', 'Evolución no cambia la identidad visual (marca blanca)',
    pg_temp.f0_as(ce, 'with u as (update public.coaches_profile set theme_id = ''crimson'' where user_id = auth.uid() returning 1) select count(*)::text from u'), '^ERR:42501:GENESIS_WHITE_LABEL_ELITE_REQUIRED');
  perform pg_temp.f0_expect('b.20', 'Evolución no oculta la firma de plataforma',
    pg_temp.f0_as(ce, 'select public.genesis_platform_signature(false)::text'), '^ERR:42501:GENESIS_ELITE_COACH_REQUIRED');
  perform pg_temp.f0_expect('b.21', 'Evolución sí actualiza su nombre (no es marca blanca)',
    pg_temp.f0_as(ce, 'with u as (update public.coaches_profile set full_name = ''F0 Coach Evolución'' where user_id = auth.uid() returning 1) select count(*)::text from u'), '^OK:1$');
exception when others then
  perform pg_temp.f0_record('b', 'fixture del caso (b)', false, sqlstate || ':' || sqlerrm);
end
$b$;

-- (c) Coach Élite: hasta 149 atletas activos; el n.º 150 se bloquea con aviso de estudio de plan a medida.
do $c$
declare
  cl uuid; cl_pid uuid; w149 uuid; w150 uuid; w_uid uuid; out text; v_hint text; v_detail text;
begin
  cl := pg_temp.f0_coach('ELITE', 'c-cl');
  cl_pid := pg_temp.f0_coach_pid(cl);
  perform pg_temp.f0_fill(cl, 'ELITE', 148, 'c-seat');
  w149 := pg_temp.f0_athlete(cl, 'ELITE', 'c-w149');
  w150 := pg_temp.f0_athlete(cl, 'ELITE', 'c-w150');

  perform pg_temp.f0_expect('c.1', 'Activar el atleta n.º 149 se permite',
    pg_temp.f0_as(cl, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', w149)), '^OK:');
  perform pg_temp.f0_expect('c.2', 'Activar el atleta n.º 150 se bloquea en servidor',
    pg_temp.f0_as(cl, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', w150)), '^ERR:P0001:GENESIS_COACH_ATHLETE_LIMIT_REACHED');
  out := pg_temp.f0_as(cl, 'select public.genesis_coach_athlete_capacity()::text');
  perform pg_temp.f0_record('c.3', 'Capacidad: 149/149 y requiere estudio de plan a medida',
    out ~ '"limit": 149' and out ~ '"active": 149' and out ~ '"requires_custom_plan_study": true', left(out, 300));
  begin
    perform private.genesis_assert_coach_capacity(cl_pid, w150);
    v_hint := 'SIN_ERROR';
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint, v_detail = pg_exception_detail;
  end;
  perform pg_temp.f0_record('c.4', 'El rechazo n.º 150 indica estudio de plan a medida (Estudio)',
    v_hint = 'GENESIS_CUSTOM_PLAN_STUDY_REQUIRED' and v_detail ~ '"limit" : 149', coalesce(v_hint, '') || ' ' || coalesce(v_detail, ''));
  perform pg_temp.f0_expect('c.5', 'Élite emite invitaciones Élite',
    pg_temp.f0_as(cl, 'select public.genesis_coach_create_athlete_invitation(''f0-c-inv-elite@example.test'', ''ELITE'') ->> ''package_tier'''), '^OK:ELITE$');
  w_uid := pg_temp.f0_athlete_uid(w149);
  perform pg_temp.f0_daily_log_fixture(w_uid, current_date, '{"meals":[]}'::jsonb);
  perform pg_temp.f0_expect('c.6', 'Élite lee Disciplina de su atleta',
    pg_temp.f0_as(cl, format('select count(*)::text from public.daily_logs where user_id = %L', w_uid)), '^OK:1$');
  perform pg_temp.f0_expect('c.7', 'Élite cambia su identidad visual',
    pg_temp.f0_as(cl, 'with u as (update public.coaches_profile set theme_id = ''crimson'' where user_id = auth.uid() returning 1) select count(*)::text from u'), '^OK:1$');
exception when others then
  perform pg_temp.f0_record('c', 'fixture del caso (c)', false, sqlstate || ':' || sqlerrm);
end
$c$;

-- (d) Coach ajeno: rechazo en servidor/RLS al consultar o editar atletas de otro coach.
do $d$
declare
  a uuid; b uuid; ath uuid; ath_uid uuid; prog uuid;
begin
  a := pg_temp.f0_coach('ELITE', 'd-a');
  b := pg_temp.f0_coach('EVOLUCION', 'd-b');
  ath := pg_temp.f0_athlete(a, 'EVOLUCION', 'd-ath');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);
  perform pg_temp.f0_daily_log_fixture(ath_uid, current_date, '{"meals":[]}'::jsonb);
  insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot)
  values (prog, ath, pg_temp.f0_coach_pid(a), 1, current_date, 'UTC', '{"title":"F0"}'::jsonb);

  perform pg_temp.f0_expect('d.1', 'Ajeno: no lee el perfil', pg_temp.f0_as(b, format('select count(*)::text from public.athletes_profile where id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('d.2', 'Ajeno: no edita la rutina',
    pg_temp.f0_as(b, format('with u as (update public.athletes_profile set training_plan = ''[]''::jsonb where id = %L returning 1) select count(*)::text from u', ath)), '^(OK:0|ERR:)');
  perform pg_temp.f0_expect('d.3', 'Ajeno: no lee programas', pg_temp.f0_as(b, format('select count(*)::text from public.athlete_programs where athlete_id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('d.4', 'Ajeno: no lee sesiones de entrenamiento', pg_temp.f0_as(b, format('select count(*)::text from public.athlete_training_sessions where athlete_id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('d.5', 'Ajeno: no lee Disciplina', pg_temp.f0_as(b, format('select count(*)::text from public.daily_logs where user_id = %L', ath_uid)), '^OK:0$');
  perform pg_temp.f0_expect('d.6', 'Ajeno: no crea dietas', pg_temp.f0_as(b, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)::text', prog, pg_temp.f0_nutrition_payload('F0 d'))), '^ERR:');
  perform pg_temp.f0_expect('d.7', 'Ajeno: no lee el plan nutricional vigente', pg_temp.f0_as(b, format('select coalesce(public.genesis_get_effective_nutrition_plan(%L::uuid, ''EVERY_DAY'') ->> ''effective_plan'', ''null'')', prog)), '^(OK:null$|ERR:)');
  perform pg_temp.f0_expect('d.8', 'Ajeno: no lee fotos del atleta', pg_temp.f0_as(b, format('select count(*)::text from public.athlete_photos where athlete_id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('d.9', 'Ajeno: no activa ni renueva programas', pg_temp.f0_as(b, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''EVOLUCION'', ''BOTH'', 4, ''WEEK'', null)::text', ath)), '^ERR:');
  perform pg_temp.f0_expect('d.10', 'Ajeno: no lee Women''s', pg_temp.f0_as(b, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
exception when others then
  perform pg_temp.f0_record('d', 'fixture del caso (d)', false, sqlstate || ':' || sqlerrm);
end
$d$;

-- (e) Super Admin y coaches ajenos no leen diarios privados de Women's Performance.
do $e$
declare
  sa uuid; owner_coach uuid; other uuid; ath uuid; ath_uid uuid;
begin
  sa := pg_temp.f0_super_admin('e-sa');
  owner_coach := pg_temp.f0_coach('ELITE', 'e-owner');
  other := pg_temp.f0_coach('ELITE', 'e-other');
  ath := pg_temp.f0_athlete(owner_coach, 'ELITE', 'e-ath', 'FEMALE');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  perform pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_checkin(current_date, true, 2::smallint, 2::smallint, array[''FATIGUE'']::text[])::text');
  perform pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_share(''RECOVERY'', true)::text');

  perform pg_temp.f0_expect('e.1', 'Super Admin: lectura de Women''s de la atleta no disponible',
    pg_temp.f0_as(sa, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('e.2', 'Super Admin: tabla privada de diarios denegada', pg_temp.f0_as(sa, 'select count(*)::text from private.womens_performance_checkins'), '^ERR:42501');
  perform pg_temp.f0_expect('e.3', 'Super Admin: tabla privada de consentimientos denegada', pg_temp.f0_as(sa, 'select count(*)::text from private.womens_performance_shares'), '^ERR:42501');
  perform pg_temp.f0_expect('e.4', 'Super Admin: no responde en nombre del coach',
    pg_temp.f0_as(sa, format('select public.genesis_womens_performance_reply(%L::uuid, gen_random_uuid(), ''F0'')::text', ath)), '^ERR:');
  perform pg_temp.f0_expect('e.5', 'Coach ajeno: lectura no disponible',
    pg_temp.f0_as(other, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('e.6', 'Coach asignado Élite: solo lo compartido, sin diario completo',
    pg_temp.f0_as(owner_coach, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'') || ''/'' || ((public.genesis_womens_performance_read(%L::uuid)) ? ''checkins'')::text', ath, ath)), '^OK:true/false$');
exception when others then
  perform pg_temp.f0_record('e', 'fixture del caso (e)', false, sqlstate || ':' || sqlerrm);
end
$e$;

-- (f) Revocar el consentimiento o reasignar el coach corta de inmediato el acceso del coach anterior.
--     Extra: reasignar a un coach sin plazas y renovar sin plazas también se bloquea.
do $f$
declare
  sa uuid; a uuid; b uuid; full_coach uuid; ath uuid; ath_uid uuid; prog uuid; other_ath uuid; renew uuid;
begin
  sa := pg_temp.f0_super_admin('f-sa');
  a := pg_temp.f0_coach('ELITE', 'f-a');
  b := pg_temp.f0_coach('ELITE', 'f-b');
  ath := pg_temp.f0_athlete(a, 'ELITE', 'f-ath', 'FEMALE');
  ath_uid := pg_temp.f0_athlete_uid(ath);
  prog := pg_temp.f0_seat(ath);
  perform pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_checkin(current_date, false, 4::smallint, 4::smallint, array[]::text[])::text');

  perform pg_temp.f0_expect('f.1', 'Consentimiento activo: el coach A lee lo compartido',
    pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_share(''NUTRITION'', false)::text') || '|' ||
    pg_temp.f0_as(a, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:.*\|OK:true$');
  perform pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_share(null, false)::text');
  perform pg_temp.f0_expect('f.2', 'Tras revocar, el coach A deja de leer al instante',
    pg_temp.f0_as(a, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');

  perform pg_temp.f0_as(ath_uid, 'select public.genesis_womens_performance_share(''TRAINING'', true)::text');
  perform pg_temp.f0_expect('f.3', 'Super Admin reasigna la atleta al coach B',
    pg_temp.f0_as(sa, format('with u as (update public.athletes_profile set coach_id = %L where id = %L returning 1) select count(*)::text from u', pg_temp.f0_coach_pid(b), ath)), '^OK:1$');
  perform pg_temp.f0_expect('f.4', 'Coach anterior: sin Women''s', pg_temp.f0_as(a, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');
  perform pg_temp.f0_expect('f.5', 'Coach anterior: sin perfil', pg_temp.f0_as(a, format('select count(*)::text from public.athletes_profile where id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('f.6', 'Coach anterior: sin programas', pg_temp.f0_as(a, format('select count(*)::text from public.athlete_programs where athlete_id = %L', ath)), '^OK:0$');
  perform pg_temp.f0_expect('f.7', 'Coach nuevo: Women''s exige un consentimiento nuevo', pg_temp.f0_as(b, format('select (public.genesis_womens_performance_read(%L::uuid) ->> ''available'')', ath)), '^OK:false$');

  full_coach := pg_temp.f0_coach('IGNICION', 'f-full');
  perform pg_temp.f0_fill(full_coach, 'IGNICION', 5, 'f-full-seat');
  other_ath := pg_temp.f0_athlete(a, 'IGNICION', 'f-move');
  perform pg_temp.f0_seat(other_ath);
  perform pg_temp.f0_expect('f.8', 'Reasignar un atleta activo a un coach sin plazas se bloquea',
    pg_temp.f0_as(sa, format('with u as (update public.athletes_profile set coach_id = %L where id = %L returning 1) select count(*)::text from u', pg_temp.f0_coach_pid(full_coach), other_ath)), '^ERR:P0001:GENESIS_COACH_ATHLETE_LIMIT_REACHED');

  -- Renovación al tope: el programa del 5.º atleta vence, entra otro y la renovación del vencido se bloquea.
  renew := (select ap.id from public.athletes_profile ap where ap.coach_id = pg_temp.f0_coach_pid(full_coach) order by ap.created_at limit 1);
  update public.athlete_programs set starts_at = now() - interval '30 days', ends_at = now() - interval '1 hour' where athlete_id = renew;
  perform pg_temp.f0_seat(pg_temp.f0_athlete(full_coach, 'IGNICION', 'f-full-new'));
  perform pg_temp.f0_expect('f.9', 'Renovar un programa vencido sin plazas libres se bloquea',
    pg_temp.f0_as(full_coach, format('select public.genesis_coach_activate_athlete_program(%L::uuid, ''IGNICION'', ''TRAINING'', 4, ''WEEK'', null)::text', renew)), '^ERR:P0001:GENESIS_COACH_ATHLETE_LIMIT_REACHED');
exception when others then
  perform pg_temp.f0_record('f', 'fixture del caso (f)', false, sqlstate || ':' || sqlerrm);
end
$f$;

-- (g) Disciplina exclusiva Élite en TODAS las vías de lectura del coach, sin quitar el acceso de la atleta:
--     daily_logs, athlete_daily_metrics, resumen de actividad del roster, fotos de comidas en Storage y discipline_metrics.
do $g$
declare
  ce uuid; cl uuid; z uuid; z_uid uuid; w uuid; w_uid uuid; out text;
  payload jsonb := jsonb_build_object(
    'time_zone', 'America/New_York',
    'metrics', jsonb_build_object('water', '2', 'sleep', '7', 'steps', '6000'),
    'training', jsonb_build_object('completed', 'NO'),
    'meals', jsonb_build_array(jsonb_build_object('meal_num', 1, 'status', 'PENDING')));
begin
  ce := pg_temp.f0_coach('EVOLUCION', 'g-ce');
  cl := pg_temp.f0_coach('ELITE', 'g-cl');
  z := pg_temp.f0_athlete(ce, 'ELITE', 'g-z', 'FEMALE');
  z_uid := pg_temp.f0_athlete_uid(z);
  w := pg_temp.f0_athlete(cl, 'ELITE', 'g-w', 'FEMALE');
  w_uid := pg_temp.f0_athlete_uid(w);
  insert into storage.objects (bucket_id, name) values
    ('athlete_evidence', z || '/daily_meals/f0.webp'),
    ('athlete_evidence', z || '/week_0/front/f0.webp'),
    ('athlete_evidence', w || '/daily_meals/f0.webp');
  insert into public.athlete_daily_metrics (athlete_id, date, steps, sleep_hours)
  values (z, current_date, 7000, 7.5), (w, current_date, 8000, 8.0);

  -- La atleta registra su Disciplina con la RPC real (su acceso legítimo no cambia).
  if not pg_temp.f0_discipline_legacy_retired() then
    perform pg_temp.f0_expect('g.1', 'Atleta (coach Evolución) guarda su registro diario',
      pg_temp.f0_as(z_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload)), '^OK:');
    perform pg_temp.f0_expect('g.2', 'Atleta (coach Élite) guarda su registro diario',
      pg_temp.f0_as(w_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload)), '^OK:');
  else
    -- F3.1: el camino antiguo está retirado; el registro diario se guarda por la vía vigente (public.genesis_discipline).
    perform pg_temp.f0_record('g.1', 'Atleta (coach Evolución) guarda su registro diario (vía F3; el camino antiguo, retirado)',
      pg_temp.f0_discipline(z_uid, 'SAVE_HABITS', (statement_timestamp() at time zone 'America/New_York')::date,
        '{"expected_revision":0,"water":"2","sleep":"7","steps":"6000","device_time_zone":"America/New_York"}') ~ '^OK:'
      and pg_temp.f0_as(z_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED');
    perform pg_temp.f0_record('g.2', 'Atleta (coach Élite) guarda su registro diario (vía F3; el camino antiguo, retirado)',
      pg_temp.f0_discipline(w_uid, 'SAVE_HABITS', (statement_timestamp() at time zone 'America/New_York')::date,
        '{"expected_revision":0,"water":"2","sleep":"7","steps":"6000","device_time_zone":"America/New_York"}') ~ '^OK:'
      and pg_temp.f0_as(w_uid, format('select public.save_daily_discipline_checkin(%L::jsonb)::text', payload)) ~ 'GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED');
  end if;

  -- Resumen discipline_metrics: ya no viaja en el perfil; se lee por la RPC autorizada.
  perform pg_temp.f0_expect('g.3', 'El perfil ya no expone el resumen de Disciplina (columna vacía)',
    pg_temp.f0_as(ce, format('select coalesce(discipline_metrics::text, ''null'') from public.athletes_profile where id = %L', z)), '^OK:null$');
  perform pg_temp.f0_expect('g.4', 'La atleta lee su propio resumen de Disciplina',
    pg_temp.f0_as(z_uid, 'select (public.genesis_discipline_snapshot() is not null)::text'), '^OK:true$');
  perform pg_temp.f0_expect('g.5', 'Coach Evolución: resumen de Disciplina denegado',
    pg_temp.f0_as(ce, format('select public.genesis_discipline_snapshot(%L::uuid)::text', z)), '^ERR:42501:GENESIS_DISCIPLINE_ACCESS_DENIED');
  perform pg_temp.f0_expect('g.6', 'Coach Élite: lee el resumen de su atleta',
    pg_temp.f0_as(cl, format('select (public.genesis_discipline_snapshot(%L::uuid) is not null)::text', w)), '^OK:true$');
  perform pg_temp.f0_expect('g.7', 'Coach Élite: no lee el resumen de un atleta ajeno',
    pg_temp.f0_as(cl, format('select public.genesis_discipline_snapshot(%L::uuid)::text', z)), '^ERR:42501:GENESIS_DISCIPLINE_ACCESS_DENIED');

  -- Fotos de comidas en Storage.
  perform pg_temp.f0_expect('g.8', 'Atleta: ve su foto de comida',
    pg_temp.f0_as(z_uid, format('select count(*)::text from storage.objects where bucket_id = ''athlete_evidence'' and name = %L', z || '/daily_meals/f0.webp')), '^OK:1$');
  perform pg_temp.f0_expect('g.9', 'Coach Evolución: no ve la foto de comida de su atleta',
    pg_temp.f0_as(ce, format('select count(*)::text from storage.objects where bucket_id = ''athlete_evidence'' and name = %L', z || '/daily_meals/f0.webp')), '^OK:0$');
  perform pg_temp.f0_expect('g.10', 'Coach Evolución: sigue viendo las fotos del alta (no son Disciplina)',
    pg_temp.f0_as(ce, format('select count(*)::text from storage.objects where bucket_id = ''athlete_evidence'' and name = %L', z || '/week_0/front/f0.webp')), '^OK:1$');
  perform pg_temp.f0_expect('g.11', 'Coach Élite: ve la foto de comida de su atleta',
    pg_temp.f0_as(cl, format('select count(*)::text from storage.objects where bucket_id = ''athlete_evidence'' and name = %L', w || '/daily_meals/f0.webp')), '^OK:1$');

  -- Telemetría y actividad del roster.
  perform pg_temp.f0_expect('g.12', 'Atleta: lee su telemetría', pg_temp.f0_as(z_uid, format('select count(*)::text from public.athlete_daily_metrics where athlete_id = %L', z)), '^OK:1$');
  perform pg_temp.f0_expect('g.13', 'Coach Evolución: no lee la telemetría', pg_temp.f0_as(ce, format('select count(*)::text from public.athlete_daily_metrics where athlete_id = %L', z)), '^OK:0$');
  perform pg_temp.f0_expect('g.14', 'Coach Élite: lee la telemetría de su atleta', pg_temp.f0_as(cl, format('select count(*)::text from public.athlete_daily_metrics where athlete_id = %L', w)), '^OK:1$');
  perform pg_temp.f0_expect('g.15', 'Roster de Evolución: sin fechas ni cumplimiento de Disciplina',
    pg_temp.f0_as(ce, format('select coalesce(last_manual_date::text, ''-'') || ''/'' || coalesce(manual_compliance_score::text, ''-'') || ''/'' || coalesce(last_wearable_date::text, ''-'') from public.get_coach_roster_activity() where athlete_id = %L', z)), '^OK:-/-/-$');
  perform pg_temp.f0_expect('g.16', 'Roster de Élite: con fechas de Disciplina y telemetría',
    pg_temp.f0_as(cl, format('select (last_manual_date is not null and last_wearable_date is not null)::text from public.get_coach_roster_activity() where athlete_id = %L', w)), '^OK:true$');
exception when others then
  perform pg_temp.f0_record('g', 'fixture del caso (g)', false, sqlstate || ':' || sqlerrm);
end
$g$;

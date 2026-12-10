-- GENESIS F7.4 de diciembre · Suite 20 · Insignias personalizadas del Coach Élite y vitrina del atleta.
-- Arnés de F0 en UNA transacción que se revierte siempre (cuentas f0-*@example.test). Cada permiso se prueba por los dos lados:
-- el autorizado y el que debe quedar excluido. Política de receptor B (decisión de Diego, 9 dic 2026): cualquier atleta activo
-- y asignado al Coach Élite, de cualquier plan. La concurrencia real (varias conexiones) está en scripts/lab/f74-concurrency.mjs.

create function pg_temp.cb(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as(p_uid, format('select public.genesis_coach_badges(%L, %L::jsonb)::text', p_action, p_payload::text));
  if v_out like 'OK:%' then return nullif(substr(v_out, 4), '')::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;

create function pg_temp.cb_err(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns text language sql as $$
  select coalesce(pg_temp.cb(p_uid, p_action, p_payload) ->> 'error', 'NO_ERROR');
$$;

create function pg_temp.cb_tpl(p_uid uuid, p_title text, p_icon text default 'MEDAL', p_accent text default 'GOLD',
  p_description text default null) returns uuid language plpgsql as $$
declare j jsonb;
begin
  j := pg_temp.cb(p_uid, 'TEMPLATE_CREATE', jsonb_build_object('title', p_title, 'icon', p_icon, 'accent', p_accent, 'description', p_description));
  if j ? 'error' then raise exception 'cb_tpl %: %', p_title, j ->> 'error'; end if;
  return (j -> 'template' ->> 'id')::uuid;
end;
$$;

create function pg_temp.cb_award(p_uid uuid, p_template uuid, p_athlete uuid, p_note text default null, p_request uuid default null)
returns jsonb language sql as $$
  select pg_temp.cb(p_uid, 'AWARD', jsonb_build_object('templateId', p_template, 'athleteId', p_athlete, 'note', p_note,
    'requestId', coalesce(p_request, gen_random_uuid())));
$$;

create function pg_temp.cb_rev(p_template uuid) returns integer language sql as $$
  select revision from private.coach_badge_templates where id = p_template;
$$;

-- Huella de todo lo que NO es F7.4: filas por tabla de public/private y contenido de cuentas, perfiles y programas.
create function pg_temp.cb_footprint() returns text language plpgsql as $$
declare r record; acc text := ''; n bigint;
begin
  for r in select c.oid::regclass::text as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
           where s.nspname in ('public', 'private') and c.relkind = 'r' and c.relname not like 'coach\_badge\_%' order by 1 loop
    execute format('select count(*) from %s', r.t) into n;
    acc := acc || r.t || '=' || n || ';';
  end loop;
  return md5(acc || (select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') from public.users_master x)
    || (select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') from public.coaches_profile x)
    || (select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') from public.athletes_profile x)
    || (select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') from public.athlete_programs x));
end $$;

create temp table cbk (k text primary key, v text not null);
create function pg_temp.cbv(p_k text) returns uuid language sql as $$ select v::uuid from cbk where k = p_k; $$;

-- ------------------------------------------------------------------------------------------------ datos
do $setup$
declare
  ce uuid; ce2 uuid; cv uuid; ci uuid; sa uuid; cs uuid;
  ae uuid; av uuid; ai uuid; anop uuid; aexp uuid; apau uuid; asch uuid; asus uuid; be uuid; ae_uid uuid; asus_uid uuid;
begin
  ce := pg_temp.f0_coach('ELITE', 'cb-ce');
  ce2 := pg_temp.f0_coach('ELITE', 'cb-ce2');
  cv := pg_temp.f0_coach('EVOLUCION', 'cb-cv');
  ci := pg_temp.f0_coach('IGNICION', 'cb-ci');
  cs := pg_temp.f0_coach('ELITE', 'cb-cs');
  sa := pg_temp.f0_super_admin('cb-sa');
  update public.coaches_profile set full_name = 'Coach Elite CB', instagram_handle = '@cb.brand' where user_id = ce;
  update public.coaches_profile set full_name = 'Coach Elite Dos', instagram_handle = 'bad..handle' where user_id = ce2;
  ae := pg_temp.f0_athlete(ce, 'ELITE', 'cb-ae');
  av := pg_temp.f0_athlete(ce, 'EVOLUCION', 'cb-av');
  ai := pg_temp.f0_athlete(ce, 'IGNICION', 'cb-ai');
  anop := pg_temp.f0_athlete(ce, 'ELITE', 'cb-anop');
  aexp := pg_temp.f0_athlete(ce, 'ELITE', 'cb-aexp');
  apau := pg_temp.f0_athlete(ce, 'EVOLUCION', 'cb-apau');
  asch := pg_temp.f0_athlete(ce, 'IGNICION', 'cb-asch');
  asus := pg_temp.f0_athlete(ce, 'ELITE', 'cb-asus');
  be := pg_temp.f0_athlete(ce2, 'ELITE', 'cb-be');
  perform pg_temp.f0_seat(ae); perform pg_temp.f0_seat(av); perform pg_temp.f0_seat(ai); perform pg_temp.f0_seat(asus);
  perform pg_temp.f0_seat(be);
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, status)
  values
    (aexp, pg_temp.f0_coach_pid(ce), 'ELITE', 'BOTH', 4, 'WEEK', now() - interval '40 days', now() - interval '12 days', 'ACTIVE'),
    (apau, pg_temp.f0_coach_pid(ce), 'EVOLUCION', 'BOTH', 4, 'WEEK', now() - interval '3 days', now() + interval '25 days', 'PAUSED'),
    (asch, pg_temp.f0_coach_pid(ce), 'IGNICION', 'TRAINING', 4, 'WEEK', now() + interval '3 days', now() + interval '31 days', 'SCHEDULED');
  asus_uid := pg_temp.f0_athlete_uid(asus);
  update public.users_master set account_status = 'SUSPENDED' where id = asus_uid;
  ae_uid := pg_temp.f0_athlete_uid(ae);
  insert into cbk values ('ce', ce), ('ce2', ce2), ('cv', cv), ('ci', ci), ('cs', cs), ('sa', sa), ('ae', ae), ('av', av), ('ai', ai),
    ('anop', anop), ('aexp', aexp), ('apau', apau), ('asch', asch), ('asus', asus), ('be', be), ('ae_uid', ae_uid),
    ('av_uid', pg_temp.f0_athlete_uid(av)), ('be_uid', pg_temp.f0_athlete_uid(be)), ('ai_uid', pg_temp.f0_athlete_uid(ai));
end
$setup$;

-- ------------------------------------------------------------------------------------------------ permisos
do $perm$
declare ce uuid := pg_temp.cbv('ce'); out text; j jsonb;
begin
  perform pg_temp.f0_expect('CB.00', 'Sin identidad: rechazo 42501 GENESIS_BADGES_AUTH_REQUIRED',
    pg_temp.cb_err(null, 'COACH_OVERVIEW'), '^ERR:42501:GENESIS_BADGES_AUTH_REQUIRED');
  perform pg_temp.f0_expect('CB.01a', 'Super Admin: sin acciones de coach (COACH_REQUIRED)',
    pg_temp.cb_err(pg_temp.cbv('sa'), 'COACH_OVERVIEW'), '^ERR:42501:GENESIS_BADGES_COACH_REQUIRED');
  perform pg_temp.f0_expect('CB.01b', 'Super Admin: no entrega en nombre de un coach (AWARD → COACH_REQUIRED)',
    pg_temp.cb_err(pg_temp.cbv('sa'), 'AWARD', jsonb_build_object('templateId', gen_random_uuid(), 'athleteId', pg_temp.cbv('ae'),
      'requestId', gen_random_uuid())), '^ERR:42501:GENESIS_BADGES_COACH_REQUIRED');
  perform pg_temp.f0_expect('CB.01c', 'Super Admin: sin vitrina (MY_BADGES → ATHLETE_REQUIRED)',
    pg_temp.cb_err(pg_temp.cbv('sa'), 'MY_BADGES'), '^ERR:42501:GENESIS_BADGES_ATHLETE_REQUIRED');
  perform pg_temp.f0_expect('CB.02a', 'Coach Evolución: ELITE_REQUIRED (vista)',
    pg_temp.cb_err(pg_temp.cbv('cv'), 'COACH_OVERVIEW'), '^ERR:42501:GENESIS_BADGES_ELITE_REQUIRED');
  perform pg_temp.f0_expect('CB.02b', 'Coach Ignición: ELITE_REQUIRED (crear)',
    pg_temp.cb_err(pg_temp.cbv('ci'), 'TEMPLATE_CREATE', '{"title":"Constancia","icon":"MEDAL","accent":"GOLD"}'),
    '^ERR:42501:GENESIS_BADGES_ELITE_REQUIRED');
  j := pg_temp.cb(ce, 'COACH_OVERVIEW');
  perform pg_temp.f0_record('CB.02c', 'Coach Élite: autorizado (vista con parámetros: tope 24, política B)',
    (j -> 'params' ->> 'maxActiveTemplates')::int = 24 and j -> 'params' ->> 'recipientPolicy' = 'ASSIGNED_ACTIVE_ANY_PLAN', j::text);
  update public.users_master set account_status = 'SUSPENDED' where id = pg_temp.cbv('cs');
  perform pg_temp.f0_expect('CB.03', 'Coach Élite con la cuenta suspendida: AUTH_REQUIRED',
    pg_temp.cb_err(pg_temp.cbv('cs'), 'COACH_OVERVIEW'), '^ERR:42501:GENESIS_BADGES_AUTH_REQUIRED');
  perform pg_temp.f0_expect('CB.04', 'Atleta: sin acciones de coach (COACH_REQUIRED)',
    pg_temp.cb_err(pg_temp.cbv('ae_uid'), 'TEMPLATE_CREATE', '{"title":"Constancia","icon":"MEDAL","accent":"GOLD"}'),
    '^ERR:42501:GENESIS_BADGES_COACH_REQUIRED');
  perform pg_temp.f0_expect('CB.05a', 'Cliente autenticado: sin lectura directa de las plantillas',
    pg_temp.f0_as(ce, 'select count(*)::text from private.coach_badge_templates'), '^ERR:42501:');
  perform pg_temp.f0_expect('CB.05b', 'Cliente autenticado: sin escritura directa de entregas',
    pg_temp.f0_as(ce, format('insert into private.coach_badge_awards (athlete_id, request_id, award_day, award_time_zone, title, icon, accent) values (%L, gen_random_uuid(), current_date, %L, %L, %L, %L) returning id::text',
      pg_temp.cbv('ae'), 'UTC', 'Hackeo', 'MEDAL', 'GOLD')), '^ERR:42501:');
  perform pg_temp.f0_expect('CB.05c', 'Cliente autenticado: sin EXECUTE en las auxiliares privadas',
    pg_temp.f0_as(ce, format('select private.genesis_cb_ineligible_reason(%L, %L)', pg_temp.f0_coach_pid(ce), pg_temp.cbv('ae'))), '^ERR:42501:');
  perform pg_temp.f0_record('CB.05d', 'anon sin EXECUTE en la RPC; authenticated con EXECUTE',
    not has_function_privilege('anon', 'public.genesis_coach_badges(text,jsonb)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.genesis_coach_badges(text,jsonb)', 'EXECUTE'));
  perform pg_temp.f0_expect('CB.06a', 'Payload que no es objeto: INVALID_INPUT:payload',
    pg_temp.cb_err(ce, 'COACH_OVERVIEW', '[1,2]'), '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:payload');
  perform pg_temp.f0_expect('CB.06b', 'Título de 2 caracteres: INVALID_INPUT:title',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":"Ok","icon":"MEDAL","accent":"GOLD"}'), '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:title');
  perform pg_temp.f0_expect('CB.06c', 'Título de 49 caracteres: INVALID_INPUT:title',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', jsonb_build_object('title', repeat('x', 49), 'icon', 'MEDAL', 'accent', 'GOLD')),
    '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:title');
  perform pg_temp.f0_expect('CB.06d', 'Título con salto de línea (carácter de control): INVALID_INPUT:title',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', jsonb_build_object('title', E'Cons\ntancia', 'icon', 'MEDAL', 'accent', 'GOLD')),
    '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:title');
  perform pg_temp.f0_expect('CB.06e', 'Icono fuera del catálogo: INVALID_INPUT:icon',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":"Constancia","icon":"SKULL","accent":"GOLD"}'), '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:icon');
  perform pg_temp.f0_expect('CB.06f', 'Acento fuera del catálogo: INVALID_INPUT:accent',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":"Constancia","icon":"MEDAL","accent":"#ff0000"}'), '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:accent');
  perform pg_temp.f0_expect('CB.06g', 'Descripción de 141 caracteres: INVALID_INPUT:description',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', jsonb_build_object('title', 'Constancia', 'icon', 'MEDAL', 'accent', 'GOLD', 'description', repeat('d', 141))),
    '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:description');
  perform pg_temp.f0_expect('CB.06h', 'Título numérico (tipo inválido antes de convertir): INVALID_INPUT:title',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":12345,"icon":"MEDAL","accent":"GOLD"}'), '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:title');
  perform pg_temp.f0_expect('CB.06i', 'Identificador que no es UUID: INVALID_INPUT:templateId (sin intentar convertirlo)',
    pg_temp.cb_err(ce, 'AWARD', jsonb_build_object('templateId', 'x''; drop table x;--', 'athleteId', pg_temp.cbv('ae'), 'requestId', gen_random_uuid())),
    '^ERR:22023:GENESIS_BADGES_INVALID_INPUT:templateId');
  perform pg_temp.f0_expect('CB.07', 'Acción desconocida: ACTION_INVALID',
    pg_temp.cb_err(ce, 'DELETE_ALL'), '^ERR:22023:GENESIS_BADGES_ACTION_INVALID');
end
$perm$;

-- ------------------------------------------------------------------------------------------------ plantillas
do $tpl$
declare ce uuid := pg_temp.cbv('ce'); ce2 uuid := pg_temp.cbv('ce2'); j jsonb; t1 uuid; t2 uuid; i integer; out text; rev integer;
begin
  j := pg_temp.cb(ce, 'TEMPLATE_CREATE', '{"title":"  Constancia de hierro  ","description":" Cuatro semanas seguidas ","icon":"CALENDAR_CHECK","accent":"GOLD"}');
  t1 := (j -> 'template' ->> 'id')::uuid;
  perform pg_temp.f0_record('CB.10', 'Crear: correcto, recorta espacios, revisión 1 y activas = 1',
    j ->> 'outcome' = 'CREATED' and j -> 'template' ->> 'title' = 'Constancia de hierro'
    and j -> 'template' ->> 'description' = 'Cuatro semanas seguidas' and (j -> 'template' ->> 'revision')::int = 1
    and (j ->> 'activeCount')::int = 1, j::text);
  perform pg_temp.f0_expect('CB.11', 'Título activo repetido (sin distinguir mayúsculas): TITLE_TAKEN',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":"CONSTANCIA DE HIERRO","icon":"MEDAL","accent":"SKY"}'), 'GENESIS_BADGES_TITLE_TAKEN');
  perform pg_temp.f0_record('CB.11b', 'Otro coach puede usar el mismo título (unicidad por coach)',
    pg_temp.cb(ce2, 'TEMPLATE_CREATE', '{"title":"Constancia de hierro","icon":"MEDAL","accent":"SKY"}') ->> 'outcome' = 'CREATED');
  for i in 2..24 loop
    perform pg_temp.cb_tpl(ce, 'Plantilla ' || i);
  end loop;
  perform pg_temp.f0_expect('CB.12a', 'Con 24 activas, la 25.ª se rechaza (TEMPLATE_LIMIT)',
    pg_temp.cb_err(ce, 'TEMPLATE_CREATE', '{"title":"Plantilla 25","icon":"MEDAL","accent":"GOLD"}'), 'GENESIS_BADGES_TEMPLATE_LIMIT');
  t2 := (select id from private.coach_badge_templates where coach_id = pg_temp.f0_coach_pid(ce) and title = 'Plantilla 24');
  j := pg_temp.cb(ce, 'TEMPLATE_ARCHIVE', jsonb_build_object('templateId', t2, 'revision', pg_temp.cb_rev(t2)));
  perform pg_temp.f0_record('CB.12b', 'Archivar libera un hueco: la 25.ª se crea',
    j ->> 'outcome' = 'ARCHIVED' and pg_temp.cb(ce, 'TEMPLATE_CREATE', '{"title":"Plantilla 25","icon":"MEDAL","accent":"GOLD"}') ->> 'outcome' = 'CREATED');
  perform pg_temp.f0_expect('CB.12c', 'Restaurar con 24 activas: TEMPLATE_LIMIT (archivado intacto)',
    pg_temp.cb_err(ce, 'TEMPLATE_RESTORE', jsonb_build_object('templateId', t2, 'revision', pg_temp.cb_rev(t2))), 'GENESIS_BADGES_TEMPLATE_LIMIT');
  perform pg_temp.f0_record('CB.12d', 'La vista separa 24 activas y 1 archivada',
    (pg_temp.cb(ce, 'COACH_OVERVIEW') ->> 'activeCount')::int = 24
    and jsonb_array_length(pg_temp.cb(ce, 'COACH_OVERVIEW') -> 'archived') = 1
    and jsonb_array_length(pg_temp.cb(ce, 'COACH_OVERVIEW') -> 'templates') = 24);
  -- Edición con control de revisión.
  rev := pg_temp.cb_rev(t1);
  perform pg_temp.f0_expect('CB.14a', 'Editar con una revisión antigua: TEMPLATE_STALE',
    pg_temp.cb_err(ce, 'TEMPLATE_UPDATE', jsonb_build_object('templateId', t1, 'revision', rev + 5, 'title', 'Constancia', 'icon', 'MEDAL', 'accent', 'GOLD')),
    'GENESIS_BADGES_TEMPLATE_STALE');
  perform pg_temp.f0_record('CB.14b', 'Editar sin cambios: UNCHANGED y la revisión no sube',
    pg_temp.cb(ce, 'TEMPLATE_UPDATE', jsonb_build_object('templateId', t1, 'revision', rev, 'title', 'Constancia de hierro',
      'description', 'Cuatro semanas seguidas', 'icon', 'CALENDAR_CHECK', 'accent', 'GOLD')) ->> 'outcome' = 'UNCHANGED'
    and pg_temp.cb_rev(t1) = rev);
  perform pg_temp.f0_expect('CB.14c', 'Coach ajeno: no puede editar la plantilla (NOT_FOUND)',
    pg_temp.cb_err(ce2, 'TEMPLATE_UPDATE', jsonb_build_object('templateId', t1, 'revision', rev, 'title', 'Robada', 'icon', 'MEDAL', 'accent', 'GOLD')),
    'GENESIS_BADGES_TEMPLATE_NOT_FOUND');
  perform pg_temp.f0_record('CB.14d', 'Coach ajeno: no ve las plantillas de otro coach',
    not exists (select 1 from jsonb_array_elements(pg_temp.cb(ce2, 'COACH_OVERVIEW') -> 'templates') t where t ->> 'id' = t1::text));
  insert into cbk values ('t1', t1), ('t24', t2);
end
$tpl$;

-- ------------------------------------------------------------------------------------------------ entregas
do $award$
declare
  ce uuid := pg_temp.cbv('ce'); ce2 uuid := pg_temp.cbv('ce2'); t1 uuid := pg_temp.cbv('t1'); t24 uuid := pg_temp.cbv('t24');
  j jsonb; j2 uuid; req uuid := gen_random_uuid(); n integer; out text; rev integer; tz text; fp text := pg_temp.cb_footprint();
begin
  j := pg_temp.cb_award(ce, t1, pg_temp.cbv('ae'), '  ¡Gran mes!  ', req);
  perform pg_temp.f0_record('CB.20', 'Entregar a un atleta Élite activo y asignado: AWARDED con copia visible y nota recortada',
    j ->> 'outcome' = 'AWARDED' and j -> 'award' ->> 'title' = 'Constancia de hierro' and j -> 'award' ->> 'icon' = 'CALENDAR_CHECK'
    and j -> 'award' ->> 'note' = '¡Gran mes!' and j -> 'award' ->> 'awardTimeZone' = 'UTC'
    and j -> 'award' ->> 'awardDay' = (now() at time zone 'UTC')::date::text, j::text);
  insert into cbk values ('award1', j -> 'award' ->> 'id');
  perform pg_temp.f0_record('CB.21a', 'Política B: un atleta Evolución activo y asignado la recibe',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('av')) ->> 'outcome' = 'AWARDED');
  perform pg_temp.f0_record('CB.21b', 'Política B: un atleta Ignición activo y asignado la recibe',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('ai')) ->> 'outcome' = 'AWARDED');
  perform pg_temp.f0_record('CB.21c', 'Programa PAUSED vigente (ocupa plaza en F0): la recibe',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('apau')) ->> 'outcome' = 'AWARDED');
  perform pg_temp.f0_record('CB.21d', 'Programa SCHEDULED vigente (ocupa plaza en F0): la recibe',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('asch')) ->> 'outcome' = 'AWARDED');
  perform pg_temp.f0_record('CB.20b', 'Cinco entregas no escriben nada fuera de F7.4 (sin avisos, correos, colas ni cambios de cuentas, perfiles o programas)',
    pg_temp.cb_footprint() = fp);
  perform pg_temp.f0_expect('CB.22a', 'Excluido: atleta de otro coach (NOT_ASSIGNED)',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('be')) ->> 'error', 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NOT_ASSIGNED');
  perform pg_temp.f0_expect('CB.22b', 'Excluido: atleta asignado sin programa (NO_ACTIVE_PROGRAM)',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('anop')) ->> 'error', 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NO_ACTIVE_PROGRAM');
  perform pg_temp.f0_expect('CB.22c', 'Excluido: atleta con el programa vencido (NO_ACTIVE_PROGRAM)',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('aexp')) ->> 'error', 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NO_ACTIVE_PROGRAM');
  perform pg_temp.f0_expect('CB.22d', 'Excluido: atleta con la cuenta suspendida (ACCOUNT_INACTIVE)',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('asus')) ->> 'error', 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:ACCOUNT_INACTIVE');
  perform pg_temp.f0_expect('CB.22e', 'Excluido: plantilla de otro coach (NOT_FOUND)',
    pg_temp.cb_award(ce2, t1, pg_temp.cbv('be')) ->> 'error', 'GENESIS_BADGES_TEMPLATE_NOT_FOUND');
  perform pg_temp.f0_expect('CB.22f', 'Excluido: plantilla archivada (TEMPLATE_ARCHIVED)',
    pg_temp.cb_award(ce, t24, pg_temp.cbv('ae')) ->> 'error', 'GENESIS_BADGES_TEMPLATE_ARCHIVED');
  perform pg_temp.f0_expect('CB.22g', 'Nota de 181 caracteres: INVALID_INPUT:note',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('ae'), repeat('n', 181)) ->> 'error', 'GENESIS_BADGES_INVALID_INPUT:note');
  -- Destinatarios: los elegibles y los excluidos con su motivo, solo de la cartera actual.
  j := pg_temp.cb(ce, 'COACH_RECIPIENTS');
  perform pg_temp.f0_record('CB.22h', 'Destinatarios: 5 elegibles (Élite, Evolución, Ignición, PAUSED, SCHEDULED) y 3 excluidos con motivo; nunca los de otro coach',
    (select count(*) from jsonb_array_elements(j -> 'items') x where (x ->> 'eligible')::boolean) = 5
    and (select count(*) from jsonb_array_elements(j -> 'items') x where not (x ->> 'eligible')::boolean) = 3
    and not exists (select 1 from jsonb_array_elements(j -> 'items') x where x ->> 'id' = pg_temp.cbv('be')::text), j::text);
  perform pg_temp.f0_record('CB.22i', 'Destinatario concreto de otro coach: NOT_ASSIGNED sin revelar el nombre',
    (pg_temp.cb(ce, 'COACH_RECIPIENTS', jsonb_build_object('athleteId', pg_temp.cbv('be'))) -> 'items' -> 0) = jsonb_build_object(
      'id', pg_temp.cbv('be'), 'name', null, 'plan', null, 'eligible', false, 'reason', 'NOT_ASSIGNED'));

  -- Repeticiones: misma solicitud, otra solicitud el mismo día, solicitud reutilizada.
  n := (select count(*) from private.coach_badge_awards);
  j := pg_temp.cb_award(ce, t1, pg_temp.cbv('ae'), 'otra nota', req);
  perform pg_temp.f0_record('CB.23a', 'Reintento con la misma solicitud: ALREADY_AWARDED, sameRequest y sin fila nueva',
    j ->> 'outcome' = 'ALREADY_AWARDED' and (j ->> 'sameRequest')::boolean and j -> 'award' ->> 'id' = pg_temp.cbv('award1')::text
    and (select count(*) from private.coach_badge_awards) = n, j::text);
  j := pg_temp.cb_award(ce, t1, pg_temp.cbv('ae'), null, gen_random_uuid());
  perform pg_temp.f0_record('CB.23b', 'Otra solicitud el mismo día local: ALREADY_AWARDED (no sameRequest) con la entrega existente',
    j ->> 'outcome' = 'ALREADY_AWARDED' and not (j ->> 'sameRequest')::boolean and j -> 'award' ->> 'id' = pg_temp.cbv('award1')::text
    and (select count(*) from private.coach_badge_awards) = n, j::text);
  perform pg_temp.f0_expect('CB.23c', 'Solicitud reutilizada para otro atleta: INVALID_INPUT:requestId',
    pg_temp.cb_award(ce, t1, pg_temp.cbv('av'), null, req) ->> 'error', 'GENESIS_BADGES_INVALID_INPUT:requestId');
  -- Otro día: una entrega de ayer (día local) no impide la de hoy.
  insert into private.coach_badge_awards (template_id, issuer_coach_id, athlete_id, request_id, awarded_at, award_day, award_time_zone,
    title, icon, accent, issuer_name)
  values (t1, pg_temp.f0_coach_pid(ce), pg_temp.cbv('ae'), gen_random_uuid(), now() - interval '1 day', (now() at time zone 'UTC')::date - 1, 'UTC',
    'Constancia de hierro', 'CALENDAR_CHECK', 'GOLD', 'Coach Elite CB');
  perform pg_temp.f0_record('CB.24', 'Regla diaria: la entrega de ayer convive con la de hoy (2 de la misma plantilla y atleta)',
    (select count(*) from private.coach_badge_awards where template_id = t1 and athlete_id = pg_temp.cbv('ae')) = 2);
  -- Zona del atleta (F4): calendario de Disciplina en UTC+14 → día local de Kiritimati.
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, created_by_role)
  values (pg_temp.cbv('av'), current_date, 'Pacific/Kiritimati', '{1}', 'COACH');
  -- Con 24 activas, primero se archiva una para crear la de la prueba de zona.
  perform pg_temp.cb(ce, 'TEMPLATE_ARCHIVE', jsonb_build_object('templateId', (select id from private.coach_badge_templates
    where coach_id = pg_temp.f0_coach_pid(ce) and title = 'Plantilla 2'), 'revision', 1));
  j := pg_temp.cb_award(ce, pg_temp.cb_tpl(ce, 'Zona horaria'), pg_temp.cbv('av'));
  perform pg_temp.f0_record('CB.25', 'Día local en la zona del atleta (F4) y la zona guardada con la entrega',
    j -> 'award' ->> 'awardTimeZone' = 'Pacific/Kiritimati'
    and j -> 'award' ->> 'awardDay' = (now() at time zone 'Pacific/Kiritimati')::date::text, j::text);
end
$award$;

-- ------------------------------------------------------------------------------------------------ copia, guarda y vitrina
do $snap$
declare
  ce uuid := pg_temp.cbv('ce'); t1 uuid := pg_temp.cbv('t1'); a1 uuid := pg_temp.cbv('award1'); j jsonb; out text; seen timestamptz;
  ae_uid uuid := pg_temp.cbv('ae_uid');
begin
  perform pg_temp.cb(ce, 'TEMPLATE_UPDATE', jsonb_build_object('templateId', t1, 'revision', pg_temp.cb_rev(t1), 'title', 'Constancia renovada',
    'icon', 'FLAME', 'accent', 'ROSE'));
  j := pg_temp.cb(ae_uid, 'MY_BADGES');
  perform pg_temp.f0_record('CB.26a', 'Editar la plantilla no cambia lo recibido (título, icono y acento de la copia)',
    exists (select 1 from jsonb_array_elements(j -> 'coach') x where x ->> 'id' = a1::text and x ->> 'title' = 'Constancia de hierro'
      and x ->> 'icon' = 'CALENDAR_CHECK' and x ->> 'accent' = 'GOLD'), j::text);
  perform pg_temp.cb(ce, 'TEMPLATE_ARCHIVE', jsonb_build_object('templateId', t1, 'revision', pg_temp.cb_rev(t1)));
  perform pg_temp.f0_record('CB.26b', 'Archivar la plantilla no retira lo recibido',
    exists (select 1 from jsonb_array_elements(pg_temp.cb(ae_uid, 'MY_BADGES') -> 'coach') x where x ->> 'id' = a1::text));
  perform pg_temp.f0_record('CB.26c', 'Archivar otra vez: ALREADY_ARCHIVED; editar archivada: TEMPLATE_ARCHIVED',
    pg_temp.cb(ce, 'TEMPLATE_ARCHIVE', jsonb_build_object('templateId', t1, 'revision', 1)) ->> 'outcome' = 'ALREADY_ARCHIVED'
    and pg_temp.cb_err(ce, 'TEMPLATE_UPDATE', jsonb_build_object('templateId', t1, 'revision', pg_temp.cb_rev(t1), 'title', 'Otra', 'icon', 'MEDAL', 'accent', 'GOLD'))
      like '%GENESIS_BADGES_TEMPLATE_ARCHIVED%');
  -- Guarda de inmutabilidad (incluso para el servidor).
  begin
    update private.coach_badge_awards set note = 'cambiada' where id = a1;
    perform pg_temp.f0_record('CB.27a', 'La nota de una entrega no se puede cambiar (ni desde el servidor)', false, 'el UPDATE no se rechazó');
  exception when others then
    perform pg_temp.f0_record('CB.27a', 'La nota de una entrega no se puede cambiar (ni desde el servidor)', sqlerrm like 'GENESIS_BADGES_AWARD_IMMUTABLE%', sqlerrm);
  end;
  begin
    update private.coach_badge_awards set athlete_id = pg_temp.cbv('av') where id = a1;
    perform pg_temp.f0_record('CB.27b', 'El receptor de una entrega no se puede cambiar', false, 'el UPDATE no se rechazó');
  exception when others then
    perform pg_temp.f0_record('CB.27b', 'El receptor de una entrega no se puede cambiar', sqlerrm like 'GENESIS_BADGES_AWARD_IMMUTABLE%', sqlerrm);
  end;
  begin
    update private.coach_badge_awards set awarded_at = awarded_at - interval '1 day' where id = a1;
    perform pg_temp.f0_record('CB.27c', 'La fecha de una entrega no se puede cambiar', false, 'el UPDATE no se rechazó');
  exception when others then
    perform pg_temp.f0_record('CB.27c', 'La fecha de una entrega no se puede cambiar', sqlerrm like 'GENESIS_BADGES_AWARD_IMMUTABLE%', sqlerrm);
  end;

  -- Vitrina: solo lo propio; Nueva → vista una vez (idempotente).
  j := pg_temp.cb(ae_uid, 'MY_BADGES');
  perform pg_temp.f0_record('CB.40', 'Vitrina: solo las entregas propias (2 de ae), con nombre del emisor y @usuario válido del Coach Élite activo',
    jsonb_array_length(j -> 'coach') = 2 and (j ->> 'unseen')::int = 2
    and not exists (select 1 from jsonb_array_elements(j -> 'coach') x where x ->> 'issuerName' is distinct from 'Coach Elite CB')
    and (select bool_and(x ->> 'issuerInstagram' = 'cb.brand' and (x ->> 'issuerIsCurrentCoach')::boolean) from jsonb_array_elements(j -> 'coach') x), j::text);
  j := pg_temp.cb(ae_uid, 'MARK_SEEN', jsonb_build_object('awardId', a1));
  seen := (j -> 'award' ->> 'seenAt')::timestamptz;
  perform pg_temp.f0_record('CB.41a', 'Marcar como vista: MARKED y persiste', j ->> 'outcome' = 'MARKED'
    and (select seen_at from private.coach_badge_awards where id = a1) is not null, j::text);
  j := pg_temp.cb(ae_uid, 'MARK_SEEN', jsonb_build_object('awardId', a1));
  perform pg_temp.f0_record('CB.41b', 'Marcar otra vez: ALREADY_SEEN sin cambiar la fecha (idempotente)',
    j ->> 'outcome' = 'ALREADY_SEEN' and (j -> 'award' ->> 'seenAt')::timestamptz = seen
    and (pg_temp.cb(ae_uid, 'MY_BADGES') ->> 'unseen')::int = 1, j::text);
  perform pg_temp.f0_expect('CB.41c', 'Otro atleta no puede marcar una entrega ajena (AWARD_NOT_FOUND)',
    pg_temp.cb_err(pg_temp.cbv('av_uid'), 'MARK_SEEN', jsonb_build_object('awardId', a1)), 'GENESIS_BADGES_AWARD_NOT_FOUND');
  perform pg_temp.f0_expect('CB.41d', 'El coach no marca como vista por el atleta (ATHLETE_REQUIRED)',
    pg_temp.cb_err(ce, 'MARK_SEEN', jsonb_build_object('awardId', a1)), 'GENESIS_BADGES_ATHLETE_REQUIRED');
  begin
    update private.coach_badge_awards set seen_at = now() + interval '1 hour' where id = a1;
    perform pg_temp.f0_record('CB.27d', '«Vista» solo cambia una vez', false, 'el UPDATE no se rechazó');
  exception when others then
    perform pg_temp.f0_record('CB.27d', '«Vista» solo cambia una vez', sqlerrm like 'GENESIS_BADGES_AWARD_IMMUTABLE%', sqlerrm);
  end;
  perform pg_temp.f0_record('CB.40b', 'Otro atleta no ve las entregas de ae',
    not exists (select 1 from jsonb_array_elements(pg_temp.cb(pg_temp.cbv('be_uid'), 'MY_BADGES') -> 'coach') x where x ->> 'id' = a1::text));
end
$snap$;

-- ------------------------------------------------------------------------------------------------ Génesis (Fénix) sin cambios
do $fenix$
declare ae uuid := pg_temp.cbv('ae'); ae_uid uuid := pg_temp.cbv('ae_uid'); out text; j jsonb; existing uuid;
begin
  select id into existing from public.badges_dictionary where badge_code = 'FENIX_12W' and coach_id is null;
  if existing is null then
    insert into public.badges_dictionary (badge_code, badge_name, description) values ('FENIX_12W', 'Fénix', 'Doce semanas de protocolo');
  end if;
  update public.athletes_profile set program_start_date = (now() - interval '90 days')::date where id = ae;
  -- Mismo camino que la Edge Function genesis-athlete-boundary (EVALUATE_BADGES → puente de servicio).
  out := pg_temp.f0_as_service(format('select public.genesis_athlete_evaluate_badges(%L, %L, %L)::text', ae_uid, pg_temp.f0_session(ae_uid), ae));
  perform pg_temp.f0_record('CB.42a', 'La evaluación automática (Fénix a los 84 días) sigue igual: concede FENIX_12W', out ~ '"fenix_12w": ?true', out);
  j := pg_temp.cb(ae_uid, 'MY_BADGES');
  perform pg_temp.f0_record('CB.42b', 'La vitrina distingue la insignia de Génesis (source GENESIS) de las del entrenador',
    exists (select 1 from jsonb_array_elements(j -> 'genesis') x where x ->> 'code' = 'FENIX_12W' and x ->> 'source' = 'GENESIS')
    and jsonb_array_length(j -> 'coach') = 2, j::text);
end
$fenix$;

-- ------------------------------------------------------------------------------------------------ reasignación y downgrade
do $life$
declare
  ce uuid := pg_temp.cbv('ce'); ce2 uuid := pg_temp.cbv('ce2'); ae uuid := pg_temp.cbv('ae'); ae_uid uuid := pg_temp.cbv('ae_uid');
  a1 uuid := pg_temp.cbv('award1'); j jsonb; t uuid;
begin
  t := pg_temp.cb_tpl(ce, 'Antes de reasignar');
  perform pg_temp.f0_record('CB.28a', 'Antes de reasignar: el coach ve sus entregas al atleta',
    (pg_temp.cb(ce, 'COACH_AWARDS', jsonb_build_object('athleteId', ae)) ->> 'total')::int = 2);
  update public.athletes_profile set coach_id = pg_temp.f0_coach_pid(ce2) where id = ae;
  update public.athlete_programs set coach_id = pg_temp.f0_coach_pid(ce2) where athlete_id = ae;
  j := pg_temp.cb(ce, 'COACH_AWARDS', jsonb_build_object('athleteId', ae));
  perform pg_temp.f0_record('CB.28b', 'Tras reasignar: el coach anterior pierde el acceso a esas entregas (0) y a la vista reciente',
    (j ->> 'total')::int = 0
    and not exists (select 1 from jsonb_array_elements(pg_temp.cb(ce, 'COACH_OVERVIEW') -> 'recent') x where x ->> 'athleteId' = ae::text), j::text);
  perform pg_temp.f0_expect('CB.28c', 'Tras reasignar: el coach anterior ya no puede entregarle (NOT_ASSIGNED)',
    pg_temp.cb_award(ce, t, ae) ->> 'error', 'GENESIS_BADGES_RECIPIENT_NOT_ELIGIBLE:NOT_ASSIGNED');
  perform pg_temp.f0_record('CB.28d', 'Tras reasignar: el coach nuevo no ve las entregas del anterior',
    (pg_temp.cb(ce2, 'COACH_AWARDS', jsonb_build_object('athleteId', ae)) ->> 'total')::int = 0);
  j := pg_temp.cb(ae_uid, 'MY_BADGES');
  perform pg_temp.f0_record('CB.28e', 'Tras reasignar: el atleta conserva sus logros, con el emisor original y no atribuidos al coach actual',
    jsonb_array_length(j -> 'coach') = 2
    and (select bool_and(x ->> 'issuerName' = 'Coach Elite CB' and not (x ->> 'issuerIsCurrentCoach')::boolean) from jsonb_array_elements(j -> 'coach') x), j::text);
  -- Downgrade del coach que entregó a av (sigue asignado).
  update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = ce;
  perform pg_temp.f0_expect('CB.29a', 'Downgrade: el coach ya no puede entregar (ELITE_REQUIRED)',
    pg_temp.cb_award(ce, t, pg_temp.cbv('av')) ->> 'error', 'GENESIS_BADGES_ELITE_REQUIRED');
  j := pg_temp.cb(pg_temp.cbv('av_uid'), 'MY_BADGES');
  perform pg_temp.f0_record('CB.29b', 'Downgrade: los logros del atleta siguen y el @usuario del emisor deja de mostrarse (ya no es Élite)',
    jsonb_array_length(j -> 'coach') = 2
    and (select bool_and(x ->> 'issuerInstagram' is null) from jsonb_array_elements(j -> 'coach') x), j::text);
  update public.coaches_profile set b2b_plan = 'ELITE' where user_id = ce;
  perform pg_temp.f0_record('CB.30a', '@usuario inválido guardado (bad..handle): se omite',
    private.genesis_cb_instagram('bad..handle') is null and private.genesis_cb_instagram('@cb.brand') = 'cb.brand'
    and private.genesis_cb_instagram(' @a_b.c ') = 'a_b.c' and private.genesis_cb_instagram('.x') is null
    and private.genesis_cb_instagram('https://instagram.com/x') is null and private.genesis_cb_instagram(repeat('a', 31)) is null);
  update public.users_master set account_status = 'SUSPENDED' where id = ce;
  perform pg_temp.f0_record('CB.30b', 'Emisor suspendido: su @usuario no se muestra',
    (select bool_and(x ->> 'issuerInstagram' is null) from jsonb_array_elements(pg_temp.cb(pg_temp.cbv('av_uid'), 'MY_BADGES') -> 'coach') x));
  update public.users_master set account_status = 'ACTIVE' where id = ce;
  -- Borrar una plantilla (fuera de la RPC): la entrega conserva su copia y la referencia pasa a nulo (guarda lo permite).
  delete from private.coach_badge_templates where id = pg_temp.cbv('t1');
  perform pg_temp.f0_record('CB.27e', 'Borrar la plantilla (servidor) deja la entrega intacta con template_id nulo',
    (select template_id is null and title = 'Constancia de hierro' from private.coach_badge_awards where id = a1));
end
$life$;

-- ------------------------------------------------------------------------------------------------ catálogo
do $catalog$
declare v_def text := pg_get_functiondef('public.genesis_coach_badges(text,jsonb)'::regprocedure);
begin
  perform pg_temp.f0_record('CB.60', 'RPC SECURITY DEFINER, VOLATILE y search_path vacío; tablas con RLS y sin permisos para clientes; disparador de guarda',
    (select prosecdef and provolatile = 'v' and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.genesis_coach_badges(text,jsonb)'::regprocedure)
    and not has_table_privilege('authenticated', 'private.coach_badge_awards', 'INSERT')
    and not has_table_privilege('authenticated', 'private.coach_badge_templates', 'UPDATE')
    and not has_table_privilege('service_role', 'private.coach_badge_awards', 'SELECT')
    and exists (select 1 from pg_trigger where tgname = 'trg_genesis_cb_guard_award' and not tgisinternal));
  perform pg_temp.f0_record('CB.61', 'La RPC no lee Women''s, diarios, fotos, chat ni notificaciones (no amplía accesos)',
    v_def !~* '(womens|hormonal|cycle_|daily_logs|athlete_photos|storage\.|chat|system_notifications|push_)');
  perform pg_temp.f0_record('CB.62', 'badges_dictionary y athlete_earned_badges sin cambios de definición (políticas de 002B4.B.2A)',
    (select count(*) from pg_policies where schemaname = 'public' and tablename in ('badges_dictionary', 'athlete_earned_badges')) = 4);
end
$catalog$;

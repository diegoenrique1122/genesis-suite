-- GENESIS F8 (diciembre) · Motor de correos y campañas en SIMULACIÓN. Cubre:
--   - instalación en reposo y permisos;
--   - roles del Centro de mando;
--   - consentimiento con ámbito de coach;
--   - reglas sin cartera antigua;
--   - cola: reclamo, liquidación, reintentos, arriendos vencidos, incertidumbre y cambio de correo;
--   - frecuencia y cuotas;
--   - campañas versionadas (plataforma y coach, rebaja de licencia);
--   - baja por token (DESCRIBE no escribe, APPLY idempotente, revocación);
--   - webhook deduplicado (rebote y queja → supresión);
--   - reasignación, baja total, bienvenida operativa y disparo periódico.
-- Lo ejecuta
--   GENESIS_LAB=genesis-f8 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f8 \
--     --with-migration supabase/migrations/20261210010000_genesis_f8_email_engine.sql \
--     --with-migration supabase/migrations/20261210010100_genesis_f8_email_dispatch.sql
-- con el arnés de F0: cuentas f0-*@example.test en UNA transacción que siempre se revierte. Los detalles registrados nunca
-- contienen direcciones de correo ni tokens: de los reclamos solo se anotan recuentos (pg_temp.f8_sum).

create function pg_temp.f8j(p_out text) returns jsonb language sql immutable as $$
  select case when p_out like 'OK:%' then substr(p_out, 4)::jsonb end;
$$;

create function pg_temp.f8s(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_email_studio(%L, %L::jsonb)::text', p_action, p_payload));
$$;

create function pg_temp.f8c(p_uid uuid, p_action text, p_payload jsonb default '{}'::jsonb) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_email_consents(%L, %L::jsonb)::text', p_action, p_payload));
$$;

-- Preferencia de F6 por su RPC de siempre (la persona en Ajustes).
create function pg_temp.f8_f6(p_uid uuid, p_category text, p_granted boolean) returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_email_preferences(''SET'', %L::jsonb)::text',
    jsonb_build_object('locale', 'es', 'text_version', 'email-2026-12-v1', 'source', 'SETTINGS',
      'changes', jsonb_build_array(jsonb_build_object('category', p_category, 'granted', p_granted)))));
$$;

-- Consentimiento con ámbito del coach ACTUAL (Ajustes del atleta).
create function pg_temp.f8_scope(p_uid uuid, p_purpose text, p_granted boolean default true) returns text language sql as $$
  select pg_temp.f8c(p_uid, 'SET', jsonb_build_object('purpose', p_purpose, 'granted', p_granted, 'locale', 'es',
    'coach_id', (select ap.coach_id from public.athletes_profile ap where ap.user_id = p_uid)));
$$;

create function pg_temp.f8_follow(p_uid uuid) returns void language plpgsql as $$
begin
  perform pg_temp.f8_f6(p_uid, 'COACH_FOLLOW_UP', true);
  perform pg_temp.f8_scope(p_uid, 'COACH_FOLLOW_UP');
end;
$$;

create function pg_temp.f8w(p_action text, p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as_service(format('select public.genesis_email_worker(%L, %L::jsonb)::text', p_action, p_payload));
  if v_out like 'OK:%' then return substr(v_out, 4)::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;

create function pg_temp.f8_claim(p_lease uuid, p_limit integer default 10) returns jsonb language sql as $$
  select pg_temp.f8w('CLAIM', jsonb_build_object('lease_id', p_lease, 'limit', p_limit));
$$;

create function pg_temp.f8_settle(p_lease uuid, p_send uuid, p_outcome text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql as $$
  select pg_temp.f8w('SETTLE', jsonb_build_object('lease_id', p_lease,
    'result', jsonb_build_object('send_id', p_send, 'outcome', p_outcome) || p_extra));
$$;

-- ¿Contiene una dirección de correo? (un @usuario de Instagram no lo es).
create function pg_temp.f8_has_email(p_text text) returns boolean language sql immutable as $$
  select coalesce(p_text, '') ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+';
$$;

-- Resumen de un reclamo SIN direcciones ni tokens.
create function pg_temp.f8_sum(p_claim jsonb) returns text language sql immutable as $$
  select (coalesce(p_claim, '{}'::jsonb) - 'items' || jsonb_build_object('n_items', jsonb_array_length(coalesce(p_claim -> 'items', '[]'::jsonb))))::text;
$$;

create function pg_temp.f8_unsub(p_action text, p_token text, p_channel text default 'ONE_CLICK') returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as_service(format('select public.genesis_email_unsubscribe(%L, %L::jsonb)::text', p_action,
    jsonb_build_object('token', p_token, 'channel', p_channel)));
  if v_out like 'OK:%' then return substr(v_out, 4)::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;

create function pg_temp.f8_event(p_payload jsonb) returns jsonb language plpgsql as $$
declare v_out text;
begin
  v_out := pg_temp.f0_as_service(format('select public.genesis_email_provider_event(%L::jsonb)::text', p_payload));
  if v_out like 'OK:%' then return substr(v_out, 4)::jsonb; end if;
  return jsonb_build_object('error', v_out);
end;
$$;

-- Deja listos SOLO los envíos indicados (el resto de pendientes espera 30 días): cada reclamo prueba exactamente lo suyo.
create function pg_temp.f8_only(p_ids bigint[]) returns void language sql as $$
  update private.email_outbox
  set available_at = case when id = any (p_ids) then clock_timestamp() - interval '1 second' else clock_timestamp() + interval '30 days' end
  where status = 'queued';
$$;

create function pg_temp.f8_row(p_send uuid) returns private.email_outbox language sql as $$
  select * from private.email_outbox where send_id = p_send;
$$;

create function pg_temp.f8_id(p_send uuid) returns bigint language sql as $$
  select id from private.email_outbox where send_id = p_send;
$$;

create function pg_temp.f8_quota(p_scope text) returns integer language sql as $$
  select coalesce((select used from private.email_quota_usage where scope = p_scope and period = 'DAY'
    and period_start = (clock_timestamp() at time zone 'UTC')::date), 0);
$$;

-- Programa activado por el coach (como genesis_coach_activate_athlete_program: created_by y created_at = activación).
create function pg_temp.f8_program(p_athlete uuid, p_starts timestamptz, p_ends timestamptz, p_created timestamptz default null)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit,
    starts_at, ends_at, status, created_by, created_at)
  select ap.id, ap.coach_id, 'ELITE', 'BOTH', greatest(1, extract(day from (p_ends - p_starts))::integer), 'DAY',
    p_starts, p_ends, 'ACTIVE', cp.user_id, coalesce(p_created, clock_timestamp())
  from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id where ap.id = p_athlete
  returning id into v;
  return v;
end;
$$;

-- Insignia otorgada (F7.4). La nota privada del coach NUNCA debe llegar al correo.
create function pg_temp.f8_badge(p_athlete uuid, p_at timestamptz) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into private.coach_badge_awards (template_id, issuer_coach_id, athlete_id, request_id, awarded_at, award_day,
    award_time_zone, title, icon, accent, note)
  select null, ap.coach_id, ap.id, gen_random_uuid(), p_at, (p_at at time zone 'America/Bogota')::date, 'America/Bogota',
    'Constancia F8', 'MEDAL', 'GOLD', 'Nota privada F8'
  from public.athletes_profile ap where ap.id = p_athlete
  returning id into v;
  return v;
end;
$$;

-- Envío pendiente nuevo (una insignia recién otorgada encolada por su regla): sirve de «fila fresca» para cada caso.
create function pg_temp.f8_fresh(p_athlete uuid) returns uuid language plpgsql as $$
declare v_award uuid; v_rule private.email_rules; v_uid uuid; v_coach uuid;
begin
  select ap.user_id, ap.coach_id into v_uid, v_coach from public.athletes_profile ap where ap.id = p_athlete;
  v_award := pg_temp.f8_badge(p_athlete, clock_timestamp());
  select * into v_rule from private.email_rules where coach_id = v_coach and trigger_key = 'BADGE_AWARDED';
  perform private.genesis_email_enqueue('RULE', v_rule.id, v_rule.version, null, null, v_coach, 'BADGE_AWARDED',
    'BADGE:' || v_award, clock_timestamp(), v_uid, p_athlete, 'COACH_FOLLOW_UP', '{"badge_title":"Constancia F8"}'::jsonb,
    clock_timestamp() + interval '4 days', clock_timestamp());
  return (select send_id from private.email_outbox where event_key = 'BADGE:' || v_award);
end;
$$;

-- Reclama SOLO ese envío y devuelve el elemento (o NULL).
create function pg_temp.f8_take(p_send uuid, p_lease uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.f8_only(array[pg_temp.f8_id(p_send)]);
  v := pg_temp.f8_claim(p_lease);
  return (select i from jsonb_array_elements(coalesce(v -> 'items', '[]'::jsonb)) i where (i ->> 'send_id')::uuid = p_send);
end;
$$;

-- Alta aprobada (mismo formato que genesis_account_lifecycle_approve_coach).
create function pg_temp.f8_approved(p_target uuid, p_role text, p_at timestamptz) returns void language sql as $$
  insert into public.audit_logs (user_id, role, event_type, details, created_at)
  values (null, 'SUPER_ADMIN', 'ACCOUNT_APPROVED', jsonb_build_object('target_user_id', p_target, 'target_role', p_role,
    'previous_status', 'PENDING', 'target_status', 'ACTIVE')::text, p_at);
$$;

create function pg_temp.f8_schedule(p_athlete uuid, p_coach_uid uuid, p_from date) returns void language sql as $$
  insert into private.discipline_training_schedules (athlete_id, effective_from, time_zone, training_days, rest_days, created_by, created_by_role)
  values (p_athlete, p_from, 'America/Bogota', '{1,2,3,4,5}', '{6,7}', p_coach_uid, 'COACH');
$$;

do $f8$
declare
  ce uuid; ce2 uuid; ce3 uuid; cv uuid; ci uuid; sa uuid; cw uuid; cw2 uuid;
  cep uuid; ce2p uuid; ce3p uuid;
  a1 uuid; a2 uuid; a3 uuid; a4 uuid; a5 uuid; a6 uuid; a7 uuid; a8 uuid; a9 uuid; a10 uuid; av uuid;
  u1 uuid; u2 uuid; u3 uuid; u4 uuid; u5 uuid; u6 uuid; u7 uuid; u8 uuid; u9 uuid; u10 uuid; uv uuid;
  out text; out2 text; j jsonb; k jsonb; it jsonb; it2 jsonb; ok boolean; t text;
  lease uuid; lease2 uuid; send uuid; send2 uuid; send3 uuid; s_prog uuid; s_badge uuid; s_offer1 uuid; s_offer4 uuid;
  tok text; tok2 text; tok_offers text; tok_articles text; to1 text;
  rec private.email_outbox;
  camp uuid; camp2 uuid; camp3 uuid; pcamp uuid; dup uuid;
  p1 uuid; p2 uuid; p3 uuid; p6 uuid; p7 uuid; p8 uuid; p9 uuid; b1 uuid;
  n integer; m integer; t0 timestamptz; v_ids bigint[];
begin
  -- ============================================================================================ fixtures
  ce := pg_temp.f0_coach('ELITE', 'f8-ce'); cep := pg_temp.f0_coach_pid(ce);
  ce2 := pg_temp.f0_coach('ELITE', 'f8-ce2'); ce2p := pg_temp.f0_coach_pid(ce2);
  ce3 := pg_temp.f0_coach('ELITE', 'f8-ce3'); ce3p := pg_temp.f0_coach_pid(ce3);
  cv := pg_temp.f0_coach('EVOLUCION', 'f8-cv');
  ci := pg_temp.f0_coach('IGNICION', 'f8-ci');
  sa := pg_temp.f0_super_admin('f8-sa');
  update public.coaches_profile set full_name = 'Marca F8 <b>Élite</b>', theme_id = 'emerald', instagram_handle = '@marca.f8'
  where user_id = ce;
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a1'); u1 := pg_temp.f0_athlete_uid(a1);
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a2'); u2 := pg_temp.f0_athlete_uid(a2);
  a3 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a3'); u3 := pg_temp.f0_athlete_uid(a3);
  a4 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a4'); u4 := pg_temp.f0_athlete_uid(a4);
  a5 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a5'); u5 := pg_temp.f0_athlete_uid(a5);
  a6 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a6'); u6 := pg_temp.f0_athlete_uid(a6);
  a7 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a7'); u7 := pg_temp.f0_athlete_uid(a7);
  a8 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a8'); u8 := pg_temp.f0_athlete_uid(a8);
  a9 := pg_temp.f0_athlete(ce, 'ELITE', 'f8-a9'); u9 := pg_temp.f0_athlete_uid(a9);
  a10 := pg_temp.f0_athlete(ce3, 'ELITE', 'f8-a10'); u10 := pg_temp.f0_athlete_uid(a10);
  av := pg_temp.f0_athlete(cv, 'EVOLUCION', 'f8-av'); uv := pg_temp.f0_athlete_uid(av);
  to1 := (select email from auth.users where id = u1);

  -- ============================================================================================ 1. instalación y permisos
  select to_jsonb(s) into j from private.email_settings s where s.id;
  perform pg_temp.f0_record('F8-01', 'Instalación en reposo: procesamiento apagado, sin pausa, modo sandbox, cuotas 100/3000/100, frecuencia 2/6, cron registrado',
    j @> '{"processing_enabled":false,"global_pause":false,"delivery_mode":"sandbox","global_daily_quota":100,"global_monthly_quota":3000,"owner_daily_quota":100,"recipient_daily_limit":2,"recipient_weekly_limit":6}'
    and not exists (select 1 from private.email_rules) and not exists (select 1 from private.email_campaigns)
    and not exists (select 1 from private.email_outbox)
    and exists (select 1 from cron.job where jobname = 'genesis-email-every-minute' and schedule = '* * * * *'), j::text);

  begin
    update private.email_settings set delivery_mode = 'live' where id;
    ok := false;
  exception when check_violation then
    ok := true;
  end;
  perform pg_temp.f0_record('F8-02', 'El modo «live» no puede activarse en este lote (CHECK email_settings_sandbox_only)', ok);

  ok := pg_temp.f0_as(u1, 'select count(*)::text from private.email_outbox') like 'ERR:42501%'
    and pg_temp.f0_as_service('select count(*)::text from private.email_outbox') like 'ERR:42501%'
    and pg_temp.f0_as_service('select count(*)::text from private.email_unsubscribe_tokens') like 'ERR:42501%'
    and pg_temp.f0_as(ce, 'select public.genesis_email_worker(''SCAN'', ''{}''::jsonb)::text') like 'ERR:42501%'
    and pg_temp.f0_as(u1, 'select public.genesis_email_unsubscribe(''DESCRIBE'', ''{"token":"x"}''::jsonb)::text') like 'ERR:42501%'
    and pg_temp.f0_as(ce, 'select public.genesis_email_provider_event(''{}''::jsonb)::text') like 'ERR:42501%'
    and pg_temp.f0_as_service('select public.genesis_email_studio(''OVERVIEW'', ''{}''::jsonb)::text') like 'ERR:42501%'
    and pg_temp.f0_as(u1, 'select private.genesis_email_claim(gen_random_uuid(), 1)::text') like 'ERR:42501%';
  execute 'set local role anon';
  begin
    perform public.genesis_email_unsubscribe('DESCRIBE', '{}'::jsonb);
    ok := false;
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.genesis_email_studio('OVERVIEW', '{}'::jsonb);
    ok := false;
  exception when insufficient_privilege then
    null;
  end;
  execute 'reset role';
  perform pg_temp.f0_record('F8-03', 'Sin acceso de cliente: tablas privadas (ni service_role), procesador, baja y webhook solo service_role; estudio solo authenticated; anon nada', ok);

  -- ============================================================================================ 2. roles del Centro de mando
  ok := pg_temp.f8s(ci, 'OVERVIEW') like 'ERR:42501:GENESIS_EMAIL_STUDIO_PLAN_REQUIRED%'
    and pg_temp.f8s(cv, 'OVERVIEW') like 'ERR:42501:GENESIS_EMAIL_STUDIO_PLAN_REQUIRED%'
    and pg_temp.f8s(u1, 'OVERVIEW') like 'ERR:42501:GENESIS_EMAIL_STUDIO_ACCESS_DENIED%'
    and pg_temp.f8s(cv, 'RULE_SET', '{"trigger":"PROGRAM_ACTIVATED","enabled":true}') like 'ERR:42501:GENESIS_EMAIL_STUDIO_PLAN_REQUIRED%';
  perform pg_temp.f0_record('F8-10', 'Ignición y Evolución sin módulo en el servidor (también al escribir); un atleta tampoco entra', ok);

  j := pg_temp.f8j(pg_temp.f8s(ce, 'OVERVIEW'));
  perform pg_temp.f0_record('F8-11', 'Coach Élite: propietario COACH con su marca saneada, modo SANDBOX, 6 reglas apagadas, segmentos propios y sin ajustes globales',
    j -> 'owner' ->> 'kind' = 'COACH' and j -> 'owner' -> 'brand' ->> 'name' = 'Marca F8 bÉlite/b'
    and j -> 'owner' -> 'brand' ->> 'themeId' = 'emerald' and j ->> 'mode' = 'SANDBOX' and jsonb_array_length(j -> 'rules') = 6
    and not exists (select 1 from jsonb_array_elements(j -> 'rules') r where (r ->> 'enabled')::boolean)
    and j -> 'segments' = '["ALL_ATHLETES","ACTIVE_PROGRAM"]'::jsonb and j -> 'settings' = 'null'::jsonb
    and j -> 'processing' = '{"enabled":false,"globalPause":false}'::jsonb, left(coalesce(j::text, 'null'), 300));

  j := pg_temp.f8j(pg_temp.f8s(sa, 'OVERVIEW'));
  perform pg_temp.f0_record('F8-12', 'Super Admin: plataforma (Genesis) con la bienvenida apagada, segmentos de coaches y ajustes sin el modo de entrega',
    j -> 'owner' ->> 'kind' = 'PLATFORM' and j -> 'owner' -> 'brand' ->> 'name' = 'Genesis'
    and jsonb_array_length(j -> 'rules') = 1 and j -> 'rules' -> 0 ->> 'trigger' = 'COACH_WELCOME'
    and j -> 'settings' ? 'global_daily_quota' and not (j -> 'settings' ? 'delivery_mode')
    and j -> 'segments' ? 'NEAR_CAPACITY' and not (j -> 'segments' ? 'ALL_ATHLETES'), left(coalesce(j::text, 'null'), 300));

  ok := pg_temp.f8s(ce, 'RULE_SET', '{"trigger":"COACH_WELCOME","enabled":true}') like 'ERR:22023:GENESIS_EMAIL_RULE_INVALID%'
    and pg_temp.f8s(sa, 'RULE_SET', '{"trigger":"PROGRAM_ACTIVATED","enabled":true}') like 'ERR:22023:GENESIS_EMAIL_RULE_INVALID%'
    and pg_temp.f8s(ce, 'RULE_SET', '{"trigger":"PROGRAM_ACTIVATED","enabled":"yes"}') like 'ERR:22023:GENESIS_EMAIL_RULE_INVALID%'
    and pg_temp.f8s(ce, 'SETTINGS_SET', '{"global_pause":true}') like 'ERR:42501:GENESIS_EMAIL_STUDIO_ADMIN_ONLY%'
    and pg_temp.f8s(sa, 'SETTINGS_SET', '{"global_daily_quota":"mucho"}') like 'ERR:22023:GENESIS_EMAIL_SETTINGS_INVALID%'
    and pg_temp.f8s(sa, 'SETTINGS_SET', '{"global_daily_quota":999999}') like 'ERR:22023:GENESIS_EMAIL_SETTINGS_INVALID%'
    and pg_temp.f8s(ce, 'NOPE') like 'ERR:22023:GENESIS_EMAIL_STUDIO_ACTION_INVALID%';
  perform pg_temp.f0_record('F8-13', 'Cada dueño solo gobierna sus reglas; los ajustes globales son solo del Super Admin y se validan', ok);

  -- ============================================================================================ 3. consentimiento
  out := pg_temp.f8_scope(u2, 'COACH_FOLLOW_UP');
  perform pg_temp.f0_record('F8-20', 'El seguimiento con ámbito exige antes la categoría COACH_FOLLOW_UP de F6',
    out like 'ERR:22023:GENESIS_EMAIL_CONSENT_REQUIRES_FOLLOW_UP%', out);
  out := pg_temp.f8c(u1, 'SET', jsonb_build_object('purpose', 'COACH_OFFERS', 'granted', true, 'locale', 'es', 'coach_id', ce2p));
  perform pg_temp.f0_record('F8-21', 'La pantalla nombra a un coach concreto: si no es el actual, no se aplica (COACH_CHANGED)',
    out like 'ERR:40001:GENESIS_EMAIL_CONSENT_COACH_CHANGED%', out);
  j := pg_temp.f8j(pg_temp.f8c(uv, 'READ'));
  out := pg_temp.f8_scope(uv, 'COACH_OFFERS');
  perform pg_temp.f0_record('F8-22', 'Atleta de un coach Evolución: no elegible en la lectura y el servidor rechaza la concesión',
    (j -> 'coach' ->> 'eligible')::boolean = false and out like 'ERR:42501:GENESIS_EMAIL_CONSENT_COACH_NOT_ELIGIBLE%', out);

  -- a1: F6 + seguimiento y ofertas con ámbito · a2: solo F6 (sin ámbito) · a3: solo «artículos y ofertas» de Genesis ·
  -- a4: solo ofertas del coach · a5..a9: seguimiento completo.
  perform pg_temp.f8_follow(u1);
  perform pg_temp.f8_scope(u1, 'COACH_OFFERS');
  perform pg_temp.f8_f6(u2, 'COACH_FOLLOW_UP', true);
  perform pg_temp.f8_f6(u3, 'ARTICLES_OFFERS', true);
  perform pg_temp.f8_scope(u4, 'COACH_OFFERS');
  perform pg_temp.f8_follow(u5); perform pg_temp.f8_follow(u6); perform pg_temp.f8_follow(u7);
  perform pg_temp.f8_follow(u8); perform pg_temp.f8_follow(u9);
  j := pg_temp.f8j(pg_temp.f8c(u1, 'READ'));
  perform pg_temp.f0_record('F8-23', 'Concesión con ámbito del coach actual: versión del texto, origen SETTINGS e historial',
    j -> 'consents' -> 'COACH_FOLLOW_UP' @> '{"granted":true,"source":"SETTINGS","textVersion":"email-f8-2026-12-v1"}'
    and (j -> 'consents' -> 'COACH_OFFERS' ->> 'granted')::boolean and (j -> 'coach' ->> 'id')::uuid = cep
    and (j -> 'coach' ->> 'eligible')::boolean and (j ->> 'followUpCategory')::boolean
    and (select count(*) from private.email_coach_consent_events e where e.athlete_user_id = u1 and e.source = 'SETTINGS') = 2,
    left(coalesce(j::text, 'null'), 300));

  j := pg_temp.f8j(pg_temp.f8c(ce, 'READ'));
  ok := j ->> 'role' = 'COACH' and j -> 'coach' = 'null'::jsonb
    and pg_temp.f8c(ce, 'SET', '{"purpose":"COACH_OFFERS","granted":true,"locale":"es"}') like 'ERR:42501:GENESIS_EMAIL_CONSENTS_NOT_APPLICABLE%'
    and pg_temp.f8c(sa, 'READ') like 'ERR:42501:GENESIS_EMAIL_CONSENTS_NOT_APPLICABLE%'
    and pg_temp.f8c(u1, 'SET', '{"purpose":"ARTICLES_OFFERS","granted":true,"locale":"es"}') like 'ERR:22023:GENESIS_EMAIL_CONSENTS_PAYLOAD_INVALID%'
    and pg_temp.f8c(u1, 'SET', jsonb_build_object('purpose', 'COACH_OFFERS', 'granted', true, 'locale', 'fr', 'coach_id', cep)) like 'ERR:22023:GENESIS_EMAIL_CONSENTS_PAYLOAD_INVALID%';
  perform pg_temp.f0_record('F8-24', 'Ajustes: el coach no tiene consentimientos con ámbito; el Super Admin no aplica; propósito e idioma validados', ok);

  perform pg_temp.f0_record('F8-25', '«Artículos y ofertas» de Genesis nunca autoriza a un coach; la plataforma no escribe a atletas; F6 sin ámbito no basta',
    private.genesis_email_recipient_check(u3, cep, 'ARTICLES_OFFERS', a3) ->> 'reason' = 'PURPOSE_NOT_ALLOWED'
    and private.genesis_email_recipient_check(u3, cep, 'COACH_OFFERS', a3) ->> 'reason' = 'NO_CONSENT'
    and private.genesis_email_recipient_check(u3, null, 'ARTICLES_OFFERS', null) ->> 'reason' = 'RECIPIENT_NOT_ALLOWED'
    and private.genesis_email_recipient_check(u2, cep, 'COACH_FOLLOW_UP', a2) ->> 'reason' = 'NO_COACH_SCOPE'
    and private.genesis_email_recipient_check(u1, null, 'COACH_FOLLOW_UP', null) ->> 'reason' = 'RECIPIENT_NOT_ALLOWED'
    and private.genesis_email_recipient_check(u1, cep, 'OPERATIONAL', a1) ->> 'reason' = 'PURPOSE_NOT_ALLOWED'
    and private.genesis_email_recipient_check(u1, ce2p, 'COACH_FOLLOW_UP', a1) ->> 'reason' = 'RELATIONSHIP_CHANGED'
    and (private.genesis_email_recipient_check(u1, cep, 'COACH_FOLLOW_UP', a1) ->> 'ok')::boolean);

  -- ============================================================================================ 4. reglas: nunca la cartera antigua
  -- Hechos ANTERIORES a la activación: programa y insignia de a5, hito S4 de a7 (hace 12 días), a9 inactivo desde hace 7 días.
  perform pg_temp.f8_program(a5, now() - interval '3 days', now() + interval '60 days', clock_timestamp() - interval '2 hours');
  perform pg_temp.f8_badge(a5, clock_timestamp() - interval '1 hour');
  p7 := pg_temp.f8_program(a7, now() - interval '40 days', now() + interval '40 days', now() - interval '40 days');
  p9 := pg_temp.f8_program(a9, now() - interval '10 days', now() + interval '50 days', now() - interval '10 days');
  perform pg_temp.f8_schedule(a9, ce, ((now() - interval '11 days') at time zone 'America/Bogota')::date);

  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-30', 'Con el procesamiento apagado el escaneo no hace nada', j @> '{"scanned":false}'
    and not exists (select 1 from private.email_outbox), j::text);

  update private.email_settings set processing_enabled = true, recipient_daily_limit = 50, recipient_weekly_limit = 200 where id;
  foreach t in array array['PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED'] loop
    out := pg_temp.f8s(ce, 'RULE_SET', jsonb_build_object('trigger', t, 'enabled', true));
  end loop;
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-31', 'Activar reglas NUNCA encola la cartera antigua (programa, insignia, hito e inactividad anteriores a la activación)',
    j @> '{"scanned":true}' and (j ->> 'rules')::integer = 6 and not exists (select 1 from private.email_outbox)
    and (select count(*) from private.email_rules where coach_id = cep and enabled and activated_at is not null) = 6
    and private.genesis_triage_inactivity(a9, private.genesis_triage_zone(a9), clock_timestamp()) ->> 'status' = 'INACTIVE', j::text);
  perform pg_temp.f0_record('F8-32', 'Auditoría mínima de reglas: quién activó cada una, sin datos personales',
    (select count(*) from private.email_audit where action = 'RULE_ENABLE' and actor_id = ce and actor_role = 'COACH' and entity = 'RULE') = 6
    and not exists (select 1 from private.email_audit where pg_temp.f8_has_email(detail::text)));

  p1 := pg_temp.f8_program(a1, clock_timestamp(), clock_timestamp() + interval '60 days');
  p2 := pg_temp.f8_program(a2, clock_timestamp(), clock_timestamp() + interval '60 days');
  p3 := pg_temp.f8_program(a3, clock_timestamp(), clock_timestamp() + interval '60 days');
  b1 := pg_temp.f8_badge(a1, clock_timestamp());
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-33', 'Hechos nuevos: programa activado e insignia se encolan con consentimiento; sin ámbito o sin consentimiento quedan omitidos con su motivo (y sin la nota privada)',
    exists (select 1 from private.email_outbox o where o.recipient_id = u1 and o.template_key = 'PROGRAM_ACTIVATED' and o.status = 'queued'
      and o.event_key = 'PROGRAM:' || p1 and o.purpose = 'COACH_FOLLOW_UP' and o.mode = 'sandbox')
    and exists (select 1 from private.email_outbox o where o.recipient_id = u2 and o.template_key = 'PROGRAM_ACTIVATED' and o.status = 'skipped' and o.reason = 'NO_COACH_SCOPE')
    and exists (select 1 from private.email_outbox o where o.recipient_id = u3 and o.template_key = 'PROGRAM_ACTIVATED' and o.status = 'skipped' and o.reason = 'NO_CONSENT')
    and exists (select 1 from private.email_outbox o where o.recipient_id = u1 and o.template_key = 'BADGE_AWARDED' and o.status = 'queued'
      and o.vars = '{"badge_title":"Constancia F8"}'::jsonb)
    and not exists (select 1 from private.email_outbox o where o.vars::text like '%Nota privada%')
    and (j ->> 'queued')::integer = 2 and (j ->> 'skipped')::integer = 2, j::text);
  n := (select count(*) from private.email_outbox);
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-34', 'Deduplicación: reescanear no repite (propietario, hecho, destinatario y propósito)',
    (select count(*) from private.email_outbox) = n and (j ->> 'queued')::integer = 0 and (j ->> 'skipped')::integer = 0, j::text);

  -- Hito S4 que llega DESPUÉS de la activación (a6) e inactividad que cruza las 72 h después de la activación (a8).
  p6 := pg_temp.f8_program(a6, clock_timestamp() - interval '27 days', clock_timestamp() + interval '30 days', clock_timestamp() - interval '27 days');
  p8 := pg_temp.f8_program(a8, clock_timestamp() - interval '1 day', clock_timestamp() + interval '59 days', clock_timestamp() - interval '1 day');
  perform pg_temp.f8_schedule(a8, ce, ((clock_timestamp() - interval '3 days') at time zone 'America/Bogota')::date);
  t0 := clock_timestamp() + interval '2 days 1 hour';
  j := private.genesis_email_scan(t0);
  select * into rec from private.email_outbox where recipient_id = u6 and template_key = 'MILESTONE_S4';
  perform pg_temp.f0_record('F8-35', 'Hito S4: un envío por programa cuando el día 28 local llega tras la activación; el hito antiguo no entra',
    rec.status = 'queued' and rec.event_key = 'MILESTONE:' || p6 || ':S4'
    and rec.event_at > (select activated_at from private.email_rules where coach_id = cep and trigger_key = 'MILESTONE_S4')
    and rec.event_at <= t0 and rec.vars = '{"milestone":"S4","weeks":4}'::jsonb
    and not exists (select 1 from private.email_outbox where recipient_id = u7), coalesce(rec.status, 'sin fila') || ' ' || j::text);
  select * into rec from private.email_outbox where recipient_id = u8 and template_key = 'INACTIVITY_72H';
  perform pg_temp.f0_record('F8-36', 'Inactividad de F4 (72 h): un episodio por ancla cuando el umbral se cruza tras la activación; la cartera ya inactiva no entra',
    rec.status = 'queued' and rec.event_key like 'INACTIVE:' || a8 || ':%' and rec.purpose = 'COACH_FOLLOW_UP'
    and not exists (select 1 from private.email_outbox where recipient_id = u9), coalesce(rec.status, 'sin fila'));

  perform pg_temp.f8_only(array[rec.id]);
  j := pg_temp.f8_claim(gen_random_uuid());
  rec := pg_temp.f8_row(rec.send_id);
  perform pg_temp.f0_record('F8-37', 'Al reclamar se revalida el hecho: una inactividad que aún no ocurre se omite (EVENT_NO_LONGER_VALID)',
    jsonb_array_length(j -> 'items') = 0 and rec.status = 'skipped' and rec.reason = 'EVENT_NO_LONGER_VALID', pg_temp.f8_sum(j));

  -- ============================================================================================ 5. reclamo y liquidación
  select send_id into s_prog from private.email_outbox where recipient_id = u1 and template_key = 'PROGRAM_ACTIVATED';
  select send_id into s_badge from private.email_outbox where recipient_id = u1 and template_key = 'BADGE_AWARDED' and event_key = 'BADGE:' || b1;
  perform pg_temp.f8_only(array[pg_temp.f8_id(s_prog), pg_temp.f8_id(s_badge)]);
  lease := gen_random_uuid();
  j := pg_temp.f8_claim(lease);
  it := (select i from jsonb_array_elements(j -> 'items') i where (i ->> 'send_id')::uuid = s_prog);
  it2 := (select i from jsonb_array_elements(j -> 'items') i where (i ->> 'send_id')::uuid = s_badge);
  tok := it -> 'unsubscribe' ->> 'token';
  tok2 := it2 -> 'unsubscribe' ->> 'token';
  perform pg_temp.f0_record('F8-40', 'Reclamo: id de envío estable, modo sandbox, destinatario verificado, marca del coach, nombre de pila y token de baja (43) en lo no operativo',
    jsonb_array_length(j -> 'items') = 2 and j ->> 'mode' = 'sandbox' and it ->> 'mode' = 'sandbox'
    and it ->> 'to' = to1 and (it ->> 'attempt')::integer = 1 and it ->> 'template' = 'PROGRAM_ACTIVATED' and it ->> 'locale' = 'es'
    and it -> 'brand' ->> 'kind' = 'COACH' and it -> 'brand' ->> 'themeId' = 'emerald' and it -> 'brand' ->> 'instagram' = '@marca.f8'
    and it -> 'vars' ->> 'first_name' = 'F0' and it -> 'content' = 'null'::jsonb
    and tok ~ '^[A-Za-z0-9_-]{43}$' and tok2 ~ '^[A-Za-z0-9_-]{43}$' and tok <> tok2
    and (pg_temp.f8_row(s_prog)).status = 'sending' and (pg_temp.f8_row(s_prog)).lease_id = lease
    and exists (select 1 from private.email_unsubscribe_tokens x where x.token_hash = private.genesis_email_token_hash(tok)
      and x.coach_id = cep and x.purpose = 'COACH_FOLLOW_UP' and x.user_id = u1)
    and not exists (select 1 from private.email_unsubscribe_tokens x where x.token_hash = tok), pg_temp.f8_sum(j));

  j := pg_temp.f8_settle(lease, s_prog, 'SANDBOX_LOGGED', '{"detail":{"transport":"sandbox","html_bytes":1234,"text_bytes":456,"list_unsubscribe":true,"live_blocked":false,"to":"x@example.test"}}');
  k := pg_temp.f8_settle(lease, s_badge, 'ACCEPTED', '{"provider_message_id":"re_123"}');
  perform pg_temp.f0_record('F8-41', 'SANDBOX_LOGGED cierra el envío simulado sin conservar el mensaje; un «aceptado» real sobre un envío simulado se rechaza; el detalle se sanea',
    j @> '{"applied":true,"status":"sandbox_logged"}' and (pg_temp.f8_row(s_prog)).snapshot is null
    and (pg_temp.f8_row(s_prog)).settled_at is not null and (pg_temp.f8_row(s_prog)).lease_id is null
    and k ->> 'error' like 'ERR:22023:GENESIS_EMAIL_SETTLE_MODE_MISMATCH%'
    and exists (select 1 from private.email_events e where e.outbox_id = pg_temp.f8_id(s_prog) and e.kind = 'SANDBOX_LOGGED'
      and e.detail = '{"transport":"sandbox","html_bytes":1234,"text_bytes":456,"list_unsubscribe":true,"live_blocked":false}'::jsonb),
    j::text || ' · ' || coalesce(k ->> 'error', ''));

  j := pg_temp.f8_settle(gen_random_uuid(), s_badge, 'SANDBOX_LOGGED');
  perform pg_temp.f0_record('F8-42', 'Una liquidación con otro arriendo no toca un envío en curso (LEASE_LOST)',
    j @> '{"applied":false,"code":"LEASE_LOST"}' and (pg_temp.f8_row(s_badge)).status = 'sending', j::text);

  n := pg_temp.f8_quota('GLOBAL');
  m := pg_temp.f8_quota('COACH:' || cep);
  j := pg_temp.f8_settle(lease, s_badge, 'RETRY', '{"code":"HTTP_503","retry_after_seconds":"5"}');
  rec := pg_temp.f8_row(s_badge);
  perform pg_temp.f0_record('F8-43', 'Error transitorio: vuelve a la cola con espera, conserva id y entradas congeladas y libera su unidad de cuota',
    j @> '{"applied":true,"status":"queued","reason":"HTTP_503"}' and rec.available_at >= clock_timestamp() + interval '50 seconds'
    and rec.attempts = 1 and rec.snapshot is not null and rec.settled_at is null
    and pg_temp.f8_quota('GLOBAL') = n - 1 and pg_temp.f8_quota('COACH:' || cep) = m - 1, j::text);

  lease2 := gen_random_uuid();
  it := pg_temp.f8_take(s_badge, lease2);
  perform pg_temp.f0_record('F8-44', 'Reintento: mismo id de envío, mismo destinatario y mismo token (HMAC del id); intento 2',
    it is not null and (it ->> 'attempt')::integer = 2 and it ->> 'to' = to1 and it -> 'unsubscribe' ->> 'token' = tok2
    and it -> 'vars' = '{"badge_title":"Constancia F8","first_name":"F0"}'::jsonb);

  j := pg_temp.f8_settle(lease2, s_badge, 'UNCERTAIN', '{"code":"NETWORK_TIMEOUT"}');
  rec := pg_temp.f8_row(s_badge);
  perform pg_temp.f0_record('F8-45', 'Resultado incierto dentro de la ventana de idempotencia: se reconcilia reintentando con el MISMO id (UNCERTAIN_RECONCILE)',
    j @> '{"status":"queued","reason":"UNCERTAIN_RECONCILE"}' and rec.snapshot is not null and rec.attempts = 2
    and exists (select 1 from private.email_events e where e.outbox_id = rec.id and e.kind = 'RECONCILE_RETRY'), j::text);

  update auth.users set email = 'f0-f8chg-' || left(u1::text, 8) || '@example.test' where id = u1;
  perform pg_temp.f8_only(array[rec.id]);
  j := pg_temp.f8_claim(gen_random_uuid());
  rec := pg_temp.f8_row(s_badge);
  perform pg_temp.f0_record('F8-46', 'Cambio de correo entre intentos: un reintento nunca cambia de dirección; si el anterior pudo llegar queda «uncertain» (EMAIL_CHANGED)',
    jsonb_array_length(j -> 'items') = 0 and rec.status = 'uncertain' and rec.reason = 'EMAIL_CHANGED' and rec.snapshot is null,
    pg_temp.f8_sum(j));
  update auth.users set email = to1 where id = u1;

  send := pg_temp.f8_fresh(a1);
  lease := gen_random_uuid();
  it := pg_temp.f8_take(send, lease);
  update private.email_outbox set first_attempt_at = clock_timestamp() - interval '24 hours' where send_id = send;
  j := pg_temp.f8_settle(lease, send, 'UNCERTAIN');
  perform pg_temp.f0_record('F8-47', 'Incierto fuera de la ventana de idempotencia (23 h): no se reintenta; queda «uncertain» sin copia del mensaje',
    it is not null and j @> '{"status":"uncertain","reason":"UNCERTAIN"}' and (pg_temp.f8_row(send)).snapshot is null, j::text);

  send := pg_temp.f8_fresh(a1);
  lease := gen_random_uuid();
  it := pg_temp.f8_take(send, lease);
  update private.email_outbox set lease_expires_at = clock_timestamp() - interval '1 second' where send_id = send;
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  lease2 := gen_random_uuid();
  j := pg_temp.f8_claim(lease2);
  k := pg_temp.f8_settle(lease, send, 'SANDBOX_LOGGED');
  perform pg_temp.f0_record('F8-48', 'Caída entre el envío y su registro: el arriendo vencido se recupera y se reintenta con el MISMO id; la respuesta tardía del proceso caído no pisa el intento nuevo',
    (j ->> 'recovered')::integer = 1 and jsonb_array_length(j -> 'items') = 1 and (j -> 'items' -> 0 ->> 'send_id')::uuid = send
    and (j -> 'items' -> 0 ->> 'attempt')::integer = 2 and k @> '{"applied":false,"code":"LEASE_LOST"}'
    and (pg_temp.f8_row(send)).lease_id = lease2
    and exists (select 1 from private.email_events e where e.outbox_id = pg_temp.f8_id(send) and e.kind = 'LEASE_EXPIRED'),
    pg_temp.f8_sum(j) || ' · ' || k::text);
  j := pg_temp.f8_settle(lease2, send, 'SANDBOX_LOGGED');

  send := pg_temp.f8_fresh(a1);
  lease := gen_random_uuid();
  it := pg_temp.f8_take(send, lease);
  update private.email_outbox set status = 'queued', lease_id = null, lease_expires_at = null, reason = 'LEASE_EXPIRED_RETRY',
    available_at = clock_timestamp() + interval '1 hour' where send_id = send;
  j := pg_temp.f8_settle(lease, send, 'SANDBOX_LOGGED');
  perform pg_temp.f0_record('F8-49', 'Respuesta tardía con el envío ya devuelto a la cola: se aplica (no se repite lo que el transporte ya registró)',
    j @> '{"applied":true,"late":true,"status":"sandbox_logged"}' and (pg_temp.f8_row(send)).reason = 'LATE_SETTLE', j::text);

  update private.email_settings set max_attempts = 1 where id;
  send := pg_temp.f8_fresh(a1); lease := gen_random_uuid(); it := pg_temp.f8_take(send, lease);
  j := pg_temp.f8_settle(lease, send, 'RETRY');
  update private.email_settings set max_attempts = 5 where id;
  n := pg_temp.f8_quota('GLOBAL');
  send2 := pg_temp.f8_fresh(a1); lease := gen_random_uuid(); it := pg_temp.f8_take(send2, lease);
  k := pg_temp.f8_settle(lease, send2, 'FAILED', '{"code":"VALIDATION_ERROR"}');
  ok := pg_temp.f8_quota('GLOBAL') = n;
  send3 := pg_temp.f8_fresh(a1); lease := gen_random_uuid(); it := pg_temp.f8_take(send3, lease);
  perform pg_temp.f0_record('F8-50', 'Fallos definitivos: agotar intentos (MAX_ATTEMPTS), rechazo del proveedor y plantilla inválida; todos liberan su cuota',
    j @> '{"status":"failed","reason":"MAX_ATTEMPTS"}' and k @> '{"status":"failed","reason":"VALIDATION_ERROR"}' and ok
    and pg_temp.f8_settle(lease, send3, 'RENDER_FAILED') @> '{"status":"failed","reason":"TEMPLATE_INVALID"}',
    j::text || ' · ' || k::text);

  send := pg_temp.f8_fresh(a1); lease := gen_random_uuid(); it := pg_temp.f8_take(send, lease);
  j := pg_temp.f8_settle(lease, send, 'QUOTA_PROVIDER', '{"code":"DAILY_QUOTA_EXCEEDED"}');
  rec := pg_temp.f8_row(send);
  send2 := pg_temp.f8_fresh(a1); lease := gen_random_uuid(); it := pg_temp.f8_take(send2, lease);
  k := pg_temp.f8_settle(lease, send2, 'IDEMPOTENCY_CONFLICT');
  perform pg_temp.f0_record('F8-51', 'Cuota del proveedor: espera al siguiente día UTC sin gastar intento; conflicto de idempotencia: «uncertain» (no se reenvía a ciegas)',
    j @> '{"status":"queued","reason":"QUOTA_PROVIDER"}' and rec.attempts = 0
    and rec.available_at = (date_trunc('day', clock_timestamp() at time zone 'UTC') + interval '1 day') at time zone 'UTC'
    and k @> '{"status":"uncertain","reason":"IDEMPOTENCY_CONFLICT"}', j::text || ' · ' || k::text);

  ok := pg_temp.f8w('CLAIM', '{}') ->> 'error' like 'ERR:22023:GENESIS_EMAIL_WORKER_LEASE_REQUIRED%'
    and pg_temp.f8w('NOPE', jsonb_build_object('lease_id', gen_random_uuid())) ->> 'error' like 'ERR:22023:GENESIS_EMAIL_WORKER_ACTION_INVALID%'
    and pg_temp.f8_settle(gen_random_uuid(), null, 'SANDBOX_LOGGED') ->> 'error' like 'ERR:22023:GENESIS_EMAIL_SETTLE_INVALID%'
    and pg_temp.f8_settle(gen_random_uuid(), gen_random_uuid(), 'DELIVERED') ->> 'error' like 'ERR:22023:GENESIS_EMAIL_SETTLE_INVALID%'
    and pg_temp.f8_settle(gen_random_uuid(), gen_random_uuid(), 'SANDBOX_LOGGED') @> '{"applied":false,"code":"NOT_FOUND"}';
  perform pg_temp.f0_record('F8-52', 'Procesador: arriendo obligatorio, acciones y resultados validados, envío inexistente sin efecto', ok);

  update private.email_settings set global_pause = true where id;
  send := pg_temp.f8_fresh(a1);
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  k := private.genesis_email_scan(clock_timestamp());
  update private.email_settings set global_pause = false, processing_enabled = false where id;
  ok := pg_temp.f8_claim(gen_random_uuid()) @> '{"stopped":"PROCESSING_DISABLED","items":[]}';
  update private.email_settings set processing_enabled = true where id;
  perform pg_temp.f0_record('F8-53', 'Pausa global y procesamiento apagado: nada se reclama ni se escanea; lo pendiente espera intacto',
    j @> '{"stopped":"GLOBAL_PAUSE","items":[]}' and k @> '{"scanned":false}' and ok and (pg_temp.f8_row(send)).status = 'queued',
    pg_temp.f8_sum(j));

  -- Revocación entre encolar y enviar: por F6 (fuera de F8) la detecta el reclamo; por los Ajustes de F8, al instante.
  perform pg_temp.f8_f6(u1, 'COACH_FOLLOW_UP', false);
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  ok := jsonb_array_length(j -> 'items') = 0 and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'NO_CONSENT';
  perform pg_temp.f8_f6(u1, 'COACH_FOLLOW_UP', true);
  send2 := pg_temp.f8_fresh(a1);
  out := pg_temp.f8_scope(u1, 'COACH_FOLLOW_UP', false);
  perform pg_temp.f0_record('F8-54', 'Baja entre encolar y enviar: la revocación en F6 se detecta al reclamar (NO_CONSENT); la de Ajustes de F8 omite lo pendiente al instante',
    ok and (pg_temp.f8_row(send2)).status = 'skipped' and (pg_temp.f8_row(send2)).reason = 'CONSENT_REVOKED', out);
  perform pg_temp.f8_scope(u1, 'COACH_FOLLOW_UP');

  update auth.users set email_confirmed_at = null where id = u1;
  send := pg_temp.f8_fresh(a1);
  update auth.users set email_confirmed_at = now() where id = u1;
  perform pg_temp.f0_record('F8-55', 'Correo sin verificar: se omite con su motivo antes de encolar (EMAIL_UNVERIFIED)',
    (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'EMAIL_UNVERIFIED');

  -- Frecuencia por destinatario (2/día): u1 ya tuvo varios intentos en 24 h.
  update private.email_settings set recipient_daily_limit = 2, recipient_weekly_limit = 200 where id;
  send := pg_temp.f8_fresh(a1);
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  rec := pg_temp.f8_row(send);
  ok := jsonb_array_length(j -> 'items') = 0 and rec.status = 'queued' and rec.reason = 'FREQUENCY_LIMIT' and rec.available_at > clock_timestamp()
    and (j ->> 'deferred')::integer = 1;
  out := coalesce(rec.status, 'sin fila') || ':' || coalesce(rec.reason, '-') || ' ' || pg_temp.f8_sum(j);
  update private.email_outbox set expires_at = clock_timestamp() + interval '1 minute' where send_id = send;
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  update private.email_settings set recipient_daily_limit = 50, recipient_weekly_limit = 200 where id;
  perform pg_temp.f0_record('F8-56', 'Frecuencia por destinatario: lo que excede se aplaza con motivo visible; si caducaría antes, se omite (FREQUENCY_LIMIT)',
    ok and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'FREQUENCY_LIMIT', out || ' | ' || pg_temp.f8_sum(j));

  -- Cuotas: global diaria (detiene el lote) y diaria del propietario (solo ese propietario espera).
  perform pg_temp.f8_follow(u10);
  out := pg_temp.f8s(ce3, 'RULE_SET', '{"trigger":"BADGE_AWARDED","enabled":true}');
  update private.email_settings set global_daily_quota = pg_temp.f8_quota('GLOBAL') where id;
  send := pg_temp.f8_fresh(a1); send2 := pg_temp.f8_fresh(a6);
  perform pg_temp.f8_only(array[pg_temp.f8_id(send), pg_temp.f8_id(send2)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  ok := jsonb_array_length(j -> 'items') = 0 and j ->> 'stopped' = 'QUOTA_GLOBAL_DAILY' and (j ->> 'deferred')::integer = 2
    and (select count(*) from private.email_outbox where send_id in (send, send2) and status = 'queued' and reason = 'QUOTA_GLOBAL_DAILY'
      and available_at = (date_trunc('day', clock_timestamp() at time zone 'UTC') + interval '1 day') at time zone 'UTC') = 2;
  update private.email_settings set global_daily_quota = 100, owner_daily_quota = pg_temp.f8_quota('COACH:' || cep) where id;
  send3 := pg_temp.f8_fresh(a10);
  perform pg_temp.f8_only(array[pg_temp.f8_id(send), pg_temp.f8_id(send3)]);
  j := pg_temp.f8_claim(gen_random_uuid());
  perform pg_temp.f0_record('F8-57', 'Cuotas: la global diaria detiene los envíos y aplaza al día siguiente TODO lo revisado en la vuelta, con motivo; la del propietario solo frena a ese coach (otro sigue)',
    ok and jsonb_array_length(j -> 'items') = 1 and (j -> 'items' -> 0 ->> 'send_id')::uuid = send3
    and (pg_temp.f8_row(send)).reason = 'QUOTA_OWNER_DAILY' and j ->> 'stopped' is null, pg_temp.f8_sum(j));
  j := pg_temp.f8_settle((pg_temp.f8_row(send3)).lease_id, send3, 'SANDBOX_LOGGED');
  update private.email_settings set owner_daily_quota = 100 where id;

  -- Lo que espera se explica en el Centro de mando: la automatización cuenta por motivo lo que sigue en cola (aparte de lo omitido).
  j := pg_temp.f8j(pg_temp.f8s(ce, 'OVERVIEW'));
  k := (select r from jsonb_array_elements(j -> 'rules') r where r ->> 'trigger' = 'BADGE_AWARDED');
  ok := k -> 'deferredReasons' = (select coalesce(jsonb_object_agg(x.reason, x.n), '{}'::jsonb) from (select o.reason, count(*) as n
      from private.email_outbox o join private.email_rules er on er.id = o.rule_id
      where er.coach_id = cep and er.trigger_key = 'BADGE_AWARDED' and o.status = 'queued' and o.reason is not null
        and o.created_at > clock_timestamp() - interval '30 days' group by o.reason) x)
    and (k -> 'deferredReasons' ->> 'QUOTA_OWNER_DAILY')::integer >= 1 and not (k -> 'skippedReasons') ? 'QUOTA_OWNER_DAILY'
    and (select bool_and(c ? 'deferredReasons' and jsonb_typeof(c -> 'deferredReasons') = 'object') from jsonb_array_elements(j -> 'campaigns') c)
      is not false;
  perform pg_temp.f0_record('F8-100', 'Motivos de espera: el Centro de mando cuenta por motivo lo que sigue en cola (cuota del remitente) aparte de lo omitido, en automatizaciones y campañas',
    ok, coalesce(k -> 'deferredReasons', 'null')::text);

  -- Más hechos en la ventana que el límite por vuelta (scan_limit = 500): 510 insignias de un coach en 72 h. Cada vuelta lee solo lo
  -- aún no encolado, así que la segunda completa el resto (antes releía los mismos 500 y los últimos no se encolaban nunca).
  t0 := clock_timestamp();
  cw := pg_temp.f0_coach('ELITE', 'f8-scan');
  b1 := pg_temp.f0_athlete(cw, 'ELITE', 'f8-scan-a');
  perform pg_temp.f0_seat(b1);
  out := pg_temp.f8s(cw, 'RULE_SET', '{"trigger":"BADGE_AWARDED","enabled":true}');
  for n in 1..510 loop perform pg_temp.f8_badge(b1, clock_timestamp()); end loop;
  k := private.genesis_email_scan(clock_timestamp());
  n := (select count(*) from private.email_outbox o join private.email_rules er on er.id = o.rule_id
        where er.coach_id = pg_temp.f0_coach_pid(cw) and er.trigger_key = 'BADGE_AWARDED');
  j := private.genesis_email_scan(clock_timestamp());
  m := (select count(distinct o.event_key) from private.email_outbox o join private.email_rules er on er.id = o.rule_id
        where er.coach_id = pg_temp.f0_coach_pid(cw) and er.trigger_key = 'BADGE_AWARDED');
  perform pg_temp.f0_record('F8-101', 'Más hechos que el límite por vuelta (510 insignias en la ventana, límite 500): la primera vuelta toma 500 y la segunda los 10 restantes; ninguno se pierde ni se duplica',
    out like 'OK:%' and n = 500 and m = 510
      and (select count(*) from private.email_outbox o join private.email_rules er on er.id = o.rule_id
           where er.coach_id = pg_temp.f0_coach_pid(cw) and er.trigger_key = 'BADGE_AWARDED') = 510,
    format('vuelta 1: %s · vuelta 2: %s · %s ms', n, m, round(extract(epoch from clock_timestamp() - t0) * 1000)));

  -- ============================================================================================ 6. campañas
  ok := pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 http","content":{"es":{"subject":"Hola","body":"x","cta_label":"Ver","cta_url":"http://example.com"}}}') like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 js","content":{"es":{"subject":"Hola","body":"x","cta_label":"Ver","cta_url":"javascript:alert(1)"}}}') like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8 largo', 'content', jsonb_build_object('es', jsonb_build_object('subject', repeat('a', 121))))) like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 html","content":{"es":{"subject":"Hola","html":"<script>"}}}') like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 fr","content":{"fr":{"subject":"Salut"}}}') like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 userinfo","content":{"es":{"subject":"Hola","cta_label":"Ver","cta_url":"https://user@evil.example/x"}}}') like 'ERR:22023:GENESIS_EMAIL_CONTENT_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"","content":{}}') like 'ERR:22023:GENESIS_EMAIL_CAMPAIGN_NAME_INVALID%'
    and pg_temp.f8s(ce, 'CAMPAIGN_SAVE', '{"name":"F8 seg","content":{},"audience":{"segment":"ALL_COACHES"}}') like 'ERR:22023:GENESIS_EMAIL_AUDIENCE_INVALID%';
  perform pg_temp.f0_record('F8-60', 'Contenido validado al guardar: solo HTTPS (sin http, javascript: ni usuario en el enlace), límites, campos e idiomas cerrados; segmento propio', ok);

  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8 Ofertas', 'audience', jsonb_build_object('segment', 'ALL_ATHLETES'),
    'content', jsonb_build_object(
      'es', jsonb_build_object('subject', 'Plazas abiertas', 'preheader', 'Nuevo bloque', 'body', E'Hola,\nabrimos plazas.', 'cta_label', 'Ver más', 'cta_url', 'https://example.com/plazas'),
      'en', jsonb_build_object('subject', 'Spots open', 'body', 'Hi, spots are open.', 'cta_label', 'See more', 'cta_url', 'https://example.com/spots')))));
  camp := (j ->> 'id')::uuid;
  out := pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('campaign_id', camp, 'expected_version', 1, 'name', 'F8 Ofertas v2',
    'audience', j -> 'draft' -> 'audience', 'content', j -> 'draft' -> 'content'));
  out2 := pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('campaign_id', camp, 'expected_version', 1, 'name', 'F8 pisado',
    'content', j -> 'draft' -> 'content'));
  perform pg_temp.f0_record('F8-61', 'Borrador versionado: guardar con la versión vigente avanza; una versión vieja no pisa (CONFLICT)',
    j ->> 'status' = 'DRAFT' and (j ->> 'draftVersion')::integer = 1 and j ->> 'segment' = 'ALL_ATHLETES'
    and (pg_temp.f8j(out) ->> 'draftVersion')::integer = 2 and pg_temp.f8j(out) ->> 'name' = 'F8 Ofertas v2'
    and out2 like 'ERR:40001:GENESIS_EMAIL_CAMPAIGN_CONFLICT%', out2);

  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_AUDIENCE', jsonb_build_object('campaign_id', camp)));
  perform pg_temp.f0_record('F8-62', 'Audiencia agregada antes de confirmar: total, elegibles y exclusiones por motivo, con límites y marca de simulación, sin direcciones',
    j @> '{"total":9,"eligible":2,"excluded":{"NO_CONSENT":7},"simulated":true,"purpose":"COACH_OFFERS","segment":"ALL_ATHLETES"}'
    and j -> 'limits' ? 'usedToday' and not pg_temp.f8_has_email(j::text), left(coalesce(j::text, 'null'), 300));

  out := pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', camp, 'expected_version', 2));
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', camp, 'expected_version', 2, 'confirm', true)));
  out2 := pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('campaign_id', camp, 'expected_version', 2, 'name', 'F8 tarde', 'content', '{}'::jsonb));
  perform pg_temp.f0_record('F8-63', 'Programar exige confirmación, congela contenido y criterio (revisión 1 con huella) y bloquea la edición; queda auditado',
    out like 'ERR:22023:GENESIS_EMAIL_CONFIRM_REQUIRED%' and j ->> 'status' = 'SCHEDULED'
    and j -> 'revision' @> '{"no":1,"purpose":"COACH_OFFERS","segment":"ALL_ATHLETES"}' and j -> 'revision' ->> 'sha256' ~ '^[0-9a-f]{64}$'
    and out2 like 'ERR:55000:GENESIS_EMAIL_CAMPAIGN_NOT_EDITABLE%'
    and exists (select 1 from private.email_audit a where a.action = 'CAMPAIGN_SCHEDULE' and a.entity_id = camp and a.actor_id = ce
      and a.detail @> '{"eligible":2,"total":9,"revision":1}'), out);

  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-64', 'Materializar: SENDING; encola a quien dio consentimiento de ofertas a ESE coach; el opt-in de Genesis (a3) no autoriza',
    (select status from private.email_campaigns where id = camp) = 'SENDING'
    and (select count(*) from private.email_outbox where campaign_id = camp and status = 'queued') = 2
    and (select count(*) from private.email_outbox where campaign_id = camp and status = 'skipped' and reason = 'NO_CONSENT') = 7
    and exists (select 1 from private.email_outbox where campaign_id = camp and recipient_id = u3 and reason = 'NO_CONSENT')
    and exists (select 1 from private.email_audit where action = 'CAMPAIGN_MATERIALIZE' and entity_id = camp and actor_role = 'SYSTEM'),
    j::text);

  out := pg_temp.f8s(ce, 'CAMPAIGN_PAUSE', jsonb_build_object('campaign_id', camp));
  select array_agg(id) into v_ids from private.email_outbox where campaign_id = camp and status = 'queued';
  perform pg_temp.f8_only(v_ids);
  j := pg_temp.f8_claim(gen_random_uuid());
  perform pg_temp.f0_record('F8-65', 'Pausa: lo pendiente de la campaña no se reclama (sigue en cola) y queda auditada',
    pg_temp.f8j(out) ->> 'status' = 'PAUSED' and jsonb_array_length(j -> 'items') = 0
    and (select count(*) from private.email_outbox where campaign_id = camp and status = 'queued') = 2
    and exists (select 1 from private.email_audit where action = 'CAMPAIGN_PAUSE' and entity_id = camp and actor_id = ce), pg_temp.f8_sum(j));

  insert into public.user_preferences (user_id, preferred_locale) values (u4, 'en')
  on conflict (user_id) do update set preferred_locale = 'en';
  out := pg_temp.f8s(ce, 'CAMPAIGN_RESUME', jsonb_build_object('campaign_id', camp));
  perform pg_temp.f8_only(v_ids);
  lease := gen_random_uuid();
  j := pg_temp.f8_claim(lease);
  it := (select i from jsonb_array_elements(j -> 'items') i where i ->> 'to' = to1);
  it2 := (select i from jsonb_array_elements(j -> 'items') i where i ->> 'to' <> to1);
  tok_offers := it -> 'unsubscribe' ->> 'token';
  s_offer1 := (it ->> 'send_id')::uuid; s_offer4 := (it2 ->> 'send_id')::uuid;
  perform pg_temp.f0_record('F8-66', 'Reanudar: se reclama con el contenido CONGELADO en el idioma de cada persona (es/en) y token de ofertas del coach',
    pg_temp.f8j(out) ->> 'status' = 'SENDING' and jsonb_array_length(j -> 'items') = 2
    and it ->> 'template' = 'CAMPAIGN' and it ->> 'purpose' = 'COACH_OFFERS' and it ->> 'locale' = 'es'
    and it -> 'content' ->> 'subject' = 'Plazas abiertas' and it -> 'content' ->> 'cta_url' = 'https://example.com/plazas'
    and it2 ->> 'locale' = 'en' and it2 -> 'content' ->> 'subject' = 'Spots open'
    and tok_offers ~ '^[A-Za-z0-9_-]{43}$', pg_temp.f8_sum(j));
  perform pg_temp.f8_settle(lease, s_offer1, 'SANDBOX_LOGGED');
  perform pg_temp.f8_settle(lease, s_offer4, 'SANDBOX_LOGGED');
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f0_record('F8-67', 'Sin pendientes, la campaña se completa sola', (select status from private.email_campaigns where id = camp) = 'COMPLETED', j::text);

  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8 Cancelar', 'content',
    jsonb_build_object('es', jsonb_build_object('subject', 'Aviso', 'body', 'Texto')))));
  camp2 := (j ->> 'id')::uuid;
  out := pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', camp2, 'expected_version', 1, 'confirm', true));
  j := private.genesis_email_scan(clock_timestamp());
  out := pg_temp.f8s(ce, 'CAMPAIGN_CANCEL', jsonb_build_object('campaign_id', camp2));
  perform pg_temp.f0_record('F8-68', 'Cancelar: lo pendiente se omite (CAMPAIGN_CANCELLED) y queda auditado con el recuento',
    pg_temp.f8j(out) ->> 'status' = 'CANCELLED'
    and (select count(*) from private.email_outbox where campaign_id = camp2 and status = 'skipped' and reason = 'CAMPAIGN_CANCELLED') = 2
    and not exists (select 1 from private.email_outbox where campaign_id = camp2 and status = 'queued')
    and exists (select 1 from private.email_audit where action = 'CAMPAIGN_CANCEL' and entity_id = camp2 and detail @> '{"skipped":2}'), out);

  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_DUPLICATE', jsonb_build_object('campaign_id', camp)));
  dup := (j ->> 'id')::uuid;
  out := pg_temp.f8s(ce, 'CAMPAIGN_DELETE', jsonb_build_object('campaign_id', camp));
  out2 := pg_temp.f8s(ce, 'CAMPAIGN_DELETE', jsonb_build_object('campaign_id', dup));
  perform pg_temp.f0_record('F8-69', 'Duplicar crea un BORRADOR con el contenido congelado; solo un borrador nunca programado se elimina',
    j ->> 'status' = 'DRAFT' and (j ->> 'duplicatedFrom')::uuid = camp and j -> 'draft' -> 'content' -> 'es' ->> 'subject' = 'Plazas abiertas'
    and j ->> 'name' = 'F8 Ofertas v2 (2)' and out like 'ERR:55000:GENESIS_EMAIL_CAMPAIGN_STATE_INVALID%' and out2 like 'OK:%'
    and not exists (select 1 from private.email_campaigns where id = dup), out);

  ok := pg_temp.f8s(ce2, 'CAMPAIGN_GET', jsonb_build_object('campaign_id', camp)) like 'ERR:P0002:GENESIS_EMAIL_CAMPAIGN_NOT_FOUND%'
    and pg_temp.f8s(ce2, 'CAMPAIGN_PAUSE', jsonb_build_object('campaign_id', camp)) like 'ERR:P0002:GENESIS_EMAIL_CAMPAIGN_NOT_FOUND%'
    and pg_temp.f8s(sa, 'CAMPAIGN_GET', jsonb_build_object('campaign_id', camp)) like 'ERR:P0002:GENESIS_EMAIL_CAMPAIGN_NOT_FOUND%'
    and pg_temp.f8s(ce2, 'CAMPAIGN_AUDIENCE', jsonb_build_object('campaign_id', camp)) like 'ERR:P0002:GENESIS_EMAIL_CAMPAIGN_NOT_FOUND%'
    and not (pg_temp.f8j(pg_temp.f8s(ce2, 'OVERVIEW')) -> 'campaigns' @> jsonb_build_array(jsonb_build_object('id', camp)));
  perform pg_temp.f0_record('F8-70', 'Coach ajeno y Super Admin no ven ni tocan campañas de otro propietario (responde como inexistente)', ok);

  -- Plataforma: solo coaches con «artículos y ofertas» de F6; los atletas nunca.
  perform pg_temp.f8_f6(ce2, 'ARTICLES_OFFERS', true);
  j := pg_temp.f8j(pg_temp.f8s(sa, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8 Plataforma', 'audience', jsonb_build_object('segment', 'PLAN_ELITE'),
    'content', jsonb_build_object('es', jsonb_build_object('subject', 'Novedades Genesis', 'body', 'Texto de plataforma')))));
  pcamp := (j ->> 'id')::uuid;
  k := pg_temp.f8j(pg_temp.f8s(sa, 'CAMPAIGN_AUDIENCE', jsonb_build_object('campaign_id', pcamp)));
  out := pg_temp.f8s(sa, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', pcamp, 'expected_version', 1, 'confirm', true));
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f8_only(array[(select id from private.email_outbox where campaign_id = pcamp and recipient_id = ce2)]);
  lease := gen_random_uuid();
  j := pg_temp.f8_claim(lease);
  it := (select i from jsonb_array_elements(j -> 'items') i where i -> 'brand' ->> 'kind' = 'PLATFORM');
  tok_articles := it -> 'unsubscribe' ->> 'token';
  perform pg_temp.f8_settle(lease, (it ->> 'send_id')::uuid, 'SANDBOX_LOGGED');
  out2 := pg_temp.f8s(sa, 'CAMPAIGN_CANCEL', jsonb_build_object('campaign_id', pcamp));
  perform pg_temp.f0_record('F8-71', 'Campaña de plataforma: solo coaches con «artículos y ofertas» de F6 (marca Genesis); los atletas nunca entran',
    k ->> 'purpose' = 'ARTICLES_OFFERS' and (k ->> 'eligible')::integer >= 1
    and exists (select 1 from private.email_outbox where campaign_id = pcamp and recipient_id = ce2 and purpose = 'ARTICLES_OFFERS')
    and exists (select 1 from private.email_outbox where campaign_id = pcamp and recipient_id = ce and reason = 'NO_CONSENT')
    and not exists (select 1 from private.email_outbox o join public.users_master u on u.id = o.recipient_id
      where o.campaign_id = pcamp and u.role::text <> 'COACH')
    and jsonb_array_length(j -> 'items') = 1 and it -> 'content' ->> 'subject' = 'Novedades Genesis' and it -> 'brand' ->> 'name' = 'Genesis'
    and tok_articles ~ '^[A-Za-z0-9_-]{43}$' and pg_temp.f8j(out2) ->> 'status' = 'CANCELLED', pg_temp.f8_sum(j));

  -- Capacidad (F0: Ignición 5): segmentos de estado ACTUAL (sin fuente histórica fiable).
  perform pg_temp.f0_fill(ci, 'IGNICION', 4, 'f8-cap');
  ok := exists (select 1 from private.genesis_email_segment_members('PLATFORM', null, 'NEAR_CAPACITY', clock_timestamp()) m where m.user_id = ci)
    and not exists (select 1 from private.genesis_email_segment_members('PLATFORM', null, 'AT_CAPACITY', clock_timestamp()) m where m.user_id = ci);
  perform pg_temp.f0_fill(ci, 'IGNICION', 1, 'f8-cap5');
  perform pg_temp.f0_record('F8-72', 'Segmentos de capacidad por estado actual: cerca (≥ 80 %) y al tope del plan',
    ok and exists (select 1 from private.genesis_email_segment_members('PLATFORM', null, 'AT_CAPACITY', clock_timestamp()) m where m.user_id = ci));

  -- Rebaja de licencia: campañas en pausa, pendientes omitidos, estudio cerrado.
  perform pg_temp.f8_scope(u10, 'COACH_OFFERS');
  j := pg_temp.f8j(pg_temp.f8s(ce3, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8 Rebaja', 'content',
    jsonb_build_object('es', jsonb_build_object('subject', 'Aviso', 'body', 'Texto')))));
  camp3 := (j ->> 'id')::uuid;
  out := pg_temp.f8s(ce3, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', camp3, 'expected_version', 1, 'confirm', true));
  send := pg_temp.f8_fresh(a10);
  update public.coaches_profile set b2b_plan = 'EVOLUCION' where user_id = ce3;
  j := private.genesis_email_scan(clock_timestamp());
  perform pg_temp.f8_only(array[pg_temp.f8_id(send)]);
  k := pg_temp.f8_claim(gen_random_uuid());
  perform pg_temp.f0_record('F8-73', 'Rebaja de Élite: la campaña programada pasa a pausa (LICENSE_NOT_ELITE), lo pendiente se omite y el estudio se cierra',
    (select status || ':' || pause_reason from private.email_campaigns where id = camp3) = 'PAUSED:LICENSE_NOT_ELITE'
    and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'LICENSE_NOT_ELITE'
    and pg_temp.f8s(ce3, 'OVERVIEW') like 'ERR:42501:GENESIS_EMAIL_STUDIO_PLAN_REQUIRED%', pg_temp.f8_sum(k));

  -- ============================================================================================ 7. baja por token
  j := pg_temp.f8_unsub('DESCRIBE', tok);
  perform pg_temp.f0_record('F8-80', 'DESCRIBE (página GET) no cambia nada: propósito y remitente, sin direcciones ni ids',
    j @> '{"ok":true,"purpose":"COACH_FOLLOW_UP","senderKind":"COACH","sender":"Marca F8 bÉlite/b","alreadyApplied":false}'
    and not pg_temp.f8_has_email(j::text) and j::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-'
    and (select granted from private.email_coach_consents where athlete_user_id = u1 and coach_id = cep and purpose = 'COACH_FOLLOW_UP')
    and (select used_at from private.email_unsubscribe_tokens where token_hash = private.genesis_email_token_hash(tok)) is null, j::text);

  send := pg_temp.f8_fresh(a1);
  j := pg_temp.f8_unsub('APPLY', tok, 'ONE_CLICK');
  k := pg_temp.f8_unsub('APPLY', tok, 'ONE_CLICK');
  perform pg_temp.f0_record('F8-81', 'APPLY de un clic: retira SOLO ese propósito con ese coach (versión y origen UNSUBSCRIBE), omite lo pendiente y es idempotente',
    j @> '{"ok":true,"applied":true,"purpose":"COACH_FOLLOW_UP"}' and k @> '{"ok":true,"applied":false}'
    and exists (select 1 from private.email_coach_consents where athlete_user_id = u1 and coach_id = cep and purpose = 'COACH_FOLLOW_UP'
      and not granted and source = 'UNSUBSCRIBE' and text_version = 'unsub-f8-2026-12-v1')
    and (select granted from private.email_coach_consents where athlete_user_id = u1 and coach_id = cep and purpose = 'COACH_OFFERS')
    and (select granted from private.email_preferences where user_id = u1 and category = 'COACH_FOLLOW_UP')
    and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'CONSENT_REVOKED'
    and (select used_at from private.email_unsubscribe_tokens where token_hash = private.genesis_email_token_hash(tok)) is not null
    and (select count(*) from private.email_events e where e.kind = 'UNSUBSCRIBED' and e.reason = 'ONE_CLICK'
      and e.outbox_id = pg_temp.f8_id(s_prog)) = 1
    and (pg_temp.f8_unsub('DESCRIBE', tok) ->> 'alreadyApplied')::boolean, j::text || ' · ' || k::text);

  j := pg_temp.f8_unsub('APPLY', tok_articles, 'PAGE');
  perform pg_temp.f0_record('F8-82', 'Baja de «artículos y ofertas» de Genesis desde la página: reutiliza las preferencias de F6 y su historial (origen UNSUBSCRIBE)',
    j @> '{"ok":true,"applied":true,"purpose":"ARTICLES_OFFERS","senderKind":"PLATFORM"}'
    and exists (select 1 from private.email_preferences where user_id = ce2 and category = 'ARTICLES_OFFERS' and not granted
      and source = 'UNSUBSCRIBE' and text_version = 'unsub-f8-2026-12-v1')
    and exists (select 1 from private.email_preference_events where user_id = ce2 and category = 'ARTICLES_OFFERS' and not granted
      and source = 'UNSUBSCRIBE'), j::text);

  out := concat_ws(',',
    case when not pg_temp.f8_unsub('DESCRIBE', 'corto') @> '{"ok":false,"code":"TOKEN_INVALID"}' then 'formato' end,
    case when not pg_temp.f8_unsub('DESCRIBE', repeat('A', 43)) @> '{"ok":false,"code":"TOKEN_INVALID"}' then 'desconocido' end,
    case when not pg_temp.f8_unsub('APPLY', tok_offers, 'EMAIL') @> '{"ok":false,"code":"CHANNEL_INVALID"}' then 'canal' end,
    case when not pg_temp.f8_unsub('BORRAR', tok_offers) @> '{"ok":false,"code":"ACTION_INVALID"}' then 'accion' end);
  update private.email_unsubscribe_tokens set expires_at = clock_timestamp() - interval '1 second'
  where token_hash = private.genesis_email_token_hash(tok_offers);
  out := concat_ws(',', nullif(out, ''),
    case when not pg_temp.f8_unsub('APPLY', tok_offers) @> '{"ok":false,"code":"TOKEN_EXPIRED"}' then 'caducado' end);
  update private.email_unsubscribe_tokens set expires_at = clock_timestamp() + interval '90 days'
  where token_hash = private.genesis_email_token_hash(tok_offers);
  update auth.users set email = 'f0-f8chg2-' || left(u1::text, 8) || '@example.test' where id = u1;
  -- Cada lectura va en su propia sentencia: una sentencia no ve lo que escribe una función volátil que ella misma llama.
  j := pg_temp.f8_unsub('DESCRIBE', tok_offers);
  out := concat_ws(',', nullif(out, ''),
    case when not j @> '{"ok":false,"code":"TOKEN_INVALID"}' then 'describe-cambio' end,
    case when (select revoked_at from private.email_unsubscribe_tokens where token_hash = private.genesis_email_token_hash(tok_offers)) is not null
      then 'describe-escribio' end);
  j := pg_temp.f8_unsub('APPLY', tok_offers);
  out := concat_ws(',', nullif(out, ''),
    case when not j @> '{"ok":false,"code":"TOKEN_INVALID"}' then 'apply-cambio' end,
    case when (select revoked_at from private.email_unsubscribe_tokens where token_hash = private.genesis_email_token_hash(tok_offers)) is null
      then 'sin-revocar' end);
  update auth.users set email = to1 where id = u1;
  out := concat_ws(',', nullif(out, ''),
    case when not pg_temp.f8_unsub('DESCRIBE', tok_offers) @> '{"ok":false,"code":"TOKEN_INVALID"}' then 'revocado-vuelve' end,
    case when not coalesce((select granted from private.email_coach_consents where athlete_user_id = u1 and coach_id = cep
      and purpose = 'COACH_OFFERS'), false) then 'consentimiento-tocado' end);
  perform pg_temp.f0_record('F8-83', 'Tokens: formato, canal y acción validados; caducado; tras un cambio de correo el enlace deja de valer y APPLY lo revoca para siempre',
    coalesce(out, '') = '', out);

  -- ============================================================================================ 8. webhook
  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_1', 'type', 'email.delivered', 'send_id', s_offer4,
    'occurred_at', '2026-12-09T10:00:00Z'));
  k := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_1', 'type', 'email.delivered', 'send_id', s_offer4));
  perform pg_temp.f0_record('F8-90', 'Webhook: se deduplica por id de evento ANTES de tocar estados; entregado sobre simulado (modo intacto)',
    j @> '{"ok":true,"duplicate":false,"effect":"DELIVERED"}' and k @> '{"ok":true,"duplicate":true}'
    and (pg_temp.f8_row(s_offer4)).status = 'delivered' and (pg_temp.f8_row(s_offer4)).mode = 'sandbox'
    and (pg_temp.f8_row(s_offer4)).delivered_at = '2026-12-09T10:00:00Z'::timestamptz
    and (select count(*) from private.email_provider_events where event_id = 'evt_f8_1') = 1, j::text || ' · ' || k::text);

  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_2', 'type', 'email.sent', 'send_id', s_offer4));
  k := pg_temp.f8_event(jsonb_build_object('provider', 'resend', 'event_id', 'evt_f8_3', 'type', 'email.complained', 'send_id', s_offer4));
  perform pg_temp.f0_record('F8-91', 'Los estados solo avanzan (un «enviado» tardío no retrocede) y un evento real nunca toca un envío simulado',
    j @> '{"effect":"NO_STATE_CHANGE"}' and k @> '{"effect":"MODE_MISMATCH"}' and (pg_temp.f8_row(s_offer4)).status = 'delivered',
    j::text || ' · ' || k::text);

  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_4', 'type', 'email.bounced', 'bounce_type', 'Transient', 'send_id', s_offer1));
  k := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_5', 'type', 'email.bounced', 'bounce_type', 'Permanent', 'send_id', s_offer1));
  perform pg_temp.f8_scope(u1, 'COACH_FOLLOW_UP');
  send := pg_temp.f8_fresh(a1);
  perform pg_temp.f0_record('F8-92', 'Rebote temporal sin efecto; rebote definitivo → «bounced» y supresión de la dirección (por hash): nada más se le envía',
    j @> '{"effect":"NO_STATE_CHANGE"}' and k @> '{"effect":"BOUNCED_SUPPRESSED"}' and (pg_temp.f8_row(s_offer1)).status = 'bounced'
    and exists (select 1 from private.email_suppressions where email_hash = private.genesis_email_hash(to1) and reason = 'HARD_BOUNCE')
    and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'SUPPRESSED'
    and not exists (select 1 from private.email_suppressions where email_hash ~ '@'),
    j::text || ' · ' || k::text || ' · ' || coalesce((pg_temp.f8_row(s_offer1)).status, '-') || ' · '
      || coalesce((pg_temp.f8_row(send)).status, '-') || ':' || coalesce((pg_temp.f8_row(send)).reason, '-'));
  delete from private.email_suppressions where email_hash = private.genesis_email_hash(to1);

  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_6', 'type', 'email.complained', 'send_id', s_prog));
  perform pg_temp.f0_record('F8-93', 'Queja → «complained» y supresión (COMPLAINT)',
    j @> '{"effect":"COMPLAINED_SUPPRESSED"}' and (pg_temp.f8_row(s_prog)).status = 'complained'
    and exists (select 1 from private.email_suppressions where email_hash = private.genesis_email_hash(to1) and reason = 'COMPLAINT'), j::text);
  delete from private.email_suppressions where email_hash = private.genesis_email_hash(to1);

  ok := pg_temp.f8_event('{"provider":"mailgun","event_id":"evt_f8_7","type":"email.sent"}') ->> 'error' like 'ERR:22023:GENESIS_EMAIL_PROVIDER_EVENT_INVALID%'
    and pg_temp.f8_event('{"provider":"sandbox","event_id":"evt f8 8","type":"email.sent"}') ->> 'error' like 'ERR:22023:%'
    and pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'evt_f8_9', 'type', 'email.sent', 'send_id', gen_random_uuid())) @> '{"effect":"UNMATCHED"}';
  perform pg_temp.f0_record('F8-94', 'Webhook: proveedor, id y tipo validados; un evento sin envío conocido queda registrado sin efecto', ok);

  -- ============================================================================================ 9. reasignación
  perform pg_temp.f8_scope(u6, 'COACH_OFFERS');
  send := pg_temp.f8_fresh(a6);
  update public.athletes_profile set coach_id = ce2p where id = a6;
  j := pg_temp.f8j(pg_temp.f8c(u6, 'READ'));
  perform pg_temp.f0_record('F8-95', 'Reasignación: se cierran los consentimientos con el coach anterior (REASSIGNMENT), se omite lo pendiente y nada se presume para el nuevo',
    not exists (select 1 from private.email_coach_consents where athlete_user_id = u6 and coach_id = cep and granted)
    and (select count(*) from private.email_coach_consent_events where athlete_user_id = u6 and coach_id = cep and source = 'REASSIGNMENT') = 2
    and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'RELATIONSHIP_CHANGED'
    and (select status from private.email_outbox where recipient_id = u6 and template_key = 'MILESTONE_S4') = 'skipped'
    and (j -> 'coach' ->> 'id')::uuid = ce2p and not (j -> 'consents' -> 'COACH_FOLLOW_UP' ->> 'granted')::boolean
    and not (j -> 'consents' -> 'COACH_OFFERS' ->> 'granted')::boolean
    and private.genesis_email_recipient_check(u6, ce2p, 'COACH_FOLLOW_UP', a6) ->> 'reason' = 'NO_COACH_SCOPE',
    left(coalesce(j::text, 'null'), 300));

  -- ============================================================================================ 10. baja total y F6
  perform pg_temp.f8_follow(u4);
  perform pg_temp.f8_f6(u4, 'ARTICLES_OFFERS', true);
  send := pg_temp.f8_fresh(a4);
  out := pg_temp.f8c(u4, 'UNSUBSCRIBE_ALL', '{"locale":"en"}');
  j := pg_temp.f8j(pg_temp.f0_as(u4, 'select public.genesis_email_preferences(''READ'', ''{}''::jsonb)::text'));
  perform pg_temp.f0_record('F8-96', 'Baja de todo (Ajustes): F6 promocional y TODOS los consentimientos con ámbito fuera; lo operativo intacto; pendientes omitidos; F6 sigue leyendo',
    out like 'OK:%' and not exists (select 1 from private.email_coach_consents where athlete_user_id = u4 and granted)
    and (select count(*) from private.email_preferences where user_id = u4 and category in ('COACH_FOLLOW_UP', 'ARTICLES_OFFERS')
      and not granted and source = 'UNSUBSCRIBE' and locale = 'en') = 2
    and not exists (select 1 from private.email_preferences where user_id = u4 and category = 'OPERATIONAL')
    and (pg_temp.f8_row(send)).status = 'skipped' and (pg_temp.f8_row(send)).reason = 'CONSENT_REVOKED'
    and j -> 'preferences' -> 'OPERATIONAL' @> '{"granted":true}' and j -> 'preferences' -> 'ARTICLES_OFFERS' @> '{"granted":false}',
    left(coalesce(j::text, out), 300));

  -- ============================================================================================ 11. bienvenida operativa (plataforma)
  out := pg_temp.f8s(sa, 'RULE_SET', '{"trigger":"COACH_WELCOME","enabled":true}');
  cw := pg_temp.f0_coach('IGNICION', 'f8-cw'); cw2 := pg_temp.f0_coach('ELITE', 'f8-cw2');
  perform pg_temp.f8_approved(cw, 'COACH', clock_timestamp() - interval '1 hour');
  perform pg_temp.f8_approved(cw, 'COACH', clock_timestamp());
  perform pg_temp.f8_approved(cw, 'COACH', clock_timestamp());
  perform pg_temp.f8_approved(u5, 'ATHLETE', clock_timestamp());
  perform pg_temp.f8_f6(cw2, 'OPERATIONAL', false);
  perform pg_temp.f8_approved(cw2, 'COACH', clock_timestamp());
  j := private.genesis_email_scan(clock_timestamp());
  select * into rec from private.email_outbox where recipient_id = cw and template_key = 'COACH_WELCOME';
  update private.email_settings set recipient_daily_limit = 0, recipient_weekly_limit = 0 where id;
  lease := gen_random_uuid();
  it := pg_temp.f8_take(rec.send_id, lease);
  update private.email_settings set recipient_daily_limit = 50, recipient_weekly_limit = 200 where id;
  perform pg_temp.f0_record('F8-97', 'Bienvenida del coach: operativa de plataforma, una por alta aprobada tras activar; sin token de baja ni límite de frecuencia; respeta el «no» operativo de F6',
    rec.status = 'queued' and rec.purpose = 'OPERATIONAL' and rec.owner_kind = 'PLATFORM' and rec.event_key = 'APPROVED:' || cw
    and (select count(*) from private.email_outbox where recipient_id = cw) = 1
    and not exists (select 1 from private.email_outbox where recipient_id = u5 and template_key = 'COACH_WELCOME')
    and (select reason from private.email_outbox where recipient_id = cw2 and template_key = 'COACH_WELCOME') = 'NO_CONSENT'
    and it is not null and it -> 'unsubscribe' = 'null'::jsonb and it -> 'brand' ->> 'kind' = 'PLATFORM' and it ->> 'purpose' = 'OPERATIONAL',
    j::text);
  perform pg_temp.f8_settle(lease, rec.send_id, 'SANDBOX_LOGGED');

  -- ============================================================================================ 12. disparo periódico
  update private.email_settings set processing_enabled = true, global_pause = true where id;
  ok := private.genesis_email_tick() is null;
  update private.email_settings set processing_enabled = false, global_pause = false where id;
  ok := ok and private.genesis_email_tick() is null;
  perform pg_temp.f0_record('F8-98', 'Disparo periódico: apagado o en pausa no llama a nada; solo lo ejecuta pg_cron (sin permisos de cliente ni service_role)',
    ok and not has_function_privilege('service_role', 'private.genesis_email_tick()', 'execute')
    and not has_function_privilege('authenticated', 'private.genesis_email_tick()', 'execute'));

  -- ============================================================================================ 13. higiene de datos
  out := concat_ws(',',
    case when exists (select 1 from private.email_events where pg_temp.f8_has_email(detail::text)) then 'eventos' end,
    case when exists (select 1 from private.email_audit where pg_temp.f8_has_email(detail::text)) then 'auditoria' end,
    case when pg_temp.f8_has_email(pg_temp.f8s(ce, 'OVERVIEW')) then 'vista-coach' end,
    case when pg_temp.f8_has_email(pg_temp.f8s(sa, 'OVERVIEW')) then 'vista-admin' end,
    (select 'copia:' || string_agg(distinct status || '/' || coalesce(reason, '-'), ';') from private.email_outbox
      where status not in ('queued', 'sending') and snapshot is not null),
    case when exists (select 1 from private.email_outbox where pg_temp.f8_has_email(vars::text)) then 'vars' end);
  perform pg_temp.f0_record('F8-99', 'Sin direcciones en eventos, auditoría ni vistas del estudio; solo lo pendiente conserva la copia congelada del mensaje',
    coalesce(out, '') = '', out);
end
$f8$;

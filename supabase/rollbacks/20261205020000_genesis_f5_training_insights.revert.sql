-- GENESIS OS — Reversión de F5.2 (20261205020000_genesis_f5_training_insights). Generada por
-- scripts/lab/f5-build-insights-migration.mjs (no editar a mano).
-- Reinstala el texto EXACTO de F4 en private.genesis_triage_cards, _actions, _link y _apply, restaura la restricción
-- original de categorías y retira la lectura, los parámetros y la tabla de referencias.
-- Datos F5 (estrategia B): las referencias del coach y las decisiones de la cola con categorías F5 NO se pierden: se copian a
-- private.f5_insights_archive (privada, sin acceso de clientes) antes de retirar la tabla o restaurar la restricción, y una
-- reinstalación las devuelve. Si no hay ninguna, el archivo no se crea (huella exacta del estado anterior).
-- No toca sesiones, el registro de la cola (triage_events) ni decisiones de F4.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('private.genesis_training_insights_params()') is null
     or to_regclass('private.training_volume_references') is null then
    raise exception 'GENESIS_F5_INSIGHTS_NOT_APPLIED';
  end if;
  if to_regclass('private.f5_insights_archive') is not null then
    raise exception 'GENESIS_F5_INSIGHTS_ARCHIVE_PENDING';
  end if;
  -- F5.2b (20261205030000) depende de esta migración: se revierte antes (su disparador escribe en la vía de sesiones).
  if to_regclass('private.training_exercise_facts') is not null
     or to_regclass('private.training_exercise_occurrences') is not null then
    raise exception 'GENESIS_F5_INSIGHTS_FACTS_INSTALLED';
  end if;
end
$preflight$;

create temporary table f5_insights_revert_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash,
  (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d
     where d.category not in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')) as decisions_hash,
  (select md5(coalesce(string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.goal::text, ''),
    ',' order by a.id), '')) from public.athletes_profile a) as athletes_hash;

create temporary table f5_insights_revert_counts on commit drop as
select
  (select count(*) from private.training_volume_references) as references_count,
  (select count(*) from private.triage_decisions d where d.category in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')) as decisions_count;

do $archive$
begin
  if (select references_count + decisions_count from f5_insights_revert_counts) > 0 then
    execute $sql$create table private.f5_insights_archive (
      id bigint generated always as identity primary key,
      source text not null check (source in ('training_volume_references', 'triage_decisions')),
      row_data jsonb not null,
      archived_at timestamptz not null default now()
    )$sql$;
    execute 'alter table private.f5_insights_archive enable row level security';
    execute 'revoke all on table private.f5_insights_archive from public, anon, authenticated, service_role';
    execute $sql$comment on table private.f5_insights_archive is 'F5 · Archivo privado de la reversión de F5.2: referencias del '
      'coach y decisiones de la cola con categorías F5. Sin acceso de clientes. Una reinstalación de F5.2 las devuelve.'$sql$;
    execute $sql$insert into private.f5_insights_archive (source, row_data)
      select 'training_volume_references', to_jsonb(r) from private.training_volume_references r order by r.created_at, r.id$sql$;
    execute $sql$insert into private.f5_insights_archive (source, row_data)
      select 'triage_decisions', to_jsonb(d) from private.triage_decisions d
      where d.category in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL') order by d.created_at, d.id$sql$;
  end if;
end
$archive$;

delete from private.triage_decisions d where d.category in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL');

drop function public.genesis_training_insights(text, jsonb);

create or replace function private.genesis_triage_cards(p_coach uuid, p_coach_user uuid, p_plan text, p_now timestamptz,
  p_athlete uuid default null)
returns table (card_key text, athlete_id uuid, athlete_user_id uuid, athlete_name text, athlete_plan text, category text,
  kind text, queue text, priority integer, fact_stamp text, occurred_at timestamptz, program_id uuid, evidence jsonb)
language sql
stable
set search_path to ''
as $$
  with base as materialized (
    select ap.id, ap.user_id, coalesce(nullif(pg_catalog.btrim(ap.full_name), ''), nullif(pg_catalog.btrim(u.full_name), '')) as name,
      upper(pg_catalog.btrim(coalesce(ap.b2c_plan, ''))) as plan, ap.goal, ap.routine_status, ap.training_plan
    from public.athletes_profile ap
    join public.users_master u on u.id = ap.user_id
    where ap.coach_id = p_coach and (p_athlete is null or ap.id = p_athlete)
      and u.role::text = 'ATHLETE' and u.account_status::text = 'ACTIVE'
  ),
  ath as materialized (
    select b.*, z.zone from base b
    join private.genesis_triage_zones(array(select b2.id from base b2)) z on z.athlete_id = b.id
  ),
  -- Conversación directa pendiente: mensajes del atleta posteriores a la última respuesta del coach. Sin texto.
  chat as (
    select a.id as athlete_id, x.n, x.first_at, x.last_at, x.first_id, x.last_id
    from ath a
    cross join lateral (select max(m.created_at) as at from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = p_coach_user and m.recipient_id = a.user_id) cl
    cross join lateral (select count(*)::integer as n, min(m.created_at) as first_at, max(m.created_at) as last_at,
        (pg_catalog.array_agg(m.id order by m.created_at, m.id))[1] as first_id,
        (pg_catalog.array_agg(m.id order by m.created_at desc, m.id desc))[1] as last_id
      from public.chat_messages m
      where m.channel_type = 'PRIVATE' and m.sender_id = a.user_id and m.recipient_id = p_coach_user
        and (cl.at is null or m.created_at > cl.at)) x
    where x.n > 0
  ),
  womens as (
    select a.id as athlete_id, s.request_id, s.focus, s.shared_at
    from ath a
    join public.athletes_profile ap on ap.id = a.id
    join private.womens_performance_shares s on s.athlete_id = a.id
    where p_plan = 'ELITE' and s.coach_id = p_coach and s.revoked_at is null and s.responded_at is null
      and private.womens_performance_eligible(ap)
  ),
  inact as (
    select a.id as athlete_id, private.genesis_triage_inactivity(a.id, a.zone, p_now) as f
    from ath a
  ),
  proposal as (
    select a.id as athlete_id, j.id, j.state, j.block_reason, j.engine_status, j.revision, j.survey_revision, j.updated_at,
      j.version_id, j.program_id,
      (j.version_id is not null and exists (select 1 from public.athlete_nutrition_meals m where m.version_id = j.version_id)) as has_menu
    from ath a
    cross join lateral (select np.* from private.nutrition_proposals np where np.athlete_id = a.id
      order by np.survey_revision desc limit 1) j
    where p_plan in ('EVOLUCION', 'ELITE') and j.state in ('PENDING', 'READY', 'REVIEW_REQUIRED', 'BLOCKED', 'IN_REVIEW')
  ),
  progf as (
    select a.id as athlete_id, f.value as f
    from ath a cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_program_facts(a.id, a.zone, p_now)) f
  ),
  nutrition_end as (
    select a.id as athlete_id, v.id as version_id, v.version_number, v.ends_on, v.time_zone, p.id as program_id,
      v.ends_on - (p_now at time zone v.time_zone)::date as remaining_days
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    join public.athlete_nutrition_plans pl on pl.program_id = p.id and pl.athlete_id = a.id
    join public.athlete_nutrition_plan_versions v on v.id = pl.active_version_id and v.plan_id = pl.id
    where p_plan in ('EVOLUCION', 'ELITE') and p.status in ('ACTIVE', 'PAUSED') and p.ends_at > p_now
      and v.status = 'APPROVED' and v.ends_on is not null
      and (p_now at time zone v.time_zone)::date between v.ends_on - (private.genesis_triage_params() ->> 'nutrition_end_lead_days')::integer
        and v.ends_on
      and private.genesis_nutrition_next_scheduled(pl.id, p_now) is null
  ),
  coverage as (
    select a.id as athlete_id, t.value as f
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    cross join lateral pg_catalog.jsonb_array_elements(private.genesis_triage_coverage_trend(a.id, a.zone, p_now)) t
    where p_plan = 'ELITE' and a.plan = 'ELITE' and p.status = 'ACTIVE'
  ),
  cards as (
    select 'chat:' || c.athlete_id || ':' || c.first_id as card_key, c.athlete_id, 'CHAT' as category, 'UNANSWERED' as kind,
      'CONTACT' as queue, 10 as priority, c.last_id::text as fact_stamp, c.first_at as occurred_at, null::uuid as program_id,
      pg_catalog.jsonb_build_object('messages', c.n, 'first_at', c.first_at, 'last_at', c.last_at) as evidence
    from chat c
    union all
    select 'womens:' || w.request_id, w.athlete_id, 'WOMENS', 'SHARED', 'CONTACT', 10,
      w.request_id::text || ':' || floor(extract(epoch from w.shared_at) * 1000)::bigint, w.shared_at, null::uuid,
      pg_catalog.jsonb_build_object('focus', w.focus, 'shared_at', w.shared_at)
    from womens w
    union all
    select 'inactivity:' || i.athlete_id || ':' || floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint,
      i.athlete_id, 'INACTIVITY', case when (i.f ->> 'startup')::boolean then 'STARTUP' else 'ONGOING' end,
      case when (i.f ->> 'startup')::boolean then 'CONTACT' else 'RECORDS' end,
      case when (i.f ->> 'startup')::boolean then 20 else 40 end,
      floor(extract(epoch from (i.f ->> 'anchor')::timestamptz) * 1000)::bigint::text, (i.f ->> 'anchor')::timestamptz,
      (i.f ->> 'program_id')::uuid, i.f - 'status' - 'program_id'
    from inact i where i.f ->> 'status' = 'INACTIVE' and p_plan = 'ELITE'
    union all
    select 'info:' || i.athlete_id, i.athlete_id, 'INACTIVITY', i.f ->> 'reason', 'INFO', 1000, i.f ->> 'reason', null,
      (i.f ->> 'program_id')::uuid, pg_catalog.jsonb_build_object('reason', i.f ->> 'reason')
    from inact i
    where i.f ->> 'status' = 'NOT_EVALUABLE' or (i.f ->> 'status' = 'NOT_APPLICABLE' and i.f ->> 'reason' = 'PAUSED')
    union all
    select 'proposal:' || p.id, p.athlete_id, 'PROPOSAL',
      case p.state when 'READY' then case when p.has_menu then 'DRAFT_READY' else 'DRAFT_WITHOUT_MENU' end
        when 'PENDING' then 'PENDING_CALCULATION' when 'REVIEW_REQUIRED' then 'NEEDS_INFO'
        when 'BLOCKED' then 'ELIGIBILITY_BLOCK' else 'IN_REVIEW' end,
      'REVIEWS',
      case p.state when 'IN_REVIEW' then 25 when 'READY' then 30 when 'REVIEW_REQUIRED' then 35 when 'PENDING' then 40 else 45 end,
      p.state || ':' || p.revision, p.updated_at, p.program_id,
      pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('state', p.state, 'block_reason', p.block_reason,
        'engine_status', p.engine_status, 'has_menu', p.has_menu, 'survey_revision', p.survey_revision))
    from proposal p
    union all
    select 'routine:' || a.id, a.id, 'ROUTINE', 'PENDING_AUDIT', 'REVIEWS', 30,
      pg_catalog.md5(coalesce(a.training_plan::text, '')),
      (select max(n.created_at) from public.system_notifications n where n.recipient_id = p_coach_user
        and n.type = 'ROUTINE_REVIEW' and n.resource_id = a.id), null::uuid,
      '{}'::jsonb
    from ath a where a.routine_status = 'PENDING_AUDIT'
    union all
    select 'goal_change:' || g.id, g.athlete_id, 'GOAL_CHANGE', 'PENDING_COACH', 'REVIEWS', 30, g.revision::text,
      g.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', g.submitted_at)
    from private.athlete_goal_changes g join ath a on a.id = g.athlete_id
    where g.status = 'PENDING_COACH' and g.coach_id = p_coach
    union all
    select 'reassessment:' || r.id, r.athlete_id, 'REASSESSMENT', 'PENDING_COACH', 'REVIEWS', 30, r.revision::text,
      r.submitted_at, null::uuid, pg_catalog.jsonb_build_object('submitted_at', r.submitted_at)
    from private.protocol_reassessment_requests r join ath a on a.id = r.athlete_id
    where r.status = 'PENDING_COACH' and r.coach_id = p_coach
    union all
    select 'goal_ambiguous:' || a.id, a.id, 'GOAL_AMBIGUOUS', 'INHERITED_TEXT', 'CONTINUITY', 60,
      pg_catalog.md5(a.goal::text), null::timestamptz, null::uuid, '{}'::jsonb
    from ath a
    where nullif(pg_catalog.btrim(coalesce(a.goal::text, '')), '') is not null and private.genesis_goal_code(a.goal::text) is null
      and not exists (select 1 from private.athlete_goal_changes g where g.athlete_id = a.id
        and g.status in ('PENDING_ATHLETE', 'PENDING_COACH'))
    union all
    select lower(pf.f ->> 'category') || ':' || (pf.f ->> 'program_id')
        || case when pf.f ->> 'category' = 'MILESTONE' then ':' || (pf.f ->> 'milestone') else '' end,
      pf.athlete_id, pf.f ->> 'category',
      case pf.f ->> 'category' when 'MILESTONE' then 'DAYS_' || (pf.f ->> 'milestone')
        when 'RENEWAL' then case when (pf.f ->> 'program_status') = 'PAUSED' then 'WINDOW_PAUSED' else 'WINDOW' end
        else 'RECENTLY_EXPIRED' end,
      'CONTINUITY',
      case pf.f ->> 'category' when 'EXPIRED' then 45 when 'RENEWAL' then 50 else 70 end,
      pf.f ->> 'stamp', (pf.f ->> 'occurred_at')::timestamptz, (pf.f ->> 'program_id')::uuid,
      pf.f - 'category' - 'stamp' - 'occurred_at' - 'program_id'
    from progf pf
    union all
    select 'nutrition_end:' || n.version_id, n.athlete_id, 'NUTRITION_END', 'NO_SUCCESSOR', 'CONTINUITY', 55,
      n.ends_on::text, n.ends_on::timestamp at time zone n.time_zone, n.program_id,
      pg_catalog.jsonb_build_object('ends_on', n.ends_on, 'remaining_days', n.remaining_days, 'version_number', n.version_number,
        'zone', n.time_zone)
    from nutrition_end n
    union all
    select 'coverage:' || lower(c.f ->> 'scope') || ':' || c.athlete_id || ':' || (c.f ->> 'last_week'), c.athlete_id,
      'COVERAGE', c.f ->> 'scope', 'RECORDS', 60,
      (c.f ->> 'rule') || ':' || (c.f ->> 'prev_registered') || '/' || (c.f ->> 'prev_planned') || ':'
        || (c.f ->> 'last_registered') || '/' || (c.f ->> 'last_planned'),
      ((c.f ->> 'last_week')::date + 7)::timestamp at time zone (c.f ->> 'zone'), null::uuid, c.f
    from coverage c
  )
  select c.card_key, c.athlete_id, a.user_id, a.name, a.plan, c.category, c.kind, c.queue, c.priority, c.fact_stamp,
    c.occurred_at, c.program_id, c.evidence
  from cards c join ath a on a.id = c.athlete_id;
$$;

create or replace function private.genesis_triage_actions(p_category text)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case p_category
    when 'CHAT' then '["REPLY","SNOOZE","DISMISS"]'
    when 'WOMENS' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'INACTIVITY' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'PROPOSAL' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'ROUTINE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_CHANGE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'REASSESSMENT' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'GOAL_AMBIGUOUS' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    when 'RENEWAL' then '["COORDINATE_RENEWAL","REVIEW","SNOOZE","DISMISS"]'
    when 'EXPIRED' then '["COORDINATE_RENEWAL","REVIEW","DISMISS"]'
    when 'MILESTONE' then '["CONGRATULATE","DISMISS"]'
    when 'NUTRITION_END' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'COVERAGE' then '["REVIEW","REQUEST_INFO","SNOOZE","DISMISS"]'
    else '[]'
  end::jsonb;
$$;

create or replace function private.genesis_triage_link(p_category text, p_athlete uuid, p_athlete_user uuid)
returns jsonb
language sql
immutable
set search_path to ''
as $$
  select case
    when p_category = 'CHAT' then pg_catalog.jsonb_build_object('path', '/chat', 'athlete_user_id', p_athlete_user)
    else pg_catalog.jsonb_build_object('path', '/coach/client/' || p_athlete, 'tab', case
      when p_category in ('PROPOSAL', 'NUTRITION_END') then 'nutrition'
      when p_category = 'ROUTINE' then 'training'
      when p_category in ('INACTIVITY', 'COVERAGE') then 'discipline'
      else 'overview' end, 'athlete_user_id', p_athlete_user)
  end;
$$;

create or replace function private.genesis_triage_apply(p_actor uuid, p_coach uuid, p_plan text, p_now timestamptz,
  p_action text, p_item jsonb, p_batch boolean)
returns jsonb
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_athlete uuid;
  v_key text := p_item ->> 'card_key';
  v_stamp text := p_item ->> 'fact_stamp';
  v_expected integer;
  v_card record;
  v_found boolean := false;
  v_dec private.triage_decisions%rowtype;
  v_current integer;
  v_state text;
  v_reason text;
  v_days integer;
  v_until timestamptz;
begin
  begin
    v_athlete := (p_item ->> 'athlete_id')::uuid;
    v_expected := (p_item ->> 'expected_revision')::integer;
  exception when others then
    raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
  end;
  if v_athlete is null or v_key is null or pg_catalog.char_length(v_key) > 200 or v_expected is null or v_expected < 0
     or (p_action <> 'REOPEN' and (v_stamp is null or pg_catalog.char_length(v_stamp) > 200)) then
    raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('genesis_triage_card:' || p_actor::text || ':' || v_key, 0));

  select c.card_key, c.category, c.fact_stamp, c.athlete_id into v_card
  from private.genesis_triage_cards(p_coach, p_actor, p_plan, p_now, v_athlete) c
  where c.card_key = v_key and c.queue <> 'INFO';
  v_found := found;
  if not v_found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'SOURCE_RESOLVED', 'key', v_key, 'athlete_id', v_athlete);
  end if;
  if p_batch and v_card.category in ('CHAT', 'WOMENS') then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
  end if;
  if p_action <> 'REOPEN' and v_card.fact_stamp <> v_stamp then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'STALE', 'key', v_key, 'athlete_id', v_athlete,
      'current_stamp', v_card.fact_stamp);
  end if;

  select * into v_dec from private.triage_decisions d where d.actor_id = p_actor and d.card_key = v_key for update;
  v_current := coalesce(v_dec.revision, 0);
  if v_current <> v_expected then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'CONFLICT', 'key', v_key, 'athlete_id', v_athlete,
      'current_revision', v_current, 'current_state', case
        when v_dec.id is null or v_dec.fact_stamp <> v_card.fact_stamp or v_dec.state = 'OPEN'
          or (v_dec.state = 'SNOOZED' and v_dec.snooze_until <= p_now) then 'OPEN' else v_dec.state end);
  end if;

  if p_action = 'SNOOZE' then
    begin
      v_days := coalesce((p_item ->> 'days')::integer, 1);
    exception when others then
      raise exception 'GENESIS_TRIAGE_PAYLOAD_INVALID' using errcode = '22023';
    end;
    if not (private.genesis_triage_params() -> 'snooze_days') @> pg_catalog.to_jsonb(v_days) then
      raise exception 'GENESIS_TRIAGE_SNOOZE_INVALID' using errcode = '22023';
    end if;
    v_state := 'SNOOZED';
    v_until := p_now + pg_catalog.make_interval(hours => 24 * v_days);
  elsif p_action = 'DISMISS' then
    v_state := 'DISMISSED';
    v_reason := coalesce(nullif(upper(pg_catalog.btrim(coalesce(p_item ->> 'reason', ''))), ''),
      case when v_card.category = 'CHAT' then 'ACKNOWLEDGED' else 'HANDLED' end);
    if v_reason not in ('HANDLED', 'NOT_RELEVANT', 'ACKNOWLEDGED', 'CONGRATULATED')
       or (v_reason = 'CONGRATULATED' and v_card.category <> 'MILESTONE') then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
    end if;
  elsif p_action = 'REQUEST_INFO' then
    v_state := 'INFO_REQUESTED';
    v_reason := coalesce(nullif(upper(pg_catalog.btrim(coalesce(p_item ->> 'reason', ''))), ''),
      case when v_card.category in ('RENEWAL', 'EXPIRED') then 'RENEWAL_COORDINATION' else 'INFO_REQUESTED' end);
    if v_card.category not in ('INACTIVITY', 'GOAL_AMBIGUOUS', 'COVERAGE', 'RENEWAL', 'EXPIRED')
       or v_reason not in ('INFO_REQUESTED', 'RENEWAL_COORDINATION') then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'NOT_ALLOWED', 'key', v_key, 'athlete_id', v_athlete);
    end if;
  elsif p_action = 'REOPEN' then
    v_state := 'OPEN';
  else
    raise exception 'GENESIS_TRIAGE_ACTION_INVALID' using errcode = '22023';
  end if;

  insert into private.triage_decisions as d (actor_id, actor_role, athlete_id, card_key, category, fact_stamp, state, reason,
    snooze_until, revision, updated_at)
  values (p_actor, 'COACH', v_card.athlete_id, v_key, v_card.category, v_card.fact_stamp, v_state, v_reason, v_until, 1, p_now)
  on conflict (actor_id, card_key) do update
    set fact_stamp = excluded.fact_stamp, state = excluded.state, reason = excluded.reason,
      snooze_until = excluded.snooze_until, revision = d.revision + 1, updated_at = excluded.updated_at,
      athlete_id = excluded.athlete_id, category = excluded.category
  returning * into v_dec;
  return pg_catalog.jsonb_build_object('ok', true, 'status', 'APPLIED', 'key', v_key, 'athlete_id', v_card.athlete_id,
    'state', v_dec.state, 'reason', v_dec.reason, 'snooze_until', v_dec.snooze_until, 'revision', v_dec.revision);
end;
$$;

drop function private.genesis_training_insight_rows(uuid[], uuid, timestamptz, text);
drop function private.genesis_training_insights_params();
drop table private.training_volume_references;
drop function private.genesis_f5_reference_append_only();

alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in ('CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN'));

do $assert$
begin
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)'::regprocedure), chr(13), '')) <> 'e458e44401a4bba3efd1b8a485280fe6' or md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_actions(text)'::regprocedure), chr(13), '')) <> '8d103e3859afe7478db8120728beb77f'
     or md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_link(text, uuid, uuid)'::regprocedure), chr(13), '')) <> '9b42a3250c161595cf3ea45546e756ad' or md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_apply(uuid, uuid, text, timestamp with time zone, text, jsonb, boolean)'::regprocedure), chr(13), '')) <> '67d0abc083081afdcc6206bc25ae1cac' then
    raise exception 'GENESIS_F5_INSIGHTS_REVERT_NOT_F4';
  end if;
  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text])))$def$ then
    raise exception 'GENESIS_F5_INSIGHTS_REVERT_CATEGORY_CHECK';
  end if;
  if (select (b.sessions, b.sessions_hash, b.events_hash, b.decisions_hash, b.athletes_hash) from f5_insights_revert_before b)
     is distinct from (select (x.sessions, x.sessions_hash, x.events_hash, x.decisions_hash, x.athletes_hash) from (
       select
         (select count(*) from public.athlete_training_sessions) as sessions,
         (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
           ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
         (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.id), '')) from private.triage_events e) as events_hash,
         (select md5(coalesce(string_agg(to_jsonb(d)::text, ',' order by d.id), '')) from private.triage_decisions d
            where d.category not in ('PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL')) as decisions_hash,
         (select md5(coalesce(string_agg(a.id::text || ':' || md5(coalesce(a.training_plan::text, '')) || ':' || coalesce(a.goal::text, ''),
           ',' order by a.id), '')) from public.athletes_profile a) as athletes_hash) x) then
    raise exception 'GENESIS_F5_INSIGHTS_REVERT_DATA_CHANGED';
  end if;
  if (select references_count + decisions_count from f5_insights_revert_counts) > 0 then
    if (select (count(*) filter (where a.source = 'training_volume_references'), count(*) filter (where a.source = 'triage_decisions'))
          from private.f5_insights_archive a)
       is distinct from (select (c.references_count, c.decisions_count) from f5_insights_revert_counts c) then
      raise exception 'GENESIS_F5_INSIGHTS_REVERT_ARCHIVE_INCOMPLETE';
    end if;
  elsif to_regclass('private.f5_insights_archive') is not null then
    raise exception 'GENESIS_F5_INSIGHTS_REVERT_ARCHIVE_UNEXPECTED';
  end if;
end
$assert$;

commit;

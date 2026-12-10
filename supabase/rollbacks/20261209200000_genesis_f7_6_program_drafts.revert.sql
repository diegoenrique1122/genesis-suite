-- GENESIS OS — Reversión de 20261209200000_genesis_f7_6_program_drafts.sql (F7.6 · borradores automáticos del programa).
-- Antes hay que revertir 20261209200100_genesis_f7_6_program_drafts_dispatch.sql (cron y disparo del procesador).
--
-- Qué hace:
--   1. Si hay tareas, borradores, aprobaciones, zonas informadas por atletas o decisiones de «Hoy» sobre tarjetas
--      PROGRAM_DRAFT, los copia tal cual a private.f76_archive_* (reaplicar la migración los recupera) y retira esas
--      decisiones de private.triage_decisions (la restricción de F5 no admite la categoría).
--   2. Reinstala los cuerpos exactos de F5 de private.genesis_triage_cards, _actions y _link y su restricción de categorías.
--   3. Elimina los disparadores, las funciones y las tablas de F7.6.
-- No toca nutrición, programas, perfiles ni rutinas: lo aprobado desde un borrador (versiones de El Arquitecto y
-- athletes_profile.training_plan) sigue siendo del atleta, y las propuestas F2 que completó el procesador quedan como están.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
begin
  if to_regclass('private.program_draft_tasks') is null then
    raise exception 'GENESIS_F76_REVERT_NOT_APPLIED';
  end if;
  if to_regprocedure('private.genesis_dispatch_program_drafts()') is not null then
    raise exception 'GENESIS_F76_REVERT_DISPATCH_FIRST';
  end if;
  if to_regclass('private.f76_archive_program_draft_tasks') is not null
     or to_regclass('private.f76_archive_triage_decisions') is not null then
    raise exception 'GENESIS_F76_REVERT_ARCHIVE_EXISTS';
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------- 1. archivo
do $archive$
begin
  if not (exists (select 1 from private.program_draft_tasks) or exists (select 1 from private.training_plan_drafts)
          or exists (select 1 from private.program_draft_approvals) or exists (select 1 from private.athlete_reported_time_zones)
          or exists (select 1 from private.triage_decisions where category = 'PROGRAM_DRAFT')) then
    return;
  end if;
  create table private.f76_archive_program_draft_tasks as select * from private.program_draft_tasks;
  create table private.f76_archive_training_plan_drafts as select * from private.training_plan_drafts;
  create table private.f76_archive_program_draft_approvals as select * from private.program_draft_approvals;
  create table private.f76_archive_athlete_reported_time_zones as select * from private.athlete_reported_time_zones;
  create table private.f76_archive_triage_decisions as
    select * from private.triage_decisions where category = 'PROGRAM_DRAFT';
  alter table private.f76_archive_program_draft_tasks enable row level security;
  alter table private.f76_archive_training_plan_drafts enable row level security;
  alter table private.f76_archive_program_draft_approvals enable row level security;
  alter table private.f76_archive_athlete_reported_time_zones enable row level security;
  alter table private.f76_archive_triage_decisions enable row level security;
  revoke all on private.f76_archive_program_draft_tasks, private.f76_archive_training_plan_drafts,
    private.f76_archive_program_draft_approvals, private.f76_archive_athlete_reported_time_zones,
    private.f76_archive_triage_decisions from public, anon, authenticated;
end
$archive$;

delete from private.triage_decisions where category = 'PROGRAM_DRAFT';

-- ------------------------------------------------------------------------------------------------- 2. «Hoy» de F5
-- @@F76_TRIAGE_RESTORE_BEGIN@@ (generado por scripts/lab/f76-build-triage.mjs; no editar a mano)
-- Cuerpos exactos de F5 (20261205020000_genesis_f5_training_insights.sql) y su restricción de categorías.
alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in ('CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS', 'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'));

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
  -- F5: tendencias, referencias de volumen y señales de dolor (solo atletas con programa de entrenamiento ACTIVO).
  f5ath as materialized (
    select a.id as athlete_id, p.id as program_id
    from ath a
    cross join lateral private.genesis_triage_latest_program(a.id) p
    where p.status = 'ACTIVE' and p.service_focus in ('TRAINING', 'BOTH') and p.starts_at <= p_now and p.ends_at > p_now
  ),
  f5 as materialized (
    select r.athlete_id, r.kind, r.payload, f.program_id
    from private.genesis_training_insight_rows(array(select f0.athlete_id from f5ath f0), p_coach, p_now, 'CARDS') r
    join f5ath f on f.athlete_id = r.athlete_id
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
    union all
    select 'performance_trend:' || t.athlete_id || ':' || (t.payload ->> 'identity'), t.athlete_id, 'PERFORMANCE_TREND',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'DECLINING_ENERGY_SAFEGUARD' else 'DECLINING' end,
      'RECORDS', 55, t.payload ->> 'stamp', (t.payload ->> 'occurred_at')::timestamptz, t.program_id,
      (t.payload - 'stamp' - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 t left join f5 e on e.athlete_id = t.athlete_id and e.kind = 'ENERGY'
    where t.kind = 'TREND' and t.payload ->> 'status' = 'DECLINING' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'volume_reference:' || v.athlete_id || ':' || lower(v.payload ->> 'group') || ':' || (v.payload ->> 'week_start'),
      v.athlete_id, 'VOLUME_REFERENCE',
      case when coalesce((e.payload ->> 'safeguard')::boolean, false) then 'ABOVE_MRV_ENERGY_SAFEGUARD' else 'ABOVE_MRV' end,
      'RECORDS', 58, v.payload ->> 'reference_id', (v.payload ->> 'occurred_at')::timestamptz, v.program_id,
      (v.payload - 'occurred_at') || pg_catalog.jsonb_build_object('energy', e.payload)
    from f5 v left join f5 e on e.athlete_id = v.athlete_id and e.kind = 'ENERGY'
    where v.kind = 'REFERENCE_STATUS' and v.payload ->> 'status' = 'ABOVE_MRV' and p_plan in ('EVOLUCION', 'ELITE')
    union all
    select 'pain_signal:' || (p.payload ->> 'session_id'), p.athlete_id, 'PAIN_SIGNAL', 'REPORTED', 'CONTACT', 15,
      p.payload ->> 'session_id', (p.payload ->> 'completed_at')::timestamptz, p.program_id, p.payload - 'completed_at'
    from f5 p
    where p.kind = 'PAIN'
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
    when 'PERFORMANCE_TREND' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'VOLUME_REFERENCE' then '["REVIEW","SNOOZE","DISMISS"]'
    when 'PAIN_SIGNAL' then '["REVIEW","SNOOZE","DISMISS"]'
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
      when p_category in ('ROUTINE', 'VOLUME_REFERENCE') then 'training'
      when p_category in ('INACTIVITY', 'COVERAGE') then 'discipline'
      when p_category in ('PERFORMANCE_TREND', 'PAIN_SIGNAL') then 'history'
      else 'overview' end, 'athlete_user_id', p_athlete_user)
  end;
$$;
-- @@F76_TRIAGE_RESTORE_END@@

-- ------------------------------------------------------------------------------------------------- 3. objetos de F7.6
drop trigger trg_genesis_program_draft_on_survey on private.nutrition_survey_answers;
drop trigger trg_genesis_program_draft_on_program on public.athlete_programs;
drop trigger trg_genesis_program_draft_on_reassessment on private.protocol_reassessment_requests;
drop trigger trg_genesis_program_draft_on_profile on public.athletes_profile;
drop trigger trg_genesis_program_draft_on_proposal on private.nutrition_proposals;

drop function public.genesis_program_drafts(text, uuid, jsonb);
drop function public.genesis_program_draft_worker(text, jsonb);
drop function public.genesis_report_time_zone(text);
drop function private.genesis_program_draft_zone(uuid);
drop function private.genesis_program_draft_check(uuid);
drop function private.genesis_program_draft_retry(uuid, text);
drop function private.genesis_program_draft_finish(uuid, text, text, text, text[], uuid, uuid);
drop function private.genesis_program_draft_restore(jsonb);
drop function private.genesis_program_draft_impersonate(uuid);
drop function private.genesis_program_draft_service_state(uuid, text);
drop function private.genesis_program_draft_on_proposal();
drop function private.genesis_program_draft_on_profile();
drop function private.genesis_program_draft_on_reassessment();
drop function private.genesis_program_draft_on_program();
drop function private.genesis_program_draft_on_survey();
drop function private.genesis_program_draft_requeue_nutrition(uuid, text[], text, text);
drop function private.genesis_program_draft_enqueue(uuid, text, text);
drop function private.genesis_training_plan_issue(jsonb, boolean);
drop function private.genesis_program_draft_backoff(integer);
drop function private.genesis_training_draft_source_key(uuid);
drop function private.genesis_training_draft_inputs(uuid);
drop function private.genesis_program_draft_eligibility(uuid, text);
drop function private.genesis_program_draft_program(uuid);

drop table private.program_draft_approvals;
drop table private.training_plan_drafts;
drop table private.program_draft_tasks;
drop table private.program_draft_settings;
drop table private.athlete_reported_time_zones;

-- ------------------------------------------------------------------------------------------------- 4. comprobación final
do $postflight$
begin
-- @@F76_TRIAGE_POSTFLIGHT_BEGIN@@ (generado por scripts/lab/f76-build-triage.mjs; no editar a mano)
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)'::regprocedure), chr(13), '')) <> 'a44fe30e970462ef09d8143d1f6230f4' then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED cards';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_actions(text)'::regprocedure), chr(13), '')) <> '7b86c22cabb309264c76645e33ca2966' then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED actions';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_link(text, uuid, uuid)'::regprocedure), chr(13), '')) <> '5b85532531004b1176bd01f6b23b5de6' then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED link';
  end if;
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_apply(uuid, uuid, text, timestamp with time zone, text, jsonb, boolean)'::regprocedure), chr(13), '')) <> '970ca76406dc7edda2acf922f0bf5cb8' then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED apply';
  end if;
  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$CHECK ((category = ANY (ARRAY['CHAT'::text, 'WOMENS'::text, 'INACTIVITY'::text, 'PROPOSAL'::text, 'ROUTINE'::text, 'GOAL_CHANGE'::text, 'REASSESSMENT'::text, 'GOAL_AMBIGUOUS'::text, 'RENEWAL'::text, 'EXPIRED'::text, 'MILESTONE'::text, 'NUTRITION_END'::text, 'COVERAGE'::text, 'RETURN'::text, 'PERFORMANCE_TREND'::text, 'VOLUME_REFERENCE'::text, 'PAIN_SIGNAL'::text])))$def$ then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED category_check';
  end if;
-- @@F76_TRIAGE_POSTFLIGHT_END@@
  if exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'private')
               and (p.proname like 'genesis_program_draft%' or p.proname like 'genesis_training_draft%'
                 or p.proname in ('genesis_training_plan_issue', 'genesis_report_time_zone')))
     or exists (select 1 from pg_catalog.pg_trigger t where t.tgname like 'trg_genesis_program_draft%')
     or to_regclass('private.program_draft_tasks') is not null or to_regclass('private.training_plan_drafts') is not null
     or to_regclass('private.program_draft_approvals') is not null or to_regclass('private.program_draft_settings') is not null
     or to_regclass('private.athlete_reported_time_zones') is not null then
    raise exception 'GENESIS_F76_REVERT_INCOMPLETE';
  end if;
  if exists (select 1 from private.triage_decisions where category = 'PROGRAM_DRAFT') then
    raise exception 'GENESIS_F76_REVERT_DECISIONS_LEFT';
  end if;
end
$postflight$;

commit;

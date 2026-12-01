-- GENESIS · Comprobación previa (SOLO LECTURA) para publicar F0 (20261130160000) y la corrección del alta (20261130170000).
-- No escribe nada. Funciona aunque falten dependencias (las consultas sobre objetos opcionales son dinámicas).
-- Devuelve UNA columna JSON. Ejecutar con: node tools/release/preflight.mjs --ref <ref>
select json_build_object(
  'history', json_build_object(
    'total', (select count(*) from supabase_migrations.schema_migrations),
    'last', (select max(version) from supabase_migrations.schema_migrations),
    'f0_registered', exists (select 1 from supabase_migrations.schema_migrations where version = '20261130160000' or name = 'genesis_f0_plan_caps_permissions'),
    'fix_registered', exists (select 1 from supabase_migrations.schema_migrations where version = '20261130170000' or name = 'genesis_onboarding_optional_photos_restore'),
    'nominal_invitation', (select string_agg(version || ':' || name, ', ') from supabase_migrations.schema_migrations where name like '%nominal_invitation%'),
    'womens_insight_sharing', (select string_agg(version || ':' || name, ', ') from supabase_migrations.schema_migrations where name like '%womens_performance_insight_sharing%'),
    'versions_after_f0', (select count(*) from supabase_migrations.schema_migrations where version > '20261130160000' and version <> '20261130170000')
  ),
  -- Mismas condiciones que el bloque $preflight$ de F0 (si alguna falla, F0 aborta con GENESIS_F0_*).
  'f0_baseline', json_build_object(
    'coach_can_assign_athlete_plan', to_regprocedure('private.coach_can_assign_athlete_plan(text)') is not null,
    'current_user_role', to_regprocedure('private.current_user_role()') is not null,
    'is_super_admin', to_regprocedure('private.is_super_admin()') is not null,
    'can_read_athlete_user_data', to_regprocedure('private.can_read_athlete_user_data(uuid)') is not null,
    'resolve_coach_invite', to_regprocedure('public.resolve_coach_invite(text)') is not null,
    'complete_athlete_onboarding', to_regprocedure('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)') is not null,
    'womens_read', to_regprocedure('public.genesis_womens_performance_read(uuid)') is not null,
    'womens_share', to_regprocedure('public.genesis_womens_performance_share(text,boolean)') is not null,
    'womens_reply', to_regprocedure('public.genesis_womens_performance_reply(uuid,uuid,text)') is not null,
    'athlete_programs', to_regclass('public.athlete_programs') is not null,
    'coach_athlete_invitations', to_regclass('public.coach_athlete_invitations') is not null,
    'daily_logs', to_regclass('public.daily_logs') is not null,
    'athlete_daily_metrics', to_regclass('public.athlete_daily_metrics') is not null,
    'can_read_athlete_evidence_object', to_regprocedure('private.can_read_athlete_evidence_object(text)') is not null,
    'current_athlete_profile_id', to_regprocedure('private.current_athlete_profile_id()') is not null,
    'genesis_requester_active', to_regprocedure('private.genesis_requester_active()') is not null,
    'discipline_snapshots_absent', to_regclass('private.athlete_discipline_snapshots') is null,
    'evidence_read_baseline', case when to_regprocedure('private.can_read_athlete_evidence_object(text)') is null then false else
      position('daily_meals' in pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) = 0
      and position('can_read_athlete_profile(v_athlete_id)' in pg_get_functiondef('private.can_read_athlete_evidence_object(text)'::regprocedure)) > 0 end,
    'resolve_invite_nominal_owner', case when to_regprocedure('public.resolve_coach_invite(text)') is null then false else
      position('nominal_owner' in pg_get_functiondef('public.resolve_coach_invite(text)'::regprocedure)) > 0 end
  ),
  -- Estado del alta y anclas de la corrección.
  'onboarding', (select json_build_object(
      'boundary', to_regprocedure('public.genesis_athlete_complete_onboarding(uuid,uuid,text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)') is not null,
      'requires_three_photos', position('THREE_PHOTOS_REQUIRED' in d) > 0,
      'three_photos_anchor', position(E'  if v_front_path is null\n     or v_side_path is null\n     or v_back_path is null then\n    raise exception ''THREE_PHOTOS_REQUIRED'';\n  end if;' in d) > 0,
      'storage_count_anchor', position('if v_evidence_object_count <> 3 then' in d) > 0,
      'mojibake', d ~ '[ÂÃ]',
      'nominal_logic', position('coach_athlete_invitations' in d) > 0,
      'num_nonnulls', position('num_nonnulls(v_front_path, v_side_path, v_back_path)' in d) > 0,
      'invalid_code_marker', position('INVALID_OR_UNAUTHORIZED_INVITE_CODE' in d) > 0
    ) from (select case when to_regprocedure('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)') is null then ''
      else replace(pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure), chr(13), '') end as d) x),
  -- Impacto en datos y en coaches (solo conteos).
  'data_impact', json_build_object(
    'discipline_metrics_to_archive', (select count(*) from public.athletes_profile ap where to_jsonb(ap) ? 'discipline_metrics' and to_jsonb(ap) -> 'discipline_metrics' <> 'null'::jsonb),
    'coaches_by_plan', (select json_object_agg(coalesce(b2b_plan, 'SIN_PLAN'), n) from (select b2b_plan, count(*) as n from public.coaches_profile group by 1) x),
    'coaches_over_cap', (select count(*) from (
        select cp.b2b_plan, (select count(*) from public.athletes_profile ap join public.users_master u on u.id = ap.user_id
          where ap.coach_id = cp.id and u.account_status = 'ACTIVE' and exists (select 1 from public.athlete_programs pr
            where pr.athlete_id = ap.id and pr.status in ('ACTIVE', 'SCHEDULED', 'PAUSED') and pr.ends_at > now())) as active
        from public.coaches_profile cp) x
      where active > case b2b_plan when 'IGNICION' then 5 when 'EVOLUCION' then 15 when 'ELITE' then 149 else 0 end),
    'non_elite_with_elite_code', (select count(*) from public.coaches_profile where coalesce(b2b_plan, '') <> 'ELITE' and invite_code_elite is not null),
    'ignicion_with_evolucion_code', (select count(*) from public.coaches_profile where b2b_plan = 'IGNICION' and invite_code_evolucion is not null),
    'non_elite_with_white_label', (select count(*) from public.coaches_profile cp where coalesce(cp.b2b_plan, '') <> 'ELITE'
      and (select bool_or(to_jsonb(cp) ->> k is not null) from unnest(array['theme_id','theme_config','brand_logo_url','logo_url','watermark_text','watermark_pattern']) k)),
    'athletes_with_discipline_under_non_elite', (select count(distinct ap.id) from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id
      where coalesce(cp.b2b_plan, '') <> 'ELITE' and exists (select 1 from public.daily_logs dl where dl.user_id = ap.user_id)),
    'womens_shares_to_non_elite', case when to_regclass('private.womens_performance_shares') is null then null else
      (xpath('/row/n/text()', query_to_xml('select count(*) as n from private.womens_performance_shares s join public.coaches_profile cp on cp.id = s.coach_id where coalesce(cp.b2b_plan, '''') <> ''ELITE''', false, true, '')))[1]::text::int end,
    'pending_nominal_invitations', case when to_regclass('public.coach_athlete_invitations') is null then null else
      (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.coach_athlete_invitations where status = ''PENDING''', false, true, '')))[1]::text::int end
  ),
  -- Informativo para Trainer Pro V2 (no es dependencia de F0 ni de la corrección).
  'trainer_pro', (select json_build_object('impl_hash', h, 'state', case h when '5842f7fe4d' then 'ORIGINAL' when '7c3cf498a1' then 'P-A' when 'c32e428197' then 'P-B' when 'a2a537bbf8' then 'D4' else 'OTRO' end)
    from (select left(md5(replace(p.prosrc, chr(13), '')), 10) as h from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname = 'genesis_athlete_complete_training_session_impl') x),
  'storage', json_build_object(
    'athlete_evidence_bucket', exists (select 1 from storage.buckets where id = 'athlete_evidence'),
    'athlete_evidence_public', (select public from storage.buckets where id = 'athlete_evidence')
  ),
  'server', json_build_object('version', current_setting('server_version'), 'timezone', current_setting('TimeZone'))
)::text as preflight;

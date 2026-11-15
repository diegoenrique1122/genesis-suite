-- F5: alinea SOLO el laboratorio aislado genesis-a25 con los privilegios confirmados en la auditoría de solo lectura del remoto
-- (docs/GENESIS_F5_ALIGNMENT.md). Solo GRANT/REVOKE; no toca datos ni definiciones. Idempotente.
-- Todo ocurre en UNA transacción: si falla cualquier validación o comprobación posterior, no queda nada alineado a medias.
--   1. Control de destino: el llamador (scripts/lab/a25-up.mjs, que ya verificó contenedor, proyecto y puerto) debe haber fijado
--      `set genesis.align_target = 'genesis-a25'`. Sin eso el script se niega. No ejecutar en genesis-local-lab ni en el remoto.
--   2. Validación previa: cada función esperada existe UNA vez con su firma completa; no hay funciones inesperadas en public.
--   3. GRANT/REVOKE.
--   4. Comprobación posterior de privilegios EFECTIVOS (incluye PUBLIC y herencia de roles) y de la ACL exacta.
-- Plantillas de EXECUTE (además del propietario postgres): AS = authenticated + service_role; A = authenticated; S = service_role.
begin;

create temp table _align_expected (sig text primary key, tpl text not null) on commit drop;
insert into _align_expected (sig, tpl) values
    ($sig$complete_athlete_onboarding(p_code text, p_full_name text, p_age integer, p_weight numeric, p_height numeric, p_gender text, p_goal text, p_injuries text, p_front_url text, p_side_url text, p_back_url text, p_legal_accepted boolean)$sig$, 'S'),
    ($sig$ensure_immersive_athlete_profile()$sig$, 'AS'),
    ($sig$evaluate_athlete_badges(p_athlete_id uuid)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_apply_status(p_actor_user_id uuid, p_actor_session_id uuid, p_target_user_id uuid, p_action text, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_approve_coach(p_actor_user_id uuid, p_actor_session_id uuid, p_target_user_id uuid, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_begin_hard_delete_v2(p_actor_user_id uuid, p_actor_session_id uuid, p_target_user_id uuid, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_claim_hard_delete_recovery(p_actor_user_id uuid, p_actor_session_id uuid, p_target_user_id uuid, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_finalize_hard_delete_v2(p_actor_user_id uuid, p_actor_session_id uuid, p_operation_id uuid, p_attempt_count bigint, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_mark_hard_delete_recovery_required(p_actor_user_id uuid, p_actor_session_id uuid, p_operation_id uuid, p_attempt_count bigint, p_failure_stage text, p_failure_code text, p_ip_address text)$sig$, 'S'),
    ($sig$genesis_account_lifecycle_preflight(p_actor_user_id uuid, p_actor_session_id uuid, p_target_user_id uuid, p_action text)$sig$, 'S'),
    ($sig$genesis_athlete_complete_onboarding(p_actor_user_id uuid, p_actor_session_id uuid, p_code text, p_full_name text, p_age integer, p_weight numeric, p_height numeric, p_gender text, p_goal text, p_injuries text, p_front_url text, p_side_url text, p_back_url text, p_legal_accepted boolean)$sig$, 'S'),
    ($sig$genesis_athlete_complete_training_session(p_routine_day integer, p_time_zone text, p_performance_data jsonb)$sig$, 'AS'),
    ($sig$genesis_athlete_evaluate_badges(p_actor_user_id uuid, p_actor_session_id uuid, p_athlete_id uuid)$sig$, 'S'),
    ($sig$genesis_athlete_get_onboarding_draft(p_actor_user_id uuid, p_actor_session_id uuid)$sig$, 'S'),
    ($sig$genesis_athlete_resolve_coach_invite(p_actor_user_id uuid, p_actor_session_id uuid, p_code text)$sig$, 'S'),
    ($sig$genesis_athlete_save_onboarding_draft(p_actor_user_id uuid, p_actor_session_id uuid, p_draft jsonb)$sig$, 'S'),
    ($sig$genesis_claim_push_delivery_jobs(p_limit integer)$sig$, 'S'),
    ($sig$genesis_coach_activate_athlete_program(p_athlete_id uuid, p_package_tier text, p_service_focus text, p_duration_value integer, p_duration_unit text, p_starts_at timestamp with time zone)$sig$, 'AS'),
    ($sig$genesis_get_effective_nutrition_plan(p_program_id uuid, p_day_type text)$sig$, 'AS'),
    ($sig$genesis_register_push_subscription(p_endpoint text, p_p256dh text, p_auth_secret text, p_expires_at timestamp with time zone, p_user_agent text)$sig$, 'A'),
    ($sig$genesis_review_nutrition_version(p_program_id uuid, p_version_id uuid, p_expected_revision integer, p_decision text, p_note text)$sig$, 'AS'),
    ($sig$genesis_save_nutrition_draft(p_program_id uuid, p_version_id uuid, p_expected_revision integer, p_payload jsonb)$sig$, 'AS'),
    ($sig$genesis_select_nutrition_version(p_program_id uuid, p_version_id uuid, p_expected_selection_revision integer)$sig$, 'AS'),
    ($sig$genesis_settle_push_delivery(p_job_id uuid, p_expected_attempt_count integer, p_outcome text, p_http_status integer, p_error_code text, p_retry_after_seconds integer)$sig$, 'S'),
    ($sig$genesis_submit_nutrition_draft(p_program_id uuid, p_version_id uuid, p_expected_revision integer)$sig$, 'AS'),
    ($sig$genesis_unregister_push_subscription(p_endpoint text)$sig$, 'A'),
    ($sig$get_coach_roster_activity()$sig$, 'AS'),
    ($sig$resolve_coach_invite(p_code text)$sig$, 'S'),
    ($sig$save_daily_discipline_checkin(p_payload jsonb)$sig$, 'AS');

do $align$
declare
  v_missing text := '';
  v_dup text := '';
  v_unexpected text := '';
  v_fail text := '';
  r record;
  v_oid oid;
  v_n int;
  v_tbl text;
  v_role text;
  v_priv text;
  v_col name;
  v_expected boolean;
  v_acl_roles text;
  v_want text;
  tbl_exp jsonb := '{
    "athlete_programs":  {"anon": "", "authenticated": "SELECT", "authenticator": "", "service_role": "ALL"},
    "athletes_profile":  {"anon": "", "authenticated": "SELECT,UPDATE", "authenticator": "", "service_role": "ALL"}
  }'::jsonb;
begin
  -- 1. destino
  if coalesce(current_setting('genesis.align_target', true), '') <> 'genesis-a25' then
    raise exception 'ALINEACION_RECHAZADA: destino no identificado como el laboratorio genesis-a25 (falta genesis.align_target). No se cambió nada.';
  end if;
  if to_regclass('public.athlete_programs') is null or to_regclass('public.athletes_profile') is null then
    raise exception 'ALINEACION_RECHAZADA: faltan athlete_programs o athletes_profile.';
  end if;

  -- 2. firmas completas: ausentes, duplicadas, inesperadas
  for r in select sig from _align_expected order by sig loop
    select count(*) into v_n from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' = r.sig;
    if v_n = 0 then v_missing := v_missing || ' ' || r.sig || ';'; end if;
    if v_n > 1 then v_dup := v_dup || ' ' || r.sig || ';'; end if;
  end loop;
  for r in select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig, p.prokind from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and not exists (select 1 from _align_expected e where e.sig = p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')')
  loop v_unexpected := v_unexpected || ' ' || r.sig || ';'; end loop;
  if v_missing <> '' or v_dup <> '' or v_unexpected <> '' then
    raise exception 'ALINEACION_RECHAZADA: ausentes=[%] duplicadas=[%] inesperadas=[%]. No se cambió nada.', v_missing, v_dup, v_unexpected;
  end if;

  -- 3. tablas y funciones
  revoke all on table public.athlete_programs from public, anon, authenticated;
  grant select on table public.athlete_programs to authenticated;
  revoke all on table public.athletes_profile from public, anon, authenticated;
  grant select, update on table public.athletes_profile to authenticated;
  for r in select p.oid, e.tpl, p.oid::regprocedure::text as ref
             from pg_proc p join _align_expected e on e.sig = p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
            where p.pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.ref);
    if r.tpl = 'AS' then execute format('grant execute on function %s to authenticated, service_role', r.ref);
    elsif r.tpl = 'A' then execute format('grant execute on function %s to authenticated', r.ref);
    elsif r.tpl = 'S' then execute format('grant execute on function %s to service_role', r.ref);
    else raise exception 'ALINEACION_RECHAZADA: plantilla desconocida %', r.tpl; end if;
  end loop;

  -- 4a. privilegios efectivos de tabla y de columna (has_* incluye PUBLIC y herencia de roles) + ACL sin PUBLIC
  foreach v_tbl in array array['athlete_programs', 'athletes_profile'] loop
    foreach v_role in array array['anon', 'authenticated', 'authenticator', 'service_role'] loop
      v_want := tbl_exp -> v_tbl ->> v_role;
      foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
        v_expected := v_want = 'ALL' or (',' || v_want || ',') like ('%,' || v_priv || ',%');
        if has_table_privilege(v_role, ('public.' || v_tbl)::regclass, v_priv) is distinct from v_expected then
          v_fail := v_fail || format(' tabla %s %s %s esperado=%s;', v_tbl, v_role, v_priv, v_expected);
        end if;
      end loop;
      -- columnas: un GRANT por columna también cuenta como efectivo
      for v_col in select attname from pg_attribute where attrelid = ('public.' || v_tbl)::regclass and attnum > 0 and not attisdropped loop
        foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
          v_expected := v_want = 'ALL' or (',' || v_want || ',') like ('%,' || v_priv || ',%');
          if has_column_privilege(v_role, ('public.' || v_tbl)::regclass, v_col, v_priv) is distinct from v_expected then
            v_fail := v_fail || format(' columna %s.%s %s %s esperado=%s;', v_tbl, v_col, v_role, v_priv, v_expected);
          end if;
        end loop;
      end loop;
    end loop;
    if exists (select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                where c.oid = ('public.' || v_tbl)::regclass and a.grantee = 0) then
      v_fail := v_fail || format(' tabla %s concede privilegios a PUBLIC;', v_tbl);
    end if;
  end loop;

  -- 4b. EXECUTE efectivo de cada función modificada (PUBLIC, herencia) y ACL exacta
  for r in select p.oid, e.sig, e.tpl, pg_get_userbyid(p.proowner) as owner, coalesce(p.proacl, acldefault('f', p.proowner)) as acl
             from pg_proc p join _align_expected e on e.sig = p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
            where p.pronamespace = 'public'::regnamespace loop
    foreach v_role in array array['anon', 'authenticated', 'authenticator', 'service_role', 'postgres'] loop
      v_expected := case v_role
        when 'postgres' then true
        when 'authenticated' then r.tpl in ('AS', 'A')
        when 'service_role' then r.tpl in ('AS', 'S')
        else false end;
      if has_function_privilege(v_role, r.oid, 'EXECUTE') is distinct from v_expected then
        v_fail := v_fail || format(' EXECUTE %s %s esperado=%s;', r.sig, v_role, v_expected);
      end if;
    end loop;
    select string_agg(case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end || ':' || a.privilege_type, ',' order by a.grantee, a.privilege_type)
      into v_acl_roles from aclexplode(r.acl) a;
    v_want := case r.tpl when 'AS' then 'authenticated:EXECUTE,service_role:EXECUTE' when 'A' then 'authenticated:EXECUTE' else 'service_role:EXECUTE' end;
    if v_acl_roles like '%PUBLIC%' or v_acl_roles like '%anon%' then
      v_fail := v_fail || format(' ACL %s contiene PUBLIC o anon (%s);', r.sig, v_acl_roles);
    end if;
    if (select string_agg(x, ',' order by x) from unnest(string_to_array(v_acl_roles, ',')) x where x not like r.owner || ':%')
       is distinct from (select string_agg(x, ',' order by x) from unnest(string_to_array(v_want, ',')) x) then
      v_fail := v_fail || format(' ACL %s inesperada (%s);', r.sig, v_acl_roles);
    end if;
  end loop;

  if v_fail <> '' then
    raise exception 'ALINEACION_NO_COMPLETADA: privilegios efectivos inesperados:%. Se revierte todo.', v_fail;
  end if;
end
$align$;

select 'ALINEACION_VERIFICADA|funciones=' || count(*) from _align_expected;
commit;

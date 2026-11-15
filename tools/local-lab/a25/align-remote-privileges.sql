-- F5: alinea SOLO genesis-a25 con los privilegios confirmados en la auditoría de solo lectura del remoto
-- (docs/GENESIS_F5_ALIGNMENT.md). No toca datos ni definiciones de funciones; solo GRANT/REVOKE sobre
-- athlete_programs, athletes_profile y el EXECUTE de las funciones públicas. Idempotente.
-- Plantillas de EXECUTE (además del propietario postgres): 1655df13 = authenticated+service_role;
-- 48ea9841 = authenticated; 8dd1771e = service_role. Se identifica la función por nombre + hash del argumento.
-- ATENCIÓN: ejecutar únicamente contra el laboratorio genesis-a25 (a25-up.mjs lo comprueba antes).
revoke all on table public.athlete_programs from anon, authenticated;
grant select on table public.athlete_programs to authenticated;
revoke all on table public.athletes_profile from anon, authenticated;
grant select, update on table public.athletes_profile to authenticated;

do $align$
declare
  r record;
  v_args text;
begin
  for r in
    select p.oid, p.proname, t.acl,
           p.oid::regprocedure::text as sig
    from pg_catalog.pg_proc p
    join (values
    ('complete_athlete_onboarding', '49a7', '8dd1771e'),
    ('ensure_immersive_athlete_profile', 'd41d', '1655df13'),
    ('evaluate_athlete_badges', 'e269', '8dd1771e'),
    ('genesis_account_lifecycle_apply_status', '1bd6', '8dd1771e'),
    ('genesis_account_lifecycle_approve_coach', '060d', '8dd1771e'),
    ('genesis_account_lifecycle_begin_hard_delete_v2', '060d', '8dd1771e'),
    ('genesis_account_lifecycle_claim_hard_delete_recovery', '060d', '8dd1771e'),
    ('genesis_account_lifecycle_finalize_hard_delete_v2', '4959', '8dd1771e'),
    ('genesis_account_lifecycle_mark_hard_delete_recovery_required', '3f17', '8dd1771e'),
    ('genesis_account_lifecycle_preflight', 'd051', '8dd1771e'),
    ('genesis_athlete_complete_onboarding', '28c1', '8dd1771e'),
    ('genesis_athlete_complete_training_session', '6345', '1655df13'),
    ('genesis_athlete_evaluate_badges', '8752', '8dd1771e'),
    ('genesis_athlete_get_onboarding_draft', 'fbfa', '8dd1771e'),
    ('genesis_athlete_resolve_coach_invite', 'b158', '8dd1771e'),
    ('genesis_athlete_save_onboarding_draft', '8abb', '8dd1771e'),
    ('genesis_claim_push_delivery_jobs', '2032', '8dd1771e'),
    ('genesis_coach_activate_athlete_program', '88f0', '1655df13'),
    ('genesis_get_effective_nutrition_plan', '168b', '1655df13'),
    ('genesis_register_push_subscription', 'e8af', '48ea9841'),
    ('genesis_review_nutrition_version', 'def5', '1655df13'),
    ('genesis_save_nutrition_draft', '1e70', '1655df13'),
    ('genesis_select_nutrition_version', 'daff', '1655df13'),
    ('genesis_settle_push_delivery', '63b9', '8dd1771e'),
    ('genesis_submit_nutrition_draft', 'a6ce', '1655df13'),
    ('genesis_unregister_push_subscription', '3fb7', '48ea9841'),
    ('get_coach_roster_activity', 'd41d', '1655df13'),
    ('resolve_coach_invite', 'd387', '8dd1771e'),
    ('save_daily_discipline_checkin', 'f4af', '1655df13')
    ) as t(name, args_md5, acl)
      on t.name = p.proname and left(md5(pg_get_function_identity_arguments(p.oid)), 4) = t.args_md5
    where p.pronamespace = 'public'::regnamespace
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.sig);
    if r.acl = '1655df13' then execute format('grant execute on function %s to authenticated, service_role', r.sig);
    elsif r.acl = '48ea9841' then execute format('grant execute on function %s to authenticated', r.sig);
    elsif r.acl = '8dd1771e' then execute format('grant execute on function %s to service_role', r.sig);
    else raise exception 'plantilla de privilegios desconocida: %', r.acl; end if;
  end loop;
end
$align$;

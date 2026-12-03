
-- ------------------------------------------------------------------------------------------------ permisos
revoke all on function private.genesis_nutrition_unrecognized_allergies(text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_pending_allergies(private.nutrition_proposals) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_plan_time_zone(uuid) from public, anon, authenticated, service_role;
revoke all on function private.genesis_nutrition_inherit_activity() from public, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
declare
  v_def text := pg_catalog.pg_get_functiondef('public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)'::regprocedure);
begin
  if position('CLARIFY_ALLERGIES' in v_def) = 0 or position('GENESIS_PROPOSAL_TIME_ZONE_CONFIRMATION_REQUIRED' in v_def) = 0
     or position('GENESIS_PROPOSAL_ALLERGY_CLARIFICATION_REQUIRED' in v_def) = 0
     or position('UPDATE_ACTIVITY' in pg_catalog.pg_get_functiondef('public.genesis_nutrition_survey(uuid,text,integer,jsonb)'::regprocedure)) = 0 then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: definitions';
  end if;
  if private.genesis_nutrition_unrecognized_allergies('Kiwi y lácteos') <> array['kiwi']
     or cardinality(private.genesis_nutrition_unrecognized_allergies('Ninguna')) <> 0
     or cardinality(private.genesis_nutrition_unrecognized_allergies('N/A')) <> 0
     or private.genesis_nutrition_unrecognized_allergies('maní, Fresa; kiwi / fresa') <> array['fresa','kiwi'] then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: allergy parser';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_genesis_nutrition_inherit_activity' and not tgisinternal) then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: trigger';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_nutrition_unrecognized_allergies(text)', 'execute')
     or has_function_privilege('authenticated', 'private.genesis_nutrition_plan_time_zone(uuid)', 'execute')
     or has_function_privilege('anon', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute') then
    raise exception 'GENESIS_F2_ADJUST_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;

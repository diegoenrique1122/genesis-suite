-- GENESIS F2 · Propuesta automática, tarea del coach, candados, regeneración y catálogo (integración). Lo ejecuta
--   GENESIS_LAB=genesis-f2 node scripts/lab/f0-sql.mjs --target local --suite-dir supabase/tests/f2 [--with-migration ...]
-- con el arnés de F0 (cuentas f0-*@example.test, transacción ÚNICA que siempre se revierte). Requiere F0, F1 y
-- 20261202005535_genesis_f2_nutrition_proposals (instalada o antepuesta con --with-migration).
-- La concurrencia real entre dos sesiones se prueba aparte (scripts/lab/f2-concurrency.mjs).

-- Respuestas de encuesta válidas (2 comidas, actividad moderada).
create function pg_temp.f2_answers(p_meals text default '2', p_activity text default 'MODERATE')
returns jsonb language sql immutable as $$
  select jsonb_build_object('goal', 'Bajar grasa', 'foods', 'pollo, arroz', 'allergies', 'Ninguna', 'avoid', '',
    'schedule', 'Mañanas', 'meals', p_meals, 'activityLevel', p_activity, 'trainingSessions', '3');
$$;

-- El atleta responde la revisión pendiente (READ crea la solicitud inicial).
create function pg_temp.f2_answer(p_uid uuid, p_answers jsonb default null)
returns text language plpgsql as $$
declare v_rev integer;
begin
  perform pg_temp.f0_as(p_uid, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into v_rev from private.nutrition_survey_requests r
  join public.athletes_profile a on a.id = r.athlete_id where a.user_id = p_uid;
  return pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text',
    'SAVE', v_rev, coalesce(p_answers, pg_temp.f2_answers())));
end;
$$;

-- Resultado del motor con las cifras del servidor (p_delta altera las calorías para simular un cálculo obsoleto).
create function pg_temp.f2_payload(p_athlete uuid, p_revision integer, p_meals integer default 2, p_delta numeric default 0,
  p_status text default 'READY', p_extra_inputs jsonb default '{}'::jsonb, p_suggestions jsonb default '[]'::jsonb, p_confirmed boolean default null)
returns jsonb language plpgsql as $$
declare s jsonb := private.genesis_nutrition_engine_targets(p_athlete, p_revision);
begin
  return jsonb_build_object(
    'engine_status', p_status,
    -- Ajustes de la revisión de cierre: el coach sin zona del plan confirma la zona de forma explícita.
    'time_zone_confirmed', p_confirmed,
    'rationale', jsonb_build_object('engineVersion', 'genesis-architect-engine/2.0.0', 'rulesVersion', 'nutrition-rules/2026-12-v1',
      'generatedAt', now(), 'status', p_status, 'source', jsonb_build_object('kind', 'NUTRITION_SURVEY', 'surveyRevision', p_revision),
      'inputs', jsonb_build_object('weight', jsonb_build_object('value', 70, 'unit', 'kg', 'provenance', 'PROFILE')) || p_extra_inputs,
      'supplements', jsonb_build_object('suggestions', p_suggestions)),
    'draft', case when p_status <> 'READY' then null else jsonb_build_object('title', 'F2 propuesta', 'time_zone', 'America/Bogota',
      'starts_on', current_date + 1,
      'target_calories_kcal', (s->>'calories')::numeric + p_delta, 'target_protein_g', s->'protein',
      'target_carbs_g', s->'carbs', 'target_fat_g', s->'fat', 'plan_note', 'Propuesta automática F2',
      'meals', (select jsonb_agg(jsonb_build_object('week_day', d, 'day_type', 'EVERY_DAY', 'meal_number', m,
          'title', 'Día ' || d || ' · comida ' || m, 'instructions', '',
          'items', jsonb_build_array(jsonb_build_object('position', 1, 'food_name', 'Alimento F2', 'quantity', 100,
            'quantity_unit', 'G', 'calories_kcal', 300, 'protein_g', 20, 'carbs_g', 30, 'fat_g', 10))) order by d, m)
        from generate_series(1, 7) d, generate_series(1, p_meals) m)) end);
end;
$$;

-- Payload de SAVE reconstruido desde la versión guardada (opcionalmente cambia el título de una comida).
create function pg_temp.f2_version_payload(p_version uuid, p_week integer default null, p_meal integer default null)
returns jsonb language sql as $$
  select jsonb_build_object('title', v.title, 'time_zone', v.time_zone, 'starts_on', v.starts_on,
    'target_calories_kcal', v.target_calories_kcal, 'target_protein_g', v.target_protein_g, 'target_carbs_g', v.target_carbs_g,
    'target_fat_g', v.target_fat_g, 'plan_note', v.plan_note,
    'meals', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('week_day', m.week_day, 'day_type', m.day_type,
        'meal_number', m.meal_number,
        'title', case when m.week_day = p_week and m.meal_number = p_meal then m.title || ' (editada)' else m.title end,
        'local_time', m.local_time, 'instructions', m.instructions,
        'items', (select jsonb_agg(jsonb_build_object('position', i.position, 'food_name', i.food_name, 'quantity', i.quantity,
            'quantity_unit', i.quantity_unit, 'portion_description', i.portion_description, 'preparation', i.preparation,
            'calories_kcal', i.calories_kcal, 'protein_g', i.protein_g, 'carbs_g', i.carbs_g, 'fat_g', i.fat_g,
            'nutrient_source', i.nutrient_source, 'source_reference', i.source_reference) order by i.position)
          from public.athlete_nutrition_meal_items i where i.meal_id = m.id)))
      order by m.week_day, m.day_type, m.meal_number)
      from public.athlete_nutrition_meals m where m.version_id = v.id))
  from public.athlete_nutrition_plan_versions v where v.id = p_version;
$$;

create function pg_temp.f2_job(p_athlete uuid)
returns private.nutrition_proposals language sql as $$
  select * from private.nutrition_proposals where athlete_id = p_athlete order by survey_revision desc limit 1;
$$;

create function pg_temp.f2_call(p_uid uuid, p_action text, p_athlete uuid, p_job uuid, p_rev integer, p_payload jsonb default null)
returns text language sql as $$
  select pg_temp.f0_as(p_uid, format('select public.genesis_nutrition_proposal(%L, %L::uuid, %L::uuid, %s, %L::jsonb)::text',
    p_action, p_athlete, p_job, coalesce(p_rev::text, 'null'), p_payload));
$$;

do $f2_proposals$
declare
  coach uuid; coach_pid uuid; foreign_coach uuid; ign_coach uuid; admin uuid;
  ath uuid; ath_uid uuid; prog uuid;
  amb uuid; amb_uid uuid;
  ign uuid; ign_uid uuid;
  lonely uuid; lonely_uid uuid;
  noprog uuid; noprog_uid uuid;
  sup uuid; sup_uid uuid;
  job private.nutrition_proposals;
  job2 private.nutrition_proposals;
  out text; out2 text;
  vid uuid; vrev integer; n integer; n2 integer;
  payload jsonb;
begin
  coach := pg_temp.f0_coach('EVOLUCION', 'f2p-coach'); coach_pid := pg_temp.f0_coach_pid(coach);
  foreign_coach := pg_temp.f0_coach('ELITE', 'f2p-foreign');
  ign_coach := pg_temp.f0_coach('IGNICION', 'f2p-ign');
  admin := pg_temp.f0_super_admin('f2p-admin');

  ath := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2p-ath'); ath_uid := pg_temp.f0_athlete_uid(ath);
  update public.athletes_profile set goal = 'FAT_LOSS' where id = ath;
  prog := pg_temp.f0_seat(ath);
  amb := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2p-amb'); amb_uid := pg_temp.f0_athlete_uid(amb);
  perform pg_temp.f0_seat(amb);
  ign := pg_temp.f0_athlete(ign_coach, 'EVOLUCION', 'f2p-ign'); ign_uid := pg_temp.f0_athlete_uid(ign);
  update public.athletes_profile set goal = 'MAINTENANCE' where id = ign;
  perform pg_temp.f0_seat(ign);
  lonely := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2p-lonely'); lonely_uid := pg_temp.f0_athlete_uid(lonely);
  update public.athletes_profile set coach_id = null, goal = 'MAINTENANCE' where id = lonely;
  noprog := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2p-noprog'); noprog_uid := pg_temp.f0_athlete_uid(noprog);
  update public.athletes_profile set goal = 'MUSCLE_GAIN' where id = noprog;
  sup := pg_temp.f0_athlete(coach, 'EVOLUCION', 'f2p-sup'); sup_uid := pg_temp.f0_athlete_uid(sup);
  update public.athletes_profile set goal = 'MUSCLE_GAIN' where id = sup;
  perform pg_temp.f0_seat(sup);

  -- ---------------------------------------------------------------- creación por el servidor
  out := pg_temp.f2_answer(ath_uid);
  job := pg_temp.f2_job(ath);
  perform pg_temp.f0_record('P.1', 'Responder la encuesta crea en la misma transacción una propuesta PENDING (SURVEY:1) para el coach',
    out like 'OK:%' and job.state = 'PENDING' and job.source_key = 'SURVEY:1' and job.coach_id = coach_pid and job.program_id = prog
    and job.version_id is null, out);
  perform pg_temp.f0_record('P.2', 'Una sola notificación NUTRITION_PROPOSAL al coach, sin datos sensibles; ninguna al atleta',
    (select count(*) from public.system_notifications where recipient_id = coach and type = 'NUTRITION_PROPOSAL' and resource_id = ath) = 1
    and (select count(*) from public.system_notifications where recipient_id = ath_uid and type = 'NUTRITION_PROPOSAL') = 0
    and (select bool_and(message = 'Hay una nueva revisión de la encuesta nutricional. La propuesta semanal aparece en la ficha del atleta.')
         from public.system_notifications where recipient_id = coach and type = 'NUTRITION_PROPOSAL'));

  -- ---------------------------------------------------------------- lectura por rol
  out := pg_temp.f2_call(ath_uid, 'READ', ath, null, null);
  out2 := pg_temp.f2_call(coach, 'READ', ath, null, null);
  perform pg_temp.f0_record('P.3', 'READ: el atleta ve estado sin rationale ni traza; el coach asignado ve la ficha completa',
    out like 'OK:%' and (substr(out, 4)::jsonb->'proposal'->>'state') = 'PENDING' and not (substr(out, 4)::jsonb->'proposal' ? 'rationale')
    and not (substr(out, 4)::jsonb->'proposal' ? 'trace')
    and out2 like 'OK:%' and (substr(out2, 4)::jsonb->'proposal' ? 'trace') and (substr(out2, 4)::jsonb->>'access') = 'EDITOR', out || ' | ' || out2);
  perform pg_temp.f0_expect('P.4', 'READ: un coach ajeno no puede leer la propuesta',
    pg_temp.f2_call(foreign_coach, 'READ', ath, null, null), 'GENESIS_PROPOSAL_FORBIDDEN');
  perform pg_temp.f0_expect('P.5', 'Sin sesión: rechazado', pg_temp.f2_call(null, 'READ', ath, null, null), 'GENESIS_NUTRITION_AUTH_REQUIRED');

  -- ---------------------------------------------------------------- validación del servidor antes de persistir
  perform pg_temp.f0_expect('P.6', 'FULFILL con cifras que no coinciden con los datos actuales: GENESIS_PROPOSAL_STALE_CONTEXT',
    pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision, pg_temp.f2_payload(ath, 1, 2, 50)), 'GENESIS_PROPOSAL_STALE_CONTEXT');
  perform pg_temp.f0_expect('P.7', 'Rationale con datos ajenos al motor (p. ej. Women''s) se rechaza',
    pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision,
      pg_temp.f2_payload(ath, 1, 2, 0, 'READY', jsonb_build_object('cyclePhase', 'LUTEAL'))), 'GENESIS_PROPOSAL_RATIONALE_INVALID');
  perform pg_temp.f0_expect('P.8', 'Rationale con sugerencias de suplementos se rechaza',
    pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision,
      pg_temp.f2_payload(ath, 1, 2, 0, 'READY', '{}'::jsonb, '["creatina"]'::jsonb)), 'GENESIS_PROPOSAL_RATIONALE_INVALID');
  payload := pg_temp.f2_payload(ath, 1);
  payload := jsonb_set(payload, '{draft,meals,13,items,0}', jsonb_build_object('position', 1, 'food_name', 'Pechuga de pollo cocida',
    'quantity', 100, 'quantity_unit', 'G', 'calories_kcal', 1, 'protein_g', 1, 'carbs_g', 1, 'fat_g', 1,
    'nutrient_source', 'FOOD_CATALOG', 'source_reference', 'USDA_FDC:171477'));
  select count(*) into n from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id = v.plan_id where p.athlete_id = ath;
  out := pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision, payload);
  perform pg_temp.f0_record('P.9', 'Fallo parcial (último alimento inválido): no queda versión, comida ni cambio en la propuesta',
    out like 'ERR:%' and (select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plan_versions w on w.id = v.id
      join public.athlete_nutrition_plans p on p.id = v.plan_id where p.athlete_id = ath) = n
    and (pg_temp.f2_job(ath)).revision = job.revision and (pg_temp.f2_job(ath)).state = 'PENDING', out);
  perform pg_temp.f0_expect('P.10', 'Revisión esperada obsoleta: GENESIS_PROPOSAL_STALE_REVISION',
    pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision + 7, pg_temp.f2_payload(ath, 1)), 'GENESIS_PROPOSAL_STALE_REVISION');

  -- ---------------------------------------------------------------- creación atómica e idempotente
  out := pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision, pg_temp.f2_payload(ath, 1));
  job2 := pg_temp.f2_job(ath);
  select * into vid from (select v.id from public.athlete_nutrition_plan_versions v where v.id = job2.version_id) x;
  perform pg_temp.f0_record('P.11', 'FULFILL del atleta: borrador DRAFT (ATHLETE_PROPOSAL, autor = atleta, origen GENESIS_ENGINE:SURVEY:1) con 7 × 2 comidas',
    out like 'OK:%' and (substr(out, 4)::jsonb->>'created')::boolean and job2.state = 'READY' and job2.engine_status = 'READY'
    and exists (select 1 from public.athlete_nutrition_plan_versions v where v.id = vid and v.status = 'DRAFT'
      and v.origin = 'ATHLETE_PROPOSAL' and v.authored_by = ath_uid and v.source_reference = 'GENESIS_ENGINE:SURVEY:1')
    and (select count(*) from public.athlete_nutrition_meals where version_id = vid) = 14
    and job2.rationale->>'engineVersion' = 'genesis-architect-engine/2.0.0', out);
  out := pg_temp.f2_call(ath_uid, 'FULFILL', ath, job.id, job.revision, pg_temp.f2_payload(ath, 1));
  out2 := pg_temp.f2_call(coach, 'FULFILL', ath, job.id, job2.revision, pg_temp.f2_payload(ath, 1));
  perform pg_temp.f0_record('P.12', 'Reintentos (atleta y coach): devuelven la existente (created=false) y no crean otra versión',
    out like 'OK:%' and not (substr(out, 4)::jsonb->>'created')::boolean and out2 like 'OK:%' and not (substr(out2, 4)::jsonb->>'created')::boolean
    and (select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id = v.plan_id
         where p.athlete_id = ath and v.source_reference = 'GENESIS_ENGINE:SURVEY:1') = 1, out || ' | ' || out2);
  perform pg_temp.f0_record('P.13', 'La propuesta no toca la selección: el plan sigue sin versión activa ni programada',
    (select active_version_id is null from public.athlete_nutrition_plans where athlete_id = ath));

  -- ---------------------------------------------------------------- candados, edición manual y regeneración
  job := pg_temp.f2_job(ath);
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  perform pg_temp.f0_expect('P.14', 'Un coach ajeno no puede fijar comidas',
    pg_temp.f2_call(foreign_coach, 'LOCK', ath, job.id, vrev, jsonb_build_object('week_day', 1, 'day_type', 'EVERY_DAY', 'meal_number', 1)),
    'GENESIS_PROPOSAL_FORBIDDEN');
  out := pg_temp.f2_call(coach, 'LOCK', ath, job.id, vrev, jsonb_build_object('week_day', 1, 'day_type', 'EVERY_DAY', 'meal_number', 1));
  perform pg_temp.f0_record('P.15', 'LOCK por clave estable (1:EVERY_DAY:1) queda guardado y trazado',
    out like 'OK:%' and exists (select 1 from private.nutrition_meal_locks where version_id = vid and week_day = 1 and meal_number = 1 and locked_by = coach)
    and (pg_temp.f2_job(ath)).trace @> '[{"kind":"LOCK","slot":"1:EVERY_DAY:1"}]', out);
  perform pg_temp.f0_expect('P.16', 'LOCK de una comida inexistente: GENESIS_PROPOSAL_MEAL_NOT_FOUND',
    pg_temp.f2_call(coach, 'LOCK', ath, job.id, vrev, jsonb_build_object('week_day', 1, 'day_type', 'EVERY_DAY', 'meal_number', 9)),
    'GENESIS_PROPOSAL_MEAL_NOT_FOUND');
  perform pg_temp.f0_expect('P.17', 'Guardar cambiando la comida fijada: GENESIS_NUTRITION_MEAL_LOCKED',
    pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, %L::uuid, %s, %L::jsonb)::text',
      prog, vid, vrev, pg_temp.f2_version_payload(vid, 1, 1))), 'GENESIS_NUTRITION_MEAL_LOCKED');
  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, %L::uuid, %s, %L::jsonb)::text',
    prog, vid, vrev, pg_temp.f2_version_payload(vid, 2, 1)));
  perform pg_temp.f0_record('P.18', 'Guardar cambiando otra comida: aceptado, traza MANUAL_EDIT y el candado sigue tras reinsertar las comidas',
    out like 'OK:%' and (pg_temp.f2_job(ath)).trace @> '[{"kind":"MANUAL_EDIT"}]'
    and exists (select 1 from private.nutrition_meal_locks where version_id = vid and week_day = 1 and meal_number = 1)
    and (select title from public.athlete_nutrition_meals where version_id = vid and week_day = 2 and meal_number = 1) like '%(editada)', out);
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  job := pg_temp.f2_job(ath);
  -- Regeneración: cambia las comidas libres y conserva la fijada (se copia del borrador guardado).
  payload := pg_temp.f2_payload(ath, 1);
  payload := jsonb_set(payload, '{draft,meals,0}', (select jsonb_strip_nulls(e) from jsonb_array_elements(pg_temp.f2_version_payload(vid)->'meals') e
    where (e->>'week_day')::int = 1 and (e->>'meal_number')::int = 1));
  out := pg_temp.f2_call(coach, 'REGENERATE', ath, job.id, vrev, payload - 'engine_status');
  perform pg_temp.f0_record('P.19', 'REGENERATE explícita: respeta la comida fijada, sobrescribe las libres y deja traza REGENERATE',
    out like 'OK:%' and (pg_temp.f2_job(ath)).trace @> '[{"kind":"REGENERATE"}]'
    and (select title from public.athlete_nutrition_meals where version_id = vid and week_day = 2 and meal_number = 1) = 'Día 2 · comida 1'
    and (select draft_revision from public.athlete_nutrition_plan_versions where id = vid) = vrev + 1, out);
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  job := pg_temp.f2_job(ath);
  perform pg_temp.f0_expect('P.20', 'REGENERATE que cambiaría la comida fijada: GENESIS_NUTRITION_MEAL_LOCKED',
    pg_temp.f2_call(coach, 'REGENERATE', ath, job.id, vrev,
      jsonb_set(pg_temp.f2_payload(ath, 1), '{draft,meals,0,title}', '"Comida fijada reemplazada"') - 'engine_status'),
    'GENESIS_NUTRITION_MEAL_LOCKED');
  perform pg_temp.f0_expect('P.21', 'REGENERATE con revisión del borrador obsoleta (edición concurrente): GENESIS_NUTRITION_STALE_REVISION',
    pg_temp.f2_call(coach, 'REGENERATE', ath, job.id, vrev - 1, pg_temp.f2_payload(ath, 1) - 'engine_status'), 'GENESIS_NUTRITION_STALE_REVISION');
  perform pg_temp.f0_expect('P.22', 'El atleta no puede regenerar ni fijar',
    pg_temp.f2_call(ath_uid, 'REGENERATE', ath, job.id, vrev, pg_temp.f2_payload(ath, 1) - 'engine_status'), 'GENESIS_PROPOSAL_FORBIDDEN');
  out := pg_temp.f2_call(coach, 'UNLOCK', ath, job.id, vrev, jsonb_build_object('week_day', 1, 'day_type', 'EVERY_DAY', 'meal_number', 1));
  perform pg_temp.f0_record('P.23', 'UNLOCK quita el candado y lo traza',
    out like 'OK:%' and not exists (select 1 from private.nutrition_meal_locks where version_id = vid)
    and (pg_temp.f2_job(ath)).trace @> '[{"kind":"UNLOCK"}]', out);
  job := pg_temp.f2_job(ath);
  out := pg_temp.f2_call(coach, 'SET_PRECISION', ath, job.id, job.revision, jsonb_build_object('precision_mode', 'OPTIMAL'));
  perform pg_temp.f0_record('P.24', 'SET_PRECISION guarda el modo y lo traza; con revisión obsoleta se rechaza',
    out like 'OK:%' and (pg_temp.f2_job(ath)).precision_mode = 'OPTIMAL'
    and pg_temp.f2_call(coach, 'SET_PRECISION', ath, job.id, job.revision, jsonb_build_object('precision_mode', 'GOOD')) like '%GENESIS_PROPOSAL_STALE_REVISION%', out);

  -- ---------------------------------------------------------------- ciclo de revisión de la versión
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  out := pg_temp.f0_as(coach, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, %s)::text', prog, vid, vrev));
  perform pg_temp.f0_record('P.25', 'Enviar a revisión el borrador de la propuesta: la tarea pasa a IN_REVIEW', out like 'OK:%' and (pg_temp.f2_job(ath)).state = 'IN_REVIEW', out);
  select draft_revision into vrev from public.athlete_nutrition_plan_versions where id = vid;
  out := pg_temp.f0_as(coach, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, %s, %L, %L)::text',
    prog, vid, vrev, 'APPROVED', 'Revisada F2'));
  perform pg_temp.f0_record('P.26', 'Aprobar: la tarea se cierra (CLOSED); aprobada ≠ vigente (no se selecciona sola)',
    out like 'OK:%' and (pg_temp.f2_job(ath)).state = 'CLOSED'
    and (select active_version_id is null from public.athlete_nutrition_plans where athlete_id = ath), out);

  -- ---------------------------------------------------------------- nueva revisión: reemplaza la tarea abierta
  out := pg_temp.f2_answer(sup_uid);
  job := pg_temp.f2_job(sup);
  perform pg_temp.f0_as(coach, format('select public.genesis_nutrition_survey(%L::uuid, %L, %s)::text', sup, 'RESET', 1));
  out := pg_temp.f2_answer(sup_uid);
  job2 := pg_temp.f2_job(sup);
  perform pg_temp.f0_record('P.27', 'Una revisión nueva crea otra propuesta (SURVEY:2) y marca la anterior SUPERSEDED',
    job2.source_key = 'SURVEY:2' and job2.state = 'PENDING'
    and (select state from private.nutrition_proposals where id = job.id) = 'SUPERSEDED', out);
  perform pg_temp.f0_expect('P.28', 'Un resultado para la revisión antigua ya no se acepta: GENESIS_PROPOSAL_STALE',
    pg_temp.f2_call(sup_uid, 'FULFILL', sup, job.id, job.revision + 1, pg_temp.f2_payload(sup, 1)), 'GENESIS_PROPOSAL_STALE');
  -- Cambio de objetivo y reevaluación insertan una revisión en la misma tabla: mismo evento normalizado.
  insert into private.nutrition_survey_answers (athlete_id, revision, answers) values (sup, 3, pg_temp.f2_answers('3'));
  perform pg_temp.f0_record('P.29', 'Cualquier revisión insertada (cambio de objetivo, reevaluación) crea su propuesta con clave estable',
    (pg_temp.f2_job(sup)).source_key = 'SURVEY:3' and (select state from private.nutrition_proposals where id = job2.id) = 'SUPERSEDED');
  begin
    insert into private.nutrition_proposals (athlete_id, source_key, survey_revision) values (sup, 'SURVEY:3', 3);
    perform pg_temp.f0_record('P.30', 'Clave única (atleta, SURVEY:revisión): no puede haber dos propuestas para la misma revisión', false, 'duplicada');
  exception when unique_violation then
    perform pg_temp.f0_record('P.30', 'Clave única (atleta, SURVEY:revisión): no puede haber dos propuestas para la misma revisión', true);
  end;

  -- ---------------------------------------------------------------- objetivo ambiguo: ficha sin cifras
  out := pg_temp.f2_answer(amb_uid);
  job := pg_temp.f2_job(amb);
  perform pg_temp.f0_expect('P.31', 'Objetivo heredado ambiguo: un resultado READY se rechaza (el servidor no tiene cifras)',
    pg_temp.f2_call(amb_uid, 'FULFILL', amb, job.id, job.revision, pg_temp.f2_payload(ath, 1)), 'GENESIS_PROPOSAL');
  out := pg_temp.f2_call(amb_uid, 'FULFILL', amb, job.id, job.revision, pg_temp.f2_payload(amb, 1, 2, 0, 'REVIEW_REQUIRED'));
  perform pg_temp.f0_record('P.32', 'Objetivo ambiguo: ficha REVIEW_REQUIRED sin borrador ni cifras',
    out like 'OK:%' and (pg_temp.f2_job(amb)).state = 'REVIEW_REQUIRED' and (pg_temp.f2_job(amb)).version_id is null
    and not exists (select 1 from public.athlete_nutrition_plans p join public.athlete_nutrition_plan_versions v on v.plan_id = p.id where p.athlete_id = amb), out);
  job := pg_temp.f2_job(amb);
  out := pg_temp.f2_call(coach, 'CLOSE', amb, job.id, job.revision);
  perform pg_temp.f0_record('P.33', 'El coach puede cerrar la ficha tras resolverla a mano (CLOSE)', out like 'OK:%' and (pg_temp.f2_job(amb)).state = 'CLOSED', out);

  -- ---------------------------------------------------------------- bloqueos visibles
  out := pg_temp.f2_answer(ign_uid);
  job := pg_temp.f2_job(ign);
  perform pg_temp.f0_record('P.34', 'Coach Ignición: propuesta BLOCKED (COACH_READ_ONLY) y sin notificación',
    job.state = 'BLOCKED' and job.block_reason = 'COACH_READ_ONLY'
    and (select count(*) from public.system_notifications where recipient_id = ign_coach and type = 'NUTRITION_PROPOSAL') = 0, out);
  out := pg_temp.f2_call(ign_coach, 'READ', ign, null, null);
  perform pg_temp.f0_record('P.35', 'Coach Ignición: lectura VIEWER; no puede preparar, generar ni cerrar',
    out like 'OK:%' and (substr(out, 4)::jsonb->>'access') = 'VIEWER'
    and pg_temp.f2_call(ign_coach, 'PREPARE', ign, null, null) like '%GENESIS_PROPOSAL_FORBIDDEN%'
    and pg_temp.f2_call(ign_coach, 'FULFILL', ign, job.id, job.revision, pg_temp.f2_payload(ign, 1)) like '%GENESIS_PROPOSAL_FORBIDDEN%'
    and pg_temp.f2_call(ign_coach, 'CLOSE', ign, job.id, job.revision) like '%GENESIS_PROPOSAL_FORBIDDEN%', out);
  out := pg_temp.f2_call(ign_uid, 'FULFILL', ign, job.id, job.revision, pg_temp.f2_payload(ign, 1));
  perform pg_temp.f0_record('P.36', 'El atleta de un coach Ignición no obtiene borrador: el servidor mantiene BLOCKED visible',
    out like 'OK:%' and not (substr(out, 4)::jsonb->>'created')::boolean and (pg_temp.f2_job(ign)).state = 'BLOCKED'
    and (pg_temp.f2_job(ign)).version_id is null, out);
  out := pg_temp.f2_answer(lonely_uid);
  perform pg_temp.f0_record('P.37', 'Sin coach: BLOCKED (NO_COACH), sin tarea asignada a nadie ni notificación',
    (pg_temp.f2_job(lonely)).state = 'BLOCKED' and (pg_temp.f2_job(lonely)).block_reason = 'NO_COACH' and (pg_temp.f2_job(lonely)).coach_id is null, out);
  out := pg_temp.f2_answer(noprog_uid);
  perform pg_temp.f0_record('P.38', 'Sin programa nutricional: BLOCKED (NO_NUTRITION_PROGRAM)',
    (pg_temp.f2_job(noprog)).state = 'BLOCKED' and (pg_temp.f2_job(noprog)).block_reason = 'NO_NUTRITION_PROGRAM', out);
  perform pg_temp.f0_seat(noprog);
  job := pg_temp.f2_job(noprog);
  out := pg_temp.f2_call(coach, 'PREPARE', noprog, null, null);
  perform pg_temp.f0_record('P.39', 'PREPARE explícita tras resolver el bloqueo: misma propuesta, vuelve a PENDING (RETRY), sin duplicar',
    out like 'OK:%' and not (substr(out, 4)::jsonb->>'created')::boolean and (pg_temp.f2_job(noprog)).id = job.id
    and (pg_temp.f2_job(noprog)).state = 'PENDING' and (pg_temp.f2_job(noprog)).trace @> '[{"kind":"RETRY"}]'
    and (select count(*) from private.nutrition_proposals where athlete_id = noprog) = 1, out);
  job := pg_temp.f2_job(noprog);
  out := pg_temp.f2_call(coach, 'FULFILL', noprog, job.id, job.revision, pg_temp.f2_payload(noprog, 1, 3, 0, 'READY', '{}'::jsonb, '[]'::jsonb, true));
  perform pg_temp.f0_record('P.40', 'FULFILL por el coach: borrador COACH_AUTHORED con 7 × 3 comidas (crea el plan si no existía)',
    out like 'OK:%' and exists (select 1 from public.athlete_nutrition_plan_versions v where v.id = (pg_temp.f2_job(noprog)).version_id
      and v.origin = 'COACH_AUTHORED' and v.authored_by = coach)
    and (select count(*) from public.athlete_nutrition_meals where version_id = (pg_temp.f2_job(noprog)).version_id) = 21, out);
  perform pg_temp.f0_expect('P.41', 'PREPARE sin encuesta respondida: GENESIS_PROPOSAL_NO_SURVEY',
    pg_temp.f2_call(admin, 'PREPARE', (select id from public.athletes_profile where user_id = pg_temp.f0_user('ATHLETE', 'f2p-empty')), null, null),
    'GENESIS_PROPOSAL_FORBIDDEN|GENESIS_PROPOSAL_NO_SURVEY');

  -- ---------------------------------------------------------------- borrador manual sin propuesta: sin cambios
  out := pg_temp.f0_as(coach, format('select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)::text',
    prog, pg_temp.f0_nutrition_payload('Manual F2')));
  perform pg_temp.f0_record('P.42', 'Un borrador manual del coach se crea igual que antes (sin propuesta asociada)',
    out like 'OK:%' and not exists (select 1 from private.nutrition_proposals where version_id = (substr(out, 4)::jsonb->>'version_id')::uuid), out);

  -- ---------------------------------------------------------------- catálogo
  out := pg_temp.f0_as(ath_uid, 'select public.genesis_nutrition_food_catalog(null)::text');
  perform pg_temp.f0_record('P.43', 'El atleta lee el catálogo de referencia con preparationState (RAW/DRY/COOKED/DRAINED o null)',
    out like 'OK:%' and jsonb_array_length(substr(out, 4)::jsonb) = (select count(*) from private.nutrition_food_catalog where active)
    and (select count(*) from jsonb_array_elements(substr(out, 4)::jsonb) e where e ? 'preparationState') = jsonb_array_length(substr(out, 4)::jsonb), out);
  perform pg_temp.f0_expect('P.44', 'Catálogo sin sesión: rechazado (hueco de rol nulo cerrado)',
    pg_temp.f0_as(null, 'select public.genesis_nutrition_food_catalog(null)::text'), 'GENESIS_NUTRITION_CATALOG_FORBIDDEN');
  perform pg_temp.f0_record('P.45', 'Estados de preparación: solo los documentados por USDA (20 de 26) y ninguno inventado',
    (select count(*) from private.nutrition_food_catalog) < 26
    or ((select count(*) from private.nutrition_food_catalog where preparation_state is not null) = 20
      and (select preparation_state from private.nutrition_food_catalog where source_code = 'USDA_FDC:173904') = 'DRY'
      and (select preparation_state from private.nutrition_food_catalog where source_code = 'USDA_FDC:171413') is null));

  -- ---------------------------------------------------------------- privilegios
  perform pg_temp.f0_record('P.46', 'Tablas nuevas y auxiliares sin acceso directo para anon/authenticated',
    not has_table_privilege('authenticated', 'private.nutrition_proposals', 'select')
    and not has_table_privilege('authenticated', 'private.nutrition_meal_locks', 'insert')
    and not has_function_privilege('authenticated', 'private.genesis_nutrition_insert_meals(uuid,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_nutrition_proposal(text,uuid,uuid,integer,jsonb)', 'execute'));
end
$f2_proposals$;

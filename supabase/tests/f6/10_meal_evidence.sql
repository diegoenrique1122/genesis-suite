-- GENESIS F6 · Suite 10 · Ciclo de vida de la evidencia de comidas (F6.1).
-- Se ejecuta con el arnés de F0 (00_harness.sql + esta suite + 99_emit.sql) en UNA transacción que se revierte siempre.
-- Los objetos de Storage son filas sintéticas de storage.objects (sin binario): la API de Storage se simula borrando la fila,
-- igual que hace el servidor de Storage al confirmar un borrado.

do $f6_evidence$
declare
  ce uuid; cevo uuid; cother uuid; cnew uuid; sa uuid;
  a1 uuid; a1u uuid; a2 uuid; a2u uuid; real_a uuid; real_u uuid;
  today date := current_date;
  meal_old text; meal_reviewed text; meal_new text; meal_other text; meal_real text; meal_failed text; meal_ref2 text;
  onboarding_old text; progress_old text; protected_meal text; ambiguous_nested text; ambiguous_prefix text;
  out text; j jsonb; run1 uuid; run2 uuid; run3 uuid;
  log_hash_before text; log_hash_after text;
begin
  -- La API de Storage borra con storage.allow_delete_query = true (storage.protect_delete); aquí se simula igual, solo en la
  -- transacción de la suite.
  perform set_config('storage.allow_delete_query', 'true', true);
  ce := pg_temp.f0_coach('ELITE', 'f6e-elite');
  cevo := pg_temp.f0_coach('EVOLUCION', 'f6e-evo');
  cother := pg_temp.f0_coach('ELITE', 'f6e-other');
  cnew := pg_temp.f0_coach('ELITE', 'f6e-new');
  sa := pg_temp.f0_super_admin('f6e-admin');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f6e-a1');
  a1u := pg_temp.f0_athlete_uid(a1);
  a2 := pg_temp.f0_athlete(cevo, 'ELITE', 'f6e-a2');
  a2u := pg_temp.f0_athlete_uid(a2);
  real_a := pg_temp.f0_athlete(ce, 'ELITE', 'f6e-real');
  real_u := pg_temp.f0_athlete_uid(real_a);
  -- Cuenta NO sintética (dominio distinto de example.test): nunca se borra en modo sintético.
  update auth.users set email = 'f6-real-' || left(real_u::text, 8) || '@genesis-real.invalid' where id = real_u;

  -- Formato vigente de F3 (carpeta de fecha + franja_uuid) y formato anterior a F3 (plano): ambos reconocidos.
  meal_old := a1::text || '/daily_meals/' || (current_date - 3)::text || '/desayuno_' || gen_random_uuid()::text || '.webp';
  meal_reviewed := a1::text || '/daily_meals/' || current_date::text || '/almuerzo_' || gen_random_uuid()::text || '.webp';
  meal_new := a1::text || '/daily_meals/meal_new_' || left(gen_random_uuid()::text, 8) || '.webp';
  meal_failed := a1::text || '/daily_meals/meal_fail_' || left(gen_random_uuid()::text, 8) || '.webp';
  meal_ref2 := a1::text || '/daily_meals/meal_ref2_' || left(gen_random_uuid()::text, 8) || '.webp';
  meal_other := a2::text || '/daily_meals/meal_a2_' || left(gen_random_uuid()::text, 8) || '.webp';
  meal_real := real_a::text || '/daily_meals/meal_real_' || left(gen_random_uuid()::text, 8) || '.webp';
  onboarding_old := a1::text || '/week_0/front_1.webp';
  progress_old := a1::text || '/week_3/side_1.webp';
  protected_meal := a1::text || '/daily_meals/meal_prot_' || left(gen_random_uuid()::text, 8) || '.webp';
  ambiguous_nested := a1::text || '/daily_meals/2026-12-01/extra/meal_nested.webp';
  ambiguous_prefix := 'legacy/daily_meals/meal_legacy.webp';

  insert into storage.objects (bucket_id, name, owner_id, metadata, created_at) values
    ('athlete_evidence', meal_old, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '73 hours'),
    ('athlete_evidence', meal_reviewed, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '2 hours'),
    ('athlete_evidence', meal_new, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '1 hour'),
    ('athlete_evidence', meal_failed, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '80 hours'),
    ('athlete_evidence', meal_ref2, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '30 minutes'),
    ('athlete_evidence', meal_other, a2u::text, '{"mimetype":"image/webp","size":100}', now() - interval '90 hours'),
    ('athlete_evidence', meal_real, real_u::text, '{"mimetype":"image/webp","size":100}', now() - interval '90 hours'),
    ('athlete_evidence', onboarding_old, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '400 days'),
    ('athlete_evidence', progress_old, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '60 days'),
    ('athlete_evidence', protected_meal, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '90 hours'),
    ('athlete_evidence', ambiguous_nested, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '90 hours'),
    ('athlete_evidence', ambiguous_prefix, a1u::text, '{"mimetype":"image/webp","size":100}', now() - interval '90 hours');
  insert into public.athlete_photos (athlete_id, coach_id, week_number, front_path)
  values (a1, pg_temp.f0_coach_pid(ce), 9, protected_meal);

  -- Registro del día con las fotos adjuntas (fixture por la vía de mantenimiento de F3).
  perform pg_temp.f0_daily_log_fixture(a1u, today - 3, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(
      jsonb_build_object('key', 'meal:v1:m1', 'plan_version_id', gen_random_uuid(), 'meal_id', gen_random_uuid(), 'status', 'NO_REALIZADO',
        'photo_path', meal_old, 'note', 'Nota privada'),
      jsonb_build_object('key', 'meal:v1:m2', 'plan_version_id', gen_random_uuid(), 'meal_id', gen_random_uuid(), 'status', 'REALIZADO',
        'photo_path', meal_failed))));
  perform pg_temp.f0_daily_log_fixture(a1u, today, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(
      jsonb_build_object('key', 'meal:v2:m1', 'plan_version_id', gen_random_uuid(), 'meal_id', gen_random_uuid(), 'status', 'PARCIAL',
        'photo_path', meal_reviewed),
      jsonb_build_object('key', 'meal:v2:m2', 'plan_version_id', gen_random_uuid(), 'meal_id', gen_random_uuid(), 'status', 'REALIZADO',
        'photo_path', meal_new))));
  perform pg_temp.f0_daily_log_fixture(a2u, today - 4, jsonb_build_object('schema_version', '5', 'time_zone', 'UTC',
    'meals', jsonb_build_array(jsonb_build_object('key', 'meal:v3:m1', 'status', 'REALIZADO', 'photo_path', meal_other))));
  select md5(d.habits_data::text) into log_hash_before from public.daily_logs d where d.user_id = a1u and d.log_date = today - 3;

  -- ---------------------------------------------------------------------------------------------- política
  perform pg_temp.f0_record('E.01', 'Política activa f6-docker-72h-24h (72 h desde la recepción / 24 h tras revisión) y ejecución real desactivada',
    (select count(*) from private.meal_evidence_policy where active) = 1
    and (select version from private.meal_evidence_policy where active) = 'f6-docker-72h-24h'
    and (select received_ttl = interval '72 hours' and reviewed_ttl = interval '24 hours' and not execute_enabled
         from private.meal_evidence_policy where active));

  -- ---------------------------------------------------------------------------------------------- permisos de la purga
  perform pg_temp.f0_record('E.02', 'La purga es solo de servidor: atleta, coach Élite, Super Admin y anónimo autenticado rechazados (42501)',
    pg_temp.f0_as(a1u, 'select public.genesis_meal_evidence_purge(''PLAN'', ''{}'')::text') ~ '^ERR:42501'
    and pg_temp.f0_as(ce, 'select public.genesis_meal_evidence_purge(''PLAN'', ''{}'')::text') ~ '^ERR:42501'
    and pg_temp.f0_as(sa, 'select public.genesis_meal_evidence_purge(''PLAN'', ''{}'')::text') ~ '^ERR:42501'
    and pg_temp.f0_as(null, 'select public.genesis_meal_evidence_purge(''PLAN'', ''{}'')::text') ~ '^ERR:42501'
    and not has_function_privilege('authenticated', 'public.genesis_meal_evidence_purge(text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.genesis_meal_evidence_purge(text,jsonb)', 'execute'));

  -- ---------------------------------------------------------------------------------------------- simulación
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50}'')::text');
  j := substr(out, 4)::jsonb;
  perform pg_temp.f0_record('E.03', 'Simulación: lista solo comidas canónicas vencidas (72 h) de cualquier cuenta; excluye las recientes',
    out like 'OK:%' and j ->> 'mode' = 'DRY_RUN'
    and exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' = meal_old and c ->> 'reason' = 'EXPIRED')
    and exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' = meal_real)
    and not exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' in (meal_reviewed, meal_new, meal_ref2)),
    left(out, 300));
  perform pg_temp.f0_record('E.04', 'Alta y progreso (week_0, week_3) nunca aparecen; una comida enlazada en athlete_photos queda protegida',
    not exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' in (onboarding_old, progress_old, protected_meal))
    and (j #>> '{counts,protected}')::int >= 1);
  perform pg_temp.f0_record('E.05', 'Rutas ambiguas (anidada, prefijo que no es una atleta) se listan como ambiguas y no son candidatas',
    j -> 'ambiguous' ? ambiguous_nested and j -> 'ambiguous' ? ambiguous_prefix
    and not exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' in (ambiguous_nested, ambiguous_prefix)));
  perform pg_temp.f0_record('E.06', 'La simulación no crea metadatos ni reclama nada (solo su fila de auditoría DRY_RUN)',
    not exists (select 1 from private.meal_evidence_lifecycle l where l.athlete_id in (a1, a2, real_a))
    and exists (select 1 from private.meal_evidence_purge_runs r where r.id = (j ->> 'runId')::uuid and r.mode = 'DRY_RUN' and r.finished_at is not null));

  -- ---------------------------------------------------------------------------------------------- revisión del coach
  out := pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_reviewed));
  perform pg_temp.f0_record('E.07', 'Coach Élite asignado marca revisada una foto adjunta: vence 24 h después (antes que 72 h desde la recepción)',
    out like 'OK:%' and (substr(out, 4)::jsonb ->> 'changed')::boolean
    and abs(extract(epoch from ((substr(out, 4)::jsonb ->> 'dueAt')::timestamptz - (now() + interval '24 hours')))) < 5, left(out, 300));
  out := pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_reviewed));
  perform pg_temp.f0_record('E.08', 'Revisar otra vez es idempotente: sin cambio y misma hora de revisión',
    out like 'OK:%' and not (substr(out, 4)::jsonb ->> 'changed')::boolean
    and (select count(*) from private.meal_evidence_lifecycle where object_path = meal_reviewed and revision = 1) = 1, left(out, 300));
  perform pg_temp.f0_record('E.09', 'Revisión rechazada a la atleta, a Super Admin, a un coach Élite ajeno y al coach asignado no Élite',
    pg_temp.f0_as(a1u, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_new)) ~ 'GENESIS_MEAL_EVIDENCE_REVIEW_FORBIDDEN'
    and pg_temp.f0_as(sa, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_new)) ~ 'GENESIS_MEAL_EVIDENCE_REVIEW_FORBIDDEN'
    and pg_temp.f0_as(cother, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_new)) ~ 'GENESIS_MEAL_EVIDENCE_REVIEW_FORBIDDEN'
    and pg_temp.f0_as(cevo, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a2, meal_other)) ~ 'GENESIS_MEAL_EVIDENCE_REVIEW_FORBIDDEN');
  perform pg_temp.f0_record('E.10', 'Revisión rechazada si la foto no está adjunta a un registro, es de otra atleta o no es de comida',
    pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_ref2)) ~ 'GENESIS_MEAL_EVIDENCE_NOT_ATTACHED'
    and pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_real)) ~ 'GENESIS_MEAL_EVIDENCE_PATH_INVALID'
    and pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, onboarding_old)) ~ 'GENESIS_MEAL_EVIDENCE_PATH_INVALID');

  -- ---------------------------------------------------------------------------------------------- estado por ruta
  out := pg_temp.f0_as(a1u, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1,
    array[meal_reviewed, meal_new, meal_real, 'https://x.supabase.co/storage/v1/object/public/athlete_evidence/' || meal_new, onboarding_old]));
  j := substr(out, 4)::jsonb;
  perform pg_temp.f0_record('E.11', 'Estado para la propia atleta: activa revisada, activa sin revisar; ajena, URL heredada y alta = UNAVAILABLE',
    out like 'OK:%' and j #>> array[meal_reviewed, 'state'] = 'ACTIVE' and j #>> array[meal_reviewed, 'reviewedAt'] is not null
    and j #>> array[meal_new, 'state'] = 'ACTIVE' and j #>> array[meal_new, 'reviewedAt'] is null
    and j #>> array[meal_real, 'state'] = 'UNAVAILABLE' and j #>> array[onboarding_old, 'state'] = 'UNAVAILABLE'
    and (select count(*) from jsonb_object_keys(j)) = 5, left(out, 400));
  perform pg_temp.f0_record('E.12', 'Estado: coach Élite asignado y Super Admin leen; coach ajeno, coach no Élite y atleta ajena rechazados',
    pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1, array[meal_new])) like 'OK:%'
    and pg_temp.f0_as(sa, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1, array[meal_new])) like 'OK:%'
    and pg_temp.f0_as(cother, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1, array[meal_new])) ~ 'GENESIS_MEAL_EVIDENCE_ACCESS_DENIED'
    and pg_temp.f0_as(cevo, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a2, array[meal_other])) ~ 'GENESIS_MEAL_EVIDENCE_ACCESS_DENIED'
    and pg_temp.f0_as(a2u, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1, array[meal_new])) ~ 'GENESIS_MEAL_EVIDENCE_ACCESS_DENIED');

  -- ---------------------------------------------------------------------------------------------- vencimiento por revisión
  update private.meal_evidence_lifecycle set reviewed_at = now() - interval '25 hours' where object_path = meal_reviewed;
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50}'')::text');
  j := substr(out, 4)::jsonb;
  perform pg_temp.f0_record('E.13', 'Revisada hace 25 h (recibida hace 2 h): vence por revisión, motivo REVIEWED',
    exists (select 1 from jsonb_array_elements(j -> 'candidates') c where c ->> 'path' = meal_reviewed and c ->> 'reason' = 'REVIEWED'),
    left(out, 300));

  -- ---------------------------------------------------------------------------------------------- ejecución
  perform pg_temp.f0_expect('E.14', 'EXECUTE con la política desactivada: rechazado (42501) y nada reclamado',
    pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50,"claim":true,"mode":"EXECUTE"}'')::text'),
    'GENESIS_MEAL_EVIDENCE_EXECUTION_DISABLED');
  perform pg_temp.f0_record('E.15', 'Límites: lote 0, 51, modo desconocido y reclamación en simulación rechazados',
    pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":0}'')::text') ~ 'PAYLOAD_INVALID'
    and pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":51}'')::text') ~ 'PAYLOAD_INVALID'
    and pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"mode":"ALL"}'')::text') ~ 'PAYLOAD_INVALID'
    and pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"claim":true}'')::text') ~ 'PAYLOAD_INVALID'
    and pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''NUKE'', ''{}'')::text') ~ 'ACTION_INVALID');

  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":2,"claim":true,"mode":"EXECUTE_SYNTHETIC"}'')::text');
  j := substr(out, 4)::jsonb;
  run1 := (j ->> 'runId')::uuid;
  perform pg_temp.f0_record('E.16', 'Modo sintético con lote 2: reclama exactamente 2 objetos vencidos de cuentas @example.test',
    out like 'OK:%' and jsonb_array_length(j -> 'claimed') = 2
    and not exists (select 1 from jsonb_array_elements(j -> 'claimed') c where c ->> 'path' = meal_real), left(out, 400));
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50,"claim":true,"mode":"EXECUTE_SYNTHETIC"}'')::text');
  j := substr(out, 4)::jsonb;
  run2 := (j ->> 'runId')::uuid;
  perform pg_temp.f0_record('E.17', 'Segunda ejecución concurrente: no vuelve a reclamar lo de la primera y nunca la cuenta real',
    out like 'OK:%'
    and not exists (select 1 from jsonb_array_elements(j -> 'claimed') c where c ->> 'path' in (
      select l.object_path from private.meal_evidence_lifecycle l where l.claim_run = run1))
    and not exists (select 1 from jsonb_array_elements(j -> 'claimed') c where c ->> 'path' = meal_real)
    and (select count(*) from private.meal_evidence_lifecycle l where l.claim_run in (run1, run2)
      and l.object_path in (meal_old, meal_reviewed, meal_failed, meal_other)) = 4, left(out, 400));

  -- Fallo parcial: un objeto sigue (STILL_PRESENT), otro falla en Storage (FAILED), los demás se borran.
  delete from storage.objects where bucket_id = 'athlete_evidence' and name in (meal_old, meal_reviewed, meal_other);
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', (select claim_run from private.meal_evidence_lifecycle where object_path = meal_old),
    'results', (select jsonb_agg(jsonb_build_object('path', l.object_path, 'outcome', 'DELETED'))
      from private.meal_evidence_lifecycle l where l.claim_run = (select claim_run from private.meal_evidence_lifecycle where object_path = meal_old)))));
  perform pg_temp.f0_record('E.18', 'Confirmación: solo se archiva lo que ya no está en storage.objects',
    out like 'OK:%' and (select state from private.meal_evidence_lifecycle where object_path = meal_old) = 'ARCHIVED', left(out, 400));
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', (select claim_run from private.meal_evidence_lifecycle where object_path = meal_failed),
    'results', jsonb_build_array(jsonb_build_object('path', meal_failed, 'outcome', 'FAILED', 'error', 'timeout; reset by peer')))));
  perform pg_temp.f0_record('E.19', 'Fallo de Storage: sigue activa, intento +1, error saneado y reclamación liberada para reintentar',
    out like 'OK:%' and (select state = 'ACTIVE' and attempts = 1 and last_error = 'TIMEOUT__RESET_BY_PEER' and claim_run is null
      from private.meal_evidence_lifecycle where object_path = meal_failed), left(out, 300));
  -- Confirmar como borrado un objeto que sigue existiendo (borrado silenciosamente fallido).
  update private.meal_evidence_lifecycle set claim_run = run2, claim_until = now() + interval '5 minutes' where object_path = meal_failed;
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', run2, 'results', jsonb_build_array(jsonb_build_object('path', meal_failed, 'outcome', 'DELETED')))));
  perform pg_temp.f0_record('E.20', '«Borrado» que no se confirma en storage.objects: STILL_PRESENT, no se archiva',
    out ~ 'STILL_PRESENT' and (select state = 'ACTIVE' and attempts = 2 and last_error = 'STILL_PRESENT' from private.meal_evidence_lifecycle
      where object_path = meal_failed), left(out, 300));

  -- Reintento e idempotencia.
  delete from storage.objects where bucket_id = 'athlete_evidence' and name = meal_failed;
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50,"claim":true,"mode":"EXECUTE_SYNTHETIC"}'')::text');
  run3 := (substr(out, 4)::jsonb ->> 'runId')::uuid;
  perform pg_temp.f0_record('E.21', 'Reintento: el objeto que falló vuelve a reclamarse en una ejecución nueva',
    (select claim_run from private.meal_evidence_lifecycle where object_path = meal_failed) = run3, left(out, 300));
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', run3, 'final', true, 'results', jsonb_build_array(jsonb_build_object('path', meal_failed, 'outcome', 'ABSENT')))));
  perform pg_temp.f0_record('E.22', 'Objeto ya ausente (ABSENT): se archiva como vencido; la ejecución queda cerrada',
    (select state = 'ARCHIVED' and archive_reason = 'EXPIRED' from private.meal_evidence_lifecycle where object_path = meal_failed)
    and (select finished_at is not null and absent = 1 from private.meal_evidence_purge_runs where id = run3), left(out, 300));
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', run3, 'results', jsonb_build_array(jsonb_build_object('path', meal_failed, 'outcome', 'DELETED')))));
  perform pg_temp.f0_record('E.23', 'Confirmación repetida: ALREADY_ARCHIVED y contadores sin cambios',
    out ~ 'ALREADY_ARCHIVED' and (select absent = 1 and deleted = 0 from private.meal_evidence_purge_runs where id = run3), left(out, 300));
  perform pg_temp.f0_expect('E.24', 'Una ejecución ajena no puede confirmar un objeto que no reclamó (NOT_CLAIMED)',
    pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
      'run_id', run1, 'results', jsonb_build_array(jsonb_build_object('path', meal_new, 'outcome', 'DELETED'))))), 'NOT_CLAIMED');

  -- Reclamación caducada: otra ejecución la toma y la antigua ya no puede confirmar.
  update storage.objects set created_at = now() - interval '73 hours' where bucket_id = 'athlete_evidence' and name = meal_ref2;
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50,"claim":true,"mode":"EXECUTE_SYNTHETIC"}'')::text');
  run1 := (substr(out, 4)::jsonb ->> 'runId')::uuid;
  update private.meal_evidence_lifecycle set claim_until = now() - interval '1 second' where object_path = meal_ref2;
  out := pg_temp.f0_as_service('select public.genesis_meal_evidence_purge(''PLAN'', ''{"limit":50,"claim":true,"mode":"EXECUTE_SYNTHETIC"}'')::text');
  run2 := (substr(out, 4)::jsonb ->> 'runId')::uuid;
  perform pg_temp.f0_record('E.25', 'Reclamación caducada: otra ejecución la toma y la antigua recibe NOT_CLAIMED',
    (select claim_run from private.meal_evidence_lifecycle where object_path = meal_ref2) = run2
    and pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
      'run_id', run1, 'results', jsonb_build_array(jsonb_build_object('path', meal_ref2, 'outcome', 'DELETED'))))) ~ 'NOT_CLAIMED');

  -- Cambio de referencia entre la reclamación y la confirmación: la atleta adjunta meal_ref2 al registro de hoy en lugar de
  -- meal_new; la confirmación archiva meal_ref2 y el registro conserva la referencia nueva.
  perform set_config('genesis.discipline_writer', 'f3', true);
  update public.daily_logs set habits_data = jsonb_set(habits_data, '{meals,1,photo_path}', to_jsonb(meal_ref2))
  where user_id = a1u and log_date = today;
  perform set_config('genesis.discipline_writer', '', true);
  delete from storage.objects where bucket_id = 'athlete_evidence' and name = meal_ref2;
  out := pg_temp.f0_as_service(format('select public.genesis_meal_evidence_purge(''CONFIRM'', %L)::text', jsonb_build_object(
    'run_id', run2, 'results', jsonb_build_array(jsonb_build_object('path', meal_ref2, 'outcome', 'DELETED')))));
  perform pg_temp.f0_record('E.26', 'Cambio de referencia concurrente: se archiva la foto reclamada y la referencia nueva del registro se conserva',
    out ~ 'ARCHIVED' and (select habits_data #>> '{meals,1,photo_path}' from public.daily_logs where user_id = a1u and log_date = today) = meal_ref2,
    left(out, 300));

  -- ---------------------------------------------------------------------------------------------- después del archivo
  j := substr(pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_status(%L::uuid, %L::text[])::text', a1,
    array[meal_old, meal_reviewed, meal_failed, meal_new])), 4)::jsonb;
  perform pg_temp.f0_record('E.27', 'Estados archivados distinguen «revisada y archivada» de «vencida y archivada»; la activa sigue activa',
    j #>> array[meal_old, 'state'] = 'ARCHIVED_EXPIRED' and j #>> array[meal_reviewed, 'state'] = 'ARCHIVED_REVIEWED'
    and j #>> array[meal_failed, 'state'] = 'ARCHIVED_EXPIRED' and j #>> array[meal_new, 'state'] = 'ACTIVE'
    and j #>> array[meal_old, 'archivedAt'] is not null and j #>> array[meal_old, 'reviewedAt'] is null, left(j::text, 400));
  out := pg_temp.f0_as(ce, format('select public.genesis_meal_evidence_review(%L::uuid, %L, null)::text', a1, meal_old));
  perform pg_temp.f0_record('E.28', 'El vencimiento por tiempo no acredita revisión: revisar después del archivo no la convierte en revisada',
    out like 'OK:%' and substr(out, 4)::jsonb ->> 'state' = 'ARCHIVED_EXPIRED' and not (substr(out, 4)::jsonb ->> 'changed')::boolean
    and (select reviewed_at is null and archive_reason = 'EXPIRED' from private.meal_evidence_lifecycle where object_path = meal_old), left(out, 300));
  perform pg_temp.f0_record('E.29', 'El objeto de la cuenta real (no sintética) y los de alta y progreso siguen en Storage',
    (select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name in (meal_real, onboarding_old, progress_old, protected_meal,
      ambiguous_nested, ambiguous_prefix)) = 6);
  perform pg_temp.f0_record('E.30', 'Registro intacto salvo el cambio propio de E.26: estado declarado, versión, notas y rutas sin tocar por la purga',
    (select habits_data #>> '{meals,0,status}' = 'NO_REALIZADO' and habits_data #>> '{meals,0,photo_path}' = meal_old
       and habits_data #>> '{meals,0,note}' = 'Nota privada' and habits_data #>> '{meals,1,status}' = 'REALIZADO'
     from public.daily_logs where user_id = a1u and log_date = today - 3)
    and (select habits_data #>> '{meals,0,status}' = 'PARCIAL' from public.daily_logs where user_id = a1u and log_date = today));
  select md5(d.habits_data::text) into log_hash_after from public.daily_logs d where d.user_id = a1u and d.log_date = today - 3;
  perform pg_temp.f0_record('E.31', 'La purga no escribe en daily_logs: el registro con las dos fotos archivadas es byte a byte el mismo',
    log_hash_after = log_hash_before, coalesce(log_hash_before, 'null') || ' / ' || coalesce(log_hash_after, 'null'));
  perform pg_temp.f0_record('E.32', 'Auditoría: cada ejecución deja modo, política, lote y contadores; la simulación no reclama',
    (select count(*) from private.meal_evidence_purge_runs where policy_version = 'f6-docker-72h-24h' and mode = 'EXECUTE_SYNTHETIC') >= 4
    and not exists (select 1 from private.meal_evidence_purge_runs where mode = 'DRY_RUN' and claimed > 0));
  perform pg_temp.f0_record('E.33', 'La política de borrado propio de F3 (< 24 h, sin referencias) sigue instalada e intacta',
    (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'storage_athlete_evidence_delete_unreferenced_meal') = 1
    and to_regprocedure('private.genesis_discipline_can_delete_meal_object(text,text,timestamptz)') is not null);
end
$f6_evidence$;

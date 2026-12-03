-- GENESIS OS — REVERSIÓN de 20261201222303_genesis_f1_goal_contract.sql
-- Devuelve private.validate_athlete_domain_authority() y public.genesis_goal_change(...) exactamente a su texto previo
-- (salvo retornos de carro) y retira los dos auxiliares del contrato. Sin cambios de datos: los objetivos ya guardados con
-- código (MAINTENANCE, MUSCLE_GAIN, RECOMPOSITION, FAT_LOSS) se CONSERVAN. Tras revertir, el validador anterior solo revisa
-- el objetivo cuando cambia, así que esas filas siguen siendo válidas; pero la interfaz de F1 ya no podría guardar códigos
-- nuevos. Por eso, antes de esta reversión hay que retirar la interfaz de F1 (o preferir un parche hacia delante).
-- Si F0 o la corrección de fotos también se revierten, esta va primero (orden inverso al de aplicación).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $revert$
declare
  validator constant regprocedure := 'private.validate_athlete_domain_authority()'::regprocedure;
  goal_change constant regprocedure := 'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)'::regprocedure;
  source text;
  -- Orden: la segunda sustitución contiene a la primera como subcadena; se revierte antes la más larga.
  patched text[] := array[
    '         and not private.genesis_goal_accepted(new.goal) then',
    '       and not private.genesis_goal_accepted(new.goal) then',
    '       or not private.genesis_goal_accepted(new.goal) then'
  ];
  original text[] := array[
    E'         and new.goal not in (\n           ''Pérdida de Grasa'',\n           ''Ganancia Muscular'',\n           ''Recomposición''\n         ) then',
    E'       and new.goal not in (\n         ''Pérdida de Grasa'',\n         ''Ganancia Muscular'',\n         ''Recomposición''\n       ) then',
    E'       or new.goal not in (\n         ''Pérdida de Grasa'',\n         ''Ganancia Muscular'',\n         ''Recomposición''\n       ) then'
  ];
  goal_change_patched constant text := E'   if not private.genesis_goal_accepted(p_answers->>''goal'')\n     or p_answers->>''goal''=r.before_profile->>''goal''\n     or private.genesis_goal_code(p_answers->>''goal'')=private.genesis_goal_code(r.before_profile->>''goal'')\n';
  goal_change_original constant text := E'   if coalesce(p_answers->>''goal'','''') not in(''Pérdida de Grasa'',''Ganancia Muscular'',''Recomposición'')\n     or p_answers->>''goal''=r.before_profile->>''goal''\n';
  i integer;
begin
  if to_regprocedure('private.genesis_goal_accepted(text)') is null or to_regprocedure('private.genesis_goal_code(text)') is null then
    raise exception 'REVERT_F1_GOALS_NOT_APPLIED';
  end if;

  select replace(pg_catalog.pg_get_functiondef(validator), E'\r', '') into source;
  for i in 1 .. 3 loop
    if (length(source) - length(replace(source, patched[i], ''))) / length(patched[i]) <> 1 then
      raise exception 'REVERT_F1_GOALS_VALIDATOR_ANCHOR_NOT_FOUND %', i;
    end if;
    source := replace(source, patched[i], original[i]);
  end loop;
  if position('private.genesis_goal_accepted' in source) > 0 or position('private.genesis_goal_code' in source) > 0 then
    raise exception 'REVERT_F1_GOALS_VALIDATOR_NOT_RESTORED';
  end if;
  execute source;

  select replace(pg_catalog.pg_get_functiondef(goal_change), E'\r', '') into source;
  if (length(source) - length(replace(source, goal_change_patched, ''))) / length(goal_change_patched) <> 1 then
    raise exception 'REVERT_F1_GOALS_GOAL_CHANGE_ANCHOR_NOT_FOUND';
  end if;
  source := replace(source, goal_change_patched, goal_change_original);
  if position('private.genesis_goal_accepted' in source) > 0 or position('private.genesis_goal_code' in source) > 0 then
    raise exception 'REVERT_F1_GOALS_GOAL_CHANGE_NOT_RESTORED';
  end if;
  execute source;

  drop function private.genesis_goal_accepted(text);
  drop function private.genesis_goal_code(text);
end
$revert$;

commit;

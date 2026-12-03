-- GENESIS OS — F1 (lote de actualización, dic 2026) · Contrato de objetivos: cuatro códigos estables.
--
-- Qué cambia (solo funciones; ninguna fila):
--   1. private.genesis_goal_accepted(text) y private.genesis_goal_code(text): una sola definición del contrato en servidor.
--      Códigos aceptados: MAINTENANCE, MUSCLE_GAIN, RECOMPOSITION, FAT_LOSS. Se siguen aceptando los tres textos heredados
--      ('Pérdida de Grasa', 'Ganancia Muscular', 'Recomposición') para que la interfaz anterior siga funcionando.
--      genesis_goal_code devuelve el código solo cuando la correspondencia es inequívoca ('Recomposición' → NULL: ambiguo).
--   2. private.validate_athlete_domain_authority(): sus tres listas de objetivos pasan a usar genesis_goal_accepted.
--   3. public.genesis_goal_change(...): SUBMIT acepta los códigos y rechaza proponer el mismo objetivo con otro nombre
--      (p. ej. 'Pérdida de Grasa' → FAT_LOSS). Un heredado ambiguo puede aclararse con cualquiera de los cuatro.
--
-- Qué NO cambia: ningún objetivo guardado se convierte (los heredados se conservan tal cual), ni planes, programas, encuestas,
-- reevaluaciones, fotos, permisos ni F0 / fotos opcionales. Parches en sitio con anclas exactas (mismo procedimiento que
-- 20261130170000): si un ancla no aparece exactamente una vez, la migración se detiene sin aplicar nada.
-- Tablas afectadas: ninguna (solo definiciones de funciones).
-- Reversión: supabase/rollbacks/20261201222303_genesis_f1_goal_contract.revert.sql

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $preflight$
begin
  if to_regprocedure('private.validate_athlete_domain_authority()') is null
     or to_regprocedure('public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)') is null then
    raise exception 'GENESIS_F1_GOALS_BASELINE_MISSING';
  end if;
  -- Regresión acumulada: F0 (topes por plan) y la corrección de fotos opcionales deben estar presentes.
  if to_regprocedure('public.genesis_coach_athlete_capacity()') is null
     or to_regprocedure('public.genesis_discipline_snapshot(uuid)') is null then
    raise exception 'GENESIS_F1_REQUIRES_F0';
  end if;
  if position('THREE_PHOTOS_REQUIRED' in pg_catalog.pg_get_functiondef(
       'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure)) > 0 then
    raise exception 'GENESIS_F1_REQUIRES_OPTIONAL_PHOTOS';
  end if;
  if to_regprocedure('private.genesis_goal_accepted(text)') is not null
     or to_regprocedure('private.genesis_goal_code(text)') is not null then
    raise exception 'GENESIS_F1_GOALS_ALREADY_APPLIED';
  end if;
end
$preflight$;

create function private.genesis_goal_accepted(p_goal text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_goal in (
    'MAINTENANCE', 'MUSCLE_GAIN', 'RECOMPOSITION', 'FAT_LOSS',
    'Pérdida de Grasa', 'Ganancia Muscular', 'Recomposición'
  ), false)
$$;

create function private.genesis_goal_code(p_goal text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_goal
    when 'MAINTENANCE' then 'MAINTENANCE'
    when 'MUSCLE_GAIN' then 'MUSCLE_GAIN'
    when 'RECOMPOSITION' then 'RECOMPOSITION'
    when 'FAT_LOSS' then 'FAT_LOSS'
    when 'Pérdida de Grasa' then 'FAT_LOSS'
    when 'Ganancia Muscular' then 'MUSCLE_GAIN'
    else null
  end
$$;

comment on function private.genesis_goal_accepted(text) is
  'F1: objetivos aceptados en escritura. Cuatro códigos estables y tres textos heredados (compatibilidad).';
comment on function private.genesis_goal_code(text) is
  'F1: código canónico de un objetivo guardado; NULL si falta, es desconocido o es el heredado ambiguo «Recomposición».';

revoke all on function private.genesis_goal_accepted(text) from public, anon, authenticated, service_role;
revoke all on function private.genesis_goal_code(text) from public, anon, authenticated, service_role;

do $patch_validator$
declare
  fn constant regprocedure := 'private.validate_athlete_domain_authority()'::regprocedure;
  source text;
  anchors text[] := array[
    -- INSERT: valor aportado
    E'       and new.goal not in (\n         ''Pérdida de Grasa'',\n         ''Ganancia Muscular'',\n         ''Recomposición''\n       ) then',
    -- UPDATE: campo modificado
    E'         and new.goal not in (\n           ''Pérdida de Grasa'',\n           ''Ganancia Muscular'',\n           ''Recomposición''\n         ) then',
    -- Perfil completo al entrar en onboarding
    E'       or new.goal not in (\n         ''Pérdida de Grasa'',\n         ''Ganancia Muscular'',\n         ''Recomposición''\n       ) then'
  ];
  replacements text[] := array[
    '       and not private.genesis_goal_accepted(new.goal) then',
    '         and not private.genesis_goal_accepted(new.goal) then',
    '       or not private.genesis_goal_accepted(new.goal) then'
  ];
  i integer;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  for i in 1 .. 3 loop
    if (length(source) - length(replace(source, anchors[i], ''))) / length(anchors[i]) <> 1 then
      raise exception 'GENESIS_F1_GOALS_VALIDATOR_ANCHOR_NOT_FOUND %', i;
    end if;
    source := replace(source, anchors[i], replacements[i]);
  end loop;
  if position('Ganancia Muscular' in source) > 0 then
    raise exception 'GENESIS_F1_GOALS_VALIDATOR_NOT_PATCHED';
  end if;
  execute source;
end
$patch_validator$;

do $patch_goal_change$
declare
  fn constant regprocedure := 'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)'::regprocedure;
  source text;
  anchor constant text := E'   if coalesce(p_answers->>''goal'','''') not in(''Pérdida de Grasa'',''Ganancia Muscular'',''Recomposición'')\n     or p_answers->>''goal''=r.before_profile->>''goal''\n';
  replacement constant text := E'   if not private.genesis_goal_accepted(p_answers->>''goal'')\n     or p_answers->>''goal''=r.before_profile->>''goal''\n     or private.genesis_goal_code(p_answers->>''goal'')=private.genesis_goal_code(r.before_profile->>''goal'')\n';
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;
  if (length(source) - length(replace(source, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'GENESIS_F1_GOALS_GOAL_CHANGE_ANCHOR_NOT_FOUND';
  end if;
  source := replace(source, anchor, replacement);
  execute source;
end
$patch_goal_change$;

do $assert$
declare
  validator text := pg_catalog.pg_get_functiondef('private.validate_athlete_domain_authority()'::regprocedure);
  goal_change text := pg_catalog.pg_get_functiondef('public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)'::regprocedure);
begin
  if position('Ganancia Muscular' in validator) > 0
     or (length(validator) - length(replace(validator, 'not private.genesis_goal_accepted(new.goal)', ''))) / length('not private.genesis_goal_accepted(new.goal)') <> 3
     or position('Ganancia Muscular' in goal_change) > 0
     or position('private.genesis_goal_accepted(p_answers->>''goal'')' in goal_change) = 0
     or position('private.genesis_goal_code(r.before_profile->>''goal'')' in goal_change) = 0 then
    raise exception 'GENESIS_F1_GOALS_ASSERTION_FAILED: definitions';
  end if;
  if not private.genesis_goal_accepted('MAINTENANCE') or not private.genesis_goal_accepted('FAT_LOSS')
     or not private.genesis_goal_accepted('Pérdida de Grasa') or not private.genesis_goal_accepted('Recomposición')
     or private.genesis_goal_accepted('fat_loss') or private.genesis_goal_accepted('') or private.genesis_goal_accepted(null)
     or private.genesis_goal_code('Ganancia Muscular') is distinct from 'MUSCLE_GAIN'
     or private.genesis_goal_code('Recomposición') is not null
     or private.genesis_goal_code('RECOMPOSITION') is distinct from 'RECOMPOSITION' then
    raise exception 'GENESIS_F1_GOALS_ASSERTION_FAILED: contract';
  end if;
  if has_function_privilege('authenticated', 'private.genesis_goal_accepted(text)', 'execute')
     or has_function_privilege('anon', 'private.genesis_goal_code(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.genesis_goal_change(uuid,text,uuid,integer,jsonb,text)', 'execute') then
    raise exception 'GENESIS_F1_GOALS_ASSERTION_FAILED: privileges';
  end if;
end
$assert$;

commit;

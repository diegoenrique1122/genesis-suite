-- GENESIS OS — REVERSIÓN de 20261130170000_genesis_onboarding_optional_photos_restore.sql
-- Devuelve public.complete_athlete_onboarding exactamente al estado previo a la corrección (vuelve a exigir 3 fotos y
-- restituye el texto anterior del aviso). Sin cambios de datos. Solo tiene sentido si la corrección causara un problema.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $revert$
declare
  fn constant regprocedure := 'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure;
  source text;
  previous text;
  view_name text;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;

  previous := source;
  source := replace(source, '  -- Initial photos are optional. Every supplied view still requires ownership and a real private object.',
    E'  if v_front_path is null\n     or v_side_path is null\n     or v_back_path is null then\n    raise exception ''THREE_PHOTOS_REQUIRED'';\n  end if;');
  if source = previous then raise exception 'REVERT_OPTIONAL_PHOTOS_COMMENT_NOT_FOUND'; end if;

  foreach view_name in array array['front', 'side', 'back'] loop
    previous := source;
    source := replace(source,
      E'  if v_' || view_name || E'_path is not null and private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path',
      E'  if private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path');
    if source = previous then raise exception 'REVERT_OPTIONAL_PHOTOS_OWNERSHIP_NOT_FOUND: %', view_name; end if;
  end loop;

  previous := source;
  source := replace(source, 'if v_evidence_object_count <> pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path) then',
    'if v_evidence_object_count <> 3 then');
  if source = previous then raise exception 'REVERT_OPTIONAL_PHOTOS_STORAGE_NOT_FOUND'; end if;

  previous := source;
  source := replace(source,
    ''' completó su alta. Fotos iniciales registradas: '' || pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path)::text || ''/3. Continúa el seguimiento con medidas y registros.''',
    ''' ha completado su biometrÃ­a, firmado el contrato y subido sus fotos.''');
  if source = previous then raise exception 'REVERT_OPTIONAL_PHOTOS_NOTIFICATION_NOT_FOUND'; end if;

  source := replace(source, '''¡Nuevo Atleta en Sala de Espera!''', '''Â¡Nuevo Atleta en Sala de Espera!''');

  execute source;
end
$revert$;

commit;

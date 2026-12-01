-- GENESIS OS — Corrección del alta: fotos iniciales opcionales (regresión) y texto del aviso al coach.
--
-- Bloqueo del piloto: 20261130120000_genesis_athlete_nominal_invitation.sql (en el proyecto de revisión: 20261129025057)
-- redefinió public.complete_athlete_onboarding partiendo de la versión ANTERIOR a 20261128043801_optional_onboarding_photos.sql.
-- Efecto: el servidor vuelve a exigir las 3 fotos (THREE_PHOTOS_REQUIRED) aunque la interfaz las presenta como opcionales,
-- y el título del aviso al coach quedó mal codificado («Â¡Nuevo Atleta…»). Un atleta que omite las fotos no puede darse de alta.
--
-- Corrección: parche en sitio con las mismas anclas comprobadas de optional_onboarding_photos. Conserva firma, permisos,
-- comentario, invitación nominal, bloqueo de fila, activación única, comprobación privada de cada foto aportada y, si estuviera
-- aplicada, la regla de venta de F0. Sin cambios de datos. Si la función ya está corregida, no hace nada.
-- Reversión: supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql

begin;

set local lock_timeout = '5s';
set local statement_timeout = '45s';

do $migration$
declare
  fn constant regprocedure := 'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure;
  source text;
  previous text;
  view_name text;
begin
  select replace(pg_catalog.pg_get_functiondef(fn), E'\r', '') into source;

  if position('THREE_PHOTOS_REQUIRED' in source) = 0 and source !~ '[ÂÃ]' then
    raise notice 'GENESIS_OPTIONAL_PHOTOS_ALREADY_RESTORED';
    return;
  end if;

  if position('THREE_PHOTOS_REQUIRED' in source) > 0 then
    previous := source;
    source := replace(source, E'  if v_front_path is null\n     or v_side_path is null\n     or v_back_path is null then\n    raise exception ''THREE_PHOTOS_REQUIRED'';\n  end if;',
      '  -- Initial photos are optional. Every supplied view still requires ownership and a real private object.');
    if source = previous then raise exception 'OPTIONAL_PHOTOS_REQUIRED_GUARD_NOT_FOUND'; end if;

    foreach view_name in array array['front', 'side', 'back'] loop
      previous := source;
      source := replace(source,
        E'  if private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path',
        E'  if v_' || view_name || E'_path is not null and private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path');
      if source = previous then raise exception 'OPTIONAL_PHOTOS_OWNERSHIP_GUARD_NOT_FOUND: %', view_name; end if;
    end loop;

    previous := source;
    source := replace(source, 'if v_evidence_object_count <> 3 then',
      'if v_evidence_object_count <> pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path) then');
    if source = previous then raise exception 'OPTIONAL_PHOTOS_STORAGE_GUARD_NOT_FOUND'; end if;

    -- El aviso deja de afirmar que subió fotos: informa cuántas aportó (0 a 3).
    source := regexp_replace(source, ''' ha completado su [^'']*subido sus fotos\.''',
      ''' completó su alta. Fotos iniciales registradas: '' || pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path)::text || ''/3. Continúa el seguimiento con medidas y registros.''');
    if source like '%subido sus fotos%' then raise exception 'OPTIONAL_PHOTOS_NOTIFICATION_NOT_UPDATED'; end if;
  end if;

  source := replace(source, 'Â¡Nuevo Atleta', '¡Nuevo Atleta');
  if source ~ '[ÂÃ]' then raise exception 'ONBOARDING_TEXT_ENCODING_NOT_FIXED'; end if;

  execute source;
end
$migration$;

do $assert$
declare
  def text := pg_catalog.pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure);
begin
  if position('THREE_PHOTOS_REQUIRED' in def) > 0
     or position('num_nonnulls(v_front_path, v_side_path, v_back_path)' in def) = 0
     or position('INVALID_OR_UNAUTHORIZED_INVITE_CODE' in def) = 0
     or position('coach_athlete_invitations' in def) = 0
     or def ~ '[ÂÃ]' then
    raise exception 'GENESIS_OPTIONAL_PHOTOS_RESTORE_ASSERTION_FAILED';
  end if;
end
$assert$;

commit;

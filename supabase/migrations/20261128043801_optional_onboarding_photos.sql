begin;
-- Update the existing function in place: preserve invitation logic, signatures,
-- grants, row lock, one-time activation and private evidence checks.
do $migration$
declare
 source text;
 previous text;
 view_name text;
begin
 select replace(pg_get_functiondef('public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure), E'\r\n', E'\n') into source;
 previous := source;
 source := replace(source, E'  if v_front_path is null\n     or v_side_path is null\n     or v_back_path is null then\n    raise exception ''THREE_PHOTOS_REQUIRED'';\n  end if;',
  '  -- Initial photos are optional. Every supplied view still requires ownership and a real private object.');
 if source = previous then raise exception 'OPTIONAL_PHOTOS_REQUIRED_GUARD_NOT_FOUND'; end if;
 foreach view_name in array array['front','side','back'] loop
  previous := source;
  source := replace(source,
   E'  if private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path',
   E'  if v_' || view_name || E'_path is not null and private.athlete_id_from_evidence_object_name(\n       v_' || view_name || '_path');
  if source = previous then raise exception 'OPTIONAL_PHOTOS_OWNERSHIP_GUARD_NOT_FOUND: %', view_name; end if;
 end loop;
 previous := source;
 source := replace(source,'if v_evidence_object_count <> 3 then',
  'if v_evidence_object_count <> pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path) then');
 if source = previous then raise exception 'OPTIONAL_PHOTOS_STORAGE_GUARD_NOT_FOUND'; end if;
 -- Keep the baseline weight row even without photos; never fabricate paths.
 source := regexp_replace(source, ''' ha completado su [^'']*subido sus fotos\.''',
  ''' completó su alta. Fotos iniciales registradas: '' || pg_catalog.num_nonnulls(v_front_path, v_side_path, v_back_path)::text || ''/3. Continúa el seguimiento con medidas y registros.''');
 if source like '%subido sus fotos%' then raise exception 'OPTIONAL_PHOTOS_NOTIFICATION_NOT_UPDATED'; end if;
 execute source;
end;
$migration$;
commit;

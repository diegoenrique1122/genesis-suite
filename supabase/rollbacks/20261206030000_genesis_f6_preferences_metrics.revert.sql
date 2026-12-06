-- GENESIS OS — Reversión de F6.3 (20261206030000_genesis_f6_preferences_metrics). Primera del lote en orden inverso
-- (después, F6.2 y F6.1).
-- Reinstala el texto EXACTO de F0 de private.genesis_guard_coach_white_label() (md5 sin CR 49a3117e909662bdcf0b921cabeb0155;
-- instagram_handle vuelve a quedar sin proteger en el servidor). Elimina las RPC de preferencias y métricas y el disparador de
-- huellas en private.nutrition_proposals.
-- Tablas que toca: private.email_preferences, private.email_preference_events, private.pilot_metric_events y
-- private.pilot_nutrition_baselines (sin filas: se eliminan; con filas: se archivan como private.f6_archive_*; reaplicar F6.3
-- las recupera). No cambia propuestas, versiones, decisiones ni perfiles.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_pilot_metrics(date,date)') is null or to_regclass('private.email_preferences') is null then
    raise exception 'GENESIS_F6_PREFERENCES_NOT_APPLIED';
  end if;
end
$preflight$;

drop trigger trg_f6_pilot_nutrition_baseline on private.nutrition_proposals;
drop function private.genesis_pilot_capture_nutrition_baseline();
drop function public.genesis_pilot_metrics(date, date);
drop function public.genesis_pilot_metric(text, integer, text, integer);
drop function public.genesis_email_preferences(text, jsonb);

CREATE OR REPLACE FUNCTION private.genesis_guard_coach_white_label()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if private.is_super_admin() then
    return new;
  end if;

  if new.b2b_plan = 'ELITE' then
    return new;
  end if;

  if new.theme_id is distinct from old.theme_id
     or new.theme_color is distinct from old.theme_color
     or new.bg_color is distinct from old.bg_color
     or new.theme_config is distinct from old.theme_config
     or new.brand_color is distinct from old.brand_color
     or new.brand_logo_url is distinct from old.brand_logo_url
     or new.logo_url is distinct from old.logo_url
     or new.watermark_text is distinct from old.watermark_text
     or new.watermark_pattern is distinct from old.watermark_pattern
     or new.watermark_opacity is distinct from old.watermark_opacity
     or new.watermark_intensity is distinct from old.watermark_intensity
     or new.watermark_size is distinct from old.watermark_size
  then
    raise exception 'GENESIS_WHITE_LABEL_ELITE_REQUIRED' using errcode = '42501';
  end if;

  return new;
end;
$function$;

do $archive$
declare
  t text;
  v_rows boolean := false;
begin
  foreach t in array array['email_preferences', 'email_preference_events', 'pilot_metric_events', 'pilot_nutrition_baselines'] loop
    execute format('select exists (select 1 from private.%I)', t) into v_rows;
    if v_rows then
      execute format('alter table private.%I rename to %I', t, 'f6_archive_' || t);
    else
      execute format('drop table private.%I', t);
    end if;
  end loop;
end
$archive$;

do $assert$
begin
  if md5(replace(pg_catalog.pg_get_functiondef('private.genesis_guard_coach_white_label()'::regprocedure), chr(13), ''))
       <> '49a3117e909662bdcf0b921cabeb0155'
     or to_regprocedure('public.genesis_pilot_metrics(date,date)') is not null
     or to_regclass('private.email_preferences') is not null then
    raise exception 'GENESIS_F6_PREFERENCES_REVERT_ASSERT';
  end if;
end
$assert$;

commit;

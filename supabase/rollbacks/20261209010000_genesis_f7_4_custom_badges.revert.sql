-- GENESIS OS — Reversión de F7.4 (20261209010000_genesis_f7_4_custom_badges).
-- Retira la RPC public.genesis_coach_badges, sus auxiliares privadas y el disparador de inmutabilidad.
-- Tablas que toca: private.coach_badge_templates y private.coach_badge_awards.
--   · Sin filas en ninguna: se eliminan (huella EXACTA de la base).
--   · Con filas en alguna: NO se borra ningún logro ni plantilla. Las dos se archivan juntas, sin permisos para clientes, como
--     private.f74_archive_coach_badge_templates y private.f74_archive_coach_badge_awards (mismas filas, índices y restricciones).
--     Reaplicar la migración las recupera tal cual. Mientras estén archivadas nadie las lee: la interfaz sin RPC muestra su error.
-- No cambia badges_dictionary, athlete_earned_badges (Fénix), perfiles, programas ni ninguna otra fila.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_coach_badges(text,jsonb)') is null or to_regclass('private.coach_badge_awards') is null then
    raise exception 'GENESIS_F74_NOT_APPLIED';
  end if;
  if to_regclass('private.f74_archive_coach_badge_templates') is not null or to_regclass('private.f74_archive_coach_badge_awards') is not null then
    raise exception 'GENESIS_F74_ARCHIVE_EXISTS';
  end if;
end
$preflight$;

drop function public.genesis_coach_badges(text, jsonb);
drop function private.genesis_cb_athlete_award_json(private.coach_badge_awards, uuid);
drop function private.genesis_cb_coach_award_json(private.coach_badge_awards, text);
drop function private.genesis_cb_template_json(private.coach_badge_templates, bigint);
drop function private.genesis_cb_ineligible_reason(uuid, uuid);
drop function private.genesis_cb_instagram(text);
drop function private.genesis_cb_choice(jsonb, text, text);
drop function private.genesis_cb_int(jsonb, text, integer, integer, integer);
drop function private.genesis_cb_uuid(jsonb, text, boolean);
drop function private.genesis_cb_text(jsonb, text, integer, integer, boolean);
drop function private.genesis_cb_params();
drop trigger trg_genesis_cb_guard_award on private.coach_badge_awards;
drop function private.genesis_cb_guard_award();

do $archive$
begin
  if exists (select 1 from private.coach_badge_templates) or exists (select 1 from private.coach_badge_awards) then
    alter table private.coach_badge_awards rename to f74_archive_coach_badge_awards;
    alter table private.coach_badge_templates rename to f74_archive_coach_badge_templates;
    comment on table private.f74_archive_coach_badge_templates is
      'F7.4 revertida con datos: archivo privado de plantillas. Reaplicar 20261209010000 lo recupera. No borrar sin decisión expresa.';
    comment on table private.f74_archive_coach_badge_awards is
      'F7.4 revertida con datos: archivo privado de entregas (logros de atletas). Reaplicar 20261209010000 lo recupera. No borrar sin decisión expresa.';
  else
    drop table private.coach_badge_awards;
    drop table private.coach_badge_templates;
  end if;
end
$archive$;

do $assert$
begin
  if to_regprocedure('public.genesis_coach_badges(text,jsonb)') is not null
     or to_regclass('private.coach_badge_templates') is not null
     or to_regclass('private.coach_badge_awards') is not null
     or exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'private' and p.proname like 'genesis\_cb\_%')
     or ((to_regclass('private.f74_archive_coach_badge_templates') is null) <> (to_regclass('private.f74_archive_coach_badge_awards') is null))
     or (to_regclass('private.f74_archive_coach_badge_awards') is not null
         and (has_table_privilege('authenticated', 'private.f74_archive_coach_badge_awards', 'SELECT')
              or has_table_privilege('anon', 'private.f74_archive_coach_badge_awards', 'SELECT'))) then
    raise exception 'GENESIS_F74_REVERT_ASSERT';
  end if;
end
$assert$;

commit;

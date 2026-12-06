-- GENESIS OS — Reversión de F6.1 (20261206010000_genesis_f6_meal_evidence_lifecycle).
-- Antes de ejecutarla: desplegar la función Edge genesis-meal-evidence-retention desactivada o retirarla (sin cron no hay
-- trabajo programado que parar). Después de esta reversión la función responde con error y no puede borrar nada.
--
-- Tablas que toca: private.meal_evidence_policy, private.meal_evidence_lifecycle y private.meal_evidence_purge_runs.
--   · Sin filas de ciclo de vida ni de ejecuciones: se eliminan las tres (catálogo idéntico al anterior a F6.1).
--   · Con filas: se conservan como private.f6_archive_* (archivo protegido; reaplicar F6.1 las recupera).
-- Elimina las funciones nuevas. No toca storage.objects, registros, eventos ni instantáneas, ni la política de F3.
-- Una foto ya borrada NO vuelve con esta reversión: solo se recupera desde un respaldo verificado que incluya el binario.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
  if to_regprocedure('public.genesis_meal_evidence_purge(text,jsonb)') is null
     or to_regclass('private.meal_evidence_lifecycle') is null then
    raise exception 'GENESIS_F6_EVIDENCE_NOT_APPLIED';
  end if;
  if to_regprocedure('public.genesis_womens_performance_route(text)') is not null then
    raise exception 'GENESIS_F6_EVIDENCE_REVERT_ORDER (revertir antes F6.2)';
  end if;
end
$preflight$;

drop function public.genesis_meal_evidence_purge(text, jsonb);
drop function public.genesis_meal_evidence_review(uuid, text, uuid);
drop function public.genesis_meal_evidence_status(uuid, text[]);
drop function private.genesis_meal_evidence_due(timestamptz, timestamptz);
drop function private.genesis_meal_evidence_reader(uuid);
drop function private.genesis_meal_evidence_path_ok(text);

do $archive$
begin
  if exists (select 1 from private.meal_evidence_lifecycle) or exists (select 1 from private.meal_evidence_purge_runs) then
    update private.meal_evidence_policy set execute_enabled = false;
    alter table private.meal_evidence_policy rename to f6_archive_meal_evidence_policy;
    alter table private.meal_evidence_lifecycle rename to f6_archive_meal_evidence_lifecycle;
    alter table private.meal_evidence_purge_runs rename to f6_archive_meal_evidence_purge_runs;
  else
    drop table private.meal_evidence_lifecycle;
    drop table private.meal_evidence_purge_runs;
    drop table private.meal_evidence_policy;
  end if;
end
$archive$;

do $assert$
begin
  if to_regprocedure('public.genesis_meal_evidence_purge(text,jsonb)') is not null
     or to_regclass('private.meal_evidence_lifecycle') is not null then
    raise exception 'GENESIS_F6_EVIDENCE_REVERT_ASSERT';
  end if;
  if (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'storage_athlete_evidence_delete_unreferenced_meal') <> 1 then
    raise exception 'GENESIS_F6_EVIDENCE_REVERT_F3_POLICY_ASSERT';
  end if;
end
$assert$;

commit;

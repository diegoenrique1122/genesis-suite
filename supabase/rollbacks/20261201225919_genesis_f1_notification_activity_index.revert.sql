-- GENESIS OS — REVERSIÓN de 20261201225919_genesis_f1_notification_activity_index.sql
-- Retira solo el índice de F1, y solo si tiene exactamente la definición instalada (no borra uno ajeno con el mismo nombre).
-- Sin cambios de datos. Independiente del contrato de objetivos: puede revertirse sola. Si se revierten las dos migraciones
-- de F1, esta va primero (orden inverso al de aplicación).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $revert$
declare
  def text := pg_catalog.pg_get_indexdef(to_regclass('public.system_notifications_created_idx'));
begin
  if def is null then
    raise exception 'REVERT_F1_INDEX_NOT_PRESENT';
  end if;
  if def <> 'CREATE INDEX system_notifications_created_idx ON public.system_notifications USING btree (created_at DESC)' then
    raise exception 'REVERT_F1_INDEX_DEFINITION_MISMATCH %', def;
  end if;
  drop index public.system_notifications_created_idx;
end
$revert$;

commit;

-- GENESIS OS — F1 (lote de actualización, dic 2026) · Índice con evidencia: actividad del sistema del Super Admin.
--
-- Consulta (NotificationCenter, showSystemActivity): system_notifications donde recipient_id <> yo, created_at desc, límite 12.
-- Sin un índice que ordene por fecha, recorre y ordena la tabla completa (con la RLS evaluada por fila).
-- Evidencia (Docker genesis-f1, datos sintéticos, RLS real, 7 medidas + 2 de calentamiento, mediana; dos corridas):
--   301 000 avisos: ~5 700 ms → ~1,2 ms (2,1 M → 355 bloques). 31 000 avisos: ~583 ms → ~1,1 ms.
--   Bandeja propia (control): mismo plan y mismos bloques con y sin el índice.
--   Tamaño 2,1 MB a 301 000 filas; escritura +17–36 % por lote de 5 000 inserciones (≈1–2 µs por aviso).
--   Detalle: docs/audits/f1-index-evidence-2026-12-01.json y docs/CLOSING_REPORT_F1.md (sección F).
-- Candidatos descartados con la misma evidencia: chat (channel_type, created_at), par privado del chat y las claves
-- foráneas athlete_programs.created_by y athlete_goal_changes.coach_id (mejora ×1,0–1,2).
--
-- Bloqueo: CREATE INDEX dentro de la transacción (atómico, con lock_timeout). Bloquea inserciones en system_notifications
-- solo mientras se construye: ~80 ms a 301 000 filas en Docker; con los volúmenes actuales, milisegundos. Para tablas muy
-- grandes existe el procedimiento CONCURRENTLY documentado y probado en el informe (fuera de una transacción).
-- Tablas afectadas: public.system_notifications (solo un índice nuevo; ningún dato). Reversión:
-- supabase/rollbacks/20261201225919_genesis_f1_notification_activity_index.revert.sql

begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $preflight$
declare
  existing text;
begin
  if to_regclass('public.system_notifications') is null then
    raise exception 'GENESIS_F1_INDEX_BASELINE_MISSING';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'system_notifications' and column_name = 'created_at') then
    raise exception 'GENESIS_F1_INDEX_COLUMN_MISSING';
  end if;
  -- Un nombre existente no basta (CREATE INDEX IF NOT EXISTS no comprueba la definición): se exige que no exista.
  select pg_catalog.pg_get_indexdef(to_regclass('public.system_notifications_created_idx')) into existing;
  if existing is not null then
    raise exception 'GENESIS_F1_INDEX_ALREADY_PRESENT %', existing;
  end if;
  -- Ningún otro índice equivalente (primera columna created_at) en la tabla.
  if exists (
    select 1 from pg_catalog.pg_index i
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = 'public.system_notifications'::regclass and a.attname = 'created_at'
  ) then
    raise exception 'GENESIS_F1_INDEX_EQUIVALENT_PRESENT';
  end if;
end
$preflight$;

create index system_notifications_created_idx on public.system_notifications (created_at desc);

comment on index public.system_notifications_created_idx is
  'F1: actividad del sistema del Super Admin (orden por fecha con límite). Evidencia en docs/audits/f1-index-evidence-2026-12-01.json';

do $assert$
declare
  def text := pg_catalog.pg_get_indexdef('public.system_notifications_created_idx'::regclass);
begin
  if def is distinct from 'CREATE INDEX system_notifications_created_idx ON public.system_notifications USING btree (created_at DESC)' then
    raise exception 'GENESIS_F1_INDEX_ASSERTION_FAILED: %', def;
  end if;
  if not exists (select 1 from pg_catalog.pg_index where indexrelid = 'public.system_notifications_created_idx'::regclass and indisvalid and indisready) then
    raise exception 'GENESIS_F1_INDEX_ASSERTION_FAILED: not valid';
  end if;
end
$assert$;

commit;

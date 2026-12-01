-- GENESIS F1 · Índice de actividad del sistema (estructura y comportamiento con RLS). Mismo arnés que 10_goal_contract.sql.
-- Comprueba la DEFINICIÓN instalada (no basta con que exista un índice con ese nombre) y que la consulta del Super Admin
-- y la bandeja propia devuelven lo mismo que antes, con la RLS real. No fuerza planes (sin enable_seqscan=off).
do $f1_index$
declare
  admin_uid uuid; coach_uid uuid; ath uuid; ath_uid uuid; out text; n integer;
begin
  perform pg_temp.f0_record('X.1', 'Índice con la definición exacta, válido y listo',
    pg_catalog.pg_get_indexdef(to_regclass('public.system_notifications_created_idx'))
      = 'CREATE INDEX system_notifications_created_idx ON public.system_notifications USING btree (created_at DESC)'
    and exists (select 1 from pg_index where indexrelid = 'public.system_notifications_created_idx'::regclass and indisvalid and indisready));
  select count(*) into n from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where i.indrelid = 'public.system_notifications'::regclass and a.attname = 'created_at';
  perform pg_temp.f0_record('X.2', 'Un solo índice que empieza por created_at (sin duplicados equivalentes)', n = 1, n::text);
  perform pg_temp.f0_record('X.3', 'Los índices previos de la bandeja siguen presentes',
    to_regclass('public.system_notifications_recipient_id_idx') is not null or exists (
      select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where i.indrelid = 'public.system_notifications'::regclass and a.attname = 'recipient_id'));

  admin_uid := pg_temp.f0_super_admin('f1x-admin');
  coach_uid := pg_temp.f0_coach('ELITE', 'f1x-coach');
  ath := pg_temp.f0_athlete(coach_uid, 'ELITE', 'f1x-ath'); ath_uid := pg_temp.f0_athlete_uid(ath);
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type, created_at)
  select 'ATHLETE', ath_uid, 'F1 aviso ' || g, 'F1', 'INFO', now() - (g || ' minutes')::interval from generate_series(1, 40) g;
  insert into public.system_notifications (recipient_role, recipient_id, title, message, type, created_at)
  select 'SUPER_ADMIN', admin_uid, 'F1 propio ' || g, 'F1', 'INFO', now() - (g || ' seconds')::interval from generate_series(1, 5) g;

  out := pg_temp.f0_as(admin_uid, format('select string_agg(title, %L order by created_at desc) from (select title, created_at from public.system_notifications where recipient_id <> %L and title like %L order by created_at desc limit 12) x', ',', admin_uid, 'F1 aviso %'));
  perform pg_temp.f0_record('X.4', 'Actividad del Super Admin: los 12 avisos ajenos más recientes, en orden', out = 'OK:' || (select string_agg('F1 aviso ' || g, ',' order by g) from generate_series(1, 12) g), out);
  out := pg_temp.f0_as(ath_uid, format('select count(*)::text from public.system_notifications where recipient_id <> %L', ath_uid));
  perform pg_temp.f0_record('X.5', 'Un atleta no ve avisos ajenos (la RLS no cambia con el índice)', out = 'OK:0', out);
  out := pg_temp.f0_as(ath_uid, format('select count(*)::text from (select 1 from public.system_notifications where recipient_id = %L order by created_at desc limit 30) x', ath_uid));
  perform pg_temp.f0_record('X.6', 'Bandeja propia del atleta: sus 30 avisos más recientes', out = 'OK:30', out);
end
$f1_index$;

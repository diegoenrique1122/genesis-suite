// F7.5 · Ensayo del reinicio y la recuperación de atletas de prueba en el laboratorio Docker genesis-f7 (nunca revisión ni
// producción), con cuentas sintéticas f0-f75r<corrida>-*@example.test y contraseña aleatoria SOLO en memoria.
//   GENESIS_LAB=genesis-f7 node scripts/lab/f75-reset-rehearsal.mjs
// Recorrido:
//   A. Cuentas por la API de Auth: Super Admin, coach Élite (con códigos), coach Ignición, 4 atletas. Fotos de la semana 0 y una
//      evidencia subidas por el propio atleta. Datos por las RPC reales (f0_as): alta, programa, encuesta y propuesta, plan
//      aprobado, sesión con hechos, Disciplina, Women's, reevaluación, cambio de objetivo, insignia, métrica piloto, push, chat,
//      preferencias, invitación nominal y borrador del alta.
//   B. Herramienta (tools/admin/athlete-reset.mjs): inventario, respaldo verificado, respaldo desfasado (aborta), fallo simulado
//      dentro de la transacción (sin cambios), cuentas protegidas incluidas a mano (el SERVIDOR aborta), interrupción tras confirmar
//      la base y antes de Storage, reanudación con el mismo id (no repite la base), repetición (ALREADY_APPLIED).
//   C. Inicio de sesión con la MISMA contraseña, sesión antigua revocada, perfil pendiente; cuentas protegidas intactas e
//      iniciando sesión; restauración (huella = respaldo); segundo reinicio; nuevo alta por el contrato (código del coach) sin
//      duplicados.
//   D. Limpieza de la corrida y comparación con la instantánea inicial del laboratorio.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { SNAPSHOT_SQL } from '../../tools/release/release-common.mjs';
import { resetSql, scopeFingerprint } from '../../tools/admin/athlete-reset-lib.mjs';

if (process.env.GENESIS_LAB !== 'genesis-f7') throw new Error('usa GENESIS_LAB=genesis-f7');
const lab = await import('./f0-lib.mjs');
const REPO = resolve(import.meta.dirname, '..', '..');
const keys = lab.localKeys();
const FORBIDDEN = ['kfcprkjhlcimdfcxputm', 'tmavvpogmyhecocmhrtz'];
if (FORBIDDEN.some((ref) => keys.apiUrl.includes(ref))) throw new Error('destino prohibido');
const admin = createClient(keys.apiUrl, keys.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const anonClient = () => createClient(keys.apiUrl, keys.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

const run = randomBytes(3).toString('hex');
const tag = `f75r${run}`;
const password = `${randomBytes(18).toString('base64url')}A9!`;
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
const OUT = resolve(process.env.USERPROFILE ?? 'C:/Users/diego', 'genesis-backups', `docker-f75-${stamp}-${run}`);
const EVID = resolve(REPO, '.lab', 'f75', `rehearsal-${run}`);
mkdirSync(OUT, { recursive: true });
mkdirSync(EVID, { recursive: true });
const log = [];
const say = (line) => { console.log(line); log.push(line); };
const results = [];
function check(id, description, ok, detail = '') {
  results.push({ id, description, ok: Boolean(ok), detail: String(detail).slice(0, 300) });
  say(`${ok ? '✓' : '✗'} ${id} ${description}${detail && !ok ? ` · ${String(detail).slice(0, 300)}` : ''}`);
}
const sqlOne = (sql) => {
  const r = lab.psqlLocal(sql, { single: true, tuples: true });
  if (r.status !== 0) throw new Error(`SQL: ${r.stderr.split('\n').filter((l) => /ERROR|DETAIL/.test(l)).join(' ').slice(0, 500)}`);
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? '';
};
const tool = (...args) => {
  const r = spawnSync(process.execPath, [resolve(REPO, 'tools/admin/athlete-reset.mjs'), ...args, '--target', 'docker'], {
    cwd: REPO, encoding: 'utf8', env: { ...process.env, GENESIS_LAB: 'genesis-f7' }, maxBuffer: 64 * 1024 * 1024,
  });
  const text = `${r.stdout}${r.stderr}`.trim();
  for (const line of text.split('\n')) say(`    │ ${line}`);
  return { status: r.status, text };
};
const emailOf = (key) => `f0-${tag}-${key}@example.test`;
// JPEG 1×1 válido (los buckets admiten imágenes; el contenido no importa para el ensayo).
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

const created = [];
const users = {};
let snap0;
let exitCode = 0;
try {
  snap0 = JSON.parse(sqlOne(SNAPSHOT_SQL));
  say(`F7.5 · ensayo de reinicio en Docker genesis-f7 · corrida ${run} · respaldos en ${OUT}`);

  // ------------------------------------------------------------------ A. cuentas y datos
  for (const [key, type] of [['admin', 'COACH'], ['coach', 'COACH'], ['coach2', 'COACH'], ['a1', 'ATHLETE'], ['a2', 'ATHLETE'], ['a3', 'ATHLETE'], ['a4', 'ATHLETE']]) {
    const { data, error } = await admin.auth.admin.createUser({ email: emailOf(key), password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `F75 ${key}` } });
    if (error || !data?.user?.id) throw new Error(`alta ${key}: ${error?.message}`);
    created.push(data.user.id);
    users[key] = { id: data.user.id, email: emailOf(key) };
  }
  const codes = { ign: `IGN-F75${run.toUpperCase()}`, evo: `EVO-F75${run.toUpperCase()}`, pro: `PRO-F75${run.toUpperCase()}`, ign2: `IGN-F75${run.toUpperCase()}B` };
  const ids = JSON.parse(sqlOne(`
update public.users_master set account_status = 'ACTIVE' where id in (${Object.values(users).map((u) => `'${u.id}'`).join(',')});
update public.users_master set role = 'SUPER_ADMIN' where id = '${users.admin.id}';
update public.coaches_profile set b2b_plan = 'ELITE', invite_code_ignicion = '${codes.ign}', invite_code_evolucion = '${codes.evo}', invite_code_elite = '${codes.pro}' where user_id = '${users.coach.id}';
update public.coaches_profile set b2b_plan = 'IGNICION', invite_code_ignicion = '${codes.ign2}' where user_id = '${users.coach2.id}';
select json_object_agg(u.key, ap.id)::text from (values ('a1', '${users.a1.id}'::uuid), ('a2', '${users.a2.id}'::uuid), ('a3', '${users.a3.id}'::uuid), ('a4', '${users.a4.id}'::uuid)) u(key, uid)
join public.athletes_profile ap on ap.user_id = u.uid;`));
  for (const k of ['a1', 'a2', 'a3', 'a4']) users[k].aid = ids[k];

  // Sesión real del atleta a1 (se comprobará que el reinicio la revoca) y fotos subidas por el propio atleta.
  const a1Client = anonClient();
  const s1 = await a1Client.auth.signInWithPassword({ email: users.a1.email, password });
  check('A.01', 'a1 inicia sesión con su contraseña antes del reinicio', !s1.error && s1.data.session, s1.error?.message);
  const oldRefresh = s1.data.session?.refresh_token;
  const paths = {
    front: `${users.a1.aid}/week_0/front/${Date.now()}_${run}.jpg`,
    side: `${users.a1.aid}/week_0/side/${Date.now()}_${run}.jpg`,
    meal: `${users.a1.aid}/daily_meals/${new Date().toISOString().slice(0, 10)}/${Date.now()}_${run}.jpg`,
  };
  for (const [view, path] of Object.entries(paths)) {
    const { error } = await a1Client.storage.from('athlete_evidence').upload(path, JPEG, { contentType: 'image/jpeg', upsert: false });
    check(`A.02.${view}`, `a1 sube su objeto «${view}» a athlete_evidence`, !error, error?.message);
  }

  const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
  const seed = `${harness}
create or replace function pg_temp.f0_user(p_type text, p_tag text) returns uuid language plpgsql as $u$
declare v_id uuid;
begin
  select u.id into strict v_id from auth.users u where u.email = 'f0-' || lower(p_tag) || '@example.test';
  if not exists (select 1 from auth.sessions s where s.user_id = v_id) then
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), v_id, now(), now(), 'aal1');
  end if;
  return v_id;
end $u$;
create function pg_temp.s(p_id text, p_desc text, p_out text) returns text language plpgsql as $s$
begin perform pg_temp.f0_record(p_id, p_desc, p_out like 'OK:%', left(p_out, 240)); return p_out; end $s$;
do $seed$
declare
  co uuid := pg_temp.f0_user('COACH', '${tag}-coach');
  a1u uuid := pg_temp.f0_user('ATHLETE', '${tag}-a1');
  a2u uuid := pg_temp.f0_user('ATHLETE', '${tag}-a2');
  a3u uuid := pg_temp.f0_user('ATHLETE', '${tag}-a3');
  a4u uuid := pg_temp.f0_user('ATHLETE', '${tag}-a4');
  a1 uuid := '${users.a1.aid}'; a2 uuid := '${users.a2.aid}'; a3 uuid := '${users.a3.aid}';
  p1 uuid; p2 uuid; p3 uuid; v uuid; out text; tpl uuid; rev integer;
  answers jsonb := jsonb_build_object('goal', 'Bajar grasa', 'foods', 'pollo, arroz', 'allergies', 'Ninguna', 'avoid', '',
    'schedule', 'Mañanas', 'meals', '3', 'activityLevel', 'MODERATE', 'trainingSessions', '3');
begin
  -- Push primero: las notificaciones posteriores al atleta generan envíos.
  perform pg_temp.s('S.00', 'a1 registra una suscripción push (se conserva)', pg_temp.f0_as(a1u, format(
    'select public.genesis_register_push_subscription(%L, %L, %L, null, %L)::text', 'https://push.example.test/${tag}/' || gen_random_uuid(),
    'BF75' || replace(gen_random_uuid()::text, '-', ''), 'f75' || replace(gen_random_uuid()::text, '-', ''), 'F75')));
  -- Alta por la vía de la Edge Function (genesis-athlete-boundary → genesis_athlete_complete_onboarding como servicio,
  -- con la sesión real del atleta).
  perform pg_temp.s('S.01', 'a1: alta (frontera del atleta) con el código Élite y 2 fotos', pg_temp.f0_as_service(format(
    'select public.genesis_athlete_complete_onboarding(%L::uuid, %L::uuid, %L, %L, 31, 82.5, 181, %L, %L, %L, %L, %L, null, true)::text',
    a1u, pg_temp.f0_session(a1u), '${codes.pro}', 'F75 Atleta Uno', 'Masculino', 'Recomposición', 'Ninguna', '${paths.front}', '${paths.side}')));
  perform pg_temp.s('S.02', 'a2: alta (frontera del atleta) con el código Élite, sin fotos', pg_temp.f0_as_service(format(
    'select public.genesis_athlete_complete_onboarding(%L::uuid, %L::uuid, %L, %L, 28, 61, 165, %L, %L, %L, null, null, null, true)::text',
    a2u, pg_temp.f0_session(a2u), '${codes.pro}', 'F75 Atleta Dos', 'Femenino', 'Recomposición', 'Ninguna')));
  perform pg_temp.s('S.03', 'a3: alta (frontera del atleta) con el código Ignición', pg_temp.f0_as_service(format(
    'select public.genesis_athlete_complete_onboarding(%L::uuid, %L::uuid, %L, %L, 40, 90, 175, %L, %L, %L, null, null, null, true)::text',
    a3u, pg_temp.f0_session(a3u), '${codes.ign}', 'F75 Atleta Tres', 'Masculino', 'Recomposición', 'Rodilla')));
  perform pg_temp.s('S.04', 'coach activa a1 (Élite, BOTH)', pg_temp.f0_as(co, format(
    'select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', a1)));
  perform pg_temp.s('S.05', 'coach activa a2 (Élite, BOTH)', pg_temp.f0_as(co, format(
    'select public.genesis_coach_activate_athlete_program(%L::uuid, ''ELITE'', ''BOTH'', 4, ''WEEK'', null)::text', a2)));
  perform pg_temp.s('S.06', 'coach activa a3 (Ignición, NUTRITION)', pg_temp.f0_as(co, format(
    'select public.genesis_coach_activate_athlete_program(%L::uuid, ''IGNICION'', ''NUTRITION'', 4, ''WEEK'', null)::text', a3)));
  select id into p1 from public.athlete_programs where athlete_id = a1 order by created_at desc limit 1;
  -- Encuesta → propuesta automática (a1 y a3).
  perform pg_temp.f0_as(a1u, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into rev from private.nutrition_survey_requests r where r.athlete_id = a1;
  perform pg_temp.s('S.07', 'a1 responde la encuesta de nutrición (SAVE)', pg_temp.f0_as(a1u, format(
    'select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'SAVE', rev, answers)));
  perform pg_temp.f0_as(a3u, 'select public.genesis_nutrition_survey(null, ''READ'')::text');
  select r.revision into rev from private.nutrition_survey_requests r where r.athlete_id = a3;
  perform pg_temp.s('S.08', 'a3 responde la encuesta de nutrición (SAVE)', pg_temp.f0_as(a3u, format(
    'select public.genesis_nutrition_survey(null, %L, %s, %L::jsonb)::text', 'SAVE', rev, answers)));
  -- Plan aprobado por el coach para a1 (borrador → revisión → aprobado).
  out := pg_temp.s('S.09', 'coach guarda un borrador de plan para a1', pg_temp.f0_as(co, format(
    'select public.genesis_save_nutrition_draft(%L::uuid, null, null, %L::jsonb)->>''version_id''', p1, pg_temp.f0_nutrition_payload('F75 plan'))));
  v := case when out like 'OK:%' then substr(out, 4)::uuid end;
  perform pg_temp.s('S.10', 'coach envía el borrador a revisión', pg_temp.f0_as(co, format('select public.genesis_submit_nutrition_draft(%L::uuid, %L::uuid, 1)::text', p1, v)));
  perform pg_temp.s('S.11', 'coach aprueba la versión', pg_temp.f0_as(co, format('select public.genesis_review_nutrition_version(%L::uuid, %L::uuid, 1, ''APPROVED'', ''F75 revisión'')::text', p1, v)));
  -- Rutina aprobada y sesión registrada por el atleta (hechos y apariciones derivados).
  update public.athletes_profile set training_plan = (select jsonb_agg(jsonb_build_object('day', d, 'title', 'Día ' || d, 'exercises', jsonb_build_array(
      jsonb_build_object('name', 'Press de Banca', 'muscle', 'Pecho', 'catalog_id', 'exercise-press-de-banca', 'equipment', 'BARBELL', 'sets', 3, 'reps', '8-10', 'rir', '2')))
      order by d) from generate_series(1, 4) d), routine_status = 'APPROVED', coach_note = 'F75 nota' where id = a1;
  perform pg_temp.s('S.12', 'a1 registra una sesión de entrenamiento', pg_temp.f0_as(a1u, format(
    'select public.genesis_athlete_complete_training_session(%s, %L, %L::jsonb)::text', 1, 'America/Bogota',
    '{"schema_version": 1, "weight_unit": "KG", "exercises": [{"exercise_index": 0, "sets": [{"set_number": 1, "weight": 60, "reps": 8, "rir": 2}]}]}')));
  perform pg_temp.s('S.13', 'a1 declara el tipo de día en Disciplina', pg_temp.f0_as(a1u, format(
    'select public.genesis_discipline(%L, null, %L::date, %L::jsonb)::text', 'DECLARE_DAY_TYPE', current_date,
    jsonb_build_object('value', 'TRAINING', 'request_id', gen_random_uuid(), 'expected_revision', 0))));
  perform pg_temp.s('S.14', 'a2 activa Women''s (permiso)', pg_temp.f0_as(a2u, 'select public.genesis_womens_performance_permission(true, true)::text'));
  perform pg_temp.s('S.15', 'a2 registra un check-in de Women''s', pg_temp.f0_as(a2u,
    'select public.genesis_womens_performance_checkin(current_date, true, 3::smallint, 4::smallint, array[''CRAMPS'']::text[])::text'));
  perform pg_temp.s('S.16', 'coach pide una reevaluación de entrenamiento a a1', pg_temp.f0_as(co, format(
    'select public.genesis_protocol_reevaluation(%L::uuid, %L, %L::uuid, %s, %L::jsonb, %L::jsonb, %L)::text', a1, 'REQUEST', null, 'null', '["TRAINING"]', null, 'F75 solicitud')));
  perform pg_temp.s('S.17', 'coach abre un cambio de objetivo para a3', pg_temp.f0_as(co, format(
    'select public.genesis_goal_change(%L::uuid, ''REQUEST'', null, null, null, ''F75 objetivo'')::text', a3)));
  out := pg_temp.s('S.18', 'coach crea una insignia', pg_temp.f0_as(co, format('select public.genesis_coach_badges(%L, %L::jsonb)::text', 'TEMPLATE_CREATE',
    '{"title":"F75 Constancia","icon":"MEDAL","accent":"GOLD"}')));
  tpl := case when out like 'OK:%' then (substr(out, 4)::jsonb -> 'template' ->> 'id')::uuid end;
  perform pg_temp.s('S.19', 'coach otorga la insignia a a1', pg_temp.f0_as(co, format('select public.genesis_coach_badges(%L, %L::jsonb)::text', 'AWARD',
    jsonb_build_object('templateId', tpl, 'athleteId', a1, 'note', 'F75', 'requestId', gen_random_uuid()))));
  perform pg_temp.s('S.20', 'a1 registra una métrica piloto', pg_temp.f0_as(a1u, 'select public.genesis_pilot_metric(''DISCIPLINE_SAVE'', 42000)::text'));
  -- El laboratorio no tiene Realtime: el aviso de difusión del chat se desactiva solo para esta inserción (como en F4).
  alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
  perform pg_temp.s('S.21', 'a1 escribe al coach por chat (se conserva y se señala)', pg_temp.f0_as(a1u, format(
    'insert into public.chat_messages (sender_id, sender_name, sender_role, channel_type, recipient_id, message) values (%L, ''x'', ''ATHLETE'', ''PRIVATE'', %L, ''F75 hola'') returning id::text', a1u, co)));
  alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
  perform pg_temp.s('S.22', 'a1 lee sus preferencias de correo', pg_temp.f0_as(a1u, 'select public.genesis_email_preferences(''READ'')::text'));
  perform pg_temp.s('S.23', 'coach crea una invitación nominal para a4 (se conserva y se señala)', pg_temp.f0_as(co, format(
    'select public.genesis_coach_create_athlete_invitation(%L, %L)::text', '${users.a4.email}', 'IGNICION')));
  insert into public.user_preferences (user_id, preferred_locale, preferred_unit_system) values (a1u, 'es', 'METRIC') on conflict (user_id) do nothing;
  insert into public.athlete_onboarding_drafts (user_id, step, full_name) values (a4u, 2, 'F75 Borrador');
  perform pg_temp.f0_record('S.24', 'Preferencia de cuenta de a1 y borrador del alta de a4', true);
  begin
    insert into private.meal_evidence_lifecycle (object_path, athlete_id, received_at, policy_version) values ('${paths.meal}', a1, now(), 'f6-retention-1');
    perform pg_temp.f0_record('S.25', 'Ciclo de vida de una evidencia de comida (fila directa)', true);
  exception when others then perform pg_temp.f0_record('S.25', 'Ciclo de vida de una evidencia de comida (fila directa)', false, sqlerrm);
  end;
end $seed$;
select coalesce(json_agg(json_build_object('id', id, 'ok', ok, 'd', description, 'detail', detail) order by seq), '[]')::text from f0_results;`;
  const seeded = JSON.parse(sqlOne(seed));
  for (const s of seeded) check(s.id, s.d, s.ok, s.detail);

  // Cuentas protegidas: huella antes (Auth, maestras, perfiles de coach, plantillas e invitaciones).
  const protectedIds = [users.admin.id, users.coach.id, users.coach2.id].map((id) => `'${id}'`).join(',');
  const protectedFp = () => sqlOne(`select md5(concat_ws('#',
    (select string_agg(concat_ws('|', u.id, u.email, u.encrypted_password, u.email_confirmed_at, u.role, u.raw_app_meta_data::text), ',' order by u.id) from auth.users u where u.id in (${protectedIds})),
    (select string_agg(to_jsonb(m)::text, ',' order by m.id) from public.users_master m where m.id in (${protectedIds})),
    (select string_agg(to_jsonb(c)::text, ',' order by c.id) from public.coaches_profile c where c.user_id in (${protectedIds})),
    (select string_agg(to_jsonb(t)::text, ',' order by t.id) from private.coach_badge_templates t where t.coach_id in (select id from public.coaches_profile where user_id in (${protectedIds}))),
    (select string_agg(to_jsonb(i)::text, ',' order by i.id) from public.coach_athlete_invitations i where i.coach_id in (select id from public.coaches_profile where user_id in (${protectedIds}))),
    (select string_agg(to_jsonb(p)::text, ',' order by p.user_id) from public.user_preferences p where p.user_id in (${protectedIds}))))`);
  const protected0 = protectedFp();

  // ------------------------------------------------------------------ B. herramienta
  const inv = tool('inventory', '--like', `f0-${tag}-%`, '--out', resolve(OUT, 'inv'));
  const selection = JSON.parse(readFileSync(resolve(OUT, 'inv', 'selection.json'), 'utf8'));
  check('B.01', 'Inventario: 4 atletas reiniciables; Super Admin y coaches excluidos por rol', inv.status === 0 && selection.users.length === 4
    && /EXCLUIDA \(rol SUPER_ADMIN\)/.test(inv.text) && (inv.text.match(/EXCLUIDA \(rol COACH\)/g) ?? []).length === 2, inv.text.slice(-400));
  const inventory = JSON.parse(readFileSync(resolve(OUT, 'inv', 'inventory.json'), 'utf8'));
  const withRows = new Set();
  for (const c of inventory.candidates) for (const [t, n] of Object.entries(c.tables ?? {})) if (Number(n) > 0) withRows.add(t);
  say(`  tablas con filas de los objetivos antes del reinicio: ${withRows.size} de 39 · ${[...withRows].sort().join(', ')}`);

  const bk0 = tool('backup', '--selection', resolve(OUT, 'inv', 'selection.json'), '--out', resolve(OUT, 'bk0'));
  check('B.02', 'Respaldo verificado (ida y vuelta de cada tabla + bytes de Storage)', bk0.status === 0, bk0.text.slice(-300));
  const m0 = JSON.parse(readFileSync(resolve(OUT, 'bk0', 'manifest.json'), 'utf8'));
  const confirm0 = m0.scope.scope_fp.slice(0, 8);

  // Respaldo desfasado: un dato nuevo después del respaldo → el reinicio aborta sin tocar nada.
  sqlOne(`insert into private.pilot_metric_events (actor_id, actor_role, kind, duration_ms) values ('${users.a1.id}', 'ATHLETE', 'DISCIPLINE_SAVE', 1000); select 'ok';`);
  const stale = tool('reset', '--backup', resolve(OUT, 'bk0'), '--run-id', `f75-docker-${run}-stale`, '--confirm', confirm0);
  check('B.03', 'Respaldo desfasado: el servidor aborta (F75_DATA_CHANGED_SINCE_BACKUP) sin cambios', stale.status === 1 && /F75_DATA_CHANGED_SINCE_BACKUP/.test(stale.text), stale.text.slice(-300));

  const bk1 = tool('backup', '--selection', resolve(OUT, 'inv', 'selection.json'), '--out', resolve(OUT, 'bk1'));
  check('B.04', 'Nuevo respaldo verificado tras el cambio', bk1.status === 0, bk1.text.slice(-300));
  const m1 = JSON.parse(readFileSync(resolve(OUT, 'bk1', 'manifest.json'), 'utf8'));
  const confirm1 = m1.scope.scope_fp.slice(0, 8);
  const wrong = tool('reset', '--backup', resolve(OUT, 'bk1'), '--run-id', `f75-docker-${run}-x`, '--confirm', '00000000');
  check('B.05', 'Sin confirmación correcta del alcance la herramienta no ejecuta nada', wrong.status === 1 && /confirma el alcance/.test(wrong.text));

  const fail1 = tool('reset', '--backup', resolve(OUT, 'bk1'), '--run-id', `f75-docker-${run}-fail`, '--confirm', confirm1, '--simulate-failure');
  const same1 = tool('check', '--backup', resolve(OUT, 'bk1'), '--expect-restored');
  check('B.06', 'Interrupción A (fallo dentro de la transacción tras borrar): ABORTADA y la huella sigue siendo la del respaldo',
    fail1.status === 3 && /F75_SIMULATED_FAILURE/.test(fail1.text) && same1.status === 0, `${fail1.text.slice(-200)} | ${same1.text.slice(-200)}`);
  const auditAfterFail = sqlOne(`select count(*) from public.audit_logs where event_type like 'ATHLETE_TEST_%' and user_id in (${selection.users.map((u) => `'${u.uid}'`).join(',')})`);
  check('B.07', 'Interrupción A: ninguna fila de auditoría quedó escrita', auditAfterFail === '0', auditAfterFail);

  // El servidor excluye cuentas protegidas aunque el cliente las incluya (se salta la herramienta y se llama al SQL directamente).
  for (const [key, label] of [['coach', 'coach'], ['admin', 'Super Admin']]) {
    const uids = [users.a1.id, users[key].id];
    const r = lab.psqlLocal(resetSql({ runId: `f75-docker-${run}-prot-${key}`, uids, scopeFp: scopeFingerprint(uids), expected: m1.fingerprint, audit: {} }), { single: true, tuples: true });
    check(`B.08.${key}`, `Alcance manipulado con la cuenta de ${label}: el servidor aborta (F75_TARGET_NOT_RESETTABLE) sin cambios`,
      r.status !== 0 && /F75_TARGET_NOT_RESETTABLE/.test(r.stderr), r.stderr.slice(0, 200));
  }
  check('B.09', 'Tras los intentos abortados la huella de los atletas sigue siendo la del respaldo', tool('check', '--backup', resolve(OUT, 'bk1'), '--expect-restored').status === 0);

  const runA = `f75-docker-${run}-a`;
  const stop = tool('reset', '--backup', resolve(OUT, 'bk1'), '--run-id', runA, '--confirm', confirm1, '--stop-before-storage');
  const objectsLeft = sqlOne(`select count(*) from storage.objects where bucket_id = 'athlete_evidence' and name like '${users.a1.aid}/%'`);
  const midCheck = tool('check', '--backup', resolve(OUT, 'bk1'));
  check('B.10', 'Interrupción B (base confirmada, Storage sin tocar): la comprobación detecta los objetos pendientes',
    stop.status === 4 && objectsLeft === String(m1.storage.length) && midCheck.status === 1 && /storage\.objects/.test(midCheck.text), `${objectsLeft} · ${midCheck.text.slice(-200)}`);
  const resume = tool('reset', '--backup', resolve(OUT, 'bk1'), '--run-id', runA, '--confirm', confirm1);
  check('B.11', 'Reanudación con el mismo id: la base no se repite (ALREADY_APPLIED), Storage se completa y el estado queda limpio',
    resume.status === 0 && /ya estaba aplicada/.test(resume.text) && /limpio/.test(resume.text), resume.text.slice(-300));
  const again = tool('reset', '--backup', resolve(OUT, 'bk1'), '--run-id', runA, '--confirm', confirm1);
  const auditRows = sqlOne(`select string_agg(event_type || ':' || n, ',' order by event_type) from (select event_type, count(*) n from public.audit_logs
    where event_type like 'ATHLETE_TEST_%' and (case when event_type like 'ATHLETE_TEST_%' then details::jsonb ->> 'run_id' end) = '${runA}' group by 1) x`);
  check('B.12', 'Repetición: sin efecto y sin auditoría duplicada (una fila por atleta y paso)', again.status === 0 && auditRows === 'ATHLETE_TEST_RESET:4,ATHLETE_TEST_RESET_STORAGE:4', auditRows);

  // ------------------------------------------------------------------ C. sesiones, credenciales y cuentas protegidas
  const refreshed = await a1Client.auth.refreshSession({ refresh_token: oldRefresh });
  check('C.01', 'La sesión anterior de a1 quedó revocada (su refresh token ya no sirve)', Boolean(refreshed.error), refreshed.error?.message ?? 'refrescó');
  const fresh = anonClient();
  const login = await fresh.auth.signInWithPassword({ email: users.a1.email, password });
  check('C.02', 'a1 inicia sesión con la MISMA contraseña tras el reinicio', !login.error, login.error?.message);
  const prof = await fresh.from('athletes_profile').select('id, is_onboarded, coach_id, b2c_plan, routine_status, training_plan').eq('user_id', users.a1.id).maybeSingle();
  check('C.03', 'Su perfil es el de un alta pendiente: mismo id, sin coach, sin rutina', prof.data?.id === users.a1.aid && prof.data?.is_onboarded === false
    && prof.data?.coach_id === null && prof.data?.training_plan === null && prof.data?.routine_status === 'NEW', JSON.stringify(prof.data ?? prof.error));
  const progs = await fresh.from('athlete_programs').select('id').eq('athlete_id', users.a1.aid);
  check('C.04', 'Sin programas, ni planes, ni sesiones visibles para el atleta', (progs.data ?? []).length === 0, JSON.stringify(progs.error ?? progs.data));
  for (const key of ['coach', 'admin']) {
    const c = anonClient();
    const r = await c.auth.signInWithPassword({ email: users[key].email, password });
    check(`C.05.${key}`, `La cuenta protegida (${key}) inicia sesión igual que antes`, !r.error, r.error?.message);
  }
  check('C.06', 'Cuentas protegidas: Auth, maestras, perfiles de coach (plan y códigos), insignias, invitaciones y preferencias sin cambios', protectedFp() === protected0);
  const keptRows = sqlOne(`select concat_ws(',', (select count(*) from public.user_preferences where user_id = '${users.a1.id}'),
    (select count(*) from public.push_subscriptions where user_id = '${users.a1.id}'), (select count(*) from public.chat_messages where sender_id = '${users.a1.id}'),
    (select count(*) from public.coach_athlete_invitations where invited_email = '${users.a4.email}'))`);
  check('C.07', 'Se conservan preferencia de cuenta, suscripción push, chat e invitación (señalados)', keptRows === '1,1,1,1', keptRows);

  // ------------------------------------------------------------------ restauración, segundo reinicio y nuevo alta
  const rest = tool('restore', '--backup', resolve(OUT, 'bk1'), '--run-id', `f75-docker-${run}-restore`, '--confirm', confirm1);
  check('C.08', 'Restauración: filas, perfiles y Storage vuelven a la huella exacta del respaldo; credenciales idénticas',
    rest.status === 0 && /huella de datos = respaldo \(filas \+ perfiles \+ Storage\): sí/.test(rest.text), rest.text.slice(-300));
  const trig = sqlOne(`select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where not t.tgisinternal and t.tgenabled <> 'O' and n.nspname in ('public','private')`);
  check('C.09', 'Ningún disparador quedó desactivado tras la restauración', trig === '0', trig);
  const back = anonClient();
  await back.auth.signInWithPassword({ email: users.a1.email, password });
  const prof2 = await back.from('athletes_profile').select('is_onboarded, coach_id, routine_status').eq('user_id', users.a1.id).maybeSingle();
  const progs2 = await back.from('athlete_programs').select('id').eq('athlete_id', users.a1.aid);
  check('C.10', 'Tras restaurar, a1 vuelve a ver su alta, su coach, su rutina aprobada y su programa', prof2.data?.is_onboarded === true && prof2.data?.coach_id
    && prof2.data?.routine_status === 'APPROVED' && (progs2.data ?? []).length === 1, JSON.stringify(prof2.data));
  const restAgain = tool('restore', '--backup', resolve(OUT, 'bk1'), '--run-id', `f75-docker-${run}-restore`, '--confirm', confirm1);
  check('C.11', 'Restauración repetida con el mismo id: sin efecto', restAgain.status === 0 && /ya estaba aplicada/.test(restAgain.text));

  const bk2 = tool('backup', '--selection', resolve(OUT, 'inv', 'selection.json'), '--out', resolve(OUT, 'bk2'));
  const m2 = JSON.parse(readFileSync(resolve(OUT, 'bk2', 'manifest.json'), 'utf8'));
  const reset2 = tool('reset', '--backup', resolve(OUT, 'bk2'), '--run-id', `f75-docker-${run}-b`, '--confirm', m2.scope.scope_fp.slice(0, 8));
  check('C.12', 'Segundo reinicio sobre los datos restaurados: limpio', bk2.status === 0 && reset2.status === 0, reset2.text.slice(-200));

  // Nuevo alta por el contrato real: código del coach; repetir no duplica.
  const onb = anonClient();
  await onb.auth.signInWithPassword({ email: users.a1.email, password });
  const args = { p_code: codes.pro, p_full_name: 'F75 Atleta Uno', p_age: 31, p_weight: 82.5, p_height: 181, p_gender: 'Masculino', p_goal: 'Recomposición',
    p_injuries: 'Ninguna', p_front_url: null, p_side_url: null, p_back_url: null, p_legal_accepted: true };
  // Misma llamada que hace la Edge Function genesis-athlete-boundary (COMPLETE_ONBOARDING) con la sesión real del atleta.
  const { data: sess } = await onb.auth.getSession();
  const sessionId = JSON.parse(Buffer.from(sess.session.access_token.split('.')[1], 'base64url').toString('utf8')).session_id;
  const onboardSql = `set local role service_role;
select public.genesis_athlete_complete_onboarding('${users.a1.id}'::uuid, '${sessionId}'::uuid, '${args.p_code}', 'F75 Atleta Uno', 31, 82.5, 181,
  'Masculino', 'Recomposición', 'Ninguna', null, null, null, true)::text;`;
  const first = lab.psqlLocal(onboardSql, { single: true, tuples: true });
  const second = lab.psqlLocal(onboardSql, { single: true, tuples: true });
  const linked = sqlOne(`select (coach_id = (select id from public.coaches_profile where user_id = '${users.coach.id}'))::text from public.athletes_profile where id = '${users.a1.aid}'`);
  check('C.13', 'Tras el reinicio a1 completa un alta NUEVA con el código de su coach (mismo coach, sesión nueva)', first.status === 0 && linked === 'true', first.stderr.slice(0, 200));
  check('C.14', 'Repetir el envío no duplica: ONBOARDING_ALREADY_COMPLETED', second.status !== 0 && /ONBOARDING_ALREADY_COMPLETED/.test(second.stderr), second.stderr.slice(0, 200));
  const coachClient = anonClient();
  await coachClient.auth.signInWithPassword({ email: users.coach.email, password });
  const act1 = await coachClient.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: users.a1.aid, p_package_tier: 'ELITE', p_service_focus: 'BOTH', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: null });
  const act2 = await coachClient.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: users.a1.aid, p_package_tier: 'ELITE', p_service_focus: 'BOTH', p_duration_value: 4, p_duration_unit: 'WEEK', p_starts_at: null });
  const nProg = sqlOne(`select count(*) from public.athlete_programs where athlete_id = '${users.a1.aid}'`);
  check('C.15', 'Activación repetida del programa: la segunda se rechaza y queda un solo programa', !act1.error && /OPEN_PROGRAM_EXISTS/.test(act2.error?.message ?? '') && nProg === '1',
    `${act1.error?.message ?? 'ok'} · ${act2.error?.message ?? 'ok'} · ${nProg}`);
  const noRecycle = sqlOne(`select concat_ws(',', (select count(*) from private.nutrition_survey_answers where athlete_id = '${users.a1.aid}'),
    (select count(*) from private.nutrition_proposals where athlete_id = '${users.a1.aid}'), (select count(*) from public.athlete_nutrition_plans where athlete_id = '${users.a1.aid}'),
    (select count(*) from public.athlete_training_sessions where athlete_id = '${users.a1.aid}'), (select coalesce(routine_status, '') from public.athletes_profile where id = '${users.a1.aid}'))`);
  check('C.16', 'Nada reciclado: sin respuestas, propuestas, planes ni sesiones anteriores; rutina NEW', noRecycle === '0,0,0,0,NEW', noRecycle);
} catch (error) {
  exitCode = 1;
  say(`✗ ERROR ${error.message}`);
} finally {
  // ------------------------------------------------------------------ D. limpieza
  try {
    const athleteFolders = Object.values(users).filter((u) => u.aid).map((u) => u.aid);
    const objects = sqlOne(`select coalesce(json_agg(name), '[]')::text from storage.objects where bucket_id = 'athlete_evidence' and split_part(name, '/', 1) in (${athleteFolders.map((a) => `'${a}'`).join(',') || "''"})`);
    const names = JSON.parse(objects);
    if (names.length) await admin.storage.from('athlete_evidence').remove(names);
    for (const id of [...created].reverse()) await admin.auth.admin.deleteUser(id);
    if (created.length) {
      sqlOne(`alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;
        delete from public.chat_messages where sender_id in (${created.map((id) => `'${id}'`).join(',')}) or recipient_id in (${created.map((id) => `'${id}'`).join(',')});
        alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;
        select 'ok';`);
      sqlOne(`delete from public.audit_logs where event_type like 'ATHLETE_TEST_%' and (case when event_type like 'ATHLETE_TEST_%' then details::jsonb ->> 'run_id' end) like 'f75-docker-${run}-%';
        delete from public.audit_logs where user_id is null and created_at > now() - interval '2 hours' and (details like '%${tag}%');
        select 'ok';`);
    }
    const snap1 = JSON.parse(sqlOne(SNAPSHOT_SQL));
    const diffs = Object.keys({ ...snap0, ...snap1 }).filter((t) => JSON.stringify(snap0[t]) !== JSON.stringify(snap1[t])).sort();
    check('D.01', 'Limpieza: el laboratorio vuelve a su instantánea inicial (todas las tablas, Auth y Storage)', diffs.length === 0, diffs.join(', '));
  } catch (error) {
    check('D.01', 'Limpieza', false, error.message);
  }
  const failed = results.filter((r) => !r.ok);
  writeFileSync(resolve(EVID, 'results.json'), `${JSON.stringify({ run, results }, null, 2)}\n`);
  writeFileSync(resolve(EVID, 'log.txt'), `${log.join('\n')}\n`);
  say(`F7.5 ensayo Docker · ${results.length - failed.length}/${results.length} comprobaciones OK · evidencia ${EVID}`);
  process.exit(failed.length || exitCode ? 1 : 0);
}

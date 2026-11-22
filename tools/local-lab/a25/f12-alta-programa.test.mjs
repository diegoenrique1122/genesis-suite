// F1.2 / F1.3 / F4.2 (revisión, solo lectura de contrato): alta, vinculación, asignación de programa y continuidad del atleta.
// SOLO genesis-a25 y cuentas ficticias. NO cambia ninguna función, política ni migración: documenta con datos lo que el flujo
// actual hace en cada caso (duraciones admitidas, autoridad, vencimiento sin transición, cambio de coach, baja de plan y de cuenta).
// Restaura el laboratorio al terminar (atletas de prueba, programas, códigos de invitación, planes).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { CONTAINER, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { NOAUTH, addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/Bogota';
let A; let env; let boot; let coachEId; let coachE2Id; let coachBId; let admin;
const made = [];
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const code = (e) => (e?.message ?? '').match(/GENESIS_[A-Z0-9_]+/)?.[0] ?? (e ? e.message.slice(0, 60) : 'OK');
const activate = (client, athleteId, tier, focus, value, unit) => client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: athleteId, p_package_tier: tier, p_service_focus: focus, p_duration_value: value, p_duration_unit: unit, p_starts_at: new Date().toISOString() });
const programs = (athleteId) => sql(`select status, package_tier, service_focus, duration_value||' '||duration_unit, (ends_at > now())::text from public.athlete_programs where athlete_id='${athleteId}' order by created_at;`).map((r) => r.join('/'));
const clearPrograms = (athleteId) => sql(`delete from public.athlete_programs where athlete_id='${athleteId}';`);
async function newAthlete(label, { coachUserId, onboarded = true } = {}) {
  const R = await addAthleteWithoutProgram({ env, run: `${RUN}${label}`, label, coachUserId: coachUserId ?? A.coachE.id });
  if (onboarded) sql(`update public.athletes_profile set full_name='F12 ${label}', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true, routine_status='APPROVED', training_plan='[{"day":1,"title":"D1","exercises":[{"name":"Press de Banca","sets":3,"reps":"8","rir":2,"restSets":"90s"}]},{"day":2,"title":"D2","exercises":[{"name":"Press de Banca","sets":3,"reps":"8","rir":2,"restSets":"90s"}]}]'::jsonb where id='${R.profileId}';`);
  made.push(R);
  return R;
}
// El laboratorio NO trae el disparador de alta de Auth (a25.test T00). Para observar el alta se instala de forma temporal en el
// contenedor de genesis-a25 con el nombre y la función del remoto (on_genesis_auth_user_created -> private.handle_genesis_auth_signup;
// AFTER INSERT porque la función inserta filas con clave foránea a auth.users) y se retira al terminar.
const adminSql = (text) => {
  assertTarget();
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL (supabase_admin) falló: ${r.stderr.trim()}`);
};
let triggerInstalled = false;
const readCount = async (client, table, athleteId) => {
  const col = table === 'athletes_profile' ? 'id' : 'athlete_id';
  const r = await client.from(table).select('id').eq(col, athleteId);
  return r.error ? `error:${r.error.code}` : String(r.data.length);
};

describe('F1.2/F1.3/F4.2: alta, programa y continuidad (genesis-a25, solo evidencia)', () => {
  before(async () => {
    assertTarget();
    boot = await bootstrapLab({ run: `f12${RUN}`, probe: false });
    ({ A, env } = boot);
    admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
    coachEId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    coachE2Id = sql(`select id from public.coaches_profile where user_id='${A.coachE2.id}';`)[0][0];
    coachBId = sql(`select id from public.coaches_profile where user_id='${A.coachB.id}';`)[0][0];
  });
  after(() => {
    try { if (triggerInstalled) { adminSql('drop trigger if exists on_genesis_auth_user_created on auth.users;'); triggerInstalled = false; } } catch (e) { console.log('trigger de alta:', e.message); }
    try {
      for (const R of made) {
        sql(`delete from public.athlete_training_sessions where athlete_id='${R.profileId}'; delete from public.athlete_programs where athlete_id='${R.profileId}'; delete from public.athletes_profile where id='${R.profileId}'; delete from public.users_master where id='${R.id}';`);
      }
      sql(`update public.coaches_profile set invite_code_ignicion=null, invite_code_evolucion=null, invite_code_elite=null where id in ('${coachEId}','${coachBId}');`);
      sql(`update public.athletes_profile set b2c_plan='ELITE' where user_id='${A.ath1.id}';`);
    } catch (e) { console.log('limpieza:', e.message); }
    console.log(`RESUMEN F1.2/F4.2 REVISIÓN RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f12-${RUN}`)}`);
  });

  test('T0 alta: registro propio, invitación y vinculación', async () => {
    adminSql(`create trigger on_genesis_auth_user_created after insert on auth.users for each row execute function private.handle_genesis_auth_signup();`);
    triggerInstalled = true;
    const email = `a25-f12${RUN}-signup@a25.test`;
    const password = randomBytes(18).toString('base64url');
    let created;
    try {
      created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: 'ATHLETE' } });
    } finally {
      // Se retira de inmediato: con el disparador activo, las altas administrativas sin metadatos de los demás casos fallarían.
      adminSql('drop trigger if exists on_genesis_auth_user_created on auth.users;');
      triggerInstalled = false;
    }
    assert.ok(!created.error, created.error?.message);
    const uid = created.data.user.id;
    const row = sql(`select um.role::text, um.account_status::text, ap.coach_id is null, coalesce(ap.is_onboarded,false), (select count(*) from public.athlete_programs p where p.athlete_id=ap.id) from public.users_master um join public.athletes_profile ap on ap.user_id=um.id where um.id='${uid}';`)[0].join('/');
    made.push({ id: uid, profileId: sql(`select id from public.athletes_profile where user_id='${uid}';`)[0][0] });
    verify('T0.1', 'registro propio (correo y contraseña del atleta): el disparador crea cuenta ATLETA activa, perfil sin coach, sin onboarding y sin programa', 'ATHLETE/ACTIVE/t/f/0', row);
    const profileId = made.at(-1).profileId;
    verify('T0.2', 'un coach NO ve a un atleta registrado que aún no usó una invitación (el panel no lo lista)', '0/0', `${await readCount(A.coachE.client, 'athletes_profile', profileId)}/${await readCount(A.coachE2.client, 'athletes_profile', profileId)}`);
    sql(`update public.coaches_profile set invite_code_ignicion='F12-IGN-${RUN}', invite_code_evolucion='F12-EVO-${RUN}', invite_code_elite='F12-PRO-${RUN}' where id='${coachEId}';`);
    const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    const si = await client.auth.signInWithPassword({ email, password });
    assert.ok(!si.error, si.error?.message);
    const sessionId = JSON.parse(Buffer.from(si.data.session.access_token.split('.')[1], 'base64url').toString()).session_id;
    const resolve = (c) => admin.rpc('genesis_athlete_resolve_coach_invite', { p_actor_user_id: uid, p_actor_session_id: sessionId, p_code: c });
    const ok = await resolve(`f12-evo-${RUN}`);
    verify('T0.3', 'la invitación (código por plan del coach, sin distinguir mayúsculas) se resuelve a coach y plan, pero NO vincula', 'OK/EVOLUCION/t', `${ok.data?.code}/${ok.data?.athlete_plan}/${sql(`select coach_id is null from public.athletes_profile where id='${profileId}';`)[0][0]}`);
    verify('T0.4', 'un código inexistente no resuelve', 'INVITE_NOT_FOUND', (await resolve('NO-EXISTE')).data?.code);
    const priv = sql(`select p.proname, has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('complete_athlete_onboarding','genesis_athlete_complete_onboarding','genesis_athlete_resolve_coach_invite','resolve_coach_invite') order by 1;`).map((r) => r.join(':')).join(' ');
    record('T0.5', 'REVISIÓN: privilegios de las RPC de alta (el navegador solo llega por la función Edge genesis-athlete-boundary)', 'registrado', priv, true);
    verify('T0.6', 'ni las RPC de alta ni el vínculo están al alcance del atleta por la API directa (authenticated sin EXECUTE)', '0', String(priv.split(' ').filter((p) => p.split(':')[1] === 'true').length));
    // Un coach tampoco puede crear ni vincular atletas: no hay ruta de escritura sobre athletes_profile ajeno sin asignación.
    const forced = await A.coachE.client.from('athletes_profile').update({ coach_id: coachEId }).eq('id', profileId).select('id');
    verify('T0.7', 'el coach no puede vincular por su cuenta a un atleta sin coach (0 filas)', '0', String(forced.data?.length ?? forced.error?.code));
  });

  test('T1 duraciones que acepta el servidor para asignar el programa', async () => {
    const X = await newAthlete('dur');
    const tryDur = async (value, unit) => {
      const r = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', value, unit);
      const out = r.error ? code(r.error) : `OK:${r.data.status}`;
      if (!r.error) clearPrograms(X.profileId);
      return out;
    };
    for (const w of [1, 4, 6, 8, 12]) verify(`T1.${w}`, `${w} semanas se acepta`, 'OK:ACTIVE', await tryDur(w, 'WEEK'));
    const loose = [[3, 'WEEK'], [13, 'WEEK'], [10, 'DAY'], [2, 'MONTH'], [1, 'YEAR'], [1200, 'YEAR']];
    const out = [];
    for (const [v, u] of loose) out.push(`${v}${u[0]}:${await tryDur(v, u)}`);
    verify('T1.a', 'BRECHA: el servidor acepta CUALQUIER duración de 1 a 1200 en DAY/WEEK/MONTH/YEAR (no se limita a 1, 4, 6, 8 y 12 semanas)', loose.map(([v, u]) => `${v}${u[0]}:OK:ACTIVE`).join(','), out.join(','));
    const bad = [];
    for (const [v, u] of [[0, 'WEEK'], [1201, 'WEEK'], [4, 'HOUR'], [null, 'WEEK'], [4, null]]) bad.push(await tryDur(v, u));
    verify('T1.b', 'duración inválida (0, 1201, unidad HOUR, nula) se rechaza', 'GENESIS_PROGRAM_INVALID_DURATION,GENESIS_PROGRAM_INVALID_DURATION,GENESIS_PROGRAM_INVALID_DURATION,GENESIS_PROGRAM_INVALID_DURATION,GENESIS_PROGRAM_INVALID_DURATION', bad.join(','));
    const r = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 8, 'WEEK');
    verify('T1.c', 'el programa de 8 semanas queda ACTIVO desde ahora y fija el plan del atleta', 'ACTIVE/IGNICION/TRAINING/8 WEEK/true', programs(X.profileId)[0]);
    verify('T1.d', 'un segundo programa con uno abierto se rechaza', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS', code((await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK')).error));
    assert.ok(!r.error);
  });

  test('T2 quién puede asignar y con qué paquete', async () => {
    const X = await newAthlete('auth');
    verify('T2.1', 'un coach NO asignado no puede activar el programa', 'GENESIS_PROGRAM_COACH_NOT_ASSIGNED', code((await activate(A.coachE2.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK')).error));
    verify('T2.2', 'el propio atleta no puede activarse un programa', 'GENESIS_PROGRAM_ACTOR_FORBIDDEN', code((await activate(X.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK')).error));
    const Y = await newAthlete('authb', { coachUserId: A.coachB.id });
    verify('T2.3', 'un coach IGNICION no puede asignar un paquete ELITE', 'GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED', code((await activate(A.coachB.client, Y.profileId, 'ELITE', 'BOTH', 4, 'WEEK')).error));
    verify('T2.4', 'IGNICION exige enfoque TRAINING o NUTRITION (BOTH se rechaza) y ELITE exige BOTH', 'GENESIS_PROGRAM_IGNICION_FOCUS_REQUIRED/GENESIS_PROGRAM_COMPLETE_FOCUS_REQUIRED', `${code((await activate(A.coachE.client, X.profileId, 'IGNICION', 'BOTH', 4, 'WEEK')).error)}/${code((await activate(A.coachE.client, X.profileId, 'ELITE', 'TRAINING', 4, 'WEEK')).error)}`);
    const N = await newAthlete('nready', { onboarded: false });
    verify('T2.5', 'un atleta que aún no completó el alta (sin onboarding) no es elegible', 'GENESIS_PROGRAM_ATHLETE_NOT_READY', code((await activate(A.coachE.client, N.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK')).error));
    verify('T2.6', 'sin programa, el coach lista al atleta como «En Sala de Espera» (onboarding hecho, sin programa abierto)', '0', String(programs(X.profileId).length));
  });

  test('T3 vencimiento y renovación', async () => {
    const X = await newAthlete('exp');
    const act = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK');
    assert.ok(!act.error, code(act.error));
    const day1 = await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {} });
    verify('T3.1', 'con el programa vigente el atleta guarda una sesión', 'OK', day1.error ? code(day1.error) : 'OK');
    // Se simula el paso del tiempo: el programa conserva el estado ACTIVE pero su fecha de fin ya pasó.
    sql(`update public.athlete_programs set starts_at = now() - interval '60 days', ends_at = now() - interval '1 day' where athlete_id='${X.profileId}';`);
    verify('T3.2', 'el estado del programa NO cambia solo al vencer la fecha: sigue ACTIVE (no existe ninguna transición automática a EXPIRED)', 'ACTIVE/false', programs(X.profileId)[0].split('/').filter((_, i) => i === 0 || i === 4).join('/'));
    verify('T3.3', 'vencido por fecha, el atleta ya no puede registrar sesiones', 'GENESIS_TRAINING_SESSION_ACTIVE_PROGRAM_REQUIRED', code((await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: {} })).error));
    const renew = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK');
    verify('T3.4', 'BRECHA DE RENOVACIÓN: el coach NO puede renovar mientras el programa vencido siga ACTIVE (programa abierto)', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS', code(renew.error));
    const now = new Date().toISOString();
    const coachRoster = await A.coachE.client.from('athlete_programs').select('status').eq('athlete_id', X.profileId).in('status', ['SCHEDULED', 'ACTIVE', 'PAUSED']);
    verify('T3.5', 'el panel del coach (consulta de roster por estado) sigue contando el programa vencido como abierto («Activo / Auditado»)', '1', String(coachRoster.data?.length));
    const hist = await A.coachE.client.from('athlete_programs').select('id').eq('athlete_id', X.profileId).eq('coach_id', coachEId).in('status', ['ACTIVE', 'SCHEDULED']).in('service_focus', ['TRAINING', 'BOTH']).lte('starts_at', now).gt('ends_at', now).limit(1).maybeSingle();
    const direct = await A.coachE.client.from('athlete_training_sessions').select('id').eq('athlete_id', X.profileId);
    verify('T3.6', 'EFECTO EN EL INFORME: vencido el programa, la consulta del informe no encuentra programa activo (informe vacío) aunque el coach SÍ puede leer la sesión en la base de datos', 'null/1', `${hist.data === null ? 'null' : 'programa'}/${direct.data?.length}`);
    verify('T3.7', 'el atleta tampoco ve su historial reciente en Trainer Pro (misma consulta) pero conserva el acceso de lectura a sus sesiones', '1', await readCount(X.client, 'athlete_training_sessions', X.profileId));
    // Camino de renovación que hoy solo existe fuera de la aplicación: cambiar el estado a EXPIRED.
    sql(`update public.athlete_programs set status='EXPIRED' where athlete_id='${X.profileId}';`);
    const renewed = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 8, 'WEEK');
    verify('T3.8', 'con el programa anterior en EXPIRED (cambio manual, no hay RPC ni pantalla) la renovación sí funciona y deja dos filas', 'OK/EXPIRED,ACTIVE', `${renewed.error ? code(renewed.error) : 'OK'}/${programs(X.profileId).map((p) => p.split('/')[0])}`);
    const h2 = await A.coachE.client.from('athlete_programs').select('id').eq('athlete_id', X.profileId).eq('coach_id', coachEId).in('status', ['ACTIVE', 'SCHEDULED']).lte('starts_at', new Date().toISOString()).gt('ends_at', new Date().toISOString()).limit(1).maybeSingle();
    const sessionsNew = await A.coachE.client.from('athlete_training_sessions').select('id').eq('athlete_id', X.profileId).eq('program_id', h2.data?.id);
    verify('T3.9', 'EFECTO EN EL INFORME tras renovar: el informe solo ve el programa nuevo (0 sesiones); la sesión del programa anterior sigue en la base de datos pero no se muestra', '0/1', `${sessionsNew.data?.length}/${direct.data?.length}`);
  });

  test('T4 cambio de coach (hoy solo por SQL: no existe función ni pantalla)', async () => {
    const X = await newAthlete('swap');
    assert.ok(!(await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 8, 'WEEK')).error);
    assert.ok(!(await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {} })).error);
    const before = `${await readCount(A.coachE.client, 'athletes_profile', X.profileId)}/${await readCount(A.coachE.client, 'athlete_programs', X.profileId)}/${await readCount(A.coachE.client, 'athlete_training_sessions', X.profileId)}`;
    verify('T4.0', 'antes del cambio el coach asignado ve perfil, programa y sesión', '1/1/1', before);
    const fn = sql(`select count(*) from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and pg_get_functiondef(p.oid) ~* 'update public\\.athletes_profile[^;]*coach_id';`)[0][0];
    verify('T4.1', 'REVISIÓN: la única función que escribe athletes_profile.coach_id es el alta (complete_athlete_onboarding); no hay función de cambio de coach', '1', fn);
    sql(`update public.athletes_profile set coach_id='${coachE2Id}' where id='${X.profileId}';`);
    verify('T4.2', 'coach SALIENTE: pierde perfil, programa y sesiones del atleta', '0/0/0', `${await readCount(A.coachE.client, 'athletes_profile', X.profileId)}/${await readCount(A.coachE.client, 'athlete_programs', X.profileId)}/${await readCount(A.coachE.client, 'athlete_training_sessions', X.profileId)}`);
    verify('T4.3', 'coach ENTRANTE: gana perfil, programa y sesiones (incluido lo creado por el coach anterior)', '1/1/1', `${await readCount(A.coachE2.client, 'athletes_profile', X.profileId)}/${await readCount(A.coachE2.client, 'athlete_programs', X.profileId)}/${await readCount(A.coachE2.client, 'athlete_training_sessions', X.profileId)}`);
    verify('T4.4', 'el programa y la sesión conservan el coach original (coach_id no cambia)', `${coachEId}/${coachEId}`, sql(`select (select coach_id from public.athlete_programs where athlete_id='${X.profileId}'), (select coach_id from public.athlete_training_sessions where athlete_id='${X.profileId}' limit 1);`)[0].join('/'));
    verify('T4.5', 'la cuenta y el acceso del atleta no cambian: sigue leyendo su programa y su historial', '1/1', `${await readCount(X.client, 'athlete_programs', X.profileId)}/${await readCount(X.client, 'athlete_training_sessions', X.profileId)}`);
    verify('T4.6', 'BRECHA: tras el cambio el atleta NO puede registrar sesiones (el programa abierto pertenece al coach anterior)', 'GENESIS_TRAINING_SESSION_ACTIVE_PROGRAM_REQUIRED', code((await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: {} })).error));
    verify('T4.7', 'BRECHA: el coach entrante no puede crear un programa propio mientras el del coach anterior siga abierto', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS', code((await activate(A.coachE2.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK')).error));
    const now = new Date().toISOString();
    const rep = await A.coachE2.client.from('athlete_programs').select('id').eq('athlete_id', X.profileId).eq('coach_id', coachE2Id).in('status', ['ACTIVE', 'SCHEDULED']).lte('starts_at', now).gt('ends_at', now).limit(1).maybeSingle();
    verify('T4.8', 'EFECTO EN EL INFORME: el informe del coach entrante (filtra por su coach_id) no encuentra programa y queda vacío aunque puede leer la sesión', 'null/1', `${rep.data === null ? 'null' : 'programa'}/${await readCount(A.coachE2.client, 'athlete_training_sessions', X.profileId)}`);
    sql(`update public.athletes_profile set coach_id='${coachEId}' where id='${X.profileId}';`);
  });

  test('T5 baja de plan y baja de cuenta', async () => {
    const X = await newAthlete('plan');
    assert.ok(!(await activate(A.coachE.client, X.profileId, 'ELITE', 'BOTH', 8, 'WEEK')).error);
    const down = await A.coachE.client.from('athletes_profile').update({ b2c_plan: 'IGNICION' }).eq('id', X.profileId).select('b2c_plan');
    verify('T5.1', 'el coach asignado puede bajar el b2c_plan del atleta por la API (sin RPC ni confirmación del programa)', '1/IGNICION', `${down.data?.length}/${down.data?.[0]?.b2c_plan}`);
    verify('T5.2', 'el programa NO se ajusta: sigue ELITE/BOTH (plan del atleta y paquete del programa quedan inconsistentes)', 'ACTIVE/ELITE/BOTH', programs(X.profileId)[0].split('/').slice(0, 3).join('/'));
    const s = await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {} });
    verify('T5.3', 'el entrenamiento del atleta sigue funcionando tras la baja de plan (depende del programa, no del plan); el historial se conserva', 'OK/1', `${s.error ? code(s.error) : 'OK'}/${await readCount(A.coachE.client, 'athlete_training_sessions', X.profileId)}`);
    sql(`update public.users_master set account_status='SUSPENDED' where id='${X.id}';`);
    verify('T5.4', 'cuenta del atleta SUSPENDIDA: ya no puede registrar sesiones', 'GENESIS_TRAINING_SESSION_ATHLETE_NOT_FOUND', code((await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: {} })).error));
    verify('T5.5', 'con la cuenta suspendida el coach asignado conserva la lectura de sus datos y el programa sigue abierto', '1/1', `${await readCount(A.coachE.client, 'athlete_training_sessions', X.profileId)}/${programs(X.profileId).length}`);
    sql(`update public.users_master set account_status='ACTIVE' where id='${X.id}';`);
  });
});

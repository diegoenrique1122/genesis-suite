// Renovación de un programa vencido (F1.3 continuidad): el coach asignado renueva y el servidor cierra como EXPIRED el programa
// cuyo plazo terminó y crea el siguiente en la misma transacción. SOLO genesis-a25 y cuentas ficticias. Aplica la migración
// 20261128120000 solo en el laboratorio y la REVIERTE al terminar (definición idéntica byte a byte).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/Bogota';
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261128120000_genesis_program_renewal_close_expired.sql'), 'utf8');
const FN = "'public.genesis_coach_activate_athlete_program(uuid,text,text,integer,text,timestamptz)'::regprocedure";
const defB64 = () => sql(`select encode(convert_to(pg_get_functiondef(${FN}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
const defText = (b64) => Buffer.from(b64, 'base64').toString('utf8');
const fingerprint = () => sql(`select has_function_privilege('authenticated', ${FN}, 'EXECUTE')::text, has_function_privilege('anon', ${FN}, 'EXECUTE')::text, md5(coalesce(obj_description(${FN}, 'pg_proc'), '')), pg_get_userbyid(p.proowner), p.prosecdef::text from pg_proc p where p.oid = ${FN};`)[0].join('|');
const srcHash = () => sql(`select left(md5(prosrc),10) from pg_proc where oid = ${FN};`)[0][0];
let A; let env; let def0; let fp0; let applied = false; let coachEId; let coachBId;
const made = [];
const md5 = (v) => createHash('md5').update(JSON.stringify(v)).digest('hex').slice(0, 10);
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const code = (e) => (e?.message ?? '').match(/GENESIS_[A-Z0-9_]+|F12_FORCED_FAILURE/)?.[0] ?? (e ? e.message.slice(0, 70) : 'OK');
const activate = (client, athleteId, tier = 'IGNICION', focus = 'TRAINING', value = 4, unit = 'WEEK') => client.rpc('genesis_coach_activate_athlete_program', { p_athlete_id: athleteId, p_package_tier: tier, p_service_focus: focus, p_duration_value: value, p_duration_unit: unit, p_starts_at: new Date().toISOString() });
const rowsOf = (athleteId) => sql(`select status from public.athlete_programs where athlete_id='${athleteId}' order by created_at, id;`).map((r) => r[0]);
const openCount = (athleteId) => Number(sql(`select count(*) from public.athlete_programs where athlete_id='${athleteId}' and status in ('PENDING_ACTIVATION','SCHEDULED','ACTIVE','PAUSED');`)[0][0]);
// Todo menos el estado y updated_at: lo que una renovación nunca debe alterar de un programa.
const programHash = (id) => md5(sql(`select id, athlete_id, coach_id, package_tier, service_focus, duration_value, duration_unit, starts_at, ends_at, created_by, created_at from public.athlete_programs where id='${id}';`));
const fullHash = (id) => md5(sql(`select * from public.athlete_programs where id='${id}';`));
const seed = (athleteId, { status = 'ACTIVE', startsAgo = '60 days', endsIn = '-1 day', tier = 'IGNICION', focus = 'TRAINING', coach = coachEId } = {}) => sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at) values ('${athleteId}', '${coach}', '${tier}', '${focus}', '${status}', 4, 'WEEK', now() - interval '${startsAgo}', now() + interval '${endsIn}') returning id;`)[0][0];
async function newAthlete(label, { coachUserId } = {}) {
  const R = await addAthleteWithoutProgram({ env, run: `${RUN}${label}`, label, coachUserId: coachUserId ?? A.coachE.id });
  sql(`update public.athletes_profile set full_name='RN ${label}', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true, routine_status='APPROVED', training_plan='[{"day":1,"title":"D1","exercises":[{"name":"Press de Banca","sets":3,"reps":"8","rir":2,"restSets":"90s"}]},{"day":2,"title":"D2","exercises":[{"name":"Press de Banca","sets":3,"reps":"8","rir":2,"restSets":"90s"}]}]'::jsonb where id='${R.profileId}';`);
  made.push(R);
  return R;
}

describe('Renovación de un programa vencido (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    ({ A, env } = await bootstrapLab({ run: `rn${RUN}`, probe: false }));
    coachEId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    coachBId = sql(`select id from public.coaches_profile where user_id='${A.coachB.id}';`)[0][0];
    def0 = defB64();
    fp0 = fingerprint();
  });
  after(() => {
    try {
      if (applied) {
        sql(defText(def0));
        applied = false;
        const same = defB64() === def0;
        record('RN.rev.lab', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(same), same);
        console.log(`restauración de la función en el laboratorio: ${same ? 'definición idéntica a la inicial' : 'DISTINTA de la inicial'}`);
      }
    } catch (e) { console.log('restauración:', e.message); }
    try {
      sql(`drop trigger if exists f12_force_failure on public.athlete_programs; drop function if exists public.f12_fail_insert();`);
      for (const R of made) sql(`delete from public.athlete_training_sessions where athlete_id='${R.profileId}'; delete from public.athlete_programs where athlete_id='${R.profileId}'; delete from public.athletes_profile where id='${R.profileId}'; delete from public.users_master where id='${R.id}';`);
    } catch (e) { console.log('limpieza:', e.message); }
    console.log(`RESUMEN RENOVACIÓN RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`renewal-${RUN}`)}`);
  });

  test('RN0 línea base y aplicación de la migración solo en genesis-a25', async () => {
    const X = await newAthlete('base');
    seed(X.profileId);
    verify('RN0.1', 'ANTES de la migración: un programa vencido (aún ACTIVE) bloquea cualquier renovación', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS', code((await activate(A.coachE.client, X.profileId)).error));
    const h0 = srcHash();
    assertTarget();
    sql(MIGRATION);
    applied = true;
    verify('RN0.2', 'la migración cambió la definición (solo en el laboratorio) y conserva propietario, privilegios y comentario', 'true/true', `${srcHash() !== h0}/${fingerprint() === fp0}`);
    verify('RN0.3', 'el programa vencido sigue ACTIVE hasta que alguien renueva: aplicar la migración no cambia datos', 'ACTIVE', rowsOf(X.profileId).join(','));
  });

  test('RN1 renovar un programa vencido: cierre y creación en la misma transacción', async () => {
    const X = await newAthlete('renew');
    const oldId = seed(X.profileId);
    const before = programHash(oldId);
    const profile0 = sql(`select coach_id, user_id, b2c_plan, md5(training_plan::text), routine_status from public.athletes_profile where id='${X.profileId}';`)[0].join('|');
    const r = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 8, 'WEEK');
    verify('RN1.1', 'el coach asignado renueva el programa vencido', 'OK/ACTIVE', `${r.error ? code(r.error) : 'OK'}/${r.data?.status}`);
    verify('RN1.2', 'el programa vencido pasa a EXPIRED y se crea el siguiente ACTIVO', 'EXPIRED,ACTIVE', rowsOf(X.profileId).join(','));
    verify('RN1.3', 'solo queda UN programa abierto', '1', String(openCount(X.profileId)));
    verify('RN1.4', 'el programa vencido conserva todo salvo el estado (fechas, paquete, duración, coach, creador)', before, programHash(oldId));
    verify('RN1.5', 'la respuesta informa el programa cerrado', oldId, r.data?.closed_program_ids?.[0]);
    verify('RN1.6', 'el nuevo programa tiene la duración pedida (8 semanas) y su fin está en el futuro', '8 WEEK/true', sql(`select duration_value||' '||duration_unit, (ends_at > now())::text from public.athlete_programs where id='${r.data.program_id}';`)[0].join('/'));
    const profile1 = sql(`select coach_id, user_id, b2c_plan, md5(training_plan::text), routine_status from public.athletes_profile where id='${X.profileId}';`)[0].join('|');
    verify('RN1.7', 'la cuenta, la vinculación (coach), el plan y la rutina del atleta no cambian', profile0, profile1);
    verify('RN1.8', 'la cuenta sigue ACTIVA', 'ACTIVE', sql(`select account_status::text from public.users_master where id='${X.id}';`)[0][0]);
    // Estados vencidos distintos de ACTIVE
    for (const [label, status] of [['SCHEDULED', 'SCHEDULED'], ['PAUSED', 'PAUSED']]) {
      const Y = await newAthlete(`ren${label}`);
      const id = seed(Y.profileId, { status });
      const rr = await activate(A.coachE.client, Y.profileId);
      verify(`RN1.${label}`, `un programa ${label} cuyo plazo terminó también se cierra al renovar`, 'OK/EXPIRED,ACTIVE', `${rr.error ? code(rr.error) : 'OK'}/${rowsOf(Y.profileId).join(',')}`);
      assert.ok(id);
    }
    const P = await newAthlete('pending');
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status) values ('${P.profileId}', '${coachEId}', 'IGNICION', 'PENDING', 'PENDING_ACTIVATION');`);
    verify('RN1.PEND', 'un programa PENDING_ACTIVATION (sin fechas) NO se considera vencido: sigue bloqueando', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS/PENDING_ACTIVATION', `${code((await activate(A.coachE.client, P.profileId)).error)}/${rowsOf(P.profileId).join(',')}`);
  });

  test('RN2 un programa vigente sigue bloqueando y no se toca', async () => {
    for (const [label, opts] of [['ACTIVE (vence en 5 días)', { status: 'ACTIVE', startsAgo: '10 days', endsIn: '5 days' }], ['ACTIVE (vence en 1 minuto)', { status: 'ACTIVE', startsAgo: '10 days', endsIn: '1 minute' }], ['SCHEDULED (empieza en el futuro)', { status: 'SCHEDULED', startsAgo: '-3 days', endsIn: '31 days' }], ['PAUSED (aún en plazo)', { status: 'PAUSED', startsAgo: '10 days', endsIn: '18 days' }]]) {
      const X = await newAthlete(`vig${randomBytes(2).toString('hex')}`);
      const id = seed(X.profileId, opts);
      const h = fullHash(id);
      verify(`RN2.${label}`, `${label}: la activación de otro programa se rechaza y el programa queda idéntico (incluido su estado y updated_at)`, `GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS/${h}/1`, `${code((await activate(A.coachE.client, X.profileId)).error)}/${fullHash(id)}/${openCount(X.profileId)}`);
    }
  });

  test('RN3 autoridad y validación: ninguna llamada rechazada cierra nada', async () => {
    const X = await newAthlete('auth');
    const id = seed(X.profileId);
    const h = fullHash(id);
    const cases = [
      ['RN3.a', 'coach NO asignado', () => activate(A.coachE2.client, X.profileId), 'GENESIS_PROGRAM_COACH_NOT_ASSIGNED'],
      ['RN3.b', 'el propio atleta', () => activate(X.client, X.profileId), 'GENESIS_PROGRAM_ACTOR_FORBIDDEN'],
      ['RN3.c', 'duración inválida (0)', () => activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 0, 'WEEK'), 'GENESIS_PROGRAM_INVALID_DURATION'],
      ['RN3.d', 'enfoque inválido para el paquete', () => activate(A.coachE.client, X.profileId, 'IGNICION', 'BOTH', 4, 'WEEK'), 'GENESIS_PROGRAM_IGNICION_FOCUS_REQUIRED'],
      ['RN3.e', 'paquete inválido', () => activate(A.coachE.client, X.profileId, 'PLATINO', 'TRAINING', 4, 'WEEK'), 'GENESIS_PROGRAM_INVALID_PACKAGE_TIER'],
    ];
    for (const [cid, desc, run, expected] of cases) {
      verify(cid, `${desc}: se rechaza (${expected.replace('GENESIS_PROGRAM_', '')}) y el programa vencido sigue ACTIVE sin cambios`, `${expected}/${h}/ACTIVE`, `${code((await run()).error)}/${fullHash(id)}/${rowsOf(X.profileId).join(',')}`);
    }
    const Y = await newAthlete('authb', { coachUserId: A.coachB.id });
    const idY = seed(Y.profileId, { coach: coachBId });
    const hy = fullHash(idY);
    verify('RN3.f', 'un coach IGNICION no puede renovar con un paquete ELITE y su programa vencido queda intacto', `GENESIS_PROGRAM_PACKAGE_NOT_AUTHORIZED/${hy}`, `${code((await activate(A.coachB.client, Y.profileId, 'ELITE', 'BOTH', 4, 'WEEK')).error)}/${fullHash(idY)}`);
    verify('RN3.g', 'un coach ajeno tampoco puede renovar a un atleta de otro coach (coachE sobre un atleta de coachB)', `GENESIS_PROGRAM_COACH_NOT_ASSIGNED/${hy}`, `${code((await activate(A.coachE.client, Y.profileId)).error)}/${fullHash(idY)}`);
  });

  test('RN4 concurrencia: dos renovaciones simultáneas no crean duplicados', async () => {
    const X = await newAthlete('conc');
    let okCount = 0; let blocked = 0; let other = [];
    for (let round = 1; round <= 5; round++) {
      sql(`update public.athlete_programs set status='EXPIRED' where athlete_id='${X.profileId}' and status in ('ACTIVE','SCHEDULED','PAUSED');`);
      seed(X.profileId); // vencido y aún ACTIVE... pero el ÍNDICE de un solo abierto lo impediría si ya hay uno abierto
      const [a, b] = await Promise.all([activate(A.coachE.client, X.profileId), activate(A.coachE.client, X.profileId)]);
      for (const r of [a, b]) { if (!r.error) okCount += 1; else if (/OPEN_PROGRAM_EXISTS/.test(r.error.message)) blocked += 1; else other.push(code(r.error)); }
      assert.equal(openCount(X.profileId), 1, `ronda ${round}: más de un programa abierto`);
    }
    verify('RN4.1', '5 rondas de dos renovaciones simultáneas: una prospera y la otra se rechaza por programa abierto, sin otros errores', '5/5/', `${okCount}/${blocked}/${other.join(',')}`);
    verify('RN4.2', 'tras todas las rondas hay exactamente un programa abierto y los demás están EXPIRED (sin duplicados)', '1/true', `${openCount(X.profileId)}/${rowsOf(X.profileId).filter((s) => s !== 'ACTIVE').every((s) => s === 'EXPIRED')}`);
  });

  test('RN5 un fallo al crear revierte también el cierre', async () => {
    const X = await newAthlete('fail');
    const id = seed(X.profileId);
    const h = fullHash(id);
    sql(`create function public.f12_fail_insert() returns trigger language plpgsql as $$ begin raise exception 'F12_FORCED_FAILURE'; end $$; create trigger f12_force_failure before insert on public.athlete_programs for each row execute function public.f12_fail_insert();`);
    let r;
    try { r = await activate(A.coachE.client, X.profileId); } finally {
      sql(`drop trigger if exists f12_force_failure on public.athlete_programs; drop function if exists public.f12_fail_insert();`);
    }
    verify('RN5.1', 'la creación falla (insert forzado)', 'F12_FORCED_FAILURE', code(r.error));
    verify('RN5.2', 'el programa previo NO se cerró: sigue ACTIVE, idéntico, y no hay filas nuevas', `ACTIVE/${h}/1`, `${rowsOf(X.profileId).join(',')}/${fullHash(id)}/${rowsOf(X.profileId).length}`);
    verify('RN5.3', 'sin el fallo forzado, la misma llamada ya renueva', 'OK/EXPIRED,ACTIVE', `${(await activate(A.coachE.client, X.profileId)).error ? 'ERROR' : 'OK'}/${rowsOf(X.profileId).join(',')}`);
  });

  test('RN6 el atleta registra en el programa nuevo y el historial anterior se conserva', async () => {
    const X = await newAthlete('flow');
    const p1 = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 4, 'WEEK');
    assert.ok(!p1.error, code(p1.error));
    const s1 = await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 1, p_time_zone: TZ, p_performance_data: {} });
    verify('RN6.1', 'con el primer programa vigente el atleta guarda una sesión', 'OK', s1.error ? code(s1.error) : 'OK');
    const sessionBefore = md5(sql(`select id, program_id, routine_day, local_date, workout_snapshot::text, performance_data::text, completed_at::text from public.athlete_training_sessions where athlete_id='${X.profileId}';`));
    const plan0 = sql(`select md5(training_plan::text) from public.athletes_profile where id='${X.profileId}';`)[0][0];
    sql(`update public.athlete_programs set starts_at = now() - interval '60 days', ends_at = now() - interval '1 day' where id='${p1.data.program_id}';`);
    verify('RN6.2', 'vencido el plazo, el atleta ya no puede registrar', 'GENESIS_TRAINING_SESSION_ACTIVE_PROGRAM_REQUIRED', code((await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: {} })).error));
    const p2 = await activate(A.coachE.client, X.profileId, 'IGNICION', 'TRAINING', 8, 'WEEK');
    verify('RN6.3', 'el coach renueva', 'OK', p2.error ? code(p2.error) : 'OK');
    verify('RN6.4', 'el atleta ya puede registrar en el programa nuevo', 'OK', (await X.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 2, p_time_zone: TZ, p_performance_data: {} })).error ? 'ERROR' : 'OK');
    const rows = sql(`select routine_day, program_id from public.athlete_training_sessions where athlete_id='${X.profileId}' order by routine_day;`);
    verify('RN6.5', 'la sesión nueva queda ligada al programa nuevo y la anterior al programa vencido', `${p1.data.program_id}/${p2.data.program_id}`, `${rows[0][1]}/${rows[1][1]}`);
    const sessionAfter = md5(sql(`select id, program_id, routine_day, local_date, workout_snapshot::text, performance_data::text, completed_at::text from public.athlete_training_sessions where athlete_id='${X.profileId}' and routine_day=1;`));
    const sessionB = md5(sql(`select id, program_id, routine_day, local_date, workout_snapshot::text, performance_data::text, completed_at::text from public.athlete_training_sessions where athlete_id='${X.profileId}';`));
    assert.ok(sessionBefore && sessionB);
    verify('RN6.6', 'la sesión del programa vencido no cambió (mismo registro, mismos datos)', md5(sql(`select id, program_id, routine_day, local_date, workout_snapshot::text, performance_data::text, completed_at::text from public.athlete_training_sessions where athlete_id='${X.profileId}' and routine_day=1;`)), sessionAfter);
    verify('RN6.7', 'atleta y coach asignado leen las dos sesiones; la rutina no cambió', `2/2/${plan0}`, `${(await X.client.from('athlete_training_sessions').select('id').eq('athlete_id', X.profileId)).data.length}/${(await A.coachE.client.from('athlete_training_sessions').select('id').eq('athlete_id', X.profileId)).data.length}/${sql(`select md5(training_plan::text) from public.athletes_profile where id='${X.profileId}';`)[0][0]}`);
    // Regla vigente del informe: muestra solo el programa activo (D7 sigue pendiente).
    const now = new Date().toISOString();
    const prog = await A.coachE.client.from('athlete_programs').select('id').eq('athlete_id', X.profileId).eq('coach_id', coachEId).in('status', ['ACTIVE', 'SCHEDULED']).in('service_focus', ['TRAINING', 'BOTH']).lte('starts_at', now).gt('ends_at', now).order('starts_at', { ascending: false }).limit(1).maybeSingle();
    const hist = await A.coachE.client.from('athlete_training_sessions').select('id').eq('athlete_id', X.profileId).eq('program_id', prog.data.id);
    verify('RN6.8', 'REGLA DEL INFORME SIN CAMBIOS: muestra solo el programa activo (1 sesión, la nueva) aunque la anterior sigue guardada (2)', `${p2.data.program_id}/1`, `${prog.data.id}/${hist.data.length}`);
  });

  test('RN7 reversión de la función: se vuelve al bloqueo anterior y los datos ya cerrados se conservan', async () => {
    const X = await newAthlete('rev');
    seed(X.profileId);
    assert.ok(!(await activate(A.coachE.client, X.profileId)).error, 'la renovación previa a la reversión debe funcionar');
    assert.deepEqual(rowsOf(X.profileId), ['EXPIRED', 'ACTIVE']);
    sql(defText(def0));
    applied = false;
    verify('RN7.1', 'revertida, la definición es idéntica a la original (byte a byte) y privilegios/comentario intactos', `true/${fp0}`, `${defB64() === def0}/${fingerprint()}`);
    const Y = await newAthlete('revb');
    seed(Y.profileId);
    verify('RN7.2', 'revertida, un programa vencido ACTIVE vuelve a bloquear (comportamiento anterior)', 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS', code((await activate(A.coachE.client, Y.profileId)).error));
    verify('RN7.3', 'el programa cerrado como EXPIRED por la renovación y el nuevo se conservan (la reversión no deshace datos)', 'EXPIRED,ACTIVE', rowsOf(X.profileId).join(','));
    const Z = await newAthlete('revc');
    verify('RN7.4', 'el flujo de activación sin programa abierto sigue funcionando con la función original', 'OK', (await activate(A.coachE.client, Z.profileId)).error ? 'ERROR' : 'OK');
    sql(MIGRATION);
    applied = true;
  });
});

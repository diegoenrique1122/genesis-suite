// F4.3 / F4.4 (validación local) - de la rutina que recibe el atleta al historial guardado y su lectura por el coach.
// SOLO en genesis-a25, con cuentas ficticias. Reutiliza la RPC genesis_athlete_complete_training_session, la tabla
// athlete_training_sessions, el constructor de payload de Trainer Pro y el cálculo de progresión existentes. Documenta
// casos soportados y brechas. P-A: tras guardar la sesión parcial «histórica» (C1) con la RPC vigente, comprueba la brecha G5,
// aplica supabase/migrations/20261110120000_genesis_training_performance_required_fields_pa.sql SOLO en genesis-a25 y valida
// el resultado; al terminar REVIERTE la función a su definición previa (el laboratorio queda igual que el remoto).
// Restaura además sesiones, rutina y coach.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';
import { buildWorkoutPerformanceData, executionKey } from '../../../src/utils/workoutPerformanceData.js';
import { buildHistoricalProgressionRecommendations } from '../../../src/utils/TrainerProEngine.js';

const RUN = randomBytes(3).toString('hex');
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261110120000_genesis_training_performance_required_fields_pa.sql'), 'utf8');
const IMPL = "'private.genesis_athlete_complete_training_session_impl(integer,text,jsonb)'::regprocedure";
const fnDef = () => sql(`select encode(convert_to(pg_get_functiondef(${IMPL}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
let def0 = null; let paApplied = false; let h1 = null;
const sessionHash = (day) => md5(sql(`select routine_day, workout_snapshot::text, performance_data::text, completed_at::text, id from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=${day};`));
const P = (over = {}) => ({ schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 5 }] }], ...over });
let A; let athProfile; let coachEProfile; let coachE2Profile; let orig;
const TZ = 'America/Bogota';
const md5 = (v) => createHash('md5').update(JSON.stringify(v)).digest('hex').slice(0, 10);
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const ex = (name, sets, reps, rir) => ({ name, muscle: 'X', sets, reps, rir, restSets: '90s' });
const planOf = (days) => days.map((d) => ({ day: d, title: `Día ${d}`, exercises: [ex('Press de Banca', 4, '8-10', 2), ex('Remo con Barra', 3, '10', 2), ex('Peso Muerto', 3, '5', 1)] }));
const call = (client, day, perf) => client.rpc('genesis_athlete_complete_training_session', { p_routine_day: day, p_time_zone: TZ, p_performance_data: perf });
const code = (r) => (r.error?.message ?? '').match(/GENESIS_TRAINING_SESSION_[A-Z_]+/)?.[0] ?? (r.error ? r.error.message : 'OK');
const sessions = (client) => client.from('athlete_training_sessions').select('id,routine_day,workout_snapshot,performance_data,coach_id,completed_at').eq('athlete_id', athProfile).order('routine_day');
const rowsInDb = (day) => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=${day};`)[0][0]);

describe('F4.3/F4.4: rutina -> sesión parcial -> historial -> lectura del coach (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    ({ A } = await bootstrapLab({ run: `f43${RUN}`, probe: false }));
    athProfile = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    coachEProfile = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    coachE2Profile = sql(`select id from public.coaches_profile where user_id='${A.coachE2.id}';`)[0][0];
    orig = sql(`select coach_id, coalesce(routine_status,''), coalesce(md5(training_plan::text),'') from public.athletes_profile where id='${athProfile}';`)[0];
    def0 = fnDef();
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}';`);
    const plan = JSON.stringify(planOf([1, 2, 3, 4, 5, 6])).replace(/'/g, "''");
    sql(`update public.athletes_profile set training_plan='${plan}'::jsonb, routine_status='APPROVED' where id='${athProfile}';`);
  });
  after(() => {
    try {
      if (paApplied && def0) {
        sql(Buffer.from(def0, 'base64').toString('utf8'));
        paApplied = false;
        const same = fnDef() === def0;
        record('PA.rev', 'laboratorio revertido: la función vuelve a su definición previa (idéntica byte a byte)', 'true', String(same), same);
        console.log(`reversión de la migración P-A en el laboratorio: ${same ? 'definición idéntica a la inicial' : 'DISTINTA de la inicial'}`);
      }
    } catch (e) { console.log('reversión P-A:', e.message); }
    try {
      sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}';
        update public.athletes_profile set coach_id='${orig[0]}', routine_status=nullif('${orig[1]}',''), training_plan=null where id='${athProfile}';`);
    } catch (e) { console.log('restauración:', e.message); }
    console.log(`RESUMEN F4.3/F4.4 RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f43-${RUN}`)}`);
  });

  test('C1 sesión parcial armada con el constructor real de Trainer Pro y guardada por la RPC', async () => {
    const data = {
      [executionKey(1, 0, 1)]: { weight: '60', reps: '10', rir: '2' },
      [executionKey(1, 0, 2)]: { weight: '60', reps: '8', rir: '1' },
      [executionKey(1, 0, 3)]: { reps: '6' },
      [executionKey(1, 2, 1)]: { weight: '0', reps: '5' },
    };
    const plan = planOf([1]);
    const perf = buildWorkoutPerformanceData({ routineDay: 1, routine: plan[0], executionData: data, weightUnit: 'KG', schemaVersion: 1 });
    verify('C1a', 'el constructor omite lo no capturado: ejercicio 2 entero y serie 4 del ejercicio 1 no viajan', '2 ejercicios/ej0=3 series', `${perf.exercises.length} ejercicios/ej0=${perf.exercises[0].sets.length} series`);
    const r = await call(A.ath1.client, 1, perf);
    verify('C1b', 'la RPC acepta la sesión parcial', 'OK', code(r));
    const s = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 1);
    const pd = s.performance_data;
    verify('C1c', 'el historial conserva unidad única, nombre del ejercicio tomado del snapshot y solo lo registrado', 'KG/[0,2]/Press de Banca', `${pd.weight_unit}/[${pd.exercises.map((e) => e.exercise_index)}]/${pd.exercises[0].exercise_name}`);
    verify('C1d', 'serie con carga y RIR ausentes se guarda sin esas claves (dato ausente representable)', 'true', String(!('weight' in pd.exercises[0].sets[2]) && !('rir' in pd.exercises[0].sets[2])));
    verify('C1e', 'carga 0 explícita se conserva como 0 (distinta de ausente)', '0', String(pd.exercises[1].sets[0].weight));
    verify('C1f', 'el snapshot guarda la rutina completa de ese día (3 ejercicios, 4 series el primero)', '3/4', `${s.workout_snapshot.exercises.length}/${s.workout_snapshot.exercises[0].sets}`);
    // BRECHA G1: lo omitido a propósito y lo no registrado son indistinguibles (ambos ausentes).
    const absentSet4 = !pd.exercises[0].sets.some((x) => x.set_number === 4);
    const absentEx1 = !pd.exercises.some((x) => x.exercise_index === 1);
    verify('C1g', 'BRECHA G1: serie 4 y ejercicio 2 (omitidos o sin registrar) quedan idénticos: solo ausentes', 'true/true', `${absentSet4}/${absentEx1}`);
  });

  test('C1m P-A: brecha G5 antes de la migración, aplicación en genesis-a25 y sesión histórica intacta', async () => {
    assert.ok(def0 && !Buffer.from(fnDef(), 'base64').toString('utf8').includes("is distinct from 'number'"), 'la función del laboratorio ya tiene el cambio: revertir antes de repetir');
    const hist = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 1);
    h1 = sessionHash(1);
    // ANTES: campos obligatorios ausentes se aceptan; se limpia cada fila.
    const pre = [
      ['PA.pre.1', 'sin schema_version', { weight_unit: 'KG', exercises: [] }],
      ['PA.pre.2', 'sin exercises', { schema_version: 1, weight_unit: 'KG' }],
      ['PA.pre.3', 'serie sin set_number', P({ exercises: [{ exercise_index: 0, sets: [{ reps: 5 }] }] })],
      ['PA.pre.4', 'serie sin reps', P({ exercises: [{ exercise_index: 0, sets: [{ set_number: 1, weight: 40 }] }] })],
    ];
    for (const [id, desc, perf] of pre) {
      const r = await call(A.ath1.client, 2, perf);
      verify(id, `ANTES de la migración (${desc}): aceptado`, 'OK', code(r));
      sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=2;`);
    }
    const preIdx = await call(A.ath1.client, 2, P({ exercises: [{ sets: [{ set_number: 1, reps: 5 }] }] }));
    record('PA.pre.5', 'ANTES (informativo): ejercicio sin exercise_index', 'registrado', code(preIdx), true);
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=2;`);
    const aclQuery = `select has_function_privilege('authenticated', ${IMPL}, 'EXECUTE')::text, has_function_privilege('anon', ${IMPL}, 'EXECUTE')::text, md5(coalesce(obj_description(${IMPL}, 'pg_proc'), ''));`;
    const aclBefore = sql(aclQuery)[0].join('|');

    assertTarget();
    sql(MIGRATION);
    paApplied = true;
    const def1 = Buffer.from(fnDef(), 'base64').toString('utf8');
    verify('PA.apply.1', 'la migración cambió la definición de la RPC privada (solo en genesis-a25)', 'true', String(fnDef() !== def0 && def1.includes("is distinct from 'number'")));
    verify('PA.apply.2', 'privilegios y comentario de la función se conservan (CREATE OR REPLACE)', aclBefore, sql(aclQuery)[0].join('|'));
    verify('PA.apply.3', 'la sesión histórica guardada antes de la migración no cambió (misma fila, mismos datos)', h1, sessionHash(1));
    const read = (await sessions(A.coachE.client)).data.find((x) => x.routine_day === 1);
    const rec = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: planOf([1])[0].exercises, history: [read], weightUnit: 'KG' });
    verify('PA.apply.4', 'el histórico sigue legible por el coach asignado y alimenta la progresión', 'true/Press de Banca', `${md5(read.performance_data) === md5(hist.performance_data)}/${rec[0]?.exercise}`);
  });


  test('C2 contrato de la RPC: qué casos NO se pueden representar hoy', async () => {
    const base = (set, extra = {}) => ({ schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [set], ...extra }] });
    const cases = [
      ['C2a', 'omisión explícita {status:SKIPPED} en una serie', base({ set_number: 1, reps: 0, status: 'SKIPPED' }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
      ['C2b', 'omisión explícita {skipped:true}', base({ set_number: 1, reps: 0, skipped: true }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
      ['C2c', 'ejercicio omitido a propósito {skipped:true} en el ejercicio', base({ set_number: 1, reps: 5 }, { skipped: true }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID'],
      ['C2d', 'sustitución {substituted_for/exercise_name distinto}', base({ set_number: 1, reps: 5 }, { substituted_for: 'Press de Banca', exercise_name: 'Press con Mancuernas' }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID'],
      ['C2e', 'nota libre del atleta en la raíz', { schema_version: 1, weight_unit: 'KG', notes: 'dolor de hombro', exercises: [] }, 'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID'],
      ['C2f', 'unidad por serie (weight_unit dentro de la serie)', base({ set_number: 1, reps: 5, weight: 10, weight_unit: 'LB' }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
      ['C2g', 'unidad inválida', { schema_version: 1, weight_unit: 'STONE', exercises: [] }, 'GENESIS_TRAINING_SESSION_PERFORMANCE_WEIGHT_UNIT_INVALID'],
      ['C2i', 'carga fuera de rango (5001)', base({ set_number: 1, reps: 5, weight: 5001 }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
      ['C2j', 'RIR fuera de rango (11)', base({ set_number: 1, reps: 5, rir: 11 }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
      ['C2k', 'serie por encima de las prescritas (5 de 4)', base({ set_number: 5, reps: 5 }), 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID'],
    ];
    for (const [id, desc, perf, expected] of cases) {
      const r = await call(A.ath1.client, 2, perf);
      verify(id, `${desc} -> rechazada`, expected, code(r));
    }
    verify('C2l', 'ninguna llamada rechazada dejó una fila', '0', String(rowsInDb(2)));
  });

  test('C2m casos aceptados: ausencia de carga/RIR, reps 0, RIR decimal y sesión sin detalle', async () => {
    const ok1 = await call(A.ath1.client, 3, { schema_version: 1, weight_unit: 'LB', exercises: [{ exercise_index: 1, sets: [{ set_number: 1, reps: 0 }, { set_number: 2, reps: 8, weight: null, rir: 0.5 }] }] });
    verify('C2m.1', 'reps 0, carga nula y RIR 0.5 se aceptan; unidad LB se conserva', 'OK/LB', `${code(ok1)}/${ok1.data?.performance_data?.weight_unit}`);
    const s3 = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 3).performance_data;
    verify('C2m.2', 'lo nulo se normaliza como ausente (no hay claves weight/rir nulas)', 'false/true', `${'weight' in s3.exercises[0].sets[1]}/${s3.exercises[0].sets[1].rir === 0.5}`);
    const ok4 = await call(A.ath1.client, 4, {});
    const s4 = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 4);
    verify('C2m.3', 'BRECHA G2: {} marca el día como completado sin ningún detalle (indistinguible de "no registré nada")', 'OK/{}', `${code(ok4)}/${JSON.stringify(s4.performance_data)}`);
  });

  test('C2n P-A: campos obligatorios ausentes o null se rechazan con su código, sin crear filas ni tocar sesiones', async () => {
    const SCH = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SCHEMA_UNSUPPORTED';
    const INV = 'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
    const EXE = 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
    const SET = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
    const set = (o) => P({ exercises: [{ exercise_index: 0, sets: [o] }] });
    const cases = [
      ['C2n.1a', 'schema_version ausente', { weight_unit: 'KG', exercises: [] }, SCH],
      ['C2n.1b', 'schema_version null', P({ schema_version: null }), SCH],
      ['C2n.1c', 'schema_version "1" (texto)', P({ schema_version: '1' }), SCH],
      ['C2n.2a', 'exercises ausente', { schema_version: 1, weight_unit: 'KG' }, INV],
      ['C2n.2b', 'exercises null', P({ exercises: null }), INV],
      ['C2n.3a', 'exercise_index ausente', P({ exercises: [{ sets: [{ set_number: 1, reps: 5 }] }] }), EXE],
      ['C2n.3b', 'exercise_index null', P({ exercises: [{ exercise_index: null, sets: [{ set_number: 1, reps: 5 }] }] }), EXE],
      ['C2n.4a', 'set_number ausente', set({ reps: 5 }), SET],
      ['C2n.4b', 'set_number null', set({ set_number: null, reps: 5 }), SET],
      ['C2n.5a', 'reps ausente', set({ set_number: 1, weight: 40, rir: 2 }), SET],
      ['C2n.5b', 'reps null', set({ set_number: 1, reps: null, weight: 40 }), SET],
    ];
    for (const [id, desc, perf, expected] of cases) {
      const fresh = await call(A.ath1.client, 2, perf);
      const onExisting = await call(A.ath1.client, 1, perf);
      verify(id, `${desc}: día nuevo y día ya guardado -> ${expected.replace('GENESIS_TRAINING_SESSION_', '')}; 0 filas nuevas`, `${expected}/${expected}/0`, `${code(fresh)}/${code(onExisting)}/${rowsInDb(2)}`);
    }
    verify('C2n.6', 'ninguna llamada inválida modificó la sesión existente del día 1', h1, sessionHash(1));
    verify('C2n.7', 'tras todos los rechazos solo existen las 3 sesiones previas (días 1, 3 y 4): ningún payload inválido creó una fila', '3', String(Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${athProfile}';`)[0][0])));
  });

  test('C2o P-A: opcionales y ceros válidos siguen aceptándose; parcial y sin detalle sin cambios', async () => {
    const zero = await call(A.ath1.client, 5, P({ exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 0, weight: 0, rir: 0 }] }] }));
    const stored = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 5)?.performance_data?.exercises?.[0]?.sets?.[0];
    verify('C2o.1', 'exercise_index 0, reps 0, carga 0 y RIR 0 se aceptan y se conservan como 0', 'OK/0/0/0', `${code(zero)}/${stored?.reps}/${stored?.weight}/${stored?.rir}`);
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=5;`);
    const opt = await call(A.ath1.client, 5, P({ exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 8 }, { set_number: 2, reps: 6, weight: null, rir: null }] }] }));
    const s5 = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 5)?.performance_data?.exercises?.[0]?.sets;
    verify('C2o.2', 'weight y rir son opcionales (ausentes o null): se aceptan y se guardan sin esas claves', 'OK/false/false', `${code(opt)}/${'weight' in (s5?.[1] ?? {})}/${'rir' in (s5?.[1] ?? {})}`);
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=5;`);
    const empty = await call(A.ath1.client, 5, P({ exercises: [] }));
    verify('C2o.3', '«exercises: []» con schema_version y unidad sigue aceptado (sesión finalizada sin detalle)', 'OK', code(empty));
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=5;`);
    const noSets = await call(A.ath1.client, 5, P({ exercises: [{ exercise_index: 0 }] }));
    verify('C2o.4', 'FUERA DE ALCANCE (decisión pendiente): un ejercicio sin la clave «sets» se sigue aceptando', 'OK', code(noSets));
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=5;`);
    verify('C2o.5', 'limpieza: sin filas en el día 5', '0', String(rowsInDb(5)));
  });

  test('C3 editar la rutina después no altera lo prescrito ese día; la sesión guardada no se corrige', async () => {
    const before = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 1);
    const h0 = md5([before.workout_snapshot, before.performance_data]);
    const edited = planOf([1, 2, 3, 4, 5, 6]);
    edited[0].exercises[0] = ex('Press Inclinado', 5, '6-8', 3);
    const up = await A.coachE.client.from('athletes_profile').update({ training_plan: edited }).eq('id', athProfile).select('id');
    verify('C3a', 'el coach asignado edita la rutina del día 1 (nombre, series, RIR)', '1', String(up.data?.length ?? up.error?.message));
    const plan = sql(`select training_plan->0->'exercises'->0->>'name' from public.athletes_profile where id='${athProfile}';`)[0][0];
    const after = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 1);
    verify('C3b', 'la rutina vigente cambió, pero el historial sigue mostrando lo prescrito ese día (snapshot y ejecución idénticos)', 'Press Inclinado/Press de Banca/true', `${plan}/${after.workout_snapshot.exercises[0].name}/${md5([after.workout_snapshot, after.performance_data]) === h0}`);
    const again = await call(A.ath1.client, 1, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 99 }] }] });
    const afterRetry = (await sessions(A.ath1.client)).data.find((x) => x.routine_day === 1);
    verify('C3c', 'BRECHA G3: reenviar el día 1 el mismo día devuelve already_completed y NO sustituye lo guardado (no hay corrección)', 'OK/true/true', `${code(again)}/${again.data?.already_completed}/${md5([afterRetry.workout_snapshot, afterRetry.performance_data]) === h0}`);
    const w = await A.ath1.client.from('athlete_training_sessions').update({ performance_data: {} }).eq('id', before.id).select('id');
    const d = await A.ath1.client.from('athlete_training_sessions').delete().eq('id', before.id).select('id');
    const i = await A.ath1.client.from('athlete_training_sessions').insert({ program_id: sql(`select id from public.athlete_programs where athlete_id='${athProfile}'`)[0][0], athlete_id: athProfile, routine_day: 6, local_date: '2026-01-01', time_zone: TZ, workout_snapshot: {} }).select('id');
    verify('C3d', 'el atleta no puede editar, borrar ni insertar sesiones directamente', 'denegado/denegado/denegado', [w, d, i].map((x) => (x.error || !x.data?.length ? 'denegado' : 'PERMITIDO')).join('/'));
  });

  test('C4 quién puede leer la sesión en base de datos', async () => {
    const n = async (c) => { const r = await sessions(c); return r.error ? `error:${r.error.code}` : String(r.data.length); };
    const own = await n(A.ath1.client);
    verify('C4a', 'el atleta lee sus 3 sesiones (días 1, 3 y 4)', '3', own);
    verify('C4b', 'el coach asignado (coachE) las lee', '3', await n(A.coachE.client));
    verify('C4c', 'otro coach Elite sin relación (coachE2) no lee ninguna', '0', await n(A.coachE2.client));
    verify('C4d', 'coach de otro atleta (coachB) y otro atleta (ath2) no leen ninguna', '0/0', `${await n(A.coachB.client)}/${await n(A.ath2.client)}`);
    verify('C4e', 'el Super Admin las lee', '3', await n(A.sa.client));
    const cs = await A.coachE.client.from('athlete_training_sessions').update({ performance_data: {} }).eq('athlete_id', athProfile).select('id');
    verify('C4f', 'el coach asignado no puede modificar una sesión', 'denegado', cs.error || !cs.data?.length ? 'denegado' : 'PERMITIDO');
    const lab = await A.coachE2.client.rpc('genesis_athlete_complete_training_session', { p_routine_day: 5, p_time_zone: TZ, p_performance_data: {} });
    verify('C4g', 'un coach no puede registrar una sesión usando la RPC del atleta', 'GENESIS_TRAINING_SESSION_ATHLETE_NOT_FOUND', code(lab));
    // Las dos consultas que hace listTrainingHistory, ejecutadas con la sesión del coach asignado.
    const now = new Date().toISOString();
    const prog = await A.coachE.client.from('athlete_programs').select('id').eq('athlete_id', athProfile).eq('coach_id', coachEProfile).in('status', ['ACTIVE', 'SCHEDULED']).in('service_focus', ['TRAINING', 'BOTH']).lte('starts_at', now).gt('ends_at', now).limit(1).maybeSingle();
    const hist = prog.data ? await A.coachE.client.from('athlete_training_sessions').select('id,workout_snapshot,performance_data').eq('athlete_id', athProfile).eq('program_id', prog.data.id) : { data: [] };
    verify('C4h', 'las consultas del servicio de historial funcionan con la sesión del coach (la lectura está permitida en BD)', '1/3', `${prog.data ? 1 : 0}/${hist.data.length}`);
    // Cambio de coach: la política usa la asignación vigente, no sessions.coach_id.
    try {
      sql(`update public.athletes_profile set coach_id='${coachE2Profile}' where id='${athProfile}';`);
      verify('C4i', 'tras reasignar al atleta: el coach saliente pierde la lectura y el entrante la gana (aunque sessions.coach_id guarda al coach original)', '0/3', `${await n(A.coachE.client)}/${await n(A.coachE2.client)}`);
      verify('C4j', 'sessions.coach_id sigue siendo el coach de la fecha de la sesión', coachEProfile, sql(`select distinct coach_id from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=1;`)[0][0]);
    } finally {
      sql(`update public.athletes_profile set coach_id='${coachEProfile}' where id='${athProfile}';`);
    }
  });

  test('C5 progresión y pantalla del coach: qué consume el cálculo y qué se ve en la interfaz', async () => {
    const hist = (await sessions(A.ath1.client)).data;
    const original = planOf([1])[0].exercises;
    const rec = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: original, history: hist, weightUnit: 'KG' });
    verify('C5a', 'la progresión usa la última serie con carga>0, reps y RIR completos (serie 2) e ignora la serie 3 sin carga/RIR y la carga 0', 'Press de Banca/2/60/1', `${rec.map((x) => x.exercise)}/${rec[0]?.sourceSetNumber}/${rec[0]?.actualWeight}/${rec[0]?.actualRIR}`);
    verify('C5b', 'solo se recomienda para 1 de 3 ejercicios (Remo omitido y Peso Muerto con carga 0 quedan fuera, sin aviso)', '1', String(rec.length));
    verify('C5c', 'con la unidad contraria (LB) no hay referencia: no se convierte entre unidades', '0', String(buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: original, history: hist, weightUnit: 'LB' }).length));
    const editedEx = [ex('Press Inclinado', 5, '6-8', 3), ...original.slice(1)];
    verify('C5d', 'si la rutina vigente renombra el ejercicio, la progresión no cruza con la sesión anterior (compara por nombre del snapshot)', '0', String(buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: editedEx, history: hist, weightUnit: 'KG' }).length));
    verify('C5e', 'la recomendación depende del RIR objetivo de la rutina VIGENTE (cambia si el coach lo edita), no del snapshot de esa sesión', 'DISMINUIR_PESO/AUMENTAR_PESO', `${rec[0].action}/${buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: [ex('Press de Banca', 4, '8', -1)], history: hist, weightUnit: 'KG' })[0]?.action ?? 'ninguna'}`);
    // Pantallas del coach: solo AppTrainerPro (vista del atleta) consume el historial.
    const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const files = walk(resolve(REPO, 'src')).filter((f) => /\.(jsx?|mjs)$/.test(f));
    const users = files.filter((f) => /athlete_training_sessions|listTrainingHistory/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(REPO.length + 1).replace(/\\/g, '/')).sort();
    const ficha = readFileSync(resolve(REPO, 'src/pages/ClientProfile.jsx'), 'utf8');
    verify('C5f', 'G4 CERRADA por P-C: la ficha del coach monta TrainingExecutionReport, que lee por listTrainingHistory (mismo servicio, mismos permisos)', 'true/true/true', `${/import TrainingExecutionReport/.test(ficha)}/${/<TrainingExecutionReport /.test(ficha)}/${users.includes('src/components/TrainingExecutionReport.jsx')}`);
    const jsx = readFileSync(resolve(REPO, 'src/pages/AppTrainerPro.jsx'), 'utf8');
    verify('C5g', 'REGRESION corregida en la pantalla: los campos de serie usan ?? (un 0 capturado no se muestra vacio) y no queda || vacio sobre setData', '3/0', `${(jsx.match(/value=\{setData\.(weight|reps|rir) \?\? ''\}/g) || []).length}/${(jsx.match(/value=\{setData\.\w+ \|\| ''\}/g) || []).length}`);
  });

  test('C6 alcance del historial: el servicio solo ve el programa de entrenamiento activo; la base permite más', async () => {
    const n0 = (await sessions(A.coachE.client)).data.length;
    const pid = sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
      values ('${athProfile}', '${coachEProfile}', 'ELITE', 'BOTH', 'EXPIRED', 4, 'WEEK', now() - interval '120 days', now() - interval '90 days') returning id;`)[0][0];
    try {
      sql(`insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
        values ('${pid}', '${athProfile}', '${coachEProfile}', 1, '2026-07-20', '${TZ}', '{"day":1,"title":"Programa anterior","exercises":[]}'::jsonb, '{}'::jsonb, now() - interval '100 days');`);
      const direct = (await sessions(A.coachE.client)).data.length;
      const now = new Date().toISOString();
      const prog = await A.coachE.client.from('athlete_programs').select('id').eq('athlete_id', athProfile).eq('coach_id', coachEProfile).in('status', ['ACTIVE', 'SCHEDULED']).in('service_focus', ['TRAINING', 'BOTH']).lte('starts_at', now).gt('ends_at', now).order('starts_at', { ascending: false }).limit(1).maybeSingle();
      const viaService = prog.data ? (await A.coachE.client.from('athlete_training_sessions').select('id').eq('athlete_id', athProfile).eq('program_id', prog.data.id)).data.length : 0;
      verify('C6a', 'el coach asignado puede leer en BD la sesión de un programa ya vencido (permiso vigente), pero la consulta del servicio (programa activo) no la incluye', `${n0 + 1}/${n0}`, `${direct}/${viaService}`);
    } finally {
      sql(`delete from public.athlete_training_sessions where program_id='${pid}'; delete from public.athlete_programs where id='${pid}';`);
    }
  });
});

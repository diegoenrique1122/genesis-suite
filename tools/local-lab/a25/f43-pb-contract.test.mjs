// P-B (primera entrega): schema_version 2 en la RPC de cierre de sesión de entrenamiento, validado SOLO en genesis-a25.
// Aplica P-A y después P-B (en ese orden; la coexistencia de F5 no es requisito), prueba el contrato v2 y la compatibilidad v1,
// comprueba la reversión de la RPC y la lectura de una sesión v2 ya guardada con el lector ANTERIOR (código del commit
// d102689), y al terminar deja la función como estaba (definición idéntica byte a byte). Cuentas ficticias.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';
import { MIGRATION_PB, aclFingerprint, applyPA, applyPB, fnDefB64, fnText, restoreDefinition } from './pb-lab.mjs';
import { buildWorkoutPerformanceData, executionKey } from '../../../src/utils/workoutPerformanceData.js';
import { buildSessionReport } from '../../../src/utils/trainingExecutionReport.js';
import { buildHistoricalProgressionRecommendations } from '../../../src/utils/TrainerProEngine.js';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/Bogota';
let A; let athProfile; let def0; let defPA; let defPB; let acl0; let applied = false; let hHist; let recHist;
const md5 = (v) => createHash('md5').update(JSON.stringify(v)).digest('hex').slice(0, 10);
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const ex = (name, sets, rir = 2) => ({ name, muscle: 'X', sets, reps: '8-10', rir, restSets: '90s' });
const planOf = (days) => days.map((d) => ({ day: d, title: `Día ${d}`, exercises: [ex('Press de Banca', 4), ex('Remo con Barra', 3), ex('Peso Muerto', 3, 1)] }));
const call = (client, day, perf) => client.rpc('genesis_athlete_complete_training_session', { p_routine_day: day, p_time_zone: TZ, p_performance_data: perf });
const code = (r) => (r.error?.message ?? '').match(/GENESIS_TRAINING_SESSION_[A-Z_]+/)?.[0] ?? (r.error ? r.error.message : 'OK');
const short = (c) => c.replace('GENESIS_TRAINING_SESSION_', '');
const sessions = (client) => client.from('athlete_training_sessions').select('id,routine_day,workout_snapshot,performance_data,coach_id,completed_at').eq('athlete_id', athProfile).order('routine_day');
const row = async (day, client = A.ath1.client) => (await sessions(client)).data.find((x) => x.routine_day === day);
const rowsInDb = (day) => Number(sql(`select count(*) from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=${day};`)[0][0]);
const wipe = (...days) => sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day in (${days.join(',')});`);
const dbHash = (day) => md5(sql(`select routine_day, workout_snapshot::text, performance_data::text, completed_at::text, id from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=${day};`));
const k = (day, e, s) => executionKey(day, e, s);
const routineOf = (day) => planOf([day])[0];
const v2 = (day, data) => buildWorkoutPerformanceData({ routineDay: day, routine: routineOf(day), executionData: data, weightUnit: 'KG', schemaVersion: 2 });
const SCH = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SCHEMA_UNSUPPORTED';
const INV = 'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
const EXE = 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
const SET = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
const WUN = 'GENESIS_TRAINING_SESSION_PERFORMANCE_WEIGHT_UNIT_INVALID';
const DUPE = 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_DUPLICATE';
const DUPS = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_DUPLICATE';
const P2 = (exercises, over = {}) => ({ schema_version: 2, weight_unit: 'KG', exercises, ...over });
const S = (set_number, status, extra = {}) => ({ set_number, status, ...extra });

// Lector ANTERIOR: el código de d102689 (informe y progresión previos a P-B), cargado desde Git a un directorio temporal.
const loadOldReader = async () => {
  const dir = resolve(REPO, '.lab/a25/old-reader');
  mkdirSync(dir, { recursive: true });
  for (const [src, dst] of [['src/utils/trainingExecutionReport.js', 'oldReport.mjs'], ['src/utils/TrainerProEngine.js', 'oldEngine.mjs']]) {
    writeFileSync(resolve(dir, dst), execFileSync('git', ['show', `d102689:${src}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
  }
  return { report: await import(pathToFileURL(resolve(dir, 'oldReport.mjs')).href), engine: await import(pathToFileURL(resolve(dir, 'oldEngine.mjs')).href) };
};

describe('P-B (primera entrega): schema_version 2 en la RPC y lectura de ambos formatos (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    ({ A } = await bootstrapLab({ run: `pb${RUN}`, probe: false }));
    athProfile = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}';`);
    sql(`update public.athletes_profile set training_plan='${JSON.stringify(planOf([1, 2, 3, 4, 5, 6])).replace(/'/g, "''")}'::jsonb, routine_status='APPROVED' where id='${athProfile}';`);
    def0 = fnDefB64();
    acl0 = aclFingerprint();
  });
  after(() => {
    try {
      if (applied) {
        restoreDefinition(def0);
        applied = false;
        const same = fnDefB64() === def0;
        record('PB.rev.lab', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(same), same);
        console.log(`restauración de la RPC en el laboratorio: ${same ? 'definición idéntica a la inicial' : 'DISTINTA de la inicial'}`);
      }
    } catch (e) { console.log('restauración:', e.message); }
    try {
      sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}'; update public.athletes_profile set routine_status=null, training_plan=null where id='${athProfile}';`);
    } catch (e) { console.log('limpieza:', e.message); }
    console.log(`RESUMEN P-B CONTRATO RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`pb-contract-${RUN}`)}`);
  });

  test('D1 histórico v1 guardado con la RPC original; P-B no puede aplicarse antes que P-A', async () => {
    const perf = buildWorkoutPerformanceData({ routineDay: 1, routine: routineOf(1), executionData: { [k(1, 0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(1, 0, 3)]: { reps: '6' } }, weightUnit: 'KG', schemaVersion: 1 });
    verify('D1.1', 'la RPC original guarda un histórico v1 parcial', 'OK', code(await call(A.ath1.client, 1, perf)));
    hHist = dbHash(1);
    recHist = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: planOf([1])[0].exercises, history: [await row(1)], weightUnit: 'KG' });
    verify('D1.2', 'el histórico v1 alimenta la progresión antes de P-B (línea base)', '1', String(recHist.length));
    let err = '';
    try { applyPB(); } catch (e) { err = e.message; }
    verify('D1.3', 'aplicar P-B sin P-A falla con su guarda y no cambia nada', 'true/true', `${/GENESIS_PB_REQUIRES_PA_PRIVATE_IMPLEMENTATION/.test(err)}/${fnDefB64() === def0}`);
  });

  test('D2 aplicación en orden (P-A y luego P-B) y comprobación de la definición de la RPC', async () => {
    applyPA(); applied = true;
    defPA = fnDefB64();
    applyPB();
    defPB = fnDefB64();
    const t = fnText(defPB);
    verify('D2.1', 'la definición final contiene lo de P-A (campos obligatorios) y lo de P-B (formato 2 y estado por serie)', 'true/true/true', `${t.includes("is distinct from 'array'")}/${t.includes('v_schema_version')}/${t.includes("'SKIPPED'")}`);
    verify('D2.2', 'misma firma, SECURITY DEFINER y search_path vacío', 'true/true', `${/SECURITY DEFINER/.test(t)}/${/SET search_path TO ''/.test(t)}`);
    verify('D2.3', 'propietario, privilegios de ejecución y comentario se conservan (CREATE OR REPLACE)', acl0, aclFingerprint());
    verify('D2.4', 'P-B cambió la definición respecto de P-A, que a su vez cambió la original', 'true/true', `${defPB !== defPA}/${defPA !== def0}`);
    verify('D2.5', 'las sesiones v1 ya guardadas no cambiaron al aplicar las dos migraciones', hHist, dbHash(1));
    assert.ok(MIGRATION_PB.includes('GENESIS_PB_REQUIRES_PA'), 'la migración declara su dependencia de P-A');
  });

  test('PB1 sesión parcial v2 con omisión explícita, serie sin registro y ceros (payload del constructor real)', async () => {
    const data = {
      [k(2, 0, 1)]: { weight: '60', reps: '8', rir: '1' },
      [k(2, 0, 2)]: { weight: '', reps: '', rir: '', skipped: true },
      [k(2, 2, 1)]: { weight: '0', reps: '0', rir: '0' },
      [k(2, 2, 2)]: { reps: '5' },
    };
    const perf = v2(2, data);
    verify('PB1.1', 'la RPC acepta el payload v2', 'OK', code(await call(A.ath1.client, 2, perf)));
    const pd = (await row(2)).performance_data;
    verify('PB1.2', 'se guarda schema_version 2, unidad única y solo los ejercicios con acciones (0 y 2)', '2/KG/[0,2]', `${pd.schema_version}/${pd.weight_unit}/[${pd.exercises.map((e) => e.exercise_index)}]`);
    verify('PB1.3', 'serie 1 completada, serie 2 omitida; las series 3 y 4 sin registro no existen en lo guardado', 'COMPLETED:60/SKIPPED/2', `${pd.exercises[0].sets[0].status}:${pd.exercises[0].sets[0].weight}/${pd.exercises[0].sets[1].status}/${pd.exercises[0].sets.length}`);
    verify('PB1.4', 'la serie omitida no guarda reps, weight ni rir', 'false/false/false', `${'reps' in pd.exercises[0].sets[1]}/${'weight' in pd.exercises[0].sets[1]}/${'rir' in pd.exercises[0].sets[1]}`);
    verify('PB1.5', 'los ceros se conservan como 0 con estado COMPLETED; carga y RIR ausentes no se inventan', '0/0/0/COMPLETED/false', `${pd.exercises[1].sets[0].weight}/${pd.exercises[1].sets[0].reps}/${pd.exercises[1].sets[0].rir}/${pd.exercises[1].sets[0].status}/${'weight' in pd.exercises[1].sets[1]}`);
    verify('PB1.6', 'el nombre del ejercicio lo pone el servidor desde el snapshot', 'Press de Banca/Peso Muerto', `${pd.exercises[0].exercise_name}/${pd.exercises[1].exercise_name}`);
    const rep = buildSessionReport(await row(2, A.coachE.client));
    verify('PB1.7', 'el coach asignado lee la sesión y el informe distingue completada/omitida/sin registro', 'V2/COMPLETED,SKIPPED,UNRECORDED,UNRECORDED', `${rep.format}/${rep.exercises[0].sets.map((s) => s.state)}`);
    const recs = buildHistoricalProgressionRecommendations({ routineDay: 2, exercises: planOf([2])[0].exercises, history: [await row(2)], weightUnit: 'KG' });
    verify('PB1.8', 'la progresión usa la serie completada y deja fuera la omitida y las sin registro (el cero no cuenta: carga 0)', 'Press de Banca/1/1', `${recs.map((r) => r.exercise)}/${recs[0]?.sourceSetNumber}/${recs.length}`);
  });

  test('PB2 solo omitidas; sets [] ; sesión sin detalle (exercises []) y su confirmación explícita', async () => {
    const onlySkipped = v2(3, { [k(3, 1, 1)]: { skipped: true }, [k(3, 1, 2)]: { skipped: true } });
    verify('PB2.1', 'solo series omitidas: se acepta y se conserva como acciones registradas', 'OK/SKIPPED,SKIPPED', `${code(await call(A.ath1.client, 3, onlySkipped))}/${(await row(3)).performance_data.exercises[0].sets.map((s) => s.status)}`);
    const rep = buildSessionReport(await row(3));
    const none = buildHistoricalProgressionRecommendations({ routineDay: 3, exercises: planOf([3])[0].exercises, history: [await row(3)], weightUnit: 'KG' });
    verify('PB2.2', 'el informe lo muestra con detalle (omitidas) y la progresión lo deja fuera', 'DETAIL/0', `${rep.status}/${none.length}`);
    const empty = v2(4, {});
    verify('PB2.3', 'el constructor emite exercises [] cuando no hay acciones y la RPC lo guarda como sesión sin detalle', 'OK/2/[]', `${code(await call(A.ath1.client, 4, empty))}/${(await row(4)).performance_data.schema_version}/${JSON.stringify((await row(4)).performance_data.exercises)}`);
    const nd = buildSessionReport(await row(4));
    const ndRec = buildHistoricalProgressionRecommendations({ routineDay: 4, exercises: planOf([4])[0].exercises, history: [await row(4)], weightUnit: 'KG' });
    verify('PB2.4', 'el informe dice «sin detalle» y la progresión no usa la sesión', 'NO_DETAIL/0', `${nd.status}/${ndRec.length}`);
    verify('PB2.5', '«sets: []» en un ejercicio v2 se acepta (ausencia de series registradas)', 'OK', code(await call(A.ath1.client, 5, P2([{ exercise_index: 0, sets: [] }]))));
    verify('PB2.6', 'esa sesión se lee como sin detalle', 'NO_DETAIL', buildSessionReport(await row(5)).status);
    wipe(5);
  });

  test('PB3 rechazos del formato 2: sin filas nuevas y sin tocar sesiones existentes', async () => {
    const full = (sets, extraEx = {}) => P2([{ exercise_index: 0, sets, ...extraEx }]);
    const cases = [
      ['PB3.a', 'COMPLETED sin reps', full([S(1, 'COMPLETED', { weight: 40 })]), SET],
      ['PB3.b', 'COMPLETED con reps null', full([S(1, 'COMPLETED', { reps: null })]), SET],
      ['PB3.c', 'SKIPPED con reps', full([S(1, 'SKIPPED', { reps: 5 })]), SET],
      ['PB3.d', 'SKIPPED con weight', full([S(1, 'SKIPPED', { weight: 10 })]), SET],
      ['PB3.e', 'SKIPPED con rir', full([S(1, 'SKIPPED', { rir: 2 })]), SET],
      ['PB3.f', 'serie sin status', full([{ set_number: 1, reps: 5 }]), SET],
      ['PB3.g', 'status desconocido', full([S(1, 'DONE', { reps: 5 })]), SET],
      ['PB3.h', 'status que no es texto', full([S(1, 7, { reps: 5 })]), SET],
      ['PB3.i', 'status null', full([S(1, null, { reps: 5 })]), SET],
      ['PB3.j', 'ejercicio sin la clave sets', P2([{ exercise_index: 0 }]), EXE],
      ['PB3.k', 'sets null', P2([{ exercise_index: 0, sets: null }]), EXE],
      ['PB3.l', 'sets que no es arreglo', P2([{ exercise_index: 0, sets: {} }]), EXE],
      ['PB3.m', 'exercise_index repetido', P2([{ exercise_index: 0, sets: [S(1, 'COMPLETED', { reps: 5 })] }, { exercise_index: 0, sets: [S(1, 'COMPLETED', { reps: 5 })] }]), DUPE],
      ['PB3.n', 'set_number repetido', full([S(1, 'COMPLETED', { reps: 5 }), S(1, 'SKIPPED')]), DUPS],
      ['PB3.o', 'set_number 0', full([S(0, 'SKIPPED')]), SET],
      ['PB3.p', 'set_number mayor que las series prescritas (5 de 4)', full([S(5, 'SKIPPED')]), SET],
      ['PB3.q', 'sustitución (fuera de esta entrega)', full([S(1, 'COMPLETED', { reps: 5 })], { substitution: { executed_name: 'Otro' } }), EXE],
      ['PB3.r', 'schema_version 3', P2([], { schema_version: 3 }), SCH],
      ['PB3.s', 'schema_version ausente', { weight_unit: 'KG', exercises: [] }, SCH],
      ['PB3.t', 'weight_unit ausente', { schema_version: 2, exercises: [] }, WUN],
      ['PB3.u', 'exercises ausente', { schema_version: 2, weight_unit: 'KG' }, INV],
      ['PB3.v', 'carga fuera de rango (5001)', full([S(1, 'COMPLETED', { reps: 5, weight: 5001 })]), SET],
      ['PB3.w', 'nota libre en la raíz', P2([], { notes: 'x' }), INV],
    ];
    const hExisting = dbHash(2);
    for (const [id, desc, perf, expected] of cases) {
      const fresh = await call(A.ath1.client, 6, perf);
      const onExisting = await call(A.ath1.client, 2, perf);
      verify(id, `${desc} -> ${short(expected)} (día nuevo y día ya guardado), 0 filas nuevas`, `${expected}/${expected}/0`, `${code(fresh)}/${code(onExisting)}/${rowsInDb(6)}`);
    }
    verify('PB3.x', 'ningún rechazo modificó la sesión existente', hExisting, dbHash(2));
    verify('PB3.y', 'v1 con la clave status se rechaza (el estado por serie es solo del formato 2)', SET, code(await call(A.ath1.client, 6, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, status: 'COMPLETED', reps: 5 }] }] })));
  });

  test('PB4 compatibilidad v1 tras P-B: P-A sigue vigente y los históricos no cambian', async () => {
    const v1 = (day) => buildWorkoutPerformanceData({ routineDay: day, routine: routineOf(day), executionData: { [k(day, 0, 1)]: { weight: '50', reps: '9', rir: '2' } }, weightUnit: 'KG', schemaVersion: 1 });
    verify('PB4.1', 'una sesión v1 válida se sigue aceptando y se guarda como v1 (sin status)', 'OK/1/false', `${code(await call(A.ath1.client, 6, v1(6)))}/${(await row(6)).performance_data.schema_version}/${'status' in (await row(6)).performance_data.exercises[0].sets[0]}`);
    wipe(6);
    verify('PB4.2', 'v1 con serie sin reps sigue rechazada (P-A)', SET, code(await call(A.ath1.client, 6, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, weight: 40 }] }] })));
    verify('PB4.3', 'v1 con ejercicio sin «sets» conserva el comportamiento actual (aceptado; no se endurece v1)', 'OK', code(await call(A.ath1.client, 6, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0 }] })));
    wipe(6);
    verify('PB4.4', '{} sigue aceptado como sesión finalizada sin detalle (formato anterior)', 'OK/{}', `${code(await call(A.ath1.client, 6, {}))}/${JSON.stringify((await row(6)).performance_data)}`);
    wipe(6);
    verify('PB4.5', 'el histórico v1 guardado con la RPC original no cambió', hHist, dbHash(1));
    const histRow = await row(1, A.coachE.client);
    const rep = buildSessionReport(histRow);
    verify('PB4.6', 'el informe lee el histórico v1: formato V1, completada y sin registro (sin inferir omisiones)', 'V1/COMPLETED,UNRECORDED,COMPLETED,UNRECORDED', `${rep.format}/${rep.exercises[0].sets.map((s) => s.state)}`);
    const recNow = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: planOf([1])[0].exercises, history: [histRow], weightUnit: 'KG' });
    verify('PB4.7', 'la progresión devuelve exactamente las mismas recomendaciones que antes de P-B', md5(recHist), md5(recNow));
    const mixed = buildHistoricalProgressionRecommendations({ routineDay: 1, exercises: planOf([1])[0].exercises, history: [histRow, await row(2)], weightUnit: 'KG' });
    verify('PB4.8', 'v1 y v2 conviven en el mismo historial sin errores', '1', String(mixed.length >= 1 ? 1 : 0));
  });

  test('PB5 reversión de la RPC (P-B -> P-A) y lectura de una sesión v2 ya guardada', async () => {
    const stored = await row(2);
    const hStored = dbHash(2);
    restoreDefinition(defPA);
    verify('PB5.1', 'tras revertir P-B la definición es idéntica a la de P-A (byte a byte)', 'true', String(fnDefB64() === defPA));
    verify('PB5.2', 'privilegios y comentario siguen idénticos tras revertir', acl0, aclFingerprint());
    verify('PB5.3', 'la RPC revertida rechaza el formato 2 (no guarda nada) y sigue aceptando v1', `${SCH}/OK`, `${code(await call(A.ath1.client, 6, v2(6, { [k(6, 0, 1)]: { reps: '5' } })))}/${code(await call(A.ath1.client, 5, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 5 }] }] }))}`);
    wipe(5);
    verify('PB5.4', 'la sesión v2 ya guardada no cambia con la reversión y sigue siendo legible por atleta y coach (SELECT)', 'true/true/true', `${dbHash(2) === hStored}/${(await row(2)) !== undefined}/${(await row(2, A.coachE.client)) !== undefined}`);
    // Lector ANTERIOR (d102689) sobre una sesión v2 guardada.
    const old = await loadOldReader();
    const oldRep = old.report.buildSessionReport(stored);
    const oldSets = oldRep.exercises[0].sets;
    verify('PB5.5', 'lector anterior: no falla; la serie completada se muestra con sus valores', 'DETAIL/RECORDED:60', `${oldRep.status}/${oldSets[0].reps.state === 'RECORDED' ? 'RECORDED' : 'ABSENT'}:${oldSets[0].weight.value}`);
    verify('PB5.6', 'lector anterior: la serie OMITIDA se ve como «Sin registro» (pierde la distinción, no inventa valores)', 'ABSENT/ABSENT/ABSENT', `${oldSets[1].weight.state}/${oldSets[1].reps.state}/${oldSets[1].rir.state}`);
    const oldRecs = old.engine.buildHistoricalProgressionRecommendations({ routineDay: 2, exercises: planOf([2])[0].exercises, history: [stored], weightUnit: 'KG' });
    const newRecs = buildHistoricalProgressionRecommendations({ routineDay: 2, exercises: planOf([2])[0].exercises, history: [stored], weightUnit: 'KG' });
    verify('PB5.7', 'progresión anterior sobre v2: mismas recomendaciones que la nueva (las omitidas no tienen carga/reps/RIR y ya quedaban fuera)', md5(newRecs), md5(oldRecs));
    const oldOnlySkipped = old.engine.buildHistoricalProgressionRecommendations({ routineDay: 3, exercises: planOf([3])[0].exercises, history: [await row(3)], weightUnit: 'KG' });
    verify('PB5.8', 'progresión anterior con una sesión solo de omitidas o sin detalle: 0 recomendaciones', '0/0', `${oldOnlySkipped.length}/${old.engine.buildHistoricalProgressionRecommendations({ routineDay: 4, exercises: planOf([4])[0].exercises, history: [await row(4)], weightUnit: 'KG' }).length}`);
    // Se vuelve a P-B para dejar el estado coherente y comprobar que reaplicarla es idempotente.
    applyPB();
    verify('PB5.9', 'reaplicar P-B tras la reversión deja la definición idéntica a la primera aplicación', 'true', String(fnDefB64() === defPB));
    verify('PB5.10', 'tras reaplicarla, la sesión v2 guardada sigue sin cambios y el formato 2 vuelve a aceptarse', 'true/OK', `${dbHash(2) === hStored}/${code(await call(A.ath1.client, 6, v2(6, { [k(6, 0, 1)]: { reps: '5' } })))}`);
    wipe(6);
  });
});

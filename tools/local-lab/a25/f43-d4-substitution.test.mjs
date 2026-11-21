// D4 (sustitución de ejercicio, formato 2) validado SOLO en genesis-a25 con cuentas ficticias. Aplica P-A, P-B y D4 en orden,
// prueba la validación del servidor, la lectura del coach (ambos nombres y datos ejecutados), la ausencia de efecto en la progresión
// del ejercicio original, el rechazo de nombres inválidos y los históricos v1 y v2 con omisiones; después revierte la RPC (D4 -> P-B)
// y comprueba cómo se muestra una sustitución ya guardada con el lector nuevo y con el ANTERIOR (código del commit cf71fe2).
// Al terminar restaura la función a su definición inicial (idéntica byte a byte).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { bootstrapLab } from './bootstrap.mjs';
import { aclFingerprint, applyD4, applyPA, applyPB, fnDefB64, fnText, restoreDefinition } from './pb-lab.mjs';
import { buildWorkoutPerformanceData, executionKey, substitutionKey } from '../../../src/utils/workoutPerformanceData.js';
import { buildSessionReport } from '../../../src/utils/trainingExecutionReport.js';
import { buildHistoricalProgressionRecommendations } from '../../../src/utils/TrainerProEngine.js';

const RUN = randomBytes(3).toString('hex');
const TZ = 'America/Bogota';
let A; let athProfile; let def0; let defPA; let defPB; let defD4; let acl0; let applied = false; let hHist; let hOmit; let recBaseline;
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
const SUBX = 'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
const EXE = 'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
const P2 = (exercises) => ({ schema_version: 2, weight_unit: 'KG', exercises });
const entry = (substitution, sets = [{ set_number: 1, status: 'COMPLETED', reps: 5 }]) => ({ exercise_index: 1, ...(substitution === undefined ? {} : { substitution }), sets });

// Lector ANTERIOR a D4: el código del commit cf71fe2, cargado desde Git a un directorio temporal.
const loadPreD4Reader = async () => {
  const dir = resolve(REPO, '.lab/a25/pre-d4-reader');
  mkdirSync(dir, { recursive: true });
  for (const [src, dst] of [['src/utils/trainingExecutionReport.js', 'oldReport.mjs'], ['src/utils/TrainerProEngine.js', 'oldEngine.mjs']]) {
    writeFileSync(resolve(dir, dst), execFileSync('git', ['show', `cf71fe2:${src}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
  }
  return { report: await import(pathToFileURL(resolve(dir, 'oldReport.mjs')).href), engine: await import(pathToFileURL(resolve(dir, 'oldEngine.mjs')).href) };
};

describe('D4: sustitución de ejercicio en el formato 2 (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    ({ A } = await bootstrapLab({ run: `d4${RUN}`, probe: false }));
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
        record('D4.rev.lab', 'laboratorio restaurado: la función vuelve a su definición inicial (idéntica byte a byte)', 'true', String(same), same);
        console.log(`restauración de la RPC en el laboratorio: ${same ? 'definición idéntica a la inicial' : 'DISTINTA de la inicial'}`);
      }
    } catch (e) { console.log('restauración:', e.message); }
    try { sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}'; update public.athletes_profile set routine_status=null, training_plan=null where id='${athProfile}';`); } catch (e) { console.log('limpieza:', e.message); }
    console.log(`RESUMEN D4 SUSTITUCIÓN RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`d4-substitution-${RUN}`)}`);
  });

  test('S0 histórico v1 (RPC original) y sesión v2 con omisiones (P-B); D4 exige P-B', async () => {
    const v1 = buildWorkoutPerformanceData({ routineDay: 1, routine: routineOf(1), executionData: { [k(1, 0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(1, 0, 3)]: { reps: '6' } }, weightUnit: 'KG', schemaVersion: 1 });
    verify('S0.1', 'la RPC original guarda un histórico v1', 'OK', code(await call(A.ath1.client, 1, v1)));
    hHist = dbHash(1);
    applyPA(); applied = true; defPA = fnDefB64();
    let err = '';
    try { applyD4(); } catch (e) { err = e.message; }
    verify('S0.2', 'aplicar D4 sin P-B falla con su guarda y no cambia nada', 'true/true', `${/GENESIS_D4_REQUIRES_PB_PRIVATE_IMPLEMENTATION/.test(err)}/${fnDefB64() === defPA}`);
    applyPB(); defPB = fnDefB64();
    const omit = buildWorkoutPerformanceData({ routineDay: 2, routine: routineOf(2), executionData: { [k(2, 0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(2, 0, 2)]: { skipped: true } }, weightUnit: 'KG', schemaVersion: 2 });
    verify('S0.3', 'P-B guarda una sesión v2 con omisión explícita (antes de D4)', 'OK', code(await call(A.ath1.client, 2, omit)));
    hOmit = dbHash(2);
    const histRows = [await row(1), await row(2)];
    recBaseline = md5(buildHistoricalProgressionRecommendations({ routineDay: 2, exercises: planOf([2])[0].exercises, history: [histRows[1]], weightUnit: 'KG' }));
    applyD4(); defD4 = fnDefB64();
    const t = fnText(defD4);
    verify('S0.4', 'la definición final contiene P-A, P-B y D4 (SUBSTITUTION_INVALID); misma firma y SECURITY DEFINER', 'true/true/true/true', `${t.includes("is distinct from 'array'")}/${t.includes('v_set_status')}/${t.includes('SUBSTITUTION_INVALID')}/${/SECURITY DEFINER/.test(t)}`);
    verify('S0.5', 'propietario, privilegios de ejecución y comentario intactos tras las tres migraciones', acl0, aclFingerprint());
    verify('S0.6', 'las sesiones v1 y v2 con omisión guardadas antes de D4 no cambiaron', `${hHist}/${hOmit}`, `${dbHash(1)}/${dbHash(2)}`);
  });

  test('S1 sesión con sustitución: se guarda el prescrito y el ejecutado por separado', async () => {
    const data = {
      [k(3, 0, 1)]: { weight: '60', reps: '8', rir: '1' },
      [k(3, 1, 1)]: { weight: '40', reps: '10', rir: '1' },
      [k(3, 1, 2)]: { skipped: true },
    };
    const perf = buildWorkoutPerformanceData({ routineDay: 3, routine: routineOf(3), executionData: data, weightUnit: 'KG', schemaVersion: 2, substitutions: { [substitutionKey(3, 1)]: '  Remo   con\tMancuerna ', [substitutionKey(3, 2)]: 'Peso Muerto Rumano' } });
    verify('S1.1', 'el constructor real arma la entrada sustituida con el nombre normalizado y la sustitución sin series', 'Remo con Mancuerna/Peso Muerto Rumano/[]', `${perf.exercises[1].substitution.executed_name}/${perf.exercises[2].substitution.executed_name}/${JSON.stringify(perf.exercises[2].sets)}`);
    verify('S1.2', 'la RPC acepta la sesión', 'OK', code(await call(A.ath1.client, 3, perf)));
    const pd = (await row(3)).performance_data;
    verify('S1.3', 'se conserva la referencia al ejercicio prescrito (índice y nombre del snapshot) y el ejecutado en substitution.executed_name', '1/Remo con Barra/Remo con Mancuerna', `${pd.exercises[1].exercise_index}/${pd.exercises[1].exercise_name}/${pd.exercises[1].substitution.executed_name}`);
    verify('S1.4', 'las series de la entrada sustituida guardan sus estados y datos (completada con 40×10 RIR 1, omitida)', 'COMPLETED:40:10:1/SKIPPED', `${pd.exercises[1].sets[0].status}:${pd.exercises[1].sets[0].weight}:${pd.exercises[1].sets[0].reps}:${pd.exercises[1].sets[0].rir}/${pd.exercises[1].sets[1].status}`);
    verify('S1.5', 'sustitución sin series: se guarda con sets []; el ejercicio no sustituido no lleva clave substitution', '[]/Peso Muerto Rumano/false', `${JSON.stringify(pd.exercises[2].sets)}/${pd.exercises[2].substitution.executed_name}/${'substitution' in pd.exercises[0]}`);
    verify('S1.6', 'el servidor normaliza el nombre (recortado, espacios colapsados)', 'Remo con Mancuerna', pd.exercises[1].substitution.executed_name);
  });

  test('S2 el coach asignado lee ambos ejercicios y los datos ejecutados; otro coach no', async () => {
    const mine = await row(3, A.coachE.client);
    const rep = buildSessionReport(mine);
    verify('S2.1', 'el informe muestra el prescrito y el ejecutado de la entrada sustituida', 'Remo con Barra/Remo con Mancuerna', `${rep.exercises[1].name}/${rep.exercises[1].executedName}`);
    verify('S2.2', 'los datos ejecutados llegan con sus estados (completada 40 KG × 10, omitida, sin registro)', 'COMPLETED,SKIPPED,UNRECORDED/40/10', `${rep.exercises[1].sets.map((s) => s.state)}/${rep.exercises[1].sets[0].weight.value}/${rep.exercises[1].sets[0].reps.value}`);
    verify('S2.3', 'el ejercicio no sustituido no muestra nombre ejecutado; la sustitución sin series queda como sin registro', 'null/Peso Muerto Rumano/UNRECORDED', `${rep.exercises[0].executedName}/${rep.exercises[2].executedName}/${[...new Set(rep.exercises[2].sets.map((s) => s.state))]}`);
    verify('S2.4', 'ninguna entrada se trata como dato huérfano', '0', String(rep.orphans.length));
    verify('S2.5', 'un coach ajeno no obtiene la sesión', '0', String((await sessions(A.coachE2.client)).data.length));
  });

  test('S3 ausencia de efecto en la progresión del original', async () => {
    const prog = (exercises, history) => buildHistoricalProgressionRecommendations({ routineDay: 3, exercises, history, weightUnit: 'KG' });
    const sub = await row(3);
    // Una sesión anterior del MISMO día de rutina con el ejercicio original sin sustituir (50 KG × 10, RIR 2).
    const snapshot = JSON.stringify(sub.workout_snapshot).replace(/'/g, "''");
    const programId = sql(`select id from public.athlete_programs where athlete_id='${athProfile}' order by created_at desc limit 1;`)[0][0];
    const original = { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 1, exercise_name: 'Remo con Barra', sets: [{ set_number: 1, status: 'COMPLETED', reps: 10, weight: 50, rir: 2 }] }] };
    sql(`insert into public.athlete_training_sessions (program_id, athlete_id, coach_id, routine_day, local_date, time_zone, workout_snapshot, performance_data, completed_at)
      select '${programId}', '${athProfile}', coach_id, 3, '2026-11-01', '${TZ}', '${snapshot}'::jsonb, '${JSON.stringify(original)}'::jsonb, now() - interval '20 days' from public.athlete_training_sessions where id='${sub.id}';`);
    const history = (await sessions(A.ath1.client)).data.filter((x) => x.routine_day === 3);
    verify('S3.0', 'hay dos sesiones del día 3: la nueva con sustitución y la anterior sin ella', '2', String(history.length));
    const remo = prog([ex('Remo con Barra', 3, 2)], history);
    verify('S3.1', 'la referencia del ejercicio original sale de la sesión anterior (50 KG) y no de la sustituida (40 KG)', 'orig:50', `${remo[0]?.sourceSessionId === sub.id ? 'sub' : 'orig'}:${remo[0]?.actualWeight}`);
    verify('S3.2', 'solo con la sesión sustituida no hay recomendación del original', '0', String(prog([ex('Remo con Barra', 3, 2)], [sub]).length));
    verify('S3.3', 'tampoco hay progresión propia del sustituto (fuera de alcance)', '0', String(prog([ex('Remo con Mancuerna', 3, 2)], [sub]).length));
    verify('S3.4', 'en la misma sesión, el ejercicio no sustituido (Press 60 KG) sigue alimentando su progresión', 'Press de Banca:60', `${prog([ex('Press de Banca', 4, 2)], [sub])[0]?.exercise}:${prog([ex('Press de Banca', 4, 2)], [sub])[0]?.actualWeight}`);
    sql(`delete from public.athlete_training_sessions where athlete_id='${athProfile}' and routine_day=3 and id <> '${sub.id}';`);
  });

  test('S4 nombres y estructuras inválidos se rechazan en el servidor (sin filas ni cambios en lo guardado)', async () => {
    const h3 = dbHash(3);
    const cases = [
      ['S4.a', 'nombre vacío', P2([entry({ executed_name: '' })]), SUBX],
      ['S4.b', 'solo espacios', P2([entry({ executed_name: '   \t ' })]), SUBX],
      ['S4.c', '121 caracteres', P2([entry({ executed_name: 'x'.repeat(121) })]), SUBX],
      ['S4.d', 'igual al prescrito (otras mayúsculas)', P2([entry({ executed_name: 'remo con barra' })]), SUBX],
      ['S4.e', 'igual al prescrito (espacios extra)', P2([entry({ executed_name: '  REMO   con   Barra ' })]), SUBX],
      ['S4.f', 'clave extra junto a executed_name', P2([entry({ executed_name: 'Otro', note: 'x' })]), SUBX],
      ['S4.g', 'sin executed_name', P2([entry({})]), SUBX],
      ['S4.h', 'executed_name null', P2([entry({ executed_name: null })]), SUBX],
      ['S4.i', 'executed_name numérico', P2([entry({ executed_name: 7 })]), SUBX],
      ['S4.j', 'substitution como texto', P2([entry('Otro')]), SUBX],
      ['S4.k', 'substitution como arreglo', P2([entry(['Otro'])]), SUBX],
      ['S4.l', 'substitution numérico', P2([entry(5)]), SUBX],
      ['S4.m', 'substitution booleano', P2([entry(true)]), SUBX],
      ['S4.n', 'carácter de control en el nombre', P2([entry({ executed_name: 'Remo\u0007Otro' })]), SUBX],
      ['S4.o', 'formato 1 con substitution', { schema_version: 1, weight_unit: 'KG', exercises: [entry({ executed_name: 'Otro' })] }, EXE],
    ];
    for (const [id, desc, perf, expected] of cases) {
      const fresh = await call(A.ath1.client, 6, perf);
      const onExisting = await call(A.ath1.client, 3, perf);
      verify(id, `${desc} -> ${short(expected)} (día nuevo y día ya guardado), 0 filas nuevas`, `${expected}/${expected}/0`, `${code(fresh)}/${code(onExisting)}/${rowsInDb(6)}`);
    }
    verify('S4.p', 'ningún rechazo modificó la sesión guardada con sustitución', h3, dbHash(3));
    const edge = async (id, desc, name, expected) => {
      const r = await call(A.ath1.client, 6, P2([entry({ executed_name: name })]));
      const stored = (await row(6))?.performance_data?.exercises?.[0]?.substitution?.executed_name;
      verify(id, desc, expected, `${code(r)}/${stored}`);
      wipe(6);
    };
    await edge('S4.q', 'exactamente 120 caracteres se acepta', 'y'.repeat(120), `OK/${'y'.repeat(120)}`);
    await edge('S4.r', 'saltos de línea y espacios internos se colapsan', 'Remo\n  con   mancuerna', 'OK/Remo con mancuerna');
    await edge('S4.s', 'acentos, ñ y emoji se aceptan', 'Remo ñandú con mancuerna 💪', 'OK/Remo ñandú con mancuerna 💪');
    const nullSub = await call(A.ath1.client, 6, P2([{ exercise_index: 1, substitution: null, sets: [{ set_number: 1, status: 'COMPLETED', reps: 5 }] }]));
    verify('S4.t', '«substitution: null» equivale a sin sustitución y no se guarda la clave', 'OK/false', `${code(nullSub)}/${'substitution' in (await row(6)).performance_data.exercises[0]}`);
    wipe(6);
  });

  test('S5 históricos v1 y v2 con omisiones siguen legibles y sin cambios tras D4', async () => {
    verify('S5.1', 'el histórico v1 y la sesión v2 con omisión no cambiaron', `${hHist}/${hOmit}`, `${dbHash(1)}/${dbHash(2)}`);
    const rep1 = buildSessionReport(await row(1, A.coachE.client));
    const rep2 = buildSessionReport(await row(2, A.coachE.client));
    verify('S5.2', 'v1 se lee como «Formato anterior» sin omisiones ni sustituciones; v2 mantiene completada y omitida', 'V1/null/V2/COMPLETED,SKIPPED/null', `${rep1.format}/${rep1.exercises[0].executedName}/${rep2.format}/${rep2.exercises[0].sets.slice(0, 2).map((s) => s.state)}/${rep2.exercises[0].executedName}`);
    verify('S5.3', 'la progresión sobre la sesión v2 con omisión es idéntica a la de antes de D4', recBaseline, md5(buildHistoricalProgressionRecommendations({ routineDay: 2, exercises: planOf([2])[0].exercises, history: [await row(2)], weightUnit: 'KG' })));
    verify('S5.4', 'un payload v1 válido y una sesión sin detalle v2 se siguen aceptando', 'OK/OK', `${code(await call(A.ath1.client, 6, { schema_version: 1, weight_unit: 'KG', exercises: [{ exercise_index: 0, sets: [{ set_number: 1, reps: 5 }] }] }))}/${code(await call(A.ath1.client, 5, P2([])))}`);
    wipe(5, 6);
  });

  test('S6 reversión parcial: RPC D4 -> P-B, y cómo se ve una sustitución ya guardada con el lector nuevo y con el anterior', async () => {
    const stored = await row(3);
    const hStored = dbHash(3);
    restoreDefinition(defPB);
    verify('S6.1', 'tras revertir D4 la definición es idéntica a la de P-B (byte a byte) y privilegios/comentario intactos', `true/${acl0}`, `${fnDefB64() === defPB}/${aclFingerprint()}`);
    verify('S6.2', 'la RPC revertida rechaza una sustitución nueva (EXERCISE_INVALID, sin filas) y sigue aceptando v2 sin sustitución', `${EXE}/0/OK`, `${code(await call(A.ath1.client, 6, P2([entry({ executed_name: 'Otro' })])))}/${rowsInDb(6)}/${code(await call(A.ath1.client, 5, P2([entry(undefined)])))}`);
    wipe(5);
    verify('S6.3', 'la sesión con sustitución ya guardada no cambia y sigue legible por atleta y coach (SELECT)', 'true/true/true', `${dbHash(3) === hStored}/${(await row(3)) !== undefined}/${(await row(3, A.coachE.client)) !== undefined}`);
    const now = buildSessionReport(stored);
    verify('S6.4', 'lector NUEVO con la RPC revertida: sigue mostrando ambos nombres y los datos ejecutados', 'Remo con Barra/Remo con Mancuerna/40', `${now.exercises[1].name}/${now.exercises[1].executedName}/${now.exercises[1].sets[0].weight.value}`);
    const old = await loadPreD4Reader();
    const oldRep = old.report.buildSessionReport(stored);
    verify('S6.5', 'lector ANTERIOR a D4 (cf71fe2): no falla, pero muestra los datos del sustituto bajo el ejercicio prescrito y SIN el nombre ejecutado (atribución engañosa)', 'Remo con Barra/undefined/40', `${oldRep.exercises[1].name}/${oldRep.exercises[1].executedName}/${oldRep.exercises[1].sets[0].weight.value}`);
    const oldRecs = old.engine.buildHistoricalProgressionRecommendations({ routineDay: 3, exercises: [ex('Remo con Barra', 3, 2)], history: [stored], weightUnit: 'KG' });
    verify('S6.6', 'progresión ANTERIOR a D4: atribuye la carga del sustituto (40 KG) al ejercicio original', 'Remo con Barra:40', `${oldRecs[0]?.exercise}:${oldRecs[0]?.actualWeight}`);
    verify('S6.7', 'progresión NUEVA sobre la misma sesión: no la atribuye', '0', String(buildHistoricalProgressionRecommendations({ routineDay: 3, exercises: [ex('Remo con Barra', 3, 2)], history: [stored], weightUnit: 'KG' }).length));
    applyD4();
    verify('S6.8', 'reaplicar D4 deja la definición idéntica a la primera aplicación y la sesión guardada intacta', 'true/true', `${fnDefB64() === defD4}/${dbHash(3) === hStored}`);
    verify('S6.9', 'D4 vuelve a aceptar una sustitución válida', 'OK', code(await call(A.ath1.client, 6, P2([entry({ executed_name: 'Otro ejercicio' })]))));
    wipe(6);
    assert.ok(defPA && defPB && defD4);
  });
});

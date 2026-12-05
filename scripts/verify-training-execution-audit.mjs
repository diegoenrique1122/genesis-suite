// Verificación sin base de datos de F5 (cliente): payload auditado f5-execution-1 de Trainer Pro (motivo obligatorio al
// sustituir u omitir, ejercicio del catálogo opcional, nota normalizada) y lectura de la auditoría en el informe de sesión.
// El servidor valida lo mismo (supabase/tests/f5/10_execution_contract.sql); aquí se comprueba que el cliente no envía nada
// que el servidor vaya a rechazar y que, sin la revisión, el formato 2 de D4 sigue idéntico.
import assert from 'node:assert/strict';
import { buildWorkoutPerformanceData, executionKey, substitutionKey } from '../src/utils/workoutPerformanceData.js';
import { buildSessionReport } from '../src/utils/trainingExecutionReport.js';
import { EXECUTION_REASON_CODES, F5_CONTRACT_REVISION, executionReasonLabel } from '../src/utils/trainingExecutionReasons.js';

const ex = (name, sets, extra = {}) => ({ name, muscle: 'Pecho', sets, reps: '8', rir: 2, restSets: '90s', ...extra });
const routine = { day: 1, title: 'Día 1', exercises: [ex('Press de Banca', 3, { catalog_id: 'exercise-press-de-banca' }), ex('Aperturas', 2)] };
const k = (e, s) => executionKey(1, e, s);
const sk = (e) => substitutionKey(1, e);
const f5 = (executionData, { substitutions = {}, omissions = {}, locale } = {}) => buildWorkoutPerformanceData({
  routineDay: 1, routine, executionData, weightUnit: 'KG', schemaVersion: 2, substitutions, omissions,
  contractRevision: F5_CONTRACT_REVISION, locale });

// ---- Motivos: los mismos seis códigos que valida el servidor ----
assert.deepEqual(EXECUTION_REASON_CODES, ['EQUIPMENT_UNAVAILABLE', 'PAIN_OR_DISCOMFORT', 'FATIGUE', 'TIME', 'COACH_INSTRUCTION', 'OTHER']);
assert.equal(executionReasonLabel('PAIN_OR_DISCOMFORT', 'en'), 'Pain or discomfort');
assert.equal(executionReasonLabel('DESCONOCIDO'), 'DESCONOCIDO', 'un código desconocido se muestra tal cual, sin reinterpretarlo');

// ---- Revisión del contrato ----
assert.throws(() => buildWorkoutPerformanceData({ routineDay: 1, routine, executionData: {}, weightUnit: 'KG', schemaVersion: 1,
  contractRevision: F5_CONTRACT_REVISION }), /revisión del contrato/, 'la revisión F5 solo existe con el formato 2');
assert.throws(() => buildWorkoutPerformanceData({ routineDay: 1, routine, executionData: {}, weightUnit: 'KG', contractRevision: 'otra' }),
  /revisión del contrato/);
assert.deepEqual(f5({}), { schema_version: 2, weight_unit: 'KG', contract_revision: 'f5-execution-1', exercises: [] },
  'sin acciones: sin detalle explícito, con la revisión');

// ---- Sustitución ----
assert.throws(() => f5({}, { substitutions: { [sk(1)]: 'Cruces en polea' } }), /motivo/, 'el texto suelto de D4 no basta en F5');
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: 'Cruces en polea', reason: '' } } }), /motivo/, 'sin motivo se rechaza antes de enviar');
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: 'Cruces en polea', reason: 'CANSANCIO' } } }), /motivo/, 'motivo fuera de la lista');
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: 'Cruces', reason: '' } }, locale: 'en' }), /Choose why you did another exercise/,
  'mensaje en inglés');
const sub = f5({ [k(1, 1)]: { weight: '12', reps: '12', rir: '2' } }, { substitutions: { [sk(1)]: {
  name: 'Press inclinado con mancuernas', catalogId: 'exercise-press-inclinado-con-mancuernas', reason: 'EQUIPMENT_UNAVAILABLE',
  note: '  banco   ocupado ' } } });
assert.deepEqual(sub.exercises, [{ exercise_index: 1, substitution: { executed_name: 'Press inclinado con mancuernas',
  executed_catalog_id: 'exercise-press-inclinado-con-mancuernas', reason: 'EQUIPMENT_UNAVAILABLE', note: 'banco ocupado' },
  sets: [{ set_number: 1, status: 'COMPLETED', reps: 12, weight: 12, rir: 2 }] }],
  'nombre, catálogo, motivo y nota normalizada; el autor y la hora los fija el servidor (no se envían)');
const free = f5({}, { substitutions: { [sk(1)]: { name: 'Cruces en polea', catalogId: '', reason: 'TIME', note: '   ' } } });
assert.deepEqual(free.exercises[0].substitution, { executed_name: 'Cruces en polea', reason: 'TIME' }, 'sin catálogo ni nota: no se inventan');
assert.throws(() => f5({}, { substitutions: { [sk(0)]: { name: 'Press de Banca 2', catalogId: 'exercise-press-de-banca', reason: 'OTHER' } } }),
  /distinto del prescrito/, 'el mismo ejercicio del catálogo no es una sustitución');
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: 'Cruces', reason: 'OTHER', note: 'x'.repeat(201) } } }), /máximo 200/);
assert.equal(f5({}, { substitutions: { [sk(1)]: { name: 'Cruces', reason: 'OTHER', note: 'x'.repeat(200) } } }).exercises[0].substitution.note.length, 200);
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: 'Cruces', reason: 'OTHER', note: 'a\u0007b' } } }), /no es válida/, 'caracteres de control');
assert.throws(() => f5({}, { substitutions: { [sk(1)]: { name: '   ', reason: 'OTHER' } } }), /Escribe el nombre/, 'nombre vacío como en D4');

// ---- Omisión ----
assert.throws(() => f5({ [k(0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(0, 2)]: { skipped: true } }), /omitiste series de Press de Banca/,
  'serie omitida sin motivo: se pide antes de enviar');
const om = f5({ [k(0, 1)]: { weight: '60', reps: '8', rir: '1' }, [k(0, 2)]: { skipped: true }, [k(0, 3)]: { skipped: true } },
  { omissions: { [sk(0)]: { reason: 'PAIN_OR_DISCOMFORT', note: ' hombro ' } } });
assert.deepEqual(om.exercises[0].omission, { reason: 'PAIN_OR_DISCOMFORT', note: 'hombro' });
assert.deepEqual(om.exercises[0].sets.map((s) => s.status), ['COMPLETED', 'SKIPPED', 'SKIPPED']);
const noSkip = f5({ [k(0, 1)]: { weight: '60', reps: '8', rir: '1' } }, { omissions: { [sk(0)]: { reason: 'TIME' } } });
assert.equal('omission' in noSkip.exercises[0], false, 'sin series omitidas no viaja ninguna omisión (el servidor la rechazaría)');
const both = f5({ [k(1, 1)]: { skipped: true } }, { substitutions: { [sk(1)]: { name: 'Cruces', reason: 'EQUIPMENT_UNAVAILABLE' } },
  omissions: { [sk(1)]: { reason: 'FATIGUE' } } });
assert.deepEqual(Object.keys(both.exercises[0]).sort(), ['exercise_index', 'omission', 'sets', 'substitution'], 'sustitución y omisión a la vez');

// ---- Sin la revisión: formato 2 de D4 idéntico (la compuerta F5 no cambia lo que guarda D4) ----
const d4 = buildWorkoutPerformanceData({ routineDay: 1, routine, executionData: { [k(1, 1)]: { skipped: true } }, weightUnit: 'KG',
  schemaVersion: 2, substitutions: { [sk(1)]: 'Cruces' }, omissions: { [sk(1)]: { reason: 'TIME' } } });
assert.deepEqual(d4, { schema_version: 2, weight_unit: 'KG', exercises: [{ exercise_index: 1, substitution: { executed_name: 'Cruces' },
  sets: [{ set_number: 1, status: 'SKIPPED' }] }] });

// ---- Informe: auditoría guardada por el servidor ----
const base = { id: 's', routine_day: 1, local_date: '2026-12-04', time_zone: 'America/Bogota', completed_at: '2026-12-04T23:00:00Z',
  workout_snapshot: routine };
const stored = { ...base, performance_data: { schema_version: 2, weight_unit: 'KG', contract_revision: 'f5-execution-1', exercises: [
  { exercise_index: 0, omission: { reason: 'PAIN_OR_DISCOMFORT', note: 'hombro', recorded_by_role: 'ATHLETE', recorded_at: '2026-12-04T22:58:00Z' },
    sets: [{ set_number: 1, status: 'COMPLETED', reps: 8, weight: 60, rir: 1 }, { set_number: 2, status: 'SKIPPED' }] },
  { exercise_index: 1, substitution: { executed_name: 'Press inclinado con mancuernas', executed_catalog_id: 'exercise-press-inclinado-con-mancuernas',
    catalog_version: 'f5-catalog-1', executed_muscle_group: 'CHEST', executed_equipment: 'DUMBBELL', reason: 'EQUIPMENT_UNAVAILABLE',
    recorded_by_role: 'ATHLETE', recorded_at: '2026-12-04T22:59:00Z' }, sets: [{ set_number: 1, status: 'COMPLETED', reps: 12, weight: 12, rir: 2 }] }] } };
const report = buildSessionReport(stored);
assert.equal(report.contractRevision, 'f5-execution-1');
assert.deepEqual(report.exercises[0].omission, { reason: 'PAIN_OR_DISCOMFORT', note: 'hombro', recordedByRole: 'ATHLETE', recordedAt: '2026-12-04T22:58:00Z' });
assert.equal(report.exercises[0].substitutionAudit, null);
assert.equal(report.exercises[0].catalogId, 'exercise-press-de-banca', 'el identificador del prescrito se conserva para la comparabilidad');
assert.deepEqual(report.exercises[1].substitutionAudit, { reason: 'EQUIPMENT_UNAVAILABLE', note: null, recordedByRole: 'ATHLETE',
  recordedAt: '2026-12-04T22:59:00Z', catalogId: 'exercise-press-inclinado-con-mancuernas', catalogVersion: 'f5-catalog-1',
  muscleGroup: 'CHEST', equipment: 'DUMBBELL' });
assert.equal(report.exercises[1].catalogId, null, 'prescrito sin identificador: no se le asigna ninguno');
const d4Report = buildSessionReport({ ...base, performance_data: { schema_version: 2, weight_unit: 'KG', exercises: [
  { exercise_index: 1, substitution: { executed_name: 'Cruces' }, sets: [] }] } });
assert.equal(d4Report.contractRevision, 'V2', 'sin revisión guardada se deduce del formato');
assert.deepEqual(d4Report.exercises[1].substitutionAudit, { reason: null, note: null, recordedByRole: null, recordedAt: null, catalogId: null,
  catalogVersion: null, muscleGroup: null, equipment: null }, 'D4 no trae motivo: se muestra como ausente, nunca inventado');
assert.equal(buildSessionReport({ ...base, performance_data: { schema_version: 1, weight_unit: 'KG', exercises: [] } }).contractRevision, 'V1');
assert.equal(buildSessionReport({ ...base, performance_data: {} }).contractRevision, null);

console.log('verify-training-execution-audit: OK');

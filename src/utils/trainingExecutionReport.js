import { poundsToKilograms } from '../core/measurementUnits.js';

// Informe de ejecución de entrenamiento (solo lectura). Función pura: convierte una fila de
// athlete_training_sessions (workout_snapshot + performance_data) en lo que se muestra al coach.
// Regla de fondo: no se infiere nada. Una serie sin dato es «sin registro» (no se distingue entre omitida
// y no capturada: el contrato actual no lo permite) y un valor registrado de 0 es un valor, no una ausencia.

export const WEIGHT_UNITS = Object.freeze(['KG', 'LB']);

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const toInt = (value) => {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) return Number(value.trim());
  return null;
};

const recorded = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? { state: 'RECORDED', value }
    : { state: 'ABSENT', value: null };

const cellsOf = (set) => ({
  weight: recorded(set?.weight),
  reps: recorded(set?.reps),
  rir: recorded(set?.rir)
});

// Estado por serie. En el formato 1 toda serie presente es COMPLETED (el formato no distingue omisiones).
// En el formato 2 el estado viene del registro; uno desconocido no se interpreta (UNREADABLE).
const stateOf = (set, isV2) => {
  if (!isV2) return 'COMPLETED';
  if (set?.status === 'SKIPPED') return 'SKIPPED';
  if (set?.status === 'COMPLETED') return 'COMPLETED';
  return 'UNREADABLE';
};

const normalizeName = (value) =>
  typeof value === 'string' ? value.trim() : '';

export const formatLocalDate = (localDate, locale = 'es') => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof localDate === 'string' ? localDate : '');
  return match ? (locale === 'en' ? `${match[2]}/${match[3]}/${match[1]}` : `${match[3]}/${match[2]}/${match[1]}`) : (locale === 'en' ? 'Date unavailable' : 'Fecha no disponible');
};

export const formatCompletedAt = (completedAt, timeZone, locale = 'es') => {
  const parsed = Date.parse(completedAt || '');
  if (!Number.isFinite(parsed)) return '';
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en' : 'es', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: typeof timeZone === 'string' && timeZone.trim() ? timeZone : undefined
    }).format(new Date(parsed));
  } catch {
    return '';
  }
};

/**
 * @returns {{
 *   id: string, routineDay: number|null, dateLabel: string, timeLabel: string, timeZone: string,
 *   routineTitle: string, weightUnit: 'KG'|'LB'|null, status: 'NO_DETAIL'|'DETAIL',
 *   snapshotValid: boolean,
 *   exercises: Array<{
 *     index: number, name: string,
 *     prescribed: { sets: number|null, reps: string, rir: string, rest: string },
 *     sets: Array<{ setNumber: number, weight: object, reps: object, rir: object }>,
 *     limitations: string[],
 *     unassociated: Array<{ weight: object, reps: object, rir: object }>
 *   }>,
 *   orphans: Array<{ label: string, reason: string, sets: Array<object> }>
 * }}
 */
export const buildSessionReport = (session) => {
  const snapshot = isObject(session?.workout_snapshot) ? session.workout_snapshot : null;
  const snapshotExercises = Array.isArray(snapshot?.exercises) ? snapshot.exercises : null;
  const performance = isObject(session?.performance_data) ? session.performance_data : {};
  const loggedExercises = Array.isArray(performance.exercises)
    ? performance.exercises.filter(isObject)
    : [];

  const schemaVersion = toInt(performance.schema_version);
  const isV2 = schemaVersion === 2;
  const format = schemaVersion === 2 ? 'V2' : schemaVersion === 1 ? 'V1' : null;

  const weightUnit = typeof performance.weight_unit === 'string' &&
    WEIGHT_UNITS.includes(performance.weight_unit.trim().toUpperCase())
    ? performance.weight_unit.trim().toUpperCase()
    : null;

  const hasDetail = loggedExercises.some(
    (entry) => Array.isArray(entry.sets) && entry.sets.filter(isObject).length > 0
  );

  const claimed = new Set();
  const exercises = (snapshotExercises || []).map((exercise, index) => {
    const name = normalizeName(exercise?.name) || `Ejercicio ${index + 1}`;
    const prescribedSets = toInt(exercise?.sets);
    const limitations = [];

    const matching = loggedExercises.filter((entry) => toInt(entry.exercise_index) === index);
    const usable = matching.filter((entry) => {
      const loggedName = normalizeName(entry.exercise_name);
      return !loggedName || loggedName === normalizeName(exercise?.name);
    });
    matching.forEach((entry) => {
      if (usable.includes(entry)) claimed.add(entry);
    });
    if (usable.length > 1) {
      limitations.push('El registro trae este ejercicio más de una vez; se muestran todas las series sin combinarlas.');
    }

    // Sustitución (formato 2): la entrada conserva el ejercicio PRESCRITO y registra aparte el ejecutado; las series
    // de la entrada son del ejecutado. Nunca se atribuyen al prescrito ni se comparan con él.
    const substitution = usable.map((entry) => entry.substitution).find(isObject);
    const executedName = normalizeName(substitution?.executed_name) || null;
    // F5 (contract_revision f5-execution-1): auditoría guardada por el servidor. Solo se muestra lo guardado; nada se infiere.
    const omission = usable.map((entry) => entry.omission).find(isObject);
    const auditOf = (value) => (isObject(value)
      ? {
          reason: typeof value.reason === 'string' ? value.reason : null,
          note: normalizeName(value.note) || null,
          recordedByRole: typeof value.recorded_by_role === 'string' ? value.recorded_by_role : null,
          recordedAt: typeof value.recorded_at === 'string' ? value.recorded_at : null
        }
      : null);
    const substitutionAudit = substitution
      ? {
          ...auditOf(substitution),
          catalogId: normalizeName(substitution.executed_catalog_id) || null,
          catalogVersion: normalizeName(substitution.catalog_version) || null,
          muscleGroup: normalizeName(substitution.executed_muscle_group) || null,
          equipment: normalizeName(substitution.executed_equipment) || null
        }
      : null;

    const sets = [];
    const unassociated = [];
    const bySetNumber = new Map();

    usable.forEach((entry) => {
      (Array.isArray(entry.sets) ? entry.sets.filter(isObject) : []).forEach((set) => {
        const setNumber = toInt(set.set_number);
        if (setNumber === null || setNumber < 1 || (prescribedSets !== null && setNumber > prescribedSets)) {
          unassociated.push(cellsOf(set));
          return;
        }
        const list = bySetNumber.get(setNumber) || [];
        list.push(set);
        bySetNumber.set(setNumber, list);
      });
    });

    if (unassociated.length > 0) {
      limitations.push(
        'Hay datos sin número de serie válido: no se pueden asociar a una serie y se muestran aparte, sin inferir a cuál corresponden.'
      );
    }

    const total = prescribedSets !== null
      ? prescribedSets
      : Math.max(0, ...bySetNumber.keys());
    if (prescribedSets === null) {
      limitations.push('La rutina guardada no indica un número de series válido; solo se muestran las series registradas.');
    }

    for (let setNumber = 1; setNumber <= total; setNumber += 1) {
      const found = bySetNumber.get(setNumber) || [];
      if (found.length > 1) {
        limitations.push(`La serie ${setNumber} aparece repetida en el registro; no se puede determinar cuál vale.`);
      }
      sets.push({
        setNumber,
        ...(found.length === 1 ? cellsOf(found[0]) : cellsOf(null)),
        state: found.length === 1 ? stateOf(found[0], isV2) : 'UNRECORDED',
        ambiguous: found.length > 1
      });
    }

    return {
      index,
      name,
      executedName,
      substituted: Boolean(substitution),
      substitutionAudit,
      omission: auditOf(omission),
      catalogId: normalizeName(exercise?.catalog_id) || null,
      namedInSnapshot: Boolean(normalizeName(exercise?.name)),
      muscle: normalizeName(exercise?.muscle),
      pattern: normalizeName(exercise?.movement_pattern ?? exercise?.pattern),
      equipment: normalizeName(exercise?.equipment),
      prescribed: {
        sets: prescribedSets,
        reps: exercise?.reps === undefined || exercise?.reps === null ? '' : String(exercise.reps),
        rir: exercise?.rir === undefined || exercise?.rir === null ? '' : String(exercise.rir),
        rest: exercise?.restSets === undefined || exercise?.restSets === null ? '' : String(exercise.restSets)
      },
      sets,
      limitations,
      unassociated
    };
  });

  const orphans = loggedExercises
    .filter((entry) => !claimed.has(entry))
    .map((entry) => {
      const idx = toInt(entry.exercise_index);
      const inRange = snapshotExercises !== null && idx !== null && idx < snapshotExercises.length;
      return {
        label: normalizeName(entry.exercise_name) || (idx === null ? 'Ejercicio sin índice' : `Ejercicio ${idx + 1}`),
        reason: inRange
          ? 'El nombre registrado no coincide con el ejercicio de la rutina guardada en ese lugar; no se asocia.'
          : 'No se puede asociar a un ejercicio de la rutina guardada.',
        sets: (Array.isArray(entry.sets) ? entry.sets.filter(isObject) : []).map((set) => ({
          setNumber: toInt(set.set_number),
          ...cellsOf(set)
        }))
      };
    })
    .filter((orphan) => orphan.sets.length > 0);

  return {
    id: String(session?.id ?? ''),
    routineDay: toInt(session?.routine_day),
    localDate: session?.local_date ?? null,
    dateLabel: formatLocalDate(session?.local_date),
    timeLabel: formatCompletedAt(session?.completed_at, session?.time_zone),
    completedAt: session?.completed_at ?? null,
    timeZone: typeof session?.time_zone === 'string' ? session.time_zone : '',
    routineTitle: normalizeName(snapshot?.title),
    weightUnit,
    format,
    // Revisión del contrato: la guardada (F5) o, si no hay, la que se deduce del formato (V1 / V2 de D4).
    contractRevision: typeof performance.contract_revision === 'string' ? performance.contract_revision : format,
    status: hasDetail ? 'DETAIL' : 'NO_DETAIL',
    snapshotValid: snapshotExercises !== null,
    exercises,
    orphans
  };
};

export function recordedLoadKg(set, unit) {
  const weight = set.weight.value;
  const reps = set.reps.value;
  if (!WEIGHT_UNITS.includes(unit) || weight === null || weight < 0 || !Number.isInteger(reps) || reps <= 0) return null;
  return unit === 'LB' ? poundsToKilograms(weight) : weight;
}

export function summarizeTrainingHistory(reports) {
  return reports.map((report) => {
    let completedSets = 0;
    let skippedSets = 0;
    let volumeSets = 0;
    let volumeKg = 0;

    // A snapshot association and a supported format are required for statistics.
    if (report.format && report.snapshotValid) {
      for (const exercise of report.exercises) {
        for (const set of exercise.sets) {
          if (set.state === 'SKIPPED') skippedSets++;
          if (set.state !== 'COMPLETED') continue;
          completedSets++;
          const kilograms = recordedLoadKg(set, report.weightUnit);
          if (kilograms === null) continue;
          volumeKg += kilograms * set.reps.value;
          volumeSets++;
        }
      }
    }

    return { id: report.id, label: report.dateLabel, localDate: report.localDate, completedSets, skippedSets, volumeSets, volumeKg };
  });
}

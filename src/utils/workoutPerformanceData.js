import {
  EXECUTION_NOTE_MAX,
  F5_CONTRACT_REVISION,
  isExecutionReason,
  isValidExecutionNote,
  normalizeExecutionNote
} from './trainingExecutionReasons.js';

export const executionKey = (
  routineDay,
  exerciseIndex,
  setNumber
) =>
  `${routineDay}:${exerciseIndex}:${setNumber}`;

export const substitutionKey = (
  routineDay,
  exerciseIndex
) =>
  `${routineDay}:${exerciseIndex}`;

const MAX_EXECUTED_NAME = 120;

const collapseName = (value) =>
  String(value)
    .replace(/\s+/g, ' ')
    .trim();

const normalizedFieldValue = (
  value
) =>
  typeof value === 'string'
    ? value.trim()
    : '';

export const buildWorkoutPerformanceData = ({
  routineDay,
  routine,
  executionData,
  weightUnit,
  schemaVersion = 2,
  substitutions = {},
  // F5 (f5-execution-1, solo con el formato 2): motivo obligatorio al sustituir u omitir y ejercicio del catálogo opcional.
  contractRevision = null,
  omissions = {},
  locale = 'es'
}) => {
  if (schemaVersion !== 1 && schemaVersion !== 2) {
    throw new Error(
      'La versión del formato de ejecución no es válida.'
    );
  }

  if (
    contractRevision !== null &&
    (contractRevision !== F5_CONTRACT_REVISION || schemaVersion !== 2)
  ) {
    throw new Error(
      'La revisión del contrato de ejecución no es válida.'
    );
  }

  const f5 = contractRevision === F5_CONTRACT_REVISION;
  const say = (es, en) => (locale === 'en' ? en : es);

  if (
    !routine ||
    !Array.isArray(routine.exercises)
  ) {
    throw new Error(
      'La rutina activa no tiene una estructura válida.'
    );
  }

  if (
    !executionData ||
    typeof executionData !== 'object' ||
    Array.isArray(executionData)
  ) {
    throw new Error(
      'Los datos de ejecución del entrenamiento no son válidos.'
    );
  }

  if (
    weightUnit !== 'LB' &&
    weightUnit !== 'KG'
  ) {
    throw new Error(
      'La unidad de peso seleccionada no es válida.'
    );
  }

  const exercises = [];

  routine.exercises.forEach(
    (exercise, exerciseIndex) => {
      const completedSets = [];
      let hasSkipped = false;

      const prescribedSets =
        Number.parseInt(
          exercise?.sets,
          10
        );

      if (
        !Number.isInteger(prescribedSets) ||
        prescribedSets < 1 ||
        prescribedSets > 50
      ) {
        throw new Error(
          `La cantidad de series de ${exercise?.name || `ejercicio ${exerciseIndex + 1}`} no es válida.`
        );
      }

      for (
        let setNumber = 1;
        setNumber <= prescribedSets;
        setNumber += 1
      ) {
        const key =
          executionKey(
            routineDay,
            exerciseIndex,
            setNumber
          );

        const setData =
          executionData[key] || {};

        const rawWeight =
          normalizedFieldValue(
            setData.weight
          );

        const rawReps =
          normalizedFieldValue(
            setData.reps
          );

        const rawRir =
          normalizedFieldValue(
            setData.rir
          );

        // Formato 2: una serie omitida explícitamente viaja como SKIPPED, sin valores.
        if (
          schemaVersion === 2 &&
          setData.skipped === true
        ) {
          hasSkipped = true;
          completedSets.push({
            set_number:
              setNumber,

            status:
              'SKIPPED'
          });

          continue;
        }

        const hasAnyValue =
          rawWeight !== '' ||
          rawReps !== '' ||
          rawRir !== '';

        if (!hasAnyValue) {
          continue;
        }

        if (rawReps === '') {
          throw new Error(
            `Completa las repeticiones de ${exercise.name}, serie ${setNumber}.`
          );
        }

        const reps =
          Number(rawReps);

        const weight =
          rawWeight === ''
            ? null
            : Number(rawWeight);

        const rir =
          rawRir === ''
            ? null
            : Number(rawRir);

        if (
          !Number.isInteger(reps) ||
          reps < 0 ||
          reps > 1000
        ) {
          throw new Error(
            `Las repeticiones de ${exercise.name}, serie ${setNumber}, no son válidas.`
          );
        }

        if (
          weight !== null &&
          (
            !Number.isFinite(weight) ||
            weight < 0 ||
            weight > 5000
          )
        ) {
          throw new Error(
            `El peso de ${exercise.name}, serie ${setNumber}, no es válido.`
          );
        }

        if (
          rir !== null &&
          (
            !Number.isFinite(rir) ||
            rir < 0 ||
            rir > 10
          )
        ) {
          throw new Error(
            `El RIR de ${exercise.name}, serie ${setNumber}, debe estar entre 0 y 10.`
          );
        }

        const completedSet = {
          set_number:
            setNumber,

          ...(
            schemaVersion === 2
              ? { status: 'COMPLETED' }
              : {}
          ),

          reps
        };

        if (weight !== null) {
          completedSet.weight =
            weight;
        }

        if (rir !== null) {
          completedSet.rir =
            rir;
        }

        completedSets.push(
          completedSet
        );
      }

      // Formato 2: «Hice otro ejercicio». La entrada conserva el índice del prescrito y registra aparte el ejecutado.
      // F5: el valor es un objeto { name, catalogId, reason, note }; D4: el nombre como texto.
      let executedName = null;
      let substitutionAudit = null;
      const exerciseLabel = exercise?.name || `ejercicio ${exerciseIndex + 1}`;
      const rawSubstitution =
        schemaVersion === 2
          ? substitutions?.[substitutionKey(routineDay, exerciseIndex)]
          : undefined;
      const substitutionIsObject =
        rawSubstitution !== null && typeof rawSubstitution === 'object';

      if (f5 && rawSubstitution !== undefined && !substitutionIsObject) {
        throw new Error(
          say(
            `Indica el motivo por el que hiciste otro ejercicio en lugar de ${exerciseLabel}.`,
            `Choose why you did another exercise instead of ${exerciseLabel}.`
          )
        );
      }

      const rawExecuted =
        f5 && substitutionIsObject
          ? String(rawSubstitution.name ?? '')
          : rawSubstitution;

      if (typeof rawExecuted === 'string') {
        executedName = collapseName(rawExecuted);

        if (executedName === '') {
          throw new Error(
            `Escribe el nombre del ejercicio que hiciste en lugar de ${exercise?.name || `ejercicio ${exerciseIndex + 1}`} o quita la sustitución.`
          );
        }

        if (
          executedName.length > MAX_EXECUTED_NAME ||
          // eslint-disable-next-line no-control-regex
          /[\u0000-\u001f\u007f]/.test(executedName)
        ) {
          throw new Error(
            `El nombre del ejercicio ejecutado en lugar de ${exercise?.name || `ejercicio ${exerciseIndex + 1}`} no es válido (máximo ${MAX_EXECUTED_NAME} caracteres).`
          );
        }

        if (
          executedName.toLowerCase() ===
          collapseName(exercise?.name || '').toLowerCase()
        ) {
          throw new Error(
            `El ejercicio ejecutado debe ser distinto del prescrito (${exercise?.name}).`
          );
        }
      }

      if (f5 && executedName !== null) {
        const note = normalizeExecutionNote(rawSubstitution.note);
        const catalogId =
          typeof rawSubstitution.catalogId === 'string' && rawSubstitution.catalogId.trim() !== ''
            ? rawSubstitution.catalogId.trim()
            : null;

        if (!isExecutionReason(rawSubstitution.reason)) {
          throw new Error(
            say(
              `Indica el motivo por el que hiciste otro ejercicio en lugar de ${exerciseLabel}.`,
              `Choose why you did another exercise instead of ${exerciseLabel}.`
            )
          );
        }

        if (!isValidExecutionNote(note)) {
          throw new Error(
            say(
              `La nota de la sustitución de ${exerciseLabel} no es válida (máximo ${EXECUTION_NOTE_MAX} caracteres).`,
              `The substitution note for ${exerciseLabel} is not valid (maximum ${EXECUTION_NOTE_MAX} characters).`
            )
          );
        }

        if (catalogId !== null && catalogId === exercise?.catalog_id) {
          throw new Error(
            say(
              `El ejercicio ejecutado debe ser distinto del prescrito (${exercise?.name}).`,
              `The exercise you did must differ from the prescribed one (${exercise?.name}).`
            )
          );
        }

        substitutionAudit = {
          executed_name: executedName,
          ...(catalogId !== null ? { executed_catalog_id: catalogId } : {}),
          reason: rawSubstitution.reason,
          ...(note !== null ? { note } : {})
        };
      }

      // F5: si alguna serie se omitió, el motivo es obligatorio; sin series omitidas no viaja ninguna omisión.
      let omissionAudit = null;

      if (f5 && hasSkipped) {
        const rawOmission = omissions?.[substitutionKey(routineDay, exerciseIndex)] || {};
        const note = normalizeExecutionNote(rawOmission.note);

        if (!isExecutionReason(rawOmission.reason)) {
          throw new Error(
            say(
              `Indica el motivo por el que omitiste series de ${exerciseLabel}.`,
              `Choose why you skipped sets of ${exerciseLabel}.`
            )
          );
        }

        if (!isValidExecutionNote(note)) {
          throw new Error(
            say(
              `La nota de la omisión de ${exerciseLabel} no es válida (máximo ${EXECUTION_NOTE_MAX} caracteres).`,
              `The skipped-sets note for ${exerciseLabel} is not valid (maximum ${EXECUTION_NOTE_MAX} characters).`
            )
          );
        }

        omissionAudit = {
          reason: rawOmission.reason,
          ...(note !== null ? { note } : {})
        };
      }

      if (completedSets.length > 0 || executedName !== null) {
        exercises.push({
          exercise_index:
            exerciseIndex,

          ...(
            executedName !== null
              ? { substitution: substitutionAudit || { executed_name: executedName } }
              : {}
          ),

          ...(
            omissionAudit !== null
              ? { omission: omissionAudit }
              : {}
          ),

          sets:
            completedSets
        });
      }
    }
  );

  if (schemaVersion === 1) {
    if (exercises.length === 0) {
      return {};
    }

    return {
      schema_version: 1,
      weight_unit: weightUnit,
      exercises
    };
  }

  // Formato 2: sin ninguna serie registrada u omitida el payload es «sin detalle»
  // (exercises: []). La pantalla pide confirmación explícita antes de enviarlo.
  return {
    schema_version: 2,
    weight_unit: weightUnit,
    ...(f5 ? { contract_revision: F5_CONTRACT_REVISION } : {}),
    exercises
  };
};

const hasSetValue = (setData) =>
  ['weight', 'reps', 'rir'].some(
    (field) => normalizedFieldValue(setData?.[field]) !== ''
  );

/**
 * Resumen por día para el checklist: completadas (con algún dato), omitidas explícitamente
 * y sin registrar (no tocadas). Solo cuenta las series prescritas.
 */
export const summarizeExecution = ({
  routineDay,
  routine,
  executionData
}) => {
  const summary = { completed: 0, skipped: 0, unrecorded: 0 };

  (routine?.exercises || []).forEach((exercise, exerciseIndex) => {
    const total = Number.parseInt(exercise?.sets, 10);

    if (!Number.isInteger(total) || total < 1) return;

    for (let setNumber = 1; setNumber <= total; setNumber += 1) {
      const setData = executionData?.[executionKey(routineDay, exerciseIndex, setNumber)] || {};

      if (setData.skipped === true) summary.skipped += 1;
      else if (hasSetValue(setData)) summary.completed += 1;
      else summary.unrecorded += 1;
    }
  });

  return summary;
};

/**
 * «Omitir series restantes»: marca como omitidas las series del ejercicio que todavía no tienen
 * ningún dato ni marca, y conserva intactas las ya completadas (y las ya omitidas).
 */
export const skipRemainingSets = ({
  routineDay,
  exerciseIndex,
  prescribedSets,
  executionData
}) => {
  const next = { ...(executionData || {}) };

  for (let setNumber = 1; setNumber <= prescribedSets; setNumber += 1) {
    const key = executionKey(routineDay, exerciseIndex, setNumber);
    const current = next[key] || {};

    if (current.skipped === true || hasSetValue(current)) continue;

    next[key] = { weight: '', reps: '', rir: '', skipped: true };
  }

  return next;
};
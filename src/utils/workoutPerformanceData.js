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
  substitutions = {}
}) => {
  if (schemaVersion !== 1 && schemaVersion !== 2) {
    throw new Error(
      'La versión del formato de ejecución no es válida.'
    );
  }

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
      let executedName = null;
      const rawExecuted =
        schemaVersion === 2
          ? substitutions?.[substitutionKey(routineDay, exerciseIndex)]
          : undefined;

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

      if (completedSets.length > 0 || executedName !== null) {
        exercises.push({
          exercise_index:
            exerciseIndex,

          ...(
            executedName !== null
              ? { substitution: { executed_name: executedName } }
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
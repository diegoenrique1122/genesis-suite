// EVAL · Contrato de «Actualizar evaluación» en el cliente.
// Espejo de las reglas del servidor (versión del cuestionario, datos que faltan, siguiente paso) y utilidades de precarga.
// El servidor decide siempre (genesis_evaluation_summary / genesis_protocol_reevaluation): esto solo explica y precarga.
// Tres versiones distintas que no se confunden:
//   - versión de la app (el código publicado): publicar una nueva NO vuelve a preguntar nada;
//   - versión del cuestionario (QUESTIONNAIRE_VERSION): cambia solo cuando cambian las preguntas que se necesitan;
//   - revisión de la respuesta (survey.answeredRevision): cada respuesta guardada, con su origen.

export const QUESTIONNAIRE_VERSION = 2;
export const NUTRITION_FIELDS = Object.freeze(['goal', 'foods', 'allergies', 'avoid', 'schedule', 'meals', 'activityLevel', 'trainingSessions']);
export const ACTIVITY_LEVELS = Object.freeze(['SEDENTARY', 'LIGHT', 'MODERATE', 'HIGH', 'VERY_HIGH']);
export const MEAL_OPTIONS = Object.freeze(['2', '3', '4', '5', '6']);
export const REASSESSMENT_SCOPES = Object.freeze(['NUTRITION', 'TRAINING', 'WOMENS_PERFORMANCE']);
export const OPEN_STATUSES = Object.freeze(['PENDING_ATHLETE', 'PENDING_COACH']);

const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
const sessions = (value) => /^(0|[1-9]|1[0-4])$/.test(String(value ?? ''));

// Misma regla que private.genesis_nutrition_answers_missing: qué necesita la versión vigente y la respuesta no tiene.
export function missingNutritionFields(answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  return NUTRITION_FIELDS.filter((field) => {
    switch (field) {
      case 'goal': return !text(a.goal, 1, 250);
      case 'foods': return !text(a.foods, 1, 2000);
      case 'allergies': case 'avoid': case 'schedule': return typeof a[field] !== 'string';
      case 'meals': return !MEAL_OPTIONS.includes(String(a.meals ?? ''));
      case 'activityLevel': return !ACTIVITY_LEVELS.includes(a.activityLevel);
      case 'trainingSessions': return !sessions(a.trainingSessions);
      default: return false;
    }
  });
}

export const FIELD_LABELS = Object.freeze({
  goal: 'Objetivo', foods: 'Alimentos', allergies: 'Alergias o intolerancias', avoid: 'Alimentos a evitar',
  schedule: 'Horarios y presupuesto', meals: 'Comidas al día', activityLevel: 'Nivel de actividad', trainingSessions: 'Sesiones por semana',
});

// Motivos que el coach puede elegir. El cambio de objetivo NO es un motivo de esta solicitud: tiene su propio flujo con aprobación.
export const REASSESSMENT_REASONS = Object.freeze([
  { id: 'MISSING_DATA', label: 'Completar datos que faltan', scopes: ['NUTRITION'] },
  { id: 'NUTRITION_UPDATE', label: 'Actualizar nutrición (preferencias, comidas o actividad)', scopes: ['NUTRITION'] },
  { id: 'TRAINING_DATA', label: 'Actualizar datos de entrenamiento', scopes: ['TRAINING'] },
  { id: 'CLARIFY', label: 'Aclarar una respuesta', scopes: ['NUTRITION'] },
  { id: 'COACH_REVIEW', label: 'Revisión del coach (nutrición y entrenamiento)', scopes: ['NUTRITION', 'TRAINING'] },
]);
export const reasonById = (id) => REASSESSMENT_REASONS.find((reason) => reason.id === id) || null;

// Nota enviada al atleta: el motivo elegido va delante de las indicaciones (el servidor guarda una sola nota, máx. 1000).
export function composeRequestNote(reasonLabel, note) {
  const body = String(note ?? '').trim();
  const head = String(reasonLabel ?? '').trim();
  const composed = head ? (body ? `${head}. ${body}` : head) : body;
  return composed.slice(0, 1000);
}

// Siguiente paso único que devuelve el servidor → explicación para coach y atleta y la acción que ofrece la interfaz.
// action: NUTRITION_TAB (coach: abrir Nutrición), SURVEY (atleta: abrir El Arquitecto), ANSWER (atleta: responder aquí),
// REVIEW (coach: revisar respuestas aquí), GOAL_CHANGE (ir al cambio de objetivo), REQUEST (coach: puede solicitar), null.
export const NEXT_STEPS = Object.freeze({
  REASSESSMENT_PENDING_ATHLETE: {
    tone: 'info', action: 'ANSWER',
    coach: 'Esperando la respuesta del atleta. Puedes reemplazar la solicitud (si aún no respondió) o cancelarla.',
    athlete: 'Tu entrenador solicita actualizar tu evaluación. Revisa tus objetivos, actividad y preferencias para preparar una propuesta adaptada a tu situación actual. Tu historial y tu plan vigente se conservarán.',
  },
  REASSESSMENT_PENDING_COACH: {
    tone: 'info', action: 'REVIEW',
    coach: 'El atleta respondió. Revisa sus respuestas y aprueba, no apruebes o cancela.',
    athlete: 'Enviaste tu evaluación. Tu entrenador la revisará; tu plan vigente sigue igual mientras tanto.',
  },
  GOAL_CHANGE_OPEN: {
    tone: 'info', action: 'GOAL_CHANGE',
    coach: 'Hay un cambio de objetivo abierto. Resuélvelo en «Cambio de objetivo» antes de pedir una actualización nutricional.',
    athlete: 'Tienes un cambio de objetivo en curso. Respóndelo en «Cambio de objetivo».',
  },
  NO_COACH: {
    tone: 'warn', action: null,
    coach: 'El atleta no tiene un coach asignado.',
    athlete: 'Todavía no tienes un entrenador asignado. Cuando lo tengas, te indicará los siguientes pasos.',
  },
  NUTRITION_NOT_INCLUDED: {
    tone: 'muted', action: 'REQUEST',
    coach: 'El programa vigente es solo de entrenamiento: no hay propuesta nutricional que preparar. Puedes pedir datos de entrenamiento.',
    athlete: '',
  },
  SURVEY_PENDING: {
    tone: 'warn', action: 'SURVEY',
    coach: 'La encuesta nutricional está pendiente de respuesta del atleta (en El Arquitecto). No hace falta otra solicitud.',
    athlete: 'Completa tu encuesta nutricional en El Arquitecto para que tu entrenador pueda preparar tu propuesta.',
  },
  SURVEY_WAITS_PROGRAM: {
    tone: 'muted', action: null,
    coach: 'La encuesta nutricional se habilita cuando el atleta tenga un programa con nutrición activo y dentro de sus fechas. Activa el programa contratado para continuar.',
    athlete: 'Tu encuesta nutricional se habilitará cuando tu entrenador active tu programa con nutrición.',
  },
  COMPLETE_MISSING: {
    tone: 'warn', action: 'REQUEST',
    coach: 'A la respuesta vigente le faltan datos que pide el cuestionario actual. El atleta ve en El Arquitecto un formulario con solo esos datos; sus demás respuestas y el plan vigente se conservan. Si además quieres revisar otras respuestas, solicita «Actualizar evaluación».',
    athlete: 'Faltan algunos datos que tu encuesta necesita ahora. Complétalos en El Arquitecto: solo se piden los que faltan y tus demás respuestas y tu plan vigente se conservan.',
  },
  PREPARE_PROPOSAL: {
    tone: 'action', action: 'NUTRITION_TAB',
    coach: 'Hay una encuesta válida sin propuesta. No hace falta volver a preguntar: prepara la propuesta desde Nutrición.',
    athlete: 'Tu encuesta está completa. Tu propuesta semanal está pendiente de prepararse.',
  },
  PROPOSAL_BLOCKED: {
    tone: 'warn', action: 'NUTRITION_TAB',
    coach: 'La propuesta automática está bloqueada (licencia, asignación o programa). Revisa el motivo en Nutrición.',
    athlete: 'Tu entrenador revisará tus respuestas antes de preparar una propuesta.',
  },
  PROPOSAL_READY: {
    tone: 'action', action: 'NUTRITION_TAB',
    coach: 'La propuesta está lista como borrador. Revísala en Nutrición: preparar no es aprobar.',
    athlete: 'Tu propuesta semanal está lista y tu entrenador la revisará antes de aprobarla.',
  },
  PROPOSAL_IN_REVIEW: {
    tone: 'info', action: 'NUTRITION_TAB',
    coach: 'La propuesta está en revisión. Apruébala y selecciónala en Nutrición; entra en vigor en su fecha.',
    athlete: 'Tu entrenador está revisando tu propuesta semanal.',
  },
  UP_TO_DATE: {
    tone: 'ok', action: 'REQUEST',
    coach: 'Evaluación al día. Solicita una actualización solo si necesitas datos nuevos.',
    athlete: '',
  },
});
export const nextStepInfo = (code) => NEXT_STEPS[code] || null;

// Pasos en los que el coach tiene algo que hacer: el panel se abre solo para que el siguiente paso no quede oculto.
export const coachNeedsAttention = (code) => ['action', 'warn'].includes(NEXT_STEPS[code]?.tone);

// Pasos que el atleta ve en su panel aunque no haya una solicitud abierta (informan pasos pendientes sin bloquear la plataforma).
export const ATHLETE_INFO_STEPS = Object.freeze(['NO_COACH', 'SURVEY_PENDING', 'SURVEY_WAITS_PROGRAM', 'COMPLETE_MISSING', 'GOAL_CHANGE_OPEN']);

export const ORIGIN_LABELS = Object.freeze({
  SURVEY: 'Encuesta', REASSESSMENT: 'Actualización de evaluación', GOAL_CHANGE: 'Cambio de objetivo', ACTIVITY_UPDATE: 'Actualización de actividad',
  MISSING_UPDATE: 'Datos que faltaban',
});
// Sin origen: respuesta anterior a EVAL (alta inicial). Con un origen que esta versión no conoce: no se presenta como alta.
export const originLabel = (origin) => ORIGIN_LABELS[origin?.kind] || (origin?.kind ? 'Otra actualización' : 'Alta inicial');

// EVAL.5 · Datos que faltan (universal). Cuando el cuestionario vigente necesita un dato que la última respuesta no tiene, el
// atleta aporta SOLO esos datos (el servidor indica cuáles en survey.missing y los vuelve a validar con la misma regla).
// Solo viajan los campos que faltan; nunca se reenvían ni se pisan las demás respuestas.
export function missingAnswersPayload(values, missing = []) {
  const out = {};
  for (const field of missing) {
    const value = values?.[field];
    out[field] = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  }
  return out;
}
// ¿Queda completa la respuesta con lo aportado? Campos conocidos: misma regla que el servidor. Un campo que esta versión de la
// app no conoce (pregunta nueva publicada antes que la app): texto no vacío; el servidor decide.
export function missingAnswersComplete(previous, values, missing = []) {
  const payload = missingAnswersPayload(values, missing);
  const stillMissing = missingNutritionFields({ ...(previous && typeof previous === 'object' ? previous : {}), ...payload });
  return missing.length > 0 && missing.every((field) => (NUTRITION_FIELDS.includes(field)
    ? !stillMissing.includes(field)
    : payload[field].trim().length > 0));
}

// Precarga del formulario del atleta: respuestas anteriores (nunca se envían solas) y valores neutros donde falta el dato.
// No inventa valores: lo que falta queda vacío y se resalta.
export function prefillAnswers(previous, { goalText = '' } = {}) {
  const n = previous?.nutrition?.answers || {};
  const t = previous?.training?.answers || {};
  const str = (value) => (typeof value === 'string' ? value : '');
  return {
    nutrition: {
      goal: str(n.goal) || goalText || '',
      foods: str(n.foods), allergies: str(n.allergies), avoid: str(n.avoid), schedule: str(n.schedule),
      meals: MEAL_OPTIONS.includes(String(n.meals ?? '')) ? String(n.meals) : '',
      activityLevel: ACTIVITY_LEVELS.includes(n.activityLevel) ? n.activityLevel : '',
      trainingSessions: sessions(n.trainingSessions) ? String(n.trainingSessions) : '',
    },
    training: {
      experience: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].includes(t.experience) ? t.experience : '',
      daysPerWeek: /^[1-7]$/.test(String(t.daysPerWeek ?? '')) ? String(t.daysPerWeek) : '',
      sessionMinutes: /^(20|[3-9][0-9]|1[0-7][0-9]|180)$/.test(String(t.sessionMinutes ?? '')) ? String(t.sessionMinutes) : '',
      equipment: str(t.equipment), limitations: str(t.limitations),
    },
    womensPerformance: { openApp: false },
  };
}

// Respuestas que se envían: solo las de los módulos solicitados. La precarga deja vacíos ('') los módulos no pedidos y el
// servidor (private.genesis_protocol_training_base, IMMUTABLE) convierte días, minutos y sesiones a entero: un '' de un módulo
// no solicitado haría fallar el envío (22P02) y además se guardaría como respuesta. Lo no solicitado no viaja ni se guarda.
export const SCOPE_ANSWER_KEYS = Object.freeze({ NUTRITION: 'nutrition', TRAINING: 'training', WOMENS_PERFORMANCE: 'womensPerformance' });
export function answersForScopes(values, scopes = []) {
  const out = {};
  for (const scope of scopes) {
    const key = SCOPE_ANSWER_KEYS[scope];
    if (key && values?.[key]) out[key] = values[key];
  }
  return out;
}

// Qué datos se revisan según el alcance (lo ve el coach antes de enviar y el atleta en su formulario).
export function dataToReview(scopes, missing = []) {
  const out = [];
  if (scopes.includes('NUTRITION')) {
    out.push({ scope: 'NUTRITION', fields: NUTRITION_FIELDS.map((field) => ({ field, label: FIELD_LABELS[field], missing: missing.includes(field) })) });
  }
  if (scopes.includes('TRAINING')) out.push({ scope: 'TRAINING', fields: ['Experiencia', 'Días por semana', 'Minutos por sesión', 'Equipamiento', 'Limitaciones'].map((label) => ({ field: label, label, missing: false })) });
  if (scopes.includes('WOMENS_PERFORMANCE')) out.push({ scope: 'WOMENS_PERFORMANCE', fields: [{ field: 'openApp', label: 'Invitación voluntaria a Women’s Performance', missing: false }] });
  return out;
}

// Códigos del servidor → mensaje accionable (ES; la interfaz lo traduce con uiText).
export const EVALUATION_ERRORS = Object.freeze({
  PROTOCOL_REASSESSMENT_ALREADY_OPEN: 'Ya hay una solicitud abierta para este atleta: continúa con ella, reemplázala o cancélala.',
  PROTOCOL_REASSESSMENT_STALE: 'La solicitud cambió en otra sesión (respondida, reemplazada o cancelada). Recarga para ver su estado actual.',
  PROTOCOL_REASSESSMENT_NOTE_REQUIRED: 'Escribe un motivo o unas indicaciones antes de continuar.',
  PROTOCOL_REASSESSMENT_SCOPES_INVALID: 'Selecciona al menos un módulo válido.',
  PROTOCOL_REASSESSMENT_NUTRITION_INVALID: 'Completa los campos nutricionales obligatorios: objetivo, alimentos, alergias, comidas, actividad y sesiones.',
  PROTOCOL_REASSESSMENT_TRAINING_INVALID: 'Completa los campos de entrenamiento obligatorios: experiencia, días, minutos y equipamiento.',
  PROTOCOL_REASSESSMENT_WOMENS_INVALID: 'Women’s Performance solo puede solicitarse para un perfil femenino y requiere confirmación.',
  PROTOCOL_REASSESSMENT_ASSIGNMENT_CHANGED: 'El atleta ya no está asignado al mismo coach. Cancela esta solicitud y crea una nueva.',
  PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN: 'Hay un cambio de objetivo abierto. Resuélvelo antes de pedir una actualización nutricional (puedes pedir solo entrenamiento).',
  PROTOCOL_REASSESSMENT_REPLACE_FORBIDDEN: 'El atleta ya respondió: revisa sus respuestas (aprobar, no aprobar o cancelar) antes de pedir otra cosa.',
  PROTOCOL_REASSESSMENT_SUBMIT_FORBIDDEN: 'Esta solicitud ya no admite respuestas. Recarga para ver su estado actual.',
  PROTOCOL_REASSESSMENT_COACH_REQUIRED: 'Solo el coach asignado puede hacer esto, y el atleta debe haber completado su alta.',
  PROTOCOL_REASSESSMENT_FORBIDDEN: 'No tienes acceso a la evaluación de este atleta.',
  NUTRITION_SURVEY_REASSESSMENT_OPEN: 'Hay una actualización de evaluación abierta: respóndela desde tu panel principal («Revisar mi evaluación»).',
  NUTRITION_SURVEY_GOAL_CHANGE_OPEN: 'Hay un cambio de objetivo abierto: resuélvelo primero en «Cambio de objetivo».',
  NUTRITION_SURVEY_STALE: 'La encuesta cambió en otra sesión. Recarga para ver su estado actual.',
  NUTRITION_SURVEY_NOTHING_MISSING: 'Tu encuesta ya tiene todos los datos que se necesitan: no falta nada por completar.',
  NUTRITION_SURVEY_INVALID: 'Revisa los datos: completa cada campo obligatorio con un valor válido.',
  GOAL_CHANGE_REASSESSMENT_OPEN: 'Hay una actualización de evaluación nutricional abierta. Resuélvela antes de solicitar un cambio de objetivo.',
});
export const evaluationError = (error, fallback) => {
  const code = String(error?.message ?? error ?? '').match(/[A-Z][A-Z_]{5,}/)?.[0];
  return EVALUATION_ERRORS[code] || fallback;
};

// Semáforo (Estado global del protocolo): controla revisión y acceso al registro de entrenamientos. No reinicia evaluaciones,
// no borra planes y no cambia objetivos. Volver a «Nuevo» desde otro estado está retirado (lo rechaza el servidor).
export function routineStatusOptions(current) {
  return [
    { value: 'NEW', label: '🔴 Nuevo / Incompleto', disabled: true, hidden: current !== 'NEW' },
    { value: 'PENDING_AUDIT', label: '🔒 Bloqueado (En Auditoría)', disabled: false, hidden: false },
    { value: 'APPROVED', label: '✅ Aprobado (Desbloqueado)', disabled: false, hidden: false },
  ].filter((option) => !option.hidden);
}

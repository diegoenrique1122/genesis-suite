// F7.4 de diciembre (entregable B) · Especificación de cada pregunta (tipo de control, límites, bloque del resumen y etiqueta
// de siempre), regla para ofrecer una respuesta anterior como «Sigue igual» y aviso de alergia por aclarar.
import { MEAL_OPTIONS } from '../../utils/evaluationContract.js';
import { parseNutritionRestrictions } from '../../utils/nutritionOptimizer.js';
import {
  ACTIVITY_CHOICES, EXPERIENCE_CHOICES, MEAL_CHOICES, SESSION_MINUTE_CHOICES, SESSION_QUICK, TRAINING_DAY_CHOICES,
  validMinutes, validSessions,
} from '../../utils/questionnaireChoices.js';

// Etiquetas de siempre (uiText): el nombre accesible de cada pregunta no cambia respecto de la versión base.
export const QUESTION_SPECS = Object.freeze({
  goal: { kind: 'text', max: 250, block: 'goal', label: '¿Qué objetivo quieres acordar con tu entrenador?' },
  foods: { kind: 'chips', max: 2000, block: 'food', label: 'Alimentos que disfrutas y puedes conseguir', grouped: true, other: 'otherFood', hint: 'foodsHint' },
  allergies: { kind: 'chips', max: 1000, block: 'food', label: 'Alergias o intolerancias', none: true, other: 'otherAllergy', hint: 'noneHint' },
  avoid: { kind: 'chips', max: 1000, block: 'food', label: 'Alimentos que prefieres evitar', grouped: true, none: true, other: 'otherAvoid', hint: 'avoidHint' },
  activityLevel: { kind: 'cards', block: 'activity', label: 'Nivel de actividad habitual', hint: 'activityHint', choices: ACTIVITY_CHOICES },
  trainingSessions: { kind: 'quick', block: 'activity', label: 'Sesiones de entrenamiento por semana', hint: 'sessionsHint', options: SESSION_QUICK, other: { min: 0, max: 14, step: 1 } },
  meals: { kind: 'quick', block: 'routine', label: 'Comidas al día', options: MEAL_CHOICES },
  schedule: { kind: 'textarea', max: 1000, block: 'routine', label: 'Horarios, presupuesto y tiempo disponible para cocinar' },
  experience: { kind: 'cards', block: 'training', label: 'Experiencia de entrenamiento', choices: EXPERIENCE_CHOICES },
  daysPerWeek: { kind: 'quick', block: 'training', label: 'Días disponibles por semana', options: TRAINING_DAY_CHOICES },
  sessionMinutes: { kind: 'quick', block: 'training', label: 'Minutos disponibles por sesión', options: SESSION_MINUTE_CHOICES, other: { min: 20, max: 180, step: 10 } },
  equipment: { kind: 'textarea', max: 1000, block: 'training', label: 'Equipamiento disponible', placeholder: 'Gimnasio, mancuernas, bandas, peso corporal…' },
  limitations: { kind: 'textarea', max: 2000, block: 'training', label: 'Lesiones, molestias o limitaciones actuales' },
});

// Aviso de alergia por aclarar: aparece exactamente cuando El Arquitecto dejará alguna alergia sin reconocer (misma función del
// motor; sin menú hasta que el entrenador la aclare). Un texto vacío nunca equivale a «ninguna»: lo bloquea la validación.
export const needsAllergyReview = (text) => parseNutritionRestrictions({ allergies: typeof text === 'string' ? text : '' })
  .unrecognizedAllergies.length > 0;

// Una respuesta anterior solo se ofrece como «Sigue igual» si es válida con la regla de siempre; si no, la pregunta se abre.
export function validPrevious(field, value) {
  const text = value === null || value === undefined ? '' : String(value);
  const spec = QUESTION_SPECS[field];
  if (!spec || text.trim() === '') return '';
  if (field === 'trainingSessions') return validSessions(text) ? text : '';
  if (field === 'meals') return MEAL_OPTIONS.includes(text) ? text : '';
  if (field === 'daysPerWeek') return /^[1-7]$/.test(text) ? text : '';
  if (field === 'sessionMinutes') return validMinutes(text) ? text : '';
  if (spec.kind === 'cards') return spec.choices.some((choice) => choice.value === text) ? text : '';
  return typeof value === 'string' ? value : '';
}

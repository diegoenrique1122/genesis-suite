import { emptyDraftForm, emptyMeal, emptyItem } from '../services/nutritionPlanService.js';

export function surveyDraft(survey) {
  const a = survey.latest?.answers;
  if (!a || survey.pending) return null;
  const foods = [...new Set(a.foods.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];
  const meals = Number(a.meals);
  if (!foods.length || !Number.isInteger(meals) || meals < 2 || meals > 6) return null;
  return {
    ...emptyDraftForm(),
    title: 'Propuesta desde encuesta ' + survey.latest.revision,
    note: [
      'Encuesta ' + survey.latest.revision + ' · ' + survey.latest.answeredAt,
      'Objetivo declarado: ' + a.goal,
      'Alergias o intolerancias declaradas: ' + a.allergies,
      'Evitar: ' + a.avoid,
      'Horarios y disponibilidad: ' + a.schedule,
      'Validar selección de alimentos, cantidades, preparación, objetivos y horarios antes de enviar a revisión.',
    ].join('\n'),
    meals: Array.from({ length: meals }, (_, index) => ({
      ...emptyMeal(),
      title: 'Comida ' + (index + 1),
      items: foods.filter((_, position) => position % meals === index).map((foodName) => ({ ...emptyItem(), foodName })),
    })).map((meal) => meal.items.length ? meal : { ...meal, items: [emptyItem()] }),
  };
}

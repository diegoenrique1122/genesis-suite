import { buildSevenDayNutritionDraft } from './nutritionProposal.js';
import { applyAllergyClarifications, parseNutritionRestrictions } from './nutritionOptimizer.js';
import { legacyFoodPreferences } from './legacyFoodPreferences.js';

export function surveyDraft(survey, catalog = [], clarifications = []) {
  return buildSevenDayNutritionDraft({
    survey,
    profile: survey?.profile || {},
    foodGroups: legacyFoodPreferences(survey?.legacyPreferences),
    catalog,
    clarifications,
  });
}

// Términos de alergia no reconocidos que siguen sin aclaración registrada en la propuesta de esa misma revisión.
export function pendingAllergyTerms(answers, proposal = null, revision = null) {
  if (!answers) return [];
  const clarifications = proposal && proposal.surveyRevision === revision ? proposal.allergyClarifications ?? [] : [];
  return applyAllergyClarifications(parseNutritionRestrictions(answers), clarifications).unrecognizedAllergies;
}

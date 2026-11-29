import { buildSevenDayNutritionDraft } from './nutritionProposal.js';
import { legacyFoodPreferences } from './legacyFoodPreferences.js';

export function surveyDraft(survey) {
  return buildSevenDayNutritionDraft({
    survey,
    profile: survey?.profile || {},
    foodGroups: legacyFoodPreferences(survey?.legacyPreferences),
  });
}

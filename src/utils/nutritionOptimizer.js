import { catalogFoodToDraftItem } from './nutritionCatalog.js';

const normalized = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const round = (value, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const ALLERGEN_TERMS = Object.freeze({
  MILK: ['leche', 'lacteo', 'lacteos', 'lactosa', 'milk', 'dairy'],
  EGG: ['huevo', 'huevos', 'egg'],
  FISH: ['pescado', 'atun', 'salmon', 'fish', 'tuna'],
  SHELLFISH: ['marisco', 'mariscos', 'camaron', 'camarones', 'langostino', 'shellfish'],
  TREE_NUT: ['nuez', 'nueces', 'almendra', 'almendras', 'frutos secos', 'tree nut'],
  PEANUT: ['mani', 'cacahuate', 'cacahuetes', 'peanut'],
  WHEAT: ['trigo', 'wheat'],
  SOY: ['soja', 'soya', 'soy'],
  SESAME: ['sesamo', 'ajonjoli', 'sesame'],
  GLUTEN: ['gluten'],
});

const NONE = new Set(['', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na']);

export function parseNutritionRestrictions({ allergies = '', avoid = '' } = {}) {
  const allergyText = normalized(allergies);
  const allergenTags = Object.entries(ALLERGEN_TERMS)
    .filter(([, terms]) => terms.some((term) => allergyText.includes(term)))
    .map(([tag]) => tag);
  const avoidTerms = String(avoid || '').split(/[,;\n]/).map(normalized).filter((term) => !NONE.has(term) && term.length >= 3);
  return { allergenTags, avoidTerms, rawAllergies: allergies, rawAvoid: avoid };
}

export function foodRestrictionConflicts(food, restrictions = {}) {
  if (!food) return [];
  const conflicts = [];
  const allergenTags = restrictions.allergenTags || [];
  for (const allergen of food.allergens || []) {
    if (allergenTags.includes(allergen)) conflicts.push(`ALLERGEN:${allergen}`);
  }
  const searchable = normalized([food.name, food.description, ...(food.aliases || [])].join(' '));
  for (const term of restrictions.avoidTerms || []) {
    if (searchable.includes(term)) conflicts.push(`AVOID:${term}`);
  }
  return [...new Set(conflicts)];
}

export function safeFoodSubstitutions(food, catalog = [], restrictions = {}) {
  if (!food) return [];
  return catalog.filter((candidate) => candidate.sourceCode !== food.sourceCode
    && candidate.category === food.category && foodRestrictionConflicts(candidate, restrictions).length === 0);
}

export function nutritionDayTotals(form) {
  const targets = {
    calories: number(form?.calories), protein: number(form?.protein), carbs: number(form?.carbs), fat: number(form?.fat),
  };
  const days = new Map();
  for (const meal of form?.meals || []) {
    const weekDay = Number(meal.weekDay || 0);
    if (!days.has(weekDay)) days.set(weekDay, { weekDay, calories: 0, protein: 0, carbs: 0, fat: 0, unknownItems: 0 });
    const day = days.get(weekDay);
    for (const item of meal.items || []) {
      if (['calories', 'protein', 'carbs', 'fat'].some((key) => item[key] === '' || item[key] === null || item[key] === undefined)) {
        day.unknownItems += 1;
        continue;
      }
      for (const key of ['calories', 'protein', 'carbs', 'fat']) day[key] += number(item[key]);
    }
  }
  return [...days.values()].sort((a, b) => a.weekDay - b.weekDay).map((day) => {
    const rounded = { ...day };
    for (const key of ['calories', 'protein', 'carbs', 'fat']) rounded[key] = round(day[key]);
    rounded.deviation = Object.fromEntries(['calories', 'protein', 'carbs', 'fat'].map((key) => [key,
      targets[key] > 0 ? round((rounded[key] - targets[key]) / targets[key] * 100) : null]));
    rounded.withinTolerance = rounded.unknownItems === 0
      && ['protein', 'carbs', 'fat'].every((key) => Math.abs(rounded.deviation[key] ?? 100) <= 10);
    return rounded;
  });
}

const MACRO_GROUPS = Object.freeze([
  { macro: 'protein', categories: ['PROTEIN', 'DAIRY'] },
  { macro: 'carbs', categories: ['CARBOHYDRATE', 'FRUIT'] },
  { macro: 'fat', categories: ['FAT'] },
]);

export function optimizeNutritionDraft(form, catalog = [], restrictions = form?.surveyRestrictions || {}) {
  const next = structuredClone(form);
  const catalogBySource = new Map(catalog.map((food) => [food.sourceCode, food]));
  const targets = { protein: number(next.protein), carbs: number(next.carbs), fat: number(next.fat) };
  const conflicts = [];

  for (const meal of next.meals || []) {
    for (const item of meal.items || []) {
      const food = catalogBySource.get(item.sourceReference);
      const reasons = foodRestrictionConflicts(food, restrictions);
      if (reasons.length) conflicts.push({ weekDay: meal.weekDay, meal: meal.title, food: food.name, sourceCode: food.sourceCode, reasons,
        substitutions: safeFoodSubstitutions(food, catalog, restrictions).map((candidate) => candidate.sourceCode) });
    }
  }
  if (conflicts.length) return { form: next, days: nutritionDayTotals(next), conflicts, optimized: false };

  for (const weekDay of [...new Set((next.meals || []).map((meal) => Number(meal.weekDay || 0)))]) {
    const dayMeals = next.meals.filter((meal) => Number(meal.weekDay || 0) === weekDay);
    for (let pass = 0; pass < 4; pass += 1) {
      for (const group of MACRO_GROUPS) {
        const all = dayMeals.flatMap((meal) => meal.items.map((item) => ({ meal, item, food: catalogBySource.get(item.sourceReference) })))
          .filter((entry) => entry.food && entry.item.unit === 'G');
        const adjustable = all.filter((entry) => group.categories.includes(entry.food.category));
        if (!adjustable.length || targets[group.macro] <= 0) continue;
        const fixedContribution = all.filter((entry) => !group.categories.includes(entry.food.category))
          .reduce((total, entry) => total + number(entry.item[group.macro]), 0);
        const currentContribution = adjustable.reduce((total, entry) => total + number(entry.item[group.macro]), 0);
        if (currentContribution <= 0) continue;
        const desiredContribution = Math.max(0, targets[group.macro] - fixedContribution);
        const factor = desiredContribution / currentContribution;
        for (const entry of adjustable) {
          const defaultGrams = number(entry.food.defaultGrams) || number(entry.item.quantity);
          const grams = Math.max(defaultGrams * 0.35, Math.min(defaultGrams * 3, number(entry.item.quantity) * factor));
          const preparation = entry.item.preparation;
          Object.assign(entry.item, catalogFoodToDraftItem(entry.food, grams));
          entry.item.preparation = preparation;
        }
      }
    }
    for (const meal of dayMeals) {
      for (const item of meal.items) {
        const food = catalogBySource.get(item.sourceReference);
        if (!food || item.unit !== 'G') continue;
        const practicalGrams = Math.max(5, Math.round(number(item.quantity) / 5) * 5);
        const preparation = item.preparation;
        Object.assign(item, catalogFoodToDraftItem(food, practicalGrams));
        item.preparation = preparation;
      }
    }
  }

  const days = nutritionDayTotals(next);
  return { form: next, days, conflicts: [], optimized: true };
}


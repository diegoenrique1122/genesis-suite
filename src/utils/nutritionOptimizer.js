// Optimizador y restricciones de El Arquitecto (F5.4, ampliado en F2).
// - Restricciones: alérgenos reconocidos, alergias NO reconocidas (requieren revisión: nunca equivalen a «ninguna»),
//   alimentos a evitar y el rechazo de suplementos (distinto de una alergia a la leche).
// - Optimizador determinista: mismas entradas → mismas cantidades. Respeta comidas fijadas (candados), cantidades no negativas,
//   límites respecto a la ración del catálogo y redondeo a 5 g. Devuelve desviaciones por comida y día, datos desconocidos y el
//   estado de la solución; un día con nutrientes desconocidos nunca se declara cuadrado y null nunca se convierte en 0.
import { catalogFoodToDraftItem } from './nutritionCatalog.js';
import { DEFAULT_PRECISION_MODE, OPTIMIZER_BOUNDS, PRECISION_MODES, ROUNDING } from './nutritionRules.js';
import { formMealSlots, slotKey } from './nutritionSlots.js';

const normalized = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const isKnown = (value) => value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value));
const number = (value) => (isKnown(value) ? Number(value) : 0);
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

const NONE = new Set(['', 'ninguna', 'ninguno', 'ningun', 'no', 'none', 'n/a', 'na', 'nada', 'sin alergias', 'no tengo', 'ninguna conocida']);
// Rechazo de suplementos: preferencia, no alergia. No crea etiquetas de alérgenos.
const SUPPLEMENT_TERMS = ['suplemento', 'suplementos', 'proteina en polvo', 'batido de proteina', 'batidos de proteina', 'supplement', 'supplements', 'protein powder'];

// Fragmentos de un texto libre: conjunciones «y/e/and» primero (así «\ny » cuenta entero, igual que en PostgreSQL, que toma la
// coincidencia más larga), después comas, punto y coma, saltos de línea y barras.
const fragments = (text) => normalized(text).split(/\s+y\s+|\s+e\s+|\s+and\s+|[,;\n/]/).map((part) => part.trim()).filter(Boolean);

export function parseNutritionRestrictions({ allergies = '', avoid = '' } = {}) {
  const allergyText = normalized(allergies);
  const allergenTags = Object.entries(ALLERGEN_TERMS)
    .filter(([, terms]) => terms.some((term) => allergyText.includes(term)))
    .map(([tag]) => tag);
  // Cada fragmento de alergias que no es «ninguna» ni contiene un término conocido queda como NO reconocido (sin repetir, en
  // orden de aparición). Un texto que en conjunto dice «ninguna» («N/A», «no tengo») no se trocea. Espejo exacto en servidor:
  // private.genesis_nutrition_unrecognized_allergies (paridad probada en scripts/lab/f2-engine-parity.mjs).
  const unrecognizedAllergies = NONE.has(allergyText) ? [] : [...new Set(fragments(allergies)
    .filter((part) => !NONE.has(part) && !Object.values(ALLERGEN_TERMS).some((terms) => terms.some((term) => part.includes(term)))))];
  const avoidParts = String(avoid || '').split(/[,;\n]/).map(normalized).filter((term) => !NONE.has(term) && term.length >= 3);
  const supplementPreference = avoidParts.some((part) => SUPPLEMENT_TERMS.some((term) => part.includes(term))) ? 'DECLINED' : null;
  const avoidTerms = avoidParts.filter((part) => !SUPPLEMENT_TERMS.some((term) => part.includes(term)));
  return { allergenTags, unrecognizedAllergies, avoidTerms, supplementPreference, rawAllergies: allergies, rawAvoid: avoid };
}

export const ALLERGEN_TAGS = Object.freeze(Object.keys(ALLERGEN_TERMS));

// Aclaraciones registradas por el coach para alergias no reconocidas: cada término aclarado deja de estar pendiente y aporta
// sus alérgenos y/o se excluye como alimento a evitar. Un término sin aclarar sigue pendiente (ficha de revisión, sin menú).
export function applyAllergyClarifications(restrictions, clarifications = []) {
  const byTerm = new Map((clarifications || []).map((c) => [normalized(c.term), c]));
  const clarified = restrictions.unrecognizedAllergies.filter((term) => byTerm.has(term));
  const allergenTags = [...new Set([...restrictions.allergenTags, ...clarified.flatMap((term) => byTerm.get(term).allergenTags || [])
    .filter((tag) => ALLERGEN_TAGS.includes(tag))])];
  const avoidTerms = [...new Set([...restrictions.avoidTerms, ...clarified.filter((term) => byTerm.get(term).avoid)])];
  return {
    ...restrictions, allergenTags, avoidTerms,
    unrecognizedAllergies: restrictions.unrecognizedAllergies.filter((term) => !byTerm.has(term)),
    clarifiedAllergies: clarified,
  };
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

// Sustitutos de la misma categoría sin conflictos conocidos, en orden estable (nombre y código).
export function safeFoodSubstitutions(food, catalog = [], restrictions = {}) {
  if (!food) return [];
  return catalog.filter((candidate) => candidate.sourceCode !== food.sourceCode
    && candidate.category === food.category && foodRestrictionConflicts(candidate, restrictions).length === 0)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es') || String(a.sourceCode).localeCompare(String(b.sourceCode)));
}

const toleranceFor = (precisionMode, fallback = 10) => {
  if (precisionMode === undefined || precisionMode === null) return fallback;
  return PRECISION_MODES[precisionMode] ? PRECISION_MODES[precisionMode].tolerancePct : fallback;
};

// Totales por día con datos desconocidos visibles. tolerancePct = null (HABITS) → el día no se evalúa.
export function nutritionDayTotals(form, { tolerancePct = 10 } = {}) {
  const targets = { calories: form?.calories, protein: form?.protein, carbs: form?.carbs, fat: form?.fat };
  const days = new Map();
  for (const meal of form?.meals || []) {
    const weekDay = Number(meal.weekDay || 0);
    if (!days.has(weekDay)) days.set(weekDay, { weekDay, calories: 0, protein: 0, carbs: 0, fat: 0, unknownItems: 0, meals: 0 });
    const day = days.get(weekDay);
    day.meals += 1;
    for (const item of meal.items || []) {
      if (['calories', 'protein', 'carbs', 'fat'].some((key) => !isKnown(item[key]))) {
        day.unknownItems += 1;
        continue;
      }
      for (const key of ['calories', 'protein', 'carbs', 'fat']) day[key] += Number(item[key]);
    }
  }
  return [...days.values()].sort((a, b) => a.weekDay - b.weekDay).map((day) => {
    const rounded = { ...day };
    for (const key of ['calories', 'protein', 'carbs', 'fat']) rounded[key] = round(day[key]);
    rounded.deviation = Object.fromEntries(['calories', 'protein', 'carbs', 'fat'].map((key) => [key,
      isKnown(targets[key]) && Number(targets[key]) > 0 ? round((rounded[key] - Number(targets[key])) / Number(targets[key]) * 100) : null]));
    if (tolerancePct === null) {
      rounded.withinTolerance = null;
      rounded.status = 'NOT_EVALUATED';
    } else {
      const keys = ['protein', 'carbs', 'fat'];
      rounded.withinTolerance = rounded.unknownItems === 0 && keys.every((key) => Math.abs(rounded.deviation[key] ?? 100) <= tolerancePct);
      rounded.status = rounded.unknownItems > 0 ? 'UNKNOWN_NUTRIENTS' : rounded.withinTolerance ? 'WITHIN_TOLERANCE' : 'APPROXIMATE';
    }
    return rounded;
  });
}

// Totales de cada comida y desviación frente a un reparto equilibrado del día (informativo, no se fuerza).
export function nutritionMealDeviations(form) {
  const slots = formMealSlots(form?.meals || []);
  const perDay = {};
  slots.forEach((slot) => { perDay[slot.weekDay] = (perDay[slot.weekDay] || 0) + 1; });
  return (form?.meals || []).map((meal, index) => {
    const totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    let unknownItems = 0;
    for (const item of meal.items || []) {
      if (['calories', 'protein', 'carbs', 'fat'].some((key) => !isKnown(item[key]))) { unknownItems += 1; continue; }
      for (const key of Object.keys(totals)) totals[key] += Number(item[key]);
    }
    const share = perDay[slots[index].weekDay] || 1;
    const deviation = Object.fromEntries(Object.keys(totals).map((key) => {
      const target = isKnown(form?.[key]) && Number(form[key]) > 0 ? Number(form[key]) / share : null;
      return [key, target ? round((totals[key] - target) / target * 100) : null];
    }));
    return { key: slotKey(slots[index]), weekDay: slots[index].weekDay, title: meal.title, totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round(v)])), unknownItems, deviation };
  });
}

const MACRO_GROUPS = Object.freeze([
  { macro: 'protein', categories: ['PROTEIN', 'DAIRY'] },
  { macro: 'carbs', categories: ['CARBOHYDRATE', 'FRUIT'] },
  { macro: 'fat', categories: ['FAT'] },
]);

const refreshCatalogItem = (item, food, grams) => {
  const preparation = item.preparation;
  Object.assign(item, catalogFoodToDraftItem(food, grams));
  item.preparation = preparation;
};

// options.lockedSlots: claves de comidas fijadas (además de meal.locked). options.precisionMode: tolerancia del estado.
export function optimizeNutritionDraft(form, catalog = [], restrictions = form?.surveyRestrictions || {}, options = {}) {
  const next = structuredClone(form);
  const catalogBySource = new Map(catalog.map((food) => [food.sourceCode, food]));
  const targets = { protein: number(next.protein), carbs: number(next.carbs), fat: number(next.fat) };
  const precisionMode = options.precisionMode ?? form?.precisionMode ?? DEFAULT_PRECISION_MODE;
  const tolerancePct = toleranceFor(precisionMode);
  const slots = formMealSlots(next.meals || []);
  const lockedSlots = new Set(options.lockedSlots || []);
  (next.meals || []).forEach((meal, index) => { if (meal.locked) lockedSlots.add(slotKey(slots[index])); });
  const isLocked = (meal) => lockedSlots.has(slotKey(slots[(next.meals || []).indexOf(meal)]));
  const conflicts = [];

  for (const meal of next.meals || []) {
    for (const item of meal.items || []) {
      const food = catalogBySource.get(item.sourceReference);
      const reasons = foodRestrictionConflicts(food, restrictions);
      if (reasons.length) conflicts.push({ type: 'RESTRICTION', weekDay: meal.weekDay, meal: meal.title, food: food.name, sourceCode: food.sourceCode, reasons,
        substitutions: safeFoodSubstitutions(food, catalog, restrictions).map((candidate) => candidate.sourceCode) });
    }
  }
  const result = (optimized, solution) => {
    const days = nutritionDayTotals(next, { tolerancePct });
    return { form: next, days, meals: nutritionMealDeviations(next), conflicts, optimized, solution: solution ?? summarize(days), precisionMode, tolerancePct, lockedSlots: [...lockedSlots].sort() };
  };
  if (conflicts.some((c) => c.type === 'RESTRICTION')) return result(false, 'BLOCKED_BY_RESTRICTIONS');

  const weekDays = [...new Set((next.meals || []).map((meal) => Number(meal.weekDay || 0)))].sort((a, b) => a - b);
  for (const weekDay of weekDays) {
    const dayMeals = next.meals.filter((meal) => Number(meal.weekDay || 0) === weekDay);
    // Lo fijado no se toca: si ya supera el objetivo de un macronutriente, el resto no puede compensarlo.
    for (const group of MACRO_GROUPS) {
      if (targets[group.macro] <= 0 || tolerancePct === null) continue;
      const lockedContribution = dayMeals.filter(isLocked).flatMap((meal) => meal.items).reduce((total, item) => total + number(item[group.macro]), 0);
      if (lockedContribution > targets[group.macro] * (1 + tolerancePct / 100)) {
        conflicts.push({ type: 'LOCKED_EXCEEDS_TARGET', weekDay, macro: group.macro, locked: round(lockedContribution), target: targets[group.macro] });
      }
    }
    // HÁBITOS: sin ajuste numérico (raciones de referencia); solo el redondeo práctico de abajo.
    for (let pass = 0; tolerancePct !== null && pass < OPTIMIZER_BOUNDS.passes; pass += 1) {
      for (const group of MACRO_GROUPS) {
        const all = dayMeals.flatMap((meal) => meal.items.map((item) => ({ meal, item, food: catalogBySource.get(item.sourceReference) })))
          .filter((entry) => entry.food && entry.item.unit === 'G' && isKnown(entry.item[group.macro]));
        const adjustable = all.filter((entry) => !isLocked(entry.meal) && group.categories.includes(entry.food.category));
        if (!adjustable.length || targets[group.macro] <= 0) continue;
        const fixedContribution = all.filter((entry) => isLocked(entry.meal) || !group.categories.includes(entry.food.category))
          .reduce((total, entry) => total + number(entry.item[group.macro]), 0);
        const currentContribution = adjustable.reduce((total, entry) => total + number(entry.item[group.macro]), 0);
        if (currentContribution <= 0) continue;
        const desiredContribution = Math.max(0, targets[group.macro] - fixedContribution);
        const factor = desiredContribution / currentContribution;
        for (const entry of adjustable) {
          const defaultGrams = number(entry.food.defaultGrams) || number(entry.item.quantity);
          const grams = Math.max(defaultGrams * OPTIMIZER_BOUNDS.minFactor, Math.min(defaultGrams * OPTIMIZER_BOUNDS.maxFactor, number(entry.item.quantity) * factor));
          refreshCatalogItem(entry.item, entry.food, grams);
        }
      }
    }
    for (const meal of dayMeals) {
      if (isLocked(meal)) continue;
      for (const item of meal.items) {
        const food = catalogBySource.get(item.sourceReference);
        if (!food || item.unit !== 'G') continue;
        const practicalGrams = Math.max(ROUNDING.foodGramsMin, Math.round(number(item.quantity) / ROUNDING.foodGramsStep) * ROUNDING.foodGramsStep);
        refreshCatalogItem(item, food, practicalGrams);
      }
    }
  }
  return result(true, conflicts.some((c) => c.type === 'LOCKED_EXCEEDS_TARGET') ? 'INFEASIBLE' : undefined);
}

function summarize(days) {
  if (!days.length) return 'EMPTY';
  if (days.every((day) => day.status === 'NOT_EVALUATED')) return 'NOT_EVALUATED';
  if (days.some((day) => day.status === 'UNKNOWN_NUTRIENTS')) return 'UNKNOWN_NUTRIENTS';
  if (days.every((day) => day.status === 'WITHIN_TOLERANCE')) return 'WITHIN_TOLERANCE';
  return 'APPROXIMATE';
}

// Precedencia del servidor (genesis_nutrition_read_weekly): las comidas del día concreto si existen; si no, las de week_day 0.
// Dentro del día elegido, el conjunto completo del tipo pedido si existe; si no, EVERY_DAY. Nunca se mezclan conjuntos.
export function resolveMealsForDay(meals = [], weekDay, dayType = 'EVERY_DAY') {
  const dayOf = (meal) => Number(meal.weekDay ?? meal.week_day ?? 0);
  const typeOf = (meal) => meal.dayType ?? meal.day_type;
  const resolvedWeekDay = meals.some((meal) => dayOf(meal) === weekDay && [dayType, 'EVERY_DAY'].includes(typeOf(meal))) ? weekDay : 0;
  const sameDay = meals.filter((meal) => dayOf(meal) === resolvedWeekDay);
  const resolvedDayType = sameDay.some((meal) => typeOf(meal) === dayType) ? dayType : 'EVERY_DAY';
  return { weekDay: resolvedWeekDay, dayType: resolvedDayType, meals: sameDay.filter((meal) => typeOf(meal) === resolvedDayType) };
}

// Vigente frente a borrador, día a día (EVERY_DAY), con los desconocidos visibles en ambos lados.
export function compareNutritionForms(currentForm, draftForm) {
  const totalsFor = (form, weekDay) => {
    if (!form) return null;
    const resolved = resolveMealsForDay(form.meals || [], weekDay, 'EVERY_DAY');
    const day = nutritionDayTotals({ ...form, meals: resolved.meals.map((meal) => ({ ...meal, weekDay })) })[0];
    return day ? { calories: day.calories, protein: day.protein, carbs: day.carbs, fat: day.fat, unknownItems: day.unknownItems, meals: resolved.meals.length }
      : { calories: 0, protein: 0, carbs: 0, fat: 0, unknownItems: 0, meals: 0 };
  };
  return [1, 2, 3, 4, 5, 6, 7].map((weekDay) => {
    const current = totalsFor(currentForm, weekDay);
    const draft = totalsFor(draftForm, weekDay);
    const delta = current && draft ? Object.fromEntries(['calories', 'protein', 'carbs', 'fat'].map((key) => [key,
      current.unknownItems || draft.unknownItems ? null : round(draft[key] - current[key])])) : null;
    return { weekDay, current, draft, delta };
  });
}

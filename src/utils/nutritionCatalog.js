import { PREPARATION_LABELS } from './nutritionRules.js';

const decimal = (value) => Math.round(Number(value) * 100) / 100;
const normalized = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

// Un nutriente desconocido (null, vacío o no numérico) sigue desconocido ('') al escalar: nunca se convierte en 0.
const known = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
export function nutrientsForGrams(food, grams) {
  const quantity = Number(grams);
  const basis = Number(food?.basisGrams) || 100;
  if (!food || !Number.isFinite(quantity) || quantity <= 0) return null;
  const ratio = quantity / basis;
  const scaled = (value) => (known(value) ? String(decimal(Number(value) * ratio)) : '');
  return { calories: scaled(food.calories), protein: scaled(food.protein), carbs: scaled(food.carbs), fat: scaled(food.fat) };
}

export function matchCatalogFood(name, catalog = []) {
  const target = normalized(name);
  if (!target) return null;
  return catalog.find((food) => [food.name, food.description, ...(food.aliases || [])].some((value) => normalized(value) === target)) ?? null;
}

// Estado de preparación al que corresponde el peso (F2). undefined = catálogo anterior a F2 (texto de siempre);
// null = el catálogo no lo documenta (se dice); conocido = se nombra. Nunca se convierte crudo ↔ cocido.
export function portionText(quantity, preparationState) {
  if (preparationState === undefined) return `${quantity} g · peso comestible según referencia`;
  const label = PREPARATION_LABELS[preparationState]?.es;
  return label ? `${quantity} g · peso ${label} según la referencia` : `${quantity} g · estado de preparación no documentado en la referencia`;
}

export function catalogFoodToDraftItem(food, grams = food?.defaultGrams) {
  const quantity = Number(grams);
  const nutrients = nutrientsForGrams(food, quantity);
  if (!food || !nutrients) return null;
  return {
    foodName: food.name,
    quantity: String(quantity),
    unit: 'G',
    portion: portionText(quantity, food.preparationState),
    preparation: '',
    ...nutrients,
    nutrientSource: 'FOOD_CATALOG',
    sourceReference: food.sourceCode,
    catalogBase: food,
  };
}


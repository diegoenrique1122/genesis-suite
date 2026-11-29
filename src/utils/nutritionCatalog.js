const decimal = (value) => Math.round(Number(value) * 100) / 100;
const normalized = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export function nutrientsForGrams(food, grams) {
  const quantity = Number(grams);
  const basis = Number(food?.basisGrams) || 100;
  if (!food || !Number.isFinite(quantity) || quantity <= 0) return null;
  const ratio = quantity / basis;
  return {
    calories: String(decimal(Number(food.calories) * ratio)),
    protein: String(decimal(Number(food.protein) * ratio)),
    carbs: String(decimal(Number(food.carbs) * ratio)),
    fat: String(decimal(Number(food.fat) * ratio)),
  };
}

export function matchCatalogFood(name, catalog = []) {
  const target = normalized(name);
  if (!target) return null;
  return catalog.find((food) => [food.name, food.description, ...(food.aliases || [])].some((value) => normalized(value) === target)) ?? null;
}

export function catalogFoodToDraftItem(food, grams = food?.defaultGrams) {
  const quantity = Number(grams);
  const nutrients = nutrientsForGrams(food, quantity);
  if (!food || !nutrients) return null;
  return {
    foodName: food.name,
    quantity: String(quantity),
    unit: 'G',
    portion: `${quantity} g · peso comestible según referencia`,
    preparation: '',
    ...nutrients,
    nutrientSource: 'FOOD_CATALOG',
    sourceReference: food.sourceCode,
    catalogBase: food,
  };
}


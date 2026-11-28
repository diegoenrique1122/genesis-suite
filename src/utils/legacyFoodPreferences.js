import { FOOD_DATABASE } from './nutritionFoodCatalog.js';

export function legacyFoodPreferences(preferences) {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return [];
  return Object.entries({proteins:'Proteínas',carbs:'Carbohidratos',fats:'Grasas'}).flatMap(([key,label]) => {
    const source = Array.isArray(preferences[key]) ? preferences[key] : [];
    const names = new Map(FOOD_DATABASE[key].map(food => [food.id,food.name]));
    const foods = [...new Set(source.filter(value => typeof value === 'string' && value.trim()).map(value => names.get(value) || value.replaceAll('_',' ').trim().slice(0,120)))];
    return foods.length ? [{key,label,foods}] : [];
  });
}

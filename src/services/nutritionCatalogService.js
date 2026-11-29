import { supabase } from '../supabaseClient.js';

export async function readNutritionCatalog(query = null) {
  const { data, error } = await supabase.rpc('genesis_nutrition_food_catalog', { p_query: query });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}


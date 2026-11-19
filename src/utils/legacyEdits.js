// Resumen de lo que el atleta había escrito en las pantallas heredadas (recalibración biométrica y laboratorio de alimentos) y que NO se guardó porque el
// coach activó un programa con plan versionado mientras la pantalla estaba abierta. Solo describe: nunca escribe ni envía nada al servidor.
// Devuelve null si no había cambios sin guardar.
export const DEFAULT_GOAL = 'Pérdida de Grasa';

export function summarizeLegacyEdits({ showRecalibration, showFoodLab, recalWeight, recalGoal, selectedFoods, storedWeight, storedGoal } = {}) {
  const items = [];
  if (showRecalibration) {
    const typedWeight = String(recalWeight ?? '').trim();
    if (typedWeight !== '' && typedWeight !== String(storedWeight ?? '').trim()) items.push(`Peso escrito: ${typedWeight}`);
    const goal = recalGoal || DEFAULT_GOAL;
    if (goal !== (storedGoal || DEFAULT_GOAL)) items.push(`Objetivo elegido: ${goal}`);
  }
  if (showFoodLab) {
    const chosen = ['proteins', 'carbs', 'fats'].reduce((total, key) => total + (Array.isArray(selectedFoods?.[key]) ? selectedFoods[key].length : 0), 0);
    if (chosen > 0) items.push(`Alimentos elegidos: ${chosen}`);
  }
  return items.length > 0 ? { items } : null;
}

// F2 · Clave estable de una comida dentro de una versión: (día de la semana, tipo de día, número de comida).
// Es la misma numeración que envía draftFormToPayload y que guarda el servidor (meal_number por día y tipo), así que
// sobrevive a guardar y recargar aunque el servidor reinserte las comidas con UUID nuevos. Los candados usan esta clave.
export const slotKey = ({ weekDay, dayType, mealNumber }) => `${Number(weekDay) || 0}:${dayType}:${Number(mealNumber)}`;

export function formMealSlots(meals = []) {
  const counters = {};
  return meals.map((meal) => {
    const weekDay = Number(meal.weekDay) || 0;
    const counterKey = `${weekDay}:${meal.dayType}`;
    counters[counterKey] = (counters[counterKey] || 0) + 1;
    return { weekDay, dayType: meal.dayType, mealNumber: counters[counterKey] };
  });
}

export const formMealSlotKeys = (meals = []) => formMealSlots(meals).map(slotKey);

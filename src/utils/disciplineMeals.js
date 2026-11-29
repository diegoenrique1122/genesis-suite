const LEGACY_MEAL_COUNT = 5;

const emptyEvidence = () => ({
  status: 'PENDING',
  photo_path: null,
  photo_url: null,
  signed_photo_url: null,
  signed_photo_error: '',
});

export function legacyDisciplineMeals() {
  return Array.from({ length: LEGACY_MEAL_COUNT }, (_, index) => ({
    meal_num: index + 1,
    meal_id: null,
    plan_version_id: null,
    meal_title: null,
    planned_local_time: null,
    resolved_day_type: null,
    ...emptyEvidence(),
  }));
}

export function prescribedDisciplineMeals(effective) {
  const versionId = effective?.effective_plan?.version_id ?? null;
  const dayType = effective?.effective_plan?.resolved_day_type ?? null;
  const rows = effective?.effective_plan?.meals;

  if (effective?.state !== 'EFFECTIVE' || !versionId || !Array.isArray(rows)) return [];
  if (rows.length < 1 || rows.length > 6) return [];

  return rows.map((meal) => ({
    meal_num: Number(meal.meal_number),
    meal_id: meal.id,
    plan_version_id: versionId,
    meal_title: meal.title || null,
    planned_local_time: meal.local_time || null,
    resolved_day_type: dayType,
    ...emptyEvidence(),
  })).filter((meal) => Number.isInteger(meal.meal_num) && meal.meal_num > 0 && meal.meal_id);
}

export function mergeDisciplineMeals(savedMeals, prescribedMeals = []) {
  const saved = Array.isArray(savedMeals) ? savedMeals : [];
  const prescribed = Array.isArray(prescribedMeals) && prescribedMeals.length
    ? prescribedMeals
    : null;

  // A saved versioned record is historical evidence. Do not map it onto a new
  // prescription by position when the selected nutrition version changed.
  if (prescribed) {
    return prescribed.map((slot) => {
      const match = saved.find((meal) => (
        meal?.meal_id === slot.meal_id
        && meal?.plan_version_id === slot.plan_version_id
      ));
      return match ? { ...slot, ...match } : slot;
    });
  }

  if (saved.length >= 1 && saved.length <= 6) {
    return saved.map((meal, index) => ({
      meal_num: Number(meal?.meal_num) || index + 1,
      meal_id: meal?.meal_id || null,
      plan_version_id: meal?.plan_version_id || null,
      meal_title: meal?.meal_title || null,
      planned_local_time: meal?.planned_local_time || null,
      resolved_day_type: meal?.resolved_day_type || null,
      ...emptyEvidence(),
      ...meal,
    }));
  }

  return legacyDisciplineMeals();
}

export function disciplineNutritionContext(meals) {
  const first = Array.isArray(meals) ? meals.find((meal) => meal?.plan_version_id) : null;
  return {
    plan_version_id: first?.plan_version_id || null,
    resolved_day_type: first?.resolved_day_type || null,
  };
}

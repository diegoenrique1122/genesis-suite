import { recordedLoadKg } from './trainingExecutionReport.js';

const number = (value) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const text = (value) => typeof value === 'string' ? value.trim() : '';

export function summarizeNutrition(rows) {
  return rows.filter((row) => validDate(row.log_date) && row.habits_data?.source === 'MANUAL_DISCIPLINE')
    .map((row) => {
      const meals = (Array.isArray(row.habits_data.meals) ? row.habits_data.meals : [])
        .filter((meal) => Number.isInteger(meal?.meal_num) && meal.meal_num > 0);
      const slots = new Map(meals.map((meal) => [meal.meal_num, meal]));
      const summary = { date: row.log_date, yes: 0, partial: 0, no: 0, pending: 0, evidence: 0, slots: slots.size };
      for (const meal of slots.values()) {
        const status = text(meal.status).toLowerCase();
        if (['yes', 'partial', 'no'].includes(status)) summary[status]++;
        else summary.pending++;
        if (text(meal.photo_path) || text(meal.photo_url)) summary.evidence++;
      }
      return summary;
    });
}

export function analyzeTraining(reports, trainingStats, manualRows, wearableRows) {
  const muscleGroups = new Map();
  const movementPatterns = new Map();
  const estimates = [];

  for (const report of reports) {
    if (!report.format || !report.snapshotValid) continue;
    for (const exercise of report.exercises) {
      const completed = exercise.sets.filter((set) => set.state === 'COMPLETED');
      if (!completed.length) continue;
      const row = { completed: 0, withRir: 0, lowRir: 0, volumeKg: 0, volumeSets: 0 };
      let best = null;

      for (const set of completed) {
        const rir = set.rir.value;
        const reps = set.reps.value;
        const weight = set.weight.value;
        const validRir = Number.isInteger(rir) && rir >= 0;
        row.completed++;
        if (validRir) {
          row.withRir++;
          if (rir <= 2) row.lowRir++;
        }
        const kilograms = recordedLoadKg(set, report.weightUnit);
        if (kilograms === null) continue;
        row.volumeKg += kilograms * reps;
        row.volumeSets++;
        if (exercise.substituted || !exercise.namedInSnapshot || weight <= 0 || reps < 2 || reps > 10 || !validRir || rir > 2) continue;
        const e1rmKg = kilograms * (1 + reps / 30);
        if (!best || e1rmKg > best.e1rmKg) {
          best = { setNumber: set.setNumber, reps, rir, weight, weightUnit: report.weightUnit, e1rmKg };
        }
      }

      for (const [collection, label] of [[muscleGroups, exercise.muscle], [movementPatterns, exercise.pattern]]) {
        const group = exercise.substituted || exercise.executedName ? 'Sin clasificar' : text(label) || 'Sin clasificar';
        const key = group.toLocaleLowerCase('es');
        const totals = collection.get(key) || { group, completed: 0, withRir: 0, lowRir: 0, volumeKg: 0, volumeSets: 0 };
        for (const metric of Object.keys(row)) totals[metric] += row[metric];
        collection.set(key, totals);
      }
      if (best) estimates.push({
        sessionId: report.id, date: report.localDate, exercise: exercise.name, exerciseIndex: exercise.index,
        equipment: exercise.equipment, ...best,
      });
    }
  }

  const manualDays = new Map(manualRows
    .filter((row) => row.habits_data?.source === 'MANUAL_DISCIPLINE' && validDate(row.log_date))
    .map((row) => [row.log_date, number(row.habits_data.metrics?.sleep)]));
  const wearableDays = new Map(wearableRows.filter((row) => validDate(row.date)).map((row) => [row.date, row]));
  const recovered = reports.flatMap((report, index) => {
    if (!validDate(report.localDate)) return [];
    const wearable = wearableDays.get(report.localDate);
    const manualSleep = manualDays.get(report.localDate) ?? null;
    const wearableSleep = number(wearable?.sleep_hours);
    const hrv = number(wearable?.hrv);
    const rhr = number(wearable?.rhr);
    if ([manualSleep, wearableSleep, hrv, rhr].every((value) => value === null)) return [];
    const session = trainingStats[index];
    return [{
      sessionId: report.id, date: report.localDate, manualSleep, wearableSleep, hrv, rhr,
      volumeKg: session.volumeSets ? session.volumeKg : null,
    }];
  });

  const bySeries = (a, b) => b.completed - a.completed || a.group.localeCompare(b.group, 'es');
  return {
    groups: [...muscleGroups.values()].sort(bySeries),
    patterns: [...movementPatterns.values()].sort(bySeries),
    estimates,
    recovered,
  };
}

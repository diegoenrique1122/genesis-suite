const DAY_MS = 24 * 60 * 60 * 1000;

function dateValue(value) {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function average(values) {
  return values.length ? round(values.reduce((total, value) => total + value, 0) / values.length) : null;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : round((sorted[middle - 1] + sorted[middle]) / 2, 0);
}

export function analyzeWomensPerformance(checkins = [], referenceDate = new Date().toISOString().slice(0, 10)) {
  const records = checkins
    .map((entry) => ({ ...entry, parsedDay: dateValue(entry.day) }))
    .filter((entry) => entry.parsedDay)
    .sort((a, b) => a.parsedDay - b.parsedDay);

  if (!records.length) {
    return {
      recordCount: 0,
      confidence: 'INSUFFICIENT',
      window: null,
      cycleDay: null,
      typicalCycleDays: null,
      averageEnergy: null,
      averageRecovery: null,
      symptomDays: 0,
      observedDays: 0,
      signals: ['Registra varios días para construir una referencia personal.'],
    };
  }

  const referenceDay = dateValue(referenceDate) ?? new Date();
  const recent = records.filter((entry) => {
    const age = (referenceDay - entry.parsedDay) / DAY_MS;
    return age >= 0 && age <= 27;
  });
  const starts = records.filter((entry) => entry.period_start).map((entry) => entry.parsedDay);
  const intervals = starts.slice(1).map((value, index) => Math.round((value - starts[index]) / DAY_MS))
    .filter((value) => value >= 15 && value <= 60);
  const typicalCycleDays = median(intervals);
  const latestStart = starts.filter((value) => value <= referenceDay).at(-1) ?? null;
  const cycleDay = latestStart && referenceDay >= latestStart
    ? Math.floor((referenceDay - latestStart) / DAY_MS) + 1
    : null;

  let window = null;
  if (cycleDay && cycleDay <= 5) window = 'MENSTRUAL_RECORDED';
  else if (cycleDay && typicalCycleDays && cycleDay >= Math.max(6, typicalCycleDays - 13)) window = 'LATE_CYCLE_ESTIMATE';
  else if (cycleDay && typicalCycleDays && cycleDay <= typicalCycleDays) window = 'BETWEEN_RECORDED_PERIODS';

  const energy = recent.map((entry) => Number(entry.energy)).filter(Number.isFinite);
  const recovery = recent.map((entry) => Number(entry.recovery)).filter(Number.isFinite);
  const symptomDays = recent.filter((entry) => Array.isArray(entry.symptoms) && entry.symptoms.length).length;
  const averageEnergy = average(energy);
  const averageRecovery = average(recovery);
  const signals = [];

  if (averageRecovery !== null && averageRecovery <= 2.5) {
    signals.push('La recuperación reciente está baja: conviene revisar descanso y carga antes de progresar el entrenamiento.');
  }
  if (averageEnergy !== null && averageEnergy <= 2.5) {
    signals.push('La energía reciente está baja: revisa adherencia, disponibilidad energética y tolerancia al plan con tu coach.');
  }
  if (recent.length >= 3 && symptomDays / recent.length >= 0.4) {
    signals.push('Los síntomas aparecen con frecuencia en los registros recientes; evita ajustes automáticos y conversa con tu coach o profesional de salud si persisten.');
  }
  if (!signals.length && recent.length >= 3) {
    signals.push('No se observa una señal sostenida de baja energía o recuperación en los registros recientes.');
  }
  if (recent.length < 3) {
    signals.push('Aún hay pocos registros para reconocer una tendencia personal confiable.');
  }

  const spread = intervals.length > 1 ? Math.max(...intervals) - Math.min(...intervals) : null;
  const confidence = intervals.length >= 2 && spread <= 9 ? 'MODERATE' : starts.length >= 1 ? 'LOW' : 'INSUFFICIENT';

  return {
    recordCount: records.length,
    confidence,
    window,
    cycleDay,
    typicalCycleDays,
    averageEnergy,
    averageRecovery,
    symptomDays,
    observedDays: recent.length,
    signals,
  };
}


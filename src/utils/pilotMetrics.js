// F6.3 · Métricas del piloto para Super Admin: filas agregadas (sin identificadores ni textos privados) a partir de
// public.genesis_pilot_metrics. Sin denominador o sin muestras → «Sin datos» (null), nunca 0 inventado.
// El uso observado se muestra con su fecha y el denominador de atletas activos; la proyección es lineal y se rotula como tal.
export const PROJECTION_ATHLETES = Object.freeze([105, 149]);

const num = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const ratio = (part, total) => {
  const p = num(part);
  const t = num(total);
  return p === null || t === null || t <= 0 ? null : Math.round((p / t) * 1000) / 10;
};

export function formatBytes(bytes, locale = 'es') {
  const value = num(bytes);
  if (value === null) return null;
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = value;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-ES', { maximumFractionDigits: i === 0 ? 0 : 1 }).format(n)} ${units[i]}`;
}

/** Filas { id, group, label, value, unit, n, note }: value null = «Sin datos». Etiquetas en español (se traducen al pintar). */
export function pilotMetricRows(data) {
  if (!data || typeof data !== 'object') return [];
  const prep = data.nutritionPrep ?? {};
  const elapsed = prep.elapsed ?? {};
  const active = prep.active ?? {};
  const edits = data.nutritionEdits ?? {};
  const cards = data.triageActions ?? {};
  const discipline = data.disciplineSave ?? {};
  const usage = data.usage ?? {};
  const actions = ['reviewed', 'infoRequested', 'dismissed', 'snoozed'].reduce((sum, key) => sum + (num(cards[key]) ?? 0), 0);
  const hasPrep = (num(elapsed.n) ?? 0) > 0;
  const hasActive = (num(active.n) ?? 0) > 0;
  const hasDiscipline = (num(discipline.n) ?? 0) > 0;
  const rows = [
    { id: 'prep_elapsed_median', group: 'Preparación nutricional', label: 'Tiempo transcurrido (mediana)', value: hasPrep ? num(elapsed.medianHours) : null, unit: 'h', n: num(elapsed.n) },
    { id: 'prep_elapsed_p90', group: 'Preparación nutricional', label: 'Tiempo transcurrido (p90)', value: hasPrep ? num(elapsed.p90Hours) : null, unit: 'h', n: num(elapsed.n) },
    { id: 'prep_active_median', group: 'Preparación nutricional', label: 'Tiempo activo en el editor (mediana por sesión)', value: hasActive ? num(active.medianMinutes) : null, unit: 'min', n: num(active.n) },
    { id: 'edits_meals', group: 'Ediciones sobre la propuesta', label: 'Comidas editadas', value: ratio(edits.mealsEdited, edits.mealsTotal), unit: '%', n: num(edits.mealsTotal) },
    { id: 'edits_items', group: 'Ediciones sobre la propuesta', label: 'Porciones editadas', value: ratio(edits.itemsEdited, edits.itemsTotal), unit: '%', n: num(edits.itemsTotal) },
    { id: 'triage_action_rate', group: '«Hoy» del coach', label: 'Tasa de acción sobre tarjetas mostradas', value: ratio(actions, cards.cardDays), unit: '%', n: num(cards.cardDays), note: 'Tasa de acción, no de precisión.' },
    { id: 'discipline_median', group: 'Disciplina', label: 'Apertura → guardado (mediana)', value: hasDiscipline ? num(discipline.medianSeconds) : null, unit: 's', n: num(discipline.n) },
    { id: 'discipline_p90', group: 'Disciplina', label: 'Apertura → guardado (p90)', value: hasDiscipline ? num(discipline.p90Seconds) : null, unit: 's', n: num(discipline.n) },
  ];
  const errors = data.permissionErrors && typeof data.permissionErrors === 'object' ? Object.entries(data.permissionErrors) : [];
  if (errors.length) {
    for (const [code, count] of errors.sort(([a], [b]) => a.localeCompare(b))) {
      rows.push({ id: `permission_error_${code}`, group: 'Errores de permiso', label: code, value: num(count), unit: '', n: null });
    }
  } else {
    rows.push({ id: 'permission_errors', group: 'Errores de permiso', label: 'Errores de permiso registrados', value: null, unit: '', n: 0 });
  }
  const db = num(usage.databaseBytes);
  const storage = num(usage.storageBytes);
  const athletes = num(usage.activeAthletes);
  const perAthlete = athletes && athletes > 0 && db !== null && storage !== null ? (db + storage) / athletes : null;
  rows.push(
    { id: 'usage_database', group: 'Uso observado', label: 'Base de datos', value: db, unit: 'bytes', n: athletes },
    { id: 'usage_storage', group: 'Uso observado', label: 'Storage', value: storage, unit: 'bytes', n: athletes },
    { id: 'usage_per_athlete', group: 'Uso observado', label: 'Por atleta activo (base de datos + Storage)', value: perAthlete === null ? null : Math.round(perAthlete), unit: 'bytes', n: athletes },
  );
  for (const target of PROJECTION_ATHLETES) {
    rows.push({ id: `projection_${target}`, group: 'Proyección lineal (no observada)', label: `Con ${target} atletas activos`,
      value: perAthlete === null ? null : Math.round(perAthlete * target), unit: 'bytes', n: athletes,
      note: 'Proyección = uso observado por atleta activo × atletas. No incluye crecimiento por antigüedad.' });
  }
  return rows;
}

const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** CSV de agregados: una fila por métrica, con el periodo y la fecha de medición. «Sin datos» queda como celda vacía + estado. */
export function pilotMetricsCsv(data, rows = pilotMetricRows(data)) {
  const header = ['metric', 'group', 'label', 'value', 'unit', 'n', 'status', 'from', 'to', 'measured_at'];
  const lines = rows.map((row) => [row.id, row.group, row.label, row.value, row.unit, row.n, row.value === null ? 'SIN_DATOS' : 'OK',
    data?.from ?? '', data?.to ?? '', data?.measuredAt ?? ''].map(csvCell).join(','));
  return [header.join(','), ...lines].join('\n') + '\n';
}

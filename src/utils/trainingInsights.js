// F5 · Presentación de la lectura de entrenamiento del servidor (public.genesis_training_insights READ). Es la ÚNICA fuente
// de volumen, referencias, tendencias y señales de dolor para Entreno e Historial: aquí solo se traducen códigos a etiquetas
// y se ordenan filas; no se recalcula nada ni se completa un dato ausente.
import { COACH_EXERCISE_CATALOG, groupLabel } from '../data/coachExerciseCatalog.js';
import { goalLabel } from './goalContract.js';
import { executionReasonLabel } from './trainingExecutionReasons.js';

const lang = (locale) => (locale === 'en' ? 'en' : 'es');
const pick = (labels, locale) => labels[lang(locale)];

// Código estable del grupo (clasificación f5-muscle-groups-1) -> etiqueta del catálogo del coach.
export const MUSCLE_GROUP_LABELS = Object.freeze({
  CHEST: 'Pecho', BACK: 'Espalda', SHOULDERS: 'Hombros', BICEPS: 'Bíceps', TRICEPS: 'Tríceps', FOREARMS: 'Antebrazos',
  QUADRICEPS: 'Cuádriceps', HAMSTRINGS: 'Isquiosurales', GLUTES: 'Glúteos', ADDUCTORS: 'Aductores', ABDUCTORS: 'Abductores',
  CALVES: 'Pantorrillas', CORE: 'Core',
});
export const MUSCLE_GROUP_CODES = Object.freeze(Object.keys(MUSCLE_GROUP_LABELS));

export const muscleGroupName = (code, locale = 'es') => {
  if (code === 'UNCLASSIFIED') return locale === 'en' ? 'Unclassified' : 'Sin clasificar';
  const label = MUSCLE_GROUP_LABELS[code];
  return label ? groupLabel(label, locale) : String(code ?? '');
};

const PATTERN_EN = new Map(COACH_EXERCISE_CATALOG.map((entry) => [entry.movement_pattern, entry.patternEn]));
export const patternName = (pattern, locale = 'es') => {
  if (pattern === 'UNCLASSIFIED') return locale === 'en' ? 'Unclassified' : 'Sin clasificar';
  return locale === 'en' ? PATTERN_EN.get(pattern) || pattern : pattern;
};

const REFERENCE_STATUS = {
  NO_REFERENCE: { es: 'Sin referencia configurada', en: 'No reference configured' },
  ABOVE_MRV: { es: 'Por encima del MRV', en: 'Above MRV' },
  BELOW_MV: { es: 'Por debajo del MV', en: 'Below MV' },
  BELOW_MEV: { es: 'Por debajo del MEV', en: 'Below MEV' },
  WITHIN_REFERENCES: { es: 'Dentro de las referencias', en: 'Within references' },
};
export const referenceStatusLabel = (status, locale = 'es') => (REFERENCE_STATUS[status] ? pick(REFERENCE_STATUS[status], locale) : String(status ?? ''));

const TREND_STATUS = {
  DECLINING: { es: 'Tendencia de rendimiento a la baja', en: 'Downward performance trend' },
  NOT_DECLINING: { es: 'Sin tendencia a la baja', en: 'No downward trend' },
  NOT_EVALUABLE: { es: 'No evaluable', en: 'Not evaluable' },
  INSUFFICIENT: { es: 'Datos insuficientes', en: 'Not enough data' },
};
export const trendStatusLabel = (status, locale = 'es') => (TREND_STATUS[status] ? pick(TREND_STATUS[status], locale) : String(status ?? ''));

const TREND_REASON = {
  FEWER_THAN_3_OCCURRENCES: { es: 'menos de 3 apariciones en la ventana', en: 'fewer than 3 occurrences in the window' },
  NO_DETAIL: { es: 'una sesión sin series registradas', en: 'a session without recorded sets' },
  SUBSTITUTED: { es: 'sustituido en una de las sesiones', en: 'substituted in one of the sessions' },
  NOT_RECORDED: { es: 'no registrado en una de las sesiones', en: 'not recorded in one of the sessions' },
  OMITTED: { es: 'sin series ejecutadas en una de las sesiones', en: 'no completed sets in one of the sessions' },
  NO_ELIGIBLE_SET: { es: 'sin serie elegible (carga > 0, 2–10 repeticiones, RIR entero 0–2)', en: 'no eligible set (load > 0, 2–10 reps, whole RIR 0–2)' },
  REPEATED_IN_SESSION: { es: 'repetido en la misma sesión', en: 'repeated in the same session' },
  EQUIPMENT_CHANGED: { es: 'cambió el equipo', en: 'equipment changed' },
  PRESCRIPTION_CHANGED: { es: 'cambió la prescripción (repeticiones o RIR)', en: 'prescription changed (reps or RIR)' },
};
export const trendReasonLabel = (reason, locale = 'es') => (TREND_REASON[reason] ? pick(TREND_REASON[reason], locale) : reason ? String(reason) : '');

const LIMITATION = {
  IDENTIFIED_BY_NAME: { es: 'Identificado por nombre exacto (sin identificador en la rutina)', en: 'Identified by exact name (no id in the routine)' },
  EQUIPMENT_UNSPECIFIED: { es: 'Equipo no especificado', en: 'Equipment not specified' },
  E1RM_IS_AN_ESTIMATE: { es: 'El e1RM es una estimación (Epley)', en: 'e1RM is an estimate (Epley)' },
  UNVERIFIED_CONDITIONS: { es: 'Condiciones no verificadas (técnica, descanso, sueño)', en: 'Unverified conditions (technique, rest, sleep)' },
};
export const limitationLabel = (code, locale = 'es') => (LIMITATION[code] ? pick(LIMITATION[code], locale) : String(code ?? ''));

const NOT_COMPARABLE = {
  CUSTOM: { es: 'Personalizado o heredado sin identificador fiable', en: 'Custom or legacy without a reliable id' },
  UNKNOWN_CATALOG_ID: { es: 'Identificador que no existe en el catálogo', en: 'Id not found in the catalog' },
  SUBSTITUTE_WITHOUT_CATALOG_ID: { es: 'Sustituto escrito a mano (sin ejercicio del catálogo)', en: 'Hand-typed substitute (no catalog exercise)' },
};
export const notComparableLabel = (reason, locale = 'es') => (NOT_COMPARABLE[reason] ? pick(NOT_COMPARABLE[reason], locale) : String(reason ?? ''));

const SCOPE = { ATHLETE: { es: 'Este atleta', en: 'This athlete' }, COACH_DEFAULT: { es: 'General del coach', en: 'Coach default' } };
export const referenceScopeLabel = (scope, locale = 'es') => (SCOPE[scope] ? pick(SCOPE[scope], locale) : '');

// Contexto energético: objetivo, plan, mantenimiento estimado y balance PLANIFICADO. El consumo real siempre es desconocido.
export function energySummary(energy, locale = 'es') {
  const en = locale === 'en';
  if (!energy) return { goal: null, lines: [], safeguard: false, status: 'UNKNOWN' };
  const kcal = (value) => (typeof value === 'number' ? `${new Intl.NumberFormat(en ? 'en' : 'es').format(value)} kcal` : null);
  const lines = [
    [en ? 'Goal' : 'Objetivo', energy.goal ? goalLabel(energy.goal, locale) : (en ? 'Not defined' : 'Sin definir')],
    [en ? 'Today’s plan' : 'Plan vigente hoy', kcal(energy.plan_kcal) ?? (en ? 'No plan kcal' : 'Sin kcal del plan')],
    [en ? 'Estimated maintenance' : 'Mantenimiento estimado', kcal(energy.maintenance_kcal) ?? (en ? 'Unknown' : 'Desconocido')],
    [en ? 'Planned balance' : 'Balance planificado', typeof energy.planned_balance_kcal === 'number'
      ? `${energy.planned_balance_kcal > 0 ? '+' : ''}${kcal(energy.planned_balance_kcal)}`
      : (en ? 'Not computable (needs both figures)' : 'No calculable (faltan ambas cifras)')],
    [en ? 'Actual intake' : 'Consumo real', en ? 'Unknown (logged meals do not prove calories)' : 'Desconocido (marcar comidas no acredita calorías)'],
  ];
  return { goal: energy.goal ?? null, lines, safeguard: energy.safeguard === true, safeguardReason: energy.safeguard_reason ?? null,
    status: energy.status ?? 'UNKNOWN' };
}

// Semana actual (o anterior) por grupo: series RIR 0–4 frente a la referencia efectiva. Solo grupos con referencia o series.
export function weekReferenceRows(insights, { current = true } = {}) {
  const rows = (insights?.reference_status ?? []).filter((row) => row.is_current === current);
  return rows
    .map((row) => ({ ...row }))
    .sort((a, b) => (a.status === 'ABOVE_MRV' ? 0 : 1) - (b.status === 'ABOVE_MRV' ? 0 : 1) || String(a.group).localeCompare(String(b.group)));
}

// Volumen por semana y grupo (ventana completa), ya ordenado por el servidor (semana desc, grupo).
export const volumeRows = (insights) => insights?.volume ?? [];

export function trendRows(insights) {
  return insights?.trends ?? [];
}

export const decliningTrends = (insights) => trendRows(insights).filter((row) => row.status === 'DECLINING');

/**
 * Referencia de un grupo en un ámbito tal como la tiene el servidor. `revision` es la de la ÚLTIMA fila de ese ámbito (también
 * si se retiró): es la que el servidor espera como expected_revision. `active` es null si no hay valores vigentes.
 */
export function referenceForScope(insights, group, scope) {
  const row = (insights?.references ?? []).find((item) => item.group === group) ?? null;
  const latest = scope === 'ATHLETE' ? row?.athlete : scope === 'COACH_DEFAULT' ? row?.coach_default : null;
  return {
    revision: Number.isInteger(latest?.revision) ? latest.revision : 0,
    active: latest && !latest.cleared ? { mv: latest.mv ?? null, mev: latest.mev ?? null, mrv: latest.mrv ?? null, setAt: latest.set_at ?? null } : null,
    effective: row?.effective ?? null,
  };
}

const DAY_MS = 86_400_000;

/**
 * Señales de dolor de sesiones terminadas en los últimos `pain_card_days` días respecto a la hora del servidor: la misma regla
 * que crea la tarjeta de la bandeja (completed_at >= ahora - días).
 */
export function recentPainSignals(insights) {
  const now = Date.parse(insights?.server_time ?? '');
  const days = Number(insights?.params?.pain_card_days);
  if (!Number.isFinite(now) || !Number.isInteger(days)) return [];
  return (insights?.pain_signals ?? []).filter((signal) => {
    const at = Date.parse(signal.completed_at ?? '');
    return Number.isFinite(at) && at >= now - days * DAY_MS;
  });
}

// e1RM del servidor (kg, redondeado a 0,1) en la unidad del coach, sin inventar decimales ni completar ausentes.
export function e1rmIn(valueKg, unit = 'kg') {
  if (typeof valueKg !== 'number' || !Number.isFinite(valueKg)) return null;
  const value = unit === 'lb' ? valueKg / 0.45359237 : valueKg;
  return Math.round(value * 10) / 10;
}

// Filas para el Excel y el PDF de Historial (misma fuente y mismo vocabulario de RIR que la pantalla).
export function insightsExportSheets(insights, locale = 'es', { unit = 'kg' } = {}) {
  const en = locale === 'en';
  if (!insights) return [];
  const group = (code) => muscleGroupName(code, locale);
  return [
    [en ? 'Volume' : 'Volumen', [en ? 'Week (Monday)' : 'Semana (lunes)', en ? 'Group' : 'Grupo', 'RIR 0–4', 'RIR 5', 'RIR > 5',
      en ? 'RIR not recorded' : 'RIR no registrado', en ? 'Completed sets' : 'Series ejecutadas'],
    volumeRows(insights).map((row) => ({ cells: [row.week_start, group(row.group), row.rir_0_4, row.rir_5, row.rir_gt_5, row.unrecorded, row.total] }))],
    [en ? 'Patterns' : 'Patrones', [en ? 'Pattern' : 'Patrón', 'RIR 0–4', 'RIR 5', 'RIR > 5', en ? 'RIR not recorded' : 'RIR no registrado',
      en ? 'Completed sets' : 'Series ejecutadas'],
    (insights.patterns ?? []).map((row) => ({ cells: [patternName(row.pattern, locale), row.rir_0_4, row.rir_5, row.rir_gt_5, row.unrecorded, row.total] }))],
    [en ? 'References' : 'Referencias', [en ? 'Week (Monday)' : 'Semana (lunes)', en ? 'Group' : 'Grupo', 'RIR 0–4', 'MV', 'MEV', 'MRV',
      en ? 'Scope' : 'Ámbito', en ? 'Revision' : 'Revisión', en ? 'Status' : 'Estado', en ? 'Incomplete (sets without RIR)' : 'Incompleta (series sin RIR)'],
    (insights.reference_status ?? []).map((row) => ({ cells: [row.week_start, group(row.group), row.rir_0_4, row.mv ?? null, row.mev ?? null,
      row.mrv ?? null, referenceScopeLabel(row.reference_scope, locale) || null, row.reference_revision ?? null,
      referenceStatusLabel(row.status, locale), row.incomplete ? (en ? 'Yes' : 'Sí') : (en ? 'No' : 'No')] }))],
    [en ? 'Trends' : 'Tendencias', [en ? 'Exercise' : 'Ejercicio', en ? 'Status' : 'Estado', en ? 'Reason' : 'Motivo',
      `e1RM A (${unit})`, `e1RM B (${unit})`, `e1RM C (${unit})`, en ? 'Occurrences' : 'Apariciones', en ? 'Limitations' : 'Limitaciones'],
    trendRows(insights).map((row) => ({ cells: [en ? row.name_en || row.name : row.name, trendStatusLabel(row.status, locale),
      trendReasonLabel(row.reason, locale) || null, e1rmIn(row.values_kg?.[0], unit), e1rmIn(row.values_kg?.[1], unit), e1rmIn(row.values_kg?.[2], unit),
      row.occurrences, (row.limitations ?? []).map((code) => limitationLabel(code, locale)).join(' · ')] }))],
    [en ? 'Not comparable' : 'No comparables', [en ? 'Exercise' : 'Ejercicio', en ? 'Reason' : 'Motivo', en ? 'Occurrences' : 'Apariciones',
      en ? 'Last date' : 'Última fecha'],
    (insights.not_comparable ?? []).map((row) => ({ cells: [row.name || '—', notComparableLabel(row.reason, locale), row.occurrences, row.last_date] }))],
    [en ? 'Pain' : 'Dolor', [en ? 'Date' : 'Fecha', en ? 'Exercise' : 'Ejercicio', en ? 'Recorded as' : 'Registrado como', en ? 'Athlete note' : 'Nota del atleta'],
    (insights.pain_signals ?? []).flatMap((signal) => (signal.items ?? []).map((item) => ({ cells: [signal.local_date, item.exercise ?? '—',
      item.substitution ? `${executionReasonLabel('PAIN_OR_DISCOMFORT', locale)} · ${en ? 'substituted by' : 'sustituido por'} ${item.substitution.executed_name ?? '—'}`
        : `${executionReasonLabel('PAIN_OR_DISCOMFORT', locale)} · ${item.omission?.skipped_sets ?? 0} ${en ? 'skipped sets' : 'series omitidas'}`,
      item.substitution?.note ?? item.omission?.note ?? null] })))],
  ];
}

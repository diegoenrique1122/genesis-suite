// F3 · Disciplina «Hoy»: dominio puro (sin red ni React). Convierte los HECHOS que devuelve el servidor
// (public.genesis_discipline: registro del día, contexto previsto, tipo de día, sesiones de Trainer Pro) en lo que ven el
// atleta y el coach, separando PREVISTO, EJECUTADO REGISTRADO (Trainer Pro), DECLARADO y EVIDENCIA VISUAL.
// Reglas de fondo: no se inventa nada. Sin respuesta no hay «realizado»; una ausencia de planificación conocida es
// NO_PROGRAMADO; una planificación desconocida o un fallo de lectura no es ni SIN_REGISTRAR ni NO_PROGRAMADO; la falta de
// detalle de una sesión no es un incumplimiento. La foto nunca cuenta para la adherencia.
import { buildSessionReport } from './trainingExecutionReport.js';

export const DISCIPLINE_STATUS = Object.freeze({
  REALIZADO: 'REALIZADO',
  PARCIAL: 'PARCIAL',
  NO_REALIZADO: 'NO_REALIZADO',
  SIN_REGISTRAR: 'SIN_REGISTRAR',
  NO_PROGRAMADO: 'NO_PROGRAMADO',
});
const S = DISCIPLINE_STATUS;
// Lo que el atleta puede declarar (SIN_REGISTRAR = retirar la respuesta; NO_PROGRAMADO nunca se declara).
export const DECLARABLE_STATUSES = Object.freeze([S.REALIZADO, S.PARCIAL, S.NO_REALIZADO]);

// Etiquetas al pintar: el identificador persistido es siempre el canónico.
const STATUS_LABELS = {
  es: { REALIZADO: 'Realizado', PARCIAL: 'Parcial', NO_REALIZADO: 'No realizado', SIN_REGISTRAR: 'Sin registrar', NO_PROGRAMADO: 'No programado' },
  en: { REALIZADO: 'Done', PARCIAL: 'Partial', NO_REALIZADO: 'Not done', SIN_REGISTRAR: 'Not recorded', NO_PROGRAMADO: 'Not scheduled' },
};
export function statusLabel(status, locale = 'es') {
  return STATUS_LABELS[locale === 'en' ? 'en' : 'es'][status] ?? (locale === 'en' ? 'Unclassified' : 'Sin clasificar');
}

// ------------------------------------------------------------------------------------------------ fechas y zona
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLocalDate(value) {
  const m = DATE_RE.exec(typeof value === 'string' ? value : '');
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Fecha local (AAAA-MM-DD) de un instante en una zona IANA. Correcta en medianoche y cambios de horario. */
export function localDateIn(timeZone, instant = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(instant instanceof Date ? instant : new Date(instant));
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(localDate, days) {
  if (!isLocalDate(localDate)) throw new Error('GENESIS_DISCIPLINE_DATE_INVALID');
  const [y, m, d] = localDate.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

export function isoWeekday(localDate) {
  if (!isLocalDate(localDate)) return null;
  const [y, m, d] = localDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function dayStatusOf(localDate, today) {
  if (!isLocalDate(localDate) || !isLocalDate(today)) return 'UNKNOWN';
  if (localDate > today) return 'FUTURE';
  return localDate === today ? 'OPEN' : 'CLOSED';
}

/** Zona del dispositivo, solo como dato explícito que se envía al servidor (nunca decide la fecha de un día ya guardado). */
export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------------ históricos
// Registro anterior a F3: YES/PARTIAL/NO/PENDING se conservan como declaraciones de su época (procedencia LEGACY).
const LEGACY_MEAL = { YES: S.REALIZADO, PARTIAL: S.PARCIAL, NO: S.NO_REALIZADO };
export function legacyMealStatus(status) {
  return LEGACY_MEAL[String(status ?? '').toUpperCase()] ?? S.SIN_REGISTRAR;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value
  : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null);

function legacyPayload(record) {
  if (!isObject(record)) return null;
  if (String(record.schema_version) === '5') return isObject(record.legacy) ? record.legacy : null;
  return record;
}

// ------------------------------------------------------------------------------------------------ sesiones de Trainer Pro
/**
 * Clasifica una sesión registrada. No infiere sesión completa por existir completed_at:
 *  - sin detalle o formato desconocido → status null y detailInsufficient («Sesión registrada; ejecución detallada no disponible»);
 *  - todas las series prescritas COMPLETED (explícitas) → REALIZADO;
 *  - todas explícitas, alguna omitida y alguna completada → PARCIAL; todas omitidas → NO_REALIZADO;
 *  - series sin dato (UNRECORDED): no son omitidas; si además hay omitidas y completadas consta que fue PARCIAL,
 *    si no, no se clasifica (detalle insuficiente). Carga ausente ≠ 0 (lo resuelve buildSessionReport).
 */
export function classifySession(session) {
  const report = buildSessionReport(session);
  let prescribed = 0; let completed = 0; let skipped = 0; let unrecorded = 0; let ambiguous = 0;
  for (const exercise of report.exercises) {
    for (const set of exercise.sets) {
      prescribed += 1;
      if (set.ambiguous) ambiguous += 1;
      if (set.state === 'COMPLETED') completed += 1;
      else if (set.state === 'SKIPPED') skipped += 1;
      else unrecorded += 1;
    }
  }
  const limitations = report.exercises.reduce((n, e) => n + e.limitations.length + e.unassociated.length, 0) + report.orphans.length;
  let status = null;
  let detailInsufficient = true;
  let summary = 'NO_DETAIL';
  if (report.status === 'DETAIL' && report.format && report.snapshotValid && prescribed > 0) {
    if (unrecorded === 0 && ambiguous === 0) {
      detailInsufficient = false;
      if (completed === prescribed) { status = S.REALIZADO; summary = 'ALL_COMPLETED'; }
      else if (completed === 0) { status = S.NO_REALIZADO; summary = 'ALL_SKIPPED'; }
      else { status = S.PARCIAL; summary = 'PARTIAL'; }
    } else if (skipped > 0 && completed > 0) {
      status = S.PARCIAL; summary = 'PARTIAL_INCOMPLETE_DETAIL';
    } else {
      summary = 'INCOMPLETE_DETAIL';
    }
  }
  return {
    id: report.id,
    routineDay: report.routineDay,
    title: report.routineTitle,
    localDate: report.localDate,
    timeZone: report.timeZone,
    completedAt: session?.completed_at ?? null,
    format: report.format,
    prescribedSets: prescribed,
    completedSets: completed,
    skippedSets: skipped,
    unrecordedSets: unrecorded,
    limitations,
    status,
    detailInsufficient,
    summary,
  };
}

function aggregateSessions(classified) {
  if (classified.length === 0) return null;
  if (classified.some((s) => s.status === S.REALIZADO)) return { status: S.REALIZADO, detailInsufficient: classified.some((s) => s.detailInsufficient) };
  if (classified.some((s) => s.status === S.PARCIAL)) return { status: S.PARCIAL, detailInsufficient: classified.some((s) => s.detailInsufficient) };
  if (classified.every((s) => s.status === S.NO_REALIZADO)) return { status: S.NO_REALIZADO, detailInsufficient: false };
  return { status: null, detailInsufficient: true };
}

// ------------------------------------------------------------------------------------------------ vista de un día
const NO_PLAN_STATES = new Set(['NO_PLAN', 'NO_SELECTION', 'VERSION_SCHEDULED', 'VERSION_EXPIRED', 'PROGRAM_NOT_NUTRITION',
  'PROGRAM_CANCELLED', 'PROGRAM_EXPIRED', 'PROGRAM_PAUSED', 'PROGRAM_PENDING', 'PROGRAM_SCHEDULED', 'PROGRAM_UNAVAILABLE']);

function nutritionView(day) {
  const record = isObject(day.record) ? day.record : null;
  const v5 = record && String(record.schema_version) === '5' ? record : null;
  const declarations = Array.isArray(v5?.meals) ? v5.meals.filter(isObject) : [];
  const legacy = legacyPayload(record);
  const legacyMeals = Array.isArray(legacy?.meals) ? legacy.meals.filter(isObject) : [];
  const extras = (Array.isArray(v5?.extras) ? v5.extras.filter(isObject) : []).filter((e) => !e.removed)
    .map((e) => ({ key: e.key, id: e.id, label: e.label ?? null, photoPath: e.photo_path ?? null, revision: Number(e.revision) || 0, recordedAt: e.recorded_at ?? null }));
  const ctx = isObject(day.context) ? day.context : null;
  const n = isObject(ctx?.nutrition) ? ctx.nutrition : null;
  const base = { state: n?.state ?? null, versionNumber: n?.version_number ?? null, versionId: n?.version_id ?? null,
    resolution: n?.resolution ?? null, resolvedDayType: n?.resolved_day_type ?? null, capturedAt: ctx?.captured_at ?? null,
    scheduledStartsOn: n?.scheduled_starts_on ?? null, extras, legacyMeals: [], superseded: [], items: [] };

  if (day.contextReadFailed) return { ...base, planning: 'READ_FAILED' };
  // Sin programa con nutrición que cubra la fecha (y sin nada capturado ni declarado): condición de elegibilidad, no un
  // desconocido ni un descanso.
  if (!n && day.nutritionApplicable === false && declarations.length === 0 && legacyMeals.length === 0) return { ...base, planning: 'NOT_APPLICABLE' };
  if (n?.state === 'PLANNED') {
    const byKey = new Map(declarations.map((d) => [d.key, d]));
    const items = (Array.isArray(n.meals) ? n.meals : []).map((meal) => {
      const key = `meal:${n.version_id}:${meal.meal_id}`;
      const d = byKey.get(key);
      return {
        key, mealId: meal.meal_id, versionId: n.version_id, versionNumber: n.version_number ?? null,
        number: Number(meal.meal_number) || null, title: meal.title || null, time: meal.local_time || null,
        status: d?.status && d.status !== S.NO_PROGRAMADO ? d.status : S.SIN_REGISTRAR,
        provenance: d ? 'DECLARED' : null, photoPath: d?.photo_path ?? null,
        revision: Number(d?.revision) || 0, declaredAt: d?.declared_at ?? null,
      };
    });
    const current = new Set(items.map((i) => i.key));
    // Declaraciones de otra versión o variante del mismo día: se conservan y se muestran, sin contar en esta prescripción.
    const superseded = declarations.filter((d) => !current.has(d.key)).map((d) => ({
      key: d.key, versionNumber: d.version_number ?? null, number: d.meal_num ?? null, title: d.meal_title ?? null,
      status: d.status, photoPath: d.photo_path ?? null, declaredAt: d.declared_at ?? null, resolvedDayType: d.resolved_day_type ?? null,
    }));
    return { ...base, planning: 'KNOWN', items, superseded, legacyMeals: legacyMeals.map(legacyMealView) };
  }
  if (n?.state === 'NO_MEALS') return { ...base, planning: 'NONE', legacyMeals: legacyMeals.map(legacyMealView) };
  if (n?.state === 'DAY_TYPE_REQUIRED') return { ...base, planning: 'DAY_TYPE_REQUIRED', legacyMeals: legacyMeals.map(legacyMealView) };
  if (n?.state === 'NOT_APPLICABLE') return { ...base, planning: 'NOT_APPLICABLE' };
  if (n && NO_PLAN_STATES.has(n.state)) return { ...base, planning: 'NO_PLAN', legacyMeals: legacyMeals.map(legacyMealView) };
  if (!n && legacyMeals.length > 0 && legacyMeals.every((m) => m.plan_version_id)) {
    // Registro anterior a F3 con versión: el servidor exigía TODAS las comidas del día de esa versión. Planificación
    // conocida, declaraciones de su época (procedencia LEGACY).
    const items = legacyMeals.map((m) => ({
      key: `legacy:${m.plan_version_id}:${m.meal_id}`, mealId: m.meal_id, versionId: m.plan_version_id, versionNumber: null,
      number: Number(m.meal_num) || null, title: m.meal_title || null, time: m.planned_local_time || null,
      status: legacyMealStatus(m.status), provenance: 'LEGACY', photoPath: m.photo_path ?? null, revision: 0, declaredAt: null,
    }));
    return { ...base, planning: 'KNOWN', items, legacyBased: true };
  }
  // Sin contexto previsto (día pasado sin captura, registros sin versión) o desajuste de zonas: desconocido.
  return { ...base, planning: 'UNKNOWN', legacyMeals: legacyMeals.map(legacyMealView) };
}

function legacyMealView(m) {
  return { number: Number(m.meal_num) || null, title: m.meal_title ?? null, status: legacyMealStatus(m.status),
    versioned: Boolean(m.plan_version_id), photoPath: m.photo_path ?? m.photo_url ?? null };
}

function trainingView(day) {
  const record = isObject(day.record) ? day.record : null;
  const v5 = record && String(record.schema_version) === '5' ? record : null;
  const legacy = legacyPayload(record);
  const sessions = (Array.isArray(day.sessions) ? day.sessions : []).map(classifySession);
  const dec = isObject(v5?.training_declaration) && v5.training_declaration.status && v5.training_declaration.status !== S.SIN_REGISTRAR
    ? { status: v5.training_declaration.status, note: v5.training_declaration.note ?? null,
      revision: Number(v5.training_declaration.revision) || 0, declaredAt: v5.training_declaration.declared_at ?? null }
    : null;
  const declarationRevision = Number(v5?.training_declaration?.revision) || 0;
  // El «entrenamiento» del registro anterior a F3 pudo ser el valor preseleccionado (YES): se muestra como declaración de su
  // época, nunca como hecho verificado, y no entra en las métricas.
  const legacyDeclaration = legacy?.training?.completed
    ? { completed: legacy.training.completed, note: legacy.training.difficulty_note ?? null } : null;
  const value = day.dayType?.value ?? null;
  const source = day.dayType?.source ?? 'UNKNOWN';
  let planning;
  if (day.trainingApplicable === false) planning = 'NOT_APPLICABLE';
  else if (source === 'SCHEDULE' && value === 'TRAINING') planning = 'PLANNED';
  else if (source === 'SCHEDULE' && value === 'REST') planning = 'REST';
  else planning = 'UNKNOWN';

  const fromSessions = aggregateSessions(sessions);
  let item = null;
  let activity = false;
  if (planning === 'PLANNED') {
    if (fromSessions) item = { ...fromSessions, source: 'TRAINER_PRO', registered: true };
    else if (dec) item = { status: dec.status, detailInsufficient: false, source: 'ATHLETE_DECLARED', registered: true };
    else item = { status: S.SIN_REGISTRAR, detailInsufficient: false, source: null, registered: false };
  } else if (planning === 'REST') {
    item = { status: S.NO_PROGRAMADO, detailInsufficient: false, source: null, registered: false };
    activity = sessions.length > 0 || (dec && dec.status !== S.NO_REALIZADO);
  } else {
    activity = sessions.length > 0 || Boolean(dec);
  }
  return {
    planning, sessions, declaration: dec, declarationRevision, declarationIsHistorical: Boolean(dec) && sessions.length > 0,
    legacyDeclaration, item, additionalActivity: Boolean(activity),
  };
}

function habitsView(record) {
  const v5 = isObject(record) && String(record.schema_version) === '5' ? record : null;
  const legacy = legacyPayload(record);
  if (isObject(v5?.habits)) {
    return { water: num(v5.habits.water), sleep: num(v5.habits.sleep), steps: num(v5.habits.steps), note: v5.habits.note ?? null,
      revision: Number(v5.habits.revision) || 0, provenance: 'DECLARED', targetsDefined: false };
  }
  if (isObject(legacy?.metrics)) {
    return { water: num(legacy.metrics.water), sleep: num(legacy.metrics.sleep), steps: num(legacy.metrics.steps),
      note: legacy.training?.difficulty_note ?? null, revision: 0, provenance: 'LEGACY', targetsDefined: false };
  }
  return { water: null, sleep: null, steps: null, note: null, revision: 0, provenance: null, targetsDefined: false };
}

/**
 * @param day Hechos de un día tal como los devuelve el servidor (READ o un elemento de RANGE, en camelCase o snake_case).
 */
export function buildDayView(raw) {
  const day = {
    localDate: raw?.localDate ?? raw?.local_date ?? null,
    dayStatus: raw?.dayStatus ?? raw?.day_status ?? 'UNKNOWN',
    record: raw?.record ?? null,
    context: raw?.context ?? null,
    contextReadFailed: Boolean(raw?.contextReadFailed ?? raw?.context_read_failed),
    dayType: raw?.dayType ?? raw?.day_type ?? null,
    sessions: raw?.sessions ?? [],
    trainingApplicable: raw?.trainingApplicable ?? raw?.training_applicable,
    nutritionApplicable: raw?.nutritionApplicable ?? raw?.nutrition_applicable,
  };
  const nutrition = nutritionView(day);
  const training = trainingView(day);
  const habits = habitsView(day.record);
  nutrition.metrics = scopeMetrics(nutrition.planning === 'KNOWN' ? nutrition.items : []);
  training.metrics = scopeMetrics(training.item && training.planning === 'PLANNED' ? [training.item] : []);
  const pending = [];
  if (day.dayStatus === 'OPEN' || day.dayStatus === 'CLOSED') {
    if (nutrition.planning === 'DAY_TYPE_REQUIRED') pending.push({ scope: 'DAY_TYPE' });
    for (const item of nutrition.items) if (item.status === S.SIN_REGISTRAR) pending.push({ scope: 'NUTRITION', key: item.key, title: item.title, number: item.number });
    if (training.item?.status === S.SIN_REGISTRAR) pending.push({ scope: 'TRAINING' });
  }
  const record = isObject(day.record) ? day.record : null;
  return {
    localDate: day.localDate,
    dayStatus: day.dayStatus,
    dayType: { value: day.dayType?.value ?? null, source: day.dayType?.source ?? 'UNKNOWN' },
    revision: record && String(record.schema_version) === '5' ? Number(record.revision) || 0 : 0,
    timeZone: record?.time_zone ?? null,
    legacy: Boolean(legacyPayload(record)),
    nutrition, training, habits, pending,
    flags: {
      contextUnknown: nutrition.planning === 'UNKNOWN' || training.planning === 'UNKNOWN',
      detailInsufficient: training.sessions.some((s) => s.detailInsufficient),
      readFailed: nutrition.planning === 'READ_FAILED',
    },
  };
}

// ------------------------------------------------------------------------------------------------ métricas
/**
 * Ítems con planificación conocida (NO_PROGRAMADO queda fuera). Contrato:
 *   previstos   = REALIZADO + PARCIAL + NO_REALIZADO + SIN_REGISTRAR (+ registrados sin clasificar por falta de detalle)
 *   registrados = REALIZADO + PARCIAL + NO_REALIZADO (+ registrados sin clasificar)
 *   realizados completos = REALIZADO. PARCIAL cuenta en cobertura, nunca como medio realizado.
 */
export function scopeMetrics(items) {
  const m = { planned: 0, registered: 0, reported: 0, done: 0, partial: 0, notDone: 0, unregistered: 0, undetermined: 0 };
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.status === S.NO_PROGRAMADO) continue;
    m.planned += 1;
    if (item.status === S.REALIZADO) m.done += 1;
    else if (item.status === S.PARCIAL) m.partial += 1;
    else if (item.status === S.NO_REALIZADO) m.notDone += 1;
    else if (item.status === S.SIN_REGISTRAR) m.unregistered += 1;
    else m.undetermined += 1;
  }
  m.reported = m.done + m.partial + m.notDone;
  m.registered = m.reported + m.undetermined;
  m.notApplicable = m.planned === 0;
  return m;
}

export function addMetrics(a, b) {
  const keys = ['planned', 'registered', 'reported', 'done', 'partial', 'notDone', 'unregistered', 'undetermined'];
  const out = {};
  for (const k of keys) out[k] = (a?.[k] ?? 0) + (b?.[k] ?? 0);
  out.notApplicable = out.planned === 0;
  return out;
}

const plural = (n, es, esPlural, en, enPlural, locale) => `${n} ${locale === 'en' ? (n === 1 ? en : enPlural) : (n === 1 ? es : esPlural)}`;

/** «3 de 4 reportadas realizadas; 4 de 5 con registro» o, con parciales o sin detalle, la lista explícita. */
export function formatMetrics(m, locale = 'es') {
  const en = locale === 'en';
  if (!m || m.notApplicable) return en ? 'Not applicable' : 'No aplica';
  const coverage = en ? `${m.registered} of ${m.planned} with a record` : `${m.registered} de ${m.planned} con registro`;
  if (m.registered === 0) return coverage;
  if (m.partial === 0 && m.undetermined === 0) {
    return `${en ? `${m.done} of ${m.reported} reported done` : `${m.done} de ${m.reported} reportadas realizadas`}; ${coverage}`;
  }
  const parts = [];
  if (m.done) parts.push(plural(m.done, 'realizada', 'realizadas', 'done', 'done', locale));
  if (m.partial) parts.push(plural(m.partial, 'parcial', 'parciales', 'partial', 'partial', locale));
  if (m.notDone) parts.push(plural(m.notDone, 'no realizada', 'no realizadas', 'not done', 'not done', locale));
  if (m.undetermined) parts.push(plural(m.undetermined, 'registrada sin detalle', 'registradas sin detalle', 'recorded without detail', 'recorded without detail', locale));
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${en ? 'and' : 'y'} ${parts.at(-1)}` : parts[0];
  return `${list}; ${coverage}`;
}

/**
 * Resumen de un rango: suma numeradores y denominadores (nunca promedia porcentajes). Días cerrados y día abierto por
 * separado; los futuros no cuentan; los días sin planificación conocida se cuentan aparte y no aportan denominador.
 */
export function rangeSummary(dayViews) {
  const scopes = ['nutrition', 'training'];
  const summary = { futureDays: 0, openDay: null, closedDays: 0 };
  for (const scope of scopes) summary[scope] = { closed: scopeMetrics([]), open: scopeMetrics([]), unknownDays: 0, notApplicableDays: 0, readFailedDays: 0 };
  for (const view of Array.isArray(dayViews) ? dayViews : []) {
    if (view.dayStatus === 'FUTURE') { summary.futureDays += 1; continue; }
    if (view.dayStatus === 'OPEN') summary.openDay = view.localDate;
    else summary.closedDays += 1;
    for (const scope of scopes) {
      const s = summary[scope];
      const planning = view[scope].planning;
      if (planning === 'UNKNOWN' || planning === 'DAY_TYPE_REQUIRED') s.unknownDays += 1;
      else if (planning === 'READ_FAILED') s.readFailedDays += 1;
      else if (planning === 'NOT_APPLICABLE' || planning === 'NO_PLAN') s.notApplicableDays += 1;
      const bucket = view.dayStatus === 'OPEN' ? 'open' : 'closed';
      s[bucket] = addMetrics(s[bucket], view[scope].metrics);
    }
  }
  for (const scope of scopes) summary[scope].total = addMetrics(summary[scope].closed, summary[scope].open);
  return summary;
}

// ------------------------------------------------------------------------------------------------ hábitos (formulario)
/** Valor de un campo opcional: vacío → null (sin dato), nunca 0. Devuelve {value} o {error}. */
export function parseOptionalNumber(text, { min = 0, max, integer = false } = {}) {
  const raw = typeof text === 'number' ? String(text) : String(text ?? '').trim().replace(',', '.');
  if (raw === '') return { value: null };
  if (integer ? !/^[0-9]+$/.test(raw) : !/^[0-9]+(\.[0-9]+)?$/.test(raw)) return { error: 'INVALID' };
  const value = Number(raw);
  if (value < min || (max !== undefined && value > max)) return { error: 'RANGE' };
  return { value };
}

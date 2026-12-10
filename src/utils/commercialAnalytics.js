// F7.2 de diciembre · Analítica comercial (Embudos y Cohortes) para Coach Élite y Super Admin: lógica pura del panel.
// - Estado del panel en la URL (?view=analytics&ca=cohort&range=180&measure=vigency&plan=elite): recarga, enlaces directos y
//   Atrás/Adelante lo conservan; los valores por defecto no se escriben y los desconocidos vuelven al valor por defecto.
// - Parámetros de la RPC validados aquí ANTES de enviarlos (el servidor los valida otra vez como texto).
// - Modelos de presentación: el embudo y las cohortes se explican con texto (cifra, denominador y estado), nunca solo con color.
// - CSV de agregados: periodo, corte, conteos, denominadores y cobertura; sin identificadores, con protección contra fórmulas.
// Contrato de las cifras: docs/F7_2_METRICS_CONTRACT.md.
import { ANALYTICS_URL_KEYS } from './commandCenterViews.js';

export const CA_RPC = 'genesis_commercial_analytics';
export const CA_RANGES = Object.freeze(['30', '90', '180', 'ALL']);
export const CA_DEFAULT_RANGE = '90';
export const CA_TABS = Object.freeze({ funnel: 'FUNNEL', cohort: 'COHORT' });
export const CA_MEASURES = Object.freeze({ activity: 'ACTIVITY', vigency: 'VIGENCY', continuity: 'CONTINUITY' });
export const CA_PLANS = Object.freeze(['ALL', 'IGNICION', 'EVOLUCION', 'ELITE']);
/** Parámetros de URL propios del panel: se borran al salir de la vista de analítica. */
export const CA_URL_KEYS = ANALYTICS_URL_KEYS;
export const CA_DETAIL_STATUSES = Object.freeze(['REACHED', 'NOT_REACHED', 'FUTURE', 'UNKNOWN']);
/** Escalones del mapa de calor: proporción del acento mezclada con la superficie (una sola tonalidad, de claro a intenso). */
export const CA_HEAT_MIX = Object.freeze([6, 12, 18, 26, 34]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZONE_RE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;
const MONTH_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const lang = (locale) => (locale === 'en' ? 'en' : 'es');
const slug = (table, value) => Object.keys(table).find((key) => table[key] === value) || null;

// ------------------------------------------------------------------------------------------------ textos (ES/EN)
const TEXT = {
  es: {
    title: 'Embudos y cohortes',
    coachIntro: 'Tu cartera actual de Coach Élite: altas, programas, hitos y renovaciones con su fecha real. Sin diarios, síntomas, fotos, chat ni Women\'s.',
    adminIntro: 'Red de coaches: registro, licencia, primer atleta y tracción. «Plan actual» segmenta por el plan de hoy, no por el que tenían entonces.',
    tabs: { FUNNEL: 'Embudo', COHORT: 'Cohortes' },
    rangeLabel: 'Periodo',
    ranges: { 30: '30 días', 90: '90 días', 180: '180 días', ALL: 'Todo' },
    planLabel: 'Plan actual',
    plans: { ALL: 'Todos', IGNICION: 'Ignición', EVOLUCION: 'Evolución', ELITE: 'Élite' },
    measureLabel: 'Medida',
    measures: { ACTIVITY: 'Actividad observada', VIGENCY: 'Vigencia contractual', CONTINUITY: 'Continuidad comprobada' },
    measureHelp: {
      ACTIVITY: 'Semana (o mes) con al menos una sesión registrada, o una declaración de Disciplina si es elegible. El chat, las aperturas de pantalla y las comidas planificadas no cuentan.',
      VIGENCY: 'Estado a la fecha de cierre de la ventana: había un programa (o licencia) vigente. No dice si hubo actividad.',
      CONTINUITY: 'Vigente y activo en todas las ventanas hasta esta, sin semanas sin cobertura. Una semana sin datos deja el resultado desconocido.',
    },
    refresh: 'Actualizar', exportCsv: 'Exportar CSV', retry: 'Reintentar', close: 'Cerrar', loading: 'Cargando analítica…',
    loadError: 'No se pudo cargar la analítica.',
    errors: {
      GENESIS_ANALYTICS_PLAN_REQUIRED: 'La analítica comercial es del plan Élite.',
      GENESIS_ANALYTICS_ACCESS_DENIED: 'Tu cuenta no tiene acceso a esta analítica.',
      GENESIS_ANALYTICS_AUTH_REQUIRED: 'Tu sesión terminó. Vuelve a entrar.',
      INVALID: 'Los filtros no son válidos. Se restauraron los valores por defecto.',
      UNAVAILABLE: 'La analítica aún no está instalada en este entorno.',
    },
    cut: 'Corte', window: 'Ventana', windowAll: 'Desde el primer registro', zone: 'Zona horaria', cohortsFrom: 'Cohortes desde',
    sinceStart: 'desde el inicio',
    noData: 'Sin datos', future: 'Futuro', empty: 'Vacía',
    states: {
      EMPTY: 'Cohorte vacía', FUTURE: 'Ventana futura', OUT_OF_FORCE: 'Sin programa vigente', NO_EVIDENCE: 'Sin evidencia',
      MEASURED: 'Medido', LOW_SAMPLE: 'Evidencia insuficiente',
    },
    stateHelp: {
      EMPTY: 'No hay unidades en esta cohorte.',
      FUTURE: 'La ventana todavía no se cumplió para ninguna unidad.',
      OUT_OF_FORCE: 'Ventanas cumplidas, pero ninguna unidad tenía programa vigente en ellas.',
      NO_EVIDENCE: 'Hay unidades, pero ninguna es medible (fuente sin cobertura o estado sin fecha).',
      MEASURED: 'Tasa sobre las unidades medidas. El 0 % solo aparece con denominador.',
      LOW_SAMPLE: 'Menos de 5 unidades medidas: la tasa se muestra sin color y no entra en «mejor cohorte».',
    },
    stages: {
      COACH: {
        ENTRY: 'Alta', PROGRAM: 'Primer programa', PLAN: 'Plan verificable', S4: 'Semana 4', S8: 'Semana 8', S10: 'Semana 10',
        SURVEY: 'Encuesta completada', RENEWAL: 'Renovación confirmada',
      },
      ADMIN: {
        ENTRY: 'Registro de coach', LICENSE: 'Licencia activada', FIRST_ATHLETE: 'Primer atleta activo', TRACTION_5: 'Tracción 5+',
        TRACTION_15: 'Tracción 15+',
      },
    },
    stageHelp: {
      COACH: {
        ENTRY: 'Atletas de tu cartera actual registrados en el periodo (base del embudo).',
        PROGRAM: 'Con su primer programa activado.',
        PLAN: 'Con una versión nutricional aprobada o una sesión registrada en ese programa (la primera de las dos pruebas).',
        S4: 'Programa de origen vigente al cumplir 28 días.', S8: 'Vigente al cumplir 56 días.', S10: 'Vigente al cumplir 70 días. S10 no es renovación.',
      },
      ADMIN: {
        ENTRY: 'Coaches registrados en el periodo (base del embudo).',
        LICENSE: 'Con su aprobación de licencia fechada en el historial.',
        FIRST_ATHLETE: 'Con un primer atleta con programa activado.',
        TRACTION_5: 'Con 5 atletas distintos con programa.',
      },
    },
    reached: 'alcanzaron', ofStep: 'del paso anterior', ofEntry: 'de la entrada', pendingWindow: 'aún sin plazo cumplido',
    unknownDate: 'estado sin fecha', denominatorNote: 'Denominador: el paso anterior con el plazo cumplido.',
    stageAction: 'Ver quién', funnelAria: 'Embudo del periodo: barras proporcionales a la entrada',
    comparison: 'Periodo anterior equivalente', comparisonPrev: 'Antes', comparisonDelta: 'Cambio',
    comparisonHidden: {
      ALL_RANGE: 'Sin comparación: «Todo» no tiene un periodo anterior equivalente.',
      COVERAGE: 'Comparación oculta: el periodo anterior empieza antes de la cobertura de alguna fuente.',
      SAMPLE: 'Comparación oculta: alguno de los dos periodos tiene menos de 5 casos.',
    },
    pp: 'pp',
    indicators: 'Indicadores', population: 'Población',
    portfolio: 'Cartera actual', entries: 'Entradas del periodo',
    omitted: 'Omitidos por atribución no reconstruible (tienen programas o sesiones de otro coach)',
    licenseUnknown: 'Activos sin fecha de licencia en el historial (cobertura)',
    renewal: 'Renovación confirmada', renewalNote: (gap) => `Programas vencidos hace más de ${gap} días o ya renovados. S10 ≠ renovación.`,
    renewalGap: (gap) => `renovaciones con interrupción > ${gap} días`,
    survey: 'Encuesta (programas con nutrición)', invitations: 'Invitaciones nominales',
    invitationsNote: 'Aceptadas sobre invitaciones resueltas (aceptadas, revocadas o caducadas). Las pendientes no cuentan.',
    issued: 'emitidas', pending: 'pendientes', resolved: 'resueltas',
    activityWeeks: 'Actividad en la semana previa a cada hito',
    activityNote: 'Unidades con plan verificable. Observables: con alguna fuente cubierta en esa semana.',
    traction15: 'Tracción 15+ (sobre licencias fechadas)', elitePlan: 'Plan Élite (plan actual, sin fecha)',
    observable: 'observables', uncovered: 'sin cobertura', outOfForce: 'sin programa vigente', futureUnits: 'futuras',
    known: 'con estado conocido', unknown: 'desconocidas', active: 'activas', units: 'unidades',
    cohortsCoachNote: 'Una fila por mes de inicio del programa de origen; cada atleta cuenta una vez por cohorte. S0–S12 = semanas desde el inicio.',
    cohortsAdminNote: (days) => `Una fila por mes de registro del coach. M0–M6 = ventanas de ${days} días desde el registro.`,
    cohortMonth: 'Cohorte', cohortUnits: 'Unidades', cellAction: 'Ver unidades de la celda',
    best: 'Mejor cohorte con evidencia suficiente', bestNone: 'Ninguna cohorte tiene evidencia suficiente (≥ 5 medidas y ≥ 80 % de cobertura).',
    truncated: 'Se muestran las 24 cohortes más recientes.',
    exampleNote: 'Modo ejemplo · Datos ficticios: no corresponde a ninguna cartera real.',
    legend: 'Leyenda', legendScale: 'Tasa medida (más intenso = mayor)', legendNoFill: 'Sin color: estado sin tasa o evidencia insuficiente',
    coverage: 'Cobertura de las fuentes', coverageNote: 'Primer registro de cada fuente en esta instancia: antes no hay evidencia histórica y no se reconstruye.',
    coverageNone: 'sin registros',
    sources: {
      programs: 'Programas', sessions: 'Sesiones registradas', nutritionApprovals: 'Versiones nutricionales aprobadas',
      discipline: 'Declaraciones de Disciplina', surveys: 'Encuestas', invitations: 'Invitaciones nominales', licenseEvents: 'Eventos de licencia',
    },
    tableView: 'Tabla de datos', emptyFunnel: 'No hay altas en este periodo.', emptyCohorts: 'No hay cohortes en este periodo.',
    detail: 'Detalle', detailOf: 'Detalle de', detailEmpty: 'No hay unidades con este estado.',
    detailStatus: { REACHED: 'Alcanzado', NOT_REACHED: 'No alcanzado', FUTURE: 'Plazo futuro', UNKNOWN: 'Sin datos' },
    unitStatus: {
      ACTIVE: 'Activa', INACTIVE: 'Sin actividad', UNCOVERED: 'Sin cobertura', OUT_OF_FORCE: 'Sin programa vigente', FUTURE: 'Futura',
      VIGENT: 'Vigente', NOT_VIGENT: 'No vigente', UNKNOWN: 'Desconocido', CONTINUOUS: 'Continua', BROKEN: 'Interrumpida',
    },
    openProfile: 'Abrir ficha', openChat: 'Abrir chat', openCoach: 'Ver coach en el resumen',
    registered: 'Registro', programStart: 'Inicio del programa', programEnd: 'Fin', planAt: 'Plan verificable', renewedAt: 'Renovado',
    licenseAt: 'Licencia', firstAthleteAt: 'Primer atleta', fifthAthleteAt: '5.º atleta', status: 'Estado', plan: 'Plan',
    previous: 'Anterior', next: 'Siguiente', page: (p, total) => `Página ${p} de ${total}`, total: (n) => `${n} en total`,
    rulesVersion: 'Reglas',
  },
  en: {
    title: 'Funnels and cohorts',
    coachIntro: 'Your current Élite coach portfolio: sign-ups, programs, milestones and renewals with their real dates. No diaries, symptoms, photos, chat or Women\'s data.',
    adminIntro: 'Coach network: sign-up, license, first athlete and traction. "Current plan" segments by today\'s plan, not the plan they had then.',
    tabs: { FUNNEL: 'Funnel', COHORT: 'Cohorts' },
    rangeLabel: 'Period',
    ranges: { 30: '30 days', 90: '90 days', 180: '180 days', ALL: 'All' },
    planLabel: 'Current plan',
    plans: { ALL: 'All', IGNICION: 'Ignition', EVOLUCION: 'Evolution', ELITE: 'Élite' },
    measureLabel: 'Measure',
    measures: { ACTIVITY: 'Observed activity', VIGENCY: 'Contract in force', CONTINUITY: 'Verified continuity' },
    measureHelp: {
      ACTIVITY: 'Week (or month) with at least one logged session, or an eligible Discipline declaration. Chat, screen opens and planned meals do not count.',
      VIGENCY: 'State at the window close date: a program (or license) was in force. It does not say whether there was activity.',
      CONTINUITY: 'In force and active in every window up to this one, with no uncovered weeks. A week without data leaves the result unknown.',
    },
    refresh: 'Refresh', exportCsv: 'Export CSV', retry: 'Retry', close: 'Close', loading: 'Loading analytics…',
    loadError: 'Could not load the analytics.',
    errors: {
      GENESIS_ANALYTICS_PLAN_REQUIRED: 'Commercial analytics is part of the Élite plan.',
      GENESIS_ANALYTICS_ACCESS_DENIED: 'Your account cannot access these analytics.',
      GENESIS_ANALYTICS_AUTH_REQUIRED: 'Your session ended. Sign in again.',
      INVALID: 'The filters were not valid. Defaults were restored.',
      UNAVAILABLE: 'Analytics is not installed in this environment yet.',
    },
    cut: 'Cut-off', window: 'Window', windowAll: 'Since the first record', zone: 'Time zone', cohortsFrom: 'Cohorts since',
    sinceStart: 'since the start',
    noData: 'No data', future: 'Future', empty: 'Empty',
    states: {
      EMPTY: 'Empty cohort', FUTURE: 'Future window', OUT_OF_FORCE: 'No program in force', NO_EVIDENCE: 'No evidence',
      MEASURED: 'Measured', LOW_SAMPLE: 'Insufficient evidence',
    },
    stateHelp: {
      EMPTY: 'There are no units in this cohort.',
      FUTURE: 'The window has not elapsed for any unit yet.',
      OUT_OF_FORCE: 'Windows elapsed, but no unit had a program in force during them.',
      NO_EVIDENCE: 'There are units, but none can be measured (uncovered source or undated state).',
      MEASURED: 'Rate over the measured units. 0 % only appears with a denominator.',
      LOW_SAMPLE: 'Fewer than 5 measured units: the rate is shown without color and is excluded from "best cohort".',
    },
    stages: {
      COACH: {
        ENTRY: 'Sign-up', PROGRAM: 'First program', PLAN: 'Verifiable plan', S4: 'Week 4', S8: 'Week 8', S10: 'Week 10',
        SURVEY: 'Survey completed', RENEWAL: 'Confirmed renewal',
      },
      ADMIN: {
        ENTRY: 'Coach sign-up', LICENSE: 'License activated', FIRST_ATHLETE: 'First active athlete', TRACTION_5: 'Traction 5+',
        TRACTION_15: 'Traction 15+',
      },
    },
    stageHelp: {
      COACH: {
        ENTRY: 'Athletes in your current portfolio who signed up in the period (funnel base).',
        PROGRAM: 'With their first program activated.',
        PLAN: 'With an approved nutrition version or a logged session in that program (whichever proof came first).',
        S4: 'Origin program in force at day 28.', S8: 'In force at day 56.', S10: 'In force at day 70. Week 10 is not a renewal.',
      },
      ADMIN: {
        ENTRY: 'Coaches who signed up in the period (funnel base).',
        LICENSE: 'With a dated license approval in the history.',
        FIRST_ATHLETE: 'With a first athlete whose program was activated.',
        TRACTION_5: 'With 5 distinct athletes with programs.',
      },
    },
    reached: 'reached', ofStep: 'of previous step', ofEntry: 'of entry', pendingWindow: 'window not yet elapsed',
    unknownDate: 'undated state', denominatorNote: 'Denominator: the previous step with its window elapsed.',
    stageAction: 'See who', funnelAria: 'Period funnel: bars proportional to the entry',
    comparison: 'Equivalent previous period', comparisonPrev: 'Before', comparisonDelta: 'Change',
    comparisonHidden: {
      ALL_RANGE: 'No comparison: "All" has no equivalent previous period.',
      COVERAGE: 'Comparison hidden: the previous period starts before some source\'s coverage.',
      SAMPLE: 'Comparison hidden: one of the two periods has fewer than 5 cases.',
    },
    pp: 'pp',
    indicators: 'Indicators', population: 'Population',
    portfolio: 'Current portfolio', entries: 'Entries in the period',
    omitted: 'Omitted because attribution cannot be rebuilt (they have programs or sessions from another coach)',
    licenseUnknown: 'Active without a license date in the history (coverage)',
    renewal: 'Confirmed renewal', renewalNote: (gap) => `Programs that ended more than ${gap} days ago or were already renewed. Week 10 ≠ renewal.`,
    renewalGap: (gap) => `renewals with a gap > ${gap} days`,
    survey: 'Survey (programs with nutrition)', invitations: 'Named invitations',
    invitationsNote: 'Accepted over resolved invitations (accepted, revoked or expired). Pending ones do not count.',
    issued: 'issued', pending: 'pending', resolved: 'resolved',
    activityWeeks: 'Activity in the week before each milestone',
    activityNote: 'Units with a verifiable plan. Observable: with some covered source in that week.',
    traction15: 'Traction 15+ (over dated licenses)', elitePlan: 'Élite plan (current plan, undated)',
    observable: 'observable', uncovered: 'uncovered', outOfForce: 'no program in force', futureUnits: 'future',
    known: 'with known state', unknown: 'unknown', active: 'active', units: 'units',
    cohortsCoachNote: 'One row per start month of the origin program; each athlete counts once per cohort. W0–W12 = weeks since the start.',
    cohortsAdminNote: (days) => `One row per coach sign-up month. M0–M6 = ${days}-day windows since sign-up.`,
    cohortMonth: 'Cohort', cohortUnits: 'Units', cellAction: 'See the cell units',
    best: 'Best cohort with sufficient evidence', bestNone: 'No cohort has sufficient evidence (≥ 5 measured and ≥ 80 % coverage).',
    truncated: 'Showing the 24 most recent cohorts.',
    exampleNote: 'Example mode · Fictional data: it does not belong to any real portfolio.',
    legend: 'Legend', legendScale: 'Measured rate (more intense = higher)', legendNoFill: 'No color: state without a rate or insufficient evidence',
    coverage: 'Source coverage', coverageNote: 'First record of each source in this instance: before it there is no historical evidence and nothing is rebuilt.',
    coverageNone: 'no records',
    sources: {
      programs: 'Programs', sessions: 'Logged sessions', nutritionApprovals: 'Approved nutrition versions',
      discipline: 'Discipline declarations', surveys: 'Surveys', invitations: 'Named invitations', licenseEvents: 'License events',
    },
    tableView: 'Data table', emptyFunnel: 'No sign-ups in this period.', emptyCohorts: 'No cohorts in this period.',
    detail: 'Detail', detailOf: 'Detail of', detailEmpty: 'No units with this state.',
    detailStatus: { REACHED: 'Reached', NOT_REACHED: 'Not reached', FUTURE: 'Future window', UNKNOWN: 'No data' },
    unitStatus: {
      ACTIVE: 'Active', INACTIVE: 'No activity', UNCOVERED: 'Uncovered', OUT_OF_FORCE: 'No program in force', FUTURE: 'Future',
      VIGENT: 'In force', NOT_VIGENT: 'Not in force', UNKNOWN: 'Unknown', CONTINUOUS: 'Continuous', BROKEN: 'Broken',
    },
    openProfile: 'Open profile', openChat: 'Open chat', openCoach: 'View coach in overview',
    registered: 'Sign-up', programStart: 'Program start', programEnd: 'End', planAt: 'Verifiable plan', renewedAt: 'Renewed',
    licenseAt: 'License', firstAthleteAt: 'First athlete', fifthAthleteAt: '5th athlete', status: 'Status', plan: 'Plan',
    previous: 'Previous', next: 'Next', page: (p, total) => `Page ${p} of ${total}`, total: (n) => `${n} in total`,
    rulesVersion: 'Rules',
  },
};

export const analyticsText = (locale) => TEXT[lang(locale)];

/** Etiqueta de columna de cohorte: S4 → «S4» (ES) o «W4» (EN); M2 se mantiene. */
export const columnLabel = (column, locale) => (lang(locale) === 'en' && /^S\d+$/.test(column) ? `W${column.slice(1)}` : column);

// ------------------------------------------------------------------------------------------------ estado en la URL
const RANGE_SLUGS = Object.freeze({ 30: '30', 90: '90', 180: '180', all: 'ALL' });
const PLAN_SLUGS = Object.freeze({ ignicion: 'IGNICION', evolucion: 'EVOLUCION', elite: 'ELITE' });

/** Estado del panel desde los parámetros de búsqueda. `scope` = 'COACH' | 'ADMIN' (el filtro de plan es solo de Super Admin). */
export function analyticsStateFromParams(params, scope = 'COACH') {
  const get = (key) => (typeof params?.get === 'function' ? params.get(key) : null);
  const tab = Object.hasOwn(CA_TABS, String(get('ca') || '')) ? CA_TABS[get('ca')] : 'FUNNEL';
  const range = Object.hasOwn(RANGE_SLUGS, String(get('range') || '')) ? RANGE_SLUGS[get('range')] : CA_DEFAULT_RANGE;
  const measure = Object.hasOwn(CA_MEASURES, String(get('measure') || '')) ? CA_MEASURES[get('measure')] : 'ACTIVITY';
  const plan = scope === 'ADMIN' && Object.hasOwn(PLAN_SLUGS, String(get('plan') || '')) ? PLAN_SLUGS[get('plan')] : 'ALL';
  return { tab, range, measure, plan };
}

/** Nuevos parámetros al cambiar el estado del panel: conserva los ajenos y no escribe los valores por defecto. */
export function nextAnalyticsParams(current, patch = {}, scope = 'COACH') {
  const params = new URLSearchParams(current);
  const state = { ...analyticsStateFromParams(params, scope), ...patch };
  const write = (key, value, fallback) => (value === fallback || value === null ? params.delete(key) : params.set(key, value));
  write('ca', slug(CA_TABS, state.tab), 'funnel');
  write('range', slug(RANGE_SLUGS, state.range), slug(RANGE_SLUGS, CA_DEFAULT_RANGE));
  write('measure', slug(CA_MEASURES, state.measure), 'activity');
  write('plan', scope === 'ADMIN' ? slug(PLAN_SLUGS, state.plan) : null, null);
  return params;
}

/** Borra los parámetros del panel (al salir de la vista de analítica). */
export function withoutAnalyticsParams(params) {
  for (const key of CA_URL_KEYS) params.delete(key);
  return params;
}

// ------------------------------------------------------------------------------------------------ parámetros de la RPC
/** Zona IANA del navegador si tiene forma válida; si no, null (el servidor usa su zona por defecto). */
export function browserTimeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return ZONE_RE.test(String(zone || '')) ? zone : null;
  } catch {
    return null;
  }
}

const fail = (reason) => { throw Object.assign(new Error(`GENESIS_ANALYTICS_CLIENT_${reason}`), { code: 'CLIENT_INVALID' }); };

/** Payload del agregado (FUNNEL o COHORT), validado antes de enviarlo. */
export function aggregatePayload({ scope, tab, range, plan = 'ALL', zone = null }) {
  if (!['COACH', 'ADMIN'].includes(scope)) fail('SCOPE');
  if (!Object.values(CA_TABS).includes(tab)) fail('TAB');
  if (!CA_RANGES.includes(range)) fail('RANGE');
  const payload = { range };
  if (zone !== null) {
    if (!ZONE_RE.test(String(zone))) fail('ZONE');
    payload.zone = zone;
  }
  if (scope === 'ADMIN') {
    if (!CA_PLANS.includes(plan)) fail('PLAN');
    if (plan !== 'ALL') payload.plan = plan;
  }
  return { action: tab, payload };
}

const COACH_STAGES = Object.freeze(['ENTRY', 'PROGRAM', 'PLAN', 'S4', 'S8', 'S10', 'SURVEY', 'RENEWAL']);
const ADMIN_STAGES = Object.freeze(['ENTRY', 'LICENSE', 'FIRST_ATHLETE', 'TRACTION_5', 'TRACTION_15']);
const COACH_COLUMNS = Object.freeze(['S0', 'S1', 'S2', 'S4', 'S8', 'S10', 'S12']);

/** Payload del detalle (una etapa del embudo o una celda de cohorte), validado antes de enviarlo. Página desde 0. */
export function detailPayload({ scope, base, stage, status = 'REACHED', month, column, measure, page = 0 }) {
  const { payload } = aggregatePayload({ ...base, scope });
  if (!Number.isInteger(page) || page < 0 || page > 400) fail('PAGE');
  if (base.tab === 'FUNNEL') {
    if (!(scope === 'COACH' ? COACH_STAGES : ADMIN_STAGES).includes(stage)) fail('STAGE');
    if (!CA_DETAIL_STATUSES.includes(status)) fail('STATUS');
    return { action: 'DETAIL', payload: { ...payload, view: 'FUNNEL', stage, status, page: String(page) } };
  }
  if (!MONTH_RE.test(String(month || ''))) fail('MONTH');
  if (scope === 'COACH' ? !COACH_COLUMNS.includes(column) : !/^M[0-6]$/.test(String(column || ''))) fail('COLUMN');
  if (!Object.values(CA_MEASURES).includes(measure)) fail('MEASURE');
  return { action: 'DETAIL', payload: { ...payload, view: 'COHORT', month, column, measure, page: String(page) } };
}

/** Clave estable de caché por acción y payload (el orden de las claves no importa). */
export function cacheKey(action, payload) {
  const sorted = Object.keys(payload || {}).sort().map((key) => [key, payload[key]]);
  return `${action}:${JSON.stringify(sorted)}`;
}

/** Código del error del servidor (GENESIS_ANALYTICS_*) o una clase genérica. */
export function analyticsErrorCode(error) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  const match = /GENESIS_ANALYTICS_[A-Z_]+/.exec(text);
  if (match) {
    return /_(RANGE|ZONE|PLAN_FILTER|PAYLOAD|ACTION|VIEW|STAGE|STATUS|MONTH|COLUMN|MEASURE|PAGE)_INVALID$/.test(match[0]) ? 'INVALID' : match[0];
  }
  if (error?.code === 'CLIENT_INVALID') return 'INVALID';
  if (error?.code === 'PGRST202' || error?.code === '42883') return 'UNAVAILABLE';
  return 'ERROR';
}

// ------------------------------------------------------------------------------------------------ formato
const locales = { es: 'es-ES', en: 'en-US' };

export function formatNumber(value, locale, digits = 0) {
  return new Intl.NumberFormat(locales[lang(locale)], { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value);
}

/** Tasa con estado: null → «Sin datos» (nunca 0 % sin denominador). */
export function formatRate(rate, locale) {
  if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return analyticsText(locale).noData;
  return `${formatNumber(Number(rate), locale, 1)} %`;
}

/** Diferencia en puntos porcentuales con signo; null si falta alguna tasa. */
export function rateDelta(current, previous) {
  if ([current, previous].some((v) => v === null || v === undefined || !Number.isFinite(Number(v)))) return null;
  return Math.round((Number(current) - Number(previous)) * 10) / 10;
}

export function formatDelta(delta, locale) {
  if (delta === null) return analyticsText(locale).noData;
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
  return `${sign}${formatNumber(Math.abs(delta), locale, 1)} ${analyticsText(locale).pp}`;
}

export function formatDate(value, locale, { time = false } = {}) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locales[lang(locale)], time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
}

/** «2026-11» → «nov 2026» / «Nov 2026» (sin desplazar la zona: el mes ya viene calculado en la zona pedida). */
export function formatMonth(month, locale) {
  if (!MONTH_RE.test(String(month || ''))) return String(month || '');
  const [year, mm] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(locales[lang(locale)], { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, mm - 1, 15)));
}

/**
 * Primer mes de cohorte incluido por un periodo (el servidor incluye las cohortes cuyo mes, en la zona pedida, empieza en o
 * después del mes de «corte − periodo»). null en «Todo» o si faltan datos. Devuelve «YYYY-MM».
 */
export function cohortStartMonth(cut, range, zone = 'UTC') {
  if (!cut || !['30', '90', '180'].includes(String(range))) return null;
  const at = new Date(new Date(cut).getTime() - Number(range) * 86400000);
  if (Number.isNaN(at.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit' }).formatToParts(at);
    return `${parts.find((p) => p.type === 'year').value}-${parts.find((p) => p.type === 'month').value}`;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------------ modelos de presentación
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Filas del embudo: ancho proporcional a la entrada, tasas, casos futuros/desconocidos y la etapa del periodo anterior. */
export function funnelRows(data) {
  const stages = Array.isArray(data?.stages) ? data.stages : [];
  const entry = num(stages[0]?.count);
  const previous = data?.comparison?.available ? new Map((data.comparison.stages || []).map((stage) => [stage.id, stage])) : null;
  return stages.map((stage, index) => {
    const prev = previous?.get(stage.id) || null;
    return {
      id: stage.id,
      index,
      count: num(stage.count),
      eligible: num(stage.eligible),
      future: num(stage.future),
      unknown: num(stage.unknown),
      rateStep: stage.rateStep ?? null,
      rateGlobal: stage.rateGlobal ?? null,
      share: entry > 0 ? Math.min(100, (num(stage.count) / entry) * 100) : 0,
      previous: prev ? { count: num(prev.count), rateStep: prev.rateStep ?? null } : null,
      delta: prev && index > 0 ? rateDelta(stage.rateStep, prev.rateStep) : null,
    };
  });
}

const MEASURE_FIELDS = Object.freeze({
  ACTIVITY: { yes: 'active', den: 'observable', gap: 'uncovered' },
  VIGENCY: { yes: 'vigent', den: 'known', gap: 'unknown' },
  CONTINUITY: { yes: 'continuous', den: 'known', gap: 'unknown' },
});
const MEASURE_KEYS = Object.freeze({ ACTIVITY: 'activity', VIGENCY: 'vigency', CONTINUITY: 'continuity' });

/** Escalón 0–4 del mapa de calor para una tasa medida (cinco tramos de 20 puntos); null sin tasa. */
export function heatLevel(rate) {
  if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return null;
  return Math.min(4, Math.max(0, Math.floor(Number(rate) / 20)));
}

/**
 * Celda de cohorte para una medida: estado (incluye LOW_SAMPLE si hay tasa con menos de `minSample` medidas), numerador,
 * denominador, huecos y escalón de color (solo con evidencia suficiente).
 */
export function cohortCell(cell, measure, minSample = 5) {
  const fields = MEASURE_FIELDS[measure] || MEASURE_FIELDS.ACTIVITY;
  const raw = cell?.[MEASURE_KEYS[measure] || 'activity'];
  if (!raw) return { state: 'EMPTY', numerator: 0, denominator: 0, eligible: 0, gap: 0, outOfForce: 0, future: 0, rate: null, level: null };
  const denominator = num(raw[fields.den]);
  const measured = raw.state === 'MEASURED';
  const lowSample = measured && denominator < minSample;
  return {
    state: lowSample ? 'LOW_SAMPLE' : raw.state,
    numerator: num(raw[fields.yes]),
    denominator,
    eligible: num(raw.eligible),
    gap: num(raw[fields.gap]),
    outOfForce: num(raw.outOfForce),
    future: num(raw.future),
    rate: measured ? raw.rate ?? null : null,
    level: measured && !lowSample ? heatLevel(raw.rate) : null,
  };
}

/** Filas del mapa de calor: una por cohorte, con sus celdas en el orden de `columns`. */
export function cohortRows(data, measure, minSample = num(data?.parameters?.minSample) || 5) {
  const columns = Array.isArray(data?.columns) ? data.columns : [];
  return (Array.isArray(data?.cohorts) ? data.cohorts : []).map((cohort) => ({
    month: cohort.month,
    units: num(cohort.units),
    cells: columns.map((column) => ({ column, ...cohortCell(cohort.cells?.[column], measure, minSample) })),
  }));
}

/** Fuentes de cobertura en orden fijo (solo las que trae la respuesta). */
export function coverageRows(coverage) {
  const order = ['programs', 'sessions', 'nutritionApprovals', 'discipline', 'surveys', 'invitations', 'licenseEvents'];
  return order.filter((key) => coverage && Object.hasOwn(coverage, key)).map((key) => ({ id: key, first: coverage[key] || null }));
}

/** Total de páginas del detalle. */
export const pageCount = (total, pageSize) => Math.max(1, Math.ceil(num(total) / Math.max(1, num(pageSize) || 25)));

/** Enlaces autorizados de una fila del detalle del coach: ficha (id de atleta válido) y chat (solo con cuenta de usuario). */
export function detailLinks(item) {
  const links = {};
  if (UUID_RE.test(String(item?.athleteId || ''))) links.profile = `/coach/client/${item.athleteId}?tab=overview`;
  if (UUID_RE.test(String(item?.userId || ''))) links.chat = `/chat?con=${item.userId}`;
  return links;
}

// ------------------------------------------------------------------------------------------------ CSV de agregados
/**
 * Celda CSV: los textos que empiezan por = + - @ tabulador o retorno se prefijan con «'» (inyección de fórmulas) y se
 * entrecomillan si llevan comillas, comas, punto y coma o saltos de línea. Los números se escriben tal cual.
 */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const CSV_COLUMNS = Object.freeze([
  'scope', 'view', 'range', 'window_from', 'window_to', 'cut', 'time_zone', 'plan_filter', 'rules_version',
  'section', 'id', 'label', 'cohort_month', 'column', 'measure', 'state',
  'numerator', 'denominator', 'rate_pct', 'rate_global_pct', 'future', 'unknown_or_uncovered', 'out_of_force', 'note',
]);

/**
 * CSV de agregados de una respuesta FUNNEL o COHORT (sin identificadores ni nombres). Líneas CRLF.
 * F7.3: `example` (Modo Ejemplo) añade una primera fila NOTE/EXAMPLE que lo declara como datos ficticios.
 */
export function analyticsCsv(data, locale = 'es', { example = false } = {}) {
  if (!data || !['FUNNEL', 'COHORT'].includes(data.view)) return `${CSV_COLUMNS.join(',')}\r\n`;
  const t = analyticsText(locale);
  const scope = data.scope === 'ADMIN' ? 'ADMIN' : 'COACH';
  const base = {
    scope, view: data.view, range: data.range,
    window_from: data.window?.from ?? (data.view === 'COHORT' ? cohortStartMonth(data.cut, data.range, data.zone) ?? '' : ''),
    window_to: data.window?.to ?? data.cut ?? '',
    cut: data.cut ?? '', time_zone: data.zone ?? '', plan_filter: data.plan ?? (scope === 'ADMIN' ? 'ALL' : ''),
    rules_version: data.rulesVersion ?? '',
  };
  const rows = [];
  const add = (row) => rows.push({ ...base, ...row });
  const stageLabel = (id) => t.stages[scope][id] || id;
  if (example) add({ section: 'NOTE', id: 'EXAMPLE', label: t.exampleNote, state: 'FICTIONAL' });

  if (data.view === 'FUNNEL') {
    for (const row of funnelRows(data)) {
      add({ section: 'STAGE', id: row.id, label: stageLabel(row.id), numerator: row.count, denominator: row.index === 0 ? null : row.eligible,
        rate_pct: row.rateStep, rate_global_pct: row.rateGlobal, future: row.future, unknown_or_uncovered: row.unknown });
    }
    if (data.comparison?.available) {
      for (const stage of data.comparison.stages || []) {
        add({ section: 'COMPARISON', id: stage.id, label: stageLabel(stage.id), window_from: data.comparison.window?.from ?? '',
          window_to: data.comparison.window?.to ?? '', cut: data.comparison.cut ?? '', numerator: num(stage.count),
          denominator: stage.eligible ?? null, rate_pct: stage.rateStep ?? null });
      }
    } else if (data.comparison) {
      add({ section: 'COMPARISON', id: 'HIDDEN', label: t.comparisonHidden[data.comparison.reason] || '', state: data.comparison.reason ?? '' });
    }
    const pop = data.population || {};
    if (scope === 'COACH') {
      add({ section: 'POPULATION', id: 'PORTFOLIO', label: t.portfolio, numerator: num(pop.portfolio) });
      add({ section: 'POPULATION', id: 'OMITTED_ATTRIBUTION', label: t.omitted, numerator: num(pop.omittedAttribution) });
      const ind = data.indicators || {};
      if (ind.renewal) {
        add({ section: 'INDICATOR', id: 'RENEWAL', label: t.renewal, numerator: num(ind.renewal.renewed), denominator: num(ind.renewal.eligible),
          rate_pct: ind.renewal.rate ?? null, future: num(ind.renewal.future), note: t.renewalGap(num(ind.renewal.gapDays)) + `: ${num(ind.renewal.gapOverDays)}` });
      }
      if (ind.survey) {
        add({ section: 'INDICATOR', id: 'SURVEY', label: t.survey, numerator: num(ind.survey.completed), denominator: num(ind.survey.eligible),
          rate_pct: ind.survey.rate ?? null });
      }
      if (ind.invitations) {
        add({ section: 'INDICATOR', id: 'INVITATIONS', label: t.invitations, numerator: num(ind.invitations.accepted),
          denominator: num(ind.invitations.resolved), rate_pct: ind.invitations.rate ?? null,
          note: `${t.issued}: ${num(ind.invitations.issued)}; ${t.pending}: ${num(ind.invitations.pending)}` });
      }
      for (const week of ind.activity || []) {
        add({ section: 'ACTIVITY_WEEK', id: week.id, label: `${t.activityWeeks} · ${stageLabel(week.id)}`, state: week.state,
          numerator: num(week.active), denominator: num(week.observable), rate_pct: week.rate ?? null, future: num(week.future),
          unknown_or_uncovered: num(week.uncovered), out_of_force: num(week.outOfForce), note: `${t.observable} / ${num(week.eligible)}` });
      }
    } else {
      add({ section: 'POPULATION', id: 'LICENSE_UNKNOWN', label: t.licenseUnknown, numerator: num(pop.licenseUnknown) });
      const ind = data.indicators || {};
      if (ind.traction15) {
        add({ section: 'INDICATOR', id: 'TRACTION_15', label: t.traction15, numerator: num(ind.traction15.count),
          denominator: num(ind.traction15.eligible), rate_pct: ind.traction15.rate ?? null });
      }
      if (ind.elitePlan) {
        add({ section: 'INDICATOR', id: 'ELITE_PLAN', label: t.elitePlan, numerator: num(ind.elitePlan.count),
          denominator: num(ind.elitePlan.eligible), rate_pct: ind.elitePlan.rate ?? null, note: 'CURRENT' });
      }
    }
  } else {
    const minSample = num(data.parameters?.minSample) || 5;
    for (const measure of Object.values(CA_MEASURES)) {
      for (const row of cohortRows(data, measure, minSample)) {
        for (const cell of row.cells) {
          add({ section: 'COHORT_CELL', id: `${row.month}:${cell.column}:${measure}`, label: t.measures[measure], cohort_month: row.month,
            column: cell.column, measure, state: cell.state, numerator: cell.numerator, denominator: cell.denominator, rate_pct: cell.rate,
            future: cell.future, unknown_or_uncovered: cell.gap, out_of_force: measure === 'ACTIVITY' ? cell.outOfForce : null,
            note: `${t.units}: ${row.units}` });
        }
      }
    }
    for (const [column, ind] of Object.entries(data.indicators || {})) {
      add({ section: 'COHORT_INDICATOR', id: column, label: t.measures.ACTIVITY, column, measure: 'ACTIVITY', numerator: num(ind.active),
        denominator: num(ind.observable), rate_pct: ind.rate ?? null, unknown_or_uncovered: num(ind.uncovered),
        out_of_force: num(ind.outOfForce), note: `${t.units}: ${num(ind.units)}` });
    }
    for (const [column, best] of Object.entries(data.best || {})) {
      add({ section: 'BEST_COHORT', id: column, label: t.best, cohort_month: best.month, column, measure: 'ACTIVITY',
        denominator: num(best.observable), rate_pct: best.rate ?? null });
    }
    if (data.truncated) add({ section: 'NOTE', id: 'TRUNCATED', label: t.truncated });
  }
  for (const source of coverageRows(data.coverage)) {
    add({ section: 'COVERAGE', id: source.id, label: t.sources[source.id], state: source.first ? 'FROM' : 'NONE', note: source.first ?? '' });
  }
  const lines = rows.map((row) => CSV_COLUMNS.map((column) => csvCell(row[column] ?? null)).join(','));
  return `${[CSV_COLUMNS.join(','), ...lines].join('\r\n')}\r\n`;
}

/** Nombre del archivo CSV (sin datos personales). F7.3: `example` lo marca como datos ficticios. */
export function csvFileName(data, { example = false } = {}) {
  const day = String(data?.cut || '').slice(0, 10) || 'sin-corte';
  return `genesis-${example ? 'ejemplo-datos-ficticios' : 'analitica'}-${String(data?.scope || 'coach').toLowerCase()}-${String(data?.view || 'funnel').toLowerCase()}-${String(data?.range || '').toLowerCase()}-${day}.csv`;
}

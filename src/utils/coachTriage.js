// F4 · Bandeja «Hoy» del coach y recordatorios del atleta: dominio puro (textos ES/EN, fechas, borradores de chat y
// validación del estado de navegación). Sin red ni Supabase: el servidor (public.genesis_coach_triage) calcula las tarjetas;
// aquí solo se describen. Reglas fijas de este módulo:
//   - Nunca se muestra un UUID como texto principal ni contenido de mensajes, diarios o Women's Performance.
//   - Ninguna tarjeta diagnostica, estima abandono ni prescribe: describe un hecho, su fecha y su evidencia.
//   - Los borradores de chat son editables, no llevan datos íntimos y NO se envían solos.
//   - F5 (tendencia a la baja, volumen sobre MRV, dolor informado): mismo vocabulario que Historial y Entreno; ninguna es un
//     diagnóstico y la salvaguarda energética nunca se presenta como un déficit demostrado.
import { e1rmIn, muscleGroupName, referenceScopeLabel } from './trainingInsights.js';
import { executionReasonLabel } from './trainingExecutionReasons.js';
import { DRAFT_SERVICES, describeDraftService, draftLink } from './programDrafts.js';

export const TRIAGE_QUEUES = Object.freeze(['CONTACT', 'REVIEWS', 'CONTINUITY', 'RECORDS']);
export const TRIAGE_STATES = Object.freeze(['OPEN', 'SNOOZED', 'INFO_REQUESTED', 'DISMISSED']);
export const SNOOZE_DAYS = Object.freeze([1, 3, 7]);
export const SEARCH_MAX = 60;
export const PREFILL_MAX = 2000;

// Acción de la tarjeta → qué se registra DESPUÉS de un envío confirmado en el chat (null: nada; la respuesta del coach ya
// resuelve la conversación pendiente por sí sola).
export const CHAT_INTENTS = Object.freeze({
  REPLY: Object.freeze({ mutation: null, reason: null }),
  REQUEST_INFO: Object.freeze({ mutation: 'REQUEST_INFO', reason: 'INFO_REQUESTED' }),
  COORDINATE_RENEWAL: Object.freeze({ mutation: 'REQUEST_INFO', reason: 'RENEWAL_COORDINATION' }),
  CONGRATULATE: Object.freeze({ mutation: 'DISMISS', reason: 'CONGRATULATED' }),
});
export const isChatAction = (action) => Object.hasOwn(CHAT_INTENTS, action);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^[a-z_]+(:[0-9A-Za-z._-]+){1,4}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const lang = (locale) => (locale === 'en' ? 'en' : 'es');
const TAG = { es: 'es-ES', en: 'en-US' };

const plural = (n, one, many) => (Number(n) === 1 ? one : many);
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';

export function isValidTimeZone(zone) {
  if (typeof zone !== 'string' || zone.length < 1 || zone.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Instante del servidor en la zona indicada (o la del navegador), con la zona explícita si se dio. */
export function formatInstant(value, locale = 'es', timeZone = null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const zone = isValidTimeZone(timeZone) ? timeZone : null;
  const text = new Intl.DateTimeFormat(TAG[lang(locale)], { dateStyle: 'medium', timeStyle: 'short', ...(zone ? { timeZone: zone } : {}) }).format(date);
  return zone ? `${text} (${zone})` : text;
}

/** Fecha local del servidor (YYYY-MM-DD) sin desplazarla por la zona del navegador. */
export function formatDay(value, locale = 'es') {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(TAG[lang(locale)], { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

const pct = (registered, planned) => (Number(planned) > 0 ? Math.round((Number(registered) / Number(planned)) * 100) : null);

const COPY = {
  es: {
    queues: { CONTACT: 'Contacto', REVIEWS: 'Revisiones', CONTINUITY: 'Continuidad', RECORDS: 'Registros' },
    states: { OPEN: 'Pendientes', SNOOZED: 'Aplazadas', INFO_REQUESTED: 'Información pedida', DISMISSED: 'Descartadas' },
    actions: {
      REVIEW: 'Revisar', REPLY: 'Responder', SNOOZE: 'Aplazar', DISMISS: 'Descartar', REQUEST_INFO: 'Pedir información',
      CONGRATULATE: 'Felicitar', COORDINATE_RENEWAL: 'Coordinar renovación', REOPEN: 'Reabrir',
    },
    reasons: {
      HANDLED: 'Ya gestionada', NOT_RELEVANT: 'No aplica', ACKNOWLEDGED: 'Vista, sin respuesta necesaria',
      CONGRATULATED: 'Felicitación enviada', INFO_REQUESTED: 'Información pedida por chat',
      RENEWAL_COORDINATION: 'Renovación en conversación',
    },
    notEvaluable: {
      NO_AUTHORIZED_CADENCE: 'plan sin cadencia de registro autorizada (seguimiento no evaluable)',
      NO_EXPECTED_ACTIVITY: 'sin nada previsto en los días sin registro',
      PAUSED: 'programa en pausa (sin alertas)',
    },
    focus: { TRAINING: 'entrenamiento', NUTRITION: 'nutrición', RECOVERY: 'recuperación' },
    anchor: { TRAINER_PRO_SESSION: 'sesión de Trainer Pro', F3_DECLARATION: 'declaración en Disciplina', PROGRAM_START: 'inicio del programa' },
    block: {
      NO_COACH: 'el atleta no tiene coach asignado', COACH_READ_ONLY: 'tu plan solo permite consultar la nutrición',
      ASSIGNMENT_MISMATCH: 'el programa y la asignación no coinciden', NO_NUTRITION_PROGRAM: 'el atleta no tiene un programa con nutrición',
      PROGRAM_NOT_WRITABLE: 'el programa no admite cambios ahora',
    },
    scope: { NUTRITION: 'nutrición', TRAINING: 'entrenamiento' },
  },
  en: {
    queues: { CONTACT: 'Contact', REVIEWS: 'Reviews', CONTINUITY: 'Continuity', RECORDS: 'Records' },
    states: { OPEN: 'Open', SNOOZED: 'Snoozed', INFO_REQUESTED: 'Info requested', DISMISSED: 'Dismissed' },
    actions: {
      REVIEW: 'Review', REPLY: 'Reply', SNOOZE: 'Snooze', DISMISS: 'Dismiss', REQUEST_INFO: 'Ask for information',
      CONGRATULATE: 'Congratulate', COORDINATE_RENEWAL: 'Coordinate renewal', REOPEN: 'Reopen',
    },
    reasons: {
      HANDLED: 'Already handled', NOT_RELEVANT: 'Not relevant', ACKNOWLEDGED: 'Seen, no reply needed',
      CONGRATULATED: 'Congratulations sent', INFO_REQUESTED: 'Information requested by chat',
      RENEWAL_COORDINATION: 'Renewal under discussion',
    },
    notEvaluable: {
      NO_AUTHORIZED_CADENCE: 'plan without an authorized record cadence (follow-up not evaluable)',
      NO_EXPECTED_ACTIVITY: 'nothing was planned on the days without records',
      PAUSED: 'program paused (no alerts)',
    },
    focus: { TRAINING: 'training', NUTRITION: 'nutrition', RECOVERY: 'recovery' },
    anchor: { TRAINER_PRO_SESSION: 'Trainer Pro session', F3_DECLARATION: 'Discipline declaration', PROGRAM_START: 'program start' },
    block: {
      NO_COACH: 'the athlete has no assigned coach', COACH_READ_ONLY: 'your plan only allows viewing nutrition',
      ASSIGNMENT_MISMATCH: 'the program and the assignment do not match', NO_NUTRITION_PROGRAM: 'the athlete has no program with nutrition',
      PROGRAM_NOT_WRITABLE: 'the program cannot be changed right now',
    },
    scope: { NUTRITION: 'nutrition', TRAINING: 'training' },
  },
};

export const triageLabels = (locale) => COPY[lang(locale)];

/**
 * Descripción de una tarjeta: título concreto, líneas de evidencia (fechas y denominadores) y desconocidos explícitos.
 * Nada de diagnóstico ni de recomendación clínica.
 */
export function describeTriageCard(card, locale = 'es') {
  const l = lang(locale);
  const c = COPY[l];
  const e = card?.evidence && typeof card.evidence === 'object' ? card.evidence : {};
  const zone = isValidTimeZone(e.zone) ? e.zone : null;
  const at = (value) => formatInstant(value, l, zone);
  const day = (value) => formatDay(value, l);
  const es = l === 'es';
  const lines = [];
  const unknowns = [];
  let title;

  switch (card?.category) {
    case 'CHAT': {
      const n = Number(e.messages) || 0;
      title = es ? 'Conversación directa sin responder' : 'Unanswered direct conversation';
      lines.push(es ? `${n} ${plural(n, 'mensaje', 'mensajes')} del atleta desde tu última respuesta` : `${n} ${plural(n, 'message', 'messages')} from the athlete since your last reply`);
      if (e.first_at) lines.push(`${es ? 'Primero' : 'First'}: ${at(e.first_at)}`);
      if (e.last_at && e.last_at !== e.first_at) lines.push(`${es ? 'Último' : 'Latest'}: ${at(e.last_at)}`);
      break;
    }
    case 'WOMENS':
      title = es ? 'Women’s Performance: contexto compartido contigo' : 'Women’s Performance: context shared with you';
      lines.push(`${es ? 'Foco' : 'Focus'}: ${c.focus[e.focus] || (es ? 'sin indicar' : 'not stated')} · ${es ? 'compartido' : 'shared'} ${at(e.shared_at) || ''}`.trim());
      unknowns.push(es ? 'Solo un resumen mínimo: el detalle se ve en la ficha mientras el consentimiento siga activo.' : 'Minimal summary only: the detail is in the athlete file while consent stays active.');
      break;
    case 'INACTIVITY': {
      const hours = Number(e.hours) || 0;
      title = card.kind === 'STARTUP'
        ? (es ? `Sin registros en el arranque (día ${e.program_day} del programa)` : `No records during startup (program day ${e.program_day})`)
        : (es ? `Sin registros desde hace ${hours} h` : `No records for ${hours} h`);
      lines.push(`${es ? 'Desde' : 'Since'}: ${at(e.anchor)} · ${c.anchor[e.anchor_kind] || ''}`.trim());
      if (card.kind === 'STARTUP') lines.push(es ? `${hours} h sin registro (umbral: 72 h)` : `${hours} h without a record (threshold: 72 h)`);
      const expected = [e.expected?.training_schedule ? (es ? 'entreno según tu calendario' : 'training per your schedule') : null,
        e.expected?.nutrition_plan ? (es ? 'plan nutricional en vigor' : 'nutrition plan in force') : null].filter(Boolean);
      if (expected.length) lines.push(`${es ? 'Había previsto' : 'Planned'}: ${expected.join(es ? ' y ' : ' and ')}`);
      unknowns.push(es ? 'Cuentan sesiones de Trainer Pro y declaraciones de Disciplina; no cuentan fotos solas, abrir la app ni wearables.' : 'Trainer Pro sessions and Discipline declarations count; photos alone, opening the app and wearables do not.');
      break;
    }
    case 'PROPOSAL': {
      const kinds = {
        DRAFT_READY: es ? 'Propuesta nutricional: borrador con menú para revisar' : 'Nutrition proposal: draft with a menu to review',
        DRAFT_WITHOUT_MENU: es ? 'Propuesta nutricional: borrador sin menú (aún no se puede aprobar)' : 'Nutrition proposal: draft without a menu (cannot be approved yet)',
        PENDING_CALCULATION: es ? 'Propuesta nutricional pendiente de cálculo' : 'Nutrition proposal pending calculation',
        NEEDS_INFO: es ? 'Propuesta nutricional: faltan datos (ficha sin cifras)' : 'Nutrition proposal: information missing (sheet without figures)',
        ELIGIBILITY_BLOCK: es ? 'Propuesta nutricional bloqueada por elegibilidad' : 'Nutrition proposal blocked by eligibility',
        IN_REVIEW: es ? 'Propuesta nutricional enviada a revisión' : 'Nutrition proposal submitted for review',
      };
      title = kinds[card.kind] || (es ? 'Propuesta nutricional' : 'Nutrition proposal');
      if (card.kind === 'ELIGIBILITY_BLOCK' && c.block[e.block_reason]) lines.push(`${es ? 'Motivo' : 'Reason'}: ${c.block[e.block_reason]}`);
      if (card.occurred_at) lines.push(`${es ? 'Actualizada' : 'Updated'}: ${at(card.occurred_at)}`);
      lines.push(es ? 'Resolver o descartar esta tarjeta no aprueba ni rechaza nada.' : 'Resolving or dismissing this card does not approve or reject anything.');
      break;
    }
    case 'PROGRAM_DRAFT': {
      // F7.6: una tarjeta por atleta con el estado de cada servicio del programa (sin duplicar la de la propuesta).
      const kinds = {
        READY: es ? 'Borrador del programa listo para revisar' : 'Program draft ready to review',
        REVIEW_REQUIRED: es ? 'Borrador del programa: requiere revisión' : 'Program draft: needs review',
        MISSING_DATA: es ? 'Borrador del programa: faltan datos' : 'Program draft: information missing',
        PREPARING: es ? 'Borrador del programa en preparación' : 'Program draft being prepared',
      };
      title = kinds[card.kind] || (es ? 'Borrador del programa' : 'Program draft');
      for (const entry of programDraftServices(card, l)) lines.push(entry.text);
      if (card.occurred_at) lines.push(`${es ? 'Actualizado' : 'Updated'}: ${at(card.occurred_at)}`);
      lines.push(es ? 'Revisar no aprueba nada: cada plan se aprueba por separado en la ficha.' : 'Reviewing does not approve anything: each plan is approved separately in the athlete file.');
      break;
    }
    case 'ROUTINE':
      title = es ? 'Rutina pendiente de auditoría' : 'Routine pending review';
      if (card.occurred_at) lines.push(`${es ? 'Aviso recibido' : 'Notice received'}: ${at(card.occurred_at)}`);
      else unknowns.push(es ? 'Sin fecha de solicitud registrada.' : 'No request date recorded.');
      break;
    case 'GOAL_CHANGE':
      title = es ? 'Cambio de objetivo pendiente de tu respuesta' : 'Goal change awaiting your answer';
      if (e.submitted_at) lines.push(`${es ? 'Enviado' : 'Submitted'}: ${at(e.submitted_at)}`);
      break;
    case 'REASSESSMENT':
      title = es ? 'Reevaluación del protocolo pendiente' : 'Protocol reassessment pending';
      if (e.submitted_at) lines.push(`${es ? 'Enviada' : 'Submitted'}: ${at(e.submitted_at)}`);
      break;
    case 'GOAL_AMBIGUOUS':
      title = es ? 'Objetivo heredado ambiguo' : 'Ambiguous inherited goal';
      lines.push(es ? 'El objetivo guardado no corresponde a ningún objetivo vigente del sistema.' : 'The stored goal does not match any current goal in the system.');
      unknowns.push(es ? 'No se deduce el objetivo: confírmalo con el atleta.' : 'The goal is not inferred: confirm it with the athlete.');
      break;
    case 'RENEWAL': {
      const n = Number(e.remaining_days);
      title = es ? `Renovación: el programa termina el ${day(e.ends_on)}` : `Renewal: the program ends on ${day(e.ends_on)}`;
      lines.push(es ? `Quedan ${n} ${plural(n, 'día', 'días')} · ventana abierta desde el ${day(e.window_from_on)}` : `${n} ${plural(n, 'day', 'days')} left · window open since ${day(e.window_from_on)}`);
      if (card.kind === 'WINDOW_PAUSED') lines.push(es ? 'El programa está en pausa.' : 'The program is paused.');
      lines.push(es ? 'Coordinar no cobra ni renueva nada.' : 'Coordinating does not charge or renew anything.');
      break;
    }
    case 'EXPIRED': {
      const n = Number(e.days_since);
      title = es ? `Programa vencido el ${day(e.ends_on)}` : `Program expired on ${day(e.ends_on)}`;
      lines.push(es ? `Hace ${n} ${plural(n, 'día', 'días')} (se muestra ${e.window_days} días)` : `${n} ${plural(n, 'day', 'days')} ago (shown for ${e.window_days} days)`);
      break;
    }
    case 'MILESTONE':
      title = es ? `Hito: ${e.milestone} días completos de programa` : `Milestone: ${e.milestone} full program days`;
      lines.push(es ? `${e.sessions_recorded ?? 0} sesiones registradas · ${e.days_with_records ?? 0} días con registro` : `${e.sessions_recorded ?? 0} sessions recorded · ${e.days_with_records ?? 0} days with records`);
      break;
    case 'NUTRITION_END': {
      const n = Number(e.remaining_days);
      title = es ? `La versión nutricional ${e.version_number} termina el ${day(e.ends_on)} sin sucesora programada` : `Nutrition version ${e.version_number} ends on ${day(e.ends_on)} with no scheduled successor`;
      lines.push(es ? `Quedan ${n} ${plural(n, 'día', 'días')}` : `${n} ${plural(n, 'day', 'days')} left`);
      break;
    }
    case 'COVERAGE': {
      const before = pct(e.prev_registered, e.prev_planned);
      const after = pct(e.last_registered, e.last_planned);
      const scope = c.scope[card.kind] || c.scope[e.scope] || '';
      title = es ? `Cobertura de ${scope}: bajó ${before - after} puntos` : `${scope[0]?.toUpperCase() || ''}${scope.slice(1)} coverage dropped ${before - after} points`;
      lines.push(`${es ? 'Semana del' : 'Week of'} ${day(e.prev_week)}: ${e.prev_registered}/${e.prev_planned} (${before} %)`);
      lines.push(`${es ? 'Semana del' : 'Week of'} ${day(e.last_week)}: ${e.last_registered}/${e.last_planned} (${after} %)`);
      if (Number(e.unknown_days) > 0) unknowns.push(es ? `${e.unknown_days} días sin planificación conocida quedan fuera del cálculo.` : `${e.unknown_days} days without known planning are excluded.`);
      unknowns.push(es ? 'Registro de cobertura, no medida de adherencia.' : 'Record coverage, not an adherence measure.');
      break;
    }
    case 'PERFORMANCE_TREND': {
      const name = (es ? e.name : e.name_en || e.name) || (es ? 'Ejercicio del catálogo' : 'Catalog exercise');
      const values = Array.isArray(e.values_kg) ? e.values_kg.map((value) => {
        const kg = e1rmIn(value, 'kg');
        return kg === null ? '—' : new Intl.NumberFormat(TAG[l], { maximumFractionDigits: 1 }).format(kg);
      }) : [];
      const dates = (Array.isArray(e.observations) ? e.observations : []).map((obs) => day(obs.local_date)).filter(Boolean);
      title = es ? `Tendencia de rendimiento a la baja: ${name}` : `Downward performance trend: ${name}`;
      if (values.length === 3) lines.push(`${es ? 'e1RM estimado' : 'Estimated e1RM'}: ${values.join(' → ')} kg${dates.length === 3 ? ` (${dates.join(' · ')})` : ''}`);
      lines.push(es ? 'Tres apariciones comparables seguidas con A > B > C.' : 'Three consecutive comparable occurrences with A > B > C.');
      energyLines(card.kind === 'DECLINING_ENERGY_SAFEGUARD', e.energy, es, lines);
      unknowns.push(es ? 'Describe registros, no es un diagnóstico: técnica, descanso y sueño no se verifican.' : 'It describes records, not a diagnosis: technique, rest and sleep are not verified.');
      break;
    }
    case 'VOLUME_REFERENCE': {
      const group = muscleGroupName(e.group, l);
      const scope = referenceScopeLabel(e.reference_scope, l);
      const when = e.is_current === false ? (es ? 'la semana pasada' : 'last week') : (es ? 'esta semana' : 'this week');
      title = es ? `${group}: por encima del MRV ${when}` : `${group}: above MRV ${when}`;
      lines.push(es ? `${e.rir_0_4} series RIR 0–4 frente a MRV ${e.mrv}${scope ? ` (${scope.toLowerCase()})` : ''}` : `${e.rir_0_4} RIR 0–4 sets against MRV ${e.mrv}${scope ? ` (${scope.toLowerCase()})` : ''}`);
      if (e.week_start) lines.push(`${es ? 'Semana del' : 'Week of'} ${day(e.week_start)}`);
      energyLines(card.kind === 'ABOVE_MRV_ENERGY_SAFEGUARD', e.energy, es, lines);
      if (Number(e.unrecorded) > 0) unknowns.push(es ? `${e.unrecorded} series sin RIR no cuentan: la comparación está incompleta.` : `${e.unrecorded} sets without RIR do not count: the comparison is incomplete.`);
      unknowns.push(es ? 'Referencia configurada por ti; no cambia la rutina automáticamente.' : 'A reference you configured; it does not change the routine automatically.');
      break;
    }
    case 'PAIN_SIGNAL': {
      const items = Array.isArray(e.items) ? e.items : [];
      title = es ? 'Dolor o molestia informados en una sesión' : 'Pain or discomfort reported in a session';
      if (e.local_date) lines.push(`${es ? 'Sesión del' : 'Session of'} ${day(e.local_date)}`);
      for (const item of items.slice(0, 3)) {
        const what = item.substitution
          ? (es ? `sustituido por ${item.substitution.executed_name || '—'}` : `substituted by ${item.substitution.executed_name || '—'}`)
          : (es ? `${item.omission?.skipped_sets ?? 0} series omitidas` : `${item.omission?.skipped_sets ?? 0} skipped sets`);
        lines.push(`${item.exercise || '—'}: ${executionReasonLabel('PAIN_OR_DISCOMFORT', l).toLowerCase()} · ${what}`);
      }
      if (items.length > 3) lines.push(es ? `y ${items.length - 3} ejercicios más` : `and ${items.length - 3} more exercises`);
      unknowns.push(es ? 'Revísalo con el atleta y adapta lo que haga falta. Genesis no diagnostica; la nota del atleta está en Historial.' : 'Review it with the athlete and adapt as needed. Genesis does not diagnose; the athlete’s note is in History.');
      break;
    }
    default:
      title = es ? 'Aviso de la bandeja' : 'Inbox notice';
  }
  return { title, lines: lines.filter(Boolean), unknowns };
}

/**
 * F7.6 · Servicios de una tarjeta PROGRAM_DRAFT (nutrición primero), cada uno con su texto y la ruta exacta de la ficha
 * (pestaña del servicio y borrador). Entradas desconocidas o mal formadas se ignoran; un enlace inválido queda en null.
 */
export function programDraftServices(card, locale = 'es') {
  if (card?.category !== 'PROGRAM_DRAFT') return [];
  const entries = Array.isArray(card.evidence?.services) ? card.evidence.services : [];
  const pathId = /^\/coach\/client\/([0-9a-f-]{36})$/i.exec(String(card.link?.path || ''))?.[1] || null;
  const athleteId = UUID_RE.test(String(card.athlete?.id || '')) ? card.athlete.id : pathId;
  return DRAFT_SERVICES.flatMap((service) => {
    const entry = entries.find((item) => item?.service === service);
    if (!entry) return [];
    const described = describeDraftService(entry, locale);
    if (!described.state) return [];
    return [{ ...described, link: draftLink(athleteId, service, described.ref) }];
  });
}

/** Contexto energético de una tarjeta F5: la salvaguarda informa, no demuestra un déficit real (el consumo es desconocido). */
function energyLines(safeguard, energy, es, lines) {
  if (!safeguard) return;
  const why = energy?.safeguard_reason === 'FAT_LOSS_GOAL'
    ? (es ? 'objetivo de pérdida de grasa' : 'fat-loss goal')
    : (es ? 'plan por debajo del mantenimiento estimado' : 'plan below estimated maintenance');
  lines.push(es ? `Salvaguarda conservadora: ${why}. No demuestra un déficit real; tú decides.` : `Conservative safeguard: ${why}. It does not prove an actual deficit; you decide.`);
}

/** Estado de una tarjeta no abierta (aplazada hasta…, descartada el…). */
export function describeTriageState(card, locale = 'es') {
  const l = lang(locale);
  const es = l === 'es';
  const c = COPY[l];
  if (!card || card.state === 'OPEN') return null;
  if (card.state === 'SNOOZED') return `${es ? 'Aplazada hasta' : 'Snoozed until'} ${formatInstant(card.snooze_until, l)}`;
  const reason = c.reasons[card.reason] ? ` · ${c.reasons[card.reason]}` : '';
  if (card.state === 'INFO_REQUESTED') return `${c.states.INFO_REQUESTED} ${formatInstant(card.decided_at, l) || ''}${reason}`.trim();
  return `${es ? 'Descartada' : 'Dismissed'} ${formatInstant(card.decided_at, l) || ''}${reason}`.trim();
}

/** Resumen de los atletas sin seguimiento evaluable (no son tarjetas). */
export function describeNotEvaluable(summary, locale = 'es') {
  const l = lang(locale);
  const total = Number(summary?.total) || 0;
  if (!total) return null;
  const parts = Object.entries(summary.reasons || {})
    .filter(([, n]) => Number(n) > 0)
    .map(([reason, n]) => `${n} · ${COPY[l].notEvaluable[reason] || reason}`);
  return { total, parts };
}

/** Borrador editable del chat. Sin datos íntimos (ni pesos, ni Women's, ni contenido del diario). */
export function buildTriagePrefill(action, card, locale = 'es') {
  const l = lang(locale);
  const es = l === 'es';
  const name = firstName(card?.athlete?.name);
  const hi = name ? (es ? `Hola, ${name}.` : `Hi ${name},`) : (es ? 'Hola.' : 'Hi,');
  const e = card?.evidence || {};
  if (action === 'REPLY') return '';
  if (action === 'CONGRATULATE') {
    return es ? `¡Enhorabuena${name ? `, ${name}` : ''}! Ya llevas ${e.milestone} días completos con tu programa. Buen trabajo: seguimos.`
      : `Congratulations${name ? `, ${name}` : ''}! You have completed ${e.milestone} full days of your program. Great work, let's keep going.`;
  }
  if (action === 'COORDINATE_RENEWAL') {
    const date = formatDay(e.ends_on, l);
    if (card?.category === 'EXPIRED') {
      return es ? `${hi} Tu programa terminó el ${date}. Si quieres continuar, hablemos de los próximos pasos.`
        : `${hi} your program ended on ${date}. If you would like to continue, let's talk about next steps.`;
    }
    return es ? `${hi} Tu programa termina el ${date}. ¿Te parece si hablamos de cómo seguir después?`
      : `${hi} your program ends on ${date}. Shall we talk about how to continue afterwards?`;
  }
  if (action === 'REQUEST_INFO') {
    if (card?.category === 'GOAL_AMBIGUOUS') {
      return es ? `${hi} Quiero confirmar tu objetivo actual para ajustar bien tu plan. ¿Cuál es tu prioridad ahora mismo?`
        : `${hi} I want to confirm your current goal so your plan fits it. What is your priority right now?`;
    }
    if (card?.category === 'COVERAGE') {
      return es ? `${hi} Esta semana veo menos registros que la anterior. ¿Hay algo del plan que te esté costando o que quieras ajustar?`
        : `${hi} this week I see fewer records than last week. Is anything in the plan getting in the way, or something you would like to adjust?`;
    }
    if (card?.category === 'RENEWAL' || card?.category === 'EXPIRED') return buildTriagePrefill('COORDINATE_RENEWAL', card, l);
    return es ? `${hi} ¿Cómo vas? No veo registros recientes en la app. Cuando puedas, cuéntame cómo te está yendo con el plan.`
      : `${hi} how are things going? I do not see recent records in the app. When you can, tell me how the plan is going for you.`;
  }
  return '';
}

/** Estado de navegación hacia el chat (solo lo necesario para preparar el borrador y revalidar la tarjeta). */
export function buildChatTriageState(action, card, locale = 'es') {
  if (!isChatAction(action) || !card) return null;
  return {
    triage: {
      v: 1,
      action,
      athleteId: card.athlete?.id,
      athleteUserId: card.link?.athlete_user_id,
      athleteName: card.athlete?.name || '',
      cardKey: card.key,
      stamp: card.stamp,
      revision: card.revision,
      state: card.state,
      category: card.category,
      prefill: buildTriagePrefill(action, card, locale).slice(0, PREFILL_MAX),
    },
  };
}

/**
 * Valida el estado recibido por el chat. Cualquier campo inesperado o mal formado lo invalida entero (no se rellena nada).
 * La intención (qué se marca tras enviar) se deriva de la acción: nunca se toma del estado recibido.
 */
export function parseChatTriageState(state) {
  const t = state?.triage;
  if (!t || typeof t !== 'object' || t.v !== 1 || !isChatAction(t.action)) return null;
  if (!UUID_RE.test(String(t.athleteId)) || !UUID_RE.test(String(t.athleteUserId))) return null;
  if (typeof t.cardKey !== 'string' || t.cardKey.length > 200 || !KEY_RE.test(t.cardKey)) return null;
  if (typeof t.stamp !== 'string' || !t.stamp || t.stamp.length > 200) return null;
  if (!Number.isInteger(t.revision) || t.revision < 0) return null;
  if (!TRIAGE_STATES.includes(t.state)) return null;
  if (typeof t.prefill !== 'string' || t.prefill.length > PREFILL_MAX) return null;
  return {
    action: t.action,
    athleteId: t.athleteId,
    athleteUserId: t.athleteUserId,
    athleteName: typeof t.athleteName === 'string' ? t.athleteName.slice(0, 120) : '',
    cardKey: t.cardKey,
    stamp: t.stamp,
    revision: t.revision,
    state: t.state,
    category: typeof t.category === 'string' ? t.category : '',
    prefill: t.prefill,
    ...CHAT_INTENTS[t.action],
  };
}

/** Texto para el resultado de una decisión (aplicada o rechazada por el servidor como dato). */
export function describeMutationResult(result, locale = 'es', { action = null, days = null } = {}) {
  const l = lang(locale);
  const es = l === 'es';
  switch (result?.status) {
    case 'APPLIED':
      if (action === 'SNOOZE') return es ? `Aplazada ${days} ${plural(days, 'día', 'días')}: vuelve el ${formatInstant(result.snooze_until, l)}.` : `Snoozed for ${days} ${plural(days, 'day', 'days')}: it returns on ${formatInstant(result.snooze_until, l)}.`;
      if (action === 'DISMISS' && result.reason === 'CONGRATULATED') return es ? 'Felicitación registrada: la tarjeta se cerró.' : 'Congratulations recorded: the card was closed.';
      if (action === 'DISMISS') return es ? 'Descartada. Puedes reabrirla desde «Descartadas».' : 'Dismissed. You can reopen it from “Dismissed”.';
      if (action === 'REQUEST_INFO' && result.reason === 'RENEWAL_COORDINATION') return es ? 'Marcada como «renovación en conversación».' : 'Marked as “renewal under discussion”.';
      if (action === 'REQUEST_INFO') return es ? 'Marcada como «información pedida».' : 'Marked as “information requested”.';
      if (action === 'REOPEN') return es ? 'Reabierta.' : 'Reopened.';
      return es ? 'Hecho.' : 'Done.';
    case 'CONFLICT':
      return es ? 'Otra sesión cambió esta tarjeta. Se cargó su estado actual: revísala antes de decidir.' : 'Another session changed this card. Its current state was loaded: review it before deciding.';
    case 'STALE':
      return es ? 'Hay datos nuevos en esta tarjeta. Se cargó la versión actual: revísala antes de decidir.' : 'This card has new data. The current version was loaded: review it before deciding.';
    case 'SOURCE_RESOLVED':
      return es ? 'Esta tarjeta ya no aplica: su origen cambió o ya se resolvió.' : 'This card no longer applies: its source changed or was already resolved.';
    case 'NOT_ALLOWED':
      return es ? 'Esta acción no está disponible para esta tarjeta.' : 'This action is not available for this card.';
    default:
      return es ? 'No se pudo confirmar el resultado.' : 'The result could not be confirmed.';
  }
}

/** Recordatorio del atleta: texto amable, sin puntuaciones, sin promesas y sin cobros. */
export function describeReminder(reminder, locale = 'es') {
  const l = lang(locale);
  const es = l === 'es';
  const e = reminder?.evidence || {};
  switch (reminder?.category) {
    case 'RENEWAL': {
      const n = Number(e.remaining_days);
      return {
        title: es ? `Tu programa termina el ${formatDay(e.ends_on, l)}` : `Your program ends on ${formatDay(e.ends_on, l)}`,
        text: es ? `Quedan ${n} ${plural(n, 'día', 'días')}. Si quieres continuar, coméntalo con tu coach.` : `${n} ${plural(n, 'day', 'days')} left. If you would like to continue, talk to your coach.`,
        cta: 'CHAT',
      };
    }
    case 'MILESTONE':
      return {
        title: es ? `¡${e.milestone} días completos con tu programa!` : `${e.milestone} full days into your program!`,
        text: es ? `Llevas ${e.days_with_records ?? 0} días con registro. Buen trabajo.` : `You have ${e.days_with_records ?? 0} days with records. Great work.`,
        cta: null,
      };
    case 'RETURN':
      return {
        title: es ? 'Cuando puedas, retoma tu registro' : 'Pick up your log when you can',
        text: es ? 'Hace unos días que no vemos registros. Un entreno o una comida registrada ya cuentan.' : 'We have not seen records for a few days. One workout or one logged meal already counts.',
        cta: 'DISCIPLINE',
      };
    default:
      return null;
  }
}

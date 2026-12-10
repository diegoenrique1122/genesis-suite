// F7.1 · «Tablero de flujo»: vista alternativa de «Hoy» que reparte a los atletas en cuatro columnas a partir del roster ya
// cargado y de las tarjetas ABIERTAS que devolvió genesis_coach_triage (sin lecturas nuevas ni cola paralela).
//
// Columnas (orden de presentación): Encuesta / Borrador · Pendiente de revisión / Atención · Activo en seguimiento ·
// Hito / Renovación.
// Prioridad cuando un atleta tiene señales de varias columnas (se coloca UNA vez, en la de mayor prioridad, y conserva todas
// sus tarjetas): Atención > Encuesta / Borrador > Hito / Renovación > Activo en seguimiento.
//   - Atención gana porque agrupa lo que espera una respuesta o revisión del coach (chat, rutina, cambio de objetivo,
//     reevaluación, Women's, dolor, inactividad, cobertura, rendimiento, volumen, propuesta enviada a revisión).
//   - Encuesta / Borrador va después: es trabajo de preparación (borradores, cálculo pendiente, datos que faltan, objetivo
//     ambiguo, atleta sin programa activado).
//   - Hito / Renovación es informativo o de calendario (hito, renovación, vencido, fin de la versión nutricional).
//   - Activo en seguimiento es el resto con programa activado. NO significa «al día»: solo que no hay tarjeta abierta entre las
//     cargadas. Una página incompleta o un dato ausente nunca se interpretan como «al día».
// Una categoría desconocida va a Atención (conservador).

export const FLOW_COLUMNS = Object.freeze(['SURVEY_DRAFT', 'ATTENTION', 'ACTIVE', 'MILESTONE_RENEWAL']);
export const FLOW_PRIORITY = Object.freeze(['ATTENTION', 'SURVEY_DRAFT', 'MILESTONE_RENEWAL', 'ACTIVE']);

const ATTENTION = new Set(['CHAT', 'WOMENS', 'INACTIVITY', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'COVERAGE', 'PERFORMANCE_TREND',
  'VOLUME_REFERENCE', 'PAIN_SIGNAL']);
const MILESTONE_RENEWAL = new Set(['MILESTONE', 'RENEWAL', 'EXPIRED', 'NUTRITION_END']);
const ACTIVATED = new Set(['SCHEDULED', 'ACTIVE', 'PAUSED']);

/** Columna de una tarjeta del contrato vigente de «Hoy». */
export function flowColumnForCard(card) {
  const category = card?.category;
  if (category === 'PROPOSAL') return card?.kind === 'IN_REVIEW' ? 'ATTENTION' : 'SURVEY_DRAFT';
  // F7.6: borradores automáticos del programa (preparación, datos que faltan o listos para revisar).
  if (category === 'PROGRAM_DRAFT') return 'SURVEY_DRAFT';
  if (category === 'GOAL_AMBIGUOUS') return 'SURVEY_DRAFT';
  if (MILESTONE_RENEWAL.has(category)) return 'MILESTONE_RENEWAL';
  if (ATTENTION.has(category)) return 'ATTENTION';
  return 'ATTENTION';
}

/** Columna ganadora entre varias (prioridad fija). */
export function strongestColumn(columns) {
  for (const column of FLOW_PRIORITY) if (columns.includes(column)) return column;
  return null;
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/**
 * Tablero a partir del roster y de las tarjetas cargadas.
 * - `roster`: [{ id, user_id, full_name, b2c_plan, routine_status, program: { status } | null }] (lo ya cargado en /coach).
 * - `cards`: tarjetas de genesis_coach_triage (solo cuentan las de estado OPEN).
 * - `complete`: true si no queda página siguiente (`next_cursor` nulo). `openTotal`: total de abiertas que informa el servidor.
 * Devuelve las columnas con un elemento por atleta y la cobertura real del tablero.
 */
export function buildFlowBoard({ roster = [], cards = [], complete = false, openTotal = null } = {}) {
  const athletes = new Map();
  const entry = (id, base) => {
    if (!athletes.has(id)) athletes.set(id, { athleteId: id, name: '', plan: null, programStatus: null, signals: [], cards: [], inRoster: false, ...base });
    return athletes.get(id);
  };
  for (const athlete of roster) {
    if (!athlete?.id) continue;
    const item = entry(athlete.id, {});
    item.inRoster = true;
    item.name = athlete.full_name || '';
    item.plan = athlete.b2c_plan || null;
    item.programStatus = athlete.program?.status || null;
    if (!ACTIVATED.has(item.programStatus)) item.signals.push({ source: 'ROSTER', code: 'WAITING_ROOM', column: 'SURVEY_DRAFT' });
    else if (athlete.routine_status === 'PENDING_AUDIT') item.signals.push({ source: 'ROSTER', code: 'PENDING_AUDIT', column: 'ATTENTION' });
  }
  const open = cards.filter((card) => card && card.state === 'OPEN' && card.athlete?.id);
  for (const card of open) {
    const item = entry(card.athlete.id, {});
    if (!item.name) item.name = card.athlete.name || '';
    if (!item.plan) item.plan = card.athlete.plan || null;
    const column = flowColumnForCard(card);
    item.cards.push(card);
    item.signals.push({ source: 'CARD', code: card.category, kind: card.kind || null, column });
  }
  const columns = Object.fromEntries(FLOW_COLUMNS.map((column) => [column, []]));
  for (const item of athletes.values()) {
    const fromSignals = strongestColumn(item.signals.map((signal) => signal.column));
    // Sin señales y con programa activado: «Activo en seguimiento» (sin tarjeta abierta entre las cargadas).
    const column = fromSignals || 'ACTIVE';
    item.column = column;
    item.withoutLoadedCard = item.cards.length === 0;
    columns[column].push(item);
  }
  for (const column of FLOW_COLUMNS) {
    columns[column].sort((a, b) => b.cards.length - a.cards.length || collator.compare(a.name, b.name) || String(a.athleteId).localeCompare(String(b.athleteId)));
  }
  const total = Number.isInteger(openTotal) ? openTotal : null;
  return {
    columns,
    coverage: {
      rosterTotal: roster.filter((athlete) => athlete?.id).length,
      cardsLoaded: open.length,
      openTotal: total,
      complete: Boolean(complete) && (total === null || open.length >= total),
      outsideRoster: [...athletes.values()].filter((item) => !item.inRoster).length,
    },
  };
}

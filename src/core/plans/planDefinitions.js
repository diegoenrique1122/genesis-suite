/**
 * GENESIS OS
 * PLAN DEFINITIONS
 *
 * Fuente central de capacidades comerciales.
 *
 * Regla B2B confirmada (F0, 30 nov 2026), reflejada también en el servidor
 * (private.genesis_coach_plan_athlete_cap / private.genesis_coach_plan_can_sell):
 *   Ignición  -> 5 atletas activos;   vende Ignición.
 *   Evolución -> 15 atletas activos;  vende Ignición y Evolución; edita/aprueba TrainerPro y El Arquitecto.
 *   Élite     -> 149 atletas activos; vende todo; el n.º 150 requiere estudio de plan a medida («Estudio»).
 * Disciplina, Women's Performance y marca blanca son exclusivos del coach Élite.
 */


export const COACH_PLAN_IDS = ['IGNICION', 'EVOLUCION', 'ELITE'];


export const COACH_PLANS = {

  IGNICION: {

    id: 'IGNICION',

    name: 'Coach Ignición',

    athleteLimit: 5,

    sellableAthletePlans: ['IGNICION'],

    customPlanStudyAfterLimit: false,

    apps: {
      trainerPro: true,
      architect: true,
      discipline: false,
      hormonal: false,
    },

    features: {
      chatPrivate: true,
      community: false,

      trainingOverride: false,
      nutritionOverride: false,

      clinicalAI: false,

      whiteLabel: false,

      wearables: false,

      immersiveAthleteMode: false,

      customInviteCodes: false,
    },
  },


  EVOLUCION: {

    id: 'EVOLUCION',

    name: 'Coach Evolución',

    athleteLimit: 15,

    sellableAthletePlans: ['IGNICION', 'EVOLUCION'],

    customPlanStudyAfterLimit: false,

    apps: {
      trainerPro: true,
      architect: true,
      discipline: false,
      hormonal: false,
    },

    features: {
      chatPrivate: true,
      community: false,

      trainingOverride: true,
      nutritionOverride: true,

      clinicalAI: false,

      whiteLabel: false,

      wearables: false,

      immersiveAthleteMode: false,

      customInviteCodes: false,
    },
  },


  ELITE: {

    id: 'ELITE',

    name: 'Coach Élite',

    athleteLimit: 149,

    sellableAthletePlans: ['IGNICION', 'EVOLUCION', 'ELITE'],

    customPlanStudyAfterLimit: true,

    apps: {
      trainerPro: true,
      architect: true,
      discipline: true,
      hormonal: true,
    },

    features: {
      chatPrivate: true,
      community: true,

      trainingOverride: true,
      nutritionOverride: true,

      clinicalAI: true,

      whiteLabel: true,

      wearables: true,

      immersiveAthleteMode: true,

      customInviteCodes: true,
    },
  },
};


export const ATHLETE_PLANS = {

  /**
   * IGNITION
   *
   * Las dos aplicaciones están inicialmente
   * en false porque selected_app_single
   * decidirá cuál de las dos se habilita.
   */

  IGNICION: {

    id: 'IGNICION',

    name: 'Atleta Ignición',

    apps: {
      trainerPro: false,
      architect: false,
      discipline: false,
      hormonal: false,
    },

    features: {
      community: false,
      wearables: false,
      // F7.4 de diciembre (política B, decidida por Diego): todo atleta activo y asignado puede recibir insignias de su
      // Coach Élite y ver «Mis insignias», sea cual sea su plan. El servidor decide la elegibilidad.
      badges: true,
    },
  },


  EVOLUCION: {

    id: 'EVOLUCION',

    name: 'Atleta Evolución',

    apps: {
      trainerPro: true,
      architect: true,
      discipline: false,
      hormonal: false,
    },

    features: {
      community: false,
      wearables: false,
      badges: true, // F7.4 · política B
    },
  },


  ELITE: {

    id: 'ELITE',

    name: 'Atleta Élite',

    apps: {
      trainerPro: true,
      architect: true,
      discipline: true,
      hormonal: true,
    },

    features: {
      community: true,
      wearables: true,
      badges: true,
    },
  },
};


/**
 * =====================================================
 * REGLAS DERIVADAS (puras, sin red)
 * =====================================================
 */

export function getCoachPlanDefinition(plan) {
  return COACH_PLANS[plan] || null;
}


/** Tope de atletas activos del plan; 0 si el plan no es válido (falla cerrado). */
export function getCoachAthleteLimit(plan) {
  return getCoachPlanDefinition(plan)?.athleteLimit ?? 0;
}


/** Planes de atleta que el coach puede vender, generar en códigos o activar. */
export function getSellableAthletePlans(coachPlan) {
  return [...(getCoachPlanDefinition(coachPlan)?.sellableAthletePlans ?? [])];
}


export function canCoachSellAthletePlan(coachPlan, athletePlan) {
  return getSellableAthletePlans(coachPlan).includes(athletePlan);
}


/**
 * Estado de plazas del coach para la interfaz.
 * holdsSeat: el atleta que se va a activar ya ocupa plaza (no cuenta dos veces).
 * El servidor sigue siendo la autoridad: esta función solo anticipa el bloqueo.
 */
export function getCoachCapacityState({ plan, activeCount, holdsSeat = false }) {
  const definition = getCoachPlanDefinition(plan);
  const limit = definition?.athleteLimit ?? 0;
  const active = Math.max(0, Number.parseInt(activeCount, 10) || 0);
  const occupiedByOthers = holdsSeat ? Math.max(0, active - 1) : active;
  const atLimit = occupiedByOthers >= limit;

  return {
    plan: definition?.id ?? null,
    limit,
    active,
    available: Math.max(0, limit - active),
    atLimit,
    canActivate: Boolean(definition) && !atLimit,
    requiresCustomPlanStudy: Boolean(definition?.customPlanStudyAfterLimit) && atLimit,
  };
}
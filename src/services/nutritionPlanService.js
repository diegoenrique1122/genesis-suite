// F5.3 - Ciclo de vida del plan nutricional visto por el coach: carga, envío a revisión,
// revisión y selección, siempre a través de las RPC existentes (A2.2 y A2.3).
// Sin importar el cliente de Supabase: se inyecta, para poder probar con sesiones reales en el
// laboratorio y con un cliente simulado en las pruebas unitarias. La autoridad es del servidor;
// lo que se calcula aquí solo decide qué botones mostrar.

export const NUTRITION_ERROR_MESSAGES = {
  GENESIS_NUTRITION_AUTH_REQUIRED: 'Tu sesión no pudo ser validada. Inicia sesión nuevamente.',
  GENESIS_NUTRITION_ACTOR_FORBIDDEN: 'Tu cuenta no puede gestionar planes nutricionales.',
  GENESIS_NUTRITION_COACH_FORBIDDEN: 'Tu plan de coach o la asignación de este atleta no permite gestionar su nutrición.',
  GENESIS_NUTRITION_PROGRAM_FORBIDDEN: 'No tienes acceso al programa nutricional de este atleta.',
  GENESIS_NUTRITION_ATHLETE_INACTIVE: 'La cuenta del atleta no está activa.',
  GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE: 'El programa no admite cambios: debe estar programado o activo y dentro de su vigencia.',
  GENESIS_NUTRITION_VERSION_FORBIDDEN: 'Esa versión no pertenece al plan de este atleta.',
  GENESIS_NUTRITION_STALE_REVISION: 'Otra sesión modificó esta versión. Recargamos el estado; revísalo y vuelve a intentar.',
  GENESIS_NUTRITION_STALE_SELECTION: 'Otra sesión cambió la versión vigente. Recargamos el estado; revísalo y vuelve a intentar.',
  GENESIS_NUTRITION_DRAFT_REQUIRED: 'La versión ya no es un borrador (otra sesión la envió). Recargamos el estado.',
  GENESIS_NUTRITION_PENDING_REQUIRED: 'La versión ya no está pendiente de revisión (otra sesión la revisó). Recargamos el estado.',
  GENESIS_NUTRITION_REVIEW_INVALID: 'La revisión requiere una decisión y una nota de 1 a 4000 caracteres.',
  GENESIS_NUTRITION_MEAL_CONTENT_REQUIRED: 'No se puede enviar: cada comida debe tener al menos un alimento y la versión al menos una comida.',
  GENESIS_NUTRITION_APPROVED_REQUIRED: 'Solo se puede seleccionar una versión aprobada.',
  GENESIS_NUTRITION_PLAN_REQUIRED: 'Este programa todavía no tiene un plan.',
  GENESIS_NUTRITION_VERSION_EXPIRED: 'La vigencia de esa versión ya terminó; no se puede seleccionar.',
  GENESIS_NUTRITION_VERSION_OUTSIDE_PROGRAM: 'La vigencia de esa versión queda fuera del periodo del programa.',
};
const GENERIC_ERROR = 'No pudimos completar la acción. Intenta nuevamente.';

// Códigos que indican que el estado cambió en otra sesión: conviene recargar antes de reintentar.
const REFRESH_CODES = new Set([
  'GENESIS_NUTRITION_STALE_REVISION', 'GENESIS_NUTRITION_STALE_SELECTION',
  'GENESIS_NUTRITION_DRAFT_REQUIRED', 'GENESIS_NUTRITION_PENDING_REQUIRED',
]);

export function nutritionErrorCode(error) {
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  return text.match(/GENESIS_NUTRITION_[A-Z_]+/)?.[0] ?? null;
}

// Nunca devuelve texto crudo del servidor: solo un mensaje conocido o el genérico.
export function describeNutritionError(error) {
  const code = nutritionErrorCode(error);
  return {
    code,
    message: (code && NUTRITION_ERROR_MESSAGES[code]) || GENERIC_ERROR,
    refresh: code ? REFRESH_CODES.has(code) : false,
  };
}

const MANAGER_PLANS = new Set(['EVOLUCION', 'ELITE']);
const WRITABLE_STATUS = new Set(['SCHEDULED', 'ACTIVE']);

// Edición permitida por contrato: super admin, o coach con plan EVOLUCION/ELITE. El coach IGNICION
// solo lee. La asignación del atleta la valida el servidor y la RLS.
export const canManageNutrition = ({ role, coachPlan }) => role === 'SUPER_ADMIN' || (role === 'COACH' && MANAGER_PLANS.has(coachPlan));

export function programWritable(program, now = new Date()) {
  return !!program && WRITABLE_STATUS.has(program.status) && !!program.ends_at && new Date(program.ends_at) > now;
}

// Acciones que se ofrecen para una versión. No impone que autor y revisor sean personas distintas:
// el contrato actual lo permite y la decisión de producto está pendiente.
export function versionActions({ version, plan, program, canManage, now = new Date() }) {
  if (!canManage || !programWritable(program, now)) return [];
  if (version.status === 'DRAFT') return ['SUBMIT'];
  if (version.status === 'PENDING_REVIEW') return ['APPROVE', 'REJECT'];
  if (version.status === 'APPROVED' && plan?.active_version_id !== version.id) return ['SELECT'];
  return [];
}

const VERSION_COLUMNS = 'id, version_number, title, status, draft_revision, starts_on, ends_on, time_zone, submitted_at, reviewed_at, review_note, created_at';

export function createNutritionPlanService(client) {
  const fail = (error) => ({ ok: false, ...describeNutritionError(error) });
  const rpc = async (name, params) => {
    const { data, error } = await client.rpc(name, params);
    return error ? fail(error) : { ok: true, data };
  };

  // Estado completo para el panel del coach. Lanza si alguna consulta falla (el panel muestra reintento).
  async function loadCoachState(athleteProfileId) {
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData?.user) throw userError || new Error('Sin sesión');
    const uid = userData.user.id;

    const { data: master, error: masterError } = await client.from('users_master').select('role, account_status').eq('id', uid).maybeSingle();
    if (masterError) throw masterError;
    let coachPlan = null;
    if (master?.role === 'COACH') {
      const { data: coach, error: coachError } = await client.from('coaches_profile').select('b2b_plan').eq('user_id', uid).maybeSingle();
      if (coachError) throw coachError;
      coachPlan = coach?.b2b_plan ?? null;
    }
    const actor = { role: master?.role ?? null, coachPlan, active: master?.account_status === 'ACTIVE' };
    const canManage = actor.active && canManageNutrition(actor);

    const { data: program, error: programError } = await client
      .from('athlete_programs')
      .select('id, status, service_focus, starts_at, ends_at')
      .eq('athlete_id', athleteProfileId)
      .in('service_focus', ['NUTRITION', 'BOTH'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (programError) throw programError;
    if (!program) return { actor, canManage, program: null, plan: null, versions: [] };

    const { data: plan, error: planError } = await client
      .from('athlete_nutrition_plans').select('id, active_version_id, selection_revision, selected_at').eq('program_id', program.id).maybeSingle();
    if (planError) throw planError;
    if (!plan) return { actor, canManage, program, plan: null, versions: [] };

    const { data: versions, error: versionsError } = await client
      .from('athlete_nutrition_plan_versions').select(VERSION_COLUMNS).eq('plan_id', plan.id).order('version_number', { ascending: false });
    if (versionsError) throw versionsError;
    return { actor, canManage, program, plan, versions: versions ?? [] };
  }

  const submitDraft = ({ programId, version }) => rpc('genesis_submit_nutrition_draft', {
    p_program_id: programId, p_version_id: version.id, p_expected_revision: version.draft_revision,
  });

  const reviewVersion = ({ programId, version, decision, note }) => {
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!['APPROVED', 'REJECTED'].includes(decision) || trimmed.length < 1 || trimmed.length > 4000) {
      return Promise.resolve(fail({ message: 'GENESIS_NUTRITION_REVIEW_INVALID' }));
    }
    return rpc('genesis_review_nutrition_version', {
      p_program_id: programId, p_version_id: version.id, p_expected_revision: version.draft_revision, p_decision: decision, p_note: trimmed,
    });
  };

  const selectVersion = ({ programId, plan, version }) => rpc('genesis_select_nutrition_version', {
    p_program_id: programId, p_version_id: version.id, p_expected_selection_revision: plan.selection_revision,
  });

  return { loadCoachState, submitDraft, reviewVersion, selectVersion };
}

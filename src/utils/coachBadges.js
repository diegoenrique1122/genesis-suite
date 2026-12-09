// F7.4 de diciembre · Insignias personalizadas del Coach Élite y vitrina del atleta: catálogos cerrados, validación (espejo
// de la RPC genesis_coach_badges), textos ES/EN, ejemplos editables, errores, resultados de entrega y colores con contraste.
// Sin React ni red: se prueba en Node. El servidor sigue decidiendo (plan, asignación, topes y repeticiones).
import { contrastRatio, legibleOn, mixHex, parseHex } from './themeTokens.js';

export const BADGE_RPC = 'genesis_coach_badges';
export const BADGE_ICONS = Object.freeze(['MEDAL', 'TROPHY', 'STAR', 'FLAME', 'CALENDAR_CHECK', 'TARGET', 'DUMBBELL', 'SHIELD',
  'HEART_HANDSHAKE', 'MOUNTAIN', 'SUNRISE', 'SPROUT']);
export const BADGE_ACCENTS = Object.freeze(['BRAND', 'GOLD', 'EMERALD', 'SKY', 'VIOLET', 'ROSE']);
// Tonos base de los acentos fijos (BRAND = color de la marca vigente). Se ajustan al fondo con legibleOn (badgeColors).
export const ACCENT_BASE = Object.freeze({ GOLD: '#eab308', EMERALD: '#10b981', SKY: '#0ea5e9', VIOLET: '#8b5cf6', ROSE: '#f43f5e' });
export const BADGE_LIMITS = Object.freeze({ titleMin: 3, titleMax: 48, descriptionMax: 140, noteMax: 180, maxActive: 24, pageSize: 25 });
export const RECIPIENT_POLICY = 'ASSIGNED_ACTIVE_ANY_PLAN';

const lang = (locale) => (locale === 'en' ? 'en' : 'es');
const dateLocale = (locale) => (locale === 'en' ? 'en-US' : 'es-US');

// ------------------------------------------------------------------------------------------------ textos
const TEXT = {
  es: {
    view: 'Insignias',
    viewTerms: 'insignias medallas logros reconocimientos otorgar premiar',
    managerTitle: 'Insignias personalizadas',
    managerIntro: 'Reconoce la constancia, la técnica y el compromiso de tus atletas. Cada entrega queda en su vitrina con la fecha y tu nota.',
    activeCount: (n, max) => `${n} de ${max} activas`,
    limitReached: 'Tope alcanzado: archiva una insignia para crear o restaurar otra.',
    create: 'Nueva insignia',
    award: 'Otorgar insignia',
    awardThis: 'Otorgar',
    edit: 'Editar',
    archive: 'Archivar',
    restore: 'Restaurar',
    retry: 'Reintentar',
    reload: 'Recargar',
    close: 'Cerrar',
    cancel: 'Cancelar',
    back: 'Volver',
    save: 'Guardar',
    saving: 'Guardando…',
    loading: 'Cargando insignias…',
    templates: 'Activas',
    archived: 'Archivadas',
    archivedHint: 'Las entregas ya hechas se conservan aunque la insignia esté archivada.',
    noTemplates: 'Aún no tienes insignias. Crea la primera o parte de un ejemplo.',
    noArchived: 'No hay insignias archivadas.',
    recent: 'Entregas recientes',
    noRecent: 'Todavía no has otorgado insignias a tus atletas actuales.',
    awardsCount: (n) => (n === 1 ? '1 entrega' : `${n} entregas`),
    editorCreate: 'Nueva insignia',
    editorEdit: 'Editar insignia',
    examples: 'Partir de un ejemplo (editable)',
    title: 'Título',
    description: 'Descripción (opcional)',
    icon: 'Icono',
    accent: 'Color',
    preview: 'Vista previa',
    previewNote: 'Así la verá el atleta en «Mis insignias».',
    counter: (n, max) => `${n}/${max}`,
    contentHint: 'Sugerencia: reconoce constancia, técnica y compromiso. Evita premiar comer menos, entrenar con dolor o datos íntimos (peso, medidas o ciclo).',
    editNote: 'Editar no cambia las insignias ya entregadas: cada atleta conserva lo que recibió.',
    created: (title) => `Insignia «${title}» creada.`,
    updated: (title) => `Insignia «${title}» guardada.`,
    unchanged: 'No había cambios que guardar.',
    archivedDone: (title) => `«${title}» archivada. Sus entregas se conservan.`,
    alreadyArchived: (title) => `«${title}» ya estaba archivada.`,
    restoredDone: (title) => `«${title}» vuelve a estar activa.`,
    alreadyActive: (title) => `«${title}» ya estaba activa.`,
    archiveConfirm: (title) => `¿Archivar «${title}»? Dejará de poder otorgarse; las entregas ya hechas se conservan.`,
    awardTitle: 'Otorgar insignia',
    recipient: 'Atleta',
    chooseRecipient: 'Elige un atleta',
    template: 'Insignia',
    chooseTemplate: 'Elige una insignia',
    note: 'Nota para el atleta (opcional)',
    notePlaceholder: 'Por ejemplo: «Cuatro semanas seguidas sin saltarte una sesión».',
    review: 'Revisar',
    confirmTitle: 'Confirma la entrega',
    confirmText: 'Se registrará en la vitrina del atleta con la fecha del servidor.',
    confirm: 'Confirmar entrega',
    awarding: 'Entregando…',
    noNote: 'Sin nota',
    ineligible: 'No disponible',
    recipientsPolicy: 'Puedes otorgar insignias a tus atletas activos y asignados de cualquier plan.',
    noRecipients: 'No tienes atletas activos y asignados a quienes otorgar insignias.',
    noActiveTemplates: 'No tienes insignias activas. Crea o restaura una para otorgarla.',
    dailyRule: 'Una misma insignia se entrega como mucho una vez al día por atleta (día del atleta).',
    awardedDone: (title, name) => `Entregaste «${title}» a ${name}.`,
    alreadySame: (title, name) => `«${title}» ya estaba entregada a ${name} con esta misma solicitud: no se duplicó.`,
    alreadyToday: (title, name) => `${name} ya recibió «${title}» hoy (según su día). Se conserva esa entrega; podrás volver a otorgarla otro día.`,
    awardAnother: 'Otorgar otra',
    athleteFallback: 'el atleta',
    // Vitrina del atleta
    mine: 'Mis insignias',
    mineIntro: 'Los reconocimientos de tu coach y tus logros en Génesis.',
    portalCard: 'Reconocimientos de tu coach y logros de Génesis',
    fromCoach: 'De tu coach',
    fromGenesis: 'Logros de Génesis',
    genesisSource: 'Logro de Génesis',
    legacySource: 'Insignia de tu coach',
    newBadge: 'Nueva',
    unseenCount: (n) => (n === 1 ? '1 nueva' : `${n} nuevas`),
    emptyTitle: 'Tu vitrina está lista',
    emptyText: 'Aquí aparecerán los reconocimientos de tu coach a tu constancia, tu técnica y tu compromiso. Sigue a tu ritmo.',
    noGenesis: 'Los logros de Génesis aparecerán aquí cuando los alcances.',
    awardedOn: (date) => `Recibida el ${date}`,
    awardedBy: (name) => `De ${name}`,
    issuerFallback: 'Tu coach',
    previousCoach: 'Coach anterior',
    openDetail: (title) => `Ver «${title}»`,
    detailNote: 'Nota de tu coach',
    detailDate: 'Fecha',
    detailIssuer: 'Otorgada por',
    instagram: 'Instagram de tu coach',
    mineEyebrow: 'Tu progreso',
    seenSaving: 'Guardando como vista…',
    seenFailed: 'No se pudo guardar como vista; lo intentaremos la próxima vez que la abras.',
    backToPortal: 'Volver al portal',
    loadFailed: 'No se pudieron cargar tus insignias.',
    loadFailedCoach: 'No se pudieron cargar las insignias.',
    icons: {
      MEDAL: 'Medalla', TROPHY: 'Trofeo', STAR: 'Estrella', FLAME: 'Llama', CALENDAR_CHECK: 'Calendario cumplido', TARGET: 'Diana',
      DUMBBELL: 'Mancuerna', SHIELD: 'Escudo', HEART_HANDSHAKE: 'Compromiso', MOUNTAIN: 'Montaña', SUNRISE: 'Amanecer', SPROUT: 'Brote',
    },
    accents: { BRAND: 'Color de tu marca', GOLD: 'Oro', EMERALD: 'Esmeralda', SKY: 'Cielo', VIOLET: 'Violeta', ROSE: 'Rosa' },
    reasons: { NOT_ASSIGNED: 'No asignado a ti', ACCOUNT_INACTIVE: 'Cuenta inactiva', NO_ACTIVE_PROGRAM: 'Sin programa vigente' },
    fieldErrors: {
      required: 'Escribe un título.',
      short: 'Mínimo 3 caracteres.',
      long: (max) => `Máximo ${max} caracteres.`,
      control: 'Quita los saltos de línea o caracteres especiales.',
      invalid: 'Elige una opción de la lista.',
    },
    fields: { title: 'título', description: 'descripción', icon: 'icono', accent: 'color', note: 'nota', templateId: 'insignia', athleteId: 'atleta', requestId: 'solicitud', revision: 'versión', payload: 'solicitud', awardId: 'insignia', page: 'página' },
    errors: {
      AUTH_REQUIRED: 'Tu sesión no está activa. Vuelve a entrar.',
      ELITE_REQUIRED: 'Las insignias personalizadas son del plan Coach Élite.',
      COACH_REQUIRED: 'Solo el coach del atleta gestiona y otorga insignias.',
      ATHLETE_REQUIRED: 'La vitrina es solo del atleta.',
      TEMPLATE_LIMIT: 'Ya tienes 24 insignias activas. Archiva una para crear o restaurar otra.',
      TITLE_TAKEN: 'Ya tienes una insignia activa con ese título.',
      TEMPLATE_STALE: 'Esta insignia cambió en otra pestaña o dispositivo. Cargamos la versión actual: revisa y vuelve a guardar.',
      TEMPLATE_ARCHIVED: 'Esta insignia está archivada. Restáurala para editarla u otorgarla.',
      TEMPLATE_NOT_FOUND: 'No encontramos esa insignia.',
      RECIPIENT_NOT_ELIGIBLE: 'Este atleta no puede recibir insignias ahora.',
      AWARD_NOT_FOUND: 'No encontramos esa insignia en tu vitrina.',
      AWARD_CONFLICT: 'No se pudo confirmar por otra operación simultánea. Reintenta: no se duplicará.',
      AWARD_IMMUTABLE: 'Una insignia entregada no se puede modificar.',
      INVALID_INPUT: 'Revisa los datos.',
      ACTION_INVALID: 'Acción no disponible.',
      NETWORK: 'Sin conexión con el servidor. Reintenta: si ya se registró, no se duplicará.',
      UNAVAILABLE: 'Las insignias aún no están disponibles en este entorno.',
      DEMO_DISABLED: 'Acción deshabilitada en modo ejemplo.',
      UNKNOWN: 'No se pudo completar. Inténtalo de nuevo.',
    },
  },
  en: {
    view: 'Badges',
    viewTerms: 'badges medals achievements recognition award',
    managerTitle: 'Custom badges',
    managerIntro: 'Recognize your athletes’ consistency, technique and commitment. Each award stays in their showcase with the date and your note.',
    activeCount: (n, max) => `${n} of ${max} active`,
    limitReached: 'Limit reached: archive a badge to create or restore another.',
    create: 'New badge',
    award: 'Award badge',
    awardThis: 'Award',
    edit: 'Edit',
    archive: 'Archive',
    restore: 'Restore',
    retry: 'Retry',
    reload: 'Reload',
    close: 'Close',
    cancel: 'Cancel',
    back: 'Back',
    save: 'Save',
    saving: 'Saving…',
    loading: 'Loading badges…',
    templates: 'Active',
    archived: 'Archived',
    archivedHint: 'Awards already given are kept even when the badge is archived.',
    noTemplates: 'You have no badges yet. Create the first one or start from an example.',
    noArchived: 'No archived badges.',
    recent: 'Recent awards',
    noRecent: 'You have not awarded badges to your current athletes yet.',
    awardsCount: (n) => (n === 1 ? '1 award' : `${n} awards`),
    editorCreate: 'New badge',
    editorEdit: 'Edit badge',
    examples: 'Start from an example (editable)',
    title: 'Title',
    description: 'Description (optional)',
    icon: 'Icon',
    accent: 'Color',
    preview: 'Preview',
    previewNote: 'This is how the athlete will see it in “My badges”.',
    counter: (n, max) => `${n}/${max}`,
    contentHint: 'Tip: recognize consistency, technique and commitment. Avoid rewarding eating less, training through pain or intimate data (weight, measurements or cycle).',
    editNote: 'Editing does not change badges already awarded: each athlete keeps what they received.',
    created: (title) => `Badge “${title}” created.`,
    updated: (title) => `Badge “${title}” saved.`,
    unchanged: 'There were no changes to save.',
    archivedDone: (title) => `“${title}” archived. Its awards are kept.`,
    alreadyArchived: (title) => `“${title}” was already archived.`,
    restoredDone: (title) => `“${title}” is active again.`,
    alreadyActive: (title) => `“${title}” was already active.`,
    archiveConfirm: (title) => `Archive “${title}”? It can no longer be awarded; awards already given are kept.`,
    awardTitle: 'Award badge',
    recipient: 'Athlete',
    chooseRecipient: 'Choose an athlete',
    template: 'Badge',
    chooseTemplate: 'Choose a badge',
    note: 'Note for the athlete (optional)',
    notePlaceholder: 'For example: “Four weeks in a row without missing a session.”',
    review: 'Review',
    confirmTitle: 'Confirm the award',
    confirmText: 'It will be recorded in the athlete’s showcase with the server date.',
    confirm: 'Confirm award',
    awarding: 'Awarding…',
    noNote: 'No note',
    ineligible: 'Not available',
    recipientsPolicy: 'You can award badges to your active, assigned athletes on any plan.',
    noRecipients: 'You have no active, assigned athletes to award badges to.',
    noActiveTemplates: 'You have no active badges. Create or restore one to award it.',
    dailyRule: 'The same badge can be awarded at most once a day per athlete (athlete’s day).',
    awardedDone: (title, name) => `You awarded “${title}” to ${name}.`,
    alreadySame: (title, name) => `“${title}” was already awarded to ${name} with this same request: nothing was duplicated.`,
    alreadyToday: (title, name) => `${name} already received “${title}” today (their day). That award is kept; you can award it again another day.`,
    awardAnother: 'Award another',
    athleteFallback: 'the athlete',
    mine: 'My badges',
    mineIntro: 'Recognition from your coach and your Genesis achievements.',
    portalCard: 'Recognition from your coach and Genesis achievements',
    fromCoach: 'From your coach',
    fromGenesis: 'Genesis achievements',
    genesisSource: 'Genesis achievement',
    legacySource: 'Badge from your coach',
    newBadge: 'New',
    unseenCount: (n) => `${n} new`,
    emptyTitle: 'Your showcase is ready',
    emptyText: 'Recognition from your coach for your consistency, technique and commitment will appear here. Keep going at your own pace.',
    noGenesis: 'Genesis achievements will appear here when you reach them.',
    awardedOn: (date) => `Received on ${date}`,
    awardedBy: (name) => `From ${name}`,
    issuerFallback: 'Your coach',
    previousCoach: 'Previous coach',
    openDetail: (title) => `View “${title}”`,
    detailNote: 'Note from your coach',
    detailDate: 'Date',
    detailIssuer: 'Awarded by',
    instagram: 'your coach’s Instagram',
    mineEyebrow: 'Your progress',
    seenSaving: 'Saving as seen…',
    seenFailed: 'Could not save it as seen; we will try again the next time you open it.',
    backToPortal: 'Back to portal',
    loadFailed: 'Your badges could not be loaded.',
    loadFailedCoach: 'Badges could not be loaded.',
    icons: {
      MEDAL: 'Medal', TROPHY: 'Trophy', STAR: 'Star', FLAME: 'Flame', CALENDAR_CHECK: 'Calendar check', TARGET: 'Target',
      DUMBBELL: 'Dumbbell', SHIELD: 'Shield', HEART_HANDSHAKE: 'Commitment', MOUNTAIN: 'Mountain', SUNRISE: 'Sunrise', SPROUT: 'Sprout',
    },
    accents: { BRAND: 'Your brand color', GOLD: 'Gold', EMERALD: 'Emerald', SKY: 'Sky', VIOLET: 'Violet', ROSE: 'Rose' },
    reasons: { NOT_ASSIGNED: 'Not assigned to you', ACCOUNT_INACTIVE: 'Inactive account', NO_ACTIVE_PROGRAM: 'No current program' },
    fieldErrors: {
      required: 'Enter a title.',
      short: 'At least 3 characters.',
      long: (max) => `Up to ${max} characters.`,
      control: 'Remove line breaks or special characters.',
      invalid: 'Choose an option from the list.',
    },
    fields: { title: 'title', description: 'description', icon: 'icon', accent: 'color', note: 'note', templateId: 'badge', athleteId: 'athlete', requestId: 'request', revision: 'version', payload: 'request', awardId: 'badge', page: 'page' },
    errors: {
      AUTH_REQUIRED: 'Your session is not active. Sign in again.',
      ELITE_REQUIRED: 'Custom badges are part of the Elite Coach plan.',
      COACH_REQUIRED: 'Only the athlete’s coach manages and awards badges.',
      ATHLETE_REQUIRED: 'The showcase belongs to the athlete only.',
      TEMPLATE_LIMIT: 'You already have 24 active badges. Archive one to create or restore another.',
      TITLE_TAKEN: 'You already have an active badge with that title.',
      TEMPLATE_STALE: 'This badge changed in another tab or device. We loaded the current version: review it and save again.',
      TEMPLATE_ARCHIVED: 'This badge is archived. Restore it to edit or award it.',
      TEMPLATE_NOT_FOUND: 'We could not find that badge.',
      RECIPIENT_NOT_ELIGIBLE: 'This athlete cannot receive badges right now.',
      AWARD_NOT_FOUND: 'We could not find that badge in your showcase.',
      AWARD_CONFLICT: 'It could not be confirmed because of a simultaneous operation. Retry: it will not be duplicated.',
      AWARD_IMMUTABLE: 'An awarded badge cannot be modified.',
      INVALID_INPUT: 'Check the data.',
      ACTION_INVALID: 'Action not available.',
      NETWORK: 'No connection to the server. Retry: if it was already recorded, it will not be duplicated.',
      UNAVAILABLE: 'Badges are not available in this environment yet.',
      DEMO_DISABLED: 'Action disabled in example mode.',
      UNKNOWN: 'It could not be completed. Please try again.',
    },
  },
};

export const badgeText = (locale) => TEXT[lang(locale)];

// ------------------------------------------------------------------------------------------------ ejemplos editables
// Celebran constancia, técnica y compromiso. Nunca premian comer menos, entrenar con dolor ni revelan datos íntimos.
const EXAMPLES = {
  es: [
    { key: 'consistency', title: 'Constancia de hierro', description: 'Cuatro semanas seguidas cumpliendo tus sesiones.', icon: 'CALENDAR_CHECK', accent: 'GOLD' },
    { key: 'technique', title: 'Técnica impecable', description: 'Movimientos controlados y bien ejecutados, repetición a repetición.', icon: 'TARGET', accent: 'SKY' },
    { key: 'commitment', title: 'Compromiso total', description: 'Registraste tu seguimiento con constancia y honestidad.', icon: 'HEART_HANDSHAKE', accent: 'ROSE' },
    { key: 'first-month', title: 'Primer mes completado', description: 'Tu primer mes de protocolo, paso a paso.', icon: 'SUNRISE', accent: 'EMERALD' },
    { key: 'progress', title: 'Mejora con cabeza', description: 'Progresaste respetando la técnica y la recuperación.', icon: 'MOUNTAIN', accent: 'VIOLET' },
  ],
  en: [
    { key: 'consistency', title: 'Iron consistency', description: 'Four weeks in a row completing your sessions.', icon: 'CALENDAR_CHECK', accent: 'GOLD' },
    { key: 'technique', title: 'Flawless technique', description: 'Controlled, well-executed movements, rep after rep.', icon: 'TARGET', accent: 'SKY' },
    { key: 'commitment', title: 'Full commitment', description: 'You logged your follow-up with consistency and honesty.', icon: 'HEART_HANDSHAKE', accent: 'ROSE' },
    { key: 'first-month', title: 'First month completed', description: 'Your first month of the protocol, step by step.', icon: 'SUNRISE', accent: 'EMERALD' },
    { key: 'progress', title: 'Smart progress', description: 'You progressed while respecting technique and recovery.', icon: 'MOUNTAIN', accent: 'VIOLET' },
  ],
};

export const badgeExamples = (locale) => EXAMPLES[lang(locale)].map((example) => ({ ...example }));

// Aviso suave (no bloquea): el contenido parece premiar restricción, dolor o datos íntimos.
const HINT_PATTERNS = [
  ['restriction', /(comer menos|comiste menos|saltar(te)? comidas|ayun|restricci[oó]n|dejar de comer|kilos? perdidos|bajar de peso|perder peso|pesar menos|eat(ing)? less|ate less|skip(ped|ping)? meals?|fasting|weight loss|lose weight|lost \d+ ?(kg|lb))/i],
  ['pain', /(dolor|lesi[oó]n|lesionad|aguant(ar|aste|a) (el )?dolor|entrenar herid|through (the )?pain|injur|despite pain)/i],
  ['intimate', /(menstrua|\bregla\b|ciclo menstrual|embaraz|fertilidad|sexual|peso corporal|grasa corporal|\bperiod\b|pregnan|fertility|body ?fat|body weight)/i],
];

export function badgeContentHint(...texts) {
  const joined = texts.filter((text) => typeof text === 'string').join(' ');
  if (!joined.trim()) return null;
  const hit = HINT_PATTERNS.find(([, pattern]) => pattern.test(joined));
  return hit ? hit[0] : null;
}

// ------------------------------------------------------------------------------------------------ validación
// Espejo de private.genesis_cb_text: btrim quita SOLO espacios laterales; cualquier carácter de control se rechaza; la
// longitud se cuenta en caracteres (puntos de código), como char_length. Vacío = ausente.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
export const trimSpaces = (value) => (typeof value === 'string' ? value.replace(/^ +| +$/g, '') : '');
export const charCount = (value) => [...String(value ?? '')].length;
/** Campos de una línea: los saltos y tabuladores pegados se convierten en un espacio a la vista del usuario. */
export const singleLine = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ');

function checkText(value, { min = 1, max, required = false }) {
  const text = trimSpaces(value);
  if (!text) return { value: null, error: required ? 'required' : null };
  if (CONTROL.test(text)) return { value: text, error: 'control' };
  const n = charCount(text);
  if (n < min) return { value: text, error: 'short' };
  if (n > max) return { value: text, error: 'long' };
  return { value: text, error: null };
}

export function validateTemplateDraft(draft = {}) {
  const title = checkText(draft.title, { min: BADGE_LIMITS.titleMin, max: BADGE_LIMITS.titleMax, required: true });
  const description = checkText(draft.description, { max: BADGE_LIMITS.descriptionMax });
  const errors = {};
  if (title.error) errors.title = title.error;
  if (description.error) errors.description = description.error;
  if (!BADGE_ICONS.includes(draft.icon)) errors.icon = 'invalid';
  if (!BADGE_ACCENTS.includes(draft.accent)) errors.accent = 'invalid';
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: { title: title.value, description: description.value, icon: draft.icon, accent: draft.accent },
  };
}

export function validateNote(note) {
  const result = checkText(note, { max: BADGE_LIMITS.noteMax });
  return { ok: !result.error, error: result.error, value: result.value };
}

export function fieldErrorText(error, locale, max) {
  if (!error) return '';
  const t = badgeText(locale).fieldErrors;
  return typeof t[error] === 'function' ? t[error](max) : t[error] || t.invalid;
}

/** El borrador coincide con la plantilla guardada (editar sin cambios no llama al servidor). */
export function draftMatchesTemplate(value, template) {
  return Boolean(template) && value.title === template.title && (value.description ?? null) === (template.description ?? null)
    && value.icon === template.icon && value.accent === template.accent;
}

// ------------------------------------------------------------------------------------------------ cargas útiles
export const templatePayload = (value) => ({ title: value.title, description: value.description ?? null, icon: value.icon, accent: value.accent });
export const updatePayload = (template, value) => ({ templateId: template.id, revision: template.revision, ...templatePayload(value) });
export const archivePayload = (template) => ({ templateId: template.id, revision: template.revision });

export function awardPayload({ templateId, athleteId, note = null, requestId }) {
  const payload = { templateId, athleteId, requestId };
  if (note) payload.note = note;
  return payload;
}

/** Plantillas que ofrece «Otorgar insignia»: solo las activas (una archivada no se otorga). */
export const activeAwardTemplates = (templates) => (Array.isArray(templates) ? templates.filter((item) => item && !item.archived) : []);
/** Conserva la insignia elegida si sigue en la lista; si no, elige la única que haya o ninguna. */
export const keepTemplateChoice = (templates, current) => (
  templates.some((item) => item.id === current) ? current : templates.length === 1 ? templates[0].id : '');

/** Identificador de solicitud: uno por intento de entrega confirmado; un reintento reutiliza el mismo (no duplica). */
export function newRequestId() {
  return globalThis.crypto.randomUUID();
}

export const canManageBadges = ({ role, coachPlan }) => role === 'COACH' && coachPlan === 'ELITE';

// ------------------------------------------------------------------------------------------------ errores y resultados
export function badgeErrorCode(error) {
  const message = String(error?.message ?? error ?? '');
  if (message.includes('GENESIS_DEMO_DISABLED')) return { code: 'DEMO_DISABLED', detail: null };
  const match = message.match(/GENESIS_BADGES_([A-Z_]+?)(?::([A-Za-z_]+))?(?![A-Z_])/);
  if (match && TEXT.es.errors[match[1]]) return { code: match[1], detail: match[2] ?? null };
  const code = String(error?.code ?? '');
  if (code === 'PGRST202' || code === '42883' || /could not find the function|function .*genesis_coach_badges.* does not exist/i.test(message)) {
    return { code: 'UNAVAILABLE', detail: null };
  }
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(message)) return { code: 'NETWORK', detail: null };
  return { code: 'UNKNOWN', detail: null };
}

export function badgeErrorMessage(error, locale) {
  const t = badgeText(locale);
  const { code, detail } = typeof error === 'object' && error && 'code' in error && !('message' in error) ? error : badgeErrorCode(error);
  if (code === 'RECIPIENT_NOT_ELIGIBLE' && detail && t.reasons[detail]) return `${t.errors.RECIPIENT_NOT_ELIGIBLE} ${t.reasons[detail]}.`;
  if (code === 'INVALID_INPUT' && detail && t.fields[detail]) {
    return locale === 'en' ? `Check the ${t.fields[detail]}.` : `Revisa el campo «${t.fields[detail]}».`;
  }
  return t.errors[code] || t.errors.UNKNOWN;
}

/** Mensaje tras la respuesta del servidor a AWARD (el éxito solo se muestra con esa respuesta). */
export function awardOutcome(result, { title, athleteName } = {}, locale = 'es') {
  const t = badgeText(locale);
  const name = athleteName || result?.award?.athleteName || t.athleteFallback;
  const badge = title || result?.award?.title || '';
  if (result?.outcome === 'AWARDED') return { tone: 'success', text: t.awardedDone(badge, name) };
  if (result?.outcome === 'ALREADY_AWARDED' && result.sameRequest) return { tone: 'success', text: t.alreadySame(badge, name) };
  if (result?.outcome === 'ALREADY_AWARDED') return { tone: 'info', text: t.alreadyToday(badge, name) };
  return { tone: 'danger', text: t.errors.UNKNOWN };
}

export function templateOutcome(action, result, locale = 'es') {
  const t = badgeText(locale);
  const title = result?.template?.title || '';
  const map = {
    CREATED: t.created(title), UPDATED: t.updated(title), UNCHANGED: t.unchanged, ARCHIVED: t.archivedDone(title),
    ALREADY_ARCHIVED: t.alreadyArchived(title), RESTORED: t.restoredDone(title), ALREADY_ACTIVE: t.alreadyActive(title),
  };
  return map[result?.outcome] || t.errors.UNKNOWN;
}

// ------------------------------------------------------------------------------------------------ fechas
/** Día de la entrega (YYYY-MM-DD, día local del atleta guardado por el servidor) sin desplazarlo por la zona del navegador. */
export function formatAwardDay(day, locale = 'es') {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  return new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
}

export function formatAwardInstant(value, locale = 'es') {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(date);
}

// ------------------------------------------------------------------------------------------------ vitrina
export function showcaseModel(data) {
  const coach = Array.isArray(data?.coach) ? data.coach.filter((item) => item && typeof item.id === 'string') : [];
  const genesis = Array.isArray(data?.genesis) ? data.genesis.filter((item) => item && item.id != null) : [];
  return { coach, genesis, unseen: coach.filter((item) => !item.seen).length };
}

/** Marca una entrega como vista en la lista local con la respuesta del servidor. */
export function applySeen(items, award) {
  if (!award?.id) return items;
  return items.map((item) => (item.id === award.id ? { ...item, seen: true, seenAt: award.seenAt ?? item.seenAt ?? null } : item));
}

/** @usuario mostrable: solo el que el servidor devolvió (emisor Élite activo con usuario válido); se vuelve a validar. */
export function issuerHandle(award) {
  const value = typeof award?.issuerInstagram === 'string' ? award.issuerInstagram : null;
  return value && /^[A-Za-z0-9._]{1,30}$/.test(value) && !value.includes('..') && !value.startsWith('.') && !value.endsWith('.') ? value : null;
}

// ------------------------------------------------------------------------------------------------ colores
export function badgeAccentHex(accent, brandColor) {
  if (accent === 'BRAND') return parseHex(brandColor) ? brandColor : '#dfff00';
  return ACCENT_BASE[accent] || ACCENT_BASE.GOLD;
}

/**
 * Colores de la medalla para el tema vigente: `disc` (relleno), `ring` (≥ 3:1 sobre la tarjeta y el relleno: contraste de
 * elementos gráficos) e `ink` (icono y texto de acento, ≥ 4,5:1 sobre fondo, tarjeta y relleno).
 */
export function badgeColors(accent, { brandColor, bgColor, cardColor } = {}) {
  const base = badgeAccentHex(accent, brandColor);
  const bg = parseHex(bgColor) ? bgColor : '#0a0a0a';
  const card = parseHex(cardColor) ? cardColor : '#111111';
  const disc = mixHex(card, base, 0.16);
  const ink = legibleOn(base, [bg, card, disc], 4.5);
  const ring = legibleOn(base, [card, disc], 3);
  return { base, disc, ring, ink };
}

export const meetsContrast = (foreground, background, min) => (contrastRatio(foreground, background) ?? 0) >= min;

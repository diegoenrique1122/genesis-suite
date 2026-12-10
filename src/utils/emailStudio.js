// F8 de diciembre · Vista «Campañas» del Command Center (Coach Élite y Super Admin), consentimientos con ámbito de coach en
// Ajustes y página pública de baja. Textos ES/EN, etiquetas de estados y motivos (nunca códigos en pantalla), códigos de error
// de las RPC, cargas de las acciones y vista previa con el MISMO renderizador que usa el procesador. Sin React ni red: se prueba
// en Node. Todo es SIMULACIÓN en este lote: la interfaz lo marca en cada acción que «envía».
import {
  CAMPAIGN_FIELDS, CAMPAIGN_LIMITS, campaignContentError, emailLinks, normalizeCampaignContent, renderEmail,
} from './emailTemplates.js';

export const EMAIL_STUDIO_RPC = 'genesis_email_studio';
export const EMAIL_CONSENTS_RPC = 'genesis_email_consents';
export const EMAIL_UNSUBSCRIBE_FUNCTION = 'genesis-email-unsubscribe';
export const EMAIL_LOCALES = Object.freeze(['es', 'en']);
export const CONSENT_PURPOSES = Object.freeze(['COACH_FOLLOW_UP', 'COACH_OFFERS']);
export const STUDIO_TRIGGERS = Object.freeze({
  PLATFORM: Object.freeze(['COACH_WELCOME']),
  COACH: Object.freeze(['PROGRAM_ACTIVATED', 'INACTIVITY_72H', 'MILESTONE_S4', 'MILESTONE_S8', 'MILESTONE_S10', 'BADGE_AWARDED']),
});
export const STUDIO_SEGMENTS = Object.freeze({
  PLATFORM: Object.freeze(['ALL_COACHES', 'PLAN_IGNICION', 'PLAN_EVOLUCION', 'PLAN_ELITE', 'NEAR_CAPACITY', 'AT_CAPACITY']),
  COACH: Object.freeze(['ALL_ATHLETES', 'ACTIVE_PROGRAM']),
});
export const SCHEDULE_MAX_DAYS = 60;
export const SETTINGS_FIELDS = Object.freeze([
  Object.freeze({ key: 'global_daily_quota', overview: 'globalDaily', min: 0, max: 100000 }),
  Object.freeze({ key: 'global_monthly_quota', overview: 'globalMonthly', min: 0, max: 3000000 }),
  Object.freeze({ key: 'owner_daily_quota', overview: 'ownerDaily', min: 0, max: 100000 }),
  Object.freeze({ key: 'recipient_daily_limit', overview: 'recipientDaily', min: 0, max: 50 }),
  Object.freeze({ key: 'recipient_weekly_limit', overview: 'recipientWeekly', min: 0, max: 200 }),
]);
// Token ficticio de la vista previa (43 caracteres como uno real; nunca es válido en el servidor).
export const PREVIEW_TOKEN = 'vista-previa-sin-token-real-0000000000000000'.slice(0, 43);
const PREVIEW_ORIGIN = 'https://app.genesis.example';
const PREVIEW_FUNCTIONS = 'https://api.genesis.example/functions/v1';

const lang = (locale) => (locale === 'en' ? 'en' : 'es');

const TEXT = {
  es: {
    title: 'Campañas',
    introCoach: 'Automatizaciones y campañas por correo para tus atletas asignados que lo aceptaron. Se gestionan aquí; «Hoy» no cambia.',
    introPlatform: 'Avisos y campañas de Genesis para coaches con permiso. Los atletas nunca reciben campañas de la plataforma.',
    simulationTitle: 'Modo simulación',
    simulation: 'Ningún correo sale de Genesis: cada envío se registra como «simulado». El envío real necesita su propia aprobación y comprobación.',
    simulatedTag: 'Simulado',
    processingOn: 'Procesamiento activo', processingOff: 'Procesamiento apagado',
    processingOffHint: 'Mientras esté apagado, nada se encola ni se procesa (tampoco en simulación).',
    paused: 'Pausa global activa', pausedHint: 'Lo pendiente espera; nada se procesa hasta reanudar.',
    usedToday: (used, limit) => `${used} de ${limit} hoy`,
    usedMonth: (used, limit) => `${used} de ${limit} este mes`,
    loading: 'Cargando campañas…', loadFailed: 'No se pudieron cargar las campañas.', retry: 'Reintentar', refresh: 'Actualizar',
    demoTitle: 'Sin campañas en el modo ejemplo',
    demoBody: 'Las campañas trabajan con tus atletas reales: sal del ejemplo para verlas. Nada de esto se envía en simulación.',
    automations: 'Automatizaciones',
    automationsHintCoach: 'Nacen apagadas. Al activarlas solo cuentan los hechos desde ese momento: nunca se escribe a la cartera antigua.',
    automationsHintPlatform: 'La bienvenida es un aviso operativo para coaches recién aprobados (no promocional). Nace apagada.',
    on: 'Activa', off: 'Apagada', since: (when) => `Activa desde ${when}`,
    last30: 'Últimos 30 días',
    skippedReasons: 'Motivos de omisión',
    deferredReasons: 'Por qué esperan algunos envíos',
    deferredNote: 'Siguen en cola: saldrán cuando la cuota o el límite lo permitan, o se omitirán si caducan antes.',
    campaigns: 'Campañas', newCampaign: 'Nueva campaña', noCampaigns: 'Aún no hay campañas',
    noCampaignsHint: 'Crea un borrador: podrás revisar la audiencia y los límites antes de programarlo.',
    edit: 'Editar', review: 'Revisar y programar', duplicate: 'Duplicar', remove: 'Eliminar', pause: 'Pausar', resume: 'Reanudar',
    cancelCampaign: 'Cancelar campaña', view: 'Ver', close: 'Cerrar', cancel: 'Cancelar', save: 'Guardar borrador', saving: 'Guardando…',
    segment: 'Audiencia', scheduledFor: (when) => `Programada para ${when}`, revision: (n) => `Revisión ${n}`,
    pausedReason: 'Pausada por su propietario',
    stats: {
      simulated: 'Simulados', delivered: 'Entregados', queued: 'En cola', skipped: 'Omitidos', failed: 'Fallidos',
      uncertain: 'Inciertos', bounced: 'Rebotes o quejas',
    },
    statsNone: 'Sin envíos todavía',
    editorNew: 'Nueva campaña', editorEdit: 'Editar borrador',
    name: 'Nombre interno', nameHint: 'Solo lo ves tú (1 a 80 caracteres).',
    language: 'Idioma del contenido', languageHint: 'Cada persona lo recibe en su idioma; si falta, en el otro.',
    fields: {
      subject: 'Asunto', preheader: 'Texto de vista previa', body: 'Mensaje', cta_label: 'Texto del botón', cta_url: 'Enlace del botón (https)',
    },
    bodyHint: 'Texto sin formato. Deja una línea en blanco entre párrafos.',
    ctaHint: 'Opcional. Si pones botón, necesita texto y un enlace https.',
    contentRules: 'Sin datos de salud, fotos, notas privadas ni promesas de resultados físicos.',
    preview: 'Vista previa', previewWidth: 'Ancho', previewFormat: 'Formato', previewDesktop: 'Escritorio', previewMobile: 'Móvil', previewHtml: 'Correo', previewText: 'Solo texto',
    previewEmpty: 'Escribe asunto y mensaje para ver la vista previa.',
    previewFrame: 'Vista previa del correo (sin scripts ni seguimiento)',
    previewNote: 'Vista previa aislada: sin scripts, sin seguimiento y con enlaces desactivados. El enlace de baja es de ejemplo.',
    counter: (n, max) => `${n}/${max}`,
    saved: 'Borrador guardado.', duplicated: 'Copia creada como borrador.', deleted: 'Borrador eliminado.',
    pausedDone: 'Campaña en pausa: lo pendiente espera.', resumed: 'Campaña reanudada.',
    cancelled: (n) => (n > 0 ? `Campaña cancelada: ${n} envíos pendientes omitidos.` : 'Campaña cancelada.'),
    scheduled: 'Campaña programada (simulación).',
    ruleOn: 'Automatización activada: solo cuentan los hechos desde ahora.', ruleOff: 'Automatización apagada: lo pendiente se omite.',
    settingsSaved: 'Ajustes guardados.', settingsUnchanged: 'No había cambios.',
    reviewTitle: 'Revisar y programar', audienceTitle: 'Audiencia en este momento',
    audienceTotal: 'En el segmento', audienceEligible: 'Recibirían el correo', audienceExcluded: 'Excluidos',
    audienceReasons: 'Exclusiones por motivo', audienceNone: 'Nadie excluido.',
    audienceNote: 'Recuento agregado, sin nombres ni direcciones. Se vuelve a comprobar a cada persona al encolar y al enviar.',
    limitsTitle: 'Límites que se aplican',
    limitGlobalDaily: 'Cuota diaria global', limitGlobalMonthly: 'Cuota mensual global', limitOwnerDaily: 'Cuota diaria del remitente',
    limitRecipient: (d, w) => `Por persona: máx. ${d} al día y ${w} a la semana (correos no operativos)`,
    limitsNote: 'Lo que supere una cuota espera al siguiente periodo con su motivo; lo que caducaría antes se omite.',
    when: 'Cuándo', whenNow: 'En cuanto se procese', whenLater: 'En una fecha', whenInput: 'Fecha y hora (tu zona horaria)',
    whenInvalid: `Elige una fecha entre ahora y ${SCHEDULE_MAX_DAYS} días.`,
    freezeNote: 'Al programar se congela esta revisión (contenido y audiencia). Para cambiarla después, duplícala.',
    confirmCheck: 'He revisado la audiencia, los límites y la vista previa.',
    scheduleButton: 'Programar en simulación',
    incomplete: 'Completa al menos un idioma (asunto y mensaje) antes de programar.',
    reviewLoading: 'Calculando la audiencia…', reviewFailed: 'No se pudo calcular la audiencia.',
    cancelTitle: 'Cancelar la campaña', cancelBody: (name) => `«${name}» dejará de enviarse y lo pendiente se omitirá. No se puede deshacer; podrás duplicarla.`,
    deleteTitle: 'Eliminar el borrador', deleteBody: (name) => `«${name}» se eliminará. No se puede deshacer.`,
    keep: 'Volver',
    viewTitle: 'Campaña', frozenAt: (when) => `Congelada el ${when}`,
    settingsTitle: 'Ajustes de envío (plataforma)',
    settingsHint: 'Cuotas y límites para todo Genesis. El procesamiento se enciende con el lote de instalación, no desde aquí.',
    globalPause: 'Pausa global', globalPauseHint: 'Detiene el escaneo y el procesamiento de todo lo pendiente.',
    pauseAll: 'Activar pausa global', resumeAll: 'Quitar pausa global',
    globalPausedDone: 'Pausa global activada: nada se escanea ni se procesa.', globalResumedDone: 'Pausa global retirada.',
    settingsSave: 'Guardar límites',
    settingsInvalid: (label) => `Revisa «${label}».`,
    settingsLabels: {
      global_daily_quota: 'Cuota diaria global', global_monthly_quota: 'Cuota mensual global', owner_daily_quota: 'Cuota diaria por remitente',
      recipient_daily_limit: 'Máximo por persona al día', recipient_weekly_limit: 'Máximo por persona a la semana',
    },
  },
  en: {
    title: 'Campaigns',
    introCoach: 'Email automations and campaigns for your assigned athletes who opted in. Managed here; «Today» does not change.',
    introPlatform: 'Genesis notices and campaigns for coaches with permission. Athletes never receive platform campaigns.',
    simulationTitle: 'Simulation mode',
    simulation: 'No email leaves Genesis: every send is recorded as «simulated». Real sending needs its own approval and check.',
    simulatedTag: 'Simulated',
    processingOn: 'Processing on', processingOff: 'Processing off',
    processingOffHint: 'While it is off, nothing is queued or processed (not even in simulation).',
    paused: 'Global pause on', pausedHint: 'Pending sends wait; nothing is processed until it is lifted.',
    usedToday: (used, limit) => `${used} of ${limit} today`,
    usedMonth: (used, limit) => `${used} of ${limit} this month`,
    loading: 'Loading campaigns…', loadFailed: 'Could not load campaigns.', retry: 'Retry', refresh: 'Refresh',
    demoTitle: 'No campaigns in example mode',
    demoBody: 'Campaigns work with your real athletes: leave the example to see them. Nothing here is sent in simulation.',
    automations: 'Automations',
    automationsHintCoach: 'They start off. Once on, only events from that moment count: the existing roster is never emailed.',
    automationsHintPlatform: 'The welcome is an operational notice for newly approved coaches (not promotional). It starts off.',
    on: 'On', off: 'Off', since: (when) => `On since ${when}`,
    last30: 'Last 30 days',
    skippedReasons: 'Skip reasons',
    deferredReasons: 'Why some sends are waiting',
    deferredNote: 'Still queued: they go out once the quota or limit allows, or are skipped if they expire first.',
    campaigns: 'Campaigns', newCampaign: 'New campaign', noCampaigns: 'No campaigns yet',
    noCampaignsHint: 'Create a draft: you will review the audience and limits before scheduling it.',
    edit: 'Edit', review: 'Review and schedule', duplicate: 'Duplicate', remove: 'Delete', pause: 'Pause', resume: 'Resume',
    cancelCampaign: 'Cancel campaign', view: 'View', close: 'Close', cancel: 'Cancel', save: 'Save draft', saving: 'Saving…',
    segment: 'Audience', scheduledFor: (when) => `Scheduled for ${when}`, revision: (n) => `Revision ${n}`,
    pausedReason: 'Paused by its owner',
    stats: {
      simulated: 'Simulated', delivered: 'Delivered', queued: 'Queued', skipped: 'Skipped', failed: 'Failed',
      uncertain: 'Uncertain', bounced: 'Bounces or complaints',
    },
    statsNone: 'No sends yet',
    editorNew: 'New campaign', editorEdit: 'Edit draft',
    name: 'Internal name', nameHint: 'Only you see it (1 to 80 characters).',
    language: 'Content language', languageHint: 'Each person gets their language; if missing, the other one.',
    fields: {
      subject: 'Subject', preheader: 'Preview text', body: 'Message', cta_label: 'Button text', cta_url: 'Button link (https)',
    },
    bodyHint: 'Plain text. Leave a blank line between paragraphs.',
    ctaHint: 'Optional. A button needs both text and an https link.',
    contentRules: 'No health data, photos, private notes or promises of physical results.',
    preview: 'Preview', previewWidth: 'Width', previewFormat: 'Format', previewDesktop: 'Desktop', previewMobile: 'Mobile', previewHtml: 'Email', previewText: 'Plain text',
    previewEmpty: 'Write a subject and a message to see the preview.',
    previewFrame: 'Email preview (no scripts or tracking)',
    previewNote: 'Isolated preview: no scripts, no tracking and links disabled. The unsubscribe link is a sample.',
    counter: (n, max) => `${n}/${max}`,
    saved: 'Draft saved.', duplicated: 'Copy created as a draft.', deleted: 'Draft deleted.',
    pausedDone: 'Campaign paused: pending sends wait.', resumed: 'Campaign resumed.',
    cancelled: (n) => (n > 0 ? `Campaign cancelled: ${n} pending sends skipped.` : 'Campaign cancelled.'),
    scheduled: 'Campaign scheduled (simulation).',
    ruleOn: 'Automation on: only events from now count.', ruleOff: 'Automation off: pending sends are skipped.',
    settingsSaved: 'Settings saved.', settingsUnchanged: 'There were no changes.',
    reviewTitle: 'Review and schedule', audienceTitle: 'Audience right now',
    audienceTotal: 'In the segment', audienceEligible: 'Would receive it', audienceExcluded: 'Excluded',
    audienceReasons: 'Exclusions by reason', audienceNone: 'Nobody excluded.',
    audienceNote: 'Aggregated count, no names or addresses. Each person is checked again when queued and when sent.',
    limitsTitle: 'Limits that apply',
    limitGlobalDaily: 'Global daily quota', limitGlobalMonthly: 'Global monthly quota', limitOwnerDaily: 'Sender daily quota',
    limitRecipient: (d, w) => `Per person: up to ${d} a day and ${w} a week (non-operational emails)`,
    limitsNote: 'Anything over a quota waits for the next period with its reason; anything that would expire first is skipped.',
    when: 'When', whenNow: 'As soon as it is processed', whenLater: 'On a date', whenInput: 'Date and time (your time zone)',
    whenInvalid: `Pick a date between now and ${SCHEDULE_MAX_DAYS} days.`,
    freezeNote: 'Scheduling freezes this revision (content and audience). To change it later, duplicate it.',
    confirmCheck: 'I reviewed the audience, the limits and the preview.',
    scheduleButton: 'Schedule in simulation',
    incomplete: 'Complete at least one language (subject and message) before scheduling.',
    reviewLoading: 'Calculating the audience…', reviewFailed: 'Could not calculate the audience.',
    cancelTitle: 'Cancel the campaign', cancelBody: (name) => `«${name}» will stop sending and pending sends will be skipped. This cannot be undone; you can duplicate it.`,
    deleteTitle: 'Delete the draft', deleteBody: (name) => `«${name}» will be deleted. This cannot be undone.`,
    keep: 'Go back',
    viewTitle: 'Campaign', frozenAt: (when) => `Frozen on ${when}`,
    settingsTitle: 'Sending settings (platform)',
    settingsHint: 'Quotas and limits for all of Genesis. Processing is switched on by the install batch, not from here.',
    globalPause: 'Global pause', globalPauseHint: 'Stops scanning and processing of everything pending.',
    pauseAll: 'Turn on global pause', resumeAll: 'Lift global pause',
    globalPausedDone: 'Global pause on: nothing is scanned or processed.', globalResumedDone: 'Global pause lifted.',
    settingsSave: 'Save limits',
    settingsInvalid: (label) => `Check «${label}».`,
    settingsLabels: {
      global_daily_quota: 'Global daily quota', global_monthly_quota: 'Global monthly quota', owner_daily_quota: 'Daily quota per sender',
      recipient_daily_limit: 'Max per person per day', recipient_weekly_limit: 'Max per person per week',
    },
  },
};

export const emailStudioText = (locale) => TEXT[lang(locale)];

const TRIGGERS = {
  es: {
    COACH_WELCOME: ['Bienvenida del coach', 'Aviso operativo de Genesis cuando se aprueba la licencia de un coach.'],
    PROGRAM_ACTIVATED: ['Programa activado', 'Confirma al atleta que su programa ya está en marcha.'],
    INACTIVITY_72H: ['72 h sin registros', 'Invita a retomar cuando un atleta pasa 72 horas sin registrar.'],
    MILESTONE_S4: ['Semana 4', 'Reconoce la semana 4 de su programa.'],
    MILESTONE_S8: ['Semana 8', 'Reconoce la semana 8 de su programa.'],
    MILESTONE_S10: ['Semana 10', 'Reconoce la semana 10 de su programa.'],
    BADGE_AWARDED: ['Insignia otorgada', 'Le avisa de la insignia que le acabas de otorgar.'],
  },
  en: {
    COACH_WELCOME: ['Coach welcome', 'Genesis operational notice when a coach license is approved.'],
    PROGRAM_ACTIVATED: ['Program activated', 'Confirms to the athlete that their program is under way.'],
    INACTIVITY_72H: ['72 h without logs', 'Invites an athlete back after 72 hours without logging.'],
    MILESTONE_S4: ['Week 4', 'Recognizes week 4 of their program.'],
    MILESTONE_S8: ['Week 8', 'Recognizes week 8 of their program.'],
    MILESTONE_S10: ['Week 10', 'Recognizes week 10 of their program.'],
    BADGE_AWARDED: ['Badge awarded', 'Lets them know about the badge you just awarded.'],
  },
};

export function triggerLabel(trigger, locale) {
  const entry = TRIGGERS[lang(locale)][trigger];
  return entry ? { title: entry[0], description: entry[1] } : { title: lang(locale) === 'en' ? 'Automation' : 'Automatización', description: '' };
}

const SEGMENTS = {
  es: {
    ALL_COACHES: 'Todos los coaches', PLAN_IGNICION: 'Coaches con plan Ignición', PLAN_EVOLUCION: 'Coaches con plan Evolución',
    PLAN_ELITE: 'Coaches con plan Élite', NEAR_CAPACITY: 'Coaches cerca del tope de su plan (80 % o más)',
    AT_CAPACITY: 'Coaches en el tope de su plan', ALL_ATHLETES: 'Todos mis atletas asignados', ACTIVE_PROGRAM: 'Atletas con programa activo',
  },
  en: {
    ALL_COACHES: 'All coaches', PLAN_IGNICION: 'Coaches on the Ignition plan', PLAN_EVOLUCION: 'Coaches on the Evolution plan',
    PLAN_ELITE: 'Coaches on the Elite plan', NEAR_CAPACITY: 'Coaches near their plan limit (80% or more)',
    AT_CAPACITY: 'Coaches at their plan limit', ALL_ATHLETES: 'All my assigned athletes', ACTIVE_PROGRAM: 'Athletes with an active program',
  },
};

export const segmentLabel = (segment, locale) => SEGMENTS[lang(locale)][segment] || (lang(locale) === 'en' ? 'Audience' : 'Audiencia');

const STATUSES = {
  es: { DRAFT: 'Borrador', SCHEDULED: 'Programada', SENDING: 'En envío (simulado)', PAUSED: 'En pausa', COMPLETED: 'Completada', CANCELLED: 'Cancelada' },
  en: { DRAFT: 'Draft', SCHEDULED: 'Scheduled', SENDING: 'Sending (simulated)', PAUSED: 'Paused', COMPLETED: 'Completed', CANCELLED: 'Cancelled' },
};

export const campaignStatusLabel = (status, locale) => STATUSES[lang(locale)][status] || (lang(locale) === 'en' ? 'Unknown' : 'Desconocido');

// Motivos de omisión, aplazamiento y exclusión (servidor y procesador). En pantalla, siempre la etiqueta.
const REASONS = {
  es: {
    RECIPIENT_NOT_FOUND: 'Cuenta inexistente', ACCOUNT_INACTIVE: 'Cuenta no activa', RECIPIENT_NOT_ALLOWED: 'Destinatario no permitido',
    LICENSE_NOT_ELITE: 'La licencia del coach ya no es Élite', RELATIONSHIP_CHANGED: 'Ya no está asignado a este coach',
    PURPOSE_NOT_ALLOWED: 'Propósito no permitido', NO_CONSENT: 'Sin consentimiento', NO_COACH_SCOPE: 'Sin consentimiento para esta marca',
    EMAIL_UNVERIFIED: 'Correo sin verificar', SUPPRESSED: 'Dirección suprimida (rebote o queja)', CONSENT_REVOKED: 'Se dio de baja',
    RULE_DISABLED: 'Automatización apagada', CAMPAIGN_CANCELLED: 'Campaña cancelada', CAMPAIGN_NOT_SENDING: 'Campaña no activa',
    SEGMENT_CHANGED: 'Ya no pertenece a la audiencia', EVENT_NO_LONGER_VALID: 'El hecho ya no está vigente', EVENT_UNKNOWN: 'Hecho desconocido',
    EXPIRED: 'Caducó antes de enviarse', EMAIL_CHANGED: 'Cambió su correo', FREQUENCY_LIMIT: 'Límite de frecuencia por persona',
    QUOTA_GLOBAL_DAILY: 'Cuota diaria global', QUOTA_GLOBAL_MONTHLY: 'Cuota mensual global', QUOTA_OWNER_DAILY: 'Cuota diaria del remitente',
    QUOTA_PROVIDER: 'Cuota del proveedor', MAX_ATTEMPTS: 'Intentos agotados', TEMPLATE_INVALID: 'No se pudo componer el mensaje',
    RENDER_FAILED: 'No se pudo componer el mensaje', LIVE_BLOCKED: 'Envío real bloqueado (simulación)', MESSAGE_INVALID: 'Mensaje no válido',
    UNCERTAIN: 'Resultado incierto', UNCERTAIN_RECONCILE: 'Resultado incierto: se reconcilia', LEASE_EXPIRED: 'Resultado incierto',
    LEASE_EXPIRED_RETRY: 'Reintento tras una interrupción', PROVIDER_REJECTED: 'Rechazado por el proveedor',
    RATE_LIMIT_EXCEEDED: 'Ritmo limitado por el proveedor', PROVIDER_AUTH: 'El proveedor rechazó las credenciales',
    IDEMPOTENCY_CONFLICT: 'Conflicto de idempotencia', TRANSIENT_ERROR: 'Error transitorio', HARD_BOUNCE: 'Rebote definitivo',
    COMPLAINT: 'Queja de correo no deseado', LATE_SETTLE: 'Registrado tarde',
  },
  en: {
    RECIPIENT_NOT_FOUND: 'Account not found', ACCOUNT_INACTIVE: 'Account not active', RECIPIENT_NOT_ALLOWED: 'Recipient not allowed',
    LICENSE_NOT_ELITE: 'The coach license is no longer Elite', RELATIONSHIP_CHANGED: 'No longer assigned to this coach',
    PURPOSE_NOT_ALLOWED: 'Purpose not allowed', NO_CONSENT: 'No consent', NO_COACH_SCOPE: 'No consent for this brand',
    EMAIL_UNVERIFIED: 'Email not verified', SUPPRESSED: 'Address suppressed (bounce or complaint)', CONSENT_REVOKED: 'Unsubscribed',
    RULE_DISABLED: 'Automation off', CAMPAIGN_CANCELLED: 'Campaign cancelled', CAMPAIGN_NOT_SENDING: 'Campaign not active',
    SEGMENT_CHANGED: 'No longer in the audience', EVENT_NO_LONGER_VALID: 'The event no longer applies', EVENT_UNKNOWN: 'Unknown event',
    EXPIRED: 'Expired before sending', EMAIL_CHANGED: 'Their email changed', FREQUENCY_LIMIT: 'Per-person frequency limit',
    QUOTA_GLOBAL_DAILY: 'Global daily quota', QUOTA_GLOBAL_MONTHLY: 'Global monthly quota', QUOTA_OWNER_DAILY: 'Sender daily quota',
    QUOTA_PROVIDER: 'Provider quota', MAX_ATTEMPTS: 'Attempts exhausted', TEMPLATE_INVALID: 'The message could not be composed',
    RENDER_FAILED: 'The message could not be composed', LIVE_BLOCKED: 'Real sending blocked (simulation)', MESSAGE_INVALID: 'Invalid message',
    UNCERTAIN: 'Uncertain result', UNCERTAIN_RECONCILE: 'Uncertain result: being reconciled', LEASE_EXPIRED: 'Uncertain result',
    LEASE_EXPIRED_RETRY: 'Retry after an interruption', PROVIDER_REJECTED: 'Rejected by the provider',
    RATE_LIMIT_EXCEEDED: 'Rate limited by the provider', PROVIDER_AUTH: 'The provider rejected the credentials',
    IDEMPOTENCY_CONFLICT: 'Idempotency conflict', TRANSIENT_ERROR: 'Transient error', HARD_BOUNCE: 'Hard bounce',
    COMPLAINT: 'Spam complaint', LATE_SETTLE: 'Recorded late',
  },
};

export const reasonLabel = (reason, locale) => REASONS[lang(locale)][reason] || (lang(locale) === 'en' ? 'Other reason' : 'Otro motivo');

/** Filas {reason, label, count} ordenadas de más a menos (desempate por código, estable). */
export function reasonRows(counts, locale) {
  if (!counts || typeof counts !== 'object') return [];
  return Object.entries(counts)
    .map(([reason, count]) => ({ reason, label: reasonLabel(reason, locale), count: Number(count) || 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

/** Totales por grupo a partir de {estado: n} (simulación y envío real no se mezclan: «entregados» solo existe en real). */
export function statTotals(stats) {
  const n = (key) => Number(stats?.[key]) || 0;
  return {
    simulated: n('sandbox_logged'),
    delivered: n('accepted') + n('delivered'),
    queued: n('queued') + n('sending'),
    skipped: n('skipped'),
    failed: n('failed'),
    uncertain: n('uncertain'),
    bounced: n('bounced') + n('complained'),
  };
}

// ------------------------------------------------------------------------------------------------ errores de las RPC
const ERRORS = {
  es: {
    STUDIO_ACCESS_DENIED: 'No tienes acceso a las campañas.',
    STUDIO_PLAN_REQUIRED: 'Las campañas y automatizaciones son del plan Élite.',
    STUDIO_ADMIN_ONLY: 'Solo el Super Admin cambia estos ajustes.',
    STUDIO_ACTION_INVALID: 'Acción no disponible.',
    PAYLOAD_INVALID: 'La solicitud no es válida. Recarga e inténtalo de nuevo.',
    RULE_INVALID: 'Esa automatización no está disponible.',
    CAMPAIGN_NAME_INVALID: 'Revisa el nombre: de 1 a 80 caracteres, sin saltos de línea.',
    CONTENT_INVALID: 'Revisa el contenido.',
    AUDIENCE_INVALID: 'Elige una audiencia válida.',
    CAMPAIGN_NOT_FOUND: 'Esta campaña ya no existe.',
    CAMPAIGN_NOT_EDITABLE: 'Esta campaña ya no es un borrador: duplícala para cambiarla.',
    CAMPAIGN_CONFLICT: 'La campaña cambió en otra pestaña. Cargamos la versión actual: revisa tus cambios y vuelve a guardar.',
    CONFIRM_REQUIRED: 'Confirma que revisaste la audiencia y los límites.',
    SCHEDULE_INVALID: `Elige una fecha entre ahora y ${SCHEDULE_MAX_DAYS} días.`,
    CAMPAIGN_STATE_INVALID: 'La campaña cambió de estado. Actualiza para ver la situación actual.',
    SETTINGS_INVALID: 'Revisa los valores de los ajustes.',
    CONSENTS_ACCESS_DENIED: 'No se pudieron leer tus permisos de correo.',
    CONSENTS_NOT_APPLICABLE: 'Esta sección no aplica a tu cuenta.',
    CONSENTS_ACTION_INVALID: 'Acción no disponible.',
    CONSENTS_PAYLOAD_INVALID: 'La solicitud no es válida. Recarga e inténtalo de nuevo.',
    CONSENT_COACH_CHANGED: 'Tu coach cambió mientras tenías esta pantalla abierta. Revisa de nuevo antes de decidir.',
    CONSENT_COACH_NOT_ELIGIBLE: 'Tu coach no tiene activado el envío de correos.',
    CONSENT_REQUIRES_FOLLOW_UP: 'Para activarlo, marca antes «Seguimiento de tu coach» y guarda.',
    UNAVAILABLE: 'El módulo de correos aún no está instalado en este entorno.',
    DEMO: 'Acción deshabilitada en modo ejemplo.',
    UNKNOWN: 'No se pudo completar. Inténtalo de nuevo.',
  },
  en: {
    STUDIO_ACCESS_DENIED: 'You do not have access to campaigns.',
    STUDIO_PLAN_REQUIRED: 'Campaigns and automations are part of the Elite plan.',
    STUDIO_ADMIN_ONLY: 'Only the Super Admin changes these settings.',
    STUDIO_ACTION_INVALID: 'Action not available.',
    PAYLOAD_INVALID: 'The request is not valid. Reload and try again.',
    RULE_INVALID: 'That automation is not available.',
    CAMPAIGN_NAME_INVALID: 'Check the name: 1 to 80 characters, no line breaks.',
    CONTENT_INVALID: 'Check the content.',
    AUDIENCE_INVALID: 'Pick a valid audience.',
    CAMPAIGN_NOT_FOUND: 'This campaign no longer exists.',
    CAMPAIGN_NOT_EDITABLE: 'This campaign is no longer a draft: duplicate it to change it.',
    CAMPAIGN_CONFLICT: 'The campaign changed in another tab. We loaded the current version: review your changes and save again.',
    CONFIRM_REQUIRED: 'Confirm that you reviewed the audience and the limits.',
    SCHEDULE_INVALID: `Pick a date between now and ${SCHEDULE_MAX_DAYS} days.`,
    CAMPAIGN_STATE_INVALID: 'The campaign changed state. Refresh to see where it stands.',
    SETTINGS_INVALID: 'Check the settings values.',
    CONSENTS_ACCESS_DENIED: 'Your email permissions could not be read.',
    CONSENTS_NOT_APPLICABLE: 'This section does not apply to your account.',
    CONSENTS_ACTION_INVALID: 'Action not available.',
    CONSENTS_PAYLOAD_INVALID: 'The request is not valid. Reload and try again.',
    CONSENT_COACH_CHANGED: 'Your coach changed while this screen was open. Review again before deciding.',
    CONSENT_COACH_NOT_ELIGIBLE: 'Your coach has not enabled email sending.',
    CONSENT_REQUIRES_FOLLOW_UP: 'To turn it on, first tick «Coach follow-up» and save.',
    UNAVAILABLE: 'The email module is not installed in this environment yet.',
    DEMO: 'Action disabled in example mode.',
    UNKNOWN: 'Could not complete it. Try again.',
  },
};

/** Código de un error de las RPC de F8 ({ code, detail }); detail = campo con error cuando el servidor lo indica. */
export function emailStudioErrorCode(error) {
  const message = String(error?.message ?? '');
  const detail = typeof error?.details === 'string' && /^[a-z_.]{1,40}$/.test(error.details) ? error.details : null;
  if (message.includes('GENESIS_DEMO_DISABLED')) return { code: 'DEMO', detail: null };
  const match = message.match(/GENESIS_EMAIL_([A-Z_]+)/);
  if (match && Object.hasOwn(ERRORS.es, match[1])) return { code: match[1], detail };
  if (error?.code === 'PGRST202' || /could not find the function/i.test(message)) return { code: 'UNAVAILABLE', detail: null };
  return { code: 'UNKNOWN', detail: null };
}

const FIELD_NAMES = {
  es: { subject: 'el asunto', preheader: 'el texto de vista previa', body: 'el mensaje', cta_label: 'el texto del botón', cta_url: 'el enlace del botón (https)', cta: 'el botón (texto y enlace van juntos)', field: 'los campos', locale: 'los idiomas', content: 'el contenido', empty: 'el contenido (falta asunto y mensaje)' },
  en: { subject: 'the subject', preheader: 'the preview text', body: 'the message', cta_label: 'the button text', cta_url: 'the button link (https)', cta: 'the button (text and link go together)', field: 'the fields', locale: 'the languages', content: 'the content', empty: 'the content (subject and message are missing)' },
};
const LOCALE_NAMES = { es: { es: 'español', en: 'inglés' }, en: { es: 'Spanish', en: 'English' } };

/** «es.cta_url» → «Revisa el enlace del botón (https) (español).» */
export function contentFieldMessage(path, locale) {
  const l = lang(locale);
  const [first, second] = String(path || 'content').split('.');
  const isLocale = first === 'es' || first === 'en';
  const field = isLocale ? (second || 'content') : first;
  const name = FIELD_NAMES[l][field] || FIELD_NAMES[l].content;
  const where = isLocale ? ` (${LOCALE_NAMES[l][first]})` : '';
  return l === 'en' ? `Check ${name}${where}.` : `Revisa ${name}${where}.`;
}

export function emailStudioErrorMessage(error, locale) {
  const { code, detail } = error && typeof error.code === 'string' && !('message' in error) ? error : emailStudioErrorCode(error);
  if (code === 'CONTENT_INVALID' && detail) return contentFieldMessage(detail, locale);
  return ERRORS[lang(locale)][code] || ERRORS[lang(locale)].UNKNOWN;
}

// ------------------------------------------------------------------------------------------------ borradores y cargas
export function emptyCampaignContent() {
  return Object.fromEntries(EMAIL_LOCALES.map((locale) => [locale, Object.fromEntries(CAMPAIGN_FIELDS.map((f) => [f, '']))]));
}

/** Contenido editable (todas las claves en texto) a partir de lo guardado por el servidor. */
export function editableContent(content) {
  const base = emptyCampaignContent();
  for (const locale of EMAIL_LOCALES) {
    for (const field of CAMPAIGN_FIELDS) {
      const value = content?.[locale]?.[field];
      if (typeof value === 'string') base[locale][field] = value;
    }
  }
  return base;
}

export const charCount = (value) => [...String(value ?? '')].length;

/** Nombre interno válido (mismo criterio que el servidor). */
export function campaignNameError(name) {
  const value = String(name ?? '').trim();
  // eslint-disable-next-line no-control-regex
  return value.length === 0 || charCount(value) > 80 || /[\x00-\x1f\x7f]/.test(value) ? 'CAMPAIGN_NAME_INVALID' : null;
}

/** Errores de un borrador para guardar (incompleto permitido) o programar (complete). */
export function draftErrors({ name, content }, { complete = false } = {}) {
  return {
    name: campaignNameError(name),
    content: campaignContentError(normalizeCampaignContent(content), { complete }),
  };
}

export function campaignSavePayload({ id = null, draftVersion = null, name, content, segment }) {
  return {
    ...(id ? { campaign_id: id, expected_version: draftVersion } : {}),
    name: String(name ?? '').trim(),
    content: normalizeCampaignContent(content),
    audience: { segment },
  };
}

/** ¿Lo editado coincide con lo guardado? (no se llama al servidor si no cambió nada). */
export function draftMatches(campaign, { name, content, segment }) {
  if (!campaign) return false;
  const saved = normalizeCampaignContent(campaign.draft?.content ?? {});
  return campaign.name === String(name ?? '').trim() && (campaign.draft?.audience?.segment ?? campaign.segment) === segment
    && JSON.stringify(saved) === JSON.stringify(normalizeCampaignContent(content));
}

/** «YYYY-MM-DDTHH:mm» local (input datetime-local) → instante, o null si no es válido o está fuera de la ventana. */
export function parseScheduleInput(value, now = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return null;
  const min = now.getTime() - 5 * 60 * 1000;
  const max = now.getTime() + SCHEDULE_MAX_DAYS * 24 * 60 * 60 * 1000;
  return when.getTime() < min || when.getTime() > max ? null : when;
}

/** Valor por defecto del selector: dentro de una hora, en hora local y sin segundos. */
export function defaultScheduleInput(now = new Date()) {
  const when = new Date(now.getTime() + 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
}

export function schedulePayload({ id, draftVersion, when = null }) {
  return {
    campaign_id: id,
    expected_version: draftVersion,
    confirm: true,
    ...(when instanceof Date ? { scheduled_for: when.toISOString() } : {}),
  };
}

/** Cambios de ajustes (solo lo distinto y válido). Devuelve { payload, errors: [clave] }. */
export function settingsChanges(saved, draft) {
  const payload = {};
  const errors = [];
  for (const field of SETTINGS_FIELDS) {
    if (!Object.hasOwn(draft ?? {}, field.key)) continue;
    const raw = String(draft[field.key]).trim();
    if (!/^\d{1,7}$/.test(raw) || Number(raw) < field.min || Number(raw) > field.max) {
      errors.push(field.key);
      continue;
    }
    if (Number(raw) !== Number(saved?.[field.key])) payload[field.key] = Number(raw);
  }
  return { payload, errors };
}

export function formatWhen(value, locale) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang(locale) === 'en' ? 'en-US' : 'es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// ------------------------------------------------------------------------------------------------ vista previa
/** Propósito de una campaña según su propietario (plataforma → artículos y ofertas de F6; coach → ofertas de ESE coach). */
export const campaignPurpose = (scope) => (scope === 'PLATFORM' ? 'ARTICLES_OFFERS' : 'COACH_OFFERS');

function previewLinks(scope, appOrigin, functionsUrl) {
  const audience = scope === 'PLATFORM' ? 'COACH' : 'ATHLETE';
  try {
    return emailLinks({ appOrigin, functionsUrl, token: PREVIEW_TOKEN, audience, allowLoopback: true });
  } catch {
    return emailLinks({ appOrigin: PREVIEW_ORIGIN, functionsUrl: PREVIEW_FUNCTIONS, token: PREVIEW_TOKEN, audience });
  }
}

/**
 * Vista previa de una campaña en un idioma: { ok, subject, preheader, html, text } o { ok: false, error }. Usa el mismo
 * renderizador que el procesador; los enlaces de baja llevan un token de ejemplo.
 */
export function campaignPreview({ scope, content, locale, brand, appOrigin = PREVIEW_ORIGIN, functionsUrl = PREVIEW_FUNCTIONS }) {
  const l = lang(locale);
  const fields = normalizeCampaignContent(content)?.[l];
  if (!fields || !fields.subject || !fields.body) return { ok: false, error: 'EMPTY' };
  const sender = scope === 'PLATFORM'
    ? { kind: 'PLATFORM', name: 'Genesis', themeId: 'dark', instagram: null }
    : { kind: 'COACH', name: brand?.name || 'Coach', themeId: brand?.themeId || 'dark', instagram: brand?.instagram ?? null };
  try {
    const out = renderEmail({
      template: 'CAMPAIGN', purpose: campaignPurpose(scope), locale: l, brand: sender, content: fields,
      links: previewLinks(scope, appOrigin, functionsUrl),
    });
    return { ok: true, subject: out.subject, preheader: out.preheader, html: out.html, text: out.text, fromName: out.fromName };
  } catch (error) {
    return { ok: false, error: error?.code || 'EMAIL_RENDER_FAILED' };
  }
}

// Política de la vista previa: nada se carga (sin imágenes remotas, fuentes ni seguimiento) y los enlaces abren en una ventana
// nueva que el iframe aislado (sandbox="") no puede abrir: no se navega a ningún sitio.
export const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'";

export function previewDocument(html) {
  const head = `<head>\n<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">\n<base target="_blank">`;
  return String(html ?? '').replace(/<head>/i, head);
}

// ------------------------------------------------------------------------------------------------ Ajustes del atleta
const CONSENT_TEXT = {
  es: {
    title: (coach) => `Correos de ${coach}`,
    intro: (coach) => `${coach} solo puede escribirte por correo desde Genesis si lo aceptas aquí. Es aparte de las preferencias de Genesis y puedes retirarlo cuando quieras.`,
    COACH_FOLLOW_UP: ['Seguimiento por correo', 'Avisos de tu programa: activación, 72 h sin registros, semanas 4, 8 y 10 e insignias.'],
    COACH_OFFERS: ['Ofertas y novedades', 'Campañas de tu coach (planes, eventos o contenidos). Nunca incluyen datos de salud.'],
    needsFollowUp: 'Requiere «Seguimiento de tu coach» activado arriba.',
    notEligible: 'Tu coach no tiene activado el envío de correos. Si lo activa, podrás decidir aquí.',
    decided: (when) => `Decidido ${when}`,
    saved: 'Permiso de correo guardado.', revoked: 'Permiso retirado: lo pendiente ya no se enviará.',
    reassigned: 'Se retiró al cambiar de coach.',
  },
  en: {
    title: (coach) => `Emails from ${coach}`,
    intro: (coach) => `${coach} can only email you through Genesis if you accept it here. It is separate from the Genesis preferences and you can withdraw it any time.`,
    COACH_FOLLOW_UP: ['Email follow-up', 'Notices about your program: activation, 72 h without logs, weeks 4, 8 and 10 and badges.'],
    COACH_OFFERS: ['Offers and news', 'Your coach\'s campaigns (plans, events or content). They never include health data.'],
    needsFollowUp: 'Requires «Coach follow-up» to be on above.',
    notEligible: 'Your coach has not enabled email sending. If they do, you can decide here.',
    decided: (when) => `Decided ${when}`,
    saved: 'Email permission saved.', revoked: 'Permission withdrawn: pending emails will not be sent.',
    reassigned: 'Withdrawn when your coach changed.',
  },
};

export const consentText = (locale) => CONSENT_TEXT[lang(locale)];

export function consentSetPayload({ purpose, granted, coachId, locale }) {
  return { purpose, granted: granted === true, coach_id: coachId, locale: lang(locale) };
}

// ------------------------------------------------------------------------------------------------ página de baja
const UNSUBSCRIBE_TEXT = {
  es: {
    title: 'Baja de correos',
    checking: 'Comprobando el enlace…',
    purposes: {
      COACH_FOLLOW_UP: 'los correos de seguimiento', COACH_OFFERS: 'las ofertas y novedades', ARTICLES_OFFERS: 'los artículos y ofertas',
    },
    describe: (what, sender) => `Vas a dejar de recibir ${what} de ${sender}.`,
    confirm: 'Confirmar la baja',
    working: 'Aplicando la baja…',
    already: (what, sender) => `Ya no recibes ${what} de ${sender}. No hace falta hacer nada más.`,
    done: (what, sender) => `Listo: no recibirás más ${what} de ${sender}.`,
    operational: 'Los avisos operativos de tu cuenta (seguridad y servicio) siguen llegando.',
    expired: 'Este enlace caducó. Puedes darte de baja desde Ajustes al iniciar sesión.',
    invalid: 'Este enlace no es válido o ya no corresponde a tu dirección actual. Puedes darte de baja desde Ajustes al iniciar sesión.',
    missing: 'Falta el enlace de baja. Ábrelo desde el correo que recibiste o entra en Ajustes.',
    failed: 'No pudimos completar la baja ahora. Inténtalo de nuevo en unos minutos.',
    retry: 'Reintentar',
    home: 'Ir a Genesis',
  },
  en: {
    title: 'Email unsubscribe',
    checking: 'Checking the link…',
    purposes: {
      COACH_FOLLOW_UP: 'follow-up emails', COACH_OFFERS: 'offers and news', ARTICLES_OFFERS: 'articles and offers',
    },
    describe: (what, sender) => `You will stop receiving ${what} from ${sender}.`,
    confirm: 'Confirm unsubscribe',
    working: 'Unsubscribing…',
    already: (what, sender) => `You no longer receive ${what} from ${sender}. Nothing else to do.`,
    done: (what, sender) => `Done: you will not receive more ${what} from ${sender}.`,
    operational: 'Operational notices about your account (security and service) still arrive.',
    expired: 'This link expired. You can unsubscribe from Settings after signing in.',
    invalid: 'This link is not valid or no longer matches your current address. You can unsubscribe from Settings after signing in.',
    missing: 'The unsubscribe link is missing. Open it from the email you received or go to Settings.',
    failed: 'We could not complete it right now. Try again in a few minutes.',
    retry: 'Try again',
    home: 'Go to Genesis',
  },
};

export const unsubscribeText = (locale) => UNSUBSCRIBE_TEXT[lang(locale)];

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Token del fragmento «#t=…» de la página de baja (o null). El fragmento nunca viaja al servidor. */
export function tokenFromHash(hash) {
  const params = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const token = params.get('t');
  return token && TOKEN_RE.test(token) ? token : null;
}

/** Remitente legible para la página (nombre saneado, sin controles; Genesis si es la plataforma). */
export function senderName(result) {
  if (!result || result.senderKind === 'PLATFORM') return 'Genesis';
  // eslint-disable-next-line no-control-regex
  const name = String(result.sender ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name || 'Coach';
}

export { CAMPAIGN_FIELDS, CAMPAIGN_LIMITS };

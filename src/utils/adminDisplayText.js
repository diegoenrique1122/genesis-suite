// Textos del panel de Super Admin: estado de cuenta, plan y solicitudes de los coaches en el idioma del usuario.
// Defecto D9 (aceptación posterior a Cloudflare, 3 dic 2026): el panel pintaba los códigos internos que se guardan en el
// servidor (IGNICION, EVOLUCION, ELITE, ACTIVE...). Los valores canónicos no cambian; solo su presentación.
import { programTierLabel } from './programActivationText.js';

const lang = (locale) => (locale === 'en' ? 'en' : 'es');

const STATUS_LABEL = {
  es: { ACTIVE: 'Activa', PENDING: 'Pendiente', SUSPENDED: 'Suspendida' },
  en: { ACTIVE: 'Active', PENDING: 'Pending', SUSPENDED: 'Suspended' },
};
const REQUEST_LABEL = {
  es: { UPGRADE: 'Upgrade de plan', DOWNGRADE: 'Downgrade de plan', PAUSE: 'Pausa de licencia' },
  en: { UPGRADE: 'Plan upgrade', DOWNGRADE: 'Plan downgrade', PAUSE: 'License pause' },
};

// Estado de la cuenta. Desconocido o vacío → texto genérico, nunca el código.
export function accountStatusLabel(status, locale = 'es') {
  return STATUS_LABEL[lang(locale)][status] ?? (lang(locale) === 'en' ? 'Unknown' : 'Desconocido');
}

// Plan del coach o del atleta para listas y fichas («Ignición»). Sin plan o desconocido → «Sin plan».
export function adminPlanLabel(plan, locale = 'es') {
  return programTierLabel(plan, locale) ?? (lang(locale) === 'en' ? 'No plan' : 'Sin plan');
}

// Solicitud de un coach: «Upgrade de plan · Élite». El plan solo se añade si es uno conocido.
export function coachRequestLabel(requestType, requestedPlan, locale = 'es') {
  const action = REQUEST_LABEL[lang(locale)][requestType] ?? (lang(locale) === 'en' ? 'Request' : 'Solicitud');
  const plan = programTierLabel(requestedPlan, locale);
  return plan ? `${action} · ${plan}` : action;
}

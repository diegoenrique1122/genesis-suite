// Textos del programa de un atleta en la ficha del coach (activación, renovación y resumen del programa).
// Usa las mismas etiquetas de plan que el selector y unidades legibles en el idioma del coach: nunca muestra los códigos
// internos que se envían o se guardan en el servidor (IGNICION, BOTH, WEEK, EXPIRED...).
import { uiText } from '../i18n/interfaceText.js';

const PLAN_LABEL = { IGNICION: 'Plan Ignición', EVOLUCION: 'Plan Evolución', ELITE: 'Plan Élite 360' };
const FOCUS_LABEL = { TRAINING: 'Entrenamiento', NUTRITION: 'Nutrición', BOTH: 'Nutrición + Entrenamiento', PENDING: 'Pendiente' };
const UNIT_LABEL = {
  es: { DAY: ['día', 'días'], WEEK: ['semana', 'semanas'], MONTH: ['mes', 'meses'], YEAR: ['año', 'años'] },
  en: { DAY: ['day', 'days'], WEEK: ['week', 'weeks'], MONTH: ['month', 'months'], YEAR: ['year', 'years'] },
};

const lang = (locale) => (locale === 'en' ? 'en' : 'es');

const TIER_LABEL = { IGNICION: 'Ignición', EVOLUCION: 'Evolución', ELITE: 'Élite' };

// Nombre corto del plan para insignias y listas («Plan: Evolución»). Sin plan o desconocido → null.
export function programTierLabel(plan, locale = 'es') {
  return TIER_LABEL[plan] ? uiText(TIER_LABEL[plan], lang(locale)) : null;
}

// Plan comercial legible. Sin plan → null (la vista decide su texto vacío); plan desconocido → texto genérico, nunca el código.
export function programPlanLabel(plan, locale = 'es') {
  if (!plan) return null;
  if (PLAN_LABEL[plan]) return uiText(PLAN_LABEL[plan], lang(locale));
  return lang(locale) === 'en' ? 'the selected plan' : 'el plan seleccionado';
}

export function programFocusLabel(focus, locale = 'es') {
  if (!focus || !FOCUS_LABEL[focus]) return null;
  return uiText(FOCUS_LABEL[focus], lang(locale));
}

export function programDurationLabel(durationValue, durationUnit, locale = 'es') {
  if (durationValue === null || durationValue === undefined || durationValue === '') return null;
  const forms = UNIT_LABEL[lang(locale)][durationUnit];
  return forms ? `${durationValue} ${forms[Number(durationValue) === 1 ? 0 : 1]}` : String(durationValue);
}

// Resumen de una línea del programa: «Plan Ignición · Entrenamiento · 4 semanas».
export function programSummaryText({ plan, focus, durationValue, durationUnit, locale = 'es' }) {
  return [programPlanLabel(plan, locale), programFocusLabel(focus, locale), programDurationLabel(durationValue, durationUnit, locale)]
    .filter(Boolean)
    .join(' · ');
}

export function programActivationConfirmText({ plan, durationValue, durationUnit, renewal = false, locale = 'es' }) {
  const planLabel = programPlanLabel(plan, locale) || (lang(locale) === 'en' ? 'the selected plan' : 'el plan seleccionado');
  const amount = programDurationLabel(durationValue, durationUnit, locale) ?? '';
  if (lang(locale) === 'en') {
    return renewal
      ? `Renew ${planLabel} for ${amount}? The expired program will be closed as expired; its history is not changed.`
      : `Activate ${planLabel} for ${amount}?`;
  }
  return renewal
    ? `¿Renovar ${planLabel} durante ${amount}? El programa vencido se cerrará como vencido; su historial no se modifica.`
    : `¿Activar ${planLabel} durante ${amount}?`;
}

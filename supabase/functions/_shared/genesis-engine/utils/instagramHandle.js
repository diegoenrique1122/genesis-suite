// F7.2b · Instagram de la marca Élite: normalización y validación centralizadas (sin dependencias: se prueba en Node).
// Fuente única: `coaches_profile.instagram_handle` del coach (protegido en el servidor por la guarda de marca blanca de F6).
// El Instagram global de Super Admin (`super_admin_settings.instagram_handle`) es otra cosa y no pasa por aquí.
//
// Reglas: se aceptan espacios laterales y una sola «@» inicial; vacío equivale a null. El usuario válido tiene 1–30
// caracteres ASCII [a-zA-Z0-9._], sin puntos consecutivos ni en los extremos. Se rechazan URLs, esquemas, rutas, espacios
// internos y parámetros. El destino es siempre https://instagram.com/{usuario codificado}.

export const INSTAGRAM_HANDLE_MAX = 30;
const VALID = /^[A-Za-z0-9._]{1,30}$/;

/** Resultado: { ok, value, error }. `value` es el usuario sin «@» (o null si está vacío); `error` es un código estable. */
export function normalizeInstagramHandle(input) {
  if (input === null || input === undefined) return { ok: true, value: null, error: null };
  if (typeof input !== 'string') return { ok: false, value: null, error: 'chars' };
  const trimmed = input.trim();
  if (!trimmed) return { ok: true, value: null, error: null };
  const handle = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (!handle) return { ok: false, value: null, error: 'empty' };
  if (handle.startsWith('@')) return { ok: false, value: null, error: 'double-at' };
  if (/^[a-z][a-z0-9+.-]*:/i.test(handle) || /(^|\.)instagram\.com$/i.test(handle) || /^www\./i.test(handle) || handle.includes('/')) {
    return { ok: false, value: null, error: 'url' };
  }
  if (/[?#&=]/.test(handle)) return { ok: false, value: null, error: 'params' };
  if (/\s/.test(handle)) return { ok: false, value: null, error: 'spaces' };
  if (handle.length > INSTAGRAM_HANDLE_MAX) return { ok: false, value: null, error: 'length' };
  if (!VALID.test(handle)) return { ok: false, value: null, error: 'chars' };
  if (handle.includes('..')) return { ok: false, value: null, error: 'dots' };
  if (handle.startsWith('.') || handle.endsWith('.')) return { ok: false, value: null, error: 'dot-edge' };
  return { ok: true, value: handle, error: null };
}

/** URL fija del perfil; null si el usuario no es válido. */
export function instagramProfileUrl(handle) {
  const result = normalizeInstagramHandle(handle);
  return result.ok && result.value ? `https://instagram.com/${encodeURIComponent(result.value)}` : null;
}

/**
 * Usuario de Instagram que se puede mostrar para un atleta: solo si la marca cargada es Élite, pertenece al coach asignado a
 * ese atleta y el usuario es válido. Usa la marca ya cargada por el tema (cero peticiones).
 */
export function brandInstagramFor({ theme, athleteCoachId }) {
  if (!theme?.eliteBrand || !theme.brandInstagram || !theme.brandCoachId || !athleteCoachId) return null;
  if (theme.brandCoachId !== athleteCoachId) return null;
  const result = normalizeInstagramHandle(theme.brandInstagram);
  return result.ok ? result.value : null;
}

export const INSTAGRAM_ERROR_COPY = Object.freeze({
  es: {
    empty: 'Escribe el usuario después de la «@» o deja el campo vacío.',
    'double-at': 'Usa como mucho una «@» al inicio.',
    url: 'Escribe solo el usuario, sin enlaces, «instagram.com/» ni rutas.',
    params: 'Quita parámetros como «?», «#», «&» o «=».',
    spaces: 'El usuario no puede tener espacios.',
    length: `Máximo ${INSTAGRAM_HANDLE_MAX} caracteres.`,
    chars: 'Usa solo letras sin acentos, números, punto y guion bajo.',
    dots: 'No uses dos puntos seguidos.',
    'dot-edge': 'No empieces ni termines con un punto.',
  },
  en: {
    empty: 'Type the username after the “@” or leave the field empty.',
    'double-at': 'Use at most one “@” at the start.',
    url: 'Enter only the username, without links, “instagram.com/” or paths.',
    params: 'Remove parameters such as “?”, “#”, “&” or “=”.',
    spaces: 'The username cannot contain spaces.',
    length: `Up to ${INSTAGRAM_HANDLE_MAX} characters.`,
    chars: 'Use only unaccented letters, numbers, period and underscore.',
    dots: 'Do not use two periods in a row.',
    'dot-edge': 'Do not start or end with a period.',
  },
});

export function instagramErrorMessage(error, locale = 'es') {
  if (!error) return '';
  const copy = INSTAGRAM_ERROR_COPY[locale === 'en' ? 'en' : 'es'];
  return copy[error] || copy.chars;
}

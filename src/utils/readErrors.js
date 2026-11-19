// Clasificación conservadora de errores al LEER del servidor (supabase-js / PostgREST). Distingue lo que el servidor respondió de forma comprobable
// de lo que es un fallo temporal, y nunca convierte un error desconocido en una denegación.
//
//   DENIED    el servidor respondió que NO autoriza la lectura: la RPC de nutrición lanza GENESIS_NUTRITION_PROGRAM_FORBIDDEN (400, P0001) y, con una
//             sesión válida, 403 o `42501` (permiso insuficiente). La RPC usa el mismo código para atleta ajeno, coach no asignado, cuenta suspendida y
//             programa inexistente: el cliente NO puede (ni debe) distinguir el motivo.
//   SESSION   no hay sesión válida: 401 de PostgREST (PGRST301 firma o formato inválidos, PGRST302, PGRST303 JWT expirado, o 42501 sin sesión) y
//             GENESIS_NUTRITION_AUTH_REQUIRED (la RPC no ve usuario). No es una denegación de permisos: hay que volver a iniciar sesión.
//   TEMPORARY fallo que puede desaparecer solo: sin red (`fetch failed`, estado 0), 5xx, 408, 429, errores de conexión/recursos/tiempo de espera de
//             PostgreSQL (08*, 53*, 57*, 55P03, 40001, 40P01) y PGRST000-003.
//   UNKNOWN   todo lo demás (por ejemplo GENESIS_NUTRITION_DAY_TYPE_INVALID, un 400 distinto): no se afirma nada; la pantalla lo trata como «no se pudo
//             actualizar» y no como denegación.
//
// Cobertura: solo reconoce los códigos y textos listados arriba; fue contrastada con respuestas REALES de genesis-a25 (ver f5-read-errors.test.mjs) y con
// las respuestas documentadas de PostgREST, pero no pretende cubrir todos los errores posibles del servidor o de la red.
export const READ_ERROR = Object.freeze({ DENIED: 'DENIED', SESSION: 'SESSION', TEMPORARY: 'TEMPORARY', UNKNOWN: 'UNKNOWN' });

// Lleva el estado HTTP junto al error de supabase-js (el error en sí no lo trae).
export class ReadFailure extends Error {
  constructor(error, status) {
    super(error?.message || 'read failed');
    this.name = 'ReadFailure';
    this.original = error ?? null;
    this.status = Number.isInteger(status) ? status : null;
  }
}

export function classifyReadError(failure) {
  const wrapped = failure instanceof ReadFailure;
  const error = wrapped ? failure.original : failure;
  const rawStatus = wrapped ? failure.status : failure?.status;
  const status = Number.isInteger(rawStatus) ? rawStatus : null;
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
  const code = String(error?.code ?? '');

  if (/GENESIS_NUTRITION_PROGRAM_FORBIDDEN/.test(text)) return READ_ERROR.DENIED;
  if (/GENESIS_NUTRITION_AUTH_REQUIRED/.test(text)) return READ_ERROR.SESSION;
  if (status === 401 || /^PGRST30[123]$/.test(code)) return READ_ERROR.SESSION;
  if (status === 403 || code === '42501') return READ_ERROR.DENIED;
  if (status === 0 || status === 408 || status === 429 || (status !== null && status >= 500 && status < 600)) return READ_ERROR.TEMPORARY;
  if (/^(08|53|57)/.test(code) || ['55P03', '40001', '40P01'].includes(code) || /^PGRST00[0-3]$/.test(code)) return READ_ERROR.TEMPORARY;
  if (/fetch failed|failed to fetch|networkerror|network request failed|load failed|econn|etimedout|enotfound|socket hang up|timed? ?out/i.test(`${text} ${error?.name ?? ''}`)) return READ_ERROR.TEMPORARY;
  return READ_ERROR.UNKNOWN;
}

export const READ_ERROR_MESSAGES = Object.freeze({
  [READ_ERROR.DENIED]: 'El servidor no autoriza ahora esta lectura. Si crees que es un error, consulta con tu coach.',
  [READ_ERROR.SESSION]: 'Tu sesión expiró o ya no es válida. Vuelve a iniciar sesión para ver tu plan.',
  [READ_ERROR.TEMPORARY]: 'No pudimos cargar el plan nutricional. Intenta nuevamente.',
  [READ_ERROR.UNKNOWN]: 'No pudimos cargar el plan nutricional. Intenta nuevamente.',
});

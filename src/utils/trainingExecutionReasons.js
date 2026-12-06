// F5 · Contrato de ejecución auditado (f5-execution-1): motivos de sustitución u omisión y nota opcional.
// Los códigos son los que valida el servidor (private.genesis_f5_execution_params); las etiquetas son solo de interfaz.
export const F5_CONTRACT_REVISION = 'f5-execution-1';
export const EXECUTION_NOTE_MAX = 200;

export const EXECUTION_REASONS = Object.freeze([
  Object.freeze({ code: 'EQUIPMENT_UNAVAILABLE', es: 'Equipo no disponible', en: 'Equipment unavailable' }),
  Object.freeze({ code: 'PAIN_OR_DISCOMFORT', es: 'Dolor o molestia', en: 'Pain or discomfort' }),
  Object.freeze({ code: 'FATIGUE', es: 'Fatiga', en: 'Fatigue' }),
  Object.freeze({ code: 'TIME', es: 'Falta de tiempo', en: 'Not enough time' }),
  Object.freeze({ code: 'COACH_INSTRUCTION', es: 'Indicación del coach', en: 'Coach instruction' }),
  Object.freeze({ code: 'OTHER', es: 'Otro motivo', en: 'Other reason' }),
]);

export const EXECUTION_REASON_CODES = Object.freeze(EXECUTION_REASONS.map((reason) => reason.code));

export const isExecutionReason = (code) => EXECUTION_REASON_CODES.includes(code);

// Etiqueta de un motivo guardado. Un código desconocido se muestra tal cual (nunca se reinterpreta).
export const executionReasonLabel = (code, locale = 'es') => {
  const reason = EXECUTION_REASONS.find((entry) => entry.code === code);
  if (!reason) return code ? String(code) : '';
  return locale === 'en' ? reason.en : reason.es;
};

// Nota opcional: espacios colapsados, 1–200 caracteres, sin caracteres de control. Vacía = sin nota.
export const normalizeExecutionNote = (value) => {
  if (value === undefined || value === null) return null;
  const note = String(value).replace(/\s+/g, ' ').trim();
  return note === '' ? null : note;
};

export const isValidExecutionNote = (note) =>
  note === null ||
  (note.length <= EXECUTION_NOTE_MAX &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(note));

// Resultado real de una escritura con supabase-js. `update().eq().select('id')` devuelve { data, error }: una política
// RLS o un cambio de estado pueden dejar la escritura en 0 filas SIN error, y eso no es un guardado.
export const NO_ROWS = 'GENESIS_WRITE_NO_ROWS';

export class NoRowsError extends Error {
  constructor() {
    super(NO_ROWS);
    this.name = 'NoRowsError';
    this.code = NO_ROWS;
  }
}

export const isNoRows = (error) => error?.code === NO_ROWS;

// Lanza el error del servidor si lo hay, y NoRowsError si no se afectó exactamente una fila.
export function requireWrittenRow(result) {
  if (result?.error) throw result.error;
  if (!Array.isArray(result?.data) || result.data.length !== 1) throw new NoRowsError();
  return result.data[0];
}

// Errores de concurrencia de la base de datos. 40001 (serialización) y 40P01 (interbloqueo) abortan la transacción entera:
// no se aplicó nada. Aun así NO se repite sola ninguna escritura: el cliente no puede distinguir ese rechazo de una
// respuesta perdida tras un éxito, y la RPC de activación no es idempotente (el segundo intento daría
// GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS). Se informa con claridad y la persona decide tras recargar.
export const isSerializationFailure = (error) => error?.code === '40001' || error?.code === '40P01';
const textOf = (error) => [error?.message, error?.details, error?.hint].filter(Boolean).join(' ');
export const isIsolationUnsupported = (error) => /GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED/.test(textOf(error));
export const isOpenProgramExists = (error) => /GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS/.test(textOf(error));

export const SERIALIZATION_MESSAGE = 'La base de datos canceló la operación por un conflicto con otra operación simultánea. No se aplicó ningún cambio. Recarga la página para ver el estado actual y vuelve a intentarlo si hace falta; no se repite automáticamente.';
export const ISOLATION_MESSAGE = 'No se guardó nada: esta conexión no admite escribir el plan heredado de nutrición. Recarga la página; si persiste, avisa a soporte.';
export const OPEN_PROGRAM_MESSAGE = 'Este atleta ya tiene un programa abierto. Si acabas de activarlo, es posible que la activación anterior sí se haya aplicado: recarga la página para ver su estado antes de repetir.';

// Mensaje claro para los errores de concurrencia/aislamiento conocidos; null si el error es otro.
export const describeConcurrencyError = (error) => {
  if (isSerializationFailure(error)) return SERIALIZATION_MESSAGE;
  if (isIsolationUnsupported(error)) return ISOLATION_MESSAGE;
  return null;
};

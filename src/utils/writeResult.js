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

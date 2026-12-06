// Compuertas de compilación de Trainer Pro. Usan el mismo mecanismo de configuración del proyecto que el cliente de Supabase y las
// notificaciones push: variables `VITE_*` que Vite sustituye al COMPILAR (no se leen en tiempo de ejecución, nunca van en Git).
//
// VITE_TRAINER_PRO_V2_WRITE
//   Apagada por defecto. Solo el valor «true» (sin distinguir mayúsculas ni espacios) la enciende; cualquier otro valor o su
//   ausencia deja la escritura en el formato 1.
//   - apagada: Trainer Pro guarda en el formato 1 (sin omisiones, sin sustituciones y sin confirmación de «sin detalle»)
//   - encendida: habilita omisiones, «Omitir series restantes», sustituciones y finalizar sin detalle con confirmación, y guarda en el formato 2
//     con la revisión auditada de F5 (contract_revision f5-execution-1): motivo obligatorio al sustituir u omitir y ejercicio del catálogo opcional.
//   Encender la compuerta exige una base de datos con P-A, P-B, D4 y F5.1 (20261205010000) aplicadas (ver docs/GENESIS_F4_3_F4_4_COMPUERTA_V2.md
//   y docs/F5_CHECKPOINT.md). Sin F5.1 el servidor rechaza el guardado de forma explícita (CONTRACT_UNSUPPORTED o PERFORMANCE_INVALID) y no se guarda nada.
//   Los lectores (informe del coach y progresión) no dependen de la compuerta: leen v1, v2 y sustituciones en ambos modos.
export const TRAINER_PRO_V2_WRITE_VARIABLE = 'VITE_TRAINER_PRO_V2_WRITE';

export const parseBuildFlag = (value) =>
  typeof value === 'string' && value.trim().toLowerCase() === 'true';

export const isTrainerProV2WriteEnabled = (env = import.meta.env) =>
  parseBuildFlag(env?.[TRAINER_PRO_V2_WRITE_VARIABLE]);

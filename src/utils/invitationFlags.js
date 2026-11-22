// Compuerta de compilación de la invitación nominal de atletas (F1.4). Mismo mecanismo que `trainerProFlags`: variable `VITE_*`
// que Vite sustituye al COMPILAR (no se lee en tiempo de ejecución y nunca va en Git).
//
// VITE_COACH_ATHLETE_INVITATIONS
//   Apagada por defecto. Solo el valor «true» (sin distinguir mayúsculas ni espacios) la enciende.
//   - apagada: el panel del coach no ofrece «Invitar atleta» y el registro ignora el parámetro `?invite=`; el alta con los
//     códigos genéricos por plan funciona exactamente como antes.
//   - encendida: «Invitar atleta» (crear, consultar y revocar invitaciones propias) y precarga del código en el onboarding.
//   Encenderla exige una base de datos con la migración 20261130120000 aplicada (ver docs/GENESIS_F1_4_INVITACION_NOMINAL.md).
//   El servidor acepta códigos nominales con independencia de la compuerta (solo existen si un coach los creó).
import { parseBuildFlag } from './trainerProFlags';

export const COACH_ATHLETE_INVITATIONS_VARIABLE = 'VITE_COACH_ATHLETE_INVITATIONS';

export const isCoachAthleteInvitationsEnabled = (env = import.meta.env) =>
  parseBuildFlag(env?.[COACH_ATHLETE_INVITATIONS_VARIABLE]);

// El código nominal viaja en el enlace (`?invite=`). Se pasa por sessionStorage (solo esa pestaña) y se retira de la URL para que
// no quede en el historial ni en capturas; nunca se escribe en registros.
export const INVITE_STORAGE_KEY = 'genesis_athlete_invite';
export const INVITE_CODE_RE = /^[A-Za-z0-9-]{4,128}$/;

export const readInviteFromSearch = (search) => {
  const raw = new URLSearchParams(search || '').get('invite');
  return raw && INVITE_CODE_RE.test(raw.trim()) ? raw.trim().toUpperCase() : null;
};

export const stashInviteCode = (code, storage = globalThis.sessionStorage) => {
  try { if (code) storage?.setItem(INVITE_STORAGE_KEY, code); } catch { /* sin almacenamiento: el atleta puede pegar el código */ }
};
export const takeStashedInviteCode = (storage = globalThis.sessionStorage) => {
  try { return storage?.getItem(INVITE_STORAGE_KEY) || null; } catch { return null; }
};
export const clearStashedInviteCode = (storage = globalThis.sessionStorage) => {
  try { storage?.removeItem(INVITE_STORAGE_KEY); } catch { /* nada que limpiar */ }
};

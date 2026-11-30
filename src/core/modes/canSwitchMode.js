import { GENESIS_MODES } from './modeDefinitions';


/**
 * GENESIS OS
 * MODE ACCESS ENGINE
 *
 * IMPORTANTE:
 * El modo operacional NO modifica users_master.role.
 */

export function canSwitchMode({
  role,
  targetMode,
}) {

  /**
   * SUPER ADMIN
   *
   * Puede operar como:
   * - ADMIN
   * - COACH ELITE
   * - ATHLETE ELITE
   */

  if (role === 'SUPER_ADMIN') {
    return [
      GENESIS_MODES.ADMIN,
      GENESIS_MODES.COACH,
      GENESIS_MODES.ATHLETE,
    ].includes(targetMode);
  }


  /**
   * COACH
   */

  if (role === 'COACH') {
    // Un coach, incluso Élite, no cambia de identidad para probar la app.
    // La experiencia de atleta se utiliza con una cuenta ATHLETE separada,
    // vinculada al coach como cualquier otro atleta. Esto evita mezclar
    // expedientes, consentimientos, historial y responsabilidades comerciales.
    return targetMode === GENESIS_MODES.COACH;
  }


  /**
   * ATHLETE
   *
   * Puede permanecer únicamente
   * en su modo ATHLETE.
   */

  if (role === 'ATHLETE') {
    return targetMode === GENESIS_MODES.ATHLETE;
  }


  return false;
}

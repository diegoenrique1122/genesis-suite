// PUSH-ST · Resultado de la prueba de push de la propia cuenta (RPC genesis_request_push_self_test), sin dependencias.

// Traduce la respuesta de la RPC a { ok, code, deliveries }. PGRST202 = la función aún no existe en ese proyecto.
export const pushSelfTestOutcome = ({ data, error } = {}) => {
  if (error) {
    return { ok: false, code: error.code === 'PGRST202' ? 'PUSH_SELF_TEST_UNAVAILABLE' : 'PUSH_SELF_TEST_FAILED' };
  }
  if (data?.allowed === true && data?.code === 'QUEUED') {
    return { ok: true, code: 'QUEUED', deliveries: Number.isFinite(Number(data.deliveries)) ? Number(data.deliveries) : 0 };
  }
  return { ok: false, code: typeof data?.code === 'string' ? data.code : 'PUSH_SELF_TEST_FAILED' };
};

// Mensaje visible por código; `copy(es, en)` es el selector de idioma del componente.
export const pushSelfTestMessage = (code, copy) => ({
  QUEUED: copy(
    'Prueba en cola: debería llegar en menos de un minuto a tus dispositivos con Push activado.',
    'Test queued: it should reach your Push-enabled devices within a minute.'
  ),
  RATE_LIMITED: copy('Ya pediste una prueba hace poco. Espera 5 minutos.', 'You requested a test recently. Wait 5 minutes.'),
  NO_ACTIVE_SUBSCRIPTION: copy('Activa Push en este navegador antes de pedir una prueba.', 'Enable Push in this browser before requesting a test.'),
  ACCOUNT_NOT_ACTIVE: copy('Tu cuenta no está activa.', 'Your account is not active.'),
  AUTH_REQUIRED: copy('Inicia sesión de nuevo para pedir la prueba.', 'Sign in again to request the test.'),
  PUSH_SELF_TEST_UNAVAILABLE: copy('La prueba de avisos aún no está disponible.', 'Push tests are not available yet.'),
}[code] || copy('No se pudo enviar la prueba. Intenta de nuevo.', 'Could not send the test. Please retry.'));

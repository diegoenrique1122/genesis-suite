// PUSH-ST · Prueba de push de la propia cuenta: respuesta de la RPC, mensajes, destino en la app y en el service worker real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { notificationTarget } from '../../src/services/notificationTarget.js';
import { pushSelfTestMessage, pushSelfTestOutcome } from '../../src/utils/pushSelfTest.js';

const es = (a) => a;
const en = (_a, b) => b;

test('pushSelfTestOutcome: QUEUED con entregas, rechazos por código y fallos', () => {
  assert.deepEqual(pushSelfTestOutcome({ data: { allowed: true, code: 'QUEUED', deliveries: 2 } }), { ok: true, code: 'QUEUED', deliveries: 2 });
  assert.deepEqual(pushSelfTestOutcome({ data: { allowed: false, code: 'RATE_LIMITED' } }), { ok: false, code: 'RATE_LIMITED' });
  assert.deepEqual(pushSelfTestOutcome({ data: { allowed: false, code: 'NO_ACTIVE_SUBSCRIPTION' } }), { ok: false, code: 'NO_ACTIVE_SUBSCRIPTION' });
  assert.deepEqual(pushSelfTestOutcome({ error: { code: 'PGRST202' } }), { ok: false, code: 'PUSH_SELF_TEST_UNAVAILABLE' });
  assert.deepEqual(pushSelfTestOutcome({ error: { code: '42501' } }), { ok: false, code: 'PUSH_SELF_TEST_FAILED' });
  assert.deepEqual(pushSelfTestOutcome({ data: null }), { ok: false, code: 'PUSH_SELF_TEST_FAILED' });
  assert.deepEqual(pushSelfTestOutcome({ data: { allowed: true, code: 'OTRO' } }), { ok: false, code: 'OTRO' });
});

test('pushSelfTestMessage: texto propio en español e inglés para cada código y genérico para el resto', () => {
  for (const code of ['QUEUED', 'RATE_LIMITED', 'NO_ACTIVE_SUBSCRIPTION', 'ACCOUNT_NOT_ACTIVE', 'AUTH_REQUIRED', 'PUSH_SELF_TEST_UNAVAILABLE']) {
    assert.notEqual(pushSelfTestMessage(code, es), pushSelfTestMessage(code, en), code);
    assert.notEqual(pushSelfTestMessage(code, es), pushSelfTestMessage('X', es), code);
  }
  assert.match(pushSelfTestMessage('QUEUED', es), /menos de un minuto/);
  assert.equal(pushSelfTestMessage('X', en), 'Could not send the test. Please retry.');
  assert.doesNotMatch(pushSelfTestMessage('X', es), /PUSH_|RATE_|QUEUED/);
});

test('Destino en la app: PUSH_SELF_TEST sin recurso va al inicio de cada rol', () => {
  assert.equal(notificationTarget({ recipient_role: 'SUPER_ADMIN', type: 'PUSH_SELF_TEST' }), '/super-admin');
  assert.equal(notificationTarget({ recipient_role: 'COACH', type: 'PUSH_SELF_TEST' }), '/coach');
  assert.equal(notificationTarget({ recipient_role: 'ATHLETE', type: 'PUSH_SELF_TEST' }), '/client');
});

// Ejecuta public/genesis-sw.js en un contexto aislado con un `self` mínimo y captura notificación y apertura.
function loadServiceWorker() {
  const handlers = {};
  const shown = [];
  const opened = [];
  const self = {
    location: { origin: 'https://genesis-os.diegoenrique1122.workers.dev' },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: () => {},
    registration: { showNotification: (title, options) => { shown.push({ title, options }); return Promise.resolve(); } },
    clients: { claim: () => Promise.resolve(), matchAll: async () => [], openWindow: async (url) => { opened.push(url); } },
  };
  const context = vm.createContext({ self, URL, console });
  vm.runInContext(readFileSync(new URL('../../public/genesis-sw.js', import.meta.url), 'utf8'), context);
  return { handlers, shown, opened };
}

async function dispatch(handler, event) {
  let pending = Promise.resolve();
  handler({ ...event, waitUntil: (promise) => { pending = promise; } });
  await pending;
}

test('Service worker real: el aviso PUSH_SELF_TEST se muestra y su clic abre el inicio del rol en el mismo origen', async () => {
  for (const [role, path] of [['SUPER_ADMIN', '/super-admin'], ['COACH', '/coach/notifications'], ['ATHLETE', '/client']]) {
    const sw = loadServiceWorker();
    const payload = { title: 'Prueba de avisos', body: 'Aviso de prueba solicitado desde tu cuenta.', notification_type: 'PUSH_SELF_TEST',
      resource_type: null, resource_id: null, recipient_role: role, notification_id: 'n1', tag: 'n1' };
    await dispatch(sw.handlers.push, { data: { json: () => payload, text: () => JSON.stringify(payload) } });
    assert.equal(sw.shown.length, 1);
    assert.equal(sw.shown[0].title, 'Prueba de avisos');
    assert.equal(sw.shown[0].options.data.url, path, role);
    assert.equal(sw.shown[0].options.tag, 'n1');
    await dispatch(sw.handlers.notificationclick, { notification: { close: () => {}, data: sw.shown[0].options.data } });
    assert.deepEqual(sw.opened, [path], role);
  }
});

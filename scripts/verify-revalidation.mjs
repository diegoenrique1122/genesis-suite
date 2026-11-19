// Verificación sin navegador de la revalidación por consulta al servidor (src/utils/revalidation.js) y de su uso en las pantallas del atleta.
// Se simulan documento, ventana, reloj y temporizador: no hay red, base de datos ni espera real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REVALIDATE_MIN_INTERVAL_MS, REVALIDATE_PERIOD_MS, startRevalidation } from '../src/utils/revalidation.js';

function fakeTarget(extra = {}) {
  const listeners = new Map();
  return {
    ...extra,
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)); },
    fire(type) { (listeners.get(type) ?? []).forEach((fn) => fn()); },
    count(type) { return (listeners.get(type) ?? []).length; },
  };
}
function world(refresh) {
  const doc = fakeTarget({ visibilityState: 'visible' });
  const win = fakeTarget();
  const clock = { t: 1_000_000 };
  const timers = [];
  const calls = { n: 0 };
  const reval = startRevalidation({
    refresh: async () => { calls.n += 1; if (refresh) await refresh(); },
    doc, win, now: () => clock.t, setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; }, clearTimer: (timer) => { timer.cleared = true; },
  });
  return { doc, win, clock, timers, calls, reval };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

// 1. Alta y baja: tres oyentes y un temporizador; stop() los quita y es idempotente.
{
  const w = world();
  assert.deepEqual([w.doc.count('visibilitychange'), w.win.count('focus'), w.win.count('online'), w.timers.length], [1, 1, 1, 1]);
  assert.equal(w.timers[0].ms, REVALIDATE_PERIOD_MS);
  w.reval.stop(); w.reval.stop();
  assert.deepEqual([w.doc.count('visibilitychange'), w.win.count('focus'), w.win.count('online'), w.timers[0].cleared], [0, 0, 0, true], 'stop() quita todo');
  w.doc.fire('visibilitychange'); w.win.fire('focus'); w.win.fire('online'); w.timers[0].fn();
  await tick();
  assert.equal(w.calls.n, 0, 'después de stop() no se vuelve a leer');
  assert.equal(await w.reval.trigger({ force: true }), false, 'ni siquiera forzando');
  assert.equal(w.calls.n, 0);
}

// 2. Intervalo mínimo: volver enseguida no repite la lectura; pasado el intervalo, sí.
{
  const w = world();
  w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.calls.n, 0, 'dentro del intervalo mínimo no se vuelve a leer');
  w.clock.t += REVALIDATE_MIN_INTERVAL_MS + 1;
  w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.calls.n, 1, 'pasado el intervalo, volver a la pestaña lee una vez');
  w.doc.fire('visibilitychange'); w.win.fire('focus'); await tick();
  assert.equal(w.calls.n, 1, 'y no se repite de inmediato');
  w.clock.t += REVALIDATE_MIN_INTERVAL_MS + 1;
  w.win.fire('focus'); await tick();
  assert.equal(w.calls.n, 2, 'el foco de la ventana también revalida pasado el intervalo');
  w.reval.stop();
}

// 3. Pestaña oculta: nada se lee, tampoco con `online` ni con el temporizador.
{
  const w = world();
  w.clock.t += REVALIDATE_PERIOD_MS;
  w.doc.visibilityState = 'hidden';
  w.doc.fire('visibilitychange'); w.win.fire('focus'); w.win.fire('online'); w.timers[0].fn(); await tick();
  assert.equal(w.calls.n, 0, 'oculta: ninguna lectura');
  w.doc.visibilityState = 'visible';
  w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.calls.n, 1, 'al volver a ser visible lee');
  w.reval.stop();
}

// 4. `online` salta el intervalo mínimo (la red acaba de volver); el temporizador lo respeta.
{
  const w = world();
  w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 1, 'online fuerza la lectura aunque acabe de montarse');
  w.timers[0].fn(); await tick();
  assert.equal(w.calls.n, 1, 'el temporizador respeta el intervalo mínimo');
  w.clock.t += REVALIDATE_PERIOD_MS;
  w.timers[0].fn(); await tick();
  assert.equal(w.calls.n, 2, 'pasado el periodo, el temporizador lee con la pestaña visible');
  w.reval.stop();
}

// 5. Sin solapes: mientras una lectura sigue en vuelo no se inicia otra; al terminar se permite la siguiente.
{
  let release;
  const w = world(() => new Promise((resolve) => { release = resolve; }));
  w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 1);
  w.win.fire('online'); w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 1, 'una lectura en vuelo bloquea las demás');
  release(); await tick(); await tick();
  w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 2, 'terminada la anterior se vuelve a permitir');
  release();
  w.reval.stop();
}

// 6. Una lectura que lanza no rompe las siguientes ni produce un rechazo sin atender.
{
  let fail = true;
  const w = world(async () => { if (fail) throw new Error('red caída'); });
  w.win.fire('online'); await tick(); await tick();
  fail = false;
  w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 2, 'tras un fallo se sigue leyendo');
  w.reval.stop();
}

// 7. Estáticos: las pantallas usan la utilidad, la detienen al desmontar y no abren su propio temporizador ni Realtime para esto.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const plan = read('src/components/NutritionEffectivePlan.jsx');
const arq = read('src/pages/ElArquitecto.jsx');
assert.match(plan, /startRevalidation\(\{ refresh: \(\) => load\(\{ silent: true \}\) \}\)/, 'el plan efectivo revalida de forma silenciosa');
assert.match(plan, /return \(\) => \{\s+revalidation\.stop\(\);/, 'el plan efectivo detiene la revalidación al desmontar');
assert.doesNotMatch(plan, /setInterval|channel\(|postgres_changes/, 'el plan efectivo no abre temporizadores ni suscripciones propias');
assert.match(plan, /data-testid="nutrition-stale"/, 'avisa cuando la actualización falla');
assert.match(plan, /isForbidden\(loadError\)\) setResult\(null\)/, 'si el servidor deja de autorizar, se retira el plan');
assert.match(arq, /return \(\) => revalidation\.stop\(\);/, 'ElArquitecto detiene la revalidación de la puerta al desmontar');
assert.match(arq, /Boolean\(data\) !== available\) await fetchAthleteData\(\)/, 'solo se recarga si la puerta del plan versionado cambió');
console.log('verify-revalidation OK');

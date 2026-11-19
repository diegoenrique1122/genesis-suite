// Verificación sin navegador de la revalidación por consulta al servidor (src/utils/revalidation.js) y de su uso en las pantallas del atleta.
// Se simulan documento, ventana, reloj y temporizador: no hay red, base de datos ni espera real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REVALIDATE_MIN_INTERVAL_MS, REVALIDATE_PERIOD_MS, startRevalidation } from '../src/utils/revalidation.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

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
  const delays = [];
  const calls = { n: 0 };
  const reval = startRevalidation({
    refresh: async () => { calls.n += 1; if (refresh) await refresh(); },
    doc, win, now: () => clock.t, setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; }, clearTimer: (timer) => { timer.cleared = true; },
    setDelay: (fn, ms) => { const d = { fn, ms, cleared: false, fired: false }; delays.push(d); return d; }, clearDelay: (d) => { d.cleared = true; },
  });
  const live = () => delays.filter((d) => !d.cleared && !d.fired);
  // Dispara el intento programado más reciente que siga vivo, como lo haría el temporizador del navegador.
  const fireDelay = async () => { const d = live().at(-1); if (!d) return false; d.fired = true; d.fn(); await tick(); await tick(); return true; };
  return { doc, win, clock, timers, delays, live, fireDelay, calls, reval };
}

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

// 6b. Un evento dentro del intervalo mínimo NO se pierde: se programa UN solo intento posterior, que lee cuando se cumple el intervalo.
{
  const w = world();
  w.clock.t += 5_000; // 5 s después del montaje (el intervalo mínimo es de 20 s)
  w.doc.fire('visibilitychange'); w.win.fire('focus'); w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.calls.n, 0, 'dentro del intervalo no se lee de inmediato');
  assert.equal(w.live().length, 1, 'varios eventos programan un solo intento posterior');
  assert.equal(w.live()[0].ms, REVALIDATE_MIN_INTERVAL_MS - 5_000, 'el intento se programa para cuando se cumpla el intervalo desde la última lectura');
  w.clock.t += REVALIDATE_MIN_INTERVAL_MS - 5_000;
  assert.equal(await w.fireDelay(), true);
  assert.equal(w.calls.n, 1, 'el intento posterior lee exactamente una vez');
  assert.equal(w.live().length, 0, 'y no deja más intentos programados (acotado)');
  await w.fireDelay();
  assert.equal(w.calls.n, 1, 'sin nuevos eventos no hay nuevas lecturas');
  w.reval.stop();
}

// 6c. Pestaña oculta: un intento programado que se dispara oculto se descarta; al volver a verla, el evento revalida.
{
  const w = world();
  w.clock.t += 2_000;
  w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.live().length, 1);
  w.doc.visibilityState = 'hidden';
  w.clock.t += REVALIDATE_MIN_INTERVAL_MS;
  await w.fireDelay();
  assert.equal(w.calls.n, 0, 'oculta: el intento programado no lee');
  assert.equal(w.live().length, 0, 'ni reprograma nada mientras está oculta');
  w.win.fire('focus'); w.timers[0].fn(); await tick();
  assert.equal(w.calls.n, 0, 'oculta: sin actividad');
  w.doc.visibilityState = 'visible';
  w.doc.fire('visibilitychange'); await tick();
  assert.equal(w.calls.n, 1, 'al volver a ser visible y pasado el intervalo, lee');
  w.reval.stop();
}

// 6d. Un evento durante una lectura en curso: sin solape y con UN intento posterior al terminar.
{
  let release;
  const w = world(() => new Promise((resolve) => { release = resolve; }));
  w.win.fire('online'); await tick();
  assert.equal(w.calls.n, 1);
  w.clock.t += 3_000;
  w.doc.fire('visibilitychange'); w.win.fire('focus'); await tick();
  assert.equal(w.calls.n, 1, 'sin solape mientras hay una lectura en curso');
  assert.equal(w.live().length, 0, 'no se programa nada hasta que termine la lectura en curso');
  release(); await tick(); await tick();
  assert.equal(w.live().length, 1, 'al terminar se programa UN intento posterior');
  w.clock.t += REVALIDATE_MIN_INTERVAL_MS;
  await w.fireDelay();
  assert.equal(w.calls.n, 2, 'el intento posterior lee una vez');
  release();
  assert.equal(w.live().length, 0);
  w.reval.stop();
}

// 6e. `online` cancela el intento programado (ya lee); stop() lo cancela y un disparo tardío no hace nada.
{
  const w = world();
  w.clock.t += 1_000;
  w.doc.fire('visibilitychange'); await tick();
  const d = w.live()[0];
  w.win.fire('online'); await tick();
  assert.equal(d.cleared, true, 'online cancela el intento programado');
  assert.equal(w.calls.n, 1);
  w.clock.t += 1_000;
  w.doc.fire('visibilitychange'); await tick();
  const d2 = w.live()[0];
  assert.ok(d2, 'se vuelve a programar uno nuevo');
  w.reval.stop();
  assert.equal(d2.cleared, true, 'stop() cancela el intento programado');
  d2.fired = true; d2.fn(); await tick();
  assert.equal(w.calls.n, 1, 'un disparo tardío tras stop() no lee');
}

// 7. Estáticos: las pantallas usan la utilidad, la detienen al desmontar y no abren su propio temporizador ni Realtime para esto.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const plan = read('src/components/NutritionEffectivePlan.jsx');
const arq = read('src/pages/ElArquitecto.jsx');
assert.match(plan, /startRevalidation\(\{ refresh: \(\) => load\(\{ silent: true \}\) \}\)/, 'el plan efectivo revalida de forma silenciosa');
assert.match(plan, /return \(\) => \{\s+revalidation\.stop\(\);/, 'el plan efectivo detiene la revalidación al desmontar');
assert.doesNotMatch(plan, /setInterval|setTimeout|channel\(|postgres_changes/, 'el plan efectivo no abre temporizadores ni suscripciones propias');
assert.match(plan, /data-testid="nutrition-stale"/, 'avisa cuando la actualización falla');
assert.match(plan, /kind === READ_ERROR\.DENIED \|\| kind === READ_ERROR\.SESSION\) \{\s+setResult\(null\)/, 'si el servidor deja de autorizar o la sesión no es válida, se retira el plan (ver verify-read-errors)');
assert.match(arq, /return \(\) => revalidation\.stop\(\);/, 'ElArquitecto detiene la revalidación de la puerta al desmontar');
assert.match(arq, /Boolean\(data\) !== available\) \{[\s\S]*?await fetchAthleteData\(\);/, 'solo se recarga si la puerta del plan versionado cambió');
console.log('verify-revalidation OK');

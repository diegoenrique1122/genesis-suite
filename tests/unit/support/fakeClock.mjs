// Reloj y temporizadores falsos para las pruebas de F7.2b (inactividad, limitador y almacén de sesión).
export function fakeClock(start = 1_700_000_000_000) {
  let now = start;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer(callback, ms) {
      seq += 1;
      timers.set(seq, { at: now + Math.max(0, ms), callback });
      return seq;
    },
    clearTimer(id) { timers.delete(id); },
    /** Avanza disparando los temporizadores en orden. */
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const entry of timers) if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) next = entry;
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].callback();
      }
      now = target;
    },
    /** Suspensión del equipo: pasa el tiempo sin que se disparen los temporizadores. */
    jump(ms) { now += ms; },
    get pending() { return timers.size; },
  };
}

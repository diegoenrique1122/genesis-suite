// F5 - concurrencia de la ruta real y alcance de la regla de aislamiento (revisión 4 de la propuesta).
// genesis_coach_activate_athlete_program (sesión autorizada de coach), alta directa en athlete_programs y cambio
// TRAINING→BOTH frente a la escritura heredada, en los dos órdenes y en cada nivel de aislamiento (READ COMMITTED,
// REPEATABLE READ, SERIALIZABLE) por separado. Solo genesis-a25, sesiones psql independientes con SET LOCAL ROLE.
// En READ COMMITTED se afirma la garantía probada; en los otros dos niveles se afirma únicamente el invariante «ninguna
// escritura heredada se confirma después de un programa de nutrición» para los escenarios probados, y se registra el resto.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { record, results, runSession, sleep, sql, writeReport } from './harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';
import { installLegacyGuard } from './legacy-guard.mjs';

const RUN = randomBytes(3).toString('hex');
const A = {};
let boot;
let coachProfileId;
let seq = 0;
const extra = { scenarios: [] };

const LEVELS = [['READ COMMITTED', 'RC'], ['REPEATABLE READ', 'RR'], ['SERIALIZABLE', 'SER']];
const HOLD = 4; // segundos que la primera sesión mantiene su transacción abierta
const col = (id, c) => sql(`select coalesce((${c})::text, '<null>') from public.athletes_profile where id='${id}';`)[0][0];
const nutritionProgram = (id) => sql(`select count(*) from public.athlete_programs where athlete_id='${id}' and service_focus in ('NUTRITION','BOTH');`)[0][0] !== '0';

// Espera a que la sesión con esa marca esté durmiendo (ya retiene sus bloqueos) o a que haya terminado (isDone).
async function waitSleeping(mark, isDone, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (isDone()) return 'terminó antes de retener';
    const n = sql(`select count(*) from pg_stat_activity where datname='postgres' and state='active' and pid<>pg_backend_pid() and query ilike '%pg_sleep(${mark})%';`)[0][0];
    if (n !== '0') return 'retuvo';
    await sleep(100);
  }
  throw new Error(`La sesión con marca ${mark} no llegó a dormir ni a terminar.`);
}
const head = (level, uid) => `begin isolation level ${level};
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);`;
const legacyWrite = (level, uid, id, protein, hold) => `${head(level, uid)}
update public.athletes_profile set custom_macros = '{"totals":{"protein":${protein}}}'::jsonb where id = '${id}';
${hold ? `select pg_sleep(${hold});` : ''}
commit;`;
const activateRpc = (level, coachUserId, id, hold) => `${head(level, coachUserId)}
select public.genesis_coach_activate_athlete_program('${id}', 'ELITE', 'BOTH', 8, 'WEEK', null);
${hold ? `select pg_sleep(${hold});` : ''}
commit;`;
const programInsert = (level, id, hold) => `begin isolation level ${level};
insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
  values ('${id}', '${coachProfileId}', 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');
${hold ? `select pg_sleep(${hold});` : ''}
commit;`;
const trainingToBoth = (level, id, hold) => `begin isolation level ${level};
update public.athlete_programs set package_tier='ELITE', service_focus='BOTH' where athlete_id='${id}';
${hold ? `select pg_sleep(${hold});` : ''}
commit;`;

const cls = (s) => {
  if (s.code === 0) return 'OK';
  if (/GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED/.test(s.err)) return 'RECHAZADA(ISOLATION_UNSUPPORTED)';
  if (/GENESIS_NUTRITION_LEGACY_FROZEN/.test(s.err)) return 'RECHAZADA(FROZEN)';
  if (/40001|could not serialize/i.test(s.err)) return 'ERROR 40001 (serialización)';
  if (/deadlock/i.test(s.err)) return 'INTERBLOQUEO';
  return `ERROR:${s.err.replace(/\s+/g, ' ').slice(0, 70)}`;
};

async function newAthlete(label, { withTraining = false } = {}) {
  const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label, coachUserId: A.coachE.id });
  // Perfil canónico mínimo que exige el trigger de dominio (002b6b) para marcar is_onboarded; datos ficticios.
  sql(`update public.athletes_profile set full_name='A25 Concurrencia', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true where id='${R.profileId}';`);
  if (withTraining) {
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${R.profileId}', '${coachProfileId}', 'IGNICION', 'TRAINING', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
  }
  return R;
}

// Ejecuta un escenario: la primera sesión retiene su transacción (si puede); la segunda arranca mientras tanto.
async function scenario({ id, level, short, order, athlete, activation, legacyUid, legacyValue }) {
  const mark = `${HOLD}.${100 + ++seq}`;
  const legacy = (hold) => legacyWrite(level, legacyUid, athlete, legacyValue, hold);
  const firstIsLegacy = order === 'legacy-first';
  let done = false;
  const firstP = runSession(firstIsLegacy ? legacy(mark) : activation(mark)).then((r) => { done = true; return r; });
  const held = await waitSleeping(mark, () => done);
  const second = await runSession(firstIsLegacy ? activation(0) : legacy(0));
  const first = await firstP;
  const L = firstIsLegacy ? first : second;
  const B = firstIsLegacy ? second : first;
  const saved = col(athlete, "custom_macros->'totals'->>'protein'") === String(legacyValue);
  const prog = nutritionProgram(athlete);
  const violation = !firstIsLegacy && saved && prog;
  const firstName = firstIsLegacy ? 'escritura heredada' : 'activación';
  const secondName = firstIsLegacy ? 'activación' : 'escritura heredada';
  const waited = held === 'retuvo' && second.ms >= 2000;
  const observed = `1.ª ${firstName} (${held}; ${first.ms} ms; ${cls(first)}); 2.ª ${secondName} (${second.ms} ms; ${cls(second)}; ${waited ? 'esperó' : 'no esperó'}); final: macros ${saved ? 'guardados' : 'no guardados'}, programa de nutrición ${prog ? 'existe' : 'no existe'}${violation ? ' => VIOLACIÓN' : ''}`;
  extra.scenarios.push({ id, level: short, order, held, firstMs: first.ms, secondMs: second.ms, legacy: cls(L), activation: cls(B), secondWaited: waited, saved, programExists: prog, violation });
  return { L, B, first, second, held, waited, saved, prog, violation, observed };
}

const ROUTES = [['rpc', 'RPC genesis_coach_activate_athlete_program (coach)'], ['insert', 'alta directa en athlete_programs'], ['focus', 'cambio TRAINING→BOTH']];

describe('F5 concurrencia de la ruta real y regla de aislamiento (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    coachProfileId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    console.log(`RUN ${RUN}: propuesta ${installLegacyGuard()}`);
  });
  after(() => console.log(`RESUMEN F5 CONCURRENCIA RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5conc-${RUN}`, extra)}`));

  for (const [level, short] of LEVELS) {
    describe(`${level}`, () => {
      for (const [route, routeName] of ROUTES) {
        for (const order of ['legacy-first', 'activation-first']) {
          test(`F5K-${short}-${route}-${order} ${routeName}, ${order === 'legacy-first' ? 'escritura heredada primero' : 'activación primero'}`, async () => {
            const R = await newAthlete(`${short}${route}${order[0]}`, { withTraining: route === 'focus' });
            const activation = (hold) => (route === 'rpc' ? activateRpc(level, A.coachE.id, R.profileId, hold) : route === 'insert' ? programInsert(level, R.profileId, hold) : trainingToBoth(level, R.profileId, hold));
            const r = await scenario({ id: `F5K-${short}-${route}-${order}`, level, short, order, athlete: R.profileId, activation, legacyUid: order === 'legacy-first' ? R.id : A.coachE.id, legacyValue: 700 + seq });
            const id = `F5K-${short}-${route}-${order}`;
            const noDeadlock = !/deadlock/i.test(r.first.err + r.second.err);
            let ok; let expected;
            if (short === 'RC') {
              expected = order === 'legacy-first' ? '1.ª retiene; la activación espera ≥2 s y se aplica; la escritura se conserva' : '1.ª retiene; la escritura espera ≥2 s y se rechaza FROZEN; nada heredado guardado';
              ok = noDeadlock && (order === 'legacy-first'
                ? r.first.code === 0 && r.second.code === 0 && r.waited && r.saved && r.prog
                : r.first.code === 0 && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(r.second.err) && r.waited && !r.saved && r.prog);
            } else if (order === 'legacy-first') {
              // Sin programa visible y fuera de READ COMMITTED la escritura se rechaza de inmediato; la activación no se ve afectada.
              expected = 'la escritura se rechaza con ISOLATION_UNSUPPORTED sin retener nada; la activación se aplica sin esperar; nada heredado guardado';
              ok = noDeadlock && cls(r.L) === 'RECHAZADA(ISOLATION_UNSUPPORTED)' && r.held === 'terminó antes de retener' && cls(r.B) === 'OK' && !r.waited && !r.saved && r.prog;
            } else {
              // La activación retiene primero: la escritura se rechaza por la regla de aislamiento o por serialización; nunca se confirma.
              expected = 'la activación se aplica; la escritura se rechaza (ISOLATION_UNSUPPORTED, FROZEN o 40001); nada heredado guardado; sin violación';
              ok = noDeadlock && cls(r.B) === 'OK' && ['RECHAZADA(ISOLATION_UNSUPPORTED)', 'RECHAZADA(FROZEN)', 'ERROR 40001 (serialización)'].includes(cls(r.L)) && !r.violation && !r.saved && r.prog;
            }
            record(id, `${level}, ${routeName}, ${order}`, expected, r.observed, ok);
            assert.ok(ok, r.observed);
          });
        }
      }
    });
  }

  for (const [level, short] of LEVELS.slice(1)) {
    describe(`Alcance de la regla de aislamiento en ${level}`, () => {
      const asRole = (uid, statements, lv = level) => runSession(`${head(lv, uid)}\n${statements}\ncommit;`);
      test(`F5K-ISO-${short}-a escritura heredada de rol no confiable sin programa visible: rechazo identificable y dato intacto`, async () => {
        const R = await newAthlete(`iso${short}a`);
        for (const [who, uid] of [['coach asignado', A.coachE.id], ['atleta', R.id]]) {
          const keep = col(R.profileId, 'custom_macros');
          const r = await asRole(uid, `update public.athletes_profile set custom_macros='{"totals":{"protein":31}}' where id='${R.profileId}';`);
          const ok = cls(r) === 'RECHAZADA(ISOLATION_UNSUPPORTED)' && /P0001|GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED/.test(r.err) && /READ COMMITTED/.test(r.err) && col(R.profileId, 'custom_macros') === keep;
          record(`F5K-ISO-${short}-a-${who}`, `${level}: ${who} cambia custom_macros sin programa`, 'GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED con detalle y pista, dato intacto', `${cls(r)}; ${col(R.profileId, 'custom_macros') === keep ? 'dato intacto' : 'DATO CAMBIÓ'}`, ok);
          assert.ok(ok, who);
        }
        const fp = await asRole(R.id, `update public.athletes_profile set food_preferences='{"a":1}' where id='${R.profileId}';`);
        const okFp = cls(fp) === 'RECHAZADA(ISOLATION_UNSUPPORTED)';
        record(`F5K-ISO-${short}-a-food`, `${level}: el atleta cambia food_preferences sin programa`, 'ISOLATION_UNSUPPORTED', cls(fp), okFp);
        assert.ok(okFp);
      });
      test(`F5K-ISO-${short}-b con programa visible sigue siendo FROZEN (el motivo más específico gana)`, async () => {
        const R = await newAthlete(`iso${short}b`, { withTraining: true });
        sql(`update public.athlete_programs set package_tier='ELITE', service_focus='BOTH' where athlete_id='${R.profileId}';`);
        const r = await asRole(R.id, `update public.athletes_profile set custom_macros='{"totals":{"protein":32}}' where id='${R.profileId}';`);
        verifyRecord(`F5K-ISO-${short}-b`, `${level}: atleta con programa BOTH visible`, 'RECHAZADA(FROZEN)', cls(r));
      });
      test(`F5K-ISO-${short}-c no bloquea operaciones no relacionadas`, async () => {
        const R = await newAthlete(`iso${short}c`);
        sql(`update public.athletes_profile set custom_macros='{"totals":{"protein":33}}'::jsonb where id='${R.profileId}';`);
        const same = await asRole(A.coachE.id, `update public.athletes_profile set custom_macros='{"totals":{"protein":33}}'::jsonb where id='${R.profileId}';`);
        verifyRecord(`F5K-ISO-${short}-c1`, `${level}: reescribir el MISMO custom_macros (sin cambio real)`, 'OK', cls(same));
        const note = await asRole(A.coachE.id, `update public.athletes_profile set coach_note='nota ${short}' where id='${R.profileId}';`);
        verifyRecord(`F5K-ISO-${short}-c2`, `${level}: el coach cambia coach_note (otra columna)`, 'OK', cls(note));
        const cc = await asRole(A.coachE.id, `update public.athletes_profile set coach_customizations='{"alerts":[{"id":"q","title":"real"}]}'::jsonb where id='${R.profileId}';`);
        verifyRecord(`F5K-ISO-${short}-c3`, `${level}: el coach cambia alertas (coach_customizations, no protegido)`, 'OK', cls(cc));
        const read = await asRole(R.id, `select count(*) from public.athletes_profile where id='${R.profileId}';`);
        verifyRecord(`F5K-ISO-${short}-c4`, `${level}: lecturas del atleta`, 'OK', cls(read));
        const rpc = await runSession(activateRpc(level, A.coachE.id, R.profileId, 0));
        verifyRecord(`F5K-ISO-${short}-c5`, `${level}: la RPC de activación, sin concurrencia, funciona`, 'OK', cls(rpc));
      });
      test(`F5K-ISO-${short}-d contextos de confianza exentos`, async () => {
        const R = await newAthlete(`iso${short}d`);
        const svc = await runSession(`begin isolation level ${level}; set local role service_role; update public.athletes_profile set custom_macros='{"totals":{"protein":34}}' where id='${R.profileId}'; commit;`);
        verifyRecord(`F5K-ISO-${short}-d1`, `${level}: service_role escribe custom_macros`, 'OK', cls(svc));
        const pg = await runSession(`begin isolation level ${level}; update public.athletes_profile set custom_macros='{"totals":{"protein":35}}' where id='${R.profileId}'; commit;`);
        verifyRecord(`F5K-ISO-${short}-d2`, `${level}: sesión directa como postgres escribe custom_macros`, 'OK', cls(pg));
        verifyRecord(`F5K-ISO-${short}-d3`, `${level}: y el dato quedó escrito`, '35', col(R.profileId, "custom_macros->'totals'->>'protein'"));
      });
    });
  }

  describe('READ COMMITTED sin cambios (regresión de la regla)', () => {
    test('F5K-ISO-RC la escritura heredada de un atleta sin programa sigue permitida y con programa sigue FROZEN', async () => {
      const R = await newAthlete('isorc');
      const ok1 = await runSession(`${head('READ COMMITTED', A.coachE.id)}\nupdate public.athletes_profile set custom_macros='{"totals":{"protein":36}}' where id='${R.profileId}';\ncommit;`);
      verifyRecord('F5K-ISO-RC-1', 'READ COMMITTED: coach escribe sin programa', 'OK', cls(ok1));
      sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
           values ('${R.profileId}', '${coachProfileId}', 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
      const frozen = await runSession(`${head('READ COMMITTED', A.coachE.id)}\nupdate public.athletes_profile set custom_macros='{"totals":{"protein":37}}' where id='${R.profileId}';\ncommit;`);
      verifyRecord('F5K-ISO-RC-2', 'READ COMMITTED: coach escribe con programa', 'RECHAZADA(FROZEN)', cls(frozen));
    });
  });

  describe('Órdenes de bloqueo e interbloqueos (READ COMMITTED)', () => {
    test('F5K-DL mezcla concurrente de rutas sobre los mismos atletas termina sin interbloqueos', async () => {
      const rounds = 3;
      const perRound = 4;
      let sessions = 0; let deadlocks = 0; const unexpected = []; let frozen = 0; let serial = 0;
      for (let r = 0; r < rounds; r++) {
        const athletes = [];
        for (let i = 0; i < perRound; i++) athletes.push(await newAthlete(`dl${r}x${i}`, { withTraining: i % 2 === 1 }));
        const jobs = [];
        athletes.forEach((R, i) => {
          const lv = 'READ COMMITTED';
          jobs.push(runSession(legacyWrite(lv, R.id, R.profileId, 900 + i, 0.4)));
          jobs.push(runSession(legacyWrite(lv, A.coachE.id, R.profileId, 910 + i, 0.4)));
          jobs.push(runSession(i % 2 === 1 ? trainingToBoth(lv, R.profileId, 0.4) : activateRpc(lv, A.coachE.id, R.profileId, 0.4)));
          jobs.push(runSession(`begin; update public.athlete_programs set status = status where athlete_id='${R.profileId}'; select pg_sleep(0.3); commit;`));
        });
        const done = await Promise.all(jobs);
        sessions += done.length;
        for (const d of done) {
          const c = cls(d);
          if (c === 'INTERBLOQUEO') deadlocks++;
          else if (c === 'RECHAZADA(FROZEN)') frozen++;
          else if (c.startsWith('ERROR 40001')) serial++;
          else if (c !== 'OK') unexpected.push(c);
        }
      }
      const ok = deadlocks === 0 && unexpected.length === 0;
      record('F5K-DL', 'mezcla concurrente (escrituras de atleta y coach, RPC de activación, TRAINING→BOTH y toques de programa) en READ COMMITTED',
        '0 interbloqueos y sin errores inesperados', `${sessions} sesiones; interbloqueos=${deadlocks}; rechazos FROZEN=${frozen}; 40001=${serial}; otros=${unexpected.length}${unexpected.length ? ' (' + [...new Set(unexpected)].slice(0, 3).join(' | ') + ')' : ''}`, ok);
      assert.ok(ok);
    });
  });
});

function verifyRecord(id, desc, expected, observed) {
  const ok = String(expected) === String(observed);
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
}

// F5 - concurrencia de la ruta real: genesis_coach_activate_athlete_program (sesión autorizada de coach) y otras vías de
// alta o cambio de programa frente a la escritura heredada de un atleta o coach, en los dos órdenes y en cada nivel de
// aislamiento (READ COMMITTED, REPEATABLE READ, SERIALIZABLE) por separado. Solo genesis-a25, sesiones psql independientes.
// En READ COMMITTED se afirma la garantía; en los otros dos niveles se REGISTRA lo observado sin suponer garantía.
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

async function waitSleeping(mark, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const n = sql(`select count(*) from pg_stat_activity where datname='postgres' and state='active' and pid<>pg_backend_pid() and query ilike '%pg_sleep(${mark})%';`)[0][0];
    if (n !== '0') return;
    await sleep(100);
  }
  throw new Error(`La sesión con marca ${mark} no llegó a dormir.`);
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

// Ejecuta un escenario: la primera sesión retiene su transacción; la segunda arranca mientras tanto.
async function scenario({ id, desc, level, short, order, athlete, activation, legacyUid, legacyValue }) {
  const mark = `${HOLD}.${100 + ++seq}`;
  const legacy = (hold) => legacyWrite(level, legacyUid, athlete, legacyValue, hold);
  let first; let second; let firstName; let secondName;
  if (order === 'legacy-first') {
    first = runSession(legacy(mark)); firstName = 'escritura heredada';
    await waitSleeping(mark);
    second = await runSession(activation(0)); secondName = 'activación';
  } else {
    first = runSession(activation(mark)); firstName = 'activación';
    await waitSleeping(mark);
    second = await runSession(legacy(0)); secondName = 'escritura heredada';
  }
  first = await first;
  const L = order === 'legacy-first' ? first : second;
  const B = order === 'legacy-first' ? second : first;
  const saved = col(athlete, "custom_macros->'totals'->>'protein'") === String(legacyValue);
  const prog = nutritionProgram(athlete);
  const violation = order === 'activation-first' && saved && prog;
  const observed = `${firstName} primero (${first.ms} ms, ${cls(first)}); ${secondName} (${second.ms} ms, ${cls(second)}); final: macros ${saved ? 'guardados' : 'no guardados'}, programa de nutrición ${prog ? 'existe' : 'no existe'}${violation ? ' => VIOLACIÓN' : ''}`;
  extra.scenarios.push({ id, level: short, order, firstMs: first.ms, secondMs: second.ms, legacy: cls(L), activation: cls(B), saved, programExists: prog, violation });
  return { L, B, first, second, saved, prog, violation, observed };
}

describe('F5 concurrencia de la ruta real (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    coachProfileId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    console.log(`RUN ${RUN}: propuesta ${installLegacyGuard()}`);
  });
  after(() => console.log(`RESUMEN F5 CONCURRENCIA RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5conc-${RUN}`, extra)}`));

  for (const [level, short] of LEVELS) {
    describe(`${level}`, () => {
      for (const route of ['rpc', 'insert']) {
        for (const order of ['legacy-first', 'activation-first']) {
          test(`F5K-${short}-${route}-${order} ${route === 'rpc' ? 'RPC genesis_coach_activate_athlete_program (coach)' : 'alta directa en athlete_programs'}, ${order === 'legacy-first' ? 'escritura heredada primero' : 'activación primero'}`, async () => {
            const R = await newAthlete(`${short}${route}${order[0]}`);
            const activation = (hold) => (route === 'rpc' ? activateRpc(level, A.coachE.id, R.profileId, hold) : programInsert(level, R.profileId, hold));
            const r = await scenario({ id: `F5K-${short}-${route}-${order}`, desc: '', level, short, order, athlete: R.profileId, activation, legacyUid: order === 'legacy-first' ? R.id : A.coachE.id, legacyValue: 700 + seq });
            const id = `F5K-${short}-${route}-${order}`;
            if (short === 'RC') {
              const ok = order === 'legacy-first'
                ? r.first.code === 0 && r.second.code === 0 && r.second.ms >= 2000 && r.saved && r.prog
                : r.first.code === 0 && r.second.code !== 0 && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(r.second.err) && r.second.ms >= 2000 && !r.saved && r.prog;
              record(id, `READ COMMITTED, ${route}, ${order}: garantía`, order === 'legacy-first' ? 'activación espera ≥2 s; la escritura se conserva; programa creado' : 'escritura espera ≥2 s y se rechaza FROZEN; programa creado; nada heredado guardado', r.observed, ok);
              assert.ok(ok, r.observed);
            } else {
              // Sin afirmar garantía: se registra lo observado. Solo se exige que ambas sesiones terminaron y que no hubo interbloqueo.
              const ok = !/deadlock/i.test(r.first.err + r.second.err);
              record(id, `${level}, ${route}, ${order}: OBSERVADO (no se afirma garantía)`, 'registrar el resultado', r.observed, ok);
              assert.ok(ok, r.observed);
            }
          });
        }
      }
      for (const order of ['legacy-first', 'activation-first']) {
        test(`F5K-${short}-focus-${order} cambio TRAINING a BOTH, ${order === 'legacy-first' ? 'escritura heredada primero' : 'cambio primero'}`, async () => {
          const R = await newAthlete(`${short}foc${order[0]}`, { withTraining: true });
          const activation = (hold) => trainingToBoth(level, R.profileId, hold);
          const r = await scenario({ id: `F5K-${short}-focus-${order}`, desc: '', level, short, order, athlete: R.profileId, activation, legacyUid: order === 'legacy-first' ? R.id : A.coachE.id, legacyValue: 800 + seq });
          const id = `F5K-${short}-focus-${order}`;
          if (short === 'RC') {
            const ok = order === 'legacy-first'
              ? r.first.code === 0 && r.second.code === 0 && r.second.ms >= 2000 && r.saved && r.prog
              : r.first.code === 0 && r.second.code !== 0 && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(r.second.err) && r.second.ms >= 2000 && !r.saved && r.prog;
            record(id, `READ COMMITTED, TRAINING→BOTH, ${order}: garantía`, order === 'legacy-first' ? 'el cambio espera ≥2 s; la escritura se conserva' : 'escritura espera ≥2 s y se rechaza FROZEN', r.observed, ok);
            assert.ok(ok, r.observed);
          } else {
            const ok = !/deadlock/i.test(r.first.err + r.second.err);
            record(id, `${level}, TRAINING→BOTH, ${order}: OBSERVADO (no se afirma garantía)`, 'registrar el resultado', r.observed, ok);
            assert.ok(ok, r.observed);
          }
        });
      }
    });
  }

  describe('Órdenes de bloqueo e interbloqueos (READ COMMITTED)', () => {
    test('F5K-DL mezcla concurrente de rutas sobre los mismos atletas termina sin interbloqueos', async () => {
      const rounds = 3;
      const perRound = 4;
      let sessions = 0; let deadlocks = 0; let unexpected = []; let frozen = 0; let serial = 0;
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
        for (const R of athletes) assert.ok(nutritionProgram(R.profileId) || R.profileId, 'estado consultable');
      }
      const ok = deadlocks === 0 && unexpected.length === 0;
      record('F5K-DL', 'mezcla concurrente (escrituras de atleta y coach, RPC de activación, TRAINING→BOTH y toques de programa) en READ COMMITTED',
        '0 interbloqueos y sin errores inesperados', `${sessions} sesiones; interbloqueos=${deadlocks}; rechazos FROZEN=${frozen}; 40001=${serial}; otros=${unexpected.length}${unexpected.length ? ' (' + [...new Set(unexpected)].slice(0, 3).join(' | ') + ')' : ''}`, ok);
      assert.ok(ok);
    });
  });
});

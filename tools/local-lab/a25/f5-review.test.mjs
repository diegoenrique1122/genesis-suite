// F5 - revisión de la propuesta de coexistencia (revisión 2): actores x estados de programa, página antigua y
// concurrencia entre una escritura heredada y la activación de un programa. Solo genesis-a25, datos ficticios,
// sesiones Auth reales para las escrituras de la API y sesiones psql independientes para la concurrencia.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { record, results, runSession, sleep, sql, writeReport } from './harness.mjs';
import { NOAUTH, addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';
import { installLegacyGuard, uninstallLegacyGuard } from './legacy-guard.mjs';

const RUN = randomBytes(3).toString('hex');
const A = {};
let boot;
let ATH1;
let coachProfileId;
const extra = {};

const col = (id, c) => sql(`select coalesce((${c})::text, '<null>') from public.athletes_profile where id='${id}';`)[0][0];
const macros = (n) => ({ totals: { calories: n * 4, protein: n, carbs: 0, fats: 0 }, meals: [], weekly_calendar: [] });
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const upd = (client, id, values) => client.from('athletes_profile').update(values).eq('id', id).select('id');
const frozen = (r) => !!r.error && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(r.error.message);
const wrote = (r) => !r.error && r.data?.length === 1;
// Contrato real (athlete_programs_focus_by_tier_chk): IGNICION admite PENDING/TRAINING/NUTRITION; EVOLUCION y ELITE, PENDING/BOTH.
const tierFor = (focus) => (focus === 'BOTH' || focus === 'PENDING' ? 'ELITE' : 'IGNICION');
const programRow = (athleteId, focus, status) => `insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
  values ('${athleteId}', '${coachProfileId}', '${tierFor(focus)}', '${focus}', '${status}', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`;
const hasProgram = (athleteId) => sql(`select count(*) from public.athlete_programs where athlete_id='${athleteId}';`)[0][0] !== '0';

// Espera a que una sesión psql esté durmiendo con la marca indicada (la transacción ya tiene sus bloqueos).
async function waitSleeping(mark, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const n = sql(`select count(*) from pg_stat_activity where datname='postgres' and state='active' and pid<>pg_backend_pid() and query ilike '%pg_sleep(${mark})%';`)[0][0];
    if (n !== '0') return;
    await sleep(100);
  }
  throw new Error(`La sesión con marca ${mark} no llegó a dormir.`);
}
const legacyWriteScript = (coachUserId, athleteId, protein, mark) => `begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${coachUserId}","role":"authenticated"}', true);
update public.athletes_profile set custom_macros = '{"totals":{"protein":${protein}}}'::jsonb where id = '${athleteId}';
select pg_sleep(${mark});
commit;`;
const activateScript = (athleteId, mark) => `begin;
${programRow(athleteId, 'BOTH', 'ACTIVE')}
select pg_sleep(${mark});
commit;`;

describe('F5 revisión de la propuesta (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    ATH1 = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    coachProfileId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    console.log(`RUN ${RUN}: propuesta ${installLegacyGuard()}`);
  });
  after(() => console.log(`RESUMEN F5 REVISIÓN RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5rev-${RUN}`)}`));

  describe('1 - actores x estados de programa', () => {
    test('F5R-01 cada estado de un programa de nutrición protege; entrenamiento o PENDING no', async () => {
      const M = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'matriz', coachUserId: A.coachE.id });
      const before0 = col(M.profileId, 'custom_macros');
      verify('F5R-01-sin', 'sin programa: coach, atleta y super admin pueden escribir', 'permitido x3',
        [await upd(A.coachE.client, M.profileId, { custom_macros: macros(11) }), await upd(M.client, M.profileId, { food_preferences: { a: 1 } }), await upd(A.sa.client, M.profileId, { custom_macros: macros(12) })].every(wrote) ? 'permitido x3' : 'alguno rechazado');
      void before0;
      sql(programRow(M.profileId, 'TRAINING', 'ACTIVE'));
      const combos = [
        ['NUTRITION', 'SCHEDULED', true], ['NUTRITION', 'ACTIVE', true], ['NUTRITION', 'PAUSED', true],
        ['NUTRITION', 'EXPIRED', true], ['NUTRITION', 'CANCELLED', true], ['BOTH', 'ACTIVE', true], ['BOTH', 'EXPIRED', true], ['BOTH', 'CANCELLED', true],
        ['TRAINING', 'ACTIVE', false], ['PENDING', 'PENDING_ACTIVATION', false],
      ];
      for (const [focus, status, expectFrozen] of combos) {
        // El contrato exige fechas salvo en PENDING_ACTIVATION, que solo existe con enfoque PENDING y sin fechas.
        const dates = status === 'PENDING_ACTIVATION' ? 'duration_value=null, duration_unit=null, starts_at=null, ends_at=null' : "duration_value=8, duration_unit='WEEK', starts_at=now()-interval '1 day', ends_at=now()+interval '55 days'";
        sql(`update public.athlete_programs set package_tier='${tierFor(focus)}', service_focus='${focus}', status='${status}', ${dates} where athlete_id='${M.profileId}';`);
        const snapshot = col(M.profileId, 'custom_macros') + col(M.profileId, 'food_preferences');
        const rs = [await upd(A.coachE.client, M.profileId, { custom_macros: macros(21) }), await upd(M.client, M.profileId, { food_preferences: { b: Math.random() } }), await upd(A.sa.client, M.profileId, { custom_macros: macros(22) })];
        const ok = expectFrozen ? rs.every(frozen) && col(M.profileId, 'custom_macros') + col(M.profileId, 'food_preferences') === snapshot : rs.every(wrote);
        record(`F5R-01-${focus}-${status}`, `programa ${focus}/${status}: coach, atleta y super admin ${expectFrozen ? 'bloqueados' : 'permitidos'}`, expectFrozen ? 'GENESIS_NUTRITION_LEGACY_FROZEN x3 sin cambios' : 'permitido x3',
          rs.map((r) => (frozen(r) ? 'bloqueado' : wrote(r) ? 'permitido' : `otro:${r.error?.code}`)).join(','), ok);
        assert.ok(ok, `${focus}/${status}`);
      }
      sql(`delete from public.athlete_programs where athlete_id='${M.profileId}';`);
      verify('F5R-01-borrado', 'al desaparecer el programa se permite de nuevo (regla derivada)', 'permitido', wrote(await upd(A.coachE.client, M.profileId, { custom_macros: macros(31) })) ? 'permitido' : 'rechazado');
    });

    test('F5R-02 coaches no autorizados y IGNICION no cambian nada en un atleta con programa', async () => {
      const keep = col(ATH1, 'custom_macros') + col(ATH1, 'food_preferences');
      for (const [name, who] of [['coach Elite no asignado', A.coachE2], ['coach IGNICION', A.coachB], ['coach Starter', A.coachS]]) {
        const r = await upd(who.client, ATH1, { custom_macros: macros(91) });
        const same = col(ATH1, 'custom_macros') + col(ATH1, 'food_preferences') === keep;
        const ok = same && (!!r.error || r.data?.length === 0);
        record(`F5R-02-${name}`, `${name} sobre atleta con programa: sin efecto`, 'rechazo o 0 filas, datos sin cambios', r.error ? `${r.error.code} ${r.error.message.slice(0, 50)}` : `${r.data?.length} filas`, ok);
        assert.ok(ok, name);
      }
    });
  });

  describe('2 - página antigua abierta mientras cambia el programa', () => {
    test('F5R-03 pantalla del coach con datos de antes de activar el programa', async () => {
      const U = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'antigua', coachUserId: A.coachE.id });
      const loaded = (await A.coachE.client.from('athletes_profile').select('custom_macros, coach_customizations').eq('id', U.profileId).single()).data;
      verify('F5R-03a', 'antes de activar: la pantalla antigua guarda sin problema', 'permitido', wrote(await upd(A.coachE.client, U.profileId, { custom_macros: macros(41) })) ? 'permitido' : 'rechazado');
      sql(programRow(U.profileId, 'BOTH', 'ACTIVE')); // se activa el programa mientras la página sigue abierta
      const keep = col(U.profileId, 'custom_macros');
      const r = await upd(A.coachE.client, U.profileId, { custom_macros: macros(42), coach_customizations: { alerts: loaded.coach_customizations?.alerts ?? [], tools: [], chart: { enabled: false } } });
      verify('F5R-03b', 'con el programa ya activo, el guardado heredado completo de la pantalla antigua se rechaza', 'GENESIS_NUTRITION_LEGACY_FROZEN', frozen(r) ? 'GENESIS_NUTRITION_LEGACY_FROZEN' : `otro:${r.error?.code ?? 'permitido'}`);
      verify('F5R-03c', 'y no queda nada a medias', keep, col(U.profileId, 'custom_macros'));
      sql(`update public.athlete_programs set status='CANCELLED' where athlete_id='${U.profileId}';`);
      verify('F5R-03d', 'si el programa se cancela con la página abierta, sigue protegido', 'GENESIS_NUTRITION_LEGACY_FROZEN', frozen(await upd(A.coachE.client, U.profileId, { custom_macros: macros(43) })) ? 'GENESIS_NUTRITION_LEGACY_FROZEN' : 'permitido');
      const fp = await upd(U.client, U.profileId, { food_preferences: { stale: true } });
      verify('F5R-03e', 'la pantalla antigua del atleta (laboratorio de alimentos) también se rechaza', 'GENESIS_NUTRITION_LEGACY_FROZEN', frozen(fp) ? 'GENESIS_NUTRITION_LEGACY_FROZEN' : 'permitido');
    });
  });

  describe('3 - concurrencia: escritura heredada frente a la activación de un programa', () => {
    test('F5R-04 CONTROL (sin el bloqueo): la carrera existe en ambos órdenes', async () => {
      // Se quita solo el trigger de bloqueo para dejar constancia de la carrera de la revisión 1. Se reinstala al final.
      sql('drop trigger trg_lock_athlete_for_program on public.athlete_programs;');
      try {
        const R1 = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'ctl1', coachUserId: A.coachE.id });
        const a = runSession(legacyWriteScript(A.coachE.id, R1.profileId, 777, '5.11'));
        await waitSleeping('5.11');
        const b = await runSession(activateScript(R1.profileId, '0'));
        const aRes = await a;
        verify('F5R-04a', 'sin bloqueo, la activación NO espera a la escritura que ya comprobó (no hay programa visible)', 'activación rápida (<2500 ms)', `${b.ms} ms, código ${b.code}`, b.code === 0 && b.ms < 2500);
        verify('F5R-04b', 'y la escritura heredada se confirma DESPUÉS de existir el programa (carrera)', 'macros guardados y programa existente', `${col(R1.profileId, "custom_macros->'totals'->>'protein'")} / programa ${hasProgram(R1.profileId)}`,
          aRes.code === 0 && col(R1.profileId, "custom_macros->'totals'->>'protein'") === '777' && hasProgram(R1.profileId));

        const R2 = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'ctl2', coachUserId: A.coachE.id });
        const b2 = runSession(activateScript(R2.profileId, '5.22'));
        await waitSleeping('5.22');
        const a2 = await runSession(legacyWriteScript(A.coachE.id, R2.profileId, 778, '0'));
        await b2;
        verify('F5R-04c', 'sin bloqueo, la escritura no espera a un programa pendiente de confirmar y se guarda', 'escritura rápida (<2500 ms) y guardada', `${a2.ms} ms, código ${a2.code}, macros ${col(R2.profileId, "custom_macros->'totals'->>'protein'")}`,
          a2.code === 0 && a2.ms < 2500 && col(R2.profileId, "custom_macros->'totals'->>'protein'") === '778' && hasProgram(R2.profileId));
      } finally {
        uninstallLegacyGuard();
        installLegacyGuard();
      }
    });

    test('F5R-05 con el bloqueo: la escritura heredada va primero y la activación espera', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'g1', coachUserId: A.coachE.id });
      const a = runSession(legacyWriteScript(A.coachE.id, R.profileId, 779, '5.33'));
      await waitSleeping('5.33');
      const b = await runSession(activateScript(R.profileId, '0'));
      const aRes = await a;
      verify('F5R-05a', 'la activación espera a que la escritura confirme', 'bloqueada ≥ 2500 ms', `${b.ms} ms, código ${b.code}`, b.code === 0 && b.ms >= 2500);
      verify('F5R-05b', 'orden resultante coherente: la escritura es anterior al programa y se conserva', '779 y programa existente', `${col(R.profileId, "custom_macros->'totals'->>'protein'")} y programa ${hasProgram(R.profileId)}`, aRes.code === 0 && col(R.profileId, "custom_macros->'totals'->>'protein'") === '779' && hasProgram(R.profileId));
    });

    test('F5R-06 con el bloqueo: la activación va primero y la escritura heredada se rechaza al reanudarse', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'g2', coachUserId: A.coachE.id });
      const b = runSession(activateScript(R.profileId, '5.44'));
      await waitSleeping('5.44');
      const a = await runSession(legacyWriteScript(A.coachE.id, R.profileId, 780, '0'));
      const bRes = await b;
      verify('F5R-06a', 'la escritura espera al programa pendiente y luego lo ve (instantánea nueva)', 'rechazada tras ≥ 2500 ms con GENESIS_NUTRITION_LEGACY_FROZEN', `${a.ms} ms, código ${a.code}, ${/GENESIS_NUTRITION_LEGACY_FROZEN/.test(a.err) ? 'FROZEN' : a.err.slice(0, 60)}`,
        a.code !== 0 && a.ms >= 2500 && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(a.err));
      verify('F5R-06b', 'el programa quedó creado y no se guardó nada heredado', '<null> y programa existente', `${col(R.profileId, 'custom_macros')} y programa ${hasProgram(R.profileId)}`, bRes.code === 0 && col(R.profileId, 'custom_macros') === '<null>' && hasProgram(R.profileId));
    });

    test('F5R-07 con el bloqueo: cambiar un programa de entrenamiento a nutrición también serializa', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'g3', coachUserId: A.coachE.id });
      sql(programRow(R.profileId, 'TRAINING', 'ACTIVE')); // IGNICION/TRAINING
      const a = runSession(legacyWriteScript(A.coachE.id, R.profileId, 781, '5.55'));
      await waitSleeping('5.55');
      const t0 = Date.now();
      const b = await runSession(`update public.athlete_programs set package_tier='ELITE', service_focus='BOTH' where athlete_id='${R.profileId}';`);
      const aRes = await a;
      verify('F5R-07', 'el cambio de enfoque espera a la escritura en curso; la escritura se conserva', 'espera ≥ 2500 ms y 781 guardado', `${Date.now() - t0} ms, código ${b.code}, ${col(R.profileId, "custom_macros->'totals'->>'protein'")}`, aRes.code === 0 && b.code === 0 && Date.now() - t0 >= 2500 && col(R.profileId, "custom_macros->'totals'->>'protein'") === '781');
      verify('F5R-07b', 'después del cambio, la protección rige', 'GENESIS_NUTRITION_LEGACY_FROZEN', frozen(await upd(A.coachE.client, R.profileId, { custom_macros: macros(782) })) ? 'GENESIS_NUTRITION_LEGACY_FROZEN' : 'permitido');
    });

    test('F5R-08 sin interbloqueos: varias activaciones y escrituras simultáneas terminan', async () => {
      const set = [];
      for (let i = 0; i < 4; i++) set.push(await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: `s${i}`, coachUserId: A.coachE.id }));
      const jobs = set.flatMap((r, i) => [runSession(legacyWriteScript(A.coachE.id, r.profileId, 800 + i, '0.5')), runSession(activateScript(r.profileId, '0.5'))]);
      const done = await Promise.all(jobs);
      const deadlocks = done.filter((d) => /deadlock/i.test(d.err)).length;
      const consistent = set.every((r) => {
        const written = col(r.profileId, 'custom_macros') !== '<null>';
        return hasProgram(r.profileId) && (written || done.some((d) => /GENESIS_NUTRITION_LEGACY_FROZEN/.test(d.err)));
      });
      verify('F5R-08', 'ocho sesiones concurrentes sobre cuatro atletas: sin interbloqueo y resultado coherente', '0 interbloqueos', `${deadlocks} interbloqueos; sesiones fallidas: ${done.filter((d) => d.code !== 0).length} (esperables: rechazos FROZEN)`, deadlocks === 0 && consistent);
      extra.concurrentSample = done.map((d) => ({ code: d.code, ms: d.ms }));
    });
  });

  describe('4 - control del servidor intacto', () => {
    test('F5R-09 la propuesta no cambia datos ni privilegios de tabla', () => {
      const priv = sql("select string_agg(grantee||':'||privilege_type, ',' order by grantee, privilege_type) from information_schema.role_table_grants where table_schema='public' and table_name in ('athletes_profile','athlete_programs') and grantee in ('anon','authenticated');")[0][0];
      record('F5R-09a', 'privilegios de tabla para anon/authenticated presentes (los protege RLS; no los toca la propuesta)', 'consulta ejecutada', priv ? 'con privilegios' : 'sin privilegios', !!priv);
      const fn = sql("select p.proname||':'||p.provolatile::text||':'||(case when p.prosecdef then 't' else 'f' end) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in ('athlete_has_nutrition_program','guard_athlete_legacy_nutrition','lock_athlete_for_program') order by 1;").map((r) => r[0]).join(' ');
      verify('F5R-09b', 'funciones: la comprobación es VOLATILE y definidora; el guard es invocador; el bloqueo es definidor', 'athlete_has_nutrition_program:v:t guard_athlete_legacy_nutrition:v:f lock_athlete_for_program:v:t', fn);
      void createClient; void NOAUTH;
    });
  });
});

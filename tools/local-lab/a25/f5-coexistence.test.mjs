// F5 - Coexistencia de nutrición heredada y versionada: control de SERVIDOR (propuesta de migración) probado en
// genesis-a25 con sesiones Auth reales. Datos ficticios. El control es una PROPUESTA: se instala solo en el laboratorio.
// Muestra primero el comportamiento actual (el servidor permite el guardado engañoso) y luego el efecto del control.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { record, results, sql, writeReport } from './harness.mjs';
import { NOAUTH, addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';
import { installLegacyGuard, legacyGuardInstalled } from './legacy-guard.mjs';

const RUN = randomBytes(3).toString('hex');
const A = {};
let boot;
let ATH1; // con programa BOTH (versionado)
let ATH2; // con programa NUTRITION, coach IGNICION
let A3; // sin ningún programa
let A4; // solo programa de entrenamiento
let trusted; // cliente service_role (contexto de confianza)
let guardWasAbsent = false;

const profileOf = (userId) => sql(`select id from public.athletes_profile where user_id='${userId}';`)[0][0];
// NULL se devuelve como "<null>": psql imprime una línea vacía y el lector la descartaría.
const col = (id, c) => sql(`select coalesce((${c})::text, '<null>') from public.athletes_profile where id='${id}';`)[0][0];
const macros = (n) => ({ totals: { calories: n * 4, protein: n, carbs: 0, fats: 0 }, meals: [], weekly_calendar: [] });
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const upd = (client, id, values) => client.from('athletes_profile').update(values).eq('id', id).select('id');
const outcome = (r) => (r.error ? `${r.error.code} ${r.error.message}` : r.data?.length === 1 ? 'OK 1 fila' : `OK ${r.data?.length ?? 0} filas`);
const frozen = (r) => !!r.error && /GENESIS_NUTRITION_LEGACY_FROZEN/.test(r.error.message);
const verifyFrozen = (id, desc, r, unchanged) => {
  const ok = frozen(r) && unchanged();
  record(id, desc, 'GENESIS_NUTRITION_LEGACY_FROZEN y datos sin cambios', `${outcome(r)}; datos ${unchanged() ? 'sin cambios' : 'CAMBIARON'}`, ok);
  assert.ok(ok, `${id}: ${outcome(r)}`);
};
const verifyAllowed = (id, desc, r, check, expected) => {
  const ok = !r.error && r.data?.length === 1 && check();
  record(id, desc, expected, `${outcome(r)}${check() ? '' : '; el dato no quedó como se esperaba'}`, ok);
  assert.ok(ok, `${id}: ${outcome(r)}`);
};
const digest = () => sql("select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.athletes_profile t;")[0][0];

describe('F5 coexistencia nutrición heredada / versionada (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    ATH1 = profileOf(A.ath1.id);
    ATH2 = profileOf(A.ath2.id);
    A3 = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'sinprograma', coachUserId: A.coachE.id });
    A4 = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'soloentreno', coachUserId: A.coachE.id });
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${A4.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'IGNICION', 'TRAINING', 'ACTIVE', 8, 'WEEK', now() - interval '5 days', now() + interval '50 days');`);
    trusted = createClient(boot.env.API_URL, boot.env.SERVICE_ROLE_KEY, NOAUTH);
    guardWasAbsent = !legacyGuardInstalled();
    console.log(`RUN ${RUN}: fixtures listos; control de servidor ${guardWasAbsent ? 'AÚN NO instalado' : 'ya instalado'}.`);
  });
  after(() => console.log(`RESUMEN F5 COEXISTENCIA RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5coex-${RUN}`)}`));

  describe('0 - comportamiento actual (antes de la propuesta) e instalación', () => {
    test('F5C-00 sin el control, el servidor permite el guardado engañoso con programa de nutrición', async (t) => {
      if (!guardWasAbsent) { t.skip('el control ya estaba instalado: el "antes" se registró en una corrida anterior'); return; }
      const coach = await upd(A.coachE.client, ATH1, { custom_macros: macros(111) });
      verify('F5C-00a', 'coach Elite asignado guarda macros heredados de un atleta CON programa BOTH', 'OK 1 fila', outcome(coach));
      verify('F5C-00b', 'el dato quedó guardado aunque el atleta no lo ve', '111', col(ATH1, "custom_macros->'totals'->>'protein'"));
      const self = await upd(A.ath1.client, ATH1, { food_preferences: { proteins: ['pollo'] } });
      verify('F5C-00c', 'el propio atleta con programa guarda preferencias heredadas', 'OK 1 fila', outcome(self));
      sql(`update public.athletes_profile set custom_macros = null, food_preferences = null where id='${ATH1}';`);
    });
    test('F5C-01 instalar la propuesta no cambia ningún dato', () => {
      const before = digest();
      const how = installLegacyGuard();
      verify('F5C-01', `resumen de athletes_profile antes y después de instalar (${how})`, before, digest());
    });
  });

  describe('1 - atleta CON programa de nutrición (flujo versionado)', () => {
    test('F5C-02 el coach no puede guardar contenido heredado y nada queda a medias', async () => {
      const before = col(ATH1, 'custom_macros');
      verifyFrozen('F5C-02a', 'coach Elite: custom_macros', await upd(A.coachE.client, ATH1, { custom_macros: macros(222) }), () => col(ATH1, 'custom_macros') === before);
      const fp = col(ATH1, 'food_preferences');
      verifyFrozen('F5C-02b', 'coach Elite: food_preferences', await upd(A.coachE.client, ATH1, { food_preferences: { proteins: ['x'] } }), () => col(ATH1, 'food_preferences') === fp);
      verifyAllowed('F5C-02c', 'coach Elite: las alertas generales siguen editándose con programa (decisión de producto)', await upd(A.coachE.client, ATH1, { coach_customizations: { alerts: [{ id: 'a', title: 'alerta general' }] } }), () => col(ATH1, "coach_customizations->'alerts'->0->>'title'") === 'alerta general', 'OK 1 fila');
      const cc = col(ATH1, 'coach_customizations');
      // El guardado heredado completo que envía la pantalla antigua (macros + alertas + herramientas + gráfica).
      verifyFrozen('F5C-02d', 'coach Elite: el guardado heredado completo de la pantalla antigua', await upd(A.coachE.client, ATH1, {
        custom_macros: macros(333), coach_customizations: { alerts: [], tools: [{ id: 't1', shortTitle: 'T' }], chart: { enabled: false } },
      }), () => col(ATH1, 'custom_macros') === before && col(ATH1, 'coach_customizations') === cc);
    });
    test('F5C-03 el atleta tampoco, y super admin y IGNICION tampoco', async () => {
      const fp = col(ATH1, 'food_preferences');
      verifyFrozen('F5C-03a', 'atleta con programa: food_preferences', await upd(A.ath1.client, ATH1, { food_preferences: { carbs: ['arroz'] } }), () => col(ATH1, 'food_preferences') === fp);
      const cm = col(ATH1, 'custom_macros');
      verifyFrozen('F5C-03b', 'atleta con programa: custom_macros', await upd(A.ath1.client, ATH1, { custom_macros: macros(77) }), () => col(ATH1, 'custom_macros') === cm);
      verifyFrozen('F5C-03c', 'super admin: custom_macros (la regla no tiene excepción de navegador)', await upd(A.sa.client, ATH1, { custom_macros: macros(444) }), () => col(ATH1, 'custom_macros') === cm);
      const cm2 = col(ATH2, 'custom_macros');
      const ign = await upd(A.coachB.client, ATH2, { custom_macros: macros(555) });
      const ok = !!ign.error && /GENESIS_NUTRITION_LEGACY_FROZEN|GENESIS_AUTH/.test(ign.error.message) && col(ATH2, 'custom_macros') === cm2;
      record('F5C-03d', 'coach IGNICION sobre su atleta con programa: bloqueado (por esta regla o por el control previo)', 'rechazo y datos sin cambios', `${outcome(ign)}`, ok);
      assert.ok(ok);
    });
    test('F5C-04 alertas, herramientas y gráfica siguen siendo editables; un guardado combinado no pisa lo heredado', async () => {
      const cm = col(ATH1, 'custom_macros');
      const r = await upd(A.coachE.client, ATH1, { coach_customizations: { tools: [{ id: 't9', shortTitle: 'Herramienta F5', title: 'T', content: 'c', showChart: false }], chart: { enabled: false } } });
      verifyAllowed('F5C-04a', 'coach Elite cambia solo tools y chart', r, () => col(ATH1, "coach_customizations->'tools'->0->>'shortTitle'") === 'Herramienta F5', 'OK 1 fila');
      verify('F5C-04b', 'los macros heredados no se tocaron', cm, col(ATH1, 'custom_macros'));
      const mixed = await upd(A.coachE.client, ATH1, { coach_customizations: { tools: [{ id: 't10', shortTitle: 'Mezclada' }], alerts: [{ id: 'z', title: 'nueva alerta' }], chart: { enabled: false } } });
      verifyAllowed('F5C-04c', 'tools, alertas y gráfica juntas: se guardan (ninguna es contenido heredado protegido)', mixed, () => col(ATH1, "coach_customizations->'tools'->0->>'shortTitle'") === 'Mezclada' && col(ATH1, "coach_customizations->'alerts'->0->>'title'") === 'nueva alerta', 'OK 1 fila');
      // Página antigua: reenvía los mismos macros que cargó (sin cambios) junto con alertas nuevas. No pisa nada: pasa.
      const stale = (await A.coachE.client.from('athletes_profile').select('custom_macros').eq('id', ATH1).single()).data.custom_macros;
      const keep = col(ATH1, 'custom_macros');
      const same = await upd(A.coachE.client, ATH1, { custom_macros: stale, coach_customizations: { alerts: [{ id: 'z2', title: 'alerta con macros intactos' }], tools: [], chart: { enabled: false } } });
      verifyAllowed('F5C-04d', 'guardado combinado con los macros SIN cambios: pasa y los macros quedan idénticos', same, () => col(ATH1, 'custom_macros') === keep && col(ATH1, "coach_customizations->'alerts'->0->>'title'") === 'alerta con macros intactos', 'OK 1 fila');
      // Combinado con macros distintos: se rechaza TODO, las alertas tampoco cambian a medias.
      const bad = await upd(A.coachE.client, ATH1, { custom_macros: macros(4040), coach_customizations: { alerts: [{ id: 'z3', title: 'no debe guardarse' }], tools: [], chart: { enabled: false } } });
      verifyFrozen('F5C-04e', 'guardado combinado con macros distintos: se rechaza todo, sin guardado parcial', bad, () => col(ATH1, 'custom_macros') === keep && col(ATH1, "coach_customizations->'alerts'->0->>'title'") === 'alerta con macros intactos');
    });
    test('F5C-05 el control no afecta a otros campos ni a los contextos de confianza', async () => {
      const note = await upd(A.coachE.client, ATH1, { coach_note: 'nota de la prueba' });
      verifyAllowed('F5C-05a', 'coach Elite actualiza coach_note', note, () => col(ATH1, 'coach_note') === 'nota de la prueba', 'OK 1 fila');
      const st = await upd(A.ath1.client, ATH1, { routine_status: 'PENDING_AUDIT' });
      verifyAllowed('F5C-05b', 'el atleta reenvía routine_status a auditoría (control existente)', st, () => col(ATH1, 'routine_status') === 'PENDING_AUDIT', 'OK 1 fila');
      const svc = await upd(trusted, ATH1, { custom_macros: macros(666) });
      verifyAllowed('F5C-05c', 'contexto de confianza (service_role) conserva la capacidad, p. ej. para una importación futura', svc, () => col(ATH1, "custom_macros->'totals'->>'protein'") === '666', 'OK 1 fila');
      sql(`update public.athletes_profile set custom_macros = null where id='${ATH1}';`);
    });
  });

  describe('1b - controles previos del servidor que siguen vigentes (RLS y guard de autoridad)', () => {
    test('F5C-12 quienes no tienen acceso a la fila no pueden escribir lo heredado, y no existe ruta de INSERT', async () => {
      const before = col(A4.profileId, 'custom_macros');
      const anon = createClient(boot.env.API_URL, boot.env.ANON_KEY, NOAUTH);
      const a = await upd(anon, A4.profileId, { custom_macros: macros(901) });
      verify('F5C-12a', 'anónimo intenta cambiar custom_macros de un atleta SIN programa', 'sin filas afectadas o rechazo, y datos sin cambios', `${outcome(a)}; datos ${col(A4.profileId, 'custom_macros') === before ? 'sin cambios' : 'CAMBIARON'}`, (!!a.error || a.data?.length === 0) && col(A4.profileId, 'custom_macros') === before);
      const other = await upd(A.coachE2.client, A4.profileId, { custom_macros: macros(902) });
      verify('F5C-12b', 'coach Elite NO asignado intenta cambiar custom_macros de un atleta sin programa', 'sin filas afectadas o rechazo, y datos sin cambios', `${outcome(other)}; datos ${col(A4.profileId, 'custom_macros') === before ? 'sin cambios' : 'CAMBIARON'}`, (!!other.error || other.data?.length === 0) && col(A4.profileId, 'custom_macros') === before);
      const ins = await A4.client.from('athletes_profile').insert({ user_id: A4.id, custom_macros: macros(903) });
      verify('F5C-12c', 'el atleta intenta insertar una fila de perfil con custom_macros (no hay política de INSERT)', 'rechazo por RLS', ins.error ? `${ins.error.code} ${ins.error.message.slice(0, 60)}` : 'sin error', !!ins.error);
    });
  });

  describe('2 - atleta SIN programa de nutrición (flujo heredado intacto)', () => {
    test('F5C-06 sin ningún programa, el coach y el atleta siguen guardando lo heredado', async () => {
      const cm = await upd(A.coachE.client, A3.profileId, { custom_macros: macros(150), coach_customizations: { alerts: [{ id: 'a1', title: 'alerta' }], tools: [], chart: { enabled: false } } });
      verifyAllowed('F5C-06a', 'coach Elite guarda macros y alertas', cm, () => col(A3.profileId, "custom_macros->'totals'->>'protein'") === '150' && col(A3.profileId, "coach_customizations->'alerts'->0->>'title'") === 'alerta', 'OK 1 fila');
      const fp = await upd(A3.client, A3.profileId, { food_preferences: { proteins: ['pollo', 'huevo'] } });
      verifyAllowed('F5C-06b', 'el atleta guarda sus preferencias', fp, () => col(A3.profileId, "food_preferences->'proteins'->>0") === 'pollo', 'OK 1 fila');
    });
    test('F5C-07 con solo un programa de entrenamiento también sigue permitido', async () => {
      const r = await upd(A.coachE.client, A4.profileId, { custom_macros: macros(170) });
      verifyAllowed('F5C-07', 'coach Elite guarda macros para un atleta con programa solo de entrenamiento', r, () => col(A4.profileId, "custom_macros->'totals'->>'protein'") === '170', 'OK 1 fila');
    });
  });

  describe('3 - transiciones: el dato heredado se conserva y la regla se deriva del programa', () => {
    test('F5C-08 al activarse un programa de nutrición se congela, sin tocar lo ya guardado', async () => {
      const kept = col(A3.profileId, 'custom_macros');
      sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
           values ('${A3.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
      verifyFrozen('F5C-08a', 'tras activar el programa, el coach ya no puede guardar macros', await upd(A.coachE.client, A3.profileId, { custom_macros: macros(999) }), () => col(A3.profileId, 'custom_macros') === kept);
      verify('F5C-08b', 'lo guardado antes se conserva intacto y legible', '150', col(A3.profileId, "custom_macros->'totals'->>'protein'"));
      const read = await A3.client.from('athletes_profile').select('custom_macros').eq('id', A3.profileId).single();
      verify('F5C-08c', 'el atleta puede leer el dato heredado (no se oculta ni se borra en la base)', '150', read.data?.custom_macros?.totals?.protein);
    });
    test('F5C-09 la sincronización versionada funciona para ese atleta tras la transición', async () => {
      const prog = sql(`select id from public.athlete_programs where athlete_id='${A3.profileId}' and service_focus='BOTH';`)[0][0];
      const r = await A3.client.rpc('genesis_get_effective_nutrition_plan', { p_program_id: prog, p_day_type: 'EVERY_DAY' });
      verify('F5C-09', 'el atleta lee el estado versionado (aún sin plan)', 'NO_PLAN', r.data?.state ?? r.error?.message);
    });
    test('F5C-10 un programa vencido sigue contando (igual que la puerta de El Arquitecto)', async () => {
      sql(`update public.athlete_programs set status='EXPIRED' where athlete_id='${A3.profileId}' and service_focus='BOTH';`);
      const kept = col(A3.profileId, 'custom_macros');
      verifyFrozen('F5C-10', 'programa EXPIRED: sigue congelado', await upd(A.coachE.client, A3.profileId, { custom_macros: macros(888) }), () => col(A3.profileId, 'custom_macros') === kept);
    });
    test('F5C-11 la regla es derivada: sin programa vuelve a permitirse (no hay bandera guardada)', async () => {
      sql(`delete from public.athlete_programs where athlete_id='${A3.profileId}';`);
      const r = await upd(A.coachE.client, A3.profileId, { custom_macros: macros(160) });
      verifyAllowed('F5C-11', 'sin programa otra vez, el coach puede guardar', r, () => col(A3.profileId, "custom_macros->'totals'->>'protein'") === '160', 'OK 1 fila');
    });
  });
});

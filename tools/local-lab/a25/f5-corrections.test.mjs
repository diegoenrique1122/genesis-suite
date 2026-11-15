// F5 - correcciones de revisión de eda5fb0 (servidor): privilegios de las funciones de la propuesta (rev. 3) y
// resultado real de las escrituras (0 filas, rechazo explícito, guardado correcto). Solo genesis-a25, datos ficticios.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { record, results, runSession, sql, writeReport } from './harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';
import { helperPresent, installLegacyGuard } from './legacy-guard.mjs';
import { NoRowsError, isNoRows, requireWrittenRow } from '../../../src/utils/writeResult.js';

const RUN = randomBytes(3).toString('hex');
const A = {};
let boot;
let ATH1; // atleta con programa BOTH (fixtures)
let ATH2; // otro atleta, con programa (fixtures)
let helperWasPresent = false;

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const col = (id, c) => sql(`select coalesce((${c})::text, '<null>') from public.athletes_profile where id='${id}';`)[0][0];
const asAuthenticated = (userId, statements) => runSession(`begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);
${statements}
commit;`);
const macros = (n) => ({ totals: { calories: n * 4, protein: n, carbs: 0, fats: 0 }, meals: [], weekly_calendar: [] });
const upd = (client, id, values) => client.from('athletes_profile').update(values).eq('id', id).select('id');
const outcomeOf = (result) => {
  try { requireWrittenRow(result); return 'GUARDADO'; } catch (e) { return isNoRows(e) ? 'SIN_FILAS' : `ERROR:${e.message}`; }
};

describe('F5 correcciones de revisión (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    ATH1 = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    ATH2 = sql(`select id from public.athletes_profile where user_id='${A.ath2.id}';`)[0][0];
    helperWasPresent = helperPresent();
  });
  after(() => console.log(`RESUMEN F5 CORRECCIONES RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5corr-${RUN}`)}`));

  describe('1 - función privilegiada: el «antes» (revisión 2) y la revisión 3', () => {
    test('F5X-00 ANTES: con la revisión 2, authenticated podía preguntar por el programa de OTRO atleta', async (t) => {
      if (!helperWasPresent) { t.skip('la revisión 2 ya no está instalada: el «antes» se registró en una corrida anterior'); return; }
      const own = await asAuthenticated(A.ath1.id, `select 'own=' || private.athlete_has_nutrition_program('${ATH1}');`);
      verify('F5X-00a', 'rev. 2: el atleta consulta su propio programa por SQL', 'own=true', own.out.split('\n').pop(), own.out.includes('own=true'));
      const other = await asAuthenticated(A.ath1.id, `select 'other=' || private.athlete_has_nutrition_program('${ATH2}');`);
      verify('F5X-00b', 'rev. 2: el MISMO atleta consulta el programa de otro atleta (fuga por SECURITY DEFINER)', 'other=true (fuga)', other.out.split('\n').pop(), other.out.includes('other=true'));
      const table = await asAuthenticated(A.ath1.id, `select 'rows=' || count(*) from public.athlete_programs where athlete_id='${ATH2}';`);
      verify('F5X-00c', 'rev. 2: por la tabla, RLS no le deja ver ese programa (la función saltaba esa protección)', 'rows=0', table.out.split('\n').pop(), table.out.includes('rows=0'));
    });

    test('F5X-01 la revisión 3 se instala sin cambiar datos', () => {
      const digest = () => sql("select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.athletes_profile t;")[0][0];
      const before = digest();
      const how = installLegacyGuard();
      verify('F5X-01', `resumen de athletes_profile antes y después de la instalación (${how})`, before, digest());
    });

    test('F5X-02 authenticated ya no puede consultar el programa de nadie por SQL (propio ni ajeno)', async () => {
      verify('F5X-02a', 'la función de consulta ya no existe', 'false', String(helperPresent()));
      const own = await asAuthenticated(A.ath1.id, `select private.athlete_has_nutrition_program('${ATH1}');`);
      verify('F5X-02b', 'sesión authenticated, atleta propio: falla', 'error (no existe)', own.code === 3 ? `error: ${/does not exist/.test(own.err) ? 'no existe' : own.err.slice(0, 60)}` : `sin error: ${own.out}`, own.code === 3 && /does not exist/.test(own.err));
      const other = await asAuthenticated(A.ath1.id, `select private.athlete_has_nutrition_program('${ATH2}');`);
      verify('F5X-02c', 'sesión authenticated, atleta no autorizado: falla', 'error (no existe)', other.code === 3 ? `error: ${/does not exist/.test(other.err) ? 'no existe' : other.err.slice(0, 60)}` : `sin error: ${other.out}`, other.code === 3 && /does not exist/.test(other.err));
      const coach = await asAuthenticated(A.coachE.id, `select private.athlete_has_nutrition_program('${ATH2}');`);
      verify('F5X-02d', 'sesión authenticated de coach: tampoco', 'error (no existe)', coach.code === 3 ? 'error' : `sin error: ${coach.out}`, coach.code === 3);
    });

    test('F5X-03 privilegios, propietario y search_path de las funciones que quedan', async () => {
      const rows = sql(`select p.proname, pg_get_userbyid(p.proowner), p.prosecdef::text, coalesce(array_to_string(p.proconfig, ','), '<sin config>'),
          has_function_privilege('authenticated', p.oid, 'EXECUTE')::text, has_function_privilege('anon', p.oid, 'EXECUTE')::text, has_function_privilege('public', p.oid, 'EXECUTE')::text
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname='private' and p.proname in ('guard_athlete_legacy_nutrition','lock_athlete_for_program') order by 1;`);
      verify('F5X-03a', 'existen las dos funciones de la propuesta y ninguna más', '2', String(rows.length));
      for (const [name, owner, definer, config, auth, anon, pub] of rows) {
        const ok = owner === 'postgres' && definer === 'true' && /search_path=""/.test(config) && auth === 'false' && anon === 'false' && pub === 'false';
        record(`F5X-03-${name}`, `${name}: propietario, SECURITY DEFINER, search_path vacío y sin EXECUTE para authenticated/anon/public`, 'postgres, definer, search_path="", sin EXECUTE',
          `${owner}, definer=${definer}, ${config}, authenticated=${auth}, anon=${anon}, public=${pub}`, ok);
        assert.ok(ok, name);
      }
      const usage = sql("select has_schema_privilege('authenticated','private','USAGE')::text;")[0][0];
      record('F5X-03c', 'LÍMITE histórico (002b1): authenticated conserva USAGE sobre el esquema private; esta propuesta no lo cambia', 'informativo', `USAGE=${usage}`, true);
      const exposed = sql("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname ~ 'nutrition|program' and has_function_privilege('authenticated', p.oid, 'EXECUTE');")[0][0];
      record('F5X-03d', 'funciones de private con «nutrition» o «program» en el nombre ejecutables por authenticated', 'informativo (las de A2.x son RPC de lectura previas)', String(exposed), true);
    });

    test('F5X-04 la función de trigger no se puede invocar directamente', async () => {
      const direct = await asAuthenticated(A.ath1.id, 'select private.guard_athlete_legacy_nutrition();');
      verify('F5X-04', 'authenticated llama a la función de trigger: rechazado', 'error', direct.code === 3 ? 'error' : `sin error: ${direct.out}`, direct.code === 3);
    });

    test('F5X-05 el trigger y los accesos autorizados siguen funcionando, y los contextos de confianza quedan exentos', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'priv', coachUserId: A.coachE.id });
      verify('F5X-05a', 'coach asignado escribe en un atleta SIN programa (API)', 'GUARDADO', outcomeOf(await upd(A.coachE.client, R.profileId, { custom_macros: macros(51) })));
      verify('F5X-05b', 'el atleta escribe sus preferencias (API)', 'GUARDADO', outcomeOf(await upd(R.client, R.profileId, { food_preferences: { a: 1 } })));
      verify('F5X-05c', 'coach asignado en atleta CON programa: bloqueado (API)', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(52) })));
      verify('F5X-05d', 'atleta CON programa: bloqueado (API)', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.ath1.client, ATH1, { food_preferences: { z: 1 } })));
      const sa = await upd(A.sa.client, ATH1, { custom_macros: macros(53) });
      verify('F5X-05e', 'super admin desde el navegador: misma regla', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(sa));
      // Sesiones SQL: rol de sesión y SET ROLE.
      const keep = col(ATH1, 'custom_macros');
      const viaAuth = await asAuthenticated(A.coachE.id, `update public.athletes_profile set custom_macros='{"totals":{"protein":54}}' where id='${ATH1}';`);
      verify('F5X-05f', 'sesión SQL con SET ROLE authenticated (como PostgREST): bloqueada', 'rechazo FROZEN y dato igual', `${/GENESIS_NUTRITION_LEGACY_FROZEN/.test(viaAuth.err) ? 'FROZEN' : viaAuth.err.slice(0, 50)}; ${col(ATH1, 'custom_macros') === keep ? 'sin cambios' : 'CAMBIÓ'}`, /GENESIS_NUTRITION_LEGACY_FROZEN/.test(viaAuth.err) && col(ATH1, 'custom_macros') === keep);
      const svc = await runSession(`begin; set local role service_role; update public.athletes_profile set custom_macros='{"totals":{"protein":55}}' where id='${ATH1}'; commit;`);
      verify('F5X-05g', 'SET ROLE service_role (contexto de confianza): permitido', 'permitido', svc.code === 0 && col(ATH1, "custom_macros->'totals'->>'protein'") === '55' ? 'permitido' : `código ${svc.code}: ${svc.err.slice(0, 60)}`);
      const pg = await runSession(`update public.athletes_profile set custom_macros='{"totals":{"protein":56}}' where id='${ATH1}';`);
      verify('F5X-05h', 'sesión directa como postgres (migraciones, importación futura): permitido', 'permitido', pg.code === 0 && col(ATH1, "custom_macros->'totals'->>'protein'") === '56' ? 'permitido' : `código ${pg.code}: ${pg.err.slice(0, 60)}`);
      sql(`update public.athletes_profile set custom_macros = null where id='${ATH1}';`);
    });
  });

  describe('2 - resultado real de las escrituras (src/utils/writeResult.js con respuestas reales del servidor)', () => {
    test('F5X-06 guardado correcto, 0 filas y rechazo explícito se distinguen', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'filas', coachUserId: A.coachE.id });
      verify('F5X-06a', 'guardado correcto: coach asignado, 1 fila', 'GUARDADO', outcomeOf(await upd(A.coachE.client, R.profileId, { coach_customizations: { alerts: [{ id: 'x', title: 'real' }] } })));
      verify('F5X-06a2', 'y el dato quedó guardado', 'real', col(R.profileId, "coach_customizations->'alerts'->0->>'title'"));
      const other = await upd(A.coachE2.client, R.profileId, { coach_customizations: { alerts: [{ id: 'y', title: 'ajeno' }] } });
      verify('F5X-06b', '0 filas sin error: coach no asignado (RLS) NO cuenta como guardado', 'SIN_FILAS', `${outcomeOf(other)} (error=${other.error ? 'sí' : 'no'}, filas=${other.data?.length})`.split(' ')[0]);
      verify('F5X-06b2', 'y el dato no cambió', 'real', col(R.profileId, "coach_customizations->'alerts'->0->>'title'"));
      // Cambio de estado: el atleta se reasigna a otro coach mientras la pantalla del primero sigue abierta.
      sql(`update public.athletes_profile set coach_id=(select id from public.coaches_profile where user_id='${A.coachE2.id}') where id='${R.profileId}';`);
      const stale = await upd(A.coachE.client, R.profileId, { routine_status: 'APPROVED' });
      verify('F5X-06c', 'cambio de estado (reasignación): la pantalla antigua del coach anterior obtiene 0 filas y no un guardado', 'SIN_FILAS', outcomeOf(stale));
      verify('F5X-06c2', 'y routine_status no cambió', 'NEW', col(R.profileId, "coalesce(routine_status,'NEW')"));
      const anon = (await import('@supabase/supabase-js')).createClient(boot.env.API_URL, boot.env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      // Laboratorio alineado con el remoto: anon NO tiene privilegios sobre athletes_profile (antes la RLS devolvía 0 filas). Lo esencial: no es un guardado.
      const anonOut = outcomeOf(await upd(anon, R.profileId, { routine_status: 'APPROVED' }));
      verify('F5X-06d', 'anónimo: nunca cuenta como guardado (privilegio denegado en el laboratorio alineado)', 'ERROR:permission denied', anonOut.startsWith('ERROR:permission denied') ? 'ERROR:permission denied' : anonOut);
      verify('F5X-06e', 'rechazo explícito: atleta con programa guarda macros', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.ath1.client, ATH1, { custom_macros: macros(61) })));
      verify('F5X-06f', 'el rechazo explícito NO es un NoRowsError (se muestra el motivo real)', 'false', String(isNoRows((await upd(A.ath1.client, ATH1, { custom_macros: macros(62) })).error)));
    });

    test('F5X-07 la actualización posterior de routine_status se comprueba por separado', async () => {
      const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'estado', coachUserId: A.coachE.id });
      sql(`update public.athletes_profile set routine_status='NEW' where id='${R.profileId}';`);
      verify('F5X-07a', 'el atleta envía a auditoría su rutina: 1 fila', 'GUARDADO', outcomeOf(await upd(R.client, R.profileId, { routine_status: 'PENDING_AUDIT' })));
      verify('F5X-07a2', 'el estado quedó PENDING_AUDIT', 'PENDING_AUDIT', col(R.profileId, 'routine_status'));
      const anon = (await import('@supabase/supabase-js')).createClient(boot.env.API_URL, boot.env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const anonOut7 = outcomeOf(await upd(anon, R.profileId, { routine_status: 'PENDING_AUDIT' }));
      verify('F5X-07b', 'sin sesión válida la misma escritura no cuenta como guardado (privilegio denegado en el laboratorio alineado)', 'ERROR:permission denied', anonOut7.startsWith('ERROR:permission denied') ? 'ERROR:permission denied' : anonOut7);
    });

    test('F5X-08 requireWrittenRow con respuestas simuladas (casos límite)', () => {
      const t = (r) => { try { return requireWrittenRow(r) ? 'fila' : 'nada'; } catch (e) { return e instanceof NoRowsError ? 'NoRows' : `error:${e.message}`; } };
      verify('F5X-08a', 'data con 1 fila', 'fila', t({ data: [{ id: 1 }], error: null }));
      verify('F5X-08b', 'data vacío sin error', 'NoRows', t({ data: [], error: null }));
      verify('F5X-08c', 'data null sin error', 'NoRows', t({ data: null, error: null }));
      verify('F5X-08d', 'más de una fila (no debería ocurrir con eq(id))', 'NoRows', t({ data: [{ id: 1 }, { id: 2 }], error: null }));
      verify('F5X-08e', 'error explícito con data vacío: gana el error', 'error:boom', t({ data: [], error: new Error('boom') }));
    });
  });
});

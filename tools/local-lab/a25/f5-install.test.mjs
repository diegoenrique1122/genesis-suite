// F5 - instalación de la propuesta (revisión 5): propietario efectivo de las funciones SECURITY DEFINER, capacidad frente a
// RLS, privilegios, precondición del rol instalador y comprobaciones de solo lectura (f5-install-checks.sql).
// Solo genesis-a25, datos ficticios. Crea roles temporales ficticios y los retira al terminar; restaura la instalación normal.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { CONTAINER, assertTarget, record, results, runSession, sql, writeReport } from './harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';
import { PROPOSAL, installLegacyGuard, legacyGuardInstalled, uninstallLegacyGuard } from './legacy-guard.mjs';
import { isNoRows, requireWrittenRow } from '../../../src/utils/writeResult.js';

const RUN = randomBytes(3).toString('hex');
const CHECKS = readFileSync(new URL('./f5-install-checks.sql', import.meta.url), 'utf8');
const PROPOSAL_TEXT = readFileSync(PROPOSAL, 'utf8');
const A = {};
let boot;
let ATH1;
const ROLES = ['zz_f5_plain', 'zz_f5_bypass'];

// BYPASSRLS solo lo puede conceder un superusuario: supabase_admin en el contenedor del laboratorio.
function asSuperuser(text) {
  assertTarget();
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL (superusuario del laboratorio) falló: ${r.stderr.trim()}`);
  return r.stdout.trim();
}
const dropRoles = () => asSuperuser(ROLES.map((r) => `do $$ begin if exists (select 1 from pg_roles where rolname='${r}') then execute 'drop owned by ${r} cascade'; execute 'drop role ${r}'; end if; end $$;`).join('\n'));
const REVERSAL = readFileSync(new URL('./f5-reversal-checks.sql', import.meta.url), 'utf8');
const reversal = (mode) => sql(REVERSAL, { mode }).map(([id, state, detail]) => ({ id, ok: state === 'OK', detail }));
const checks = () => sql(CHECKS).map(([id, state, detail]) => ({ id, ok: state !== 'FALLA', detail }));
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const observe = (id, desc, observed) => record(id, `OBSERVACIÓN: ${desc}`, 'se registra lo observado', String(observed), true);
const asAuthenticated = (userId, statements) => runSession(`begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${userId}","role":"authenticated"}', true);
${statements}
commit;`);
const upd = (client, id, values) => client.from('athletes_profile').update(values).eq('id', id).select('id');
const outcomeOf = (result) => { try { requireWrittenRow(result); return 'GUARDADO'; } catch (e) { return isNoRows(e) ? 'SIN_FILAS' : `ERROR:${e.message}`; } };
const macros = (n) => ({ totals: { calories: n * 4, protein: n, carbs: 0, fats: 0 }, meals: [], weekly_calendar: [] });
const installAs = (role) => runSession(`begin;\nset local role ${role};\n${PROPOSAL_TEXT}\ncommit;`);
const ownerOf = () => sql("select string_agg(distinct pg_get_userbyid(proowner), ',') from pg_proc where pronamespace='private'::regnamespace and proname in ('guard_athlete_legacy_nutrition','lock_athlete_for_program');")[0][0];
const grantTables = (role) => `grant select on public.athlete_programs to ${role}; grant select, update on public.athletes_profile to ${role};`;

describe('F5 instalación de la propuesta: propietario, RLS, privilegios y precondición (genesis-a25)', () => {
  before(async () => {
    boot = await bootstrapLab({ run: RUN, probe: false });
    Object.assign(A, boot.A);
    ATH1 = sql(`select id from public.athletes_profile where user_id='${A.ath1.id}';`)[0][0];
    dropRoles();
    uninstallLegacyGuard();
  });
  after(() => {
    try { dropRoles(); } catch (e) { console.log('limpieza de roles:', e.message); }
    try { if (!legacyGuardInstalled()) installLegacyGuard(); } catch (e) { console.log('reinstalación:', e.message); }
    console.log(`RESUMEN F5 INSTALACIÓN RUN ${RUN}: ${results.filter((r) => r.ok).length} PASS, ${results.filter((r) => !r.ok).length} FAIL. Informe: ${writeReport(`f5install-${RUN}`)}`);
  });

  test('F5I-01 instalación con el rol de siempre (postgres): la precondición pasa y las comprobaciones de solo lectura salen OK', () => {
    // Referencia B (justo antes y justo después de instalar, sin escrituras de prueba entre medias). No se compara con
    // referencias tomadas antes o después de las pruebas que sí modifican datos ficticios.
    const dataDigest = () => sql("select md5(coalesce((select jsonb_agg(to_jsonb(t) order by id)::text from public.athletes_profile t), '') || coalesce((select jsonb_agg(to_jsonb(p) order by id)::text from public.athlete_programs p), ''));")[0][0];
    const beforeInstall = dataDigest();
    const how = installLegacyGuard();
    verify('F5I-01d', 'datos de athletes_profile y athlete_programs idénticos justo antes y justo después de instalar (antes de otras escrituras)', beforeInstall, dataDigest());
    verify('F5I-01a', `la propuesta se instala (${how})`, 'true', String(legacyGuardInstalled()));
    const rows = checks();
    const bad = rows.filter((r) => !r.ok);
    verify('F5I-01b', `comprobaciones de solo lectura OK (${rows.length} filas)`, '0 fallos', `${bad.length} fallos ${bad.map((b) => b.id).join('; ')}`, bad.length === 0 && rows.length >= 20);
    observe('F5I-01c', 'rol que instaló y propietario efectivo de las funciones', `propietario=${ownerOf()}; rolsuper/bypassrls de postgres=${sql("select rolsuper::text||'/'||rolbypassrls::text from pg_roles where rolname='postgres';")[0][0]}`);
  });

  test('F5I-02 las comprobaciones de solo lectura no cambian nada', () => {
    const digest = () => sql("select md5(coalesce((select string_agg(proname || coalesce(proacl::text,'') || coalesce(proconfig::text,''), ',' order by proname) from pg_proc where pronamespace='private'::regnamespace), '') || (select count(*)::text from pg_trigger where not tgisinternal))")[0][0];
    const a = digest(); checks(); verify('F5I-02', 'catálogo antes y después de ejecutar las comprobaciones', a, digest());
  });

  test('F5I-03 comportamiento de referencia con el propietario normal', async () => {
    const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'inst', coachUserId: A.coachE.id });
    verify('F5I-03a', 'coach asignado escribe en atleta SIN programa', 'GUARDADO', outcomeOf(await upd(A.coachE.client, R.profileId, { custom_macros: macros(61) })));
    verify('F5I-03b', 'coach asignado en atleta CON programa', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(62) })));
    verify('F5I-03c', 'atleta CON programa', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.ath1.client, ATH1, { food_preferences: { q: 1 } })));
  });

  test('F5I-04 rol instalador SIN privilegios de tabla: la migración se aborta y no deja nada', async () => {
    uninstallLegacyGuard();
    asSuperuser("create role zz_f5_plain nologin; grant zz_f5_plain to postgres; grant usage, create on schema private to zz_f5_plain; grant trigger on public.athletes_profile, public.athlete_programs to zz_f5_plain;");
    const r = await installAs('zz_f5_plain');
    verify('F5I-04a', 'la instalación falla con la precondición de privilegios', 'GENESIS_F5_PRECONDITION: privilegios de tabla', /GENESIS_F5_PRECONDITION: el rol instalador zz_f5_plain no tiene los privilegios de tabla/.test(r.err) ? 'GENESIS_F5_PRECONDITION: privilegios de tabla' : `código ${r.code}: ${r.err.slice(0, 120)}`, r.code !== 0 && /no tiene los privilegios de tabla/.test(r.err));
    verify('F5I-04b', 'no quedó ningún objeto de la propuesta', 'false', String(legacyGuardInstalled()));
  });

  test('F5I-05 rol instalador con privilegios pero que NO ignora RLS: la migración se aborta y no deja nada', async () => {
    asSuperuser(grantTables('zz_f5_plain'));
    const r = await installAs('zz_f5_plain');
    verify('F5I-05a', 'la instalación falla con la precondición de RLS', 'GENESIS_F5_PRECONDITION: no ignora RLS', /no ignora RLS/.test(r.err) ? 'GENESIS_F5_PRECONDITION: no ignora RLS' : `código ${r.code}: ${r.err.slice(0, 120)}`, r.code !== 0 && /no ignora RLS/.test(r.err));
    verify('F5I-05b', 'no quedó ningún objeto de la propuesta', 'false', String(legacyGuardInstalled()));
  });

  test('F5I-06 rol instalador distinto de postgres que sí ignora RLS (BYPASSRLS): instala, es el propietario y todo funciona', async () => {
    asSuperuser(`create role zz_f5_bypass nologin bypassrls; grant zz_f5_bypass to postgres; grant usage, create on schema private to zz_f5_bypass; grant trigger on public.athletes_profile, public.athlete_programs to zz_f5_bypass; ${grantTables('zz_f5_bypass')}`);
    const r = await installAs('zz_f5_bypass');
    verify('F5I-06a', 'la instalación termina sin error', '0', String(r.code), r.code === 0);
    verify('F5I-06b', 'propietario efectivo de las funciones', 'zz_f5_bypass', ownerOf());
    const bad = checks().filter((c) => !c.ok);
    verify('F5I-06c', 'comprobaciones de solo lectura con ese propietario', '0 fallos', `${bad.length} fallos ${bad.map((b) => b.id).join('; ')}`, bad.length === 0);
    const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'inst2', coachUserId: A.coachE.id });
    verify('F5I-06d', 'coach escribe en atleta SIN programa', 'GUARDADO', outcomeOf(await upd(A.coachE.client, R.profileId, { custom_macros: macros(63) })));
    verify('F5I-06e', 'coach en atleta CON programa', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(64) })));
    const g = await asAuthenticated(A.ath1.id, 'select private.guard_athlete_legacy_nutrition();');
    verify('F5I-06f', 'authenticated no puede llamar a la función de trigger', 'error', g.code === 3 ? 'error' : `sin error: ${g.out}`, g.code === 3);
  });

  test('F5I-07 propietario que NO ignora RLS (cambiado a mano tras instalar): lo detectan las comprobaciones; se registra el comportamiento', async () => {
    uninstallLegacyGuard();
    installLegacyGuard();
    asSuperuser(`grant usage, create on schema private to zz_f5_plain; ${grantTables('zz_f5_plain')}
alter function private.guard_athlete_legacy_nutrition() owner to zz_f5_plain;
alter function private.lock_athlete_for_program() owner to zz_f5_plain;`);
    const rows = checks();
    const bad = rows.filter((c) => !c.ok);
    verify('F5I-07a', 'las comprobaciones detectan el propietario sin RLS (C03 con FALLA)', 'C03 falla', bad.some((b) => b.id.startsWith('C03')) ? 'C03 falla' : `fallos: ${bad.map((b) => b.id).join('; ') || 'ninguno'}`, bad.some((b) => b.id.startsWith('C03')));
    const R = await addAthleteWithoutProgram({ env: boot.env, run: RUN, label: 'inst3', coachUserId: A.coachE.id });
    observe('F5I-07b', 'propietario sin RLS, coach asignado en atleta CON programa (API)', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(65) })));
    observe('F5I-07c', 'propietario sin RLS, atleta CON programa (API)', outcomeOf(await upd(A.ath1.client, ATH1, { food_preferences: { w: 1 } })));
    observe('F5I-07d', 'propietario sin RLS, coach asignado en atleta SIN programa (API)', outcomeOf(await upd(A.coachE.client, R.profileId, { custom_macros: macros(66) })));
    const ins = (() => { try { sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
      select '${R.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days';`); return 'insertado'; } catch (e) { return `error: ${e.message.slice(0, 110)}`; } })();
    observe('F5I-07e', 'propietario sin RLS, alta directa de programa (disparador de bloqueo)', ins);
    observe('F5I-07f', 'tras ese alta, escritura del coach en el mismo atleta (API)', outcomeOf(await upd(A.coachE.client, R.profileId, { custom_macros: macros(67) })));
    sql(`delete from public.athlete_programs where athlete_id='${R.profileId}';`);
  });

  test('F5I-08 reversión: retira los objetos y los roles de prueba y restaura la instalación normal', () => {
    uninstallLegacyGuard();
    verify('F5I-08a', 'tras la reversión no queda ningún objeto', 'false', String(legacyGuardInstalled()));
    dropRoles();
    verify('F5I-08b', 'roles de prueba retirados', '0', sql("select count(*) from pg_roles where rolname like 'zz_f5_%';")[0][0]);
    installLegacyGuard();
    const bad = checks().filter((c) => !c.ok);
    verify('F5I-08c', 'instalación normal restaurada y comprobaciones OK', '0 fallos', `${bad.length} fallos`, bad.length === 0 && ownerOf() === 'postgres');
  });

  test('F5I-09 rutas hacia athlete_programs: solo la RPC definidora escribe; el acceso directo de authenticated lo corta el privilegio (remoto) o la RLS', async () => {
    const info = checks().find((c) => c.id.startsWith('C13'));
    observe('F5I-09a', 'privilegios de tabla de escritura en el laboratorio (alineado con el remoto: solo SELECT, migración 002b6d)', info?.detail);
    const prog = sql(`select id from public.athlete_programs where athlete_id='${ATH1}' limit 1;`)[0][0];
    const coachProfile = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    const ins = await asAuthenticated(A.coachE.id, `insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
      values ('${ATH1}', '${coachProfile}', 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now(), now() + interval '56 days');`);
    // Laboratorio alineado con el remoto: authenticated no tiene INSERT (antes lo rechazaba la RLS). Se aceptan las dos barreras y se informa cuál actuó.
    const barrier = /permission denied/.test(ins.err) ? 'rechazado por privilegio de tabla' : /row-level security/.test(ins.err) ? 'rechazado por RLS' : `código ${ins.code}: ${ins.err.slice(0, 90)}`;
    verify('F5I-09b', 'INSERT directo de un coach autorizado (rol authenticated)', 'rechazado por privilegio de tabla', barrier, ins.code !== 0 && barrier.startsWith('rechazado por privilegio'));
    const upd2 = await asAuthenticated(A.coachE.id, `with u as (update public.athlete_programs set service_focus = 'TRAINING' where id = '${prog}' returning 1) select 'filas=' || count(*) from u;`);
    const noEffect = (r) => (r.code !== 0 && /permission denied/.test(r.err)) || (r.code === 0 && r.out.includes('filas=0'));
    verify('F5I-09c', 'UPDATE directo de un coach autorizado (rol authenticated): sin efecto (privilegio denegado o 0 filas)', 'sin efecto', noEffect(upd2) ? 'sin efecto' : `código ${upd2.code}: ${upd2.out.slice(-60)}`, noEffect(upd2));
    const del = await asAuthenticated(A.coachE.id, `with d as (delete from public.athlete_programs where id = '${prog}' returning 1) select 'filas=' || count(*) from d;`);
    verify('F5I-09d', 'DELETE directo de un coach autorizado (rol authenticated): sin efecto (privilegio denegado o 0 filas)', 'sin efecto', noEffect(del) ? 'sin efecto' : `código ${del.code}: ${del.out.slice(-60)}`, noEffect(del));
    verify('F5I-09e', 'el programa sigue intacto', 'true', String(sql(`select service_focus = 'BOTH' from public.athlete_programs where id='${prog}';`)[0][0] === 't'));
  });

  // Referencias de integridad: cada cambio de estado se compara solo con el instante inmediatamente anterior (sin escrituras de
  // prueba entre medias). Los datos que las pruebas anteriores modificaron no se comparan con referencias anteriores a ellas.
  const rowsDigest = () => sql("select md5(coalesce((select jsonb_agg(to_jsonb(t) order by id)::text from public.athletes_profile t), '') || coalesce((select jsonb_agg(to_jsonb(p) order by id)::text from public.athlete_programs p), ''));")[0][0];

  test('F5I-10 opción «desactivar»: conserva funciones y el otro disparador, la guarda deja de actuar, y se reactiva', async () => {
    const before = rowsDigest();
    sql('alter table public.athletes_profile disable trigger trg_guard_athlete_legacy_nutrition;');
    verify('F5I-10a', 'datos idénticos justo antes y justo después de desactivar', before, rowsDigest());
    const bad = reversal('disabled').filter((c) => !c.ok);
    verify('F5I-10b', 'comprobaciones de la opción «desactivar»', '0 fallos', `${bad.length} fallos ${bad.map((b) => b.id).join('; ')}`, bad.length === 0);
    verify('F5I-10c', 'las comprobaciones de instalación completa detectan el cambio (C08 con FALLA)', 'C08 falla', checks().some((c) => !c.ok && c.id.startsWith('C08')) ? 'C08 falla' : 'no detectado', checks().some((c) => !c.ok && c.id.startsWith('C08')));
    verify('F5I-10d', 'consecuencia: con el disparador desactivado, el coach SÍ guarda en un atleta con programa', 'GUARDADO', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(71) })));
    sql('alter table public.athletes_profile enable trigger trg_guard_athlete_legacy_nutrition;');
    const bad2 = checks().filter((c) => !c.ok);
    verify('F5I-10e', 'tras reactivar, comprobaciones de instalación OK', '0 fallos', `${bad2.length} fallos`, bad2.length === 0);
    verify('F5I-10f', 'tras reactivar, el rechazo vuelve', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(72) })));
  });

  test('F5I-11 opción «reversión completa»: elimina los objetos de la propuesta y se reinstala', async () => {
    const before = rowsDigest();
    uninstallLegacyGuard();
    verify('F5I-11a', 'datos idénticos justo antes y justo después de la reversión completa', before, rowsDigest());
    const bad = reversal('full').filter((c) => !c.ok);
    verify('F5I-11b', 'comprobaciones de la opción «reversión completa»', '0 fallos', `${bad.length} fallos ${bad.map((b) => b.id).join('; ')}`, bad.length === 0);
    verify('F5I-11c', 'las comprobaciones de «desactivar» NO valen aquí (R10 con FALLA)', 'R10 falla', reversal('disabled').some((c) => !c.ok && c.id.startsWith('R10')) ? 'R10 falla' : 'no detectado', reversal('disabled').some((c) => !c.ok && c.id.startsWith('R10')));
    verify('F5I-11d', 'consecuencia: sin la propuesta, el coach SÍ guarda en un atleta con programa', 'GUARDADO', outcomeOf(await upd(A.coachE.client, ATH1, { custom_macros: macros(73) })));
    installLegacyGuard();
    const bad2 = checks().filter((c) => !c.ok);
    verify('F5I-11e', 'tras reinstalar, comprobaciones de instalación OK', '0 fallos', `${bad2.length} fallos`, bad2.length === 0);
  });
  test('F5I-12 el Super Admin desde el navegador NO está exento: la guarda lo rechaza como a cualquier otro rol authenticated', async () => {
    const before = sql(`select md5(custom_macros::text) from public.athletes_profile where id='${ATH1}';`)[0][0];
    verify('F5I-12a', 'Super Admin (rol authenticated) guarda custom_macros de un atleta con programa de nutrición', 'ERROR:GENESIS_NUTRITION_LEGACY_FROZEN', outcomeOf(await upd(A.sa.client, ATH1, { custom_macros: macros(81) })));
    verify('F5I-12b', 'y el dato no cambió', before, sql(`select md5(custom_macros::text) from public.athletes_profile where id='${ATH1}';`)[0][0]);
  });
});

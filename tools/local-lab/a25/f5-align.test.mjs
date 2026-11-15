// F5 - alineación de privilegios del laboratorio con el remoto (align-remote-privileges.sql): validación de firmas completas,
// control de destino, transacción única (nada a medias) y comprobación de privilegios EFECTIVOS (PUBLIC y herencia de roles).
// Solo genesis-a25, sin datos de usuarios; los roles temporales son ficticios y se retiran. Al terminar deja el laboratorio alineado.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { assertTarget, record, results, runSession, sql, writeReport } from './harness.mjs';

const RUN = randomBytes(3).toString('hex');
const SCRIPT = readFileSync(new URL('./align-remote-privileges.sql', import.meta.url), 'utf8');
const TARGET = "set genesis.align_target = 'genesis-a25';\n";
const ACTIVATE = 'genesis_coach_activate_athlete_program(p_athlete_id uuid, p_package_tier text, p_service_focus text, p_duration_value integer, p_duration_unit text, p_starts_at timestamp with time zone)';
const SETTLE = 'genesis_settle_push_delivery(p_job_id uuid, p_expected_attempt_count integer, p_outcome text, p_http_status integer, p_error_code text, p_retry_after_seconds integer)';
const OID_ACT = "(select oid from pg_proc where pronamespace='public'::regnamespace and proname='genesis_coach_activate_athlete_program')";
const OID_SET = "(select oid from pg_proc where pronamespace='public'::regnamespace and proname='genesis_settle_push_delivery')";
const ROLES = ['zz_f5_align_member'];

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const run = (text) => runSession(text);
const asDigest = () => sql(`select md5(
  coalesce((select string_agg(c.relname || ':' || coalesce(c.relacl::text, '-'), ',' order by c.relname) from pg_class c where c.oid in ('public.athlete_programs'::regclass, 'public.athletes_profile'::regclass)), '') ||
  coalesce((select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || coalesce(p.proacl::text, '-'), ',' order by p.proname, pg_get_function_identity_arguments(p.oid)) from pg_proc p where p.pronamespace = 'public'::regnamespace), ''));`)[0][0];
// Consulta INDEPENDIENTE del script (no reutiliza su lógica): privilegios efectivos clave.
const effective = () => sql(`select
  has_table_privilege('anon','public.athlete_programs','SELECT') || '/' || has_table_privilege('anon','public.athlete_programs','INSERT') || '/' ||
  has_table_privilege('authenticated','public.athlete_programs','SELECT') || '/' || has_table_privilege('authenticated','public.athlete_programs','INSERT') || '/' ||
  has_table_privilege('authenticated','public.athlete_programs','UPDATE') || '/' || has_table_privilege('authenticated','public.athletes_profile','UPDATE') || '/' ||
  has_table_privilege('anon','public.athletes_profile','UPDATE') || '/' ||
  has_function_privilege('anon',${OID_ACT},'EXECUTE') || '/' || has_function_privilege('authenticated',${OID_ACT},'EXECUTE') || '/' ||
  has_function_privilege('authenticated',${OID_SET},'EXECUTE') || '/' || has_function_privilege('service_role',${OID_SET},'EXECUTE');`)[0][0];
const ALIGNED = 'false/false/true/false/false/true/false/false/true/false/true';
const dropRoles = () => sql(ROLES.map((r) => `do $$ begin if exists (select 1 from pg_roles where rolname='${r}') then execute 'drop owned by ${r} cascade'; execute 'drop role ${r}'; end if; end $$;`).join('\n'));
const normal = () => run(TARGET + SCRIPT);
// Deriva el estado de partida: privilegios más amplios que los del remoto, que el script debe corregir.
const DRIFT = `grant insert, update on public.athlete_programs to authenticated;
  grant select on public.athlete_programs to anon;
  grant execute on function public.${ACTIVATE} to anon;
  grant execute on function public.${ACTIVATE} to public;
  grant execute on function public.${SETTLE} to authenticated;`;

describe('F5 alineación de privilegios con el remoto (genesis-a25)', () => {
  before(() => { assertTarget(); dropRoles(); });
  after(async () => {
    try { dropRoles(); } catch (e) { console.log('limpieza:', e.message); }
    const r = await normal();
    console.log(`restauración final: ${/ALINEACION_VERIFICADA/.test(r.out) ? 'alineado' : `NO alineado: ${r.err.slice(0, 120)}`}`);
    console.log(`RESUMEN F5 ALINEACIÓN RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Informe: ${writeReport(`f5align-${RUN}`)}`);
  });

  test('AL-01 sin declarar el destino, el script se niega y no cambia nada', async () => {
    sql(DRIFT);
    const before = asDigest();
    const r = await run(SCRIPT);
    verify('AL-01a', 'falla con ALINEACION_RECHAZADA por destino', 'rechazado', r.code !== 0 && /ALINEACION_RECHAZADA: destino no identificado/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 100)}`);
    verify('AL-01b', 'privilegios idénticos tras el rechazo (nada cambió)', before, asDigest());
    const w = await run(`set genesis.align_target = 'genesis-local-lab';\n${SCRIPT}`);
    verify('AL-01c', 'un destino con otro nombre también se rechaza', 'rechazado', w.code !== 0 && /ALINEACION_RECHAZADA/.test(w.err) ? 'rechazado' : `código ${w.code}`);
    verify('AL-01d', 'y tampoco cambió nada', before, asDigest());
  });

  test('AL-02 ejecución normal: corrige privilegios más amplios (incl. PUBLIC) y los verifica; es idempotente', async () => {
    verify('AL-02a', 'estado de partida con privilegios más amplios', 'distinto del remoto', effective() !== ALIGNED ? 'distinto del remoto' : 'ya alineado');
    const r = await normal();
    verify('AL-02b', 'el script termina con ALINEACION_VERIFICADA y 29 funciones', 'ALINEACION_VERIFICADA|funciones=29', /ALINEACION_VERIFICADA\|funciones=29/.test(r.out) ? 'ALINEACION_VERIFICADA|funciones=29' : `código ${r.code}: ${(r.out + r.err).slice(0, 120)}`);
    verify('AL-02c', 'consulta independiente: privilegios efectivos como el remoto', ALIGNED, effective());
    const once = asDigest();
    const r2 = await normal();
    verify('AL-02d', 'segunda ejecución: igual resultado y mismos privilegios (idempotente)', 'verificado', /ALINEACION_VERIFICADA/.test(r2.out) && asDigest() === once ? 'verificado' : 'distinto');
  });

  test('AL-03 firma ausente: el script se detiene y no deja una alineación parcial', async () => {
    sql(DRIFT);
    const before = asDigest();
    const mutated = SCRIPT.replace('$sig$genesis_coach_activate_athlete_program(', '$sig$genesis_coach_activate_athlete_program_inexistente(');
    verify('AL-03a', 'la mutación cambió el script', 'true', String(mutated !== SCRIPT));
    const r = await run(TARGET + mutated);
    verify('AL-03b', 'rechazado: la firma esperada falta y la real queda como inesperada', 'rechazado', r.code !== 0 && /ausentes=\[ genesis_coach_activate_athlete_program_inexistente/.test(r.err) && /inesperadas=\[ genesis_coach_activate_athlete_program\(/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 140)}`);
    verify('AL-03c', 'ningún privilegio cambió (ni siquiera los de funciones y tablas válidas)', before, asDigest());
    await normal();
  });

  test('AL-04 firma incorrecta (tipo de argumento distinto): se rechaza sin cambios', async () => {
    sql(DRIFT);
    const before = asDigest();
    const mutated = SCRIPT.replace('$sig$genesis_coach_activate_athlete_program(p_athlete_id uuid,', '$sig$genesis_coach_activate_athlete_program(p_athlete_id text,');
    verify('AL-04a', 'la mutación cambió el script', 'true', String(mutated !== SCRIPT));
    const r = await run(TARGET + mutated);
    verify('AL-04b', 'rechazado por ausente/inesperada', 'rechazado', r.code !== 0 && /ALINEACION_RECHAZADA: ausentes=\[ genesis_coach_activate_athlete_program\(p_athlete_id text/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 140)}`);
    verify('AL-04c', 'ningún privilegio cambió', before, asDigest());
    await normal();
  });

  test('AL-05 función inesperada o firma duplicada en la lista: se rechaza sin cambios', async () => {
    sql(DRIFT);
    const before = asDigest();
    sql('create function public.zz_f5_align_unexpected() returns int language sql as $$ select 1 $$;');
    try {
      const r = await run(TARGET + SCRIPT);
      verify('AL-05a', 'una sobrecarga/función nueva en public se detecta como inesperada', 'rechazado', r.code !== 0 && /inesperadas=\[ zz_f5_align_unexpected\(\)/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 140)}`);
    } finally {
      sql('drop function if exists public.zz_f5_align_unexpected();');
    }
    verify('AL-05b', 'ningún privilegio cambió', before, asDigest());
    const dupe = SCRIPT.replace(/(\(\$sig\$[^$]+\$sig\$, '[ASA]+'\))/, '$1,\n    $1');
    verify('AL-05c', 'la mutación duplicó una firma', 'true', String(dupe !== SCRIPT));
    const r2 = await run(TARGET + dupe);
    verify('AL-05d', 'firma duplicada en la lista: rechazada', 'rechazado', r2.code !== 0 && /duplicate key|ALINEACION_RECHAZADA/.test(r2.err) ? 'rechazado' : `código ${r2.code}: ${r2.err.slice(0, 120)}`);
    verify('AL-05e', 'ningún privilegio cambió', before, asDigest());
    await normal();
  });

  test('AL-06 permiso efectivo inesperado por herencia de rol: la comprobación posterior falla y se revierte todo', async () => {
    dropRoles();
    sql(DRIFT);
    sql(`create role zz_f5_align_member nologin; grant execute on function public.${SETTLE} to zz_f5_align_member; grant zz_f5_align_member to authenticated;`);
    const before = asDigest();
    const r = await normal();
    verify('AL-06a', 'falla con ALINEACION_NO_COMPLETADA y señala EXECUTE de authenticated', 'rechazado', r.code !== 0 && /ALINEACION_NO_COMPLETADA/.test(r.err) && /EXECUTE genesis_settle_push_delivery\([^;]*authenticated esperado=f/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 160)}`);
    verify('AL-06b', 'sin salida «verificado» y sin privilegios cambiados (se revirtió, también lo que sí era corregible)', before, asDigest());
    verify('AL-06c', 'el script no imprimió ALINEACION_VERIFICADA', 'false', String(/ALINEACION_VERIFICADA/.test(r.out)));
    dropRoles();
    verify('AL-06d', 'sin la herencia indebida, la ejecución normal vuelve a verificarse', 'verificado', /ALINEACION_VERIFICADA/.test((await normal()).out) ? 'verificado' : 'falla');
  });

  test('AL-07 permiso efectivo inesperado en tabla por rol heredado: se rechaza; el privilegio por columna se corrige', async () => {
    dropRoles();
    sql(`create role zz_f5_align_member nologin; grant insert on public.athlete_programs to zz_f5_align_member; grant zz_f5_align_member to authenticated;`);
    const before = asDigest();
    const r = await normal();
    verify('AL-07a', 'INSERT heredado de authenticated sobre athlete_programs detectado', 'rechazado', r.code !== 0 && /ALINEACION_NO_COMPLETADA/.test(r.err) && /tabla athlete_programs authenticated INSERT esperado=f/.test(r.err) ? 'rechazado' : `código ${r.code}: ${r.err.slice(0, 160)}`);
    verify('AL-07b', 'sin cambios', before, asDigest());
    dropRoles();
    // REVOKE sobre la tabla también retira los privilegios por columna: el script corrige este caso y lo verifica (no falla).
    sql('grant update (coach_id) on public.athlete_programs to authenticated;');
    const colBefore = sql("select has_column_privilege('authenticated','public.athlete_programs','coach_id','UPDATE');")[0][0];
    const r2 = await normal();
    verify('AL-07c', 'UPDATE por columna concedido a mano: el script lo retira y verifica', 't -> f', `${colBefore} -> ${sql("select has_column_privilege('authenticated','public.athlete_programs','coach_id','UPDATE');")[0][0]}`, colBefore === 't' && /ALINEACION_VERIFICADA/.test(r2.out));
  });
});

// F5.4 D5 (validación en laboratorio) - la RPC como única vía de escritura de public.daily_logs, SOLO en genesis-a25 y con cuentas ficticias.
// Primero demuestra que el candidato A (solo REVOKE INSERT, UPDATE de authenticated) ROMPE la RPC (SECURITY INVOKER desde 002B6.C.3.A); luego valida el candidato A2 (RPC SECURITY DEFINER + REVOKE), ejecuta V1-V8 de docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md §14.5
// y SIEMPRE revierte al terminar (el laboratorio queda como estaba). V9 (navegador) está en browser/f5-d5-browser.mjs.
// No toca athletes_profile.discipline_metrics ni la propuesta SQL de coexistencia de F5. Nada de esto se aplica en el remoto.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { NOAUTH, addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const read = (f) => readFileSync(resolve(REPO, 'tools/local-lab/a25', f), 'utf8');
// Candidato A: solo REVOKE (se demuestra que rompe la RPC). Candidato A2: RPC SECURITY DEFINER + REVOKE (el que se valida en V1-V8).
const A_APPLY = read('d5-A-revoke-only.apply.sql');
const A_REVERT = read('d5-A-revoke-only.revert.sql');
const APPLY = read('d5-A2-definer-revoke.apply.sql');
const REVERT = read('d5-A2-definer-revoke.revert.sql');
let A; let env; let ath1User; let ath2User;
let S0; let S1; let applied = false; let hist0;
const cleanupUsers = [];

const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const meal = (n, status = 'YES') => ({ meal_num: n, status, photo_path: null });
const payload = (meals) => ({ time_zone: 'America/Bogota', metrics: { water: '2', sleep: '7', steps: '1000' }, training: { completed: 'YES', difficulty_note: '' }, meals });
const rpc = async (client, meals) => {
  const r = await client.rpc('save_daily_discipline_checkin', { p_payload: payload(meals) });
  return { ok: !r.error, message: r.error?.message ?? null, row: Array.isArray(r.data) ? r.data[0] : r.data };
};
const apply = () => { sql(APPLY); applied = true; };
const revert = () => { sql(REVERT); applied = false; };

// Instantánea de catálogo de public.daily_logs (privilegios por rol y por columna, políticas, disparadores, RLS, columnas, restricciones y cuerpos de función).
const snapshot = () => sql(`
with t as (select 'public.daily_logs'::regclass as oid)
select * from (
  select 'ACL|' || case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end || '|' || x.privilege_type || '|' || x.is_grantable::text as l
    from pg_class c, aclexplode(c.relacl) x where c.oid = (select oid from t)
  union all
  select 'PRIV|' || r || '|' || (case when has_table_privilege(r, (select oid from t), 'SELECT') then 'S' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'INSERT') then 'I' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'UPDATE') then 'U' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'DELETE') then 'D' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'TRUNCATE') then 'T' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'REFERENCES') then 'R' else '-' end)
    || (case when has_table_privilege(r, (select oid from t), 'TRIGGER') then 'G' else '-' end)
    from unnest(array['anon','authenticated','service_role','authenticator','postgres']) r
  union all
  select 'COLPRIV|' || r || '|' || p || '|' || count(*) filter (where has_column_privilege(r, (select oid from t), a.attname, p))::text || ' of ' || count(*)::text
    from unnest(array['anon','authenticated']) r, unnest(array['INSERT','UPDATE']) p, pg_attribute a
    where a.attrelid = (select oid from t) and a.attnum > 0 and not a.attisdropped group by r, p
  union all
  select 'COLACL|' || a.attname || '|' || a.attacl::text from pg_attribute a
    where a.attrelid = (select oid from t) and a.attacl is not null and a.attacl::text <> '{}'
  union all
  select 'POL|' || policyname || '|' || cmd || '|' || roles::text || '|' || left(md5(coalesce(qual, '') || coalesce(with_check, '')), 8) from pg_policies where schemaname = 'public' and tablename = 'daily_logs'
  union all
  select 'TRG|' || tgname || '|' || tgenabled::text from pg_trigger where tgrelid = (select oid from t) and not tgisinternal
  union all
  select 'RLS|' || relrowsecurity::text || '|' || relforcerowsecurity::text from pg_class where oid = (select oid from t)
  union all
  select 'COLS|' || left(md5(string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attname)), 8)
    from pg_attribute a where a.attrelid = (select oid from t) and a.attnum > 0 and not a.attisdropped
  union all
  select 'CON|' || conname || '|' || left(md5(pg_get_constraintdef(oid)), 8) from pg_constraint where conrelid = (select oid from t)
  union all
  select 'FN|' || n.nspname || '.' || p.proname || '|' || left(md5(pg_get_functiondef(p.oid)), 8) || '|' || pg_get_userbyid(p.proowner) || '|' || p.prosecdef::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('public','save_daily_discipline_checkin'), ('private','guard_daily_log_write'), ('public','get_coach_roster_activity'))
) s order by l;`).map((r) => r.join('|'));

const histRows = (uid) => sql(`select log_date::text || '|' || md5(habits_data::text) from public.daily_logs where user_id='${uid}' and log_date < '2026-02-01' order by log_date;`).map((r) => r.join('|')).join(';');
const insertHistoric = (uid) => sql(`
insert into public.daily_logs (user_id, log_date, compliance_score, habits_data) values
 ('${uid}', '2026-01-10', null, '{"schema_version":2,"source":"MANUAL_DISCIPLINE","metrics":{"water":"2","sleep":"7","steps":"1000"},"training":{"completed":"YES","difficulty_note":""},"meals":[{"meal_num":1,"status":"YES","photo_url":"https://ficticio.invalid/storage/v1/object/public/athlete_evidence/x/daily_meals/a.jpg"},{"meal_num":2,"status":"NO"},{"meal_num":3,"status":"PENDING"},{"meal_num":4,"status":"PARTIAL"},{"meal_num":5,"status":"YES"}],"last_updated":"2026-01-10T12:00:00Z"}'),
 ('${uid}', '2026-01-11', null, '{"schema_version":3,"source":"MANUAL_DISCIPLINE","time_zone":"America/Bogota","metrics":{"water":2,"sleep":7,"steps":1000},"training":{"completed":"PARTIAL","difficulty_note":null},"meals":[{"meal_num":1,"status":"YES","photo_path":null},{"meal_num":2,"status":"YES","photo_path":null},{"meal_num":3,"status":"NO","photo_path":null},{"meal_num":4,"status":"PENDING","photo_path":null},{"meal_num":5,"status":"PENDING","photo_path":null}],"last_updated":"2026-01-11T12:00:00Z"}'),
 ('${uid}', '2026-01-12', null, '{"schema_version":3,"source":"MANUAL_DISCIPLINE","time_zone":"America/Bogota","metrics":{"water":3,"sleep":8,"steps":2000},"training":{"completed":"YES","difficulty_note":"ficticio"},"meals":[{"meal_num":1,"status":"YES","photo_path":"00000000-0000-4000-8000-000000000001/daily_meals/ficticio.jpg"},{"meal_num":2,"status":"YES","photo_path":null},{"meal_num":3,"status":"YES","photo_path":null},{"meal_num":4,"status":"YES","photo_path":null},{"meal_num":5,"status":"YES","photo_path":null}],"last_updated":"2026-01-12T12:00:00Z"}');`);
const forged = { schema_version: 3, source: 'MANUAL_DISCIPLINE', time_zone: 'America/Bogota', meals: [{ meal_num: 1, status: 'YES' }], received_at: '2000-01-01T00:00:00Z', evidence_state: 'RECEIVED' };
const forgedRows = (uid) => Number(sql(`select count(*) from public.daily_logs where user_id='${uid}' and habits_data ? 'received_at';`)[0][0]);

describe('F5.4 D5: RPC como única vía de escritura de daily_logs (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    const boot = await bootstrapLab({ run: `d5${RUN}`, probe: false });
    ({ A, env } = boot);
    ath1User = A.ath1.id; ath2User = A.ath2.id;
    const open = sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text, has_table_privilege('authenticated','public.daily_logs','UPDATE')::text;`)[0].join('/');
    assert.equal(open, 'true/true', `el laboratorio no está en el estado inicial (INSERT/UPDATE de authenticated = ${open}); ejecutar la reversión antes`);
    S0 = snapshot();
    sql(`delete from public.daily_logs where user_id in ('${ath1User}','${ath2User}');`);
    insertHistoric(ath1User);
    hist0 = histRows(ath1User);
  });
  after(() => {
    try { if (applied || sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text;`)[0][0] === 'false') revert(); } catch (e) { console.log('reversión final:', e.message); }
    try { sql(`delete from public.daily_logs where user_id in ('${ath1User}','${ath2User}'); update public.athletes_profile set discipline_metrics=null where user_id in ('${ath1User}','${ath2User}');`); } catch (e) { console.log('limpieza:', e.message); }
    const final = (() => { try { return snapshot().join('\n') === S0.join('\n') ? 'IGUAL al inicial' : 'DISTINTO del inicial'; } catch { return 'no comprobado'; } })();
    console.log(`RESUMEN F5.4 D5 RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Catálogo final ${final}. Informe: ${writeReport(`f5d5-${RUN}`)}`);
  });

  test('V0 línea base abierta: antes del cambio el atleta SÍ escribe directo (la vía que D5 cierra)', async () => {
    const ins = await A.ath1.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V0a', 'INSERT directo con received_at/evidence_state inventados lo acepta la tabla (estado inicial)', '1 fila/sin error', `${ins.data?.length ?? 0} fila/${ins.error ? ins.error.message : 'sin error'}`);
    const upd = await A.ath1.client.from('daily_logs').update({ habits_data: { ...forged, extra: 'x' } }).eq('user_id', ath1User).eq('log_date', '2026-01-02').select('log_date');
    verify('V0b', 'UPDATE directo también', '1 fila/sin error', `${upd.data?.length ?? 0} fila/${upd.error ? upd.error.message : 'sin error'}`);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date='2026-01-02';`);
    verify('V0c', 'fixtures históricos intactos tras la prueba de línea base', hist0, histRows(ath1User));
  });

  test('V1x candidato A (solo REVOKE): la RPC, que es SECURITY INVOKER, deja de poder guardar', async () => {
    verify('V1x.0', 'estado inicial: la RPC es SECURITY INVOKER con search_path vacío (comprobado también en el remoto, solo lectura)', 'false', sql(`select prosecdef::text from pg_proc where oid='public.save_daily_discipline_checkin(jsonb)'::regprocedure;`)[0][0]);
    sql(A_APPLY);
    const r = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n)));
    const rows = sql(`select count(*) from public.daily_logs where user_id='${ath1User}' and log_date >= '2026-02-01';`)[0][0];
    verify('V1x.1', 'con solo el REVOKE, la RPC falla con permiso denegado y no guarda nada', 'false/permission denied/0', `${r.ok}/${(r.message ?? '').match(/permission denied/) ? 'permission denied' : r.message}/${rows}`, !r.ok && /permission denied/.test(r.message ?? '') && rows === '0');
    sql(A_REVERT);
    const back = sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text;`)[0][0];
    verify('V1x.2', 'revertido el candidato A, el privilegio vuelve y la RPC guarda de nuevo', 'true/true', `${back}/${(await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n)))).ok}`);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date >= '2026-02-01'; update public.athletes_profile set discipline_metrics=null where user_id='${ath1User}';`);
    const same = snapshot().join('\n') === S0.join('\n');
    verify('V1x.3', 'el catálogo vuelve a ser idéntico al inicial', 'true', String(same), same);
  });

  test('V1 el guardado legítimo por la RPC sigue funcionando tras revocar INSERT/UPDATE', async () => {
    apply();
    verify('V1.0a', 'candidato A2: la RPC pasa a SECURITY DEFINER (propietaria postgres)', 'true/postgres', sql(`select p.prosecdef::text, pg_get_userbyid(p.proowner) from pg_proc p where p.oid='public.save_daily_discipline_checkin(jsonb)'::regprocedure;`)[0].join('/'));
    verify('V1.0', 'tras aplicar, authenticated pierde INSERT y UPDATE y conserva SELECT y DELETE', 'false/false/true/true',
      sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text, has_table_privilege('authenticated','public.daily_logs','UPDATE')::text, has_table_privilege('authenticated','public.daily_logs','SELECT')::text, has_table_privilege('authenticated','public.daily_logs','DELETE')::text;`)[0].join('/'));
    for (const [label, who, user] of [['ELITE (atleta 1)', A.ath1, ath1User], ['IGNICION (atleta 2)', A.ath2, ath2User]]) {
      const four = await rpc(who.client, [1, 2, 3, 4].map((n) => meal(n)));
      verify(`V1a ${label}`, 'la regla de 5 comidas sigue vigente (4 se rechazan)', 'false/exactly 5', `${four.ok}/${(four.message ?? '').match(/exactly 5/) ? 'exactly 5' : four.message}`);
      const five = await rpc(who.client, [1, 2, 3, 4, 5].map((n) => meal(n, n === 1 ? 'YES' : 'PENDING')));
      verify(`V1b ${label}`, 'la RPC guarda 5 comidas', 'true', String(five.ok), five.ok);
      const row = sql(`select habits_data->>'schema_version', jsonb_array_length(habits_data->'meals'), (select (discipline_metrics = d.habits_data)::text from public.athletes_profile p where p.user_id = d.user_id) from public.daily_logs d where d.user_id='${user}' and d.log_date >= '2026-02-01';`)[0];
      verify(`V1c ${label}`, 'schema_version 3, 5 comidas y copia idéntica en discipline_metrics (sin cambios de comportamiento)', '3/5/true', row.join('/'));
      const again = await rpc(who.client, [1, 2, 3, 4, 5].map((n) => meal(n, 'NO')));
      const rows = sql(`select count(*), (habits_data->'meals'->0->>'status') from public.daily_logs where user_id='${user}' and log_date >= '2026-02-01' group by 2;`)[0];
      verify(`V1d ${label}`, 'el segundo guardado reemplaza el registro del día (1 fila, estado 1 = NO)', '1/NO', rows.join('/'), again.ok && rows.join('/') === '1/NO');
    }
    const out = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => ({ meal_num: n, status: 'YES', photo_path: '00000000-0000-4000-8000-0000000000ff/daily_meals/ajena.jpg' })));
    verify('V1e', 'la validación de ámbito de foto de la RPC sigue activa (ruta de otro atleta rechazada)', 'false/outside athlete scope', `${out.ok}/${(out.message ?? '').match(/outside athlete scope|does not exist/) ? 'outside athlete scope' : out.message}`);
    const cta = await rpc(A.coachE.client, [1, 2, 3, 4, 5].map((n) => meal(n)));
    verify('V1f', 'una cuenta que no es atleta sigue sin poder guardar por la RPC', 'false', String(cta.ok), !cta.ok);
    sql(`delete from public.daily_logs where user_id in ('${ath1User}','${ath2User}') and log_date >= '2026-02-01'; update public.athletes_profile set discipline_metrics=null where user_id in ('${ath1User}','${ath2User}');`);
    verify('V1g', 'los históricos de ath1 siguen intactos tras los guardados', hist0, histRows(ath1User));
  });

  test('V2 ambos permisos directos están cerrados y la fila no cambia', async () => {
    const before = histRows(ath1User);
    const ins = await A.ath1.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V2a', 'INSERT directo se rechaza con 42501', '42501', ins.error?.code ?? `sin error (${ins.data?.length} filas)`);
    const upd = await A.ath1.client.from('daily_logs').update({ habits_data: forged }).eq('user_id', ath1User).eq('log_date', '2026-01-11').select('log_date');
    verify('V2b', 'UPDATE directo de habits_data se rechaza con 42501', '42501', upd.error?.code ?? `sin error (${upd.data?.length} filas)`);
    const score = await A.ath1.client.from('daily_logs').update({ compliance_score: 100 }).eq('user_id', ath1User).eq('log_date', '2026-01-11').select('log_date');
    verify('V2c', 'UPDATE directo de compliance_score también', '42501', score.error?.code ?? `sin error (${score.data?.length} filas)`);
    const ups = await A.ath1.client.from('daily_logs').upsert({ user_id: ath1User, log_date: '2026-01-11', habits_data: forged }, { onConflict: 'user_id,log_date' }).select('log_date');
    verify('V2d', 'upsert (INSERT … ON CONFLICT DO UPDATE) también', '42501', ups.error?.code ?? `sin error (${ups.data?.length} filas)`);
    const other = await A.ath2.client.from('daily_logs').insert({ user_id: ath2User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V2e', 'un atleta de plan IGNICION tampoco puede escribir directo', '42501', other.error?.code ?? `sin error (${other.data?.length} filas)`);
    const coach = await A.coachE.client.from('daily_logs').update({ habits_data: forged }).eq('user_id', ath1User).select('log_date');
    verify('V2f', 'el coach asignado sigue sin escribir', '42501', coach.error?.code ?? `sin error (${coach.data?.length} filas)`);
    const anon = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    const an = await anon.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-03', habits_data: forged }).select('log_date');
    verify('V2g', 'anónimo rechazado', 'rechazado', an.error ? 'rechazado' : 'sin error', Boolean(an.error));
    verify('V2h', 'ninguna fila con received_at inventado y los históricos no cambiaron', `0/${before}`, `${forgedRows(ath1User) + forgedRows(ath2User)}/${histRows(ath1User)}`);
    const sa = await A.sa.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-04', habits_data: forged }).select('log_date');
    record('V2i', 'INFORMATIVO: el Super Admin deja de poder escribir directo por PostgREST (sin pantalla que lo use)', 'rechazado', sa.error ? `rechazado ${sa.error.code}` : 'sin error', true);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date in ('2026-01-02','2026-01-03','2026-01-04');`);
  });

  test('V3 discipline_metrics queda FUERA de este cambio: comportamiento sin variación', async () => {
    const own = await A.ath1.client.from('athletes_profile').update({ discipline_metrics: { schema_version: 99, fuera_de_alcance: true } }).eq('user_id', ath1User).select('id');
    verify('V3a', 'el atleta sigue pudiendo escribir su discipline_metrics (no se protege aquí; depende de qué sirva producción)', '1 fila/sin error', `${own.data?.length ?? 0} fila/${own.error ? own.error.message : 'sin error'}`);
    const r = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n)));
    const copy = sql(`select discipline_metrics->>'schema_version' from public.athletes_profile where user_id='${ath1User}';`)[0][0];
    verify('V3b', 'la RPC sigue escribiendo la copia', '3', copy, r.ok && copy === '3');
    const guardFn = sql(`select left(md5(pg_get_functiondef('private.guard_athlete_profile_authority()'::regprocedure)),8);`)[0][0];
    record('V3c', 'INFORMATIVO: cuerpo de la guarda de perfil (no modificado por este cambio)', 'sin cambios', guardFn, true);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date >= '2026-02-01'; update public.athletes_profile set discipline_metrics=null where user_id='${ath1User}';`);
  });

  test('V4 los históricos v2 y v3 siguen legibles por todos los lectores', async () => {
    const own = await A.ath1.client.from('daily_logs').select('log_date, habits_data').eq('user_id', ath1User).order('log_date', { ascending: false });
    verify('V4a', 'el atleta lee sus 3 registros históricos (consulta de MonitoreoDisciplina)', '3', String(own.data?.length ?? own.error?.message));
    const byDate = Object.fromEntries((own.data ?? []).map((r) => [r.log_date, r.habits_data]));
    verify('V4b', 'v2 (con foto_url heredada), v3 sin foto y v3 con foto conservan versión, 5 comidas y rutas', '2/5/true;3/5/null;3/5/true',
      ['2026-01-10', '2026-01-11', '2026-01-12'].map((d) => `${byDate[d]?.schema_version}/${byDate[d]?.meals?.length}/${d === '2026-01-10' ? Boolean(byDate[d]?.meals?.[0]?.photo_url) : d === '2026-01-11' ? byDate[d]?.meals?.[0]?.photo_path : Boolean(byDate[d]?.meals?.[0]?.photo_path)}`).join(';'));
    const coach = await A.coachE.client.from('daily_logs').select('log_date, compliance_score, habits_data, created_at').eq('user_id', ath1User).order('log_date', { ascending: false }).limit(7);
    verify('V4c', 'el coach asignado lee los 3 (consulta de CoachMonitoringPanel)', '3', String(coach.data?.length ?? coach.error?.message));
    const exp = await A.ath1.client.from('daily_logs').select('log_date, compliance_score, habits_data').eq('user_id', ath1User).order('log_date', { ascending: true });
    verify('V4d', 'la exportación lee los 3 en orden ascendente (consulta de exportService)', '2026-01-10,2026-01-11,2026-01-12', (exp.data ?? []).map((r) => r.log_date).join(','));
    const roster = await A.coachE.client.rpc('get_coach_roster_activity');
    const mine = (roster.data ?? []).find((r) => r.athlete_user_id === ath1User);
    verify('V4e', 'get_coach_roster_activity devuelve la última fecha manual (2026-01-12) para el atleta asignado', '2026-01-12', mine?.last_manual_date ?? roster.error?.message);
    const un = await A.coachE2.client.from('daily_logs').select('log_date').eq('user_id', ath1User);
    const ot = await A.ath2.client.from('daily_logs').select('log_date').eq('user_id', ath1User);
    verify('V4f', 'coach no asignado y otro atleta: 0 filas', '0/0', `${un.data?.length ?? un.error?.message}/${ot.data?.length ?? ot.error?.message}`);
    verify('V4g', 'el contenido leído es idéntico al almacenado (hash por fecha)', hist0, histRows(ath1User));
  });

  test('V5 DELETE y baja de cuenta no dependen de INSERT/UPDATE', async () => {
    const own = await A.ath1.client.from('daily_logs').delete().eq('user_id', ath1User).select('log_date');
    verify('V5a', 'el atleta sigue sin poder borrar (0 filas; la RLS no le da DELETE)', '0', String(own.data?.length ?? own.error?.message));
    sql(`insert into public.daily_logs (user_id, log_date, habits_data) values ('${ath1User}', '2026-01-20', '{"schema_version":3,"source":"MANUAL_DISCIPLINE","meals":[]}');`);
    const sa = await A.sa.client.from('daily_logs').delete().eq('user_id', ath1User).eq('log_date', '2026-01-20').select('log_date');
    verify('V5b', 'el Super Admin sigue pudiendo borrar (RLS)', '1', String(sa.data?.length ?? sa.error?.message));
    const U = await addAthleteWithoutProgram({ env, run: `d5${RUN}`, label: 'baja', coachUserId: A.coachE.id });
    cleanupUsers.push(U.id);
    sql(`insert into public.daily_logs (user_id, log_date, habits_data) values ('${U.id}', '2026-01-21', '{"schema_version":3,"source":"MANUAL_DISCIPLINE","meals":[]}');`);
    let cascade;
    try {
      sql(`delete from public.athletes_profile where user_id='${U.id}'; delete from public.users_master where id='${U.id}';`);
      cascade = sql(`select count(*) from public.daily_logs where user_id='${U.id}';`)[0][0];
    } catch (e) { cascade = `error: ${e.message.slice(0, 120)}`; }
    verify('V5c', 'la baja de la cuenta (borrado de users_master) elimina sus registros en cascada', '0', cascade);
    verify('V5d', 'los históricos de ath1 siguen intactos', hist0, histRows(ath1User));
  });

  test('V6 catálogo: solo cambian INSERT y UPDATE de authenticated', async () => {
    S1 = snapshot();
    const added = S1.filter((l) => !S0.includes(l));
    const removed = S0.filter((l) => !S1.includes(l));
    const allowed = /^(ACL\|authenticated\|(INSERT|UPDATE)\||PRIV\|authenticated\||COLPRIV\|authenticated\||FN\|public\.save_daily_discipline_checkin\|)/;
    verify('V6a', 'toda diferencia de catálogo respecto del inicio es de INSERT/UPDATE de authenticated o de la definición de save_daily_discipline_checkin (DEFINER)', 'true', String([...added, ...removed].every((l) => allowed.test(l))), [...added, ...removed].every((l) => allowed.test(l)));
    verify('V6b', 'privilegios efectivos de authenticated: antes SIUD+TRG, después S-D+TRG (ya sin INSERT ni UPDATE; TRUNCATE/REFERENCES/TRIGGER no cambian)', 'PRIV|authenticated|SIUDTRG;PRIV|authenticated|S--DTRG',
      `${S0.find((l) => l.startsWith('PRIV|authenticated'))};${S1.find((l) => l.startsWith('PRIV|authenticated'))}`);
    const colp = (role) => S1.filter((l) => l.startsWith(`COLPRIV|${role}|`)).map((l) => l.split('|')[3]).join('/');
    verify('V6c', 'sin privilegios por columna de INSERT ni UPDATE para authenticated (6 columnas)', '0 of 6/0 of 6', colp('authenticated'), colp('authenticated') === '0 of 6/0 of 6');
    record('V6c2', 'INFORMATIVO: en el laboratorio anon conserva INSERT/UPDATE de tabla (ACL por defecto de Supabase; la RLS de daily_logs solo admite authenticated); en el REMOTO anon no tiene ninguno (lectura de catálogo 20 nov) y authenticated no tiene TRUNCATE/REFERENCES/TRIGGER: diferencia de alineación del laboratorio, ajena a INSERT/UPDATE de authenticated', 'anon rechazado por RLS', `anon lab: ${colp('anon')}`, true);
    verify('V6d', 'anon sin privilegios de tabla; políticas, disparadores, RLS, columnas y restricciones idénticos',
      'true', String(['POL|', 'TRG|', 'RLS|', 'COLS|', 'CON|', 'FN|private', 'FN|public.get_coach', 'PRIV|anon', 'PRIV|service_role', 'PRIV|postgres'].every((p) => JSON.stringify(S0.filter((l) => l.startsWith(p))) === JSON.stringify(S1.filter((l) => l.startsWith(p))))), ['POL|', 'TRG|', 'RLS|', 'COLS|', 'CON|', 'FN|private', 'FN|public.get_coach', 'PRIV|anon', 'PRIV|service_role', 'PRIV|postgres'].every((p) => JSON.stringify(S0.filter((l) => l.startsWith(p))) === JSON.stringify(S1.filter((l) => l.startsWith(p)))));
    record('V6e', 'diferencias exactas (catálogo)', 'solo INSERT/UPDATE', JSON.stringify({ quita: removed, añade: added }), true);
  });

  test('V7 mutación: reabrir el privilegio hace fallar la prueba (la detecta)', async () => {
    sql('grant insert, update on table public.daily_logs to authenticated;');
    const reopened = await A.ath1.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V7a', 'con el GRANT de tabla restaurado la escritura directa vuelve a aceptarse (la prueba V2 lo detectaría)', 'true', String(!reopened.error && reopened.data?.length === 1), !reopened.error && reopened.data?.length === 1);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date='2026-01-02';`);
    apply();
    const closed = await A.ath1.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V7b', 'tras reaplicar el REVOKE vuelve a cerrarse', '42501', closed.error?.code ?? 'sin error');
    const orig1111 = sql(`select habits_data::text from public.daily_logs where user_id='${ath1User}' and log_date='2026-01-11';`)[0].join('|');
    sql('grant update (habits_data) on table public.daily_logs to authenticated;');
    const col = await A.ath1.client.from('daily_logs').update({ habits_data: forged }).eq('user_id', ath1User).eq('log_date', '2026-01-11').select('log_date');
    verify('V7c', 'un GRANT por columna también reabre UPDATE: por eso V6 compara privilegios por columna', 'true', String(!col.error && col.data?.length === 1), !col.error && col.data?.length === 1);
    sql('revoke update (habits_data) on table public.daily_logs from authenticated;');
    sql(`update public.daily_logs set habits_data='${orig1111.replace(/'/g, "''")}'::jsonb where user_id='${ath1User}' and log_date='2026-01-11';`);
    verify('V7d', 'revocado el GRANT por columna, el catálogo vuelve al estado aplicado (S1)', 'true', String(snapshot().join('\n') === S1.join('\n')), snapshot().join('\n') === S1.join('\n'));
    verify('V7e', 'históricos intactos tras la mutación', hist0, histRows(ath1User));
  });

  test('V8 la reversión restaura el estado inicial', async () => {
    revert();
    const S2 = snapshot();
    verify('V8a', 'el catálogo de daily_logs es idéntico al inicial (ACL, privilegios por rol y columna, políticas, disparadores, RLS, columnas, restricciones y funciones)', 'true', String(S2.join('\n') === S0.join('\n')), S2.join('\n') === S0.join('\n'));
    verify('V8b', 'authenticated vuelve a tener INSERT y UPDATE', 'true/true', sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text, has_table_privilege('authenticated','public.daily_logs','UPDATE')::text;`)[0].join('/'));
    const back = await A.ath1.client.from('daily_logs').insert({ user_id: ath1User, log_date: '2026-01-02', habits_data: forged }).select('log_date');
    verify('V8c', 'vuelve el comportamiento inicial (escritura directa aceptada: DSC-03)', '1 fila/sin error', `${back.data?.length ?? 0} fila/${back.error ? back.error.message : 'sin error'}`);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date='2026-01-02';`);
    const rpcBack = await rpc(A.ath1.client, [1, 2, 3, 4, 5].map((n) => meal(n)));
    verify('V8d', 'la RPC sigue funcionando tras revertir', 'true', String(rpcBack.ok), rpcBack.ok);
    sql(`delete from public.daily_logs where user_id='${ath1User}' and log_date >= '2026-02-01'; update public.athletes_profile set discipline_metrics=null where user_id='${ath1User}';`);
    verify('V8e', 'datos: los 3 históricos intactos tras aplicar y revertir', hist0, histRows(ath1User));
  });
});

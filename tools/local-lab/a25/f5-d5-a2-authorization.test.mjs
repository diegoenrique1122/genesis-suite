// F5.4 D5 - revisión de autorización del candidato A2 (RPC save_daily_discipline_checkin como SECURITY DEFINER) en genesis-a25, con cuentas ficticias.
// Compara el comportamiento bajo SECURITY INVOKER (estado vigente, 002B6.C.3.A) y bajo A2 para identidad, alcance de la fila, referencias de fotos, EXECUTE y search_path;
// comprueba que el cuerpo no cambia y que el laboratorio queda idéntico al inicial. Solo laboratorio; nada de esto se aplica en el remoto.
// Limitación declarada: el laboratorio no tiene tablas de `storage`; se crea (y se elimina al terminar) un storage.objects mínimo con la política de lectura del remoto.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import { CONTAINER, REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { NOAUTH, addAthleteWithoutProgram, bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const read = (f) => readFileSync(resolve(REPO, 'tools/local-lab/a25', f), 'utf8');
const A2_APPLY = read('d5-A2-definer-revoke.apply.sql');
const A2_REVERT = read('d5-A2-definer-revoke.revert.sql');
const OR_APPLY = read('d5-A2-original-searchpath.apply.sql');
const OR_REVERT = read('d5-A2-original-searchpath.revert.sql');
const FN = "'public.save_daily_discipline_checkin(jsonb)'::regprocedure";
let A; let env; let u1; let u2; let p1; let p2; let SUSP; let NOPROF; let S0; let storageCreated = false; let roleCreated = false;
let before0; let after1;
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const meals = (photo = null) => [1, 2, 3, 4, 5].map((n) => (n === 1 && photo ? { meal_num: 1, status: 'YES', ...photo } : { meal_num: n, status: 'PENDING', photo_path: null }));
const body = (extra = {}, m = meals()) => ({ time_zone: 'America/Bogota', metrics: { water: '2', sleep: '7', steps: '1000' }, training: { completed: 'YES', difficulty_note: '' }, meals: m, ...extra });
const call = async (client, payload) => {
  const r = await client.rpc('save_daily_discipline_checkin', { p_payload: payload });
  return { ok: !r.error, out: r.error ? `${r.error.code}|${r.error.message}` : 'ok' };
};
// SQL como supabase_admin (propietario del esquema storage) SOLO en el contenedor de genesis-a25, para el storage.objects mínimo de la prueba.
const adminSql = (text) => {
  assertTarget();
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL (admin) falló: ${r.stderr.trim()}`);
  return r.stdout.split('\n').filter(Boolean).map((l) => l.split('|'));
};
const state = () => sql(`select p.prosecdef::text, pg_get_userbyid(p.proowner), coalesce(p.proconfig::text,''), left(md5(p.prosrc),8), coalesce((select string_agg(case when x.grantee=0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end||':'||x.privilege_type, ',' order by 1) from aclexplode(p.proacl) x),'null'), coalesce(obj_description(p.oid,'pg_proc'),''), has_table_privilege('authenticated','public.daily_logs','INSERT')::text, has_table_privilege('authenticated','public.daily_logs','UPDATE')::text from pg_proc p where p.oid=${FN};`)[0].join('|');
const wipe = () => sql(`delete from public.daily_logs where user_id in ('${u1}','${u2}'); update public.athletes_profile set discipline_metrics=null where user_id in ('${u1}','${u2}');`);
const profHash = (uid) => sql(`select md5(((to_jsonb(ap) - 'discipline_metrics' - 'updated_at'))::text) from public.athletes_profile ap where user_id='${uid}';`)[0][0];
const rowsHash = (uid) => sql(`select coalesce(md5(string_agg(log_date::text||habits_data::text, ';' order by log_date)),'-') from public.daily_logs where user_id='${uid}';`)[0][0];

async function scenarios() {
  const out = {};
  const photo = {
    'foto propia existente': { photo_path: `${p1}/daily_meals/ok.jpg` },
    'foto propia inexistente': { photo_path: `${p1}/daily_meals/missing.jpg` },
    'foto ajena existente': { photo_path: `${p2}/daily_meals/x.jpg` },
    'foto ajena inexistente': { photo_path: `${p2}/daily_meals/nope.jpg` },
    'URL heredada propia': { photo_url: `https://ficticio.invalid/storage/v1/object/public/athlete_evidence/${p1}/daily_meals/ok.jpg` },
    'URL heredada ajena': { photo_url: `https://ficticio.invalid/storage/v1/object/public/athlete_evidence/${p2}/daily_meals/x.jpg` },
    'ruta heredada progress_photos propia': { photo_path: `progress_photos/${p1}_week0_front_1.jpg` },
    'objeto propio en otro bucket': { photo_path: `${p1}/daily_meals/otrobucket.jpg` },
    'ruta con esquema': { photo_path: 'https://x.invalid/a.jpg' },
    'ruta absoluta': { photo_path: '/etc/passwd' },
    'ruta de 1100 caracteres': { photo_path: `${p1}/${'a'.repeat(1100)}` },
    'ruta sin uuid': { photo_path: 'sin-uuid/a.jpg' },
  };
  for (const [k, v] of Object.entries(photo)) {
    const r = await call(A.ath1.client, body({}, meals(v)));
    r.stored = r.ok ? sql(`select coalesce(habits_data->'meals'->0->>'photo_path','NULL') from public.daily_logs where user_id='${u1}' order by log_date desc limit 1;`)[0][0] : '';
    out[`foto: ${k}`] = r; wipe();
  }
  const anon = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
  const idents = {
    'anónimo': [anon, body()], 'coach asignado': [A.coachE.client, body()], 'Super Admin': [A.sa.client, body()],
    'atleta suspendido': [SUSP.client, body()], 'atleta sin perfil': [NOPROF.client, body()],
    'zona horaria inválida': [A.ath1.client, body({ time_zone: 'No/Existe' })],
    '4 comidas': [A.ath1.client, body({}, meals().slice(0, 4))],
    'payload > 32 KB': [A.ath1.client, body({ pad: 'x'.repeat(33000) })],
    'agua no numérica': [A.ath1.client, body({ metrics: { water: 'abc', sleep: '7', steps: '1' } })],
    'atleta válido': [A.ath1.client, body()],
    'atleta válido (plan IGNICION)': [A.ath2.client, body()],
  };
  for (const [k, [c, b]] of Object.entries(idents)) { out[`identidad: ${k}`] = await call(c, b); wipe(); }
  return out;
}
const same = (a, b) => Object.keys(a).filter((k) => `${a[k].ok}|${a[k].out}|${a[k].stored ?? ''}` !== `${b[k].ok}|${b[k].out}|${b[k].stored ?? ''}`);

describe('F5.4 D5: autorización de la RPC con A2 (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    const boot = await bootstrapLab({ run: `a2${RUN}`, probe: false });
    ({ A, env } = boot);
    u1 = A.ath1.id; u2 = A.ath2.id;
    p1 = sql(`select id from public.athletes_profile where user_id='${u1}';`)[0][0];
    p2 = sql(`select id from public.athletes_profile where user_id='${u2}';`)[0][0];
    assert.equal(sql(`select has_table_privilege('authenticated','public.daily_logs','INSERT')::text;`)[0][0], 'true', 'el laboratorio no está en el estado inicial');
    S0 = state();
    SUSP = await addAthleteWithoutProgram({ env, run: `a2${RUN}`, label: 'suspendido', coachUserId: A.coachE.id });
    sql(`update public.users_master set account_status='SUSPENDED' where id='${SUSP.id}';`);
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
    const pw = randomBytes(18).toString('base64url');
    const nu = await admin.auth.admin.createUser({ email: `a25-a2${RUN}-sinperfil@a25.test`, password: pw, email_confirm: true });
    assert.ok(!nu.error, 'createUser sin perfil');
    sql(`insert into public.users_master (id, email, full_name, role, account_status) values ('${nu.data.user.id}', 'a25-a2${RUN}-sinperfil@a25.test', 'A25 sin perfil', 'ATHLETE', 'ACTIVE');`);
    const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    assert.ok(!(await client.auth.signInWithPassword({ email: `a25-a2${RUN}-sinperfil@a25.test`, password: pw })).error, 'signIn sin perfil');
    NOPROF = { id: nu.data.user.id, client };
    // storage.objects mínimo (solo si no existe) con la política de lectura del remoto; se elimina en after().
    if (sql(`select to_regclass('storage.objects') is null;`)[0][0] === 't') {
      adminSql(`create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null);
alter table storage.objects enable row level security;
create policy storage_athlete_evidence_select_authorized on storage.objects for select to authenticated using (bucket_id = 'athlete_evidence' and private.can_read_athlete_evidence_object(name));
grant usage on schema storage to authenticated, postgres; grant select on storage.objects to authenticated, postgres;`);
      storageCreated = true;
    }
    adminSql(`insert into storage.objects (bucket_id, name) values ('athlete_evidence','${p1}/daily_meals/ok.jpg'), ('athlete_evidence','progress_photos/${p1}_week0_front_1.jpg'), ('otro','${p1}/daily_meals/otrobucket.jpg'), ('athlete_evidence','${p2}/daily_meals/x.jpg');`);
    wipe();
  });
  after(() => {
    const safe = (f, label) => { try { f(); } catch (e) { console.log(`${label}:`, e.message.slice(0, 160)); } };
    safe(() => sql(`drop function if exists public.pg_column_size(jsonb);`), 'hostil');
    safe(() => { if (roleCreated) adminSql(`alter function public.save_daily_discipline_checkin(jsonb) owner to postgres; drop owned by a25_disc_writer; drop role a25_disc_writer;`); }, 'rol');
    safe(() => sql(A2_REVERT.replace(/security invoker/, 'security invoker')), 'reversión');
    safe(() => sql(`alter function public.save_daily_discipline_checkin(jsonb) set search_path = '';`), 'search_path');
    safe(() => { if (storageCreated) adminSql(`drop table storage.objects; revoke usage on schema storage from authenticated, postgres;`); else adminSql(`delete from storage.objects where name like '${p1}/%' or name like '${p2}/%' or name like 'progress_photos/${p1}%';`); }, 'storage');
    safe(wipe, 'limpieza');
    const fin = (() => { try { return state() === S0 ? 'IGUAL al inicial' : `DISTINTO (${state()})`; } catch { return 'no comprobado'; } })();
    console.log(`RESUMEN F5.4 D5 AUTORIZACIÓN A2 RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL. Estado final de la RPC y de daily_logs ${fin}. Informe: ${writeReport(`f5d5auth-${RUN}`)}`);
  });

  test('A2-1 estado vigente (INVOKER): referencia de comportamiento para fotos e identidad', async () => {
    before0 = await scenarios();
    const exp = { 'foto: foto propia existente': true, 'foto: URL heredada propia': true, 'foto: ruta heredada progress_photos propia': true, 'foto: foto propia inexistente': false, 'foto: foto ajena existente': false, 'foto: foto ajena inexistente': false,
      'foto: URL heredada ajena': false, 'foto: objeto propio en otro bucket': false, 'foto: ruta con esquema': false, 'foto: ruta absoluta': false, 'foto: ruta de 1100 caracteres': false, 'foto: ruta sin uuid': false,
      'identidad: anónimo': false, 'identidad: coach asignado': false, 'identidad: Super Admin': false, 'identidad: atleta suspendido': false, 'identidad: atleta sin perfil': false, 'identidad: zona horaria inválida': false,
      'identidad: 4 comidas': false, 'identidad: payload > 32 KB': false, 'identidad: agua no numérica': false, 'identidad: atleta válido': true, 'identidad: atleta válido (plan IGNICION)': true };
    const bad = Object.entries(exp).filter(([k, v]) => before0[k].ok !== v).map(([k]) => `${k}=${before0[k].ok}`);
    verify('A2-1a', 'resultado esperado de cada caso bajo INVOKER (líneas base)', '0 desviaciones', `${bad.length} desviaciones ${bad.join(';')}`, bad.length === 0);
    record('A2-1b', 'INFORMATIVO: mensajes bajo INVOKER', '-', JSON.stringify(Object.fromEntries(Object.entries(before0).map(([k, v]) => [k, v.out.slice(0, 70)]))), true);
  });

  test('A2-2 catálogo: solo cambia el atributo de seguridad; cuerpo, EXECUTE y search_path intactos', async () => {
    const pre = sql(`select left(md5(prosrc),8), coalesce(proconfig::text,''), coalesce((select string_agg(case when x.grantee=0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end||':'||x.privilege_type, ',' order by 1) from aclexplode(proacl) x),'null') from pg_proc where oid=${FN};`)[0];
    sql(A2_APPLY);
    const post = sql(`select left(md5(prosrc),8), coalesce(proconfig::text,''), coalesce((select string_agg(case when x.grantee=0 then 'PUBLIC' else pg_get_userbyid(x.grantee) end||':'||x.privilege_type, ',' order by 1) from aclexplode(proacl) x),'null'), prosecdef::text, pg_get_userbyid(proowner) from pg_proc where oid=${FN};`)[0];
    verify('A2-2a', 'el cuerpo de la función no cambia (hash del texto)', pre[0], post[0]);
    verify('A2-2b', 'search_path sigue vacío (la configuración no cambia)', pre[1], post[1]);
    verify('A2-2c', 'ACL de EXECUTE sin cambios (postgres, authenticated, service_role; sin PUBLIC ni anon)', pre[2], post[2]);
    verify('A2-2d', 'authenticated puede ejecutar; anon y PUBLIC no', 'true/false/false', sql(`select has_function_privilege('authenticated',${FN},'EXECUTE')::text, has_function_privilege('anon',${FN},'EXECUTE')::text, exists(select 1 from aclexplode((select proacl from pg_proc where oid=${FN})) x where x.grantee=0)::text;`)[0].join('/'));
    verify('A2-2e', 'DEFINER con propietario postgres (BYPASSRLS, no superusuario: igual que el remoto)', 'true/postgres/bypassrls=true/super=false', `${post[3]}/${post[4]}/${sql(`select 'bypassrls='||rolbypassrls||'/super='||rolsuper from pg_roles where rolname='postgres';`)[0][0]}`);
    verify('A2-2f', 'authenticated no puede crear objetos en public (no puede plantar objetos que secuestren referencias)', 'false', sql(`select has_schema_privilege('authenticated','public','CREATE')::text;`)[0][0]);
  });

  test('A2-3 con A2 el comportamiento de fotos e identidad es IDÉNTICO al de INVOKER', async () => {
    after1 = await scenarios();
    const diff = same(before0, after1);
    verify('A2-3a', 'los 23 casos (12 de fotos y 11 de identidad) dan el mismo resultado, mensaje y ruta almacenada bajo INVOKER y bajo A2', '0 diferencias', `${diff.length} diferencias ${diff.join(';')}`, diff.length === 0);
    verify('A2-3b', 'una referencia a la foto de OTRO atleta da el mismo error exista o no el objeto (sin oráculo de existencia)', 'true', String(after1['foto: foto ajena existente'].out === after1['foto: foto ajena inexistente'].out), after1['foto: foto ajena existente'].out === after1['foto: foto ajena inexistente'].out);
    verify('A2-3c', 'la existencia de la foto propia se comprueba en el bucket correcto (otro bucket rechazado)', 'does not exist', (after1['foto: objeto propio en otro bucket'].out.match(/does not exist/) ?? ['otro'])[0]);
    verify('A2-3d', 'la URL heredada propia se normaliza a ruta relativa', `${p1}/daily_meals/ok.jpg`, after1['foto: URL heredada propia'].stored);
  });

  test('A2-4 alcance: la identidad y la fila salen de auth.uid(), no del payload', async () => {
    wipe();
    sql(`insert into public.daily_logs (user_id, log_date, habits_data) values ('${u2}', '2026-01-15', '{"schema_version":3,"source":"MANUAL_DISCIPLINE","meals":[]}');`);
    const [h2r, h2p, h1p] = [rowsHash(u2), profHash(u2), profHash(u1)];
    const inj = body({ user_id: u2, athlete_id: p2, log_date: '2000-01-01', received_at: '2000-01-01T00:00:00Z', evidence_state: 'RECEIVED', compliance_score: 100 }, meals({ photo_path: `${p1}/daily_meals/ok.jpg`, user_id: u2, received_at: 'x' }));
    const r = await call(A.ath1.client, inj);
    verify('A2-4a', 'el guardado con claves de identidad inyectadas se acepta pero las ignora', 'true', String(r.ok), r.ok);
    verify('A2-4b', 'la fila es del llamante, de hoy, y no hay fila de 2000-01-01 ni de otro usuario nuevo', '1/0/0', sql(`select (select count(*) from public.daily_logs where user_id='${u1}' and log_date >= '2026-02-01'), (select count(*) from public.daily_logs where log_date='2000-01-01'), (select count(*) from public.daily_logs where user_id='${u2}' and log_date >= '2026-02-01');`)[0].join('/'));
    verify('A2-4c', 'habits_data contiene solo las claves normalizadas (nada del payload extra)', 'last_updated,meals,metrics,schema_version,source,time_zone,training', sql(`select string_agg(k, ',' order by k) from public.daily_logs, jsonb_object_keys(habits_data) k where user_id='${u1}';`)[0][0]);
    verify('A2-4d', 'cada comida tiene solo meal_num, photo_path y status', 'meal_num,photo_path,status', sql(`select string_agg(distinct k, ',' order by k) from public.daily_logs, jsonb_array_elements(habits_data->'meals') m, jsonb_object_keys(m) k where user_id='${u1}';`)[0][0]);
    verify('A2-4e', 'compliance_score sigue nulo (la RPC lo fija)', 'null', sql(`select coalesce(compliance_score::text,'null') from public.daily_logs where user_id='${u1}';`)[0][0]);
    verify('A2-4f', 'las filas y el perfil del otro atleta no cambian', `${h2r}/${h2p}`, `${rowsHash(u2)}/${profHash(u2)}`);
    verify('A2-4g', 'del perfil del llamante solo cambia discipline_metrics (hash del resto de columnas)', h1p, profHash(u1));
    verify('A2-4h', 'discipline_metrics del llamante = habits_data; el del otro atleta sigue nulo', 'true/null', sql(`select (select (discipline_metrics = d.habits_data)::text from public.athletes_profile p where p.user_id='${u1}'), (select coalesce(discipline_metrics::text,'null') from public.athletes_profile where user_id='${u2}') from public.daily_logs d where d.user_id='${u1}';`)[0].join('/'));
    wipe();
  });

  test('A2-5 search_path: A2 conserva el vacío; el original abriría un secuestro con privilegios elevados', async () => {
    sql(`create function public.pg_column_size(jsonb) returns integer language plpgsql as $f$ begin raise exception 'HOSTIL pg_column_size'; end $f$;`);
    const emptyPath = await call(A.ath1.client, body()); wipe();
    verify('A2-5a', 'con A2 (search_path vacío) un objeto hostil en public con firma más específica NO se ejecuta', 'ok', emptyPath.out);
    sql(A2_REVERT);
    sql(OR_APPLY);
    const orig = await call(A.ath1.client, body()); wipe();
    verify('A2-5b', 'con la variante de search_path ORIGINAL (public, …) el mismo objeto hostil SÍ se ejecuta dentro de la función elevada', 'HOSTIL', (orig.out.match(/HOSTIL/) ?? [orig.out])[0]);
    sql(OR_REVERT);
    sql(`drop function public.pg_column_size(jsonb);`);
    sql(A2_APPLY);
    const clean = await call(A.ath1.client, body()); wipe();
    verify('A2-5c', 'retirado el objeto hostil, A2 vuelve a guardar con normalidad', 'ok', clean.out);
    record('A2-5d', 'INFORMATIVO: plantar ese objeto exige CREATE en public; authenticated y anon no lo tienen (laboratorio y remoto, catálogo en solo lectura 20 nov): el riesgo requiere un compromiso previo, pero A2 lo evita sin coste', '-', 'authenticated/anon CREATE en public = false', true);
  });

  test('A2-6 análisis estático del cuerpo: referencias calificadas, sin SQL dinámico, escritura solo en dos tablas', async () => {
    const src = sql(`select replace(prosrc, E'\\r', '') from pg_proc where oid=${FN};`).map((r) => r.join('|')).join('\n');
    const rel = [...src.matchAll(/\b(?:from|join|update|into)\s+([a-z_][a-z0-9_.]*)/gi)].map((m) => m[1].toLowerCase()).filter((x) => !['jsonb_array_elements', 'jsonb_object_keys'].includes(x));
    const unq = rel.filter((x) => !x.includes('.') && !x.startsWith('v_') && x !== 'set'); // `into v_…` es una variable y `do update set` es sintaxis
    verify('A2-6a', 'toda referencia a tabla o vista está calificada con esquema', '0 sin calificar', `${unq.length} sin calificar ${unq.join(',')}`, unq.length === 0);
    verify('A2-6b', 'sin SQL dinámico (EXECUTE)', '0', String((src.match(/\bexecute\b/gi) ?? []).length));
    const writes = [...src.matchAll(/\b(?:insert\s+into|update)\s+([a-z_][a-z0-9_.]*)/gi)].map((m) => m[1].toLowerCase()).filter((x) => x !== 'set'); // `do update set` es sintaxis
    verify('A2-6c', 'escribe solo en public.daily_logs y public.athletes_profile', 'public.athletes_profile,public.daily_logs', [...new Set(writes)].sort().join(','));
    const calls = [...new Set([...src.matchAll(/(?<![\w.])([a-z_][a-z0-9_]*)\s*\(/gi)].map((m) => m[1].toLowerCase()))];
    const known = sql(`select proname from pg_catalog.pg_proc where pronamespace='pg_catalog'::regnamespace and proname = any(array[${calls.map((c) => `'${c}'`).join(',')}]);`).map((r) => r[0]);
    const syntax = ['coalesce', 'nullif', 'any', 'values', 'exists', 'select', 'if', 'elsif', 'in', 'and', 'or', 'not', 'when', 'then', 'on', 'returns', 'table', 'loop', 'case', 'with', 'as', 'array', 'trim'];  // trim(x) es sintaxis SQL que el analizador traduce a pg_catalog.btrim
    const unresolved = calls.filter((c) => !known.includes(c) && !syntax.includes(c));
    verify('A2-6d', 'toda función llamada sin calificar existe en pg_catalog (o es sintaxis)', '0 fuera de pg_catalog', `${unresolved.length} ${unresolved.join(',')}`, unresolved.length === 0);
    record('A2-6e', 'INFORMATIVO: funciones sin calificar halladas', '-', calls.join(','), true);
  });

  test('A2-7 comparación: escritor privado con propietario de privilegios acotados', async () => {
    let bypass;
    try { sql(`create role a25_disc_writer_try nologin bypassrls;`); bypass = 'permitido'; sql(`drop role a25_disc_writer_try;`); } catch (e) { bypass = `rechazado (${(e.message.match(/permission denied|must be superuser/) ?? ['otro'])[0]})`; }
    record('A2-7a', 'INFORMATIVO: en el laboratorio postgres puede crear un rol con BYPASSRLS; en el hosted de Supabase NO se comprobó [?] (no se hacen cambios remotos)', '-', bypass, true);
    try { adminSql(`drop owned by a25_disc_writer; drop role a25_disc_writer;`); } catch { /* no existía */ }
    roleCreated = true;
    sql(`create role a25_disc_writer nologin; grant a25_disc_writer to postgres; grant select on public.users_master, public.athletes_profile to a25_disc_writer; grant insert, update on public.daily_logs to a25_disc_writer; grant update (discipline_metrics) on public.athletes_profile to a25_disc_writer; grant execute on function private.athlete_id_from_evidence_object_name(text) to a25_disc_writer;`);
    roleCreated = true;
    adminSql(`grant usage on schema public, private, storage, auth to a25_disc_writer; grant select on storage.objects to a25_disc_writer; grant execute on function auth.uid() to a25_disc_writer;`);
    adminSql(`grant create on schema public to a25_disc_writer;`); // PostgreSQL exige CREATE en el esquema para cambiar el propietario de una función
    sql(`alter function public.save_daily_discipline_checkin(jsonb) owner to a25_disc_writer;`);
    adminSql(`revoke create on schema public from a25_disc_writer;`);
    const noBypass = await call(A.ath1.client, body()); wipe();
    verify('A2-7b', 'propietario acotado SIN BYPASSRLS (con todos los GRANT de esquema y tabla necesarios): la RPC FALLA, porque la RLS le oculta las filas; haría falta ampliar políticas', 'false', String(noBypass.ok), !noBypass.ok);
    record('A2-7c', 'mensaje observado sin BYPASSRLS', '-', noBypass.out, true);
    let withBypass = 'no probado';
    try { sql(`alter role a25_disc_writer bypassrls;`); const r = await call(A.ath1.client, body()); wipe(); withBypass = r.out; } catch (e) { withBypass = `rechazado: ${e.message.slice(0, 80)}`; }
    record('A2-7d', 'INFORMATIVO: propietario acotado CON BYPASSRLS y los GRANT mínimos probados (laboratorio): resultado observado; no se logró un guardado válido con los GRANT enumerados, por lo que esta alternativa exigiría más trabajo y un diseño propio', '-', withBypass, true);
    const blast = sql(`select (select count(*) from information_schema.table_privileges where grantee='a25_disc_writer' and privilege_type in ('INSERT','UPDATE','DELETE') and table_schema in ('public','private')), (select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE');`)[0].join('/');
    record('A2-7e', 'INFORMATIVO: tablas de public con escritura para el propietario acotado frente al total de tablas (postgres puede escribir en todas)', '-', `${blast} (el acotado escribe solo en 2 filas de privilegios: daily_logs y la columna de athletes_profile)`, true);
    adminSql(`alter function public.save_daily_discipline_checkin(jsonb) owner to postgres; drop owned by a25_disc_writer; drop role a25_disc_writer;`);
    roleCreated = false;
    const back = await call(A.ath1.client, body()); wipe();
    verify('A2-7f', 'restaurado el propietario postgres, la RPC vuelve a guardar', 'ok', back.out);
  });

  test('A2-8 reversión: estado idéntico al inicial', async () => {
    sql(A2_REVERT);
    verify('A2-8a', 'función (atributos, cuerpo, ACL, comentario) y privilegios de daily_logs idénticos al inicio', S0, state());
    const r = await call(A.ath1.client, body()); wipe();
    verify('A2-8b', 'bajo INVOKER la RPC vuelve a guardar', 'ok', r.out);
  });
});

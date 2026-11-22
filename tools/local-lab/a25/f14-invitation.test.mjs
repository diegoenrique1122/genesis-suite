// F1.2 / F1.4: alta iniciada por el coach con invitación nominal de un solo uso (ligada al correo, 7 días).
// SOLO genesis-a25 y cuentas ficticias. Aplica la migración 20261130120000 solo en el laboratorio y la REVIERTE al terminar
// (funciones idénticas byte a byte, tabla y funciones nuevas retiradas).
//
// Alcance de lo que reproduce este archivo (ver docs/GENESIS_F1_4_INVITACION_NOMINAL.md):
//  - Auth real del laboratorio (GoTrue): altas, correo confirmado, inicio de sesión y sesiones reales.
//  - La misma cadena de servidor que ejecuta la función Edge: genesis_athlete_resolve_coach_invite y
//    genesis_athlete_complete_onboarding con actor y sesión verificados (la capa HTTP de la función Edge NO se ejecuta aquí).
//  - Storage: el laboratorio no tiene storage.objects; se crea de forma temporal una tabla mínima con el mismo nombre y
//    columnas que lee la función y se retira al terminar. La API real de Storage NO se ejecuta aquí.
// Ningún código de invitación se imprime ni se escribe en los artefactos: se comprueba al final.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { CONTAINER, REPO, assertTarget, record, results, sql, writeReport } from './harness.mjs';
import { NOAUTH, bootstrapLab } from './bootstrap.mjs';

const RUN = randomBytes(3).toString('hex');
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261130120000_genesis_athlete_nominal_invitation.sql'), 'utf8');
const RESOLVE = "'public.resolve_coach_invite(text)'::regprocedure";
const COMPLETE = "'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure";
const defB64 = (fn) => sql(`select encode(convert_to(pg_get_functiondef(${fn}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
const defText = (b64) => Buffer.from(b64, 'base64').toString('utf8');
const fingerprint = (fn) => sql(`select has_function_privilege('authenticated', ${fn}, 'EXECUTE')::text, has_function_privilege('anon', ${fn}, 'EXECUTE')::text, has_function_privilege('service_role', ${fn}, 'EXECUTE')::text, md5(coalesce(obj_description(${fn}, 'pg_proc'), '')), pg_get_userbyid(p.proowner), p.prosecdef::text, coalesce(p.proacl::text,'') from pg_proc p where p.oid = ${fn};`)[0].join('|');
const srcHash = (fn) => sql(`select left(md5(prosrc),10) from pg_proc where oid = ${fn};`)[0][0];
const adminSql = (text) => {
  assertTarget();
  const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: text, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`SQL (supabase_admin) falló: ${r.stderr.trim()}`);
  return r.stdout;
};
const verify = (id, desc, expected, observed, ok = String(expected) === String(observed)) => {
  record(id, desc, String(expected), String(observed), ok);
  assert.ok(ok, `${id}: esperado ${expected}, observado ${observed}`);
};
const code = (e) => (e?.message ?? '').match(/GENESIS_[A-Z0-9_]+|INVALID_OR_UNAUTHORIZED_INVITE_CODE|ONBOARDING_[A-Z_]+|F14_FORCED_FAILURE|permission denied[^"]*|ACTOR_[A-Z_]+/)?.[0] ?? (e ? e.message.slice(0, 70) : 'OK');

let A; let env; let admin; let def0; let fp0; let applied = false; let triggerInstalled = false; let storageCreated = false;
let coachEId; let coachE2Id; let coachBId;
const made = [];
const secrets = []; // códigos generados: solo en memoria, para comprobar que no aparecen en ningún artefacto

const invite = async (client, email, tier) => {
  const r = await client.rpc('genesis_coach_create_athlete_invitation', { p_email: email, p_package_tier: tier });
  if (r.data?.code) secrets.push(r.data.code);
  return r;
};
const invRow = (id) => sql(`select status, accepted_athlete_id is not null, revoked_at is not null from public.coach_athlete_invitations where id='${id}';`)[0].join('/');
const statusOf = (id) => sql(`select status from public.coach_athlete_invitations where id='${id}';`)[0][0];
const sessionIdOf = (session) => JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString('utf8')).session_id;

// Alta propia del atleta: correo y contraseña suyos (efímeros, solo en memoria); el disparador de alta crea cuenta y perfil.
async function registerAthlete(label, { email } = {}) {
  const mail = email ?? `a25-f14${RUN}-${label}@a25.test`;
  const password = randomBytes(18).toString('base64url');
  const created = await admin.auth.admin.createUser({ email: mail, password, email_confirm: true, user_metadata: { genesis_registration_type: 'ATHLETE' } });
  assert.ok(!created.error, created.error?.message);
  const id = created.data.user.id;
  const profileId = sql(`select id from public.athletes_profile where user_id='${id}';`)[0][0];
  const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
  const si = await client.auth.signInWithPassword({ email: mail, password });
  assert.ok(!si.error, si.error?.message);
  const R = { id, email: mail, profileId, client, sessionId: sessionIdOf(si.data.session) };
  made.push(R);
  return R;
}
const resolveCode = async (ath, c) => (await admin.rpc('genesis_athlete_resolve_coach_invite', { p_actor_user_id: ath.id, p_actor_session_id: ath.sessionId, p_code: c })).data;
function addPhotos(ath) {
  const names = ['front', 'side', 'back'].map((v) => `${ath.profileId}/week_0/${v}/${randomBytes(4).toString('hex')}.jpg`);
  sql(names.map((n) => `insert into storage.objects (bucket_id, name, owner) values ('athlete_evidence', '${n}', '${ath.id}');`).join('\n'));
  ath.photos = names;
  return names;
}
const completeCall = (ath, c, over = {}) => admin.rpc('genesis_athlete_complete_onboarding', {
  p_actor_user_id: ath.id, p_actor_session_id: ath.sessionId, p_code: c, p_full_name: `F14 ${ath.email.split('@')[0].slice(-8)}`, p_age: 31, p_weight: 80, p_height: 176,
  p_gender: 'Masculino', p_goal: 'Pérdida de Grasa', p_injuries: '', p_front_url: ath.photos?.[0], p_side_url: ath.photos?.[1], p_back_url: ath.photos?.[2], p_legal_accepted: true, ...over,
});
const complete = async (ath, c, over) => { if (!ath.photos) addPhotos(ath); return completeCall(ath, c, over); };
const state = (ath) => sql(`select coach_id is not null, coalesce(is_onboarded,false), coalesce(b2c_plan,'-') from public.athletes_profile where id='${ath.profileId}';`)[0].join('/');
const coachCanSee = async (client, ath) => String((await client.from('athletes_profile').select('id').eq('id', ath.profileId)).data?.length ?? 'err');

describe('F1.4: invitación nominal de un solo uso (genesis-a25)', () => {
  before(async () => {
    assertTarget();
    ({ A, env } = await bootstrapLab({ run: `f14${RUN}`, probe: false }));
    admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
    coachEId = sql(`select id from public.coaches_profile where user_id='${A.coachE.id}';`)[0][0];
    coachE2Id = sql(`select id from public.coaches_profile where user_id='${A.coachE2.id}';`)[0][0];
    coachBId = sql(`select id from public.coaches_profile where user_id='${A.coachB.id}';`)[0][0];
    def0 = { resolve: defB64(RESOLVE), complete: defB64(COMPLETE) };
    fp0 = { resolve: fingerprint(RESOLVE), complete: fingerprint(COMPLETE) };
    // Auth del laboratorio sin el disparador de alta: se instala con el nombre y la función del remoto y se retira al terminar.
    adminSql('create trigger on_genesis_auth_user_created after insert on auth.users for each row execute function private.handle_genesis_auth_signup();');
    triggerInstalled = true;
    // Storage: tabla mínima solo si no existe (el laboratorio no la trae).
    if (adminSql("select to_regclass('storage.objects') is null;").trim() === 't') {
      adminSql(`create table storage.buckets (id text primary key, name text);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz default now());
grant usage on schema storage to postgres; grant all on storage.buckets, storage.objects to postgres;
insert into storage.buckets values ('athlete_evidence', 'athlete_evidence');`);
      storageCreated = true;
    }
  });
  after(() => {
    const step = (label, fn) => { try { fn(); } catch (e) { console.log(`${label}:`, e.message); } };
    step('fallo forzado', () => sql('drop trigger if exists f14_force_failure on public.system_notifications; drop function if exists public.f14_fail_notify();'));
    step('restauración', () => {
      if (!applied) return;
      sql(`${defText(def0.resolve)};\n${defText(def0.complete)};`);
      sql(`drop function if exists public.genesis_coach_create_athlete_invitation(text, text); drop function if exists public.genesis_coach_list_athlete_invitations(); drop function if exists public.genesis_coach_revoke_athlete_invitation(uuid); drop table if exists public.coach_athlete_invitations; drop function if exists private.genesis_invitation_code_hash(text);`);
      applied = false;
      const same = defB64(RESOLVE) === def0.resolve && defB64(COMPLETE) === def0.complete && fingerprint(RESOLVE) === fp0.resolve && fingerprint(COMPLETE) === fp0.complete;
      const gone = sql("select count(*) from pg_proc where proname like 'genesis_coach_%athlete_invitation%'; select to_regclass('public.coach_athlete_invitations') is null;").flat().join('/');
      record('IN.rev.lab', 'laboratorio restaurado: las dos funciones vuelven a su definición inicial (idéntica byte a byte, mismo ACL y comentario) y la tabla y las funciones nuevas desaparecen', 'true/0/t', `${same}/${gone.split('/')[0]}/${gone.split('/')[1]}`, same && gone === '0/t');
      console.log(`restauración en el laboratorio: ${same && gone === '0/t' ? 'definiciones idénticas a las iniciales' : 'DISTINTA de la inicial'}`);
    });
    step('limpieza', () => {
      for (const R of made) {
        sql(`delete from public.system_notifications where recipient_id in ('${R.id}'); delete from public.athlete_photos where athlete_id='${R.profileId}'; delete from public.athlete_onboarding_drafts where user_id='${R.id}'; delete from public.athletes_profile where id='${R.profileId}'; delete from public.users_master where id='${R.id}';`);
      }
      sql(`delete from public.system_notifications where type='NEW_ATHLETE' and recipient_id in ('${A.coachE.id}','${A.coachE2.id}','${A.coachB.id}'); update public.coaches_profile set b2b_plan='ELITE' where id in ('${coachEId}','${coachE2Id}'); update public.coaches_profile set invite_code_ignicion=null, invite_code_evolucion=null, invite_code_elite=null where id in ('${coachEId}','${coachBId}');`);
    });
    step('Storage y disparador', () => {
      if (triggerInstalled) adminSql('drop trigger if exists on_genesis_auth_user_created on auth.users;');
      if (storageCreated) adminSql('drop table if exists storage.objects; drop table if exists storage.buckets;');
    });
    const file = writeReport(`f14-${RUN}`);
    const leaked = secrets.filter((s) => readFileSync(file, 'utf8').includes(s)).length;
    console.log(`RESUMEN F1.4 RUN ${RUN}: ${results.filter((x) => x.ok).length} PASS, ${results.filter((x) => !x.ok).length} FAIL; códigos de invitación en el informe: ${leaked}. Informe: ${file}`);
  });

  test('IN0 línea base y aplicación de la migración solo en genesis-a25', async () => {
    verify('IN0.1', 'ANTES: no existe la tabla de invitaciones ni las funciones del coach', 'true/0', `${sql("select to_regclass('public.coach_athlete_invitations') is null;")[0][0] === 't'}/${sql("select count(*) from pg_proc where proname like 'genesis_coach_%athlete_invitation%';")[0][0]}`);
    const h0 = [srcHash(RESOLVE), srcHash(COMPLETE)];
    assertTarget();
    sql(MIGRATION);
    applied = true;
    verify('IN0.2', 'la migración cambió ambas funciones (solo en el laboratorio) y conservó propietario, ACL (postgres y service_role) y comentario', 'true/true/true/true', `${srcHash(RESOLVE) !== h0[0]}/${srcHash(COMPLETE) !== h0[1]}/${fingerprint(RESOLVE) === fp0.resolve}/${fingerprint(COMPLETE) === fp0.complete}`);
    verify('IN0.3', 'la tabla guarda solo el hash del código (no hay columna de código ni de credenciales), tiene RLS y ningún privilegio para anon ni authenticated', 'true/true/false/false', `${sql("select not exists (select 1 from information_schema.columns where table_schema='public' and table_name='coach_athlete_invitations' and (column_name ~* 'pass|secret|credential' or column_name = 'code'));")[0][0] === 't'}/${sql("select relrowsecurity from pg_class where oid='public.coach_athlete_invitations'::regclass;")[0][0] === 't'}/${sql("select has_table_privilege('authenticated','public.coach_athlete_invitations','SELECT');")[0][0] === 't'}/${sql("select has_table_privilege('anon','public.coach_athlete_invitations','SELECT');")[0][0] === 't'}`);
  });

  test('IN1 AC1: el coach crea una invitación y solo él la ve', async () => {
    const email = `a25-f14${RUN}-ac1@a25.test`;
    const r = await invite(A.coachE.client, email, 'ELITE');
    verify('IN1.1', 'el coach crea una invitación (correo y paquete): queda PENDIENTE y devuelve el código una sola vez', 'true/PENDING/true', `${!r.error}/${r.data?.status}/${/^INV-[0-9A-F]{32}$/.test(r.data?.code ?? '')}`);
    const id = r.data.id;
    const stored = sql(`select code_hash = encode(sha256(convert_to('${r.data.code}','UTF8')),'hex'), status, package_tier, invited_email, expires_at > now() + interval '6 days 23 hours', expires_at < now() + interval '7 days 1 hour', coach_id='${coachEId}' from public.coach_athlete_invitations where id='${id}';`)[0].join('/');
    verify('IN1.2', 'se guarda solo el hash del código; paquete, correo normalizado, caducidad de 7 días y el coach correcto', `t/PENDING/ELITE/${email}/t/t/t`, stored);
    const own = await A.coachE.client.rpc('genesis_coach_list_athlete_invitations');
    const row = own.data?.find((x) => x.id === id);
    verify('IN1.3', 'el coach la ve en su lista, sin código ni hash', 'PENDING/false/false', `${row?.status}/${'code' in (row ?? {})}/${'code_hash' in (row ?? {})}`);
    const other = await A.coachE2.client.rpc('genesis_coach_list_athlete_invitations');
    verify('IN1.4', 'otro coach NO la ve', '0', String(other.data?.filter((x) => x.id === id).length));
    const ath = await registerAthlete('ac1');
    const aList = await ath.client.rpc('genesis_coach_list_athlete_invitations');
    const aCreate = await ath.client.rpc('genesis_coach_create_athlete_invitation', { p_email: `a25-f14${RUN}-x@a25.test`, p_package_tier: 'IGNICION' });
    const aRevoke = await ath.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: id });
    verify('IN1.5', 'el atleta no puede listar, crear ni revocar invitaciones', Array(3).fill('GENESIS_INVITE_ACTOR_FORBIDDEN').join(','), [aList, aCreate, aRevoke].map((x) => code(x.error)).join(','));
    const anon = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    const an = await anon.rpc('genesis_coach_list_athlete_invitations');
    verify('IN1.6', 'sin sesión no se puede ejecutar ninguna función del coach (anon sin EXECUTE)', 'permission denied', /permission denied/i.test(an.error?.message ?? '') ? 'permission denied' : code(an.error));
    const direct = await A.coachE.client.from('coach_athlete_invitations').select('id');
    const directIns = await A.coachE.client.from('coach_athlete_invitations').insert({ coach_id: coachEId, created_by: A.coachE.id, invited_email: 'x@y.zz', package_tier: 'IGNICION', code_hash: 'x', expires_at: new Date().toISOString() });
    verify('IN1.7', 'el coach tampoco lee ni escribe la tabla por la API directa', 'denied/denied', `${direct.error ? 'denied' : 'READ'}/${directIns.error ? 'denied' : 'WRITE'}`);
  });

  test('IN2 AC2: paquete no permitido, correo inválido y duplicado pendiente', async () => {
    const count = () => Number(sql('select count(*) from public.coach_athlete_invitations;')[0][0]);
    const n0 = count();
    const bad = [
      ['IGNICION coach → ELITE', await invite(A.coachB.client, `a25-f14${RUN}-b1@a25.test`, 'ELITE'), 'GENESIS_INVITE_PACKAGE_NOT_AUTHORIZED'],
      ['correo sin arroba', await invite(A.coachE.client, 'no-es-correo', 'IGNICION'), 'GENESIS_INVITE_INVALID_EMAIL'],
      ['correo vacío', await invite(A.coachE.client, '   ', 'IGNICION'), 'GENESIS_INVITE_INVALID_EMAIL'],
      ['paquete inválido', await invite(A.coachE.client, `a25-f14${RUN}-b2@a25.test`, 'PLATINO'), 'GENESIS_INVITE_INVALID_PACKAGE_TIER'],
    ];
    for (const [label, r, expected] of bad) verify(`IN2.${label}`, `se rechaza (${label}) sin filas nuevas`, expected, code(r.error));
    verify('IN2.rows', 'ninguno de los rechazos creó filas', String(n0), String(count()));
    const ok = await invite(A.coachB.client, `a25-f14${RUN}-b3@a25.test`, 'EVOLUCION');
    verify('IN2.ok', 'un coach Ignición sí puede invitar a Evolución (misma regla que la activación del programa)', 'true', String(!ok.error));
    const e = `a25-f14${RUN}-dup@a25.test`;
    const first = await invite(A.coachE.client, `  ${e.toUpperCase()} `, 'IGNICION');
    const dup = await invite(A.coachE.client, e, 'EVOLUCION');
    verify('IN2.dup', 'un segundo pendiente para el mismo correo (aunque cambie mayúsculas o espacios) se rechaza; el correo se guarda normalizado', `true/${e}/GENESIS_INVITE_DUPLICATE_PENDING`, `${!first.error}/${first.data?.invited_email}/${code(dup.error)}`);
    const otherCoach = await invite(A.coachE2.client, e, 'IGNICION');
    verify('IN2.other', 'otro coach sí puede invitar al mismo correo (son invitaciones distintas)', 'true', String(!otherCoach.error));
    sql(`update public.coach_athlete_invitations set expires_at = now() - interval '1 minute' where id='${first.data.id}';`);
    const again = await invite(A.coachE.client, e, 'IGNICION');
    verify('IN2.expired', 'tras caducar, el coach puede volver a invitar: la anterior pasa a EXPIRED y la nueva queda PENDIENTE', `true/EXPIRED/PENDING`, `${!again.error}/${statusOf(first.data.id)}/${statusOf(again.data.id)}`);
  });

  let ac;
  test('IN3 AC3/AC4/AC9 (cadena de servidor): registro con credenciales propias, resolución sin vincular y alta completa', async () => {
    const email = `a25-f14${RUN}-full@a25.test`;
    const inv = await invite(A.coachE.client, email, 'ELITE');
    ac = { inv, code: inv.data.code };
    const ath = await registerAthlete('full', { email });
    ac.ath = ath;
    verify('IN3.1', 'el atleta se registra con sus propias credenciales: cuenta ATLETA activa, perfil sin coach ni onboarding y la invitación sigue PENDIENTE', 'ATHLETE/ACTIVE/f/f/PENDING', `${sql(`select um.role::text, um.account_status::text, ap.coach_id is not null, coalesce(ap.is_onboarded,false) from public.users_master um join public.athletes_profile ap on ap.user_id=um.id where um.id='${ath.id}';`)[0].join('/')}/${statusOf(inv.data.id)}`);
    const res = await resolveCode(ath, ac.code);
    verify('IN3.2', 'resolver el código con la cuenta del correo invitado devuelve ese coach y el paquete invitado', `true/${A.coachE.id}/ELITE`, `${res?.allowed}/${res?.coach_user_id}/${res?.athlete_plan}`);
    verify('IN3.3', 'resolver NO vincula al atleta ni consume la invitación; el coach no ve al atleta', 'f/f/IGNICION/0/PENDING', `${state(ath)}/${await coachCanSee(A.coachE.client, ath)}/${statusOf(inv.data.id)}`);
    const r = await complete(ath, ac.code);
    verify('IN3.4', 'el alta completa (biometría, tres fotos y aceptación legal) termina bien', 'true/ELITE', `${r.data?.allowed}/${r.data?.athlete_plan}`);
    verify('IN3.5', 'el atleta queda vinculado con el paquete invitado y con el alta completa', 't/t/ELITE', state(ath));
    verify('IN3.6', 'la invitación pasa a ACEPTADA, con el atleta que la consumió', `ACCEPTED/true`, `${statusOf(inv.data.id)}/${sql(`select accepted_athlete_id='${ath.profileId}' and accepted_user_id='${ath.id}' from public.coach_athlete_invitations where id='${inv.data.id}';`)[0][0] === 't'}`);
    verify('IN3.7', 'el atleta aparece en el panel del coach (lectura propia del coach) y no en el de otro coach', '1/0', `${await coachCanSee(A.coachE.client, ath)}/${await coachCanSee(A.coachE2.client, ath)}`);
    verify('IN3.8', 'se guardó la fila de fotos de la semana 0 con las tres rutas privadas y el coach recibió el aviso de la Sala de Espera', '3/1', `${sql(`select (front_path is not null)::int + (side_path is not null)::int + (back_path is not null)::int from public.athlete_photos where athlete_id='${ath.profileId}' and week_number=0;`)[0][0]}/${sql(`select count(*) from public.system_notifications where recipient_id='${A.coachE.id}' and type='NEW_ATHLETE' and message like '%F14%';`)[0][0]}`);
    const list = (await A.coachE.client.rpc('genesis_coach_list_athlete_invitations')).data.find((x) => x.id === inv.data.id);
    verify('IN3.9', 'la lista del coach muestra la invitación como ACEPTADA', 'ACCEPTED', list?.status);
    verify('IN3.10', 'el coach nunca establece ni conoce la contraseña: no existe ninguna columna ni función del coach que la reciba', 'true', String(sql("select not exists (select 1 from pg_proc p where p.proname like 'genesis_coach_%athlete_invitation%' and pg_get_function_arguments(p.oid) ~* 'pass');")[0][0] === 't'));
  });

  test('IN4 AC5: reutilización, correo distinto, vencida y revocada se rechazan sin vincular', async () => {
    // Reutilización del código ya ACEPTADO, desde otra cuenta y desde la misma.
    const intruder = await registerAthlete('reuse');
    const rr = await resolveCode(intruder, ac.code);
    const rc = await complete(intruder, ac.code);
    verify('IN4.1', 'reutilizar un código ya aceptado con otra cuenta: no resuelve, el alta falla y no se vincula', 'INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f/f/IGNICION', `${rr?.code}/${code(rc.error)}/${state(intruder)}`);
    const again = await completeCall(ac.ath, ac.code);
    verify('IN4.2', 'el propio atleta ya dado de alta tampoco puede reutilizarlo', 'ONBOARDING_ALREADY_COMPLETED', code(again.error));
    // Correo distinto
    const inv = await invite(A.coachE.client, `a25-f14${RUN}-invitee@a25.test`, 'EVOLUCION');
    const wrong = await registerAthlete('wrongmail');
    const w1 = await resolveCode(wrong, inv.data.code);
    const w2 = await complete(wrong, inv.data.code);
    verify('IN4.3', 'un correo distinto del invitado: no resuelve, el alta falla, no se vincula y la invitación sigue PENDIENTE', 'INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f/f/IGNICION/PENDING', `${w1?.code}/${code(w2.error)}/${state(wrong)}/${statusOf(inv.data.id)}`);
    const sameMail = await registerAthlete('invitee', { email: `a25-f14${RUN}-invitee@a25.test` });
    // correo del invitado con otra capitalización en Auth: la comparación es normalizada
    sql(`update auth.users set email = upper(email) where id='${sameMail.id}';`);
    const unconf = (() => { sql(`update auth.users set email_confirmed_at = null where id='${sameMail.id}';`); return true; })();
    const u1 = await resolveCode(sameMail, inv.data.code);
    const u2 = await complete(sameMail, inv.data.code);
    verify('IN4.4', 'una cuenta con el correo invitado pero SIN confirmar no sirve (el enlace no se puede reclamar con un correo ajeno)', 'INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f/PENDING', `${u1?.code}/${code(u2.error)}/${state(sameMail).split('/')[0]}/${statusOf(inv.data.id)}`);
    assert.ok(unconf);
    sql(`update auth.users set email_confirmed_at = now() where id='${sameMail.id}';`);
    // Vencida
    sql(`update public.coach_athlete_invitations set expires_at = now() - interval '1 second' where id='${inv.data.id}';`);
    const e1 = await resolveCode(sameMail, inv.data.code);
    const e2 = await completeCall(sameMail, inv.data.code);
    verify('IN4.5', 'una invitación vencida se rechaza aunque el correo coincida; no se vincula y se informa EXPIRED en la lista', 'INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f/EXPIRED', `${e1?.code}/${code(e2.error)}/${state(sameMail).split('/')[0]}/${(await A.coachE.client.rpc('genesis_coach_list_athlete_invitations')).data.find((x) => x.id === inv.data.id)?.status}`);
    // Revocada
    const inv2 = await invite(A.coachE.client, `a25-f14${RUN}-revoked@a25.test`, 'IGNICION');
    const rev = await registerAthlete('revoked', { email: `a25-f14${RUN}-revoked@a25.test` });
    const rv = await A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: inv2.data.id });
    const v1 = await resolveCode(rev, inv2.data.code);
    const v2 = await complete(rev, inv2.data.code);
    verify('IN4.6', 'una invitación revocada se rechaza aunque el correo coincida y no se vincula', 'REVOKED/INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f', `${rv.data?.status}/${v1?.code}/${code(v2.error)}/${state(rev).split('/')[0]}`);
    // Código inexistente con forma de invitación
    const fake = await resolveCode(rev, `INV-${'0'.repeat(32)}`);
    verify('IN4.7', 'un código con forma de invitación pero inexistente no resuelve', 'INVITE_NOT_FOUND', fake?.code);
  });

  test('IN5 AC6/AC8: el coach ve solo la invitación pendiente; coach ajeno y acceso directo', async () => {
    const email = `a25-f14${RUN}-ac6@a25.test`;
    const inv = await invite(A.coachE.client, email, 'IGNICION');
    const row = (await A.coachE.client.rpc('genesis_coach_list_athlete_invitations')).data.find((x) => x.id === inv.data.id);
    verify('IN5.1', 'antes del alta el coach ve solo los campos de la invitación (sin datos personales del atleta, sin código ni hash)', 'accepted_at,created_at,expires_at,id,invited_email,package_tier,status', Object.keys(row).sort().join(','));
    const foreign = await A.coachE2.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: inv.data.id });
    verify('IN5.2', 'un coach ajeno no puede revocar la invitación (NOT_FOUND) y esta queda intacta', `GENESIS_INVITE_NOT_FOUND/PENDING`, `${code(foreign.error)}/${statusOf(inv.data.id)}`);
    const sa = await A.sa.client.rpc('genesis_coach_list_athlete_invitations');
    verify('IN5.3', 'ni siquiera un Super Admin usa las funciones del coach (no es coach)', 'GENESIS_INVITE_ACTOR_FORBIDDEN', code(sa.error));
    const execs = sql(`select has_function_privilege('anon','public.genesis_coach_create_athlete_invitation(text,text)','EXECUTE'), has_function_privilege('authenticated','public.genesis_coach_create_athlete_invitation(text,text)','EXECUTE'), has_function_privilege('anon','public.resolve_coach_invite(text)','EXECUTE'), has_function_privilege('authenticated','public.resolve_coach_invite(text)','EXECUTE'), has_function_privilege('authenticated','public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)','EXECUTE'), has_function_privilege('authenticated','public.genesis_athlete_resolve_coach_invite(uuid,uuid,text)','EXECUTE'), has_function_privilege('authenticated','public.genesis_athlete_complete_onboarding(uuid,uuid,text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)','EXECUTE');`)[0].join('/');
    verify('IN5.4', 'permisos: las funciones del coach solo para authenticated; las de alta (resolver y completar, directas y de frontera) siguen sin EXECUTE para anon y authenticated', 'f/t/f/f/f/f/f', execs);
    const ath = await registerAthlete('direct');
    const d1 = await ath.client.rpc('resolve_coach_invite', { p_code: inv.data.code });
    const d2 = await ath.client.rpc('genesis_athlete_resolve_coach_invite', { p_actor_user_id: ath.id, p_actor_session_id: ath.sessionId, p_code: inv.data.code });
    verify('IN5.5', 'el atleta no puede resolver ni consumir una invitación por la API directa; solo la frontera (service_role)', 'denied/denied', `${d1.error ? 'denied' : 'OK'}/${d2.error ? 'denied' : 'OK'}`);
  });

  test('IN6 AC7: los códigos genéricos por plan siguen funcionando', async () => {
    sql(`update public.coaches_profile set invite_code_ignicion='F14-IGN-${RUN}', invite_code_evolucion='F14-EVO-${RUN}', invite_code_elite='F14-PRO-${RUN}' where id='${coachEId}'; update public.coaches_profile set invite_code_ignicion='F14-IGN-B-${RUN}', invite_code_elite='F14-PRO-B-${RUN}' where id='${coachBId}';`);
    const a = await registerAthlete('gen1');
    const r1 = await resolveCode(a, `f14-pro-${RUN}`);
    verify('IN6.1', 'un código genérico de plan (con la migración aplicada) resuelve igual que antes', `true/ELITE`, `${r1?.allowed}/${r1?.athlete_plan}`);
    const c1 = await complete(a, `F14-PRO-${RUN}`);
    verify('IN6.2', 'y el alta con código genérico vincula con el plan del código', 'true/t/t/ELITE', `${c1.data?.allowed}/${state(a)}`);
    const b = await registerAthlete('gen2');
    const c2 = await complete(b, `F14-EVO-${RUN}`);
    verify('IN6.3', 'el código genérico sigue siendo reutilizable (segundo atleta con el mismo código)', 'true/t/t/EVOLUCION', `${c2.data?.allowed}/${state(b)}`);
    const c = await registerAthlete('gen3');
    const r3 = await resolveCode(c, `F14-PRO-B-${RUN}`);
    verify('IN6.4', 'la regla del genérico Élite de un coach Ignición no cambia (no resuelve)', 'INVITE_NOT_FOUND', r3?.code);
    const d = await registerAthlete('gen4');
    const c4 = await complete(d, 'F14-NO-EXISTE');
    verify('IN6.5', 'un genérico inexistente falla con el mismo error de antes', 'INVALID_OR_UNAUTHORIZED_INVITE_CODE/f', `${code(c4.error)}/${state(d).split('/')[0]}`);
    verify('IN6.6', 'los genéricos no tocan la tabla de invitaciones', '0', sql(`select count(*) from public.coach_athlete_invitations where accepted_athlete_id in ('${a.profileId}','${b.profileId}');`)[0][0]);
  });

  test('IN7 el plan del coach cambia después de invitar: Élite ya no se acepta', async () => {
    const email = `a25-f14${RUN}-down@a25.test`;
    const inv = await invite(A.coachE2.client, email, 'ELITE');
    const ath = await registerAthlete('down', { email });
    sql(`update public.coaches_profile set b2b_plan='IGNICION' where id='${coachE2Id}';`);
    const r = await resolveCode(ath, inv.data.code);
    const c = await complete(ath, inv.data.code);
    verify('IN7.1', 'si el coach ya no puede vender Élite, la invitación Élite no se acepta, no se vincula y sigue PENDIENTE', 'INVITE_NOT_FOUND/INVALID_OR_UNAUTHORIZED_INVITE_CODE/f/PENDING', `${r?.code}/${code(c.error)}/${state(ath).split('/')[0]}/${statusOf(inv.data.id)}`);
    sql(`update public.coaches_profile set b2b_plan='ELITE' where id='${coachE2Id}';`);
    const c2 = await completeCall(ath, inv.data.code);
    verify('IN7.2', 'restablecido el plan del coach, la misma invitación se acepta', 'true/ELITE/ACCEPTED', `${c2.data?.allowed}/${c2.data?.athlete_plan}/${statusOf(inv.data.id)}`);
  });

  test('IN8 un fallo del alta no consume la invitación', async () => {
    const email = `a25-f14${RUN}-fail@a25.test`;
    const inv = await invite(A.coachE.client, email, 'EVOLUCION');
    const ath = await registerAthlete('fail', { email });
    // (a) falta una de las tres fotos: el alta falla antes de consumir
    const names = ['front', 'side', 'back'].map((v) => `${ath.profileId}/week_0/${v}/${randomBytes(4).toString('hex')}.jpg`);
    sql(names.slice(0, 2).map((n) => `insert into storage.objects (bucket_id, name, owner) values ('athlete_evidence', '${n}', '${ath.id}');`).join('\n'));
    ath.photos = names;
    const f1 = await completeCall(ath, inv.data.code);
    verify('IN8.1', 'con una foto sin subir el alta falla; la invitación sigue PENDIENTE y el atleta sin vincular', 'ONBOARDING_EVIDENCE_OBJECT_MISSING/PENDING/f', `${code(f1.error)}/${statusOf(inv.data.id)}/${state(ath).split('/')[0]}`);
    // (b) fallo DESPUÉS de consumir (al avisar al coach): todo se revierte, incluida la aceptación
    sql(`insert into storage.objects (bucket_id, name, owner) values ('athlete_evidence', '${names[2]}', '${ath.id}');
create or replace function public.f14_fail_notify() returns trigger language plpgsql as $$ begin raise exception 'F14_FORCED_FAILURE'; end $$;
create trigger f14_force_failure before insert on public.system_notifications for each row execute function public.f14_fail_notify();`);
    const f2 = await completeCall(ath, inv.data.code);
    verify('IN8.2', 'un fallo tras consumir la invitación (aviso al coach) revierte TODO: la invitación sigue PENDIENTE, sin vínculo, sin fotos guardadas', 'F14_FORCED_FAILURE/PENDING/f/0', `${code(f2.error)}/${statusOf(inv.data.id)}/${state(ath).split('/')[0]}/${sql(`select count(*) from public.athlete_photos where athlete_id='${ath.profileId}';`)[0][0]}`);
    sql('drop trigger f14_force_failure on public.system_notifications; drop function public.f14_fail_notify();');
    const ok = await completeCall(ath, inv.data.code);
    verify('IN8.3', 'sin el fallo, la misma invitación se acepta (seguía disponible)', 'true/ACCEPTED/t', `${ok.data?.allowed}/${statusOf(inv.data.id)}/${state(ath).split('/')[0]}`);
  });

  test('IN9 concurrencia: doble envío, aceptación frente a revocación y dos altas a la vez', async () => {
    // (a) el mismo atleta envía el alta dos veces a la vez
    const email = `a25-f14${RUN}-race@a25.test`;
    const inv = await invite(A.coachE.client, email, 'EVOLUCION');
    const ath = await registerAthlete('race', { email });
    addPhotos(ath);
    const both = await Promise.all([completeCall(ath, inv.data.code), completeCall(ath, inv.data.code)]);
    const oks = both.filter((x) => x.data?.allowed).length;
    verify('IN9.1', 'doble envío simultáneo del mismo atleta: exactamente uno prospera y la invitación se consume una sola vez', '1/ACCEPTED/t/1', `${oks}/${statusOf(inv.data.id)}/${state(ath).split('/')[0]}/${sql(`select count(*) from public.athlete_photos where athlete_id='${ath.profileId}' and week_number=0;`)[0][0]}`);
    // (b) aceptación frente a revocación, 5 rondas
    const outcomes = [];
    for (let i = 0; i < 5; i += 1) {
      const em = `a25-f14${RUN}-rv${i}@a25.test`;
      const iv = await invite(A.coachE.client, em, 'IGNICION');
      const at = await registerAthlete(`rv${i}`, { email: em });
      addPhotos(at);
      const [c, rv] = await Promise.all([completeCall(at, iv.data.code), A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: iv.data.id })]);
      const linked = state(at).split('/')[0] === 't';
      const st = statusOf(iv.data.id);
      const consistent = (linked && st === 'ACCEPTED' && !!c.data?.allowed && !!rv.error) || (!linked && st === 'REVOKED' && !!c.error && !rv.error);
      outcomes.push(`${linked ? 'aceptada' : 'revocada'}:${consistent}`);
    }
    verify('IN9.2', '5 rondas de aceptación frente a revocación: siempre un único ganador y un estado coherente (o vinculado y ACEPTADA, o sin vincular y REVOCADA)', 'true', String(outcomes.every((o) => o.endsWith(':true'))));
    // (c) dos creaciones simultáneas del mismo correo
    const em2 = `a25-f14${RUN}-twin@a25.test`;
    const twins = await Promise.all([invite(A.coachE.client, em2, 'IGNICION'), invite(A.coachE.client, em2, 'IGNICION')]);
    verify('IN9.3', 'dos invitaciones simultáneas al mismo correo: una prospera y la otra recibe duplicado; solo queda una PENDIENTE', '1/GENESIS_INVITE_DUPLICATE_PENDING/1', `${twins.filter((x) => !x.error).length}/${code(twins.find((x) => x.error)?.error)}/${sql(`select count(*) from public.coach_athlete_invitations where invited_email='${em2}' and status='PENDING';`)[0][0]}`);
    // (d) dos atletas distintos con la misma invitación: solo el del correo invitado
    const em3 = `a25-f14${RUN}-two@a25.test`;
    const iv3 = await invite(A.coachE.client, em3, 'IGNICION');
    const right = await registerAthlete('tworight', { email: em3 });
    const wrong = await registerAthlete('twowrong');
    addPhotos(right); addPhotos(wrong);
    const pair = await Promise.all([completeCall(right, iv3.data.code), completeCall(wrong, iv3.data.code)]);
    verify('IN9.4', 'dos altas simultáneas con el mismo código desde cuentas distintas: solo prospera la del correo invitado', 'true/false/ACCEPTED', `${!!pair[0].data?.allowed}/${!!pair[1].data?.allowed}/${statusOf(iv3.data.id)}`);
  });

  test('IN10 revocar: propietario, estados y repetición', async () => {
    const inv = await invite(A.coachE.client, `a25-f14${RUN}-rev@a25.test`, 'IGNICION');
    const r1 = await A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: inv.data.id });
    const r2 = await A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: inv.data.id });
    verify('IN10.1', 'el coach revoca la suya; revocar otra vez se rechaza', 'REVOKED/GENESIS_INVITE_NOT_REVOCABLE', `${r1.data?.status}/${code(r2.error)}`);
    const acc = await A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: ac.inv.data.id });
    verify('IN10.2', 'una invitación ya ACEPTADA no se puede revocar y el atleta sigue vinculado', 'GENESIS_INVITE_NOT_REVOCABLE/ACCEPTED/t', `${code(acc.error)}/${statusOf(ac.inv.data.id)}/${state(ac.ath).split('/')[0]}`);
    const none = await A.coachE.client.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: '00000000-0000-4000-8000-000000000000' });
    verify('IN10.3', 'una invitación inexistente no se revoca', 'GENESIS_INVITE_NOT_FOUND', code(none.error));
  });

  test('IN11 el código no aparece en registros ni artefactos', async () => {
    const logs = ['db', 'auth', 'rest'].map((s) => spawnSync('docker', ['logs', `supabase_${s}_genesis-a25`], { encoding: 'utf8', maxBuffer: 1 << 28 })).map((r) => `${r.stdout}\n${r.stderr}`).join('\n');
    const inLogs = secrets.filter((s) => logs.includes(s)).length;
    verify('IN11.1', `ninguno de los ${secrets.length} códigos generados aparece en los registros de la base de datos, Auth ni REST del laboratorio`, '0', String(inLogs));
    const inTable = secrets.filter((s) => sql(`select count(*) from public.coach_athlete_invitations where code_hash='${s}' or invited_email='${s}';`)[0][0] !== '0').length;
    verify('IN11.2', 'ninguno se guarda en claro en la tabla', '0', String(inTable));
    const anyColumn = sql("select count(*) from public.coach_athlete_invitations t where t::text ~ 'INV-[0-9A-F]{32}';")[0][0];
    verify('IN11.3', 'ninguna fila contiene un texto con forma de código', '0', anyColumn);
  });
});

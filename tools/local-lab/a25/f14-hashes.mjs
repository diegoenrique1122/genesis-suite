// F1.4: mide en genesis-a25 los hashes (left(md5(prosrc),10)) de las dos funciones de alta ANTES y DESPUÉS de aplicar la migración
// 20261130120000, y comprueba que la restauración devuelve definiciones, ACL, propietario y comentarios al estado previo.
// SOLO genesis-a25; no crea datos ni cuentas. Uso: node tools/local-lab/a25/f14-hashes.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO, assertTarget, sql } from './harness.mjs';

assertTarget();
const MIGRATION = readFileSync(resolve(REPO, 'supabase/migrations/20261130120000_genesis_athlete_nominal_invitation.sql'), 'utf8');
const FNS = {
  resolve_coach_invite: "'public.resolve_coach_invite(text)'::regprocedure",
  complete_athlete_onboarding: "'public.complete_athlete_onboarding(text,text,integer,numeric,numeric,text,text,text,text,text,text,boolean)'::regprocedure",
};
const NEW_FNS = {
  genesis_coach_create_athlete_invitation: "'public.genesis_coach_create_athlete_invitation(text,text)'::regprocedure",
  genesis_coach_list_athlete_invitations: "'public.genesis_coach_list_athlete_invitations()'::regprocedure",
  genesis_coach_revoke_athlete_invitation: "'public.genesis_coach_revoke_athlete_invitation(uuid)'::regprocedure",
  'private.genesis_invitation_code_hash': "'private.genesis_invitation_code_hash(text)'::regprocedure",
};
const one = (q) => sql(q)[0].join('|');
const hash = (fn) => one(`select left(md5(prosrc),10), length(prosrc) from pg_proc where oid=${fn};`);
const meta = (fn) => one(`select pg_get_userbyid(p.proowner), coalesce(p.proacl::text,''), md5(coalesce(obj_description(p.oid,'pg_proc'),'')), p.prosecdef::text, coalesce(p.proconfig::text,''), p.provolatile::text from pg_proc p where p.oid=${fn};`);
const defB64 = (fn) => sql(`select encode(convert_to(pg_get_functiondef(${fn}),'UTF8'),'base64');`).map((r) => r.join('|')).join('');
const snapshot = () => Object.fromEntries(Object.entries(FNS).map(([k, fn]) => [k, { hash: hash(fn), meta: meta(fn), def: defB64(fn) }]));

const EXPECTED_INITIAL = { resolve_coach_invite: '5cfbcc80dc', complete_athlete_onboarding: '5c60a2a464' };
let restored = false;
const before = snapshot();
for (const [k, v] of Object.entries(before)) console.log(`ANTES    ${k}: ${v.hash} | ${v.meta}`);
const initialOk = Object.entries(EXPECTED_INITIAL).every(([k, h]) => before[k].hash.startsWith(h));
console.log(`hashes iniciales = esperados: ${initialOk}`);
if (!initialOk || one("select to_regclass('public.coach_athlete_invitations') is null;") !== 't') {
  console.log('Estado inicial inesperado: no se aplica nada.');
  process.exit(1);
}
let exit = 1;
try {
  sql(MIGRATION);
  const after = snapshot();
  for (const [k, v] of Object.entries(after)) console.log(`DESPUÉS  ${k}: ${v.hash} | ${v.meta} | ACL/propietario/comentario iguales: ${v.meta === before[k].meta}`);
  for (const [k, fn] of Object.entries(NEW_FNS)) console.log(`NUEVA    ${k}: ${hash(fn)} | ${meta(fn)}`);
  console.log(`tabla: ${one("select relrowsecurity::text, has_table_privilege('authenticated','public.coach_athlete_invitations','SELECT')::text, has_table_privilege('anon','public.coach_athlete_invitations','SELECT')::text from pg_class where oid='public.coach_athlete_invitations'::regclass;")} (RLS, SELECT authenticated, SELECT anon)`);
  // Restauración: definiciones previas (idénticas byte a byte) y retirada de lo que creó la migración.
  sql(Object.values(before).map((v) => `${Buffer.from(v.def, 'base64').toString('utf8')};`).join('\n'));
  sql('drop function if exists public.genesis_coach_create_athlete_invitation(text, text); drop function if exists public.genesis_coach_list_athlete_invitations(); drop function if exists public.genesis_coach_revoke_athlete_invitation(uuid); drop table if exists public.coach_athlete_invitations; drop function if exists private.genesis_invitation_code_hash(text);');
  restored = true;
  const back = snapshot();
  const same = Object.keys(before).every((k) => back[k].hash === before[k].hash && back[k].meta === before[k].meta && back[k].def === before[k].def);
  const gone = one("select (select count(*) from pg_proc where proname like 'genesis_coach_%athlete_invitation%' or proname='genesis_invitation_code_hash')::text, (to_regclass('public.coach_athlete_invitations') is null)::text;");
  for (const [k, v] of Object.entries(back)) console.log(`RESTAURADA ${k}: ${v.hash}`);
  console.log(`restauración: definiciones, ACL, propietario y comentarios idénticos = ${same}; objetos nuevos restantes/tabla ausente = ${gone}`);
  exit = same && gone === '0|true' ? 0 : 1;
} catch (e) {
  console.log('error:', e.message);
} finally {
  if (!restored) {
    try {
      sql(Object.values(before).map((v) => `${Buffer.from(v.def, 'base64').toString('utf8')};`).join('\n'));
      sql('drop function if exists public.genesis_coach_create_athlete_invitation(text, text); drop function if exists public.genesis_coach_list_athlete_invitations(); drop function if exists public.genesis_coach_revoke_athlete_invitation(uuid); drop table if exists public.coach_athlete_invitations; drop function if exists private.genesis_invitation_code_hash(text);');
      console.log('restauración de emergencia aplicada');
    } catch (e) { console.log('FALLÓ la restauración de emergencia:', e.message); }
  }
  process.exit(exit);
}

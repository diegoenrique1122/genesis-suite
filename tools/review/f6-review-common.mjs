// F6 · Utilidades compartidas de las pruebas ALOJADAS en el proyecto de revisión genesis-f5-review (tmavvpogmyhecocmhrtz).
// Solo se ejecutan a través de tools/review/with-review-keys.mjs (claves en memoria, salida filtrada). Nunca producción.
//
// Cuentas QA: se crean con la API de administración de Auth (f0-<corrida>-<papel>@example.test, contraseña aleatoria en
// memoria, sin correo) y el arnés de F0 se redirige a ellas: pg_temp.f0_user busca la cuenta por etiqueta en vez de
// insertarla en auth.users. Así, las mismas utilidades del laboratorio (coach, atleta, plaza, registro diario, f0_as) preparan
// el estado en revisión sobre cuentas Auth completas (con identidad), que se borran al final.
// Toda escritura en revisión afecta solo a filas de las cuentas y objetos QA de la corrida; la limpieza se comprueba con la
// instantánea completa (public/private fila a fila; auth y storage por identidad) tomada antes de empezar.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { STAGING, assertStagingLink, queryStaging, rowsStaging } from '../../scripts/lab/f0-lib.mjs';
import { redact } from '../../scripts/lab/lib.mjs';
import { SNAPSHOT_SQL } from '../release/release-common.mjs';

export const REPO = resolve(import.meta.dirname, '../..');
export const FORBIDDEN_REF = 'kfcprkjhlcimdfcxputm';
export const API = `https://${STAGING.ref}.supabase.co`;
export const RETENTION_URL = `${API}/functions/v1/genesis-meal-evidence-retention`;
export const BUCKET = 'athlete_evidence';

/** Claves del proyecto de revisión entregadas por with-review-keys.mjs (nunca se imprimen). */
export function reviewKeys({ secret = false } = {}) {
  assertStagingLink();
  const keys = { publicKey: process.env.GENESIS_REVIEW_PUBLIC_KEY, adminKey: process.env.GENESIS_REVIEW_ADMIN_KEY };
  if (secret) Object.assign(keys, { secretKey: process.env.GENESIS_REVIEW_SECRET_KEY, anonKey: process.env.GENESIS_REVIEW_ANON_KEY });
  const missing = Object.entries(keys).filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new Error(`faltan claves (${missing.join(', ')}): usa tools/review/with-review-keys.mjs${secret ? ' --with-secret' : ''}`);
  if (API.includes(FORBIDDEN_REF)) throw new Error('destino prohibido');
  return keys;
}

export const adminClient = (adminKey) => createClient(API, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });

// --- SQL en revisión (CLI enlazado; cada llamada es una conexión nueva)
const asText = (value) => (value === null || value === undefined ? ''
  : typeof value === 'object' ? JSON.stringify(value) : typeof value === 'boolean' ? (value ? 't' : 'f') : String(value));
/**
 * Filas como arrays de texto. El JSON del CLI no conserva el orden del SELECT: las consultas de varias columnas deben usar
 * alias c1, c2, c3… (se ordenan por nombre). Los booleanos convertidos a texto en SQL llegan como 'true'/'false'.
 */
export const rows = (sql) => rowsStaging(sql).map((row) => Object.keys(row).sort().map((key) => asText(row[key])));
export const one = (sql) => rows(sql)[0]?.[0] ?? '';
/** Ejecuta un guion (con su propio begin/commit). Lanza si el CLI informa de un error. */
export function exec(sql) {
  const r = queryStaging({ sql });
  if (r.status !== 0) {
    const lines = redact(`${r.stdout}\n${r.stderr}`).split('\n').filter((line) => /error|ERROR|exception/i.test(line));
    throw new Error(`SQL en revisión (estado ${r.status}): ${lines.join(' ').slice(0, 600)}`);
  }
  return r.stdout;
}
/**
 * Ejecuta un bloque que termina con `raise exception '<marca>:%:<marca>', valor` (todo se revierte) y devuelve el valor.
 * Sirve para leer resultados de funciones con efectos (PLAN, f0_as) sin persistir nada.
 */
export function probe(sql, marker) {
  const r = queryStaging({ sql });
  const match = `${r.stdout}\n${r.stderr}`.match(new RegExp(`${marker}:([^\\n"]*?):${marker}`));
  if (!match) throw new Error(`la sonda ${marker} no devolvió su resultado: ${redact(r.stderr).split('\n').filter((l) => /ERROR/.test(l)).join(' ').slice(0, 300)}`);
  return match[1];
}

/**
 * Guarda previa a EXECUTE_SYNTHETIC: la lista de candidatas sintéticas vencidas (PLAN sin reclamar, dentro de un bloque que
 * se revierte) debe ser EXACTAMENTE `expectedPaths` (recuento y md5 de las rutas ordenadas). No imprime rutas.
 */
export function syntheticDueMatches(expectedPaths) {
  const value = probe(`do $guard$
declare v jsonb; n integer; h text;
begin
  v := public.genesis_meal_evidence_purge('PLAN', jsonb_build_object('mode', 'EXECUTE_SYNTHETIC', 'limit', 50));
  select count(*), md5(coalesce(string_agg(c ->> 'path', ',' order by (c ->> 'path') collate "C"), '')) into n, h
  from jsonb_array_elements(v -> 'candidates') c;
  raise exception 'F6GUARD:%|%:F6GUARD', n, h;
end $guard$;`, 'F6GUARD');
  const expected = `${expectedPaths.length}|${createHash('md5').update([...expectedPaths].sort().join(',')).digest('hex')}`;
  return { ok: value === expected, count: Number(value.split('|')[0]) };
}

export const snapshot = () => JSON.parse(one(SNAPSHOT_SQL));
export function diffSnapshots(before, after) {
  return Object.keys({ ...before, ...after }).filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name])).sort();
}

// --- Arnés de F0 redirigido a cuentas Auth reales
const harness = readFileSync(resolve(REPO, 'supabase/tests/f0/00_harness.sql'), 'utf8');
export const reviewHarness = `${harness}
-- Revisión: las cuentas QA ya existen (API de administración de Auth); f0_user las busca por etiqueta en vez de insertarlas.
create or replace function pg_temp.f0_user(p_type text, p_tag text)
returns uuid
language plpgsql
as $f6user$
declare
  v_id uuid;
begin
  select u.id into strict v_id from auth.users u
  where u.email = 'f0-' || lower(p_tag) || '@example.test' and u.raw_user_meta_data ->> 'genesis_registration_type' = p_type;
  update public.users_master set account_status = 'ACTIVE' where id = v_id;
  if not exists (select 1 from auth.sessions s where s.user_id = v_id) then
    insert into auth.sessions (id, user_id, created_at, updated_at, aal) values (gen_random_uuid(), v_id, now(), now(), 'aal1');
  end if;
  return v_id;
end;
$f6user$;
`;

/**
 * Crea las cuentas QA con la API de administración (sin correo). `created` recibe cada id en cuanto existe, para que la
 * limpieza las borre aunque falle una alta posterior.
 */
export async function createAccounts(admin, tag, specs, created, password = `${randomBytes(18).toString('base64url')}A9!`) {
  const users = {};
  for (const { key, type } of specs) {
    const email = `f0-${tag}-${key}@example.test`.toLowerCase();
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `F0 ${tag}-${key}` },
    });
    if (error || !data?.user?.id) throw new Error(`alta QA ${key}: ${error?.message ?? 'sin usuario'}`);
    created.push(data.user.id);
    users[key] = { id: data.user.id, email };
  }
  return { password, users };
}

/**
 * Borra todo lo de la corrida: objetos bajo las carpetas de los atletas QA, metadatos de evidencia, ejecuciones de purga desde
 * el inicio de la corrida y filas de las cuentas QA; después, las cuentas con la API de administración.
 */
export async function cleanupRun(admin, { userIds, athleteIds = [], paths = [], runStart = null }) {
  const quoted = (list) => list.map((v) => `'${String(v).replace(/'/g, "''")}'`).join(', ');
  if (paths.length) await admin.storage.from(BUCKET).remove(paths).catch(() => {});
  const users = quoted(userIds);
  const athletes = quoted(athleteIds);
  const objects = quoted(paths);
  const statements = ['begin;', "select set_config('storage.allow_delete_query', 'true', true);"];
  if (athleteIds.length) statements.push(`delete from storage.objects where bucket_id = '${BUCKET}' and split_part(name, '/', 1) in (${athletes});`);
  if (paths.length) statements.push(`delete from storage.objects where bucket_id = '${BUCKET}' and name in (${objects});`);
  if (athleteIds.length) statements.push(`delete from private.meal_evidence_lifecycle where athlete_id in (${athletes});`);
  if (paths.length) statements.push(`delete from private.meal_evidence_lifecycle where object_path in (${objects});`);
  if (runStart) statements.push(`delete from private.meal_evidence_purge_runs where started_at >= '${runStart}'::timestamptz;`);
  if (athleteIds.length) statements.push(`delete from public.system_notifications where resource_id::text in (${athletes});`);
  if (userIds.length) {
    statements.push(
      'alter table public.chat_messages disable trigger trg_broadcast_genesis_chat_change;',
      `delete from public.chat_messages where sender_id in (${users}) or recipient_id in (${users});`,
      'alter table public.chat_messages enable trigger trg_broadcast_genesis_chat_change;',
      `delete from public.system_notifications where recipient_id in (${users});`,
      `delete from public.audit_logs where user_id in (${users});`,
      `delete from public.athlete_photos where athlete_id in (select id from public.athletes_profile where user_id in (${users}));`,
      `delete from public.daily_logs where user_id in (${users});`,
      `delete from public.user_preferences where user_id in (${users});`,
      `delete from public.athletes_profile where user_id in (${users});`,
      `delete from public.coaches_profile where user_id in (${users});`,
      `delete from public.users_master where id in (${users});`,
    );
  }
  statements.push('commit;');
  exec(statements.join('\n'));
  const failures = [];
  for (const id of [...userIds].reverse()) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not.?found/i.test(error.message)) failures.push(error.message);
  }
  if (userIds.length) exec(`begin; delete from auth.users where id in (${users}); commit;`);
  return failures;
}

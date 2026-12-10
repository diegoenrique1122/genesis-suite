// F7.5 · Reinicio administrativo de atletas de PRUEBA: constantes y generadores de SQL puros (sin E/S; probados en
// tests/unit/f7-5-athlete-reset.test.mjs). La orquestación vive en tools/admin/athlete-reset.mjs.
//
// Contrato (ver docs/F7_5_ATHLETE_RESET.md):
// - Se conservan la cuenta Auth (id, correo, contraseña, identidades), users_master (rol ATHLETE, estado), las preferencias de
//   cuenta (idioma/unidades, correo, suscripciones push) y el historial de auditoría.
// - Se borra todo lo que cuelga del perfil de atleta por la cascada CANÓNICA del producto (DELETE de athletes_profile, la misma
//   que usa la baja de cuenta) más las filas propias del usuario que no cuelgan del perfil (borradores del alta, registros
//   diarios, notificaciones y envíos push del atleta, métricas piloto que él generó).
// - El perfil se vuelve a crear con el MISMO id, user_id y created_at y el resto de columnas en su valor por defecto: el estado
//   exacto que deja el alta de cuenta (handle_genesis_auth_signup) antes del cuestionario. coach_id queda NULL porque el
//   contrato del alta (complete_athlete_onboarding) solo vincula al coach mediante su código; el coach anterior queda anotado
//   en la auditoría y en el respaldo.
// - Las cuentas de Super Admin y de coach (y cualquier cuenta con perfil de coach) quedan excluidas EN EL SERVIDOR: la función
//   aborta si un objetivo no es ATHLETE activo sin perfil de coach, y comprueba dentro de la misma transacción que ninguna fila
//   ajena a los objetivos cambió.
import { createHash } from 'node:crypto';

export const REFS = Object.freeze({ production: 'kfcprkjhlcimdfcxputm', review: 'tmavvpogmyhecocmhrtz' });
export const TARGETS = Object.freeze(['docker', 'review']);
export const ATHLETE_BUCKETS = Object.freeze(['athlete_evidence', 'progress_photos', 'evidencia']);
export const AUDIT = Object.freeze({
  reset: 'ATHLETE_TEST_RESET',
  storage: 'ATHLETE_TEST_RESET_STORAGE',
  restore: 'ATHLETE_TEST_RESTORE',
  restoreStorage: 'ATHLETE_TEST_RESTORE_STORAGE',
});
export const LOCK_KEY = 750_175; // pg_advisory_xact_lock: un solo reinicio/restauración a la vez por proyecto.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RUN_ID_RE = /^f75-[a-z0-9][a-z0-9-]{3,46}$/;

// ---------------------------------------------------------------------------------------------------------------------------
// Tablas afectadas. Dentro de las funciones pg_temp, p_aids = ids de athletes_profile y p_uids = ids de usuario (Auth).
// `w` selecciona las filas de los objetivos; la cascada desde athletes_profile llega a TODAS las de `cascade: true`
// (comprobado contra el catálogo en cada ejecución: CASCADE_CLOSURE_SQL). El orden es el de restauración (padres primero).
// `defer`: columnas con referencia circular que se insertan a NULL y se rellenan al final de la restauración.
// ---------------------------------------------------------------------------------------------------------------------------
const A = 'p_aids';
const U = 'p_uids';
const PROGRAMS = `(select p.id from public.athlete_programs p where p.athlete_id = any(${A}))`;
const PLANS = `(select n.id from public.athlete_nutrition_plans n where n.athlete_id = any(${A}) or n.program_id in ${PROGRAMS})`;
const VERSIONS = `(select v.id from public.athlete_nutrition_plan_versions v where v.plan_id in ${PLANS})`;
const MEALS = `(select m.id from public.athlete_nutrition_meals m where m.version_id in ${VERSIONS})`;
const SESSIONS = `(select s.id from public.athlete_training_sessions s where s.athlete_id = any(${A}) or s.program_id in ${PROGRAMS})`;
const NOTIFICATIONS = `(select sn.id from public.system_notifications sn where sn.recipient_id = any(${U}))`;
const byAthlete = `athlete_id = any(${A})`;

export const RESET_TABLES = Object.freeze([
  { t: 'public.athlete_programs', w: byAthlete, cascade: true, area: 'programas' },
  { t: 'public.athlete_nutrition_plans', w: `athlete_id = any(${A}) or program_id in ${PROGRAMS}`, cascade: true, defer: ['active_version_id'], area: 'nutrición' },
  { t: 'public.athlete_nutrition_plan_versions', w: `plan_id in ${PLANS}`, cascade: true, area: 'nutrición' },
  { t: 'public.athlete_nutrition_meals', w: `version_id in ${VERSIONS}`, cascade: true, area: 'nutrición' },
  { t: 'public.athlete_nutrition_meal_items', w: `meal_id in ${MEALS}`, cascade: true, area: 'nutrición' },
  { t: 'private.nutrition_meal_locks', w: `version_id in ${VERSIONS}`, cascade: true, area: 'nutrición' },
  { t: 'private.nutrition_version_schedule', w: `version_id in ${VERSIONS} or plan_id in ${PLANS}`, cascade: true, area: 'nutrición' },
  { t: 'private.nutrition_survey_requests', w: byAthlete, cascade: true, area: 'encuestas y reevaluaciones' },
  { t: 'private.nutrition_survey_answers', w: byAthlete, cascade: true, area: 'encuestas y reevaluaciones' },
  { t: 'private.nutrition_proposals', w: byAthlete, cascade: true, area: 'propuestas' },
  { t: 'private.pilot_nutrition_baselines', w: `version_id in ${VERSIONS}`, cascade: true, area: 'nutrición' },
  { t: 'private.protocol_reassessment_requests', w: byAthlete, cascade: true, area: 'encuestas y reevaluaciones' },
  { t: 'private.athlete_goal_changes', w: byAthlete, cascade: true, area: 'encuestas y reevaluaciones' },
  { t: 'public.athlete_training_sessions', w: `athlete_id = any(${A}) or program_id in ${PROGRAMS}`, cascade: true, area: 'sesiones' },
  { t: 'private.training_exercise_facts', w: `athlete_id = any(${A}) or session_id in ${SESSIONS}`, cascade: true, area: 'progreso' },
  { t: 'private.training_exercise_occurrences', w: `athlete_id = any(${A}) or session_id in ${SESSIONS}`, cascade: true, area: 'progreso' },
  { t: 'private.training_volume_references', w: byAthlete, cascade: true, area: 'progreso', shared: 'referencia de volumen escrita por el coach para ESTE atleta' },
  { t: 'private.discipline_training_schedules', w: byAthlete, cascade: true, defer: ['replaces'], area: 'Disciplina' },
  { t: 'private.discipline_day_contexts', w: byAthlete, cascade: true, area: 'Disciplina' },
  { t: 'private.discipline_day_events', w: byAthlete, cascade: true, area: 'Disciplina' },
  { t: 'private.athlete_discipline_snapshots', w: byAthlete, cascade: true, area: 'Disciplina' },
  { t: 'public.athlete_daily_metrics', w: byAthlete, cascade: true, area: 'progreso' },
  { t: 'public.athlete_schedules', w: byAthlete, cascade: true, area: 'Disciplina' },
  { t: 'public.athlete_earned_badges', w: byAthlete, cascade: true, area: 'insignias' },
  { t: 'private.coach_badge_awards', w: byAthlete, cascade: true, area: 'insignias', shared: 'insignia otorgada por el coach a ESTE atleta' },
  { t: 'private.womens_performance_permissions', w: byAthlete, cascade: true, area: "Women's" },
  { t: 'private.womens_performance_checkins', w: byAthlete, cascade: true, area: "Women's" },
  { t: 'private.womens_performance_clinical', w: byAthlete, cascade: true, area: "Women's" },
  { t: 'private.womens_performance_shares', w: byAthlete, cascade: true, area: "Women's", shared: 'comparticiones del atleta con su coach' },
  { t: 'private.womens_performance_legacy', w: byAthlete, cascade: true, area: "Women's" },
  { t: 'public.athlete_photos', w: byAthlete, cascade: true, area: 'fotos y archivos' },
  { t: 'private.meal_evidence_lifecycle', w: byAthlete, cascade: true, area: 'fotos y archivos' },
  { t: 'private.triage_decisions', w: byAthlete, cascade: true, area: 'bandeja del coach', shared: 'decisiones de bandeja del coach sobre ESTE atleta' },
  { t: 'private.triage_events', w: byAthlete, cascade: true, area: 'bandeja del coach', shared: 'eventos de bandeja del coach sobre ESTE atleta' },
  // Filas del USUARIO que no cuelgan del perfil: se borran explícitamente (antes del perfil).
  { t: 'public.athlete_onboarding_drafts', w: `user_id = any(${U})`, cascade: false, area: 'borradores del alta' },
  { t: 'public.daily_logs', w: `user_id = any(${U})`, cascade: false, area: 'Disciplina' },
  { t: 'public.system_notifications', w: `recipient_id = any(${U})`, cascade: false, area: 'notificaciones' },
  { t: 'public.push_delivery_jobs', w: `recipient_id = any(${U}) or notification_id in ${NOTIFICATIONS}`, cascade: false, area: 'notificaciones' },
  { t: 'private.pilot_metric_events', w: `actor_id = any(${U})`, cascade: false, area: 'métricas piloto' },
]);
export const USER_KEYED_DELETE_ORDER = Object.freeze([
  'public.push_delivery_jobs', 'public.system_notifications', 'public.athlete_onboarding_drafts', 'public.daily_logs', 'private.pilot_metric_events',
]);
export const PROFILE_TABLE = 'public.athletes_profile';
export const PROFILE_KEEP = Object.freeze(['id', 'user_id', 'created_at']);

// Lo que se CONSERVA (y por qué) y lo que se SEÑALA sin borrar (compartido con el coach u otra persona).
export const KEPT = Object.freeze([
  { t: 'auth.users / auth.identities', why: 'cuenta: id de Auth, correo, contraseña e identidades (credenciales intactas)' },
  { t: 'public.users_master', why: 'rol ATHLETE, estado ACTIVE y nombre de la cuenta' },
  { t: 'public.user_preferences', why: 'preferencia de cuenta (idioma y unidades), no es progreso ni respuesta del cuestionario' },
  { t: 'private.email_preferences (+ events)', why: 'consentimiento de correo de la cuenta y su historial (registro legal)' },
  { t: 'public.push_subscriptions', why: 'dispositivos registrados por la persona; no contienen datos de entrenamiento' },
  { t: 'public.audit_logs', why: 'historial de auditoría (append-only); el propio reinicio añade su fila' },
  { t: 'public.account_lifecycle_operations', why: 'historial de operaciones de ciclo de vida de la cuenta' },
  { t: 'public.profiles (heredada)', why: 'tabla heredada sin uso; 0 filas en revisión' },
]);
export const FLAGGED = Object.freeze([
  { key: 'chat_messages', label: 'chat con el coach', sql: `select count(*) from public.chat_messages x where x.sender_id = $UID or x.recipient_id = $UID` },
  { key: 'community_messages', label: 'mensajes de comunidad', sql: `select count(*) from public.community_messages x where x.sender_id = $UID` },
  { key: 'invitations', label: 'invitaciones nominales del coach', sql: `select count(*) from public.coach_athlete_invitations x where x.accepted_user_id = $UID or x.accepted_athlete_id = $AID or x.invited_email = $EMAIL` },
  { key: 'coach_notifications', label: 'notificaciones a otras cuentas sobre el atleta', sql: `select count(*) from public.system_notifications x where (x.resource_id = $AID or x.resource_id = $UID) and x.recipient_id is distinct from $UID` },
  // El aviso «¡Nuevo Atleta en Sala de Espera!» que el alta envía al coach no lleva resource_id: solo nombra al atleta en el
  // mensaje. Se cuenta (aproximado) por el coach actual y el nombre actual del perfil; queda en el historial del coach.
  { key: 'coach_new_athlete_notices', label: 'avisos «nuevo atleta» al coach (sin id de recurso; por nombre, aproximado)', sql: `select count(*) from public.system_notifications x join public.athletes_profile ap on ap.id = $AID join public.coaches_profile cp on cp.id = ap.coach_id where x.type = 'NEW_ATHLETE' and x.resource_id is null and x.recipient_id = cp.user_id and nullif(btrim(ap.full_name), '') is not null and strpos(x.message, btrim(ap.full_name)) > 0` },
]);

// ---------------------------------------------------------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------------------------------------------------------
export const md5 = (text) => createHash('md5').update(text).digest('hex');
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export function assertUuids(list, label = 'ids') {
  if (!Array.isArray(list) || !list.length) throw new Error(`${label}: lista vacía`);
  for (const id of list) if (!UUID_RE.test(String(id))) throw new Error(`${label}: «${id}» no es un UUID`);
  if (new Set(list.map((v) => v.toLowerCase())).size !== list.length) throw new Error(`${label}: ids repetidos`);
  return list.map((v) => v.toLowerCase());
}
export const uuidArray = (list) => `array[${assertUuids(list).map((id) => `'${id}'`).join(',')}]::uuid[]`;
export const sqlText = (value) => `'${String(value).replace(/'/g, "''")}'`;

/** Huella del alcance: md5 de los ids de usuario ordenados (la misma expresión que usa el servidor). */
export const scopeFingerprint = (uids) => md5([...assertUuids(uids)].sort().join(','));

/** Cita en dólares con una etiqueta que no aparece en el texto. */
export function dollarQuote(text, base = 'f75') {
  for (let i = 0; i < 1000; i += 1) {
    const tag = `$${base}${i ? `_${i}` : ''}$`;
    if (!text.includes(tag)) return `${tag}${text}${tag}`;
  }
  throw new Error('no se encontró etiqueta de cita libre');
}

export function assertTarget(target) {
  if (!TARGETS.includes(target)) throw new Error(`destino no admitido: ${target} (solo ${TARGETS.join(' o ')}; producción está excluida)`);
}

/** Etiqueta imprimible: parte local del correo SOLO para dominios sintéticos; si no, un hash corto. */
export function accountLabel(email, uid) {
  const e = String(email ?? '').toLowerCase();
  if (/@example\.(com|test)$/.test(e)) return e.split('@')[0];
  return `cuenta-${md5(String(uid)).slice(0, 8)}`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Funciones pg_temp comunes (viven solo en la sesión del script; nada se instala en el proyecto).
// ---------------------------------------------------------------------------------------------------------------------------
/** jsonb_build_object admite como máximo 100 argumentos: se encadenan bloques de 40 pares con ||. */
export function jsonbObject(pairs) {
  const chunks = [];
  for (let i = 0; i < pairs.length; i += 40) chunks.push(`jsonb_build_object(\n    ${pairs.slice(i, i + 40).join(',\n    ')})`);
  if (!chunks.length) return "'{}'::jsonb";
  return chunks.length === 1 ? chunks[0] : `(${chunks.join('\n  || ')})`;
}

const rowsHash = (from, where) => `(select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(to_jsonb(x)::text, E'\\n' order by to_jsonb(x)::text), ''))) from ${from} x where ${where})`;

/** Huella de los datos de los objetivos: por tabla, filas y md5 (forma jsonb canónica) + perfiles + objetos de Storage. */
export function fingerprintFunctionSql() {
  const parts = RESET_TABLES.map(({ t, w }) => `'${t}', ${rowsHash(t, `(${w}) is true`)}`);
  parts.push(`'${PROFILE_TABLE}', ${rowsHash(PROFILE_TABLE, `x.user_id = any(${U})`)}`);
  parts.push(`'storage.objects', (select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(o.bucket_id || '/' || o.name || ':' || coalesce(o.metadata ->> 'eTag', '') || ':' || coalesce(o.metadata ->> 'size', ''), E'\\n' order by o.bucket_id, o.name), ''))) from storage.objects o where ${storageMatch('o')})`);
  return `create function pg_temp.f75_fp(p_aids uuid[], p_uids uuid[])
returns jsonb language sql stable as $fp$
  select ${jsonbObject(parts)};
$fp$;`;
}

/** Objetos de Storage de los objetivos: carpetas del atleta en los buckets de atleta o propiedad del usuario en cualquiera. */
export function storageMatch(alias = 'o') {
  const buckets = ATHLETE_BUCKETS.map((b) => `'${b}'`).join(',');
  return `((${alias}.bucket_id in (${buckets}) and exists (select 1 from unnest(${A}) a where strpos(${alias}.name, a::text) > 0))
    or (${alias}.bucket_id in (${buckets}) and exists (select 1 from unnest(${U}) u where strpos(${alias}.name, u::text) > 0))
    or ${alias}.owner_id = any(${U}::text[]) or ${alias}.owner = any(${U}))`;
}

/**
 * Huella de TODO lo que no es de los objetivos y podría tocarse: filas ajenas en las tablas afectadas, cuentas Auth y
 * maestras ajenas (protegidas incluidas), perfiles de coach, preferencias, invitaciones, chat y comunidad. Debe ser idéntica
 * antes y después del reinicio (se compara dentro de la misma transacción).
 */
export function collateralFunctionSql() {
  const parts = RESET_TABLES.map(({ t, w }) => `'${t}', ${rowsHash(t, `(${w}) is not true`)}`);
  parts.push(`'${PROFILE_TABLE}', ${rowsHash(PROFILE_TABLE, `x.user_id <> all(${U})`)}`);
  parts.push(`'auth.users', (select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(concat_ws('|', u.id, u.email, u.encrypted_password, u.email_confirmed_at, u.role, u.banned_until, u.deleted_at, u.raw_app_meta_data::text, u.raw_user_meta_data::text, u.is_super_admin), E'\\n' order by u.id), ''))) from auth.users u where u.id <> all(${U}))`);
  parts.push(`'auth.identities', (select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(concat_ws('|', i.user_id, i.provider, i.provider_id), E'\\n' order by i.user_id, i.provider), ''))) from auth.identities i)`);
  parts.push(`'auth.sessions(ajenas)', (select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(s.id::text, ',' order by s.id), ''))) from auth.sessions s where s.user_id <> all(${U}))`);
  for (const t of ['public.users_master', 'public.coaches_profile', 'public.user_preferences', 'private.email_preferences', 'private.email_preference_events', 'public.push_subscriptions', 'public.coach_athlete_invitations', 'public.chat_messages', 'public.community_messages', 'public.account_lifecycle_operations']) {
    parts.push(`'${t}', ${rowsHash(t, 'true')}`);
  }
  parts.push(`'storage.objects(ajenos)', (select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(o.bucket_id || '/' || o.name || ':' || coalesce(o.metadata ->> 'eTag', ''), E'\\n' order by o.bucket_id, o.name), ''))) from storage.objects o where not (${storageMatch('o')}))`);
  return `create function pg_temp.f75_rest(p_aids uuid[], p_uids uuid[])
returns jsonb language sql stable as $rest$
  select ${jsonbObject(parts)};
$rest$;`;
}

/** Credenciales de cada objetivo (md5, nunca el hash): correo, contraseña, confirmación, rol, metadatos de app, identidades. */
export function credentialsFunctionSql() {
  return `create function pg_temp.f75_cred(p_uids uuid[])
returns jsonb language sql stable as $cred$
  select coalesce(jsonb_object_agg(u.id::text, md5(concat_ws('|', u.email, u.encrypted_password, u.email_confirmed_at, u.role, u.banned_until, u.deleted_at, u.raw_app_meta_data::text,
    (select string_agg(i.provider || ':' || i.provider_id, ',' order by i.provider, i.provider_id) from auth.identities i where i.user_id = u.id),
    m.role::text, m.account_status::text, m.email))), '{}'::jsonb)
  from auth.users u join public.users_master m on m.id = u.id
  where u.id = any(p_uids);
$cred$;`;
}

/** Fila por defecto del perfil (como la deja el alta de cuenta), sin las columnas que se conservan. */
export function defaultsFunctionSql() {
  return `create function pg_temp.f75_profile_defaults()
returns jsonb language plpgsql as $def$
declare v jsonb;
begin
  create temp table if not exists f75_profile_default (like public.athletes_profile including defaults) on commit drop;
  delete from f75_profile_default;
  insert into f75_profile_default (user_id) values (gen_random_uuid());
  select to_jsonb(d) - array[${PROFILE_KEEP.map((c) => `'${c}'`).join(',')}] into v from f75_profile_default d;
  delete from f75_profile_default;
  return v;
end;
$def$;`;
}

/**
 * Comprobación del estado «recién dado de alta»: devuelve los problemas encontrados (vacío = limpio). Con p_with_storage =
 * false no cuenta los objetos de Storage (se borran por la API DESPUÉS de confirmar la transacción de la base); con
 * p_with_sessions = true exige 0 sesiones (solo justo después de revocarlas: un inicio de sesión posterior es legítimo).
 */
export function freshCheckFunctionSql() {
  return `create function pg_temp.f75_fresh_problems(p_aids uuid[], p_uids uuid[], p_with_storage boolean, p_with_sessions boolean)
returns jsonb language plpgsql as $fresh$
declare
  v_fp jsonb := pg_temp.f75_fp(p_aids, p_uids);
  v_def jsonb := pg_temp.f75_profile_defaults();
  v_problems jsonb := '[]'::jsonb;
  r record;
begin
  if not p_with_storage then v_fp := v_fp - 'storage.objects'; end if;
  for r in select key, value from jsonb_each(v_fp) loop
    if r.key = '${PROFILE_TABLE}' then
      if (r.value ->> 'n')::int <> coalesce(array_length(p_uids, 1), 0) then
        v_problems := v_problems || jsonb_build_array('perfiles: ' || (r.value ->> 'n'));
      end if;
    elsif (r.value ->> 'n')::int <> 0 then
      v_problems := v_problems || jsonb_build_array(r.key || ': ' || (r.value ->> 'n'));
    end if;
  end loop;
  for r in select ap.user_id, to_jsonb(ap) - array[${PROFILE_KEEP.map((c) => `'${c}'`).join(',')}] as row from public.athletes_profile ap where ap.user_id = any(p_uids) loop
    if r.row is distinct from v_def then
      v_problems := v_problems || jsonb_build_array('perfil no está en su valor por defecto: ' || (select string_agg(k, ',') from jsonb_object_keys(r.row) k where r.row -> k is distinct from v_def -> k));
    end if;
  end loop;
  if p_with_sessions and exists (select 1 from auth.sessions s where s.user_id = any(p_uids)) then
    v_problems := v_problems || jsonb_build_array('sesiones abiertas: ' || (select count(*) from auth.sessions s where s.user_id = any(p_uids)));
  end if;
  return v_problems;
end;
$fresh$;`;
}

/** Cierre de la cascada desde athletes_profile según el catálogo (para comprobar que RESET_TABLES la cubre exactamente). */
export const CASCADE_CLOSURE_SQL = `with recursive cl as (
  select 'public.athletes_profile'::regclass as rel
  union
  select c.conrelid::regclass from pg_constraint c join cl on c.confrelid = cl.rel where c.contype = 'f' and c.confdeltype = 'c'
)
select coalesce(json_agg(n.nspname || '.' || k.relname order by n.nspname, k.relname), '[]'::json)::text as closure
from cl join pg_class k on k.oid = cl.rel join pg_namespace n on n.oid = k.relnamespace
where cl.rel <> 'public.athletes_profile'::regclass`;

export function cascadeMismatch(closure) {
  const expected = RESET_TABLES.filter((t) => t.cascade).map((t) => t.t).sort();
  const actual = [...closure].sort();
  return {
    missing: actual.filter((t) => !expected.includes(t)),
    extra: expected.filter((t) => !actual.includes(t)),
  };
}

/** Aristas de clave foránea entre las tablas afectadas (hijo → padre), para comprobar el orden de restauración. */
export const FK_EDGES_SQL = `select coalesce(json_agg(json_build_object('child', cn.nspname || '.' || ck.relname, 'parent', pn.nspname || '.' || pk.relname,
  'match', c.confmatchtype::text,
  'cols', (select array_agg(a.attname order by a.attnum) from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k))), '[]'::json)::text as edges
from pg_constraint c
join pg_class ck on ck.oid = c.conrelid join pg_namespace cn on cn.oid = ck.relnamespace
join pg_class pk on pk.oid = c.confrelid join pg_namespace pn on pn.oid = pk.relnamespace
where c.contype = 'f'`;

/**
 * Devuelve las aristas que el orden de RESET_TABLES no respeta: el padre va después del hijo (o es el mismo) y la clave no
 * queda anulada al insertar. Con MATCH SIMPLE (el valor por defecto) basta con que UNA columna diferida sea NULL para que
 * PostgreSQL no compruebe la clave; con MATCH FULL tendrían que serlo todas.
 */
export function restoreOrderViolations(edges) {
  const order = new Map(RESET_TABLES.map((t, i) => [t.t, i]));
  order.set(PROFILE_TABLE, -1);
  const deferred = new Map(RESET_TABLES.map((t) => [t.t, t.defer ?? []]));
  return edges.filter(({ child, parent, cols = [], match = 's' }) => {
    if (!order.has(child) || !order.has(parent) || child === PROFILE_TABLE) return false;
    if (child !== parent && order.get(parent) < order.get(child)) return false;
    const nulled = cols.filter((c) => deferred.get(child).includes(c));
    return match === 'f' ? nulled.length !== cols.length : nulled.length === 0;
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
// Inventario (solo lectura)
// ---------------------------------------------------------------------------------------------------------------------------
/**
 * Candidatos por patrón LIKE sobre el correo (minúsculas). Devuelve UNA columna JSON con: cuentas candidatas (con motivo de
 * exclusión si no son atletas reiniciables), recuentos por tabla y bucket, registros señalados, conservados, sesiones, vínculo
 * con el coach y cuentas protegidas del proyecto.
 */
export function inventorySql(patterns) {
  if (!Array.isArray(patterns) || !patterns.length) throw new Error('faltan patrones');
  for (const p of patterns) if (!/^[a-z0-9@._%-]+$/.test(p) || !p.includes('%')) throw new Error(`patrón no admitido: ${p}`);
  const like = patterns.map((p) => `lower(au.email) like ${sqlText(p)}`).join(' or ');
  const perTable = jsonbObject(RESET_TABLES.map(({ t, w }) => `'${t}', (select count(*) from ${t} x where (${w.replaceAll(A, 'array[c.aid]::uuid[]').replaceAll(U, 'array[c.uid]::uuid[]')}) is true)`));
  const flagged = FLAGGED.map(({ key, sql }) => `'${key}', (${sql.replaceAll('$UID', 'c.uid').replaceAll('$AID', 'c.aid').replaceAll('$EMAIL', 'c.email')})`).join(',\n        ');
  const storage = storageMatch('o').replaceAll(A, 'array[c.aid]::uuid[]').replaceAll(U, 'array[c.uid]::uuid[]');
  return `with cand as (
  select au.id as uid, lower(au.email) as email, au.created_at as auth_created, au.email_confirmed_at is not null as email_confirmed,
         m.role::text as role, m.account_status::text as status, ap.id as aid,
         exists (select 1 from public.coaches_profile cp where cp.user_id = au.id) as has_coach_profile,
         (select count(*) from public.athletes_profile x where x.user_id = au.id) as profiles
  from auth.users au left join public.users_master m on m.id = au.id left join public.athletes_profile ap on ap.user_id = au.id
  where (${like})
), c as (
  select cand.*, case
      when role is distinct from 'ATHLETE' then 'rol ' || coalesce(role, 'sin users_master')
      when has_coach_profile then 'tiene perfil de coach'
      when status is distinct from 'ACTIVE' then 'estado ' || coalesce(status, '?')
      when profiles <> 1 then 'perfiles de atleta: ' || profiles
      else null end as excluded
  from cand
)
select json_build_object(
  'candidates', coalesce((select json_agg(json_build_object(
      'uid', c.uid, 'aid', c.aid, 'email', c.email, 'auth_created', c.auth_created, 'email_confirmed', c.email_confirmed,
      'role', c.role, 'status', c.status, 'excluded', c.excluded,
      'profile', (select json_build_object('is_onboarded', ap.is_onboarded, 'b2c_plan', ap.b2c_plan, 'selected_app_single', ap.selected_app_single,
          'routine_status', ap.routine_status, 'diet_status', ap.diet_status, 'gender', ap.gender, 'has_training_plan', ap.training_plan is not null,
          'coach_id', ap.coach_id) from public.athletes_profile ap where ap.id = c.aid),
      'coach', (select json_build_object('coach_id', cp.id, 'email', lower(cu.email), 'b2b_plan', cp.b2b_plan, 'status', cm.account_status,
          'generic_codes', (cp.invite_code_ignicion is not null)::int + (cp.invite_code_evolucion is not null)::int + (cp.invite_code_elite is not null)::int)
        from public.athletes_profile ap join public.coaches_profile cp on cp.id = ap.coach_id join auth.users cu on cu.id = cp.user_id
        join public.users_master cm on cm.id = cp.user_id where ap.id = c.aid),
      'tables', ${perTable},
      'flagged', json_build_object(
        ${flagged}),
      'kept', json_build_object(
        'user_preferences', (select count(*) from public.user_preferences x where x.user_id = c.uid),
        'email_preferences', (select count(*) from private.email_preferences x where x.user_id = c.uid),
        'push_subscriptions', (select count(*) from public.push_subscriptions x where x.user_id = c.uid),
        'audit_logs', (select count(*) from public.audit_logs x where x.user_id = c.uid)),
      'sessions', (select count(*) from auth.sessions s where s.user_id = c.uid),
      'storage', (select coalesce(json_object_agg(b.bucket_id, b.n), '{}'::json) from (select o.bucket_id, count(*) as n from storage.objects o
          where ${storage} group by o.bucket_id) b)
    ) order by c.email) from c), '[]'::json),
  'protected', (select json_build_object('total', count(*),
      'super_admins', count(*) filter (where m.role::text = 'SUPER_ADMIN'),
      'coaches', count(*) filter (where m.role::text = 'COACH'),
      'with_coach_profile', count(*) filter (where exists (select 1 from public.coaches_profile cp where cp.user_id = m.id)),
      'labels', coalesce(json_agg(lower(split_part(au.email, '@', 1)) order by au.email) filter (where lower(au.email) ~ '@example\\.(com|test)$'), '[]'::json))
    from public.users_master m join auth.users au on au.id = m.id
    where m.role::text <> 'ATHLETE' or exists (select 1 from public.coaches_profile cp where cp.user_id = m.id)),
  'accounts_total', (select count(*) from auth.users),
  'athletes_total', (select count(*) from public.users_master m where m.role::text = 'ATHLETE')
)::text as inventory`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Respaldo (solo lectura): filas completas de los objetivos + huellas + metadatos de Storage.
// ---------------------------------------------------------------------------------------------------------------------------
export function backupSql(uids) {
  const U_ARR = uuidArray(uids);
  const tables = [...RESET_TABLES.map(({ t, w }) => [t, w]), [PROFILE_TABLE, `x.user_id = any(${U})`]];
  // Cada tabla viaja como TEXTO jsonb: el cliente lo guarda tal cual (sin pasar números por JSON.parse, que perdería «70.0»).
  const rows = jsonbObject(tables.map(([t, w]) => `'${t}', (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), '[]'::jsonb)::text from ${t} x where (${w}) is true)`));
  return `${fingerprintFunctionSql()}
${credentialsFunctionSql()}
create function pg_temp.f75_backup(p_uids uuid[])
returns jsonb language plpgsql as $bk$
declare
  p_aids uuid[];
begin
  select array_agg(ap.id order by ap.id) into p_aids from public.athletes_profile ap where ap.user_id = any(p_uids);
  return jsonb_build_object(
    'at', now(),
    'aids', to_jsonb(p_aids),
    'rows', ${rows},
    'fingerprint', pg_temp.f75_fp(p_aids, p_uids),
    'credentials', pg_temp.f75_cred(p_uids),
    'sessions', (select count(*) from auth.sessions s where s.user_id = any(p_uids)),
    'storage', (select coalesce(jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name, 'owner', o.owner, 'owner_id', o.owner_id,
        'metadata', o.metadata, 'user_metadata', o.user_metadata, 'created_at', o.created_at, 'updated_at', o.updated_at) order by o.bucket_id, o.name), '[]'::jsonb)
      from storage.objects o where ${storageMatch('o')}),
    'foreign_buckets', (select coalesce(jsonb_agg(distinct o.bucket_id), '[]'::jsonb) from storage.objects o
      where ${storageMatch('o')} and o.bucket_id not in (${ATHLETE_BUCKETS.map((b) => `'${b}'`).join(',')})),
    'previous', (select coalesce(jsonb_object_agg(ap.user_id::text, jsonb_build_object('coach_id', ap.coach_id, 'b2c_plan', ap.b2c_plan,
        'is_onboarded', ap.is_onboarded, 'selected_app_single', ap.selected_app_single)), '{}'::jsonb) from public.athletes_profile ap where ap.user_id = any(p_uids))
  );
end;
$bk$;
select pg_temp.f75_backup(${U_ARR})::text as backup;`;
}

/**
 * Verificación de ida y vuelta de UNA tabla del respaldo, de solo lectura: las filas del archivo, materializadas con el tipo
 * de la tabla (jsonb_populate_recordset), deben dar exactamente la misma huella que las filas vivas.
 */
export function verifyBackupTableSql(table, rowsText, uids) {
  if (!RESET_TABLES.some((t) => t.t === table) && table !== PROFILE_TABLE) throw new Error(`tabla no prevista: ${table}`);
  const entry = RESET_TABLES.find((t) => t.t === table);
  const w = entry ? entry.w : `x.user_id = any(${U})`;
  return `create function pg_temp.f75_verify(p_uids uuid[], p_rows jsonb)
returns jsonb language plpgsql stable as $vf$
declare
  p_aids uuid[];
  v_live jsonb;
  v_file jsonb;
begin
  select array_agg(ap.id) into p_aids from public.athletes_profile ap where ap.user_id = any(p_uids);
  v_live := ${rowsHash(table, `(${w}) is true`)};
  select jsonb_build_object('n', count(*), 'h', md5(coalesce(string_agg(to_jsonb(r)::text, E'\\n' order by to_jsonb(r)::text), '')))
    into v_file from jsonb_populate_recordset(null::${table}, p_rows) r;
  return jsonb_build_object('live', v_live, 'file', v_file, 'match', v_live = v_file);
end;
$vf$;
select pg_temp.f75_verify(${uuidArray(uids)}, ${dollarQuote(rowsText)}::jsonb)::text as verify;`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Reinicio (escritura; una sola transacción). Aborta sin cambios ante cualquier discrepancia.
// ---------------------------------------------------------------------------------------------------------------------------
export function resetSql({ runId, uids, scopeFp, expected, audit, simulateFailure = false }) {
  if (!RUN_ID_RE.test(runId)) throw new Error(`id de corrida no válido: ${runId}`);
  const U_ARR = uuidArray(uids);
  if (scopeFingerprint(uids) !== scopeFp) throw new Error('la huella del alcance no corresponde a los ids');
  const deletes = USER_KEYED_DELETE_ORDER.map((t) => {
    const { w } = RESET_TABLES.find((x) => x.t === t);
    return `  delete from ${t} x where (${w}) is true;\n  get diagnostics v_n = row_count; v_deleted := v_deleted || jsonb_build_object('${t}', v_n);`;
  }).join('\n');
  return `set transaction isolation level repeatable read;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
${fingerprintFunctionSql()}
${collateralFunctionSql()}
${credentialsFunctionSql()}
${defaultsFunctionSql()}
${freshCheckFunctionSql()}
create function pg_temp.f75_reset(p_run_id text, p_uids uuid[], p_scope_fp text, p_expected jsonb, p_audit jsonb, p_fail boolean)
returns jsonb language plpgsql as $rs$
declare
  p_aids uuid[];
  v_bad text;
  v_fp jsonb;
  v_rest_before jsonb;
  v_rest_after jsonb;
  v_cred_before jsonb;
  v_identity jsonb;
  v_previous jsonb;
  v_deleted jsonb := '{}'::jsonb;
  v_n bigint;
  v_profiles bigint;
  v_sessions bigint;
  v_problems jsonb;
  v_storage jsonb;
  v_diff text;
begin
  perform pg_advisory_xact_lock(${LOCK_KEY});

  -- Protección contra ejecuciones repetidas: el id de corrida solo se aplica una vez.
  if exists (select 1 from public.audit_logs l where l.event_type = '${AUDIT.reset}'
             and (case when l.event_type = '${AUDIT.reset}' then l.details::jsonb ->> 'run_id' end) = p_run_id) then
    return jsonb_build_object('status', 'ALREADY_APPLIED', 'run_id', p_run_id);
  end if;

  -- Alcance explícito.
  if md5(array_to_string(array(select x::text from unnest(p_uids) x order by 1), ',')) <> p_scope_fp then
    raise exception 'F75_SCOPE_MISMATCH';
  end if;

  -- Exclusión de cuentas protegidas EN EL SERVIDOR: solo atletas activos sin perfil de coach.
  select string_agg(u.id::text || ':' || coalesce(m.role::text, 'sin-maestro') || ':' || coalesce(m.account_status::text, '?')
           || case when exists (select 1 from public.coaches_profile cp where cp.user_id = u.id) then ':perfil-coach' else '' end, ', ')
    into v_bad
  from unnest(p_uids) u(id) left join public.users_master m on m.id = u.id
  where m.id is null or m.role::text <> 'ATHLETE' or m.account_status::text <> 'ACTIVE'
     or exists (select 1 from public.coaches_profile cp where cp.user_id = u.id)
     or not exists (select 1 from auth.users au where au.id = u.id)
     or (select count(*) from public.athletes_profile ap where ap.user_id = u.id) <> 1;
  if v_bad is not null then
    raise exception 'F75_TARGET_NOT_RESETTABLE: %', v_bad;
  end if;

  -- Bloqueo de los perfiles objetivo (y de sus cuentas maestras) durante toda la operación.
  perform 1 from public.users_master m where m.id = any(p_uids) for update;
  select array_agg(ap.id order by ap.id) into p_aids from public.athletes_profile ap where ap.user_id = any(p_uids);
  perform 1 from public.athletes_profile ap where ap.id = any(p_aids) for update;

  -- El respaldo debe corresponder EXACTAMENTE a los datos actuales.
  v_fp := pg_temp.f75_fp(p_aids, p_uids);
  if v_fp is distinct from p_expected then
    select string_agg(k, ',') into v_diff from jsonb_object_keys(v_fp || p_expected) k where v_fp -> k is distinct from p_expected -> k;
    raise exception 'F75_DATA_CHANGED_SINCE_BACKUP: %', v_diff;
  end if;

  v_rest_before := pg_temp.f75_rest(p_aids, p_uids);
  v_cred_before := pg_temp.f75_cred(p_uids);
  select jsonb_agg(jsonb_build_object('id', ap.id, 'user_id', ap.user_id, 'created_at', ap.created_at)),
         jsonb_object_agg(ap.user_id::text, jsonb_build_object('coach_id', ap.coach_id, 'b2c_plan', ap.b2c_plan, 'is_onboarded', ap.is_onboarded,
           'selected_app_single', ap.selected_app_single))
    into v_identity, v_previous
  from public.athletes_profile ap where ap.id = any(p_aids);
  select jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name)) into v_storage from storage.objects o where ${storageMatch('o')};

  -- 1) Filas del usuario que no cuelgan del perfil.
${deletes}

  -- 2) Perfil: cascada canónica (programas, planes y versiones, sesiones, Disciplina, insignias, Women's, fotos, etc.).
  delete from public.athletes_profile ap where ap.id = any(p_aids);
  get diagnostics v_n = row_count;
  if v_n <> coalesce(array_length(p_aids, 1), 0) then raise exception 'F75_PROFILE_DELETE_COUNT %', v_n; end if;

  -- 3) Perfil pendiente con la misma identidad: el estado que deja el alta de cuenta.
  insert into public.athletes_profile (id, user_id, created_at)
  select (e ->> 'id')::uuid, (e ->> 'user_id')::uuid, (e ->> 'created_at')::timestamptz from jsonb_array_elements(v_identity) e;
  get diagnostics v_profiles = row_count;

  -- 4) Sesiones abiertas revocadas (sus refresh tokens caen en cascada). La contraseña no cambia.
  delete from auth.sessions s where s.user_id = any(p_uids);
  get diagnostics v_sessions = row_count;

  -- 5) Comprobaciones dentro de la transacción.
  v_problems := pg_temp.f75_fresh_problems(p_aids, p_uids, false, true);
  if jsonb_array_length(v_problems) > 0 then raise exception 'F75_NOT_FRESH: %', v_problems::text; end if;
  v_rest_after := pg_temp.f75_rest(p_aids, p_uids);
  if v_rest_after is distinct from v_rest_before then
    select string_agg(k, ',') into v_diff from jsonb_object_keys(v_rest_after || v_rest_before) k where v_rest_after -> k is distinct from v_rest_before -> k;
    raise exception 'F75_COLLATERAL_CHANGE: %', v_diff;
  end if;
  if pg_temp.f75_cred(p_uids) is distinct from v_cred_before then raise exception 'F75_CREDENTIALS_CHANGED'; end if;

  -- 6) Auditoría (una fila por atleta). Recuentos por tabla = huella previa (todas las filas de los objetivos se borraron).
  insert into public.audit_logs (user_id, role, event_type, details)
  select u.id, 'ATHLETE', '${AUDIT.reset}', (jsonb_build_object(
      'run_id', p_run_id, 'scope_fp', p_scope_fp, 'targets', coalesce(array_length(p_uids, 1), 0),
      'deleted_rows_all_targets', (select jsonb_object_agg(k, (v_fp -> k ->> 'n')::bigint) from jsonb_object_keys(v_fp) k
                                    where k not in ('${PROFILE_TABLE}', 'storage.objects') and (v_fp -> k ->> 'n')::bigint > 0),
      'storage_objects_pending', coalesce(jsonb_array_length(v_storage), 0),
      'sessions_revoked', v_sessions, 'previous', v_previous -> u.id::text) || p_audit
    )::text
  from unnest(p_uids) u(id);

  if p_fail then raise exception 'F75_SIMULATED_FAILURE'; end if;

  return jsonb_build_object('status', 'APPLIED', 'run_id', p_run_id, 'targets', coalesce(array_length(p_uids, 1), 0),
    'deleted', (select jsonb_object_agg(k, (v_fp -> k ->> 'n')::bigint) from jsonb_object_keys(v_fp) k where k not in ('${PROFILE_TABLE}', 'storage.objects')),
    'profiles_recreated', v_profiles, 'sessions_revoked', v_sessions, 'storage_pending', coalesce(v_storage, '[]'::jsonb));
end;
$rs$;
select pg_temp.f75_reset(${sqlText(runId)}, ${U_ARR}, ${sqlText(scopeFp)}, ${dollarQuote(JSON.stringify(expected))}::jsonb,
  ${dollarQuote(JSON.stringify(audit))}::jsonb, ${simulateFailure ? 'true' : 'false'})::text as result;`;
}

/** Estado de Storage de los objetivos + registro de auditoría del paso de Storage (idempotente). */
export function storageStatusSql(uids, names) {
  const list = names.length ? names.map(({ bucket, name }) => `(${sqlText(bucket)}, ${sqlText(name)})`).join(',') : `(null::text, null::text)`;
  return `with expected(bucket, name) as (values ${list}),
p as (select ${uuidArray(uids)} as p_uids),
a as (select array_agg(ap.id) as p_aids from public.athletes_profile ap, p where ap.user_id = any(p.p_uids))
select json_build_object(
  'remaining_expected', (select count(*) from storage.objects o join expected e on e.bucket = o.bucket_id and e.name = o.name),
  'other_target_objects', (select count(*) from storage.objects o, p, a where ${storageMatch('o').replaceAll(A, 'a.p_aids').replaceAll(U, 'p.p_uids')}
      and not exists (select 1 from expected e where e.bucket = o.bucket_id and e.name = o.name))
)::text as storage`;
}

export function auditStorageSql({ runId, uids, event, count }) {
  if (!RUN_ID_RE.test(runId)) throw new Error(`id de corrida no válido: ${runId}`);
  return `insert into public.audit_logs (user_id, role, event_type, details)
select u.id, 'ATHLETE', ${sqlText(event)}, jsonb_build_object('run_id', ${sqlText(runId)}, 'objects', ${Number(count)})::text
from unnest(${uuidArray(uids)}) u(id)
where not exists (select 1 from public.audit_logs l where l.event_type = ${sqlText(event)}
  and (case when l.event_type = ${sqlText(event)} then l.details::jsonb ->> 'run_id' end) = ${sqlText(runId)} and l.user_id = u.id);
select json_build_object('ok', true)::text as audit;`;
}

/** Comprobación de solo lectura del estado tras el reinicio (o de cualquier estado: devuelve problemas y huellas). */
export function checkSql(uids) {
  return `${fingerprintFunctionSql()}
${credentialsFunctionSql()}
${defaultsFunctionSql()}
${freshCheckFunctionSql()}
create function pg_temp.f75_check(p_uids uuid[])
returns jsonb language plpgsql as $ck$
declare p_aids uuid[];
begin
  select array_agg(ap.id order by ap.id) into p_aids from public.athletes_profile ap where ap.user_id = any(p_uids);
  return jsonb_build_object('aids', to_jsonb(p_aids), 'problems', pg_temp.f75_fresh_problems(p_aids, p_uids, true, false),
    'sessions', (select count(*) from auth.sessions s where s.user_id = any(p_uids)),
    'fingerprint', pg_temp.f75_fp(p_aids, p_uids), 'credentials', pg_temp.f75_cred(p_uids),
    'roles', (select jsonb_object_agg(m.id::text, m.role::text || ':' || m.account_status::text) from public.users_master m where m.id = any(p_uids)),
    'audit', (select jsonb_agg(jsonb_build_object('event', l.event_type, 'run_id', l.details::jsonb ->> 'run_id') order by l.created_at)
              from public.audit_logs l where l.user_id = any(p_uids) and l.event_type like 'ATHLETE_TEST_%'));
end;
$ck$;
select pg_temp.f75_check(${uuidArray(uids)})::text as check_result;`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Restauración (escritura; una sola transacción). Solo sobre objetivos en estado «recién dado de alta».
// ---------------------------------------------------------------------------------------------------------------------------
/** Ensambla el objeto {tabla: filas} a partir de los textos del respaldo SIN reinterpretar los números. */
export function rowsObjectText(rowsTextByTable) {
  const names = [PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)];
  for (const t of names) {
    const text = rowsTextByTable[t];
    if (typeof text !== 'string' || !text.trim().startsWith('[')) throw new Error(`faltan las filas de ${t} en el respaldo`);
  }
  return `{${names.map((t) => `${JSON.stringify(t)}:${rowsTextByTable[t]}`).join(',')}}`;
}

export function restoreSql({ runId, uids, rowsText, expected, columns, audit }) {
  if (!RUN_ID_RE.test(runId)) throw new Error(`id de corrida no válido: ${runId}`);
  const U_ARR = uuidArray(uids);
  const tables = RESET_TABLES.map((t) => t.t);
  const all = [PROFILE_TABLE, ...tables];
  for (const t of all) if (!Array.isArray(columns[t]) || !columns[t].length) throw new Error(`faltan las columnas de ${t}`);
  const disable = all.map((t) => `  alter table ${t} disable trigger user;`).join('\n');
  const enable = all.map((t) => `  alter table ${t} enable trigger user;`).join('\n');
  const profileCols = columns[PROFILE_TABLE].filter((c) => !PROFILE_KEEP.includes(c));
  const inserts = RESET_TABLES.map(({ t, defer = [] }) => {
    const cols = columns[t];
    const sel = cols.map((c) => (defer.includes(c) ? `null` : `r.${quoteIdent(c)}`)).join(', ');
    return `  insert into ${t} (${cols.map(quoteIdent).join(', ')}) overriding system value
    select ${sel} from jsonb_populate_recordset(null::${t}, p_rows -> '${t}') r;
  get diagnostics v_n = row_count; v_inserted := v_inserted || jsonb_build_object('${t}', v_n);`;
  }).join('\n');
  const deferredUpdates = RESET_TABLES.filter((t) => t.defer?.length).map(({ t, defer }) => `  update ${t} x set ${defer.map((c) => `${quoteIdent(c)} = r.${quoteIdent(c)}`).join(', ')}
    from jsonb_populate_recordset(null::${t}, p_rows -> '${t}') r where x.id = r.id;`).join('\n');
  return `set transaction isolation level repeatable read;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
${fingerprintFunctionSql()}
${credentialsFunctionSql()}
${defaultsFunctionSql()}
${freshCheckFunctionSql()}
create function pg_temp.f75_restore(p_run_id text, p_uids uuid[], p_rows jsonb, p_expected jsonb, p_audit jsonb)
returns jsonb language plpgsql as $rt$
declare
  p_aids uuid[];
  v_problems jsonb;
  v_inserted jsonb := '{}'::jsonb;
  v_n bigint;
  v_fp jsonb;
  v_diff text;
  v_disabled text;
begin
  perform pg_advisory_xact_lock(${LOCK_KEY});
  if exists (select 1 from public.audit_logs l where l.event_type = '${AUDIT.restore}'
             and (case when l.event_type = '${AUDIT.restore}' then l.details::jsonb ->> 'run_id' end) = p_run_id) then
    return jsonb_build_object('status', 'ALREADY_APPLIED', 'run_id', p_run_id);
  end if;
  if exists (select 1 from unnest(p_uids) u(id) left join public.users_master m on m.id = u.id
             where m.id is null or m.role::text <> 'ATHLETE' or exists (select 1 from public.coaches_profile cp where cp.user_id = u.id)) then
    raise exception 'F75_TARGET_NOT_RESTORABLE';
  end if;
  perform 1 from public.users_master m where m.id = any(p_uids) for update;
  select array_agg(ap.id order by ap.id) into p_aids from public.athletes_profile ap where ap.user_id = any(p_uids);
  perform 1 from public.athletes_profile ap where ap.id = any(p_aids) for update;
  if (select array_agg((e ->> 'id')::uuid order by (e ->> 'id')::uuid) from jsonb_array_elements(p_rows -> '${PROFILE_TABLE}') e) is distinct from p_aids then
    raise exception 'F75_PROFILE_IDENTITY_MISMATCH';
  end if;
  -- Los objetos de Storage ya se re-subieron (paso previo de la herramienta): no cuentan para el estado limpio.
  v_problems := pg_temp.f75_fresh_problems(p_aids, p_uids, false, false);
  if jsonb_array_length(v_problems) > 0 then raise exception 'F75_RESTORE_NEEDS_FRESH_STATE: %', v_problems::text; end if;

  -- Fidelidad: los disparadores de negocio (avisos, archivados, guardas de estado) NO deben reescribir los datos restaurados.
  -- Las claves foráneas siguen activas (DISABLE TRIGGER USER no toca las de integridad).
${disable}

  update public.athletes_profile ap set (${profileCols.map(quoteIdent).join(', ')}) =
    (select ${profileCols.map((c) => `r.${quoteIdent(c)}`).join(', ')} from jsonb_populate_record(null::public.athletes_profile, e) r)
  from jsonb_array_elements(p_rows -> '${PROFILE_TABLE}') e where ap.id = (e ->> 'id')::uuid;
${inserts}
${deferredUpdates}

${enable}
  select string_agg(n.nspname || '.' || c.relname || '.' || t.tgname, ',') into v_disabled
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and t.tgenabled <> 'O' and (n.nspname || '.' || c.relname) = any(array[${all.map((t) => `'${t}'`).join(',')}]);
  if v_disabled is not null then raise exception 'F75_TRIGGERS_LEFT_DISABLED: %', v_disabled; end if;

  v_fp := pg_temp.f75_fp(p_aids, p_uids) - 'storage.objects';
  if v_fp is distinct from (p_expected - 'storage.objects') then
    select string_agg(k, ',') into v_diff from jsonb_object_keys(v_fp || (p_expected - 'storage.objects')) k where v_fp -> k is distinct from p_expected -> k;
    raise exception 'F75_RESTORE_FINGERPRINT_MISMATCH: %', v_diff;
  end if;

  insert into public.audit_logs (user_id, role, event_type, details)
  select u.id, 'ATHLETE', '${AUDIT.restore}', (jsonb_build_object('run_id', p_run_id, 'inserted_rows_all_targets', v_inserted) || p_audit)::text
  from unnest(p_uids) u(id);
  return jsonb_build_object('status', 'APPLIED', 'run_id', p_run_id, 'inserted', v_inserted);
end;
$rt$;
select pg_temp.f75_restore(${sqlText(runId)}, ${U_ARR}, ${dollarQuote(rowsText)}::jsonb, ${dollarQuote(JSON.stringify(expected))}::jsonb,
  ${dollarQuote(JSON.stringify(audit))}::jsonb)::text as result;`;
}

/** Columnas insertables (sin generadas) de cada tabla afectada, en orden de definición. */
export const COLUMNS_SQL = `select json_object_agg(t, cols)::text as columns from (
  select n.nspname || '.' || c.relname as t, json_agg(a.attname order by a.attnum) as cols
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
  where a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    and (n.nspname || '.' || c.relname) = any(array[${[PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)].map((t) => `'${t}'`).join(',')}])
  group by 1) x`;

/** Restaura propietario y metadatos de usuario de los objetos re-subidos (la API los sube como servicio). */
export function storageOwnersSql(objects) {
  if (!objects.length) return `select json_build_object('updated', 0)::text as owners`;
  const values = objects.map((o) => `(${sqlText(o.bucket)}, ${sqlText(o.name)}, ${o.owner ? `${sqlText(o.owner)}::uuid` : 'null::uuid'}, ${o.owner_id ? sqlText(o.owner_id) : 'null::text'}, ${o.user_metadata ? `${dollarQuote(JSON.stringify(o.user_metadata))}::jsonb` : 'null::jsonb'}, ${sqlText(o.created_at)}::timestamptz)`).join(',\n  ');
  return `with v(bucket, name, owner, owner_id, user_metadata, created_at) as (values
  ${values})
, u as (update storage.objects o set owner = v.owner, owner_id = v.owner_id, user_metadata = v.user_metadata, created_at = v.created_at
  from v where o.bucket_id = v.bucket and o.name = v.name returning 1)
select json_build_object('updated', (select count(*) from u))::text as owners`;
}

export function quoteIdent(name) {
  return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${String(name).replace(/"/g, '""')}"`;
}

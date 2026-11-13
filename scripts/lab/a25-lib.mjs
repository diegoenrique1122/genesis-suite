// Núcleo común del laboratorio aislado A2.5: configuración, consultas comprobadas y detección de
// instalaciones completas / parciales / ausentes. Nunca apunta a genesis-local-lab ni al remoto.
import { spawnSync } from 'node:child_process';
import { redact } from './lib.mjs';

export const HISTORIC_CONTAINER = 'supabase_db_genesis-local-lab';

// El identificador y el puerto base se pueden cambiar (A25_ID, A25_PORT_BASE) para levantar un
// laboratorio de sondeo con volumen independiente. Por defecto: genesis-a25, puertos 54420-54429.
export function labConfig(env = process.env) {
  const id = env.A25_ID ?? 'genesis-a25';
  if (!/^genesis-a25(-[a-z0-9]{1,16})?$/.test(id)) throw new Error(`A25_ID inválido: ${id} (debe ser genesis-a25 o genesis-a25-<sufijo>)`);
  const base = Number(env.A25_PORT_BASE ?? 54420);
  if (!Number.isInteger(base) || base < 1024 || base > 65000) throw new Error(`A25_PORT_BASE inválido: ${env.A25_PORT_BASE}`);
  if (base <= 54329 && base + 9 >= 54321) throw new Error('El rango de puertos solapa con el laboratorio histórico (54321-54329).');
  return {
    id,
    base,
    shadow: base,
    api: base + 1,
    db: base + 2,
    studio: base + 3,
    inbucket: base + 4,
    analytics: base + 7,
    pooler: base + 9,
    apiUrl: `http://127.0.0.1:${base + 1}`,
    dbContainer: `supabase_db_${id}`,
    workdir: id === 'genesis-a25' ? '.lab/a25' : `.lab/${id}`,
  };
}

export function renderConfig(template, cfg) {
  return template
    .replaceAll('__ID__', cfg.id).replaceAll('__SHADOW__', String(cfg.shadow)).replaceAll('__API__', String(cfg.api))
    .replaceAll('__DB__', String(cfg.db)).replaceAll('__STUDIO__', String(cfg.studio)).replaceAll('__INBUCKET__', String(cfg.inbucket))
    .replaceAll('__ANALYTICS__', String(cfg.analytics)).replaceAll('__POOLER__', String(cfg.pooler));
}

// Docker con comprobación de código de salida: un fallo nunca se confunde con "vacío" o "ausente".
export function dockerOut(args, input) {
  const r = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`docker ${args.slice(0, 3).join(' ')} falló (código ${r.status}): ${redact(r.error?.message ?? r.stderr).trim().slice(0, 400)}`);
  return r.stdout;
}

export const containerRunning = (name) => dockerOut(['ps', '--format', '{{.Names}}']).split('\n').includes(name);
export const containerProject = (name) => dockerOut(['inspect', name, '--format', '{{index .Config.Labels "com.supabase.cli.project"}}']).trim();

// Consulta SQL como postgres; lanza error si psql falla. Devuelve filas separadas por "|".
export function query(container, sqlText) {
  const out = dockerOut(['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q', '-F', '|', '-v', 'ON_ERROR_STOP=1'], sqlText);
  return out.split('\n').filter(Boolean).map((l) => l.split('|'));
}
// Ejecuta un script completo en una transacción; lanza error si falla.
export function runScript(container, sqlText) {
  dockerOut(['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1', '-q'], sqlText);
}

const T = (name) => ['table', name];
const C = (table, ...cols) => cols.map((c) => ['column', `${table}.${c}`]);
// Esquema base que A2.1-A2.3 y los fixtures necesitan (no lo crean las migraciones del repositorio).
export const BASE_OBJECTS = [
  T('public.users_master'), ...C('public.users_master', 'id', 'email', 'role', 'account_status'),
  T('public.coaches_profile'), ...C('public.coaches_profile', 'id', 'user_id', 'b2b_plan', 'subscription_tier'),
  T('public.athletes_profile'), ...C('public.athletes_profile', 'id', 'user_id', 'coach_id'),
  T('public.athlete_programs'), ...C('public.athlete_programs', 'id', 'athlete_id', 'coach_id', 'package_tier', 'service_focus', 'status', 'duration_value', 'duration_unit', 'starts_at', 'ends_at'),
  T('public.athlete_training_sessions'), T('public.daily_logs'), T('public.athlete_daily_metrics'),
];

const PUBLIC_RPC = [
  'public.genesis_save_nutrition_draft(uuid,uuid,integer,jsonb)',
  'public.genesis_submit_nutrition_draft(uuid,uuid,integer)',
  'public.genesis_review_nutrition_version(uuid,uuid,integer,text,text)',
  'public.genesis_select_nutrition_version(uuid,uuid,integer)',
  'public.genesis_get_effective_nutrition_plan(uuid,text)',
];
const PRIVATE_FUNCTIONS = [
  'private.genesis_nutrition_write(text,uuid,uuid,integer,jsonb)',
  'private.genesis_nutrition_select(uuid,uuid,integer)',
  'private.genesis_nutrition_read(uuid,text)',
  'private.genesis_nutrition_effective_state(text,timestamptz,timestamptz,date,date,text,timestamptz)',
  'private.genesis_nutrition_access_scope(uuid)',
  'private.genesis_guard_nutrition_plan()',
  'private.genesis_guard_nutrition_version()',
  'private.genesis_guard_nutrition_meal_content()',
];
const NUTRITION_TABLES = ['athlete_nutrition_plans', 'athlete_nutrition_plan_versions', 'athlete_nutrition_meals', 'athlete_nutrition_meal_items'];
// Instalación completa de A2.1-A2.3: tablas, columnas, RLS, políticas, triggers, funciones y permisos.
export const NUTRITION_OBJECTS = [
  ...NUTRITION_TABLES.map((t) => T(`public.${t}`)),
  ...NUTRITION_TABLES.map((t) => ['rls', `public.${t}`]),
  ...C('public.athlete_nutrition_plans', 'id', 'athlete_id', 'program_id', 'active_version_id', 'selection_revision', 'selected_by', 'selected_at'),
  ...C('public.athlete_nutrition_plan_versions', 'id', 'plan_id', 'version_number', 'status', 'title', 'time_zone', 'starts_on', 'ends_on', 'draft_revision', 'authored_by', 'reviewed_by', 'review_note'),
  ...C('public.athlete_nutrition_meals', 'id', 'version_id', 'day_type', 'meal_number'),
  ...C('public.athlete_nutrition_meal_items', 'id', 'meal_id', 'position', 'quantity_unit'),
  ['policy', 'athlete_nutrition_plans.athlete_nutrition_plans_select_authorized'],
  ['policy', 'athlete_nutrition_plan_versions.athlete_nutrition_versions_select_authorized'],
  ['policy', 'athlete_nutrition_meals.athlete_nutrition_meals_select_authorized'],
  ['policy', 'athlete_nutrition_meal_items.athlete_nutrition_items_select_authorized'],
  ['trigger', 'athlete_nutrition_plans.trg_genesis_nutrition_plan_guard'],
  ['trigger', 'athlete_nutrition_plan_versions.trg_genesis_nutrition_version_guard'],
  ['trigger', 'athlete_nutrition_meals.trg_genesis_nutrition_meal_guard'],
  ['trigger', 'athlete_nutrition_meal_items.trg_genesis_nutrition_item_guard'],
  ...[...PUBLIC_RPC, ...PRIVATE_FUNCTIONS].map((f) => ['function', f]),
  ...PUBLIC_RPC.map((f) => ['authenticated_execute', f]),
  ...PUBLIC_RPC.map((f) => ['anon_denied', f]),
];

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`;
function presenceSql(kind, name) {
  switch (kind) {
    case 'table': return `to_regclass(${lit(name)}) is not null`;
    case 'column': {
      const i = name.lastIndexOf('.');
      return `exists (select 1 from pg_attribute where attrelid = to_regclass(${lit(name.slice(0, i))}) and attname = ${lit(name.slice(i + 1))} and attnum > 0 and not attisdropped)`;
    }
    case 'rls': return `coalesce((select relrowsecurity from pg_class where oid = to_regclass(${lit(name)})), false)`;
    case 'policy': {
      const [t, p] = name.split('.');
      return `exists (select 1 from pg_policies where schemaname = 'public' and tablename = ${lit(t)} and policyname = ${lit(p)})`;
    }
    case 'trigger': {
      const [t, g] = name.split('.');
      return `exists (select 1 from pg_trigger where tgrelid = to_regclass(${lit(`public.${t}`)}) and tgname = ${lit(g)} and not tgisinternal)`;
    }
    case 'function': return `to_regprocedure(${lit(name)}) is not null`;
    case 'authenticated_execute': return `(to_regprocedure(${lit(name)}) is not null and has_function_privilege('authenticated', ${lit(name)}, 'EXECUTE'))`;
    case 'anon_denied': return `(to_regprocedure(${lit(name)}) is not null and not has_function_privilege('anon', ${lit(name)}, 'EXECUTE'))`;
    default: throw new Error(`tipo de objeto desconocido: ${kind}`);
  }
}
export function detectionSql(objects) {
  return objects.map(([k, n]) => `select ${lit(k)} || '|' || ${lit(n)} || '|' || (${presenceSql(k, n)})::text;`).join('\n');
}

// Interpreta la salida; cualquier fila ausente o con valor distinto de t/f es un error, nunca "presente".
export function parseDetection(stdoutRows, objects) {
  if (!Array.isArray(stdoutRows) || stdoutRows.length !== objects.length) {
    throw new Error(`la consulta de detección devolvió ${stdoutRows?.length ?? 'nada'} filas; se esperaban ${objects.length}`);
  }
  return stdoutRows.map((cols, i) => {
    const [kind, name, value] = cols;
    if (kind !== objects[i][0] || name !== objects[i][1] || (value !== 'true' && value !== 'false')) {
      throw new Error(`fila de detección inválida en la posición ${i}: ${cols.join('|')}`);
    }
    return { kind, name, present: value === 'true' };
  });
}

export function classify(rows) {
  const present = rows.filter((r) => r.present).map((r) => `${r.kind}:${r.name}`);
  const missing = rows.filter((r) => !r.present).map((r) => `${r.kind}:${r.name}`);
  const state = present.length === 0 ? 'ABSENT' : missing.length === 0 ? 'COMPLETE' : 'PARTIAL';
  return { state, present, missing };
}

export function detect(container, objects) {
  const out = query(container, detectionSql(objects));
  return classify(parseDetection(out, objects));
}

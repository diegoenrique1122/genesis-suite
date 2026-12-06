// F5 · Transformación determinista del texto de private.genesis_training_insight_rows de F5.2 (20261205020000) a la versión
// que lee private.training_exercise_facts. Solo cambia de dónde salen los ejercicios y sus series (hechos derivados una vez al
// registrar la sesión, que es inmutable); las reglas, los filtros y la salida quedan con el MISMO texto.
// Lo usan scripts/lab/f5-build-facts-migration.mjs (migración y reversión) y scripts/lab/f5-facts-equivalence.mjs.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const F52 = 'supabase/migrations/20261205020000_genesis_f5_training_insights.sql';
const START = 'create or replace function private.genesis_training_insight_rows(';
const END_MARK = "  'referencias del coach, señales de dolor y contexto energético). Única fuente para Entreno, Historial y la cola de F4.';\n";

// Bloque exacto de F5.2: definición de insight_rows y su comentario (para la reversión y para la transformación).
export function f52InsightRowsBlock(repo) {
  const text = readFileSync(resolve(repo, F52), 'utf8').replace(/\r\n/g, '\n');
  const a = text.indexOf(START);
  const b = text.indexOf(END_MARK, a);
  if (a < 0 || b < 0 || text.indexOf(START, a + 1) >= 0) throw new Error('no se encuentra un único bloque de insight_rows en F5.2');
  return text.slice(a, b + END_MARK.length);
}

function replaceOnce(text, from, to, label) {
  const n = text.split(from).length - 1;
  if (n !== 1) throw new Error(`transformación «${label}»: ${n} apariciones (se esperaba 1)`);
  return text.replace(from, () => to);
}
function cut(text, fromMarker, toMarker, replacement, label) {
  const a = text.indexOf(fromMarker);
  const b = text.indexOf(toMarker, a);
  if (a < 0 || b < 0 || text.indexOf(fromMarker, a + 1) >= 0) throw new Error(`corte «${label}» no encontrado o repetido`);
  return text.slice(0, a) + replacement + text.slice(b);
}

const NEW_SOURCE = `  -- Sesiones de la ventana: solo para el resumen WINDOW de la lectura (recuentos); no se expande su JSON.
  s as materialized (
    select s.athlete_id, pg_catalog.jsonb_typeof(s.performance_data -> 'exercises') = 'array' as has_detail
    from public.athlete_training_sessions s
    join win w on w.athlete_id = s.athlete_id
    where p_mode = 'READ' and s.athlete_id = any(p_athletes)
      and s.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and s.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
  ),
  -- Ejercicio prescrito con su identidad, grupo y series ya agregadas: hechos derivados al registrar la sesión
  -- (private.genesis_training_exercise_facts, misma derivación que hacía esta función en lectura) con la misma ventana.
  ex as materialized (
    select f.athlete_id, f.session_id, f.local_date, f.completed_at, f.week_start, f.has_detail, w.cur_week, f.idx,
      f.rx_name, f.rx_label, f.rx_equipment, f.rx_prescription, f.rx_pattern, f.rx_identity, f.rx_identity_source,
      f.rx_group, f.recorded, f.sub, f.om, f.done, f.skipped, f.b_0_4, f.b_5, f.b_gt_5, f.b_unrec, f.eligible, f.best
    from private.training_exercise_facts f
    join win w on w.athlete_id = f.athlete_id
    where f.athlete_id = any(p_athletes)
      and f.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
      and f.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
      and f.rules_version = (select prm.p ->> 'rules_version' from prm)
      and f.catalog_version = (select prm.p ->> 'catalog_version' from prm)
      and (p_mode = 'READ' or f.local_date >= w.cur_week - 7
        or f.completed_at >= p_now - pg_catalog.make_interval(days => (select (prm.p ->> 'pain_card_days')::integer from prm)))
  ),
`;

const WINDOW_FILTER = (alias) => `${alias}.completed_at >= p_now - pg_catalog.make_interval(days => 7 * (select (prm.p ->> 'window_weeks')::integer from prm) + 7)
        and ${alias}.local_date >= w.cur_week - 7 * ((select (prm.p ->> 'window_weeks')::integer from prm) - 1)
        and ${alias}.rules_version = (select prm.p ->> 'rules_version' from prm)
        and ${alias}.catalog_version = (select prm.p ->> 'catalog_version' from prm)`;

const NEW_RANKED = `  -- Apariciones por identidad (derivadas al registrar la sesión, misma agrupación por sesión) dentro de la ventana: orden y
  -- recuento con columnas estrechas; el detalle solo de las tres últimas (fecha local, instante y sesión descendentes).
  occw as materialized (
    select o.athlete_id, o.identity, o.session_id,
      pg_catalog.row_number() over (partition by o.athlete_id, o.identity
        order by o.local_date desc, o.completed_at desc, o.session_id desc) as rn,
      count(*) over (partition by o.athlete_id, o.identity) as n
    from private.training_exercise_occurrences o
    join win w on w.athlete_id = o.athlete_id
    where o.athlete_id = any(p_athletes)
      and ${WINDOW_FILTER('o')}
  ),
  ranked as materialized (
    select o.athlete_id, o.identity, o.session_id, o.local_date, o.completed_at, o.in_session, o.idx, o.pre_gap, o.role,
      o.equipment, o.prescription, o.source, o.done, o.eligible, o.best, x.rn, x.n
    from occw x
    join private.training_exercise_occurrences o on o.session_id = x.session_id and o.identity = x.identity
    where x.rn <= 3
  ),
`;

// Tendencias: el JSON de observaciones solo de las que se emiten (todas en lectura; en tarjetas, las descendentes).
const TREND_FROM = `      pg_catalog.string_agg(r.session_id::text, ',' order by r.rn desc) as sessions,
      max(r.completed_at) as occurred_at,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('session_id', r.session_id, 'local_date', r.local_date, 'role', r.role,
        'comparable', r.gap is null, 'reason', r.gap, 'equipment', r.equipment, 'observation',
        case when r.gap is null then r.best end) order by r.rn desc) as observations
    from top r
    group by r.athlete_id, r.identity
  ),`;
const TREND_TO = `      pg_catalog.string_agg(r.session_id::text, ',' order by r.rn desc) as sessions,
      max(r.completed_at) as occurred_at
    from top r
    group by r.athlete_id, r.identity
  ),`;
const OBS = `  obs as materialized (
    select r.athlete_id, r.identity,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('session_id', r.session_id, 'local_date', r.local_date, 'role', r.role,
        'comparable', r.gap is null, 'reason', r.gap, 'equipment', r.equipment, 'observation',
        case when r.gap is null then r.best end) order by r.rn desc) as observations
    from top r
    join trend_status t on t.athlete_id = r.athlete_id and t.identity = r.identity
    where p_mode = 'READ' or t.status = 'DECLINING'
    group by r.athlete_id, r.identity
  ),
  vol as materialized (`;

// Nueva definición de insight_rows (nombre opcional para comparar lado a lado en el laboratorio).
export function factsInsightRowsBlock(repo, name = 'private.genesis_training_insight_rows') {
  let t = f52InsightRowsBlock(repo);
  // 1. Ejercicios: de «names» (solo la usaba ex) a «occ» se sustituye por la lectura de hechos. En tarjetas solo hacen falta
  //    las dos semanas de las referencias y el dolor reciente (las tendencias salen de las apariciones).
  t = cut(t, '  -- Nombre exacto (o alias histórico exacto) + grupo de la rutina = una única entrada del catálogo. Si no, no se identifica.\n',
    '  -- Apariciones por identidad:', NEW_SOURCE, 'fuente');
  // 2. Apariciones y ranking: de la tabla derivada.
  t = cut(t, '  -- Apariciones por identidad:', '  -- Ejercicios cuyas series hacen falta:', NEW_RANKED, 'apariciones');
  // 3. Sin «need», «st», «sa», «sb»: las series ya están agregadas; «ef» es la misma fila de hechos.
  t = cut(t, '  -- Ejercicios cuyas series hacen falta:', '  -- Las tres últimas apariciones con sus huecos',
    `  ef as (
    select ex.* from ex
  ),
`, 'series');
  // 4. Las tres últimas apariciones toman las series de su propia aparición.
  t = replaceOnce(t, `        when coalesce(sb.done, 0) = 0 then 'OMITTED' when coalesce(sb.eligible, 0) = 0 then 'NO_ELIGIBLE_SET' end as gap,
      case when r.in_session = 1 then sb.best end as best
    from ranked r
    left join sb on sb.session_id = r.session_id and sb.idx = r.idx
    where r.rn <= 3`, `        when coalesce(r.done, 0) = 0 then 'OMITTED' when coalesce(r.eligible, 0) = 0 then 'NO_ELIGIBLE_SET' end as gap,
      case when r.in_session = 1 then r.best end as best
    from ranked r
    where r.rn <= 3`, 'top');
  // 5. Observaciones de tendencia aparte, solo de las tendencias que se emiten.
  t = replaceOnce(t, TREND_FROM, TREND_TO, 'trend');
  t = replaceOnce(t, '  vol as materialized (', OBS, 'obs');
  t = replaceOnce(t, `    'values_kg', pg_catalog.jsonb_build_array(t.a, t.b, t.c), 'observations', t.observations,`,
    `    'values_kg', pg_catalog.jsonb_build_array(t.a, t.b, t.c), 'observations', o.observations,`, 'trend salida');
  t = replaceOnce(t, `  from trend_status t
  join cat c on c.catalog_id = t.identity
  where p_mode = 'READ' or t.status = 'DECLINING'`, `  from trend_status t
  join cat c on c.catalog_id = t.identity
  join obs o on o.athlete_id = t.athlete_id and o.identity = t.identity
  where p_mode = 'READ' or t.status = 'DECLINING'`, 'trend join');
  if (/\bsb\b|\bneed\b|\bpx\b|\brx\b\.|\bocc\b/.test(t)) throw new Error('quedan referencias a la derivación antigua');
  if (name !== 'private.genesis_training_insight_rows') {
    t = t.split('private.genesis_training_insight_rows(').join(`${name}(`);
  }
  return t;
}

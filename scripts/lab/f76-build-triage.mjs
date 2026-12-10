// F7.6 · Genera las secciones de «Hoy» de la migración de borradores automáticos y de su reversión.
//   node scripts/lab/f76-build-triage.mjs          -> reescribe las secciones entre marcadores
//   node scripts/lab/f76-build-triage.mjs --check  -> falla si los archivos versionados no son los generados
// Las tres funciones de la cola que se amplían (tarjetas, acciones y destino) se derivan del TEXTO EXACTO de
// 20261205020000_genesis_f5_training_insights.sql con sustituciones que deben coincidir una sola vez; la reversión
// reinstala ese mismo texto. private.genesis_triage_apply no cambia (solo se comprueba su huella).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = resolve(import.meta.dirname, '..', '..');
const F5 = 'supabase/migrations/20261205020000_genesis_f5_training_insights.sql';
export const OUT = 'supabase/migrations/20261209200000_genesis_f7_6_program_drafts.sql';
export const REVERT = 'supabase/rollbacks/20261209200000_genesis_f7_6_program_drafts.revert.sql';
// md5 de pg_get_functiondef (sin CR) con F5 instalada: Docker genesis-f7 = revisión tmavvpogmyhecocmhrtz (9 dic 2026).
export const F5_MD5 = Object.freeze({
  cards: 'a44fe30e970462ef09d8143d1f6230f4',
  actions: '7b86c22cabb309264c76645e33ca2966',
  link: '5b85532531004b1176bd01f6b23b5de6',
  apply: '970ca76406dc7edda2acf922f0bf5cb8',
});
const SIG = Object.freeze({
  cards: 'private.genesis_triage_cards(uuid, uuid, text, timestamp with time zone, uuid)',
  actions: 'private.genesis_triage_actions(text)',
  link: 'private.genesis_triage_link(text, uuid, uuid)',
  apply: 'private.genesis_triage_apply(uuid, uuid, text, timestamp with time zone, text, jsonb, boolean)',
});
const F5_CATEGORIES = ['CHAT', 'WOMENS', 'INACTIVITY', 'PROPOSAL', 'ROUTINE', 'GOAL_CHANGE', 'REASSESSMENT', 'GOAL_AMBIGUOUS',
  'RENEWAL', 'EXPIRED', 'MILESTONE', 'NUTRITION_END', 'COVERAGE', 'RETURN', 'PERFORMANCE_TREND', 'VOLUME_REFERENCE', 'PAIN_SIGNAL'];
export const F76_CATEGORY = 'PROGRAM_DRAFT';
const F76_CATEGORIES = [...F5_CATEGORIES, F76_CATEGORY];
// Texto de pg_get_constraintdef con F5 instalada (comprobado en Docker genesis-f7 y en revisión).
const constraintDef = (list) => `CHECK ((category = ANY (ARRAY[${list.map((c) => `'${c}'::text`).join(', ')}])))`;
export const F5_CATEGORY_DEF = constraintDef(F5_CATEGORIES);
export const F76_CATEGORY_DEF = constraintDef(F76_CATEGORIES);
const quoteList = (items) => items.map((c) => `'${c}'`).join(', ');

const lf = (text) => text.replace(/\r\n/g, '\n');
const f5 = lf(readFileSync(resolve(REPO, F5), 'utf8'));
const slice = (head) => {
  const start = f5.indexOf(head);
  if (start < 0 || f5.indexOf(head, start + 1) >= 0) throw new Error(`F5: «${head}» no aparece exactamente una vez`);
  const end = f5.indexOf('\n$$;', start) + '\n$$;'.length;
  return f5.slice(start, end);
};
export const F5_TEXT = Object.freeze({
  cards: slice('create or replace function private.genesis_triage_cards('),
  actions: slice('create or replace function private.genesis_triage_actions('),
  link: slice('create or replace function private.genesis_triage_link('),
});
const replaceOnce = (text, from, to, label) => {
  const count = text.split(from).length - 1;
  if (count !== 1) throw new Error(`sustitución «${label}»: ${count} coincidencias (se esperaba 1)`);
  return text.replace(from, () => to);
};

// ------------------------------------------------------------------------------------------------ tarjetas (F5 + F7.6)
let cards = F5_TEXT.cards;
cards = replaceOnce(cards,
  `    where p_plan in ('EVOLUCION', 'ELITE') and j.state in ('PENDING', 'READY', 'REVIEW_REQUIRED', 'BLOCKED', 'IN_REVIEW')\n  ),`,
  `    where p_plan in ('EVOLUCION', 'ELITE') and j.state in ('PENDING', 'READY', 'REVIEW_REQUIRED', 'BLOCKED', 'IN_REVIEW')
      -- F7.6: la propuesta que sigue una tarea de borrador del programa vigente se muestra en PROGRAM_DRAFT (sin duplicar).
      and not exists (select 1 from private.program_draft_tasks pt
        where pt.athlete_id = a.id and pt.service = 'NUTRITION' and pt.source_key = j.source_key and pt.state <> 'SUPERSEDED'
          and pt.program_id = (private.genesis_program_draft_program(a.id)).id)
  ),`, 'supresión de PROPOSAL');
cards = replaceOnce(cards, `  cards as (\n`, `  -- F7.6: borradores automáticos del programa vigente. Una fila por atleta con tareas, con el estado visible de cada
  -- servicio: «En preparación», «Listo para revisar», «Faltan datos» o «Requiere revisión» (aprobados y cerrados no salen).
  -- El sello solo cambia si cambia un estado, su motivo o el borrador; los reintentos internos no lo cambian.
  pdraft as materialized (
    select a.id as athlete_id, (min(s.v ->> 'program_id'))::uuid as program_id,
      pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('service', s.v ->> 'service',
        'state', s.v ->> 'state', 'reason', s.v ->> 'reason', 'missing', s.v -> 'missing', 'ref', s.v ->> 'ref'))
        order by s.v ->> 'service') as services,
      min(case s.v ->> 'state' when 'READY' then 28 when 'REVIEW_REQUIRED' then 33 when 'MISSING_DATA' then 36 else 42 end)
        as priority,
      pg_catalog.md5(pg_catalog.string_agg((s.v ->> 'service') || ':' || (s.v ->> 'state') || ':'
        || coalesce(s.v ->> 'reason', '') || ':' || coalesce(s.v ->> 'ref', ''), '|' order by s.v ->> 'service')) as stamp,
      max((s.v ->> 'updated_at')::timestamptz) as occurred_at
    from (select a0.id from ath a0
      where p_plan in ('EVOLUCION', 'ELITE')
        and exists (select 1 from private.program_draft_tasks pt where pt.athlete_id = a0.id and pt.state <> 'SUPERSEDED')) a
    cross join lateral (values (private.genesis_program_draft_service_state(a.id, 'NUTRITION')),
      (private.genesis_program_draft_service_state(a.id, 'TRAINING'))) s(v)
    where s.v ->> 'state' in ('PREPARING', 'READY', 'MISSING_DATA', 'REVIEW_REQUIRED')
    group by a.id
  ),
  cards as (\n`, 'CTE de F7.6');
cards = replaceOnce(cards, `    from proposal p\n    union all\n`, `    from proposal p
    union all
    select 'program_draft:' || d.program_id, d.athlete_id, 'PROGRAM_DRAFT',
      case d.priority when 28 then 'READY' when 33 then 'REVIEW_REQUIRED' when 36 then 'MISSING_DATA' else 'PREPARING' end,
      'REVIEWS', d.priority, d.stamp, d.occurred_at, d.program_id, pg_catalog.jsonb_build_object('services', d.services)
    from pdraft d
    union all\n`, 'tarjeta PROGRAM_DRAFT');

// ------------------------------------------------------------------------------------------------ acciones y destino
let actions = F5_TEXT.actions;
actions = replaceOnce(actions, `    when 'PAIN_SIGNAL' then '["REVIEW","SNOOZE","DISMISS"]'\n`,
  `    when 'PAIN_SIGNAL' then '["REVIEW","SNOOZE","DISMISS"]'\n    when 'PROGRAM_DRAFT' then '["REVIEW","SNOOZE","DISMISS"]'\n`,
  'acciones PROGRAM_DRAFT');
let link = F5_TEXT.link;
link = replaceOnce(link, `      when p_category in ('PROPOSAL', 'NUTRITION_END') then 'nutrition'\n`,
  `      when p_category in ('PROPOSAL', 'NUTRITION_END', 'PROGRAM_DRAFT') then 'nutrition'\n`, 'destino PROGRAM_DRAFT');

// ------------------------------------------------------------------------------------------------ secciones
const md5Check = (key, label) => `  if md5(replace(pg_catalog.pg_get_functiondef('${SIG[key]}'::regprocedure), chr(13), '')) <> '${F5_MD5[key]}' then
    raise exception '${label} ${key}';
  end if;`;

const MIGRATION_PREFLIGHT = [
  `  -- Base exacta de «Hoy» (F5): las tres funciones que se amplían, la aplicación y la restricción de categorías.`,
  ...['cards', 'actions', 'link', 'apply'].map((k) => md5Check(k, 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH')),
  `  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$${F5_CATEGORY_DEF}$def$ then
    raise exception 'GENESIS_F76_TRIAGE_BASELINE_MISMATCH category_check';
  end if;`,
].join('\n');

const MIGRATION_SECTION = `-- ---------------------------------------------------------------------------------------------- 8. «Hoy» (F4/F5)
-- Cuerpos exactos de F5 más la tarjeta PROGRAM_DRAFT; PROPOSAL cede su sitio cuando la propuesta sigue una tarea de F7.6.
alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in (${quoteList(F76_CATEGORIES)}));

${cards}

${actions}

${link}`;

const REVERT_SECTION = `-- Cuerpos exactos de F5 (20261205020000_genesis_f5_training_insights.sql) y su restricción de categorías.
alter table private.triage_decisions drop constraint triage_decisions_category_check;
alter table private.triage_decisions add constraint triage_decisions_category_check
  check (category in (${quoteList(F5_CATEGORIES)}));

${F5_TEXT.cards}

${F5_TEXT.actions}

${F5_TEXT.link}`;

const REVERT_POSTFLIGHT = [
  ...['cards', 'actions', 'link', 'apply'].map((k) => md5Check(k, 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED')),
  `  if (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
      where c.conrelid = 'private.triage_decisions'::regclass and c.conname = 'triage_decisions_category_check')
     is distinct from $def$${F5_CATEGORY_DEF}$def$ then
    raise exception 'GENESIS_F76_REVERT_TRIAGE_NOT_RESTORED category_check';
  end if;`,
].join('\n');

const fill = (text, name, body, file) => {
  const begin = `-- @@${name}_BEGIN@@ (generado por scripts/lab/f76-build-triage.mjs; no editar a mano)`;
  const end = `-- @@${name}_END@@`;
  const placeholder = `-- @@${name}@@`;
  if (text.includes(placeholder)) return text.replace(placeholder, () => `${begin}\n${body}\n${end}`);
  const a = text.indexOf(begin);
  const b = text.indexOf(end);
  if (a < 0 || b < a || text.indexOf(begin, a + 1) >= 0) throw new Error(`${file}: marcadores ${name} ausentes o repetidos`);
  return text.slice(0, a) + `${begin}\n${body}\n` + text.slice(b);
};

export function build() {
  const migration = lf(readFileSync(resolve(REPO, OUT), 'utf8'));
  const revert = lf(readFileSync(resolve(REPO, REVERT), 'utf8'));
  let m = fill(migration, 'F76_TRIAGE_PREFLIGHT', MIGRATION_PREFLIGHT, OUT);
  m = fill(m, 'F76_TRIAGE', MIGRATION_SECTION, OUT);
  let r = fill(revert, 'F76_TRIAGE_RESTORE', REVERT_SECTION, REVERT);
  r = fill(r, 'F76_TRIAGE_POSTFLIGHT', REVERT_POSTFLIGHT, REVERT);
  return { migration: m, revert: r, current: { migration, revert } };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { migration, revert, current } = build();
  if (process.argv.includes('--check')) {
    const bad = [[OUT, migration, current.migration], [REVERT, revert, current.revert]].filter(([, a, b]) => a !== b).map(([f]) => f);
    if (bad.length) {
      console.error(`Desactualizado: ${bad.join(', ')} (ejecuta node scripts/lab/f76-build-triage.mjs)`);
      process.exit(1);
    }
    console.log('F7.6 «Hoy»: migración y reversión coinciden con lo generado.');
  } else {
    writeFileSync(resolve(REPO, OUT), migration);
    writeFileSync(resolve(REPO, REVERT), revert);
    console.log(`Escritos ${OUT} y ${REVERT}.`);
  }
}

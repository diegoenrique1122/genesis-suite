// F5.7 · Equivalencia formal de la cola de «Hoy» antes y después de 20261205040000 (cobertura en PL/pgSQL), en Docker genesis-f5.
//   GENESIS_LAB=genesis-f5 node scripts/lab/f5-coverage-equivalence.mjs [correo-del-coach-de-escala]
// En UNA transacción que se revierte siempre:
//   1. carga los datos del laboratorio (con el coach de escala de 149 atletas si existe) MÁS, dentro de la transacción, los de
//      las suites F3 10, F4 10 y 20 (reglas y RPC de la cola: planes Élite/Evolución/Ignición, coach ajeno, reasignación,
//      aplazar/descartar/pedir información y nueva evidencia, paginación) y F5 10, 20 y 40 (sesiones auditadas con sustitución
//      y omisión por dolor, tendencias, referencias, cobertura con todos los estados);
//   2. fija la versión de F4 (texto exacto de la reversión) y calcula la salida: cobertura por día de cada atleta (3 ventanas),
//      tendencia de cobertura de cada atleta, TODAS las tarjetas de cada coach (6 instantes) y la RPC real READ de cada coach
//      con rol authenticated (sin filtro, 4 estados, 4 colas, búsqueda, atleta concreto y recorrido completo de páginas de 7);
//      además, Women's concedido al coach actual y luego revocado (tarjetas de cada coach y lectura por defecto), restaurando
//      después el estado original (las suites dejan la atleta reasignada y su acceso sin transferir);
//   3. aplica la migración F5.7 (que además se comprueba a sí misma) y recalcula; 4. aplica su reversión y recalcula.
// Compara fila a fila (md5 por clave). server_time es now() (fijo en la transacción): no hay campos volátiles que excluir.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

if (F0_LAB.id !== 'genesis-f5') fail('la equivalencia de F5.7 se ejecuta en el laboratorio genesis-f5 (GENESIS_LAB=genesis-f5).');
const coachEmail = process.argv[2] ?? 'f0-f5scale-coach@example.test';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const bodyOf = (path) => text(path).split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIGRATION = bodyOf('supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql');
const REVERT = bodyOf('supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql');
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const SUITES = ['supabase/tests/f3/10_discipline_today.sql', 'supabase/tests/f4/10_triage_rules.sql', 'supabase/tests/f4/20_triage_rpc.sql',
  'supabase/tests/f5/10_execution_contract.sql', 'supabase/tests/f5/20_training_insights.sql', 'supabase/tests/f5/40_triage_coverage_plan.sql'];
const F4_MD5 = '048bc665e36f30d4e6f5068b91b37e64';
const F57_MD5 = '957beb27a9f7aa393259c61705f00dc9';
const FN_MD5 = "md5(replace(pg_catalog.pg_get_functiondef('private.genesis_triage_coverage_days(uuid,date,date)'::regprocedure), chr(13), ''))";
const installed = queryLocal(`select ${FN_MD5}`)[0][0];
if (![F4_MD5, F57_MD5].includes(installed)) fail(`coverage_days del laboratorio no es ni F4 ni F5.7: ${installed}`);
const coach = queryLocal(`select cp.id from public.coaches_profile cp join public.users_master u on u.id = cp.user_id
  where u.email = '${coachEmail.replaceAll("'", "''")}'`.replace(/\n/g, ' '))[0]?.[0] ?? '';

// Si el laboratorio ya tiene F5.7, el punto de partida (versión F4) se obtiene con su reversión dentro de la transacción. Sus
// tablas temporales (on commit drop) se retiran para poder revertir otra vez al final en la misma transacción.
const TO_F4 = installed === F57_MD5 ? `${REVERT}
drop table f5_coverage_revert_data_before, f5_coverage_revert_acl_before, f5_coverage_revert_outputs_before, f5_coverage_revert_outputs_after;` : '';

const INSTANTS = "(values ('now', interval '0'), ('-4d', interval '-4 days'), ('+9d', interval '9 days'), ('-21d', interval '-21 days'), ('-60d', interval '-60 days'), ('+30d', interval '30 days')) i(k, off)";
const PAYLOADS = `(values ('all', '{}'::jsonb), ('snoozed', '{"state":"SNOOZED"}'), ('info', '{"state":"INFO_REQUESTED"}'), ('dismissed', '{"state":"DISMISSED"}'),
  ('contact', '{"queue":"CONTACT"}'), ('reviews', '{"queue":"REVIEWS"}'), ('continuity', '{"queue":"CONTINUITY"}'), ('records', '{"queue":"RECORDS"}'),
  ('search', '{"search":"a"}'), ('limit1', '{"limit":1}')) p(k, payload)`;

// Salida de la fase: DAYS (atleta × instante × ventana), TREND (atleta × instante), CARDS (coach × instante) y READ (RPC).
const OUT = (table) => `create temp table ${table} (kind text, key text, n integer, h text);
insert into ${table}
select 'DAYS', z.athlete_id || ':' || i.k || ':' || v.k, x.n, x.h
from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap)) z
cross join ${INSTANTS}
cross join lateral (select ((now() + i.off) at time zone z.zone)::date as today) t
cross join lateral (values
  ('weeks', t.today - (extract(isodow from t.today)::integer - 1) - 14, t.today - (extract(isodow from t.today)::integer - 1) - 1),
  ('d60', t.today - 60, t.today - 1), ('cross', t.today - 7, t.today + 7)) v(k, f, tt)
cross join lateral (select count(*)::integer as n, md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.local_date), '')) as h
  from private.genesis_triage_coverage_days(z.athlete_id, v.f, v.tt) c) x
where i.k in ('now', '-21d') or v.k = 'weeks';
insert into ${table}
select 'TREND', z.athlete_id || ':' || i.k, jsonb_array_length(j.t), md5(j.t::text)
from private.genesis_triage_zones(array(select ap.id from public.athletes_profile ap)) z
cross join ${INSTANTS}
cross join lateral (select private.genesis_triage_coverage_trend(z.athlete_id, z.zone, now() + i.off) as t) j;
insert into ${table}
select 'CARDS', cp.id || ':' || i.k, x.n, x.h
from public.coaches_profile cp
cross join ${INSTANTS}
cross join lateral (select count(*)::integer as n, md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.card_key), '')) as h
  from private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now() + i.off, null) c) x
where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id);
do $read$
declare r record; p record; v jsonb; v_out text; v_cursor jsonb; v_page integer; v_sid uuid;
begin
  for r in select cp.user_id, (select min(ap.id::text) from public.athletes_profile ap where ap.coach_id = cp.id) as first_athlete
           from public.coaches_profile cp join public.users_master u on u.id = cp.user_id
           where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id) order by cp.user_id loop
    select s.id into v_sid from auth.sessions s where s.user_id = r.user_id order by s.created_at limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal1',
      'session_id', v_sid)::text, true);
    for p in select * from ${PAYLOADS} union all select 'athlete', jsonb_build_object('athlete_id', r.first_athlete) loop
      execute 'set local role authenticated';
      begin
        v_out := public.genesis_coach_triage('READ', p.payload)::text;
      exception when others then
        v_out := 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
      execute 'reset role';
      insert into ${table} values ('READ', r.user_id || ':' || p.k, length(v_out), md5(v_out));
    end loop;
    v_cursor := null; v_page := 0;
    loop
      v_page := v_page + 1;
      execute 'set local role authenticated';
      begin
        v := public.genesis_coach_triage('READ', jsonb_strip_nulls(jsonb_build_object('limit', 7, 'cursor', v_cursor)));
        v_out := v::text;
      exception when others then
        v := null; v_out := 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
      execute 'reset role';
      insert into ${table} values ('READ', r.user_id || ':page' || v_page, length(v_out), md5(v_out));
      v_cursor := v -> 'next_cursor';
      exit when v is null or v_cursor is null or jsonb_typeof(v_cursor) = 'null' or v_page >= 200;
    end loop;
    perform set_config('request.jwt.claims', '', true);
  end loop;
end
$read$;`;

// Women's concedido y revocado: el estado final de las suites deja la atleta reasignada y su acceso sin transferir. Aquí, en
// cada versión, se concede al coach ACTUAL (cola completa y lectura por defecto de cada coach), se revoca y se vuelve a medir, y
// se restaura el estado original (para que las demás fases comparen la misma base).
const WOMENS_STATE = (table, state) => `insert into ${table}
select 'WCARDS', cp.id || ':${state}', count(*) filter (where c.category = 'WOMENS')::integer,
  md5(coalesce(string_agg(to_jsonb(c)::text, '#' order by c.card_key), ''))
from public.coaches_profile cp cross join lateral private.genesis_triage_cards(cp.id, cp.user_id, cp.b2b_plan, now(), null) c
where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id) group by cp.id;
do $w$
declare r record; v_out text; v_sid uuid;
begin
  for r in select cp.user_id from public.coaches_profile cp
           where exists (select 1 from public.athletes_profile ap where ap.coach_id = cp.id) order by cp.user_id loop
    select s.id into v_sid from auth.sessions s where s.user_id = r.user_id order by s.created_at limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sid)::text, true);
    execute 'set local role authenticated';
    begin v_out := public.genesis_coach_triage('READ', '{}'::jsonb)::text; exception when others then v_out := 'ERR:' || sqlstate || ':' || sqlerrm; end;
    execute 'reset role';
    insert into ${table} values ('WREAD', r.user_id || ':${state}', length(v_out), md5(v_out));
    perform set_config('request.jwt.claims', '', true);
  end loop;
end $w$;`;
const WOMENS = (table) => `create temp table ${table} (kind text, key text, n integer, h text);
update private.womens_performance_shares s set coach_id = ap.coach_id, revoked_at = null from public.athletes_profile ap where ap.id = s.athlete_id;
${WOMENS_STATE(table, 'granted')}
update private.womens_performance_shares set revoked_at = now();
${WOMENS_STATE(table, 'revoked')}
update private.womens_performance_shares s set coach_id = o.coach_id, revoked_at = o.revoked_at from f5eq_shares_orig o where o.athlete_id = s.athlete_id;`;

const TIME = (label) => coach ? `do $t$
declare t0 timestamptz; v_uid uuid; v_sid uuid;
begin
  select cp.user_id into v_uid from public.coaches_profile cp where cp.id = '${coach}';
  select s.id into v_sid from auth.sessions s where s.user_id = v_uid order by s.created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated', 'aal', 'aal1', 'session_id', v_sid)::text, true);
  for k in 1..6 loop
    execute 'set local role authenticated';
    t0 := clock_timestamp();
    perform public.genesis_coach_triage('READ', '{}'::jsonb);
    raise notice 'TIME|${label}|%|%', k, round(extract(epoch from clock_timestamp() - t0) * 1000);
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $t$;` : '';

const COMPARE = (a, b, label) => `select 'CMP|${label}', (select count(*) from ${a}), (select count(*) from ${b}),
  (select count(*) from ${a} x join ${b} y using (kind, key) where x.h = y.h and x.n = y.n),
  (select count(*) from ${a} x full join ${b} y using (kind, key) where x.h is distinct from y.h or x.n is distinct from y.n);
select 'DIFF|${label}', x.kind, x.key, y.kind, y.key from ${a} x full join ${b} y using (kind, key)
where x.h is distinct from y.h or x.n is distinct from y.n limit 10;`;

const sql = `begin;
set local statement_timeout = '0';
${HARNESS}
${SUITES.map(text).join('\n')}
${TO_F4}
create temp table f5eq_shares_orig as select athlete_id, coach_id, revoked_at from private.womens_performance_shares;
select 'START', ${FN_MD5};
${OUT('eq_f4')}
${WOMENS('eq_f4_w')}
${TIME('F4')}
${MIGRATION}
select 'APPLIED', ${FN_MD5};
${OUT('eq_f57')}
${WOMENS('eq_f57_w')}
${TIME('F57')}
${REVERT}
select 'REVERTED', ${FN_MD5};
${OUT('eq_revert')}
${WOMENS('eq_revert_w')}
${COMPARE('eq_f4', 'eq_f57', 'f4_vs_f57')}
${COMPARE('eq_f4', 'eq_revert', 'f4_vs_revert')}
${COMPARE('eq_f4_w', 'eq_f57_w', 'womens_f4_vs_f57')}
${COMPARE('eq_f4_w', 'eq_revert_w', 'womens_f4_vs_revert')}
select 'WOMENS', (select coalesce(sum(n), 0) from eq_f4_w where kind = 'WCARDS' and key like '%:granted'),
  (select coalesce(sum(n), 0) from eq_f4_w where kind = 'WCARDS' and key like '%:revoked'), (select count(*) from f5eq_shares_orig),
  (select count(*) from private.womens_performance_shares s join f5eq_shares_orig o using (athlete_id)
   where s.coach_id is not distinct from o.coach_id and s.revoked_at is not distinct from o.revoked_at);
select 'KINDS', kind, count(*), sum(n) from eq_f4 group by kind order by kind;
select 'SUITES', count(*) filter (where ok), count(*) from pg_temp.f0_results;
select 'SUITEFAIL', id, left(coalesce(detail, ''), 160) from pg_temp.f0_results where not ok order by id;
select 'DATA', (select count(*) from public.athletes_profile), (select count(*) from public.coaches_profile),
  (select count(*) from public.athlete_training_sessions), (select count(*) from private.discipline_day_contexts),
  (select count(*) from public.daily_logs), (select count(*) from private.triage_decisions),
  (select count(*) from private.womens_performance_shares), (select count(*) from eq_f4 where kind = 'READ' and key like '%:page%');
rollback;`;

console.log(`F5.7 · equivalencia en Docker ${F0_LAB.id}${coach ? ' (con el coach de escala)' : ' (sin coach de escala)'}; coverage_days instalada: ${installed === F57_MD5 ? 'F5.7' : 'F4'}`);
const started = Date.now();
const r = psqlLocal(sql, { single: false, tuples: true });
const lines = `${r.stdout}`.split('\n').map((l) => l.trim()).filter(Boolean);
const field = (prefix) => lines.filter((l) => l.startsWith(prefix)).map((l) => l.split('|').map((x) => x.trim()));
const cmps = Object.fromEntries(field('CMP|').map(([, label, a, b, equal, different]) => [label, { a: +a, b: +b, equal: +equal, different: +different }]));
if (r.status !== 0 || !cmps.f4_vs_f57) fail(`la equivalencia no terminó: ${r.stderr.split('\n').filter((l) => /ERROR|DETAIL|CONTEXT|GENESIS_/.test(l)).join(' ').slice(0, 900)}`);
const notices = r.stderr.split('\n').filter((l) => l.includes('TIME|')).map((l) => l.slice(l.indexOf('TIME|')).split('|'));
const times = (label) => notices.filter((n) => n[1] === label).map((n) => Number(n[3]));
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const kinds = Object.fromEntries(field('KINDS').map(([, kind, n, rows]) => [kind, { keys: +n, rows: +rows }]));
const [, suitesOk, suitesTotal] = field('SUITES')[0] ?? [];
const [, athletes, coaches, sessions, contexts, dailyLogs, decisions, womens, pages] = field('DATA')[0] ?? [];
const phases = Object.fromEntries(['START', 'APPLIED', 'REVERTED'].map((p) => [p, field(p)[0]?.[1]]));
const [, wGranted, wRevoked, wShares, wRestored] = field('WOMENS|')[0] ?? [];
const womensCheck = { womensCardsGranted: +wGranted, womensCardsRevoked: +wRevoked, shares: +wShares, restoredExactly: +wRestored === +wShares };
const report = {
  at: new Date().toISOString(), lab: F0_LAB.id, scaleCoach: Boolean(coach), installedAtStart: installed === F57_MD5 ? 'F5.7' : 'F4',
  phases: { start: phases.START, applied: phases.APPLIED, reverted: phases.REVERTED },
  comparisons: cmps, kinds, womens: womensCheck, suites: { ok: Number(suitesOk), total: Number(suitesTotal), failing: field('SUITEFAIL').map(([, id, detail]) => `${id}: ${detail}`.replace(/[0-9a-f-]{36}/g, '<uuid>')) },
  data: { athletes: +athletes, coaches: +coaches, sessions: +sessions, contexts: +contexts, dailyLogs: +dailyLogs, decisions: +decisions,
    womensShares: +womens, readPages: +pages },
  diffs: field('DIFF|').map((d) => d.join(' ').replace(/[0-9a-f-]{36}/g, '<uuid>')),
  readMs: coach ? { f4: times('F4'), f57: times('F57'), f4WarmMean: mean(times('F4').slice(1)), f57WarmMean: mean(times('F57').slice(1)) } : null,
  elapsedMs: Date.now() - started,
};
const okCmp = (c) => c && c.a > 0 && c.a === c.b && c.equal === c.a && c.different === 0;
const ok = phases.START === F4_MD5 && phases.APPLIED === F57_MD5 && phases.REVERTED === F4_MD5
  && okCmp(cmps.f4_vs_f57) && okCmp(cmps.f4_vs_revert) && okCmp(cmps.womens_f4_vs_f57) && okCmp(cmps.womens_f4_vs_revert)
  && womensCheck.womensCardsGranted > 0 && womensCheck.womensCardsRevoked === 0 && womensCheck.restoredExactly && report.diffs.length === 0;
console.log(`  ${ok ? '✓' : '✗'} F4 → F5.7: ${cmps.f4_vs_f57.equal}/${cmps.f4_vs_f57.a} salidas idénticas; F4 → reversión: ${cmps.f4_vs_revert?.equal}/${cmps.f4_vs_revert?.a}`);
console.log(`    Women's concedido y revocado: F4 → F5.7 ${cmps.womens_f4_vs_f57?.equal}/${cmps.womens_f4_vs_f57?.a}; F4 → reversión ${cmps.womens_f4_vs_revert?.equal}/${cmps.womens_f4_vs_revert?.a}; tarjetas Women's concedido ${womensCheck.womensCardsGranted} · revocado ${womensCheck.womensCardsRevoked}; estado original restaurado ${womensCheck.restoredExactly ? 'sí' : 'NO'}`);
console.log(`    claves: ${Object.entries(kinds).map(([k, v]) => `${k} ${v.keys}`).join(' · ')}; páginas READ recorridas ${report.data.readPages}`);
console.log(`    datos: ${report.data.athletes} atletas, ${report.data.coaches} coaches, ${report.data.sessions} sesiones, ${report.data.contexts} contextos, ${report.data.dailyLogs} diarios, ${report.data.decisions} decisiones, ${report.data.womensShares} Women's; suites cargadas ${report.suites.ok}/${report.suites.total} correctas`);
if (coach) console.log(`    READ del coach de escala (caliente): F4 ${report.readMs.f4WarmMean?.toFixed(0)} ms → F5.7 ${report.readMs.f57WarmMean?.toFixed(0)} ms`);
for (const d of report.diffs) console.log(`    diferencia: ${d}`);
for (const s of report.suites.failing) console.log(`    suite sin pasar en la carga: ${s}`);
mkdirSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab'), { recursive: true });
writeFileSync(resolve(REPO, 'docs/audits/f5-trainerpro/lab/f5.7-equivalence.json'), `${JSON.stringify({ ok, ...report }, null, 2)}\n`);
process.exit(ok ? 0 : 1);

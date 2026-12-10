// F8 de diciembre · Ciclo de las dos migraciones del motor de correos en Docker (genesis-f8): aplicar, revertir y reaplicar,
// sin filas y con filas.
//   GENESIS_LAB=genesis-f8 node scripts/lab/f8-migration-cycle.mjs
// Publicación: también sobre la copia restaurada de producción (GENESIS_LAB=genesis-restore).
// Escenario A (sin filas F8): aplicar cambia la huella sin cambiar datos (ni los de F6) y deja el procesamiento apagado y en
// simulación; aplicar dos veces se niega; revertir la principal con el disparo programado se niega; revertir (disparo y
// principal) devuelve la huella EXACTA de la base y ningún trabajo de cron; revertir dos veces se niega; un archivo a medias
// bloquea la aplicación; el disparo sin la principal se niega; reaplicar devuelve la misma huella que la primera aplicación.
// Escenario B (con reglas, campaña programada, cola con enviados, rebotado, pendiente, eventos del proveedor, supresión,
// tokens, consentimientos con ámbito, ajustes cambiados y una baja total que escribió en F6) en UNA transacción que se revierte
// siempre (arnés de F0, cuentas f0-*@example.test): revertir NO borra nada: archiva las 15 tablas en private.f8_archive_*
// (idénticas, sin acceso de clientes), retira RPC, disparador y cron, y no toca F6 ni el resto de datos; reaplicar lo recupera
// tal cual (salvo el interruptor, que vuelve APAGADO, y la marca de agua de las reglas, que se renueva), con la misma clave de
// tokens (un enlace de baja anterior sigue valiendo) y la misma huella que una aplicación limpia. Termina con F8 aplicada y sin
// filas (laboratorio listo para los E2E).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { F0_LAB, REPO, extractResults, fail, psqlLocal, queryLocal } from './f0-lib.mjs';

const COPY = F0_LAB.id === 'genesis-restore';
if (F0_LAB.id !== 'genesis-f8' && !COPY) fail('el ciclo de F8 se ejecuta en genesis-f8 o en la copia genesis-restore (GENESIS_LAB).');
const MAIN = '20261210010000_genesis_f8_email_engine';
const DISPATCH = '20261210010100_genesis_f8_email_dispatch';
const JOB = 'genesis-email-every-minute';
const text = (path) => readFileSync(resolve(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const body = (sql) => sql.split('\n').filter((line) => !/^\s*(begin|commit);\s*$/i.test(line)).join('\n');
const MIG = text(`supabase/migrations/${MAIN}.sql`);
const MIG2 = text(`supabase/migrations/${DISPATCH}.sql`);
const REV = text(`supabase/rollbacks/${MAIN}.revert.sql`);
const REV2 = text(`supabase/rollbacks/${DISPATCH}.revert.sql`);
const HARNESS = text('supabase/tests/f0/00_harness.sql');
const EMIT = text('supabase/tests/f0/99_emit.sql');
// Ayudantes de la suite SQL de F8 (todo lo anterior al bloque de comprobaciones).
const SUITE = text('supabase/tests/f8/10_email_engine.sql');
const HELPERS = SUITE.slice(0, SUITE.indexOf('do $f8$'));
if (!HELPERS.includes('create function pg_temp.f8_take')) fail('no se encontraron los ayudantes de la suite de F8.');
const FP = text('scripts/lab/f3-fingerprint.sql').split('\n').filter((l) => !l.startsWith('--')).join(' ').replace(/\s+/g, ' ').trim();
const TABLES = ['email_settings', 'email_token_keys', 'email_coach_consents', 'email_coach_consent_events', 'email_rules',
  'email_scan_state', 'email_campaigns', 'email_campaign_revisions', 'email_outbox', 'email_events', 'email_audit',
  'email_suppressions', 'email_unsubscribe_tokens', 'email_provider_events', 'email_quota_usage'];
// Filas que F8 lee y no debe tocar al instalarse, revertirse ni reaplicarse.
const SOURCES = ['auth.users', 'public.users_master', 'public.coaches_profile', 'public.athletes_profile', 'public.athlete_programs',
  'private.coach_badge_awards', 'public.user_preferences', 'public.audit_logs', 'private.discipline_training_schedules',
  'private.program_draft_tasks'];
const F6 = ['private.email_preferences', 'private.email_preference_events'];
const hashOf = (tables) => `select md5(concat_ws('|', ${tables.map((t) => `(select coalesce(md5(string_agg(x::text, ',' order by x::text)), '-') || count(*) from ${t} x)`).join(', ')}))`;
const DATA_HASH = hashOf(SOURCES);
const F6_HASH = hashOf(F6);

const results = [];
const check = (id, description, ok, detail = '') => {
  results.push({ id, description, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
  console.log(`  ${ok ? '✓' : '✗'} ${id.padEnd(5)} ${description}${ok ? '' : `\n         → ${String(detail).slice(0, 400)}`}`);
};
const one = (sql) => queryLocal(sql)[0]?.[0] ?? '';
const fingerprint = () => queryLocal(FP)[0].join('|');
const data = () => one(DATA_HASH);
const f6 = () => one(F6_HASH);
const run = (sql) => psqlLocal(sql, { single: false, tuples: true });
const inTx = (...parts) => run(`begin;\n${parts.join('\n')}\nrollback;`);
const applied = () => one("select (to_regclass('private.email_outbox') is not null)::text") === 'true';
const dispatchApplied = () => one("select (to_regprocedure('private.genesis_email_tick()') is not null)::text") === 'true';
const jobs = () => Number(one(`select count(*) from cron.job where jobname = '${JOB}'`));
const archives = () => Number(one("select count(*) from pg_tables where schemaname = 'private' and tablename like 'f8\\_archive\\_%'"));
const rows = () => Number(one(`select (select count(*) from private.email_rules) + (select count(*) from private.email_campaigns)
  + (select count(*) from private.email_outbox) + (select count(*) from private.email_events) + (select count(*) from private.email_audit)
  + (select count(*) from private.email_coach_consents) + (select count(*) from private.email_suppressions)
  + (select count(*) from private.email_unsubscribe_tokens) + (select count(*) from private.email_provider_events)`));
const settings = () => one(`select processing_enabled::text || '/' || global_pause::text || '/' || delivery_mode from private.email_settings where id`);
const residue = () => Number(one("select count(*) from auth.users where email like 'f0-%@example.test'"));

const hashFn = `create function pg_temp.f8b_hash(p_table text, p_drop text[] default '{}', p_where text default 'true') returns text
language plpgsql as $h$
declare v text;
begin
  if to_regclass(p_table) is null then return 'absent'; end if;
  execute format('select coalesce(md5(string_agg((to_jsonb(x) - %L::text[])::text, %L order by (to_jsonb(x) - %L::text[])::text)), %L) || %L || count(*) from %s x where %s',
    p_drop, ',', p_drop, 'empty', '#', p_table, p_where) into v;
  return v;
end $h$;
create function pg_temp.f8b_all(p_prefix text) returns jsonb language sql as $h$
  select jsonb_object_agg(t, pg_temp.f8b_hash('private.' || p_prefix || t))
  from unnest(array[${TABLES.map((t) => `'${t}'`).join(', ')}]) t $h$;
-- Vista del Centro de mando sin lo que cambia a propósito al recuperar (interruptor y marca de agua de las reglas).
create function pg_temp.f8b_norm(p jsonb) returns jsonb language sql as $n$
  select (p - 'processing') || jsonb_build_object('rules', (select jsonb_agg(r - 'activatedAt' order by ord)
    from jsonb_array_elements(p -> 'rules') with ordinality x(r, ord))) $n$;
create function pg_temp.f8b_counts(p_prefix text) returns text language plpgsql as $h$
declare t text; n bigint; out text := '';
begin
  foreach t in array array[${TABLES.map((t) => `'${t}'`).join(', ')}] loop
    if to_regclass('private.' || p_prefix || t) is null then out := out || t || '=absent '; continue; end if;
    execute format('select count(*) from private.%I', p_prefix || t) into n;
    out := out || t || '=' || n || ' ';
  end loop;
  return out;
end $h$;`;

const scenarioB = (appliedFingerprint) => `${HARNESS}
${HELPERS}
${hashFn}
create function pg_temp.f8b_data() returns text language sql as $h$ ${DATA_HASH} $h$;
create function pg_temp.f8b_f6() returns text language sql as $h$ ${F6_HASH} $h$;
create temp table f8b (k text primary key, v text not null) on commit drop;
create function pg_temp.f8b_v(p_k text) returns text language sql as $v$ select v from f8b where k = p_k $v$;
do $f8b$
declare
  ce uuid; sa uuid; a1 uuid; u1 uuid; a2 uuid; u2 uuid; a3 uuid; u3 uuid; j jsonb; camp uuid; send uuid; send2 uuid; send3 uuid;
  lease uuid := gen_random_uuid(); lease2 uuid := gen_random_uuid(); it jsonb; tok text; out text := '';
begin
  ce := pg_temp.f0_coach('ELITE', 'f8b-ce');
  sa := pg_temp.f0_super_admin('f8b-sa');
  a1 := pg_temp.f0_athlete(ce, 'ELITE', 'f8b-a1'); u1 := pg_temp.f0_athlete_uid(a1);
  a2 := pg_temp.f0_athlete(ce, 'ELITE', 'f8b-a2'); u2 := pg_temp.f0_athlete_uid(a2);
  a3 := pg_temp.f0_athlete(ce, 'ELITE', 'f8b-a3'); u3 := pg_temp.f0_athlete_uid(a3);
  perform pg_temp.f8_follow(u1);
  perform pg_temp.f8_follow(u2);
  perform pg_temp.f8_follow(u3);
  perform pg_temp.f8_scope(u1, 'COACH_OFFERS');
  update private.email_settings set processing_enabled = true where id;
  out := out || pg_temp.f8s(ce, 'RULE_SET', '{"trigger":"BADGE_AWARDED","enabled":true}') || ' / ';
  out := out || pg_temp.f8s(sa, 'SETTINGS_SET', '{"owner_daily_quota":50}') || ' / ';
  -- Enviado en simulación y entregado (webhook simulado).
  send := pg_temp.f8_fresh(a1);
  it := pg_temp.f8_take(send, lease);
  tok := it -> 'unsubscribe' ->> 'token';
  j := pg_temp.f8_settle(lease, send, 'SANDBOX_LOGGED', '{"detail":{"transport":"sandbox"}}');
  out := out || coalesce(j ->> 'status', 'null') || ' / ';
  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'f8b-evt-1', 'type', 'email.delivered', 'send_id', send));
  out := out || coalesce(j ->> 'effect', 'null') || ' / ';
  -- Rebote definitivo → supresión.
  send2 := pg_temp.f8_fresh(a2);
  perform pg_temp.f8_take(send2, lease2);
  perform pg_temp.f8_settle(lease2, send2, 'SANDBOX_LOGGED', '{"detail":{"transport":"sandbox"}}');
  j := pg_temp.f8_event(jsonb_build_object('provider', 'sandbox', 'event_id', 'f8b-evt-2', 'type', 'email.bounced', 'send_id', send2,
    'bounce_type', 'Permanent'));
  out := out || coalesce(j ->> 'effect', 'null') || ' / ';
  -- Pendiente en la cola.
  send3 := pg_temp.f8_fresh(a3);
  -- Campaña del coach programada (revisión congelada).
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SAVE', jsonb_build_object('name', 'F8B Ofertas', 'audience', jsonb_build_object('segment', 'ALL_ATHLETES'),
    'content', jsonb_build_object('es', jsonb_build_object('subject', 'Plazas', 'body', 'Hola.', 'cta_label', 'Ver', 'cta_url', 'https://example.com/plazas')))));
  camp := (j ->> 'id')::uuid;
  j := pg_temp.f8j(pg_temp.f8s(ce, 'CAMPAIGN_SCHEDULE', jsonb_build_object('campaign_id', camp, 'expected_version', 1, 'confirm', true,
    'scheduled_for', clock_timestamp() + interval '2 days')));
  out := out || coalesce(j ->> 'status', 'null') || ' / ';
  -- Baja total del atleta 1 (escribe en F6 por su RPC de siempre y cierra el ámbito del coach).
  out := out || pg_temp.f8c(u1, 'UNSUBSCRIBE_ALL', '{"locale":"es"}');
  perform pg_temp.f0_record('B.1', 'Con datos: regla, ajustes cambiados, enviado+entregado, rebotado+suprimido, pendiente, campaña programada, tokens y baja total (F6)',
    out not like '%ERR:%' and (select count(*) from private.email_outbox) = 3
      and exists (select 1 from private.email_outbox where status = 'delivered')
      and exists (select 1 from private.email_outbox where status = 'bounced')
      and (select count(*) from private.email_suppressions) = 1 and (select count(*) from private.email_unsubscribe_tokens) = 2
      and (select count(*) from private.email_provider_events) = 2
      and exists (select 1 from private.email_campaigns where id = camp and status = 'SCHEDULED')
      and exists (select 1 from private.email_preference_events e where e.user_id = u1 and e.source = 'UNSUBSCRIBE')
      and tok ~ '^[A-Za-z0-9_-]{43}$', out);
  insert into f8b values ('ce', ce), ('u1', u1), ('camp', camp), ('tok', tok), ('send3', send3),
    ('hashes', pg_temp.f8b_all('')::text), ('counts', pg_temp.f8b_counts('')),
    ('h_settings', pg_temp.f8b_hash('private.email_settings', array['processing_enabled', 'updated_at'])),
    ('h_rules', pg_temp.f8b_hash('private.email_rules', array['activated_at', 'updated_at'])),
    ('overview', pg_temp.f8s(ce, 'OVERVIEW')), ('consents', pg_temp.f8c(u1, 'READ')),
    ('data', pg_temp.f8b_data()), ('f6', pg_temp.f8b_f6());
end
$f8b$;
-- El ayudante f8_row devuelve el tipo de fila de la cola (dependencia que en producción no existe): se retira antes de revertir.
drop function pg_temp.f8_row(uuid);
${body(REV2)}
${body(REV)}
do $f8b_reverted$
declare ce uuid := pg_temp.f8b_v('ce')::uuid; u1 uuid := pg_temp.f8b_v('u1')::uuid; out text; s text; w text; h jsonb := pg_temp.f8b_v('hashes')::jsonb;
begin
  perform pg_temp.f0_record('B.2', 'Revertir con filas: las 15 tablas quedan archivadas e idénticas (mismas filas); ninguna activa; nada borrado',
    pg_temp.f8b_all('f8_archive_') = h and not exists (select 1 from jsonb_each_text(h) e where e.value like 'empty%' and e.key in ('email_outbox', 'email_rules', 'email_campaigns'))
      and to_regclass('private.email_outbox') is null and to_regclass('private.email_settings') is null,
    pg_temp.f8b_counts('f8_archive_') || ' / antes: ' || pg_temp.f8b_v('counts'));
  out := pg_temp.f0_as(ce, 'select public.genesis_email_studio(''OVERVIEW'', ''{}''::jsonb)::text');
  s := pg_temp.f0_as(u1, 'select public.genesis_email_consents(''READ'', ''{}''::jsonb)::text');
  w := pg_temp.f0_as_service('select public.genesis_email_worker(''SCAN'', ''{}''::jsonb)::text');
  perform pg_temp.f0_record('B.3', 'Revertir con filas: las RPC desaparecen (42883), sin disparador de reasignación, sin disparo ni trabajo de cron',
    out like 'ERR:42883%' and s like 'ERR:42883%' and w like 'ERR:42883%'
      and not exists (select 1 from pg_trigger where tgname = 'trg_genesis_email_coach_change')
      and to_regprocedure('private.genesis_email_tick()') is null and not exists (select 1 from cron.job where jobname = '${JOB}'),
    out || ' / ' || s || ' / ' || w);
  out := pg_temp.f0_as(ce, 'select count(*)::text from private.f8_archive_email_outbox');
  perform pg_temp.f0_record('B.4', 'El archivo no es accesible para clientes (42501): RLS activada y sin permisos para anon, authenticated ni service_role',
    out like 'ERR:42501%'
    and (select bool_and(relrowsecurity) from pg_class where relnamespace = 'private'::regnamespace and relname like 'f8\\_archive\\_%' and relkind = 'r')
    and (select count(*) from pg_class where relnamespace = 'private'::regnamespace and relname like 'f8\\_archive\\_%' and relkind = 'r') = ${TABLES.length}
    and not has_table_privilege('authenticated', 'private.f8_archive_email_outbox', 'SELECT')
    and not has_table_privilege('anon', 'private.f8_archive_email_unsubscribe_tokens', 'SELECT')
    and not has_table_privilege('service_role', 'private.f8_archive_email_token_keys', 'SELECT'), out);
  out := pg_temp.f0_as(u1, 'select public.genesis_email_preferences(''READ'', ''{}''::jsonb)::text');
  perform pg_temp.f0_record('B.5', 'Revertir no toca F6: preferencias y su historial idénticos (incluida la baja total) y su RPC responde',
    pg_temp.f8b_f6() = pg_temp.f8b_v('f6') and out like 'OK:%'
      and (substr(out, 4)::jsonb -> 'preferences' -> 'ARTICLES_OFFERS' ->> 'granted') = 'false', left(out, 300));
  perform pg_temp.f0_record('B.6', 'Revertir con filas: cuentas, perfiles, programas, insignias, preferencias de usuario, auditoría y horarios intactos',
    pg_temp.f8b_data() = pg_temp.f8b_v('data'));
end
$f8b_reverted$;
${body(MIG)}
${body(MIG2)}
do $f8b_reapplied$
declare ce uuid := pg_temp.f8b_v('ce')::uuid; u1 uuid := pg_temp.f8b_v('u1')::uuid; h jsonb := pg_temp.f8b_v('hashes')::jsonb;
  now_h jsonb := pg_temp.f8b_all(''); fp text; j jsonb; aud private.email_audit;
begin
  perform pg_temp.f0_record('B.7', 'Reaplicar recupera exactamente lo archivado (13 tablas idénticas; ajustes y reglas salvo interruptor y marca de agua) y no deja archivos',
    (now_h - 'email_settings' - 'email_rules' - 'email_audit') = (h - 'email_settings' - 'email_rules' - 'email_audit')
    and pg_temp.f8b_hash('private.email_settings', array['processing_enabled', 'updated_at']) = pg_temp.f8b_v('h_settings')
    and pg_temp.f8b_hash('private.email_rules', array['activated_at', 'updated_at']) = pg_temp.f8b_v('h_rules')
    and pg_temp.f8b_hash('private.email_audit', '{}', 'not (actor_role = ''SYSTEM'' and action = ''RESTORE'')') = h ->> 'email_audit'
    and not exists (select 1 from pg_class where relnamespace = 'private'::regnamespace and relname like 'f8\\_archive\\_%'),
    (select string_agg(e.key, ',') from jsonb_each_text(now_h) e where e.value is distinct from h ->> e.key));
  select * into aud from private.email_audit a where a.action = 'RESTORE' order by a.id desc limit 1;
  perform pg_temp.f0_record('B.8', 'Reaplicar: procesamiento APAGADO y en simulación, reglas con marca de agua nueva (auditado: RESTORE), disparo programado presente',
    (select not processing_enabled and delivery_mode = 'sandbox' from private.email_settings where id)
      and aud.id is not null and (aud.detail ->> 'rules_rewatermarked')::integer = 1 and (aud.detail ->> 'processing_enabled') = 'false'
      and exists (select 1 from cron.job where jobname = '${JOB}'), coalesce(to_jsonb(aud)::text, 'sin auditoría'));
  j := pg_temp.f8_unsub('DESCRIBE', pg_temp.f8b_v('tok'));
  perform pg_temp.f0_record('B.9', 'Misma clave de tokens: un enlace de baja emitido antes de revertir sigue siendo válido tras reaplicar',
    j ->> 'ok' = 'true' and j ->> 'purpose' = 'COACH_FOLLOW_UP', j::text);
  perform pg_temp.f0_record('B.10', 'Reaplicar: el Centro de mando del coach y los consentimientos del atleta responden igual que antes de revertir',
    pg_temp.f8b_norm(pg_temp.f8j(pg_temp.f8s(ce, 'OVERVIEW'))) = pg_temp.f8b_norm(pg_temp.f8j(pg_temp.f8b_v('overview')))
      and pg_temp.f8j(pg_temp.f8s(ce, 'OVERVIEW')) -> 'processing' ->> 'enabled' = 'false'
      and pg_temp.f8c(u1, 'READ') = pg_temp.f8b_v('consents'),
    left(pg_temp.f8s(ce, 'OVERVIEW'), 200) || ' / ' || left(pg_temp.f8b_v('overview'), 200));
  fp := (${FP.replace(/;\s*$/, '')});
  perform pg_temp.f0_record('B.11', 'Tras recuperar: el catálogo es idéntico al de una aplicación limpia (misma huella)',
    fp = '${appliedFingerprint.replace(/'/g, "''")}', fp);
  perform pg_temp.f0_record('B.12', 'Tras recuperar: F6 y el resto de los datos siguen intactos',
    pg_temp.f8b_data() = pg_temp.f8b_v('data') and pg_temp.f8b_f6() = pg_temp.f8b_v('f6'));
end
$f8b_reapplied$;
${EMIT}`;

let base = null;
let state = null;
try {
  console.log(`F8 · ciclo de migración en Docker ${F0_LAB.id}`);
  if (archives() !== 0) fail('hay tablas private.f8_archive_* en el laboratorio: revísalas antes de ciclar (no se borran automáticamente).');
  if (applied()) {
    if (rows() !== 0) fail('F8 está aplicada con reglas, campañas, cola, eventos o consentimientos: limpia antes los datos QA.');
    if (dispatchApplied()) {
      const r2 = run(REV2);
      if (r2.status !== 0) fail(`no se pudo revertir el disparo para partir de la base: ${r2.stderr.slice(0, 300)}`);
    }
    const r = run(REV);
    if (r.status !== 0) fail(`no se pudo partir de la base: ${r.stderr.slice(0, 300)}`);
  }
  base = fingerprint();
  const dataBase = data();
  const f6Base = f6();
  check('C.1', 'Base sin F8, sin archivos ni trabajo de cron; huellas de catálogo, datos y F6 tomadas',
    !applied() && !dispatchApplied() && archives() === 0 && jobs() === 0, `${applied()} ${dispatchApplied()} ${archives()} ${jobs()}`);

  let r = run(MIG);
  check('C.2', 'Aplicar la principal: correcta (aserciones internas), cambia el catálogo, no cambia datos ni F6 y nace apagada en simulación',
    r.status === 0 && fingerprint() !== base && data() === dataBase && f6() === f6Base && settings() === 'false/false/sandbox', r.stderr);
  r = run(MIG2);
  state = fingerprint();
  check('C.3', 'Aplicar el disparo: correcto, un trabajo de cron por minuto y procesamiento todavía apagado',
    r.status === 0 && jobs() === 1 && settings() === 'false/false/sandbox' && data() === dataBase, r.stderr);
  r = run(MIG);
  const r2 = run(MIG2);
  check('C.4', 'Aplicar otra vez: ambas se niegan (ALREADY_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F8_ALREADY_APPLIED/.test(r.stderr) && r2.status !== 0 && /GENESIS_F8_DISPATCH_ALREADY_APPLIED/.test(r2.stderr)
      && fingerprint() === state && jobs() === 1, `${r.stderr} ${r2.stderr}`);
  r = run(REV);
  check('C.5', 'Revertir la principal con el disparo instalado: se niega (REVERT_DISPATCH_FIRST) sin cambios',
    r.status !== 0 && /GENESIS_F8_REVERT_DISPATCH_FIRST/.test(r.stderr) && fingerprint() === state, r.stderr);
  r = run(REV2);
  const r3 = run(REV);
  check('C.6', 'Revertir sin filas (disparo y principal): huella EXACTA de la base, sin cron, sin archivos ni cambios de datos o de F6',
    r.status === 0 && r3.status === 0 && fingerprint() === base && jobs() === 0 && archives() === 0 && data() === dataBase
      && f6() === f6Base, `${r.stderr} ${r3.stderr}`);
  r = run(REV);
  const r4 = run(REV2);
  check('C.7', 'Revertir otra vez: ambas se niegan (NOT_APPLIED) sin cambios',
    r.status !== 0 && /GENESIS_F8_REVERT_NOT_APPLIED/.test(r.stderr) && r4.status !== 0 && /GENESIS_F8_DISPATCH_REVERT_NOT_APPLIED/.test(r4.stderr)
      && fingerprint() === base, `${r.stderr} ${r4.stderr}`);
  r = inTx('create table private.f8_archive_email_outbox (id uuid);', body(MIG));
  const r5 = run(MIG2);
  check('C.8', 'Archivo a medias: la principal se niega (ARCHIVE_INCOMPLETE); el disparo sin la principal también, sin cambios',
    r.status !== 0 && /GENESIS_F8_ARCHIVE_INCOMPLETE/.test(r.stderr) && r5.status !== 0 && /GENESIS_F8_DISPATCH_REQUIRES_F8/.test(r5.stderr)
      && fingerprint() === base && jobs() === 0, `${r.stderr} ${r5.stderr}`);
  r = run(MIG);
  const r6 = run(MIG2);
  check('C.9', 'Reaplicar: misma huella que la primera aplicación y un solo trabajo de cron',
    r.status === 0 && r6.status === 0 && fingerprint() === state && jobs() === 1, r.stderr || r6.stderr || fingerprint());

  const b = psqlLocal(scenarioB(state), { single: true, tuples: true });
  const emitted = extractResults(`${b.stdout}\n${b.stderr}`);
  if (!emitted) check('B.X', 'Escenario B ejecutado hasta el final', false, b.stderr.slice(0, 600));
  else for (const item of emitted) check(item.id, item.description, item.ok, item.detail);
  check('C.10', 'Tras el escenario B: huella igual a la aplicada, sin filas F8 ni archivos, apagada, datos y F6 sin cambios y sin cuentas f0-*',
    fingerprint() === state && rows() === 0 && archives() === 0 && settings() === 'false/false/sandbox' && jobs() === 1
      && data() === dataBase && f6() === f6Base && residue() === 0);
} finally {
  const failed = results.filter((item) => !item.ok).length;
  mkdirSync(resolve(REPO, '.lab/f8'), { recursive: true });
  writeFileSync(resolve(REPO, `.lab/f8/f8-migration-cycle${COPY ? '-copy' : ''}.json`), `${JSON.stringify({ at: new Date().toISOString(), lab: F0_LAB.id,
    base, applied: state, tables: TABLES, results }, null, 2)}\n`);
  console.log(`F8 · ciclo de migración: ${results.length - failed}/${results.length} comprobaciones correctas, ${failed} fallos.`);
  process.exitCode = failed ? 1 : 0;
}

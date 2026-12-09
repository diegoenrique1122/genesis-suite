// F7.5 · Reinicio administrativo de atletas de prueba: destinos admitidos (producción excluida), huella del alcance,
// cobertura de la cascada canónica del perfil frente al catálogo, orden de restauración compatible con las claves foráneas
// (MATCH SIMPLE), guardas del servidor en el SQL generado (cuentas protegidas, ejecución repetida, respaldo desfasado, daños
// colaterales, credenciales) y fidelidad numérica del respaldo. La ejecución real se ensaya en Docker
// (scripts/lab/f75-reset-rehearsal.mjs); aquí solo se prueban los generadores puros.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  AUDIT, ATHLETE_BUCKETS, FLAGGED, KEPT, LOCK_KEY, PROFILE_KEEP, PROFILE_TABLE, REFS, RESET_TABLES, RUN_ID_RE, TARGETS,
  USER_KEYED_DELETE_ORDER, accountLabel, assertTarget, assertUuids, backupSql, cascadeMismatch, checkSql, dollarQuote,
  inventorySql, jsonbObject, quoteIdent, resetSql, restoreOrderViolations, restoreSql, rowsObjectText, scopeFingerprint,
  storageOwnersSql, verifyBackupTableSql,
} from '../../tools/admin/athlete-reset-lib.mjs';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';

// Cierre de la cascada desde public.athletes_profile y aristas de clave foránea entre las tablas afectadas, tal como las
// devuelve el catálogo de revisión (f74 / historial 106; mismo catálogo que el laboratorio genesis-f7).
const CATALOG_CLOSURE = [
  'private.athlete_discipline_snapshots', 'private.athlete_goal_changes', 'private.coach_badge_awards', 'private.discipline_day_contexts',
  'private.discipline_day_events', 'private.discipline_training_schedules', 'private.meal_evidence_lifecycle', 'private.nutrition_meal_locks',
  'private.nutrition_proposals', 'private.nutrition_survey_answers', 'private.nutrition_survey_requests', 'private.nutrition_version_schedule',
  'private.pilot_nutrition_baselines', 'private.protocol_reassessment_requests', 'private.training_exercise_facts',
  'private.training_exercise_occurrences', 'private.training_volume_references', 'private.triage_decisions', 'private.triage_events',
  'private.womens_performance_checkins', 'private.womens_performance_clinical', 'private.womens_performance_legacy',
  'private.womens_performance_permissions', 'private.womens_performance_shares', 'public.athlete_daily_metrics', 'public.athlete_earned_badges',
  'public.athlete_nutrition_meal_items', 'public.athlete_nutrition_meals', 'public.athlete_nutrition_plan_versions', 'public.athlete_nutrition_plans',
  'public.athlete_photos', 'public.athlete_programs', 'public.athlete_schedules', 'public.athlete_training_sessions',
];
const edge = (child, parent, cols, match = 's') => ({ child, parent, cols, match });
const CATALOG_EDGES = [
  ...CATALOG_CLOSURE.filter((t) => !['private.nutrition_meal_locks', 'private.nutrition_version_schedule', 'private.pilot_nutrition_baselines',
    'private.training_exercise_facts', 'private.training_exercise_occurrences', 'public.athlete_nutrition_meal_items', 'public.athlete_nutrition_meals',
    'public.athlete_nutrition_plan_versions'].includes(t)).map((t) => edge(t, PROFILE_TABLE, ['athlete_id'])),
  edge('private.discipline_day_contexts', 'private.discipline_training_schedules', ['schedule_id']),
  edge('private.discipline_training_schedules', 'private.discipline_training_schedules', ['replaces']),
  edge('private.nutrition_meal_locks', 'public.athlete_nutrition_plan_versions', ['version_id']),
  edge('private.nutrition_proposals', 'public.athlete_nutrition_plan_versions', ['version_id']),
  edge('private.nutrition_version_schedule', 'public.athlete_nutrition_plan_versions', ['version_id', 'plan_id']),
  edge('private.pilot_nutrition_baselines', 'public.athlete_nutrition_plan_versions', ['version_id']),
  edge('private.training_exercise_facts', 'public.athlete_training_sessions', ['session_id']),
  edge('private.training_exercise_occurrences', 'public.athlete_training_sessions', ['session_id']),
  edge('public.athlete_nutrition_plans', 'public.athlete_nutrition_plan_versions', ['id', 'active_version_id']),
  edge('public.athlete_nutrition_meal_items', 'public.athlete_nutrition_meals', ['meal_id']),
  edge('public.athlete_nutrition_meals', 'public.athlete_nutrition_plan_versions', ['version_id']),
  edge('public.athlete_nutrition_plan_versions', 'public.athlete_nutrition_plans', ['plan_id']),
  edge('public.athlete_nutrition_plans', 'public.athlete_programs', ['program_id']),
  edge('public.athlete_training_sessions', 'public.athlete_programs', ['program_id']),
  edge('public.push_delivery_jobs', 'public.system_notifications', ['notification_id']),
];
const columnsFor = () => Object.fromEntries([PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)].map((t) => [t, ['id', 'user_id', 'created_at', 'athlete_id']]));
const rowsTextFor = () => Object.fromEntries([PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)].map((t) => [t, '[]']));

test('F7.5 destinos: solo Docker y revisión; producción y cualquier otro destino quedan fuera', () => {
  assert.deepEqual([...TARGETS], ['docker', 'review']);
  assert.equal(REFS.review, 'tmavvpogmyhecocmhrtz');
  assert.equal(REFS.production, 'kfcprkjhlcimdfcxputm');
  assert.doesNotThrow(() => assertTarget('docker'));
  assert.doesNotThrow(() => assertTarget('review'));
  for (const bad of ['production', 'prod', REFS.production, 'REVIEW', '', undefined]) {
    assert.throws(() => assertTarget(bad), /destino no admitido/);
  }
});

test('F7.5 la orden de producción se rechaza antes de conectar con nada (código 1)', () => {
  const tool = fileURLToPath(new URL('../../tools/admin/athlete-reset.mjs', import.meta.url));
  const env = { ...process.env };
  for (const v of ['GENESIS_REVIEW_ADMIN_KEY', 'GENESIS_LAB', 'SUPABASE_PROJECT_ID', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_URL', 'DATABASE_URL', 'SUPABASE_YES']) delete env[v];
  for (const target of ['production', REFS.production]) {
    const r = spawnSync(process.execPath, [tool, 'inventory', '--target', target, '--like', 'qa-%', '--out', '../no-usado'], { encoding: 'utf8', env });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /destino no admitido/);
    assert.equal(r.stdout, '');
  }
  const redirected = spawnSync(process.execPath, [tool, 'inventory', '--target', 'review'], { encoding: 'utf8', env: { ...env, SUPABASE_PROJECT_REF: REFS.production } });
  assert.equal(redirected.status, 1);
  assert.match(redirected.stderr, /SUPABASE_PROJECT_REF/);
});

test('F7.5 alcance explícito: UUID válidos sin repetir y huella independiente del orden', () => {
  assert.equal(scopeFingerprint([U1, U2, U3]), scopeFingerprint([U3, U1, U2]));
  assert.equal(scopeFingerprint([U1.toUpperCase(), U2]), scopeFingerprint([U2, U1]));
  assert.notEqual(scopeFingerprint([U1, U2]), scopeFingerprint([U1, U3]));
  assert.match(scopeFingerprint([U1]), /^[0-9a-f]{32}$/);
  assert.throws(() => assertUuids([]), /lista vacía/);
  assert.throws(() => assertUuids([U1, 'no-es-uuid']), /no es un UUID/);
  assert.throws(() => assertUuids([U1, U1.toUpperCase()]), /repetidos/);
  assert.throws(() => assertUuids([`${U1}'); drop table x; --`]), /no es un UUID/);
});

test('F7.5 identificador de corrida: prefijo f75-, minúsculas y longitud acotada', () => {
  for (const ok of ['f75-review-ee36', 'f75-docker-7cceac-a', 'f75-lote-1']) assert.match(ok, RUN_ID_RE);
  for (const bad of ['f75-', 'f75-ab', 'F75-review', 'f75-review ee36', "f75-x'; --", `f75-${'a'.repeat(60)}`, 'review-ee36']) {
    assert.doesNotMatch(bad, RUN_ID_RE);
  }
});

test('F7.5 cascada: RESET_TABLES cubre exactamente el cierre del catálogo y detecta tablas nuevas o retiradas', () => {
  assert.deepEqual(cascadeMismatch(CATALOG_CLOSURE), { missing: [], extra: [] });
  assert.deepEqual(cascadeMismatch([...CATALOG_CLOSURE, 'private.tabla_nueva']), { missing: ['private.tabla_nueva'], extra: [] });
  assert.deepEqual(cascadeMismatch(CATALOG_CLOSURE.filter((t) => t !== 'public.athlete_photos')), { missing: [], extra: ['public.athlete_photos'] });
  assert.equal(RESET_TABLES.filter((t) => t.cascade).length, 34);
  assert.equal(RESET_TABLES.length, 39);
  assert.equal(new Set(RESET_TABLES.map((t) => t.t)).size, RESET_TABLES.length);
  // Las filas del usuario que no cuelgan del perfil se borran explícitamente, hijos antes que padres.
  const userKeyed = RESET_TABLES.filter((t) => !t.cascade).map((t) => t.t).sort();
  assert.deepEqual([...USER_KEYED_DELETE_ORDER].sort(), userKeyed);
  assert.ok(USER_KEYED_DELETE_ORDER.indexOf('public.push_delivery_jobs') < USER_KEYED_DELETE_ORDER.indexOf('public.system_notifications'));
});

test('F7.5 orden de restauración: compatible con las claves del catálogo; MATCH SIMPLE basta con una columna diferida', () => {
  assert.deepEqual(restoreOrderViolations(CATALOG_EDGES), []);
  // Clave compuesta (id, active_version_id) → versiones: el plan va antes que sus versiones y basta con anular active_version_id.
  const plans = RESET_TABLES.find((t) => t.t === 'public.athlete_nutrition_plans');
  assert.deepEqual(plans.defer, ['active_version_id']);
  const composite = edge('public.athlete_nutrition_plans', 'public.athlete_nutrition_plan_versions', ['id', 'active_version_id']);
  assert.deepEqual(restoreOrderViolations([composite]), []);
  assert.equal(restoreOrderViolations([{ ...composite, match: 'f' }]).length, 1, 'con MATCH FULL habría que anular todas las columnas');
  // Autorreferencia diferida y una arista inversa sin diferir.
  assert.deepEqual(restoreOrderViolations([edge('private.discipline_training_schedules', 'private.discipline_training_schedules', ['replaces'])]), []);
  assert.equal(restoreOrderViolations([edge('public.athlete_programs', 'public.athlete_training_sessions', ['last_session_id'])]).length, 1);
  // Aristas hacia tablas ajenas al reinicio (coaches_profile, auth.users) no condicionan el orden.
  assert.deepEqual(restoreOrderViolations([edge('public.athlete_programs', 'public.coaches_profile', ['coach_id'])]), []);
});

test('F7.5 conservado y señalado: cuenta, rol, preferencias y auditoría se conservan; lo compartido se señala sin borrar', () => {
  const kept = KEPT.map((k) => k.t).join(' ');
  for (const t of ['auth.users', 'users_master', 'user_preferences', 'email_preferences', 'push_subscriptions', 'audit_logs', 'account_lifecycle_operations']) {
    assert.ok(kept.includes(t), t);
  }
  const touched = new Set(RESET_TABLES.map((t) => t.t));
  for (const t of ['public.users_master', 'public.coaches_profile', 'public.user_preferences', 'public.audit_logs', 'public.chat_messages',
    'public.community_messages', 'public.coach_athlete_invitations', 'public.push_subscriptions', 'private.email_preferences']) {
    assert.ok(!touched.has(t), `${t} no debe estar entre las tablas borradas`);
  }
  assert.deepEqual(FLAGGED.map((f) => f.key), ['chat_messages', 'community_messages', 'invitations', 'coach_notifications', 'coach_new_athlete_notices']);
  // Señalar es solo contar: ninguna consulta señalada modifica datos.
  for (const f of FLAGGED) assert.match(f.sql, /^select count\(\*\) from /, f.key);
  for (const f of FLAGGED) assert.doesNotMatch(f.sql, /\b(insert|update|delete|truncate)\b/i, f.key);
  assert.deepEqual([...PROFILE_KEEP], ['id', 'user_id', 'created_at']);
  assert.deepEqual([...ATHLETE_BUCKETS], ['athlete_evidence', 'progress_photos', 'evidencia']);
  for (const t of RESET_TABLES.filter((x) => x.shared)) assert.match(t.shared, /atleta/i, `${t.t}: el motivo compartido debe nombrar al atleta`);
});

test('F7.5 reinicio: el SQL generado lleva todas las guardas del servidor y rechaza alcance o corrida no válidos', () => {
  const scopeFp = scopeFingerprint([U1, U2]);
  const sql = resetSql({ runId: 'f75-review-prueba', uids: [U2, U1], scopeFp, expected: { a: 1 }, audit: { tool_commit: 'abc' } });
  assert.match(sql, /^set transaction isolation level repeatable read;/);
  assert.ok(sql.includes(`pg_advisory_xact_lock(${LOCK_KEY})`));
  assert.ok(sql.includes(`l.event_type = '${AUDIT.reset}'`) && sql.includes("'ALREADY_APPLIED'"), 'protección contra ejecuciones repetidas');
  assert.ok(sql.includes("raise exception 'F75_SCOPE_MISMATCH'"));
  assert.ok(sql.includes("raise exception 'F75_TARGET_NOT_RESETTABLE: %'"));
  assert.ok(sql.includes("m.role::text <> 'ATHLETE'") && sql.includes("m.account_status::text <> 'ACTIVE'"), 'solo atletas activos');
  assert.ok(sql.includes('exists (select 1 from public.coaches_profile cp where cp.user_id = u.id)'), 'excluye cualquier cuenta con perfil de coach');
  assert.ok(sql.includes("raise exception 'F75_DATA_CHANGED_SINCE_BACKUP: %'"));
  assert.ok(sql.includes("raise exception 'F75_NOT_FRESH: %'"));
  assert.ok(sql.includes("raise exception 'F75_COLLATERAL_CHANGE: %'"));
  assert.ok(sql.includes("raise exception 'F75_CREDENTIALS_CHANGED'"));
  assert.ok(sql.includes('delete from public.athletes_profile ap where ap.id = any(p_aids)'), 'cascada canónica del perfil');
  assert.ok(sql.includes('insert into public.athletes_profile (id, user_id, created_at)'), 'perfil pendiente con la misma identidad');
  assert.ok(sql.includes('delete from auth.sessions s where s.user_id = any(p_uids)'), 'sesiones revocadas');
  assert.ok(!/update\s+auth\.users/i.test(sql) && !/delete\s+from\s+auth\.users/i.test(sql), 'la cuenta Auth no se toca');
  assert.ok(!/delete\s+from\s+public\.users_master/i.test(sql) && !/update\s+public\.users_master/i.test(sql), 'el rol no se toca');
  assert.ok(sql.includes(', false)::text as result;'), 'sin fallo simulado por defecto');
  assert.ok(resetSql({ runId: 'f75-review-prueba', uids: [U1, U2], scopeFp, expected: {}, audit: {}, simulateFailure: true }).includes(', true)::text as result;'));
  // Cada tabla del usuario se borra con su selector antes del perfil.
  const profileDelete = sql.indexOf('delete from public.athletes_profile ap');
  for (const t of USER_KEYED_DELETE_ORDER) {
    const at = sql.indexOf(`delete from ${t} x where`);
    assert.ok(at > 0 && at < profileDelete, t);
  }
  assert.throws(() => resetSql({ runId: 'f75-review-prueba', uids: [U1, U2], scopeFp: scopeFingerprint([U1]), expected: {}, audit: {} }), /huella del alcance/);
  assert.throws(() => resetSql({ runId: 'review-prueba', uids: [U1], scopeFp: scopeFingerprint([U1]), expected: {}, audit: {} }), /id de corrida/);
  assert.throws(() => resetSql({ runId: 'f75-review-prueba', uids: [U1, 'x'], scopeFp: 'x', expected: {}, audit: {} }), /no es un UUID/);
});

test('F7.5 el respaldo incrustado en el SQL no puede cerrar la cita en dólares', () => {
  const hostile = 'texto con $f75$ y $f75_1$ dentro';
  const quoted = dollarQuote(hostile);
  assert.ok(quoted.startsWith('$f75_2$') && quoted.endsWith('$f75_2$'));
  assert.equal(quoted.slice(7, -7), hostile);
  const sql = resetSql({ runId: 'f75-review-prueba', uids: [U1], scopeFp: scopeFingerprint([U1]), expected: { note: hostile }, audit: {} });
  assert.ok(sql.includes(JSON.stringify({ note: hostile })));
});

test('F7.5 restauración: disparadores de negocio desactivados y reactivados en las 40 tablas, columnas diferidas y comprobaciones', () => {
  const sql = restoreSql({ runId: 'f75-review-restore', uids: [U1], rowsText: rowsObjectText(rowsTextFor()), expected: {}, columns: columnsFor(), audit: {} });
  const all = [PROFILE_TABLE, ...RESET_TABLES.map((t) => t.t)];
  assert.equal(all.length, 40);
  for (const t of all) {
    assert.ok(sql.includes(`alter table ${t} disable trigger user;`), `desactiva ${t}`);
    assert.ok(sql.includes(`alter table ${t} enable trigger user;`), `reactiva ${t}`);
  }
  assert.ok(!/disable trigger all/i.test(sql), 'las claves foráneas siguen activas');
  assert.ok(sql.indexOf('enable trigger user') > sql.lastIndexOf('jsonb_populate_recordset(null::'), 'se reactivan después de insertar');
  assert.ok(sql.includes("raise exception 'F75_TRIGGERS_LEFT_DISABLED: %'"));
  assert.ok(sql.includes("raise exception 'F75_RESTORE_NEEDS_FRESH_STATE: %'"));
  assert.ok(sql.includes("raise exception 'F75_RESTORE_FINGERPRINT_MISMATCH: %'"));
  assert.ok(sql.includes("raise exception 'F75_PROFILE_IDENTITY_MISMATCH'"));
  assert.ok(sql.includes("raise exception 'F75_TARGET_NOT_RESTORABLE'"));
  assert.ok(sql.includes(`l.event_type = '${AUDIT.restore}'`) && sql.includes("'ALREADY_APPLIED'"));
  // Las columnas diferidas se insertan a NULL y se rellenan al final.
  assert.match(sql, /update public\.athlete_nutrition_plans x set active_version_id = r\.active_version_id/);
  assert.match(sql, /update private\.discipline_training_schedules x set replaces = r\.replaces/);
  const missing = columnsFor();
  delete missing['private.triage_events'];
  assert.throws(() => restoreSql({ runId: 'f75-review-restore', uids: [U1], rowsText: '{}', expected: {}, columns: missing, audit: {} }), /faltan las columnas de private\.triage_events/);
});

test('F7.5 respaldo: las filas viajan como texto y conservan la forma exacta de los números («70.0»)', () => {
  const rows = rowsTextFor();
  rows['public.athlete_daily_metrics'] = '[{"id":"a","weight":70.0,"bf":12.50}]';
  const text = rowsObjectText(rows);
  assert.ok(text.includes('"public.athlete_daily_metrics":[{"id":"a","weight":70.0,"bf":12.50}]'));
  assert.ok(text.startsWith(`{"${PROFILE_TABLE}":[]`));
  const incomplete = rowsTextFor();
  delete incomplete['private.coach_badge_awards'];
  assert.throws(() => rowsObjectText(incomplete), /faltan las filas de private\.coach_badge_awards/);
  const sql = backupSql([U1]);
  assert.ok(sql.includes("::text from public.athlete_daily_metrics x where"), 'cada tabla se serializa a texto en el servidor');
  assert.ok(sql.includes("'credentials', pg_temp.f75_cred(p_uids)"));
  assert.throws(() => verifyBackupTableSql('public.users_master', '[]', [U1]), /tabla no prevista/);
});

/** Cada aparición de encrypted_password debe estar dentro de una llamada a md5( … ) (se ignoran cadenas y comentarios). */
function passwordOnlyInsideMd5(sql) {
  const stack = [];
  let count = 0;
  let outside = 0;
  for (let i = 0; i < sql.length; i += 1) {
    if (sql[i] === "'") { i = sql.indexOf("'", i + 1); continue; }
    if (sql.startsWith('--', i)) { i = sql.indexOf('\n', i); if (i < 0) break; continue; }
    if (sql[i] === '(') { stack.push((/([a-z_0-9]+)\s*$/i.exec(sql.slice(Math.max(0, i - 40), i))?.[1] ?? '').toLowerCase()); continue; }
    if (sql[i] === ')') { stack.pop(); continue; }
    if (sql.startsWith('encrypted_password', i)) { count += 1; if (!stack.includes('md5')) outside += 1; }
  }
  return { count, outside };
}

test('F7.5 credenciales y huellas: el hash de la contraseña solo entra en un md5 (nunca sale del servidor)', () => {
  const U = [U1, U2];
  for (const [name, sql] of [['check', checkSql(U)], ['backup', backupSql(U)],
    ['reset', resetSql({ runId: 'f75-review-prueba', uids: U, scopeFp: scopeFingerprint(U), expected: {}, audit: {} })]]) {
    const { count, outside } = passwordOnlyInsideMd5(sql);
    assert.ok(count > 0, `${name}: las credenciales se comparan`);
    assert.equal(outside, 0, `${name}: encrypted_password fuera de md5`);
  }
  assert.deepEqual(passwordOnlyInsideMd5('select u.encrypted_password from auth.users u -- md5(\n'), { count: 1, outside: 1 });
});

test('F7.5 inventario: solo patrones LIKE acotados; etiquetas imprimibles sin correos reales', () => {
  assert.doesNotThrow(() => inventorySql(['qa-recorrido-%@example.com', 'f0-%']));
  for (const bad of [[], ['qa-atleta@example.com'], ["qa-%' or 1=1 --"], ['QA-%'], ['qa %']]) assert.throws(() => inventorySql(bad));
  const sql = inventorySql(['qa-%']);
  assert.ok(sql.includes("when role is distinct from 'ATHLETE' then 'rol '"));
  assert.ok(sql.includes("when has_coach_profile then 'tiene perfil de coach'"));
  assert.ok(!/\b(update|delete|insert)\b/i.test(sql.replace(/'[^']*'/g, '')), 'el inventario es de solo lectura');
  assert.equal(accountLabel('qa-recorrido-atleta-1@example.com', U1), 'qa-recorrido-atleta-1');
  assert.equal(accountLabel('f0-a1@example.test', U1), 'f0-a1');
  const real = accountLabel('persona.real@dominio-real.invalid', U1);
  assert.match(real, /^cuenta-[0-9a-f]{8}$/);
  assert.ok(!real.includes('persona'));
});

test('F7.5 utilidades SQL: objetos jsonb por bloques (<100 argumentos) e identificadores citados', () => {
  const pairs = Array.from({ length: 95 }, (_, i) => `'k${i}', ${i}`);
  const sql = jsonbObject(pairs);
  const blocks = sql.match(/jsonb_build_object\(/g);
  assert.equal(blocks.length, 3);
  for (const block of sql.split('jsonb_build_object(').slice(1)) assert.ok(block.split(/,\s*\n/).length <= 40);
  assert.equal(jsonbObject([]), "'{}'::jsonb");
  assert.equal(quoteIdent('athlete_id'), 'athlete_id');
  assert.equal(quoteIdent('Weird"Name'), '"Weird""Name"');
  assert.equal(storageOwnersSql([]).includes("'updated', 0"), true);
  const owners = storageOwnersSql([{ bucket: 'athlete_evidence', name: `${U1}/front.jpg`, owner: U1, owner_id: U1, user_metadata: { a: "o'k" }, created_at: '2026-12-09T00:00:00Z' }]);
  assert.ok(owners.includes("'athlete_evidence'") && owners.includes('$f75$'));
});

// F6.4 · Piezas puras de la interfaz de F6: «Mi ruta», guía clínica, estado de la evidencia de comidas, preferencias de correo,
// eventos y vista de métricas del piloto, y ZIP verificado de alta y progreso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLINICAL_FIELDS, clinicalArgs, clinicalChoice, clinicalValue, newClientRequestId, womensRouteView } from '../../src/utils/womensRoute.js';
import { buildWomensPerformanceCoachDraft, buildWomensPerformanceGuidance } from '../../src/utils/womensPerformanceGuidance.js';
import { mealEvidenceLabel, normalizeMealEvidence } from '../../src/utils/mealEvidence.js';
import {
  EMAIL_TEXT_VERSION, applySignupEmailChoiceWith as applySignupEmailChoice, preferenceChanges, signupChanges, signupEmailMetadata,
} from '../../src/utils/emailPreferences.js';
import { createActiveTimer, pilotMetricArgs, sendPilotMetric } from '../../src/utils/pilotMetricEvents.js';
const recordPilotMetric = (kind, values, client) => sendPilotMetric(client, kind, values);
import { formatBytes, pilotMetricRows, pilotMetricsCsv } from '../../src/utils/pilotMetrics.js';
import { buildStoreZip, crc32, isSafeZipName, verifyStoreZip } from '../../src/utils/zipStore.js';
import { buildProgressZip, progressZipEntries } from '../../src/utils/progressZip.js';

const A = '11111111-1111-4111-8111-111111111111';

// ------------------------------------------------------------------------------------------------ «Mi ruta»
test('Mi ruta: versiones vigentes; lo que falta queda sin informar (null), nunca se deduce', () => {
  const full = womensRouteView({
    available: true, localDate: '2026-12-05', goal: 'FAT_LOSS', week: 3, weeks: 4,
    block: { programId: 'p1', serviceFocus: 'BOTH', packageTier: 'ELITE', startsOn: '2026-11-17', endsOn: '2026-12-15' },
    today: { dayType: 'TRAINING', dayTypeSource: 'SCHEDULE', trainingSessions: 1, energy: 4, recovery: null,
      nutrition: { state: 'PLANNED', versionId: 'v1', versionNumber: 2, versionTitle: ' Semana base ', meals: 5 } },
    guard: { professionalReview: false },
  });
  assert.equal(full.goal, 'FAT_LOSS');
  assert.equal(full.week, 3);
  assert.deepEqual(full.today.nutrition, { state: 'PLANNED', versionNumber: 2, versionTitle: 'Semana base', meals: 5 });
  assert.equal(full.today.dayType, 'TRAINING');
  assert.equal(full.today.recovery, null);

  const sparse = womensRouteView({ available: true, goal: null, week: null, weeks: null, block: null,
    today: { dayType: 'TRAINING', dayTypeSource: 'ATHLETE_DECLARED', nutrition: null, trainingSessions: 0, energy: 9 } });
  assert.equal(sparse.goal, null, 'objetivo ambiguo (Recomposición heredada) → sin informar');
  assert.equal(sparse.week, null);
  assert.equal(sparse.block, null);
  assert.equal(sparse.today.dayType, null, 'solo el calendario del coach fija el tipo de día');
  assert.equal(sparse.today.nutrition, null);
  assert.equal(sparse.today.energy, null, 'fuera de 1–5 no se muestra');
  assert.equal(womensRouteView({ available: true, week: 5, weeks: 4 }).week, null, 'semana fuera del bloque: sin informar');
  assert.deepEqual(womensRouteView({ available: true, today: { nutrition: { state: 'VERSION_EXPIRED' } } }).today.nutrition, { state: 'NO_PLAN' });
  assert.deepEqual(womensRouteView(null), { available: false });
  assert.deepEqual(womensRouteView({ available: false }), { available: false });
});

test('Mi ruta: no lee ni muestra datos del ciclo (sin ciclo, irregular, anticoncepción o menopausia dan la misma ruta)', () => {
  const base = { available: true, goal: 'MAINTENANCE', today: { dayType: 'REST', dayTypeSource: 'SCHEDULE' } };
  const withCycle = { ...base, cycleDay: 12, lastPeriod: '2026-11-20', phase: 'LUTEAL', ovulation: '2026-12-01' };
  assert.deepEqual(womensRouteView(withCycle), womensRouteView(base));
  assert.ok(!JSON.stringify(womensRouteView(withCycle)).match(/cycle|period|phase|ovulation|fertil|hormon/i));
});

test('Declaración clínica: tres estados; «sin indicar» es null, nunca «no»', () => {
  assert.deepEqual(CLINICAL_FIELDS, ['pregnancy', 'postpartum', 'otherCondition', 'unexpectedAbsence']);
  assert.equal(clinicalChoice(null), '');
  assert.equal(clinicalChoice(undefined), '');
  assert.equal(clinicalChoice(false), 'NO');
  assert.equal(clinicalValue(''), null);
  assert.deepEqual(clinicalArgs({ pregnancy: 'YES', postpartum: '', otherCondition: 'NO' }),
    { p_pregnancy: true, p_postpartum: null, p_other_condition: false, p_unexpected_absence: null });
});

test('Identificador de envío: UUID v4 válido también sin randomUUID', () => {
  const fallback = newClientRequestId({ getRandomValues: (bytes) => bytes.fill(7) });
  assert.match(fallback, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(newClientRequestId(), /^[0-9a-f-]{36}$/);
});

test('Guarda clínica: revisión profesional y ninguna sugerencia de intensificar', () => {
  const insight = { averageEnergy: 4, averageRecovery: 4, symptomDays: 0, observedDays: 10 };
  for (const focus of ['TRAINING', 'NUTRITION', 'RECOVERY']) {
    const g = buildWomensPerformanceGuidance(insight, focus, { professionalReview: true });
    assert.equal(g.status, 'PROFESSIONAL_REVIEW');
    assert.equal(g.focus, focus);
    assert.ok(g.summary.includes('No se proponen aumentos de déficit ni de exigencia.'));
    assert.ok(!g.actions.join(' ').match(/aument|progres|intensific|déficit|carga|series|calor|macro|suplement/i), 'ninguna acción propone cambiar cargas, déficit o suplementos');
  }
  assert.equal(buildWomensPerformanceGuidance(insight, 'TRAINING').status, 'STABLE', 'sin guarda, igual que antes');
  const draft = buildWomensPerformanceCoachDraft(buildWomensPerformanceGuidance({}, 'NUTRITION', { professionalReview: true }), { summaryShared: false });
  assert.equal(draft[0], 'Hola. Revisé tu consulta.', 'sin resumen compartido no se afirma haberlo revisado');
});

// ------------------------------------------------------------------------------------------------ evidencia de comidas
test('Evidencia de comidas: estados conocidos; archivada o desconocida nunca se pinta como imagen', () => {
  const p1 = `${A}/daily_meals/2026-12-05/desayuno_x.webp`;
  const p2 = `${A}/daily_meals/meal_1_y.webp`;
  const p3 = `${A}/daily_meals/2026-12-04/cena_z.webp`;
  const out = normalizeMealEvidence({ [p1]: { state: 'ARCHIVED_REVIEWED', archivedAt: 't' }, [p2]: { state: 'ACTIVE', reviewedAt: null }, [p3]: { state: 'WEIRD' } }, [p1, p2, p3]);
  assert.equal(out[p1].state, 'ARCHIVED_REVIEWED');
  assert.equal(out[p2].state, 'ACTIVE');
  assert.equal(out[p3].state, 'UNAVAILABLE');
  assert.equal(mealEvidenceLabel('ARCHIVED_REVIEWED'), 'Evidencia revisada y archivada');
  assert.equal(mealEvidenceLabel('ARCHIVED_EXPIRED'), 'Foto vencida y archivada');
  assert.equal(mealEvidenceLabel('UNAVAILABLE'), 'Foto no disponible');
  assert.equal(mealEvidenceLabel('ACTIVE'), null);
});

// ------------------------------------------------------------------------------------------------ correo
test('Correo: el alta solo lleva lo marcado (sin marcar por defecto), con versión e idioma; B2B sin seguimiento del coach', () => {
  assert.deepEqual(signupEmailMetadata({ audience: 'B2B2C', locale: 'en' }),
    { genesis_email_signup: { v: EMAIL_TEXT_VERSION, locale: 'en', articlesOffers: false, coachFollowUp: false } });
  assert.deepEqual(signupEmailMetadata({ audience: 'B2B', articlesOffers: true, coachFollowUp: true, locale: 'es' }),
    { genesis_email_signup: { v: EMAIL_TEXT_VERSION, locale: 'es', articlesOffers: true } });
  const meta = signupEmailMetadata({ audience: 'B2B2C', coachFollowUp: true, locale: 'es' });
  assert.deepEqual(signupChanges(meta, 'B2B2C'), { locale: 'es', changes: [{ category: 'COACH_FOLLOW_UP', granted: true }, { category: 'ARTICLES_OFFERS', granted: false }] });
  assert.deepEqual(signupChanges(meta, 'B2B'), { locale: 'es', changes: [{ category: 'ARTICLES_OFFERS', granted: false }] });
  assert.equal(signupChanges({ genesis_email_signup: { v: 'otra-version', articlesOffers: true } }, 'B2B'), null);
});

test('Correo: solo se envían cambios reales', () => {
  const saved = { OPERATIONAL: { granted: true }, ARTICLES_OFFERS: { granted: false } };
  assert.deepEqual(preferenceChanges(saved, { OPERATIONAL: true, ARTICLES_OFFERS: true }, 'B2B'), [{ category: 'ARTICLES_OFFERS', granted: true }]);
  assert.deepEqual(preferenceChanges(saved, { COACH_FOLLOW_UP: true }, 'B2B'), [], 'categoría ajena a B2B ignorada');
});

function fakeEmailClient({ preferences = {}, audience = 'B2B2C', readError = null } = {}) {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (readError && args.p_action === 'READ') return { data: null, error: { message: readError } };
      return { data: { audience, preferences }, error: null };
    },
    auth: { updateUser: async (payload) => { calls.push({ name: 'updateUser', payload }); return { data: {}, error: null }; } },
  };
}

test('Correo: la elección del alta se registra con origen SIGNUP, no pisa lo decidido en Ajustes y se retira de los metadatos', async () => {
  const session = { user: { user_metadata: signupEmailMetadata({ audience: 'B2B2C', coachFollowUp: true, articlesOffers: true, locale: 'en' }) } };
  const client = fakeEmailClient({ preferences: { ARTICLES_OFFERS: { granted: false, explicit: true } } });
  assert.equal(await applySignupEmailChoice(session, client), 'APPLIED');
  const set = client.calls.find((c) => c.args?.p_action === 'SET');
  assert.equal(set.args.p_payload.source, 'SIGNUP');
  assert.equal(set.args.p_payload.locale, 'en');
  assert.equal(set.args.p_payload.text_version, EMAIL_TEXT_VERSION);
  assert.deepEqual(set.args.p_payload.changes, [{ category: 'COACH_FOLLOW_UP', granted: true }]);
  assert.deepEqual(client.calls.at(-1), { name: 'updateUser', payload: { data: { genesis_email_signup: null } } });
  assert.equal(await applySignupEmailChoice({ user: { user_metadata: {} } }, client), 'NONE');
  const failing = fakeEmailClient({ readError: 'network' });
  assert.equal(await applySignupEmailChoice(session, failing), 'RETRY');
  assert.ok(!failing.calls.some((c) => c.name === 'updateUser'), 'si falla se reintenta: no se borra la elección');
  const admin = fakeEmailClient({ readError: 'GENESIS_EMAIL_PREFERENCES_NOT_APPLICABLE' });
  assert.equal(await applySignupEmailChoice(session, admin), 'NOT_APPLICABLE');
});

// ------------------------------------------------------------------------------------------------ métricas
test('Eventos del piloto: solo tipo, duración, código o recuento válidos; nunca bloquean', async () => {
  assert.deepEqual(pilotMetricArgs('DISCIPLINE_SAVE', { durationMs: 1234.6 }), { p_kind: 'DISCIPLINE_SAVE', p_duration_ms: 1235, p_code: null, p_count: null });
  assert.equal(pilotMetricArgs('DISCIPLINE_SAVE', {}), null);
  assert.equal(pilotMetricArgs('PERMISSION_ERROR', { code: 'bad code' }), null);
  assert.deepEqual(pilotMetricArgs('PERMISSION_ERROR', { code: 'DISCIPLINE_ACCESS_DENIED', durationMs: 5 }).p_duration_ms, null);
  assert.equal(pilotMetricArgs('TRIAGE_VIEW', { count: -1 }), null);
  assert.equal(pilotMetricArgs('DIARY_TEXT', { code: 'X' }), null);
  assert.equal(pilotMetricArgs('NUTRITION_EDITOR_ACTIVE', { durationMs: 999999999 }).p_duration_ms, 86400000);
  let calls = 0;
  const rejecting = { rpc: () => { calls += 1; return Promise.reject(new Error('offline')); } };
  assert.equal(recordPilotMetric('TRIAGE_VIEW', { count: 3 }, rejecting), undefined);
  const throwing = { rpc: () => { throw new Error('sync'); } };
  assert.doesNotThrow(() => recordPilotMetric('TRIAGE_VIEW', { count: 3 }, throwing));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
});

test('Tiempo activo: solo cuenta con la pestaña visible', () => {
  let now = 0;
  const listeners = {};
  const doc = { visibilityState: 'visible', addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener: () => {} };
  const timer = createActiveTimer(doc, () => now);
  now = 1000;
  doc.visibilityState = 'hidden'; listeners.visibilitychange();
  now = 61000;
  doc.visibilityState = 'visible'; listeners.visibilitychange();
  now = 63000;
  assert.equal(timer.stop(), 3000);
});

test('Vista de métricas: «Sin datos» sin muestras o sin denominador; proyección rotulada; CSV de agregados', () => {
  const empty = pilotMetricRows({ nutritionPrep: { elapsed: { n: 0 }, active: { n: 0 } }, nutritionEdits: { mealsTotal: 0 },
    triageActions: { cardDays: 0, reviewed: 3 }, disciplineSave: { n: 0 }, permissionErrors: {}, usage: { activeAthletes: 0, databaseBytes: 100, storageBytes: 0 } });
  for (const id of ['prep_elapsed_median', 'prep_active_median', 'edits_meals', 'triage_action_rate', 'discipline_median', 'permission_errors', 'usage_per_athlete', 'projection_105', 'projection_149']) {
    assert.equal(empty.find((r) => r.id === id).value, null, id);
  }
  const rows = pilotMetricRows({ from: '2026-11-06', to: '2026-12-05', measuredAt: '2026-12-05T10:00:00Z',
    nutritionPrep: { elapsed: { n: 4, medianHours: 20.5, p90Hours: 40 }, active: { n: 3, medianMinutes: 12.5 } },
    nutritionEdits: { mealsTotal: 20, mealsEdited: 5, itemsTotal: 80, itemsEdited: 8 },
    triageActions: { cardDays: 40, reviewed: 6, infoRequested: 2, dismissed: 1, snoozed: 1 },
    disciplineSave: { n: 10, medianSeconds: 30, p90Seconds: 75 }, permissionErrors: { DISCIPLINE_ACCESS_DENIED: 2 },
    usage: { databaseBytes: 10 * 1024 * 1024, storageBytes: 30 * 1024 * 1024, activeAthletes: 20 } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.edits_meals.value, 25);
  assert.equal(by.edits_items.value, 10);
  assert.equal(by.triage_action_rate.value, 25);
  assert.equal(by.triage_action_rate.note, 'Tasa de acción, no de precisión.');
  assert.equal(by.permission_error_DISCIPLINE_ACCESS_DENIED.value, 2);
  assert.equal(by.usage_per_athlete.value, 2097152);
  assert.equal(by.projection_105.value, 2097152 * 105);
  assert.equal(by.projection_105.group, 'Proyección lineal (no observada)');
  assert.equal(formatBytes(2097152, 'en'), '2 MB');
  const csv = pilotMetricsCsv({ from: '2026-11-06', to: '2026-12-05', measuredAt: 'm' }, empty).split('\n');
  assert.equal(csv[0], 'metric,group,label,value,unit,n,status,from,to,measured_at');
  assert.ok(csv.some((line) => line.startsWith('triage_action_rate,') && line.includes(',SIN_DATOS,')));
});

// ------------------------------------------------------------------------------------------------ ZIP
test('ZIP STORE: CRC-32 estándar, construcción, verificación completa y detección de daños', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const a = new Uint8Array([1, 2, 3, 4, 5]);
  const b = new TextEncoder().encode('ñandú — UTF-8');
  const zip = buildStoreZip([{ name: 'alta/frente.webp', bytes: a }, { name: 'progreso/semana-03/perfil.jpg', bytes: b }]);
  const ok = verifyStoreZip(zip, [{ name: 'alta/frente.webp', size: 5, crc: crc32(a) }, { name: 'progreso/semana-03/perfil.jpg', size: b.length }]);
  assert.equal(ok.ok, true);
  assert.equal(ok.entries.length, 2);
  const flipped = zip.slice(); flipped[31 + 'alta/frente.webp'.length] ^= 0xff;
  assert.equal(verifyStoreZip(flipped).error, 'ZIP_CRC_MISMATCH');
  assert.equal(verifyStoreZip(zip.slice(0, zip.length - 5)).ok, false);
  assert.equal(verifyStoreZip(zip, [{ name: 'alta/frente.webp', size: 5 }]).error, 'ZIP_CONTENT_MISMATCH');
  for (const bad of ['../x', '/abs', 'a//b', 'a\\b', '', 'x/./y']) assert.equal(isSafeZipName(bad), false, bad);
  assert.throws(() => buildStoreZip([{ name: 'a', bytes: a }, { name: 'a', bytes: a }]), /ZIP_ENTRY_INVALID/);
  assert.throws(() => buildStoreZip([]), /ZIP_ENTRIES_INVALID/);
});

test('ZIP de progreso: alta separada del progreso, nunca comidas, fotos que faltan listadas y ZIP verificado', async () => {
  const sets = [
    { week_number: 3, front_path: `${A}/week_3/f.webp`, side_path: null, back_path: `${A}/week_3/b.jpeg`, uploaded_at: '2026-12-01T10:00:00Z' },
    { week_number: 0, front_path: `${A}/week_0/front.webp`, side_path: `${A}/daily_meals/2026-12-01/x.webp` },
    { week_number: 3, front_path: `${A}/week_3/f2.webp` },
  ];
  const entries = progressZipEntries(sets);
  assert.deepEqual(entries.map((e) => e.name), ['alta/frente.webp', 'progreso/semana-03/frente.webp', 'progreso/semana-03/espalda.jpg', 'progreso/semana-03/frente-2.webp']);
  const fetched = [];
  const fetchBytes = async (path) => {
    fetched.push(path);
    if (path.endsWith('b.jpeg')) throw new Error('404');
    return new TextEncoder().encode(`bytes:${path}`);
  };
  const result = await buildProgressZip({ photoSets: sets, fetchBytes, now: new Date('2026-12-05T12:00:00Z') });
  assert.equal(result.included, 3);
  assert.equal(result.missing, 1);
  assert.ok(!fetched.some((p) => p.includes('daily_meals')));
  const check = verifyStoreZip(result.zip);
  assert.equal(check.ok, true);
  assert.deepEqual(check.entries.map((e) => e.name), ['alta/frente.webp', 'progreso/semana-03/frente.webp', 'progreso/semana-03/frente-2.webp', 'LEEME-README.txt']);
  const text = new TextDecoder().decode(result.zip);
  assert.ok(text.includes('no autoriza ni provoca ningún borrado'));
  assert.ok(text.includes('progreso/semana-03/espalda.jpg'), 'la foto que faltó queda listada como no disponible');
  await assert.rejects(buildProgressZip({ photoSets: [], fetchBytes }), /PROGRESS_ZIP_EMPTY/);
  await assert.rejects(buildProgressZip({ photoSets: sets, fetchBytes: async () => { throw new Error('x'); } }), /PROGRESS_ZIP_NOTHING_AVAILABLE/);
});

// ------------------------------------------------------------------------------------------------ inglés de los textos dinámicos
test('Textos dinámicos de F6 con traducción al inglés (el verificador estático solo ve literales)', async () => {
  const { EN_INTERFACE } = await import('../../src/i18n/interfaceCatalog.js');
  const { uiText } = await import('../../src/i18n/interfaceText.js');
  const rows = pilotMetricRows({ permissionErrors: {}, usage: { activeAthletes: 1, databaseBytes: 1, storageBytes: 1 } });
  const dynamic = new Set([
    ...rows.flatMap((row) => [row.group, row.label, row.note].filter(Boolean)),
    ...['ARCHIVED_REVIEWED', 'ARCHIVED_EXPIRED', 'UNAVAILABLE'].map(mealEvidenceLabel),
  ]);
  const guard = buildWomensPerformanceGuidance({}, 'TRAINING', { professionalReview: true });
  for (const text of [guard.title, guard.summary, ...guard.actions]) dynamic.add(text);
  for (const shared of [true, false]) for (const part of buildWomensPerformanceCoachDraft(guard, { summaryShared: shared })) dynamic.add(part);
  const missing = [...dynamic].filter((text) => !Object.hasOwn(EN_INTERFACE, text.replace(/\s+/g, ' ').trim()));
  assert.deepEqual(missing, []);
  assert.equal(uiText('Con 149 atletas activos', 'en'), 'With 149 active athletes');
});

// F7.6 · Interfaz de los borradores automáticos: textos y cálculos puros (programDrafts.js), tarjeta PROGRAM_DRAFT de «Hoy»
// (un botón por servicio con la ruta exacta), tablero de flujo, cliente del RPC del coach (errores, notas, nunca lanza),
// preparación tras una revisión (servidor o navegador según el interruptor) y aviso de zona del atleta (una vez por zona).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRAFT_SERVICES, DRAFT_STATES, DRAFT_TONE, clarificationPrefill, describeDraftService, draftLink, draftReasonLabel, draftStateLabel,
  isOpenDraftState, jsonbTextBytes, missingFieldLabel, nutritionWeekSummary, planIssueText, routineChanges, trainingExplanation,
  trainingInputsUsed, trainingPlanIssue, trainingWeek, weekdayName,
} from '../../src/utils/programDrafts.js';
import { buildTrainingDraft } from '../../src/utils/trainingDraftEngine.js';
import { describeTriageCard, programDraftServices } from '../../src/utils/coachTriage.js';
import { flowColumnForCard } from '../../src/utils/flowBoard.js';
import { versionToDraftForm } from '../../src/services/nutritionPlanService.js';
import {
  createProgramDraftsService, describeProgramDraftsError, prepareProposalAfterRevision, programDraftsErrorCode, reportDeviceTimeZone,
  resetTimeZoneReportForTests,
} from '../../src/services/programDraftsService.js';

const ATH = '11111111-1111-4111-8111-111111111111';
const USR = '22222222-2222-4222-8222-222222222222';
const REF_N = '33333333-3333-4333-8333-333333333333';
const REF_T = '44444444-4444-4444-8444-444444444444';
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ------------------------------------------------------------------------------------------------ estados y textos
test('estado por servicio: textos ES/EN, «Faltan datos» no repite el motivo, faltantes sin duplicar y ref solo si es UUID', () => {
  assert.deepEqual(DRAFT_SERVICES, ['NUTRITION', 'TRAINING']);
  for (const state of DRAFT_STATES) {
    assert.ok(DRAFT_TONE[state], `tono para ${state}`);
    assert.notEqual(draftStateLabel(state, 'es'), state);
    assert.notEqual(draftStateLabel(state, 'en'), state);
  }
  assert.deepEqual(DRAFT_STATES.filter(isOpenDraftState), ['PREPARING', 'READY', 'MISSING_DATA', 'REVIEW_REQUIRED']);

  const missing = describeDraftService({ service: 'NUTRITION', state: 'MISSING_DATA', reason: 'TIME_ZONE', missing: ['timeZone', 'timeZone', 'age', 7], ref: REF_N });
  assert.equal(missing.reason, null);
  assert.deepEqual(missing.missing, ['timeZone', 'age']);
  assert.equal(missing.text, 'Nutrición: Faltan datos · falta zona horaria del atleta y edad');
  assert.equal(missing.ref, REF_N);
  const en = describeDraftService({ service: 'NUTRITION', state: 'MISSING_DATA', missing: ['timeZone', 'age', 'weight'] }, 'en');
  assert.equal(en.text, 'Nutrition: Information missing · missing athlete time zone, age and weight');

  const review = describeDraftService({ service: 'TRAINING', state: 'REVIEW_REQUIRED', reason: 'LIMITATIONS_REPORTED', ref: 'no-uuid' });
  assert.equal(review.text, 'Entrenamiento: Requiere revisión · el atleta informó lesiones o limitaciones');
  assert.equal(review.ref, null);
  assert.equal(describeDraftService({ service: 'TRAINING', state: 'READY', reason: 'UNKNOWN_CODE' }).text, 'Entrenamiento: Listo para revisar');
  assert.equal(describeDraftService({ service: 'OTHER', state: 'NOPE' }).service, null);
  assert.equal(draftReasonLabel(null), null);
  assert.equal(missingFieldLabel('equipment', 'en'), 'available equipment');
  assert.equal(missingFieldLabel('rareField'), 'rareField');
});

test('enlace exacto a la ficha: pestaña del servicio y borrador; nada que no sea una ruta conocida', () => {
  assert.equal(draftLink(ATH, 'NUTRITION', REF_N), `/coach/client/${ATH}?tab=nutrition&borrador=${REF_N}`);
  assert.equal(draftLink(ATH, 'TRAINING'), `/coach/client/${ATH}?tab=training`);
  assert.equal(draftLink(ATH, 'TRAINING', 'javascript:alert(1)'), `/coach/client/${ATH}?tab=training`);
  assert.equal(draftLink('../admin', 'TRAINING'), null);
  assert.equal(draftLink(ATH, 'WOMENS'), null);
});

test('aclaración por el chat: borrador editable con el nombre de pila, sin datos íntimos ni identificadores', () => {
  const es = clarificationPrefill('NUTRITION', 'Ana María López');
  assert.match(es, /^Hola, Ana\. /);
  assert.match(es, /horarios de comida/);
  assert.doesNotMatch(es, /López|María/);
  assert.match(clarificationPrefill('TRAINING', '', 'en'), /^Hi, I am reviewing your training plan/);
  assert.match(clarificationPrefill('TRAINING', 'Leo', 'en'), /^Hi Leo, /);
  for (const text of [es, clarificationPrefill('TRAINING', 'Ana')]) assert.doesNotMatch(text, UUID_ANY);
});

// ----------------------------------------------------------------------------------------------- entrenamiento
const engineInputs = (training = {}, extra = {}) => ({
  goal: 'MUSCLE_GAIN', injuries: null, age: 30,
  training: { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo', limitations: '', ...training },
  ...extra,
});

test('semana del borrador real del motor: 7 días con sus descansos y explicación del reparto en ES y EN', () => {
  const draft = buildTrainingDraft({ inputs: engineInputs() });
  assert.equal(trainingPlanIssue(draft.plan, true), null, 'el borrador del motor cumple el contrato del servidor');
  const week = trainingWeek(draft.plan);
  assert.equal(week.week.length, 7);
  assert.equal(week.sessions, 4);
  assert.equal(week.week.filter((d) => !d.rest).length, 4);
  assert.deepEqual(week.week.filter((d) => d.rest).map((d) => d.weekDay), draft.rationale.split.restWeekDays);
  assert.deepEqual(week.unassigned, []);

  const es = trainingExplanation(draft.rationale, 'es');
  assert.match(es[0], /^Reparto: torso \/ pierna \(×2\), 4 sesiones por semana\.$/);
  assert.ok(es.some((line) => line.startsWith('Descanso: ')));
  assert.ok(es.some((line) => /^Principales: \d+ × .+ · RIR .+ · \d+ s; accesorios: /.test(line)));
  assert.ok(es.includes('Repeticiones según el objetivo (ganancia muscular).'));
  assert.ok(es.includes('Material: gimnasio completo.'));
  assert.ok(es.includes('La carga inicial no se fija: la decides tú.'));
  assert.equal(es.at(-1), `Reglas: ${draft.rulesVersion}`);
  const en = trainingExplanation(draft.rationale, 'en');
  assert.match(en[0], /^Split: upper \/ lower \(×2\), 4 sessions per week\.$/);
  assert.ok(en.includes('The initial load is not set: you decide it.'));

  const capped = buildTrainingDraft({ inputs: engineInputs({ experience: 'BEGINNER', daysPerWeek: '6', equipment: 'mancuernas y bandas', limitations: 'Me duele la rodilla' }, { goal: null }) });
  const lines = trainingExplanation(capped.rationale);
  assert.ok(lines.some((line) => /^Pidió 6 días; con experiencia principiante se programan \d\./.test(line)));
  assert.ok(lines.includes('Objetivo sin confirmar: rangos de mantenimiento hasta que lo confirmes.'));
  assert.ok(lines.includes('Revisar: el atleta informó lesiones o limitaciones.'));
  assert.ok(lines.includes('Revisar: objetivo sin confirmar.'));
  assert.ok(lines.some((line) => /^Material: .*mancuernas/.test(line)));
  assert.deepEqual(trainingExplanation(null), []);
});

test('datos usados: solo campos estructurados (sin texto libre del atleta) y «—» si falta un dato', () => {
  const draft = buildTrainingDraft({ inputs: engineInputs({ limitations: 'Hernia L5, no saltos' }) });
  const rows = trainingInputsUsed(draft.rationale);
  assert.deepEqual(rows.map((r) => r.label), ['Objetivo', 'Experiencia', 'Días por semana', 'Minutos por sesión', 'Equipamiento indicado',
    'Limitaciones informadas', 'Lesiones en el perfil', 'Edad']);
  assert.equal(rows.find((r) => r.label === 'Limitaciones informadas').value, 'sí');
  assert.ok(!JSON.stringify(rows).includes('Hernia'), 'no se copia el texto libre');
  const missing = buildTrainingDraft({ inputs: engineInputs({ experience: '', sessionMinutes: '' }) });
  assert.equal(missing.plan, null);
  assert.equal(trainingInputsUsed(missing.rationale).find((r) => r.label === 'Experiencia').value, '—');
  assert.equal(trainingInputsUsed(missing.rationale, 'en')[0].label, 'Goal');
});

test('semana con sesiones sin día o en el mismo día: van a «sin día asignado», nunca se pierden', () => {
  const plan = [
    { day: 1, title: 'A', week_day: 1, exercises: [{}, {}] },
    { day: 2, title: 'B', week_day: 1, exercises: [] },
    { day: 3, title: 'C', exercises: [{}] },
  ];
  const week = trainingWeek(plan);
  assert.equal(week.week[0].session.title, 'A');
  assert.equal(week.week[0].session.exercises, 2);
  assert.deepEqual(week.unassigned.map((s) => s.title), ['B', 'C']);
  assert.equal(week.sessions, 3);
  assert.equal(weekdayName(7), 'domingo');
  assert.equal(weekdayName(1, 'en'), 'Monday');
  assert.equal(weekdayName(9), '');
});

test('cambios frente a la rutina vigente por catálogo o nombre (sin cargas)', () => {
  const current = [{ exercises: [{ name: 'Press banca', catalog_id: 'c1' }, { name: 'Curl' }] }];
  const next = [{ exercises: [{ name: 'Press banca (barra)', catalog_id: 'c1' }, { name: 'Remo', catalog_id: 'c2' }] }, { exercises: [] }];
  assert.deepEqual(routineChanges(current, next), { daysBefore: 1, daysAfter: 2, added: ['Remo'], removed: ['Curl'], kept: 1 });
  assert.deepEqual(routineChanges(null, null), { daysBefore: 0, daysAfter: 0, added: [], removed: [], kept: 0 });
});

test('validación del plan antes de enviar: mismos códigos que el servidor (la paridad completa está en el laboratorio)', () => {
  const ex = { name: 'Remo', sets: 3, reps: '8-10', rir: '2', restSets: '90 s' };
  const plan = [{ day: 1, title: 'Torso', week_day: 1, exercises: [ex] }];
  assert.equal(trainingPlanIssue(plan), null);
  assert.equal(trainingPlanIssue({}), 'PLAN_NOT_ARRAY');
  assert.equal(trainingPlanIssue([]), 'PLAN_DAY_COUNT');
  assert.equal(trainingPlanIssue([{ ...plan[0], exercises: [] }]), 'PLAN_DAY_EMPTY');
  assert.equal(trainingPlanIssue([{ ...plan[0], exercises: [] }], false), null, 'guardar admite sesiones vacías; aprobar no');
  assert.equal(trainingPlanIssue([{ ...plan[0], title: '\t' }]), null, 'btrim de PostgreSQL solo quita espacios');
  assert.equal(trainingPlanIssue([{ ...plan[0], title: '💪'.repeat(80) }]), null, 'char_length cuenta caracteres');
  assert.equal(trainingPlanIssue([{ ...plan[0], notes: undefined }]), null, 'undefined no viaja en el JSON');
  assert.equal(trainingPlanIssue([{ ...plan[0], exercises: [{ ...ex, sets: '3\t' }] }]), 'PLAN_EXERCISE_SETS');
  assert.equal(trainingPlanIssue([plan[0], { ...plan[0], day: 2 }]), 'PLAN_WEEK_DAY_DUPLICATE');
  assert.equal(trainingPlanIssue([{ ...plan[0], exercises: [{ ...ex, restSets: '' }] }]), 'PLAN_EXERCISE_RESTSETS');
  // Tamaño como lo mide octet_length(jsonb::text): espacio tras «:» y «,», UTF-8.
  assert.equal(jsonbTextBytes({ a: 1, b: [1, 2] }), '{"a": 1, "b": [1, 2]}'.length);
  assert.equal(jsonbTextBytes({ é: 'ñ', skip: undefined }), Buffer.byteLength('{"é": "ñ"}'));
  assert.equal(planIssueText('PLAN_DAY_EMPTY'), 'Añade al menos un ejercicio a cada sesión antes de aprobar.');
  assert.equal(planIssueText('PLAN_X', 'en'), 'The plan format is not valid.');
  assert.equal(planIssueText(null), null);
});

// ---------------------------------------------------------------------------------------------------- nutrición
test('resumen semanal del borrador de El Arquitecto: objetivos, comidas por día, horas sin asignar y alimentos', () => {
  const form = versionToDraftForm(
    { target_calories_kcal: 2400, target_protein_g: 150, target_carbs_g: 280, target_fat_g: 70 },
    [
      { week_day: 0, day_type: 'EVERY_DAY', meal_number: 1, local_time: null, items: [
        { position: 1, food_name: 'Avena', quantity: 80, quantity_unit: 'G', calories_kcal: 300, protein_g: 10, carbs_g: 54, fat_g: 5.5 },
        { position: 2, food_name: 'Pollo', quantity: 120, quantity_unit: 'G', calories_kcal: 198, protein_g: 37.2, carbs_g: 0, fat_g: 4.3 },
      ] },
      { week_day: 0, day_type: 'EVERY_DAY', meal_number: 2, local_time: '13:30:00', items: [
        { position: 1, food_name: 'pollo', quantity: 150, quantity_unit: 'G', calories_kcal: 247.5, protein_g: 46.5, carbs_g: 0, fat_g: 5.4 },
      ] },
      { week_day: 3, day_type: 'TRAINING_DAY', meal_number: 1, local_time: null, items: [] },
    ],
  );
  const summary = nutritionWeekSummary(form);
  assert.deepEqual(summary.targets, { calories: 2400, protein: 150, carbs: 280, fat: 70 });
  assert.equal(summary.meals, 3);
  assert.equal(summary.unassignedTimes, 2, 'las horas desconocidas quedan sin asignar');
  assert.equal(summary.foods, 2, 'alimentos distintos sin distinguir mayúsculas');
  assert.deepEqual(summary.days.map((d) => [d.weekDay, d.dayType, d.meals, d.items]), [[0, 'EVERY_DAY', 2, 3], [3, 'TRAINING_DAY', 1, 0]]);
  assert.equal(summary.days[0].calories, 746);
  assert.equal(summary.days[0].protein, 93.7);
  assert.deepEqual(nutritionWeekSummary(null), { targets: { calories: null, protein: null, carbs: null, fat: null }, days: [], meals: 0, unassignedTimes: 0, foods: 0 });
});

// --------------------------------------------------------------------------------------------------------- «Hoy»
const draftCard = (kind, services, extra = {}) => ({
  key: `program_draft:${REF_N}`, stamp: 's1', revision: 0, state: 'OPEN', queue: 'REVIEWS', category: 'PROGRAM_DRAFT', kind, priority: 30,
  occurred_at: '2026-12-09T13:00:00Z', athlete: { id: ATH, name: 'Ana López', plan: 'ELITE' }, evidence: { services },
  actions: ['REVIEW', 'SNOOZE', 'DISMISS'], link: { path: `/coach/client/${ATH}`, tab: 'nutrition', athlete_user_id: USR }, ...extra,
});

test('tarjeta PROGRAM_DRAFT: un título por estado, una línea por servicio y aviso de que revisar no aprueba', () => {
  const services = [
    { service: 'TRAINING', state: 'REVIEW_REQUIRED', reason: 'LIMITATIONS_REPORTED', missing: [], ref: REF_T },
    { service: 'NUTRITION', state: 'READY', reason: null, missing: [], ref: REF_N },
  ];
  const titles = {
    READY: 'Borrador del programa listo para revisar', REVIEW_REQUIRED: 'Borrador del programa: requiere revisión',
    MISSING_DATA: 'Borrador del programa: faltan datos', PREPARING: 'Borrador del programa en preparación',
  };
  for (const [kind, title] of Object.entries(titles)) {
    const view = describeTriageCard(draftCard(kind, services), 'es');
    assert.equal(view.title, title);
    assert.equal(view.lines[0], 'Nutrición: Listo para revisar');
    assert.equal(view.lines[1], 'Entrenamiento: Requiere revisión · el atleta informó lesiones o limitaciones');
    assert.equal(view.lines.at(-1), 'Revisar no aprueba nada: cada plan se aprueba por separado en la ficha.');
    for (const line of [view.title, ...view.lines]) assert.doesNotMatch(line, UUID_ANY);
  }
  const en = describeTriageCard(draftCard('MISSING_DATA', [{ service: 'NUTRITION', state: 'MISSING_DATA', missing: ['timeZone'] }]), 'en');
  assert.equal(en.title, 'Program draft: information missing');
  assert.equal(en.lines[0], 'Nutrition: Information missing · missing athlete time zone');
  assert.match(en.lines.at(-1), /^Reviewing does not approve anything/);
});

test('servicios de la tarjeta: nutrición primero, cada uno con su ruta; entradas raras se ignoran', () => {
  const card = draftCard('READY', [
    { service: 'TRAINING', state: 'READY', ref: REF_T },
    { service: 'NUTRITION', state: 'MISSING_DATA', missing: ['survey'], ref: REF_N },
    { service: 'WOMENS', state: 'READY' },
    { service: 'TRAINING', state: 'BROKEN' },
    null,
  ]);
  const entries = programDraftServices(card, 'es');
  assert.deepEqual(entries.map((e) => [e.service, e.state, e.link]), [
    ['NUTRITION', 'MISSING_DATA', `/coach/client/${ATH}?tab=nutrition&borrador=${REF_N}`],
    ['TRAINING', 'READY', `/coach/client/${ATH}?tab=training&borrador=${REF_T}`],
  ]);
  // Sin athlete.id válido, el identificador sale de la ruta de la tarjeta; sin ninguno, no hay enlace.
  const fromPath = programDraftServices(draftCard('READY', [{ service: 'TRAINING', state: 'READY' }], { athlete: { name: 'Ana' } }));
  assert.equal(fromPath[0].link, `/coach/client/${ATH}?tab=training`);
  const none = programDraftServices(draftCard('READY', [{ service: 'TRAINING', state: 'READY' }], { athlete: {}, link: { path: '/coach' } }));
  assert.equal(none[0].link, null);
  assert.deepEqual(programDraftServices({ category: 'PROPOSAL', evidence: { services: [{ service: 'NUTRITION', state: 'READY' }] } }), []);
});

test('tablero de flujo: los borradores del programa van a «Encuesta / Borrador»', () => {
  for (const kind of ['READY', 'REVIEW_REQUIRED', 'MISSING_DATA', 'PREPARING']) {
    assert.equal(flowColumnForCard({ category: 'PROGRAM_DRAFT', kind }), 'SURVEY_DRAFT', kind);
  }
});

// ------------------------------------------------------------------------------------------- cliente del servidor
test('errores del RPC: códigos propios, función ausente, red, errores de El Arquitecto y detalle del plan', () => {
  assert.equal(programDraftsErrorCode({ code: 'PGRST202' }), 'UNAVAILABLE');
  assert.equal(programDraftsErrorCode({ code: '42883', message: 'function does not exist' }), 'UNAVAILABLE');
  assert.equal(programDraftsErrorCode({ message: 'GENESIS_PROGRAM_DRAFTS_STALE_REVISION' }), 'STALE_REVISION');
  assert.equal(programDraftsErrorCode({ message: 'TypeError: Failed to fetch' }), 'NETWORK');
  assert.equal(programDraftsErrorCode({ message: 'GENESIS_NUTRITION_STALE_REVISION' }), 'NUTRITION');
  assert.equal(programDraftsErrorCode({ message: 'boom' }), 'UNKNOWN');

  const stale = describeProgramDraftsError({ message: 'GENESIS_PROGRAM_DRAFTS_STALE_REVISION' });
  assert.equal(stale.refresh, true);
  assert.match(stale.message, /^Otra sesión cambió este borrador/);
  const forbidden = describeProgramDraftsError({ message: 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' }, 'en');
  assert.equal(forbidden.refresh, false);
  assert.match(forbidden.message, /^You do not have permission/);
  const plan = describeProgramDraftsError({ message: 'GENESIS_PROGRAM_DRAFTS_PLAN_INVALID', details: 'PLAN_DAY_EMPTY' });
  assert.deepEqual([plan.code, plan.detail], ['PLAN_INVALID', 'PLAN_DAY_EMPTY']);
  assert.equal(describeProgramDraftsError({ message: 'GENESIS_PROGRAM_DRAFTS_PLAN_INVALID', details: '<b>x</b>' }).detail, null);
  const nutrition = describeProgramDraftsError({ message: 'GENESIS_NUTRITION_SOMETHING' });
  assert.equal(nutrition.code, 'NUTRITION');
  assert.equal(typeof nutrition.message, 'string');
  assert.ok(nutrition.message.length > 0);
});

const recordingClient = (respond) => {
  const calls = [];
  return { calls, rpc: async (name, params) => { calls.push({ name, params }); return respond(name, params); } };
};

test('cliente del coach: una llamada por acción con su carga exacta; la nota se recorta y nunca lanza', async () => {
  const client = recordingClient(() => ({ data: { ok: true }, error: null }));
  const service = createProgramDraftsService(client);
  assert.deepEqual(await service.read(ATH), { ok: true, data: { ok: true } });
  await service.saveTraining({ athleteId: ATH, draftId: REF_T, expectedRevision: 2, plan: [] });
  await service.approveTraining({ athleteId: ATH, draftId: REF_T, expectedRevision: 3, note: '  ok  ' });
  await service.approveNutrition({ athleteId: ATH, versionId: REF_N, expectedRevision: 1, note: '   ' });
  await service.retry({ athleteId: ATH, service: 'TRAINING' });
  await service.confirmTimeZone({ athleteId: ATH, timeZone: 'America/Bogota' });
  assert.deepEqual(client.calls.map((c) => [c.name, c.params.p_action, c.params.p_athlete, c.params.p_payload]), [
    ['genesis_program_drafts', 'READ', ATH, {}],
    ['genesis_program_drafts', 'SAVE_TRAINING', ATH, { draftId: REF_T, expectedRevision: 2, plan: [] }],
    ['genesis_program_drafts', 'APPROVE_TRAINING', ATH, { draftId: REF_T, expectedRevision: 3, note: 'ok' }],
    ['genesis_program_drafts', 'APPROVE_NUTRITION', ATH, { versionId: REF_N, expectedRevision: 1 }],
    ['genesis_program_drafts', 'RETRY', ATH, { service: 'TRAINING' }],
    ['genesis_program_drafts', 'CONFIRM_TIME_ZONE', ATH, { timeZone: 'America/Bogota' }],
  ]);
  const failing = createProgramDraftsService({ rpc: async () => { throw new TypeError('Failed to fetch'); } });
  const result = await failing.approveTraining({ athleteId: ATH, draftId: REF_T, expectedRevision: 1, locale: 'en' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NETWORK');
  assert.match(result.message, /^The server did not respond\. Nothing was saved/);
  const denied = createProgramDraftsService({ rpc: async () => ({ data: null, error: { message: 'GENESIS_PROGRAM_DRAFTS_FORBIDDEN' } }) });
  assert.deepEqual((await denied.read(ATH)).code, 'FORBIDDEN');
});

test('tras una revisión: con el procesador activo prepara el servidor; apagado o sin lectura, el navegador como en F2', async () => {
  const server = recordingClient((name) => (name === 'genesis_program_drafts' ? { data: { processingEnabled: true }, error: null } : { data: null, error: { message: 'x' } }));
  assert.equal(await prepareProposalAfterRevision(server, ATH), 'SERVER');
  assert.deepEqual(server.calls.map((c) => c.name), ['genesis_program_drafts'], 'el navegador no calcula nada');

  for (const read of [{ data: { processingEnabled: false }, error: null }, { data: null, error: { code: 'PGRST202' } }]) {
    const browser = recordingClient((name) => (name === 'genesis_program_drafts' ? read : { data: null, error: null }));
    assert.equal(await prepareProposalAfterRevision(browser, ATH), 'BROWSER');
    assert.deepEqual(browser.calls.map((c) => c.name), ['genesis_program_drafts', 'genesis_nutrition_survey'], 'pasa a la preparación de F2');
  }
});

test('zona del atleta: se informa una vez por zona y sesión, «force» vuelve a informar y un error no se recuerda', async () => {
  resetTimeZoneReportForTests();
  const client = recordingClient(() => ({ data: { ok: true, changed: true, serverDrafts: true }, error: null }));
  assert.deepEqual(await reportDeviceTimeZone(client, { zone: 'America/Bogota' }), { ok: true, serverDrafts: true, changed: true });
  await reportDeviceTimeZone(client, { zone: 'America/Bogota' });
  assert.equal(client.calls.length, 1, 'misma zona: no se repite la llamada');
  assert.deepEqual(client.calls[0], { name: 'genesis_report_time_zone', params: { p_time_zone: 'America/Bogota' } });
  await reportDeviceTimeZone(client, { zone: 'America/Bogota', force: true });
  await reportDeviceTimeZone(client, { zone: 'Europe/Madrid' });
  assert.equal(client.calls.length, 3);

  resetTimeZoneReportForTests();
  let fail = true;
  const flaky = recordingClient(() => (fail ? { data: null, error: { message: 'x' } } : { data: { serverDrafts: false, changed: false }, error: null }));
  assert.deepEqual(await reportDeviceTimeZone(flaky, { zone: 'America/Lima' }), { ok: false, serverDrafts: false });
  fail = false;
  assert.deepEqual(await reportDeviceTimeZone(flaky, { zone: 'America/Lima' }), { ok: true, serverDrafts: false, changed: false });
  assert.equal(flaky.calls.length, 2, 'tras un error se vuelve a intentar');
  assert.deepEqual(await reportDeviceTimeZone(null, { zone: 'America/Lima' }), { ok: false, serverDrafts: false });
  assert.deepEqual(await reportDeviceTimeZone({ rpc: async () => { throw new Error('red'); } }, { zone: 'Asia/Tokyo' }), { ok: false, serverDrafts: false });
  resetTimeZoneReportForTests();
});

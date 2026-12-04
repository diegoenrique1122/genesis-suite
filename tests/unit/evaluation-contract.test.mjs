// EVAL · Contrato de «Actualizar evaluación» en el cliente: espejo de las reglas del servidor, precarga sin inventar valores,
// textos ES/EN y semáforo sin reinicio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATHLETE_INFO_STEPS, EVALUATION_ERRORS, FIELD_LABELS, NEXT_STEPS, NUTRITION_FIELDS, ORIGIN_LABELS, QUESTIONNAIRE_VERSION,
  REASSESSMENT_REASONS, answersForScopes, coachNeedsAttention, composeRequestNote, dataToReview, evaluationError, missingAnswersComplete,
  missingAnswersPayload, missingNutritionFields, nextStepInfo, originLabel, prefillAnswers, reasonById, routineStatusOptions,
} from '../../src/utils/evaluationContract.js';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';

const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261204230000_genesis_evaluation_continuity.sql', import.meta.url), 'utf8');
const MIGRATION_ANSWERS = readFileSync(new URL('../../supabase/migrations/20261204234500_genesis_evaluation_answers_contract.sql', import.meta.url), 'utf8');
const V2 = { goal: 'Ganar masa', foods: 'pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: 'Tardes', meals: '4', activityLevel: 'HIGH', trainingSessions: '5' };

test('la versión del cuestionario coincide con la del servidor', () => {
  assert.match(MIGRATION, new RegExp(`genesis_nutrition_questionnaire_version\\(\\)\\s+returns integer language sql immutable set search_path = '' as \\$\\$ select ${QUESTIONNAIRE_VERSION} \\$\\$`));
});

test('datos que faltan: misma regla que private.genesis_nutrition_answers_missing', () => {
  assert.deepEqual(missingNutritionFields(V2), []);
  // Respuesta anterior a F2 (cuestionario v1): sin actividad ni sesiones.
  const { activityLevel, trainingSessions, ...v1 } = V2;
  assert.ok(activityLevel && trainingSessions);
  assert.deepEqual(missingNutritionFields(v1), ['activityLevel', 'trainingSessions']);
  assert.deepEqual(missingNutritionFields(null), [...NUTRITION_FIELDS]);
  // Cadenas vacías válidas donde el servidor solo exige texto; límites y opciones cerradas.
  assert.deepEqual(missingNutritionFields({ ...V2, allergies: '', avoid: '', schedule: '' }), []);
  assert.deepEqual(missingNutritionFields({ ...V2, goal: '   ', meals: '7', trainingSessions: '15', activityLevel: 'EXTREME' }), ['goal', 'meals', 'activityLevel', 'trainingSessions']);
  assert.deepEqual(missingNutritionFields({ ...V2, foods: 'x'.repeat(2001), avoid: null }), ['foods', 'avoid']);
  assert.deepEqual(missingNutritionFields({ ...V2, meals: 4, trainingSessions: 0 }), []);
  // Los ocho campos del servidor, en el mismo orden.
  const serverFields = [...MIGRATION.matchAll(/then '(goal|foods|allergies|avoid|schedule|meals|activityLevel|trainingSessions)' end/g)].map((m) => m[1]);
  assert.deepEqual(serverFields, [...NUTRITION_FIELDS]);
});

test('cada siguiente paso que devuelve el servidor tiene explicación para coach (y para atleta cuando la ve)', () => {
  const block = MIGRATION.slice(MIGRATION.indexOf('next := case'), MIGRATION.indexOf('end;', MIGRATION.indexOf('next := case')));
  const codes = [...new Set([...block.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]))]
    .filter((code) => !['PENDING_ATHLETE', 'PENDING_COACH', 'NO_COACH_', 'TRAINING', 'PENDING', 'BLOCKED', 'READY', 'REVIEW_REQUIRED', 'IN_REVIEW'].includes(code));
  assert.ok(codes.length >= 12, codes.join(','));
  for (const code of codes) {
    assert.ok(NEXT_STEPS[code], `sin texto para ${code}`);
    assert.ok(NEXT_STEPS[code].coach.trim(), `sin texto de coach para ${code}`);
  }
  for (const code of ATHLETE_INFO_STEPS) assert.ok(nextStepInfo(code).athlete.trim(), code);
  assert.equal(nextStepInfo('DESCONOCIDO'), null);
});

test('el panel del coach se abre solo cuando el coach tiene algo que hacer (el siguiente paso no queda plegado)', () => {
  const attention = Object.keys(NEXT_STEPS).filter(coachNeedsAttention).sort();
  assert.deepEqual(attention, ['COMPLETE_MISSING', 'NO_COACH', 'PREPARE_PROPOSAL', 'PROPOSAL_BLOCKED', 'PROPOSAL_READY', 'SURVEY_PENDING']);
  assert.equal(coachNeedsAttention('UP_TO_DATE'), false);
  assert.equal(coachNeedsAttention(undefined), false);
});

test('el mensaje recomendado al atleta es el mismo en la interfaz y en el aviso del servidor', () => {
  const server = MIGRATION.match(/request_message constant text := '([^']+)'/)[1];
  assert.equal(NEXT_STEPS.REASSESSMENT_PENDING_ATHLETE.athlete, server);
  assert.match(server, /Tu historial y tu plan vigente se conservarán\.$/);
  assert.match(MIGRATION, /request_title constant text := 'Actualiza tu evaluación'/);
});

test('motivos: el cambio de objetivo no es un motivo (tiene su propio flujo) y cada motivo fija un alcance válido', () => {
  for (const reason of REASSESSMENT_REASONS) {
    assert.ok(reason.scopes.length > 0 && reason.scopes.every((scope) => ['NUTRITION', 'TRAINING', 'WOMENS_PERFORMANCE'].includes(scope)), reason.id);
    assert.doesNotMatch(reason.label, /objetivo/i, reason.id);
  }
  assert.equal(reasonById('MISSING_DATA').scopes[0], 'NUTRITION');
  assert.equal(reasonById('NO_EXISTE'), null);
});

test('nota de la solicitud: motivo + indicaciones, recortada al límite del servidor', () => {
  assert.equal(composeRequestNote('Completar datos que faltan', '  revisa tu actividad '), 'Completar datos que faltan. revisa tu actividad');
  assert.equal(composeRequestNote('', 'solo indicaciones'), 'solo indicaciones');
  assert.equal(composeRequestNote('Motivo', ''), 'Motivo');
  assert.equal(composeRequestNote('', '   '), '');
  assert.equal(composeRequestNote('M', 'x'.repeat(2000)).length, 1000);
});

test('precarga: reutiliza respuestas anteriores y deja vacío (resaltado) lo que falta; nunca inventa valores', () => {
  const { activityLevel, trainingSessions, ...v1 } = V2;
  assert.ok(activityLevel && trainingSessions);
  const filled = prefillAnswers({ nutrition: { revision: 1, answers: v1 }, training: { answers: { experience: 'ADVANCED', daysPerWeek: 4, sessionMinutes: 60, equipment: 'Gimnasio', limitations: '' } } });
  assert.equal(filled.nutrition.foods, 'pollo, arroz');
  assert.equal(filled.nutrition.meals, '4');
  assert.equal(filled.nutrition.activityLevel, '');
  assert.equal(filled.nutrition.trainingSessions, '');
  assert.deepEqual(filled.training, { experience: 'ADVANCED', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio', limitations: '' });
  assert.equal(filled.womensPerformance.openApp, false);
  const empty = prefillAnswers(null, { goalText: 'Pérdida de grasa' });
  assert.equal(empty.nutrition.goal, 'Pérdida de grasa');
  assert.equal(empty.nutrition.meals, '');
  assert.equal(empty.training.experience, '');
  assert.equal(prefillAnswers({ nutrition: { answers: { meals: '9', trainingSessions: '20', activityLevel: 'X' } } }).nutrition.meals, '');
});

test('envío: solo viajan las respuestas de los módulos solicitados (los vacíos de otros módulos harían fallar el servidor)', () => {
  const values = prefillAnswers(null, { goalText: 'Pérdida de grasa' });
  // Precarga sin datos: entrenamiento y sesiones vacíos; el servidor los convierte a entero solo si el módulo viaja.
  assert.equal(values.training.daysPerWeek, '');
  assert.equal(values.nutrition.trainingSessions, '');
  assert.deepEqual(Object.keys(answersForScopes(values, ['NUTRITION'])), ['nutrition']);
  assert.deepEqual(Object.keys(answersForScopes(values, ['TRAINING'])), ['training']);
  assert.deepEqual(Object.keys(answersForScopes(values, ['NUTRITION', 'TRAINING', 'WOMENS_PERFORMANCE'])), ['nutrition', 'training', 'womensPerformance']);
  assert.deepEqual(answersForScopes(values, ['OTRO']), {});
  assert.deepEqual(answersForScopes(null, ['NUTRITION']), {});
  assert.equal(answersForScopes(values, ['NUTRITION']).nutrition, values.nutrition);
  // Los casts a entero que motivan la regla siguen en el servidor (migración base de la reevaluación).
  const base = readFileSync(new URL('../../supabase/migrations/20261130025015_protocol_reevaluation.sql', import.meta.url), 'utf8');
  assert.match(base, /\(p_answers->'training'->>'daysPerWeek'\)::integer/);
});

test('datos a revisar según el alcance, con lo que falta marcado', () => {
  const review = dataToReview(['NUTRITION', 'TRAINING'], ['activityLevel']);
  assert.deepEqual(review.map((group) => group.scope), ['NUTRITION', 'TRAINING']);
  assert.equal(review[0].fields.find((field) => field.field === 'activityLevel').missing, true);
  assert.equal(review[0].fields.filter((field) => field.missing).length, 1);
  assert.deepEqual(dataToReview([]), []);
});

test('errores del servidor → mensajes accionables, con alternativa', () => {
  assert.equal(evaluationError({ message: 'PROTOCOL_REASSESSMENT_ALREADY_OPEN' }, 'x'), EVALUATION_ERRORS.PROTOCOL_REASSESSMENT_ALREADY_OPEN);
  assert.equal(evaluationError(new Error('NUTRITION_SURVEY_REASSESSMENT_OPEN'), 'x'), EVALUATION_ERRORS.NUTRITION_SURVEY_REASSESSMENT_OPEN);
  assert.equal(evaluationError({ message: 'algo raro' }, 'alternativa'), 'alternativa');
  assert.equal(evaluationError(null, 'alternativa'), 'alternativa');
  // Todos los códigos nuevos de la migración tienen mensaje.
  for (const code of ['PROTOCOL_REASSESSMENT_GOAL_CHANGE_OPEN', 'PROTOCOL_REASSESSMENT_REPLACE_FORBIDDEN', 'NUTRITION_SURVEY_REASSESSMENT_OPEN', 'NUTRITION_SURVEY_GOAL_CHANGE_OPEN', 'GOAL_CHANGE_REASSESSMENT_OPEN']) {
    assert.match(MIGRATION, new RegExp(code));
    assert.ok(EVALUATION_ERRORS[code], code);
  }
});

test('origen de cada revisión', () => {
  assert.equal(originLabel({ kind: 'REASSESSMENT' }), ORIGIN_LABELS.REASSESSMENT);
  assert.equal(originLabel({ kind: 'MISSING_UPDATE', fromRevision: 2, fields: ['activityLevel'] }), 'Datos que faltaban');
  assert.equal(originLabel(undefined), 'Alta inicial');
  // Un origen que esta versión de la app no conoce no se presenta como alta inicial.
  assert.equal(originLabel({ kind: 'FUTURE_KIND' }), 'Otra actualización');
  const registered = MIGRATION + MIGRATION_ANSWERS;
  for (const kind of Object.keys(ORIGIN_LABELS)) assert.ok(registered.includes(`'kind', '${kind}'`) || registered.includes(`'kind','${kind}'`), `origen ${kind} sin registrar en la migración`);
});

test('datos que faltan (EVAL.5): solo viajan los campos que faltan y la respuesta debe quedar completa con la misma regla', () => {
  const v1 = { goal: 'Ganar masa', foods: 'pollo, arroz', allergies: 'Ninguna', avoid: '', schedule: 'Tardes', meals: '4' };
  const missing = missingNutritionFields(v1);
  assert.deepEqual(missing, ['activityLevel', 'trainingSessions']);
  // Lo ya respondido no se reenvía aunque el formulario lo tenga.
  assert.deepEqual(missingAnswersPayload({ activityLevel: 'LIGHT', trainingSessions: 3, foods: 'otro' }, missing), { activityLevel: 'LIGHT', trainingSessions: '3' });
  assert.deepEqual(missingAnswersPayload({}, missing), { activityLevel: '', trainingSessions: '' });
  assert.equal(missingAnswersComplete(v1, { activityLevel: 'LIGHT', trainingSessions: '3' }, missing), true);
  assert.equal(missingAnswersComplete(v1, { activityLevel: 'LIGHT', trainingSessions: '15' }, missing), false, 'sesiones fuera de rango');
  assert.equal(missingAnswersComplete(v1, { activityLevel: 'EXTREME', trainingSessions: '3' }, missing), false, 'nivel desconocido');
  assert.equal(missingAnswersComplete(v1, { activityLevel: 'LIGHT' }, missing), false, 'falta un dato');
  assert.equal(missingAnswersComplete(v1, {}, []), false, 'sin datos que falten no hay nada que enviar');
  // Respuesta antigua con varios huecos: comidas y objetivo en blanco.
  const legacy = { goal: '  ', foods: 'avena', allergies: 'Ninguna', avoid: '', schedule: '', activityLevel: 'HIGH', trainingSessions: '5' };
  const legacyMissing = missingNutritionFields(legacy);
  assert.deepEqual(legacyMissing, ['goal', 'meals']);
  assert.equal(missingAnswersComplete(legacy, { goal: 'Ganar masa', meals: '7' }, legacyMissing), false, 'comidas fuera de 2–6');
  assert.equal(missingAnswersComplete(legacy, { goal: 'Ganar masa', meals: '3' }, legacyMissing), true);
  // Pregunta nueva que esta versión de la app no conoce: texto no vacío; el servidor decide con su regla.
  assert.equal(missingAnswersComplete(V2, { sleepHours: '   ' }, ['sleepHours']), false);
  assert.equal(missingAnswersComplete(V2, { sleepHours: '7' }, ['sleepHours']), true);
  // El servidor registra el origen y la versión de la revisión completada y rechaza completar cuando no falta nada.
  assert.match(MIGRATION_ANSWERS, /'kind','MISSING_UPDATE','fromRevision',prev_revision,'fields',to_jsonb\(need\)/);
  assert.match(MIGRATION_ANSWERS, /NUTRITION_SURVEY_NOTHING_MISSING/);
  assert.ok(EVALUATION_ERRORS.NUTRITION_SURVEY_NOTHING_MISSING && EVALUATION_ERRORS.NUTRITION_SURVEY_INVALID);
  assert.equal(evaluationError('NUTRITION_SURVEY_NOTHING_MISSING', 'x'), EVALUATION_ERRORS.NUTRITION_SURVEY_NOTHING_MISSING);
});

test('semáforo: «Nuevo» solo describe el estado inicial; no se puede volver a él', () => {
  assert.deepEqual(routineStatusOptions('APPROVED').map((option) => option.value), ['PENDING_AUDIT', 'APPROVED']);
  assert.deepEqual(routineStatusOptions('PENDING_AUDIT').map((option) => option.value), ['PENDING_AUDIT', 'APPROVED']);
  const fromNew = routineStatusOptions('NEW');
  assert.deepEqual(fromNew.map((option) => [option.value, option.disabled]), [['NEW', true], ['PENDING_AUDIT', false], ['APPROVED', false]]);
  assert.match(MIGRATION, /GENESIS_ROUTINE_RESET_RETIRED/);
});

test('todo el texto del contrato tiene versión en inglés', () => {
  const texts = [
    ...Object.values(NEXT_STEPS).flatMap((step) => [step.coach, step.athlete]).filter(Boolean),
    ...REASSESSMENT_REASONS.map((reason) => reason.label), ...Object.values(FIELD_LABELS), ...Object.values(ORIGIN_LABELS), 'Alta inicial', 'Otra actualización',
    ...Object.values(EVALUATION_ERRORS), ...routineStatusOptions('NEW').map((option) => option.label),
    ...dataToReview(['TRAINING', 'WOMENS_PERFORMANCE']).flatMap((group) => group.fields.map((field) => field.label)),
  ];
  const missing = texts.map((value) => value.replace(/\s+/g, ' ').trim()).filter((key) => !Object.hasOwn(EN_INTERFACE, key));
  assert.deepEqual(missing, []);
});

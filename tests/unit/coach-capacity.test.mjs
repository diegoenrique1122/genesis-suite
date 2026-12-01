// F0 · Interpretación de las plazas del servidor, mensajes de tope y solicitud de estudio de plan a medida.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ATHLETE_LIMIT_MESSAGE,
  CUSTOM_PLAN_STUDY_MESSAGE,
  athleteLimitDetail,
  buildCustomPlanStudyRequest,
  capacityFromServer,
  describeAthleteLimitError,
  isAthleteLimitReached,
} from '../../src/utils/coachCapacity.js';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';

// Forma real del error de PostgREST para la excepción del servidor (detail con json_build_object::text).
const limitError = (plan, limit, hint) => ({
  code: 'P0001',
  message: 'GENESIS_COACH_ATHLETE_LIMIT_REACHED',
  details: `{"plan" : "${plan}", "limit" : ${limit}, "active" : ${limit}}`,
  hint,
});

test('reconoce el rechazo por tope y lee su detalle', () => {
  const error = limitError('EVOLUCION', 15, 'GENESIS_PLAN_UPGRADE_REQUIRED');
  assert.equal(isAthleteLimitReached(error), true);
  assert.deepEqual(athleteLimitDetail(error), { plan: 'EVOLUCION', limit: 15, active: 15, requiresCustomPlanStudy: false });
  assert.equal(isAthleteLimitReached({ message: 'GENESIS_PROGRAM_OPEN_PROGRAM_EXISTS' }), false);
  assert.equal(athleteLimitDetail(null), null);
});

test('mensaje: cambio de plan (Ignición/Evolución) o estudio de plan a medida (Élite)', () => {
  assert.equal(describeAthleteLimitError(limitError('IGNICION', 5, 'GENESIS_PLAN_UPGRADE_REQUIRED')), ATHLETE_LIMIT_MESSAGE);
  assert.equal(describeAthleteLimitError(limitError('ELITE', 149, 'GENESIS_CUSTOM_PLAN_STUDY_REQUIRED')), CUSTOM_PLAN_STUDY_MESSAGE);
  assert.equal(describeAthleteLimitError({ message: 'GENESIS_COACH_ATHLETE_LIMIT_REACHED', details: 'ilegible' }), ATHLETE_LIMIT_MESSAGE, 'detalle ilegible: mensaje genérico');
  assert.equal(describeAthleteLimitError({ message: 'otro error' }), null);
});

test('los mensajes de tope tienen traducción al inglés', () => {
  assert.ok(EN_INTERFACE[ATHLETE_LIMIT_MESSAGE]);
  assert.ok(EN_INTERFACE[CUSTOM_PLAN_STUDY_MESSAGE]);
});

test('plazas del servidor -> estado de interfaz; respuesta inválida no bloquea', () => {
  const state = capacityFromServer({ plan: 'IGNICION', limit: 5, active: 5, available: 0 });
  assert.equal(state.atLimit, true);
  assert.equal(state.canActivate, false);
  assert.equal(state.serverLimit, 5);
  assert.equal(capacityFromServer(null), null, 'función ausente en el proyecto: no se bloquea en la interfaz');
  assert.equal(capacityFromServer({ plan: 'PRO', active: 0 }), null);
  assert.equal(capacityFromServer('texto'), null);
});

test('solicitud de estudio de plan a medida cumple la política de admin_requests', () => {
  const request = buildCustomPlanStudyRequest({ coachId: 'c1', active: 149, limit: 149 });
  assert.deepEqual(Object.keys(request).sort(), ['coach_id', 'note', 'request_type', 'requested_plan', 'status']);
  assert.equal(request.request_type, 'CUSTOM_PLAN_STUDY');
  assert.equal(request.requested_plan, null, 'la política solo admite null o IGNICION/EVOLUCION/ELITE');
  assert.equal(request.status, 'PENDING');
  assert.match(request.note, /149\/149/);
});

test('la ficha del coach usa el plan (no solo Élite) y bloquea la activación al tope', () => {
  const source = readFileSync(new URL('../../src/pages/ClientProfile.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /coachIsElite/, 'ya no se limita la edición de rutinas a Élite');
  assert.match(source, /fieldset disabled=\{!canEditTraining\}/, 'la edición de rutinas depende de canEditTraining');
  assert.match(source, /disabled=\{programActivating \|\| Boolean\(capacityState\?\.atLimit\)\}/, 'el botón de activar se bloquea al tope');
  assert.match(source, /sellablePlans\.includes\('ELITE'\) && <option value="ELITE">/, 'Élite solo se ofrece si el coach puede venderlo');
});

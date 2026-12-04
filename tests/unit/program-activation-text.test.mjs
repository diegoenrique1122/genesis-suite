// Aceptación posterior a Cloudflare (QA 3 dic 2026): el diálogo de activación mostraba «¿Activar IGNICION durante 4 WEEK?»
// también a coaches en inglés. El texto debe usar etiquetas legibles en el idioma del coach y nunca códigos internos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { programActivationConfirmText, programPlanLabel, programSummaryText } from '../../src/utils/programActivationText.js';

const CODES = /\b(IGNICION|EVOLUCION|ELITE|DAY|WEEK|MONTH|YEAR|EXPIRED|ACTIVE)\b/;

test('activación en español: plan y unidad legibles, singular y plural', () => {
  assert.equal(programActivationConfirmText({ plan: 'IGNICION', durationValue: 4, durationUnit: 'WEEK', locale: 'es' }), '¿Activar Plan Ignición durante 4 semanas?');
  assert.equal(programActivationConfirmText({ plan: 'EVOLUCION', durationValue: 1, durationUnit: 'MONTH', locale: 'es' }), '¿Activar Plan Evolución durante 1 mes?');
  assert.equal(programActivationConfirmText({ plan: 'ELITE', durationValue: 2, durationUnit: 'YEAR', locale: 'es' }), '¿Activar Plan Élite 360 durante 2 años?');
});

test('activación y renovación en inglés: sin español ni códigos internos', () => {
  assert.equal(programActivationConfirmText({ plan: 'IGNICION', durationValue: 4, durationUnit: 'WEEK', locale: 'en' }), 'Activate Ignition plan for 4 weeks?');
  const renew = programActivationConfirmText({ plan: 'EVOLUCION', durationValue: 30, durationUnit: 'DAY', renewal: true, locale: 'en' });
  assert.equal(renew, 'Renew Evolution plan for 30 days? The expired program will be closed as expired; its history is not changed.');
  assert.doesNotMatch(renew, /[¿áéíóú]|durante/);
});

test('ninguna combinación muestra códigos internos', () => {
  for (const locale of ['es', 'en']) for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE']) for (const durationUnit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) for (const renewal of [false, true]) {
    assert.doesNotMatch(programActivationConfirmText({ plan, durationValue: 3, durationUnit, renewal, locale }), CODES, `${locale} ${plan} ${durationUnit} ${renewal}`);
  }
  // Un plan desconocido no se muestra crudo.
  assert.doesNotMatch(programActivationConfirmText({ plan: 'ELITE_X', durationValue: 3, durationUnit: 'WEEK', locale: 'es' }), /ELITE_X/);
});

test('la ficha del coach usa el texto legible (no la plantilla con códigos)', () => {
  const source = readFileSync(new URL('../../src/pages/ClientProfile.jsx', import.meta.url), 'utf8');
  assert.match(source, /programActivationConfirmText\(/);
  assert.doesNotMatch(source, /durante \$\{durationValue\} \$\{programDurationUnit\}/);
  assert.doesNotMatch(source, /se cerrará como EXPIRED/);
});

test('resumen del programa y plan actual: etiquetas legibles, sin códigos', () => {
  assert.equal(programSummaryText({ plan: 'IGNICION', focus: 'TRAINING', durationValue: 4, durationUnit: 'WEEK', locale: 'es' }), 'Plan Ignición · Entrenamiento · 4 semanas');
  assert.equal(programSummaryText({ plan: 'ELITE', focus: 'BOTH', durationValue: 1, durationUnit: 'MONTH', locale: 'en' }), 'Elite 360 plan · Nutrition + training · 1 month');
  assert.equal(programSummaryText({ plan: 'EVOLUCION', focus: 'BOTH', durationValue: null, durationUnit: null, locale: 'es' }), 'Plan Evolución · Nutrición + Entrenamiento');
  assert.equal(programPlanLabel(null, 'es'), null);
  assert.equal(programPlanLabel('EVOLUCION', 'en'), 'Evolution plan');
  for (const locale of ['es', 'en']) for (const plan of ['IGNICION', 'EVOLUCION', 'ELITE']) for (const focus of ['TRAINING', 'NUTRITION', 'BOTH', 'PENDING']) for (const durationUnit of ['DAY', 'WEEK', 'MONTH', 'YEAR']) {
    assert.doesNotMatch(programSummaryText({ plan, focus, durationValue: 2, durationUnit, locale }), /\b(IGNICION|EVOLUCION|ELITE|TRAINING|NUTRITION|BOTH|PENDING|DAY|WEEK|MONTH|YEAR)\b/, `${locale} ${plan} ${focus} ${durationUnit}`);
  }
});

test('la ficha del coach no pinta códigos de plan, enfoque ni unidad', () => {
  const source = readFileSync(new URL('../../src/pages/ClientProfile.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\{athlete\.b2c_plan\}/);
  assert.doesNotMatch(source, /\{athlete\.b2c_plan \|\|/);
  assert.doesNotMatch(source, /\{program\.package_tier\} · \{program\.service_focus\}/);
  assert.match(source, /programSummaryText\(\{ plan: program\.package_tier/);
});

test('insignias de plan en los paneles del coach y del atleta: nombre corto legible', async () => {
  const { programTierLabel } = await import('../../src/utils/programActivationText.js');
  assert.equal(programTierLabel('IGNICION', 'es'), 'Ignición');
  assert.equal(programTierLabel('ELITE', 'en'), 'Elite');
  assert.equal(programTierLabel(null, 'es'), null);
  const coach = readFileSync(new URL('../../src/pages/CoachDashboard.jsx', import.meta.url), 'utf8');
  const athlete = readFileSync(new URL('../../src/pages/ClientDashboard.jsx', import.meta.url), 'utf8');
  assert.ok(coach.includes("{copy('Plan:', 'Plan:')} {programTierLabel(athlete.b2c_plan, locale) ?? ''}"));
  assert.ok(athlete.includes('badge={programTierLabel(athlete?.b2c_plan, locale) || text.pending}'));
});

test('plan B2B del coach (panel y ajustes, incluidos coaches referidos): nombre legible, sin códigos', () => {
  const dashboard = readFileSync(new URL('../../src/pages/CoachDashboard.jsx', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../../src/pages/CoachSettings.jsx', import.meta.url), 'utf8');
  assert.ok(dashboard.includes("badge={programTierLabel(coachProfile?.b2b_plan, locale) || copy('Sin plan', 'No plan')}"));
  assert.doesNotMatch(dashboard, /\{coachProfile\?\.b2b_plan \|\|/);
  assert.doesNotMatch(settings, /\{(coach\??|refCoach)\.b2b_plan\}/);
  assert.equal((settings.match(/programTierLabel\((coach\??|refCoach)\.b2b_plan, locale\)/g) ?? []).length, 3);
});

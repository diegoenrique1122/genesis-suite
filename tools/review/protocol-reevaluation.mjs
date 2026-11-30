import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const api = 'https://tmavvpogmyhecocmhrtz.supabase.co';
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const publicKey = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const adminKey = process.env.GENESIS_REVIEW_ADMIN_KEY;
if (!publicKey || !adminKey) throw new Error('Faltan claves del proyecto aislado de revisión');
const admin = createClient(api, adminKey, options);
const password = `${randomBytes(24).toString('base64url')}A9!`;
const run = randomBytes(4).toString('hex');
const users = [];
const checked = (result) => { if (result.error) throw result.error; return result.data; };

async function actor(type, label) {
  const email = `qa-reassessment-${label}-${run}@example.com`;
  const user = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { genesis_registration_type: type, full_name: `QA ${label}` } })).user;
  users.push(user.id);
  checked(await admin.from('users_master').update({ account_status: 'ACTIVE' }).eq('id', user.id).select('id').single());
  const client = createClient(api, publicKey, options);
  checked(await client.auth.signInWithPassword({ email, password }));
  return { id: user.id, email, client };
}

try {
  const coach = await actor('COACH', 'coach');
  const athlete = await actor('ATHLETE', 'athlete');
  const other = await actor('COACH', 'other');
  const coachProfile = checked(await admin.from('coaches_profile').update({ b2b_plan: 'ELITE', subscription_tier: 'ELITE' }).eq('user_id', coach.id).select('id').single());
  const athleteProfile = checked(await admin.from('athletes_profile').update({ coach_id: coachProfile.id, full_name: 'QA Reassessment', age: 31, weight: 64, height: 168, gender: 'Femenino', goal: 'Recomposición', injuries: 'Registro inicial', is_onboarded: true, legal_accepted: true, b2c_plan: 'ELITE' }).eq('user_id', athlete.id).select('id, goal, injuries').single());
  const rpc = (who, args = {}) => who.client.rpc('genesis_protocol_reevaluation', { p_athlete: athleteProfile.id, ...args });

  const requested = checked(await rpc(coach, { p_action: 'REQUEST', p_scopes: ['NUTRITION', 'TRAINING', 'WOMENS_PERFORMANCE'], p_note: 'Actualizar la base completa antes de crear los nuevos borradores.' }));
  assert.equal(requested.request.status, 'PENDING_ATHLETE');
  assert.deepEqual(requested.request.scopes, ['NUTRITION', 'TRAINING', 'WOMENS_PERFORMANCE']);
  assert.equal((await rpc(other)).error.code, '42501');
  assert.equal((await rpc(coach, { p_action: 'REQUEST', p_scopes: ['NUTRITION'], p_note: 'Duplicada' })).error.message, 'PROTOCOL_REASSESSMENT_ALREADY_OPEN');

  const answers = {
    nutrition: { goal: 'Recomposición', foods: 'Pollo, arroz, avena, yogur', allergies: 'Ninguna', avoid: 'Marisco', schedule: 'Cocino domingo y miércoles', meals: '4', activityLevel: 'MODERATE', trainingSessions: '4' },
    training: { experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio completo y bandas', limitations: 'Evitar impactos por ahora' },
    womensPerformance: { openApp: true },
  };
  const submitted = checked(await rpc(athlete, { p_action: 'SUBMIT', p_request: requested.request.id, p_revision: requested.request.revision, p_answers: answers }));
  assert.equal(submitted.request.status, 'PENDING_COACH');
  assert.equal(submitted.request.training_base.suggestedSplit, 'Torso / pierna');
  assert.equal(submitted.request.before_profile.injuries, 'Registro inicial');
  assert.equal((await rpc(athlete, { p_action: 'APPROVE', p_request: submitted.request.id, p_revision: submitted.request.revision, p_note: 'Bypass' })).error.code, '42501');

  const approved = checked(await rpc(coach, { p_action: 'APPROVE', p_request: submitted.request.id, p_revision: submitted.request.revision, p_note: 'Aprobada: preparar dieta de siete días y rutina editable desde la biblioteca.' }));
  assert.equal(approved.request.status, 'APPROVED');
  const profileAfter = checked(await admin.from('athletes_profile').select('goal, injuries').eq('id', athleteProfile.id).single());
  assert.deepEqual(profileAfter, { goal: 'Recomposición', injuries: 'Registro inicial' });
  const survey = checked(await athlete.client.rpc('genesis_nutrition_survey', { p_athlete: athleteProfile.id }));
  assert.equal(survey.pending, false);
  assert.equal(survey.latest.answers.foods, answers.nutrition.foods);
  assert.equal(survey.latest.answers.activityLevel, 'MODERATE');
  assert.equal(survey.latest.answers.trainingSessions, '4');
  const notices = checked(await admin.from('system_notifications').select('type').eq('recipient_id', coach.id).eq('type', 'PROTOCOL_REASSESSMENT_REVIEW'));
  assert.equal(notices.length, 1);
  console.log('PASS reevaluación versionada, aislamiento, revisión, base nutricional y preservación del perfil inicial');
} finally {
  for (const id of users.reverse()) await admin.auth.admin.deleteUser(id);
  console.log('PASS cuentas sintéticas de reevaluación eliminadas');
}

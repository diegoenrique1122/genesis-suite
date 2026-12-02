import { surveyDraft } from '../src/utils/nutritionSurvey.js';
import { catalogFoodToDraftItem, matchCatalogFood, nutrientsForGrams } from '../src/utils/nutritionCatalog.js';
import { foodRestrictionConflicts, nutritionDayTotals, optimizeNutritionDraft, parseNutritionRestrictions, safeFoodSubstitutions } from '../src/utils/nutritionOptimizer.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NUTRITION_ERROR_MESSAGES, canManageNutrition, createNutritionPlanService, describeNutritionError, describeSelection, deviceTimeZone, draftFormToPayload, draftWarnings, emptyDraftForm,
  isValidTimeZone, listTimeZones, nutritionErrorCode, programWritable, validateDraftForm, versionActions, versionToDraftForm,
} from '../src/services/nutritionPlanService.js';

// Cliente simulado: registra consultas y RPC, y devuelve datos/errores configurables por tabla o RPC.
function fakeClient({ tables = {}, failTable = '', rpcResult = {}, user = { id: 'user-1' } } = {}) {
  const calls = { from: [], rpc: [] };
  return {
    calls,
    auth: { getUser: async () => (user ? { data: { user }, error: null } : { data: { user: null }, error: new Error('sin sesión') }) },
    from(table) {
      const call = { table, filters: [] };
      calls.from.push(call);
      const query = {
        select() { return query; },
        eq(field, value) { call.filters.push([field, value]); return query; },
        in(field, value) { call.filters.push([field, value]); return query; },
        order() { return query; },
        limit() { return query; },
        maybeSingle() { return query; },
        then(resolve, reject) {
          const error = table === failTable ? new Error('relation does not exist: secreto-interno') : null;
          return Promise.resolve({ data: error ? null : (tables[table] ?? null), error }).then(resolve, reject);
        },
      };
      return query;
    },
    async rpc(name, params) {
      calls.rpc.push({ name, params });
      return rpcResult[name] ?? { data: { status: 'OK' }, error: null };
    },
  };
}

// 1. Códigos y mensajes: solo texto conocido, nunca el mensaje crudo del servidor.
assert.equal(nutritionErrorCode({ message: 'x GENESIS_NUTRITION_STALE_REVISION y' }), 'GENESIS_NUTRITION_STALE_REVISION');
assert.equal(nutritionErrorCode({ details: 'GENESIS_NUTRITION_PENDING_REQUIRED' }), 'GENESIS_NUTRITION_PENDING_REQUIRED');
assert.equal(nutritionErrorCode({ message: 'otra cosa' }), null);
assert.equal(nutritionErrorCode(null), null);
const unknown = describeNutritionError({ message: 'permission denied for table athlete_nutrition_plans (secreto)' });
assert.equal(unknown.code, null);
assert.ok(!unknown.message.includes('secreto') && !unknown.message.includes('athlete_nutrition'));
for (const code of ['GENESIS_NUTRITION_STALE_REVISION', 'GENESIS_NUTRITION_STALE_SELECTION', 'GENESIS_NUTRITION_DRAFT_REQUIRED', 'GENESIS_NUTRITION_PENDING_REQUIRED']) {
  assert.equal(describeNutritionError({ message: code }).refresh, true, code);
}
for (const code of ['GENESIS_NUTRITION_COACH_FORBIDDEN', 'GENESIS_NUTRITION_REVIEW_INVALID', 'GENESIS_NUTRITION_VERSION_EXPIRED']) {
  assert.equal(describeNutritionError({ message: code }).refresh, false, code);
}
// Cada código conocido tiene un mensaje en español y ninguno filtra su identificador.
for (const [code, message] of Object.entries(NUTRITION_ERROR_MESSAGES)) {
  assert.ok(/^GENESIS_(NUTRITION|PROPOSAL)_/.test(code) && message.length > 10 && !message.includes('GENESIS_'), code);
}

// 2. Quién ve acciones: super admin y coach EVOLUCION/ELITE; el coach IGNICION y el atleta no.
assert.equal(canManageNutrition({ role: 'SUPER_ADMIN', coachPlan: null }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'ELITE' }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'EVOLUCION' }), true);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: 'IGNICION' }), false);
assert.equal(canManageNutrition({ role: 'COACH', coachPlan: null }), false);
assert.equal(canManageNutrition({ role: 'ATHLETE', coachPlan: 'ELITE' }), false);

// 3. Programa editable: programado o activo y dentro de su vigencia.
const now = new Date('2026-11-13T12:00:00Z');
const future = '2026-12-01T00:00:00Z';
const past = '2026-11-01T00:00:00Z';
assert.equal(programWritable({ status: 'ACTIVE', ends_at: future }, now), true);
assert.equal(programWritable({ status: 'SCHEDULED', ends_at: future }, now), true);
for (const status of ['PAUSED', 'EXPIRED', 'CANCELLED', 'PENDING_ACTIVATION']) assert.equal(programWritable({ status, ends_at: future }, now), false, status);
assert.equal(programWritable({ status: 'ACTIVE', ends_at: past }, now), false);
assert.equal(programWritable({ status: 'ACTIVE', ends_at: null }, now), false);
assert.equal(programWritable(null, now), false);

// 4. Acciones por estado. No se exige que autor y revisor sean distintos (decisión de producto pendiente).
const program = { status: 'ACTIVE', ends_at: future };
const plan = { active_version_id: 'v-active' };
const act = (status, id = 'v-x', over = {}) => versionActions({ version: { id, status }, plan, program, canManage: true, now, ...over });
assert.deepEqual(act('DRAFT'), ['EDIT', 'SUBMIT']);
assert.deepEqual(act('PENDING_REVIEW'), ['APPROVE', 'REJECT']);
assert.deepEqual(act('APPROVED'), ['SELECT']);
assert.deepEqual(act('APPROVED', 'v-active'), [], 'la versión vigente no se vuelve a seleccionar');
assert.deepEqual(act('REJECTED'), []);
assert.deepEqual(act('DRAFT', 'v-x', { canManage: false }), []);
assert.deepEqual(act('DRAFT', 'v-x', { program: { status: 'EXPIRED', ends_at: future } }), []);
assert.deepEqual(act('PENDING_REVIEW', 'v-x', { program: { status: 'ACTIVE', ends_at: past } }), []);

// 5. RPC: nombres y parámetros exactos, con la revisión que el servidor espera.
{
  const client = fakeClient();
  const service = createNutritionPlanService(client);
  const version = { id: 'v1', draft_revision: 3 };
  assert.deepEqual(await service.submitDraft({ programId: 'p1', version }), { ok: true, data: { status: 'OK' } });
  assert.deepEqual(client.calls.rpc[0], { name: 'genesis_submit_nutrition_draft', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_revision: 3 } });
  await service.reviewVersion({ programId: 'p1', version, decision: 'APPROVED', note: '  ok  ' });
  assert.deepEqual(client.calls.rpc[1], { name: 'genesis_review_nutrition_version', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_revision: 3, p_decision: 'APPROVED', p_note: 'ok' } });
  await service.selectVersion({ programId: 'p1', plan: { selection_revision: 7 }, version });
  assert.deepEqual(client.calls.rpc[2], { name: 'genesis_select_nutrition_version', params: { p_program_id: 'p1', p_version_id: 'v1', p_expected_selection_revision: 7 } });

  // Una revisión inválida se rechaza sin llamar al servidor.
  const before = client.calls.rpc.length;
  for (const bad of [{ decision: 'APPROVED', note: '   ' }, { decision: 'MAYBE', note: 'x' }, { decision: 'REJECTED', note: 'x'.repeat(4001) }, { decision: 'REJECTED', note: undefined }]) {
    const r = await service.reviewVersion({ programId: 'p1', version, ...bad });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'GENESIS_NUTRITION_REVIEW_INVALID');
  }
  assert.equal(client.calls.rpc.length, before);
}

// 6. Errores del servidor: mensaje conocido, bandera de recarga y sin filtrar texto crudo.
{
  const stale = fakeClient({ rpcResult: { genesis_submit_nutrition_draft: { data: null, error: { message: 'GENESIS_NUTRITION_STALE_REVISION', code: 'P0001' } } } });
  const r = await createNutritionPlanService(stale).submitDraft({ programId: 'p', version: { id: 'v', draft_revision: 1 } });
  assert.deepEqual([r.ok, r.code, r.refresh], [false, 'GENESIS_NUTRITION_STALE_REVISION', true]);
  assert.equal(r.message, NUTRITION_ERROR_MESSAGES.GENESIS_NUTRITION_STALE_REVISION);
  const odd = fakeClient({ rpcResult: { genesis_select_nutrition_version: { data: null, error: { message: 'connection reset by peer 10.0.0.5' } } } });
  const o = await createNutritionPlanService(odd).selectVersion({ programId: 'p', plan: { selection_revision: 0 }, version: { id: 'v' } });
  assert.deepEqual([o.ok, o.code, o.refresh], [false, null, false]);
  assert.ok(!o.message.includes('10.0.0.5'));
}

// 7. Carga del estado: un fallo nunca se convierte en una lista vacía; permisos y alcance correctos.
{
  const base = { users_master: { role: 'COACH', account_status: 'ACTIVE' }, coaches_profile: { b2b_plan: 'ELITE' },
    athlete_programs: { id: 'prog-1', status: 'ACTIVE', service_focus: 'BOTH', ends_at: future },
    athlete_nutrition_plans: { id: 'plan-1', active_version_id: null, selection_revision: 0 },
    athlete_nutrition_plan_versions: [{ id: 'v1', version_number: 1, status: 'DRAFT' }] };
  const ok = fakeClient({ tables: base });
  const s = await createNutritionPlanService(ok).loadCoachState('athlete-9');
  assert.equal(s.canManage, true);
  assert.equal(s.versions.length, 1);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_programs').filters[0], ['athlete_id', 'athlete-9']);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_nutrition_plans').filters[0], ['program_id', 'prog-1']);
  assert.deepEqual(ok.calls.from.find((c) => c.table === 'athlete_nutrition_plan_versions').filters[0], ['plan_id', 'plan-1']);

  for (const table of ['users_master', 'athlete_programs', 'athlete_nutrition_plans', 'athlete_nutrition_plan_versions']) {
    await assert.rejects(() => createNutritionPlanService(fakeClient({ tables: base, failTable: table })).loadCoachState('a'), /secreto-interno/, table);
  }
  await assert.rejects(() => createNutritionPlanService(fakeClient({ tables: base, user: null })).loadCoachState('a'));

  const ignicion = await createNutritionPlanService(fakeClient({ tables: { ...base, coaches_profile: { b2b_plan: 'IGNICION' } } })).loadCoachState('a');
  assert.equal(ignicion.canManage, false);
  const admin = await createNutritionPlanService(fakeClient({ tables: { ...base, users_master: { role: 'SUPER_ADMIN', account_status: 'ACTIVE' } } })).loadCoachState('a');
  assert.equal(admin.canManage, true);
  const suspended = await createNutritionPlanService(fakeClient({ tables: { ...base, users_master: { role: 'COACH', account_status: 'SUSPENDED' } } })).loadCoachState('a');
  assert.equal(suspended.canManage, false);
  const noProgram = await createNutritionPlanService(fakeClient({ tables: { ...base, athlete_programs: null } })).loadCoachState('a');
  assert.deepEqual([noProgram.program, noProgram.plan, noProgram.versions], [null, null, []]);
  const noPlan = await createNutritionPlanService(fakeClient({ tables: { ...base, athlete_nutrition_plans: null } })).loadCoachState('a');
  assert.deepEqual([noPlan.plan, noPlan.versions], [null, []]);
}


// 8. Editor de borrador: zonas horarias, validación, payload exacto del contrato y round trip.
{
  // Zonas: solo identificadores IANA que el motor reconoce sin alias; la zona del dispositivo es solo una sugerencia.
  for (const ok of ['UTC', 'America/New_York', 'Europe/Madrid', 'America/Argentina/Buenos_Aires', 'America/Buenos_Aires', 'Asia/Kolkata', 'Asia/Calcutta', 'US/Eastern']) assert.equal(isValidTimeZone(ok), true, ok);
  for (const bad of ['', ' ', 'Mars/Base', 'america/new_york', 'America/new_york', 'America/New_York ', 'utc', null, undefined, 5, 'x'.repeat(101)]) assert.equal(isValidTimeZone(bad), false, String(bad));
  const zones = listTimeZones(['America/Bogota', 'Mars/Base']);
  assert.equal(zones[0], 'UTC');
  assert.ok(zones.includes('America/New_York') && zones.includes('America/Bogota') && !zones.includes('Mars/Base'));
  assert.equal(new Set(zones).size, zones.length, 'sin duplicados');
  assert.ok(deviceTimeZone() === null || isValidTimeZone(deviceTimeZone()));

  const meal = (dayType, title, items) => ({ dayType, title, localTime: '', instructions: '', items });
  const item = (over = {}) => ({ foodName: 'Avena', quantity: '80', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '', ...over });
  const valid = () => ({
    title: 'Plan base', timeZone: 'America/New_York', startsOn: '2026-11-20', endsOn: '', calories: '2000', protein: '150', carbs: '200', fat: '60', note: '',
    meals: [meal('EVERY_DAY', 'Desayuno', [item()])],
  });
  assert.deepEqual(validateDraftForm(valid()), []);
  assert.deepEqual(validateDraftForm(emptyDraftForm()).map((e) => e.field).sort(),
    ['calories', 'carbs', 'fat', 'meals.0.items.0.foodName', 'meals.0.items.0.quantity', 'meals.0.title', 'protein', 'startsOn', 'timeZone', 'title'].sort());
  const fieldsOf = (mut) => { const f = valid(); mut(f); return validateDraftForm(f).map((e) => e.field); };
  assert.deepEqual(fieldsOf((f) => { f.timeZone = ''; }), ['timeZone'], 'la zona horaria es obligatoria y no se rellena sola');
  assert.deepEqual(fieldsOf((f) => { f.timeZone = 'Mars/Base'; }), ['timeZone']);
  assert.deepEqual(fieldsOf((f) => { f.title = '   '; }), ['title']);
  assert.deepEqual(fieldsOf((f) => { f.startsOn = '2026-02-30'; }), ['startsOn'], 'fecha inexistente');
  assert.deepEqual(fieldsOf((f) => { f.endsOn = '2026-11-20'; }), ['endsOn'], 'el fin debe ser posterior al inicio');
  assert.deepEqual(fieldsOf((f) => { f.endsOn = '2026-11-21'; }), []);
  assert.deepEqual(fieldsOf((f) => { f.calories = '0'; }), ['calories'], 'las calorías objetivo deben ser > 0');
  assert.deepEqual(fieldsOf((f) => { f.protein = '-1'; }), ['protein']);
  assert.deepEqual(fieldsOf((f) => { f.carbs = ''; }), ['carbs'], 'los objetivos son obligatorios para poder aprobar');
  assert.deepEqual(fieldsOf((f) => { f.fat = '1000001'; }), ['fat']);
  assert.deepEqual(fieldsOf((f) => { f.meals = []; }), ['meals']);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items = []; }), ['meals.0.items']);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].localTime = '25:00'; }), ['meals.0.localTime']);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].localTime = '07:30'; }), []);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items[0].quantity = '0'; }), ['meals.0.items.0.quantity']);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items[0].unit = 'SERVING'; }), ['meals.0.items.0.portion'], 'porción u unidad exigen descripción');
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items[0].unit = 'SERVING'; f.meals[0].items[0].portion = '1 taza'; }), []);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items[0].protein = 'abc'; }), ['meals.0.items.0.protein']);
  assert.deepEqual(fieldsOf((f) => { f.meals[0].items[0].protein = '12,5'; }), [], 'coma decimal aceptada');
  assert.deepEqual(fieldsOf((f) => { f.meals = Array.from({ length: 21 }, (_, i) => meal('EVERY_DAY', `C${i}`, [item()])); }), ['meals.20.dayType'], 'máximo 20 por tipo de día');

  // Avisos no bloqueantes.
  assert.deepEqual(draftWarnings(valid()), []);
  const onlyTraining = valid(); onlyTraining.meals[0].dayType = 'TRAINING_DAY';
  assert.equal(draftWarnings(onlyTraining).length, 1);
  assert.deepEqual(validateDraftForm(onlyTraining), [], 'el aviso no bloquea');

  // Payload: claves y numeración exactas del contrato; nutrientes vacíos = desconocido (se omiten), nunca 0.
  const f = valid();
  f.endsOn = '2026-12-31';
  f.meals = [
    meal('EVERY_DAY', 'Desayuno', [item({ calories: '300', protein: '10,5' }), item({ foodName: 'Leche', quantity: '1', unit: 'SERVING', portion: '1 taza', preparation: 'fría' })]),
    meal('TRAINING_DAY', 'Pre-entreno', [item({ foodName: 'Banano', quantity: '1', unit: 'UNIT', portion: 'mediano', fat: '0' })]),
    meal('EVERY_DAY', 'Almuerzo', [item({ foodName: 'Arroz' })]),
  ];
  f.meals[0].localTime = '07:30';
  const p = draftFormToPayload(f);
  assert.deepEqual(Object.keys(p).sort(), ['ends_on', 'meals', 'plan_note', 'starts_on', 'target_calories_kcal', 'target_carbs_g', 'target_fat_g', 'target_protein_g', 'time_zone', 'title']);
  assert.deepEqual([p.target_calories_kcal, p.target_protein_g, p.target_carbs_g, p.target_fat_g], [2000, 150, 200, 60]);
  assert.deepEqual(p.meals.map((m) => [m.day_type, m.meal_number]), [['EVERY_DAY', 1], ['TRAINING_DAY', 1], ['EVERY_DAY', 2]], 'numeración por tipo de día');
  assert.deepEqual(Object.keys(p.meals[0]).sort(), ['day_type', 'instructions', 'items', 'local_time', 'meal_number', 'title', 'week_day']);
  assert.equal('local_time' in p.meals[1], false, 'sin hora no se envía la clave');
  assert.deepEqual(p.meals[0].items[0], { position: 1, food_name: 'Avena', quantity: 80, quantity_unit: 'G', nutrient_source: 'COACH_DECLARED', calories_kcal: 300, protein_g: 10.5 });
  assert.equal('carbs_g' in p.meals[0].items[0], false, 'nutriente vacío = desconocido, no cero');
  assert.deepEqual(p.meals[0].items[1], { position: 2, food_name: 'Leche', quantity: 1, quantity_unit: 'SERVING', nutrient_source: 'COACH_DECLARED', portion_description: '1 taza', preparation: 'fría' });
  assert.equal(p.meals[1].items[0].fat_g, 0, 'un cero explícito se conserva como cero');
  const catalogForm = valid();
  catalogForm.meals[0].items[0] = { ...item({ quantity: '120', calories: '198', protein: '37.2', carbs: '0', fat: '4.28' }),
    foodName: 'Pechuga de pollo cocida', nutrientSource: 'FOOD_CATALOG', sourceReference: 'USDA_FDC:171477' };
  assert.deepEqual(draftFormToPayload(catalogForm).meals[0].items[0], {
    position: 1, food_name: 'Pechuga de pollo cocida', quantity: 120, quantity_unit: 'G', nutrient_source: 'FOOD_CATALOG',
    source_reference: 'USDA_FDC:171477', calories_kcal: 198, protein_g: 37.2, carbs_g: 0, fat_g: 4.28,
  }, 'la referencia USDA llega al contrato y no se presenta como dato manual');
  catalogForm.meals[0].items[0].sourceReference = '';
  assert.equal(draftFormToPayload(catalogForm).meals[0].items[0].nutrient_source, 'COACH_DECLARED', 'sin referencia verificable vuelve a dato manual');
  // Claves del contrato A2.2 (las demás las rechaza el servidor con PAYLOAD_FIELD_INVALID).
  const ALLOWED = new Set(['title', 'time_zone', 'starts_on', 'ends_on', 'target_calories_kcal', 'target_protein_g', 'target_carbs_g', 'target_fat_g', 'plan_note', 'meals']);
  const ALLOWED_MEAL = new Set(['week_day', 'day_type', 'meal_number', 'title', 'local_time', 'instructions', 'items']);
  const ALLOWED_ITEM = new Set(['position', 'food_name', 'quantity', 'quantity_unit', 'portion_description', 'preparation', 'calories_kcal', 'protein_g', 'carbs_g', 'fat_g', 'nutrient_source', 'source_reference']);
  assert.ok(Object.keys(p).every((k) => ALLOWED.has(k)));
  for (const m of p.meals) {
    assert.ok(Object.keys(m).every((k) => ALLOWED_MEAL.has(k)));
    for (const i of m.items) assert.ok(Object.keys(i).every((k) => ALLOWED_ITEM.has(k)));
  }

  // Round trip: lo guardado vuelve al formulario con el mismo contenido (orden por tipo de día y posición).
  const saved = versionToDraftForm(
    { title: 'Plan base', time_zone: 'America/New_York', starts_on: '2026-11-20', ends_on: '2026-12-31', target_calories_kcal: 2000, target_protein_g: 150, target_carbs_g: 200, target_fat_g: 60, plan_note: '' },
    p.meals.map((m, idx) => ({ ...m, local_time: m.local_time ? `${m.local_time}:00` : null, items: m.items.map((i) => ({ ...i, portion_description: i.portion_description ?? null, preparation: i.preparation ?? '', calories_kcal: i.calories_kcal ?? null, protein_g: i.protein_g ?? null, carbs_g: i.carbs_g ?? null, fat_g: i.fat_g ?? null })), id: `m${idx}` })).reverse(),
  );
  // Al recuperar, las comidas se ordenan por tipo de día y número; el contenido es el mismo.
  const dayRank = { EVERY_DAY: 0, TRAINING_DAY: 1, REST_DAY: 2 };
  const normalized = { ...p, meals: [...p.meals].sort((x, y) => (dayRank[x.day_type] - dayRank[y.day_type]) || (x.meal_number - y.meal_number)) };
  assert.deepEqual(draftFormToPayload(saved), normalized, 'el formulario recuperado produce el mismo contenido');
}

// 9. saveDraft: no llama al servidor con datos inválidos; parámetros y revisión exactos.
{
  const form = { title: 'Plan', timeZone: 'America/New_York', startsOn: '2026-11-20', endsOn: '', calories: '2000', protein: '150', carbs: '200', fat: '60', note: '',
    meals: [{ dayType: 'EVERY_DAY', title: 'Desayuno', localTime: '', instructions: '', items: [{ foodName: 'Avena', quantity: '80', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '' }] }] };
  const client = fakeClient({ rpcResult: { genesis_save_nutrition_draft: { data: { version_id: 'v9', draft_revision: 1, status: 'DRAFT' }, error: null } } });
  const service = createNutritionPlanService(client);

  const invalid = await service.saveDraft({ programId: 'p1', form: { ...form, timeZone: '' } });
  assert.equal(invalid.ok, false);
  assert.deepEqual(invalid.validation.map((e) => e.field), ['timeZone']);
  assert.equal(client.calls.rpc.length, 0, 'un formulario inválido no llega al servidor');

  const created = await service.saveDraft({ programId: 'p1', form });
  assert.equal(created.ok, true);
  assert.equal(client.calls.rpc[0].name, 'genesis_save_nutrition_draft');
  assert.deepEqual([client.calls.rpc[0].params.p_program_id, client.calls.rpc[0].params.p_version_id, client.calls.rpc[0].params.p_expected_revision], ['p1', null, null]);
  assert.equal(client.calls.rpc[0].params.p_payload.time_zone, 'America/New_York');

  await service.saveDraft({ programId: 'p1', versionId: 'v9', expectedRevision: 4, form });
  assert.deepEqual([client.calls.rpc[1].params.p_version_id, client.calls.rpc[1].params.p_expected_revision], ['v9', 4]);
  // Al editar, sin revisión esperada no se llama al servidor: se trata como revisión obsoleta.
  const noRev = await service.saveDraft({ programId: 'p1', versionId: 'v9', form });
  assert.deepEqual([noRev.ok, noRev.code, noRev.refresh], [false, 'GENESIS_NUTRITION_STALE_REVISION', true]);
  assert.equal(client.calls.rpc.length, 2);

  // Errores del servidor del guardado, con mensaje conocido.
  for (const [code, refresh] of [['GENESIS_NUTRITION_STALE_REVISION', true], ['GENESIS_NUTRITION_TIME_ZONE_INVALID', false], ['GENESIS_NUTRITION_COACH_FORBIDDEN', false], ['GENESIS_NUTRITION_PROGRAM_NOT_WRITABLE', false]]) {
    const failing = createNutritionPlanService(fakeClient({ rpcResult: { genesis_save_nutrition_draft: { data: null, error: { message: code, code: 'P0001' } } } }));
    const r = await failing.saveDraft({ programId: 'p1', form });
    assert.deepEqual([r.ok, r.code, r.refresh, r.message], [false, code, refresh, NUTRITION_ERROR_MESSAGES[code]], code);
  }
  const check = createNutritionPlanService(fakeClient({ rpcResult: { genesis_save_nutrition_draft: { data: null, error: { message: 'new row violates check constraint "athlete_nutrition_x"', code: '23514' } } } }));
  const c = await check.saveDraft({ programId: 'p1', form });
  assert.deepEqual([c.ok, c.code, c.refresh], [false, null, false]);
  assert.ok(c.message.includes('límites') && !c.message.includes('athlete_nutrition'));
}

// 10. loadDraftForm: consultas acotadas a la versión y fallo explícito (nunca un formulario vacío).
{
  const tables = {
    athlete_nutrition_plan_versions: { id: 'v1', status: 'DRAFT', draft_revision: 3, title: 'Plan', time_zone: 'UTC', starts_on: '2026-11-20', ends_on: null, target_calories_kcal: 2000, target_protein_g: 150, target_carbs_g: 200, target_fat_g: 60, plan_note: 'n' },
    athlete_nutrition_meals: [{ id: 'm1', day_type: 'EVERY_DAY', meal_number: 1, title: 'Desayuno', local_time: '08:00:00', instructions: '' }],
    athlete_nutrition_meal_items: [{ meal_id: 'm1', position: 1, food_name: 'Avena', quantity: 80, quantity_unit: 'G', portion_description: null, preparation: '', calories_kcal: null, protein_g: 10, carbs_g: null, fat_g: null }],
  };
  const client = fakeClient({ tables });
  const r = await createNutritionPlanService(client).loadDraftForm('v1');
  assert.deepEqual([r.status, r.revision, r.form.timeZone, r.form.meals[0].localTime, r.form.meals[0].items[0].quantity, r.form.meals[0].items[0].calories, r.form.meals[0].items[0].protein], ['DRAFT', 3, 'UTC', '08:00', '80', '', '10']);
  assert.deepEqual(client.calls.from.find((c) => c.table === 'athlete_nutrition_plan_versions').filters[0], ['id', 'v1']);
  assert.deepEqual(client.calls.from.find((c) => c.table === 'athlete_nutrition_meals').filters[0], ['version_id', 'v1']);
  assert.deepEqual(client.calls.from.find((c) => c.table === 'athlete_nutrition_meal_items').filters[0], ['meal_id', ['m1']]);
  for (const failTable of ['athlete_nutrition_plan_versions', 'athlete_nutrition_meals', 'athlete_nutrition_meal_items']) {
    await assert.rejects(() => createNutritionPlanService(fakeClient({ tables, failTable })).loadDraftForm('v1'), /secreto-interno/, failTable);
  }
  await assert.rejects(() => createNutritionPlanService(fakeClient({ tables: { ...tables, athlete_nutrition_plan_versions: null } })).loadDraftForm('v1'), /no encontrada/);
}

// 7b. Versión SELECCIONADA frente a EFECTIVA/VIGENTE: la selección (active_version_id) por sí sola no afirma que el atleta la vea.
{
  const plan = { id: 'plan-1', active_version_id: 'v2', selection_revision: 3 };
  const eff = (state, extra = {}) => ({ state, selected_version_id: 'v2', ...extra });
  assert.deepEqual(describeSelection({ plan: null, effective: null }), { kind: 'NONE', selectedId: null, serverState: null }, 'sin plan: nada seleccionado');
  assert.equal(describeSelection({ plan: { id: 'p', active_version_id: null }, effective: eff('NO_SELECTION') }).kind, 'NONE', 'sin selección: nada seleccionado');
  // Seleccionada y efectiva (el servidor dice EFFECTIVE para la misma versión).
  assert.equal(describeSelection({ plan, effective: eff('EFFECTIVE') }).kind, 'EFFECTIVE');
  // Seleccionada pero futura / vencida: el estado lo da el servidor, no se calcula aquí.
  assert.equal(describeSelection({ plan, effective: eff('VERSION_SCHEDULED') }).kind, 'VERSION_SCHEDULED');
  assert.equal(describeSelection({ plan, effective: eff('VERSION_EXPIRED') }).kind, 'VERSION_EXPIRED');
  // Programa no efectivo: seleccionada, pero el atleta no la ve; cada estado del servidor con su motivo.
  for (const state of ['PROGRAM_SCHEDULED', 'PROGRAM_PENDING', 'PROGRAM_PAUSED', 'PROGRAM_EXPIRED', 'PROGRAM_CANCELLED', 'PROGRAM_UNAVAILABLE']) {
    const r = describeSelection({ plan, effective: eff(state) });
    assert.equal(r.kind, 'PROGRAM_NOT_EFFECTIVE', state);
    assert.ok(typeof r.reason === 'string' && r.reason.length > 5, `${state}: motivo legible`);
  }
  // En vigencia pero sin comidas para el tipo de día consultado: no se dice «vigente» a secas.
  assert.equal(describeSelection({ plan, effective: eff('NO_MEALS_FOR_DAY') }).kind, 'EFFECTIVE_NO_MEALS');
  // Datos no disponibles o no confiables: UNKNOWN (se muestra «seleccionada», sin inventar estado).
  for (const [name, effective] of [['null', null], ['undefined', undefined], ['sin state', {}], ['state no texto', { state: 7 }], ['estado desconocido', eff('ALGO_NUEVO')],
    ['NO_SELECTION con selección', eff('NO_SELECTION')], ['otra versión (cambió la selección)', { state: 'EFFECTIVE', selected_version_id: 'v9' }], ['no nutrición', eff('PROGRAM_NOT_NUTRITION')]]) {
    assert.equal(describeSelection({ plan, effective }).kind, 'UNKNOWN', name);
  }
  assert.equal(describeSelection({ plan, effective: { state: 'EFFECTIVE', selected_version_id: 'v9' } }).kind === 'EFFECTIVE', false, 'una respuesta de otra versión nunca cuenta como vigente');

  // loadCoachState: consulta la autoridad del servidor solo si hay selección, y un fallo no rompe el panel.
  const base = { users_master: { role: 'COACH', account_status: 'ACTIVE' }, coaches_profile: { b2b_plan: 'ELITE' },
    athlete_programs: { id: 'prog-1', status: 'ACTIVE', service_focus: 'BOTH', ends_at: future },
    athlete_nutrition_plans: { id: 'plan-1', active_version_id: 'v2', selection_revision: 1 },
    athlete_nutrition_plan_versions: [{ id: 'v2', version_number: 2, status: 'APPROVED' }] };
  const served = fakeClient({ tables: base, rpcResult: { genesis_get_effective_nutrition_plan: { data: { state: 'VERSION_EXPIRED', selected_version_id: 'v2' }, error: null } } });
  const withSel = await createNutritionPlanService(served).loadCoachState('a');
  assert.deepEqual(served.calls.rpc.map((c) => c.name), ['genesis_get_effective_nutrition_plan']);
  assert.deepEqual(served.calls.rpc[0].params, { p_program_id: 'prog-1', p_day_type: 'EVERY_DAY' });
  assert.equal(describeSelection({ plan: withSel.plan, effective: withSel.effective }).kind, 'VERSION_EXPIRED');
  const rpcError = fakeClient({ tables: base, rpcResult: { genesis_get_effective_nutrition_plan: { data: null, error: new Error('GENESIS_NUTRITION_PROGRAM_FORBIDDEN secreto-interno') } } });
  const failed = await createNutritionPlanService(rpcError).loadCoachState('a');
  assert.equal(failed.effective, null, 'un error de la RPC deja la vigencia como no disponible');
  assert.equal(failed.versions.length, 1, 'y el resto del estado se conserva');
  assert.equal(describeSelection({ plan: failed.plan, effective: failed.effective }).kind, 'UNKNOWN');
  const throwing = { ...fakeClient({ tables: base }), rpc: async () => { throw new Error('red caída'); } };
  assert.equal((await createNutritionPlanService(throwing).loadCoachState('a')).effective, null, 'una excepción de red tampoco rompe el panel');
  const none = fakeClient({ tables: { ...base, athlete_nutrition_plans: { id: 'plan-1', active_version_id: null, selection_revision: 0 } } });
  const noSel = await createNutritionPlanService(none).loadCoachState('a');
  assert.equal(none.calls.rpc.length, 1, 'F2: sin versión seleccionada también se consulta (puede haber programadas)');
  assert.equal(describeSelection({ plan: noSel.plan, effective: noSel.effective }).kind, 'NONE');

  // El panel usa la autoridad del servidor y no llama «vigente» a la sola selección.
  const panel = readFileSync(new URL('../src/components/NutritionVersionsPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /describeSelection\(\{ plan, effective: data\.effective \}\)/, 'el panel traduce el estado con describeSelection');
  assert.doesNotMatch(panel, /Versión vigente:/, 'el panel ya no afirma «Versión vigente» por active_version_id');
  assert.doesNotMatch(panel, /como vigente/, 'ni «seleccionar como vigente»');
  assert.match(panel, /selection\.kind === 'EFFECTIVE' \? uiText\("Vigente", locale\) : uiText\("Seleccionada", locale\)/, 'la insignia «Vigente» exige el estado EFFECTIVE del servidor');
  for (const word of ['versión futura', 'versión vencida', 'no se pudo comprobar su vigencia']) assert.ok(panel.includes(word), `el panel explica: ${word}`);
}

console.log('GENESIS_NUTRITION_PLAN_SERVICE_PASS');

const surveySeed = { pending: false, latest: { revision: 2, answeredAt: '2026-11-28', answers: {
 goal: 'Objetivo revisado', foods: 'Pollo, arroz, lentejas, avena', allergies: 'Lácteos',
 avoid: 'Leche', schedule: 'Mañana y tarde', meals: '2', activityLevel: 'MODERATE', trainingSessions: '4',
} }, profile: { age: 30, weight: 70, height: 170, gender: 'Masculino', goal: 'RECOMPOSITION' } };
const surveyForm = surveyDraft(surveySeed);
assert.equal(surveyForm.meals.length, 14);
assert.equal(surveyForm.meals[0].items[0].foodName, 'Pollo');
assert.equal(surveyForm.meals[0].items[0].quantity, '1');
assert.equal(surveyForm.meals[0].weekDay, 1);
assert.ok(Number(surveyForm.calories) > 0);
assert.ok(surveyForm.note.includes('Lácteos'));
// F1: el objetivo vigente sale del contrato (código RECOMPOSITION); un objetivo no reconocido no se trata como mantenimiento.
assert.ok(surveyForm.note.includes('Objetivo vigente (perfil): Recomposición corporal'));
const unknownGoalForm = surveyDraft({ ...surveySeed, profile: { ...surveySeed.profile, goal: 'Recomposición corporal' } });
assert.equal(unknownGoalForm.calories, '', 'objetivo no reconocido: sin cifras inventadas');
assert.ok(unknownGoalForm.note.includes('no es uno de los cuatro objetivos'));
assert.equal(surveyDraft({ ...surveySeed, pending: true }), null);

const chickenCatalog = [{ sourceCode: 'USDA_FDC:171477', name: 'Pechuga de pollo cocida', description: 'Chicken breast', aliases: ['pollo', 'pechuga de pollo'],
  defaultGrams: 120, basisGrams: 100, calories: 165, protein: 31, carbs: 0, fat: 3.57 }];
assert.equal(matchCatalogFood('POLLO', chickenCatalog)?.sourceCode, 'USDA_FDC:171477');
assert.equal(matchCatalogFood('pechuga de pollo', chickenCatalog)?.sourceCode, 'USDA_FDC:171477');
assert.equal(matchCatalogFood('alimento inexistente', chickenCatalog), null);
assert.deepEqual(nutrientsForGrams(chickenCatalog[0], 120), { calories: '198', protein: '37.2', carbs: '0', fat: '4.28' });
assert.deepEqual(catalogFoodToDraftItem(chickenCatalog[0]), {
  foodName: 'Pechuga de pollo cocida', quantity: '120', unit: 'G', portion: '120 g · peso comestible según referencia', preparation: '',
  calories: '198', protein: '37.2', carbs: '0', fat: '4.28', nutrientSource: 'FOOD_CATALOG', sourceReference: 'USDA_FDC:171477', catalogBase: chickenCatalog[0],
});
const catalogSurvey = surveyDraft({ ...surveySeed, latest: { ...surveySeed.latest, answers: { ...surveySeed.latest.answers, foods: 'pollo', meals: '2' } } }, chickenCatalog);
assert.equal(catalogSurvey.meals[0].items[0].nutrientSource, 'FOOD_CATALOG');
assert.equal(catalogSurvey.meals[0].items[0].quantity, '120');
assert.equal(catalogSurvey.meals[0].items[0].protein, '37.2');
assert.ok(catalogSurvey.note.includes('1 de 1 alimentos reconocidos'));

const restrictions = parseNutritionRestrictions({ allergies: 'Lácteos y maní', avoid: 'arroz, banano' });
assert.deepEqual(restrictions.allergenTags.sort(), ['MILK', 'PEANUT']);
assert.deepEqual(restrictions.avoidTerms, ['arroz', 'banano']);
const optimizerCatalog = [
  { sourceCode: 'P', name: 'Pollo', description: '', aliases: ['pollo'], category: 'PROTEIN', allergens: [], defaultGrams: 100, basisGrams: 100, calories: 165, protein: 25, carbs: 0, fat: 5 },
  { sourceCode: 'T', name: 'Pavo', description: '', aliases: ['pavo'], category: 'PROTEIN', allergens: [], defaultGrams: 100, basisGrams: 100, calories: 159, protein: 25, carbs: 0, fat: 5 },
  { sourceCode: 'C', name: 'Arroz', description: '', aliases: ['arroz'], category: 'CARBOHYDRATE', allergens: [], defaultGrams: 100, basisGrams: 100, calories: 130, protein: 0, carbs: 25, fat: 0 },
  { sourceCode: 'F', name: 'Aceite', description: '', aliases: ['aceite'], category: 'FAT', allergens: [], defaultGrams: 20, basisGrams: 100, calories: 884, protein: 0, carbs: 0, fat: 100 },
  { sourceCode: 'M', name: 'Leche', description: '', aliases: ['leche'], category: 'DAIRY', allergens: ['MILK'], defaultGrams: 200, basisGrams: 100, calories: 61, protein: 3, carbs: 5, fat: 3 },
];
assert.deepEqual(foodRestrictionConflicts(optimizerCatalog[4], restrictions), ['ALLERGEN:MILK']);
assert.deepEqual(foodRestrictionConflicts(optimizerCatalog[2], restrictions), ['AVOID:arroz']);
assert.deepEqual(safeFoodSubstitutions(optimizerCatalog[0], optimizerCatalog, restrictions).map((food) => food.sourceCode), ['T']);
const optimizerForm = { calories: '1500', protein: '100', carbs: '150', fat: '50', surveyRestrictions: parseNutritionRestrictions({}), meals: [1, 2].map((n) => ({
  weekDay: 1, dayType: 'EVERY_DAY', title: `Comida ${n}`, items: ['P', 'C', 'F'].map((code) => catalogFoodToDraftItem(optimizerCatalog.find((food) => food.sourceCode === code))),
})) };
const optimized = optimizeNutritionDraft(optimizerForm, optimizerCatalog);
assert.equal(optimized.optimized, true);
assert.equal(optimized.conflicts.length, 0);
assert.equal(optimized.days.length, 1);
assert.equal(optimized.days[0].withinTolerance, true);
assert.ok(optimized.form.meals[0].items.every((item) => Number(item.quantity) % 5 === 0));
assert.equal(nutritionDayTotals(optimized.form)[0].protein, optimized.days[0].protein);
const conflictForm = structuredClone(optimizerForm);
conflictForm.surveyRestrictions = parseNutritionRestrictions({ allergies: 'leche' });
conflictForm.meals[0].items.push(catalogFoodToDraftItem(optimizerCatalog[4]));
const blocked = optimizeNutritionDraft(conflictForm, optimizerCatalog);
assert.equal(blocked.optimized, false);
assert.equal(blocked.conflicts[0].sourceCode, 'M');
const restrictedSurveySeed = { ...surveySeed, latest: { ...surveySeed.latest, answers: { ...surveySeed.latest.answers, foods: 'leche, arroz', allergies: 'lácteos', avoid: '', meals: '2' } } };
const restrictedProposal = surveyDraft(restrictedSurveySeed, optimizerCatalog);
assert.ok(restrictedProposal.meals.every((meal) => meal.items.every((item) => item.sourceReference !== 'M')));
assert.deepEqual(restrictedProposal.excludedFoods, ['leche']);
assert.equal(surveyDraft({ ...restrictedSurveySeed, latest: { ...restrictedSurveySeed.latest, answers: { ...restrictedSurveySeed.latest.answers, foods: 'leche' } } }, optimizerCatalog), null);

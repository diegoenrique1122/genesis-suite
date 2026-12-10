// F7.4 de diciembre (entregable B) · Cuestionario de selección: SOLO interfaz. Las opciones componen el mismo texto que la
// persona escribiría y El Arquitecto lo interpreta igual. Se prueba contra la semilla real del catálogo (20261129041502 y
// alérgenos de 20261129044929), el motor (parseNutritionRestrictions, foodRestrictionConflicts, matchCatalogFood,
// buildWeeklyProposal), el contrato del servidor (expresiones de las migraciones), el catálogo EN y los textos ES/EN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTIVITY_CHOICES, ALLERGY_CHOICES, AVOID_CHOICES, EXPERIENCE_CHOICES, FOOD_CHOICES, MEAL_CHOICES, NONE_LABEL, QUESTION_BLOCKS,
  SESSION_MINUTE_CHOICES, SESSION_QUICK, TRAINING_DAY_CHOICES, activityLabel, activitySessionsNote, blockOf, choiceFieldState,
  choiceFieldText, choiceLabel, composeChoices, goalCards, isExplicitNone, normalizeChoice, parseChoices, questionErrors,
  questionnaireText, summaryBlocks, summaryValue, validMinutes, validSessions,
} from '../../src/utils/questionnaireChoices.js';
import { QUESTION_SPECS, needsAllergyReview, validPrevious } from '../../src/components/questionnaire/questionSpecs.js';
import { ALLERGEN_TAGS, foodRestrictionConflicts, parseNutritionRestrictions } from '../../src/utils/nutritionOptimizer.js';
import { matchCatalogFood } from '../../src/utils/nutritionCatalog.js';
import { buildWeeklyProposal } from '../../src/utils/nutritionProposal.js';
import { ACTIVITY_LEVELS, MEAL_OPTIONS, missingNutritionFields } from '../../src/utils/evaluationContract.js';
import { GOAL_CODES, GOAL_LABELS } from '../../src/utils/goalContract.js';
import { EN_INTERFACE } from '../../src/i18n/interfaceCatalog.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const LOCALES = ['es', 'en'];
const unquote = (text) => text.replace(/''/g, "'");
const quoted = (text) => [...text.matchAll(/'((?:[^']|'')*)'/g)].map((match) => unquote(match[1]));

// Semilla real del catálogo verificado (las mismas filas que cargan el laboratorio y revisión).
function seedCatalog() {
  const seed = read('supabase/migrations/20261129041502_nutrition_verified_food_catalog.sql');
  const tags = read('supabase/migrations/20261129044929_nutrition_catalog_allergen_tags.sql');
  const allergens = new Map();
  for (const [, list, ids] of tags.matchAll(/set allergens = array\[([^\]]*)\] where fdc_id (?:=|in) \(?([\d,]+)\)?;/g)) {
    for (const id of ids.split(',')) allergens.set(Number(id), quoted(list));
  }
  const row = /^\('(USDA_FDC:\d+)',(\d+),'((?:[^']|'')*)','((?:[^']|'')*)',array\[([^\]]*)\],'([A-Z]+)',([\d.]+),([\d.]+),([\d.]+),([\d.]+),([\d.]+),/gm;
  return [...seed.matchAll(row)].map(([, sourceCode, fdcId, name, description, aliases, category, grams, calories, protein, carbs, fat]) => ({
    sourceCode, name: unquote(name), description: unquote(description), aliases: quoted(aliases), category,
    allergens: allergens.get(Number(fdcId)) || [], defaultGrams: Number(grams), basisGrams: 100,
    calories: Number(calories), protein: Number(protein), carbs: Number(carbs), fat: Number(fat),
  }));
}
const CATALOG = seedCatalog();
const excludedBy = (restrictions) => CATALOG.filter((food) => foodRestrictionConflicts(food, restrictions).length).map((food) => food.sourceCode);
const foodCode = (value) => matchCatalogFood(FOOD_CHOICES.find((choice) => choice.value === value).es, CATALOG).sourceCode;

test('alimentos: cada opción ES/EN es un alias exacto de un único alimento de la semilla y cada alimento tiene su opción', () => {
  assert.equal(CATALOG.length, 26, 'la semilla tiene 26 alimentos');
  assert.equal(FOOD_CHOICES.length, CATALOG.length);
  assert.equal(new Set(FOOD_CHOICES.map((choice) => choice.value)).size, FOOD_CHOICES.length);
  const GROUP = { PROTEIN: 'PROTEIN', DAIRY: 'PROTEIN', CARBOHYDRATE: 'CARB', FAT: 'FAT', FRUIT: 'PRODUCE', VEGETABLE: 'PRODUCE' };
  for (const locale of LOCALES) {
    const codes = FOOD_CHOICES.map((choice) => {
      const label = choiceLabel(choice, locale);
      const hits = CATALOG.filter((food) => [food.name, food.description, ...food.aliases]
        .some((value) => normalizeChoice(value) === normalizeChoice(label)));
      assert.equal(hits.length, 1, `${locale} «${label}»: un solo alimento`);
      assert.equal(matchCatalogFood(label, CATALOG)?.sourceCode, hits[0].sourceCode, `${locale} «${label}»: el motor lo reconoce`);
      assert.equal(choice.group, GROUP[hits[0].category], `${locale} «${label}»: grupo de su categoría`);
      return hits[0].sourceCode;
    });
    assert.equal(new Set(codes).size, CATALOG.length, `${locale}: una opción por alimento`);
  }
});

test('evitar: cada opción excluye exactamente su alimento de la semilla (ES y EN); «Suplementos de proteína» solo rechaza suplementos', () => {
  assert.deepEqual(AVOID_CHOICES.map((choice) => choice.value), [...FOOD_CHOICES.map((choice) => choice.value), 'SUPPLEMENTS']);
  for (const locale of LOCALES) {
    for (const choice of AVOID_CHOICES) {
      const text = composeChoices('avoid', { selected: [choice.value] }, locale);
      assert.equal(text, choiceLabel(choice, locale));
      const restrictions = parseNutritionRestrictions({ allergies: 'Ninguna', avoid: text });
      assert.deepEqual(restrictions.allergenTags, [], 'evitar no es una alergia');
      if (choice.value === 'SUPPLEMENTS') {
        assert.equal(restrictions.supplementPreference, 'DECLINED', locale);
        assert.deepEqual(restrictions.avoidTerms, [], 'no excluye alimentos');
        assert.deepEqual(excludedBy(restrictions), []);
      } else {
        assert.deepEqual(restrictions.avoidTerms, [normalizeChoice(text)], `${locale} «${text}»: el motor conserva el término`);
        assert.deepEqual(excludedBy(restrictions), [foodCode(choice.value)], `${locale} «${text}»: excluye solo su alimento`);
        assert.equal(restrictions.supplementPreference, null);
      }
    }
  }
  // Por qué la opción EN de la papa es «Potatoes»: «Potato» excluiría también la batata («Sweet potato»).
  assert.equal(excludedBy(parseNutritionRestrictions({ avoid: 'Potato' })).length, 2);
  // Las familias no se ofrecen como opción: «pescado» no excluye el atún del catálogo (se escriben en «Otro», como siempre).
  assert.deepEqual(excludedBy(parseNutritionRestrictions({ avoid: 'pescado' })), [foodCode('SALMON')]);
});

test('alergias: cada opción marca su alérgeno sin dejar nada por aclarar y excluye los alimentos con ese alérgeno', () => {
  assert.deepEqual(ALLERGY_CHOICES.map((choice) => choice.value), [...ALLERGEN_TAGS], 'los diez alérgenos del motor, en su orden');
  const serverTags = quoted(/allergens <@ array\[([^\]]*)\]/.exec(read('supabase/migrations/20261129044929_nutrition_catalog_allergen_tags.sql'))[1]);
  assert.deepEqual(serverTags, [...ALLERGEN_TAGS], 'los mismos que admite el catálogo del servidor');
  for (const locale of LOCALES) {
    for (const choice of ALLERGY_CHOICES) {
      const text = composeChoices('allergies', { selected: [choice.value] }, locale);
      const parsed = parseNutritionRestrictions({ allergies: text });
      // «Shellfish» contiene «fish»: el motor marca también FISH, exactamente igual que si se escribe a mano.
      const expected = locale === 'en' && choice.value === 'SHELLFISH' ? ['FISH', 'SHELLFISH'] : [choice.value];
      assert.deepEqual(parsed.allergenTags, expected, `${locale} «${text}»`);
      assert.deepEqual(parsed.unrecognizedAllergies, [], `${locale} «${text}»: nada por aclarar`);
      assert.equal(needsAllergyReview(text), false);
      assert.deepEqual(parsed.avoidTerms, [], 'una alergia no es un alimento a evitar');
      const withTag = CATALOG.filter((food) => food.allergens.some((tag) => expected.includes(tag))).map((food) => food.sourceCode);
      assert.deepEqual(excludedBy(parsed), withTag, `${locale} «${text}»: excluye los alimentos con ese alérgeno`);
    }
    const all = parseNutritionRestrictions({ allergies: composeChoices('allergies', { selected: ALLERGY_CHOICES.map((choice) => choice.value) }, locale) });
    assert.deepEqual(all.allergenTags, [...ALLERGEN_TAGS]);
    assert.deepEqual(all.unrecognizedAllergies, []);
  }
  assert.deepEqual(parseNutritionRestrictions({ allergies: 'shellfish' }).allergenTags, ['FISH', 'SHELLFISH'], 'misma regla al escribirlo');
});

test('«Ninguna» es explícita y exclusiva; vacío nunca equivale a «ninguna»; una alergia declarada gana a «Ninguna»', () => {
  assert.equal(composeChoices('allergies', { none: true }, 'es'), 'Ninguna');
  assert.equal(composeChoices('allergies', { none: true }, 'en'), 'None');
  assert.equal(composeChoices('avoid', { none: true }, 'es'), 'Ninguno');
  assert.equal(composeChoices('avoid', { none: true }, 'en'), 'None');
  assert.equal(NONE_LABEL.foods, undefined, 'alimentos no ofrece «ninguno»');
  assert.equal(composeChoices('foods', { none: true }, 'es'), '');
  assert.equal(composeChoices('allergies', {}, 'es'), '', 'sin elegir nada no se escribe «ninguna»');
  assert.equal(composeChoices('allergies', { none: true, selected: ['PEANUT'] }, 'es'), 'Maní', 'nunca «ninguna» encima de una alergia');
  assert.equal(composeChoices('allergies', { none: true, other: 'kiwi' }, 'es'), 'kiwi');
  for (const text of ['Ninguna', 'Ninguno', 'None']) {
    const parsed = parseNutritionRestrictions({ allergies: text, avoid: text });
    assert.deepEqual([parsed.allergenTags, parsed.unrecognizedAllergies, parsed.avoidTerms], [[], [], []], text);
    assert.equal(needsAllergyReview(text), false);
  }
  const t = questionnaireText('es');
  assert.equal(questionErrors({ allergies: '' }, ['allergies'], 'es').allergies, t.allergyRequired, 'vacío = sin responder');
  assert.equal(questionErrors({ allergies: '   ' }, ['allergies'], 'es').allergies, t.allergyRequired);
  assert.deepEqual(questionErrors({ allergies: 'Ninguna' }, ['allergies'], 'es'), {});
  assert.deepEqual(questionErrors({ avoid: '' }, ['avoid'], 'es'), {}, '«evitar» sigue siendo opcional');
  assert.equal(isExplicitNone(''), false);
  assert.equal(isExplicitNone('  N/A '), true);
  // El conjunto «ninguna» es el mismo en el motor, en el servidor y en el cuestionario (este sin la cadena vacía).
  const setOf = (source, pattern) => quoted(pattern.exec(source)[1]).sort();
  const engine = setOf(read('src/utils/nutritionOptimizer.js'), /const NONE = new Set\(\[([^\]]*)\]\)/);
  const server = setOf(read('supabase/migrations/20261202032725_genesis_f2_nutrition_review_adjustments.sql'), /where base\.t not in \(([^)]*)\)/);
  const own = setOf(read('src/utils/questionnaireChoices.js'), /const NONE_TEXTS = new Set\(\[([^\]]*)\]\)/);
  assert.deepEqual(server, engine);
  assert.deepEqual(own, engine.filter((text) => text !== ''));
  for (const text of own) assert.equal(isExplicitNone(text), true, text);
  // El aviso de aclaración aparece exactamente cuando el motor deja una alergia sin reconocer.
  assert.equal(needsAllergyReview('Maní, kiwi'), true);
  assert.equal(needsAllergyReview('cacahuate'), false, 'escrita en «Otro» pero reconocida por el motor');
  assert.equal(needsAllergyReview(''), false);
});

test('«Cambiar respuesta» reparte el texto anterior sin perder nada; sin cambios se envía tal cual', () => {
  const legacy = 'Pollo, arroz; Mango Tommy\nAVENA, frutas, pollo';
  assert.deepEqual(parseChoices('foods', legacy, 'es'), { none: false, selected: ['CHICKEN', 'RICE', 'OATS'], other: 'Mango Tommy, frutas' });
  assert.deepEqual(parseChoices('foods', 'Chicken breast, Arroz', 'es'), { none: false, selected: ['RICE'], other: 'Chicken breast' },
    'una etiqueta de otro idioma no se reinterpreta: queda en «Otro»');
  assert.deepEqual(parseChoices('allergies', 'N/A', 'es'), { none: true, selected: [], other: '' });
  assert.deepEqual(parseChoices('foods', 'N/A', 'es'), { none: false, selected: [], other: 'N/A' });
  assert.deepEqual(parseChoices('allergies', '   ', 'es'), { none: false, selected: [], other: '' });
  const state = choiceFieldState('foods', legacy, 'es');
  assert.equal(state.keep, true, 'con respuesta anterior empieza en «Sigue igual»');
  assert.equal(choiceFieldText('foods', state, 'es'), legacy, '«Sigue igual»: carácter a carácter');
  assert.equal(choiceFieldText('foods', { ...state, keep: false }, 'es'), legacy, '«Cambiar respuesta» sin cambios: tal cual');
  assert.equal(choiceFieldText('foods', { ...state, keep: false, selected: ['OATS', 'CHICKEN', 'RICE'] }, 'es'), legacy, 'desmarcar y volver a marcar no cambia nada');
  assert.equal(choiceFieldText('foods', { ...state, keep: false, selected: [...state.selected, 'EGG'] }, 'es'),
    'Pollo, Huevo, Arroz, Avena, Mango Tommy, frutas', 'con un cambio: opciones en orden del catálogo y «Otro» intacto al final');
  assert.equal(choiceFieldText('foods', { ...state, keep: false, other: 'Mango Tommy' }, 'es'), 'Pollo, Arroz, Avena, Mango Tommy');
  const none = choiceFieldState('allergies', 'no', 'es');
  assert.equal(choiceFieldText('allergies', { ...none, keep: false }, 'es'), 'no', 'una «ninguna» antigua se conserva tal cual');
  assert.equal(choiceFieldText('allergies', { ...none, keep: false, none: false, selected: ['EGG'] }, 'es'), 'Huevo');
  const empty = choiceFieldState('allergies', '', 'es');
  assert.deepEqual(empty, { previous: '', keep: false, none: false, selected: [], other: '' }, 'sin respuesta anterior: vacío');
  assert.equal(choiceFieldText('allergies', empty, 'es'), '');
  assert.equal(choiceFieldText('allergies', { ...empty, none: true }, 'es'), 'Ninguna');
  for (const locale of LOCALES) {
    for (const kind of ['foods', 'allergies', 'avoid']) {
      const values = (kind === 'foods' ? FOOD_CHOICES : kind === 'allergies' ? ALLERGY_CHOICES : AVOID_CHOICES).map((choice) => choice.value);
      const text = composeChoices(kind, { selected: values, other: 'kiwi, mango' }, locale);
      const parsed = parseChoices(kind, text, locale);
      assert.deepEqual(parsed.selected, values, `${locale} ${kind}: todas las opciones vuelven`);
      assert.equal(parsed.other, 'kiwi, mango', `${locale} ${kind}: «Otro» sin pérdidas`);
      assert.equal(composeChoices(kind, parsed, locale), text, `${locale} ${kind}: ida y vuelta exacta`);
    }
  }
});

test('El Arquitecto: lo compuesto con opciones da la misma propuesta que el mismo contenido escrito a mano', () => {
  const profile = { age: 30, weight: 70, height: 175, gender: 'Masculino', goal: 'MUSCLE_GAIN' };
  const common = { goal: 'Ganar músculo', schedule: 'Entreno por la tarde', meals: '4', activityLevel: 'MODERATE', trainingSessions: '4' };
  const NOW = new Date('2026-12-09T15:00:00Z');
  const proposal = (answers) => buildWeeklyProposal({
    survey: { pending: false, latest: { revision: 2, answeredAt: '2026-12-09T15:00:00Z', answers: { ...common, ...answers } } },
    profile, catalog: CATALOG, now: NOW, timeZone: 'America/Bogota', startsOn: '2026-12-14',
  });
  const composed = {
    foods: composeChoices('foods', { selected: ['CHICKEN', 'TUNA', 'RICE', 'OATS', 'AVOCADO', 'BANANA'], other: 'frutas' }, 'es'),
    allergies: composeChoices('allergies', { selected: ['PEANUT'] }, 'es'),
    avoid: composeChoices('avoid', { selected: ['TUNA', 'SUPPLEMENTS'] }, 'es'),
  };
  assert.deepEqual(composed, { foods: 'Pollo, Atún, Arroz, Avena, Aguacate, Banano, frutas', allergies: 'Maní', avoid: 'Atún, Suplementos de proteína' });
  const typed = { foods: 'pollo; atun; arroz\navena, aguacate, banano, frutas', allergies: 'mani', avoid: 'atun; suplementos de proteina' };
  const restrictionsOf = (answers) => {
    const parsed = parseNutritionRestrictions(answers);
    return [parsed.allergenTags, parsed.unrecognizedAllergies, parsed.avoidTerms, parsed.supplementPreference];
  };
  assert.deepEqual(restrictionsOf(composed), restrictionsOf(typed));
  const a = proposal(composed);
  const b = proposal(typed);
  assert.equal(a.status, 'READY');
  assert.equal(b.status, 'READY');
  const pick = (result) => ({
    targets: [result.form.calories, result.form.protein, result.form.carbs, result.form.fat],
    meals: result.form.meals,
    matched: result.rationale.foods.matched,
    unmatched: result.rationale.foods.unmatched.map(normalizeChoice),
    excluded: result.rationale.foods.excluded.map(normalizeChoice),
  });
  assert.deepEqual(pick(a), pick(b));
  assert.deepEqual(pick(a).excluded, ['atun'], 'el alimento a evitar sale del menú en ambos casos');
  // Alergia conocida + no reconocida: misma ficha de revisión, sin menú hasta que el entrenador la aclare.
  const unknownA = proposal({ ...composed, allergies: composeChoices('allergies', { selected: ['PEANUT'], other: 'kiwi' }, 'es') });
  const unknownB = proposal({ ...typed, allergies: 'maní y kiwi' });
  assert.equal(unknownA.status, 'REVIEW_REQUIRED');
  assert.equal(unknownA.form, null);
  assert.deepEqual([unknownA.status, unknownA.rationale.missing], [unknownB.status, unknownB.rationale.missing]);
  assert.ok(unknownA.rationale.missing.includes('allergyClarification'));
});

test('actividad y sesiones van por separado: el 3 compartido se señala sin corregir; cero sesiones es una respuesta', () => {
  assert.deepEqual(ACTIVITY_CHOICES.map((choice) => choice.value), [...ACTIVITY_LEVELS]);
  for (const choice of ACTIVITY_CHOICES) {
    const es = activityLabel(choice.value, 'es');
    assert.equal(activityLabel(choice.value, 'en'), EN_INTERFACE[es], `${es}: misma etiqueta que antes y su traducción`);
  }
  assert.equal(activityLabel('FOO', 'es'), '');
  const cases = [
    ['LIGHT', '3', 'SHARED_LIMIT'], ['MODERATE', '3', 'SHARED_LIMIT'], ['LIGHT', '2', null], ['MODERATE', '5', null],
    ['LIGHT', '0', 'OUTSIDE_RANGE'], ['LIGHT', '4', 'OUTSIDE_RANGE'], ['MODERATE', '2', 'OUTSIDE_RANGE'], ['HIGH', '5', 'OUTSIDE_RANGE'],
    ['HIGH', '7', null], ['SEDENTARY', '0', null], ['SEDENTARY', '6', null], ['VERY_HIGH', '14', null],
    ['', '3', null], ['LIGHT', '', null], ['LIGHT', '15', null], ['LIGHT', '3.0', null],
  ];
  for (const [level, sessions, note] of cases) assert.equal(activitySessionsNote(level, sessions), note, `${level}/${sessions}`);
  assert.equal(validSessions('0'), true);
  assert.deepEqual(questionErrors({ trainingSessions: '0' }, ['trainingSessions']), {});
  assert.equal(questionErrors({ trainingSessions: '' }, ['trainingSessions']).trainingSessions, questionnaireText('es').required);
  assert.equal(questionErrors({ trainingSessions: '15' }, ['trainingSessions']).trainingSessions, questionnaireText('es').sessionsInvalid);
  const complete = { goal: 'Ganar fuerza', foods: 'Pollo', allergies: 'Ninguna', avoid: '', schedule: '', meals: '3', activityLevel: 'SEDENTARY', trainingSessions: '0' };
  assert.deepEqual(missingNutritionFields(complete), [], 'cero sesiones no cuenta como dato faltante');
});

test('validación espejo: las mismas reglas que el servidor y que los campos nativos de antes', () => {
  const contract = read('supabase/migrations/20261204234500_genesis_evaluation_answers_contract.sql');
  const regex = (field) => new RegExp(new RegExp(`'${field}'\\) !~ '([^']+)'`).exec(contract)[1]);
  const list = (pattern) => quoted(pattern.exec(contract)[1]);
  const sessions = regex('trainingSessions');
  const days = regex('daysPerWeek');
  const minutes = regex('sessionMinutes');
  assert.deepEqual(list(/\(n->>'meals'\) not in \(([^)]*)\)/), [...MEAL_OPTIONS]);
  assert.deepEqual([...MEAL_CHOICES], [...MEAL_OPTIONS]);
  assert.deepEqual(list(/\(n->>'activityLevel'\) not in \(([^)]*)\)/), [...ACTIVITY_LEVELS]);
  assert.deepEqual(list(/\(t->>'experience'\) not in \(([^)]*)\)/), EXPERIENCE_CHOICES.map((choice) => choice.value));
  const inputs = [...Array.from({ length: 200 }, (_, n) => String(n)), '', ' 3', '3 ', '03', '3.0', '-1', 'abc', '1e1', '060'];
  for (const value of inputs) {
    assert.equal(validSessions(value), sessions.test(value), `sesiones «${value}»`);
    assert.equal(!questionErrors({ daysPerWeek: value }, ['daysPerWeek']).daysPerWeek, days.test(value), `días «${value}»`);
    assert.equal(!questionErrors({ meals: value }, ['meals']).meals, MEAL_OPTIONS.includes(value), `comidas «${value}»`);
    // Minutos: el servidor admite 20–180; el campo nativo de antes (min 20, max 180, step 10) exigía además múltiplos de 10.
    assert.equal(validMinutes(value), minutes.test(value) && Number(value) % 10 === 0, `minutos «${value}»`);
  }
  for (const value of SESSION_QUICK) assert.equal(validSessions(value), true);
  for (const value of TRAINING_DAY_CHOICES) assert.equal(days.test(value), true);
  for (const value of SESSION_MINUTE_CHOICES) assert.equal(validMinutes(value), true);
  assert.deepEqual(QUESTION_SPECS.trainingSessions.other, { min: 0, max: 14, step: 1 });
  assert.deepEqual(QUESTION_SPECS.sessionMinutes.other, { min: 20, max: 180, step: 10 });
  // Longitudes: los mismos maxLength de antes; obligatorios objetivo, alimentos, alergias y equipamiento.
  const t = questionnaireText('es');
  const errors = questionErrors({}, ['goal', 'foods', 'allergies', 'avoid', 'schedule', 'activityLevel', 'trainingSessions', 'meals'], 'es');
  assert.deepEqual(Object.keys(errors).sort(), ['activityLevel', 'allergies', 'foods', 'goal', 'meals', 'trainingSessions']);
  assert.equal(errors.foods, t.foodsRequired);
  for (const [field, max] of [['goal', 250], ['foods', 2000], ['allergies', 1000], ['avoid', 1000], ['schedule', 1000], ['equipment', 1000], ['limitations', 2000]]) {
    assert.equal(questionErrors({ [field]: 'x'.repeat(max + 1) }, [field], 'es')[field], t.tooLong(max), field);
    assert.equal(questionErrors({ [field]: 'x'.repeat(max) }, [field], 'es')[field], undefined, field);
    if (QUESTION_SPECS[field]) assert.equal(QUESTION_SPECS[field].max, max, `${field}: mismo maxLength en el control`);
  }
  assert.equal(questionErrors({ goalCode: 'RECOMPOSITION' }, ['goalCode']).goalCode, undefined);
  assert.equal(questionErrors({ goalCode: 'Recomposición' }, ['goalCode']).goalCode, t.required);
  assert.equal(questionErrors({ gender: 'Otro' }, ['gender']).gender, t.required);
});

test('objetivos: las cuatro tarjetas con sus códigos, explicación de «Recomposición corporal», sin cifras ni preselección', () => {
  for (const locale of LOCALES) {
    const cards = goalCards(locale);
    assert.deepEqual(cards.map((card) => card.value), [...GOAL_CODES]);
    for (const card of cards) {
      assert.equal(card.title, GOAL_LABELS[card.value][locale]);
      assert.ok(card.detail.length > 20, card.value);
      assert.doesNotMatch(card.detail, /\d|%|kcal/i, `${card.value}: sin cifras ni promesas`);
    }
  }
  assert.match(goalCards('es').find((card) => card.value === 'RECOMPOSITION').detail, /músculo.*grasa/);
  assert.match(goalCards('en').find((card) => card.value === 'RECOMPOSITION').detail, /muscle.*fat/);
  // Nada preseleccionado para quien empieza: la alta parte sin objetivo; encuesta y cambio de objetivo sin comidas ni sesiones.
  assert.match(read('src/pages/ClientOnboarding.jsx'), /const \[goal, setGoal\] = useState\(''\);/);
  assert.match(read('src/components/NutritionSurvey.jsx'), /meals:'',activityLevel:'',trainingSessions:''/);
  assert.match(read('src/components/GoalChangePanel.jsx'), /goal:'',foods:'',allergies:'',avoid:'',schedule:'',meals:''/);
});

test('resumen editable: solo los campos pedidos, por bloques, con etiquetas legibles y sin rellenar lo que falta', () => {
  const values = { goal: 'Ganar fuerza', foods: 'Pollo, Arroz', allergies: 'Ninguna', avoid: '', activityLevel: 'LIGHT', trainingSessions: '0', meals: '4', schedule: '' };
  const blocks = summaryBlocks(values, Object.keys(values), 'es');
  assert.deepEqual(blocks.map((block) => block.id), ['goal', 'food', 'activity', 'routine']);
  const items = Object.fromEntries(blocks.flatMap((block) => block.items).map((item) => [item.field, item.value]));
  assert.equal(items.activityLevel, 'Ligera · 1 a 3 sesiones por semana');
  assert.equal(items.trainingSessions, '0', 'cero sesiones se muestra como 0, no como vacío');
  assert.equal(items.avoid, '', 'lo vacío queda vacío («Sin respuesta»), nunca se rellena');
  const training = summaryBlocks({ experience: 'INTERMEDIATE', daysPerWeek: '4', sessionMinutes: '60', equipment: 'Gimnasio', limitations: '' },
    ['experience', 'daysPerWeek', 'sessionMinutes', 'equipment', 'limitations'], 'en');
  assert.deepEqual(training.map((block) => [block.id, block.title]), [['training', 'Training']], 'reevaluación parcial: solo su bloque');
  assert.deepEqual(training[0].items.map((item) => item.value), ['Intermediate', '4', '60 min', 'Gimnasio', '']);
  assert.deepEqual(summaryBlocks(values, ['meals'], 'es').map((block) => block.items.map((item) => item.field)), [['meals']], '«Completar datos»: solo lo que falta');
  assert.equal(summaryValue('goal', 'FAT_LOSS', 'es', { goalAsCode: true }), GOAL_LABELS.FAT_LOSS.es);
  assert.equal(summaryValue('goal', 'Recomposición', 'es'), 'Recomposición', 'un objetivo escrito se muestra tal cual');
  assert.equal(summaryValue('gender', 'Femenino', 'en'), 'Female');
  assert.equal(summaryValue('openApp', true, 'es'), 'Sí');
  assert.equal(summaryValue('openApp', false, 'es'), '');
  assert.equal(summaryValue('sessionMinutes', '', 'es'), '');
  for (const block of QUESTION_BLOCKS) for (const field of block.fields) assert.equal(blockOf(field), block.id);
  for (const [field, spec] of Object.entries(QUESTION_SPECS)) assert.equal(blockOf(field), spec.block, field);
});

test('respuesta anterior: «Sigue igual» solo si vale con la regla de siempre; si no, la pregunta se abre vacía', () => {
  const cases = [
    ['trainingSessions', '0', '0'], ['trainingSessions', 0, '0'], ['trainingSessions', '15', ''], ['meals', 4, '4'], ['meals', '7', ''],
    ['activityLevel', 'LIGHT', 'LIGHT'], ['activityLevel', 'Ligera', ''], ['experience', 'ADVANCED', 'ADVANCED'],
    ['sessionMinutes', '45', ''], ['sessionMinutes', '60', '60'], ['daysPerWeek', '8', ''], ['foods', '  ', ''],
    ['foods', 'pollo;  arroz ', 'pollo;  arroz '], ['allergies', 'Ninguna', 'Ninguna'], ['foods', null, ''], ['desconocido', 'x', ''],
  ];
  for (const [field, value, expected] of cases) assert.equal(validPrevious(field, value), expected, `${field} «${value}»`);
});

test('textos: ES y EN con las mismas claves; cada pregunta conserva su etiqueta de siempre con traducción', () => {
  const shape = (value) => (typeof value === 'function' ? 'function'
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, shape(value[key])])) : typeof value);
  assert.deepEqual(shape(questionnaireText('en')), shape(questionnaireText('es')));
  assert.equal(questionnaireText('fr'), questionnaireText('es'));
  for (const locale of LOCALES) {
    const t = questionnaireText(locale);
    for (const choice of [...FOOD_CHOICES, ...AVOID_CHOICES]) assert.ok(t.groups[choice.group], `${locale} grupo ${choice.group}`);
    for (const block of QUESTION_BLOCKS) {
      assert.ok(t.blocks[block.id], `${locale} bloque ${block.id}`);
      for (const field of block.fields) assert.ok(t.fields[field], `${locale} campo ${field}`);
    }
    for (const choice of [...FOOD_CHOICES, ...ALLERGY_CHOICES, ...AVOID_CHOICES]) assert.ok(choiceLabel(choice, locale).trim(), choice.value);
    for (const choice of [...ACTIVITY_CHOICES, ...EXPERIENCE_CHOICES]) assert.equal(choice[locale].length, 2, choice.value);
  }
  for (const choice of EXPERIENCE_CHOICES) assert.equal(EN_INTERFACE[choice.es[0]], choice.en[0], `${choice.es[0]}: misma etiqueta que antes`);
  for (const spec of Object.values(QUESTION_SPECS)) {
    assert.ok(EN_INTERFACE[spec.label], `«${spec.label}» en el catálogo EN`);
    if (spec.placeholder) assert.ok(EN_INTERFACE[spec.placeholder], spec.placeholder);
  }
  for (const label of ['Objetivo que quieres trabajar', 'Horarios, presupuesto y tiempo para cocinar']) assert.ok(EN_INTERFACE[label], label);
});

test('solo interfaz: el cuestionario no llama al servidor ni notifica; las peticiones siguen en los paneles de siempre', () => {
  const files = [
    'src/utils/questionnaireChoices.js', 'src/components/questionnaire/QuestionnaireControls.jsx', 'src/components/questionnaire/QuestionSet.jsx',
    'src/components/questionnaire/QuestionnaireForm.jsx', 'src/components/questionnaire/questionSpecs.js', 'src/components/questionnaire/reviewStep.js',
  ];
  for (const file of files) {
    const source = read(file);
    const imports = source.split(/\r?\n/).filter((line) => /^\s*import\s/.test(line) || /^\s*} from '/.test(line)).join('\n');
    assert.doesNotMatch(imports, /supabase|services\/|notification/i, `${file}: sin servicios ni cliente`);
    assert.doesNotMatch(source, /\.rpc\(|fetch\(|supabase\./, `${file}: sin peticiones`);
  }
});

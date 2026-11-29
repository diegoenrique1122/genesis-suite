import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  disciplineNutritionContext,
  legacyDisciplineMeals,
  mergeDisciplineMeals,
  prescribedDisciplineMeals,
} from '../src/utils/disciplineMeals.js';

const versionId = '11111111-1111-4111-8111-111111111111';
const effective = {
  state: 'EFFECTIVE',
  effective_plan: {
    version_id: versionId,
    resolved_day_type: 'EVERY_DAY',
    meals: [
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', meal_number: 1, title: 'Desayuno', local_time: '08:00:00' },
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', meal_number: 2, title: 'Cena', local_time: '19:00:00' },
    ],
  },
};

const prescribed = prescribedDisciplineMeals(effective);
assert.equal(prescribed.length, 2, 'uses the real prescribed meal count');
assert.deepEqual(
  prescribed.map(({ meal_num, meal_title, planned_local_time }) => ({ meal_num, meal_title, planned_local_time })),
  [
    { meal_num: 1, meal_title: 'Desayuno', planned_local_time: '08:00:00' },
    { meal_num: 2, meal_title: 'Cena', planned_local_time: '19:00:00' },
  ],
  'keeps canonical prescription labels and schedules',
);

const saved = [{
  ...prescribed[0], status: 'NO', photo_path: 'athlete/day/meal.jpg',
}];
const sameVersion = mergeDisciplineMeals(saved, prescribed);
assert.equal(sameVersion[0].status, 'NO', 'restores declared compliance for the same prescribed meal');
assert.equal(sameVersion[0].photo_path, 'athlete/day/meal.jpg', 'restores evidence for the same prescribed meal');

const replacement = prescribed.map((meal) => ({
  ...meal,
  meal_id: meal.meal_id.replace(/^a|^b/, 'c'),
  plan_version_id: '22222222-2222-4222-8222-222222222222',
}));
const changedVersion = mergeDisciplineMeals(saved, replacement);
assert.equal(changedVersion[0].status, 'PENDING', 'does not inherit compliance by meal position after a plan change');
assert.equal(changedVersion[0].photo_path, null, 'does not attach old evidence to a new prescription');

assert.equal(legacyDisciplineMeals().length, 5, 'keeps the five-slot legacy fallback');
assert.deepEqual(disciplineNutritionContext(prescribed), {
  plan_version_id: versionId,
  resolved_day_type: 'EVERY_DAY',
});

const pageSource = await readFile(new URL('../src/pages/MonitoreoDisciplina.jsx', import.meta.url), 'utf8');
const uploadUpdate = pageSource.slice(
  pageSource.indexOf('const handleMealPhotoUpload'),
  pageSource.indexOf('const handleSave'),
);
assert.ok(uploadUpdate.includes('photo_path: filePath'), 'upload stores evidence path');
assert.ok(!uploadUpdate.includes("status: 'YES'"), 'upload never declares compliance automatically');

console.log('Discipline prescribed-meal integrity: OK');

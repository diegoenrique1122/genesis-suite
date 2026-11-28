import assert from 'node:assert/strict';
import { legacyFoodPreferences } from '../src/utils/legacyFoodPreferences.js';
assert.deepEqual(legacyFoodPreferences(null),[]);
assert.deepEqual(legacyFoodPreferences('{"proteins":[]}'),[]);
assert.deepEqual(legacyFoodPreferences({proteins:['chicken','chicken',null],carbs:['cream_rice'],fats:['peanut_butter']}),[
  {key:'proteins',label:'Proteínas',foods:['Pechuga de Pollo']},
  {key:'carbs',label:'Carbohidratos',foods:['Crema de Arroz']},
  {key:'fats',label:'Grasas',foods:['Crema de Maní']},
]);
assert.deepEqual(legacyFoodPreferences({proteins:['other_food'],fats:{bad:'shape'}}),[{key:'proteins',label:'Proteínas',foods:['other food']}]);
console.log('PASS previous food preferences: readable Spanish names, malformed values and duplicates');

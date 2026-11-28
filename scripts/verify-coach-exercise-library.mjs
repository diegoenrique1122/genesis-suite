import assert from 'node:assert/strict';
import { EXERCISE_LIBRARY } from '../src/utils/TrainerProEngine.js';
import { COACH_EXERCISE_CATALOG as catalog, MUSCLE_GROUPS, REGIONS, EQUIPMENT, exerciseDisplayName, inferMuscleGroup, searchExerciseCatalog } from '../src/data/coachExerciseCatalog.js';
import { catalogExerciseDraft, insertCatalogExercise, routineDayAtOffset, routineDraftIssue, updateDraftExercise } from '../src/utils/coachRoutineDraft.js';

assert.equal(new Set(catalog.map(e=>e.id)).size,catalog.length,'stable identifiers are unique');
for(const [muscle,environments] of Object.entries(EXERCISE_LIBRARY))for(const [environment,names]of Object.entries(environments))for(const name of names){
 const entry=catalog.find(e=>e.name===name&&e.muscle===muscle);assert.ok(entry,'reuses canonical '+name);assert.ok(entry.environments.includes(environment.toUpperCase()));
}
for(const group of MUSCLE_GROUPS){
 const entries=searchExerciseCatalog({muscle:group.id});assert.ok(entries.length,group.id);
 for(const [region] of REGIONS[group.id])assert.ok(entries.some(e=>e.region===region),group.id+'/'+region);
}
for(const e of catalog){assert.ok(e.name&&e.nameEn&&e.movement_pattern);assert.ok(EQUIPMENT[e.equipment]);assert.ok(REGIONS[e.muscle].some(r=>r[0]===e.region));}
const chest=searchExerciseCatalog({query:'pecho'});
assert.ok(chest.length>10);assert.ok(chest.every(e=>e.muscle==='Pecho'),'muscle searches do not misclassify lat pulldowns as chest');
assert.deepEqual(searchExerciseCatalog({query:'chest'}).map(e=>e.id),chest.map(e=>e.id));
assert.ok(searchExerciseCatalog({query:'bíceps'}).every(e=>e.muscle==='Bíceps'));
assert.equal(inferMuscleGroup('back squat'),'');assert.ok(searchExerciseCatalog({query:'back squat'}).some(e=>e.muscle==='Cuádriceps'));
assert.ok(searchExerciseCatalog({query:'jalon al pecho'}).some(e=>e.muscle==='Espalda'));
assert.ok(searchExerciseCatalog({query:'pectoral mayor superior'}).every(e=>e.muscle==='Pecho'&&e.region==='upper'));
const filtered=searchExerciseCatalog({muscle:'Pecho',region:'upper',equipment:'DUMBBELL',environment:'HOME'});assert.ok(filtered.length);assert.ok(filtered.every(e=>e.region==='upper'&&e.equipment==='DUMBBELL'&&e.environments.includes('HOME')));
assert.deepEqual(searchExerciseCatalog({query:'no-existe-esta-variante'}),[]);

const entry=filtered[0],original=[{day:1,title:'Original',exercises:[{name:'Personalizado',sets:'5',reps:'6-8',rir:'3',restSets:'180s',execution:'Nota original'}]},{day:2,title:'Otro día',exercises:[]}];
const before=JSON.stringify(original),added=insertCatalogExercise(original,1,entry);
assert.equal(JSON.stringify(original),before,'no mutation of saved/source routine');assert.equal(added[0].exercises.length,2);assert.equal(added[1],original[1]);
assert.equal(insertCatalogExercise(added,1,entry),added,'duplicate selection is a no-op');
const replaced=insertCatalogExercise(original,1,entry,0)[0].exercises[0];
assert.deepEqual([replaced.sets,replaced.reps,replaced.rir,replaced.restSets],['5','6-8','3','180s'],'replacement preserves coach dosing');
assert.equal(replaced.catalog_id,entry.id);assert.equal(replaced.name,entry.name);assert.equal(exerciseDisplayName(replaced,'en'),entry.nameEn);
assert.equal(exerciseDisplayName({...replaced,name:'Mi variante'},'en'),'Mi variante','custom content is not translated as catalog content');
const renamed=updateDraftExercise(added,0,1,'name','Mi variante')[0].exercises[1];assert.equal(renamed.catalog_id,undefined);assert.equal(renamed.muscle,'Personalizado');assert.equal(renamed.movement_pattern,'');
assert.equal(insertCatalogExercise(original,7,entry),original);assert.equal(insertCatalogExercise(original,1,entry,9),original);
assert.throws(()=>catalogExerciseDraft({...entry}),/Unknown/);
assert.ok(routineDraftIssue(original));assert.equal(routineDraftIssue([added[0]]),null);
assert.equal(routineDayAtOffset([original[0]],5),1);
assert.equal(routineDayAtOffset([{day:2},{day:4},{day:7}],4),4);
assert.equal(routineDayAtOffset(null,3),1);
console.log(`PASS coach library: ${catalog.length} exercises, ${MUSCLE_GROUPS.length} groups, canonical reuse, search taxonomy and immutable drafts`);

import { normalizeExerciseName } from './TrainerProEngine.js';
import { COACH_EXERCISE_CATALOG, equipmentLabel, normalizeSearch } from '../data/coachExerciseCatalog.js';

export function hasCatalogExercise(exercises,entry,exceptIndex=null) {
 return exercises.some((exercise,index)=>index!==exceptIndex&&(exercise.catalog_id===entry.id||normalizeSearch(normalizeExerciseName(exercise.name))===normalizeSearch(entry.name)));
}
export function routineDraftIssue(plan) {
 if(!Array.isArray(plan)||!plan.length||plan.some(day=>!Array.isArray(day.exercises)||!day.exercises.length))return 'Añade al menos un ejercicio a cada día antes de guardar y aprobar.';
 if(plan.some(day=>day.exercises.some(exercise=>!String(exercise.name||'').trim())))return 'Escribe el nombre de cada ejercicio antes de guardar y aprobar.';
 return null;
}
export function routineDayAtOffset(plan,offset) {
 const days=(Array.isArray(plan)?plan:[]).filter(day=>Number.isInteger(day.day)&&day.day>0);
 return days.length?days[Math.max(0,Math.floor(offset))%days.length].day:1;
}
export function catalogExerciseDraft(entry,previous=null) {
 if(!COACH_EXERCISE_CATALOG.includes(entry))throw Error('Unknown exercise catalog entry');
 const isometric=/isométric/i.test(entry.name);
 const draft={name:entry.name,muscle:entry.muscle,muscle_region:entry.region,catalog_id:entry.id,
  equipment:equipmentLabel(entry.equipment),movement_pattern:entry.movement_pattern,
  type:'Biblioteca',sets:3,reps:isometric?'Definir tiempo':'8-12',rir:2,restSets:'90s',technique:'Coach',
  execution:isometric?'El entrenador debe definir la duración por serie.':''};
 // Replacement is a change of movement, not permission to overwrite the coach's dosing.
 if(previous)for(const key of ['sets','reps','rir','restSets'])if(previous[key]!==undefined&&previous[key]!==null)draft[key]=previous[key];
 return draft;
}
export function insertCatalogExercise(plan,dayNumber,entry,replaceIndex=null) {
 const day=plan?.find(d=>d.day===dayNumber);
 if(!day||!Array.isArray(day.exercises))return plan;
 if(replaceIndex!==null&&(!Number.isInteger(replaceIndex)||!day.exercises[replaceIndex]))return plan;
 if(hasCatalogExercise(day.exercises,entry,replaceIndex))return plan;
 const exercise=catalogExerciseDraft(entry,replaceIndex===null?null:day.exercises[replaceIndex]);
 return plan.map(d=>d!==day?d:{...d,exercises:replaceIndex===null?[...d.exercises,exercise]:d.exercises.map((old,i)=>i===replaceIndex?exercise:old)});
}
export function updateDraftExercise(plan,dayIndex,exerciseIndex,field,value) {
 if(!plan?.[dayIndex]?.exercises?.[exerciseIndex])return plan;
 return plan.map((day,di)=>di!==dayIndex?day:{...day,exercises:day.exercises.map((exercise,ei)=>{
  if(ei!==exerciseIndex)return exercise;
  const next={...exercise,[field]:value};
  if((field==='name'&&value!==exercise.name)||(field==='muscle'&&value!==exercise.muscle)){
   delete next.catalog_id;delete next.muscle_region;
   if(field==='name'){next.movement_pattern='';next.equipment='';next.muscle='Personalizado';}
  }
  return next;
 })});
}

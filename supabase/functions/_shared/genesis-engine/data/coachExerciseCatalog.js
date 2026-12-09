import { EXERCISE_LIBRARY, normalizeExerciseName } from '../utils/TrainerProEngine.js';

// The generator remains the source of existing names. This view adds coach-facing
// taxonomy and explicit variants without changing generated or previously saved plans.
export const MUSCLE_GROUPS = [
  ['Pecho','Chest','Pectoral mayor','pectoral pectorales pectoralis'],
  ['Espalda','Back','Dorsal ancho, romboides, trapecio y erectores','dorsales lats traps lumbar'],
  ['Hombros','Shoulders','Deltoides','deltoide delts'],
  ['Bíceps','Biceps','Bíceps braquial y flexores del codo','biceps braquial'],
  ['Tríceps','Triceps','Tríceps braquial','triceps'],
  ['Antebrazos','Forearms','Flexores, extensores y braquiorradial','agarre grip'],
  ['Cuádriceps','Quadriceps','Recto femoral y vastos','quadriceps cuadriceps piernas legs'],
  ['Isquiosurales','Hamstrings','Bíceps femoral, semitendinoso y semimembranoso','femoral femorales isquiotibiales piernas legs'],
  ['Glúteos','Glutes','Glúteo mayor, medio y menor','gluteos cadera hips'],
  ['Aductores','Adductors','Aductores de cadera','aductores entrepierna inner thigh'],
  ['Abductores','Hip abductors','Glúteo medio y menor; estabilización lateral','abductores cadera hips'],
  ['Pantorrillas','Calves','Gastrocnemio y sóleo','gemelos soleo calves'],
  ['Core','Core','Recto abdominal, oblicuos y estabilizadores del tronco','abdomen abdominales abs oblicuos'],
].map(([id,en,anatomy,aliases])=>Object.freeze({id,label:id,en,anatomy,aliases}));

export const REGIONS = {
  Pecho:[['upper','Superior · clavicular','Upper · clavicular'],['middle','Media · esternocostal','Middle · sternocostal'],['lower','Inferior · énfasis inferior','Lower · lower-fiber emphasis']],
  Espalda:[['lats','Dorsal ancho','Latissimus dorsi'],['scapular','Región escapular · romboides y trapecio medio','Scapular · rhomboids and middle trapezius'],['traps','Trapecio superior','Upper trapezius'],['erectors','Erectores espinales','Spinal erectors']],
  Hombros:[['front','Deltoides anterior','Anterior deltoid'],['side','Deltoides lateral','Lateral deltoid'],['rear','Deltoides posterior','Posterior deltoid']],
  Bíceps:[['biceps','Bíceps braquial · ambas cabezas','Biceps brachii · both heads'],['neutral','Flexores del codo · agarre neutro','Elbow flexors · neutral grip']],
  Tríceps:[['overhead','Extensión sobre la cabeza · cabeza larga','Overhead extension · long head'],['extension','Extensión de codo · tres cabezas','Elbow extension · all three heads']],
  Antebrazos:[['flexors','Flexores de muñeca','Wrist flexors'],['extensors','Extensores de muñeca','Wrist extensors'],['grip','Agarre y braquiorradial','Grip and brachioradialis']],
  Cuádriceps:[['squat','Patrones de sentadilla · trabajo global','Squat patterns · overall work'],['knee','Extensión de rodilla','Knee extension']],
  Isquiosurales:[['hinge','Bisagra de cadera','Hip hinge'],['curl','Flexión de rodilla','Knee flexion']],
  Glúteos:[['max','Glúteo mayor · extensión de cadera','Gluteus maximus · hip extension'],['lateral','Región lateral · glúteo medio y menor','Lateral · gluteus medius and minimus']],
  Aductores:[['adduction','Aducción de cadera','Hip adduction']],
  Abductores:[['abduction','Abducción de cadera','Hip abduction']],
  Pantorrillas:[['straight','Rodilla extendida · gastrocnemio y sóleo','Straight knee · gastrocnemius and soleus'],['bent','Rodilla flexionada · énfasis en sóleo','Bent knee · soleus emphasis']],
  Core:[['flexion','Flexión del tronco · recto abdominal','Trunk flexion · rectus abdominis'],['rotation','Rotación y antirrotación · oblicuos','Rotation and anti-rotation · obliques'],['stability','Estabilidad del tronco','Trunk stability']],
};
export const EQUIPMENT = {
  BARBELL:['Barra','Barbell'], DUMBBELL:['Mancuernas','Dumbbells'], CABLE:['Polea','Cable'],
  MACHINE:['Máquina','Machine'], BAND:['Bandas','Bands'], BODYWEIGHT:['Peso corporal','Bodyweight'],
  OTHER:['A especificar por el coach','Coach to specify'],
};
const patterns={push:['Empuje horizontal','Horizontal push'],verticalPush:['Empuje vertical','Vertical push'],pull:['Tracción vertical','Vertical pull'],row:['Tracción horizontal','Horizontal pull'],raise:['Abducción de hombro','Shoulder abduction'],curl:['Flexión de codo','Elbow flexion'],extension:['Extensión de codo','Elbow extension'],squat:['Dominante de rodilla','Knee dominant'],hinge:['Bisagra de cadera','Hip hinge'],kneeCurl:['Flexión de rodilla','Knee flexion'],hip:['Extensión de cadera','Hip extension'],abduction:['Abducción de cadera','Hip abduction'],adduction:['Aducción de cadera','Hip adduction'],calf:['Flexión plantar','Plantar flexion'],core:['Estabilidad y movimiento del tronco','Trunk stability and movement'],wrist:['Trabajo de muñeca y agarre','Wrist and grip work']};
// name -> English name, region, equipment, movement pattern. No claim of isolation.
const existing = {
 'Press de Banca':['Bench press','middle','OTHER','push'], 'Press Inclinado':['Incline press','upper','OTHER','push'], 'Aperturas':['Chest fly','middle','OTHER','push'], 'Crossover':['Cable crossover','middle','CABLE','push'],
 'Push-ups Clásicas':['Push-ups','middle','BODYWEIGHT','push'], 'Push-ups Declinadas':['Feet-elevated push-ups','upper','BODYWEIGHT','push'], 'Aperturas Bandas':['Band chest fly','middle','BAND','push'], 'Push-ups Diamante':['Diamond push-ups','middle','BODYWEIGHT','push'],
 'Press Militar':['Overhead press','front','OTHER','verticalPush'], 'Elevaciones Laterales':['Lateral raise','side','OTHER','raise'], 'Face Pull':['Face pull','rear','CABLE','row'], 'Pike Push-ups':['Pike push-ups','front','BODYWEIGHT','verticalPush'], 'Band Pull-aparts':['Band pull-aparts','rear','BAND','row'],
 'Jalón al Pecho':['Lat pulldown','lats','CABLE','pull'], 'Remo c/ Barra':['Barbell row','scapular','BARBELL','row'], 'Pullover':['Pullover','lats','OTHER','pull'], 'Remo Mancuerna':['Dumbbell row','scapular','DUMBBELL','row'], 'Dominadas':['Pull-ups','lats','BODYWEIGHT','pull'], 'Remo Banda':['Band row','scapular','BAND','row'], 'Superman':['Superman','erectors','BODYWEIGHT','hinge'], 'Remo Mochila':['Backpack row','scapular','OTHER','row'],
 'Curl c/ Barra Z':['EZ-bar curl','biceps','BARBELL','curl'], 'Curl Martillo':['Hammer curl','neutral','DUMBBELL','curl'], 'Curl Scott':['Preacher curl','biceps','OTHER','curl'], 'Curl Isométrico Toalla':['Isometric towel curl','biceps','OTHER','curl'], 'Curl Alternado Peso':['Alternating weighted curl','biceps','OTHER','curl'], 'Curl Banda':['Band curl','biceps','BAND','curl'],
 'Sentadilla Libre':['Back squat','squat','BARBELL','squat'], 'Prensa':['Leg press','squat','MACHINE','squat'], 'Sentadilla Hack':['Hack squat','squat','MACHINE','squat'], 'Extensiones':['Leg extension','knee','MACHINE','squat'], 'Sentadilla Búlgara':['Bulgarian split squat','squat','OTHER','squat'], 'Sentadilla Goblet':['Goblet squat','squat','DUMBBELL','squat'], 'Pistol Squats':['Pistol squat','squat','BODYWEIGHT','squat'], 'Sissy Squat':['Sissy squat','knee','BODYWEIGHT','squat'],
 'Elevación Pie':['Standing calf raise','straight','OTHER','calf'], 'Elevación Sentado':['Seated calf raise','bent','OTHER','calf'], 'Elevación Unilateral':['Single-leg calf raise','straight','OTHER','calf'], 'Elevación Escalón':['Step calf raise','straight','BODYWEIGHT','calf'], 'Elevación Isométrica':['Isometric calf raise','straight','BODYWEIGHT','calf'], 'Saltos':['Jumps','straight','BODYWEIGHT','calf'],
 'Peso Muerto Rumano':['Romanian deadlift','hinge','OTHER','hinge'], 'Curl Acostado':['Lying leg curl','curl','MACHINE','kneeCurl'], 'Curl Sentado':['Seated leg curl','curl','MACHINE','kneeCurl'], 'Buenos Días':['Good morning','hinge','BARBELL','hinge'], 'Curl Deslizante':['Sliding leg curl','curl','BODYWEIGHT','kneeCurl'], 'Peso Muerto a 1 Pierna':['Single-leg deadlift','hinge','OTHER','hinge'], 'Puente de Glúteo':['Glute bridge','hinge','BODYWEIGHT','hip'], 'Nordic Curl':['Nordic curl','curl','BODYWEIGHT','kneeCurl'],
 'Hip Thrust Pesado':['Weighted hip thrust','max','BARBELL','hip'], 'Abducción Máquina':['Hip abduction machine','lateral','MACHINE','abduction'], 'Patada Polea':['Cable kickback','max','CABLE','hip'], 'Hip Thrust a 1 Pierna':['Single-leg hip thrust','max','BODYWEIGHT','hip'], 'Abducción Banda':['Band hip abduction','lateral','BAND','abduction'], 'Frog Pumps':['Frog pumps','max','BODYWEIGHT','hip'],
};
const additions = [
 ['Press inclinado con barra','Incline barbell bench press','Pecho','upper','BARBELL','push'],
 ['Press inclinado con mancuernas','Incline dumbbell bench press','Pecho','upper','DUMBBELL','push'],
 ['Aperturas inclinadas con mancuernas','Incline dumbbell fly','Pecho','upper','DUMBBELL','push'],
 ['Cruce de poleas de abajo hacia arriba','Low-to-high cable fly','Pecho','upper','CABLE','push'],
 ['Press plano con mancuernas','Flat dumbbell bench press','Pecho','middle','DUMBBELL','push'],
 ['Press de pecho en máquina','Machine chest press','Pecho','middle','MACHINE','push'],
 ['Aperturas en máquina','Pec-deck fly','Pecho','middle','MACHINE','push'],
 ['Press declinado con barra','Decline barbell bench press','Pecho','lower','BARBELL','push'],
 ['Press declinado con mancuernas','Decline dumbbell bench press','Pecho','lower','DUMBBELL','push'],
 ['Cruce de poleas de arriba hacia abajo','High-to-low cable fly','Pecho','lower','CABLE','push'],
 ['Fondos con énfasis pectoral','Chest-focused dips','Pecho','lower','BODYWEIGHT','push'],
 ['Remo con apoyo de pecho','Chest-supported row','Espalda','scapular','DUMBBELL','row'],
 ['Encogimientos con mancuernas','Dumbbell shrug','Espalda','traps','DUMBBELL','row'],
 ['Extensiones de espalda en banco','Back extension','Espalda','erectors','BODYWEIGHT','hinge'],
 ['Elevaciones laterales en polea','Cable lateral raise','Hombros','side','CABLE','raise'],
  ['Elevaciones laterales con mancuernas','Dumbbell lateral raise','Hombros','side','DUMBBELL','raise'],
 ['Pájaros con mancuernas','Dumbbell reverse fly','Hombros','rear','DUMBBELL','row'],
 ['Aperturas inversas en máquina','Reverse pec-deck fly','Hombros','rear','MACHINE','row'],
 ['Elevación frontal con mancuernas','Dumbbell front raise','Hombros','front','DUMBBELL','verticalPush'],
 ['Curl inclinado con mancuernas','Incline dumbbell curl','Bíceps','biceps','DUMBBELL','curl'],
 ['Curl en polea baja','Low cable curl','Bíceps','biceps','CABLE','curl'],
 ['Extensión de tríceps sobre la cabeza en polea','Overhead cable triceps extension','Tríceps','overhead','CABLE','extension'],
 ['Extensión de tríceps sobre la cabeza con mancuerna','Overhead dumbbell triceps extension','Tríceps','overhead','DUMBBELL','extension'],
 ['Jalón de tríceps en polea','Cable triceps pushdown','Tríceps','extension','CABLE','extension'],
 ['Press francés con barra Z','EZ-bar lying triceps extension','Tríceps','extension','BARBELL','extension'],
 ['Flexiones con agarre cerrado','Close-grip push-ups','Tríceps','extension','BODYWEIGHT','extension'],
 ['Curl de muñeca','Wrist curl','Antebrazos','flexors','DUMBBELL','wrist'],
 ['Extensión de muñeca','Wrist extension','Antebrazos','extensors','DUMBBELL','wrist'],
 ['Curl inverso con barra','Reverse barbell curl','Antebrazos','grip','BARBELL','curl'],
 ['Sentadilla frontal','Front squat','Cuádriceps','squat','BARBELL','squat'],
 ['Zancada hacia atrás','Reverse lunge','Cuádriceps','squat','DUMBBELL','squat'],
 ['Curl femoral de pie en máquina','Standing leg curl','Isquiosurales','curl','MACHINE','kneeCurl'],
 ['Peso muerto rumano con mancuernas','Dumbbell Romanian deadlift','Isquiosurales','hinge','DUMBBELL','hinge'],
 ['Hip thrust en máquina','Machine hip thrust','Glúteos','max','MACHINE','hip'],
 ['Caminata lateral con banda','Lateral band walk','Abductores','abduction','BAND','abduction'],
 ['Abducción de cadera en polea','Cable hip abduction','Abductores','abduction','CABLE','abduction'],
 ['Aducción de cadera en máquina','Hip adduction machine','Aductores','adduction','MACHINE','adduction'],
 ['Aducción de cadera en polea','Cable hip adduction','Aductores','adduction','CABLE','adduction'],
 ['Aducción de cadera tumbado de lado','Side-lying hip adduction','Aductores','adduction','BODYWEIGHT','adduction'],
 ['Elevación de talones sentado en máquina','Machine seated calf raise','Pantorrillas','bent','MACHINE','calf'],
 ['Crunch en polea','Cable crunch','Core','flexion','CABLE','core'],
 ['Crunch abdominal','Abdominal crunch','Core','flexion','BODYWEIGHT','core'],
 ['Press Pallof','Pallof press','Core','rotation','CABLE','core'],
 ['Rotación de tronco en polea','Cable trunk rotation','Core','rotation','CABLE','core'],
 ['Dead bug','Dead bug','Core','stability','BODYWEIGHT','core'],
 ['Bird dog','Bird dog','Core','stability','BODYWEIGHT','core'],
];
export const normalizeSearch = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const idFor = name => 'exercise-'+normalizeSearch(normalizeExerciseName(name)).replaceAll(' ','-');
const rows = new Map();
function add(name,en,muscle,region,equipment,pattern,environments) {
 const id=idFor(name);if(rows.has(id)){rows.get(id).environments=[...new Set([...rows.get(id).environments,...environments])];return;}
 rows.set(id,{id,name,nameEn:en,muscle,region,equipment,movement_pattern:patterns[pattern][0],patternEn:patterns[pattern][1],environments});
}
for(const [muscle,environments]of Object.entries(EXERCISE_LIBRARY))for(const [environment,names]of Object.entries(environments))for(const name of names){
 const meta=existing[name];if(!meta)throw Error('Exercise metadata missing: '+name);add(name,meta[0],muscle,meta[1],meta[2],meta[3],[environment.toUpperCase()]);
}
for(const [name,en,muscle,region,equipment,pattern]of additions)add(name,en,muscle,region,equipment,pattern,['DUMBBELL','BAND','BODYWEIGHT'].includes(equipment)?['GYM','HOME']:['GYM']);
export const COACH_EXERCISE_CATALOG=Object.freeze([...rows.values()].map(row=>Object.freeze({...row,environments:Object.freeze(row.environments)})));
export const regionLabel=(muscle,region,locale='es')=>{const row=REGIONS[muscle]?.find(r=>r[0]===region);return row?.[locale==='en'?2:1]||'';};
export const groupLabel=(id,locale='es')=>{const group=MUSCLE_GROUPS.find(g=>g.id===id);return group?.[locale==='en'?'en':'label']||id;};
export const equipmentLabel=(id,locale='es')=>EQUIPMENT[id]?.[locale==='en'?1:0]||id;
export function inferMuscleGroup(query) {
 const text=normalizeSearch(query);if(!text)return '';
 for(const group of MUSCLE_GROUPS){
  const terms=[group.id,group.en,group.anatomy,...group.aliases.split(' ')].map(normalizeSearch);
  const zones=normalizeSearch((REGIONS[group.id]||[]).flat().join(' '));
  if(terms.some(term=>text===term||(text.startsWith(term+' ')&&text.slice(term.length+1).split(' ').every(word=>zones.includes(word)))))return group.id;
 }
 return '';
}
export function searchExerciseCatalog({query='',muscle='',region='',equipment='',environment=''}={}) {
 muscle=muscle||inferMuscleGroup(query);
 const words=normalizeSearch(query).split(' ').filter(Boolean);
 return COACH_EXERCISE_CATALOG.filter(e=>{
  if((muscle&&e.muscle!==muscle)||(region&&e.region!==region)||(equipment&&e.equipment!==equipment)||(environment&&!e.environments.includes(environment)))return false;
  const g=MUSCLE_GROUPS.find(g=>g.id===e.muscle);
  const haystack=normalizeSearch([e.name,e.nameEn,e.muscle,g.en,g.anatomy,g.aliases,regionLabel(e.muscle,e.region),regionLabel(e.muscle,e.region,'en'),equipmentLabel(e.equipment),equipmentLabel(e.equipment,'en')].join(' '));
  return words.every(word=>haystack.includes(word));
 });
}
export function exerciseDisplayName(exercise,locale='es') {
 const entry=COACH_EXERCISE_CATALOG.find(e=>e.id===exercise?.catalog_id);
 return entry&&entry.name===exercise.name&&locale==='en'?entry.nameEn:exercise?.name||'';
}

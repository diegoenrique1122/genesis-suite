// Nombres accesibles de los controles por ejercicio y por serie de Trainer Pro, en el idioma del atleta.
// Defecto D12 (aceptación posterior a Cloudflare, 3 dic 2026): seis etiquetas estaban solo en español. El texto en español es
// el contrato de los arneses (p. ej. «Press de Banca serie 1 peso») y no cambia; en inglés se usan las mismas piezas traducidas.
const SET_FIELD = {
  es: { weight: 'peso', reps: 'repeticiones', rir: 'RIR', skip: 'omitir', unskip: 'deshacer omisión' },
  en: { weight: 'weight', reps: 'reps', rir: 'RIR', skip: 'skip', unskip: 'undo skip' },
};
const EXERCISE_ACTION = {
  es: { substitute: 'hice otro ejercicio', performed: 'ejercicio ejecutado' },
  en: { substitute: 'I did another exercise', performed: 'performed exercise' },
};

const lang = (locale) => (locale === 'en' ? 'en' : 'es');

// «Sentadilla serie 1 peso» / «Squat set 1 weight».
export function trainerSetLabel(exerciseName, setNumber, field, locale = 'es') {
  const l = lang(locale);
  return `${exerciseName} ${l === 'en' ? 'set' : 'serie'} ${setNumber} ${SET_FIELD[l][field]}`;
}

// «Remo con Barra hice otro ejercicio» / «Barbell Row I did another exercise».
export function trainerExerciseLabel(exerciseName, action, locale = 'es') {
  return `${exerciseName} ${EXERCISE_ACTION[lang(locale)][action]}`;
}

// Detiene el laboratorio local genesis-f0 conservando su volumen (sin --no-backup, sin borrar datos).
import { dockerOrExit, supabase } from './lib.mjs';
import { F0_LAB } from './f0-lib.mjs';

dockerOrExit();
supabase(['stop'], { workdir: F0_LAB.workdir });
console.log('F0: genesis-f0 detenido (volumen conservado). Para volver a levantarlo: npm run lab:f0:up');

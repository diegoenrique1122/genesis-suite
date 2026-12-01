// Detiene el laboratorio local elegido (genesis-f0 por defecto; GENESIS_LAB=genesis-f1) conservando su volumen (sin --no-backup, sin borrar datos).
import { dockerOrExit, supabase } from './lib.mjs';
import { F0_LAB } from './f0-lib.mjs';

dockerOrExit();
supabase(['stop'], { workdir: F0_LAB.workdir });
console.log(`F0: ${F0_LAB.id} detenido (volumen conservado). Para volver a levantarlo: npm run lab:f0:up (con el mismo GENESIS_LAB)`);

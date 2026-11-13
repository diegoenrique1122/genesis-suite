// Detiene el laboratorio A2.5 conservando sus datos (stop sin --no-backup).
import { dockerOrExit, supabase } from './lib.mjs';
import { labConfig } from './a25-lib.mjs';

const cfg = labConfig();
dockerOrExit();
supabase(['stop'], { workdir: cfg.workdir });
console.log(`A25: ${cfg.id} detenido. Los volúmenes y datos se conservan.`);

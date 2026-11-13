// Detiene genesis-a25 conservando sus datos (stop sin --no-backup).
import { dockerOrExit, supabase } from './lib.mjs';

dockerOrExit();
supabase(['stop'], { workdir: '.lab/a25' });
console.log('A25: detenido. Los volúmenes y datos se conservan.');

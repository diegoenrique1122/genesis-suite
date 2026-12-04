// Lotes de publicación conocidos. `--batch <nombre>` (f1-f4, d13, pst) en rehearse-batch.mjs y apply-batch.mjs; sin él, F1–F4 (compatibilidad).
import { BATCH_F1_F4, BATCH_PREVIOUS, BATCH_SUITES } from './batch-f1-f4.mjs';
import { BATCH_D13, BATCH_D13_PREVIOUS, BATCH_D13_SUITES } from './batch-d13.mjs';
import { BATCH_PST, BATCH_PST_PREVIOUS, BATCH_PST_SUITES } from './batch-pst.mjs';
import { arg, fail } from './release-common.mjs';

const BATCHES = Object.freeze({
  'f1-f4': Object.freeze({ name: 'f1-f4', label: 'F1–F4', migrations: BATCH_F1_F4, previous: BATCH_PREVIOUS, suites: BATCH_SUITES }),
  d13: Object.freeze({ name: 'd13', label: 'D13', migrations: BATCH_D13, previous: BATCH_D13_PREVIOUS, suites: BATCH_D13_SUITES }),
  pst: Object.freeze({ name: 'pst', label: 'PUSH-ST', migrations: BATCH_PST, previous: BATCH_PST_PREVIOUS, suites: BATCH_PST_SUITES }),
});

export function selectedBatch() {
  const name = arg('--batch') ?? 'f1-f4';
  if (!BATCHES[name]) fail(`--batch ${name}: lote desconocido (${Object.keys(BATCHES).join(', ')}).`);
  return BATCHES[name];
}

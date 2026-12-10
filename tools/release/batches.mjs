// Lotes de publicación conocidos. `--batch <nombre>` en rehearse-batch.mjs y apply-batch.mjs; sin él, F1–F4 (compatibilidad).
import { BATCH_F1_F4, BATCH_PREVIOUS, BATCH_SUITES } from './batch-f1-f4.mjs';
import { BATCH_D13, BATCH_D13_PREVIOUS, BATCH_D13_SUITES } from './batch-d13.mjs';
import { BATCH_EVAL, BATCH_EVAL_PREVIOUS, BATCH_EVAL_SUITES } from './batch-eval.mjs';
import { BATCH_F5, BATCH_F5_PREVIOUS, BATCH_F5_SUITES } from './batch-f5.mjs';
import { BATCH_F6_F76, BATCH_F6_F76_PREVIOUS, BATCH_F6_F76_REVERT, BATCH_F6_F76_SUITES } from './batch-f6-f76.mjs';
import { BATCH_F8, BATCH_F8_PREVIOUS, BATCH_F8_REVERT, BATCH_F8_SUITES } from './batch-f8.mjs';
import { arg, fail } from './release-common.mjs';

const BATCHES = Object.freeze({
  'f1-f4': Object.freeze({ name: 'f1-f4', label: 'F1–F4', migrations: BATCH_F1_F4, previous: BATCH_PREVIOUS, suites: BATCH_SUITES }),
  d13: Object.freeze({ name: 'd13', label: 'D13', migrations: BATCH_D13, previous: BATCH_D13_PREVIOUS, suites: BATCH_D13_SUITES }),
  eval: Object.freeze({ name: 'eval', label: 'EVAL', migrations: BATCH_EVAL, previous: BATCH_EVAL_PREVIOUS, suites: BATCH_EVAL_SUITES }),
  f5: Object.freeze({ name: 'f5', label: 'F5', migrations: BATCH_F5, previous: BATCH_F5_PREVIOUS, suites: BATCH_F5_SUITES }),
  'f6-f76': Object.freeze({
    name: 'f6-f76', label: 'F6–F7.6', migrations: BATCH_F6_F76, previous: BATCH_F6_F76_PREVIOUS, suites: BATCH_F6_F76_SUITES, revert: BATCH_F6_F76_REVERT,
  }),
  f8: Object.freeze({ name: 'f8', label: 'F8', migrations: BATCH_F8, previous: BATCH_F8_PREVIOUS, suites: BATCH_F8_SUITES, revert: BATCH_F8_REVERT }),
});

export function selectedBatch() {
  const name = arg('--batch') ?? 'f1-f4';
  if (!BATCHES[name]) fail(`--batch ${name}: lote desconocido (${Object.keys(BATCHES).join(', ')}).`);
  return BATCHES[name];
}

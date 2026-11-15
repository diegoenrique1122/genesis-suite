// Verificación de que lab:up y lab:down (históricos) no se presentan como herramientas completas y de que lab:down no detiene nada sin confirmación.
// No toca Docker: sin LAB_DOWN_CONFIRM el script termina antes de llamar a Docker o a supabase.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = (name) => readFileSync(new URL(`./lab/${name}`, import.meta.url), 'utf8');
const up = read('up.mjs');
const down = read('down.mjs');
assert.match(up, /INCOMPLETO/, 'up.mjs declara que es incompleto');
assert.match(up, /solo comprueba que Docker responde/i, 'up.mjs dice que solo comprueba Docker');
assert.match(up, /NO arranca ni prepara/, 'up.mjs dice que no arranca nada');
assert.match(down, /INCOMPLETO/, 'down.mjs declara que es incompleto');
assert.match(down, /PUEDE DETENER EL LABORATORIO HIST/, 'down.mjs advierte que puede detener el laboratorio histórico');
assert.match(down, /LAB_DOWN_CONFIRM/, 'down.mjs exige confirmación explícita');

const env = { ...process.env };
delete env.LAB_DOWN_CONFIRM;
const r = spawnSync(process.execPath, [new URL('./lab/down.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], { encoding: 'utf8', env });
assert.equal(r.status, 1, 'sin confirmación lab:down termina con código 1');
assert.match(r.stderr, /no se hizo nada/, 'y dice que no hizo nada');
assert.doesNotMatch(r.stdout + r.stderr, /Stopping|stopped/i, 'sin llamar a supabase stop');
console.log('verify-lab-scripts OK');

// lab:up (histórico, INCOMPLETO): solo comprueba que Docker responde. NO arranca ni prepara ningún laboratorio.
// Para el laboratorio aislado de A2.5 usa `npm run lab:a25:up`.
import { dockerOrExit } from './lib.mjs';

dockerOrExit();
console.log('lab:up: Docker responde. Este script NO arranca ni prepara ningún laboratorio (histórico e incompleto); usa `npm run lab:a25:up` para genesis-a25.');

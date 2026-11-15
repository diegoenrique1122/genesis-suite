// lab:down (histórico, INCOMPLETO): ejecuta `supabase stop` con la configuración de supabase/config.toml, cuyo project_id es
// "genesis-local-lab", es decir, PUEDE DETENER EL LABORATORIO HISTÓRICO y no el de A2.5. No es una herramienta general de apagado.
// Para apagar el laboratorio aislado de A2.5 usa `npm run lab:a25:down`.
// Por seguridad no actúa salvo que se confirme el destino de forma explícita: LAB_DOWN_CONFIRM=genesis-local-lab.
import { dockerOrExit, supabase } from './lib.mjs';

if (process.env.LAB_DOWN_CONFIRM !== 'genesis-local-lab') {
  console.error('lab:down: no se hizo nada. Este script detendría el laboratorio HISTÓRICO (genesis-local-lab), no el de A2.5.');
  console.error('  - Para apagar genesis-a25: npm run lab:a25:down');
  console.error('  - Para detener de verdad el histórico: definir LAB_DOWN_CONFIRM=genesis-local-lab y repetir.');
  process.exit(1);
}
dockerOrExit();
supabase(['stop']);

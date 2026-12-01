// Permite importar en Node los módulos de src/ que usan rutas relativas sin extensión (estilo Vite),
// por ejemplo getEntitlements.js -> '../plans/planDefinitions'. Solo afecta a rutas relativas sin extensión.
import { register } from 'node:module';

register(new URL('./resolve-extensionless.mjs', import.meta.url));

// Netlify `[build] ignore`: decide si Netlify compila este commit. Código de salida 0 = OMITIR la compilación; 1 = compilar.
// Desde la migración a Cloudflare, Netlify ya no compila nada por defecto (ni producción, ni ramas, ni vistas previas de PR):
// así, empujar la rama de la migración o abrir su PR no publica en Netlify una interfaz nueva contra un servidor sin migrar,
// ni consume créditos. Reversible sin commits: definir GENESIS_NETLIFY_BUILDS=enabled en las variables del sitio de Netlify
// (o retirar la línea `ignore` de netlify.toml). El sitio y sus despliegues anteriores se conservan.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const netlifyShouldBuild = (env) => String(env.GENESIS_NETLIFY_BUILDS ?? '').trim().toLowerCase() === 'enabled';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (netlifyShouldBuild(process.env)) {
    console.log('Netlify: compilación habilitada explícitamente (GENESIS_NETLIFY_BUILDS=enabled).');
    process.exit(1);
  }
  console.log(`Netlify: compilación omitida (${process.env.CONTEXT ?? 'contexto desconocido'}, ${process.env.BRANCH ?? 'rama desconocida'}). `
    + 'Génesis OS se publica en Cloudflare; ver docs/CLOUDFLARE_MIGRATION_CHECKPOINT.md.');
  process.exit(0);
}

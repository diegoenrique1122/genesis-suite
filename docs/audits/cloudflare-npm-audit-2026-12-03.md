# Migración a Cloudflare · Auditoría de dependencias npm (3 dic 2026)

Origen: la instalación de Workers Builds informó 15 vulnerabilidades (1 crítica). Análisis sobre `package-lock.json` de
`6cf51b2`, con `npm audit --json` y `npm ls`. No se usó `npm audit fix --force`.

## Antes (15: 1 crítica, 8 altas, 5 moderadas, 1 baja)

| Paquete (versión) | Gravedad | Quién lo trae | ¿Llega al navegador? | Exposición real |
|---|---|---|---|---|
| `react-router`/`react-router-dom` 7.18.2 | alta | dependencia directa | **Sí** | SPA sin SSR ni loaders/acciones de servidor: DoS de SSR, turbo-stream, meta refresh y CSRF de origen no aplican. ReDoS de `matchPath` solo afecta al navegador del propio usuario. Sin `redirect()` en `src/`. Bajo, pero hay parche compatible |
| `dompurify` 3.4.13 | baja | `jspdf` | Sí (módulo diferido de exportación) | Avisos de `IN_PLACE`, SMIL con XHTML y `SAFE_FOR_TEMPLATES`; jsPDF no usa esos modos con datos de terceros. Bajo |
| `cross-spawn` 7.0.6 | **crítica** | `eslint` | No | Inyección de órdenes en Windows al lanzar `.bat` con argumentos del atacante. Solo en la máquina de desarrollo durante el lint; no está en el paquete ni en la compilación de Cloudflare (Linux) |
| `vite` 8.2.1 | alta | directa (dev) | No | `launch-editor` y `server.fs` del servidor de desarrollo; la compilación no los usa |
| `zod` 4.4.3 | alta | `eslint-plugin-react-hooks` | No | Solo lint |
| `minimatch`, `brace-expansion`, `@eslint/config-array`, `eslint` | moderada/alta | `eslint` | No | DoS de patrones en lint |
| `postcss-selector-parser`, `source-map-js` | moderada/alta | `tailwindcss`, `postcss` | No | DoS en compilación con entradas propias |
| `ws` 8.21.0 → `miniflare` → `wrangler` 4.170.0 | alta | `wrangler` (dev) | No | DoS por pongs en el servidor local de `wrangler dev`; `wrangler deploy` no abre ese servidor |

## Corrección aplicada (`npm audit fix`, sin `--force`)

Solo cambia `package-lock.json` (ningún rango de `package.json`, ningún salto de versión mayor):
`react-router(-dom)` 7.18.7, `dompurify` 3.5.1, `cross-spawn` 7.1.2, `vite` 8.4.1 (rolldown 1.3.4), `eslint` 10.16.0,
`zod` 4.6.7, `minimatch` 11.0.10, `brace-expansion` 5.1.2, `postcss` 8.5.34, `postcss-selector-parser` 6.1.6,
`source-map-js` 1.3.0.

Resultado: `npm audit --omit=dev` → **0 vulnerabilidades** en lo que llega al navegador. `npm audit` total → 3 altas, todas la
cadena `ws` → `miniflare` → `wrangler`.

## Riesgo residual aceptado

`ws` 8.21.0 dentro de `miniflare` (que lo fija exactamente). La única corrección propuesta es bajar `wrangler` a 3.107.3
(versión mayor anterior, incompatible con la configuración y con Workers Builds actuales). Forzar `ws` con `overrides` saldría
del rango declarado por `miniflare` y podría romper el comando de despliegue de la publicación sin ensayo. Exposición: solo el
servidor local de `wrangler dev` en `localhost`; no forma parte del paquete servido ni del despliegue. Se revisará al publicar
`miniflare`/`wrangler` con `ws` ≥ 8.23.0.

## Verificación

- `npm run verify`: lint, 131/131 unitarias y compilación correctos con el lockfile nuevo.
- `cloudflare-review-build --deploy-dry-run`: compilación de revisión (59 archivos, compuertas apagadas, solo revisión) y
  `wrangler deploy --env review --dry-run` correctos.
- La aceptación de la puerta A se ejecuta sobre el commit que incluye este lockfile, servido por Cloudflare.

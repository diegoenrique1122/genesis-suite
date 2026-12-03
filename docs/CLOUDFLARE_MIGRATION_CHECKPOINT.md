# Migración integral a Cloudflare · Checkpoint

Última actualización: 2 de diciembre de 2026 (hora local; 3 dic UTC). Documento vivo: se reescribe en cada avance; el detalle
final irá en `docs/CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`. Plan de la ventana: `docs/CLOUDFLARE_MIGRATION_RELEASE_PLAN.md`.

## Estado

**MIGRACIÓN PENDIENTE.** Producción sin cambios (historial 79; Netlify sigue sirviendo `2eb55d3`). Bloqueada por dos
acciones de panel del usuario (ver «Bloqueos»).

| Punto | Estado |
|---|---|
| 1 · Reconciliación | **Hecho.** Inventario, clasificación de ramas, referencias de recuperación y paquete Git fuera del repo |
| 2 · Cloudflare de revisión reproducible + aceptación (puerta A) | Configuración reproducible **hecha** y probada en local; **aceptación pendiente**: falta conectar el Worker de revisión a Git y permitir su URL en Auth de revisión |
| 3 · Preparación de producción (puerta B) | Respaldo `prod-D` + Storage, restauración en Docker, ensayo F1–F4 433/433 con ciclo exacto, instalador probado, bloqueo de Netlify ensayado y plan escrito. Pendiente: repetir respaldo/ensayo ligados al commit final |
| 4 · Publicación y cierre | Pendiente (después de las puertas A y B) |

## Commits de la rama `release/cloudflare-migration-f4`

| Commit | Contenido |
|---|---|
| `edf364f` CFM1.0 | F4 aceptada e integrada (decisiones confirmadas) y primer checkpoint |
| `fe9e976` CFM2.0 | Alojamiento reproducible en Cloudflare (wrangler, compilación por destino, verificación del paquete servido, recuperación ante módulos antiguos, `ignore` de Netlify). Empujado a `origin` |
| `dfe8a00` CFM3.0 | Herramientas del lote F1–F4 (ensayo, instalación y registro por paso) y bloqueo reversible de Netlify |
| CFM4.0 (este) | Modo «paquete servido» en las pruebas de navegador, comprobación de Auth sin correo, entornos de Wrangler alineados con Workers Builds, aviso de Netlify y plan de publicación |

## Entorno

| | |
|---|---|
| Rama | `release/cloudflare-migration-f4` desde `develop` = `f4-closed` = `47d6b9b9ea3947bf75bdf684d30c36e26c169041` |
| Copia de trabajo | `C:\Users\diego\genesis-cloudflare` (CLI de Supabase enlazado a revisión `tmavvpogmyhecocmhrtz`; sin `.env*`) |
| Otras copias | Sin tocar: `genesis-f1` (`develop`), `genesis-f4`, `genesis-release-prod` (`bb6b25f`, enlazada a producción), `genesis-cloudflare-review` (paquete auxiliar, no es fuente de verdad) y el resto; 2 stashes intactos |
| Revisión | Supabase `genesis-f5-review` `tmavvpogmyhecocmhrtz`, historial 93 (F0–F4) |
| Producción | Supabase `Genesis Suite` `kfcprkjhlcimdfcxputm`, historial 79 (hasta `20261130170000`) |
| Cloudflare | Cuenta `7038b935366a76589e849fbcf3c38d17`; Worker de revisión `genesis-os-review` (subido a mano, sin Git) |
| Netlify | `genesis-os-pro` (equipo gratuito); despliegue publicado `6b0cf5da…` = commit `2eb55d3` (30 nov 2026) |

## Punto 1 · Reconciliación (hecho)

### Git

- `develop` = `f4-closed` = `47d6b9b`; etiquetas `f1-closed` → `91b4cc1`, `f2-closed` → `46f3fc9`, `f3-closed` → `3a22065`,
  `f4-closed` → `47d6b9b` (anotadas, comprobadas).
- `origin/main` = `b1d00ca` (PR #3), antecesor de `develop`. `main` local = `2eb55d3` (atrasada; no se usa ni se reinicia).
- Netlify sirve `2eb55d3`, no `b1d00ca`: el despliegue de PR #3 se omitió por créditos. Producción ejecuta hoy la interfaz
  `2eb55d3` contra un servidor con F0 y la corrección del alta.
- El repositorio de GitHub es **público**: todo lo que se empuja es visible (sin secretos ni datos personales).

### Ramas fuera de `develop`

| Rama | Contenido | Clasificación |
|---|---|---|
| `feat/nutricion-encuesta` (`e48cff8`) | Encuesta con equivalente en `develop` (`52a33bd`, misma migración `20261128022450`) + 3 commits de F10.2 | Sustituida (producto); F10.2 → fila siguiente |
| `test/recorrido-atleta-continuo` (`cd61baa`) | Recorrido alojado del atleta (F10.2): arnés, emulación y documento | Solo pruebas/documentación; pendiente de decidir si se adopta |
| `test/trainer-pro-v2-hosted` (`dc7f549`) | Aceptación alojada de Trainer Pro V2 (20/20) y evidencias | Solo pruebas/documentación. **No activa V2** |
| `integration/f5-2-a25` (`0974e7f`) | `.vscode/extensions.json` | Histórica |
| `audit/f1`, `audit/f5-2-a25` | Parches equivalentes ya en `develop` (`git cherry`) | Incorporadas |
| `feat/fase-1…4`, `chore/fase-0-test-harness`, `fix/alta-fotos-opcionales`, `release/f0-alta-fotos-opcionales`, `feat/protocol-reevaluation`, `feat/nutrition-womens-engine`, `fix/audit-p0-integrity-guards`, `consolidacion/genesis-2026-11-27`, `rebuild/core-architecture` | Antecesoras de `develop` | Incorporadas |
| `backup/*`, `origin/beta`, `origin/integration/f5-2-a25`, `origin/rebuild/core-architecture` | Antecesoras de `develop` | Históricas (se conservan) |

Ninguna rama aporta código de producto que falte en `develop`. No requiere decisión del usuario para esta migración.

### Recuperación

Etiquetas anotadas locales `recovery/cfm-2026-12-02/` + `develop-f4` (`47d6b9b`), `origin-main-pr3` (`b1d00ca`),
`netlify-served` (`2eb55d3`), `release-prod-worktree` (`bb6b25f`), `release-f0-phase-b` (`ffefafa`),
`unmerged-recorrido-f10-2` (`cd61baa`), `unmerged-nutricion-encuesta` (`e48cff8`), `unmerged-trainer-pro-v2-hosted`
(`dc7f549`), `unmerged-integration-f5-2-a25` (`0974e7f`). Fuera de Git:
`C:\Users\diego\genesis-backups\cloudflare-migration\refs-2026-12-02\` (`refs.txt`, `genesis-suite-all.bundle` con 58
referencias verificado, `SHA256SUMS`). ACL: solo el usuario y SYSTEM.

## Punto 2 · Cloudflare de revisión

### Configuración reproducible (en Git)

- `wrangler.jsonc`: nivel superior = **producción** `genesis-os` (`./dist-cloudflare/production`); `env.review` = **revisión**
  `genesis-os-review` (`./dist-cloudflare/review`). Workers Builds exige que el Worker del panel se llame `name` o
  `<name>-<entorno>`; `genesis-os` + `-review` coincide con el Worker existente (comprobado con la lectura de configuración
  de Wrangler 4.170.0: nivel superior → `genesis-os`, `--env review` → `genesis-os-review`). Alternativa SPA con
  `not_found_handling`; `public/_redirects` de Netlify no se publica (era la causa del bucle).
- `scripts/hosting/cloudflare-build.mjs --target review|production`: única entrada la clave pública (`VITE_SUPABASE_ANON_KEY`);
  descarta otras `VITE_*`, fija compuertas apagadas, VAPID versionada en producción, genera `_headers`, `robots.txt` (solo
  revisión), `version.json` y `<meta name="genesis-build">`, y revisa el paquete (destino, compuertas efectivas, sin secretos).
- `scripts/hosting/cloudflare-verify-served.mjs`: S.1–S.13 sobre lo que sirve Cloudflare.
- `tools/review/served-app.mjs` + `GENESIS_APP_URL`: las 5 pruebas E2E alojadas (F1, F2, F3, F4, alta) y 6 pruebas de navegador
  (idioma, marca, Women's, biblioteca de ejercicios, encuesta de nutrición, estadísticas/notificaciones/exportación) usan la
  candidata publicada en vez de `vite preview`/`vite dev`. Antes de crear cuentas QA exigen `version.json` de revisión, commit
  servido = commit esperado sin árbol sucio y paquete apto; solo admiten el host de revisión.
  Comprobado: rechaza el Worker manual actual («sin version.json») y la URL de producción, sin crear cuentas (limpieza 0).
- `tools/review/export-browser.mjs` (nuevo; ninguna prueba cubría la exportación desde la interfaz): el coach descarga el
  calendario semanal (PDF/Excel) y el historial (PDF/Excel) en escritorio y móvil, con firma real de archivo, módulos diferidos
  del mismo origen y sin errores; y simula una publicación nueva con la pestaña abierta (módulo antiguo → `index.html`): una
  sola recarga con marca anti-bucle, misma ruta profunda y exportación correcta después. **17/17** sobre la compilación de
  revisión servida con `vite preview` contra Supabase de revisión (limpieza 0); falta repetirlo sobre Cloudflare.

### Línea base del Worker manual (antes de Git)

`cloudflare-verify-served --target review`: **10/16**. Faltan `version.json`/meta (identidad), cabeceras de seguridad,
`X-Robots-Tag`/`robots.txt` y `no-cache` del service worker; asset inexistente → `index.html` 200. Apunta solo a revisión,
compuertas `false`, sin VAPID. La compilación local de la rama da 16/17 en `wrangler dev` (la que falta: commit con árbol sucio).

### Auth de revisión (sin enviar correos)

`tools/review/auth-redirect-check.mjs` (cuenta QA temporal, `generateLink` de administración, borrado en `finally`):
`https://genesis-os-review.diegoenrique1122.workers.dev/` **no está permitida** (cae en `site_url` = `http://localhost:3000`).
Limpieza comprobada: cuenta, `users_master` y avisos = 0. La app pide `redirectTo = <origen>/` (`src/pages/Login.jsx`), así
que basta añadir esa URL exacta.

### Aceptación (puerta A) · pendiente

Se ejecuta en cuanto el Worker de revisión sirva el commit de la rama: `verify:cloudflare:served` + E2E F1 (32), F2 (41),
F3 (24), F3.1 adversarial, F4 (23), alta (27), exportación + publicación con pestaña abierta (17) y navegador (idioma, marca,
Women's, biblioteca, encuesta, estadísticas), todos con `GENESIS_APP_URL`. Push/VAPID se trata aparte (revisión no tiene clave VAPID pública en Git).

## Punto 3 · Preparación de producción

| Elemento | Resultado |
|---|---|
| Respaldo `prod-D` | `C:\Users\diego\genesis-backups\prod-D\` (3 dic 04:29 UTC): roles, esquema, datos, historial, preimagen, instantánea y manifiesto sha256. Storage: 74 objetos (`athlete_evidence` 62 · 75 971 087 B; `genesis_brand_assets` 12 · 6 377 820 B; total 82 348 907 B), 74/74 verificados por tamaño y MD5. ACL solo usuario y SYSTEM |
| Deriva `prod-C` → `prod-D` | Datos 47/47 tablas iguales, huella igual, historial 79 = 79 |
| Restauración Docker | `genesis-restore` igual al respaldo (datos y catálogo) |
| Ensayo F1–F4 (`rehearse-batch`, commit `fe9e976`) | 9 pasos de 0,7–0,9 s; 433/433 pruebas SQL (F0 117, F1 30, F2 107, F3 74, F4 92, alta 13); reversión paso a paso = huella previa; datos tras revertir = respaldo; reaplicación idéntica; sin residuos |
| Impacto en datos | Solo F2 actualiza 26 filas de `private.nutrition_food_catalog`; 8 tablas privadas nuevas vacías |
| Huella de fase | base `132\|82\|35\|43\|1549c7f2…` → después `204\|82\|40\|51\|0f477ee5…` (difiere de revisión solo en `fn_hash` por `goal_change_owner_guard`, migración solo de revisión) |
| Instalador `apply-batch` | Preflight, ensayo en transacción revertida, aplicación, verificación de huella y registro de una fila por paso; 9/9 de extremo a extremo en el laboratorio con el historial real |
| Bloqueo de Netlify | `pgrst.db_pre_request` → `genesis_transition.block_legacy_origin()`: 503 `GENESIS_MOVED` solo para `genesis-os-pro.netlify.app`, ramas y despliegues; ciclo en revisión 24/24 + 7/7 invariantes (`docs/audits/cloudflare-gate-review-cycle-2026-12-02.txt`) |
| Aviso de Netlify | `tools/release/transition/netlify-notice/` (página bilingüe + `_redirects` 302), solo si hay créditos sin cargo |
| Plan | `docs/CLOUDFLARE_MIGRATION_RELEASE_PLAN.md`: puerta B, orden, parada/recuperación, pestañas antiguas, push, retención |

Secuencia mínima en producción: `20261201222303` → `20261201225919` → `20261202005535` → `20261202011916` →
`20261202014755` → `20261202032725` → `20261202161645` → `20261202181702` (F3.1) → `20261202203000`.

## Próximo paso exacto

1. Usuario: conectar `genesis-os-review` a Git y añadir su URL en Auth de revisión (ver «Bloqueos»).
2. Con el Worker sirviendo el commit de la rama: `npm run verify:cloudflare:served -- --target review --commit <sha>` y la
   batería de aceptación con `GENESIS_APP_URL=https://genesis-os-review.diegoenrique1122.workers.dev` (puerta A).
3. Puerta B: respaldo `prod-E`, ensayo ligado al commit final, PR a `main` con CI.

## Bloqueos (acciones del usuario)

1. **Cloudflare** → Workers & Pages → `genesis-os-review` → Settings → Build → Connect: app de GitHub de Cloudflare limitada a
   `diegoenrique1122/genesis-suite`; rama de producción `release/cloudflare-migration-f4`; builds de otras ramas desactivados;
   build command `npm run build:cloudflare:review`; deploy command `npx wrangler deploy --env review`; variable de compilación
   `VITE_SUPABASE_ANON_KEY` = clave publishable de **revisión**. Después, «Retry build» o un push a la rama.
2. **Supabase de revisión** → Authentication → URL Configuration → Redirect URLs → añadir
   `https://genesis-os-review.diegoenrique1122.workers.dev/` sin borrar las existentes. `Site URL` se deja como está.

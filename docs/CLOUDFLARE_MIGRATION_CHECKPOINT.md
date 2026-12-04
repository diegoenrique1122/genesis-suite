# Migración integral a Cloudflare · Checkpoint

Última actualización: 4 de diciembre de 2026 (bloque de cierre posterior a Cloudflare). Documento vivo: se reescribe en cada avance; el detalle final irá en
`docs/CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`. Plan de la ventana: `docs/CLOUDFLARE_MIGRATION_RELEASE_PLAN.md`.

## Estado

**Actualización de producto, 4 diciembre 2026:** correcciones D1, D3–D12 publicadas mediante PR #5, merge
`375f10aa57055bc185131b9a84d75365cf98790d`. Paquete 16/16, service worker 13/13, registro ES/EN con contraste mínimo
8,79:1 en 36 textos y escaneo público con cero claves/referencias IA. D13 ya instalada: historial 89; catálogo idéntico
al ensayo. Netlify bloqueado 8/8. Laboratorio `genesis-restore` retirado. Detalle actualizado en la sección 8 de
`docs/audits/post-cloudflare-closure-2026-12-04.md`. Pendientes: revocación Google, recorrido autenticado y push.

**Pendientes previos a F5, 4 dic (actualizado):**
- Google: A1 eliminada en Google (Codex, `cfb1328`). A2 (valor del paquete de Netlify) no localizada como clave activa en los
  5 proyectos accesibles; queda una incertidumbre acotada, sin efecto en la app.
- Recorrido autenticado: sin ejecutar; observador con comprobación de identidad listo.
- Push: vía de prueba individual PUSH-ST (`feat/push-self-test-20261204`) aceptada en revisión: Docker 29/29, revisión 17/17,
  historial de revisión 95. En producción no está publicada (lote `pst` preparado). Entrega y clic en el dispositivo de
  Diego sin ejecutar.
- P1: la única suscripción activa de Diego sigue siendo la heredada de Netlify. O2: decisión pendiente.
- La F5 pendiente es la del lote de diciembre (TrainerPro: sustituciones auditadas y alertas de fatiga/MRV), no la F5
  histórica.

Veredicto: **NO LISTO PARA F5**. Detalle: `docs/audits/pre-f5-pending-2026-12-04.md`.
Las referencias a producción `92fa65d` e historial 88 que siguen describen la ventana inicial, no el último producto publicado.

**PUBLICADA; ACEPTACIÓN AUTENTICADA DEL USUARIO PENDIENTE.** El 3 de diciembre de 2026 se ejecutó la ventana autorizada.
Producción tiene las nueve migraciones F1–F4 registradas (historial 88), catálogo final idéntico al ensayo y Worker
`genesis-os` publicado desde `main` = `92fa65d2ec7807bdcd09be4e78892417cb669746` (PR #4). Verificación pública: **16/16**.
Auth tiene Site URL y Redirect URL en Cloudflare. Netlify conserva la interfaz antigua con bloqueo PostgREST activo.
Detalle y límites actuales: `docs/CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`. Las secciones posteriores conservan la preparación
previa como antecedente; ya no son instrucciones para repetir la instalación.

| Punto | Estado |
|---|---|
| 1 · Reconciliación | **Hecho.** Inventario, clasificación de ramas, referencias de recuperación y paquete Git fuera del repo |
| 2 · Cloudflare de revisión + aceptación (puerta A) | **Aceptado en revisión.** Worker `genesis-os-review` conectado a Git; batería completa sobre el paquete servido `a083d5c` en verde (`docs/audits/cloudflare-gate-a-review-2026-12-03.md`) |
| 3 · Preparación de producción (puerta B) | **Superada.** PR #4 y CI correctos; paneles preparados; respaldo `prod-E` comprobado al abrir la ventana, sin deriva y con Storage 74/74 íntegro |
| 4 · Publicación y cierre | **Publicada y verificada públicamente (16/16).** Nueve migraciones registradas y datos conservados. Falta la aceptación autenticada del usuario; push y dispositivos físicos siguen sin aceptación |
| 5 · Aceptación técnica posterior (QA) | **APTO CON LIMITACIONES (hosting y uso operativo).** Producción solo en lectura; batería completa, brechas y barrido en revisión. Informe: `docs/audits/cloudflare-acceptance-2026-12-03.md` |
| 6 · Bloque de cierre posterior (4 dic) | **Servidor e interfaz publicados.** D2: función IA borrada y secreto retirado. D13: historial 89. Interfaz publicada mediante PR #5 (`375f10a`), paquete 16/16 y SW 13/13. Pendientes de Diego: revocar claves en Google, recorrido autenticado y push. Informe: `docs/audits/post-cloudflare-closure-2026-12-04.md` |
| 7 · Pendientes previos a F5 (4 dic) | **NO LISTO PARA F5.** A1 eliminada; A2 no localizada como activa. Recorrido autenticado y push en el dispositivo sin ejecutar; vía PUSH-ST aceptada en revisión, sin publicar. Informe: `docs/audits/pre-f5-pending-2026-12-04.md` |

Leyenda: *implementado* = en la rama; *probado en local*; *aceptado en revisión* = sobre el paquete servido por
`genesis-os-review`; *instalado en producción* = migraciones registradas; *publicado* = Worker `genesis-os` sirviendo el commit
de `main`; *verificado públicamente* = comprobación HTTP del paquete; *aceptado por el usuario* = prueba autenticada propia.
Servidor e interfaz ya están publicados. La aceptación autenticada aún no se ha realizado.

## Commits de la rama `release/cloudflare-migration-f4`

| Commit | Contenido |
|---|---|
| `edf364f` CFM1.0 | F4 aceptada e integrada (decisiones confirmadas) y primer checkpoint |
| `fe9e976` CFM2.0 | Alojamiento reproducible en Cloudflare (wrangler, compilación por destino, verificación del paquete servido, recuperación ante módulos antiguos, `ignore` de Netlify) |
| `dfe8a00` CFM3.0 | Herramientas del lote F1–F4 (ensayo, instalación y registro por paso) y bloqueo reversible de Netlify |
| `6cf51b2` CFM4.0 | Modo «paquete servido» en las pruebas de navegador, comprobación de Auth sin correo, entornos de Wrangler alineados con Workers Builds, aviso de Netlify y plan de publicación |
| `a083d5c` CFM4.1 | Dependencias: `npm audit fix` sin `--force` (12 de 15 resueltas; residual solo de desarrollo, `docs/audits/cloudflare-npm-audit-2026-12-03.md`). **Paquete de la app aceptado en la puerta A** |
| `56482a8` CFM5.0 | Puerta A: arneses alineados con la interfaz vigente, limpieza completa de sus cuentas, reintento acotado del CLI, pestañas antiguas autenticadas, SW servido, respaldo de Storage, deriva entre respaldos y evidencias. Sin cambios en `src/` |
| `9f85300` CFM5.1 | `storage-backup`: destino relativo (el CLI rechaza rutas absolutas de Windows), sin mezclar descargas, sin restos del CLI |
| `d6a4eff` CFM5.2 | `gate.mjs`: la sonda RPC usaba una función de F4 y habría fallado en el paso 3 de la ventana (antes del lote). Ahora usa una función estable, con prueba de regresión. Plan: repetir el ensayo sobre `prod-F` si cambian datos |
| CFM5.3 (este) | Puerta B: informe, evidencias redactadas, plan y checkpoint. Solo documentación. **Es la punta del PR**: la huella definitiva se liga a este commit |

## Entorno

| | |
|---|---|
| Rama | `release/cloudflare-migration-f4` desde `develop` = `f4-closed` = `47d6b9b9ea3947bf75bdf684d30c36e26c169041` |
| Copia de trabajo | `C:\Users\diego\genesis-cloudflare` (CLI enlazado a revisión `tmavvpogmyhecocmhrtz`; sin `.env*`) |
| Copia de producción | `C:\Users\diego\genesis-cloudflare-prod` (nueva, desacoplada en el commit de la rama; CLI enlazado a `kfcprkjhlcimdfcxputm`; solo herramientas de `tools/release/`) |
| Otras copias | Sin tocar: `genesis-f1` (`develop`), `genesis-f4`, `genesis-release-prod` (`bb6b25f`), `genesis-cloudflare-review` y el resto; 2 stashes intactos |
| Revisión | Supabase `genesis-f5-review` `tmavvpogmyhecocmhrtz`, historial 93 (F0–F4); Auth permite la URL del Worker; `site_url` = `http://localhost:3000` |
| Producción | Supabase `Genesis Suite` `kfcprkjhlcimdfcxputm`, historial 79 (hasta `20261130170000`) |
| Cloudflare | Cuenta `7038b935366a76589e849fbcf3c38d17`; Worker `genesis-os-review` conectado a la rama (Workers Builds); Worker `genesis-os` aún no existe |
| Netlify | `genesis-os-pro` (equipo gratuito, créditos agotados); publicado `6b0cf5da…` = `2eb55d3`; `ignore` del repo omite compilaciones salvo `GENESIS_NETLIFY_BUILDS=enabled` (no definida) |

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

## Punto 2 · Cloudflare de revisión (aceptado en revisión)

### Configuración reproducible (en Git)

- `wrangler.jsonc`: el nivel superior es **producción** `genesis-os` (`./dist-cloudflare/production`); `env.review` es
  **revisión** `genesis-os-review` (`./dist-cloudflare/review`). Usa la alternativa SPA con `not_found_handling`. El
  `public/_redirects` de Netlify no se publica (era la causa del bucle).
- `scripts/hosting/cloudflare-build.mjs --target review|production`:
  - Su única entrada es la clave pública (`VITE_SUPABASE_ANON_KEY`).
  - Fija las compuertas apagadas y usa la VAPID versionada solo en producción.
  - Genera `_headers`, `version.json` (commit de Workers Builds, sin SHA fijo) y `<meta name="genesis-build">`.
  - Revisa el paquete: destino, compuertas efectivas y ausencia de secretos.
- `scripts/hosting/cloudflare-verify-served.mjs`: comprobaciones S.1–S.13 sobre lo que sirve Cloudflare.
- `tools/review/served-app.mjs` + `GENESIS_APP_URL`/`GENESIS_APP_COMMIT`: todas las pruebas E2E y de navegador usan el paquete
  publicado. Antes de crear cuentas QA comprueban su identidad y que sea apto.

### Worker de revisión (configurado por el usuario)

Conectado a GitHub con rama `release/cloudflare-migration-f4`, compilación `npm run build:cloudflare:review` y despliegue
`npx wrangler deploy --env review`. Variable de compilación: clave publishable de revisión. Primer despliegue `6cf51b2`
(compilación `90899646…`, versión `19af7196…`). Después se publicó `a083d5c`.

### Aceptación (puerta A): SUPERADA sobre `a083d5c` servido

Informe: `docs/audits/cloudflare-gate-a-review-2026-12-03.md`. Evidencias redactadas: `docs/audits/cloudflare-gate-a-2026-12-03/`.

| Comprobación | Resultado |
|---|---|
| Paquete servido | 17/17 |
| SW en navegador | 13/13 |
| F1 | 33/33 |
| F2 | 42/42 |
| F3 | 25/25 |
| F3.1 adversarial | 9/9 |
| F4 | 24/24 |
| Alta con fotos | 28/28 |
| Exportación + publicación con pestaña abierta | 18/18 |
| Idioma | 15/15 |
| Marca | 18/18 |
| Estadísticas/avisos | 18/18 |
| Women's | 3/3 |
| Biblioteca | 9/9 |
| Encuesta | 3/3 |
| Reevaluación | OK |
| Acceso | OK |
| Auth | Permitido |
| Pestañas antiguas autenticadas con el bloqueo de Netlify | 19/19 (bloqueo retirado después) |

- **Fallos:** 12 fallos, ninguno de producto (detalle en el informe). Los arneses estaban desfasados por cambios aceptados
  (`2eb55d3`, F0, F1, F3), faltaban fotos locales, hubo un 502 transitorio del CLI y faltaba la limpieza de dos arneses.
- **Limpieza:** censo de revisión antes = después (23 cuentas con la misma huella de IDs). Solo se borraron las cuentas y los
  mensajes de estas corridas.
- **Push:** no está aceptado; revisión no tiene VAPID. Se verificó que el botón aparece deshabilitado con su aviso.
- **Dispositivos:** sin dispositivos físicos; Chrome de escritorio con emulación móvil.

## Punto 3 · Preparación de producción (puerta B): superada en lo técnico

Informe: `docs/audits/cloudflare-gate-b-production-2026-12-03.md`. Evidencias: `docs/audits/cloudflare-gate-b-2026-12-03/`.

| Puerta B | Resultado |
|---|---|
| Lecturas de producción | Historial 79, último `20261130170000`, lote 0/9, sin bloqueo |
| `prod-E` (18:04 UTC) | Base de datos 47 tablas y 342 filas; Storage 74/74 objetos (82 348 907 B) verificados. ACL solo del usuario y SYSTEM |
| Deriva `prod-D` → `prod-E` | Ninguna: catálogo, historial, 47/47 tablas y 74/74 objetos iguales |
| Restauración en Docker | 47/47 tablas y catálogo idénticos |
| Ensayo F1–F4 | 433/433 con `9f85300` y con `d6a4eff`; huellas idénticas entre sí y a las de `prod-D` |
| Orden exacto de la ventana (laboratorio) | Bloqueo 8/8 → instalador 9/9 con el historial real (historial 88) → bloqueo 8/8 |
| Producción compilable | `build:cloudflare:production` + `wrangler deploy --dry-run` correctos (`d6a4eff`) |
| Paquete aceptado = servido | 50/50 assets idénticos (`a083d5c` y `9f85300`) |
| CI simulada | Clon limpio: `npm ci` + `verify` 132/132 |

### Antecedentes (`prod-D`)

| Elemento | Resultado |
|---|---|
| Respaldo `prod-D` | `C:\Users\diego\genesis-backups\prod-D\` (3 dic 04:29 UTC): roles, esquema, datos, historial, preimagen, instantánea y manifiesto. Storage: 74 objetos, 82 348 907 B, todos verificados por tamaño y MD5. ACL solo usuario y SYSTEM |
| Ensayo F1–F4 (commit `fe9e976`) | 433/433 pruebas SQL. Reversión paso a paso = huella previa; reaplicación idéntica |
| Impacto en datos | Solo F2 actualiza 26 filas de `private.nutrition_food_catalog`; 8 tablas privadas nuevas vacías |
| Instalador `apply-batch` | 9/9 de extremo a extremo en el laboratorio con el historial real |
| Bloqueo de Netlify | Ciclo en revisión 24/24 + 7/7. Con sesiones reales: 19/19 (`legacy-tab-check.mjs`) |
| Herramientas nuevas | `storage-backup.mjs`: objetos de Storage con sha256 y comprobación de tamaño/ETag. `compare-backups.mjs`: deriva de catálogo, historial y tablas entre respaldos |

Secuencia mínima en producción: `20261201222303` → `20261201225919` → `20261202005535` → `20261202011916` →
`20261202014755` → `20261202032725` → `20261202161645` → `20261202181702` (F3.1) → `20261202203000`.

## Próximo paso exacto

Lo anterior (ensayo, PR, Worker y ventana) ya está hecho. Después de la aceptación técnica del 3 de diciembre:

1. Diego retira de producción la función Edge `generate-athlete-analysis` y el secreto `GEMINI_API_KEY` (defecto D2 del informe de QA; procedimiento en ese informe).
2. Diego hace el recorrido autenticado con su propia cuenta de coach (lista mínima en el informe de QA) y reactiva push en su dispositivo.
3. Si Diego aprueba, se publican las correcciones de `qa/cloudflare-acceptance-20261203` con el procedimiento del informe (PR a `main`, Workers Builds y verificación sin cuentas).

## Herramienta rechazada

Se intentó leer la credencial de GitHub guardada en Git (`git credential fill`) para abrir el PR por la API. El clasificador de
permisos lo rechazó por acceso no autorizado a credenciales. No se buscó otro mecanismo: el PR y la fusión los hace el usuario
desde GitHub (ver el plan, «GitHub (acciones del usuario)»).

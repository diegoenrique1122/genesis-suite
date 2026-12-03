# F1 · Checkpoint (lote de actualización: objetivos, imágenes y rendimiento)

> **Numeración.** Esta F1 es la del lote de actualización de diciembre de 2026. No sustituye las fases F0–F11 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md`. Las correspondencias están en `docs/CLOSING_REPORT_F1.md` (sección B).

Última actualización: 2 de diciembre de 2026 (UTC).

## Estado

**F1 CERRADA EN REVISIÓN** (2 dic 2026). Pendiente: la revisión de cierre antes de F2. Informe: `docs/CLOSING_REPORT_F1.md`.

## Base y destino

| | |
|---|---|
| Rama | `feat/fase-1-goals-storage` (local), creada desde `develop` |
| `develop` | Creada localmente desde `b1d00cacdd17ada27018131ff27a317602c46cb5` (merge del PR #3). No existía ni en local ni en el remoto |
| Base | `b1d00ca` = merge de `2eb55d3` y `ffefafa`, con el árbol idéntico a `ffefafa`. Contiene F0 (`20261130160000`) y la corrección de fotos (`20261130170000`) |
| Copia de trabajo | `C:\Users\diego\genesis-f1`, sin `.env*` |
| CLI | `supabase/.temp` apunta a `tmavvpogmyhecocmhrtz` (`genesis-f5-review`), confirmado por la propia base (ver abajo) |
| Laboratorio | Docker `genesis-f1` (puertos 54480–54489), espejo exacto del catálogo de staging |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance. No se consulta ni se modifica |
| Publicación | Netlify no publicó `b1d00ca` (créditos). `main` ≠ paquete publicado. Sin push, PR, merge ni deploy en F1 |

**Instrucciones aplicables:** no hay `AGENTS.md` en el repositorio ni en el perfil del usuario. Se aplica `CLAUDE.md`. El encargo de F1 sustituye su paso de «presentar plan y esperar aprobación»: pide implementar y cerrar.

**Destino confirmado en staging** (consulta de solo lectura, 1 dic 2026 22:04 UTC):
- 84 versiones, F0 y la corrección registradas;
- la versión exclusiva de staging `20261128051602 goal_change_owner_guard`;
- alta `07340926…` (fotos opcionales).

## Línea base (1 dic 2026, antes de cualquier cambio de F1)

| Prueba | Destino | Resultado |
|---|---|---|
| `npm run verify` | local, `b1d00ca` | exit 0 |
| Suites F0 (`f0-sql.mjs`) | Docker `genesis-f1` | 117/117 |
| Suites F0 (`f0-sql.mjs`) | staging (transacciones revertidas) | 117/117, 0 residuos |
| Fotos opcionales (`optional-photos-check.mjs --installed`) | Docker `genesis-f1` y staging | 13/13 y 13/13 |
| Alta E2E alojada (`onboarding-hosted-e2e.mjs`) | staging, Auth, Edge y Storage reales | 27/27 (corrida `alta41cd9`). Limpieza: 0 residuos; 46/46 tablas idénticas a la instantánea previa |
| Huella del laboratorio frente a staging | — | idéntica: funciones `cabaa466`, políticas `e0995e2c`, permisos `7fb6269f`, Storage `e3acb465` |

## Inventario (resumen; detalle en el informe de cierre)

**Objetivos.** Hoy se guardan como etiquetas en español: `Pérdida de Grasa`, `Ganancia Muscular`, `Recomposición`. La interfaz mostraba la última como «Recomposición (Mantenimiento)».

- **Validación en servidor:**
  - `private.validate_athlete_domain_authority()`, en 3 lugares;
  - `genesis_goal_change` (SUBMIT).
- **Texto libre, sin lista:** la Edge `genesis-athlete-boundary` (≤ 2000 caracteres), el borrador del alta (≤ 2000), la encuesta y la reevaluación (≤ 250).
- **Consumidores con comparación literal:**
  - `nutritionProposal` (Mifflin-St Jeor);
  - macros heredadas de `ClientProfile` y de `ElArquitecto`;
  - `legacyEdits`, exportación, ficha, panel de cambio de objetivo.
- **Staging hoy:** 7 `Pérdida de Grasa` y 3 nulos. No hay cambios de objetivo ni borradores.

**Fotos.** Hay 3 puntos de subida del atleta, ninguno comprime:
- fotos iniciales del alta;
- fotos de progreso (`uploadAthletePhoto`);
- evidencia de comidas (Disciplina).

Bucket `athlete_evidence`: privado, 10 MB, JPEG/PNG/WebP/HEIC/HEIF. La pertenencia se valida por la primera carpeta de la ruta; la extensión no se restringe.

## Trabajo completado

| Commit | Contenido |
|---|---|
| `fbff9b4` F1.0 | Base, laboratorio `genesis-f1` y línea base |
| `73dbb4f` F1.A1 | Migración del contrato de objetivos (servidor), suite SQL F1 y ciclo |
| `827f325` F1.A2 | Interfaz y estimadores sobre el contrato de objetivos |
| `6e10f61` F1.B | Compresión de fotos (alta, progreso y comidas) |
| `622b52a` F1.C | Índice con evidencia (`system_notifications (created_at desc)`) y candidatos descartados |
| `68c5ae5` F1.H0 | Herramienta de instalación y registro verificable en revisión |
| `6ca108b` F1.H1 | Checkpoint de la instalación |
| `5616781` F1.E0 | E2E alojado de F1 y encuesta reabierta legible |
| `19db365` F1.E1 | E2E con limpieza garantizada y herramienta de limpieza por corrida |
| (cierre) | Informe, mapa, continuidad, checkpoint y evidencias |

**Instalado y registrado en staging (1 dic 2026):**

| Versión | Migración | sha256 del blob | Historial |
|---|---|---|---|
| `20261201222303` | `genesis_f1_goal_contract` | `f6ad8ef70df6…` | 84 → 85 |
| `20261201225919` | `genesis_f1_notification_activity_index` | `64b5ace7b679…` | 85 → 86 |

- **Antes:** ensayo revertido en staging, con F1 30/30 y F0 117/117.
- **Cada aplicación:** primero un ensayo revertido; después, el catálogo resultante es idéntico al estado probado en Docker.
- **Después:** F1 30/30, F0 117/117 y fotos 13/13. Los datos son idénticos a la instantánea previa: 46/46 tablas.

## Pruebas realizadas (resumen)

| Prueba | Resultado |
|---|---|
| `npm run verify` | exit 0, 51 unitarias |
| Navegadores reales (compresión) | Chrome, Edge, WebKit y Firefox 17/17 cada uno, más fotos reales sin personas (Wikimedia Commons; licencias en el informe) |
| Ciclos en Docker | objetivos 12/12, índice 8/8, completo 3/3, con huella exacta |
| Evidencia de índices | dos corridas completas y una a menor volumen (`docs/audits/f1-index-evidence-2026-12-01.json`) |

## Próximo paso exacto

Revisión de cierre de F1 por Diego: el informe, las etiquetas ES/EN de los objetivos y las decisiones de la sección K. **No empezar F2 hasta esa revisión.**

Último commit: el de cierre de F1 (ver `git log`). Pruebas finales en staging tras todos los E2E:
- F1 30/30, F0 117/117 y fotos 13/13;
- datos 46/46 idénticos a la instantánea previa a la instalación;
- E2E F1 32/32 (`f1850a4a`) y alta 27/27 (`altef9f66`).

## Bloqueos y procesos temporales activos

- **Sin bloqueos externos.**
- **Laboratorio Docker `genesis-f1`:** detenido, con el volumen conservado. Tiene las dos migraciones de F1 aplicadas y 0 filas. Para volver a levantarlo: `GENESIS_LAB=genesis-f1 npm run lab:f0:up`.
- **Navegadores de Playwright** (WebKit y Firefox) en `%LOCALAPPDATA%ms-playwright`. `playwright-core` está instalado con `--no-save`.
- **Fotos de prueba sin personas** en `.lab/f1/pd-photos` (fuera de Git; licencias en el informe, sección E).
- **Sin cuentas QA en staging:** todas las corridas se limpiaron y se comprobó que no quedan.

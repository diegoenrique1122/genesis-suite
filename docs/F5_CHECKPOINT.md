# F5 · Checkpoint (lote de diciembre: Trainer Pro, sustituciones auditadas y alertas de rendimiento y volumen)

> **Numeración.** Esta F5 es la del lote de actualización de diciembre de 2026 (puerta en la sección 14 de
> `docs/audits/evaluation-continuity-2026-12-04.md`). No es la F5 histórica del mapa («Arquitecto y nutrición»). En el mapa
> corresponde sobre todo a **F4.3–F4.4** (ejecución, historial y fidelidad), **F8.3/F8.7** (informe y progresión) y **F6.5**
> (el coach ve alertas reales). No incluye la generación personalizada completa de la rutina inicial (ver «Fuera de alcance»).

Última actualización: 4 de diciembre de 2026 (UTC).

## Estado

**F5.1 terminado en Docker; F5.2 en curso.** Nada instalado todavía en revisión (se instala en F5.5, tras el ensayo).

| Bloque | Qué | Estado |
|---|---|---|
| F5.0 | Base, inventario, contrato y laboratorio | Hecho |
| F5.1 | Servidor: contrato de ejecución auditado (migración 1) | Hecho en Docker (suite 33/33, ciclo A/B 23/23); revisión en F5.5 |
| F5.2 | Servidor: volumen, tendencias, referencias, contexto energético y tarjetas en «Hoy» (migración 2) | Pendiente |
| F5.3 | Interfaz: Trainer Pro, Entreno, Historial y «Hoy» | Pendiente |
| F5.4 | Pruebas (unitarias, SQL, ciclo A/B, concurrencia, escala, E2E local) | Pendiente |
| F5.5 | Revisión: ensayo, instalación, registro, E2E alojada y regresiones | Pendiente |
| F5.6 | Cierre: informe, checkpoint, mapa y continuidad | Pendiente |

## Base y entornos

| | |
|---|---|
| Base | `origin/main` = `bbcd99e` (PR #7, EVAL publicada) + los dos commits de documentación pendientes de PR (`0a8267d`, `3e7af76`, rama `docs/eval-publication-20261204`). Avance rápido desde `main`: solo `docs/` |
| Ascendencia | `f1-closed`…`f4-closed`, D13 (`37b6d26`) y EVAL (`9101a69`…`2e196f0`) están en `main`. `develop` = `47d6b9b` ⊂ `main` (0 commits exclusivos); no se toca |
| Rama | `feat/fase-5-trainerpro-fatigue` (sin upstream; sin push) |
| Copia de trabajo | `C:\Users\diego\genesis-f5`, sin `.env*`; CLI enlazado a `tmavvpogmyhecocmhrtz` (`genesis-f5-review`) |
| Otras copias | Sin tocar (16 worktrees, 2 stashes) |
| Revisión | Historial **97** (incluye PUSH-ST `20261204170000`), catálogo = estado EVAL.5 (`213\|82\|41\|52\|220959a0…`). 2 sesiones de entrenamiento (1 sin detalle), 0 decisiones de triaje, 19 cuentas QA anteriores (no se tocan) |
| Laboratorio | Docker `genesis-f5` (54520–54529), espejo del esquema de revisión sin datos |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance. Historial 91, banderas V2 e invitaciones apagadas. No se lee ni se escribe |

**Diferencias con los números del prompt.** Los recuentos históricos son referencias: el historial real de revisión es 97 (no
93) porque incluye D13, PUSH-ST y EVAL; producción tiene 91 porque PUSH-ST no se publicó. El catálogo de ejercicios del coach
tiene las entradas que genera `src/data/coachExerciseCatalog.js` (13 grupos musculares); se cuentan en el informe de cierre.

## Inventario de Trainer Pro (solo lectura, código de la base)

**Escritura (una sola vía).** `public.genesis_athlete_complete_training_session(day, zone, performance)` (SECURITY INVOKER) →
`private.genesis_athlete_complete_training_session_impl` (SECURITY DEFINER, definición vigente = D4, `20261125120000`).
- El servidor resuelve atleta (desde el token), coach, programa activo con entrenamiento, rutina aprobada, instantánea del
  día (`workout_snapshot`), fecha local (`local_date` en la zona IANA del dispositivo, validada) y `completed_at`.
- Solo inserción, idempotente por `(athlete_id, program_id, local_date, routine_day)`. Sin UPDATE/DELETE para usuarios
  (RLS solo SELECT; sin permisos de escritura). Las sesiones guardadas son inmutables.
- Formato 1: series presentes = completadas; no distingue omisiones. `{}` = finalizada sin detalle.
- Formato 2 (D4): estado por serie `COMPLETED`/`SKIPPED`; `substitution.executed_name` (texto); el índice sigue al prescrito.
  No guarda motivo, autor explícito, identificador de catálogo del sustituto ni revisión del contrato.

**Compuerta de compilación** `VITE_TRAINER_PRO_V2_WRITE` (apagada en producción y en la revisión publicada):
- Apagada: Trainer Pro solo ofrece lo que el formato 1 puede guardar. **No hay omisiones ni sustituciones posibles.**
- Encendida: omitir serie, «Omitir series restantes», «Hice otro ejercicio» y finalizar sin detalle con confirmación.

**Lectores** (no dependen de la compuerta): `buildSessionReport` (informe del coach en Historial), `summarizeTrainingHistory`,
`analyzeTraining` (Historial: distribución por grupo con «RIR ≤ 2», e1RM Epley 2–10 repeticiones y RIR 0–2, recuperación),
`buildHistoricalProgressionRecommendations` (Trainer Pro), `classifySession` (Disciplina F3), y en servidor la inactividad,
hitos y cobertura de F4 (solo existencia y fechas de sesiones).

**Disciplina F3 (puente ya existente).** Una sesión de Trainer Pro fija el estado del día por su `local_date`: todas las
series prescritas completadas → REALIZADO; omitidas y completadas → PARCIAL; todas omitidas → NO_REALIZADO; series sin
dato → detalle insuficiente. Con sesión registrada, F3 no ofrece ni acepta la declaración «¿entrenaste?»
(`GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED`). El calendario es semanal; no existen excepciones ni reprogramaciones.

**Cola de F4.** `private.genesis_triage_cards` (calculada al leer, sin cron), decisiones por actor con sello del hecho
(`private.triage_decisions`), acciones y destino por categoría, idempotencia por `request_id`.

**Otros datos.** Catálogo del coach con grupo principal, región, equipo y patrón (sin músculos secundarios). Objetivo F1
(`FAT_LOSS` y otros), plan nutricional efectivo F2 (`target_calories_kcal` de la versión vigente) y mantenimiento estimado
del motor F2 (`rationale.energy.maintenanceKcal` de la propuesta que originó la versión). No existe dato de consumo real.
`src/services/syncWearableData.js` genera fatiga al azar y nadie lo importa: no se usa.

**SFR.** No existe en el código, la base ni la documentación ningún dato de relación estímulo/fatiga (*SFR*). Interpretación:
término de la misma familia que MV/MEV/MRV. F5 **no inventa** valoraciones de SFR; queda como decisión pendiente (fuente:
referencia del coach por ejercicio o valoración del atleta). Con las banderas apagadas no cambia nada.

## Contrato de F5 (diseño aprobado por la adenda; se implementa por bloques)

### 1. Escritura (F5.1): se amplía el contrato v2, no se crea otra vía
- Misma RPC y misma implementación privada (se redefine; mismos permisos). El formato guardado **sigue siendo
  `schema_version: 2`**: los lectores actuales lo siguen leyendo igual, también tras una reversión.
- Revisión opcional `contract_revision: "f5-execution-1"` en el payload v2. Con ella el servidor exige y guarda:
  - **sustitución**: `executed_name` (como D4), `reason` (obligatorio), `note` (opcional, ≤ 200), `executed_catalog_id`
    (opcional; debe existir en el catálogo versionado del servidor y su nombre coincidir). El servidor añade
    `executed_muscle_group`, `executed_equipment` y `catalog_version` desde el catálogo, `recorded_by_role: "ATHLETE"` y
    `recorded_at` (hora del servidor);
  - **omisión**: si alguna serie del ejercicio es `SKIPPED`, `omission.reason` obligatorio (y `note` opcional); el servidor
    añade autor y hora;
  - motivos: `EQUIPMENT_UNAVAILABLE`, `PAIN_OR_DISCOMFORT`, `FATIGUE`, `TIME`, `COACH_INSTRUCTION`, `OTHER`.
- Revisión del contrato de cada sesión: si está guardada, `contract_revision` (`f5-execution-1`); si no, la deduce el lector de
  `schema_version` (1 = formato 1; 2 = formato 2 de D4). No se añade una clave a los payloads antiguos para no cambiar en nada
  lo que guardan v1 y D4 (decisión de implementación: la regresión exige igualdad byte a byte). `{}` se conserva igual.
- Sin la revisión F5, v1 y v2 se validan **exactamente** como hoy (D4). Un cliente nuevo contra un servidor sin F5 falla con
  error explícito (claves no admitidas); nunca se degrada en silencio.
- Detalles comprobados: el catálogo admite el nombre en español o en inglés de la entrada; la entrada no puede ser la misma
  del prescrito («no es una sustitución»); la nota se normaliza (espacios) y rechaza caracteres de control; el cliente no
  puede enviar `recorded_by_role`, `recorded_at` ni los datos del catálogo (se rechazan).
- La sustitución solo afecta a esa ejecución: no cambia la rutina aprobada ni sesiones anteriores. Sesiones guardadas
  inmutables; **no** se añade corrección, edición ni borrado.

### 2. Volumen ejecutado (F5.2)
- Cuenta series `COMPLETED` con repeticiones ≥ 1 (formato 1: series presentes). No cuentan omitidas, vacías, ambiguas ni
  programadas.
- Categorías por serie (criterio operativo de presentación, no prueba de hipertrofia): **RIR 0–4** (0 ≤ RIR ≤ 4),
  **RIR 5** (4 < RIR ≤ 5), **RIR > 5**, **RIR no registrado**.
- Atribución: una serie cuenta **una vez** en el grupo principal. Prescrito: el grupo guardado en la instantánea de la sesión
  (`muscle`, histórico). Sustituto: el grupo del catálogo guardado en la propia sesión; sin identificador → «Sin clasificar».
  Grupo personalizado o heredado no canónico → «Sin clasificar». **Sin músculos secundarios** (el catálogo no los tiene; no se
  inventan ponderaciones).
- Clasificación versionada: `f5-muscle-groups-1` (13 grupos del catálogo). La atribución sale de datos guardados en cada
  sesión, así que un cambio de catálogo no reescribe informes pasados.
- Semana: lunes–domingo según `local_date` de la sesión (la fecha local que fijó el servidor al registrar).

### 3. Referencias MV / MEV / MRV del coach (F5.2)
- Configurables por el coach Evolución o Élite asignado, por grupo, con ámbito **atleta** o **por defecto del coach**
  (la del atleta prevalece). Series semanales enteras 0–100, coherentes (MV ≤ MEV ≤ MRV entre las indicadas).
- Sin referencia → «Sin referencia configurada». **Sin valores predeterminados.**
- Solo inserción con revisión esperada e idempotencia; autor, fecha del servidor y ámbito. Borrar = nueva revisión vacía.
- Se comparan con las series **RIR 0–4** de la semana; las series sin RIR se muestran aparte («comparación incompleta»).

### 4. e1RM, comparabilidad y tendencia (F5.2)
- e1RM estimado (Epley): `kg × (1 + reps/30)` con carga > 0, 2–10 repeticiones y RIR entero 0–2 registrado (mismo dominio que
  la tabla de Historial). LB → kg con 0,45359237. Se distingue del **rendimiento observado** (carga × repeticiones de esa
  serie) y del **volumen**.
- Valor representativo de una sesión y ejercicio: la serie elegible con mayor e1RM (empate: menor número de serie). Regla
  fija y verificable: todas las series elegibles se listan.
- Identidad comparable: `catalog_id` de la instantánea, o nombre exacto + grupo coincidentes con una entrada del catálogo
  (marcado como «identificado por nombre»). Personalizados o heredados sin identificador fiable → **no comparables**.
- Impiden comparar: sustitución (interrumpe la serie del prescrito; el sustituto con catálogo tiene su propia serie), equipo
  distinto cuando ambos se conocen, falta de carga, repeticiones o RIR, o fuera del dominio. Equipo no especificado → se
  compara y se marca la limitación.
- **Tendencia de rendimiento a la baja**: tres observaciones comparables consecutivas A > B > C, redondeadas a 0,1 kg
  (tolerancia numérica, no umbral fisiológico). No es diagnóstico de fatiga, sobreentrenamiento, lesión ni de MRV superado.

### 5. Contexto energético (F5.2)
- Objetivo vigente (código F1). Déficit planificado = mantenimiento estimado (propuesta F2 de la versión efectiva **hoy**)
  − kcal de esa versión, solo si ambos son válidos. Consumo real: **desconocido** (marcar comidas no acredita calorías).
- `FAT_LOSS` activa la salvaguarda conservadora (la alerta de volumen sobre MRV), sin etiquetarse como déficit comprobado.
- Nada se modifica automáticamente: volumen, frecuencia, cargas, rutinas y nutrición quedan en manos del coach.

### 6. Alertas en la cola de F4 (F5.2)
- Categorías nuevas en `genesis_triage_cards`: `PERFORMANCE_TREND` (Registros), `VOLUME_REFERENCE` (Registros, solo con
  referencia MRV configurada y objetivo `FAT_LOSS` o déficit planificado > 0) y `PAIN_SIGNAL` (Contacto: motivo
  «dolor o molestia» en una sustitución u omisión; revisión y adaptación por el coach, sin diagnóstico).
- Solo el coach asignado y activo, atleta activo con programa de entrenamiento ACTIVO, sesiones del propio coach.
- Sello = evidencia: la misma evidencia no duplica tarjetas; un dato nuevo cambia el sello y la reabre (regla F4). Aplazar,
  descartar, pedir información y reabrir como en F4; reasignación: decisiones del actor, el coach nuevo empieza en limpio;
  desactivación o programa no activo: sin tarjetas. Sin push, correo ni mensajes automáticos.

### 7. Interfaz (F5.3)
- Trainer Pro (atleta): con la compuerta encendida, motivo obligatorio al sustituir u omitir, ejercicio del catálogo
  opcional; aviso de no continuar con dolor. Apagada: sin cambios (formato 1).
- Entreno (coach): resumen semanal (volumen por grupo y categoría, referencias, tendencias, señales de dolor, contexto
  energético) y «Ver detalle en Historial». Historial: misma fuente (RPC) para volumen y tendencias; vocabulario de RIR único.
- «Hoy»: las tres categorías nuevas con acciones concretas, ES/EN.

## Fuera de alcance

- Generación personalizada completa de la rutina inicial desde la encuesta (estado previo: `generateWeeklyRoutine` genera una
  plantilla por entorno y plan; el coach la edita desde la biblioteca). Se registra aparte en el mapa.
- Corrección o edición de sesiones guardadas, reprogramación de sesiones (excepciones de calendario: pendiente de F6), SFR,
  músculos secundarios, push o correo de alertas, cambio automático de rutinas o nutrición.

## F5.1 · Resultados (Docker `genesis-f5`)

Migración `supabase/migrations/20261205010000_genesis_f5_training_execution_audit.sql` y su reversión, generadas por
`scripts/lab/f5-build-execution-migration.mjs` a partir del texto exacto de D4 (`--check` verifica que coinciden) y el
catálogo por `scripts/lab/f5-catalog-sql.mjs` (101 entradas, `--check`). **Tablas que toca:** crea
`private.training_exercise_catalog` (referencia, sin acceso de clientes); lee `public.athlete_training_sessions` para sus
aserciones sin modificar ninguna fila. Funciones: redefine `private.genesis_athlete_complete_training_session_impl` y crea
`private.genesis_f5_execution_params()`.

| Prueba | Resultado | Evidencia |
|---|---|---|
| Suite `supabase/tests/f5/10_execution_contract.sql` con la migración | 33/33 | `docs/audits/f5-trainerpro/lab/f5.1-suite-with-migration.json` |
| La misma suite sin la migración | 13/33: pasan las 13 de regresión v1/D4, RLS e inmutabilidad; fallan las 20 garantías F5 (D4 rechaza la revisión con `PERFORMANCE_INVALID`; E.29/E.30 porque el catálogo y los parámetros no existen) | `…/f5.1-suite-without-migration.json` |
| Ciclo `scripts/lab/f5-execution-migration-cycle.mjs` | 23/23 | `…/f5.1-migration-cycle.json` |

Ciclo: **A** (sin datos F5) aplicar → reaplicar rechazado → revertir con huella **exacta** de la base e implementación = D4
(md5 `b04df4f3…`) → revertir otra vez rechazado → deriva de D4, ausencia de D4 y F5.2 presente rechazados → reaplicar con la
misma huella; los datos no cambian en ningún paso. **B** (con datos F5, en una transacción aislada que se revierte): tras
revertir, las sesiones F5 y v1 siguen ahí byte a byte, el coach las sigue leyendo, una sesión nueva con revisión F5 se
rechaza de forma explícita y v2 de D4 se acepta; reinstalar F5.1 no toca lo guardado. Sin residuos `f0-*`.

Huellas del catálogo (Docker = espejo de revisión): base `213|82|41|52|220959a0…|…|833bb7f9…`; con F5.1
`214|82|41|53|bdb74dde…|…|114cc5ae…`. `npm test` 166/166 y lint sin errores.

## Próximo paso exacto

F5.2: migración `20261205020000_genesis_f5_training_insights.sql` (parámetros, referencias del coach, lectura de volumen,
e1RM y tendencias, contexto energético y tarjetas en la cola de F4) con su reversión (estrategia B: archivo privado) y suites.
El laboratorio `genesis-f5` queda con F5.1 aplicada.

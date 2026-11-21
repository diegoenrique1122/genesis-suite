# F4.3 / F4.4 — Validación local: de la rutina del atleta al historial y a la lectura del coach

Fecha: 21 nov 2026 (UTC). Rama `integration/f5-2-a25`, partida `9fe6539`. Entorno: laboratorio local `genesis-a25` con cuentas ficticias; no se tocó ningún proyecto remoto, Netlify ni `.env.local`. Prueba repetible: `npm run lab:a25:f43` (`tools/local-lab/a25/f43-training-execution.test.mjs`, 47 comprobaciones, 47 PASS). Se distingue **[P] probado** (ejecutado contra la base local o el código real) de **[R] revisado en el código** (sin ejecutarlo en un navegador).

## 1. Recorrido trazado
| Paso | Qué ocurre hoy | Dónde |
|---|---|---|
| Rutina que ve el atleta | Si `routine_status` ≠ `NEW` y existe `athletes_profile.training_plan`, se muestra ese plan; si no, `generateWeeklyRoutine` genera uno. La captura de series solo se habilita con estado `APPROVED` [R] | `AppTrainerPro.jsx` |
| Qué captura el checklist | Por serie: peso, repeticiones y RIR (campos numéricos) y una unidad **global** LB/KG. **No hay** casilla de «serie completada», ni «omitida», ni sustitución, ni nota [R] | `AppTrainerPro.jsx`, `workoutPerformanceData.js` |
| Armado del payload | `buildWorkoutPerformanceData` omite todo lo no capturado; una serie con algún dato exige repeticiones; sin nada capturado devuelve `{}` [P] | `src/utils/workoutPerformanceData.js` |
| Qué acepta la RPC | `genesis_athlete_complete_training_session` (SECURITY DEFINER): valida contra el día aprobado, canoniza (añade `exercise_name`), guarda **un registro por atleta, programa, fecha local y día de rutina** [P] | migraciones `20261007015633` y `20261008163601` |
| Qué conserva el historial | `athlete_training_sessions`: `workout_snapshot` (rutina de ese día), `performance_data`, zona horaria, fecha local, `coach_id` de ese momento. Solo `SELECT` para `authenticated`; sin `INSERT/UPDATE/DELETE` [P] | tabla + política `athlete_training_sessions_select_authorized` |
| Qué consume la progresión | `buildHistoricalProgressionRecommendations`: por ejercicio, la **última serie** (mayor número) con carga > 0, repeticiones y RIR presentes, de sesiones del mismo día de rutina y **misma unidad**; compara por nombre del snapshot [P] | `TrainerProEngine.js` |
| Quién lo lee en pantalla | Solo el atleta, en «Referencia de progreso» de Trainer Pro, limitado al **programa de entrenamiento activo ahora** [R] | `trainingHistoryService.listTrainingHistory` |

**Lectura permitida en base de datos ≠ informe en la interfaz.** El coach asignado **puede** leer las sesiones de su atleta (política `is_assigned_coach`) [P], pero **ninguna pantalla del coach** consume `athlete_training_sessions` ni `performance_data` (solo `AppTrainerPro` y su servicio de historial) [P: búsqueda en `src`]. Hoy el coach no ve la ejecución.

## 2. Evidencia por caso
| Caso | Resultado | Evidencia |
|---|---|---|
| Sesión parcial (ej. 1: 3 de 4 series; ej. 2 sin registrar; ej. 3 con una serie) | Se guarda solo lo registrado; el snapshot conserva la rutina completa (3 ejercicios, 4 series el primero) | C1a–C1f [P] |
| Serie completada / omitida a propósito / sin registrar | **Brecha G1:** omitida y sin registrar son idénticas (ausentes). Un `status:SKIPPED` o `skipped:true` es **rechazado** por la RPC | C1g, C2a–C2c [P] |
| Sustitución de ejercicio | **No representable:** `substituted_for` o un `exercise_name` distinto se rechaza (`EXERCISE_INVALID`) | C2d [P] |
| Carga o RIR ausentes | **Representable:** se guardan sin esas claves; `weight:null` se normaliza a ausente; carga `0` explícita se conserva como `0`; RIR decimal (0.5) y repeticiones `0` se aceptan | C1d, C1e, C2m.1–2 [P] |
| Unidades | Una sola unidad por sesión (`KG`/`LB`); unidad por serie o inválida se rechaza; la progresión **no convierte** entre unidades (sin referencia si cambia la unidad) | C2f, C2g, C5c [P] |
| Nota libre del atleta (dolor, motivo de omisión) | **No representable:** una clave `notes` se rechaza | C2e [P] |
| Sesión sin detalle | **Brecha G2:** `{}` marca el día como completado sin ningún dato; indistinguible de «no registré nada» | C2m.3 [P] |
| Corregir una sesión guardada | **Brecha G3 (decisión de producto pendiente):** reenviar el mismo día devuelve `already_completed` y no sustituye lo guardado; el atleta no puede editar, borrar ni insertar | C3c, C3d [P] |
| Editar la rutina después de registrar | El historial sigue mostrando lo prescrito ese día (snapshot y ejecución idénticos); la rutina vigente sí cambia | C3a–C3b [P] |
| Acceso del coach asignado / otros | Atleta 3/3, coach asignado 3/3, Super Admin 3/3; otro coach Elite 0, coach de otro atleta 0, otro atleta 0; el coach no puede modificar ni usar la RPC del atleta | C4a–C4g [P] |
| Cambio de coach | La lectura sigue la asignación **vigente**: el coach saliente pierde acceso y el entrante lo gana, aunque `sessions.coach_id` conserva al coach original | C4i–C4j [P] |
| Progresión | Con una sesión parcial usa la serie 2 (60 KG × 8, RIR 1) e **ignora** series sin carga/RIR o con carga 0; solo 1 de 3 ejercicios obtiene referencia, sin avisar de lo omitido; si el coach renombra el ejercicio no cruza con el histórico; el RIR objetivo es el de la rutina **vigente** | C5a–C5e [P] |
| Servicio de historial con la sesión del coach | Las dos consultas de `listTrainingHistory` funcionan con la sesión del coach (1 programa, 3 sesiones) | C4h [P] |

### Brecha adicional G5 (validación de la RPC, hallada en esta prueba)
La RPC valida con comparaciones que valen `NULL` cuando falta el campo, de modo que **campos obligatorios ausentes pasan**: serie sin `reps`, serie sin `set_number`, payload sin `schema_version` y payload sin `exercises` se aceptan y se guardan (C2n.1–C2n.4 [P]). El constructor de la UI sí exige repeticiones, por lo que hoy solo se alcanza con un cliente que llame a la RPC directamente (el propio atleta sobre su sesión). El contrato (`comment` de la función y el servicio) dice que valida y canoniza; esto es una incongruencia, no un cambio de contrato.

### Regresión corregida (acotada, sin cambiar contrato)
`AppTrainerPro.jsx` mostraba los campos de serie con `value={setData.x || ''}`: un `0` capturado (carga 0, repeticiones 0, RIR 0) se veía **vacío** aunque el estado y el payload lo enviaban. Se cambió a `??` en los tres campos (3 líneas). Probado por inspección del fuente (C5g); el efecto visual **no** se ejecutó en un navegador [R].

## 3. Qué ve hoy el entrenador y el informe mínimo
Hoy el coach asignado no tiene pantalla: puede leer filas, pero la interfaz no las muestra. Informe mínimo propuesto (solo lectura; **sin cambio de esquema ni de permisos**, usa la política existente):
1. Por atleta → lista de sesiones (fecha local, día de rutina, programa), sin limitarse al programa activo (hoy `listTrainingHistory` solo lee el vigente).
2. Por sesión → **prescrito ese día** (`workout_snapshot`: ejercicios, series, repeticiones, RIR) junto a **lo registrado** (`performance_data`, con su unidad).
3. Diferencias por ejercicio y serie: *registrada* (con carga/RIR o su ausencia), *sin registro* (no aparece en `performance_data`), y repeticiones/RIR frente a lo prescrito. Mientras no exista G1, «sin registro» cubre tanto omitida como no capturada y debe rotularse así, sin afirmar que fue omitida.
4. Un servicio de lectura para coach (p. ej. `listAthleteTrainingSessions`) que no dependa de `athlete.coach_id` del lado del atleta; la autorización la sigue dando RLS.

## 4. Propuestas (no aplicadas; requieren decisión)
**P-A — Endurecer la RPC (migración nueva).** Rechazar con los códigos existentes `…PERFORMANCE_SET_INVALID` / `…EXERCISE_INVALID` / `…PERFORMANCE_INVALID` / `…SCHEMA_UNSUPPORTED` cuando falten `reps`, `set_number`, `exercise_index`, `schema_version` o `exercises` (`IS DISTINCT FROM`/`coalesce` en cada comprobación). Prueba que debe pasar: `C2n.1–C2n.4` invertidas (cada payload → su código `…INVALID`, 0 filas) y todas las demás comprobaciones de `lab:a25:f43` siguen en PASS. No altera sesiones ya guardadas.
**P-B — Contrato de omisión y sustitución (`schema_version: 2`, decisión de producto).** Estado explícito por serie y por ejercicio (`COMPLETED` / `SKIPPED`; ausente = sin registro) y `substituted_with` con el nombre sustituto, manteniendo `exercise_index` del prescrito. Pruebas: C2a–C2d pasan a «aceptada y conservada»; la progresión ignora series `SKIPPED` y sustituciones; el informe distingue completada/omitida/sin registro. Hasta decidirlo, G1 y la sustitución quedan documentadas como no representables.
**P-C — Informe del coach** (sección 3): cambio solo de interfaz y servicio; prueba: con la sesión del coach asignado se listan las sesiones del atleta con prescrito frente a registrado, y con otro coach no aparece nada (ya cubierto en C4c).
**No se decide aquí:** si el atleta puede corregir una sesión guardada (y cómo se conserva la trazabilidad), ni si la progresión puede modificar una rutina aprobada; hoy la progresión es solo informativa («tu rutina aprobada no se modifica automáticamente») [R].

## 5. Qué falta para completar F4.3/F4.4
Mínimo: (1) P-C, el informe del coach; (2) P-A, validación de campos obligatorios; (3) decisión sobre P-B (omisión/sustitución) y sobre la corrección de sesiones. Con (1) y (2) la sesión parcial se guarda y se lee de forma coherente; (3) es necesaria para cumplir «omisiones explícitas» y «sustituciones» del mapa maestro.

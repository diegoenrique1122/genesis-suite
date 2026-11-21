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

## 6. P-C implementado: informe de entrenamiento del coach (21 nov 2026, UTC)
**Qué se hizo.** Panel de solo lectura «Historial de ejecución» en la pestaña **Entreno** de la ficha del atleta (`/coach/client/:id`), debajo del editor existente y fuera del bloqueo Elite del override. No toca P-A, P-B, esquema, RPC ni políticas.
- Componente `src/components/TrainingExecutionReport.jsx`; lógica pura `src/utils/trainingExecutionReport.js`; montaje en `src/pages/ClientProfile.jsx` (solo si el atleta cargado coincide con la ruta, con `key` por atleta).
- Lectura: `listTrainingHistory` **sin cambios** (mismo servicio, RLS actual).
- Por sesión: fecha local, hora (en la zona de la sesión), día y título de la rutina, **rutina guardada en esa sesión** (`workout_snapshot`: series, reps, RIR, descanso) y, por ejercicio y serie, peso (con su unidad), repeticiones y RIR.
- Reglas: serie o dato ausente → «Sin registro» (no se distingue omitida de no capturada; el panel lo dice); **0 registrado se muestra como 0**; sesión sin detalle → «Sesión finalizada sin series registradas» (con la rutina guardada visible); datos sin `set_number` válido, series repetidas, ejercicio con nombre distinto al del snapshot o índice fuera de rango → se muestran aparte con la limitación, **sin inferir** a qué serie corresponden; snapshot ilegible → aviso.
- Estados: carga, error con «Reintentar», ausencia de sesiones.

**Alcance verificable y efecto del filtro del servicio.** `listTrainingHistory` busca el programa `ACTIVE`/`SCHEDULED` de entrenamiento (`TRAINING`/`BOTH`) vigente ahora (`starts_at ≤ ahora < ends_at`) de ese atleta y coach y lee solo las sesiones de ese programa (hasta 50 más recientes en el panel). Efecto: **las sesiones de programas vencidos, pausados, cancelados o de un coach anterior no aparecen**, aunque la política de lectura las permite al coach asignado (C6a [P]: en la base el coach lee 4 sesiones; el servicio devuelve 3). El panel lo declara en pantalla. Ampliar el alcance a programas anteriores es una **decisión de producto** (continuidad al renovar o vencer, cambio de coach, F1.3) y, si se limita por coach saliente, de permisos; queda **pendiente**.

**Resultados por caso** (`npm run lab:a25:f43browser`, 24 comprobaciones; 3 corridas consecutivas con 21/21 antes de añadir los estados de error y vacío, y 24/24 después; `npm run lab:a25:f43`, 48/48; `node scripts/verify-training-report.mjs`, parte de `npm test`):
| Caso | Resultado |
|---|---|
| Sesión parcial guardada desde Trainer Pro (ceros, carga/RIR ausentes, ejercicio omitido) y abierta por el coach asignado | R1, R3–R7 [P]: 2 sesiones; rutina guardada «Press A»; 0 KG/0/0 como valores; carga y RIR ausentes y series sin dato como «Sin registro»; ejercicio sin nada: 6 «Sin registro» y ningún valor; prescrito del snapshot |
| Sesión finalizada sin detalle | R8 [P]: «Sesión finalizada sin series registradas» y la rutina guardada visible |
| Editar el plan vigente después | E1, R2, R3 [P]: el editor muestra «Press Editado A»; el informe sigue mostrando «Press A» |
| Coach ajeno | X1, X2 [P]: ninguna respuesta de la API trae la rutina ni la ejecución, y la pantalla no muestra sesiones ni datos del atleta |
| Cambio de atleta A→B→A en la misma sesión (con 1,5 s de retraso en la lectura) | S1–S4 [P]: el panel nunca mostró «Rutina Alfa» bajo B ni «Rutina Beta» bajo A (tras el cambio de ruta confirmado en pantalla) |
| Error / vacío / carga | G1–G3, S2 [P]: error con «Reintentar» y recuperación; vacío con el alcance; carga visible |
| Ceros en Trainer Pro | Z1 [P]: los ceros capturados se ven (regresión corregida). **Z2 [P] — limitación:** al recargar, Trainer Pro **no rehidrata** los campos de captura (quedan vacíos aunque la sesión existe); los ceros persisten en el historial, y se ven en el panel del coach. Rehidratar la pantalla del atleta no se hizo (no se pidió; es un cambio aparte) |
| Lógica pura | `verify-training-report.mjs` [P]: parcial, ceros frente a ausencia, sin detalle, serie sin número, repetida, nombre distinto, snapshot ilegible |

**Notas de la verificación.** En una primera corrida el chequeo de cambio de atleta marcó una muestra con «Rutina Alfa» en el primer fotograma tras cambiar la URL: era el instante anterior a que React aplicara la ruta (el panel seguía ligado al atleta A de la ruta A); se corrigió la prueba para esperar a que React aplique la ruta antes de muestrear, y quedó estable en las corridas siguientes. Capturas del recorrido, en `.lab/a25/browser/` (fuera de Git).

**Hallazgo previo en `ClientProfile` (no corregido; fuera de P-C).** Al cambiar `:id` por navegación sin remontar, la ficha **mantiene los datos del atleta anterior** (incluido el editor de la rutina) hasta que termina de cargar el nuevo, y si el nuevo no se puede leer (`if (!profileData) return setLoading(false)`) los conserva indefinidamente. El panel nuevo lo evita (solo se monta si el atleta cargado coincide con la ruta), pero el resto de la ficha no. Conviene un encargo aparte.

**Qué falta de F4.3/F4.4 tras P-C.** P-A (validación de campos obligatorios en la RPC, abajo), la decisión de P-B (omisión explícita y sustitución) y la de corrección de sesiones; el alcance histórico del informe y la rehidratación de Trainer Pro quedan pendientes de producto.

## 7. Siguiente encargo concreto: P-A (endurecer la RPC)
**Alcance:** una migración nueva (no editar las existentes) que redefina `private.genesis_athlete_complete_training_session_impl` rechazando, con los códigos ya existentes, los payloads con `schema_version`, `exercises`, `exercise_index`, `set_number` o `reps` ausentes o con tipo incorrecto (`IS DISTINCT FROM`/`coalesce` en cada comprobación; sin cambiar tablas, permisos ni el formato que ya se guarda).
**Prueba que debe pasar** (`npm run lab:a25:f43`, invirtiendo C2n.1–C2n.4): cada uno de los cuatro payloads incompletos devuelve su `GENESIS_TRAINING_SESSION_…_INVALID`/`SCHEMA_UNSUPPORTED`, deja 0 filas, y todas las demás comprobaciones de C1–C6 y del recorrido de navegador siguen en PASS; los registros ya guardados no cambian (hash de `performance_data` previo = posterior).
**Condiciones:** primero en `genesis-a25` y con cuentas ficticias; la migración no se aplica en ningún proyecto remoto sin autorización aparte (F5 sigue pausada en P3-base, trozo 2).

## 8. Corrección: la ficha del atleta ya no retiene datos del atleta anterior (21 nov 2026, UTC)
**Hallazgo resuelto** (el de §6). **Causa [P]:** `ClientProfile` conservaba su estado al cambiar `:id` (`loading` no volvía a `true`, `athlete` y el editor no se limpiaban) y `fetchExpediente` no era cancelable, por lo que una respuesta tardía de una navegación anterior podía sobrescribir al atleta de la ruta actual; además `if (!profileData) return setLoading(false)` dejaba al atleta anterior visible cuando el nuevo era inaccesible y un error de lectura se confundía con «no encontrado». **[R]** Por código: `setEditablePlan` solo se asignaba si el nuevo atleta tenía rutina (nunca se limpiaba), de modo que, sin remontar, un atleta sin rutina habría heredado el editor del anterior y «Guardar Override y Aprobar» habría podido escribir esa rutina en el atleta equivocado (no se ejecutó ese escenario destructivo).

**Reproducción previa al cambio [P]** (`npm run lab:a25:profileroute`, código anterior): A→B con demora de 2,5 s: **28 muestras** con datos de A bajo la ruta de B y sin estado de carga (C1a/C1b FAIL); A→B→A con B lento: la ficha **terminó mostrando a B bajo la ruta de A** (47 muestras erróneas, C2a FAIL) y la prueba no pudo continuar.

**Cambio (acotado a `src/pages/ClientProfile.jsx`, +27/−4):**
1. `ClientProfile` pasa a ser un envoltorio que monta `ClientProfileContent` con `key={id}`: cada atleta de la ruta tiene su propia instancia con estado limpio; la respuesta tardía de una navegación anterior se aplica a una instancia ya desmontada y no puede reintroducir datos ni acciones.
2. Estado de carga (`profile-loading`) sin datos ni acciones durante la transición.
3. Nuevo estado `profile-load-failed` con «Reintentar» cuando la lectura del atleta falla; «Atleta no encontrado» (`profile-not-found`) cuando no existe o RLS no lo deja ver; un id que no es UUID (`22P02`) cuenta como no encontrado.
Sin cambios de esquema, RPC ni permisos. Efecto colateral deliberado: al cambiar de atleta la ficha vuelve a la pestaña «General».

**Evidencia por caso tras el cambio [P]** (`npm run lab:a25:profileroute`, 18/18 en 3 corridas consecutivas):
| Caso | Resultado |
|---|---|
| A→B con demora (2,5 s) | C1a–C1c: 0 muestras con datos de A, estado de carga sin selector de estado ni botón de aprobar, y termina mostrando B |
| A→B→A con respuestas fuera de orden (B tarda 3,5 s, se vuelve a A a los 300 ms) | C2a–C2b: termina en A; la respuesta tardía de B nunca la reemplaza (0 muestras erróneas) |
| A → atleta de otro coach / id inexistente / id malformado | C3a–C3c: «Atleta no encontrado», sin datos ni acciones de A |
| A → B con la carga cortada | C3d–C3e: «No se pudo cargar el expediente» con «Reintentar» sin datos de A; al reintentar aparece B |
| Edición legítima | C4a–C4c: tras A→B→A la edición se guarda en A y no toca a B; aprobar desde B guarda la rutina de B |
| Aislamiento del historial de Entreno | C5a–C5b y `lab:a25:f43browser` (24/24, ajustado para reabrir Entreno tras cada cambio): B solo ve «Rutina Beta» y A solo «Rutina Alfa» |

## 9. P-A: la RPC exige los campos obligatorios (21 nov 2026, UTC) — migración nueva, solo validada en `genesis-a25`
**Migración:** `supabase/migrations/20261110120000_genesis_training_performance_required_fields_pa.sql` (no aplicada en ningún proyecto remoto; sería la migración 56). Redefine con `CREATE OR REPLACE` únicamente `private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)` (misma firma; el envoltorio público, tablas, privilegios y comentarios no cambian). Definición de partida: la vigente de `20261008163601` (B.3.2), idéntica a la de `genesis-a25` y a la del remoto (hash por función de P2). El `diff` frente a esa definición son 5 sustituciones, ninguna más.

**Causa de G5:** los cinco chequeos obligatorios eran `jsonb_typeof(x -> 'k') <> 'number'` o `(x ->> 'k') !~ '^[0-9]+$'`; con la clave **ausente** ambos operandos son `NULL`, la condición vale `NULL` y no se lanza el error. Un `null` JSON explícito ya se rechazaba (`jsonb_typeof` devuelve el texto `'null'`); solo se colaban las claves ausentes.
**Cambio:** `<> 'number'`/`<> 'array'`/`<> 1` → `IS DISTINCT FROM`; `(x ->> 'k') !~ patrón` → `coalesce(x ->> 'k', '') !~ patrón`. Misma familia de códigos existentes:
| Campo | Código |
|---|---|
| `schema_version` | `GENESIS_TRAINING_SESSION_PERFORMANCE_SCHEMA_UNSUPPORTED` |
| `exercises` | `GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID` |
| `exercise_index` | `GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID` |
| `set_number`, `reps` | `GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID` |
Sin cambios: `weight` y `rir` siguen opcionales (ausentes o `null`), los ceros válidos (reps 0, carga 0, RIR 0, `exercise_index` 0), las sesiones parciales, `{}` (finalizada sin detalle) y `exercises: []`.

**Prueba reproducible** (`npm run lab:a25:f43`, 71/71 en dos corridas consecutivas): confirma el destino (`assertTarget`), guarda con la RPC vigente la sesión parcial «histórica» (C1), prueba la brecha **antes**, aplica el archivo de migración **solo en `genesis-a25`**, valida, y al terminar **revierte** la función a su definición previa (comparación byte a byte, `PA.rev`); el laboratorio queda como el remoto.
| Caso | Resultado [P] |
|---|---|
| Antes de la migración | PA.pre.1–4: sin `schema_version`, sin `exercises`, serie sin `set_number` y serie sin `reps` se **aceptaban**; PA.pre.5: sin `exercise_index` ya se rechazaba con el mismo código (lo frenaba una comprobación posterior), es decir, ese campo no era una brecha real |
| Aplicación | PA.apply.1–2: la definición cambió; privilegios de ejecución y comentario idénticos |
| Histórico | PA.apply.3–4: la sesión guardada antes no cambió (misma fila y datos) y sigue legible por el coach y alimentando la progresión |
| Obligatorios ausentes o `null` | C2n.1a–5b: 11 payloads (ausente y `null` de los cinco campos, más `schema_version` en texto) se rechazan con su código **tanto en un día nuevo como sobre una sesión ya guardada**, sin crear filas (C2n.7: siguen las 3 sesiones previas) ni tocar la existente (C2n.6, mismo hash) |
| Opcionales, ceros y sin detalle | C2o.1–3: ceros conservados como 0; `weight`/`rir` ausentes o `null` aceptados y guardados sin esas claves; `exercises: []` aceptado. C1, C2a–C2m (parcial, sesión sin detalle, omisión y sustitución rechazadas) y C3–C6 siguen en PASS |
| Reversión | PA.rev: función idéntica a la inicial; sin sesiones de prueba |

**Decisión pendiente (fuera de alcance, sin cambios):** un ejercicio sin la clave `sets` se sigue aceptando y se guarda con `sets: []` (C2o.4). Es de la misma familia de la brecha (campo obligatorio por contrato que pasa por `NULL`), pero no estaba en la lista de P-A; endurecerlo es un cambio de una línea análoga con el código `GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID`. Queda para decisión de producto junto con P-B.
**Antes de aplicarla en un proyecto real:** revisar la migración en la revisión aislada (P3a) y comprobar el registro de migraciones; F5 sigue pausada en P3-base, trozo 2.

## 10. P-B, primera entrega implementada (21 nov 2026, UTC) — solo `genesis-a25`
Contrato: `GENESIS_F4_3_F4_4_CONTRATO_P_B.md`. Alcance entregado: `schema_version: 2` con `sets` obligatorio por ejercicio, estado por serie (**completada**, **omitida explícitamente**, **sin registro** = serie ausente), «Omitir series restantes» (conserva las completadas), finalizar sin detalle con confirmación explícita y `exercises: []`, y lectura de v1 y v2 en el informe del coach y la progresión. **Fuera de esta entrega:** sustituciones (la RPC las rechaza con `…EXERCISE_INVALID`), correcciones posteriores y ampliación del historial.

**Migración nueva:** `supabase/migrations/20261120120000_genesis_training_performance_contract_pb.sql` (posterior a P-A `20261110120000` y a la versión reservada `20261113120000` de coexistencia, que **no** es requisito). `CREATE OR REPLACE` solo de `private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)`; construida sobre el cuerpo de P-A (7 cambios sobre él); tiene una guarda: **falla si P-A no está aplicada** (D1.3). Sin tablas, permisos ni códigos de error nuevos. v1 conserva exactamente el comportamiento de P-A (incluida la aceptación de un ejercicio sin `sets`, decisión D6: no endurecer v1).

**Orden de implementación seguido:** RPC y su prueba → lectores (informe y progresión) → constructor v2 → Trainer Pro (último).
- Archivos: migración; `src/utils/trainingExecutionReport.js` (estado por serie y formato), `src/components/TrainingExecutionReport.jsx` («Omitida», rótulo «Formato anterior»), `src/utils/TrainerProEngine.js` (las omitidas no entran), `src/utils/workoutPerformanceData.js` (constructor v2, `skipRemainingSets`, `summarizeExecution`; el constructor conserva `schemaVersion: 1`), `src/pages/AppTrainerPro.jsx` (botón «Omitir»/«Deshacer» por serie, «Omitir series restantes», resumen del día, confirmación de «sin detalle»).
- Pruebas: `npm run lab:a25:pb` (66), `npm run lab:a25:pbbrowser` (29), `scripts/verify-workout-performance-v2.mjs` (parte de `npm test`) y los suites anteriores ajustados (`lab:a25:f43` 71, `lab:a25:f43browser` 24, `lab:a25:profileroute` 18).

**Evidencia por caso [P]** (todas contra `genesis-a25`; P-A y P-B se aplican en orden y la función se restaura al terminar, comprobado byte a byte):
| Caso | Resultado |
|---|---|
| Definición de la RPC | D2.1–D2.5: contiene P-A y P-B; misma firma, `SECURITY DEFINER`, `search_path` vacío; propietario, privilegios y comentario intactos; sesiones v1 previas sin cambios. D1.3: P-B sin P-A falla y no cambia nada |
| Sesión parcial con omisión, serie sin registro y ceros | PB1.1–1.8, U1–U5, S2, R1–R5: se guarda con `status` por serie; la serie omitida no guarda valores; las sin registro no existen en lo guardado; el cero (carga, reps y RIR) se conserva y se ve como 0 en checklist e informe; carga/RIR ausentes no se inventan; el informe muestra «Omitida» y «Sin registro» por separado |
| «Omitir series restantes» | U3, verify: conserva la serie completada (incluido el cero) y omite solo las restantes; idempotente |
| Finalizar sin detalle | PB2.3–2.4, S3–S4, R7: sin acciones pide confirmación; descartarla no guarda nada; confirmarla guarda `exercises: []` (v2); el informe dice «Sesión finalizada sin series registradas»; la progresión no la usa |
| Acciones ya registradas al finalizar | PB2.1–2.2, S1, S5, R8: no pide confirmación; solo omitidas también se conserva como detalle |
| Rechazos v2 | PB3.a–y: 23 payloads inválidos (`COMPLETED` sin reps, `SKIPPED` con valores, sin/estado desconocido, sin `sets`, repetidos, fuera de rango, sustitución, versión 3, etc.) devuelven su código existente, sin filas nuevas y sin tocar sesiones ya guardadas |
| Progresión | PB1.8, PB2.2, P1 y verify: las omitidas, las series sin registro y las sesiones sin detalle quedan fuera; la serie completada con carga sigue alimentando la referencia; v1 y v2 conviven |
| Histórico v1 | PB4.1–4.8, N0, R9–R10: v1 válido se sigue aceptando; P-A sigue vigente; `{}` aceptado; el histórico guardado antes no cambia, el informe lo muestra como «Formato anterior» con «Sin registro» (nunca «Omitida») y la progresión devuelve las mismas recomendaciones que antes |
| Recorrido atleta → guardado → coach en navegador | pbbrowser: N0–N1, U1–U5, S1–S5, P1, R0–R10 (29/29) |

**Reversión de la RPC y lectura de una sesión v2 ya guardada (comprobadas por separado)**
- Revertir P-B → P-A (`CREATE OR REPLACE` con la definición previa): definición idéntica a P-A byte a byte, privilegios y comentario intactos (PB5.1–5.2; V1). Reaplicar P-B es idempotente (PB5.9–5.10).
- Con la RPC revertida, **una sesión v2 ya guardada no cambia y sigue leyéndose** por atleta y coach (lectura por tabla, no por RPC): PB5.4 y V2 en navegador.
- **Lector anterior** (código del commit `d102689`) sobre una sesión v2: **no falla** y muestra la serie completada con sus valores (PB5.5); la serie **omitida** la muestra como «Sin registro» (pierde la distinción, sin inventar valores) (PB5.6); su progresión da las mismas recomendaciones que la nueva y 0 para sesiones solo de omitidas o sin detalle (PB5.7–5.8). Es decir, el lector anterior interpreta v2 de forma **degradada pero no incorrecta**.
- Lo que **sí** rompe: con la RPC en P-A, la pantalla nueva (que envía v2) no puede guardar y muestra «La versión de los datos del entrenamiento no es compatible con Genesis» (V3, PB5.3).

**Orden de reversión necesario.** (1) Revertir **primero la pantalla de Trainer Pro** (que deje de emitir v2); (2) después revertir la RPC de P-B a P-A; (3) **no** hace falta revertir los lectores (informe y progresión leen v1 y v2); si se revirtieran, solo se pierde la distinción visual de «Omitida». Las filas v2 ya guardadas se conservan y no requieren migración de datos. **Orden de avance:** RPC → lectores → pantalla.

**Pendiente (no hecho aquí):** sustituciones (D4), correcciones de sesiones guardadas (D2), omitir un ejercicio completo con estado propio (D3, hoy son sus series omitidas), ampliación del historial (D7), hasta cuándo acepta la RPC v1 (D5), aplicación en el entorno aislado/alojado (requiere P3-base completa y autorización; F5 sigue pausada en el trozo 2) y revisar con producto el texto de la confirmación de «sin detalle».

## 11. D4 implementado: «Hice otro ejercicio» (21 nov 2026, UTC) — solo `genesis-a25`
**Alcance:** el atleta indica «Hice otro ejercicio» y escribe el nombre ejecutado (texto libre); formato v2; se conserva la referencia al ejercicio prescrito y el nombre ejecutado va en `substitution.executed_name`. **Fuera de alcance (sin cambios):** catálogo de sustitutos, progresión propia del sustituto, correcciones posteriores, ampliación del historial.

**Migración nueva:** `supabase/migrations/20261125120000_genesis_training_substitution_d4.sql` (posterior a P-A, P-B y a la versión reservada de coexistencia, que no es requisito). `CREATE OR REPLACE` solo de `private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)`; guarda propia: **falla si P-B no está aplicada** (S0.2). Sin tablas ni permisos nuevos. Único código de error nuevo: `GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID`.
**Reglas de servidor (solo formato 2):** `substitution` opcional; `null` equivale a sin sustitución; debe ser objeto con únicamente la clave `executed_name` (texto); el nombre se guarda **recortado y con los espacios internos colapsados**, de 1 a 120 caracteres, sin caracteres de control y **distinto del prescrito** (sin distinguir mayúsculas ni espacios). El formato 1 con `substitution` sigue rechazándose (`…EXERCISE_INVALID`). `exercise_index` y `exercise_name` (del snapshot) siguen siendo los del prescrito. Se permite `sets: []` junto a una sustitución.

**Orden de implementación seguido:** servidor (migración y prueba) → lectores (informe del coach y progresión) → constructor → Trainer Pro. Archivos: migración; `src/utils/trainingExecutionReport.js` (`executedName`), `src/components/TrainingExecutionReport.jsx` (línea «Ejecutado: …»), `src/utils/TrainerProEngine.js` (excluye entradas con `substitution`), `src/utils/workoutPerformanceData.js` (`substitutionKey`, validación espejo en el cliente), `src/services/trainingExecutionService.js` (mensaje del código nuevo), `src/pages/AppTrainerPro.jsx` («Hice otro ejercicio», campo del ejecutado, «Quitar»; una sustitución sin series pide la confirmación de «sin detalle»).

**Evidencia por caso [P]** (`npm run lab:a25:d4` 56/56 y `npm run lab:a25:d4browser` 27/27; además `verify-workout-performance-v2.mjs` en `npm test`; los suites anteriores siguen en PASS: `lab:a25:pb` 66, `pbbrowser` 29, `f43` 71, `f43browser` 24, `profileroute` 18):
| Caso | Resultado |
|---|---|
| Aplicación | S0.2–S0.6: D4 sin P-B falla; definición con P-A, P-B y D4; propietario, privilegios y comentario intactos; sesiones v1 y v2 con omisión guardadas antes no cambiaron |
| Sesión con sustitución | S1.1–S1.6, S1–S3 (navegador): se guarda el prescrito (índice y nombre del snapshot) y `substitution.executed_name` normalizado; las series de la entrada conservan estado y datos (40×10 RIR 1, omitida); la sustitución sin series queda con `sets: []`; el ejercicio sin sustitución no lleva la clave |
| Lectura por el coach asignado | S2.1–S2.5, R1–R5: el informe muestra ambos nombres («Remo con Barra» y «Ejecutado: Remo con Mancuerna»), los datos ejecutados con sus estados, la aclaración de que no se comparan con lo prescrito, y «Sustituido, sin series registradas» cuando corresponde; un coach ajeno no obtiene la sesión |
| Sin efecto en la progresión del original | S3.0–S3.4, P0–P2: con una sesión anterior del mismo día (Remo 50 KG) y una nueva sustituida (40 KG) la referencia del original sigue siendo 50 KG; solo con la sustituida no hay recomendación del original ni del sustituto; el ejercicio no sustituido de la misma sesión (Press 60 KG) sí cuenta |
| Nombres inválidos | S4.a–o (15 casos, día nuevo y día ya guardado, 0 filas, sesión guardada intacta): vacío, solo espacios, 121 caracteres, igual al prescrito (mayúsculas/espacios), clave extra, sin `executed_name`, `null`, número, `substitution` como texto/arreglo/número/booleano, carácter de control (→ `…SUBSTITUTION_INVALID`) y formato 1 con `substitution` (→ `…EXERCISE_INVALID`). Aceptados: 120 caracteres, saltos de línea y espacios internos (se colapsan), acentos, ñ y emoji, `substitution: null` (S4.q–t). En pantalla: nombre vacío o igual al prescrito se rechazan antes de enviar con un aviso claro y sin guardar (V1–V3) |
| Históricos | S5.1–S5.4, N3, R6–R7: v1 (con «Formato anterior») y v2 con omisión se leen igual que antes; la progresión sobre la v2 es idéntica; v1 y sin detalle v2 se siguen aceptando |
| Reversión parcial | S6 y V4–V6, abajo |

**Qué se ve si se revierte una parte del cambio (S6, V4–V6)**
- **Solo la RPC (D4 → P-B):** definición idéntica a la de P-B; la sesión con sustitución ya guardada **no cambia y se sigue leyendo** (SELECT) con ambos nombres y los datos ejecutados (S6.3–S6.4, V5); la RPC rechaza una sustitución nueva (`…EXERCISE_INVALID`, sin filas) y sigue aceptando v2 sin sustitución (S6.2). Si la pantalla nueva sigue desplegada, el atleta no puede guardar una sesión con sustitución y ve «Uno de los ejercicios registrados no coincide con tu rutina aprobada» (V6).
- **Solo los lectores (informe y progresión al código anterior a D4, commit `cf71fe2`):** **no fallan, pero la lectura es engañosa**: el informe muestra los datos del ejercicio sustituto **bajo el ejercicio prescrito y sin el nombre ejecutado** (S6.5), y la progresión **atribuye la carga del sustituto (40 KG) al ejercicio original** (S6.6). El lector nuevo no lo hace (S6.7).
- **Solo la pantalla:** no hay efecto sobre lo guardado; deja de ofrecer sustituciones.

**Orden de reversión necesario.**
1. Revertir **primero la pantalla de Trainer Pro** (que deje de emitir `substitution`); si se revierte antes la RPC, el atleta recibe el error de V6.
2. Después revertir la RPC de D4 a P-B (`CREATE OR REPLACE` con la definición previa). Las sesiones guardadas se conservan.
3. **No revertir los lectores mientras existan sesiones con sustitución**: con el código anterior se atribuirían datos y progresión al ejercicio equivocado (S6.5–S6.6). Comprobar antes con `select count(*) from public.athlete_training_sessions where jsonb_path_exists(performance_data, '$.exercises[*].substitution');`; solo si da 0 pueden revertirse sin riesgo.

**Orden de avance:** RPC → lectores → pantalla.

**Pendiente:** catálogo y equivalencias de sustitutos y progresión propia del sustituto, correcciones de sesiones guardadas (D2), omitir un ejercicio completo con estado propio (D3), ampliación del historial (D7), hasta cuándo acepta la RPC v1 (D5), texto de la confirmación de «sin detalle», aplicación en el entorno aislado o alojado (requiere P3-base completa y autorización; F5 sigue pausada en el trozo 2) y comprobar en el entorno alojado, antes de aplicar la secuencia P-A → P-B → D4, la versión de cada migración frente a la propuesta de coexistencia (`20261113120000`).

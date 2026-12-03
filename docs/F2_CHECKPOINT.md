# F2 · Checkpoint (lote de actualización: motor nutricional y revisión de propuestas en El Arquitecto)

> **Numeración.** Esta F2 es la del lote de actualización. No es la F2 de `docs/GENESIS_MASTER_ROADMAP_2026_11.md`.
> En el mapa histórico corresponde sobre todo a F5 (Arquitecto y nutrición): F5.3, autoría y revisión; F5.4, comidas y objetivos.

Última actualización: 2 de diciembre de 2026 (UTC).

## Estado

**F2 CERRADA EN REVISIÓN**, con los cuatro ajustes de la revisión de cierre (2 dic 2026) implementados, instalados y probados:
1. Interrupción entre guardar la encuesta y completar la propuesta: la respuesta se conserva, el estado pendiente es visible y se recupera al volver a abrir la app, sin duplicados ni pérdida de ediciones.
2. Cambio de objetivo: se reutiliza la última actividad declarada, con revisión y fecha de procedencia, confirmable o modificable; si no existe, se pide solo ese campo.
3. Alergia no reconocida: ficha de revisión sin menú; la aclaración queda registrada antes de preparar la propuesta alimentaria.
4. Zona horaria del plan o del dispositivo del atleta para las vigencias; si falta y prepara el coach, confirmación explícita.

El primer cierre (`ebcd092`) quedó como base. Los cambios de servidor van en la migración nueva `20261202032725`; las instaladas no se editaron. Tolerancias como criterios operativos y rangos como límites técnicos, no garantías clínicas (informe, 0.5).

## Base y destino

| | |
|---|---|
| Rama | `feat/fase-2-architect-engine`, creada desde `develop` = `f1-closed` = `91b4cc1` |
| Remoto | `origin/main` = `b1d00ca`, ancestro de `develop`. El `main` local (`2eb55d3`) es una referencia antigua que no se toca |
| Copia de trabajo | `C:\Users\diego\genesis-f2`, sin `.env*`. El CLI apunta a `tmavvpogmyhecocmhrtz`, confirmado por la propia base |
| Laboratorio | Docker `genesis-f2` (54490–54499), espejo exacto del catálogo de staging posterior a F1. El catálogo de alimentos de referencia se carga desde sus migraciones del repositorio y es idéntico al de staging |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance |

## Línea base (2 dic 2026)

| Prueba | Resultado |
|---|---|
| `npm run verify` | exit 0, 51 unitarias |
| Historial de staging | 86 versiones: F0, la corrección y las dos de F1 registradas |
| F0 | 117/117 |
| Fotos | 13/13 |
| F1 SQL | 30/30 |
| Alta E2E | 27/27 (`alt90190b`) |

## Inventario: cómo funciona hoy

**Encuesta nutricional** (`genesis_nutrition_survey`):
- Solicitud (`RESET`, que avisa al atleta) y respuesta (`SAVE`, que inserta en `private.nutrition_survey_answers` la revisión `revision`).
- Respuestas: `goal` (texto), `foods`, `allergies`, `avoid`, `schedule`, `meals` (de 2 a 6), `activityLevel` y `trainingSessions`.

**Cambio de objetivo y reevaluación.** Cuando se aprueban, cada uno **inserta otra revisión** de la encuesta:
- el cambio de objetivo copia `goal`, `foods`, `allergies`, `avoid`, `schedule` y `meals`, pero no `activityLevel`;
- la reevaluación copia sus respuestas de nutrición.

Las dos fluyen a la misma tabla, por eso el origen se normaliza por **(atleta, revisión de la encuesta)**.

**Propuesta semanal manual:**
1. «Preparar propuesta semanal» en `NutritionVersionsPanel` llama a `surveyDraft`.
2. Este usa `buildSevenDayNutritionDraft`, en el navegador del coach.
3. Lo que produce **solo precarga el editor**: no se guarda ni hay idempotencia.

**Borradores** (`private.genesis_nutrition_write`):
- `SAVE` crea o reemplaza el borrador con control de `draft_revision`, y **borra y reinserta todas las comidas**, así que los UUID cambian en cada guardado.
- Después vienen `SUBMIT` y `REVIEW` (aprobar o rechazar con nota).
- Solo pueden coach Evolución/Élite asignado o Super Admin. Ignición es `VIEWER`.
- Las versiones aprobadas son inmutables (guardas).

**Selección y vigencia:**
- `genesis_select_nutrition_version` fija **un único** `active_version_id` por plan.
- La lectura (`read_weekly`, `read`) y el registro diario de Disciplina (`save_daily_discipline_checkin`) usan ese puntero.
- Seleccionar una versión futura hoy deja al atleta en `VERSION_SCHEDULED`, es decir, **sin plan hoy**.

**Calendario:**
- `week_day` de 1 a 7, con 0 como alternativa para toda la semana;
- `day_type` es `EVERY_DAY`, `TRAINING_DAY` o `REST_DAY`, y se usa el conjunto completo del tipo pedido o `EVERY_DAY`, sin mezclar;
- hora local opcional;
- zona horaria por versión; `ends_on` es exclusivo.

**Nutrientes:** en los alimentos de la comida, `null` significa desconocido, nunca 0. La fuente es `COACH_DECLARED`, `FOOD_LABEL` o `FOOD_CATALOG`.

**Catálogo:** 26 alimentos USDA FDC SR Legacy por 100 g, con alérgenos.
- No guarda el estado de preparación, aunque la descripción USDA lo documenta en 20 de ellos.
- Solo pueden leerlo coach y Super Admin.

**Optimizador:** escala por grupo de macronutrientes y día, y redondea a 5 g. La tolerancia de ±10 % está fija en el código. No tiene candados.

**Restricciones:** un diccionario de alérgenos y los términos a evitar. Una alergia que no reconoce se ignora: **hueco**.

**Avisos y tareas:**
- `genesis_profile_notification`, con cualquier tipo y nunca al propio actor;
- `NUTRITION_REVIEW` al pasar a `PENDING_REVIEW`, `NUTRITION_UPDATED` al seleccionar y `NUTRITION_SURVEY_REQUEST`.
- **No existe una tabla de tareas.**

**Máximo de comidas** (auditado):

| Capa | Límite |
|---|---|
| Encuesta, cambio de objetivo y reevaluación | 2–6 |
| Borrador | 60 comidas y hasta 20 por día y tipo |
| Disciplina | hasta 20 (`prescribed_meals_integrity`); el flujo heredado tiene 5 fijas |

**Decisión:** se mantiene el máximo de 6. 7 días × 6 = 42 comidas caben en todas las capas. No se anuncia soporte para 7.

## Contrato de F2 (diseño que se implementa)

1. **Motor** (`src/utils/nutritionRules.js` y la ampliación de `nutritionProposal.js` y `nutritionOptimizer.js`):
   - reglas centralizadas y versionadas;
   - rationale estructurado;
   - Mifflin-St Jeor por defecto;
   - el factor de actividad **incluye el ejercicio** (no se suma otra vez);
   - objetivos de F1 con factores 1, 1,1 y 0,9;
   - si falta algo o es ambiguo, una ficha de revisión sin cifras;
   - reparto 4/4/9 con estado de inviabilidad;
   - optimizador determinista con candados y tolerancias por modo de precisión;
   - suplementación: nunca sugerencias automáticas.
2. **Propuesta automática idempotente** (servidor):
   - `private.nutrition_proposals`, con clave única (atleta, `SURVEY:<revisión>`), creada por un disparador al insertar la revisión en la misma transacción. Sirve a la vez de **tarea del coach**.
   - El borrador lo calcula el **mismo motor JS**, que se ejecuta en el envío del atleta o en la acción explícita «Preparar / Reintentar».
   - Lo persiste un RPC que valida el origen, el propietario, los permisos, el estado y que la revisión sea la vigente.
   - Crea el borrador y cierra el paso de la tarea **atómicamente**. Si se repite, devuelve el existente; si es para una revisión antigua, lo rechaza.
   - Estados visibles de bloqueo: sin coach, coach de solo lectura (Ignición), sin programa nutricional o programa no editable.
   - No se generan propuestas para revisiones históricas.
3. **Candados** (`private.nutrition_meal_locks`), por la clave estable de la comida (día de la semana, tipo de día y número de comida). `SAVE` rechaza cambiar una comida bloqueada.
4. **Traza** de ajustes manuales y regeneraciones en la propuesta, con autor.
5. **Vigencia futura:** cola de versiones programadas (`private.nutrition_version_schedule`, tercera migración; sustituye la columna `scheduled_version_id` de la segunda), resuelta por **una sola función** que usan la lectura, la lectura semanal y el registro de Disciplina.
   - «Repetir semana» crea **otra** versión aprobada y la encola; la de origen no se modifica y las semanas se encadenan.
6. **Catálogo:**
   - `preparation_state` (`RAW`, `DRY`, `COOKED`, `DRAINED` o `NULL` si se desconoce), solo cuando la descripción USDA lo documenta;
   - el atleta puede leer el catálogo de referencia (lo necesita para generar su propuesta).

## Avance

| Commit | Contenido | Evidencia |
|---|---|---|
| `c004fd2` F2.0 | Inventario, laboratorio `genesis-f2` y línea base | verify, F0 117, fotos 13, F1 30, alta E2E 27 |
| `d6b8e57` F2.A | Motor JS: reglas versionadas, rationale, estados sin cifras inventadas, propuesta semanal, optimizador con candados y precisión, suplementos | 69 unitarias |
| `ddab8bd` F2.B | Migración `20261202005535` (propuestas, tarea, candados, catálogo) | suite 46/46, ciclo, concurrencia 15/15, paridad 648/648 |
| `3f27c5c` F2.C | Migración `20261202011916` (vigencia futura, «Repetir semana», resolutor único, Disciplina semanal) | suites 75/75 |
| `7547a54` F2.D | Cliente (servicio, tarea, explicación, candados, regeneración, precisión, programación) | 78 unitarias |
| `95a1cf4` F2.E | Instalación y registro en revisión de las dos primeras | historial 86 → 88; posinstalación verde |
| `bf4f0ab` F2.F | Migración `20261202014755` (cola de vigencias) y cliente | ciclo 46/46; instalada y registrada (89) |
| `cc912d3` F2.G | E2E alojada | 30/30; regresión F1 32/32 y alta 27/27 |
| `b705a78` F2.H | Conflictos de candados visibles, reversiones exactas sin datos, comparación en la E2E | ciclo 49/49; E2E 31/31 |
| `3812781` F2.I | Generación tras aprobar reevaluación o cambio de objetivo | E2E 32/32; F1 32/32; alta 27/27; 79 unitarias |
| `ebcd092` F2 | Primer cierre, reabierto por la revisión de cierre | — |
| `1ee0da5` F2.J | Ajustes de la revisión: recuperación tras interrupción, actividad heredada, alergias con aclaración, zona del plan o confirmada; migración `20261202032725` | 88 unitarias; F2 107/107; ciclo 58/58; paridad 648/648 y 28/28; concurrencia 15/15; instalada y registrada (90) |
| (cierre) | Precarga manual sin menú con alergias sin aclarar (hallazgo de la E2E), informe y evidencias | 89 unitarias; E2E 41/41 |

**Hallazgos durante la implementación** (resueltos en F2):
- La prueba de concurrencia encontró un interbloqueo entre completar la propuesta y una respuesta simultánea de la encuesta: el disparador tomaba bloqueos de clave sobre programa y coach. `program_id` y `coach_id` de la propuesta quedan sin clave foránea (informativos; la elegibilidad se recalcula siempre).
- **Defecto previo en Disciplina:** `save_daily_discipline_checkin` contaba las comidas del tipo de día de **toda la semana**, así que un plan de 7 días (como la propuesta semanal que ya existía) no se podía registrar. Reproducido en la base del ciclo; corregido contando solo el día de la semana resuelto. No cambia identificadores, tipo de día ni la selección EVERY_DAY.
- **Una sola programada por plan** impedía encadenar «Repetir semana» tras aprobar la propuesta para la semana siguiente: tercera migración con la cola (sin editar la segunda, ya instalada).
- **Paridad de alergias JS/SQL:** el orden de separación (salto de línea frente a conjunción) difería; se igualó en JS (28/28).
- **Precarga manual con alergia sin aclarar** (E2E X.2c): «Preparar propuesta semanal» precargaba un menú. Ahora sigue las reglas de la propuesta automática.

**Ajustes de la revisión de cierre** (detalle en la sección 0 del informe):

| Ajuste | Servidor (`20261202032725`) | Cliente |
|---|---|---|
| 1. Interrupción | Respuesta y propuesta `PENDING` en la misma transacción; `FULFILL` idempotente que no pisa ediciones | Recuperación única al abrir el portal o El Arquitecto; «Preparar mi propuesta» |
| 2. Actividad | Disparador que hereda la última actividad declarada con `activitySource`; `UPDATE_ACTIVITY` (atleta); `CONFIRM_ACTIVITY` | Procedencia visible; confirmar o cambiar; formulario solo de actividad si falta |
| 3. Alergias | Guardas de `FULFILL` y `REGENERATE`; `CLARIFY_ALLERGIES` con nota, autor y fecha | Formulario de aclaración; ninguna vía prepara menú sin ella |
| 4. Zona | Guardas de `FULFILL` y `REGENERATE`; zona del plan en `READ`; procedencia en la traza | Zona del plan, del dispositivo del atleta o confirmada por el coach |

## Estado final

| | |
|---|---|
| HEAD | Commit de cierre sobre `1ee0da5` (ver `git log`) |
| Revisión | Catálogo en el estado probado `adjust`; historial 90; 0 propuestas, candados, programaciones y cuentas QA |
| Pruebas | verify (89 unitarias), F2 107/107, F1 30/30, F0 117/117, fotos 13/13, ciclo 58/58, concurrencia 15/15, paridad 648/648 y 28/28, E2E F2 41/41, F1 32/32, alta 27/27 |

## Próximo paso exacto

Confirmación del cierre por Diego. No integrar en `develop` ni empezar F3 hasta entonces.

## Bloqueos y procesos temporales activos

- Sin bloqueos externos.
- Laboratorio Docker `genesis-f2` detenido con su volumen (las cuatro migraciones aplicadas y sin filas de prueba). Se vuelve a levantar con `GENESIS_LAB=genesis-f2 node scripts/lab/f0-up.mjs`.

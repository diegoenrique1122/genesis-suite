# Reporte de cierre · F2 del lote de actualización: motor nutricional y revisión de propuestas en El Arquitecto

Fecha: 2 de diciembre de 2026 (UTC) · Rama `feat/fase-2-architect-engine` (local, sin publicar) · Copia de trabajo `C:\Users\diego\genesis-f2`

> **Numeración.** Esta F2 es la del lote de actualización de diciembre de 2026. No es la F2 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md`. En el mapa histórico corresponde sobre todo a F5 (El Arquitecto: F5.3 autoría y
> revisión, F5.4 comidas y objetivos). Las correspondencias están en la sección 10.

## Estado: F2 CERRADA EN REVISIÓN

| Criterio | Estado | Evidencia |
|---|---|---|
| Alcance definido implementado | **Cumplido** | Secciones 1–4 |
| Migraciones instaladas y registradas en revisión | **Cumplido** | `20261202005535`, `20261202011916`, `20261202014755`; historial 86 → 89; catálogo idéntico al probado en Docker (5) |
| Pruebas posteriores, concurrencia y E2E | **Cumplido** | F2 78/78, F1 30/30, F0 117/117 y fotos 13/13 sobre la instalación; concurrencia 15/15; E2E F2 32/32; regresión F1 32/32 y alta 27/27 (6) |
| Sin fallos críticos abiertos | **Cumplido** | Tres hallazgos corregidos dentro de F2 (5.3); limitaciones conocidas en la sección 8 |
| `npm run verify` | **Cumplido** | exit 0, 79 pruebas unitarias; `git diff --check` limpio |
| Conservación y limpieza | **Cumplido** | 45/49 tablas idénticas al cierre de F1 (las 4 diferencias son las esperadas) y 49/49 entre la primera E2E y el final; 0 residuos (7) |
| Informe, evidencia y commits | **Cumplido** | Este documento, `docs/F2_CHECKPOINT.md`, `docs/audits/f2-*` y 11 commits locales (10) |

**Nada está publicado:**
- sin push, PR, merge, despliegue ni llamadas a Netlify;
- `main` y `develop` no se tocaron;
- producción (`kfcprkjhlcimdfcxputm`) no se consultó ni se modificó.

---

## 1. Base efectiva y alcance

**Base.** `develop` = etiqueta `f1-closed` = `91b4cc1`, verificada antes de crear la rama. `origin/main` (`b1d00ca`) es ancestro de `develop`; el `main` local (`2eb55d3`) es una referencia antigua y no se tocó. La rama se creó desde `develop` en una copia de trabajo dedicada, sin archivos `.env`, con el CLI enlazado a `tmavvpogmyhecocmhrtz` (comprobado por la propia base).

**Línea base** (antes de editar): `verify` 51 unitarias; staging con F0, la corrección de fotos y F1 registradas (86 versiones); F0 117/117, fotos 13/13, F1 30/30 y alta E2E 27/27.

**Laboratorio.** Docker `genesis-f2` (puertos 54490–54499), espejo de staging tras F1; el catálogo de referencia se carga desde sus migraciones y su hash es idéntico al de staging.

**Alcance implementado**

| Bloque del encargo | Resultado |
|---|---|
| 3 · Inventario y contrato | `docs/F2_CHECKPOINT.md`: encuesta, cambio de objetivo y reevaluación, borradores, selección y vigencia, calendario, nutrientes, avisos y máximo de comidas por capa |
| 4 · Motor trazable | Reglas centralizadas y versionadas; rationale persistido; estados sin cifras inventadas; inviabilidad declarada |
| 5 · Propuesta semanal y catálogo | 7 días × comidas acordadas en `EVERY_DAY`; sin horas inventadas; estados de preparación documentados; restricciones; optimizador determinista |
| 6 · Generación automática e idempotencia | Tarea creada por el servidor en la misma transacción que la revisión; cálculo validado por el servidor; atómica, idempotente y concurrente |
| 7 · Edición, candados y comparación | Explicación, comparación vigente/borrador, sustitución revalidada, candados por clave estable, regeneración explícita, control de concurrencia, vigencia futura y «Repetir semana» |
| 8 · Precisión y suplementación | Modos OPTIMAL/BETTER/GOOD/HABITS con tolerancias versionadas; cero sugerencias de suplementos |
| 9 · Migraciones y pruebas | Tres migraciones pequeñas y versionadas con reversión; unitarias, integración real, concurrencia, E2E alojada y regresión |

**Fuera de alcance, a propósito:** mejoras de Disciplina de F3 (solo una corrección de compatibilidad, 4.6), panel F4, fatiga F5, Mi ruta F6, Trainer Pro V2 e invitación nominal (compuertas ausentes en el paquete probado), métodos energéticos alternativos, ajustes peri-entrenamiento, documentación manual de suplementos y cambios de unidades de presentación (kg/lb).

## 2. Arquitectura y cambios

**Capas separadas:**

| Capa | Archivos |
|---|---|
| Cálculo puro (sin red ni React) | `src/utils/nutritionRules.js` (nuevo), `nutritionProposal.js`, `nutritionOptimizer.js`, `nutritionSlots.js` (nuevo), `nutritionCatalog.js` |
| Persistencia y autoridad | 3 migraciones (sección 5): tablas privadas, RPC `SECURITY DEFINER`, disparadores y parches anclados |
| Servicios de cliente | `src/services/nutritionProposalService.js` (nuevo), `nutritionPlanService.js` |
| Interfaz | `NutritionProposalPanel.jsx` (nuevo), `NutritionVersionsPanel.jsx`, `NutritionDraftEditor.jsx`, `NutritionSurvey.jsx`, `ProtocolReassessmentPanel.jsx`, `GoalChangePanel.jsx`, textos ES/EN |

**Flujo:**

1. Una revisión nueva de la encuesta (respuesta del atleta, cambio de objetivo aprobado o reevaluación aprobada; las tres insertan en `private.nutrition_survey_answers`) dispara la creación de la propuesta y la tarea **en la misma transacción**.
2. El navegador de quien originó el evento calcula la propuesta con el motor puro, en el manejador de la acción (no en un efecto):
   - el atleta al enviar la encuesta;
   - el coach al aprobar la reevaluación o el cambio de objetivo;
   - cualquiera de los dos con «Preparar / Reintentar».
3. `genesis_nutrition_proposal(FULFILL)` valida y persiste de forma atómica el borrador (versión `DRAFT` del plan existente) o la ficha de revisión.
4. El coach revisa con el editor y el flujo de versiones existentes: enviar, aprobar, seleccionar o programar.

**No hay un segundo sistema nutricional:** el borrador es una versión normal del plan (mismas tablas, guardas y flujo de revisión); la propuesta solo añade la tarea, el rationale y la traza.

## 3. Reglas de cálculo y fuentes

Todas en `src/utils/nutritionRules.js` (`nutrition-rules/2026-12-v1`, motor `genesis-architect-engine/2.0.0`), con un espejo en servidor (`private.genesis_nutrition_engine_targets`) que valida las cifras. **Paridad JS/SQL: 648/648 perfiles** con el mismo estado y cifras idénticas.

| Regla | Valor | Fuente o criterio |
|---|---|---|
| Gasto en reposo | Mifflin-St Jeor: 10·kg + 6,25·cm − 5·años + 5 (hombre) / −161 (mujer) | Mifflin et al., Am J Clin Nutr 1990;51(2):241-247, doi:10.1093/ajcn/51.2.241. Método existente, sin cambios |
| Actividad | 1,2 / 1,375 / 1,55 / 1,725 / 1,9 | Factores existentes. **Incluyen el ejercicio declarado**: no se suma gasto de ejercicio aparte; las sesiones semanales son solo contexto |
| Objetivo | Mantenimiento y recomposición 1; ganancia 1,1; pérdida 0,9 | Reglas cerradas en F1 (`goalContract.js`), objetivo vigente aprobado del perfil |
| Proteína | 2 g/kg (pérdida); 1,8 g/kg (resto) | F1. Sin escalado por edad |
| Grasa | 0,8 g/kg | F1 |
| Carbohidratos | Resto del presupuesto / 4 | 4/4/9 con redondeo a gramos enteros y diferencia de redondeo visible |
| Ámbito | 18–75 años, 35–250 kg, 130–220 cm | Fuera de él: revisión profesional, sin cifras |
| Incertidumbre | Texto fijo: estimación de población, punto de partida editable, **no es una garantía individual** | Sin márgenes porcentuales |

**Estados del motor** (nunca hay cifras si no es `READY`):

| Estado | Cuándo |
|---|---|
| `READY` | Datos completos, objetivo inequívoco, dentro del ámbito y reparto viable |
| `REVIEW_REQUIRED` | Falta edad, peso, estatura, sexo, actividad u objetivo, o el objetivo es ambiguo o desconocido |
| `PROFESSIONAL_REVIEW` | Fuera del ámbito o con señales clínicas en la encuesta (diabetes, embarazo, medicación…). Se registra **qué campo** las contiene, nunca el texto; la ausencia de señales no descarta contraindicaciones |
| `INFEASIBLE` | Proteína y grasa superan el presupuesto: se declara, no se recorta a 0 |

**Propuesta semanal:** 7 días × comidas acordadas (2–6), todas `EVERY_DAY` (nunca 14 días), sin horas; grupos por categoría del catálogo; alimentos sin catálogo con nutrientes **desconocidos** (vacío, nunca 0).

**Catálogo:** 26 alimentos USDA FDC SR Legacy por 100 g. `preparation_state` solo donde la descripción USDA lo dice: 14 cocidos, 1 seco (avena), 4 crudos y 1 escurrido (atún); 6 sin documentar (`NULL`: leche, yogur, aceite, almendras, mantequilla de maní y tortilla). Nunca se convierte crudo a cocido. El atleta puede leer el catálogo; se cerró el acceso con rol nulo.

**Optimizador** (ampliado, no sustituido):
- escala por grupo de macronutrientes entre 0,35× y 3× la ración del catálogo, redondea a 5 g y no baja de 5 g;
- determinista (orden estable; sustituciones ordenadas por nombre y código);
- no toca las comidas fijadas; si lo fijado ya supera un objetivo, declara `INFEASIBLE` y la interfaz lo explica;
- devuelve desviaciones por comida y por día, alimentos con nutrientes desconocidos y el estado de la solución (`WITHIN_TOLERANCE`, `APPROXIMATE`, `UNKNOWN_NUTRIENTS`, `NOT_EVALUATED`, `INFEASIBLE`, `BLOCKED_BY_RESTRICTIONS`);
- un día con nutrientes desconocidos nunca se declara cuadrado.

**Modos de precisión** (`precision-rules/2026-12-v1`): tolerancia operativa diaria en cada macronutriente. Las calorías declaradas por los alimentos se muestran como desviación informativa, sin exigir igualdad con 4/4/9.

| Modo | Tolerancia |
|---|---|
| OPTIMAL | ±3 % |
| BETTER | ±5 % |
| GOOD (predeterminado; el criterio que ya usaba el editor) | ±10 % |
| HABITS | Sin ajuste ni evaluación numérica (raciones de referencia); no inventa cumplimiento |

No califican al atleta ni cambian la adherencia de Disciplina.

**Restricciones:**
- alérgenos reconocidos y términos a evitar excluyen alimentos;
- una alergia **no reconocida** no equivale a «ninguna»: se marca, se cuenta (sin copiar su texto) y se avisa;
- el rechazo de suplementos es una preferencia, distinta de la alergia a la leche;
- no se prometen trazas ni se inventan precios o disponibilidad.

**Suplementos** (`supplement-policy/2026-12-v1`): **cero sugerencias automáticas**, haya o no consentimiento. «No», «más adelante» o «reactivar» no cuentan como consentimiento. La proteína de suero elegida como alimento es comida, no una recomendación. El servidor rechaza un rationale con sugerencias.

**Máximo de comidas** (auditado): encuesta, cambio de objetivo y reevaluación 2–6; borrador hasta 60 comidas y 20 por día y tipo; Disciplina hasta 6 por día. Se mantiene 6 (7 × 6 = 42 cabe en todas las capas); no se anuncia soporte para 7.

## 4. Contratos de generación y autorización

### 4.1 Propuesta y tarea (`private.nutrition_proposals`)

- **Clave estable:** (atleta, `SURVEY:<revisión>`), única. Las tres fuentes (respuesta, cambio de objetivo y reevaluación) insertan una revisión, así que son el mismo evento normalizado y nunca producen dos propuestas.
- **Creación:** disparador `AFTER INSERT` en las respuestas de la encuesta, en la misma transacción. Una revisión nueva marca las abiertas anteriores como `SUPERSEDED`; sus borradores se conservan como borradores normales.
- **Aviso:** uno por revisión (`NUTRITION_PROPOSAL`) al coach, con texto fijo sin datos de la encuesta. Nunca al propio actor ni a un coach de solo lectura.
- **Sin generación masiva:** instalar no crea nada para revisiones anteriores (comprobado: 0 propuestas en staging tras instalar). Para esas revisiones existe la acción explícita «Preparar propuesta».

| Estado | Significado |
|---|---|
| `PENDING` | Falta calcular. Visible para el coach con «Preparar» |
| `READY` | Borrador creado y pendiente de revisión |
| `REVIEW_REQUIRED` | Ficha de revisión sin cifras (motivo y faltantes visibles). El coach la cierra tras resolverla |
| `BLOCKED` | `NO_COACH`, `COACH_READ_ONLY` (Ignición), `ASSIGNMENT_MISMATCH`, `NO_NUTRITION_PROGRAM` o `PROGRAM_NOT_WRITABLE`. Sin tarea huérfana ni aprobación simulada |
| `SUPERSEDED` | Llegó una revisión más nueva |
| `IN_REVIEW` / `CLOSED` | Siguen al borrador: enviado; aprobado o rechazado |

### 4.2 `public.genesis_nutrition_proposal(acción, atleta, propuesta, revisión esperada, datos)`

| Acción | Atleta (dueño) | Coach Evolución/Élite asignado | Coach Ignición asignado | Super Admin | Coach ajeno |
|---|---|---|---|---|---|
| READ | Estado, sin rationale ni traza | Completo | Completo (solo lectura) | Completo | Rechazado |
| FULFILL | Sí | Sí | Rechazado | Sí | Rechazado |
| PREPARE, REGENERATE, LOCK, UNLOCK, SET_PRECISION, CLOSE | Rechazado | Sí | Rechazado | Sí | Rechazado |

**FULFILL** (atómico e idempotente):
- si la propuesta ya está resuelta, devuelve la existente (`created=false`);
- rechaza una revisión que ya no es la vigente (`GENESIS_PROPOSAL_STALE`) y una revisión esperada obsoleta;
- vuelve a resolver la elegibilidad y, si está bloqueada, **guarda** el bloqueo en vez de lanzar un error;
- valida el rationale: solo claves del motor (sin datos de Women's), revisión y estado coherentes, cero sugerencias de suplementos;
- recalcula las cifras con los datos **actuales** y rechaza las que no coinciden (±1 por redondeo) con `GENESIS_PROPOSAL_STALE_CONTEXT`: un resultado atrasado no sustituye un contexto nuevo;
- crea el plan si falta, la versión `DRAFT` (`ATHLETE_PROPOSAL` si actúa el atleta; `COACH_AUTHORED` si actúa el coach; `source_reference = GENESIS_ENGINE:SURVEY:<n>`; autor = quien actúa) y sus comidas con las mismas validaciones que `SAVE`; los alimentos de catálogo los vuelve a validar el disparador existente;
- un fallo en cualquier punto revierte todo: sin borradores ni tareas huérfanos.

**Concurrencia.** Orden de bloqueo común con el escritor existente: programa → atleta → plan → propuesta → versión. Dos FULFILL simultáneos producen un solo borrador (pruebas en Docker con dos sesiones y en revisión).

### 4.3 Edición, candados y traza

- **Candados** (`private.nutrition_meal_locks`) por clave estable (día, tipo, número de comida). Sobreviven a `SAVE`, que reinserta las comidas con UUID nuevos.
- `private.genesis_nutrition_write` (SAVE) rechaza cambiar o quitar una comida fijada (`GENESIS_NUTRITION_MEAL_LOCKED`) y anota `MANUAL_EDIT` con su autor en la traza de la propuesta.
- **REGENERATE** es explícita: exige la revisión del borrador (una edición más reciente gana), conserva las comidas fijadas, mantiene la identidad de la versión y de las comidas, valida cifras con los datos actuales y anota `REGENERATE`.
- La interfaz respeta los candados: comidas fijadas no editables, el ajuste de gramajes no las toca, y no se fija ni libera con cambios sin guardar.

### 4.4 Vigencia futura y «Repetir semana»

- **Resolutor único** `private.genesis_nutrition_effective_version_id(plan, instante)`: rige la versión programada de inicio más reciente que ya empezó (en su zona horaria); si ninguna empezó, la seleccionada. Lo usan la lectura semanal (atleta, coach y Disciplina) y la diaria.
- **Aprobada ≠ vigente.** Seleccionar una versión que empieza en el futuro cuando hoy hay un plan vigente la **programa**: hoy no cambia. Sin plan vigente se conserva el comportamiento anterior.
- **Cola** `private.nutrition_version_schedule`: programar, cancelar por versión y repetir. Dos programadas no pueden empezar el mismo día. Una programación que ya rige se consolida como seleccionada en la siguiente acción de selección.
- **«Repetir semana»:** crea una versión **nueva** con contenido idéntico y las fechas pedidas, la aprueba con nota explícita (las guardas exigen el recorrido DRAFT → PENDING_REVIEW → APPROVED) y la programa. La versión de origen no cambia. Se encadena detrás de otras programadas.
- **Límites probados:** un minuto antes y después de la medianoche local, y una zona (Auckland) en otra fecha que UTC y Bogotá.

### 4.5 Privacidad

- El rationale solo lleva entradas del motor (peso, estatura, edad, sexo, actividad, sesiones, comidas, objetivo), sin datos de Women's (el servidor lo exige).
- No copia el texto de alergias no reconocidas ni de términos a evitar con señales clínicas.
- Los avisos no llevan datos de salud.
- El atleta ve el estado de su propuesta, no el rationale.

### 4.6 Disciplina (corrección de compatibilidad, no F3)

`save_daily_discipline_checkin` contaba las comidas del tipo de día de **toda la semana**, así que un plan de 7 días no se podía registrar. Es un defecto previo, también con la propuesta semanal manual que ya existía; se reprodujo en la base del ciclo. Ahora:
- cuenta y valida solo las comidas del día de la semana que resuelve la lectura;
- reconoce la versión vigente aunque venga de la cola.

No cambian los identificadores comida/versión, el tipo de día ni la selección `EVERY_DAY`.

## 5. Migraciones y registro en revisión

### 5.1 Migraciones nuevas (ninguna histórica editada)

| Versión | Archivo | sha256 (blob de Git, LF) | Reversión (sha256) | Cambios |
|---|---|---|---|---|
| `20261202005535` | `genesis_f2_nutrition_proposals.sql` | `c24a67f06a0f23eb52c141e12b0ec26f4c40b6949237b160234c1eeeabb2405c` | `85a6a46e…475afe` | 2 tablas privadas (propuestas y candados); `preparation_state` en el catálogo; RPC de propuestas; disparadores; catálogo para el atleta; parche anclado de `SAVE` |
| `20261202011916` | `genesis_f2_nutrition_schedule.sql` | `8042603de6371ad76669ecaac1e22e38ed0b328091f2e3a2c98e2f43fb8cba8c` | `1edd737c…2d06e2` | Resolutor único; programar y repetir semana; selección futura; Disciplina por día de la semana; parches anclados de lecturas, selección y guarda |
| `20261202014755` | `genesis_f2_nutrition_schedule_queue.sql` | `23bcebd555257f13676bccdfc6057731079aa2e50c2fb5cfca88f4b21426d8a4` | `e6971577…b5e27b` | Cola de programadas (sustituye la columna de una sola), cancelar por versión, lista de programadas en la lectura; Disciplina sin punteros |

Hashes completos de las reversiones: `docs/audits/f2-lab-review-evidence-2026-12-02.json`.

Cada migración tiene:
- **preflight:** base esperada, dependencias de F0 y F1, y ya aplicada;
- **parches con anclas exactas:** si un ancla no aparece exactamente una vez, se detiene sin aplicar nada;
- **comprobaciones finales:** definiciones, privilegios, disparadores, catálogo y ninguna versión vigente cambiada;
- **reversión probada.**

### 5.2 Instalación (`scripts/lab/f2-staging-install.mjs`)

Es el procedimiento de F1, con la huella ampliada a las columnas:
1. **Estado previo** de staging idéntico a la base probada en Docker (`134|82|35|43|4c777849…|…|28874bab…`).
2. **Ensayo en staging, revertido**, con las migraciones antepuestas: F2 75/75 y 78/78, F1 30/30, F0 117/117.
3. **Por migración:**
   - ensayo de la aplicación (revertido);
   - aplicación con el texto del blob de Git;
   - catálogo **idéntico** al estado probado;
   - ensayo del registro y registro de **una fila** (sha256 del texto, versión ausente, versión anterior presente y catálogo probado, en la misma transacción).
   - Historial: 86 → 87 → 88 → 89.
4. **Huella final:** `162|82|38|46|d78d650f…|e0995e2c…|06a0ac5f…|e3acb465…|53da665f…|ca65ef6b…` (estado `queue`).

`apply_migration` del conector no se usó.

### 5.3 Hallazgos durante F2 (corregidos dentro de la fase)

1. **Interbloqueo** entre completar una propuesta y una respuesta simultánea de la encuesta: las claves foráneas de la tarea hacia programa y coach tomaban bloqueos de clave en el disparador. `program_id` y `coach_id` de la propuesta son informativos, sin clave foránea; la elegibilidad se recalcula siempre. Concurrencia 15/15 después, en ambos órdenes.
2. **Disciplina no registraba planes de 7 días** (4.6).
3. **Una sola programada por plan** impedía encadenar «Repetir semana» tras aprobar la propuesta para la semana siguiente. Corregido con la cola (tercera migración, sin editar la segunda, ya instalada).

## 6. Pruebas ejecutadas y resultados

| Prueba | Entorno | Resultado |
|---|---|---|
| `npm run verify` (lint, verificadores, unitarias, build) | Local | exit 0 · **79 unitarias** (motor 18, servicio 10, F1 y anteriores) |
| `git diff --check` | Local | Limpio |
| Suites SQL F2 (propuestas 46, vigencia y cola 32) | Docker `genesis-f2` y staging | **78/78** |
| Ciclo aplicar → revertir → reaplicar (3 migraciones desde la base) | Docker | **49/49** (reversión exacta sin datos y preservación con datos) |
| Concurrencia con sesiones psql reales | Docker | **15/15**: bloqueo determinista, 10 rondas libres atleta/coach, PREPARE simultáneos, FULFILL frente a respuesta en ambos órdenes, guardado frente a regeneración, escritor anterior frente a respuesta |
| Paridad del motor JS/SQL | Docker | **648/648** |
| Regresión F0 / F1 / fotos | Docker y staging (instalado) | **117/117 · 30/30 · 13/13** |
| E2E F2 alojada `f2c02919` | Revisión, Chromium, paquete de la rama | **32/32** |
| Regresión E2E F1 `f1209f93` y alta `altb12050` | Revisión | **32/32** y **27/27** |

**E2E F2** (Auth, RPC y BD reales; compuertas ausentes; 0 peticiones a producción; sin errores de página):
- **Recorrido J:**
  - J.1: el atleta responde en el móvil (ES, America/Bogota) y su navegador completa la propuesta sin el coach conectado; borrador de 7 × 4 que empieza mañana; un aviso sin datos de la encuesta.
  - J.2: el coach (escritorio, ES) ve la tarea, abre «Cómo se calculó» y compara (J.2c: la diferencia no se inventa con datos desconocidos).
  - J.3–J.4: fija la comida 1 del lunes y sustituye un alimento de una comida libre.
  - J.5: regenera; la fijada no cambia y queda traza.
  - J.6: guarda un ajuste y recarga; el candado sigue.
  - J.7: envía, aprueba y selecciona para mañana; queda **programada** y la tarea se cierra.
  - J.8: hoy el atleta conserva su plan actual y ve el cambio programado.
  - J.9: repite la semana siguiente; versión nueva en la cola y origen intacto.
- **Escenarios X:**
  - X.1: alergia reconocida (EN, escritorio): leche y yogur excluidos.
  - X.2: alergia no reconocida marcada.
  - X.3: rechazo de suplementos.
  - X.4: objetivo ambiguo, con ficha sin cifras.
  - X.5: sin coach, BLOCKED sin aviso de propuesta.
  - X.6: Ignición, BLOCKED; sin acciones en su interfaz y el servidor rechaza.
  - X.7: coach ajeno rechazado.
  - X.8: dos FULFILL simultáneos y un reintento: un solo borrador.
  - X.9: coach Élite en EN y móvil.
  - X.10: Disciplina registra hoy un plan de 7 días.
  - X.11: reevaluación aprobada en la interfaz: propuesta de la nueva revisión sin pasos extra.
- **Elegibilidad:** 7 perfiles × 4 apps, en escritorio y móvil, sin discrepancias.

Evidencias redactadas (sin claves, correos, nombres ni identificadores):
- `docs/audits/f2-hosted-e2e-2026-12-02.json`;
- `docs/audits/f1-hosted-e2e-f2-regression-2026-12-02.json`;
- `docs/audits/onboarding-hosted-f2-2026-12-02.json`;
- `docs/audits/f2-lab-review-evidence-2026-12-02.json`.

## 7. Conservación de datos y limpieza

- **Instantáneas de staging** (`scripts/lab/f0-data-snapshot.mjs`):
  - **45/49 tablas idénticas** al estado final de F1. Las 4 diferencias son las esperadas:
    - el catálogo, por `preparation_state` (el hash de sus columnas originales es idéntico al de antes);
    - las 3 tablas nuevas, vacías.
  - **49/49 idénticas** entre la primera corrida E2E y el final.
- **Instalación sin efectos sobre datos:**
  - 0 propuestas, candados o programaciones creados al instalar;
  - las migraciones comprueban que ninguna versión vigente cambia.
- **E2E:**
  - cuentas `qa-f2-*-<corrida>@example.com`; limpieza en `finally`;
  - quedan 0 cuentas, perfiles, avisos, programas, planes (y con ellos versiones, propuestas, candados y cola), diarios y `audit_logs`;
  - comprobación posterior en staging: 0 cuentas QA, 0 propuestas, 0 candados, 0 programaciones;
  - F2 no sube objetos a Storage.
- **Docker:** cada script limpia sus filas y comprueba 0 filas de prueba (solo queda el catálogo de referencia).
- **No se borraron** fixtures ajenos. Otras copias de trabajo no se modificaron; solo se copiaron, en local y sin Git, las fotos de prueba de F1 desde `genesis-f1/.lab` para la regresión.

## 8. Limitaciones verificadas

1. **El cálculo ocurre en un navegador** (atleta o coach) y el servidor lo valida con su espejo de reglas. Si ninguno lo completa (por ejemplo, el atleta cierra la app al enviar), la tarea queda `PENDING` y visible con «Preparar»; no hay un proceso de servidor que la calcule solo. Es el diseño del contrato, sin servicios nuevos.
2. **Cambio de objetivo:** su revisión copia preferencias pero no el nivel de actividad. La propuesta resultante es una **ficha de revisión sin cifras** (falta la actividad). Para cifras automáticas, el coach reabre la encuesta. Arrastrar la actividad de la revisión anterior queda como decisión de producto.
3. **Fechas de las entradas:** el perfil no guarda cuándo se midió cada dato. El rationale registra la procedencia (`PROFILE`, `SURVEY`) y la fecha de la encuesta, no la de cada medida.
4. **Señales clínicas por palabras clave** en la encuesta: no es un detector completo (la interfaz lo dice) ni diagnostica.
5. **Alergia no reconocida:** el borrador se genera marcado y con aviso, y el coach lo revisa antes de aprobar (nada se aprueba solo). No se filtra lo que no se reconoce.
6. **Optimizador heurístico** (escalado por grupos, no programación lineal): puede quedar `APPROXIMATE` y lo declara.
7. **Catálogo de 26 alimentos USDA:** lo que no está en él queda con nutrientes desconocidos.
8. **Zona horaria:** los borradores del atleta usan la de su navegador; los del coach, la de la última versión del plan (o la de su dispositivo si no hay ninguna). Es editable en el editor.
9. **«Repetir semana» con Super Admin:** el recorrido de aprobación pasa por `PENDING_REVIEW`, y el disparador existente avisa al coach de una «revisión pendiente» aunque se apruebe en el mismo paso. Con el coach como actor no hay aviso.
10. **Navegadores:** E2E en Chromium (escritorio y móvil emulado). Sin Safari ni dispositivos físicos.
11. **Textos de avisos del servidor solo en español:** mismo patrón que los avisos existentes.

## 9. Reversión y publicación futura

**Reversión en revisión** (orden inverso; primero retirar la interfaz de F2):

| Paso | Acción |
|---|---|
| Interfaz | No integrar la rama, o `git revert -m 1 <merge>` |
| Cola | `supabase/rollbacks/20261202014755_….revert.sql` y `delete … where version = '20261202014755'` |
| Vigencia futura | `…20261202011916_….revert.sql` y su `delete` |
| Propuestas | `…20261202005535_….revert.sql` y su `delete` |

**Qué hacen las reversiones:**
- **Sin datos de F2 son exactas:** se retiran las tablas y la columna vacías y el catálogo queda idéntico (E1 en el ciclo).
- **Con datos, los conservan:** propuestas, candados, borradores, versiones repetidas y la cola.
- **Las programaciones que ya rigen se consolidan** como seleccionadas, para que nadie pierda su plan de hoy.
- **Sin la segunda migración vuelve el defecto de Disciplina** con planes de 7 días. Por eso la interfaz se retira antes.

**Corregir hacia delante en vez de revertir** cuando:
- ya haya propuestas o programaciones reales en uso;
- el problema esté en una regla del motor (se versiona en `nutritionRules.js` y en su espejo de servidor, con la prueba de paridad);
- sea de interfaz.

**Para publicar en producción** (no autorizado en F2; requiere «APROBADO PARA PUBLICAR»):
1. **Servidor antes que interfaz.**
2. **Plan propio como el de F0/F1:** preflight, respaldo, ensayo sobre copia restaurada, huellas propias de producción y registro verificado.
   - Las anclas se verificaron en staging.
   - Si alguna función de producción difiere, la migración se detiene sin aplicar nada.
3. **Revisar los datos de producción antes:**
   - planes de 7 días ya seleccionados, cuyo registro en Disciplina hoy falla;
   - el volumen de revisiones de encuesta: no se generan propuestas para ellas.
4. **Confirmar que las compuertas siguen ausentes.**

## 10. Commits y correspondencias con el mapa

| Commit | Contenido |
|---|---|
| `c004fd2` F2.0 | Inventario, laboratorio `genesis-f2`, catálogo de referencia en Docker y línea base |
| `d6b8e57` F2.A | Motor JS: reglas versionadas, rationale, estados, propuesta semanal, optimizador, suplementos; 18 unitarias |
| `ddab8bd` F2.B | Migración de propuestas, candados y catálogo; suite, ciclo, concurrencia y paridad |
| `3f27c5c` F2.C | Migración de vigencia futura y Disciplina semanal; suite y ciclo |
| `7547a54` F2.D | Cliente: servicio, tarea y explicación, candados, regeneración, precisión, programación y repetición; ES/EN |
| `95a1cf4` F2.E | Instalación y registro verificables en revisión |
| `bf4f0ab` F2.F | Migración de la cola de vigencias y cliente asociado |
| `cc912d3` F2.G | E2E alojada |
| `b705a78` F2.H | Conflictos de candados visibles, reversiones exactas sin datos y comparación en la E2E |
| `3812781` F2.I | Generación tras aprobar reevaluación o cambio de objetivo |
| (este cierre) | Informe, checkpoint, mapa, continuidad y evidencias |

**Correspondencias** con `GENESIS_MASTER_ROADMAP_2026_11.md`:
- **F5.3** (autoría y revisión): tarea, revisión y traza.
- **F5.4** (comidas, objetivos y propuesta semanal): motor, catálogo, optimizador y precisión.
- **F9.2** (avisos): `NUTRITION_PROPOSAL` dirigido a la pestaña de nutrición.
- **F3** (Disciplina): solo la corrección de compatibilidad de 4.6.

Lo que F2 no adelanta: F3 (seguimiento), F4 (panel), F5 (fatiga) ni F6 (Mi ruta).

## Pendientes y decisiones de producto

Sin bloqueos externos. Para decidir en la revisión de cierre:
1. **Cambio de objetivo:** arrastrar el nivel de actividad de la revisión anterior (con su procedencia) para dar cifras automáticas, o mantener la ficha de revisión.
2. **Tolerancias de precisión** (3/5/10 %) y el modo predeterminado (GOOD).
3. **Ámbito automático** (18–75 años, 35–250 kg, 130–220 cm) y la lista de señales clínicas.
4. **Alergia no reconocida:** generar borrador marcado (actual) o solo ficha de revisión.
5. **Publicación en producción** con su propio plan y la revisión previa de planes de 7 días ya seleccionados.
6. **Validación en Safari y dispositivos físicos** en el piloto.

Antes de integrar F2 o empezar F3 se espera la revisión de cierre.

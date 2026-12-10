# F5 · Checkpoint (lote de diciembre: Trainer Pro, sustituciones auditadas y alertas de rendimiento y volumen)

> **Numeración.** Esta F5 es la del lote de actualización de diciembre de 2026 (puerta en la sección 14 de
> `docs/audits/evaluation-continuity-2026-12-04.md`). No es la F5 histórica del mapa («Arquitecto y nutrición»). En el mapa
> corresponde sobre todo a **F4.3–F4.4** (ejecución, historial y fidelidad), **F8.3/F8.7** (informe y progresión) y **F6.5**
> (el coach ve alertas reales). No incluye la generación personalizada completa de la rutina inicial (ver «Fuera de alcance»).

Última actualización: 6 de diciembre de 2026 (UTC), cierre definitivo: F5 publicada y verificada; aceptación visual con el perfil de coach pendiente.

## Estado

**F5 PUBLICADA Y VERIFICADA** (6 dic 2026):
- Producción `kfcprkjhlcimdfcxputm` con historial **95** (F5.1, F5.2, F5.2b y F5.7 registradas; **no volver a aplicarlas**).
- `https://genesis-os.diegoenrique1122.workers.dev/` sirve el merge del PR #8 (`1063cd0`), con las banderas V2 e invitaciones apagadas.
- Cierre definitivo (01:47–01:55 UTC, solo lecturas): se sigue sirviendo `1063cd0`; historial 95 con sha256 exactos; datos 56/56 = respaldo de la ventana + 4 tablas nuevas; bloqueo 8/8; registros sin errores.
- **Pendiente: solo la aceptación visual con el perfil de coach** (Diego): pasos en `docs/CLOSING_REPORT_F5.md`, F5.8 L.
- Detalle en «F5.8 · Publicación en producción (checkpoint para retomar)» y en `docs/CLOSING_REPORT_F5.md`, sección F5.8.

**Cierre en revisión (F5.7):**

**Aceptado en revisión** (historial **101**, catálogo `f54`), con F5.1, F5.2, F5.2b y F5.7 instaladas y registradas:
- suites F5 119/119;
- regresiones SQL iguales (F0 117, F1 30, F2 107, F3 74, F4 92, EVAL 125, D13 12);
- E2E alojada F5 40/40;
- E2E alojada F4 23/23 con `f54` (la cola usa la función cambiada); regresiones E2E alojadas 213/213 con `f53` (F5.7 no cambia la interfaz).

**Rendimiento de «Hoy», resuelto en F5.7** (detalle en «F5.7 · Cierre de rendimiento de «Hoy»» y en `docs/CLOSING_REPORT_F5.md`, sección F5.7):
- **Causa.** La cobertura de Disciplina (`coverage_days`, función SQL no integrable) se reanalizaba y replanificaba en cada una de las 100 llamadas por lectura.
- **Cambio.** La misma consulta en PL/pgSQL, que guarda el plan en la sesión; salida idéntica.
- **Docker, HTTP real:** 149 atletas, 576–595 → 388 ms; 105 atletas, 554–577 → 341–377 ms; peor máximo 529,1 ms.
- **Revisión:** 149 atletas, 805 ms (cota 890,3); 105 atletas, 740,2 ms (cota 825,5); peor muestra 1 392,2 ms; 0 errores.

Revisión final de Diego hecha: `develop` = `f5-closed` (`5502d15`). Publicación en curso (F5.8). Sin F6.

| Bloque | Qué | Estado |
|---|---|---|
| F5.0 | Base, inventario, contrato y laboratorio | Hecho |
| F5.1 | Servidor: contrato de ejecución auditado (migración 1) | Hecho en Docker (suite 33/33, ciclo A/B 23/23); revisión en F5.5 |
| F5.2 | Servidor: volumen, tendencias, referencias, contexto energético y tarjetas en «Hoy» (migración 2) | Hecho en Docker (suites 91/91, ciclo A/B 24/24, escala 13/13, regresiones iguales); revisión en F5.5 |
| F5.3 | Interfaz: Trainer Pro, Entreno, Historial y «Hoy» | Hecho (`0cd4a21`, `81b7f9c`): npm test, localización, lint y build |
| F5.4 | Pruebas (unitarias, SQL, ciclo A/B, concurrencia, escala, E2E local) | Hecho en Docker: unitarias 9/9 nuevas (175 en total), concurrencia 22/22, E2E local 39/39 |
| F5.2b | Rendimiento: hechos derivados al registrar la sesión (migración 3) | Hecho en Docker (suites 111/111 y sin ella 96/111 por la garantía ausente, ciclo A/B 22/22, equivalencia 656/656, regresiones iguales, concurrencia 23/23) e instalada en revisión (99 → 100) |
| F5.5 | Revisión: ensayo, instalación, registro, E2E alojada y regresiones | Hecho: F5.1 + F5.2 (97 → 99) y F5.2b (99 → 100) instaladas y registradas; suites 111/111, regresiones iguales, E2E alojada 40/40, regresiones E2E 213/213; rendimiento alojado al límite (no cumplido de forma estricta) |
| F5.6 | Cierre: informe, checkpoint, mapa y continuidad | Hecho (`32325bc`); dejó el rendimiento alojado como bloqueo exacto |
| F5.7 | Cierre de rendimiento de «Hoy» (migración 4, ninguna tabla) | Hecho: `2a7616a` (Docker) e instalada y registrada en revisión (100 → 101); criterio cumplido en Docker y en revisión; commit local de cierre |
| F5.8 | Validación final sobre la copia de producción y publicación | Hecho: validada sobre la copia (ensayo 689/689, procedimiento 91 → 95, reversión 30/30, HTTP 17/17, E2E); producción 91 → 95; PR #8 fusionado (`1063cd0`), servido y verificado |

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
- Categorías nuevas en `genesis_triage_cards`: `PERFORMANCE_TREND` (Registros, prioridad 55), `VOLUME_REFERENCE`
  (Registros, 58: series RIR 0–4 de la semana actual o la anterior **por encima del MRV configurado**) y `PAIN_SIGNAL`
  (Contacto, 15: motivo «dolor o molestia» en una sustitución u omisión de los últimos 14 días; revisión y adaptación por el
  coach, sin diagnóstico ni nota del atleta en la tarjeta).
- **Corrección de diseño (F5.2).** `VOLUME_REFERENCE` no se limita a `FAT_LOSS` o déficit: superar el MRV que el propio coach
  configuró es relevante con cualquier objetivo. La salvaguarda energética (objetivo `FAT_LOSS` o déficit planificado) se
  indica en el tipo de la tarjeta (`ABOVE_MRV_ENERGY_SAFEGUARD` / `DECLINING_ENERGY_SAFEGUARD`) y en su evidencia, nunca como
  déficit comprobado. Corregible si se prefiere la regla anterior.
- Tendencia y volumen: solo para coaches Evolución y Élite (como las referencias); dolor: todos los planes.
- Solo el coach asignado y activo, atleta activo con programa de entrenamiento ACTIVO y dentro de sus fechas. **Corrección:**
  se leen todas las sesiones del atleta en la ventana (no solo las registradas con el coach actual), igual que Historial y la
  RLS de `athlete_training_sessions` (`is_assigned_coach`); las decisiones sí son del actor (el coach nuevo empieza en limpio).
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

## F5.2 · Resultados (Docker `genesis-f5`)

Migración `supabase/migrations/20261205020000_genesis_f5_training_insights.sql` y su reversión, generadas por
`scripts/lab/f5-build-insights-migration.mjs` a partir del texto exacto de F4 (`--check`). **Tablas que toca:** crea
`private.training_volume_references` (solo inserción, sin acceso de clientes); amplía la restricción de categorías de
`private.triage_decisions` (ninguna fila cambia); lee sesiones, perfiles, programas, planes y versiones nutricionales,
propuestas F2 y el catálogo F5.1 sin escribirlos. Funciones: `private.genesis_training_insights_params()`,
`private.genesis_training_insight_rows(...)` (única fuente para Entreno, Historial y la cola), `public.genesis_training_insights`
(READ / SET_REFERENCE / CLEAR_REFERENCE) y las cuatro funciones de la cola de F4 ampliadas con las mismas firmas y permisos.

| Prueba | Resultado | Evidencia (`docs/audits/f5-trainerpro/lab/`) |
|---|---|---|
| Suites `supabase/tests/f5` (10 + 20) con F5.2 | 91/91 | `f5.2-suites-with-migration.json` |
| Las mismas sin F5.2 | 41/91: F5.1 33/33 y 8 de F5.2 que no dependen de ella; las 50 restantes fallan por la garantía ausente (RPC, tabla o función inexistentes, categorías F5 desconocidas, cola sin tarjetas F5) | `f5.2-suites-without-migration.json` |
| Ciclo `scripts/lab/f5-insights-migration-cycle.mjs` | 24/24 | `f5.2-migration-cycle.json` |
| Regresiones F0 / F1 / F2 / F3 / F4 / EVAL / D13 con F5.2 | 117 / 30 / 107 / 74 / 92 / 125 / 12, iguales que sin F5.2 | `f5.2-regressions.json` |
| Escala `scripts/lab/f5-scale.mjs` | 13/13 | `f5.2-scale.json` |
| Equivalencia de la optimización | Resultado idéntico byte a byte (READ 13 573 filas, CARDS 538) | `f5.2-optimization-equivalence.json` |

Ciclo: **A** (sin datos F5) aplicar → reaplicar rechazado → revertir con huella exacta (F4 restaurada) → revertir otra vez
rechazado → derivas de F4, de la restricción, ausencia de F5.1 y archivo pendiente rechazados → reaplicar con la misma huella.
**B** (con una referencia y una tarjeta descartada, en una transacción que se revierte): revertir las guarda en
`private.f5_insights_archive` (inaccesible para clientes), deja F4 exacta y conserva sesiones y registro de la cola; reinstalar
devuelve la referencia (misma revisión) y la decisión (la tarjeta sigue descartada) y retira el archivo vacío.

**Escala** (Intel Core 7 150U, 12 hilos, 15,7 GiB, Windows 11, Docker 29.8.2, PostgreSQL 17.6; coach Élite con todos los
atletas en Trainer Pro detallado: 9 semanas, 4 sesiones por semana, 6 ejercicios × 4 series; con el historial de F4 de 60 días
de F3, chat y propuestas; 13 referencias generales + 20 de atleta; 20 lecturas tras 3 de calentamiento; frío = reinicio del
contenedor de la base):

| Atletas | Datos | Cola «Hoy» HTTP secuencial | Frío | 4 clientes × 10 | Lectura F5 de un atleta | Tarjetas F5 abiertas |
|---|---|---|---|---|---|---|
| 105 | 3 780 sesiones, 90 720 series | p50 782 · p95 958 · máx 1 058 · media 795 ms | 1 080 ms | p50 1 436 · p95 1 804 · máx 1 863 ms | p50 31 · máx 56 ms | 35 tendencia, 210 volumen, 30 dolor |
| 149 | 5 364 sesiones, 128 736 series | p50 891 · p95 976 · máx 1 104 · media 914 ms | 1 072 ms | p50 1 594 · p95 1 835 · máx 1 971 ms | p50 28 · máx 36 ms | 49 tendencia, 298 volumen, 42 dolor |

Sin errores ni tiempos agotados; recorrido completo de la cola sin duplicados; 1.ª página 17 KiB; limpieza con recuentos
iguales a los iniciales. **Margen escaso:** la media a 149 atletas (914 ms) queda cerca del objetivo de 1 s; la concurrencia se
informa, no se garantiza. La aceptación alojada acotada de F5.5 lo contrastará en la revisión.

**Optimización (primera medida fallida).** La primera versión no cumplía (media 1 306 ms a 105 y 1 417 ms a 149; el cálculo F5
de tarjetas ≈ 0,9 s) y se corrigió la consulta antes de instalarla en ningún sitio: en modo tarjetas solo se agregan las series
que usa alguna alerta (las dos semanas de referencias, las tres últimas apariciones de cada identidad y el dolor reciente), la
serie representativa se elige con `max()` sobre un arreglo (mismo orden «e1RM desc, serie asc» sin ordenar todas las series) y
no se vuelve a unir la sesión completa. `scripts/lab/f5-insights-equivalence.mjs` compara la versión anterior
(`f5.2-insight-rows-before-optimization.sql`) con la versionada sobre los mismos datos y la misma hora: idénticas.

**Decisiones de implementación (corregibles):** ventana de 8 semanas lunes–domingo por `local_date`; referencias enteras 0–100
con revisión esperada e idempotencia por `request_id` (`REQUEST_REUSED` si se reutiliza para otra cosa); el super admin lee
pero no configura; e1RM con dominio 2–10 repeticiones y RIR entero 0–2, redondeo a 0,1 kg; LB → kg con 0,45359237.

## F5.3 · Interfaz (commits `0cd4a21` y `81b7f9c`)

- **Trainer Pro** (solo con `VITE_TRAINER_PRO_V2_WRITE`): al sustituir, selector del catálogo por grupo (sin el propio
  prescrito; si no se elige, aviso de que no se comparará), motivo obligatorio y nota ≤ 200; al omitir series, motivo
  obligatorio y nota; con «dolor o molestia», aviso de no continuar y avisar al coach (sin diagnóstico). Envía
  `contract_revision: f5-execution-1`. El cliente valida lo mismo que el servidor antes de enviar (si falta un motivo, aviso
  claro y no se guarda nada). Con la compuerta apagada el formato no cambia (formato 1).
- **Informe de sesión** (Historial): revisión del contrato, motivo, nota, «Registrado por el atleta» y hora de cada sustitución
  y omisión; D4 sin motivo se muestra como ausente, nunca inventado.
- **Historial** (`TrainingInsightsHistory`): la lectura del servidor sustituye a la distribución por grupo/patrón y a la fuerza
  estimada que se calculaban en el navegador (vocabulario único de RIR 0–4 / 5 / > 5 / no registrado). Muestra contexto
  energético, semana actual y anterior frente a MV/MEV/MRV, tendencias con A → B → C y sus apariciones, dolor con la nota del
  atleta, no comparables, volumen, patrones y el método (fórmula y dominio del e1RM). Excel y PDF exportan esas mismas filas y
  esperan a la lectura. Nutrición y recuperación no cambian. `analyzeTraining` conserva su cálculo (lo usa recuperación y su
  verificación) pero sus grupos, patrones y estimaciones ya no se muestran.
- **Entreno** (`TrainingInsightsSummary`): resumen de la semana actual, tendencias a la baja, dolor de los últimos 14 días,
  contexto energético, editor de referencias (Evolución/Élite asignado; atleta o general; guardar y quitar; `request_id`
  estable en reintentos; CONFLICT y UNCHANGED con aviso; bloqueado mientras se recarga) y «Ver detalle en Historial». Super
  Admin, Ignición y coaches no asignados: solo lectura o sin acceso, según el servidor.
- **«Hoy»**: títulos y evidencia ES/EN de las tres categorías F5 (semana actual o pasada; salvaguarda como información, no como
  déficit); «Revisar» lleva a Historial (tendencia, dolor) o a Entreno (volumen).
- **Sin respaldo en el navegador**: si el servidor no tiene F5.2, Historial y Entreno muestran «no disponible en este
  servidor» (`UNAVAILABLE`). Por eso **la publicación debe instalar las migraciones antes del paquete** (se fija en el plan).

## F5.4 · Pruebas (Docker `genesis-f5`)

| Prueba | Resultado | Evidencia (`docs/audits/f5-trainerpro/lab/`) |
|---|---|---|
| Unitarias F5 (`tests/unit/training-insights.test.mjs`) y `verify-training-execution-audit` | 9/9 y OK; `npm test` completo 175/175 | — |
| Concurrencia real (`scripts/lab/f5-concurrency.mjs`, psql independientes con identidad JWT) | 22/22 | `f5.4-concurrency.json` |
| E2E local en navegador (`tools/review/f5-hosted-e2e.mjs --target local`) | 39/39 | `f5.4-e2e-local.json` |

**Concurrencia:** misma referencia y revisión desde dos sesiones (la segunda espera el bloqueo y recibe CONFLICT; una fila);
doble clic con el mismo `request_id` (una aplicada, otra repetición); grupos y ámbitos distintos a la vez (sin interbloqueo; la
del atleta prevalece); reintento retrasado (repetición, no pisa); `request_id` reutilizado (REQUEST_REUSED); la lectura no
espera ni escribe; doble envío simultáneo de la misma sesión auditada (una sesión, `already_completed`, una tarjeta de dolor);
aplazar frente a descartar la tarjeta de dolor y guardar frente a quitar (10 rondas): exactamente una gana.

**E2E local** (candidata identificada «V2 encendida», commit `81b7f9c`, y paquete sin compuerta; 7 perfiles; ES/EN, escritorio y
móvil): la atleta Élite no puede guardar sin motivo de omisión ni de sustitución; con ellos se guarda una sesión con revisión,
catálogo, grupo, equipo, autor y hora del servidor; la rutina aprobada no cambia; **Disciplina** la muestra como parcial (7 de 8,
1 omitida) sin volver a preguntar y el servidor rechaza la declaración manual (`TRAINING_SESSION_RECORDED`); Ignición guarda un
sustituto escrito a mano (no comparable); el paquete sin compuerta guarda formato 1. El coach Élite lee Entreno sin escribir,
configura referencias (incoherencia avisada, UNCHANGED, **conflicto real entre dos sesiones**, ámbito general y quitar), abre
Historial (tendencia 123,5 → 120,3 → 76 kg, dolor con nota, no comparables, informe auditado, Excel con las mismas cifras y PDF)
y gestiona en «Hoy» una tarjeta por evidencia (tendencia y dos de volumen con salvaguarda; dolor): «Revisar», descartar y
aplazar persisten. Evolución (paquete sin compuerta) y Ignición (solo lectura, sin tarjetas de tendencia ni volumen) y permisos
del servidor (Super Admin lee sin configurar; atletas y coach no asignado sin acceso). 0 peticiones a producción, 0 errores de
página, limpieza sin residuos.

**Correcciones durante F5.4:** aviso «Referencia quitada» al quitar (antes decía «guardada»). El resto de fallos de las
primeras corridas eran del propio arnés (orden de validación, comparación de jsonb por orden de claves, bloqueo de Vite con dos
`preview`, lectura del xlsx en ESM, filas de `set_config` en psql) y se corrigieron sin cambiar ninguna expectativa del producto.

## F5.5 · Revisión `genesis-f5-review` (primera parte: F5.1 y F5.2)

Procedimiento `scripts/lab/f5-staging-install.mjs` (texto = blob de Git del commit, sha256 comprobado; catálogo exactamente en
el estado previo probado antes de aplicar y exactamente en el estado medido en Docker después; registro con guardas en la misma
transacción). Ninguna migración inesperada: historial 97 con última versión EVAL.5 (`20261204234500`).

| Paso | Resultado | Evidencia |
|---|---|---|
| Ensayo combinado F5.1 + F5.2 (transacción revertida) | Huella tras F5.1 = `f51`; tras F5.2 = `f52` (idénticas a Docker); 55 tablas previas sin cambios de filas ni contenido | salida del instalador |
| Instalar y registrar F5.1 (`20261205010000`) y F5.2 (`20261205020000`) | Catálogo `f52`; historial 97 → 99; 1 sentencia por versión con el sha256 del blob | `status` del instalador |
| Datos antes / después (instantánea por tabla) | 55/57 tablas idénticas; las 2 distintas son las nuevas (`training_exercise_catalog`, `training_volume_references`) | `.lab/f5/snap-before-install.json` (local, no versionado) |
| Suites F5 (10 + 20) en revisión | 91/91 | `docs/audits/f5-trainerpro/review/f5.5-suites-installed.json` |
| Regresiones F0 / F1 / F2 / F3 / F4 / EVAL / D13 en revisión | 117 / 30 / 107 / 74 / 92 / 125 / 12 (iguales que en Docker) | `…/review/f5.5-regressions.json` |
| E2E alojada F5 (candidata V2 identificada y paquete sin compuerta) | 39/39: puente real con Disciplina, sustituciones y omisiones reales, tarjetas reales en «Hoy», limpieza sin residuos | `…/review/f5.5-e2e-review.json` |

**Rendimiento alojado (no cumplido).** Siembra propia `f0-f5stscale-*`/`f0-f5prof-*` dentro de transacciones que se revierten
(sin residuos). Mismo conjunto que la escala de Docker (149 atletas Élite en Trainer Pro detallado, 5 364 sesiones):

| Medida (servidor, sin red) | Docker | Revisión |
|---|---|---|
| Cola «Hoy» del coach, 105 atletas (10 tras 2 de calentamiento) | media 795 ms | media 1 557 · máx 1 588 ms; primera 2 230 ms |
| Cola «Hoy» del coach, 149 atletas | media 914 ms | media 2 214 · máx 2 448 ms; primera 2 150 ms |
| Perfil a 149: cola con F5 / cálculo F5 de tarjetas / cola de F4 sola (5 tras 1) | 1 068 / 526 / 515 ms | 2 195 / 1 110 / 1 045 ms |
| Lectura F5 de un atleta | 28–31 ms | 21–22 ms |

El servidor de revisión es ≈ 2× más lento que el laboratorio para esta consulta. **F4 sola ya supera la media de 1 s en
revisión** (medida con estadísticas obsoletas de los datos sembrados; con estadísticas realistas F4 sola son 776 ms: ver la
segunda parte) (cobertura de Disciplina por atleta Élite, `private.genesis_triage_coverage_trend`): es alcance de F4/F3 y no se toca
en F5 (se informa como bloqueo con estas cifras). La parte de F5 (≈ 1,1 s) se reduce con F5.2b. La primera corrida alojada
superó el límite de ≈ 100 s de la API de gestión (524); la transacción terminó en el servidor con su excepción intencionada
(revertida) y los resultados se recuperaron de los registros de Postgres del proyecto de revisión (solo lectura). Las medidas
alojadas siguientes se parten en llamadas más cortas.

## F5.2b · Rendimiento: hechos derivados al registrar la sesión (Docker `genesis-f5`)

Migración `supabase/migrations/20261205030000_genesis_f5_training_insights_facts.sql` y su reversión, generadas por
`scripts/lab/f5-build-facts-migration.mjs` (`--check`) a partir del texto exacto de F5.2: la nueva lectura es la de F5.2 con la
fuente cambiada (`scripts/lab/f5-facts-transform.mjs`) y la derivación (`scripts/lab/f5-facts-derivation.sql`) es la misma que la
lectura hacía en cada consulta. **Tablas que toca:** crea `private.training_exercise_facts` y
`private.training_exercise_occurrences` (derivadas, RLS, sin acceso de clientes ni de `service_role`, borrado en cascada desde
la sesión) y las rellena con las sesiones existentes; añade a `public.athlete_training_sessions` dos disparadores por sentencia
(INSERT deriva; UPDATE rehace, solo posible por SQL de administrador); lee sin escribir sesiones, catálogo F5.1 y parámetros
F5.2. Redefine `private.genesis_training_insight_rows` con la misma firma y permisos. La vía de escritura (RPC de Trainer Pro) y
su validación no cambian. La migración comprueba en su transacción que la salida de la lectura es **idéntica** antes y después
para todos los atletas con sesiones (READ) y todos los coaches (CARDS), que los datos no cambian y que el relleno es completo.
La reversión reinstala el texto exacto de F5.2 (md5 `a2e31664…`) y retira lo derivado; la de F5.2 se niega mientras F5.2b
exista (`GENESIS_F5_INSIGHTS_FACTS_INSTALLED`), así que el orden inverso es obligatorio.

| Prueba | Resultado | Evidencia (`docs/audits/f5-trainerpro/lab/`) |
|---|---|---|
| Suites `supabase/tests/f5` (10 + 20 + 30) con F5.2b | 111/111 | `f5.2b-suites-with-migration.json` |
| Las mismas sin F5.2b (su reversión en la transacción) | 96/111: 10 y 20 enteras (91/91, la lectura de F5.2 no cambia); de la 30 fallan 15 por la garantía ausente y pasan 5 de regresión | `f5.2b-suites-without-migration.json` |
| Ciclo `scripts/lab/f5-facts-migration-cycle.mjs` | 22/22 | `f5.2b-migration-cycle.json` |
| Equivalencia `scripts/lab/f5-facts-equivalence.mjs` (F5.2 frente a F5.2b, 4 instantes) | 656/656 salidas idénticas (157 atletas READ y 7 coaches CARDS; 57 752 filas): escala de 149 + datos de las suites 10 y 20 + casos límite | `f5.2b-equivalence.json` |
| Regresiones F0 / F1 / F2 / F3 / F4 / EVAL / D13 con F5.2b | 117 / 30 / 107 / 74 / 92 / 125 / 12, iguales | `f5.2b-regressions.json` |
| Concurrencia (con 7.4: doble envío simultáneo → hechos una sola vez, iguales a la derivación) | 23/23 | `f5.2b-concurrency.json` |
| Perfil de la cola a 149 atletas, 3 fases en la misma transacción | ver tabla | `f5.2b-profile-queue-local.json` |

Ciclo: **A** aplicar → reaplicar rechazado → revertir F5.2 con F5.2b presente rechazado → revertir con huella **exacta** de
`f52` y la lectura con el texto exacto de F5.2 → revertir otra vez rechazado → lectura de F5.2 distinta o F5.2 ausente
rechazados → reaplicar con la misma huella (`f53` = `221|82|44|56|a9c97a00…|…|b979a1f0…`); ningún paso cambia datos. **B** (en una
transacción que se revierte): sesiones por la RPC real con F5.2b; revertir conserva sesiones byte a byte y la salida de la
lectura F5 y de la cola del coach; sin F5.2b la RPC sigue registrando; reinstalar deriva también esa sesión y la salida vuelve a
ser la misma.

**Fallo encontrado y corregido antes de instalar nada:** la primera versión declaraba `has_detail` NOT NULL. En F5.2 vale NULL
cuando la sesión no tiene la clave `exercises` (p. ej. `'{}'`, que la RPC acepta), así que el disparador habría hecho fallar
**el guardado del atleta** y el relleno habría abortado la instalación en revisión (que tiene una sesión sin detalle). La suite
30 (H.06) lo detectó; la columna admite NULL con la misma semántica de tres valores y la equivalencia incluye esos casos.
Además, sin `analyze` tras el relleno el planificador elegía planes peores (tarjetas 693 ms frente a 286 ms): la migración lo
ejecuta.

**Perfil de la cola a 149 atletas** (Docker; misma transacción y mismos datos; 10 tras 1 de calentamiento; otros cinco
laboratorios de Docker en marcha en la misma máquina virtual de 7,6 GiB, así que los valores absolutos varían entre corridas y
se comparan las fases de una misma corrida):

| Fase | Cola «Hoy» (media · máx) | Cálculo F5 de tarjetas (media) |
|---|---|---|
| F5.2b (hechos) | 1 811 · 2 340 ms | 341 ms |
| F5.2 (sin hechos) | 2 747 · 3 161 ms | 1 282 ms |
| F4 sola | 1 283 · 1 904 ms | — |

En una corrida anterior con la máquina menos cargada: F5.2b 1 229 ms, F5.2 1 808 ms, F4 sola 934 ms. F5.2b reduce la parte de
F5 de ≈ 0,9–1,3 s a ≈ 0,3 s; el resto de la cola es F4.

## F5.5 · Revisión (segunda parte: F5.2b y aceptación alojada)

| Paso | Resultado | Evidencia (`docs/audits/f5-trainerpro/review/`) |
|---|---|---|
| `status` previo | `f52`, historial 99, sin versiones inesperadas | salida del instalador |
| Ensayo de F5.2b (`apply f53` sin `--execute`, revertido) | Huella `f53` idéntica a Docker; 57 tablas previas sin cambios; aserciones internas de la migración (datos, permisos, relleno completo y salida idéntica) correctas | salida del instalador |
| Instalar y registrar `20261205030000` | `f53`; historial 99 → 100 | `status` del instalador |
| Suites F5 10 + 20 + 30 | 111/111 | `f5.5-f53-suites-installed.json` |
| Regresiones SQL F0 / F1 / F2 / F3 / F4 / EVAL / D13 | 117 / 30 / 107 / 74 / 92 / 125 / 12 | `f5.5-f53-regressions.json` |
| E2E alojada F5 (con T.6b: hechos derivados de la sesión guardada desde el navegador) | 40/40 | `f5.5-f53-e2e-review.json` |
| Regresiones E2E alojadas, una a una | F3 24, F4 23, EVAL 66, F1 32, F2 41, alta 27 = 213/213; residuos 0 | `f5.5-f53-e2e-regressions.json` |
| Rendimiento alojado acotado | Ver la tabla siguiente | `f5.5-f53-performance.json` |

**Estadísticas del planificador.** Los datos sembrados dentro de la transacción revertida no tienen estadísticas: el proyecto tiene 2 sesiones y 8 hechos, así que el planificador elegía planes para tablas casi vacías. La medida realista hace `ANALYZE` de las tablas sembradas tras la siembra:
- en `scripts/lab/f5-staging-scale.mjs`, con `F5_STAGING_ANALYZE=all`;
- en `scripts/lab/f5-profile-queue.mjs`, con `F5_PROFILE_ANALYZE=1|all`;
- de las sesiones, solo las columnas que no son jsonb.

Las medidas sin `ANALYZE` se conservan como cota pesimista.

| Revisión, F5.2b (servidor) | 105 atletas | 149 atletas |
|---|---|---|
| Cola, estadísticas realistas | media 879 · máx 888 ms; primera 1 062 ms | media 973 · máx 982 ms; primera 1 231 ms |
| Cola, estadísticas realistas + p95 de red | 1 000,3 ms ✗ | 1 092 ms ✗ (ninguna muestra > 2 s) |
| Recorrido completo (29 páginas), estadísticas realistas | — | p50 978 · p95 1 047 · máx 1 105 ms |
| Desglose (perfil), estadísticas realistas | — | cola 1 003 ms · tarjetas F5 214 ms · **F4 sola 776 ms** |
| Cola, estadísticas obsoletas | media 1 262 ms; primera 3 476 ms | media 1 737 ms; primera 4 299 ms |
| Desglose, estadísticas obsoletas | — | F5.2b 1 881 / tarjetas 772 · F5.2 2 268 / 1 459 · F4 sola 890 ms |

**Hechos anotados:**
- Una corrida del perfil dio 8 521 ms tras tres medidas pesadas seguidas. Fue transitoria: no se reprodujo (1 881 ms en las mismas condiciones).
- Un `ANALYZE` del jsonb de las sesiones superó el límite de unos 100 s de la API de gestión (error 524). No dejó residuos, y el autovacuum restauró `reltuples`.
- Una suma fija de CPU tarda 615–774 ms en revisión, frente a 292–433 ms en Docker.

Bloqueo exacto y opciones: `docs/CLOSING_REPORT_F5.md`, sección F.3. **Resuelto en F5.7** (sección siguiente). Corrección: los registros no muestran ningún autovacuum en la ventana de la muestra de 8 521 ms; su causa queda **no determinada**.

## F5.7 · Cierre de rendimiento de «Hoy»

Base `32325bc`, que se conserva. Commits: `2a7616a` (Docker) y el de cierre. Informe completo: `docs/CLOSING_REPORT_F5.md`, sección «F5.7», apartados A–I. Evidencia: `docs/audits/f5-trainerpro/lab/f5.7-*.json` y `review/f5.7-*.json`.

| | |
|---|---|
| Recorrido de una apertura | 1 petición (`genesis_coach_triage` READ), 17 461 B, pintado 11,5–12,4 ms: el tiempo está en el servidor |
| Causa (demostrada) | Por lectura READ, a 149 atletas, 100 llamadas a `private.genesis_triage_coverage_days` (función SQL con `search_path`, no integrable) desde `coverage_trend`: texto reanalizado y replanificado en cada llamada. EXPLAIN: plan personalizado 1,76–3,16 ms de planificación por llamada frente a 0,03–0,04 ms del genérico, con los mismos búferes. Tiempo propio por lectura 367,5–368,7 → 163,2–176,8 ms |
| Cambio | Migración `20261205040000_genesis_f5_triage_coverage_plan`: la misma función en PL/pgSQL con la consulta de F4 byte a byte; ninguna tabla, ningún permiso, ninguna regla. Reversión: reinstala F4 exacta |
| Equivalencia | Docker 3 775/3 775 (F4 → F5.7 y F4 → reversión) + Women's concedido y revocado 68/68; revisión A/B 4/4 con md5 idéntico; autocomprobación de la migración al instalarse |
| Docker (HTTP real, 30 secuenciales, 2 corridas por versión, frío, 4 × 10) | 105: 577,2/554,2 → **340,8/376,7** ms; 149: 575,8/594,6 → **387,6/388,2** ms; peor máximo F5.7 529,1 ms; 0 errores ni tiempos agotados |
| Revisión (servidor, transacción revertida, ANALYZE) | 105: 640,6 ms (máx. 652,3; primera 1 280,1); 149: 705,4 ms (máx. 717,2; primera 1 032,3); recorrido de 30 páginas 696,6 ms (máx. 1 195) |
| Revisión (HTTP compuesto) | 105: 740,2 ms (cota 825,5); 149: 805 ms (cota 890,3); peor muestra 1 392,2 ms |
| Pruebas | Suite nueva 40 (8/8; sin la migración fallan C.01/C.02); F5 119/119; regresiones iguales en Docker y en revisión; concurrencia 23/23; ciclo de migración 18/18; E2E alojada F5 40/40 y F4 23/23; 0 residuos |
| Muestra de 8,5 s | Causa no determinada. Coincide con lentitud de toda la instancia (pg_cron 3,1–3,6 s) y con la decodificación lógica de Realtime de nuestras siembras; ninguna de las dos está demostrada |

## F5.8 · Publicación en producción (checkpoint para retomar)

Encargo «F5 · VALIDACIÓN FINAL Y PUBLICACIÓN EN PRODUCCIÓN» (5 dic 2026). Informe: `docs/CLOSING_REPORT_F5.md`, sección
«F5.8». Evidencia: `docs/audits/f5-trainerpro/publication/`.

**Dónde está cada cosa**
- **Rama de publicación** `release/f5-trainerpro-20261205`, en la copia `C:\Users\diego\genesis-f5-release`. Es `main` (`bbcd99e`)
  + 2 commits de documentación de EVAL + F5 (`eb0cbc6` … `5502d15`, etiqueta `f5-closed`) + F5.8 (herramientas, evidencia y documentos).
- **Copia de herramientas enlazada a producción** `C:\Users\diego\genesis-f5-prod` (desacoplada; `supabase/.temp` apunta a
  `kfcprkjhlcimdfcxputm`). Solo para `tools/release/*`.
- **Respaldo** `C:\Users\diego\genesis-backups\prod-f5-20261205`: historial 91, 56 tablas y 943 filas; manifiesto `36b24f1d…`.
  Fuera del repositorio, sin indexar y solo con acceso de SYSTEM y de la cuenta de Diego. Contiene datos personales: no se sube.
- **Laboratorio desechable** `genesis-restore` (Docker, puertos 5447x): copia restaurada de ese respaldo.
  - Después de CADA restauración hay que ejecutar `GENESIS_LAB=genesis-restore node scripts/lab/restore-lab-align.mjs --backup <respaldo>`.
  - Ese paso recrea el bloqueo de Netlify (`genesis_transition`), que el respaldo no incluye y sin el cual PostgREST responde 3F000.
  - También alinea `pg_timezone_names` con producción.

**Orden y cómo retomar sin repetir una migración**
1. Producción se consulta siempre con `node tools/release/apply-batch.mjs --batch f5 --ref kfcprkjhlcimdfcxputm --expected <huella> --commit <sha> status`,
   desde `genesis-f5-prod`. Indica el historial y cuántas de las 4 versiones del lote están registradas.
2. `run --execute` continúa desde la primera versión sin registrar. Antes de cada paso exige que el catálogo sea exactamente el
   estado ensayado anterior. Nunca reaplica una versión registrada; repetirlo con el lote completo no hace nada (ensayado en la copia).
3. Si una versión estuviera aplicada pero sin registrar (corte entre la aplicación y el registro), el catálogo coincide con el
   estado ensayado posterior y el preflight lo indica. Se registra con `register <clave> --execute`, que tiene guardas; no se vuelve a aplicar.
4. La huella esperada exige `--commit` = el commit con el que se ensayó (`release_commit`).
5. El paquete (merge del PR) va **después** de las 4 migraciones.

**Estado** (se actualiza en cada paso; ante la duda, manda `apply-batch … status` sobre producción):

| Paso | Estado |
|---|---|
| Preflight de producción en solo lectura (historial 91, catálogo = estado final de EVAL) | Hecho |
| Respaldo verificado y restauración 56/56 | Hecho |
| Ensayo del lote sobre la copia (689/689, reversión = respaldo, reaplicación idéntica) | Hecho |
| Procedimiento de producción en la copia (`apply-batch --target local`: 91 → 95, segunda ejecución sin cambios) | Hecho |
| Reversión con datos posteriores a F5 y autocomprobación de F5.7 (30/30) | Hecho |
| Medición HTTP directa a 105 y 149 atletas (17/17) | Hecho |
| E2E de la interfaz candidata y de la publicada sobre la copia | Hecho: candidata F5 40/40 y F4 22/22; interfaz publicada con tarjetas F5 9/9, y sus arneses F4 22/22 y F3 24/24 |
| Push de la rama, PR y CI | Hecho: PR #8 (01:17 UTC, abierto con la cuenta de Diego desde su sesión de Codex), punta `f1ecb31`; CI «Genesis verification gate» en verde (run 47592300773) |
| Respaldo fresco antes de la ventana y nuevo ensayo con la punta del PR | Respaldo `C:\Users\diego\genesis-backups\prod-f5-window-20261206` (6 dic 00:36 UTC; manifiesto `1e3d1069…`): sin deriva frente a `prod-f5-20261205` (historial 91, catálogo y 56/56 tablas iguales). Restauración 56/56 y ensayo con `f1ecb31`: 689/689, reversión = base y datos = respaldo, reaplicación idéntica; huellas iguales a las del primer ensayo. **Huella para la ventana:** `prod-f5-window-20261206expected-fingerprint-f5.json` con `--commit f1ecb31` |
| Migraciones en producción (91 → 95) | **HECHO** (6 dic, 01:20–01:24 UTC): `apply-batch … run --execute` con la huella de la ventana; las 4 ensayadas en transacción revertida con huella idéntica, aplicadas y registradas (historial 95, lote 4/4, catálogo = estado final ensayado). **No volver a aplicar.** |
| Merge, despliegue y verificación del SHA servido | **Hecho:** merge commit `1063cd0` (01:34:10 UTC, con la cuenta de Diego desde su sesión de Codex, comprobando la punta `f1ecb31`), CI de `main` en verde; Workers Builds 01:34:53 UTC; `version.json` = `1063cd0`, Supabase de producción, banderas `false` |
| Pruebas de humo en producción y cierre | **Hecho:**<br>• paquete 16/16, navegador 13/13, secretos 0, textos F5 7/7 y RPC anónimas 3/3<br>• historial 95, datos 56/56 + 4 tablas nuevas, bloqueo 8/8 y registros sin errores<br>• laboratorio y copia temporal retirados; respaldos íntegros |
| Cierre definitivo: verificación posterior en producción | **Hecho** (6 dic, 01:47–01:55 UTC, solo lecturas; observador Codex terminado, su 16/16 de las 01:45 reutilizado):<br>• `1063cd0` sin despliegues posteriores<br>• historial 95 y sha256 exactos<br>• datos 56/56 = respaldo de la ventana + 4 tablas nuevas, sin actividad de usuarios ni diferencias sin explicar<br>• bloqueo 8/8 y registros sin errores<br>**Aceptación visual con el perfil de coach: pendiente (Diego)** |

## Próximo paso exacto

F5 está publicada y verificada (cierre definitivo hecho). Pendientes de Diego:
- **Aceptación visual con el perfil de coach**, sin guardar cambios: «Hoy», y después «Entreno» e «Historial» en la ficha de un atleta. Pasos y textos esperados en `docs/CLOSING_REPORT_F5.md`, F5.8 L.
- **PR solo de documentación** con el commit posterior de la rama de publicación, si quiere llevarlo a `main`. Fusionarlo vuelve a desplegar la misma interfaz.
- **Activar `VITE_TRAINER_PRO_V2_WRITE`:** encargo aparte. Habilita sustituciones y omisiones auditadas (F5.8 G).

- Producción: consultar siempre antes `apply-batch … status`; no repetir una versión registrada.
- La activación de `VITE_TRAINER_PRO_V2_WRITE` es un encargo aparte. F6 no empieza.
- El laboratorio `genesis-f5` y la revisión quedan con F5.1, F5.2, F5.2b y F5.7 (`f54`).

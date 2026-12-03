# Reporte de cierre · F3 del lote de actualización: Disciplina «Hoy» (planificación, registros y seguimiento)

Fecha: 2 de diciembre de 2026 (UTC) · Rama `feat/fase-3-discipline-today` (local, sin publicar) · Copia de trabajo `C:\Users\diego\genesis-f3`

> **Numeración.** Esta F3 es la del lote de actualización de diciembre de 2026. No es la F3 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md` («Experiencia visual y perfiles»). En el mapa histórico corresponde sobre todo a
> **F6 · Disciplina y evidencia**. Correspondencias en la sección A.

## Estado: F3 CERRADA EN REVISIÓN · ACEPTADA E INTEGRADA

> **Aceptación (2 dic 2026).** Diego aceptó el cierre en `3a22065`. `develop` avanzó por fast-forward de `46f3fc9` a
> `3a22065bd31062d60f5b7a283ca77f7c1bddc0f0`, conservando los 8 commits de F3; `npm run verify` (103 unitarias) y
> `git diff --check` aprobados sobre el resultado. Etiqueta local anotada `f3-closed` → `3a22065`. Sin push ni producción.
> La **ventana de escritura de hoy y ayer** (en la zona del día) queda **confirmada** como contrato de F3.

| Criterio | Estado | Evidencia |
|---|---|---|
| Alcance implementado | **Cumplido** | Secciones B y C |
| Migraciones necesarias instaladas y registradas | **Cumplido** | `20261202161645` (F3) y `20261202181702` (F3.1, cierre del camino antiguo); historial 90 → 92; catálogo idéntico al probado en Docker (E) |
| Pruebas posteriores, E2E y regresiones | **Cumplido** | Sobre la instalación con F3.1: F3 74/74, F2 107/107, F1 30/30, F0 117/117, fotos 13/13; verificación adversarial 9/9; E2E F3 24/24; regresión E2E F2 41/41, F1 32/32 y alta 27/27 (0 y D) |
| Concurrencia y BD reales | **Cumplido** | Concurrencia 14/14 y ciclo 17/17 (F3 y F3.1) en Docker; suites de integración en Docker y en revisión (D) |
| Sin fallos críticos abiertos | **Cumplido** | El bypass del camino antiguo encontrado en la verificación adversarial está corregido (0); hallazgos en D.3; limitaciones en G |
| `npm run verify` y `git diff --check` | **Cumplido** | exit 0, **103 unitarias** (89 → 103); diff limpio |
| Conservación y limpieza | **Cumplido** | Tras F3, 49/52 tablas idénticas (las 3 nuevas, vacías); tras F3.1, 52/52; 0 residuos de las corridas (F) |
| Informe, checkpoint y commits locales | **Cumplido** | Este documento, `docs/F3_CHECKPOINT.md`, `docs/audits/f3-*` y commits (I) |

**Nada está publicado:** sin push, PR, merge, despliegue ni llamadas a Netlify; `main` y `develop` intactos; producción
(`kfcprkjhlcimdfcxputm`) no consultada ni modificada.

## 0. Verificación adversarial del camino antiguo de escritura (revisión de cierre) · F3.1

La revisión de cierre pidió comprobar, con sesiones **authenticated reales de QA**, el camino antiguo de escritura (INSERT/UPDATE
directos de `daily_logs` y `save_daily_discipline_checkin`) y qué llega a las métricas, la exportación y el coach, no solo que
el RPC de F3 rechace la operación.

**Herramientas:**
- `tools/review/f3-legacy-paths.mjs`: Auth y PostgREST reales, incluido un cuerpo HTTP crudo. Por cada intento mira la fila
  guardada, las métricas del coach (RANGE → dominio), la exportación (`disciplineExportRows`, la misma función que el Excel) y el
  resumen privado (`genesis_discipline_snapshot`). Docker y revisión.
- `supabase/tests/f3/20_legacy_paths.sql`: la misma batería en SQL/RLS (authenticated, `service_role` y mantenimiento sin marca).

### 0.1 Resultado ANTES de corregir (había bypass)

Docker (`f3lbaf478`) y revisión (`f3le79f9a`), con la instalación de F3 de entonces: **2 PASS, 7 FAIL** en ambos.

| Caso | Qué pasaba | Qué llegaba |
|---|---|---|
| L.1 Atleta no Élite | INSERT, UPDATE directo y RPC antiguo **aceptados** | Registro diario de un atleta sin Disciplina |
| L.2 Otro atleta | El INSERT con `user_id` ajeno se reescribía al propio y **creaba una fila** | Escritura fuera de F3 |
| L.3 Élite, formato antiguo fuera de hoy/ayer | Comidas versionadas «YES» de hace 5 días **aceptadas**; el RPC antiguo con zona `Pacific/Kiritimati` creaba un registro de **mañana** | Exportación con 3 filas falsas; métricas del coach con 3 realizadas (Docker, con el dominio anterior) |
| L.4 Antiguo sobre un día F3 | Rechazado por la guarda de F3 | Nada (ya estaba protegido) |
| L.5 Forma F3 falsificada | `"schema_version": 5.0` en un cuerpo HTTP crudo **eludía la guarda** (comparaba el texto `'5'`): 201 | El coach veía **2/3 «registradas»** con estados inventados y **agua 99**; exportación con la fila |
| L.6 Concurrencia entre caminos | La escritura antigua entraba primero y acababa **dentro** del registro F3 | Datos antiguos en el día F3 |
| L.7 Resumen privado | `athletes_profile.discipline_metrics` aceptado | Resumen falseado (schema 4) para el coach |
| L.8 Camino legítimo | F3 escribía bien; el RPC antiguo **no** estaba retirado | — |

### 0.2 Corrección: migración nueva `20261202181702_genesis_f3_discipline_legacy_write_closure` (F3.1)

Contrato: **solo `public.genesis_discipline` escribe el registro diario de Disciplina.** Migración compatible (misma firma del RPC
antiguo, sin cambios de datos, reversión exacta), sin editar las instaladas:

1. `save_daily_discipline_checkin` **retirado**: misma firma y permisos; responde `GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED`.
2. `daily_logs`: se retiran **INSERT y UPDATE** a `authenticated` y `service_role` (lectura por RLS y borrado sin cambios).
3. Guarda **estricta**: toda alta o modificación del registro diario exige la marca del RPC de F3, sea cual sea la versión de
   esquema (cierra el `5.0`) y venga de donde venga (también una función o una sesión de mantenimiento sin marca explícita).
4. `athletes_profile.discipline_metrics` ya no se puede escribir (su único escritor era el RPC retirado).
5. **Preflight**: se detiene si existe algún registro con forma F3 escrito como otro número (`5.0`): 0 en revisión.

**Dominio:** como antes de F3 el registro diario también se podía escribir directamente, las comidas de registros anteriores a F3
**no son verificables**: se muestran con procedencia LEGACY y **ya no entran en las métricas** (igual que el entrenamiento
antiguo). Es más estricto que el primer cierre, que contaba las comidas antiguas versionadas.

**No se mantiene ningún camino por compatibilidad con una prueba.** Las regresiones que usaban el camino antiguo (F0 C3.1–C3.3,
g.1/g.2 y sus fixtures; F2 S.22–S.27 y X.10 de la E2E; F3 D.50–D.52; concurrencia 5) comprueban ahora **el contrato vigente del
catálogo**:
- con F3.1, el camino antiguo debe rechazarse **y** la misma garantía (versión vigente, día de la semana, programación vigente,
  plan clásico, registro del día) se comprueba por la vía F3;
- sin F3.1 (catálogo anterior), se mantienen las aserciones originales, comprobadas también en Docker (F0 117/117 y F2 107/107
  con F3.1 revertida).

Los fixtures que simulan registros ya existentes se crean como mantenimiento explícito (con la marca de la guarda). Se mantienen la
ventana hoy/ayer y el calendario semanal mínimo; las excepciones por fecha y los objetivos de hábitos quedan fuera de F3.

### 0.3 Resultado DESPUÉS de corregir

| Prueba | Entorno | Resultado |
|---|---|---|
| Verificación adversarial con sesiones reales | Docker `f3l033d10`; revisión `f3laa73d0` | **9/9** y **9/9**: todo rechazado (sin permiso de INSERT/UPDATE, RPC retirado, `5.0` crudo → 403, resumen protegido); a métricas, exportación y coach solo llega lo escrito por F3 |
| Suite SQL del camino antiguo (`20_legacy_paths.sql`) | Docker; revisión con F3.1 antepuesta (revertido) y sobre la instalación | **12/12** en los tres; **sin F3.1 detecta el bypass** (2/12 en Docker) |
| Ciclo de migración ampliado | Docker | **17/17**: F3.1 aplica sobre F3 con datos, revierte a la huella **exacta** de F3, reaplica igual; ni el mantenimiento sin marca escribe |
| Concurrencia | Docker | **14/14**: con F3 en curso, el RPC antiguo y el UPDATE directo se rechazan al momento y el registro F3 queda sin rastro de ellos |

### 0.4 Guardas efectivas tras F3.1

| Camino | Guarda | Evidencia |
|---|---|---|
| `insert`/`update` de `daily_logs` desde la API (navegador o `service_role`) | Sin privilegio: `42501 permission denied` | L.1–L.6, L.01, L.07, concurrencia 5.1 |
| `save_daily_discipline_checkin` | Retirado: `GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED` | L.1, L.3, L.4, L.8, C.17 |
| Funciones o mantenimiento sin la marca | Guarda estricta: `GENESIS_DISCIPLINE_RECORD_REQUIRES_F3` | L.08, L.08b, C.17 |
| `athletes_profile.discipline_metrics` | `GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED` | L.7, L.09 |
| Registros anteriores a F3 | Se muestran, no se cuentan | Unitarias (históricos), L.3 |
| `public.genesis_discipline` (único escritor) | Elegibilidad Élite, ventana hoy/ayer, revisión, idempotencia | Suite F3, concurrencia, E2E |

---

## A. Base real y correspondencias con el mapa

**Base.** `develop` = `f2-closed` = `46f3fc9040f4f3bb7bd31eecdd94c7f3d3aec813` (la etiqueta anotada apunta a ese commit, árbol
limpio). El `main` local (`2eb55d3`) es una referencia antigua y `origin/main` (`b1d00ca`) no es el paquete servido por
Netlify; ninguno se tocó. La rama se creó desde `develop` en una copia de trabajo dedicada, sin `.env`, con el CLI enlazado a
`tmavvpogmyhecocmhrtz`. Otras copias, ramas y stashes intactos.

**Revisión antes de editar.** Catálogo en el estado `adjust` de F2 (las 4 migraciones de F2 registradas), historial 90.

**Laboratorio.** Docker `genesis-f3` (puertos 54500–54509), espejo **exacto** del catálogo de revisión. Hallazgo L.1: el
cargador del catálogo de referencia no aplicaba los `preparation_state` de F2 (P.45 de F2 fallaba solo en el laboratorio); se
corrigió el cargador, que ahora los aplica y compara con revisión (hash idéntico).

**Línea base** (antes de editar, Docker): verify 89 unitarias; F0 117/117, F1 30/30, F2 107/107, fotos 13/13. Las E2E alojadas
F2 41/41, F1 32/32 y alta 27/27 estaban verdes sobre el mismo commit y catálogo; se repitieron como regresión con F3.

**Correspondencias** con `GENESIS_MASTER_ROADMAP_2026_11.md`:

| Mapa histórico | Qué aporta F3 |
|---|---|
| F6.1 Agua, sueño, pasos, entrenamiento, dificultades y registro diario | Registro por ítem, vacío = sin dato, nota del día, autorreporte de entrenamiento solo sin sesión |
| F6.2 Comidas previstas, cumplimiento declarado, evidencia, trazabilidad y sincronización | Previsto por fecha con el resolutor de F2, estados canónicos, foto opcional, versión e identidad, idempotencia y conflictos |
| F6.3 … rachas e insignias | Revisadas: no hay rachas; `FENIX_12W` premia antigüedad (84 días), sin efectos indeseados. Sin cambios |
| F6.5 Coach visualiza datos, alertas y detalle real; pruebas de permisos | Panel Élite: semana, detalle del día con fuentes, faltantes, detalle técnico y calendario; permisos en servidor |
| F3.4 (ES/EN, móvil) y F10.3 (validación de Disciplina) | Textos ES/EN, móvil y escritorio, E2E con 7 perfiles |

**Fuera de alcance, a propósito:** bandeja F4, fatiga F5, Mi ruta F6, banderas de Trainer Pro V2 e invitaciones (ausentes en el
paquete probado), purgas, servicios de pago o de IA, wearables simulados.

## B. Contratos de planificación, estados, fuentes y métricas

### B.1 Previsto, ejecutado registrado y declarado

| Capa | Fuente | Cómo se muestra |
|---|---|---|
| PREVISTO | Contexto capturado por el servidor (tipo de día + resolutor nutricional de F2) | «Lo previsto»: tipo de día y su fuente, comidas de la versión vigente y su variante |
| EJECUTADO REGISTRADO | `athlete_training_sessions` (Trainer Pro), por `local_date` registrada | Sesión con su detalle; enlace a Trainer Pro / pestaña Entreno. Es un registro del atleta, no una medición |
| DECLARADO | `daily_logs.habits_data` (schema 5): comidas, entrenamiento sin sesión, hábitos, nota, comidas fuera del plan | Respuestas del atleta, con revisión y hora del servidor |
| EVIDENCIA VISUAL | Foto opcional en Storage privado | Contexto; nunca condición ni prueba de ingesta o gramos |

Cada dato conserva fuente, fecha local, zona, instante del servidor y referencia original cuando existen (versión, comida,
contexto, sesión, calendario).

### B.2 Planificación y tipo de día

- **No hay calendario de entrenamiento por fecha** en la base anterior (`routine_day` es índice de rutina). F3 añade el mínimo:
  patrón semanal entreno/descanso que define el **coach Élite asignado**, con fecha de inicio **hoy o futura** (nunca
  retroactivo), zona, autor y traza (solo se añaden filas). No se infiere de la rutina ni de «día 1».
- Sin patrón para ese día: **planificación desconocida** (sin descanso ni incumplimiento inventados).
- El atleta puede **declarar** el tipo de día solo cuando el calendario no lo define, para leer una variante nutricional; queda
  marcado `ATHLETE_DECLARED` y **no crea planificación de entrenamiento**. Una sesión registrada nunca cambia el tipo de día.

### B.3 Resolución nutricional (reutiliza el resolutor de F2)

`private.genesis_discipline_nutrition_today` llama a `private.genesis_nutrition_read_weekly` (que usa el resolutor único y la cola
de F2: aprobada ≠ seleccionada ≠ vigente; una versión futura no rige hoy):

| Situación | Resultado |
|---|---|
| Tipo conocido | Variante `TRAINING_DAY`/`REST_DAY`; si no existe, `EVERY_DAY` (precedencia de F2, sin mezclar) → `VARIANT` o `EVERY_DAY_FALLBACK` |
| Tipo desconocido, sin variantes ese día | `EVERY_DAY` genérico |
| Tipo desconocido, con variantes | `DAY_TYPE_REQUIRED`: se pide el dato; nunca comidas vacías como descanso |
| Sin comidas ese día con el tipo resuelto | `NO_MEALS` (ausencia conocida) |
| Sin programa con nutrición | `NOT_APPLICABLE` (elegibilidad, fuera de métricas) |
| Programa sin plan vigente | `NO_PLAN` / estados de F2 |
| Fecha del plan ≠ fecha local del día | `ZONE_DATE_MISMATCH` (desconocido) |
| Error de lectura | `READ_FAILED`: visible, no se guarda ni se usa como fallback |

### B.4 Contexto previsto y cambios de plan durante el día

- `private.discipline_day_contexts` guarda lo previsto del **día abierto** (versión, comidas, variante, fuente, tipo de día) cuando
  lo leen el atleta, el coach o el Super Admin, y solo si cambió. El pasado nunca se reconstruye con el plan de hoy.
- Si el plan cambia el mismo día, cuenta la **última** prescripción del día; las declaraciones de la versión o variante anterior
  se conservan con su versión, se muestran aparte («superadas») y **no** suman al denominador ni se remapean por posición.

### B.5 Estados canónicos e indicadores

Identificadores persistidos `REALIZADO`, `PARCIAL`, `NO_REALIZADO`, `SIN_REGISTRAR`, `NO_PROGRAMADO`; etiquetas ES/EN solo al
pintar. Ninguna respuesta empieza marcada; `NO_REALIZADO` exige declaración; `NO_PROGRAMADO` exige ausencia conocida.
Indicadores aparte: **contexto desconocido** y **detalle de ejecución insuficiente**.

**Sesiones de Trainer Pro** (lector existente `buildSessionReport`, V1 y V2, sin activar la escritura V2):

| Detalle | Clasificación |
|---|---|
| Sin detalle / formato desconocido | Sin clasificar + detalle insuficiente: «Sesión registrada; ejecución detallada no disponible» |
| Todas las series prescritas `COMPLETED` | `REALIZADO` |
| Todas explícitas, alguna `SKIPPED` | `PARCIAL` (todas omitidas: `NO_REALIZADO`) |
| Series sin dato | No son omitidas: sin clasificar, salvo que conste una omisión explícita junto a series completadas (`PARCIAL`) |

`completed_at` no implica sesión completa; carga ausente ≠ 0. Varias sesiones: identidades conservadas, sin deduplicar.
Con sesión registrada no se pide ni se acepta otra declaración (`GENESIS_DISCIPLINE_TRAINING_SESSION_RECORDED`); un
autorreporte anterior queda como histórico. Entrenar en descanso = actividad adicional, sin penalización.

**Históricos anteriores a F3:** se leen tal cual con procedencia `LEGACY`. Sus comidas (YES/PARTIAL/NO/PENDING) y el
«entrenamiento YES» antiguo (pudo ser el valor preseleccionado) se muestran como declaraciones de su época y **no entran en
métricas** (F3.1, sección 0: antes de F3 el registro diario se podía escribir directamente, así que no son verificables). Las 5
comidas fijas sin versión no inventan denominador. No se convierte nada en masa; los días con registros antiguos se cuentan aparte.

### B.6 Métricas

Por ámbito (nutrición, entrenamiento; hábitos solo con objetivos, que hoy no existen):

- previstos = REALIZADO + PARCIAL + NO_REALIZADO + SIN_REGISTRAR (+ registrados sin clasificar por falta de detalle);
- registrados = REALIZADO + PARCIAL + NO_REALIZADO (+ registrados sin clasificar);
- realizados completos = REALIZADO; PARCIAL cuenta en cobertura, nunca como 0,5.

Ejemplo del contrato: «3 de 4 reportadas realizadas; 4 de 5 con registro». Con parciales: «2 realizadas, 1 parcial y 1 no
realizada; 4 de 5 con registro». Sin detalle: «1 realizada y 1 registrada sin detalle; 2 de 3 con registro». Denominador 0:
«No aplica». Semana: suma de numeradores y denominadores (nunca media de porcentajes), cerrados y día abierto por separado,
futuros fuera y días sin planificación conocida contados aparte. Sin puntuación global. `compliance_score` sigue nulo.

**Hábitos:** vacío = `null` (nunca 0); un valor es un dato, no un objetivo cumplido. Fatiga no se incorporó (F5).

### B.7 Fecha, zona, idempotencia y concurrencia

- **Zona operativa** (servidor): la del registro del día (nunca cambia después) → la del plan (contrato de F2) → la del
  calendario → la del último registro F3 → la del dispositivo enviada de forma explícita. Escribible: hoy y ayer en esa zona.
- **Idempotencia:** `request_id` único por intención (`private.discipline_day_events`); el reintento usa el mismo y el servidor
  lo devuelve como `replayed`. Un segundo cambio legítimo lleva otro `request_id` y la revisión correcta.
- **Concurrencia:** revisión por ítem validada en servidor con bloqueo del día; edición obsoleta → `GENESIS_DISCIPLINE_CONFLICT`
  visible con «Recargar»; ítems distintos no chocan; la respuesta tardía no sustituye un estado más nuevo (revisión del día).
- **Fotos:** compresión de F1; ruta determinista por intento (un reintento no duplica); validación de pertenencia y existencia;
  limpieza solo del objeto propio, reciente (< 24 h) y no referenciado de una subida fallida. Ninguna purga.

### B.8 Permisos (servidor)

| Acción | Atleta Élite dueño | Coach Élite asignado | Super Admin | Coach Ignición/Evolución/ajeno | Atleta no Élite / otro atleta |
|---|---|---|---|---|---|
| READ / RANGE | Sí | Sí | Sí (contrato vigente, solo lectura) | Rechazado | Rechazado (`NOT_ELIGIBLE` / `ACCESS_DENIED`) |
| Declarar (comidas, entrenamiento, hábitos, tipo de día) | Sí | No | No | No | No |
| Calendario | No | Sí | No | No | No |

Women's: Disciplina no lee sus tablas ni devuelve sus datos (comprobado en la E2E y en las definiciones de las funciones).

## C. Cambios y migración

| Capa | Archivos |
|---|---|
| Servidor | `supabase/migrations/20261202161645_genesis_f3_discipline_today.sql` y `20261202181702_genesis_f3_discipline_legacy_write_closure.sql` (F3.1), con sus reversiones |
| Dominio puro | `src/utils/disciplineToday.js` (nuevo); se retira `src/utils/disciplineMeals.js` (relleno de 5 comidas) |
| Servicio | `src/services/disciplineService.js` (nuevo), `athleteMonitoringService.js` (lectura de telemetría aparte), `exportService.js` (registros F3) |
| Interfaz | `src/pages/MonitoreoDisciplina.jsx` (vista «Hoy»), `src/components/CoachMonitoringPanel.jsx` (seguimiento Élite), `ClientProfile.jsx` (enlace a Entreno), catálogo ES/EN |
| Pruebas | `supabase/tests/f3/10_discipline_today.sql`, `tests/unit/discipline-today.test.mjs`, verificaciones actualizadas, `scripts/lab/f3-*.mjs`, `tools/review/f3-hosted-e2e.mjs` |

**Migración `20261202161645_genesis_f3_discipline_today`** (sha256 del blob `36af4787…86dddd5`, 60 569 bytes; reversión
`98b3d42e…2b7eff`, 4 860 bytes). Reutiliza `daily_logs` (schema 5) y el resolutor de F2; no edita migraciones instaladas.

- 3 tablas privadas sin acceso directo: calendario, contexto previsto, eventos/idempotencia (RLS activada, `revoke all`).
- RPC `public.genesis_discipline(acción, atleta, fecha, datos)` `SECURITY DEFINER` + 15 auxiliares privados.
- Guarda `trg_genesis_discipline_guard_record` en `daily_logs`: en `20261202161645` protegía los registros F3; con F3.1 es
  estricta (toda alta o modificación exige el RPC de F3).
- Política `storage_athlete_evidence_delete_unreferenced_meal` (DELETE estrecho de fotos temporales propias).
- **Preflight** (prerrequisitos F0/F2, ya aplicada) y **comprobación final** (datos de `daily_logs`, archivo de Disciplina,
  sesiones y objetos de Storage idénticos; filas F3 sin cambios; privilegios, guarda y política presentes).

**Migración `20261202181702_genesis_f3_discipline_legacy_write_closure` (F3.1)** (sha256 del blob `ddb23caa…`): retira el RPC
antiguo (misma firma), INSERT/UPDATE directos de `daily_logs` y la escritura de `discipline_metrics`, y hace estricta la guarda
(sección 0). Reversión literal de las definiciones previas (`supabase/rollbacks/20261202181702_….revert.sql`).
`src/utils/disciplineExport.js` (nuevo) concentra las filas del Excel para poder comprobarlas en las pruebas.

## D. Evidencia de pruebas y concurrencia

| Prueba | Entorno | Resultado |
|---|---|---|
| `npm run verify` | Local | exit 0 · **103 unitarias** (dominio F3 14 nuevas; caracterización de comidas actualizada al contrato F3) |
| `git diff --check` | Local | Limpio |
| Suite F3 de integración (permisos, previsto, variantes, declaraciones, idempotencia, conflictos, fotos, hábitos, entrenamiento, cambio de plan, cola F2, históricos, compatibilidad, cambio de coach y elegibilidad, zona/medianoche/DST, rango, privilegios) | Docker; revisión con la migración antepuesta (revertido) y sobre la instalación | **62/62** en los tres (primer cierre) |
| Suites F3 con F3.1 (integración + camino antiguo, `20_legacy_paths.sql`) | Docker; revisión con F3.1 antepuesta (revertido) y sobre la instalación | **74/74** en los tres (62 + 12) |
| Verificación adversarial con sesiones reales (`f3-legacy-paths.mjs`) | Docker y revisión | Antes de F3.1: 2/9 en ambos (bypass); después: **9/9** (`f3l033d10`, `f3laa73d0`) |
| Ciclo aplicar → revertir → reaplicar | Docker | **17/17**: F3 exacta sin datos (huella base), conserva y reutiliza con datos; F3.1 aplica con datos, revierte a la huella exacta de F3 y reaplica igual; guardas idempotentes; limpieza |
| Concurrencia con sesiones psql reales | Docker | **14/14**: conflicto entre dispositivos, doble clic, ítems distintos, petición retrasada, caminos antiguos frente a F3 en curso (rechazados al momento con F3.1), lecturas simultáneas, 10 rondas de carrera |
| Regresión F0 / F1 / F2 / fotos | Docker con F3 y con F3.1; revisión con cada migración antepuesta y sobre la instalación | **117/117 · 30/30 · 107/107 · 13/13** en todos (con F3.1, F0 y F2 comprueban el contrato vigente; sin F3.1, las aserciones originales) |
| E2E F3 (servicios reales) | Docker `f3fe3971`; revisión `f324318f` y `f3dde24f` (primer cierre); con F3.1: Docker `f3f88f7a` y revisión `f323c768` | **24/24** en todas |
| Regresión E2E alojada F2 / F1 / alta | Revisión: primer cierre y con F3.1 | **41/41**, **32/32** y **27/27** (`f2fac498`, `f126d127`, `altdc6956`); con F3.1: **41/41** (`f2ed14c7`, X.10 por la vía F3), **32/32** (`f1f95c90`) y **27/27** (`alt78e190`) |

**E2E F3 en revisión** (Chromium, compuertas ausentes, 0 peticiones a producción, sin errores de página): plan semanal F2 con
variantes aprobado y seleccionado por el coach con sus RPC (S0); calendario definido por el coach en la interfaz, EN (P.1); atleta
móvil ES con la variante de entreno y nada preseleccionado (P.2); comida declarada sin foto (P.3); descanso explícito con su
variante (P.4); sesión real parcial (1 de 3 series) sin repetir la pregunta y sesión sin detalle en descanso como actividad
adicional (P.5, P.5b); conflicto desde otra sesión y recuperación (P.6); foto opcional que no cambia estado ni métricas (P.7);
corte de red y reintento sin duplicar (P.8); foto huérfana de una subida fallida limpiada (P.9); comida fuera del plan y hábitos
con vacíos (P.10); cambio de versión en el día sin inflar el denominador (P.11); histórico del coach con versión, fuente y detalle
técnico (P.12); día sin interacción (P.13); acceso cruzado y elegibilidad en servidor (P.14); privacidad de Women's (P.15);
7 perfiles × 4 apps en escritorio y móvil (G); limpieza (Z). Evidencias redactadas: `docs/audits/f3-hosted-e2e-2026-12-02.json` y `f3-hosted-e2e-f31-2026-12-02.json`, `docs/audits/f3-lab-review-evidence-2026-12-02.json`, la verificación adversarial antes y después de F3.1 (`docs/audits/f3-legacy-paths-*.json`) y las regresiones `docs/audits/*-f3-*.json` y `*-f31-*.json`.

### D.3 Hallazgos corregidos dentro de F3

1. **L.1** fixture del catálogo del laboratorio (A).
2. **Defectos de la base** (corregidos por el contrato F3): entrenamiento preseleccionado en «Completado»; hábitos obligatorios;
   sobrescritura del día completo sin revisión; borrado de declaraciones al cambiar el plan; `EVERY_DAY` forzado con caída a 5
   comidas inventadas; duplicados de fotos al reintentar; guardado de medianoche en el día siguiente; servidor sin comprobar la
   elegibilidad del atleta.
3. En las propias pruebas: limpieza en cascada dependiente del orden (concurrencia) y selectores de la E2E; corregidos sin
   rebajar comprobaciones.
4. **Regresión F1 (corrida `f1e579c8`, 26 PASS y error fatal en F.2):** la nueva pantalla movía el «Foto Informe para Coach» al
   final y la prueba de F1 depende de su posición original (arriba). Se restauró la posición de la pantalla existente, sin
   tocar la prueba: F1 32/32 (`f126d127`) y E2E F3 24/24 con el paquete final (`f3dde24f`). La corrida fallida limpió todo (Z).

## E. Instalación y registro persistente en revisión

`scripts/lab/f3-staging-install.mjs`, mismo procedimiento que F1/F2 (`apply_migration` del conector no se usó):

1. Estado previo de revisión = `adjust` (huella `166|82|39|46|85877dd9…|…|75de4aa5…`), historial 90.
2. Instantánea de datos (49 tablas, 157 filas).
3. Ensayo revertido en revisión con la migración antepuesta: F3 62/62, F2 107/107, F1 30/30, F0 117/117.
4. Ensayo de aplicación revertido: huella dentro de la transacción **idéntica** a la de Docker.
5. Aplicación del blob de Git (sha256 `36af4787…`): huella final
   `183|82|40|49|8c3fc92b…|e0995e2c…|875d159b…|7f9fb3ee…|499f64bd…|61ca3ce2…` = estado F3 probado.
6. Ensayo del registro y registro de **una fila** `20261202161645 · genesis_f3_discipline_today` (1 sentencia, sha256
   verificado): historial **90 → 91**.
7. Aceptación sobre la instalación persistente: suites, E2E F3 y regresiones (D).
8. **F3.1** (`20261202181702`, revisión de cierre): instantánea previa (52 tablas, 157 filas); verificación adversarial previa en
   revisión (2/9, bypass); ensayo revertido con F3.1 antepuesta (F3 74/74, F2 107/107, F1 30/30, F0 117/117); ensayo de
   aplicación con huella idéntica a Docker; aplicación del blob (sha256 `ddb23caa…`) con catálogo `183|82|40|49|4dc25577…|…|61ca3ce2…`
   = estado F3.1 probado; ensayo y registro de **una fila**: historial **91 → 92**; datos **52/52** idénticos.

## F. Conservación de datos y limpieza

- **Datos de revisión:** 49/52 tablas idénticas tras instalar y otra vez al final de todas las corridas (incluidos `auth.users` y `storage.objects`); las 3 diferencias son las tablas nuevas de F3, vacías. 0 cuentas QA y 0 filas de F3 al terminar. La
  migración comprueba que `daily_logs`, el archivo de Disciplina, las sesiones y los objetos de Storage no cambian.
- **F3.1:** 52/52 tablas idénticas antes y después de instalarla (no cambia datos; su preflight confirma 0 registros con forma F3
  anómala).
- **Históricos:** no se convierten ni se rellenan; el registro antiguo de revisión (1, sin `schema_version`) sigue intacto.
- **Corridas:** cuentas `qa-f3-*` y `f0-*`; limpieza en `finally` de cuentas, diarios, avisos, fotos en Storage y filas privadas
  de F3 (cascada por atleta); comprobación final 0 en todas (Z). Las suites SQL se revierten siempre y comprueban 0 cuentas.
- **Docker:** el ciclo y la concurrencia dejan 0 filas de prueba; el laboratorio queda con F3 aplicada.
- No se borraron fixtures ajenos ni se tocaron otras copias de trabajo (solo se copiaron, en local y fuera de Git, las fotos de
  prueba de F1 y `playwright-core` desde `genesis-f2`).

## G. Limitaciones (incluido el tratamiento de históricos)

1. **Días pasados sin contexto capturado:** si nadie abrió el día, lo previsto de nutrición queda desconocido (no se reconstruye
   con el plan de hoy); el entrenamiento sí se resuelve con el calendario (solo se añaden filas y nunca es retroactivo).
2. **Calendario mínimo:** patrón semanal entreno/descanso; sin excepciones por fecha ni asignación de día de rutina.
3. **Tipo de día declarado:** solo para leer una variante nutricional; no crea planificación de entrenamiento.
4. **Ventana de escritura:** hoy y ayer en la zona del día; los días anteriores son de solo lectura.
5. **Declaraciones superadas** (otra versión o variante del día): se conservan y se muestran, pero no se editan ni cuentan.
6. **Métricas calculadas en el cliente** con el dominio puro a partir de los hechos del servidor; no hay puntuación persistida.
7. **Camino antiguo retirado (F3.1):** un cliente anterior a F3 que intente guardar Disciplina recibe un error claro
   (`GENESIS_DISCIPLINE_LEGACY_WRITE_RETIRED`) en vez de escribir. Los registros anteriores a F3 se muestran y no se cuentan. El
   mantenimiento del registro diario exige la marca explícita del RPC de F3 (documentada en la migración).
8. **Fotos:** la limpieza solo alcanza subidas propias fallidas de menos de 24 h; un objeto abandonado más antiguo permanece
   (retención acordada, sin purgas nuevas).
9. **Hábitos sin objetivos definidos:** no hay adherencia de hábitos; fatiga no incluida (F5).
10. **Navegadores:** E2E en Chromium (escritorio y móvil emulado); sin Safari ni dispositivos físicos.
11. **Datos de revisión:** con un solo registro histórico y 2 sesiones previas, la lectura de históricos reales se validó con
    fixtures sintéticos (suite y unitarias).

## H. Reversión y publicación futura

**Reversión en revisión** (orden inverso; primero retirar la interfaz):

| Paso | Acción |
|---|---|
| Interfaz | No integrar la rama, o `git revert` del merge |
| Servidor F3.1 (primero) | `supabase/rollbacks/20261202181702_genesis_f3_discipline_legacy_write_closure.revert.sql` y `delete … where version = '20261202181702'`. Exacta (ciclo C.14), pero **reabre el camino antiguo**: solo como emergencia temporal |
| Servidor F3 | `supabase/rollbacks/20261202161645_genesis_f3_discipline_today.revert.sql` y `delete from supabase_migrations.schema_migrations where version = '20261202161645'` |

- **Sin datos de F3:** exacta (huella base idéntica; ciclo C.4).
- **Con datos:** conserva calendario, contexto, eventos y registros schema 5 (C.7–C.9); reaplicar los reutiliza.
- **Corregir hacia delante** en vez de revertir cuando haya atletas registrando en F3, calendarios definidos o el problema esté
  en el dominio o la interfaz (sin la guarda, el RPC anterior podría sobrescribir días F3).

**Publicación en producción** (no autorizada; requiere «APROBADO PARA PUBLICAR»):
1. **Orden:** producción tiene hoy F0 y la corrección del alta (79); F1 y F2 deben publicarse antes (el preflight de F3 exige
   objetos de F2). Servidor antes que interfaz, con F3 y F3.1 en la misma ventana y la interfaz de F3 publicada en esa misma
   ventana: con F3.1 la pantalla anterior de Disciplina ya no puede guardar (recibe el error de retirada).
2. Plan propio como F0/F1/F2: preflight, respaldo, ensayo sobre copia restaurada, huellas de producción y registro verificado.
3. Revisar antes los `daily_logs` de producción (registros antiguos, sin `schema_version`) y los atletas Élite con Disciplina.
4. Confirmar que las compuertas siguen ausentes.

## I. Commits y próximo paso local

| Commit | Contenido |
|---|---|
| `e24667e` F3.0 | Inventario, contrato, laboratorio `genesis-f3`, línea base y corrección del cargador del catálogo (L.1) |
| `389d737` F3.A | Migración, reversión, suite SQL, dominio puro y unitarias |
| `f148144` F3.B | Ciclo de migración y concurrencia real |
| `62d7bdb` F3.C | Cliente: vista «Hoy», panel del coach, servicio, ES/EN, exportación y E2E |
| `c15e62a` F3.D0 | Instalador de revisión |
| `88f2b69` F3 | Primer cierre en revisión (reabierto por la verificación adversarial) |
| `a3cfdfa` F3.E | F3.1: migración de cierre del camino antiguo, suites y regresiones al contrato vigente, verificación adversarial, dominio |
| (cierre) | Instalación y registro de F3.1 en revisión, aceptación, informe y evidencias |

**Próximo paso:** cumplido. Cierre aceptado e integrado en `develop` (`3a22065`, etiqueta `f3-closed`); F4 parte de esa base.

**Decisiones cerradas en la aceptación:** la ventana de escritura de hoy y ayer queda confirmada; la retirada de los permisos
directos de `daily_logs` se hizo en F3.1.

**Pendientes conservados** (fuera de F3): excepciones por fecha en el calendario y objetivos de hábitos; validación en Safari y
dispositivos físicos; si el tipo de día declarado por el atleta debe contar como planificación; publicación coordinada (F1 y F2
antes; F3, F3.1 y su interfaz en la misma ventana); los registros anteriores a F3 se muestran y no entran en las métricas.

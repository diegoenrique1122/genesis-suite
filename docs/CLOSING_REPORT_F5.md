# Reporte de cierre · F5 del lote de actualización: Trainer Pro auditado, volumen y tendencias, alertas en «Hoy»

Fecha: 5 de diciembre de 2026 (UTC) · Rama `feat/fase-5-trainerpro-fatigue` (local, sin publicar) · Copia de trabajo
`C:\Users\diego\genesis-f5`

> **Numeración.** Esta F5 es la del lote de actualización de diciembre de 2026 (puerta en la sección 14 de
> `docs/audits/evaluation-continuity-2026-12-04.md`), no la F5 histórica del mapa («Arquitecto y nutrición»). En el mapa
> corresponde sobre todo a **F4.3–F4.4** (ejecución, historial y fidelidad), **F8.3/F8.7** (informe y progresión) y **F6.5** (el
> coach ve alertas reales). Se ejecutó según la «ADENDA OBLIGATORIA · CORRECCIONES Y CONTRATO DE CIERRE F5»; el prompt F5
> original no llegó a la sesión, así que las interpretaciones se marcan como corregibles.

## Estado: F5 NO CERRADA · funcionalidad completa y aceptada en revisión; bloqueo exacto: rendimiento alojado de «Hoy» al límite del criterio

Separación pedida por la adenda:

| | Qué |
|---|---|
| **Implementado** | Contrato de ejecución auditado (F5.1), volumen/e1RM/tendencias/referencias/contexto energético y tres categorías en la cola de F4 (F5.2), hechos derivados para el rendimiento (F5.2b), interfaz de Trainer Pro, Entreno, Historial y «Hoy» (F5.3), pruebas (F5.4) |
| **Aceptado en revisión** (`genesis-f5-review`) | SQL F5 111/111; regresiones F0 117, F1 30, F2 107, F3 74, F4 92, EVAL 125, D13 12; E2E alojada F5 40/40 (siete perfiles, puente real con Disciplina, sustituciones y omisiones reales, tarjetas reales); regresiones E2E alojadas 213/213 (F3 24, F4 23, EVAL 66, F1 32, F2 41, alta 27) |
| **Instalado en staging** (revisión) | `20261205010000`, `20261205020000` y `20261205030000`, instaladas tras ensayo y registradas con guardas; historial 97 → 100; catálogo `f53` idéntico al probado en Docker |
| **No publicado** | Nada en producción (`kfcprkjhlcimdfcxputm` no consultada ni modificada); sin push, PR, merge ni integración en `develop`; banderas de producción intactas (V2 e invitaciones apagadas) |
| **Limitaciones** | Rendimiento de la cola a 149 atletas en revisión (sección F, bloqueo exacto); resto en la sección G |

| Criterio de la adenda | Estado | Evidencia |
|---|---|---|
| Vía única de escritura, validación no debilitada | **Cumplido** | Misma RPC e implementación privada; v1/D4 idénticos byte a byte; F5 sin revisión rechaza claves nuevas (B, D) |
| V2 solo en una candidata identificada; prueba también con la bandera apagada | **Cumplido** | E2E con dos paquetes («V2 encendida» solo en la prueba y compuerta ausente) (D.5) |
| Auditoría completa por ejecución | **Cumplido** | Catálogo, versión, grupo, equipo, motivo, nota, autor y hora del servidor, revisión del contrato (B.1) |
| No comparables y sin ceros inventados | **Cumplido** | Personalizados, heredados y sustitutos a mano «no comparables»; RIR no registrado como categoría propia (B.2–B.4) |
| Tendencia A > B > C determinista; la sustitución interrumpe | **Cumplido** | B.4; suites I.* y E2E H.1 |
| Volumen solo de series ejecutadas, sin doble conteo, clasificación versionada, MV/MEV/MRV sin valores por defecto | **Cumplido** | B.2–B.3 |
| Contexto energético sin inferir consumo; el coach decide | **Cumplido** | B.5 |
| Disciplina, calendario y alertas reutilizan F3 y la cola de F4; sin push, correo ni mensajes automáticos | **Cumplido** | B.6; E2E D.1–D.2 y Q.1–Q.3 en revisión |
| Simetría de pantallas (Historial fuente común; Entreno resumen + enlace) | **Cumplido** | B.7; E2E E.8, H.1–H.5 |
| Pruebas sin aceptar regresiones; suite sin migración falla por la garantía ausente | **Cumplido** | D.2 |
| Rendimiento: media < 1 s y ninguna muestra > 2 s (105–149) | **Cumplido en Docker; no cumplido en revisión** (al límite: 149 atletas, 973 ms de servidor y 1 092 ms con la red; ninguna muestra > 2 s) | Sección F |
| Migraciones aditivas, reversión A/B, F0–F4, D13 y EVAL preservadas | **Cumplido** | C, D.3, E |
| Siete perfiles | **Cumplido** | D.6 |
| Informe, checkpoint, mapa, continuidad, evidencia y commit local | **Cumplido** | Este documento, `docs/F5_CHECKPOINT.md`, `docs/audits/f5-trainerpro/`, mapa y continuidad (I) |

**Por qué no se declara cerrada.** Lo funcional funciona de verdad en revisión, no en simulación:
- las sustituciones y omisiones auditadas se registraron desde el navegador por la RPC real;
- el puente con Disciplina muestra la sesión como parcial sin volver a preguntar, y el servidor rechaza la declaración manual;
- las tarjetas de «Hoy» se calcularon sobre sesiones reales y sus decisiones persisten.

El criterio de rendimiento se cumple en Docker de extremo a extremo, por HTTP. En revisión **no se cumple de forma estricta**, con estadísticas del planificador realistas:

| Atletas | Servidor (media) | Con el p95 del viaje de red | Muestras > 2 s |
|---|---|---|---|
| 149 | 973 ms | 1 092 ms | Ninguna |
| 105 | 879 ms | 1 000,3 ms | Ninguna |

A 149 atletas, F4 sola ya consume 776 ms de ese servidor y F5 añade unos 200 ms (cálculo de tarjetas, 214 ms). El bloqueo exacto, con todas las cifras y las opciones, está en la sección F.

Esto no se oculta bajo un porcentaje global. **Decisión de Diego:** aceptar el límite con estas cifras, o pedir antes de publicar una optimización de la cola de F4 (fuera del alcance de F5) o un tamaño de servidor medido.

## A. Base real

| | |
|---|---|
| Base | `origin/main` = `bbcd99e` (PR #7, EVAL publicada) + 2 commits de documentación (`0a8267d`, `3e7af76`). EVAL no se volvió a aplicar ni a publicar |
| Rama | `feat/fase-5-trainerpro-fatigue` desde `3e7af76`; sin upstream |
| Revisión | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): antes historial **97** (incluye PUSH-ST `20261204170000`) y catálogo EVAL.5; ahora historial **100** y catálogo `f53` |
| Laboratorio | Docker `genesis-f5` (54520–54529), espejo exacto del esquema de revisión; queda con F5.1, F5.2 y F5.2b |
| Producción | Historial 91; no se consultó ni se modificó |

**Diferencias con los números históricos:** el historial de revisión era 97 (no 93) porque incluye D13, PUSH-ST y EVAL;
producción tiene 91 porque PUSH-ST no se publicó. El catálogo versionado `f5-catalog-1` tiene **101 entradas en 13 grupos**
(generadas desde `src/data/coachExerciseCatalog.js`).

## B. Contrato

### B.1 Escritura auditada (F5.1)
Se amplía el formato 2 de D4 con la revisión opcional `contract_revision: "f5-execution-1"`; no hay otra vía de escritura. Con
la revisión, el servidor exige motivo al sustituir y al omitir series (`EQUIPMENT_UNAVAILABLE`, `PAIN_OR_DISCOMFORT`, `FATIGUE`,
`TIME`, `COACH_INSTRUCTION`, `OTHER`), admite nota ≤ 200 normalizada y un ejercicio del catálogo (que debe existir y coincidir
por nombre; no puede ser el propio prescrito), y añade él mismo grupo, equipo, versión de catálogo, `recorded_by_role` y
`recorded_at` (el cliente no puede enviarlos). Sin la revisión, v1 y v2 se validan y guardan exactamente como D4. La
sustitución solo afecta a esa ejecución: no cambia la rutina aprobada ni sesiones anteriores. Las sesiones siguen siendo
inmutables; **no** se añadió corrección, edición ni borrado.

### B.2 Volumen ejecutado
Solo series `COMPLETED` con repeticiones ≥ 1 (formato 1: series presentes). Categorías por serie **RIR 0–4**, **RIR 5**,
**RIR > 5** y **RIR no registrado** (un RIR mayor no significa más esfuerzo; son categorías de presentación). Una serie cuenta
una vez, en el grupo principal guardado en la sesión (prescrito: instantánea; sustituto: grupo del catálogo guardado; sin
identificador: «Sin clasificar»). Sin músculos secundarios ni cargas inventadas. Clasificación versionada
`f5-muscle-groups-1`. Semana lunes–domingo por `local_date`.

### B.3 Referencias MV / MEV / MRV
Configurables por el coach Evolución o Élite asignado, por grupo, para un atleta o por defecto del coach (prevalece la del
atleta); enteras 0–100 y coherentes. Sin referencia: «Sin referencia configurada»; **sin valores predeterminados**. Solo
inserción con revisión esperada (CONFLICT), idempotencia por `request_id` (`REQUEST_REUSED`), autor y fecha del servidor;
quitar es una revisión vacía.

### B.4 e1RM, comparabilidad y tendencia
e1RM Epley `kg × (1 + reps/30)` con carga > 0, 2–10 repeticiones y RIR entero 0–2; LB → kg con 0,45359237; redondeo a 0,1 kg.
Valor representativo: la serie elegible de mayor e1RM (empate: menor número de serie). Identidad comparable: `catalog_id` o
nombre exacto + grupo de una única entrada del catálogo. No comparables: personalizados y heredados sin identificador,
sustitutos escritos a mano, equipo distinto, datos fuera del dominio. **Tendencia de rendimiento a la baja**: tres
apariciones comparables consecutivas A > B > C (orden por fecha local, instante y sesión, descendente); una sustitución
interrumpe la serie del prescrito. Nunca se presenta como diagnóstico.

### B.5 Contexto energético
Objetivo vigente (F1). Déficit planificado = mantenimiento estimado de la propuesta F2 de la versión vigente − kcal de esa
versión, solo si ambos son válidos. Consumo real: **desconocido** (no se infiere de comidas marcadas). `FAT_LOSS` activa una
salvaguarda conservadora que se muestra como tal, no como déficit comprobado. Nada cambia automáticamente; el coach decide. El
dolor se muestra sin diagnóstico.

### B.6 Disciplina y alertas
Disciplina (F3) ya fija el día con la sesión de Trainer Pro y no vuelve a preguntar «¿entrenaste?» (el servidor rechaza la
declaración manual). Tres categorías nuevas en la cola de F4, solo para el coach asignado y activo: `PERFORMANCE_TREND` y
`VOLUME_REFERENCE` (Evolución y Élite) y `PAIN_SIGNAL` (todos los planes; sin la nota del atleta en la tarjeta). Una tarjeta por
evidencia (sello = evidencia); aplazar, descartar, pedir información y reabrir como en F4; reasignación: el coach nuevo
empieza en limpio; atleta desactivado o programa no activo: sin tarjetas; una sesión nueva cambia el sello y reabre. Sin
push, correo ni mensajes automáticos.

### B.7 Pantallas
Historial es la fuente común (volumen, patrones, referencias, tendencias, no comparables, dolor, método, Excel y PDF de las
mismas filas); Entreno muestra el resumen de la semana, tendencias, dolor de 14 días, contexto energético y el editor de
referencias con «Ver detalle en Historial»; «Hoy» muestra las tres categorías con «Revisar». ES/EN, estados de carga, vacío y
error; sin respaldo en el navegador (sin F5.2 en el servidor: «no disponible en este servidor»).

## C. Migraciones

| Versión | Qué | Tablas que toca |
|---|---|---|
| `20261205010000_genesis_f5_training_execution_audit` (F5.1) | Contrato de ejecución auditado | Crea `private.training_exercise_catalog` (referencia, sin acceso de clientes); redefine la implementación privada de la RPC; lee sesiones sin modificarlas |
| `20261205020000_genesis_f5_training_insights` (F5.2) | Lectura F5, referencias y tarjetas | Crea `private.training_volume_references` (solo inserción, sin acceso de clientes); amplía la restricción de categorías de `private.triage_decisions` (ninguna fila cambia); amplía las cuatro funciones de la cola de F4 con las mismas firmas |
| `20261205030000_genesis_f5_training_insights_facts` (F5.2b) | Rendimiento: hechos derivados al registrar la sesión | Crea `private.training_exercise_facts` y `private.training_exercise_occurrences` (derivadas, RLS, sin acceso de clientes ni de `service_role`, cascada desde la sesión) y las rellena; añade dos disparadores por sentencia a `public.athlete_training_sessions` (INSERT deriva; UPDATE administrativo rehace); redefine `private.genesis_training_insight_rows` con misma firma, permisos y salida |

Todas son aditivas, generadas por un constructor con `--check` a partir del texto exacto anterior, con preflight de la línea
base, aserciones internas (datos, permisos, salida idéntica en F5.2b) y reversión probada. **Nunca se editó una migración
instalada:** el rendimiento se corrigió con una migración nueva (F5.2b). La de F5.2 solo cambió su archivo de reversión (guarda
nueva que exige revertir antes F5.2b), y su ciclo se repitió (24/24).

## D. Evidencia de pruebas

Toda la evidencia está saneada, sin claves ni datos reales, en `docs/audits/f5-trainerpro/lab/` (Docker) y `docs/audits/f5-trainerpro/review/` (revisión). Ninguna expectativa se cambió para aceptar una regresión. Los fallos encontrados se corrigieron en el producto o en el arnés, y quedan descritos en `docs/F5_CHECKPOINT.md`.

### D.1 Docker (`genesis-f5`, espejo del esquema de revisión)

| Prueba | Resultado | Evidencia (`lab/`) |
|---|---|---|
| Suite 10 (contrato de ejecución) con F5.1 / sin F5.1 | 33/33 / 13/33 | `f5.1-suite-with-migration.json`, `f5.1-suite-without-migration.json` |
| Suites 10 + 20 con F5.2 / sin F5.2 | 91/91 / 41/91 | `f5.2-suites-with-migration.json`, `f5.2-suites-without-migration.json` |
| Suites 10 + 20 + 30 con F5.2b / sin F5.2b | 111/111 / 96/111 | `f5.2b-suites-with-migration.json`, `f5.2b-suites-without-migration.json` |
| Ciclos A/B de migración: F5.1 / F5.2 / F5.2b | 23/23 / 24/24 (repetido con la guarda nueva) / 22/22 | `f5.1-migration-cycle.json`, `f5.2-migration-cycle.json`, `f5.2b-migration-cycle.json` |
| Equivalencia de la optimización de F5.2 | Idéntica byte a byte (READ 13 573 filas, CARDS 538) | `f5.2-optimization-equivalence.json` |
| Equivalencia F5.2 frente a F5.2b (4 instantes, casos límite) | 656/656 salidas idénticas (157 atletas READ, 7 coaches CARDS; 57 752 filas) | `f5.2b-equivalence.json` |
| Regresiones F0 / F1 / F2 / F3 / F4 / EVAL / D13 | 117 / 30 / 107 / 74 / 92 / 125 / 12, iguales con y sin cada migración | `f5.2-regressions.json`, `f5.2b-regressions.json` |
| Concurrencia real (psql independientes con identidad JWT) | 23/23 | `f5.2b-concurrency.json` |
| Escala (105 y 149 atletas) | 13/13 | `f5.2b-scale.json` |
| E2E local en navegador | 40/40 | `f5.2b-e2e-local.json` |
| Unitarias y comprobaciones del cliente | `npm test` 175/175 (9 nuevas de F5), `verify-training-execution-audit` y `verify-trainer-pro-flag` OK, localización 1 299 mensajes, lint 0, build OK | commits `0cd4a21`, `81b7f9c` |

### D.2 Sin la migración, las suites fallan por la garantía ausente

- **Sin F5.1:** pasan las 13 comprobaciones de regresión (v1/D4, RLS, inmutabilidad). Fallan las 20 garantías F5, porque D4 rechaza la revisión del contrato con `PERFORMANCE_INVALID` y no existen ni el catálogo ni los parámetros.
- **Sin F5.2:** pasan F5.1 (33/33) y 8 comprobaciones que no dependen de F5.2. Fallan 50, por RPC, tabla o función inexistentes, por categorías desconocidas o porque la cola no tiene tarjetas F5.
- **Sin F5.2b:** las suites 10 y 20 pasan enteras, porque la lectura de F5.2 da la misma salida. En la suite 30 fallan 15 por la ausencia de hechos o de disparadores y pasan 5 de regresión.

### D.3 Ciclos de migración: escenarios A y B

- **A (sin datos F5)**, en cada migración:
  - aplicar, y comprobar que reaplicar se rechaza;
  - revertir con la huella **exacta** del estado anterior, y comprobar que revertir otra vez se rechaza;
  - comprobar que se rechazan las derivas de la línea base, la ausencia de la dependencia y la presencia de la migración siguiente;
  - reaplicar y obtener la misma huella.

  Ningún paso cambia datos.
- **B (con datos F5)**, en una transacción que se revierte:
  - Las sesiones se conservan byte a byte, también las auditadas, y los lectores de D4 las siguen leyendo.
  - F5.2 guarda referencias y decisiones en el archivo privado y las devuelve al reinstalar.
  - F5.2b retira lo derivado y lo vuelve a derivar, con la misma salida de la lectura y de la cola.
  - Sin F5.1, una sesión con la revisión F5 se rechaza de forma explícita.

### D.4 Revisión (`genesis-f5-review`)

| Prueba | Resultado | Evidencia (`review/`) |
|---|---|---|
| Suites F5 10 + 20 (con F5.1 + F5.2, catálogo `f52`) | 91/91 | `f5.5-suites-installed.json` |
| Suites F5 10 + 20 + 30 (con F5.2b, catálogo `f53`) | 111/111 | `f5.5-f53-suites-installed.json` |
| Regresiones SQL F0 / F1 / F2 / F3 / F4 / EVAL / D13 (`f52` y `f53`) | 117 / 30 / 107 / 74 / 92 / 125 / 12 en ambos estados | `f5.5-regressions.json`, `f5.5-f53-regressions.json` |
| E2E alojada F5 (`f52` / `f53`, con T.6b) | 39/39 / 40/40 | `f5.5-e2e-review.json`, `f5.5-f53-e2e-review.json` |
| Regresiones E2E alojadas con `f53` (una a una, nunca en paralelo) | F3 24/24, F4 23/23, EVAL 66/66, F1 32/32, F2 41/41, alta 27/27 = **213/213**; limpieza sin residuos en todas | `f5.5-f53-e2e-regressions.json` |
| Rendimiento alojado acotado | Sección F | `f5.5-f53-performance.json` |

En todas las E2E alojadas se cumplió:
- 0 peticiones a producción y 0 errores de página;
- cuentas `qa-*` y `f0-*` sintéticas, borradas en `finally`, con residuos comprobados (0).

### D.5 V2 solo en una candidata identificada, y prueba con la compuerta apagada

La E2E compila dos paquetes de esta rama:
1. La candidata «V2 encendida» (`VITE_TRAINER_PRO_V2_WRITE` solo en esa compilación), identificada por su commit y sin cambios locales en `src` (K0).
2. Un paquete sin compuerta.

Con el paquete sin compuerta:
- Trainer Pro no ofrece sustituir ni omitir y guarda en formato 1, sin revisión del contrato (T.9).
- La lectura del coach no depende de la compuerta (C.1).

Las banderas de producción no se tocaron.

### D.6 Siete perfiles

Estados: **APROBADO** = probado con resultado correcto; **NO APLICA** = el perfil no tiene esa capacidad (se comprueba que se rechaza, cuando procede); **NO PROBADO** = no se ejecutó.

| Perfil | Registrar ejecución | Lectura F5 (Entreno/Historial) | Referencias MV/MEV/MRV | Tarjetas F5 en «Hoy» | Disciplina |
|---|---|---|---|---|---|
| Super Admin | NO APLICA | APROBADO: lee (I.35, P.1) y entra a su panel (P.2) | NO APLICA: rechazado (I.50, P.1) | NO APLICA: sin cola (I.10) | NO APLICA |
| Coach Ignición | NO APLICA | APROBADO: solo lectura, sustituto a mano no comparable (C.2) | NO APLICA: `PLAN_REQUIRED` (I.48, P.1) | APROBADO: solo dolor (I.06); sin tendencia ni volumen (C.2) | NO APLICA |
| Coach Evolución | NO APLICA | APROBADO: lectura sin compuerta que cuenta la sesión v1 (C.1, I.05) | APROBADO: configura (I.34); editor ofrecido (C.1) | APROBADO: tendencia en libras convertidas y dolor (I.05) | NO APLICA |
| Coach Élite | NO APLICA | APROBADO (E.1–E.2, E.8, H.1–H.5, L.1) | APROBADO: guardar, incoherencia, UNCHANGED, CONFLICT entre sesiones, ámbito general y quitar (E.3–E.7, I.40–I.54) | APROBADO: una tarjeta por evidencia; «Revisar», descartar y aplazar persisten (Q.1–Q.3, I.01–I.15) | APROBADO: ve la sesión auditada (D.1) |
| Atleta Ignición | APROBADO: sustituto escrito a mano con motivo, no comparable (T.8) | NO APLICA: no lee el análisis del coach (I.37) | NO APLICA | NO APLICA | NO APLICA (Disciplina es Élite) |
| Atleta Evolución | APROBADO: paquete sin compuerta, formato 1 (T.9). Con V2: NO PROBADO en navegador (mismo contrato del servidor, probado con Élite e Ignición) | NO APLICA (I.37) | NO APLICA | NO APLICA | NO APLICA (Disciplina es Élite) |
| Atleta Élite | APROBADO: V2 con sustitución y omisión auditadas; sin motivo no se guarda nada; rutina aprobada intacta; hechos derivados (T.0–T.6b) | NO APLICA: `ACCESS_DENIED` (T.7) | NO APLICA | NO APLICA | APROBADO: parcial 7 de 8 sin volver a preguntar; declaración manual rechazada (D.1–D.2) |

Los identificadores son de `supabase/tests/f5/20_training_insights.sql` (I.*) y de `tools/review/f5-hosted-e2e.mjs` (el resto). Sus resultados están en las evidencias de D.4.

## E. Instalación y registro en revisión

Las instalaciones se hicieron con `scripts/lab/f5-staging-install.mjs` (`status | rehearse | apply <estado> [--execute] | register`), por la API de gestión del CLI enlazado a `tmavvpogmyhecocmhrtz`. Nunca se usó `apply_migration` del MCP ni SQL por PowerShell.

Comprobaciones antes de cada paso persistente:
- **Proyecto:** el enlace y el ref son los de revisión.
- **Texto de la migración:** es el blob de Git del commit, con su sha256.
- **Línea base:** huella exacta del estado previo probado en Docker; historial y última versión esperados, sin migraciones inesperadas.
- **Ensayo:** se ejecutó en una transacción revertida.
- **Datos:** instantánea por tabla antes y después.

| Paso | Resultado |
|---|---|
| Base | Historial **97** (última `20261204234500`, EVAL.5); catálogo EVAL.5 `213\|82\|41\|52\|220959a0…` |
| Ensayo F5.1 + F5.2 | Huellas `f51` y `f52` idénticas a Docker; 55 tablas previas sin cambios de filas ni contenido |
| Instalar y registrar `20261205010000` y `20261205020000` | Catálogo `f52`; historial 97 → **99**. De 57 tablas, 55 son idénticas; las 2 distintas son las nuevas (`training_exercise_catalog`, `training_volume_references`) |
| Aceptación con `f52` | Suites 91/91, regresiones iguales, E2E alojada 39/39. Rendimiento alojado no cumplido, por lo que se hizo F5.2b (sección F) |
| Estado previo a F5.2b | `status`: `f52`, historial 99, sin versiones posteriores inesperadas |
| Ensayo de F5.2b (apply sin `--execute`, transacción revertida) | Huella resultante idéntica a `f53` de Docker; instantánea de las 57 tablas previas sin cambios (la transacción termina con `F5_APPLY_DRY_RUN_OK`). Dentro de la transacción, la migración comprueba datos, permisos, relleno completo y **salida idéntica** de la lectura (todos los atletas con sesiones) y de las tarjetas (todos los coaches) |
| Instalar y registrar `20261205030000` | Catálogo **`f53`** = `221\|82\|44\|56\|a9c97a00…\|…\|b979a1f0…`; historial 99 → **100**; 1 sentencia registrada con el sha256 del blob |
| Estado final (`status`, 5 dic) | `f53`; versiones posteriores a EVAL.5: `20261205010000`, `20261205020000`, `20261205030000`; historial 100 |

**Tablas afectadas en revisión:**
- **Creadas:** `private.training_exercise_catalog`, `private.training_volume_references`, `private.training_exercise_facts` y `private.training_exercise_occurrences`. Los hechos se rellenaron con las 2 sesiones existentes, una de ellas sin detalle.
- **Disparadores nuevos:** dos en `public.athlete_training_sessions`, sin cambiar ninguna fila.
- **Restricción ampliada:** la de categorías de `private.triage_decisions`, sin cambiar ninguna fila.

Las cuentas QA anteriores no se tocaron. Las cuentas QA de F5 se borraron en `finally`, con residuo comprobado en 0.

## F. Rendimiento

**Criterio de la adenda:** con 105–149 atletas, la cola «Hoy» del coach (`genesis_coach_triage READ`, que incluye las tarjetas F5) tiene media < 1 s y ninguna muestra > 2 s.

**Conjunto de datos** (idéntico en Docker y revisión):
- un coach Élite con todos sus atletas en Trainer Pro detallado: 9 semanas × 4 sesiones × 6 ejercicios × 4 series;
- sustituciones con catálogo, omisiones por dolor y atletas en libras;
- 60 días de historial de F3, chat y propuestas;
- 13 referencias generales y 20 de atleta.

A 149 atletas son 5 364 sesiones y 128 736 series, con 719 tarjetas abiertas (F5: 49 de tendencia, 298 de volumen y 42 de dolor).

### F.1 Docker (`genesis-f5`, con F5.2b): cumplido

**Entorno:**
- Intel Core 7 150U, 12 hilos, 15,7 GiB, Windows 11, Docker 29.8.2 y PostgreSQL 17.6.
- La máquina virtual de Docker (7,6 GiB) la comparten otros cinco laboratorios.
- Medidas por HTTP real a PostgREST con la sesión del coach: 20 lecturas tras 3 de calentamiento.
- Frío = reinicio del contenedor de la base; 4 clientes × 10 peticiones; tiempo agotado a los 10 s.

| Atletas | Cola HTTP secuencial | Frío | 4 clientes × 10 | Lectura F5 de un atleta | Errores / tiempos agotados |
|---|---|---|---|---|---|
| 105 | p50 614 · p95 729 · máx 735 · media 630 ms | 790 ms | p50 1 213 · p95 1 396 · máx 1 436 ms | media 18 · máx 35 ms | 0 / 0 |
| 149 | p50 606 · p95 790 · máx 822 · media 625 ms | 637 ms | p50 1 140 · p95 1 296 · máx 1 314 ms | media 19 · máx 34 ms | 0 / 0 |

Antes de F5.2b, la media a 149 atletas era de 914 ms, cerca del límite. La concurrencia se informa, pero no forma parte del criterio.

### F.2 Revisión (`genesis-f5-review`): no cumplido, al límite

**Entorno:**
- PostgreSQL 17.12, JIT apagado, `shared_buffers` 224 MB, `effective_cache_size` 384 MB, `max_connections` 60 y 2 trabajadores paralelos. Son parámetros de una instancia pequeña; el tamaño exacto no se puede consultar por SQL.
- Una suma fija de 3 millones de enteros tarda 615–774 ms en revisión y 292–433 ms en Docker.

**Método:**
- Una transacción que siempre se revierte por cada llamada a la API de gestión, con un límite de unos 100 s por llamada.
- Siembra `f0-f5stscale-*` / `f0-f5prof-*` y tiempo de servidor con la sesión `authenticated` real del coach: 10 medidas tras 2 de calentamiento, más la primera llamada.
- El viaje de red se mide aparte con una petición mínima (401) y su p95 se suma.
- No hay frío ni concurrencia: una transacción usa una sola conexión.
- En cada corrida se comprobó residuo 0 y catálogo `f53` sin cambios.

**Estadísticas del planificador.** Los datos sembrados dentro de la transacción no tienen estadísticas: el planificador usa las del proyecto, que tiene 2 sesiones y 8 hechos. Por eso se mide de dos maneras:
- Con `ANALYZE` de las tablas sembradas tras la siembra (`F5_STAGING_ANALYZE=all`). Es la condición realista: con datos reales actúa el autoanalyze, y la migración F5.2b analiza tras el relleno. De las sesiones solo se analizan las columnas que no son jsonb, porque analizar el jsonb tarda unos 80 s en este servidor.
- Sin `ANALYZE`, como cota pesimista.

| Medida (revisión, F5.2b) | 105 atletas | 149 atletas |
|---|---|---|
| **Estadísticas realistas:** cola, servidor | media **879** · p95 888 · máx 888 ms; primera 1 062 ms | media **973** · p95 982 · máx 982 ms; primera 1 231 ms |
| **Estadísticas realistas:** con el p95 de red (121 / 119 ms) | media **1 000,3 ms** ✗ · máx 1 183 ms ✓ | media **1 092 ms** ✗ · máx 1 350 ms ✓ |
| Estadísticas realistas: recorrido completo de la cola (29 páginas) | — | p50 978 · p95 1 047 · máx 1 105 · media 985 ms; 0 errores |
| Estadísticas realistas: lectura F5 de un atleta | media 12 ms | media 11 ms |
| Estadísticas obsoletas (cota pesimista): cola | media 1 262 · máx 1 276 ms; primera 3 476 ms | media 1 737 · máx 1 809 ms; primera 4 299 ms |
| Estadísticas obsoletas: recorrido completo de la cola | — | p50 1 785 · p95 5 397 · máx 5 621 ms |
| Antes de F5.2b (F5.1 + F5.2, estadísticas obsoletas) | media 1 557 · máx 1 588 ms; primera 2 230 ms | media 2 214 · máx 2 448 ms; primera 2 150 ms |

**Desglose a 149 atletas.** Perfil en la misma transacción: 5 medidas tras 1 de calentamiento. Para la fila de F4 sola se revierten F5.2b y F5.2 dentro de la transacción.

| Fase | Estadísticas realistas: cola · tarjetas F5 | Estadísticas obsoletas: cola · tarjetas F5 |
|---|---|---|
| F5.2b (hechos) | 1 003 · 214 ms | 1 881 · 772 ms |
| F5.2 (sin hechos) | — | 2 268 · 1 459 ms |
| **F4 sola** | **776 ms** (330 abiertas) | 890 ms |

### F.3 Bloqueo exacto

En revisión, la cola «Hoy» a 149 atletas, con F5.2b y estadísticas realistas, cuesta **973 ms de servidor**:
- **F4 sola: 776 ms.** Es la cobertura de Disciplina por atleta Élite y el resto de colas de F4, y no se modifica en F5.
- **F5: unos 200 ms** (cálculo de tarjetas 214 ms).

Con el viaje de red, la media es **1 092 ms a 149** y **1 000,3 ms a 105**, así que el criterio estricto de media < 1 s **no se cumple en revisión**. Ninguna muestra supera 2 s.

En Docker se cumple con margen. La diferencia es de servidor: la CPU de revisión es unas 2 veces más lenta en esta prueba y la instancia es pequeña.

F5.2b redujo la parte de F5 de unos 1,1 s a unos 0,2 s sin cambiar ninguna salida (equivalencia 656/656). Con el presupuesto que deja F4 en ese servidor, F5 no tiene margen suficiente por sí sola.

**Opciones (decide Diego):**
1. **Aceptar el límite** con estas cifras. Antes de publicar, medir sobre una copia restaurada de producción en su tamaño real de servidor.
2. **Optimizar la cola de F4** (cobertura de Disciplina) en un lote propio. Está fuera de F5 y no se tocó.
3. **Medir otro tamaño de servidor** para revisión y producción.

**Hechos anotados durante la medida:**
- Una corrida del perfil a las 04:12 UTC, justo después de tres medidas pesadas seguidas, dio una cola media de 8 521 ms (máx. 19 065). No se reprodujo: en las mismas condiciones, a las 04:43, dio 1 881 ms. La causa no es verificable a posteriori; la más probable es contención, por el autovacuum de las filas revertidas en una instancia pequeña. Se conserva en la evidencia.
- Un intento con `ANALYZE` del jsonb de las sesiones superó el límite de la API (error 524 a los 129,9 s). La transacción se revirtió en el servidor: 0 residuos y catálogo `f53`. El autovacuum restauró a las 04:16 UTC el `reltuples` que `ANALYZE` escribe en el sitio.

Evidencia: `docs/audits/f5-trainerpro/review/f5.5-f53-performance.json` (entorno, método, las tres corridas de aceptación con y sin estadísticas, los perfiles, la anomalía y el intento fallido) y `docs/audits/f5-trainerpro/lab/f5.2b-scale.json`.

## G. Limitaciones

1. **Rendimiento de la cola en revisión** (sección F): media 973 ms de servidor y 1 092 ms con red a 149 atletas, de los que
   F4 sola son 776 ms. Es el bloqueo exacto; no se oculta bajo un porcentaje global.
2. **Generación personalizada de la rutina inicial:** fuera de F5 (estado: `generateWeeklyRoutine` genera una plantilla por
   entorno y plan que el coach edita). Registrada aparte en el mapa.
3. **SFR:** no existe dato de relación estímulo/fatiga en el código ni en la base; F5 no inventa valoraciones. Decisión
   pendiente: fuente (referencia del coach por ejercicio o valoración del atleta).
4. **Sin músculos secundarios:** el catálogo no los tiene; el volumen cuenta solo el grupo principal.
5. **Consumo real desconocido:** el contexto energético usa el déficit planificado (F2) y nunca infiere kcal de comidas.
6. **Sesiones inmutables:** sin corrección, edición ni borrado (fuera de alcance por la adenda). Las excepciones y
   reprogramaciones de calendario siguen pendientes (F6).
7. **Cambio de reglas o de catálogo:** las filas derivadas de F5.2b guardan la versión con la que se derivaron y la lectura
   filtra por ella; una versión nueva exigirá una migración que vuelva a derivar.
8. **Navegadores:** E2E en Chromium (escritorio y móvil emulado); sin Safari ni dispositivos físicos.
9. **Medidas de laboratorio:** la máquina comparte la VM de Docker con otros cinco laboratorios; los valores absolutos varían
   entre corridas (se comparan fases dentro de una misma corrida). La revisión no permite medidas en frío ni concurrencia
   real (una transacción = una conexión); allí se mide tiempo de servidor más un viaje de red de referencia, con datos
   sembrados en una transacción revertida (sin datos confirmados: estadísticas con `ANALYZE` en la transacción).

## H. Reversión y publicación futura

**Reversión en revisión** (orden inverso obligatorio; primero la interfaz):

| Paso | Acción |
|---|---|
| Interfaz | No integrar la rama, o `git revert` del merge |
| F5.2b | `supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql` y borrar su fila del historial |
| F5.2 | `supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql` (se niega mientras F5.2b exista) y su fila |
| F5.1 | `supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql` (se niega mientras F5.2 exista) y su fila |

- **Escenario A (sin datos F5):** huellas exactas del estado anterior en cada paso (ciclos C.5 de F5.2b, C.4 de F5.2 y de F5.1).
- **Escenario B (con datos):** las sesiones se conservan byte a byte (también las auditadas, que los lectores de D4 siguen
  leyendo); las referencias del coach y las decisiones F5 de la cola se guardan en el archivo privado documentado
  `private.f5_insights_archive` (sin acceso de clientes) y vuelven al reinstalar; los hechos de F5.2b se retiran porque son
  derivados y se vuelven a derivar al reinstalar. No se borra ninguna sesión ni fila de auditoría.
- Tras una reversión de F5.1, una sesión nueva con la revisión F5 se rechaza de forma explícita (el cliente nuevo no se
  degrada en silencio).

**Publicación en producción** (no autorizada; requiere la revisión final de Diego y un plan propio):
1. **Orden:** migraciones F5.1 → F5.2 → F5.2b **antes** del paquete de interfaz (Entreno e Historial no tienen respaldo en el
   navegador y mostrarían «no disponible en este servidor»).
2. Plan como en fases anteriores: preflight, respaldo, ensayo sobre copia restaurada, huellas, registro verificado y
   comprobación de datos. F5.2b rellena los hechos de todas las sesiones existentes y compara la salida de la lectura para
   todos los atletas y coaches dentro de su transacción: medir antes su duración sobre la copia restaurada de producción.
3. La activación de `VITE_TRAINER_PRO_V2_WRITE` en producción es un paso explícito del plan, separado de la publicación;
   hasta entonces Trainer Pro sigue en formato 1 y las sustituciones y omisiones auditadas no se pueden registrar.
4. Resolver antes el bloqueo de rendimiento (sección F.3: optimizar la cola de F4, medir otro tamaño de servidor o aceptar
   explícitamente el límite) y medir la cola sobre la copia restaurada de producción con su tamaño real.

## I. Commits y próximo paso local

Rama `feat/fase-5-trainerpro-fatigue` (local, sin upstream ni push), desde `3e7af76`:

| Commit | Bloque |
|---|---|
| `eb0cbc6` | F5.0 · base, inventario, contrato y laboratorio Docker |
| `5c7e281` | F5.1 · contrato de ejecución auditado (migración 1) |
| `eaa4263` | F5.2 · volumen, tendencias, referencias, contexto energético y tarjetas (migración 2) |
| `0cd4a21`, `81b7f9c` | F5.3 · interfaz |
| `29ca925` | F5.4 · pruebas |
| `5468a92` | F5.5 (primera parte) y F5.2b (migración 3, en Docker) |
| commit de cierre F5.6 | F5.2b en revisión, aceptación alojada, regresiones E2E, rendimiento, este informe, checkpoint, mapa y continuidad |

**Actualizados:**
- `docs/F5_CHECKPOINT.md`;
- `docs/GENESIS_MASTER_ROADMAP_2026_11.md` (sección «Lote de actualización F5»);
- `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md`.

**Lo que no se hizo, por la adenda:**
- integrar en `develop`, abrir PR o publicar;
- tocar producción o sus banderas;
- empezar F6.

**Próximo paso:** revisión final de Diego y decisión sobre el bloqueo de rendimiento (F.3). Con su aprobación:
1. Avance rápido de `develop` y etiqueta `f5-closed`.
2. Plan de publicación propio: migraciones antes que el paquete y medida sobre la copia restaurada de producción.

El laboratorio `genesis-f5` y la revisión quedan con F5.1, F5.2 y F5.2b. Para revertirlas, en orden inverso, ver la sección H.

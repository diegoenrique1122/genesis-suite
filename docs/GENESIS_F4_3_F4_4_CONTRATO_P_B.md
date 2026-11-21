# F4.3 / F4.4 — Contrato P-B: omisión explícita y sustitución en el checklist de Entrenamiento

Fecha: 21 nov 2026 (UTC). Rama `integration/f5-2-a25`, partida `c3db921`. **Documento de diseño: no se implementó nada** (sin cambios de tablas, RPC, permisos, interfaz ni datos). Línea base: informe `GENESIS_F4_3_F4_4_VALIDACION_LOCAL.md` (§§1–2 contrato actual y brechas G1–G5), **P-A** (migración `20261110120000`, validada en `genesis-a25`, 71 comprobaciones; no se repiten aquí) y **P-C** (informe del coach, `TrainingExecutionReport` + `trainingExecutionReport.js`).

Lo que resuelve P-B: G1 (omitida frente a sin registro), la sustitución de ejercicio y la clave `sets` obligatoria. Lo que deja como **decisión de producto** (§6): finalizar sin detalle, corregir una sesión guardada, y la progresión de ejercicios sustitutos.

## 1. Formato nuevo (`schema_version: 2`) y convivencia con el actual
### 1.1 Payload que envía el atleta
```json
{
  "schema_version": 2,
  "weight_unit": "KG",
  "exercises": [
    {
      "exercise_index": 0,
      "sets": [
        { "set_number": 1, "status": "COMPLETED", "reps": 8, "weight": 60, "rir": 1 },
        { "set_number": 2, "status": "SKIPPED" }
      ]
    },
    {
      "exercise_index": 1,
      "substitution": { "executed_name": "Remo con Mancuerna" },
      "sets": [ { "set_number": 1, "status": "COMPLETED", "reps": 10, "weight": 40 } ]
    }
  ]
}
```
Estados por serie (tres, sin ambigüedad):
| Estado | Cómo se representa | Qué significa |
|---|---|---|
| **Completada** | entrada en `sets` con `status: "COMPLETED"` y `reps` | El atleta la hizo y dejó los datos |
| **Omitida explícitamente** | entrada con `status: "SKIPPED"` (sin `reps`, `weight` ni `rir`) | El atleta marcó que **no** la hizo |
| **Sin registro** | el `set_number` **no aparece** en `sets` | No hay dato: no se sabe si se hizo |

### 1.2 Reglas de validación (RPC; se reutilizan los códigos existentes)
| Campo | Regla | Código |
|---|---|---|
| `schema_version` | `1` o `2`; ausente, `null` u otro valor se rechaza (P-A) | `…PERFORMANCE_SCHEMA_UNSUPPORTED` |
| `weight_unit` | `KG`/`LB`, obligatoria como hoy | `…PERFORMANCE_WEIGHT_UNIT_INVALID` |
| `exercises` | arreglo obligatorio, ≤ 50; `[]` = sin detalle | `…PERFORMANCE_INVALID` |
| `exercise_index` | entero obligatorio, dentro de la rutina de ese día, sin repetirse | `…EXERCISE_INVALID` / `…EXERCISE_DUPLICATE` |
| **`sets`** | **clave obligatoria (arreglo) en v2**; `[]` = ausencia de series registradas; ≤ series prescritas | `…EXERCISE_INVALID` |
| `set_number` | entero obligatorio, 1..series prescritas, sin repetirse | `…SET_INVALID` / `…SET_DUPLICATE` |
| **`status`** | **obligatorio en v2**: `COMPLETED` o `SKIPPED`; otro valor o ausente se rechaza | `…SET_INVALID` |
| `reps` | **obligatorio solo en `COMPLETED`**, entero 0..1000 (0 es válido) | `…SET_INVALID` |
| `weight` / `rir` | **opcionales** en `COMPLETED` (ausentes o `null`), 0..5000 / 0..10; el 0 es válido | `…SET_INVALID` |
| `SKIPPED` | no admite `reps`, `weight` ni `rir` con valor (ausentes o `null` sí) | `…SET_INVALID` |
| `substitution` | opcional; solo la clave `executed_name` (texto recortado 1..120, distinto del nombre prescrito sin importar mayúsculas ni espacios) | **nuevo** `…PERFORMANCE_SUBSTITUTION_INVALID` (hay que añadirlo también al mapa de mensajes del servicio de cliente) |
| claves desconocidas | se rechazan, como hoy | el código de su nivel |

El servidor sigue sin confiar en el navegador: resuelve y guarda `exercise_name` (nombre **prescrito**, tomado del `workout_snapshot` de ese día) y conserva `substitution.executed_name` ya normalizado.

### 1.3 Forma guardada (`performance_data`)
Igual que la entrada, más lo generado por el servidor: `exercise_name` por ejercicio y `status` por serie (siempre presente en v2). Ejemplo del ejercicio sustituido: `{ "exercise_index": 1, "exercise_name": "Remo con Barra", "substitution": { "executed_name": "Remo con Mancuerna" }, "sets": [ … ] }`. **La referencia al ejercicio prescrito no se pierde**; el ejecutado se guarda aparte.

### 1.4 Convivencia con el formato actual (v1)
- **Escritura:** durante la transición la RPC acepta **v1 y v2** (clientes antiguos en caché siguen funcionando). Se despacha por `schema_version`: v1 conserva exactamente el comportamiento de P-A; v2 aplica §1.2. Cuándo dejar de aceptar v1 es la decisión D5.
- **Lectura:** una función única de normalización (`normalizeStoredPerformance`) convierte ambas formas a un modelo común por serie `{ state: COMPLETED | SKIPPED | UNRECORDED, reps?, weight?, rir? }`:
  - **v1** (sin `schema_version` 2, incluidas las filas ya guardadas): toda serie presente es `COMPLETED`; toda serie ausente es `UNRECORDED` («Sin registro»); **nunca** se infiere `SKIPPED` ni sustitución. Se rotula la sesión «Formato anterior: no distingue series omitidas».
  - `{}`, `exercises: []` o ejercicios con `sets: []` (también el v1 antiguo sin `sets`): **sin detalle**, igual que hoy.
  - Datos insuficientes (serie sin `set_number`, nombre que no coincide con el snapshot, snapshot ilegible): se muestran como limitación, sin inferir, como en P-C.
- **Filas guardadas:** no se reescriben ni se migran datos.

## 2. Sustitución de ejercicio
**Datos.** `exercise_index` apunta al ejercicio prescrito (no cambia); `substitution.executed_name` registra lo realizado; las series de esa entrada son del **ejercicio ejecutado**.
**Atleta (checklist).** Cada ejercicio muestra lo prescrito (fijo) y la acción «Hice otro ejercicio»: pide el nombre ejecutado (texto libre, 1–120). Mientras hay sustitución, la cabecera muestra «Prescrito: Remo con Barra · Ejecutado: Remo con Mancuerna» y las series capturadas se rotulan como del ejecutado. Se puede quitar la sustitución antes de finalizar.
**Coach (informe).** Muestra ambos nombres en la cabecera del ejercicio y las series bajo «Ejecutado: …»; el comparador de prescrito frente a registrado **no** compara repeticiones ni carga con lo prescrito del original (no son comparables) y lo dice. Un ejercicio sustituido sin series registradas se ve como «Sustituido, sin series registradas».
**Progresión.** Solo cuentan para un ejercicio las series `COMPLETED` de entradas **sin** `substitution`. Las entradas sustituidas **nunca** se atribuyen al ejercicio original (evita heredar la carga de un ejercicio distinto). Que el ejercicio sustituto tenga su propia referencia de progresión (por nombre ejecutado) **no** entra en P-B: decisión D4.
**Reglas ya vigentes que se mantienen:** serie `SKIPPED` y serie sin registro no cuentan; carga 0 o falta de carga/RIR siguen excluyendo la serie del cálculo; unidades distintas no se mezclan; el RIR objetivo es el de la rutina vigente; la progresión **sigue siendo solo una recomendación** y la rutina aprobada se edita únicamente por el flujo vigente del coach.

## 3. Cómo se vería (ejemplos)
### 3.1 Checklist del atleta (Trainer Pro, día 1, unidad KG)
```
Press de Banca                         Prescrito: 4 series · 8-10 reps · RIR 2
 Serie   Peso (KG)   Reps    RIR      Estado
  1      60          8       1        ● Hecha
  2      —           —       —        ○ Omitida            [Deshacer]   (campos bloqueados)
  3      —           —       —        · Sin registrar      [Omitir serie]
  4      —           —       —        · Sin registrar      [Omitir serie]
 [Omitir ejercicio]  [Hice otro ejercicio]

Remo con Barra                         Prescrito: 3 series · 10 reps · RIR 2
 Prescrito: Remo con Barra · Ejecutado: [ Remo con Mancuerna        ]  [Quitar]
  1      40          10      —        ● Hecha
  2      0           —       —        ● Hecha     (carga 0 visible)

 Resumen antes de finalizar: 1 omitida · 4 sin registrar
 [ Completar Día 1 ]
```
Reglas del control: escribir cualquier valor en una serie la marca **Hecha** (exige repeticiones; el 0 es válido y visible); «Omitir serie» la marca **Omitida**, vacía y bloquea sus campos; una serie que el atleta no toca queda **Sin registrar** y no viaja en el payload; «Omitir ejercicio» marca como Omitidas todas sus series prescritas.

### 3.2 Informe del coach (ficha del atleta → Entreno)
```
20/11/2026 · 10:15 · Día 1 · Rutina Alfa D1                 Con series registradas
 Rutina guardada en esta sesión. Unidad de peso registrada: KG.
 1. Press de Banca                     Prescrito: 4 series · 8-10 reps · RIR 2
    Serie   Peso (KG)   Reps    RIR
     1      60 KG       8       1
     2      Omitida     Omitida Omitida          ← el atleta marcó que no la hizo
     3      Sin registro  Sin registro  Sin registro
     4      Sin registro  Sin registro  Sin registro
 2. Remo con Barra                     Prescrito: 3 series · 10 reps · RIR 2
    Ejecutado: Remo con Mancuerna (sustitución; no se compara con lo prescrito del original)
     1      40 KG       10      Sin registro
     2      0 KG        Sin registro  Sin registro   ← 0 registrado frente a «Sin registro»
 «Sin registro» = el atleta no dejó el dato. «Omitida» = el atleta marcó que no la hizo.

12/11/2026 · Día 3 · Rutina Alfa D3                    Formato anterior: no distingue series omitidas
 1. Press de Banca    1: 60 KG · 8 · RIR 2     2–4: Sin registro   (no se sabe si se omitieron)
```
Sesión sin detalle (ambos formatos): «Sesión finalizada sin series registradas», con la rutina guardada visible.

## 4. Propuestas como decisión de producto (no se implementan en P-B hasta decidir)
### 4.1 Finalizar una sesión sin detalle (D1)
**Propuesta recomendada:** permitirlo con confirmación explícita. Si el atleta pulsa «Completar Día N» sin ninguna serie marcada, un diálogo dice «No registraste ninguna serie. Se guardará como sesión finalizada sin detalle». Si confirma, se envía `{ "schema_version": 2, "weight_unit": "KG", "exercises": [] }` (en vez de `{}`), de modo que lo explícito se distingue del llamado antiguo sin payload. Si hay algunas series marcadas y otras sin tocar, no se bloquea; se muestra el resumen «N omitidas · M sin registrar» (§3.1). Alternativas: (a) bloquear hasta registrar o marcar al menos una serie (más datos, más fricción); (b) exigir un motivo de lista cerrada («sin tiempo», «lesión», «equipo no disponible») guardado en un campo nuevo, lo que requeriría ampliar el contrato. **No cambia la forma de las filas existentes.**
### 4.2 Corregir una sesión ya guardada (D2)
Hoy una sesión guardada es inmutable y reenviar el mismo día solo devuelve `already_completed` (brecha G3). **Propuesta recomendada:** correcciones **solo por adición** (se conserva la trazabilidad):
- Nueva tabla `athlete_training_session_revisions` (id, `session_id`, `revision` ≥ 1, `performance_data` v2, `reason` 1..300, `created_at`), solo `SELECT` para los mismos lectores que la sesión; la fila original **nunca** se edita.
- Nueva RPC `genesis_athlete_correct_training_session(p_session_id, p_performance_data, p_reason)`: el atleta dueño, dentro de una ventana (propuesta: 48 h desde `completed_at`), con motivo obligatorio; valida con las mismas reglas v2 contra el `workout_snapshot` **guardado** (no el plan vigente).
- Informe del coach: muestra la última revisión como vigente con la insignia «Corregida el … (N revisiones)» y permite ver la original y las anteriores.
- Progresión: usa la última revisión vigente.
Alternativas: sin correcciones (estado actual); o ventana distinta / una sola corrección. **Requiere decisión de producto antes de tocar esquema y permisos** (tabla, RPC y política nuevas). La edición de la rutina aprobada no cambia: sigue siendo del coach por el flujo vigente y no altera sesiones ni revisiones ya guardadas.

## 5. Pruebas de aceptación (a implementar con P-B; las 71 de P-A y las de P-C deben seguir en PASS)
| Id | Caso | Debe ocurrir |
|---|---|---|
| PB1 | **Sesión parcial con omisión explícita:** ej. 1 con serie 1 `COMPLETED` (60×8, RIR 1), serie 2 `SKIPPED`, series 3–4 sin tocar | Se guarda con `status` por serie; serie 2 aparece «Omitida», 3–4 «Sin registro» en el informe; la progresión usa solo la serie 1; la omitida no cuenta como 0 |
| PB2 | **Ejercicio sustituido:** índice 1 con `substitution.executed_name` y una serie 40×10 | Se guarda `exercise_name` prescrito + `executed_name`; informe y checklist muestran ambos; la progresión del original **no** usa esa serie aunque haya carga y RIR; nombre vacío, de 121 caracteres, igual al prescrito (con otras mayúsculas/espacios) o con claves extra → `…SUBSTITUTION_INVALID`, sin filas |
| PB3 | **Datos faltantes y ceros:** `COMPLETED` solo con `reps`; carga 0, reps 0 y RIR 0; `weight`/`rir` `null` | Aceptados; los ceros se conservan y se ven como 0 (checklist, informe); lo ausente se ve «Sin registro» |
| PB3n | **Rechazos v2:** `COMPLETED` sin `reps`; `SKIPPED` con `reps`/`weight`/`rir`; serie sin `status` o con estado desconocido; ejercicio sin `sets`; `sets` que no es arreglo; índice repetido; serie repetida | Cada uno devuelve su código, sin crear filas ni tocar la sesión existente (como C2n de P-A) |
| PB3e | **`sets: []`** y `exercises: []` | Se aceptan; el informe muestra «Sesión finalizada sin series registradas» (o «Sin registro» por ejercicio) |
| PB4 | **Histórico en formato anterior:** una sesión v1 parcial, una `{}` y una v1 con ejercicio sin `sets` guardadas **antes** de P-B | Tras aplicar P-B las filas no cambian (hash); el informe las muestra como antes («Sin registro», sin «Omitida», rótulo «Formato anterior»); la progresión devuelve las **mismas** recomendaciones que antes (comparación contra salida previa) |
| PB5 | **Convivencia:** v1 y v2 en la misma base y mismo atleta; `schema_version: 3` | v1 y v2 se aceptan; 3 → `…SCHEMA_UNSUPPORTED`; el informe y la progresión mezclan ambos sin errores |
| PB6 | **Navegador, atleta:** omitir una serie (campos bloqueados, «Deshacer»), «Omitir ejercicio», «Hice otro ejercicio», cero visible, finalizar sin detalle con confirmación | El payload enviado es el esperado v2 (se verifica contra lo guardado) y la pantalla refleja los tres estados |
| PB7 | **Navegador, coach:** abrir la sesión de PB1/PB2 y una de formato anterior | Se ven «Hecha/Omitida/Sin registro», ambos nombres en la sustitución y el rótulo de formato anterior; el aislamiento de P-C (coach ajeno, cambio de atleta) sigue en PASS |
| PB8 | **Reversión en laboratorio:** como P-A, aplicar y revertir la función en `genesis-a25` | Definición previa idéntica byte a byte; sin filas de prueba |

## 6. Decisiones de producto pendientes
| Id | Decisión | Recomendación |
|---|---|---|
| D1 | Finalizar sin detalle: ¿se permite y con qué fricción? | Permitir con confirmación y `exercises: []` explícito (§4.1) |
| D2 | Corregir sesiones guardadas: ¿sí/no, ventana, motivo, quién ve las revisiones? | Solo por adición, 48 h, motivo obligatorio, visible al coach (§4.2); implica tabla/RPC/política nuevas |
| D3 | Omitir un ejercicio completo: ¿se representa solo como todas sus series `SKIPPED` o con un estado propio? | Solo series `SKIPPED` (sin estado de ejercicio) para no ampliar el contrato |
| D4 | Sustituciones: ¿texto libre o catálogo/equivalencias (`BIOMECHANICAL_EQUIVALENCE`)? ¿El sustituto tiene su propia progresión? | Texto libre ahora; sin progresión del sustituto hasta tener catálogo |
| D5 | ¿Hasta cuándo acepta la RPC `schema_version: 1`? | Mientras exista la caché de clientes antiguos; revisar cuando v2 esté desplegado y sin tráfico v1 |
| D6 | Endurecer v1 (`sets` obligatorio en v1, hoy aceptado, caso C2o.4 de P-A) | No tocar v1; `sets` obligatorio solo en v2 |
| D7 | Alcance histórico del informe (hoy solo el programa activo) | Decisión aparte ya registrada en §6 del informe F4.3/F4.4 |
Fijado (no es decisión): la progresión sigue siendo recomendación y la rutina aprobada se edita por el flujo vigente del coach.

## 7. Plan de implementación acotado (archivos y orden mínimo)
Principio: **primero lo que lee, al final lo que escribe**, para que ningún dato v2 llegue antes de que el informe y la progresión lo entiendan.
| Paso | Qué | Archivos |
|---|---|---|
| 0 | Prerrequisito: P-A aplicada y revisada en el entorno aislado (§8) | `supabase/migrations/20261110120000_…_pa.sql` |
| 1 | **RPC:** migración nueva que redefine `private.genesis_athlete_complete_training_session_impl` con despacho v1/v2 (v1 = cuerpo de P-A sin cambios), reglas §1.2 y código nuevo de sustitución; `CREATE OR REPLACE`, sin tocar tablas ni permisos | `supabase/migrations/<versión posterior a 20261110120000 y a la propuesta 20261113120000>_genesis_training_performance_contract_pb.sql` |
| 2 | **Pruebas de la RPC en `genesis-a25`** (PB1–PB5, PB8; aplicar y revertir) | `tools/local-lab/a25/f43-pb-contract.test.mjs` (nuevo, mismo patrón que `f43-training-execution.test.mjs`), `package.json` (script) |
| 3 | **Lectura común:** `normalizeStoredPerformance` (v1/v2) y su prueba sin base de datos | `src/utils/trainingExecutionReport.js`, `scripts/verify-training-report.mjs` |
| 4 | **Progresión:** ignorar `SKIPPED` y entradas sustituidas; verificar igualdad de salidas con históricos v1 (PB4) | `src/utils/TrainerProEngine.js` (`findLatestLoggedSet`), `scripts/verify-training-report.mjs` o `verify-workout-performance-v2.mjs` |
| 5 | **Informe del coach:** estados Hecha/Omitida/Sin registro, ambos nombres, rótulo de formato anterior | `src/utils/trainingExecutionReport.js`, `src/components/TrainingExecutionReport.jsx`, `tools/local-lab/a25/browser/f43-report-browser.mjs` (PB7) |
| 6 | **Servicio:** mensajes de los códigos nuevos | `src/services/trainingExecutionService.js` |
| 7 | **Constructor v2:** estados por serie, sustitución, resumen | `src/utils/workoutPerformanceData.js` (+ su prueba) |
| 8 | **Checklist del atleta (último):** controles Hecha/Omitir, «Omitir ejercicio», «Hice otro ejercicio», confirmación de finalizar sin detalle (D1) | `src/pages/AppTrainerPro.jsx`, navegador PB6 |
Fuera de P-B hasta decidir: tabla/RPC de correcciones (D2), progresión del sustituto (D4), rehidratar Trainer Pro tras recargar, alcance histórico del informe.

## 8. Secuencia de migraciones (revisión en solo lectura) y verificaciones antes de aplicar P-A en un entorno alojado
**Estado de la rama [P: lectura de archivos y de los manifiestos de P2]:** `supabase/migrations/` tiene **56** archivos con versiones únicas y ordenadas; **55** coinciden en versión y nombre con el proyecto actual (P2, §12.1 del checklist F5) y el 56.º es **P-A** (`20261110120000`), posterior a la última aplicada (`20261031000001`). `origin/beta` tiene 55 y `origin/main` solo 6 (la rama de producción está por detrás de la base de datos). Existe además una **propuesta separada** `supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql` (no es una migración activa; no se aplica).

**Antes de aplicar P-A en un entorno alojado:**
1. **Orden de versiones:** P-A (`…110120000`) debe aplicarse **antes** que cualquier migración con versión mayor ya registrada; si se aplicara primero la propuesta de coexistencia (`…113120000`), la CLI trataría a P-A como anterior a la última del historial y la rechazaría sin `--include-all`. Decidir el orden P-A → coexistencia → P-B y asignar a P-B una versión mayor que ambas.
2. **Estado inicial del historial:** `supabase_migrations.schema_migrations` debe tener exactamente las 55 versiones esperadas (nombres y contenido sin BOM, §12.1) y ninguna ≥ `20261110120000`.
3. **Deriva de la función:** el hash de `pg_get_functiondef` de `private.genesis_athlete_complete_training_session_impl(integer,text,jsonb)` debe ser el de P2 (`5842f7fe4d`, prefijo md5 de 10 caracteres). La migración ya falla si falta la función o no es `SECURITY DEFINER`, pero **no** compara el cuerpo; si el hash difiere hay deriva y no debe aplicarse.
4. **Privilegios y comentario:** antes y después, `EXECUTE` de `authenticated` verdadero y de `anon` falso en la función privada y en la pública, y el mismo comentario (la prueba local lo comprueba con `CREATE OR REPLACE`).
5. **Entorno aislado primero:** aplicarla en `genesis-f5-review` cuando P3-base esté completa (hoy pausada en el trozo 2), con `lab:a25:f43` equivalente contra ese proyecto; después, el proyecto actual solo con autorización aparte. P-A solo endurece una validación: **no** reescribe filas.
6. **Clientes:** el único cliente conocido (Trainer Pro) ya envía `schema_version`, `exercises`, `exercise_index`, `set_number` y `reps`; no hay carga de payloads incompletos esperada. Conviene revisar en los registros de la API, antes de aplicar, que no haya llamadas a la RPC con payloads incompletos.
7. **Reversión:** conservar la definición previa (`pg_get_functiondef`) para restaurarla con `CREATE OR REPLACE` si algo falla; no hay datos que deshacer.
8. **Registro:** la aplicación debe dejar una fila nueva en `schema_migrations` con el contenido sin BOM y no alterar las 55 existentes.

## 9. Estado de implementación (actualizado)
Primera entrega de P-B (estado por serie, `sets` obligatorio en v2, finalizar sin detalle, lectura v1/v2): informe de validación §10. **D4 (sustitución, texto libre): implementada en local** (§11 del informe). Diferencias respecto del texto de §1.2 y §2 de este contrato: `substitution: null` equivale a sin sustitución; el nombre se normaliza recortándolo y colapsando espacios internos; también se rechazan caracteres de control; se permite `sets: []` con sustitución. Sigue siendo decisión de producto: catálogo de sustitutos y progresión del sustituto, correcciones (D2), omitir un ejercicio con estado propio (D3), historial (D7) y vigencia de v1 (D5).

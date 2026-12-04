# Continuidad de evaluación y propuesta (EVAL) y auditoría de controles

Fecha: 4 de diciembre de 2026. Roles: Arquitecto Principal, Auditor de Lógica de Producto, Diseño de Experiencia y QA.
Rama `feat/reevaluation-continuity-20261204` desde `main` = `7d4a1c5`. **F5 (lote de diciembre) no se ha iniciado** y este
trabajo no amplía su alcance. La IA integrada sigue retirada. Trainer Pro V2 e invitaciones conservan sus banderas.

Producción (`kfcprkjhlcimdfcxputm`) solo se leyó para diagnosticar: no se reinició, solicitó, preparó, modificó ni borró
nada y no se creó ninguna cuenta QA. Todo lo escrito se hizo en Docker (`genesis-f4`) y en revisión (`tmavvpogmyhecocmhrtz`)
con cuentas sintéticas, limpiadas con recuento. Los casos reales se citan solo como patrones: **N**, **J** y **C2**.

Evidencias redactadas (sin correos, UUID, JWT ni claves): `docs/audits/evaluation-continuity-2026-12-04/`.

## 1. Diagnóstico universal

Las capas A–F (cuenta, alta inicial, evaluación, propuesta, plan, registro de ejecución) estaban mezcladas en los controles:
para «pedir información» se usaban el reinicio de la encuesta o el semáforo, que pertenecen a otras capas.

| Id | Defecto (universal) | Patrón | Corrección |
|---|---|---|---|
| EV-1 | Dos canales abiertos pedían lo mismo: encuesta reabierta (RESET) y reevaluación con nutrición. Responder uno dejaba el otro abierto. | N | Un solo canal abierto (servidor): la encuesta rechaza SAVE/RESET/actividad con reevaluación nutricional abierta; El Arquitecto remite a «Revisar mi evaluación». |
| EV-2 | Encuesta válida anterior a F2 sin propuesta: nada lo indicaba fuera de Nutrición y se terminaba pidiendo otra reevaluación vacía. | J | Resumen de solo lectura con siguiente paso único (`PREPARE_PROPOSAL`) y botón «Abrir Nutrición»: se prepara sin volver a preguntar. |
| EV-3 | Respuestas del cuestionario v1 sin actividad ni sesiones: no se sabía qué faltaba. | X | Versión del cuestionario (2) separada de la versión de la app y de la revisión de respuestas; cálculo de datos que faltan; `COMPLETE_MISSING`. |
| EV-4 | Alta sin programa con nutrición: la encuesta no podía responderse y nadie lo explicaba. | C2 | `SURVEY_WAITS_PROGRAM` con texto para coach y atleta; no se pide nada. |
| EV-5 | Cambio de objetivo y reevaluación nutricional podían estar abiertos a la vez (ambos insertan revisión). | — | Exclusión mutua en servidor con mensajes accionables. |
| EV-6 | El semáforo volvía a «Nuevo»: el atleta perdía la rutina aprobada de vista y El Arquitecto heredado borraba preferencias y macros. | N | Guarda en servidor (`GENESIS_ROUTINE_RESET_RETIRED`), «Nuevo» solo como estado inicial, El Arquitecto ya no borra datos y tiene salida. |
| EV-7 | La reevaluación abría un formulario vacío, sin precarga ni datos que faltan. | X | Precarga de las últimas respuestas reutilizables; lo que falta, vacío y resaltado. Nunca se inventan valores. |
| EV-8 | No se podía corregir una solicitud abierta sin cancelar y volver a pedir (dos avisos). | — | Acción `REPLACE` atómica: cancela con nota y crea la nueva; un solo aviso. |
| EV-9 | Se enviaba sin ver alcance, motivo, qué se conserva ni estado del plan. | — | Confirmación previa obligatoria. |
| EV-10 | Las revisiones no guardaban origen ni versión del cuestionario. | — | `origin` (SURVEY, REASSESSMENT, GOAL_CHANGE, ACTIVITY_UPDATE) y `questionnaireVersion` en cada revisión nueva. |
| EV-11 | «Preparar propuesta semanal» se confundía con la propuesta automática; «Activar programa» daba a entender que existía dieta o rutina; «Aprobar» versión no decía que no entra en vigor sin seleccionarla. | — | Textos aclarados (sección 4). |
| EV-12 | (E2E) El siguiente paso del coach quedaba oculto en un panel plegado. | J | El panel se abre solo cuando el coach tiene algo que hacer. |
| EV-13 | (E2E) Pestaña antigua: tras «ya hay una solicitud abierta» no se mostraba la vigente (un `return` dentro de `try` saltaba la relectura). | — | Relectura conservando el mensaje; lo escrito no se pierde. |
| EV-14 | (Inventario) 13 controles sin nombre accesible o sin teclado. | — | `aria-label`, rol y teclado sin cambio visual. |
| EV-15 | (Regresión F1 con la interfaz nueva) El atleta no podía enviar una actualización **solo de nutrición** (ni solo de entrenamiento) si no tenía respuestas anteriores del otro módulo: «No se pudo guardar» (`22P02`). La precarga sin valores inventados (EV-7) dejaba `''` en el módulo no pedido, el formulario lo enviaba igualmente y `private.genesis_protocol_training_base` (`IMMUTABLE`, migración base) convertía `''` a entero: Postgres la evalúa por adelantado aunque esté en una rama `CASE` que no se toma (reproducido en Docker). La interfaz anterior no fallaba porque rellenaba entrenamiento con valores por defecto (`3`/`60`) que se guardaban como si el atleta los hubiera declarado. | N, J | El atleta solo envía (y se guarda) lo de los módulos solicitados (`answersForScopes`). Unitaria y E2E V13 desde la interfaz (solo nutrición y solo entrenamiento). Endurecer la función del servidor se recomienda para un lote posterior: hoy ningún cliente de la app envía módulos no pedidos. |

## 2. Matriz completa de controles

Generada desde el código con `node tools/audit/controls-inventory.mjs --refresh-catalog` (AST de cada `.jsx`, manejadores
seguidos hasta servicios, permisos leídos del catálogo real de revisión en solo lectura):

- [controls-inventory-2026-12-04.csv](controls-inventory-2026-12-04.csv): **425 controles**, todas las columnas pedidas
  (perfil; ruta; ubicación; tipo; texto ES/EN; data-testid; visibilidad; acción/manejador; destino/RPC; datos que lee y
  modifica; permiso del servidor; estados de entrada/salida; confirmación; error; duplicidad; evidencia; decisión y motivo).
- [controls-inventory-2026-12-04.md](controls-inventory-2026-12-04.md): resumen por perfil y decisión, tabla de las 65
  decisiones manuales, controles no ejecutados por pantalla y límites del método.

No se declara «todo probado»: la columna de evidencia distingue controles nombrados en un arnés E2E, en verificadores o
unitarias y los que **no** tienen prueba que los nombre (revisados solo en código). La decisión «por defecto» significa que
no se demostró defecto ni duplicidad, no que se haya probado.

## 3. Diagrama de estados

```text
A Cuenta ─ alta (B) ─────────────────────────────────────────────────────────────────────────────────────────┐
                                                                                                              │
C Evaluación (encuesta nutricional: revisiones inmutables r1, r2, … con origen y versión de cuestionario)    │
   sin programa con nutrición ──► SURVEY_WAITS_PROGRAM (no se pide nada)                                     │
   pendiente ──► respuesta rN (SURVEY) ──► le faltan datos del cuestionario vigente ──► COMPLETE_MISSING        │
                                                                                                              │
   Reevaluación (una abierta por atleta; un solo canal con encuesta y cambio de objetivo):                   │
   sin solicitud ─REQUEST─► PENDING_ATHLETE ─SUBMIT─► PENDING_COACH ─APPROVE─► APPROVED (+ revisión rN+1)     │
                               │  ▲                      ├─REJECT─► REJECTED                                  │
                               │  └─REPLACE (cancela y crea, un aviso)                                         │
                               └─CANCEL─► CANCELLED      └─CANCEL─► CANCELLED                                 │
   Cambio de objetivo: PENDING_ATHLETE → PENDING_COACH → APPROVED (objetivo cambia solo aquí) | REJECTED | CANCELLED
                                                                                                              │
D Propuesta (por revisión de encuesta): sin propuesta → PENDING → READY | REVIEW_REQUIRED | BLOCKED          │
   «Preparar propuesta» crea un borrador; nunca aprueba. Sin zona horaria del plan, el coach la confirma.      │
                                                                                                              │
E Plan nutricional (versiones): DRAFT → PENDING_REVIEW → APPROVED | REJECTED; APPROVED → seleccionada →       │
   efectiva dentro de su vigencia. Repetir semana crea otra versión.                                          │
   Rutina: NEW (inicial) → PENDING_AUDIT ↔ APPROVED (semáforo); nunca vuelve a NEW.                           │
                                                                                                              │
F Registro de ejecución: Trainer Pro / Disciplina; «Completar día» solo con semáforo en Aprobado. ◄──────────┘
```

Siguiente paso único (servidor, `private.genesis_evaluation_summary`): REASSESSMENT_PENDING_ATHLETE, REASSESSMENT_PENDING_COACH,
GOAL_CHANGE_OPEN, NO_COACH, NUTRITION_NOT_INCLUDED, SURVEY_PENDING, SURVEY_WAITS_PROGRAM, COMPLETE_MISSING, PREPARE_PROPOSAL,
PROPOSAL_BLOCKED, PROPOSAL_READY, PROPOSAL_IN_REVIEW, UP_TO_DATE. Cada uno tiene texto para el coach (y para el atleta cuando
lo ve) en `src/utils/evaluationContract.js`; una prueba unitaria comprueba que ninguno queda sin texto.

## 4. Controles conservados, consolidados, aclarados y retirados

| Control | Antes | Decisión | Ahora |
|---|---|---|---|
| Reiniciar / solicitar encuesta (Nutrición) | «Solicitar actualización nutricional» = RESET de la encuesta | CONSOLIDAR | «Actualizar evaluación» lleva a General con el motivo nutricional preseleccionado. El servidor conserva RESET para pestañas antiguas, con un solo canal. |
| Actualizar evaluación / reevaluación (General) | Formulario vacío, envío directo | CONSOLIDAR | Flujo único: estado y siguiente paso, motivo, alcance, indicaciones, confirmación previa, continuar, reemplazar o cancelar. |
| Reemplazar solicitud | No existía | CONSERVAR (nuevo, justificado) | Sin él, corregir costaba dos avisos. Solo mientras el atleta no haya respondido. |
| Semáforo (Estado global) | Podía volver a «Nuevo» | ACLARAR + RETIRAR destino «Nuevo» | Controla revisión y acceso; «Nuevo» solo inicial (deshabilitado); servidor lo garantiza. |
| Cambio de objetivo | Podía convivir con reevaluación nutricional | CONSERVAR | Flujo propio; el objetivo cambia solo al aprobar; un solo canal. |
| Preparar propuesta (Nutrición) | — | CONSERVAR | Crea borrador (READY/REVIEW_REQUIRED). |
| Preparar propuesta semanal (encuesta) | Nombre ambiguo | ACLARAR | «Crear borrador manual desde la encuesta». |
| Reintentar / Preparar mi propuesta | — | CONSERVAR | Recupera la tarea PREPARE/FULFILL persistida si el navegador se cerró. |
| Guardar borrador / Enviar a revisión (auditoría) | — | CONSERVAR | Control de versión; no sobrescribe un borrador editado en otra sesión. |
| Aprobar / Seleccionar versión / Programar vigencia / Repetir semana | «Aprobar» no explicaba que no entra en vigor | ACLARAR | La confirmación de «Aprobar» dice que el atleta no lo ve hasta seleccionarla dentro de su vigencia. |
| Activar programa | Daba a entender dieta o rutina | ACLARAR | «Activar el programa no crea ni aprueba una dieta ni una rutina…». |
| Estado/acceso del atleta (plan) | — | CONSERVAR | Límites por licencia en servidor (F0). |
| El Arquitecto heredado: «Iniciar Recalibración» | Borraba preferencias y macros | CORREGIR | Solo actualiza el peso. |
| Modales heredados de El Arquitecto | Sin salida | CORREGIR | «Volver al Portal». |
| 13 controles de varias pantallas | Sin nombre accesible o sin teclado | CORREGIR | `aria-label`, rol y teclado. |
| «Enviar evaluación al coach» (atleta) | Enviaba también los módulos no pedidos vacíos: fallaba con solo nutrición o solo entrenamiento (EV-15) | CORREGIR | Envía y guarda solo los módulos solicitados. |

Ningún control se retiró por parecerse a otro. El único destino retirado es «Nuevo» del semáforo, por ser un reinicio.

## 5. Función del semáforo

El «Estado global del protocolo» controla **revisión y acceso** al registro de entrenamientos: «En auditoría» bloquea
«Completar día»; «Aprobado» lo permite. **No** reinicia evaluaciones, **no** borra planes ni respuestas y **no** cambia el
objetivo. «Nuevo» es solo el estado inicial de un alta: se muestra deshabilitado y ninguna escritura de cliente puede volver a
él (disparador `private.genesis_guard_routine_reset`; las escrituras de servicio no cambian). Para pedir datos nuevos se usa
«Actualizar evaluación»; para cambiar la meta, «Cambio de objetivo». La ayuda «Cómo usar estos estados» lo explica en ES/EN.

## 6. Recorrido del coach y del atleta

**Coach (General → «Actualizar evaluación»).** Ve el estado: siguiente paso, revisión de la encuesta, versión del
cuestionario, origen, fecha, lo que falta, programa y propuesta. Si hay una encuesta válida sin propuesta, «Abrir Nutrición» →
«Preparar propuesta» (confirmando la zona horaria si el plan no la tiene). Para pedir datos: motivo (completar datos que
faltan, actualizar nutrición, datos de entrenamiento, aclarar una respuesta, revisión del coach), alcance e indicaciones →
«Revisar antes de enviar» (atleta, alcance, motivo, datos a revisar con lo que falta, qué se conserva, estado del plan) →
«Confirmar y enviar». Con una solicitud abierta: continuar, reemplazar (si el atleta no respondió) o cancelar. Al responder el
atleta: aprobar (nueva revisión; se prepara la propuesta como borrador), no aprobar o cancelar.

**Atleta.** Recibe un aviso individual («Actualiza tu evaluación», destino `/client`) y en su portal ve: «Tu entrenador solicita
actualizar tu evaluación. Revisa tus objetivos, actividad y preferencias para preparar una propuesta adaptada a tu situación
actual. Tu historial y tu plan vigente se conservarán.» con «Revisar mi evaluación»: respuestas anteriores precargadas, lo que
falta resaltado, foco en el primer campo; solo se ven, envían y guardan los módulos solicitados. Si otra sesión cambió la solicitud, el envío se rechaza con un mensaje accionable y
lo escrito se conserva. Sin solicitud, los pasos pendientes (sin coach, encuesta pendiente, espera de programa, completar
actividad, cambio de objetivo abierto) se informan sin bloquear la plataforma.

## 7. Compatibilidad con usuarios existentes y futuros

- **Sin migración de datos:** ninguna tabla ni fila cambia. Respuestas, revisiones, propuestas, versiones, planes, fotos,
  objetivos, programas e historial se conservan. Una respuesta antigua no se recalcula ni se marca inválida: solo se informa
  qué dato nuevo falta.
- **Nueva versión de la app ≠ nueva pregunta:** la versión del cuestionario (2) es independiente; un cambio cosmético no la
  cambia y no pide nada. Si el cuestionario cambia, cada revisión conserva la versión respondida y la precarga reutiliza lo
  válido. No hay envíos masivos: toda solicitud es individual del coach asignado y respeta la licencia.
- **Orden de publicación seguro:** servidor primero. La interfaz anterior (`37b6d26`) contra el servidor con EVAL pasó
  encuesta, reevaluación, F1 33/33 y F2 42/42 en revisión; la interfaz nueva necesita el servidor con EVAL.
- **Futuros:** cualquier atleta nuevo sigue los mismos estados; nada depende de IDs, nombres ni correos.

## 8. Pruebas ejecutadas y pendientes

Ejecutadas (todas con cuentas o filas sintéticas):

| Ámbito | Resultado |
|---|---|
| SQL EVAL en Docker | 69/69 (31/69 sin la migración: las pruebas detectan los defectos) |
| Ciclo aplicar / revertir / reaplicar | 10/10, huellas exactas |
| Concurrencia real (sesiones psql) | 10/10: solicitudes dobles, envíos dobles, reemplazo frente a envío, objetivo frente a reevaluación, encuesta frente a solicitud, espera de bloqueo |
| Regresiones SQL en Docker con EVAL | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, push 29 |
| Suites en revisión con EVAL instalada (revertidas, sin residuos) | EVAL 69, F0 117, F1 30, F2 107, F3 74, F4 92, D13 12 |
| Interfaz anterior servida + servidor EVAL (revisión) | encuesta PASS, reevaluación PASS, F1 33/33, F2 42/42 |
| `npm run verify` | lint, 20 verificadores, 164/164 unitarias y build en verde |
| E2E alojada de EVAL (revisión, navegador real, paquete de esta rama compilado en local) | **53/53** (incluye V13, regresión de EV-15), red 0 peticiones a producción, sin errores de página, limpieza 0/0/0/0/0/0/0 (`evaluation-continuity-2026-12-04/eval-hosted-e2e.json`) |
| Encuesta, plan efectivo y «Actualizar evaluación» (`nutrition-survey-browser`, actualizado a los controles consolidados) | PASS (3/3 bloques; cuentas sintéticas borradas) |
| Regresión F2 alojada con la interfaz nueva (paquete local) | **41/41** (K0.S solo existe con paquete servido), limpieza 0 |
| Regresión F1 alojada con la interfaz nueva (paquete local) | Primero **detectó EV-15** (fallo real del envío solo de nutrición, sección D); tras la corrección **32/32** (K0.S solo con paquete servido), limpieza 0 |
| **Paquete servido por el Worker de revisión** (`70129d1`, comprobado por `version.json` en cada arnés: K0.S) | EVAL **53/53**, encuesta PASS, F1 **33/33**, F2 **42/42**; limpieza 0 en todas (`evaluation-continuity-2026-12-04/eval-hosted-e2e-served.json`) |

Cobertura E2E de la lista pedida: alta con encuesta válida sin propuesta (V1), versión del cuestionario y datos que faltan
(V2), dos pestañas del coach y pestaña antigua (V3), un solo canal (V4), aviso, precarga y foco en móvil (V5), reemplazo (V6),
envío desde pestaña antigua sin perder lo escrito y actualización parcial con entrenamiento (V7), aprobación con nueva
revisión, origen y conservación de perfil y revisiones; sin zona del plan no se inventa y la propuesta de la revisión nueva
queda como borrador tras confirmarla; un aviso al atleta y ninguno al propio coach (V8), semáforo y programa solo de entrenamiento (V9), El Arquitecto
heredado (V10), C2 en inglés con tema claro de la marca del coach y contraste (V11), aislamiento entre coaches (V12), envío desde la
interfaz con un solo módulo, solo nutrición y solo entrenamiento, sin respuestas anteriores del otro (V13), red sin
producción (N0), sin errores de página (N1) y limpieza (Z).

Pendientes (no ejecutadas y por qué): Safari y dispositivos físicos (no disponibles en este equipo); entrega push real (no
requerida; revisión no tiene claves VAPID); reasignación y revocación de coach durante una solicitud abierta (cubiertas en SQL
por los permisos del coach asignado, sin E2E); los controles sin prueba que los nombre de la matriz (sección 2).

## 9. Datos conservados y limpieza QA

Producción: solo lecturas; ningún dato tocado. Revisión: cada corrida crea cuentas `qa-eval-*-<corrida>@example.com` y las
borra al final con recuento (cuentas, perfiles, avisos, programas, filas `private` y cuentas QA de la corrida = 0/0/0/0/0/0/0).
Las suites SQL corren en una transacción revertida con comprobación de residuos. El tema claro aplicado al coach QA se borra con
la cuenta. Docker `genesis-f4` queda con EVAL instalada (huella `eval`).

## 10. Commits, rama y PR

Rama `feat/reevaluation-continuity-20261204` (desde `main` = `7d4a1c5`), publicada en `origin`:

| Commit | Contenido |
|---|---|
| EVAL.1 `9101a69` | Servidor: migración `20261204230000` y su reversión, suite SQL, ciclo y concurrencia |
| EVAL.2 `e2c0029` | Interfaz: «Actualizar evaluación», siguiente paso, precarga, semáforo, textos ES/EN |
| EVAL.3 `70129d1` | EV-15, apertura automática del panel, pestaña antigua, explicación de «Aprobar», 13 correcciones de accesibilidad, arneses, inventario, lote `eval` e informe |
| EVAL.4 | Este estado final (solo documentación) |

PR: este equipo no tiene integración con GitHub. Diego lo abre desde
https://github.com/diegoenrique1122/genesis-suite/compare/main...feat/reevaluation-continuity-20261204.
**No fusionarlo antes de aplicar el servidor** (sección 11): la interfaz nueva necesita EVAL instalada.

## 11. Plan de publicación y recuperación (requiere aprobación de Diego)

1. **Aprobación expresa** de este resultado.
2. **Respaldo fresco** de producción (`tools/release/backup.mjs` y `storage-backup.mjs`) y ensayo de restauración
   (`restore-rehearse.mjs`).
3. **Ensayo del lote** sobre ese respaldo: `node tools/release/rehearse-batch.mjs --batch eval` (migración fijada por sha256
   `6cba73bb…`, reversión `377ab14e…`; suites F0, F1, F2, F3, F4 y EVAL; revertir cada paso = estado anterior).
4. **Servidor primero:** `apply-batch.mjs --batch eval` (preflight → apply → register → status). Historial 89 → 90 (si PUSH-ST
   se publica antes, el lote se actualiza a 90 → 91 y se repite el ensayo). La interfaz publicada sigue funcionando.
5. **Interfaz:** Diego fusiona el PR; Workers Builds publica `main`; verificación del paquete servido y del recorrido.
6. **Recuperación:** interfaz → volver al despliegue anterior del Worker o revertir el merge; servidor → ejecutar
   `supabase/rollbacks/20261204230000_genesis_evaluation_continuity.revert.sql` (restaura las tres definiciones exactas, retira
   lo nuevo, conserva filas) y retirar la versión del historial. La interfaz anterior funciona con y sin EVAL.

No hay campañas ni envíos masivos asociados a la publicación.

## 12. Estado del mapa y relación con F5

EVAL es una corrección transversal de continuidad (capas C–E) y de controles; no es F5. **F5 sigue sin iniciar.** Huecos de
entrenamiento documentados para el lote F5, sin implementarlos: la programación de entrenamiento no es personalizada de
extremo a extremo (el motor actual se conserva); «Enviar al Coach para Auditoría» de Trainer Pro no comprueba filas
afectadas; los datos de entrenamiento de la reevaluación se guardan y se muestran al coach, pero no alimentan aún una rutina.

## Estado final (4 de diciembre de 2026)

- **Revisión lista para publicar.** `release/cloudflare-migration-f4` avanzó por avance rápido `37b6d26 → 70129d1` y el
  Worker `genesis-os-review` sirve `70129d1`. Contra ese paquete, en navegador real y con cuentas sintéticas borradas al
  final: EVAL 53/53, encuesta PASS, F1 33/33 y F2 42/42. Base de revisión: EVAL instalada y registrada (historial 96).
- **Producción sin cambios.** Solo lecturas: historial 89, última D13 (`20261204031242`), releído al cerrar; `main` = `7d4a1c5`.
  No se reinició, solicitó, preparó, modificó ni borró nada, y no se crearon cuentas QA.
- **Hallazgo de la regresión final (EV-15).** Con la interfaz nueva, el envío del atleta solo de nutrición (o solo de
  entrenamiento) fallaba en el servidor. Se corrigió en el cliente antes de publicar y queda cubierto por una unitaria y por
  E2E V13. Recomendación para un lote posterior, sin aplicarla ahora: endurecer `private.genesis_protocol_training_base`
  (conversión protegida o función no `IMMUTABLE`) para que ningún cliente pueda provocar `22P02`.
- **Pendiente de Diego:** aprobar este resultado; después, la secuencia de la sección 11 (respaldo, ensayo `--batch eval`,
  servidor y PR). Safari y dispositivos físicos siguen sin probar. Ningún punto anterior pendiente (recorrido autenticado,
  prueba push, A2, publicación de PUSH-ST) cambia con este trabajo.

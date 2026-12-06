# Continuidad de evaluación y propuesta (EVAL) y auditoría de controles

Fecha: 4 de diciembre de 2026. Roles: Arquitecto Principal, Auditor de Lógica de Producto, Diseño de Experiencia y QA.
Rama `feat/reevaluation-continuity-20261204` desde `main` = `7d4a1c5`. **F5 (lote de diciembre) no se ha iniciado** y este
trabajo no amplía su alcance. La IA integrada sigue retirada. Trainer Pro V2 e invitaciones conservan sus banderas.

Producción (`kfcprkjhlcimdfcxputm`): durante el trabajo solo se leyó para diagnosticar. Con la aprobación de Diego se publicó
después el servidor: las dos migraciones del lote `eval`, con respaldo y ensayo previos (sección 13). No se reinició,
solicitó, preparó, modificó ni borró ningún dato de personas y no se creó ninguna cuenta QA. Todo lo escrito se hizo en Docker (`genesis-f4`) y en revisión (`tmavvpogmyhecocmhrtz`)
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
| EV-15 | (Regresión F1 con la interfaz nueva) El atleta no podía enviar una actualización **solo de nutrición** (ni solo de entrenamiento) si no tenía respuestas anteriores del otro módulo: «No se pudo guardar» (`22P02`). La precarga sin valores inventados (EV-7) dejaba `''` en el módulo no pedido, el formulario lo enviaba igualmente y `private.genesis_protocol_training_base` (`IMMUTABLE`, migración base) convertía `''` a entero: Postgres la evalúa por adelantado aunque esté en una rama `CASE` que no se toma (reproducido en Docker). La interfaz anterior no fallaba porque rellenaba entrenamiento con valores por defecto (`3`/`60`) que se guardaban como si el atleta los hubiera declarado. | N, J | **Cliente (EVAL.3):** el atleta solo envía lo de los módulos solicitados (`answersForScopes`); unitaria y E2E V13. **Servidor (EVAL.5, migración nueva `20261204234500`):** `private.genesis_reassessment_answers` valida con lista blanca, tipos y rangos SOLO los módulos solicitados y guarda solo esos (un módulo no pedido se descarta, no falla: la interfaz anterior sigue funcionando); `training_base` ya no convierte con `::integer` lo que puede no ser número y solo se calcula con entrenamiento solicitado. Ninguna petición, ni manipulada, termina en `22P02` (suite SQL A.1–A.13). |
| EV-16 | (Contrato del cuestionario) Completar datos que el cuestionario vigente necesita solo estaba resuelto para la actividad (formulario corto de F2); cualquier otro dato nuevo obligaba a una reevaluación completa, y `UPDATE_ACTIVITY` no registraba la versión del cuestionario aunque la respuesta quedara completa. | X | Acción universal `COMPLETE_MISSING`: el atleta aporta **solo** los datos que faltan (los decide el servidor con la misma regla que el resumen), en una revisión nueva con origen `MISSING_UPDATE` y versión vigente; respuestas, revisiones anteriores, propuesta y plan intactos. Sin datos que falten: `NOTHING_MISSING` (un cambio cosmético no pide nada). Formulario genérico en El Arquitecto. Ver «Contrato de versión del cuestionario». |
| EV-17 | (Capturas de la E2E servida) En el tema claro, los avisos del atleta en El Arquitecto con tonos `sky-*` y `amber-100` (datos que faltan, estado de la propuesta, actividad heredada) se leían casi blancos sobre blanco: contraste 1,02:1 y 1,22:1. El tema claro ya oscurecía verde, cian, azul, amarillo, rojo y violeta, pero no esos dos. | — | Mismo criterio para `sky-*` y `amber-100` (solo tema claro; el oscuro no cambia): 6,5:1 y 5,44:1. E2E V14.2b y V14.8b miden el contraste y fallaron antes de corregir. |

### Contrato de versión del cuestionario frente a revisión de respuestas (EVAL.5)

Tres números distintos que no se confunden: **versión de la app** (código publicado), **versión del cuestionario**
(`private.genesis_nutrition_questionnaire_version()` = 2; cambia solo si cambian las preguntas necesarias) y **revisión de la
respuesta** (cada respuesta guardada, inmutable, con su origen). Lo que «falta» no se deduce del número de versión sino de la
regla `private.genesis_nutrition_answers_missing` aplicada a la última respuesta; el cliente tiene la regla espejo y el servidor
decide.

| Requisito | Estado antes de EVAL.5 | Evidencia ahora |
|---|---|---|
| Publicar una versión nueva de la app no pide nada | Ya implementado (EVAL): nada depende de la versión de la app | E.7 (suite EVAL); E2E V14.1: una respuesta completa sin versión registrada no muestra ningún formulario |
| Una actualización cosmética del cuestionario no solicita evaluación | Ya implementado: el resumen usa la regla, no el número | Q.1 y Q.1b: versión 3 sin pregunta nueva → mismo siguiente paso, nada falta, ninguna solicitud ni aviso, encuesta no reabierta, respuestas y plan intactos |
| Una pregunta nueva necesaria pide **solo** lo que falta | **Parcial**: solo la actividad tenía formulario propio; lo demás exigía una reevaluación completa | Q.2 y Q.2b: falta solo el dato nuevo, sin solicitud ni aviso automáticos; Q.3–Q.3d: `COMPLETE_MISSING` crea la revisión nueva (`MISSING_UPDATE`, versión vigente), conserva el resto y la revisión anterior, el plan seleccionado (misma versión y revisión de selección) y crea la tarea de propuesta; E2E V14 (cuatro datos que faltan, solo esos en pantalla y en la petición) y F2 X.15b |
| Conserva respuestas y plan vigente | Sí para la actividad | Q.3b–Q.3c, Q.5c, Q.8 (la actividad heredada conserva su marca), V14.5–V14.6 |
| Peticiones manipuladas | — | Q.2c–Q.2h (reescribir un dato que no falta, carga vacía, valor fuera de la regla, valor no escalar, revisión antigua, el coach en lugar del atleta), Q.2i (nada cambió), Q.5b (solo una parte de lo que falta), Q.1c (`NOTHING_MISSING`) y Q.9: siempre con código propio |
| Un solo canal y concurrencia | — | Q.6–Q.6c (`REASSESSMENT_OPEN`, `GOAL_CHANGE_OPEN`, encuesta reabierta → `STALE`); carreras 7.1–7.3 en Docker (dos pestañas: una gana, otra `STALE`; frente a reevaluación o cambio de objetivo: sin interbloqueo y un solo canal); E2E V14.8 (pestaña antigua) |

EV-15 en el servidor (A.*): solo nutrición con entrenamiento vacío (A.1, A.1b), interfaz anterior (A.2), solo entrenamiento
(A.3, A.3b), ambos (A.4), módulos vacíos o ausentes (A.5a–A.5i y A.5z), 28 valores manipulados en módulos solicitados (A.6,
A.6b), claves inyectadas (A.7, A.7b), carga > 12 000 caracteres (A.8), números JSON (A.9), coach, revisión antigua y otro
atleta (A.10–A.10c), fila anterior con módulos no pedidos (A.11), base de entrenamiento con vacíos y tipos raros (A.12),
reproducción del plegado de constantes (A.12b) y ningún `22P02` (A.13).

## 2. Matriz completa de controles

Generada desde el código con `node tools/audit/controls-inventory.mjs --refresh-catalog` (AST de cada `.jsx`, manejadores
seguidos hasta servicios, permisos leídos del catálogo real de revisión en solo lectura):

- [controls-inventory-2026-12-04.csv](controls-inventory-2026-12-04.csv): **429 controles** (425 antes de EVAL.5; los
  nuevos son el formulario de datos que faltan), todas las columnas pedidas
  (perfil; ruta; ubicación; tipo; texto ES/EN; data-testid; visibilidad; acción/manejador; destino/RPC; datos que lee y
  modifica; permiso del servidor; estados de entrada/salida; confirmación; error; duplicidad; evidencia; decisión y motivo).
- [controls-inventory-2026-12-04.md](controls-inventory-2026-12-04.md): resumen por perfil y decisión, tabla de las 67
  decisiones manuales, controles no ejecutados por pantalla y límites del método. Regenerado con el catálogo de revisión
  con EVAL.5 instalada; 127 controles nombrados en arneses E2E.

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
| «Enviar evaluación al coach» (atleta) | Enviaba también los módulos no pedidos vacíos: fallaba con solo nutrición o solo entrenamiento (EV-15) | CORREGIR | Envía solo los módulos solicitados y el servidor valida y guarda solo esos aunque reciba otros (EVAL.5). El resumen del coach muestra solo los módulos solicitados. |
| «Guardar mi actividad» cuando faltaba la actividad | Formulario solo de actividad (F2); otros datos nuevos exigían reevaluación completa | CONSOLIDAR | «Guardar los datos que faltan»: un formulario universal con solo los datos que pide el servidor (`COMPLETE_MISSING`). «Guardar mi actividad» queda solo para cambiar una actividad heredada. |
| «Completa tu actividad» (panel del atleta) | Solo hablaba de la actividad | ACLARAR | «Completar los datos que faltan», hacia El Arquitecto. |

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
los datos que faltan, cambio de objetivo abierto) se informan sin bloquear la plataforma.

**Datos que faltan (EVAL.5).** Si el cuestionario vigente necesita algo que la última respuesta no tiene, El Arquitecto muestra
qué falta y un formulario con **solo** esos campos («Guardar los datos que faltan»); no repite la encuesta. Al guardar se crea
una revisión nueva (origen «Datos que faltaban») y se prepara la propuesta como de costumbre; las demás respuestas, las
revisiones anteriores y el plan vigente no cambian. Con una reevaluación o un cambio de objetivo abiertos, el formulario no se
ofrece (un solo canal). El coach ve en Nutrición qué falta, que el atleta puede completarlo él mismo y, después, el origen y la
versión de la revisión.

## 7. Compatibilidad con usuarios existentes y futuros

- **Sin migración de datos:** ninguna tabla ni fila cambia. Respuestas, revisiones, propuestas, versiones, planes, fotos,
  objetivos, programas e historial se conservan. Una respuesta antigua no se recalcula ni se marca inválida: solo se informa
  qué dato nuevo falta.
- **Nueva versión de la app ≠ nueva pregunta:** la versión del cuestionario (2) es independiente; un cambio cosmético no la
  cambia y no pide nada. Si el cuestionario cambia, cada revisión conserva la versión respondida y la precarga reutiliza lo
  válido. No hay envíos masivos: toda solicitud es individual del coach asignado y respeta la licencia.
- **Orden de publicación seguro:** servidor primero. La interfaz anterior (`37b6d26`) contra el servidor con EVAL pasó
  encuesta, reevaluación, F1 33/33 y F2 42/42 en revisión; la interfaz nueva necesita el servidor con EVAL.
- **EVAL.5 compatible hacia atrás:** el envío de la interfaz anterior (todos los módulos con valores por defecto) sigue
  aceptándose y se guarda solo lo solicitado (A.2); comidas y sesiones como número JSON se aceptan (A.9); una solicitud
  guardada antes con módulos no pedidos se aprueba y no se usa lo no pedido (A.11); `SAVE`, `RESET` y `UPDATE_ACTIVITY` no
  cambian de contrato. Si EVAL.5 se revirtiera con la interfaz nueva publicada, completar solo la actividad usa la acción
  anterior (unitaria); otros datos que faltan mostrarían un error accionable.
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
| E2E alojada de EVAL (revisión, navegador real, paquete de esta rama compilado en local) | **53/53** (incluye V13, regresión de EV-15), red 0 peticiones a producción, sin errores de página, limpieza 0/0/0/0/0/0/0 (EVAL.3; el archivo `eval-hosted-e2e.json` contiene ahora la corrida local de EVAL.6, 66/66) |
| Encuesta, plan efectivo y «Actualizar evaluación» (`nutrition-survey-browser`, actualizado a los controles consolidados) | PASS (3/3 bloques; cuentas sintéticas borradas) |
| Regresión F2 alojada con la interfaz nueva (paquete local) | **41/41** (K0.S solo existe con paquete servido), limpieza 0 |
| Regresión F1 alojada con la interfaz nueva (paquete local) | Primero **detectó EV-15** (fallo real del envío solo de nutrición, sección D); tras la corrección **32/32** (K0.S solo con paquete servido), limpieza 0 |
| **Paquete servido por el Worker de revisión** (`70129d1`, comprobado por `version.json` en cada arnés: K0.S) | EVAL **53/53**, encuesta PASS, F1 **33/33**, F2 **42/42**; limpieza 0 en todas |

EVAL.5 (EV-15 en el servidor, datos que faltan y contraste del tema claro):

| Ámbito | Resultado |
|---|---|
| Suite SQL `20_answers_contract` en Docker | **56/56**; sin la migración **27/56** (detecta EV-15 y el hueco del contrato) |
| Directorio `evaluation` (EVAL + EVAL.5) en Docker y en revisión | **125/125** en ambos |
| Ciclo aplicar / reaplicar / revertir / revertir / divergencia / sin EVAL / reaplicar | **11/11**, huella exacta de EVAL al revertir, sin cambios de datos (`docker-answers-migration-cycle.json`) |
| Concurrencia real (sesiones psql) | **13/13** (`docker-concurrency.json`): las 10 de EVAL + 7.1 dos pestañas completan (una gana, otra `STALE`), 7.2 frente a reevaluación (6 de 10 completó primero) y 7.3 frente a cambio de objetivo (8 de 10), sin interbloqueos |
| Regresiones SQL con EVAL.5 en Docker y en revisión | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, push 29 (todas correctas en ambos) |
| Instalación en revisión | ensayo (huella idéntica a Docker) → aplicación → registro con sha256 `ec847939…`; historial **96 → 97** |
| `npm run verify` | lint, 20 verificadores, **166/166** unitarias y build |
| E2E EVAL, paquete local | **66/66** (V14 completo, V14.2b/V14.8b contraste) |
| E2E EVAL contra el paquete servido `e115cef` (sin la corrección de contraste) | 64/66: **V14.2b y V14.8b fallan** (1,02:1 y 1,22:1) → EV-17 (`eval-hosted-e2e-served-e115cef-contrast.json`) |
| F2 y F1, paquete local | F2 **41/41** (X.15b por `COMPLETE_MISSING`), F1 **32/32** |
| Paquete servido `e115cef` | encuesta PASS, F1 **33/33**, F2 **42/42** |
| **Paquete servido `d29a376`** (candidato; K0.S en cada arnés, banderas de Trainer Pro V2 e invitaciones en `false`) | EVAL **66/66** (`eval-hosted-e2e-served.json`), F2 **42/42**, F1 **33/33**, encuesta PASS, tema y marca PASS (claro en las cuatro apps del atleta), F4 **24/24**; limpieza 0 en todas |

Cobertura nueva: S0b (el servidor indica exactamente lo que falta), V4.1 (con reevaluación abierta no hay formulario de datos
que faltan), V14.1 (respuesta completa: nada que pedir), V14.2–V14.9 (solo los cuatro datos que faltan en pantalla y en la
petición, botón deshabilitado hasta completar, revisión 2 `MISSING_UPDATE` desde la 1 con sus campos y versión 2, revisión 1
intacta, plan/objetivo/semáforo intactos, siguiente paso actualizado, pestaña antigua móvil con mensaje accionable y sin
revisión extra, origen y versión visibles para el coach), F2 X.15b (con origen y campos enviados).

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
la cuenta. Docker `genesis-f4` queda con EVAL y EVAL.5 instaladas (huella `eval5`); las carreras de concurrencia dejan 0 filas
de prueba. La suite de push se copió temporalmente desde la rama de PUSH-ST para ejecutarla y se retiró después.

## 10. Commits, rama y PR

Rama `feat/reevaluation-continuity-20261204` (desde `main` = `7d4a1c5`), publicada en `origin`:

| Commit | Contenido |
|---|---|
| EVAL.1 `9101a69` | Servidor: migración `20261204230000` y su reversión, suite SQL, ciclo y concurrencia |
| EVAL.2 `e2c0029` | Interfaz: «Actualizar evaluación», siguiente paso, precarga, semáforo, textos ES/EN |
| EVAL.3 `70129d1` | EV-15, apertura automática del panel, pestaña antigua, explicación de «Aprobar», 13 correcciones de accesibilidad, arneses, inventario, lote `eval` e informe |
| EVAL.4 `4297ad5` | Aceptación sobre el paquete servido `70129d1` (solo documentación) |
| EVAL.5 `e115cef` | EV-15 en el servidor y datos que faltan: migración `20261204234500` y su reversión, suite `20_answers_contract`, ciclo, carreras 7.1–7.3, formulario universal, textos ES/EN, unitarias, arneses, instalador de revisión y lote `eval` con dos migraciones |
| EVAL.6 `d29a376` | Contraste del tema claro (EV-17), comprobación de contraste en V14, inventario regenerado |
| EVAL.7 `56ee006` | Informe, continuidad y mapa (solo documentación); candidato publicado |
| EVAL.8 `2e196f0` | Publicación del servidor en producción, compatibilidad de la interfaz actual, puerta de F5 (solo documentación) |
| Merge `bbcd99e` | PR #7 en `main` (merge commit, árbol = `2e196f0`) |
| EVAL.9 | Publicación de la interfaz y verificación de producción (solo documentación, rama `docs/eval-publication-20261204`) |

PR: esta sesión no tiene integración con GitHub. Diego lo abre desde
https://github.com/diegoenrique1122/genesis-suite/compare/main...feat/reevaluation-continuity-20261204?expand=1 con el
cuerpo de `publication/pr-body.md`. El servidor ya está publicado (sección 13), así que puede fusionarse en cuanto el CI esté en verde.
**Publicado:** PR #7, merge commit `bbcd99e` (sección 13.7).

## 11. Plan de publicación y recuperación (aprobado el 4 dic; servidor ejecutado, sección 13)

1. **Aprobación expresa** de este resultado.
2. **Respaldo fresco** de producción (`tools/release/backup.mjs` y `storage-backup.mjs`) y ensayo de restauración
   (`restore-rehearse.mjs`).
3. **Ensayo del lote** sobre ese respaldo: `node tools/release/rehearse-batch.mjs --batch eval` (dos migraciones en orden,
   fijadas por sha256: EVAL `6cba73bb…` / reversión `377ab14e…` y EVAL.5 `ec847939…` / reversión `74810fa0…`; suites F0, F1,
   F2, F3, F4, EVAL y `20_answers_contract`; revertir cada paso = estado anterior).
4. **Servidor primero:** `apply-batch.mjs --batch eval` (preflight → apply → register → status). Historial **89 → 91** (si
   PUSH-ST se publica antes, la referencia pasa a 90 → 92 y se repite el ensayo). La interfaz publicada sigue funcionando: EVAL.5
   acepta el envío de la interfaz anterior.
5. **Interfaz:** Diego fusiona el PR; Workers Builds publica `main`; verificación del paquete servido y del recorrido.
6. **Recuperación:** interfaz → volver al despliegue anterior del Worker o revertir el merge; servidor, en orden inverso →
   `supabase/rollbacks/20261204234500_genesis_evaluation_answers_contract.revert.sql` (devuelve la huella exacta de EVAL; ciclo
   11/11) y, si hace falta, `supabase/rollbacks/20261204230000_genesis_evaluation_continuity.revert.sql`; retirar cada versión
   del historial. Ambas conservan las filas creadas mientras estuvieron aplicadas.

No hay campañas ni envíos masivos asociados a la publicación.

## 12. Estado del mapa y relación con F5

EVAL es una corrección transversal de continuidad (capas C–E) y de controles; no es F5. **F5 sigue sin iniciar.** Huecos de
entrenamiento documentados para el lote F5, sin implementarlos: la programación de entrenamiento no es personalizada de
extremo a extremo (el motor actual se conserva); «Enviar al Coach para Auditoría» de Trainer Pro no comprueba filas
afectadas; los datos de entrenamiento de la reevaluación se guardan y se muestran al coach, pero no alimentan aún una rutina.

## 13. Publicación en producción (4 de diciembre de 2026)

Aprobada por Diego el 4 dic (encargo de publicación y cierre). Regla aplicada: solo un bloqueante demostrado detiene el lote.
**No apareció ningún bloqueante.** Evidencias: `docs/audits/evaluation-continuity-2026-12-04/publication/`.

### 13.1 Candidato

| Comprobación | Resultado |
|---|---|
| Rama y SHA | `feat/reevaluation-continuity-20261204` = `56ee006`, igual en local y en `origin`; árbol limpio |
| Base | `main` = `7d4a1c5`; la rama parte de ahí (sin divergencia) |
| Producto frente a `d29a376`, aceptado sobre el paquete servido | Idéntico: desde `d29a376` solo cambia `docs/` |
| Secretos y datos personales en el diff frente a `main` | 0: sin claves, JWT, correos ni UUID |
| Migraciones | 2 archivos nuevos y 2 reversiones; sha256 = lote `--batch eval`; sin cambios desde su instalación en revisión; revisión registra ambas con el mismo sha256 |
| Configuración | `package*.json`, `vite.config.js`, `wrangler.jsonc`, `index.html`, `public/`, `scripts/hosting` y `.github` sin cambios frente a `main` |
| Banderas | `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` en `false` en producción y revisión (`version.json`) |
| `npm run verify` en `56ee006` | lint, 20 verificadores, 166/166 unitarias y build (`publication/verify-tip-56ee006.txt`) |
| Interfaz que sirve hoy producción (`7d4a1c5`) con el servidor EVAL + EVAL.5 de revisión (paquete compilado en local, sus propios arneses) | F1 **32/32** (incluye la reevaluación enviada por la interfaz antigua), F2 **41/41** (incluye `UPDATE_ACTIVITY`), encuesta PASS; limpieza 0 (`publication/compat-old-ui-7d4a1c5-*`) |

La última fila cierra la única compatibilidad que antes solo estaba probada en SQL (A.2). Hasta que se fusione el PR,
producción combina esa interfaz con el servidor nuevo.

### 13.2 Respaldo y ensayo sobre la copia de producción

- **Copia de trabajo.** `C:\Users\diego\genesis-closure-prod`, desacoplada en `56ee006` y con el CLI enlazado a `kfcprkjhlcimdfcxputm`.
- **Estado previo leído.** Historial 89, la última D13. PUSH-ST no está en producción, así que el lote 89 → 91 no necesitó ajustes.
- **Respaldo `C:\Users\diego\genesis-backups\prod-eval-20261204`.**
  - Ubicación y acceso: fuera del repositorio; ACL solo de SYSTEM y la cuenta de Diego; sin herencia y sin indexar.
  - Contenido: 6 archivos, 56 tablas y 943 filas, sin cambios durante el volcado.
  - Manifiesto: sha256 `83110f62…` (`publication/prod-backup-manifest.json`).
  - Storage no se copió: las migraciones no tocan Storage ni Auth, igual que en D13.
- **Deriva frente a `prod-d13-20261204`.** Solo D13 (el catálogo actual es exactamente el estado final ensayado de D13) y el uso real en dos tablas (`publication/prod-drift-since-d13-backup.txt`).
- **Restauración en el laboratorio desechable `genesis-restore`.** 56/56 tablas idénticas y catálogo idéntico.
- **Ensayo `rehearse-batch --batch eval` sobre esa copia:**
  - las dos migraciones no crean ni cambian ninguna tabla ni fila;
  - suites **527/527**: F0 117, F1 24, F2 107, F3 62, F4 92, EVAL 69 y contrato 56; residuos 0;
  - revertir cada paso devuelve el estado anterior, y al final la base con los datos del respaldo;
  - la reaplicación da huellas idénticas.

La huella esperada queda ligada a producción, al manifiesto y a `56ee006`
(`publication/prod-rehearsal-expected-fingerprint-eval.json`). No se usaron huellas de revisión: revisión tiene PUSH-ST y
cuenta una función más.

### 13.3 Servidor en producción

Se ejecutó `tools/release/apply-batch.mjs --batch eval` desde esa copia, paso a paso (`publication/prod-apply-log.txt`):

| Paso | Resultado |
|---|---|
| Preflight | historial 89 · lote 0/2 · catálogo = estado ensayado |
| EVAL `20261204230000` | ensayo en transacción revertida con huella **idéntica** al ensayo sobre el respaldo → aplicada, catálogo = estado ensayado → registro ensayado y realizado: 1 sentencia, sha256 `6cba73bb…`, historial **90** |
| EVAL.5 `20261204234500` | ensayo idéntico → aplicada, catálogo = estado ensayado → registrada: 1 sentencia, sha256 `ec847939…`, historial **91** |
| Estado final | lote 2/2 · catálogo = estado final ensayado (`publication/prod-status-after-server.txt`) |

Verificación posterior:
- Datos de personas: **56/56 tablas idénticas al respaldo** (`publication/prod-data-after-server.txt`).
- Bloqueo de Netlify: **8/8** antes y después (`publication/prod-netlify-gate-after-server.txt`).
- Registros de Postgres desde las 21:00 UTC: ningún error nuevo. Solo aparecen `GENESIS_MOVED` del bloqueo, el cron de push y las dos migraciones.
- No se reaplicó ninguna versión ni se editó ninguna migración instalada.

### 13.4 Interfaz: PR

- **Sin vía disponible en esta sesión.** No hay integración de GitHub y `gh` no está instalado. No se leyeron credenciales de Git.
- **CI.** Solo se ejecuta al abrir un PR o con un push a `main`. La API pública confirmó que la rama no tenía PR.
- **Cuerpo del PR.** Preparado en `publication/pr-body.md`.
- **Paso de Diego:**
  1. Abrir https://github.com/diegoenrique1122/genesis-suite/compare/main...feat/reevaluation-continuity-20261204?expand=1.
  2. Pegar el cuerpo preparado.
  3. Esperar el CI en verde.
  4. Fusionar con **merge commit**, sin squash ni rebase, y conservar la rama.
- **Después del merge**, Workers Builds publica `main` en `genesis-os` y se verifica, sin cuentas:
  - SHA servido en `version.json` = commit de merge;
  - `npm run verify:cloudflare:served -- --target production --commit <merge>`;
  - `served-sw-browser.mjs --production-public`;
  - `public-secret-scan.mjs`;
  - historial 91 y catálogo = estado final ensayado;
  - datos frente al respaldo;
  - bloqueo de Netlify.

  Los resultados se documentan en un único commit posterior de documentación; no se despliega de nuevo solo para actualizar un SHA.

### 13.5 Laboratorio y respaldos

- **Laboratorio `genesis-restore`** (la copia de producción) retirado con `supabase stop --no-backup`: 0 contenedores, 0 volúmenes y 0 redes. No se usó `docker system prune` ni `docker volume prune`; las pilas `genesis-a25`, `genesis-f0`, `genesis-f3`, `genesis-f4` y `genesis-local-lab` siguen intactas.
- **Respaldos.** `prod-eval-20261204` está íntegro (6/6 archivos = manifiesto) y se conserva, igual que los anteriores.
- **Copia temporal `genesis-eval-compat`** (`7d4a1c5`, usada para la compatibilidad), retirada. No se tocaron otros worktrees ni stashes.

### 13.6 Lista de cierre

| Paso | Estado |
|---|---|
| Candidato, `verify`, compatibilidad de la interfaz actual | Hecho |
| Respaldo, restauración y ensayo | Hecho |
| Servidor 89 → 91 y verificación posterior | Hecho |
| Laboratorio retirado y respaldos conservados | Hecho |
| PR abierto, CI en verde y merge | Hecho por Diego: PR #7, CI en verde, merge commit `bbcd99e` |
| Despliegue de `genesis-os` y SHA servido | Hecho: sirve `bbcd99e`; verificación posterior correcta (sección 13.7) |
| Recorrido autenticado de Diego sin guardar cambios | Opcional, Diego. Lista en el estado final |

### 13.7 Interfaz publicada: PR #7 y verificación de producción

- **PR #7.** «Unifica evaluación y propuesta nutricional para atletas nuevos y existentes», abierto y fusionado por Diego a las
  21:48 UTC.
  - Merge commit `bbcd99eac4396779e318b36f39dc80c8df705ec3`, con padres `7d4a1c5` y `2e196f0`. La rama se conserva en `origin`.
  - El árbol del merge es idéntico al de la punta del PR `2e196f0` (`fda258b1…`); el producto es `d29a376`, el aceptado en revisión.
- **CI.** El del PR (`47431819321`) y el del push del merge (`47432223956`) terminaron en *success*.
- **Despliegue.** Workers Builds compiló `main` a las 21:49:45 UTC. `version.json` del dominio oficial sirve `bbcd99e`, con
  `dirty: false` y las banderas en `false`.

Verificación posterior, sin cuentas ni escrituras (`publication/post-deploy/`):

| Comprobación | Resultado |
|---|---|
| Paquete servido (`verify:cloudflare:served --target production --commit bbcd99e…`) | **16/16**: commit y meta, 54 módulos sin faltantes, destino producción, banderas apagadas, sin secretos, rutas profundas y service worker sin caché |
| Service worker y rutas profundas en navegador (`served-sw-browser --production-public`) | **13/13**, sin errores de página |
| Escaneo público de secretos | 56 archivos: 0 claves y 0 referencias IA |
| Interfaz EVAL en el paquete servido | **5/5** textos: «Actualizar evaluación», «Guardar los datos que faltan», «Datos que faltaban», `COMPLETE_MISSING` y `NUTRITION_SURVEY_NOTHING_MISSING`. Solo aparece el ref de producción |
| Servidor | historial 91, lote 2/2 y catálogo = estado final ensayado; filas con el sha256 exacto |
| Datos de personas | **56/56** tablas idénticas al respaldo `prod-eval-20261204` |
| Bloqueo de Netlify | **8/8** |
| Registros de Postgres desde las 21:40 UTC | sin errores; solo `GENESIS_MOVED` y el cron de push |

**Aceptación.** La aceptación autenticada se hizo en revisión, con cuentas sintéticas y sobre el mismo producto: EVAL 66/66,
F1 33/33, F2 42/42, F4 24/24, encuesta y tema. Cubre nutrición sola, entrenamiento solo, ambos, datos que faltan,
interrupción (pestaña antigua), concurrencia, permisos y conservación de respuestas y plan. **No hubo aceptación autenticada
en producción:** no se usaron cuentas de atletas ni se escribió nada.

**Recuperación (no usada).**
- Interfaz: volver al despliegue anterior del Worker (`7d4a1c5`) o revertir el merge.
- Servidor: las reversiones en orden inverso (sección 11).

## 14. Puerta de entrada a F5 (lote de diciembre)

F5 del lote = **Trainer Pro: sustituciones auditadas y alertas deterministas de fatiga/MRV en déficit**. No es la F5
histórica del mapa («Arquitecto y nutrición»). **No se ha iniciado.** Inventario de solo lectura (código de `56ee006` y
recuentos de producción y revisión):

| Pieza | Estado actual | Para F5 |
|---|---|---|
| Contrato D4 de sustitución (`schema_version: 2`, `substitution.executed_name`) | En el catálogo de producción y revisión. El índice sigue al ejercicio prescrito y v1 rechaza `substitution` | Reutilizar |
| Interfaz v2 (omitir series, omitir restantes, sustituir) | Existe detrás de `VITE_TRAINER_PRO_V2_WRITE=false` en producción y revisión. Sin v2 no se registra ninguna sustitución | Reutilizar; encenderla exige decisión |
| Resumen de ejecución (`workoutPerformanceData.js`) e informe del coach | Distingue completadas, omitidas y sin registrar | Reutilizar |
| Taxonomía del catálogo (`coachExerciseCatalog.js`) | Grupo muscular, región, equipo y patrón para los nombres del generador; los ejercicios personalizados no tienen grupo | Completar el mapeo de personalizados y sustitutos |
| Equivalencias y sobrecarga progresiva (`TrainerProEngine.js`) | Para el ejercicio prescrito | Completar: progresión propia del sustituto (D4 la dejó fuera) |
| Auditoría de la sustitución | D4 solo guarda `executed_name`. No guarda quién, cuándo ni el motivo, ni hay política de corrección | Falta |
| Volumen semanal por grupo a partir de series ejecutadas | No existe | Falta |
| Referencia de MRV por grupo y nivel | No existe | Falta: fuente y valores, de Diego |
| Regla de «déficit» | No existe. Entradas disponibles: objetivo (F1) y plan efectivo (F2) | Falta: definición, de Diego |
| Alertas deterministas y canal | Canal disponible: colas de «Hoy» del coach (F4) | Faltan las reglas y su lugar en «Hoy» |
| Datos para calibrar | Producción: 0 sesiones de entrenamiento, 5 programas activos y 0 métricas diarias. Revisión: 2 sesiones | Sin historial real |
| `src/services/syncWearableData.js` | Genera fatiga simulada al azar; nadie lo importa | No usarlo como fuente de alertas |

La generación personalizada completa de entrenamiento **no** está especificada para esta F5 y no se da por incluida.

**Decisiones mínimas de Diego:**
1. Escritura v2: si se enciende, dónde y cuándo (primero revisión). Sin ella, las sustituciones no se registran.
2. MRV: fuente y valores por grupo y nivel, con validación profesional.
3. Definición y umbral de «déficit».
4. Destinatarios y lugar de las alertas (por ejemplo, solo el coach, en «Hoy»).
5. Trazabilidad de la sustitución: campos (quién, cuándo, motivo) y si el atleta puede corregir una sesión guardada.

**Primer bloque propuesto, F5.1, sin encender v2 ni inventar umbrales.** Es el contrato del volumen ejecutado por grupo
muscular y de la trazabilidad de la sustitución:
- inventario y contrato en Docker y revisión;
- cálculo determinista de series ejecutadas por grupo y semana, con sustitutos y ejercicios personalizados;
- la sustitución con sus campos de auditoría, según la decisión 5;
- pruebas SQL y unitarias.

Las alertas de MRV en déficit van en un bloque posterior, cuando existan las decisiones 2 a 4.

**Push.** No es dependencia técnica de F5: las alertas van a «Hoy» dentro de la app. Sigue como pendiente separado: PUSH-ST
no publicado y entrega y clic sin probar. **No se declara probado.** **Google:** A1 eliminada; A2 no localizada activa en
los proyectos revisados.

## Estado final (4 de diciembre de 2026): PUBLICADO CON ACEPTACIÓN MANUAL PENDIENTE

- **Cerrado técnicamente:**
  - servidor publicado (89 → 91) e interfaz publicada (PR #7, `bbcd99e`), ambos verificados en producción;
  - datos de personas intactos;
  - laboratorio con la copia de producción retirado y respaldos conservados.
- **Aceptación manual pendiente.** La hace Diego, es opcional y no guarda nada. En https://genesis-os.diegoenrique1122.workers.dev/:
  1. Como coach, abrir la ficha de un atleta → Nutrición. Ver el siguiente paso y, en las revisiones, el origen y la versión.
  2. Pulsar «Actualizar evaluación», revisar el alcance y la confirmación, y **cancelar**: no enviar nada a atletas reales.
  3. Comprobar esa pantalla en ES ↔ EN y con el tema claro.

  Anotar qué pantalla se abrió y qué se vio.
- **Backlog, no bloqueante:** `text-amber-300` (32 usos en otras pantallas) no se oscurece en el tema claro. Fase propuesta: la
  próxima pasada de accesibilidad.
- **Separados, sin cambios por EVAL:** push (PUSH-ST sin publicar; entrega y clic sin probar), Safari y dispositivos físicos, y O2.
- **Aviso para publicar PUSH-ST:** su migración `20261204170000` es anterior a las dos de EVAL, que ya están registradas en
  producción. Su lote (`batch-pst.mjs`) aún espera el historial 89 terminado en D13. Con el historial actual (91), `apply-batch`
  se detiene en el preflight (versiones posteriores al lote) y la guarda de registro `RELEASE_REGISTER_LATER_VERSION_PRESENT`
  lo impide. Antes de publicarlo hay que decidir cómo ordenar su versión y ajustar sus precondiciones a 91, sin editar
  migraciones instaladas, con ensayo sobre un respaldo nuevo. Responsable: el bloque de push. No afecta a EVAL.
- **F5 no se ha iniciado** (puerta en la sección 14). Este bloque no cambia el cierre de F4.

### Antecedente: estado tras publicar el servidor (antes del PR #7)

- **Servidor EVAL publicado y verificado en producción** (sección 13):
  - historial 89 → **91**, con `20261204230000` y `20261204234500` registradas con el texto probado;
  - catálogo = estado ensayado sobre el respaldo fresco;
  - datos de personas idénticos (56/56) y bloqueo de Netlify 8/8.
- **Interfaz:** candidato `56ee006`, con producto idéntico a `d29a376`, aceptado sobre el paquete servido en revisión. La
  interfaz actual de producción (`7d4a1c5`) funciona con el servidor nuevo (F1 32/32, F2 41/41, encuesta PASS). Falta
  **abrir y fusionar el PR**: en esta sesión no hay integración de GitHub, así que lo hace Diego (sección 13.4). Después, el
  despliegue y la verificación del SHA servido.
- **Laboratorio** con la copia de producción retirado; respaldos conservados e íntegros.
- **Recorrido autenticado de Diego, opcional y sin guardar nada**, en https://genesis-os.diegoenrique1122.workers.dev/ y
  tras el merge:
  - como coach: ficha de un atleta → Nutrición → «Actualizar evaluación» (ver el formulario y cancelar);
  - siguiente paso y origen y versión de las revisiones visibles.

  No enviar solicitudes a atletas reales.
- **Riesgo residual (backlog, no bloqueante):** `text-amber-300` (32 usos en otras pantallas) no se oscurece en el tema
  claro. Fase propuesta: la próxima pasada de accesibilidad.
- **Sin cambios por este trabajo:** Safari y dispositivos físicos sin probar; push (PUSH-ST sin publicar, entrega y clic
  sin probar) sigue como pendiente separado. **F5 no se ha iniciado** (puerta en la sección 14).

### Antecedente: estado antes de publicar (tras EVAL.5 y EVAL.6)

- **Candidato listo para publicar: `d29a376`.** `release/cloudflare-migration-f4` avanzó por avance rápido
  `70129d1 → e115cef → d29a376` y el Worker `genesis-os-review` sirve `d29a376` (árbol limpio; Trainer Pro V2 e invitaciones
  siguen en `false`). Contra ese paquete, en navegador real y con cuentas sintéticas borradas al final: EVAL 66/66, F2 42/42,
  F1 33/33, encuesta PASS, tema y marca PASS y F4 24/24. Base de revisión: EVAL y EVAL.5 instaladas y registradas (historial
  97, huella idéntica a la probada en Docker).
- **EV-15 cerrado también en el servidor** (EVAL.5): solo se validan y guardan los módulos solicitados; nutrición sola,
  entrenamiento solo, ambos, módulos vacíos y peticiones manipuladas probados (A.1–A.13); la interfaz anterior sigue
  funcionando. Esto sustituye la recomendación anterior de endurecer `training_base` en un lote posterior: ya está hecho, en
  una migración nueva, sin editar las instaladas.
- **Contrato del cuestionario:** lo cosmético ya era correcto (evidencia Q.1, E.7, V14.1); pedir solo lo que falta estaba
  limitado a la actividad y se completó de forma universal (`COMPLETE_MISSING`, Q.2–Q.9, V14, X.15b, carreras 7.1–7.3).
- **Hallazgo de las capturas (EV-17):** contraste del tema claro en los avisos del atleta; corregido y medido (V14.2b, V14.8b).
- **Producción sin cambios.** Solo lecturas: historial 89, última D13 (`20261204031242`), releído al cerrar; `main` = `7d4a1c5`.
  No se reinició, solicitó, preparó, modificó ni borró nada, y no se crearon cuentas QA.
- **Riesgo residual conocido, fuera de este alcance:** `text-amber-300` (32 usos en otras pantallas) tampoco se oscurece en el
  tema claro; no está en los recorridos modificados y no se cambió.
- **Pendiente de Diego:** aprobar este resultado; después, la secuencia de la sección 11 (respaldo, ensayo `--batch eval` con
  las dos migraciones, servidor 89 → 91 y PR). Safari y dispositivos físicos siguen sin probar. Ningún punto anterior
  pendiente (recorrido autenticado, prueba push, A2, publicación de PUSH-ST) cambia con este trabajo. F5 no se ha iniciado.

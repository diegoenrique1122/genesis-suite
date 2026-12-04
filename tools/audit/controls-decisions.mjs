// EVAL · Decisiones manuales del inventario de controles (revisión de código + pruebas). Cada entrada identifica controles por
// archivo y por data-testid, texto, tipo o manejador; lo que no está aquí queda «CONSERVAR (por defecto)» y el inventario lo dice.
// Decisiones: CONSERVAR / ACLARAR / CONSOLIDAR / REUBICAR / CORREGIR / RETIRAR / NO APLICA.
const CP = 'src/pages/ClientProfile.jsx';
const PR = 'src/components/ProtocolReassessmentPanel.jsx';
const NS = 'src/components/NutritionSurvey.jsx';
const NP = 'src/components/NutritionProposalPanel.jsx';
const NV = 'src/components/NutritionVersionsPanel.jsx';
const ND = 'src/components/NutritionDraftEditor.jsx';
const GC = 'src/components/GoalChangePanel.jsx';
const EA = 'src/pages/ElArquitecto.jsx';
const TP = 'src/pages/AppTrainerPro.jsx';

const SEMAFORO_STATES = 'NEW (solo inicial) → PENDING_AUDIT | APPROVED; PENDING_AUDIT ↔ APPROVED; nunca → NEW (GENESIS_ROUTINE_RESET_RETIRED)';
const REEVAL_STATES = 'sin solicitud → PENDING_ATHLETE → PENDING_COACH → APPROVED | REJECTED; PENDING_ATHLETE → CANCELLED (cancelar o reemplazar)';

export const DECISIONS = [
  // ------------------------------------------------------------------ semáforo y programa
  { file: CP, handler: /handleStatusChange/, decision: 'ACLARAR',
    why: 'Semáforo (Estado global): controla revisión y acceso al registro de entrenamientos. «Nuevo» retirado como destino (solo se muestra, deshabilitado, como estado inicial); el servidor rechaza volver a NEW; el texto explica que no reinicia evaluaciones, no borra planes ni cambia el objetivo. E2E V9.', states: SEMAFORO_STATES },
  { file: CP, testId: 'program-activate', decision: 'ACLARAR',
    why: 'Activar/renovar programa: el aviso dice ahora que activar no crea ni aprueba una dieta ni una rutina y remite a Nutrición y Entreno.', states: 'sin programa | vencido → ACTIVE (o programado); un programa abierto por atleta' },
  { file: CP, handler: /handleChangeAthletePlan/, decision: 'CONSERVAR',
    why: 'Estado/acceso del atleta (plan): cambia el plan contratado; los límites por licencia los aplica el servidor (F0). No toca evaluaciones ni planes.' },
  { file: CP, handler: /handleApproveRoutine/, decision: 'CONSERVAR',
    why: 'Aprueba la rutina editada (training_plan + APPROVED) con escritura comprobada (requireWrittenRow). Es la aprobación de la rutina, distinta del semáforo y de la evaluación.', states: 'NEW | PENDING_AUDIT → APPROVED' },
  { file: CP, handler: /setActiveTab\('(OVERVIEW|TRAINING|NUTRITION|DISCIPLINE|GALLERY|HISTORY)'\)/, decision: 'CONSERVAR', why: 'Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo».' },
  { file: CP, text: /^Eliminar (alerta|herramienta|serie)$/, decision: 'CORREGIR', why: 'Botón solo icono sin nombre accesible: se añadió aria-label (sin cambio visual).' },
  { file: CP, kind: /^img\(clicable\)$/, decision: 'CORREGIR', why: 'Foto que abre el original con clic pero no con teclado: rol de botón, tabIndex y Enter/Espacio (sin cambio visual).' },

  // ------------------------------------------------------------------ Actualizar evaluación (flujo único)
  { file: PR, text: /^Actualizar evaluación/, decision: 'CONSOLIDAR',
    why: 'Punto único para pedir datos nuevos en la misma cuenta (absorbe «Solicitar actualización nutricional» y el reinicio de encuesta). Se abre solo cuando el coach tiene algo que hacer.', states: REEVAL_STATES },
  { file: PR, testId: 'evaluation-open-nutrition', decision: 'CONSERVAR', why: 'Lleva al siguiente paso (preparar o revisar la propuesta) sin volver a preguntar. E2E V1.' },
  { file: PR, text: /^Ir a «Cambio de objetivo»$/, decision: 'CONSERVAR', why: 'Atajo al flujo propio de cambio de objetivo (no duplica la acción: abre y enfoca el panel existente).' },
  { file: PR, testId: 'reevaluation-compose', decision: 'CONSERVAR', why: 'Formulario de solicitud: motivo, alcance e indicaciones; exige confirmación previa.' },
  { file: PR, testId: 'reevaluation-review-request', decision: 'CONSERVAR', why: 'Confirmación previa obligatoria: atleta, alcance, motivo, datos a revisar, qué se conserva y estado del plan. E2E V3.' },
  { file: PR, testId: 'reevaluation-send', decision: 'CONSERVAR', why: 'REQUEST/REPLACE en el servidor; una sola solicitud abierta (bloqueo por atleta); pestaña antigua → mensaje accionable. E2E V3/V6.', states: REEVAL_STATES },
  { file: PR, text: /^Volver a (editar|la solicitud abierta)$/, decision: 'CONSERVAR', why: 'Vuelve al formulario sin enviar.' },
  { file: PR, testId: 'reevaluation-review-own', decision: 'CONSERVAR', why: 'Acción recomendada al atleta «Revisar mi evaluación»: abre el formulario con respuestas precargadas y foco en el primer campo. E2E V5.' },
  { file: PR, testId: 'reevaluation-athlete-form', decision: 'CONSERVAR', why: 'Formulario del atleta (precarga, datos que faltan resaltados).' },
  { file: PR, testId: 'reevaluation-submit', decision: 'CORREGIR', why: 'SUBMIT con revisión esperada; si la solicitud cambió en otra sesión se rechaza sin perder lo escrito (E2E V7). EV-15: enviaba también los módulos no pedidos vacíos y el servidor fallaba (22P02) con solo nutrición o solo entrenamiento; ahora envía solo los módulos solicitados (unitaria y E2E V13, regresión F1 D) y el servidor (EVAL.5) valida y guarda solo esos módulos aunque reciba otros (suite SQL A.1–A.13).', states: 'PENDING_ATHLETE → PENDING_COACH' },
  { file: PR, testId: 'reevaluation-approve', decision: 'CONSERVAR', why: 'Aprueba la evaluación: crea una revisión nueva (origen REASSESSMENT) sin tocar objetivo, semáforo ni plan vigente; prepara la propuesta como borrador. E2E V8.', states: 'PENDING_COACH → APPROVED' },
  { file: PR, text: /^No aprobar$/, decision: 'CONSERVAR', why: 'REJECT con nota; no crea revisión.', states: 'PENDING_COACH → REJECTED' },
  { file: PR, testId: 'reevaluation-replace', decision: 'CONSERVAR', why: 'Nuevo y justificado: no existía forma de corregir una solicitud abierta sin cancelar y volver a pedir (dos avisos). REPLACE cancela con nota y envía un solo aviso. E2E V6.', states: 'PENDING_ATHLETE → CANCELLED + PENDING_ATHLETE' },
  { file: PR, testId: 'reevaluation-cancel', decision: 'CONSERVAR', why: 'CANCEL de la solicitud abierta; conserva respuestas y planes.', states: 'PENDING_ATHLETE | PENDING_COACH → CANCELLED' },
  { file: PR, text: /^(Completar los datos que faltan|Abrir El Arquitecto)/, decision: 'CONSERVAR', why: 'Paso pendiente del atleta con acción concreta; no bloquea la plataforma.' },

  // ------------------------------------------------------------------ encuesta y propuesta
  { file: NS, testId: 'survey-request-evaluation', decision: 'CONSOLIDAR', why: 'Sustituye a «Solicitar actualización nutricional» (reabría la encuesta con RESET): lleva a «Actualizar evaluación» con el motivo nutricional preseleccionado. E2E V2 y nutrition-survey-browser.' },
  { file: NS, testId: 'survey-manual-draft', decision: 'ACLARAR', why: 'Antes «Preparar propuesta semanal» (se confundía con la propuesta automática): ahora «Crear borrador manual desde la encuesta». No aprueba nada.' },
  { file: NS, text: /^Revisar mi evaluación$/, decision: 'CONSOLIDAR', why: 'Con una reevaluación abierta El Arquitecto no ofrece un segundo formulario: remite al único canal. E2E V4.' },
  { file: NS, text: /^Enviar respuestas al entrenador$/, decision: 'CONSERVAR', why: 'Encuesta del alta o pedida por el coach; oculta mientras haya una reevaluación abierta (el servidor rechaza SAVE en ese caso).' },
  { file: NS, testId: 'own-proposal-retry', decision: 'CONSERVAR', why: 'Reintento de la tarea PREPARE/FULFILL cuando el navegador se cerró; la tarea persiste en el servidor.' },
  { file: NS, text: /^Guardar los datos que faltan$/, decision: 'CONSOLIDAR', why: 'EVAL.5 · Formulario universal de datos que faltan: pide solo lo que el cuestionario vigente necesita y la respuesta no tiene (survey.missing del servidor); sustituye, para ese caso, al formulario de solo actividad. COMPLETE_MISSING crea una revisión nueva (origen MISSING_UPDATE) y conserva las demás respuestas, las revisiones anteriores y el plan; otra pestaña recibe STALE. E2E V14, F2 X.15b, suite SQL Q.*, concurrencia 7.1–7.3.', states: 'respuesta con datos que faltan → revisión nueva completa (MISSING_UPDATE)' },  { file: NP, text: /^Preparar propuesta/, decision: 'CONSERVAR', why: 'Crea un borrador (READY / REVIEW_REQUIRED), nunca una aprobación. E2E V1.', states: 'sin propuesta | BLOCKED → PENDING → READY | REVIEW_REQUIRED' },
  { file: NP, text: /^Regenerar$/, decision: 'CONSERVAR', why: 'Explícita; conserva comidas fijadas (lo comprueba el servidor), fechas y zona del borrador.' },

  // ------------------------------------------------------------------ versiones del plan nutricional
  { file: NV, text: /ACTION_LABELS/, decision: 'ACLARAR', why: 'Editar / Enviar a revisión (auditoría) / Aprobar / Rechazar / Seleccionar: la confirmación de «Aprobar» explica ahora que el atleta no lo ve hasta seleccionar la versión dentro de su vigencia; «Seleccionar» ya lo explicaba.', states: 'DRAFT → PENDING_REVIEW → APPROVED | REJECTED; APPROVED → seleccionada → efectiva dentro de su vigencia' },
  { file: NV, text: /SCHEDULE_LABELS/, decision: 'CONSERVAR', why: 'Programar / Cancelar programación / Repetir semana: fechas validadas en el servidor.' },
  { file: NV, text: /^Repetir y programar$/, decision: 'CONSERVAR', why: 'Repetir semana crea una versión NUEVA con el mismo contenido; no modifica la anterior.' },
  { file: ND, text: /^Guardar borrador$/, decision: 'CONSERVAR', why: 'Guarda con control de versión; si otro guardado ganó ofrece «Cargar la versión del servidor» (no sobrescribe un borrador editado).' },

  // ------------------------------------------------------------------ cambio de objetivo
  { file: GC, text: /^(Solicitar cambio de objetivo|Enviar evaluación al coach|Aprobar objetivo|No aprobar|Cancelar solicitud)$/, decision: 'CONSERVAR',
    why: 'Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal).', states: 'PENDING_ATHLETE → PENDING_COACH → APPROVED | REJECTED | CANCELLED' },

  // ------------------------------------------------------------------ El Arquitecto (heredado) y Trainer Pro
  { file: EA, text: /^Iniciar Recalibración$/, decision: 'CORREGIR', why: 'Ya no borra preferencias ni dieta previas (antes ponía food_preferences y custom_macros a null): solo actualiza el peso. E2E V10.' },
  { file: EA, text: /^Volver al Portal$/, decision: 'CORREGIR', why: 'Los modales heredados bloqueaban la plataforma sin salida: se añadió «Volver al Portal».' },
  { file: EA, text: /^Generar Mi Dieta y Enviar a Coach$/, decision: 'CONSERVAR', why: 'Motor heredado; solo aparece sin programa de nutrición y sin preferencias ni dieta previas.' },
  { file: EA, text: /^Cerrar$/, decision: 'CORREGIR', why: 'Botón solo icono sin nombre accesible: se añadió aria-label.' },
  { file: EA, kind: /^div\(clicable\)$/, decision: 'CORREGIR', why: 'Cabecera desplegable sin acceso por teclado: rol de botón, tabIndex, aria-expanded y Enter/Espacio.' },
  { file: TP, text: /Enviar al Coach para Auditoría/, decision: 'CONSERVAR',
    why: 'Solo con rutina NEW; el disparador de reauditoría admite NEW → PENDING_AUDIT. Observación para el lote F5 (no se cambia ahora): la escritura no comprueba filas afectadas (patrón requireWrittenRow).', states: 'NEW → PENDING_AUDIT' },
  { file: TP, text: /^Completar Día/, decision: 'CONSERVAR', why: 'Bloqueado hasta que el semáforo esté en Aprobado: es la función de acceso del semáforo.' },

  // ------------------------------------------------------------------ nombres accesibles en otras pantallas
  { file: 'src/pages/CoachNotifications.jsx', text: /^Eliminar aviso$/, decision: 'CORREGIR', why: 'Botón solo icono sin nombre accesible: se añadió aria-label.' },
  { file: 'src/pages/SuperAdminDashboard.jsx', kind: /^input\[(file|range)\]$/, decision: 'CORREGIR', why: 'Control sin etiqueta asociada: se añadió aria-label bilingüe.' },
];

// Coincidencia de una decisión con un control del inventario.
export function decisionFor(control) {
  return DECISIONS.find((d) => d.file === control.file
    && (!d.testId || d.testId === control.testId)
    && (!d.text || d.text.test(control.textEs))
    && (!d.kind || d.kind.test(control.kind))
    && (!d.handler || d.handler.test(control.handler))) ?? null;
}

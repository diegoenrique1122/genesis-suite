# Inventario de controles · 2026-12-04

Generado por `node tools/audit/controls-inventory.mjs` a partir del código de `esta rama`. La matriz completa (todas las columnas) está en [controls-inventory-2026-12-04.csv](controls-inventory-2026-12-04.csv).
Permisos leídos del catálogo de revisión (solo lectura, 2026-12-04T18:50:09.103Z).

- Controles: **429** en 43 archivos.
- Nombrados en un arnés e2e de navegador (por data-testid o texto exacto; la corrida concreta está en la evidencia): 127; nombrados solo en verificadores/unitarias: 5; sin prueba que los nombre: 297.
- Decisión manual: 67; automática (nombre accesible): 0; por defecto: 362.

| Perfil | Controles |
|---|---:|
| Atleta (alta inicial) | 18 |
| Atleta (app architect) | 14 |
| Atleta (app discipline) | 25 |
| Atleta (app hormonal; solo ATHLETE) | 14 |
| Atleta (app trainerPro) | 9 |
| Atleta (app trainerPro) · Coach (licencia) · Super Admin en modo coach · Atleta (app architect) · Atleta (app discipline) | 4 |
| Atleta (plan) · coach/Super Admin en modo atleta | 16 |
| Atleta (plan) · coach/Super Admin en modo atleta · Coach (licencia) · Super Admin en modo coach | 43 |
| Atleta (plan) · coach/Super Admin en modo atleta · Coach (licencia) · Super Admin en modo coach · Atleta (app hormonal; solo ATHLETE) | 1 |
| Atleta (plan) · coach/Super Admin en modo atleta · Coach (licencia) · Super Admin en modo coach · Super Admin | 9 |
| Autenticados (Super Admin, coach, atleta) | 14 |
| Coach (licencia) · Super Admin en modo coach | 184 |
| Coach (licencia) · Super Admin en modo coach · Atleta (app architect) | 27 |
| Público | 10 |
| Público · Público (registro de atleta) · Público (registro de coach) · Super Admin | 1 |
| Público (registro de atleta) | 3 |
| Público (registro de coach) | 3 |
| Super Admin | 30 |
| Todos | 4 |

| Decisión | Controles |
|---|---:|
| CONSERVAR | 406 |
| CORREGIR (hecho) | 14 |
| CONSOLIDAR | 5 |
| ACLARAR | 4 |

## Controles con decisión manual o hallazgo

| Ubicación | Texto ES | Destino/RPC | Confirmación | Evidencia | Decisión | Justificación |
|---|---|---|---|---|---|---|
| pages/ElArquitecto.jsx:407 | Iniciar Recalibración | / | no | cubierto por arnés e2e | CORREGIR (hecho) | Ya no borra preferencias ni dieta previas (antes ponía food_preferences y custom_macros a null): solo actualiza el peso. E2E V10. |
| pages/ElArquitecto.jsx:411 | Volver al Portal | /client | no | cubierto por arnés e2e | CORREGIR (hecho) | Los modales heredados bloqueaban la plataforma sin salida: se añadió «Volver al Portal». |
| pages/ElArquitecto.jsx:444 | Generar Mi Dieta y Enviar a Coach | / | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Motor heredado; solo aparece sin programa de nutrición y sin preferencias ni dieta previas. |
| pages/ElArquitecto.jsx:447 | Volver al Portal | /client | no | cubierto por arnés e2e | CORREGIR (hecho) | Los modales heredados bloqueaban la plataforma sin salida: se añadió «Volver al Portal». |
| pages/ElArquitecto.jsx:456 | Cerrar |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label. |
| pages/ElArquitecto.jsx:468 | Cerrar |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label. |
| pages/ElArquitecto.jsx:495 | Volver al Portal | /client | no | cubierto por arnés e2e | CORREGIR (hecho) | Los modales heredados bloqueaban la plataforma sin salida: se añadió «Volver al Portal». |
| pages/AppTrainerPro.jsx:390 | Enviar al Coach para Auditoría |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Solo con rutina NEW; el disparador de reauditoría admite NEW → PENDING_AUDIT. Observación para el lote F5 (no se cambia ahora): la escritura no comprueba filas afectadas (patrón requireWrittenRow). |
| pages/AppTrainerPro.jsx:764 | Completar Día {activeDay} / Bloqueado: Esperando Auditoría del Coach | genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_survey · genesis_nutrition_food_catalog | sí | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Bloqueado hasta que el semáforo esté en Aprobado: es la función de acceso del semáforo. |
| components/GoalChangePanel.jsx:39 | Solicitar cambio de objetivo | genesis_goal_change · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:39 | Solicitar cambio de objetivo |  | no | cubierto por arnés e2e | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:40 | Enviar evaluación al coach | genesis_goal_change · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:46 | Enviar evaluación al coach |  | no | cubierto por arnés e2e | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:49 | Aprobar objetivo | genesis_goal_change · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:49 | No aprobar | genesis_goal_change · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/GoalChangePanel.jsx:49 | Cancelar solicitud | genesis_goal_change · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Flujo propio de cambio de objetivo: el objetivo solo cambia al aprobar; no convive con una reevaluación nutricional abierta (un solo canal). |
| components/ProtocolReassessmentPanel.jsx:182 | Actualizar evaluación {` · ${uiText(statuses[request.status], locale)}`} / |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSOLIDAR | Punto único para pedir datos nuevos en la misma cuenta (absorbe «Solicitar actualización nutricional» y el reinicio de encuesta). Se abre solo cuando el coach tiene algo que hacer. |
| components/ProtocolReassessmentPanel.jsx:190 | Revisar mi evaluación |  | no | cubierto por arnés e2e | CONSERVAR | Acción recomendada al atleta «Revisar mi evaluación»: abre el formulario con respuestas precargadas y foco en el primer campo. E2E V5. |
| components/ProtocolReassessmentPanel.jsx:194 | Completar los datos que faltan / Abrir El Arquitecto | /client/arquitecto | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Paso pendiente del atleta con acción concreta; no bloquea la plataforma. |
| components/ProtocolReassessmentPanel.jsx:195 | Ir a «Cambio de objetivo» |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Atajo al flujo propio de cambio de objetivo (no duplica la acción: abre y enfoca el panel existente). |
| components/ProtocolReassessmentPanel.jsx:208 | Abrir Nutrición |  | no | cubierto por arnés e2e | CONSERVAR | Lleva al siguiente paso (preparar o revisar la propuesta) sin volver a preguntar. E2E V1. |
| components/ProtocolReassessmentPanel.jsx:209 | Ir a «Cambio de objetivo» |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Atajo al flujo propio de cambio de objetivo (no duplica la acción: abre y enfoca el panel existente). |
| components/ProtocolReassessmentPanel.jsx:213 | Revisar antes de enviar |  | sí | cubierto por arnés e2e | CONSERVAR | Formulario de solicitud: motivo, alcance e indicaciones; exige confirmación previa. |
| components/ProtocolReassessmentPanel.jsx:218 | Ir a «Cambio de objetivo» |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Atajo al flujo propio de cambio de objetivo (no duplica la acción: abre y enfoca el panel existente). |
| components/ProtocolReassessmentPanel.jsx:230 | Revisar antes de enviar |  | no | cubierto por arnés e2e | CONSERVAR | Confirmación previa obligatoria: atleta, alcance, motivo, datos a revisar, qué se conserva y estado del plan. E2E V3. |
| components/ProtocolReassessmentPanel.jsx:231 | Volver a la solicitud abierta |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Vuelve al formulario sin enviar. |
| components/ProtocolReassessmentPanel.jsx:247 | Confirmar reemplazo / Confirmar y enviar | genesis_protocol_reevaluation · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | REQUEST/REPLACE en el servidor; una sola solicitud abierta (bloqueo por atleta); pestaña antigua → mensaje accionable. E2E V3/V6. |
| components/ProtocolReassessmentPanel.jsx:248 | Volver a editar |  | no | cubierto por arnés e2e | CONSERVAR | Vuelve al formulario sin enviar. |
| components/ProtocolReassessmentPanel.jsx:254 | Enviar evaluación al coach | genesis_protocol_reevaluation · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Formulario del atleta (precarga, datos que faltan resaltados). |
| components/ProtocolReassessmentPanel.jsx:281 | Enviar evaluación al coach |  | no | cubierto por arnés e2e | CORREGIR (hecho) | SUBMIT con revisión esperada; si la solicitud cambió en otra sesión se rechaza sin perder lo escrito (E2E V7). EV-15: enviaba también los módulos no pedidos vacíos y el servidor fallaba (22P02) con solo nutrición o solo entrenamiento; ahora envía solo los módulos solicitados (unitaria y E2E V13, regresión F1 D) y el servidor (EVAL.5) valida y guarda solo esos módulos aunque reciba otros (suite SQL A.1–A.13). |
| components/ProtocolReassessmentPanel.jsx:289 | Aprobar evaluación | genesis_protocol_reevaluation · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Aprueba la evaluación: crea una revisión nueva (origen REASSESSMENT) sin tocar objetivo, semáforo ni plan vigente; prepara la propuesta como borrador. E2E V8. |
| components/ProtocolReassessmentPanel.jsx:289 | No aprobar | genesis_protocol_reevaluation · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | REJECT con nota; no crea revisión. |
| components/ProtocolReassessmentPanel.jsx:290 | Reemplazar solicitud |  | no | cubierto por arnés e2e | CONSERVAR | Nuevo y justificado: no existía forma de corregir una solicitud abierta sin cancelar y volver a pedir (dos avisos). REPLACE cancela con nota y envía un solo aviso. E2E V6. |
| components/ProtocolReassessmentPanel.jsx:291 | Cancelar solicitud | genesis_protocol_reevaluation · genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | CANCEL de la solicitud abierta; conserva respuestas y planes. |
| components/NutritionDraftEditor.jsx:211 | Guardar borrador | callback onSaved · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_survey · genesis_nutrition_food_catalog | no | cubierto por arnés e2e | CONSERVAR | Guarda con control de versión; si otro guardado ganó ofrece «Cargar la versión del servidor» (no sobrescribe un borrador editado). |
| components/NutritionDraftEditor.jsx:399 | Guardar borrador |  | no | cubierto por arnés e2e | CONSERVAR | Guarda con control de versión; si otro guardado ganó ofrece «Cargar la versión del servidor» (no sobrescribe un borrador editado). |
| components/NutritionProposalPanel.jsx:276 | Preparar propuesta / Reintentar | genesis_nutrition_survey · genesis_nutrition_proposal · genesis_get_effective_nutrition_plan · genesis_nutrition_food_catalog | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Crea un borrador (READY / REVIEW_REQUIRED), nunca una aprobación. E2E V1. |
| components/NutritionProposalPanel.jsx:282 | Regenerar | genesis_nutrition_survey · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_food_catalog | sí | cubierto por arnés e2e | CONSERVAR | Explícita; conserva comidas fijadas (lo comprueba el servidor), fechas y zona del borrador. |
| components/NutritionVersionsPanel.jsx:270 | {SCHEDULE_LABELS[action]} | genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | sí | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Programar / Cancelar programación / Repetir semana: fechas validadas en el servidor. |
| components/NutritionVersionsPanel.jsx:288 | {ACTION_LABELS[action]} |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | ACLARAR | Editar / Enviar a revisión (auditoría) / Aprobar / Rechazar / Seleccionar: la confirmación de «Aprobar» explica ahora que el atleta no lo ve hasta seleccionar la versión dentro de su vigencia; «Seleccionar» ya lo explicaba. |
| components/NutritionVersionsPanel.jsx:307 | Repetir y programar | genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_survey · genesis_nutrition_food_catalog | sí | cubierto por arnés e2e | CONSERVAR | Repetir semana crea una versión NUEVA con el mismo contenido; no modifica la anterior. |
| components/NutritionVersionsPanel.jsx:318 | Repetir y programar |  | no | cubierto por arnés e2e | CONSERVAR | Repetir semana crea una versión NUEVA con el mismo contenido; no modifica la anterior. |
| pages/ClientProfile.jsx:776 | {routineStatusOptions(routineStatus).map((option) => <option…} |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | ACLARAR | Semáforo (Estado global): controla revisión y acceso al registro de entrenamientos. «Nuevo» retirado como destino (solo se muestra, deshabilitado, como estado inicial); el servidor rechaza volver a NEW; el texto explica que no reinicia evaluaciones, no borra planes ni cambia el objetivo. E2E V9. |
| pages/ClientProfile.jsx:797 | General | pestaña OVERVIEW | no | cubierto por arnés e2e | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:798 | Entreno | pestaña TRAINING | no | cubierto por arnés e2e | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:799 | Nutrición y UI | pestaña NUTRITION | no | cubierto por arnés e2e | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:800 | Seguimiento | pestaña DISCIPLINE | no | cubierto por arnés e2e | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:801 | Galería | pestaña GALLERY | no | cubierto por arnés e2e | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:802 | Historial | pestaña HISTORY | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Pestañas del expediente; «General» aloja «Actualizar evaluación» y «Cambio de objetivo». |
| pages/ClientProfile.jsx:944 | Renovando programa... / Activando programa... / Renovar programa / Activar programa contratado | genesis_coach_activate_athlete_program | sí | cubierto por arnés e2e | ACLARAR | Activar/renovar programa: el aviso dice ahora que activar no crea ni aprueba una dieta ni una rutina y remite a Nutrición y Entreno. |
| pages/ClientProfile.jsx:964 | Plan Ignición Plan Evolución Plan Élite 360 |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Estado/acceso del atleta (plan): cambia el plan contratado; los límites por licencia los aplica el servidor (F0). No toca evaluaciones ni planes. |
| pages/ClientProfile.jsx:1044 | Eliminar alerta |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label (sin cambio visual). |
| pages/ClientProfile.jsx:1072 | Eliminar herramienta |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label (sin cambio visual). |
| pages/ClientProfile.jsx:1149 | Eliminar serie |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label (sin cambio visual). |
| pages/ClientProfile.jsx:1329 | Guardar Override y Aprobar Protocolo General |  | no | cubierto por arnés e2e | CONSERVAR | Aprueba la rutina editada (training_plan + APPROVED) con escritura comprobada (requireWrittenRow). Es la aprobación de la rutina, distinta del semáforo y de la evaluación. |
| pages/CoachNotifications.jsx:177 | Eliminar aviso |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Botón solo icono sin nombre accesible: se añadió aria-label. |
| components/NutritionSurvey.jsx:82 | Guardar los datos que faltan | genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_survey · genesis_nutrition_food_catalog | no | cubierto por arnés e2e | CONSOLIDAR | EVAL.5 · Formulario universal de datos que faltan: pide solo lo que el cuestionario vigente necesita y la respuesta no tiene (survey.missing del servidor); sustituye, para ese caso, al formulario de solo actividad. COMPLETE_MISSING crea una revisión nueva (origen MISSING_UPDATE) y conserva las demás respuestas, las revisiones anteriores y el plan; otra pestaña recibe STALE. E2E V14, F2 X.15b, suite SQL Q.*, concurrencia 7.1–7.3. |
| components/NutritionSurvey.jsx:84 | Guardar los datos que faltan |  | no | cubierto por arnés e2e | CONSOLIDAR | EVAL.5 · Formulario universal de datos que faltan: pide solo lo que el cuestionario vigente necesita y la respuesta no tiene (survey.missing del servidor); sustituye, para ese caso, al formulario de solo actividad. COMPLETE_MISSING crea una revisión nueva (origen MISSING_UPDATE) y conserva las demás respuestas, las revisiones anteriores y el plan; otra pestaña recibe STALE. E2E V14, F2 X.15b, suite SQL Q.*, concurrencia 7.1–7.3. |
| components/NutritionSurvey.jsx:242 | Revisar mi evaluación | /client | no | cubierto por arnés e2e | CONSOLIDAR | Con una reevaluación abierta El Arquitecto no ofrece un segundo formulario: remite al único canal. E2E V4. |
| components/NutritionSurvey.jsx:244 | Preparar mi propuesta | genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal · genesis_nutrition_survey | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CONSERVAR | Reintento de la tarea PREPARE/FULFILL cuando el navegador se cerró; la tarea persiste en el servidor. |
| components/NutritionSurvey.jsx:266 | Crear borrador manual desde la encuesta | callback onPrefill | no | cubierto por arnés e2e | ACLARAR | Antes «Preparar propuesta semanal» (se confundía con la propuesta automática): ahora «Crear borrador manual desde la encuesta». No aprueba nada. |
| components/NutritionSurvey.jsx:268 | Actualizar evaluación |  | no | cubierto por arnés e2e | CONSOLIDAR | Sustituye a «Solicitar actualización nutricional» (reabría la encuesta con RESET): lleva a «Actualizar evaluación» con el motivo nutricional preseleccionado. E2E V2 y nutrition-survey-browser. |
| components/NutritionSurvey.jsx:269 | Enviar respuestas al entrenador | genesis_nutrition_survey · genesis_nutrition_food_catalog · genesis_get_effective_nutrition_plan · genesis_nutrition_proposal | no | cubierto por arnés e2e | CONSERVAR | Encuesta del alta o pedida por el coach; oculta mientras haya una reevaluación abierta (el servidor rechaza SAVE en ese caso). |
| components/NutritionSurvey.jsx:274 | Enviar respuestas al entrenador |  | no | cubierto por arnés e2e | CONSERVAR | Encuesta del alta o pedida por el coach; oculta mientras haya una reevaluación abierta (el servidor rechaza SAVE en ese caso). |
| pages/SuperAdminDashboard.jsx:970 | Subir marca de agua |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Control sin etiqueta asociada: se añadió aria-label bilingüe. |
| pages/SuperAdminDashboard.jsx:979 | Opacidad Visual |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Control sin etiqueta asociada: se añadió aria-label bilingüe. |
| pages/SuperAdminDashboard.jsx:983 | Tamaño en Pantalla |  | no | no ejecutado: sin prueba que lo nombre (revisado en código) | CORREGIR (hecho) | Control sin etiqueta asociada: se añadió aria-label bilingüe. |

## Controles no ejecutados en navegador, por pantalla

Motivo común: ningún arnés los nombra (por data-testid o texto exacto). Se revisaron en código (manejador, destino, permiso del servidor) y no se demostró defecto; los de texto dinámico pueden estar cubiertos sin que el emparejamiento por texto lo detecte.

| Archivo | Sin prueba que lo nombre | Total |
|---|---:|---:|
| src/pages/ClientProfile.jsx | 31 | 43 |
| src/pages/MonitoreoDisciplina.jsx | 18 | 25 |
| src/components/ProtocolReassessmentPanel.jsx | 17 | 28 |
| src/pages/SuperAdminDashboard.jsx | 16 | 23 |
| src/components/CoachTriagePanel.jsx | 15 | 16 |
| src/pages/CoachSettings.jsx | 15 | 20 |
| src/pages/WomensPerformance.jsx | 13 | 14 |
| src/pages/Chat.jsx | 13 | 14 |
| src/components/NutritionDraftEditor.jsx | 12 | 19 |
| src/components/CoachMonitoringPanel.jsx | 11 | 15 |
| src/pages/ClientOnboarding.jsx | 10 | 18 |
| src/pages/Login.jsx | 10 | 10 |
| src/pages/ElArquitecto.jsx | 9 | 14 |
| src/pages/AppTrainerPro.jsx | 9 | 9 |
| src/components/GoalChangePanel.jsx | 9 | 15 |
| src/components/NutritionProposalPanel.jsx | 9 | 15 |
| src/pages/CoachDashboard.jsx | 8 | 10 |
| src/pages/CoachNotifications.jsx | 8 | 8 |
| src/components/NutritionSurvey.jsx | 8 | 20 |
| src/pages/ClientDashboard.jsx | 7 | 8 |
| src/components/CoachExerciseLibrary.jsx | 7 | 10 |
| src/components/NotificationCenter.jsx | 6 | 9 |
| src/components/AthletePreferences.jsx | 4 | 4 |
| src/components/AthleteReminders.jsx | 3 | 4 |
| src/components/CoachInvitations.jsx | 3 | 7 |
| src/components/CoachShortcutSettings.jsx | 3 | 3 |
| src/pages/RegisterAthlete.jsx | 3 | 3 |
| src/pages/RegisterCoach.jsx | 3 | 3 |
| src/components/NutritionVersionsPanel.jsx | 2 | 9 |
| src/components/NutritionEffectivePlan.jsx | 2 | 4 |
| src/components/AdminAnalytics.jsx | 2 | 2 |
| src/App.jsx | 2 | 2 |
| src/components/layout/GenesisAppShell.jsx | 1 | 1 |
| src/components/AthleteHistoryAnalytics.jsx | 1 | 4 |
| src/components/AthleteStatisticsCard.jsx | 1 | 1 |
| src/components/ProtocolStatusHelp.jsx | 1 | 1 |
| src/components/TrainingExecutionReport.jsx | 1 | 2 |
| src/components/ui/GenesisTabs.jsx | 1 | 1 |
| src/components/LegacyNutritionHistory.jsx | 1 | 3 |
| src/components/LocaleToggle.jsx | 1 | 1 |
| src/components/AdminChatDock.jsx | 1 | 5 |

## Límites del inventario

- Detecta controles en JSX (button, a/Link con destino, select con onChange, input de acción, form con onSubmit, summary, roles de control y elementos con onClick). Los textos dinámicos aparecen como `{expresión}`; un `*` en EN indica diccionario propio del componente.
- Destino/RPC se resuelve siguiendo el manejador por funciones locales y servicios importados (hasta 3 niveles); una RPC con `p_action` variable aparece sin acción y se listan todas las RPC alcanzables desde el manejador, también las de ramas que esa acción no toma (p. ej. «Solicitar» comparte manejador con «Aprobar», que prepara la propuesta).
- «Permiso servidor» es el catálogo real de revisión (SECURITY DEFINER, auth.uid(), rechazo 42501, ejecución anónima; políticas RLS por tabla). No sustituye a las suites SQL de permisos.
- Decisión «por defecto» = no se demostró defecto ni duplicidad; no equivale a «probado».

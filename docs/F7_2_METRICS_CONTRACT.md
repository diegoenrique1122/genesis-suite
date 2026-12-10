# F7.2 de diciembre · Analítica comercial: matriz de fuentes y contrato de medición

7 dic 2026. Rama `feat/fase-7-2-analytics` desde `dda4594` (`develop` = `f7-1-closed` = `43a8582`).
Inventario hecho sobre el catálogo de revisión (`tmavvpogmyhecocmhrtz`), en Docker `genesis-f7`: espejo exacto con 238 funciones, 82 políticas y 65 tablas.
Producción no se consultó.

**Numeración.** «F7.2 de diciembre» es la Analítica comercial (embudos y cohortes). La F7.2 histórica del mapa (Women's Performance: registros e historial) conserva su numeración; su avance está en F6.

## 1. Qué se puede fechar y qué no

| Hecho | Fecha verificable | Observación |
|---|---|---|
| Registro de la cuenta del atleta | `athletes_profile.created_at` (lo pone el disparador de alta de Auth) | Es la entrada del embudo del coach. |
| Alta (vinculación al coach) | Solo con invitación nominal: `coach_athlete_invitations.accepted_at` | El alta por código genérico solo deja el registro de semana 0 en `athlete_photos`. Como el encargo excluye las fotos de las fuentes, no se usa. Las notificaciones (`system_notifications`) se pueden borrar. Sin la invitación nominal, el alta no tiene fecha propia: la entrada es el registro de la cuenta (vinculada hoy). |
| Invitación emitida, aceptada, revocada o caducada | `coach_athlete_invitations.created_at`, `accepted_at`, `revoked_at`, `expires_at` | Existe desde F1.4 (30 nov). La compuerta está apagada en producción. |
| Encuesta completada | `private.nutrition_survey_answers.answered_at` (primera revisión) | El servidor la acepta sin programa, pero la interfaz solo la habilita con un programa con nutrición vigente. No es un paso secuencial del embudo: va como indicador propio. |
| Programa activado y renovado | `athlete_programs.starts_at` y `ends_at`; `created_at`; cierre `EXPIRED` con `updated_at` | `genesis_coach_activate_athlete_program` es el único escritor: inserta el programa y, al renovar, cierra el vencido en la misma transacción. El programa cerrado tiene `updated_at` igual al `created_at` del nuevo (mismo `now()`). Ese vínculo exacto es la renovación confirmada. |
| Pausa o cancelación | **No** | Ninguna función escribe `PAUSED` ni `CANCELLED`. Una fila en esos estados es legado sin fecha: se trata como desconocida, nunca como pausa demostrada. |
| Plan verificable de El Arquitecto | `athlete_nutrition_plan_versions.reviewed_at` con estado `APPROVED`, en un plan con `program_id` | Vínculo directo al programa. |
| Plan verificable de Trainer Pro | Primera sesión ejecutada del programa (`athlete_training_sessions.completed_at`; la sesión guarda la rutina prescrita en `workout_snapshot`) | La aprobación de la rutina (`routine_status`) es un estado actual sin fecha. Solo se usa la sesión como prueba fechada de que existía rutina. |
| Sesión ejecutada | `athlete_training_sessions.completed_at` y `local_date` (fecha local del atleta) | Lleva `program_id` y `coach_id` del momento. |
| Registro confirmado de Disciplina | `private.discipline_day_events`: `DECLARE_MEAL` o `DECLARE_TRAINING` del atleta, estado `REALIZADO`, `PARCIAL` o `NO_REALIZADO`, con `local_date` | Es la misma regla que «días con registros» de F4. Existe desde F3 (2 dic). Solo es elegible con programa de paquete Élite. |
| Registro de coach | `users_master.created_at` con rol `COACH` | — |
| Licencia activada | Evento `audit_logs` `ACCOUNT_APPROVED` (`details.target_user_id`) | Lo escribe `genesis_account_lifecycle_approve_coach`. Un Super Admin también puede cambiar `account_status` por la API directa, sin evento. Los coaches activos sin evento quedan «sin fecha de licencia». |
| Suspensión y reactivación de licencia | `audit_logs` `ACCOUNT_SUSPENDED` y `ACCOUNT_REACTIVATED` | La secuencia solo se acepta si su último estado coincide con el `account_status` actual; si no, la continuidad es desconocida. |
| Plan del coach en el pasado | **No** | `coaches_profile.b2b_plan` se sobrescribe sin historial: el panel aprueba la solicitud (`admin_requests` sin fecha de resolución) y actualiza el plan. El filtro se rotula «Plan actual». |
| Reasignación de coach | **No** | `athletes_profile.coach_id` lo cambia Super Admin sin evento. Solo es visible de forma indirecta: un programa o una sesión con otro `coach_id`. |

## 2. Matriz por métrica

Zona horaria:
- **Ventanas de periodo:** marcas de tiempo (últimos 30, 90 o 180 días hasta el corte).
- **Meses de cohorte:** zona del visor, validada contra el catálogo de D13; si falta o no es válida, UTC.
- **Semanas S0–S12:** fecha local del atleta. La zona sale de la última versión nutricional, del último horario de Disciplina o de la última sesión con zona válida; si no hay ninguna, UTC. No se usa la regla de F4 (`genesis_triage_zones`) porque lee la zona de `daily_logs`, y los diarios quedan fuera de las fuentes.

Permisos:
- **Coach Élite activo:** solo su cartera actual (`athletes_profile.coach_id`).
- **Super Admin activo:** solo métricas de coaches.
- **Cualquier otro perfil:** rechazo 42501, igual en el agregado y en el detalle.

### Coach Élite (cartera autorizada)

| Métrica | Fuente | Fecha del hecho | Actor | Cobertura histórica | Población | Denominador |
|---|---|---|---|---|---|---|
| Invitaciones emitidas / aceptadas | `coach_athlete_invitations` | `created_at`; `accepted_at` | Coach (emite); atleta (acepta) | Desde F1.4; 0 filas si la compuerta nunca se encendió | Invitaciones del coach emitidas en el periodo | Aceptadas / invitaciones **resueltas** (aceptadas, revocadas o caducadas). Las pendientes no cuentan. Solo cuentan las aceptadas cuyo atleta sigue en la cartera. |
| Alta (entrada) | `athletes_profile.created_at` | Registro de la cuenta | Atleta | Completa para cuentas existentes; las cuentas borradas desaparecen (borrado en cascada) | Atletas de la cartera actual, sin hechos de otro coach, registrados en el periodo | — (base del embudo) |
| Encuesta completada | `nutrition_survey_answers` | Primera respuesta | Atleta | Desde F2 | Atletas de la entrada cuyo primer programa incluye nutrición | Atletas de esa población |
| Primer programa activado | `athlete_programs` | `starts_at` | Coach | Completa (único escritor) | Entrada | Entrada |
| Con plan verificable | Versión aprobada vinculada o primera sesión del programa | La primera de `reviewed_at` / `completed_at` (nunca antes del inicio del programa) | Coach / atleta | Versiones desde A2; sesiones desde el primer registro de la instancia | Atletas con primer programa | Atletas con primer programa. Sin ninguna de las dos pruebas, no alcanzado. |
| Hito S4 / S8 / S10 | Programa con plan verificable (de origen) | `starts_at` + 28 / 56 / 70 días | — (tiempo transcurrido) | Completa; `PAUSED`/`CANCELLED` = desconocido | Paso anterior | Paso anterior con el plazo cumplido. Los que no lo cumplieron son «ventana futura». |
| Renovación confirmada | Vínculo de cierre EXPIRED ↔ programa nuevo | `created_at` del nuevo | Coach | Desde F1.3 | Programas de origen con fin ≤ corte − 14 días, o ya renovados | Esa población. Interrupción = inicio del nuevo − fin del anterior. |
| Actividad observada (ventana) | Sesiones; Disciplina si es elegible | `local_date` | Atleta | Desde el primer registro de cada fuente en la instancia | Unidades con la ventana cumplida y algún programa de la unidad vigente algún día de la ventana (las que no tienen programa vigente se informan aparte como «sin programa vigente») | Observables: elegibles con alguna fuente elegible cubierta (las demás, «sin cobertura») |
| Vigencia contractual (estado) | Cadena de programas | Instante inicio + 7k días | Coach | Completa | Unidades de la cohorte con la fecha ya cumplida | Unidades con estado conocido |
| Continuidad comprobada | Cadena + actividad semanal | Hasta el día 7k | — | Requiere cobertura en cada semana | Ídem | Unidades sin semanas sin cobertura |

### Super Admin (red de coaches)

| Métrica | Fuente | Fecha del hecho | Actor | Cobertura histórica | Población | Denominador |
|---|---|---|---|---|---|---|
| Registro de coach (entrada) | `users_master` (rol `COACH`) | `created_at` | Coach | Cuentas existentes | Coaches registrados en el periodo; filtro «Plan actual» | — |
| Licencia activada | `audit_logs` `ACCOUNT_APPROVED` | `created_at` del evento | Super Admin | Desde el ciclo de vida de cuentas (2 sep); los activos sin evento quedan sin fecha | Entrada | Entrada (los activos sin fecha se informan como cobertura) |
| Primer atleta activo | `athlete_programs` del coach | Primer `starts_at` | Coach | Completa salvo atletas borrados | Coaches con licencia fechada | Ídem |
| Tracción 5+ (y 15) | `athlete_programs` | `starts_at` del 5.º (o 15.º) atleta distinto | Coach | Ídem | Coaches con primer atleta | Ídem. El 15 es un indicador aparte. |
| Plan Élite | `coaches_profile.b2b_plan` | **Sin fecha** | — | Solo el estado actual | Segmentación | — |
| Actividad operativa (ventana) | Programas creados, decisiones de «Hoy», versiones nutricionales revisadas o creadas, invitaciones, reevaluaciones pedidas | Fecha de cada acción | Coach | Desde el primer registro de cada fuente | Coaches de la cohorte con la ventana cumplida | Toda la cohorte. Sin fuentes cubiertas: sin cobertura. |
| Vigencia de licencia (estado) | Eventos de licencia + estado actual | Cierre de Mk (día 30k + 29) | Super Admin | Secuencia coherente con el estado actual | Ídem | Coaches con estado conocido |
| Continuidad de licencia | Ídem | De la activación al cierre de Mk | Super Admin | Ídem | Ídem | Ídem |

## 3. Reglas comunes

1. **Cuatro dimensiones separadas:**
   - actividad observada (ventana);
   - vigencia contractual (estado a una fecha);
   - continuidad comprobada (secuencia);
   - datos no disponibles.

   Los conteos pueden solaparse: no se suman.
2. **Estados de celda:**
   - `EMPTY`: cohorte vacía;
   - `FUTURE`: la ventana o la fecha aún no se cumplió;
   - `OUT_OF_FORCE` (solo actividad): ventanas cumplidas, pero ninguna unidad tenía programa vigente en ellas;
   - `NO_EVIDENCE`: hay unidades, pero ninguna es medible;
   - `MEASURED`: con un denominador mayor que cero. El 0 % solo aparece aquí.
3. **Pausas y cancelaciones.** Solo se separan pausas demostradas. Hoy no hay ninguna con fecha: `PAUSED` y `CANCELLED` se cuentan como «estado sin fecha».
4. **Programas programados.** Un programa `SCHEDULED` aporta vigencia prevista solo dentro de su intervalo.
5. **Atribución.**
   - Cada hecho cuenta para el coach que lleva (`coach_id` del programa o de la sesión).
   - El acceso exige además la asignación vigente: una reasignación saca al atleta de las consultas del coach anterior.
   - Si un atleta de la cartera tiene un programa o sesión de otro coach (o sin coach), su fila se omite del embudo y de las cohortes. Se informa como «atribución no reconstruible».
   En el detalle, cada unidad lleva su estado: actividad `ACTIVE`, `INACTIVE`, `UNCOVERED`, `OUT_OF_FORCE` o `FUTURE`; vigencia `VIGENT`, `NOT_VIGENT`, `UNKNOWN` o `FUTURE`; continuidad `CONTINUOUS`, `BROKEN`, `UNKNOWN` o `FUTURE`.
   En el embudo, cada etapa devuelve `count`, `eligible`, `future`, `unknown`, `rateGlobal` (sobre la entrada; se oculta si hay casos futuros o desconocidos) y `rateStep` (sobre la etapa anterior con el plazo cumplido).
6. **Comparación con el periodo anterior.**
   - Misma duración y misma definición, evaluadas con el corte desplazado (corte − L).
   - Así cada miembro tiene el mismo tiempo disponible que su par actual.
   - Se oculta en «Todo», si el periodo anterior empieza antes de la cobertura de alguna fuente usada, o si alguno de los dos tiene menos de 5 casos medidos.
7. **Mejor cohorte.** Se compara solo dentro del mismo horizonte, con al menos 5 unidades medidas y una cobertura de al menos el 80 %.
8. **Fuentes excluidas:**
   - diarios (`daily_logs`), síntomas y Women's;
   - fotos (`athlete_photos` y Storage);
   - chat;
   - notificaciones;
   - aperturas de pantalla y tiempo del editor (`pilot_metric_events`): acreditan uso de pantalla, no continuidad de licencia.
9. **Detalle.**
   - Solo al abrir una etapa o celda, paginado (25) y con las mismas garantías que el agregado.
   - Coach: id de ficha, id de usuario (para el chat), nombre y fechas del hecho.
   - Super Admin: id del coach, id de usuario, nombre, plan actual y fechas.
   - El agregado no lleva identificadores.

## 4. Fuera de este lote (propuesta aparte)

Para medir la permanencia completa hacia adelante, haría falta registrar transiciones fechadas de:
- programas: pausa, reanudación y cancelación;
- licencias: activación, cambio de plan y suspensión, también por la API directa;
- alta y reasignación de coach.

Es una captura nueva, con su propio contrato. Ver el informe de cierre, sección «Propuesta de captura».

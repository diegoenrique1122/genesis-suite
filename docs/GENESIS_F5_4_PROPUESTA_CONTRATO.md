# F5.4 — propuesta de contrato: comidas del plan, registro diario, evidencia y horarios (PROPUESTA, 18 noviembre 2026)

**Estado: PROPUESTA para revisión. No se implementó nada, no se creó ningún esquema, no se cambió el mapa maestro y no se tocó ninguna migración.**
**Decisiones de diseño indicadas por Diego (actualización del 20 nov 2026), que esta propuesta adopta como base:** (1) el registro admite de **1 a N comidas según el plan** (no 5 fijas); (2) **`daily_logs` será la fuente del registro diario**; (3) los **registros históricos de cinco espacios deben seguir siendo legibles**. Quedan **pendientes** los permisos de lectura de la evidencia y la retención de 48 h. El análisis de dependencias de `athletes_profile.discipline_metrics` y la transición están en §11–§13.
**Actualización del 20 nov 2026 (segunda pasada):** D5 y D3 quedan **listas para decisión** (§14 y §15, con recomendación, matriz y verificación) y se añade el plan local de implementación para F6 (§16). Dirección de diseño para D5 indicada por Diego: la RPC es la única vía autorizada para guardar el registro de comidas y sus metadatos validados. **D4 (retención y purga de 48 h) sigue pendiente.** Sigue siendo una propuesta: ningún esquema, RPC, permiso ni purga se implementó, y el mapa maestro no se modificó.
Objetivo: conectar (1) las comidas previstas del plan versionado, (2) el registro diario del atleta, (3) la evidencia y (4) los horarios de captura, recepción y consumo,
sin duplicar módulos y respetando lo ya construido. Decisiones de producto vigentes del mapa que esta propuesta respeta: separar evidencia recibida, cumplimiento declarado y tiempos
(servidor / captura / consumo); no inferir honestidad, ingesta o diagnóstico a partir de una foto; comidas se eliminan a las 48 h y físico queda protegido hasta confirmar respaldo (sin activar purgas sin prueba de respaldo).
Leyenda: **[V]** verificado en el repositorio o el laboratorio; **[S]** supuesto; **[?]** falta dato o decisión.

## 1. Qué datos existen hoy

### 1.1 Plan previsto (F5, A2.1–A2.3) [V]
- `athlete_nutrition_plans` (por programa): `active_version_id` es **un único puntero a la versión seleccionada ahora** y `selection_revision`; **no hay historial de selecciones**.
- `athlete_nutrition_plan_versions`: título, `time_zone`, `starts_on`/`ends_on` (fechas locales), objetivos (kcal, proteína, carbohidratos, grasas), nota, estado de revisión.
- `athlete_nutrition_meals` (`version_id`, `day_type` EVERY_DAY/TRAINING_DAY/REST_DAY, `meal_number`, `title`, `local_time` opcional, `instructions`) y `athlete_nutrition_meal_items` (alimento, cantidad, unidad, porción, preparación, nutrientes opcionales). Entre 1 y 60 comidas por versión.
- Lectura efectiva del atleta: RPC `genesis_get_effective_nutrition_plan(programa, tipo de día)`, que evalúa el instante **actual**; la función interna admite un instante arbitrario (`p_at`) pero **no hay RPC pública para consultar el plan efectivo de una fecha pasada**.

### 1.2 Registro diario (Disciplina, F6.1) [V en `20260825223000_…_002b5a2b2a.sql`, último cuerpo de `save_daily_discipline_checkin`]
- `daily_logs(user_id, log_date, compliance_score, habits_data)` con una fila por usuario y día (`daily_logs_user_id_log_date_key`); `log_date` lo calcula el servidor con la zona del atleta.
- `habits_data` **schema_version 3**: `source` = `MANUAL_DISCIPLINE`, `time_zone`, `metrics` (agua, sueño, pasos), `training`, `last_updated` (un solo sello de servidor), y `meals`: **exactamente 5** elementos `{meal_num 1..5, status YES|PARTIAL|NO|PENDING, photo_path|null}`.
- Cada guardado **reemplaza** el `habits_data` del día (upsert): no se conservan guardados anteriores ni sus horas.
- Se **duplica** en `athletes_profile.discipline_metrics` (la misma estructura), lo que ya es una segunda copia del dato.
- La foto es un objeto de Storage privado (`athlete_evidence`) validado contra el ámbito del atleta; no hay hora, tamaño, formato ni caducidad guardados por foto.
- `compliance_score` queda en `NULL`: la regla de cumplimiento está sin definir.

### 1.3 Lo que NO existe [V]
- Vínculo entre una comida del plan y un elemento del registro diario (no hay `version_id` ni `meal_id` en el registro).
- Hora de **captura** (del dispositivo), hora de **recepción** por foto (solo existe el sello `last_updated` del día, sobrescrito en cada guardado) y hora **declarada de consumo**.
- Historial de qué versión del plan estaba vigente cada día.
- Metadatos de compresión/formato de la foto y fecha de caducidad (política de 48 h) por foto.

## 2. Principios del contrato (para evitar duplicación)
1. **Una sola fuente por cosa:** el plan previsto vive en las tablas del plan (F5); el cumplimiento declarado y la referencia a la evidencia viven en el **registro diario** existente (F6); la foto vive en Storage. No se crea una segunda tabla de cumplimiento paralela salvo que la opción C lo justifique.
2. **Previsto ≠ declarado ≠ recibido:** tres campos distintos con su procedencia. Una foto recibida es **evidencia recibida**, no prueba de ingesta; ningún campo ni vista la llama «consumida» ni infiere conducta.
3. **El servidor sella lo que puede probar** (recepción); lo que declara el dispositivo o el atleta (captura, consumo) se guarda **etiquetado como declarado** y nunca sustituye al sello del servidor.
4. **Referencia al plan por valor histórico:** como el plan solo guarda la selección actual, cada elemento del registro guarda la versión y la comida a la que se refiere en el momento del registro.
5. **Datos ausentes se muestran como ausentes** («—», «Hora no especificada»), nunca se imputan.

## 3. Contrato propuesto (campos nuevos del elemento de comida, `schema_version` 4)
Cada elemento de `habits_data.meals[]` conservaría `meal_num`, `status`, `photo_path` y añadiría, todos opcionales y con validación en la RPC:

| Campo | Significado | Procedencia | Quién lo escribe |
|---|---|---|---|
| `plan_ref` = `{version_id, day_type, meal_number}` o `null` | Comida **prevista** a la que se refiere (valor histórico) | Plan versionado | RPC, validando que la versión pertenezca al programa del atleta |
| `declared_status` (= `status` actual) | Cumplimiento **declarado** por el atleta | Atleta | Atleta (RPC, `auth.uid()` dueño) |
| `consumed_at_declared` (hora local `HH:MM` + la `time_zone` del registro) | Hora **declarada** de consumo | Atleta | Atleta |
| `captured_at_device` (instante) | Hora de captura según el **dispositivo** (no confiable) | Dispositivo | Cliente, marcada como no verificada |
| `received_at` (instante del servidor) | Cuándo el servidor confirmó el objeto de la foto | Servidor | Solo la RPC (`clock_timestamp()`); nunca el cliente |
| `photo_meta` = `{format, bytes, width, height}` | Compresión y formato (F6.4) | Cliente validado por el servidor | RPC |
| `evidence_state` = `NONE` \| `RECEIVED` | Existe un objeto recibido; **no** significa ingesta | Servidor | RPC |

Reglas: `received_at` y `evidence_state` no se aceptan del cliente. Un guardado posterior **no borra** `received_at` de una foto ya recibida (se conserva por `photo_path`). El `status` y el `consumed_at_declared` pueden corregirse y esa corrección se marca por la hora del registro, no por la de la foto.
Compatibilidad: los registros con `schema_version` 3 siguen siendo válidos; sin `plan_ref` el elemento se trata como «sin vínculo con el plan» (los 5 espacios actuales).

## 4. Alternativas para el vínculo (decisión de producto + esquema)
| Opción | Qué es | Ventajas | Costos y riesgos |
|---|---|---|---|
| **A. Mapa por número** | Mantener 5 espacios y asociar `meal_num` con `meal_number` del plan | Cambio mínimo; sin esquema nuevo | Un plan con más de 5 comidas no se puede registrar completo; con menos, quedan espacios vacíos; el vínculo es frágil si el coach reordena comidas |
| **B. `plan_ref` por elemento (schema 4)** | Lo propuesto en §3, con 1..N elementos | Admite cualquier número de comidas y conserva la versión histórica; sin tabla nueva ni segunda fuente de cumplimiento | Cambia la RPC (hoy exige exactamente 5); la purga de 48 h debe leer `photo_path` dentro de JSON; el dato del perfil (`discipline_metrics`) duplicado debe decidirse |
| **C. Tabla `athlete_meal_evidence`** | Una fila por evento de comida/foto con sus tiempos | Consulta e índices simples; la purga idempotente y el historial por foto son directos | Esquema + RLS + RPC nuevos; riesgo de duplicar el estado declarado ya presente en `daily_logs` salvo que este pase a derivarse de la tabla |
**Dirección provisional (indicada por Diego el 19 nov 2026): B** — guardar por elemento del registro una referencia estable a la versión y a la comida del plan (`plan_ref`), con C como alternativa si la purga de 48 h o los informes del panel (F8) exigen consultas por foto. Sigue siendo una **propuesta**: no se aprobó el contrato, no se implementó esquema ni RPC y el mapa maestro no se modificó.

## 5. Permisos
- **Atleta:** escribe solo su propio registro (RPC con `auth.uid()`); lee su plan efectivo y su registro.
- **Coach:** lee el registro del atleta **solo si está asignado y su plan lo permite** (regla de F6.5; el plan IGNICION/EVOLUCION/ELITE para nutrición ya está definido para el plan, no para la evidencia **[?]**). No escribe lo declarado por el atleta.
- **Super Admin:** lectura según la autoridad existente; la cuenta maestra no se modifica.
- **Lectura de evidencia por el coach: ver la matriz y la decisión pendiente en §15** (la frase «su plan lo permite» de arriba no tiene respaldo en el esquema actual: hoy basta la asignación).
- El plan sigue siendo escrito por coach autorizado/Super Admin mediante las RPC de F5; **esta propuesta no cambia esa autoridad.**
- Las fotos siguen en el bucket privado `athlete_evidence` (rutas validadas contra el ámbito del atleta; el mecanismo de lectura por el coach se define en F6.5); la retención de 48 h y la excepción de físico se resuelven en F6.4 antes de activar cualquier purga.

## 6. Dependencias con F6 y F8 (qué completa cada fase)
| Fase | Qué aporta o consume |
|---|---|
| **F5 (esta)** | Plan previsto, versión seleccionada y su lectura efectiva sincronizada; publica `version_id`/`meal_number`/`day_type`/`local_time` como referencias estables |
| **F6.1/F6.2** | RPC de registro con `plan_ref`, estado declarado, evidencia recibida y sellos de servidor (§3); decisión A/B/C |
| **F6.3** | Peso y fotos de físico (otro tipo de evidencia; política de respaldo distinta) |
| **F6.4** | Compresión (WebP 720 px/.65 comidas), `photo_meta`, caducidad de 48 h con respaldo y purga idempotente |
| **F6.5** | Vista del coach: previsto frente a declarado y recibido, con permisos |
| **F8.2/F8.5** | Evidencia frente a tendencia sin imputar conducta; mapa horario que distingue captura, recepción y consumo |

## 7. Cómo evitar duplicación
- No crear otro módulo de «registro de comidas»: se extiende `save_daily_discipline_checkin` y `daily_logs.habits_data`.
- No copiar el contenido del plan dentro del registro: solo la referencia `plan_ref`.
- El segundo almacén (`athletes_profile.discipline_metrics`) **deja de ser fuente**: `daily_logs` es la fuente (decisión de Diego). Qué depende hoy de ese dato y cómo se retira sin romper nada: §11–§12.
- No reimplementar el plan efectivo: el panel del coach y el atleta siguen usando la RPC existente; para días pasados se necesitaría una RPC de lectura por fecha (F8), no una copia.

## 8. Qué falta decidir antes de implementar (no se avanza sin esto; el orden está en §10; los puntos 2 y 5 ya tienen dirección de diseño, ver el encabezado)
1. Opción A, B o C para el vínculo y para la purga de 48 h.
2. Si el registro diario debe admitir más o menos de 5 comidas (cambia una restricción actual de la RPC).
3. Quién puede leer la evidencia (por plan del coach) y desde qué plan.
4. Si `consumed_at_declared` es obligatorio, opcional o inexistente en la beta.
5. Qué hacer con `athletes_profile.discipline_metrics` (duplicado).
6. Regla de `compliance_score` (hoy `NULL`) y cómo se relaciona con previsto/declarado, sin imputar conducta.
7. Si el mapa debe reubicar este texto de F5.4 en F6.2.

## 9. Pruebas previstas (cuando se apruebe)
Con `genesis-a25` y datos ficticios, sin tocar el remoto: (a) la RPC rechaza `received_at`/`evidence_state` enviados por el cliente; (b) `plan_ref` con una versión de otro programa se rechaza; (c) un guardado posterior conserva `received_at`; (d) registros `schema_version` 3 siguen legibles; (e) permisos por rol y plan (atleta, coach asignado, coach no asignado, otro atleta, Super Admin); (f) datos ausentes no se imputan; (g) una foto sin comida vinculada se muestra como «recibida, sin vínculo»; (h) la purga de 48 h, solo si se aprueba, se prueba primero en seco y con respaldo.

## 10. Decisiones que condicionan F6 y F8: orden y dependencias (actualizado el 20 noviembre 2026)
| # | Decisión | Estado | Qué trabajo depende de ella |
|---|---|---|---|
| **D1** | Cantidad de comidas del registro | **Decidida (dirección de diseño): 1 a N según el plan**, con `plan_ref` por elemento (opción B). Falta fijar el tope y qué ocurre si el plan cambia durante el día | F6.1/F6.2 (RPC y pantalla), F6.5, F8.2/F8.5 |
| **D2** | Fuente del registro diario | **Decidida (dirección de diseño): `daily_logs`.** `discipline_metrics` pasa a instantánea heredada y se retira por etapas (§12) | Todas las lecturas de F6.5 y F8 |
| **D5 (prerrequisito)** | **La RPC como única vía** para guardar el registro de comidas y sus metadatos validados | **Lista para decisión (§14).** Recomendación: `REVOKE INSERT, UPDATE` de `authenticated` sobre `daily_logs` (un solo cambio de privilegios) y, para `discipline_metrics`, una condición más en la guarda de perfil **solo cuando se compruebe que ningún despliegue activo (`main`) la escribe** (§14.4) | Todo lo que dependa de «recibida por el servidor» (F6.2, F6.4, F6.5, F8.2) |
| **D3** | Permisos de lectura de la evidencia | **Lista para decisión (§15).** Propuesta: el atleta lee la suya; el coach requiere asignación vigente **y** permiso explícito de evidencia. Ese permiso **no existe hoy** en esquema; la decisión concreta es quién lo concede y con qué valor por defecto (§15.3) | F6.5, F8.2, pruebas de acceso cruzado |
| **D4** | Viabilidad de la retención y purga de 48 h (y excepción de físico) | **Pendiente**; depende de D5, de dónde viva `photo_path` y su hora de recepción, de un planificador (no hay `pg_cron`) y de un respaldo confirmado | F6.4 |

Orden recomendado: **D5 y D3 primero** (son las que hoy impiden confiar en los sellos y fijar quién lee), luego el tope y el cambio de plan de D1, y por último D4 con el entorno de revisión. Hasta que D5 esté decidida no se debe crear esquema ni RPC.

## 11. Inventario de dependencias (20 noviembre 2026)
Rastreo en el repositorio (`git grep`), en el catálogo del único proyecto remoto (solo lectura, agregados sin datos personales) y en `genesis-a25` (`npm run lab:a25:discpaths`, 16/16, run `e314dd`, datos ficticios). **[V]** verificado; **[?]** no comprobado.

### 11.1 `athletes_profile.discipline_metrics`
| Rol | Dónde | Detalle |
|---|---|---|
| Escritura | RPC `public.save_daily_discipline_checkin` (`…002b4b1.sql:264` → `…002b4b1b.sql:277` → **`…002b5a2b2a.sql:316`**, la vigente; atributos ajustados en `…002b6c3a`) | Copia **idéntica** del `habits_data` guardado en `daily_logs` (probado: DSC-01d) |
| Escritura | **El propio atleta, directo por PostgREST** | `private.guard_athlete_profile_authority` (`…002b2b1.sql:174-185`) **no** incluye `discipline_metrics` entre los campos protegidos de la rama «self» (sí en la del coach, línea 142): el atleta puede guardar cualquier JSON, p. ej. `schema_version` 99 (**DSC-02a/b**) |
| Bloqueo | Coach asignado | Rechazado con «protected athlete system field» (DSC-02c) |
| Lectura en código | **Ninguna** | El único uso de la cadena en `src/` es `MonitoreoDisciplina.jsx:296`, que solo parchea el estado local tras guardar (el componente rehidrata desde `daily_logs`, línea 177). Ninguna función de borde, script ni prueba la lee |
| Lectura indirecta | 8 páginas/servicios cargan la fila con `select('*')`, por lo que el dato viaja al navegador aunque no se use: `AppTrainerPro.jsx:63`, `ClientDashboard.jsx:185`, `ClientProfile.jsx:265`, `ElArquitecto.jsx:118`, `MonitoreoDisciplina.jsx:144`, `RegulacionHormonal.jsx:36`, `SuperAdminDashboard.jsx:113`, `exportService.js:14` | Sin dependencia funcional |
| Objetos de base de datos | Solo 3 funciones lo mencionan: `save_daily_discipline_checkin`, `guard_athlete_profile_authority`, `validate_athlete_domain_authority` (esta última explícitamente no se dispara por este campo, `…002b6b.sql:599`). Sin vistas, políticas, índices ni disparadores propios [V remoto, 19 nov] | Columna `jsonb` nula por defecto |
| Datos en remoto | 2 de 12 perfiles con valor no nulo [V, agregado] | Hay que conservarlos |

### 11.2 `daily_logs` / `habits_data`
| Rol | Dónde | Detalle |
|---|---|---|
| Escritura | RPC `save_daily_discipline_checkin` (upsert por `user_id`+`log_date`; **reemplaza** el `habits_data` del día) | Exige exactamente 5 comidas (DSC-01a/b); `log_date` lo calcula el servidor con la zona del atleta |
| Escritura | **Directa por el atleta** (`INSERT`/`UPDATE` de `authenticated` + RLS «self» + `guard_daily_log_write`, que solo fija la identidad) | Acepta cualquier `habits_data`: 1 comida, `received_at` y `evidence_state` inventados, claves extra (**DSC-03a/b/c**). El código de la aplicación **no** escribe `daily_logs` directamente [V `git grep`], solo la RPC |
| Lectura (navegador) | `MonitoreoDisciplina.jsx:150` (día de hoy), `CoachMonitoringPanel.jsx:100` (últimos 7 registros), `exportService.js:33` (exportación) | RLS: `can_read_athlete_user_data` |
| Lectura (servidor) | Función de borde `generate-athlete-analysis/index.ts:319`; RPC `get_coach_roster_activity` (`…002b4b2.sql:66`, filtra `source = MANUAL_DISCIPLINE`) | No cuentan comidas por posición |
| Permisos observados | Otro atleta: no lee ni escribe (0 filas); coach **asignado ELITE** lee y no escribe; coach no asignado no lee (DSC-04) | No se probó por plan IGNICION/EVOLUCION **[?]** |
| Datos en remoto | 2 filas de 1 usuario: `schema_version` 2 (1) y 3 (1), ambas con 5 comidas [V, agregado] | Ejemplos reales de lo que debe seguir siendo legible |
| Fotos | `photo_path` en el bucket privado `athlete_evidence`; el coach firma URLs de 15 min (`evidenceStorageService.createEvidenceSignedUrl`); la lectura la autoriza `private.can_read_athlete_evidence_object` → `can_read_athlete_profile` (Super Admin, el propio atleta, coach asignado) | Sin hora de recepción ni caducidad por foto |

### 11.3 Hallazgo que condiciona el contrato (D5)
Como `authenticated` puede escribir `daily_logs` y `discipline_metrics` sin pasar por la RPC (mismos privilegios en el remoto: `daily_logs` con SELECT/INSERT/UPDATE/DELETE para `authenticated`, `athletes_profile` con UPDATE [V catálogo]), el sello `received_at` y el estado `evidence_state` de la propuesta **no se pueden garantizar como «del servidor»** sin cerrar esa vía. Opciones (a decidir en D5; ninguna se implementa aquí): **(a)** retirar `INSERT`/`UPDATE` directos sobre `daily_logs` a `authenticated` (la aplicación solo escribe por la RPC [V]); **(b)** validar `habits_data` en un disparador; **(c)** aceptar esos campos como declarados y no confiables. La opción (a) es la más pequeña, pero cambia privilegios (remoto) y requiere el entorno de revisión.

## 12. Transición compatible de `discipline_metrics` (propuesta, por etapas reversibles)
| Etapa | Qué cambia | Compatibilidad | Requiere |
|---|---|---|---|
| **0 (hoy)** | La RPC escribe ambos; nadie lee `discipline_metrics` | — | — |
| **A** | Declarar `daily_logs` única fuente de lectura (ya lo es en todo el código) y retirar el parche de estado local `MonitoreoDisciplina.jsx:296` | Sin cambios de datos ni de esquema; reversible | Solo código (F6.1) |
| **B** | Nueva versión de la RPC: escribe `daily_logs` con `schema_version` 4 (1..N comidas, `plan_ref`, tiempos); **sigue aceptando** el formato de cinco espacios de clientes antiguos; durante la ventana de transición **mantiene la copia** en `discipline_metrics` (instantánea del último registro) para cualquier consumidor desconocido y para poder volver atrás; proteger `discipline_metrics` en la rama «self» del guard | Registros v2/v3 intactos; clientes antiguos siguen funcionando | Esquema/RPC aprobados (F6.2), D5 |
| **C** | Cuando se compruebe que nada la lee (en código ya ocurre; falta el entorno de revisión), dejar de escribirla | La columna y sus valores existentes se conservan; **no se borra** | Aprobación explícita |
| **Posterior** | Eliminar la columna solo con decisión expresa, respaldo y revisión de la retención | — | Decisión separada |

## 13. Lectura de registros históricos de cinco espacios (compatibilidad)
Regla para todo lector: **no asumir 5 elementos**; identificar cada comida por `meal_num` (único dentro del registro); leer `plan_ref` solo si existe; un elemento sin `plan_ref` es «comida sin vínculo con el plan» (los registros v2/v3 y los de clientes antiguos); ignorar claves desconocidas; dato ausente = ausente, nunca cero.
| Consumidor | Hoy | Qué hay que cambiar |
|---|---|---|
| `MonitoreoDisciplina.jsx` | **Fija 5 espacios** (`buildEmptyMeals` 1..5, rehidratación por `meal_num`, pantalla con 5 bloques) | Generar los espacios desde el plan (1..N) y conservar el modo de 5 para registros antiguos y para días sin plan |
| `CoachMonitoringPanel.jsx` | Itera `meals` y usa `meal_num` (genérico) | Mostrar `plan_ref` cuando exista; sin cambios para históricos |
| `exportService.js` | Cuenta estados de `meals` (genérico) | Añadir columnas de tiempos y vínculo; los históricos no cambian |
| `generate-athlete-analysis` | Cuenta estados (genérico) | Sin cambios funcionales; no inferir ingesta de fotos |
| `get_coach_roster_activity` | Filtra por `source`; no cuenta comidas | Verificar al implementar |
| RPC `save_daily_discipline_checkin` | Exige exactamente 5 | Aceptar 1..N con `plan_ref` y 5 sin él |
Pruebas de compatibilidad previstas (cuando se apruebe): fixtures v2 y v3 reales (con y sin foto) se leen en los cuatro consumidores; un registro v4 de 3 y de 7 comidas se lee igual; una RPC nueva acepta un payload antiguo de 5 espacios; el coach asignado ve histórico y nuevo; sin pérdida de las 2 filas remotas ni de los 2 valores de `discipline_metrics`.

## 14. D5 — la RPC como única vía de escritura del registro (lista para decisión)
Dirección de diseño (Diego): la RPC `save_daily_discipline_checkin` es la **única vía autorizada** para guardar el registro de comidas y sus metadatos validados. Esta sección inventaría, compara y recomienda; **no cambia nada**. **[V]** repositorio/migraciones/laboratorio; **[?]** sin comprobar.

### 14.1 Quién escribe de forma legítima hoy
| Escritor | `daily_logs` | `athletes_profile.discipline_metrics` | Fuente |
|---|---|---|---|
| RPC `save_daily_discipline_checkin` (`SECURITY DEFINER`, propietaria `postgres`; solo rol `ATHLETE` activo) | **Único `INSERT … ON CONFLICT DO UPDATE`** en todo el repositorio | `UPDATE` (copia idéntica) | `…002b5a2b2a.sql:298-317` [V] |
| Pantalla Disciplina (`MonitoreoDisciplina.jsx`, rama de integración y `beta`) | Solo lectura (`:150`); guarda **solo por la RPC** | Parche local del estado (`:296`), no escribe | [V `git grep`] |
| Arquitecto/Nutrición (F5), TrainerPro, Women's, onboarding | **Ninguno** escribe | **Ninguno** escribe | [V `git grep` en `src/` y `supabase/functions/`] |
| Funciones de borde | Solo lectura (`generate-athlete-analysis:319`) | No la usan | [V] |
| Ciclo de vida de la cuenta | Borrado **en cascada** (`daily_logs_user_id_fkey … on delete cascade` hacia `users_master`, `…002b4a.sql:325-328`): lo ejecuta el sistema, no depende de privilegios de `authenticated` sobre la tabla | — | [V]; comportamiento real con una baja **[?]** (se prueba en §14.5) |
| Super Admin directo (PostgREST) | Permitido por RLS (`daily_logs_insert_self`/`update_self`/`delete_super_admin`), **sin pantalla** que lo use | Exento de la guarda | [V políticas]; ningún uso en código |
| Laboratorio / migraciones (`postgres`, `service_role`) | Fixtures y resúmenes de lectura (`a21–a23` solo hacen `md5` de lectura) | — | [V] |
| **`main` desplegado (rama `origin/main`, df96a09, 24 ago)** | No escribe ni lee `daily_logs` en el navegador | **Escribe directo** (`MonitoreoDisciplina.jsx:146`, `.update({ discipline_metrics })`) **y lo lee** (`:73-85` y `ClientProfile.jsx:375`, adherencia del coach) | [V `git show origin/main`]; **si `main` está desplegado y con qué proyecto Supabase: [?]** (ver checklist §1) |

Conclusión: en la rama de integración y en `beta`, **ninguna operación legítima** escribe `daily_logs` salvo la RPC. `discipline_metrics` es otra cosa: `main` todavía la usa.

### 14.2 Alternativas comparadas
| | **(A) Restricción focalizada de permisos** | **(B) Guarda de base de datos (disparador)** | (C) Validar el contenido en la tabla |
|---|---|---|---|
| Qué es | `REVOKE INSERT, UPDATE ON public.daily_logs FROM authenticated` (se conservan `SELECT` y `DELETE`; la RLS ya limita este último al Super Admin) | Ampliar `private.guard_daily_log_write` para rechazar, a quien no sea `postgres`/`service_role`/`supabase_admin`, cualquier `INSERT`/`UPDATE` | Disparador que replica en SQL las reglas de la RPC |
| Alcance del cambio | **Una sentencia.** No toca cuerpos de funciones ni la RPC (su propietario conserva los privilegios) | Reemplaza una función existente (afecta a todo escritor, hoy solo la RPC); el Super Admin queda exento por la guarda actual salvo que se retire | Duplica lógica y envejece cuando cambie la RPC |
| Impacto en flujos legítimos | Ninguno comprobado (§14.1). Pierde la escritura directa del Super Admin, que no tiene pantalla | Ninguno comprobado; el Super Admin sigue pudiendo escribir directo | Ninguno, pero deja la vía abierta |
| Reversión | `GRANT INSERT, UPDATE …` (instantánea, sin datos) | Restaurar la función anterior | Retirar el disparador |
| Verificable por catálogo | **Sí**, `has_table_privilege` (la huella de catálogo ya compara privilegios) | Solo por comportamiento | Solo por comportamiento |
| Riesgo propio | Un `GRANT` futuro o el script de alineación del laboratorio (`scripts/lab/a25-lib.mjs:67`) puede reabrirlo: hay que reflejarlo ahí y en la huella | Coste por fila mínimo; superficie de código nueva | Alta |
| Cubre `discipline_metrics` | **No** (la tabla `athletes_profile` necesita `UPDATE` del atleta para otros campos; revocar por columna obliga a reescribir los privilegios de toda la tabla) | No aplica a esa tabla | No |

### 14.3 Recomendación para D5
1. **`daily_logs`: opción A** (revocar `INSERT` y `UPDATE` a `authenticated`). Es el cambio de menor impacto que preserva todos los flujos inventariados, no modifica la RPC, se revierte con un `GRANT` y se comprueba por catálogo. **B no se descarta**: es un refuerzo posterior si se teme una reconcesión accidental de privilegios, no un sustituto.
2. **`discipline_metrics`: una condición más en la rama «self» de `private.guard_athlete_profile_authority`** (la tabla ya la guarda para el coach, `…002b1.sql:142`), **condicionada a §14.4**. La RPC pasa por la exención `current_user = 'postgres'` de esa misma guarda (patrón ya usado por las demás RPC de autoridad).
3. **Orden:** A primero (no afecta a `main`), la guarda de `discipline_metrics` solo cuando `main` no la escriba.
4. Nada de esto se implementa en este turno: el SQL se redactaría en `supabase/proposed-migrations/`, se instalaría primero en el entorno de revisión y no cambia el mapa maestro.

### 14.4 Condición bloqueante para `discipline_metrics` (hallazgo nuevo)
`origin/main` conserva la pantalla antigua que **guarda `discipline_metrics` directo desde el navegador** y la lee en `ClientProfile.jsx:375` para la adherencia que ve el coach. Si `main` está desplegado contra el proyecto Supabase único, proteger la columna **rompería su guardado** (error «protected athlete system field») y retirar la copia **dejaría sin dato** la adherencia que muestra. Por tanto, antes de decidir esa parte: (i) confirmar en Netlify qué rama sirve producción y con qué proyecto (checklist §1, hoy **[?]**); (ii) `beta` (6764bbc) ya usa la RPC y `daily_logs`. Mientras `main` sirva la pantalla antigua: **mantener la copia y no proteger la columna**; la parte de `daily_logs` (A) sí se puede decidir ya porque `main` no escribe esa tabla.

### 14.5 Cómo se verificará en `genesis-a25` (cuentas ficticias; cuando se apruebe)
Plan de pruebas, aún **no** escritas ni ejecutadas (las `DSC-02a/DSC-03a/b/c` actuales documentan el comportamiento abierto y deberán invertirse al implementar). Cada caso se prueba antes (debe fallar con la vía abierta) y después, y con una **mutación** (reconceder el privilegio) para comprobar que la prueba detecta el defecto.
| # | Qué se comprueba | Resultado esperado tras A (y la guarda) |
|---|---|---|
| V1 | **El guardado legítimo funciona:** RPC con 5 comidas (atleta ELITE e IGNICION), segundo guardado reemplaza, `schema_version` y copia en `discipline_metrics` como hoy | Igual que DSC-01 |
| V2 | **No se puede alterar por otra vía:** `INSERT` y `UPDATE` directos del atleta con `received_at`/`evidence_state` inventados | Rechazo `42501`; la fila no cambia (resumen `md5` antes/después) |
| V3 | Escribir `discipline_metrics` directo (solo cuando §14.4 lo permita) | Error de campo protegido; la RPC sigue escribiendo la copia |
| V4 | **Históricos legibles:** fixtures `schema_version` 2 y 3 (con y sin foto), creados como `postgres`, se leen por atleta, coach asignado, `get_coach_roster_activity` y la exportación; coach no asignado y otro atleta, 0 filas | Sin cambio de lectura |
| V5 | `DELETE` del atleta sigue rechazado; el Super Admin puede borrar; la baja de la cuenta elimina sus filas en cascada | Igual que hoy |
| V6 | Catálogo: `has_table_privilege('authenticated','public.daily_logs','INSERT'/'UPDATE')` = `false`; `SELECT`/`DELETE` = `true`; `anon` = `false`; huella sin otras diferencias | Solo cambian esos dos privilegios |
| V7 | **Mutación:** `GRANT INSERT, UPDATE` de nuevo | V2 debe fallar (la prueba detecta la reapertura) |
| V8 | **Reversión:** tras el `GRANT`, vuelve el comportamiento de DSC-03; datos intactos | Reversible sin pérdida |
| V9 | Pantalla Disciplina en navegador: guardar y recargar con la rama de integración | Guardado y rehidratación correctos |
Fuera del laboratorio: la huella y V6 se repiten en el entorno de revisión (checklist §5) antes de cualquier decisión sobre el remoto.

## 15. D3 — quién lee la evidencia (lista para decisión)
Propuesta de Diego: el atleta lee la propia; el coach requiere **asignación vigente y permiso explícito de evidencia**. «Evidencia» aquí = las fotos del bucket privado `athlete_evidence` y los metadatos que las acompañan (`photo_path`, y en F5.4 `received_at`/`evidence_state`). **[V]** repositorio; **[?]** sin comprobar.

### 15.1 Qué autoridad define el mapa vigente
El mapa (`docs/GENESIS_MASTER_ROADMAP_2026_11.md`) **no fija una regla de lectura de evidencia por rol y plan**: solo exige separar evidencia recibida, declarada y tiempos (`:13`), «pruebas de permisos» y «Coach visualiza datos, alertas y detalle real» (F6.5, `:68`) y, para otro dominio, consentimiento y revocación (F7.1, `:72`). Las reglas aplicables están en los documentos que el mapa declara complementarios:
- «Modo inmersivo no concede por sí solo acceso a datos sensibles de terceros» (`GENESIS_BETA_EMERGENCY_RELEASE.md:76`).
- Perfiles: Coach Ignición, «lectura/gestión permitida por contrato» (`:69`); Coach Élite, «monitoreo» (`:71`); Atleta Élite, «Arquitecto, Disciplina» (`:74`).
- «Disciplina sigue siendo una aplicación de monitoreo Élite», con «evidencia privada» y «monitoreo del coach» (`GENESIS_C3B14_3C_PRODUCT_REDUCTION_CONTRACT.md:140-154`).
- «Acceso privado sigue la autorización atleta/programa/coach **y el consentimiento**» (`GENESIS_BETA_EXPANDED_A1_INVENTORY.md:452`).
- «Lectura autorizada por relación coach-atleta y **política explícita al cambiar de coach**; no conceder acceso perpetuo a un excoach» (`GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md:126-128`).
Lectura honesta: el mapa respalda «asignación + consentimiento» como principio, pero **no define el permiso explícito de evidencia ni su granularidad**; eso es la decisión pendiente.

### 15.2 Matriz por rol y plan
Columnas: **Documentada** (regla y fuente), **Hoy** (código/RLS), **Propuesta**, **Pendiente**.
| Rol / plan | Documentada | Hoy | Propuesta | Pendiente |
|---|---|---|---|---|
| **Atleta, su propia evidencia** (cualquier plan) | Disciplina es app Élite (BETA_EMERGENCY:74; C3B14:142) | Lee: RLS `can_read_athlete_user_data` y política de `storage` `storage_athlete_evidence_select_authorized` → `can_read_athlete_profile`. **El servidor no comprueba el plan** (la RPC solo pide rol `ATHLETE` activo); la restricción a Élite está en la ruta (`App.jsx:1171`, `requiredApp="discipline"`) | Lee la suya | ¿Reforzar en servidor que solo Élite guarda? (tema de entitlement, no de lectura) |
| **Atleta, evidencia de otro atleta** | Aislamiento total (mapa `:8`) | 0 filas y sin acceso a objetos (DSC-04a/b) | Sin acceso | — |
| **Coach asignado, plan Élite** | «monitoreo» (`:71`) | Lee `daily_logs` y firma URLs de 15 min; basta `athletes_profile.coach_id` (`is_assigned_coach`) | Asignación vigente **+ permiso explícito** | Quién concede el permiso y su valor por defecto (§15.3) |
| **Coach asignado, plan Evolución** | Sin regla de lectura de evidencia; «overrides de entrenamiento/nutrición» (`:70`) | **Igual que Élite: no se distingue plan del coach** en `is_assigned_coach` ni en la UI (`ClientProfile.jsx:743`, pestaña sin condición de plan). Comportamiento real **[?]** (DSC-04 solo probó Élite) | Igual que Élite si el atleta es Élite | ¿Un coach Evolución puede ver evidencia de Disciplina? |
| **Coach asignado, plan Ignición** | «lectura/gestión permitida por contrato» (`:69`), sin definir cuál | Igual (sin distinción) **[?]** | Igual, si el atleta es Élite | ¿El contrato incluye evidencia? |
| **Coach no asignado** | Aislamiento (mapa `:8`) | 0 filas y sin objetos (DSC-04d) | Sin acceso | — |
| **Coach con asignación revocada (excoach)** | «sin acceso perpetuo a un excoach» (VISUAL_ANALYTICS:128) | `coach_id` cambia → `is_assigned_coach` es falso en la **siguiente consulta** (RLS evalúa por petición). Sin probar en el laboratorio **[?]** | Pierde la lectura de **todo** el historial, de inmediato | Ver §15.4 |
| **Coach en modo atleta Élite** (cuenta independiente) | «Modo inmersivo no concede acceso a datos de terceros» (`:76`) | Como atleta, solo lo suyo | Sin cambio | — |
| **Super Admin** | «autoridad existente» (la cuenta maestra no se toca) | Lee todo (`is_super_admin`) | Sin cambio | Si el acceso del Super Admin debe quedar auditado |

### 15.3 La decisión concreta que se necesita (D3)
No existe hoy ningún permiso explícito de evidencia (no hay tabla, columna ni función; búsqueda en el repositorio **[V]**). Hay que decidir **quién lo concede y con qué valor por defecto**:
- **D3-a (recomendada): el atleta lo concede, por asignación, revocable.** Se otorga al aceptar la vinculación con el coach (hoy existen códigos de invitación `invite_code_ignicion/evolucion/elite` en `coaches_profile`) y el atleta puede retirarlo. Coincide con «consentimiento» del inventario (`:452`) y con la revocación del mapa.
- **D3-b: se deriva del plan del coach** (p. ej., solo coach Élite). No requiere dato nuevo, pero el mapa no lo define y no hay consentimiento.
- **D3-c: ambos** (plan del coach **y** consentimiento del atleta).
Además, tres puntos menores que dependen de la elección: (1) **valor por defecto para las asignaciones ya existentes** (concedido para no cambiar lo que ven hoy, o denegado hasta confirmar: hoy el coach Élite asignado sí ve fotos); (2) **alcance**: ¿el permiso cubre solo las fotos o también `photo_path` y los metadatos de `habits_data`? La RLS actual es por fila: **no puede ocultar una clave del JSON**, así que ocultar metadatos exigiría una vista o RPC de lectura; (3) si debe quedar **registro de auditoría** de cada lectura firmada.

### 15.4 Comportamiento esperado al revocar una asignación (propuesta, para aprobar)
1. La **siguiente** lectura de `daily_logs` y de objetos de `athlete_evidence` por el excoach es **denegada** (RLS por petición): no depende del navegador del coach.
2. **No se invalidan las URLs ya firmadas**: son portadoras y vencen a los 15 minutos (`evidenceStorageService.js:4`). Es el límite real de la revocación inmediata; si se exige menos, hay que acortar la vigencia (decisión aparte).
3. La pantalla abierta del coach conserva lo ya cargado hasta recargar; al recargar muestra «sin acceso», sin datos.
4. Los datos **no se borran**; el atleta conserva todo su historial. La retención de 48 h (D4) sigue aparte.
5. El **nuevo coach no hereda** historial ni evidencia por la asignación: requiere su propio permiso (D3-a) o la regla que se elija; la política al cambiar de coach debe ser explícita (VISUAL_ANALYTICS:127).
6. Si se **revoca solo el permiso** (sin quitar la asignación), el coach sigue asignado para el plan y lo declarado, pero pierde la evidencia (alcance a decidir en el punto 2 de §15.3).
Pruebas previstas en `genesis-a25` (cuando se apruebe): asignado ELITE/EVOLUCION/IGNICION lee y no escribe; reasignar el atleta a otro coach → el primero recibe 0 filas y error de objeto en la siguiente petición; una URL firmada antes de la revocación sigue sirviendo hasta su vencimiento (se mide, no se promete); sin permiso explícito → sin fotos; el nuevo coach no ve el historial previo.

## 16. Plan local de implementación para F6 (propuesta; nada se ejecuta hasta aprobar D5 y D3)
Cada paso tiene su compuerta; los pasos de SQL se redactan en `supabase/proposed-migrations/`, se prueban primero en `genesis-a25` y luego en el entorno de revisión, y no tocan el remoto sin autorización aparte.
| Paso | Contenido | Compuerta |
|---|---|---|
| 0 | Hecho de entorno: qué rama sirve producción y con qué proyecto Supabase (`main` aún usa `discipline_metrics`, §14.4) | Lectura en el panel de Netlify (Diego) |
| 1 | Pruebas «en rojo» en el laboratorio: invertir DSC-02/DSC-03 y añadir V1–V9 (§14.5) y la matriz de §15.2 | D5 y D3 aprobadas |
| 2 | SQL de D5 (A y, si procede, la guarda): archivo en `proposed-migrations/`, sin aplicar; pruebas V1–V9 en verde en el laboratorio | Paso 1 |
| 3 | Cliente (F6.1): la pantalla genera los espacios desde el plan (1..N) y mantiene el modo de 5 para históricos (§13) | D1 (tope y cambio de plan) |
| 4 | RPC v4 (F6.2): `plan_ref`, tiempos, 1..N y compatibilidad con 5 espacios; la copia en `discipline_metrics` se mantiene (§12, etapa B) | Pasos 2 y 3 |
| 5 | Permiso de evidencia y lectura del coach (F6.5) según D3 y revocación (§15.4) | D3 |
| 6 | F6.4 retención/purga: **solo diseño** hasta resolver D4 y el respaldo | D4 |
| 7 | Revisión aislada completa (checklist) y decisión de Diego sobre el remoto | Autorizaciones del checklist §8 |

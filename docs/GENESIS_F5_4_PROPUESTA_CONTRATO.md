# F5.4 — propuesta de contrato: comidas del plan, registro diario, evidencia y horarios (PROPUESTA, 18 noviembre 2026)

**Estado: PROPUESTA para revisión. No se implementó nada, no se creó ningún esquema, no se cambió el mapa maestro y no se tocó ninguna migración.**
**Decisiones de diseño indicadas por Diego (actualización del 20 nov 2026), que esta propuesta adopta como base:** (1) el registro admite de **1 a N comidas según el plan** (no 5 fijas); (2) **`daily_logs` será la fuente del registro diario**; (3) los **registros históricos de cinco espacios deben seguir siendo legibles**. Quedan **pendientes** los permisos de lectura de la evidencia y la retención de 48 h. El análisis de dependencias de `athletes_profile.discipline_metrics` y la transición están en §11–§13.
**Actualización del 20 nov 2026 (segunda pasada):** D5 y D3 quedan **listas para decisión** (§14 y §15, con recomendación, matriz y verificación) y se añade el plan local de implementación para F6 (§16). Dirección de diseño para D5 indicada por Diego: la RPC es la única vía autorizada para guardar el registro de comidas y sus metadatos validados. **D4 (retención y purga de 48 h) sigue pendiente.**
**Actualización de la tercera pasada (20 nov 2026):** D5 se **validó en `genesis-a25`** (§14.6) y la validación **corrigió la recomendación anterior**: revocar solo `INSERT`/`UPDATE` rompe la RPC, porque `save_daily_discipline_checkin` es `SECURITY INVOKER` desde `…002b6c3a` (también en el remoto). D3 queda fijada como **D3-a** (§17, contrato para F6). P0 parcialmente resuelto (§14.4).
**Actualización de la cuarta pasada (20 nov 2026):** A2 fue autorizada como candidata y se revisó su autorización (§14.7): **veredicto: apta para revisión aislada con un ajuste ya incorporado y probado** (conservar el `search_path` vacío en vez de restaurar el original). P0 completado con el enlace inmutable del despliegue (§14.4). D3-a sigue como contrato para F6 y D4 pendiente. Sigue siendo una propuesta: ningún esquema, RPC, permiso ni purga se implementó, y el mapa maestro no se modificó.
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
| **D5 (prerrequisito)** | **La RPC como única vía** para guardar el registro de comidas y sus metadatos validados | **Candidato A2 validado en el laboratorio y revisado (§14.6, §14.7): apta para revisión aislada** con el `search_path` vacío conservado. Solo `REVOKE` rompe la RPC (comprobado). A2 = RPC `SECURITY DEFINER` + `REVOKE INSERT, UPDATE` + comentario; revierte para esa función la decisión 002B6.C.3.A (autorizada como candidata). `discipline_metrics` queda **fuera** | Todo lo que dependa de «recibida por el servidor» (F6.2, F6.4, F6.5, F8.2) |
| **D3** | Permisos de lectura de la evidencia | **Decidida: D3-a (§17)**: el atleta concede acceso explícito y revocable por asignación vigente; las asignaciones existentes parten **sin** permiso. Es **contrato para F6**: no se implementó nada | F6.5, F8.2, pruebas de acceso cruzado |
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
| RPC `save_daily_discipline_checkin` (**`SECURITY INVOKER`** con `search_path` vacío desde `20260903012045_…_002b6c3a.sql`, **comprobado también en el remoto** en solo lectura el 20 nov; propietaria `postgres`; solo rol `ATHLETE` activo; **se ejecuta con los privilegios del llamante**) | **Único `INSERT … ON CONFLICT DO UPDATE`** en todo el repositorio | `UPDATE` (copia idéntica) | `…002b5a2b2a.sql:298-317` [V] |
| Pantalla Disciplina (`MonitoreoDisciplina.jsx`, rama de integración y `beta`) | Solo lectura (`:150`); guarda **solo por la RPC** | Parche local del estado (`:296`), no escribe | [V `git grep`] |
| Arquitecto/Nutrición (F5), TrainerPro, Women's, onboarding | **Ninguno** escribe | **Ninguno** escribe | [V `git grep` en `src/` y `supabase/functions/`] |
| Funciones de borde | Solo lectura (`generate-athlete-analysis:319`) | No la usan | [V] |
| Ciclo de vida de la cuenta | Borrado **en cascada** (`daily_logs_user_id_fkey … on delete cascade` hacia `users_master`, `…002b4a.sql:325-328`): lo ejecuta el sistema, no depende de privilegios de `authenticated` sobre la tabla | — | [V]; comportamiento real con una baja **[?]** (se prueba en §14.5) |
| Super Admin directo (PostgREST) | Permitido por RLS (`daily_logs_insert_self`/`update_self`/`delete_super_admin`), **sin pantalla** que lo use | Exento de la guarda | [V políticas]; ningún uso en código |
| Laboratorio / migraciones (`postgres`, `service_role`) | Fixtures y resúmenes de lectura (`a21–a23` solo hacen `md5` de lectura) | — | [V] |
| **`main` desplegado (rama `origin/main`, df96a09, 24 ago)** | No escribe ni lee `daily_logs` en el navegador | **Escribe directo** (`MonitoreoDisciplina.jsx:146`, `.update({ discipline_metrics })`) **y lo lee** (`:73-85` y `ClientProfile.jsx:375`, adherencia del coach) | [V `git show origin/main`]; **si `main` está desplegado y con qué proyecto Supabase: [?]** (ver checklist §1) |

Conclusión: en la rama de integración y en `beta`, **ninguna operación legítima** escribe `daily_logs` salvo la RPC. `discipline_metrics` es otra cosa: `main` todavía la usa.

### 14.2 Alternativas comparadas (corregida el 20 nov 2026 tras la validación)
Como la RPC es `SECURITY INVOKER`, **escribe con los privilegios del propio atleta**: no hay forma de cerrar la escritura directa por permisos sin tocar la RPC. La recomendación de la segunda pasada («solo `REVOKE`») **era incorrecta** y se descarta con evidencia (V1x).
| | **A. Solo `REVOKE INSERT, UPDATE`** | **A2. RPC `SECURITY DEFINER` + `REVOKE`** | B. Guarda por disparador con marca de transacción | C. Escritor `DEFINER` privado que invoca la RPC |
|---|---|---|---|---|
| Resultado en el laboratorio | **Rompe la RPC** («permission denied»; no guarda nada) | **Funciona** (V1–V9) | No probado | No probado |
| Cambio | 1 sentencia | 3 sentencias (`ALTER FUNCTION … SECURITY DEFINER`, `REVOKE`, `COMMENT`); el `search_path` vacío **no se toca** (ver §14.7: restaurar el original abre un secuestro con privilegios elevados); sin cambiar el cuerpo de la RPC | Reemplazar el cuerpo de la RPC (poner una marca) y de la guarda; la marca la podría fijar cualquier sesión SQL | Función nueva + cambiar el cuerpo de la RPC |
| Decisión previa que toca | — | **Revierte para esta función 002B6.C.3.A** («ejecutar bajo la identidad RLS del llamante»), que la había pasado a `INVOKER` para quitar elevación innecesaria | — | Añade una función con privilegios elevados |
| Por qué es aceptable | — | La RPC ya valida `auth.uid()`, rol `ATHLETE` activo, contenido y ámbito de fotos, y era `DEFINER` en su diseño original; la elevación pasa a ser **necesaria** (es la que permite cerrar la tabla) | Menos fuerte que un privilegio | La elevación queda aislada |
| Reversión | — | Instantánea (`d5-A2-definer-revoke.revert.sql`; catálogo idéntico al inicial, V8a) | Restaurar funciones | Retirar función |
| Verificable por catálogo | — | **Sí** (`has_table_privilege`, `prosecdef`) | No | Parcial |

### 14.3 Recomendación para D5 (revisada)
1. **`daily_logs`: candidato A2**, **sujeto a tu decisión explícita** sobre revertir 002B6.C.3.A para esta función. Es el cambio mínimo que cierra la vía, conserva todos los flujos inventariados, se comprueba por catálogo y se revierte sin pérdida. Si prefieres no volver a elevar la RPC, B o C requieren cambiar su cuerpo y no se han probado.
2. **`discipline_metrics`: no se toca.** Dos razones nuevas: (i) producción (`main`) la **escribe directo** (§14.4); (ii) como la RPC es `INVOKER`, su `UPDATE` de la copia pasa por la rama «self» de la guarda de perfil: proteger la columna **rompería también el guardado de la RPC** salvo que A2 (`DEFINER`) esté aplicado. Retomar tras A2 y tras retirar la escritura en `main`.
3. Nada de esto se aplica fuera del laboratorio; el SQL candidato vive en `tools/local-lab/a25/d5-*.sql` (no en `migrations/` ni en `proposed-migrations/`).

### 14.4 Condición bloqueante para `discipline_metrics` y resultado de P0 (20 nov 2026)
`origin/main` (df96a09, 24 ago; despliegue verificado por Diego en Netlify, proyecto `genesis-os-pro`) conserva la pantalla antigua que **guarda `discipline_metrics` directo desde el navegador** y la lee en `ClientProfile.jsx:375` para la adherencia que ve el coach. **P0, comprobación en solo lectura del build publicado:** el JavaScript público de producción (`https://genesis-os-pro.netlify.app/`, activo `index-DOm1FK2C.js`, consultado el 20 nov 2026 ~04:24 UTC) incrusta como destino de Supabase el proyecto **`kfcprkjhlcimdfcxputm`** («Genesis Suite», el único proyecto de la cuenta); **no** contiene la llamada a `save_daily_discipline_checkin` (0 coincidencias) y sí `discipline_metrics` (2). El build de `beta` (`index-DtWEiAmE.js`) apunta al **mismo** proyecto y **sí** usa la RPC (1). Fuente: descarga pública del HTML y del activo; solo se registra el identificador del proyecto (no claves). **Enlace inmutable (cuarta pasada):** el despliegue de producción `6a8cdd9651901500087ee208` (rama `main`, commit df96a09, según la verificación de Diego en Netlify) se consultó por su enlace inmutable `https://6a8cdd9651901500087ee208--genesis-os-pro.netlify.app/`: sirve el **mismo** activo `index-DOm1FK2C.js` (mismo tamaño, 1.664.187 bytes, y mismo SHA-256 que el servido por la URL de producción; mismo `ETag` del HTML) e incrusta el mismo proyecto **`kfcprkjhlcimdfcxputm`**, sin la llamada a la RPC. **P0 queda resuelto para el proyecto.** **Límites:** la vinculación identificador de despliegue → commit df96a09 es la que aportó Diego (no se puede deducir del contenido público); no se vio la configuración de Netlify (conector sin autorizar), así que otros contextos o variables de entorno no se confirmaron. Consecuencia: proteger `discipline_metrics` rompería hoy el guardado de producción, y la parte de `daily_logs` (A2) **no** afecta a `main` porque no escribe esa tabla.

### 14.5 Cómo se verificará en `genesis-a25` (cuentas ficticias; cuando se apruebe)
Pruebas **escritas y ejecutadas en el laboratorio** (`npm run lab:a25:d5` y `npm run lab:a25:d5browser`, resultados en §14.6); las `DSC-02a/DSC-03a/b/c` de `lab:a25:discpaths` siguen documentando el comportamiento abierto (estado inicial) y solo se invertirían al implementar. Cada caso se prueba antes (debe fallar con la vía abierta) y después, y con una **mutación** (reconceder el privilegio) para comprobar que la prueba detecta el defecto.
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

### 14.6 Resultado de la validación en `genesis-a25` (20 nov 2026)
Destino confirmado antes de cada SQL (`assertTarget`: etiqueta de proyecto y puerto de `genesis-a25`); cuentas ficticias; históricos v2/v3 **ficticios con la estructura observada** (no se copió ningún dato remoto). `npm run lab:a25:d5`: **59 PASS / 0 FAIL** (run `81c222`); `npm run lab:a25:d5browser`: **7 PASS / 0 FAIL** (run `d5b6badc7`). Cada ejecución termina con el catálogo **idéntico** al inicial.
| Caso | Resultado |
|---|---|
| V0 (línea base) | Antes del cambio el atleta escribe directo `daily_logs` con `received_at`/`evidence_state` inventados: INSERT y UPDATE aceptados |
| **V1x (candidato A)** | **Solo `REVOKE`: la RPC falla con «permission denied» y no guarda nada** → candidato descartado |
| V1 (A2) | La RPC guarda 5 comidas para el atleta ELITE y el IGNICION; sigue exigiendo 5; el segundo guardado reemplaza; `schema_version` 3; la copia en `discipline_metrics` sigue idéntica; la validación de ámbito de foto sigue activa; una cuenta que no es atleta sigue sin poder guardar |
| V2 | INSERT, UPDATE de `habits_data`, UPDATE de `compliance_score` y upsert directos → `42501`; también para el atleta IGNICION, el coach asignado y anónimo; 0 filas con `received_at` inventado; históricos sin cambio. (Informativo: el Super Admin también pierde la escritura directa) |
| V3 | `discipline_metrics` **sin cambios de comportamiento** (el atleta aún la escribe directo; la RPC sigue escribiendo la copia); cuerpo de la guarda de perfil intacto |
| V4 | Históricos v2 (con `photo_url` heredada), v3 sin foto y v3 con foto: legibles por el atleta (consulta de Disciplina), el coach asignado (panel), la exportación y `get_coach_roster_activity` (última fecha 2026-01-12); coach no asignado y otro atleta, 0 filas; contenido idéntico por hash |
| V5 | El atleta sigue sin borrar; el Super Admin sí; la baja de la cuenta elimina sus registros en cascada |
| V6 | Solo cambian INSERT/UPDATE de `authenticated` (SIUD+TRG → S-D+TRG, tabla y columnas) y la definición de la RPC (`DEFINER`); políticas, disparadores, RLS, columnas, restricciones y las otras funciones, idénticos |
| V7 | **Mutación:** reconceder el privilegio de tabla reabre la escritura (la prueba lo detecta); reaplicar la cierra; un `GRANT` **por columna** también reabre UPDATE (por eso V6 compara privilegios por columna) |
| V8 | **Reversión:** el catálogo es idéntico al inicial; vuelve la escritura directa; la RPC funciona; los 3 históricos intactos (hash) |
| V9 | Navegador (Chrome, app de la rama de integración, A2 aplicado): la pantalla Disciplina guarda por la RPC, `daily_logs` queda con 1 registro v3 de 5 comidas y tras recargar rehidrata los valores; 0 errores de página y 0 respuestas HTTP de error |
**Hallazgos laterales:** (i) en el laboratorio `authenticated` tiene además `TRUNCATE`/`REFERENCES`/`TRIGGER` y `anon` tiene privilegios de tabla sobre `daily_logs`; en el **remoto** (catálogo, solo lectura) `authenticated` solo tiene `SELECT/INSERT/UPDATE/DELETE` y `anon` ninguno: la alineación de privilegios del laboratorio no cubre `daily_logs` en esos extremos (no afecta a INSERT/UPDATE). (ii) Hay que **mantener fuera** la propuesta SQL de coexistencia de F5 y `discipline_metrics`: ninguna se tocó. (iii) Para la pantalla, la ruta `/client/disciplina` exige la app «discipline» (plan Élite): se fijó `b2c_plan='ELITE'` en el atleta ficticio y se restauró.

### 14.7 Revisión de autorización de A2 y veredicto (20 nov 2026)
Alcance: la migración `20260903012045_…_002b6c3a.sql` y el cuerpo vigente de `save_daily_discipline_checkin`. **El cuerpo del laboratorio es el del remoto** (hash del texto de la función igual tras normalizar los `\r`, solo lectura en el remoto). Pruebas: `npm run lab:a25:d5auth` → **37 PASS / 0 FAIL** (run `add0d1`); además `lab:a25:d5` 59/0 (run `e65ef6`) y `lab:a25:d5browser` 7/0 (run `d5b09f699`) repetidos con el candidato ajustado. Cada ejecución termina con la función y `daily_logs` **idénticos al inicial**.

**Qué dependía de la RLS bajo `SECURITY INVOKER` y cómo se cumple con A2**
| Regla que imponía la RLS o una guarda al ejecutar como el atleta | Cómo se cumple con A2 | Evidencia |
|---|---|---|
| `daily_logs`: `INSERT`/`UPDATE` solo con `user_id = auth.uid()` (políticas) y canonicalización de identidad (`guard_daily_log_write`) | La fila se inserta con `v_uid := auth.uid()` y el `ON CONFLICT` solo toca `(user_id, log_date)` propio; el `UPDATE` de perfil filtra por el `id` del propio perfil. Las guardas no se ejecutan (el propietario `postgres` está exento) pero ya no hacen falta | A2-4a/b/f/g: un payload con `user_id`, `athlete_id`, `log_date` y `received_at` ajenos se ignora; otro atleta y su perfil no cambian; del perfil propio solo cambia `discipline_metrics` |
| `users_master`/`athletes_profile`: solo se veían las filas propias | Consultas explícitas por `v_uid`; rol `ATHLETE` y estado `ACTIVE` exigidos | A2-3a: coach, Super Admin, atleta suspendido y atleta sin perfil rechazados igual que con INVOKER |
| `storage.objects`: la existencia de la foto se comprobaba con la RLS de lectura del atleta | Primero el **ámbito** (`athlete_id_from_evidence_object_name` debe ser el propio atleta) y después la existencia, ya sin RLS, solo en el bucket `athlete_evidence` | A2-3a..d: 12 casos de fotos con el mismo resultado, mensaje y ruta almacenada bajo INVOKER y bajo A2; foto ajena existente e inexistente dan el **mismo** error (sin oráculo de existencia); objeto propio en otro bucket rechazado; URL heredada propia normalizada |
| `athletes_profile`: la guarda de campos protegidos (rama «self») | Solo se escribe `discipline_metrics`; el resto del perfil no cambia | A2-4g (hash de las demás columnas) |
| Validaciones de contenido, tamaño, zona horaria, 5 comidas | Son del cuerpo, que no cambia | A2-2a (hash del cuerpo igual) y A2-3a |
**Propietario y privilegios efectivos.** Propietario `postgres`: `BYPASSRLS`, no superusuario, igual en el remoto (catálogo, solo lectura). El cuerpo **no usa SQL dinámico**, **escribe solo en `public.daily_logs` y `public.athletes_profile`**, y toda referencia a tabla o vista está calificada con esquema (A2-6a..c).
**EXECUTE.** Las ACL no cambian con `ALTER FUNCTION`: `postgres`, `authenticated` y `service_role`; **ni `anon` ni `PUBLIC`** (A2-2c/d; el remoto es igual: `postgres, service_role, authenticated`). Un llamante anónimo recibe permiso denegado (A2-3a, mismo resultado que bajo INVOKER).
**`search_path` (el ajuste).** La variante autorizada «conservar el original» (`public, private, storage, pg_temp`) **no es segura con privilegios elevados**: en el laboratorio, un objeto hostil `public.pg_column_size(jsonb)` (firma más específica que la de `pg_catalog`) **se ejecutó dentro de la función elevada** (A2-5b). Con el `search_path` **vacío** que la remediación 002B6.C.3.A dejó en la función, el mismo objeto **no se ejecuta** (A2-5a) y todas las funciones sin calificar que usa el cuerpo viven en `pg_catalog` (A2-6d). Por eso A2 **conserva el `search_path` vacío** y no lo cambia. Plantar ese objeto exige `CREATE` en `public`, que `authenticated` y `anon` **no** tienen (laboratorio y remoto); el ajuste elimina el riesgo sin coste.
**Escritor privado de privilegios acotados (comparación).** Se probó en el laboratorio un propietario dedicado sin `BYPASSRLS` y con los `GRANT` de esquema, tabla y `auth.uid()` necesarios: **la RPC falla** (la RLS le oculta las filas; A2-7b/c). Con `BYPASSRLS` no se consiguió un guardado válido con los `GRANT` enumerados (A2-7d, resultado sin resolver) y cambiar el propietario exige `CREATE` en `public` para el nuevo propietario. Si existiera, reduciría el alcance de postgres a 2 tablas, pero **no está justificado hoy**: el cuerpo es estático y calificado, la superficie elevada es de 2 tablas, el proyecto ya tiene 16 funciones `DEFINER` en `public` (su propietario no se comprobó una a una), y la viabilidad de un rol con `BYPASSRLS` en el Supabase alojado **no se comprobó [?]**. Lo justificaría: una exigencia de mínimo privilegio, que el cuerpo incorpore SQL dinámico o más tablas, o la confirmación de que el alojado admite el rol.

**Diferencias laboratorio ↔ remoto que afectan la conclusión (solo lectura en el remoto)**
| Aspecto | Laboratorio | Remoto | Efecto |
|---|---|---|---|
| Privilegios de `daily_logs` | `authenticated` además `TRUNCATE`/`REFERENCES`/`TRIGGER`; `anon` con privilegios de tabla | `authenticated` solo `SELECT/INSERT/UPDATE/DELETE`; `anon` ninguno | No afecta a `INSERT`/`UPDATE`; el laboratorio no está alineado en `daily_logs` |
| Tablas de `storage` | **No existen**: la prueba crea y elimina un `storage.objects` mínimo con la política de lectura del remoto | Reales, con 2 políticas de evidencia y bucket privado | Las pruebas de fotos reproducen la lógica pero no el servicio real de almacenamiento: **se repiten en el entorno de revisión** |
| Disparador `trg_guard_athlete_legacy_nutrition` en `athletes_profile` | Instalado (propuesta de coexistencia) | Ausente | No interviene: A2 solo escribe `discipline_metrics` |
| Texto de la función | Igual tras normalizar `\r` | Con `\r` | Ninguno |

**Riesgos y puntos a decidir antes de aplicar fuera del laboratorio**
1. **Contradice la decisión documentada de 002B6.C.3.A** («invoker es obligatorio», comentario y comprobaciones posteriores de esa migración): A2 requiere una migración posterior que actualice el comentario (ya incluido) y **volver a ejecutar esa migración fallaría** en sus comprobaciones posteriores; el orden de versiones lo evita.
2. El asesor de seguridad de Supabase suele advertir de funciones `DEFINER` ejecutables por usuarios con sesión en un esquema expuesto: aquí es intencional y acotado a `authenticated`; conviene registrarlo como excepción **[?]** (no se ejecutó el asesor).
3. Cualquier atleta puede llamar a la RPC (el servidor no comprueba el plan; la restricción a Élite está en la ruta): sin cambio respecto de hoy.

**Veredicto: A2 apta para revisión aislada**, con el ajuste ya incorporado (sin cambiar el `search_path`). No se encontró brecha de autorización: identidad, alcance de la fila, referencias de fotos y EXECUTE se comportan igual que bajo INVOKER, y la escritura directa queda cerrada (V1–V9). Quedan por confirmar en el entorno de revisión, no aquí: el servicio real de almacenamiento, el asesor de seguridad y el comportamiento con el catálogo del Supabase alojado. **No** se aplicó nada fuera del laboratorio y el SQL candidato sigue en `tools/local-lab/a25/`.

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

### 15.3 La decisión concreta que se necesitaba (D3) — **resuelta: D3-a, ver §17**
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
| 2 | SQL de D5 (candidato **A2**, tras tu decisión sobre 002B6.C.3.A): ya validado en el laboratorio (`lab:a25:d5`, `lab:a25:d5browser`); falta redactarlo como archivo de `proposed-migrations/` y repetir V1–V9 en el entorno de revisión | Decisión sobre A2 y P1/P3 |
| 3 | Cliente (F6.1): la pantalla genera los espacios desde el plan (1..N) y mantiene el modo de 5 para históricos (§13) | D1 (tope y cambio de plan) |
| 4 | RPC v4 (F6.2): `plan_ref`, tiempos, 1..N y compatibilidad con 5 espacios; la copia en `discipline_metrics` se mantiene (§12, etapa B) | Pasos 2 y 3 |
| 5 | Permiso de evidencia y lectura del coach (F6.5) según D3 y revocación (§15.4) | D3 |
| 6 | F6.4 retención/purga: **solo diseño** hasta resolver D4 y el respaldo | D4 |
| 7 | Revisión aislada completa (checklist) y decisión de Diego sobre el remoto | Autorizaciones del checklist §8 |

## 17. D3-a adoptada — contrato de lectura de evidencia para F6 (20 nov 2026; no implementado)
**Decisión de Diego:** el atleta concede acceso explícito y revocable **por asignación vigente**; las asignaciones existentes parten **sin permiso** hasta que el atleta lo conceda. D3 queda como **contrato para F6**: no se creó tabla, RPC, política ni pantalla, y el mapa maestro no se modificó. D4 sigue pendiente.

### 17.1 Reglas
1. **Atleta:** lee su propia evidencia (sin cambio).
2. **Coach:** lee evidencia del atleta solo si se cumplen **a la vez** (i) asignación vigente (`athletes_profile.coach_id`) y (ii) permiso explícito del atleta **vigente** (concedido y no revocado) para **esa** asignación.
3. **Por asignación:** el permiso pertenece al par atleta–coach de la asignación actual. Una asignación nueva (otro coach, o el mismo tras una baja) **empieza sin permiso**; no se hereda.
4. **Estado inicial:** todas las asignaciones existentes empiezan **sin permiso** (sin migración que lo conceda por defecto).
5. **Alcance del permiso (evidencia):** la foto, su ruta (`photo_path`), la emisión de URLs firmadas y sus metadatos de evidencia (`received_at`, `evidence_state`, formato/tamaño, hora de captura). **No cubre** lo declarado ni los números (estado declarado de cada comida, agua, sueño, pasos, entrenamiento), que siguen el acceso por asignación existente.
6. **Super Admin:** sin cambio (autoridad existente); si su lectura debe quedar auditada, se decide aparte.
7. El plan del coach (Ignición/Evolución/Élite) **no** condiciona el permiso en este contrato (se descartan D3-b y D3-c).

### 17.2 Consecuencias de diseño (para F6; no se implementan aquí)
- **Lectura de `daily_logs` por el coach:** la RLS actual es por fila y **no puede ocultar claves del JSON**; hoy el coach recibe `photo_path` dentro de `habits_data`. Para cumplir el alcance de §17.1.5 el coach debe leer el registro a través de una vista o RPC que **retire los campos de evidencia** si no hay permiso, y se debe retirar su `SELECT` directo a la tabla (impacta a `CoachMonitoringPanel.jsx:100`). La función de borde `generate-athlete-analysis` (rol de servicio, `index.ts:319`) debe respetar el mismo permiso o no usar fotos.
- **Almacenamiento:** la política `storage_athlete_evidence_select_authorized` → `private.can_read_athlete_evidence_object` debe exigir el permiso además de la asignación. Como `createSignedUrl` se ejecuta bajo esa RLS, el bloqueo cubre también la emisión de URLs firmadas (a probar).
- **Dónde vive el permiso:** sin decidir. Referencia, no compromiso: una tabla de concesiones con atleta, coach, fecha de concesión y de revocación, escrita solo por RPC del atleta (se aplicaría D5: nadie escribe directo).
- **Pantallas:** el atleta necesita ver y cambiar el permiso (Disciplina); el coach necesita un estado «sin permiso de evidencia del atleta» y, opcionalmente, una forma de solicitarlo (sin decidir).

### 17.3 Impacto en coaches que hoy ya tienen acceso
Hoy **todo coach asignado**, de cualquier plan, firma URLs y ve fotos sin ningún permiso (`is_assigned_coach`). Al activar D3-a, **todos pierden ese acceso a la vez** hasta que cada atleta lo conceda: el panel mostrará «sin permiso de evidencia» y ningún coach verá fotos nuevas ni antiguas. Es un **cambio de comportamiento visible** (la rama `beta` ya muestra fotos al coach Élite) y exige coordinar el lanzamiento: la pantalla de concesión del atleta debe existir **antes** de activar la política, y los atletas deben ser avisados. En el remoto hay hoy 2 filas de `daily_logs` de 1 usuario (agregado), por lo que el volumen real afectado es mínimo; no se midió el número de fotos [?].

### 17.4 Revocación (permiso o asignación)
1. Si el atleta **revoca el permiso**, o la asignación **termina o cambia de coach**, la **siguiente** lectura de evidencia (fila con `photo_path`, objeto del bucket, emisión de URL firmada) es **denegada**: la RLS se evalúa por petición y no depende del navegador del coach.
2. **Vigencia residual:** las URLs firmadas **ya emitidas** siguen sirviendo hasta su vencimiento: **15 minutos** (`DEFAULT_SIGNED_URL_TTL_SECONDS`, `evidenceStorageService.js:4`). Es el límite real de la revocación; si se exige menos, se acorta la vigencia (decisión aparte, con su coste de renovación). Lo que el coach ya tiene abierto o en caché del navegador permanece hasta recargar.
3. La pantalla abierta del coach no se actualiza sola: al recargar o en su próxima consulta muestra el estado «sin permiso»; sin eventos manuales puede tardar un ciclo de consulta.
4. Los datos **no se borran** y el atleta conserva todo; la retención de 48 h (D4) es independiente.
5. Si la asignación cambia, el **nuevo** coach no recibe nada hasta que el atleta le conceda su propio permiso (§17.1.3).
6. Re-concesión: queda por decidir si volver a conceder al mismo coach revela la evidencia anterior o solo la posterior.

### 17.5 Decisiones que quedan abiertas dentro de D3-a
Dónde se guarda y cómo se audita el permiso; si debe poder solicitarse desde el coach; si la re-concesión revela el historial; si se acorta la vigencia de 15 min; auditoría de lecturas del Super Admin; texto y momento del aviso a atletas y coaches antes de activar.

### 17.6 Pruebas previstas en `genesis-a25` (cuando se implemente)
Sin permiso, el coach asignado no obtiene `photo_path`, objeto ni URL firmada y sí lo declarado; con permiso, sí; revocar el permiso y revocar la asignación bloquean la **siguiente** lectura; una URL emitida antes de revocar sigue sirviendo hasta su vencimiento (se **mide**, no se promete); una asignación nueva parte sin permiso; coach no asignado y otro atleta, sin acceso; atleta Élite/Ignición, igual; el Super Admin conserva el acceso.

## 18. Siguiente encargo propuesto: revisión aislada de A2 (preparado; no iniciado)
**Pendiente de tu autorización exacta** (ver checklist §10). Orden: (1) P1 crear el proyecto Supabase de revisión; (2) P2 credencial de solo lectura para el volcado de esquema; (3) comparar migraciones y catálogo (checklist §3); (4) con P3a, aplicar **solo** el SQL de A2 en el proyecto de revisión (primero redactado como archivo de `supabase/proposed-migrations/`, que hoy **no** existe: A2 vive en `tools/local-lab/a25/`); (5) repetir `lab:a25:d5`, `lab:a25:d5auth` y `lab:a25:d5browser` contra ese proyecto con el servicio de almacenamiento real; (6) ejecutar el asesor de seguridad y registrar la excepción; (7) informe y decisión tuya sobre el remoto. La propuesta de coexistencia `20261113120000` **no** forma parte de este encargo (P3b, aparte).

# F5.4 — propuesta de contrato: comidas del plan, registro diario, evidencia y horarios (PROPUESTA, 18 noviembre 2026)

**Estado: PROPUESTA para revisión. No se implementó nada, no se creó ningún esquema, no se cambió el mapa maestro y no se tocó ninguna migración.**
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
- Resolver el segundo almacén (`athletes_profile.discipline_metrics`): o se deja como vista derivada o se retira de la ruta de lectura; decisión pendiente **[?]**.
- No reimplementar el plan efectivo: el panel del coach y el atleta siguen usando la RPC existente; para días pasados se necesitaría una RPC de lectura por fecha (F8), no una copia.

## 8. Qué falta decidir antes de implementar (no se avanza sin esto; el orden está en §10)
1. Opción A, B o C para el vínculo y para la purga de 48 h.
2. Si el registro diario debe admitir más o menos de 5 comidas (cambia una restricción actual de la RPC).
3. Quién puede leer la evidencia (por plan del coach) y desde qué plan.
4. Si `consumed_at_declared` es obligatorio, opcional o inexistente en la beta.
5. Qué hacer con `athletes_profile.discipline_metrics` (duplicado).
6. Regla de `compliance_score` (hoy `NULL`) y cómo se relaciona con previsto/declarado, sin imputar conducta.
7. Si el mapa debe reubicar este texto de F5.4 en F6.2.

## 9. Pruebas previstas (cuando se apruebe)
Con `genesis-a25` y datos ficticios, sin tocar el remoto: (a) la RPC rechaza `received_at`/`evidence_state` enviados por el cliente; (b) `plan_ref` con una versión de otro programa se rechaza; (c) un guardado posterior conserva `received_at`; (d) registros `schema_version` 3 siguen legibles; (e) permisos por rol y plan (atleta, coach asignado, coach no asignado, otro atleta, Super Admin); (f) datos ausentes no se imputan; (g) una foto sin comida vinculada se muestra como «recibida, sin vínculo»; (h) la purga de 48 h, solo si se aprueba, se prueba primero en seco y con respaldo.

## 10. Decisiones que condicionan F6 y F8: orden y dependencias (19 noviembre 2026)
Con la opción B como dirección provisional, estas cuatro decisiones condicionan el resto. Se enumeran por el orden en que desbloquean trabajo.

| # | Decisión | Por qué va en este orden | Qué trabajo depende de ella |
|---|---|---|---|
| **D1 (primero)** | **Cantidad de comidas** del registro: 1..N según el plan (`plan_ref` por elemento) o 5 espacios fijos | Define el contrato de la RPC `save_daily_discipline_checkin` (hoy exige exactamente 5), la forma de `plan_ref` y la pantalla de registro; sin ella no se puede diseñar el `schema_version` siguiente | F6.1/F6.2 (RPC y pantalla), F6.5 (vista del coach), F8.2/F8.5 (qué se compara), las pruebas de §9 |
| **D2** | **Fuente del dato duplicado**: `daily_logs.habits_data` frente a `athletes_profile.discipline_metrics` (la RPC escribe ambos) | Decide dónde se lee `plan_ref` y los tiempos; conviene resolverla junto con D1 porque cambia cada lectura | F6.5 y F8 (todas las lecturas), migración de registros existentes, coherencia entre pantallas |
| **D3** | **Permisos de lectura de la evidencia** (coach asignado, según su plan IGNICION/EVOLUCION/ELITE; Super Admin; ninguno para otros atletas) | Fija las políticas RLS/RPC de lectura y qué ve cada coach autorizado | F6.5 (vista del coach), F8.2, pruebas de acceso cruzado |
| **D4** | **Viabilidad de la retención y purga de 48 h** (comidas) y de la excepción de físico | Depende de D1/D2 (dónde vive `photo_path` y su hora de recepción) y de un respaldo confirmado; no se activa sin prueba en seco | F6.4 (compresión, caducidad, purga idempotente, respaldo) |

Viabilidad de D4, con lo comprobado: hoy **no existe** hora de recepción por foto ni caducidad guardadas [V]; en el proyecto remoto solo están instaladas `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `supabase_vault` y `plpgsql` (sin `pg_cron`) [V, solo lectura: 14 y 19 nov], así que la purga necesitaría un planificador distinto (por ejemplo una función de borde programada) que no existe todavía **[?]**; y la política del mapa exige un respaldo confirmado antes de borrar. **Conclusión:** D4 no es resoluble antes de D1 y D2 ni sin un entorno remoto de revisión donde probar el planificador y el respaldo; hasta entonces no se implementa ninguna purga.

**Primero:** D1 (y D2 con ella). **Segundo:** D3. **Después:** D4 con el entorno de revisión. Hasta que D1 y D2 estén decididas no se debe crear esquema ni RPC.

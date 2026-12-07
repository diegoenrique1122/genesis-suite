# Reporte de cierre · F7.2 de diciembre: Analítica comercial (embudos y cohortes)

> **Numeración.** «F7.2 de diciembre» es la Analítica comercial de Coach Élite y Super Admin. La F7.2 histórica del mapa
> (Women's Performance: registros e historial) conserva su numeración; su avance está en F6.

7 dic 2026 (UTC). Rama `feat/fase-7-2-analytics`, copia `C:\Users\diego\genesis-f7-2`, sin upstream.
Contrato de medición: `docs/F7_2_METRICS_CONTRACT.md`. Checkpoint: `docs/F7_2_CHECKPOINT.md`. Evidencia:
`docs/audits/f7-2-commercial-analytics/`.

## Estado: CANDIDATA VERIFICADA EN DOCKER · ENSAYADA EN REVISIÓN SIN PERSISTIR · PENDIENTE DE APROBACIÓN PARA INSTALAR

- Candidata: commit `706898b`, árbol `src/` `77a37d8`, migración `20261207010000` (sha256 `00aaadcd…2c52`).
- **Docker `genesis-f7`** (espejo exacto de revisión):
  - suite SQL F7 51/51; ciclo aplicar → revertir → reaplicar 12/12;
  - rendimiento con 149 atletas 6/6; E2E de interfaz 75/75;
  - regresiones SQL sin cambios frente a la base; E2E de F7.1 138/139 (AL.X, función Edge no servida en el espejo; sección E.6).
- **Revisión `tmavvpogmyhecocmhrtz`** (solo transacciones revertidas):
  - suite F7 51/51;
  - ensayo completo aplicar → registrar → revertir correcto, con huellas exactas y filas intactas;
  - catálogo, historial (104) y residuos idénticos antes y después.
- **Fuera:** sin instalación persistente en revisión, sin `develop`, push, PR, Worker ni publicación. Producción no se consultó.
- **Siguiente paso:** aprobar el lote de la sección G. Tras la aprobación: instalar, aceptación alojada y actualizar este informe.

## Criterios del encargo

| Encargo | Estado | Dónde |
|---|---|---|
| §0 Base `43a8582`, copia y rama, Docker y revisión, fuera de main/producción/banderas/Worker, 0 $, SVG/HTML/CSS con tokens, contratos F0–F7.1, numeración | Cumplido | A, D.2 |
| §1 Matriz de métricas antes del SQL, huecos de cobertura, sin reconstruir con `updated_at`, cuatro dimensiones, elegibles/observables/medidos/sin cobertura, sin sumar solapes, comparación oculta sin cobertura | Cumplido | B, C; contrato §1–§3 |
| §2 Embudo coach (alta → programa → plan verificable → S4 → S8 → S10) con encuesta, renovación e invitaciones como indicadores; S10 ≠ renovación | Cumplido | B.2 |
| §2 Embudo Super Admin (registro → licencia → primer atleta → tracción 5+), 15 y plan Élite como indicadores; 30/90/180/Todo con periodo equivalente; sin comparación en «Todo» | Cumplido | B.3, B.4 |
| §3 Cohortes coach S0–S12 por mes del programa de origen; mejor cohorte con evidencia suficiente | Cumplido | B.5 |
| §3 Cohortes Super Admin M0–M6 por mes de registro con «Plan actual»; reasignación | Cumplido | B.6, B.7 |
| §4 RPC de solo lectura con validación en cada llamada, sin identificadores en agregados, detalle mínimo, sin diarios/síntomas/fotos/Women's | Cumplido | D.1, E.2 |
| §4 Interfaz: Command Center, enlace directo, Ctrl+K/Cmd+K, recarga, Atrás/Adelante, chat solo autorizado, carga perezosa (0 llamadas desde «Hoy», tablero, roster y ficha), gráfico y mapa de calor nativos con texto, estados, ES/EN, teclado, foco, movimiento reducido, AA en ambos temas | Cumplido | D.2, E.5 |
| §4 CSV de agregados con protección contra fórmulas; sin exportación nominal | Cumplido | D.2, E.5 (X.1, SA1.X, SA2.X) |
| §5 Pruebas de permisos, coach ajeno, reasignación, agregados, detalle, legado, pausas, renovaciones, periodos equivalentes, fronteras de semana, muestras vacías y futuras | Cumplido | E.2 |
| §5 `npm run verify`, `git diff --check`, regresiones F0–F7.1, D13, push y EVAL | Cumplido en Docker; regresiones alojadas de interfaz tras la instalación | E.1, E.6 |
| §5 Mediciones Docker: analítica y «Hoy» antes/después, 149 atletas, C=1 y C=8, admin; media, p95, máximo, cancelaciones, tamaño, memoria | Cumplido: analítica en serie media ≤ 83 ms; C8 0 cancelaciones; «Hoy» sin degradación | E.4 |
| §5 Revisión solo en serie; la hipótesis de memoria sigue siendo hipótesis | Cumplido | E.8, K |
| §5 Docker aplicar → revertir → reaplicar; ensayo en revisión con transacción revertida | Cumplido | E.3, E.8 |
| §5 Commits locales, checkpoint e informe | Cumplido | I |
| §5 Parar antes de instalar en revisión con el lote exacto | **Aquí** | G |

## A. Base y alcance

| | |
|---|---|
| `develop` = `f7-1-closed` | `43a8582` (F7.1 y diagnóstico de concurrencia); `npm run verify` 216/216 sobre esa base |
| Rama | `feat/fase-7-2-analytics` desde `43a8582`; primer commit `dda4594` (contrato histórico) |
| CLI | enlazado a `tmavvpogmyhecocmhrtz` (`supabase/.temp/project-ref`); sin `.env*` |
| Laboratorio | Docker `genesis-f7` (API 54541, BD 54542); espejo exacto de revisión (238 funciones, 82 políticas, 65 tablas, huella F3 idéntica); catálogo de zonas cargado con `private.genesis_time_zone_names_refresh()` |
| Otras copias y stashes | Sin tocar; los 2 stashes se conservan |

Diff `43a8582..706898b`: 21 archivos, +5004 / −16:
- **Servidor:** 1 migración, 1 reversión y 1 suite SQL.
- **Cliente:** 3 archivos nuevos (`CommercialAnalyticsPanel.jsx`, `commercialAnalyticsService.js`, `commercialAnalytics.js`) y 5 tocados (`CoachDashboard.jsx`, `SuperAdminDashboard.jsx`, `commandCenterViews.js`, `commandPalette.js`, `index.css`).
- **Pruebas y herramientas:** 1 archivo de unitarias, 4 herramientas de laboratorio o revisión y la configuración del laboratorio.
- **Fuera del diff:** ninguna dependencia, bandera, función Edge, política, tabla ni cron.

## B. Qué mide exactamente

El contrato completo, con fuente, fecha, actor, cobertura, población y denominador de cada métrica, está en
`docs/F7_2_METRICS_CONTRACT.md`. Aquí se resume lo que ve el usuario.

### B.1 Cuatro dimensiones que nunca se suman

1. **Actividad observada:** hubo una acción fechada del atleta (o del coach, en Super Admin) en una ventana.
2. **Vigencia contractual:** existía un programa (o licencia) vigente en una fecha.
3. **Continuidad comprobada:** la vigencia no se interrumpió desde el inicio hasta esa fecha. Las renovaciones enlazadas con una pausa de hasta 14 días no la rompen.
4. **Datos no disponibles:** la fuente no cubre la ventana o el hecho no tiene fecha.

Cada número muestra su denominador. Los conteos de dimensiones distintas pueden solaparse y nunca se suman.

### B.2 Embudo del Coach Élite (cartera actual)

| Etapa | Cuenta como alcanzada | Denominador de la tasa del paso |
|---|---|---|
| Alta | Atleta de la cartera actual registrado en el periodo (`athletes_profile.created_at`), con hechos atribuibles a este coach | — (base del embudo) |
| Programa | Primer programa activado | Alta |
| Plan verificable | Versión nutricional aprobada del programa o primera sesión ejecutada, nunca antes del inicio | Programa |
| S4 / S8 / S10 | Han pasado 28 / 56 / 70 días desde el inicio del programa de origen | Paso anterior **con el plazo cumplido**; los demás se informan como «ventana futura» |

- Cada etapa devuelve su conteo, sus elegibles, los casos futuros y los desconocidos.
- Tasa global: sobre la entrada. Se oculta si hay casos futuros o desconocidos.
- Tasa del paso: sobre el paso anterior.
- Los programas `PAUSED` y `CANCELLED` de legado no tienen fecha y cuentan como desconocidos, nunca como pausa demostrada.
- **S10 es tiempo transcurrido, no renovación.** Indicadores aparte, cada uno con su denominador:
  - **renovación confirmada:** un programa EXPIRED cerrado en la misma transacción que crea el nuevo. La población son los programas con fin ≤ corte − 14 días o ya renovados; se informa la interrupción;
  - **encuesta:** sobre los atletas cuyo primer programa incluye nutrición;
  - **invitaciones:** aceptadas sobre resueltas; las pendientes no cuentan;
  - **actividad en la semana previa a cada hito:** sobre los observables.

### B.3 Embudo del Super Admin (red de coaches)

| Etapa | Cuenta como alcanzada | Denominador |
|---|---|---|
| Registro | Cuenta de coach creada en el periodo; filtro «Plan actual» | — |
| Licencia | Evento `ACCOUNT_APPROVED`. Los activos sin evento se informan como «licencia sin fecha» | Registro |
| Primer atleta | Primer programa activado por el coach | Licencia fechada |
| Tracción 5+ | Inicio del programa del 5.º atleta distinto | Primer atleta |

Indicadores: tracción 15 (en vez de 5) y plan Élite. El plan Élite es el plan actual, sin fecha: segmenta, no es un paso.

### B.4 Periodos y comparación

- **Periodos:** 30, 90 o 180 días hasta el corte, o «Todo».
- **Comparación:** mismo largo y misma definición, evaluada con el corte desplazado (corte − L). Así cada miembro tiene el mismo tiempo disponible que su par actual.
- **Se oculta, con el motivo en texto:**
  - en «Todo»;
  - si el periodo anterior empieza antes del primer registro de alguna fuente usada;
  - si alguno de los dos periodos tiene menos de 5 casos medidos.

### B.5 Cohortes del Coach Élite (S0–S12)

- **Unidad:** el programa de origen más sus renovaciones enlazadas, con hasta 14 días de interrupción. Una interrupción mayor abre otra unidad.
- **Cohorte:** mes de inicio del programa de origen, en la zona del visor.
- **Columnas:** S0, S1, S2, S4, S8, S10 y S12. Las semanas se cuentan en la fecha local del atleta.
- **Tres medidas en pestañas:** actividad, vigencia y continuidad.
- **Estado de cada celda, siempre con texto:**
  - `EMPTY`: sin unidades;
  - `FUTURE`: la ventana no se cumplió;
  - `OUT_OF_FORCE`: solo en actividad, sin programa vigente;
  - `NO_EVIDENCE`: hay unidades, pero ninguna medible;
  - `MEASURED`: con tasa y n/denominador. El 0 % solo aparece aquí.
- **Color:** una celda medida con menos de 5 unidades muestra la tasa sin color («evidencia insuficiente»).
- **Mejor cohorte:** solo dentro del mismo horizonte, con al menos 5 unidades medidas y cobertura ≥ 80 %.

### B.6 Cohortes del Super Admin (M0–M6)

- **Cohorte:** mes de registro del coach. Columnas M0–M6 de 30 días.
- **Actividad operativa** del coach: programas creados, decisiones de «Hoy», versiones nutricionales, invitaciones y reevaluaciones pedidas.
- **Vigencia y continuidad de la licencia:** salen de los eventos de licencia. Solo valen si su secuencia termina en el estado actual; si no, «desconocida».
- **Filtro:** «Plan actual».

### B.7 Atribución y reasignación

- Cada hecho cuenta para el `coach_id` que lleva.
- El acceso exige la asignación vigente en cada llamada. Tras una reasignación, el coach anterior deja de ver al atleta en la consulta siguiente.
- Si un atleta de la cartera tiene un programa o una sesión de otro coach, su fila se omite del embudo y de las cohortes. Se informa como «atribución no reconstruible».

### B.8 Zonas horarias

- **Ventanas del periodo:** marcas de tiempo.
- **Meses de cohorte:** zona del navegador, validada contra el catálogo de D13; si no es válida, UTC.
- **Semanas del atleta:** la zona de su última versión nutricional, de su horario de Disciplina o de su última sesión; si no hay ninguna, UTC. No se usan los diarios.

### B.9 Lo que no mide

- **Fuentes excluidas:** diarios, síntomas, Women's, fotos, Storage, chat, notificaciones y aperturas de pantalla.
- **Sin estimaciones:** nada se reconstruye con `updated_at`, que no prueba cuándo cambió un estado. No hay ninguna proyección.

## C. Métricas con cobertura parcial

La RPC devuelve la fecha del primer registro de cada fuente (`coverage`: programs, sessions, nutritionApprovals, discipline,
surveys, invitations, licenseEvents). El panel la muestra en «Cobertura». Estas métricas quedan solo parcialmente cubiertas:

| Métrica | Qué falta | Cómo se muestra |
|---|---|---|
| Alta (vinculación al coach) | Solo la invitación nominal tiene fecha propia. El alta por código genérico no deja fecha. | La entrada es el registro de la cuenta del atleta vinculado hoy. Las cuentas borradas desaparecen. |
| Plan verificable (Trainer Pro) | La aprobación de la rutina no tiene fecha. | Cuenta la primera sesión ejecutada. Una rutina aprobada sin sesiones no cuenta: la métrica puede quedarse corta, nunca pasarse. |
| Pausas y cancelaciones | Ninguna función escribe `PAUSED` ni `CANCELLED` con fecha. | Estado desconocido («fecha desconocida» en el embudo y la detalle; vigencia y continuidad desconocidas). |
| Renovación confirmada | El vínculo exacto (cierre EXPIRED en la misma transacción) existe desde F1.3. | Las renovaciones anteriores sin ese vínculo no cuentan como renovadas. |
| Actividad observada | Sesiones desde su primer registro; Disciplina desde F3 (2 dic) y solo con programa Élite. | Antes de la cobertura de cada fuente: «sin cobertura», nunca 0 %. |
| Continuidad comprobada | Necesita cobertura en cada semana. | Las cohortes antiguas quedan en su mayoría como «sin evidencia» o desconocidas. |
| Encuesta | Existe desde F2. | Indicador aparte, con su propia población. |
| Invitaciones | Existen desde F1.4. La compuerta está apagada en producción. | Normalmente 0 emitidas; se muestra el 0 con su denominador. |
| Licencia activada | `ACCOUNT_APPROVED` existe desde el ciclo de vida de cuentas (2 sep). Un cambio por la API directa no deja evento. | «Licencia sin fecha» como cobertura. No entra en la tasa. |
| Suspensión y reactivación | Solo es fiable si la secuencia de eventos termina en el estado actual. | Si no termina ahí, continuidad desconocida. |
| Plan del coach | No hay historial de `b2b_plan`. | El filtro se rotula «Plan actual»; el plan Élite es un indicador, no un paso fechado. |
| Reasignación | No hay evento. | Solo se detecta de forma indirecta. El atleta se omite y se informa como «atribución no reconstruible». |
| Zona semanal | No hay historial de zonas. | Se usa la última zona válida del atleta; un cambio de zona antiguo puede mover un día de frontera. |

Para medir la permanencia completa hacia adelante hace falta capturar transiciones fechadas (sección J).

## D. Cambios

### D.1 Servidor: `supabase/migrations/20261207010000_genesis_f7_2_commercial_analytics.sql`

- **Funciones (7):**
  - `public.genesis_commercial_analytics(p_action text, p_payload jsonb)`: `STABLE`, `SECURITY DEFINER`, `search_path` vacío y sin DML. Acciones FUNNEL, COHORT y DETAIL;
  - `private.genesis_ca_params()`: parámetros del contrato, versión de reglas `f72-commercial-1`;
  - `private.genesis_ca_coach_athletes(uuid, timestamptz)`: una fila por atleta con sus hechos fechados;
  - `private.genesis_ca_coach_weeks(uuid, timestamptz)`: semanas por unidad. Se reescribió por conjuntos antes de medir (F.1);
  - `private.genesis_ca_admin_coaches(timestamptz)`;
  - `private.genesis_ca_rate(bigint, bigint)`;
  - `private.genesis_ca_cell_state(bigint, bigint, bigint, bigint)`.
- **Permisos:** `EXECUTE` de la RPC solo para `authenticated`. Las privadas, sin `EXECUTE` para `public`, `anon` ni `authenticated`.
- **Validación en cada llamada:** identidad, rol, cuenta activa, plan Élite (coach) y asignación vigente.
  - Rechazos 42501: `GENESIS_ANALYTICS_AUTH_REQUIRED`, `…_PLAN_REQUIRED` y `…_ACCESS_DENIED`.
  - Parámetros: se validan como texto antes de convertirlos; rechazo 22023 con un código propio.
- **Agregados:** sin identificadores ni nombres.
- **Detalle:** paginado de 25 en 25, máximo 400 páginas.
  - Coach: id de ficha, id de usuario (para el chat), nombre, plan, fechas del hecho y estado.
  - Super Admin: id del coach, id de usuario, nombre, plan actual, fechas y estado.
- **Fuentes que lee:** `athletes_profile`, `athlete_programs`, `athlete_training_sessions`, `athlete_nutrition_plans`, `athlete_nutrition_plan_versions`, `coach_athlete_invitations`, `coaches_profile`, `users_master` y `audit_logs` (eventos de licencia). En `private`: `nutrition_survey_answers`, `discipline_day_events`, `triage_events`, `protocol_reassessment_requests` y `discipline_training_schedules`.
- **Lo que no crea ni toca:** tablas, columnas, índices, políticas, disparadores, cron, filas ni funciones existentes.
- **Guardas de la migración:**
  - requiere F6 (`genesis_pilot_metrics`) y D13 (`genesis_time_zone_valid`);
  - se niega a reaplicarse (`GENESIS_F72_ALREADY_APPLIED`);
  - `lock_timeout` 5 s y `statement_timeout` 60 s.

### D.2 Interfaz

- **Vista «Embudos y cohortes»** (`?view=analytics`) en el Command Center del Coach Élite y del Super Admin.
  - Ignición y Evolución no tienen la entrada: el enlace directo cae en «Mi Tribu».
  - Ctrl+K/Cmd+K «embudo» la abre.
  - Filtros en la URL sin valores por defecto (`?ca=cohort&range=180&measure=vigency&plan=elite`). Se conservan al recargar y con Atrás/Adelante, y se borran al salir de la vista.
- **Carga perezosa:**
  - el panel es un fragmento propio (`lazy` + `Suspense`), con las utilidades dentro;
  - roster, «Hoy» (lista y tablero), Seguimiento, la ficha y el resumen de Super Admin hacen 0 llamadas a la RPC y no descargan el fragmento;
  - una llamada por filtro efectivo, con caché por acción y payload.
- **Embudo:** barras horizontales finas proporcionales a la entrada, en una sola tonalidad (acento).
  - Cada etapa es un botón con su cifra, tasa del paso, tasa global, futuros y desconocidos en texto.
  - Lectura bajo el puntero o el foco (`aria-live`), comparación por etapa en puntos y vista de tabla.
- **Mapa de calor:** tabla con `caption` y cinco escalones de una sola tonalidad con leyenda.
  - Cada celda lleva texto (tasa con n/denominador o estado en palabras) y nombre accesible.
  - Sin color cuando la evidencia es insuficiente.
  - Columnas S0–S12 (W0–W12 en inglés) o M0–M6.
- **Detalle:** diálogo nativo paginado por estado o celda. «Abrir ficha» lleva a la ficha autorizada; «Abrir chat» solo aparece con un id válido; Super Admin tiene «Ver coach».
- **Estados de la vista:** vacío, cargando (indicador que no gira con movimiento reducido), error accesible, ventana futura y evidencia insuficiente.
- **CSV de agregados:**
  - BOM UTF-8, CRLF y 24 columnas: periodo, corte, zona, filtro, versión de reglas, sección, conteos, denominadores, tasas, futuros, desconocidos, fuera de vigencia y nota;
  - protección contra fórmulas: los textos que empiezan por `= + - @ \t \r` llevan `'` delante;
  - sin identificadores ni nombres, y no hay exportación nominal.
- **Accesibilidad y temas:**
  - ES/EN, teclado y foco visible (3 px);
  - AA en tema oscuro y claro y en los presets de marca, con prueba unitaria para acentos extremos;
  - sin desbordes en móvil (`min-width: 0` y `contain: inline-size` en las tablas con desplazamiento propio).

### D.3 Herramientas

- **`scripts/lab/f7-migration-cycle.mjs`:** ciclo de la migración en Docker.
- **`scripts/lab/f7-analytics-bench.mjs`:** rendimiento con 149 atletas, antes y después.
- **`scripts/lab/f7-staging-install.mjs`:** instalación en revisión.
  - Acciones: `status`, `rehearse`, `apply`, `register` y `revert`.
  - Sin `--execute` todo es un ensayo que se revierte. El texto sale del blob de Git.
  - Comprueba la huella F3 exacta antes y después y el hash de las filas de todas las tablas previas, dentro de la misma transacción.
- **`tools/review/f72-analytics-browser.mjs`:** E2E de interfaz.
- **`tools/review/f71-command-center-browser.mjs`:** admite `genesis-f7` y espera la entrada nueva al final de los menús de Élite y Super Admin.

## E. Pruebas y resultados

### E.1 Código

`npm run verify` correcto en `706898b`: eslint, verificador de localización, unitarias 230/230 (14 de F7.2) y build. `git diff --check` limpio.

### E.2 Suite SQL F7 (`supabase/tests/f7/10_commercial_analytics.sql`, arnés F0, transacción que se revierte)

| Bloque | Comprobaciones |
|---|---|
| Permisos (CA.00–07) | Sin identidad, Ignición/Evolución, atleta, Élite suspendido, funciones privadas sin `EXECUTE`, filtro de plan solo para Super Admin, parámetros inválidos |
| Embudo del coach (CA.10–27) | Altas atribuibles y omitidas por reasignación; programa, plan verificable, S4/S8/S10 con futuros y legado `PAUSED` desconocido; renovación ≠ S10 con interrupción; encuesta, invitaciones, actividad previa al hito; comparación oculta por muestra o cobertura y equivalente con el corte desplazado; «Todo» sin comparación; agregados sin identificadores; detalle por estado, mínimo y paginado sin repetidos; coach ajeno |
| Cohortes del coach (CA.30–44) | Unidades con renovación enlazada e interrupción > 14 d; frontera de semana en la zona del atleta; vigencia frente a continuidad; legado `PAUSED`; sin fuente elegible = sin cobertura; filtro de periodo; estados de celda; mejor cohorte con muestra y cobertura; cartera vacía; 0 % solo medido; reasignación; `OUT_OF_FORCE` |
| Super Admin (CA.50–57) | Altas, licencias y licencias desconocidas; tracción; «Plan actual»; cohorte M0–M2 con suspensión; estados desconocidos y futuros; comparación disponible con ≥ 5; agregados sin identificadores; detalle mínimo |
| Catálogo (CA.60–61) | 7 funciones, RPC `STABLE` + `SECURITY DEFINER` + `search_path` vacío + sin DML; ninguna lee diarios, fotos, Women's, síntomas ni chat |

Resultados:
- **Docker `genesis-f7`:** 51/51.
- **Revisión:** 51/51, con la migración antepuesta dentro de la misma transacción revertida. Antes y después: 0 funciones F7.2, 238 funciones, 65 tablas, historial 104 y 0 cuentas residuales.

### E.3 Ciclo de la migración en Docker (`f7-migration-cycle.mjs`, 12/12)

- **Catálogo:**
  - aplicar cambia la huella sin cambiar datos;
  - aplicar otra vez se niega;
  - revertir devuelve la huella **exacta** de la base;
  - revertir otra vez se niega;
  - reaplicar devuelve la misma huella.
- **Con datos (transacción revertida):**
  - la RPC responde a Coach Élite y Super Admin;
  - revertir no cambia ninguna fila de las 15 fuentes y la RPC desaparece (42883);
  - reaplicar devuelve exactamente la misma respuesta.
- **Huellas:** base `238|82|46|65|756226c2…` y aplicada `245|82|46|65|6924d181…` (sección G).

### E.4 Rendimiento en Docker (`f7-analytics-bench.mjs`, 6/6)

- **Datos:** coach Élite con 149 atletas (tope), 198 programas, 5560 sesiones y 23 776 eventos de Disciplina. Red de 61 coaches, 404 programas y 59 eventos de licencia.
- **Máquina:** 12 CPU, PostgreSQL 17.6, `shared_buffers` 128 MB, `work_mem` 4 MB.
- **Series:** 30 lecturas en serie (C=1) y 10 rondas de 8 en paralelo (C=8).

| Lectura | Media | p95 | Máximo | Tamaño |
|---|---|---|---|---|
| Coach embudo 90 d | 79,7 ms | 88,1 ms | 91,0 ms | 2,2 KB |
| Coach embudo «Todo» | 82,6 ms | 98,2 ms | 98,3 ms | 2,2 KB |
| Coach cohortes «Todo» | 67,9 ms | 80,4 ms | 82,5 ms | 9,7 KB |
| Coach detalle de etapa (25) | 17,8 ms | 29,6 ms | 30,2 ms | 8,9 KB |
| Coach detalle de celda | 62,7 ms | 71,4 ms | 71,4 ms | 5,5 KB |
| Super Admin embudo «Todo» | 32,1 ms | 45,4 ms | 53,0 ms | 1,3 KB |
| Super Admin cohortes «Todo» | 29,9 ms | 38,7 ms | 39,3 ms | 19,0 KB |
| Super Admin detalle | 27,8 ms | 34,1 ms | 35,4 ms | 8,3 KB |
| Coach mezcla C=8 (80 lecturas) | 133,5 ms | 197,4 ms | 213,7 ms | — |
| Super Admin mezcla C=8 (80) | 45,7 ms | 58,9 ms | 64,0 ms | — |

- **Cancelaciones (57014) y errores:** 0 en todas las series.
- **Memoria por proceso de la lectura** (VmHWM con datos):
  - embudo del coach 87,3 MB;
  - cohortes del coach 85,4 MB;
  - cohortes de Super Admin 62,8 MB;
  - «Hoy» 119,2 MB.

**«Hoy» antes (sin F7.2) y después (con F7.2), mismos datos y mismo orden:**

| | C=1 media / p95 / máx | C=8 media / p95 / máx | Tamaño | Cancelaciones |
|---|---|---|---|---|
| Antes | 319,7 / 386,4 / 439,1 ms | 823,2 / 900,2 / 923,2 ms | 17 459 B | 0 |
| Después | 263,9 / 297,2 / 306,4 ms | 720,2 / 773,9 / 798,2 ms | 17 459 B | 0 |

- F7.2 no toca «Hoy»: misma respuesta, mismo tamaño y 0 llamadas de analítica.
- La diferencia a favor de «después» se atribuye al orden y a la caché de la serie; no se presenta como mejora.
- El criterio es «sin degradación»: media dentro de ±20 % o ±15 ms y 0 cancelaciones con C=8. Se cumple.
- Limpieza: base idéntica a la instantánea inicial en todas las tablas de public, private, auth y Storage.

### E.5 E2E de interfaz en Docker (`f72-analytics-browser.mjs`, 75/75, candidata `706898b`)

- **Carga perezosa** (L.1, L.2, LZ.1, SA1.L, SA2.L):
  - 0 llamadas y fragmento sin descargar en roster, «Hoy» (lista y tablero), Seguimiento, ficha y resumen de Super Admin;
  - una llamada por filtro efectivo;
  - «Hoy» con 0 llamadas al ir y volver con Atrás/Adelante.
- **Navegación** (N.1, U.1, U.2, B.1, B.2, K.1, V.1):
  - menú, enlace directo, recarga y Atrás/Adelante;
  - Ctrl+K;
  - Evolución sin entrada en el menú ni en la paleta.
- **Embudo y mapa de calor** (F.1–F.4, H.1, H.2, A.1, M.2, SA1.F, SA1.H, SA2.F, SA2.H):
  - etapas en orden, comparación oculta con motivo;
  - lectura con denominador, texto en cada celda y foco visible;
  - columnas W0–W12 y M0–M6.
- **Detalle** (D.1–D.4, SA1.D, SA1.O, SA2.D, SA2.O):
  - una llamada DETAIL;
  - sin identificadores visibles;
  - ficha y chat autorizados; «Ver coach».
- **CSV** (X.1, SA1.X, SA2.X): BOM, CRLF, cabecera de agregados, sin identificadores ni nombres.
- **Accesibilidad** (C, N y L de cada combinación):
  - combinaciones: escritorio ES oscuro, móvil EN claro, Super Admin escritorio EN claro y móvil ES oscuro;
  - contraste AA (mínimo 5,17:1), nombres accesibles y sin desbordes ni recortes.
- **Movimiento** (R.1, R.2): reducido sin animaciones; con movimiento permitido, el indicador gira.
- **Errores y entorno** (E.1, E.2, SA1.E, SA2.E, CLEAN, PROD):
  - sin errores de consola;
  - limpieza con instantánea idéntica;
  - 0 peticiones a producción.

### E.6 Regresiones

**SQL en Docker `genesis-f7` con F7.2 aplicada, en serie:**

| Suite | Resultado | Sin F7.2 (base) |
|---|---|---|
| F0 | 117/117 | — |
| F1 | 30/30 | — |
| F2 | 107/107 | — |
| F3 | 74/74 | — |
| F4 | 92/92 | — |
| F5 | 93/119 | 93/119 (idéntico) |
| F6 (incluye push `40_push_regression`) | 60/60 + `10_meal_evidence` sin resultados | Idéntico |
| D13 | 12/12 | — |
| EVAL | 125/125 | — |
| F7 | 51/51 | — |

- **F5 y la evidencia de comidas de F6** fallan igual sin F7.2. La causa está en el laboratorio: el espejo es de solo esquema y no tiene las filas semilla.
  - `private.training_exercise_catalog` = 0 y `private.nutrition_food_catalog` = 0: la sustitución por catálogo falla con `GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID`.
  - `private.meal_evidence_policy` = 0: la purga devuelve error y el arnés falla al convertirlo a JSON.
- **Alta (`supabase/tests/onboarding`):** su archivo no sigue el patrón de suites del runner. Se cubre con el E2E alojado de alta.

**Interfaz:** E2E de F7.1 en Docker `genesis-f7` con F7.2 aplicada y la candidata final: 138/139.
- **Único fallo, AL.X:** `POST /functions/v1/genesis-athlete-boundary` 404 «Function not found». El espejo no monta funciones Edge.
- F7.2 no toca la ruta del atleta ni esa función. En revisión la función está desplegada.
- Los 4 fallos de la primera corrida (CE1.S, CE2.S, SA1.S, SA2.S) eran la lista exacta del menú. Se actualizó la expectativa con la entrada nueva. Ignición y Evolución siguen sin ella: Evolución en V.1 y ambos en las unitarias de la paleta.

**Pendiente tras la instalación (en serie, en revisión):**
- E2E alojados F1–F6 y alta;
- F7.1 `--target review`;
- D13 (`d13-triage-latency`);
- EVAL (`evaluation-continuity-e2e`);
- push (F6 `40_push_regression` en revisión).

### E.7 Tamaño de la compilación (`vite build` de cada árbol con las mismas variables)

| | Base `43a8582` | Candidata `706898b` | Diferencia |
|---|---|---|---|
| Total | 3 141 429 B | 3 201 651 B | +1,92 % |
| JS inicial (`index.html`) | 732 337 B | 732 867 B | +530 B (+0,07 %) |
| JS inicial gzip | 226 284 B | 226 443 B | +159 B (+0,07 %) |
| CSS | 100 696 B | 109 349 B | +8,6 % (panel, mapa de calor y estados) |
| Fragmento del panel (perezoso) | — | 48 526 B (gzip 15 364 B) | nuevo |
| Fragmento compartido `commandCenterViews` | 827 B | 962 B | +135 B |

### E.8 Ensayo de instalación en revisión (`f7-staging-install.mjs`)

- **`status`:** el catálogo de revisión es **exactamente** la base medida en Docker. Historial 104, última versión `20261206030000`, 0 residuos.
- **`rehearse`:** una transacción revertida con estos pasos:
  1. aplicar el blob de Git (sha256 `00aaadcd…`): huella = estado f72 de Docker y filas previas intactas;
  2. registrar `20261207010000` tras `20261206030000`, con el texto del mismo sha256 y sin versiones posteriores;
  3. revertir (sha256 `0bf0c810…`) y retirar la fila del historial: huella = base exacta, historial de nuevo en 104 y filas previas intactas.

  Después, el catálogo de revisión está sin cambios.
- **`apply` (ensayo):** correcto y revertido.
- **Guardas:** `register` se niega sin la migración aplicada (`F72_REGISTER_CATALOG_NOT_TESTED_STATE`) y `revert` se niega en la base.
- **Concurrencia:** en revisión solo hubo ejecuciones en serie y no se midió concurrencia. La hipótesis de memoria de D13 L.3 sigue siendo una hipótesis: F7.2 no la confirma ni la descarta.

## F. Incidentes y decisiones

1. **Semanas por conjuntos.** `genesis_ca_coach_weeks` se reescribió por conjuntos antes de las mediciones finales, en lugar de recorrer unidad por unidad. Las cifras de E.4 son de la versión reescrita.
2. **Descarga del CSV tras Atrás.** Con la transición del router y la ficha perezosa, el diálogo de detalle seguía abierto al volver.
   - Corrección: el detalle se cierra antes de navegar y el enlace de descarga se inserta en el documento.
   - B.1 comprueba que el panel se vuelve a montar sin diálogo.
3. **Recortes en móvil.** La rejilla `.genesis-stack` dejaba que una tabla ancha empujara al contenedor.
   - Corrección: `min-width: 0` y `contain: inline-size`.
   - El E2E detecta ahora cualquier elemento recortado.
4. **Meta de cohortes.** «Desde el primer registro» era engañoso: ahora dice «Cohortes desde <mes>», calculado con el corte, el periodo y la zona.
5. **Fragmento compartido.** La medición de tamaño mostró que `commandCenterViews` importaba el módulo de la analítica (827 B → 27 201 B). El coach lo descargaba sin abrir la vista.
   - Las claves de URL pasaron a `commandCenterViews.js`.
   - Una prueba unitaria impide volver a importarlo.
6. **Lista del menú de F7.1.** Se actualizó la expectativa del E2E de F7.1 con la entrada nueva (contrato F7.2).
7. **Sin captura nueva.** No se añadieron tablas de eventos: lo que no tiene fecha se marca como desconocido o sin cobertura (sección J).

## G. Lote para aprobación: instalación persistente en revisión

| | |
|---|---|
| Destino | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`). Nunca producción |
| Estado previo exigido | Huella F3 `238|82|46|65|756226c219e0169383eeb7d3a06c3303|e0995e2c01eea2db2a1e02e48b615382|91a8e3e7357a22d1b557367529bf91df|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70`, historial 104 con `20261206030000` como última versión |
| Migración | `supabase/migrations/20261207010000_genesis_f7_2_commercial_analytics.sql`, 1038 líneas, sha256 `00aaadcd6ad434d62271d35302eb5b762860583437fea76f6dcb70125fed2c52` (blob de Git, sin CR) |
| Objetos | 7 funciones nuevas: `public.genesis_commercial_analytics(text, jsonb)` (EXECUTE solo `authenticated`) y `private.genesis_ca_params()`, `genesis_ca_coach_athletes(uuid, timestamptz)`, `genesis_ca_coach_weeks(uuid, timestamptz)`, `genesis_ca_admin_coaches(timestamptz)`, `genesis_ca_rate(bigint, bigint)`, `genesis_ca_cell_state(bigint, bigint, bigint, bigint)` (sin EXECUTE para clientes). Tablas que toca: **ninguna**; sin filas, políticas, índices, disparadores, cron, Edge ni banderas |
| Estado posterior exigido | Huella `245|82|46|65|6924d181ba9da364e8d5ff1015276359|e0995e2c01eea2db2a1e02e48b615382|fa3c0371504b20f2703e284bf6216b72|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70` (= Docker), hash de las filas de todas las tablas previas sin cambios en la misma transacción; registro de UNA fila `20261207010000` con el texto del mismo sha256 (historial 105) |
| Ensayo ya hecho | Suite F7 51/51 en revisión y ensayo completo aplicar → registrar → revertir, ambos en transacciones revertidas (E.2, E.8) |
| Comandos tras la aprobación | `node scripts/lab/f7-staging-install.mjs apply --execute` → `register --execute` → `status` |
| Reversión | `supabase/rollbacks/20261207010000_genesis_f7_2_commercial_analytics.revert.sql` (sha256 `0bf0c810aa30e91496ed235c3689ba31b3f9de195cc4de44070b836804c92428`): borra solo las 7 funciones; probada en Docker (huella base exacta) y ensayada en revisión. Comando: `node scripts/lab/f7-staging-install.mjs revert --execute`, que en la misma transacción retira la fila `20261207010000` del historial y exige la huella base exacta con las filas previas intactas |
| Aceptación alojada | Suite F7 en revisión (en serie); E2E de F7.2 contra revisión con datos QA propios y limpieza; regresiones alojadas de E.6; actualizar este informe |

## H. Reversión

- **Base de datos:** sección G. La migración no cambió datos, así que no hay nada que restituir.
- **Interfaz:** revertir los commits de `src/` (`caff48b`, `7f3c28a` y `706898b`) devuelve el Command Center de F7.1. Sin la vista, la RPC queda sin uso.
- **Orden recomendado:** interfaz primero y después la base de datos. Una interfaz sin RPC muestra un error accesible en la vista, sin afectar a las demás.

## I. Commits locales (sin push)

| Commit | Qué |
|---|---|
| `dda4594` | Contrato histórico previo (checkpoint) |
| `9000f6f` | F7.2.0 · laboratorio espejo y matriz de fuentes |
| `f9ba1ad` | F7.2.1 · migración, reversión, suite SQL 51/51 y ciclo 12/12 |
| `d815b33` | F7.2.2 · rendimiento y reescritura por conjuntos |
| `caff48b` | F7.2.3 · interfaz y unitarias |
| `7f3c28a` | F7.2.4 · E2E 75/75 y correcciones |
| `570413a` | F7.2.5 · ensayo en revisión, instalador y regresión de F7.1 |
| `706898b` | F7.2.6 · fragmento compartido sin el módulo de la analítica |
| (este) | F7.2.7 · informe, checkpoint, mapa y evidencia |

## J. Propuesta de captura (fuera de este lote)

Para medir la permanencia completa hacia adelante haría falta registrar transiciones fechadas, con su propio contrato:
- **Programas:** pausa, reanudación y cancelación, escritas por las mismas RPC que cambian el estado.
- **Licencias:** activación, cambio de plan y suspensión, también por la API directa (hoy sin evento).
- **Vinculación:** alta por código genérico (hoy sin fecha propia) y reasignación de coach.

La analítica ya acepta coberturas por fuente. Las fechas nuevas entrarían como fuentes nuevas, sin reinterpretar el pasado.

## K. Notas de laboratorio

- **Espejo de solo esquema.** `genesis-f7` copia el esquema de revisión, no sus filas semilla.
  - El catálogo de zonas se cargó con la función de mantenimiento de D13: 1196 nombres, igual que revisión.
  - Los catálogos de ejercicios y alimentos y la política de retención de comidas siguen vacíos. Explican las suites F5 y F6 de E.6.
- **Edge.** El runtime Edge del espejo no monta funciones; explica AL.X.
- **Datos QA.** Las herramientas crean solo datos QA propios y los borran.
  - Docker queda con 0 cuentas `f0-*`.
  - Revisión no recibió datos persistentes: todo fue en transacciones revertidas.
- **Hipótesis de memoria de D13 L.3.** La causa de la cancelación con 8 lecturas en revisión sigue sin confirmar. Las mediciones de concurrencia de F7.2 son solo de Docker.

## L. Pendiente

1. Aprobación de Diego del lote G. Después: instalación, aceptación alojada en serie y actualización de este informe y del checkpoint.
2. Fuera de este encargo:
   - integrar en `develop`, push o PR, Worker de revisión y publicación;
   - la captura de la sección J;
   - F7.3.

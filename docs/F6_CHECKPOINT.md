# F6 · Checkpoint (lote de diciembre: Women's «Mi ruta», ciclo de vida de la evidencia, permisos, preferencias y métricas del piloto)

> **Numeración.** Esta F6 es la del lote de actualización de diciembre de 2026 (encargo «PROMPT MAESTRO · INTEGRACIÓN Y CIERRE
> DE F6»). En el mapa histórico corresponde a **F6.1–F6.5** («Disciplina y evidencia») y, por decisión del encargo, también a
> **F7.1–F7.4** (Women's Performance: «Mi ruta», solicitud de adaptación, revocación), a **F9** (preferencias de correo, sin envío)
> y a **F10** (métricas del piloto). Equivalencias en «Inventario integrado».

Última actualización: 6 de diciembre de 2026 (UTC), F6.7 (instalado en revisión y aceptación alojada correcta).

## Estado

**F6 · INSTALADA EN REVISIÓN · ACEPTACIÓN ALOJADA CORRECTA · FALTA LA ACEPTACIÓN REAL DE DIEGO.**
- Aprobación de Diego (6 dic 2026), limitada a revisión.
- `genesis-f5-review` en catálogo `f63` con historial **104** (las tres migraciones registradas con su sha256); las 60 tablas
  previas conservan sus datos.
- `genesis-meal-evidence-retention` v1 desplegada (sha256 iguales al lote), en simulación por defecto, `EXECUTE` bloqueado,
  **sin cron**.
- Datos QA limpios.

Sin push, sin `develop` ni `main`, sin publicación. Producción no consultada. Informe: `docs/CLOSING_REPORT_F6.md` (instalación en
**A.7**, aceptación alojada en **B.8**).

| Bloque | Qué | Estado |
|---|---|---|
| F6.0 | Base, inventario integrado, contrato y laboratorio | Hecho |
| F6.1 | Servidor: ciclo de vida de la evidencia de comidas (migración 1) y función interna de retención | Hecho (Docker; ensayado en revisión) |
| F6.2 | Servidor: Women's «Mi ruta», permiso, solicitud deduplicada y guarda clínica (migración 2) | Hecho (Docker; ensayado en revisión) |
| F6.3 | Servidor: marca blanca, preferencias de correo y métricas del piloto (migración 3) | Hecho (Docker; ensayado en revisión) |
| F6.4 | Interfaz: «Mi ruta», estados archivados, revisión de evidencia, ZIP de progreso, preferencias y métricas | Hecho (E2E Docker 166/166) |
| F6.5 | Pruebas: SQL, ciclo de migraciones, regresiones F0–F5/D13/push/EVAL, E2E, contraste y «Hoy» por HTTP | Hecho (ver «Resultados») |
| F6.6 | Revisión: ensayo en transacción revertida y lote único para aprobar la instalación persistente | Hecho |
| F6.7 | Revisión: instalación del candidato y aceptación alojada (tras la aprobación) | **Hecho** (A.7 y B.8). Falta la aceptación real de Diego |
| F6.8 | Cierre: informe, checkpoint, mapa, continuidad y evidencia saneada | Hecho (actualizado tras F6.7) |

## Cómo retomar (pendiente exacto)

1. ~~Aprobación de la instalación en revisión~~: dada por Diego el 6 dic 2026 (solo revisión).
2. ~~Instalación (A.4)~~: hecha sin discrepancias (A.7). Comprobación rápida, desde `C:\Users\diego\genesis-f6` con
   `GENESIS_LAB=genesis-f6`:
   - `node scripts/lab/f6-staging-install.mjs status` → `f63`, historial 104, 0 trabajos de retención;
   - `… function-status` → 3 funciones, `genesis-meal-evidence-retention` v1 con `verify_jwt = false`;
   - `… snapshot compare` → 60/60 tablas previas idénticas a la instantánea anterior a la instalación.
3. ~~Aceptación alojada automática~~: hecha (B.8). Para repetirla, en serie:
   - `node scripts/lab/f0-sql.mjs --target staging --suite-dir supabase/tests/f6` y las regresiones de B.2;
   - `node tools/review/with-review-keys.mjs --with-secret tools/review/f6-retention-hosted.mjs`;
   - `node tools/review/with-review-keys.mjs --with-secret tools/review/f6-ui-browser.mjs --target review`.
4. **Pendiente exacto: aceptación real de Diego en revisión** (cierre en revisión). Para mirarla con datos de prueba hace falta
   preparar cuentas QA en revisión; las pruebas automáticas las borran al terminar.
5. **Decisión aparte:** política definitiva de retención y purga programada (A.5). Sin ella, `EXECUTE` sigue en 409 y no hay cron.
6. Integración en `develop` y `main`, push y publicación: solo con otra autorización. Nada de esto está hecho.

## Base y entornos (verificado el 6 dic 2026)

| | |
|---|---|
| Base | `origin/main` = `1063cd0` (PR #8, F5 publicada). `f5-closed` → `5502d15` (ancestro de `main`) |
| Rama | `feat/fase-6-womens-storage-pilot` (sin upstream, sin push), creada desde `origin/main` |
| Documentación de F5 | **Incorporada** en esta rama con el merge `6ec075a` (solo `docs/`): `74af287` y `277d629` de `release/f5-trainerpro-20261205`. `277d629` sigue además en esa rama local (1 commit por delante de su origen). Llevarla a `main` sigue siendo un PR solo de documentación aparte |
| Copia de trabajo | `C:\Users\diego\genesis-f6`, sin `.env*`; CLI enlazado a `tmavvpogmyhecocmhrtz` (`genesis-f5-review`) |
| Otras copias | Sin tocar (incluidas `genesis-suite`, `genesis-f5`, `genesis-f5-release`, `genesis-f5-prod`); 2 stashes conservados |
| Revisión | **Tras la instalación de F6 (6 dic): historial 104, catálogo `f63`, 3 funciones Edge (se añade `genesis-meal-evidence-retention` v1), el mismo cron de PUSH-ST y ninguno de retención.** Antes de instalar: `ACTIVE_HEALTHY`, historial **101** (última `20261205040000`; incluye PUSH-ST `20261204170000`, que no está en el repositorio). Extensiones `pg_cron 1.6.4`, `pg_net 0.20.4`, `http`, `pgcrypto`, `supabase_vault`. Un trabajo de cron activo, `genesis-push-delivery-every-minute` (de PUSH-ST, no se toca). Funciones Edge: `genesis-account-lifecycle` v1 y `genesis-athlete-boundary` v2. Buckets: `athlete_evidence` (privado, 10 MB), `badges`, `coach_logos`, `evidencia`, `genesis_brand_assets` (público, 5 MB), `logos`, `progress_photos`. Base 84 MB; Storage 6 objetos, 420 bytes |
| Laboratorio | Docker `genesis-f6` (54530–54539), espejo del esquema de revisión sin datos, con Storage y Edge Runtime |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance. No se lee ni se escribe |

**Capacidades y cuotas ($0).** Cron (`pg_cron`), red (`pg_net`), Edge Functions y Storage ya existen en revisión. F6 no crea
ningún trabajo programado. La función de retención se despliega desactivada: solo admite la simulación (`DRY_RUN`) y el borrado de
objetos sintéticos autorizados. La activación programada es una decisión aparte, ver «Decisiones pendientes».

## Inventario integrado

Leyenda: **Heredado** = existe y se reutiliza sin cambios; **Ampliado** = F6 lo extiende; **Nuevo** = no existía.

| Entregable (encargo) | Mapa histórico / lote | Estado previo | Dónde está | Pruebas previas | Brecha concreta → F6 |
|---|---|---|---|---|---|
| Registro diario: agua, sueño, pasos manuales, entrenamiento, dificultades; ventana hoy/ayer | F6.1 / lote F3 | Heredado | `public.genesis_discipline` (READ, SAVE_HABITS, DECLARE_TRAINING…), `private.discipline_*`, `daily_logs.habits_data` v5; `MonitoreoDisciplina.jsx` | F3 74/74, E2E F3 24/24 | Ninguna funcional. F6 añade la medición de tiempo apertura → guardado y de errores de permiso (§5) |
| Nutrición diaria: versión del registro, heredado frente a versionado, evidencia ausente/vencida ≠ incumplir | F6.2 / lotes F2–F3 | Heredado | Clave de comida `meal:<plan_version_id>:<meal_id>`; `discipline_day_contexts.nutrition`; `disciplineToday.js` (`versioned`) | F3 (versión a mitad de día, heredado no contado) | La evidencia vencida no existía. F6: el archivo nunca cambia estado, versión, macros, adherencia ni notas (prueba nueva) |
| Progreso: peso, fotos, objetivo, rachas, insignias | F6.3 | Heredado parcial | `athlete_photos` (`week_<n>`, peso), `athletes_profile.goal` (contrato F1), `evaluate_athlete_badges` (FENIX_12W a los 84 días de `program_start_date`, en el servidor) | Insignias 002b4b2a | **No hay rachas** en el código. La insignia es por tiempo transcurrido, no por cumplimiento. Falta una regla de producto («Decisiones pendientes»); F6 no la inventa |
| Compresión, retención, ZIP y limpieza auditable | F6.4 | Compresión heredada (F1); el resto no existía | `src/utils/imageCompression.js` (`MEAL` 720 px / 0,65, `PHYSIQUE` 1080 px / 0,80, WebP con alternativa JPEG); política de borrado propio < 24 h sin referencias (F3) | F1 fotos 13/13 | Nuevo: metadatos de ciclo de vida, revisión del coach, purga simulada e idempotente, función interna, estados archivados ES/EN, ZIP de progreso verificado. Evaluación de perfiles 800–1080 / 1280–1600 px |
| Seguimiento del coach | F6.5 / lotes F4–F5 | Heredado | «Hoy» (F4/F5), `CoachMonitoringPanel.jsx`, tarjeta `WOMENS` | F4 92, F5 119 | Ampliado: «Marcar evidencia revisada» y estados archivados en el panel del coach |
| Excepciones y reprogramaciones de calendario | Pendiente de F3 («fuera de F3»); F5 las remite a F6 | No existe | Calendario semanal `discipline_training_schedules` | — | **El mapa no documenta su alcance ni sus reglas**. Falta la regla de producto exacta («Decisiones pendientes»); los bloques independientes continúan |
| Women's «Mi ruta» | F7.2–F7.4 | Base heredada | `private.womens_performance_{legacy,checkins,shares}`, `genesis_womens_performance_{read,checkin,share,reply}` (coach Élite desde F0), tarjeta `WOMENS` en «Hoy» (F4/F5), `WomensPerformance.jsx` | `verify-womens-performance-insights.mjs`, F0 (coach Élite), F4 (tarjeta) | Nuevo: lectura de ruta (objetivo, bloque, semana, actividad de hoy), «Seguir el plan», permiso separado de la solicitud, solicitud deduplicada, guarda clínica y revocación de todas las copias |
| Permisos de Disciplina y fotos (5 perfiles) | F6.5 / F0, F3 | Heredado | F3: propia atleta Élite, coach Élite asignado, Super Admin con atleta explícito; F0: plan del coach | F0 117, F3 74 | Pruebas de la matriz completa en F6 (propia, Élite asignado, otros planes, coach ajeno, revocado) |
| Fotos de alta, progreso y comidas separadas | F6.3–F6.4 | Heredado | Rutas `<atleta>/week_0/…` (alta), `<atleta>/week_<n>/…` (progreso), `<atleta>/daily_meals/…` (comidas) en `athlete_evidence` | F1 fotos | Solo `daily_meals` entra en la purga; alta y progreso quedan fuera (prueba nueva) |
| `instagram_handle` | Marca blanca (F0) | Brecha | Se usa como texto de marca de agua (`ThemeContext.jsx`). La interfaz lo bloquea si el coach no es Élite (`CoachSettings.jsx`) | F0 marca blanca | **El servidor no lo protege**: `private.genesis_guard_coach_white_label` no lo incluye. F6 lo añade |
| `communication_mode` | — | Columna sin uso | `coaches_profile.communication_mode` (por defecto `'BOTH'`, sin restricción; 13/13 coaches en revisión con `'BOTH'`); ningún código la lee ni la escribe | — | Sin regla de producto: no se le da significado. Se documenta («Decisiones pendientes») |
| Visibilidad de insignias | Insignias (002b4b2a) | Heredado | `can_read_badge_catalog`, políticas `*_select_authorized`; `badgeService.js` | 002b4b2a | Se verifica en la matriz de permisos; sin cambio |
| Preferencias de correo | F9 | No existe | `user_preferences` solo guarda idioma y unidades | — | Nuevo contrato mínimo por usuario, con tres categorías e historial (§5). Sin envío |
| Métricas del piloto | F10 | No existe | Datos existentes: propuestas y versiones F2, decisiones de triaje F4, registros F3 | — | Nuevo: vista agregada solo para Super Admin y eventos mínimos sin contenido (§5) |
| UpcomingSports / syncWearableData | — | Fuera | `src` (2 y 1 apariciones) | — | Fuera de las decisiones de F6 (encargo) |

## Contrato de F6

### F6.1 · Ciclo de vida de la evidencia de comidas (migración `20261206010000_genesis_f6_meal_evidence_lifecycle`)

**Tablas.** Crea:
- `private.meal_evidence_policy`: política versionada, una sola fila activa;
- `private.meal_evidence_lifecycle`: un registro por objeto de comida, con recepción, revisión, vencimiento, archivo y reclamación;
- `private.meal_evidence_purge_runs`: auditoría de cada ejecución.

Lee sin modificar `storage.objects`, `athletes_profile`, `users_master`, `daily_logs`, `discipline_day_events`,
`athlete_discipline_snapshots` y `athlete_photos`. No cambia filas existentes ni crea trabajos de cron.

**Política de Docker** (`f6-docker-72h-24h`):
- vence lo que llegue antes de dos plazos: 72 h desde la recepción confirmada (`storage.objects.created_at`), o 24 h después de que
  el coach Élite marque la evidencia revisada;
- alta y progreso quedan fuera de toda purga automática;
- contraste con el mapa: el mapa pide 48 h desde la recepción, para comidas y físico. El encargo F6 fija 72 h / 24 h para las
  comidas y excluye el físico. Lo que rige es el encargo; la cifra definitiva es una decisión pendiente.

**Rutas.** Solo se reconocen las rutas de comida canónicas
`^<uuid de atleta existente>/daily_meals/([0-9]{4}-[0-9]{2}-[0-9]{2}/)?<nombre [A-Za-z0-9._-]{1,200}>$` del bucket
`athlete_evidence`. Son el formato vigente de F3, con carpeta de fecha (`<atleta>/daily_meals/<AAAA-MM-DD>/<franja>_<uuid>.<ext>`),
y el anterior a F3, plano. La primera versión solo admitía el plano; se corrigió en `6fd73ac`.
- otra forma de ruta (absoluta, con `..`, URL pública heredada, prefijo que no es una atleta) se lista como `AMBIGUOUS` y nunca se
  borra;
- una ruta de comida que también aparezca en `athlete_photos` se excluye.

**Operaciones.**
- `public.genesis_meal_evidence_status(p_athlete, p_paths)`: estado por ruta. La pueden usar la propia atleta Élite, su coach Élite
  asignado y Super Admin con atleta explícito, igual que la lectura de F3. Estados: `ACTIVE`, `ARCHIVED_REVIEWED`,
  `ARCHIVED_EXPIRED` y `UNAVAILABLE` (ruta heredada o ausente sin registro: no se afirma que haya vencido).
- `public.genesis_meal_evidence_review(p_athlete, p_path, p_request_id)`: solo el coach Élite asignado. Es idempotente; adelanta el
  vencimiento a revisión + 24 h y nunca lo retrasa.
- `public.genesis_meal_evidence_purge(p_action, p_payload)`: solo `service_role`. Acciones:
  - `PLAN`: simulación sin cambios, o con `claim` (reclama un lote acotado de 1 a 50 con plazo de 10 min y crea la ejecución);
  - `CONFIRM`: por ruta `DELETED`, `ABSENT` o `FAILED`. Archiva solo si el objeto ya no está en `storage.objects`. Si el objeto
    sigue, queda `STILL_PRESENT` y se reintenta. Repetir una confirmación no cambia nada.

**Función interna** `genesis-meal-evidence-retention` (Edge):
- autenticación de servicio a servicio con `withSupabase({ auth: "secret" })` (`@supabase/server@1.4.1`) y `verify_jwt = false`,
  como pide la plataforma para las claves `sb_secret_…`. Solo acepta una clave secreta en `apikey`; sin clave, con la anónima o
  con la publicable responde 401. En revisión existe la clave secreta `default` (verificado sin imprimir valores);
- respuesta: solo recuentos y códigos, nunca rutas, claves ni datos de atletas;
- modos: `DRY_RUN` por defecto; `EXECUTE` solo si la política tiene `execute_enabled = true`, que queda en `false`; y
  `EXECUTE_SYNTHETIC`, que solo borra objetos de cuentas `@example.test` y siempre se puede usar en pruebas;
- borra con la API de Storage (`remove`) y después confirma.

**Lo que nunca cambia:** fecha, versión, macros, adherencia, notas y auditoría del registro (`daily_logs`, eventos e instantáneas
intactos).

**Interfaz.** ES/EN «Evidencia revisada y archivada» / «Reviewed evidence archived» y «Foto vencida y archivada» / «Expired photo
archived», sin imagen rota.

**Reversión.** Desactiva la función (sin cron no hay trabajo que parar), elimina las funciones nuevas y archiva las tablas como
`private.f6_archive_*`, en lugar de borrarlas si tienen filas.

**Una foto borrada solo se recupera desde un respaldo verificado que incluya el binario de Storage.** El respaldo de la base no lo
incluye.

### F6.2 · Women's «Mi ruta» (migración `20261206020000_genesis_f6_womens_route`)

**Tablas.** Crea:
- `private.womens_performance_permissions`: permiso de compartir con el coach Élite asignado, con alcance resumen sí/no y
  revocación;
- `private.womens_performance_clinical`: declaración privada de embarazo, posparto, otra condición clínica y ausencia menstrual
  inesperada; `NULL` = desconocido.

Añade `client_request_id` a `private.womens_performance_shares`, que pasa a ser la **solicitud**.

Rellena un permiso por cada solicitud activa existente, con el mismo alcance. Lee sin modificar los programas, el calendario F3,
la nutrición F2 y Trainer Pro.

**Separación.** Son tres cosas distintas:
- registro privado: `checkins` + `clinical`, nunca compartidos;
- permiso: `permissions`;
- solicitud: `shares`, con tema y resumen opcional, que solo se acepta con permiso activo y solo lleva el resumen si el permiso lo
  incluye.

**«Mi ruta»** (`public.genesis_womens_performance_route()`): solo la propia atleta elegible. Devuelve:
- objetivo (código F1);
- bloque: el programa vigente de entrenamiento o nutrición, con inicio y fin;
- semana: solo si hay programa con inicio; si no, `null` = sin informar;
- actividad de hoy: tipo de día F3, versión nutricional F2 vigente, sesión de Trainer Pro registrada hoy y recuperación declarada
  hoy. Lo que falte queda `null`.

Funciona sin ciclo, con ciclos irregulares, con anticoncepción o con menopausia: no lee ni infiere el ciclo.

**«Seguir el plan».** Es solo una confirmación en la interfaz: no escribe ni cambia el plan.

**«Pedir adaptación».** Usa `genesis_womens_performance_share` ampliada con `p_client_request_id`:
- un reintento con el mismo identificador devuelve la misma solicitud, sin una tarjeta nueva en «Hoy»;
- el resumen (días observados, medias de energía y recuperación, días con síntomas) no lleva fechas ni entradas del diario.

**Revocación y reasignación.** Retirar el permiso revoca las solicitudes. Un cambio de coach, plan, género o alta revoca permiso y
solicitudes con un disparador nuevo. El coach anterior pierde el acceso en la siguiente consulta:
- tarjeta: se calcula en vivo y `triage_decisions` solo guarda la clave y la huella;
- respuesta y lectura: la comprobación se hace en el servidor.

Se verifica que no quedan copias en chat, notificaciones, informes ni PDF/Excel. Super Admin no lee el diario.

**Guarda clínica.** Embarazo, posparto u otra condición declarada, o ausencia menstrual inesperada comunicada expresamente con
objetivo `FAT_LOSS`:
- la ruta devuelve `professionalReview = true` y `intensifyBlocked = true`;
- la interfaz muestra el aviso de revisión profesional y no ofrece intensificar definición ni déficit;
- la solicitud lleva la marca `professional_review` (sin detalle clínico), que el coach ve con el aviso «No intensificar
  definición ni déficit sin revisión profesional»; la atleta ve antes de enviarla que la marca se incluye;
- la falta de registros no es ausencia menstrual.

Nada de esto cambia automáticamente cargas, series, calorías, macros ni suplementos, ni infiere ovulación, fertilidad u hormonas.

### F6.3 · Marca blanca, preferencias de correo y métricas (migración `20261206030000_genesis_f6_preferences_metrics`)

**Tablas.** Crea:
- `private.email_preferences`: estado actual por usuario y categoría;
- `private.email_preference_events`: historial (concesión y revocación con idioma, versión del texto, origen y fecha);
- `private.pilot_metric_events`: eventos mínimos sin contenido.

Sustituye `private.genesis_guard_coach_white_label` (añade `instagram_handle`). No cambia filas existentes.

**Preferencias.** Tres categorías:
- `OPERATIONAL`: avisos operativos;
- `COACH_FOLLOW_UP`: seguimiento promocional del coach, solo B2B2C;
- `ARTICLES_OFFERS`: artículos y ofertas.

Seguimiento promocional y ofertas requieren elección expresa y nada viene marcado. Darse de baja es un clic en Ajustes; cada
cambio queda en el historial. Se separa B2B (coach) de B2B2C (atleta). No se envía ningún correo (`email_outbox` es otro encargo).

**Métricas.**
- `public.genesis_pilot_metrics(p_from, p_to)`: solo Super Admin, agregada, con «Sin datos» si no hay nada.
- `public.genesis_pilot_metric(p_kind, p_payload)`: escritura acotada (duración en ms, código de error, tamaño), sin textos, fotos
  ni diarios. Se envía después de pintar la pantalla, sin esperar respuesta, fuera del camino crítico de «Hoy».

Indicadores:
- tiempo de preparación nutricional: transcurrido (propuesta → versión aprobada) y activo (evento del editor). Sin afirmar ahorro
  sin comparación;
- proporción de comidas o porciones editadas frente a la propuesta;
- tasa de acción de tarjetas (revisadas, información pedida, descartadas). Es una tasa de acción, no de precisión;
- tiempo de apertura → guardado en Disciplina y errores de permiso;
- uso de base y Storage con fecha y denominador de atletas activos, observado frente a proyección.

### Fuera de alcance (encargos aparte)

F7, F8, campañas, `email_outbox` y envío de correo, PUSH-ST, la generación automática de la rutina inicial y la activación de V2 o
de invitaciones (configuración actual conservada). También queda fuera la activación de una purga programada.

## Decisiones pendientes (producto)

1. **Política definitiva de retención de comidas.** El encargo fija 72 h / 24 h tras la revisión y el mapa decía 48 h. También
   queda por decidir la activación del trabajo programado: la función queda desactivada y no se crea ningún cron.
2. **Excepciones y reprogramaciones de calendario.** Faltan estas reglas:
   - quién puede crearlas: ¿solo el coach Élite o también la atleta?;
   - ventana de reprogramación;
   - si el día original pasa a `NO_PROGRAMADO` o a `REPROGRAMADO`;
   - cómo cuentan en la adherencia semanal (numerador y denominador);
   - qué variante nutricional rige el día movido.

   Sin esas reglas F6 no las implementa: no se puede conservar «previsto, reprogramado, parcial y realizado» sin inventar
   semántica.
3. **Rachas e insignias con elegibilidad por cumplimiento.** Hoy no hay rachas y FENIX_12W se concede por tiempo. Falta la regla de
   qué cuenta como día cumplido y si una insignia exige programa activo.
4. **`communication_mode`.** Columna sin uso ni valores definidos; falta su significado.
5. **Respaldo ZIP como condición de borrado del físico.** F6 entrega el ZIP verificado. Que el ZIP autorice borrar no está decidido
   y F6 no lo hace.
6. **Perfiles de compresión.** Evaluados en cuatro motores (informe, sección D). Recomendación: comidas 800 px (+16 % de bytes,
   +0,7 dB) y progreso 1280 px (+27 %, +0,9 dB). Los perfiles vigentes (720 / 1080 px) no se cambiaron.

## Resultados (detalle en `docs/CLOSING_REPORT_F6.md`, sección B)

| Prueba | Docker `genesis-f6` | Revisión (ensayo revertido; y con F6 instalada, B.8) |
|---|---|---|
| Suites F6 (incluida la regresión de push 10/10) | 93/93 | 93/93; instalada: **93/93** |
| Regresiones F0 / F1 / F2 / F3 / F4 / F5 / D13 / EVAL | 117 / 30 / 107 / 74 / 92 / 119 / 12 / 125, todas correctas | Iguales, con las tres migraciones antepuestas; instalada: **iguales** |
| Alta con fotos opcionales | 13/13 | — |
| Ciclo de migraciones | 29/29 | — |
| Ensayo combinado (aplicar F6.1→F6.3 y revertir hasta `f54`) | Correcto | Correcto: huellas idénticas, 60 tablas sin cambios, push y cron iguales |
| Retención de extremo a extremo (Edge + Storage + RPC) | 13/13 | Función desplegada: **16/16** (guarda de candidatas exactas; solo fotos sintéticas de la corrida) |
| E2E de interfaz (móvil/escritorio, ES/EN, claro/oscuro, AA) | 166/166 (`0dc504a`) | Instalada: **167/167** (función desplegada para archivar; 0 peticiones a producción; 0 mensajes de entorno) |
| «Hoy» por HTTP, 105 / 149 atletas | Media 378/344 y 381/409 ms; máximo 670 ms; 0 errores (19/19) | No repetido (F6 no cambia «Hoy») |
| `npm run verify` / `git diff --check` | Correcto (unitarias 203/203) | — |

Evidencia saneada: `docs/audits/f6-womens-storage-pilot/` (`lab/`, `review/`, `sha256-lote.txt`).

**Incidentes** (informe, sección E):
- laboratorio sin catálogo de ejercicios ni zonas horarias en la primera pasada; corregido sembrándolos;
- ruta de comida de F3 y guarda de orden de la reversión de F6.1, corregidas en `6fd73ac`;
- dos defectos de interfaz, corregidos en `d2efb0c`;
- importación de `scripts/lab/f0-up.mjs`: tocó solo el laboratorio Docker `genesis-f0`, sin escrituras remotas;
- aceptación alojada: clave secreta enmascarada sin `--reveal` (nuevo `--with-secret` opcional); dos intentos fallidos de la prueba
  de la función y uno de la interfaz por defectos de las propias pruebas, cada uno con su limpieza idéntica (informe, E.7–E.9).

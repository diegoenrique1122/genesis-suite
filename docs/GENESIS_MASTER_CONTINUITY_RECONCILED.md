# Genesis OS — Memoria maestra reconciliada y registro de avance

## F6 del lote de actualización: Women's «Mi ruta», ciclo de vida de la evidencia, permisos, preferencias y métricas — 6 diciembre 2026

Rama local `feat/fase-6-womens-storage-pilot` desde `origin/main` = `1063cd0`, sin push. Copia `C:\Users\diego\genesis-f6`.
Incluye la documentación de cierre de F5 (`277d629`) por el merge `6ec075a`. Contenido:
- **F6.1:** ciclo de vida de las fotos de comida.
  - Recepción, revisión del coach Élite y vencimiento a las 72 h o a las 24 h tras la revisión.
  - Archivo solo si el objeto ya no existe; estados ES/EN sin imagen rota.
  - Función interna con clave secreta, sin cron y con la ejecución real desactivada.
- **F6.2:** Women's «Mi ruta», con permiso, solicitud deduplicada, revocación y guarda clínica. No infiere el ciclo.
- **F6.3:** `instagram_handle` protegido en el servidor, preferencias de correo con historial y métricas del piloto.
- **F6.4:** interfaz ES/EN, ZIP de alta y progreso verificado y evaluación de perfiles de compresión.

**Pruebas.**
- **Docker:** suites F6 93/93 (incluida push 10/10); ciclo 29/29; regresiones F0–F5, D13, EVAL y alta en verde; E2E 166/166;
  «Hoy» por HTTP 19/19; `npm run verify` correcto.
- **Revisión** (transacciones revertidas): ensayo combinado idéntico a Docker; suites F6 93/93; regresiones F0 117, F1 30, F2 107,
  F3 74, F4 92, F5 119, D13 12 y EVAL 125.

**Instalación en revisión (aprobada por Diego el 6 dic 2026, solo revisión).** Siguiendo `docs/CLOSING_REPORT_F6.md`, A.4, sin
discrepancias:
- historial 101 → 104, catálogo `f63` idéntico al de Docker en cada paso, 60 tablas previas con sus datos;
- `genesis-meal-evidence-retention` v1 desplegada con el código del lote (sha256 3/3), en simulación por defecto, `EXECUTE` en 409
  y sin cron.

Aceptación alojada: suites F6 93/93; regresiones F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, D13 12 y EVAL 125; función 16/16,
con borrado solo de fotos sintéticas de la corrida tras una guarda de candidatas exactas; interfaz 167/167. Datos QA
limpios: instantánea completa idéntica.

**Estado: INSTALADA EN REVISIÓN · ACEPTACIÓN ALOJADA CORRECTA · FALTA LA ACEPTACIÓN REAL DE DIEGO.** Activar una purga
programada es otra decisión. Producción no consultada. Sin `develop`, `main` ni publicación (otro encargo). Checkpoint para
retomar: `docs/F6_CHECKPOINT.md`.

## F5 del lote de actualización: Trainer Pro auditado, volumen y tendencias, alertas en «Hoy» — 4–5 diciembre 2026

Rama local `feat/fase-5-trainerpro-fatigue` desde `3e7af76` (`main` = `bbcd99e` + 2 commits de documentación de EVAL), sin
push. Se ejecutó según la adenda obligatoria de cierre de F5; el prompt original no llegó y las interpretaciones se marcan
corregibles. Contenido:
- **F5.1:** contrato de ejecución auditado: motivo para sustituir y para omitir, catálogo versionado de 101 entradas en 13 grupos, autor y hora del servidor; v1/D4 intactos.
- **F5.2:** lectura única con volumen por categorías RIR, MV/MEV/MRV del coach sin valores por defecto, e1RM y «tendencia de rendimiento a la baja» A > B > C, contexto energético sin inferir consumo, y tres categorías nuevas en la cola de F4.
- **F5.2b:** hechos derivados al registrar la sesión, para el rendimiento, con salida idéntica a F5.2.
- **F5.7:** rendimiento de «Hoy»: la cobertura de Disciplina de F4 pasa a PL/pgSQL con la misma consulta. Su plan ya no se rehace en cada una de las 100 llamadas por lectura. Ninguna tabla cambia y la salida es idéntica.
- **F5.3:** interfaz de Trainer Pro, Entreno, Historial y «Hoy», en ES/EN.

Las migraciones `20261205010000`, `20261205020000`, `20261205030000` y `20261205040000` están instaladas y registradas en `genesis-f5-review` (historial 97 → 101, catálogo `f54`). Pruebas en revisión:
- suites F5 119/119 (111/111 antes de F5.7);
- regresiones SQL iguales;
- E2E F5 40/40, con el puente real con Disciplina, sustituciones y omisiones reales y tarjetas reales;
- regresiones E2E 213/213, sin residuos (con `f53`); con `f54`, E2E F5 40/40 y F4 23/23.

**Estado al cierre de F5.7: CERRADA EN REVISIÓN** (5 dic 2026; publicada en F5.8, ver abajo). El bloqueo de F5.6 era el rendimiento alojado de «Hoy»: a 149 atletas, 973 ms de servidor y 1 092 ms con red. Con F5.7:
- **Revisión:** 149 atletas, 705,4 ms de servidor y 805 ms con HTTP (cota 890,3); 105 atletas, 740,2 ms; peor muestra 1 392,2 ms.
- **Docker:** 388 ms con HTTP real.

La muestra de 8,5 s queda con la causa no determinada. Producción no se consultó ni se modificó. No se integró en `develop` y no se empezó F6. Informe: `docs/CLOSING_REPORT_F5.md`, sección F5.7.

**F5.8 · Publicación (5–6 dic 2026).** Diego revisó el cierre: `develop` = `f5-closed` (`5502d15`). Rama de publicación
`release/f5-trainerpro-20261205`. Validada sobre una copia restaurada de producción: ensayo 689/689, procedimiento 91 → 95,
reversión con datos posteriores a F5 30/30, «Hoy» por HTTP 17/17 (peor media 476,1 ms) y E2E de la candidata y de la
interfaz publicada en verde. **F5 PUBLICADA Y VERIFICADA** (6 dic 2026):
- **Producción.** Historial 91 → 95, con las 4 migraciones aplicadas una a una con su huella; datos previos 56/56 idénticos.
- **Interfaz.** PR #8 abierto y fusionado con la cuenta de Diego desde su sesión de Codex (`1063cd0`) y servido en `genesis-os`: paquete 16/16, navegador 13/13, textos F5 7/7, secretos 0, bloqueo de Netlify 8/8 y registros sin errores.
- **Banderas.** V2 e invitaciones apagadas. Las sustituciones y omisiones auditadas esperan a la activación de V2.
- **Cierre definitivo** (01:47–01:55 UTC, solo lecturas): mismo SHA servido, historial 95 con sha256 exactos, datos 56/56 = respaldo + 4 tablas nuevas, bloqueo 8/8, registros sin errores.
- **Pendiente:** solo la aceptación visual con el perfil de coach (Diego).

Informe: `docs/CLOSING_REPORT_F5.md`, sección F5.8; checkpoint para retomar en `docs/F5_CHECKPOINT.md`.

## Continuidad de evaluación y auditoría de controles (EVAL) — 4 diciembre 2026

Rama `feat/reevaluation-continuity-20261204` (desde `main` = `7d4a1c5`). Corrección universal de continuidad entre
evaluación, propuesta y plan: un solo canal para pedir datos («Actualizar evaluación» en General, con confirmación previa,
reemplazo y precarga), siguiente paso único calculado en servidor, versión del cuestionario separada de la versión de la app,
origen de cada revisión y semáforo que ya no reinicia (vuelta a «Nuevo» rechazada en servidor). Matriz de 429 controles con
decisión y evidencia; 13 correcciones de accesibilidad. La regresión F1 con la interfaz nueva detectó que el atleta no podía
enviar una actualización solo de nutrición (EV-15); se corrigió en el cliente (EVAL.3) y en el servidor (EVAL.5: solo los
módulos solicitados, validación estricta, sin `22P02`). EVAL.5 completa además el contrato del cuestionario: un cambio
cosmético no pide nada y una pregunta nueva necesaria pide solo lo que falta (`COMPLETE_MISSING`, revisión `MISSING_UPDATE`,
respuestas y plan intactos). EVAL.6 corrige el contraste del tema claro en esos avisos. Migraciones `20261204230000` y
`20261204234500` instaladas y registradas en revisión (historial 97) y en Docker y, con la aprobación de Diego, **publicadas en
producción** el 4 dic (lote `--batch eval`, historial 89 → 91). Antes: respaldo fresco `prod-eval-20261204` y ensayo sobre su
restauración (527/527, sin cambios de datos, reversión y reaplicación exactas). Después: datos 56/56 idénticos y Netlify
bloqueado 8/8. La interfaz actual de producción (`7d4a1c5`) funciona con el servidor nuevo (F1 32/32, F2 41/41, encuesta).
Interfaz publicada con el PR #7: merge commit `bbcd99e`, servido por `genesis-os`. Verificación sin cuentas: paquete 16/16,
service worker 13/13, secretos 0, textos EVAL 5/5, historial 91, datos 56/56 y Netlify 8/8. Estado: **PUBLICADO CON
ACEPTACIÓN MANUAL PENDIENTE** (recorrido de Diego sin guardar cambios). Casos reales solo como patrones N, J y C2. F5 no iniciada. Informe:
`docs/audits/evaluation-continuity-2026-12-04.md`.

## Publicación de correcciones — 4 diciembre 2026

PR #5 fusionado y publicado: `375f10a`, mismo árbol del candidato aceptado `e21d9a7`. D1 y D3–D12 ya en producción;
D13 previamente instalada, historial 89. Comprobación nueva: paquete 16/16, SW 13/13, registro ES/EN sin fallos de
contraste en 36 textos y escaneo público sin claves/referencias IA. IA retirada devuelve 404. Netlify bloqueado 8/8.
No quedan contenedores ni volúmenes `genesis-restore`. Pendientes: Google, recorrido autenticado y entrega/clic push.
F5 no iniciada. Detalle: sección 8 de `docs/audits/post-cloudflare-closure-2026-12-04.md`.

## Último estado operativo — 3 diciembre 2026

Ventana de migración autorizada por Diego y ejecutada: nueve migraciones F1–F4 instaladas y registradas en producción
`kfcprkjhlcimdfcxputm` (historial 88), catálogo final idéntico al ensayo. PR #4 fusionado mediante merge commit
`92fa65d2ec7807bdcd09be4e78892417cb669746`, árbol idéntico al candidato `b753260`.
Cloudflare sirve https://genesis-os.diegoenrique1122.workers.dev/; verificación pública 16/16 y pantalla de acceso correcta.
Auth Site URL actualizado al dominio nuevo; Netlify conserva su interfaz antigua bajo bloqueo PostgREST (8/8).
Datos: 46 tablas previas idénticas, catálogo alimentario con columnas originales preservadas y ocho tablas nuevas vacías.
Respaldos `prod-E` y `prod-cloudflare-post-20261203` fuera de Git. No se crearon QA en producción ni se activaron banderas.
Diego aceptó visualmente la publicación («perfecto luce bien»). Falta detalle del recorrido autenticado completo;
push y dispositivos físicos sin aceptación. F5 no iniciado.
No repetir instalación ni fusionar de nuevo el PR. Informe: `docs/CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`.
Aceptación técnica posterior (QA, 3 dic 2026): APTO CON LIMITACIONES para hosting y uso operativo; correcciones de
interfaz validadas en revisión y no publicadas (`qa/cloudflare-acceptance-20261203`); pendiente que Diego retire
`generate-athlete-analysis` de producción. Piloto no aceptado. Informe: `docs/audits/cloudflare-acceptance-2026-12-03.md`.

Fecha de revisión: 31 de octubre de 2026, America/New_York.
Repositorio: diegoenrique1122/genesis-suite.
Rama canónica de trabajo: rebuild/core-architecture.
Baseline documental y de código revisado: 61037e6441921b101ada6dc83a3de860df023e60.

## Estado de esta entrega

Memoria incorporada al repositorio por autorización explícita del usuario el
31 de octubre de 2026. Este cambio documental añade la memoria y el aviso de
reconciliación al inventario, conservando las cifras anteriores como históricas.
El baseline de evidencia permanece fijado en 61037e6.

## Actualización de alcance — historial y mejoras visuales en beta (31 octubre)

Leer [GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md](GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md)
para los acuerdos visuales recuperados, seis análisis numéricos, criterios de
aceptación y desglose residual. El historial numérico y el Panel de Inteligencia
Biomecánica y Metabólica entran en beta por petición explícita del usuario.
El traslado/replicación de imágenes a R2 u otro proveedor externo queda excluido.

Planificación provisional: beta 160–280 h (80–140 bloques de dos horas);
V1 completa 370–650 h desde esta revisión, incluyendo beta. Ambos rangos
incluyen reserva de integración; se basan en trabajo residual identificado y
requieren calibración con jornadas reales. No sustituyen el avance acumulado
por un porcentaje de puertas ni restauran las estimaciones antiguas.
Las cifras y los alcances previos del cuerpo/anexos se conservan como historia.

## Propuesta posterior de fotos — 31 octubre

[Compresión y ciclo de vida](GENESIS_PHOTO_COMPRESSION_LIFECYCLE.md) registra
la idea nueva: WebP en cliente con comprobación de formato/calidad, comidas
15 días en lugar de 24 h, controles de físico cada 14 días y 7 días para
descargar el juego sustituido, protegiendo base inicial y juego vigente.
ZIP contiene fotos; Excel/CSV contiene datos e índice. El ahorro requiere
medición. Propuesta no implementada; no se han borrado fotos ni cambiado
presupuestos o alcance beta automáticamente. Supabase sigue como proveedor.

## Protocolo urgente vigente — 31 octubre

[GENESIS_BETA_EMERGENCY_RELEASE.md](GENESIS_BETA_EMERGENCY_RELEASE.md) es el
alcance de salida más reciente: revisar todos los perfiles/pantallas y completar
Women's Performance, Disciplina, nutrición, entrenamiento e historial numérico.
Running/Ironman se desarrollan después de beta y ahora muestran avisos
“En desarrollo”. La matriz inicial tiene 144 casos pendientes, no aprobaciones.

Ramas: beta para candidata/revisión; rebuild/core-architecture para desarrollo;
main conserva su función de producción. netlify.toml queda preparado, pero
hosting, pruebas autenticadas y aceptación completa siguen pendientes.
Estimación provisional actual: ~130–225 h para beta, derivada de retirar
24–44 h de endurance de la base anterior. No es una fecha prometida.

## Lectura obligatoria para continuar

Leer este documento junto con GENESIS_BETA_EXPANDED_A1_INVENTORY.md y
GENESIS_C3B14_3C_PRODUCT_REDUCTION_CONTRACT.md antes de proponer trabajo.
Conservar los cierres y las pruebas aprobadas. Retomar desde el primer pendiente
concreto; no reiniciar la arquitectura ni rehacer módulos por falta de contexto.

Esta revisión recupera requisitos de agosto, checkpoints, contratos y el historial
Git disponible. No equivale a ejecutar otra vez las pruebas ni certifica el estado
actual de producción. Las migraciones presentes y los commits prueban versionado;
los cierres históricos se atribuyen a sus fuentes.

## Corrección del avance y de las estimaciones

Genesis tiene una base desarrollada considerable. La representación 1/8 = 12,5 %
contaba únicamente puertas completas de la beta ampliada definida en octubre.
No incorporaba el crédito del Core, seguridad, chat, almacenamiento, notificaciones,
programas, interfaces y entrenamiento ya implementados. Las puertas tenían tamaños
distintos y descartaban todo avance parcial. Por ello no debe usarse como porcentaje
global del proyecto, del código, del esfuerzo realizado o del tiempo restante.
Lo mismo aplica a 1/12 = 8,3 % y 1/13 = 7,7 %.

El error fue cambiar alcance y criterio de medición sin un puente con las tablas
anteriores. La explicación no puede limitarse a “se agregaron funciones”: Women's
Performance, sincronización, roles, chat, insignias y marca blanca ya formaban parte
de los requisitos de agosto. Algunas funciones se profundizaron o requirieron
reemplazar implementaciones débiles. Running/triatlón aparece explícitamente en el
contrato posterior. Registrar cuándo aparece un requisito no demuestra por sí solo
cuándo se acordó por primera vez.

| Referencia recuperada | Medición/estimación publicada | Cómo interpretarla ahora |
| --- | --- | --- |
| Contexto maestro guardado el 31 de agosto | Global ~70 %; Core ~95 %; seguridad ~90 %; datos/storage 100 %; chat 100 %; restantes 40–65 h | Estimación histórica aproximada para aquel alcance; no porcentaje auditado ni presupuesto vigente. |
| Conversación del 16 de octubre local / 17 de octubre UTC | Parte A, beta privada para una atleta: 22 jornadas de 2 h = 44 h; margen mencionado de 8 h | Recuperada del historial de conversación; falta la tabla literal completa y su desglose. No asumir si el margen era adicional o incluido. |
| Inventario del 24 de octubre | Declara que 22 sesiones no cubren el alcance ampliado | Reconoce un cambio de alcance; no aporta una conciliación completa de horas por tarea. |
| Roadmap del 30 de octubre local | 1/8; beta 268–482 h; producto 588–1.112 h sin Vault / 648–1.222 h con Vault | Rangos provisionales; quedan suspendidos como pronóstico operativo hasta descontar trabajo existente tarea por tarea. |
| Propuesta de aceleración de esa conversación | Objetivo 210–390 h, con 8–16 h iniciales de automatización | Escenario hipotético, sin ahorro medido. No sumarlo al presupuesto ni tratarlo como nueva línea base. |

Tampoco corresponde volver al 70 % o a las 44 h como si siguieran vigentes.
No hay evidencia suficiente para publicar ahora otro porcentaje o fecha fiable.
El nuevo cálculo debe estimar el trabajo residual, reconociendo implementaciones
y pruebas existentes y evitando cobrar otra vez seguridad, historial o fundamentos.

## Origen del plan: qué se recuperó y qué falta

Fuente directa más antigua leída en esta revisión:
[Pasted text.txt, requisitos del 15/16 de agosto](https://chatgpt.com/library?file_id=libfile_60a7855c238c8191bdd14d0241941ae4&account_id=personal).

Incluye TrainerPro desde onboarding, nivel y objetivos, priorización muscular,
Simetría VIP, alternativas gym/home, diferencias básicas/Elite, personalización
del coach, Arquitecto, contexto femenino sincronizado, Disciplina, comidas,
agua, pasos, sueño, HRV/RHR, ritual de peso/fotos, chat privado/comunidad,
modo inmersivo, anuncios, upgrades, branding, recordatorios e insignias.
Estos requisitos históricos deben cruzarse con los contratos posteriores;
no se asumen implementados por estar escritos.

El historial recuperado describe una planificación inicial por fases 0–14:
auditoría, Core, normalización, registro, Arquitecto, TrainerPro, Simetría VIP,
contexto femenino, Disciplina, Coach Command Center, chat/comunidad, insignias,
white-label, Super Admin y QA. Esta enumeración es una reconstrucción del
historial recuperado, no una transcripción de la primera tabla de ejecución.

**Hueco documental explícito:** no se localizó el texto íntegro y literal de la
primera “tabla de ejecución maestra”, ni la tabla completa de las 22 jornadas.
No inventar filas, fechas ni cierres faltantes. Incorporar esas tablas conservando
sus nombres e identidad cuando se recuperen. Esta falta no invalida los cierres
técnicos posteriores.

Se leyeron además el esquema contextual del 20 de agosto y la matriz V4.0.
Son documentos históricos. Sus políticas abiertas de acceso no sustituyen
las migraciones de seguridad y las fronteras de autoridad posteriores.
Preservar la intención funcional V4/V5 sin restaurar permisos obsoletos.

## Tabla maestra reconciliada

“Cerrado histórico” significa que una fuente de continuidad registra su cierre.
“Versionado” significa que existe código/migración en Git; no prueba runtime.
Una aceptación pendiente no convierte todo el módulo en trabajo por construir.

| Bloque | Avance recuperado | Evidencia | Trabajo residual conocido |
| --- | --- | --- | --- |
| 001 — integridad del Core | Migración 001 presente; motor de planes, modos y entitlements implementado | 20260823170559; f35b6ac2; 3c125328; src/core | Verificar escenarios afectados al cierre beta; conservar Core existente. |
| 002A / 002B1 — fundamentos y autoridad | Migraciones presentes; 002B1 cerrado histórico | 20260823172708 / 20260823175742; contexto 31 agosto | Mantener guardas y revisar solo cambios que las afecten. |
| 002B2A / 002B2B — signup, identidad y RLS | Signup, users_master, perfiles, tablas operacionales y referidos cerrados históricos | 45208a69; migraciones 002b2a y 002b2b1–4 | Matriz final de roles/planes y hallazgos específicos pendientes. |
| 002B3 — chat y Realtime | Seguridad de chat y Broadcast cerradas históricamente | 134987d9; df96a098 | Aceptación integrada de la versión candidata; no reconstruir chat. |
| 002B4.A / B.1 — métricas y Disciplina | Pipeline diario, día local, check-ins y exportación de historial implementados | 3401ea4a; 06482625; 657dcbd9; 825c78a6 | Ampliar recuperación subjetiva y procedencia; simplificar interfaz. |
| 002B4.B.2 — insignias | Evaluación con autoridad servidor y lectura relacional implementadas | e6b8d44e; 72b9e25a; 392d9ae8 | Comprobar alcance residual de medallas personalizadas, sin asumir que todo está terminado. |
| 002B4.B.3 — Auditor IA | Implementación servidor y salida estructurada versionadas | 6945fd69; 965a93bc; ab28d0f8 | Último contexto de agosto: BLOCKED-EXTERNAL por cuota 429; no se recuperó cierre posterior de smoke 200. |
| 002B4.B.4 — monitoreo coach | RPC de actividad, radar y panel canónicos implementados | 4c75cd57; ede26c49; 365a5833 | Completar decisiones/gráficas sobre datos reales. |
| 002B5 — evidencia y branding | Cierre histórico: evidencia privada, URLs firmadas, branding público, legacy retirado | 3e0ca86f; 5031b66f; contexto 31 agosto | Política Memory Vault posterior; no repetir migración a buckets privados. |
| 002B6.A/B — onboarding e invitaciones | Fotos privadas, namespace global y autoridad de dominio cerrados | e712fff2; 330c0c9f; b5662133 | Preservar compatibilidad histórica y consentimientos reales. |
| 002B6.C / C1–C3 — ciclo de cuentas | Contención, preflight, ejecución, ledger/reconciliación y retiro de RPC legacy versionados | adb97a94; 2f13caa3; 848dc276; 0f71a097; a2760b58 | No declarar todas las pruebas cerradas solo por commits; conservar evidencia de cada subfase. |
| C3B1–C3B13 — frontera del atleta | Edge boundary, callers, pruebas no mutables y drafts reanudables implementados | checkpoint C3B7 d2a73c62; 9a7a7ebc; 72fae65d | Aceptación integrada residual; no desplegar/recrear la frontera por falta de memoria. |
| Programas canónicos | Activación coach, duración, estado y puente runtime implementados | 870fdbec; 9c888533; c375db00 | Usar flujo autorizado para casos reales de beta. |
| C3B14 — idioma, unidades y preferencias | Conversores, preferencias atleta/coach y localización implementados | 6eb1ebb9; 061575c0; ab4e288b; eeb7800a | Revisar pantallas nuevas y deuda residual, no rehacer fundamentos. |
| C3B14.2 — notificaciones y Push | Inbox, acciones exactas, suscripciones, ledger, fencing y sender implementados | 6fe6936c; 2085113e; f7e3ed8e; 68cd7d90; 6e418ad7; 1d26f391 | Existencia de sender no prueba entrega real en todos los dispositivos; conservar el pendiente si falta evidencia. |
| C3B14.3 / C4 — contrato y sistema visual | Contrato, shell, piloto atleta y capas de coach versionados; capas 1–2 con cierre explícito | 6639bab5; 7b58f33e; f58dda03; 7f0f163e; ef375948; 598950fa | Completar detalle atleta, dashboards y aceptación móvil; no iniciar diseño visual desde cero. |
| Trainer A/B.2 | Ciclo de vida, ejecución servidor, RPC y motor canónico centralizado implementados | 50a42d60; 094e7530; e95f36b5; df848c10 | Reutilizar motor y ledger existentes. |
| Trainer B.3 | Persistencia por serie, payload/UI y modelo comprobable implementados | d96eb031; 3162c4f9; fe3a192b; 92920276 | Completar únicamente los criterios residuales; la persistencia no está “sin empezar”. |
| Trainer B.3.5 | Historial y progresión histórica de solo lectura versionados | 73b9db823895ff2cee278bfec21e1389974f1b30; trainingHistoryService.js leído | Revisión de aceptación para alcance ampliado sin sobrescribir rutinas aprobadas. |
| A0 / A1 | Inventario ampliado y auditoría remota documentados | ee2eb0d5; 9b3673c6 | Son el inicio de una nueva pista de integración, no el inicio del proyecto. |
| Nutrición A2.1 | Fundación versionada instalada/auditada según inventario; 61 checks locales registrados | c36e45e1; 95e554d1; test local A21 | No recrear tablas; aprovechar contrato existente. |
| Nutrición A2.2 | Autoría/revisión autorizadas, 73 checks locales y cierre estructural remoto registrados | 28fc3d30; dbb48e1a; test local A22 | Interfaz coach y validación REST/concurrencia residual. |
| Nutrición A2.3 | Selección/lectura efectiva, 152 checks y auditoría remota registrados | bd4f9175; 73695e99; test local A23 | Validación autenticada entre sesiones reales. |
| Nutrición A2.4 | Lectura efectiva en Arquitecto implementada; ESLint/build registrados como aprobados | 2d3a3281; c9ffe43e; NutritionEffectivePlan.jsx leído | A2.5: atleta propietario, otro atleta, coach, estados y concurrencia; luego autoría UI/cutover. |
| Women's Performance | Requisito original; componente legacy existente; contrato de sustitución aprobado | requisitos agosto; contrato septiembre; inventario octubre | Consentimiento, historial, revocación, lectura autorizada y recomendaciones revisadas; no certificar motor legacy. |
| Running / resistencia / triatlón | Presente en contrato posterior; inventario A1 no identificó dominio/rutas dedicados | contrato de producto; inventario A1 | Implementación específica sobre Core existente; confirmar reutilización antes de estimar. |
| Wearables / recovery | Métricas y preferencias existen; syncWearableData se identifica como mock | contrato e inventario A1 | Datos manuales trazables en beta; conectores reales pendientes según alcance acordado. |
| Memory Vault / panel numérico | Propuesta original post-beta; actualización 31 octubre promueve historial numérico y seis análisis a beta, sin implementación certificada todavía | 29665dc2; d82bc2b9; GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md | Panel/historial/exportación en beta; retención y rotación nuevas de fotos después, en Supabase; R2 excluido. |

Nota de fechas: el resumen de memoria recibido atribuía B.2 al 25 de octubre.
Git fecha df848c10 el 8 de octubre UTC. Para cronología técnica prevalece Git.
Los documentos A2.3/A2.4 usan 31 de octubre en parte del texto, mientras los
commits corresponden a la noche del 30 en Jacksonville. Registrar zona horaria.

## Estado operativo y ruta de continuidad

Baseline remoto leído: 61037e6. La copia Windows del usuario no se inspeccionó
en esta revisión; la última salida pegada confirmaba 29665dc. No asumir que ya
descargó los commits documentales posteriores.

Última fase de código: A2.4. Próxima prueba pendiente concreta: A2.5 autenticada.
Según el último inventario auditado, las tablas nutricionales remotas estaban
vacías; ese dato es histórico, no una consulta nueva del 31 de octubre.
Los fixtures de entrenamiento pertenecían al laboratorio local.
No interpretar cero filas en remoto como ausencia de código o pérdida del historial local.

A2.5 debe usar el laboratorio existente y los contratos ya instalados. Registrar
resultado esperado, resultado observado y fallo exacto; no volver a desarrollar
las migraciones A2.1–A2.3 ni sustituir su batería aprobada por una nueva desde cero.

Después, mantener el alcance de beta ampliada acordado: nutrición completa,
TrainerPro, Disciplina/recuperación manual, Women's Performance,
coach/admin, aceptación integrada y despliegue controlado. Running/triatlón
pasan después de beta por el protocolo urgente del 31 de octubre. La actualización del
31 de octubre incorpora el historial numérico y panel analítico a beta; la nueva
retención de fotos en Supabase queda posterior a beta y R2 está excluido.
No retirar funcionalidades para hacer coincidir una estimación.

## Cómo evitar trabajo repetido y estimar lo que falta

Cada tarea pendiente tendrá:
- ID y módulo.
- Criterio de aceptación.
- Implementación existente y evidencia reutilizable.
- Cambio residual concreto.
- Dependencias.
- Horas residuales estimadas y confianza.
- Tiempo real de inicio, pausas y cierre.
- Commit, prueba y resultado.
- Próximo paso exacto.

Registrar tres estados independientes: implementado, validado y aceptado para beta.
Una prueba histórica aprobada se conserva con su commit/entorno; repetirla solo
si cambia una dependencia relevante, aparece un fallo o forma parte de una
regresión de entrega necesaria. No extrapolar producción desde una prueba local.

Calcular horas efectivas = cierre − inicio − pausas.
Las cuatro horas del 30 de octubre fueron declaradas por el usuario, sin desglose
de subtareas. No asignarlas íntegramente a código ni descontarlas otra vez.

Reestimar desde tareas residuales y su dependencia, no desde porcentajes de puertas
ni número de commits. Medir varias sesiones comparables antes de extrapolar ritmo.
Mantener separados tiempo efectivo, espera externa y retrabajo por fallos del ejecutor.

La reutilización de scripts y fixtures existentes se aplica de inmediato.
Una inversión de automatización nueva debe responder a repetición observada;
no imponer primero 8–16 h genéricas si no resuelven un cuello de botella probado.

Al cerrar una jornada, actualizar este documento con cambios concretos y evidencia;
no reconstruir toda la memoria otra vez. Cualquier ampliación se añade como alcance
identificado, conservando la línea base anterior y el crédito de trabajo completado.

## Fuentes y límites

Fuentes directas leídas:
1. Requisitos de agosto: libfile_60a7855c238c8191bdd14d0241941ae4.
2. Matriz V4.0: libfile_55b9134e0aec81918651be597f5ad84c.
3. Esquema contextual 20 agosto: libfile_7e8608df50bc8191895465f4e99f373b.
4. Contexto maestro 31 agosto: libfile_4aee26ed40b88191b1e095daf6a4f8a8.
5. Cierre 002B6.B: libfile_4cd505614e6081919004f2a133450e6c.
6. Cierre C3B7: libfile_25a1f89fea588191948d7767a875fbd4.
7. Checkpoint visual: libfile_bd1be19db70081918bbb7172f1071768.
8. Contrato de producto e inventario actuales fijados en baseline 61037e6.
9. Árbol Git completo no truncado: 138 archivos, 55 migraciones SQL.
10. Historial Git devuelto: 198 commits alcanzables, del 17 agosto al 31 octubre UTC.
11. Lectura directa de trainingHistoryService.js y NutritionEffectivePlan.jsx.
12. Recuperación de conversaciones para fases iniciales y estimación de 22 jornadas;
    esas recuperaciones son contexto histórico, no sustituyen las tablas originales.

No se ejecutaron build, pruebas funcionales ni consultas nuevas de producción.
Esta revisión modifica únicamente documentación. Las cifras de commits,
archivos y migraciones son inventario de evidencia, no métricas de avance.

## Cápsula de reanudación

Retomamos Genesis OS en rebuild/core-architecture. Leer primero esta memoria
reconciliada y el inventario. Core, seguridad, Storage privado, chat, programas,
notificaciones, preferencias, shell y amplias partes de Trainer/Disciplina ya
existen. Nutrición A2.1–A2.3 tiene pruebas locales y auditorías documentadas;
A2.4 integra lectura en Arquitecto. Pendiente inmediato A2.5 autenticada local.
No usar 12,5 % como progreso global ni 268–482 h como pronóstico validado.
Conservar cierres; estimar solo trabajo residual. El historial numérico entra en
beta según GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md; el ciclo nuevo de fotos queda
post-beta en Supabase, sin R2.
Registrar inicio/pausas/fin cuando el usuario realmente trabaje.
La primera tabla maestra literal sigue como hueco documental identificado.

## Anexo A — Historial Git recuperado

Orden antiguo a reciente. Fechas de autor en UTC; mensajes originales.
Un commit por sí solo no certifica cierre de aceptación.

| Fecha UTC | Commit | Mensaje |
| --- | --- | --- |
| 2026-08-17T21:16:59Z | [ddb0e3be](https://github.com/diegoenrique1122/genesis-suite/commit/ddb0e3be08dff6286a3911c8b189c075be6b38f2) | feat: Consolidacion de arquitectura V5.0 |
| 2026-08-17T22:45:49Z | [e5e8087d](https://github.com/diegoenrique1122/genesis-suite/commit/e5e8087d0a24941375cb005e0c28a2b3c0728c2f) | refactor: Foto Informe manual y desplegable |
| 2026-08-17T23:26:13Z | [39d98168](https://github.com/diegoenrique1122/genesis-suite/commit/39d981685eb122a6e73efb43dc85fd9c69cea3b8) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-18T02:37:53Z | [d8fb440a](https://github.com/diegoenrique1122/genesis-suite/commit/d8fb440afd170ed16ebf1c68ef3ae3d04c05a3eb) | feat: Pilar 1 completado - Grafica Gaspari y Hacks Metabolicos en Arquitecto |
| 2026-08-18T02:57:45Z | [36ff5238](https://github.com/diegoenrique1122/genesis-suite/commit/36ff5238ed740c1fa80bfbc2997f641dddaa0a6f) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-18T13:07:05Z | [7725a2db](https://github.com/diegoenrique1122/genesis-suite/commit/7725a2dbb5f8aaa7a5ff2169556cedc173ca4f8d) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-18T13:17:32Z | [e416d6f4](https://github.com/diegoenrique1122/genesis-suite/commit/e416d6f472fbcdca3d3d882e6452fb92a6d0930c) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-18T13:26:57Z | [6963ddd2](https://github.com/diegoenrique1122/genesis-suite/commit/6963ddd2a52e04a65c22ba63645bf700cda975ab) | feat: Editor de Calendario Nutricional Semanal por dia en Panel Coach |
| 2026-08-19T02:34:11Z | [ad9a6ad7](https://github.com/diegoenrique1122/genesis-suite/commit/ad9a6ad781b5e1255d8ed1d7e28b60837481cfda) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-21T00:57:58Z | [11ef5e4c](https://github.com/diegoenrique1122/genesis-suite/commit/11ef5e4cf2f5ceaf19d80313e0f3eafdf78af618) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-21T01:10:19Z | [12fb4ff2](https://github.com/diegoenrique1122/genesis-suite/commit/12fb4ff208477fd69b77fca5aeb35b0430ad4d1d) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-23T02:26:33Z | [a297e8b4](https://github.com/diegoenrique1122/genesis-suite/commit/a297e8b46f9d20e5d18cce392511807bad6f2059) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-23T05:13:11Z | [270151a3](https://github.com/diegoenrique1122/genesis-suite/commit/270151a32b3bf2e423681c7ba1a0dd75b557eafb) | feat: Integración de Chat Realtime 1-a-1 y Tribu |
| 2026-08-23T13:17:18Z | [146c1b19](https://github.com/diegoenrique1122/genesis-suite/commit/146c1b19dd52b540318e8ed91f38c9d71549e6cf) | fix: añadir regla de redirects para Netlify |
| 2026-08-23T16:20:29Z | [59f57ebc](https://github.com/diegoenrique1122/genesis-suite/commit/59f57ebcfbc040b08f04aea1cf6cd3c349f46b25) | backup local changes before core reconstruction |
| 2026-08-23T16:48:38Z | [f35b6ac2](https://github.com/diegoenrique1122/genesis-suite/commit/f35b6ac2afcc96189d639be5507882a692d41379) | build Genesis Core plans modes and entitlements |
| 2026-08-23T17:20:11Z | [3039bb7e](https://github.com/diegoenrique1122/genesis-suite/commit/3039bb7e0c082ba107f27dd64a0924fb5cbddff9) | fix gender normalization and secure athlete invite resolution |
| 2026-08-23T17:50:56Z | [3c125328](https://github.com/diegoenrique1122/genesis-suite/commit/3c125328fb7fa0903d274c1a341b0b315b6fdd71) | rebuild genesis access engine and secure athlete onboarding |
| 2026-08-23T18:31:07Z | [573e6242](https://github.com/diegoenrique1122/genesis-suite/commit/573e62421da0d9a22c5359ced85bb22adffbc7fa) | secure immersive mode and move athlete AI server side |
| 2026-08-23T19:52:53Z | [45208a69](https://github.com/diegoenrique1122/genesis-suite/commit/45208a6998d6b770a99be759fdfad0651f425ada) | secure signup and remove browser Gemini client |
| 2026-08-23T20:12:40Z | [2dbefe75](https://github.com/diegoenrique1122/genesis-suite/commit/2dbefe75746f750c85b44b79482b3b61d427f363) | upgrade SheetJS to patched version |
| 2026-08-23T20:30:24Z | [6945fd69](https://github.com/diegoenrique1122/genesis-suite/commit/6945fd69e9363a1fe3bae8e62229a94af2db1fb6) | version Auditor IA V2 edge function |
| 2026-08-23T20:40:53Z | [12c59ecb](https://github.com/diegoenrique1122/genesis-suite/commit/12c59ecb20190402003518aa3181dbaacf930cb6) | finalize Auditor IA V2 frontend |
| 2026-08-23T20:49:08Z | [30e1c826](https://github.com/diegoenrique1122/genesis-suite/commit/30e1c82685a59c2c7436af231b61a30872acf9ee) | version Genesis 002B2B authority migration |
| 2026-08-23T20:49:22Z | [6b063c21](https://github.com/diegoenrique1122/genesis-suite/commit/6b063c21c2378eb19ea1caaaa4f0723a66317e3c) | version Genesis 002B2B profile RLS migration |
| 2026-08-23T20:49:35Z | [32ea9f29](https://github.com/diegoenrique1122/genesis-suite/commit/32ea9f2902bb85be413625fca5cb2e321e6094a0) | version Genesis 002B2B operational RLS migration |
| 2026-08-23T20:50:04Z | [f8ac00fc](https://github.com/diegoenrique1122/genesis-suite/commit/f8ac00fc343b638bb9fde4e5a8b700881efe1194) | preserve direct B2B referral visibility |
| 2026-08-24T20:04:35Z | [54adce4d](https://github.com/diegoenrique1122/genesis-suite/commit/54adce4d2dced6c3a4c689f7af3f028c08b1e66e) | align 002B2B3 migration version with Supabase |
| 2026-08-24T20:04:39Z | [f259ba6b](https://github.com/diegoenrique1122/genesis-suite/commit/f259ba6b6e2096a60a1708501cd30e6149a19bba) | remove drifted 002B2B3 migration filename |
| 2026-08-24T20:04:47Z | [a6e52f9f](https://github.com/diegoenrique1122/genesis-suite/commit/a6e52f9f66b10c60c110488d3d4a5a0201653d07) | align 002B2B4 migration version with Supabase |
| 2026-08-24T20:04:53Z | [6fbbd763](https://github.com/diegoenrique1122/genesis-suite/commit/6fbbd7636106cc28efd466d5b1d784917f94995a) | remove drifted 002B2B4 migration filename |
| 2026-08-24T20:11:23Z | [134987d9](https://github.com/diegoenrique1122/genesis-suite/commit/134987d9aec1ea9a0127b3e51a4d32c5b9773833) | secure Genesis chat and realtime authority |
| 2026-08-24T20:13:00Z | [ddda1f70](https://github.com/diegoenrique1122/genesis-suite/commit/ddda1f700dd443b2e226f96406f6a3833d8f14cb) | harden chat client for server-authoritative realtime |
| 2026-08-24T20:39:06Z | [abfb931b](https://github.com/diegoenrique1122/genesis-suite/commit/abfb931b3a289267338da6a85cbb9aa67564d364) | add secure broadcast realtime migration for Genesis chat |
| 2026-08-24T20:45:44Z | [015168e4](https://github.com/diegoenrique1122/genesis-suite/commit/015168e4ea7449dd3f1b129052701098f87485d0) | fix restrictive realtime policy syntax |
| 2026-08-24T22:12:38Z | [df96a098](https://github.com/diegoenrique1122/genesis-suite/commit/df96a0986cdda37e5ccff2f9c728a5243b597cc1) | switch Genesis Network to secure Broadcast realtime |
| 2026-08-25T00:30:30Z | [03ca1b3e](https://github.com/diegoenrique1122/genesis-suite/commit/03ca1b3eb5b302d0df998078d841bb6bcc475a1d) | secure telemetry schedules and daily logs |
| 2026-08-25T00:39:28Z | [a389a3ac](https://github.com/diegoenrique1122/genesis-suite/commit/a389a3ac232e0de57fae65682c3275fc03a18519) | remove residual permissive metrics policies |
| 2026-08-25T00:59:27Z | [3401ea4a](https://github.com/diegoenrique1122/genesis-suite/commit/3401ea4a2ee1ce84ffb29e180d5332a9f12f6aed) | add canonical daily discipline pipeline |
| 2026-08-25T01:00:22Z | [06482625](https://github.com/diegoenrique1122/genesis-suite/commit/06482625b13d6f868f6da3b97b2a18e210f30d25) | connect discipline UI to canonical daily logs |
| 2026-08-25T01:00:40Z | [657dcbd9](https://github.com/diegoenrique1122/genesis-suite/commit/657dcbd9ad3f6ad10d11a7e3838f69349ad863a2) | include discipline history in athlete export |
| 2026-08-25T01:11:07Z | [f8a386b6](https://github.com/diegoenrique1122/genesis-suite/commit/f8a386b6c7f24da285e1a4665e1d9d70d46b461e) | fix daily discipline upsert ambiguity |
| 2026-08-25T01:22:00Z | [e6b8d44e](https://github.com/diegoenrique1122/genesis-suite/commit/e6b8d44e434002a263d67558cf4b5b1cc5fe6fcf) | secure badge authority and server evaluation |
| 2026-08-25T01:22:16Z | [72b9e25a](https://github.com/diegoenrique1122/genesis-suite/commit/72b9e25af2c69b979589ff26f46aa943644c9a79) | move badge evaluation behind secure rpc |
| 2026-08-25T01:22:53Z | [392d9ae8](https://github.com/diegoenrique1122/genesis-suite/commit/392d9ae859de55a68780552c913abf89ee029dc0) | read Fenix badge from authoritative backend |
| 2026-08-25T01:29:11Z | [eb8af3a2](https://github.com/diegoenrique1122/genesis-suite/commit/eb8af3a2458b213881af1aa3950cd07f2f4e67bf) | use validated local timezone for discipline day |
| 2026-08-25T01:30:43Z | [825c78a6](https://github.com/diegoenrique1122/genesis-suite/commit/825c78a66ca08fe7debe3e9289102d624fcd57e6) | align discipline UI with validated local day |
| 2026-08-25T01:39:32Z | [965a93bc](https://github.com/diegoenrique1122/genesis-suite/commit/965a93bc2be532122f1f7616039d05243a656a76) | integrate canonical discipline into AI auditor |
| 2026-08-25T01:58:47Z | [061e4609](https://github.com/diegoenrique1122/genesis-suite/commit/061e4609d48b0f0233e6e5ba25f2237cfbf268ec) | harden AI auditor against truncated responses |
| 2026-08-25T02:11:27Z | [84283d0d](https://github.com/diegoenrique1122/genesis-suite/commit/84283d0dd8bd9fb9765bbc876405f4771e66193b) | make AI auditor concise and structured |
| 2026-08-25T02:19:12Z | [ab28d0f8](https://github.com/diegoenrique1122/genesis-suite/commit/ab28d0f8f71a08f31df6dffb68dcc7a1ab5f607a) | fix Gemini structured output configuration |
| 2026-08-25T02:32:57Z | [d05d5988](https://github.com/diegoenrique1122/genesis-suite/commit/d05d59887dba2baf16c768a7086b9eb1a77f9604) | add canonical coach monitoring panel |
| 2026-08-25T02:41:49Z | [365a5833](https://github.com/diegoenrique1122/genesis-suite/commit/365a5833149c6fbb3e53d2e94c7c3186616a4f98) | integrate canonical coach monitoring panel |
| 2026-08-25T21:00:53Z | [18003644](https://github.com/diegoenrique1122/genesis-suite/commit/18003644c502c3947f0c7adaebb9b621c38d7880) | remove legacy adherence score from coach profile |
| 2026-08-25T21:07:03Z | [4c75cd57](https://github.com/diegoenrique1122/genesis-suite/commit/4c75cd57afa3ca2a556a7035bbefb337ab710aa3) | add canonical coach roster activity rpc |
| 2026-08-25T21:22:13Z | [ede26c49](https://github.com/diegoenrique1122/genesis-suite/commit/ede26c49124b89dd90ad4c04fefcd1caa6a2e079) | connect coach radar to canonical activity |
| 2026-08-25T21:26:58Z | [e66df064](https://github.com/diegoenrique1122/genesis-suite/commit/e66df0649fce2b82ea4e681002bb497bbb0a18e2) | contain anonymous storage writes |
| 2026-08-25T21:35:02Z | [6bb50497](https://github.com/diegoenrique1122/genesis-suite/commit/6bb50497548a9aafd34d2cbdbc4c268115673eae) | prepare private athlete evidence paths |
| 2026-08-26T00:31:36Z | [63c66e93](https://github.com/diegoenrique1122/genesis-suite/commit/63c66e93408b4f4d69a3e03fc845c327dc0d8496) | add private evidence signed url service |
| 2026-08-26T01:18:00Z | [5203094e](https://github.com/diegoenrique1122/genesis-suite/commit/5203094edc626b0840dc7e26f92a952b04af35a3) | use signed urls for athlete progress photos |
| 2026-08-26T01:46:47Z | [a048bce8](https://github.com/diegoenrique1122/genesis-suite/commit/a048bce8e4b65302295700970ba05b3a26e3f022) | store discipline meal evidence by private path |
| 2026-08-26T02:21:18Z | [fa3d990f](https://github.com/diegoenrique1122/genesis-suite/commit/fa3d990fc521b125ed329d7b520aee25faeee7da) | use signed urls for meal evidence |
| 2026-08-26T02:23:39Z | [58b587b7](https://github.com/diegoenrique1122/genesis-suite/commit/58b587b7d1dc22d2cc6a50f41446b3c11ac8fa99) | add canonical public brand assets bucket |
| 2026-08-26T02:27:00Z | [17f7ab7b](https://github.com/diegoenrique1122/genesis-suite/commit/17f7ab7b3bc317b7333d7b0bdb0157acd52c4664) | fix storage policy owner role for brand assets |
| 2026-08-26T02:52:36Z | [7e36c07e](https://github.com/diegoenrique1122/genesis-suite/commit/7e36c07e7539367a3e11cd09db275469afdacb2f) | fix hosted storage brand asset setup |
| 2026-08-26T21:22:52Z | [a16d0746](https://github.com/diegoenrique1122/genesis-suite/commit/a16d074625f9f277273cad1d4b87043f2422b34b) | move branding uploads to canonical storage |
| 2026-08-27T00:08:43Z | [3e0ca86f](https://github.com/diegoenrique1122/genesis-suite/commit/3e0ca86f1b0bd92b09c63a6d9eed438e1262d545) | complete private athlete evidence cutover |
| 2026-08-27T00:11:41Z | [67ec6a50](https://github.com/diegoenrique1122/genesis-suite/commit/67ec6a502db61895f93a831f41a0e3ee393af390) | normalize private cutover migration encoding |
| 2026-08-27T02:07:39Z | [5031b66f](https://github.com/diegoenrique1122/genesis-suite/commit/5031b66f748d992e4c8170ca8f1e830ac5743a2d) | contain and retire legacy storage |
| 2026-08-27T02:33:31Z | [7875cf49](https://github.com/diegoenrique1122/genesis-suite/commit/7875cf4979b8a956592d7f9173ad4b8e1a0f69f8) | harden onboarding authority |
| 2026-08-30T02:12:06Z | [e712fff2](https://github.com/diegoenrique1122/genesis-suite/commit/e712fff20facc1545130057661888485874d30fe) | secure onboarding private evidence paths |
| 2026-08-30T03:20:46Z | [330c0c9f](https://github.com/diegoenrique1122/genesis-suite/commit/330c0c9ff92aeea5c1d144b1e6bf0925fbb523af) | enforce global invite authority and restore migration history |
| 2026-08-31T01:59:14Z | [b5662133](https://github.com/diegoenrique1122/genesis-suite/commit/b5662133e5a6cae4dc70ca92a2155cb87bc466d9) | enforce athlete domain authority |
| 2026-09-01T00:20:38Z | [adb97a94](https://github.com/diegoenrique1122/genesis-suite/commit/adb97a945c980be0e5d52eb760072213ee1373aa) | contain account lifecycle deletion surface |
| 2026-09-01T00:45:53Z | [16741cfe](https://github.com/diegoenrique1122/genesis-suite/commit/16741cfe9311231f82cbd7632d24d71195df8303) | add account lifecycle session preflight |
| 2026-09-01T01:47:04Z | [2f13caa3](https://github.com/diegoenrique1122/genesis-suite/commit/2f13caa3f58a931decaeb657a105d72059576ad7) | implement account lifecycle execution boundary |
| 2026-09-01T23:35:34Z | [5c2c1768](https://github.com/diegoenrique1122/genesis-suite/commit/5c2c1768c71c59d4ffe2e6cf4c84df4d9ef948b8) | route superadmin lifecycle actions through edge boundary |
| 2026-09-02T00:19:07Z | [17e59563](https://github.com/diegoenrique1122/genesis-suite/commit/17e5956365403488f170f8c018e24ca6088e7d63) | fix lifecycle actor claim extraction |
| 2026-09-02T01:27:14Z | [c88dcafe](https://github.com/diegoenrique1122/genesis-suite/commit/c88dcafe56e8812fb3cda234409ef115ab5945b8) | route coach approvals through lifecycle boundary |
| 2026-09-02T01:38:59Z | [01bc4617](https://github.com/diegoenrique1122/genesis-suite/commit/01bc4617d2655e987bad18d34613c4e4192a31e2) | lock account root profile deletion paths |
| 2026-09-02T02:16:19Z | [6f258a26](https://github.com/diegoenrique1122/genesis-suite/commit/6f258a26bb48819edbfd0cf75cfcd47378377d24) | enforce Genesis registration metadata contract |
| 2026-09-02T03:12:06Z | [848dc276](https://github.com/diegoenrique1122/genesis-suite/commit/848dc276a4cdd1198f8e5e0d400c91a9f2e77472) | add durable account deletion ledger |
| 2026-09-02T20:11:42Z | [0f71a097](https://github.com/diegoenrique1122/genesis-suite/commit/0f71a097d359a9e56bff539ebf08897b83a4f672) | add resumable account deletion reconciliation |
| 2026-09-03T01:07:42Z | [a2760b58](https://github.com/diegoenrique1122/genesis-suite/commit/a2760b58d4ab8eeeddeb197b728f70993cf1e458) | retire legacy account lifecycle RPCs |
| 2026-09-03T01:30:43Z | [9b0e9810](https://github.com/diegoenrique1122/genesis-suite/commit/9b0e98105666fca6f57adda0527cb22ce2a4f0d1) | run browser RPCs under caller RLS |
| 2026-09-03T01:49:32Z | [af68fb35](https://github.com/diegoenrique1122/genesis-suite/commit/af68fb356cb0d38f9586fbaad6b50dd9f6090268) | add service-only athlete privilege boundary |
| 2026-09-03T02:17:52Z | [2bd4e6dc](https://github.com/diegoenrique1122/genesis-suite/commit/2bd4e6dce95a75d4e2b02c0537aea7714625f623) | add authenticated athlete privilege boundary |
| 2026-09-03T20:17:52Z | [7d641cbe](https://github.com/diegoenrique1122/genesis-suite/commit/7d641cbedd60fd78ddb9ad0d637e33e536865ef5) | refactor(security): route athlete operations through edge boundary |
| 2026-09-03T20:40:55Z | [13433ba2](https://github.com/diegoenrique1122/genesis-suite/commit/13433ba20cf00a31f0356ca3c2a1d09c65485999) | fix(lint): remove unused React import |
| 2026-09-03T21:00:00Z | [d2a73c62](https://github.com/diegoenrique1122/genesis-suite/commit/d2a73c62b21018049cfd48abc40483eb0bf9a4b0) | chore(tooling): pin Supabase CLI |
| 2026-09-06T01:33:35Z | [9a7a7ebc](https://github.com/diegoenrique1122/genesis-suite/commit/9a7a7ebccf9541ce89ed44d5883b91c947e300c1) | fix(security): revoke legacy athlete RPC access |
| 2026-09-06T14:01:31Z | [72fae65d](https://github.com/diegoenrique1122/genesis-suite/commit/72fae65d7257ca46538e765e337a37372eedfd2e) | feat(onboarding): persist resumable athlete drafts |
| 2026-09-06T15:39:51Z | [870fdbec](https://github.com/diegoenrique1122/genesis-suite/commit/870fdbec4cea68c027bd64aa61c5f3f7c7703fae) | feat(c3b14): add coach-controlled program activation |
| 2026-09-06T23:46:19Z | [9c888533](https://github.com/diegoenrique1122/genesis-suite/commit/9c8885330e06f2b877e613734b080c0ef7bcd4d2) | feat(c3b14): show dynamic athlete program status |
| 2026-09-07T00:17:00Z | [b4bcbc2d](https://github.com/diegoenrique1122/genesis-suite/commit/b4bcbc2d1e8dc018ac05e364250da8540b0aa445) | feat(c3b14): add locale and unit preferences |
| 2026-09-07T00:23:07Z | [48b0074c](https://github.com/diegoenrique1122/genesis-suite/commit/48b0074c991f531829985210d2cf5db53e5769ee) | feat(c3b14): add canonical measurement converters |
| 2026-09-07T00:23:15Z | [a62a8f6f](https://github.com/diegoenrique1122/genesis-suite/commit/a62a8f6f660350c3eeadc2fa0dc52c4057a5d365) | feat(c3b14): support athlete unit preferences |
| 2026-09-07T00:24:47Z | [1c6c6a85](https://github.com/diegoenrique1122/genesis-suite/commit/1c6c6a8572f65998815a90a16236367310de7d3f) | fix(c3b14): restore complete athlete onboarding component |
| 2026-09-07T00:25:09Z | [c82def81](https://github.com/diegoenrique1122/genesis-suite/commit/c82def813696f7ae4d2daa8048c1b418f0e6722d) | revert(c3b14): remove unvalidated measurement module |
| 2026-09-07T00:28:13Z | [6eb1ebb9](https://github.com/diegoenrique1122/genesis-suite/commit/6eb1ebb9d654af5bf5d0c74263e833d1c94fd4fe) | feat(c3b14): add verified measurement conversions |
| 2026-09-07T00:55:09Z | [2f8e895f](https://github.com/diegoenrique1122/genesis-suite/commit/2f8e895f9c1854bd0e3f532723150a68234826a1) | feat(c3b14): support athlete metric and imperial onboarding |
| 2026-09-07T00:58:10Z | [8b6f311e](https://github.com/diegoenrique1122/genesis-suite/commit/8b6f311e79cd68f7dfd87c4e6f244c0b262313ab) | feat(c3b14): add coach operational preferences |
| 2026-09-07T01:02:34Z | [01f592e1](https://github.com/diegoenrique1122/genesis-suite/commit/01f592e12dcb70716b1638d5b0eb12fa8c43c2b8) | feat(c3b14): display athlete measures in coach units |
| 2026-09-08T00:47:46Z | [ae6ba37f](https://github.com/diegoenrique1122/genesis-suite/commit/ae6ba37fe1be022bd3a88cf7d2eddb4303017b6c) | feat(c3b14): add bilingual public entry foundation |
| 2026-09-08T01:16:30Z | [c912c76d](https://github.com/diegoenrique1122/genesis-suite/commit/c912c76db8ad42732a1636c660708c73a3849c19) | fix(c3b14): improve language selector touch targets |
| 2026-09-08T01:30:01Z | [061575c0](https://github.com/diegoenrique1122/genesis-suite/commit/061575c0dfcd91575ca39e5f1f137dad66798459) | feat(c3b14): add athlete language and unit preferences |
| 2026-09-08T02:08:00Z | [6bcc66a7](https://github.com/diegoenrique1122/genesis-suite/commit/6bcc66a747ec647feb26c9076a7935772a7aa93c) | feat(c3b14): localize athlete portal and access screens |
| 2026-09-08T02:21:45Z | [fb5596d5](https://github.com/diegoenrique1122/genesis-suite/commit/fb5596d51b3238f0720d9c575ad8729a0fbd2471) | feat(c3b14): localize chat interface |
| 2026-09-08T02:32:17Z | [c43a94c4](https://github.com/diegoenrique1122/genesis-suite/commit/c43a94c4cac6fe8b21386a480ac4389e328a4129) | feat(c3b14): add super admin locale selector |
| 2026-09-08T02:32:25Z | [bd883c6c](https://github.com/diegoenrique1122/genesis-suite/commit/bd883c6ccde122f8b1477e2e8ef033e4c52317c0) | feat(c3b14): add coach locale selector |
| 2026-09-08T02:32:33Z | [8020e29f](https://github.com/diegoenrique1122/genesis-suite/commit/8020e29fdc0ae92fab96dd62ae09cd3ff58ec193) | fix(c3b14): persist coach locale in active context |
| 2026-09-08T02:36:51Z | [40b2d6f5](https://github.com/diegoenrique1122/genesis-suite/commit/40b2d6f56bd1e4532f523225bb0999e23d6810e0) | fix(c3b14): add context-aware locale toggle sizing |
| 2026-09-08T02:37:50Z | [8c912bcf](https://github.com/diegoenrique1122/genesis-suite/commit/8c912bcfcdf87c3fc9265f7f0c3792e698ca52a1) | fix(c3b14): compact super admin locale control |
| 2026-09-08T02:37:57Z | [93d5c140](https://github.com/diegoenrique1122/genesis-suite/commit/93d5c14084ad50ad1014de81779bb6a9beaa74ea) | fix(c3b14): compact coach locale control |
| 2026-09-08T02:39:19Z | [af5187d2](https://github.com/diegoenrique1122/genesis-suite/commit/af5187d201d31ea78a94e3d6575a467b69a9cc21) | fix(c3b14): align locale button hit area with visual size |
| 2026-09-08T02:47:11Z | [ab4e288b](https://github.com/diegoenrique1122/genesis-suite/commit/ab4e288bb247595fdc72639cf7f2bb5edf58a3f5) | feat(c3b14): localize coach dashboard interface |
| 2026-09-08T02:50:00Z | [eeb7800a](https://github.com/diegoenrique1122/genesis-suite/commit/eeb7800abbddd89cd57224b4cec62ca75a835363) | feat(c3b14): localize super admin dashboard interface |
| 2026-09-08T02:50:45Z | [a36b1166](https://github.com/diegoenrique1122/genesis-suite/commit/a36b11661bd02f0e135324e429810b47ba9731c7) | fix(c3b14): complete coach dashboard translations |
| 2026-09-08T02:51:02Z | [20308b00](https://github.com/diegoenrique1122/genesis-suite/commit/20308b003ceb11443b3d21272865d80ad4505257) | fix(c3b14): complete super admin dashboard translations |
| 2026-09-08T02:51:47Z | [23c59661](https://github.com/diegoenrique1122/genesis-suite/commit/23c59661a5aaaa51bf5456ebc46db8c2351a9050) | fix(c3b14): translate super admin elite code label |
| 2026-09-08T03:00:25Z | [becfaae6](https://github.com/diegoenrique1122/genesis-suite/commit/becfaae60f23ceebec1e96f3c3d7ca4feeb53698) | fix(c3b14): integrate athlete preferences with coach theme |
| 2026-09-08T03:29:27Z | [7fe3f00b](https://github.com/diegoenrique1122/genesis-suite/commit/7fe3f00b03ec7913fb61abf2e1342487ae883809) | fix(c3b14): unify coach branding theme contract |
| 2026-09-08T03:29:34Z | [643ffe92](https://github.com/diegoenrique1122/genesis-suite/commit/643ffe92a8f0ffc2bf794ad896c44bb6a2a338bc) | fix(c3b14): apply coach theme to command center |
| 2026-09-08T03:29:39Z | [8ad69261](https://github.com/diegoenrique1122/genesis-suite/commit/8ad692613fa846db2f3aa1e125c81dbcd910fcbe) | fix(c3b14): inherit coach theme in athlete portal |
| 2026-09-08T03:30:47Z | [b349bb41](https://github.com/diegoenrique1122/genesis-suite/commit/b349bb416ff2430d8c038a3b12b29810cedbc3ee) | fix(c3b14): localize coach settings and separate communication saves |
| 2026-09-08T03:31:38Z | [a51fbc29](https://github.com/diegoenrique1122/genesis-suite/commit/a51fbc299290e9b739ea6f2d8446372595be209f) | fix(c3b14): style themed surfaces consistently |
| 2026-09-08T03:31:45Z | [b24bada2](https://github.com/diegoenrique1122/genesis-suite/commit/b24bada25ef028e8ba732ddf8fab4c90de30a783) | fix(c3b14): correct localized coach settings rendering |
| 2026-09-08T03:32:33Z | [5715a861](https://github.com/diegoenrique1122/genesis-suite/commit/5715a861f285eded25993b9e9832eb2c2337ff1b) | fix(c3b14): extend theme to dashboard navigation |
| 2026-09-08T03:32:40Z | [99a6a331](https://github.com/diegoenrique1122/genesis-suite/commit/99a6a331a0820b45fa41a14c117929e77b7798bc) | fix(c3b14): extend theme to dashboard navigation |
| 2026-09-08T03:46:43Z | [be0ec6ef](https://github.com/diegoenrique1122/genesis-suite/commit/be0ec6efd3d22a0bb5f26bcf531addb1be4da8b5) | fix(c3b14): surface coach brand in athlete header |
| 2026-09-08T03:51:59Z | [a0826b82](https://github.com/diegoenrique1122/genesis-suite/commit/a0826b821b8f324b66ada994363232506a16615a) | feat(c3b14): prioritize coach roster by athlete count |
| 2026-09-08T03:56:06Z | [d431ca99](https://github.com/diegoenrique1122/genesis-suite/commit/d431ca99cdd3a4df168dc02ed707f6efcbf5336d) | feat(c3b14): clarify super admin operations dashboard |
| 2026-09-08T03:58:31Z | [7586763e](https://github.com/diegoenrique1122/genesis-suite/commit/7586763ee3e4551507f3409766078acbb26d5ce3) | feat(c3b14): establish Genesis visual system tokens |
| 2026-09-08T03:58:56Z | [9fa27604](https://github.com/diegoenrique1122/genesis-suite/commit/9fa27604d05f5b7c3bb3b7874f69cb1e05acffe8) | feat(c3b14): apply shared visual system to core dashboards |
| 2026-09-08T03:59:04Z | [c60a3887](https://github.com/diegoenrique1122/genesis-suite/commit/c60a388737a59adc43eedde77cc84ebbc61b3869) | feat(c3b14): apply shared visual system to core dashboards |
| 2026-09-08T03:59:10Z | [61515922](https://github.com/diegoenrique1122/genesis-suite/commit/61515922c639bf5baeb58ca36bd83f930784a85c) | feat(c3b14): apply shared visual system to core dashboards |
| 2026-09-08T04:04:37Z | [9adc8936](https://github.com/diegoenrique1122/genesis-suite/commit/9adc89367b1eedeaabdcf7c7671908ea701b9bdb) | feat(c3b14): add operational analytics to super admin |
| 2026-09-08T04:08:07Z | [9ff3764f](https://github.com/diegoenrique1122/genesis-suite/commit/9ff3764fa997a5f87bedf016393812e20c648d0c) | feat(admin): add expandable coach directory details |
| 2026-09-08T04:10:24Z | [90e84dbc](https://github.com/diegoenrique1122/genesis-suite/commit/90e84dbc7c274b5426e4529ba4ddd4fe47db7fa9) | fix(admin): correct coach detail row JSX |
| 2026-09-08T04:16:56Z | [6adbd9ef](https://github.com/diegoenrique1122/genesis-suite/commit/6adbd9ef30eccfd2037689396c37864050d8dfdd) | feat(coach): clarify roster operational overview |
| 2026-09-08T04:31:30Z | [6fe6936c](https://github.com/diegoenrique1122/genesis-suite/commit/6fe6936c04fb3b4d0a465598be576c321b258c8c) | feat(notifications): add reusable in-app notification center |
| 2026-09-08T04:32:12Z | [a7fda5a8](https://github.com/diegoenrique1122/genesis-suite/commit/a7fda5a8eb644e131ddc7d65ddfc82b2c80a5de9) | feat(admin): add notification center to command header |
| 2026-09-08T04:33:07Z | [4d78b830](https://github.com/diegoenrique1122/genesis-suite/commit/4d78b830e11b015f8af151868522f2961986d0fb) | fix(admin): keep notification center outside tab overflow |
| 2026-09-08T04:40:29Z | [b5f4d5cc](https://github.com/diegoenrique1122/genesis-suite/commit/b5f4d5cc7581624c6fc1721bf2202e4a10fdcfe6) | fix(notifications): redact observed activity details |
| 2026-09-08T04:43:16Z | [2677777e](https://github.com/diegoenrique1122/genesis-suite/commit/2677777e829f6cf096f4da3b0c741a81738d56ae) | fix(notifications): correct observed activity redaction |
| 2026-09-08T04:48:16Z | [c8dc3cc6](https://github.com/diegoenrique1122/genesis-suite/commit/c8dc3cc6f92c7258ec7a0edae65e1b256c76387b) | feat(notifications): alert super admins on key events |
| 2026-09-08T05:04:50Z | [617e26ac](https://github.com/diegoenrique1122/genesis-suite/commit/617e26ac2b54e7b5b6f090b350f4254ab18d77e2) | feat(notifications): localize and manage admin inbox |
| 2026-09-08T19:20:46Z | [255a5e05](https://github.com/diegoenrique1122/genesis-suite/commit/255a5e051f76cdf73f95f8f0b5b7727d41ff2b67) | feat(notifications): subscribe inboxes to realtime |
| 2026-09-08T19:20:53Z | [79f40f6e](https://github.com/diegoenrique1122/genesis-suite/commit/79f40f6e01fc95ddf9f35de8859a8b5ebf808967) | feat(notifications): add coach inbox access |
| 2026-09-08T19:20:59Z | [d9f74f25](https://github.com/diegoenrique1122/genesis-suite/commit/d9f74f25fa315e8811cf8762074d2a7ffceb12c4) | feat(notifications): add athlete inbox access |
| 2026-09-08T19:34:55Z | [ca858a70](https://github.com/diegoenrique1122/genesis-suite/commit/ca858a708a230a29bd4f3fa007ed222c765c04ce) | feat(notifications): make inbox events actionable |
| 2026-09-08T19:35:04Z | [18dc6a2a](https://github.com/diegoenrique1122/genesis-suite/commit/18dc6a2a446ad71824716669e835026d7e361729) | feat(admin): refresh request queue from alerts |
| 2026-09-08T19:42:49Z | [b6642880](https://github.com/diegoenrique1122/genesis-suite/commit/b664288010c03e4d81752fd817a29eed165b0379) | fix(notifications): normalize coach inbox text encoding |
| 2026-09-08T19:44:15Z | [02171b85](https://github.com/diegoenrique1122/genesis-suite/commit/02171b856dc06610743ecd4607c1eec67251c8ca) | fix(notifications): avoid dashboard reload when alerts are read |
| 2026-09-08T23:06:19Z | [2085113e](https://github.com/diegoenrique1122/genesis-suite/commit/2085113e6a61a2f8cd8164314e71ebced53aeade) | feat(notifications): add safe action references |
| 2026-09-08T23:09:39Z | [a111a362](https://github.com/diegoenrique1122/genesis-suite/commit/a111a3622227d0050786d1b7b57de8f1c08219ba) | feat(notifications): load safe action references |
| 2026-09-08T23:10:57Z | [639c329b](https://github.com/diegoenrique1122/genesis-suite/commit/639c329b41567706260689ad6132ec64d5948961) | feat(notifications): focus exact admin request alerts |
| 2026-09-09T01:37:45Z | [63cb73b5](https://github.com/diegoenrique1122/genesis-suite/commit/63cb73b56dd1eca002aa72d32816baae3ff84d92) | feat(notifications): open exact athlete alerts |
| 2026-09-16T23:56:54Z | [a8058713](https://github.com/diegoenrique1122/genesis-suite/commit/a8058713869a62d9999ad07db6d2daf1128d6afa) | feat(push): secure subscription authority |
| 2026-09-17T03:05:10Z | [f7e3ed8e](https://github.com/diegoenrique1122/genesis-suite/commit/f7e3ed8e208164a1aa041fee573a297b4f03ef9b) | feat(push): complete browser subscription client |
| 2026-09-23T21:18:12Z | [e5167dea](https://github.com/diegoenrique1122/genesis-suite/commit/e5167dea9e449388850a04ecdcc7b89606c7b98b) | fix(notifications): repair inbox text encoding |
| 2026-09-23T21:41:29Z | [68cd7d90](https://github.com/diegoenrique1122/genesis-suite/commit/68cd7d90d3b5d05b1f4e57759874ab8b2fafee57) | feat(push): add durable delivery ledger |
| 2026-09-23T22:09:50Z | [9ca7d2e4](https://github.com/diegoenrique1122/genesis-suite/commit/9ca7d2e499cfe2bcf6df5c3ee7b6cb3fd36e18e7) | feat(push): add sender delivery authority |
| 2026-09-23T22:30:33Z | [c3b90173](https://github.com/diegoenrique1122/genesis-suite/commit/c3b9017372ce81d10ed2fbb854b6b745adeaf834) | feat(push): add secure delivery function skeleton |
| 2026-09-23T22:49:36Z | [6e418ad7](https://github.com/diegoenrique1122/genesis-suite/commit/6e418ad741c295bc27ab925770cb710d1e239b95) | fix(push): fence stale delivery settlements |
| 2026-09-23T23:03:49Z | [6c084934](https://github.com/diegoenrique1122/genesis-suite/commit/6c08493403e90d6b55f7bafb6108348fa1d05405) | feat(push): wire vapid and fenced delivery rpc contracts |
| 2026-09-24T02:25:16Z | [1d26f391](https://github.com/diegoenrique1122/genesis-suite/commit/1d26f391e3c4078b21152211458e46b7869d0238) | feat(push): arm secure delivery sender |
| 2026-09-26T04:02:20Z | [6639bab5](https://github.com/diegoenrique1122/genesis-suite/commit/6639bab5a0601ce3d197fc03f9979c107c73560e) | docs(product): define beta reduction contract |
| 2026-09-26T04:11:12Z | [7b58f33e](https://github.com/diegoenrique1122/genesis-suite/commit/7b58f33e90122a7a4fbf024c9e090e027b16d2e4) | feat(ui): add shared visual foundation |
| 2026-10-06T02:11:05Z | [f58dda03](https://github.com/diegoenrique1122/genesis-suite/commit/f58dda03c6014c4ebfe0b86d339437f079a3f84e) | feat(ui): add athlete portal pilot |
| 2026-10-06T02:27:08Z | [7d8e0fe0](https://github.com/diegoenrique1122/genesis-suite/commit/7d8e0fe0d70d85c3b25a69fbac9694735d204cef) | fix(ui): repair coach dashboard lifecycle |
| 2026-10-06T02:43:05Z | [0e3ba5ed](https://github.com/diegoenrique1122/genesis-suite/commit/0e3ba5ed11d13bfd6ec85ef8486d13e1a14f34c6) | feat(ui): migrate coach portal shell and metrics |
| 2026-10-06T03:01:36Z | [7f0f163e](https://github.com/diegoenrique1122/genesis-suite/commit/7f0f163e31cae49330dff89c59782e823bdd3b6b) | feat(ui): migrate coach roster surfaces |
| 2026-10-07T00:41:20Z | [ef375948](https://github.com/diegoenrique1122/genesis-suite/commit/ef375948afe2e5f7b502379de89dc74324d2fec1) | feat(ui): migrate coach personal apps |
| 2026-10-07T01:31:22Z | [598950fa](https://github.com/diegoenrique1122/genesis-suite/commit/598950fa75ee043f098cb27015740037e9c41f0f) | feat(ui): migrate coach acquisition modal |
| 2026-10-07T01:47:21Z | [50a42d60](https://github.com/diegoenrique1122/genesis-suite/commit/50a42d6080e21b7b4a1cd8c604f927d454cf8963) | fix(trainer): repair trainer pro lifecycle |
| 2026-10-07T02:53:17Z | [094e7530](https://github.com/diegoenrique1122/genesis-suite/commit/094e75301e93a0e1fec549027db4327ac3230db4) | add server-authoritative training execution contract |
| 2026-10-08T02:10:47Z | [e95f36b5](https://github.com/diegoenrique1122/genesis-suite/commit/e95f36b5f9b244b0608a80ddc815f2a00b161448) | feat(trainer): connect training completion rpc |
| 2026-10-08T15:33:02Z | [c375db00](https://github.com/diegoenrique1122/genesis-suite/commit/c375db00804b46e3d3ef906926638bc4917fb00c) | refactor(programs): use canonical athlete program authority |
| 2026-10-08T16:25:15Z | [df848c10](https://github.com/diegoenrique1122/genesis-suite/commit/df848c100f9ae9db4e1d97d3118f2156c60ba515) | refactor(trainer): centralize canonical training engine |
| 2026-10-08T17:29:12Z | [d96eb031](https://github.com/diegoenrique1122/genesis-suite/commit/d96eb031e6cc11c45e1eb963b0973fcd10a4fca2) | feat(trainer): persist workout performance contract |
| 2026-10-08T20:31:41Z | [3162c4f9](https://github.com/diegoenrique1122/genesis-suite/commit/3162c4f99ccb134de035c9c6fe2570fc14286af2) | feat(trainer): send workout performance payload |
| 2026-10-08T20:36:44Z | [fe3a192b](https://github.com/diegoenrique1122/genesis-suite/commit/fe3a192b5ebd1cf45d2c26626d1a6f3bc70f1b41) | feat(trainer): add per-set workout execution |
| 2026-10-14T01:47:37Z | [92920276](https://github.com/diegoenrique1122/genesis-suite/commit/92920276e6d62f4e36cd5c06974ad0d7bd1711be) | refactor(trainer): extract testable workout performance model |
| 2026-10-17T02:02:57Z | [73b9db82](https://github.com/diegoenrique1122/genesis-suite/commit/73b9db823895ff2cee278bfec21e1389974f1b30) | feat(trainer): add read-only historical progression |
| 2026-10-24T20:34:56Z | [ee2eb0d5](https://github.com/diegoenrique1122/genesis-suite/commit/ee2eb0d53232ae8b1aa9515012f565b0bb83c5b5) | docs(beta): record expanded beta source inventory |
| 2026-10-24T23:28:42Z | [9b3673c6](https://github.com/diegoenrique1122/genesis-suite/commit/9b3673c64b5fe8b507d778f8ec9123f635e2aa2b) | docs(beta): record remote schema audit and preservation baseline |
| 2026-10-25T00:19:37Z | [c36e45e1](https://github.com/diegoenrique1122/genesis-suite/commit/c36e45e122cf9047e79c19c4ca562cb7bf01280a) | feat(nutrition): add versioned domain foundation |
| 2026-10-25T00:27:12Z | [95e554d1](https://github.com/diegoenrique1122/genesis-suite/commit/95e554d1b9fa6ee9a6e2890e4e19a612e0b02105) | docs(nutrition): close remote foundation audit |
| 2026-10-30T21:16:18Z | [28fc3d30](https://github.com/diegoenrique1122/genesis-suite/commit/28fc3d307a83460e9a60010afb95361be4ebaddd) | feat(nutrition): add authorized authoring and review operations |
| 2026-10-30T21:20:17Z | [dbb48e1a](https://github.com/diegoenrique1122/genesis-suite/commit/dbb48e1a00a1cd1d618bfb0dfd10d3a1942f5913) | docs(nutrition): close remote authoring installation audit |
| 2026-10-31T00:22:06Z | [bd4f9175](https://github.com/diegoenrique1122/genesis-suite/commit/bd4f9175b64b2c611811239e79a44f8bb258d56d) | feat(nutrition): add authorized version selection and effective reads |
| 2026-10-31T00:27:36Z | [73695e99](https://github.com/diegoenrique1122/genesis-suite/commit/73695e9953bcb59c6925bdce890878d792002bce) | docs(nutrition): close remote selection audit |
| 2026-10-31T01:29:12Z | [2d3a3281](https://github.com/diegoenrique1122/genesis-suite/commit/2d3a328156f9de8d08463b7661d010a3a5cc7ac1) | feat(nutrition): connect El Arquitecto to effective plan reads |
| 2026-10-31T01:30:28Z | [c9ffe43e](https://github.com/diegoenrique1122/genesis-suite/commit/c9ffe43eb7298a42df4fdf4ef4b8f94f7b048640) | docs(nutrition): record A2.4 Arquitecto read integration checkpoint |
| 2026-10-31T01:45:13Z | [29665dc2](https://github.com/diegoenrique1122/genesis-suite/commit/29665dc205392b9d949ba748bbdcac53b6d378d4) | docs(roadmap): add athlete memory vault and release progress gates |
| 2026-10-31T02:06:05Z | [d82bc2b9](https://github.com/diegoenrique1122/genesis-suite/commit/d82bc2b992baacc63d64aa2624a4d429bf3398a6) | docs(roadmap): define meal photo expiry and baseline progress sets |
| 2026-10-31T02:11:57Z | [61037e64](https://github.com/diegoenrique1122/genesis-suite/commit/61037e6441921b101ada6dc83a3de860df023e60) | docs(roadmap): record four-hour work window and remaining effort |

## Anexo B — Migraciones versionadas

Inventario del árbol revisado; no implica una nueva comprobación de instalación.

- `supabase/migrations/20260823170559_genesis_core_integrity_001.sql`
- `supabase/migrations/20260823172708_genesis_security_foundations_002a.sql`
- `supabase/migrations/20260823175742_genesis_authority_guards_002b1.sql`
- `supabase/migrations/20260823182559_genesis_secure_signup_002b2a.sql`
- `supabase/migrations/20260823204341_genesis_authority_users_master_002b2b1.sql`
- `supabase/migrations/20260823204514_genesis_profile_rls_002b2b2.sql`
- `supabase/migrations/20260823204818_genesis_operational_rls_002b2b3.sql`
- `supabase/migrations/20260823204957_genesis_referral_visibility_002b2b4.sql`
- `supabase/migrations/20260824200924_genesis_chat_realtime_security_002b3a.sql`
- `supabase/migrations/20260824203700_genesis_chat_broadcast_realtime_002b3b.sql`
- `supabase/migrations/20260824210000_genesis_telemetry_schedules_rls_002b4a.sql`
- `supabase/migrations/20260824211500_genesis_metrics_policy_cleanup_002b4a1.sql`
- `supabase/migrations/20260824214500_genesis_daily_discipline_pipeline_002b4b1.sql`
- `supabase/migrations/20260824215500_genesis_daily_discipline_conflict_fix_002b4b1a.sql`
- `supabase/migrations/20260824223000_genesis_badges_authority_002b4b2a.sql`
- `supabase/migrations/20260824224500_genesis_discipline_local_day_002b4b1b.sql`
- `supabase/migrations/20260825210000_genesis_coach_roster_activity_002b4b2.sql`
- `supabase/migrations/20260825214500_genesis_storage_emergency_write_containment_002b5a.sql`
- `supabase/migrations/20260825221500_genesis_storage_private_evidence_prep_002b5a2a.sql`
- `supabase/migrations/20260825223000_genesis_discipline_private_meal_paths_002b5a2b2a.sql`
- `supabase/migrations/20260825233500_genesis_public_brand_assets_002b5a2c1.sql`
- `supabase/migrations/20260826210000_genesis_athlete_evidence_private_cutover_002b5a2d.sql`
- `supabase/migrations/20260827003000_genesis_legacy_storage_private_containment_002b5a2e1.sql`
- `supabase/migrations/20260827022000_genesis_onboarding_authority_guard_002b6a2a.sql`
- `supabase/migrations/20260829205000_genesis_onboarding_private_paths_002b6a2b.sql`
- `supabase/migrations/20260829221500_genesis_global_invite_namespace_002b6a2c.sql`
- `supabase/migrations/20260830203000_genesis_athlete_domain_authority_002b6b.sql`
- `supabase/migrations/20260831234531_genesis_account_lifecycle_containment_002b6c.sql`
- `supabase/migrations/20260901003233_genesis_account_lifecycle_preflight_002b6c6a.sql`
- `supabase/migrations/20260901011052_genesis_account_lifecycle_execution_002b6c6b.sql`
- `supabase/migrations/20260902005008_genesis_account_lifecycle_approval_boundary_002b6c1.sql`
- `supabase/migrations/20260902013155_genesis_account_root_deletion_lockdown_002b6c1b.sql`
- `supabase/migrations/20260902014745_genesis_auth_registration_contract_002b6c1c.sql`
- `supabase/migrations/20260902023622_genesis_account_lifecycle_delete_ledger_002b6c1f.sql`
- `supabase/migrations/20260902191900_genesis_account_lifecycle_reconciliation_002b6c2a.sql`
- `supabase/migrations/20260903001728_genesis_account_lifecycle_retire_legacy_rpcs_002b6c2c.sql`
- `supabase/migrations/20260903012045_genesis_security_invoker_rpc_remediation_002b6c3a.sql`
- `supabase/migrations/20260903013703_genesis_athlete_privileged_rpc_boundary_002b6c3b1.sql`
- `supabase/migrations/20260906012702_genesis_revoke_legacy_athlete_rpc_execute.sql`
- `supabase/migrations/20260906132722_genesis_athlete_onboarding_draft_persistence.sql`
- `supabase/migrations/20260906170000_genesis_program_contract_002b6d.sql`
- `supabase/migrations/20260907001202_genesis_user_preferences_i18n_units.sql`
- `supabase/migrations/20260908044351_genesis_super_admin_notification_events_002b6d.sql`
- `supabase/migrations/20260908225715_genesis_notification_action_targets_002b6d.sql`
- `supabase/migrations/20260915000857_genesis_push_subscription_authority_002b6e.sql`
- `supabase/migrations/20260917010658_genesis_push_subscription_coalesce_fix_002b6e1.sql`
- `supabase/migrations/20260923212531_genesis_push_delivery_ledger_002b6f.sql`
- `supabase/migrations/20260923214952_genesis_push_sender_authority_002b6f1.sql`
- `supabase/migrations/20260923224230_genesis_push_sender_settlement_fencing_002b6f2.sql`
- `supabase/migrations/20261007015633_genesis_training_execution_contract.sql`
- `supabase/migrations/20261007025028_genesis_training_execution_coalesce_lint_fix.sql`
- `supabase/migrations/20261008163601_genesis_training_performance_contract_b32.sql`
- `supabase/migrations/20261024234025_genesis_nutrition_domain_a21.sql`
- `supabase/migrations/20261030211351_genesis_nutrition_authoring_a22.sql`
- `supabase/migrations/20261031000001_genesis_nutrition_selection_a23.sql`


## Checkpoint adicional — E1 Coach Settings, 31 octubre 2026

Continuación sobre desarrollo c1c383f y candidata publicada beta@81f4288; no hay
reinicio de memoria ni cambio de línea base histórica. El despliegue de revisión
en https://beta--genesis-os-pro.netlify.app/ ya está verificado.

CoachSettings reacondicionado en las seis secciones existentes, estados reales
de carga/error/reintento, marca Elite bloqueada correctamente en planes menores,
preferencias/marca con retorno de fila confirmado, copia de enlace comprobada.
El selector de comunicaciones no tenía efecto en Chat y se retira; datos y
mensajería existente se conservan. El registro no consume ref: compartir registro
ya no simula atribución de referidos. Se conserva la red histórica.

Validado en navegador con datos ficticios y en contratos locales; autenticación,
RLS y persistencia remota no se dan por aprobadas. La matriz sigue EN_REVISION en
filas afectadas. Ver docs/GENESIS_BETA_E1_COACH_SETTINGS.md para pruebas y siguiente
paso. Women’s/Disciplina, seis análisis, siete perfiles y no-R2 siguen vigentes.



## Actualización vigente — mapa maestro 12 noviembre 2026

Consultar [GENESIS_MASTER_ROADMAP_2026_11.md](GENESIS_MASTER_ROADMAP_2026_11.md). Sustituye las decisiones previas sobre inmersión y retención, conserva los cierres históricos y detalla el conflicto pendiente sobre las fotos iniciales antes de cualquier purga. Su adopción es documental; no supone implementación.

## Línea base F0.4 (31 oct 2026)

Medida en la rama audit/f1 (sobre beta@051217b), una ejecución por comando:

- Lint completo (`npm run lint`): falla con 48 errores y 12 avisos, todos
  heredados. Duración no medida con precisión (~79 s como máximo).
- Pruebas (`npm run test`): pasan, 1,9 s.
- Build (`npm run build`): pasa, 17,7 s (aviso de bundle grande preexistente).

Decisión: `npm run verify` encadena `lint:changed`, `test` y `build`. El lint
de verify revisa solo los archivos .js/.jsx/.mjs que cambian respecto a
origin/beta (scripts/lint-changed.mjs); `npm run lint` queda para el lint
completo. La deuda heredada no se corrige aquí: se limpia dentro de la fase que
reconstruya cada pantalla. Los .mjs solo se comprueban en sintaxis, porque
eslint.config.js aplica reglas únicamente a .js y .jsx.

## Checkpoint F5.2 — Nutrición A2.5 autenticada (12 nov 2026)

Estado: implementado y validado en local; aceptación para beta pendiente. La
tarea F5.2 no se da por cerrada.

- Rama y commit: `audit/f5-2-a25`, commit `77b62c5` (sale de `audit/f1`). Sin
  push, sin merge, sin cambios al remoto ni al laboratorio histórico.
- Evidencia: última corrida 108 PASS / 0 FAIL con Auth y API locales reales
  (7 actores ficticios, contraseñas efímeras en memoria). `npm run verify`
  sale con código 0. Informe por corrida en `.lab/a25/` (fuera de Git).
- Cobertura: alta y sesiones, autoría, envío y revisión por actores distintos,
  selección con revisión optimista, lectura efectiva por rol y tipo de día,
  RLS y escrituras directas rechazadas, estados de programa y de versión, y
  concurrencia (C1 guardados, C2 selecciones, C3 guardar contra enviar, C4
  doble revisión). Las tablas heredadas conservan el mismo hash.
- Dos fallas intermedias (corrida 2: 98 PASS, 2 FAIL): A06 y RLS01.sa
  contaban filas de toda la base en vez de las de la ejecución. Eran defectos
  de la suite, no del contrato A2.x. Se acotaron al plan de la corrida y la
  corrida 3 dio 108/108. Una corrida anterior abortó en los fixtures
  (`is_onboarded=true` exige perfil canónico completo) y se corrigió con el
  valor por defecto.
- Método de concurrencia: una sesión de control retiene `FOR UPDATE` sobre la
  fila del programa; se lanzan dos RPC de sesiones distintas y se espera, en
  `pg_stat_activity`, a ver dos backends distintos bloqueados (cadena hasta la
  sesión de control) antes de liberar. Resultado: un ganador y un perdedor con
  el error esperado, y estado final coherente. Límite: el solapamiento está
  comprobado en el primer bloqueo (fila del programa), no en todos los puntos
  internos de la función.
- Entorno `genesis-a25`: stack independiente (proyecto `genesis-a25`, puertos
  54420–54429, volumen propio). Esquema copiado solo como estructura desde el
  laboratorio histórico, sin equivalencia remota certificada (ese laboratorio
  no tiene registro de migraciones). Se instalaron únicamente A2.1–A2.3. El
  trigger de alta en `auth.users` no existe en ese esquema: las cuentas Auth se
  crean por la API admin y los perfiles y programas por `fixtures.sql`. Los
  fixtures se acumulan entre corridas (no se borran). Laboratorio detenido con
  `npm run lab:a25:down`; el volumen se conserva. No se limpió ningún volumen.
- Hallazgos de contrato: (1) autor = revisor está permitido (A17): decisión de
  producto pendiente; separarlos exigiría decisión y migración. (2) `VERSION_EXPIRED`
  no se alcanza solo por API: se preparó con SQL como `postgres` (caso ST06b).
- Pendientes de laboratorio: `lab:a25:up` desde cero no está validado como
  script (la carga inicial se hizo a mano con los mismos comandos; solo se
  ejecutó en modo idempotente). Los scripts históricos `lab:up` y `lab:down`
  (commit `d6034b3`) siguen incompletos: `lab:up` solo comprueba Docker y
  `lab:down` pararía el laboratorio histórico. Retirar o rehacer.
- Seguridad: revisado que el código versionado, los informes y los registros
  locales no contienen claves ni contraseñas. El CLI imprimió una vez las
  claves de demostración del stack local nuevo al arrancar; no se guardaron.
- Próximo paso exacto: revisar la implementación y las pruebas de A2.5
  (`tools/local-lab/a25/`); después continuar con la autoría de nutrición en la
  interfaz y el cutover controlado, según las dependencias confirmadas.

## Revisión F5.2 — correcciones tras la revisión del ZIP (13 nov 2026)

Estado: implementado y validado en local; aceptación para beta pendiente. F5.2 no
se da por cerrada. Rama `audit/f5-2-a25`, a partir del checkpoint `08fa98c`.

Resultados: `genesis-a25` (volumen existente) 161 PASS / 0 FAIL, corrida 8208f2.
Laboratorio de sondeo creado desde cero (`genesis-a25-probe`) 161 PASS / 0 FAIL,
corrida 3bd57c. Autotest de utilidades 11/11. `npm run verify` con código 0.
Las corridas anteriores (108 casos) quedan reemplazadas por esta suite ampliada.

Hallazgos corregidos:

1. Detección en `a25-up`. Cada consulta comprueba el código de salida y la forma de
   la salida; una consulta fallida o malformada es un error y nunca "objeto
   presente" (antes, un fallo contaba como instalado y se anunciaba "listo").
   Se clasifica el esquema base (28 objetos) y A2.1–A2.3 (66 objetos: tablas,
   columnas, RLS, políticas, triggers, funciones privadas y RPC, y permisos de
   `authenticated` y `anon`) como ausente, completo o parcial. Un estado parcial
   detiene el script con la lista de objetos presentes y faltantes, sin reparar y
   sin anunciar "listo". La validación final se repite tras cargar o instalar.
   Probado en el sondeo: esquema base parcial (tabla renombrada) e instalación
   parcial de A2.x (RPC eliminada): ambos salen con código 1 y sin "listo".
   Código en `scripts/lab/a25-lib.mjs`; autotest en `a25-lib.test.mjs`.
2. Concurrencia. Además de medir que la lectura termina antes del timeout (8 s), se
   comprueba que no devuelve error, que el estado es EFFECTIVE y que versión,
   revisión de selección y número de comidas son idénticos a la lectura tomada
   antes del bloqueo (casos C1–C4 `.read`). Las lecturas tardaron 15–73 ms. Límite
   sin cambios: el solapamiento está comprobado en el primer bloqueo (fila del
   programa), no en todos los puntos internos de la función.
3. RLS. Cobertura realmente comprobada por REST: SELECT de 7 roles autenticados
   (super admin, coach Elite asignado, atleta propietario, otro atleta, coach
   básico, coach Elite no asignado, coach suspendido) sobre las 4 tablas, más
   `anon` sobre las 4 (32 casos); y INSERT, UPDATE y DELETE de 6 roles
   autenticados más `anon` sobre las 4 tablas (28 casos, 84 intentos, todos con
   `42501`, con digest de las tablas sin cambios). Las cuentas esperadas por rol
   se calculan desde la base. No cubre: upsert, TRUNCATE, `service_role` ni
   lectura por columnas; el coach suspendido solo se prueba en SELECT y no en
   escritura directa.
4. Integridad, en dos evidencias separadas.
   a) Laboratorio aislado: digest de users_master, coaches_profile,
   athletes_profile, athlete_training_sessions, daily_logs y athlete_daily_metrics, y
   de athlete_programs sin `updated_at`. La referencia se captura tras cargar los
   fixtures y antes de la primera RPC de la corrida; el final, al terminar las
   pruebas. Ambas marcas de tiempo quedan en el informe y en el caso L01.
   Alcance: solo ese laboratorio.
   b) Laboratorio histórico: `tools/local-lab/a25/historic-check.mjs` (solo lectura,
   solo recuentos y md5, sin datos personales). Referencia capturada el
   2026-11-13T04:57:27Z, durante esta revisión y por tanto posterior a la
   validación original de A2.5; comparada a las 05:01:55Z: sin cambios (3 usuarios,
   0 tablas de nutrición, 27 tablas públicas). Prueba estabilidad en esa ventana;
   no certifica el estado anterior a la referencia (antes solo había recuentos
   3/3/0 sin huella).
5. Secretos. El CLI de Supabase imprime las claves del stack local al arrancar.
   `lib.mjs` ahora captura su salida y solo muestra texto pasado por `redact()`
   (JWT, claves `sb_`, campos JSON y líneas env de claves, credenciales de URL). Los
   errores también se redactan, y el harness redacta lo que registra. Verificado
   con valores sintéticos (autotest) y con el arranque real: la línea JSON sale con
   `[REDACTADO]` y 0 coincidencias de claves en salidas, registros e informes.
   Limitación: la protección depende de los patrones conocidos de `redact()`.
6. Arranque desde cero. Se validó en `genesis-a25-probe` (puertos 54520–54529,
   volumen propio `supabase_db_genesis-a25-probe`): start, carga del esquema desde
   el histórico, A2.1–A2.3, validación de 94 objetos y suite completa. No se tocó el
   volumen de `genesis-a25`, que se reutilizó aparte ("Starting database from
   backup"). `a25-up` acepta `A25_ID` y `A25_PORT_BASE` (el identificador debe ser
   `genesis-a25` o `genesis-a25-<sufijo>`; no admite el laboratorio histórico ni
   puertos que lo solapen).

Estado de los laboratorios y limitaciones vigentes:

- Ambos laboratorios detenidos con `lab:a25:down`; volúmenes conservados, sin
  limpieza. El sondeo quedó deliberadamente PARCIAL (se eliminó una RPC para la
  prueba) y es desechable; borrarlo es decisión manual del propietario.
- Esquema copiado del laboratorio histórico sin equivalencia remota certificada; el
  trigger de alta en `auth.users` sigue ausente; los fixtures se acumulan.
- La detección de objetos acredita presencia, no que el contenido de cada función
  coincida con la migración; la equivalencia de contenido se apoya en la suite.
- `lab:up` y `lab:down` históricos (commit `d6034b3`) siguen pendientes: sin cambios.
- Decisión de producto pendiente: autor = revisor permitido (caso A17).
- Aviso de Node `DEP0190` por `shell: true` al invocar `npx` en Windows: sin
  impacto funcional conocido; pendiente de limpiar.
- Próximo paso exacto: revisar esta corrección; después, autoría de nutrición en la
  interfaz y cutover controlado, según las dependencias confirmadas.

## Integración F5.2 en desarrollo — preparación local (13 noviembre 2026)

Estado: rama de integración local preparada y verificada; sin push. Implementado y
validado en local; aceptación para beta pendiente. F5.2 no se da por cerrada.

- Rama: `integration/f5-2-a25`, creada desde la cabeza de `origin/rebuild/core-architecture`
  (`7b643c6`, tras `git fetch`) sin enlace de seguimiento. No se hicieron commits en
  desarrollo, beta ni main, y no se publicó nada.
- Origen de los cambios integrados (siete commits, cherry-pick en orden de dependencia):
  F0.4 `5f97af6` y `df8ece4` (desde beta: `verify`, `lint:changed`, línea base); F0.8
  `3914c4f` y `1bbcf0b` (herramientas y `project_id` del laboratorio histórico, locales
  de `audit/f1`); F5.2 `228075b`, `dd8c5ef` y `e86872d` (laboratorio `genesis-a25`, suite A2.5
  y correcciones de revisión). Los originales son `4c2d946`, `6764bbc`, `d6034b3`,
  `07fb4f2`, `77b62c5`, `08fa98c` y `c328ac7`.
- No integrado, a propósito: `5da140e` (`CLAUDE.md`), porque no pertenece a F5.2 y su
  texto declara congelada `rebuild/core-architecture`; reconciliar esa regla con el
  flujo actual es una decisión pendiente del propietario. Tampoco `81f4288` ni
  `051217b` (beta): desarrollo ya tiene `c1c383f` y `439c036` equivalentes y
  `CoachSettings.jsx` es idéntico en ambas ramas (blob 995afd7f). Frente a beta, la
  integración solo carece de `CLAUDE.md`.
- Conflictos: uno, en `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md` (ambas ramas añadían
  secciones al final al aplicar `6764bbc`). Se conservaron los dos lados, en este orden:
  actualización del mapa maestro (desarrollo) y línea base F0.4. El resto aplicó sin
  conflicto. Se conservan el mapa maestro de noviembre y los dos checkpoints recientes de
  desarrollo; `docs/GENESIS_MASTER_ROADMAP_2026_11.md`, `src/` y `supabase/migrations/`
  quedan idénticos a desarrollo.
- Verificación proporcional: lo integrado de F5.2 es idéntico byte a byte a `c328ac7`
  (suite, laboratorio, `package.json`, `.gitignore`, `supabase/config.toml` y
  `lint-changed.mjs`), por lo que no se repitieron los 161 casos. Se ejecutaron
  `npm run verify` (lint de los archivos cambiados, pruebas y build: código 0), el
  autotest de utilidades (11/11), comprobación de sintaxis de los `.mjs` y un escaneo de
  secretos sin hallazgos.
- Pendiente de la integración: `lint:changed` solo revisa `.js` y `.jsx` cambiados frente a
  `origin/beta` y comprueba la sintaxis de los `.mjs` (limitaciones de la línea base F0.4);
  el roadmap pedía evaluarlas antes de usarlo como puerta.

VERSION_EXPIRED (A2.5): el estado se comprobó dejando activa una versión vencida con SQL
como `postgres` (caso ST06b), porque la API rechaza seleccionar una versión vencida
(`GENESIS_NUTRITION_VERSION_EXPIRED`, caso ST06a). La transición natural, una versión
válida que vence por el paso del tiempo, queda pendiente de probar (requiere esperar al
cambio de fecha local o controlar el reloj en un entorno aislado). Un resultado de ST06b
no acredita esa transición.

Observación sobre el mapa maestro: este documento anota que la opción experimental de
varios stacks requiere CLI >= 2.119.0 y que el proyecto fija 2.116.0. En esta sesión
coexistieron, con la 2.116.0 fijada, el laboratorio histórico y `genesis-a25` (y un tercero
de sondeo) con `project_id` y puertos distintos, usando `--workdir`. Es una observación
local en Windows con Docker 29.8.2, no una garantía de soporte; no se actualizó la CLI.

## F5.3 — primer bloque: panel de versiones del coach (13 noviembre 2026)

Estado: implementado y validado en local con fixtures y sesiones Auth reales de laboratorio;
no validado en navegador ni con cuentas reales (beta o remoto). F5.3 NO está terminada.
Rama `integration/f5-2-a25` (local, sin push).

Qué existía antes de construir: solo la lectura del atleta (`NutritionEffectivePlan.jsx`,
usada en `ElArquitecto.jsx`, con `genesis_get_effective_nutrition_plan`). No había servicio
ni componente para guardar, enviar, revisar ni seleccionar; la pestaña de nutrición del coach
(`ClientProfile.jsx`) sigue siendo el constructor heredado, que escribe JSON directamente en
`athletes_profile` desde el navegador. No se tocó: pertenece a F5.4, al cutover controlado y
a la reconstrucción de esa pantalla.

Cambio residual elegido: conectar tres acciones reales del coach con las RPC existentes, sin
migraciones ni acceso remoto.
- `src/services/nutritionPlanService.js`: servicio sin dependencia del navegador (cliente
  inyectado). Carga el estado (actor, programa, plan, versiones) y envuelve
  `genesis_submit_nutrition_draft`, `genesis_review_nutrition_version` y
  `genesis_select_nutrition_version` con la revisión que el servidor espera. Traduce los códigos
  `GENESIS_NUTRITION_*` a mensajes en español; nunca muestra texto crudo del servidor. Marca
  como "recargar" los códigos de estado obsoleto (revisión de borrador, de selección, ya
  enviada o ya revisada). Una revisión sin decisión o sin nota (1-4000) se rechaza localmente.
- `src/components/NutritionVersionsPanel.jsx`: lista versiones, ofrece enviar (borrador),
  aprobar o rechazar con nota obligatoria (pendiente) y seleccionar (aprobada), con
  confirmación, estado de carga, error con reintento y aviso del resultado. Tras cada acción,
  con éxito o error, recarga el estado desde el servidor. Solo lectura para coach IGNICION; sin
  acciones si el programa no está programado o activo; no se muestra si no hay programa de
  nutrición.
- Montaje: dos líneas en `ClientProfile.jsx` (importación y uso al inicio de la pestaña
  Nutrición).
- No impone que autor y revisor sean personas distintas: el contrato lo permite y la decisión de
  producto sigue pendiente.

Pruebas y qué prueba cada una:
- Unitarias (`scripts/verify-nutrition-plan-service.mjs`, ahora dentro de `npm test`): cliente
  simulado; mensajes, permisos, acciones por estado, parámetros de las RPC, errores y carga.
  Mutación manual de 3 comportamientos del servicio: las 3 detectadas.
- Integración con sesiones Auth reales en `genesis-a25` (`tools/local-lab/a25/f53-service.test.mjs`,
  `npm run lab:a25:f53`): 33 PASS / 0 FAIL (corrida 208412). Flujo sembrar, enviar, aprobar por
  otro actor, seleccionar y lectura del atleta que recibe la versión seleccionada; cuatro
  casos de revisión obsoleta contra el servidor real; coach IGNICION, coach Elite no asignado,
  atleta y coach suspendido; programa pausado; borrador sin comidas. Los borradores se siembran
  con la RPC real de guardado porque aún no hay editor.
- Suite A2.5 repetida porque se extrajo su arranque a `tools/local-lab/a25/bootstrap.mjs`:
  161 PASS / 0 FAIL (corrida 2dc21f). Histórico sin cambios (`historic-check`).
- `npm test` y `npm run build`: código 0. Archivos nuevos: ESLint sin errores.
- `npm run verify`: FALLA en `lint:changed` solo por deuda heredada de `ClientProfile.jsx`: 10
  problemas, idénticos con y sin este cambio (se comparó la firma de regla y mensaje; 0
  nuevos). No se corrigió esa deuda: se limpia dentro de la fase que reconstruya la pantalla.

Límites y pendientes de F5.3:
- El editor de comidas, objetivos y vigencia (F5.4) no existe: desde la interfaz un coach aún no
  puede crear el primer borrador, así que el panel solo opera sobre versiones sembradas por la
  API. Hasta entonces el flujo de extremo a extremo no es utilizable por un coach.
- Decisión pendiente para la autoría: fuente de la zona horaria del plan (convención: la zona
  local del atleta; `time_zone` es obligatorio en la RPC de guardado).
- El panel no se probó en navegador (no hay infraestructura de pruebas de componentes) ni con
  cuentas reales de beta; esas validaciones siguen pendientes. Tampoco se probó la actualización
  en vivo de la vista del atleta tras una selección (solo la lectura posterior).
- Coexistencia con el constructor heredado de nutrición, que escribe directo desde el navegador,
  y su cutover controlado: pendientes.
- Autor = revisor permitido: decisión de producto pendiente. VERSION_EXPIRED por paso natural
  del tiempo: pendiente (ver integración F5.2).
- Los fixtures siguen acumulándose en `genesis-a25`, que queda detenido con su volumen.
- Próximo paso exacto: decidir la fuente de la zona horaria y construir el editor mínimo de
  borrador (F5.4) para que el primer borrador pueda crearse desde la interfaz; después, validar
  en navegador con datos ficticios.

## F5.3 / F5.4 — editor mínimo de borrador y auditoría del constructor heredado (13 noviembre 2026)

Estado: implementado y validado en local con fixtures y sesiones Auth reales de laboratorio. No
validado en navegador ni con cuentas reales (beta o remoto). F5.3 y F5.4 NO están terminadas.
Rama `integration/f5-2-a25` (local, sin push). Dos commits: corrección de lint de
`ClientProfile.jsx` y editor.

Zona horaria del plan
- Auditoría de datos canónicos: no existe una zona horaria del atleta en `athletes_profile`,
  `users_master`, `user_preferences` ni `coaches_profile` (consulta al esquema: 0 columnas). Solo hay
  zonas capturadas por evento (sesiones de entrenamiento y disciplina, informadas por el dispositivo
  del atleta), que no son un dato de perfil y no se reutilizan.
- Por tanto el editor muestra un selector visible y obligatorio, sin preselección. Sugiere la zona del
  dispositivo del coach con el aviso de que no es la del atleta y debe confirmarse; no la aplica sola.
  Se envía un identificador IANA a la RPC. No se modifica ni se crea ninguna zona en el perfil del atleta
  (el resumen de `athletes_profile` es idéntico antes y después, caso F54-02f).
- Hallazgo: `Intl` de V8 devuelve nombres canónicos de CLDR (`America/Buenos_Aires`, `Asia/Calcutta`)
  distintos de los IANA preferidos. Comparar con `resolvedOptions()` rechazaba zonas válidas; se detectó
  con una prueba. La validación local acepta el identificador si el motor lo reconoce y respeta el formato
  IANA; la decisión final es del servidor. Medido en laboratorio: las 419 zonas que ofrece el selector
  existen en `pg_timezone_names`.
- Decisión pendiente: guardar una zona canónica del atleta exigiría una migración (no autorizada).

Editor mínimo (`NutritionDraftEditor.jsx`, lógica pura en `nutritionPlanService.js`)
- Crea el primer borrador con `genesis_save_nutrition_draft` (sin sembrar por API) y edita borradores
  existentes con la revisión esperada. Campos: título, zona, vigencia (inicio obligatorio, fin opcional),
  cuatro objetivos obligatorios, nota, comidas por tipo de día (Diario, Entrenamiento, Descanso) con hora
  opcional, e ítems con cantidad, unidad (g, ml, porción, unidad), porción, preparación y nutrientes.
- Respeta el contrato: numeración por tipo de día y por comida, porción obligatoria para porción o
  unidad, nutrientes vacíos = desconocidos (NULL, nunca cero; un cero explícito se conserva), fuente
  fija "declarado por el coach". Valida antes de enviar y el servidor repite la validación.
- Carga, error con reintento, errores del servidor en español, confirmación del resultado, y revisión
  obsoleta: el formulario conserva lo escrito y ofrece cargar la versión del servidor con confirmación.
  Un borrador ya enviado o revisado no se puede editar (ni se ofrece ni el servidor lo permite).
- No incluye todavía: fuentes diferenciadas con referencia (etiqueta, catálogo), registro de evidencia,
  copiar desde una versión anterior ni eliminar versiones; pertenecen al resto de F5.4.
- El panel `NutritionVersionsPanel.jsx` añade «Nuevo borrador» y «Editar borrador» y un aviso de qué fuente
  ve el atleta.

Auditoría del constructor heredado de nutrición (sin cambios de comportamiento)
- Datos heredados: `athletes_profile.custom_macros` (totales, comidas y calendario semanal),
  `coach_customizations` y `food_preferences`; la visibilidad al atleta depende de `routine_status`, que
  comparte con entrenamiento. El dominio versionado es independiente de `routine_status` y `diet_status`.
- Lecturas: el atleta (`ElArquitecto.jsx`) y el coach (pestaña Nutrición de `ClientProfile.jsx`).
- Escrituras directas desde el navegador a `athletes_profile`: el coach guarda `custom_macros` y
  `coach_customizations` (`handleSaveNutritionOverride`); el atleta guarda `custom_macros`,
  `food_preferences` y `routine_status` PENDING_AUDIT (`handleUpdateBiometrics`, `handleCompileDiet`). El
  guard del servidor (`guard_athlete_profile_authority`) permite al coach EVOLUCION o ELITE asignado y no
  al IGNICION, y al atleta no le permite aprobarse. La versionada solo escribe por RPC.
- Fuente que prevalece: cuando el atleta tiene un programa con nutrición (NUTRITION o BOTH), `ElArquitecto`
  ya muestra únicamente el plan versionado, oculta lo heredado y bloquea las escrituras del atleta (solo en
  el cliente). Sin programa con nutrición, rige lo heredado. No se borró, migró ni importó nada.
- Riesgos que quedan: (1) el coach aún puede guardar macros heredados para un atleta con programa y el
  atleta no los verá; (2) la precedencia no está impuesta en el servidor: sigue siendo posible escribir lo
  heredado por el navegador; (3) no hay importación de lo heredado a versiones. El panel ahora lo avisa.
  El cutover (ocultar o bloquear el guardado heredado, y la importación) requiere decisión y no se hizo.

Lint de `ClientProfile.jsx`
- Se corrigieron los 10 problemas heredados (antes `verify` fallaba solo por ellos) sin desactivar reglas:
  imports y componente sin uso, un `catch` sin variable, calorías derivadas de los macros en lugar de
  estado más efecto, la carga del expediente con `useCallback` y efecto declarado después (mismo patrón
  `queueMicrotask` que otros componentes) y dos funciones puras movidas a nivel de módulo. Además el
  compilador de React detectó en el editor un componente creado en el render (habría perdido el foco en
  cada tecla) y una lectura de ref en el render; ambos se corrigieron.
- Riesgo: esta pantalla no se probó en navegador tras los cambios (no hay pruebas de componentes).

Pruebas de este bloque
- Unitarias (`npm test`): 5 mutaciones de la lógica nueva, todas detectadas, además de las 3 anteriores.
- Integración con sesiones reales en `genesis-a25`: editor 35 PASS / 0 FAIL (corrida b447d7); servicio del
  panel 33 PASS / 0 FAIL (corrida 10249d, con la acción de editar). Cubren crear, persistir, editar,
  revisión obsoleta entre dos sesiones, formulario inválido, zona rechazada por el servidor, flujo hasta
  que el atleta lee el plan, versión ya enviada, y rechazos a coach IGNICION, coach Elite no asignado,
  atleta, coach suspendido y programa pausado; el super admin puede crear.
- `npm run verify`: código 0 (lint de 23 archivos, pruebas y build). Histórico sin cambios. La suite A2.5
  de 161 casos no se repitió: sus archivos no cambiaron desde la última corrida.

Pendientes y límites
- Falta validar en navegador (editor, panel y `ClientProfile`) y con cuentas reales; accesibilidad y
  rendimiento con muchas comidas no se evaluaron.
- Decisiones pendientes: cutover del constructor heredado, importación de datos heredados, zona canónica
  del atleta, autor = revisor y `VERSION_EXPIRED` por paso natural del tiempo.
- Los fixtures siguen acumulándose en `genesis-a25`, que queda detenido con su volumen. Docker Desktop se
  arrancó durante esta sesión y sigue abierto.
- Próximo paso exacto: validar el flujo en navegador con datos ficticios contra `genesis-a25`, decidir el
  cutover del constructor heredado y completar F5.4 (fuentes diferenciadas y registro de evidencia).

## F5.3 / F5.4 — validación en navegador (13 noviembre 2026)

Estado: panel, editor y `ClientProfile` validados en un navegador real (Chrome) contra `genesis-a25` con
cuentas ficticias, en escritorio y en un tamaño móvil. F5.3 y F5.4 siguen sin terminar; no hay validación
con cuentas reales ni en otros navegadores. Rama `integration/f5-2-a25` (local, sin push).

Método
- `npm i --no-save playwright-core` (no se versiona como dependencia) con Chrome ya instalado;
  `npm run lab:a25:up` y `npm run lab:a25:browser`. El script sirve la aplicación con Vite apuntando solo al
  stack local; las claves van en el entorno del proceso hijo y no se imprimen ni se guardan.
- Guarda de red: toda petición fuera de `127.0.0.1` (aplicación y API local) se aborta y se registra. En las
  dos ejecuciones finales no hubo ninguna petición bloqueada y la API local fue la única usada.
- Escritorio 1280x900 y móvil 390x844 (emulación de Chrome con tacto, no un dispositivo real). Cada vista usa
  fixtures propios. Zona horaria del "dispositivo" fijada en America/Bogota para distinguirla de la del plan.
- Evidencia en `.lab/a25/browser/<corrida>/` (fuera de Git): `resultados.json` y capturas recortadas del
  panel. Sin contraseñas ni tokens (verificado por búsqueda).

Resultado final, corrida b7cffb7: escritorio 37 PASS / 0 FAIL y móvil 37 PASS / 0 FAIL (74 casos). Cada vista
cubre lo siguiente.
1. Coach Elite asignado abre `ClientProfile`, la pestaña Nutrición y el panel con «Nuevo borrador» y el aviso
   de qué fuente ve el atleta. Las seis pestañas abren sin errores de página y las calorías heredadas se
   derivan en vivo de los macros (100/100/50 g dan 1250 kcal), que comprueba el lint corregido.
2. Validación del editor: sin zona horaria no se guarda; la zona del dispositivo se sugiere con la aclaración de
   que no es la del atleta y no se aplica sola; el botón «Usar» la aplica; escribir no pierde el foco; Tab
   avanza al siguiente campo con foco visible.
3. Primer borrador completo (zona confirmada, objetivos, 2 comidas, 3 alimentos): persistido en la base;
   al salir y volver a abrir los datos coinciden; un nutriente vacío sigue vacío (NULL) y un cero explícito
   sigue siendo 0.
4. Revisión obsoleta con dos sesiones del mismo coach: lo escrito se conserva, aparece un único aviso y la
   opción «Cargar la versión del servidor», que pide confirmación, descarta lo local y permite guardar de nuevo.
5. Enviar con confirmación, rechazar (la nota es obligatoria: «Confirmar» está deshabilitado hasta
   escribirla), crear un segundo borrador, aprobarlo con nota y seleccionarlo como vigente.
6. El atleta ve en El Arquitecto el plan seleccionado (título, comida y alimento).
7. Coach IGNICION: solo lectura, ninguna acción, y ve únicamente la versión aprobada (el borrador no).
8. Carga y errores: error de carga del panel con «Reintentar» que lo recupera, y un fallo de red al guardar
   que no pierde lo escrito y permite reintentar con éxito.
9. Maquetación y legibilidad: sin desbordamiento horizontal (1280 y 390 px), texto mínimo de 11 px, campos de
   14 px y botones del editor de al menos 34 px de alto.
10. Constructor heredado con programa de nutrición (punto 8 del encargo): el coach Elite puede guardar macros
    heredados (el servidor lo permite y confirma «Módulo Nutricional Guardado»), pero el atleta sigue viendo el
    plan versionado y el valor heredado no aparece. La fuente visible para el atleta es la versionada.

Defectos de la aplicación hallados y corregidos
- El botón «Usar zona» medía 17 px de alto (enlace en línea dentro de un párrafo): ahora es un botón táctil.
- El aviso «Versión N enviada a revisión» aparecía antes de que la lista se refrescara y mostraba por un
  instante el estado anterior: el aviso se muestra ahora después de confirmar el estado con el servidor
  (también al crear o editar un borrador).
- En la revisión obsoleta aparecían dos avisos contradictorios («Recargamos el estado» cuando el editor no
  recarga): el editor muestra solo su aviso propio. Lo detectó una captura, no una aserción.
- No hubo otros defectos de `ClientProfile` en lo recorrido.

Defectos de mi prueba (no de la aplicación) detectados en las primeras corridas, ya corregidos
- `innerText` aplica `text-transform: uppercase` y falseaba las comparaciones: se usa `textContent`.
- `getByText` no distingue mayúsculas y coincidía con «Cargando versiones…»: se espera al encabezado.
- Un `catch` silencioso ocultó que no se generaban capturas: ahora deja un aviso.
Las corridas anteriores (68 casos) se reemplazan por la final.

Límites y pendientes
- Solo Chrome y emulación móvil; Edge, Firefox, Safari y un dispositivo real no se probaron. Los campos usan
  14 px: Safari en iPhone amplía la pantalla al enfocar campos de menos de 16 px (no comprobado).
- Realtime está desactivado en `genesis-a25` por diseño: el cliente intenta abrir un WebSocket y falla con 503
  (2 a 3 avisos por vista según la corrida). Es un límite del laboratorio, no de la aplicación; las notificaciones en vivo no se
  probaron. No hubo otros errores de consola ni respuestas HTTP con error salvo el rechazo de revisión obsoleta
  que la prueba provoca a propósito.
- El atleta de prueba necesita `b2c_plan` ELITE para que El Arquitecto lo admita; el fixture lo fija con SQL
  (efecto de la activación canónica, que exige onboarding completo). La activación por la interfaz no se probó.
- No se probó el super admin en navegador, ni la selección con versiones programadas o vencidas en pantalla,
  ni lectores de pantalla ni el orden completo de tabulación (solo avance de Tab, foco visible y que escribir
  no pierde el foco). Las pestañas de `ClientProfile` se abrieron, pero no se probó cada función (fotos, IA,
  galería, exportaciones).
- Constructor heredado: los `label` de sus macros no están asociados a sus `input` (accesibilidad, anterior a
  este trabajo y sin tocar). Siguen abiertos el cutover, la importación y que el servidor imponga la
  precedencia; el coach puede guardar macros heredados que el atleta no verá (el panel ya lo avisa).
- Pruebas automatizadas: `npm run verify` con código 0; la lógica de servicio no cambió, por lo que no se
  repitieron las suites de integración (33 y 35 casos) ni la A2.5 (161). Los cambios fueron de componentes.
- `genesis-a25` queda detenido con su volumen; los fixtures se acumulan. Docker Desktop sigue abierto.
- Decisiones pendientes: cutover del constructor heredado, importación de datos heredados, zona canónica
  del atleta, autor = revisor, `VERSION_EXPIRED` por paso natural del tiempo.
- Próximo paso exacto: decidir el cutover del constructor heredado; completar F5.4 (fuentes diferenciadas y
  registro de evidencia); y probar en un dispositivo real y en Safari/Edge.

## F5 — coexistencia de nutrición heredada y versionada (13 noviembre 2026)

Nota: las decisiones 1 a 4 de esta sección ya se resolvieron y la propuesta se revisó; ver «F5 — revisión 2» al final.

Estado: la interfaz está implementada y probada en navegador local. El control de SERVIDOR está preparado como
PROPUESTA de migración y probado solo en el laboratorio `genesis-a25`; no se aplicó en ningún entorno remoto y
depende de decisiones de producto (abajo). Hasta aplicarlo, el servidor remoto sigue permitiendo por la API lo que la
interfaz ya no ofrece. F5 sigue sin terminar. Rama `integration/f5-2-a25` (local, sin push).

Problema comprobado: con un programa de nutrición, el coach guardaba macros heredados, recibía confirmación y el
atleta veía el plan versionado sin ese cambio. Con el servidor sin control, una corrida previa a la propuesta
(`F5C-00`, run 701e8b) confirmó que el servidor aceptaba el guardado del coach y del propio atleta.

Auditoría de lecturas y escrituras (solo `ClientProfile.jsx` y `ElArquitecto.jsx` tocan estas columnas; ninguna
función edge ni otra migración las usa)
- `custom_macros` (totales, comidas y calendario semanal) y `food_preferences`: el coach escribe `custom_macros` desde
  `ClientProfile`; el atleta escribe ambas desde `ElArquitecto` (recalibrar y laboratorio de alimentos).
- `coach_customizations` (alertas, herramientas, gráfica): el coach las escribe en el mismo botón que los macros.
- Qué ve el atleta con programa de nutrición: el plan versionado y la caja de herramientas y la gráfica del coach.
  No ve macros, calendario semanal ni alertas (están dentro del bloque heredado de `ElArquitecto`). Sin programa
  de nutrición ve todo lo heredado. «Programa de nutrición» = cualquier programa con `service_focus` NUTRITION o
  BOTH en cualquier estado (así lo evalúa la puerta de `ElArquitecto`).
- Todavía dependen de lo heredado: los atletas sin programa de nutrición (coach y atleta), y `coach_customizations`
  en sus claves `tools` y `chart` incluso con programa. Los exportables PDF y Excel del calendario heredado.
- Controles de servidor comprobados (esquema vigente y pruebas con sesiones reales): `guard_athlete_profile_authority`
  (trigger BEFORE UPDATE) permite al coach EVOLUCION o ELITE asignado y al atleta escribir esas columnas, bloquea al
  coach IGNICION, impide al atleta tocar `coach_customizations` y no conoce los programas; los contextos de
  confianza (postgres, service_role, supabase_admin) están exentos. RLS en `athletes_profile`: solo hay políticas
  SELECT y UPDATE; no hay política INSERT (un atleta que intenta insertar una fila recibe 42501), un anónimo y un
  coach no asignado no afectan ninguna fila. `anon` y `authenticated` tienen privilegios de tabla sobre las
  columnas; las protege RLS, no los privilegios.

Solución
- Interfaz (probada): `ClientProfile` consulta si el atleta usa el plan versionado (mismo criterio que
  `ElArquitecto`). Con programa: explica al coach qué ve el atleta y cómo editarlo (crear o editar un borrador, enviarlo
  a revisión, aprobarlo y seleccionarlo), oculta los controles heredados de macros, alertas y calendario, conserva
  la caja de herramientas y la gráfica con su propio botón «Guardar herramientas y gráfica», que solo escribe esas
  claves y deja intactos los datos heredados. Sin programa: avisa que ve el plan heredado y que lo heredado dejará de
  editarse al activarse un programa; el constructor heredado funciona como antes. Si la comprobación falla, la edición
  queda bloqueada. `ElArquitecto` ahora revisa el resultado de sus escrituras heredadas: antes mostraba «Biometría
  actualizada» aunque el servidor las rechazara.
- Servidor (propuesta, `supabase/proposed-migrations/20261113120000_genesis_legacy_nutrition_coexistence_f5.sql`): un
  trigger BEFORE UPDATE OF `custom_macros`, `food_preferences`, `coach_customizations` sobre `public.athletes_profile`
  rechaza con `GENESIS_NUTRITION_LEGACY_FROZEN` los cambios de `custom_macros`, `food_preferences` y de las claves de
  `coach_customizations` distintas de `tools` y `chart` cuando el atleta tiene un programa de nutrición. La regla se
  deriva del programa (no hay bandera guardada) y es reversible. Tablas: `athletes_profile` (solo el trigger; sin
  cambios de columnas, datos, RLS ni privilegios) y lectura de `athlete_programs`; dos funciones nuevas en `private`.
  No borra, migra ni importa nada: instalarla no cambió ningún dato (resumen de `athletes_profile` idéntico). La
  propuesta está fuera de `supabase/migrations/` a propósito para que nada la aplique por accidente; al aprobarla se
  mueve con `git mv`.

Decisiones de producto pendientes antes de aplicar la propuesta
1. Alertas: hoy no se muestran con programa y por eso se congelan; la alternativa es mostrarlas junto al plan
   versionado y entonces dejarían de congelarse.
2. La regla no tiene excepción para el super admin desde el navegador (sí para contextos de confianza); alternativa:
   permitirle escribir como soporte.
3. Un programa de nutrición vencido o cancelado cuenta (igual que la puerta de `ElArquitecto`); alternativa: solo
   estados vigentes.
4. Los exportables PDF y Excel del calendario heredado no están disponibles para atletas con programa.
5. Importación o cutover de los datos heredados a versiones: no hecho; es lo que justificaría retirar lo heredado.
6. Cuándo mover la propuesta a migraciones y aplicarla en remoto, con autorización explícita y la advertencia de que
   el texto de la interfaz («no se pueden editar») solo será cierto en el servidor tras aplicarla.

Pruebas
- Servidor con sesiones Auth reales (`npm run lab:a25:coex`): 27 PASS / 0 FAIL (corrida ef43bc). El «antes» (el servidor
  acepta el guardado) quedó registrado en la primera corrida. Cubre atleta con programa BOTH (coach Elite, atleta, super
  admin, coach IGNICION), solo herramientas y gráfica permitidas, mezcla rechazada por completo, otros campos y contextos
  de confianza sin cambios, atleta sin programa y con programa solo de entrenamiento (siguen escribiendo), transición
  (al activar un programa se congela y lo guardado se conserva y se lee), programa vencido, vuelta a permitir sin programa,
  y los controles previos (RLS e INSERT).
- Navegador (`npm run lab:a25:browser`), Chrome con emulación móvil: escritorio 41 PASS / 0 FAIL y móvil 41 PASS / 0 FAIL
  (corrida bfddc23). Cubre atleta con programa (explicación, controles heredados ausentes, guardar herramientas que el
  servidor acepta, el atleta ve el plan versionado y la herramienta) y atleta sin programa (controles heredados, guardado
  de macros, el atleta ve los macros). Las capturas del aviso se revisaron a mano en móvil.
- Regresión con la propuesta instalada: A2.5 161/161, panel 33/33 y editor 35/35; laboratorio histórico sin cambios.
  `npm run verify`: código 0.

Límites y pendientes
- El control de servidor no está aplicado en remoto: hasta entonces la API sigue aceptando esas escrituras.
- Chrome con emulación móvil, no un dispositivo real ni otros navegadores. La ruta de `ElArquitecto` que muestra el nuevo
  mensaje cuando el servidor rechaza (atleta con la página abierta antes de crearse el programa) no se probó en
  navegador: solo lint, build y la prueba de servidor del rechazo.
- Siguen abiertos: importación y cutover de datos heredados, autor = revisor, `VERSION_EXPIRED` por paso natural del
  tiempo, y probar con cuentas reales. Fixtures: el atleta de prueba usa plan ELITE fijado por SQL; Realtime desactivado.
- Próximo paso exacto: decidir los puntos 1 a 6; con autorización, mover la propuesta a `supabase/migrations/`, aplicarla
  primero en un entorno de revisión y repetir `lab:a25:coex` contra él; después diseñar la importación de lo heredado.

## F5 — revisión 2 de la propuesta de coexistencia y funciones heredadas (13 noviembre 2026)

Estado: revisión hecha y probada en local (`genesis-a25`). La propuesta sigue en `supabase/proposed-migrations/`, NO se
movió a `supabase/migrations/` y NO se aplicó en ningún entorno remoto. F5 sigue sin terminar. Rama
`integration/f5-2-a25` (local, sin push). Esta sección sustituye a la anterior donde se contradicen (alertas y puntos 1 a 4
de las decisiones pendientes).

Decisiones de producto recibidas e incorporadas
- Alertas generales: se conservan. Las alertas (`coach_customizations.alerts`) son banners libres `{id, color, title, desc}`
  sin ninguna marca que las ligue al calendario heredado, así que no hay forma fiable de separar «las del calendario».
  Bloqueo registrado: no se etiquetó ninguna alerta como histórica y no se eliminó ninguna. Con programa, el atleta sigue
  viéndolas en El Arquitecto y el coach las sigue editando (botón «Guardar alertas, herramientas y gráfica»). Si en el
  futuro se quiere distinguirlas, haría falta un dato nuevo (p. ej. un campo `scope` en cada alerta); no se inventó.
- Super Admin desde el navegador: misma regla que los demás; sin excepción. Probado (F5C-03c, F5R-01).
- Cualquier programa NUTRITION o BOTH en cualquier estado conserva la protección. Estados válidos según el contrato:
  IGNICION admite PENDING/TRAINING/NUTRITION; EVOLUCION y ELITE, PENDING/BOTH; `PENDING_ACTIVATION` solo existe con enfoque
  PENDING y sin fechas. Por tanto un programa en espera de activación NO congela nada (su enfoque es PENDING); congela
  desde que se activa con enfoque NUTRITION o BOTH (SCHEDULED, ACTIVE, PAUSED, EXPIRED y CANCELLED incluidos).
- Exportables heredados: accesibles en modo histórico. Con programa de nutrición y calendario heredado guardado
  (`custom_macros.weekly_calendar` no vacío) se muestra «Histórico heredado · solo lectura», plegado, con la tabla, una nota
  («No es su plan vigente» al coach, «No es tu plan vigente» al atleta) y los botones «Exportar histórico (PDF/Excel)».
  Los archivos se llaman `Historico_calendario_heredado_<atleta>.pdf|xlsx`; el PDF dice «CALENDARIO NUTRICIONAL HEREDADO
  (HISTÓRICO)» y «No es el plan vigente del atleta»; la hoja de Excel se llama «Histórico heredado». El atleta solo lo ve si
  es ELITE y su rutina está APROBADA (igual que antes: no se exponen borradores sin revisar) y siempre después del plan vigente.
  Sin calendario heredado no aparece. Sin programa, los exportables originales siguen como estaban.
- No se importó, borró ni sobrescribió ningún dato heredado. La reinstalación de la propuesta no cambió ningún dato
  (resumen de `athletes_profile` idéntico, F5C-01).

Cambios
- Propuesta (revisión 2): el trigger de escritura ahora solo protege `custom_macros` y `food_preferences`
  (`coach_customizations` queda libre: alertas, herramientas y gráfica). Se añadió un trigger de bloqueo en
  `athlete_programs` (ver «Carrera») y la comprobación del programa pasó a VOLATILE. Reversión incluida en el archivo.
- `ClientProfile`: con programa conserva la tarjeta de alertas (el grid ya no depende de los macros), el guardado envía
  `coach_customizations = {...actual, alerts, tools, chart}` sin enviar `custom_macros`, y muestra el histórico.
- `ElArquitecto`: las alertas se muestran también con programa (misma constante `alertsBlock` en ambos sitios), el histórico
  va después del plan vigente, y cuando el servidor rechaza una escritura heredada el aviso dice «No se guardó nada. Tu
  coach activó un programa con plan nutricional y esta pantalla estaba desactualizada…» y la pantalla se recarga.
- Nuevos archivos: `src/components/LegacyNutritionHistory.jsx`, `src/utils/legacyNutritionExport.js`.

Revisión del guardado combinado (comprobado en servidor, F5C-04 y F5R-03)
- Un guardado combinado cuyos `custom_macros` y `food_preferences` no cambian pasa (también si trae alertas nuevas) y deja
  los datos heredados idénticos; el trigger compara con `IS NOT DISTINCT FROM` sobre jsonb, no sobre el texto.
- Uno que trae macros distintos se rechaza COMPLETO: las alertas que venían en el mismo `update` tampoco se guardan
  (sin guardado parcial). La interfaz de programa ya no envía `custom_macros`, de modo que no puede pisarlos.
- Salvedad conocida y heredada: la pantalla escribe `coach_customizations` entero a partir de lo que cargó, así que dos
  coaches editando a la vez siguen con «gana el último» sobre alertas/herramientas/gráfica. No es nuevo ni es de nutrición.
- Salvedad nueva: la recalibración del atleta (`handleUpdateBiometrics`) pone `custom_macros` y `food_preferences` en null.
  Si el atleta tenía un plan heredado guardado, con programa se rechaza todo (incluido peso y objetivo); si no tenía nada
  guardado, null→null no es un cambio y el peso/objetivo se guardan con normalidad (probado: 08i usa el primer caso;
  el segundo ocurrió en una corrida previa y es coherente con la regla).

Carrera entre una escritura heredada y la activación de un programa
- Revisión 1 SÍ tenía la carrera, en los dos órdenes (F5R-04, corridas de control sin el trigger de bloqueo): la clave
  foránea solo toma `FOR KEY SHARE` sobre la fila del atleta, que no choca con el `UPDATE` de una columna no clave; y el
  trigger de escritura, al ser la función STABLE, usaba la instantánea de la sentencia. Resultado: una escritura heredada
  podía confirmarse DESPUÉS de existir el programa (777 guardado con el programa ya creado).
- Revisión 2: `trg_lock_athlete_for_program` (BEFORE INSERT o UPDATE OF athlete_id, service_focus en `athlete_programs`)
  toma `FOR SHARE` sobre la fila del atleta cuando el enfoque es NUTRITION/BOTH. PostgreSQL bloquea la fila antes de
  ejecutar los triggers BEFORE ROW, así que: si la escritura va primero, la activación espera a que ella confirme (F5R-05,
  ≈5 s de espera, el dato se conserva y es anterior al programa); si la activación va primero, la escritura espera y al
  reanudarse ve el programa (comprobación VOLATILE = instantánea nueva) y se rechaza (F5R-06). El cambio de TRAINING a
  BOTH serializa igual (F5R-07). Ocho sesiones simultáneas sobre cuatro atletas terminaron sin interbloqueo (F5R-08).
- Garantía real: en READ COMMITTED (nivel por defecto de PostgREST; el navegador no puede cambiarlo), ninguna escritura
  heredada del navegador se confirma después de la confirmación de un programa NUTRITION/BOTH para ese atleta; las que
  entraron antes quedan guardadas y se leen. Límites: (a) con REPEATABLE READ o SERIALIZABLE la instantánea de la
  transacción no vería el programa; (b) los contextos de confianza (postgres, service_role, supabase_admin) quedan
  exentos de la regla de escritura, no del bloqueo; (c) cubre cualquier alta o cambio de enfoque en `athlete_programs`; no se comprobó que exista otra ruta que
  deje a un atleta con programa sin pasar por esa tabla; (d) la espera es corta pero real: una activación puede esperar a una transacción
  heredada abierta (en el navegador, un `update` de un solo statement); (e) probado con sesiones psql independientes y
  `pg_sleep`, no con carga de producción.
- Impacto de la propuesta sobre `athlete_programs`: solo un trigger BEFORE de bloqueo (sin columnas, datos, RLS ni
  privilegios nuevos). Es la parte que más conviene que revise quien apruebe la migración, porque toca una segunda tabla.

Pruebas (todas en `genesis-a25`, datos ficticios, solo local)
- `npm run lab:a25:coex` (servidor, sesiones Auth): 29/29. `npm run lab:a25:coexrev` (nuevo: actores × estados de programa,
  página antigua, concurrencia, control sin bloqueo): 32/32. Cubre atleta, coach Elite autorizado, coach Elite no asignado,
  coach IGNICION, coach Starter y Super Admin; sin programa, PENDING, TRAINING y NUTRITION/BOTH en SCHEDULED, ACTIVE, PAUSED,
  EXPIRED y CANCELLED; borrado del programa; página antigua con programa creado, cancelado y atleta.
- `npm run lab:a25:browser` (Chrome, escritorio y emulación móvil): 45/45 + 45/45 (corrida be2ce1f). Nuevos: alertas
  conservadas con programa (coach guarda, atleta las ve), histórico y exportables (descarga real de PDF y Excel, nombre,
  marca de histórico, solo lectura, después del plan vigente en el atleta), y el aviso de El Arquitecto cuando el servidor
  rechaza (08i recalibración con plan heredado guardado; 08j laboratorio de alimentos): sin afirmar que se guardó, datos
  intactos, pantalla recargada con el plan versionado. Se revisaron a mano las capturas.
- Regresión con la propuesta revisada instalada: A2.5 161/161, panel 33/33, editor 35/35, selftest 11/11. `npm run verify`:
  código 0.

Para revisar y aprobar la migración (nada de esto está hecho)
1. Revisar la propuesta revisión 2, en especial el trigger sobre `athlete_programs` y el uso de `FOR SHARE` con
   `SECURITY DEFINER` (para que el rol que activa el programa no necesite permiso de UPDATE sobre el perfil).
2. Confirmar que ninguna función edge ni RPC remota crea programas dentro de una transacción larga (la espera sería visible).
3. Decidir la etiqueta de alertas históricas si se quiere (requiere dato nuevo) y la importación/cutover de lo heredado.
4. Con autorización explícita: `git mv` a `supabase/migrations/`, aplicar primero en un entorno de revisión y repetir
   `lab:a25:coex`, `lab:a25:coexrev` y el recorrido de navegador contra él. Hasta entonces la API remota sigue aceptando
   las escrituras heredadas aunque la interfaz ya no las ofrezca.

Límites y pendientes
- Chrome con emulación móvil: no es un dispositivo real ni otros navegadores. Sin cuentas reales. Realtime desactivado en
  `genesis-a25` (los avisos de WebSocket 503 son esperados). Fixtures con plan ELITE fijado por SQL.
- La carrera se midió con sesiones de laboratorio; no se midió bajo la concurrencia real del proyecto remoto.
- Siguen abiertos: importación/cutover de datos heredados, autor = revisor, `VERSION_EXPIRED` por paso natural del tiempo,
  fuentes diferenciadas con referencia en F5.4, y `lab:up`/`lab:down` históricos incompletos (commit d6034b3).

## F5 — correcciones de revisión de eda5fb0 (14 noviembre 2026)

Estado: correcciones hechas y probadas SOLO en local (`genesis-a25`, datos ficticios, sin cuentas reales). La propuesta sigue
en `supabase/proposed-migrations/` (revisión 3), no está en `supabase/migrations/` y no se aplicó en ningún remoto. F5 sigue sin
terminar. Esta sección sustituye a la anterior donde se contradicen (función de consulta, niveles de aislamiento).

1. Alerta y herramientas predeterminadas
- Antes: sin `coach_customizations`, `ElArquitecto` mostraba como suyas la alerta «Regla Innegociable» (70 % de carbohidratos)
  y dos herramientas de ejemplo («Aquí va la teoría científica del coach…»), y `ClientProfile` las sembraba en el editor, de modo
  que guardar las convertía en instrucciones reales del coach.
- Ahora: sin personalizaciones guardadas no hay alertas ni herramientas (el atleta ve «El coach aún no ha añadido
  herramientas.» y el editor del coach muestra «No hay banners activos.»). Las alertas, herramientas y gráfica que el coach
  guardó de verdad se conservan, con y sin programa. Límite: una alerta guardada antes con exactamente el texto de ejemplo
  (id `def1`) es indistinguible de una escrita por el coach y se conserva; no se borró ni se migró nada.
- Probado en navegador (08k, 08l, 08m, 08c): con programa sin personalizaciones, sin programa sin personalizaciones, y con
  alertas guardadas con programa (08c) y sin programa (08m). Comprobación estática en `npm test` (`verify-write-result`).

2. Guardados sin filas
- Antes: `update().eq()` sin `.select()` no distinguía 0 filas; con RLS o un cambio de estado (p. ej. el atleta reasignado a
  otro coach con la pantalla abierta) se mostraba éxito y se actualizaba el estado local. La actualización posterior de
  `routine_status` en `handleUpdateBiometrics` ni siquiera se comprobaba.
- Ahora: `src/utils/writeResult.js` (`requireWrittenRow`) exige exactamente una fila y lanza `NoRowsError` si no; el error
  explícito del servidor gana. Aplicado a los guardados de nutrición y herramientas, al cambio de estado global del coach
  (`handleStatusChange`) y a las tres escrituras del atleta (biometría, estado posterior a auditoría, laboratorio de alimentos).
  Ante 0 filas: aviso «No se guardó nada…», sin éxito y sin tocar el estado local. Si la biometría se guardó pero el envío a
  auditoría no, se avisa del guardado parcial y se recarga. Sin tocar: `handleSaveProtocol` (entrenamiento, no es nutrición).
- Servidor (corrida 29f629 y la primera, b64186): guardado correcto, 0 filas (coach no asignado, anónimo, coach anterior tras
  una reasignación) y rechazo explícito FROZEN se distinguen con respuestas reales; casos límite de la función.
- Navegador: 08n coach con pantalla abierta y atleta reasignado (0 filas REALES por RLS: macros y cambio de estado); 08o y
  08p atleta con respuestas de 0 filas SIMULADAS con `page.route` (no hay forma de provocarlas con su propia sesión sin romper
  el inicio de sesión): la simulación quedó etiquetada así en el informe; 08q guardado correcto; 08i/08j rechazo explícito.

3. Función privilegiada (propuesta revisión 3)
- Hallazgo confirmado con sesión authenticated (F5X-00): con la revisión 2, un atleta pudo preguntar por SQL
  `private.athlete_has_nutrition_program(<otro atleta>)` y obtener `true`, mientras que por la tabla RLS no le dejaba ver ese
  programa. Causa: la función era SECURITY DEFINER con EXECUTE para authenticated (la necesitaba el trigger invocador) y la
  migración histórica 002b1 concede USAGE de `private` a authenticated.
- Corrección: `athlete_has_nutrition_program` ya no existe. `private.guard_athlete_legacy_nutrition()` pasa a SECURITY DEFINER
  (propietario `postgres`, `search_path` vacío, consulta `athlete_programs` en línea) y no tiene EXECUTE para public, anon ni
  authenticated; `lock_athlete_for_program()` igual. Contextos de confianza: como dentro de una función definidora
  `current_user` es el propietario, el rol del llamante se deduce del `SET ROLE` vigente (PostgREST usa authenticated o
  service_role) o, si no hay, de `session_user`; quedan exentos postgres, service_role y supabase_admin. Matiz: una función
  SECURITY DEFINER futura que escriba esas columnas se evaluaría por el rol del llamante (hoy ninguna lo hace).
- Probado (F5X-02 a F5X-05): authenticated, propio y ajeno, y también un coach, reciben «function … does not exist»; llamar
  la función de trigger directamente falla; privilegios/propietario/`search_path` verificados; la API sigue permitiendo a
  coach y atleta autorizados sin programa y bloqueando con programa; SET ROLE authenticated bloquea; SET ROLE service_role y
  la sesión directa postgres siguen exentos; la reinstalación no cambió ningún dato (mismo resumen de `athletes_profile`).
- Límites: authenticated conserva USAGE de `private` (histórico, no se cambió; 4 funciones de `private` con «nutrition» o
  «program» en el nombre son ejecutables por authenticated: son las RPC de lectura de A2.x, anteriores). No se probó supabase_admin
  (rol no asumible desde la sesión de laboratorio). El propietario debe ser un rol que ignore RLS (postgres en Supabase).

4. Concurrencia de la ruta real (`npm run lab:a25:conc`, corrida 390f6c, 19/19 registros)
- Sesiones psql independientes con `SET LOCAL ROLE authenticated` y reclamaciones JWT de coach o atleta; ambas sesiones del
  par con el mismo nivel de aislamiento; la primera retiene su transacción ≈4 s. La RPC `genesis_coach_activate_athlete_program`
  toma `FOR UPDATE` sobre la fila del atleta antes de insertar y luego la actualiza; el alta directa y TRAINING→BOTH usan el
  trigger de bloqueo. Orden de bloqueo: escritura heredada = fila del atleta; RPC = fila del atleta y luego programa; alta o
  cambio de enfoque directo = fila del atleta (FOR SHARE) y luego programa. Siempre primero el atleta.
- READ COMMITTED (garantía afirmada, 6 de 6 escenarios): escritura heredada primero → la activación (RPC, alta directa o
  cambio TRAINING→BOTH) espera ≈4 s, se aplica y la escritura queda guardada y es anterior al programa. Activación primero →
  la escritura heredada espera ≈4 s y se rechaza con GENESIS_NUTRITION_LEGACY_FROZEN, sin guardar nada.
- REPEATABLE READ (observado, NO es garantía en todas las rutas):
  - RPC: ambos órdenes terminan con error 40001 en el segundo (activación primero → falla la escritura heredada; escritura
    primero → falla la activación, que debe reintentarse). Nada heredado se confirma tras el programa.
  - Alta directa y cambio TRAINING→BOTH con la activación primero: la escritura heredada se CONFIRMÓ después de existir el
    programa (violación observada). Con la escritura primero: 40001 en la activación.
- SERIALIZABLE (observado): los 6 escenarios terminaron con 40001 en la segunda sesión (activación o escritura); no se observó
  ninguna escritura heredada confirmada tras el programa. Se observó solo en estos 6 órdenes y duraciones.
- Interbloqueos: 48 sesiones mezcladas en READ COMMITTED (escrituras de atleta y de coach, RPC, TRAINING→BOTH y toques de
  programa, 3 rondas × 4 atletas): 0 interbloqueos y 0 errores; en esas corridas no coincidió ningún rechazo FROZEN (el
  orden concreto lo decide el reparto de tiempos), así que esa prueba demuestra ausencia de interbloqueo, no los órdenes.
- Conclusión: la garantía queda afirmada únicamente en READ COMMITTED, que es el nivel de PostgREST para el navegador. En
  REPEATABLE READ existe una violación observada en las rutas directas (no en la RPC). Si se quisiera cerrarla, una opción es
  rechazar en el trigger las escrituras heredadas de roles no confiables fuera de READ COMMITTED; no se implementó ni se
  probó (decisión de producto/arquitectura pendiente).

5. Integración y evidencia (todo local)
- Servidor: `lab:a25:corr` 39/39 en la primera corrida (incluye el «antes» con fuga) y 36/36 y 3 omitidas al repetir;
  `lab:a25:coexrev` 32/32; `lab:a25:coex` 29/29; `lab:a25:conc` 19/19.
- Navegador Chrome (escritorio y emulación móvil), `lab:a25:browser`: 52/52 + 52/52 (corrida be1325c).
- Regresión: A2.5 161/161, panel 33/33, editor 35/35, selftest 11/11; `npm run verify` código 0.
- Pendiente con cuentas reales y otros dispositivos: nada de lo anterior se ejecutó con cuentas reales, otros navegadores ni
  un dispositivo físico; las respuestas de 0 filas del atleta en 08o/08p son simuladas.
- Siguen abiertos: aplicar la propuesta en un entorno de revisión (con autorización), decidir la medida para niveles de
  aislamiento no READ COMMITTED, etiquetado de alertas históricas, importación/cutover, autor = revisor, `VERSION_EXPIRED` por
  paso natural del tiempo, y `lab:up`/`lab:down` históricos incompletos (commit d6034b3).

## F5 — revisión 4: rechazo explícito fuera de READ COMMITTED (14 noviembre 2026)

Estado: implementado y probado SOLO en local (`genesis-a25`, datos ficticios). La propuesta sigue en
`supabase/proposed-migrations/` (revisión 4), no se movió a `supabase/migrations/` y no se aplicó en ningún remoto. F5 NO está
cerrada. Esta sección sustituye a la anterior en lo que respecta a REPEATABLE READ y SERIALIZABLE.

Decisión
- Brecha (revisión 3): en REPEATABLE READ una escritura heredada se confirmó después de un programa creado por alta directa o por
  cambio TRAINING→BOTH, porque la consulta del programa usa la instantánea de la transacción y no ve lo confirmado después.
- Opciones evaluadas: (a) elevar el aislamiento o bloquear más filas dentro del trigger: no es posible cambiar el nivel de una
  transacción ya iniciada ni ver filas posteriores a la instantánea; (b) tocar la fila del atleta desde la activación para forzar
  40001: modifica datos y dispara otros triggers; (c) rechazar de forma explícita. Se eligió (c), la más pequeña y reversible.
- Regla: cuando un rol NO confiable cambia de verdad `custom_macros` o `food_preferences`, no se ve ningún programa de nutrición y
  la transacción no está en READ COMMITTED, el trigger rechaza con `GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED` (P0001, con
  DETAIL y HINT) y no se guarda nada. Si el programa SÍ es visible, sigue ganando `GENESIS_NUTRITION_LEGACY_FROZEN`.
- Qué protege: solo cambios reales de esas dos columnas por roles no confiables (todo menos postgres, service_role y
  supabase_admin) en REPEATABLE READ y SERIALIZABLE. Qué NO toca: READ COMMITTED (sin cambios), escrituras que no cambian esas
  columnas (otras columnas, alertas en `coach_customizations`, mismo valor), lecturas, la RPC de activación, y los contextos de
  confianza.
- Consecuencias revisadas: el navegador (PostgREST, siempre READ COMMITTED) no se ve afectado y la interfaz no necesita mensaje
  nuevo; una conexión SQL directa de un rol no confiable en REPEATABLE READ o SERIALIZABLE ya no puede escribir esas columnas
  aunque el atleta no tenga programa (justificado: ahí no se puede garantizar la regla). La RPC de activación no escribe esas
  columnas. No existe ninguna función SECURITY DEFINER que las escriba; una futura se evalúa por el rol del llamante y bajo esos
  niveles recibiría este error. Los contextos de confianza se detectan igual que antes (SET ROLE vigente o `session_user`).
- Error documentado: `GENESIS_NUTRITION_LEGACY_ISOLATION_UNSUPPORTED`, SQLSTATE P0001, detalle «La escritura de custom_macros o
  food_preferences solo se admite en READ COMMITTED», pista «Repite la escritura en una transacción READ COMMITTED».

Pruebas de concurrencia (`npm run lab:a25:conc`, corrida d4240d, 45 registros, 0 fallos)
Sesiones psql independientes con `SET LOCAL ROLE authenticated` y reclamaciones JWT de coach o atleta; las dos sesiones del
par con el mismo nivel; la primera retiene ≈4 s si puede. Escenarios: RPC real `genesis_coach_activate_athlete_program` con
sesión de coach, alta directa en `athlete_programs` y cambio TRAINING→BOTH, en los dos órdenes y en los tres niveles (18).
- READ COMMITTED (sin cambios, 6/6): escritura primero → la activación espera ≈4 s, se aplica y la escritura queda guardada;
  activación primero → la escritura espera ≈4 s y se rechaza con GENESIS_NUTRITION_LEGACY_FROZEN, sin guardar nada.
- REPEATABLE READ, observado:
  - Escritura heredada primero (3 rutas): la escritura se rechaza de inmediato con ISOLATION_UNSUPPORTED (≈0,3 s) y no llega a
    retener nada; la activación se aplica sin esperar (≈0,1 s); estado final: sin macros, programa existe.
  - Activación primero: RPC → la escritura espera ≈4 s y termina con error 40001; alta directa y TRAINING→BOTH → la escritura
    espera ≈4 s y se rechaza con ISOLATION_UNSUPPORTED; estado final: sin macros, programa existe. La violación observada en la
    revisión 3 ya no se reproduce.
- SERIALIZABLE, observado: idéntico patrón en los 6 escenarios (RPC activación primero → 40001; el resto → ISOLATION_UNSUPPORTED).
  Las filas de RR y SER se registraron por separado y coinciden; no se asume que coincidan en otros escenarios.
- Alcance de la regla, por nivel (RR y SER): atleta y coach cambian `custom_macros` sin programa → ISOLATION_UNSUPPORTED y dato
  intacto; atleta con programa visible → FROZEN; reescribir el mismo `custom_macros`, cambiar `coach_note`, cambiar alertas,
  leer y activar con la RPC sin concurrencia → permitidos; `service_role` y sesión directa como postgres → permitidos (dato
  escrito). READ COMMITTED: escribe sin programa, FROZEN con programa.
- Interbloqueos: mezcla de 48 sesiones en READ COMMITTED sin interbloqueos y sin errores. No se mezclaron niveles distintos de READ
  COMMITTED en la prueba de interbloqueos ni se probaron más de 3 rondas.
- Límites de cobertura: duraciones fijas (≈4 s de retención), un coach y un atleta por escenario, una sola ejecución por celda; no
  se probó carga concurrente alta ni niveles mixtos entre las dos sesiones, ni el rol `supabase_admin`; el 40001 de la RPC es un
  error de serialización que el cliente debe reintentar, no una garantía propia de esta regla.

Seguridad y regresión (todo local)
- Función privada: `lab:a25:corr` (corrida d11b21: 36/36; el «antes» con la fuga se registró en la corrida b64186 de la revisión 3):
  authenticated, propio, ajeno y coach reciben «function … does not exist»; privilegios, propietario y `search_path` verificados;
  la detección del rol llamante y las excepciones (service_role y postgres exentos; SET ROLE authenticated bloqueado; super admin
  sin excepción) se comportan como se documenta en las rutas probadas.
- Alertas reales y exportables históricos conservados: navegador 52/52 + 52/52 (corrida b83d082), incluidos 08c, 08m (alertas),
  08g y 08h (exportables).
- Servidor: `coex` 29/29, `coexrev` 32/32, `conc` 45/45, `corr` 36/36. Regresión: A2.5 161/161, panel 33/33, editor 35/35,
  selftest 11/11. `npm run verify`: código 0.
- Sin probar: cuentas reales, otros navegadores, dispositivo físico, el proyecto remoto, supabase_admin, otros niveles o rutas
  de escritura que no estén en las listas anteriores. No se afirma garantía fuera de lo probado.

Pendiente: decisión de producto/revisión de la propuesta (ahora con el rechazo de aislamiento), aplicación en un entorno de
revisión con autorización explícita, etiquetado de alertas históricas, importación/cutover de lo heredado, autor = revisor,
`VERSION_EXPIRED` por paso natural del tiempo, y `lab:up`/`lab:down` históricos incompletos (commit d6034b3).

## F5 — revisión 5: preparación para un entorno de revisión (14 noviembre 2026)

Estado: hecho y probado SOLO en local (`genesis-a25`, datos ficticios). La propuesta sigue en `supabase/proposed-migrations/`
(revisión 5), sin moverse a `supabase/migrations/` ni aplicarse en remoto. F5 NO está cerrada. Plan completo y tabla de
observado/supuesto: `docs/GENESIS_F5_REVIEW_ENV_PLAN.md`.

- Rutas: `athlete_programs` solo la escribe la RPC definidora de activación (el acceso directo de `authenticated` lo corta RLS:
  INSERT rechazado, UPDATE/DELETE 0 filas). `custom_macros`/`food_preferences` solo las escribe el navegador (rol no confiable).
- Hallazgo: con un propietario de las funciones que NO ignora RLS la guarda falló en abierto (escrituras con programa guardadas).
  Revisión 5: precondición al inicio de la migración (aborta sin dejar nada si el instalador no ignora RLS o le faltan privilegios).
  Comprobaciones de solo lectura: `tools/local-lab/a25/f5-install-checks.sql` (27 filas: 26 OK + 1 informativa).
- Hallazgo del laboratorio: `authenticated` y `anon` tienen privilegios de escritura sobre `athlete_programs` (la migración 002b6d
  dejaba solo SELECT); solo la RLS los frena. Pendiente comprobar el entorno real (C13).
- 40001: PostgREST usa READ COMMITTED (sonda local); sin reintento automático (RPC no idempotente); mensajes claros para 40001/40P01,
  aislamiento no soportado y programa abierto ya existente (`writeResult.js`, `npm test`).
- Resultados locales: `lab:a25:install` 31/31, `corr` 36/36 (d234ba), `coex` 29/29 (befc0d), `coexrev` 32/32 (cfacc2),
  `conc` 45/45 (b6a11a), `npm run verify` código 0. No se repitió la prueba de navegador (cambios de UI solo en mensajes de error).
- Abierto: aprobación de la propuesta, identidad real del entorno de revisión y de la beta de Netlify, grants y timeouts del remoto.

### F5 — ajuste final del plan de revisión (14 noviembre 2026)

Cambios solo documentales y de pruebas locales; la propuesta no cambió (sigue en `proposed-migrations/`, sin aplicar; F5 NO cerrada).
- Verificado: un proyecto vacío NO se reconstruye con las migraciones actuales (ninguna crea `users_master`, `coaches_profile`,
  `athletes_profile`, `daily_logs`, `athlete_daily_metrics` ni el tipo `b2b_tier`; la primera migración falla en una base vacía
  desechable local). Opciones de entorno remoto y bloqueos: `docs/GENESIS_F5_REVIEW_ENV_PLAN.md` §4.2. Hoy no hay entorno remoto
  aislado disponible; falta autorizar la lectura del esquema del entorno real o aportar un esquema base verificado.
- Integridad en tres momentos (A antes de instalar = B justo después; C/D alrededor de pruebas que escriben, no comparables con A/B).
- Reversión en dos opciones distintas (desactivar el disparador vs. reversión completa) con `f5-reversal-checks.sql` (modos
  `disabled` y `full`); repetir comprobaciones de propietario/RLS/privilegios ante cualquier cambio de propietario, permisos o restauración.
- Identificación del entorno por tres fuentes independientes (ref, conexión, URL pública); el recuento de usuarios no prueba identidad.
- Nombre definitivo de la migración: no se elige hasta comparar el historial remoto (repositorio: 55 migraciones, última 20261031000001).
- Pruebas locales: `lab:a25:install` 43/43 (corrida 86da42; incluye F5I-01d, F5I-10 y F5I-11). Las demás suites no cambiaron de código afectado.

### F5 — auditoría de solo lectura del remoto (14 noviembre 2026)

Autorizada la lectura de metadatos/esquema sin datos; ejecutada solo con consultas de catálogo y listados. Nada creado ni modificado en el
remoto; propuesta sin aplicar; sin `db push`. Detalle: `docs/GENESIS_F5_REMOTE_AUDIT.md`; plan actualizado en `docs/GENESIS_F5_REVIEW_ENV_PLAN.md` §4.11.
- Proyecto: 1 organización, 1 proyecto (`Genesis Suite`, `kfcp…putm`, PostgreSQL 17.11), sin ramas; el enlace del CLI local coincide.
- Migraciones: 55 remotas = 55 locales por versión y nombre, mismo orden (contenidos sin comparar).
- Remoto: `postgres` sin superusuario y con BYPASSRLS, propietario de todo en `public`/`private`; `authenticated`/`anon` sin INSERT/UPDATE en
  `athlete_programs` (el laboratorio local era más permisivo); timeouts 8 s; READ COMMITTED.
- Beta de Netlify: el bundle público embebe el ref de `Genesis Suite`, el único proyecto: no hay base separada. Falta confirmar qué usa `main`
  y las variables por contexto en Netlify (sin leer secretos).
- Volcado de solo esquema: evaluado (contenido, dependencias de `auth`/`storage`/`realtime`, protección fuera de Git), NO ejecutado: exige crear un
  proyecto nuevo y una credencial de lectura, no disponibles. No se da por supuesta la portabilidad.


## F5 — alineación del laboratorio con el remoto y paquete de integración (14 noviembre 2026)
- Solo se ajustó `genesis-a25` (privilegios): `athlete_programs` (`anon` nada, `authenticated` solo SELECT), `athletes_profile` (`authenticated`
  SELECT+UPDATE, `anon` nada) y el EXECUTE de las 29 funciones públicas (ACL idéntica al remoto en las 88 funciones). Script
  `tools/local-lab/a25/align-remote-privileges.sql`, ejecutado y comprobado por `lab:a25:up`. Huella de catálogo de solo lectura:
  `tools/local-lab/a25/f5-catalog-fingerprint.sql`. Detalle, diferencias que siguen (18 cuerpos de función, privilegios de 23 tablas ajenas,
  esquemas `auth`/`storage`/`realtime`) y límites en `docs/GENESIS_F5_ALIGNMENT.md`. No se afirma equivalencia total del esquema.
- Pruebas con el laboratorio alineado: install 43/43, corr 36/36, coex 29/29, coexrev 32/32, conc 45/45, base 20/20, f53 14/14, f54 12/12,
  navegador 104/104 (una corrida previa dio 93+1 FAIL por un tiempo de espera de login no reproducido). Cinco comprobaciones cambiaron de expectativa
  (privilegio denegado en vez de RLS/0 filas); no cambió el comportamiento de la propuesta. La tanda lanzada por duplicado se descartó.
- Paquete de integración: `docs/GENESIS_F5_INTEGRATION_PACKAGE.md` (versión/nombre `20261113120000` posterior a las 55 remotas; precondiciones, orden,
  verificación posterior, reversión en dos opciones). La propuesta NO se movió ni se aplicó. Remoto: solo `select` al catálogo.
- F5 sin cerrar. Siguiente paso exacto: aprobación/revisión de la revisión 5 y decidir el entorno (proyecto de revisión nuevo + credencial de lectura, o
  uso expreso del proyecto real con su plan), más confirmar qué usa Netlify `main`.


## F5 — últimos ajustes para el cierre local (14 noviembre 2026)
- `align-remote-privileges.sql` ahora identifica las 29 funciones por firma completa (iguales a las del remoto), rechaza ausentes/duplicadas/inesperadas, exige
  `genesis.align_target = 'genesis-a25'` (lo fija solo `lab:a25:up`), corre en una transacción y comprueba privilegios efectivos (PUBLIC y herencia) de
  `athlete_programs`, `athletes_profile` y cada función modificada; si falla, revierte y `lab:a25:up` no dice «listo». Pruebas `lab:a25:align` 26/26.
- `GENESIS_F5_INTEGRATION_PACKAGE.md` corregido: el Super Admin desde el navegador NO está exento (prueba F5I-12; install 45/45); 40001/40P01 se describen
  solo como lo observado (no se afirma imposibilidad; mensaje claro, sin reintento automático).
- Repetidas: install 45/45, align 26/26, corr 36/36, coex 29/29, coexrev 32/32, conc 45/45, selftest 11/11. Pendiente sin investigar: el tiempo de espera
  intermitente de inicio de sesión en el navegador (una de dos corridas). Remoto: sin cambios (esta tanda no lo consultó). F5 sin cerrar.


## F5 — checkpoint local y preparación de integración (15 noviembre 2026)
- **Estado de la coexistencia de nutrición: implementada y probada en laboratorio; revisión de integración y validación remota pendientes.** F5 completa no está cerrada.
- Resumen de integración (commits y archivos, divergencia con `origin/beta` con conflictos previstos en `package.json` y este documento, propuesta y precondiciones, diferencias con el remoto, pruebas
  aprobadas y pendientes, secuencia recomendada): `docs/GENESIS_F5_INTEGRATION_SUMMARY.md`.
- Timeout de login del navegador: **no reproducido** (5 corridas posteriores 104/104; sonda de 45 inicios de sesión sin 429; 0 errores y 0 reinicios en Auth); sigue como intermitente pendiente.
  El arnés ahora informa ruta y aviso visible si vuelve a ocurrir.
- `genesis.align_target` documentado como guarda contra errores accidentales, dependiente de la comprobación del contenedor (`docs/GENESIS_F5_ALIGNMENT.md` §6).


## F5 — comparación con beta y rebuild tras `git fetch` (15 noviembre 2026)
- Cabezas: `main` `df96a09`, `beta` `6764bbc`, `rebuild/core-architecture` `7b643c6` (ancestro de esta rama). Por contenido, todo lo de los 5 commits de beta ya está en esta rama
  (9 archivos idénticos; `package.json` y continuidad de beta son subconjuntos); solo falta `CLAUDE.md`, excluido a propósito y sin efecto en la ejecución de la beta. Diff a incorporar frente a `rebuild`:
  49 archivos (11 producto/config, 31 pruebas y laboratorio, 6 documentos, 1 propuesta SQL), 0 migraciones; propuesta fuera de `migrations/`, sin `.lab/` ni secretos. Detalle y siguiente paso en
  `docs/GENESIS_F5_INTEGRATION_SUMMARY.md` §7–§9. Sin cambios de código ni pruebas nuevas. F5 sin cerrar.


## F5 — ajustes de revisión de la rama publicada (15 noviembre 2026)
- **NutritionVersionsPanel: seleccionada ≠ efectiva.** `plan.active_version_id` solo marca la versión SELECCIONADA. El panel ahora consulta la autoridad del servidor
  (`genesis_get_effective_nutrition_plan`, `p_day_type = EVERY_DAY`) en `loadCoachState` (campo `effective`) y traduce su `state` con `describeSelection`: efectiva («vigente ahora según el servidor»),
  futura (`VERSION_SCHEDULED`), vencida (`VERSION_EXPIRED`), programa no efectivo (`PROGRAM_*`, con motivo), vigente sin comidas para el tipo de día consultado, y **datos no disponibles → «seleccionada; no se pudo
  comprobar su vigencia ahora»** (sin inventar estado; también si la respuesta corresponde a otra versión). La insignia «Vigente» exige `EFFECTIVE`; si no, «Seleccionada» (+ «Futura»/«Vencida»). Textos «seleccionar como vigente» y «Versión vigente» retirados.
  Un fallo de la RPC no rompe el panel. Pruebas: `verify-nutrition-plan-service` (seleccionada y efectiva, futura, vencida, 6 estados de programa, sin respuesta, otra versión, sin selección, y que el panel no vuelve a llamar «vigente» a la sola selección);
  laboratorio F5.4 43/43 con F54-13 (versión futura real: el servidor da `VERSION_SCHEDULED` y el atleta no recibe plan) y F54-14 (programa pausado: `PROGRAM_PAUSED`); navegador 104/104 (05d actualizado). **Límite:** «vencida» no puede crearse por la API (seleccionar una versión vencida se rechaza); solo está probada con la respuesta simulada del servidor; sigue pendiente la prueba por paso natural del tiempo.
- **lint-changed / verify.** Si falta `origin/beta` el script ahora **falla** (código 1, mensaje claro con `git fetch origin beta`) en lugar de revisar solo lo no confirmado y aprobar. Se documenta en el propio script que los `.mjs` se pasan a ESLint pero la configuración solo aplica las
  reglas a `**/*.{js,jsx}`: para `.mjs` ESLint **solo analiza la sintaxis** (comprobado: un `.mjs` con variable sin usar o no definida pasa; uno con error de sintaxis falla). Prueba `verify-lint-changed` (repositorios temporales: sin referencia con y sin cambios confirmados, con referencia, y comprobación de que la prueba falla con el script anterior); añadida a `npm test`.
- **`lab:up` / `lab:down` históricos.** Documentados en el propio código como INCOMPLETOS: `lab:up` solo comprueba Docker (y ahora lo dice al ejecutarse); `lab:down` ejecutaría `supabase stop` con `project_id = genesis-local-lab` (podría detener el laboratorio histórico) y ahora **se niega salvo `LAB_DOWN_CONFIRM=genesis-local-lab`**; se probó sin la variable (no hace nada, el laboratorio histórico siguió con sus 10 contenedores). No se ejecutó stop ni se alteraron datos. Prueba `verify-lab-scripts`, añadida a `npm test`.
- Estado: `verify` OK. Pendientes y F5 sin cerrar como antes.

## F5 — avance autónomo y cierre local (18 noviembre 2026)
- Estado: **lista localmente para revisión de integración; revisión de integración y validación remota pendientes.** F5 NO está cerrada; la beta NO está lista; la propuesta SQL (revisión 5) sigue fuera de `supabase/migrations/` y sin aprobar; está instalada y probada en el laboratorio local `genesis-a25` y NO aplicada en remoto (consulta de solo lectura del 18 nov 2026: 0 disparadores, 0 funciones de la propuesta, 55 migraciones, última `20261031000001`).
- Rama `integration/f5-2-a25`; remoto de la rama `136d47d`; locales sin publicar: `d17abf6` (falso éxito de `handleApproveRoutine`), `102f185` (pantalla antigua del coach al activarse un programa con nutrición; lectura fallida o sin fila tras activar ⇒ `null` y sin escrituras),
  `f229a75` (`lint-changed` con `LINT_CHANGED_BASE`) y el commit documental con el balance F5.1–F5.4.
- Pruebas: `npm run verify` OK; `verify-coach-nutrition-gate`, `verify-write-result`, `verify-lint-changed`; navegador `genesis-a25` 112 PASS / 0 FAIL (corridas b667e9b y b838b85; esta última con el código final); el control con el código anterior falla 08r, 08s y 08t. Solo Chrome (escritorio y móvil simulado).
- Balance, clasificación A/B/C/D y decisiones detenidas: `docs/GENESIS_F5_INTEGRATION_SUMMARY.md` §11. Siguiente paso: que ChatGPT y Diego decidan las decisiones (A), el entorno de revisión remoto (B) y la aceptación con cuentas reales (C) conforme al mapa maestro.

## F5 — sincronización del plan efectivo y alcance de F5.4 (18 noviembre 2026)
- Estado: hecho y probado SOLO en local (`genesis-a25`, Chrome escritorio y móvil simulado). F5 NO está cerrada; la beta NO está lista; sin validación remota ni con cuentas reales.
- F5.3: `src/utils/revalidation.js` + `NutritionEffectivePlan` + `ElArquitecto`: revalidación del plan efectivo por consulta al servidor (volver a la pestaña con 20 s mínimos, red recuperada, cada 5 min con la pestaña visible, botón «Actualizar»); fallo de red conserva lo último y avisa; sin autorización se retira el plan; la puerta del plan versionado se relee y recarga el perfil solo si cambió; limpieza al desmontar.
  Commit `91c831c`. Pruebas: `verify-revalidation`; navegador 08v–08z, 122 PASS / 0 FAIL (control con los componentes anteriores: 114 PASS / 8 FAIL). Decisión detenida: ¿sincronización en vivo con Realtime? (A mantener revalidación, B Realtime con cambio de publicación remota, C intervalos más cortos).
- F5.4: sin extensión implementada; el registro de evidencia y los tiempos captura/recepción/consumo no existen como datos (registro diario de 5 espacios fijos, un sello de servidor por día, sin vínculo con las comidas del plan); depende de F6.2/F6.4/F6.5/F8.2/F8.5. Detalle y condiciones para cerrar en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md`.
- Corrección: la propuesta SQL se instaló y probó en el laboratorio local; no está aplicada en remoto (consulta de solo lectura del 18 nov). Commit `83d3b73`.

## F5.3 — endurecimiento de la sincronización y propuesta de contrato F5.4 (18 noviembre 2026)
- Estado: hecho y probado SOLO en local (`genesis-a25`, Chrome escritorio y móvil simulado). F5 NO cerrada; beta NO lista; sin validación remota ni con cuentas reales.
- Revalidación con intento posterior único (sin solapes ni actividad oculta); aviso de cambios heredados sin guardar (sin escrituras ni borradores); clasificación de errores de lectura con respuestas reales (`lab:a25:readerr` 15/15); navegador 128 PASS / 0 FAIL (`b1ec35f`).
- F5.4: propuesta de contrato en `docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` (sin esquema ni cambios al mapa); decisiones pendientes listadas en su §8. Detalle en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md` §5.

## F5.3/F5.4 — consolidación del 19 noviembre 2026
- Corrección documental: donde el checkpoint F5.3 decía «latencia de hasta 20 s / 5 min / inmediata» se sustituye por la distinción **intento frente a respuesta** (`docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md` §6): los intervalos fijan cuándo se INTENTA consultar, no cuándo llega la respuesta; sin promesa de latencia. Contraste con el mapa: F5.3 no exige inmediatez; se mantiene la revalidación por consulta (sin Realtime ni cambio de intervalos).
- Vencimiento por paso real del tiempo reproducido en `genesis-a25` (`npm run lab:a25:expiry`; runs `xe9ff0e` versión y `xfce340` programa): el servidor devolvió `EFFECTIVE` antes y `VERSION_EXPIRED` / `PROGRAM_EXPIRED` al cruzar el límite; la pantalla siguió mostrando el plan hasta su siguiente consulta y después dejó de mostrarlo como vigente. Sin simular la RPC ni cambiar el reloj; eventos de navegador simulados. Detalle y límites en `docs/GENESIS_F5_SYNC_Y_EVIDENCIA.md` §6.3.
- Realtime remoto (solo lectura): la publicación `supabase_realtime` solo contiene `chat_messages` y `system_notifications`. F5.4 preparada para decisión con la opción B como dirección provisional y orden de decisiones D1–D4 (`docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §10). F5 NO cerrada; beta NO lista.

## F5.4 — propuesta actualizada y checklist de revisión aislada (20 noviembre 2026)
- Propuesta F5.4 con las decisiones de diseño de Diego (1 a N comidas, `daily_logs` como fuente, históricos de cinco espacios legibles), inventario de dependencias de `discipline_metrics`, transición por etapas y nueva D5 (cierre de la escritura directa a `daily_logs`): `docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §10–§13. Sin esquema, RPC, purga ni cambios al mapa.
- Checklist de revisión aislada (solo preparado): `docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md`. Vencimiento por consulta periódica **sin eventos manuales** comprobado en `genesis-a25` (run `xfd6186`: visto 209 s tras el límite, consultas cada 300 s). F5 NO cerrada; pendiente de revisión aislada.

## F5.4 — D5 y D3 listas para decisión (20 noviembre 2026)
- `docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §14–§16: D5 (RPC como única vía; recomendación de revocar `INSERT`/`UPDATE` de `authenticated` sobre `daily_logs`; `discipline_metrics` condicionada a que `main` deje de usarla), D3 (matriz por rol y plan; permiso explícito de evidencia inexistente) y plan local para F6. D4 sigue pendiente.
- Checklist de revisión aislada con autorizaciones P0–P4 separadas (`docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` §8). Sin cambios de esquema, RPC, permisos, purga ni mapa. F5 NO cerrada; pendiente de revisión aislada.

## F5.4 — D5 validada en laboratorio, D3-a y P0 parcial (20 noviembre 2026)
- D5: `npm run lab:a25:d5` (59/0) y `lab:a25:d5browser` (7/0) en `genesis-a25`; solo REVOKE rompe la RPC (`SECURITY INVOKER` por 002B6.C.3.A); candidato A2 (RPC `DEFINER` + REVOKE) funciona y se revierte con catálogo idéntico. Pendiente tu decisión; nada aplicado fuera del laboratorio. `discipline_metrics` fuera.
- D3-a documentada como contrato para F6 (`docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §17). P0 parcial: ambos builds publicados usan el proyecto `kfcprkjhlcimdfcxputm`. D4 pendiente. F5 NO cerrada; pendiente de revisión aislada.

## F5.4 — veredicto de A2 y P0 completo (20 noviembre 2026)
- A2 (RPC `DEFINER` con `search_path` vacío + REVOKE) revisada: **apta para revisión aislada** (`docs/GENESIS_F5_4_PROPUESTA_CONTRATO.md` §14.7; `npm run lab:a25:d5auth` 37/0). Ajuste: no restaurar el `search_path` original. SQL candidato solo en `tools/local-lab/a25/`. P0: despliegue inmutable `6a8cdd9651901500087ee208` ↔ proyecto `kfcprkjhlcimdfcxputm`. Siguiente encargo y autorizaciones en `docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` §10. D3-a contrato F6; D4 pendiente. F5 NO cerrada.

## F5 — P1 ejecutada (20 noviembre 2026)
- Proyecto Supabase de revisión `genesis-f5-review` (`tmavvpogmyhecocmhrtz`) creado y verificado (`docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` §11). Sin esquema, datos, SQL ni cambios en Netlify o el proyecto actual. F5 NO cerrada; pendiente P2/P3a.


## F5 — P2 por catálogo y plan de reconstrucción (20 noviembre 2026)
- P2 resuelta sin credencial: manifiestos de catálogo fuera de Git; migraciones 55/55 por versión y nombre, 54/55 por contenido (BOM); **el esquema base (20 tablas, 4 enums) no está versionado**; plan por estado desde `genesis-a25` y siguiente autorización P3-base (`docs/GENESIS_F5_CHECKLIST_REVISION_AISLADA.md` §12–§13). Sin cambios en el proyecto actual, Netlify ni `.env.local`. F5 NO cerrada.


## F3.4 — identidad de acceso aprobada (27 noviembre 2026)
- Entrada rediseñada con identidad negro/blanco/amarillo eléctrico, figura ascendente sobre base de código, SVG y favicon; mensaje «El cambio empieza contigo», ES/EN, móvil y movimiento reducido. Marca interna del coach conservada. Verificación: `npm run verify`; `tools/review/access-brand-browser.mjs` comprueba escritorio/móvil, ES/EN, etiquetas, enlaces de registro, error de login y recuperación mediante respuestas simuladas (sin cuentas reales ni escrituras de producción). No sustituye aceptación de Auth real. Próximo paso: aceptación visual del usuario en la URL original tras publicación desde main.

- F3.4, ajuste posterior: círculo de carga de SecurityScreen y texto de validación de acceso con el verde eléctrico #dfff00 aprobado. Movimiento reducido respetado. Verificación: npm run verify; sin cambios en autenticación. Próximo paso: comprobar el ingreso en la URL original.


## F3.4–F3.5 — firma de plataforma, cargadores y consola administrativa (27 noviembre 2026)
- Decisión de Diego: avatar y logo del coach conservados; firma discreta «Tecnología Genesis OS» en todas las rutas autenticadas, ocultable por coach Élite para él y sus atletas. Downgrade vuelve a mostrarla. RPC `genesis_platform_signature` resuelve identidad y vínculo en servidor; tabla privada `coach_platform_signature`, RLS y sin acceso directo de clientes. Migración de producción `20261128040044_platform_signature.sql`; mismo SQL en revisión con versión `20261128035227` generada por MCP, no reaplicar por diferencia de timestamp.
- Cargador compartido verde eléctrico #dfff00 en paneles, ajustes, ficha, chat, Trainer Pro y Arquitecto; comprobado el color computado después de la validación. Logo nuevo en accesos públicos, registro, alta, cabecera general y admin, sin reemplazar los assets de entrenadores.
- Super Admin: «Resumen / Atletas / Ajustes»; se sustituye el roster VIP estático con CEO-PRO por directorio real, búsqueda y filtro por coach; «Red Global» se mueve a panel inferior de mensajes reutilizando Chat/Broadcast. Analítica de coaches activos con cantidades y porcentajes B2C, alias de plan normalizados, categorías sin plan, filtro B2B y acceso desde barras al directorio; se excluyen perfiles auxiliares de administradores del conteo. Fecha real del corte y actualización manual; errores de consulta muestran reintento.
- Evidencia: `npm run verify`; `scripts/verify-admin-analytics.mjs`; navegador con Auth/PostgREST reales en revisión (coach Élite, atleta, otro coach y admin): siete rutas con firma e imagen del coach, ocultación/restauración, persistencia, herencia al volver a ventana, aislamiento, filtros, vacíos, chat minimizar/reabrir/cerrar y móvil sin desbordes ni excepciones JS. Mensaje directo entre fixtures persistió tras recarga. SQL transaccional verifica sesión, cuenta activa, Élite, herencia, aislamiento, downgrade y permisos privados. No se ejercieron eliminación/suspensión de cuentas de clientes ni publicación de mensajes a personas reales.
- Próximo paso: aceptación visual de Diego en la URL original, especialmente tamaños de firma y panel inferior. No implica cierre global de F3/F5/F6 ni de la aceptación alojada del recorrido completo.
- Limpieza de este lote: cuatro identidades de prueba, su programa y el mensaje de prueba retirados del proyecto aislado; verificado que quedan 0 cuentas con la etiqueta de este ensayo.


## F3.4 — alcance de paletas y transiciones (27 noviembre 2026)
- Regla confirmada por Diego: acceso, registro de atleta, registro de coach y recuperación usan siempre negro/blanco/verde eléctrico; la paleta editable corresponde a Super Admin y coaches Élite. Los atletas heredan la del coach Élite; los demás coaches conservan la estándar. Logo/avatar/fondo propios y firma ocultable se conservan.
- ThemeProvider ahora está dentro del router y separa la identidad pública del tema de trabajo. La selección existente del administrador se comparte con chat y controles en las demás rutas; el selector ES/EN, botones y cargadores consumen los colores de la paleta con tinta de contraste. Se espera a resolver el tema antes de mostrar contenido privado para evitar un destello de otra paleta. Marca de agua administrativa centralizada, sin doble render.
- Los registros públicos se unifican con la entrada. Women's Performance deja de imponer violeta local en su contenido y usa las mismas variables. Se conservan los colores semánticos de estados, datos y logotipos oficiales.
- Evidencia: `npm run verify`; `tools/review/palette-transitions-browser.mjs`, 89 comprobaciones de paletas/transiciones con servicios reales del proyecto aislado: cuatro estados públicos, coach no Élite sin editor, seis paletas en cuatro rutas de coach, seis de atleta y cuatro transiciones de admin. Revisión adicional de botones/contraste de Women's en las seis paletas. Móvil sin desbordes y sin excepciones JS. Sin migraciones ni cambios a datos de clientes de producción.
- Próximo paso: aceptación visual de Diego en la URL original al escoger tema, cambiar idioma y recorrer acceso/registro/panel/chat. La matriz no representa cierre de todas las funciones ni de la beta completa.
- Cierre del lote: contraste de escritura y cabecera del chat claro revisados en navegador; cuatro fixtures y su programa retirados del proyecto aislado (0 restantes).


## F1.2 / F3.4 — fotos iniciales opcionales y estadísticas en General (27 noviembre 2026)
- Solicitud de Diego: permitir omitir fotos del cuestionario sin bloquear el alta. Acción «Omitir por ahora» (o conservar las vistas parciales), confirmación accesible con mensaje firme sobre constancia, cancelación/Escape, resumen en términos y reanudación del borrador. La ausencia de fotos no se convierte en indicador de compromiso. Se conservan el peso inicial y los datos; no se inventan imágenes, no se borran registros anteriores.
- Contrato de servidor: Edge `genesis-athlete-boundary` exige `photosDeferred: true` cuando faltan vistas y rechaza valores mal formados. `complete_athlete_onboarding` admite 0–3 fotos manteniendo sesión/rol/estado, bloqueo de fila, código/plan autorizado, consentimiento legal, ownership, vista, rutas distintas y existencia de cada objeto presente. Notificación al coach con conteo real. Migración producción `20261128043801_optional_onboarding_photos.sql`; revisión `20261128043106`. Normaliza CRLF antes de modificar guardas puntuales; no sustituye lógica de invitación ni privilegios. Edge prod v6 y revisión v2 con el mismo artefacto.
- Ficha del coach: estadísticas e historial completos pasan de Entreno a General, sin duplicación. Seguimiento abre `tab=overview`. Entreno conserva edición/aprobación. General muestra conteo visual inicial; la galería diferencia vista no compartida de imagen no disponible y no dibuja imágenes rotas. Los selectores históricos de pruebas de informe se adaptan a General; no se ejecutó toda la batería Docker de esos scripts.
- Evidencia: `npm run verify`; `tools/review/optional-photos-contract.mjs` contra Auth/Storage/Edge reales del aislado (alta con 0,1,3 fotos; bandera explícita y términos requeridos; rechazo de dato mal formado, objeto inexistente y foto ajena; peso inicial y notificación exactos). `tools/review/optional-photos-browser.mjs`: recorrido real sin fotos, cancelar/Escape, móvil, borrador tras recarga, términos, finalización y estadísticas solo en General; galería 0/3 sin excepciones JS. Prueba visual en `.lab/optional-shots/`.
- Los archivos de prueba son inmutables para clientes: la limpieza se realiza con el ciclo de vida administrativo del entorno aislado, no con borrado SQL de Storage. Se retiraron los seis atletas y los cuatro objetos de este ensayo por esa frontera; el coach de prueba se retira al cerrar. Próximo paso: aceptación de Diego en la URL original al registrar un atleta y abrir General.
- Limpieza final confirmada: 0 identidades de este ensayo en revisión; cuatro objetos retirados mediante el ciclo de vida administrativo.

## F3.4 / F5 — estadísticas compactas, avisos y revisión de objetivos (28 noviembre 2026)
- Autorización de Diego: estadísticas compactas y desplegables; corrección de notificaciones y contraste; confirmó expresamente el flujo de cambio de objetivo con aprobación del coach y el acceso Élite con texto/destino configurables.
- General: «Estadísticas e historial» es ahora una tarjeta cerrada al entrar, del mismo ancho que la ficha. Se carga el informe al expandirla, mediante clic o teclado. No se duplica en Entreno ni se altera el historial. Se actualizaron los selectores de las pruebas mantenidas; no se ejecutó toda la batería Docker histórica.
- Notificaciones: se conserva `system_notifications`, sus RLS y el motor push con fencing/reintentos. Campana en portal visible, destinos por rol/recurso, confirmación de lecturas, error explícito conservando últimos datos, actualización Realtime y recuperación por foco/sondeo. Eventos para auditoría/aprobación de rutina, estado/fechas del programa, mensajes privados, revisión/selección nutricional y reapertura de encuesta. Mensajes push genéricos, sin copiar el contenido privado del chat ni respuestas de salud. Las acciones del propio destinatario no le generan un aviso a sí mismo.
- Diagnóstico real: compilación Netlify sin clave pública VAPID; cola sin despacho periódico. Se recuperó la clave pública original, sin rotar suscripciones ni extraer la privada. Se configuró el despachador cada minuto con `pg_cron`, credencial en Vault y llamada HTTP en memoria, sin depositar cabeceras descifradas en `pg_net`. No se invoca la Edge cuando no hay trabajos disponibles; se reutiliza `genesis-push-delivery`. El servicio aceptó los dos avisos que estaban pendientes (2 entregas, 0 errores); esto no demuestra recepción visual en cada dispositivo. El permiso del navegador sigue siendo necesario.
- Élite: Ajustes → Identidad visual → Acceso de tu marca. Texto de hasta 60 caracteres; firma original, Instagram (usuario validado; URL construida en servidor) o Mensajes (`/chat`). Se hereda por vínculo real del atleta, conserva el interruptor visible/oculto y restaura Genesis al dejar Élite. No altera avatar/logo/fondo ni envía mensajes automáticamente; el acceso abre el canal existente.
- Encuesta: preferencias históricas como grupos y nombres de alimentos en español, reutilizando el catálogo del Arquitecto; no se presenta JSON. Contraste: superficies neutras compartidas, etiquetas y unidades con pares de color explícitos; colores semánticos oscurecidos en paleta clara, sin imponer la paleta de acceso sobre las marcas.
- «Estado global del protocolo» sigue gobernando `routine_status` (NEW / PENDING_AUDIT / APPROVED), entrenamiento y parte de nutrición heredada. Se explica su alcance en pantalla. No se utiliza para cambios de objetivo.
- Nuevo contrato: General → Cambio de objetivo → motivo obligatorio del coach asignado → evaluación del atleta (objetivo, datos físicos actuales, lesiones, gustos, alergias, disponibilidad y comidas) → revisión con indicaciones → aprobar/no aprobar/cancelar. Bloqueo por revisión y una sola solicitud abierta. Antes de aprobar, el objetivo vigente no cambia. Al aprobar solo cambia la meta del perfil y se incorpora una nueva revisión nutricional para el prellenado existente; la dieta seleccionada, rutina, programa, mediciones iniciales y fotos se conservan. Los datos físicos nuevos quedan como evaluación histórica, sin sustituir la línea base. Las fotos siguen siendo opcionales.
- Persistencia privada y sin escrituras directas de clientes. Solo coach asignado activo solicita/decide; el atleta responde su propia solicitud y no puede editar directamente la meta de un perfil ya dado de alta. El historial conserva el antes, respuestas, decisión, fechas y notas; sobreviven las evaluaciones de atletas reasignados si se elimina su antiguo coach. No hay reapertura del alta ni duplicación de cuentas/programas.
- Migraciones producción: `20261128051630_profile_notification_events`, `20261128051632_push_dispatch_schedule`, `20261128051633_coach_shortcut`, `20261128051634_goal_change_review`, `20261128051930_review_workflow_continuity`. Revisión recibió el mismo contrato y ajustes de ensayo con timestamps propios: no reaplicar por diferencias de versión.
- Validación: `npm run verify`; contratos de destinos y preferencias; `tools/review/statistics-notifications-browser.mjs` con Auth/PostgREST reales en revisión: acordeón/teclado/móvil, firma Élite, enlaces, lectura y aislamiento de avisos, generación sin duplicados, chat privado, nutrición seleccionada, error de red, recorrido de objetivo entre dos navegadores, rechazo/cancelación, acceso ajeno y autoaprobación bloqueados, conservación de dieta y línea base. Capturas en `.lab/notifications-shots/`. Cuentas sintéticas retiradas al terminar. Revisión adicional de las seis paletas y sus pares de contraste de etiquetas/unidades.
- Próximo paso: aceptación visual de Diego en la URL original, configurar el acceso personal de su coach Élite y probar una solicitud real de cambio de objetivo. No representa cierre global de la aceptación alojada F5/F6 ni prueba de recepción push en todos los sistemas operativos.

## F3.4 — traducción de interfaz y guía del protocolo (28 noviembre 2026)
- Diagnóstico confirmado: el idioma se guardaba en `user_preferences`, pero Trainer Pro, Arquitecto, disciplina, Women's, partes de la ficha, encuestas, editor nutricional e historial aún tenían textos fijos. Se incorpora catálogo de interfaz ES/EN compartido y uso explícito del contexto en esos componentes, incluyendo errores, avisos, opciones, etiquetas y atributos accesibles. Se conservan los textos escritos por usuarios y los identificadores/valores canónicos enviados al servidor; se traducen las etiquetas al renderizarlas.
- LocaleProvider refleja el idioma en `html.lang`, invalida lecturas anteriores al cambio manual y difiere las lecturas del callback Auth para no bloquear el cliente. El cuestionario inicial usa la misma selección global. Se verifica persistencia y aislamiento entre perfiles; la preferencia del coach no impone el idioma del atleta.
- `scripts/verify-interface-localization.mjs` entra en `npm run verify`: mensajes estáticos con catálogo, atributos localizados, valores de opciones/inputs independientes de traducción y listas de identificadores sin traducir antes de mapear. `@babel/parser` se declara como dependencia de desarrollo para esta comprobación. Se adaptan los verificadores de manejadores existentes para inyectar el traductor con locale ES; se mantiene la validación de filas escritas, autorización y concurrencia.
- `Estado Global del Protocolo` conserva los valores NEW / PENDING_AUDIT / APPROVED y su autoridad actual. NEW es preparación inicial (permite enviar matriz a revisión); PENDING_AUDIT es espera de revisión; APPROVED habilita registrar entrenamientos si el programa contratado está activo y vigente. También interviene en nutrición heredada, pero la nutrición versionada se aprueba/selecciona por su flujo independiente. No activa/renueva programas ni cambia objetivos. No debe utilizarse NEW para solicitar otra meta.
- Ayuda desplegable ES/EN junto al selector: alcance, tres opciones y diferencia entre cambiar el estado y guardar una rutina. El selector solo guarda `routine_status`; los cambios de ejercicios/series deben guardarse con la acción de guardar y aprobar de Entreno. Se conserva el historial al cambiar estado.
- Se alinea la pantalla heredada de recalibración: muestra el objetivo vigente como dato no editable y dirige cualquier cambio de meta a una evaluación autorizada por el coach. El peso sigue siendo actualizable. No se cambia el contrato de aprobación de objetivos ni se reinicia el alta.
- Evidencia: `npm run verify`; `tools/review/localization-browser.mjs` con Auth/PostgREST reales del aislado: idioma guardado desde ajustes de coach y atleta, inglés en ficha/estadísticas, formularios/validación, calendario (Lunes sigue siendo Lunes en los datos), Trainer Pro, Arquitecto, disciplina, Women's, chat y Super Admin; selector del cuestionario, objetivos y sexo conservan los valores de servidor; tres estados ejercidos por el coach real y guardado de entrenamiento habilitado solo en APPROVED; retorno a ES y contenido libre sin cambios. Capturas en `.lab/localization-shots/`. Fixtures retirados al finalizar. La recepción push y el cierre general del piloto no forman parte de este lote.
- Sin migraciones ni cambios a datos de producción: publicación por `main` en el proyecto original de Netlify. Próximo paso: aceptación de Diego recorriendo ES/EN y consultar «Cómo usar estos estados» en la ficha del coach.

## F4.3 — biblioteca de ejercicios para el coach (28 noviembre 2026)
- Solicitud de Diego: prellenado desde búsqueda muscular y por ejercicio, con zonas de énfasis. Se reutiliza la biblioteca del generador, sin modificarlo ni duplicar las variantes existentes: catálogo inicial de 101 ejercicios en 13 grupos, con nombres ES/EN, equipo, entorno y patrón de movimiento.
- Ficha del atleta → Entreno → Biblioteca de ejercicios. Escribir «pecho» filtra el grupo y habilita superior/media/inferior; «jalón al pecho» conserva su clasificación de espalda. Filtros por zona, equipo y gimnasio/casa; añadir varios al día, impedir duplicados, sustituir conservando series/repeticiones/RIR/descanso y crear ejercicio personalizado. El prellenado requiere revisión del coach; no prescribe un programa automáticamente.
- Las zonas son referencias de énfasis, no promesas de aislamiento ni tres divisiones para cada músculo. Referencia anatómica: https://www.rad.washington.edu/muscle-atlas/pectoralis-major . Se mantienen nombres y claves canónicos al traducir la interfaz; un nombre personalizado se conserva y deja de atribuirse al catálogo.
- Puede prepararse una rutina desde cero, añadir días hasta siete y editar indicaciones visibles para el atleta. Guardar y aprobar exige días con ejercicios y nombres. Cambios locales hasta la aprobación existente con confirmación de fila; conserva el permiso Élite. Sin migraciones ni cambios de permisos o motor de generación. Corrección adicional del día seleccionado: utiliza los días reales guardados, en lugar de asumir seis días.
- Evidencia: `scripts/verify-coach-exercise-library.mjs` integrado en `npm run verify`; `tools/review/exercise-library-browser.mjs` con Auth/PostgREST reales del entorno aislado. Búsqueda, zonas, equipo, duplicados, sustitución con dosis conservada, persistencia, vista e instrucciones del atleta, rutina desde cero, día vacío bloqueado, edición manual, móvil sin desbordes, ES/EN, permiso Élite y aislamiento entre coaches. Una sesión completada antes de editar se compara íntegra después: historial sin alteraciones. Sin excepciones JS. Cuatro cuentas sintéticas retiradas al terminar.
- Alcance: catálogo inicial ampliable y ejercicios personalizados dentro de la rutina; no se crea una biblioteca privada persistente de cada coach. Pendiente aceptación visual de Diego en producción; no implica cierre global del piloto.

## F0 (mapa 30 noviembre 2026) — topes B2B, permisos por plan y arnés de pruebas
- Rama local chore/fase-0-test-harness desde main 2eb55d3 (copia `C:\Users\diego\genesis-f0`). Topes 5/15/149 y venta por plan en servidor (migración 20261130160000, aditiva y reversible) e interfaz; Evolución edita/aprueba TrainerPro y El Arquitecto; Disciplina, Women's y marca blanca solo Élite. Evidencia y hallazgos para F1–F6 en docs/CLOSING_REPORT_F0.md: verify OK, 27 unitarias, 101/101 SQL/RLS en Docker y en ensayo transaccional de staging, 56/56 regresión de UI local. Próximo paso exacto: decidir la aplicación en staging (rechazada en el aviso de permisos) y la publicación tras «APROBADO PARA PUBLICAR».
- Cierre en revisión (30 nov 2026): F0 aplicada en genesis-f5-review por el editor SQL con el archivo probado (sha256 3429656f…); catálogo idéntico al estado probado en Docker, 45/45 tablas previas conservadas, registro verificado de la versión 20261130160000 (83 versiones, ninguna otra tocada), test:sql:staging 117/117 sin residuos. Sigue abierto el bloqueo del alta por fotos opcionales (rama fix/alta-fotos-opcionales, sin aplicar). Próximo paso exacto: decidir esa corrección en staging y la publicación (servidor antes que interfaz) tras «APROBADO PARA PUBLICAR».
- Alta con fotos opcionales resuelta en revisión (1 dic 2026): corrección 20261130170000 (rama fix/alta-fotos-opcionales, 4fa95d4) aplicada después de F0 en genesis-f5-review por el editor SQL con el archivo probado (sha256 523ec036…); catálogo idéntico al estado probado en Docker, 46/46 tablas conservadas, registro verificado solo de esa versión (84 versiones), prueba 13/13 (alta sin fotos, fotos propias, ajenas rechazadas, venta por plan, invitación nominal de un solo uso, permisos intactos) y test:sql:staging 117/117 sin residuos. Producción y Netlify sin cambios. Próximo paso exacto: «APROBADO PARA PUBLICAR» y pasos F.2–F.6 de docs/CLOSING_REPORT_F0.md (en producción, F0 y después la corrección).
- Aceptación E2E y candidata (1 dic 2026): rama local release/f0-alta-fotos-opcionales (main 2eb55d3 + F0 + corrección del alta). Alta real en genesis-f5-review con navegador, Edge genesis-athlete-boundary, Auth y Storage reales y cuentas QA temporales: 27/27 (sin fotos, con una foto válida, perfil, asignación y activación por el coach, avisos legibles, fotos ajenas e invitación reutilizada rechazadas, topes por plan, Trainer Pro en v1). Limpieza verificada: 46/46 tablas y Auth/Storage idénticos a la línea base. verify OK; Trainer Pro V2 intacto (D4 a2a537bbf8) y sus compuertas sin activar. Plan de producción en docs/RELEASE_PLAN_F0_ALTA_PRODUCCION.md (dependencias, respaldo recuperable, ensayo sobre copia restaurada, F0 → corrección, registro con huellas propias de producción y reversión). Producción y Netlify sin cambios. Próximo paso exacto: «APROBADO PARA PUBLICAR» y fase A del plan.
- Fase A en producción (1 dic 2026): solo lecturas en kfcprkjhlcimdfcxputm; GO. Dependencias de F0 y de la corrección presentes (invitación nominal y Women's ya registradas con versiones estampadas por la API); el alta de producción exige hoy 3 fotos. Respaldo lógico fuera del repositorio (46 tablas) restaurado 46/46 en Docker; ensayo F0 → corrección 130/130 con ciclo exacto; la corrección también se aplica sola y en orden inverso. Ningún coach actual afectado (2 Élite). Detalle: docs/RELEASE_FASE_A_PRODUCCION.md
- Fase B en producción (1 dic 2026): F0 (20261130160000) y la corrección del alta (20261130170000) aplicadas en kfcprkjhlcimdfcxputm desde el editor SQL, con huellas idénticas al ensayo, Disciplina archivada con copia exacta (2 perfiles), datos prod-B → prod-C solo con los cambios admitidos y registro verificado de las dos versiones (79). La primera ejecución comunicada de la corrección no llegó a producción; quedó aplicada una sola vez hacia las 19:43:59 UTC y no consta quién la ejecutó. Detalle y cronología: docs/RELEASE_FASE_B_PRODUCCION.md. Interfaz pendiente del merge (plan §4).
- F1 del lote de actualización (1–2 dic 2026): rama local feat/fase-1-goals-storage desde develop (local, creada desde b1d00ca). Contrato de objetivos con 4 códigos y legado conservado; compresión de fotos del atleta en el navegador; índice de actividad del Super Admin con evidencia y 4 candidatos descartados. Migraciones 20261201222303 y 20261201225919 instaladas y registradas en genesis-f5-review con catálogo idéntico al probado en Docker; F1 30/30, F0 117/117, fotos 13/13, E2E F1 32/32 y alta 27/27; datos 46/46 sin cambios. Sin push ni producción. Próximo paso: revisión de cierre de F1 antes de F2 (docs/CLOSING_REPORT_F1.md).
- F2 del lote de actualización (2 dic 2026): rama local feat/fase-2-architect-engine desde develop = f1-closed (91b4cc1). Motor nutricional trazable (reglas versionadas, rationale persistido, estados sin cifras inventadas, propuesta de 7 días con candados y modos de precisión, cero sugerencias de suplementos); propuesta automática y tarea del coach creadas por el servidor en la misma transacción que la revisión de la encuesta; vigencia futura con cola y «Repetir semana»; Disciplina registra planes de 7 días. Ajustes de la revisión de cierre: recuperación tras interrupción al reabrir la app, actividad heredada con procedencia (confirmable o modificable; si falta, solo ese dato), alergia no reconocida sin menú hasta registrar la aclaración y zona del plan o confirmada de forma explícita. Migraciones 20261202005535, 20261202011916, 20261202014755 y 20261202032725 instaladas y registradas en genesis-f5-review con catálogo idéntico al probado en Docker (historial 90); F2 107/107, F1 30/30, F0 117/117, fotos 13/13, concurrencia 15/15, E2E F2 41/41, F1 32/32 y alta 27/27; datos conservados y sin residuos. Sin push ni producción. Próximo paso: confirmación del cierre de F2 antes de integrar en develop o empezar F3 (docs/CLOSING_REPORT_F2.md).
- F3 del lote de actualización (2 dic 2026): rama local feat/fase-3-discipline-today desde develop = f2-closed (46f3fc9). Disciplina «Hoy»: previsto (calendario mínimo del coach Élite y resolutor nutricional de F2 con variantes y DAY_TYPE_REQUIRED), registro de Trainer Pro sin doble declaración (V1/V2, detalle insuficiente sin clasificar), declaraciones por ítem con estados canónicos, revisión, idempotencia, conflictos visibles, fecha y zona explícitas, foto opcional sin duplicados y limpieza de subidas fallidas; panel del coach Élite con adherencia y cobertura por ámbito, histórico con versión y fuente y faltantes. Migración 20261202161645 instalada y registrada en genesis-f5-review con catálogo idéntico al probado en Docker (historial 91); F3 62/62, F2 107/107, F1 30/30, F0 117/117, fotos 13/13, ciclo 11/11, concurrencia 14/14, E2E F3 24/24 y regresión E2E alojada F2 41/41, F1 32/32 y alta 27/27; datos 49/52 (3 tablas nuevas vacías) y 0 residuos. Sin push ni producción. Próximo paso: revisión de cierre de F3 antes de integrar en develop o empezar F4 (docs/CLOSING_REPORT_F3.md).
- F3.1 — cierre del camino antiguo de escritura (2 dic 2026, revisión de cierre de F3): verificación adversarial con sesiones authenticated reales (tools/review/f3-legacy-paths.mjs y supabase/tests/f3/20_legacy_paths.sql). Antes: un atleta no Élite escribía por INSERT/UPDATE directo y por save_daily_discipline_checkin, un INSERT ajeno se reescribía al propio, comidas «YES» de hace 5 días o una fecha «mañana» (zona elegida) llegaban a la exportación, un cuerpo HTTP crudo con schema_version 5.0 eludía la guarda de F3 (estados inventados y agua 99 visibles para el coach), la escritura antigua acababa dentro del registro F3 en carreras y el resumen privado se falseaba desde el perfil (2/9 en Docker y en revisión). Migración nueva 20261202181702 con reversión exacta: RPC antiguo retirado (misma firma), sin INSERT/UPDATE de daily_logs para authenticated y service_role, guarda estricta y discipline_metrics cerrado; los registros anteriores a F3 se muestran y no se cuentan. Regresiones F0/F2/F3 comprueban el contrato vigente del catálogo (con y sin F3.1). Después: 9/9 en Docker y revisión, F3 74/74, ciclo 17/17, concurrencia 14/14, E2E F3 24/24, regresión F2 41/41, F1 32/32 y alta 27/27; instalada y registrada (historial 92), datos 52/52. Sin push ni producción. Próximo paso: revisión de cierre de F3 antes de integrar en develop o empezar F4.
- F3 aceptada e integrada (2 dic 2026): develop avanzó por fast-forward 46f3fc9 → 3a22065 conservando los 8 commits; verify (103 unitarias) y diff-check aprobados; etiqueta local anotada f3-closed → 3a22065. Ventana de escritura hoy/ayer confirmada. Se conservan: históricos LEGACY fuera de las métricas nuevas, publicación coordinada de F3, F3.1 y la interfaz, y pendientes de calendario, hábitos y dispositivos físicos. Próximo paso: F4 desde develop.
- F4 del lote de actualización (2 dic 2026): rama local feat/fase-4-coach-triage desde develop = f3-closed (3a22065). Decisiones de hoy y recordatorios de continuidad: pestaña «Hoy» del coach con cuatro colas (contacto, revisiones, continuidad, registros) calculadas en servidor al abrir (sin cron; la lectura no escribe), inactividad ≥ 72 h como ausencia de registros elegibles (Trainer Pro o declaración F3, NO_REALIZADO incluido) con zona explícita y Día 1 = inicio, «seguimiento no evaluable» para Ignición y Evolución, caída de cobertura de 20 pp con ≥ 5 previstos, peso solo descriptivo; tarjetas con clave estable, revisión esperada, idempotencia y conflicto visible; borrador de chat editable con confirmación y revalidación (sin envío automático); recordatorios descartables del atleta; capacidad heredada sin lectores (LEGACY) y coaches referidos con el conteo de F0. Migración 20261202203000 instalada y registrada en genesis-f5-review con catálogo idéntico al probado en Docker (historial 93); 119 unitarias, SQL F4 92/92, ciclo 11/11, concurrencia 18/18, paridad 5/5, escala 9/9 (149 atletas, atleta 150 rechazado), E2E F4 23/23, regresiones F0 117, F1 30, F2 107, F3 74, fotos 13, F3.1 adversarial 9/9, E2E F3 24, F2 41, F1 32 y alta 27; datos 52/52 y 0 residuos. Sin push ni producción. Próximo paso: revisión de cierre de F4 antes de integrar en develop o empezar F5 (docs/CLOSING_REPORT_F4.md).
- Cierre de F4 aceptado (2 dic 2026): develop = f4-closed = 47d6b9b (avance rápido desde 3a22065, 6 commits conservados); decisiones confirmadas: sin lote administrativo en la interfaz, sin inactividad para Ignición/Evolución sin cadencia acordada, peso descriptivo. Abierta la migración a Cloudflare en release/cloudflare-migration-f4 (copia genesis-cloudflare); referencias de recuperación recovery/cfm-2026-12-02/* e inventario fuera de Git. Próximo paso: configuración reproducible de Cloudflare (docs/CLOUDFLARE_MIGRATION_CHECKPOINT.md).
- Migración a Cloudflare, avance (3 dic 2026): configuración reproducible (wrangler: nivel superior = producción genesis-os, env.review = genesis-os-review, como exige Workers Builds), lote F1–F4 ensayado sobre respaldo de producción prod-D (433/433, reversión exacta), instalador por pasos, bloqueo reversible de la interfaz de Netlify en PostgREST (ciclo 24/24 en revisión), aviso de Netlify preparado, pruebas de navegador con modo de paquete servido y prueba nueva de exportación (17/17 local). Estado MIGRACIÓN PENDIENTE: falta que el usuario conecte el Worker de revisión a Git y permita su URL en Auth de revisión; producción sin cambios. Plan en docs/CLOUDFLARE_MIGRATION_RELEASE_PLAN.md. F5 no se inicia hasta revisar el cierre.
- Migración a Cloudflare, puerta A superada (3 dic 2026). El usuario conectó el Worker genesis-os-review a Git y añadió su URL en Auth de revisión. La batería completa corrió contra el paquete SERVIDO a083d5c (CFM4.1: npm audit fix sin --force, 12 de 15 vulnerabilidades resueltas; el residual es solo de desarrollo). Resultados: servido 17/17, SW 13/13, F1 33/33, F2 42/42, F3 25/25, F3.1 9/9, F4 24/24, alta 28/28, exportación y publicación con pestaña abierta 18/18, idioma 15/15, marca 18/18, estadísticas y avisos 18/18, Women's 3/3, biblioteca 9/9 y encuesta 3/3; reevaluación, acceso y Auth OK; pestañas antiguas autenticadas con el bloqueo de Netlify 19/19 (bloqueo retirado después). 12 fallos de arnés, configuración o plataforma corregidos sin reducir comprobaciones; el censo de revisión es igual antes y después. Push no está aceptado (revisión no tiene VAPID) y no hubo dispositivos físicos. Informe: docs/audits/cloudflare-gate-a-review-2026-12-03.md. Estado MIGRACIÓN PENDIENTE: producción sin cambios. Siguiente: puerta B (prod-E y ensayo ligado al commit final) y acciones del usuario (PR, URL de Auth de producción, Worker genesis-os y ventana). F5 no se inicia.
- Migración a Cloudflare, puerta B superada en lo técnico (3 dic 2026). Producción solo se leyó: historial 79 y lote 0/9. Respaldo prod-E fuera del repositorio (47 tablas, 342 filas; Storage 74/74 objetos verificados) sin deriva frente a prod-D. Restauración en Docker idéntica y ensayo F1–F4 433/433 con huellas iguales a las de prod-D. Se ensayó el orden exacto de la ventana en el laboratorio (bloqueo de Netlify → instalador 9/9 con el historial real → bloqueo) y se corrigió la sonda del bloqueo, que usaba una función de F4 y habría hecho fallar el paso 3 de la ventana (CFM5.2, con regresión). La compilación de producción y wrangler --dry-run del Worker genesis-os son correctos. El paquete aceptado en la puerta A es byte a byte el servido. Informe: docs/audits/cloudflare-gate-b-production-2026-12-03.md. Estado MIGRACIÓN PENDIENTE; falta: PR con CI, URL de Auth de producción, Worker genesis-os conectado a main y confirmación de la ventana (acciones del usuario). F5 no se inicia.
- Aceptación integral posterior a Cloudflare (3 dic 2026, QA). A sobre el árbol publicado (revisión b753260 = 92fa65d), en tres bloques: producción solo en lectura (16/16, SW 13/13, bloqueo Netlify 8/8, lote 9/9, historial 88), revisión 262/262 en 17 arneses y arnés nuevo de brechas 36/38. Ese arnés cubre el tope Ignición en la app servida, 4 activaciones simultáneas por 2 cupos (2/2, nunca 6), invitaciones vencida/revocada/ajena, rutas, peticiones manipuladas, lb e historial, y chat en tiempo real. Barrido de 45 pantallas. Defectos corregidos en `qa/cloudflare-acceptance-20261203` (ab0de4c, 691c892): diálogo de activación con códigos y en español para coaches EN, contraste 1,14:1, 14 controles sin nombre accesible y códigos de plan visibles; B en revisión con esos commits servidos: 262/262 y brechas 38/38. Pendientes: D13 (REQUEST_INFO de la bandeja cancelado una vez por statement_timeout 57014; la RPC tiene un máximo de 4,9 s), D2 (`generate-athlete-analysis` ACTIVE con `GEMINI_API_KEY` en producción), Super Admin con códigos, contraste del registro, lecturas repetidas y etiquetas de Trainer Pro en EN. Push bloqueado (revisión sin función ni VAPID; producción sin cuentas QA). No se publicó nada en producción ni se inició F5; el piloto no queda aceptado.
- Bloque de cierre posterior a Cloudflare (3–4 dic 2026). D2: en producción, función `generate-athlete-analysis` borrada (404, sin invocar al proveedor) y secreto `GEMINI_API_KEY` retirado. Ningún consumidor restante; cron de push intacto. Corrección: la función solo llegaba al proveedor para SUPER_ADMIN o para un coach ÉLITE con atleta asignado. D2b: el paquete antiguo de Netlify incrusta `VITE_GEMINI_API_KEY` (otra credencial); hay que revocarla en Google. D13: la causa es `pg_timezone_names`. Migración `20261204031242_genesis_time_zone_catalog_d13` (copia privada de los nombres, misma regla, refresco) probada en Docker, revisión (historial 94) y en la copia de un respaldo fresco de producción (`prod-d13-20261204`, suites 295/295), e instalada en producción (historial 89) con los datos de personas idénticos. Interfaz D9–D12 (+ D1, D3–D8) aceptada en revisión sobre `37b6d26`, verify 150/150. Publicación por PR que fusiona Diego (no hay `gh`). Push sin prueba de entrega en el dominio nuevo. F5 sin iniciar. Informe: `docs/audits/post-cloudflare-closure-2026-12-04.md`.
- Continuidad de evaluación (EVAL, 4 dic 2026). Rama `feat/reevaluation-continuity-20261204`: servidor (EVAL.1 `9101a69`), interfaz (EVAL.2 `e2c0029`), EV-15, E2E, inventario de controles, accesibilidad y lote de publicación (EVAL.3 `70129d1`), aceptación servida (EVAL.4 `4297ad5`), EV-15 en el servidor y datos que faltan (EVAL.5 `e115cef`), contraste del tema claro (EVAL.6 `d29a376`) e informe (EVAL.7 `56ee006`); servidor publicado en producción (historial 91, EVAL.8; sección 13 del informe); interfaz publicada con el PR #7 (`bbcd99e`) y verificada sin cuentas; aceptación manual de Diego pendiente (EVAL.9). Revisión con EVAL y EVAL.5 registradas (historial 97) y Worker de revisión sirviendo `d29a376`. Puerta de F5 en la sección 14 del informe: F5 sin iniciar. Informe: `docs/audits/evaluation-continuity-2026-12-04.md`.
- F5 del lote de actualización (4–5 dic 2026): rama local `feat/fase-5-trainerpro-fatigue` (desde `3e7af76`). Commits: F5.0 `eb0cbc6`, F5.1 `5c7e281`, F5.2 `eaa4263`, F5.3 `0cd4a21` y `81b7f9c`, F5.4 `29ca925`, F5.5 con F5.2b `5468a92`, y el commit de cierre F5.6. Migraciones `20261205010000`, `20261205020000` y `20261205030000` en `genesis-f5-review` (historial 100, catálogo `f53`). En revisión: suites 111/111, regresiones iguales, E2E F5 40/40 y E2E de regresión 213/213. **No cerrada por rendimiento alojado al límite** (149 atletas: 973 ms de servidor y 1 092 ms con red; F4 sola 776 ms). Decisión de Diego pendiente. Sin push, PR, `develop` ni producción. Detalle en `docs/CLOSING_REPORT_F5.md`.
- F5.8 · Validación final y publicación (5–6 dic 2026). Rama `release/f5-trainerpro-20261205`: herramientas `2087018` y `2be86a8`, evidencia y documentos `f1ecb31`. Sobre una copia restaurada de producción: ensayo 689/689, procedimiento 91 → 95, reversión con datos posteriores 30/30, HTTP de «Hoy» 17/17 (peor media 476,1 ms) y E2E de la candidata y de la interfaz publicada en verde. Respaldo fresco `prod-f5-window-20261206` sin deriva y nuevo ensayo 689/689 con la punta del PR. Migraciones aplicadas y registradas en producción el 6 dic de 01:20 a 01:24 UTC (historial 95, datos 56/56 idénticos). PR #8 abierto y fusionado con la cuenta de Diego desde su sesión de Codex (`1063cd0`), servido y verificado sin cuentas (paquete 16/16, navegador 13/13, textos F5 7/7). **F5 PUBLICADA Y VERIFICADA.** Banderas V2 e invitaciones apagadas; V2 es un encargo aparte. Detalle en `docs/CLOSING_REPORT_F5.md`, sección F5.8.
- F5 · Cierre definitivo en producción (6 dic 2026, 01:47–01:55 UTC). Solo lecturas en producción. El observador (sesión de Codex de Diego) había terminado; se reutilizó su verificación servida 16/16 de las 01:45 sobre `1063cd0`. Se sigue sirviendo `1063cd0`, sin despliegues posteriores. Historial 95 con sha256 exactos y catálogo final ensayado. Datos 56/56 iguales al respaldo `prod-f5-window-20261206`, más las 4 tablas nuevas, sin actividad de usuarios ni diferencias sin explicar. Bloqueo de Netlify 8/8 y registros sin errores. Los registros del Worker no se consultaron (requieren la sesión de Cloudflare). Se corrige la atribución del PR #8: lo abrió y fusionó la sesión de Codex con la cuenta de Diego. **F5 PUBLICADA Y VERIFICADA; falta solo la aceptación visual con el perfil de coach.** Detalle en `docs/CLOSING_REPORT_F5.md`, F5.8 L.
- F7.2 integrada y CE3.D de F7.1 (8 dic 2026). `develop` avanzó por fast-forward `43a8582` → `bbc5a6f` = etiqueta `f7-2-closed` (F7.2.8 `fed2c3d`, aceptación visual `4654bc7` y F7.2.9 `bbc5a6f`, que solo quita espacios finales de dos salidas de evidencia); verify 230/230 y diff --check del rango. Rama `fix/f7-1-ce3d-aplazar` desde `f7-2-closed`: CE3.D corregido en el arnés (`3705fa8`; causa acreditada con los registros de revisión: la relectura de «Hoy» tardó 2 825 ms y la prueba leía el tablero a los 1,2 s); Docker 9 de 10 corridas 31/31 (la 1, fallo de entorno al iniciar sesión) y regresión 149/150 (AL.X); revisión 5 de 5 corridas 31/31 y regresión 150/150; revisión intacta (f72, historial 105, 0 cuentas QA). Evidencia: `docs/audits/f7-1-command-center/ce3d-aplazar/`. Integrada el 8 dic con la aprobación de Diego: `develop` avanzó por fast-forward `bbc5a6f` → `9d29feb` (verify 230/230; diff --check del rango); `f7-2-closed` se conserva en `bbc5a6f`. Encargo activo: F7.2b de diciembre (sesión, salida e Instagram de marca) en `feat/fase-7-2b-session-brand` desde `9d29feb`; sin push.
- F7.2b de diciembre · Sesión, salida e Instagram de marca (8 dic 2026). Rama `feat/fase-7-2b-session-brand` desde `develop` = `9d29feb`, sin push: F7.2b.0 `a07a595` (continuidad y mapa), F7.2b.1 `10cacb4` (almacén de sesión con generaciones e indicador único; salida por inactividad de la app, Super Admin 20 min y Coach/Atleta 30 min salvo «Mantener conectado», aviso 60 s antes y pestañas sincronizadas; salida común con alcance de la sesión actual; Instagram de la marca Élite en Ajustes, tarjeta del portal del atleta y pie de los 4 exportadores PDF), F7.2b.2 `da99956` (arnés E2E) y F7.2b.3 (aceptación, regresiones, ajustes de arnés, informe y evidencia). Solo interfaz, pruebas y documentación. Evidencia: verify 259/259; E2E de F7.2b Docker 101/101 y revisión 101/101 sobre la candidata exacta servida en local; indicadores durante la entrada 5 → 1 por rol; lecturas de perfil 8 → 5 (Super Admin 6); «Hoy» con 0 llamadas a Embudos y Cohortes; Instagram con 0 peticiones añadidas; regresiones acumuladas en verde (F7.1 150/150 en revisión tras corregir CE3.MV en su arnés); revisión intacta (f72, historial 105, 0 cuentas `f0-*`). Evidencia: `docs/audits/f7-2b-session-brand/`. **F7.2b CERRADA EN REVISIÓN (cierre técnico); falta la revisión visual de Diego.** Próximo paso exacto: revisión visual de Diego (`docs/CLOSING_REPORT_F7_2B.md`, K) y, con su aprobación, fast-forward local de `develop` a la punta de esta rama en `C:\Users\diego\genesis-f1`, verify, diff --check del rango y etiqueta `f7-2b-closed` (informe, L). Push, publicación y F7.3 se encargan por separado.
- F7.2b · Aceptación visual e integración local (8 dic 2026). Candidata servida en local contra revisión (`127.0.0.1:5297`, `cloudflare-build --target review`; commit exacto, árbol limpio, sin el ref de producción y compuertas apagadas), con cuentas QA temporales (Super Admin, Coach Élite con logo e Instagram de 30 caracteres, y Atleta vinculada con datos para los PDF) y una demostración del aviso con reloj de prueba (umbrales intactos; autocomprobación 7/7). La comprobación previa halló el @usuario cortado sin «…» en la tarjeta del atleta en móvil; se corrigió dentro de F7.2b en F7.2b.4 `6e8a7c1` (el @usuario en su propio elemento con recorte «…»; unitaria y E2E I.6L). Evidencia: verify 259/259; E2E de F7.2b 102/102 en Docker y en revisión; comprobación previa 14/14. **Visto bueno de Diego a F7.2b sobre `6e8a7c1` el 8 dic.** Limpieza de los datos QA del recorrido: instantánea idéntica a la previa, 0 cuentas y objetos QA, historial 105 y 19 cuentas QA previas sin tocar. Evidencia: `docs/audits/f7-2b-session-brand/visual/` e informe K. F7.2b.5 (este commit) es el cierre aceptado. Próximo paso exacto: en `C:\Users\diego\genesis-f1`, `git merge --ff-only feat/fase-7-2b-session-brand` desde `9d29feb`, `npm run verify`, `git diff --check 9d29feb..develop` y etiqueta anotada `f7-2b-closed` en la punta (informe, L); push, publicación y F7.3 se encargan por separado. Para otro lote: la firma «Tecnología GENESIS OS» tapa en parte el selector ES/EN en la barra lateral del coach en escritorio (previa a F7.2b).
- F7.3 · Inicio del lote «Recorridos, Playbook y Modo Ejemplo» (8 dic 2026). Base `develop` = `f7-2b-closed` = `6de61e4` (comprobado: misma punta, `f7-2-closed` en `bbc5a6f`, 2 stashes); rama `feat/fase-7-3-guided-tours` en el worktree aislado `C:\Users\diego\genesis-f7-3`. Mapa: «F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo», sin renumerar la F7.3 histórica de Women's. Evidencia: verify de la base en el worktree correcto (lint, 259/259, compilación); laboratorio Docker `genesis-f7` en marcha; revisión `tmavvpogmyhecocmhrtz` (último historial comunicado 105). Próximo paso exacto: bloques 1–4 (firma de la barra lateral, recorridos, Modo Ejemplo, Ayuda y Playbook) con sus unitarias y el arnés E2E de F7.3.
- F7.3 · Cierre técnico en revisión (9 dic 2026). Rama `feat/fase-7-3-guided-tours` desde `6de61e4`: F7.3.1 `69d6bdb` (firma acoplada a la barra lateral sin tapar ES/EN ni «Cerrar sesión»; recorridos guiados por perfil y plan; Modo Ejemplo del coach en memoria; Ayuda y Playbook ES/EN), F7.3.2–F7.3.7 (solo arnés; candidata `857ea6a`) y F7.3.8 (informe, checkpoint y evidencia). Solo interfaz, pruebas y documentación: sin SQL, RLS, Edge, dependencias ni banderas. Evidencia: verify 282/282; E2E de F7.3 135/135 en Docker y 135/135 en revisión desde localhost (K0 acredita `857ea6a`); prueba de red de la demo con 0 llamadas de datos con la demo montada (la baja del canal del centro de avisos que deja el búfer del socket se clasifica aparte y D.17 la reproduce); batería acumulada F0–F7.2b sin regresiones atribuibles a F7.3 (resuelve K.3 de F7.2b); revisión intacta (f72, historial 105, instantánea sin cambios, 0 cuentas `f0-*`). Evidencia: `docs/audits/f7-3-guided-tours/`. **F7.3 CERRADA EN REVISIÓN (cierre técnico); falta la revisión visual de Diego.** Próximo paso exacto: revisión visual de Diego (`docs/CLOSING_REPORT_F7_3.md`, J) y, con su aprobación, en `C:\Users\diego\genesis-f1`, `git merge --ff-only feat/fase-7-3-guided-tours` desde `6de61e4`, `npm run verify`, `git diff --check 6de61e4..develop` y etiqueta anotada `f7-3-closed` en la punta (informe, K). Push, despliegue y F7.4 se encargan por separado.
- F7.3 · Aceptación visual e integración local (9 dic 2026, UTC). **Visto bueno de Diego a F7.3 sobre el cierre `90868f6` (candidata `857ea6a`).** Limpieza de los datos QA de esta revisión, comprobada solo con lecturas: no quedaba nada que borrar (0 cuentas `f0-*` y ninguna `qa-f73v…`; instantánea idéntica a la previa a F7.3, incluidos `auth.users`, `auth.identities` y `storage.objects`; f72, historial 105; las 19 cuentas QA previas sin tocar). Evidencia: `docs/audits/f7-3-guided-tours/review/acceptance-cleanup.txt` e informe L. F7.3.9 (este commit) es el cierre aceptado. Próximo paso exacto: en `C:\Users\diego\genesis-f1`, `git merge --ff-only feat/fase-7-3-guided-tours` desde `6de61e4`, `npm run verify`, `git diff --check 6de61e4..develop` y etiqueta anotada `f7-3-closed` en la punta (informe, L.3); push, publicación y F7.4 se encargan por separado.
- F7.4 · Inicio del lote «Insignias personalizadas y cuestionario de selección» (9 dic 2026). Base `develop` = `f7-3-closed` = `bbea90c`; rama `feat/fase-7-4-custom-badges` en el worktree aislado `C:\Users\diego\genesis-f7-4`. Mapa: «F7.4 de diciembre = Insignias personalizadas», sin renumerar la F7.4 histórica de Women's; el cuestionario de selección se documenta como mejora del alta y de la continuidad de evaluación. **Decisión de Diego: política de receptor B** (todos los atletas activos y asignados del Coach Élite, de cualquier plan). Laboratorio Docker `genesis-f7` en la huella f72; revisión `tmavvpogmyhecocmhrtz` (historial 105). Próximo paso exacto: servidor de insignias (migración aditiva, reversión, suite SQL, ciclo y concurrencia en Docker) y después las interfaces de los dos entregables.
- F7.4 · Cierre técnico en revisión, sin instalar A (9 dic 2026, UTC). Rama `feat/fase-7-4-custom-badges` desde `bbea90c`: F7.4.1 `8e31b2b` (servidor de A), F7.4.2 `ccebb29` (interfaz de A), F7.4.3 `5d2bce2` (B), F7.4.4 `b3c036d` y F7.4.5 `a9075f8` (accesibilidad, E2E, escala y tamaño; `src/` de la candidata), F7.4.6–F7.4.10 (instalador y arneses: modo revisión de A, recuento de funciones corregido a 12, F7.1, F1 e idioma) y F7.4.11 (este commit: informe, checkpoint y evidencia separada por entregable en `docs/audits/f7-4-december/`). Evidencia: verify 319/319; Docker SQL 82/82, ciclo 19/19, concurrencia 16/16, E2E de insignias 108/108, escala con 149 atletas 30/30 en cuatro corridas (las dos últimas más lentas con la misma app, portátil con batería al 15 %), paridad 48/48 y accesibilidad 89/89; revisión sin instalar: ensayo correcto y suites F0–F7 con F7.4 antepuesta 901/902 (CA.38, de base); fase B en revisión correcta (F2 41/41, alta 27/27, continuidad 66/66, F1 32/32, idioma 15/15, candidata servida) e instantánea sin cambios. Ninguna regresión atribuible a F7.4; fallos de base (CA.38, residuo del catálogo de zonas horarias) y de laboratorio (AL.X, semillas de F5 y F6 ausentes en `genesis-f7`). Revisión: f72, historial 105, 0 cuentas `f0-*`. Próximo paso exacto: Diego aprueba, o no, el lote de revisión de A (informe, G: destino, sha256, objetos, impacto, ensayo y reversión); solo después, `f74-staging-install.mjs` y `run-review.sh a`. Sin integrar en `develop`, sin `f7-4-closed`, sin push ni publicación.
- F7.4 · Instalación y aceptación de A en revisión (9 dic 2026, UTC). **Diego aprobó el lote G solo para `genesis-f5-review` (`tmavvpogmyhecocmhrtz`).** Desde `fb918ed`, con la secuencia ensayada (`status` → `snapshot save` → `rehearse` → `apply --execute` → `register --execute` → `status` → `snapshot compare`, 14:22–14:24): historial 105 → 106 (`20261209010000`, mismo sha256), huella f74 exacta, 68 tablas previas sin cambios y solo las 2 tablas nuevas, vacías; permisos 48/48 (el primer intento, 46/48, fue un error de mi script). Fase A en serie (`run-review.sh a`, 14:26–15:23): suites SQL 901/902 (CA.38, de base) y regresiones F7.3–F1, alta, continuidad y candidata servida correctas. El E2E de insignias encontró un defecto real («Otorgar» no mostraba una insignia recién creada si la relectura del gestor llegaba tarde), corregido en F7.4.12 `b4400af` y reproducido y verificado en Docker (`66bb9f` falla, `6fb606` 109/109). F7.2b dio 101/102 por una medición inestable. Repetidos sobre `b4400af`: insignias en revisión 109/109 (`062973`) y F7.2b 102/102. Datos QA de cada corrida borrados; instantánea sin cambios frente a «review-a»; 0 cuentas `f0-*`; las 19 cuentas QA previas intactas. Auxiliar de la revisión visual (`.lab/f74/visual/accounts.mjs`, fuera de Git) ensayado dos veces con limpieza correcta. F7.4.13 (este commit): informe, checkpoint, evidencia, mapa y continuidad. Revisión: f74, historial 106, tablas de F7.4 vacías. Próximo paso exacto: revisión visual de Diego (informe, K: `accounts.mjs prepare`, candidata servida con `hold.mjs` en `127.0.0.1:5297`, `STOP` y `cleanup`). Sin integrar en `develop`, sin `f7-4-closed`, sin push ni publicación.
- F7.4 · Aceptación visual e integración local (9 dic 2026, UTC). **Visto bueno visual de Diego a F7.4 sobre `a4ea8ef` (F7.4.13; candidata `b4400af`).** Revisó la candidata servida en `127.0.0.1:5297`, conectada solo a revisión (árbol limpio, sin el ref de producción, compuertas apagadas), con las 11 cuentas QA de la corrida `f74v99e6e4` (preparadas a las 16:23, V.1–V.3 correctas). Servidor detenido con `STOP` a las 16:31:57; `accounts.mjs cleanup` a las 16:32: 11 cuentas y todo lo creado con ellas borrados, sin objetos en Storage, ninguna tabla distinta de la instantánea previa y credenciales locales borradas. Revisión después (16:32:44, solo lecturas): f74 con la huella exacta, historial 106 (`20261209010000`), tablas y RPC de F7.4 presentes, sin cambios frente a «review-a», 0 cuentas `f0-*` y las mismas 19 cuentas QA previas (18 familias). Evidencia: `docs/audits/f7-4-december/a-custom-badges/review/visual-review-acceptance.txt` e informe M. F7.4.14 (este commit) es el cierre aceptado. Próximo paso exacto: en `C:\Users\diego\genesis-f1`, `git merge --ff-only feat/fase-7-4-custom-badges` desde `bbea90c`, `npm run verify`, `git diff --check bbea90c..develop` y, si pasan, `git tag -a f7-4-closed`. Sin push ni publicación; F7.5 va en otro encargo.
- F7.5 · Reinicio de atletas y prueba del alta completa, cierre en revisión (9 dic 2026, UTC). Rama `feat/fase-7-5-athlete-reset` desde `a535673` = `f7-4-closed` (worktree `C:\Users\diego\genesis-f7-5`): F7.5.1 `73c2abd` (herramienta `tools/admin/athlete-reset.mjs`, solo Docker y revisión; ensayo Docker 61/61 con interrupciones y cuentas protegidas metidas a mano), F7.5.2 `e5af528` (compuerta del alta pendiente; `src/` de la candidata; base 8/15 → 15/15), F7.5.3 `0b7e8be` (arneses de casos y de cuentas protegidas), F7.5.4 (informe, manual, checkpoint, evidencia, mapa y continuidad). En `genesis-f5-review` (historial 106, `fn_hash 32e3e2e7…` sin cambios): 10 atletas QA reiniciados con su cuenta intacta (credenciales idénticas), 13 cuentas protegidas idénticas, restauración exacta probada, cuestionario en el navegador 132/132 y cuentas protegidas 81/81; alta nueva en 5 casos 57/57 (nutrición: borrador DRAFT calculado en el navegador del atleta, REVIEW_REQUIRED con alergia no reconocida, BLOCKED con coach Ignición; entrenamiento: ninguna rutina hasta que el atleta envía la plantilla de Trainer Pro o el coach la prepara). Datos de las pruebas limpiados: instantánea final igual a la previa salvo la auditoría. Producción no consultada. Pendiente: revisión de Diego y decisiones D1–D4 (`docs/CLOSING_REPORT_F7_5.md`, K).
- F7.6 · Borradores automáticos del programa, cierre en revisión (9 dic 2026, UTC). Base `develop` = `f7-5-closed` = `29c2a82` (F7.5 aceptada por Diego e integrada; etiqueta anotada); rama `feat/fase-7-6-program-drafts` en el worktree `C:\Users\diego\genesis-f7-6`: F7.6.1 `8c35cd3` (servidor: dos migraciones con reversión, suite `f76`, función `genesis-program-drafts` con la copia del motor, motor de entrenamiento `training-rules/2026-12-v1`), F7.6.2 `04617d7` (interfaz: «Hoy», revisión por plan en la ficha, «Pedir aclaración», encuesta con preparación en el servidor; ES el código de la candidata), F7.6.3 `7be0c40` (herramientas), F7.6.4 `0f97ee0` (guarda del instalador) y F7.6.5 (arnés, lote de publicación `f6-f76`, activación controlada `tools/release/f76-activate.mjs`, informe, checkpoint y evidencia `docs/audits/f7-6-december/`). Docker `genesis-f7`: suite 50/50, ciclo 21/21, E2E 25/25, paridad 84/84, escala 11/11, regresiones F0–F4, D13 y EVAL en verde. Revisión `tmavvpogmyhecocmhrtz`: historial 106 → 108 (primer ensayo detenido sin cambios por la guarda del instalador, corregida), función desplegada, secretos 2/2, procesamiento activado; suite 50/50 y regresiones F0–F7 en verde (CA.38 de base); navegador 31/31 (`f7693769c`, 3 clics por plan); ensayo de la activación de la ventana; 70/70 tablas previas intactas y 0 cuentas QA. Observación O1 (F5, anterior): «Plan vigente hoy» con una versión que aún no rige. Integración y publicación F6–F7.6: `docs/CLOSING_REPORT_F7_6.md`, L.
- F8 de diciembre · Motor de correos y campañas: candidata validada en Docker y lote de revisión presentado (10 dic 2026, UTC). Rama `feat/fase-8-email-lifecycle` desde `origin/main` = `d6c3bbd` (Fase 7 publicada; worktree `C:\Users\diego\genesis-f8`): F8.1 `29b5917` (servidor: migraciones `20261210010000` y `20261210010100` con reversión, 15 tablas `private.email_*`, funciones `genesis-email-dispatch`, `genesis-email-unsubscribe` y `genesis-email-webhook`, suite `f8`, unitarias del motor, ciclo y E2E), F8.2 `9ea33f2` (interfaz: «Campañas» en el Centro de mando y Ctrl+K, permisos del atleta en Ajustes, página pública de baja), F8.3 `c27caad` (arnés de navegador, escala, instalador y aceptación alojada de revisión, semilla de regresiones), F8.4 `07a937e` (oclusión X.* en el arnés; candidata) y F8.5 (informe, checkpoint, lista de entregabilidad, evidencia `docs/audits/f8-december/`, mapa y continuidad). Numeración propia: la F8 histórica («Panel e historial numérico») conserva su alcance; el lote sirve a F9.2 y F9.3 y reutiliza las categorías de correo de F6. Todo en simulación (`SANDBOX_LOGGED`): guarda del entorno independiente de `EMAIL_DELIVERY_MODE` (`LIVE_ALLOWED_PROJECT_REFS` vacía), CHECK `sandbox` en la base y procesamiento apagado por defecto; sin proveedor, sin DNS y 0 $. Docker `genesis-f8`: ciclo 22/22, suite 69/69, E2E 18/18 (pg_cron → Vault → http → Edge Runtime), navegador 120/120, escala 16/16 (149 atletas) y regresiones F0–F7.6 en verde (F5 93/119 = línea base del laboratorio, idéntica sin F8). Revisión `tmavvpogmyhecocmhrtz`: solo `status`, `rehearse` y ensayo de `apply`, todos revertidos (historial 108). Pendiente: aprobación de Diego del lote exacto (`docs/CLOSING_REPORT_F8.md`, D); después, instalación solo en revisión, aceptación alojada en serie y «F8 CERRADA EN REVISIÓN · SANDBOX». Sin `develop`, push, publicación ni envíos reales.
- F8 de diciembre · Instalación y aceptación en revisión (10 dic 2026, UTC). **Diego aprobó el lote D solo para `genesis-f5-review` (`tmavvpogmyhecocmhrtz`), en simulación.** Desde `0d6fd82`, con la secuencia ensayada (09:56–10:50): sha256 y árboles iguales a los aprobados, catálogo base exacto, historial 108 → 110 (`20261210010000`, `20261210010100`), huella f8 exacta, 75 tablas previas sin cambios, tres funciones desplegadas (código descargado = `07a937e`, 16/16 archivos), Vault 2/2 y `GENESIS_APP_ORIGIN`. Suites en revisión: F8 69/69 y F0–F7.6 en verde, con F5 119/119; la de F7.6 necesita su procesador apagado dentro de la transacción revertida (50/50). Aceptación alojada: primera corrida 20/21 por un umbral del arnés (E.13, 0 fugas), corregido en F8.6 `adcf751`; repetida entera, 22/22 (`f8r3fdeb6`). Comprobado: `live` bloqueado (`PROJECT_NOT_AUTHORIZED`), 0 llamadas a proveedores, insignia → cron → `SANDBOX_LOGGED`, abrir el enlace de baja no cambia preferencias y el POST autorizado sí aplica la baja. Navegador 120/120 (`df7846`). F8.7 `c7b0417`: herramienta de revisión visual, probada con limpieza sin diferencias. F8.8 (este commit): informe K, checkpoint, evidencia, mapa y continuidad. Estado final: procesamiento de F8 apagado, secretos temporales retirados, 0 filas de F8, 0 cuentas `f0-*`, las 19 cuentas QA previas intactas y 0 tokens de baja en la evidencia (la pasarela de Supabase registra la URL de un clic; los 2 tokens QA ya no tienen fila). **F8 CERRADA EN REVISIÓN · SANDBOX.** Próximo paso exacto: revisión visual de Diego (informe, G). Sin `develop`, push, publicación ni envíos reales.
- F8 de diciembre · Aceptación visual (10 dic 2026). **Diego aprobó visualmente F8 en `94b277f`.** F8.9 (este commit) solo registra la aceptación: informe L, checkpoint, mapa, continuidad y evidencia; sin cambios de código. Comprobación de revisión en solo lectura (15:17 UTC): ninguna corrida visual abierta y nada por borrar (0 cuentas `f0-*`, 0 campañas, 0 reglas, 0 permisos, cola 0, 0 tokens de baja); procesamiento de F8 apagado, en `sandbox`; historial 110, catálogo f8 exacto, 75 tablas previas iguales a la instantánea y las 19 cuentas QA previas intactas. **F8 CERRADA EN REVISIÓN · SANDBOX · ACEPTADA POR DIEGO.** Próximo paso exacto: decisión de Diego sobre integrar F8 en `develop`. Push, publicación y envío real, cada uno con su propia aprobación.
- F8 de diciembre · Preparación de la publicación en sandbox (10 dic 2026, UTC). **Diego autorizó publicar F8 en la URL oficial con `sandbox` forzado y el procesador apagado.** `develop` = `f8-closed` = `1984612`. Rama `release/fase-8-20261210` (worktree `C:Usersdiegogenesis-f8-prod`): solo herramientas (`batch-f8`, `preflight-f8`, `f8-release`, `f8-window-compat`), arneses y documentos; ningún cambio de producto. Producción leída a las 15:39: historial 102, catálogo de la Fase 7, servido `d6c3bbd`. Copia restaurada de producción: ensayo 1 034/1 034 (la primera pasada, 1 033 por P.23 de F6, que cuenta el uso real de «Hoy» y falla igual sin F8), procedimiento 102 → 104 → 102 → 104, interfaz servida y candidata 35/35, extremo a extremo 18/18 con `live` bloqueado, navegador 120/120 y ciclo con datos 22/22. Próximo paso exacto: PR con CI verde y ventana (informe de F8, M.5). Proveedor, dominio, DNS y envío real, en otro encargo.

# Genesis Suite — Mapa maestro por fases (12 noviembre 2026)

Estado del 10 diciembre (F8 del lote de diciembre, Motor de correos y campañas): **F8 ACEPTADA E INTEGRADA (`f8-closed` = `1984612`) · PUBLICACIÓN EN SANDBOX EN CURSO, CON EL PROCESAMIENTO APAGADO** en `feat/fase-8-email-lifecycle` desde `origin/main` = `d6c3bbd` (worktree `C:\Users\diego\genesis-f8`; candidata = `07a937e`).
- **Estado:**
  - Cola privada, automatizaciones (bienvenida del coach; para Élite, programa activado, 72 h sin registros, S4/S8/S10 e insignia), campañas versionadas y baja de un clic. Todo en simulación (`SANDBOX_LOGGED`), con el procesamiento apagado por defecto y sin proveedor.
  - Docker: ciclo 22/22, suite 69/69, E2E 18/18, navegador 120/120, escala 16/16 (149 atletas) y regresiones F0–F7.6 en verde. F5 93/119 es la línea base del laboratorio, idéntica sin F8.
  - Revisión (aprobada por Diego solo para `genesis-f5-review`): historial 108 → 110, 75 tablas previas sin cambios, suites F0–F8 en verde (F5 119/119), aceptación alojada 22/22 y navegador 120/120. `live` bloqueado y 0 llamadas a proveedores. Aceptación visual de Diego el 10 dic sobre `94b277f`.
  - Informe: `docs/CLOSING_REPORT_F8.md`; checkpoint: `docs/F8_CHECKPOINT.md`; entrega real: `docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md`.
- **Equivalencia:** «F8 de diciembre = Motor de correos y campañas». La F8 histórica («Panel e historial numérico») conserva su numeración y su alcance. Sirve a F9.2 (eventos y validación de entrega, aquí solo en simulación) y a F9.3 (insignias, recordatorios y branding). Reutiliza las categorías y los permisos de correo de F6 sin duplicar su contrato.

Véase la sección «Lote de actualización F8».

Estado del 9 diciembre (F7.6 del lote de diciembre, Borradores automáticos y publicación de la Fase 7): **F7.6 · INSTALADA Y VALIDADA EN REVISIÓN · INTEGRACIÓN Y PUBLICACIÓN F6–F7.6 EN CURSO** en `feat/fase-7-6-program-drafts` desde `develop` = `f7-5-closed` = `29c2a82` (worktree `C:\Users\diego\genesis-f7-6`; código de la candidata = `04617d7`).
- **Estado:**
  - El servidor prepara solo, con el navegador cerrado, un borrador de nutrición (F2, 7 días) y uno de entrenamiento (reglas `training-rules/2026-12-v1`) por cada servicio del programa. El coach los revisa en «Hoy» y aprueba cada plan por separado (3 clics), con registro de quién, qué versión y cuándo.
  - Docker: suite 50/50, ciclo de migración 21/21, E2E 25/25, paridad 84/84 y escala 11/11.
  - Revisión: historial 106 → 108, suite 50/50, regresiones F0–F7.4 en verde (CA.38 de base), navegador 31/31 y datos previos intactos.
  - Informe: `docs/CLOSING_REPORT_F7_6.md`; integración y publicación en su apartado L.
- **Equivalencia:** «F7.6 de diciembre = Borradores automáticos del programa y publicación de la Fase 7». Cierra el hueco D4 de F7.5 (sin rutina hasta que el atleta la envía) y el de F2 (propuesta pendiente si el atleta cierra antes de calcular). Publica el lote acumulado F6–F7.6.
- No renumera la F7 histórica de Women's Performance.

Véase la sección «Lote de actualización F7.6».

Estado del 9 diciembre (F7.5 del lote de diciembre, Reinicio de atletas y prueba del alta completa): **F7.5 · CERRADA EN REVISIÓN · ACEPTADA POR DIEGO E INTEGRADA en `develop` = `f7-5-closed` = `29c2a82` (etiqueta anotada del 9 dic) · SIN PUBLICAR HASTA EL LOTE F6–F7.6** en `feat/fase-7-5-athlete-reset` desde `develop` = `f7-4-closed` = `a535673` (worktree `C:\Users\diego\genesis-f7-5`; `src/` de la candidata = `e5af528`; herramienta y arneses = `0b7e8be`).
- **Estado:**
  - Herramienta administrativa de reinicio de atletas de prueba (solo Docker y revisión). Ensayo en Docker 61/61, con interrupciones y cuentas protegidas metidas a mano.
  - En `genesis-f5-review`: 10 atletas QA en alta pendiente con su cuenta intacta; las 13 cuentas protegidas, idénticas. Recuperación exacta probada. Compuerta del alta pendiente (F7.5.2): 132/132 en el navegador.
  - Alta nueva con 5 casos (57/57): el coach recibe un borrador nutricional en El Arquitecto, pero en Entrenamiento no recibe ninguna rutina.
  - Producción no consultada.
  - Informe: `docs/CLOSING_REPORT_F7_5.md`; decisiones D1–D4 en K.
- **Equivalencia:** «F7.5 de diciembre = Reinicio de atletas y prueba del alta completa». Operación de QA sobre el alta (F1.2) y la recepción del coach (F3.2, El Arquitecto y Trainer Pro). No hay F7.5 histórica que renumerar.

Véase la sección «Lote de actualización F7.5».

Estado del 9 diciembre (F7.4 del lote de diciembre, Insignias personalizadas y cuestionario de selección): **F7.4 · CERRADA EN REVISIÓN · ACEPTADA POR DIEGO · SIN PUSH NI PUBLICAR** en `feat/fase-7-4-custom-badges` (`src/` de la candidata = `b4400af`; cierre aceptado F7.4.14) desde `develop` = `f7-3-closed` = `bbea90c`; integración local en `develop` con la etiqueta `f7-4-closed` (worktree `C:\Users\diego\genesis-f7-4`).
- **Estado:**
  - Diego aprobó el lote G el 9 dic, solo para revisión. La migración `20261209010000` está instalada y registrada en `genesis-f5-review`: historial 105 → 106, huella f74 exacta, datos previos intactos y permisos 48/48.
  - La fase A encontró un defecto en «Otorgar insignia», corregido en F7.4.12 (`b4400af`). Después, el E2E de insignias en revisión dio 109/109. Sin regresiones de F7.4 en F0–F7.3; CA.38 es de base.
  - B, aceptado en Docker y en revisión.
  - Visto bueno visual de Diego sobre `a4ea8ef` (9 dic). Los datos de su revisión visual se borraron; revisión sigue en f74, historial 106, sin cambios frente a su estado previo.
  - Informe: `docs/CLOSING_REPORT_F7_4.md` (A.6; aceptación e integración en M).
- **Equivalencia:** «F7.4 de diciembre = Insignias personalizadas». Insignias del Coach Élite y vitrina «Mis insignias» del atleta (entregable A) y, como mejora del alta y de la continuidad de evaluación, el cuestionario de selección (entregable B). Cada entregable lleva su propia evidencia.
- No renumera la F7 histórica: la **F7.4 histórica** de Women's Performance («Integración, seguridad y pruebas por elegibilidad») conserva su número; su avance está en F6.
- **Política de receptor (decisión de Diego, 9 dic 2026): B.** Puede recibir insignias cualquier atleta activo y asignado al Coach Élite, sea Ignición, Evolución o Élite.

Véase la sección «Lote de actualización F7.4».

Estado del 9 diciembre (F7.3 del lote de diciembre, Recorridos, Playbook y Modo Ejemplo): **F7.3 · CERRADA EN REVISIÓN · ACEPTADA POR DIEGO · SIN PUSH NI PUBLICAR** en `feat/fase-7-3-guided-tours` (candidata `857ea6a`) desde `develop` = `f7-2b-closed` = `6de61e4`; integración local en `develop` con la etiqueta `f7-3-closed`.
- **Equivalencia:** «F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo». Recorridos guiados por perfil y plan, Ayuda y Playbook en ES/EN, Modo Ejemplo del coach y la firma de la barra lateral sin tapar el idioma ni la salida. Solo interfaz, pruebas y documentación: sin SQL, RLS, Edge, dependencias ni banderas.
- No renumera la F7 histórica (Women's Performance, F7.1–F7.4). La **F7.3 histórica** («Contexto de entrenamiento/nutrición y propuestas revisadas por coach») conserva su numeración; su avance está en F6. F7.4 del lote y el motor de correo se encargan por separado.

Véase la sección «Lote de actualización F7.3».

Estado del 8 diciembre (F7.2b del lote de diciembre, Sesión, salida e Instagram de marca): **F7.2b · CERRADA EN REVISIÓN · ACEPTADA POR DIEGO (candidata `6e8a7c1`) · SIN PUSH NI PUBLICAR** en `feat/fase-7-2b-session-brand` desde `develop` = `9d29feb`. El commit de la aceptación (F7.2b.5) es el cierre que avanza `develop` local por fast-forward y recibe la etiqueta `f7-2b-closed`.
- «F7.2b de diciembre» = un solo indicador durante la entrada, salida por inactividad con «Mantener conectado», salida explícita en los tres roles e Instagram de la marca Élite en el portal del atleta y en los PDF. Solo interfaz, pruebas y documentación: sin migraciones, RLS, Edge ni dependencias.
- No renumera la F7 histórica (Women's Performance, F7.1–F7.4), cuyo avance está en F6. F7.3, F7.4 y F8 del lote se encargan por separado.
- Candidata aceptada `6e8a7c1` (F7.2b.4 sobre `da99956`: @usuario recortado con «…» en la tarjeta del atleta en móvil): E2E de F7.2b 102/102 en Docker y en revisión desde localhost (101/101 sobre `da99956`); regresiones acumuladas en verde; aceptación visual de Diego el 8 dic con cuentas QA temporales, ya borradas; revisión intacta (f72, historial 105). Detalle en `docs/CLOSING_REPORT_F7_2B.md`.

Véase la sección «Lote de actualización F7.2b».

Estado del 8 diciembre (F7.2 del lote de diciembre, Analítica comercial): **F7.2 · CERRADA EN REVISIÓN · INTEGRADA EN `develop` LOCAL (`f7-2-closed` = `bbc5a6f`) · SIN PUSH NI PUBLICAR.**
- «F7.2 de diciembre» = Analítica comercial (embudos y cohortes) de Coach Élite y Super Admin. La F7.2 histórica (Women's Performance: registros e historial) conserva su numeración; su avance está en F6.
- Base: `develop` = `f7-1-closed` = `43a8582`. Rama local `feat/fase-7-2-analytics` (candidata `706898b`), integrada por fast-forward el 8 dic: `develop` = `f7-2-closed` = `bbc5a6f`. Sin push.
- **CE3.D de F7.1** (8 dic): causa acreditada y corregida en el arnés (`docs/CLOSING_REPORT_F7_1.md`, sección J). Integrada con la aprobación de Diego: `develop` = `9d29feb` por fast-forward; `f7-2-closed` se conserva en `bbc5a6f`.
- **Una migración aditiva:** 7 funciones de solo lectura; ninguna tabla, fila, política, Edge ni bandera. Validada en Docker `genesis-f7`, espejo de revisión.
- **Revisión:** instalada y registrada con la aprobación de Diego (historial 104 → 105, huella = Docker, datos previos intactos); aceptación alojada en serie correcta. Producción no consultada.

Véase la sección «Lote de actualización F7.2», `docs/CLOSING_REPORT_F7_2.md` y `docs/F7_2_CHECKPOINT.md`.

Estado del 6 diciembre (F7.1 del lote de diciembre, Command Center): **F7.1 CERRADA EN REVISIÓN · candidata de interfaz aceptada contra revisión · hallazgo de servidor ajeno a F7.1 (D13 L.3).**
- «F7.1 diciembre» = Command Center de Coach y Super Admin (solo interfaz). La F7 histórica (Women's Performance, F7.1–F7.4) conserva su numeración; sus avances se incorporaron en F6.
- Base: `develop` = `f6-closed` = `981e8e8` (F6 aceptada por Diego e integrada; contiene `main` = `1063cd0`). Rama local `feat/fase-7-1-command-center-ui`, sin push.
- Validada en Docker `genesis-f6` y contra `genesis-f5-review` con la candidata exacta (árbol `src/` de `e0d7eb0`); datos QA limpios; producción no consultada.
- Sin SQL, RLS, Edge, contratos, dependencias ni banderas nuevas. Sin `develop`, `main` ni publicación.

Véase la sección «Lote de actualización F7.1», `docs/CLOSING_REPORT_F7_1.md` y `docs/F7_1_CHECKPOINT.md`.

Estado del 6 diciembre (F6 del lote de diciembre): **F6 · INSTALADA EN REVISIÓN · ACEPTACIÓN ALOJADA CORRECTA · FALTA LA ACEPTACIÓN REAL DE DIEGO.**
- Rama local `feat/fase-6-womens-storage-pilot` (sin push), desde `main` = `1063cd0`.
- Instalada en `genesis-f5-review` con la aprobación de Diego: historial 101 → 104, catálogo `f63` idéntico a Docker, 60 tablas previas con sus datos, función de retención v1 sin cron y con la ejecución real desactivada.
- Aceptación alojada: suites F6 93/93, regresiones F0–F5/D13/EVAL en verde, función 16/16 e interfaz 167/167; datos QA limpios.
- Producción no consultada. Sin `develop`, `main` ni publicación.
- Pendiente: aceptación real de Diego en revisión; decisión aparte sobre la purga programada; integración y publicación en otro encargo.

Véase la sección «Lote de actualización F6» y `docs/F6_CHECKPOINT.md`.

Estado del 6 diciembre (F5 del lote de diciembre): **F5 PUBLICADA Y VERIFICADA**.
- Producción: historial 95.
- `main` = `1063cd0` (PR #8), servido en https://genesis-os.diegoenrique1122.workers.dev/ con las banderas V2 e invitaciones apagadas.
- Cierre definitivo (6 dic, 01:55 UTC): verificación posterior en producción correcta (mismo SHA servido, historial 95 con sha256 exactos, datos 56/56 = respaldo + 4 tablas nuevas, bloqueo 8/8, registros sin errores).
- Pendientes: **solo la aceptación visual con el perfil de coach** (Diego). La activación de V2 es un encargo aparte.

Véase la sección «Lote de actualización F5» y `docs/CLOSING_REPORT_F5.md`, sección F5.8.

Estado del 4 diciembre (EVAL): corrección transversal de continuidad de evaluación y propuesta, y auditoría de 429 controles,
validada en revisión en la rama `feat/reevaluation-continuity-20261204`. **Publicada en producción**: servidor (historial 91) e
interfaz (PR #7, `bbcd99e`); aceptación manual de Diego pendiente.
No es F5 ni amplía su alcance. Véase `docs/audits/evaluation-continuity-2026-12-04.md`.

Estado operativo del 4 diciembre: correcciones posteriores a Cloudflare D1 y D3–D12 publicadas mediante PR #5
(`375f10a`) y verificadas públicamente. D13 instalada; producción con historial 89. No se repite instalación.
F5 sigue sin iniciar: faltan revocación de credenciales antiguas en Google y aceptación autenticada; push sin entrega/clic
aceptados. Véase `docs/audits/post-cloudflare-closure-2026-12-04.md`, sección 8, para evidencia y límites de cobertura.

## Estado de publicación actualizado — 3 diciembre 2026

La app histórica preservada y el lote de mejoras F1–F4 están publicados en
https://genesis-os.diegoenrique1122.workers.dev/ desde `main` = `92fa65d` (PR #4).
Supabase de producción tiene las nueve migraciones nuevas registradas (historial 88), con catálogo idéntico al ensayo.
Paquete público verificado 16/16; datos previos conservados. Aceptación autenticada de Diego pendiente; push y dispositivos
físicos sin aceptación. F5 no se inició. Detalle: `CLOSING_REPORT_CLOUDFLARE_MIGRATION.md`.
Este cambio de hosting no sustituye las fases históricas ni declara terminado el piloto.
Aceptación técnica posterior (QA, 3 dic 2026): APTO CON LIMITACIONES para hosting y uso operativo
(`docs/audits/cloudflare-acceptance-2026-12-03.md`). Correcciones de interfaz pendientes de publicación aprobada;
retirar `generate-athlete-analysis` de producción. Sigue pendiente la aceptación autenticada de Diego; F5 sin iniciar.
Bloque de cierre posterior (4 dic 2026): en producción, `generate-athlete-analysis` borrada y `GEMINI_API_KEY` retirado (D2), y
migración D13 `20261204031242` instalada (historial 89; la bandeja deja de recorrer tzdata). Interfaz D1, D3–D12 aceptada en
revisión; su publicación espera el PR de `fix/post-cloudflare-closure-20261203`, que fusiona Diego. Pendientes de Diego: revocar
las claves en Google, recorrido autenticado y push en su dispositivo. F5 sin iniciar
(`docs/audits/post-cloudflare-closure-2026-12-04.md`).

Rama: rebuild/core-architecture. Baseline: 439c036165174a9dc299b604715f50696326830e.
Este documento fija el orden operativo y prevalece sobre instrucciones anteriores que entren en conflicto. Complementa GENESIS_MASTER_CONTINUITY_RECONCILED.md, GENESIS_BETA_EMERGENCY_RELEASE.md, GENESIS_BETA_VISUAL_ANALYTICS_PLAN.md, GENESIS_BETA_EXPANDED_A1_INVENTORY.md y GENESIS_C3B14_3C_PRODUCT_REDUCTION_CONTRACT.md. Los cierres históricos se conservan. La primera tabla literal y las 22 jornadas completas no se recuperaron: no inventarlas.

## Decisiones actualizadas

- Elegir A para beta: una cuenta de atleta independiente, con correo propio y contraseña gestionada por Auth, vinculada al coach Élite como su atleta de prueba. No reutilizar la misma dirección/cuenta ni requerir selección de rol en login. Activación/autogestión según contrato aprobado, sin pagos ni capacidades adicionales implícitas. No generar contraseñas desde el panel ni almacenarlas en texto plano. El Super Admin ve estado y recibe evento persistente de activación/desactivación. Evitar duplicados y carreras. Aislar completamente los datos personales del coach y los de otros atletas; definir en contrato la relación y el efecto de baja/cambio de plan.
- Retirar de todas las pantallas referencias y accesos a modo inmersivo después de migrar la funcionalidad y las dependencias con seguridad. Auditar Core, rutas, RPC, datos existentes y RLS. No borrar perfiles o datos existentes automáticamente.
- Acuerdo posterior: comidas se eliminan tras 48 horas; fotos de físico quedan protegidas hasta confirmar respaldo ZIP, luego se eliminan según regla por implementar. No activar purga sin prueba de respaldo y registro duradero.
- Supabase sigue siendo el gestor; R2 excluido. Solicitud nueva: borrar imágenes a las 48 horas desde recepción confirmada en servidor; aplica a comidas y físico, sujeta a un diseño de respaldo seguro y validación antes de activar cualquier purga. El planteamiento previo de 15 días y protección indefinida queda sustituido como objetivo, pero el conflicto con preservar las tres fotos iniciales y el juego vigente requiere una decisión explícita antes de borrar esas imágenes. Propuesta: exportación ZIP verificable antes del vencimiento; si el respaldo no se confirma, no purgar fotos de físico protegidas. Las fotos de comida podrán purgarse tras registrar evento persistente. El usuario elegirá si acepta una excepción para físico o eliminación estricta de todo a 48 horas. No activar tareas de borrado hasta resolverlo y ensayarlas.
- Compresión en cliente: WebP adaptable, inicialmente 720px/calidad .65 comidas y 1080px/.80 físico, como parámetros de prueba; mantener proporción y orientación, no ampliar imágenes pequeñas, fallback explícito JPEG/PNG si WebP/HEIC falla. No se garantiza tamaño ni preservación idéntica de detalle. Medir bytes, calidad visual, dispositivos y tráfico antes de fijar umbrales.
- Separar evidencia recibida, cumplimiento declarado y tiempos servidor/captura/consumo; conservar registros numéricos y sus metadatos con fuente, unidades y fecha. No inferir honestidad, ingesta o diagnóstico a partir de una foto.

## Método de avance

Al cierre de cada subfase informar porcentaje de la fase según entregables ponderados, evidencia y pendientes. Al cerrar cada fase informar porcentaje global del producto mediante pesos acordados tras auditar alcance y línea base; no confundir porcentaje de checklist con porcentaje de trabajo histórico. Pendiente establecer pesos y avances verificados: no asignar 0 % a trabajo existente ni inventar un porcentaje global. Anotar inicio, fin, pausas, trabajo efectivo y pruebas, y no descontar dos veces el mismo trabajo. Las estimaciones históricas 130–225 h son provisionales y deben recalibrarse con el cambio de alcance; no restar automáticamente horas transcurridas.

## Fases y subfases

### F0. Continuidad y línea base
F0.1 Reconciliar memoria V4/V5, inventario y cierres históricos; localizar tabla original faltante.
F0.2 Auditar ramas, deploy, migraciones, fixtures, diferencias y registrar evidencia.
F0.3 Establecer pesos por entregable y medición de tiempo sin doble conteo.
Estado: base amplia documentada; auditoría de línea base y ponderación pendientes.

### F1. Núcleo, seguridad y ciclo de cuentas
F1.1 Preservar Core y entitlements, planes B2B/B2C y límites (Ignición/Evolución/Élite).
F1.2 Auth, signup, onboarding, relaciones, invitaciones, perfiles, recuperación y estados.
Alta (decisión 27 noviembre): las fotos iniciales son opcionales, con confirmación al omitir y continuidad mediante peso, sesiones y hábitos. Cada foto aportada conserva validación privada de pertenencia y existencia. No se infiere compromiso a partir de la ausencia de imágenes.
F1.3 RLS, RPC, ownership, revocación, bajas y pruebas de acceso cruzado.
F1.4 Programas, versiones y flujo NEW → PENDING_AUDIT → APPROVED; auditoría.
Estado: contratos y migraciones históricas existentes; validar cambios afectados.

### F2. Acceso de coach como atleta y Super Admin
F2.1 Contrato cuenta independiente y vinculación segura; activación Elite y autoaprobación acotada.
F2.2 Alta, recuperación, acceso atleta Elite, sincronización de estado y desactivación.
F2.3 Super Admin: lista de coaches con estado, evento de activación/desactivación, inbox y trazabilidad.
F2.4 Migrar experiencia inmersiva existente; retirar pestañas/acciones y adaptar rutas/Core/RPC sin pérdida de datos; probar downgrade y concurrencia.
Estado: nuevo alcance pendiente; existen componentes y RPC de inmersión que requieren migración.

### F3. Experiencia visual y perfiles

En el portal del entrenador, «Seguimiento» reemplaza «Mis Apps». El primer corte reutiliza la actividad del roster y enlaza al informe de entrenamiento de cada atleta en su ficha. La autogestión personal del coach Élite sigue la cuenta independiente de F2. Los análisis longitudinales y la exportación siguen en F8.

Revisión de controles (27 noviembre 2026). «Mi Tribu» y el chat quedan en el panel del coach, y Ajustes concentra preferencias, identidad visual, invitación de entrenadores y licencia. Se retiraron los accesos de inmersión de Ajustes del coach y de la consola de Super Admin. Super Admin utiliza «Red Global» para mensajes directos y un solo botón de Ajustes. El portal del atleta muestra los accesos existentes según los permisos de las rutas y presenta Running y Triatlón como próximos módulos. Verificado con los siete perfiles en un navegador móvil simulado frente al Supabase aislado, sin cambios al esquema ni a los datos de producción.
F3.1 Super Admin: resumen, coaches, atletas, solicitudes, marca global y una apariencia.
F3.2 Coach: tablero, roster, detalle, preferencias, marca según plan, comunicaciones y solicitudes.
F3.3 Atleta: inicio, tareas, perfil, progreso y navegación móvil.
F3.4 Botones reales, errores/reintentos, accesibilidad, inglés/español, unidades, ventanas y gráficos reales.
Marca compartida: tema, imagen, tamaño y opacidad del coach Élite aplicados a su panel, ficha y aplicaciones de sus atletas. La carga se actualiza al guardar, volver a la ventana y cada minuto mientras la página está visible. Las pantallas antiguas usan las superficies del tema global. Prueba alojada aislada de Crimson y claro en ocho rutas por tema, con comprobación de carga de imagen y cambio de marca en la sesión abierta del atleta.

Acuerdo de marca blanca (27 noviembre): firma mínima de Genesis en rutas autenticadas, con opción Élite para ocultarla en coach y atletas; avatares y logos del entrenador se conservan. Cargadores de entrada verde eléctrico. Consola administrativa con resumen actual, directorio de atletas filtrable y chat inferior; validado en revisión aislada con servicios reales.

Paletas: acceso y registros públicos siempre verde eléctrico; personalización interna de Super Admin/coach Élite, heredada por sus atletas. Selector de idioma y chat usan la misma paleta. Women’s Performance deja de fijar violeta propio; se preservan los colores semánticos de estado y datos.

Estadísticas e historial del atleta: ubicados en General; Entreno conserva el constructor y la aprobación de rutinas. Seguimiento enlaza a General.

F3.5 Matriz de siete perfiles y variantes de plan y género; pruebas escritorio/móvil.
Estado: sistema visual existente y ajustes coach E1 implementados con fixtures; aceptación real pendiente.

### F4. Trainer Pro y programas
F4.1 Onboarding, objetivos, gym/home, niveles y motor canónico ya centralizado.
F4.2 Rutinas, progresión, equivalencias, edición y aprobación según plan.
F4.3 Ejecución por series, RIR, cargas y unidades; ledger e historial.
F4.4 Simetría VIP y sincronización con coach; revisión de contratos y prueba integrada.
Estado: B.2/B.3/B.3.5 implementados históricamente; validación residual.

#### Requisitos de producto para la aceptación de Entrenamiento

- **F1.2 / F4.2 — Alta y programa acordado.** Cada coach gestiona el alta o la invitación de sus propios atletas y les asigna un plan de entrenamiento que él prepara según lo acordado con cada atleta. Debe poder elegir una vigencia de 1, 4, 6, 8 o 12 semanas. La vigencia del programa y la cuenta Auth son conceptos distintos. El flujo exacto de alta por el coach queda por validar con las invitaciones y la autoridad de cuentas existentes.
- **F4.3 — Checklist de ejecución.** Durante la sesión el atleta registra qué completó y los datos reales de cada serie, como repeticiones, carga y RIR cuando correspondan. Al finalizar, el historial conserva la ejecución y su relación con la rutina prescrita, incluidas las omisiones cuando se registren.
- **F4.4 / F8.3 / F8.7 — Informe y progresión.** El coach autorizado debe poder ver por atleta y sesión qué estaba previsto, qué se completó y qué se registró realmente. El módulo de Entrenamiento usa esa ejecución para alimentar el historial y las propuestas de progresión. Cualquier cambio automático de una rutina aprobada requiere una regla de producto propia.
- **F4.3 / F4.4 — Fidelidad del historial.** Comparar la ejecución con la rutina guardada en esa sesión, incluso si después se edita el plan. Distinguir lo completado, lo omitido explícitamente y lo que quedó sin registrar. Validar una sesión parcial, una sustitución de ejercicio y una carga o RIR ausentes. El informe y la progresión deben respetar esas diferencias y las unidades registradas. Queda por decidir si el atleta puede corregir una sesión ya guardada y cómo se conserva la trazabilidad de esa corrección.

### F5. Arquitecto y nutrición
F5.1 Reutilizar A2.1–A2.4 instalados/versionados; no recrear tablas.
F5.2 A2.5 pruebas autenticadas de propietario, coach, terceros, estados y concurrencia.
F5.3 Autoría, revisión, aprobación, selección, plan efectivo y sincronización.
F5.4 Comidas, objetivos y registro de evidencia y horarios con fuentes diferenciadas.
Encuesta nutricional independiente por revisiones: el atleta declara objetivo, gustos, disponibilidad, restricciones y comidas; el entrenador recibe un prellenado editable y puede pedir una nueva respuesta conservando las anteriores y el plan vigente. La preparación desde la encuesta deja cantidades y nutrientes para revisión del entrenador antes de aprobar y seleccionar. Plan efectivo, declaración y evidencia se distinguen en seguimiento. Contrato de horarios y límites históricos en GENESIS_F5_SYNC_Y_EVIDENCIA.md. Validado en Supabase de revisión con servicios reales y navegador.

Estado: integración y aceptación pendientes, base existente.

### F6. Disciplina y evidencia
F6.1 Agua, sueño, pasos manuales, entrenamiento, dificultades y registro diario.
F6.2 Comidas previstas, cumplimiento declarado, evidencia, trazabilidad y sincronización.
F6.3 Peso, fotos de físico, registro de progreso, objetivos, rachas e insignias.
F6.4 Compresión y retención 48 horas, respaldo, control de errores, auditoría y limpieza idempotente; resolver excepción de fotos protegidas.
F6.5 Coach visualiza datos, alertas y detalle real; pruebas de permisos.
Estado: pipeline diario, firmas privadas, monitoreo e insignias existen; alcance completo y nueva política pendientes.

### F7. Women's Performance
F7.1 Consentimiento informado, privacidad, revocación y acceso autorizado.
F7.2 Registros e historial, ciclo, síntomas y recuperación sin inferencias clínicas falsas.
F7.3 Contexto de entrenamiento/nutrición y propuestas revisadas por coach.
F7.4 Integración, seguridad y pruebas por elegibilidad.
Estado: Women’s Performance sustituye la pantalla anterior. Registra inicio de período, síntomas, energía y recuperación en un historial privado. Agrupa por fecha sesiones, autorreporte de comidas y sueño, y enlaza Entrenamiento, El Arquitecto y Disciplina. La atleta Élite elegible puede compartir un tema con su entrenador asignado y recibir una respuesta en la app correspondiente. La respuesta acompaña la revisión del plan en los flujos existentes, sin alterar rutinas ni macros automáticamente. Revocación y reasignación verificadas en Supabase de revisión. El registro legacy se copió a un archivo privado y se verificó que conserva el mismo contenido.

### F8. Panel e historial numérico

Primer corte en «Seguimiento → Ver estadísticas e historial»: hasta 50 sesiones con el entrenador asignado, incluidas las de sus programas anteriores, con cobertura de series, volumen externo y pesajes fechados de los controles. Reutiliza el informe de ejecución y los permisos existentes. La misma vista incorpora auto-reportes por fecha y referencias de evidencia, series y carga por grupo y patrón registrados, e1RM por sesión con protocolo explícito, cruce por fecha con sueño/VFC/FC en reposo y exportación Excel. Mantiene fuentes separadas y deja visibles los datos faltantes. El historial actual no registra por comida las horas de captura, recepción o consumo, ni estrés con una escala estable; esos análisis dependen de ampliar el registro. Los grupos sin clasificación y el equipo ausente se muestran sin inferencias.
F8.1 Registro duradero de peso, grasa medida cuando exista, días, fotos y cobertura; permisos.
F8.2 Evidencia nutricional frente a tendencia, sin diagnosticar ni imputar conducta.
F8.3 Tonelaje por grupo y evolución; series efectivas por patrón y distribución.
F8.4 e1RM Epley en ejercicios comparables con cobertura y límites.
F8.5 Mapa horario diferenciando captura, recepción y consumo.
F8.6 Rendimiento frente a sueño, estrés y recuperación como asociación, no diagnóstico.
F8.7 Gráficos con unidades, fechas, datos faltantes, versiones y exportación.
Estado: fuentes y servicios existentes; agregados y aceptación ampliada pendientes.

### F9. Comunicación, notificaciones y extras
F9.1 Chat privado/comunidad y autorización por rol/plan.
F9.2 Notificaciones internas, push, eventos y validación real de entrega.
F9.3 Insignias, recordatorios, branding, referidos y solicitudes: solo acciones verificadas.
F9.4 Auditor IA: revisar dependencia externa y cuota, sin suponer cierre.
Estado: implementaciones históricas significativas; comprobar integración residual.

### F10. Cierre y lanzamiento beta
F10.1 Netlify candidata, variables públicas, rutas SPA y Auth redirects.
F10.2 Siete perfiles reales y pruebas de escritorio/móvil, errores, persistencia, RLS y sincronización.
F10.3 Validar Women's, Disciplina, historial, compresión y retención según decisión final.
F10.4 Corregir bloqueos, aceptación piloto y registro de versión y despliegue.
Estado: candidata Netlify verificada al 31 octubre; no es aceptación integral.

### F11. Producto completo después de beta
F11.1 Running y Triatlón/Ironman: tarjetas visibles «En desarrollo» hasta implementación real.
F11.2 Integraciones reales de wearables y recuperación, cuando se aprueben.
F11.3 Consolidación operativa, mejoras comerciales, escalabilidad y evolución.
Estado: pendiente; no mezclar con bloqueos beta salvo decisión posterior.

Criterios de todo cierre: evidencia, permisos, estados de carga/error, datos reales o fixtures identificados, integración afectada, build y pruebas proporcionales. Mantener memoria en Git y registrar cambios de alcance.

## Flujos integrados pendientes de aceptación

- **F1.2–F1.3 / F4.2 — Continuidad del atleta.** Definir y probar qué se mantiene accesible al vencer o renovar un programa, cambiar de coach o bajar de plan. Verificar por separado la cuenta, el historial del atleta y los permisos del coach saliente y entrante.
- **F5.4 / F6.2 / F6.5 — De la comida prevista al informe del coach.** Definir qué versión vincular si el plan cambia durante el día. Mostrar por separado lo previsto, lo declarado y la evidencia recibida, con visibilidad por consentimiento de la asignación.
- **F6.3–F6.4 / F8.1 — Progreso después de la purga.** Definir qué fotos de físico quedan protegidas, qué confirma un ZIP utilizable y qué métricas e historial permanecen disponibles al vencer la evidencia.
- **F7.1–F7.4 — Women’s Performance en el flujo del coach.** Definir qué datos puede compartir la atleta y qué puede usar el coach para sugerir ajustes de entrenamiento o nutrición. Validar elegibilidad, revocación y revisión de las propuestas.
- **F8.1–F8.7 — Informe longitudinal y exportación.** Verificar que el historial conserva unidades, fechas, cobertura y versiones. Mostrar datos faltantes de forma explícita y distinguir métricas calculadas de registros originales.
- **F2.4 / F3.5 / F10.2 — Retiro de inmersión y aceptación por perfil.** Verificar que los datos y flujos existentes siguen accesibles por las nuevas rutas y probar los siete perfiles en escritorio y móvil, incluidos cambios de plan y permisos cruzados.


## Ruta de trabajo tras el checkpoint 9fe6539

1. **F5 alojada.** P3-base queda pausada en el trozo 2 tras tres rechazos del MCP. Conservar el proyecto de revisión y el volcado. Confirmar un flujo admitido que muestre la confirmación SQL antes de reanudar. Completar la comparación con P2 antes de solicitar P3a para A2. Revisar la coexistencia por separado.
2. **F4.3/F4.4 en local.** Mientras se resuelve P3-base, validar el recorrido del atleta desde la rutina prescrita hasta una sesión parcial guardada y comprobar cómo la lee el coach autorizado. Reutilizar el historial existente y documentar dónde falta distinguir omisión, dato ausente o sustitución. Usar ese resultado para delimitar el informe y la progresión.
3. **F1/F2/F4.2.** Acordar cómo inicia el coach el alta y qué ocurre al vencer, renovar, cambiar de coach o bajar de plan. Validar asignación del programa propio de 1, 4, 6, 8 o 12 semanas y continuidad del historial.
4. **F5.4/F6 y F7.** Conectar plan de comidas, registro y evidencia con permisos y respaldo verificados. Cerrar el contrato de consentimiento de Women’s Performance y validar cómo sus datos autorizados informan las propuestas de entrenamiento y nutrición.
5. **F8/F10.** Integrar el historial y los informes del coach, y validar el prelanzamiento de Nutrición / Arquitecto, Entrenamiento, Women’s Performance y Disciplina con los siete perfiles. Running e Iron Man quedan en F11.

## Identidad en la pestaña del navegador

Sustituir el favicon violeta predeterminado por el logotipo oficial de Genesis Suite, y revisar el icono de aplicación instalada (manifest) cuando se disponga del archivo oficial. En la captura aportada solo aparece el icono actual; no se ha identificado un archivo oficial inequívoco en el repositorio. No sustituirlo por una marca inventada. Pendiente recibir o identificar el logo y verificar legibilidad a tamaños pequeños.


## F0.2 — comprobación parcial de continuidad (12 noviembre 2026)

- Antes de este registro, desarrollo apuntaba a f14ed71dca86bd7cd0e6c56aafefee968c8ccd0b; beta a 6764bbc4d9ed2f170605c1e0d633d8da4b6d1e2f y main a df96a0986cdda37e5ccff2f9c728a5243b597cc1. Beta y desarrollo divergen desde bdcbe4d81316d7fefbbdd241a5c4802aed68056c: cinco y cuatro commits respectivamente. No integrar automáticamente sin revisar diferencias.
- CoachSettings.jsx tiene el mismo blob 995afd7f2f4742b65a2efef7052c8f764aeed255 en ambas ramas. Beta incorpora lint:changed, ausente en desarrollo; evaluar su integración y limitaciones antes de usarlo como puerta.
- Netlify informa deploy beta 6ae7866423f7ddbc4abc1d62 READY con commit 6764bbc4d9ed2f170605c1e0d633d8da4b6d1e2f. Esto no certifica acceso autenticado ni aceptación beta.
- El proyecto Supabase figura ACTIVE_HEALTHY, pero la consulta de migraciones falló por autenticación del usuario postgres (28P01). No se comprobó paridad de migraciones ni se alteró la base.
- Docker existe en el ordenador del usuario, pero no en el entorno de trabajo remoto. No se ejecutaron pruebas Docker, build ni pruebas autenticadas en esta revisión.
- Pendiente: reconciliar cambios de verificación entre ramas, restablecer lectura de migraciones, auditar fixtures y cierre A2.5 en laboratorio aislado, y establecer ponderación de F0. No se cierra la subfase ni se calcula porcentaje global.
- La política posterior de fotos de comidas a 48 horas y protección de físico hasta respaldo ZIP confirmado prevalece sobre la propuesta previa de eliminación estricta en este documento. La regla posterior al respaldo y tratamiento de fotos iniciales y vigentes requieren diseño antes de activar cualquier purga.


## F0.2 / A2.5 — preflight local comunicado (12 noviembre 2026)

- Salidas aportadas por el usuario: rama local audit/f1 limpia en 07fb4f20946ea7288ff13333bceb91cc7b4598ec, con commits locales de herramientas y configuración del laboratorio; preservar y reconciliar antes de integrar. No se ha comprobado su publicación remota.
- Docker 29.8.2 disponible; servicios genesis-local-lab saludables al momento de la revisión. Postgres 17.6, API local 127.0.0.1:54321. El volumen local y 27 tablas públicas existen; no se encontró historial supabase_migrations ni objetos de nutrición persistentes en postgres.
- Los conteos son 3 usuarios, 2 atletas, 1 programa y 1 sesión. Los 3 perfiles (1 coach y 2 atletas) tienen cuentas Auth y contraseña configurada; no se probaron inicios de sesión. No se recopilaron credenciales.
- Los hashes Git de A2.1, A2.2, A2.3 y la prueba A2.3 coinciden con desarrollo: 37375e1ddadb0a3554f5b0bef65b2a0406e68c0f, 086b64787f25f305bc0762a507dda1d4fbb47693, 4db005f696d49c2634c825f89052ef53c791d4dd y fda969a3e8d315b75ead4f8fbc8418231c9fe3b4, respectivamente.
- La prueba histórica A2.3 inserta migraciones en una transacción y hace rollback; por ello la ausencia actual de objetos de nutrición es compatible con ese procedimiento y no prueba pérdida ni fallo. A2.5 REST autenticada, concurrencia y aceptación visual siguen pendientes. No se ejecutaron migraciones ni pruebas en esta revisión.
- Para probar REST, los objetos deben ser visibles desde sesiones de API; las migraciones no confirmadas de una transacción ajena no bastan. Diseñar entorno aislado y verificable antes de aplicar cambios, preservando el laboratorio y sus credenciales. La opción experimental de múltiples stacks requiere CLI >=2.119.0; el proyecto tiene fijada 2.116.0, por lo que no se asume disponible ni se actualiza automáticamente.

## Actualización de producto · 28 noviembre 2026
- General: estadísticas compactas con expansión; un solo informe, sin duplicación en Entreno.
- Avisos: restauración de configuración push y despacho automático; navegación y bandejas de coach/atleta, conservando el motor existente.
- Élite: firma/acceso configurable a Instagram o Mensajes, heredado por sus atletas; conserva marca blanca.
- Cambio de objetivo confirmado por Diego: solicitud del coach, evaluación del atleta y decisión del coach con historial; el plan vigente se conserva hasta su revisión, sin reiniciar el alta.
- Encuesta legible y contraste de paletas compartido. Evidencia y límites en `GENESIS_MASTER_CONTINUITY_RECONCILED.md`, sección «F3.4 / F5 — estadísticas compactas, avisos y revisión de objetivos».
- Pendiente: aceptación de Diego en producción. No se declara cierre general de F5/F6 ni del piloto completo.

## Traducción y uso del protocolo · 28 noviembre 2026
- Interfaz ES/EN integrada en módulos, formularios, encuestas, historial y controles pendientes; conserva contenido de usuarios y valores internos. Comprobación de cobertura incluida en `npm run verify`.
- Guía desplegable de NEW / PENDING_AUDIT / APPROVED junto al selector: revisión de rutina separada de activación/renovación del programa, nutrición versionada y cambio de objetivo. Cambiar el selector no guarda cambios de ejercicios.
- Evidencia y contrato en `GENESIS_MASTER_CONTINUITY_RECONCILED.md`, sección «F3.4 — traducción de interfaz y guía del protocolo». Pendiente aceptación visual de Diego; no se declara cierre global de F5/F6.

## Biblioteca de ejercicios del coach · 28 noviembre 2026
- Ficha → Entreno: catálogo inicial de 101 ejercicios / 13 grupos; búsqueda por músculo/nombre, zonas de énfasis y filtros por equipo/entorno. Añadir o sustituir con dosis conservada; prellenado editable y ejercicios personalizados.
- Rutina desde cero y días adicionales; borrador local hasta guardar/aprobar. Conserva historial, generador y permiso Élite. Zonas prácticas sin promesas de aislamiento muscular.
- Contrato y evidencia de navegador con servicios reales del aislado en `GENESIS_MASTER_CONTINUITY_RECONCILED.md`, sección «F4.3 — biblioteca de ejercicios para el coach». Pendiente aceptación visual de Diego en producción.

## Lote de actualización F1 · objetivos, imágenes y rendimiento (1–2 dic 2026)

Numeración propia del lote: no sustituye F0–F11 de este mapa. Las decisiones anteriores se conservan.

**Objetivos** (corresponde a F1.2, F4.1, F5.4 y al cambio de objetivo del 28 nov):
- **Contrato central** con cuatro códigos estables: MAINTENANCE, MUSCLE_GAIN, RECOMPOSITION y FAT_LOSS, con etiquetas ES/EN que solo se muestran.
- **Valores heredados:** se conservan sin convertir.
  - «Pérdida de Grasa» y «Ganancia Muscular» tienen correspondencia inequívoca.
  - «Recomposición» es ambigua y se aclara en una revisión voluntaria (cambio de objetivo).
- **Flujos separados:**
  - la encuesta es contexto;
  - el cambio de objetivo necesita aprobación del coach;
  - la reevaluación es versionada.
- **Estimadores existentes** (Mifflin-St Jeor y el reparto por kilo heredado), con las mismas reglas. Ante un objetivo ambiguo o datos ausentes devuelven un resultado que requiere revisión.

**Compresión en cliente** (decisión «Compresión en cliente» y F6.3/F6.4, solo la compresión):
- **Dónde:** fotos iniciales, progreso y comidas. Perfiles 720 px / 0,65 y 1080 px / 0,80, sin cambios tras medirlos.
- **Formato:** WebP, con JPEG verificado como alternativa.
- **Antes de decodificar:** límites de píxeles e integridad del archivo.
- **Sin cambios:** retención y purgas.

**Índices con evidencia** (sin subfase directa; sirve a F9.2 y F11.3):
- **Añadido:** `system_notifications (created_at desc)` para la actividad del Super Admin, de unos 5,7 s a unos 1,2 ms con 301 000 avisos sintéticos.
- **Descartados con medida:** el chat y las claves foráneas sin índice.

**Estado:** instalado y registrado en revisión (`20261201222303` y `20261201225919`). Las pruebas posteriores pasan: F1 30/30, F0 117/117, fotos 13/13, E2E 32/32 y alta 27/27. Rama `feat/fase-1-goals-storage`, sin publicar. Detalle en `docs/CLOSING_REPORT_F1.md`.

**Pendiente:**
- aceptación de las etiquetas por Diego;
- decidir el fin de la aceptación de textos heredados;
- paginación y RLS por fila del chat (hallazgo);
- validación en Safari y en dispositivos reales.

## Lote de actualización F2 · motor nutricional y revisión de propuestas en El Arquitecto (2 dic 2026)

Numeración propia del lote: no sustituye F0–F11 de este mapa. Las decisiones anteriores se conservan.

**Motor** (corresponde a F5.4):
- reglas centralizadas y versionadas: Mifflin-St Jeor por defecto; el factor de actividad incluye el ejercicio; objetivos de F1; 4/4/9 con redondeo visible;
- rationale persistido;
- `REVIEW_REQUIRED`, `PROFESSIONAL_REVIEW` e `INFEASIBLE` sin cifras inventadas;
- propuesta de 7 días con candados y modos de precisión (3/5/10 % y HÁBITOS);
- cero sugerencias de suplementos.

**Propuesta y tarea** (F5.3 y F9.2):
- toda revisión nueva de la encuesta (respuesta, cambio de objetivo o reevaluación) crea en el servidor, en la misma transacción, una propuesta con clave (atleta, revisión) que es la tarea del coach;
- el cálculo lo hace el navegador de quien originó el evento, y el servidor lo valida (origen, permisos, estado, revisión vigente, cifras con los datos actuales) y lo persiste de forma atómica e idempotente;
- estados de bloqueo visibles (sin coach, Ignición, sin programa nutricional);
- sin generación masiva al instalar.

**Edición y vigencia** (F5.3):
- explicación del cálculo, comparación vigente/borrador, sustitución revalidada y candados por clave estable;
- regeneración explícita y trazada;
- aprobada ≠ vigente: una versión futura se programa sin quitar el plan de hoy;
- cola de vigencias y «Repetir semana» encadenable, con un resolutor único.

**Disciplina** (F3, solo compatibilidad): el registro diario cuenta las comidas del día de la semana resuelto. Antes un plan de 7 días no se podía registrar.

**Ajustes de la revisión de cierre** (migración `20261202032725`):
- **Interrupción:** recuperación de la propuesta `PENDING` al volver a abrir la app, sin duplicados ni pérdida de ediciones.
- **Cambio de objetivo:** hereda la última actividad declarada, con revisión y fecha de procedencia; el atleta la confirma o la cambia, y si no existe se pide solo ese dato.
- **Alergia no reconocida:** ficha sin menú hasta que la aclaración queda registrada.
- **Zona horaria:** la del plan del atleta; si falta, confirmación explícita.
- **Criterios:** las tolerancias son criterios operativos; los rangos automáticos son límites técnicos, no garantías clínicas.

**Estado:** instalado y registrado en revisión (`20261202005535`, `20261202011916`, `20261202014755` y `20261202032725`; historial 90). Pruebas posteriores:
- F2 107/107, F1 30/30, F0 117/117, fotos 13/13 y concurrencia 15/15;
- E2E F2 41/41, con regresión F1 32/32 y alta 27/27.

Rama `feat/fase-2-architect-engine`, sin publicar. Detalle en `docs/CLOSING_REPORT_F2.md`.

**Pendiente:**
- publicación con plan propio;
- validación en Safari y en dispositivos físicos;
- revisión profesional de la lista de señales clínicas.

## Lote de actualización F3 · Disciplina «Hoy»: planificación, registros y seguimiento (2 dic 2026)

Numeración propia del lote: no sustituye F0–F11 de este mapa. Corresponde sobre todo a **F6** (F6.1 registro diario, F6.2
comidas previstas y cumplimiento declarado, F6.3 revisión de rachas e insignias sin cambios, F6.5 seguimiento del coach y
permisos), con F3.4 (ES/EN, móvil) y F10.3 (validación de Disciplina). Las decisiones anteriores se conservan.

**Contrato:**
- PREVISTO (tipo de día y comidas por el resolutor de F2), EJECUTADO REGISTRADO (Trainer Pro), DECLARADO (comidas,
  entrenamiento sin sesión, hábitos) y EVIDENCIA VISUAL (foto opcional) separados en dominio e interfaz.
- Calendario mínimo explícito del coach Élite (patrón semanal entreno/descanso desde hoy o una fecha futura, con traza); sin
  calendario, planificación desconocida. El atleta declara el tipo de día solo para leer una variante nutricional.
- Estados canónicos REALIZADO, PARCIAL, NO_REALIZADO, SIN_REGISTRAR y NO_PROGRAMADO; indicadores de contexto desconocido y de
  detalle insuficiente; nada empieza marcado; vacío = sin dato.
- Adherencia y cobertura por ámbito, sin puntuación global; semana sumando numeradores y denominadores.
- Escritura por ítem con revisión, idempotencia, conflicto visible, fecha local explícita (hoy o ayer) y zona original del día.
- Sin doble declaración de entrenamiento cuando Trainer Pro registró la sesión; históricos con su procedencia, sin conversión.

**Cierre del camino antiguo (F3.1, revisión de cierre):** la verificación adversarial con sesiones reales demostró que el RPC
anterior, la escritura directa de `daily_logs` y `discipline_metrics` eludían elegibilidad, ventana, revisión y la guarda de F3.
Migración `20261202181702`: RPC anterior retirado, sin INSERT/UPDATE directos, guarda estricta y resumen privado cerrado; los
registros anteriores a F3 se muestran y no se cuentan. Se mantienen la ventana hoy/ayer y el calendario semanal mínimo.

**Estado:** instalado y registrado en revisión (`20261202161645` y `20261202181702`; historial 92). F3 74/74, F2 107/107, F1 30/30, F0 117/117,
fotos 13/13, ciclo 17/17, concurrencia 14/14, verificación adversarial 9/9, E2E F3 24/24 y regresión E2E alojada F2 41/41, F1 32/32 y alta 27/27. Rama `feat/fase-3-discipline-today`, sin
publicar. Detalle en `docs/CLOSING_REPORT_F3.md`.

**Aceptación:** cierre aceptado e integrado en `develop` (`3a22065`, etiqueta `f3-closed`); ventana de escritura hoy/ayer confirmada.

**Pendiente:** publicación con plan propio después de F1 y F2 (F3, F3.1 y su interfaz en la misma ventana); Safari y dispositivos
físicos; excepciones de calendario y objetivos de hábitos (fuera de F3).

## Lote de actualización F4 · Decisiones de hoy y recordatorios de continuidad (2 dic 2026)

Numeración propia del lote: no sustituye F0–F11 de este mapa. Corresponde sobre todo a **F3.2** (tablero del coach), **F6.5**
(el coach ve datos y alertas reales), **F9.1–F9.2** (comunicación y notificaciones) y **F1.3** (renovación). Las decisiones
anteriores se conservan.

**Contrato:**
- Pestaña «Hoy» del coach con cuatro colas: CONTACTO (chat sin responder, Women's compartido, arranque sin registros),
  REVISIONES (propuestas F2, rutina, cambio de objetivo, reevaluación), CONTINUIDAD (objetivo heredado ambiguo, renovación,
  vencido reciente, hitos 28/56, fin de versión nutricional) y REGISTROS (inactividad ≥ 72 h y caída de cobertura de 20 pp, Élite).
- Calculada en servidor al abrir o refrescar; sin cron; la lectura no escribe. No diagnostica, no prescribe, no aprueba ni envía.
- Inactividad = ausencia de registros elegibles (sesión Trainer Pro o declaración F3, NO_REALIZADO incluido) en instantes del
  servidor; zona explícita; Día 1 = inicio. Sin alerta si no ha empezado, está cancelado, vencido, pausado o sin acceso.
  Ignición y Evolución: «seguimiento no evaluable». Peso solo descriptivo.
- Tarjetas con clave y sello estables; OPEN, SNOOZED, INFO_REQUESTED y DISMISSED con revisión esperada, idempotencia y
  conflicto visible. Chat: borrador editable con confirmación explícita y revalidación; nunca envío automático.
- Recordatorios propios del atleta (renovación, hito, retorno), descartables e independientes del coach.
- Capacidad heredada (`max_clients_limit`, `active_clients_count`) sin lectores y marcada LEGACY; coaches referidos con el
  conteo canónico de F0.

**Estado:** instalado y registrado en revisión (`20261202203000`; historial 93) con catálogo idéntico al probado en Docker.
119 unitarias; SQL F4 92/92; ciclo 11/11; concurrencia 18/18; paridad 5/5; escala 9/9 (149 atletas, p95 HTTP < 0,6 s,
≤ 25 tarjetas y ≤ 32 KiB; atleta 150 rechazado); E2E F4 23/23; regresiones F0 117, F1 30, F2 107, F3 74, fotos 13, F3.1
adversarial 9/9 y E2E F3 24, F2 41, F1 32, alta 27; datos 52/52. Rama `feat/fase-4-coach-triage`, sin publicar. Detalle en
`docs/CLOSING_REPORT_F4.md`.

**Aceptada e integrada (2 dic 2026):** `develop` = `f4-closed` = `47d6b9b`. Decisiones confirmadas en la revisión: sin lote
administrativo en la interfaz (solo servidor); sin alertas de inactividad para Ignición y Evolución sin cadencia acordada; peso
descriptivo, sin expectativas inventadas.

**Pendiente:** publicación coordinada con F1–F3.1 dentro de la migración a Cloudflare
(`docs/CLOUDFLARE_MIGRATION_CHECKPOINT.md`); Safari y dispositivos físicos.

## Corrección transversal EVAL · continuidad de evaluación y controles (4 dic 2026)

Fuera de la numeración F0–F11 y del lote de diciembre: no inicia F5. Afecta a las capas C (evaluación), D (propuesta) y E
(plan) y a los controles que las tocan. Las decisiones anteriores se conservan.

**Contrato:**
- Un solo canal abierto para pedir datos al atleta (encuesta, reevaluación nutricional o cambio de objetivo), individual y del
  coach asignado; «Actualizar evaluación» en General con motivo, alcance, confirmación previa, continuar, reemplazar o cancelar.
- Siguiente paso único calculado en servidor (13 códigos con texto para coach y atleta); una encuesta válida sin propuesta se
  prepara sin volver a preguntar; sin programa con nutrición no se pide nada.
- Versión del cuestionario (2) separada de la versión de la app y de la revisión de respuestas; respuestas antiguas conservadas,
  solo se informa lo que falta; precarga sin inventar valores; origen y versión en cada revisión nueva.
- (EVAL.5) Un cambio cosmético del cuestionario no pide nada; una pregunta nueva necesaria pide solo lo que falta: el atleta lo
  completa en El Arquitecto (`COMPLETE_MISSING`, revisión `MISSING_UPDATE`) sin repetir la encuesta, con respuestas, revisiones
  y plan intactos. La reevaluación guarda y valida solo los módulos solicitados (EV-15 cerrado también en el servidor).
- Semáforo: revisión y acceso; nunca reinicia (vuelta a «Nuevo» rechazada en servidor). Activar programa no crea ni aprueba
  planes; aprobar, seleccionar y entrar en vigor se explican por separado.

**Estado:** servidor (EVAL + EVAL.5) e interfaz validados en Docker y revisión (historial 97); el Worker de revisión sirve `d29a376` (EVAL.6) y pasa EVAL, encuesta, F1 y F2. **Servidor publicado en producción el 4 dic** (89 → 91, tras respaldo y ensayo; datos intactos). Interfaz publicada con el PR #7 (`bbcd99e`) y verificada sin cuentas; aceptación manual de Diego pendiente. Detalle en las secciones 13 y 14 del informe.
**Pendiente:** aprobación de Diego → respaldo, ensayo `--batch eval`, servidor y PR. Safari y dispositivos físicos.
Huecos de entrenamiento anotados para el lote F5 sin implementarlos.

## Lote de actualización F5 · Trainer Pro auditado, volumen y tendencias, alertas en «Hoy» (4–5 dic 2026)

Numeración propia del lote; no es la F5 histórica de este mapa («Arquitecto y nutrición»). Corresponde sobre todo a:
- **F4.3–F4.4:** ejecución, historial y fidelidad;
- **F8.3 / F8.7:** informe y progresión;
- **F6.5:** el coach ve alertas reales.

Se ejecutó según la «ADENDA OBLIGATORIA · CORRECCIONES Y CONTRATO DE CIERRE F5». Las decisiones anteriores se conservan.

**Contrato:**
- **Escritura.** Una sola vía, la RPC de Trainer Pro. Se amplía el formato 2 con la revisión `f5-execution-1`, que exige motivo al sustituir y al omitir. El servidor añade catálogo, grupo, equipo, autor y hora. v1 y D4 no cambian. Las sesiones siguen siendo inmutables.
- **Volumen.** Solo cuentan las series ejecutadas, con categorías RIR 0–4 / 5 / > 5 / no registrado. Sin doble conteo y con clasificación versionada.
- **Referencias.** MV/MEV/MRV las configura el coach Evolución o Élite, sin valores por defecto, con revisión, conflicto e idempotencia.
- **Rendimiento.** e1RM Epley documentado. La «tendencia de rendimiento a la baja» exige A > B > C comparables, y una sustitución la interrumpe. Lo no comparable se muestra como tal y nunca se cuenta como cero.
- **Contexto energético.** Se usa el déficit planificado de F2. El consumo real queda como desconocido; `FAT_LOSS` es solo una salvaguarda. El coach decide.
- **Tarjetas.** Tres categorías nuevas en la cola de F4: `PERFORMANCE_TREND`, `VOLUME_REFERENCE` y `PAIN_SIGNAL`, una por evidencia. Sin push, correo ni mensajes automáticos.
- **Pantallas.** Disciplina (F3) toma la sesión sin volver a preguntar. Historial es la fuente común (ES/EN, Excel y PDF de las mismas filas). Entreno resume y enlaza a Historial.
- **F5.2b.** Hechos derivados al registrar la sesión, por disparador, para el rendimiento de la cola. La salida es idéntica a la de F5.2.
- **F5.7.** Rendimiento de «Hoy»: la cobertura de Disciplina de F4 pasa a PL/pgSQL con la misma consulta, para que su plan se guarde en la sesión en lugar de rehacerse en cada una de las 100 llamadas por lectura. Ninguna tabla cambia y la salida es idéntica.

**Estado:**
- **Migraciones.** `20261205010000`, `20261205020000`, `20261205030000` y `20261205040000` (F5.7), instaladas y registradas en revisión (historial 97 → 101), con el catálogo `f54` idéntico al probado en Docker.
- **Docker.** Suites 111/111. Sin cada migración fallan por la garantía ausente. Ciclos A/B 23/23, 24/24 y 22/22; equivalencia 656/656; concurrencia 23/23; escala 13/13; E2E 40/40; `npm test` 175/175.
- **Revisión.** Suites F5 119/119, regresiones SQL iguales (F0 117, F1 30, F2 107, F3 74, F4 92, EVAL 125, D13 12), E2E F5 40/40 y regresiones E2E 213/213 (con `f53`); con `f54`, E2E F5 40/40 y F4 23/23.
- **F5.7 (5 dic).** Equivalencia 3 775/3 775 más Women's 68/68. Docker por HTTP real: 149 atletas, 576–595 → 388 ms. Revisión: 149 atletas, 805 ms (cota 890,3); 105 atletas, 740,2 ms; peor muestra 1 392,2 ms; 0 errores.
- **Rama.** `feat/fase-5-trainerpro-fatigue`, sin publicar. Detalle en `docs/CLOSING_REPORT_F5.md` y `docs/F5_CHECKPOINT.md`.

**CERRADA EN REVISIÓN (F5.7); publicada en F5.8.** El bloqueo de F5.6 (149 atletas: 973 ms de servidor y 1 092 ms con red) se resolvió sin ampliar el servidor ni cambiar reglas. La muestra de 8,5 s queda con la causa no determinada y documentada.

**F5.8 · Publicación (5–6 dic 2026).** Diego revisó el cierre: `develop` = `f5-closed` (`5502d15`). Sobre una copia restaurada de producción:
- ensayo del lote 689/689;
- procedimiento de producción 91 → 95;
- reversión con datos posteriores a F5, 30/30;
- «Hoy» por HTTP a 105 y 149 atletas: peor media 476,1 ms, 0 errores;
- E2E de la candidata y de la interfaz publicada en verde.

**F5 PUBLICADA Y VERIFICADA (6 dic 2026).**
- **Migraciones.** Aplicadas y registradas en producción, una a una con su huella: historial 91 → 95; datos previos 56/56 idénticos.
- **Interfaz.** PR #8 fusionado (`1063cd0`), servido y verificado: paquete 16/16, navegador 13/13, textos F5 7/7, secretos 0, bloqueo de Netlify 8/8 y registros sin errores.

Detalle en `docs/CLOSING_REPORT_F5.md`, sección F5.8.

**Pendiente:**
- aceptación visual con el perfil de coach («Hoy», «Entreno» e «Historial»), que hace Diego con su sesión sin guardar cambios (pasos en `docs/CLOSING_REPORT_F5.md`, F5.8 L);
- activar `VITE_TRAINER_PRO_V2_WRITE` en producción, como paso explícito;
- Safari y dispositivos físicos.

**Registrado aparte (fuera de F5):**
- **Generación personalizada de la rutina inicial.** Hoy `generateWeeklyRoutine` da una plantilla por entorno y plan, que el coach edita.
- **SFR (relación estímulo/fatiga).** No hay fuente de datos; decidir si será una referencia del coach o una valoración del atleta.
- **Músculos secundarios en el catálogo.**
- **Corrección y edición de sesiones.**

## Lote de actualización F6 · Women's «Mi ruta», ciclo de vida de la evidencia, permisos, preferencias y métricas del piloto (6 dic 2026)

Numeración propia del lote. Corresponde sobre todo a:
- **F6.1–F6.5:** Disciplina y evidencia;
- **F7.1–F7.4:** Women's Performance;
- **F9:** preferencias de correo, sin envío;
- **F10:** métricas del piloto.

**Contrato** (detalle en `docs/F6_CHECKPOINT.md`):
- **Evidencia de comidas.** Vence a las 72 h de recibirse o 24 h después de la revisión del coach Élite (lo que llegue antes).
  - Alta y progreso nunca entran.
  - El mapa decía 48 h para comidas y físico; rige el encargo y la cifra definitiva queda pendiente.
  - Función interna `genesis-meal-evidence-retention`: clave secreta, `DRY_RUN` por defecto, `EXECUTE` desactivado; sin cron.
  - ZIP de alta y progreso verificado; por sí solo no autoriza borrar.
  - Una foto borrada solo se recupera desde un respaldo verificado que incluya el binario.
- **Women's «Mi ruta».**
  - Objetivo, bloque, semana y actividad de hoy desde las versiones vigentes; «sin informar» si falta algo.
  - No lee ni infiere el ciclo.
  - Permiso, solicitud y registro privado separados; solicitud deduplicada por la cola F4.
  - Revocación en la siguiente consulta.
  - Guarda clínica que bloquea intensificar el déficit.
- **Permisos.** Matriz de siete perfiles; `instagram_handle` protegido en el servidor; marca blanca solo Élite.
- **Correo.** Tres categorías (las promocionales, expresas y desmarcadas), historial de concesión y revocación, B2B/B2B2C; sin envío.
- **Métricas del piloto.** Solo Super Admin; tasa de acción (no precisión); «Sin datos»; fuera del camino crítico de «Hoy».

**Estado:**
- **Docker:**
  - suites F6 93/93 (push 10/10) y ciclo 29/29;
  - regresiones F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, D13 12, EVAL 125 y alta 13;
  - E2E de interfaz 166/166; «Hoy» por HTTP 19/19 (149 atletas: media 409 ms, máximo 670 ms);
  - `npm run verify` correcto.
- **Revisión** (transacciones revertidas):
  - ensayo combinado con huellas `f54 → f63 → f54` idénticas a Docker y 60 tablas sin cambios;
  - suites F6 93/93 y las mismas regresiones.
- **Revisión, instalada** (aprobación de Diego, 6 dic 2026; `docs/CLOSING_REPORT_F6.md`, A.7 y B.8):
  - historial 104, catálogo `f63`, 60 tablas previas idénticas; función v1 con sha256 del lote, sin cron, `EXECUTE` en 409;
  - suites F6 93/93, las mismas regresiones, función 16/16 (borrado solo de fotos sintéticas de la corrida, tras una guarda de
    candidatas exactas) e interfaz 167/167; datos QA limpios.
- **Pendiente:**
  - aceptación real de Diego en revisión;
  - decisiones de producto: retención definitiva y purga programada, calendario, rachas, `communication_mode`, ZIP como condición de borrado y perfiles de compresión.

## Lote de actualización F7.1 · Command Center y cierre visual (6 dic 2026)

Numeración propia del lote: «F7.1 diciembre» es el Command Center. No sustituye F0–F11 de este mapa ni renumera la F7 histórica
(Women's Performance, cuyos avances están en F6). Corresponde sobre todo a **F3.2** (tablero del coach: navegación, plazas,
búsqueda, «Hoy» y marca según plan) y al cierre visual del Super Admin.

**Contrato** (detalle en `docs/F7_1_CHECKPOINT.md`):
- **Solo interfaz.** Sin SQL, RLS, Edge Functions, contratos, dependencias ni banderas nuevas. V2, invitaciones y purga siguen
  como estaban.
- **Marco compartido** Coach y Super Admin: lateral en escritorio, compacto en móvil, ubicación actual, vistas en la URL, plazas
  del servidor (5/15/149).
- **Paleta Ctrl+K / Cmd+K** sobre datos ya cargados: destinos por plan; Super Admin sin diarios ni Women's; cobertura visible.
- **«Tablero de flujo»** junto a «Decisiones de hoy»:
  - misma lectura y mismas acciones; sin cola paralela ni arrastre para aprobar;
  - prioridad Atención > Encuesta / Borrador > Hito / Renovación > Activo;
  - «Activo» ≠ «al día».
- **Movimiento** transform/opacity de 120 a 260 ms, con `prefers-reduced-motion` respetado.
- **Marca blanca:** tokens semánticos derivados en ThemeContext; `text-amber-300` retirado; contraste ≥ 4,5:1 en claro y oscuro.

**Estado:**
- **Docker:** E2E 139/139; escala 105/149 antes/después 18/18 (D11 sin duplicados; D13 media 113/132 ms, máximo 158 ms);
  `npm run verify` correcto (unitarias 216/216).
- **Revisión** (candidata compilada contra `genesis-f5-review`, servida en local; el Worker no se desplegó): E2E 139/139;
  D9 17/17; D10 PASS; barrido de 36 pantallas sin fallos, con las mismas o menos lecturas que la base; regresiones F1 32, F2 41, F3 24, F4 23, F5 40, alta 27 y F6 167/167; D13 en revisión con L.3 (8 lecturas simultáneas) cancelada por `statement_timeout`: hallazgo de servidor ajeno a F7.1, pendiente de otro encargo.
- **Pendiente** (otro encargo): integración en `develop`, push o PR y publicación. F7.2 se decide por separado.

## Lote de actualización F7.2 · Analítica comercial: embudos y cohortes (7 dic 2026)

Numeración propia del lote: «F7.2 de diciembre» es la Analítica comercial. No sustituye F0–F11 de este mapa ni renumera la
F7.2 histórica (Women's Performance: registros e historial), cuyo avance está en F6. Corresponde sobre todo a **F3.1**
(Super Admin: resumen y coaches) y **F3.2** (tablero del coach), con **F3.4** (gráficos reales, ES/EN y accesibilidad): conversión,
permanencia y tracción medidas con hechos fechados.

**Contrato** (detalle en `docs/F7_2_METRICS_CONTRACT.md`):
- **RPC de solo lectura** `genesis_commercial_analytics` (FUNNEL, COHORT, DETAIL).
  - Identidad, rol, plan y asignación se validan en cada llamada.
  - Agregados sin identificadores; detalle mínimo y paginado.
  - Sin diarios, síntomas, fotos, Women's ni chat.
- **Cuatro dimensiones** separadas, con denominadores: actividad observada, vigencia contractual, continuidad comprobada y datos no disponibles. Lo que no tiene fecha se marca como desconocido; nada se reconstruye con `updated_at`.
- **Embudos:**
  - coach: alta → programa → plan verificable → S4 → S8 → S10. S10 ≠ renovación;
  - Super Admin: registro → licencia → primer atleta → tracción 5+.
- **Cohortes:** coach S0–S12 por mes del programa de origen; Super Admin M0–M6 por mes de registro, con «Plan actual».
- **Interfaz:**
  - vista `?view=analytics` perezosa: «Hoy», el tablero, el roster y la ficha hacen 0 llamadas;
  - gráfico y mapa de calor nativos con texto y CSV de agregados;
  - ES/EN y AA en ambos temas.

**Estado:**
- **Docker:**
  - suite SQL 51/51 y ciclo de migración 12/12;
  - rendimiento con 149 atletas: analítica en serie con media ≤ 83 ms y C8 sin cancelaciones; «Hoy» sin degradación;
  - E2E 78/78; F7.1 138/139 (AL.X: Edge no servida en el espejo);
  - regresiones SQL sin cambios frente a la base;
  - `npm run verify` correcto (230/230).
- **Revisión** (aprobación de Diego del 7 dic, limitada a Supabase de revisión):
  - instalada y registrada: historial 104 → 105, huella = estado f72 de Docker, las 68 tablas previas y el cron idénticos a la instantánea anterior;
  - aceptación alojada en serie: suite F7 51/51; E2E de F7.2 78/78 con aislamiento por rol, «Hoy» con 0 llamadas y limpieza QA;
  - F7.1 139/139 en la repetición (CE3.D falló 1 de 2 corridas); AL.X correcto. El 8 dic se acreditó la causa de CE3.D (lectura prematura del arnés) y se corrigió en el arnés (informe de F7.1, sección J);
  - F5 119/119 y F6 93/93 (los fallos de Docker eran semillas del espejo); F0, F1, F2, F3, F4, D13 y EVAL correctas.
- **Cobertura parcial declarada:**
  - alta por código genérico, pausas y cancelaciones, plan del coach, reasignación y licencias por la API directa no tienen fecha;
  - Disciplina existe desde el 2 dic.

  Detalle en el informe, sección C.
- **Aceptación visual:** Diego dio su visto bueno al cierre de F7.2 en revisión el 7 de diciembre de 2026.
- **CE3.D integrada** (8 dic, aprobación de Diego): `develop` = `9d29feb` por fast-forward; `f7-2-closed` se conserva en `bbc5a6f`.
- **Pendiente** (otro encargo): push, Worker, publicación, F7.3 y la propuesta de captura de transiciones fechadas.

## Lote de actualización F7.2b · Sesión, salida e Instagram de marca (8 dic 2026)

Numeración propia del lote: «F7.2b de diciembre» completa la experiencia de sesión y marca antes de F7.3. No sustituye
F0–F11 de este mapa ni renumera la F7 histórica (Women's Performance). Corresponde sobre todo a **F1** (acceso y sesión),
**F3.4** (accesibilidad e idioma) y a la marca blanca Élite instalada en F6.

**Alcance:**
- solo interfaz, pruebas y documentación; sin migraciones, RLS, Edge ni dependencias nuevas;
- banderas, plazas 5/15/149 y carga perezosa de la analítica sin cambios.

**Bloques:**
1. Un solo indicador visible desde el envío en Login hasta la primera pantalla operativa, con lecturas de sesión deduplicadas.
2. Salida por inactividad gestionada por la app: Super Admin 20 min; Coach y Atleta 30 min salvo «Mantener conectado»; aviso 60 s antes.
3. Salida explícita y única en los tres roles, con alcance de la sesión actual.
4. Instagram de la marca Élite en «Acceso de tu marca · Élite», en la tarjeta del portal del atleta y en el pie de los PDF.

**Estado:** **CERRADA EN REVISIÓN · ACEPTADA POR DIEGO · SIN PUSH NI PUBLICAR** (8 dic 2026).
- Rama local `feat/fase-7-2b-session-brand` desde `develop` = `9d29feb`: F7.2b.0 `a07a595`, F7.2b.1 `10cacb4` (interfaz y
  unitarias), F7.2b.2 `da99956` (arnés), F7.2b.3 `24e2355` (aceptación alojada, regresiones, informe y evidencia), F7.2b.4
  `6e8a7c1` (@usuario recortado con «…» en la tarjeta del atleta en móvil; candidata aceptada) y F7.2b.5 (aceptación visual).
- Aceptación alojada en revisión desde localhost: E2E de F7.2b 101/101 sobre `da99956` y 102/102 sobre `6e8a7c1`. Indicadores
  durante la entrada 5 → 1 por rol; «Hoy» sin llamadas a la analítica; Instagram sin peticiones añadidas. Regresiones en verde.
- Aceptación visual de Diego el 8 dic 2026 sobre `6e8a7c1`, servida en local contra revisión; cuentas QA temporales borradas y
  limpieza comprobada (`docs/CLOSING_REPORT_F7_2B.md`, K).
- Integración local: fast-forward de `develop` hasta F7.2b.5 en `C:\Users\diego\genesis-f1`, verify, diff --check del rango y
  etiqueta anotada `f7-2b-closed` (L). Push, Worker, publicación y F7.3 quedan fuera de este encargo.

## Lote de actualización F7.3 · Recorridos, Playbook y Modo Ejemplo (8 dic 2026)

Numeración propia del lote: **«F7.3 diciembre = Recorridos, Playbook y Modo Ejemplo»**. No sustituye F0–F11 de este mapa ni
renumera la F7 histórica: la F7.3 histórica de Women's Performance («Contexto de entrenamiento/nutrición y propuestas revisadas
por coach») conserva su número y su avance está en F6. Corresponde sobre todo a **F3.2** (tablero del coach), **F3.4**
(accesibilidad e idioma) y **F10.2** (perfiles, escritorio y móvil).

**Alcance:**
- solo interfaz, pruebas y documentación; React y CSS nativo con los tokens y el movimiento de F7.1;
- sin SQL, RLS, Edge Functions, dependencias ni banderas; presupuesto adicional $0;
- `main`, producción, Workers, el worktree principal y los stashes quedan fuera. F7.4 y el motor de correo van aparte.

**Bloques:**
1. La firma «Tecnología GENESIS OS» convive con el selector ES/EN y la salida en la barra lateral del Command Center.
2. Recorridos guiados por perfil y plan, voluntarios, sobre controles existentes; solo se guarda completado o saltado.
3. Modo Ejemplo del coach con una cartera ficticia en memoria; ninguna interacción llega a datos reales.
4. Ayuda y Playbook en ES/EN: repetir el recorrido, entrar o salir del Modo Ejemplo y guías de tres pasos por rol.

**Estado:** **CERRADA EN REVISIÓN · ACEPTADA POR DIEGO · SIN PUSH NI PUBLICAR** (9 dic 2026).
- Rama local `feat/fase-7-3-guided-tours` desde `develop` = `f7-2b-closed` = `6de61e4` (worktree
  `C:\Users\diego\genesis-f7-3`): F7.3.0 `ff14cd2` (mapa), F7.3.1 `69d6bdb` (cuatro bloques, unitarias y arnés), F7.3.2–F7.3.7
  (`37b6d36`, `f00d3cf`, `b96197c`, `037569c`, `3299f5b`, `857ea6a`; solo arnés), F7.3.8 `90868f6` (informe, checkpoint y
  evidencia) y F7.3.9 (aceptación de Diego y limpieza). Candidata aceptada: `857ea6a`.
- Aceptación técnica: unitarias 282/282; E2E de F7.3 135/135 en Docker y 135/135 en revisión desde localhost; batería
  acumulada F0–F7.2b sin regresiones atribuibles a F7.3 (resuelve K.3 de F7.2b); revisión intacta (f72, historial 105).
  Informe: `docs/CLOSING_REPORT_F7_3.md`.
- Aceptación visual de Diego el 9 dic 2026 (UTC) sobre el cierre `90868f6`. Limpieza comprobada: no quedaba ningún dato QA
  de F7.3 en revisión (informe, L.2).
- Integración local: fast-forward de `develop` hasta F7.3.9 en `C:\Users\diego\genesis-f1`, verify, diff --check del rango y
  etiqueta anotada `f7-3-closed` (L.3). Push, publicación y F7.4 quedan fuera de este encargo.

## Lote de actualización F7.4 · Insignias personalizadas y cuestionario de selección (9 dic 2026)

Numeración propia del lote: **«F7.4 de diciembre = Insignias personalizadas»**. No sustituye F0–F11 de este mapa ni renumera la
F7 histórica: la F7.4 histórica de Women's Performance («Integración, seguridad y pruebas por elegibilidad») conserva su número y
su avance está en F6. Las insignias corresponden sobre todo a **F3.2** (tablero del coach) y al portal del atleta; el cuestionario
de selección es una mejora del **alta (F1.2)** y de la **continuidad de evaluación (EVAL)**, sin cambiar el contrato de respuestas.

**Alcance:**
- Entregable A, insignias:
  - plantillas del Coach Élite: crear, previsualizar, editar y archivar, con un máximo de 24 activas;
  - entrega a atletas activos y asignados (política B);
  - vitrina «Mis insignias» del atleta, con «Nueva» y marcado como vista;
  - migración aditiva `20261209010000_genesis_f7_4_custom_badges` (dos tablas privadas y una RPC); Fénix y las demás
    insignias de Génesis no cambian.
- Entregable B, cuestionario de selección:
  - tarjetas y opciones rápidas en el alta, la encuesta nutricional, «Completar datos» y la reevaluación;
  - solo interfaz, con las mismas claves, validaciones, códigos y reglas del motor (prueba de paridad entre base y candidata).
- Restricciones:
  - presupuesto adicional $0; sin dependencias nuevas ni imágenes en Storage; sin colas, correos, cron ni avisos;
  - `main`, producción, Workers, el worktree principal y los stashes quedan fuera;
  - banderas de V2 e invitaciones, purga desactivada y permisos de F0–F7.3 intactos;
  - instalar la migración de forma persistente en revisión requiere que Diego apruebe el lote.

**Decisión de Diego (9 dic 2026):** política de receptor **B**. Son elegibles todos los atletas activos y asignados del Coach
Élite, también los de Ignición y Evolución. «Activo y asignado» sigue la definición vigente de F0: cuenta activa y un programa
ACTIVE, SCHEDULED o PAUSED vigente.

**Estado (9 dic 2026, F7.4.14):** CERRADA EN REVISIÓN y ACEPTADA POR DIEGO; integración local en `develop` con la etiqueta
`f7-4-closed` (informe, M.3); sin push ni publicación.
- **B:** aceptado en Docker (paridad 48/48, accesibilidad 89/89) y en revisión (fase B sin F7.4 y fase A con F7.4: F1, F2,
  alta, continuidad, idioma y candidata servida, todo correcto; instantánea de revisión sin cambios).
- **A:** instalada y registrada en revisión con el lote G, aprobado por Diego el 9 dic (`genesis-f5-review`; migración
  `20261209010000`, sha256 `b2db1543…3f0ab8`).
  - Historial 105 → 106, huella f74 exacta y datos previos intactos. Permisos 48/48.
  - La fase A encontró un defecto en «Otorgar insignia», corregido en F7.4.12 (`b4400af`). Con la corrección, el E2E de
    insignias en revisión dio 109/109 (informe, A.6 y H.9).
- **Regresiones F0–F7.3:** ninguna atribuible a F7.4 (informe, C). Tres arneses puestos al día: F7.1, F1 e idioma.
- **Aceptación visual:** visto bueno de Diego el 9 dic sobre `a4ea8ef`, tras revisar la candidata servida en local contra
  revisión. Los datos de su revisión visual se borraron y revisión volvió a su estado previo (f74, historial 106; informe,
  M.2).
- **Siguiente paso:** push, publicación (con su propio lote para producción) y F7.5, en otros encargos.

## Lote de actualización F7.5 · Reinicio de atletas y prueba del alta completa (9 dic 2026)

Numeración propia del lote: **«F7.5 de diciembre = Reinicio de atletas y prueba del alta completa»**. No sustituye F0–F11
de este mapa. Es una operación de QA sobre el alta (**F1.2**) y sobre lo que recibe el coach (**F3.2**, El Arquitecto y
Trainer Pro), con una corrección de interfaz: la compuerta del alta pendiente.

**Alcance:**
- Devolver atletas de prueba al alta pendiente y repetir el alta con el cuestionario de F7.4, conservando:
  - en la cuenta: correo, contraseña, ID de Auth y rol;
  - el vínculo necesario con su coach, mediante el contrato del alta.
- Proteger desde el servidor las cuentas de Super Admin y coach, con su licencia, marca, preferencias y configuración.
- Documentar qué recibe el coach en El Arquitecto y en Entrenamiento tras el alta nueva, separando la preparación
  automática, la revisión del coach y la activación del plan.
- Primero ensayo en Docker y revisión. Producción y publicación, en lotes aparte.

**Estado (9 dic 2026, F7.5.4):** CERRADA EN REVISIÓN con el resultado real, pendiente de la revisión de Diego; sin
integración, push ni publicación.
- **Herramienta `tools/admin/athlete-reset.mjs`:**
  - admite solo Docker y revisión;
  - inventario y respaldo verificados;
  - una transacción con salvaguardas en el servidor;
  - auditoría por atleta, corridas de un solo uso y restauración exacta.

  Ensayo en Docker 61/61 (F7.5.1, `73c2abd`).
- **Revisión:** 10 atletas QA reiniciados (1 + lote de 9), 13 cuentas protegidas idénticas y recuperación probada con
  estado exacto.
- **Compuerta del alta pendiente (F7.5.2, `e5af528`):** 7 enlaces directos no llevaban al cuestionario (8/15) y ahora sí
  (15/15). Lote completo en el navegador 132/132; cuentas protegidas 81/81.
- **Qué recibe el coach (5 casos, 57/57):**
  - en nutrición, un borrador DRAFT con kcal, macros, comidas y alimentos, que calcula el navegador del atleta tras la
    encuesta. Queda REVIEW_REQUIRED con una alergia no reconocida, y BLOCKED con un coach Ignición;
  - en entrenamiento, nada hasta que el atleta envía la plantilla genérica de Trainer Pro o el coach la prepara desde la
    biblioteca.
- **Decisiones identificadas:** D1 reinicio en producción, D2 publicación, D3 re-vincular al coach y D4 generación
  automática de rutinas (`docs/CLOSING_REPORT_F7_5.md`, K).
- **Aceptación e integración (9 dic 2026):** visto bueno de Diego; `develop` = `f7-5-closed` = `29c2a82` (etiqueta anotada).
  La herramienta de reinicio no se ejecuta en producción (D1 sigue abierta). D2 se resuelve con la publicación del lote
  F6–F7.6 y D4 con F7.6.

## Lote de actualización F7.6 · Borradores automáticos del programa y publicación de la Fase 7 (9 dic 2026)

Numeración propia del lote: **«F7.6 de diciembre = Borradores automáticos del programa y publicación de la Fase 7»**. No
sustituye F0–F11 de este mapa. Completa el recorrido del alta (**F1.2**) hasta la revisión del coach en El Arquitecto y en
Trainer Pro (**F3.2**), con la bandeja «Hoy» de F4 como punto de entrada.

**Alcance:**
- Una tarea persistente por servicio del programa (nutrición, entrenamiento o ambos), en cualquier orden, que el servidor
  procesa con el navegador cerrado.
- Nutrición: la propuesta de F2 (7 días, mismo motor y mismas validaciones), calculada en el servidor en nombre del atleta.
- Entrenamiento: una semana editable con reglas deterministas versionadas y explicación; la carga inicial la decide el coach.
- «Hoy»: una tarjeta por atleta con el estado de cada servicio y un botón por borrador; detalle, Editar, Pedir aclaración y
  Aprobar; aprobación explícita y separada por plan, con registro.
- Publicación del lote acumulado F6–F7.6 (F6, F7.1–F7.6) si pasan el ensayo de producción y la CI.

**Estado (9 dic 2026, F7.6.5):** instalada y validada en revisión; integración y publicación en curso.
- **Servidor:** dos migraciones aditivas con reversión (`20261209200000`, `20261209200100`), función
  `genesis-program-drafts` y disparo cada minuto con `pg_cron` + `http` + Vault. El procesador nunca aprueba, activa, envía
  ni borra. Instalar o activar no crea tareas.
- **Docker:** suite 50/50, ciclo 21/21, E2E 25/25, paridad 84/84, escala 11/11 y regresiones F0–F4, D13 y EVAL en verde.
- **Revisión:** historial 108, suite 50/50, regresiones F0–F7 en verde (CA.38 de base), navegador 31/31 (3 clics por
  plan, contraste ≥ 5,68:1, 0 peticiones a producción) y 70/70 tablas previas intactas.
- **Observación O1 (F5):** «Plan vigente hoy» muestra una versión aún no vigente durante un día; queda para un ajuste
  aparte.
- Informe: `docs/CLOSING_REPORT_F7_6.md`; checkpoint: `docs/F7_6_CHECKPOINT.md`.

## Lote de actualización F8 · Motor de correos y campañas (10 dic 2026)

Numeración propia del lote: **«F8 de diciembre = Motor de correos y campañas»**. No sustituye F0–F11 de este mapa: la F8
histórica («Panel e historial numérico», F8.1–F8.7) conserva su numeración y su alcance. Este lote sirve a **F9.2** (eventos
y validación de entrega; aquí solo en simulación, y la entrega real tendrá su propia ventana) y a **F9.3** (insignias,
recordatorios y branding: plantillas con `themeTokens` e `instagramHandle`). Reutiliza las categorías y los permisos de
correo de **F6** (`docs/CLOSING_REPORT_F6.md`) sin duplicar su contrato.

**Alcance:**
- Cola privada: deduplicación, reclamo atómico con arriendo, mismo id en cada reintento, conciliación de inciertos, cuotas,
  frecuencia y pausa global.
- Automatizaciones: bienvenida del coach (plataforma, operativa) y, para coaches Élite, programa activado, 72 h sin
  registros, S4/S8/S10 e insignia. Nacen apagadas; activarlas no encola la cartera antigua.
- Campañas versionadas:
  - de la plataforma, solo a coaches con permiso y nunca a atletas;
  - del coach Élite, solo a sus atletas actuales con permiso;
  - audiencia agregada, límites y confirmación antes de programar.
- Baja con token opaco, con ámbito y revocable: GET no cambia nada y el clic sin sesión es idempotente (RFC 8058).
- Procesador con adaptador de simulación y adaptador HTTP de Resend sin proveedor configurado. La guarda del entorno es
  independiente de `EMAIL_DELIVERY_MODE`.
- Centro de mando «Campañas» y Ctrl+K para Super Admin y coach Élite; permisos del atleta en Ajustes; «Hoy» sin llamadas de
  F8.

**Estado (10 dic 2026, F8.9):** F8 CERRADA EN REVISIÓN · SANDBOX y ACEPTADA POR DIEGO, con el procesamiento apagado.
- **Servidor:** dos migraciones aditivas con reversión (`20261210010000`, `20261210010100`), 15 tablas `private.email_*`,
  tres funciones (`genesis-email-dispatch`, `genesis-email-unsubscribe`, `genesis-email-webhook`) y disparo cada minuto con
  `pg_cron` + `http` + Vault. El procesamiento nace apagado y la base solo admite `sandbox`.
- **Docker:** ciclo 22/22, suite 69/69, E2E 18/18, navegador 120/120, escala 16/16 (149 atletas) y regresiones F0–F7.6 en
  verde. F5 93/119 es la línea base del laboratorio (idéntica sin F8).
- **Revisión:** historial 108 → 110 y 75 tablas previas sin cambios; suites F0–F8 en verde (F5 119/119), aceptación alojada
  22/22 y navegador 120/120. Secretos temporales retirados y 0 cuentas `f0-*`.
- **Aceptación visual:** Diego, el 10 dic 2026, sobre `94b277f` (informe, L).
- **Fuera de este lote:** `develop`, push, publicación, proveedor real, DNS y el primer envío real, que tendrá su propia
  ventana (`docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md`).
- Informe: `docs/CLOSING_REPORT_F8.md`; checkpoint: `docs/F8_CHECKPOINT.md`.

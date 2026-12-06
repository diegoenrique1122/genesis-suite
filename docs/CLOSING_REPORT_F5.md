# Reporte de cierre · F5 del lote de actualización: Trainer Pro auditado, volumen y tendencias, alertas en «Hoy»

Fecha: 5 de diciembre de 2026 (UTC) · Rama `feat/fase-5-trainerpro-fatigue` (cierre en revisión, copia `C:\Users\diego\genesis-f5`) ·
Publicación (F5.8): rama `release/f5-trainerpro-20261205`, copia `C:\Users\diego\genesis-f5-release`

> **Numeración.** Esta F5 es la del lote de actualización de diciembre de 2026 (puerta en la sección 14 de
> `docs/audits/evaluation-continuity-2026-12-04.md`), no la F5 histórica del mapa («Arquitecto y nutrición»). En el mapa
> corresponde sobre todo a **F4.3–F4.4** (ejecución, historial y fidelidad), **F8.3/F8.7** (informe y progresión) y **F6.5** (el
> coach ve alertas reales). Se ejecutó según la «ADENDA OBLIGATORIA · CORRECCIONES Y CONTRATO DE CIERRE F5»; el prompt F5
> original no llegó a la sesión, así que las interpretaciones se marcan como corregibles.

## Estado: F5 PUBLICADA Y VERIFICADA · falta solo la aceptación visual con el perfil de coach

**F5.8 · Publicación (5–6 dic 2026).** Detalle en la sección «F5.8», justo después de este estado. Sobre una copia restaurada de producción:
- ensayo del lote 689/689;
- procedimiento de producción 91 → 95, con una segunda ejecución sin cambios;
- reversión con datos posteriores a F5 y autocomprobación de F5.7, 30/30;
- «Hoy» por HTTP a 105 y 149 atletas: peor media 476,1 ms y peor muestra 1 340,6 ms, 0 errores (17/17);
- E2E de la candidata 40/40 y 22/22, y de la interfaz publicada 9/9, 22/22 y 24/24.

**Producción (6 dic 2026):**
- migraciones F5.1 → F5.2 → F5.2b → F5.7 aplicadas y registradas, de 01:20 a 01:24 UTC: historial 91 → **95**, catálogo = estado final ensayado, datos previos 56/56 idénticos;
- PR #8 abierto y fusionado con la cuenta de Diego desde su sesión de Codex, a petición suya: merge commit **`1063cd0`** (01:34 UTC), con CI en verde en el PR y en `main`;
- `https://genesis-os.diegoenrique1122.workers.dev/` sirve `1063cd0` con el Supabase de producción y las dos banderas apagadas: paquete 16/16, navegador 13/13, secretos 0, textos F5 7/7, bloqueo de Netlify 8/8 y registros sin errores.

Sustituciones y omisiones auditadas de Trainer Pro quedan pendientes de activar `VITE_TRAINER_PRO_V2_WRITE` (F5.8 G).

**Cierre definitivo (6 dic, 01:47–01:55 UTC; F5.8 L).** Verificación posterior en producción, solo lecturas:
- sigue sirviéndose `1063cd0`, sin despliegues posteriores;
- historial 95 con los sha256 exactos y catálogo = estado final ensayado;
- datos 56/56 iguales al respaldo de la ventana; solo cambian las 4 tablas nuevas, sin actividad de usuarios ni diferencias sin explicar;
- bloqueo de Netlify 8/8 y registros sin errores.

**Pendiente:** solo la **aceptación visual con el perfil de coach** («Hoy», «Entreno» e «Historial»), que hace Diego con su sesión (pasos en L).

**Cierre en revisión (F5.7).** Diego lo revisó, avanzó `develop` y creó la etiqueta `f5-closed` (`5502d15`). El bloqueo de rendimiento de «Hoy» que dejó F5.6 se resolvió en F5.7 (sección «F5.7 · Cierre de rendimiento de «Hoy»», después de la sección F5.8), sin cambiar funciones ni reglas. Las secciones A–I posteriores a la de F5.7 son el informe de F5.1–F5.6 y se conservan como estaban, salvo las notas marcadas «F5.7».

Separación pedida por la adenda:

| | Qué |
|---|---|
| **Implementado** | Contrato de ejecución auditado (F5.1), volumen/e1RM/tendencias/referencias/contexto energético y tres categorías en la cola de F4 (F5.2), hechos derivados para el rendimiento (F5.2b), interfaz de Trainer Pro, Entreno, Historial y «Hoy» (F5.3), pruebas (F5.4) |
| **Aceptado en revisión** (`genesis-f5-review`) | Con F5.7 (`f54`): SQL F5 119/119; regresiones F0 117, F1 30, F2 107, F3 74, F4 92, EVAL 125, D13 12; E2E alojada F5 40/40 (siete perfiles, puente real con Disciplina, sustituciones y omisiones reales, tarjetas reales); rendimiento de «Hoy» dentro del criterio a 105 y 149 atletas. Con `f53` (F5.6): regresiones E2E alojadas 213/213 (F3 24, F4 23, EVAL 66, F1 32, F2 41, alta 27) |
| **Instalado en staging** (revisión) | `20261205010000`, `20261205020000`, `20261205030000` y `20261205040000` (F5.7), instaladas tras ensayo y registradas con guardas; historial 97 → 101; catálogo `f54` idéntico al probado en Docker |
| **No publicado** (al cierre de F5.7; publicada después en F5.8) | Nada en producción (`kfcprkjhlcimdfcxputm` no consultada ni modificada); sin push, PR, merge ni integración en `develop`; banderas de producción intactas (V2 e invitaciones apagadas) |
| **Limitaciones** | HTTP en revisión compuesto (servidor a escala + sobrecoste HTTP real) y no medido de extremo a extremo a escala; muestra de 8,5 s con causa no determinada (F5.7, secciones E e I); resto en la sección G |

| Criterio de la adenda | Estado | Evidencia |
|---|---|---|
| Vía única de escritura, validación no debilitada | **Cumplido** | Misma RPC e implementación privada; v1/D4 idénticos byte a byte; F5 sin revisión rechaza claves nuevas (B, D) |
| V2 solo en una candidata identificada; prueba también con la bandera apagada | **Cumplido** | E2E con dos paquetes («V2 encendida» solo en la prueba y compuerta ausente) (D.5) |
| Auditoría completa por ejecución | **Cumplido** | Catálogo, versión, grupo, equipo, motivo, nota, autor y hora del servidor, revisión del contrato (B.1) |
| No comparables y sin ceros inventados | **Cumplido** | Personalizados, heredados y sustitutos a mano «no comparables»; RIR no registrado como categoría propia (B.2–B.4) |
| Tendencia A > B > C determinista; la sustitución interrumpe | **Cumplido** | B.4; suites I.* y E2E H.1 |
| Volumen solo de series ejecutadas, sin doble conteo, clasificación versionada, MV/MEV/MRV sin valores por defecto | **Cumplido** | B.2–B.3 |
| Contexto energético sin inferir consumo; el coach decide | **Cumplido** | B.5 |
| Disciplina, calendario y alertas reutilizan F3 y la cola de F4; sin push, correo ni mensajes automáticos | **Cumplido** | B.6; E2E D.1–D.2 y Q.1–Q.3 en revisión |
| Simetría de pantallas (Historial fuente común; Entreno resumen + enlace) | **Cumplido** | B.7; E2E E.8, H.1–H.5 |
| Pruebas sin aceptar regresiones; suite sin migración falla por la garantía ausente | **Cumplido** | D.2 |
| Rendimiento: media < 1 s y ninguna muestra > 2 s (105–149) | **Cumplido** con F5.7. Docker HTTP real: peor media 388,2 ms y peor máximo 529,1 ms. Revisión: 105 atletas 740,2 ms (cota 825,5); 149 atletas 805 ms (cota 890,3); peor muestra 1 392,2 ms; 0 errores. En F5.6 no se cumplía en revisión: 1 000,3 y 1 092 ms | F5.7 D; antes, sección F |
| Migraciones aditivas, reversión A/B, F0–F4, D13 y EVAL preservadas | **Cumplido** | C, D.3, E; F5.7 G |
| Siete perfiles | **Cumplido** | D.6 |
| Informe, checkpoint, mapa, continuidad, evidencia y commit local | **Cumplido** | Este documento, `docs/F5_CHECKPOINT.md`, `docs/audits/f5-trainerpro/`, mapa y continuidad (I) |

**Histórico (F5.6, superado por F5.7).** Así quedó F5.6. Se conserva tal cual. Lo funcional funciona de verdad en revisión, no en simulación:
- las sustituciones y omisiones auditadas se registraron desde el navegador por la RPC real;
- el puente con Disciplina muestra la sesión como parcial sin volver a preguntar, y el servidor rechaza la declaración manual;
- las tarjetas de «Hoy» se calcularon sobre sesiones reales y sus decisiones persisten.

El criterio de rendimiento se cumple en Docker de extremo a extremo, por HTTP. En revisión **no se cumple de forma estricta**, con estadísticas del planificador realistas:

| Atletas | Servidor (media) | Con el p95 del viaje de red | Muestras > 2 s |
|---|---|---|---|
| 149 | 973 ms | 1 092 ms | Ninguna |
| 105 | 879 ms | 1 000,3 ms | Ninguna |

A 149 atletas, F4 sola ya consume 776 ms de ese servidor y F5 añade unos 200 ms (cálculo de tarjetas, 214 ms). El bloqueo exacto, con todas las cifras y las opciones, está en la sección F.

Esto no se oculta bajo un porcentaje global. **Decisión de Diego:** aceptar el límite con estas cifras, o pedir antes de publicar una optimización de la cola de F4 (fuera del alcance de F5) o un tamaño de servidor medido.

> **F5.7.** Diego pidió la optimización sin ampliar el servidor y con presupuesto $0. Resultado en la sección siguiente. La atribución anterior («F4 sola ya consume 776 ms») era correcta en el total, pero el tiempo no era de cálculo: casi todo era la reconstrucción del plan de la cobertura de Disciplina en cada llamada.

## F5.8 · Validación final y publicación en producción

Encargo «GÉNESIS OS · F5 · VALIDACIÓN FINAL Y PUBLICACIÓN EN PRODUCCIÓN» (5–6 dic 2026). Autoriza:
- el ensayo sobre una copia aislada y los ajustes necesarios dentro de F5;
- las migraciones de F5 en producción;
- el push de la rama de publicación, el PR con CI en verde, el merge y la verificación.

Banderas `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` **apagadas**. Fuera del alcance: F6, PUSH-ST, la rutina inicial
y limpiezas ajenas. Presupuesto adicional: $0. Evidencias: `docs/audits/f5-trainerpro/publication/`.

### A. Candidato y composición

| Comprobación | Resultado |
|---|---|
| `origin/main` | `bbcd99e` (PR #7, EVAL), sin cambios desde el cierre de F5; antecesor de `f5-closed` (`5502d15`): avance rápido, sin conflictos |
| Rama de publicación | `release/f5-trainerpro-20261205`, en una copia aislada (`genesis-f5-release`), desde `5502d15`; `f5-closed` y la rama original se conservan |
| Contenido frente a `main` | 2 commits solo de documentación de EVAL (`0a8267d` EVAL.9, `3e7af76` EVAL.10), los 10 commits de F5 (`eb0cbc6` … `5502d15`) y F5.8 (solo herramientas, evidencia y documentos). Ningún trabajo ajeno a F5 cambia el producto |
| Producto | `src/` de F5 (Trainer Pro, Entreno, Historial, «Hoy», informe de sesión), 4 migraciones y 4 reversiones nuevas; `package.json` solo añade `verify-training-execution-audit` a `npm test` |
| Configuración | `package-lock.json`, `vite.config.js`, `wrangler.jsonc`, `index.html`, `public/`, `scripts/hosting` y `.github` sin cambios frente a `main` |
| Banderas | Fijadas en `false` para producción en `scripts/hosting/cloudflare-targets.mjs` (no dependen del panel) |

### B. Respaldo, copia aislada y alineación con producción

- **Preflight de producción, en solo lectura.**
  - Historial **91**, la última versión `20261204234500` (EVAL.5).
  - Ninguna versión F5 registrada.
  - Catálogo idéntico al estado final ensayado de EVAL.
  - Las cuatro migraciones (F5.1 → F5.2 → F5.2b → F5.7), con sus dependencias en cadena y su sha256, coinciden con el registro de revisión.
- **Respaldo** `C:\Users\diego\genesis-backups\prod-f5-20261205`, hecho con `tools/release/backup.mjs` (CLI 2.116.0):
  - 56 tablas y 943 filas, sin cambios durante el volcado; historial 91;
  - manifiesto `36b24f1d…` (`prod-backup-manifest.json`);
  - **cobertura:** roles, esquemas public/private, datos de auth/private/public/storage e historial. No incluye otros esquemas (ver alineación) ni los objetos de Storage, que F5 no toca;
  - **acceso y ubicación:** fuera del repositorio, sin indexar y solo con acceso de SYSTEM y de la cuenta de Diego. Contiene datos personales: no se sube a ningún sitio.
- **Restauración** en el laboratorio desechable `genesis-restore` (Docker, puertos 5447x): 56/56 tablas idénticas y catálogo idéntico (`copy-restore.txt`).
- **Aislamiento.** El laboratorio no envía nada a usuarios reales:
  - Realtime, correo (Inbucket), funciones Edge y Studio están apagados;
  - no hay pg_cron, pg_net ni secretos en Vault;
  - las 2 suscripciones push reales de la copia no tienen ninguna vía de envío;
  - los arneses de navegador bloquean y cuentan cualquier petición al dominio de producción.
- **Dos diferencias de la copia, ajenas a F5, corregidas en el laboratorio** con `scripts/lab/restore-lab-align.mjs`:
  1. **Bloqueo de Netlify.** El rol `authenticator` de producción tiene `pgrst.db_pre_request = genesis_transition.block_legacy_origin`.
     - Ese esquema no entra en el respaldo, así que en la copia **toda** petición a PostgREST fallaba con `3F000` (primera medición, `copy-http-benchmark-run1-gate.txt`).
     - Se instala el mismo texto que en producción (`tools/release/transition/legacy-origin-gate.sql`, md5 de la función `56a1ac6d…` = producción).
     - Comprobación: el origen de Netlify recibe 503 `GENESIS_MOVED`.
  2. **Zonas horarias.** La imagen Docker (tzdata 2025b) lista 1 196 nombres, 598 duplicados bajo `posix/`.
     - Producción lista 598, sin `posix/`, y su copia D13 coincide exactamente (lectura del 5 dic).
     - Sin alinear, la suite D13 fallaba solo en T.1/T.6: primer ensayo, 687/689 (`copy-rehearsal-f5-run1-tzdata.txt`).
     - Se aparta `posix/` en el contenedor desechable.

### C. Ensayo del lote sobre la copia

`tools/release/rehearse-batch.mjs --batch f5` (lote fijado por sha256 en `tools/release/batch-f5.mjs`), commit `2087018`:

| Paso | Duración | Datos |
|---|---|---|
| F5.1 `20261205010000` | 1 098 ms | tabla nueva `training_exercise_catalog` (101 filas); 0 filas existentes cambiadas |
| F5.2 `20261205020000` | 920 ms | tabla nueva `training_volume_references` (0 filas); 0 cambios |
| F5.2b `20261205030000` | 1 031 ms | 2 tablas nuevas de hechos (0 filas: producción no tiene sesiones); 0 cambios |
| F5.7 `20261205040000` | 1 113 ms | ninguna tabla; 0 cambios |

- **Suites 689/689** (F0, alta, F1, F2, F3, F4, EVAL, D13 y F5 10/20/30/40); residuos 0; datos tras las suites idénticos (`copy-rehearsal-f5.txt`).
- **Reversión completa:** huella = base y datos = respaldo.
- **Reaplicación:** huellas por paso idénticas.
- La huella esperada (`prod-rehearsal-expected-fingerprint-f5.json`) queda ligada a producción, al manifiesto y a `2087018`.

**Procedimiento de producción ensayado en la copia** (`apply-batch --batch f5 --target local`, con el historial de producción
cargado; `copy-local-procedure.txt`):
- preflight;
- por cada paso: ensayo en transacción revertida con huella idéntica, aplicación, catálogo = estado ensayado y registro con guardas (ensayado y realizado);
- resultado: historial **91 → 95**, lote 4/4 y catálogo = estado final ensayado;
- una segunda ejecución de `run --execute` no hace nada (retoma segura);
- datos: 56/56 tablas del respaldo idénticas, más las 4 tablas nuevas (`copy-local-procedure-data.txt`).

### D. Reversión con datos posteriores a F5 y autocomprobación de F5.7

`scripts/lab/f5-release-lab-checks.mjs` sobre la copia recién restaurada y con el lote aplicado por el procedimiento anterior: **30/30**
(`copy-lab-checks.json`).

**Autocomprobación de F5.7** (tres ejecuciones en una transacción revertida, con marcas por tramo):
- **Duración:** autocomprobación 98–180 ms (lectura de salidas antes 53–134 ms y después 38–43 ms); migración completa dentro de la transacción 103–184 ms. La aplicación real, con el arranque de psql, 579 ms.
- **Bloqueos:** sobre tablas e índices de public/private solo `AccessShareLock` (lectura). Fuera de ellas, solo la escritura de la fila de
  `pg_proc` de la función y las tablas temporales propias de la migración.
- **Prueba concurrente:** con la transacción abierta, otra sesión lee «Hoy» (tarjetas de todos los coaches y cobertura de todos los atletas)
  y obtiene sin espera bloqueos de escritura sobre las 12 tablas que F5 lee. Tarda 516 ms.
- **Conclusión:** no bloquea a usuarios durante la ventana. Producción tiene 14 atletas y 0 sesiones, así que su recorrido es aún menor.

**Reversión con datos registrados después de aplicar F5.** Primero se escribe por las RPC reales:
- una sesión F5 con omisión por dolor y una sustitución del catálogo;
- una sesión v1;
- una declaración de Disciplina;
- una referencia MV/MEV/MRV del coach;
- la posposición de una tarjeta F5 (dolor) y de otra F4 (cobertura).

Después se revierte en orden inverso, F5.7 → F5.2b → F5.2 → F5.1 (521–682 ms por paso):
- **Huellas:** cada paso devuelve exactamente la huella previa del ensayo. Tras F5.2 y F5.1 se compara sin el archivo privado, que es lo único añadido.
- **Datos conservados byte a byte:** sesiones, eventos y contextos de Disciplina, decisiones F4, registro de la cola, `audit_logs` y los datos reales de la copia.
- **Decisiones y referencias F5:** pasan a `private.f5_insights_archive`, idénticas. La cola conserva todo F4, también la tarjeta pospuesta, y no muestra tarjetas F5.
- **Escrituras con F5 revertida:** la sesión v2 sin revisión y Disciplina se registran; la revisión F5 se rechaza de forma explícita (`PERFORMANCE_INVALID`).
- **Reaplicación** (529–681 ms por paso):
  - huellas exactas del ensayo;
  - decisiones y referencias devueltas byte a byte y archivo retirado;
  - hechos de las sesiones originales reconstruidos idénticos;
  - las dos posposiciones siguen activas;
  - la revisión F5 vuelve a registrarse.

**Reversión de la interfaz.** Se ensaya en el apartado F: la interfaz que sirve hoy producción funciona con el servidor F5. Volver al
despliegue anterior del Worker (o revertir el merge) es seguro sin tocar el servidor.

### E. Medición HTTP directa de «Hoy» sobre la copia

`scripts/lab/f5-release-http-benchmark.mjs` en `2be86a8`, **17/17** (`copy-http-benchmark.json`, todas las muestras;
`copy-http-benchmark.txt`).

**Condiciones, fijadas antes de medir** (`plan` en el JSON):
- **Escenarios:** coach Élite sintético con 105 y con 149 atletas activos (siembra de `f5-scale.mjs` sin cambios), con `ANALYZE` de toda la base.
  - 105: 3 780 sesiones F5, 22 680 hechos, 23 776 eventos F3 y 4 257 mensajes.
  - 149: 5 364 sesiones y 32 184 hechos.
  - La cola completa mezcla F4 y F5 (a 149: CHAT 120, RENEWAL 102, VOLUME_REFERENCE 298, PERFORMANCE_TREND 49, PAIN_SIGNAL 49, INACTIVITY 49, MILESTONE 44, …).
  - La primera página real son 25 tarjetas CHAT, por prioridad.
- **Petición:** `POST /rest/v1/rpc/genesis_coach_triage {READ, {}}` con una sesión de coach autenticada (JWT con `session_id` en `auth.sessions`), respetando RLS.
- **Cliente y red:** Node 24 `fetch`, un cliente secuencial; el tiempo va del envío al cuerpo completo.
  - Topología: 127.0.0.1:54471 → Kong → PostgREST → Postgres (Docker Desktop).
  - Por cada petición se ejecuta también el bloqueo de Netlify, como en producción.
- **Recursos:** Intel Core 7 150U, 12 núcleos y 15,7 GiB; VM de Docker con 12 CPU y 7,6 GiB; Postgres 17.6. Otros laboratorios estaban encendidos y en reposo; no se ejecutó nada más en paralelo.
- **Calentamiento y concurrencia:** reinicio del contenedor de la base antes de cada corrida, primera carga en frío aparte, 3 peticiones de calentamiento, 2 × 30 secuenciales por población y 4 × 10 concurrentes solo informativas.

| Población | Corrida | Media | p50 | p95 | Máx | Frío | Servidor (media) | Bytes | Errores |
|---|---|---|---|---|---|---|---|---|---|
| 105 | 1 | **406,8 ms** | 399,6 | 555,6 | 577,4 | 528,4 | 379,1 | 17 391 | 0 |
| 105 | 2 | **355,4 ms** | 352,5 | 460,3 | 484,4 | 449,7 | 338,0 | 17 391 | 0 |
| 149 | 1 | **476,1 ms** | 420,5 | 764,1 | 781,4 | 1 340,6 | 384,9 | 17 393 | 0 |
| 149 | 2 | **380,5 ms** | 375,1 | 439,1 | 468,8 | 418,6 | 386,1 | 17 393 | 0 |

**Resultado:**
- **Criterio cumplido en las 4 corridas:** media < 1 000 ms; ninguna muestra > 2 000 ms, incluidos frío y calentamiento (peor muestra: 1 340,6 ms en frío); 0 errores y 0 tiempos agotados.
- **Misma respuesta funcional** en las 68 muestras de cada población: el md5 sin `server_time`, la hora del servidor que lleva cada respuesta, es idéntico.
- **Paginación completa** sin duplicados: 513/513 y 726/726.
- **Permisos:** otro coach ve 0 tarjetas ajenas y un atleta recibe 403.
- **Concurrencia 4 × 10** (informativa): media 630,5 y 771,2 ms, 0 errores.
- **Limpieza:** datos idénticos a los de antes de sembrar.

Las dos corridas previas con los mismos tiempos se conservan:
- la primera falló por el bloqueo de Netlify ausente en la copia;
- la segunda cumplió los tiempos (peor media 560,8 ms y peor muestra 1 013,2 ms, con lint en paralelo), pero su comprobación de respuesta comparaba el cuerpo en bruto, que incluye `server_time` (`copy-http-benchmark-run2-raw-md5.txt`).

**Diferencias con la red alojada.** La copia mide la base de datos y PostgREST de producción con sus datos, pero no la red pública.
- Sin TLS, sin Internet y sin la pasarela de Supabase.
- En revisión, el sobrecoste HTTP autenticado medido fue de p95 99,6 ms y una petición mínima de p95 85,3 ms.
- Sumado a la peor media (476,1 ms), queda muy por debajo de 1 s.
- No se midió el tamaño de la instancia alojada de producción. Con 14 atletas reales, la cola de cualquier coach real de hoy es mucho menor que la medida.

### F. Interfaces sobre la copia con el servidor F5

Lote aplicado con el procedimiento de producción (historial 95, catálogo = estado final ensayado). Todas las corridas: 0 peticiones al
proyecto de producción y 0 errores de página.

| Interfaz | Arnés | Resultado | Evidencia |
|---|---|---|---|
| Candidata (`2be86a8`), V2 encendida en una candidata identificada y paquete sin compuerta | `tools/review/f5-hosted-e2e.mjs` | **40/40** | `copy-e2e-candidate-f5.txt`, `e2e/f5-local-f52d6b00.json` |
| Candidata (`2be86a8`), regresión de «Hoy» F4 | `tools/review/f4-hosted-e2e.mjs` | **22/22** (C.2 N/A: el laboratorio no tiene Realtime) | `copy-e2e-candidate-f4.txt`, `e2e/f4-local-f46633b2.json` |
| Publicada (`bbcd99e`) con tarjetas F5 | `tools/review/f5-old-ui-compat.mjs` | **9/9** | `copy-old-ui-f5-compat.txt`, `e2e/f5-old-ui-f5cb96a87.json` |
| Publicada (`bbcd99e`), su propio arnés F4 | `f4-hosted-e2e.mjs` de `bbcd99e` | **22/22** (C.2 N/A) | `copy-old-ui-f4.txt`, `e2e/f4-local-f4655619.json` |
| Publicada (`bbcd99e`), su propio arnés F3 | `f3-hosted-e2e.mjs` de `bbcd99e` | **24/24** | `copy-old-ui-f3.txt`, `e2e/f3-local-f30d7cd1.json` |

**Interfaz publicada con el servidor F5** (es la que verán los usuarios entre la migración y el despliegue, y la de una reversión del paquete):
- las tarjetas F5 (dolor y tendencia) aparecen con el título genérico «Aviso de la bandeja» / «Inbox notice» y las acciones Revisar, Posponer y Descartar;
- «Revisar» abre la ficha en Resumen (la interfaz antigua no conoce la pestaña Historial);
- posponer 3 días persiste; en móvil e inglés no desborda;
- Trainer Pro guarda en el formato 1, igual que hoy.

La primera corrida de la compatibilidad falló solo en C.5: la prueba no fijaba el idioma, que la interfaz toma de `user_preferences`. Se corrigió la prueba (fija `preferred_locale` = `en` antes de abrir) y pasó 9/9 (`e2e/f5-old-ui-f5cd9db12.json` conserva el fallo).

Los arneses de la interfaz publicada solo cambian el destino (laboratorio `genesis-restore`, 127.0.0.1:54471) en una copia temporal de
`bbcd99e`, que se retira al terminar.

**Artefacto de la copia, no de F5.** La primera corrida de los E2E falló solo en N0 (F5 10 peticiones, F4 4): los datos restaurados
apuntan la marca de agua a una imagen de Storage de producción, que los arneses bloquean (`copy-e2e-candidate-*-run1-watermark.txt`, `e2e/f5-local-f5eeb39b.json`, `e2e/f4-local-f47eaed4.json`). Se
anula `super_admin_settings.watermark_url` solo en la copia y las corridas siguientes quedan limpias. En producción esa URL es la
correcta.

### G. Banderas apagadas: qué queda disponible y qué espera a V2

`VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` están fijadas en `false` para producción en
`scripts/hosting/cloudflare-targets.mjs`. La medición del paquete servido las comprueba (ver J).

**Disponible con F5 publicada** (no depende de ninguna bandera; lo prueban T.9, C.1 y C.2 con el paquete sin compuerta):
- **Historial** del atleta, leído del servidor: volumen por grupo y patrón, e1RM y tendencias, comparabilidad, dolor reportado, contexto energético y exportaciones Excel/PDF.
- **Entreno**: resumen de la semana y editor de referencias MV/MEV/MRV (coaches Evolución y Élite; Ignición solo lectura).
- **«Hoy»**: las tres categorías F5 (volumen frente a referencias, tendencia de rendimiento y señal de dolor), con sus acciones.
- **Informe de la sesión**: muestra los campos de auditoría cuando existen.
- Las sesiones en el formato 1 (las únicas que se escriben con la bandera apagada) cuentan para volumen (serie presente = completada) y para e1RM y tendencias.

**Pendiente de activar `VITE_TRAINER_PRO_V2_WRITE`** (escritura auditada de Trainer Pro, contrato `f5-execution-1`):
- sustitución auditada (selector del catálogo, motivo y nota) y sustituto escrito a mano;
- omisión de series con motivo, incluido dolor, y «Omitir series restantes»;
- «Hice otro ejercicio»;
- terminar sin detalle.

Consecuencias mientras siga apagada:
- no se registra dolor desde Trainer Pro, así que **no nacen tarjetas de señal de dolor** de sesiones nuevas;
- no hay comparaciones de sustitutos;
- Disciplina no ve sesiones parciales con omisiones auditadas.

`VITE_COACH_ATHLETE_INVITATIONS` (F1.4) no forma parte de F5 y sigue apagada.

Encenderla es una decisión aparte: cambia el formato de escritura de los atletas y requiere su propio encargo.

### H. Publicación en producción

Orden: push de la rama, PR con CI, respaldo fresco y nuevo ensayo ligado a la punta del PR, las 4 migraciones una a una con su huella,
merge del PR (despliegue de la interfaz) y verificación de lo servido.

| Paso | Estado |
|---|---|
| Push de `release/f5-trainerpro-20261205` | Hecho (`f1ecb31`), sin force; la rama se conserva |
| PR y CI | PR #8, abierto a las 01:17 UTC con la cuenta de Diego desde su sesión de Codex (punta `f1ecb31`); CI «Genesis verification gate» en verde (run `47592300773`: lint, pruebas de contrato y build) (`window/ci-pr8-f1ecb31.txt`) |
| `main`, PR y catálogo sin cambios antes de la ventana; respaldo fresco | `main` = `bbcd99e`, PR en `f1ecb31`, catálogo = base ensayada. Respaldo `prod-f5-window-20261206` (00:36 UTC, 56 tablas, 943 filas, manifiesto `1e3d1069…`): sin deriva frente al del ensayo (`window/prod-drift-since-rehearsal-backup.txt`); a las 01:19, datos 56/56 = respaldo y bloqueo 8/8 (`window/prod-data-before-window.txt`, `window/prod-netlify-gate-before-window.txt`). La vista previa de Netlify del PR recibe 503 `GENESIS_MOVED` (`window/prod-netlify-gate-pr8-preview.txt`) |
| Nuevo ensayo con la punta del PR | Restauración 56/56, alineación, ensayo **689/689** con `f1ecb31`, reversión = base y datos = respaldo, reaplicación idéntica; huellas iguales a las del primer ensayo salvo commit, manifiesto y tiempos (`window/copy-window-*.txt`, `window/prod-window-expected-fingerprint-f5.json`) |
| Migraciones en producción (91 → 95), una a una con su huella | `apply-batch --batch f5 … --commit f1ecb31 run --execute`, 01:20:21–01:24:37 UTC. Por versión: preflight, ensayo en transacción revertida con huella **idéntica**, aplicación, catálogo = estado ensayado, ensayo del registro y registro (1 sentencia, sha256 `1ecf86c5…`, `10f14f79…`, `9dbe3439…`, `1b957441…`). Resultado: historial 95, lote 4/4, catálogo = estado final ensayado (`window/prod-apply-log.txt`, `window/prod-status-after-server.txt`). Las autocomprobaciones de F5.2b y F5.7 recorrieron dentro de su transacción la cola de todos los coaches y atletas reales sin diferencias |
| Datos de producción frente al respaldo | 56/56 tablas idénticas al respaldo fresco + 4 tablas nuevas (`training_exercise_catalog` 101 filas; `training_exercise_facts`, `training_exercise_occurrences` y `training_volume_references` 0); bloqueo de Netlify 8/8; registros de Postgres sin errores (`window/prod-data-after-server.txt`, `window/prod-netlify-gate-after-server.txt`, `window/prod-postgres-logs-window.txt`) |
| Merge del PR | 01:34:10 UTC, con la cuenta de Diego desde su sesión de Codex (método merge, comprobando que la punta seguía en `f1ecb31`): merge commit `1063cd024167db07225bbfad957829cdc87c91e9` (padres `bbcd99e` y `f1ecb31`; árbol idéntico al de la punta del PR). CI del push a `main` en verde (run `47593744300`). La rama se conserva (`post-deploy/pr8.txt`, `post-deploy/ci-main-merge.txt`) |
| Despliegue de Workers Builds | Compilado a las 01:34:53 UTC: `version.json` sirve `1063cd0`, `dirty: false`, Supabase `kfcprkjhlcimdfcxputm` y banderas `false` |

### I. Reversión verificada y respaldos

**Respaldos** (fuera del repositorio, sin indexar, solo con acceso de SYSTEM y de la cuenta de Diego; contienen datos personales y no se suben):
- `C:\Users\diego\genesis-backups\prod-f5-20261205` (historial 91, antes de F5): el del ensayo.
- `C:\Users\diego\genesis-backups\prod-f5-window-20261206` (historial 91, 00:36 UTC del 6 dic, justo antes de la ventana): el de la ventana; su huella esperada es la que se usó en producción.
- Los dos íntegros tras la publicación: 6/6 archivos = manifiesto (`post-deploy/backups-integrity.txt`).

**Reversión, en orden inverso y siempre desde la interfaz:**

| Paso | Acción | Ensayado en la copia |
|---|---|---|
| Interfaz | Volver al despliegue anterior del Worker `genesis-os` (o revertir el merge con un PR). El servidor F5 sigue funcionando con la interfaz anterior | F: 9/9, F4 22/22 y F3 24/24 con la interfaz publicada |
| F5.7 | `supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql` y su fila del historial | D: huella previa exacta, datos intactos |
| F5.2b | `supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql` y su fila | D: los hechos derivados se retiran y se reconstruyen idénticos al reaplicar |
| F5.2 | `supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql` y su fila | D: decisiones y referencias F5 al archivo privado, idénticas, y de vuelta al reaplicar |
| F5.1 | `supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql` y su fila | C y D: huella base, datos = respaldo; la revisión F5 se rechaza de forma explícita |

Ninguna reversión borra sesiones, eventos de Disciplina, decisiones F4 ni filas de auditoría, tampoco las escritas después de F5 (D).
`apply-batch` solo aplica y registra; no revierte. En producción, cada paso consistiría en:
- ejecutar su `.revert.sql` (texto fijado por sha256 en `tools/release/batch-f5.mjs`);
- borrar su fila del historial;
- comprobar que la huella vuelve a `steps[i].before` de `expected-fingerprint-f5.json`.

Es la misma secuencia que `rehearse-batch.mjs` ejecutó y verificó dos veces sobre la copia. Revertir en producción sería una decisión aparte.
La reversión no necesita el respaldo. Restaurarlo sobre producción solo tendría sentido si una reversión fallara, y sería una decisión aparte.

### J. Verificación servida y pruebas de humo

Sin cuentas ni escrituras, sobre `https://genesis-os.diegoenrique1122.workers.dev/` (`post-deploy/`):

| Comprobación | Resultado |
|---|---|
| Paquete servido (`verify:cloudflare:served --target production --commit 1063cd0…`) | **16/16**: commit y meta, 55 módulos sin faltantes, destino producción, banderas apagadas, sin secretos, rutas profundas y service worker sin caché (`served-production.txt`) |
| Service worker y rutas profundas en navegador (`served-sw-browser --production-public`) | **13/13**, sin errores de página (`served-sw-production.txt`) |
| Escaneo público de secretos | 57 archivos: 0 claves, 0 referencias a la IA retirada (`public-secret-scan.txt`) |
| Interfaz F5 en el paquete servido | **7/7** textos (Historial, `genesis_training_insights`, `f5-execution-1`, las tres categorías y el título de la tendencia); antes, con `bbcd99e`, 0/7. Solo aparece el ref de producción (`served-f5-strings.txt`, `window/served-f5-strings-before-bbcd99e.txt`) |
| RPC de F5, anónimas | **3/3**: `genesis_training_insights` y `genesis_coach_triage` existen y rechazan a anon (401 42501); control inexistente 404 (`prod-rpc-anon-smoke.txt`) |
| Servidor | historial **95** con el sha256 exacto de las 4 versiones; lote 4/4; catálogo = estado final ensayado (`prod-history-after-deploy.txt`, `prod-status-after-deploy.txt`) |
| Datos | 56/56 tablas idénticas al respaldo fresco + las 4 nuevas (`prod-data-after-deploy.txt`) |
| Bloqueo de Netlify | **8/8** (`prod-netlify-gate-after-deploy.txt`) |
| Registros de Postgres (01:25–01:45 UTC) | sin errores; solo las sondas propias (`prod-postgres-logs-after-deploy.txt`) |

**Lecturas autenticadas en producción: no se hicieron.** Producción no tiene cuentas QA y no se usan cuentas reales. Lo autenticado
se probó con el mismo producto y los mismos datos:
- sobre la copia restaurada (F y E: coach autenticado, permisos, paginación y E2E);
- en revisión (E2E alojada F5 40/40 y F4 23/23).

Queda para Diego un recorrido autenticado sin guardar cambios: abrir Historial y Entreno de un atleta y «Hoy».

### K. Limpieza y QA

- **Laboratorio `genesis-restore`** (copia de producción, con sus cuentas QA) retirado con `supabase stop --no-backup`: 0 contenedores, 0 volúmenes y 0 redes.
  - No se usó `docker system prune` ni `docker volume prune`.
  - Las pilas `genesis-a25`, `genesis-f0`, `genesis-f3`, `genesis-f4`, `genesis-f5` y `genesis-local-lab` siguen intactas.
- **Copia temporal `genesis-f5-compat`** (`bbcd99e` con el destino del laboratorio, sin commits), retirada.
- No se tocaron otros worktrees ni los stashes existentes.
- **QA en producción:** ninguna cuenta ni fila creada. Las únicas peticiones fueron lecturas anónimas que el servidor rechaza.
- **Datos personales:** fuera de Git y del informe. La evidencia solo contiene tablas, recuentos, huellas e identificadores sintéticos enmascarados.
- **Se conservan:**
  - los dos respaldos (sección I);
  - la copia enlazada a producción `C:\Users\diego\genesis-f5-prod` (desacoplada en `f1ecb31`), para consultar o, si se decidiera, revertir;
  - la rama `release/f5-trainerpro-20261205`.

**Commits de F5.8:**

| Commit | Qué |
|---|---|
| `2087018` | Herramientas de publicación (lote `--batch f5`, laboratorio `genesis-restore`, medición HTTP) |
| `2be86a8` | Alineación de la copia, comprobaciones de laboratorio y compatibilidad de la interfaz publicada |
| `f1ecb31` | Evidencia de la copia, informe, checkpoint, mapa y continuidad (punta del PR #8) |
| `1063cd0` | Merge del PR #8 en `main` (cuenta de Diego, desde su sesión de Codex): lo que sirve producción |
| `74af287` | Resultado de la ventana y del despliegue (H–K). Está en la rama de publicación y no se desplegó |
| commit de cierre definitivo (local) | Verificación posterior y veredicto (L), y corrección de la atribución del PR #8. Llevar ambos a `main` es un PR solo de documentación, que Diego puede abrir cuando quiera |

### L. Cierre definitivo en producción (6 dic 2026, 01:47–01:55 UTC)

Encargo «F5 · CIERRE DEFINITIVO EN PRODUCCIÓN». En producción solo se hicieron lecturas: sin migraciones, sin cuentas QA y sin
cambios de banderas. Evidencia: `publication/closure/`.

**Observador y evidencia reutilizada**
- No existe `AGENTS.md` en el repositorio ni en su historial, así que se siguió `CLAUDE.md`.
- El observador (la sesión de Codex de Diego) terminó a las 01:46:55 UTC y no dejó cambios en el repositorio.
- Fue el observador, con la cuenta de Diego y a petición suya, quien abrió el PR #8 (01:17) y lo fusionó (01:34), siguiendo los pasos preparados en F5.8.
  - El merge se hizo con el método merge y comprobando que la punta seguía en `f1ecb31`.
  - Los apartados de F5.8 atribuían esas dos acciones a Diego; están corregidos.
- Se reutilizan dos verificaciones, porque se sigue sirviendo el mismo SHA:
  - el `verify:cloudflare:served` del observador (01:45:13 UTC, sobre `1063cd0`): 16/16, 55 archivos, Supabase de producción y banderas en `false`;
  - las comprobaciones de J (01:36–01:38 UTC): navegador 13/13, secretos 0, textos F5 7/7 y RPC anónimas 3/3.

| Comprobación (lectura) | Resultado | Evidencia |
|---|---|---|
| Versión servida (01:52:31 UTC) | `1063cd0`, compilada a las 01:34:53 por Workers Builds, `dirty: false`, Supabase de producción y banderas en `false`. Ningún despliegue posterior | `closure/served-version.txt` |
| Migraciones | Historial 95, lote 4/4. Las 4 versiones de F5 tienen el sha256 exacto del lote: `1ecf86c5…`, `10f14f79…`, `9dbe3439…` y `1b957441…`. Catálogo = estado final ensayado: 220 funciones, 82 políticas, 44 disparadores, 56 tablas, `fn_hash 20df93cc…` | `closure/prod-status.txt`, `closure/prod-history.txt` |
| Datos frente a `prod-f5-window-20261206` (01:52:49 UTC) | 56/56 tablas idénticas.<br>• Cambios previstos de la migración: 4 tablas nuevas (catálogo con 101 filas, las otras 3 vacías).<br>• Actividad posterior de usuarios: ninguna tabla cambió.<br>• Diferencias sin explicar: ninguna | `closure/prod-data-vs-window-backup.txt` |
| Bloqueo de Netlify (01:53 UTC) | 8/8 | `closure/prod-netlify-gate.txt` |
| Registros desde la publicación (01:34–01:55 UTC) | Postgres: solo las sondas propias, sin errores.<br>Pasarela de la API: 19 peticiones, todas propias (401, 503 y 404 esperados); ningún 5xx fuera del bloqueo | `closure/prod-logs-since-publication.txt` |

**Limitaciones**
- **Worker.** `genesis-os` solo sirve archivos estáticos (`wrangler.jsonc` solo define `assets`), así que no tiene errores de ejecución propios.
  - Sus registros y métricas no se consultaron: requieren la sesión de Cloudflare de Diego.
  - Lo servido se comprobó desde fuera: 16/16, 55 módulos sin faltantes y 13/13.
- **Tráfico real.** Desde la publicación no hubo peticiones de usuarios a la API. Los registros muestran que no hay errores, pero no que la app se haya usado.
- **Retraso de ingestión.** La comprobación del bloqueo de las 01:53 ya aparece en la pasarela, pero aún no en Postgres.

**La medición HTTP fue un ensayo previo, no la prueba de humo**
- La medición de «Hoy» a 105 y 149 atletas (apartado E) se hizo sobre la copia restaurada, antes de la ventana. Resultado: peor media 476,1 ms, peor muestra 1 340,6 ms, 0 errores.
- No se repitió en producción, que tiene 14 atletas y ninguna sesión de entrenamiento.
- La prueba de humo real es la de J y la de este apartado, sin cuentas.

**Aceptación visual con el perfil de coach: PENDIENTE (Diego).** Esta sesión no tiene una cuenta autorizada: no se usan cuentas
reales y producción no tiene cuentas QA. El recorrido sin sesión solo acredita las rutas públicas. Pasos, sin guardar cambios:
1. Entra en https://genesis-os.diegoenrique1122.workers.dev/ con tu cuenta de coach y abre la pestaña **«Hoy»** («Decisiones del
   día calculadas al abrir…»). Debe cargar sin error: con tarjetas, o con «Nada pendiente aquí.».
2. Abre la ficha de un atleta y entra en **«Entreno»**. El resumen de entrenamiento debe cargar sin «El análisis de entrenamiento
   todavía no está disponible en este servidor.». Como producción aún no tiene sesiones, debe decir «Sin sesiones guardadas en la
   ventana: no hay volumen ni tendencias que mostrar.». No guardes referencias.
3. En la misma ficha, entra en **«Historial»**. Debe cargar sin ese aviso de «no disponible». Sin sesiones debe mostrar
   «No hay sesiones guardadas con este entrenador.».

**Alcance visible en producción, con `VITE_TRAINER_PRO_V2_WRITE` y `VITE_COACH_ATHLETE_INVITATIONS` en `false`.** Lo detalla G:
- Historial;
- Entreno, con el editor de referencias para Evolución y Élite;
- las tres categorías F5 en «Hoy»;
- el informe de sesión.

Siguen pendientes de activar V2 (encargo aparte): las sustituciones y omisiones auditadas, «Hice otro ejercicio» y terminar sin detalle.

**Incidencias**

| Incidencia | Impacto | Estado |
|---|---|---|
| F5.8 atribuía a Diego la apertura y el merge del PR #8; los hizo su sesión de Codex con su cuenta | Ninguno en producción: el merge comprobó la punta `f1ecb31` y su árbol es idéntico al de la punta | Corregido en este registro |
| Vista previa de Netlify del PR #8 (`deploy-preview-8--genesis-os-pro`) | Ninguno: la base responde 503 `GENESIS_MOVED` a ese origen | Cerrada (comprobada) |
| Documentación final fuera de `main` (`74af287` y este registro) | Ninguno en producción; `main` no tiene el informe final | Pendiente opcional: PR solo de documentación, que vuelve a desplegar la misma interfaz |
| Diferencias de la copia restaurada (bloqueo de Netlify, zonas horarias, marca de agua) | Solo en el laboratorio | Cerradas |
| Sin tráfico real observado desde la publicación | La aceptación con datos reales sigue pendiente | Pendiente, con la aceptación visual |

**Veredicto: F5 PUBLICADA Y VERIFICADA.** Coinciden:
- el paquete servido (`1063cd0`);
- el registro de migraciones (historial 95, sha256 exactos y catálogo final ensayado);
- las comprobaciones técnicas de producción.

Falta solo la aceptación visual con el perfil de coach.

## F5.7 · Cierre de rendimiento de «Hoy»

Ejecutado según «GÉNESIS OS · F5 · CIERRE DE RENDIMIENTO DE «HOY»». Alcance: solo el rendimiento de «Decisiones de hoy» a 105 y 149 atletas. Sin funciones nuevas, sin F6 y sin generación automática de rutinas. Presupuesto $0.

Evidencia saneada en `docs/audits/f5-trainerpro/lab/f5.7-*.json` (Docker) y `docs/audits/f5-trainerpro/review/f5.7-*.json` (revisión).

### A. Base Git

| | |
|---|---|
| Rama y base | `feat/fase-5-trainerpro-fatigue`, desde `32325bc` (F5.6), que se conserva con su evidencia. Árbol limpio y sin pruebas en marcha al empezar; otras copias de trabajo, ramas y stashes sin tocar |
| Commits F5.7 | `2a7616a` (candidato validado en Docker) y el commit de cierre de esta sección |
| Revisión (`tmavvpogmyhecocmhrtz`) | Antes: historial **100**, catálogo `f53`. Después: historial **101**, catálogo `f54` |
| Producción (`kfcprkjhlcimdfcxputm`) | No consultada ni modificada; banderas intactas; nada publicado en Cloudflare |
| Cifras de partida | Verificadas en `review/f5.5-f53-performance.json`: 105 atletas 879 ms de servidor y 1 000,3 ms con red; 149 atletas 973 y 1 092 ms; F4 sola 776 ms; Docker 625 ms. También la muestra de 8 521 ms y las de 1,7–2,2 s con estadísticas obsoletas, que son escenarios distintos y se conservan aparte |

### B. Cuello de botella

**Recorrido de una apertura de «Hoy»** (Docker, 149 atletas, paquete de la rama sin compuerta V2; `lab/f5.7-today-ui-timing.json`):
1. **Navegador.** El clic en «Hoy» lanza **una sola petición** a la API: `POST /rest/v1/rpc/genesis_coach_triage` (`READ`).
2. **Respuesta.** 17 461 B y 25 tarjetas en la primera página.
3. **Pintado.** Desde el fin de la respuesta hasta las tarjetas pintadas: media 11,5 ms (máx. 18,7) con F4 y 12,4 ms (máx. 18,3) con F5.7.

El tiempo está en el servidor, no en la interfaz, en el número de peticiones ni en el tamaño de la respuesta.

**Dentro de la RPC.** `genesis_coach_triage READ` llama a `private.genesis_triage_cards`. Para cada atleta Élite, esta llama a `private.genesis_triage_coverage_trend` (dos semanas ISO cerradas), que a su vez llama a `private.genesis_triage_coverage_days`. A 149 atletas son **100 llamadas por lectura**.

**Causa demostrada.** `genesis_triage_coverage_days` es una función SQL con `set search_path`, así que PostgreSQL no la integra en la consulta que la llama. Cuando la llama otra función SQL (`coverage_trend`), su estado de ejecución se reconstruye en cada llamada: el texto se vuelve a analizar y a planificar en cada una de las 100 llamadas. Llamada desde una consulta de nivel superior, el plan sí se reutiliza.

| Prueba (Docker, 149 atletas) | F4 | F5.7 |
|---|---|---|
| Cobertura de los 100 Élite, llamada directa (plan reutilizado) | 144,2 ms | 143,6 ms |
| La misma, a través de la tendencia, como hace la cola | 394,3 ms | 186,3 ms |
| **Cociente tendencia / directa** (`lab/f5.7-coverage-profile.json`) | **2,73** | **1,30** |
| Por lectura READ: llamadas a `coverage_days` | 100 | 100 |
| Por lectura READ: tiempo propio de `coverage_days` | 367,5–368,7 ms | 163,2–176,8 ms |
| Por lectura READ: tarjetas F5 (`insight_rows`) | 130,7–132,3 ms | 130,8–141,6 ms |
| Por lectura READ: total | 600,6–608,4 ms | 392,7–430,2 ms |

**`EXPLAIN (ANALYZE, BUFFERS)`** en Docker (`lab/f5.7-explain.json`): consulta de `coverage_days` (texto exacto de F4) para 3 atletas Élite, y lectura READ completa con el rol del coach.

| | Planificación | Ejecución | Búferes (todos en caché) |
|---|---|---|---|
| `coverage_days`, plan personalizado (lo que F4 rehace en cada llamada) | 1,76–3,16 ms | 2,55–2,75 ms | 318–319 |
| `coverage_days`, plan genérico (lo que F5.7 reutiliza en la sesión) | 0,03–0,04 ms | 2,46–2,98 ms | 318–319 |
| Lectura READ con F4 | — | 606,0 ms | 54 074–54 080 |
| Lectura READ con F5.7 | — | 413,9–446,5 ms | 53 974 |

Los búferes son los mismos. La diferencia de unos 100 en la lectura corresponde a los accesos al catálogo al planificar, uno por llamada. **No hay un plan malo ni más lectura de datos: se repite la planificación.**

Los planes personalizado y genérico solo difieren en el acceso a `athlete_training_sessions`: *bitmap* frente a *index only scan*, sobre el mismo índice `athlete_training_sessions_completion_uidx`. La salida es la misma con los dos (sección C).

**Descartado:** la red, la interfaz, el número de peticiones y la parte F5 de las tarjetas, que cuesta lo mismo antes y después.

### C. Cambio y equivalencia

**El cambio más pequeño posible.** La migración nueva `20261205040000_genesis_f5_triage_coverage_plan` redefine `private.genesis_triage_coverage_days` en PL/pgSQL:
- `return query` con la **consulta de F4 byte a byte** (md5 del cuerpo `9edf4dd6…`, comprobado por la suite C.02);
- `#variable_conflict use_column`, que resuelve los nombres igual que la función SQL;
- misma firma, mismo dueño, `stable`, `security definer`, `search_path` vacío y mismos permisos (`revoke` a `public`, `anon` y `authenticated`; suite C.03).

PL/pgSQL guarda el plan en la sesión, así que deja de reanalizarse en cada llamada.

**Lo que no cambia:** reglas, límites, comprobaciones de permisos, RLS, orden, filtros, página, deduplicación, aplazar y descartar, sustituciones, omisiones, auditoría, puente con Disciplina, privacidad de Women's, ni ninguna tabla. No hay caché nueva, segunda cola, tarjetas ocultas, desconocidos convertidos en cero ni coste movido a las escrituras.

**Equivalencia antes/después** (`lab/f5.7-equivalence.json`). Docker, en una transacción que se revierte, con la versión F4, después F5.7 y después la reversión:

| Comparación | Resultado |
|---|---|
| F4 → F5.7 | **3 775/3 775** salidas idénticas |
| F4 → reversión | **3 775/3 775** |
| Women's concedido y revocado (F4 → F5.7 y F4 → reversión) | **68/68** y **68/68**; 1 tarjeta Women's con el acceso concedido y 0 revocado; estado original restaurado |
| A/B en revisión (4 corridas, misma transacción) | Salida de la cola idéntica por md5 en las 4 |

**Qué se compara:**
- cobertura por día de 210 atletas en 3 ventanas e instantes (2 100 claves);
- tendencia de cobertura en 6 instantes (1 260);
- todas las tarjetas de 22 coaches en 6 instantes (102);
- la RPC `READ` real de cada coach con el rol `authenticated`: sin filtro, 4 estados, 4 colas, búsqueda, atleta concreto y recorrido completo de páginas de 7 (313 claves y 126 páginas, para comprobar el orden y los empates).

**Datos:** escala de 149 atletas más los datos de las suites F3 10, F4 10 y 20, y F5 10, 20 y 40, cargadas en la misma transacción (253/253 correctas). Cubren:
- coaches Élite, Evolución e Ignición (restricciones de plan) y coach ajeno;
- atletas sin acceso o sin programa elegible, y reasignación;
- tarjetas F4 y F5 combinadas;
- dolor, sustituciones y caídas comparables;
- aplazar, descartar y pedir información con evidencia nueva;
- cobertura con todos los estados de nutrición y entrenamiento.

La migración repite la comprobación dentro de su propia transacción al instalarse. Compara la cobertura de cada atleta en tres ventanas y las tarjetas de cada coach, además de datos y permisos; si algo difiere, aborta con `GENESIS_F5_COVERAGE_PLAN_OUTPUT_CHANGED`.

### D. Antes y después

**Docker** (`lab/f5.7-scale-ab.json`). Escenario congelado antes de medir:
- coach Élite con 105 y con 149 atletas activos (siembra de F5);
- por tamaño: 1 lectura en frío tras reiniciar la base, 3 de calentamiento, **30 secuenciales por HTTP real** (PostgREST, JWT del coach) y 4 clientes × 10 concurrentes, con tiempo agotado a 10 s;
- corridas independientes y alternadas F4 → F5.7 → F4 → F5.7. Cada corrida siembra, mide y limpia.

Todas las corridas se informan.

| HTTP, ms | 105 · F4 (corridas 1 / 3) | 105 · F5.7 (2 / 4) | 149 · F4 (1 / 3) | 149 · F5.7 (2 / 4) |
|---|---|---|---|---|
| n | 30 / 30 | 30 / 30 | 30 / 30 | 30 / 30 |
| Media | 577,2 / 554,2 | **340,8 / 376,7** | 575,8 / 594,6 | **387,6 / 388,2** |
| p50 | 569,3 / 545,8 | 323,5 / 364,3 | 562,8 / 585,5 | 372,5 / 379,5 |
| p95 | 719,4 / 636,2 | 433,0 / 430,7 | 690,5 / 698,3 | 499,0 / 452,9 |
| Máx. | 763,3 / 658,0 | 514,1 / 529,1 | 692,3 / 742,4 | 522,2 / 470,2 |
| Frío (aparte) | 665,8 / 660,1 | 429,8 / 458,0 | 702,0 / 612,0 | 762,0 / 497,5 |
| 4 × 10 concurrentes: media · p95 · máx. | 1 081,5 · 1 232,9 · 1 261,9 / 994,6 · 1 133,3 · 1 141,6 | 631,1 · 779,1 · 808,1 / 672,7 · 761,8 · 799,0 | 1 041,1 · 1 174,1 · 1 212,5 / 1 088,9 · 1 291,6 · 1 339,2 | 751,3 · 848,4 · 872,6 / 750,2 · 911,9 · 1 033,2 |
| Servidor (SQL, misma corrida): media | 515,7 / 563,4 | 322,2 / 364,4 | 664,9 / 569,0 | 410,2 / 390,9 |
| Errores / tiempos agotados | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Peticiones · primera página | 1 · 17 390–17 391 B | 1 · 17 391 B | 1 · 17 399–17 405 B | 1 · 17 429 B |

En las 8 corridas, la paginación recorre todas las tarjetas abiertas sin duplicados: 514 en 21 páginas a 105 atletas, y 729 en 30 páginas a 149.

**Interfaz** (Docker, 149 atletas, 12 aperturas tras la primera): de clic a tarjetas, media 655,5 → **461,6 ms** (p95 778 → 666,3); lectura READ en el navegador 603,2 → 408,4 ms; pintado 11,5 → 12,4 ms; 1 petición de 17 461 B y 25 tarjetas.

**Revisión** (`review/f5.7-performance.json`). Siempre en una transacción que se revierte; estadísticas realistas (`ANALYZE` de lo sembrado); sin E2E ni Realtime en los 30 minutos previos; en secuencia.

| Servidor, ms | 105 atletas | 149 atletas |
|---|---|---|
| A/B antes de instalar, F4 (orden F4 primero / F5.7 primero; n = 10 cada una) | media 930,6 / 1 009,8; máx. 978,6 / 1 253,1; primera 1 127,3 / 2 977,8 | media 1 018 / 1 006,4; máx. 1 074,9 / 1 026,2; primera 1 312,8 / 1 027,7 |
| A/B antes de instalar, F5.7 (mismo orden) | media **588 / 652,7**; máx. 592,3 / 810,8; primera 587,1 / 686,3 | media **686,9 / 711**; máx. 692,3 / 740,5; primera 683,9 / 758,2 |
| Con F5.7 instalada: media · p50 · p95 · máx. (n = 10) | **640,6** · 638,6 · 652,3 · 652,3 | **705,4** · 703,4 · 717,2 · 717,2 |
| Con F5.7 instalada: primera lectura de la transacción | 1 280,1 | 1 032,3 |
| Recorrido completo de la cola (30 páginas, n = 30) | — | media 696,6 · p50 673,5 · p95 722,5 · máx. 1 195 |
| Lectura F5 de un atleta (n = 10) | media 11,6 | media 12 |
| Errores | 0 | 0 |

La primera lectura con F4 en la A/B de 105 atletas con F5.7 primero tardó 2 977,8 ms. Se conserva y no se usa en el criterio de F5.7.

**HTTP en revisión.** A escala no se pueden confirmar datos en revisión sin efectos: el chat dispara avisos y las sesiones son inmutables. Por eso el tiempo HTTP se compone de dos medidas reales:
- el servidor medido arriba;
- el **sobrecoste HTTP de una lectura autenticada real** (coach QA propio, `tools/review/f5-triage-http-probe.mjs`), descontado su tiempo de servidor: media 77,4, p95 99,6 y máx. 112,1 ms (n = 30, todas 200).

La cota conservadora suma además un viaje de ida y vuelta (p95 de la petición mínima, 85,3 ms), por la transferencia de la primera página (17 461 B frente a 715 B de la sonda).

| HTTP compuesto, ms | 105 atletas | 149 atletas | 149, recorrido de páginas |
|---|---|---|---|
| Antes (F5.6, servidor + p95 de la petición mínima) | 1 000,3 ✗ | 1 092 ✗ | — |
| Después, mismo método que F5.6 | 755,1 ✓ | 796,7 ✓ | 789,1 ✓ |
| Media: servidor + p95 del sobrecoste | **740,2** ✓ | **805** ✓ | 796,2 ✓ |
| Media: cota conservadora (+ un viaje de ida y vuelta) | 825,5 ✓ | 890,3 ✓ | 881,5 ✓ |
| Peor muestra: servidor máx. (incluida la primera) + máx. del sobrecoste | 1 392,2 ✓ | 1 144,4 ✓ | 1 307,1 ✓ |
| Errores / tiempos agotados | 0 / 0 | 0 / 0 | 0 / 0 |

**Testigo de la instancia** durante las medidas (registros de Postgres, 19:35–20:20 UTC):
- la tarea pg_cron trivial tardó 0,017–0,165 s en reposo y 0,074–0,558 s durante las medidas; en la muestra de 8,5 s llegó a 3,08 y 3,58 s;
- falta el registro de la ejecución de las 20:12, sin error, coincidiendo con el ensayo de la instalación;
- ninguna consulta lenta registrada, ningún *timeout* y ningún «job startup timeout»;
- de 19:30 a 20:16, ningún registro de Realtime ni de Auth (salvo el coach QA de la sonda, a las 20:15) y ninguna petición a la API antes de empezar las medidas (20:06).

### E. La muestra de 8,5 s

**Veredicto: causa no determinada con certeza.** La muestra se conserva en `review/f5.5-f53-performance.json` y no se usa para fijar ni para descartar nada. La investigación, con sus fuentes, está en `review/f5.7-anomaly-investigation.json`: registros de Postgres, Realtime, pg_cron y del borde del proyecto de revisión, ventana 03:30–05:10 UTC, solo lectura.

**Qué pasó.** Corrida del perfil a 149 atletas, estadísticas sin `ANALYZE`, de 04:11:08 a 04:12:27 UTC. Las muestras en orden de ejecución se recuperaron del propio mensaje de resultados en el registro:

| | Muestras en orden (ms) |
|---|---|
| Cola «Hoy» | 7 629,9 · 7 710,4 · **19 064,6** · 5 885,8 · 2 313,8 |
| Tarjetas F5, justo después, en la misma transacción | 767,8 · 755,6 · 768,1 · 762,8 · 761,1 (igual que a las 04:43: 771,9) |
| Corrida siguiente (04:13:26–04:15:46) | calentamiento **14 177,7**; cola 3 066,9 · 1 643,1 · 1 659,9 · 1 640,1 · 1 632,6 |

La lentitud empieza alta, decae y desaparece. No es un plan malo estable.

**Descartado, con evidencia:**
- **Plan.** `auto_explain` registró la consulta principal de la lectura con 18 805 ms (04:12:14) y 14 178 ms (04:15:35). El plan de nivel superior es el genérico de siempre, sin cambio visible.
- **Bloqueos.** La medida corre con `lock_timeout` de 5 s y no falló. `log_lock_waits` solo muestra a Realtime esperando a nuestras transacciones al crear su ranura lógica, nunca al revés.
- **Autovacuum.** No hay ningún mensaje en la ventana. La hipótesis anterior de este informe («la más probable es el autovacuum») no tiene respaldo y se retira.
- **Arranque en frío.** La instancia no se reinició; fue la cuarta corrida seguida en 6 minutos.

**Qué coincide (correlación, no prueba):**
- **Lentitud de toda la instancia.** La tarea pg_cron trivial del proyecto tarda 0,02–0,5 s en reposo y durante las corridas normales. Tardó 3,08 s a las 04:12 y 3,58 s, con «job startup timeout», a las 04:15: justo las dos ventanas lentas. La lentitud alcanzó a una consulta ajena.
- **Realtime.** Las E2E alojadas previas abrieron sesiones de navegador con Realtime (04:03–04:05). Su decodificación lógica de `postgres_changes` siguió activa sobre el WAL de nuestras siembras grandes hasta las 04:15:41. Su consulta de sondeo tardó 10,4 s a las 04:06; a las 04:15:15 llevaba 19–26 s en curso. Se canceló a las 04:15:38 y 04:15:41, y justo entonces la cola volvió a su nivel.
- **Checkpoint** de 04:10:26 a 04:14:56 (246 MB de distancia de WAL, generada por nuestras siembras). Hubo checkpoints parecidos en corridas normales, así que no distingue por sí solo.

**Por qué no se atribuye la causa.** Realtime también estuvo activo de 04:39 a 04:52, y las corridas de 04:42–04:51 fueron normales. La hipótesis más coherente es contención transitoria en una instancia pequeña, por la decodificación lógica de Realtime de nuestras siembras más el checkpoint, pero no está demostrada.

**Consecuencia aplicada en F5.7:** las medidas de aceptación se hicieron sin E2E ni Realtime en los 30 minutos previos, con el testigo de pg_cron comprobado (sección D).

### F. Pruebas, concurrencia y residuos

| # | Prueba | Docker (`genesis-f5`) | Revisión (`f54`) |
|---|---|---|---|
| 1 | Pruebas nuevas que detectan el defecto | Suite `f5/40_triage_coverage_plan.sql` 8/8. Sin la migración fallan las garantías C.01 (lenguaje y md5) y C.02 (consulta de F4 byte a byte). Perfil detector: cociente F4 2,73 > 1,5 y F5.7 1,30 ≤ 1,5 | Suite 40 **8/8** (`review/f5.7-suites-installed.json`) |
| 2 | Equivalencia antes/después | 3 775/3 775 + Women's 68/68 (ambas comparaciones) | A/B 4/4 con md5 idéntico; la migración se comprobó a sí misma al instalarse |
| 3 | Suites F5 (10 + 20 + 30 + 40) | 119/119; sin F5.7, 117/119 | **119/119** |
| 4 | F4, D13 y permisos | F4 92, D13 12; ACL de la función (C.03) | F4 **92/92**, D13 **12/12**; ACL de la función (C.03) en la suite 40 |
| 5 | Regresiones acumuladas | F0 117, F1 30, F2 107, F3 74, EVAL 125 | F0 **117/117**, F1 **30/30**, F2 **107/107**, F3 **74/74**, EVAL **125/125** (`review/f5.7-regressions.json`); E2E alojada F4 **23/23** (cola «Hoy» con tarjetas F4, siete perfiles, revocación de Women's; `review/f5.7-e2e-f4-regression.json`) |
| 6 | Concurrencia | 23/23 (psql independientes con identidad JWT), más 4 × 10 HTTP sin errores en las 8 corridas | Sin concurrencia en revisión, por la regla de no estresar |
| 7 | E2E alojada | — | F5 **40/40** con 7 perfiles (`review/f5.7-e2e-review.json`, corrida `f5ead27f`): sustitución y omisión por dolor auditadas (T.1–T.6b), Disciplina parcial sin volver a preguntar (D.1–D.2), tarjetas en «Hoy» (Q.1), detalle correcto al revisar (Q.2), aplazar y descartar persistentes (Q.3), EN y móvil (L.1), 0 peticiones a producción (N0). Claro/oscuro: no aplica, F5.7 no cambia la interfaz |
| 8 | `npm run verify` | Correcto: lint, scripts de laboratorio y 175/175 unitarias | — |
| 9 | `git diff --check` | Correcto | — |
| 10 | Datos y residuos QA | 0 cuentas `f0-*` y `qa-f5http-*`; escala limpiada (recuentos iguales a los iniciales) | 0 cuentas `f0-f5stscale-*`, `f0-*`, `qa-f5http-*` y de las corridas E2E F5 y F4; 0 tablas temporales y 0 transacciones preparadas (`review/f5.7-residue.json`). Catálogo `f54` y historial 101 tras todas las pruebas |

Toda la evidencia corresponde al árbol de `2a7616a`; el commit de cierre solo añade documentos y evidencia. Las cuentas QA de las sondas y E2E se borraron en `finally`, y sus residuos se comprobaron.

### G. Migración y reversión

| | |
|---|---|
| Migración | `supabase/migrations/20261205040000_genesis_f5_triage_coverage_plan.sql`, generada por `scripts/lab/f5-build-coverage-migration.mjs` (`--check` correcto) |
| Reversión | `supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql`: reinstala el texto exacto de F4 (md5 `048bc665…`) |
| Tablas que toca | **Ninguna.** Solo redefine una función. Lee `athlete_programs`, `discipline_training_schedules`, `discipline_day_contexts`, `athlete_training_sessions`, `athletes_profile` y `daily_logs` |
| Preflight | Exige F5.2b. Se niega si ya está aplicada o si la cobertura no es exactamente la de F4 |
| Migraciones anteriores | F5, F5.1 y F5.2b sin editar |

**Ciclo en Docker** (`lab/f5.7-migration-cycle.json`, 18/18):
- **Escenario A, sin datos:**
  - aplicar, y comprobar que reaplicar se rechaza;
  - revertir con la huella **exacta** `f53`, y comprobar que revertir otra vez se rechaza;
  - comprobar que se rechazan la deriva de la cobertura y la falta de F5.2b;
  - reaplicar con la misma huella `f54`.

  Ningún paso cambia datos.
- **Escenario B, con datos:** sesión real por la RPC de Trainer Pro, con omisión por dolor.
  - Al revertir, sesiones, eventos de Disciplina y decisiones y eventos de la cola quedan intactos byte a byte, y la cola es la misma.
  - Con la reversión, las RPC de Trainer Pro y de Disciplina siguen escribiendo.
  - Al reinstalar, la cola es la misma.

**Instalación en revisión** (`scripts/lab/f5-staging-install.mjs`; nunca `apply_migration` del MCP):

| Paso | Resultado |
|---|---|
| Destino y línea base | Enlace a `tmavvpogmyhecocmhrtz`; `status` = `f53`, historial 100, última `20261205030000` |
| Texto | Blob de Git de `2a7616a`; sha256 `1b957441…` (igual en la copia de trabajo) |
| Ensayo (`apply f54`, revertido) | Huella idéntica a `f54` de Docker; 59 tablas previas comparadas, ninguna con filas ni contenido distintos |
| Aplicar (`--execute`) | Catálogo `f54` |
| Registrar (ensayo y `--execute`) | Historial 100 → **101**; 1 sentencia con el sha256 del blob |

**Reversión.** Orden obligatorio: **F5.7 primero**, después F5.2b, F5.2 y F5.1, como en la sección H. Las reversiones de F5.2b y F5.2 no tocan `coverage_days`. Si se revirtieran antes, la cobertura de F5.7 quedaría en su sitio, con la misma salida pero con una huella distinta de la esperada.

### H. Coste e impacto en escrituras

- **Coste: $0.** Sin servicios nuevos ni cambio de tamaño de servidor.
- **Escrituras: sin impacto.** No hay disparadores, tablas, índices ni columnas nuevas. Guardar una sesión, declarar en Disciplina o decidir una tarjeta ejecuta exactamente lo mismo que antes.
- **Memoria.** Cada conexión guarda el plan de una consulta, del orden de kB. PostgreSQL usa planes personalizados en las 5 primeras llamadas de la sesión y después uno genérico si no es más caro. La salida es la misma con ambos: suite C.08, 30 llamadas en una sesión, y la equivalencia.

### I. Limitaciones y publicación

**Limitaciones:**
1. **HTTP en revisión compuesto, no medido de extremo a extremo a escala.** Sería necesario confirmar 128 736 series y 5 960 mensajes, que disparan avisos y no se pueden borrar. Las dos partes son medidas reales: servidor a escala y sobrecoste HTTP autenticado. La cota conservadora (890,3 ms a 149 atletas) añade un viaje de ida y vuelta por la transferencia. El HTTP real de extremo a extremo a escala se midió en Docker.
2. **Plan genérico.** Tras 5 llamadas por conexión, PostgreSQL puede pasar al plan genérico, que en estos datos solo cambia el acceso a las sesiones (mismos búferes y misma salida). Con la distribución real de producción conviene medir sobre la copia restaurada (paso de publicación).
3. **Primera lectura de cada conexión**: 1 032,3–1 280,1 ms de servidor en revisión, dentro del criterio de muestra (< 2 s).
4. **Docker comparte la máquina virtual** con otros laboratorios; los valores absolutos varían entre corridas, por eso se alternan las versiones.
5. **Muestra de 8,5 s**: causa no determinada (sección E). En una instancia pequeña, cargas ajenas como la decodificación de Realtime pueden ralentizarlo todo de forma transitoria.
6. **Recuentos de tarjetas según la fecha.** La siembra es relativa al día de la medida: 729 abiertas hoy frente a 719 en F5.6. Las comparaciones entre versiones se hacen siempre en la misma transacción.
7. **Interfaz:** en el primer intento de la medida con F5.7, el inicio de sesión del navegador no llegó a `/coach` en 60 s, aunque el inicio de sesión por la API funcionaba. Se repitió sin cambios y fue correcto. F5.7 no cambia la interfaz, así que claro/oscuro «en lo modificado» no aplica.

**Publicación (preparada, no ejecutada):**
1. **Integración, con la aprobación de Diego:** avance rápido de `develop` a esta rama y etiqueta `f5-closed`. No se ha hecho push, PR ni merge.
2. **Producción**, con un plan propio:
   - migraciones F5.1 → F5.2 → F5.2b → **F5.7**, antes del paquete de interfaz;
   - preflight, respaldo, ensayo sobre una copia restaurada, huellas, registro verificado y comprobación de datos;
   - medir sobre la copia restaurada la duración de la autocomprobación de F5.7 (recorre todos los atletas y coaches) y la cola con el tamaño real del servidor.
3. **Cloudflare:** el paquete después de las migraciones. La activación de `VITE_TRAINER_PRO_V2_WRITE` es un paso aparte.

## A. Base real

| | |
|---|---|
| Base | `origin/main` = `bbcd99e` (PR #7, EVAL publicada) + 2 commits de documentación (`0a8267d`, `3e7af76`). EVAL no se volvió a aplicar ni a publicar |
| Rama | `feat/fase-5-trainerpro-fatigue` desde `3e7af76`; sin upstream |
| Revisión | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): antes historial **97** (incluye PUSH-ST `20261204170000`) y catálogo EVAL.5; ahora historial **100** y catálogo `f53` |
| Laboratorio | Docker `genesis-f5` (54520–54529), espejo exacto del esquema de revisión; queda con F5.1, F5.2 y F5.2b |
| Producción | Historial 91; no se consultó ni se modificó |

**Diferencias con los números históricos:** el historial de revisión era 97 (no 93) porque incluye D13, PUSH-ST y EVAL;
producción tiene 91 porque PUSH-ST no se publicó. El catálogo versionado `f5-catalog-1` tiene **101 entradas en 13 grupos**
(generadas desde `src/data/coachExerciseCatalog.js`).

## B. Contrato

### B.1 Escritura auditada (F5.1)
Se amplía el formato 2 de D4 con la revisión opcional `contract_revision: "f5-execution-1"`; no hay otra vía de escritura. Con
la revisión, el servidor exige motivo al sustituir y al omitir series (`EQUIPMENT_UNAVAILABLE`, `PAIN_OR_DISCOMFORT`, `FATIGUE`,
`TIME`, `COACH_INSTRUCTION`, `OTHER`), admite nota ≤ 200 normalizada y un ejercicio del catálogo (que debe existir y coincidir
por nombre; no puede ser el propio prescrito), y añade él mismo grupo, equipo, versión de catálogo, `recorded_by_role` y
`recorded_at` (el cliente no puede enviarlos). Sin la revisión, v1 y v2 se validan y guardan exactamente como D4. La
sustitución solo afecta a esa ejecución: no cambia la rutina aprobada ni sesiones anteriores. Las sesiones siguen siendo
inmutables; **no** se añadió corrección, edición ni borrado.

### B.2 Volumen ejecutado
Solo series `COMPLETED` con repeticiones ≥ 1 (formato 1: series presentes). Categorías por serie **RIR 0–4**, **RIR 5**,
**RIR > 5** y **RIR no registrado** (un RIR mayor no significa más esfuerzo; son categorías de presentación). Una serie cuenta
una vez, en el grupo principal guardado en la sesión (prescrito: instantánea; sustituto: grupo del catálogo guardado; sin
identificador: «Sin clasificar»). Sin músculos secundarios ni cargas inventadas. Clasificación versionada
`f5-muscle-groups-1`. Semana lunes–domingo por `local_date`.

### B.3 Referencias MV / MEV / MRV
Configurables por el coach Evolución o Élite asignado, por grupo, para un atleta o por defecto del coach (prevalece la del
atleta); enteras 0–100 y coherentes. Sin referencia: «Sin referencia configurada»; **sin valores predeterminados**. Solo
inserción con revisión esperada (CONFLICT), idempotencia por `request_id` (`REQUEST_REUSED`), autor y fecha del servidor;
quitar es una revisión vacía.

### B.4 e1RM, comparabilidad y tendencia
e1RM Epley `kg × (1 + reps/30)` con carga > 0, 2–10 repeticiones y RIR entero 0–2; LB → kg con 0,45359237; redondeo a 0,1 kg.
Valor representativo: la serie elegible de mayor e1RM (empate: menor número de serie). Identidad comparable: `catalog_id` o
nombre exacto + grupo de una única entrada del catálogo. No comparables: personalizados y heredados sin identificador,
sustitutos escritos a mano, equipo distinto, datos fuera del dominio. **Tendencia de rendimiento a la baja**: tres
apariciones comparables consecutivas A > B > C (orden por fecha local, instante y sesión, descendente); una sustitución
interrumpe la serie del prescrito. Nunca se presenta como diagnóstico.

### B.5 Contexto energético
Objetivo vigente (F1). Déficit planificado = mantenimiento estimado de la propuesta F2 de la versión vigente − kcal de esa
versión, solo si ambos son válidos. Consumo real: **desconocido** (no se infiere de comidas marcadas). `FAT_LOSS` activa una
salvaguarda conservadora que se muestra como tal, no como déficit comprobado. Nada cambia automáticamente; el coach decide. El
dolor se muestra sin diagnóstico.

### B.6 Disciplina y alertas
Disciplina (F3) ya fija el día con la sesión de Trainer Pro y no vuelve a preguntar «¿entrenaste?» (el servidor rechaza la
declaración manual). Tres categorías nuevas en la cola de F4, solo para el coach asignado y activo: `PERFORMANCE_TREND` y
`VOLUME_REFERENCE` (Evolución y Élite) y `PAIN_SIGNAL` (todos los planes; sin la nota del atleta en la tarjeta). Una tarjeta por
evidencia (sello = evidencia); aplazar, descartar, pedir información y reabrir como en F4; reasignación: el coach nuevo
empieza en limpio; atleta desactivado o programa no activo: sin tarjetas; una sesión nueva cambia el sello y reabre. Sin
push, correo ni mensajes automáticos.

### B.7 Pantallas
Historial es la fuente común (volumen, patrones, referencias, tendencias, no comparables, dolor, método, Excel y PDF de las
mismas filas); Entreno muestra el resumen de la semana, tendencias, dolor de 14 días, contexto energético y el editor de
referencias con «Ver detalle en Historial»; «Hoy» muestra las tres categorías con «Revisar». ES/EN, estados de carga, vacío y
error; sin respaldo en el navegador (sin F5.2 en el servidor: «no disponible en este servidor»).

## C. Migraciones

| Versión | Qué | Tablas que toca |
|---|---|---|
| `20261205010000_genesis_f5_training_execution_audit` (F5.1) | Contrato de ejecución auditado | Crea `private.training_exercise_catalog` (referencia, sin acceso de clientes); redefine la implementación privada de la RPC; lee sesiones sin modificarlas |
| `20261205020000_genesis_f5_training_insights` (F5.2) | Lectura F5, referencias y tarjetas | Crea `private.training_volume_references` (solo inserción, sin acceso de clientes); amplía la restricción de categorías de `private.triage_decisions` (ninguna fila cambia); amplía las cuatro funciones de la cola de F4 con las mismas firmas |
| `20261205030000_genesis_f5_training_insights_facts` (F5.2b) | Rendimiento: hechos derivados al registrar la sesión | Crea `private.training_exercise_facts` y `private.training_exercise_occurrences` (derivadas, RLS, sin acceso de clientes ni de `service_role`, cascada desde la sesión) y las rellena; añade dos disparadores por sentencia a `public.athlete_training_sessions` (INSERT deriva; UPDATE administrativo rehace); redefine `private.genesis_training_insight_rows` con misma firma, permisos y salida |
| `20261205040000_genesis_f5_triage_coverage_plan` (F5.7) | Rendimiento de «Hoy»: plan de la cobertura de Disciplina guardado en la sesión | **Ninguna.** Redefine `private.genesis_triage_coverage_days` en PL/pgSQL con la consulta de F4 byte a byte, misma firma, dueño, volatilidad, `security definer`, `search_path` y permisos; se comprueba a sí misma (salida idéntica) al instalarse |

Todas son aditivas, generadas por un constructor con `--check` a partir del texto exacto anterior, con preflight de la línea
base, aserciones internas (datos, permisos, salida idéntica en F5.2b) y reversión probada. **Nunca se editó una migración
instalada:** el rendimiento se corrigió con una migración nueva (F5.2b). La de F5.2 solo cambió su archivo de reversión (guarda
nueva que exige revertir antes F5.2b), y su ciclo se repitió (24/24).

## D. Evidencia de pruebas

Toda la evidencia está saneada, sin claves ni datos reales, en `docs/audits/f5-trainerpro/lab/` (Docker) y `docs/audits/f5-trainerpro/review/` (revisión). Ninguna expectativa se cambió para aceptar una regresión. Los fallos encontrados se corrigieron en el producto o en el arnés, y quedan descritos en `docs/F5_CHECKPOINT.md`.

### D.1 Docker (`genesis-f5`, espejo del esquema de revisión)

| Prueba | Resultado | Evidencia (`lab/`) |
|---|---|---|
| Suite 10 (contrato de ejecución) con F5.1 / sin F5.1 | 33/33 / 13/33 | `f5.1-suite-with-migration.json`, `f5.1-suite-without-migration.json` |
| Suites 10 + 20 con F5.2 / sin F5.2 | 91/91 / 41/91 | `f5.2-suites-with-migration.json`, `f5.2-suites-without-migration.json` |
| Suites 10 + 20 + 30 con F5.2b / sin F5.2b | 111/111 / 96/111 | `f5.2b-suites-with-migration.json`, `f5.2b-suites-without-migration.json` |
| Ciclos A/B de migración: F5.1 / F5.2 / F5.2b | 23/23 / 24/24 (repetido con la guarda nueva) / 22/22 | `f5.1-migration-cycle.json`, `f5.2-migration-cycle.json`, `f5.2b-migration-cycle.json` |
| Equivalencia de la optimización de F5.2 | Idéntica byte a byte (READ 13 573 filas, CARDS 538) | `f5.2-optimization-equivalence.json` |
| Equivalencia F5.2 frente a F5.2b (4 instantes, casos límite) | 656/656 salidas idénticas (157 atletas READ, 7 coaches CARDS; 57 752 filas) | `f5.2b-equivalence.json` |
| Regresiones F0 / F1 / F2 / F3 / F4 / EVAL / D13 | 117 / 30 / 107 / 74 / 92 / 125 / 12, iguales con y sin cada migración | `f5.2-regressions.json`, `f5.2b-regressions.json` |
| Concurrencia real (psql independientes con identidad JWT) | 23/23 | `f5.2b-concurrency.json` |
| Escala (105 y 149 atletas) | 13/13 | `f5.2b-scale.json` |
| E2E local en navegador | 40/40 | `f5.2b-e2e-local.json` |
| Unitarias y comprobaciones del cliente | `npm test` 175/175 (9 nuevas de F5), `verify-training-execution-audit` y `verify-trainer-pro-flag` OK, localización 1 299 mensajes, lint 0, build OK | commits `0cd4a21`, `81b7f9c` |

### D.2 Sin la migración, las suites fallan por la garantía ausente

- **Sin F5.1:** pasan las 13 comprobaciones de regresión (v1/D4, RLS, inmutabilidad). Fallan las 20 garantías F5, porque D4 rechaza la revisión del contrato con `PERFORMANCE_INVALID` y no existen ni el catálogo ni los parámetros.
- **Sin F5.2:** pasan F5.1 (33/33) y 8 comprobaciones que no dependen de F5.2. Fallan 50, por RPC, tabla o función inexistentes, por categorías desconocidas o porque la cola no tiene tarjetas F5.
- **Sin F5.2b:** las suites 10 y 20 pasan enteras, porque la lectura de F5.2 da la misma salida. En la suite 30 fallan 15 por la ausencia de hechos o de disparadores y pasan 5 de regresión.

### D.3 Ciclos de migración: escenarios A y B

- **A (sin datos F5)**, en cada migración:
  - aplicar, y comprobar que reaplicar se rechaza;
  - revertir con la huella **exacta** del estado anterior, y comprobar que revertir otra vez se rechaza;
  - comprobar que se rechazan las derivas de la línea base, la ausencia de la dependencia y la presencia de la migración siguiente;
  - reaplicar y obtener la misma huella.

  Ningún paso cambia datos.
- **B (con datos F5)**, en una transacción que se revierte:
  - Las sesiones se conservan byte a byte, también las auditadas, y los lectores de D4 las siguen leyendo.
  - F5.2 guarda referencias y decisiones en el archivo privado y las devuelve al reinstalar.
  - F5.2b retira lo derivado y lo vuelve a derivar, con la misma salida de la lectura y de la cola.
  - Sin F5.1, una sesión con la revisión F5 se rechaza de forma explícita.

### D.4 Revisión (`genesis-f5-review`)

| Prueba | Resultado | Evidencia (`review/`) |
|---|---|---|
| Suites F5 10 + 20 (con F5.1 + F5.2, catálogo `f52`) | 91/91 | `f5.5-suites-installed.json` |
| Suites F5 10 + 20 + 30 (con F5.2b, catálogo `f53`) | 111/111 | `f5.5-f53-suites-installed.json` |
| Regresiones SQL F0 / F1 / F2 / F3 / F4 / EVAL / D13 (`f52` y `f53`) | 117 / 30 / 107 / 74 / 92 / 125 / 12 en ambos estados | `f5.5-regressions.json`, `f5.5-f53-regressions.json` |
| E2E alojada F5 (`f52` / `f53`, con T.6b) | 39/39 / 40/40 | `f5.5-e2e-review.json`, `f5.5-f53-e2e-review.json` |
| Regresiones E2E alojadas con `f53` (una a una, nunca en paralelo) | F3 24/24, F4 23/23, EVAL 66/66, F1 32/32, F2 41/41, alta 27/27 = **213/213**; limpieza sin residuos en todas | `f5.5-f53-e2e-regressions.json` |
| Rendimiento alojado acotado | Sección F | `f5.5-f53-performance.json` |

En todas las E2E alojadas se cumplió:
- 0 peticiones a producción y 0 errores de página;
- cuentas `qa-*` y `f0-*` sintéticas, borradas en `finally`, con residuos comprobados (0).

### D.5 V2 solo en una candidata identificada, y prueba con la compuerta apagada

La E2E compila dos paquetes de esta rama:
1. La candidata «V2 encendida» (`VITE_TRAINER_PRO_V2_WRITE` solo en esa compilación), identificada por su commit y sin cambios locales en `src` (K0).
2. Un paquete sin compuerta.

Con el paquete sin compuerta:
- Trainer Pro no ofrece sustituir ni omitir y guarda en formato 1, sin revisión del contrato (T.9).
- La lectura del coach no depende de la compuerta (C.1).

Las banderas de producción no se tocaron.

### D.6 Siete perfiles

Estados: **APROBADO** = probado con resultado correcto; **NO APLICA** = el perfil no tiene esa capacidad (se comprueba que se rechaza, cuando procede); **NO PROBADO** = no se ejecutó.

| Perfil | Registrar ejecución | Lectura F5 (Entreno/Historial) | Referencias MV/MEV/MRV | Tarjetas F5 en «Hoy» | Disciplina |
|---|---|---|---|---|---|
| Super Admin | NO APLICA | APROBADO: lee (I.35, P.1) y entra a su panel (P.2) | NO APLICA: rechazado (I.50, P.1) | NO APLICA: sin cola (I.10) | NO APLICA |
| Coach Ignición | NO APLICA | APROBADO: solo lectura, sustituto a mano no comparable (C.2) | NO APLICA: `PLAN_REQUIRED` (I.48, P.1) | APROBADO: solo dolor (I.06); sin tendencia ni volumen (C.2) | NO APLICA |
| Coach Evolución | NO APLICA | APROBADO: lectura sin compuerta que cuenta la sesión v1 (C.1, I.05) | APROBADO: configura (I.34); editor ofrecido (C.1) | APROBADO: tendencia en libras convertidas y dolor (I.05) | NO APLICA |
| Coach Élite | NO APLICA | APROBADO (E.1–E.2, E.8, H.1–H.5, L.1) | APROBADO: guardar, incoherencia, UNCHANGED, CONFLICT entre sesiones, ámbito general y quitar (E.3–E.7, I.40–I.54) | APROBADO: una tarjeta por evidencia; «Revisar», descartar y aplazar persisten (Q.1–Q.3, I.01–I.15) | APROBADO: ve la sesión auditada (D.1) |
| Atleta Ignición | APROBADO: sustituto escrito a mano con motivo, no comparable (T.8) | NO APLICA: no lee el análisis del coach (I.37) | NO APLICA | NO APLICA | NO APLICA (Disciplina es Élite) |
| Atleta Evolución | APROBADO: paquete sin compuerta, formato 1 (T.9). Con V2: NO PROBADO en navegador (mismo contrato del servidor, probado con Élite e Ignición) | NO APLICA (I.37) | NO APLICA | NO APLICA | NO APLICA (Disciplina es Élite) |
| Atleta Élite | APROBADO: V2 con sustitución y omisión auditadas; sin motivo no se guarda nada; rutina aprobada intacta; hechos derivados (T.0–T.6b) | NO APLICA: `ACCESS_DENIED` (T.7) | NO APLICA | NO APLICA | APROBADO: parcial 7 de 8 sin volver a preguntar; declaración manual rechazada (D.1–D.2) |

Los identificadores son de `supabase/tests/f5/20_training_insights.sql` (I.*) y de `tools/review/f5-hosted-e2e.mjs` (el resto). Sus resultados están en las evidencias de D.4.

## E. Instalación y registro en revisión

Las instalaciones se hicieron con `scripts/lab/f5-staging-install.mjs` (`status | rehearse | apply <estado> [--execute] | register`), por la API de gestión del CLI enlazado a `tmavvpogmyhecocmhrtz`. Nunca se usó `apply_migration` del MCP ni SQL por PowerShell.

Comprobaciones antes de cada paso persistente:
- **Proyecto:** el enlace y el ref son los de revisión.
- **Texto de la migración:** es el blob de Git del commit, con su sha256.
- **Línea base:** huella exacta del estado previo probado en Docker; historial y última versión esperados, sin migraciones inesperadas.
- **Ensayo:** se ejecutó en una transacción revertida.
- **Datos:** instantánea por tabla antes y después.

| Paso | Resultado |
|---|---|
| Base | Historial **97** (última `20261204234500`, EVAL.5); catálogo EVAL.5 `213\|82\|41\|52\|220959a0…` |
| Ensayo F5.1 + F5.2 | Huellas `f51` y `f52` idénticas a Docker; 55 tablas previas sin cambios de filas ni contenido |
| Instalar y registrar `20261205010000` y `20261205020000` | Catálogo `f52`; historial 97 → **99**. De 57 tablas, 55 son idénticas; las 2 distintas son las nuevas (`training_exercise_catalog`, `training_volume_references`) |
| Aceptación con `f52` | Suites 91/91, regresiones iguales, E2E alojada 39/39. Rendimiento alojado no cumplido, por lo que se hizo F5.2b (sección F) |
| Estado previo a F5.2b | `status`: `f52`, historial 99, sin versiones posteriores inesperadas |
| Ensayo de F5.2b (apply sin `--execute`, transacción revertida) | Huella resultante idéntica a `f53` de Docker; instantánea de las 57 tablas previas sin cambios (la transacción termina con `F5_APPLY_DRY_RUN_OK`). Dentro de la transacción, la migración comprueba datos, permisos, relleno completo y **salida idéntica** de la lectura (todos los atletas con sesiones) y de las tarjetas (todos los coaches) |
| Instalar y registrar `20261205030000` | Catálogo **`f53`** = `221\|82\|44\|56\|a9c97a00…\|…\|b979a1f0…`; historial 99 → **100**; 1 sentencia registrada con el sha256 del blob |
| Estado final (`status`, 5 dic) | `f53`; versiones posteriores a EVAL.5: `20261205010000`, `20261205020000`, `20261205030000`; historial 100 |

**Tablas afectadas en revisión:**
- **Creadas:** `private.training_exercise_catalog`, `private.training_volume_references`, `private.training_exercise_facts` y `private.training_exercise_occurrences`. Los hechos se rellenaron con las 2 sesiones existentes, una de ellas sin detalle.
- **Disparadores nuevos:** dos en `public.athlete_training_sessions`, sin cambiar ninguna fila.
- **Restricción ampliada:** la de categorías de `private.triage_decisions`, sin cambiar ninguna fila.

Las cuentas QA anteriores no se tocaron. Las cuentas QA de F5 se borraron en `finally`, con residuo comprobado en 0.

## F. Rendimiento

**Criterio de la adenda:** con 105–149 atletas, la cola «Hoy» del coach (`genesis_coach_triage READ`, que incluye las tarjetas F5) tiene media < 1 s y ninguna muestra > 2 s.

**Conjunto de datos** (idéntico en Docker y revisión):
- un coach Élite con todos sus atletas en Trainer Pro detallado: 9 semanas × 4 sesiones × 6 ejercicios × 4 series;
- sustituciones con catálogo, omisiones por dolor y atletas en libras;
- 60 días de historial de F3, chat y propuestas;
- 13 referencias generales y 20 de atleta.

A 149 atletas son 5 364 sesiones y 128 736 series, con 719 tarjetas abiertas (F5: 49 de tendencia, 298 de volumen y 42 de dolor).

### F.1 Docker (`genesis-f5`, con F5.2b): cumplido

**Entorno:**
- Intel Core 7 150U, 12 hilos, 15,7 GiB, Windows 11, Docker 29.8.2 y PostgreSQL 17.6.
- La máquina virtual de Docker (7,6 GiB) la comparten otros cinco laboratorios.
- Medidas por HTTP real a PostgREST con la sesión del coach: 20 lecturas tras 3 de calentamiento.
- Frío = reinicio del contenedor de la base; 4 clientes × 10 peticiones; tiempo agotado a los 10 s.

| Atletas | Cola HTTP secuencial | Frío | 4 clientes × 10 | Lectura F5 de un atleta | Errores / tiempos agotados |
|---|---|---|---|---|---|
| 105 | p50 614 · p95 729 · máx 735 · media 630 ms | 790 ms | p50 1 213 · p95 1 396 · máx 1 436 ms | media 18 · máx 35 ms | 0 / 0 |
| 149 | p50 606 · p95 790 · máx 822 · media 625 ms | 637 ms | p50 1 140 · p95 1 296 · máx 1 314 ms | media 19 · máx 34 ms | 0 / 0 |

Antes de F5.2b, la media a 149 atletas era de 914 ms, cerca del límite. La concurrencia se informa, pero no forma parte del criterio.

### F.2 Revisión (`genesis-f5-review`): no cumplido, al límite

**Entorno:**
- PostgreSQL 17.12, JIT apagado, `shared_buffers` 224 MB, `effective_cache_size` 384 MB, `max_connections` 60 y 2 trabajadores paralelos. Son parámetros de una instancia pequeña; el tamaño exacto no se puede consultar por SQL.
- Una suma fija de 3 millones de enteros tarda 615–774 ms en revisión y 292–433 ms en Docker.

**Método:**
- Una transacción que siempre se revierte por cada llamada a la API de gestión, con un límite de unos 100 s por llamada.
- Siembra `f0-f5stscale-*` / `f0-f5prof-*` y tiempo de servidor con la sesión `authenticated` real del coach: 10 medidas tras 2 de calentamiento, más la primera llamada.
- El viaje de red se mide aparte con una petición mínima (401) y su p95 se suma.
- No hay frío ni concurrencia: una transacción usa una sola conexión.
- En cada corrida se comprobó residuo 0 y catálogo `f53` sin cambios.

**Estadísticas del planificador.** Los datos sembrados dentro de la transacción no tienen estadísticas: el planificador usa las del proyecto, que tiene 2 sesiones y 8 hechos. Por eso se mide de dos maneras:
- Con `ANALYZE` de las tablas sembradas tras la siembra (`F5_STAGING_ANALYZE=all`). Es la condición realista: con datos reales actúa el autoanalyze, y la migración F5.2b analiza tras el relleno. De las sesiones solo se analizan las columnas que no son jsonb, porque analizar el jsonb tarda unos 80 s en este servidor.
- Sin `ANALYZE`, como cota pesimista.

| Medida (revisión, F5.2b) | 105 atletas | 149 atletas |
|---|---|---|
| **Estadísticas realistas:** cola, servidor | media **879** · p95 888 · máx 888 ms; primera 1 062 ms | media **973** · p95 982 · máx 982 ms; primera 1 231 ms |
| **Estadísticas realistas:** con el p95 de red (121 / 119 ms) | media **1 000,3 ms** ✗ · máx 1 183 ms ✓ | media **1 092 ms** ✗ · máx 1 350 ms ✓ |
| Estadísticas realistas: recorrido completo de la cola (29 páginas) | — | p50 978 · p95 1 047 · máx 1 105 · media 985 ms; 0 errores |
| Estadísticas realistas: lectura F5 de un atleta | media 12 ms | media 11 ms |
| Estadísticas obsoletas (cota pesimista): cola | media 1 262 · máx 1 276 ms; primera 3 476 ms | media 1 737 · máx 1 809 ms; primera 4 299 ms |
| Estadísticas obsoletas: recorrido completo de la cola | — | p50 1 785 · p95 5 397 · máx 5 621 ms |
| Antes de F5.2b (F5.1 + F5.2, estadísticas obsoletas) | media 1 557 · máx 1 588 ms; primera 2 230 ms | media 2 214 · máx 2 448 ms; primera 2 150 ms |

**Desglose a 149 atletas.** Perfil en la misma transacción: 5 medidas tras 1 de calentamiento. Para la fila de F4 sola se revierten F5.2b y F5.2 dentro de la transacción.

| Fase | Estadísticas realistas: cola · tarjetas F5 | Estadísticas obsoletas: cola · tarjetas F5 |
|---|---|---|
| F5.2b (hechos) | 1 003 · 214 ms | 1 881 · 772 ms |
| F5.2 (sin hechos) | — | 2 268 · 1 459 ms |
| **F4 sola** | **776 ms** (330 abiertas) | 890 ms |

### F.3 Bloqueo exacto

En revisión, la cola «Hoy» a 149 atletas, con F5.2b y estadísticas realistas, cuesta **973 ms de servidor**:
- **F4 sola: 776 ms.** Es la cobertura de Disciplina por atleta Élite y el resto de colas de F4, y no se modifica en F5.
- **F5: unos 200 ms** (cálculo de tarjetas 214 ms).

Con el viaje de red, la media es **1 092 ms a 149** y **1 000,3 ms a 105**, así que el criterio estricto de media < 1 s **no se cumple en revisión**. Ninguna muestra supera 2 s.

En Docker se cumple con margen. La diferencia es de servidor: la CPU de revisión es unas 2 veces más lenta en esta prueba y la instancia es pequeña.

F5.2b redujo la parte de F5 de unos 1,1 s a unos 0,2 s sin cambiar ninguna salida (equivalencia 656/656). Con el presupuesto que deja F4 en ese servidor, F5 no tiene margen suficiente por sí sola.

**Opciones (decide Diego):**
> **F5.7:** resuelto sin aceptar el límite ni ampliar el servidor. Se optimizó la cobertura de Disciplina sin cambiar su salida (sección «F5.7 · Cierre de rendimiento de «Hoy»»). Las opciones siguientes se conservan como estaban.

1. **Aceptar el límite** con estas cifras. Antes de publicar, medir sobre una copia restaurada de producción en su tamaño real de servidor.
2. **Optimizar la cola de F4** (cobertura de Disciplina) en un lote propio. Está fuera de F5 y no se tocó.
3. **Medir otro tamaño de servidor** para revisión y producción.

**Hechos anotados durante la medida:**
- Una corrida del perfil a las 04:12 UTC, justo después de tres medidas pesadas seguidas, dio una cola media de 8 521 ms (máx. 19 065). No se reprodujo: en las mismas condiciones, a las 04:43, dio 1 881 ms. La causa no es verificable a posteriori; la más probable es contención, por el autovacuum de las filas revertidas en una instancia pequeña. Se conserva en la evidencia. **Corrección F5.7:** los registros no muestran ningún mensaje de autovacuum en esa ventana, así que esa hipótesis se retira. La causa queda **no determinada** (F5.7, sección E, y `review/f5.7-anomaly-investigation.json`).
- Un intento con `ANALYZE` del jsonb de las sesiones superó el límite de la API (error 524 a los 129,9 s). La transacción se revirtió en el servidor: 0 residuos y catálogo `f53`. El autovacuum restauró a las 04:16 UTC el `reltuples` que `ANALYZE` escribe en el sitio.

Evidencia: `docs/audits/f5-trainerpro/review/f5.5-f53-performance.json` (entorno, método, las tres corridas de aceptación con y sin estadísticas, los perfiles, la anomalía y el intento fallido) y `docs/audits/f5-trainerpro/lab/f5.2b-scale.json`.

## G. Limitaciones

1. **Rendimiento de la cola en revisión** (sección F): media 973 ms de servidor y 1 092 ms con red a 149 atletas, de los que
   F4 sola son 776 ms. Era el bloqueo exacto. **Resuelto en F5.7:** 705,4 ms de servidor y 805 ms con HTTP (cota 890,3);
   limitaciones propias de F5.7 en su sección I.
2. **Generación personalizada de la rutina inicial:** fuera de F5 (estado: `generateWeeklyRoutine` genera una plantilla por
   entorno y plan que el coach edita). Registrada aparte en el mapa.
3. **SFR:** no existe dato de relación estímulo/fatiga en el código ni en la base; F5 no inventa valoraciones. Decisión
   pendiente: fuente (referencia del coach por ejercicio o valoración del atleta).
4. **Sin músculos secundarios:** el catálogo no los tiene; el volumen cuenta solo el grupo principal.
5. **Consumo real desconocido:** el contexto energético usa el déficit planificado (F2) y nunca infiere kcal de comidas.
6. **Sesiones inmutables:** sin corrección, edición ni borrado (fuera de alcance por la adenda). Las excepciones y
   reprogramaciones de calendario siguen pendientes (F6).
7. **Cambio de reglas o de catálogo:** las filas derivadas de F5.2b guardan la versión con la que se derivaron y la lectura
   filtra por ella; una versión nueva exigirá una migración que vuelva a derivar.
8. **Navegadores:** E2E en Chromium (escritorio y móvil emulado); sin Safari ni dispositivos físicos.
9. **Medidas de laboratorio:** la máquina comparte la VM de Docker con otros cinco laboratorios; los valores absolutos varían
   entre corridas (se comparan fases dentro de una misma corrida). La revisión no permite medidas en frío ni concurrencia
   real (una transacción = una conexión); allí se mide tiempo de servidor más un viaje de red de referencia, con datos
   sembrados en una transacción revertida (sin datos confirmados: estadísticas con `ANALYZE` en la transacción).

## H. Reversión y publicación futura

**Reversión en revisión** (orden inverso obligatorio; primero la interfaz):

| Paso | Acción |
|---|---|
| Interfaz | No integrar la rama, o `git revert` del merge |
| F5.7 (primero entre las migraciones) | `supabase/rollbacks/20261205040000_genesis_f5_triage_coverage_plan.revert.sql` (reinstala la cobertura de F4 exacta; ninguna tabla) y su fila del historial |
| F5.2b | `supabase/rollbacks/20261205030000_genesis_f5_training_insights_facts.revert.sql` y borrar su fila del historial |
| F5.2 | `supabase/rollbacks/20261205020000_genesis_f5_training_insights.revert.sql` (se niega mientras F5.2b exista) y su fila |
| F5.1 | `supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql` (se niega mientras F5.2 exista) y su fila |

- **Escenario A (sin datos F5):** huellas exactas del estado anterior en cada paso (ciclos C.5 de F5.2b, C.4 de F5.2 y de F5.1).
- **Escenario B (con datos):** las sesiones se conservan byte a byte (también las auditadas, que los lectores de D4 siguen
  leyendo); las referencias del coach y las decisiones F5 de la cola se guardan en el archivo privado documentado
  `private.f5_insights_archive` (sin acceso de clientes) y vuelven al reinstalar; los hechos de F5.2b se retiran porque son
  derivados y se vuelven a derivar al reinstalar. No se borra ninguna sesión ni fila de auditoría.
- Tras una reversión de F5.1, una sesión nueva con la revisión F5 se rechaza de forma explícita (el cliente nuevo no se
  degrada en silencio).

**Publicación en producción** (plan escrito en F5.7; autorizada y ejecutada en F5.8, ver esa sección):
1. **Orden:** migraciones F5.1 → F5.2 → F5.2b → F5.7 **antes** del paquete de interfaz (Entreno e Historial no tienen respaldo en el
   navegador y mostrarían «no disponible en este servidor»).
2. Plan como en fases anteriores: preflight, respaldo, ensayo sobre copia restaurada, huellas, registro verificado y
   comprobación de datos. F5.2b rellena los hechos de todas las sesiones existentes y compara la salida de la lectura para
   todos los atletas y coaches dentro de su transacción: medir antes su duración sobre la copia restaurada de producción.
3. La activación de `VITE_TRAINER_PRO_V2_WRITE` en producción es un paso explícito del plan, separado de la publicación;
   hasta entonces Trainer Pro sigue en formato 1 y las sustituciones y omisiones auditadas no se pueden registrar.
4. ~~Resolver antes el bloqueo de rendimiento~~ Resuelto en F5.7. Sigue pendiente medir la cola y la autocomprobación de F5.7
   sobre la copia restaurada de producción con su tamaño real.

## I. Commits y próximo paso local

Rama `feat/fase-5-trainerpro-fatigue` (local, sin upstream ni push), desde `3e7af76`:

| Commit | Bloque |
|---|---|
| `eb0cbc6` | F5.0 · base, inventario, contrato y laboratorio Docker |
| `5c7e281` | F5.1 · contrato de ejecución auditado (migración 1) |
| `eaa4263` | F5.2 · volumen, tendencias, referencias, contexto energético y tarjetas (migración 2) |
| `0cd4a21`, `81b7f9c` | F5.3 · interfaz |
| `29ca925` | F5.4 · pruebas |
| `5468a92` | F5.5 (primera parte) y F5.2b (migración 3, en Docker) |
| `32325bc` | F5.6 · F5.2b en revisión, aceptación alojada, regresiones E2E, rendimiento, este informe, checkpoint, mapa y continuidad |
| `2a7616a` | F5.7 · causa del rendimiento de «Hoy» y migración 4 (cobertura en PL/pgSQL), validada en Docker |
| commit de cierre F5.7 | F5.7 en revisión (instalada y registrada, historial 101), aceptación, evidencia, este informe, checkpoint, mapa y continuidad |

**Actualizados:**
- `docs/F5_CHECKPOINT.md`;
- `docs/GENESIS_MASTER_ROADMAP_2026_11.md` (sección «Lote de actualización F5»);
- `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md`.

**Lo que no se hizo, por la adenda:**
- integrar en `develop`, abrir PR o publicar;
- tocar producción o sus banderas;
- empezar F6.

> **F5.8.** Diego revisó el cierre, avanzó `develop` y creó `f5-closed` (`5502d15`). La publicación está en la sección «F5.8».

**Próximo paso (actualizado en F5.7):** F5 está cerrada en revisión y NO publicada. Falta la revisión final de Diego. Con su aprobación:
1. Avance rápido de `develop` y etiqueta `f5-closed`.
2. Plan de publicación propio: migraciones antes que el paquete y medida sobre la copia restaurada de producción.

El laboratorio `genesis-f5` y la revisión quedan con F5.1, F5.2, F5.2b y F5.7 (`f54`). Para revertirlas, en orden inverso (F5.7 primero), ver la sección H.

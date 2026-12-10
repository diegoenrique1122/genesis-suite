# Reporte de cierre · F6 del lote de actualización: Women's «Mi ruta», ciclo de vida de la evidencia, permisos, preferencias y métricas del piloto

Fecha: 6 de diciembre de 2026 (UTC) · Rama `feat/fase-6-womens-storage-pilot` (local, sin upstream ni push) · copia `C:\Users\diego\genesis-f6`

> **Numeración.** Esta F6 es la del lote de actualización de diciembre de 2026 (encargo «PROMPT MAESTRO · INTEGRACIÓN Y CIERRE
> DE F6»). En el mapa histórico corresponde a **F6.1–F6.5** («Disciplina y evidencia») y, por decisión del encargo, también a
> **F7.1–F7.4** (Women's Performance), **F9** (preferencias de correo, sin envío) y **F10** (métricas del piloto).
> Contrato e inventario: `docs/F6_CHECKPOINT.md`.

## Estado: INSTALADO EN REVISIÓN · ACEPTACIÓN ALOJADA CORRECTA · FALTA LA ACEPTACIÓN REAL DE DIEGO

Con la aprobación de Diego (6 dic 2026, limitada a revisión), F6 quedó **instalada en `genesis-f5-review`
(`tmavvpogmyhecocmhrtz`)** siguiendo A.4, sin discrepancias (A.7):
- historial 101 → **104**, con las tres migraciones registradas con su sha256;
- catálogo `f63`, idéntico al probado en Docker tras cada paso;
- las 60 tablas previas conservan sus datos (60/60 idénticas tras instalar y tras la aceptación);
- `genesis-meal-evidence-retention` desplegada con el código del lote (sha256 3/3), en simulación por defecto, `EXECUTE`
  bloqueado y **sin cron**.

La aceptación alojada automática (B.8) es correcta y los datos QA están limpios. **El cierre en revisión requiere todavía la
aceptación real de Diego allí.** Producción no se consultó ni se modificó. Activar una purga programada sigue siendo otra decisión
(A.5). Integración en `develop` o `main` y publicación: otro encargo.

| | Qué |
|---|---|
| **Implementado** | Tres migraciones con reversión (F6.1 ciclo de vida de la evidencia de comidas, F6.2 Women's «Mi ruta», F6.3 marca blanca, preferencias de correo y métricas), función interna `genesis-meal-evidence-retention` sin cron, interfaz ES/EN, herramientas de laboratorio y de instalación |
| **Validado en Docker** (`genesis-f6`, espejo del catálogo de revisión) | Suites F6 93/93 (incluida la regresión de push 10/10); ciclo de migraciones 29/29; ensayo combinado aplicar y revertir correcto; retención de extremo a extremo 13/13; E2E de interfaz 166/166; «Hoy» por HTTP 19/19; regresiones F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, D13 12, EVAL 125 y alta 13; `npm run verify` (unitarias 203/203) |
| **Ensayado en revisión** (transacciones revertidas) | Ensayo combinado: huellas `f54 → f61 → f62 → f63 → f54` idénticas a Docker, 60 tablas previas sin cambios, push y cron iguales. Suites F6 93/93 y regresiones con las tres migraciones antepuestas: F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, D13 12, EVAL 125 |
| **Instalado en revisión** | Tres migraciones (historial 104, catálogo `f63`) y la función de retención v1 (sin cron, ejecución real desactivada). Aceptación alojada: suites F6 93/93, las ocho regresiones en verde, función 16/16 e interfaz 167/167; datos QA limpios (A.7, B.8) |
| **No publicado** | Sin push, PR, merge ni integración en `develop` o `main`. Banderas de producción intactas (V2 e invitaciones apagadas) |
| **Limitaciones** | Sección F |

## Criterios del encargo

| Criterio | Estado | Evidencia |
|---|---|---|
| §0 Base desde `origin/main`, copia aparte, `277d629` conservado, presupuesto $0, capacidades verificadas | **Cumplido** | Checkpoint «Base y entornos»; `277d629` incorporado por el merge `6ec075a`; revisión con `pg_cron`, `pg_net`, Edge y Storage existentes; clave secreta `default` (`sb_secret_…`) presente, verificada sin imprimir valores (C.4) |
| §1 Inventario y contrato; evidencia ausente o vencida ≠ incumplir; excepciones de calendario documentadas | **Cumplido** | Checkpoint «Inventario integrado» y «Contrato»; suite 10 (el archivo nunca cambia estado, versión, macros, adherencia ni notas); calendario en «Decisiones pendientes» |
| §2 «Mi ruta» con versiones vigentes, «sin informar», sin ciclo; «Seguir el plan» sin escritura; «Pedir adaptación» deduplicada por la cola F4; registro, solicitud y permiso separados; revocación en la siguiente consulta; Super Admin sin diario; sin cambios automáticos ni inferencias; guarda clínica | **Cumplido en Docker y en revisión (revertido)** | Suite 20 (W.*); E2E A*.R (permiso, solicitud, guarda sí/desconocido) y C*.W (tarjeta y triaje) |
| §3 Matriz de siete perfiles para Disciplina, fotos y marca blanca; alta, progreso y comidas separadas; `instagram_handle`, `communication_mode`, insignias; marca blanca solo Élite | **Cumplido** | Suite 30 P.01–P.10 (sección B.3) |
| §4 Perfiles 800–1080 / 1280–1600 px evaluados | **Cumplido (evaluación); decisión pendiente** | Sección D |
| §4 Comidas 72 h / 24 h tras la revisión Élite; alta y progreso fuera; ZIP opcional verificado que no autoriza borrar; contraste con las 48 h del mapa | **Cumplido** | Suite 10; E2E C*.Z (ZIP verificado y abierto con Python `zipfile`); checkpoint F6.1 |
| §4 Trabajo programado desactivado; metadatos versionados; simulación primero; función interna con autoridad de servidor, lotes acotados, idempotente, borrado por la API de Storage | **Cumplido** | Sin cron (comprobado en el ensayo de revisión: 0 trabajos de retención); política `execute_enabled = false`; E2E de retención X.01–X.13 |
| §4 Estados ES/EN «Evidencia revisada y archivada» / «Foto vencida y archivada», sin imágenes rotas | **Cumplido** | E2E A*.D (estados y 0 imágenes rotas; ninguna URL firmada pedida para rutas archivadas) |
| §4 Borrado real solo de objetos sintéticos; reversión que desactiva el trabajo y revierte código y SQL; recuperación solo desde respaldo verificado con el binario | **Cumplido** | `EXECUTE_SYNTHETIC` solo `@example.test`; reversiones probadas (ciclo 29/29 y ensayo en revisión); sección A.6 |
| §5 Correo: tres categorías, promocionales expresas y desmarcadas, idioma, versión, origen, fecha y revocación; ES/EN en alta y Ajustes; baja simple; B2B/B2B2C; sin envío | **Cumplido** | Suite 30 P.11–P.16; E2E R* (casillas desmarcadas) y A*/C* (panel de correo, baja) |
| §5 Métricas del piloto: tiempo transcurrido frente a activo sin afirmar ahorro; ediciones; tasa de acción (no precisión); Disciplina apertura → guardado y errores de permiso; uso de base y Storage con fecha y denominador, observado frente a proyección; vista y exportación para Super Admin; «Sin datos»; fuera del camino crítico de «Hoy» | **Cumplido** | Suite 30 P.17–P.24; E2E S* (panel y CSV); evento `TRIAGE_VIEW` sin esperar respuesta (≈15 ms, informativo) |
| §6 Migraciones aplicar/revertir/reaplicar | **Cumplido** | Ciclo 29/29 (Docker); ensayo combinado (Docker y revisión) |
| §6 Regresiones F0–F5, D13, push y EVAL | **Cumplido** | Sección B.2 |
| §6 Navegador móvil y escritorio, ES/EN, claro/oscuro, contraste AA | **Cumplido en Docker y en revisión** | E2E 166/166 en Docker (B.5) y 167/167 contra revisión con F6 instalada (B.8) |
| §6 «Hoy» por HTTP a 105/149 atletas: media < 1 s, ninguna muestra > 2 s, 0 errores | **Cumplido en Docker** | Sección B.6 |
| §6 `npm run verify`, `git diff --check`, limpieza solo de datos QA de F6 | **Cumplido** | Sección B.1; todas las herramientas verifican la limpieza (sin residuos) |
| §6 Ensayo en Docker y en transacción revertida en revisión; lote único para aprobar | **Cumplido** | Sección A |
| §6 Instalación en revisión y aceptación alojada | **Cumplido** (aprobación de Diego, solo revisión) | Secciones A.7 y B.8 |
| §6 Aceptación real del candidato en revisión | **Pendiente: la confirma Diego** | Checkpoint, «Cómo retomar» |

## A. Lote único para aprobar la instalación persistente en revisión

Todo se aplica en `tmavvpogmyhecocmhrtz` (`genesis-f5-review`) desde `C:\Users\diego\genesis-f6`, con el CLI enlazado allí y
`GENESIS_LAB=genesis-f6`. Los textos salen de los blobs de Git del commit actual, nunca de la copia de trabajo. Cada paso se
niega si el catálogo no es exactamente el estado previo probado.

### A.1 Migraciones (en este orden)

| # | Versión | Nombre | sha256 del texto (blob LF) | Estado antes → después |
|---|---|---|---|---|
| 1 | `20261206010000` | `genesis_f6_meal_evidence_lifecycle` | `d5dc13a9e40204c213a42111587a3b6d237e4c701430f79b484f0ca905e57497` | `f54` → `f61` |
| 2 | `20261206020000` | `genesis_f6_womens_route` | `3e6457cb5e0e2eac62f0fe869abd946b5017feffe135311d53547f8e3bc66fa4` | `f61` → `f62` |
| 3 | `20261206030000` | `genesis_f6_preferences_metrics` | `26a2dc4c65cbd1562af8fe718510a544822514a5b9367e0f7584b7493ea8d8ff` | `f62` → `f63` |

Huellas (`scripts/lab/f3-fingerprint.sql`), medidas en Docker y comprobadas dentro del ensayo de revisión:
- `f54` = `221|82|44|56|3ef67ee0aaeda80fcdc506d28592e88a|e0995e2c01eea2db2a1e02e48b615382|9529dbab208814e3e9ce94515dc55f65|7f9fb3ee301cab6d042932913af64371|dc2343178a931a5e0a17348d1e674cf3|b979a1f0c7a5cab65ba979e8b86c18e2` (revisión hoy)
- `f61` = `227|82|44|59|1bd4a47e6315dc504720076d4064dd30|e0995e2c01eea2db2a1e02e48b615382|a7784cf4df7915b46b69116dcfb82bf1|7f9fb3ee301cab6d042932913af64371|18280ed976f8724f9caec0ade9e70988|eb339ce637d3ceb20fd7c7c44c749cb0`
- `f62` = `234|82|45|61|1aef626a2d46068523040f18fb9dfb0d|e0995e2c01eea2db2a1e02e48b615382|ade2b03c55b367fc0d185a068e2f6882|7f9fb3ee301cab6d042932913af64371|4652031fe731fa69053b2ff7d6313d87|1a1cbf277aa18cde80c23207f75f51a6`
- `f63` = `238|82|46|65|756226c219e0169383eeb7d3a06c3303|e0995e2c01eea2db2a1e02e48b615382|91a8e3e7357a22d1b557367529bf91df|7f9fb3ee301cab6d042932913af64371|4b813fd633d94b02224e5921d0bd1b28|623d8716b783ae6fdf7e20c408476d70`

Reversiones (`supabase/rollbacks/`), sha256 del blob:
- F6.3 `55c1ac7c89f8ae9192e70bb2d208b2d775b6da54613541e25e3fa733e58fa330`
- F6.2 `bcfbd6a2222705a3eeccba5ab9b195341fd742854ae4a7e25ec080a6609e9794`
- F6.1 `92c5123c30940957c13ed411adf7fd477d92c4b28255f45560b5b19c8917916a`

### A.2 Función Edge `genesis-meal-evidence-retention`

| Archivo | sha256 |
|---|---|
| `supabase/functions/genesis-meal-evidence-retention/index.ts` | `eb50331f12bedab373c3c8a9911d2c43d9778b56a1e31a1dea4e118dc0931389` |
| `supabase/functions/genesis-meal-evidence-retention/retention.js` | `916082894decd70c21a3482e7be149c126e1b60455015e87472ac4c59b63b61d` |
| `supabase/functions/genesis-meal-evidence-retention/deno.json` | `f88b21c913a5ec12f845f719aba2d840f3ae3db92cf4d952195cba83e44b2bbb` |

- **Autenticación:** `withSupabase({ auth: "secret" })` de `@supabase/server@1.4.1`, con `verify_jwt = false` (así lo pide la
  plataforma para las claves `sb_secret_…`). Solo acepta una clave secreta en la cabecera `apikey`. Sin clave, con la anónima o
  con la publicable responde 401.
- **Requisitos verificados en revisión:** `SUPABASE_SECRET_KEYS` lo provee la plataforma y el proyecto tiene la clave secreta
  `default`. La función no necesita ningún secreto propio.
- **Despliegue:** `npx --no-install supabase functions deploy genesis-meal-evidence-retention --project-ref tmavvpogmyhecocmhrtz --no-verify-jwt --use-api`.
  Después, `function-status` debe mostrar `verify_jwt false` y 3 funciones, y los archivos desplegados se comparan con los
  sha256 de arriba.
- **Modos:** `DRY_RUN` por defecto (solo recuentos). `EXECUTE` responde 409 `RETENTION_EXECUTION_DISABLED` mientras la política
  tenga `execute_enabled = false`. `EXECUTE_SYNTHETIC` solo reclama objetos de cuentas `@example.test`. Lotes de 1 a 50.
  Nunca devuelve rutas, claves ni datos de atletas.

### A.3 Impacto

- **Catálogo:** +9 tablas en `private` (56 → 65), +17 funciones (221 → 238), +2 disparadores (44 → 46), 82 políticas sin cambio.
  Se añaden 2 columnas a `private.womens_performance_shares` (`client_request_id`, `professional_review`) y se sustituyen 4
  funciones: `genesis_guard_coach_white_label` (añade `instagram_handle`), `genesis_womens_performance_read`, `_reply` y
  `_share`. Ninguna de las cuatro enviaba notificaciones antes.
- **Datos (ensayo en revisión):** las 60 tablas previas (`public`, `private`, `auth.users`, `auth.identities`, `storage.objects`
  y `storage.buckets`) quedan idénticas, comparadas con sus columnas anteriores. Las tablas nuevas quedan vacías salvo 1 fila de
  política. En revisión no hay solicitudes de Women's activas, así que el relleno de permisos crea 0 filas.
- **Política instalada:** `f6-docker-72h-24h` (72 h desde la recepción / 24 h tras la revisión Élite), con la ejecución real
  desactivada. El nombre indica que es la política provisional ensayada en Docker; la cifra definitiva es una decisión pendiente.
- **Storage:** sin cambios. Nada se borra al instalar.
- **Push:** objetos (funciones, permisos, disparadores, columnas, políticas) idénticos antes y después, y suite de regresión
  10/10 con F6.
- **Cron:** el único trabajo existente (`genesis-push-delivery-every-minute`, de PUSH-ST) queda igual. F6 no crea ningún trabajo.
- **Historial:** 101 → 104.
- **Funciones Edge:** 2 → 3. Invocaciones programadas: 0.
- **Coste:** $0 adicional.
- **Fuera de alcance:** producción, `main`, `develop`, V2 e invitaciones no se tocan.

### A.4 Procedimiento tras la aprobación

1. `node scripts/lab/f6-staging-install.mjs status` → `f54`, historial 101, 0 trabajos de retención.
2. `… rehearse` → «RESULTADO: correcto», justo antes de instalar.
3. Para cada migración, en orden (`f61`, `f62`, `f63`):
   - `… apply <id>` (ensayo revertido) y después `… apply <id> --execute`; la huella debe ser exactamente la del estado siguiente;
   - `… register <id>` (ensayo) y después `… register <id> --execute`; queda una fila con el sha256 del blob.
4. Desplegar la función (A.2), `… function-status` y comparar los sha256 desplegados.
5. **Aceptación alojada (cierre en revisión):**
   - `node scripts/lab/f0-sql.mjs --target staging --suite-dir supabase/tests/f6`, ya sin anteponer migraciones (esperado 93/93);
   - las mismas regresiones de la sección B.2;
   - función: 401 sin clave o con clave anónima o publicable, 405 con GET, `DRY_RUN` 200 sin borrados, `EXECUTE` 409, y
     `EXECUTE_SYNTHETIC` solo sobre objetos sintéticos subidos para la prueba (y limpiados después);
   - la interfaz contra revisión con cuentas sintéticas: «Mi ruta», estados archivados, revisión de evidencia, ZIP, correo y
     métricas.

   La aceptación real la confirma Diego.

### A.5 Tareas desactivadas (y lo que esta aprobación NO incluye)

- No se crea ningún trabajo de cron ni ninguna invocación programada.
- `execute_enabled = false`. La función no puede borrar fotos reales: `EXECUTE` responde 409.
- **Activar una purga programada es otra decisión:** requiere fijar la política definitiva (72 h / 24 h frente a las 48 h del
  mapa) y una aprobación aparte.

### A.6 Reversión

1. Retirar la función: `npx --no-install supabase functions delete genesis-meal-evidence-retention --project-ref tmavvpogmyhecocmhrtz`.
   Sin cron no hay trabajo que parar.
2. Revertir en orden inverso: `… revert f63 --execute`, `… revert f62 --execute` y `… revert f61 --execute` (cada uno con
   ensayo previo sin `--execute`). Cada reversión retira su fila del historial en la misma transacción. El catálogo vuelve a
   `f62`, `f61` y `f54`.
   - Si ya hay datos de F6, las tablas se conservan como `private.f6_archive_*`, sin acceso de clientes. Reaplicar las recupera
     byte a byte (ciclo, escenario B).
3. Código: la rama no está integrada; no hay nada que revertir en `main` ni en `develop`.

Las reversiones están probadas en el ciclo Docker 29/29 y dentro del ensayo de revisión: `f63 → f54` idéntico, 60 tablas sin
cambios.

**Una foto ya borrada no vuelve con ninguna reversión.** Solo se recupera desde un respaldo verificado que incluya el binario de
Storage. El respaldo de la base de datos no lo incluye, y el ZIP de progreso no cubre las comidas.

### A.7 Resultado de la instalación (aprobada por Diego el 6 dic 2026, solo revisión)

Aprobación: instalar el candidato en `genesis-f5-review` siguiendo A.4, con la función en simulación por defecto y el cron
desactivado; prueba de borrado solo con fotos sintéticas creadas para cada corrida. Se siguió A.4 sin discrepancias:

| Paso | Resultado |
|---|---|
| `status` previo | `f54`, historial 101, cron `1:5b103bf5…` (solo PUSH-ST), 0 trabajos de retención, push `20e45bfc…` |
| Instantánea previa (`snapshot save` / `compare`) | 60 tablas previas (recuentos y md5 con sus columnas); comparación antes de instalar 60/60 idénticas |
| `rehearse` justo antes | «RESULTADO: correcto» (huellas `f54 → f61 → f62 → f63 → f54` idénticas a Docker) |
| `f61` (`20261206010000`) | ensayo idéntico a `f61` → aplicada; catálogo `f61`; registrada con sha256 `d5dc13a9…`; historial **102** |
| `f62` (`20261206020000`) | ensayo idéntico a `f62` → aplicada; catálogo `f62`; registrada con sha256 `3e6457cb…`; historial **103** |
| `f63` (`20261206030000`) | ensayo idéntico a `f63` → aplicada; catálogo `f63`; registrada con sha256 `26a2dc4c…`; historial **104** |
| Datos tras instalar | 60/60 tablas previas idénticas; push y cron iguales; 0 trabajos de retención; política `f6-docker-72h-24h` activa con `execute_enabled = false`; las otras 8 tablas nuevas, vacías |
| Función | `genesis-meal-evidence-retention` v1 `ACTIVE`, `verify_jwt = false`, desplegada desde `e2cec67` sin cambios locales; 3 funciones en total. Código descargado del proyecto: `index.ts`, `retention.js` y `deno.json` con sha256 **iguales** al lote (3/3) |

Registro completo: `docs/audits/f6-womens-storage-pilot/review/installed/install-review.txt`. La aceptación alojada está en B.8.

## B. Resultados

### B.1 Código

- `npm run verify` correcto: lint, 21 verificadores (localización 1 367 mensajes) y unitarias 203/203, incluidas las 13 de
  retención y las 15 de la interfaz F6.
- `git diff --check` correcto.
- `scripts/verify-lab-scripts.mjs` correcto.

### B.2 Regresiones SQL

| Suite | Docker `genesis-f6` (F6 aplicada) | Revisión (F6 antepuesta, revertida) |
|---|---|---|
| F0 | 117/117 | 117/117 |
| F1 | 30/30 | 30/30 |
| F2 | 107/107 | 107/107 |
| F3 | 74/74 | 74/74 |
| F4 | 92/92 | 92/92 |
| F5 | 119/119 | 119/119 |
| D13 | 12/12 | 12/12 |
| EVAL | 125/125 | 125/125 |
| F6 (incluida push) | 93/93 | 93/93 |
| Alta con fotos opcionales | 13/13 | — (no admite anteponer migraciones; F6 no toca el alta) |

**Push** (`supabase/tests/f6/40_push_regression.sql`, 10/10). Se ejercita la cadena real con F6 aplicada:
- permisos;
- alta de la suscripción por la RPC y conflicto de propiedad;
- notificación → trabajo PENDING; sin suscripción o sin destinatario no hay trabajo;
- reclamación del emisor con extremo y texto;
- cerca de intento;
- DELIVERED idempotente; GONE desactiva la suscripción;
- baja.

Los extremos son ficticios y nunca se envía nada. F6 no inserta en `system_notifications` (la suite 20 lo comprueba en su flujo).

**F5 (aceptación visual en paralelo):** no se encontró ninguna regresión de F5.

### B.3 Matriz de siete perfiles (suite 30)

Perfiles: atleta propietaria Élite, coach Élite asignado, Super Admin con atleta explícito, atleta de otro plan, coach ajeno,
coach no Élite y coach anterior (reasignación).
- **Disciplina y fotos de comida** (P.01–P.02): la atleta propietaria, su coach Élite y Super Admin las leen; el resto, no.
- **Alta y progreso** (P.03): siguen la regla de lectura del perfil.
- **Revocación** (P.04): el coach anterior pierde Disciplina y fotos en la siguiente consulta.
- **Marca blanca** (P.05–P.08): solo Élite; `instagram_handle` queda protegido en el servidor (antes de F6 un coach no Élite podía
  cambiarlo).
- **`communication_mode`** (P.09): sin regla; F6 no la cambia.
- **Insignias** (P.10): la atleta y su coach leen la suya; el coach ajeno no.

### B.4 Ciclo de migraciones y ensayo combinado

- **Ciclo Docker 29/29.**
  - Orden obligatorio: F6.2 sin F6.1 y F6.3 sin F6.2 se niegan.
  - Doble aplicación y reversión fuera de orden se niegan.
  - Sin datos, cada reversión devuelve la huella exacta anterior.
  - Con datos F6 (escenario B, por RPC reales), la reversión archiva y la reaplicación recupera exactamente.
- **Ensayo combinado** (`scripts/lab/f6-staging-install.mjs rehearse`), correcto en Docker y en revisión:
  - huellas `f54 → f61 → f62 → f63` y reversión `→ f62 → f61 → f54`, idénticas;
  - 60 tablas previas sin cambios tras aplicar y tras revertir, 0 tablas de archivo;
  - push y cron iguales, 0 trabajos de retención, política 1/0.

### B.5 Interfaz (E2E en Docker, `tools/review/f6-ui-browser.mjs`)

**166/166**, en Chrome 158 sin cabecera. Cuatro combinaciones por pares: móvil ES oscuro, móvil EN claro, escritorio ES claro y
escritorio EN oscuro. Ejecutada sobre `0dc504a`, sin cambios locales en `src`.
- **Atleta** (58 comprobaciones):
  - «Mi ruta»: permiso, solicitud deduplicada, guarda clínica sí/desconocido;
  - estados archivados en Disciplina, sin URL firmada para rutas archivadas;
  - panel de correo: guardar y darse de baja.
- **Coach** (59):
  - tarjeta `WOMENS` y fila `TRIAGE_VIEW` en «Hoy»;
  - Seguimiento: «Marcar evidencia revisada» → vence a las 24 h;
  - Galería: ZIP verificado y abierto con Python `zipfile`;
  - correo B2B.
- **Super Admin** (11): métricas y CSV.
- **Altas** (36): casillas de correo desmarcadas.
- **Limpieza** (1): base idéntica a la de antes en todas las tablas, en auth y en Storage.

En cada pantalla se comprueba el contraste AA de los textos de F6 (con capas, opacidad y normalización de color del lienzo), el
desbordamiento horizontal, las imágenes rotas y el idioma.

Dos defectos reales encontrados y corregidos en `d2efb0c`:
- el hook de Women's desmontaba «Mi ruta» al recargar y se perdía el mensaje de confirmación;
- las tarjetas de métricas con `bg-black/40` no tenían contraste AA en el tema claro.

Los mensajes de consola de Realtime y de `genesis-athlete-boundary` (que el laboratorio no sirve) se cuentan aparte como entorno,
2–3 por sesión, y no se ocultan.

### B.6 «Hoy» por HTTP (Docker, `scripts/lab/f6-http-benchmark.mjs`, 19/19)

2 × 30 peticiones secuenciales por población, con F6 aplicada:

| Atletas | Media HTTP (corrida 1 / 2) | p95 | Máximo de todas las muestras (incl. 1.ª carga y calentamiento) | Errores |
|---|---|---|---|---|
| 105 | 378,2 / 343,8 ms | 511,6 / 420,4 ms | 580,2 ms | 0 |
| 149 | 380,9 / 409,2 ms | 432,2 / 472,3 ms | 669,6 ms | 0 |

- Paginación completa sin duplicados (513/513 y 726/726).
- Permisos: otro coach ve 0 tarjetas ajenas y un atleta recibe 403.
- El evento `TRIAGE_VIEW` (fuera de la ruta crítica) tarda ≈15 ms.
- Limpieza idéntica.

F6 no cambia la función de «Hoy» y solo añade ese evento, enviado sin esperar respuesta. No se repitió la medición alojada de F5.7
(149 atletas en revisión: 805 ms).

### B.7 Retención de extremo a extremo (Docker, Edge Runtime + Storage + RPC reales, 13/13)

- 401 sin clave, con la anónima o con la publicable; 405 con GET; 400 con un cuerpo inválido.
- `DRY_RUN` no borra nada. `EXECUTE` con la política desactivada responde 409.
- `EXECUTE_SYNTHETIC` borra por Storage la foto vencida y la revisada y las archiva. La reciente, el progreso, el alta, la ruta
  ambigua y la foto no sintética quedan intactas.
- La segunda pasada no reclama nada.
- Las ejecuciones se registran sin rutas.

### B.8 Aceptación alojada en revisión (tras la instalación, A.4.5)

Todo en `genesis-f5-review` con F6 instalada, en serie (nunca dos arneses alojados a la vez). Evidencia en
`docs/audits/f6-womens-storage-pilot/review/installed/`.

| Prueba | Resultado |
|---|---|
| Suites F6, ya sin anteponer migraciones (`f0-sql.mjs --suite-dir supabase/tests/f6`) | **93/93**, 0 residuos tras cada suite |
| Regresiones F0 / F1 / F2 / F3 / F4 / F5 / D13 / EVAL | **117 / 30 / 107 / 74 / 92 / 119 / 12 / 125**, todas correctas, 0 residuos |
| Función desplegada (`tools/review/f6-retention-hosted.mjs`) | **16/16** (ver abajo) |
| Interfaz contra revisión (`tools/review/f6-ui-browser.mjs --target review`) | **167/167** (0 peticiones a producción; 0 mensajes de entorno) |

**Función desplegada (16/16).** Cuentas QA y 7 fotos sintéticas creadas para la corrida; solo sus fechas se envejecieron (73 h y
30 h) y la revisión pasó por la RPC real del coach Élite.
- 401 sin clave, con la clave anónima o con la publicable; 405 con GET; 400 con modo inválido, límite 51 o campos extra.
- `DRY_RUN`: 200, política `f6-docker-72h-24h` con la ejecución desactivada, candidatas y ambiguas contadas, nada borrado.
- `EXECUTE`: 409 `RETENTION_EXECUTION_DISABLED`, nada borrado.
- **Guarda previa al borrado:** la lista de candidatas sintéticas vencidas (PLAN sin reclamar, revertido) era exactamente las 2
  fotos de la corrida (recuento y md5 de las rutas). Con cualquier otra candidata, la prueba se detiene sin borrar.
- `EXECUTE_SYNTHETIC`: 2 reclamadas, borradas por Storage y archivadas (`EXPIRED`, `REVIEWED`). La reciente, el progreso, el alta,
  la ruta ambigua y la foto de una cuenta no sintética, intactas. La atleta ve `ARCHIVED_EXPIRED`, `ARCHIVED_REVIEWED` y `ACTIVE`.
- Segunda pasada: 0 reclamadas. Ejecuciones registradas: `DRY_RUN` 0, `EXECUTE_SYNTHETIC` 2 y `EXECUTE_SYNTHETIC` 0, todas
  cerradas; la tabla de ejecuciones no tiene columnas de rutas.
- Después: política igual (ejecución desactivada) y ningún cron de retención.
- Limpieza: objetos, filas y cuentas de la corrida borrados; **base idéntica a la de antes** (instantánea completa: public y
  private fila a fila; auth y Storage por identidad).

**Interfaz contra revisión (167/167).** Mismo recorrido que en Docker (B.5), con el paquete de `e2cec67` compilado contra revisión
(`src` sin cambios; V2 e invitaciones con su configuración por defecto) y Chrome 158:
- preparación: cuentas QA (coach Élite, atleta Élite y Super Admin) con la API de administración de Auth y 4 fotos sintéticas;
  la revisada y la vencida se archivaron con la **función desplegada** (`EXECUTE_SYNTHETIC`, 2 borradas) tras la misma guarda de
  candidatas exactas;
- atleta 58, coach 59, Super Admin 11 y altas 36 comprobaciones, más limpieza y peticiones a producción: «Mi ruta», estados
  archivados sin imagen rota ni URL firmada, revisión real del coach (vence a las 24 h), ZIP verificado y abierto con Python
  `zipfile`, correo B2B/B2B2C con baja, métricas y CSV sin identificadores, contraste AA, desbordamiento e idioma;
- **0 mensajes de entorno**: en revisión, Realtime y `genesis-athlete-boundary` responden, así que todo error de consola o
  respuesta HTTP >= 400 cuenta como fallo (no hubo ninguno);
- **0 peticiones a producción** (bloqueadas y contadas);
- limpieza: base idéntica a la de antes y 0 cuentas QA.

**Estado final de revisión.** `status`: catálogo `f63`, historial 104 (las tres F6 registradas), cron `1:5b103bf5…` igual (solo PUSH-ST), 0 trabajos de
retención, push `20e45bfc…` igual. `function-status`: 3 funciones; `genesis-meal-evidence-retention` v1 `ACTIVE`,
`verify_jwt = false`. `snapshot compare`: **60/60 tablas previas idénticas** a la instantánea anterior a la instalación. Tablas
nuevas: política 1 fila (`f6-docker-72h-24h`, `execute_enabled = false`, activa) y las otras 8 vacías. 0 cuentas QA; 3 objetos
en `athlete_evidence`, los mismos que antes (`final-status.txt`).

## C. Decisiones de implementación y verificaciones

1. **Retención y rutas.** Solo se reconoce `^<uuid de atleta existente>/daily_meals/([AAAA-MM-DD]/)?<nombre seguro>$`: el formato
   vigente de F3 con carpeta de fecha y el anterior, plano. Cualquier otra forma es `AMBIGUOUS` y nunca se borra. Una ruta de
   comida que también esté en `athlete_photos` se excluye.
2. **48 h del mapa frente a 72 h / 24 h del encargo.** El mapa (F6.4) pedía 48 h para comidas y físico. El encargo fija 72 h desde
   la recepción, o 24 h tras la revisión Élite (lo que llegue antes), solo para comidas, y excluye alta y progreso. Rige el
   encargo; la cifra definitiva es una decisión pendiente.
3. **ZIP.** Es opcional y solo de alta y progreso, nunca de comidas. Se verifica entero (cabeceras, directorio central y CRC-32
   de cada entrada) antes de ofrecerlo, y lleva un LÉEME bilingüe: «Este ZIP es una copia. Por sí solo no autoriza ni provoca
   ningún borrado.».
4. **Clave secreta en revisión.** Se comprobó con el CLI, listando solo nombre, tipo y prefijo, que existen las claves `default`
   publicable y secreta. Ningún valor se imprimió ni se guardó.

## D. Evaluación de perfiles de compresión (sin cambiar los perfiles vigentes)

Mismo camino de codificación que la app: `createImageBitmap`, lienzo de suavizado alto y `toBlob`, con la calidad vigente
(comida 0,65; físico 0,80). Se midió en Chrome 158, Edge 159, Firefox 159 y WebKit 27.2, con 3 fotos sin personas reales
(Wikimedia Commons, fuera de Git): 2 de físico y 1 de comida. PSNR de detalle = pérdida total frente al lienzo del lado mayor
evaluado.

Datos de Chrome (Edge da lo mismo; Firefox y WebKit dan +10–20 % de bytes con la misma tendencia):

| Perfil | Lado mayor | WebP | Detalle (dB) | JPEG (alternativa) |
|---|---|---|---|---|
| Comida | 720 (vigente) | 56 KB | 27,7 | 65 KB |
| Comida | 800 | 65 KB (+16 %) | 28,4 | 78 KB |
| Comida | 960 | 86 KB (+54 %) | 29,6 | 105 KB |
| Comida | 1080 | 98 KB (+75 %) | 30,2 | 125 KB |
| Físico | 1080 (vigente) | 26 KB | 38,3 | 52 KB |
| Físico | 1280 | 33 KB (+27 %) | 39,2 | 71 KB |
| Físico | 1440 | 41 KB (+58 %) | 39,9 | 88 KB |
| Físico | 1600 | 50 KB (+92 %) | 40,4 | 108 KB |

**Recomendación** (decisión de producto pendiente; los perfiles no se cambiaron):
- **Comidas: 800 px.** +16 % de bytes por +0,7 dB. El almacenamiento queda acotado por la retención, así que el coste es sobre
  todo de subida.
- **Progreso: 1280 px.** +27 % por +0,9 dB. El almacenamiento de progreso es acumulativo y no tiene purga.

La alternativa JPEG pesa unas 2 veces más que WebP en físico.

## E. Incidentes

1. **Laboratorio sin catálogo de ejercicios ni zonas horarias.** La primera pasada de regresiones dio F5 93/119 y D13 10/12 por
   datos ausentes en el laboratorio, no por F6. Tras sembrarlos (la copia de zonas de `pg_timezone_names` y el catálogo de
   ejercicios), F5 dio 119/119 y D13 12/12. La batería completa final está en `docs/audits/f6-womens-storage-pilot/lab/regressions-final.txt`.
2. **Ruta de comida de F3 sin reconocer** (corregido en `6fd73ac`). La primera versión de F6.1 solo reconocía la ruta plana
   anterior a F3. Las fotos actuales habrían quedado «ambiguas»: nunca purgadas y mostradas como no disponibles.
3. **Guarda de orden de la reversión de F6.1** (corregido en `6fd73ac`). Buscaba `genesis_womens_performance_route()` sin
   argumentos y nunca se activaba.
4. **Dos defectos de interfaz** encontrados por la E2E (B.5) y corregidos en `d2efb0c`.
5. **Importación de `scripts/lab/f0-up.mjs`.** Al importar el módulo se ejecutó su arranque para el laboratorio Docker
   `genesis-f0`: refrescó allí el bucket y las políticas desde la lectura de revisión, y creó y retiró `.lab/f0`. Sin escrituras
   remotas ni cambios en otras copias de trabajo.
6. **Recuento de CR en Git Bash.** `git show … | grep $'\r'` informó de CR en los blobs, pero Node confirmó 0 bytes CR en los tres
   (el índice es `i/lf`). Los sha256 se calculan sobre los bytes reales del blob.
7. **Clave secreta enmascarada.** `supabase projects api-keys` devuelve la clave `sb_secret_…` enmascarada salvo con `--reveal`.
   `tools/review/with-review-keys.mjs` admite ahora `--with-secret` (opcional): pide la clave con `--reveal`, la entrega solo en
   memoria y la filtra de la salida igual que las demás.
8. **Prueba alojada de la función: dos intentos fallidos por defectos de la propia prueba, no de F6.** Cada intento usó sus propias
   cuentas y fotos sintéticas, y cada limpieza dejó la base idéntica.
   - Intento 1: se detuvo antes de crear nada. Esperaba `f` y el SQL devuelve `false` al concatenar un booleano.
   - Intento 2: 14/16. El JSON del CLI no conserva el orden de las columnas del SELECT, y X.10 y X.13 leyeron las columnas
     cambiadas. Los datos eran correctos: las filas mostradas eran `DRY_RUN` 0, `EXECUTE_SYNTHETIC` 2 y 0, y X.11 confirmó los dos
     estados archivados. El detalle de X.10 imprimió en la consola local rutas de objetos sintéticos ya borrados (no están en Git ni
     en la evidencia).
   - Corrección: columnas con alias `c1…cN` ordenados por nombre y detalles sin rutas. Intento 3: 16/16.
9. **E2E de interfaz contra revisión, intento 1.** Un error de la adaptación (`today` sin definir) la detuvo en la preparación,
   tras crear las cuentas QA y antes de subir fotos. La limpieza dejó la base idéntica, 0 cuentas restantes y 0 peticiones a
   producción. Corregido y repetido.

## F. Limitaciones y pendientes

- **Aceptación real de Diego en revisión:** pendiente. La aceptación alojada automática está hecha (B.8); el cierre en revisión
  exige además que Diego acepte el candidato allí.
- **Datos de prueba en revisión:** las pruebas alojadas envejecen solo las fechas de sus propios objetos sintéticos (es la única
  forma de probar 72 h / 24 h sin esperar) y lo borran todo al final. Los registros internos de Auth (inicios de sesión de las
  cuentas QA) no forman parte de la instantánea y quedan en el registro de auditoría de Auth del proyecto de revisión.
- **Navegadores:** E2E en Chrome; la compresión, en cuatro motores. Safari real y dispositivos físicos, sin probar.
- **Compresión:** solo 3 fotos de muestra. Es indicativa, no estadística.
- **«Hoy» en revisión:** no se repitió a escala (F6 no cambia su función). La última medición alojada es la de F5.7.
- **Respaldo del binario:** el respaldo de Storage no está automatizado. Una foto borrada solo se recupera desde un respaldo
  verificado que incluya el binario.
- **Decisiones de producto pendientes** (checkpoint):
  - política definitiva de retención y activación programada;
  - excepciones y reprogramaciones de calendario;
  - rachas e insignias por cumplimiento;
  - significado de `communication_mode`;
  - si el ZIP podría autorizar borrar fotos de físico;
  - perfiles de compresión (sección D).
- **Fuera de alcance (encargos aparte):** F7, F8, campañas, `email_outbox` y envío de correo, PUSH-ST, la generación automática de
  la rutina inicial y la activación de V2 o de invitaciones.

## G. Commits locales (sin push)

Sobre `origin/main` = `1063cd0`:
- `6ec075a` merge de documentación de F5 (`74af287`, `277d629`);
- `48e9efd` F6.0–F6.3 servidor;
- `56fa52b` F6.1 función;
- `6fd73ac` correcciones y ciclo;
- `2a5c54b` interfaz;
- `c7f495d` «Hoy» y compresión;
- `d2efb0c` E2E y correcciones de interfaz;
- `2d4bbcb` suite de push y batería local;
- `0dc504a` herramienta de instalación y ensayo en revisión;
- `8e77f9a` informe del candidato (F6.8);
- `e2cec67` instantánea de las 60 tablas previas para la instalación (F6.7a; sin cambios en migraciones ni en la función);
- el commit de la instalación y la aceptación alojada (F6.7b: herramientas alojadas, evidencia y documentación).

Evidencia saneada en `docs/audits/f6-womens-storage-pilot/` (`lab/`, `review/`, `sha256-lote.txt`). Las capturas de pantalla y
las fotos de muestra quedan fuera de Git, en `.lab/f6/`.

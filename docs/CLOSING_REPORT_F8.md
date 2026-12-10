# Informe de cierre · F8 de diciembre · Motor de correos y campañas

**Estado (10 dic 2026, UTC):** **F8 ACEPTADA POR DIEGO E INTEGRADA (`f8-closed` = `1984612`) · PUBLICACIÓN EN SANDBOX EN CURSO (M).** El lote D se aprobó solo para `genesis-f5-review`.
- Instalada y aceptada en revisión (K), con el procesamiento **apagado**, sin secretos temporales y sin datos QA.
- Aceptación visual de Diego el 10 dic 2026 sobre `94b277f` (L).
- Publicación autorizada el 10 dic solo en sandbox, con el procesador apagado (M). Sin proveedor ni envíos reales.

| | |
|---|---|
| Rama | `feat/fase-8-email-lifecycle` desde `origin/main` = `d6c3bbd` (worktree `C:\Users\diego\genesis-f8`) |
| Candidata | `07a937e` (F8.1 `29b5917` servidor · F8.2 `9ea33f2` interfaz · F8.3 `c27caad` herramientas · F8.4 `07a937e` oclusión en el arnés del navegador). Servidor, funciones e interfaz no cambian desde `c27caad` |
| Después de la aprobación | F8.6 `adcf751` (arnés de aceptación), F8.7 `c7b0417` (herramienta de revisión visual), F8.8 `94b277f` (documentos y evidencia) y F8.9 (aceptación visual). Servidor, funciones e interfaz no cambian desde `c27caad` |
| Laboratorio | Docker `genesis-f8` (API 54551, base 54552). Esquema espejo de revisión: volcado de solo esquema, historial 108 |
| Revisión | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): F8 instalada, catálogo `f8` e historial 110 (antes, base y 108) |
| Coste adicional | 0 $. No se contrató ni configuró ningún proveedor; no se cambió DNS |

Numeración propia del lote: **«F8 de diciembre = Motor de correos y campañas»**. La F8 histórica del mapa maestro («Panel e
historial numérico») conserva su numeración y su alcance. Este lote sirve a **F9.2** (eventos y validación de entrega: aquí
solo en simulación; la entrega real tendrá su propia ventana) y a **F9.3** (insignias, recordatorios y branding: plantillas con
`themeTokens` e `instagramHandle`). Reutiliza las categorías y los permisos de correo de **F6** sin duplicar su contrato
(`docs/CLOSING_REPORT_F6.md`).

## Criterios del encargo

| Criterio | Cómo se cumple | Evidencia |
|---|---|---|
| Categorías de F6 reutilizadas | El consentimiento de F8 es aditivo: el seguimiento del coach exige además la categoría `COACH_FOLLOW_UP` de F6; las campañas de plataforma, `ARTICLES_OFFERS` de F6 | suite F8; navegador C.followUp |
| Plataforma solo a coaches con consentimiento válido, nunca a atletas | Segmentos de plataforma solo sobre coaches; el atleta queda fuera por construcción | suite F8; navegador P.audience |
| Coach: solo Élite, a sus atletas actuales, ámbito demostrable | RPC con comprobación de licencia; consentimiento con el `coach_id` ACTUAL; una bajada de licencia pausa (`LICENSE_NOT_ELITE`) | suite F8; navegador Q.nonElite |
| Reasignación | El disparador `trg_genesis_email_coach_change` cierra los consentimientos con el coach anterior y omite sus pendientes; el nuevo coach empieza sin nada | suite F8 |
| Ofertas del coach: opt-in aparte y revocable en Ajustes | Panel aditivo a F6 (carga diferida); conceder y retirar quedan registrados | navegador C.offers |
| Aviso de mejora o escala y bienvenida | Los avisos de capacidad son campañas de plataforma (`NEAR_CAPACITY`, `AT_CAPACITY`) y exigen `ARTICLES_OFFERS`. La bienvenida (`COACH_WELCOME`) es operativa y exige un alta aprobada | suite F8 |
| Auth sigue en Supabase Auth | F8 no envía correos de Auth. Las cuentas QA se crean sin correo (API de administración o arnés de F0) | — |
| Comprobar al encolar y al despachar | La misma comprobación de elegibilidad corre en las dos fases. El motivo real queda en la fila y una revocación bloquea lo pendiente | suite F8; E2E E.05 |
| Fuentes | Programa activado, 72 h sin registros (F4), S4/S8/S10 (F7.2), insignia (F7.4), bienvenida del coach y avisos de capacidad. Activar nunca encola la cartera antigua (marca de agua + antigüedad máxima) | E2E E.01; escala S.1 |
| Cola, campañas y auditoría | Ver el apartado B: cola privada, campañas versionadas, límites y audiencia antes de confirmar, deduplicación, reclamo con arriendo y mismo id en cada reintento, conciliación de inciertos, frecuencia, cuotas y pausa global | suite F8; E2E E.07–E.10; escala S.3 |
| Webhooks | Firma Svix verificada sobre el cuerpo original y deduplicación por id ANTES de cambiar estados | E2E P.03, E.03, E.11 |
| Procesador | Adaptador de simulación sin red y adaptador HTTP de Resend sin proveedor configurado. La guarda del código (`LIVE_ALLOWED_PROJECT_REFS = []`) es independiente de `EMAIL_DELIVERY_MODE` y además la base solo admite `sandbox` (CHECK) | E2E P.01, E.12 |
| Funciones internas | `genesis-email-dispatch` solo acepta la clave secreta; sin clave, con la anónima o con la publicable responde 401 | E2E P.02 |
| Baja | Token opaco, con ámbito y revocable. GET no cambia nada; el POST de un clic sin sesión es idempotente (RFC 8058); sin redirecciones y sin tokens en las URL de la aplicación | E2E P.04, E.04–E.06; navegador U.* |
| Plantillas | HTML + texto, ES/EN, con `themeTokens` e `instagramHandle` y enlaces HTTPS validados. Vista previa aislada, sin scripts ni seguimiento. Sin datos de Women's, fotos, historial clínico ni notas; sin promesas físicas | unitarias; navegador E.preview |
| Centro de mando | «Campañas» y Ctrl+K para los roles permitidos, con carga diferida. «Hoy» hace cero llamadas de F8 | navegador Z.*, K.palette |
| Pruebas | Ver C (Docker) y K (revisión) | `docs/audits/f8-december/` |

## A. Alcance y entornos

- **Dentro:** migraciones, RLS, RPC, cron, funciones Edge, plantillas, interfaz, laboratorio, pruebas e instalador y aceptación
  de revisión.
- **Fuera:**
  - producción, `main`, los dos Workers y DNS;
  - el worktree principal y los stashes;
  - Trainer Pro V2, invitaciones y purga, en su estado actual;
  - `develop` y el trabajo de O1 u otros encargos;
  - el commit de documentos `b255328` de F7.6, local y sin push.
- Al integrar F8 con `b255328` habrá conflictos triviales en el mapa maestro y en el registro de continuidad, porque ambos
  tocan la cabecera y el final. Se resuelven conservando los dos textos.

## B. Diseño

**Servidor** (`20261210010000_genesis_f8_email_engine`, `20261210010100_genesis_f8_email_dispatch`):

- **Tablas:** 15 tablas `private.email_*` con RLS activada, sin políticas ni permisos de cliente. Las de `ajustes` y
  `email_token_keys` nacen con una fila cada una; las demás, vacías.
- **Ajustes:** procesamiento **apagado**, sin pausa global y `delivery_mode = 'sandbox'` (CHECK). Valores por defecto:

  | Ajuste | Valor |
  |---|---|
  | Cuota global diaria / mensual | 100 / 3000 |
  | Cuota diaria por remitente | 100 |
  | Por persona | 2 al día y 6 a la semana (no operativos) |
  | Lote | 10 |
  | Intentos | 5 |
  | Arriendo | 120 s |
  | Ventana de idempotencia del proveedor | 23 h |

- **Reglas por propietario:**
  - bienvenida del coach (plataforma, operativa);
  - para coaches Élite: programa activado, 72 h sin registros, S4/S8/S10 e insignia otorgada.

  Nacen apagadas. Al activarlas solo cuentan los hechos posteriores y recientes: 72 h, o 168 h para la bienvenida.
- **Campañas versionadas:**
  - un borrador es editable; programar congela el contenido y el criterio de audiencia (revisión);
  - pausar, reanudar y cancelar bloquean lo pendiente; duplicar crea un borrador;
  - segmentos de plataforma: `ALL_COACHES`, `PLAN_*`, `NEAR_CAPACITY` y `AT_CAPACITY`. Segmentos del coach:
    `ALL_ATHLETES` y `ACTIVE_PROGRAM`.
- **Cola privada:**
  - clave de deduplicación por propietario, hecho o revisión, destinatario y propósito (índice único);
  - `send_id` estable, que es la clave de idempotencia del proveedor;
  - reclamo atómico (`for update skip locked`) con arriendo;
  - reintentos con espera de 60 s, 5 min, 15 min, 1 h y 3 h;
  - los inciertos se concilian con el mismo id;
  - las cuotas y la frecuencia se reservan al reclamar; lo que excede espera con su motivo (`deferredReasons`).
- **Tokens de baja:**
  - HMAC de `genesis-unsub:` + `send_id` con la clave de la instalación; cada reintento produce exactamente el mismo mensaje;
  - solo se guarda el sha256;
  - validez de 90 días, con ámbito de persona, propósito y coach;
  - quedan revocados si la cuenta cambió de correo.
- **RPC:**
  - `genesis_email_studio`: Centro de mando, para coach Élite y Super Admin;
  - `genesis_email_consents`: Ajustes;
  - solo `service_role`: `genesis_email_worker`, `genesis_email_unsubscribe` y `genesis_email_provider_event`.
- **Disparo:** `private.genesis_email_tick()` cada minuto (`genesis-email-every-minute`). Sale sin hacer nada si el
  procesamiento está apagado, en pausa, sin secretos de Vault o sin trabajo. Si hay trabajo, hace un POST síncrono (máximo
  45 s) a `genesis-email-dispatch` y después escanea.

**Funciones Edge** (`verify_jwt = false`; cada una se autoriza con su propio mecanismo):

| Función | Autorización y comportamiento |
|---|---|
| `genesis-email-dispatch` | Solo la clave secreta. Sin `GENESIS_APP_ORIGIN` responde 503 (falla cerrado); el origen de bucle local solo se admite en simulación |
| `genesis-email-unsubscribe` | Token. GET devuelve un texto que no cambia nada. POST con DESCRIBE o APPLY desde la página, o un clic (`List-Unsubscribe=One-Click`). Sin redirecciones; CORS solo para la interfaz |
| `genesis-email-webhook` | Firma Svix con `EMAIL_WEBHOOK_SECRET`. Sin secreto responde 503 y no procesa nada. Ventana de tiempo, deduplicación por id y luego efecto: entregado, rebote o queja → supresión por hash |

**Guarda de simulación (tres capas):**
1. `LIVE_ALLOWED_PROJECT_REFS` está vacía en el código. Con `EMAIL_DELIVERY_MODE=live` y una clave, el modo sigue siendo
   `sandbox` (`PROJECT_NOT_AUTHORIZED` o `LOCAL_OR_UNKNOWN_PROJECT`) y el transporte real no se crea.
2. La base solo admite `sandbox` en `email_settings` y en las filas.
3. El procesamiento nace apagado.

**Interfaz:**
- **Centro de mando:** «Campañas» para el Super Admin (plataforma) y el coach Élite (sus atletas); los demás planes no la
  ven. Incluye:
  - automatizaciones con interruptor;
  - campañas con editor, vista previa aislada (iframe `sandbox=""`, CSP que no carga nada, sin referente) y revisión con
    audiencia agregada y motivos de exclusión;
  - límites, confirmación explícita y «Programar en simulación»;
  - pausa, cancelación y duplicado;
  - motivos de espera y de omisión;
  - Ctrl+K «campañas».
- **Ajustes del atleta:** permisos con ámbito de su coach actual (seguimiento y ofertas), aparte de F6 y con carga diferida.
- **Página pública `/correo/baja#t=…`:** el token va en el fragmento y se borra de la barra y del historial. Abrirla describe
  sin cambiar nada y solo el botón aplica la baja. Usa siempre el tema de Genesis (oscuro), como las demás páginas públicas.
- **«Hoy»** y las demás vistas no descargan nada de F8.

## C. Laboratorio (Docker `genesis-f8`, 10 dic UTC)

Todo se ejecutó sobre commits confirmados con el árbol limpio: el servidor, las funciones y la interfaz sobre `c27caad`, y el
navegador otra vez sobre `07a937e`, porque F8.4 solo cambia su arnés.

| Prueba | Resultado | Evidencia (`docs/audits/f8-december/lab/`) |
|---|---|---|
| `npm run verify` (eslint, scripts, unitarias, compilación) | correcto en `c27caad` y en `07a937e`, 414/414 unitarias (27 del motor y 16 de interfaz de F8) | — |
| Ciclo de migración: aplicar → probar → revertir con y sin datos (archivo) → reaplicar (recupera) | **22/22**. Huellas base y aplicada = instalador | `migration-cycle.txt/json` |
| Suite SQL F8 (roles, coach ajeno, reasignación, bajada de licencia, opt-in de Genesis ≠ coach, baja entre encolar y despachar, cambio de correo, pausa, rebote y queja, cuotas, frecuencia, campañas) | **69/69** | `suite-f8.txt` |
| E2E real: pg_cron → Vault → http → Edge Runtime → RPC | **18/18** | `email-e2e.txt/json` |
| Navegador: ES/EN × escritorio/móvil × claro/oscuro, teclado, contraste, objetivos de 44 px, vacíos, oclusión al final de la página (X.*), «Hoy» sin llamadas de F8 | **120/120** | `browser.txt`, `browser-checks.json`, `screens/` |
| Escala: 149 atletas | **16/16** | `scale.txt/json` |
| Regresiones con F8 aplicada | F0 117/117 · F1 30/30 · F2 107/107 · F3 74/74 · F4 92/92 · F6 93/93 · D13 12/12 · EVAL 125/125 · F7 133/133 · F7.6 50/50 · **F5 93/119** = línea base del laboratorio | `regressions-summary.txt` |

**Detalle del E2E** (procesamiento apagado al terminar y 0 filas):
- autenticación de las tres funciones;
- activación sin cartera antigua;
- insignia nueva → cron → SANDBOX_LOGGED con live bloqueado;
- webhook firmado y deduplicado;
- baja: GET y DESCRIBE sin cambios; un clic idempotente que omite lo pendiente (`CONSENT_REVOKED`);
- caída con arriendo vencido: reenvío con el mismo id y el mismo token;
- incierto → conciliado;
- dos procesadores a la vez con cuota corta: exactamente 3 envíos y 3 diferidos, nadie reclamado dos veces;
- pausa global durante más de un minuto;
- rebote → supresión;
- el procesador en Node con un espía de red: 0 llamadas externas;
- respuestas y logs sin direcciones, tokens ni secretos.

**Detalle de la escala:**
- activar las 6 automatizaciones con 149 atletas con historia no encola nada; escaneo en 102 ms;
- audiencia agregada: 140 elegibles, 6 sin permiso y 3 suprimidos;
- campaña a 149 con cuota 100: 100 simulados y 40 en espera con `QUOTA_GLOBAL_DAILY`;
- materializar 70 ms y reclamo más lento 43 ms;
- OVERVIEW 15,6 ms de media y AUDIENCE 29,7 ms;
- interfaz < 2 s; 0 peticiones externas.

**F5 en el laboratorio:**
- Las mismas 26 comprobaciones (E.18–E.23, I.*, H.05–H.11) fallan con y sin F8: se revirtió F8 en Docker, se pasó la suite y
  se reaplicó (`suite-f5-without-f8.txt`).
- La causa es que el volcado de solo esquema no trae el catálogo de ejercicios (`SUBSTITUTION_INVALID`). F7.6 documentó lo
  mismo.
- En revisión, con el catálogo completo y F8 instalada, F5 da 119/119 (K).

**Semilla de regresiones:** `tools/local-lab/f8/schema-only-seed.sql`, dentro de la transacción revertida de cada suite.
Repone tres filas únicas que crean las migraciones y que el volcado de solo esquema no trae, pero revisión sí tiene:
- catálogo de zonas D13 (1196 en revisión);
- `program_draft_settings` (F7.6);
- `meal_evidence_policy` (F6).

## D. Lote exacto para revisión (aprobado por Diego e instalado el 10 dic 2026; resultado en K)

**Destino:** `genesis-f5-review` = `tmavvpogmyhecocmhrtz`, y solo ese. El CLI de este worktree está enlazado a él y las
herramientas se detienen ante cualquier otro ref (producción `kfcprkjhlcimdfcxputm` prohibido).

**Commit de código:** `07a937eaa2a1cf7a575c9e18d8c82e2d08696bfc`. F8.5 solo añade documentos y evidencia, así que se
instala desde la punta de la rama con el árbol limpio. Lo instalado se comprueba por los sha256 de las migraciones y los
árboles de las funciones de abajo, no por el hash del commit.

**Migraciones.** El texto es el blob de Git, sin CR, y se aplica en una transacción con guardas:
- antes, el catálogo debe ser la base medida en Docker;
- dentro de la misma transacción, el resultado debe ser el estado `f8` medido en Docker;
- las filas previas no cambian;
- solo aparecen las 15 tablas nuevas;
- en cron solo aparece el trabajo de F8.

| Versión | Archivo | sha256 (texto) |
|---|---|---|
| `20261210010000` | `genesis_f8_email_engine.sql` (2401 líneas) | `8de5e838b599f37da6f909a3586c8c1e05481cbb1d6e970db197d720f0cbcb75` |
| `20261210010100` | `genesis_f8_email_dispatch.sql` (117 líneas) | `dd2e5377adb0a3661b097dc899d753ed85f04244e3c72ebe1ff19feb5279f4a3` |

**Huellas del catálogo** (`scripts/lab/f3-fingerprint.sql`):
- base:
  `281|82|52|72|ba96c713fa29b48b571c5a4008590e91|e0995e2c01eea2db2a1e02e48b615382|b4ac2d6c32c773eaec021cd5dd556429|7f9fb3ee301cab6d042932913af64371|6e33a33d9fcf6571a636587995459bea|9ddddb2d06222d719300f13fff49bacc`
- f8:
  `314|82|53|87|e2e6b803e21fd7954625d56bf3e39026|e0995e2c01eea2db2a1e02e48b615382|f98b271c6e762a41e3b701c4fd878476|7f9fb3ee301cab6d042932913af64371|797b85201c4a7220d063e0a2f3ede572|25b7ca2634a889304e580f5679e2d7af`

Registro en `supabase_migrations.schema_migrations` tras `20261209200100`: historial 108 → 110.

**Funciones** (`--no-verify-jwt --use-api`, desde el commit; árboles de Git):

| Función | Árbol |
|---|---|
| `genesis-email-dispatch` | `f5237f92657c309bcfb89b479acd57c4e62eb8ea` |
| `genesis-email-unsubscribe` | `6788c1d6dd5009dc9d531dcb3ee9b139d2c52347` |
| `genesis-email-webhook` | `7ce98c0d4e6609e38a3ef40d72a0916b81717cc2` |
| `_shared` (copia del motor) | `ba0a8ab69c6303c9272d73a4d74f4ca449107622` |

**Tarea programada:** `genesis-email-every-minute` (`* * * * *`, `select private.genesis_email_tick();`). No llama a nada
mientras el procesamiento esté apagado.

**Secretos:**

| Dónde | Nombre | Valor | Permanencia |
|---|---|---|---|
| Vault | `genesis_email_url` | `https://tmavvpogmyhecocmhrtz.supabase.co` | persistente |
| Vault | `genesis_email_key` | clave secreta del proyecto (`sb_secret_…`), en memoria vía `with-review-keys.mjs --with-secret`, nunca impresa | persistente |
| Funciones | `GENESIS_APP_ORIGIN` | `http://127.0.0.1:5334` (la interfaz servida en localhost para la aceptación) | persistente |
| Funciones | `EMAIL_WEBHOOK_SECRET` | aleatorio de la corrida, en memoria | **temporal**: se retira al terminar |
| Funciones | `EMAIL_DELIVERY_MODE` | `live`, para probar que la guarda lo bloquea | **temporal**: se retira al terminar |

Ninguna credencial de proveedor (`EMAIL_PROVIDER_API_KEY`) ni dirección de remitente.

**Estado final previsto:**
- F8 instalada, procesamiento **APAGADO**, sin pausa y en simulación;
- tablas de F8 vacías, salvo la fila de ajustes y la clave de tokens;
- 3 funciones activas;
- Vault 2/2 y `GENESIS_APP_ORIGIN`;
- ningún secreto temporal;
- 0 cuentas QA;
- el resto de la base idéntico a la instantánea previa.

**Orden de instalación y aceptación** (en serie, sin otros arneses a la vez):

1. `node scripts/lab/f8-staging-install.mjs status` y `snapshot save`.
2. `rehearse`: una transacción revertida.
3. `apply --execute` y `register --execute`.
4. `functions --execute` y `app-origin --execute`.
5. `node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-staging-install.mjs secrets set --execute`.
6. **Suites en revisión** con `f0-sql --target staging`, una transacción revertida cada una: F8 69 y regresiones F0–F7.6
   (F5 incluida).
7. **Aceptación alojada:** `node tools/review/with-review-keys.mjs --with-secret scripts/lab/f8-review-acceptance.mjs`.
   - Autenticación de las tres funciones desplegadas; webhook sin secreto → 503.
   - Secretos temporales: la guarda bloquea `live` en revisión (`PROJECT_NOT_AUTHORIZED`).
   - Webhook firmado.
   - El procesamiento se activa solo durante la corrida:
     - insignia → cron → SANDBOX_LOGGED;
     - baja;
     - caída;
     - incierto;
     - concurrencia con cuota;
     - pausa;
     - rebote;
     - espía de red en Node contra revisión.
   - Limpieza comprobada con la instantánea completa.
8. **Navegador en revisión:**
   `GENESIS_LAB=genesis-f8 node tools/review/with-review-keys.mjs tools/review/f8-email-browser.mjs --target review`
   (interfaz en `http://127.0.0.1:5334`).
9. `status`, `snapshot compare` y comprobación de los registros de las funciones (sin direcciones ni secretos).

**Reversión:**
- `processing off --execute`;
- `revert --execute` (sin filas de F8; con datos los archivaría en `private.f8_archive_*`, lo que requiere una decisión
  expresa);
- retirar las funciones (`supabase functions delete …`) y los secretos (`secrets unset GENESIS_APP_ORIGIN`, Vault).

La reversión vuelve a la huella base exacta; está probada en Docker y en el ensayo revertido de revisión.

## E. Revisión antes de la aprobación (solo lectura y ensayos revertidos)

| Paso | Resultado | Evidencia (`docs/audits/f8-december/review/`) |
|---|---|---|
| `status` | catálogo base, historial 108, sin objetos ni secretos de F8, 0 cuentas QA | `pre-status.txt` |
| `rehearse` (una transacción revertida) | aplicar → huella f8 de Docker, filas previas intactas, 15 tablas y 1 trabajo de cron; registrar; revertir → base exacta; catálogo sin cambios después | `pre-rehearse.txt` |
| `apply` (ensayo, revertido) | correcto: huella f8, solo las tablas de F8 y su trabajo de cron; catálogo sin cambios | `pre-apply-dry-run.txt` |
| Lectura `rows` del arnés de navegador (tabla temporal tras `commit` en la misma conexión del CLI) | funciona; nada persiste | — |

Datos de partida leídos en revisión:
- funciones activas: `genesis-meal-evidence-retention` v1, `genesis-athlete-boundary` v2, `genesis-program-drafts` v1 y
  `genesis-account-lifecycle` v1;
- secretos de funciones: solo los `SUPABASE_*`;
- cron: los trabajos de borradores y de push; procesamiento de F7.6 activado;
- catálogo de zonas D13: 1196.

## F. Hallazgos y observaciones

1. **Escaneo con más de 500 hechos en la ventana (corregido antes del commit).** El escaneo revisa como mucho 500 hechos por
   regla y pasada. Volvía a leer cada vez los mismos 500 primeros, ya encolados, y nunca llegaba al 501. La bienvenida, el
   programa activado y la insignia ahora excluyen lo ya encolado por su clave de deduplicación. F8-101 lo prueba con 510
   insignias: 500 en la primera pasada y 510 distintos en la segunda.
2. **Motivos de espera visibles (`deferredReasons`).** Lo que sigue en cola por cuota, frecuencia o reintento se agrega por
   motivo en campañas y reglas y se explica en el Centro de mando. Antes solo se veía «en cola». Lo prueban F8-100, V.deferred
   y S.4.
3. **Laboratorio de solo esquema.** El volcado de revisión no trae las filas que insertan las migraciones: catálogo de zonas
   D13, ajustes de F6 y F7.6 y catálogo de ejercicios. Consecuencias:
   - sin el catálogo de zonas, el escaneo cae en `pg_timezone_names` (17,9 s); con el catálogo de revisión tarda 102 ms;
   - las suites de F6 y F7.6 necesitan la semilla;
   - F5 da 93/119 sin relación con F8 (C).
4. **Token de un clic en los registros de la pasarela.** RFC 8058 exige que la URL de `List-Unsubscribe` lleve el token (en
   la consulta), así que la pasarela puede registrarlo: en Docker, Kong lo registró. El riesgo residual es acotado:
   - el token solo da de baja de un propósito y un remitente;
   - caduca en 90 días y se revoca si la cuenta cambia de correo;
   - las funciones nunca lo imprimen;
   - en revisión la pasarela también lo registró: 8 entradas con los 2 tokens QA de la aceptación, ya sin fila en la base;
   - la página de la aplicación lo lleva en el fragmento, que nunca llega al servidor.
5. **Página pública de baja con el tema de Genesis.** No hay sesión de la que leer el tema. La matriz la mide siempre contra
   el fondo oscuro (Θ.*).
6. **El dock de mensajería sobre «Guardar límites» era un efecto de la captura (sin cambio de interfaz).** La captura de la
   vista de plataforma en escritorio mostraba el dock fijo del Super Admin encima del botón. En pantalla no ocurre: cuando
   una superficie es más alta que la ventana, Chromium la pinta sobre un lienzo ampliado y recoloca lo fijo al pie de ese
   lienzo. Para separar una cosa de la otra, F8.4 añade dos cambios al arnés:
   - **X.\***: con la página desplazada al final, comprueba cinco puntos de cada control de la mitad inferior, a 390 y
     1280 px, y falla si los tapa un elemento ajeno a la superficie. Resultado en las 8 superficies: ninguno tapado. Se
     validó aparte que detecta un botón tapado y que no da falso positivo con margen.
   - **Capturas:** si la superficie es más alta que la ventana, los elementos fijos ajenos a ella se ocultan solo durante la
     captura. El resto de las capturas no se toca.

7. **Umbral de E.13 en la aceptación alojada (corregido en F8.6).** La primera corrida (`f8rad0333`) dio 20/21. E.13 exigía más
   de 30 respuestas y el recorrido hace 28 más 2 por cada sondeo de P.05: con los secretos disponibles al primer sondeo son
   exactamente 30, todas sin fugas. El mínimo se calcula ahora con los sondeos, y la corrida completa se repitió.
8. **La suite de F7.6 presupone su procesador apagado.** En revisión el procesador de borradores está encendido desde F7.6, así
   que el `CLAIM` de B.1 se lleva las tareas que la prueba espera después y la suite se detiene. Con el interruptor apagado solo
   dentro de la transacción revertida da 50/50. No depende de F8. Para repetirla en revisión, anteponer con
   `--with-migration` un archivo con `update private.program_draft_settings set processing_enabled = false where id;`.

## G. Operación

**Revisión visual de «Campañas»** (desde `C:\Users\diego\genesis-f8`):

1. `node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs start`: crea las cuentas QA temporales y sirve la
   interfaz en `http://127.0.0.1:5334`. Los accesos quedan en `.lab/f8/visual/accesos.local.txt`.
2. **Coach Élite** → «Campañas»:
   - aviso «Modo simulación» y «Procesamiento apagado»;
   - las dos campañas de muestra, con «Motivos de omisión» y «Por qué esperan algunos envíos»;
   - activar una automatización;
   - «Nueva campaña» → vista previa (ES/EN, Escritorio/Móvil, Correo/Solo texto) → «Guardar borrador» → «Revisar y programar»:
     6 atletas, 4 elegibles, 1 sin consentimiento y 1 suprimida;
   - «Pausar», «Cancelar campaña» y «Duplicar».
3. **Super Admin** (en otra ventana de incógnito) → «Campañas»:
   - solo la automatización «Bienvenida del coach»;
   - una campaña a «Todos los coaches»: 14 en total, 1 elegible y ningún atleta;
   - «Activar pausa global» y «Guardar límites».
4. **Coach Evolución:** no tiene «Campañas» en el menú ni en Ctrl+K.
5. `node tools/review/with-review-keys.mjs tools/review/f8-visual-review.mjs cleanup`: detiene el servidor, borra solo esa
   corrida, restaura los ajustes y compara con la instantánea.

Con el procesador apagado, una campaña programada se queda en «Programada»: es lo esperado.


- **Activar (solo en simulación en este lote):** secretos de Vault y luego `processing on --execute`. El instalador lo
  impide sin Vault 2/2, sin el trabajo de cron, sin las 3 funciones o sin `GENESIS_APP_ORIGIN`.
- **Detener:**
  - pausa global en el Centro de mando (escaneo, procesador y cron se paran; lo pendiente espera);
  - `processing off`;
  - o `cron.unschedule('genesis-email-every-minute')`.
- **Envío real:** NO en este lote. Requiere un cambio de código revisado (`LIVE_ALLOWED_PROJECT_REFS`), la migración que
  admita `live`, un proveedor y un dominio verificados y su propia ventana con un buzón autorizado.
  Ver `docs/EMAIL_DELIVERABILITY_CLOUDFLARE_CHECKLIST.md`.

## H. Limitaciones

- El procesador queda apagado en revisión: las automatizaciones y campañas no avanzan hasta encenderlo con `processing on`.
- La entrega real, los rebotes y las quejas reales no se han probado: solo simulación y webhooks firmados con un secreto de
  prueba.
- No hay historial de asignaciones. La categoría de F6 sin ámbito no autoriza a ningún coach (decisión conservadora).

## I. Reversión

- **Revisión:** ver D.
- **Docker:** `scripts/lab/f8-migration-cycle.mjs` prueba la reversión con y sin datos (archivo y recuperación).
- **Interfaz:** revertir los commits F8.2 y F8.1. «Hoy» no depende de F8.

## J. Commits (locales, sin push)

| Commit | Contenido |
|---|---|
| `29b5917` F8.1 | Servidor, funciones, utilidades compartidas, suite, unitarias del motor, laboratorio y E2E |
| `9ea33f2` F8.2 | Interfaz y sus pruebas |
| `c27caad` F8.3 | Arnés de navegador, escala, instalador de revisión, aceptación alojada y semilla |
| `07a937e` F8.4 | Arnés del navegador: oclusión X.* y capturas sin el efecto del lienzo ampliado |
| `0d6fd82` F8.5 | Documentos y evidencia del lote presentado |
| `adcf751` F8.6 | Arnés de aceptación alojada: mínimo de E.13, huella de preferencias en E.04/E.05 y E.14 (ningún proveedor) |
| `c7b0417` F8.7 | Herramienta de revisión visual de «Campañas» |
| `94b277f` F8.8 | Resultado en revisión: informe, checkpoint, evidencia, mapa y continuidad |
| F8.9 | Aceptación visual de Diego y comprobación del estado de revisión |

## K. Resultado en revisión (10 dic 2026, 09:56–10:50 UTC)

Evidencia en `docs/audits/f8-december/review/`.

**Instalación, en el orden de D**

| Paso | Resultado |
|---|---|
| Antes de aplicar | sha256 de las dos migraciones y árboles de las tres funciones y `_shared` iguales a D; catálogo base exacto; historial 108; 0 cuentas `f0-*` |
| `rehearse` | correcto y revertido |
| `apply` y `register` | huella `f8` de Docker exacta; historial **108 → 110** |
| Datos previos | **75 tablas sin cambios**, también al terminar todas las pruebas; solo aparecen las 15 de F8 y su trabajo de cron |
| Funciones | las tres activas; el código descargado de revisión es idéntico a `07a937e` (16/16 archivos) |
| Secretos persistentes | Vault 2/2 y `GENESIS_APP_ORIGIN` |

**Pruebas, en serie**

| Prueba | Resultado |
|---|---|
| Suites SQL, cada una en una transacción revertida | F8 69/69 · F0 117/117 · F1 30/30 · F2 107/107 · F3 74/74 · F4 92/92 · F5 119/119 · F6 93/93 · D13 12/12 · EVAL 125/125 · F7 133/133 · F7.6 50/50 (hallazgo 8) |
| Aceptación alojada | **22/22** (`f8r3fdeb6`); la primera corrida, 20/21 por el umbral de E.13 (hallazgo 7) |
| Navegador | **120/120** (`df7846`), 0 peticiones a producción |
| Herramienta de revisión visual | recorrido de los tres papeles y limpieza sin diferencias (`f8v8e1b39`) |

**Lo que pidió comprobar Diego**

| Punto | Resultado |
|---|---|
| Intentar activar `live` | bloqueado: con `EMAIL_DELIVERY_MODE=live` la función responde `sandbox`, `liveBlocked` y `PROJECT_NOT_AUTHORIZED` (P.05, E.12); la base solo admite `sandbox` |
| Cero llamadas a proveedores | los 9 envíos de la corrida por el transporte de simulación, 0 por otro transporte y 0 filas en live (E.14); el espía de red en Node, 0 llamadas externas (E.12); sin clave de proveedor |
| Insignia → tarea programada → correo simulado | el cron real encoló y despachó la insignia nueva: `SANDBOX_LOGGED` (E.02) |
| Abrir el enlace de baja | no cambia nada: preferencias, historial y supresión idénticos, token sin usar (E.04; navegador U.describe) |
| POST autorizado | aplica la baja de ese coach, omite lo pendiente (`CONSENT_REVOKED`) y es idempotente (E.05; navegador U.apply) |
| Tokens de baja fuera de la evidencia | 0 en los archivos de evidencia y en las salidas locales; 0 en la salida de las funciones. La pasarela de Supabase sí registra la URL de un clic (hallazgo 4) |

**Estado final:** procesamiento de F8 apagado, sin pausa y en simulación; cola, campañas, reglas, permisos, supresiones y tokens a
0; secretos temporales `EMAIL_WEBHOOK_SECRET` y `EMAIL_DELIVERY_MODE` retirados; 0 cuentas `f0-*`; las 19 cuentas QA previas
y el procesador de F7.6, como estaban.

## L. Aceptación visual (10 dic 2026)

Diego aprobó visualmente F8 en `94b277f`. La aceptación no autoriza `develop`, push, publicación ni envíos reales.

Comprobación de revisión al registrarla (15:17 UTC, solo lectura; `docs/audits/f8-december/review/accepted-state.txt`):

| Punto | Resultado |
|---|---|
| Datos temporales | no quedaba nada por borrar: ninguna corrida visual abierta (la última, `f8v8e1b39`, ya se había limpiado), 0 cuentas `f0-*`, 0 campañas, 0 reglas, 0 permisos, 0 envíos en cola y 0 tokens de baja |
| Copia local | sin archivo de accesos y con el puerto 5334 libre |
| Procesador de F8 | **apagado**, sin pausa global y en `sandbox`. El cron sigue programado y sale sin hacer nada (320 ejecuciones, 0 fallidas) |
| Datos previos | 75 tablas iguales a la instantánea anterior a la instalación; las 19 cuentas QA previas, intactas |
| Catálogo | `f8` exacto, historial 110 |

## M. Publicación en producción, en sandbox

Diego autorizó el 10 dic 2026 publicar F8 en la URL oficial con `sandbox` forzado y el procesador apagado. Fuera del encargo: el
proveedor, el dominio remitente, DNS, los envíos reales y encender el procesador. Evidencia en
`docs/audits/f8-december/publication/`. Horas en UTC.

**M.1 Base.**
- `develop` = `f8-closed` = `1984612`. `origin/main` = `d6c3bbd` = lo que sirve Cloudflare, ya contenido en `develop`.
- Rama `release/fase-8-20261210` desde `1984612`, en el worktree `C:\Users\diego\genesis-f8-prod` (CLI enlazado a producción).
- Frente a lo aceptado en `94b277f` no cambia ni un archivo de `src/`, `public/`, `supabase/` o dependencias: la rama añade solo
  las herramientas de la salida, los arneses sobre la copia y los documentos.

**M.2 Lote de producción** (`tools/release/batch-f8.mjs`; los instaladores de revisión no se usan).

| Orden | Versión | sha256 | sha256 de la reversión |
|---|---|---|---|
| 1 | `20261210010000_genesis_f8_email_engine` | `8de5e838b599f37da6f909a3586c8c1e05481cbb1d6e970db197d720f0cbcb75` | `e439ef07987e172b09674b620a9cd9780d092b6b096b93b47f0da2adcc813a05` |
| 2 | `20261210010100_genesis_f8_email_dispatch` | `dd2e5377adb0a3661b097dc899d753ed85f04244e3c72ebe1ff19feb5279f4a3` | `5497de044f33ed6aa7bb2c913929a66ac1b11307ca80f2653291a5b760953717` |

| Función o dependencia | Árbol de Git |
|---|---|
| `genesis-email-dispatch` | `f5237f92657c309bcfb89b479acd57c4e62eb8ea` |
| `genesis-email-unsubscribe` | `6788c1d6dd5009dc9d531dcb3ee9b139d2c52347` |
| `genesis-email-webhook` | `7ce98c0d4e6609e38a3ef40d72a0916b81717cc2` |
| `_shared` | `ba0a8ab69c6303c9272d73a4d74f4ca449107622` |

Las cinco funciones que ya están en producción tienen el mismo árbol en `main` y en la rama: no se vuelven a desplegar.

| Configuración | En esta salida |
|---|---|
| Cron `genesis-email-every-minute` | lo crea la segunda migración; con F8 apagada sale sin leer Vault ni llamar a nadie |
| `GENESIS_APP_ORIGIN` | no existía en producción; se fija en `https://genesis-os.diegoenrique1122.workers.dev`. La herramienta se detiene si encuentra otro valor |
| Vault `genesis_email_url` y `genesis_email_key` | **no se crean**: solo hacen falta con el procesador encendido, y sin ellos el cron no puede llamar a la función |
| `EMAIL_DELIVERY_MODE`, `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_WEBHOOK_SECRET`, `GENESIS_FUNCTIONS_PUBLIC_URL` | **no se crean**. Sin secreto, el webhook responde 503 |

**M.3 Preflight de solo lectura** (15:39): **APTO**, 16/16.
- Historial 102, última `20261209200100`; catálogo = estado final de la Fase 7; nada de F8.
- Cinco funciones de la Fase 7 activas; cron de push y de borradores con 60 ejecuciones correctas cada uno en la última hora.
- Procesador de F7.6 activado, 0 tareas fallidas. 14 cuentas, 14 atletas, 2 coaches, 5 programas y 0 cuentas QA.

**M.4 Respaldo y ensayo sobre la copia de producción** (`genesis-restore`).

| Prueba | Resultado |
|---|---|
| Respaldo `prod-f8-20261210` y restauración | 6 archivos íntegros; 76/76 tablas idénticas (1 060 filas) y catálogo idéntico |
| Aplicar → suites → revertir → reaplicar | 1 034/1 034 comprobaciones; 0 tablas previas con datos cambiados; reversión = respaldo; reaplicación con huellas idénticas |
| Procedimiento de producción | historial 102 → 104 → (reversión) 102 → 104, con sus guardas en cada paso |
| Interfaz servida `d6c3bbd` y candidata, con el servidor nuevo | 35/35: panel del coach, «Hoy» y borradores de F7.6 en las dos; ninguna respuesta ≥ 400; la servida no llama a F8 |
| Campañas en la candidata | Coach Élite y Super Admin la abren; Evolución e Ignición no la tienen en el menú, el enlace directo, Ctrl+K ni el servidor; audiencias correctas |
| Extremo a extremo con cron real | 18/18: encola, despacha en simulación, baja y rebote; `live` pedido con una clave ficticia queda bloqueado; 0 llamadas externas; termina apagada |
| Navegador | 120/120: ES/EN, claro/oscuro, escritorio/móvil, baja pública, permisos y accesibilidad; base idéntica al terminar |
| Ciclo con datos | 22/22: revertir con filas archiva las 15 tablas sin borrar nada, conserva las bajas de F6 y reaplicar lo recupera |

Hallazgo del ensayo: la primera pasada dio 1 033/1 034. La comprobación P.23 de F6 suma las vistas de «Hoy» de toda la
plataforma y producción ya tiene uso real. Falla igual en la copia **sin** F8 (23/24) y pasa al apartar esas métricas dentro de la
transacción que siempre se revierte (24/24). No afecta al producto.

**M.5 Orden de la ventana.**
1. PR hacia `main` con la CI en verde.
2. Preflight, respaldo y ensayo nuevos, ligados a la punta del PR.
3. `apply-batch --batch f8 run --execute` (102 → 104).
4. `f8-release`: `app-origin`, `functions`, `source`, `probe` y `watch`.
5. Merge commit, despliegue de Cloudflare y verificación de lectura.

**M.6 Cómo deshacerlo sin tocar F7.6** (`tools/release/f8-release.mjs`; ensayado en la copia). En este orden, y solo hasta donde
haga falta:

| Qué | Cómo | Qué conserva |
|---|---|---|
| Interfaz | volver al Worker anterior en Cloudflare o revertir el merge | todo el servidor; `d6c3bbd` funciona con el servidor de F8 (M.4) |
| Procesador | ya está apagado; `processing off --execute` lo asegura | todo |
| Cron de F8 | `revert dispatch --execute` retira el trabajo, su función y la versión `20261210010100` | cola, ajustes, permisos y bajas |
| Funciones de F8 | `npx supabase functions delete genesis-email-dispatch --project-ref kfcprkjhlcimdfcxputm`, y lo mismo con `genesis-email-unsubscribe` y `genesis-email-webhook` | las cinco funciones anteriores |
| Motor completo | `revert all --execute` | con filas, todo F8 queda en `private.f8_archive_*` y reaplicar lo recupera; las preferencias y bajas de F6 no se tocan |

- La reversión comprueba en la misma transacción que las preferencias de F6 y los trabajos de cron de push y de borradores quedan
  idénticos, y que el catálogo vuelve al estado ensayado. Si algo difiere, no confirma nada.
- Mientras exista un correo entregado con enlace de baja, `genesis-email-unsubscribe` debe seguir desplegada. En sandbox no hay
  ninguno.
- Reaplicar después de revertir **con filas** exige un respaldo y un ensayo nuevos: las tablas archivadas cambian el catálogo y
  `apply-batch` se niega a seguir con las huellas anteriores (`copy/revert-with-rows.txt`).
- `GENESIS_APP_ORIGIN` solo lo lee `genesis-email-dispatch`; puede quedarse o retirarse sin efecto en lo demás.

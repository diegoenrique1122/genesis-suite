# Reporte de cierre · F1 del lote de actualización: objetivos, imágenes y rendimiento

Fecha: 1 y 2 de diciembre de 2026 (UTC) · Rama `feat/fase-1-goals-storage` (local, sin publicar) · Copia de trabajo `C:\Users\diego\genesis-f1`

> **Numeración.** Esta F1 es la del lote de actualización de diciembre de 2026. No es la F1 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md` («Núcleo, seguridad y ciclo de cuentas»). Las correspondencias están en la sección B.

## Estado: F1 CERRADA EN REVISIÓN

| Criterio | Estado | Evidencia |
|---|---|---|
| Bloques A, B y C implementados o resueltos por evidencia | **Cumplido** | Secciones D, E y F |
| Migraciones instaladas y registradas en revisión | **Cumplido** | `20261201222303` y `20261201225919`; historial 84 → 86 (H) |
| Pruebas posteriores sobre la instalación | **Cumplido** | F1 30/30, F0 117/117, fotos 13/13, E2E F1 32/32 y alta 27/27 (G) |
| Regresión acumulada y `npm run verify` | **Cumplido** | `verify` exit 0 (51 unitarias), F0 y fotos sin cambios (G) |
| Limpieza y conservación de datos | **Cumplido** | 46/46 tablas idénticas antes y después de instalar y de todos los E2E (I) |
| Informe y commits | **Cumplido** | Este documento, `docs/F1_CHECKPOINT.md` y 10 commits locales (C) |

**Nada está publicado:**
- sin push, PR, merge, despliegue ni Netlify;
- `main` y `develop` no se tocaron (`develop` es una rama local creada en F1);
- producción (`kfcprkjhlcimdfcxputm`) no se consultó ni se modificó.

---

## A. Base Git efectiva y relación con F0 y la corrección de fotos

- **Base:** `b1d00cacdd17ada27018131ff27a317602c46cb5`, el merge del PR #3.
  - Padres: `2eb55d3` (main anterior) y `ffefafa` (candidata). Su árbol es idéntico al de `ffefafa`.
  - Contiene F0 (`20261130160000`, sha256 `3429656f…`) y la corrección de fotos opcionales (`20261130170000`, sha256 `523ec036…`).
- **`develop`:** no existía ni en local ni en el remoto. Se creó localmente desde `b1d00ca`, y `feat/fase-1-goals-storage` sale de ella.
- **`chore/fase-0-test-harness`** (`8d0898c`) no se usó como base, porque le falta la corrección y la integración final.
- **Netlify no publicó `b1d00ca`** (créditos): `main` no es el paquete servido. F1 no cambia eso.
- **Instrucciones:** no hay `AGENTS.md` (ni en el repositorio ni en el perfil). Se aplicó `CLAUDE.md`. El encargo de F1 sustituye su paso de «plan y esperar aprobación».
- **Otras copias de trabajo y sesiones:** no se modificaron.
  - `genesis-suite` (enlazada a producción): solo se usó para leer Git.
  - `genesis-candidata`, `genesis-f0`, `genesis-release-prod`: sin cambios.

## B. Alcance implementado, exclusiones y correspondencia con el mapa histórico

| Bloque F1 | Implementado | Correspondencia con `GENESIS_MASTER_ROADMAP_2026_11.md` |
|---|---|---|
| A · Cuatro rutas de objetivo | Contrato central, servidor, alta, cambio de objetivo, ficha, editor del coach, El Arquitecto, encuesta, reevaluación, propuesta semanal y exportación | F1.2 (alta), F4.1 (objetivos), F5.4 (encuesta y objetivos), «Actualización de producto · 28 nov» (cambio de objetivo) |
| B · Compresión de fotos del atleta | Fotos iniciales, progreso y comidas | Decisión «Compresión en cliente» y F6.3/F6.4, **solo la parte de compresión** |
| C · Índices con evidencia | Un índice añadido y cuatro descartados con evidencia | Sin subfase directa; sirve a F9.2 (avisos) y F11.3 (escalabilidad) |

**Fuera de alcance**, a propósito:
- retención, purgas, ZIP o borrados (las reglas actuales no cambian);
- logos y avatares del coach;
- soporte HEIC garantizado;
- compuertas de Trainer Pro V2 e invitación nominal (siguen ausentes);
- cambios de RLS;
- paginación del chat (hallazgo en F.4).

## C. Archivos, migraciones y commits

**Commits** (todos locales, sobre `b1d00ca`):

| Commit | Contenido |
|---|---|
| `fbff9b4` F1.0 | Laboratorio `genesis-f1` (54480–54489), selección de laboratorio con `GENESIS_LAB`, `with-review-keys`, checkpoint y línea base |
| `73dbb4f` F1.A1 | Migración del contrato de objetivos con su reversión, suite SQL F1 y ciclo |
| `827f325` F1.A2 | `goalContract.js`, `legacyMacros.js` y consumidores; 14 pruebas unitarias |
| `6e10f61` F1.B | `imageCompression.js` (decisiones puras), `photoCompressionService.js` (navegador), tres puntos de subida, 10 pruebas unitarias y pruebas en navegador real |
| `622b52a` F1.C | Migración del índice con su reversión, `index-evidence.mjs`, suite del índice y ciclos |
| `68c5ae5` F1.H0 | `f1-staging-install.mjs` (instalación y registro verificables); el ejecutor de suites admite varias migraciones |
| `6ca108b` F1.H1 | Checkpoint de la instalación en revisión |
| `5616781` F1.E0 | E2E alojado de F1; la encuesta reabierta muestra el objetivo legible |
| `19db365` F1.E1 | E2E robusto (limpieza garantizada) y herramienta de limpieza por corrida |
| (este cierre) | Informe, mapa, continuidad, checkpoint y evidencias |

**Migraciones nuevas** (no se editó ninguna histórica):

| Versión | Archivo | sha256 (blob de Git, LF) | Reversión (sha256) | Tablas |
|---|---|---|---|---|
| `20261201222303` | `genesis_f1_goal_contract.sql` | `f6ad8ef70df61d0b85a1e3ca24ed77ff52c0412f7285995b5a659ae559534c73` | `9f7d50b8…ed8d0a` | Ninguna: 2 funciones nuevas y 2 parcheadas |
| `20261201225919` | `genesis_f1_notification_activity_index.sql` | `64b5ace7b6790bff021b4ceff0fc098a86ee43fb462cfa1b84de4ebaddcfc6a7` | `fc51fdca…0b0513` | `system_notifications`: un índice; datos sin cambios |

## D. Contrato de objetivos y tratamiento del legado

**Códigos estables.** Las etiquetas solo se muestran; nunca se guardan ni se comparan como identificador.

| Código | ES | EN |
|---|---|---|
| `MAINTENANCE` | Equilibrio / mantenimiento | Balance / maintenance |
| `MUSCLE_GAIN` | Ganancia muscular | Muscle gain |
| `RECOMPOSITION` | Recomposición corporal | Body recomposition |
| `FAT_LOSS` | Pérdida de grasa preservando músculo | Fat loss while preserving muscle |

**Valores heredados.** Son los tres textos exactos que aceptaba el servidor. Se conservan tal cual: no hay conversión masiva.

| Valor guardado | Interpretación | Se muestra como |
|---|---|---|
| `Pérdida de Grasa` | `FAT_LOSS` (inequívoca) | «Pérdida de Grasa» / «Fat loss» |
| `Ganancia Muscular` | `MUSCLE_GAIN` (inequívoca) | «Ganancia Muscular» / «Muscle gain» |
| `Recomposición` | **Ambigua**: no se adivina entre `MAINTENANCE` y `RECOMPOSITION` | «Recomposición (Mantenimiento)», como lo veía el atleta, con la marca «por aclarar» |
| Otro texto | Desconocido | Tal cual, legible |

La aclaración se hace en una **revisión voluntaria** con el flujo de cambio de objetivo que ya existe: lo solicita el coach, el atleta elige uno de los cuatro y el coach lo aprueba. El historial conserva el texto anterior. No se reinicia el alta ni se borran respuestas.

**Servidor** (`20261201222303`):
- `private.genesis_goal_accepted` acepta los 4 códigos y los 3 textos heredados, para que la interfaz anterior siga funcionando.
- `private.genesis_goal_code` devuelve el código solo si la correspondencia es inequívoca.
- Ambas son privadas: no las ejecutan `anon`, `authenticated` ni `service_role`.
- Se parchean en sitio, con anclas exactas:
  - las 3 listas de `validate_athlete_domain_authority`;
  - el SUBMIT de `genesis_goal_change`, que ahora rechaza el mismo objetivo con otro nombre (por ejemplo `Pérdida de Grasa` → `FAT_LOSS`).
- La Edge, el borrador del alta, la encuesta y la reevaluación ya admitían texto libre: no cambian.

**Tres flujos que se distinguen:**

| Flujo | Qué hace |
|---|---|
| Encuesta nutricional | Recoge preferencias y contexto. Su «objetivo» es texto libre y se precarga con la etiqueta legible, nunca con un código |
| Cambio de objetivo | Es el único que cambia el objetivo vigente: propuesta del atleta y aprobación del coach |
| Reevaluación | Es una revisión versionada: añade respuestas sin borrar las anteriores |

**Estimadores existentes, sin fórmulas nuevas.** Mifflin-St Jeor se conserva. Una sola tabla de reglas sirve a los dos motores:

| Código | Mifflin-St Jeor (factor · proteína) | Reparto heredado por kg (P/G/C) | Antes |
|---|---|---|---|
| `FAT_LOSS` | 0,9 · 2 g/kg | 2,5 / 0,8 / 1,5 | «pérdida» (igual) |
| `MUSCLE_GAIN` | 1,1 · 1,8 g/kg | 2,2 / 1,0 / 4,5 | «ganancia» (igual) |
| `MAINTENANCE` | 1 · 1,8 g/kg | 2,2 / 0,8 / 3,0 | El resto (igual) |
| `RECOMPOSITION` | 1 · 1,8 g/kg | 2,2 / 0,8 / 3,0 | Comparte la estimación energética inicial; el objetivo sigue siendo distinto |

**Si el objetivo es ambiguo, desconocido o falta, o si falta un dato**, el resultado es explícito y requiere revisión:
- `available: false`, `requiresReview: true` y un motivo (`GOAL_AMBIGUOUS_LEGACY`, `GOAL_UNRECOGNIZED`, `GOAL_MISSING`, `DATA_MISSING`);
- el borrador deja las cifras vacías y lo explica.

Se eliminó el «70 kg por defecto» del editor del coach. Un dato ausente nunca cuenta como 0.

**Cambio de comportamiento documentado:**
- La propuesta semanal usa ahora el objetivo vigente del **perfil**, no el texto libre de la encuesta.
- En `verify-nutrition-plan-service.mjs`, el fixture que suponía «objetivo no reconocido ⇒ mantenimiento» pasa a usar el código `RECOMPOSITION`; se conserva su aserción y se añade la del caso desconocido.
- El Arquitecto ya no reescribe el objetivo en la recalibración heredada: el campo era de solo lectura y podía escribir «Pérdida de Grasa» por defecto.

**Ningún plan aprobado o vigente se recalcula.** Las macros guardadas se muestran tal cual. Comprobado en SQL (G.6, G.16, G.22) y en E2E (E.2–E.4).

## E. Compresión: resultados y limitaciones por navegador

**Puntos de subida.** Los tres pasan por `preparePhotoForUpload`, y las subidas rechazan cualquier archivo no preparado:
- fotos iniciales del alta;
- fotos de progreso (Disciplina): las tres se preparan antes de subir ninguna;
- evidencia de comidas.

**Logos y avatares:** sin cambios.

**Reglas puras** (pruebas unitarias):
- el tipo real se detecta por los bytes;
- las dimensiones y la orientación EXIF se leen de la cabecera **antes de decodificar**, así que un PNG de 29 bytes que declara 20 000 × 20 000 se rechaza;
- se comprueba la integridad del final del archivo: un JPEG truncado no se decodifica a medias, y los datos tras el fin de imagen se toleran;
- no se amplía nada;
- WebP es la opción preferida, con JPEG verificado como alternativa (por el tipo real del blob);
- MIME, extensión y nombre son coherentes;
- nunca se sube una salida mayor que un original que ya cumple el perfil;
- límites: 30 MB y 60 MP de entrada, 10 MB de salida.

**Perfiles: sin cambios** respecto al mapa (comidas 720 px / 0,65; físico 1080 px / 0,80). La revisión visual de recortes al 100 % no muestra una degradación que lo justifique:
- el físico conserva contornos, definición muscular, sombras y manos;
- en la comida, los alimentos siguen claramente reconocibles.

Los 120–200 KB son una meta de medición, no una garantía. Las salidas medidas quedan por debajo porque el tamaño depende del contenido, y no se degradó la imagen para acercarse a la meta.

**Navegadores reales** (`tools/review/photo-compression-browser.mjs`, Playwright 1.65.2, Windows):

| Navegador | Resultado | Notas |
|---|---|---|
| Chrome 158 | **17/17** | WebP |
| Edge 159 | **17/17** | WebP |
| WebKit (Playwright, Windows) | **17/17** | Esta versión codifica WebP |
| Firefox 159 | **17/17** | WebP |

**Los 17 casos de cada navegador:**
- comida de 4032×3024 → 720×540;
- físico con EXIF de orientación 6 y GPS → vertical de 810×1080, con la marca en su sitio y **sin EXIF ni GPS en la salida**;
- alternativa JPEG forzada (`image/jpeg`, `.jpg`, orientación correcta);
- una foto pequeña no se amplía ni crece;
- un PNG transparente se recodifica, con fondo blanco si va a JPEG;
- se rechazan, con un mensaje claro en ES y EN:
  - un JPEG truncado;
  - un HEIC que el navegador no decodifica;
  - un GIF renombrado;
  - un PNG de 20 000×20 000 píxeles;
  - un archivo vacío;
- camino sin `createImageBitmap` (`<img>`);
- **0 fugas** de ImageBitmap, Canvas y object URLs.

**Fotos reales sin personas**, de Wikimedia Commons, usadas solo en local (fuera de Git):
- «Good Food Display - NCI Visuals Online» (dominio público);
- el Discóbolo del Palazzo Massimo (CC BY-SA 4.0, Livioandronico2013);
- «David von Michelangelo» (CC BY-SA 3.0, Rico Heil).

*Corrección:* los commits `6e10f61` y `5616781` las describían como «de dominio público». En los archivos ya está corregido.

| Foto (perfil) | Original | Chrome / Edge | WebKit | Firefox |
|---|---|---|---|---|
| Discóbolo 3235×5409 (físico) | 5,3 MB | 646×1080 · 23 KB · PSNR 40,2 dB | 28 KB | 27 KB |
| David 1068×2046 (físico) | 1,2 MB | 564×1080 · 28 KB · 37,5 dB | 38 KB | 33 KB |
| Comida NCI 2700×1800 (comida) | 3,1 MB | 720×480 · 56 KB · 28,3 dB (foto muy detallada) | 69 KB | 66 KB |

**Limitaciones** (no se promete lo que no se probó):
- **Safari en iOS/macOS no se probó.** WebKit de Playwright en Windows sí codifica WebP; Safari puede no hacerlo. Ese caso lo cubre la alternativa JPEG, verificada a la fuerza en los cuatro motores.
- **HEIC:** solo si el navegador lo decodifica; si no, aparece un mensaje con la salida (exportar como JPEG). Con `accept="image/*"`, iOS suele entregar JPEG.
- **Original conservado:** solo cuando ya cumple el perfil y recodificarlo pesaría más. En ese caso conserva sus metadatos.
- **Sin dispositivos físicos Android ni iPhone:** solo emulación móvil.

Evidencia: `docs/audits/f1-compression-browser-2026-12-01.json`.

## F. Índices: evidencia, incluidos los descartados

**Método** (`tools/local-lab/f1/index-evidence.mjs`, Docker `genesis-f1`):
- **Datos:** sintéticos, sin datos de producción: 40 coaches Élite, 3000 atletas, 186 000 mensajes de chat, 301 000 avisos, 6000 programas y 1500 cambios de objetivo. Se ejecuta `ANALYZE`.
- **Consultas:** las reales de la app, con el rol `authenticated` y la RLS real.
- **Medida:** `EXPLAIN (ANALYZE, BUFFERS)`; 2 ejecuciones de calentamiento y 7 medidas, mediana. Nunca `enable_seqscan=off`.
- **Coste de escritura:** 5 lotes de 5000 inserciones en una transacción revertida, sin disparadores.
- **Repeticiones:** dos corridas completas y una a menor volumen.

**Corrección del protocolo.** En la primera corrida medí la escritura *antes* de las consultas «después» y con los mismos usuarios. Las tuplas muertas penalizaron las medidas posteriores: la bandeja de control aparecía con +409 bloques y el mismo plan. Se diagnosticó en una misma sesión (469 = 469 bloques con y sin índice). El orden quedó así:
1. `VACUUM ANALYZE` y consultas sin índice;
2. creación del índice y consultas con índice;
3. escritura medida al final, con usuarios dedicados y `VACUUM` entre fases.

Esa primera corrida se descartó.

| Id | Índice candidato | Consulta (origen) | Antes → después (mediana) | Tamaño · escritura | Decisión |
|---|---|---|---|---|---|
| IDX-3 | `system_notifications (created_at desc)` | Actividad del sistema del Super Admin (NotificationCenter) | **5766 → 1,16 ms** y 5723 → 1,18 ms (301 000 avisos); **583 → 1,14 ms** (31 000). 2,1 M → 355 bloques. La bandeja propia (control) no cambia: 768 = 768 bloques | 2,1 MB · +17–36 % por lote de 5000 | **Añadido** (`20261201225919`) |
| IDX-1 | `chat_messages (channel_type, created_at)` | Muro global y sala de coaches (Chat.jsx) | 729 → 697 y 731 → 672 ms; 152 → 136 y 163 → 146 ms | 3,3 MB · +23–32 % | Descartado (×1,0–1,1) |
| IDX-2 | `chat_messages (sender_id, recipient_id, created_at) where PRIVATE` | Conversación privada (Chat.jsx) | 4,12 → 4,12 y 4,22 → 3,83 ms | 8,5 MB · +14–24 % | Descartado (×1,0–1,1) |
| IDX-4 | `athlete_programs (created_by)` | SET NULL al borrar una cuenta | 3,27 → 3,28 y 2,46 → 2,11 ms | 56 KB | Descartado (×1,0–1,2; operación rara) |
| IDX-5 | `athlete_goal_changes (coach_id)` | SET NULL al borrar un coach | 0,51 → 0,50 y 0,54 → 0,50 ms | 32 KB | Descartado (×1,0–1,1) |

**Bloqueo y transacciones.**
- `CREATE INDEX` dentro de la transacción de la migración, con `lock_timeout 5s`. Bloquea las inserciones en `system_notifications` solo mientras se construye: 83 y 77 ms con 301 000 filas en Docker.
- Con los volúmenes actuales de revisión y producción (decenas de avisos) son milisegundos. La migración es atómica por esa razón, no por defecto.
- Alternativa probada para tablas muy grandes: `CREATE INDEX CONCURRENTLY` fuera de transacción (149 ms, `indisvalid = t`), seguido de la aserción de definición y del registro.
- El preflight **no se fía de `IF NOT EXISTS`**: exige que no exista el nombre ni otro índice que empiece por `created_at`. La aserción compara la definición exacta. La reversión solo retira esa definición.

**Hallazgos (sin cambios en F1):**
1. **El muro del chat devuelve el canal completo, sin paginar, y evalúa la RLS fila a fila** (`can_access_global_chat()` por fila). Con 30 000 mensajes tarda unos 700 ms y un índice no lo arregla. Propuesta para su fase: paginar y envolver la comprobación en `(select …)`, previa revisión de seguridad.
2. **La RLS de `system_notifications` también evalúa `is_super_admin()` por fila.** El índice lo hace irrelevante para la consulta medida.
3. **Índices redundantes por prefijo:** `system_notifications (recipient_id)` frente a `(recipient_id, created_at desc)`, y `daily_logs (user_id)` frente a `UNIQUE (user_id, log_date)`. Retirarlos reduciría el coste de escritura. No se retiran sin decisión.

Evidencia: `docs/audits/f1-index-evidence-2026-12-01.json`.

## G. Pruebas: resultados, entorno y fechas

Ejecutadas en F1 entre el 1 y el 2 de diciembre de 2026 (UTC):

| Prueba | Entorno | Resultado |
|---|---|---|
| `npm run verify` (lint, 20 verificaciones, unitarias y build) | Local, en cada commit | exit 0; **51 unitarias** (27 previas + 14 de objetivos + 10 de compresión); localización con 977 textos |
| `git diff --check` | Local | 0 errores |
| Compresión en navegador real | Chrome, Edge, WebKit y Firefox | 17/17 cada uno, más 3 fotos reales sin personas |
| Suite SQL F1 (G.1–G.24 objetivos, X.1–X.6 índice) | Docker `genesis-f1`: ensayo e instalada | 24/24 (ensayo de objetivos) y **30/30** (instalada) |
| Suite SQL F1 | Staging: ensayo revertido antes de instalar e instalada | **30/30** y **30/30** (también al final) |
| Control negativo | Docker, sin la migración | La suite no puede ejecutarse (el contrato no existe) |
| Suites F0 (117) | Docker y staging: línea base, con F1 antepuesta y con F1 instalada | **117/117** en todos los casos |
| Fotos opcionales (13) | Docker y staging: línea base y con F1 instalada | **13/13** |
| Ciclo aplicar → revertir → reaplicar | Docker | Objetivos 12/12, índice 8/8 y completo 3/3, con huella exacta |
| Evidencia de índices | Docker, datos sintéticos | Dos corridas completas y una a menor volumen (F) |
| **E2E F1 alojado** (`f1-hosted-e2e.mjs`) | Staging con Auth, Edge, Storage y RPC reales, Chrome, paquete sin compuertas | **32/32**, corrida `f1850a4a` en `19db365` |
| Alta E2E alojada (regresión de F0) | Staging | Línea base 27/27 (`alta41cd9`, `b1d00ca`); con F1, **27/27** (`altef9f66`) |

**Casos del E2E F1:**

| Caso | Qué se comprobó |
|---|---|
| A | Alta en móvil y español con `MAINTENANCE` y sin fotos: 4 códigos, sin preselección y guardado como código |
| B | Alta en escritorio y en inglés con foto real comprimida: objeto WebP de 646×1080 y 23 KB a partir de 5,3 MB, MIME en Storage = tipo real y `.webp` |
| C | Cambio de objetivo con revisión del coach: la opción idéntica queda deshabilitada, el historial conserva el anterior y la etiqueta es legible. Recalibración heredada sin reescribir el objetivo. Encuesta reabierta con el objetivo legible, sin cambiar el vigente |
| D | Reevaluación: precarga legible, nueva revisión de la encuesta e historial de objetivos intacto |
| E | Atleta heredado: la interfaz anterior sigue dando de alta con «Recomposición». El Arquitecto muestra 2050 kcal sin recalcular. El coach ve «por aclarar» y la nota. Plan y objetivo intactos |
| F | Comida (720×480 WebP) y progreso (3 fotos de 1080 px y el peso) recuperables. El coach Élite carga las 4 fotos desde Storage privado |
| G | 7 perfiles × 4 apps en escritorio y en móvil: 0 discrepancias. Los coaches y el Super Admin reciben el bloqueo; Ignición solo abre Trainer Pro; Evolución, Trainer Pro y El Arquitecto; Élite, las 4 |
| N y Z | 0 peticiones a producción, 0 errores de página y limpieza sin residuos |

**Corridas anteriores del E2E F1:**
- `f1ea2ba2`: un fallo del arnés (rechazo no gestionado) **cortó la limpieza**. Se limpió con `f1-hosted-cleanup.mjs`: 9 cuentas y 1 objeto; quedó en 0 y los datos 46/46 idénticos. El arnés ya garantiza la limpieza.
- `f10d1cc6`, `f1c59f18` y `f128d9ce`: fallos del propio arnés (capa de recalibración y pestaña de la galería), cada una con su limpieza en 0.

No se rebajó ninguna aserción para pasar.

**Evidencia histórica** (no repetida en F1): la concurrencia de F0 en la última plaza (9/9) y la regresión de interfaz de F0 en Docker (58/58).

**Pendiente:** ninguna prueba requerida por el encargo. Las limitaciones están en E y K.

## H. Instalación persistente y registro en staging

Procedimiento con `scripts/lab/f1-staging-install.mjs`, el validado en F0 ampliado con la huella completa:

1. **Estado previo.** El catálogo de staging es **idéntico** al estado base probado en Docker: `132|82|35|43`, funciones `cabaa466…`, políticas `e0995e2c…`, permisos `7fb6269f…`, Storage `e3acb465…`, índices `5ad5aa07…`.
2. **Ensayo en staging**, revertido: F1 30/30 y F0 117/117, con las dos migraciones antepuestas.
3. **Objetivos:**
   - ensayo de la aplicación (revertido);
   - aplicación con el texto del blob de Git (`f6ad8ef7…`);
   - el catálogo resultante es **idéntico** al probado: funciones `4c777849…`, permisos `937be749…`;
   - ensayo del registro y registro de `20261201222303`. Historial: 84 → 85.
4. **Índice:**
   - igual que el paso anterior, con el blob `64b5ace7…`;
   - catálogo idéntico: índices `2b10b329…`;
   - registro de `20261201225919`. Historial: 85 → 86.
5. **Después:** F1 30/30, F0 117/117, fotos 13/13 y datos 46/46 idénticos.

Cada registro inserta **una fila**, solo si se cumplen todas estas condiciones en la misma transacción:
- el texto tiene el sha256 del blob;
- la versión no estaba antes;
- la versión anterior ya está registrada;
- el catálogo es el estado probado.

`apply_migration` del conector no se usó. No se reparó ninguna otra versión. La versión exclusiva de staging `20261128051602 goal_change_owner_guard` no se tocó.

## I. Limpieza y conservación de datos

- **Instantáneas de staging** (`scripts/lab/f0-data-snapshot.mjs`): antes de instalar, después y tras todos los E2E. **46/46 tablas idénticas** en filas y contenido en todas las comparaciones; las migraciones no cambian datos.
- **E2E:**
  - cuentas QA `qa-f1-*-<corrida>@example.com` y `qa-alta-*`;
  - en la limpieza se borran los objetos de Storage (por la API), los avisos por `resource_id`, `audit_logs` y las cuentas; el resto cae en cascada;
  - después se comprueba que quedan 0 cuentas, perfiles, avisos, programas, fotos, diarios, `audit_logs` y objetos.
- **Docker:**
  - la evidencia de índices borra sus 3041 cuentas sintéticas y comprueba que quedan 0 filas en `public` y `private`;
  - el laboratorio `genesis-f1` queda **detenido con su volumen**, con las dos migraciones de F1 aplicadas y sin filas.
- **No se borraron** fixtures ajenos, cuentas de recorridos anteriores ni las 23 cuentas `@example.com` históricas.

## J. Reversión y requisitos para una publicación futura

**Reversión en revisión:**

| Situación | Acción |
|---|---|
| Solo la interfaz | No integrar la rama; si ya está integrada, `git revert -m 1 <merge>`. **Recomendado:** el servidor de F1 sigue aceptando los textos heredados, así que la interfaz anterior funciona con él |
| Índice | `supabase/rollbacks/20261201225919_….revert.sql` y después `delete … where version = '20261201225919'`. Independiente del contrato |
| Contrato de objetivos | **Primero retirar la interfaz de F1** (si no, no podría guardar códigos). Después `…20261201222303_….revert.sql` y `delete … where version = '20261201222303'` |

Si se revierten las dos migraciones, primero el índice y después los objetivos. Es lo probado en el ciclo completo, con huella exacta.

**La reversión conserva:**
- los objetivos ya guardados con código: no se borran para recuperar el catálogo anterior, y el validador anterior solo revisa el campo cuando cambia;
- F0, las fotos opcionales y todos los datos.

**Cuándo un parche hacia delante en vez de revertir:** si ya hay objetivos guardados con código y se quiere seguir aceptándolos, o si el problema está en una etiqueta o en un estimador, que se corrige en el código.

**Para publicar en producción** (no autorizado en F1; requiere «APROBADO PARA PUBLICAR»):
1. **Servidor antes que interfaz.** Con la interfaz nueva y el servidor anterior, el alta con un código fallaría (`invalid goal`).
2. **Plan propio, como el de F0:** preflight, respaldo y ensayo sobre una copia restaurada, huellas propias de producción y registro con `tools/release/register.mjs` o equivalente.
   - Las anclas se verificaron en staging.
   - Si en producción alguna función difiere, la migración se detiene sin aplicar nada.
3. **Antes de publicar:** contar, de forma agregada, los objetivos heredados en producción para preparar las aclaraciones voluntarias.
4. **El índice solo se justifica si hay volumen.** En producción es inocuo: milisegundos de construcción.

## K. Pendientes y decisiones de producto

Sin bloqueos externos. Para decidir:

1. **Fin de la aceptación de textos heredados** en escritura, una vez publicada la interfaz de F1 en todas partes. Hoy se aceptan por compatibilidad.
2. **Aclaración de «Recomposición»:** si se pide de forma proactiva a esos atletas (con un aviso del coach) o solo cuando el coach lo vea. En staging no hay ninguno; en producción no se consultó.
3. **Rendimiento del chat:** paginación y RLS por fila (hallazgo F.1). Fuera de F1.
4. **Índices redundantes** (F.3): retirarlos o conservarlos.
5. **Validación con fotos reales de atletas** en el piloto, con consentimiento, en Safari de iOS y en Android físicos.
6. **Etiquetas ES/EN** de los cuatro objetivos: aceptación de redacción por Diego.

Antes de F2 se espera la revisión de cierre.

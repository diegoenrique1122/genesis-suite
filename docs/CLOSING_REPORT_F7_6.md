# Reporte de cierre · F7.6 de diciembre: borradores automáticos del programa y publicación de la Fase 7

**Estado (9 dic 2026, UTC): INSTALADA Y VALIDADA EN REVISIÓN.**
- Integración local en `develop` (etiqueta `f7-6-closed`) y publicación del lote F6–F7.6: apartado L. Se actualiza en cada
  paso.
- Producción no se consultó durante la implementación ni la validación de F7.6.

| | |
|---|---|
| Base | `develop` = `f7-5-closed` = `29c2a8292caa4b9dc198815c725a2d9495aa99de`. Última publicación: `main` = `1063cd0` (F5), antecesor sin divergencias |
| Rama y copia | `feat/fase-7-6-program-drafts` en `C:\Users\diego\genesis-f7-6`, sin upstream hasta la publicación |
| Código probado | `src/` y `supabase/` = `04617d7` (F7.6.2), sin cambios después. El paquete del navegador se compiló en `0f97ee0` con `src/` limpio (`src_dirty: false`) |
| Herramientas | `7be0c40` (F7.6.3), `0f97ee0` (F7.6.4) y F7.6.5 (arnés, lote de publicación y activación controlada) |
| Revisión | `genesis-f5-review` = `tmavvpogmyhecocmhrtz`: historial 106 → **108**, catálogo `f74` → `f76` |
| Laboratorio | Docker `genesis-f7`: espejo del catálogo de revisión, con Edge Runtime, `pg_cron 1.6.4`, `http 1.6` y Vault |

Diseño e inventario: `docs/F7_6_CHECKPOINT.md`. Evidencia saneada: `docs/audits/f7-6-december/`.

## Criterios del encargo

| Criterio | Resultado |
|---|---|
| **§1** Del cuestionario del atleta a la revisión del coach, con una tarea persistente por servicio en cualquier orden y el navegador cerrado | Sí. Encuesta → programa y programa → encuesta preparan los dos borradores sin ninguna llamada del cliente: Docker J.01–J.04 y revisión S.1–S.3. El navegador del atleta informa su zona y no calcula: 0 `FULFILL` (R1.1) |
| **§2** Nutrición: El Arquitecto F2, F7.4 y EVAL con paridad | Sí. El procesador llama al `FULFILL` de F2 en nombre del atleta (B.6) con el mismo motor. La copia del motor en la función es idéntica salvo el fin de línea, y `npm run verify` lo comprueba. Paridad con el cálculo del navegador (J.11) y de la validación del plan 84/84 |
| Borrador de 7 días; horas desconocidas sin asignar | Sí. La propuesta de F2 genera los días 1–7, y sin horario las comidas quedan sin hora (J.12) |
| Proceso del servidor recuperable y sin duplicados; una tarea tardía no pisa nada | Sí. Arriendo, reintentos con espera y FAILED visible (B.8–B.12); dos procesadores a la vez (J.16); caída a mitad (J.18); revisión nueva y borrador editado (B.9, C.5, E.5) |
| Faltan datos o alergia no clara: se dice el motivo | Sí. Objetivo, zona, alergia y campos de entrenamiento: B.2, B.13, B.16–B.20, J.07, J.08, J.10, R4.1 |
| Borrador, aprobado y vigente, separados | Sí: E.1, E.4 y R1.13 (aprobado hoy, rige desde mañana; el atleta ve «programado») |
| **§3** Entrenamiento: catálogo y editor de Trainer Pro, semana editable y reglas deterministas versionadas con explicación | Sí. `training-rules/2026-12-v1`: semana con descansos, «Por qué este reparto» y paridad con el motor de `src` (J.13). Editar y guardar (R1.8). El atleta la ve en Trainer Pro (R1.12) |
| Carga inicial a criterio del coach | Sí: «La carga inicial no se fija: la decides tú» |
| Evolución y Élite aprueban; Ignición solo lee; sin V2 | Sí. C.3, E.7 y R3.1 (Ignición: solo lectura, el servidor rechaza aprobar). Probado con el paquete sin banderas (V2 e invitaciones apagadas) |
| **§4** «Hoy»: estados por servicio y apertura en el punto exacto | Sí. Una tarjeta `PROGRAM_DRAFT` por atleta, con su estado por servicio («En preparación», «Listo para revisar», «Faltan datos», «Requiere revisión») y un botón por servicio hacia su borrador (D.1–D.3, R1.2–R1.7, R4.1) |
| Detalle; Editar, Pedir aclaración y Aprobar | Sí. Detalle con respuestas usadas, resumen o semana, explicación, cambios pendientes y plan actual (R1.4, R1.7). Editar (R1.8). «Pedir aclaración» abre el chat con un borrador editable y no envía nada (R1.7b). Aprobar con confirmación (R1.5, R1.9) |
| Aprobación explícita por plan, con quién, qué versión y cuándo | Sí: `private.program_draft_approvals` (E.1, E.2, R1.10) |
| Sin tarjetas duplicadas; clics medidos | Sí. La tarjeta sustituye a la PROPOSAL (D.1, J.15) y desaparece al aprobar los dos (R1.11). **3 clics por plan** desde «Hoy» (Revisar → Aprobar → Confirmar); editar y guardar suman 2 |
| ES/EN, móvil, contraste, marca y rendimiento de «Hoy» | Sí. R2.1–R2.4 en inglés y en móvil. Contraste ≥ 4,5:1 en 6 superficies (mínimo 5,68:1). Marca intacta. «Hoy» a 105/149 atletas: p95 HTTP 336/281 ms (G) |
| **§5** $0 y operación documentada | Sí: misma infraestructura (pg_cron, http, Vault y Edge). Operación en I |
| Pruebas pedidas (órdenes, paridad, restricción, alergia, faltan datos, variaciones, reintentos, concurrencia, caída, revisión nueva, bajada de plan, reasignación, abrir/editar/aprobar, vigencia, ajeno e Ignición, regresiones, rendimiento, verify, diff --check, reversión, comparación de datos y limpieza) | Sí. D (laboratorio), E (revisión) y F (navegador). Restricción: J.05 (lácteos). Bajada de plan: E.7. Reasignación: E.8. Variaciones de entrenamiento: unitarias y suite |
| Aplicar → probar → revertir → reaplicar; documentar con el SHA de la candidata | Sí. Ciclo 21/21 en Docker; ensayo en revisión (aplicar → huella → registrar → revertir → base exacta) antes de aplicar; SHA en la cabecera |
| **§6** Cierre, integración y publicación F6–F7.6 | Apartado L |

## A. Alcance y entornos

- **Se hizo:**
  - implementación (F7.6.1–F7.6.2) y herramientas (F7.6.3–F7.6.5);
  - laboratorio completo en Docker;
  - en revisión:
    - instalación y registro de las dos migraciones;
    - función `genesis-program-drafts` y secretos de Vault;
    - procesamiento activado;
    - suites y regresiones;
    - recorrido en el navegador;
    - ensayo de la activación de la ventana.
- **No se hizo:** reiniciar atletas reales, activar banderas, programar la purga de fotos ni empezar F8.
- **Datos QA:**
  - todas las cuentas de prueba son sintéticas (`f0-*@example.test` en las suites y `qa-f76-*@example.com` en el navegador);
  - se borraron con todo lo suyo;
  - limpieza comprobada por recuento y por instantánea.
- **Ejecución:** los arneses alojados se ejecutaron en serie. El navegador solo habló con la app local (paquete de esta copia,
  compilado contra revisión) y con revisión: 0 peticiones a producción en todas las corridas (N.0).

## B. Inventario de partida

Resumen en el checkpoint. El hueco que cierra F7.6:
- **Nutrición.** La propuesta de F2 la calculaba el navegador. Si el atleta cerraba antes de `FULFILL`, quedaba `PENDING`
  hasta que alguien volviera a abrir la app.
- **Entrenamiento.** No existía preparación automática (F7.5, D4).

## C. Diseño

El checkpoint (D1–D12) detalla el diseño. Decisiones clave:
- **Un único preparador, en el servidor.** Con el procesamiento activado, el navegador ya no calcula. Con él apagado, todo
  sigue como en F2, y las tareas esperan.
- **El procesador solo prepara.** Nunca aprueba, activa, envía, avisa ni borra:
  - en nutrición deja una versión en BORRADOR, del atleta, por el `FULFILL` de siempre;
  - en entrenamiento deja un borrador aparte, `private.training_plan_drafts`.
- **Solo eventos nuevos.** Instalar o activar no crea tareas: no hay relleno de la cartera.
- **Aprobación explícita y separada por plan**, con registro.
- **Operación existente:** `pg_cron` cada minuto + `extensions.http` + Vault + función Edge con la clave secreta. Coste
  adicional $0.

Migraciones (aditivas, con reversión que archiva las filas de F7.6):
- `20261209200000_genesis_f7_6_program_drafts`:
  - crea cinco tablas en `private`;
  - añade disparadores en `private.nutrition_survey_answers`, `public.athlete_programs`,
    `private.protocol_reassessment_requests`, `public.athletes_profile` y `private.nutrition_proposals`;
  - añade tres RPC;
  - redefine las tarjetas de «Hoy» y la restricción de categorías de `private.triage_decisions`.
- `20261209200100_genesis_f7_6_program_drafts_dispatch`: el disparo y el trabajo de cron.

## D. Laboratorio (Docker `genesis-f7`)

| Prueba | Resultado | Evidencia |
|---|---|---|
| `npm run verify` (eslint, scripts, unitarias y compilación) | 371/371 | `lab/verify.txt` |
| Suite SQL `f76`, texto final | 50/50 | `lab/f76-suite.txt` |
| Suite `f76` con el texto anterior a la corrección del CASE | 49/50 (A.7b falla, como debe) | `lab/f76-suite-old-text.txt` |
| Ciclo aplicar → probar → revertir → reaplicar, con y sin filas (21:47 UTC) | 21/21 | `lab/migration-cycle.json` |
| E2E con cron, Vault, http, Edge Runtime y RPC reales (21:48 UTC) | 25/25 | `lab/drafts-e2e.txt` |
| Paridad de la validación del plan (PostgreSQL ↔ navegador) | 84/84 | `lab/plan-issue-parity.txt` |
| Escala de «Hoy» a 105 y 149 atletas (22:24 UTC) | 11/11 | `lab/scale.txt`, `lab/scale.json` |
| Regresiones con F7.6 (texto final) | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, EVAL 125 | `lab/regressions-summary.txt` |
| F5, F6 y F7 en el laboratorio | Mismas comprobaciones fallidas con y sin F7.6 (entorno del laboratorio): F5 93/119, F6 60/60 + 1 error de la suite, F7 132/133. En revisión pasan (E) | `lab/regressions-base-summary.txt` |

El E2E recorre:
- los dos órdenes;
- solo nutrición con restricción de lácteos (ningún alimento con lácteos);
- solo entrenamiento;
- entrenamiento sin respuestas;
- alergia no reconocida;
- limitación declarada;
- sin zona horaria;
- paridad de nutrición y de entrenamiento;
- horas desconocidas;
- perfil intacto;
- «Hoy» con una tarjeta por atleta;
- dos procesadores a la vez (12 tareas, cada una una vez);
- respuestas de la función sin identificadores;
- caída a mitad del trabajo;
- detalle del coach, coach ajeno y aprobación por plan.

La suite `onboarding` no tiene el formato del ejecutor `f0-sql` (un solo archivo sin arnés). Se ejecuta en el ensayo del
lote de publicación (`rehearse-batch`).

## E. Revisión: instalación, suites y regresiones

**Secuencia de instalación** (`scripts/lab/f76-staging-install.mjs`, 9 dic, 22:04–22:10 UTC):
1. `status` (catálogo `f74`, historial 106) y `snapshot save` (22:04:01, 70 tablas).
2. **Primer `rehearse`: detenido sin cambios.** La guarda «sin filas de F7.6» del instalador citaba una tabla aún inexistente y
   PL/pgSQL la planificó entera (42P01). La transacción se revirtió completa.
3. Corrección F7.6.4 (`0f97ee0`), con una consulta dinámica.
4. **Segundo `rehearse`: correcto.** En una transacción revertida: aplicar (huella `f76` = Docker), registrar y revertir
   (huella base exacta), con las filas previas intactas.
5. `apply --execute` y `register --execute`: historial 108.
6. Función `genesis-program-drafts` v1 desplegada (`--no-verify-jwt --use-api`).
7. Sonda de la función: 401 sin clave o con la publicable, 405 con GET y 200 con la secreta (0 reclamadas).
8. Secretos de Vault 2/2 y procesamiento activado sin crear tareas.

**Suites en revisión** (una transacción revertida cada una):

| Suite | Resultado |
|---|---|
| `f76` (con el procesamiento apagado para A.0 y vuelto a activar) | 50/50 |
| F0 · F1 · F2 · F3 · F4 | 117/117 · 30/30 · 107/107 · 74/74 · 92/92 |
| F5 · F6 · D13 · EVAL | 119/119 · 93/93 · 12/12 · 125/125 |
| F7 | 132/133: CA.38 es el fallo de calendario de base documentado en F7.4 (H.2), igual sin F7.6 |

**Estado final de revisión** (22:37 UTC, `review/final-state.txt`):
- catálogo `f76` e historial 108;
- 0 cuentas QA residuales;
- **las 70 tablas previas sin cambios** frente a la instantánea anterior a la instalación;
- tablas de F7.6 vacías, salvo la fila de ajustes;
- un solo trabajo de cron nuevo;
- secretos 2/2;
- procesamiento **ACTIVADO**, que es el estado previsto para producción.

## F. Recorrido en el navegador (revisión)

`tools/review/f76-drafts-browser.mjs`. Corrida final `f7693769c` (22:32 UTC): **31/31**, paquete de `0f97ee0` con `src/`
limpio (`review/browser-run4.txt`, `review/browser-report.json`).

| Recorrido | Qué comprueba |
|---|---|
| S.1–S.5 | El servidor prepara con los navegadores cerrados (R1 en un disparo del cron). Hay una tarea vigente por servicio, sin duplicados ni fallidas |
| R1 (ES, escritorio, coach Élite) | Encuesta en la interfaz sin cálculo en el navegador. «Hoy» muestra una tarjeta «Listo para revisar» con un botón por servicio. Cada botón abre el borrador exacto. «Pedir aclaración» deja un borrador en el chat sin enviar. Se edita y guarda la revisión 2 y se aprueba cada plan en 3 clics, con registro por plan. La tarjeta desaparece. El atleta ve en Trainer Pro la rutina con la edición del coach, y su nutrición «programada» porque rige desde mañana |
| R2 (EN, móvil, coach Evolución) | Textos en inglés. «Needs review» con el motivo de la limitación. Aprobación en 3 clics. El atleta ve su rutina |
| R3 | Coach bajado a Ignición: solo lectura, y el servidor rechaza aprobar |
| R4 | «Faltan datos» nombra los cuatro campos, y «Pedir los datos que faltan» abre la evaluación existente sin enviarla |
| R5 | Coach ajeno: sin panel y FORBIDDEN |
| A.1 | Contraste en 6 superficies (tarjeta, nutrición, entrenamiento ES/EN móvil; tema oscuro y claro): 0 fallos; mínimo 5,68:1, sin desbordes |
| N.0 / L.1 | 0 peticiones a producción ni a otros hosts y 0 errores de página. Limpieza = 0, incluidos mensajes de chat, tareas, borradores, aprobaciones, zonas, decisiones y propuestas |

**Medidas:**
- **Clics:** nutrición 3, entrenamiento 3 (+2 si se edita) y móvil 3.
- **«Hoy» en revisión:** tarjeta encontrada en 1,2–1,7 s desde la navegación; la RPC tardó 211–335 ms en las corridas.
- **Preparación tras la encuesta:** entre 11 y 58 s en las cuatro corridas; depende del siguiente disparo del cron.

**Corridas previas:**
- Las corridas 1 (28/30), 2 (29/30) y 3 (30/30) fallaron solo por el arnés (H.4–H.5). La 4 añade la comprobación de
  «Pedir aclaración».
- Capturas: `review/*.png` (cuatro, solo cuentas sintéticas).

## G. Rendimiento de «Hoy» (Docker, texto final, 15 lecturas por medida)

Peor caso: una tarjeta `PROGRAM_DRAFT` por atleta.

| Atletas | SQL mediana / p95 | HTTP mediana / p95 | Mismo «Hoy» con los cuerpos de F5 (SQL mediana / p95) | 1.ª página |
|---|---|---|---|---|
| 105 | 198,5 / 245,5 ms | 212,0 / 336,2 ms | 174,6 / 203,2 ms | 25 tarjetas, 17 389 B; 288 abiertas en 12 peticiones |
| 149 | 183,0 / 199,0 ms | 195,9 / 280,8 ms | 174,5 / 266,3 ms | 25 tarjetas, 17 394 B; 415 abiertas en 17 peticiones |

- Coste de la tarjeta nueva: +8 a +24 ms de mediana en SQL, dentro del ruido de una medida a otra.
- El atleta 150 se rechaza (tope de F0).
- Los índices de F4 siguen justificados.
- Recorrido completo sin duplicados ni N+1.

## H. Hallazgos y observaciones

1. **Orden de evaluación al encolar entrenamiento (corregido en F7.6.1).** El WHERE podía llamar a `jsonb_array_length` sobre
   una rutina heredada que no es lista; lo detectó la regresión F1. Un CASE fija ahora el orden, y A.7b lo prueba: con el
   texto anterior falla, 49/50.
2. **Guarda del instalador (corregido en F7.6.4).** Ver E, paso 2. Revisión no cambió.
3. **Copia del motor.** `engine-sync` normaliza el fin de línea y el salto final, que `git diff --check` señalaba en la copia.
4. **K0 del arnés (corregido en F7.6.5).** «sb_secret_» aparece como texto en supabase-js. K0 usa ahora los patrones de clave
   real o JWT de `service_role`.
5. **R1.13 del arnés (corregido en F7.6.5).** F2 empieza la propuesta el día local siguiente, así que el atleta ve
   «programado», que es lo correcto. Además, la lectura semanal nombra la versión seleccionada en `selected_version_id`
   aunque aún no rija. La comprobación compara ahora `effective_plan.version_id`.
6. **O1 · observación de F5, anterior a F7.6, sin corregir aquí.** El panel de entrenamiento del coach («Objetivo y contexto
   energético → Plan vigente hoy») muestra las kcal de la versión seleccionada aunque empiece mañana.
   - Causa: `private.genesis_nutrition_effective_version_id` vuelve a `active_version_id` sin mirar `starts_on`. La lectura
     semanal sí calcula VERSION_SCHEDULED.
   - Efecto: como mucho un día, tras la primera aprobación de un plan.
   - Propuesta: un ajuste de F5 en un lote aparte.
7. **Marca flotante en móvil.** La firma «Powered by GENESIS OS» (F7.2b) es fija abajo a la izquierda y tapa lo que pasa por
   debajo al desplazarse. F7.6 no la cambió.

## I. Operación

- **Estado:**
  - `node tools/release/f76-activate.mjs --ref <ref> status`: historial, objetos, trabajo de cron, secretos (sin valores),
    procesamiento, tareas por estado y motivo, borradores, aprobaciones, zonas y funciones;
  - en revisión, también `node scripts/lab/f76-staging-install.mjs status`.
- **Apagar o encender:** `f76-activate.mjs --ref <ref> processing off|on --execute [--watch 130]`.
  - Apagado, las tareas se conservan y el navegador vuelve a calcular como en F2.
  - Encender exige los secretos 2/2, el cron activo y la función desplegada.
- **Secretos:** `f76-activate.mjs --ref <ref> secrets --execute`.
  - Guarda la URL del propio proyecto y su clave secreta. La clave se pide al CLI y queda en memoria.
  - Se repite si se rota la clave secreta.
- **Sonda:** `f76-activate.mjs --ref <ref> probe`.
  - Da 401/401/405 en las dos funciones.
  - Con el procesamiento apagado, el procesador responde 200 sin reclamar.
  - No pide nunca DRY_RUN ni EXECUTE a la retención.
- **Fallos:**
  - Una tarea FAILED aparece en «Hoy» como «Requiere revisión (fallo de preparación)». El coach la reintenta desde el
    borrador (RETRY).
  - Una zona horaria desconocida queda «Faltan datos: zona horaria» hasta que el coach la confirma (CONFIRM_TIME_ZONE).
- **Límites:**
  - lote de 8 tareas por llamada y presupuesto de 25 s;
  - arriendo de 120 s;
  - 5 intentos con espera de 30 s × 2^(intento−1), con un máximo de 30 min.
- **Coste:** $0 adicional. Sin trabajo, el disparo sale sin llamar a la función.

## J. Limitaciones

- La preparación tarda hasta un minuto más el cálculo, porque depende del disparo cada minuto.
- La carga inicial de entrenamiento queda siempre a criterio del coach. El catálogo cubre los patrones de la regla
  `training-rules/2026-12-v1`; un hueco del catálogo deja el borrador en «Requiere revisión».
- O1 (H.6) queda como ajuste aparte de F5.

## K. Reversión

- **Interfaz:** desplegar la versión anterior del Worker o revertir el merge. El servidor F7.6 funciona con la interfaz
  anterior: el navegador antiguo calcula como en F2, y una tarea tardía termina NOOP sin pisar nada (B.8, C.5).
- **Procesador:** `processing off --execute`. Sin borrar nada.
- **Servidor:** primero `supabase/rollbacks/20261209200100_…dispatch.revert.sql` y después `20261209200000_….revert.sql`.
  - Archivan las filas de F7.6 en `private.f76_archive_*` y vuelven a la huella base exacta.
  - Reaplicar recupera lo archivado (ciclo 21/21, escenario B).

## L. Integración y publicación F6–F7.6

Pendiente al escribir este apartado. Se completa con:
- la integración en `develop` y la etiqueta `f7-6-closed`;
- el inventario del rango;
- el preflight de solo lectura en producción;
- el respaldo fresco y su restauración;
- el ensayo sobre la copia;
- el PR y la CI;
- la ventana (migraciones, funciones, secretos y activación controlada);
- el merge;
- la verificación de Cloudflare y la prueba de humo.

Herramientas preparadas:
- lote `tools/release/batch-f6-f76.mjs` (`--batch f6-f76`): siete migraciones fijadas por sha256, previa
  `20261205040000` con historial 95;
- `tools/release/f76-activate.mjs`: activación controlada, ensayada en revisión el 9 dic a las 22:33 UTC
  (`review/activate-rehearsal.txt`):
  - apagar y sondear da 200 sin reclamar;
  - guardar los secretos;
  - activar con 130 s de observación: 2 ejecuciones del cron correctas, tareas 0 → 0 y borradores 0 → 0.

## M. Commits

| Commit | Contenido |
|---|---|
| `8c35cd3` F7.6.1 | Servidor: dos migraciones con reversión, suite `f76`, función Edge con la copia del motor y motor de entrenamiento |
| `04617d7` F7.6.2 | Interfaz: «Hoy», revisión de nutrición y de entrenamiento en la ficha, «Pedir aclaración», encuesta con preparación en el servidor y textos ES/EN |
| `7be0c40` F7.6.3 | Herramientas: ciclo de migración, E2E, paridad, triage compilado, instalador de revisión y arnés de navegador |
| `0f97ee0` F7.6.4 | Instalador: guarda «sin filas de F7.6» con consulta dinámica |
| F7.6.5 | Arnés (K0, R1.13 y R1.7b), lote `f6-f76`, `f76-activate.mjs`, documentos y evidencia |

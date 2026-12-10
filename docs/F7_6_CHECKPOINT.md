# F7.6 de diciembre · Checkpoint (borradores automáticos y publicación de la Fase 7)

Última actualización: 9 de diciembre de 2026, F7.6.5 (instalada y validada en revisión; antes de integrar y publicar).

## Estado

**INSTALADA Y VALIDADA EN REVISIÓN.**
- Implementación: F7.6.1 a F7.6.4 en `feat/fase-7-6-program-drafts`.
- Revisión `tmavvpogmyhecocmhrtz`:
  - historial 106 → **108**, catálogo `f76` idéntico al medido en Docker;
  - función `genesis-program-drafts` desplegada;
  - secretos 2/2;
  - procesamiento **activado**, sin relleno de la cartera.
- Producción: el lote F6–F7.6 se publica después del cierre (sección «Publicación»), con su propio preflight, respaldo y ensayo.

El informe completo, con criterios y evidencias, está en `docs/CLOSING_REPORT_F7_6.md`.

## Base y entornos (9 dic 2026)

| | |
|---|---|
| `develop` | `29c2a82` = `f7-5-closed` (etiqueta anotada) en `C:\Users\diego\genesis-f1` |
| `origin/main` | `1063cd0` (F5, última publicación). Antecesor de la rama, sin divergencias |
| Rama | `feat/fase-7-6-program-drafts` desde `29c2a82`, sin upstream |
| Copia | `C:\Users\diego\genesis-f7-6`. El CLI está enlazado a `tmavvpogmyhecocmhrtz`. Sin `.env*`; `.lab/` está ignorado |
| Laboratorio | Docker `genesis-f7` (API 54541, BD 54542), espejo de revisión, con Edge Runtime, `pg_cron 1.6.4`, `http 1.6` y Vault |
| Revisión | `tmavvpogmyhecocmhrtz`: historial 108 con F7.6 |
| Producción | `kfcprkjhlcimdfcxputm`: historial 95 (F5), sin consultar todavía en F7.6 |
| Otras copias y stashes | Sin tocar; 2 stashes |

## Commits

| Commit | Contenido |
|---|---|
| `8c35cd3` F7.6.1 | Servidor: dos migraciones con reversión, suite SQL `f76`, función Edge y copia del motor, motor de entrenamiento |
| `04617d7` F7.6.2 | Interfaz: «Hoy», revisión de nutrición y de entrenamiento en la ficha, encuesta con preparación en el servidor, textos ES/EN |
| `7be0c40` F7.6.3 | Herramientas: ciclo de migración, E2E de laboratorio, paridad del plan, triage compilado, instalador de revisión, arnés de navegador |
| `0f97ee0` F7.6.4 | Instalador: la comprobación «sin filas de F7.6» con consulta dinámica (corrige el primer ensayo en revisión) |
| F7.6.5 | Arnés (K0 con los patrones de clave reales, R1.13 con la versión que rige y R1.7b «Pedir aclaración»); lote de publicación `f6-f76`; activación controlada `tools/release/f76-activate.mjs`; documentos y evidencia |

## Inventario de partida (resumen)

- **Nutrición (F2 + EVAL).** La propuesta `private.nutrition_proposals` nace con cada revisión de la encuesta. Hasta F7.6 la
  calculaba el navegador (del atleta al enviar o reabrir; del coach tras aprobar una reevaluación). Si el atleta cerraba antes
  de `FULFILL`, quedaba `PENDING` hasta que alguien volviera a abrir la app. **Ese es el hueco que cierra F7.6.**
- **Entrenamiento (Trainer Pro).** La rutina vigente es `athletes_profile.training_plan` con `routine_status`. No existía
  ninguna preparación automática: el coach la armaba desde la biblioteca o el atleta enviaba la plantilla (F7.5, D4).
- **«Hoy» (F4/F5).** Tarjetas calculadas al leer. Ya había PROPOSAL y ROUTINE.
- **Capacidades reutilizadas.** El patrón del push: `pg_cron` + `extensions.http` + Vault + función Edge con clave secreta.

## Diseño implementado

**D1 · Una sola ejecución automática, en el servidor, con vuelta atrás segura.**
- Con el procesamiento **activado**, el navegador ya no calcula al enviar ni al reabrir. La señal `serverDrafts` de
  `genesis_report_time_zone` se lo dice.
- Con el procesamiento **apagado**, todo sigue exactamente como en F2: el navegador calcula, y las tareas se guardan para
  cuando se active.
- Las acciones manuales del coach («Preparar», «Regenerar») se conservan con el mismo motor.

**D2 · Mismo motor.**
- `tools/engine-sync.mjs` copia los módulos de `src/` a `supabase/functions/_shared/genesis-engine/`.
- La copia es idéntica salvo el fin de línea (LF) y un único salto final.
- `npm run verify` falla si difiere.

**D3 · El procesador actúa por el atleta solo para su propia encuesta.**
- La RPC `public.genesis_program_draft_worker` (solo `service_role`) ofrece STATUS, CLAIM, CONTEXT, COMMIT_NUTRITION,
  COMMIT_TRAINING y FAIL.
- COMMIT_NUTRITION fija en la transacción las credenciales locales del atleta y llama al `FULFILL` de siempre. Por tanto se
  conservan el origen, el autor, la validación, las alergias y el bloqueo de F2.
- Nunca actúa por el coach.

**D4 · Zona horaria sin inventar.** Se usa la primera disponible, en este orden:
1. confirmada por el coach;
2. la del plan;
3. la que informó el dispositivo del atleta (`genesis_report_time_zone`);
4. la del último registro diario;
5. la del calendario F3.

Sin ninguna, queda «Faltan datos: zona horaria» y el coach la confirma (CONFIRM_TIME_ZONE).

**D5 · Cola persistente.** `private.program_draft_tasks`:
- única por atleta, programa, servicio y clave de origen;
- arriendo de 120 s;
- espera de 30 s × 2^(intento−1), con un máximo de 30 min;
- FAILED tras 5 intentos, visible como «Requiere revisión (fallo de preparación)».

Una tarea más nueva sustituye a las pendientes del mismo servicio.

**D6 · Solo eventos nuevos.** Encolan:
- la encuesta;
- la activación del programa;
- las respuestas de entrenamiento aprobadas (EVAL);
- un cambio de objetivo o de lesiones en el perfil.

Se exige un coach Evolución o Élite y un programa vigente con ese servicio. **Instalar o activar no crea tareas.**

**D7 · El procesador nunca aprueba, activa, envía, avisa ni borra.**
- Nutrición: una versión en BORRADOR.
- Entrenamiento: un borrador en `private.training_plan_drafts`.
- Una tarea tardía no pisa nada: revisión obsoleta, borrador editado y entradas cambiadas.

**D8 · Entrenamiento.** `src/utils/trainingDraftEngine.js`, reglas `training-rules/2026-12-v1`:
- semana editable con descansos;
- reparto según días y experiencia;
- equipo reconocido por palabras clave;
- explicación;
- la carga inicial la decide el coach.

«Faltan datos» si falta experiencia, días, minutos o equipamiento. «Requiere revisión» con limitaciones o lesiones, equipo no
reconocido, objetivo ambiguo o desconocido, edad fuera de 18–70 o un hueco del catálogo.

**D9 · Aprobación explícita por plan.** `public.genesis_program_drafts` (solo el coach asignado):
- READ;
- SAVE_TRAINING (revisión esperada);
- APPROVE_TRAINING: rige de inmediato y deja la rutina anterior en el borrador;
- APPROVE_NUTRITION: SELECTED, o SCHEDULED si empieza más tarde;
- RETRY;
- CONFIRM_TIME_ZONE.

Cada aprobación deja una fila en `private.program_draft_approvals` (quién, qué versión o huella, cuándo y desde cuándo).
Ignición solo lee. Un coach ajeno no tiene acceso (42501).

**D10 · «Hoy».**
- Una tarjeta `PROGRAM_DRAFT` por atleta en REVIEWS, con el estado de cada servicio y un botón por servicio hacia su
  borrador exacto.
- Sustituye a la PROPOSAL de esa misma propuesta, así que no hay tarjetas duplicadas.
- No crea avisos.
- Solo para coaches Evolución y Élite.

**D11 · Operación.**
- Cada minuto, `genesis-program-drafts-every-minute` llama a `private.genesis_dispatch_program_drafts()`. Esta función sale si
  el procesamiento está apagado, si no hay trabajo o si faltan los secretos (`genesis_program_drafts_url` y `_key`).
- Lote de 8 tareas por llamada y presupuesto de 25 s.
- Para desactivar: `processing_enabled = false`. Las tareas se conservan. Coste adicional: $0.

**D12 · Migraciones (aditivas).**
- `20261209200000_genesis_f7_6_program_drafts`. Crea cinco tablas en `private`:
  - `program_draft_tasks`;
  - `training_plan_drafts`;
  - `program_draft_approvals`;
  - `program_draft_settings` (una fila, apagada);
  - `athlete_reported_time_zones`.

  Disparadores en `private.nutrition_survey_answers`, `public.athlete_programs`, `private.protocol_reassessment_requests`,
  `public.athletes_profile` y `private.nutrition_proposals`.

  RPC nuevas: `genesis_program_drafts`, `genesis_report_time_zone` y `genesis_program_draft_worker`.

  Redefine `private.genesis_triage_cards`, `_actions` y `_link`, y la restricción de categorías de
  `private.triage_decisions`.
- `20261209200100_genesis_f7_6_program_drafts_dispatch`: el disparo y el trabajo de cron.
- Ninguna cambia filas existentes. Las reversiones archivan las filas de F7.6 en `private.f76_archive_*`.

## Validación

| Dónde | Qué | Resultado |
|---|---|---|
| Local | `npm run verify` (eslint, scripts, unitarias, compilación) | OK, 371/371 |
| Docker `genesis-f7` | Suite `f76` | 50/50 |
| Docker | Ciclo aplicar → probar → revertir → reaplicar | 21/21 |
| Docker | E2E con cron, Vault, http, Edge Runtime y RPC reales | 25/25 |
| Docker | Paridad de la validación del plan (PostgreSQL ↔ navegador) | 84/84 |
| Docker | Regresiones con F7.6 | F0 117, F1 30, F2 107, F3 74, F4 92, D13 12, EVAL 125. F5, F6 y F7 dan los mismos fallos que sin F7.6 (entorno del laboratorio; en revisión pasan) |
| Revisión | Ensayo, aplicación y registro | Huella f76 = Docker; filas previas intactas; historial 108 |
| Revisión | Suite `f76` | 50/50 |
| Revisión | Regresiones con F7.6 | F0 117, F1 30, F2 107, F3 74, F4 92, F5 119, F6 93, D13 12, EVAL 125; F7 132/133 (CA.38: fallo de calendario documentado en F7.4 H.2; prueba corregida en F7.6.6, informe H.8) |
| Docker | Escala de «Hoy» a 105/149 atletas (texto final) | 11/11; p95 HTTP 336/281 ms |
| Revisión | Recorrido en el navegador (R1–R5, contraste, red y limpieza) | 31/31 (corrida `f7693769c`); 3 clics por plan |
| Revisión | Ensayo de la activación de la ventana (`f76-activate.mjs`) | Apagar → sonda 200 sin reclamar → secretos → activar con 130 s de observación: 2 disparos correctos, 0 tareas y 0 borradores |
| Revisión | Datos frente a la instantánea previa | 70/70 tablas previas sin cambios; tablas F7.6 vacías salvo los ajustes; 0 cuentas QA |

## Hallazgos corregidos durante F7.6

1. **Orden de evaluación al encolar entrenamiento.** Un WHERE podía llamar a `jsonb_array_length` sobre una rutina heredada que
   no es lista (F1 `10_goal_contract`). Ahora un CASE fija el orden; A.7b lo prueba.
2. **Comprobación del instalador.** PL/pgSQL planifica la expresión entera, así que una referencia estática a una tabla ausente
   fallaba. El primer ensayo en revisión se detuvo sin cambios (transacción revertida). Ahora se usa una consulta dinámica.
3. **Copia del motor.** `src/utils/nutritionCatalog.js` termina con una línea en blanco, que `git diff --check` señalaba en la
   copia. `engine-sync` normaliza el salto final.
4. **K0 del arnés.** «sb_secret_» aparece como texto en supabase-js (comprobación del formato de clave). K0 usa ahora los
   patrones de `public-secret-scan.mjs` (clave real o JWT de `service_role`).
5. **R1.13 del arnés.** La nutrición aprobada hoy rige desde mañana (F2), y la lectura semanal nombra la versión seleccionada
   aunque no rija. R1.13 compara ahora `effective_plan.version_id`.
6. **O1 (F5, anterior a F7.6).** «Plan vigente hoy» del panel de entrenamiento muestra las kcal de la versión seleccionada
   antes de su inicio. Queda para un ajuste aparte de F5 (informe, H.6).

## Cómo retomar

1. Leer este archivo, `docs/CLOSING_REPORT_F7_6.md` y `CLAUDE.md`.
2. `git -C C:\Users\diego\genesis-f7-6 log --oneline 29c2a82..HEAD`.
3. Ver el estado de revisión: `node scripts/lab/f76-staging-install.mjs status`.
4. Publicación: `tools/release/batch-f6-f76.mjs` (`--batch f6-f76` en `rehearse-batch` y `apply-batch`) y activación
   `tools/release/f76-activate.mjs --ref <ref> status | probe | secrets | processing`.

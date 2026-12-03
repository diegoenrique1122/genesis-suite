# Reporte de cierre · F4 del lote de actualización: decisiones de hoy y recordatorios de continuidad

Fecha: 2 de diciembre de 2026 (UTC) · Rama `feat/fase-4-coach-triage` (local, sin publicar) · Copia de trabajo `C:\Users\diego\genesis-f4`

> **Numeración.** Esta F4 es la del lote de actualización de diciembre de 2026. No es la F4 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md`. En el mapa histórico corresponde sobre todo a **F3.2** (tablero y roster del coach),
> **F6.5** (el coach ve datos y alertas reales), **F9.1–F9.2** (comunicación y notificaciones) y **F1.3** (renovación).

## Estado: F4 CERRADA EN REVISIÓN

| Criterio | Estado | Evidencia |
|---|---|---|
| Alcance implementado | **Cumplido** | Secciones B y C |
| Migración instalada y registrada tras ensayos | **Cumplido** | `20261202203000`; preflight, ensayo revertido con huella idéntica a Docker, aplicación y registro verificado; historial 92 → 93 (E) |
| Pruebas unitarias, integración, escala y EXPLAIN | **Cumplido** | 119 unitarias; SQL F4 92/92 en Docker y en revisión; escala 9/9 con EXPLAIN y comparación sin índices (D) |
| Concurrencia, idempotencia y conflictos reales | **Cumplido** | Concurrencia 18/18 y ciclo 11/11 en Docker; conflicto entre dos sesiones en la E2E alojada (D) |
| E2E en revisión | **Cumplido** | 23/23: siete perfiles, prefill de chat con envío confirmado (Realtime real), revocación Women's, dos sesiones, ES/EN y móvil; 0 peticiones a producción (D.5) |
| Regresiones | **Cumplido** | F3.1 adversarial 9/9 (camino antiguo bloqueado); F2 107, F1 30, F0 117, F3 74, fotos 13; E2E F3 24, F2 41, F1 32, alta 27 y Women's 3/3 (D.6) |
| Sin fallos críticos abiertos | **Cumplido** | Hallazgos corregidos en D.7; limitaciones en G |
| `npm run verify` y `git diff --check` | **Cumplido** | exit 0, **119 unitarias** (103 → 119); diff limpio |
| Conservación y limpieza | **Cumplido** | 52/52 tablas previas idénticas; 2 tablas nuevas de F4 con 0 filas; 0 residuos de las corridas (F) |
| Informe, checkpoint, mapa, continuidad y commits locales | **Cumplido** | Este documento, `docs/F4_CHECKPOINT.md`, `docs/audits/f4-*`, mapa y continuidad (I) |

**Nada está publicado:** sin push, PR, merge, despliegue ni llamadas a Netlify; `main` y `develop` intactos; producción
(`kfcprkjhlcimdfcxputm`) no consultada ni modificada. **Próximo paso:** revisión de Diego antes de integrar F4 o empezar F5.

## A. Base real y correspondencias con el mapa

| | |
|---|---|
| Base | `develop` = `f3-closed` = `3a22065`; rama `feat/fase-4-coach-triage` |
| Revisión | `genesis-f5-review` (`tmavvpogmyhecocmhrtz`): antes estado `f31`, historial 92; ahora estado `f4`, historial 93 |
| Laboratorio | Docker `genesis-f4` (54510–54519), espejo exacto de revisión; sin Realtime (las pruebas de envío del chat se cubren en revisión) |
| Línea base | verify 103 unitarias; F0 117/117, F1 30/30, F2 107/107, F3 74/74, fotos 13/13 |

| Mapa histórico | Qué aporta F4 |
|---|---|
| F3.2 tablero del coach | Pestaña «Hoy» junto al roster (que sigue siendo la vista inicial) |
| F6.5 datos y alertas reales | Inactividad y tendencia de cobertura calculadas en servidor sobre hechos de F3 y Trainer Pro |
| F9.1–F9.2 comunicación | Chat pendiente derivado sin copiar textos; borrador editable con confirmación explícita, sin envío automático |
| F1.3 renovación | Ventana de renovación, vencido reciente e hitos para coach y atleta, sin cobros |

## B. Contrato

### B.1 Qué es y qué no es la bandeja

- Ordena **decisiones administrativas** del coach a partir de hechos ya existentes. No diagnostica, no prescribe, no aprueba ni
  rechaza nada, no envía mensajes ni crea avisos. La prioridad es administrativa (no clínica ni predictiva) y la interfaz lo dice.
- **Se calcula al abrir o refrescar** («ahora» del servidor). No hay cron ni materialización: **la lectura no escribe nada**
  (ni contextos F3, ni avisos, ni filas de estado, ni eventos); comprobado en SQL (L.24), concurrencia (6.2) y E2E (D.1).
- **Reutiliza** F0 (capacidad y conteo canónico), F2 (propuestas y versiones nutricionales), F3 (calendario, cobertura y
  declaraciones), chat, avisos y Women's. Sin aprobaciones nuevas; TrainerPro V2 e invitaciones siguen tras sus compuertas
  apagadas (comprobado en el paquete de la E2E, K0).

### B.2 Colas, categorías y capacidades por plan

| Cola | Categoría (tipo) | Planes del coach | Acciones | Destino |
|---|---|---|---|---|
| CONTACT | CHAT (UNANSWERED): mensajes del atleta posteriores a la última respuesta del coach; sin texto | Todos | Responder, aplazar, descartar (acuse) | `/chat` con el atleta |
| CONTACT | WOMENS (SHARED): compartido, no revocado, sin respuesta, atleta elegible | Élite | Revisar, aplazar, descartar | Ficha → General |
| CONTACT | INACTIVITY (STARTUP): ≥ 72 h sin registros en los primeros 14 días del programa | Élite | Revisar, pedir información, aplazar, descartar | Ficha → Seguimiento |
| REVIEWS | PROPOSAL (DRAFT_READY, DRAFT_WITHOUT_MENU, PENDING_CALCULATION, NEEDS_INFO, ELIGIBILITY_BLOCK, IN_REVIEW) | Evolución, Élite | Revisar, aplazar, descartar | Ficha → Nutrición |
| REVIEWS | ROUTINE (PENDING_AUDIT) · GOAL_CHANGE y REASSESSMENT (PENDING_COACH) | Todos | Revisar, aplazar, descartar | Ficha → Entreno / General |
| CONTINUITY | GOAL_AMBIGUOUS: objetivo heredado sin código y sin cambio abierto | Todos | Revisar, pedir información, aplazar, descartar | Ficha → General |
| CONTINUITY | RENEWAL (WINDOW, WINDOW_PAUSED) · EXPIRED (RECENTLY_EXPIRED) · MILESTONE (DAYS_28, DAYS_56) | Todos | Coordinar renovación / felicitar, revisar, aplazar, descartar | Ficha → General |
| CONTINUITY | NUTRITION_END (NO_SUCCESSOR): versión aprobada que termina en ≤ 14 días sin sucesora | Evolución, Élite | Revisar, aplazar, descartar | Ficha → Nutrición |
| RECORDS | INACTIVITY (ONGOING) · COVERAGE (NUTRITION, TRAINING) | Élite | Revisar, pedir información, aplazar, descartar | Ficha → Seguimiento |

- Solo atletas **asignados hoy** al coach y con cuenta activa. Las decisiones son privadas del actor: una reasignación no las
  transfiere. El navegador nunca aporta `coach_id`: el servidor lo deriva de `auth.uid()`.
- Un resumen aparte («seguimiento no evaluable») cuenta los atletas sin cadencia autorizada o sin actividad prevista, y la pausa.
  No son alertas.
- Las acciones las define el servidor por categoría (`private.genesis_triage_actions`); la interfaz no inventa otras.

### B.3 Reglas (parámetros versionados `f4-triage-1`)

| Regla | Definición |
|---|---|
| Inactividad (≥ 72 h) | Instantes del servidor: ancla = el más reciente entre inicio del programa, última sesión Trainer Pro (`completed_at`) y última declaración F3 del atleta (REALIZADO, PARCIAL **o NO_REALIZADO**: declarar que no se hizo también es contacto). Sin alerta si no hay programa activo (no empezado, cancelado, vencido), está pausado o la cuenta no está activa |
| Día de programa | Fecha local en la zona explícita del atleta (misma resolución que F3; sin válida, UTC); **Día 1 = fecha de inicio** |
| Cadencia | Ignición y Evolución no tienen cadencia autorizada: «seguimiento no evaluable». Élite sin nada previsto en los días cerrados del hueco (calendario de entreno ni versión nutricional aprobada): no evaluable. `athlete_schedules` no es fuente fiable |
| Tendencia de cobertura | Dos semanas ISO completas y consecutivas, por ámbito; ambas con ≥ 5 previstos; caída ≥ 20 pp en aritmética entera exacta; denominadores visibles. Paridad exacta con el cálculo del cliente de F3 (5/5) |
| Renovación | Programas de ≥ 70 días: desde fin − 14 días; más cortos: desde el 80 % de la duración. La pausa no mueve fechas |
| Vencido reciente | Hasta 14 días después de `ends_at`, sin programa posterior |
| Hitos | 28 y 56 días completos, si la duración los supera, durante 14 días; con sesiones y días con registro como evidencia (sin datos celebra solo el tiempo) |
| Peso | Solo descriptivo: **ninguna tarjeta** sin una expectativa medible autorizada |

### B.4 Estado de tarjetas, idempotencia y conflictos

- Clave estable por hecho (`chat:<atleta>:<primer mensaje>`, `renewal:<programa>`, `milestone:<programa>:28`, `coverage:<ámbito>:<atleta>:<semana>`…)
  y **sello** del hecho. OPEN es la ausencia de decisión vigente: también lo es una decisión cuyo sello ya no coincide (el hecho
  cambió, p. ej. un mensaje nuevo) o cuyo aplazamiento venció.
- Estados: OPEN, SNOOZED (1, 3 o 7 días), INFO_REQUESTED, DISMISSED (con motivo). REOPEN vuelve a OPEN.
- Cada mutación lleva `request_id`, sello y **revisión esperada**. Resultados: APPLIED, CONFLICT (otra sesión cambió la
  tarjeta; devuelve la revisión actual y no pisa), STALE (el hecho cambió), SOURCE_RESOLVED (el origen ya no existe, p. ej.
  Women's revocado), NOT_ALLOWED. El mismo `request_id` devuelve el mismo resultado (`replayed`); reutilizarlo con otro contenido
  o desde otro actor: `GENESIS_TRIAGE_REQUEST_REUSED`. Bloqueo por tarjeta con `pg_advisory_xact_lock`.
- El servidor admite un **lote administrativo** (solo aplazar o descartar, ≤ 25, cada tarjeta con su revisión; chat y Women's
  excluidos). La interfaz de F4 **no** lo ofrece. Nunca hay aprobaciones masivas.

### B.5 Chat: borrador editable con confirmación

- «Responder» abre el chat directo con el atleta, sin borrador. «Pedir información», «Coordinar renovación» y «Felicitar»
  preparan un **borrador editable** (solo el nombre de pila; sin datos íntimos, sin texto de mensajes ni de Women's).
- **Nunca se envía solo.** Enviar exige un paso de confirmación; antes se **revalida** la tarjeta en servidor (filtro por atleta).
  Solo si el envío fue correcto se marca la tarjeta (INFO_REQUESTED, motivo RENEWAL_COORDINATION o DISMISSED por CONGRATULATED),
  con `request_id` estable para reintentos. Si la tarjeta cambió o se resolvió, se avisa y el mensaje no la marca.
- El estado de navegación se limpia: recargar no vuelve a preparar el borrador. «Descartar borrador» no envía y deja la tarjeta abierta.
- Si el atleta ya no está entre los contactos permitidos por RLS, el chat lo indica y no selecciona a nadie.

### B.6 Recordatorios del atleta

Renovación, hito vigente y, para Élite con un episodio de inactividad evaluable, un retorno amable. Sin puntuaciones, promesas
ni cobros. Descartables de forma idempotente (ALREADY_DISMISSED) e independientes de las decisiones del coach. Un descarte
persiste tras recargar; un hecho nuevo (otro hito) genera otra clave.

### B.7 Permisos y rendimiento

- RPC `SECURITY DEFINER` con `search_path ''`; funciones privadas sin `EXECUTE` para `public`, `anon` ni `authenticated`;
  tablas privadas con RLS y sin privilegios. Super Admin y atletas reciben `GENESIS_TRIAGE_ACCESS_DENIED` en la bandeja.
- ≤ 25 tarjetas por página con cursor estable (desempate por clave), ≤ 32 KiB, < 2 s; contadores y totales calculados en servidor
  sobre el mismo filtro (cola, estado, búsqueda con comodines escapados, atleta).
- Dos índices parciales de lectura: `chat_messages_private_pair_idx` y `discipline_day_events_record_idx`.

### B.8 Capacidad heredada

`coaches_profile.max_clients_limit` y `active_clients_count` quedan **sin lectores** en la interfaz y marcadas `LEGACY`
(comentario de columna). La lista de coaches referidos de Ajustes lee `public.genesis_referred_coaches()` (atletas activos reales
y tope del plan de F0: 5/15/149). Sin relleno ni borrado de columnas.

## C. Cambios y migración

| Área | Archivos |
|---|---|
| Migración | `supabase/migrations/20261202203000_genesis_f4_coach_triage.sql` (preflight F3/F3.1/F0, comprobación final de datos sin cambios) |
| Reversión | `supabase/rollbacks/20261202203000_genesis_f4_coach_triage.revert.sql` |
| Suites SQL | `supabase/tests/f4/10_triage_rules.sql` (43), `supabase/tests/f4/20_triage_rpc.sql` (49) |
| Dominio y servicio | `src/utils/coachTriage.js`, `src/services/triageService.js`, `src/services/coachSettingsService.js` |
| Interfaz | `src/components/CoachTriagePanel.jsx`, `src/components/AthleteReminders.jsx`, `src/pages/CoachDashboard.jsx`, `src/pages/Chat.jsx`, `src/pages/ClientDashboard.jsx`, `src/pages/ClientProfile.jsx`, `src/pages/CoachSettings.jsx` |
| Unitarias y verificación | `tests/unit/coach-triage.test.mjs` (16), `scripts/verify-coach-settings.mjs` |
| Laboratorio y revisión | `scripts/lab/f4-migration-cycle.mjs`, `f4-concurrency.mjs`, `f4-coverage-parity.mjs`, `f4-scale.mjs`, `f4-staging-install.mjs`, `tools/review/f4-hosted-e2e.mjs`, `tools/local-lab/f4/config.toml` |

## D. Evidencia de pruebas

### D.1 Unitarias y verificación

`npm run verify`: exit 0, **119 unitarias** (16 nuevas: descripción de tarjetas sin UUID ni datos íntimos, ES/EN, zona explícita,
prefill, estado de navegación estricto, resultados de mutación, recordatorios), lint, localización, build. `git diff --check` limpio.

### D.2 Integración SQL

**92/92** en Docker y **92/92** en revisión instalada (transacciones revertidas): reglas puras (72 h exactas al microsegundo,
Día 1 y cambio de hora, renovación larga y corta, hitos, caída de 20 pp con ≥ 5), anclas elegibles y no elegibles,
NO_REALIZADO como contacto, descanso explícito, programa futuro, pausa, cancelado o vencido, cuenta suspendida (T.17),
Ignición/Evolución no evaluables, peso sin tarjeta, capacidades por plan, coach ajeno y cambio de coach, Women's revocado,
idempotencia, CONFLICT, STALE, SOURCE_RESOLVED, propuestas sin aprobar ni rechazar, búsqueda, filtro de atleta, paginación, tamaño, lote, privilegios,
parámetros manipulados (`coach_id` del navegador ignorado), lectura sin escrituras, recordatorios y capacidad heredada.

### D.3 Ciclo de migración y concurrencia (Docker)

- **Ciclo 11/11:** base idéntica a revisión; aplicar; reaplicar rechazado; revertir sin datos → huella base **exacta**; revertir
  dos veces rechazado; reaplicar → misma huella; revertir con datos conserva decisiones y eventos; reaplicar los reutiliza; tablas
  parciales rechazadas; limpieza.
- **Concurrencia 18/18:** dos sesiones sobre la misma tarjeta (una gana, la otra recibe CONFLICT con la revisión actual), mismo
  `request_id` (repetición), tarjetas distintas sin interbloqueo, reintento retrasado que no pisa, `request_id` reutilizado
  (REQUEST_REUSED), lectura no bloqueada, recordatorios con doble clic y dos pestañas, 10 rondas de carrera.

### D.4 Escala, EXPLAIN y paridad (Docker, texto final)

| Medida | 105 atletas | 149 atletas |
|---|---|---|
| Activos según el conteo de F0 | 105 | 149 (tope intacto) |
| SQL mediana / p95 | 379,5 / 422,9 ms | 384,2 / 501,3 ms |
| HTTP mediana / p95 | 419,2 / 524,0 ms | 438,1 / 489,7 ms |
| 1.ª página | 25 tarjetas, 17 388 B | 25 tarjetas, 17 460 B |
| Recorrido completo | 183 tarjetas en 8 peticiones, sin duplicados | 266 en 11, sin duplicados |
| EXPLAIN ANALYZE | 352,4 ms, 30 110 bloques | 473,9 ms, 33 659 bloques |

Volumen a 149: 12 816 eventos F3, 3 204 contextos, 1 346 sesiones y 5 960 mensajes. **Atleta 150 rechazado**
(`GENESIS_COACH_ATHLETE_LIMIT_REACHED`). Sin los índices de F4: 592,2 ms y 36 015 bloques (índices justificados). Paridad de
cobertura SQL ↔ cliente F3: **5/5** (14 días cerrados, mismos numeradores y denominadores; la lectura no captura contextos).

### D.5 E2E

- **Docker:** 22/22 (`f402a3c2`); el envío con Realtime se cubre en revisión.
- **Revisión instalada: 23/23** (`f46b8726`), paquete compilado de la rama con compuertas ausentes:

| Id | Comprobación |
|---|---|
| G0, K0, N0 | Destino de revisión; paquete sin ref de producción ni `.env`; **0 peticiones a producción** |
| H.1, H.1b | Coach Élite (EN): chat, Women's, arranque, renovación, hito y objetivo ambiguo; sin UUID ni texto de mensajes; ≤ 32 KiB; ancla, horas y zona |
| H.2 | Coach Evolución (móvil, ES): sin Women's ni inactividad; «sin cadencia autorizada»; sin desbordamiento |
| H.3 | Coach Ignición: solo la rutina por auditar; «Revisar» abre la ficha en Entreno |
| H.4 | Super Admin y atletas de los tres planes: bandeja rechazada en servidor |
| D.1 | Las lecturas no envían, no avisan, no cambian programas ni planes, no registran eventos |
| L.1, C.1–C.4 | Responder sin borrador; borrador correcto sin datos íntimos y sin envío automático; confirmación con revalidación, envío y marcado INFO_REQUESTED (Realtime real); recargar no repite; descartar borrador |
| W.1 | Women's revocado con la página abierta → SOURCE_RESOLVED, aviso y la tarjeta desaparece |
| K.1, K.2 | Dos sesiones (escritorio y móvil): CONFLICT visible y relectura; reabrir desde «Descartadas» |
| A.1, A.2 | Atleta Élite (EN, móvil) y Evolución: recordatorios descartables y persistentes; Ignición sin recordatorios |
| R.1 | Coaches referidos con el lector canónico (servidor y Ajustes) |
| N1, Z | 0 errores de página; limpieza total de la corrida |

### D.6 Regresiones sobre la instalación (revisión)

| Prueba | Resultado |
|---|---|
| F3.1 adversarial (camino antiguo de escritura) | **9/9** (`f3l7c90c8`): sigue bloqueado |
| SQL F0 / F1 / F2 / F3 / fotos | **117/117 · 30/30 · 107/107 · 74/74 · 13/13** |
| E2E F3 / F2 / F1 / alta | **24/24** (`f329a097`) · **41/41** (`f28cc196`) · **32/32** (`f17676ab`) · **27/27** (`alt902a01`) |
| Women's Performance (navegador) | **3/3** |

### D.7 Hallazgos corregidos dentro de F4

1. **Revalidación antes de enviar:** la lectura del coach no permitía pedir una sola tarjeta de un atleta; se añadió el filtro
   `athlete_id` validado en servidor (T.16) para revalidar sin recorrer páginas.
2. **Restricción de enfoque de programas Élite** (`BOTH`): fixtures de concurrencia corregidos; la regla del servidor no cambia.
3. **Bloqueo de borrado por referidos** en la limpieza QA: se anula la referencia y se borra en orden inverso (sin residuos).
4. **Laboratorio sin Realtime:** la inserción de mensajes en Docker exige desactivar el disparador de difusión dentro de la
   transacción de prueba; en revisión se usa el Realtime real.
5. **Cobertura de «sin acceso»:** la exclusión de cuentas no activas existía en el servidor sin prueba propia; se añadió T.17
   (cuenta suspendida: sin tarjetas, sin resumen y recordatorios rechazados; al reactivar vuelven sin escrituras).

## E. Instalación y registro persistente en revisión

| Paso | Resultado |
|---|---|
| Estado previo | `f31` (huella F3.1 exacta), historial 92 |
| Instantánea de datos | 52 tablas guardadas antes (`scripts/lab/f0-data-snapshot.mjs`) |
| Ensayo (`f4-staging-install.mjs apply`) | Migración completa dentro de una transacción revertida; huella interior **idéntica** al estado F4 de Docker; catálogo sin cambios tras el ensayo |
| Aplicación (`apply --execute`) | Catálogo = estado F4: `204\|82\|40\|51\|6811b709…\|…\|3f030910…` |
| Registro (ensayo y `register --execute`) | Guardas: sha256 del texto = blob de Git (`c1e87af54c0b…`), versión ausente, anterior (`20261202181702`) presente, sin versiones posteriores, catálogo = estado probado. **Historial 93**, 1 sentencia |

## F. Conservación de datos y limpieza

- **52/52** tablas previas idénticas en filas y contenido antes y después de instalar y de todas las pruebas; las 2 diferencias
  son las tablas nuevas `private.triage_decisions` y `private.triage_events`, con **0 filas**.
- La migración comprueba en la misma transacción que no cambia datos existentes (perfiles, programas, mensajes, avisos, registros,
  propuestas, capacidad heredada).
- Cada corrida usa cuentas QA propias y limpia en `finally` (mensajes, referencias, perfiles, cuentas, filas privadas de F4 y
  Women's); todas terminan con 0 residuos. Las 19 cuentas `qa-*`/`f0-*` presentes en revisión son anteriores a F4 (`auth.users`
  idéntica): no se borran fixtures ajenos.
- Otras copias de trabajo, ramas, stashes y laboratorios no se tocaron.

## G. Limitaciones

1. **Sin cadencia para Ignición y Evolución:** su inactividad no se evalúa; se resume como «seguimiento no evaluable».
2. **Chat sin acuses:** el pendiente se deriva del orden de mensajes; descartar es un acuse administrativo que se reabre con un
   mensaje nuevo del atleta.
3. **Pausa sin fechas propias:** la pausa no extiende el programa; la renovación de un programa pausado se marca como tal.
4. **Sin periodicidad de revisión:** solo fechas reales (fin de programa y de versión nutricional).
5. **Lote administrativo solo en servidor:** la interfaz de F4 decide tarjeta a tarjeta.
6. **Peso descriptivo:** sin tarjetas hasta que exista una expectativa medible autorizada.
7. **Navegadores:** E2E en Chromium (escritorio y móvil emulado); sin Safari ni dispositivos físicos.
8. **Realtime en Docker:** el laboratorio no lo tiene; el envío confirmado se valida solo en revisión.

## H. Reversión y publicación futura

**Reversión en revisión** (primero la interfaz):

| Paso | Acción |
|---|---|
| Interfaz | No integrar la rama, o `git revert` del merge (la pestaña «Hoy», los recordatorios y Ajustes llaman a los RPC de F4) |
| Servidor | `supabase/rollbacks/20261202203000_genesis_f4_coach_triage.revert.sql` y `delete from supabase_migrations.schema_migrations where version = '20261202203000'` |

- **Sin datos de F4:** exacta (huella `f31`; ciclo C.4).
- **Con datos:** conserva decisiones y eventos (inertes; ciclo C.7–C.9); reaplicar los reutiliza.
- **Corregir hacia delante** si la interfaz está publicada o hay coaches usando aplazamientos y descartes.

**Publicación en producción** (no autorizada; requiere «APROBADO PARA PUBLICAR»):
1. **Orden:** F1, F2, F3 y F3.1 antes (el preflight de F4 exige F3, F3.1 y la capacidad de F0); servidor antes que interfaz, y la
   interfaz de F4 en la misma ventana que su migración (Ajustes ya no lee las columnas heredadas).
2. Plan propio como en fases anteriores: preflight, respaldo, ensayo sobre copia restaurada, huellas y registro verificado.
3. Medir en producción el volumen real de chat y eventos F3 por coach antes de publicar (la escala se midió en Docker).
4. Confirmar que las compuertas siguen ausentes.

## I. Commits y próximo paso local

| Commit | Contenido |
|---|---|
| `148b1d4` F3 | Cierre documental de F3 aceptado (punto de partida de la rama) |
| `fbd3057` F4.0 | Inventario de fuentes, brechas, laboratorio `genesis-f4` y línea base |
| `a9afd2a` F4.1 | Migración, reversión, suites SQL, ciclo, paridad y escala |
| `6c3837b` F4.2 | Interfaz (pestaña «Hoy», chat con confirmación, recordatorios, Ajustes), dominio, servicio, unitarias y filtro por atleta |
| `a191d0f` F4.3 | Concurrencia y E2E (Docker y revisión) |
| (cierre) | Instalador de revisión, instalación y registro, evidencias, informe, checkpoint, mapa y continuidad |

**Aceptación (2 dic 2026):** Diego aceptó el cierre en revisión en `47d6b9b`. La rama se integró en `develop` local por avance
rápido (`3a22065` → `47d6b9b`, 6 commits conservados, sin commit de fusión); etiqueta anotada local `f4-closed` → `47d6b9b`;
`npm run verify` (119 unitarias, compilación) y `git diff --check` correctos sobre el resultado.

**Decisiones confirmadas en la revisión (se conservan; no cambian código):**
1. **Sin acciones administrativas en lote en la interfaz.** El lote existe solo en el servidor (aplazar o descartar, ≤ 25); la
   pestaña «Hoy» sigue decidiendo tarjeta a tarjeta.
2. **Sin alertas de inactividad para Ignición y Evolución** mientras no exista una cadencia acordada: se mantiene el resumen
   «seguimiento no evaluable».
3. **Peso descriptivo**, sin expectativas inventadas: ninguna tarjeta de peso.

**Publicación:** coordinada con F1–F3.1 dentro de la migración a Cloudflare (`docs/CLOUDFLARE_MIGRATION_CHECKPOINT.md`).

# F4 · Checkpoint (lote de actualización: decisiones de hoy y recordatorios de continuidad)

> **Numeración.** Esta F4 es la del lote de actualización de diciembre de 2026. No es la F4 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md`. En el mapa histórico corresponde sobre todo a **F3.2** (tablero y roster del coach),
> **F6.5** (el coach visualiza datos y alertas reales), **F9.1–F9.2** (comunicación y notificaciones) y **F1.3** (renovación).

Última actualización: 2 de diciembre de 2026 (UTC).

## Estado

**F4 CERRADA EN REVISIÓN.** Migración `20261202203000_genesis_f4_coach_triage` instalada y registrada en `genesis-f5-review`
(historial 92 → 93) con catálogo idéntico al probado en Docker; pruebas, E2E y regresiones verdes sobre la instalación; datos
conservados y sin residuos. Sin push ni producción. **Aceptada e integrada (2 dic 2026):** `develop` = `f4-closed` = `47d6b9b`
(avance rápido desde `3a22065`). Decisiones confirmadas: sin lote administrativo en la interfaz; sin inactividad para Ignición y
Evolución sin cadencia acordada; peso descriptivo. Detalle: `docs/CLOSING_REPORT_F4.md`.

## Base y entornos

| | |
|---|---|
| Base | `develop` = `f3-closed` = `3a22065bd31062d60f5b7a283ca77f7c1bddc0f0` (limpio; F3 y F3.1 integradas) |
| Rama | `feat/fase-4-coach-triage`; primer commit `148b1d4`: cierre documental de F3 aceptado e integrado, ventana hoy/ayer confirmada |
| Copia de trabajo | `C:\Users\diego\genesis-f4`, sin `.env*`; CLI enlazado a `tmavvpogmyhecocmhrtz` |
| Otras copias | Sin tocar (`genesis-f1` con `develop`, `genesis-f3` con la rama de F3, etc.); stashes intactos |
| `main` | Local `2eb55d3` (referencia antigua); `origin/main` `b1d00ca`; ninguno es el paquete servido por Netlify |
| Revisión | Antes: estado `f31`, historial 92. **Ahora: estado `f4`, historial 93** (`20261202203000` registrada) |
| Laboratorio | Docker `genesis-f4` (54510–54519), espejo exacto de revisión; F4 aplicada (204 funciones, 82 políticas, 40 disparadores, 51 tablas) |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance; 0 peticiones en todas las E2E |

## Línea base (2 dic 2026, Docker genesis-f4, antes de editar)

| Prueba | Resultado |
|---|---|
| `npm run verify` | exit 0, **103 unitarias** |
| F0 / F1 / F2 / F3 SQL | **117/117 · 30/30 · 107/107 · 74/74** (F3 incluye el camino antiguo cerrado de F3.1) |
| Fotos opcionales | **13/13** |
| E2E alojadas | Verdes al cierre de F3 sobre el mismo catálogo (F3 24/24, F2 41/41, F1 32/32, alta 27/27); se repiten como regresión |

## Inventario de fuentes

| Fuente | Identificador | Propietario | Estados | Permisos de lectura | Fecha | Aparece cuando | Se resuelve cuando | Destino |
|---|---|---|---|---|---|---|---|---|
| Chat privado | `chat_messages` (`PRIVATE`, emisor/destinatario) | Atleta ↔ coach asignado | Sin estados, **sin acuses ni lecturas** | RLS: emisor, destinatario, `can_private_chat_with` | `created_at` | Último mensaje del par es del atleta (sin respuesta del coach después) | El coach responde. El acuse administrativo no responde: un mensaje nuevo del atleta reabre | `/chat` con el atleta |
| Muro y sala de coaches | `GLOBAL_WALL`, `COACHES_ROOM` | Comunidad | — | Por canal | — | **Nunca** (no son peticiones personales) | — | — |
| Women's compartido | `womens_performance_shares` (`request_id`, `focus`) | Atleta | Compartido, respondido (`responded_at`), revocado (`revoked_at`) | Coach Élite asignado y atleta elegible (`womens_performance_eligible`) | `shared_at` | Compartido, no revocado, sin respuesta | Respuesta, revocación, reasignación o pérdida de elegibilidad | Ficha del atleta |
| Diario Women's | `womens_performance_checkins` | Atleta | — | Solo la atleta | — | **Nunca** en la bandeja | — | — |
| Propuestas F2 | `nutrition_proposals.id` | Coach (tarea) | PENDING, READY, REVIEW_REQUIRED, BLOCKED, IN_REVIEW, SUPERSEDED, CLOSED | Coach Evolución/Élite asignado | `updated_at` | Estado abierto | SUPERSEDED (otra revisión) o CLOSED | Ficha → Nutrición |
| Rutina por auditar | `athletes_profile.routine_status = 'PENDING_AUDIT'` | Coach | NEW, PENDING_AUDIT, APPROVED | Coach asignado (editar: Evolución/Élite) | Aviso `ROUTINE_REVIEW` (si existe) | PENDING_AUDIT | APPROVED u otro | Ficha → Entreno |
| Cambio de objetivo | `athlete_goal_changes.id` | Coach asignado | PENDING_ATHLETE, PENDING_COACH, APPROVED, REJECTED, CANCELLED | Coach asignado (cualquier plan) | `submitted_at` | PENDING_COACH | Aprobado, rechazado o cancelado | Ficha → General |
| Reevaluación | `protocol_reassessment_requests.id` | Coach asignado | Igual que cambio de objetivo | Coach asignado | `submitted_at` | PENDING_COACH | Igual | Ficha → General |
| Objetivo heredado ambiguo | `athletes_profile.goal` sin código (`genesis_goal_code` nulo) | Coach | — | Coach asignado | — (sin fecha) | Texto heredado no canónico y sin cambio de objetivo abierto | El objetivo pasa a código | Ficha → General |
| Programa | `athlete_programs.id` | Coach | PENDING_ACTIVATION, SCHEDULED, ACTIVE, PAUSED, EXPIRED, CANCELLED | Coach asignado; atleta propio | `starts_at`, `ends_at` (fijas; la pausa **no** las mueve) | Ventana de renovación, vencimiento reciente, hito | Programa posterior creado (renovación), cancelado, fuera de ventana | Ficha → General |
| Versión nutricional con fin | `athlete_nutrition_plan_versions.ends_on` | Coach | APPROVED vigente | Coach Evolución/Élite | `ends_on` (fecha real) | Vigente y termina en ≤ 14 días sin sucesora programada | Sucesora programada o fin | Ficha → Nutrición |
| Calendario y cobertura F3 | Contextos, registros schema 5, calendario | Atleta y coach Élite | Estados canónicos de F3 | Coach Élite asignado | Fechas locales | Tendencias e inactividad (Élite) | Nuevos datos | Ficha → Seguimiento |
| Sesiones Trainer Pro | `athlete_training_sessions.id` | Atleta | Registrada | Coach asignado | `completed_at` (servidor) | Registro elegible | — | Ficha → Entreno |
| Pesajes | `athlete_photos.weight_recorded` (kg) | Atleta | — | Coach asignado | `created_at` | **Nunca** como tarjeta: dato descriptivo; sin una expectativa medible autorizada no hay alerta | — | Ficha → Galería |
| Avisos | `system_notifications` | Destinatario | `read` | Destinatario | `created_at` | **No** se crean avisos nuevos desde la bandeja | — | — |
| Horarios del atleta | `athlete_schedules` | Atleta | — | Lectores del perfil | — | **No fiable**: sin uso en la app y escrito solo por el atleta; no es cadencia autorizada | — | — |
| Capacidad | F0: `genesis_coach_athlete_capacity`, `genesis_coach_active_athlete_count` (5/15/149, conteo real) | Servidor | — | Coach propio | — | — | — | — |
| Capacidad heredada | `coaches_profile.max_clients_limit`, `active_clients_count` | — | Nadie los mantiene; marcadas `LEGACY` (comentario de columna) | — | — | — | **Hecho:** la lista de coaches referidos lee `genesis_referred_coaches()` (conteo canónico de F0); sin lectores en la interfaz; sin relleno ni borrado | Ajustes → Referidos |

**Brechas encontradas:**
- El chat no tiene seguimiento ni acuses. Se deriva del último mensaje de cada par atleta–coach, sin copiar su texto; el acuse
  administrativo es un estado de la tarjeta y se invalida cuando llega un mensaje nuevo del atleta.
- No hay cadencia fiable para Ignición y Evolución: su inactividad es «seguimiento no evaluable».
- La pausa no tiene fechas propias: se respeta el contrato (sin extensión del programa).
- No existe periodicidad de revisión: solo fechas reales (`ends_at` del programa y `ends_on` de la versión nutricional).

## Implementación (resumen; contrato completo en el informe de cierre)

| Pieza | Qué hace |
|---|---|
| `private.triage_decisions` / `private.triage_events` | Decisión vigente por actor y tarjeta (OPEN implícito, SNOOZED, INFO_REQUESTED, DISMISSED) con revisión; eventos con `request_id` para idempotencia. Sin textos de mensajes, diarios ni Women's |
| Reglas puras (`private.genesis_triage_*`) | Parámetros versionados `f4-triage-1`; «ahora» explícito solo en `private`; zona operativa como F3 (sin válida, UTC) |
| `public.genesis_coach_triage(action, payload)` | `READ` paginado (≤ 25 tarjetas, cursor estable, contadores por cola y estado, búsqueda y filtro de atleta en servidor) y `SNOOZE`/`REQUEST_INFO`/`DISMISS`/`REOPEN` con revisión esperada. Nunca aprueba, envía ni prescribe |
| `public.genesis_athlete_reminders(action, payload)` | Recordatorios propios del atleta (renovación, hito, retorno); descarte idempotente, independiente del coach |
| `public.genesis_referred_coaches()` | Lector canónico de los coaches referidos (atletas activos reales y tope del plan) |
| Cliente | Pestaña «Hoy» del coach (`CoachTriagePanel`), recordatorios del atleta (`AthleteReminders`), borrador de chat editable con confirmación explícita (`Chat.jsx`), servicio y dominio puros (`triageService.js`, `coachTriage.js`), ES/EN, a11y y móvil |

**Colas:** CONTACT (chat sin responder, Women's compartido, arranque sin registros), REVIEWS (propuestas F2, rutina por auditar,
cambio de objetivo, reevaluación), CONTINUITY (objetivo heredado ambiguo, renovación, vencido reciente, hitos 28/56, fin de
versión nutricional sin sucesora) y RECORDS (inactividad ≥ 72 h y caída de cobertura de 20 pp, solo Élite).

## Evidencia

| Prueba | Dónde | Resultado |
|---|---|---|
| `npm run verify` | Local | exit 0, **119 unitarias** (103 → 119) |
| SQL F4 (reglas 43 + RPC 49) | Docker y revisión instalada | **92/92** y **92/92** (incluye T.17, sin acceso) |
| Ciclo aplicar → revertir → reaplicar | Docker | **11/11** (reversión exacta sin datos; con datos conserva decisiones y eventos) |
| Concurrencia real | Docker | **18/18** (dos sesiones, `request_id` repetido y reutilizado, reintento retrasado, lectura no bloqueada, recordatorios, 10 rondas) |
| Paridad de cobertura SQL ↔ cliente F3 | Docker | **5/5** |
| Escala (texto final) | Docker | **9/9**: 105 y 149 atletas; 1.ª página 25 tarjetas y 17 388 / 17 460 B; HTTP p95 524 / 490 ms; recorrido completo sin duplicados ni N+1; atleta 150 rechazado; índices de F4 justificados (33 659 frente a 36 015 bloques) |
| E2E local | Docker | **22/22** (`f402a3c2`; C.2/C.3 necesitan Realtime) |
| Ensayo de aplicación | Revisión (revertido) | Huella dentro de la transacción **idéntica** a Docker; catálogo sin cambios |
| Instalación y registro | Revisión | Catálogo = estado F4; historial **93**; sha256 del texto registrado = blob de Git (`c1e87af54c0b…`) |
| E2E F4 | Revisión instalada | **23/23** (`f46b8726`): siete perfiles, prefill y envío confirmado con Realtime, revocación Women's, conflicto entre dos sesiones, ES/EN y móvil; 0 peticiones a producción |
| Regresiones | Revisión instalada | F0 **117/117**, F1 **30/30**, F2 **107/107**, F3 **74/74**, fotos **13/13**; F3.1 adversarial **9/9**; E2E F3 **24/24**, F2 **41/41**, F1 **32/32**, alta **27/27**, Women's **3/3** |
| Datos | Revisión | **52/52** tablas previas idénticas en filas y contenido; 2 tablas nuevas de F4 con 0 filas; 0 residuos QA de las corridas |

Evidencias versionadas: `docs/audits/f4-lab-review-evidence-2026-12-02.json`, `docs/audits/f4-hosted-e2e-2026-12-02.json` y
las regresiones `docs/audits/*-f4-*.json`.

## Próximo paso exacto

Revisión del cierre de F4 por Diego. Sin integrar en `develop` ni empezar F5 hasta la aceptación.

## Bloqueos y procesos activos

- Sin bloqueos.
- Docker `genesis-f4` en marcha (54510–54519) con F4 aplicada y sin datos QA. Los demás laboratorios (`genesis-f3`, `genesis-f0`,
  `genesis-a25`, `genesis-local-lab`) no se tocan.
- Las 19 cuentas `qa-*`/`f0-*` presentes en revisión son **anteriores** a F4 (la instantánea de `auth.users` es idéntica antes y
  después): fixtures ajenos, no se borran.

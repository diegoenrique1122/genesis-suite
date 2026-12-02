# F4 · Checkpoint (lote de actualización: decisiones de hoy y recordatorios de continuidad)

> **Numeración.** Esta F4 es la del lote de actualización de diciembre de 2026. No es la F4 de
> `docs/GENESIS_MASTER_ROADMAP_2026_11.md`. En el mapa histórico corresponde sobre todo a **F3.2** (tablero y roster del coach),
> **F6.5** (el coach visualiza datos y alertas reales), **F9.1–F9.2** (comunicación y notificaciones) y **F1.3** (renovación).

Última actualización: 2 de diciembre de 2026 (UTC).

## Estado

**EN CURSO.** Base, inventario y contrato (F4.0).

## Base y entornos

| | |
|---|---|
| Base | `develop` = `f3-closed` = `3a22065bd31062d60f5b7a283ca77f7c1bddc0f0` (limpio; F3 y F3.1 integradas) |
| Rama | `feat/fase-4-coach-triage`; primer commit `148b1d4`: cierre documental de F3 aceptado e integrado, ventana hoy/ayer confirmada |
| Copia de trabajo | `C:\Users\diego\genesis-f4`, sin `.env*`; CLI enlazado a `tmavvpogmyhecocmhrtz` |
| Otras copias | Sin tocar (`genesis-f1` con `develop`, `genesis-f3` con la rama de F3, etc.); stashes intactos |
| `main` | Local `2eb55d3` (referencia antigua); `origin/main` `b1d00ca`; ninguno es el paquete servido por Netlify |
| Revisión | Estado `f31`, historial **92** (F3 `20261202161645` y F3.1 `20261202181702` registradas; camino antiguo cerrado) |
| Laboratorio | Docker `genesis-f4` (54510–54519), espejo **exacto** de revisión (183 funciones, 82 políticas, 40 disparadores, 49 tablas) |
| Producción | `kfcprkjhlcimdfcxputm`: fuera de alcance |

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
| Pesajes | `athlete_photos.weight_recorded` (kg) | Atleta | — | Coach asignado | `created_at` | ≥ 3 pesajes en ≥ 3 semanas y uno nuevo en 7 días (informativo) | — | Ficha → Galería |
| Avisos | `system_notifications` | Destinatario | `read` | Destinatario | `created_at` | **No** se crean avisos nuevos desde la bandeja | — | — |
| Horarios del atleta | `athlete_schedules` | Atleta | — | Lectores del perfil | — | **No fiable**: sin uso en la app y escrito solo por el atleta; no es cadencia autorizada | — | — |
| Capacidad | F0: `genesis_coach_athlete_capacity`, `genesis_coach_active_athlete_count` (5/15/149, conteo real) | Servidor | — | Coach propio | — | — | — | — |
| Capacidad heredada | `coaches_profile.max_clients_limit`, `active_clients_count` | — | Nadie los mantiene | — | — | `active_clients_count` lo leía la lista de coaches referidos | Se migra a la fuente canónica | — |

**Brechas encontradas:**
- El chat no tiene seguimiento ni acuses. Se deriva del último mensaje de cada par atleta–coach, sin copiar su texto; el acuse
  administrativo es un estado de la tarjeta y se invalida cuando llega un mensaje nuevo del atleta.
- No hay cadencia fiable para Ignición y Evolución: su inactividad es «seguimiento no evaluable».
- La pausa no tiene fechas propias: se respeta el contrato (sin extensión del programa).
- No existe periodicidad de revisión: solo fechas reales (`ends_at` del programa y `ends_on` de la versión nutricional).

## Próximo paso exacto

Migración F4 (estados de tarjetas, eventos e idempotencia; reglas y hechos agregados en servidor; RPC del coach y del atleta;
lector canónico de capacidad) con reversión y suite SQL en Docker `genesis-f4`.

## Bloqueos y procesos activos

- Sin bloqueos.
- Docker `genesis-f4` en marcha (54510–54519). Los demás laboratorios (`genesis-f3`, `genesis-f0`, `genesis-a25`, `genesis-local-lab`)
  no se tocan.

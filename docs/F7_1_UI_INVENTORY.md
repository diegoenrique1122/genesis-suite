# F7.1 (diciembre) · Command Center · Inventario de interfaz previo

> **Numeración.** «F7.1 diciembre» = Command Center para Coach y Super Admin (encargo «F7.1 DE DICIEMBRE · COMMAND CENTER Y
> CIERRE VISUAL»). La F7 histórica del mapa (Women's Performance, F7.1–F7.4) conserva su numeración; sus avances quedaron
> incorporados en la F6 del lote de diciembre.

Fecha: 6 de diciembre de 2026. Modo lectura: este documento no cambia código. Base leída: `981e8e8` (punta de
`feat/fase-6-womens-storage-pilot`), en la copia `C:\Users\diego\genesis-f7-1` **desacoplada, sin rama** (la rama
`feat/fase-7-1-command-center-ui` se crea desde el `develop` resultante cuando F6 esté aceptada e integrada).

## 0. Puerta de entrada (verificada el 6 dic 2026)

| Comprobación | Resultado |
|---|---|
| `git fetch --prune --tags origin` | Sin novedades |
| `origin/main` | `1063cd0` (PR #8, F5 publicada) |
| `develop` (local, sin remoto) | `5502d15` = `f5-closed`. **No contiene** `1063cd0` ni F6 |
| `feat/fase-6-womens-storage-pilot` | `981e8e8`; contiene `1063cd0` (merge `6ec075a`) y `develop` → el avance de `develop` sería un *fast-forward* |
| Etiqueta `f6-closed` | **No existe** (`f1`–`f5-closed` sí) |
| Aceptación visual de F6 | **No consta** (`CLOSING_REPORT_F6.md` §6: «Pendiente: la confirma Diego») |
| Revisión `tmavvpogmyhecocmhrtz` (solo lectura) | `f63`, historial **104**, 0 trabajos de retención, cron sin cambios |
| Ramas, etiquetas y stashes | Sin tocar (2 stashes conservados) |

**Paso exacto pendiente (en este orden):**
1. Diego acepta F6 en revisión (aceptación visual con cuentas QA preparadas para ello).
2. Con autorización expresa: avanzar `develop` por *fast-forward* hasta el commit de cierre aceptado de F6 (`981e8e8`, o el commit
   que registre la aceptación) y crear la etiqueta `f6-closed` sobre él.
3. Entonces, en esta copia: `git switch -c feat/fase-7-1-command-center-ui develop` y comprobar que la base contiene `1063cd0`
   y `f6-closed`.

## 1. Rutas implicadas

| Ruta | Roles (`ProtectedRoute`) | Modo | Pantalla | Vistas internas | ¿Vista en la URL? |
|---|---|---|---|---|---|
| `/super-admin` | SUPER_ADMIN | ADMIN | `SuperAdminDashboard` | DASHBOARD, ATHLETES, SETTINGS, METRICS | **No** (estado local) |
| `/coach` | SUPER_ADMIN, COACH | COACH | `CoachDashboard` | ROSTER («Mi Tribu»), TODAY («Hoy»), TRACKING («Seguimiento») | **No** |
| `/coach/client/:id` | SUPER_ADMIN, COACH | COACH | `ClientProfile` | OVERVIEW, TRAINING, NUTRITION, DISCIPLINE, GALLERY, HISTORY | Solo al entrar (`?tab=`, `?evaluar=`); cambiar de pestaña no actualiza la URL |
| `/coach/settings` | SUPER_ADMIN, COACH | COACH | `CoachSettings` | Pestañas `GenesisTabs` (Preferencias, marca Élite, atajo, correo…) | No |
| `/coach/notifications` | SUPER_ADMIN, COACH | COACH | `CoachNotifications` | — | — |
| `/chat` | los tres | — | `Chat` | GLOBAL_WALL, COACHES_ROOM, PRIVATE | **No**; solo `location.state` de una tarjeta de «Hoy» |
| `/`, `/register/*` | público | — | Login y registro | — | Apariencia fija (`DEFAULT_THEME`) |
| `/client…` | portal del atleta | ATHLETE | `ClientDashboard`, apps | — | Relevante para §4 (confirmación breve) y la marca heredada |

Consecuencia para «rutas directas, recarga y Atrás/Adelante»: hoy una recarga en `/coach` vuelve siempre a «Mi Tribu», y en
`/super-admin` a «Resumen». F7.1 debe llevar la vista a la URL sin romper los `?tab=` que ya usan «Hoy» y las notificaciones.

## 2. CoachDashboard (`src/pages/CoachDashboard.jsx`)

**Marco:** `GenesisAppShell` (marca, `contextLabel` «Centro de Control», insignia del plan) con navegación de 3 botones
(`aria-current`) y acciones: Ajustes → `/coach/settings`, `NotificationCenter`, Cerrar sesión. **Sin selector de idioma** (el
idioma del coach está en Ajustes → Preferencias, `user_preferences.preferred_locale`).

| Vista | Controles y destino | Fuente de datos |
|---|---|---|
| Mi Tribu | Resumen (auditorías pendientes, en espera, medidor de programas activos, **plazas**); métricas Roster/Activos/Auditorías; tarjeta «Red de Comunicaciones» → `/chat`; tarjeta «Adquisición de Clientes» → modal de códigos (copiar IGN/EVO/PRO, bloqueados según `canCoachSellAthletePlan`); `CoachInvitations` solo si `VITE_COACH_ATHLETE_INVITATIONS`; «Radar Global» → `/coach/client/:id` | `coaches_profile` (`*`, propio); `athletes_profile` (`id, user_id, full_name, b2c_plan, routine_status`) por `coach_id`; RPC `get_coach_roster_activity`; `athlete_programs` (SCHEDULED/ACTIVE/PAUSED) |
| Hoy | `CoachTriagePanel` (F4–F6) | RPC `genesis_coach_triage` (READ paginado ≤ 25, búsqueda en servidor ≤ 60 caracteres, `athlete_id`, cursor) |
| Seguimiento | 2 métricas y lista → `/coach/client/:id?tab=overview` | El mismo roster |

**Plazas (5/15/149).** La interfaz calcula `stats.active` contando solo programas `ACTIVE`
(`CoachDashboard.jsx:146,184`). El servidor (`genesis_coach_athlete_capacity()`, F0) cuenta atletas con cuenta ACTIVE y programa
ACTIVE, SCHEDULED o PAUSED vigente, con el tope de `private.genesis_coach_plan_athlete_cap`. La ficha ya usa la RPC
(`ClientProfile.jsx:588`); el panel no. F7.1 debe mostrar la respuesta del servidor (y «no aplica» para Super Admin en modo
coach, que recibe `GENESIS_CAPACITY_COACH_REQUIRED`).

## 3. SuperAdminDashboard (`src/pages/SuperAdminDashboard.jsx`)

**Marco propio** (no usa `GenesisAppShell`): barra superior con `NotificationCenter` (`showSystemActivity`; ADMIN_REQUEST →
Resumen con la solicitud resaltada; NEW_ATHLETE → `/coach/client/:id`), 4 botones de vista **sin `aria-current`/`aria-pressed`**,
`LocaleToggle` **oculto en móvil** (`hidden sm:inline-flex`) y Cerrar sesión. Aviso persistente de reconciliación de eliminación.

| Vista | Acciones publicadas | Fuente |
|---|---|---|
| Resumen | Actualizar; solicitudes PENDING (aprobar/rechazar); coaches pendientes (aprobar); directorio de coaches (editar códigos, detalle, suspender/reactivar, eliminar, ver sus atletas); `AdminAnalytics` | `super_admin_settings`, `coaches_profile *`, `users_master (id, role, account_status, email)`, `athletes_profile (id, user_id, coach_id, full_name, b2c_plan, created_at)`, `admin_requests` PENDING |
| Atletas | Buscar por nombre (minúsculas, **sensible a acentos**), filtrar por coach | Lo ya cargado |
| Ajustes | Apariencia (`ADMIN_THEMES`, `localStorage genesis_admin_theme`), marca de agua, opacidad, tamaño, `instagram_handle` | `super_admin_settings`, `genesis_brand_assets` |
| Métricas del piloto | `PilotMetricsPanel` | RPC `genesis_pilot_metrics` |

Las lecturas no tienen `range`: el volumen queda acotado por el `max_rows` de la API del proyecto, que no está en el repositorio
(no verificado). Es un límite de cobertura a declarar para la paleta.

Escrituras directas a tablas desde el navegador (`admin_requests`, `coaches_profile`, `super_admin_settings`; en
`CoachNotifications`, `system_notifications`): son previas. Pasarlas a RPC sería backend: **fuera de F7.1**, se registran sin tocar.

## 4. Piezas reutilizables

- **Marco y navegación:** `GenesisAppShell` (marca/logo/firma, acciones, navegación con `aria-current`), `GenesisTabs` (tabindex
  itinerante, flechas/Inicio/Fin), `GenesisUi` (superficie, encabezado, métrica, anillo, vacío).
- **Notificaciones:** `NotificationCenter` y `services/notificationTarget.js` (destinos por rol; coach → ficha con `?tab=`).
- **Tema:** `ThemeContext` (preajustes dark/midnight/crimson/cyberpunk/emerald/light; coach con `theme_id` **solo Élite**, el resto
  oscuro; Super Admin por `localStorage`; rutas públicas con `DEFAULT_THEME`; variables `--genesis-accent`, `--genesis-accent-ink`
  [solo distingue `#2563eb`], `--genesis-surface`, `--genesis-border`, `--genesis-text`; el claro se corrige con reglas
  `!important` sobre `text-white`/`text-neutral-*`, **no sobre ámbar**). Firma (`genesis_platform_signature`) y atajo del coach
  (`genesis_coach_shortcut`).
- **Idioma:** `LocaleContext` + `LocaleToggle` (Login, registros y Super Admin; no en el portal del coach).
- **Permisos por plan:** `core/plans/planDefinitions.js` (topes, venta) y `core/entitlements/appEligibility.js`
  (`canCoachEditTraining`, `canCoachManageNutrition`, `canCoachUseEliteModule`, `canUseHormonal`).
- **Compuertas:** `utils/invitationFlags.js` (`VITE_COACH_ATHLETE_INVITATIONS`), `utils/trainerProFlags.js` (V2): no se tocan.

## 5. Paleta Cmd+K: material disponible y huecos

- **Coach:** el roster ya cargado en `/coach` (id, nombre, plan, estado del programa, `user_id`). Destinos reales por atleta:
  General (`?tab=overview`), Entreno (`training`), Nutrición (`nutrition`), Seguimiento (`discipline`), Historial (`history`). La
  ficha pinta las seis pestañas para cualquier plan; la paleta debe filtrar con `appEligibility` (Seguimiento = módulo Élite;
  Nutrición según `canCoachManageNutrition`).
- **Chat por atleta: no existe enlace directo.** `/chat` abre el primer contacto salvo que llegue el estado de una tarjeta de
  «Hoy» (`parseChatTriageState`, exige tarjeta). Hace falta un mecanismo solo de interfaz (p. ej. `/chat?con=<user_id>` validado
  contra los contactos que el propio chat ya carga). **Decisión a aprobar.**
- **Fuera de `/coach`** (ficha, ajustes) el roster no está cargado: o la paleta reutiliza una única lectura ya existente por
  sesión, o se limita a las pantallas del marco. **Decisión a aprobar.**
- **Invitaciones:** solo con la compuerta encendida y `canCoachSellAthletePlan`; en producción la compuerta está apagada.
- **Super Admin:** entidades ya cargadas (coaches activos y pendientes, atletas con nombre/plan/coach, solicitudes PENDING) y
  acciones publicadas (las vistas, ir a una solicitud, ver los atletas de un coach, ajustes, métricas). Los datos cargados no
  incluyen diarios ni Women's; la paleta no añade lecturas. Límite: el de `max_rows` (§3).
- Búsqueda: hoy solo la del directorio de Super Admin (sensible a acentos) y la de «Hoy» (servidor). No hay normalización común.

## 6. «Decisiones de hoy» y «Tablero de flujo»

Contrato vigente (F4–F6, `utils/coachTriage.js`, `services/triageService.js`): colas CONTACT/REVIEWS/CONTINUITY/RECORDS; estados
OPEN/SNOOZED/INFO_REQUESTED/DISMISSED; tipos CHAT, WOMENS, INACTIVITY, PROPOSAL (DRAFT_READY, DRAFT_WITHOUT_MENU,
PENDING_CALCULATION, NEEDS_INFO, ELIGIBILITY_BLOCK, IN_REVIEW), ROUTINE, GOAL_CHANGE, REASSESSMENT, GOAL_AMBIGUOUS, RENEWAL,
EXPIRED, MILESTONE, NUTRITION_END, COVERAGE, PERFORMANCE_TREND, VOLUME_REFERENCE, PAIN_SIGNAL; acciones REVIEW, REPLY, SNOOZE
(1/3/7), DISMISS (motivo), REQUEST_INFO, CONGRATULATE, COORDINATE_RENEWAL, REOPEN; páginas ≤ 25 con `next_cursor`, totales por
cola y estado, y resumen «no evaluable».

Propuesta de columnas (a validar en el plan, con pruebas de colisión):

| Columna | Señales (sin lecturas nuevas) |
|---|---|
| Encuesta / Borrador | PROPOSAL (DRAFT_*, PENDING_CALCULATION, NEEDS_INFO, ELIGIBILITY_BLOCK), GOAL_AMBIGUOUS; roster: sin programa (sala de espera) |
| Pendiente de revisión / Atención | ROUTINE, PROPOSAL IN_REVIEW, GOAL_CHANGE, REASSESSMENT, CHAT, WOMENS, PAIN_SIGNAL, INACTIVITY, COVERAGE, PERFORMANCE_TREND, VOLUME_REFERENCE; roster: `routine_status = PENDING_AUDIT` |
| Activo en seguimiento | Programa ACTIVE **sin tarjeta abierta en lo cargado** (se rotula así, nunca «al día») |
| Hito / Renovación | MILESTONE, RENEWAL, EXPIRED, NUTRITION_END |

Orden propuesto si coinciden señales: Atención > Encuesta/Borrador > Hito/Renovación > Activo. El tablero declara su cobertura
(«N de M tarjetas abiertas cargadas»); WOMENS solo aparece si el servidor la envía (revocación y reasignación se revalidan con
el arnés de F4). Las tarjetas enlazan con `linkTarget` existente; resolver/aplazar/descartar siguen en su menú actual.

## 7. Movimiento

- Existe `--genesis-transition: 180ms` y una regla global `prefers-reduced-motion` (`index.css:704`).
- **17 usos de `animate-in fade-in slide-in-*` son inertes**: Tailwind no tiene el plugin (`tailwind.config.js`, `plugins: []`).
- 32 usos de `backdrop-blur`; el modal de adquisición lo aplica a pantalla completa, sin Escape ni devolución del foco.
- Copiar código marca «copiado» sin esperar a `navigator.clipboard.writeText` (`CoachDashboard.jsx:170`).
- Sin dependencias de animación (`package.json`); F7.1 no añade ninguna.

## 8. Marca blanca y deuda visual

- **`text-amber-300`: 32 usos en 12 archivos** (CoachMonitoringPanel 5, NutritionEffectivePlan 5, TrainingExecutionReport 7,
  NutritionDraftEditor 4, NutritionVersionsPanel 3, AppTrainerPro 2, y 1 en CoachInvitations, NutritionSurvey, ClientProfile,
  CoachDashboard, MonitoreoDisciplina, SuperAdminDashboard). Estimación previa (a medir en navegador): ≈ 13:1 sobre `#111`, pero
  ≈ 1,4:1 sobre blanco y ≈ 1,3:1 sobre `#f5f5f5` → falla en el tema claro (coach Élite con `light`, Super Admin «light»).
- **D9** (`utils/adminDisplayText.js`), **D10** (`.genesis-public-auth`, botón «Override» `green-700`) y **D11**
  (`utils/authReloadPolicy.js`): pruebas existentes en `tests/unit/closure-ui-text.test.mjs` y arneses `admin-labels-browser`,
  `register-contrast-browser`, `ui-sweep-browser`. Se ejecutan primero; solo se corrige lo que falle.
- Login y registro: apariencia fija por `DEFAULT_THEME` en rutas públicas; no se toca.

## 9. Inventario de controles (línea base)

`node tools/audit/controls-inventory.mjs --out <scratchpad>` sobre `981e8e8`, sin refrescar catálogo: **459 controles** (429 el
4 dic). Rutas del encargo:

| Ruta | Controles | Nombrados en arnés e2e | Sin prueba que los nombre |
|---|---:|---:|---:|
| `/coach` | 43 | 5 | 33 |
| `/super-admin` | 43 | 16 | 26 |
| `/coach/client/:id` | 203 | 88 | 115 |
| `/coach/settings` | 27 | 7 | 20 |
| `/coach/notifications` | 8 | 0 | 8 |
| `/chat` | 14 | 1 | 13 |

## 10. Pruebas reutilizables

Unitarias (`tests/unit`, 19 archivos): `coach-triage`, `coach-capacity`, `coach-ui-accessibility`, `closure-ui-text`,
`f6-interface`, `entitlements-profiles`, entre otras. Arneses (`tools/review`): `f4-hosted-e2e` (siete perfiles, «Hoy»,
revocación Women's), `f5-hosted-e2e`, `f6-ui-browser --target review`, `d13-triage-latency`, `f5-triage-http-probe`,
`f5-today-ui-timing`, `theme-brand-browser`, `access-brand-browser`, `palette-transitions-browser` (paletas de color),
`ui-sweep-browser`, `localization-browser`, `statistics-notifications-browser`, `womens-performance-browser`; escala 105/149 con
`scripts/lab/f5-release-http-benchmark.mjs`.

## 11. Hallazgos observados en el código (se confirman en navegador antes de corregir)

1. Plazas calculadas en el cliente con un criterio distinto del servidor (§2).
2. En inglés, los botones de copiar quedan activos con «Pending Super Admin» (`includes('Pendiente')`, `CoachDashboard.jsx:699,750,803`).
3. Éxito de copiado sin confirmar el portapapeles (§7).
4. Errata «contus clientes» (`CoachDashboard.jsx:675`).
5. Vistas fuera de la URL en `/coach`, `/super-admin` y al cambiar de pestaña en la ficha (§1).
6. Super Admin: botones de vista sin estado accesible; idioma oculto en móvil (§3).
7. Modal de adquisición sin Escape ni devolución del foco (§7).
8. Búsqueda del directorio sensible a acentos (§3).
9. Animaciones `animate-in` inertes (§7).
10. Chat sin enlace por atleta (§5).
11. Escrituras directas a tablas previas: fuera de alcance (§3).

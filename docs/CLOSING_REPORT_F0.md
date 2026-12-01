# Reporte oficial de cierre · Fase 0 (F0) · Génesis OS

Fecha: 30 de noviembre de 2026 · Rama: `chore/fase-0-test-harness` (local, sin publicar) · Copia de trabajo: `C:\Users\diego\genesis-f0`

> **Numeración.** «F0» aquí es la del mapa de fases del encargo del 30-nov (F0 a F6). No es la F0 de
> `GENESIS_MASTER_ROADMAP_2026_11.md`, que tiene su propia numeración de F0 a F11 y donde F1–F5 ya tienen trabajo cerrado.

**Estado:** implementado y validado en Docker local. En staging (`tmavvpogmyhecocmhrtz`) está validado con un ensayo
transaccional, pero **la migración no está aplicada**: su aplicación se rechazó en el aviso de permisos. Nada está publicado.

---

## A. Diagnóstico de línea base

### A.1 Repositorio y destino

| Comprobación | Resultado |
|---|---|
| Copia de trabajo original `C:\Users\diego\genesis-suite` | Rama `integration/f5-2-a25` @ `0974e7f`, limpia y 35 commits por detrás de `main`. **El CLI está enlazado a `kfcprkjhlcimdfcxputm` ("Genesis Suite") y `.env.local` apunta a ese mismo proyecto.** Por eso F0 se detuvo y se movió a otra copia de trabajo. |
| Base usada | `main` @ `2eb55d3` (referencia histórica «F5 \| reemplazar IA por historial exportable»), sin revertir nada |
| Copia de trabajo de F0 | `C:\Users\diego\genesis-f0`, rama nueva `chore/fase-0-test-harness`, CLI enlazado a `tmavvpogmyhecocmhrtz` (genesis-f5-review) y sin `.env*` |
| `.gitignore` | Cubre `.env`, `.env.*` (salvo `.env.example`), `supabase/.temp/` y `.lab/`. No hay ningún `.env` versionado en `main` |
| Variables de entorno activas | No hay `SUPABASE_*`, `PG*` ni `DATABASE*` |
| Docker | 29.8.2. Copias locales en marcha: `genesis-local-lab` (ahora **con 0 tablas en public**) y `genesis-a25` (31 tablas, 3005 usuarios de prueba). F0 crea la suya propia: `genesis-f0` |
| Commit «F0» previo | `0974e7f` en `integration/f5-2-a25` solo añade `.vscode/extensions.json` y no guarda relación con esta F0 |

### A.2 Migraciones: local (`main`) frente a staging

- El remoto tiene 82 versiones y `main` tiene 77 archivos, más el de F0.
- Las 77 existen en el remoto por nombre: **55 con la misma versión y 22 con otra versión**, porque se aplicaron por API con su propia marca de tiempo.
- **5 están solo en el remoto:** `genesis_f5_review_base_chunks_06_to_08`, `genesis_f5_review_base_permissions_and_services`, `goal_change_owner_guard`, `push_dispatch_in_memory` y `womens_performance_revoke_on_profile_change`.
- Por eso `supabase db push --dry-run --linked` **falla antes de comparar** (`LegacyDbPushMissingLocalError`, 27 versiones remotas desconocidas). No se reparó el historial: eso reescribe el remoto y es una decisión tuya. En su lugar se usó un ensayo transaccional (ver C.3).

### A.3 Inventario técnico

| Ítem | Estado | Nota |
|---|---|---|
| `docs/GENESIS_MASTER_ROADMAP_2026_11.md` | Verificado | Existe; numeración propia F0–F11 (ver aviso inicial) |
| `docs/GENESIS_MASTER_CONTINUITY_RECONCILED.md` | Verificado | Existe (1538 líneas) |
| `src/App.jsx` | Verificado | Rutas de los 7 perfiles recorridas en navegador (C.4) |
| `src/pages/ClientOnboarding.jsx` | **Discrepancia** | La interfaz trata las fotos como opcionales, pero en staging `complete_athlete_onboarding` vuelve a exigir 3 fotos (`THREE_PHOTOS_REQUIRED`). Causa: la migración de invitación nominal (`20261130120000` en `main`, `20261129025057` en staging) redefine la función a partir de la versión anterior a `optional_onboarding_photos`. Además deja el aviso con texto mal codificado (`Â¡Nuevo Atleta…`). **Queda para F1.** |
| `supabase/migrations/20261128051634_goal_change_review.sql` | Verificado | Existe; aplicada en staging como `20261128050838` más `goal_change_owner_guard` |
| `src/components/NutritionSurvey.jsx`, `src/utils/nutritionProposal.js`, `src/components/ProtocolReassessmentPanel.jsx` | En código | Existen; sin cambios en F0 |
| `src/utils/disciplineMeals.js` | En código · hallazgo F3 | Vincula las comidas a la versión vigente (caracterizado). `MonitoreoDisciplina.jsx:186` pide siempre `EVERY_DAY` y el selector de entrenamiento arranca en «Completado» (`useState('YES')`, líneas 89, 110 y 122) |
| `src/core/plans/planDefinitions.js` | **Discrepancia (corregida)** | Topes 5 / 50 / Infinity y sin regla de venta |
| `src/core/entitlements/appEligibility.js` | En código (ampliado) | Solo tenía `canUseHormonal` |
| Ficha del coach (`ClientProfile.jsx`) | **Discrepancia (corregida)** | La edición de rutinas era exclusiva de Élite, aunque el servidor ya permitía a Evolución. El selector ofrecía Élite según el plan del coach |
| Generador de invitaciones (`CoachInvitations.jsx`) | **Discrepancia (corregida)** | Ignición podía invitar a Evolución y Evolución a Élite |
| SQL `coach_can_assign_athlete_plan`, `resolve_coach_invite`, `complete_athlete_onboarding` | **Discrepancia (corregida)** | Ignición vendía Evolución y Evolución vendía Élite (códigos genéricos y nominales) |
| Tope de atletas en servidor | **Discrepancia (corregida)** | No existía. `coaches_profile.max_clients_limit` (por defecto 5) y `active_clients_count` (0) no se usan ni se mantienen; Ajustes muestra `active_clients_count` en los referidos y siempre vale 0 (para F4) |
| RLS de Women's Performance | Verificado | Super Admin no lee diarios; coach ajeno, revocación y reasignación cortan el acceso. Faltaba exigir coach Élite (corregido) |
| RLS de Disciplina (`daily_logs`) | **Discrepancia (corregida)** | El coach asignado de cualquier plan leía Disciplina |
| Marca blanca en servidor | **Discrepancia (corregida en tablas)** | El logo y la firma ya exigían Élite, pero `theme_id` y las marcas de agua no |
| Antiguo Auditor IA | Verificado (retirado) | No hay ninguna Edge Function de IA en el repo (`genesis-account-lifecycle`, `genesis-athlete-boundary` y `genesis-push-delivery`) ni en staging (solo las dos primeras; `genesis-push-delivery` no está desplegada allí). Quedan restos inertes: el indicador `clinicalAI` en `planDefinitions` (sin uso), la columna `ai_diagnosis` en las protecciones y textos «Auditoría» que se refieren a la revisión del coach |
| `UpcomingSports.jsx` / `syncWearableData.js` | Verificado | Tarjeta «En desarrollo» y motor simulado (`Math.random`); no son integraciones reales |

### A.4 Hallazgos reservados para F1–F6 (sin código en F0)

1. **F1.** Volver a aplicar las fotos opcionales y corregir la codificación del aviso en `complete_athlete_onboarding` (A.3).
2. **F1.** El esquema base no está en `supabase/migrations/`, así que `supabase db reset` no reconstruye la base. El laboratorio de F0 usa un volcado de staging.
3. **F1 / decisión.** Reconciliar el historial de migraciones de staging (22 versiones con otra marca de tiempo y 5 solo remotas) antes de volver a usar `db push`.
4. **F3.** Tipo de día real en lugar de `EVERY_DAY` y quitar «Completado» como valor por defecto (A.3).
5. **F4.** Retirar o mantener `max_clients_limit` / `active_clients_count` y mostrar las plazas reales a Super Admin.
6. **F6.** Lectura de evidencias de Disciplina en Storage y `athletes_profile.discipline_metrics` por un coach no Élite. `instagram_handle` / `communication_mode` (acceso directo Élite) quedan fuera del bloqueo de marca blanca.
7. **Higiene.** Staging conserva 23 cuentas `@example.com` de recorridos anteriores (`tools/review/*` crea cuentas persistentes). El arnés de F0 no deja ninguna.
8. **Seguridad operativa.** La copia de trabajo `genesis-suite` está enlazada al proyecto `kfcprkjhlcimdfcxputm` («Genesis Suite»). Conviene desenlazarla o trabajar siempre desde copias enlazadas a staging.

### A.5 Línea base previa (en `main` @ `2eb55d3`, antes de tocar nada)

`npm run verify` → **exit 0 en 19 s** (lint, 20 verificaciones y build). No había fallos previos.

---

## B. Cambios realizados en F0

### B.1 Regla aplicada (fuente única)

| Plan del coach | Tope de atletas activos | Vende / genera | TrainerPro y El Arquitecto | Disciplina, Women's y marca blanca |
|---|---|---|---|---|
| Ignición | **5** (bloquea el n.º 6) | Ignición | Gestión básica; nutrición en solo lectura | No |
| Evolución | **15** (bloquea el n.º 16) | Ignición y Evolución | Edita y aprueba | No |
| Élite | **149** (el n.º 150 pide «Estudio» de plan a medida) | Todo | Edita y aprueba | Sí |

«Atleta activo»: atleta asignado al coach, con cuenta ACTIVE y un programa que ocupa plaza (ACTIVE, SCHEDULED o PAUSED
con `ends_at` posterior a ahora). Se comprueba al activar, renovar o reasignar a otro coach. Los excesos que ya existan
no se tocan; solo bloquean nuevas activaciones. En staging no hay ningún coach por encima del tope nuevo.

### B.2 Migración SQL

`supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql` (sha256 `a839294d…74d6`)

- **Aditiva y reversible. No cambia columnas ni datos.**
- **Toca:**
  - Disparadores nuevos en `athlete_programs`, `athletes_profile` y `coaches_profile`.
  - Política `daily_logs_select_authorized`.
  - Funciones nuevas: `private.genesis_coach_plan_athlete_cap`, `genesis_coach_plan_can_sell`, `genesis_coach_id_can_sell`, `genesis_coach_active_athlete_count`, `genesis_assert_coach_capacity`, dos funciones de disparador de plazas, `genesis_current_coach_is_elite`, `genesis_guard_coach_white_label` y `public.genesis_coach_athlete_capacity()`.
  - Funciones redefinidas, con la misma firma y permisos: `private.coach_can_assign_athlete_plan` y `public.resolve_coach_invite`.
  - Parches con ancla comprobada en `complete_athlete_onboarding` y en las funciones de Women's `read`, `share` y `reply`.
- **Garantías:**
  - Preflight de objetos esperados.
  - Comprobación final: si algo no queda como se espera, toda la migración se revierte.
  - Bloqueo `FOR NO KEY UPDATE` de la fila del coach para serializar activaciones concurrentes.
- **Reversión:** `supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql` (sha256 `a47992c1…bb62f`).

### B.3 Interfaz y código

- `src/core/plans/planDefinitions.js`: topes 5 / 15 / 149, `sellableAthletePlans` y funciones puras (`getCoachAthleteLimit`, `getSellableAthletePlans`, `canCoachSellAthletePlan` y `getCoachCapacityState`).
- `src/core/entitlements/appEligibility.js`: `canCoachEditTraining`, `canCoachManageNutrition` y `canCoachUseEliteModule`.
- `src/utils/coachCapacity.js` (nuevo): lectura de plazas, mensajes de tope y solicitud `CUSTOM_PLAN_STUDY` a Super Admin.
- `src/pages/ClientProfile.jsx` (ficha del coach):
  - La edición y aprobación de rutinas depende del plan: Evolución y Élite.
  - El selector solo ofrece los planes que el coach puede vender.
  - Muestra las plazas «activos / tope» y bloquea «Activar programa» al llegar al tope; en Élite ofrece el botón «Solicitar estudio de plan a medida».
  - Muestra un mensaje claro si el servidor rechaza la activación por tope.
- `src/pages/CoachDashboard.jsx`: muestra «Plazas del plan X / tope» con aviso; la venta de códigos sale de la fuente única.
- `src/pages/CoachSettings.jsx`: condiciones de los 3 planes en ES/EN en la pestaña Licencia.
- `src/components/CoachInvitations.jsx`: solo ofrece los paquetes vendibles.
- `src/components/CoachMonitoringPanel.jsx`: avisa de que Disciplina es exclusiva Élite.
- `src/pages/SuperAdminDashboard.jsx`: muestra la solicitud «Estudio de plan a medida».
- `src/i18n/interfaceCatalog.js`: 9 textos nuevos con traducción EN.
- `scripts/verify-coach-nutrition-gate.mjs`: nueva dependencia del manejador real y casos de rechazo por tope.

### B.4 Arnés de pruebas

| Capa | Comando | Qué hace |
|---|---|---|
| Unitarias (sin red) | `npm run test:unit` (incluido en `npm run verify`) | `node --test tests/unit/*.test.mjs` |
| Laboratorio Docker | `npm run lab:f0:up` / `npm run lab:f0:down` | Levanta `genesis-f0` (puertos 54460–54469) con el esquema de staging (solo estructura) y comprueba que funciones, políticas y permisos tienen el mismo hash que staging |
| SQL/RLS local | `npm run test:sql:local` | Suites `supabase/tests/f0/*.sql` en una transacción que siempre se revierte; comprueba 0 residuos |
| SQL/RLS staging | `npm run test:sql:staging` | Lo mismo contra `tmavvpogmyhecocmhrtz` (antes comprueba el enlace del CLI) |
| Ensayo de migración | `npm run test:sql:staging:dry-run` | Migración y suites en la misma transacción revertida, sobre el catálogo real de staging |
| Regresión de UI | `node tools/local-lab/f0/regression-browser.mjs` | 4 apps, portal del coach y Super Admin con 7 perfiles, en escritorio y móvil, contra Docker local; limpia y comprueba 0 filas. Requiere `npm i --no-save playwright-core@1.65.0` |

Para usar el laboratorio, la copia de trabajo debe estar enlazada a staging: `supabase/.temp/project-ref` debe contener `tmavvpogmyhecocmhrtz`.

### B.5 Commits locales (`git log --oneline -n 10`)

```
(este commit) F0: documenta el cierre de la fase 0
c5b085b F0: añade pruebas unitarias y regresión de UI
c2c659d F0: alinea la interfaz con los planes del coach
87d5d96 F0: aplica topes 5/15/149 y permisos por plan
0649bf0 F0: añade suites SQL/RLS sin residuos
67056c0 F0: añade laboratorio local espejo de staging
2eb55d3 F5 | reemplazar IA por historial exportable
add6457 F5 | reevaluación versionada del protocolo
44dd16f F5 | añadir reevaluación versionada del protocolo
551bcb0 Merge PR #1: F5 nutrición semanal y Women's Performance
```

---

## C. Evidencia de pruebas

### C.1 Unitarias y verify

- `npm run test:unit`: **27/27 en 0,23 s**: topes, venta, plazas, 7 perfiles, capacidades por plan, mensajes y coherencia entre la interfaz y la migración SQL.
- `npm run verify` en la rama: **exit 0 en 17 s**:
  - lint: 0 problemas;
  - 20 verificaciones existentes y 27 unitarias: todas en verde;
  - localización: 967 mensajes, antes 961;
  - build: correcto en 2,55 s.
- `git diff --check`: 0 errores.

### C.2 Integración SQL/RLS en Docker (`genesis-f0`, espejo exacto de staging)

| Estado | Caracterización (suite 10) | Reglas F0 (suite 20) | Total |
|---|---|---|---|
| Antes de la migración | 40/40 | 40/61 (21 fallos esperados: la brecha) | 80/101 |
| Con la migración | 40/40 | **61/61** | **101/101** |

Reversión probada en Docker (hash de funciones | hash de políticas | n.º de disparadores):

| Paso | Estado | Valor |
|---|---|---|
| A | Antes | `ddd9cf7d…\|516f3e8e…\|31` |
| B | Con F0 | `f0327dc7…\|7ea0586e…\|34` |
| C | Revertido | Idéntico a A |
| D | Reaplicado | Idéntico a B |

### C.3 Integración SQL/RLS en `tmavvpogmyhecocmhrtz`

- **Antes de la migración:** 80/101, con exactamente los mismos 21 fallos esperados que en Docker.
- **Ensayo transaccional** (migración + 101 comprobaciones en una transacción revertida): **101/101**.
- Comprobado después del ensayo: el catálogo sigue con el hash `ddd9cf7d…` y 82 migraciones, y hay 0 cuentas `f0-*`. Siguen las mismas 23 cuentas, 10 atletas y 6 programas.
- **La migración no está aplicada en staging:** la llamada a `apply_migration` se rechazó en el aviso de permisos y no se reintentó por otra vía. **Falta** ejecutar `npm run test:sql:staging` con la migración aplicada (sección F, paso 1).

### C.4 Casos (a)–(f)

| Caso | Servidor (IDs de la suite 20) | Interfaz |
|---|---|---|
| (a) Ignición bloquea el atleta n.º 6 | a.1–a.8: n.º 5 sí, n.º 6 `GENESIS_COACH_ATHLETE_LIMIT_REACHED`, sin programa a medias, no emite Evolución, sin edición de entrenamiento ni de nutrición | La ficha muestra 5/5 con el botón bloqueado, la rutina bloqueada y el panel 5/5 (U.a, U.a2 y U.a3, en escritorio y móvil) |
| (b) Evolución: edita, tope 16, sin Élite | b.1–b.21: n.º 15 sí y n.º 16 no; edita y aprueba la rutina; borrador → aprobación → selección en El Arquitecto; rechazo de invitación, programa y alta con código Élite; sin Disciplina, Women's ni marca blanca | Rutina editable, sin opción Élite y aviso de Disciplina exclusiva (U.b1–U.b3) |
| (c) Élite: 149 y el n.º 150 pide «Estudio» | c.1–c.7: n.º 149 sí, n.º 150 bloqueado con la pista `GENESIS_CUSTOM_PLAN_STUDY_REQUIRED` y la capacidad marca `requires_custom_plan_study` | Disciplina visible (U.c1); botón de estudio en la ficha |
| (d) Coach ajeno rechazado | d.1–d.10: perfil, rutina, programas, sesiones, Disciplina, dietas, plan vigente, fotos, activación y Women's | — |
| (e) Super Admin y ajenos sin diarios Women's | e.1–e.6 | — |
| (f) Revocar o reasignar corta el acceso | f.1–f.7, más f.8 (reasignar a un coach lleno se bloquea) y f.9 (renovar sin plazas se bloquea) | — |

### C.5 Regresión cruzada de las 4 apps (Docker local)

`tools/local-lab/f0/regression-browser.mjs`: **56/56**.

- **42 visitas sin errores de página ni desbordes horizontales:** TrainerPro, El Arquitecto, Disciplina, Women's Performance, portal y ficha del coach, Ajustes y Super Admin, con los 7 perfiles, en escritorio (1280×900) y móvil (390×844).
- **14 comprobaciones de reglas de F0** en la interfaz.
- Limpieza: el laboratorio vuelve a 0 filas en public/private.
- Límite: es Docker local con Edge Functions y Realtime desactivados. No sustituye una aceptación visual alojada.

---

## D. Verificación de destino

- **Solo se operó contra Docker local** (`genesis-f0`, puertos 54460–54469) **y contra `tmavvpogmyhecocmhrtz`.**
- **Operaciones remotas en staging**, todas de solo lectura o en transacciones revertidas:
  - `get_project`, `list_migrations`, `list_edge_functions` y consultas `SELECT`;
  - `supabase db dump --linked` (solo esquema) y `supabase db push --dry-run` (falló en el preflight, sin cambios);
  - suites SQL dentro de transacciones revertidas.
  - El CLI crea su rol temporal de inicio de sesión («Initialising login role»), que es su comportamiento estándar.
  - El único intento de escritura persistente (`apply_migration`) **fue rechazado**.
- **`main` intacto** (`2eb55d3`): ningún push, merge ni `reset --hard`.
- **Producción:** `kfcprkjhlcimdfcxputm` no se consultó ni se modificó. La copia de trabajo enlazada a ese proyecto quedó como estaba.
- **Netlify:** sin despliegues ni cambios.
- **Sin secretos** en commits, reporte ni consola: las claves locales se leen en memoria y toda salida del CLI se filtra.

---

## E. Plan de reversión (sin pérdida de datos)

1. **Código.** La rama no está publicada. Para descartarla basta con no integrarla. Si llega a integrarse en `main`:
   ```
   git revert -m 1 <commit-de-merge>
   ```
   o, sin merge, `git revert c5b085b c2c659d 87d5d96 0649bf0 67056c0` (y el commit del reporte).
2. **SQL, solo si la migración llegó a aplicarse.** Primero se valida el script de reversión en una transacción revertida y después se ejecuta de verdad:
   ```
   supabase db query --linked -f supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql
   supabase migration repair --status reverted <versión registrada de F0> --linked
   ```
   La reversión no borra filas. Los programas activados, las invitaciones, los registros de Disciplina y los consentimientos de Women's se conservan. Las funciones restauradas quedan sin retornos de carro (diferencia cosmética).
3. **Laboratorio local:**
   ```
   npm run lab:f0:down
   ```
   Opcional: `git worktree remove C:\Users\diego\genesis-f0` (la rama se conserva).

---

## F. Comandos exactos de publicación (pendientes de «APROBADO PARA PUBLICAR»)

Se ejecutarán desde `C:\Users\diego\genesis-f0`, comprobando antes el enlace con `cat supabase/.temp/project-ref`, que debe devolver `tmavvpogmyhecocmhrtz`.

1. **Staging, si apruebas aplicar F0 allí** (pendiente porque se rechazó):
   ```
   npm run test:sql:staging:dry-run
   ```
   Luego se aplica con `apply_migration`, nombre `genesis_f0_plan_caps_permissions` y el cuerpo del archivo, en el proyecto `tmavvpogmyhecocmhrtz`. Al terminar:
   ```
   npm run test:sql:staging
   ```
   Se esperan 101/101 y 0 residuos.
2. **Publicar la rama y abrir la revisión.** No se toca `main` directamente.
   ```
   git push -u origin chore/fase-0-test-harness
   gh pr create --base main --head chore/fase-0-test-harness --title "F0: topes 5/15/149, permisos por plan y arnés de pruebas" --body "Cierre de F0: ver docs/CLOSING_REPORT_F0.md (diagnóstico, cambios, evidencia, destino, reversión y publicación).

   🤖 Generated with [Claude Code](https://claude.com/claude-code)"
   ```
3. **Integración en `main`, solo tras tu revisión del PR.** Hacer merge del PR. Esto publica en Netlify porque producción se despliega desde `main`.
4. **Supabase producción, en una copia de trabajo separada y nunca en `genesis-f0`:**
   ```
   supabase link --project-ref kfcprkjhlcimdfcxputm
   supabase migration list --linked
   supabase db push --dry-run --linked
   ```
   - El primer paso de solo lectura sirve para confirmar que producción ya tiene las migraciones de las que depende F0: Women's con `insight_sharing` y la invitación nominal (`coach_athlete_invitations`). Si faltan, el preflight de F0 se detiene sin aplicar nada.
   - Después se aplica solo con tu confirmación explícita y se repiten las suites contra un proyecto que no sea de producción.

---

Próximo paso exacto: decidir si se aplica la migración en staging (F.1). Después, revisar la rama y responder «APROBADO PARA PUBLICAR» para ejecutar F.2–F.4.

# Reporte de cierre · Fase 0 (F0) · Génesis OS

Fecha: 30 de noviembre de 2026 (actualizado el 1 de diciembre) · Rama: `chore/fase-0-test-harness` (local, sin publicar) · Copia de trabajo: `C:\Users\diego\genesis-f0`

> **Numeración.** «F0» es la del mapa de fases del encargo del 30-nov (F0 a F6). No es la F0 de
> `GENESIS_MASTER_ROADMAP_2026_11.md`, que tiene su propia numeración de F0 a F11.

## Estado: F0 CERRADA EN REVISIÓN · publicación pendiente

F0 está aplicada y verificada en el proyecto de revisión `genesis-f5-review` (`tmavvpogmyhecocmhrtz`). Ha superado todos los cierres de la tabla.

**Nada está publicado:** ni push, ni merge, ni despliegue, ni cambios en producción o en Netlify. La publicación sigue el orden de la sección F y requiere «APROBADO PARA PUBLICAR».

**Resuelto en revisión, fuera de F0:** el bloqueo del alta para el piloto por las fotos opcionales (A.4). Su corrección, en su propia rama, está aplicada y verificada en `genesis-f5-review` desde el 1 de diciembre (C.6). En producción sigue pendiente.

| # | Cierre | Estado | Evidencia |
|---|---|---|---|
| 1 | Bloqueo por plan de Disciplina en todas las vías (Storage, `discipline_metrics`, telemetría y actividad del roster) sin quitar el acceso de la atleta | **Superado** en Docker y en staging | Casos g.1–g.16 (C.2 y C.3) |
| 2 | Activaciones concurrentes en la última plaza | **Superado** en Docker | C.4: 9/9, 20 rondas |
| 3 | Correspondencia del historial de migraciones, sin repararlo | **Superado** (solo lectura) | `docs/F0_MIGRATION_HISTORY_MAP.md` |
| 4 | Aplicación persistente en staging, pruebas posteriores y limpieza | **Superado** | C.3: catálogo idéntico al probado, datos conservados, registro verificado, 117/117 y 0 residuos |
| 5 | Regresión de fotos opcionales registrada como **bloqueo del alta para el piloto** y corrección preparada aparte | **Superado**. Corrección aplicada y verificada en staging; producción pendiente | A.4, C.6 y la rama `fix/alta-fotos-opcionales` |

---

## A. Diagnóstico de línea base

### A.1 Repositorio y destino

- **Copia de trabajo original** `C:\Users\diego\genesis-suite`: rama `integration/f5-2-a25` @ `0974e7f`. **Su CLI está enlazado a `kfcprkjhlcimdfcxputm` y su `.env.local` apunta al mismo proyecto.** No se usa.
- **Base:** `main` @ `2eb55d3`, sin revertir nada.
- **Copia de trabajo de F0:** `C:\Users\diego\genesis-f0`, CLI enlazado a `tmavvpogmyhecocmhrtz` y sin `.env*`.
- **Fuera de git:** `.env*`, `supabase/.temp/` y `.lab/` están en `.gitignore`.
- **Línea base previa** en `main`: `npm run verify` termina con exit 0, sin fallos previos.

### A.2 Historial de migraciones (detalle en `docs/F0_MIGRATION_HISTORY_MAP.md`)

`main` tiene 78 archivos y staging 83 versiones, contando la de F0.

| Situación | Cantidad | Detalle |
|---|---|---|
| Misma versión y nombre | 56 | Incluye F0 (`20261130160000`, contenido equivalente) |
| Mismo nombre, otra versión | 22 | Aplicadas por API con su propia marca de tiempo |
| Solo en staging | 5 | 3 son segundas partes de migraciones de `main` y 2 son la carga del esquema base del proyecto de revisión |
| Contenido que difiere | 10 | Revisadas antes de aplicar F0; ver abajo |

**Revisión de las 10 con contenido distinto: ninguna es incompatible con F0.**

- **Solo puntuación (5):** `002b6c1b`, `002b6c1c`, `revoke_legacy_athlete_rpc_execute`, `athlete_onboarding_draft_persistence` y `push_subscription_coalesce_fix`. La diferencia es cómo se partieron las sentencias (`;`, `begin`/`commit`).
- **Cambios reales (5), todos compatibles:**
  - `womens_performance`: sin la comprobación de archivo; su disparador de revocación se aplicó aparte y está instalado.
  - `optional_onboarding_photos`: solo cambia cómo trata los retornos de carro.
  - `push_dispatch_schedule`: usa `pg_net` en lugar de `http`; F0 no lo toca.
  - `goal_change_review`: guarda con `auth.role()`; no afecta a F0.
  - `protocol_reevaluation`: falta un índice en el texto registrado, pero el índice existe en staging.

Además, F0 se validó contra las definiciones realmente instaladas: 117/117 en el ensayo y después de aplicarla.

**No se ha reparado ninguna otra versión.** La propuesta de `migration repair` sigue documentada y sin ejecutar.

### A.3 Inventario técnico

| Ítem | Estado |
|---|---|
| `planDefinitions.js`, `appEligibility.js`, ficha del coach, invitaciones, SQL de venta | **Discrepancias corregidas en F0.** Topes 5 / 50 / Infinity; Ignición vendía Evolución y Evolución vendía Élite; la edición de rutinas era solo para Élite |
| Tope de atletas en servidor | **Corregido.** No existía |
| Disciplina: `daily_logs`, fotos de comidas en Storage, `discipline_metrics`, telemetría y actividad del roster | **Corregido.** Cualquier coach asignado leía todo. Las fotos del alta siguen visibles para el coach asignado |
| Women's Performance | Privacidad verificada; ahora exige coach Élite |
| Marca blanca | Logo y firma ya exigían Élite; ahora también el tema y las marcas de agua |
| Antiguo Auditor IA | Retirado: no hay ninguna Edge Function de IA ni en el repo ni en staging. Quedan restos inertes (`clinicalAI`, `ai_diagnosis`) |
| `UpcomingSports.jsx` / `syncWearableData.js` | «En desarrollo» y motor simulado |
| `disciplineMeals.js` | Vincula comidas y versión (caracterizado). Hallazgo para F3: `EVERY_DAY` fijo y entrenamiento «Completado» por defecto |

### A.4 Bloqueo del alta para el piloto: fotos opcionales (corrección separada, aplicada en revisión)

- **Problema:** en staging, `complete_athlete_onboarding` exigía las 3 fotos (`THREE_PHOTOS_REQUIRED`), aunque la interfaz dice que son opcionales. F0 no cambiaba eso. El aviso al coach salía mal codificado.
- **Causa:** la migración de invitación nominal redefine la función a partir de la versión anterior a `optional_onboarding_photos`.
- **Corrección:** rama `fix/alta-fotos-opcionales` (desde `main`; `9223610`, `5f389a1`, `4fa95d4`), con migración `20261130170000_genesis_onboarding_optional_photos_restore.sql`, reversión exacta y prueba autocontenida de 13 casos. Detalle en `docs/GENESIS_FIX_ALTA_FOTOS_OPCIONALES.md` de esa rama.
- **Revalidada sobre F0:** sin la corrección la prueba da 3/13 (detecta el fallo); con ella, 13/13 en Docker y en staging. Las suites de F0 siguen en 117/117 con la corrección aplicada.
- **Estado:** aplicada y verificada en `genesis-f5-review` el 1 de diciembre (C.6). Producción pendiente (F.2–F.4).

### A.5 Hallazgos para F1–F6 (sin código en F0)

1. **F1.** El esquema base no está en las migraciones.
2. **F1 / decisión.** Reconciliar el historial de migraciones.
3. **F3.** Tipo de día real y quitar «Completado» como valor por defecto en Disciplina.
4. **F4.** Decidir qué hacer con `max_clients_limit` / `active_clients_count`.
5. **F6.** `instagram_handle` / `communication_mode` quedan fuera del bloqueo de marca blanca; las insignias se leen sin filtrar por plan.
6. **Higiene.** 23 cuentas `@example.com` de recorridos antiguos en staging.
7. **Seguridad operativa.** `genesis-suite` sigue enlazada a `kfcprkjhlcimdfcxputm`.

---

## B. Cambios realizados en F0

### B.1 Regla aplicada

| Plan del coach | Tope de atletas activos | Vende | TrainerPro y El Arquitecto | Disciplina, Women's y marca blanca |
|---|---|---|---|---|
| Ignición | **5** | Ignición | Gestión básica; nutrición en solo lectura | No |
| Evolución | **15** | Ignición y Evolución | Edita y aprueba | No |
| Élite | **149** (el n.º 150 pide «Estudio» de plan a medida) | Todo | Edita y aprueba | Sí |

- **«Atleta activo»:** cuenta activa y programa ACTIVE, SCHEDULED o PAUSED que no ha vencido.
- **Cuándo se comprueba:** al activar, renovar o reasignar.
- **Concurrencia:** las activaciones del mismo coach se serializan con un bloqueo de la fila del coach.

### B.2 Migración `supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql`

- **sha256:** `3429656f3c3812f099e53317241e7ede0cfde345031e0d6f7ea6c16135e0ed25`, UTF-8, LF, 814 líneas.
- **Reversión:** `supabase/rollbacks/…revert.sql` (sha256 `850c2bbb…3e4d`).
- **Contenido:**
  - Topes: disparadores y lectura de plazas `genesis_coach_athlete_capacity()`.
  - Venta: una sola regla, aplicada en asignación de plan, códigos y alta.
  - Disciplina exclusiva de Élite en todas sus vías; `discipline_metrics` pasa a un archivo privado y se lee por RPC.
  - Women's y marca blanca exclusivos de Élite.
  - Preflight y aserción final.
- **Datos:** solo mueve `discipline_metrics` al archivo privado. En staging había 0 filas con valor.

### B.3 Interfaz

- **Ficha del coach:** edición de rutinas según el plan; plazas «activos / tope»; activación bloqueada al tope; solicitud de estudio de plan a medida en Élite; avisos de exclusividad de Disciplina y telemetría.
- **Panel:** muestra las plazas del plan.
- **Ajustes:** condiciones de los planes en ES/EN.
- **Invitaciones:** solo los paquetes vendibles.
- **Super Admin:** muestra la solicitud de estudio.

### B.4 Arnés

| Comando | Qué hace |
|---|---|
| `npm run test:unit` | Unitarias, incluidas en `npm run verify` |
| `npm run lab:f0:up` / `npm run lab:f0:down` | Laboratorio Docker espejo de staging, con huellas comparadas |
| `npm run test:sql:local` / `npm run test:sql:staging` / `npm run test:sql:staging:dry-run` | Suites SQL/RLS en transacciones siempre revertidas, con comprobación de residuos |
| `npm run lab:f0:cycle` | Aplicar → revertir → reaplicar, con huella exacta |
| `npm run lab:f0:concurrency` | Carreras por la última plaza |
| `npm run lab:f0:migration-map` | Mapa del historial |
| `npm run lab:f0:ui` | Regresión de las 4 apps en escritorio y móvil |
| `node scripts/lab/f0-data-snapshot.mjs --save <archivo>` / `--compare <archivo>` | Filas y hash por tabla de staging, solo lectura |
| `node scripts/lab/f0-register-migration.mjs [--execute]` | Registro guardado de la versión de F0; por defecto es un ensayo |

### B.5 Commits locales

```
(este commit) F0: cierra la fase en revisión (staging)
6ec0d19 F0: actualiza el cierre: pendiente y orden
d73b853 F0: añade ciclo, concurrencia y mapa histórico
e3c20d9 F0: bloquea Disciplina por plan en todas sus vías
af9cf14 F0: documenta el cierre de la fase 0
c5b085b F0: añade pruebas unitarias y regresión de UI
c2c659d F0: alinea la interfaz con los planes del coach
87d5d96 F0: aplica topes 5/15/149 y permisos por plan
0649bf0 F0: añade suites SQL/RLS sin residuos
67056c0 F0: añade laboratorio local espejo de staging
2eb55d3 F5 | reemplazar IA por historial exportable   ← main
```

Rama aparte, `fix/alta-fotos-opcionales` (local, sin publicar):

```
4fa95d4 Cierra la corrección del alta en revisión
5f389a1 Revalida la corrección con F0 y su registro
9223610 Restaura el alta con fotos opcionales
2eb55d3 F5 | reemplazar IA por historial exportable   ← main
```

---

## C. Evidencia de pruebas

### C.1 Unitarias y verify

- Unitarias: **27/27 en 0,23 s**.
- `npm run verify`: **exit 0** (lint, 20 verificaciones, 27 unitarias, 968 textos con traducción y build).
- `git diff --check`: 0 errores.

### C.2 Docker (`genesis-f0`, espejo exacto de staging)

| Prueba | Resultado |
|---|---|
| Suites SQL/RLS con F0 | **117/117** |
| Ciclo aplicar → revertir → reaplicar | **7/7**. La base y el estado revertido coinciden exactamente; el `discipline_metrics` sembrado vuelve al perfil sin cambios |
| Regresión de UI | **58/58** |

### C.3 Staging `tmavvpogmyhecocmhrtz`

**Antes de aplicar F0**

| Prueba | Resultado |
|---|---|
| Línea base | **88/117**: caracterización 40/40 y 29 fallos esperados (las brechas que cierra F0) |
| Ensayo transaccional | **117/117**, revertido |

**Comprobaciones previas a la aplicación**

- El texto aplicado es idéntico al validado: sha256 `3429656f…`, sin cambios desde `e3c20d9`.
- Las 10 migraciones con contenido distinto no son incompatibles con F0 (A.2).
- Se tomó una instantánea de datos: 45 tablas, 157 filas.

**Aplicación**

- Diego ejecutó el archivo completo en el editor SQL de `genesis-f5-review`. Resultado: «Success. No rows returned».
- `apply_migration` se había rechazado tres veces y no se reintentó.

**Después de aplicar F0**

| Comprobación | Resultado |
|---|---|
| Catálogo instalado frente al estado probado en Docker | **Idéntico**: funciones `e4b74b2c…`, políticas `e0995e2c…`, permisos `7fb6269f…`, políticas de Storage `e3acb465…`, 132 funciones, 35 disparadores y 43 tablas. Los 17 objetos de F0 están presentes |
| Permisos clave | `authenticated` sigue sin ejecutar el alta directa ni `resolve_coach_invite`; la frontera (`service_role`) conserva el acceso; el archivo privado no es legible; `genesis_coach_athlete_capacity` y `genesis_discipline_snapshot` solo para `authenticated` |
| Conservación de datos | **45/45 tablas previas idénticas** en filas y contenido. Solo aparece `private.athlete_discipline_snapshots`, con 0 filas. 0 cuentas `f0-*` |
| Registro de la migración | Ensayo con todas las guardas superado y revertido: texto con sha256 `3429656f…`, versión no registrada antes y catálogo igual al estado probado. Después, **una sola fila**: versión `20261130160000`, `genesis_f0_plan_caps_permissions`, 1 sentencia con el sha256 idéntico al archivo, `created_by` = «manual-sql-editor; registrado tras verificar catalogo = estado probado». Historial: de 82 a 83 versiones |
| Otras versiones | Ninguna tocada: el mapa conserva 22 con otra versión, 5 solo remotas y 10 con contenido distinto |
| `npm run test:sql:staging` | **117/117**, 0 residuos tras cada suite |
| Datos tras las suites | De nuevo 45/45 tablas previas idénticas |

### C.4 Concurrencia en la última plaza (Docker, 20 rondas): 9/9

- **Intercalado determinista:** B espera el bloqueo `Lock` que retiene A y, cuando A confirma, recibe `GENESIS_COACH_ATHLETE_LIMIT_REACHED`.
- **Carrera libre Ignición 4/5:** en 20 de 20 rondas gana exactamente una activación.
- **Activación frente a reasignación hacia el mismo coach:** gana una sola.
- **Élite 148/149:** gana una sola.

Limpieza: el laboratorio vuelve a 0 filas.

### C.5 Casos (a)–(g)

| Caso | Qué se comprobó |
|---|---|
| (a) | Ignición se bloquea en el atleta n.º 6 |
| (b) | Evolución edita y aprueba TrainerPro y El Arquitecto, se bloquea en el n.º 16 y no tiene códigos, programas ni módulos Élite |
| (c) | Élite llega a 149; el n.º 150 queda bloqueado con la pista de «Estudio» |
| (d) | Un coach ajeno recibe rechazo en 10 accesos |
| (e) | Super Admin y coaches ajenos no leen diarios de Women's |
| (f) | Revocar o reasignar corta el acceso; reasignar o renovar sin plazas se bloquea |
| (g) | Disciplina en todas las vías, conservando el acceso de la atleta y las fotos del alta |

Todos pasan en Docker y en staging con F0 aplicada.

### C.6 Corrección del alta con fotos opcionales en staging (1 de diciembre)

**Antes de aplicar:** archivo con sha256 `523ec036…`, sin cambios desde `9223610`. Staging partía de funciones `e4b74b2c…` y alta `35b6f2b2…` (exigía 3 fotos), con 83 versiones. Se tomó una instantánea de 46 tablas y 157 filas.

**Aplicación:** Diego ejecutó el archivo completo en el editor SQL de `genesis-f5-review`. Resultado: «Success. No rows returned». `apply_migration` no se usó.

| Comprobación | Resultado |
|---|---|
| Catálogo frente al estado probado en Docker (F0 y la corrección) | **Idéntico en 11 indicadores**: funciones `cabaa466…`, políticas `e0995e2c…`, permisos `7fb6269f…`, Storage `e3acb465…`, alta `07340926…`, 132 funciones, 82 políticas, 35 disparadores y 43 tablas. EXECUTE del alta sin cambios (`postgres`, `service_role`). Ya no aparece `THREE_PHOTOS_REQUIRED` |
| Conservación de datos | **46/46 tablas idénticas** |
| Registro | Ensayo con todas las guardas superado y revertido. Después, **una sola fila**: `20261130170000` · `genesis_onboarding_optional_photos_restore` · 1 sentencia con sha256 `523ec036…`. Historial: de 83 a 84 |
| Prueba de la corrección instalada | **13/13**: alta sin fotos, con 1 y con 3 fotos propias; foto ajena y objeto inexistente rechazados; aviso legible; venta por plan de F0; invitación nominal de un solo uso; permisos de alta e invitaciones intactos |
| `npm run test:sql:staging` | **117/117**, 0 residuos |
| Residuos y datos tras las pruebas | 0 cuentas, invitaciones, objetos de Storage y códigos de prueba; 0 sesiones y avisos huérfanos; 46/46 tablas idénticas |
| Edge `genesis-athlete-boundary` en staging (leída, sin cambios) | Versión 2: con `photosDeferred: true` admite rutas vacías y las pasa como `null` a la frontera probada. La interfaz envía la bandera |

**Mapa del historial:** ahora hay 84 versiones remotas y 6 «solo remotas». La sexta es `20261130170000`, cuyo archivo está en `fix/alta-fotos-opcionales` y no en esta rama. Las demás categorías no cambian: 56 iguales, 22 con otra versión y 10 con contenido distinto.

---

## D. Verificación de destino

- **Escrituras persistentes, todas solo en `tmavvpogmyhecocmhrtz`:**
  1. La ejecución manual de la migración de F0 en el editor SQL, hecha por Diego con el archivo probado.
  2. Una inserción guardada en `supabase_migrations.schema_migrations` para la versión `20261130160000`.
  3. La ejecución manual de la corrección del alta en el editor SQL, hecha por Diego con el archivo probado (1 de diciembre).
  4. Una inserción guardada en `supabase_migrations.schema_migrations` para la versión `20261130170000`.
- **Todo lo demás** fueron lecturas (incluida la de la Edge `genesis-athlete-boundary`), un volcado de esquema y transacciones revertidas.
- `apply_migration` no se volvió a intentar.
- **Sin tocar:** `main` (`2eb55d3`), producción `kfcprkjhlcimdfcxputm` (no se consultó) y Netlify.
- Sin secretos en commits ni salidas.

---

## E. Plan de reversión (sin pérdida de datos)

1. **Código:** basta con no integrar la rama. Si llega a integrarse: `git revert -m 1 <merge>`.
2. **SQL de F0 en staging, ahora aplicada:**
   - Ejecutar `supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql` completo, por el editor SQL o con `supabase db query --linked -f`.
   - Después retirar solo su fila del historial:
     ```sql
     delete from supabase_migrations.schema_migrations where version = '20261130160000';
     ```
   - El resumen de Disciplina vuelve al perfil con comprobación de copia exacta. No se borran programas, invitaciones, Disciplina ni consentimientos.
   - Probado en Docker con `lab:f0:cycle`.
3. **Corrección de fotos, ahora aplicada en staging:** su script de reversión, en su rama, y después `delete from supabase_migrations.schema_migrations where version = '20261130170000';`. Devuelve el hash exacto. **Si se revierten las dos, primero la corrección y después F0**, en orden inverso al de aplicación.
4. **Laboratorio:** `npm run lab:f0:down`.

---

## F. Orden de publicación: servidor validado y preparado antes que la interfaz

**Por qué este orden.** La interfaz actual de producción es compatible con el servidor de F0. El orden contrario dejaría una interfaz que ofrece permisos que el servidor aún no aplica. Todo requiere «APROBADO PARA PUBLICAR».

1. **Staging: hecho.** F0 (C.3) y la corrección de fotos (C.6), en ese orden.
2. **Producción: comprobaciones en solo lectura**, en una copia de trabajo separada y enlazada a producción:
   - `supabase migration list --linked`.
   - Confirmar que existen la invitación nominal y Women's `insight_sharing`.
   - Comprobar si el alta tiene el mismo defecto de fotos y si la Edge `genesis-athlete-boundary` admite `photosDeferred`.
   - Mapa del historial.
3. **Producción: ensayo** de F0 y de la corrección sobre una **copia restaurada del respaldo de producción**, en local. Sustituye al ensayo en transacciones revertidas sobre producción.
4. **Producción: servidor.** Con confirmación explícita, aplicar F0 y después la corrección de fotos (el orden probado en staging), y registrar cada una con un procedimiento verificable, con huellas propias de producción (`tools/release/register.mjs`). Sin interfaz todavía.
5. **Interfaz, con el servidor de producción ya verificado:** se publica la rama candidata `release/f0-alta-fotos-opcionales` (F0 + corrección): `git push -u origin release/f0-alta-fotos-opcionales`, PR a `main` y, tras tu revisión, merge. Netlify publica desde `main`.
6. **Aceptación alojada** con los 7 perfiles.

**Actualización 1 dic 2026 (rama candidata):**

- **Aceptación E2E del alta en revisión:** 27/27 (`docs/GENESIS_ACEPTACION_E2E_ALTA_F0.md`).
- **Plan concreto de producción:** `docs/RELEASE_PLAN_F0_ALTA_PRODUCCION.md`, que concreta F.2–F.6 con dependencias, respaldo recuperable, ensayo, aplicación F0 → corrección, registro y reversión.

---

Próximo paso exacto: con «APROBADO PARA PUBLICAR», seguir `docs/RELEASE_PLAN_F0_ALTA_PRODUCCION.md` (fase A, después fase B, después interfaz). Staging (F.1) está completo.

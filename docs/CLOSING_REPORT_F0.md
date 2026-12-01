# Reporte de cierre · Fase 0 (F0) · Génesis OS

Fecha: 30 de noviembre de 2026 · Rama: `chore/fase-0-test-harness` (local, sin publicar) · Copia de trabajo: `C:\Users\diego\genesis-f0`

> **Numeración.** «F0» es la del mapa de fases del encargo del 30-nov (F0 a F6). No es la F0 de
> `GENESIS_MASTER_ROADMAP_2026_11.md`, que tiene su propia numeración de F0 a F11.

## Estado: F0 PENDIENTE

F0 no se da por cerrada hasta superar todos los cierres de la tabla. Nada está publicado: ni push, ni merge, ni despliegue, ni cambios en producción.

| # | Cierre | Estado | Evidencia |
|---|---|---|---|
| 1 | Bloqueo por plan de Disciplina en todas las vías (Storage, `discipline_metrics`, telemetría y actividad del roster) sin quitar el acceso de la atleta | **Hecho** en código. Validado en Docker y en ensayo de staging | C.2, C.3 y casos g.1–g.16 |
| 2 | Activaciones concurrentes en la última plaza | **Hecho** en Docker | C.4: 9/9, 20 rondas |
| 3 | Correspondencia del historial de migraciones, sin repararlo | **Hecho** (solo lectura) | `docs/F0_MIGRATION_HISTORY_MAP.md` |
| 4 | Aplicación persistente en staging, pruebas posteriores y limpieza | **Pendiente**: se solicita con el mecanismo de aprobación | C.3 (se completa al aplicar) |
| 5 | Regresión de fotos opcionales: **bloqueo del alta para el piloto** | Corrección **preparada aparte** (rama `fix/alta-fotos-opcionales`), validada en ensayo y sin aplicar | A.4 y `docs/GENESIS_FIX_ALTA_FOTOS_OPCIONALES.md` en esa rama |

---

## A. Diagnóstico de línea base

### A.1 Repositorio y destino

- **Copia de trabajo original** `C:\Users\diego\genesis-suite`: rama `integration/f5-2-a25` @ `0974e7f`. **Su CLI está enlazado a `kfcprkjhlcimdfcxputm` y su `.env.local` apunta al mismo proyecto.** No se usa.
- **Base:** `main` @ `2eb55d3`, sin revertir nada.
- **Copia de trabajo de F0:** `C:\Users\diego\genesis-f0`, CLI enlazado a `tmavvpogmyhecocmhrtz` y sin `.env*`.
- **Fuera de git:** `.env*`, `supabase/.temp/` y `.lab/` están en `.gitignore`. No hay variables `SUPABASE_*` activas.
- **Línea base previa** en `main`: `npm run verify` termina con exit 0 en 19 s, sin fallos previos.

### A.2 Historial de migraciones (detalle en `docs/F0_MIGRATION_HISTORY_MAP.md`)

`main` tiene 78 archivos (77 previos más el de F0) y staging 82 versiones.

| Situación | Cantidad | Detalle |
|---|---|---|
| Misma versión y nombre | 55 | |
| Mismo nombre, otra versión | 22 | Aplicadas por API con su propia marca de tiempo |
| Solo en local | 1 | La de F0 |
| Solo en staging | 5 | 3 son segundas partes de migraciones de `main` (`womens_performance_revoke_on_profile_change`, `push_dispatch_in_memory`, `goal_change_owner_guard`) y 2 son la carga del esquema base del proyecto de revisión (`genesis_f5_review_base_*`) |
| Contenido equivalente (texto normalizado) | 67 | |
| Contenido que difiere | 10 | Hay que revisarlas una a una antes de reparar |

`supabase db push --dry-run` se detiene en el preflight (`LegacyDbPushMissingLocalError`). **No se ha reparado nada.** La propuesta de `migration repair` queda documentada y sin ejecutar.

### A.3 Inventario técnico

| Ítem | Estado |
|---|---|
| `planDefinitions.js`, `appEligibility.js`, ficha del coach, invitaciones, SQL de venta | **Discrepancias corregidas en F0.** Topes 5 / 50 / Infinity; Ignición vendía Evolución y Evolución vendía Élite; la edición de rutinas era solo para Élite |
| Tope de atletas en servidor | **Corregido.** No existía; `max_clients_limit` y `active_clients_count` no se usan |
| Disciplina: `daily_logs` | **Corregido.** El coach de cualquier plan lo leía |
| Disciplina: fotos de comidas en Storage (`<atleta>/daily_meals/…`) | **Corregido.** Cualquier coach asignado las leía. Las fotos del alta siguen visibles para el coach asignado |
| Disciplina: `athletes_profile.discipline_metrics` | **Corregido.** Lo veía cualquier lector del perfil. Se archiva en privado y se lee por RPC (mismo patrón que `hormonal_data` en Women's). En staging había 0 filas con valor |
| Disciplina: telemetría `athlete_daily_metrics` y `get_coach_roster_activity` | **Corregido.** La telemetría la veía cualquier coach. El roster es SECURITY INVOKER y hereda el bloqueo |
| Women's Performance | Privacidad verificada; ahora exige coach Élite |
| Marca blanca | Logo y firma ya exigían Élite; ahora también `theme_id` y las marcas de agua |
| Antiguo Auditor IA | Retirado: no hay ninguna Edge Function de IA ni en el repo ni en staging. Quedan restos inertes (`clinicalAI` sin uso, `ai_diagnosis`) |
| `UpcomingSports.jsx` / `syncWearableData.js` | «En desarrollo» y motor simulado (`Math.random`) |
| `disciplineMeals.js` | Vincula comidas y versión (caracterizado). Hallazgo para F3: `MonitoreoDisciplina.jsx` pide siempre `EVERY_DAY` y el entrenamiento arranca en «Completado» |

### A.4 Bloqueo del alta para el piloto: fotos opcionales (corrección separada)

- **Problema:** en staging, `complete_athlete_onboarding` vuelve a exigir las 3 fotos (`THREE_PHOTOS_REQUIRED`), aunque la interfaz dice que son opcionales. Además, el aviso al coach sale mal codificado (`Â¡Nuevo Atleta…`).
- **Causa:** la migración de invitación nominal redefine la función a partir de la versión anterior a `optional_onboarding_photos`.
- **Impacto:** un atleta que omite las fotos no puede darse de alta.
- **Corrección:** preparada aparte de F0 en la rama `fix/alta-fotos-opcionales` (commit `9223610`, desde `main`), con la migración `20261130170000_genesis_onboarding_optional_photos_restore.sql`, reversión exacta y prueba autocontenida.
- **Evidencia:**
  - Docker con F0: 8/8.
  - Sin la corrección la prueba da 1/8, es decir, detecta el fallo.
  - Ensayo en staging, revertido: 8/8, y staging queda igual.
  - Revertir devuelve el hash idéntico de la función.
- **No está aplicada en ningún proyecto.** Debe estar en servidor antes del piloto.

### A.5 Hallazgos para F1–F6 (sin código en F0)

1. **F1.** El esquema base no está en las migraciones, así que `db reset` no reconstruye la base. El laboratorio usa un volcado de staging.
2. **F1 / decisión.** Reconciliar el historial de migraciones (A.2).
3. **F3.** Tipo de día real y quitar «Completado» como valor por defecto en Disciplina.
4. **F4.** Retirar o mantener `max_clients_limit` / `active_clients_count`; mostrar las plazas a Super Admin.
5. **F6.** `instagram_handle` / `communication_mode` (acceso directo Élite) quedan fuera del bloqueo de marca blanca. Las insignias (`athlete_earned_badges`) se leen por la relación coach–atleta sin filtrar por plan.
6. **Higiene.** Staging conserva 23 cuentas `@example.com` de recorridos antiguos (`tools/review/*` crea cuentas persistentes).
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
- **Cuándo se comprueba:** al activar, renovar o reasignar a otro coach.
- **Concurrencia:** las activaciones del mismo coach se serializan con `FOR NO KEY UPDATE` sobre la fila del coach.
- **Excesos previos:** no se tocan; solo bloquean nuevas activaciones. En staging no hay ninguno.

### B.2 Migración `supabase/migrations/20261130160000_genesis_f0_plan_caps_permissions.sql`

sha256 `3429656f…e0ed25`. Reversión en `supabase/rollbacks/…revert.sql` (sha256 `850c2bbb…3e4d`).

- **Topes:** disparadores en `athlete_programs` y `athletes_profile` y lectura de plazas `public.genesis_coach_athlete_capacity()`.
- **Venta:** regla única (`private.genesis_coach_plan_can_sell`) en `coach_can_assign_athlete_plan`, `resolve_coach_invite` y `complete_athlete_onboarding` (parche con ancla).
- **Exclusivo de Élite:**
  - Políticas de `daily_logs` y `athlete_daily_metrics`.
  - Fotos de comidas en `private.can_read_athlete_evidence_object`.
  - `discipline_metrics` archivado en `private.athlete_discipline_snapshots`: copia exacta verificada y disparador que desvía cada nueva escritura. Se lee con `public.genesis_discipline_snapshot()`: la propia atleta, Super Admin o el coach asignado Élite.
  - Women's: `read`, `share` y `reply`.
  - Marca blanca: disparador en `coaches_profile`.
- **Datos:** solo se mueve `discipline_metrics` al archivo privado. La reversión lo devuelve al perfil y lo comprueba.
- **Guardas:** preflight de objetos esperados y aserción final; si algo falla, la migración entera se revierte.

### B.3 Interfaz

- **Ficha del coach:**
  - Edición y aprobación de rutinas según el plan.
  - Planes vendibles y plazas «activos / tope».
  - «Activar programa» bloqueado al tope; en Élite, «Solicitar estudio de plan a medida».
  - Avisos de exclusividad Élite en Disciplina y telemetría.
- **Panel:** muestra «Plazas del plan X / tope».
- **Ajustes:** condiciones de los 3 planes en ES/EN.
- **Invitaciones:** solo los paquetes vendibles.
- **Super Admin:** muestra la solicitud «Estudio de plan a medida».
- **Traducciones:** 10 textos nuevos con traducción EN.

### B.4 Arnés (`package.json`)

| Comando | Qué hace |
|---|---|
| `npm run test:unit` | Unitarias, sin red; incluidas en `npm run verify` |
| `npm run lab:f0:up` / `npm run lab:f0:down` | Laboratorio Docker `genesis-f0`, espejo de staging; compara funciones, políticas, permisos y políticas de Storage |
| `npm run test:sql:local` / `npm run test:sql:staging` / `npm run test:sql:staging:dry-run` | Suites SQL/RLS en transacciones siempre revertidas, con comprobación de residuos |
| `npm run lab:f0:cycle` | Aplicar → revertir → reaplicar, con huella exacta y dato de Disciplina sembrado |
| `npm run lab:f0:concurrency` | Carreras reales por la última plaza |
| `npm run lab:f0:migration-map` | Mapa del historial, en solo lectura |
| `npm run lab:f0:ui` | Regresión de las 4 apps en escritorio y móvil; requiere `npm i --no-save playwright-core@1.65.0` |

### B.5 Commits locales

```
(este commit) F0: actualiza el cierre: pendiente y orden de publicación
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

Rama aparte: `fix/alta-fotos-opcionales` → `9223610 Restaura el alta con fotos opcionales`.

---

## C. Evidencia de pruebas

### C.1 Unitarias y verify

- Unitarias: **27/27 en 0,23 s**.
- `npm run verify`: **exit 0**:
  - lint: 0 problemas;
  - 20 verificaciones existentes y 27 unitarias en verde;
  - 968 textos con traducción;
  - build correcto.
- `git diff --check`: 0 errores.

### C.2 SQL/RLS en Docker (`genesis-f0`, espejo exacto de staging con políticas de Storage incluidas)

- **Con F0:** **117/117**. Caracterización 40/40 y reglas 77/77, de las cuales 16 son de Disciplina en todas las vías.
- **Ciclo de la migración (`lab:f0:cycle`): 7/7.** Huella `funciones|políticas|disparadores|tablas`:

| Paso | Estado | Huella |
|---|---|---|
| A | Base | `ddd9cf7d…\|516f3e8e…\|31\|42` |
| B | Con F0 | `e4b74b2c…\|e0995e2c…\|35\|43` |
| C | Revertido | Idéntico a A, con el `discipline_metrics` sembrado de vuelta en el perfil sin cambios |
| D | Reaplicado | Idéntico a B |

### C.3 SQL/RLS en `tmavvpogmyhecocmhrtz`

| Ensayo | Resultado |
|---|---|
| Línea base, sin migración | **88/117**: caracterización 40/40 y 29 fallos esperados (las brechas que cierra F0) |
| Ensayo transaccional (migración y suites en una transacción revertida) | **117/117** |
| Estado tras el ensayo | Hash `ddd9cf7d…`, 82 migraciones, sin objetos de F0 y 0 cuentas `f0-*` |
| **Con la migración aplicada** | **Pendiente**: se solicita con el mecanismo de aprobación. Si se rechaza, F0 queda detenida aquí |

### C.4 Concurrencia en la última plaza (Docker, `lab:f0:concurrency`, 20 rondas): 9/9

1. **Intercalado determinista:**
   - A obtiene la 5.ª plaza y mantiene la transacción abierta.
   - B queda en espera `Lock`, bloqueado precisamente por el pid de A.
   - Al confirmar A, B recibe `GENESIS_COACH_ATHLETE_LIMIT_REACHED`.
   - El coach queda en 5/5.
2. **Carrera libre Ignición 4/5:** en 20 de 20 rondas gana exactamente una activación (a veces la primera, a veces la segunda) y el coach queda en 5/5.
3. **Activación del coach frente a reasignación del Super Admin hacia ese coach:** gana una sola y el coach queda en 5/5.
4. **Élite 148/149:** gana una sola y el coach queda en 149/149.

Limpieza: el laboratorio vuelve a 0 filas. Se probó en Docker porque las sesiones simultáneas necesitan datos confirmados. En staging eso dejaría residuos que el arnés evita.

### C.5 Regresión de UI (Docker, `lab:f0:ui`): 58/58

- **42 visitas sin errores de página:** las 4 apps, el portal del coach, Ajustes y Super Admin, con los 7 perfiles, en escritorio (1280×900) y móvil (390×844).
- **16 comprobaciones de reglas de F0** en la interfaz: topes, edición de rutinas, selector de plan y avisos de Disciplina y telemetría.
- Edge Functions y Realtime están desactivados en el laboratorio, así que esto no sustituye una aceptación alojada.

### C.6 Casos (a)–(g)

| Caso | Qué se comprobó | IDs |
|---|---|---|
| (a) | Ignición bloquea el atleta n.º 6 en servidor e interfaz | a.1–a.8 y U.a |
| (b) | Evolución edita y aprueba TrainerPro y El Arquitecto, se bloquea en el n.º 16 y recibe rechazo con códigos, programas, altas y módulos Élite | b.1–b.21 y U.b |
| (c) | Élite llega a 149; el n.º 150 queda bloqueado con la pista de «Estudio» | c.1–c.7 |
| (d) | Un coach ajeno recibe rechazo en 10 accesos distintos | d.1–d.10 |
| (e) | Super Admin y coaches ajenos no leen diarios de Women's | e.1–e.6 |
| (f) | Revocar o reasignar corta el acceso; reasignar o renovar sin plazas se bloquea | f.1–f.9 |
| (g) | Disciplina en todas las vías: comidas en Storage, `discipline_metrics` por RPC, telemetría y roster; la atleta conserva su acceso y las fotos del alta siguen visibles | g.1–g.16 |

---

## D. Verificación de destino

- **Solo se operó contra Docker local `genesis-f0` y contra `tmavvpogmyhecocmhrtz`.**
- En staging solo hubo lecturas, volcado de esquema y transacciones revertidas.
- El único intento de escritura persistente (`apply_migration`, primera ronda) **fue rechazado** y no se reintentó por otra vía.
- **Sin tocar:** `main` (`2eb55d3`), producción `kfcprkjhlcimdfcxputm` (no se consultó) y Netlify.
- Sin secretos en commits ni salidas.

---

## E. Plan de reversión (sin pérdida de datos)

1. **Código:** basta con no integrar la rama. Si llega a integrarse: `git revert -m 1 <merge>`.
2. **SQL de F0, si se aplicó.** Primero se ensaya en una transacción revertida; luego:
   ```
   supabase db query --linked -f supabase/rollbacks/20261130160000_genesis_f0_plan_caps_permissions.revert.sql
   supabase migration repair --status reverted <versión registrada> --linked
   ```
   - El resumen de Disciplina vuelve a `athletes_profile.discipline_metrics`, con comprobación de copia exacta, antes de retirar el archivo privado.
   - No borra programas, invitaciones, Disciplina ni consentimientos.
   - Probado en Docker con `lab:f0:cycle`.
3. **Corrección de fotos:** `supabase/rollbacks/20261130170000_genesis_onboarding_optional_photos_restore.revert.sql`, en su rama. Devuelve el hash previo exacto.
4. **Laboratorio:** `npm run lab:f0:down`.

---

## F. Orden de publicación corregido: servidor validado y preparado antes que la interfaz

**Por qué este orden.** La interfaz actual de producción es compatible con el servidor de F0:

- Evolución no editaba rutinas en esa interfaz.
- Las ventas no permitidas reciben el error del servidor.
- Disciplina queda vacía para un coach no Élite.
- La lectura de plazas no se usa.

El orden contrario sería inseguro. Una interfaz nueva sobre un servidor sin F0 ofrecería permisos que el servidor no aplica (por ejemplo, Evolución editando sin topes reales).

Todo lo que sigue requiere «APROBADO PARA PUBLICAR», salvo el paso 1, que se pide en esta sesión con el mecanismo de aprobación.

1. **Staging: servidor.**
   - `apply_migration` de F0 en `tmavvpogmyhecocmhrtz`.
   - `npm run test:sql:staging`: se esperan 117/117 y 0 residuos.
   - Después, aplicar la corrección de fotos y ejecutar `node tools/local-lab/onboarding/optional-photos-check.mjs --target staging`.
2. **Producción: comprobaciones en solo lectura**, en una copia de trabajo separada y enlazada a producción, nunca en `genesis-f0`:
   ```
   supabase migration list --linked
   ```
   - Confirmar que existen la invitación nominal y Women's `insight_sharing`, de los que depende F0.
   - Comprobar si `complete_athlete_onboarding` tiene el mismo defecto de fotos.
   - Mapa del historial, como en A.2.
3. **Producción: ensayo transaccional** (migración y verificaciones en una transacción revertida, como en staging).
4. **Producción: servidor.** Con tu confirmación explícita, aplicar la corrección de fotos y F0. Sin despliegue de interfaz todavía.
5. **Interfaz, solo con el servidor de producción ya preparado y verificado:**
   ```
   git push -u origin chore/fase-0-test-harness
   gh pr create --base main --head chore/fase-0-test-harness --title "F0: topes 5/15/149, permisos por plan y arnés de pruebas" --body "Cierre de F0: ver docs/CLOSING_REPORT_F0.md.

   🤖 Generated with [Claude Code](https://claude.com/claude-code)"
   ```
   Tras tu revisión, merge del PR en `main`. Netlify publica la interfaz desde `main`.
6. **Aceptación alojada** con los 7 perfiles. La rama `fix/alta-fotos-opcionales` se publica por su propio PR.

---

Próximo paso exacto: aprobar o rechazar la aplicación persistente de F0 en staging (paso F.1). Después: aplicar la corrección de fotos en staging y, con «APROBADO PARA PUBLICAR», seguir los pasos F.2 a F.6 en ese orden.
